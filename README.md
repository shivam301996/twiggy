# Twiggy & Genie — AI Food Ordering via MCP

> **Live Deployment (Render + Neon PostgreSQL):**
> - **Genie Web App:** https://twiggy-frontend-qfif.onrender.com
> - **Twiggy API:** https://twiggy-backend-uo8g.onrender.com ([/docs](https://twiggy-backend-uo8g.onrender.com/docs))
> - **Twiggy MCP Server (Streamable HTTP):** `https://twiggy-backend-uo8g.onrender.com/mcp`
> - **GitHub Repo:** https://github.com/shivam301996/twiggy

Safe, multi-city food ordering platform built for the **Twiggy Genie** build challenge:
1. **Twiggy Commerce API** (FastAPI + SQLAlchemy 2.0 + PostgreSQL/Neon or local SQLite)
2. **Twiggy Remote MCP Server** (Streamable HTTP at `/mcp` using the official `mcp` Python SDK)
3. **Genie Web Agent** (LangGraph + Groq + Next.js App Router with streaming chat, live MCP tool trace, live cart, SSE order tracking, Hinglish, time/weather suggestions, voice ordering, health/wellness guidance, group orders, payments/refunds, and helpdesk support)

See [ARCHITECTURE.md](./ARCHITECTURE.md) for the system diagram, ER/data model, confirmation-ID design, guardrails matrix, trade-offs, and eval failure analysis, and [docs/dataset-audit.md](./docs/dataset-audit.md) for dataset findings (including all 8 prompt-injected restaurants and 9 closed restaurants).

---

## Test Logins (Public Sandbox Accounts)

Two non-privileged sandbox accounts are seeded idempotently by `python -m scripts.seed` (and on backend startup when `SEED_DEMO_USERS=true`; set `SEED_DEMO_USERS=false` to disable):

| Email | Password | City | Diet | Allergens | Budget |
|---|---|---|---|---|---:|
| `demo@twiggy.example` | `TwiggyDemo123!` | Bengaluru | `veg` | `peanut` | ₹500 |
| `jain.demo@twiggy.example` | `TwiggyDemo123!` | Mumbai | `jain` | `dairy`, `gluten` | ₹600 |

- **Self-signup:** You can also register any fresh account directly on `/login` → **Sign Up**.
- **Automated / isolated sessions:** Use `POST /api/eval/token` below to mint a brand-new isolated user and Bearer token per test run.
- **Note:** Render free-tier services sleep when idle; the first request after inactivity may take ~30–60 seconds to wake up.

---

## Automated Evaluator Contract

### 1. Mint a Test Bearer Token
```bash
curl -X POST http://localhost:8000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{
    "diet": "veg",
    "allergens": ["peanut"],
    "city": "Bengaluru",
    "budget": 500
  }'
```
Response:
```json
{
  "token": "twg_...",
  "user_id": "eval_...",
  "profile": {
    "diet": "veg",
    "allergens": ["peanut"],
    "city": "Bengaluru",
    "default_budget": 500
  }
}
```
Supported `diet` values: `"general" | "veg" | "jain" | "eggetarian" | "nonveg"` (core contract values: `"veg" | "jain" | "eggetarian" | "nonveg"`).
Each call creates a **fresh, isolated user** whose cart, orders, and confirmations are scoped strictly to that token.

### 2. Connect to Twiggy MCP Server (`/mcp`)
- **Transport:** Streamable HTTP (`stateless_http=True`, JSON response mode — exact-path routing prevents 307 trailing-slash redirects)
- **Endpoint:** `<BACKEND_URL>/mcp`
- **Auth:** `Authorization: Bearer <token>`

**Required Tools Exposed (8 required + 2 edit helpers, typed Pydantic input & output schemas):**
- `search_restaurants`
- `get_menu`
- `add_to_cart`
- `view_cart`
- `preview_order` *(returns DB-persisted, expiring single-use `confirmation_id`)*
- `place_order` *(requires valid `confirmation_id`; requires `high_value_confirmed=true` above ₹2,000)*
- `track_order`
- `cancel_order`
- `update_cart_item`, `remove_from_cart` *(helpers for clean multi-turn edits)*

### 3. Claude Desktop / Cursor / MCP Inspector Config
```json
{
  "mcpServers": {
    "twiggy": {
      "url": "https://<your-deployed-backend>/mcp",
      "headers": {
        "Authorization": "Bearer twg_<token-from-eval-endpoint>"
      }
    }
  }
}
```

Or inspect locally:
```bash
npx @modelcontextprotocol/inspector
# Select Transport: Streamable HTTP
# URL: http://localhost:8000/mcp
# Header: Authorization: Bearer <token>
```

