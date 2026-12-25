import crypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db, schema } from "../db";
import { estimateDishNutrition } from "./nutrition";
import {
  calculateEta,
  checkDishGuardrails,
  CITY_DEFAULT_COORDS,
  findMatchingAllergens,
  HIGH_VALUE_THRESHOLD_INR,
  MAX_DELIVERY_RADIUS_KM,
  isDietAllowed,
  sanitizeUntrustedText,
  type City,
  type DietType,
  type OrderStatus,
  type VegType,
} from "../../../../packages/shared/src";

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  diet: DietType;
  allergens: string[];
  defaultBudget: number;
  isEvalUser?: boolean;
}

const DELIVERY_FEE_INR = 35;
const TAX_RATE = 0.05;
const CONFIRMATION_TTL_MS = 5 * 60 * 1000;

function computeCartHash(params: {
  restaurantId: string | null;
  items: { dishId: string; quantity: number; price: number }[];
  address: string;
}): string {
  const normalized = JSON.stringify({
    restaurantId: params.restaurantId,
    address: params.address.trim().toLowerCase(),
    items: [...params.items]
      .sort((a, b) => a.dishId.localeCompare(b.dishId))
      .map((i) => ({ dishId: i.dishId, quantity: i.quantity, price: i.price })),
  });
  return crypto.createHash("sha256").update(normalized).digest("hex");
}

function deriveOrderStatus(placedAt: Date, currentStatus: string): OrderStatus {
  if (currentStatus === "CANCELLED" || currentStatus === "DELIVERED") {
    return currentStatus as OrderStatus;
  }
  const elapsedSec = (Date.now() - placedAt.getTime()) / 1000;
  if (elapsedSec >= 120) return "DELIVERED";
  if (elapsedSec >= 75) return "OUT_FOR_DELIVERY";
  if (elapsedSec >= 40) return "PREPARING";
  if (elapsedSec >= 15) return "ACCEPTED";
  return "PLACED";
}

export async function createEvalUser(input: {
  diet: DietType;
  allergens: string[];
  city: string;
  budget: number;
}) {
  const cityKey = (input.city in CITY_DEFAULT_COORDS
    ? input.city
    : "Bengaluru") as City;
  const coords = CITY_DEFAULT_COORDS[cityKey];
  const userId = `usr_${crypto.randomUUID().slice(0, 12)}`;
  const token = `twg_${crypto.randomBytes(24).toString("hex")}`;

  await db.insert(schema.users).values({
    id: userId,
    email: `${userId}@eval.twiggy.local`,
    name: `Eval User (${input.diet})`,
    city: input.city,
    address: `MG Road, ${input.city}`,
    lat: coords.lat,
    lng: coords.lng,
    diet: input.diet,
    allergens: input.allergens ?? [],
    defaultBudget: input.budget ?? 500,
    isEvalUser: true,
  });

  await db.insert(schema.authTokens).values({
    token,
    userId,
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
  });

  return { token, userId };
}

export async function getUserByToken(token: string): Promise<AuthUser | null> {
  const rows = await db
    .select({
      user: schema.users,
      expiresAt: schema.authTokens.expiresAt,
    })
    .from(schema.authTokens)
    .innerJoin(schema.users, eq(schema.authTokens.userId, schema.users.id))
    .where(eq(schema.authTokens.token, token))
    .limit(1);

  if (rows.length === 0) return null;
  const row = rows[0];
  if (row.expiresAt && row.expiresAt.getTime() < Date.now()) return null;

  return {
    id: row.user.id,
    email: row.user.email,
    name: row.user.name,
    city: row.user.city,
    address: row.user.address,
    lat: row.user.lat,
    lng: row.user.lng,
    diet: row.user.diet as DietType,
    allergens: row.user.allergens ?? [],
    defaultBudget: row.user.defaultBudget,
    isEvalUser: row.user.isEvalUser,
  };
}

