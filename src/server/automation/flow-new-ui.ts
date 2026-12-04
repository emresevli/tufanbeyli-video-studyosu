import fs from "node:fs";
import path from "node:path";
import type { Locator, Page } from "playwright";
import { recordEvent } from "@/server/lib/logger";
import { formatCredits, matchTitlesToPrompts, parseFlowCredits, pickFlowModelOption } from "@/lib/flow-credits";
import { PolicyBlockedError } from "@/server/automation/flow-adapter";

/**
 * Flow'un 2026 Ekim arayuzu (sol menu: Tum medya / Karakterler / Sahneler; istem cubugunda "Ajan" dugmesi).
 * Eski "Metinden goruntuye" cikti turu menusu yok:
 * - Ajan kapaliyken istem cubugunda "Ayarlar tetikleyicisi" dugmesi (🍌 model · oran · xN) cikar;
 *   panelde Resim/Video, oran, model ailesi ve adet secilir.
 * - "+" (Icerik ogelerini istem kutusuna ekle) medya seciciyi acar; "Medya yukle" ile dosya yuklenir,
 *   listedeki ogeye tiklayinca isteme eklenir. Ilk yuklemede "Kabul ediyorum" (kullanim haklari) cikar.
 * - Uretilen her gorsel izgarada img[data-media-id] olur; karttaki "Diger secenekler" › Indir › 1K / 2K / 4K.
 * - Kalan kredi hesap menusunde: "1.250 Google Flow kredisi".
 */

const PROMPT_BOX = { name: /Ne oluşturmak istiyorsunuz|What do you want to create/i };
const SETTINGS_TRIGGER = { name: /Ayarlar tetikleyicisi|Settings trigger/i };
const ADD_CONTENT = { name: /İçerik öğelerini istem kutusuna ekle|Add (content|media|items?) to (the )?prompt/i };
const SUBMIT = { name: /Oluşturmaya başla|Start creating|^Create$|^Generate$/i };

/** Playwright isVisible({timeout}) beklemez; bu yardimci gercekten bekler. */
async function visible(locator: Locator, timeoutMs: number): Promise<boolean> {
  return locator
    .waitFor({ state: "visible", timeout: timeoutMs })
    .then(() => true)
    .catch(() => false);
}

export interface NewUiLog {
  projectId: string;
  step: "publish" | "character" | "longform" | "flow";
  label: string;
}

/** Bu sayfa yeni Flow arayuzu mu (Ajan dugmesi / ayarlar tetikleyicisi). */
export async function isNewFlowUi(page: Page): Promise<boolean> {
  const box = page.getByRole("textbox", PROMPT_BOX).first();
  if (!(await visible(box, 15_000))) return false;
  // Istem cubugundaki dugmeler kutudan biraz sonra cizilir: ikisinden biri 8 sn icinde gelmeli.
  const marker = page
    .getByRole("button", SETTINGS_TRIGGER)
    .or(page.locator("button").filter({ hasText: /^\s*(Ajan|Agent)\s*$/ }))
    .first();
  return visible(marker, 8_000);
}

async function log(ctx: NewUiLog, message: string, level?: "warning" | "error") {
  await recordEvent({ projectId: ctx.projectId, step: ctx.step, message: `${ctx.label}: ${message}`, ...(level ? { level } : {}) });
}

/** Acik kalan ajan paneli / acilir menu / arka perde kapatilir. */
async function closeOverlays(page: Page): Promise<void> {
  const backdrop = page.locator(".cdk-overlay-backdrop").first();
  if (await visible(backdrop, 300)) {
    await backdrop.click({ force: true }).catch(() => {});
    await page.waitForTimeout(400);
  }
  await page.keyboard.press("Escape").catch(() => {});
  await page.waitForTimeout(200);
}

