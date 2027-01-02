from uuid import uuid4

from fastapi.testclient import TestClient

from app.core.config import settings
from app.core.database import SessionLocal
from app.main import app
from app.modules.auth.models import User

client = TestClient(app)


def _register(email: str, password: str = "StrongPass123!"):
    return client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Bootstrap Test Owner",
            "email": email,
            "password": password,
            "business_name": f"Bootstrap Shop {uuid4().hex}",
        },
    )


def test_configured_super_admin_bootstrap_uses_environment_email_and_preserves_password(monkeypatch):
    email = f"configured-admin-{uuid4().hex}@example.com"
    secret = "test-only-bootstrap-secret"
    monkeypatch.setattr(settings, "SUPER_ADMIN_EMAIL", email.upper())
    monkeypatch.setattr(settings, "SUPER_ADMIN_BOOTSTRAP_SECRET", secret)
    registered = _register(email)
    assert registered.status_code == 201, registered.text
    pre_bootstrap_login = client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": "StrongPass123!"},
    )
    assert pre_bootstrap_login.status_code == 403
    assert "bootstrap" in pre_bootstrap_login.json()["detail"].lower()

    with SessionLocal() as db:
        user = db.get(User, registered.json()["account_id"])
        original_password_hash = user.password_hash
        assert user.is_super_admin is False

    response = client.post(
        "/api/v1/auth/admin/bootstrap",
        headers={"X-Super-Admin-Bootstrap-Secret": secret},
        json={"password": "StrongPass123!", "email": f"attacker-{uuid4().hex}@example.com"},
    )
    assert response.status_code == 200, response.text
    assert response.json()["user"]["is_super_admin"] is True
    assert secret not in response.text
    authorization = {"Authorization": f"Bearer {response.json()['access_token']}"}
    profile = client.get("/api/v1/auth/me", headers=authorization)
    assert profile.status_code == 200
    assert profile.json()["is_super_admin"] is True

    normal_login = client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": "StrongPass123!"},
    )
    assert normal_login.status_code == 200
    assert normal_login.json()["user"]["is_super_admin"] is True
    with SessionLocal() as db:
        user = db.get(User, registered.json()["account_id"])
        assert user.password_hash == original_password_hash


def test_bootstrap_rejects_normal_account_and_wrong_secret(monkeypatch):
    configured_email = f"configured-owner-{uuid4().hex}@example.com"
    normal_email = f"regular-owner-{uuid4().hex}@example.com"
    secret = "test-only-bootstrap-secret"
    monkeypatch.setattr(settings, "SUPER_ADMIN_EMAIL", configured_email)
    monkeypatch.setattr(settings, "SUPER_ADMIN_BOOTSTRAP_SECRET", secret)
    configured = _register(configured_email)
    regular = _register(normal_email, "AnotherStrong456!")
    assert configured.status_code == regular.status_code == 201

    wrong_secret = client.post(
        "/api/v1/auth/admin/bootstrap",
        headers={"X-Super-Admin-Bootstrap-Secret": "wrong-secret"},
        json={"password": "StrongPass123!"},
    )
    normal_password = client.post(
        "/api/v1/auth/admin/bootstrap",
        headers={"X-Super-Admin-Bootstrap-Secret": secret},
        json={"password": "AnotherStrong456!"},
    )
    assert wrong_secret.status_code == 403
    assert normal_password.status_code == 401

    normal_login = client.post(
        "/api/v1/auth/login",
        json={"email": normal_email, "password": "AnotherStrong456!"},
    )
    assert normal_login.status_code == 200
    assert normal_login.json()["user"]["is_super_admin"] is False
    with SessionLocal() as db:
        assert db.get(User, configured.json()["account_id"]).is_super_admin is False
        assert db.get(User, regular.json()["account_id"]).is_super_admin is False


def test_bootstrap_does_not_create_a_missing_configured_account(monkeypatch):
    secret = "test-only-bootstrap-secret"
    missing_email = f"missing-{uuid4().hex}@example.com"
    monkeypatch.setattr(settings, "SUPER_ADMIN_EMAIL", missing_email)
    monkeypatch.setattr(settings, "SUPER_ADMIN_BOOTSTRAP_SECRET", secret)

    response = client.post(
        "/api/v1/auth/admin/bootstrap",
        headers={"X-Super-Admin-Bootstrap-Secret": secret},
        json={"password": "StrongPass123!"},
    )

    assert response.status_code == 401
    with SessionLocal() as db:
        assert db.query(User).filter(User.email == missing_email).count() == 0
