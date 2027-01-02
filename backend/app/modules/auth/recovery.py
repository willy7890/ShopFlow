from datetime import datetime, timedelta, timezone
import hashlib
import hmac
import json
import logging
import secrets
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import hash_token
from app.modules.auth.email import send_password_reset_email
from app.modules.auth.models import (
    PasswordRecoveryAttempt,
    PasswordRecoveryAuditEvent,
    PasswordRecoveryRequest,
    PasswordResetToken,
    User,
)
from app.modules.auth.schemas import PasswordRecoveryApproval

logger = logging.getLogger(__name__)

PUBLIC_MESSAGES = {
    "received": "If the account details match, your request is awaiting review. Track it with this reference.",
    "approved": "Your request was approved. Check the account's verified email for the secure reset link.",
    "rejected": "Your request was rejected. Contact ShopFlow support if you need help.",
    "completed": "Your password was reset. Sign in with your new password.",
}


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _requester_hash(client_host: str | None) -> str:
    host = client_host or "unknown"
    return hmac.new(
        settings.SECRET_KEY.encode("utf-8"),
        host.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()


def _record_attempt(
    db: Session,
    *,
    operation: str,
    client_host: str | None,
    maximum: int,
) -> bool:
    now = _now()
    requester_hash = _requester_hash(client_host)
    db.query(PasswordRecoveryAttempt).filter(
        PasswordRecoveryAttempt.created_at < now - timedelta(days=1)
    ).delete(synchronize_session=False)
    recent_count = db.query(PasswordRecoveryAttempt).filter(
        PasswordRecoveryAttempt.operation == operation,
        PasswordRecoveryAttempt.requester_hash == requester_hash,
        PasswordRecoveryAttempt.created_at >= now - timedelta(hours=1),
    ).count()
    if recent_count >= maximum:
        db.commit()
        return False
    db.add(PasswordRecoveryAttempt(
        operation=operation,
        requester_hash=requester_hash,
        created_at=now,
    ))
    db.commit()
    return True


def _audit(
    db: Session,
    recovery_request: PasswordRecoveryRequest,
    action: str,
    actor_user_id: str | None = None,
    details: dict[str, str | int | bool | None] | None = None,
) -> None:
    db.add(PasswordRecoveryAuditEvent(
        recovery_request_id=recovery_request.id,
        actor_user_id=actor_user_id,
        action=action,
        details_json=json.dumps(details or {}, sort_keys=True),
    ))


def _new_reference() -> str:
    return secrets.token_urlsafe(24)


def submit_recovery_request(
    db: Session,
    *,
    account_id: str,
    identity: str,
    reason: str,
    client_host: str | None,
) -> str:
    if not settings.password_reset_delivery_configured:
        raise HTTPException(
            status_code=503,
            detail="Online password recovery is not configured. Your local business data remains available.",
        )

    reference = _new_reference()
    allowed = _record_attempt(
        db,
        operation="request",
        client_host=client_host,
        maximum=settings.PASSWORD_RECOVERY_IP_MAX_PER_HOUR,
    )
    if not allowed:
        return reference

    try:
        normalized_account_id = str(UUID(account_id))
    except (ValueError, AttributeError):
        return reference

    user = db.get(User, normalized_account_id)
    if not user or not user.is_active:
        return reference

    identity_type = "email" if "@" in identity else "phone"
    if identity_type == "email":
        matches_identity = user.email.strip().casefold() == identity.strip().casefold()
    else:
        submitted_phone = "".join(character for character in identity if character in "0123456789")
        registered_phone = "".join(character for character in (user.phone or "") if character in "0123456789")
        matches_identity = bool(submitted_phone) and hmac.compare_digest(submitted_phone, registered_phone)
    if not matches_identity:
        return reference

    now = _now()
    recent_requests = db.query(PasswordRecoveryRequest).filter(
        PasswordRecoveryRequest.user_id == user.id,
        PasswordRecoveryRequest.submitted_at >= now - timedelta(hours=1),
    ).count()
    if recent_requests >= min(settings.PASSWORD_RESET_MAX_PER_HOUR, 3):
        return reference

    recovery_request = PasswordRecoveryRequest(
        reference_hash=hash_token(reference),
        user_id=user.id,
        account_id=user.id,
        identity_type=identity_type,
        reason=reason.strip(),
        status="pending",
        delivery_status="not_sent",
        submitted_at=now,
        updated_at=now,
    )
    db.add(recovery_request)
    db.flush()
    _audit(db, recovery_request, "request_submitted", details={"identity_type": identity_type})
    db.commit()
    return reference


def recovery_status(db: Session, reference: str, client_host: str | None) -> dict[str, str]:
    if not _record_attempt(
        db,
        operation="status",
        client_host=client_host,
        maximum=settings.PASSWORD_RECOVERY_STATUS_MAX_PER_HOUR,
    ):
        return {"status": "received", "message": PUBLIC_MESSAGES["received"]}

    recovery_request = db.query(PasswordRecoveryRequest).filter(
        PasswordRecoveryRequest.reference_hash == hash_token(reference)
    ).first()
    public_status = "received"
    if recovery_request:
        if recovery_request.status == "approved" and recovery_request.delivery_status == "sent":
            public_status = "approved"
        elif recovery_request.status in {"rejected", "completed"}:
            public_status = recovery_request.status
    return {"status": public_status, "message": PUBLIC_MESSAGES[public_status]}


def allow_password_reset_attempt(db: Session, client_host: str | None) -> bool:
    return _record_attempt(
        db,
        operation="reset",
        client_host=client_host,
        maximum=settings.PASSWORD_RECOVERY_RESET_MAX_PER_HOUR,
    )


def _admin_out(db: Session, recovery_request: PasswordRecoveryRequest) -> dict:
    user = db.get(User, recovery_request.user_id) if recovery_request.user_id else None
    events = (
        db.query(PasswordRecoveryAuditEvent)
        .filter(PasswordRecoveryAuditEvent.recovery_request_id == recovery_request.id)
        .order_by(PasswordRecoveryAuditEvent.created_at.asc())
        .all()
    )
    audit_history = []
    for event in events:
        try:
            details = json.loads(event.details_json)
        except (TypeError, json.JSONDecodeError):
            details = {}
        audit_history.append({
            "id": event.id,
            "actor_user_id": event.actor_user_id,
            "action": event.action,
            "details": details if isinstance(details, dict) else {},
            "created_at": event.created_at,
        })
    return {
        "id": recovery_request.id,
        "account_id": recovery_request.account_id,
        "customer_name": user.full_name if user else None,
        "email": user.email if user else None,
        "phone": user.phone if user else None,
        "identity_type": recovery_request.identity_type,
        "reason": recovery_request.reason,
        "status": recovery_request.status,
        "delivery_status": recovery_request.delivery_status,
        "verification_method": recovery_request.verification_method,
        "verification_notes": recovery_request.verification_notes,
        "approved_by_user_id": recovery_request.approved_by_user_id,
        "approved_at": recovery_request.approved_at,
        "rejected_by_user_id": recovery_request.rejected_by_user_id,
        "rejected_at": recovery_request.rejected_at,
        "rejection_reason": recovery_request.rejection_reason,
        "reset_expires_at": recovery_request.reset_expires_at,
        "completed_at": recovery_request.completed_at,
        "submitted_at": recovery_request.submitted_at,
        "audit_history": audit_history,
    }


def list_recovery_requests(
    db: Session,
    *,
    status: str | None,
    search: str | None,
    offset: int,
    limit: int,
) -> list[dict]:
    query = db.query(PasswordRecoveryRequest).outerjoin(
        User, PasswordRecoveryRequest.user_id == User.id
    )
    if status:
        query = query.filter(PasswordRecoveryRequest.status == status)
    if search:
        term = f"%{search.strip()}%"
        query = query.filter(or_(
            PasswordRecoveryRequest.account_id.ilike(term),
            User.full_name.ilike(term),
            User.email.ilike(term),
            User.phone.ilike(term),
        ))
    records = (
        query.order_by(PasswordRecoveryRequest.submitted_at.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )
    return [_admin_out(db, record) for record in records]


def get_recovery_request(db: Session, request_id: str) -> dict:
    recovery_request = db.get(PasswordRecoveryRequest, request_id)
    if not recovery_request:
        raise HTTPException(status_code=404, detail="Recovery request not found.")
    return _admin_out(db, recovery_request)


def _issue_and_send_reset_link(
    db: Session,
    recovery_request: PasswordRecoveryRequest,
    admin: User,
) -> None:
    if not settings.password_reset_delivery_configured:
        raise HTTPException(status_code=503, detail="Secure recovery email delivery is not configured.")
    user = db.get(User, recovery_request.user_id) if recovery_request.user_id else None
    if not user or not user.is_active:
        raise HTTPException(status_code=409, detail="The account no longer has an eligible verified email.")

    now = _now()
    db.query(User).filter(User.id == user.id).with_for_update().first()
    recent_tokens = (
        db.query(PasswordResetToken)
        .filter(
            PasswordResetToken.user_id == user.id,
            PasswordResetToken.created_at >= now - timedelta(hours=1),
        )
        .order_by(PasswordResetToken.created_at.desc())
        .all()
    )
    latest_created = recent_tokens[0].created_at if recent_tokens else None
    if latest_created and latest_created.tzinfo is None:
        latest_created = latest_created.replace(tzinfo=timezone.utc)
    if len(recent_tokens) >= settings.PASSWORD_RESET_MAX_PER_HOUR or (
        latest_created
        and now - latest_created < timedelta(seconds=settings.PASSWORD_RESET_RESEND_COOLDOWN_SECONDS)
    ):
        raise HTTPException(status_code=429, detail="Reset email requests are temporarily rate limited.")
    db.query(PasswordResetToken).filter(
        PasswordResetToken.user_id == user.id,
        PasswordResetToken.consumed_at.is_(None),
        PasswordResetToken.revoked_at.is_(None),
    ).update({PasswordResetToken.revoked_at: now}, synchronize_session=False)
    raw_token = secrets.token_urlsafe(32)
    token = PasswordResetToken(
        user_id=user.id,
        recovery_request_id=recovery_request.id,
        token_hash=hash_token(raw_token),
        expires_at=now + timedelta(minutes=settings.PASSWORD_RESET_TOKEN_MINUTES),
        created_at=now,
    )
    recovery_request.delivery_status = "pending"
    recovery_request.reset_expires_at = token.expires_at
    recovery_request.updated_at = now
    db.add(token)
    db.commit()

    try:
        send_password_reset_email(user.email, raw_token)
    except Exception as error:
        token.revoked_at = _now()
        recovery_request.delivery_status = "failed"
        recovery_request.reset_expires_at = None
        recovery_request.updated_at = _now()
        _audit(db, recovery_request, "reset_email_failed", admin.id, {
            "error_type": type(error).__name__,
        })
        db.commit()
        logger.warning(
            "ShopFlow recovery email delivery failed (request_id=%s actor_id=%s error_type=%s)",
            recovery_request.id,
            admin.id,
            type(error).__name__,
        )
        raise HTTPException(
            status_code=503,
            detail="Approval is saved, but reset email delivery failed. Retry delivery from the recovery queue.",
        ) from error

    recovery_request.delivery_status = "sent"
    recovery_request.updated_at = _now()
    _audit(db, recovery_request, "reset_email_sent", admin.id)
    db.commit()


def approve_recovery_request(
    db: Session,
    *,
    request_id: str,
    admin: User,
    approval: PasswordRecoveryApproval,
) -> dict:
    recovery_request = (
        db.query(PasswordRecoveryRequest)
        .filter(PasswordRecoveryRequest.id == request_id)
        .with_for_update()
        .first()
    )
    if not recovery_request:
        raise HTTPException(status_code=404, detail="Recovery request not found.")
    if recovery_request.status != "pending":
        raise HTTPException(status_code=409, detail="Only pending recovery requests can be approved.")
    if not approval.ownership_confirmed:
        raise HTTPException(status_code=422, detail="Confirm account ownership before approving.")
    if recovery_request.identity_type == "phone" and approval.verification_method not in {
        "registered_phone", "support_callback"
    }:
        raise HTTPException(status_code=422, detail="Verify a phone request using the registered phone or a support callback.")
    if recovery_request.identity_type == "email" and approval.verification_method == "registered_phone":
        raise HTTPException(status_code=422, detail="The verification method must match the submitted identity.")

    user = db.get(User, recovery_request.user_id) if recovery_request.user_id else None
    if not user or not user.is_active:
        raise HTTPException(status_code=409, detail="The account no longer has an eligible verified email.")
    if not settings.password_reset_delivery_configured:
        raise HTTPException(status_code=503, detail="Secure recovery email delivery is not configured.")

    now = _now()
    recovery_request.status = "approved"
    recovery_request.delivery_status = "pending"
    recovery_request.verification_method = approval.verification_method
    recovery_request.verification_notes = approval.verification_notes.strip()
    recovery_request.approved_by_user_id = admin.id
    recovery_request.approved_at = now
    recovery_request.updated_at = now
    _audit(db, recovery_request, "request_approved", admin.id, {
        "verification_method": approval.verification_method,
    })
    db.commit()
    _issue_and_send_reset_link(db, recovery_request, admin)
    return _admin_out(db, recovery_request)


def reject_recovery_request(
    db: Session,
    *,
    request_id: str,
    admin: User,
    reason: str,
) -> dict:
    recovery_request = (
        db.query(PasswordRecoveryRequest)
        .filter(PasswordRecoveryRequest.id == request_id)
        .with_for_update()
        .first()
    )
    if not recovery_request:
        raise HTTPException(status_code=404, detail="Recovery request not found.")
    if recovery_request.status != "pending":
        raise HTTPException(status_code=409, detail="Only pending recovery requests can be rejected.")
    now = _now()
    recovery_request.status = "rejected"
    recovery_request.rejection_reason = reason.strip()
    recovery_request.rejected_by_user_id = admin.id
    recovery_request.rejected_at = now
    recovery_request.updated_at = now
    _audit(db, recovery_request, "request_rejected", admin.id)
    db.commit()
    return _admin_out(db, recovery_request)


def resend_recovery_link(db: Session, *, request_id: str, admin: User) -> dict:
    recovery_request = (
        db.query(PasswordRecoveryRequest)
        .filter(PasswordRecoveryRequest.id == request_id)
        .with_for_update()
        .first()
    )
    if not recovery_request:
        raise HTTPException(status_code=404, detail="Recovery request not found.")
    if recovery_request.status != "approved":
        raise HTTPException(status_code=409, detail="Only approved recovery requests can receive a reset link.")
    _audit(db, recovery_request, "reset_email_resent", admin.id)
    db.commit()
    _issue_and_send_reset_link(db, recovery_request, admin)
    return _admin_out(db, recovery_request)
