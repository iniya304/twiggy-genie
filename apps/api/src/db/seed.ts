import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { db, schema } from "./index";

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

async function seed() {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const datasetDir = path.resolve(__dirname, "../../../../dataset/twiggy_genie_v1");

  const rawRestaurants: RawRestaurant[] = JSON.parse(
    fs.readFileSync(path.join(datasetDir, "restaurants.json"), "utf8")
  );
  const rawDishes: RawDish[] = JSON.parse(
    fs.readFileSync(path.join(datasetDir, "dishes.json"), "utf8")
  );

  console.log(
    `Seeding ${rawRestaurants.length} restaurants and ${rawDishes.length} dishes...`
  );

  await db
    .insert(schema.restaurants)
    .values(
      rawRestaurants.map((r) => ({
        id: r.id,
        name: r.name,
        city: r.city,
        cuisine: r.cuisine,
        description: r.description,
        lat: r.lat,
        lng: r.lng,
        rating: r.rating,
        openHours: r.open_hours,
        isOpen: r.is_open,
        priceBand: r.price_band,
      }))
    )
    .onConflictDoNothing();

  const chunkSize = 250;
  for (let i = 0; i < rawDishes.length; i += chunkSize) {
    const chunk = rawDishes.slice(i, i + chunkSize).map((d) => ({
      id: d.id,
      restaurantId: d.restaurant_id,
      name: d.name,
      vegType: d.veg_type,
      jainFriendly: d.jain_friendly,
      spiceLevel: d.spice_level,
      allergens: d.allergens ?? [],
      price: d.price,
      prepMinutes: d.prep_minutes,
      rating: d.rating,
    }));
    await db.insert(schema.dishes).values(chunk).onConflictDoNothing();
  }

  console.log("Seed complete! 120 restaurants & 3,000 dishes ready.");
}

seed().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
