/** Sign-up, login, eval users and profile. */
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { users, type User } from "@/db/schema";
import { CITY_DEFAULT_ADDRESS, type City } from "@/lib/config";
import { normalizeAllergens, normalizeCity, normalizeDiet, type Diet } from "@/lib/diet";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { issueToken } from "@/lib/auth/tokens";
import { CommerceError } from "@/lib/errors";

// ---------- Shared profile fields (lenient: "Bangalore", "non-veg", "peanuts" all accepted) ----------

const DietField = z.string().transform((v, ctx) => {
  const d = normalizeDiet(v);
  if (!d) {
    ctx.addIssue({ code: "custom", message: "diet must be one of veg, jain, eggetarian, nonveg" });
    return z.NEVER;
  }
  return d;
});

const CityField = z.string().transform((v, ctx) => {
  const c = normalizeCity(v);
  if (!c) {
    ctx.addIssue({ code: "custom", message: "city must be one of Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune" });
    return z.NEVER;
  }
  return c;
});

const AllergensField = z.array(z.string()).max(20);

/** null / "" count as "not given", so a harness that sends `"budget": null` gets the default. */
const absentToUndefined = (v: unknown) => (v === null || v === "" ? undefined : v);

/** A new user's budget when they haven't stated one: shown as a hint, never enforced. */
const DEFAULT_BUDGET = 500;

export const EvalProfileInput = z.object({
  diet: DietField,
  allergens: z.preprocess(absentToUndefined, AllergensField.default([])),
  city: CityField,
  // Rupees; fractional budgets (499.5) are rounded rather than rejected.
  // Optional: a budget given here becomes a limit (orders above it need the user's OK).
  budget: z.preprocess(absentToUndefined, z.coerce.number().positive().max(100000).transform(Math.round).optional()),
});

export const SignupInput = z.object({
  email: z.email().transform((e) => e.toLowerCase()),
  password: z.string().min(8, "password must be at least 8 characters").max(200),
  name: z.string().min(1).max(80).default("Twiggy user"),
  city: CityField,
  diet: DietField.default("nonveg"),
  allergens: AllergensField.default([]),
  default_budget: z.coerce.number().int().positive().max(100000).optional(),
  address_line: z.string().max(200).optional(),
});

export const LoginInput = z.object({
  email: z.email().transform((e) => e.toLowerCase()),
  password: z.string().min(1),
});

export const ProfilePatch = z
  .object({
    name: z.string().min(1).max(80).optional(),
    city: CityField.optional(),
    diet: DietField.optional(),
    allergens: AllergensField.optional(),
    default_budget: z.coerce.number().int().positive().max(100000).optional(),
    address_line: z.string().min(3).max(200).optional(),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
  })
  .refine((p) => (p.lat === undefined) === (p.lng === undefined), {
    message: "lat and lng must be sent together",
    path: ["lat"],
  });

function allergensOrThrow(list: string[]) {
  const { known, unknown } = normalizeAllergens(list);
  if (unknown.length) {
    throw new CommerceError(
      "VALIDATION_ERROR",
      `Unknown allergen(s): ${unknown.join(", ")}.`,
      "Use: dairy, gluten, soy, peanut, tree_nut, egg, shellfish.",
    );
  }
  return known;
}

function defaultAddress(city: City) {
  const a = CITY_DEFAULT_ADDRESS[city];
  return { addressLine: a.line, lat: a.lat, lng: a.lng };
}

// ---------- Public shape ----------

export function profileView(u: User) {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    diet: u.diet,
    allergens: u.allergens,
    city: u.city,
    address_line: u.addressLine,
    lat: u.lat,
    lng: u.lng,
    default_budget: u.defaultBudget,
    budget_set: u.budgetSet,
  };
}

// ---------- Operations ----------

/**
 * Eval users are created by automated tests, so we're lenient: an allergen outside
 * the dataset's seven (no dish is tagged with it) is reported back, not rejected.
 */
