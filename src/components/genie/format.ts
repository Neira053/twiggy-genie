/** Display helpers shared by the chat cards and the ticket. */

export const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** "2:41 pm", in India time. */
export const clockTime = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" });
