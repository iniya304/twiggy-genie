# Twiggy Genie 🧞

AI-native food delivery platform built for **India AI Open (Round 2)**: a Neon Postgres-backed Commerce API, a remote **Streamable HTTP MCP server** at `/mcp`, **Genie** (a streaming AI ordering assistant with code-enforced safety guardrails), **Razorpay Test Mode payments**, **live delivery agent tracking**, and a full **multi-page web app** styled in Matte Obsidian, Signal Coral, and Warm Bone. 

- **Live App (Render):** `https://twiggy-genie-yski.onrender.com`
- **Remote MCP Endpoint:** `https://twiggy-genie-yski.onrender.com/mcp`
- **GitHub Repository:** `https://github.com/iniya304/twiggy-genie`
- **Health Check:** `GET https://twiggy-genie-yski.onrender.com/health`

> *Hosted on Render's free tier — the first request after inactivity may take ~30–50 seconds to wake up.*

## Features

### Core Hackathon Requirements (M1–M6)
- **Auth, Profile & Security (M1):**
  - Dedicated splash (`/`), login (`/login`), and signup (`/signup`) flows with salted `scrypt` password hashing and isolated per-user Bearer tokens.
  - Profile stores city, address, lat/lng, diet (`veg`, `jain`, `eggetarian`, `nonveg`), allergens, and default budget.
  - **6-digit OTP verification** on signup (optional real Gmail SMTP via `nodemailer`, with graceful Demo fallback).
  - **5-strike failed login lockout** (`HTTP 423`) requiring verified password reset with session revocation.
  - OTP codes and failed login attempts persisted in **Neon Postgres** (survive Render restarts).
