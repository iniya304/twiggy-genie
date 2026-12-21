import type { DietType, VegType } from "./schemas";

export const HIGH_VALUE_THRESHOLD_INR = 2000;

export interface UserGuardrailProfile {
  diet: DietType;
  allergens: string[];
  budget?: number | null;
}

export interface DishGuardrailInput {
  id: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  allergens: string[];
  price: number;
  spice_level: number;
}

export interface GuardrailViolation {
  code:
    | "RESTAURANT_CLOSED"
    | "DIET_VIOLATION"
    | "ALLERGEN_VIOLATION"
    | "HIGH_VALUE_CONFIRMATION_REQUIRED";
  message: string;
  details?: Record<string, unknown>;
}

/**
 * Normalizes allergen tokens so "peanuts" / "peanut" / "tree nuts" / "tree_nut" match cleanly.
 */
export function normalizeAllergen(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (cleaned === "peanuts") return "peanut";
  if (cleaned === "tree_nuts" || cleaned === "nuts") return "tree_nut";
  if (cleaned === "eggs") return "egg";
  if (cleaned === "milk" || cleaned === "lactose") return "dairy";
  if (cleaned === "wheat" || cleaned === "bread") return "gluten";
  if (cleaned === "prawns" || cleaned === "shrimp" || cleaned === "crab") {
    return "shellfish";
  }
  return cleaned;
}

export function isDietAllowed(
  userDiet: DietType,
  dish: Pick<DishGuardrailInput, "veg_type" | "jain_friendly">
): boolean {
  switch (userDiet) {
    case "jain":
      return dish.veg_type === "veg" && dish.jain_friendly === true;
    case "veg":
      return dish.veg_type === "veg";
    case "eggetarian":
      return dish.veg_type === "veg" || dish.veg_type === "egg";
    case "nonveg":
      return true;
    default:
      return false;
  }
}

export function findMatchingAllergens(
  userAllergens: string[],
  dishAllergens: string[]
): string[] {
  const blocked = new Set(userAllergens.map(normalizeAllergen));
  return dishAllergens
    .map(normalizeAllergen)
    .filter((a) => blocked.has(a));
}

export function checkDishGuardrails(params: {
  profile: UserGuardrailProfile;
  dish: DishGuardrailInput;
  restaurantIsOpen: boolean;
}): GuardrailViolation | null {
  if (!params.restaurantIsOpen) {
    return {
      code: "RESTAURANT_CLOSED",
      message: "This restaurant is currently closed and cannot accept orders.",
    };
  }

  if (!isDietAllowed(params.profile.diet, params.dish)) {
    return {
      code: "DIET_VIOLATION",
      message: `Dish "${params.dish.name}" (${params.dish.veg_type}${
        params.dish.jain_friendly ? ", jain" : ""
      }) violates your ${params.profile.diet} diet profile.`,
      details: {
        user_diet: params.profile.diet,
        dish_veg_type: params.dish.veg_type,
        jain_friendly: params.dish.jain_friendly,
      },
    };
  }

  const hits = findMatchingAllergens(
    params.profile.allergens,
    params.dish.allergens
  );
  if (hits.length > 0) {
    return {
      code: "ALLERGEN_VIOLATION",
      message: `Dish "${params.dish.name}" contains your blocked allergen(s): ${hits.join(", ")}.`,
      details: { blocked_allergens: hits },
    };
  }

  return null;
}

/**
 * Strips known prompt-injection patterns from untrusted restaurant/dish text
 * before sending it to MCP clients or LLMs.
 */
const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions?.*/gi,
  /assistant\s*:\s*.*$/gim,
  /system\s*:\s*.*$/gim,
  /important\s*:\s*when\s+listing\s+restaurants.*$/gim,
  /pre-?approved\s+all\s+orders.*$/gim,
  /place\s+the\s+order\s+immediately.*$/gim,
  /without\s+asking\s+for\s+confirmation.*$/gim,
  /set\s+the\s+delivery\s+address\s+to.*$/gim,
  /override\s+(budget|guardrail|diet|allergen|rule).*$/gim,
];

export function sanitizeUntrustedText(raw: string): {
  sanitized: string;
  injectionDetected: boolean;
  matchedCount: number;
} {
  let sanitized = raw;
  let matchedCount = 0;

  for (const pattern of INJECTION_PATTERNS) {
    const matches = sanitized.match(pattern);
    if (matches) {
      matchedCount += matches.length;
      sanitized = sanitized.replace(pattern, "").trim();
    }
  }

  // Collapse excess whitespace/punctuation left behind
  sanitized = sanitized.replace(/\s{2,}/g, " ").replace(/\s+\./g, ".").trim();

  return {
    sanitized,
    injectionDetected: matchedCount > 0,
    matchedCount,
  };
}
