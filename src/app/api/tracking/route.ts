import { handle } from "@/server/lib/api";
import { collectTracking } from "@/server/services/tracking";
import { addDays } from "@/lib/tracking";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET ?fresh=1 → bütün kanalların YouTube/Instagram sayıları, son 90 günlük kayıt ve farklar (yalnız okuma). */
export async function GET(request: Request) {
  return handle(async () => {
    const fresh = new URL(request.url).searchParams.get("fresh") === "1";
    const r = await collectTracking({ fresh });
    const from = addDays(r.day, -90);
    return { ...r, history: r.history.filter((h) => h.day >= from) };
  });
}
