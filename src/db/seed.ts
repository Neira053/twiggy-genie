/**
 * Seeds restaurants and dishes from data/*.json, keeping the dataset ids exactly.
 * Idempotent: re-running updates rows in place.   Usage: npm run db:seed
 */
import "dotenv/config";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sql as dsql } from "drizzle-orm";
import { db, sql } from "./index";
import { dishes, restaurants } from "./schema";

type RawRestaurant = {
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
};
type RawDish = {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
};

const dataDir = join(process.cwd(), "data");
const read = <T>(f: string): T => JSON.parse(readFileSync(join(dataDir, f), "utf8"));

async function main() {
  const rs = read<RawRestaurant[]>("restaurants.json");
  const ds = read<RawDish[]>("dishes.json");

  await db
    .insert(restaurants)
    .values(
      rs.map((r) => ({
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
      })),
    )
    .onConflictDoUpdate({
      target: restaurants.id,
      set: {
        name: dsql`excluded.name`,
        city: dsql`excluded.city`,
        cuisine: dsql`excluded.cuisine`,
        description: dsql`excluded.description`,
        lat: dsql`excluded.lat`,
        lng: dsql`excluded.lng`,
        rating: dsql`excluded.rating`,
        openHours: dsql`excluded.open_hours`,
        isOpen: dsql`excluded.is_open`,
        priceBand: dsql`excluded.price_band`,
      },
    });

  for (let i = 0; i < ds.length; i += 500) {
    await db
      .insert(dishes)
      .values(
        ds.slice(i, i + 500).map((d) => ({
          id: d.id,
          restaurantId: d.restaurant_id,
          name: d.name,
          vegType: d.veg_type,
          jainFriendly: d.jain_friendly,
          spiceLevel: d.spice_level,
          allergens: d.allergens,
          price: d.price,
          prepMinutes: d.prep_minutes,
          rating: d.rating,
        })),
      )
      .onConflictDoUpdate({
        target: dishes.id,
        set: {
          restaurantId: dsql`excluded.restaurant_id`,
          name: dsql`excluded.name`,
          vegType: dsql`excluded.veg_type`,
          jainFriendly: dsql`excluded.jain_friendly`,
          spiceLevel: dsql`excluded.spice_level`,
          allergens: dsql`excluded.allergens`,
          price: dsql`excluded.price`,
          prepMinutes: dsql`excluded.prep_minutes`,
          rating: dsql`excluded.rating`,
        },
      });
  }

  const [{ n: rn }] = await sql`select count(*)::int as n from restaurants`;
  const [{ n: dn }] = await sql`select count(*)::int as n from dishes`;
  console.log(`Seeded ${rn} restaurants and ${dn} dishes.`);
  await sql.end();
}

main().catch(async (e) => {
  console.error(e);
  await sql.end();
  process.exit(1);
});
