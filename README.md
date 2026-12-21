# Twiggy Genie 🧞

AI-native food delivery platform built for **India AI Open (Round 2)**: a Postgres-backed Commerce API, a remote **Streamable HTTP MCP server** at `/mcp`, and **Genie**, a streaming web ordering assistant with code-enforced safety guardrails.

## Features
- **Commerce API & Simulator (M1–M2):** 120 restaurants and 3,000 dishes (exact dataset IDs `R001`–`R120`, `D0001`–`D3000`) seeded in Neon Postgres. Accurate Haversine ETA (`prep_minutes + travel_minutes`), closed-restaurant blocks, and automatic order lifecycle progression (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`).
- **Remote MCP Server at `/mcp` (M3):** Official `@modelcontextprotocol/sdk` stateless Streamable HTTP transport with per-user Bearer token authentication and typed Zod schemas for all 8 required tools:
  `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.
- **Code-Enforced Guardrails (M5):**
  - Hard diet (`veg`, `jain`, `eggetarian`, `nonveg`) and normalized allergen enforcement inside `packages/shared/src/guardrails.ts` (never prompt-only).
  - Returns up to 3 compliant **safe alternatives** whenever `add_to_cart` blocks a dish.
  - Cart-hash-bound, single-use, 5-minute TTL `confirmation_id` from `preview_order` required before `place_order`.
  - Mandatory re-confirmation (`high_value_confirmed=true`) above ₹2,000.
  - Prompt-injection sanitizer catching all 8 injected restaurant descriptions (`R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`).
- **Genie Web Agent (M4 + G1 + G3):** Split-screen streaming SSE chat, visible collapsible tool-call trace with `🛡️ GUARDRAIL BLOCKED` / `🛡️ INJECTION SANITIZED` badges, live cart panel, profile switcher, and live SSE order tracking.
- **Bonus Features (+30 pts):**
  - **Voice Ordering:** Browser-native speech-to-text (`🎤`) and speech-out toggle (`Voice On`).
  - **Hinglish Support:** Understands and responds naturally to Hinglish requests (e.g., *"teekha kuch order karo under 300, jaldi aaye"*).
  - **Weather & Time-of-Day Suggestions:** Live Open-Meteo weather + IST clock contextual starter chips.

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

## How to Get a Test Token (Automated Eval Contract)
```bash
curl -X POST http://localhost:3001/api/eval/token \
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
- **URL:** `http://localhost:3001/mcp` *(or your deployed Render/Railway URL + `/mcp`)*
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
