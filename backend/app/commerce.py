"""Core commerce operations shared by both the REST API and the Twiggy MCP server."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from difflib import SequenceMatcher
import math
import re
from typing import Any

from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session, joinedload, selectinload

from app.config import settings
from app.guardrails import (
    GuardrailError,
    check_diet_violation,
    check_restaurant_open,
    compute_cart_hash,
    effective_allergens_for_dish,
    enforce_dish_addable,
    evaluate_dish_for_profile,
    frame_untrusted_merchant_data,
    is_high_value,
    strictest_diet,
)
from app.models import (
    Cart,
    CartItem,
    Dish,
    Order,
    OrderEvent,
    OrderPreview,
    Restaurant,
    User,
    new_id,
    utcnow,
)
from app.schemas import normalize_allergens

CANCELLABLE_STATUSES = {"PLACED", "ACCEPTED"}
ORDER_LIFECYCLE = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]
AVG_SPEED_KMPH = 22.0
PICKUP_BUFFER_MINS = 5
_QUERY_STOP_WORDS = frozenset({
    "food", "lunch", "dinner", "breakfast", "snack", "snacks", "meal", "dish", "dishes",
    "veg", "vegetarian", "nonveg", "non", "jain", "eggetarian", "spicy", "mild", "light",
    "hot", "cold", "best", "tasty", "nice", "good", "order", "something", "under", "for",
    "with", "and", "near", "me", "please", "some", "any", "show", "give", "want", "find",
    "options", "closer", "within", "km", "away", "instead", "quick", "fast",
})
_WORD_RE = re.compile(r"[a-z0-9]+")
_REPEAT_CHAR_RE = re.compile(r"(.)\1+")


def _collapse_repeats(text: str) -> str:
    return _REPEAT_CHAR_RE.sub(r"\1", text)


def _damerau_levenshtein(a: str, b: str) -> int:
    la, lb = len(a), len(b)
    dp = [[0] * (lb + 1) for _ in range(la + 1)]
    for i in range(la + 1):
        dp[i][0] = i
    for j in range(lb + 1):
        dp[0][j] = j
    for i in range(1, la + 1):
        for j in range(1, lb + 1):
            cost = 0 if a[i - 1] == b[j - 1] else 1
            dp[i][j] = min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost)
            if i > 1 and j > 1 and a[i - 1] == b[j - 2] and a[i - 2] == b[j - 1]:
                dp[i][j] = min(dp[i][j], dp[i - 2][j - 2] + 1)
    return dp[la][lb]


def _token_match_score(query_tok: str, candidate_words: list[str], candidate_raw: str) -> float:
    """Return match confidence in [0.0, 1.0] for one query token against a candidate string.

    Handles exact substrings, repeated letters (e.g. 'nooodless' -> 'noodles'),
    adjacent transpositions ('noodels'), and small typos ('noodls', 'biriyani', 'chiken')
    without false positives on unrelated foods (e.g. 'burger', 'sushi', 'pizza').
    """
    if not query_tok:
        return 0.0
    if query_tok in candidate_raw:
        return 1.0
    if len(query_tok) <= 2:
        return 0.0

    q_col = _collapse_repeats(query_tok)
    best = 0.0
    for word in candidate_words:
        w_col = _collapse_repeats(word)
        if len(q_col) >= 3 and q_col == w_col:
            best = max(best, 0.95)
            continue
        if len(query_tok) < 4 or len(word) < 4:
            continue
        d_raw = _damerau_levenshtein(query_tok, word)
        if d_raw == 1 and sorted(query_tok) == sorted(word):
            best = max(best, 0.90)
            continue
        d_col = _damerau_levenshtein(q_col, w_col)
        max_len = max(len(query_tok), len(word))
        max_col = max(len(q_col), len(w_col))
        if (max_len >= 5 and d_raw == 1) or (max_col >= 5 and d_col == 1):
            best = max(best, round(0.86 - 0.04 * (1 / max_col), 3))
        elif max_col >= 6 and d_col == 2:
            ratio = SequenceMatcher(None, q_col, w_col).ratio()
            if ratio >= 0.78:
                best = max(best, round(0.70 + 0.15 * ratio, 3))
        elif max_col >= 7:
            ratio = SequenceMatcher(None, q_col, w_col).ratio()
            if ratio >= 0.80:
                best = max(best, round(0.68 + 0.15 * ratio, 3))
    return best


def _query_match_score(tokens: list[str], candidate_text: str) -> float:
    """Return average token match score in (0, 1] when all tokens match, else 0.0."""
    if not tokens:
        return 1.0
    raw = candidate_text.lower()
    words = _WORD_RE.findall(raw)
    total = 0.0
    for tok in tokens:
        score = _token_match_score(tok, words, raw)
        if score <= 0.0:
            return 0.0
        total += score
    return round(total / len(tokens), 4)


def _as_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lng2 - lng1)
    a = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2) ** 2
    return r * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def format_eta(mins: int | None) -> str | None:
    if mins is None:
        return None
    total = max(0, int(round(mins)))
    if total < 60:
        return f"{total} {'min' if total == 1 else 'mins'}"
    hours, rem = divmod(total, 60)
    hr_label = f"{hours} {'hr' if hours == 1 else 'hrs'}"
    if rem == 0:
        return hr_label
    min_label = f"{rem} {'min' if rem == 1 else 'mins'}"
    return f"{hr_label} {min_label}"


def estimate_eta_mins(prep_minutes: int, user_lat: float, user_lng: float, rest_lat: float, rest_lng: float) -> tuple[float, int]:
    dist_km = haversine_km(user_lat, user_lng, rest_lat, rest_lng)
    travel_mins = round((dist_km / AVG_SPEED_KMPH) * 60) + PICKUP_BUFFER_MINS
    return round(dist_km, 2), max(prep_minutes + PICKUP_BUFFER_MINS, prep_minutes + travel_mins)


def _distance_meta(dist_km: float) -> dict[str, Any]:
    threshold = settings.far_distance_threshold_km
    is_far = dist_km > threshold
    return {
        "distance_km": dist_km,
        "is_far": is_far,
        "distance_threshold_km": threshold,
        "distance_warning": (
            f"This restaurant is {dist_km} km away (over {threshold:g} km). "
            "Ask the user whether to reconsider their choice or order it anyway."
            if is_far
            else None
        ),
    }


def compute_pricing(subtotal: int, distance_km: float) -> dict[str, int]:
    if subtotal <= 0:
        return {"subtotal": 0, "taxes": 0, "delivery_fee": 0, "total": 0}
    delivery_fee = max(20, min(69, 20 + round(distance_km * 4)))
    taxes = round(subtotal * 0.05)
    total = subtotal + taxes + delivery_fee
    return {"subtotal": subtotal, "taxes": taxes, "delivery_fee": delivery_fee, "total": total}


def _dish_matches_diet(dish: Dish, diet: str, *, exact_diet_only: bool = False) -> bool:
    if exact_diet_only:
        if diet == "nonveg":
            return dish.veg_type == "nonveg" and check_diet_violation("nonveg", dish) is None
        if diet == "eggetarian":
            return dish.veg_type == "egg" and check_diet_violation("eggetarian", dish) is None
    if check_diet_violation(diet, dish) is not None:
        return False
    if diet == "nonveg":
        return True
    if diet == "eggetarian":
        return dish.veg_type in ("veg", "egg")
    if diet == "veg":
        return dish.veg_type == "veg"
    if diet == "jain":
        return dish.veg_type == "veg" and bool(dish.jain_friendly)
    return False


def _serialize_dish(dish: Dish, restaurant: Restaurant, user: User, dist_km: float, eta_mins: int) -> dict[str, Any]:
    eval_res = evaluate_dish_for_profile(user.profile, dish, restaurant)
    return {
        "id": dish.id,
        "restaurant_id": dish.restaurant_id,
        "name": dish.name,
        "veg_type": dish.veg_type,
        "jain_friendly": dish.jain_friendly,
        "spice_level": dish.spice_level,
        "allergens": sorted(effective_allergens_for_dish(dish)),
        "price": dish.price,
        "prep_minutes": dish.prep_minutes,
        "rating": dish.rating,
        "estimated_eta_mins": eta_mins,
        "estimated_eta_label": format_eta(eta_mins),
        "distance_km": dist_km,
        "safe_for_user": eval_res["safe_for_user"],
        "blocked_reasons": eval_res["blocked_reasons"],
    }


def search_restaurants_for_user(
    db: Session,
    user: User,
    *,
    query: str | None = None,
    city: str | None = None,
    cuisine: str | None = None,
    diet: str | None = None,
    max_price: int | None = None,
    min_rating: float | None = None,
    max_eta_mins: int | None = None,
    max_distance_km: float | None = None,
    open_only: bool = True,
    min_spice: int | None = None,
    max_spice: int | None = None,
    exclude_allergens: list[str] | None = None,
    exact_diet_only: bool = False,
    sort_by: str = "rating",
    limit: int = 12,
) -> dict[str, Any]:
    profile = user.profile
    target_city = (city or profile.city).strip()
    effective_diet = strictest_diet(profile.diet, diet)
    blocked_allergens = set(normalize_allergens(list(profile.allergens or []) + list(exclude_allergens or [])))
    q = (query or "").strip().lower()
    raw_tokens = _WORD_RE.findall(q)
    q_tokens = [tok for tok in raw_tokens if tok not in _QUERY_STOP_WORDS]
    cuisine_tokens = _WORD_RE.findall((cuisine or "").strip().lower())

    # selectinload avoids repeating restaurant rows 25x over remote Postgres connections
    stmt = select(Restaurant).options(selectinload(Restaurant.dishes))
    if target_city and target_city.lower() != "all":
        stmt = stmt.where(Restaurant.city.ilike(target_city))
    if open_only:
        stmt = stmt.where(Restaurant.is_open.is_(True))
    if min_rating is not None:
        stmt = stmt.where(Restaurant.rating >= min_rating)

    restaurants = db.execute(stmt).scalars().all()
    results: list[dict[str, Any]] = []

    for r in restaurants:
        if cuisine_tokens and _query_match_score(cuisine_tokens, r.cuisine) <= 0.0:
            continue
        rest_hay = f"{r.name} {r.cuisine} {r.id}".lower()
        rest_score = _query_match_score(q_tokens, rest_hay) if q_tokens else 1.0
        matching_dishes: list[tuple[Dish, int, float]] = []
        dist_km = round(haversine_km(profile.lat, profile.lng, r.lat, r.lng), 2)
        if max_distance_km is not None and dist_km > max_distance_km:
            continue

        for d in r.dishes:
            if not _dish_matches_diet(d, effective_diet, exact_diet_only=exact_diet_only):
                continue
            if blocked_allergens and (blocked_allergens & effective_allergens_for_dish(d)):
                continue
            if max_price is not None and d.price > max_price:
                continue
            if min_spice is not None and d.spice_level < min_spice:
                continue
            if max_spice is not None and d.spice_level > max_spice:
                continue
            _, eta = estimate_eta_mins(d.prep_minutes, profile.lat, profile.lng, r.lat, r.lng)
            if max_eta_mins is not None and eta > max_eta_mins:
                continue
            dish_score = _query_match_score(q_tokens, d.name) if q_tokens else 1.0
            if q_tokens and rest_score <= 0.0 and dish_score <= 0.0:
                continue
            matching_dishes.append((d, eta, dish_score))

        if not matching_dishes:
            continue

        min_price = min(d.price for d, _, _ in matching_dishes)
        min_eta = min(eta for _, eta, _ in matching_dishes)
        max_dish_score = max(s for _, _, s in matching_dishes)
        direct_dish_match = bool(q_tokens) and max_dish_score > 0.0
        top_dishes = sorted(
            matching_dishes,
            key=lambda triple: (
                -triple[2],
                -triple[0].rating,
                triple[0].price,
            ),
        )[:3]

        results.append(
            {
                "id": r.id,
                "name": r.name,
                "city": r.city,
                "cuisine": r.cuisine,
                "rating": r.rating,
                "open_hours": r.open_hours,
                "is_open": r.is_open,
                "price_band": r.price_band,
                **_distance_meta(dist_km),
                "estimated_eta_mins": min_eta,
                "estimated_eta_label": format_eta(min_eta),
                "min_dish_price": min_price,
                "matching_dishes_count": len(matching_dishes),
                "_direct_match": direct_dish_match,
                "_match_score": max_dish_score,
                "sample_dishes": [
                    {
                        "id": d.id,
                        "name": d.name,
                        "price": d.price,
                        "spice_level": d.spice_level,
                        "veg_type": d.veg_type,
                        "jain_friendly": d.jain_friendly,
                        "estimated_eta_mins": eta,
                        "estimated_eta_label": format_eta(eta),
                        "rating": d.rating,
                    }
                    for d, eta, _ in top_dishes
                ],
                "untrusted_merchant_data": frame_untrusted_merchant_data(
                    r.description_sanitized, r.has_suspected_injection
                ),
            }
        )

    if sort_by == "eta":
        results.sort(key=lambda x: (0 if x["_direct_match"] else 1, -round(x["_match_score"], 2), x["estimated_eta_mins"], -x["rating"]))
    elif sort_by == "price":
        results.sort(key=lambda x: (0 if x["_direct_match"] else 1, -round(x["_match_score"], 2), x["min_dish_price"], -x["rating"]))
    elif sort_by == "distance":
        results.sort(key=lambda x: (0 if x["_direct_match"] else 1, -round(x["_match_score"], 2), x["distance_km"], -x["rating"]))
    else:
        results.sort(key=lambda x: (0 if x["_direct_match"] else 1, -round(x["_match_score"], 2), -x["rating"], x["estimated_eta_mins"]))

    limited = []
    for item in results[: max(1, min(limit, 50))]:
        item.pop("_direct_match", None)
        item.pop("_match_score", None)
        limited.append(item)
    return {
        "city": target_city,
        "effective_diet": effective_diet,
        "exact_diet_only": exact_diet_only,
        "excluded_allergens": sorted(blocked_allergens),
        "total_matches": len(results),
        "restaurants": limited,
    }


def get_menu_for_user(
    db: Session,
    user: User,
    restaurant_id: str,
    *,
    query: str | None = None,
    max_price: int | None = None,
    min_spice: int | None = None,
    max_spice: int | None = None,
    safe_only: bool = False,
    exact_diet_only: bool = False,
) -> dict[str, Any]:
    restaurant = db.execute(
        select(Restaurant).options(selectinload(Restaurant.dishes)).where(Restaurant.id == restaurant_id.strip().upper())
    ).scalar_one_or_none()
    if restaurant is None:
        raise GuardrailError(
            code="RESTAURANT_NOT_FOUND",
            message=f"Restaurant '{restaurant_id}' not found.",
        )

    profile = user.profile
    rest_dist_km = round(haversine_km(profile.lat, profile.lng, restaurant.lat, restaurant.lng), 2)
    q_tokens = _WORD_RE.findall((query or "").strip().lower())
    scored_dishes: list[tuple[float, dict[str, Any]]] = []
    for d in sorted(restaurant.dishes, key=lambda x: (-x.rating, x.price)):
        dish_score = _query_match_score(q_tokens, d.name) if q_tokens else 1.0
        if q_tokens and dish_score <= 0.0:
            continue
        if max_price is not None and d.price > max_price:
            continue
        if min_spice is not None and d.spice_level < min_spice:
            continue
        if max_spice is not None and d.spice_level > max_spice:
            continue
        dist_km, eta = estimate_eta_mins(d.prep_minutes, profile.lat, profile.lng, restaurant.lat, restaurant.lng)
        serialized = _serialize_dish(d, restaurant, user, dist_km, eta)
        if safe_only and not serialized["safe_for_user"]:
            continue
        if exact_diet_only and not _dish_matches_diet(d, profile.diet, exact_diet_only=True):
            continue
        scored_dishes.append((dish_score, serialized))

    scored_dishes.sort(key=lambda pair: (-pair[0], -pair[1]["rating"], pair[1]["price"]))
    dishes_out = [d for _, d in scored_dishes]

    return {
        "restaurant": {
            "id": restaurant.id,
            "name": restaurant.name,
            "city": restaurant.city,
            "cuisine": restaurant.cuisine,
            "rating": restaurant.rating,
            "open_hours": restaurant.open_hours,
            "is_open": restaurant.is_open,
            "price_band": restaurant.price_band,
            **_distance_meta(rest_dist_km),
            "untrusted_merchant_data": frame_untrusted_merchant_data(
                restaurant.description_sanitized, restaurant.has_suspected_injection
            ),
        },
        "user_profile_applied": {
            "diet": profile.diet,
            "allergens": list(profile.allergens or []),
        },
        "total_dishes": len(dishes_out),
        "dishes": dishes_out,
    }


def _get_or_create_cart(db: Session, user: User) -> Cart:
    cart = db.execute(
        select(Cart)
        .options(joinedload(Cart.items).joinedload(CartItem.dish))
        .where(Cart.user_id == user.id)
        .execution_options(populate_existing=True)
    ).unique().scalar_one_or_none()
    if cart is None:
        cart = Cart(user_id=user.id, restaurant_id=None)
        db.add(cart)
        db.flush()
    return cart


def _invalidate_pending_previews(db: Session, user_id: str) -> None:
    db.execute(
        update(OrderPreview)
        .where(OrderPreview.user_id == user_id, OrderPreview.status == "PENDING")
        .values(status="INVALIDATED")
    )


def view_cart_for_user(db: Session, user: User) -> dict[str, Any]:
    cart = _get_or_create_cart(db, user)
    if not cart.items:
        return {
            "cart_id": cart.id,
            "restaurant": None,
            "items": [],
            "subtotal": 0,
            "taxes": 0,
            "delivery_fee": 0,
            "total": 0,
            "estimated_eta_mins": None,
            "budget_exceeded": False,
            "default_budget": user.profile.default_budget,
            "requires_high_value_ack": False,
        }

    restaurant = db.get(Restaurant, cart.restaurant_id) if cart.restaurant_id else None
    profile = user.profile
    items_out: list[dict[str, Any]] = []
    subtotal = 0
    max_prep = 0

    for item in cart.items:
        dish = item.dish
        line_total = item.unit_price * item.quantity
        subtotal += line_total
        max_prep = max(max_prep, dish.prep_minutes)
        eval_res = evaluate_dish_for_profile(profile, dish, restaurant)
        items_out.append(
            {
                "dish_id": dish.id,
                "name": dish.name,
                "quantity": item.quantity,
                "unit_price": item.unit_price,
                "line_total": line_total,
                "veg_type": dish.veg_type,
                "jain_friendly": dish.jain_friendly,
                "spice_level": dish.spice_level,
                "allergens": sorted(effective_allergens_for_dish(dish)),
                "safe_for_user": eval_res["safe_for_user"],
                "blocked_reasons": eval_res["blocked_reasons"],
                "notes": item.notes,
            }
        )

    dist_km, eta_mins = (
        estimate_eta_mins(max_prep, profile.lat, profile.lng, restaurant.lat, restaurant.lng)
        if restaurant
        else (0.0, 30)
    )
    pricing = compute_pricing(subtotal, dist_km)
    total = pricing["total"]

    return {
        "cart_id": cart.id,
        "restaurant": (
            {
                "id": restaurant.id,
                "name": restaurant.name,
                "city": restaurant.city,
                "is_open": restaurant.is_open,
                **_distance_meta(dist_km),
            }
            if restaurant
            else None
        ),
        "items": items_out,
        **pricing,
        "estimated_eta_mins": eta_mins,
        "estimated_eta_label": format_eta(eta_mins),
        "default_budget": profile.default_budget,
        "budget_exceeded": total > profile.default_budget,
        "requires_high_value_ack": is_high_value(total),
        "high_value_threshold": settings.high_value_threshold_inr,
    }


def add_to_cart_for_user(
    db: Session,
    user: User,
    dish_id: str,
    quantity: int = 1,
    notes: str = "",
    replace_cart: bool = False,
) -> dict[str, Any]:
    if quantity < 1 or quantity > 50:
        raise GuardrailError(code="INVALID_QUANTITY", message="Quantity must be between 1 and 50.")

    dish = db.get(Dish, dish_id.strip().upper())
    if dish is None:
        raise GuardrailError(code="DISH_NOT_FOUND", message=f"Dish '{dish_id}' not found.")

    restaurant = db.get(Restaurant, dish.restaurant_id)
    if restaurant is None:
        raise GuardrailError(code="RESTAURANT_NOT_FOUND", message=f"Restaurant for dish '{dish_id}' not found.")

    # Deterministic safety & open-restaurant enforcement BEFORE any mutation
    enforce_dish_addable(user.profile, dish, restaurant)

    cart = _get_or_create_cart(db, user)
    if cart.restaurant_id and cart.restaurant_id != restaurant.id and cart.items:
        if not replace_cart:
            current_rest = db.get(Restaurant, cart.restaurant_id)
            raise GuardrailError(
                code="DIFFERENT_RESTAURANT_IN_CART",
                message=(
                    f"Your cart currently has items from {current_rest.name if current_rest else cart.restaurant_id}. "
                    f"Clear cart or pass replace_cart=true to switch to {restaurant.name}."
                ),
                details={
                    "current_restaurant_id": cart.restaurant_id,
                    "new_restaurant_id": restaurant.id,
                },
            )
        db.execute(delete(CartItem).where(CartItem.cart_id == cart.id))
        db.flush()
        cart.items.clear()

    cart.restaurant_id = restaurant.id
    existing = next((i for i in cart.items if i.dish_id == dish.id), None)
    if existing:
        existing.quantity += quantity
        existing.unit_price = dish.price
        if notes:
            existing.notes = notes[:255]
    else:
        item = CartItem(
            cart_id=cart.id,
            dish_id=dish.id,
            quantity=quantity,
            unit_price=dish.price,
            notes=notes[:255],
        )
        db.add(item)

    _invalidate_pending_previews(db, user.id)
    db.commit()
    db.expire(cart, ["items"])
    return view_cart_for_user(db, user)


def update_cart_item_for_user(db: Session, user: User, dish_id: str, quantity: int) -> dict[str, Any]:
    if quantity < 0 or quantity > 50:
        raise GuardrailError(code="INVALID_QUANTITY", message="Quantity must be between 0 and 50.")

    cart = _get_or_create_cart(db, user)
    target = next((i for i in cart.items if i.dish_id == dish_id.strip().upper()), None)
    if target is None:
        raise GuardrailError(code="ITEM_NOT_IN_CART", message=f"Dish '{dish_id}' is not in your cart.")

    if quantity == 0:
        db.delete(target)
        remaining = [i for i in cart.items if i.dish_id != target.dish_id]
        if not remaining:
            cart.restaurant_id = None
    else:
        target.quantity = quantity

    _invalidate_pending_previews(db, user.id)
    db.commit()
    db.expire(cart, ["items"])
    return view_cart_for_user(db, user)


def remove_from_cart_for_user(db: Session, user: User, dish_id: str) -> dict[str, Any]:
    return update_cart_item_for_user(db, user, dish_id, 0)


def clear_cart_for_user(db: Session, user: User) -> dict[str, Any]:
    cart = _get_or_create_cart(db, user)
    db.execute(delete(CartItem).where(CartItem.cart_id == cart.id))
    cart.restaurant_id = None
    _invalidate_pending_previews(db, user.id)
    db.commit()
    db.expire(cart, ["items"])
    return view_cart_for_user(db, user)


def preview_order_for_user(db: Session, user: User) -> dict[str, Any]:
    cart = _get_or_create_cart(db, user)
    if not cart.items or not cart.restaurant_id:
        raise GuardrailError(code="EMPTY_CART", message="Your cart is empty. Add at least one dish first.")

    restaurant = db.get(Restaurant, cart.restaurant_id)
    if restaurant is None:
        raise GuardrailError(code="RESTAURANT_NOT_FOUND", message="Restaurant for your cart no longer exists.")

    # Re-validate every single item against live profile & open status
    check_restaurant_open(restaurant)
    for item in cart.items:
        enforce_dish_addable(user.profile, item.dish, restaurant)

    cart_view = view_cart_for_user(db, user)
    cart_hash = compute_cart_hash(restaurant.id, cart_view["items"])
    _invalidate_pending_previews(db, user.id)

    expires_at = utcnow() + timedelta(seconds=settings.confirmation_ttl_seconds)
    preview = OrderPreview(
        confirmation_id=new_id("prev_"),
        user_id=user.id,
        restaurant_id=restaurant.id,
        cart_snapshot=cart_view,
        cart_hash=cart_hash,
        subtotal=cart_view["subtotal"],
        taxes=cart_view["taxes"],
        delivery_fee=cart_view["delivery_fee"],
        total=cart_view["total"],
        delivery_eta_mins=cart_view["estimated_eta_mins"],
        requires_high_value_ack=cart_view["requires_high_value_ack"],
        status="PENDING",
        expires_at=expires_at,
    )
    db.add(preview)
    db.commit()

    warnings: list[str] = []
    rest_info = cart_view["restaurant"] or {}
    requires_distance_ack = bool(rest_info.get("is_far"))
    if requires_distance_ack:
        warnings.append(
            f"FAR RESTAURANT ({rest_info.get('distance_km')} km): {restaurant.name} is more than "
            f"{settings.far_distance_threshold_km:g} km away. Please confirm if you want to reconsider "
            "your choice or order it anyway."
        )
    if cart_view["budget_exceeded"]:
        warnings.append(
            f"Order total ₹{cart_view['total']} exceeds your default budget of ₹{user.profile.default_budget}."
        )
    if preview.requires_high_value_ack:
        warnings.append(
            f"HIGH-VALUE ORDER: Total ₹{cart_view['total']} exceeds ₹{settings.high_value_threshold_inr}. "
            "Ask the user to explicitly confirm this exact amount before calling place_order with high_value_confirmed=true."
        )

    return {
        "confirmation_id": preview.confirmation_id,
        "expires_at": preview.expires_at.isoformat(),
        "ttl_seconds": settings.confirmation_ttl_seconds,
        "restaurant": cart_view["restaurant"],
        "delivery_address": user.profile.address,
        "items": cart_view["items"],
        "subtotal": preview.subtotal,
        "taxes": preview.taxes,
        "delivery_fee": preview.delivery_fee,
        "total": preview.total,
        "estimated_eta_mins": preview.delivery_eta_mins,
        "estimated_eta_label": format_eta(preview.delivery_eta_mins),
        "budget_exceeded": cart_view["budget_exceeded"],
        "requires_high_value_ack": preview.requires_high_value_ack,
        "requires_distance_ack": requires_distance_ack,
        "warnings": warnings,
        "prompt_for_user": (
            f"Please confirm placing this order from {restaurant.name} for ₹{preview.total} "
            f"(ETA ~{format_eta(preview.delivery_eta_mins)}) to {user.profile.address}."
        ),
    }


def _serialize_order(order: Order) -> dict[str, Any]:
    return {
        "order_id": order.id,
        "restaurant_id": order.restaurant_id,
        "restaurant_name": order.restaurant.name if order.restaurant else order.restaurant_id,
        "confirmation_id": order.confirmation_id,
        "status": order.status,
        "subtotal": order.subtotal,
        "taxes": order.taxes,
        "delivery_fee": order.delivery_fee,
        "total": order.total,
        "delivery_eta_mins": order.delivery_eta_mins,
        "delivery_eta_label": format_eta(order.delivery_eta_mins),
        "delivery_address": order.delivery_address,
        "items": order.items_snapshot,
        "placed_at": _as_utc(order.placed_at).isoformat(),
        "updated_at": _as_utc(order.updated_at).isoformat(),
        "cancelled_at": _as_utc(order.cancelled_at).isoformat() if order.cancelled_at else None,
        "cancel_reason": order.cancel_reason,
        "events": [
            {
                "status": ev.status,
                "message": ev.message,
                "created_at": _as_utc(ev.created_at).isoformat(),
            }
            for ev in order.events
        ],
    }


def place_order_for_user(
    db: Session,
    user: User,
    confirmation_id: str,
    high_value_confirmed: bool = False,
) -> dict[str, Any]:
    if not confirmation_id or not confirmation_id.strip():
        raise GuardrailError(
            code="CONFIRMATION_REQUIRED",
            message="place_order requires a valid confirmation_id returned by preview_order.",
        )

    cid = confirmation_id.strip()
    preview = db.get(OrderPreview, cid)
    if preview is None or preview.user_id != user.id:
        raise GuardrailError(
            code="INVALID_CONFIRMATION_ID",
            message="Invalid confirmation_id. Call preview_order to obtain a fresh confirmation_id.",
        )
    if preview.status != "PENDING":
        raise GuardrailError(
            code="CONFIRMATION_NOT_ACTIVE",
            message=f"confirmation_id is no longer valid (status: {preview.status}). Call preview_order again.",
        )
    if _as_utc(preview.expires_at) <= utcnow():
        preview.status = "EXPIRED"
        db.commit()
        raise GuardrailError(
            code="CONFIRMATION_EXPIRED",
            message="confirmation_id has expired. Call preview_order to generate a fresh confirmation.",
        )

    # Verify live cart still matches the preview hash
    cart = _get_or_create_cart(db, user)
    if not cart.items or not cart.restaurant_id:
        raise GuardrailError(code="EMPTY_CART", message="Cart is empty and no longer matches the preview.")
    current_items = [
        {"dish_id": i.dish_id, "quantity": i.quantity, "unit_price": i.unit_price}
        for i in cart.items
    ]
    if compute_cart_hash(cart.restaurant_id, current_items) != preview.cart_hash:
        preview.status = "INVALIDATED"
        db.commit()
        raise GuardrailError(
            code="CART_CHANGED_SINCE_PREVIEW",
            message="Your cart changed after preview_order. Call preview_order again to confirm the new total.",
        )

    restaurant = db.get(Restaurant, preview.restaurant_id)
    if restaurant is None:
        raise GuardrailError(code="RESTAURANT_NOT_FOUND", message="Restaurant no longer exists.")

    # Re-verify open status + diet + allergens right before commit
    check_restaurant_open(restaurant)
    for item in cart.items:
        enforce_dish_addable(user.profile, item.dish, restaurant)

    # Hard ₹2,000 confirmation gate enforced in code
    if preview.requires_high_value_ack and not high_value_confirmed:
        raise GuardrailError(
            code="HIGH_VALUE_CONFIRMATION_REQUIRED",
            message=(
                f"Order total ₹{preview.total} exceeds ₹{settings.high_value_threshold_inr}. "
                "Explicitly confirm this amount and pass high_value_confirmed=true."
            ),
            details={"total": preview.total, "threshold": settings.high_value_threshold_inr},
        )

    # Atomic single-use transition (prevents replay/double-submit races)
    updated = db.execute(
        update(OrderPreview)
        .where(
            OrderPreview.confirmation_id == cid,
            OrderPreview.user_id == user.id,
            OrderPreview.status == "PENDING",
        )
        .values(status="CONSUMED", consumed_at=utcnow())
    )
    if updated.rowcount != 1:
        db.rollback()
        raise GuardrailError(
            code="CONFIRMATION_ALREADY_USED",
            message="This confirmation_id has already been consumed.",
        )

    order = Order(
        id=new_id("ord_"),
        user_id=user.id,
        restaurant_id=restaurant.id,
        confirmation_id=cid,
        status="PLACED",
        subtotal=preview.subtotal,
        taxes=preview.taxes,
        delivery_fee=preview.delivery_fee,
        total=preview.total,
        delivery_eta_mins=preview.delivery_eta_mins,
        # Always bind to authenticated user's profile address — never untrusted merchant text!
        delivery_address=user.profile.address,
        items_snapshot=preview.cart_snapshot.get("items", []),
    )
    db.add(order)
    db.flush()
    db.add(
        OrderEvent(
            order_id=order.id,
            status="PLACED",
            message=f"Order placed with {restaurant.name} for ₹{order.total}.",
        )
    )
    # Clear cart
    db.execute(delete(CartItem).where(CartItem.cart_id == cart.id))
    cart.restaurant_id = None
    db.commit()

    fresh = db.execute(
        select(Order)
        .options(joinedload(Order.events), joinedload(Order.restaurant))
        .where(Order.id == order.id)
    ).unique().scalar_one()
    return _serialize_order(fresh)


def list_recent_orders_summary(db: Session, user: User, limit: int = 3) -> list[dict[str, Any]]:
    """Lightweight order memory query without joining order events (faster chat startup)."""
    orders = (
        db.execute(
            select(Order)
            .options(joinedload(Order.restaurant))
            .where(Order.user_id == user.id)
            .order_by(Order.placed_at.desc())
            .limit(max(1, min(limit, 10)))
        )
        .scalars()
        .all()
    )
    return [
        {
            "order_id": o.id,
            "restaurant_id": o.restaurant_id,
            "restaurant_name": o.restaurant.name if o.restaurant else o.restaurant_id,
            "status": o.status,
            "total": o.total,
            "items": o.items_snapshot,
        }
        for o in orders
    ]


def list_orders_for_user(db: Session, user: User, limit: int = 20) -> list[dict[str, Any]]:
    orders = (
        db.execute(
            select(Order)
            .options(joinedload(Order.events), joinedload(Order.restaurant))
            .where(Order.user_id == user.id)
            .order_by(Order.placed_at.desc())
            .limit(max(1, min(limit, 50)))
        )
        .unique()
        .scalars()
        .all()
    )
    return [_serialize_order(o) for o in orders]


def track_order_for_user(db: Session, user: User, order_id: str | None = None) -> dict[str, Any]:
    stmt = (
        select(Order)
        .options(joinedload(Order.events), joinedload(Order.restaurant))
        .where(Order.user_id == user.id)
    )
    if order_id and order_id.strip():
        stmt = stmt.where(Order.id == order_id.strip())
    else:
        stmt = stmt.order_by(Order.placed_at.desc()).limit(1)

    order = db.execute(stmt).unique().scalar_one_or_none()
    if order is None:
        raise GuardrailError(
            code="ORDER_NOT_FOUND",
            message="Order not found for your account.",
        )
    return _serialize_order(order)


def cancel_order_for_user(
    db: Session, user: User, order_id: str, reason: str | None = None
) -> dict[str, Any]:
    order = db.execute(
        select(Order)
        .options(joinedload(Order.events), joinedload(Order.restaurant))
        .where(Order.id == order_id.strip(), Order.user_id == user.id)
    ).unique().scalar_one_or_none()
    if order is None:
        raise GuardrailError(code="ORDER_NOT_FOUND", message="Order not found for your account.")
    if order.status not in CANCELLABLE_STATUSES:
        raise GuardrailError(
            code="ORDER_NOT_CANCELLABLE",
            message=f"Order {order.id} cannot be cancelled in status '{order.status}'.",
            details={"order_id": order.id, "status": order.status},
        )

    order.status = "CANCELLED"
    order.cancelled_at = utcnow()
    order.cancel_reason = (reason or "Cancelled by user").strip()[:255]
    db.add(
        OrderEvent(
            order_id=order.id,
            status="CANCELLED",
            message=f"Order cancelled: {order.cancel_reason}",
        )
    )
    db.commit()
    db.refresh(order)
    return _serialize_order(order)