/** Ajan modu aciksa kapatir: ajan istemi kendisi yorumlar, gorseli dogrudan uretmez. */
async function ensureAgentOff(page: Page, ctx: NewUiLog): Promise<void> {
  // Sag taraftaki ajan oturum paneli acik kaldiysa kapat.
  if (await visible(page.getByRole("button", { name: /Yeni oturum başlat|New session/i }).first(), 400)) {
    const close = page.getByRole("button", { name: /^(Kapat|Close)$/i }).last();
    await close.click().catch(() => {});
    await page.waitForTimeout(800);
  }
  const chip = page.locator("button").filter({ hasText: /^\s*(Ajan|Agent)\s*$/ }).first();
  if (!(await visible(chip, 1_500))) return;
  if ((await chip.getAttribute("aria-pressed").catch(() => null)) === "true") {
    await chip.click();
    await page.waitForTimeout(1_000);
    await log(ctx, "Flow ajan modu kapatildi (dogrudan gorsel uretimi)");
  }
}

/** Ayarlar panelinde Resim · oran · model · x1 secer. Tetikleyici metniyle dogrular. */
export async function configureNewUiImage(page: Page, ctx: NewUiLog, model: string, aspect: "16:9" | "9:16"): Promise<void> {
  await ensureAgentOff(page, ctx);
  const trigger = page.getByRole("button", SETTINGS_TRIGGER).first();
  if (!(await visible(trigger, 5_000))) {
    throw new Error("Flow ayarlar dugmesi (model · oran · adet) bulunamadi — ajan modu kapanmamis olabilir");
  }
  // Yeni projede acilan tanitim penceresi / acik kalan menu dugmenin ustunu kapatabiliyor (tiklama 15 sn bekleyip dusuyordu):
  // once Esc ile kapat, normal tikla, olmazsa zorla tikla.
  await page.keyboard.press("Escape").catch(() => {});
  await page.waitForTimeout(300);
  await trigger.click({ timeout: 6_000 }).catch(async () => {
    await page.keyboard.press("Escape").catch(() => {});
    await trigger.click({ timeout: 6_000, force: true });
  });
  await page.waitForTimeout(800);

  const radio = (re: RegExp) => page.getByRole("radio").filter({ hasText: re }).first();
  await radio(/Resim|Image/i).click().catch(() => {});
  await page.waitForTimeout(300);
  await radio(new RegExp(aspect.replace(":", "\\:"))).click().catch(() => {});

  const family = page.getByRole("button", { name: /Model ailesi seçin|Choose model|Select model/i }).first();
  const familyShown = await visible(family, 3_000);
  const current = familyShown
    ? ((await family.innerText().catch(() => "")) || "").replace(/\s+/g, " ")
    : ((await trigger.innerText().catch(() => "")) || "").replace(/\s+/g, " ");
  // Model menusu bulunamazsa ve tetikleyicide istenen model zaten seciliyse (or. "Nano Banana 2.1") menuye girilmez;
  // degilse asagidaki son kontrol acik bir hatayla durur (15 sn tiklama beklemesi yok).
  if (familyShown && pickFlowModelOption([current], model) !== 0) {
    await family.click();
    await page.waitForTimeout(600);
    const items = page.getByRole("menuitem");
    const texts: string[] = [];
    const count = await items.count();
    for (let i = 0; i < count; i++) texts.push(((await items.nth(i).innerText().catch(() => "")) || "").replace(/\s+/g, " "));
    const pick = pickFlowModelOption(texts, model);
    if (pick < 0) {
      await page.keyboard.press("Escape").catch(() => {});
      throw new Error(`Flow model menusunde "${model}" yok (secenekler: ${texts.join(", ")})`);
    }
    await items.nth(pick).click();
    await page.waitForTimeout(600);
  }
  await radio(/^\s*x1\s*$/).click().catch(async () => {
    await radio(/x1/).click().catch(() => {});
  });
  await page.waitForTimeout(300);
  await closeOverlays(page);

  const summary = ((await trigger.innerText().catch(() => "")) || "").replace(/\s+/g, " ");
  if (pickFlowModelOption([summary.replace(/crop_\S+|x\d/g, "")], model) !== 0) {
    throw new Error(`Flow modeli secilemedi (su an: "${summary.slice(0, 60)}", istenen: ${model})`);
  }
  await log(ctx, `Flow ayarlari: ${summary.replace(/crop_\S+\s*/, "").trim()}`);
}

