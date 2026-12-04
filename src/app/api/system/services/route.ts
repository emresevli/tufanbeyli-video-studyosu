import { handle } from "@/server/lib/api";
import { servicesReport } from "@/server/services/system-monitor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Panel, Chatterbox, Seed-VC (saglik + son 30 kayit satiri), Flow tarayicisi ve yeniden baslatma durumu. */
export async function GET() {
  return handle(async () => servicesReport());
}
