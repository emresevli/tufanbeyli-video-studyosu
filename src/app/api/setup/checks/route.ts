import { handle } from "@/server/lib/api";
import { checkChrome, checkChromeProfile, checkFfmpeg, checkNode, checkPlaywright } from "@/server/lib/system-checks";
import { describeOpenAiKey } from "@/server/services/settings";
import { checkSessionStatus, isBrowserOpen } from "@/server/automation/browser";
import { prisma } from "@/server/db";
import { SEMANTIC_FALLBACKS } from "@/server/automation/selectors";

export const runtime = "nodejs";

/** Kurulum sihirbazi kontrol listesi. */
export async function GET() {
  return handle(async () => {
    const [ffmpegChecks, playwright, profile, openaiKey] = await Promise.all([
      checkFfmpeg(),
      checkPlaywright(),
      checkChromeProfile(),
      describeOpenAiKey(),
    ]);
    const node = checkNode();
    const chrome = checkChrome();
    const session = await checkSessionStatus();
    const selectorRecords = await prisma.flowSelector.findMany({ select: { key: true, value: true, required: true } });
    const totalSelectors = selectorRecords.length;
    const configuredSelectors = selectorRecords.filter((record) => record.value !== "").length;
    const usable = (record: { key: string; value: string }) => record.value !== "" || (SEMANTIC_FALLBACKS[record.key]?.length ?? 0) > 0;
    const usableSelectors = selectorRecords.filter(usable).length;
    const requiredMissing = selectorRecords.filter((record) => record.required && !usable(record)).map((record) => record.key);

    return {
      node,
      ffmpeg: ffmpegChecks.ffmpeg,
      ffprobe: ffmpegChecks.ffprobe,
      chrome,
      playwright,
      profile,
      openaiKey: {
        ok: openaiKey.present,
        label: "OpenAI API Anahtari",
        detail: openaiKey.present ? `Ayarli (${openaiKey.masked}, kaynak: ${openaiKey.source})` : "Anahtar girilmemis. Ayarlar ekranindan ekleyin.",
      },
      flowSession: {
        ok: session.status === "ready",
        label: "Flow Oturumu",
        detail: isBrowserOpen() ? session.detail : "Tarayici kapali. Kalibrasyon ekranindan Flow'u acin ve Google'a elle giris yapin.",
      },
      selectors: {
        ok: requiredMissing.length === 0,
        label: "Flow Secicileri",
        detail:
          requiredMissing.length > 0
            ? `Zorunlu secici eksik: ${requiredMissing.join(", ")} — Kalibrasyon ekranindan "Otomatik Kalibre Et"`
            : `${usableSelectors}/${totalSelectors} oge kullanilabilir (${configuredSelectors} kalibre edilmis, gerisi yerlesik tarifle). ` +
              (configuredSelectors === 0 ? "Ilk uretimden once \"Otomatik Kalibre Et\" onerilir." : "Hazir."),
      },
    };
  });
}
