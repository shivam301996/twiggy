"""Tests for Genie health & everyday wellness intelligence and semantic dish matching."""
from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
import json
from types import SimpleNamespace
from unittest.mock import patch

from langchain_core.messages import AIMessage
import pytest

from app.agent import (
    _is_health_wellness_query,
    _replace_query_typos_with_canonical,
    build_system_prompt,
    run_genie_turn,
)
from app.commerce import _get_canonical_vocab


def _eval_headers(client, diet="veg", allergens=None, city="Bengaluru", budget=500):
    res = client.post(
        "/api/eval/token",
        json={"diet": diet, "allergens": allergens or [], "city": city, "budget": budget},
    )
    assert res.status_code == 200
    return {"Authorization": f"Bearer {res.json()['token']}"}, res.json()["profile"]


@pytest.mark.parametrize(
    "query,expected_tokens",
    [
        ("good for stomach", ("millet khichdi", "idli sambar", "jeera rice", "rava upma")),
        ("gut health", ("idli sambar", "millet khichdi", "quinoa salad", "sprouts chaat")),
        ("feeling bloated", ("millet khichdi", "jeera rice", "idli sambar", "rava upma")),
        ("feeling dizzy", ("lemon rice", "idli sambar", "rava upma", "millet khichdi")),
        ("acidity", ("millet khichdi", "idli sambar", "rava upma", "jeera rice")),
        ("nausea", ("millet khichdi", "idli sambar", "rava upma", "jeera rice")),
        ("constipation", ("quinoa salad", "sprouts chaat", "millet khichdi")),
        ("diarrhea", ("jeera rice", "millet khichdi", "idli sambar")),
        ("cold and cough", ("millet khichdi", "idli sambar", "rava upma")),
        ("fever", ("millet khichdi", "idli sambar", "rava upma")),
        ("headache", ("lemon rice", "millet khichdi", "idli sambar", "quinoa salad")),
        ("tired low energy", ("millet khichdi", "lemon rice", "quinoa salad")),
        ("pet dard", ("millet khichdi", "jeera rice", "idli sambar")),
        ("chakkar", ("lemon rice", "millet khichdi", "idli sambar")),
        ("thakan", ("lemon rice", "millet khichdi", "idli sambar", "quinoa salad")),
        ("feeling ill", ("millet khichdi", "idli sambar", "rava upma", "jeera rice")),
    ],
)
def test_wellness_queries_match_gentle_dishes(client, query, expected_tokens):
    headers, _ = _eval_headers(client, diet="veg", city="all", budget=1000)
    res = client.get(
        "/api/restaurants",
        params={"q": query, "city": "all", "max_spice": 2, "limit": 12},
        headers=headers,
    )
    assert res.status_code == 200
    body = res.json()
    assert body["total_matches"] > 0, f"Expected matches for wellness query {query!r}"
    assert body["match_mode"] == "semantic"
    dish_names = [d["name"].lower() for r in body["restaurants"] for d in r["sample_dishes"]]
    assert any(
        tok in name for tok in expected_tokens for name in dish_names
    ), f"{query!r} returned unexpected dishes: {dish_names[:10]}"


def test_wellness_queries_still_enforce_allergens_and_jain(client):
    # Peanut + dairy allergic user asking for dizzy relief must never get peanut or dairy dishes
    headers, _ = _eval_headers(client, diet="veg", allergens=["peanut", "dairy"], city="all", budget=1000)
    res = client.get(
        "/api/restaurants",
        params={"q": "feeling dizzy", "city": "all", "max_spice": 2, "limit": 15},
        headers=headers,
    )
    assert res.status_code == 200
    for r in res.json()["restaurants"]:
        for d in r["sample_dishes"]:
            low = d["name"].lower()
            assert "peanut" not in low
            assert "custard" not in low
            assert "rasmalai" not in low
            assert "paneer" not in low

    # Jain user asking for bloated relief must only receive Jain-friendly veg dishes
    jain_headers, _ = _eval_headers(client, diet="jain", city="all", budget=1000)
    jres = client.get(
        "/api/restaurants",
        params={"q": "feeling bloated", "city": "all", "max_spice": 1, "limit": 15},
        headers=jain_headers,
    )
    assert jres.status_code == 200
    assert jres.json()["total_matches"] > 0
    for r in jres.json()["restaurants"]:
        for d in r["sample_dishes"]:
            assert d["veg_type"] == "veg"
            assert d["jain_friendly"] is True


