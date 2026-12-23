/**
 * Which sketch a dish gets. The dataset has no images; its 3,000 dishes are 46
 * dishes in sizes ("(Regular)", "(Large)"...), so a short keyword list covers
 * them all. Order matters: the first match wins ("vada pav" before "vada").
 */
export const DISH_KINDS = [
  "dosa",
  "idli",
  "bun",
  "vada",
  "biryani",
  "rice",
  "noodles",
  "paratha",
  "roll",
  "panipuri",
  "chaat",
  "thali",
  "fish",
  "prawn",
  "crab",
  "salad",
  "sweets",
  "cake",
  "custard",
  "chikki",
  "curry",
  "plate",
] as const;
export type DishKind = (typeof DISH_KINDS)[number];

const RULES: [RegExp, DishKind][] = [
  [/dosa/, "dosa"],
  [/idli/, "idli"],
  [/vada pav|dabeli|pav bhaji/, "bun"],
  [/vada/, "vada"],
  [/biryani/, "biryani"],
  [/rice|khichdi|upma/, "rice"],
  [/noodles|manchurian|kung pao|chilli paneer/, "noodles"],
  [/paratha|bhature/, "paratha"],
  [/roll/, "roll"],
  [/pani puri/, "panipuri"],
  [/bhel|chaat/, "chaat"],
  [/thali/, "thali"],
  [/fish/, "fish"],
  [/prawn/, "prawn"],
  [/crab/, "crab"],
  [/salad|bowl/, "salad"],
  [/gulab jamun|rasmalai/, "sweets"],
  [/brownie/, "cake"],
  [/custard/, "custard"],
  [/chikki/, "chikki"],
  [/butter|chettinad|dal|kadai|masala|rogan josh|curry/, "curry"],
];

export function dishKind(name: string): DishKind {
  const n = name.toLowerCase();
  return RULES.find(([words]) => words.test(n))?.[1] ?? "plate";
}
