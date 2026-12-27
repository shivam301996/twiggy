from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select, update
from sqlalchemy.orm import Session, joinedload

from app.auth import (
    build_profile_out,
    consume_password_reset_token,
    create_eval_user_and_token,
    create_password_reset_token,
    get_current_user,
    get_current_user_and_token,
    hash_password,
    issue_token,
    resolve_city_location,
    send_password_reset_email,
    verify_password,
)
from app.config import settings
from app.db import get_db
from app.models import ApiToken, User, UserProfile, new_id, utcnow
from app.schemas import (
    AuthResponse,
    ChangePasswordRequest,
    EvalTokenRequest,
    EvalTokenResponse,
    ForgotPasswordRequest,
    ForgotPasswordResponse,
    LoginRequest,
    ProfileOut,
    ProfileUpdate,
    ResetPasswordRequest,
    SignupRequest,
)

router = APIRouter(prefix="/api", tags=["auth"])


@router.post("/auth/signup", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
def signup(payload: SignupRequest, db: Session = Depends(get_db)) -> AuthResponse:
    existing = db.execute(select(User).where(User.email == payload.email)).scalar_one_or_none()
    if existing is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Email already registered")

    city, address, lat, lng = resolve_city_location(
        payload.city, payload.address, payload.lat, payload.lng
    )
    uid = new_id("usr_")
    user = User(
        id=uid,
        email=payload.email,
        name=payload.name.strip(),
        password_hash=hash_password(payload.password),
        is_eval=False,
    )
    profile = UserProfile(
        user_id=uid,
        address=address,
        city=city,
        lat=lat,
        lng=lng,
        diet=payload.diet,
        allergens=payload.allergens,
        default_budget=payload.default_budget,
    )
    db.add(user)
    db.add(profile)
    db.flush()
    user.profile = profile
    token = issue_token(db, user, label="signup")
    db.commit()
    db.refresh(user)
    return AuthResponse(token=token, user=build_profile_out(user))


@router.post("/auth/login", response_model=AuthResponse)
def login(payload: LoginRequest, db: Session = Depends(get_db)) -> AuthResponse:
    user = db.execute(
        select(User).options(joinedload(User.profile)).where(User.email == payload.email)
    ).scalar_one_or_none()
    if user is None or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )
    token = issue_token(db, user, label="login")
    db.commit()
    return AuthResponse(token=token, user=build_profile_out(user))


@router.post("/auth/logout")
def logout(
    pair: tuple[User, ApiToken] = Depends(get_current_user_and_token),
    db: Session = Depends(get_db),
) -> dict:
    _, token_row = pair
    token_row.revoked_at = utcnow()
    db.commit()
    return {"ok": True, "message": "Token revoked"}


@router.post("/auth/forgot-password", response_model=ForgotPasswordResponse)
def forgot_password(
    payload: ForgotPasswordRequest,
    db: Session = Depends(get_db),
) -> ForgotPasswordResponse:
    """Issue a single-use password reset code (sent via SMTP when configured, else demo mode)."""
    user = db.execute(
        select(User).where(User.email == payload.email, User.is_eval.is_(False))
    ).scalar_one_or_none()

    ttl = max(1, settings.password_reset_ttl_minutes)
    generic_msg = (
        f"If an account exists for {payload.email}, a password reset code "
        f"(valid for {ttl} minutes) has been generated."
    )

    if user is None:
        delivery = "email" if settings.smtp_host else "demo"
        return ForgotPasswordResponse(
            ok=True,
            message=generic_msg,
            reset_delivery=delivery,
            expires_in_minutes=ttl,
            demo_reset_code=None,
        )

    raw_token = create_password_reset_token(db, user)
    sent_via_email = send_password_reset_email(user.email, raw_token)
    if sent_via_email:
        return ForgotPasswordResponse(
            ok=True,
            message=generic_msg,
            reset_delivery="email",
            expires_in_minutes=ttl,
            demo_reset_code=None,
        )

    return ForgotPasswordResponse(
        ok=True,
        message=(
            "Email service is not configured — use the demo single-use reset code below "
            f"(valid for {ttl} minutes)."
            if settings.password_reset_demo_mode
            else generic_msg
        ),
        reset_delivery="demo",
        expires_in_minutes=ttl,
        demo_reset_code=raw_token if settings.password_reset_demo_mode else None,
    )


