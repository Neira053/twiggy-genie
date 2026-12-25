// From shadcn/ui via the Vercel AI Elements repo (github.com/vercel/ai-elements, Apache-2.0).
import * as React from "react";
import { Slot as SlotPrimitive } from "radix-ui";
import { cva } from "class-variance-authority";

import { cn } from "@/lib/utils";

/** Every pill that isn't a button (your diet, allergens, city, the cart count) looks like this. */
const badgeVariants = cva(
  "inline-flex items-center justify-center gap-1.5 rounded-full border border-line bg-paper px-2.5 py-1 text-xs font-medium text-ink w-fit whitespace-nowrap shrink-0 [&>svg]:size-3 [&>svg]:pointer-events-none",
);

function Badge({ className, asChild = false, ...props }: React.ComponentProps<"span"> & { asChild?: boolean }) {
  const Comp = asChild ? SlotPrimitive.Slot : "span";

  return <Comp data-slot="badge" className={cn(badgeVariants(), className)} {...props} />;
}

export { Badge, badgeVariants };