def test_wellness_detector_and_prompt_and_typo_protection(seeded_db):
    # Positive matches
    for msg in (
        "What's good for stomach?",
        "What is good for gut health?",
        "Feeling dizzy what to eat",
        "Feeling bloated what to eat",
        "I have acidity and nausea",
        "Mild food for fever and cough",
        "chakkar aa raha hai kya khau",
    ):
        assert _is_health_wellness_query(msg), msg

    # Negative matches
    for msg in ("Hi Genie!", "spicy biryani under 300", "chocolate brownie", "make it two"):
        assert not _is_health_wellness_query(msg), msg

    # System prompt includes practical guidance, red-flag advice & disclaimer
    prompt = build_system_prompt(
        {"name": "Asha", "city": "Bengaluru", "address": "MG Road", "diet": "veg", "allergens": ["peanut"], "default_budget": 500}
    )
    low_prompt = prompt.lower()
    for term in ("stomach", "gut", "bloated", "dizzy", "millet khichdi", "idli sambar", "not medical advice", "urgent medical care", "exact_diet_only=false"):
        assert term in low_prompt, term

    # Health words must not be mangled by typo-to-canonical replacement
    vocab_words = list(_get_canonical_vocab(seeded_db).keys())
    sample = (
        "For eyes, vision, eyesight, skin, hair, bones, joints, heart, brain, memory, focus, "
        "sleep, stress, immunity, iron, anemia, diabetes, liver, kidney, teeth, gums, period cramps, "
        "stomach, gut health, bloating, dizzy spells, acidity, nausea, fever, cough, constipation, "
        "diarrhea, fatigue, carrots, spinach, almonds, chakkar, aankhon, and kamzori try Millet Khichdi."
    )
    rewritten = _replace_query_typos_with_canonical(sample, sample, vocab_words)
    assert rewritten == sample


@pytest.mark.parametrize(
    "query,expected_tokens",
    [
        ("WHATS GOOD FOR EYES", ("quinoa salad", "sprouts chaat", "paneer tikka salad", "millet khichdi")),
        ("dry eyes", ("quinoa salad", "sprouts chaat", "millet khichdi")),
        ("eye strain", ("quinoa salad", "sprouts chaat", "millet khichdi")),
        ("aankhon ke liye", ("quinoa salad", "sprouts chaat", "millet khichdi")),
        ("good for skin", ("quinoa salad", "sprouts chaat", "fruit custard")),
        ("hair fall", ("sprouts chaat", "quinoa salad", "millet khichdi")),
        ("bone health", ("paneer tikka salad", "quinoa salad", "sprouts chaat")),
        ("heart health", ("quinoa salad", "sprouts chaat", "millet khichdi", "idli sambar")),
        ("blood pressure", ("quinoa salad", "sprouts chaat", "millet khichdi", "idli sambar")),
        ("brain focus memory", ("quinoa salad", "sprouts chaat", "millet khichdi")),
        ("better sleep", ("millet khichdi", "idli sambar", "jeera rice", "rava upma")),
        ("immunity boost", ("sprouts chaat", "quinoa salad", "millet khichdi", "idli sambar")),
        ("iron anemia", ("sprouts chaat", "quinoa salad", "millet khichdi", "dal makhani")),
        ("diabetes blood sugar", ("quinoa salad", "sprouts chaat", "millet khichdi", "paneer tikka salad")),
    ],
)
def test_body_part_and_nutrition_queries_match_dishes(client, query, expected_tokens):
    headers, _ = _eval_headers(client, diet="veg", city="all", budget=1000)
    res = client.get(
        "/api/restaurants",
        params={"q": query, "city": "all", "limit": 12},
        headers=headers,
    )
    assert res.status_code == 200
    body = res.json()
    assert body["total_matches"] > 0, f"Expected matches for wellness query {query!r}"
    assert body["match_mode"] == "semantic"
    dish_names = [d["name"].lower() for r in body["restaurants"] for d in r["sample_dishes"]]
    assert any(
        tok in name for tok in expected_tokens for name in dish_names
    ), f"{query!r} returned unexpected dishes: {dish_names[:10]}"


