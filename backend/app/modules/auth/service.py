from datetime import datetime, timedelta, timezone
import hmac
import logging
import json

from fastapi import HTTPException
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import hash_password, verify_password, create_access_token, new_refresh_token, hash_token
from app.modules.auth.models import (
    EmailVerificationToken,
    PasswordRecoveryAuditEvent,
    PasswordRecoveryRequest,
    PasswordResetToken,
    User,
    RefreshSession,
)
from app.modules.subscriptions.models import SubscriptionAuditLog
from app.modules.businesses.models import Business, Store, Membership

logger = logging.getLogger(__name__)


def _normalize_email(email: str) -> str:
    return email.strip().casefold()


def _issue_session(db: Session, user: User) -> dict:
    raw_refresh = new_refresh_token()
    session = RefreshSession(
        user_id=user.id,
        token_hash=hash_token(raw_refresh),
        expires_at=datetime.now(timezone.utc) + timedelta(days=settings.REFRESH_TOKEN_DAYS),
    )
    db.add(session)
    db.flush()
    return {
        "access_token": create_access_token(subject=user.id),
        "refresh_token": raw_refresh,
        "token_type": "bearer",
        "user": user,
    }


def register_user(db: Session, data) -> dict:
    email = _normalize_email(data.email)
    if db.query(User).filter(func.lower(func.trim(User.email)) == email).first():
        raise HTTPException(status_code=409, detail="Email is already registered")
    if data.phone and db.query(User).filter(User.phone == data.phone).first():
        raise HTTPException(status_code=409, detail="Phone number is already registered")

    try:
        user = User(
            full_name=data.full_name.strip(),
            # Preserve the address the customer entered for delivery. Lookup
            # and uniqueness checks use the normalized form above.
            email=data.email.strip(),
            phone=data.phone,
            password_hash=hash_password(data.password),
            preferred_language=data.preferred_language,
            is_super_admin=False,
            is_email_verified=True,
        )
        db.add(user)
        db.flush()

        business = Business(
            name=data.business_name.strip(),
            business_type=data.business_type,
            country_code=data.country_code,
            currency=data.currency,
        )
        db.add(business)
        db.flush()

        store = Store(business_id=business.id, name="Main Store", code="MAIN")
        db.add(store)
        db.flush()

        membership = Membership(
            business_id=business.id,
            user_id=user.id,
            role="owner",
            store_access=[store.id],
        )
        db.add(membership)
        db.commit()
        db.refresh(user)
    except IntegrityError as error:
        db.rollback()
        if db.query(User).filter(func.lower(func.trim(User.email)) == email).first():
            raise HTTPException(status_code=409, detail="Email is already registered") from error
        if data.phone and db.query(User).filter(User.phone == data.phone).first():
            raise HTTPException(status_code=409, detail="Phone number is already registered") from error
        raise
    except Exception:
        db.rollback()
        raise

    return {
        "account_id": user.id,
        "full_name": user.full_name,
        "email": user.email,
        "verification_required": False,
        "email_sent": False,
        "delivery_configured": settings.email_delivery_configured,
        "message": "Your account is ready. You can sign in now.",
    }


def authenticate_user(db: Session, email: str, password: str) -> dict:
    normalized_email = _normalize_email(email)
    user = db.query(User).filter(func.lower(func.trim(User.email)) == normalized_email).first()
    if not user or not user.is_active or not verify_password(password, user.password_hash):
        raise HTTPException(status_code=401, detail="Incorrect email or password")
    configured_admin_email = _normalize_email(settings.SUPER_ADMIN_EMAIL)
    if normalized_email == configured_admin_email and not user.is_super_admin:
        raise HTTPException(status_code=403, detail="Configured Super Admin bootstrap is required.")
    result = _issue_session(db, user)
    user.last_login_at = datetime.now(timezone.utc)
    db.commit()
    return result


def bootstrap_configured_super_admin(
    db: Session,
    password: str,
    bootstrap_secret: str,
) -> dict:
    configured_email = _normalize_email(settings.SUPER_ADMIN_EMAIL)
    configured_secret = settings.SUPER_ADMIN_BOOTSTRAP_SECRET
    if not configured_email or not configured_secret:
        raise HTTPException(status_code=503, detail="Super admin bootstrap is not configured.")
    if not hmac.compare_digest(bootstrap_secret, configured_secret):
        raise HTTPException(status_code=403, detail="Invalid bootstrap credentials.")

    user = db.query(User).filter(func.lower(func.trim(User.email)) == configured_email).with_for_update().first()
    if not user or not user.is_active or not verify_password(password, user.password_hash):
        raise HTTPException(status_code=401, detail="Incorrect email or password.")

    other_admin = db.query(User).filter(
        User.is_super_admin.is_(True),
        User.id != user.id,
    ).first()
    if other_admin:
        raise HTTPException(status_code=409, detail="A super admin is already configured.")

    now = datetime.now(timezone.utc)
    user.is_email_verified = True
    if not user.is_super_admin:
        user.is_super_admin = True
        db.add(SubscriptionAuditLog(
            user_id=user.id,
            event_type="super_admin_bootstrapped",
            details={"email": user.email, "method": "configured_bootstrap"},
        ))
    db.query(EmailVerificationToken).filter(
        EmailVerificationToken.user_id == user.id,
        EmailVerificationToken.consumed_at.is_(None),
        EmailVerificationToken.revoked_at.is_(None),
    ).update({EmailVerificationToken.revoked_at: now}, synchronize_session=False)

    user.last_login_at = now
    result = _issue_session(db, user)
    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        raise HTTPException(status_code=409, detail="A super admin is already configured.") from error
    return result


