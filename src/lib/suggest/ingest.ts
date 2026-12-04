/**
 * Ingest from the Google Apps Script. Everything here only ever creates *pending*
 * suggestions and calendar rows for the owner. AI calls are injected for tests.
 */
import type { User } from "@prisma/client";
import { prisma } from "../db";
import { EventLite, normalizePrep, prepCandidates } from "./calendar";
import { EmailIn, normalizeEmailSuggestions, senderName } from "./email";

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

