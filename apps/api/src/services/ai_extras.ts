import { checkDishGuardrails, type DietType } from "../../../../packages/shared/src";
import { estimateDishNutrition } from "./nutrition";

export interface GroupMemberInput {
  name: string;
  diet: DietType;
  allergens: string[];
}

export interface DishRow {
  id: string;
  name: string;
  vegType: string;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  price: number;
  prepMinutes: number;
  rating: number;
}

export interface GroupAiPick {
  member_name: string;
  diet: DietType;
  allergens: string[];
  dish_id: string;
  dish_name: string;
  price: number;
  reason: string;
  est_protein_g: number;
  est_calories: number;
}

export type OptimizeGoal = "protein" | "budget" | "faster";

export interface CartSwapSuggestion {
  from_dish_id: string;
  from_dish_name: string;
  from_price: number;
  to_dish_id: string;
  to_dish_name: string;
  to_price: number;
  quantity: number;
  price_delta: number;
  protein_delta_g: number;
  eta_delta_min: number;
  reason: string;
}

async function callGeminiJson(prompt: string): Promise<any | null> {
  const apiKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim();
  if (!apiKey) return null;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(apiKey)}`;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(9000),
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.3,
          responseMimeType: "application/json",
        },
      }),
    });
    if (!res.ok) return null;
    const data: any = await res.json();
    const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function isSafeForProfile(dish: DishRow, diet: DietType, allergens: string[]): boolean {
  return !checkDishGuardrails({
    profile: { diet, allergens },
    restaurantIsOpen: true,
    dish: {
      id: dish.id,
      name: dish.name,
      veg_type: dish.vegType as any,
      jain_friendly: dish.jainFriendly,
      spice_level: dish.spiceLevel,
      allergens: dish.allergens ?? [],
      price: dish.price,
    },
  });
}

export async function recommendGroupPicks(
  restaurantName: string,
  dishes: DishRow[],
  members: GroupMemberInput[],
  budgetPerPerson: number
): Promise<{ source: "gemini" | "fallback"; picks: GroupAiPick[]; skipped: string[] }> {
  const safeByMember = new Map<string, DishRow[]>();
  const skipped: string[] = [];

  for (const m of members) {
    const allSafe = dishes.filter((d) => isSafeForProfile(d, m.diet, m.allergens));
    if (allSafe.length === 0) {
      skipped.push(m.name);
      continue;
    }
    const underBudget = allSafe.filter((d) => d.price <= budgetPerPerson);
    const pool = (underBudget.length > 0 ? underBudget : allSafe)
      .sort((a, b) => b.rating - a.rating || a.price - b.price)
      .slice(0, 12);
    safeByMember.set(m.name, pool);
  }

  const eligibleMembers = members.filter((m) => safeByMember.has(m.name));
  if (eligibleMembers.length === 0) {
    return { source: "fallback", picks: [], skipped };
  }

  const prompt = `You are Twiggy Genie's Group Meal Picker for "${restaurantName}".
Budget per person: ₹${budgetPerPerson}.
Pick EXACTLY ONE dish per friend from that friend's pre-verified SAFE candidate list below. Try to keep variety across the table.
Return ONLY valid JSON: { "picks": [ { "member_name": "...", "dish_id": "...", "reason": "short 1-line reason" } ] }.

