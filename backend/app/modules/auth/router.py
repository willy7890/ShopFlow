from fastapi import APIRouter, Depends, Header, HTTPException, Request
from fastapi.responses import HTMLResponse
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import get_current_user
from app.modules.auth.models import User
from app.modules.auth.schemas import (
    LoginRequest,
    AdminBootstrapRequest,
    RefreshRequest,
    RegistrationOut,
    RegisterRequest,
    PasswordResetRequest,
    PasswordRecoveryRequestCreate,
    PasswordRecoveryRequestCreated,
    PasswordRecoveryStatusOut,
    ResendVerificationOut,
    ResendVerificationRequest,
    TokenResponse,
    UserOut,
    VerifyEmailOut,
    VerifyEmailRequest,
)
from app.modules.auth.service import (
    authenticate_user,
    bootstrap_configured_super_admin,
    refresh_session,
    register_user,
    resend_email_verification,
    reset_password,
    revoke_refresh_session,
    verify_email_token,
)
from app.modules.auth.recovery import (
    allow_password_reset_attempt,
    recovery_status,
    submit_recovery_request,
)

router = APIRouter()


@router.post("/register", response_model=RegistrationOut, status_code=201)
def register(payload: RegisterRequest, db: Session = Depends(get_db)):
    return register_user(db, payload)


@router.post("/resend-verification", response_model=ResendVerificationOut)
def resend_verification(
    payload: ResendVerificationRequest,
    db: Session = Depends(get_db),
):
    return resend_email_verification(db, payload.email)


@router.get("/verify-email", response_class=HTMLResponse)
def verify_email_page():
    return HTMLResponse(
        """<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">
        <meta name="referrer" content="no-referrer"><title>ShopFlow email verification</title>
        <style>body{font-family:sans-serif;max-width:560px;margin:12vh auto;padding:24px;color:#17191c}
        main{padding:24px;border:1px solid #e4e7ec;border-radius:16px}h1{font-size:24px}</style></head>
        <body><main><h1 id="title">Verify your email</h1><p id="message">Select the button to confirm this email address.</p>
        <button id="verify" hidden style="padding:12px 18px;border:0;border-radius:10px;background:#f47b20;color:#fff;font-weight:700">Verify email address</button></main>
        <script>
        const title=document.getElementById('title');
        const message=document.getElementById('message');
        const button=document.getElementById('verify');
        const token=new URLSearchParams(location.hash.slice(1)).get('token');
        history.replaceState(null,'',location.pathname+location.search);
        if(!token){title.textContent='Email not verified';message.textContent='This link is invalid or incomplete.';}
        else{
          button.hidden=false;
          button.addEventListener('click',async()=>{
            button.disabled=true;
            message.textContent='Verifying…';
            try{
              const response=await fetch(location.pathname+location.search,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token})});
              const result=await response.json();
              title.textContent=response.ok?'Email verified':'Email not verified';
              message.textContent=result.message||'This verification link is invalid or expired.';
              button.hidden=true;
            }catch(_){button.disabled=false;message.textContent='Could not verify. Check your connection and try again.';}
          });
        }
        </script></body></html>""",
        headers={
            "Cache-Control": "no-store",
            "Referrer-Policy": "no-referrer",
            "Content-Security-Policy": "default-src 'none'; connect-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'",
        },
    )


@router.post("/verify-email", response_model=VerifyEmailOut)
def verify_email(payload: VerifyEmailRequest, db: Session = Depends(get_db)):
    try:
        verify_email_token(db, payload.token)
    except HTTPException as error:
        raise error
    return {
        "verified": True,
        "message": "Your ShopFlow email is verified. Return to the app and sign in.",
    }