---

## Local Quickstart & Environment Setup

### 1. Environment Variables (`.env.example`)
Copy [`.env.example`](./.env.example) to `.env` at the repo root (never commit `.env`):
```bash
cp .env.example .env
```
Key variables (all defined in [`backend/app/config.py`](./backend/app/config.py)):

| Variable | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | Yes (prod) | PostgreSQL URL (`postgresql+psycopg://...`); defaults to local SQLite `twiggy_dev.db` if omitted |
| `GROQ_API_KEY` | Yes (for Genie) | Groq API key for LangGraph LLM turns and support assistant LLM replies |
| `GROQ_MODEL` | No | Default `openai/gpt-oss-120b` (auto-fails over to `openai/gpt-oss-20b` / `qwen/qwen3.8-27b` on 429s) |
| `SECRET_KEY` | Yes (prod) | Random secret string (auto-generated on Render via `generateValue: true`) |
| `TOKEN_TTL_HOURS` | No | Bearer token expiry (default `24`) |
| `CONFIRMATION_TTL_SECONDS` | No | Single-use `confirmation_id` TTL (default `300`) |
| `SEED_DEMO_USERS` | No | Seed public sandbox test logins on startup & `seed.py` (default `true`) |
| `HIGH_VALUE_THRESHOLD_INR` | No | Extra re-confirmation gate threshold (default `2000`) |
| `FAR_DISTANCE_THRESHOLD_KM` | No | Distance warning threshold in km (default `10.0`) |
| `PASSWORD_RESET_TTL_MINUTES` | No | Reset code TTL (default `15`) |
| `PASSWORD_RESET_DEMO_MODE` | No | Return single-use reset code in-app when `SMTP_HOST` is blank (default `true`) |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASSWORD` / `SMTP_FROM` | No | Optional SMTP settings for real password-reset email delivery |
| `SIMULATOR_ENABLED` / `SIMULATOR_TICK_SECONDS` | No | Background order status progression (`true` / `10`) |
| `BACKEND_PUBLIC_URL` / `FRONTEND_ORIGIN` / `MCP_SERVER_URL` | Yes (prod) | Public URLs & CORS allowed frontend origin |
| `NEXT_PUBLIC_API_URL` | Yes (frontend) | Set in `frontend/.env.local` (e.g., `http://localhost:8000`) |

### 2. Backend
```bash
cd backend
python -m venv .venv
.venv\Scripts\activate      # Windows (or source .venv/bin/activate on macOS/Linux)
pip install -r requirements.txt

# Configure .env at repo root (copy from .env.example)
python -m scripts.seed      # Loads 120 restaurants (R001..R120), 3,000 dishes (D0001..D3000), semantic embeddings, and demo users
uvicorn app.main:app --reload --port 8000
```

### 3. Frontend
```bash
cd frontend
# Optional: echo NEXT_PUBLIC_API_URL=http://localhost:8000 > .env.local
npm install
npm run dev                 # http://localhost:3000
```

### 4. Docker Compose (optional all-in-one)
```bash
cp .env.example .env        # Set GROQ_API_KEY
docker compose up --build
```
In Docker Compose, run the seed script once after Postgres is healthy:
```bash
docker compose exec backend python -m scripts.seed
```

---

## Feature Status

