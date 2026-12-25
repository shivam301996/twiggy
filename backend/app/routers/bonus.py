"""Bonus endpoints: Time-of-day/weather suggestions + Group Orders via shared link."""
from __future__ import annotations

import secrets
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.auth import get_current_user
from app.commerce import add_to_cart_for_user, get_menu_for_user, view_cart_for_user
from app.db import get_db
from app.guardrails import GuardrailError, check_restaurant_open, effective_allergens_for_dish
from app.models import Dish, GroupOrder, GroupOrderItem, Restaurant, User
from app.weather import build_suggestions, fetch_current_weather

router = APIRouter(prefix="/api", tags=["bonus"])


@router.get("/suggestions")
async def get_suggestions(user: User = Depends(get_current_user)) -> dict[str, Any]:
    p = user.profile
    weather = await fetch_current_weather(p.lat, p.lng)
    return build_suggestions(p.city, p.diet, weather)


class CreateGroupRequest(BaseModel):
    restaurant_id: str
    title: str = Field(default="Team Order", min_length=1, max_length=120)


class GroupAddItemRequest(BaseModel):
    participant_name: str = Field(min_length=1, max_length=80)
    dish_id: str
    quantity: int = Field(default=1, ge=1, le=20)


def _serialize_group(db: Session, group: GroupOrder) -> dict[str, Any]:
    rest = db.get(Restaurant, group.restaurant_id)
    items_out = []
    subtotal = 0
    for gi in group.items:
        d = gi.dish
        line = d.price * gi.quantity
        subtotal += line
        items_out.append(
            {
                "id": gi.id,
                "participant_name": gi.participant_name,
                "dish_id": d.id,
                "dish_name": d.name,
                "veg_type": d.veg_type,
                "jain_friendly": d.jain_friendly,
                "allergens": sorted(effective_allergens_for_dish(d)),
                "quantity": gi.quantity,
                "unit_price": d.price,
                "line_total": line,
            }
        )
    return {
        "code": group.code,
        "title": group.title,
        "restaurant": (
            {
                "id": rest.id,
                "name": rest.name,
                "city": rest.city,
                "cuisine": rest.cuisine,
                "is_open": rest.is_open,
            }
            if rest
            else None
        ),
        "is_locked": group.is_locked,
        "items": items_out,
        "subtotal": subtotal,
        "participant_count": len({i["participant_name"] for i in items_out}),
    }


@router.post("/groups", status_code=status.HTTP_201_CREATED)
def create_group_order(
    payload: CreateGroupRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    rest = db.get(Restaurant, payload.restaurant_id.strip().upper())
    if rest is None:
        raise HTTPException(status_code=404, detail={"code": "RESTAURANT_NOT_FOUND", "message": "Restaurant not found"})
    try:
        check_restaurant_open(rest)
    except GuardrailError as err:
        raise HTTPException(status_code=409, detail=err.to_dict())

    code = secrets.token_urlsafe(5).replace("-", "").replace("_", "")[:8].upper()
    group = GroupOrder(
        code=code,
        host_user_id=user.id,
        restaurant_id=rest.id,
        title=payload.title.strip(),
    )
    db.add(group)
    db.commit()
    fresh = db.execute(
        select(GroupOrder)
        .options(joinedload(GroupOrder.items).joinedload(GroupOrderItem.dish))
        .where(GroupOrder.code == code)
    ).unique().scalar_one()
    return _serialize_group(db, fresh)


@router.get("/groups/{code}")
def get_group_order(code: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    """Public share-link read so friends can view and add items without signing up."""
    group = db.execute(
        select(GroupOrder)
        .options(joinedload(GroupOrder.items).joinedload(GroupOrderItem.dish))
        .where(GroupOrder.code == code.strip().upper())
    ).unique().scalar_one_or_none()
    if group is None:
        raise HTTPException(status_code=404, detail="Group order not found")
    rest = db.get(Restaurant, group.restaurant_id)
    dishes = (
        db.execute(select(Dish).where(Dish.restaurant_id == group.restaurant_id).order_by(Dish.rating.desc()))
        .scalars()
        .all()
    )
    data = _serialize_group(db, group)
    data["menu"] = [
        {
            "id": d.id,
            "name": d.name,
            "price": d.price,
            "veg_type": d.veg_type,
            "jain_friendly": d.jain_friendly,
            "spice_level": d.spice_level,
            "allergens": sorted(effective_allergens_for_dish(d)),
        }
        for d in dishes
    ]
    data["restaurant_is_open"] = rest.is_open if rest else False
    return data


@router.post("/groups/{code}/items")
def add_group_item(code: str, payload: GroupAddItemRequest, db: Session = Depends(get_db)) -> dict[str, Any]:
    group = db.execute(
        select(GroupOrder)
        .options(joinedload(GroupOrder.items).joinedload(GroupOrderItem.dish))
        .where(GroupOrder.code == code.strip().upper())
    ).unique().scalar_one_or_none()
    if group is None:
        raise HTTPException(status_code=404, detail="Group order not found")
    if group.is_locked:
        raise HTTPException(status_code=409, detail="This group order is already merged/locked")
    dish = db.get(Dish, payload.dish_id.strip().upper())
    if dish is None or dish.restaurant_id != group.restaurant_id:
        raise HTTPException(status_code=400, detail="Dish does not belong to this group's restaurant")
    rest = db.get(Restaurant, group.restaurant_id)
    if rest is None or not rest.is_open:
        raise HTTPException(status_code=409, detail="Restaurant is closed")

    db.add(
        GroupOrderItem(
            group_code=group.code,
            participant_name=payload.participant_name.strip(),
            dish_id=dish.id,
            quantity=payload.quantity,
        )
    )
    db.commit()
    db.refresh(group)
    return _serialize_group(db, group)


@router.post("/groups/{code}/merge")
def merge_group_to_host_cart(
    code: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Host merges friend items into their own cart (skipped items reported if blocked by host's diet/allergens)."""
    group = db.execute(
        select(GroupOrder)
        .options(joinedload(GroupOrder.items).joinedload(GroupOrderItem.dish))
        .where(GroupOrder.code == code.strip().upper())
    ).unique().scalar_one_or_none()
    if group is None:
        raise HTTPException(status_code=404, detail="Group order not found")
    if group.host_user_id != user.id:
        raise HTTPException(status_code=403, detail="Only the group host can merge into cart")

    added = []
    skipped = []
    first = True
    for gi in group.items:
        try:
            add_to_cart_for_user(
                db,
                user,
                dish_id=gi.dish_id,
                quantity=gi.quantity,
                notes=f"For {gi.participant_name}",
                replace_cart=first,
            )
            first = False
            added.append({"participant": gi.participant_name, "dish_id": gi.dish_id, "quantity": gi.quantity})
        except GuardrailError as err:
            skipped.append({"participant": gi.participant_name, "dish_id": gi.dish_id, "reason": err.to_dict()})

    group.is_locked = True
    db.commit()
    return {"added": added, "skipped": skipped, "cart": view_cart_for_user(db, user)}
