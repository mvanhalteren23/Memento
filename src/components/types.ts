import type { Repeat } from "@/lib/repeat";

export type UIItem = {
  projectId?: string | null;
  repeat?: Repeat | null;
  /** Gmail thread, for items accepted from an email. */
  sourceThreadId?: string | null;
  doneAt?: string | Date | null;
  id: string;
  title: string;
  body: string | null;
  kind: "todo" | "followup" | "idea" | "note" | "waiting";
  area: "work" | "home" | null;
  status: "inbox" | "today" | "done" | "dropped";
  person: string | null;
  needsCheck: boolean;
  visibility: "private" | "shared_home";
  dueAt: string | Date | null;
  remindAt: string | Date | null;
  todayReason: string | null;
  ownerId: string;
  assigneeId: string | null;
  createdAt: string | Date;
  owner?: { id: string; name: string } | null;
  assignee?: { id: string; name: string } | null;
  doneBy?: { id: string; name: string } | null;
  project?: { id: string; name: string } | null;
  /** "from Naomi": made from her text message. */
  fromName?: string | null;
  /** A sent reply suggests this may be done (owner only). */
  closeHint?: boolean;
  /** Shopping (shared Home list). */
  shopping?: boolean;
  aisle?: string | null;
  store?: string | null;
  qty?: number;
  /** Waiting on someone. */
  waitingSince?: string | Date | null;
  nudgeAfter?: string | Date | null;
  /** Place reminder. placeId null + placeName = "Set this place?". */
  placeId?: string | null;
  placeName?: string | null;
  placeTrigger?: "arrive" | "leave" | null;
};
export type PlaceUI = { id: string; name: string; aliases: string[]; lat: number; lng: number; radiusM: number };
export type Person = { id: string; name: string };
export type ProjectRef = { id: string; name: string; area: "work" | "home" };
