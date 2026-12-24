import { z } from "zod";
import { deletePrompt, editPrompt } from "@/lib/build/queue";
import { apiUser, HttpError, route } from "@/lib/session";

const Patch = z.object({ title: z.string().trim().min(1).max(80), body: z.string().trim().min(1).max(6000) }).partial();

export const PATCH = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await apiUser();
  const parsed = Patch.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "Bad prompt");
  return Response.json({ prompt: await editPrompt(user, (await ctx.params).id, parsed.data) });
});

export const DELETE = route(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await apiUser();
  return Response.json(await deletePrompt(user, (await ctx.params).id));
});
