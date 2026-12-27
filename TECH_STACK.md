# Twiggy Genie — Tech Stack & Architecture Overview

Complete, verified breakdown of the technologies, packages, external services, and design decisions powering **Twiggy Genie** (`https://twiggy-genie-yski.onrender.com`).

## At a Glance

| Layer | Technology | Version / Details |
| --- | --- | --- |
| Runtime | Node.js (ESM) + TypeScript | `node:22-alpine`, TypeScript `5.7.2`, `tsx` `4.19.2` |
| Backend Framework | Hono | `hono` `4.6.20`, `@hono/node-server` `1.13.7` |
| AI / LLM | Google Gemini | `gemini-3.5-flash-lite` (REST `generateContent`) |
| Agent Protocol | Model Context Protocol (MCP) | `@modelcontextprotocol/sdk` `1.12.1` (Streamable HTTP) |
| Validation | Zod | `zod` `3.24.1` |
| Database | Neon Serverless Postgres | `@neondatabase/serverless` `0.10.4` |
| ORM & Migrations | Drizzle ORM + Drizzle Kit | `drizzle-orm` `0.38.4`, `drizzle-kit` `0.30.1` |
| Email Delivery | Brevo / Resend HTTP API | HTTPS port 443 via built-in `fetch` + Demo fallback |
| Payments | Razorpay Test Mode + COD | Server-side `/v1/orders` + HMAC-SHA256 verification |
| Frontend | HTML + Vanilla JS + Tailwind CSS | 18 responsive pages, zero frontend build step |
| Maps | Leaflet.js | `/map` (20 km ring) + `/track/:id` (live rider marker) |
| Real-Time | Server-Sent Events (SSE) | Hono `streamSSE` + browser `EventSource` |
| Voice & Context | Web Speech API + Open-Meteo | Continuous STT/TTS + live weather & IST suggestions |
| Hosting & CI | Render + Docker + GitHub Actions | Free-tier web service, `Dockerfile`, `npx tsc --noEmit` CI |

## 1. Runtime & Backend Framework
- **Node.js 22 (ESM, `"type": "module"`) + TypeScript `5.7.2`:** Executed via `tsx` (`dev:api`, `start:api`, `eval`, `test:smoke`) with strict type checking (`npx tsc --noEmit`). Relies on built-in `fetch` for HTTP APIs and `node:crypto` for `scrypt` hashing, CSPRNG OTPs, and `timingSafeEqual` HMAC-SHA256 checks.
- **Hono `4.6.20` (`@hono/node-server` `1.13.7`):** Single Node HTTP server hosting all REST APIs, Server-Sent Events (`streamSSE`), Bearer token middleware, optional `ADMIN_PIN` middleware, the `/mcp` endpoint, and all 18 static HTML pages.

## 2. AI, Agent & MCP Layer
- **Google Gemini (`gemini-3.5-flash-lite`):**
  - **Genie Web Agent (`apps/api/src/services/agent.ts`):** Multi-turn tool-calling loop over the exact same 8 commerce tools, streamed live over SSE with collapsible tool trace cards, Hinglish support, clarifying questions, conflict resolution, and G2 preference memory from past orders.
  - **AI Group Picker (`apps/api/src/services/ai_extras.ts`):** Structured JSON output (`responseMimeType: "application/json"`) picking balanced, guardrail-verified dishes per friend with a deterministic fallback if Gemini rate-limits or is unavailable.
  - **Smart Cart Optimizer (`apps/api/src/services/ai_extras.ts`):** Suggests up to 3 verified-safe swaps for **Higher Protein**, **Lower Cost**, or **Faster ETA** from the same restaurant.
