import { handle } from "@/server/lib/api";
import {
  openFlowBrowser,
  checkSessionStatus,
  openFlowLoginFromLanding,
  waitForFlowLandingRedirect,
} from "@/server/automation/browser";
import { autoCalibrateAll, ensureDefaultSelectors } from "@/server/automation/selectors";
import { openEditorForCalibration } from "@/server/automation/calibration";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * Otomatik kalibrasyon (tiklamasiz, tek dugme):
 * 1. Flow'u acar (tarayici kapaliysa kendisi baslatir), SPA'nin yuklenmesini bekler
 * 2. Oturum yoksa Google giris ekranini acip durur — giris kullanicida
 * 3. Proje editorune girer (son anlatinin projesi / en yeni Flow projesi / yeni bos proje)
 * 4. Tum secicileri yerlesik tariflerle cozumleyip kaydeder
 */
export async function POST() {
  return handle(async () => {
    await ensureDefaultSelectors();
    const page = await openFlowBrowser();

    // Flow agir bir SPA: govde gelmeden yapilan kontroller bos doner
    await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => {});
    await page.waitForTimeout(2_000);
    await waitForFlowLandingRedirect(page);

    let session = await checkSessionStatus(page);
    if (session.status === "needs_login") {
      await openFlowLoginFromLanding(page).catch(() => false);
      session = await checkSessionStatus(page);
    }
    if (session.status === "needs_login" || session.status === "needs_verification") {
      return { session, editorReady: false, editorNote: session.detail, url: page.url(), results: [] as unknown[] };
    }

    const editor = await openEditorForCalibration(page);
    const results = await autoCalibrateAll(page);
    return { session, editorReady: editor.ready, editorNote: editor.note, url: page.url(), results };
  });
}
