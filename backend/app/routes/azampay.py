import hmac
import os
import re
import secrets
import time
from typing import Literal

import httpx
from dotenv import load_dotenv
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from app.modules.licenses.router import _record_paid_tx, compute_activation_key, LicenseTier, PlanChoice

load_dotenv()

router = APIRouter(tags=["AzamPay"])

MnoProvider = Literal["Mpesa", "Airtel", "Mixx", "Halotel"]

# In-memory transaction status map
TRANSACTIONS: dict[str, dict] = {}


class CheckoutRequest(BaseModel):
    phone: str
    amount: int = Field(gt=0)
    provider: MnoProvider
    deviceId: str = "SF-DEVICE"


def normalize_tz_phone(raw: str) -> str:
    digits = re.sub(r"[^0-9]", "", raw or "")
    if digits.startswith("0") and len(digits) == 10:
        return f"255{digits[1:]}"
    if re.fullmatch(r"255\d{9}", digits):
        return digits
    raise HTTPException(
        status_code=400,
        detail="Weka namba sahihi ya Tanzania (mfano 0750000001 au 255750000001).",
    )


async def get_azampay_token(client: httpx.AsyncClient) -> str:
    auth_base = os.getenv("AZAMPAY_AUTH_BASE_URL", "").rstrip("/")
    app_name = os.getenv("AZAMPAY_APP_NAME", "")
    client_id = os.getenv("AZAMPAY_CLIENT_ID", "")
    client_secret = os.getenv("AZAMPAY_CLIENT_SECRET", "")

    if not all([auth_base, app_name, client_id, client_secret]):
        raise HTTPException(
            status_code=500,
            detail="Mipangilio ya AZAMPAY kwenye .env haijakamilika.",
        )

    resp = await client.post(
        f"{auth_base}/AppRegistration/GenerateToken",
        json={
            "appName": app_name,
            "clientId": client_id,
            "clientSecret": client_secret,
        },
    )
    data = resp.json() if resp.content else {}
    token = (data.get("data") or {}).get("accessToken")
    if resp.status_code >= 400 or not token:
        raise HTTPException(
            status_code=502,
            detail=data.get("message") or "Imeshindikana kupata token ya AzamPay.",
        )
    return token


@router.post("/payments/azampay/checkout")
async def start_azampay_checkout(payload: CheckoutRequest):
    normalized_phone = normalize_tz_phone(payload.phone)
    external_id = f"SF-{int(time.time())}-{secrets.token_hex(3).upper()}"
    checkout_base = os.getenv("AZAMPAY_CHECKOUT_BASE_URL", "").rstrip("/")
    client_id = os.getenv("AZAMPAY_CLIENT_ID", "")

    # If live AzamPay credentials are missing or simulation mode is forced, use simulation mode
    is_simulation = not (checkout_base and client_id) or os.getenv("AZAMPAY_SIMULATION_MODE", "false").lower() in ("true", "1")

    if not is_simulation:
        try:
            async with httpx.AsyncClient(timeout=25.0) as client:
                token = await get_azampay_token(client)
                checkout_resp = await client.post(
                    f"{checkout_base}/azampay/mno/checkout",
                    headers={
                        "Content-Type": "application/json",
                        "Authorization": f"Bearer {token}",
                    },
                    json={
                        "accountNumber": normalized_phone,
                        "amount": str(payload.amount),
                        "currency": "TZS",
                        "externalId": external_id,
                        "provider": payload.provider,
                        "additionalProperties": {"deviceId": payload.deviceId},
                    },
                )

            checkout_data = checkout_resp.json() if checkout_resp.content else {}
            if checkout_resp.status_code >= 400:
                raise HTTPException(
                    status_code=502,
                    detail=checkout_data.get("message") or "AzamPay imekataa ombi la malipo.",
                )
        except HTTPException:
            raise
        except Exception as err:
            # Fallback to simulation if network call to AzamPay fails in development
            if os.getenv("APP_ENV", "development").lower() == "development":
                is_simulation = True
            else:
                raise HTTPException(status_code=502, detail=f"Hitilafu ya mtandao wa AzamPay: {str(err)}")

    TRANSACTIONS[external_id] = {
        "externalId": external_id,
        "amount": payload.amount,
        "phone": normalized_phone,
        "provider": payload.provider,
        "deviceId": payload.deviceId,
        "status": "PENDING",
        "created_at": time.time(),
        "is_simulation": is_simulation,
    }

    return {"externalId": external_id, "status": "PENDING", "simulation": is_simulation}


@router.post("/api/azampay/callback")
async def azampay_callback(request: Request):
    body = await request.json()
    expected_password = os.getenv("AZAMPAY_CALLBACK_PASSWORD", "")
    received_password = str(body.get("password") or "")

    if expected_password and not hmac.compare_digest(
        received_password, expected_password
    ):
        raise HTTPException(status_code=401, detail="Callback password si sahihi.")

    expected_client_id = os.getenv("AZAMPAY_CLIENT_ID", "")
    received_client_id = body.get("clientId")
    if (
        expected_client_id
        and received_client_id
        and not hmac.compare_digest(str(received_client_id), expected_client_id)
    ):
        raise HTTPException(status_code=401, detail="Client ID hailingani.")

    ref = body.get("utilityref") or body.get("externalId")
    record = TRANSACTIONS.get(ref)
    if record:
        tx_status = str(body.get("transactionstatus") or "").lower()
        if tx_status == "success":
            record["status"] = "PAID"
            tier: LicenseTier = "FULL" if record["amount"] >= 30000 else "P1"
            plan: PlanChoice = "FULL" if record["amount"] >= 30000 else "P1"
            key = compute_activation_key(record["deviceId"], tier)
            record["activation_key"] = key
            _record_paid_tx(ref, record["deviceId"], plan, record["amount"])
        else:
            record["status"] = "FAILED"

    return {"received": True}


@router.get("/payments/azampay/status/{external_id}")
async def get_azampay_status(external_id: str):
    record = TRANSACTIONS.get(external_id)
    if not record:
        raise HTTPException(status_code=404, detail="Muamala haujapatikana.")

    # In simulation mode, transition from PENDING to PAID after 3.5 seconds
    if record.get("is_simulation") and record["status"] == "PENDING":
        elapsed = time.time() - record.get("created_at", 0)
        if elapsed >= 3.5:
            record["status"] = "PAID"
            tier: LicenseTier = "FULL" if record["amount"] >= 30000 else "P1"
            plan: PlanChoice = "FULL" if record["amount"] >= 30000 else "P1"
            key = compute_activation_key(record["deviceId"], tier)
            record["activation_key"] = key
            try:
                _record_paid_tx(external_id, record["deviceId"], plan, record["amount"])
            except Exception:
                pass

    return {
        "externalId": record["externalId"],
        "status": record["status"],
        "amount": record["amount"],
        "activationKey": record.get("activation_key"),
        "activation_key": record.get("activation_key"),
    }