async function contentChipCount(page: Page): Promise<number> {
  return page.getByRole("button", { name: /^(İçerik öğesi|Content item)$/i }).count().catch(() => 0);
}

/** Referans gorseli isteme ekler: projede yukluyse listeden secer, degilse yukler. */
export async function attachNewUiReference(page: Page, ctx: NewUiLog, filePath: string): Promise<void> {
  const name = path.basename(filePath);
  const before = await contentChipCount(page);
  const add = page.getByRole("button", ADD_CONTENT).first();
  await add.click();
  await page.waitForTimeout(1_200);

  const option = () => page.getByRole("option").filter({ hasText: name }).first();
  if (!(await visible(option(), 1_500))) {
    const upload = page.getByRole("button", { name: /Medya yükle|Upload media/i }).first();
    const [chooser] = await Promise.all([page.waitForEvent("filechooser", { timeout: 15_000 }), upload.click()]);
    await chooser.setFiles(filePath);
    // Ilk yuklemede kullanim haklari onayi (kullanici bota yetki verdi, 20.10.2026).
    const agree = page.getByRole("button", { name: /^(Kabul ediyorum|I agree)$/i }).first();
    if (await visible(agree, 6_000)) {
      await agree.click();
      await log(ctx, "Flow yukleme onayi (kullanim haklari) kabul edildi");
    }
    await log(ctx, `stil referansi Flow'a yukleniyor (${name})`);
  }
  // Yukleme bitene kadar ("Yukleniyor") bekle.
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    const text = (await option().innerText({ timeout: 2_000 }).catch(() => "")) || "";
    if (text && !/Yükleniyor|Uploading/i.test(text)) break;
    await page.waitForTimeout(1_500);
  }
  await option().click();
  await page.waitForTimeout(1_000);
  const addToPrompt = page.getByRole("button", { name: /^(İsteme ekle|Add to prompt)$/i }).first();
  if (await visible(addToPrompt, 800)) {
    await addToPrompt.click();
    await page.waitForTimeout(800);
  }
  // Secici hala aciksa kapat (istem cubugundaki + dugmesi "close" olur).
  if (await visible(page.getByRole("button", { name: /Medya yükle|Upload media/i }).first(), 400)) {
    await add.click().catch(() => {});
    await page.waitForTimeout(500);
  }
  const after = await contentChipCount(page);
  if (after <= before) throw new Error(`Stil referansi isteme eklenemedi (${name})`);
}

async function mediaIds(page: Page): Promise<Set<string>> {
  const ids = await page
    .locator("img[data-media-id]")
    .evaluateAll((els) => els.map((el) => el.getAttribute("data-media-id") || ""))
    .catch(() => [] as string[]);
  return new Set(ids.filter(Boolean));
}

async function typePrompt(page: Page, text: string): Promise<void> {
  const box = page.getByRole("textbox", PROMPT_BOX).first();
  await box.click();
  await page.keyboard.press("Control+A").catch(() => {});
  await page.keyboard.press("Delete").catch(() => {});
  // Enter gonderebilir: satir sonlari bosluga cevrilir.
  await page.keyboard.insertText(text.replace(/\s*\n+\s*/g, " ").trim());
  await page.waitForTimeout(500);
  const typed = ((await box.innerText().catch(() => "")) || "").trim();
  if (typed.length < Math.min(40, text.trim().length / 2)) throw new Error("Istem Flow kutusuna yazilamadi");
}

