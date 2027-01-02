import secrets
from datetime import datetime, timedelta, timezone
from uuid import uuid4

from fastapi.testclient import TestClient

from app.core.config import settings
from app.core.database import SessionLocal
from app.core.security import hash_token
from app.main import app
from app.modules.auth.models import (
    PasswordRecoveryAuditEvent,
    PasswordRecoveryRequest,
    PasswordResetToken,
    User,
)

client = TestClient(app)


def _register(email: str, phone: str | None = None) -> dict:
    response = client.post("/api/v1/auth/register", json={
        "full_name": "Recovery Test Owner",
        "email": email,
        "phone": phone,
        "password": "StrongPass123!",
        "business_name": f"Recovery Shop {uuid4().hex}",
    })
    assert response.status_code == 201, response.text
    result = response.json()
    with SessionLocal() as db:
        user = db.get(User, result["account_id"])
        assert user is not None
        user.is_email_verified = True
        db.commit()
    return result


def _configure_delivery(monkeypatch) -> None:
    monkeypatch.setattr(settings, "SMTP_HOST", "smtp.test.invalid")
    monkeypatch.setattr(settings, "SMTP_PORT", 587)
    monkeypatch.setattr(settings, "SMTP_USERNAME", "test-user")
    monkeypatch.setattr(settings, "SMTP_PASSWORD", "test-password")
    monkeypatch.setattr(settings, "SMTP_FROM_EMAIL", "recovery@example.test")
    monkeypatch.setattr(settings, "SMTP_FROM_NAME", "ShopFlow")
    monkeypatch.setattr(settings, "SMTP_STARTTLS", True)
    monkeypatch.setattr(settings, "SMTP_USE_SSL", False)
    monkeypatch.setattr(settings, "PASSWORD_RESET_BASE_URL", "https://api.example.test/api/v1/auth/password-reset")
    monkeypatch.setattr(settings, "PASSWORD_RESET_TOKEN_MINUTES", 30)
    monkeypatch.setattr(settings, "PASSWORD_RESET_MAX_PER_HOUR", 5)
    monkeypatch.setattr(settings, "PASSWORD_RESET_RESEND_COOLDOWN_SECONDS", 0)
    monkeypatch.setattr(settings, "PASSWORD_RECOVERY_IP_MAX_PER_HOUR", 20)
    monkeypatch.setattr(settings, "PASSWORD_RECOVERY_STATUS_MAX_PER_HOUR", 30)
    monkeypatch.setattr(settings, "PASSWORD_RECOVERY_RESET_MAX_PER_HOUR", 20)


def _login(email: str, password: str = "StrongPass123!") -> str:
    response = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert response.status_code == 200, response.text
    return response.json()["access_token"]


def _make_admin(monkeypatch) -> tuple[str, str]:
    admin_email = f"admin-{uuid4().hex}@example.com"
    admin = _register(admin_email)
    monkeypatch.setattr(settings, "SUPER_ADMIN_EMAIL", admin_email)
    with SessionLocal() as db:
        user = db.get(User, admin["account_id"])
        assert user is not None
        user.is_super_admin = True
        db.commit()
    return admin_email, _login(admin_email)


def _submit(account_id: str, identity: str, reason: str = "I cannot access my ShopFlow account") -> dict:
    response = client.post("/api/v1/auth/password-recovery/requests", json={
        "account_id": account_id,
        "identity": identity,
        "reason": reason,
    })
    assert response.status_code == 202, response.text
    return response.json()


def test_request_is_enumeration_resistant_and_only_persists_matching_accounts(monkeypatch):
    _configure_delivery(monkeypatch)
    account = _register(f"request-{uuid4().hex}@example.com")
    known = _submit(account["account_id"], account["email"])
    unknown = _submit(str(uuid4()), f"missing-{uuid4().hex}@example.com")
    mismatch = _submit(account["account_id"], f"wrong-{uuid4().hex}@example.com")
    assert known["message"] == unknown["message"] == mismatch["message"]

    known_status = client.get(f"/api/v1/auth/password-recovery/requests/{known['reference']}")
    unknown_status = client.get(f"/api/v1/auth/password-recovery/requests/{unknown['reference']}")
    assert known_status.json()["status"] == unknown_status.json()["status"] == "received"
    with SessionLocal() as db:
        requests = db.query(PasswordRecoveryRequest).all()
        assert len(requests) == 1
        assert requests[0].account_id == account["account_id"]
        assert requests[0].reference_hash == hash_token(known["reference"])
        assert known["reference"] not in requests[0].reference_hash


