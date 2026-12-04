import { z } from "zod";
import { aiJudgePrep } from "@/lib/ai";
import { scriptOwner } from "@/lib/google/owner";
import { HttpError } from "@/lib/http";
import { route } from "@/lib/session";
import { ingestCalendar, MAX_EVENTS_PER_CALL } from "@/lib/suggest/ingest";

export const maxDuration = 60;

const Body = z.object({
  windowStart: z.string().datetime(),
  windowEnd: z.string().datetime(),
  events: z
    .array(
      z.object({
        id: z.string().min(1).max(1024),
        calendarId: z.string().min(1).max(1024),
        title: z.string().max(1000).default(""),
        start: z.string().datetime({ offset: true }),
        end: z.string().datetime({ offset: true }),
        allDay: z.boolean().default(false),
        location: z.string().max(1000).nullish(),
        attendeeCount: z.number().int().min(0).default(0),
        descriptionSnippet: z.string().max(2000).nullish(),
        link: z.string().max(2000).nullish(),
      }),
    )
    .max(MAX_EVENTS_PER_CALL),
});

/** Apps Script -> next 14 days of events (Memento calendar excluded). Replaces that window. */
export const POST = route(async (req: Request) => {
  const user = await scriptOwner(req);
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "Bad calendar payload");
  const b = parsed.data;
  const windowStart = new Date(b.windowStart);
  const windowEnd = new Date(b.windowEnd);
  if (!(windowEnd > windowStart) || windowEnd.getTime() - windowStart.getTime() > 31 * 86400e3) throw new HttpError(400, "Bad window");
  const res = await ingestCalendar(user, { windowStart, windowEnd, events: b.events }, process.env.ANTHROPIC_API_KEY ? aiJudgePrep : null);
  return Response.json(res);
});
