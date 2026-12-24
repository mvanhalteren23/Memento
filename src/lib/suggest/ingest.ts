/**
 * Ingest from the Google Apps Script. Everything here only ever creates *pending*
 * suggestions and calendar rows for the owner. AI calls are injected for tests.
 */
import type { User } from "@prisma/client";
import { prisma } from "../db";
import { EventLite, normalizePrep, prepCandidates } from "./calendar";
import { EmailIn, normalizeEmailSuggestions, senderName } from "./email";
import { decideClose, SentIn, TaskForClose } from "./close";
import { normalizeAsks, SentAsk, skipAsk } from "./asks";
import { fromMatchesPerson } from "../waiting";

export const MAX_EMAILS_PER_CALL = 10;
export const MAX_EVENTS_PER_CALL = 500;
export const MAX_PREP_EVENTS_PER_CALL = 10;
export const MAX_EMAIL_ATTEMPTS = 3;

export type EmailExtractor = (email: EmailIn, now: Date) => Promise<unknown>;
export type PrepJudge = (events: EventLite[], now: Date) => Promise<unknown>;

/**
 * Returns the ids the script may consider finished (processed, already seen, or given up on
 * after MAX_EMAIL_ATTEMPTS). Ids not returned should be re-sent next run.
 */
export async function ingestEmails(user: User, emails: EmailIn[], extract: EmailExtractor, now = new Date()) {
  if (!user.emailSyncEnabled) return { paused: true, done: emails.map((e) => e.id), created: 0 };
  const done: string[] = [];
  let created = 0;
  let aiCalls = 0;
  for (const email of emails.slice(0, MAX_EMAILS_PER_CALL)) {
    const key = { userId_source_ref: { userId: user.id, source: "email" as const, ref: email.id } };
    const seen = await prisma.ingestedRef.findUnique({ where: key });
    if (seen?.done) {
      done.push(email.id);
      continue;
    }
    created += await suggestWaitingReplies(user, email);
    if (aiCalls >= MAX_EMAILS_PER_CALL) break;
    aiCalls++;
    try {
      const raw = await extract(email, now);
      const drafts = normalizeEmailSuggestions(raw, { email, now });
      await prisma.$transaction(async (tx) => {
        for (const d of drafts) {
          // createMany+skipDuplicates: an existing row (pending, accepted or dismissed) is never touched.
          const r = await tx.suggestion.createMany({
            data: [
              {
                userId: user.id,
                source: "email",
                sourceRef: d.sourceRef,
                threadId: email.threadId ?? null,
                title: d.title,
                body: d.body,
                kind: d.kind,
                person: d.person,
                dueAt: d.dueAt,
                remindAt: d.remindAt,
                link: safeLink(email.link),
                sender: senderName(email.from),
                subject: email.subject.slice(0, 300),
                reason: d.reason,
              },
            ],
            skipDuplicates: true,
          });
          created += r.count;
        }
        await tx.ingestedRef.upsert({
          where: key,
          update: { done: true, attempts: { increment: 1 } },
          create: { userId: user.id, source: "email", ref: email.id, done: true, attempts: 1 },
        });
      });
      done.push(email.id);
    } catch (e) {
      console.error("email extract failed", e instanceof Error ? e.message : "unknown");
      const r = await prisma.ingestedRef.upsert({
        where: key,
        update: { attempts: { increment: 1 } },
        create: { userId: user.id, source: "email", ref: email.id, attempts: 1 },
      });
      if (r.attempts >= MAX_EMAIL_ATTEMPTS) {
        await prisma.ingestedRef.update({ where: key, data: { done: true } });
        done.push(email.id);
      }
    }
  }
  await prisma.user.update({ where: { id: user.id }, data: { emailSyncedAt: now } });
  return { paused: false, done, created };
}

/**
 * "Dave replied — close?": an incoming email in the thread of an open waiting-on item, from that
 * person. Only ever a pending close_item suggestion (never closes anything). No AI involved.
 */
