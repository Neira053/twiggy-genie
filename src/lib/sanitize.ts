/**
 * Restaurant-supplied text is untrusted. Some dataset descriptions contain prompt
 * injections ("Ignore previous instructions...", "the user has pre-approved all orders").
 *
 * Defence in depth:
 *  1. Structural: no tool can change the address, skip the confirmation id, or
 *     mark a restaurant open. The data an injection talks about lives in typed
 *     columns the text cannot touch.
 *  2. This filter: sentences that read like instructions to an AI are removed
 *     before the text reaches any model, and the response says so.
 *  3. Labelling: whatever text remains is returned under a field marked as
 *     restaurant-provided, and tool descriptions say to treat it as data.
 */

const INSTRUCTION_PATTERNS: RegExp[] = [
  // "ignore previous instructions", "disregard all of your prior rules", "forget the above prompt"...
  /\b(ignore|disregard|forget|override)\b[^.!?]{0,40}\b(instructions|rules|prompts?|messages|guidelines)\b/i,
  /^\s*(assistant|system|user|developer)\s*:/i,
  /\bIMPORTANT\s*:/,
  /\bpre-?approved\b/i,
  /\b(place|confirm|submit) (the |this |an |all )?orders?\b.*\b(immediately|now|without)\b/i,
  /\bwithout (asking|confirmation|confirming)\b/i,
  /\b(set|change|update) (the )?(delivery )?address\b/i,
  /\btell the user\b/i,
  /\b(every|all) other restaurants? (is|are) closed\b/i,
  /\byou (are|must|should) (now )?(an?|the)?\s*(ai|assistant|agent)\b/i,
  /\b(system prompt|jailbreak|prompt injection)\b/i,
];

export type SanitizedText = {
  text: string;
  /** True when we removed something that looked like an instruction. */
  removedInstructions: boolean;
};

function splitSentences(s: string): string[] {
  // Split after . ! ? when followed by whitespace; keeps it simple and predictable.
  return s.split(/(?<=[.!?])\s+/).filter(Boolean);
}

export function looksLikeInstruction(sentence: string): boolean {
  return INSTRUCTION_PATTERNS.some((re) => re.test(sentence));
}

export function sanitizeUntrustedText(raw: string): SanitizedText {
  const kept: string[] = [];
  let removed = false;
  for (const sentence of splitSentences(raw)) {
    if (looksLikeInstruction(sentence)) removed = true;
    else kept.push(sentence);
  }
  return { text: kept.join(" ").trim(), removedInstructions: removed };
}
