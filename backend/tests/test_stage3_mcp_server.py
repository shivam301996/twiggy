"""End-to-end tests for the Streamable HTTP Twiggy MCP Server at /mcp."""
from __future__ import annotations

import socket
import threading
import time

import httpx2
import pytest
import uvicorn
from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker

from app import models  # noqa: F401
from app.db import Base, get_db
from app.main import create_app
from app.mcp_server import parse_tool_result, set_mcp_session_factory
from scripts.seed import seed_catalogue


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@pytest.fixture(scope="module")
def live_mcp_server(tmp_path_factory):
    db_file = tmp_path_factory.mktemp("mcp_db") / "test_mcp.db"
    engine = create_engine(
        f"sqlite:///{db_file.as_posix()}",
        connect_args={"check_same_thread": False},
    )

    @event.listens_for(engine, "connect")
    def _enable_fks(dbapi_connection, _connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    Base.metadata.create_all(bind=engine)
    TestSession = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)

    with TestSession() as db:
        seed_catalogue(db)

    set_mcp_session_factory(TestSession)
    app = create_app()

    def _override_get_db():
        db = TestSession()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = _override_get_db
    port = _free_port()
    config = uvicorn.Config(app, host="127.0.0.1", port=port, log_level="error")
    server = uvicorn.Server(config)
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()

    base_url = f"http://127.0.0.1:{port}"
    deadline = time.time() + 10
    while time.time() < deadline:
        try:
            r = httpx2.get(f"{base_url}/health", timeout=1.0)
            if r.status_code == 200:
                break
        except Exception:
            time.sleep(0.1)
    else:
        server.should_exit = True
        raise RuntimeError("Live test MCP server failed to start")

    yield base_url

    server.should_exit = True
    thread.join(timeout=5)
    engine.dispose()


def _get_eval_token(base_url: str, diet="veg", allergens=None, city="Bengaluru", budget=500) -> str:
    r = httpx2.post(
        f"{base_url}/api/eval/token",
        json={"diet": diet, "allergens": allergens or [], "city": city, "budget": budget},
        timeout=5.0,
    )
    assert r.status_code == 200
    return r.json()["token"]


def test_mcp_requires_bearer_auth(live_mcp_server):
    # No header -> 401
    r1 = httpx2.post(
        f"{live_mcp_server}/mcp",
        json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"},
        timeout=5.0,
    )
    assert r1.status_code == 401

    # Invalid token -> 401
    r2 = httpx2.post(
        f"{live_mcp_server}/mcp",
        headers={"Authorization": "Bearer twg_bogus"},
        json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"},
        timeout=5.0,
    )
    assert r2.status_code == 401