def test_only_trusted_super_admin_can_approve_and_reset_is_single_use(monkeypatch):
    _configure_delivery(monkeypatch)
    sent = []
    monkeypatch.setattr("app.modules.auth.recovery.send_password_reset_email", lambda email, token: sent.append((email, token)))
    account = _register(f"approve-{uuid4().hex}@example.com")
    reference = _submit(account["account_id"], account["email"])["reference"]
    regular_token = _login(account["email"])
    forbidden = client.get("/api/v1/subscriptions/admin/password-recovery", headers={"Authorization": f"Bearer {regular_token}"})
    assert forbidden.status_code == 403
    assert client.get("/api/v1/subscriptions/admin/password-recovery").status_code in {401, 403}

    _, admin_token = _make_admin(monkeypatch)
    with SessionLocal() as db:
        recovery = db.query(PasswordRecoveryRequest).one()
        request_id = recovery.id
    approved = client.post(
        f"/api/v1/subscriptions/admin/password-recovery/{request_id}/approve",
        headers={"Authorization": f"Bearer {admin_token}"},
        json={
            "ownership_confirmed": True,
            "verification_method": "registered_email",
            "verification_notes": "Confirmed ownership through registration records.",
        },
    )
    assert approved.status_code == 200, approved.text
    assert approved.json()["status"] == "approved"
    assert approved.json()["delivery_status"] == "sent"
    assert len(sent) == 1 and sent[0][0] == account["email"]
    raw_token = sent[0][1]
    with SessionLocal() as db:
        token_row = db.query(PasswordResetToken).one()
        assert token_row.token_hash == hash_token(raw_token)
        assert token_row.recovery_request_id == request_id
        assert raw_token not in token_row.token_hash
        actions = {event.action for event in db.query(PasswordRecoveryAuditEvent).all()}
        assert {"request_submitted", "request_approved", "reset_email_sent"} <= actions

    reset = client.post("/api/v1/auth/password-reset/confirm", json={
        "token": raw_token,
        "new_password": "ChangedPass456!",
    })
    assert reset.status_code == 200, reset.text
    assert client.post("/api/v1/auth/password-reset/confirm", json={
        "token": raw_token,
        "new_password": "ChangedPass456!",
    }).status_code == 400
    assert client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {regular_token}"}).status_code == 401
    assert client.post("/api/v1/auth/login", json={"email": account["email"], "password": "ChangedPass456!"}).status_code == 200
    with SessionLocal() as db:
        assert db.query(PasswordRecoveryRequest).one().status == "completed"


def test_phone_identity_requires_admin_phone_verification_and_sends_only_to_verified_email(monkeypatch):
    _configure_delivery(monkeypatch)
    sent = []
    monkeypatch.setattr("app.modules.auth.recovery.send_password_reset_email", lambda email, token: sent.append(email))
    account_email = f"phone-{uuid4().hex}@example.com"
    account = _register(account_email, "+255 712 345 678")
    reference = _submit(account["account_id"], "+255 712 345 678")["reference"]
    _, admin_token = _make_admin(monkeypatch)
    with SessionLocal() as db:
        request_id = db.query(PasswordRecoveryRequest).one().id
    invalid_method = client.post(
        f"/api/v1/subscriptions/admin/password-recovery/{request_id}/approve",
        headers={"Authorization": f"Bearer {admin_token}"},
        json={
            "ownership_confirmed": True,
            "verification_method": "business_records",
            "verification_notes": "The account holder's identity was verified.",
        },
    )
    assert invalid_method.status_code == 422
    approved = client.post(
        f"/api/v1/subscriptions/admin/password-recovery/{request_id}/approve",
        headers={"Authorization": f"Bearer {admin_token}"},
        json={
            "ownership_confirmed": True,
            "verification_method": "registered_phone",
            "verification_notes": "Caller confirmed matching registered phone details.",
        },
    )
    assert approved.status_code == 200, approved.text
    assert sent == [account_email]
    status = client.get(f"/api/v1/auth/password-recovery/requests/{reference}")
    assert status.json()["status"] == "approved"


