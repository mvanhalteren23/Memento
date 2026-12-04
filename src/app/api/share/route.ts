import { randomUUID } from "node:crypto";
import { captureAndSort } from "@/lib/capture-flow";
import { currentUser } from "@/lib/session";

/** Web Share Target: Android "Share -> Memento" posts here as a form. */
export async function POST(req: Request) {
  const user = await currentUser();
  const base = new URL(req.url).origin;
  if (!user) return Response.redirect(`${base}/signin`, 303);
  const form = await req.formData();
  const title = String(form.get("title") ?? "").trim();
  const text = String(form.get("text") ?? "").trim();
  let url = String(form.get("url") ?? "").trim();
  // Many Android apps put the link inside `text`.
  if (!url) url = text.match(/https?:\/\/\S+/)?.[0] ?? "";
  const raw = [title, text.includes(url) ? text : [text, url].filter(Boolean).join("\n")].filter(Boolean).join("\n").trim();
  if (!raw) return Response.redirect(`${base}/share?status=empty`, 303);
  let host: string | null = null;
  try {
    host = url ? new URL(url).hostname : null;
  } catch {}
  await captureAndSort(
    { userId: user.id, clientId: `share-${randomUUID()}`, rawText: raw, source: "share", context: { sharedTitle: title || null, url: url || null, from: host } },
    user.name,
  );
  return Response.redirect(`${base}/share?status=saved`, 303);
}
