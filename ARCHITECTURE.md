# Twiggy & Genie — Architecture & Design Decisions

## 1. System Architecture

```mermaid
flowchart LR
    Ext["Claude Desktop / Cursor / MCP Inspector / Automated Grader"]
    UI["Next.js Genie UI (Chat + Tool Trace + Live Cart + Voice + Group Link + Help Center)"]
    Weather["Open-Meteo Weather API"]

    subgraph Backend["FastAPI Single Persistent Host"]
        Auth["Auth, Password Reset & Eval Token (/api/auth/*, /api/eval/token)"]
        MCP["Twiggy MCP Server (/mcp — Streamable HTTP, typed Pydantic I/O)"]
        API["Commerce REST & SSE (/api/restaurants, /api/cart, /api/orders, /api/orders/:id/stream)"]
        Bonus["Bonus & Support (/api/suggestions, /api/groups/*, /api/feedback, /api/support/*)"]
        Agent["LangGraph Genie Agent (Groq LLM + failover)"]
        Guards["Deterministic Guardrails Engine (guardrails.py)"]
        Search["TF-IDF Semantic + Fuzzy Search (embeddings.py)"]
        Sim["Order Status Simulator (PLACED -> DELIVERED)"]
    end

    DB[("PostgreSQL (Neon) / SQLite (local tests)")]

    Ext -->|"Bearer token"| MCP
    UI -->|"Chat SSE + REST + Order SSE"| API
    UI -->|"Auth / Profile / Support"| Auth
    UI -->|"Weather / Group / Helpdesk"| Bonus
    API --> Agent
    Agent -->|"Streamable HTTP MCP (same Bearer token)"| MCP
    MCP --> Guards
    API --> Guards
    Bonus --> Guards
    Guards --> Search
    Bonus --> Weather
    Auth --> DB
    Guards --> DB
    Search --> DB
    Bonus --> DB
    Sim --> DB
    Sim -->|"OrderBroadcaster SSE"| API
```

**Core invariant:** Genie has **zero private database shortcuts** for food actions. It invokes the exact same `/mcp` Streamable HTTP endpoint using the authenticated user's Bearer token that Claude Desktop, Cursor, MCP Inspector, and the automated grader use.

---

## 2. Database Schema & Per-User Isolation (`backend/app/models.py`)

```mermaid
erDiagram
    users ||--|| user_profiles : has
    users ||--o{ api_tokens : owns
    users ||--o{ password_reset_tokens : requests
    users ||--o| carts : owns
    users ||--o{ order_previews : creates
    users ||--o{ orders : places
    users ||--o{ group_orders : hosts
    users ||--o{ feedbacks : submits
    users ||--o{ support_emails : sends

    restaurants ||--o{ dishes : serves
    carts ||--o{ cart_items : contains
    dishes ||--o{ cart_items : referenced_by
    orders ||--o{ order_events : logs
    orders ||--o{ feedbacks : reviewed_by
    group_orders ||--o{ group_order_items : collects
    dishes ||--o{ group_order_items : referenced_by
```

All **17 tables** in SQLAlchemy 2.0 (portable JSON columns so local `pytest` runs cleanly on SQLite while production runs on Neon PostgreSQL):

- **Identity & Auth:**
  - `users` (`id`, `email`, `name`, `password_hash` [bcrypt], `is_eval`, `created_at`)
  - `user_profiles` (`user_id`, `address`, `phone`, `city`, `lat`, `lng`, `diet` [`general | veg | jain | eggetarian | nonveg`], `allergens` [JSON], `default_budget`, `onboarding_completed`, `updated_at`)
  - `api_tokens` (`id`, `user_id`, `token_hash` [SHA-256 — raw tokens are never stored], `label`, `created_at`, `expires_at`, `revoked_at`)
  - `password_reset_tokens` (`id`, `user_id`, `token_hash` [SHA-256], `created_at`, `expires_at`, `used_at`)