def test_rejected_request_is_audited_and_public_status_updates(monkeypatch):
    _configure_delivery(monkeypatch)
    account = _register(f"reject-{uuid4().hex}@example.com")
    reference = _submit(account["account_id"], account["email"])["reference"]
    _, admin_token = _make_admin(monkeypatch)
    with SessionLocal() as db:
        request_id = db.query(PasswordRecoveryRequest).one().id
    response = client.post(
        f"/api/v1/subscriptions/admin/password-recovery/{request_id}/reject",
        headers={"Authorization": f"Bearer {admin_token}"},
        json={"reason": "Unable to independently verify account ownership."},
    )
    assert response.status_code == 200, response.text
    assert response.json()["status"] == "rejected"
    assert client.get(f"/api/v1/auth/password-recovery/requests/{reference}").json()["status"] == "rejected"
    with SessionLocal() as db:
        assert db.query(PasswordRecoveryAuditEvent).filter_by(action="request_rejected").count() == 1


def test_failed_delivery_keeps_approval_audited_and_allows_admin_retry(monkeypatch):
    _configure_delivery(monkeypatch)
    account = _register(f"retry-{uuid4().hex}@example.com")
    _submit(account["account_id"], account["email"])
    _, admin_token = _make_admin(monkeypatch)
    with SessionLocal() as db:
        request_id = db.query(PasswordRecoveryRequest).one().id
    monkeypatch.setattr(
        "app.modules.auth.recovery.send_password_reset_email",
        lambda *_: (_ for _ in ()).throw(RuntimeError("mail transport unavailable")),
    )
    headers = {"Authorization": f"Bearer {admin_token}"}
    approval = {
        "ownership_confirmed": True,
        "verification_method": "registered_email",
        "verification_notes": "Confirmed ownership with registered account records.",
    }
    failed_delivery = client.post(
        f"/api/v1/subscriptions/admin/password-recovery/{request_id}/approve",
        headers=headers,
        json=approval,
    )
    assert failed_delivery.status_code == 503
    with SessionLocal() as db:
        request = db.get(PasswordRecoveryRequest, request_id)
        assert request is not None
        assert request.status == "approved"
        assert request.delivery_status == "failed"
        assert db.query(PasswordRecoveryAuditEvent).filter_by(action="reset_email_failed").count() == 1

    sent = []
    monkeypatch.setattr(
        "app.modules.auth.recovery.send_password_reset_email",
        lambda email, token: sent.append((email, token)),
    )
    retried = client.post(
        f"/api/v1/subscriptions/admin/password-recovery/{request_id}/resend",
        headers=headers,
    )
    assert retried.status_code == 200, retried.text
    assert retried.json()["delivery_status"] == "sent"
    assert len(sent) == 1


def test_request_rate_limit_does_not_disclose_account_match(monkeypatch):
    _configure_delivery(monkeypatch)
    monkeypatch.setattr(settings, "PASSWORD_RECOVERY_IP_MAX_PER_HOUR", 1)
    account = _register(f"rate-{uuid4().hex}@example.com")
    first = _submit(account["account_id"], account["email"])
    second = _submit(account["account_id"], account["email"])
    assert first["message"] == second["message"]
    assert first["reference"] != second["reference"]
    with SessionLocal() as db:
        assert db.query(PasswordRecoveryRequest).count() == 1


def test_legacy_unapproved_reset_tokens_cannot_bypass_admin_approval(monkeypatch):
    _configure_delivery(monkeypatch)
    account = _register(f"legacy-{uuid4().hex}@example.com")
    raw_token = secrets.token_urlsafe(32)
    with SessionLocal() as db:
        db.add(PasswordResetToken(
            user_id=account["account_id"],
            token_hash=hash_token(raw_token),
            expires_at=datetime.now(timezone.utc) + timedelta(minutes=15),
        ))
        db.commit()
    response = client.post("/api/v1/auth/password-reset/confirm", json={
        "token": raw_token,
        "new_password": "ChangedPass456!",
    })
    assert response.status_code == 400
    assert client.post("/api/v1/auth/password-reset/request", json={"email": account["email"]}).status_code == 404
