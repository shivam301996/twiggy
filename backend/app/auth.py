from datetime import datetime, timedelta, timezone
import hashlib
import secrets

import bcrypt
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.config import CITY_CENTROIDS, CITY_DEFAULT_ADDRESSES, settings
from app.db import get_db
from app.models import ApiToken, User, UserProfile, new_id, utcnow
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
