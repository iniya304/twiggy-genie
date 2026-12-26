import { CITY_DEFAULT_COORDS, type City } from "../../../../packages/shared/src";

export interface SuggestionResult {
  city: string;
  time_of_day: string;
  temperature_c: number | null;
  condition: string;
  chips: { label: string; prompt: string }[];
}

function getIstTimeOfDay(): { label: string; hour: number } {
  const istString = new Date().toLocaleString("en-US", {
    timeZone: "Asia/Kolkata",
    hour12: false,
    hour: "2-digit",
  });
  const hour = Number(istString) % 24;
  if (hour < 11) return { label: "Morning", hour };
  if (hour < 16) return { label: "Lunch", hour };
  if (hour < 19) return { label: "Evening", hour };
  if (hour < 22) return { label: "Dinner", hour };
  return { label: "Late Night", hour };
}

function weatherCodeToLabel(code: number): string {
  if (code === 0) return "Clear";
  if (code <= 3) return "Cloudy";
  if (code <= 48) return "Foggy";
  if (code <= 67 || (code >= 80 && code <= 82)) return "Rainy";
  if (code >= 95) return "Stormy";
  return "Pleasant";
}

export async function getContextualSuggestions(
  city: string,
  diet: string
): Promise<SuggestionResult> {
  const { label: timeOfDay } = getIstTimeOfDay();
  const cityKey = (city in CITY_DEFAULT_COORDS ? city : "Bengaluru") as City;
  const coords = CITY_DEFAULT_COORDS[cityKey];

  let temperatureC: number | null = null;
  let condition = "Pleasant";

  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${coords.lat}&longitude=${coords.lng}&current=temperature_2m,weather_code`;
    const res = await fetch(url, { signal: AbortSignal.timeout(2500) });
    if (res.ok) {
      const data = (await res.json()) as {
        current?: { temperature_2m?: number; weather_code?: number };
      };
      if (data.current?.temperature_2m !== undefined) {
        temperatureC = Math.round(data.current.temperature_2m);
      }
      if (data.current?.weather_code !== undefined) {
        condition = weatherCodeToLabel(data.current.weather_code);
      }
    }
  } catch {
    // Graceful fallback if Open-Meteo is unreachable
  }

  const isRainy = condition === "Rainy" || condition === "Stormy";
  const isHot = temperatureC !== null && temperatureC >= 32;

  const chips: { label: string; prompt: string }[] = [
    isRainy
      ? {
          label: "🌧️ Rainy craving",
          prompt: `It's rainy in ${city} — suggest something warm and spicy under ₹300`,
        }
      : isHot
        ? {
            label: "☀️ Beat the heat",
            prompt: `It's hot in ${city} — suggest something light and fresh under ₹300`,
          }
        : {
            label: `🕒 ${timeOfDay} pick`,
            prompt: `Suggest a quick ${diet} ${timeOfDay.toLowerCase()} option in ${city} under ₹350 arriving in 30 minutes`,
          },
    {
      label: "🌶️ Spicy under ₹300",
      prompt: "Teekha kuch order karo under 300, jaldi aaye",
    },
    {
      label: "🥗 High-protein meal",
      prompt: `Suggest a healthy high-protein ${diet} meal in ${city} under ₹400`,
    },
    {
      label: "✨ Surprise me",
      prompt: "something nice",
    },
    {
      label: "🎉 Team lunch order",
      prompt: "Order 10 of the cheapest safe dish for my office team",
    },
  ];

  return {
    city,
    time_of_day: timeOfDay,
    temperature_c: temperatureC,
    condition,
    chips,
  };
}
