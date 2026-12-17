/**
 * Shopping mode (the shared Home list). Pure: aisles, a small keyword guess used before the AI
 * has sorted a quick-added item, store names ("at Costco"), and the duplicate key ("milk" = "Milk").
 */

export const AISLES = ["produce", "dairy_eggs", "meat_fish", "bakery", "pantry", "frozen", "drinks", "household", "personal_care", "other"] as const;
export type Aisle = (typeof AISLES)[number];

export const AISLE_LABEL: Record<Aisle, string> = {
  produce: "Produce",
  dairy_eggs: "Dairy & eggs",
  meat_fish: "Meat & fish",
  bakery: "Bakery",
  pantry: "Pantry",
  frozen: "Frozen",
  drinks: "Drinks",
  household: "Household",
  personal_care: "Personal care & pharmacy",
  other: "Other",
};

export function normalizeAisle(v: unknown): Aisle | null {
  if (typeof v !== "string") return null;
  const k = v.trim().toLowerCase().replace(/[\s&-]+/g, "_").replace(/_+/g, "_");
  if ((AISLES as readonly string[]).includes(k)) return k as Aisle;
  const alias: Record<string, Aisle> = {
    dairy: "dairy_eggs", eggs: "dairy_eggs", dairy_and_eggs: "dairy_eggs", meat: "meat_fish", fish: "meat_fish", meat_and_fish: "meat_fish",
    personal_care_pharmacy: "personal_care", personal_care_and_pharmacy: "personal_care", pharmacy: "personal_care", beverages: "drinks",
  };
  return alias[k] ?? null;
}

const WORDS: [Aisle, string[]][] = [
  ["produce", ["apple", "apples", "banana", "bananas", "lettuce", "spinach", "tomato", "tomatoes", "onion", "onions", "potato", "potatoes", "carrot", "carrots", "avocado", "avocados", "lemon", "lemons", "lime", "limes", "berries", "strawberries", "blueberries", "grapes", "cucumber", "peppers", "garlic", "broccoli", "fruit", "veggies", "vegetables", "salad", "kale", "mushrooms", "oranges", "celery", "herbs", "cilantro"]],
  ["dairy_eggs", ["milk", "eggs", "egg", "cheese", "butter", "yogurt", "yoghurt", "cream", "sour cream", "cottage cheese", "oat milk", "almond milk"]],
  ["meat_fish", ["chicken", "beef", "pork", "bacon", "sausage", "sausages", "salmon", "fish", "shrimp", "turkey", "ham", "steak", "ground beef", "mince", "tuna steak"]],
  ["bakery", ["bread", "bagels", "bagel", "buns", "tortillas", "croissants", "muffins", "baguette", "pita", "wraps"]],
  ["frozen", ["ice cream", "frozen", "frozen peas", "frozen berries", "popsicles", "frozen pizza"]],
  ["drinks", ["coffee", "tea", "juice", "pop", "soda", "beer", "wine", "sparkling water", "water", "kombucha"]],
  ["household", ["paper towels", "paper towel", "toilet paper", "dish soap", "detergent", "laundry", "garbage bags", "trash bags", "foil", "cling wrap", "batteries", "light bulbs", "dog food", "cat food", "cat litter", "sponges", "cleaner", "printer ink", "ziploc"]],
  ["personal_care", ["shampoo", "conditioner", "toothpaste", "toothbrush", "deodorant", "soap", "diapers", "wipes", "vitamins", "tylenol", "advil", "ibuprofen", "sunscreen", "floss", "razors", "lotion", "bandaids", "band-aids", "medicine", "prescription"]],
  ["pantry", ["rice", "pasta", "flour", "sugar", "oil", "olive oil", "cereal", "oats", "beans", "canned", "soup", "peanut butter", "jam", "honey", "salt", "spices", "crackers", "chips", "snacks", "nuts", "ketchup", "mustard", "mayo", "vinegar", "sauce", "tuna", "granola", "baking soda", "syrup"]],
];

/** A best guess from the words alone (used before the AI sort, and as its fallback). */
export function guessAisle(title: string): Aisle {
  const t = ` ${title.toLowerCase().replace(/[^a-z\s-]/g, " ").replace(/\s+/g, " ")} `;
  let best: { aisle: Aisle; len: number } | null = null;
  for (const [aisle, words] of WORDS) {
    for (const w of words) {
      if (t.includes(` ${w} `) && (!best || w.length > best.len)) best = { aisle, len: w.length };
    }
  }
  return best?.aisle ?? "other";
}

const LEAD = /^(?:please\s+)?(?:(?:can you|could you|we need to|need to|need|we need|remember to|don'?t forget to|remind me to)\s+)?(?:buy|grab|get|pick up|pickup|order|restock|we'?re out of|out of)\s+(?:some\s+|more\s+|a\s+|an\s+)?/i;

/** "grab milk at Costco" -> { item: "milk", store: "Costco" }. The store is only taken from "at/from <Name>". */
export function splitStore(text: string): { item: string; store: string | null } {
  let t = text.trim().replace(/[.!]+$/, "");
  let store: string | null = null;
  const m = /\s+(?:at|from)\s+(?:the\s+)?([A-Z][\w'&.-]*(?:\s+[A-Z][\w'&.-]*){0,2})\s*$/.exec(t);
  if (m) {
    store = m[1].trim().slice(0, 40);
    t = t.slice(0, m.index).trim();
  }
  return { item: t, store };
}

/** A clean shopping title: "Grab some milk" -> "Milk". */
export function shoppingTitle(text: string): string {
  const t = text.replace(LEAD, "").replace(/\s+/g, " ").trim();
  if (!t) return text.trim();
  return (t.charAt(0).toUpperCase() + t.slice(1)).slice(0, 80);
}

/** Key for the duplicate guard: case, articles, plural "s" and punctuation don't matter. */
export function shoppingKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/[×x]\s*\d+\s*$/, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\b(some|more|a|an|the)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .map((w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w))
    .join(" ");
}

/** "Milk ×2" when bumped. */
export function withQty(title: string, qty: number): string {
  return qty > 1 ? `${title} ×${qty}` : title;
}

/** Group open items by aisle, in aisle order; ticked (done) items sink to the end of their group. */
export function groupByAisle<T extends { aisle: string | null; status: string; title: string }>(items: T[]): { aisle: Aisle; items: T[] }[] {
  const out: { aisle: Aisle; items: T[] }[] = [];
  for (const a of AISLES) {
    const list = items.filter((i) => (normalizeAisle(i.aisle) ?? "other") === a);
    if (!list.length) continue;
    list.sort((x, y) => Number(x.status === "done") - Number(y.status === "done"));
    out.push({ aisle: a, items: list });
  }
  return out;
}
