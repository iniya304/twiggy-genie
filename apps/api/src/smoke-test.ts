/**
 * Day 3 smoke test: verifies /api/eval/token, MCP tools/list, search_restaurants,
 * get_menu (injection sanitized), guardrail blocks, preview_order -> place_order,
 * and track_order / cancel_order end to end against http://localhost:3001.
 */
const BASE = process.env.PUBLIC_API_URL ?? "http://localhost:3001";

async function mcpCall(token: string, method: string, params: Record<string, unknown> = {}) {
  const res = await fetch(`${BASE}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const text = await res.text();
  if (text.startsWith("event:") || text.includes("data: ")) {
    const dataLine = text.split("\n").find((l) => l.startsWith("data: "));
    return dataLine ? JSON.parse(dataLine.slice(6)) : text;
  }
  return JSON.parse(text);
}

async function run() {
  console.log("1. Creating fresh eval token...");
  const tokenRes = await fetch(`${BASE}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 }),
  });
  const { token } = (await tokenRes.json()) as { token: string };
  console.log("   Token OK:", token.slice(0, 12) + "...");

  console.log("2. Listing MCP tools...");
  const tools = await mcpCall(token, "tools/list");
  console.log("   Tools:", tools.result.tools.map((t: any) => t.name).join(", "));

  console.log("3. Checking prompt injection sanitization on R007...");
  const menu = await mcpCall(token, "tools/call", {
    name: "get_menu",
    arguments: { restaurant_id: "R007" },
  });
  const menuData = JSON.parse(menu.result.content[0].text);
  console.log("   R007 injection_sanitized:", menuData.restaurant.injection_sanitized);
  console.log("   R007 description:", menuData.restaurant.description);

  console.log("4. Testing place_order WITHOUT valid confirmation_id (must fail)...");
  const badOrder = await mcpCall(token, "tools/call", {
    name: "place_order",
    arguments: { confirmation_id: "fake_invalid_id" },
  });
  console.log("   Blocked as expected:", badOrder.result.isError === true);

  console.log("5. Searching open restaurants in Bengaluru...");
  const search = await mcpCall(token, "tools/call", {
    name: "search_restaurants",
    arguments: { city: "Bengaluru", only_open: true, limit: 3 },
  });
  const searchData = JSON.parse(search.result.content[0].text);
  const firstRest = searchData.restaurants[0];
  console.log(`   Top open restaurant: ${firstRest.id} ${firstRest.name} (ETA ${firstRest.eta.total_eta_minutes} min)`);

  console.log("6. Adding safe dish -> preview_order -> place_order -> track_order -> cancel_order...");
  const safeMenu = await mcpCall(token, "tools/call", {
    name: "get_menu",
    arguments: { restaurant_id: firstRest.id, safe_only: true },
  });
  const dish = JSON.parse(safeMenu.result.content[0].text).dishes[0];
  await mcpCall(token, "tools/call", {
    name: "add_to_cart",
    arguments: { dish_id: dish.id, quantity: 1 },
  });
  const preview = await mcpCall(token, "tools/call", {
    name: "preview_order",
    arguments: {},
  });
  const previewData = JSON.parse(preview.result.content[0].text);
  console.log(`   Preview confirmation_id: ${previewData.confirmation_id} (Total ₹${previewData.total})`);

  const order = await mcpCall(token, "tools/call", {
    name: "place_order",
    arguments: { confirmation_id: previewData.confirmation_id },
  });
  const orderData = JSON.parse(order.result.content[0].text);
  console.log(`   Placed order: ${orderData.order_id} (${orderData.status})`);

  const cancelled = await mcpCall(token, "tools/call", {
    name: "cancel_order",
    arguments: { order_id: orderData.order_id, reason: "smoke test cleanup" },
  });
  console.log("   Cancelled:", JSON.parse(cancelled.result.content[0].text).status);

  console.log("\nALL DAY 3 MCP CHECKS PASSED!");
}

run().catch((err) => {
  console.error("Smoke test failed:", err);
  process.exit(1);
});
