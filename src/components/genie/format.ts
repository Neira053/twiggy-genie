/** Display helpers shared by the chat cards and the ticket. */

export const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
