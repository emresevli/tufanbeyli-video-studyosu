/**
 * Google Flow proje adresleri. Flow 2026'da flow.google.com'a tasindi; eski
 * labs.google adresleri ve kisa flow.google alan adi kalici olarak (301/308)
 * oraya yonlenir, proje kimligi ayni kalir:
 *   Guncel: https://flow.google.com/project/<id>
 *   Eski:   https://labs.google/fx/<dil>/tools/flow/project/<id>
 * Oturum acilmamissa ana sayfa https://flow.google.com/about tanitim
 * sayfasina doner ("Google Flow ile olustur" dugmesi Google girisine goturur).
 */

/** Flow'un guncel ana adresi (Ayarlar > Google Flow URL varsayilani). */
export const FLOW_HOME_URL = "https://flow.google.com/";

export const FLOW_PROJECT_URL_EXAMPLE = "https://flow.google.com/project/xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx";

const PROJECT_ID = /\/project\/([0-9a-f][0-9a-f-]{7,})/i;

/**
 * Adresi dogrular ve guncel bicime getirir: https://flow.google.com/project/<id>
 * (alt sayfa, dil oneki ve query atilir; eski labs.google adresi yeni alan adina
 * cevrilir — ayni proje, bir yonlendirme eksik). Gecersizse null.
 */
export function normalizeFlowProjectUrl(raw: string | null | undefined): string | null {
  const value = (raw || "").trim();
  if (!value) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
    if (url.protocol !== "https:") return null;
    const host = url.hostname.toLowerCase();
    let match: RegExpMatchArray | null = null;
    if (host === "flow.google.com" || host === "www.flow.google.com" || host === "flow.google") {
      match = url.pathname.match(/^\/(?:[a-z]{2}(?:-[A-Za-z]{2})?\/)?project\/([0-9a-f][0-9a-f-]{7,})/i);
    } else if (host === "labs.google") {
      match = url.pathname.match(/^\/fx(?:\/[a-z]{2}(?:-[A-Za-z]{2})?)?\/tools\/flow\/project\/([0-9a-f][0-9a-f-]{7,})/i);
    }
    return match ? `https://flow.google.com/project/${match[1]}` : null;
  } catch {
    return null;
  }
}

/**
 * Ayarlardaki genel Flow adresi eski alan adinda mi (labs.google / flow.google).
 * Proje adresiyse guncel proje adresi, degilse FLOW_HOME_URL onerilir.
 */
export function modernFlowUrl(raw: string | null | undefined): string {
  const value = (raw || "").trim();
  if (!value) return FLOW_HOME_URL;
  const project = normalizeFlowProjectUrl(value);
  if (project) return project;
  try {
    const host = new URL(value).hostname.toLowerCase();
    if (host === "labs.google" || host === "flow.google" || host === "www.flow.google.com") return FLOW_HOME_URL;
  } catch {
    return FLOW_HOME_URL;
  }
  return value;
}

/**
 * Oturum acilmamis kullanicinin gordugu Flow tanitim sayfasi
 * (flow.google.com/about). Burada prompt kutusu yoktur; giris gerekir.
 */
export function isFlowLandingUrl(url: string | null | undefined): boolean {
  try {
    const parsed = new URL((url || "").trim());
    const host = parsed.hostname.toLowerCase();
    const path = parsed.pathname.toLowerCase().replace(/\/+$/, "");
    if (host === "flow.google.com" || host === "flow.google") return /^(\/[a-z]{2}(-[a-z]{2})?)?\/about$/.test(path);
    if (host === "labs.google") return /\/tools\/flow\/about$/.test(path);
    return false;
  } catch {
    return false;
  }
}

/** Flow ana sayfasi (proje degil): flow.google.com/ veya eski labs.google/fx/tools/flow. */
export function isFlowHomeUrl(url: string | null | undefined): boolean {
  try {
    const parsed = new URL((url || "").trim());
    const host = parsed.hostname.toLowerCase();
    const path = parsed.pathname.toLowerCase().replace(/\/+$/, "");
    if (host === "flow.google.com" || host === "flow.google") return /^(\/[a-z]{2}(-[a-z]{2})?)?$/.test(path);
    if (host === "labs.google") return /^\/fx(\/[a-z]{2}(-[a-z]{2})?)?\/tools\/flow$/.test(path);
    return false;
  } catch {
    return false;
  }
}

/** Adresteki Flow proje kimligi (kucuk harf); yoksa "". */
export function flowProjectIdFromUrl(url: string | null | undefined): string {
  return (url || "").split(/[?#]/)[0].match(PROJECT_ID)?.[1]?.toLowerCase() || "";
}

/** Iki adres ayni Flow projesini mi gosteriyor (alan adi ve dil farki onemsiz). */
export function sameFlowProject(a: string | null | undefined, b: string | null | undefined): boolean {
  const idA = flowProjectIdFromUrl(a);
  return Boolean(idA) && idA === flowProjectIdFromUrl(b);
}
