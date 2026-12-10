import { after } from "next/server";
import { z } from "zod";
import { aiExtractMessage } from "@/lib/ai";
import { todayFocus } from "@/lib/android/focus";
import { runSort } from "@/lib/capture-flow";
import { deviceUser } from "@/lib/devices";
import { HttpError, route } from "@/lib/session";
import { ingestMessages, MAX_MESSAGES_PER_CALL } from "@/lib/suggest/messages-ingest";

export const maxDuration = 60;

const Body = z.object({
  messages: z
    .array(
      z.object({
        id: z.string().regex(/^[A-Za-z0-9_-]{8,100}$/),
        app: z.enum(["messages", "whatsapp", "whatsapp_business"]),
        conversation: z.string().regex(/^[a-f0-9]{16,128}$/),
        sender: z.string().min(1).max(200),
        text: z.string().min(1).max(10_000),
        timestamp: z.string().datetime({ offset: true }),
      }),
    )
    .max(MAX_MESSAGES_PER_CALL),
});

/**
 * Matt's phone -> one-on-one Messages / WhatsApp texts (already filtered on the phone).
 * Naomi's go to his Inbox; everyone else's become pending suggestions. Owner's device only.
 */
export const POST = route(async (req: Request) => {
  const { user } = await deviceUser(req);
  if (user.role !== "owner") throw new HttpError(403, "Only the owner's phone can send messages");
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, `Send at most ${MAX_MESSAGES_PER_CALL} well-formed messages`);
  const sorts: string[] = [];
  const res = await ingestMessages(user, parsed.data.messages, aiExtractMessage, (id) => sorts.push(id));
  if (sorts.length) {
    after(async () => {
      for (const id of sorts) await runSort(id);
    });
  }
  // The database is awake anyway: hand the widget a fresh focus item.
  return Response.json({ ...res, ...(await todayFocus(user.id)) });
});
