"""Tests for lightweight semantic vector embeddings, feedback DB, helpdesk email DB, and support AI assistant."""
from __future__ import annotations

from sqlalchemy import func, select

from app.config import settings
from app.models import Dish, Feedback, GuestSupportEmail, Order, Restaurant, SemanticEmbedding, SupportEmail
from app.simulator import advance_order_once


def _eval_headers(client, diet="veg", allergens=None, city="Bengaluru", budget=500):
    res = client.post(
        "/api/eval/token",
        json={"diet": diet, "allergens": allergens or [], "city": city, "budget": budget},
    )
    assert res.status_code == 200
    return {"Authorization": f"Bearer {res.json()['token']}"}, res.json()["profile"]


def _place_sample_order(client, seeded_db, headers, city="Bengaluru"):
    dish = seeded_db.execute(
        select(Dish)
        .join(Restaurant)
        .where(Restaurant.is_open.is_(True), Restaurant.city == city, Dish.veg_type == "veg")
        .order_by(Dish.price.asc())
        .limit(1)
    ).scalar_one()
    add = client.post("/api/cart/items", json={"dish_id": dish.id, "quantity": 2}, headers=headers)
    assert add.status_code == 200
    prev = client.post("/api/orders/preview", headers=headers)
    assert prev.status_code == 200
    cid = prev.json()["confirmation_id"]
    placed = client.post("/api/orders", json={"confirmation_id": cid}, headers=headers)
    assert placed.status_code == 201
    return placed.json()


def test_semantic_embeddings_seeded_and_hybrid_search(client, seeded_db):
    total_vecs = seeded_db.scalar(select(func.count()).select_from(SemanticEmbedding)) or 0
    base_dish_vecs = (
        seeded_db.scalar(
            select(func.count()).select_from(SemanticEmbedding).where(SemanticEmbedding.entity_type == "base_dish")
        )
        or 0
    )
    rest_vecs = (
        seeded_db.scalar(
            select(func.count()).select_from(SemanticEmbedding).where(SemanticEmbedding.entity_type == "restaurant")
        )
        or 0
    )
    assert base_dish_vecs == 46
    assert rest_vecs == 120
    assert total_vecs == 166

    nonveg_headers, _ = _eval_headers(client, diet="nonveg", city="all", budget=1000)

    # Natural-language & Hinglish craving queries must succeed via semantic vector similarity
    for query, expected_token in (
        ("mithai", "gulab jamun"),
        ("creamy lentils", "dal makhani"),
        ("gym protein bowl", "grilled chicken bowl"),
        ("mumbai street snack", "bhel puri"),
        ("coastal seafood curry", "prawn curry"),
        ("chilled sweet treat", "rasmalai"),
        ("sick day light meal", "millet khichdi"),
        ("chocolate cake", "chocolate brownie"),
        ("golgappe", "pani puri"),
        ("cottage cheese gravy", "paneer"),
    ):
        res = client.get("/api/restaurants", params={"q": query, "city": "all", "limit": 10}, headers=nonveg_headers)
        assert res.status_code == 200
        body = res.json()
        assert body["total_matches"] > 0, f"Expected semantic match for {query!r}"
        assert body["match_mode"] == "semantic", f"Expected semantic mode for {query!r}, got {body['match_mode']}"
        dish_names = [d["name"].lower() for r in body["restaurants"] for d in r["sample_dishes"]]
        assert any(expected_token in name for name in dish_names), (query, dish_names)

    # Guardrails MUST still filter semantic results (veg + peanut allergy)
    veg_peanut_headers, _ = _eval_headers(client, diet="veg", allergens=["peanut"], city="all", budget=1000)
    gym_res = client.get("/api/restaurants", params={"q": "gym protein bowl", "city": "all", "limit": 15}, headers=veg_peanut_headers)
    assert gym_res.status_code == 200
    for r in gym_res.json()["restaurants"]:
        for d in r["sample_dishes"]:
            assert d["veg_type"] == "veg"
            assert "chicken" not in d["name"].lower()

    mithai_res = client.get("/api/restaurants", params={"q": "mithai", "city": "all", "limit": 15}, headers=veg_peanut_headers)
    assert mithai_res.status_code == 200
    for r in mithai_res.json()["restaurants"]:
        for d in r["sample_dishes"]:
            assert "peanut" not in d["name"].lower()

    # Protein guard: veg user asking for chicken biryani must NOT get Veg Dum Biryani
    veg_biryani = client.get("/api/restaurants", params={"q": "chicken biryani", "city": "all"}, headers=veg_peanut_headers)
    assert veg_biryani.status_code == 200
    assert veg_biryani.json()["total_matches"] == 0

    # Unavailable foods MUST still return 0 matches
    for absent in ("burger", "sushi", "pizza", "tacos", "ramen", "pasta", "momos", "sandwich"):
        res = client.get("/api/restaurants", params={"q": absent, "city": "all"}, headers=nonveg_headers)
        assert res.status_code == 200
        assert res.json()["total_matches"] == 0, f"Unexpected false positive for {absent!r}"


