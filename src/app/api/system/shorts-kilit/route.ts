import { z } from "zod";
import { handle } from "@/server/lib/api";
import { resetShortsLock, shortsLockStatus } from "@/server/services/longform-shorts";

export const runtime = "nodejs";

const bodySchema = z.object({
  action: z.enum(["durum", "sifirla"]).default("durum"),
  projectId: z.string().optional(),
});

/**
 * Takılı panel Shorts kilidi (29.10): durum = running/upload bayrağı açık projeler; sifirla = yalnız 30 dk'dan eski ve
 * son 5 dk'da yükleme ilerlemesi olmayan bayrakları temizler. /api/system yazma = yönetici (x-panel-key çalışır).
 */
export async function POST(request: Request) {
  return handle(async () => {
    const { action, projectId } = bodySchema.parse(await request.json().catch(() => ({})));
    if (action === "sifirla") return { ...resetShortsLock(projectId), locks: shortsLockStatus() };
    return { locks: shortsLockStatus() };
  });
}
