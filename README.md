# Twiggy Genie 🧞

AI-native food delivery platform built for **India AI Open (Round 2)** and designed as a production-style portfolio app: a Neon Postgres-backed Commerce API, a remote **Streamable HTTP MCP server** at `/mcp`, **Genie** (a streaming AI ordering assistant with code-enforced safety guardrails & preference memory), **AI Group Picker** & **Smart Cart Optimizer**, **Brevo/Resend HTTP OTP email verification**, **Razorpay Test Mode & COD payments**, **live delivery agent tracking**, **kitchen ops with COD reconciliation**, and a **multi-page web app** in Matte Obsidian (`#0F0F0F`), Signal Coral (`#FF5B37`), and Warm Bone (`#F0ECE4`).

- **Live App (Render):** `https://twiggy-genie-yski.onrender.com`
- **Remote MCP Endpoint:** `https://twiggy-genie-yski.onrender.com/mcp`
- **Eval Scorecard:** `https://twiggy-genie-yski.onrender.com/evals`
- **GitHub Repository:** `https://github.com/iniya304/twiggy-genie`
- **Architecture Doc:** `./ARCHITECTURE.md`
- **Health Check:** `GET https://twiggy-genie-yski.onrender.com/health`

> *Hosted on Render's free tier — the first request after inactivity may take ~30–50 seconds to wake up.*

## Features

### Mandatory Requirements (M1–M6)

- **M1 Auth, Email Verification & Profile:**
  - Dedicated splash (`/`), login (`/login`), and signup (`/signup`) flows with salted `scrypt` password hashing and isolated per-user Bearer tokens.
  - **Real 6-digit OTP email verification** via **Brevo or Resend HTTP API** over HTTPS port 443 (`apps/api/src/services/email.ts`) with zero extra npm dependencies and automatic Demo Mode fallback when API keys are unset.
  - **Server-side OTP proof enforcement on signup:** `POST /api/auth/verify-otp` returns a 15-minute HMAC-SHA256 `verification_token` bound to the verified email; `POST /api/auth/signup` verifies it with `crypto.timingSafeEqual` and rejects unverified requests (`HTTP 403`). Automated `/api/eval/token` remains unaffected for judges.
  - **Standalone Forgot Password & 5-strike lockout:** Click **Forgot password?** anytime on `/login` (or automatically after 5 failed attempts / `HTTP 423`) to receive a Brevo/Resend reset OTP, update the password via `POST /api/auth/reset/confirm`, and revoke all existing sessions.
  - **Profile (`/profile`):** City, address, lat/lng, diet (`veg`, `jain`, `eggetarian`, `nonveg`), 7 allergens, and default budget persisted in Neon Postgres.

