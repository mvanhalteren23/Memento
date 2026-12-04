import { z } from "zod";
import { aiExtractEmail } from "@/lib/ai";
import { scriptOwner } from "@/lib/google/owner";
import { HttpError } from "@/lib/http";
import { route } from "@/lib/session";
import { ingestEmails, MAX_EMAILS_PER_CALL } from "@/lib/suggest/ingest";

export const maxDuration = 60;

const Body = z.object({
  messages: z
    .array(
      z.object({
        id: z.string().min(1).max(200),
        threadId: z.string().max(200).nullish(),
        from: z.string().max(500).default(""),
        subject: z.string().max(1000).default(""),
        date: z.string().max(100),
        snippet: z.string().max(2000).nullish(),
        bodyText: z.string().max(20_000).nullish(),
        link: z.string().max(2000).nullish(),
      }),
    )
    .max(MAX_EMAILS_PER_CALL),
});

/** Apps Script -> new Primary emails. Creates pending suggestions only. */
export const POST = route(async (req: Request) => {
  const user = await scriptOwner(req);
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, `Send at most ${MAX_EMAILS_PER_CALL} messages`);
  const res = await ingestEmails(user, parsed.data.messages, aiExtractEmail);
  return Response.json(res);
});
