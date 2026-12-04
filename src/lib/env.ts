/** Small typed accessors for environment variables. See .env.example. */

export function allowedEmails(): string[] {
  return (process.env.ALLOWED_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

export function isAllowed(email: string | null | undefined): boolean {
  return !!email && allowedEmails().includes(email.toLowerCase());
}

export function ownerEmail(): string {
  return (process.env.OWNER_EMAIL ?? allowedEmails()[0] ?? "").toLowerCase();
}

/** Public base URL that QStash calls back into (always production; previews sit behind Vercel auth). */
export function appUrl(): string {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  return "http://localhost:3000";
}

export const AI_SORT_MODEL = () => process.env.AI_SORT_MODEL || "claude-haiku-5-5";
export const AI_DRAFT_MODEL = () => process.env.AI_DRAFT_MODEL || "claude-sonnet-5-5";

export function hasQstash(): boolean {
  return !!process.env.QSTASH_TOKEN;
}
