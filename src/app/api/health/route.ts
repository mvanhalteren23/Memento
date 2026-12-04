import { dateKey, formatTime, tzDataIsStale } from "@/lib/time";

/** Public, no data: confirms the server's idea of Vancouver time. */
export async function GET() {
  const now = new Date();
  return Response.json({
    ok: true,
    vancouver: `${dateKey(now)} ${formatTime(now)}`,
    tzdata: process.versions.tz ?? null,
    tzDataStaleCorrected: tzDataIsStale(),
    push: !!process.env.VAPID_PUBLIC_KEY,
    qstash: !!process.env.QSTASH_TOKEN,
    ai: !!process.env.ANTHROPIC_API_KEY,
  });
}
