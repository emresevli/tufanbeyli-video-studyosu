/**
 * Birden cok YouTube kanali: her panel kanali (Kanallar) kendi Google/YouTube baglantisini tutar.
 * Anahtar = panel kanal kimligi; "default" = eski tek baglanti ya da kanala bagli olmayan anlatilar icin.
 */
export const DEFAULT_ACCOUNT = "default";

export interface YoutubeAccountSummary {
  key: string;
  youtubeChannelId: string | null;
  youtubeChannelTitle: string | null;
  connectedAt: string | null;
}

/** Panel kanal kimligi / "default" disinda bir sey anahtar olamaz (dosya ve URL guvenligi). */
export function isValidAccountKey(key: unknown): key is string {
  return typeof key === "string" && (key === DEFAULT_ACCOUNT || /^kanal-[a-z0-9-]{4,40}$/i.test(key));
}

/**
 * Bir anlatinin yukleme hesabi. Kanala bagli anlatida YALNIZ o kanalin baglantisi kullanilir
 * (yanlis kanala yukleme olmasin); kanalsiz anlatida "default".
 */
export function resolveAccountKey(connected: ReadonlyArray<string>, projectChannelId: string | null | undefined): string | null {
  const key = projectChannelId || DEFAULT_ACCOUNT;
  return connected.includes(key) ? key : null;
}