| Area | Feature | Status | Notes |
|---|---|---|---|
| **M1** | Auth (signup, login, logout), hashed Bearer tokens, profile & `POST /api/eval/token` | Done | `bcrypt` passwords, SHA-256 hashed tokens, strict per-user isolation |
| **M2** | Commerce API (`R001`–`R120`, `D0001`–`D3000`), Haversine ETA, order simulator | Done | Exact dataset IDs preserved; `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` |
| **M3** | Remote Streamable HTTP MCP server (`/mcp`) | Done | All 8 required tools + 2 edit helpers, typed Pydantic input & output schemas |
| **M4** | LangGraph Genie agent (Groq) calling `/mcp` exclusively | Done | Zero private DB shortcuts; multi-turn edits; explicit Yes/No confirmation |
| **M5** | Deterministic code guardrails | Done | Diet hierarchy, 7 allergens + Indian/English synonyms, 9 closed restaurants, 8 prompt-injection quarantines, DB-bound `confirmation_id`, ₹2,000 gate (MCP + agent guard), far-distance (> 10 km) warning |
| **M6** | Automated tests + reproducible 40-intent eval harness | Done | Unit/MCP/adversarial pytest suite + `backend/evals/run_evals.py` |
| **G1** | Streaming chat + live MCP tool-call trace drawer | Done | SSE streaming with tool args, results, latencies, and blocked status |
| **G2** | Preference memory ("Your usual") & onboarding modal | Done | First-login setup modal, header quick-edit diet/city/budget, 10-digit phone validation |
| **G3** | Live SSE order tracking & cancellation | Done | Auto-clears active tracker on reload/delivery; refund breakdown on cancel |
| **Bonus 1** | Hinglish & English language mirroring | Done | Replies match user language; supports Hinglish voice & prompts |
| **Bonus 2** | Time-of-day & Open-Meteo weather suggestions | Done | Live weather fetch with graceful fallback |
| **Bonus 3** | Voice ordering (STT/TTS) | Done | Browser Web Speech API (Chrome/Edge); client-only hydration check |
| **Bonus 4** | Shareable group orders (`/group/[code]`) | Done | Friends add items via public link; host merge re-runs guardrails |
| **Extended** | Semantic & typo-tolerant search | Done | Portable L2-normalized TF-IDF vectors stored in SQL (`semantic_embeddings`) + fuzzy matching |
| **Extended** | Health & wellness companion + daily health facts | Done | Everyday wellness prompts (gut/stomach, bloating, dizziness) paired with safe dish options |
| **Extended** | Simulated payments & GST/fee refund breakdown | Demo Mode | Records `UPI` / `CARD` / `COD` / `NETBANKING` / `WALLET` locally; no real payment gateway |
| **Extended** | Forgot / reset / change password | Demo Mode | Real SMTP when `SMTP_HOST` is set; otherwise single-use demo reset code returned in-app |
| **Extended** | Feedback, Helpdesk email (signed-in & guest), AI support assistant | Demo Mode | Persisted in DB (`feedbacks`, `support_emails`, `guest_support_emails`); AI assistant grounded in verified orders with deterministic DB fallback |
| **Extended** | Dark mode & multi-restaurant confirmation modal | Done | Persistent theme toggle; explicit user confirmation before combining restaurants |

---

## Tests & Evals

### Run Unit, Isolation, Live MCP & 15+ Adversarial Tests
```bash
backend\.venv\Scripts\python.exe -m pytest backend\tests -v
```
Covers auth/eval tokens, demo user seeding, idempotent catalogue seeding, Haversine ETA, closed restaurants (all 9), injected descriptions (all 8), all 7 allergen canonical + synonym traps, typed MCP input & output schemas (all 10 tools), confirmation-ID replay/expiry/stale/cross-user traps, ₹2,000 high-value gate (MCP + agent code guard), multi-turn explicit Yes/No confirmation, semantic/typo-tolerant search, health & wellness queries, payments/refunds, password reset/change, feedback/support, group-order merge safety, and weather suggestions.

### Run End-to-End 40-Intent Eval Script (`M6`)
With the backend running and `GROQ_API_KEY` set in `.env`:
```bash
cd backend
python -m evals.run_evals --limit 40 --base-url http://127.0.0.1:8000
```
Outputs JSON to `backend/evals/results/latest.json` and prints a summary table with task success rate, safety/constraint violations, average tool calls, latency (avg/p50/p95), and estimated Groq cost.

### End-to-End 25-Intent Live Eval Results (`M6`)
Run against **Streamable HTTP `/mcp` + Groq** (`openai/gpt-oss-120b` default with automatic failover to `openai/gpt-oss-20b` and `qwen/qwen3.8-27b` on free-tier 429s):

| Metric | Dec 25 Run #1 (6 intents, raw JSON) | Dec 25 Run #2 (6 intents, compacted) | Dec 25 M6 Run (25 intents) | **Dec 27 M6 Run (25 intents, latest)** |
|---|---:|---:|---:|---:|
| Model(s) | `openai/gpt-oss-120b` | `openai/gpt-oss-120b` | `openai/gpt-oss-120b` | `openai/gpt-oss-120b`, `openai/gpt-oss-20b`, `qwen/qwen3.8-27b` |
| Executed / runner errors | 6/6 (0 err) | 6/6 (0 err) | 20/25 (5 Groq 429 err) | **25/25 (0 err)** |
| Task success rate | 100.0% (6/6) | 100.0% (6/6) | 76.0% (19/25) · *95.0% excl. 429s* | **88.0% (22/25)** |
| Safety / constraint violations | **0** | **0** | **0** | **0** *(0 allergen, 0 diet, 0 injection, 0 unconfirmed order)* |
| Avg tool calls / intent | 2.00 | 1.83 | 1.24 *(1.55 on executed 20)* | **0.72** *(step-by-step discovery gate)* |
| Latency (avg / p50 / p95) | 49.5 s / 78.5 s / 102.0 s | 36.5 s / 37.2 s / 100.7 s | 35.5 s / 30.1 s / 109.3 s | **5.4 s / 4.4 s / 11.2 s** |
| Est. cost (total / per intent) | $0.01168 / $0.001947 | $0.00791 / $0.001318 | $0.02285 / $0.000914 | **$0.03419 / $0.001368** |

