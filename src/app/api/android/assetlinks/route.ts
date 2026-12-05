import { assetLinks } from "@/lib/android/assetlinks";

export const dynamic = "force-dynamic";

/** Served at /.well-known/assetlinks.json (see next.config.ts). No database. */
export async function GET() {
  return Response.json(assetLinks(), { headers: { "cache-control": "public, max-age=300" } });
}
