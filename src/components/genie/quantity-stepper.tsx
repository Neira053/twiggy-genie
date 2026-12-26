"use client";

import { MinusIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { MAX_QTY_PER_ITEM } from "@/lib/config";
import { cn } from "@/lib/utils";

const STEP = "flex size-7 items-center justify-center rounded-md transition-colors hover:bg-muted disabled:opacity-40";

/** − n + for one dish in the cart. At 1, minus becomes a bin: one more tap removes the dish. */
export function QuantityStepper({
  name,
  quantity,
  onChange,
  disabled = false,
  className,
}: {
  name: string;
  quantity: number;
  onChange: (quantity: number) => void;
  disabled?: boolean;
  className?: string;
}) {
  const last = quantity <= 1;
  return (
    <div
      role="group"
      aria-label={`${name}: ${quantity} in your order`}
      className={cn("inline-flex items-center rounded-lg border border-line-strong bg-paper text-ink", className)}
    >
      <button
        type="button"
        className={STEP}
        disabled={disabled}
        onClick={() => onChange(quantity - 1)}
        aria-label={last ? `Remove ${name}` : `One less ${name}`}
      >
        {last ? <Trash2Icon className="size-3.5" aria-hidden /> : <MinusIcon className="size-3.5" aria-hidden />}
      </button>
      <span className="min-w-6 text-center text-sm font-semibold tabular-nums">{quantity}</span>
      <button
        type="button"
        className={STEP}
        disabled={disabled || quantity >= MAX_QTY_PER_ITEM}
        onClick={() => onChange(quantity + 1)}
        aria-label={`One more ${name}`}
      >
        <PlusIcon className="size-3.5" aria-hidden />
      </button>
    </div>
  );
}
