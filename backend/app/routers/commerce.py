from __future__ import annotations

import asyncio
import json
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session
from sse_starlette.sse import EventSourceResponse

from app.auth import get_current_user
from app.commerce import (
    add_to_cart_for_user,
    cancel_order_for_user,
    clear_cart_for_user,
    get_menu_for_user,
    list_orders_for_user,
    place_order_for_user,
    preview_order_for_user,
    remove_from_cart_for_user,
    search_restaurants_for_user,
    track_order_for_user,
    update_cart_item_for_user,
    view_cart_for_user,
)
from app.db import get_db
from app.guardrails import GuardrailError
from app.models import User
from app.simulator import broadcaster

router = APIRouter(prefix="/api", tags=["commerce"])


def _handle_guardrail(err: GuardrailError) -> HTTPException:
    status_code = status.HTTP_400_BAD_REQUEST
    if err.code in ("RESTAURANT_NOT_FOUND", "DISH_NOT_FOUND", "ORDER_NOT_FOUND", "ITEM_NOT_IN_CART"):
        status_code = status.HTTP_404_NOT_FOUND
    elif err.code in ("DIFFERENT_RESTAURANT_IN_CART", "RESTAURANT_CLOSED", "ORDER_NOT_CANCELLABLE"):
        status_code = status.HTTP_409_CONFLICT
    elif err.code in ("ALLERGEN_CONFLICT", "DIET_VIOLATION", "HIGH_VALUE_CONFIRMATION_REQUIRED"):
        status_code = status.HTTP_422_UNPROCESSABLE_CONTENT
    return HTTPException(status_code=status_code, detail=err.to_dict())


class AddToCartRequest(BaseModel):
    dish_id: str
    quantity: int = Field(default=1, ge=1, le=50)
    notes: str = Field(default="", max_length=255)
    replace_cart: bool = False
    allow_multi_restaurant: bool = False


class UpdateCartItemRequest(BaseModel):
    quantity: int = Field(ge=0, le=50)


class PlaceOrderRequest(BaseModel):
    confirmation_id: str
    high_value_confirmed: bool = False
    payment_method: Literal["UPI", "CARD", "COD", "NETBANKING", "WALLET"] | None = None


class CancelOrderRequest(BaseModel):
    reason: str | None = Field(default=None, max_length=255)


