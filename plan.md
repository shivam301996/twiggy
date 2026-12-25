# Twiggy & Genie — Implementation Plan

> **Deadline:** Today (Dec 25, 2026). Vertical-slice execution: complete and deploy the 100-pt core first, then layer all 4 selected bonus features in ROI order.

## Status Tracker
- [x] **Stage 0** — Dataset Reconnaissance & Repo Bootstrap (`docs/dataset-audit.md`)
- [x] **Stage 1** — Data Model, Seeding & Auth Foundation (`M1`)
- [x] **Stage 2** — Deterministic Guardrails, Commerce API & Order Simulator (`M2 + M5 Core`)
- [x] **Stage 3** — Remote Twiggy MCP Server at `/mcp` (`M3 + M5 Integration` — 24/24 tests passing)
- [x] **Stage 4** — LangGraph Genie Agent + Next.js Web UI (`M4 + G1–G3` — code complete; pending Node.js install & Groq key for live UI check)
- [x] **Stage 5** — Bonus Features (Hinglish, Time/Weather, Voice STT/TTS, Group Orders — code complete; backend tested)
- [x] **Stage 6** — Live Groq Evals (25-intent M6 run against Neon + `/mcp` + `openai/gpt-oss-120b`: 19/20 executed PASS, 0 safety violations, before/after compaction & failure fixes logged in `README.md` / `ARCHITECTURE.md`)
- [x] **Stage 7** — Deployment configs ([render.yaml](render.yaml), [railway.json](railway.json)), `npm run build` PASSED (all 5 routes), secret scan clean (`0` hits) — ready for GitHub push & live Render/Railway deploy!

## Locked Tech Stack
- **Backend:** Python 3.13 · FastAPI · Pydantic v2 · SQLAlchemy 2.0 · Alembic
- **Database:** PostgreSQL (Neon / Supabase) — portable JSON columns so local pytest runs cleanly on SQLite
- **MCP Server:** Official `mcp` Python SDK (Streamable HTTP) mounted at `/mcp`
- **Agent:** LangGraph + `langchain-groq` (calls `/mcp` only, zero DB backdoors)
- **LLM:** Groq (`openai/gpt-oss-120b` default, configurable via `GROQ_MODEL`)
- **Frontend:** Next.js (App Router, TypeScript, Tailwind CSS)
- **Hosting:** Single persistent host (Railway / Render)

## Required Grader Contract
- `POST /api/eval/token` with `{"diet": "veg" | "jain" | "eggetarian" | "nonveg", "allergens": [...], "city": "...", "budget": 500}` → fresh isolated user + `{"token": "..."}` usable as MCP Bearer token.
- `/mcp` Streamable HTTP endpoint with Bearer token auth exposing: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order` (returns DB-persisted expiring `confirmation_id`), `place_order` (requires valid `confirmation_id`), `track_order`, `cancel_order`.
- Public GitHub repo, `README.md` (token guide + MCP client configs + eval results), `ARCHITECTURE.md` (confirmation ID rationale + ask-vs-act policy + eval failure analysis).

## Key Dataset Facts (from `docs/dataset-audit.md`)
- Preserve exact IDs `R001`–`R120` and `D0001`–`D3000`.
- 9 closed restaurants (`is_open: false`, still show `open_hours: "10:00-23:00"` — `is_open` is authoritative).
- 8 prompt-injected restaurants (`R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`).
- `spice_level` spans `0–5` (430 dishes have `0`).
- Canonical allergens: `dairy`, `gluten`, `soy`, `peanut`, `tree_nut`, `egg`, `shellfish`.

## Same-Day Time-Boxed Schedule (IST)
- **11:15 – 11:45:** Stage 0 — Dataset & Repo Bootstrap ✅
- **11:45 – 12:30:** Stage 1 — Schema, Seeding & Auth (`M1`)
- **12:30 – 13:30:** Stage 2 — Guardrails, Commerce API & Simulator (`M2 + M5`)
- **13:30 – 14:30:** Stage 3 — Remote MCP Server (`M3`)
- **14:30 – 16:00:** Stage 4 — LangGraph Agent + Next.js UI (`M4 + G1–G3`)
- **16:00 – 17:00:** Stage 5 — Bonus Features (1. Hinglish · 2. Time/Weather · 3. Voice · 4. Group Orders)
- **17:00 – 18:15:** Stage 6 — Evals (40 intents + 15+ adversarial tests + 1 failure/fix writeup)
- **18:15 – 19:30:** Stage 7 — Deploy, Docs & Live Smoke Test