def test_eye_health_respects_diet_and_allergens(client):
    # Veg + tree_nut + dairy allergic user asking for eyes must not get quinoa salad (tree_nut), paneer, custard, fish, or egg
    headers, _ = _eval_headers(client, diet="veg", allergens=["tree_nut", "dairy"], city="all", budget=1000)
    res = client.get("/api/restaurants", params={"q": "WHATS GOOD FOR EYES", "city": "all", "limit": 15}, headers=headers)
    assert res.status_code == 200
    body = res.json()
    assert body["total_matches"] > 0
    for r in body["restaurants"]:
        for d in r["sample_dishes"]:
            low = d["name"].lower()
            assert d["veg_type"] == "veg"
            assert "quinoa" not in low
            assert "paneer" not in low
            assert "custard" not in low
            assert "fish" not in low
            assert "egg" not in low

    # Non-veg user can still get omega-3 Fish Fry when searching for eyes
    nv_headers, _ = _eval_headers(client, diet="nonveg", city="all", budget=1000)
    nv_res = client.get(
        "/api/restaurants",
        params={"q": "WHATS GOOD FOR EYES", "city": "all", "exact_diet_only": "true", "limit": 15},
        headers=nv_headers,
    )
    assert nv_res.status_code == 200
    assert nv_res.json()["total_matches"] > 0
    nv_dishes = [d["name"].lower() for r in nv_res.json()["restaurants"] for d in r["sample_dishes"]]
    assert any("fish fry" in name for name in nv_dishes), nv_dishes[:10]

    # Jain user only receives Jain-friendly veg dishes
    jain_headers, _ = _eval_headers(client, diet="jain", city="all", budget=1000)
    jres = client.get("/api/restaurants", params={"q": "WHATS GOOD FOR EYES", "city": "all", "limit": 15}, headers=jain_headers)
    assert jres.status_code == 200
    assert jres.json()["total_matches"] > 0
    for r in jres.json()["restaurants"]:
        for d in r["sample_dishes"]:
            assert d["veg_type"] == "veg"
            assert d["jain_friendly"] is True


def test_wellness_prompt_and_zero_match_does_not_overwrite_with_unavailable():
    assert _is_health_wellness_query("WHATS GOOD FOR EYES")
    assert _is_health_wellness_query("what's good for skin and hair?")
    assert _is_health_wellness_query("food for bone health")
    assert _is_health_wellness_query("aankhon ke liye kya khau")

    prompt = build_system_prompt(
        {"name": "Asha", "city": "Bengaluru", "address": "MG Road", "diet": "veg", "allergens": ["tree_nut"], "default_budget": 500}
    )
    low_prompt = prompt.lower()
    assert "eyes" in low_prompt
    assert "never reply `not available now" in low_prompt
    assert "quinoa salad" in low_prompt

    async def _collect_events(user_msg: str, reply_text: str):
        call_idx = {"n": 0}

        class _FakeLLM:
            def bind_tools(self, tools):
                return self

            async def ainvoke(self, messages):
                call_idx["n"] += 1
                if call_idx["n"] == 1:
                    return AIMessage(
                        content="",
                        tool_calls=[{"name": "search_restaurants", "args": {"query": user_msg}, "id": "tc_1"}],
                    )
                return AIMessage(content=reply_text)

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
                payload = json.dumps({"ok": True, "total_matches": 0, "restaurants": []})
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
                profile={"name": "Asha", "city": "Bengaluru", "address": "MG Road", "diet": "veg", "allergens": [], "default_budget": 500},
                history=[],
                user_message=user_msg,
            ):
                events.append(ev)
        return events

    # Wellness query with 0 tool matches must preserve helpful dish suggestions (no unavailable card/overwrite)
    helpful_reply = "For eye health, try **Quinoa Salad**, **Sprouts Chaat**, carrots, spinach (palak), and citrus fruits."
    wellness_events = asyncio.run(_collect_events("WHATS GOOD FOR EYES", helpful_reply))
    assert not any(e["event"] == "unavailable" for e in wellness_events)
    done_wellness = next(e["data"] for e in wellness_events if e["event"] == "done")
    assert done_wellness["step"] is None
    assert "Sprouts Chaat" in done_wellness["text"]
    assert "not available now" not in done_wellness["text"].lower()

    # Non-wellness unavailable dish query must still trigger the unavailable flow
    absent_events = asyncio.run(_collect_events("burger", "No burgers found."))
    assert any(e["event"] == "unavailable" for e in absent_events)
    done_absent = next(e["data"] for e in absent_events if e["event"] == "done")
    assert done_absent["step"] == "unavailable"
    assert "not available now" in done_absent["text"].lower()