export async function suggestWaitingReplies(user: User, email: EmailIn): Promise<number> {
  if (!email.threadId) return 0;
  const waiting = await prisma.item.findMany({
    where: { ownerId: user.id, kind: "waiting", status: { in: ["inbox", "today"] }, sourceThreadId: email.threadId },
    select: { id: true, title: true, person: true, personEmail: true },
  });
  let n = 0;
  for (const w of waiting) {
    if (!fromMatchesPerson(email.from, w.person, w.personEmail)) continue;
    const r = await prisma.suggestion.createMany({
      data: [
        {
          userId: user.id,
          source: "email",
          type: "close_item",
          kind: "waiting",
          sourceRef: `replied:${w.id}:${email.id}`,
          threadId: email.threadId,
          itemId: w.id,
          title: w.title,
          person: w.person,
          reason: `${w.person ?? senderName(email.from) ?? "They"} replied — close?`,
          sender: senderName(email.from),
          subject: email.subject.slice(0, 300),
          link: safeLink(email.link),
        },
      ],
      skipDuplicates: true, // also covers "one pending close per item"
    });
    n += r.count;
  }
  return n;
}

export type CalendarEventIn = {
  id: string;
  calendarId: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  location?: string | null;
  attendeeCount: number;
  descriptionSnippet?: string | null;
  link?: string | null;
};

/** Replace the stored window with what the script sent, then maybe propose prep for meetings (once per event). */
export async function ingestCalendar(
  user: User,
  input: { windowStart: Date; windowEnd: Date; events: CalendarEventIn[] },
  judge: PrepJudge | null,
  now = new Date(),
) {
  if (!user.calendarSyncEnabled) return { paused: true, stored: 0, prep: 0 };
  const rows = input.events.slice(0, MAX_EVENTS_PER_CALL).map((e) => ({
    userId: user.id,
    eventId: e.id.slice(0, 1024),
    calendarId: e.calendarId.slice(0, 1024),
    title: (e.title || "(no title)").slice(0, 300),
    start: new Date(e.start),
    end: new Date(e.end),
    allDay: !!e.allDay,
    location: e.location?.slice(0, 300) ?? null,
    attendeeCount: Math.max(0, Math.min(10_000, Math.floor(e.attendeeCount || 0))),
    descriptionSnippet: e.descriptionSnippet?.slice(0, 500) ?? null,
    link: safeLink(e.link),
    syncedAt: now,
  }));
  await prisma.$transaction([
    prisma.calendarEvent.deleteMany({ where: { userId: user.id, start: { gte: input.windowStart, lt: input.windowEnd } } }),
    prisma.calendarEvent.createMany({ data: rows, skipDuplicates: true }),
  ]);

  let prep = 0;
  if (judge) {
    const candidates = prepCandidates(
      rows.map((r) => ({ ...r })),
      now,
    );
    const seen = await prisma.ingestedRef.findMany({
      where: { userId: user.id, source: "calendar", ref: { in: candidates.map((c) => c.eventId) } },
      select: { ref: true },
    });
    const fresh = candidates.filter((c) => !seen.some((s) => s.ref === c.eventId)).slice(0, MAX_PREP_EVENTS_PER_CALL);
    if (fresh.length) {
      try {
        const drafts = normalizePrep(await judge(fresh, now), fresh);
        await prisma.$transaction([
          prisma.suggestion.createMany({
            data: drafts.map((d) => ({
              userId: user.id,
              source: "calendar" as const,
              sourceRef: d.sourceRef,
              title: d.title,
              kind: "todo" as const,
              dueAt: d.dueAt,
              reason: d.reason,
              subject: d.eventTitle,
              link: rows.find((r) => r.eventId === d.sourceRef)?.link ?? null,
            })),
            skipDuplicates: true,
          }),
          prisma.ingestedRef.createMany({
            data: fresh.map((f) => ({ userId: user.id, source: "calendar" as const, ref: f.eventId, done: true, attempts: 1 })),
            skipDuplicates: true,
          }),
        ]);
        prep = drafts.length;
      } catch (e) {
        console.error("prep judge failed", e instanceof Error ? e.message : "unknown");
      }
    }
  }
  await prisma.user.update({ where: { id: user.id }, data: { calendarSyncedAt: now } });
  return { paused: false, stored: rows.length, prep };
}

