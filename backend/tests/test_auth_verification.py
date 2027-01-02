from uuid import uuid4

from fastapi.testclient import TestClient

from app.core.database import SessionLocal
from app.main import app
from app.modules.auth.models import User

client = TestClient(app)


def _register(email: str):
    return client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Verification Owner",
            "email": email,
            "password": "StrongPass123!",
            "business_name": f"Verify Shop {uuid4().hex}",
        },
    )


def test_registration_does_not_require_or_send_email_verification(monkeypatch):
    monkeypatch.setattr(
        "app.modules.auth.service.issue_email_verification",
        lambda *_: (_ for _ in ()).throw(AssertionError("verification must not be issued")),
    )
    email = f"no-verification-{uuid4().hex}@example.com"

    registered = _register(email)

    assert registered.status_code == 201, registered.text
    assert registered.json()["verification_required"] is False
    assert registered.json()["email_sent"] is False
    assert client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": "StrongPass123!"},
    ).status_code == 200

    with SessionLocal() as db:
        user = db.query(User).filter(User.email == email).one()
        assert user.is_email_verified is True


def test_resend_verification_is_no_longer_needed():
    email = f"resend-disabled-{uuid4().hex}@example.com"
    assert _register(email).status_code == 201

    response = client.post(
        "/api/v1/auth/resend-verification",
        json={"email": email},
    )

    assert response.status_code == 200
    assert response.json()["delivery_sent"] is None


def test_legacy_unverified_account_can_still_sign_in():
    email = f"legacy-{uuid4().hex}@example.com"
    registered = _register(email)
    assert registered.status_code == 201

    with SessionLocal() as db:
        user = db.query(User).filter(User.email == email).one()
        user.is_email_verified = False
        db.commit()

    login = client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": "StrongPass123!"},
    )
    assert login.status_code == 200
