# Twiggy Genie Architecture

## System Overview
Twiggy Genie uses a single-language TypeScript architecture sharing one set of Zod schemas, ETA math, and code-enforced guardrails across the REST Commerce API, the remote Streamable HTTP MCP server (`/mcp`), and the Genie web agent (`/`).

- **Database:** Neon Postgres + Drizzle ORM (`users`, `auth_tokens`, `restaurants`, `dishes`, `carts`, `cart_items`, `confirmations`, `orders`, `order_items`, `order_events`).
- **API & MCP Server:** Node.js HTTP server combining Hono REST routes + `@modelcontextprotocol/sdk` stateless `StreamableHTTPServerTransport` at `/mcp`.
- **Agent:** Gemini 3.5 Flash Lite multi-turn function-calling loop over SSE with automatic retry on `429`/`503`.
- **Bonus Services:** Open-Meteo weather + IST time-of-day suggestions (`weather.ts`), Web Speech API voice I/O, and Hinglish support.

## Defense-in-Depth Guardrails
1. **Input/Data Sanitization:** Every restaurant description passes through `sanitizeUntrustedText()` before entering MCP responses or LLM context, stripping imperative prompt-injection payloads (`R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`).
2. **Code-Level Enforcement:** `add_to_cart` calls `checkDishGuardrails()` in `packages/shared/src/guardrails.ts` and rejects closed restaurants, diet violations, and allergen matches—returning up to 3 safe alternatives.
3. **Cart-Hash-Bound Confirmation Flow:**

```mermaid
sequenceDiagram
  participant User
  participant Agent as Genie / MCP Client
  participant API as Twiggy MCP + Commerce API
  participant DB as Neon Postgres

  User->>Agent: "Order spicy veg under ₹300"
  Agent->>API: search_restaurants / get_menu (sanitized)
  Agent->>API: add_to_cart (guardrails enforced in code)
  Agent->>API: preview_order
  API->>DB: Save confirmation_id + cart_hash + 5m TTL
  API-->>Agent: Preview + confirmation_id + total
  Agent-->>User: Show summary & ask "Confirm?"
  User->>Agent: "Yes"
  Agent->>API: place_order(confirmation_id)
  API->>DB: Verify unused, unexpired, matching cart_hash, & >₹2,000 flag
  API-->>Agent: order_id (PLACED)
  API-->>User: Live SSE tracking stream
```

## Stateless Order Lifecycle Simulator
Order status is derived from `placed_at` elapsed time and persisted to `orders` + `order_events` on read (`track_order` / SSE stream), ensuring restarts on free-tier hosting never lose progress:
- `0–15s`: `PLACED`
- `15–40s`: `ACCEPTED`
- `40–75s`: `PREPARING`
- `75–120s`: `OUT_FOR_DELIVERY`
- `120s+`: `DELIVERED`