- **MCP Server (`@modelcontextprotocol/sdk` `1.12.1`):** Stateless Streamable HTTP transport at `/mcp` with Bearer auth and Zod-typed schemas for `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, and `cancel_order`.
- **Zod `3.24.1`:** Shared runtime schema validation across MCP tools, REST endpoints, and eval token creation.

## 3. Database & ORM
- **Neon Serverless Postgres (`@neondatabase/serverless` `0.10.4`):** Stores users, auth tokens, OTP codes, 120 restaurants (`R001`–`R120`), 3,000 dishes (`D0001`–`D3000`), carts, confirmations, orders, order items, order events, and group orders.
- **Drizzle ORM `0.38.4` + `drizzle-kit` `0.30.1`:** Type-safe schema (`apps/api/src/db/schema.ts`), queries, and push migrations (`npm run db:push`), paired with a startup auto-migration helper (`ensureOrdersColumns()`) so new columns (`delivery_instructions`, `payment_*`, `rider_*`) apply cleanly on Render startup.

## 4. Security, Guardrails, Payments & Email
- **Auth & Code-Enforced Guardrails (`packages/shared/src/guardrails.ts`):**
  - Salted `scrypt` password hashing + 5-strike login lockout (`HTTP 423`).
  - DB-backed 6-digit OTPs (5-min TTL, max 5 tries) + HMAC-SHA256 signed signup `verification_token` (`crypto.timingSafeEqual`, 15-min TTL) enforced on `POST /api/auth/signup` (leaving `/api/eval/token` unaffected).
  - Hard diet (`veg`, `jain`, `eggetarian`, `nonveg`) and 7 normalized allergen checks returning up to 3 safe alternatives on block.
  - Cart-hash-bound single-use `confirmation_id` (5-min TTL), mandatory >₹2,000 double confirmation, closed-restaurant blocking, 20 km Haversine delivery radius, and an 8/8 prompt-injection sanitizer.
  - Optional `ADMIN_PIN` gate (`requireStaffPin` middleware using `crypto.timingSafeEqual` on `x-staff-pin`) for `/admin` and `/rider` APIs.
- **Brevo / Resend HTTP Email APIs (`apps/api/src/services/email.ts`):** Sends real OTP emails over HTTPS port 443 using built-in `fetch` (avoiding Render free-tier SMTP port blocks), with automatic Demo Mode fallback when API keys are unset. *(Note: `nodemailer` `6.9.16` remains in `package.json` from the earlier SMTP setup and can be pruned later.)*
- **Razorpay Test Mode & COD (`apps/api/src/services/payment.ts`):** Server-side `/v1/orders` creation, UPI/Card/Netbanking popup, constant-time HMAC-SHA256 verification, Sandbox fallback, and Cash on Delivery (COD) with driver collection confirmation on `/rider` and live reconciliation on `/admin`.

## 5. Frontend & Real-Time Layer
- **Multi-Page HTML + Vanilla JS + Tailwind CSS (CDN):** 18 mobile-responsive pages (`/`, `/login`, `/auth`, `/signup`, `/home`, `/app`, `/map`, `/order`, `/cart`, `/orders`, `/group`, `/group/:code`, `/profile`, `/track/:id`, `/rider`, `/admin`, `/evals`, custom `404.html`) in a Matte Obsidian (`#0F0F0F`), Signal Coral (`#FF5B37`), and Warm Bone (`#F0ECE4`) theme with zero heavy frontend build step.
- **Leaflet.js:** Interactive restaurant discovery map (`/map`) with 20 km delivery ring, GPS, click-to-pin, and city switcher, plus live rider tracking (`/track/:id`).
- **Server-Sent Events (SSE):** Real-time order status updates pushed live to Genie chat (`/api/orders/:id/stream`) and `/track/:id` (`/api/orders/:id/tracking/stream`).
- **Web Speech API & Open-Meteo:** Continuous toggle STT/TTS voice ordering and live weather + IST time-of-day starter chips (`apps/api/src/services/weather.ts`).
- **Deterministic Nutrition Estimator (`apps/api/src/services/nutrition.ts`):** Approximate `kcal` and `protein_g` estimates per dish and cart.

## 6. DevOps, Testing & Deployment
- **Render:** Live hosting for the web UI, REST API, and `/mcp` server with `/health` monitoring.
- **Docker (`node:22-alpine`):** Minimal container image with cached `npm install`, `COPY packages ./packages`, `COPY apps ./apps`, and built-in `/health` `HEALTHCHECK`.
- **GitHub Actions CI:** Automatically runs `npx tsc --noEmit` on every push to `main`.
- **Smoke Tests & Evals:** `npm run test:smoke` and `npm run eval` (28 intents → **96.4% (27/28)** task success, **0** guardrail violations, **3.04** avg tool calls).

## Repository Layout

```text
twiggy-genie/
├── .github/workflows/ci.yml        # TypeScript CI check
├── Dockerfile & .dockerignore      # Container build
├── package.json                    # Scripts & dependencies
├── packages/shared/src/            # Zod schemas, Haversine, guardrails, sanitizer
└── apps/api/src/
    ├── server.ts                   # Hono routes, SSE, auth, MCP mount, auto-migration
    ├── mcp.ts                      # Remote Streamable HTTP MCP server (8 tools)
    ├── db/                         # Drizzle schema, Neon client, seed script
    ├── services/
    │   ├── agent.ts                # Gemini Genie agent + G2 preference memory
    │   ├── ai_extras.ts            # AI Group Picker + Smart Cart Optimizer
    │   ├── commerce.ts             # Cart, orders, dual-mode lifecycle, auth
    │   ├── email.ts                # Brevo / Resend HTTP OTP mailer
    │   ├── nutrition.ts            # Approximate kcal / protein estimator
    │   ├── payment.ts              # Razorpay Test Mode + HMAC verification
    │   └── weather.ts              # Open-Meteo weather + IST prompt chips
    ├── eval.ts & smoke-test.ts     # Automated evals & smoke tests
    └── public/                     # 18 responsive HTML pages
```