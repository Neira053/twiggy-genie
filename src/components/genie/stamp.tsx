import { cn } from "@/lib/utils";

const TONES = {
  confirmed: "border-willow-ink text-willow-ink bg-willow-soft/70",
  delivered: "border-willow-ink text-willow-ink bg-willow-soft/70",
  cancelled: "border-rose-ink text-rose-ink bg-rose-soft/70",
  blocked: "border-rose-ink text-rose-ink bg-rose-soft/70",
} as const;

/**
 * A rubber stamp, the way Indian bills and kitchen tickets get marked.
 * Stamps are always upper case and slightly crooked, like the real thing.
 */
export function Stamp({
  tone,
  children,
  animate = false,
  className,
}: {
  tone: keyof typeof TONES;
  children: string;
  animate?: boolean;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-block -rotate-[8deg] rounded-md border-[3px] border-double px-3 py-1",
        "font-display text-lg font-extrabold uppercase tracking-wider",
        TONES[tone],
        animate && "stamp-in",
        className,
      )}
    >
      {children}
    </span>
  );
}
