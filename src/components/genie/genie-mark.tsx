import { cn } from "@/lib/utils";

/** Genie's mark: a white dot with a green spark. It reads on both the willow-green chat and the pink panel. */
export function GenieMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={cn("size-8", className)}>
      <circle cx="16" cy="16" r="16" fill="var(--paper)" />
      <path d="M16 7.5l1.9 5.6 5.6 1.9-5.6 1.9L16 22.5l-1.9-5.6L8.5 15l5.6-1.9z" fill="var(--willow-ink)" />
      <circle cx="23.5" cy="22.5" r="2" fill="var(--rose-ink)" />
    </svg>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 font-display text-lg font-bold tracking-tight", className)}>
      <GenieMark className="size-7" />
      Twiggy Genie
    </span>
  );
}