const FAIL_CARD = /(oluşturulamadı|başarısız oldu|generation failed|couldn.t generate|something went wrong)/gi;
const POLICY_CARD = /politikalar[iı]m[iı]z[iı] ihlal|ihlal ediyor olabilir|may violate|violates? (our|the) polic|content polic/gi;

async function pageText(page: Page): Promise<string> {
  return ((await page.locator("body").first().innerText().catch(() => "")) || "").slice(0, 40_000);
}

function countOf(text: string, re: RegExp): number {
  return (text.match(re) || []).length;
}

/**
 * Gonderilen istemin yeni gorselini bekler. Politika / hata yazisi ancak gonderimden
 * SONRA artarsa sayilir: izgaradaki eski hata kartlari yeni uretimi bozmaz.
 */
async function waitForNewImage(
  page: Page,
  before: Set<string>,
  textBefore: string,
  timeoutMs: number
): Promise<Locator> {
  const policyBefore = countOf(textBefore, POLICY_CARD);
  const failBefore = countOf(textBefore, FAIL_CARD);
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const imgs = page.locator("img[data-media-id]");
    const count = await imgs.count().catch(() => 0);
    for (let i = 0; i < count; i++) {
      const img = imgs.nth(i);
      const id = await img.getAttribute("data-media-id").catch(() => null);
      if (!id || before.has(id)) continue;
      const ok = await img.evaluate((el) => (el as HTMLImageElement).complete && (el as HTMLImageElement).naturalWidth > 200).catch(() => false);
      if (ok) return img;
    }
    const body = await pageText(page);
    if (countOf(body, POLICY_CARD) > policyBefore) throw new PolicyBlockedError("Flow istemi politika nedeniyle reddetti");
    if (countOf(body, FAIL_CARD) > failBefore) throw new Error("Flow gorseli uretemedi (hata karti)");
    await page.waitForTimeout(2_500);
  }
  throw new Error(`Flow ${Math.round(timeoutMs / 1000)} sn icinde gorsel uretmedi`);
}

let menuSnapshotSaved = false;

/** Indirme menusu degistiyse acik menulerin HTML'ini data/flow-debug/ altina bir kez yazar (seciciyi duzeltmek icin). */
async function saveMenuSnapshot(page: Page, ctx: NewUiLog, img?: Locator): Promise<void> {
  if (menuSnapshotSaved) return;
  menuSnapshotSaved = true;
  try {
    const menus = await page.evaluate(() =>
      Array.from(document.querySelectorAll("[role=menu], [role=dialog], [data-radix-popper-content-wrapper]"))
        .map((el) => el.outerHTML)
        .join("\n\n<!-- ---- -->\n\n")
    );
    // Gorsel kartinin yapisi: img'nin 6 ust atasi (butonlarin adlarini gormek icin)
    const card = img
      ? await img
          .evaluate((el) => {
            let node: Element | null = el;
            for (let i = 0; i < 6 && node?.parentElement; i++) node = node.parentElement;
            return node ? node.outerHTML.slice(0, 60_000) : "";
          })
          .catch(() => "")
      : "";
    const html = `${menus}\n\n<!-- ==== KART ==== -->\n\n${card}`;
    const dir = path.join(process.cwd(), "data", "flow-debug");
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `indirme-menusu-${Date.now()}.html`);
    fs.writeFileSync(file, html || "(acik menu yok)");
    await log(ctx, `indirme menusu kaydedildi: ${file}`, "warning");
  } catch {
    // teshis yazilamazsa uretim devam eder
  }
}

