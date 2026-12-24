import { z } from "zod";
import { aiJudgeAsks } from "@/lib/ai";
import { scriptOwner } from "@/lib/google/owner";
import { HttpError } from "@/lib/http";
import { route } from "@/lib/session";
import { ingestAsks, MAX_ASKS_PER_CALL } from "@/lib/suggest/ingest";

export const maxDuration = 60;

const Body = z.object({
  messages: z
    .array(
      z.object({
        id: z.string().min(1).max(200),
        threadId: z.string().min(1).max(200),
        to: z.string().max(2000).nullish(),
        subject: z.string().max(1000).nullish(),
        date: z.string().max(100),
        bodyText: z.string().max(4000).nullish(),
        attachmentNames: z.array(z.string().max(300)).max(50).nullish(),
      }),
    )
    .max(MAX_ASKS_PER_CALL),
});

/**
 * Apps Script -> mail Matt sent (his words only, ~2k chars, attachment names only).
 * Can only create pending "Waiting on …" suggestions. Owner only (script token).
 */
export const POST = route(async (req: Request) => {
  const user = await scriptOwner(req);
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, `Send at most ${MAX_ASKS_PER_CALL} messages`);
  return Response.json(await ingestAsks(user, parsed.data.messages, aiJudgeAsks));
});
