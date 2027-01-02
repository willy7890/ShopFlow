from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator


class RegisterRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=160)
    email: EmailStr
    phone: str | None = Field(default=None, max_length=32)
    password: str = Field(min_length=12, max_length=128)
    business_name: str = Field(min_length=2, max_length=180)
    business_type: str = Field(default="retail", max_length=60)
    country_code: str = Field(default="TZ", min_length=2, max_length=2, pattern="^[A-Z]{2}$")
    currency: str = Field(default="TZS", min_length=3, max_length=3, pattern="^[A-Z]{3}$")
    preferred_language: str = Field(default="sw", pattern="^(sw|en)$")

    @field_validator("email", mode="before")
    @classmethod
    def normalize_email(cls, value):
        return value.strip() if isinstance(value, str) else value

    @field_validator("password")
    @classmethod
    def validate_password_strength(cls, value: str) -> str:
        if not any(char.islower() for char in value) or not any(char.isupper() for char in value) or not any(char.isdigit() for char in value) or not any(not char.isalnum() for char in value):
            raise ValueError("Password must include uppercase and lowercase letters, a number, and a symbol.")
        return value
class LoginRequest(BaseModel):
    email: EmailStr
    password: str

    @field_validator("email", mode="before")
    @classmethod
    def normalize_email(cls, value):
        return value.strip().casefold() if isinstance(value, str) else value


class AdminBootstrapRequest(BaseModel):
    password: str = Field(min_length=1, max_length=128)


class RefreshRequest(BaseModel):
    refresh_token: str


class UserOut(BaseModel):
    id: str
    full_name: str
    email: EmailStr
    phone: str | None
    preferred_language: str
    is_super_admin: bool = False
    model_config = ConfigDict(from_attributes=True)


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    user: UserOut


class RegistrationOut(BaseModel):
    account_id: str
    full_name: str
    email: EmailStr
    verification_required: bool = False
    email_sent: bool
    delivery_configured: bool
    message: str


class ResendVerificationRequest(BaseModel):
    email: EmailStr

    @field_validator("email", mode="before")
    @classmethod
    def normalize_email(cls, value):
        return value.strip().casefold() if isinstance(value, str) else value


class ResendVerificationOut(BaseModel):
    message: str
    delivery_configured: bool
    delivery_sent: bool | None = None


class VerifyEmailRequest(BaseModel):
    token: str = Field(min_length=32, max_length=200)


class VerifyEmailOut(BaseModel):
    verified: bool = True
    message: str


class PasswordResetRequest(BaseModel):
    token: str = Field(min_length=32, max_length=200)
    new_password: str = Field(min_length=12, max_length=128)

    @field_validator("new_password")
    @classmethod
    def validate_password_strength(cls, value: str) -> str:
        if not any(char.islower() for char in value) or not any(char.isupper() for char in value) or not any(char.isdigit() for char in value) or not any(not char.isalnum() for char in value):
            raise ValueError("Password must include uppercase and lowercase letters, a number, and a symbol.")
        return value


class PasswordRecoveryRequestCreate(BaseModel):
    account_id: str = Field(min_length=1, max_length=64)
    identity: str = Field(min_length=3, max_length=255)
    reason: str = Field(min_length=10, max_length=1000)

    @field_validator("account_id", "identity", "reason", mode="before")
    @classmethod
    def trim_recovery_fields(cls, value: str) -> str:
        return value.strip() if isinstance(value, str) else value


class PasswordRecoveryRequestCreated(BaseModel):
    reference: str
    message: str


class PasswordRecoveryStatusOut(BaseModel):
    status: Literal["received", "approved", "rejected", "completed"]
    message: str


class PasswordRecoveryApproval(BaseModel):
    ownership_confirmed: bool
    verification_method: Literal[
        "registered_email",
        "registered_phone",
        "business_records",
        "support_callback",
    ]
    verification_notes: str = Field(min_length=10, max_length=1000)

    @field_validator("verification_notes", mode="before")
    @classmethod
    def trim_verification_notes(cls, value: str) -> str:
        return value.strip() if isinstance(value, str) else value


class PasswordRecoveryRejection(BaseModel):
    reason: str = Field(min_length=5, max_length=1000)

    @field_validator("reason", mode="before")
    @classmethod
    def trim_rejection_reason(cls, value: str) -> str:
        return value.strip() if isinstance(value, str) else value


class PasswordRecoveryAuditOut(BaseModel):
    id: str
    actor_user_id: str | None
    action: str
    details: dict[str, str | int | bool | None]
    created_at: datetime


class PasswordRecoveryAdminOut(BaseModel):
    id: str
    account_id: str
    customer_name: str | None
    email: EmailStr | None
    phone: str | None
    identity_type: str
    reason: str
    status: Literal["pending", "approved", "rejected", "completed"]
    delivery_status: Literal["not_sent", "pending", "sent", "failed"]
    verification_method: str | None
    verification_notes: str | None
    approved_by_user_id: str | None
    approved_at: datetime | None
    rejected_by_user_id: str | None
    rejected_at: datetime | None
    rejection_reason: str | None
    reset_expires_at: datetime | None
    completed_at: datetime | None
    submitted_at: datetime
    audit_history: list[PasswordRecoveryAuditOut]
