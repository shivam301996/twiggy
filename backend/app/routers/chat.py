from __future__ import annotations

import json

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session
from sse_starlette.sse import EventSourceResponse

from app.agent import run_genie_turn
from app.auth import build_profile_out, get_current_user_and_token
from app.commerce import list_recent_orders_summary
from app.config import settings
from app.db import get_db
from app.models import ApiToken, User

router = APIRouter(prefix="/api", tags=["chat"])


class ChatMessage(BaseModel):
    role: str
    content: str


class RecentDishRef(BaseModel):
    dish_id: str = Field(min_length=1, max_length=64)
    restaurant_id: str = Field(min_length=1, max_length=64)


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=2000)
    history: list[ChatMessage] = Field(default_factory=list)
    allow_multi_restaurant: bool = False
    recent_choices: list[RecentDishRef] = Field(default_factory=list, max_length=12)


@router.post("/chat/stream")
async def chat_stream(
    payload: ChatRequest,
    request: Request,
    pair: tuple[User, ApiToken] = Depends(get_current_user_and_token),
    db: Session = Depends(get_db),
):
    """Streaming Genie chat endpoint powered by LangGraph + Groq calling /mcp."""
    user, _ = pair
    auth_header = request.headers.get("authorization", "")
    raw_token = auth_header[7:].strip() if auth_header.lower().startswith("bearer ") else ""

    profile_dict = build_profile_out(user).model_dump()
    past_orders = list_recent_orders_summary(db, user, limit=3)

    # Resolve loopback MCP URL cleanly inside container/localhost (avoids hairpin NAT behind TLS proxy)
    import os
    local_port = os.environ.get("PORT") or str(request.url.port or 8000)
    base = str(request.base_url).rstrip("/")
    mcp_url = f"http://127.0.0.1:{local_port}/mcp"
    if settings.mcp_server_url and ("localhost" not in settings.mcp_server_url and "127.0.0.1" not in settings.mcp_server_url):
        mcp_url = settings.mcp_server_url
    elif "127.0.0.1" in base or "localhost" in base:
        mcp_url = f"{base}/mcp"

    def _unwrap_error(exc: BaseException) -> str:
        while isinstance(exc, BaseExceptionGroup) and exc.exceptions:
            exc = exc.exceptions[0]
        msg = str(exc)
        low = msg.lower()
        if "429" in low or "rate limit" in low or "too many requests" in low:
            return "Groq free-tier rate limit reached (8K TPM). Please wait ~15 seconds and send again."
        return msg

    async def event_generator():
        try:
            async for ev in run_genie_turn(
                bearer_token=raw_token,
                profile=profile_dict,
                history=[m.model_dump() for m in payload.history],
                user_message=payload.message,
                past_orders=past_orders,
                mcp_url=mcp_url,
                allow_multi_restaurant=payload.allow_multi_restaurant,
                recent_choices=[r.model_dump() for r in payload.recent_choices],
            ):
                if await request.is_disconnected():
                    break
                yield {"event": ev["event"], "data": json.dumps(ev["data"], ensure_ascii=False)}
        except BaseException as exc:
            if isinstance(exc, (KeyboardInterrupt, SystemExit)):
                raise
            yield {"event": "error", "data": json.dumps({"message": _unwrap_error(exc)})}

    return EventSourceResponse(event_generator())
