"""Feedback & Help Support endpoints (Feedback DB, Helpdesk Email DB, and AI Order Assistant)."""
from __future__ import annotations

from datetime import datetime, timezone
import json
import re
from typing import Any, Literal

from fastapi import APIRouter, Depends, Header, HTTPException, status
from langchain_core.messages import HumanMessage, SystemMessage
from langchain_groq import ChatGroq
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import get_current_user, hash_token
from app.commerce import CANCELLABLE_STATUSES, format_eta, list_orders_for_user
from app.config import settings
from app.db import get_db
from app.models import Feedback, GuestSupportEmail, Order, SupportEmail, User

router = APIRouter(prefix="/api", tags=["support"])

FeedbackCategory = Literal["general", "order", "bug", "feature", "food_quality", "delivery", "other"]
HELPDESK_EMAIL = "helpdesk@twiggy.example"


def _as_iso(dt: datetime) -> str:
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc).isoformat()


class FeedbackCreateRequest(BaseModel):
    category: FeedbackCategory = "general"
    rating: int | None = Field(default=None, ge=1, le=5)
    subject: str = Field(default="", max_length=160)
    message: str = Field(default="", max_length=5000)
    order_id: str | None = Field(default=None, max_length=64)

    @field_validator("message")
    @classmethod
    def _clean_message(cls, v: str) -> str:
        return v.strip()

    @field_validator("subject")
    @classmethod
    def _clean_subject(cls, v: str) -> str:
        return v.strip()

    @field_validator("order_id")
    @classmethod
    def _clean_order_id(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip()
        return cleaned or None

    @model_validator(mode="after")
    def _require_rating_or_message(self) -> "FeedbackCreateRequest":
        if self.rating is None and not self.message:
            raise ValueError("Please provide a star rating or a feedback message.")
        return self


class SupportEmailRequest(BaseModel):
    subject: str = Field(min_length=2, max_length=200)
    body: str = Field(min_length=5, max_length=8000)
    order_id: str | None = Field(default=None, max_length=64)

    @field_validator("subject", "body")
    @classmethod
    def _strip_text(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("Field cannot be empty.")
        return cleaned


class GuestSupportEmailRequest(SupportEmailRequest):
    from_email: str = Field(min_length=5, max_length=255)

    @field_validator("from_email")
    @classmethod
    def _clean_from_email(cls, v: str) -> str:
        email = v.strip().lower()
        if "@" not in email or "." not in email.split("@")[-1]:
            raise ValueError("Please enter a valid email address.")
        return email

    @field_validator("order_id")
    @classmethod
    def _clean_order_id(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip()
        return cleaned or None


class SupportAssistantMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(max_length=2000)


class SupportAssistantRequest(BaseModel):
    message: str = Field(min_length=1, max_length=1500)
    history: list[SupportAssistantMessage] = Field(default_factory=list)


def _serialize_feedback(row: Feedback) -> dict[str, Any]:
    return {
        "id": row.id,
        "order_id": row.order_id,
        "category": row.category,
        "rating": row.rating,
        "subject": row.subject,
        "message": row.message,
        "created_at": _as_iso(row.created_at),
    }


def _serialize_support_email(row: SupportEmail | GuestSupportEmail) -> dict[str, Any]:
    return {
        "id": row.id,
        "to_email": row.to_email,
        "from_email": row.from_email,
        "order_id": row.order_id,
        "subject": row.subject,
        "body": row.body,
        "status": row.status,
        "created_at": _as_iso(row.created_at),
    }


def _hash_guest_session(raw_session: str | None) -> str | None:
    cleaned = (raw_session or "").strip()
    if len(cleaned) < 16:
        return None
    return hash_token(cleaned)


@router.post("/feedback", status_code=status.HTTP_201_CREATED)
def submit_feedback(
    payload: FeedbackCreateRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    order_ref: str | None = None
    if payload.order_id:
        owned_order = db.execute(
            select(Order).where(Order.id == payload.order_id, Order.user_id == user.id)
        ).scalar_one_or_none()
        if owned_order is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Order not found for your account.",
            )
        order_ref = owned_order.id

    entry = Feedback(
        user_id=user.id,
        order_id=order_ref,
        category=payload.category,
        rating=payload.rating,
        subject=payload.subject,
        message=payload.message,
    )
    db.add(entry)
    db.commit()
    db.refresh(entry)
    return _serialize_feedback(entry)


@router.get("/feedback")
def list_my_feedback(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    rows = (
        db.execute(
            select(Feedback)
            .where(Feedback.user_id == user.id)
            .order_by(Feedback.created_at.desc())
            .limit(50)
        )
        .scalars()
        .all()
    )
    return {"items": [_serialize_feedback(r) for r in rows]}


@router.post("/support/email", status_code=status.HTTP_201_CREATED)
def send_support_email(
    payload: SupportEmailRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    order_ref = payload.order_id.strip() if payload.order_id else None
    if order_ref:
        # Verify referenced order belongs to this user if supplied
        orders = list_orders_for_user(db, user, limit=50)
        if not any(o["order_id"] == order_ref for o in orders):
            order_ref = None

    row = SupportEmail(
        user_id=user.id,
        to_email=HELPDESK_EMAIL,
        from_email=user.email,
        order_id=order_ref,
        subject=payload.subject,
        body=payload.body,
        status="SENT",
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return _serialize_support_email(row)


@router.get("/support/emails")
def list_my_support_emails(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    rows = (
        db.execute(
            select(SupportEmail)
            .where(SupportEmail.user_id == user.id)
            .order_by(SupportEmail.created_at.desc())
            .limit(50)
        )
        .scalars()
        .all()
    )
    return {"items": [_serialize_support_email(r) for r in rows]}


@router.post("/support/public/email", status_code=status.HTTP_201_CREATED)
def send_guest_support_email(
    payload: GuestSupportEmailRequest,
    x_support_session: str | None = Header(default=None, alias="X-Support-Session", max_length=128),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    # Never look up payload.order_id in orders so unauthenticated callers cannot probe order IDs.
    row = GuestSupportEmail(
        session_token_hash=_hash_guest_session(x_support_session),
        to_email=HELPDESK_EMAIL,
        from_email=payload.from_email,
        order_id=payload.order_id,
        subject=payload.subject,
        body=payload.body,
        status="SENT",
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return _serialize_support_email(row)


@router.get("/support/public/emails")
def list_guest_support_emails(
    x_support_session: str | None = Header(default=None, alias="X-Support-Session", max_length=128),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    session_hash = _hash_guest_session(x_support_session)
    if session_hash is None:
        return {"items": []}
    rows = (
        db.execute(
            select(GuestSupportEmail)
            .where(GuestSupportEmail.session_token_hash == session_hash)
            .order_by(GuestSupportEmail.created_at.desc())
            .limit(50)
        )
        .scalars()
        .all()
    )
    return {"items": [_serialize_support_email(r) for r in rows]}


def _format_order_items(order: dict[str, Any]) -> str:
    items = order.get("items") or []
    if not items:
        return "no item details"
    return ", ".join(
        f"{i.get('quantity', 1)}× {i.get('name', 'Item')} (₹{i.get('line_total', i.get('unit_price', 0))})"
        for i in items
    )


def _answer_order_query_from_db(query: str, orders: list[dict[str, Any]]) -> tuple[str, str | None]:
    """Deterministic DB-grounded order support response (always accurate, works offline or on 429)."""
    if not orders:
        return (
            "You haven't placed any orders yet. Head back to Genie to explore dishes and place your first order — "
            "or email our helpdesk team if you need help getting started!",
            None,
        )

    low = (query or "").lower()
    # Select matching order if user mentioned a specific order_id, otherwise pick most recent order.
    selected = orders[0]
    id_match = re.search(r"\bord_[a-f0-9]+\b", low)
    if id_match:
        match_id = id_match.group(0)
        found = next((o for o in orders if o["order_id"].lower() == match_id), None)
        if found is None:
            return (
                f"I couldn't find order `{match_id}` in your account. Your most recent order is "
                f"**{selected['order_id']}** from **{selected['restaurant_name']}** ({selected['status'].replace('_', ' ')}).",
                selected["order_id"] if selected["status"] in CANCELLABLE_STATUSES else None,
            )
        selected = found

    cancellable_id = selected["order_id"] if selected["status"] in CANCELLABLE_STATUSES else None
    status_label = selected["status"].replace("_", " ")
    eta_label = selected.get("delivery_eta_label") or format_eta(selected.get("delivery_eta_mins")) or "soon"
    items_str = _format_order_items(selected)

    if any(k in low for k in ("all order", "list order", "past order", "history", "previous", "how many order")):
        lines = [
            f"- **{o['order_id']}** · {o['restaurant_name']} — ₹{o['total']} (`{o['status'].replace('_', ' ')}`)"
            for o in orders[:5]
        ]
        return f"Here are your **{len(orders[:5])} most recent order(s)**:\n\n" + "\n".join(lines), cancellable_id

    if any(k in low for k in ("cancel", "refund", "stop my order")):
        if selected["status"] == "CANCELLED":
            reason = selected.get("cancel_reason") or "Cancelled by user"
            if selected.get("payment_method") == "COD":
                refund_line = "Since this was Cash on Delivery, ₹0 was debited so no refund is needed."
            else:
                rb = selected.get("refund_breakdown") or {}
                ret = selected.get("refund_amount")
                if ret is None:
                    ret = rb.get("amount_returned", max(0, selected["total"] - selected["taxes"] - selected["delivery_fee"]))
                channel = selected.get("refund_channel") or rb.get("refund_channel") or "your original payment method"
                eta = selected.get("refund_eta") or rb.get("refund_eta") or "3–5 business days"
                refund_line = (
                    f"Refund of **₹{ret}** (excl. GST ₹{selected['taxes']} and delivery/handling fee ₹{selected['delivery_fee']}) "
                    f"will be returned to **{channel}** ({eta})."
                )
            return (
                f"Order **{selected['order_id']}** from **{selected['restaurant_name']}** is already **CANCELLED** ({reason}). "
                f"{refund_line} If you need further help, please email our helpdesk team.",
                None,
            )
        if selected["status"] in CANCELLABLE_STATUSES:
            return (
                f"Yes — order **{selected['order_id']}** from **{selected['restaurant_name']}** (₹{selected['total']}) is "
                f"currently **{status_label}**, so it can still be cancelled. Use the **Cancel Order** button below to cancel it right away.",
                selected["order_id"],
            )
        return (
            f"Order **{selected['order_id']}** from **{selected['restaurant_name']}** is already **{status_label}**, "
            "so it can no longer be cancelled automatically. Please **email our helpdesk team** or **call customer support** for further assistance.",
            None,
        )

    if any(k in low for k in ("bill", "price", "cost", "total", "tax", "gst", "fee", "charge", "amount", "paid", "breakdown")):
        return (
            f"Bill breakdown for order **{selected['order_id']}** ({selected['restaurant_name']}):\n\n"
            f"- Items: {items_str}\n"
            f"- Subtotal: ₹{selected['subtotal']}\n"
            f"- Taxes (GST 5%): ₹{selected['taxes']}\n"
            f"- Delivery fee: ₹{selected['delivery_fee']}\n"
            f"- **Total: ₹{selected['total']}**",
            cancellable_id,
        )

    if any(k in low for k in ("where", "address", "location", "delivering to", "delivered to")):
        return (
            f"Order **{selected['order_id']}** from **{selected['restaurant_name']}** is set for delivery to:\n\n"
            f"**{selected['delivery_address']}**\n\nCurrent status: **{status_label}**.",
            cancellable_id,
        )

    if any(k in low for k in ("eta", "when", "time", "long", "arrive", "late", "delay")):
        if selected["status"] == "DELIVERED":
            return f"Order **{selected['order_id']}** from **{selected['restaurant_name']}** has already been **DELIVERED** to {selected['delivery_address']}.", None
        if selected["status"] == "CANCELLED":
            return f"Order **{selected['order_id']}** from **{selected['restaurant_name']}** was **CANCELLED**, so it will not be delivered.", None
        return (
            f"Order **{selected['order_id']}** from **{selected['restaurant_name']}** is currently **{status_label}** "
            f"with an estimated delivery time of **~{eta_label}** to **{selected['delivery_address']}**.",
            cancellable_id,
        )

    if any(k in low for k in ("item", "dish", "what did i order", "ordered", "food", "inside", "menu")):
        return (
            f"In order **{selected['order_id']}** from **{selected['restaurant_name']}**, you ordered:\n\n"
            f"- {items_str}\n\n"
            f"Total: **₹{selected['total']}** · Status: **{status_label}**.",
            cancellable_id,
        )

    if any(k in low for k in ("event", "timeline", "update", "history", "progress")):
        ev_lines = [
            f"- **{e['status'].replace('_', ' ')}**: {e['message']}"
            for e in (selected.get("events") or [])[-5:]
        ]
        timeline = "\n".join(ev_lines) if ev_lines else f"- **{status_label}**: Order recorded."
        return f"Timeline for order **{selected['order_id']}** ({selected['restaurant_name']}):\n\n{timeline}", cancellable_id

    if any(k in low for k in ("help", "human", "agent", "call", "email", "mail", "missing", "wrong", "damaged", "complaint")):
        return (
            f"I'm sorry you're running into an issue with order **{selected['order_id']}** from **{selected['restaurant_name']}** "
            f"({status_label}, ₹{selected['total']}). For missing/wrong items or refunds, you can **Email Helpdesk** "
            "or **Call Support** right from the tabs above — and quote order ID `"
            f"{selected['order_id']}`.",
            cancellable_id,
        )

    return (
        f"Your most recent order is **{selected['order_id']}** from **{selected['restaurant_name']}**:\n\n"
        f"- **Status:** {status_label}\n"
        f"- **Items:** {items_str}\n"
        f"- **Total:** ₹{selected['total']}\n"
        f"- **ETA:** ~{eta_label}\n"
        f"- **Delivery address:** {selected['delivery_address']}\n\n"
        "Ask me about the bill breakdown, ETA, delivery address, items, or cancellation eligibility!",
        cancellable_id,
    )


@router.post("/support/assistant")
async def support_assistant(
    payload: SupportAssistantRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    orders = list_orders_for_user(db, user, limit=5)
    latest = orders[0] if orders else None
    cancellable_id = latest["order_id"] if latest and latest["status"] in CANCELLABLE_STATUSES else None

    if settings.groq_api_key and orders:
        compact_orders = [
            {
                "order_id": o["order_id"],
                "restaurant_name": o["restaurant_name"],
                "status": o["status"],
                "subtotal": o["subtotal"],
                "taxes": o["taxes"],
                "delivery_fee": o["delivery_fee"],
                "total": o["total"],
                "eta": o.get("delivery_eta_label") or format_eta(o.get("delivery_eta_mins")),
                "delivery_address": o["delivery_address"],
                "placed_at": o["placed_at"],
                "payment_method": o.get("payment_method_label") or o.get("payment_method"),
                "cancel_reason": o.get("cancel_reason"),
                "refund_amount": o.get("refund_amount"),
                "refund_channel": o.get("refund_channel"),
                "cancellable": o["status"] in CANCELLABLE_STATUSES,
                "items": [
                    {"name": i.get("name"), "qty": i.get("quantity"), "line_total": i.get("line_total")}
                    for i in (o.get("items") or [])
                ],
                "events": (o.get("events") or [])[-4:],
            }
            for o in orders
        ]
        sys_prompt = (
            "You are Twiggy's friendly Customer Support AI Assistant inside the Help Center. "
            "Answer ONLY using the authenticated user's verified recent orders JSON below. "
            "Never invent order IDs, amounts, ETAs, statuses, or refund promises. "
            "For cancellations: only orders with `cancellable: true` (PLACED or ACCEPTED) can be cancelled directly; "
            "never claim you cancelled an order yourself—tell the user to click the Cancel Order button shown in the UI. "
            "For missing/wrong items, refunds, or complaints on delivered orders, politely direct them to Email Helpdesk "
            "or Call Support using the exact `order_id`. Keep answers concise and clear in Markdown.\n\n"
            f"USER: {user.name} ({user.email})\n"
            f"RECENT_ORDERS_JSON:\n{json.dumps(compact_orders, ensure_ascii=False)}"
        )
        msgs = [SystemMessage(content=sys_prompt)]
        for h in payload.history[-6:]:
            if h.role == "user":
                msgs.append(HumanMessage(content=h.content))
            else:
                from langchain_core.messages import AIMessage
                msgs.append(AIMessage(content=h.content))
        msgs.append(HumanMessage(content=payload.message))

        for m_name in (settings.groq_model, "openai/gpt-oss-20b"):
            try:
                extra_kw: dict[str, Any] = {}
                if m_name.startswith("openai/gpt-oss"):
                    extra_kw["reasoning_effort"] = "low"
                llm = ChatGroq(
                    model=m_name,
                    api_key=settings.groq_api_key,
                    temperature=0.1,
                    max_retries=0,
                    **extra_kw,
                )
                resp = await llm.ainvoke(msgs)
                content = str(resp.content or "").strip()
                if content:
                    return {
                        "reply": content,
                        "source": "llm",
                        "recent_order_id": latest["order_id"] if latest else None,
                        "cancellable_order_id": cancellable_id,
                    }
            except Exception:
                continue

    reply, cancel_id = _answer_order_query_from_db(payload.message, orders)
    return {
        "reply": reply,
        "source": "db_grounded",
        "recent_order_id": latest["order_id"] if latest else None,
        "cancellable_order_id": cancel_id,
    }