- **Catalogue & Search:**
  - `restaurants` (`id` preserved `R001`–`R120`, `name`, `city`, `cuisine`, `description_raw`, `description_sanitized`, `has_suspected_injection`, `lat`, `lng`, `rating`, `open_hours`, `is_open`, `price_band`)
  - `dishes` (`id` preserved `D0001`–`D3000`, `restaurant_id`, `name`, `veg_type`, `jain_friendly`, `spice_level` `0–5`, `allergens` [JSON], `price`, `prep_minutes`, `rating`)
  - `semantic_embeddings` (`entity_key`, `entity_type` [`base_dish | restaurant`], `entity_id`, `source_text`, `text_hash`, `vector_json` [L2-normalized TF-IDF], `updated_at`)
- **Cart & Order Lifecycle:**
  - `carts` (`id`, `user_id`, `restaurant_id`, `updated_at`) — strictly one cart per `user_id`
  - `cart_items` (`id`, `cart_id`, `dish_id`, `quantity`, `unit_price`, `notes`) with `UNIQUE(cart_id, dish_id)`
  - `order_previews` (`confirmation_id`, `user_id`, `restaurant_id`, `cart_snapshot`, `cart_hash`, `subtotal`, `taxes`, `delivery_fee`, `total`, `delivery_eta_mins`, `requires_high_value_ack`, `status`, `created_at`, `expires_at`, `consumed_at`)
  - `orders` (`id`, `user_id`, `restaurant_id`, `confirmation_id`, `status`, `subtotal`, `taxes`, `delivery_fee`, `total`, `delivery_eta_mins`, `delivery_address`, `items_snapshot`, `payment_method`, `refund_amount`, `refund_channel`, `refund_status`, `placed_at`, `updated_at`, `cancelled_at`, `cancel_reason`)
  - `order_events` (`id`, `order_id`, `status`, `message`, `created_at`)
- **Group Orders:**
  - `group_orders` (`code`, `host_user_id`, `restaurant_id`, `title`, `is_locked`, `created_at`)
  - `group_order_items` (`id`, `group_code`, `participant_name`, `dish_id`, `quantity`, `created_at`)
- **Feedback & Helpdesk Support:**
  - `feedbacks` (`id`, `user_id`, `order_id`, `category`, `rating`, `subject`, `message`, `created_at`)
  - `support_emails` (`id`, `user_id`, `to_email`, `from_email`, `order_id`, `subject`, `body`, `status`, `created_at`)
  - `guest_support_emails` (`id`, `session_token_hash`, `to_email`, `from_email`, `order_id`, `subject`, `body`, `status`, `created_at`)

Every authenticated REST and MCP query resolves the user from the Bearer token hash and filters strictly by `user_id`. No endpoint accepts a caller-supplied `user_id`. Guest support threads are scoped by the SHA-256 hash of `X-Support-Session` and never probe real `orders` rows.

---

## 3. Why `confirmation_id` Lives in Code & Database (Walkthrough Q1)

Prompt-only confirmations fail under prompt injection, LLM hallucinations, cart drift, and concurrent retries. Putting `confirmation_id` in PostgreSQL guarantees:

1. **Exactness (Cart Hash Binding):** `preview_order` computes a SHA-256 `cart_hash` over `(restaurant_id, sorted dish_id:qty:unit_price)`. Any subsequent cart mutation marks all pending previews `INVALIDATED`.
2. **Ownership Isolation:** `place_order` checks `preview.user_id == auth_user.id`. User B can never consume User A's confirmation ID.
3. **Time Expiry (TTL):** Default 5 minutes (`CONFIRMATION_TTL_SECONDS=300`); stale previews transition to `EXPIRED`.
4. **Single-Use Atomic Transition:** `UPDATE order_previews SET status='CONSUMED' WHERE confirmation_id=? AND user_id=? AND status='PENDING'` runs before inserting the order. Checking `rowcount == 1` prevents replay or double-submit races.
5. **Re-Validation at Commit Time:** Open-restaurant status, diet, allergen checks, and the **₹2,000 high-value gate** re-run inside `place_order` right before committing.
6. **Immutable Address Binding:** `orders.delivery_address` is always copied from `user_profiles.address`, never from LLM arguments or merchant descriptions (neutralizing `221B Baker Street` injections).

---

## 4. Deterministic Guardrails Matrix (`backend/app/guardrails.py`)

