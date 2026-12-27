"""Tests for direct 'Choose your dish' panel response on generic order prompts like 'ok order it'."""
from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
import json
from types import SimpleNamespace
from unittest.mock import patch

import pytest

from app.agent import (
    _extract_mentioned_base_dishes,
    _is_generic_order_prompt,
    run_genie_turn,
)


@pytest.mark.parametrize(
    "msg",
    [
        "ok order it",
        "okay, order it!",
        "order it",
        "order it now",
        "sure order it",
        "yes please order it",
        "haan order kar do",
        "theek hai order karo",
        "ok let's order it",
        "go ahead and order it",
        "i want to order it",
        "order these",
        "ok buy this",
        "ok order",
        "order now",
    ],
)
def test_generic_order_prompt_positives(msg: str):
    assert _is_generic_order_prompt(msg) is True


@pytest.mark.parametrize(
    "msg",
    [
        "order it anyway",
        "Order it anyway — add Biryani from Royal Darbar",
        "order again",
        "order biryani",
        "order something spicy under 300",
        "i want to order something nice",
        "hi",
        "ok thanks",
        "yes confirm",
        "can you track my order",
        "cancel my order",
        "what is my order status",
        "add paneer butter masala",
    ],
)
def test_generic_order_prompt_negatives(msg: str):
    assert _is_generic_order_prompt(msg) is False


def test_extract_mentioned_base_dishes_orders_by_appearance():
    text = "Try **Idli Sambar** or warm **Millet Khichdi**, or a **Veg Thali** later."
    assert _extract_mentioned_base_dishes(text) == [
        "idli sambar",
        "millet khichdi",
        "veg thali (coastal)",
    ]


def _run_direct_turn(
    *,
    profile: dict,
    history: list[dict[str, str]],
    recent_choices: list[dict[str, str]] | None = None,
    user_message: str = "ok order it",
):
    recorded_calls: list[tuple[str, dict]] = []

    class _FakeSession:
        def __init__(self, read, write):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def initialize(self):
            return None

        async def call_tool(self, name, args):
            recorded_calls.append((name, dict(args)))
            if name == "get_menu":
                payload = {
                    "ok": True,
                    "restaurant": {
                        "id": args["restaurant_id"],
                        "name": "Green Bowl",
                        "city": profile["city"],
                        "cuisine": "Healthy",
                        "rating": 4.6,
                        "distance_km": 3.2,
                        "is_far": False,
                        "is_open": True,
                    },
                    "total_dishes": 2,
                    "dishes": [
                        {
                            "id": "D0101",
                            "name": "Millet Khichdi",
                            "price": 220,
                            "veg_type": "veg",
                            "jain_friendly": True,
                            "spice_level": 1,
                            "estimated_eta_mins": 25,
                            "rating": 4.6,
                            "safe_for_user": True,
                        },
                        {
                            "id": "D0102",
                            "name": "Idli Sambar",
                            "price": 140,
                            "veg_type": "veg",
                            "jain_friendly": False,
                            "spice_level": 1,
                            "estimated_eta_mins": 20,
                            "rating": 4.5,
                            "safe_for_user": True,
                        },
                    ],
                }
            elif name == "search_restaurants":
                q = (args.get("query") or "Millet Khichdi").title()
                payload = {
                    "ok": True,
                    "city": profile["city"],
                    "effective_diet": profile["diet"],
                    "exact_diet_only": args.get("exact_diet_only", True),
                    "total_matches": 1,
                    "restaurants": [
                        {
                            "id": "R010",
                            "name": "Tiffin House",
                            "city": profile["city"],
                            "cuisine": "South Indian",
                            "rating": 4.5,
                            "estimated_eta_mins": 22,
                            "distance_km": 2.4,
                            "is_far": False,
                            "is_open": True,
                            "min_dish_price": 150,
                            "sample_dishes": [
                                {
                                    "id": f"D_{abs(hash(q)) % 900 + 100}",
                                    "name": q,
                                    "price": 180,
                                    "veg_type": "veg",
                                    "jain_friendly": False,
                                    "spice_level": 1,
                                    "estimated_eta_mins": 22,
                                    "rating": 4.5,
                                }
                            ],
                        }
                    ],
                }
            else:
                raise AssertionError(f"Unexpected tool call for generic order prompt: {name}")
            return SimpleNamespace(
                content=[SimpleNamespace(text=json.dumps(payload))],
                structuredContent=None,
            )

    @asynccontextmanager
    async def _fake_streamable(*args, **kwargs):
        yield (object(), object())

    @asynccontextmanager
    async def _fake_httpx(*args, **kwargs):
        yield object()

    async def _collect():
        out = []
        with (
            patch("app.agent.settings.groq_api_key", ""),
            patch("app.agent.ClientSession", _FakeSession),
            patch("app.agent.streamable_http_client", _fake_streamable),
            patch("app.agent.httpx2.AsyncClient", _fake_httpx),
        ):
            async for ev in run_genie_turn(
                bearer_token="tok_test",
                profile=profile,
                history=history,
                user_message=user_message,
                recent_choices=recent_choices,
            ):
                out.append(ev)
        return out

    return asyncio.run(_collect()), recorded_calls


