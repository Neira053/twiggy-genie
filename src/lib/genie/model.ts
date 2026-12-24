/**
 * Which LLM Genie uses.
 *
 * Default: Claude through Vercel AI Gateway. Deployed on Vercel, the gateway
 * authenticates with the project's OIDC token, so there is no API key to create,
 * share or leak. Elsewhere, set AI_GATEWAY_API_KEY.
 *
 * GENIE_MODEL switches the model, e.g. "google/gemini-3.8-flash". For a Google
 * model with GOOGLE_GENERATIVE_AI_API_KEY set, Genie calls Gemini directly instead;
 * with only that key set, Genie defaults to Gemini Flash Lite.
 */
import { google } from "@ai-sdk/google";
import { gateway, type LanguageModel } from "ai";

export const DEFAULT_GENIE_MODEL = "anthropic/claude-haiku-5.5";
/**
 * Used when a Gemini key is set and GENIE_MODEL isn't. Flash Lite because on
 * Gemini's free tier the other Flash models allow only 20 requests a day; Flash
 * Lite allows 500 (a Genie reply takes 2-4).
 */
export const DEFAULT_GEMINI_MODEL = "google/gemini-3.5-flash-lite";

/** Tolerates a value pasted with quotes or backticks, or with "GENIE_MODEL=" in front. */
function cleanModelId(raw: string | undefined): string {
  return (raw ?? "")
    .trim()
    .replace(/^GENIE_MODEL\s*=\s*/i, "")
    .replace(/^["'`]+|["'`]+$/g, "")
    .trim();
}

export function genieModelId(): string {
  const chosen = cleanModelId(process.env.GENIE_MODEL);
  if (chosen) return chosen;
  return process.env.GOOGLE_GENERATIVE_AI_API_KEY ? DEFAULT_GEMINI_MODEL : DEFAULT_GENIE_MODEL;
}

/** True when the model is Google's and the user brought their own Gemini key. */
function usesDirectGemini(modelId: string): boolean {
  return Boolean(process.env.GOOGLE_GENERATIVE_AI_API_KEY) && (modelId.startsWith("google/") || !modelId.includes("/"));
}

export function genieModel(): LanguageModel {
  const id = genieModelId();
  return usesDirectGemini(id) ? google(id.replace(/^google\//, "")) : gateway(id);
}

/** For the server log: which model a turn uses and how it's reached (never the key itself). */
export function genieModelRoute(): string {
  const id = genieModelId();
  if (usesDirectGemini(id)) return `${id} via the Gemini API`;
  const why = process.env.GOOGLE_GENERATIVE_AI_API_KEY
    ? "not a google/* model"
    : "GOOGLE_GENERATIVE_AI_API_KEY is not set";
  return `${id} via AI Gateway (${why})`;
}

/** Can Genie reach a model here? (On Vercel the gateway uses OIDC, so no key is needed.) */
export function genieConfigured(): boolean {
  if (usesDirectGemini(genieModelId())) return true;
  return Boolean(process.env.AI_GATEWAY_API_KEY || process.env.VERCEL_OIDC_TOKEN || process.env.VERCEL);
}

/**
 * Gemini 3 models think before answering, by default at length; with eight tools
 * that can take most of a minute. Genie's rules are enforced in code, so a short
 * think is enough. Older Gemini models and other providers get no options.
 */
export function genieProviderOptions(modelId = genieModelId()) {
  const id = modelId.replace(/^google\//, "");
  if (!/^gemini-3/.test(id)) return undefined;
  return { google: { thinkingConfig: { thinkingLevel: "low" as const } } };
}
