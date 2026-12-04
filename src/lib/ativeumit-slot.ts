/**
 * AtiveÜmit Shorts yayın saatleri (Emre 05.11): günde 2 Shorts, 15:00 ve 21:00 Türkiye saati = 12:00Z ve 18:00Z.
 * Şimdiden en az 2 saat sonraki ilk boş yuvadan başlar; dolu yuvalar (aynı kanalda önceden planlananlar) atlanır.
 */
export const SLOT_UTC_SAATLERI = [12, 18] as const;
export const EN_AZ_ONDE_MS = 2 * 3600_000;

export const ATIVEUMIT_KATEGORILER: Array<[string, string]> = [
  ["20", "Oyun"], ["24", "Eğlence"], ["23", "Komedi"], ["22", "Kişiler ve Bloglar"], ["17", "Spor"],
  ["10", "Müzik"], ["1", "Film ve Animasyon"], ["28", "Bilim ve Teknoloji"], ["27", "Eğitim"],
];

/** `dolu`: planlanmış publishAt değerleri (ISO); `adet` yeni yuva verir (artan sırada). */
export function yuvaAta(dolu: readonly string[], adet: number, simdi = Date.now()): string[] {
  const kullanilan = new Set(dolu.map((d) => new Date(d).getTime()).filter((t) => Number.isFinite(t)));
  const esik = simdi + EN_AZ_ONDE_MS;
  const gun0 = new Date(simdi);
  let gun = Date.UTC(gun0.getUTCFullYear(), gun0.getUTCMonth(), gun0.getUTCDate());
  const out: string[] = [];
  for (let n = 0; out.length < adet && n < 3650; n++, gun += 86400_000) {
    for (const h of SLOT_UTC_SAATLERI) {
      const t = gun + h * 3600_000;
      if (t < esik || kullanilan.has(t)) continue;
      out.push(new Date(t).toISOString());
      kullanilan.add(t);
      if (out.length >= adet) break;
    }
  }
  return out;
}
