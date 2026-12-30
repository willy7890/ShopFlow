import os
from tempfile import TemporaryDirectory
from fastapi.testclient import TestClient

from app.main import api_app

client = TestClient(api_app)


def test_license_claim_unpaid():
    response = client.post(
        "/api/v1/licenses/claim",
        json={"tx_ref": "TX123456", "device_code": "SF-ABCD-EFGH-IJKL"},
    )
    assert response.status_code == 200
    data = response.json()
    assert data["paid"] is False
    assert data["activation_key"] is None


def test_admin_approve_and_claim():
    admin_token = os.getenv("SHOPFLOW_ADMIN_TOKEN", "BADILISHA_ADMIN_TOKEN_YAKO_2026")

    # 1. Admin approve transaction
    approve_resp = client.post(
        "/api/v1/licenses/admin-approve",
        headers={"x-admin-token": admin_token},
        json={
            "tx_ref": "TX999888",
            "device_code": "SF-1111-2222-3333",
            "plan": "P1",
            "amount_tsh": 20000,
            "status": "PAID",
        },
    )
    assert approve_resp.status_code == 200
    approve_data = approve_resp.json()
    assert approve_data["approved"] is True
    assert approve_data["tier"] == "P1"
    assert "activation_key" in approve_data

    # 2. Claim activation key from device
    claim_resp = client.post(
        "/api/v1/licenses/claim",
        json={"tx_ref": "TX999888", "device_code": "SF-1111-2222-3333"},
    )
    assert claim_resp.status_code == 200
    claim_data = claim_resp.json()
    assert claim_data["paid"] is True
    assert claim_data["tier"] == "P1"
    assert claim_data["activation_key"] == approve_data["activation_key"]