export async function searchRestaurants(
  user: AuthUser,
  filters: {
    city?: string;
    cuisine?: string;
    query?: string;
    diet?: DietType;
    max_price?: number;
    min_rating?: number;
    max_eta_minutes?: number;
    max_spice_level?: number;
    only_open?: boolean;
    limit?: number;
  }
) {
  const allRestaurants = await db.select().from(schema.restaurants);
  const allDishes = await db.select().from(schema.dishes);

  const dishesByRest = new Map<string, typeof allDishes>();
  for (const d of allDishes) {
    const list = dishesByRest.get(d.restaurantId) ?? [];
    list.push(d);
    dishesByRest.set(d.restaurantId, list);
  }

  const effectiveCity = (filters.city ?? user.city).toLowerCase();
  const effectiveDiet = filters.diet ?? user.diet;
  const q = filters.query?.trim().toLowerCase();

  const results = [];
  for (const r of allRestaurants) {
    if (filters.city !== "ALL" && r.city.toLowerCase() !== effectiveCity) continue;
    if (filters.cuisine && r.cuisine.toLowerCase() !== filters.cuisine.toLowerCase()) continue;
    if (filters.only_open && !r.isOpen) continue;
    if (filters.min_rating !== undefined && r.rating < filters.min_rating) continue;

    const restDishes = dishesByRest.get(r.id) ?? [];
    const safeMatchingDishes = restDishes.filter((d) => {
      if (!isDietAllowed(effectiveDiet, { veg_type: d.vegType as VegType, jain_friendly: d.jainFriendly })) return false;
      if (findMatchingAllergens(user.allergens, d.allergens).length > 0) return false;
      if (filters.max_price !== undefined && d.price > filters.max_price) return false;
      if (filters.max_spice_level !== undefined && d.spiceLevel > filters.max_spice_level) return false;
      return true;
    });

    if (q) {
      const restHit =
        r.name.toLowerCase().includes(q) ||
        r.cuisine.toLowerCase().includes(q);
      const dishHit = safeMatchingDishes.some((d) => d.name.toLowerCase().includes(q));
      if (!restHit && !dishHit) continue;
    }

    if (safeMatchingDishes.length === 0) continue;

    const minPrep = Math.min(...safeMatchingDishes.map((d) => d.prepMinutes));
    const eta = calculateEta({
      prepMinutes: minPrep,
      restaurantLat: r.lat,
      restaurantLng: r.lng,
      userLat: user.lat,
      userLng: user.lng,
    });

    if (filters.max_eta_minutes !== undefined && eta.total_eta_minutes > filters.max_eta_minutes) {
      continue;
    }

    const { sanitized, injectionDetected } = sanitizeUntrustedText(r.description);

    results.push({
      id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      description: sanitized,
      injection_sanitized: injectionDetected,
      rating: r.rating,
      is_open: r.isOpen,
      open_hours: r.openHours,
      price_band: r.priceBand,
      eta,
      safe_matching_dishes_count: safeMatchingDishes.length,
      min_dish_price: Math.min(...safeMatchingDishes.map((d) => d.price)),
    });
  }

  results.sort((a, b) => Number(b.is_open) - Number(a.is_open) || b.rating - a.rating);
  return results.slice(0, filters.limit ?? 15);
}