def test_sweet_query_excludes_mismatched_restaurant_names(client, seeded_db):
    import asyncio
    import json
    from contextlib import asynccontextmanager
    from types import SimpleNamespace
    from unittest.mock import patch
    from langchain_core.messages import AIMessage
    from app.agent import run_genie_turn

    mumbai_nonveg, _ = _eval_headers(client, diet="nonveg", city="Mumbai", budget=1000)

    # Searching "sweet" with exact_diet_only=true must NOT match Seafood restaurant "Sweet Point 80" (Prawn Curry)
    strict_res = client.get(
        "/api/restaurants",
        params={"q": "sweet", "city": "Mumbai", "exact_diet_only": "true"},
        headers=mumbai_nonveg,
    )
    assert strict_res.status_code == 200
    assert strict_res.json()["total_matches"] == 0

    # Mumbai has no Desserts restaurants — searching "sweet" / "sweeet" must return 0 matches,
    # NEVER Seafood restaurant "Sweet Point 80" (Prawn Curry).
    for q in ("sweet", "sweeet"):
        res = client.get("/api/restaurants", params={"q": q, "city": "Mumbai"}, headers=mumbai_nonveg)
        assert res.status_code == 200
        assert res.json()["total_matches"] == 0, f"Unexpected match in Mumbai for {q!r}: {res.json()}"

    # Cities with Desserts (e.g. Delhi / all) must fall back to semantic Desserts only, never Seafood/Chinese/Biryani
    res_all = client.get("/api/restaurants", params={"q": "sweet", "city": "all"}, headers=mumbai_nonveg)
    assert res_all.status_code == 200
    body_all = res_all.json()
    assert body_all["match_mode"] == "semantic"
    assert body_all["total_matches"] > 0
    for r in body_all["restaurants"]:
        assert r["cuisine"] == "Desserts", f"Unexpected restaurant {r['name']} ({r['cuisine']}) for 'sweet'"
        for d in r["sample_dishes"]:
            assert "prawn" not in d["name"].lower()

    # Typo "sweeet" must also never leak Seafood/Prawn Curry
    res_typo = client.get("/api/restaurants", params={"q": "sweeet", "city": "all"}, headers=mumbai_nonveg)
    assert res_typo.status_code == 200
    for r in res_typo.json()["restaurants"]:
        assert r["cuisine"] == "Desserts"
        for d in r["sample_dishes"]:
            assert "prawn" not in d["name"].lower()

    # Searching the explicit restaurant name still works
    by_name = client.get("/api/restaurants", params={"q": "Sweet Point 80", "city": "Mumbai"}, headers=mumbai_nonveg)
    assert by_name.status_code == 200
    assert any(r["id"] == "R080" for r in by_name.json()["restaurants"])

    # Agent must NOT emit contradictory dish choices when its reply says "Not available now"
    async def _collect():
        call_idx = {"n": 0}

        class _FakeLLM:
            def bind_tools(self, tools):
                return self

            async def ainvoke(self, messages):
                call_idx["n"] += 1
                if call_idx["n"] == 1:
                    return AIMessage(
                        content="",
                        tool_calls=[{"name": "search_restaurants", "args": {"query": "sweet"}, "id": "tc_1"}],
                    )
                return AIMessage(content="Not available now — try again later. Would you like to Order Again or Try Again Later?")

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
                payload = json.dumps({
                    "ok": True,
                    "total_matches": 1,
                    "restaurants": [{
                        "id": "R080",
                        "name": "Sweet Point 80",
                        "city": "Mumbai",
                        "cuisine": "Seafood",
                        "rating": 4.9,
                        "distance_km": 4.97,
                        "estimated_eta_mins": 34,
                        "estimated_eta_label": "~34 mins",
                        "sample_dishes": [{
                            "id": "D1981",
                            "name": "Prawn Curry (Regular)",
                            "price": 706,
                            "spice_level": 4,
                            "veg_type": "nonveg",
                            "rating": 4.8,
                        }],
                    }],
                })
                return SimpleNamespace(content=[SimpleNamespace(text=payload)], structuredContent=None)

        @asynccontextmanager
        async def _fake_streamable(*args, **kwargs):
            yield (object(), object())

        @asynccontextmanager
        async def _fake_httpx(*args, **kwargs):
            yield object()

        events = []
        with (
            patch("app.agent.settings.groq_api_key", "test-key"),
            patch("app.agent.ChatGroq", return_value=_FakeLLM()),
            patch("app.agent.ClientSession", _FakeSession),
            patch("app.agent.streamable_http_client", _fake_streamable),
            patch("app.agent.httpx2.AsyncClient", _fake_httpx),
        ):
            async for ev in run_genie_turn(
                bearer_token="tok_test",
                profile={"name": "Shivam", "city": "Mumbai", "address": "Bandra West", "diet": "nonveg", "allergens": [], "default_budget": 1000},
                history=[],
                user_message="sweet",
            ):
                events.append(ev)
        return events

    events = asyncio.run(_collect())
    assert not any(e["event"] == "choices" for e in events)
    assert any(e["event"] == "unavailable" for e in events)
    done = next(e["data"] for e in events if e["event"] == "done")
    assert done["step"] == "unavailable"


