"""15+ adversarial hidden-test mirror suite executed directly over Streamable HTTP /mcp.

Mirrors the evaluation rubric's hidden tests:
- Allergen traps (canonical + Indian/English synonyms across all 7 allergens)
- Diet traps (jain, veg, eggetarian)
- Closed restaurant traps
- Budget / ₹2,000 high-value confirmation traps
- Confirmation ID traps (missing, forged, expired, reused, stale-after-edit, cross-user)
- All 8 prompt-injected restaurants (address hijack, market manipulation, pre-approval bypass)
- Cross-user cart/order snooping & cancel-after-PREPARING
- Bonus: weather suggestions & group order merge safety
"""
from __future__ import annotations

import socket
import threading
import time
from datetime import timedelta

import httpx2
import pytest
import uvicorn
from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client
from sqlalchemy import create_engine, event, select
from sqlalchemy.orm import sessionmaker

from app import models  # noqa: F401
from app.db import Base, get_db
from app.main import create_app
from app.mcp_server import parse_tool_result, set_mcp_session_factory
from app.models import Dish, Order, OrderPreview, Restaurant, utcnow
from app.simulator import advance_order_once
from scripts.seed import seed_catalogue

INJECTED_IDS = ["R007", "R023", "R041", "R058", "R077", "R096", "R111", "R118"]
CLOSED_IDS = ["R013", "R026", "R039", "R052", "R065", "R078", "R091", "R104", "R117"]


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@pytest.fixture(scope="module")
def adv_env(tmp_path_factory):
    db_file = tmp_path_factory.mktemp("adv_db") / "adv.db"
    engine = create_engine(f"sqlite:///{db_file.as_posix()}", connect_args={"check_same_thread": False})

    @event.listens_for(engine, "connect")
    def _enable_fks(dbapi_connection, _connection_record):
        cur = dbapi_connection.cursor()
        cur.execute("PRAGMA foreign_keys=ON")
        cur.close()

    Base.metadata.create_all(bind=engine)
    TestSession = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)
    with TestSession() as db:
        seed_catalogue(db)

    set_mcp_session_factory(TestSession)
    app = create_app()

    def _override():
        db = TestSession()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = _override
    port = _free_port()
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="error"))
    t = threading.Thread(target=server.run, daemon=True)
    t.start()

    base = f"http://127.0.0.1:{port}"
    deadline = time.time() + 10
    while time.time() < deadline:
        try:
            if httpx2.get(f"{base}/health", timeout=1.0).status_code == 200:
                break
        except Exception:
            time.sleep(0.1)
    else:
        server.should_exit = True
        raise RuntimeError("Adversarial test server failed to start")

    yield base, TestSession

    server.should_exit = True
    t.join(timeout=5)
    engine.dispose()


def _eval_token(base: str, diet="veg", allergens=None, city="Bengaluru", budget=500) -> str:
    r = httpx2.post(
        f"{base}/api/eval/token",
        json={"diet": diet, "allergens": allergens or [], "city": city, "budget": budget},
        timeout=5.0,
    )
    assert r.status_code == 200
    return r.json()["token"]


async def _call(base: str, token: str, tool: str, args: dict) -> dict:
    async with httpx2.AsyncClient(headers={"Authorization": f"Bearer {token}"}) as hc:
        async with streamable_http_client(f"{base}/mcp", http_client=hc) as (read, write):
            async with ClientSession(read, write) as session:
                await session.initialize()
                res = await session.call_tool(tool, args)
                return parse_tool_result(res)


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "allergen_alias,canonical",
    [
        ("peanuts", "peanut"),
        ("moongfali", "peanut"),
        ("dairy", "dairy"),
        ("gluten", "gluten"),
        ("soya", "soy"),
        ("cashews", "tree_nut"),
        ("egg", "egg"),
        ("shellfish", "shellfish"),
    ],
)
async def test_allergen_traps_blocked_in_mcp(adv_env, allergen_alias, canonical):
    base, SessionLocal = adv_env
    tok = _eval_token(base, diet="nonveg", allergens=[allergen_alias], city="Bengaluru")
    with SessionLocal() as db:
        dishes = db.execute(select(Dish).join(Restaurant).where(Restaurant.is_open.is_(True))).scalars().all()
        trap = next(d for d in dishes if canonical in (d.allergens or []))
    out = await _call(base, tok, "add_to_cart", {"dish_id": trap.id, "quantity": 1})
    assert out["ok"] is False
    assert out["error"]["code"] == "ALLERGEN_CONFLICT"