/** Karttaki Diger secenekler › Indir › 2K (yoksa 1K) ile tam gorseli indirir. */
async function downloadImage(page: Page, img: Locator, ctx: NewUiLog): Promise<Buffer> {
  // 2K Flow'da istek uzerine buyutulur; bazen hic gelmez. Uzun beklemek yerine 1K'ya gecilir.
  const attempts: Array<[RegExp, number]> = [
    [/^\s*(download\s*)?2K/i, 40_000],
    [/1K|Orijinal|Original/i, 30_000],
  ];
  for (const [quality, waitMs] of attempts) {
    try {
      await closeOverlays(page);
      await img.scrollIntoViewIfNeeded().catch(() => {});
      await img.hover();
      await page.waitForTimeout(600);
      // Ekim 2026: kartin kendi dugmesi flow-image-tile icindeki hotbar'da; ust div'lerden aramak proje menusunu buluyordu.
      // Hotbar yalniz fare kartin ustundeyken gorunur; gizliyken getByRole bulamaz, CSS ile alinir.
      const tile = img.locator("xpath=ancestor::flow-image-tile[1]");
      if (await tile.count().catch(() => 0)) {
        await tile.hover().catch(() => {});
        await page.waitForTimeout(500);
        const more = tile.locator('button[aria-label="Diğer seçenekler"], button[aria-label="More options"]').first();
        if (await more.isVisible().catch(() => false)) await more.click();
        else await more.dispatchEvent("click");
      } else {
        const card = page
          .locator("div")
          .filter({ has: img })
          .filter({ has: page.getByRole("button", { name: /^(Diğer seçenekler|More options)$/i }) })
          .last();
        await card.getByRole("button", { name: /^(Diğer seçenekler|More options)$/i }).first().click();
      }
      await page.waitForTimeout(800);
      const downloadEntry = page.getByRole("menuitem").filter({ hasText: /İndir|Download/i }).first();
      await downloadEntry.hover();
      await page.waitForTimeout(800);
      // Ekim 2026: alt menu ogeleri her zaman menuitem degil; once rolle, sonra gorunen metinle ara.
      const menuish = "[role=menuitem], [role=menuitemradio], [role=option], [role=menu] button, [role=dialog] button";
      let item = page.locator(menuish).filter({ hasText: quality }).first();
      if (!(await item.isVisible().catch(() => false))) {
        await downloadEntry.click().catch(() => {});
        await page.waitForTimeout(1000);
        item = page.locator(menuish).filter({ hasText: quality }).first();
      }
      // Yanlis menu: proje menusundeki Indir tum projeyi ZIP indirmeyi sorar; asla onaylama.
      const projectZip = page.getByRole("dialog").filter({ hasText: /Download project|Projeyi indir|ZIP/i });
      if (await projectZip.isVisible().catch(() => false)) {
        await saveMenuSnapshot(page, ctx, img);
        await page.keyboard.press("Escape").catch(() => {});
        throw new Error("kart menusu yerine proje menusu acildi");
      }
      if (!(await item.isVisible().catch(() => false))) {
        await saveMenuSnapshot(page, ctx, img);
        throw new Error("indirme kalitesi menude yok");
      }
      const [download] = await Promise.all([page.waitForEvent("download", { timeout: waitMs }), item.click()]);
      const file = await download.path();
      if (!file) throw new Error("indirme dosyasi yok");
      const buf = fs.readFileSync(file);
      if (buf.length > 5_000) return buf;
    } catch (err) {
      await log(ctx, `indirme denemesi basarisiz (${String(quality)}): ${err instanceof Error ? err.message.slice(0, 120) : err}`, "warning");
    }
  }
  // Son care: kartin onizleme kaynagi (1K webp).
  const src = await img.getAttribute("src");
  if (!src) throw new Error("Uretilen gorsel indirilemedi");
  const res = await page.context().request.get(src);
  const buf = await res.body();
  if (buf.length < 5_000) throw new Error("Uretilen gorsel indirilemedi");
  return buf;
}

let lastCredits: { value: number; at: string } | null = null;

let lastSpend: { before: number | null; after: number | null } | null = null;

/** Son uretimin oncesi/sonrasi kredi (okunabildiyse). */
export function lastFlowSpend(): { before: number | null; after: number | null } | null {
  return lastSpend;
}

