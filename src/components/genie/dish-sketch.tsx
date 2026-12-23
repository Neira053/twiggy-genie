/**
 * A small line drawing for a dish, in the same hand as the background sketches.
 * Drawn on Lucide's 24x24 grid; where Lucide already has the right food (fish,
 * salad, curry bowl...) its icon is used (ISC License, https://lucide.dev).
 * These are illustrations of the kind of dish, not photos of it.
 */
import {
  CakeSlice,
  Donut,
  Fish,
  Hamburger,
  IceCreamBowl,
  Salad,
  Shrimp,
  Soup,
  UtensilsCrossed,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { dishKind, type DishKind } from "./dish-kind";

/** Path data for the dishes Lucide doesn't draw. */
const DRAWN: Partial<Record<DishKind, string[]>> = {
  dosa: [
    "M3 18 18.43 7.65M3 18l17.57-6.05",
    "M18.43 7.65a2.4 1 63.6 0 1 2.14 4.3 2.4 1 63.6 0 1-2.14-4.3z",
    "M13 19.5h6a3 3 0 0 1-6 0z",
  ],
  idli: [
    "M2.5 16.5c0 1.9 4.3 3.5 9.5 3.5s9.5-1.6 9.5-3.5",
    "M4 15.5c0-2.8 1.8-4.5 4-4.5s4 1.7 4 4.5M12 15.5c0-2.8 1.8-4.5 4-4.5s4 1.7 4 4.5",
    "M3 15.5h18",
    "M8 8c-.5-.7.5-1.3 0-2M16 8c-.5-.7.5-1.3 0-2",
  ],
  biryani: [
    "M3 12h18",
    "M4 12v1.5c0 3.6 3.6 6.5 8 6.5s8-2.9 8-6.5V12",
    "M6 12a6 3.5 0 0 1 12 0",
    "M11 7.3h2M12 7.3V6",
    "M8.5 4.5c-.5-.7.5-1.3 0-2M15.5 4.5c-.5-.7.5-1.3 0-2",
  ],
  rice: [
    "M3 12h18c0 4.4-4 8-9 8s-9-3.6-9-8z",
    "M6 12c.5-3 3-5 6-5s5.5 2 6 5",
    "M10 9.6h.01M13 9h.01M12 10.8h.01M15 10.6h.01M8.6 11h.01",
  ],
  noodles: [
    "M3 13h18c0 4-4 7-9 7s-9-3-9-7z",
    "M8 13c0-2 1.2-2.4 1.2-4.4M11 13c0-2 1.2-2.6 1.2-5M14 13c0-1.6.8-2.2 1-3.4",
    "M13.5 3.5l-1.8 7M19.5 4l-4.6 6.5",
  ],
  paratha: [
    "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z",
    "M7.8 9.6c1-.9 2.3-1.1 3.4-.6M13.4 15.2c1.1.2 2.1-.2 2.9-1M8.6 15.2c.6.4 1.4.5 2.1.3M15.2 9.4c.5.3.9.8 1 1.4",
    "M12 12h.01M10.2 11.6h.01M14 11.4h.01M12.6 9.2h.01",
  ],
  roll: [
    "M4 15.5 14.5 5M8.5 20 19 9.5",
    "M14.5 5a3.2 3.2 0 0 1 4.5 4.5",
    "M4 15.5c-1 1.7.5 4 2.3 4.4.9.2 1.6.1 2.2.1",
    "M6.5 13l4.5 4.5",
    "M16 7.2l.8.8M15.3 8.9h.01",
  ],
  panipuri: [
    "M2.5 19h19",
    "M10.2 15a3.2 3.2 0 1 1-6.4 0 3.2 3.2 0 0 1 6.4 0zM20.2 15a3.2 3.2 0 1 1-6.4 0 3.2 3.2 0 0 1 6.4 0z",
    "M15.2 9.5a3.2 3.2 0 1 1-6.4 0 3.2 3.2 0 0 1 6.4 0z",
    "M6.2 13.4a.9.6 0 0 0 1.6 0M16.2 13.4a.9.6 0 0 0 1.6 0M11.2 7.9a.9.6 0 0 0 1.6 0",
  ],
  chaat: [
    "M6 9h12l-6 12z",
    "M6 9c.4-2 2-3.2 3.2-3 1-1.7 3.6-1.9 4.6-.2 1.2-.6 3 .6 3.2 3.2",
    "M9.5 7h.01M12 6h.01M14.5 7.2h.01",
  ],
  thali: [
    "M2 16.5c0 1.4 4.5 2.5 10 2.5s10-1.1 10-2.5",
    "M2 16.5c0-1 4.5-1.8 10-1.8s10 .8 10 1.8",
    "M3.5 11.5h6c0 2-1.3 3.3-3 3.3s-3-1.3-3-3.3zM14.5 11.5h6c0 2-1.3 3.3-3 3.3s-3-1.3-3-3.3z",
    "M9.5 14.7c0-3 1.1-4.7 2.5-4.7s2.5 1.7 2.5 4.7",
  ],
  crab: [
    "M7 13.5c0-2.2 2.2-3.5 5-3.5s5 1.3 5 3.5-2.2 3.5-5 3.5-5-1.3-5-3.5z",
    "M10.5 10.2V8.6M13.5 10.2V8.6",
    "M7.6 12 5 8.6c-1.5-.4-2.1-2.4-1.1-3.5 1 1 2 1.2 3 1M16.4 12 19 8.6c1.5-.4 2.1-2.4 1.1-3.5-1 1-2 1.2-3 1",
    "M7.2 14.6l-2.7 1.4M7.9 16.1l-2.3 2.3M16.8 14.6l2.7 1.4M16.1 16.1l2.3 2.3",
  ],
  sweets: [
    "M3 12h18c0 4.4-4 8-9 8s-9-3.6-9-8z",
    "M11.5 9.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM17.5 9.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z",
    "M6 15c1.8.7 3.8 1 6 1s4.2-.3 6-1",
  ],
  chikki: [
    "M4 9.5 17 5.5a1.5 1.5 0 0 1 1.9 1L20.5 12a1.5 1.5 0 0 1-1 1.9L6.5 18a1.5 1.5 0 0 1-1.9-1L3 11.4a1.5 1.5 0 0 1 1-1.9z",
    "M8 12h.01M11 10.6h.01M14 9.6h.01M10 14.6h.01M13.5 13.2h.01M16.5 11.8h.01",
  ],
};

const LUCIDE: Partial<Record<DishKind, LucideIcon>> = {
  bun: Hamburger,
  vada: Donut,
  fish: Fish,
  prawn: Shrimp,
  salad: Salad,
  cake: CakeSlice,
  custard: IceCreamBowl,
  curry: Soup,
  plate: UtensilsCrossed,
};

export function DishSketch({ name, className }: { name: string; className?: string }) {
  const kind = dishKind(name);
  const Icon = LUCIDE[kind];
  const props = { className: cn("size-full", className), strokeWidth: 1.5, "aria-hidden": true } as const;
  if (Icon) return <Icon {...props} />;
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" {...props}>
      {(DRAWN[kind] ?? []).map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}
