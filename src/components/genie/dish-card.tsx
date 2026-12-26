"use client";

import { FlameIcon, PlusIcon, StarIcon } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useChatActions } from "./chat-actions";
import { DietMark } from "./diet-mark";
import { DishThumb } from "./dish-thumb";
import { rupees } from "./format";
import { QuantityStepper } from "./quantity-stepper";

export type DishCardData = {
  /** Set in the chat, so a dish already in the cart shows − n + instead of Add. */
  id?: string;
  name: string;
  vegType: "veg" | "egg" | "nonveg";
  price: number;
  rating: number;
  spice: number;
  eta?: number;
  jainFriendly?: boolean;
  allergens?: string[];
};

/** The star and the spice flames share one look: yellow, with a gold edge. */
const ICON = "size-3.5 fill-honey text-honey-deep";

function Spice({ level }: { level: number }) {
  if (level === 0) return null;
  return (
    <span className="inline-flex" aria-label={`Spice ${level} of 5`} title={`Spice ${level} of 5`}>
      {Array.from({ length: level }, (_, i) => (
        <FlameIcon key={i} className={ICON} aria-hidden />
      ))}
    </span>
  );
}

/** A rating, the same everywhere: a yellow star and the number in navy. */
export function Rating({ value }: { value: number }) {
  return (
    <span className="inline-flex items-center gap-0.5 font-medium text-ink">
      <StarIcon className={ICON} aria-hidden /> {value.toFixed(1)}
    </span>
  );
}

/** "Jain-friendly, contains dairy and gluten": what a careful eater checks. */
function dietNote({ jainFriendly, allergens }: DishCardData): string {
  const parts: string[] = [];
  if (jainFriendly) parts.push("Jain-friendly");
  if (allergens?.length) {
    const names = allergens.map((a) => a.replace(/_/g, " ")).join(", ");
    parts.push(`contains ${names.replace(/, ([^,]*)$/, " and $1")}`);
  }
  const note = parts.join(", ");
  return note && note[0].toUpperCase() + note.slice(1);
}

/**
 * One dish the way food apps show it: what it is on the left, a big photo on the
 * right, and Add sitting on the photo. In the chat, Add asks Genie, so the same
 * diet and allergen rules apply as when you type it; elsewhere (a friend's group
 * order page) the page passes its own `onAdd`.
 */
export function DishCard({
  dish,
  restaurant,
  canOrder,
  onAdd,
  adding = false,
}: {
  dish: DishCardData;
  restaurant: string;
  canOrder: boolean;
  onAdd?: () => void;
  adding?: boolean;
}) {
  const chat = useChatActions();
  const add = onAdd ?? (chat ? () => chat.send(`Add 1 × ${dish.name} from ${restaurant}`) : undefined);
  const busy = onAdd ? adding : Boolean(chat?.busy);
  const { id } = dish;
  // In the chat, a dish already in the cart is changed in place, like the ticket's lines.
  const inCart = !onAdd && chat && id ? chat.quantityInCart(id) : 0;
  const note = dietNote(dish);
  return (
    <li className="flex gap-4 py-4">
      <div className="min-w-0 flex-1 space-y-1">
        <DietMark type={dish.vegType} />
        <h4 className="font-display text-base leading-snug font-semibold">{dish.name}</h4>
        <p className="font-medium tabular-nums">{rupees(dish.price)}</p>
        <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-pencil">
          <Rating value={dish.rating} />
          <Spice level={dish.spice} />
          {dish.eta !== undefined && <span className="tabular-nums">{dish.eta} min</span>}
        </p>
        {note && <p className="text-xs text-pencil">{note}</p>}
      </div>
      <div className="relative shrink-0 self-start pb-3.5">
        <DishThumb name={dish.name} className="h-24 w-28 rounded-xl sm:h-28 sm:w-32" />
        {inCart > 0 && chat && id ? (
          <QuantityStepper
            name={dish.name}
            quantity={inCart}
            onChange={(q) => chat.setQuantity(id, q)}
            disabled={chat.busy || chat.savingDish !== null}
            className="absolute inset-x-2.5 bottom-0 justify-between shadow-sm"
          />
        ) : (
          add &&
          canOrder && (
            <button
              type="button"
              disabled={busy}
              onClick={add}
              aria-label={`Add ${dish.name} to cart`}
              className={cn(buttonVariants({ size: "sm" }), "absolute inset-x-2.5 bottom-0 shadow-sm")}
            >
              <PlusIcon className="size-3.5" aria-hidden /> Add
            </button>
          )
        )}
      </div>
    </li>
  );
}
