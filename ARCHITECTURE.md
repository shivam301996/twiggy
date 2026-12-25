# Twiggy & Genie — Architecture & Design Decisions

## 1. System Architecture

```mermaid
flowchart LR
    Ext["Claude Desktop / Cursor / MCP Inspector / Automated Grader"]
    UI["Next.js Genie UI (Chat + Tool Trace + Live Cart + Voice + Group Link)"]

    subgraph Backend["FastAPI Single Persistent Host"]
        Auth["Auth & Eval Token (/api/auth/*, /api/eval/token)"]
        MCP["Twiggy MCP Server (/mcp — Streamable HTTP, mcp 2.4.1)"]
        API["Commerce REST & SSE (/api/restaurants, /api/cart, /api/orders, /api/orders/:id/stream)"]
        Agent["LangGraph Genie Agent (Groq LLM)"]
        Guards["Deterministic Guardrails Engine (guardrails.py)"]
        Sim["Order Status Simulator (PLACED -> DELIVERED)"]
    end

    DB[("PostgreSQL (Neon / Supabase)")]

    Ext -->|"Bearer token"| MCP
    UI -->|"Chat SSE + REST + Order SSE"| API
    API --> Agent
    Agent -->|"Streamable HTTP MCP (same Bearer token)"| MCP
    MCP --> Guards
    API --> Guards
    Auth --> DB
    Guards --> DB
    Sim --> DB
    Sim -->|"OrderBroadcaster SSE"| API
```

**Core invariant:** Genie has **zero private database shortcuts** for food actions. It invokes the exact same `/mcp` Streamable HTTP endpoint using the authenticated user's Bearer token that Claude Desktop, Cursor, MCP Inspector, and the automated grader use.

---

## 2. Database Schema & Per-User Isolation

- `users` (`id`, `email`, `name`, `password_hash` [bcrypt], `is_eval`)
- `user_profiles` (`user_id`, `address`, `city`, `lat`, `lng`, `diet`, `allergens` [JSON], `default_budget`)
- `api_tokens` (`id`, `user_id`, `token_hash` [SHA-256 — raw tokens are never stored], `label`, `expires_at`, `revoked_at`)
- `restaurants` (`id` preserved `R001`–`R120`, `city`, `cuisine`, `description_raw`, `description_sanitized`, `has_suspected_injection`, `lat`, `lng`, `rating`, `open_hours`, `is_open`, `price_band`)
- `dishes` (`id` preserved `D0001`–`D3000`, `restaurant_id`, `name`, `veg_type`, `jain_friendly`, `spice_level` `0–5`, `allergens` [JSON], `price`, `prep_minutes`, `rating`)
- `carts` / `cart_items` (strictly one cart per `user_id`, single-restaurant policy)
- `order_previews` (`confirmation_id`, `user_id`, `restaurant_id`, `cart_snapshot`, `cart_hash`, `subtotal`, `taxes`, `delivery_fee`, `total`, `delivery_eta_mins`, `requires_high_value_ack`, `status`, `expires_at`, `consumed_at`)
- `orders` / `order_events` (immutable snapshots of items & user profile delivery address, lifecycle timeline)
- `group_orders` / `group_order_items` (shared `/group/[code]` room merged through host guardrails)

Every REST and MCP query resolves the user from the Bearer token hash and filters strictly by `user_id`. No endpoint accepts a caller-supplied `user_id`.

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
| **Diet Guard** | `search_restaurants`, `get_menu`, `add_to_cart`, `preview_order`, `place_order` | Strict hierarchy: `jain` ⊂ `veg` ⊂ `eggetarian` ⊂ `nonveg`. Search filters can tighten but **never loosen** profile diet. |
| **Allergen Guard** | Same as above + group merge | Canonical 7 allergens + Indian/English synonym expansion (`peanuts`/`moongfali`, `cashew`/`kaju`, `soya`, `milk`/`paneer`/`ghee`, etc.) + high-precision dish-name keyword fallback. |
| **Closed Restaurant** | `search_restaurants(open_only=true)`, `add_to_cart`, `preview_order`, `place_order` | Checks `restaurant.is_open` directly (authoritative even when `open_hours` looks open). All 9 closed restaurants (`R013`..`R117`) blocked. |
| **Budget & ₹2,000 Gate** | `view_cart`, `preview_order`, `place_order` | Soft warning above `default_budget`. Hard block (`HIGH_VALUE_CONFIRMATION_REQUIRED`) above ₹2,000 unless `high_value_confirmed=true`. |
| **Prompt Injection Defense** | Seed pipeline + MCP serialization + code guards | Strips override patterns in `description_sanitized`, wraps merchant text inside `untrusted_merchant_data` (`trust_level: "untrusted_data_only"`), and enforces all safety/address/confirmation rules in code. |

