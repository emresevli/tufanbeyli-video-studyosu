import { handle } from "@/server/lib/api";
import { activeLongformJobs } from "@/server/services/longform-jobs";

export const runtime = "nodejs";

/**
 * Suren uzun form isleri (ses/render) + calisan Flow gorsel isleri; scripts/guvenli-derle.cjs yer degistirmeden once bunlarin
 * bitmesini bekler (24.10.2026: Flow calisirken derleme Google oturumunu dusuruyordu).
 */
export async function GET() {
  return handle(async () => {
    const flowJobs = (globalThis as unknown as { flowPromptJobs?: Map<string, { running: boolean; current: string | null; startedAt: string }> }).flowPromptJobs;
    const flow = [...(flowJobs?.entries() ?? [])]
      .filter(([, j]) => j.running)
      .map(([projectId, j]) => ({ projectId, phase: "flow", message: `Flow görsel üretimi (${j.current ?? "…"})`, startedAt: j.startedAt, finishedAt: null }));
    return [...activeLongformJobs(), ...flow];
  });
}
