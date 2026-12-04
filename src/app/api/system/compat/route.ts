import { handle } from "@/server/lib/api";
import { compatReport } from "@/server/services/system-monitor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Uyumluluk kontrolu + optimizasyon onerileri (60 sn onbellek; ?fresh=1 yeniden olcer). Salt okunur. */
export async function GET(request: Request) {
  return handle(async () => compatReport(new URL(request.url).searchParams.get("fresh") === "1"));
}
