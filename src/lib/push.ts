import webpush from "web-push";
import { prisma } from "./db";
import { appUrl } from "./env";

export type PushPayload = {
  title: string;
  body?: string;
  url?: string;
  tag?: string;
  itemId?: string;
  actions?: { action: "done" | "snooze"; title: string }[];
};

let configured = false;
function configure(): boolean {
  if (configured) return true;
  const pub = process.env.VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return false;
  // The subject identifies the sender to push services; the app URL works and keeps email addresses out of config.
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || appUrl(), pub, priv);
  configured = true;
  return true;
}

/** Send to every device the user has subscribed. Dead subscriptions are removed. */
export async function pushToUser(userId: string, payload: PushPayload): Promise<number> {
  if (!configure()) {
    console.warn("push skipped: VAPID keys not set");
    return 0;
  }
  const subs = await prisma.pushSubscription.findMany({ where: { userId } });
  let sent = 0;
  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify(payload),
          { TTL: 60 * 60 * 6, urgency: "high" },
        );
        sent++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) await prisma.pushSubscription.delete({ where: { id: s.id } }).catch(() => {});
        else console.error("push failed", code);
      }
    }),
  );
  return sent;
}
