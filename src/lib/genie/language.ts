/** Hindi in Devanagari script: what the Hindi mic writes ("हाँ", not "haan"). */
export const hasDevanagari = (text: string) => /[\u0900-\u097F]/.test(text);
