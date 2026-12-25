/**
 * Suggestions that fit the time of day. Every Twiggy city is in India, so the
 * clock is India time. Used by the welcome screen's starters and by Genie's
 * instructions, so a vague "something nice" at 8 am gets breakfast ideas.
 */
export type MealTime = "breakfast" | "lunch" | "evening snacks" | "dinner" | "late night";

/** The hour (0-23) in India. */
export function indiaHour(now: Date): number {
  return Number(
    new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", hourCycle: "h23" }).format(now),
  );
}

export function mealTimeAt(now: Date): MealTime {
  const h = indiaHour(now);
  if (h >= 5 && h < 11) return "breakfast";
  if (h >= 11 && h < 16) return "lunch";
  if (h >= 16 && h < 19) return "evening snacks";
  if (h >= 19 && h < 23) return "dinner";
  return "late night";
}

/** Three things to tap on the welcome screen, for this time of day. */
export const STARTERS: Record<MealTime, [string, string, string]> = {
  breakfast: [
    "A quick breakfast under ₹200",
    "Idli or dosa that arrives in 30 minutes",
    "Something light, nothing fried",
  ],
  lunch: [
    "A filling lunch under ₹300",
    "A light lunch, nothing fried",
    "Something spicy under ₹300 that arrives in 30 minutes",
  ],
  "evening snacks": ["An evening snack under ₹150", "Something spicy to go with chai", "A dessert under ₹150"],
  dinner: [
    "Dinner for two under ₹600",
    "Something spicy under ₹300 that arrives in 30 minutes",
    "A dessert under ₹150",
  ],
  "late night": ["A late-night bite that arrives fast", "Something light before bed", "A dessert under ₹150"],
};
