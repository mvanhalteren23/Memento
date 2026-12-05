export type UIItem = {
  id: string;
  title: string;
  body: string | null;
  kind: "todo" | "followup" | "idea" | "note";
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
};
export type Person = { id: string; name: string };
export type ProjectRef = { id: string; name: string; area: "work" | "home" };
