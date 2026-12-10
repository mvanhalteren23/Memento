import { z } from "zod";
import { aiJudgeClose } from "@/lib/ai";
import { scriptOwner } from "@/lib/google/owner";
import { HttpError } from "@/lib/http";
import { route } from "@/lib/session";
import { ingestSent, MAX_SENT_PER_CALL } from "@/lib/suggest/ingest";

export const maxDuration = 60;

const Body = z.object({
  messages: z
    .array(
      z.object({
        id: z.string().min(1).max(200),
        threadId: z.string().min(1).max(200),
        to: z.string().max(1000).nullish(),
        subject: z.string().max(1000).nullish(),
        date: z.string().max(100),
        bodyText: z.string().max(10_000).nullish(),
        attachmentNames: z.array(z.string().max(300)).max(50).nullish(),
      }),
    )
    .max(MAX_SENT_PER_CALL),
});

/** Apps Script -> Matt's sent replies in tracked threads. Can only create pending "Looks done?" suggestions. */
export const POST = route(async (req: Request) => {
  const user = await scriptOwner(req);
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, `Send at most ${MAX_SENT_PER_CALL} messages`);
  return Response.json(await ingestSent(user, parsed.data.messages, aiJudgeClose));
});
