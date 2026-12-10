/**
 * Ingest text messages from Matt's linked Android phone (owner only).
 *
 *  - From Naomi (sender matches her contact names): straight into Matt's Inbox as items,
 *    tagged "from Naomi". A texted list becomes one item per line.
 *  - From anyone else: pending suggestions only, via the same extraction rules as email.
 *
 * Idempotent per message id. AI and the capture door are injected so this can be tested.
 */
import type { User } from "@prisma/client";
import { prismaCaptureRepo } from "../capture-repo";
import { saveCapture } from "../capture";
import { prisma } from "../db";
import { isAllowed } from "../env";
import { HttpError } from "../http";
import { EmailIn, normalizeEmailSuggestions } from "./email";
import { MAX_EMAIL_ATTEMPTS } from "./ingest";
import { APP_LABEL, isChitChat, isPartnerSender, MAX_MESSAGE_CHARS, MessageIn, partnerNames, splitList } from "./message";

export const MAX_MESSAGES_PER_CALL = 20;
/** AI calls per request (Naomi's messages need none). */
export const MAX_MESSAGE_AI_CALLS = 10;

export type MessageExtractor = (msg: MessageIn, now: Date) => Promise<unknown>;
/** Called for each new capture (the route sorts it in the background with after()). */
export type OnCapture = (captureId: string) => void;

/** Names that count as Naomi for this owner, and the name items are tagged with ("from Naomi"). */
export async function namesForPartner(user: User): Promise<{ names: string[]; label: string }> {
  const partners = await prisma.user.findMany({ where: { id: { not: user.id }, role: "partner" }, select: { name: true, email: true }, orderBy: { createdAt: "asc" } });
  const memento = partners.filter((p) => isAllowed(p.email)).map((p) => p.name);
  const names = partnerNames(user.partnerContactNames, memento);
  return { names, label: memento[0] ?? names[0] ?? "Naomi" };
}

export async function ingestMessages(user: User, messages: MessageIn[], extract: MessageExtractor, onCapture: OnCapture, now = new Date()) {
  // Only Matt's own phone may send messages. A partner-linked device is refused.
  if (user.role !== "owner") throw new HttpError(403, "Only the owner's phone can send messages");
  const { names: naomi, label: partnerLabel } = await namesForPartner(user);
  const done: string[] = [];
  let inbox = 0;
  let suggestions = 0;
  let aiCalls = 0;

  for (const msg of messages.slice(0, MAX_MESSAGES_PER_CALL)) {
    const key = { userId_source_ref: { userId: user.id, source: "message" as const, ref: msg.id } };
    const seen = await prisma.ingestedRef.findUnique({ where: key });
    if (seen?.done) {
      done.push(msg.id);
      continue;
    }
    const text = msg.text.slice(0, MAX_MESSAGE_CHARS).trim();
    const said = isNaN(Date.parse(msg.timestamp)) ? now : new Date(Math.min(Date.parse(msg.timestamp), now.getTime()));

    if (isPartnerSender(msg.sender, naomi)) {
      // Naomi -> Inbox. Each list line is its own capture (sorted afterwards, like any capture).
      const parts = isChitChat(text) ? [] : splitList(text);
      for (let i = 0; i < parts.length; i++) {
        const { capture, created } = await saveCapture(
          prismaCaptureRepo,
          {
            userId: user.id,
            clientId: `msg-${msg.id}-${i + 1}`.slice(0, 100),
            rawText: parts[i],
            source: "message",
            context: { fromName: partnerLabel, app: msg.app, list: parts.length > 1 },
          },
          said,
        );
        if (created) {
          inbox++;
          onCapture(capture.id);
        }
      }
      await markDone(user.id, msg.id);
      done.push(msg.id);
      continue;
    }

    // Everyone else -> Suggested, same rules as email.
    if (isChitChat(text)) {
      await markDone(user.id, msg.id);
      done.push(msg.id);
      continue;
    }
    if (aiCalls >= MAX_MESSAGE_AI_CALLS) break;
    aiCalls++;
    try {
      const asEmail: EmailIn = { id: msg.id, from: msg.sender, subject: APP_LABEL[msg.app], date: said.toISOString(), bodyText: text };
      const drafts = normalizeEmailSuggestions(await extract({ ...msg, text }, now), { email: asEmail, now });
      await prisma.$transaction(async (tx) => {
        for (const d of drafts) {
          const r = await tx.suggestion.createMany({
            data: [
              {
                userId: user.id,
                source: "message",
                sourceRef: d.sourceRef,
                threadId: msg.conversation,
                title: d.title,
                kind: d.kind,
                person: d.person,
                dueAt: d.dueAt,
                remindAt: d.remindAt,
                sender: msg.sender.replace(/\s+/g, " ").trim().slice(0, 100),
                subject: APP_LABEL[msg.app],
                reason: d.reason,
              },
            ],
            skipDuplicates: true,
          });
          suggestions += r.count;
        }
        await tx.ingestedRef.upsert({
          where: key,
          update: { done: true, attempts: { increment: 1 } },
          create: { userId: user.id, source: "message", ref: msg.id, done: true, attempts: 1 },
        });
      });
      done.push(msg.id);
    } catch (e) {
      console.error("message extract failed", e instanceof Error ? e.message : "unknown");
      const r = await prisma.ingestedRef.upsert({ where: key, update: { attempts: { increment: 1 } }, create: { userId: user.id, source: "message", ref: msg.id, attempts: 1 } });
      if (r.attempts >= MAX_EMAIL_ATTEMPTS) {
        await prisma.ingestedRef.update({ where: key, data: { done: true } });
        done.push(msg.id);
      }
    }
  }
  await prisma.user.update({ where: { id: user.id }, data: { messagesSyncedAt: now } });
  return { done, inbox, suggestions };
}

async function markDone(userId: string, ref: string) {
  await prisma.ingestedRef.upsert({
    where: { userId_source_ref: { userId, source: "message", ref } },
    update: { done: true, attempts: { increment: 1 } },
    create: { userId, source: "message", ref, done: true, attempts: 1 },
  });
}