@router.get("/password-reset", response_class=HTMLResponse)
def password_reset_page():
    return HTMLResponse(
        """<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">
        <meta name="referrer" content="no-referrer"><meta name="robots" content="noindex,nofollow"><title>Reset ShopFlow password</title>
        <style>body{font-family:sans-serif;max-width:560px;margin:12vh auto;padding:24px;color:#17191c}main{padding:24px;border:1px solid #e4e7ec;border-radius:16px}input,button{box-sizing:border-box;width:100%;padding:12px;margin:8px 0}button{border:0;border-radius:10px;background:#f47b20;color:#fff;font-weight:700}</style></head>
        <body><main><h1>Reset your password</h1><p id="message">Choose a new password to continue.</p>
        <form id="form" hidden><label>New password<input id="password" type="password" minlength="12" maxlength="128" autocomplete="new-password" required></label>
        <label>Confirm new password<input id="confirm" type="password" minlength="12" maxlength="128" autocomplete="new-password" required></label>
        <small>Use at least 12 characters with uppercase and lowercase letters, a number, and a symbol.</small><button id="submit">Reset password</button></form></main>
        <script>const message=document.getElementById('message'),form=document.getElementById('form'),button=document.getElementById('submit'),password=document.getElementById('password'),confirm=document.getElementById('confirm');
        const token=new URLSearchParams(location.hash.slice(1)).get('token');history.replaceState(null,'',location.pathname+location.search);
        if(!token){message.textContent='This reset link is invalid or incomplete.';}else{form.hidden=false;form.addEventListener('submit',async(event)=>{event.preventDefault();if(password.value!==confirm.value){message.textContent='The passwords do not match.';confirm.focus();return;}button.disabled=true;message.textContent='Resetting password…';
        try{const response=await fetch(location.pathname+'/confirm',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token,new_password:password.value})});const result=await response.json();message.textContent=response.ok?result.message:(typeof result.detail==='string'?result.detail:'Password reset failed. Check the password and try again.');if(response.ok)form.hidden=true;else button.disabled=false;}
        catch(_){button.disabled=false;message.textContent='Could not reset the password. Check your connection and try again.';}});}</script></body></html>""",
        headers={
            "Cache-Control": "no-store",
            "Referrer-Policy": "no-referrer",
            "Content-Security-Policy": "default-src 'none'; connect-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
        },
    )


@router.post(
    "/password-recovery/requests",
    response_model=PasswordRecoveryRequestCreated,
    status_code=202,
)
def create_password_recovery_request(
    payload: PasswordRecoveryRequestCreate,
    request: Request,
    db: Session = Depends(get_db),
):
    reference = submit_recovery_request(
        db,
        account_id=payload.account_id,
        identity=payload.identity,
        reason=payload.reason,
        client_host=request.client.host if request.client else None,
    )
    return {
        "reference": reference,
        "message": "If the account details match, your request is awaiting review. Track it with this reference.",
    }


@router.get(
    "/password-recovery/requests/{reference}",
    response_model=PasswordRecoveryStatusOut,
)
def get_password_recovery_status(
    reference: str,
    request: Request,
    db: Session = Depends(get_db),
):
    return recovery_status(
        db,
        reference,
        request.client.host if request.client else None,
    )


@router.post("/password-reset/confirm")
def confirm_password_reset(
    payload: PasswordResetRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    if not allow_password_reset_attempt(
        db,
        request.client.host if request.client else None,
    ):
        raise HTTPException(status_code=429, detail="Too many reset attempts. Try again later.")
    reset_password(db, payload.token, payload.new_password)
    return {"message": "Your password has been reset. Return to ShopFlow and sign in."}


@router.post("/login", response_model=TokenResponse)
def login(payload: LoginRequest, db: Session = Depends(get_db)):
    return authenticate_user(db, payload.email, payload.password)


@router.post("/admin/bootstrap", response_model=TokenResponse)
def bootstrap_admin(
    payload: AdminBootstrapRequest,
    bootstrap_secret: str = Header(..., alias="X-Super-Admin-Bootstrap-Secret"),
    db: Session = Depends(get_db),
):
    return bootstrap_configured_super_admin(
        db,
        payload.password,
        bootstrap_secret,
    )


@router.post("/refresh", response_model=TokenResponse)
def refresh(payload: RefreshRequest, db: Session = Depends(get_db)):
    return refresh_session(db, payload.refresh_token)


@router.post("/logout", status_code=204)
def logout(payload: RefreshRequest, db: Session = Depends(get_db)):
    revoke_refresh_session(db, payload.refresh_token)


@router.get("/me", response_model=UserOut)
def me(current_user: User = Depends(get_current_user)):
    return current_user
