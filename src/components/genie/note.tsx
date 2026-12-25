import { cn } from "@/lib/utils";

/** Every heads-up looks the same: over budget, above ₹2,000, can't order here, a failed reply. */
export function Note({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("rounded-lg bg-honey-soft px-2.5 py-1.5 text-xs text-ink", className)} {...props} />;
}