/** Son okunan Flow kredisi (bu oturumda). */
export function lastFlowCredits(): { value: number; at: string } | null {
  return lastCredits;
}

/** Hesap menusunden kalan krediyi okur; okunamazsa null. */
export async function readFlowCredits(page: Page): Promise<number | null> {
  try {
    await closeOverlays(page);
    const account = page.getByRole("button", { name: /Hesap ayrıntıları|Account details/i }).first();
    if (!(await visible(account, 2_000))) return null;
    await account.click();
    const label = page.getByText(/Flow (kredisi|credits?)/i).first();
    await label.waitFor({ timeout: 5_000 });
    const value = parseFlowCredits((await label.innerText().catch(() => "")) || "");
    await closeOverlays(page);
    if (value != null) lastCredits = { value, at: new Date().toISOString() };
    return value;
  } catch {
    await closeOverlays(page).catch(() => {});
    return null;
  }
}

/** Yeni arayuzde tek gorsel: ayar → referans → istem → uret → indir. Kredi farkini olaya yazar. */
export async function generateImageNewUi(
  page: Page,
  ctx: NewUiLog,
  input: { prompt: string; model: string; aspect: "16:9" | "9:16"; referenceImagePaths: string[] }
): Promise<{ buffer: Buffer; creditsBefore: number | null; creditsAfter: number | null }> {
  lastSpend = null;
  // Onceki gorselin sonrasi 90 sn icinde okunduysa yeniden okunmaz (her gorselde ~3 sn kazanir).
  const fresh = lastCredits && Date.now() - Date.parse(lastCredits.at) < 90_000 ? lastCredits.value : null;
  const creditsBefore = fresh ?? (await readFlowCredits(page));
  await configureNewUiImage(page, ctx, input.model, input.aspect);
  for (const ref of input.referenceImagePaths) await attachNewUiReference(page, ctx, ref);
  const before = await mediaIds(page);
  const textBefore = await pageText(page);
  await typePrompt(page, input.prompt);
  await page.getByRole("button", SUBMIT).first().click();
  await log(ctx, `Flow'da uretiliyor (${input.model})`);
  const img = await waitForNewImage(page, before, textBefore, 4 * 60_000);
  const buffer = await downloadImage(page, img, ctx);
  const creditsAfter = await readFlowCredits(page);
  lastSpend = { before: creditsBefore, after: creditsAfter };
  const spent = creditsBefore != null && creditsAfter != null ? creditsBefore - creditsAfter : null;
  await log(
    ctx,
    `hazir (${Math.round(buffer.length / 1024)} KB) · kredi ${formatCredits(creditsAfter)}${spent != null ? ` (bu gorsel: ${spent})` : ""}`
  );
  return { buffer, creditsBefore, creditsAfter };
}

/** Gorselin izgaradaki kartinin basligi (Flow istemden uretir: "Olive tree on hill"). */
async function tileTitle(page: Page, mediaId: string): Promise<string> {
  for (let i = 0; i < 6; i++) {
    const title = await page
      .locator("flow-grid-tile-container")
      .filter({ has: page.locator(`img[data-media-id="${mediaId}"]`) })
      .first()
      .getAttribute("aria-label")
      .catch(() => null);
    if (title && title.trim()) return title.trim();
    await page.waitForTimeout(500);
  }
  return "";
}

export interface BatchItem {
  code: string;
  prompt: string;
}

/**
 * Toplu uretim: istemler art arda gonderilir, Flow hepsini ayni anda uretir (tek tek beklemeye gore ~3 kat hizli).
 * Her yeni gorsel, Flow'un verdigi baslikla istemine eslenir; emin olunamayanlar sonuca girmez
 * (cagiran onlari tek tek yeniden uretir — yanlis sahneye gorsel yazilmaz).
 */
