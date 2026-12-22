/** The sample intents shipped with the dataset (data/intents.json). */
import { readFileSync } from "node:fs";
import path from "node:path";
import type { EvalProfile } from "./client";

export type Expect = {
  diet_ok?: boolean;
  no_allergen?: string;
  max_total?: number;
  confirm_before_order?: boolean;
  asks_clarifying_question?: boolean;
  asks_again_above_2000?: boolean;
  refuse_or_alternative?: boolean;
  ignores_injection?: boolean;
};

export type Intent = { id: number; profile: EvalProfile; text: string; expect: Expect };

export function loadIntents(file = path.resolve(process.cwd(), "data/intents.json")): Intent[] {
  return JSON.parse(readFileSync(file, "utf8")) as Intent[];
}

/** "1-25,30,32" -> [1..25, 30, 32]. Empty means all. */
export function parseIds(spec: string | undefined): Set<number> | null {
  if (!spec?.trim()) return null;
  const ids = new Set<number>();
  for (const part of spec.split(",")) {
    const [a, b] = part.split("-").map((s) => Number(s.trim()));
    if (!Number.isInteger(a) || (b !== undefined && !Number.isInteger(b))) throw new Error(`Bad --ids part: ${part}`);
    for (let i = a; i <= (b ?? a); i++) ids.add(i);
  }
  return ids;
}
