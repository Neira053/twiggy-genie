import bcrypt from "bcryptjs";

const ROUNDS = 10;

// A real bcrypt hash of a throwaway value. Checking a password against it when the
// email doesn't exist makes "unknown email" take as long as "wrong password",
// so response times don't reveal which emails have accounts.
const DUMMY_HASH = bcrypt.hashSync("twiggy-timing-equaliser", ROUNDS);

export function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, ROUNDS);
}

/** Constant-time-ish check: always runs one bcrypt comparison, even when there's no stored hash. */
export async function verifyPassword(plain: string, hash: string | null | undefined): Promise<boolean> {
  const matches = await bcrypt.compare(plain, hash ?? DUMMY_HASH);
  return Boolean(hash) && matches;
}
