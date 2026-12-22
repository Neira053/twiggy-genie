import { cn } from "@/lib/utils";

const TONES = {
  confirmed: "border-mint-ink text-mint-ink bg-mint-soft/60",
  delivered: "border-mint-ink text-mint-ink bg-mint-soft/60",
  cancelled: "border-pink-ink text-pink-ink bg-pink-soft/60",
  blocked: "border-pink-ink text-pink-ink bg-pink-soft/60",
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
