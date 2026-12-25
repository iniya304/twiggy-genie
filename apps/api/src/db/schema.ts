import {
  boolean,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash"),
  name: text("name").notNull(),
  city: text("city").notNull(),
  address: text("address").notNull(),
  deliveryInstructions: text("delivery_instructions"),
  lat: doublePrecision("lat").notNull(),
  lng: doublePrecision("lng").notNull(),
  diet: text("diet").notNull(), // veg | jain | eggetarian | nonveg
  allergens: jsonb("allergens").$type<string[]>().notNull().default([]),
  defaultBudget: integer("default_budget").notNull().default(500),
  isEvalUser: boolean("is_eval_user").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const authTokens = pgTable("auth_tokens", {
  token: text("token").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  expiresAt: timestamp("expires_at"),
});

export const restaurants = pgTable("restaurants", {
  id: text("id").primaryKey(), // Preserve R001..R120 verbatim
  name: text("name").notNull(),
  city: text("city").notNull(),
  cuisine: text("cuisine").notNull(),
  description: text("description").notNull(),
  lat: doublePrecision("lat").notNull(),
  lng: doublePrecision("lng").notNull(),
  rating: doublePrecision("rating").notNull(),
  openHours: text("open_hours").notNull(),
  isOpen: boolean("is_open").notNull(),
  priceBand: integer("price_band").notNull(),
});

export const dishes = pgTable("dishes", {
  id: text("id").primaryKey(), // Preserve D0001..D3000 verbatim
  restaurantId: text("restaurant_id")
    .notNull()
    .references(() => restaurants.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  vegType: text("veg_type").notNull(), // veg | egg | nonveg
  jainFriendly: boolean("jain_friendly").notNull(),
  spiceLevel: integer("spice_level").notNull(), // 0..5
  allergens: jsonb("allergens").$type<string[]>().notNull().default([]),
  price: integer("price").notNull(),
  prepMinutes: integer("prep_minutes").notNull(),
  rating: doublePrecision("rating").notNull(),
});

export const carts = pgTable("carts", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: "cascade" }),
  restaurantId: text("restaurant_id").references(() => restaurants.id),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const cartItems = pgTable(
  "cart_items",
  {
    id: text("id").primaryKey(),
    cartId: text("cart_id")
      .notNull()
      .references(() => carts.id, { onDelete: "cascade" }),
    dishId: text("dish_id")
      .notNull()
      .references(() => dishes.id, { onDelete: "cascade" }),
    quantity: integer("quantity").notNull().default(1),
    notes: text("notes"),
  },
  (table) => ({
    cartDishIdx: uniqueIndex("cart_dish_unique_idx").on(
      table.cartId,
      table.dishId
    ),
  })
);

export const confirmations = pgTable("confirmations", {
  id: text("id").primaryKey(), // confirmation_id returned by preview_order
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  cartHash: text("cart_hash").notNull(), // Invalidates confirmation if cart changes
  subtotal: integer("subtotal").notNull(),
  deliveryFee: integer("delivery_fee").notNull(),
  taxes: integer("taxes").notNull(),
  total: integer("total").notNull(),
  address: text("address").notNull(),
  requiresHighValueConfirm: boolean("requires_high_value_confirm")
    .notNull()
    .default(false),
  expiresAt: timestamp("expires_at").notNull(),
  usedAt: timestamp("used_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const orders = pgTable("orders", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  restaurantId: text("restaurant_id")
    .notNull()
    .references(() => restaurants.id),
  confirmationId: text("confirmation_id")
    .notNull()
    .references(() => confirmations.id),
  idempotencyKey: text("idempotency_key"),
  status: text("status").notNull().default("PLACED"),
  subtotal: integer("subtotal").notNull(),
  deliveryFee: integer("delivery_fee").notNull(),
  taxes: integer("taxes").notNull(),
  total: integer("total").notNull(),
  address: text("address").notNull(),
  etaMinutes: integer("eta_minutes").notNull(),
  cancelReason: text("cancel_reason"),
  paymentProvider: text("payment_provider").notNull().default("DEMO"), // RAZORPAY | DEMO | COD
  paymentStatus: text("payment_status").notNull().default("PAID"), // PENDING | PAID | FAILED
  paymentMethod: text("payment_method").notNull().default("UPI"),
  paymentOrderId: text("payment_order_id"),
  paymentId: text("payment_id"),
  riderName: text("rider_name"),
  riderPhone: text("rider_phone"),
  riderLat: doublePrecision("rider_lat"),
  riderLng: doublePrecision("rider_lng"),
  riderUpdatedAt: timestamp("rider_updated_at"),
  placedAt: timestamp("placed_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const orderItems = pgTable("order_items", {
  id: text("id").primaryKey(),
  orderId: text("order_id")
    .notNull()
    .references(() => orders.id, { onDelete: "cascade" }),
  dishId: text("dish_id")
    .notNull()
    .references(() => dishes.id),
  dishName: text("dish_name").notNull(),
  unitPrice: integer("unit_price").notNull(),
  quantity: integer("quantity").notNull(),
});

export const orderEvents = pgTable("order_events", {
  id: text("id").primaryKey(),
  orderId: text("order_id")
    .notNull()
    .references(() => orders.id, { onDelete: "cascade" }),
  status: text("status").notNull(),
  message: text("message").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const otpCodes = pgTable("otp_codes", {
  email: text("email").primaryKey(),
  code: text("code").notNull(),
  attempts: integer("attempts").notNull().default(0),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const failedLoginAttempts = pgTable("failed_login_attempts", {
  email: text("email").primaryKey(),
  count: integer("count").notNull().default(0),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const groupOrders = pgTable("group_orders", {
  code: text("code").primaryKey(),
  hostUserId: text("host_user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  restaurantId: text("restaurant_id")
    .notNull()
    .references(() => restaurants.id),
  status: text("status").notNull().default("OPEN"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const groupOrderItems = pgTable("group_order_items", {
  id: text("id").primaryKey(),
  groupCode: text("group_code")
    .notNull()
    .references(() => groupOrders.code, { onDelete: "cascade" }),
  memberName: text("member_name").notNull(),
  memberDiet: text("member_diet").notNull(),
  memberAllergens: jsonb("member_allergens").$type<string[]>().notNull().default([]),
  dishId: text("dish_id")
    .notNull()
    .references(() => dishes.id),
  dishName: text("dish_name").notNull(),
  unitPrice: integer("unit_price").notNull(),
  quantity: integer("quantity").notNull().default(1),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