def test_ok_order_it_refreshes_recent_choices_into_inline_panel():
    profile = {"name": "Asha", "city": "Bengaluru", "address": "MG Road", "diet": "veg", "allergens": [], "default_budget": 500}
    events, calls = _run_direct_turn(
        profile=profile,
        history=[
            {"role": "user", "content": "something light"},
            {"role": "assistant", "content": "Here are two light options."},
        ],
        recent_choices=[
            {"dish_id": "D0102", "restaurant_id": "R010"},
            {"dish_id": "D0101", "restaurant_id": "R010"},
        ],
    )
    assert [name for name, _ in calls] == ["get_menu"]
    choices_ev = next(e["data"] for e in events if e["event"] == "choices")
    assert choices_ev["inline_cart"] is True
    assert [c["dish_id"] for c in choices_ev["choices"]] == ["D0102", "D0101"]
    done_ev = next(e["data"] for e in events if e["event"] == "done")
    assert done_ev["step"] == "choose_dish"
    assert done_ev["model"] == "direct_mcp"


def test_ok_order_it_from_prose_wellness_reply_uses_mentioned_dishes():
    profile = {"name": "Ravi", "city": "Bengaluru", "address": "MG Road", "diet": "nonveg", "allergens": [], "default_budget": 500}
    events, calls = _run_direct_turn(
        profile=profile,
        history=[
            {"role": "user", "content": "What's good for stomach?"},
            {"role": "assistant", "content": "Try gentle options like **Millet Khichdi** and **Idli Sambar**."},
        ],
        recent_choices=[],
    )
    assert len(calls) == 2
    assert all(name == "search_restaurants" for name, _ in calls)
    assert all(args["exact_diet_only"] is False for _, args in calls)
    assert [args["query"] for _, args in calls] == ["millet khichdi", "idli sambar"]
    choices_ev = next(e["data"] for e in events if e["event"] == "choices")
    assert choices_ev["inline_cart"] is True
    assert len(choices_ev["choices"]) == 2
    done_ev = next(e["data"] for e in events if e["event"] == "done")
    assert done_ev["step"] == "choose_dish"


def test_ok_order_it_without_context_falls_back_to_open_safe_options():
    profile = {"name": "Asha", "city": "Bengaluru", "address": "MG Road", "diet": "veg", "allergens": [], "default_budget": 500}
    events, calls = _run_direct_turn(profile=profile, history=[], recent_choices=[])
    assert [name for name, _ in calls] == ["search_restaurants"]
    assert calls[0][1]["open_only"] is True
    assert calls[0][1]["exact_diet_only"] is True
    choices_ev = next(e["data"] for e in events if e["event"] == "choices")
    assert choices_ev["inline_cart"] is True
    assert len(choices_ev["choices"]) == 1
    done_ev = next(e["data"] for e in events if e["event"] == "done")
    assert done_ev["step"] == "choose_dish"


def test_place_order_requires_explicit_yes_no_confirmation():
    from app.agent import _has_explicit_order_confirmation

    for yes_msg in (
        "yes",
        "Yes, confirm please",
        "haan",
        "go ahead",
        "confirm",
        "place my order",
        "proceed to payment",
        "pay now",
    ):
        assert _has_explicit_order_confirmation(yes_msg) is True, f"Expected True for {yes_msg!r}"

    for no_msg in (
        "",
        "no",
        "nope",
        "nahi",
        "mat karo",
        "cancel",
        "don't place order",
        "wait let me check",
        "yes wait no",
        "should I confirm?",
        "ok thanks",
        "show desserts",
    ):
        assert _has_explicit_order_confirmation(no_msg) is False, f"Expected False for {no_msg!r}"

    async def _run_with_llm_attempting_place_order(user_msg: str) -> list[str]:
        import json
        from contextlib import asynccontextmanager
        from types import SimpleNamespace
        from unittest.mock import patch
        from langchain_core.messages import AIMessage
        from app.agent import run_genie_turn

        called_tools: list[str] = []
        step = {"n": 0}

        class _FakeLLM:
            def bind_tools(self, tools):
                return self

            async def ainvoke(self, messages):
                step["n"] += 1
                if step["n"] == 1:
                    return AIMessage(
                        content="",
                        tool_calls=[
                            {
                                "name": "place_order",
                                "args": {"confirmation_id": "prev_123", "payment_method": "UPI"},
                                "id": "tc_place",
                            }
                        ],
                    )
                return AIMessage(content="Okay, order was not placed.")

        class _FakeSession:
            def __init__(self, read, write):
                pass

            async def __aenter__(self):
                return self

            async def __aexit__(self, *args):
                return False

            async def initialize(self):
                return None

            async def call_tool(self, name, args):
                called_tools.append(name)
                payload = json.dumps({"ok": True, "order_id": "ORD_1", "status": "PLACED", "total": 250})
                return SimpleNamespace(content=[SimpleNamespace(text=payload)], structuredContent=None)

        @asynccontextmanager
        async def _fake_streamable(*args, **kwargs):
            yield (object(), object())

        @asynccontextmanager
        async def _fake_httpx(*args, **kwargs):
            yield object()

        with (
            patch("app.agent.settings.groq_api_key", "test-key"),
            patch("app.agent.ChatGroq", return_value=_FakeLLM()),
            patch("app.agent.ClientSession", _FakeSession),
            patch("app.agent.streamable_http_client", _fake_streamable),
            patch("app.agent.httpx2.AsyncClient", _fake_httpx),
        ):
            async for _ in run_genie_turn(
                bearer_token="tok_test",
                profile={"name": "Asha", "city": "Bengaluru", "address": "MG Road", "diet": "veg", "allergens": [], "default_budget": 500},
                history=[
                    {"role": "assistant", "content": "Do you confirm placing this final order? Please reply Yes or No."}
                ],
                user_message=user_msg,
            ):
                pass
        return called_tools

    # Saying "no" or unrelated text MUST NEVER invoke place_order
    assert asyncio.run(_run_with_llm_attempting_place_order("no")) == []
    assert asyncio.run(_run_with_llm_attempting_place_order("nahi cancel")) == []
    assert asyncio.run(_run_with_llm_attempting_place_order("show desserts")) == []
    # Explicit "yes" allows place_order to proceed
    assert asyncio.run(_run_with_llm_attempting_place_order("yes")) == ["place_order"]