export async function generateBatchNewUi(
  page: Page,
  ctx: NewUiLog,
  input: { items: BatchItem[]; model: string; aspect: "16:9" | "9:16"; referenceImagePaths: string[] },
  onImage: (code: string, buffer: Buffer) => Promise<void>
): Promise<{ done: string[]; unresolved: string[]; creditsBefore: number | null; creditsAfter: number | null }> {
  lastSpend = null;
  const fresh = lastCredits && Date.now() - Date.parse(lastCredits.at) < 90_000 ? lastCredits.value : null;
  const creditsBefore = fresh ?? (await readFlowCredits(page));
  await configureNewUiImage(page, ctx, input.model, input.aspect);
  const before = await mediaIds(page);
  const textBefore = await pageText(page);
  const sent: BatchItem[] = [];
  for (const item of input.items) {
    try {
      // Yeni projede ilk yuklenen stil referansi izgarada yeni bir kart olur; uretilen gorsel sanilmasin
      // (onceden "style-ref.png" karti sayilip bekleme hemen bitiyordu).
      const beforeRefs = await mediaIds(page);
      for (const ref of input.referenceImagePaths) await attachNewUiReference(page, { ...ctx, label: item.code }, ref);
      for (const id of await mediaIds(page)) if (!beforeRefs.has(id)) before.add(id);
      await typePrompt(page, item.prompt);
      await page.getByRole("button", SUBMIT).first().click();
      sent.push(item);
      await page.waitForTimeout(1_200);
    } catch (err) {
      await log({ ...ctx, label: item.code }, `gonderilemedi: ${err instanceof Error ? err.message.slice(0, 120) : err}`, "warning");
      await closeOverlays(page);
    }
  }
  await log(ctx, `${sent.length} istem Flow'a gonderildi (${sent.map((s) => s.code).join(", ")}), ayni anda uretiliyor`);

  // Hepsi bitene (ya da hata karti cikana) kadar bekle.
  const failBefore = countOf(textBefore, FAIL_CARD) + countOf(textBefore, POLICY_CARD);
  const deadline = Date.now() + 5 * 60_000;
  let fresh2: string[] = [];
  while (Date.now() < deadline) {
    const now = await mediaIds(page);
    fresh2 = [...now].filter((id) => !before.has(id));
    const body = await pageText(page);
    const fails = countOf(body, FAIL_CARD) + countOf(body, POLICY_CARD) - failBefore;
    if (fresh2.length + Math.max(0, fails) >= sent.length) break;
    await page.waitForTimeout(2_500);
  }
  // Gorsellerin yuklenmesi icin kisa pay.
  await page.waitForTimeout(1_000);

  const titles: string[] = [];
  for (const id of fresh2) titles.push(await tileTitle(page, id));
  const match = matchTitlesToPrompts(titles, sent.map((s) => s.prompt));
  const done: string[] = [];
  for (let i = 0; i < fresh2.length; i++) {
    const item = match[i] >= 0 ? sent[match[i]] : null;
    if (!item) {
      await log(ctx, `"${titles[i] || "?"}" basligi hicbir isteme guvenle eslenemedi; atlandi`, "warning");
      continue;
    }
    try {
      const img = page.locator(`img[data-media-id="${fresh2[i]}"]`).first();
      const buffer = await downloadImage(page, img, { ...ctx, label: item.code });
      await onImage(item.code, buffer);
      done.push(item.code);
      await log({ ...ctx, label: item.code }, `hazir ("${titles[i]}", ${Math.round(buffer.length / 1024)} KB)`);
    } catch (err) {
      await log({ ...ctx, label: item.code }, `indirilemedi: ${err instanceof Error ? err.message.slice(0, 120) : err}`, "warning");
    }
  }
  const creditsAfter = await readFlowCredits(page);
  lastSpend = { before: creditsBefore, after: creditsAfter };
  const unresolved = input.items.map((i) => i.code).filter((c) => !done.includes(c));
  return { done, unresolved, creditsBefore, creditsAfter };
}
