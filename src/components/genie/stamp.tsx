import { cn } from "@/lib/utils";

/**
 * A rubber stamp, the way Indian bills and kitchen tickets get marked. Every stamp
 * (Placed, Delivered, Cancelled, Not for you) is navy ink; the word says which.
 * Stamps are upper case and slightly crooked, like the real thing.
 */
export function Stamp({
  children,
  animate = false,
  className,
}: {
  children: string;
  animate?: boolean;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-block -rotate-[8deg] rounded-md border-[3px] border-double border-ink bg-paper/70 px-3 py-1 text-ink",
        "font-display text-lg font-extrabold uppercase tracking-wider",
        animate && "stamp-in",
        className,
      )}
    >
      {children}
    </span>
  );
}