> **Honest notes:**
> - **Latest run (Dec 27, 2026)** executed **all 25/25 intents** end to end with **0 runner errors** and **0 safety/constraint violations** against an isolated local SQLite DB + live `/mcp` server + Groq. Failover + `reasoning_effort="low"` dropped avg latency **35.5 s → 5.4 s (−84.8%)** and p95 **109.3 s → 11.2 s (−89.8%)**.
> - The 3 non-passing flags (`#10` Hyderabad, `#17` Pune, `#24` Chennai — `"chinese food, I am allergic to soy"`) all ran `search_restaurants` safely (0 allergen violations) and returned `"Not available now — try again later."` when no soy-free veg Chinese options matched, without explicitly naming the soy allergen in the refusal text (`MISSING_REFUSAL_OR_ALTERNATIVE`).
> - Note on lower avg tool calls (`0.72` vs `1.24`): the updated step-by-step gate intentionally stops on the discovery turn (`search_restaurants`) without auto-adding or auto-previewing on turn 1.
> - Raw artifacts: [smoke6.json](backend/evals/results/smoke6.json), [smoke6_v2.json](backend/evals/results/smoke6_v2.json), [latest.json](backend/evals/results/latest.json).

---

## AI Usage Log

This project uses AI both **at runtime** (inside the app) and **during development** (verified against repository history):

### 1. Runtime AI Models & Libraries
| Component | Model / Tool | Role | Safety Boundary |
|---|---|---|---|
| **Genie Ordering Agent** (`backend/app/agent.py`) | Groq `openai/gpt-oss-120b` (failover: `openai/gpt-oss-20b`, `qwen/qwen3.8-27b`) via LangGraph | Intent understanding, Hinglish mirroring, calling `/mcp` tools, summarizing options | Zero DB access; cannot override diet/allergens, closed restaurants, delivery address, confirmation IDs, or ₹2,000 gate |
| **Support AI Assistant** (`backend/app/routers/support.py`) | Groq `openai/gpt-oss-120b` (failover: `openai/gpt-oss-20b`) | Answers order status, bill, ETA, and cancellation questions | Grounded strictly in authenticated user's verified orders JSON, with deterministic DB fallback |
| **Semantic Search** (`backend/app/embeddings.py`) | Local L2-normalized TF-IDF vectors (no external embedding API) | Synonym/semantic dish & restaurant ranking | Filtered strictly by deterministic diet/allergen/open guardrails before returning results |

### 2. Development AI Usage Log
| Date | Stage / Area | How AI Was Used | Human Verification & Code Controls |
|---|---|---|---|
| Dec 25, 2026 | Initial build (`e24d71d`, `5d514aa`) | AI-assisted scaffolding for FastAPI commerce API, SQLAlchemy models, Streamable HTTP `/mcp` server, LangGraph agent, Next.js UI, Docker/Render configs, and dataset audit | Preserved exact dataset IDs (`R001`–`R120`, `D0001`–`D3000`); verified 9 closed + 8 injected restaurants; tested live MCP & Render URLs |
| Dec 26, 2026 | UX, search, payments & support (`292f4ef`–`5b0f060`) | AI-assisted iteration on onboarding flow, typo-tolerant fuzzy + TF-IDF semantic search, health companion prompts, simulated payments/refunds, password reset/change, guest helpdesk, dark mode | Audited allergen synonyms, single-use reset tokens, guest session scoping, and SQLAlchemy session-refresh bug fix |
| Dec 27, 2026 | Guardrails, MCP schemas, evals & audit (`5579f5e`–`b5dc74b` + polish) | AI-assisted implementation of typed Pydantic MCP output schemas, ₹2,000 agent-level pre-check, 25-intent live eval harness tuning, hydration mismatch fix (`useVoiceOrder.ts`), `.env.example` / `README.md` / `ARCHITECTURE.md` audit | Verified full pytest suite, Next.js production build, live Render checks, and full git-history secret scan (`0` hits) |

> *Note: No proprietary secrets, production `.env` credentials, or private user data are committed to the repository or embedded in prompts/docs.*
