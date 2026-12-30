import hashlib
import hmac
import os
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field

router = APIRouter()

LicenseTier = Literal["P1", "P2", "FULL"]
PlanChoice = Literal["P1", "P2", "P3", "FULL"]

PLAN_CONFIG: dict[PlanChoice, tuple[LicenseTier, int]] = {
    "P1": ("P1", 20000),
    "P2": ("P2", 20000),
    "P3": ("FULL", 20000),
    "FULL": ("FULL", 50000),
}

LICENSE_SECRET = os.getenv("SHOPFLOW_LICENSE_SECRET", "SHOPFLOW_MBEYA_SIRI_YAKO_NDEFU_2026")
ADMIN_API_TOKEN = os.getenv("SHOPFLOW_ADMIN_TOKEN", "BADILISHA_ADMIN_TOKEN_YAKO_2026")
WEBHOOK_SECRET = os.getenv("SHOPFLOW_WEBHOOK_SECRET", "BADILISHA_WEBHOOK_SECRET_YAKO_2026")
DB_PATH = Path(os.getenv("SHOPFLOW_LICENSE_DB", "data/license_activations.db"))


def _clean(value: str) -> str:
    return "".join(value.split()).upper()


def _get_conn() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS paid_activations (
            tx_ref TEXT PRIMARY KEY,
            device_code TEXT NOT NULL,
            plan TEXT NOT NULL,
            tier TEXT NOT NULL,
            amount_tsh INTEGER NOT NULL,
            activation_key TEXT NOT NULL,
            paid_at TEXT NOT NULL
        )
        """
    )
    conn.commit()
    return conn


def compute_activation_key(device_code: str, tier: LicenseTier) -> str:
    code = _clean(device_code)
    raw = f"{LICENSE_SECRET}:{code}:{tier}:{LICENSE_SECRET}".encode("utf-8")
    digest = hashlib.sha256(raw).hexdigest().upper()
    return f"{digest[0:4]}-{digest[4:8]}-{digest[8:12]}-{digest[12:16]}"


def _record_paid_tx(tx_ref: str, device_code: str, plan: PlanChoice, amount_tsh: int) -> dict:
    clean_ref = _clean(tx_ref)
    clean_device = _clean(device_code)
    tier, required_amount = PLAN_CONFIG[plan]

    if amount_tsh < required_amount:
        raise HTTPException(
            status_code=400,
            detail=f"Kiasi hakitoshi kwa mpango {plan}. Kinachotakiwa ni TSH {required_amount}.",
        )

    key = compute_activation_key(clean_device, tier)
    now_iso = datetime.now(timezone.utc).isoformat()

    with _get_conn() as conn:
        existing = conn.execute(
            "SELECT * FROM paid_activations WHERE tx_ref = ?",
            (clean_ref,),
        ).fetchone()
        if existing:
            if existing["device_code"] != clean_device:
                raise HTTPException(
                    status_code=409,
                    detail="Namba hii ya muamala tayari imetumika kwenye kifaa kingine.",
                )
            return dict(existing)

        conn.execute(
            """
            INSERT INTO paid_activations (
                tx_ref, device_code, plan, tier, amount_tsh, activation_key, paid_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (clean_ref, clean_device, plan, tier, amount_tsh, key, now_iso),
        )
        conn.commit()

    return {
        "tx_ref": clean_ref,
        "device_code": clean_device,
        "plan": plan,
        "tier": tier,
        "amount_tsh": amount_tsh,
        "activation_key": key,
        "paid_at": now_iso,
    }


class WebhookPayload(BaseModel):
    tx_ref: str = Field(min_length=4)
    device_code: str = Field(min_length=6)
    plan: PlanChoice
    amount_tsh: int = Field(gt=0)
    status: str


class ClaimPayload(BaseModel):
    tx_ref: str = Field(min_length=4)
    device_code: str = Field(min_length=6)


@router.post("/webhook")
def payment_webhook(
    payload: WebhookPayload,
    x_webhook_secret: str = Header(default=""),
):
    if not hmac.compare_digest(x_webhook_secret, WEBHOOK_SECRET):
        raise HTTPException(status_code=401, detail="Webhook secret si sahihi.")
    if payload.status.strip().upper() != "PAID":
        return {"accepted": False, "status": payload.status}
    record = _record_paid_tx(
        tx_ref=payload.tx_ref,
        device_code=payload.device_code,
        plan=payload.plan,
        amount_tsh=payload.amount_tsh,
    )
    return {"accepted": True, **record}


@router.post("/admin-approve")
def admin_approve(
    payload: WebhookPayload,
    x_admin_token: str = Header(default=""),
):
    if not hmac.compare_digest(x_admin_token, ADMIN_API_TOKEN):
        raise HTTPException(status_code=401, detail="Admin token si sahihi.")
    record = _record_paid_tx(
        tx_ref=payload.tx_ref,
        device_code=payload.device_code,
        plan=payload.plan,
        amount_tsh=payload.amount_tsh,
    )
    return {"approved": True, **record}


@router.post("/claim")
def claim_activation(payload: ClaimPayload):
    clean_ref = _clean(payload.tx_ref)
    clean_device = _clean(payload.device_code)

    with _get_conn() as conn:
        row = conn.execute(
            "SELECT * FROM paid_activations WHERE tx_ref = ?",
            (clean_ref,),
        ).fetchone()

    if not row:
        return {"paid": False, "activation_key": None}

    if row["device_code"] != clean_device:
        raise HTTPException(
            status_code=409,
            detail="Muamala huu umesajiliwa kwa kifaa kingine.",
        )

    return {
        "paid": True,
        "plan": row["plan"],
        "tier": row["tier"],
        "activation_key": row["activation_key"],
    }
