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
