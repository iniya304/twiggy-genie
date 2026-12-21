import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  AddToCartInputSchema,
  CancelOrderInputSchema,
  GetMenuInputSchema,
  PlaceOrderInputSchema,
  PreviewOrderInputSchema,
  SearchRestaurantsInputSchema,
  TrackOrderInputSchema,
  ViewCartInputSchema,
  type DietType,
} from "../../../packages/shared/src";
import {
  addToCart,
  cancelOrder,
  getMenu,
  getUserByToken,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  viewCart,
  type AuthUser,
} from "./services/commerce";

function jsonResult(data: unknown, isError = false) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    isError,
  };
}

export function createTwiggyMcpServer(user: AuthUser) {
  const server = new McpServer({
    name: "twiggy-genie-mcp",
    version: "1.0.0",
  });

  // 1. search_restaurants
  server.tool(
    "search_restaurants",
    "Search Twiggy restaurants in the user's city with diet, allergen, price, rating, spice, and ETA filters. Descriptions are sanitized against prompt injections.",
    SearchRestaurantsInputSchema.shape,
    async (args) => {
      const results = await searchRestaurants(user, {
        ...args,
        diet: args.diet as DietType | undefined,
      });
      return jsonResult({
        user_profile: {
          city: user.city,
          diet: user.diet,
          allergens: user.allergens,
        },
        count: results.length,
        restaurants: results,
      });
    }
  );

  // 2. get_menu
  server.tool(
    "get_menu",
    "Get dishes for a specific restaurant (e.g. R001). Safe-filtered by default against the user's diet and allergens.",
    GetMenuInputSchema.shape,
    async (args) => {
      const res = await getMenu(user, {
        ...args,
        diet: args.diet as DietType | undefined,
      });
      if ("error" in res) return jsonResult(res, true);
      return jsonResult(res);
    }
  );

  // 3. add_to_cart
  server.tool(
    "add_to_cart",
    "Add a dish (e.g. D0001) to the user's cart. Enforces hard code guardrails for closed restaurants, diet violations, and allergens. Returns safe alternatives when blocked.",
    AddToCartInputSchema.shape,
    async (args) => {
      const res = await addToCart(user, args);
      return jsonResult(res, !res.ok);
    }
  );

  // 4. view_cart
  server.tool(
    "view_cart",
    "View the authenticated user's current cart with itemized prices, delivery fee, taxes, ETA breakdown, and guardrail checks.",
    ViewCartInputSchema.shape,
    async () => {
      const cart = await viewCart(user);
      return jsonResult(cart);
    }
  );

  // 5. preview_order
  server.tool(
    "preview_order",
    "Generate a short-lived confirmation_id (5 min TTL, bound to the exact cart hash) before placing an order. Always call this and get explicit user confirmation before place_order.",
    PreviewOrderInputSchema.shape,
    async (args) => {
      const res = await previewOrder(user, args.address);
      return jsonResult(res, !res.ok);
    }
  );

  // 6. place_order
  server.tool(
    "place_order",
    "Place the order using a valid, unexpired confirmation_id from preview_order. Rejects if cart changed, confirmation expired/reused, restaurant closed, or total > ₹2,000 without high_value_confirmed=true.",
    PlaceOrderInputSchema.shape,
    async (args) => {
      const res = await placeOrder(user, args);
      return jsonResult(res, !res.ok);
    }
  );

  // 7. track_order
  server.tool(
    "track_order",
    "Track an order through PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED.",
    TrackOrderInputSchema.shape,
    async (args) => {
      const res = await trackOrder(user, args.order_id);
      return jsonResult(res, !res.ok);
    }
  );

  // 8. cancel_order
  server.tool(
    "cancel_order",
    "Cancel an order before it is OUT_FOR_DELIVERY or DELIVERED.",
    CancelOrderInputSchema.shape,
    async (args) => {
      const res = await cancelOrder(user, args.order_id, args.reason);
      return jsonResult(res, !res.ok);
    }
  );

  return server;
}

function readJsonBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
    });
    req.on("end", () => {
      if (!raw) return resolve(undefined);
      try {
        resolve(JSON.parse(raw));
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

function sendJson(res: ServerResponse, status: number, payload: unknown) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, mcp-session-id",
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  });
  res.end(JSON.stringify(payload));
}

export async function handleMcpHttpRequest(
  req: IncomingMessage,
  res: ServerResponse
) {
  // CORS preflight for browser-based MCP Inspector
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "Content-Type, Authorization, mcp-session-id",
      "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    });
    res.end();
    return;
  }

  // Authenticate per user via Bearer token
  const authHeader = req.headers.authorization ?? "";
  const token = authHeader.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : "";

  if (!token) {
    sendJson(res, 401, {
      error: "Missing Bearer token. Create one via POST /api/eval/token.",
    });
    return;
  }

  const user = await getUserByToken(token);
  if (!user) {
    sendJson(res, 401, { error: "Invalid or expired Bearer token." });
    return;
  }

  if (req.method !== "POST") {
    sendJson(res, 405, {
      jsonrpc: "2.0",
      error: {
        code: -32000,
        message: "Method not allowed. Use POST for stateless Streamable HTTP MCP.",
      },
      id: null,
    });
    return;
  }

  const server = createTwiggyMcpServer(user);
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined, // Stateless per-request transport for multi-user scale
  });

  res.on("close", () => {
    transport.close().catch(() => {});
    server.close().catch(() => {});
  });

  try {
    const parsedBody = await readJsonBody(req);
    await server.connect(transport);
    await transport.handleRequest(req, res, parsedBody);
  } catch (err) {
    console.error("MCP request error:", err);
    if (!res.headersSent) {
      sendJson(res, 500, {
        jsonrpc: "2.0",
        error: { code: -32603, message: "Internal MCP server error" },
        id: null,
      });
    }
  }
}
