"use client";

import { useState } from "react";
import type { CartOutput } from "@/lib/commerce/schemas";

/** The message in a Twiggy API error body. */
export async function readError(res: Response): Promise<string> {
  const body = await res.json().catch(() => null);
  return body?.error?.message ?? "That didn't work. Please try again.";
}

/**
 * Quantity changes from the ticket or a dish card. They go through the same cart
 * API as Genie's add_to_cart, so the diet, allergen and limit checks still apply.
 */
export function useCartEdits(onSaved: (cart: CartOutput) => void) {
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function setQuantity(dishId: string, quantity: number) {
    if (saving) return; // one change at a time, so a quick double tap can't send a stale count
    setSaving(dishId);
    setError(null);
    try {
      const res = await fetch("/api/cart/items", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ dish_id: dishId, quantity, mode: "set" }),
      });
      if (res.ok) onSaved((await res.json()) as CartOutput);
      else setError(await readError(res));
    } catch {
      setError("Couldn't reach Twiggy. Check your connection and try again.");
    } finally {
      setSaving(null);
    }
  }

  return { setQuantity, saving, error };
}
