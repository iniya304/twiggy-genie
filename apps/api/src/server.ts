import "dotenv/config";
import http from "node:http";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { getRequestListener } from "@hono/node-server";
import {
  AddToCartInputSchema,
  CancelOrderInputSchema,
  EvalTokenRequestSchema,
  PlaceOrderInputSchema,
  PreviewOrderInputSchema,
  type DietType,
} from "../../../packages/shared/src";
import {
  addToCart,
  cancelOrder,
  createEvalUser,
  getMenu,
  getUserByToken,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  viewCart,
  type AuthUser,
} from "./services/commerce";
import { handleMcpHttpRequest } from "./mcp";

const app = new Hono<{ Variables: { user: AuthUser } }>();
app.use("*", cors());

app.get("/health", (c) =>
  c.json({
    ok: true,
    service: "twiggy-genie-api",
    mcp_endpoint: "/mcp",
    time: new Date().toISOString(),
  })
);

// REQUIRED CONTRACT: POST /api/eval/token
app.post("/api/eval/token", async (c) => {
  const body = await c.req.json();
  const parsed = EvalTokenRequestSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: "Invalid profile", details: parsed.error.flatten() }, 400);
  }
  const { token, userId } = await createEvalUser(parsed.data);
  return c.json({ token, user_id: userId });
});

// Bearer token middleware
async function requireAuth(c: any, next: () => Promise<void>) {
  const header = c.req.header("Authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) return c.json({ error: "Missing Bearer token" }, 401);
  const user = await getUserByToken(token);
  if (!user) return c.json({ error: "Invalid or expired token" }, 401);
  c.set("user", user);
  await next();
}

app.get("/api/auth/me", requireAuth, (c) => c.json(c.get("user")));

app.get("/api/restaurants", requireAuth, async (c) => {
  const user = c.get("user");
  const results = await searchRestaurants(user, {
    city: c.req.query("city"),
    cuisine: c.req.query("cuisine"),
    query: c.req.query("query"),
    diet: c.req.query("diet") as DietType | undefined,
    max_price: c.req.query("max_price") ? Number(c.req.query("max_price")) : undefined,
    min_rating: c.req.query("min_rating") ? Number(c.req.query("min_rating")) : undefined,
    max_eta_minutes: c.req.query("max_eta_minutes")
      ? Number(c.req.query("max_eta_minutes"))
      : undefined,
    max_spice_level: c.req.query("max_spice_level")
      ? Number(c.req.query("max_spice_level"))
      : undefined,
    only_open: c.req.query("only_open") === "true",
    limit: c.req.query("limit") ? Number(c.req.query("limit")) : 15,
  });
  return c.json({ count: results.length, restaurants: results });
});

app.get("/api/restaurants/:id/menu", requireAuth, async (c) => {
  const result = await getMenu(c.get("user"), {
    restaurant_id: c.req.param("id"),
    diet: c.req.query("diet") as DietType | undefined,
    max_price: c.req.query("max_price") ? Number(c.req.query("max_price")) : undefined,
    max_spice_level: c.req.query("max_spice_level")
      ? Number(c.req.query("max_spice_level"))
      : undefined,
    safe_only: c.req.query("safe_only") !== "false",
  });
  if ("error" in result) return c.json(result, 404);
  return c.json(result);
});

app.get("/api/cart", requireAuth, async (c) => c.json(await viewCart(c.get("user"))));

app.post("/api/cart/items", requireAuth, async (c) => {
  const parsed = AddToCartInputSchema.safeParse(await c.req.json());
  if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);
  const res = await addToCart(c.get("user"), parsed.data);
  return c.json(res, res.ok ? 200 : 422);
});

app.post("/api/orders/preview", requireAuth, async (c) => {
  const parsed = PreviewOrderInputSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);
  const res = await previewOrder(c.get("user"), parsed.data.address);
  return c.json(res, res.ok ? 200 : 400);
});

app.post("/api/orders", requireAuth, async (c) => {
  const parsed = PlaceOrderInputSchema.safeParse(await c.req.json());
  if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);
  const res = await placeOrder(c.get("user"), parsed.data);
  return c.json(res, res.ok ? 201 : 400);
});

app.get("/api/orders/:id", requireAuth, async (c) => {
  const res = await trackOrder(c.get("user"), c.req.param("id"));
  return c.json(res, res.ok ? 200 : 404);
});

app.post("/api/orders/:id/cancel", requireAuth, async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const parsed = CancelOrderInputSchema.safeParse({ ...body, order_id: c.req.param("id") });
  if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);
  const res = await cancelOrder(c.get("user"), parsed.data.order_id, parsed.data.reason);
  return c.json(res, res.ok ? 200 : 400);
});

const honoListener = getRequestListener(app.fetch);
const port = Number(process.env.API_PORT ?? 3001);

const httpServer = http.createServer((req, res) => {
  const pathname = (req.url ?? "").split("?")[0];
  if (pathname === "/mcp") {
    handleMcpHttpRequest(req, res).catch((err) => {
      console.error("Unhandled /mcp error:", err);
      if (!res.headersSent) {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Internal server error" }));
      }
    });
    return;
  }
  honoListener(req, res);
});

httpServer.listen(port, () => {
  console.log(`Twiggy Genie API  : http://localhost:${port}`);
  console.log(`Twiggy MCP Server : http://localhost:${port}/mcp`);
});
