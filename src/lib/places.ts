/**
 * Place reminders: finding "when I get home", "at Costco", "next time I'm at the hardware store"
 * in a capture. Pure. Only saved place names/aliases are matched; an unknown name is kept as
 * placeName so the item can ask "Set this place?". Time words are left to dates.ts.
 */

export type PlaceRef = { id: string; name: string; aliases: string[] };
export type PlaceMatch = { placeId: string | null; placeName: string; trigger: "arrive" | "leave"; phrase: string };

export const DEFAULT_RADIUS_M = 150;
export const MAX_GEOFENCES = 100;

export const placeKey = (s: string) =>
  s
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/^(the|my|our)\s+/, "")
    .replace(/'s$/, "")
    .replace(/[^\p{L}\p{N}\s'-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

function findPlace(name: string, places: PlaceRef[]): PlaceRef | null {
  const k = placeKey(name);
  if (!k) return null;
  return places.find((p) => [p.name, ...p.aliases].some((n) => placeKey(n) === k)) ?? null;
}

const NAME = "((?:the |my |our )?[\\p{L}\\p{N}'’&.-]+(?: [\\p{L}\\p{N}'’&.-]+){0,3})";
const STOP = /\b(at|on|by|before|after|tomorrow|today|tonight|this|next|in|for|to|and|then|so|because|around|get|grab|buy|pick|check|call|text|email|water|take|drop|return|ask|remind|send|bring|put|look|find|remember|please|i|we)\b.*$/i;

/** Strong place phrases: an unknown name here still becomes a "Set this place?" prompt. */
const STRONG: { re: RegExp; trigger: "arrive" | "leave" }[] = [
  { re: new RegExp(`\\bwhen(?:ever)? (?:i|we) (?:leave|head out of|get out of) ${NAME}`, "iu"), trigger: "leave" },
  { re: new RegExp(`\\bon (?:my|the) way out of ${NAME}`, "iu"), trigger: "leave" },
  { re: new RegExp(`\\b(?:when(?:ever)?|next time|once) (?:i|we)(?:'m| am|'re| are)? (?:get|arrive|go|stop|am|is|are|'m|'re|next)?\\s*(?:at|to|by|into|in) ${NAME}`, "iu"), trigger: "arrive" },
  { re: new RegExp(`\\bnext time (?:i|we)(?:'m| am|'re| are) (?:at|in|by) ${NAME}`, "iu"), trigger: "arrive" },
];

/** Home has its own idioms: "when I get home", "when I'm home", "once home". */
const HOME_ARRIVE = /\b(?:when(?:ever)?|once|next time) (?:i|we)?(?:'m| am|'re| are)? ?(?:get |arrive |am |is )?(?:back )?home\b/i;
const HOME_LEAVE = /\bwhen(?:ever)? (?:i|we) leave (?:the )?(?:house|home)\b/i;

function cut(raw: string): string {
  return raw.replace(STOP, "").replace(/[,.;!?].*$/, "").trim();
}

/**
 * Finds a place phrase in text. Saved places win; strong phrases with an unknown name return
 * placeId null (ask "Set this place?"); a bare "at X" only counts when X is a saved place.
 */
export function parsePlace(text: string, places: PlaceRef[]): PlaceMatch | null {
  const t = ` ${text.replace(/\s+/g, " ")} `;
  const home = findPlace("home", places);
  if (HOME_LEAVE.test(t)) return { placeId: home?.id ?? null, placeName: home?.name ?? "Home", trigger: "leave", phrase: HOME_LEAVE.exec(t)![0].trim() };
  if (HOME_ARRIVE.test(t)) return { placeId: home?.id ?? null, placeName: home?.name ?? "Home", trigger: "arrive", phrase: HOME_ARRIVE.exec(t)![0].trim() };

  for (const { re, trigger } of STRONG) {
    const m = re.exec(t);
    if (!m) continue;
    const name = cut(m[1]);
    if (!name || /^\d/.test(name)) continue;
    // Longest known prefix first ("Costco on Marine" -> Costco).
    const words = name.split(" ");
    for (let n = words.length; n >= 1; n--) {
      const p = findPlace(words.slice(0, n).join(" "), places);
      if (p) return { placeId: p.id, placeName: p.name, trigger, phrase: m[0].trim() };
    }
    const clean = name.replace(/^(the|my|our)\s+/i, "");
    if (clean.length >= 2 && clean.length <= 40) return { placeId: null, placeName: titleCase(clean), trigger, phrase: m[0].trim() };
  }

  // Bare "at X" / "from X": saved places only (so "call Dave at 5" or "meet at noon" never match).
  const bare = new RegExp(`\\b(?:at|from|in) ${NAME}`, "giu");
  for (const m of t.matchAll(bare)) {
    const words = cut(m[1]).split(" ");
    for (let n = words.length; n >= 1; n--) {
      const p = findPlace(words.slice(0, n).join(" "), places);
      if (p) return { placeId: p.id, placeName: p.name, trigger: "arrive", phrase: m[0].trim() };
    }
  }
  return null;
}

function titleCase(s: string): string {
  return s.replace(/\b\p{L}/gu, (c) => c.toUpperCase());
}

/** Is a lat/lng/radius sane? */
export function validPoint(lat: number, lng: number, radiusM: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && radiusM >= 50 && radiusM <= 5000;
}
