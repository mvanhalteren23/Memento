import { Client, Receiver } from "@upstash/qstash";
import { appUrl, hasQstash } from "./env";

/** QStash delivers one signed HTTP call at an exact time. Region set by QSTASH_URL (Matt's is US East). */
let client: Client | null = null;
function qstash(): Client {
  client ??= new Client({ token: process.env.QSTASH_TOKEN!, baseUrl: process.env.QSTASH_URL || undefined });
  return client;
}

export async function scheduleCall(path: string, body: Record<string, unknown>, at: Date): Promise<string | null> {
  if (!hasQstash()) {
    console.warn("QStash not configured; not scheduling", path);
    return null;
  }
  const res = await qstash().publishJSON({
    url: `${appUrl()}${path}`,
    body,
    notBefore: Math.max(Math.floor(at.getTime() / 1000), Math.floor(Date.now() / 1000)),
    retries: 3,
  });
  return "messageId" in res ? res.messageId : null;
}

export async function cancelCall(messageId: string | null | undefined): Promise<void> {
  if (!messageId || !hasQstash()) return;
  try {
    await qstash().messages.delete(messageId);
  } catch {
    // Already delivered or gone: fine.
  }
}

/** Verify a QStash webhook. Returns the parsed JSON body, or null if the signature is bad. */
export async function verifyQstash(req: Request): Promise<Record<string, unknown> | null> {
  const signature = req.headers.get("upstash-signature");
  const body = await req.text();
  if (!signature || !process.env.QSTASH_CURRENT_SIGNING_KEY || !process.env.QSTASH_NEXT_SIGNING_KEY) return null;
  const receiver = new Receiver({
    currentSigningKey: process.env.QSTASH_CURRENT_SIGNING_KEY,
    nextSigningKey: process.env.QSTASH_NEXT_SIGNING_KEY,
  });
  try {
    const ok = await receiver.verify({ signature, body, url: `${appUrl()}${new URL(req.url).pathname}` });
    if (!ok) return null;
    return JSON.parse(body);
  } catch {
    return null;
  }
}
