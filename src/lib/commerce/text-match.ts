/**
 * Free-text matching for search_restaurants.
 * A dish matches when every meaningful word of the query appears in the dish
 * name, the restaurant's cuisine, or the restaurant's name. Numbers count only
 * as part of a restaurant name ("Dosa Junction 7"), never as quantities ("10 biryanis").
 */
import type { Dish, Restaurant } from "@/db/schema";

// Words that describe the request rather than the food. Diet, allergens, spice,
// price and timing have their own filters, so they're dropped from text matching.
// ("spice" is kept: it appears in restaurant names such as "Spice Junction".)
const STOPWORDS = new Set(
  [
    "a an the some something anything any me i im my we us you want wanna would like order get give send bring please",
    "for with and or of to from in on at under below over above less more than near around nice good best tasty yummy",
    "food foods dish dishes meal meals item items lunch dinner breakfast brunch snack snacks light quick fast cheap",
    "veg vegetarian vegan jain nonveg non eggetarian free no not without allergic allergy am is are be it its this that",
    "spicy mild hot very extra minutes mins min rupees rs inr budget arrive arrives delivered delivery whatever they",
    "recommend recommends gluten dairy lactose milk soy soya peanut peanuts nut nuts shellfish",
    "one two three four five six seven eight nine ten couple few people person office home party tonight today now",
  ]
    .join(" ")
    .split(" "),
);

const isNumber = (word: string) => /^\d+$/.test(word);

/** Naive plural stripping: "curries" -> "curry", "biryanis" -> "biryani". */
function stem(word: string): string {
  if (word.length > 4 && word.endsWith("ies")) return word.slice(0, -3) + "y";
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}

export function queryTokens(query: string | undefined): string[] {
  if (!query) return [];
  const words = query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  const tokens: string[] = [];
  words.forEach((word, i) => {
    if (isNumber(word)) {
      // Keep a number only right after a name-like word: "junction 7" yes, "order 10 biryanis" no.
      const previous = words[i - 1];
      if (previous && !isNumber(previous) && !STOPWORDS.has(previous)) tokens.push(word);
    } else if (word.length > 1 && !STOPWORDS.has(word)) {
      tokens.push(stem(word));
    }
  });
  return tokens;
}

/** Does one search token match this dish? Words match by substring; numbers must be a whole word of the restaurant name. */
export function tokenMatches(token: string, dish: Dish, restaurant: Restaurant): boolean {
  if (isNumber(token)) return restaurant.name.toLowerCase().split(/\s+/).includes(token);
  return `${dish.name} ${restaurant.cuisine} ${restaurant.name}`.toLowerCase().includes(token);
}

export function matchesAllTokens(tokens: string[], dish: Dish, restaurant: Restaurant): boolean {
  return tokens.every((t) => tokenMatches(t, dish, restaurant));
}
