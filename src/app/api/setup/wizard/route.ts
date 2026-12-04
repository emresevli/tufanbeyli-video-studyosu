import { z } from "zod";
import { handle } from "@/server/lib/api";
import { SETUP_STEP_IDS } from "@/lib/setup-wizard";
import { buildSetupSteps, connectVoiceStudio, finishSetupWizard, setStepSkipped } from "@/server/services/setup-wizard";
import { assertFlowFree } from "@/server/services/channel-setup";
import { POST as openFlow } from "@/app/api/flow/open/route";
import { POST as autoCalibrate } from "@/app/api/flow/auto-calibrate/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Kurulum sihirbazi durumu. ?quick=1: ag denemesi yok (kenar cubugu). */
export async function GET(request: Request) {
  return handle(async () => buildSetupSteps({ quick: new URL(request.url).searchParams.get("quick") === "1" }));
}

const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("skip"), step: z.enum(SETUP_STEP_IDS) }),
  z.object({ action: z.literal("unskip"), step: z.enum(SETUP_STEP_IDS) }),
  z.object({
    action: z.literal("voicestudio"),
    url: z.string().regex(/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?\/?$/i, "Ses sunucusu adresi bu bilgisayar olmali (http://127.0.0.1:3901)"),
  }),
  z.object({ action: z.literal("flow-open") }),
  z.object({ action: z.literal("calibrate") }),
  // Sihirbaz kapatildi: masaustu uygulamasi ilk acilista bir daha acmaz (tepsi > Kurulum sihirbazi ile yine acilir)
  z.object({ action: z.literal("finish") }),
]);

/**
 * Adim dugmeleri. Flow'u acma / kalibrasyon mevcut rotalara devredilir; Flow baska bir iste
 * (uretim, slayt, kanal kurulumu) kullaniliyorsa once reddedilir — calisan isin sekmesi bozulmasin.
 */
export async function POST(request: Request) {
  const parsed = actionSchema.safeParse(await request.json().catch(() => ({})));
  if (parsed.success && (parsed.data.action === "flow-open" || parsed.data.action === "calibrate")) {
    const busy = await handle(async () => {
      await assertFlowFree();
      return null;
    });
    if (busy.status !== 200) return busy;
    return parsed.data.action === "flow-open" ? openFlow() : autoCalibrate();
  }
  return handle(async () => {
    if (!parsed.success) throw parsed.error;
    const body = parsed.data;
    if (body.action === "skip" || body.action === "unskip") {
      setStepSkipped(body.step, body.action === "skip");
    } else if (body.action === "voicestudio") {
      const result = await connectVoiceStudio(body.url.replace(/\/+$/, ""));
      if (!result.ok) throw new Error(`Chatterbox ses sunucusuna baglanilamadi: ${result.detail}`);
    } else if (body.action === "finish") {
      finishSetupWizard();
    }
    return buildSetupSteps({ quick: true });
  });
}
