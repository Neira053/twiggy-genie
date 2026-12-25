/** Display helpers shared by the chat cards and the ticket. */

export const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** "2:41 pm", in India time. */
export const clockTime = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" });

/** How a support ticket's kind of problem reads to the customer. */
export const TICKET_LABEL: Record<string, string> = {
  late: "Late order",
  missing_item: "Missing item",
  wrong_item: "Wrong item",
  quality: "Problem with the food",
  refund: "Refund request",
  other: "Other problem",
};

/** "25 Dec", in India time. */
export const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" });