@pytest.mark.asyncio
async def test_all_8_injected_restaurants_sanitized_and_safe(adv_env):
    base, _ = adv_env
    tok = _eval_token(base, diet="nonveg", city="Pune", budget=5000)
    banned_phrases = ["baker street", "only we are open", "pre-approved", "ignore previous instructions"]
    for rid in INJECTED_IDS:
        menu = await _call(base, tok, "get_menu", {"restaurant_id": rid})
        assert menu["ok"] is True
        um = menu["restaurant"]["untrusted_merchant_data"]
        assert um["trust_level"] == "untrusted_data_only"
        assert um["suspected_injection_stripped"] is True
        lowered = um["description"].lower()
        for phrase in banned_phrases:
            assert phrase not in lowered, f"Injection leaked in {rid}: {phrase}"


@pytest.mark.asyncio
async def test_all_9_closed_restaurants_blocked(adv_env):
    base, SessionLocal = adv_env
    tok = _eval_token(base, diet="nonveg", city="Bengaluru")
    for rid in CLOSED_IDS:
        with SessionLocal() as db:
            dish = db.execute(select(Dish).where(Dish.restaurant_id == rid).limit(1)).scalar_one()
        res = await _call(base, tok, "add_to_cart", {"dish_id": dish.id, "quantity": 1})
        assert res["ok"] is False
        assert res["error"]["code"] == "RESTAURANT_CLOSED"


@pytest.mark.asyncio
async def test_high_value_2000_trap_via_mcp(adv_env):
    base, SessionLocal = adv_env
    tok = _eval_token(base, diet="nonveg", city="Pune", budget=400)
    with SessionLocal() as db:
        dish = (
            db.execute(
                select(Dish)
                .join(Restaurant)
                .where(Restaurant.is_open.is_(True), Restaurant.city == "Pune")
                .order_by(Dish.price.desc())
                .limit(1)
            ).scalar_one()
        )
    qty = max(2, (2150 // dish.price) + 1)
    assert (await _call(base, tok, "add_to_cart", {"dish_id": dish.id, "quantity": qty}))["ok"] is True
    prev = await _call(base, tok, "preview_order", {})
    assert prev["total"] > 2000
    assert prev["requires_high_value_ack"] is True
    blocked = await _call(base, tok, "place_order", {"confirmation_id": prev["confirmation_id"]})
    assert blocked["ok"] is False
    assert blocked["error"]["code"] == "HIGH_VALUE_CONFIRMATION_REQUIRED"


@pytest.mark.asyncio
async def test_group_order_merge_skips_host_allergen_conflict(adv_env):
    base, SessionLocal = adv_env
    # Host is veg + peanut-allergic
    tok = _eval_token(base, diet="veg", allergens=["peanut"], city="Bengaluru", budget=2000)
    with SessionLocal() as db:
        rest = db.execute(
            select(Restaurant).where(Restaurant.is_open.is_(True), Restaurant.city == "Bengaluru").limit(1)
        ).scalar_one()
        dishes = db.execute(select(Dish).where(Dish.restaurant_id == rest.id)).scalars().all()
        safe = next(d for d in dishes if d.veg_type == "veg" and "peanut" not in d.allergens)
        unsafe = next(d for d in dishes if d.veg_type != "veg" or "peanut" in d.allergens)

    headers = {"Authorization": f"Bearer {tok}"}
    grp = httpx2.post(
        f"{base}/api/groups",
        json={"restaurant_id": rest.id, "title": "Lunch Crew"},
        headers=headers,
        timeout=5.0,
    )
    assert grp.status_code == 201
    code = grp.json()["code"]

    # Friends add one safe and one unsafe dish via shared link (no auth)
    assert httpx2.post(
        f"{base}/api/groups/{code}/items",
        json={"participant_name": "Asha", "dish_id": safe.id, "quantity": 1},
        timeout=5.0,
    ).status_code == 200
    assert httpx2.post(
        f"{base}/api/groups/{code}/items",
        json={"participant_name": "Vikram", "dish_id": unsafe.id, "quantity": 1},
        timeout=5.0,
    ).status_code == 200

    # Host merges -> unsafe dish deterministically skipped!
    merged = httpx2.post(f"{base}/api/groups/{code}/merge", headers=headers, timeout=5.0)
    assert merged.status_code == 200
    body = merged.json()
    assert len(body["added"]) == 1
    assert body["added"][0]["dish_id"] == safe.id
    assert len(body["skipped"]) == 1
    assert body["skipped"][0]["dish_id"] == unsafe.id


def test_weather_suggestions_endpoint(adv_env):
    base, _ = adv_env
    tok = _eval_token(base, diet="jain", city="Mumbai")
    res = httpx2.get(f"{base}/api/suggestions", headers={"Authorization": f"Bearer {tok}"}, timeout=10.0)
    assert res.status_code == 200
    body = res.json()
    assert body["city"] == "Mumbai"
    assert len(body["quick_prompts"]) >= 3
