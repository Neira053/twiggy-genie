import { cn } from "@/lib/utils";

type VegType = "veg" | "egg" | "nonveg";

const LABEL: Record<VegType, string> = { veg: "Vegetarian", egg: "Contains egg", nonveg: "Non-vegetarian" };

/**
 * The square veg / non-veg mark Indian diners read at a glance on every menu:
 * green dot for veg, brown for non-veg (egg dishes are marked non-veg in India).
 */
export function DietMark({ type, className }: { type: VegType; className?: string }) {
  const veg = type === "veg";
  return (
    <span
      role="img"
      aria-label={LABEL[type]}
      title={LABEL[type]}
      className={cn(
        "inline-flex size-3.5 shrink-0 items-center justify-center rounded-[2px] border-[1.5px]",
        veg ? "border-veg" : "border-nonveg",
        className,
      )}
    >
      <span className={cn("size-1.5 rounded-full", veg ? "bg-veg" : "bg-nonveg")} />
    </span>
  );
}
