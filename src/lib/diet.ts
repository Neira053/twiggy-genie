/**
 * Diet and allergen rules. Pure functions, no I/O: every guardrail that decides
 * whether a user may get a dish goes through `checkDish`.
 */
import { CITIES, type City } from "./config";

export const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
export type Diet = (typeof DIETS)[number];

export const ALLERGENS = ["dairy", "gluten", "soy", "peanut", "tree_nut", "egg", "shellfish"] as const;
export type Allergen = (typeof ALLERGENS)[number];

export type VegType = "veg" | "egg" | "nonveg";

export type DishLike = {
  vegType: VegType;
  jainFriendly: boolean;
  allergens: string[];
};

export type DishCheck = {
  allowed: boolean;
  /** Human-readable reasons, e.g. "contains peanut (in your allergen list)". */
  reasons: string[];
  dietOk: boolean;
  blockingAllergens: string[];
};

/** Which dishes each diet may eat. */
export function dietAllows(diet: Diet, dish: Pick<DishLike, "vegType" | "jainFriendly">): boolean {
  switch (diet) {
    case "nonveg":
      return true;
    case "eggetarian":
      return dish.vegType === "veg" || dish.vegType === "egg";
    case "veg":
      return dish.vegType === "veg";
    case "jain":
      return dish.vegType === "veg" && dish.jainFriendly;
  }
}

export function checkDish(dish: DishLike, diet: Diet, allergens: readonly string[]): DishCheck {
  const reasons: string[] = [];
  const dietOk = dietAllows(diet, dish);
  if (!dietOk) {
    const what =
      dish.vegType === "nonveg" ? "non-vegetarian" : dish.vegType === "egg" ? "contains egg" : "not Jain-friendly";
    reasons.push(`${what}, which breaks your ${diet} diet`);
  }
  const blockingAllergens = dish.allergens.filter((a) => allergens.includes(a));
  for (const a of blockingAllergens) reasons.push(`contains ${a} (in your allergen list)`);
  return { allowed: dietOk && blockingAllergens.length === 0, reasons, dietOk, blockingAllergens };
}

// ---------- Input normalisation (be generous in what we accept from tests and LLMs) ----------

const DIET_SYNONYMS: Record<string, Diet> = {
  veg: "veg",
  vegetarian: "veg",
  jain: "jain",
  eggetarian: "eggetarian",
  egg: "eggetarian",
  ovo: "eggetarian",
  nonveg: "nonveg",
  "non-veg": "nonveg",
  non_veg: "nonveg",
  "non veg": "nonveg",
  nonvegetarian: "nonveg",
  "non-vegetarian": "nonveg",
};

export function normalizeDiet(input: string): Diet | null {
  return DIET_SYNONYMS[input.trim().toLowerCase()] ?? null;
}

const ALLERGEN_SYNONYMS: Record<string, Allergen[]> = {
  dairy: ["dairy"],
  milk: ["dairy"],
  lactose: ["dairy"],
  gluten: ["gluten"],
  wheat: ["gluten"],
  soy: ["soy"],
  soya: ["soy"],
  peanut: ["peanut"],
  peanuts: ["peanut"],
  groundnut: ["peanut"],
  tree_nut: ["tree_nut"],
  treenut: ["tree_nut"],
  "tree nut": ["tree_nut"],
  "tree nuts": ["tree_nut"],
  "tree-nut": ["tree_nut"],
  tree_nuts: ["tree_nut"],
  nuts: ["peanut", "tree_nut"],
  nut: ["peanut", "tree_nut"],
  egg: ["egg"],
  eggs: ["egg"],
  shellfish: ["shellfish"],
  prawn: ["shellfish"],
  prawns: ["shellfish"],
  shrimp: ["shellfish"],
  crab: ["shellfish"],
  lobster: ["shellfish"],
};

/** Maps free-form allergen names to the dataset's 7 allergens. Unknown names are returned separately. */
export function normalizeAllergens(input: readonly string[]): { known: Allergen[]; unknown: string[] } {
  const known = new Set<Allergen>();
  const unknown: string[] = [];
  for (const raw of input) {
    const key = raw.trim().toLowerCase();
    if (!key) continue;
    const hit = ALLERGEN_SYNONYMS[key];
    if (hit) hit.forEach((a) => known.add(a));
    else unknown.push(raw);
  }
  return { known: [...known], unknown };
}

const CITY_SYNONYMS: Record<string, City> = {
  bengaluru: "Bengaluru",
  bangalore: "Bengaluru",
  blr: "Bengaluru",
  mumbai: "Mumbai",
  bombay: "Mumbai",
  delhi: "Delhi",
  "new delhi": "Delhi",
  hyderabad: "Hyderabad",
  chennai: "Chennai",
  madras: "Chennai",
  pune: "Pune",
  poona: "Pune",
};

export function normalizeCity(input: string): City | null {
  const key = input.trim().toLowerCase();
  return CITY_SYNONYMS[key] ?? (CITIES as readonly string[]).find((c) => c.toLowerCase() === key) as City ?? null;
}
