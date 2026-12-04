import { handle } from "@/server/lib/api";
import { openFlowBrowser, checkSessionStatus, openFlowLoginFromLanding } from "@/server/automation/browser";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST() {
  return handle(async () => {
    const page = await openFlowBrowser();
    // Oturum yoksa Flow tanitim sayfasi acilir; giris ekranini dogrudan goster
    await page.waitForLoadState("domcontentloaded").catch(() => {});
    await openFlowLoginFromLanding(page).catch(() => false);
    return checkSessionStatus();
  });
}
