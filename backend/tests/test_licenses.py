import base64
import hashlib
import json
import sqlite3
from uuid import uuid4

import pytest
from cryptography.hazmat.primitives.asymmetric.ed25519 import (
    Ed25519PrivateKey,
)
from fastapi.testclient import TestClient

from app.core.config import settings
from app.core.database import SessionLocal
from app.main import app
from app.modules.auth.models import User
from app.modules.licenses import router as licenses

client = TestClient(app)
PASSWORD = "StrongPass123!"
DEVICE_CODE = "SF-A1B2-C3D4-E5F6"
PAYLOAD = {
    "tx_ref": "TX-TEST-1001",
    "device_code": DEVICE_CODE,
    "customer_phone": "+255712345678",
    "plan": "P1",
    "amount_tsh": 12000,
}


@pytest.fixture
def license_database(tmp_path, monkeypatch):
    monkeypatch.setattr(licenses, "DB_PATH", tmp_path / "license-activations.db")
    seed = bytes(range(32))
    private_key = Ed25519PrivateKey.from_private_bytes(seed)
    monkeypatch.setattr(licenses, "LICENSE_PRIVATE_KEY_BASE64", base64.b64encode(seed).decode())
    monkeypatch.setattr(licenses, "ADMIN_API_TOKEN", "test-admin-api-token")
    monkeypatch.setattr(licenses, "WEBHOOK_SECRET", "test-payment-webhook-secret")
    return private_key


@pytest.fixture
def super_admin_headers(monkeypatch):
    email = f"license-admin-{uuid4().hex}@example.com"
    secret = "test-bootstrap-secret"
    monkeypatch.setattr(settings, "SUPER_ADMIN_EMAIL", email)
    monkeypatch.setattr(settings, "SUPER_ADMIN_BOOTSTRAP_SECRET", secret)
    registered = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "License Admin",
            "email": email,
            "password": PASSWORD,
            "business_name": f"License Shop {uuid4().hex}",
        },
    )
    assert registered.status_code == 201, registered.text
    bootstrapped = client.post(
        "/api/v1/auth/admin/bootstrap",
        headers={"X-Super-Admin-Bootstrap-Secret": secret},
        json={"password": PASSWORD},
    )
    assert bootstrapped.status_code == 200, bootstrapped.text
    assert bootstrapped.json()["user"]["is_super_admin"] is True
    return {"Authorization": f"Bearer {bootstrapped.json()['access_token']}"}


def test_activation_key_is_payment_and_device_bound_and_stored_as_hash(
    license_database,
    super_admin_headers,
):
    created = client.post(
        "/api/v1/licenses/admin/create",
        headers=super_admin_headers,
        json=PAYLOAD,
    )
    assert created.status_code == 200, created.text
    record = created.json()
    assert record["tier"] == "P1"
    assert record["customer_phone"] == PAYLOAD["customer_phone"]

    _, payload_encoded, signature_encoded = record["activation_key"].split(".")
    payload_bytes = base64.urlsafe_b64decode(payload_encoded + "=" * (-len(payload_encoded) % 4))
    signature = base64.urlsafe_b64decode(signature_encoded + "=" * (-len(signature_encoded) % 4))
    license_database.public_key().verify(signature, payload_bytes)
    signed_payload = json.loads(payload_bytes)
    assert signed_payload["device_code"] == DEVICE_CODE
    assert signed_payload["payment_reference"] == PAYLOAD["tx_ref"]

    with sqlite3.connect(licenses.DB_PATH) as conn:
        stored_key, key_hash = conn.execute(
            "SELECT activation_key, activation_key_hash FROM paid_activations WHERE tx_ref = ?",
            (PAYLOAD["tx_ref"],),
        ).fetchone()
    assert stored_key == ""
    assert key_hash == hashlib.sha256(record["activation_key"].encode()).hexdigest()

    listed = client.get("/api/v1/licenses/admin/pending", headers=super_admin_headers)
    assert listed.status_code == 200
    assert listed.json()[0]["activation_key"] == record["activation_key"]

    claimed = client.post(
        "/api/v1/licenses/claim",
        json={"tx_ref": PAYLOAD["tx_ref"], "device_code": DEVICE_CODE},
    )
    assert claimed.status_code == 200
    assert claimed.json() == {
        "paid": True,
        "plan": "P1",
        "tier": "P1",
        "activation_key": record["activation_key"],
    }


def test_invalid_device_code_and_payment_reference_reuse_are_rejected(
    license_database,
    super_admin_headers,
):
    invalid_device = client.post(
        "/api/v1/licenses/admin/create",
        headers=super_admin_headers,
        json={**PAYLOAD, "device_code": "NOT-A-DEVICE"},
    )
    assert invalid_device.status_code == 422

    created = client.post(
        "/api/v1/licenses/admin/create",
        headers=super_admin_headers,
        json=PAYLOAD,
    )
    assert created.status_code == 200, created.text
    replay = client.post(
        "/api/v1/licenses/admin/create",
        headers=super_admin_headers,
        json=PAYLOAD,
    )
    assert replay.status_code == 200
    assert replay.json()["activation_key"] == created.json()["activation_key"]

    other_device = client.post(
        "/api/v1/licenses/admin/create",
        headers=super_admin_headers,
        json={**PAYLOAD, "device_code": "SF-1122-3344-5566"},
    )
    assert other_device.status_code == 409
    other_plan = client.post(
        "/api/v1/licenses/admin/create",
        headers=super_admin_headers,
        json={**PAYLOAD, "plan": "P2"},
    )
    assert other_plan.status_code == 409
    invalid_claim = client.post(
        "/api/v1/licenses/claim",
        json={"tx_ref": PAYLOAD["tx_ref"], "device_code": "NOT-A-DEVICE"},
    )
    assert invalid_claim.status_code == 422
    cross_device_claim = client.post(
        "/api/v1/licenses/claim",
        json={"tx_ref": PAYLOAD["tx_ref"], "device_code": "SF-1122-3344-5566"},
    )
    assert cross_device_claim.status_code == 409


def test_only_configured_super_admin_can_manage_activation_keys(
    license_database,
    super_admin_headers,
):
    email = f"regular-license-user-{uuid4().hex}@example.com"
    registered = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Regular User",
            "email": email,
            "password": "AnotherStrong456!",
            "business_name": f"Regular Shop {uuid4().hex}",
        },
    )
    assert registered.status_code == 201
    login = client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": "AnotherStrong456!"},
    )
    assert login.status_code == 200
    normal_headers = {"Authorization": f"Bearer {login.json()['access_token']}"}
    denied_list = client.get("/api/v1/licenses/admin/pending", headers=normal_headers)
    denied_create = client.post(
        "/api/v1/licenses/admin/create",
        headers=normal_headers,
        json=PAYLOAD,
    )
    assert denied_list.status_code == 403
    assert denied_create.status_code == 403
    with SessionLocal() as db:
        user = db.get(User, registered.json()["account_id"])
        assert user.is_super_admin is False