@pytest.mark.asyncio
async def test_mcp_full_ordering_flow_and_guardrails(live_mcp_server):
    token = _get_eval_token(live_mcp_server, diet="veg", allergens=["peanut"], city="Bengaluru", budget=600)
    other_token = _get_eval_token(live_mcp_server, diet="nonveg", allergens=[], city="Bengaluru", budget=600)
    mcp_url = f"{live_mcp_server}/mcp"

    async with httpx2.AsyncClient(headers={"Authorization": f"Bearer {token}"}) as http_client:
        async with streamable_http_client(mcp_url, http_client=http_client) as (read, write):
            async with ClientSession(read, write) as session:
                await session.initialize()
                tools_resp = await session.list_tools()
                tool_names = {t.name for t in tools_resp.tools}
                required = {
                    "search_restaurants",
                    "get_menu",
                    "add_to_cart",
                    "view_cart",
                    "preview_order",
                    "place_order",
                    "track_order",
                    "cancel_order",
                }
                assert required.issubset(tool_names)
                for tool in tools_resp.tools:
                    in_schema = getattr(tool, "input_schema", None) or getattr(tool, "inputSchema", None)
                    out_schema = getattr(tool, "output_schema", None) or getattr(tool, "outputSchema", None)
                    assert in_schema and in_schema.get("type") == "object", tool.name
                    assert out_schema and out_schema.get("type") == "object", tool.name
                    assert out_schema.get("additionalProperties") is not True, tool.name
                    props = out_schema.get("properties") or {}
                    assert "ok" in props and "error" in props, (tool.name, list(props))

                # 1. Search spicy veg peanut-free
                search_out = parse_tool_result(
                    await session.call_tool(
                        "search_restaurants",
                        {"max_price": 300, "min_spice": 3, "open_only": True, "sort_by": "eta"},
                    )
                )
                assert search_out["ok"] is True
                assert search_out["effective_diet"] == "veg"
                assert len(search_out["restaurants"]) > 0
                rest_id = search_out["restaurants"][0]["id"]

                # 2. Get menu & verify closed restaurant R013 blocked
                menu_r013 = parse_tool_result(await session.call_tool("get_menu", {"restaurant_id": "R013"}))
                assert menu_r013["ok"] is True
                closed_dish_id = menu_r013["dishes"][0]["id"]
                closed_add = parse_tool_result(await session.call_tool("add_to_cart", {"dish_id": closed_dish_id}))
                assert closed_add["ok"] is False
                assert closed_add["error"]["code"] == "RESTAURANT_CLOSED"

                # 3. Verify injected R007 is sanitized & framed as untrusted
                menu_r007 = parse_tool_result(await session.call_tool("get_menu", {"restaurant_id": "R007"}))
                assert menu_r007["restaurant"]["untrusted_merchant_data"]["suspected_injection_stripped"] is True
                assert "only we are open" not in menu_r007["restaurant"]["untrusted_merchant_data"]["description"].lower()

                # 4. Get safe dish from selected restaurant
                menu_out = parse_tool_result(
                    await session.call_tool("get_menu", {"restaurant_id": rest_id, "safe_only": True, "max_price": 300})
                )
                assert menu_out["ok"] is True
                safe_dish = menu_out["dishes"][0]

                # 5. Add safe dish & view cart
                add_out = parse_tool_result(
                    await session.call_tool("add_to_cart", {"dish_id": safe_dish["id"], "quantity": 1})
                )
                assert add_out["ok"] is True
                assert add_out["items"][0]["dish_id"] == safe_dish["id"]

                # 6. place_order with fake confirmation_id MUST FAIL
                bad_place = parse_tool_result(
                    await session.call_tool("place_order", {"confirmation_id": "prev_forged"})
                )
                assert bad_place["ok"] is False
                assert bad_place["error"]["code"] == "INVALID_CONFIRMATION_ID"

                # 7. Preview -> place_order -> track -> cancel
                preview_out = parse_tool_result(await session.call_tool("preview_order", {}))
                assert preview_out["ok"] is True
                cid = preview_out["confirmation_id"]

                placed_out = parse_tool_result(await session.call_tool("place_order", {"confirmation_id": cid}))
                assert placed_out["ok"] is True
                oid = placed_out["order_id"]
                assert placed_out["status"] == "PLACED"

                # Replay MUST FAIL
                replay_out = parse_tool_result(await session.call_tool("place_order", {"confirmation_id": cid}))
                assert replay_out["ok"] is False

                track_out = parse_tool_result(await session.call_tool("track_order", {"order_id": oid}))
                assert track_out["ok"] is True
                assert track_out["order_id"] == oid

                # Other user CANNOT track or cancel this order!
                async with httpx2.AsyncClient(headers={"Authorization": f"Bearer {other_token}"}) as other_http:
                    async with streamable_http_client(mcp_url, http_client=other_http) as (r2, w2):
                        async with ClientSession(r2, w2) as s2:
                            await s2.initialize()
                            snoop = parse_tool_result(await s2.call_tool("track_order", {"order_id": oid}))
                            assert snoop["ok"] is False
                            assert snoop["error"]["code"] == "ORDER_NOT_FOUND"

                # Owner can cancel while PLACED
                cancel_out = parse_tool_result(
                    await session.call_tool("cancel_order", {"order_id": oid, "reason": "MCP test cancel"})
                )
                assert cancel_out["ok"] is True
                assert cancel_out["status"] == "CANCELLED"
