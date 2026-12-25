"""Order status lifecycle simulator + SSE broadcaster.

Advances active orders: PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED.
"""
from __future__ import annotations

import asyncio
from collections import defaultdict
import json
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.commerce import ORDER_LIFECYCLE, _serialize_order
from app.config import settings
from app.db import SessionLocal
from app.models import Order, OrderEvent, utcnow

STAGE_MESSAGES = {
    "ACCEPTED": "Restaurant accepted your order.",
    "PREPARING": "Chef is freshly preparing your dishes.",
    "OUT_FOR_DELIVERY": "Delivery partner picked up your order and is on the way.",
    "DELIVERED": "Order delivered! Enjoy your meal.",
}


class OrderBroadcaster:
    def __init__(self) -> None:
        self._subscribers: dict[str, set[asyncio.Queue[str]]] = defaultdict(set)

    def subscribe(self, order_id: str) -> asyncio.Queue[str]:
        q: asyncio.Queue[str] = asyncio.Queue(maxsize=32)
        self._subscribers[order_id].add(q)
        return q

    def unsubscribe(self, order_id: str, q: asyncio.Queue[str]) -> None:
        if order_id in self._subscribers:
            self._subscribers[order_id].discard(q)
            if not self._subscribers[order_id]:
                del self._subscribers[order_id]

    def publish(self, order_id: str, payload: dict[str, Any]) -> None:
        data = json.dumps(payload)
        for q in list(self._subscribers.get(order_id, ())):
            try:
                q.put_nowait(data)
            except asyncio.QueueFull:
                pass


broadcaster = OrderBroadcaster()


def advance_order_once(db: Session, order: Order) -> bool:
    if order.status not in ORDER_LIFECYCLE:
        return False
    idx = ORDER_LIFECYCLE.index(order.status)
    if idx >= len(ORDER_LIFECYCLE) - 1:
        return False
    next_status = ORDER_LIFECYCLE[idx + 1]
    order.status = next_status
    order.updated_at = utcnow()
    db.add(
        OrderEvent(
            order_id=order.id,
            status=next_status,
            message=STAGE_MESSAGES[next_status],
        )
    )
    return True


def tick_active_orders(db: Session) -> list[dict[str, Any]]:
    active_statuses = ORDER_LIFECYCLE[:-1]
    orders = (
        db.execute(
            select(Order)
            .options(joinedload(Order.events), joinedload(Order.restaurant))
            .where(Order.status.in_(active_statuses))
        )
        .unique()
        .scalars()
        .all()
    )
    updates: list[dict[str, Any]] = []
    for order in orders:
        if advance_order_once(db, order):
            db.commit()
            db.refresh(order)
            serialized = _serialize_order(order)
            broadcaster.publish(order.id, serialized)
            updates.append(serialized)
    return updates


async def run_simulator_loop(stop_event: asyncio.Event) -> None:
    interval = max(2, settings.simulator_tick_seconds)
    while not stop_event.is_set():
        try:
            await asyncio.wait_for(stop_event.wait(), timeout=interval)
            break
        except asyncio.TimeoutError:
            pass
        try:
            with SessionLocal() as db:
                tick_active_orders(db)
        except Exception:
            # Keep background loop resilient during transient DB issues
            continue