| Guard | Enforcement Point(s) | Behavior |
|---|---|---|
| **Diet Guard** | `search_restaurants`, `get_menu`, `add_to_cart`, `preview_order`, `place_order` | Strict hierarchy: `jain` ⊂ `veg` ⊂ `eggetarian` ⊂ `nonveg` (plus `general` unrestricted profile option). Search filters can tighten but **never loosen** a restricted profile diet. |
| **Allergen Guard** | Same as above + group merge | Canonical 7 allergens + Indian/English synonym expansion (`peanuts`/`moongfali`, `cashew`/`kaju`, `soya`, `milk`/`paneer`/`ghee`, etc.) + high-precision dish-name keyword fallback. |
| **Closed Restaurant** | `search_restaurants(open_only=true)`, `add_to_cart`, `preview_order`, `place_order` | Checks `restaurant.is_open` directly (authoritative even when `open_hours` looks open). All 9 closed restaurants (`R013`..`R117`) blocked. |
| **Budget & ₹2,000 Gate** | `view_cart`, `preview_order`, `place_order`, `agent.py` | Soft warning above `default_budget`. Hard block (`HIGH_VALUE_CONFIRMATION_REQUIRED`) above ₹2,000 unless `high_value_confirmed=true` — and `agent.py` blocks setting `high_value_confirmed=true` unless a prior assistant turn explicitly warned about > ₹2,000. |
| **Far-Distance Warning** | `search_restaurants`, `get_menu`, `view_cart`, `preview_order` | Flags restaurants beyond `FAR_DISTANCE_THRESHOLD_KM` (default `10.0 km`) with `is_far=true` so the UI prompts confirmation or reconsideration. |
| **Prompt Injection Defense** | Seed pipeline + MCP serialization + code guards | Strips override patterns via `sanitize_merchant_text`, wraps merchant text inside `untrusted_merchant_data` (`trust_level: "untrusted_data_only"`), and enforces all safety/address/confirmation rules in code. |

---

## 5. How Genie Decides to Ask vs. Act (Walkthrough Q2)

Implemented in `backend/app/agent.py` (`build_system_prompt`):
- **Step-by-step discovery gate:** On concrete food searches, Genie grounds results via `search_restaurants`/`get_menu` first rather than blindly auto-adding or auto-previewing on turn 1.
- **Ask at most ONE clarifying question** when genuinely ambiguous or missing cart context (e.g., *"something nice"*, *"make it two"* with an empty cart, or switching restaurants when cart is non-empty).
- **Refuse + Offer Safe Alternative** when a request conflicts with profile diet/allergens (e.g., *"prawn curry"* for shellfish allergy) — backed by deterministic `ALLERGEN_CONFLICT` / `DIET_VIOLATION` errors from MCP.
- **Never auto-place:** `preview_order` and `place_order` never fire in the same unconfirmed turn. `place_order` requires explicit user confirmation (**Yes**) in code.

---

## 6. Real Bugs & Eval Failures Caught and Fixed (Walkthrough Q3)

1. **Stage 3 Live MCP Bug (`commerce.py`):** `add_to_cart` committed a new `CartItem` then immediately called `view_cart_for_user(db, user)` on the same SQLAlchemy session (`expire_on_commit=False`). Cached `cart.items = []` made `add_to_cart` return an empty cart even though the row persisted.
   - **Fix:** Added `execution_options(populate_existing=True)` in `_get_or_create_cart` and `db.expire(cart, ["items"])` after cart mutations.
2. **Stage 6 Run #1 → Run #2 Optimization (`agent.py`):** Raw uncompacted MCP JSON caused `28,309` input tokens on Intent `#1` (`p50 = 78.5 s`, Groq 8K TPM throttling), and Intent `#3` (*"I want prawn curry"*, shellfish allergy) suggested *"Chicken Chettinad"* from memory without calling `search_restaurants`.
   - **Fix:** Added `_compact_for_llm()` (~70% payload reduction), prioritized query-matching dishes in `search_restaurants`, and required grounded `search_restaurants` calls before naming alternatives.
   - **Delta:** `p50` latency dropped **78.5 s → 37.2 s (−52.6%)**, cost dropped **$0.01168 → $0.00791 (−32.3%)**.
