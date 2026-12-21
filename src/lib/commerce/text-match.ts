/**
 * Free-text matching for search_restaurants.
 * A dish matches when every meaningful word of the query appears in the dish
 * name, the restaurant's cuisine, or the restaurant's name.
 */
import type { Dish, Restaurant } from "@/db/schema";

// Words that describe the request rather than the food. Diet, allergens, spice,
// price and timing have their own filters, so they're dropped from text matching.
const STOPWORDS = new Set(
  [
    "a an the some something anything any me i im my we us you want wanna would like order get give send bring please",
    "for with and or of to from in on at under below over above less more than near around nice good best tasty yummy",
    "food foods dish dishes meal meals item items lunch dinner breakfast brunch snack snacks light quick fast cheap",
    "veg vegetarian vegan jain nonveg non eggetarian free no not without allergic allergy am is are be it its this that",
    "spicy spice mild hot very extra minutes mins min rupees rs inr budget arrive arrives delivered delivery",
    "gluten dairy lactose milk soy soya peanut peanuts nut nuts shellfish",
    "one two three four five six seven eight nine ten couple few people person office home party tonight today now",
  ]
    .join(" ")
    .split(" "),
);

/** Naive plural stripping: "curries" -> "curry", "biryanis" -> "biryani". */
function stem(word: string): string {
  if (word.length > 4 && word.endsWith("ies")) return word.slice(0, -3) + "y";
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}

export function queryTokens(query: string | undefined): string[] {
  if (!query) return [];
  return query
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((word) => word.length > 1 && !STOPWORDS.has(word))
    .map(stem);
}

export function dishHaystack(dish: Dish, restaurant: Restaurant): string {
  return `${dish.name} ${restaurant.cuisine} ${restaurant.name}`.toLowerCase();
}

export function matchesAllTokens(tokens: string[], dish: Dish, restaurant: Restaurant): boolean {
  if (!tokens.length) return true;
  const hay = dishHaystack(dish, restaurant);
  return tokens.every((t) => hay.includes(t));
}
