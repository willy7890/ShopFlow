import hashlib
import hmac
import json
import base64
import os
import re
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, Field, field_validator
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from dotenv import load_dotenv

from app.core.dependencies import get_current_user, is_trusted_super_admin
from app.modules.auth.models import User

router = APIRouter()
load_dotenv()

LicenseTier = Literal["P1", "P2", "FULL"]
PlanChoice = Literal["P1", "P2", "P3", "FULL"]

PLAN_CONFIG: dict[PlanChoice, tuple[LicenseTier, int]] = {
    "P1": ("P1", 12000),
    "P2": ("P2", 12000),
    "P3": ("FULL", 12000),
    "FULL": ("FULL", 30000),
}

LICENSE_PRIVATE_KEY_BASE64 = os.getenv("SHOPFLOW_LICENSE_PRIVATE_KEY_BASE64", "")
ADMIN_API_TOKEN = os.getenv("SHOPFLOW_ADMIN_TOKEN", "")
WEBHOOK_SECRET = os.getenv("SHOPFLOW_WEBHOOK_SECRET", "")
DB_PATH = Path(os.getenv("SHOPFLOW_LICENSE_DB", "data/license_activations.db"))


def _clean(value: str) -> str:
    return "".join(str(value).split()).upper()


def _get_conn() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS paid_activations (
            tx_ref TEXT PRIMARY KEY,
            device_code TEXT NOT NULL,
            customer_phone TEXT NOT NULL DEFAULT '',
            plan TEXT NOT NULL,
            tier TEXT NOT NULL,
            amount_tsh INTEGER NOT NULL,
            activation_key TEXT NOT NULL,
            activation_key_hash TEXT,
            paid_at TEXT NOT NULL
        )
        """
    )
    columns = {row["name"] for row in conn.execute("PRAGMA table_info(paid_activations)")}
    if "customer_phone" not in columns:
        conn.execute("ALTER TABLE paid_activations ADD COLUMN customer_phone TEXT NOT NULL DEFAULT ''")
    if "activation_key_hash" not in columns:
        conn.execute("ALTER TABLE paid_activations ADD COLUMN activation_key_hash TEXT")
    conn.commit()
    return conn


def _validate_device_code(device_code: str) -> str:
    code = _clean(device_code)
    if not re.fullmatch(r"SF-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}", code):
        raise HTTPException(status_code=422, detail="Device Code format is invalid.")
    return code


def _validate_tx_ref(tx_ref: str) -> str:
    reference = _clean(tx_ref)
    if len(reference) < 4:
        raise HTTPException(status_code=422, detail="Payment Reference must contain at least four characters.")
    return reference


def _normalize_phone(phone: str | None) -> str:
    if not phone:
        return ""
    value = phone.strip()
    digits = re.sub(r"\D", "", value)
    if not re.fullmatch(r"\+?[0-9 ()-]+", value) or not 8 <= len(digits) <= 15:
        raise HTTPException(status_code=422, detail="Customer phone number is invalid.")
    return value


def compute_activation_key(
    device_code: str,
    tier: LicenseTier,
    tx_ref: str,
    issued_at: str,
) -> str:
    code = _validate_device_code(device_code)
    clean_ref = _validate_tx_ref(tx_ref)
    if not LICENSE_PRIVATE_KEY_BASE64:
        raise HTTPException(
            status_code=500,
            detail="SHOPFLOW_LICENSE_PRIVATE_KEY_BASE64 haijasanidiwa.",
        )
    try:
        seed = base64.b64decode(LICENSE_PRIVATE_KEY_BASE64, validate=True)
        private_key = Ed25519PrivateKey.from_private_bytes(seed)
    except Exception as error:
        raise HTTPException(
            status_code=500,
            detail="Hati ya siri ya activation key si sahihi.",
        ) from error

    license_id_raw = code.encode("utf-8")
    license_id = f"SF-{hashlib.sha256(license_id_raw).hexdigest()[0:16].upper()}"
    payload = {
        "license_id": license_id,
        "owner_name": "ShopFlow Activation",
        "device_code": code,
        "payment_reference": clean_ref,
        "license_type": "FULL" if tier == "FULL" else "INSTALLMENT",
        "tier": tier,
        "issued_at": issued_at,
        "max_devices": 1,
        "expires_at": None,
        "status": "ACTIVE",
    }
    payload_bytes = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    signature = private_key.sign(payload_bytes)
    payload_b64 = base64.urlsafe_b64encode(payload_bytes).decode("ascii").rstrip("=")
    signature_b64 = base64.urlsafe_b64encode(signature).decode("ascii").rstrip("=")
    return f"SF1.{payload_b64}.{signature_b64}"


def _activation_key_for_record(row: sqlite3.Row) -> str:
    stored_key = row["activation_key"]
    if stored_key:
        return stored_key
    key = compute_activation_key(
        row["device_code"],
        row["tier"],
        row["tx_ref"],
        row["paid_at"],
    )
    expected_hash = row["activation_key_hash"] or ""
    actual_hash = hashlib.sha256(key.encode("utf-8")).hexdigest()
    if not hmac.compare_digest(actual_hash, expected_hash):
        raise HTTPException(status_code=500, detail="Activation record integrity check failed.")
    return key


def _record_paid_tx(
    tx_ref: str,
    device_code: str,
    plan: PlanChoice,
    amount_tsh: int,
    customer_phone: str | None = None,
) -> dict:
    clean_ref = _clean(tx_ref)
    clean_device = _validate_device_code(device_code)
    clean_phone = _normalize_phone(customer_phone)
    tier, required_amount = PLAN_CONFIG[plan]

    if amount_tsh < required_amount:
        raise HTTPException(
            status_code=400,
            detail=f"Kiasi hakitoshi kwa mpango {plan}. Kinachotakiwa ni TSH {required_amount}.",
        )

    now_iso = datetime.now(timezone.utc).isoformat()

    with _get_conn() as conn:
        conn.execute("BEGIN IMMEDIATE")
        existing = conn.execute(
            "SELECT * FROM paid_activations WHERE tx_ref = ?",
            (clean_ref,),
        ).fetchone()
        if existing:
            if (
                existing["device_code"] != clean_device
                or existing["plan"] != plan
                or existing["amount_tsh"] != amount_tsh
                or (clean_phone and existing["customer_phone"] and existing["customer_phone"] != clean_phone)
            ):
                raise HTTPException(
                    status_code=409,
                    detail="This payment reference is already linked to a different activation record.",
                )
            if clean_phone and not existing["customer_phone"]:
                conn.execute(
                    "UPDATE paid_activations SET customer_phone = ? WHERE tx_ref = ?",
                    (clean_phone, clean_ref),
                )
            return {
                "tx_ref": existing["tx_ref"],
                "device_code": existing["device_code"],
                "customer_phone": existing["customer_phone"] or clean_phone,
                "plan": existing["plan"],
                "tier": existing["tier"],
                "amount_tsh": existing["amount_tsh"],
                "activation_key": _activation_key_for_record(existing),
                "paid_at": existing["paid_at"],
            }

        key = compute_activation_key(clean_device, tier, clean_ref, now_iso)
        key_hash = hashlib.sha256(key.encode("utf-8")).hexdigest()

        conn.execute(
            """
            INSERT INTO paid_activations (
                tx_ref, device_code, customer_phone, plan, tier, amount_tsh,
                activation_key, activation_key_hash, paid_at
            ) VALUES (?, ?, ?, ?, ?, ?, '', ?, ?)
            """,
            (clean_ref, clean_device, clean_phone, plan, tier, amount_tsh, key_hash, now_iso),
        )
        conn.commit()

    return {
        "tx_ref": clean_ref,
        "device_code": clean_device,
        "customer_phone": clean_phone,
        "plan": plan,
        "tier": tier,
        "amount_tsh": amount_tsh,
        "activation_key": key,
        "paid_at": now_iso,
    }


class WebhookPayload(BaseModel):
    tx_ref: str = Field(min_length=4)
    device_code: str = Field(pattern=r"^SF-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$")
    customer_phone: str | None = Field(default=None, max_length=32)
    plan: PlanChoice
    amount_tsh: int = Field(gt=0)
    status: str

    @field_validator("device_code", mode="before")
    @classmethod
    def clean_device_code(cls, value: str) -> str:
        return _clean(value)

    @field_validator("tx_ref", mode="before")
    @classmethod
    def clean_tx_ref(cls, value: str) -> str:
        return _clean(value)


class ClaimPayload(BaseModel):
    tx_ref: str = Field(min_length=4)
    device_code: str = Field(pattern=r"^SF-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$")

    @field_validator("device_code", mode="before")
    @classmethod
    def clean_device_code(cls, value: str) -> str:
        return _clean(value)

    @field_validator("tx_ref", mode="before")
    @classmethod
    def clean_tx_ref(cls, value: str) -> str:
        return _clean(value)


class AdminActivationPayload(BaseModel):
    tx_ref: str = Field(min_length=4)
    device_code: str = Field(pattern=r"^SF-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$")
    customer_phone: str = Field(min_length=8, max_length=32)
    plan: PlanChoice
    amount_tsh: int = Field(gt=0)

    @field_validator("device_code", mode="before")
    @classmethod
    def clean_device_code(cls, value: str) -> str:
        return _clean(value)

    @field_validator("tx_ref", mode="before")
    @classmethod
    def clean_tx_ref(cls, value: str) -> str:
        return _clean(value)

    @field_validator("customer_phone")
    @classmethod
    def validate_customer_phone(cls, value: str) -> str:
        return _normalize_phone(value)


def _require_super_admin(current_user: User = Depends(get_current_user)) -> User:
    if not is_trusted_super_admin(current_user):
        raise HTTPException(status_code=403, detail="Super admin access is required.")
    return current_user


@router.post("/webhook")
def payment_webhook(
    payload: WebhookPayload,
    x_webhook_secret: str = Header(default=""),
):
    if not WEBHOOK_SECRET:
        raise HTTPException(status_code=503, detail="Payment webhook is not configured.")
    if not hmac.compare_digest(x_webhook_secret, WEBHOOK_SECRET):
        raise HTTPException(status_code=401, detail="Webhook secret si sahihi.")
    if payload.status.strip().upper() != "PAID":
        return {"accepted": False, "status": payload.status}
    record = _record_paid_tx(
        tx_ref=payload.tx_ref,
        device_code=payload.device_code,
        customer_phone=payload.customer_phone,
        plan=payload.plan,
        amount_tsh=payload.amount_tsh,
    )
    return {"accepted": True, **record}


@router.post("/admin-approve")
def admin_approve(
    payload: WebhookPayload,
    x_admin_token: str = Header(default=""),
):
    if not ADMIN_API_TOKEN:
        raise HTTPException(status_code=503, detail="Admin payment approval is not configured.")
    if not hmac.compare_digest(x_admin_token, ADMIN_API_TOKEN):
        raise HTTPException(status_code=401, detail="Admin token si sahihi.")
    record = _record_paid_tx(
        tx_ref=payload.tx_ref,
        device_code=payload.device_code,
        customer_phone=payload.customer_phone,
        plan=payload.plan,
        amount_tsh=payload.amount_tsh,
    )
    return {"approved": True, **record}


@router.get("/admin/pending")
def list_paid_activation_records(_: User = Depends(_require_super_admin)):
    with _get_conn() as conn:
        rows = conn.execute(
            "SELECT tx_ref, device_code, customer_phone, plan, tier, amount_tsh, "
            "activation_key, activation_key_hash, paid_at "
            "FROM paid_activations ORDER BY paid_at DESC"
        ).fetchall()
    return [
        {
            "tx_ref": row["tx_ref"],
            "device_code": row["device_code"],
            "customer_phone": row["customer_phone"],
            "plan": row["plan"],
            "tier": row["tier"],
            "amount_tsh": row["amount_tsh"],
            "activation_key": _activation_key_for_record(row),
            "paid_at": row["paid_at"],
        }
        for row in rows
    ]


@router.post("/admin/create")
def create_activation_for_super_admin(
    payload: AdminActivationPayload,
    _: User = Depends(_require_super_admin),
):
    record = _record_paid_tx(
        tx_ref=payload.tx_ref,
        device_code=payload.device_code,
        customer_phone=payload.customer_phone,
        plan=payload.plan,
        amount_tsh=payload.amount_tsh,
    )
    return {"approved": True, **record}


@router.post("/claim")
def claim_activation(payload: ClaimPayload):
    clean_ref = _validate_tx_ref(payload.tx_ref)
    clean_device = _validate_device_code(payload.device_code)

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
        "activation_key": _activation_key_for_record(row),
    }