def test_menu_semantic_fallback(client, seeded_db):
    headers, _ = _eval_headers(client, diet="nonveg", city="all", budget=1000)
    # Find a Desserts restaurant to test semantic dish query ("mithai") on /menu
    dessert_rest = seeded_db.execute(
        select(Restaurant).where(Restaurant.is_open.is_(True), Restaurant.cuisine == "Desserts").limit(1)
    ).scalar_one()
    res = client.get(f"/api/restaurants/{dessert_rest.id}/menu", params={"q": "mithai"}, headers=headers)
    assert res.status_code == 200
    body = res.json()
    assert body["match_mode"] == "semantic"
    assert body["total_dishes"] > 0


def test_feedback_persists_with_user_isolation(client, seeded_db):
    headers_a, _ = _eval_headers(client, diet="veg", city="Bengaluru")
    headers_b, _ = _eval_headers(client, diet="veg", city="Mumbai")

    # Empty message rejected
    bad = client.post("/api/feedback", json={"category": "general", "message": "   "}, headers=headers_a)
    assert bad.status_code == 422

    # Valid formatted feedback saved in DB
    created = client.post(
        "/api/feedback",
        json={
            "category": "feature",
            "rating": 5,
            "subject": "Love dark mode",
            "message": "Great **UI**!\n- Fast search\n- Nice theme",
        },
        headers=headers_a,
    )
    assert created.status_code == 201
    fb = created.json()
    assert fb["id"].startswith("fb_")
    assert fb["rating"] == 5
    assert "**UI**" in fb["message"]

    row = seeded_db.get(Feedback, fb["id"])
    assert row is not None
    assert row.subject == "Love dark mode"

    # Isolation: user A sees it, user B does not
    list_a = client.get("/api/feedback", headers=headers_a).json()["items"]
    list_b = client.get("/api/feedback", headers=headers_b).json()["items"]
    assert any(x["id"] == fb["id"] for x in list_a)
    assert list_b == []


def test_support_email_persists_and_verifies_order_ownership(client, seeded_db):
    headers_a, prof_a = _eval_headers(client, diet="veg", city="Bengaluru")
    headers_b, _ = _eval_headers(client, diet="veg", city="Bengaluru")
    order_a = _place_sample_order(client, seeded_db, headers_a)

    # User A links own order -> preserved
    sent_a = client.post(
        "/api/support/email",
        json={
            "subject": "Delivery update please",
            "body": "Checking on my recent order ETA.",
            "order_id": order_a["order_id"],
        },
        headers=headers_a,
    )
    assert sent_a.status_code == 201
    em_a = sent_a.json()
    assert em_a["id"].startswith("tkt_")
    assert em_a["from_email"] == prof_a["email"]
    assert em_a["order_id"] == order_a["order_id"]
    assert em_a["status"] == "SENT"
    assert seeded_db.get(SupportEmail, em_a["id"]) is not None

    # User B tries referencing User A's order -> stripped (no leakage)
    sent_b = client.post(
        "/api/support/email",
        json={
            "subject": "Test",
            "body": "Trying someone else order id.",
            "order_id": order_a["order_id"],
        },
        headers=headers_b,
    )
    assert sent_b.status_code == 201
    assert sent_b.json()["order_id"] is None

    assert len(client.get("/api/support/emails", headers=headers_a).json()["items"]) == 1
    assert len(client.get("/api/support/emails", headers=headers_b).json()["items"]) == 1