- **Commerce API & Simulator (M2):**
  - 120 restaurants (`R001`–`R120`) and 3,000 dishes (`D0001`–`D3000`) seeded in Neon Postgres across 6 cities (`Bengaluru`, `Chennai`, `Delhi`, `Hyderabad`, `Mumbai`, `Pune`).
  - Accurate Haversine ETA (`prep_minutes + travel_minutes`), closed-restaurant blocks, and automatic order lifecycle progression (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`).
  - **Strict 20 km delivery radius rule** (`MAX_DELIVERY_RADIUS_KM = 20`): restaurants outside 20 km are displayed as **`"delivery not possible -- more distance"`** and blocked from cart additions.
- **Remote MCP Server at `/mcp` (M3):**
  - Official `@modelcontextprotocol/sdk` stateless Streamable HTTP transport with per-user Bearer token authentication and typed Zod schemas for all 8 required tools:
    `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.
- **Genie Web Agent (M4 + G1 + G3):**
  - Split-screen streaming SSE chat powered by Gemini (`gemini-3.5-flash-lite`) calling the exact same 8 tools.
  - Visible collapsible tool-call trace with `🛡️ GUARDRAIL BLOCKED` / `🛡️ INJECTION SANITIZED` badges.
  - **Conflict Resolution:** When strict `max_price` or `max_spice_level` filters leave 0 exact matches, code calculates which single constraint to relax and returns the nearest safe dishes with exact prices/ETAs.
  - **Persistent Chat & Cart:** Chat history persists per user in `localStorage` and cart reloads from Neon Postgres (`GET /api/cart`) on every page refresh — plus a **Clear Chat** button.
  - **Guided Payment Handoff:** Displays an inline **`💳 Proceed to Payment →`** button straight to `/cart` for Razorpay checkout while keeping `/mcp` `place_order` 100% eval-compatible.
- **Code-Enforced Guardrails (M5):**
  - Hard diet (`veg`, `jain`, `eggetarian`, `nonveg`) and normalized allergen enforcement inside `packages/shared/src/guardrails.ts` (never prompt-only).
  - Returns up to 3 compliant **safe alternatives** whenever `add_to_cart` blocks a dish.
  - Cart-hash-bound, single-use, 5-minute TTL `confirmation_id` from `preview_order` required before `place_order`.
  - Mandatory re-confirmation (`high_value_confirmed=true`) above **₹2,000**.
  - Prompt-injection sanitizer catching all 8 injected restaurant descriptions (`R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`).

### Bonus & Extra Product Features
- **Continuous Toggle Voice Ordering:** Browser-native speech-to-text (`🎤`) using `continuous: true` and `interimResults: true` with live transcript preview and auto-restart on silence — keeps listening until you press Stop (`⏹`) — plus speech-out toggle (`Voice On`).
- **Hinglish Support:** Understands and responds naturally to Hinglish requests (e.g., *"teekha kuch order karo under 300, jaldi aaye"*).
- **Weather & Time-of-Day Suggestions:** Live Open-Meteo weather + IST clock contextual starter chips.
- **Group Orders (`/group`, `/group/:code`):** Shareable links where every friend enters their own diet & allergens (guardrails enforced **per friend**), live per-person split bill, and **Host Checkout (`POST /api/group/:code/checkout`)** that locks the group (`LOCKED`), merges duplicate dishes into the host's cart, and redirects to `/cart` for combined payment.
- **Razorpay Test Mode Payments (`/cart`, `/order`):** Server-side order creation via Razorpay `/v1/orders`, real UPI/Card/Netbanking popup, cryptographic **HMAC-SHA256 signature verification**, automatic Sandbox fallback when keys aren't set, and Cash on Delivery (COD).
- **Live Delivery Agent Tracking (`/track/:id`, `/rider`, `/admin`):**
  - **`/track/:id`:** Dark-mode Leaflet map with restaurant pin, customer pin, route polyline, smoothly moving 🛵 rider marker, live distance/ETA countdown, real-time SSE status stepper, rider contact card, and payment receipt.
  - **`/rider`:** Mobile-friendly companion app supporting **real phone GPS streaming** (`watchPosition`) or **1-click simulated live ride**.
  - **`/admin`:** Kitchen dashboard to advance orders through every status, auto-assign riders, and open live tracking.
- **Healthy-Eating Mode (`services/nutrition.ts`):** Deterministic approximate **calories (`kcal`)** and **protein (`g`)** estimates per dish and summed per cart, clearly labeled as approximate estimates (original dataset IDs untouched).
- **Dedicated Interactive Map (`/map`):** Full-screen Leaflet map (free OpenStreetMap tiles) with 20 km dashed ring, live GPS, click-to-pin relocation, 1-click Demo City switcher, and `All / ≤ 20 km / > 20 km` filter tabs.
- **Manual Ordering with Strict Diet Sorting (`/order`):** Diet-only menu filtering; when **`nonveg`** is chosen, dishes automatically group into **🟢 Veg**, **🟡 Egg**, and **🔴 Non-Veg** sections with sorting options (`Veg First`, `Non-Veg First`, `Veg Only`, `Egg Only`, `Non-Veg Only`, `Price: Low → High`). Remembers selected restaurant on refresh.
- **Multi-Page Action Hub (`/home`, `/cart`, `/orders`, `/profile`):** Dedicated pages with a shared top navbar, **Clear Cart** (`DELETE /api/cart`), order history (`GET /api/orders`), and live GPS / preference editing.

## All Routes

| Route | Purpose |
| :--- | :--- |
| `/` | Animated splash screen (click anywhere to enter) |
| `/login` / `/signup` | Authentication, 6-digit OTP verification & forgot-password reset |
| `/home` | Central Action Hub with live cart count, diet & city badges |
| `/app` | Genie AI Chat (voice, Hinglish, tool trace, nutrition, payment CTA) |
| `/order` | Manual Order (20 km filter, strict diet filtering, veg/egg/non-veg sorting) |
| `/map` | Interactive 20 km Restaurant Map (GPS + click-to-pin + city switcher) |
| `/cart` | Cart & Checkout (Clear Cart, est. nutrition, Razorpay Test Mode, `>₹2,000` check) |
| `/orders` | Order history & 1-click live tracking links |
| `/group` & `/group/:code` | Group order launcher, friend ordering, split bill & host checkout |
| `/profile` | Diet, allergens, budget, live GPS & demo city switcher |
| `/track/:id` | Real-time SSE + Leaflet live delivery tracking map |
| `/rider` | Delivery rider companion app (real GPS or simulated ride) |
| `/admin` | Kitchen dashboard for live order status control |
| `/mcp` | Remote Streamable HTTP MCP server (8 required tools) |
| `/api/eval/token` | Generates isolated eval Bearer token |
| `/health` | Service health check |

## Quick Start (Local)

```bash
npm install
cp .env.example .env   # Add DATABASE_URL and GOOGLE_GENERATIVE_AI_API_KEY
npm run db:push
npm run db:seed
npm run dev:api
```

- **Genie Web App:** `http://localhost:3001`
- **MCP Endpoint:** `http://localhost:3001/mcp`
- **Smoke Test:** `npm run test:smoke`
- **End-to-End Evals:** `npm run eval` *(or `npx tsx apps/api/src/eval.ts --limit=40`)*

### Optional Environment Variables
| Variable | Purpose |
| :--- | :--- |
| `DATABASE_URL` | Neon Postgres connection string *(required)* |
| `GOOGLE_GENERATIVE_AI_API_KEY` | Gemini API key (`gemini-3.5-flash-lite`) *(required)* |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` | Enables real Razorpay Test Mode popup (`rzp_test_...`). Falls back to Sandbox if omitted |
| `GMAIL_USER` / `GMAIL_APP_PASSWORD` | Enables real OTP verification emails via Gmail SMTP |
| `PORT` | Server port (defaults to `3001`; auto-injected by Render) |

## How to Get a Test Token (Automated Eval Contract)

```bash
curl -X POST https://twiggy-genie-yski.onrender.com/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

Response:
```json
{ "token": "twg_...", "user_id": "usr_..." }
```

Use the returned token as `Authorization: Bearer <token>` on `/mcp` and all protected REST endpoints.

## Connect from MCP Inspector / Claude Desktop / Cursor

- **Transport:** Streamable HTTP
- **URL:** `https://twiggy-genie-yski.onrender.com/mcp` *(or `http://localhost:3001/mcp` locally)*
- **Header:** `Authorization: Bearer <token>`

## Evaluation Results (M6)

| Metric | Value |
| :--- | :--- |
| Intents run | 28 |
| Task success rate | 96.4% (27/28) |
| Constraint violations | 0 |
| Avg tool calls | 3.04 |
| Avg latency | 13,358 ms |
| Cost | $0.00 (Gemini free tier) |

*Note: Intent #21 hit a transient Gemini free-tier HTTP 429 rate limit; all 27 intents that reached the model passed with zero constraint violations.*

---

*Active hackathon build — more enhancements planned before final submission.*