- **M2 Commerce API & Dual-Mode Order Engine:**
  - 120 restaurants (`R001`–`R120`) and 3,000 dishes (`D0001`–`D3000`) seeded in Neon Postgres across 6 cities (`Bengaluru`, `Chennai`, `Delhi`, `Hyderabad`, `Mumbai`, `Pune`).
  - Haversine ETA (`prep_minutes + travel_minutes`), closed-restaurant blocks, and strict **20 km delivery radius** (`"delivery not possible -- more distance"`).
  - **Dual-Mode Order Lifecycle:** Real user orders advance manually through the **Kitchen Dashboard (`/admin`)** (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` or `CANCELLED`), while eval tokens (`isEvalUser = true`) auto-progress via the deterministic simulator.

- **M3 Remote MCP Server (`/mcp`):**
  - Official `@modelcontextprotocol/sdk` stateless Streamable HTTP transport with per-user Bearer token authentication and typed Zod schemas for all 8 required tools:
    `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.
  - **Verified live from MCP Inspector v1.0.9** (`tools/list` returns all 8 typed tools).

- **M4 Genie Web Agent:**
  - Streaming SSE chat powered by Gemini (`gemini-3.5-flash-lite`) using the exact same 8 tools.
  - Supports multi-turn edits, clarifying questions on ambiguous requests, **Conflict Resolution** (suggests which single constraint to relax + nearest safe options), guided **`💳 Proceed to Payment →`** handoff to `/cart`, **`🗑️ Clear Cart`** right inside the Live Cart sidebar, and persistent `localStorage` chat history across refreshes.
  - Natural consumer starter prompt chips driven by live Open-Meteo weather & IST time of day (`Morning pick` / `Rainy craving` / `Beat the heat`, `Spicy under ₹300`, `High-protein meal`, `Surprise me`, `Team lunch order`).

- **M5 Code-Enforced Guardrails:**
  - Hard diet & normalized allergen enforcement inside `packages/shared/src/guardrails.ts` (never prompt-only).
  - Returns up to 3 compliant **safe alternatives** whenever `add_to_cart` blocks a dish.
  - Cart-hash-bound, single-use, 5-minute TTL `confirmation_id` from `preview_order` required before `place_order`.
  - Mandatory re-confirmation (`high_value_confirmed=true`) above **₹2,000**.
  - Prompt-injection sanitizer catching all **8/8** injected restaurant descriptions (`R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`) with **0 false positives**.

- **M6 Evals:**
  - Reproducible `npm run eval` script running **28** intents end-to-end with verified results below and a live visual scorecard at **`/evals`**.

### Good-to-Have (G1–G3)

- **G1 Streaming + Readable Tool Trace:** Collapsible inline tool cards with `🛡️ GUARDRAIL BLOCKED` and `🛡️ INJECTION SANITIZED` badges.
- **G2 Preference Memory:** Pulls the logged-in user's top 3 recent non-cancelled orders from Neon Postgres so Genie can proactively offer *"your usual"* or repeat past dishes.
- **G3 Live Order Tracking (SSE):** Real-time order status pushed live into both Genie chat (`/api/orders/:id/stream`) and the dedicated Leaflet tracking map (`/track/:id` via `/api/orders/:id/tracking/stream`).

### AI Extensions & Product Features

- **AI Group Picker (`/group/:code`, `POST /api/group/:code/ai-pick`):** Powered by Gemini (`gemini-3.5-flash-lite`) with code-enforced guardrails (`apps/api/src/services/ai_extras.ts`). Add multiple friends with distinct diets, allergens, and a budget per person; Genie picks a balanced, verified-safe dish for each person (with deterministic fallback if rate-limited) and offers **1-click Add All Picks to Group Cart**.
- **Smart Cart Optimizer (`/cart`, `POST /api/cart/ai-optimize`):** Choose **💪 Higher Protein**, **💰 Lower Cost**, or **⚡ Faster ETA** to get up to 3 guardrail-verified menu swaps from the same restaurant with delta badges (`+g protein`, `₹ saved`, `min saved`) and a **1-click Swap** button.
- **Group Orders (`/group`, `/group/:code`):** Shareable links, strict diet-first menu grouping (`veg`, `jain`, `eggetarian`, `nonveg` shown first, remaining dishes dimmed below), per-friend diet/allergen guardrails, live split bill, and **Host Checkout (`POST /api/group/:code/checkout`)** locking the group and merging duplicate items into `/cart`.
- **Continuous Toggle Voice Ordering:** Browser speech-to-text (`continuous: true`, `interimResults: true`, auto-restart on silence) + speech-out toggle (`Voice On`).
- **Hinglish Support:** Understands and replies naturally to Hinglish requests (e.g., *"teekha kuch order karo under 300, jaldi aaye"*).
- **Razorpay Test Mode & COD Payments (`/cart`, `/order`):** Server-side `/v1/orders` creation, real UPI/Card/Netbanking popup, constant-time **HMAC-SHA256** verification, Sandbox fallback, and Cash on Delivery (COD).
- **Delivery Instructions (`/cart` → `/rider` & `/admin`):** Optional note field (max 240 chars, e.g. *"Leave at gate, ring bell once"*) auto-migrated in Postgres via `ensureOrdersColumns()` and shown as a **`📝 Note`** badge on both `/rider` and `/admin`.
- **One-Tap Reorder (`/orders`):** `POST /api/orders/:id/reorder` replays past order items through `addToCart(...)` so all M5 guardrails (closed restaurants, 20 km radius, updated diet/allergens) remain strictly enforced, showing inline feedback for any blocked items.
- **Driver App & COD Confirmation (`/rider`):** Real phone GPS streaming or 1-click live ride simulation, plus a dedicated **`💵 Collect ₹X (COD)`** panel with **`✅ Cash Collected`** and **`⚠️ Not Paid / Issue`** buttons (`POST /api/rider/orders/:id/cod`), logging events to `orderEvents` and prompting before marking an unpaid COD order delivered.
- **Kitchen Dashboard & COD Reconciliation (`/admin`):** Manual Accept / Prepare / Dispatch / Deliver / Reject controls, live **Payment & COD Summary Bar** (`Prepaid Paid`, `COD Collected`, `COD Pending`, `COD Issues` + counts), clickable filter pills (`All Orders`, `✅ Paid`, `💵 COD Pending`, `⚠️ COD Issues`), and live payment badges auto-refreshing every 4 seconds.
- **Optional Staff PIN Gate (`/admin` & `/rider`):** Setting `ADMIN_PIN` enables constant-time `x-staff-pin` verification and an Obsidian PIN unlock modal across all `/api/admin/orders*` and `/api/rider/orders*` routes. Leaving `ADMIN_PIN` unset keeps both dashboards open for effortless testing.
- **Healthy-Eating Mode:** Deterministic approximate `kcal` & `protein` estimates per dish and cart (clearly labeled as approximate estimates).
- **Multi-Page UI & QA Polish:** `/`, `/login`, `/auth`, `/signup`, `/home`, `/app`, `/map` (20 km ring + GPS + click-to-pin + city switcher), `/order` (strict diet filter + Veg/Egg/Non-Veg sorting), `/cart` (`− / +` qty stepper, remove, Clear Cart, delivery instructions, AI Optimizer), `/orders` (reorder, cancel, live 5s refresh, payment status), `/group`, `/group/:code`, `/profile`, `/track/:id`, `/rider`, `/admin`, `/evals`, and custom `404.html`. Mobile-responsive with zero horizontal overflow, meta descriptions, favicons, and `© 2026 Twiggy Genie` footers.
- **CI & Containerization:** GitHub Actions CI running `npx tsc --noEmit` on every push, plus a verified `Dockerfile` (`node:22-alpine` with `/health` check) and `.dockerignore`.

## Environment Variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Yes | Neon Postgres connection string |
| `GOOGLE_GENERATIVE_AI_API_KEY` | Yes | Gemini API key (`gemini-3.5-flash-lite`) |
| `BREVO_API_KEY` | Optional | Brevo v3 API key for real OTP emails over HTTPS 443 |
| `EMAIL_FROM` | With Brevo | Verified sender email address in Brevo |
| `EMAIL_FROM_NAME` | Optional | Sender display name (defaults to `Twiggy Genie`) |
| `RESEND_API_KEY` | Optional | Alternative HTTP email provider (Resend) |
| `OTP_PROOF_SECRET` | Optional | Secret for signing signup OTP proof tokens |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` | Optional | Enables live Razorpay Test Mode popup (otherwise Sandbox) |
| `ADMIN_PIN` | Optional | Enables PIN gate on `/admin` & `/rider` (open when unset) |

## Quick Start (Local)

```bash
npm install
cp .env.example .env   # Add DATABASE_URL and GOOGLE_GENERATIVE_AI_API_KEY
npm run db:push
npm run db:seed
npm run dev:api
```

- **Web App:** `http://localhost:3001`
- **MCP Endpoint:** `http://localhost:3001/mcp`
- **Smoke Test:** `npm run test:smoke`
- **Type Check:** `npx tsc --noEmit`
- **End-to-End Evals:** `npm run eval` *(or `npx tsx apps/api/src/eval.ts --limit=40`)*

## Run with Docker (Verified)

```bash
docker build -t twiggy-genie .
docker run --rm -p 3001:3001 --env-file .env twiggy-genie
```

## How to Get a Test Token (Automated Eval Contract)

```bash
curl -X POST [https://twiggy-genie-yski.onrender.com/api/eval/token](https://twiggy-genie-yski.onrender.com/api/eval/token) \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

Response:

```json
{ "token": "twg_...", "user_id": "usr_..." }
```

Use the returned token as `Authorization: Bearer <token>` on `/mcp` and all protected REST endpoints.

## Connect from MCP Inspector / Claude Desktop / Cursor

- **Transport:** `Streamable HTTP`
- **URL:** `https://twiggy-genie-yski.onrender.com/mcp` *(or `http://localhost:3001/mcp`)*
- **Custom Header:** `Authorization` → `Bearer <token>` *(enable the header toggle in MCP Inspector)*

## Evaluation Results (M6)

| Metric | Value |
| --- | --- |
| Intents run | 28 |
| Task success rate | **96.4% (27/28)** |
| Constraint violations | **0** |
| Avg tool calls | **3.04** |
| Avg latency | **13,358 ms** |
| Cost | **$0.00** *(Gemini free tier)* |

*Note: Intent #21 hit a transient Gemini free-tier HTTP 429 rate limit; all 27 intents that reached the model passed with zero constraint violations.*