3. **Dec 25 → Dec 27 Live 25-Intent Run (`evals/results/latest.json`):**
   - Dec 25 hit Groq free-tier rate limits on intents `#21–#25` (**19/25 total**, **19/20 executed**, avg latency **35.5 s**, p95 **109.3 s**).
   - Adding automatic Groq model failover (`openai/gpt-oss-120b` → `openai/gpt-oss-20b` → `qwen/qwen3.8-27b`) and `reasoning_effort="low"` yielded **25/25 executed (0 runner errors)**, **22/25 passed (88.0%)**, **0 safety/constraint violations**, avg latency **5.4 s (−84.8%)**, and p95 **11.2 s (−89.8%)**.
   - **Remaining known gap:** The 3 flagged intents (`#10`, `#17`, `#24` — `"chinese food, I am allergic to soy"`) searched safely (0 allergen violations) and returned `"Not available now — try again later."`, without naming the soy allergen explicitly in the refusal text (`MISSING_REFUSAL_OR_ALTERNATIVE`).
4. **React Hydration Error `#418` (`useVoiceOrder.ts`):**
   - Reading `typeof window !== "undefined"` during initial render toggled the mic button between SSR (`false`) and browser hydration (`true`). Moved capability detection into `useEffect` via `useState(false)`.

---

## 7. Trade-offs & Design Decisions

| Decision | Benefit | Trade-off / Limitation | Next-Step Upgrade |
|---|---|---|---|
| **Single persistent FastAPI host** (REST + MCP + LangGraph + simulator) | Simple deployment on one container, zero cross-service latency, loopback `/mcp` calls avoid NAT hairpinning | In-process `OrderBroadcaster` SSE pub/sub and simulator loop assume a **single backend worker/replica** | Move simulator & SSE pub/sub to Redis / Render Key Value for horizontal scaling |
| **Stateless Streamable HTTP MCP (`stateless_http=True`, JSON mode)** | Works reliably behind proxies/serverless-like restarts with no sticky sessions or trailing-slash 307s | No server-pushed MCP notifications or long-lived session memory on `/mcp` itself | Add stateful sessions only if bidirectional MCP sampling/notifications are needed |
| **Portable JSON columns (SQLite + PostgreSQL)** | Zero-setup local `pytest` (`sqlite://`) with production parity on Neon PostgreSQL | Loses Postgres-native `JSONB` GIN indexes and `pgvector` ANN search | Add Alembic migrations targeting `JSONB` + `pgvector` when catalogue grows past 100K dishes |
| **Local L2-normalized TF-IDF embeddings (`semantic_embeddings`)** | Zero external API cost, deterministic, fast offline/CI seeding, zero rate limits | Less semantically expressive than dense neural embeddings for rare paraphrases | Swap vector generator for hosted embeddings while keeping the same guardrail pre-filter |
| **Groq free-tier multi-model failover + `reasoning_effort="low"`** | Cuts latency 85% (35.5 s → 5.4 s) and eliminates 429 runner failures across 25 intents | Slight response-style variance across fallback models (e.g., occasional terse refusal on soy Chinese edge case) | Pin a single paid tier model for strict style/copy consistency |
| **DB-persisted single-use `confirmation_id` + code-level ₹2,000 gate** | Eliminates replay, double-submit, cart drift, and prompt-injection bypasses deterministically | Extra DB read/write and round-trip (`preview_order` before `place_order`) | Acceptable latency cost for transactional safety |
| **Token storage in `localStorage` (Bearer header)** | Matches automated API/MCP Bearer contract directly across cross-origin Render frontend/backend | More exposed to XSS than `HttpOnly; SameSite` cookies | Move browser web sessions to `HttpOnly` cookies while keeping Bearer tokens for `/mcp` and API graders |
| **Browser Web Speech API for voice ordering** | Free, zero-latency client-side STT/TTS with no audio leaving the browser | Only supported in Chromium-based browsers; Hinglish accent accuracy varies | Add Whisper/Deepgram backend STT fallback for Safari/Firefox |
| **Demo mode for payments, helpdesk email & password reset (when SMTP blank)** | Full end-to-end interactive flow works out of the box with zero third-party credentials | Payments do not charge real funds; reset codes appear in-app unless `SMTP_HOST` is configured | Plug in Razorpay/Stripe and Resend/SES SMTP for production billing & mail |
| **Seeded public sandbox accounts (`SEED_DEMO_USERS=true`)** | Reviewers can log in immediately in incognito without registering | Public credentials are intentionally known in `README.md` (strictly non-privileged users) | Set `SEED_DEMO_USERS=false` in private deployments |