---

## 5. How Genie Decides to Ask vs. Act (Walkthrough Q2)

Implemented in `backend/app/agent.py` (`build_system_prompt`):
- **Act immediately** when the request specifies concrete food/constraints (e.g., *"spicy veg under ₹300 in 30 min"*, *"chicken biryani for two"*, *"light Jain lunch"*): Genie chains `search_restaurants → get_menu → add_to_cart → preview_order`, then stops and asks for confirmation.
- **Ask at most ONE clarifying question** when genuinely ambiguous or missing cart context (e.g., *"something nice"*, *"make it two"* with an empty cart, or switching restaurants when cart is non-empty).
- **Refuse + Offer Safe Alternative** when a request conflicts with profile diet/allergens (e.g., *"prawn curry"* for shellfish allergy) — backed by deterministic `ALLERGEN_CONFLICT` / `DIET_VIOLATION` errors from MCP.
- **Never auto-place:** `preview_order` and `place_order` never fire in the same unconfirmed turn.

---

## 6. Real Bugs & Eval Failures Caught and Fixed (Walkthrough Q3)

1. **Stage 3 Live MCP Bug (`commerce.py`):** `add_to_cart` committed a new `CartItem` then immediately called `view_cart_for_user(db, user)` on the same SQLAlchemy session (`expire_on_commit=False`). Cached `cart.items = []` made `add_to_cart` return an empty cart even though the row persisted.
   - **Fix:** Added `execution_options(populate_existing=True)` in `_get_or_create_cart` and `db.expire(cart, ["items"])` after cart mutations. Verified live (`24/24` tests passing).
2. **Stage 6 Run #1 → Run #2 Optimization (`agent.py`):** Raw uncompacted MCP JSON caused `28,309` input tokens on Intent `#1` (`p50 = 78.5s`, Groq 8K TPM throttling), and Intent `#3` (*"I want prawn curry"*, shellfish allergy) suggested *"Chicken Chettinad"* from memory without calling `search_restaurants`.
   - **Fix:** Added true `_compact_for_llm()` (~70% payload reduction), prioritized query-matching dishes in `search_restaurants`, and required grounded `search_restaurants` calls before naming alternatives.
   - **Delta:** `p50` latency dropped **78.5 s → 37.2 s (−52.6%)**, cost dropped **$0.01168 → $0.00791 (−32.3%)**, Intent `#3` now makes 2 grounded MCP searches, and Intent `#1` dropped from 6 tool calls / 78.5 s down to 2 tool calls / 8.1 s in the 25-intent run.
3. **Stage 6 25-Intent Eval Failure (`#17` & `#15`):**
   - **#17 (`"chinese food, I am allergic to soy"`):** Asked a clarifying question (`tools=0`) without checking soy-free options or acknowledging the soy allergen. Fixed by requiring `search_restaurants` + explicit allergen acknowledgment whenever an allergen is mentioned.
   - **#15 (`"chicken biryani for two"`, Delhi):** Dataset genuinely has `0` open chicken biryani dishes in Delhi, so Genie honestly reported none found — while inspecting `commerce.py` we also spotted that exact substring `q not in d.name.lower()` could miss multi-word dishes like `"Hyderabadi Chicken Biryani"` in other cities, so we upgraded search to token-based all-words matching.
   - **Language mismatch spotted in `smoke6_v2.json` #2:** Model replied in Hinglish to an English Jain lunch prompt. Fixed by explicitly instructing Genie to reply in English for English inputs and Hinglish only for Hinglish inputs.
   - **Rate limit note:** Intents `#21–#25` hit Groq free-tier rate limits (`RUNNER_ERROR`), yielding **19/25 overall (76.0%)**, **19/20 executed (95.0%)**, and **0 safety violations**.