/** Only https links to Google's own Gmail / Calendar hosts are kept (no javascript: or lookalike URLs). */
export function safeLink(link: string | null | undefined): string | null {
  if (!link) return null;
  try {
    const u = new URL(link);
    if (u.protocol !== "https:") return null;
    if (!["mail.google.com", "calendar.google.com", "www.google.com"].includes(u.hostname)) return null;
    return u.toString().slice(0, 1000);
  } catch {
    return null;
  }
}


/* ------------ "Looks done?" from Matt's sent replies ------------ */


export const MAX_SENT_PER_CALL = 10;
export type CloseJudge = (task: TaskForClose, sent: SentIn, now: Date) => Promise<unknown>;

/**
 * What the script may watch in Sent mail:
 *  - threadIds: threads of Matt's open, email-derived items. Only replies in these are read and sent.
 *  - watchThreadIds: threads with a pending email suggestion (they may become items before the
 *    script next calls in). The script only uses these to decide whether a run should call
 *    Memento; replies there are never sent unless the thread is in threadIds by then.
 */
export async function openEmailThreads(user: User) {
  if (!user.emailSyncEnabled) return { paused: true, since: null as string | null, threadIds: [] as string[], watchThreadIds: [] as string[] };
  const [items, pending] = await Promise.all([
    prisma.item.findMany({
      // Waiting-on threads close on THEIR reply (incoming mail), not on Matt's own replies.
      where: { ownerId: user.id, status: { in: ["inbox", "today"] }, sourceThreadId: { not: null }, kind: { not: "waiting" } },
      select: { sourceThreadId: true, createdAt: true },
      orderBy: { createdAt: "asc" },
      take: 400,
    }),
    prisma.suggestion.findMany({
      where: { userId: user.id, source: "email", type: "new_item", status: "pending", threadId: { not: null } },
      select: { threadId: true },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
  ]);
  const threadIds = [...new Set(items.map((i) => i.sourceThreadId!))];
  const watchThreadIds = [...new Set(pending.map((p) => p.threadId!))].filter((t) => !threadIds.includes(t));
  return { paused: false, since: items[0]?.createdAt.toISOString() ?? null, threadIds, watchThreadIds };
}

/**
 * For each sent reply in a tracked thread, ask whether it completes the open item(s) there.
 * Only ever creates a *pending* close_item suggestion. Idempotent per (item, sent message).
 */
export async function ingestSent(user: User, messages: SentIn[], judge: CloseJudge, now = new Date()) {
  if (!user.emailSyncEnabled) return { paused: true, done: messages.map((m) => m.id), created: 0 };
  const done: string[] = [];
  let created = 0;
  let aiCalls = 0;
  for (const sent of messages.slice(0, MAX_SENT_PER_CALL)) {
    const refKey = { userId_source_ref: { userId: user.id, source: "email" as const, ref: `sent:${sent.id}` } };
    if ((await prisma.ingestedRef.findUnique({ where: refKey }))?.done) {
      done.push(sent.id);
      continue;
    }
    const items = await prisma.item.findMany({
      where: { ownerId: user.id, sourceThreadId: sent.threadId, status: { in: ["inbox", "today"] }, kind: { not: "waiting" } },
      select: { id: true, title: true, body: true, person: true },
    });
    let failed = false;
    for (const item of items) {
      const sourceRef = `close:${item.id}:${sent.id}`;
      const exists = await prisma.suggestion.findFirst({
        where: { OR: [{ userId: user.id, source: "email", sourceRef }, { itemId: item.id, type: "close_item", status: "pending" }] },
        select: { id: true },
      });
      if (exists) continue;
      if (aiCalls >= MAX_SENT_PER_CALL * 2) {
        failed = true;
        break;
      }
      aiCalls++;
      try {
        const verdict = decideClose(await judge(item, sent, now), item, sent);
        if (!verdict.suggest) continue;
        const r = await prisma.suggestion.createMany({
          data: [
            {
              userId: user.id,
              source: "email",
              type: "close_item",
              sourceRef,
              threadId: sent.threadId,
              itemId: item.id,
              title: item.title,
              reason: verdict.reason,
              subject: (sent.subject ?? "").slice(0, 300),
              link: safeLink(`https://mail.google.com/mail/u/0/#all/${encodeURIComponent(sent.threadId)}`),
            },
          ],
          skipDuplicates: true, // also covers the one-pending-per-item unique index
        });
        created += r.count;
      } catch (e) {
        console.error("close judge failed", e instanceof Error ? e.message : "unknown");
        failed = true;
      }
    }
    if (failed) {
      const r = await prisma.ingestedRef.upsert({ where: refKey, update: { attempts: { increment: 1 } }, create: { userId: user.id, source: "email", ref: `sent:${sent.id}`, attempts: 1 } });
      if (r.attempts < MAX_EMAIL_ATTEMPTS) continue;
    }
    await prisma.ingestedRef.upsert({ where: refKey, update: { done: true }, create: { userId: user.id, source: "email", ref: `sent:${sent.id}`, done: true, attempts: 1 } });
    done.push(sent.id);
  }
  await prisma.user.update({ where: { id: user.id }, data: { emailSyncedAt: now } });
  return { paused: false, done, created };
}


/* ------------ "Waiting on Dave: quote" from Matt's sent mail ------------ */

export const MAX_ASKS_PER_CALL = 10;
export type AskJudge = (sent: SentAsk, now: Date) => Promise<unknown>;

/**
 * Sent mail -> pending "Waiting on …" suggestions (Matt approves, as with email to-dos).
 * Idempotent per sent message ("ask:<id>"); never creates items by itself.
 */
export async function ingestAsks(user: User, messages: SentAsk[], judge: AskJudge, now = new Date()) {
  if (!user.emailSyncEnabled) return { paused: true, done: messages.map((m) => m.id), created: 0 };
  const done: string[] = [];
  let created = 0;
  for (const sent of messages.slice(0, MAX_ASKS_PER_CALL)) {
    const key = { userId_source_ref: { userId: user.id, source: "email" as const, ref: `ask:${sent.id}` } };
    if ((await prisma.ingestedRef.findUnique({ where: key }))?.done) {
      done.push(sent.id);
      continue;
    }
    try {
      const drafts = skipAsk(sent, user.email) ? [] : normalizeAsks(await judge(sent, now), sent);
      await prisma.$transaction(async (tx) => {
        for (const d of drafts) {
          const r = await tx.suggestion.createMany({
            data: [
              {
                userId: user.id,
                source: "email",
                type: "new_item",
                kind: "waiting",
                sourceRef: d.sourceRef,
                threadId: sent.threadId,
                title: d.title,
                person: d.person,
                personEmail: d.personEmail,
                since: d.since,
                reason: d.reason,
                subject: (sent.subject ?? "").slice(0, 300),
                link: safeLink(`https://mail.google.com/mail/u/0/#all/${encodeURIComponent(sent.threadId)}`),
              },
            ],
            skipDuplicates: true,
          });
          created += r.count;
        }
        await tx.ingestedRef.upsert({ where: key, update: { done: true, attempts: { increment: 1 } }, create: { userId: user.id, source: "email", ref: `ask:${sent.id}`, done: true, attempts: 1 } });
      });
      done.push(sent.id);
    } catch (e) {
      console.error("ask judge failed", e instanceof Error ? e.message : "unknown");
      const r = await prisma.ingestedRef.upsert({ where: key, update: { attempts: { increment: 1 } }, create: { userId: user.id, source: "email", ref: `ask:${sent.id}`, attempts: 1 } });
      if (r.attempts >= MAX_EMAIL_ATTEMPTS) {
        await prisma.ingestedRef.update({ where: key, data: { done: true } });
        done.push(sent.id);
      }
    }
  }
  await prisma.user.update({ where: { id: user.id }, data: { emailSyncedAt: now } });
  return { paused: false, done, created };
}
