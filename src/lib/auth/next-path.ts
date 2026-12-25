/**
 * Where to go after signing in, from ?next=. Only paths inside this app are allowed
 * ("/group/abc"), never another site ("//evil.test", "https://...", "/\\evil.test"),
 * so a link can't use sign-in to send someone elsewhere.
 */
export function safeNextPath(raw: unknown): string {
  if (typeof raw !== "string" || raw.length > 300) return "/";
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return "/";
  if (/[\u0000-\u001f]/.test(raw)) return "/";
  return raw;
}