Friends and their safe candidates:
${eligibleMembers
  .map((m) => {
    const pool = safeByMember.get(m.name)!;
    const items = pool
      .map((d) => `${d.id}: ${d.name} (₹${d.price}, ${d.vegType}, ★${d.rating}, ${d.prepMinutes}m)`)
      .join(" | ");
    return `- ${m.name} (${m.diet}${m.allergens.length ? `, avoid: ${m.allergens.join("/")}` : ""}): ${items}`;
  })
  .join("\n")}`;

  const aiJson = await callGeminiJson(prompt);
  const aiList: Array<{ member_name?: string; dish_id?: string; reason?: string }> =
    Array.isArray(aiJson?.picks) ? aiJson.picks : [];

  const dishById = new Map(dishes.map((d) => [d.id, d]));
  const usedDishIds = new Set<string>();
  const picks: GroupAiPick[] = [];
  let usedGemini = false;

  for (const m of eligibleMembers) {
    const pool = safeByMember.get(m.name)!;
    const aiMatch = aiList.find(
      (p) => String(p.member_name ?? "").toLowerCase() === m.name.toLowerCase()
    );
    let chosen: DishRow | undefined;
    let reason = "";

    if (aiMatch?.dish_id) {
      const candidate = dishById.get(String(aiMatch.dish_id));
      if (candidate && isSafeForProfile(candidate, m.diet, m.allergens)) {
        chosen = candidate;
        reason = String(aiMatch.reason ?? "Great safe match for your diet & budget.").slice(0, 120);
        usedGemini = true;
      }
    }

    if (!chosen) {
      chosen = pool.find((d) => !usedDishIds.has(d.id)) ?? pool[0];
      reason = `Top-rated ${m.diet} pick (★${chosen.rating}) within ₹${budgetPerPerson} budget.`;
    }

    usedDishIds.add(chosen.id);
    const nut = estimateDishNutrition(chosen.name, chosen.vegType, chosen.price);
    picks.push({
      member_name: m.name,
      diet: m.diet,
      allergens: m.allergens,
      dish_id: chosen.id,
      dish_name: chosen.name,
      price: chosen.price,
      reason,
      est_protein_g: nut.est_protein_g,
      est_calories: nut.est_calories,
    });
  }

  return { source: usedGemini ? "gemini" : "fallback", picks, skipped };
}

export async function optimizeCartSwaps(
  profile: { diet: DietType; allergens: string[] },
  cartItems: Array<{ dish_id: string; name: string; unit_price: number; quantity: number }>,
  menuDishes: DishRow[],
  goal: OptimizeGoal
): Promise<{ source: "gemini" | "fallback"; swaps: CartSwapSuggestion[] }> {
  const safeDishes = menuDishes.filter((d) => isSafeForProfile(d, profile.diet, profile.allergens));
  const dishMap = new Map(menuDishes.map((d) => [d.id, d]));

  const candidateBlocks: Array<{
    current: { dish_id: string; name: string; unit_price: number; quantity: number; protein: number; prep: number };
    candidates: Array<{ dish: DishRow; protein: number; priceDelta: number; proteinDelta: number; etaDelta: number }>;
  }> = [];

  for (const item of cartItems) {
    const currDish = dishMap.get(item.dish_id);
    if (!currDish) continue;
    const currNut = estimateDishNutrition(currDish.name, currDish.vegType, currDish.price);

    const better = safeDishes
      .filter((d) => d.id !== currDish.id)
      .map((d) => {
        const nut = estimateDishNutrition(d.name, d.vegType, d.price);
        return {
          dish: d,
          protein: nut.est_protein_g,
          priceDelta: d.price - currDish.price,
          proteinDelta: nut.est_protein_g - currNut.est_protein_g,
          etaDelta: d.prepMinutes - currDish.prepMinutes,
        };
      })
      .filter((c) => {
        if (goal === "protein") return c.proteinDelta >= 3;
        if (goal === "budget") return c.priceDelta <= -20;
        return c.etaDelta <= -3;
      })
      .sort((a, b) => {
        if (goal === "protein") return b.proteinDelta - a.proteinDelta || a.priceDelta - b.priceDelta;
        if (goal === "budget") return a.priceDelta - b.priceDelta || b.dish.rating - a.dish.rating;
        return a.etaDelta - b.etaDelta || b.dish.rating - a.dish.rating;
      })
      .slice(0, 4);

    if (better.length > 0) {
      candidateBlocks.push({
        current: {
          dish_id: item.dish_id,
          name: item.name,
          unit_price: currDish.price,
          quantity: item.quantity,
          protein: currNut.est_protein_g,
          prep: currDish.prepMinutes,
        },
        candidates: better,
      });
    }
  }

  if (candidateBlocks.length === 0) {
    return { source: "fallback", swaps: [] };
  }

  const goalLabel =
    goal === "protein" ? "higher protein" : goal === "budget" ? "lower cost" : "faster prep time";
  const prompt = `You are Twiggy Genie's Smart Cart Optimizer.
User goal: ${goalLabel}.
Choose up to 3 best safe swaps ONLY from the verified candidates below.
Return ONLY valid JSON: { "swaps": [ { "from_dish_id": "...", "to_dish_id": "...", "reason": "short 1-line benefit" } ] }.

${candidateBlocks
  .map(
    (b) =>
      `Current: ${b.current.dish_id} ${b.current.name} (₹${b.current.unit_price}, ~${b.current.protein}g protein, ${b.current.prep}m)\n` +
      `Candidates: ${b.candidates
        .map(
          (c) =>
            `${c.dish.id} ${c.dish.name} (₹${c.dish.price}, ${c.priceDelta >= 0 ? "+" : ""}₹${c.priceDelta}, ~${c.protein}g protein, ${c.dish.prepMinutes}m)`
        )
        .join(" | ")}`
  )
  .join("\n\n")}`;

  const aiJson = await callGeminiJson(prompt);
  const aiSwaps: Array<{ from_dish_id?: string; to_dish_id?: string; reason?: string }> =
    Array.isArray(aiJson?.swaps) ? aiJson.swaps : [];

  const swaps: CartSwapSuggestion[] = [];
  let usedGemini = false;

  for (const block of candidateBlocks) {
    if (swaps.length >= 3) break;
    const aiMatch = aiSwaps.find((s) => s.from_dish_id === block.current.dish_id);
    let picked = aiMatch?.to_dish_id
      ? block.candidates.find((c) => c.dish.id === aiMatch.to_dish_id)
      : undefined;
    let reason = "";

    if (picked && isSafeForProfile(picked.dish, profile.diet, profile.allergens)) {
      reason = String(aiMatch?.reason ?? "").slice(0, 120);
      usedGemini = true;
    } else {
      picked = block.candidates[0];
    }

    if (!reason) {
      if (goal === "protein") {
        reason = `About +${picked.proteinDelta}g more protein per serving while staying ${profile.diet}-safe.`;
      } else if (goal === "budget") {
        reason = `Saves ₹${Math.abs(picked.priceDelta)} per item (★${picked.dish.rating}) while staying ${profile.diet}-safe.`;
      } else {
        reason = `Cuts prep time by ~${Math.abs(picked.etaDelta)} min while staying ${profile.diet}-safe.`;
      }
    }

    swaps.push({
      from_dish_id: block.current.dish_id,
      from_dish_name: block.current.name,
      from_price: block.current.unit_price,
      to_dish_id: picked.dish.id,
      to_dish_name: picked.dish.name,
      to_price: picked.dish.price,
      quantity: block.current.quantity,
      price_delta: picked.priceDelta,
      protein_delta_g: picked.proteinDelta,
      eta_delta_min: picked.etaDelta,
      reason,
    });
  }

  return { source: usedGemini ? "gemini" : "fallback", swaps };
}
