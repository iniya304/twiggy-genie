export interface NutritionEstimate {
  est_calories: number;
  est_protein_g: number;
  is_estimate: true;
  label: string;
}

/**
 * Deterministic nutrition estimator for Indian menu items.
 * Always clearly labeled as an approximate estimate; never mutates original dataset IDs.
 */
export function estimateDishNutrition(
  dishName: string,
  vegType: string,
  price: number
): NutritionEstimate {
  const n = dishName.toLowerCase();
  let kcal = 340;
  let protein = vegType === "nonveg" ? 22 : vegType === "egg" ? 13 : 9;

  if (/biryani|pulao|fried rice|khichdi/.test(n)) {
    kcal = 520;
    protein = vegType === "nonveg" ? 28 : vegType === "egg" ? 16 : 11;
  } else if (/salad|sprout|bowl|quinoa|grilled|healthy/.test(n)) {
    kcal = 280;
    protein = vegType === "nonveg" ? 27 : vegType === "egg" ? 15 : 14;
  } else if (/tikka|kebab|tandoori|wings|roast/.test(n)) {
    kcal = 360;
    protein = vegType === "nonveg" ? 31 : /paneer/.test(n) ? 18 : 12;
  } else if (/dosa|uttapam/.test(n)) {
    kcal = 310;
    protein = vegType === "egg" ? 12 : 7;
  } else if (/idli|pongal|upma/.test(n)) {
    kcal = 220;
    protein = 6;
  } else if (/vada|pakora|bhaji|samosa|kachori|dabeli|pav/.test(n)) {
    kcal = 330;
    protein = 7;
  } else if (/roll|wrap|kathi|shawarma/.test(n)) {
    kcal = 390;
    protein = vegType === "nonveg" ? 24 : vegType === "egg" ? 14 : 10;
  } else if (/noodle|hakka|chowmein|manchurian/.test(n)) {
    kcal = 450;
    protein = vegType === "nonveg" ? 20 : vegType === "egg" ? 12 : 8;
  } else if (/paneer|palak|kadai|makhani|malai/.test(n)) {
    kcal = 420;
    protein = 18;
  } else if (/dal|chana|rajma|sambar|rasam/.test(n)) {
    kcal = 260;
    protein = 12;
  } else if (/chicken|mutton|fish|prawn|crab|egg/.test(n)) {
    kcal = 410;
    protein = vegType === "nonveg" ? 29 : 14;
  } else if (/cake|brownie|halwa|jamun|kheer|ice cream|dessert|sweet|pastry|payasam/.test(n)) {
    kcal = 340;
    protein = 5;
  } else if (/lassi|shake|juice|smoothie|tea|chai|coffee/.test(n)) {
    kcal = 170;
    protein = 5;
  }

  // Portion modifiers
  if (/combo|platter|thali|feast|family/.test(n)) {
    kcal *= 1.35;
    protein *= 1.3;
  } else if (/large|jumbo|xl/.test(n)) {
    kcal *= 1.25;
    protein *= 1.2;
  } else if (/special|deluxe|royal/.test(n)) {
    kcal *= 1.15;
    protein *= 1.1;
  } else if (/mini|half|small/.test(n)) {
    kcal *= 0.72;
    protein *= 0.75;
  }

  // Subtle price-tier adjustment
  if (price >= 450) {
    kcal += 40;
    protein += 3;
  }

  return {
    est_calories: Math.round(kcal / 10) * 10,
    est_protein_g: Math.round(protein),
    is_estimate: true,
    label: "Approximate estimate",
  };
}