def issue_email_verification(db: Session, user: User) -> tuple[bool, bool]:
    """Email verification has been disabled; keep the legacy call as a no-op."""
    return False, False


def resend_email_verification(db: Session, email: str) -> dict:
    return {
        "message": "If this account needs verification and email delivery is available, a message will be sent.",
        "delivery_configured": settings.email_delivery_configured,
        "delivery_sent": None,
    }


def reset_password(db: Session, raw_token: str, new_password: str) -> None:
    token = db.query(PasswordResetToken).filter(
        PasswordResetToken.token_hash == hash_token(raw_token)
    ).with_for_update().first()
    now = datetime.now(timezone.utc)
    if not token or token.consumed_at is not None or token.revoked_at is not None:
        raise HTTPException(status_code=400, detail="This password reset link is invalid or has already been used.")
    recovery_request = (
        db.get(PasswordRecoveryRequest, token.recovery_request_id)
        if token.recovery_request_id
        else None
    )
    if (
        not recovery_request
        or recovery_request.status != "approved"
        or recovery_request.delivery_status != "sent"
    ):
        token.revoked_at = now
        db.commit()
        raise HTTPException(status_code=400, detail="This password reset link is invalid or has already been used.")
    expires_at = token.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at <= now:
        token.revoked_at = now
        db.commit()
        raise HTTPException(status_code=400, detail="This password reset link has expired. Request another.")
    user = db.get(User, token.user_id)
    if not user or not user.is_active:
        token.revoked_at = now
        db.commit()
        raise HTTPException(status_code=400, detail="This password reset link is no longer valid.")
    user.password_hash = hash_password(new_password)
    user.password_changed_at = now
    token.consumed_at = now
    recovery_request.status = "completed"
    recovery_request.completed_at = now
    recovery_request.updated_at = now
    db.add(PasswordRecoveryAuditEvent(
        recovery_request_id=recovery_request.id,
        action="password_reset_completed",
        details_json=json.dumps({}, sort_keys=True),
        created_at=now,
    ))
    db.query(PasswordResetToken).filter(
        PasswordResetToken.user_id == user.id,
        PasswordResetToken.id != token.id,
        PasswordResetToken.consumed_at.is_(None),
        PasswordResetToken.revoked_at.is_(None),
    ).update({PasswordResetToken.revoked_at: now}, synchronize_session=False)
    db.query(RefreshSession).filter(
        RefreshSession.user_id == user.id,
        RefreshSession.revoked_at.is_(None),
    ).update({RefreshSession.revoked_at: now}, synchronize_session=False)
    db.commit()


def verify_email_token(db: Session, raw_token: str) -> None:
    token = db.query(EmailVerificationToken).filter(
        EmailVerificationToken.token_hash == hash_token(raw_token)
    ).with_for_update().first()
    now = datetime.now(timezone.utc)
    if not token or token.consumed_at is not None or token.revoked_at is not None:
        raise HTTPException(status_code=400, detail="This verification link is invalid or has already been used.")
    expires_at = token.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at <= now:
        token.revoked_at = now
        db.commit()
        raise HTTPException(status_code=400, detail="This verification link has expired. Request a new one.")

    user = db.get(User, token.user_id)
    if not user or not user.is_active:
        token.revoked_at = now
        db.commit()
        raise HTTPException(status_code=400, detail="This verification link is no longer valid.")
    user.is_email_verified = True
    token.consumed_at = now
    db.query(EmailVerificationToken).filter(
        EmailVerificationToken.user_id == user.id,
        EmailVerificationToken.id != token.id,
        EmailVerificationToken.consumed_at.is_(None),
        EmailVerificationToken.revoked_at.is_(None),
    ).update({EmailVerificationToken.revoked_at: now}, synchronize_session=False)
    db.commit()


def refresh_session(db: Session, raw_token: str) -> dict:
    session = db.query(RefreshSession).filter(RefreshSession.token_hash == hash_token(raw_token)).first()
    now = datetime.now(timezone.utc)
    if not session or session.revoked_at is not None or session.expires_at.replace(tzinfo=timezone.utc) <= now:
        raise HTTPException(status_code=401, detail="Refresh token is invalid or expired")
    user = db.get(User, session.user_id)
    if not user or not user.is_active:
        raise HTTPException(status_code=401, detail="User account is inactive")
    session.revoked_at = now
    result = _issue_session(db, user)
    db.commit()
    return result


def revoke_refresh_session(db: Session, raw_token: str) -> None:
    session = db.query(RefreshSession).filter(RefreshSession.token_hash == hash_token(raw_token)).first()
    if session and session.revoked_at is None:
        session.revoked_at = datetime.now(timezone.utc)
        db.commit()
