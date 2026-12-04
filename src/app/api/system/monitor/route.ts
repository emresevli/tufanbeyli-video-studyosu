import { handle } from "@/server/lib/api";
import { liveSnapshot } from "@/server/services/system-monitor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Canli donanim (CPU/RAM/GPU). Ucuz: istek basina en fazla bir nvidia-smi, es zamanli istekler birlesir. */
export async function GET() {
  return handle(async () => liveSnapshot());
}