@router.post("/auth/reset-password")
def reset_password(
    payload: ResetPasswordRequest,
    db: Session = Depends(get_db),
) -> dict:
    """Reset a user's password using a valid, unexpired, single-use reset code."""
    ok = consume_password_reset_token(db, payload.email, payload.token, payload.new_password)
    if not ok:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired reset code. Please request a new one.",
        )
    return {
        "ok": True,
        "message": "Password reset successfully. Please log in with your new password.",
    }


@router.post("/auth/change-password")
def change_password(
    payload: ChangePasswordRequest,
    pair: tuple[User, ApiToken] = Depends(get_current_user_and_token),
    db: Session = Depends(get_db),
) -> dict:
    """Change the signed-in user's password and revoke other active sessions."""
    user, token_row = pair
    if user.is_eval:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Password change is not available for eval tokens.",
        )
    if not verify_password(payload.current_password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Current password is incorrect.",
        )
    if payload.new_password == payload.current_password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="New password must be different from your current password.",
        )

    now = utcnow()
    user.password_hash = hash_password(payload.new_password)
    db.add(user)
    db.execute(
        update(ApiToken)
        .where(
            ApiToken.user_id == user.id,
            ApiToken.id != token_row.id,
            ApiToken.revoked_at.is_(None),
        )
        .values(revoked_at=now)
    )
    db.commit()
    return {
        "ok": True,
        "message": "Password changed successfully. Other active sessions have been signed out.",
    }


@router.get("/profile", response_model=ProfileOut)
def get_profile(user: User = Depends(get_current_user)) -> ProfileOut:
    return build_profile_out(user)


@router.patch("/profile", response_model=ProfileOut)
def update_profile(
    payload: ProfileUpdate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ProfileOut:
    profile = user.profile
    if payload.name is not None:
        user.name = payload.name.strip()
    if payload.city is not None:
        city_changed = payload.city.strip().lower() != (profile.city or "").strip().lower()
        city, default_addr, default_lat, default_lng = resolve_city_location(
            payload.city, payload.address, payload.lat, payload.lng
        )
        profile.city = city
        if payload.address is not None or city_changed:
            profile.address = default_addr
        if payload.lat is not None or city_changed or profile.lat is None:
            profile.lat = default_lat
        if payload.lng is not None or city_changed or profile.lng is None:
            profile.lng = default_lng
    else:
        if payload.address is not None:
            profile.address = payload.address.strip()
        if payload.lat is not None:
            profile.lat = payload.lat
        if payload.lng is not None:
            profile.lng = payload.lng
    if payload.diet is not None:
        profile.diet = payload.diet
    if payload.phone is not None:
        profile.phone = payload.phone
    if payload.allergens is not None:
        profile.allergens = payload.allergens
    if payload.default_budget is not None:
        profile.default_budget = payload.default_budget
    if payload.onboarding_completed is not None:
        profile.onboarding_completed = payload.onboarding_completed

    db.add(user)
    db.add(profile)
    db.commit()
    db.refresh(user)
    return build_profile_out(user)


@router.post("/eval/token", response_model=EvalTokenResponse)
def eval_token(payload: EvalTokenRequest, db: Session = Depends(get_db)) -> EvalTokenResponse:
    """Create a fresh isolated user with the requested profile and return a usable Bearer token."""
    raw_token, user = create_eval_user_and_token(db, payload)
    return EvalTokenResponse(
        token=raw_token,
        user_id=user.id,
        profile=build_profile_out(user),
    )
