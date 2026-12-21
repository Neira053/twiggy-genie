/**
 * Dataset ids are R001..R120 and D0001..D3000. Agents sometimes drop the zero
 * padding or the case ("r7", "D10"), so ids are normalised before lookup.
 */

function normalize(raw: string, prefix: "R" | "D", width: number): string {
  const id = raw.trim().toUpperCase();
  const match = new RegExp(`^${prefix}?0*(\\d+)$`).exec(id);
  return match ? prefix + match[1].padStart(width, "0") : id;
}

export const normalizeRestaurantId = (raw: string) => normalize(raw, "R", 3);
export const normalizeDishId = (raw: string) => normalize(raw, "D", 4);