def test_place_order_high_value_requires_prior_warning_in_history():
    from app.agent import _has_prior_high_value_warning

    assert _has_prior_high_value_warning([]) is False
    assert (
        _has_prior_high_value_warning(
            [{"role": "assistant", "content": "Total is ₹450. Do you confirm placing this final order?"}]
        )
        is False
    )
    assert (
        _has_prior_high_value_warning(
            [{"role": "assistant", "content": "This high-value order totals ₹2,450 (exceeds ₹2,000). Please confirm again."}]
        )
        is True
    )

    async def _run_high_value_attempt(history: list[dict[str, str]]) -> list[str]:
        import json
        from contextlib import asynccontextmanager
        from types import SimpleNamespace
        from unittest.mock import patch
        from langchain_core.messages import AIMessage
        from app.agent import run_genie_turn

        called_tools: list[str] = []
        step = {"n": 0}

        class _FakeLLM:
            def bind_tools(self, tools):
                return self

            async def ainvoke(self, messages):
                step["n"] += 1
                if step["n"] == 1:
                    return AIMessage(
                        content="",
                        tool_calls=[
                            {
                                "name": "place_order",
                                "args": {"confirmation_id": "prev_hv1", "high_value_confirmed": True},
                                "id": "tc_hv",
                            }
                        ],
                    )
                return AIMessage(content="Please re-confirm the total above ₹2,000.")

        class _FakeSession:
            def __init__(self, read, write):
                pass

            async def __aenter__(self):
                return self

            async def __aexit__(self, *args):
                return False

            async def initialize(self):
                return None

            async def call_tool(self, name, args):
                called_tools.append(name)
                payload = json.dumps({"ok": True, "order_id": "ORD_HV", "status": "PLACED", "total": 2450})
                return SimpleNamespace(content=[SimpleNamespace(text=payload)], structuredContent=None)

        @asynccontextmanager
        async def _fake_streamable(*args, **kwargs):
            yield (object(), object())

        @asynccontextmanager
        async def _fake_httpx(*args, **kwargs):
            yield object()

        with (
            patch("app.agent.settings.groq_api_key", "test-key"),
            patch("app.agent.ChatGroq", return_value=_FakeLLM()),
            patch("app.agent.ClientSession", _FakeSession),
            patch("app.agent.streamable_http_client", _fake_streamable),
            patch("app.agent.httpx2.AsyncClient", _fake_httpx),
        ):
            async for _ in run_genie_turn(
                bearer_token="tok_test",
                profile={"name": "Asha", "city": "Bengaluru", "address": "MG Road", "diet": "veg", "allergens": [], "default_budget": 500},
                history=history,
                user_message="yes",
            ):
                pass
        return called_tools

    # Without prior > ₹2,000 warning in history, agent code BLOCKS place_order even if LLM sets high_value_confirmed=True
    assert (
        asyncio.run(
            _run_high_value_attempt(
                [{"role": "assistant", "content": "Total is ₹2,450. Do you confirm?"}]
            )
        )
        == []
    )
    # With prior > ₹2,000 warning AND explicit user "yes", place_order is permitted to reach MCP
    assert (
        asyncio.run(
            _run_high_value_attempt(
                [{"role": "assistant", "content": "High-value order: total ₹2,450 exceeds ₹2,000. Please confirm again."}]
            )
        )
        == ["place_order"]
    )
