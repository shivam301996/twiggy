from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
import hashlib
import secrets
import smtplib

import bcrypt
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select, update
from sqlalchemy.orm import Session, joinedload

from app.config import CITY_CENTROIDS, CITY_DEFAULT_ADDRESSES, settings
from app.db import get_db
from app.models import ApiToken, PasswordResetToken, User, UserProfile, new_id, utcnow
from app.schemas import EvalTokenRequest, ProfileOut

bearer_scheme = HTTPBearer(auto_error=False)


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode("utf-8"), password_hash.encode("utf-8"))
    except ValueError:
        return False


def hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def resolve_city_location(
    city: str,
    address: str | None = None,
    lat: float | None = None,
    lng: float | None = None,
) -> tuple[str, str, float, float]:
    matched_city = city.strip()
    for canonical in CITY_CENTROIDS:
        if canonical.lower() == matched_city.lower():
            matched_city = canonical
            break
    default_lat, default_lng = CITY_CENTROIDS.get(matched_city, CITY_CENTROIDS["Bengaluru"])
    default_addr = CITY_DEFAULT_ADDRESSES.get(matched_city, f"Central {matched_city}")
    return (
        matched_city,
        address.strip() if address and address.strip() else default_addr,
        lat if lat is not None else default_lat,
        lng if lng is not None else default_lng,
    )


def issue_token(db: Session, user: User, label: str = "session") -> str:
    raw_token = f"twg_{secrets.token_urlsafe(32)}"
    token_row = ApiToken(
        user_id=user.id,
        token_hash=hash_token(raw_token),
        label=label,
        expires_at=utcnow() + timedelta(hours=settings.token_ttl_hours),
    )
    db.add(token_row)
    db.flush()
    return raw_token


def build_profile_out(user: User) -> ProfileOut:
    p = user.profile
    return ProfileOut(
        user_id=user.id,
        email=user.email,
        name=user.name,
        is_eval=user.is_eval,
        address=p.address,
        phone=getattr(p, "phone", None),
        city=p.city,
        lat=p.lat,
        lng=p.lng,
        diet=p.diet,  # type: ignore[arg-type]
        allergens=list(p.allergens or []),
        default_budget=p.default_budget,
        onboarding_completed=bool(getattr(p, "onboarding_completed", False)),
    )


def create_eval_user_and_token(db: Session, payload: EvalTokenRequest) -> tuple[str, User]:
    city, address, lat, lng = resolve_city_location(
        payload.city, payload.address, payload.lat, payload.lng
    )
    uid = new_id("eval_")
    user = User(
        id=uid,
        email=f"{uid}@eval.twiggy.local",
        name=f"Eval User ({city})",
        password_hash=hash_password(secrets.token_urlsafe(24)),
        is_eval=True,
    )
    profile = UserProfile(
        user_id=uid,
        address=address,
        city=city,
        lat=lat,
        lng=lng,
        diet=payload.diet,
        allergens=payload.allergens,
        default_budget=payload.budget,
    )
    db.add(user)
    db.add(profile)
    db.flush()
    user.profile = profile
    raw_token = issue_token(db, user, label="eval")
    db.commit()
    db.refresh(user)
    return raw_token, user


def _as_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def resolve_user_from_token(db: Session, raw_token: str) -> tuple[User, ApiToken] | None:
    if not raw_token:
        return None
    stmt = (
        select(ApiToken)
        .options(joinedload(ApiToken.user).joinedload(User.profile))
        .where(ApiToken.token_hash == hash_token(raw_token))
    )
    token_row = db.execute(stmt).scalar_one_or_none()
    if token_row is None:
        return None
    if token_row.revoked_at is not None:
        return None
    if _as_utc(token_row.expires_at) <= utcnow():
        return None
    return token_row.user, token_row


def get_current_user_and_token(
    request: Request,
    creds: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> tuple[User, ApiToken]:
    raw_token = creds.credentials if creds else None
    if not raw_token:
        # Also allow SSE query token if needed later, strictly opt-in
        raw_token = request.query_params.get("token")
    if not raw_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing Bearer token",
            headers={"WWW-Authenticate": "Bearer"},
        )
    resolved = resolve_user_from_token(db, raw_token)
    if resolved is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid, expired, or revoked token",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return resolved


def get_current_user(
    pair: tuple[User, ApiToken] = Depends(get_current_user_and_token),
) -> User:
    return pair[0]


def create_password_reset_token(db: Session, user: User) -> str:
    """Invalidate prior unused reset tokens and mint a single-use expiring reset code."""
    now = utcnow()
    db.execute(
        update(PasswordResetToken)
        .where(
            PasswordResetToken.user_id == user.id,
            PasswordResetToken.used_at.is_(None),
        )
        .values(used_at=now)
    )
    raw_token = f"twgr_{secrets.token_urlsafe(12)}"
    reset_row = PasswordResetToken(
        user_id=user.id,
        token_hash=hash_token(raw_token),
        expires_at=now + timedelta(minutes=max(1, settings.password_reset_ttl_minutes)),
    )
    db.add(reset_row)
    db.commit()
    return raw_token


def send_password_reset_email(to_email: str, raw_token: str) -> bool:
    """Send reset code over SMTP when configured. Returns True if sent via email."""
    if not settings.smtp_host:
        return False
    msg = EmailMessage()
    msg["Subject"] = "Reset your Twiggy & Genie password"
    msg["From"] = settings.smtp_from
    msg["To"] = to_email
    msg.set_content(
        f"Hello,\n\nUse this single-use code to reset your Twiggy & Genie password "
        f"(valid for {settings.password_reset_ttl_minutes} minutes):\n\n"
        f"{raw_token}\n\n"
        f"If you did not request this, you can safely ignore this message.\n"
    )
    try:
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=10) as server:
            server.starttls()
            if settings.smtp_user and settings.smtp_password:
                server.login(settings.smtp_user, settings.smtp_password)
            server.send_message(msg)
        return True
    except Exception:
        return False


def consume_password_reset_token(
    db: Session, email: str, raw_token: str, new_password: str
) -> bool:
    """Validate and atomically consume a reset token, update password, and revoke active sessions."""
    user = db.execute(
        select(User).where(User.email == email, User.is_eval.is_(False))
    ).scalar_one_or_none()
    if user is None:
        return False

    reset_row = db.execute(
        select(PasswordResetToken).where(
            PasswordResetToken.user_id == user.id,
            PasswordResetToken.token_hash == hash_token(raw_token),
        )
    ).scalar_one_or_none()
    if reset_row is None or reset_row.used_at is not None:
        return False
    if _as_utc(reset_row.expires_at) <= utcnow():
        return False

    now = utcnow()
    consumed = db.execute(
        update(PasswordResetToken)
        .where(
            PasswordResetToken.id == reset_row.id,
            PasswordResetToken.used_at.is_(None),
        )
        .values(used_at=now)
    )
    if consumed.rowcount != 1:
        db.rollback()
        return False

    user.password_hash = hash_password(new_password)
    db.add(user)
    db.execute(
        update(ApiToken)
        .where(ApiToken.user_id == user.id, ApiToken.revoked_at.is_(None))
        .values(revoked_at=now)
    )
    db.commit()
    return True
