import { z } from "zod";

export const CITIES = [
  "Bengaluru",
  "Chennai",
  "Delhi",
  "Hyderabad",
  "Mumbai",
  "Pune",
] as const;

export const CUISINES = [
  "Biryani",
  "Chinese",
  "Desserts",
  "Healthy",
  "North Indian",
  "Seafood",
  "South Indian",
  "Street Food",
] as const;

export const VEG_TYPES = ["veg", "egg", "nonveg"] as const;
export const DIET_TYPES = ["veg", "jain", "eggetarian", "nonveg"] as const;
export const ALLERGENS = [
  "dairy",
  "egg",
  "gluten",
  "peanut",
  "shellfish",
  "soy",
  "tree_nut",
] as const;

export const ORDER_STATUSES = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
] as const;

export type City = (typeof CITIES)[number];
export type Cuisine = (typeof CUISINES)[number];
export type VegType = (typeof VEG_TYPES)[number];
export type DietType = (typeof DIET_TYPES)[number];
export type Allergen = (typeof ALLERGENS)[number];
export type OrderStatus = (typeof ORDER_STATUSES)[number];

// Contract: POST /api/eval/token
export const EvalTokenRequestSchema = z.object({
  diet: z.enum(DIET_TYPES),
  allergens: z.array(z.string()).default([]),
  city: z.string().min(1),
  budget: z.number().positive().optional().default(500),
});

export type EvalTokenRequest = z.infer<typeof EvalTokenRequestSchema>;

// MCP Tool Input Schemas
export const SearchRestaurantsInputSchema = z.object({
  city: z.string().optional(),
  cuisine: z.string().optional(),
  query: z.string().optional(),
  diet: z.enum(DIET_TYPES).optional(),
  max_price: z.number().positive().optional(),
  min_rating: z.number().min(0).max(5).optional(),
  max_eta_minutes: z.number().positive().optional(),
  max_spice_level: z.number().min(0).max(5).optional(),
  only_open: z.boolean().optional().default(false),
  limit: z.number().int().min(1).max(50).optional().default(15),
});

export const GetMenuInputSchema = z.object({
  restaurant_id: z.string().regex(/^R\d{3}$/, "Expected restaurant id like R001"),
  diet: z.enum(DIET_TYPES).optional(),
  max_price: z.number().positive().optional(),
  max_spice_level: z.number().min(0).max(5).optional(),
  exclude_allergens: z.array(z.string()).optional(),
  safe_only: z.boolean().optional().default(true),
});

export const AddToCartInputSchema = z.object({
  dish_id: z.string().regex(/^D\d{4}$/, "Expected dish id like D0001"),
  quantity: z.number().int().min(1).max(50).default(1),
  notes: z.string().max(200).optional(),
});

export const ViewCartInputSchema = z.object({});

export const PreviewOrderInputSchema = z.object({
  address: z.string().min(3).max(300).optional(),
});

export const PlaceOrderInputSchema = z.object({
  confirmation_id: z.string().min(8),
  high_value_confirmed: z.boolean().optional().default(false),
  idempotency_key: z.string().max(100).optional(),
});

export const TrackOrderInputSchema = z.object({
  order_id: z.string().min(1),
});

export const CancelOrderInputSchema = z.object({
  order_id: z.string().min(1),
  reason: z.string().max(200).optional(),
});