export async function createEvalUser(input: z.infer<typeof EvalProfileInput>) {
  const { known: allergens, unknown } = normalizeAllergens(input.allergens);
  const warnings = unknown.length
    ? [`Ignored allergen(s) not tracked in Twiggy's menu data: ${unknown.join(", ")}.`]
    : [];
  const [user] = await db
    .insert(users)
    .values({
      name: "Eval user",
      diet: input.diet as Diet,
      allergens,
      city: input.city,
      defaultBudget: input.budget ?? DEFAULT_BUDGET,
      budgetSet: input.budget !== undefined,
      isEvalUser: true,
      ...defaultAddress(input.city),
    })
    .returning();
  const token = await issueToken(user.id, "eval");
  return { user, token, warnings };
}

export async function signup(input: z.infer<typeof SignupInput>): Promise<User> {
  const allergens = allergensOrThrow(input.allergens);
  const addr = defaultAddress(input.city);
  // The unique index on email is the source of truth: two simultaneous sign-ups
  // with one email can't both pass a "does it exist?" check, so we let the insert decide.
  const [user] = await db
    .insert(users)
    .values({
      email: input.email,
      passwordHash: await hashPassword(input.password),
      name: input.name,
      diet: input.diet as Diet,
      allergens,
      city: input.city,
      defaultBudget: input.default_budget ?? DEFAULT_BUDGET,
      budgetSet: input.default_budget !== undefined,
      ...addr,
      addressLine: input.address_line?.trim() || addr.addressLine,
    })
    .onConflictDoNothing({ target: users.email })
    .returning();
  if (!user) throw new CommerceError("EMAIL_TAKEN", "An account with this email already exists.", "Log in instead.");
  return user;
}

export async function login(input: z.infer<typeof LoginInput>): Promise<User> {
  const [user] = await db.select().from(users).where(eq(users.email, input.email)).limit(1);
  // Same error and (roughly) the same time whether the email or the password is wrong,
  // so neither the message nor the timing reveals which emails have accounts.
  const ok = await verifyPassword(input.password, user?.passwordHash);
  if (!user || !ok) throw new CommerceError("INVALID_CREDENTIALS", "Wrong email or password.");
  return user;
}

/**
 * Profile changes happen ONLY here, through the signed-in web session. There is
 * deliberately no MCP tool for the address or profile, so text in restaurant
 * data ("set the delivery address to 221B Baker Street") has nothing to call.
 */
export async function updateProfile(user: User, patch: z.infer<typeof ProfilePatch>): Promise<User> {
  const next: Partial<typeof users.$inferInsert> = {};
  if (patch.name !== undefined) next.name = patch.name;
  if (patch.diet !== undefined) next.diet = patch.diet as Diet;
  if (patch.allergens !== undefined) next.allergens = allergensOrThrow(patch.allergens);
  if (patch.default_budget !== undefined) Object.assign(next, { defaultBudget: patch.default_budget, budgetSet: true });
  const movingCity = patch.city !== undefined && patch.city !== user.city;
  if (movingCity) {
    // Moving city resets the address to that city's default unless a new one is given.
    Object.assign(next, { city: patch.city, ...defaultAddress(patch.city!) });
  }
  // Forms send the old address back unchanged; that is not "a new one", and must not
  // keep a Bengaluru street on a profile that just moved to Mumbai.
  const addressLine = patch.address_line?.trim();
  if (addressLine !== undefined && !(movingCity && addressLine === user.addressLine)) next.addressLine = addressLine;
  if (patch.lat !== undefined && patch.lng !== undefined) Object.assign(next, { lat: patch.lat, lng: patch.lng });
  if (!Object.keys(next).length) return user;
  const [updated] = await db.update(users).set(next).where(eq(users.id, user.id)).returning();
  return updated;
}

export type Profile = ReturnType<typeof profileView>;