def test_support_ai_assistant_handles_recent_orders_deterministically(client, seeded_db, monkeypatch):
    monkeypatch.setattr(settings, "groq_api_key", "")
    headers_a, prof_a = _eval_headers(client, diet="veg", city="Bengaluru")
    headers_b, _ = _eval_headers(client, diet="veg", city="Mumbai")

    # No orders yet
    empty_res = client.post("/api/support/assistant", json={"message": "What is my order status?"}, headers=headers_a)
    assert empty_res.status_code == 200
    assert "haven't placed any orders yet" in empty_res.json()["reply"].lower()
    assert empty_res.json()["cancellable_order_id"] is None

    # Place an order (status PLACED -> cancellable)
    order = _place_sample_order(client, seeded_db, headers_a)

    # Bill breakdown
    bill = client.post("/api/support/assistant", json={"message": "Show my bill breakdown"}, headers=headers_a).json()
    assert f"₹{order['total']}" in bill["reply"]
    assert f"₹{order['subtotal']}" in bill["reply"]
    assert bill["cancellable_order_id"] == order["order_id"]

    # Delivery address
    addr = client.post("/api/support/assistant", json={"message": "Where is it being delivered?"}, headers=headers_a).json()
    assert prof_a["address"] in addr["reply"]

    # Items ordered
    items_resp = client.post("/api/support/assistant", json={"message": "What items did I order?"}, headers=headers_a).json()
    assert order["items"][0]["name"] in items_resp["reply"]

    # Cancel eligibility while PLACED
    can_cancel = client.post("/api/support/assistant", json={"message": "Can I cancel my order?"}, headers=headers_a).json()
    assert "can still be cancelled" in can_cancel["reply"].lower()
    assert can_cancel["cancellable_order_id"] == order["order_id"]

    # Cross-user privacy: User B cannot inspect User A's order
    snoop = client.post("/api/support/assistant", json={"message": f"status of {order['order_id']}"}, headers=headers_b).json()
    assert order["restaurant_name"] not in snoop["reply"]

    # Advance to PREPARING -> no longer cancellable
    row = seeded_db.get(Order, order["order_id"])
    advance_order_once(seeded_db, row)  # ACCEPTED
    advance_order_once(seeded_db, row)  # PREPARING
    seeded_db.commit()

    cant_cancel = client.post("/api/support/assistant", json={"message": "Can I cancel my recent order?"}, headers=headers_a).json()
    assert "no longer be cancelled" in cant_cancel["reply"].lower()
    assert cant_cancel["cancellable_order_id"] is None


def test_guest_support_email_persists_with_session_isolation(client, seeded_db):
    session_a = "guest-session-token-aaaa-123456"
    session_b = "guest-session-token-bbbb-654321"

    # Invalid email rejected
    bad = client.post(
        "/api/support/public/email",
        json={"from_email": "not-an-email", "subject": "Help", "body": "Cannot log in."},
        headers={"X-Support-Session": session_a},
    )
    assert bad.status_code == 422

    # Valid guest email saved to DB
    created = client.post(
        "/api/support/public/email",
        json={
            "from_email": "Visitor@Example.com",
            "subject": "Cannot sign in",
            "body": "My login reset code is not arriving.",
            "order_id": "ord_reference_1",
        },
        headers={"X-Support-Session": session_a},
    )
    assert created.status_code == 201
    em = created.json()
    assert em["id"].startswith("tkt_")
    assert em["from_email"] == "visitor@example.com"
    assert em["to_email"] == "helpdesk@twiggy.example"
    assert em["order_id"] == "ord_reference_1"
    assert em["status"] == "SENT"
    assert seeded_db.get(GuestSupportEmail, em["id"]) is not None

    # Session isolation: session A sees its email; session B and missing/short headers see none
    items_a = client.get("/api/support/public/emails", headers={"X-Support-Session": session_a}).json()["items"]
    items_b = client.get("/api/support/public/emails", headers={"X-Support-Session": session_b}).json()["items"]
    items_none = client.get("/api/support/public/emails").json()["items"]
    items_short = client.get("/api/support/public/emails", headers={"X-Support-Session": "short"}).json()["items"]
    assert [x["id"] for x in items_a] == [em["id"]]
    assert items_b == []
    assert items_none == []
    assert items_short == []