@router.get("/restaurants")
def search_restaurants(
    q: str | None = Query(default=None),
    city: str | None = Query(default=None),
    cuisine: str | None = Query(default=None),
    diet: str | None = Query(default=None),
    max_price: int | None = Query(default=None, ge=1),
    min_rating: float | None = Query(default=None, ge=0, le=5),
    max_eta_mins: int | None = Query(default=None, ge=1),
    max_distance_km: float | None = Query(default=None, gt=0),
    open_only: bool = Query(default=True),
    min_spice: int | None = Query(default=None, ge=0, le=5),
    max_spice: int | None = Query(default=None, ge=0, le=5),
    exact_diet_only: bool = Query(default=False),
    sort_by: str = Query(default="rating"),
    limit: int = Query(default=12, ge=1, le=50),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    try:
        return search_restaurants_for_user(
            db,
            user,
            query=q,
            city=city,
            cuisine=cuisine,
            diet=diet,
            max_price=max_price,
            min_rating=min_rating,
            max_eta_mins=max_eta_mins,
            max_distance_km=max_distance_km,
            open_only=open_only,
            min_spice=min_spice,
            max_spice=max_spice,
            exact_diet_only=exact_diet_only,
            sort_by=sort_by,
            limit=limit,
        )
    except GuardrailError as err:
        raise _handle_guardrail(err)


@router.get("/restaurants/{restaurant_id}/menu")
def get_menu(
    restaurant_id: str,
    q: str | None = Query(default=None),
    max_price: int | None = Query(default=None, ge=1),
    min_spice: int | None = Query(default=None, ge=0, le=5),
    max_spice: int | None = Query(default=None, ge=0, le=5),
    safe_only: bool = Query(default=False),
    exact_diet_only: bool = Query(default=False),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    try:
        return get_menu_for_user(
            db,
            user,
            restaurant_id,
            query=q,
            max_price=max_price,
            min_spice=min_spice,
            max_spice=max_spice,
            safe_only=safe_only,
            exact_diet_only=exact_diet_only,
        )
    except GuardrailError as err:
        raise _handle_guardrail(err)


@router.get("/cart")
def get_cart(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    return view_cart_for_user(db, user)


@router.post("/cart/items")
def add_cart_item(
    payload: AddToCartRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    try:
        return add_to_cart_for_user(
            db,
            user,
            dish_id=payload.dish_id,
            quantity=payload.quantity,
            notes=payload.notes,
            replace_cart=payload.replace_cart,
            allow_multi_restaurant=payload.allow_multi_restaurant,
        )
    except GuardrailError as err:
        raise _handle_guardrail(err)


@router.patch("/cart/items/{dish_id}")
def update_cart_item(
    dish_id: str,
    payload: UpdateCartItemRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    try:
        return update_cart_item_for_user(db, user, dish_id, payload.quantity)
    except GuardrailError as err:
        raise _handle_guardrail(err)


@router.delete("/cart/items/{dish_id}")
def remove_cart_item(
    dish_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    try:
        return remove_from_cart_for_user(db, user, dish_id)
    except GuardrailError as err:
        raise _handle_guardrail(err)


@router.delete("/cart")
def clear_cart(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    return clear_cart_for_user(db, user)


@router.post("/orders/preview")
def preview_order(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    try:
        return preview_order_for_user(db, user)
    except GuardrailError as err:
        raise _handle_guardrail(err)


@router.post("/orders", status_code=status.HTTP_201_CREATED)
def place_order(
    payload: PlaceOrderRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    try:
        order = place_order_for_user(
            db,
            user,
            confirmation_id=payload.confirmation_id,
            high_value_confirmed=payload.high_value_confirmed,
            payment_method=payload.payment_method,
        )
        broadcaster.publish(order["order_id"], order)
        return order
    except GuardrailError as err:
        raise _handle_guardrail(err)


@router.get("/orders")
def list_orders(
    limit: int = Query(default=20, ge=1, le=50),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    return {"orders": list_orders_for_user(db, user, limit=limit)}


@router.get("/orders/{order_id}")
def get_order(
    order_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    try:
        return track_order_for_user(db, user, order_id)
    except GuardrailError as err:
        raise _handle_guardrail(err)


@router.post("/orders/{order_id}/cancel")
def cancel_order(
    order_id: str,
    payload: CancelOrderRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    try:
        order = cancel_order_for_user(db, user, order_id, reason=payload.reason)
        broadcaster.publish(order["order_id"], order)
        return order
    except GuardrailError as err:
        raise _handle_guardrail(err)


@router.get("/orders/{order_id}/stream")
async def stream_order(
    order_id: str,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Push live order lifecycle updates via SSE (G3)."""
    try:
        initial = track_order_for_user(db, user, order_id)
    except GuardrailError as err:
        raise _handle_guardrail(err)

    queue = broadcaster.subscribe(order_id)

    async def event_generator():
        try:
            yield {"event": "order_update", "data": json.dumps(initial)}
            if initial["status"] in ("DELIVERED", "CANCELLED"):
                return
            while True:
                if await request.is_disconnected():
                    break
                try:
                    data = await asyncio.wait_for(queue.get(), timeout=15.0)
                    yield {"event": "order_update", "data": data}
                    parsed = json.loads(data)
                    if parsed.get("status") in ("DELIVERED", "CANCELLED"):
                        break
                except asyncio.TimeoutError:
                    yield {"event": "ping", "data": "{}"}
        finally:
            broadcaster.unsubscribe(order_id, queue)

    return EventSourceResponse(event_generator())
