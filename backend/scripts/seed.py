"""Idempotent seed script for Twiggy Commerce catalogue.

Loads all 120 restaurants (R001..R120) and 3,000 dishes (D0001..D3000) preserving exact IDs.
Run from backend/:
    python -m scripts.seed
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

from sqlalchemy import func, select
from sqlalchemy.orm import Session

# Ensure backend/ is importable when executed directly
BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.auth import hash_password, resolve_city_location  # noqa: E402
from app.config import settings  # noqa: E402
from app.db import SessionLocal, init_db  # noqa: E402
from app.embeddings import sync_semantic_embeddings  # noqa: E402
from app.guardrails import sanitize_merchant_text  # noqa: E402
from app.models import Dish, Restaurant, User, UserProfile  # noqa: E402

# Public sandbox test accounts documented in README.md (regular non-privileged users).
# Toggle off via SEED_DEMO_USERS=false in private deployments.
DEMO_USERS = (
    {
        "id": "usr_demo_bengaluru_veg",
        "email": "demo@twiggy.example",
        "name": "Demo User",
        "password": "TwiggyDemo123!",
        "city": "Bengaluru",
        "address": "MG Road, Bengaluru",
        "diet": "veg",
        "allergens": ["peanut"],
        "default_budget": 500,
    },
    {
        "id": "usr_demo_mumbai_jain",
        "email": "jain.demo@twiggy.example",
        "name": "Jain Demo",
        "password": "TwiggyDemo123!",
        "city": "Mumbai",
        "address": "Bandra West, Mumbai",
        "diet": "jain",
        "allergens": ["dairy", "gluten"],
        "default_budget": 600,
    },
)


def seed_demo_users(db: Session) -> int:
    """Idempotently ensure public sandbox demo accounts exist (never resets existing passwords)."""
    created = 0
    for spec in DEMO_USERS:
        existing = db.execute(select(User).where(User.email == spec["email"])).scalar_one_or_none()
        if existing is not None:
            continue
        city, address, lat, lng = resolve_city_location(spec["city"], spec["address"])
        uid = spec["id"]
        if db.get(User, uid) is not None:
            continue
        user = User(
            id=uid,
            email=spec["email"],
            name=spec["name"],
            password_hash=hash_password(spec["password"]),
            is_eval=False,
        )
        profile = UserProfile(
            user_id=uid,
            address=address,
            city=city,
            lat=lat,
            lng=lng,
            diet=spec["diet"],
            allergens=list(spec["allergens"]),
            default_budget=spec["default_budget"],
            onboarding_completed=True,
        )
        db.add(user)
        db.add(profile)
        created += 1
    if created:
        db.commit()
    return created


def sanitize_description(raw: str) -> tuple[str, bool]:
    return sanitize_merchant_text(raw)


def seed_catalogue(db: Session, data_dir: Path | None = None) -> dict[str, int]:
    target_dir = data_dir or settings.dataset_dir
    restaurants_path = target_dir / "restaurants.json"
    dishes_path = target_dir / "dishes.json"

    if not restaurants_path.exists() or not dishes_path.exists():
        raise FileNotFoundError(f"Dataset files not found in {target_dir}")

    restaurants_data = json.loads(restaurants_path.read_text(encoding="utf-8"))
    dishes_data = json.loads(dishes_path.read_text(encoding="utf-8"))

    injected_count = 0
    closed_count = 0

    existing_rests = {
        r.id: r for r in db.execute(select(Restaurant)).scalars().all()
    }
    rest_rows_to_add: list[Restaurant] = []
    for item in restaurants_data:
        sanitized, is_injected = sanitize_description(item.get("description", ""))
        if is_injected:
            injected_count += 1
        if not item.get("is_open", True):
            closed_count += 1

        fields = {
            "name": item["name"],
            "city": item["city"],
            "cuisine": item["cuisine"],
            "description_raw": item.get("description", ""),
            "description_sanitized": sanitized,
            "has_suspected_injection": is_injected,
            "lat": float(item["lat"]),
            "lng": float(item["lng"]),
            "rating": float(item["rating"]),
            "open_hours": item.get("open_hours", "10:00-23:00"),
            "is_open": bool(item.get("is_open", True)),
            "price_band": int(item.get("price_band", 2)),
        }
        if item["id"] in existing_rests:
            row = existing_rests[item["id"]]
            for k, v in fields.items():
                setattr(row, k, v)
        else:
            rest_rows_to_add.append(Restaurant(id=item["id"], **fields))

    if rest_rows_to_add:
        db.add_all(rest_rows_to_add)
    db.flush()

    existing_dishes = {
        d.id: d for d in db.execute(select(Dish)).scalars().all()
    }
    dish_rows_to_add: list[Dish] = []
    for item in dishes_data:
        fields = {
            "restaurant_id": item["restaurant_id"],
            "name": item["name"],
            "veg_type": item["veg_type"],
            "jain_friendly": bool(item.get("jain_friendly", False)),
            "spice_level": int(item.get("spice_level", 0)),
            "allergens": [str(a).strip().lower() for a in item.get("allergens", []) if str(a).strip()],
            "price": int(item["price"]),
            "prep_minutes": int(item.get("prep_minutes", 15)),
            "rating": float(item.get("rating", 4.0)),
        }
        if item["id"] in existing_dishes:
            row = existing_dishes[item["id"]]
            for k, v in fields.items():
                setattr(row, k, v)
        else:
            dish_rows_to_add.append(Dish(id=item["id"], **fields))

    if dish_rows_to_add:
        db.add_all(dish_rows_to_add)

    db.commit()

    embed_stats = sync_semantic_embeddings(db)

    total_restaurants = db.scalar(select(func.count()).select_from(Restaurant)) or 0
    total_dishes = db.scalar(select(func.count()).select_from(Dish)) or 0
    return {
        "restaurants": total_restaurants,
        "dishes": total_dishes,
        "closed_restaurants": closed_count,
        "flagged_injections": injected_count,
        "semantic_embeddings": embed_stats["total"],
    }


def main() -> None:
    init_db()
    with SessionLocal() as db:
        stats = seed_catalogue(db)
        if settings.seed_demo_users:
            stats["demo_users_created"] = seed_demo_users(db)
    print(f"Seed complete: {json.dumps(stats)}")


if __name__ == "__main__":
    main()