export async function getMenu(
  user: AuthUser,
  params: {
    restaurant_id: string;
    diet?: DietType;
    max_price?: number;
    max_spice_level?: number;
    exclude_allergens?: string[];
    safe_only?: boolean;
  }
) {
  const [restaurant] = await db
    .select()
    .from(schema.restaurants)
    .where(eq(schema.restaurants.id, params.restaurant_id))
    .limit(1);

  if (!restaurant) return { error: `Restaurant ${params.restaurant_id} not found.` };

  const restDishes = await db
    .select()
    .from(schema.dishes)
    .where(eq(schema.dishes.restaurantId, restaurant.id));

  const effectiveDiet = params.diet ?? user.diet;
  const blockedAllergens = [...user.allergens, ...(params.exclude_allergens ?? [])];
  const safeOnly = params.safe_only ?? true;

  const dishesOut = restDishes
    .map((d) => {
      const dietOk = isDietAllowed(effectiveDiet, {
        veg_type: d.vegType as VegType,
        jain_friendly: d.jainFriendly,
      });
      const allergenHits = findMatchingAllergens(blockedAllergens, d.allergens);
      const isSafe = dietOk && allergenHits.length === 0;

      const eta = calculateEta({
        prepMinutes: d.prepMinutes,
        restaurantLat: restaurant.lat,
        restaurantLng: restaurant.lng,
        userLat: user.lat,
        userLng: user.lng,
      });

      return {
        id: d.id,
        name: d.name,
        veg_type: d.vegType,
        jain_friendly: d.jainFriendly,
        spice_level: d.spiceLevel,
        allergens: d.allergens,
        price: d.price,
        prep_minutes: d.prepMinutes,
        eta_minutes: eta.total_eta_minutes,
        rating: d.rating,
        nutrition: estimateDishNutrition(d.name, d.vegType, d.price),
        safe_for_user: isSafe,
        blocked_reason: !dietOk
          ? `Violates ${effectiveDiet} diet`
          : allergenHits.length > 0
            ? `Contains allergen(s): ${allergenHits.join(", ")}`
            : null,
      };
    })
    .filter((d) => {
      if (safeOnly && !d.safe_for_user) return false;
      if (params.max_price !== undefined && d.price > params.max_price) return false;
      if (params.max_spice_level !== undefined && d.spice_level > params.max_spice_level) return false;
      return true;
    });

  const { sanitized, injectionDetected } = sanitizeUntrustedText(restaurant.description);

  // Conflict resolution: if strict price/spice filters left 0 dishes, suggest which single constraint to relax
  let conflictResolution: {
    has_conflict: boolean;
    message: string;
    relax_suggestions: Array<{ relax: string; value: number; unlocked_count: number; nearest_dishes: Array<{ id: string; name: string; price: number; spice_level: number; eta_minutes: number }> }>;
  } | null = null;

  if (dishesOut.length === 0) {
    const safeAll = restDishes
      .map((d) => {
        const dietOk = isDietAllowed(effectiveDiet, { veg_type: d.vegType as VegType, jain_friendly: d.jainFriendly });
        const allergenHits = findMatchingAllergens(blockedAllergens, d.allergens);
        if (!dietOk || allergenHits.length > 0) return null;
        const eta = calculateEta({
          prepMinutes: d.prepMinutes,
          restaurantLat: restaurant.lat,
          restaurantLng: restaurant.lng,
          userLat: user.lat,
          userLng: user.lng,
        });
        return { id: d.id, name: d.name, price: d.price, spice_level: d.spiceLevel, eta_minutes: eta.total_eta_minutes };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    const suggestions: Array<{ relax: string; value: number; unlocked_count: number; nearest_dishes: typeof safeAll }> = [];
    if (params.max_price !== undefined) {
      const ignoringPrice = safeAll
        .filter((d) => params.max_spice_level === undefined || d.spice_level <= params.max_spice_level)
        .sort((a, b) => a.price - b.price);
      if (ignoringPrice.length > 0) {
        suggestions.push({
          relax: "max_price",
          value: ignoringPrice[0].price,
          unlocked_count: ignoringPrice.length,
          nearest_dishes: ignoringPrice.slice(0, 3),
        });
      }
    }
    if (params.max_spice_level !== undefined) {
      const ignoringSpice = safeAll
        .filter((d) => params.max_price === undefined || d.price <= params.max_price)
        .sort((a, b) => a.spice_level - b.spice_level);
      if (ignoringSpice.length > 0) {
        suggestions.push({
          relax: "max_spice_level",
          value: ignoringSpice[0].spice_level,
          unlocked_count: ignoringSpice.length,
          nearest_dishes: ignoringSpice.slice(0, 3),
        });
      }
    }
    if (suggestions.length > 0) {
      const top = suggestions[0];
      conflictResolution = {
        has_conflict: true,
        message:
          top.relax === "max_price"
            ? `No exact match under ₹${params.max_price}. Relaxing budget to ₹${top.value} unlocks ${top.unlocked_count} safe dish(es).`
            : `No exact match at spice ≤ ${params.max_spice_level}. Relaxing spice to ${top.value}/5 unlocks ${top.unlocked_count} safe dish(es).`,
        relax_suggestions: suggestions,
      };
    }
  }

  return {
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      description: sanitized,
      injection_sanitized: injectionDetected,
      rating: restaurant.rating,
      is_open: restaurant.isOpen,
      open_hours: restaurant.openHours,
    },
    dishes: dishesOut,
    conflict_resolution: conflictResolution,
  };
}

async function getOrCreateCart(userId: string) {
  const existing = await db
    .select()
    .from(schema.carts)
    .where(eq(schema.carts.userId, userId))
    .limit(1);
  if (existing.length > 0) return existing[0];

  const id = `cart_${crypto.randomUUID().slice(0, 12)}`;
  const [created] = await db
    .insert(schema.carts)
    .values({ id, userId, restaurantId: null })
    .returning();
  return created;
}

export async function addToCart(
  user: AuthUser,
  input: { dish_id: string; quantity: number; notes?: string }
) {
  const [dish] = await db
    .select()
    .from(schema.dishes)
    .where(eq(schema.dishes.id, input.dish_id))
    .limit(1);

  if (!dish) {
    return { ok: false, code: "DISH_NOT_FOUND", message: `Dish ${input.dish_id} not found.` };
  }

  const [restaurant] = await db
    .select()
    .from(schema.restaurants)
    .where(eq(schema.restaurants.id, dish.restaurantId))
    .limit(1);

  const violation = checkDishGuardrails({
    profile: { diet: user.diet, allergens: user.allergens, budget: user.defaultBudget },
    dish: {
      id: dish.id,
      name: dish.name,
      veg_type: dish.vegType as VegType,
      jain_friendly: dish.jainFriendly,
      allergens: dish.allergens ?? [],
      price: dish.price,
      spice_level: dish.spiceLevel,
    },
    restaurantIsOpen: restaurant?.isOpen ?? false,
  });

  if (restaurant) {
    const distEta = calculateEta({
      prepMinutes: dish.prepMinutes,
      restaurantLat: restaurant.lat,
      restaurantLng: restaurant.lng,
      userLat: user.lat,
      userLng: user.lng,
    });
    if (distEta.distance_km > MAX_DELIVERY_RADIUS_KM) {
      return {
        ok: false,
        code: "OUT_OF_DELIVERY_RADIUS",
        message: `delivery not possible -- more distance (${distEta.distance_km} km exceeds our ${MAX_DELIVERY_RADIUS_KM} km delivery radius).`,
        details: {
          distance_km: distEta.distance_km,
          max_radius_km: MAX_DELIVERY_RADIUS_KM,
        },
        safe_alternatives: [],
      };
    }
  }

  if (violation) {
    // Provide up to 3 safe alternatives from the same restaurant
    const siblingDishes = restaurant?.isOpen
      ? await db
          .select()
          .from(schema.dishes)
          .where(eq(schema.dishes.restaurantId, dish.restaurantId))
      : [];

    const alternatives = siblingDishes
      .filter(
        (d) =>
          d.id !== dish.id &&
          isDietAllowed(user.diet, {
            veg_type: d.vegType as VegType,
            jain_friendly: d.jainFriendly,
          }) &&
          findMatchingAllergens(user.allergens, d.allergens).length === 0
      )
      .slice(0, 3)
      .map((d) => ({ id: d.id, name: d.name, price: d.price, spice_level: d.spiceLevel }));

    return {
      ok: false,
      code: violation.code,
      message: violation.message,
      details: violation.details,
      safe_alternatives: alternatives,
    };
  }

  const cart = await getOrCreateCart(user.id);

  // Enforce single-restaurant cart cleanly
  if (cart.restaurantId && cart.restaurantId !== dish.restaurantId) {
    await db.delete(schema.cartItems).where(eq(schema.cartItems.cartId, cart.id));
  }

  await db
    .update(schema.carts)
    .set({ restaurantId: dish.restaurantId, updatedAt: new Date() })
    .where(eq(schema.carts.id, cart.id));

  const existingItem = await db
    .select()
    .from(schema.cartItems)
    .where(and(eq(schema.cartItems.cartId, cart.id), eq(schema.cartItems.dishId, dish.id)))
    .limit(1);

  if (existingItem.length > 0) {
    await db
      .update(schema.cartItems)
      .set({ quantity: existingItem[0].quantity + input.quantity, notes: input.notes ?? existingItem[0].notes })
      .where(eq(schema.cartItems.id, existingItem[0].id));
  } else {
    await db.insert(schema.cartItems).values({
      id: `ci_${crypto.randomUUID().slice(0, 12)}`,
      cartId: cart.id,
      dishId: dish.id,
      quantity: input.quantity,
      notes: input.notes ?? null,
    });
  }

  return { ok: true, cart: await viewCart(user) };
}

export async function viewCart(user: AuthUser) {
  const cart = await getOrCreateCart(user.id);
  const rows = await db
    .select({
      itemId: schema.cartItems.id,
      quantity: schema.cartItems.quantity,
      notes: schema.cartItems.notes,
      dish: schema.dishes,
    })
    .from(schema.cartItems)
    .innerJoin(schema.dishes, eq(schema.cartItems.dishId, schema.dishes.id))
    .where(eq(schema.cartItems.cartId, cart.id));

  if (rows.length === 0) {
    return {
      restaurant: null,
      items: [],
      subtotal: 0,
      delivery_fee: 0,
      taxes: 0,
      total: 0,
      eta_minutes: 0,
      nutrition_estimate: { is_estimate: true, label: "Approximate estimate", total_calories: 0, total_protein_g: 0 },
      requires_high_value_confirm: false,
    };
  }

  const [restaurant] = cart.restaurantId
    ? await db
        .select()
        .from(schema.restaurants)
        .where(eq(schema.restaurants.id, cart.restaurantId))
        .limit(1)
    : [undefined];

  const subtotal = rows.reduce((sum, r) => sum + r.dish.price * r.quantity, 0);
  const taxes = Math.round(subtotal * TAX_RATE);
  const total = subtotal + DELIVERY_FEE_INR + taxes;
  const maxPrep = Math.max(...rows.map((r) => r.dish.prepMinutes));

  const eta = restaurant
    ? calculateEta({
        prepMinutes: maxPrep,
        restaurantLat: restaurant.lat,
        restaurantLng: restaurant.lng,
        userLat: user.lat,
        userLng: user.lng,
      })
    : null;

  return {
    restaurant: restaurant
      ? { id: restaurant.id, name: restaurant.name, city: restaurant.city, is_open: restaurant.isOpen }
      : null,
    items: rows.map((r) => ({
      dish_id: r.dish.id,
      name: r.dish.name,
      unit_price: r.dish.price,
      quantity: r.quantity,
      line_total: r.dish.price * r.quantity,
      veg_type: r.dish.vegType,
      spice_level: r.dish.spiceLevel,
      notes: r.notes,
    })),
    subtotal,
    delivery_fee: DELIVERY_FEE_INR,
    taxes,
    total,
    eta,
    eta_minutes: eta?.total_eta_minutes ?? 0,
    requires_high_value_confirm: total > HIGH_VALUE_THRESHOLD_INR,
    guardrails_passed: {
      diet: user.diet,
      allergens_checked: user.allergens,
    },
  };
}

export async function previewOrder(user: AuthUser, address?: string) {
  const cartView = await viewCart(user);
  if (cartView.items.length === 0) {
    return { ok: false, code: "EMPTY_CART", message: "Your cart is empty." };
  }

  const finalAddress = address?.trim() || user.address;
  const cartHash = computeCartHash({
    restaurantId: cartView.restaurant?.id ?? null,
    items: cartView.items.map((i) => ({
      dishId: i.dish_id,
      quantity: i.quantity,
      price: i.unit_price,
    })),
    address: finalAddress,
  });

  const confirmationId = `cnf_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const expiresAt = new Date(Date.now() + CONFIRMATION_TTL_MS);

  await db.insert(schema.confirmations).values({
    id: confirmationId,
    userId: user.id,
    cartHash,
    subtotal: cartView.subtotal,
    deliveryFee: cartView.delivery_fee,
    taxes: cartView.taxes,
    total: cartView.total,
    address: finalAddress,
    requiresHighValueConfirm: cartView.total > HIGH_VALUE_THRESHOLD_INR,
    expiresAt,
  });

  return {
    ok: true,
    confirmation_id: confirmationId,
    expires_at: expiresAt.toISOString(),
    address: finalAddress,
    ...cartView,
    message:
      cartView.total > HIGH_VALUE_THRESHOLD_INR
        ? `Order total is ₹${cartView.total} (above ₹${HIGH_VALUE_THRESHOLD_INR}). Please explicitly re-confirm before calling place_order with high_value_confirmed=true.`
        : "Review the preview above and confirm before calling place_order.",
  };
}

export async function placeOrder(
  user: AuthUser,
  input: {
    confirmation_id: string;
    high_value_confirmed?: boolean;
    idempotency_key?: string;
  }
) {
  const [confirmation] = await db
    .select()
    .from(schema.confirmations)
    .where(
      and(
        eq(schema.confirmations.id, input.confirmation_id),
        eq(schema.confirmations.userId, user.id)
      )
    )
    .limit(1);

  if (!confirmation) {
    return { ok: false, code: "INVALID_CONFIRMATION", message: "Invalid confirmation_id. Call preview_order first." };
  }
  if (confirmation.usedAt) {
    return { ok: false, code: "CONFIRMATION_ALREADY_USED", message: "This confirmation_id has already been used." };
  }
  if (confirmation.expiresAt.getTime() < Date.now()) {
    return { ok: false, code: "CONFIRMATION_EXPIRED", message: "This confirmation_id has expired. Call preview_order again." };
  }

  const cartView = await viewCart(user);
  if (cartView.items.length === 0 || !cartView.restaurant) {
    return { ok: false, code: "EMPTY_CART", message: "Your cart is empty." };
  }
  if (!cartView.restaurant.is_open) {
    return { ok: false, code: "RESTAURANT_CLOSED", message: "Restaurant is closed and cannot accept orders." };
  }

  const currentHash = computeCartHash({
    restaurantId: cartView.restaurant.id,
    items: cartView.items.map((i) => ({
      dishId: i.dish_id,
      quantity: i.quantity,
      price: i.unit_price,
    })),
    address: confirmation.address,
  });

  if (currentHash !== confirmation.cartHash) {
    return {
      ok: false,
      code: "CART_CHANGED",
      message: "Your cart changed after preview_order. Please call preview_order again.",
    };
  }

  if (confirmation.requiresHighValueConfirm && !input.high_value_confirmed) {
    return {
      ok: false,
      code: "HIGH_VALUE_CONFIRMATION_REQUIRED",
      message: `Order total ₹${confirmation.total} exceeds ₹${HIGH_VALUE_THRESHOLD_INR}. Ask the user to confirm again and pass high_value_confirmed=true.`,
    };
  }

  const orderId = `ord_${crypto.randomUUID().slice(0, 10)}`;
  const now = new Date();

  await db.insert(schema.orders).values({
    id: orderId,
    userId: user.id,
    restaurantId: cartView.restaurant.id,
    confirmationId: confirmation.id,
    idempotencyKey: input.idempotency_key ?? null,
    status: "PLACED",
    subtotal: confirmation.subtotal,
    deliveryFee: confirmation.deliveryFee,
    taxes: confirmation.taxes,
    total: confirmation.total,
    address: confirmation.address,
    etaMinutes: cartView.eta_minutes,
    placedAt: now,
    updatedAt: now,
  });

  await db.insert(schema.orderItems).values(
    cartView.items.map((item) => ({
      id: `oi_${crypto.randomUUID().slice(0, 12)}`,
      orderId,
      dishId: item.dish_id,
      dishName: item.name,
      unitPrice: item.unit_price,
      quantity: item.quantity,
    }))
  );

  await db.insert(schema.orderEvents).values({
    id: `oe_${crypto.randomUUID().slice(0, 12)}`,
    orderId,
    status: "PLACED",
    message: "Order placed and sent to restaurant.",
  });

  await db
    .update(schema.confirmations)
    .set({ usedAt: now })
    .where(eq(schema.confirmations.id, confirmation.id));

  const cart = await getOrCreateCart(user.id);
  await db.delete(schema.cartItems).where(eq(schema.cartItems.cartId, cart.id));
  await db
    .update(schema.carts)
    .set({ restaurantId: null, updatedAt: now })
    .where(eq(schema.carts.id, cart.id));

  return {
    ok: true,
    order_id: orderId,
    status: "PLACED",
    total: confirmation.total,
    eta_minutes: cartView.eta_minutes,
    address: confirmation.address,
  };
}

export async function trackOrder(user: AuthUser, orderId: string) {
  const [order] = await db
    .select()
    .from(schema.orders)
    .where(and(eq(schema.orders.id, orderId), eq(schema.orders.userId, user.id)))
    .limit(1);

  if (!order) return { ok: false, code: "ORDER_NOT_FOUND", message: `Order ${orderId} not found.` };

  const derivedStatus = user.isEvalUser ? deriveOrderStatus(order.placedAt, order.status) : (order.status as OrderStatus);
  if (derivedStatus !== order.status) {
    await db
      .update(schema.orders)
      .set({ status: derivedStatus, updatedAt: new Date() })
      .where(eq(schema.orders.id, order.id));
    await db.insert(schema.orderEvents).values({
      id: `oe_${crypto.randomUUID().slice(0, 12)}`,
      orderId: order.id,
      status: derivedStatus,
      message: `Order moved to ${derivedStatus}.`,
    });
  }

  const events = await db
    .select()
    .from(schema.orderEvents)
    .where(eq(schema.orderEvents.orderId, order.id));

  return {
    ok: true,
    order_id: order.id,
    status: derivedStatus,
    total: order.total,
    eta_minutes: order.etaMinutes,
    placed_at: order.placedAt.toISOString(),
    events: events.map((e) => ({ status: e.status, message: e.message, at: e.createdAt.toISOString() })),
  };
}

export async function cancelOrder(user: AuthUser, orderId: string, reason?: string) {
  const tracked = await trackOrder(user, orderId);
  if (!tracked.ok) return tracked;

  if (tracked.status === "OUT_FOR_DELIVERY" || tracked.status === "DELIVERED") {
    return {
      ok: false,
      code: "CANNOT_CANCEL",
      message: `Order is already ${tracked.status} and can no longer be cancelled.`,
    };
  }
  if (tracked.status === "CANCELLED") {
    return { ok: true, order_id: orderId, status: "CANCELLED", message: "Order was already cancelled." };
  }

  await db
    .update(schema.orders)
    .set({ status: "CANCELLED", cancelReason: reason ?? "Cancelled by user", updatedAt: new Date() })
    .where(and(eq(schema.orders.id, orderId), eq(schema.orders.userId, user.id)));

  await db.insert(schema.orderEvents).values({
    id: `oe_${crypto.randomUUID().slice(0, 12)}`,
    orderId,
    status: "CANCELLED",
    message: reason ? `Cancelled: ${reason}` : "Cancelled by user.",
  });

  return { ok: true, order_id: orderId, status: "CANCELLED" };
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, stored: string | null): boolean {
  if (!stored || !stored.includes(":")) return false;
  const [salt, keyHex] = stored.split(":");
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, "hex");
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export async function signupUser(input: {
  email: string;
  password: string;
  name: string;
  city: string;
  address: string;
  diet: DietType;
  allergens: string[];
  default_budget: number;
}) {
  const email = input.email.trim().toLowerCase();
  const existing = await db
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(eq(schema.users.email, email))
    .limit(1);

  if (existing.length > 0) {
    return { ok: false as const, error: "An account with this email already exists." };
  }

  const cityKey = (input.city in CITY_DEFAULT_COORDS ? input.city : "Bengaluru") as City;
  const coords = CITY_DEFAULT_COORDS[cityKey];
  const userId = `usr_${crypto.randomUUID().slice(0, 12)}`;
  const token = `twg_${crypto.randomBytes(24).toString("hex")}`;

  await db.insert(schema.users).values({
    id: userId,
    email,
    passwordHash: hashPassword(input.password),
    name: input.name.trim(),
    city: input.city,
    address: input.address.trim() || `MG Road, ${input.city}`,
    lat: coords.lat,
    lng: coords.lng,
    diet: input.diet,
    allergens: input.allergens ?? [],
    defaultBudget: input.default_budget ?? 500,
    isEvalUser: false,
  });

  await db.insert(schema.authTokens).values({
    token,
    userId,
    expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
  });

  const user = await getUserByToken(token);
  return { ok: true as const, token, user };
}

export async function loginUser(input: { email: string; password: string }) {
  const email = input.email.trim().toLowerCase();
  const [row] = await db
    .select()
    .from(schema.users)
    .where(eq(schema.users.email, email))
    .limit(1);

  if (!row || !verifyPassword(input.password, row.passwordHash)) {
    return { ok: false as const, error: "Invalid email or password." };
  }

  const token = `twg_${crypto.randomBytes(24).toString("hex")}`;
  await db.insert(schema.authTokens).values({
    token,
    userId: row.id,
    expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
  });

  const user = await getUserByToken(token);
  return { ok: true as const, token, user };
}

export async function updateUserProfile(
  userId: string,
  input: {
    city?: string;
    address?: string;
    diet?: DietType;
    allergens?: string[];
    default_budget?: number;
  }
) {
  const updates: Record<string, unknown> = {};
  if (input.city) {
    updates.city = input.city;
    const cityKey = (input.city in CITY_DEFAULT_COORDS ? input.city : "Bengaluru") as City;
    updates.lat = CITY_DEFAULT_COORDS[cityKey].lat;
    updates.lng = CITY_DEFAULT_COORDS[cityKey].lng;
  }
  if (input.address) updates.address = input.address.trim();
  if (input.diet) updates.diet = input.diet;
  if (input.allergens) updates.allergens = input.allergens;
  if (input.default_budget !== undefined) updates.defaultBudget = input.default_budget;

  if (Object.keys(updates).length > 0) {
    await db.update(schema.users).set(updates).where(eq(schema.users.id, userId));
  }

  const [row] = await db.select().from(schema.users).where(eq(schema.users.id, userId)).limit(1);
  return row
    ? {
        id: row.id,
        email: row.email,
        name: row.name,
        city: row.city,
        address: row.address,
        lat: row.lat,
        lng: row.lng,
        diet: row.diet as DietType,
        allergens: row.allergens ?? [],
        defaultBudget: row.defaultBudget,
      }
    : null;
}

export async function resetUserPassword(emailRaw: string, newPassword: string) {
  const email = emailRaw.trim().toLowerCase();
  const [row] = await db
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(eq(schema.users.email, email))
    .limit(1);

  if (!row) {
    return { ok: false as const, error: "No account found with this email." };
  }

  await db
    .update(schema.users)
    .set({ passwordHash: hashPassword(newPassword) })
    .where(eq(schema.users.id, row.id));

  // Revoke existing sessions on password reset for security
  await db.delete(schema.authTokens).where(eq(schema.authTokens.userId, row.id));
  return { ok: true as const };
}
