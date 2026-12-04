import { PageHeader } from "@/components/shared";
import { LogoMark } from "@/components/logo-mark";
import { CatFace } from "@/components/cat-face";

/** Hakkında (24.10.2026): uygulama + Çakır Tufanbeyli. Gerçek fotoğraflar yalnız burada (public/kedi/, kaynak brand/cakir/foto/). */
export default function AboutPage() {
  const facts: Array<[string, string]> = [
    ["Görevi", "Kalite kontrol"],
    ["Cinsi", "Tekir, yeşil gözlü, çenesinde beyaz leke"],
    ["Çalışma şekli", "Uzun render'larda masanın dibinde uzanıp bekler"],
    ["Geri bildirimi", "Genelde sessiz. Beğenmediğinde klavyenin üstüne yatar"],
  ];
  return (
    <div className="mx-auto max-w-[1040px]">
      <PageHeader eyebrow="Hakkında" title="Tufanbeyli Video Stüdyosu" description="Anlatı, ses, montaj ve YouTube yayını tek yerde." />

      <section className="mb-6 flex flex-wrap items-center gap-5 rounded-[20px] border border-border bg-surface p-6 card-shadow">
        <LogoMark className="h-16 w-16 shrink-0" />
        <div className="min-w-0 flex-1 text-[13px] leading-relaxed text-muted">
          <p>
            Belgesel, spor ve tarih kanalları için yazılmış yerel bir stüdyo: senaryodan seslendirmeye, görsellerden montaja ve
            planlı yayına kadar bütün hat bu bilgisayarda çalışır.
          </p>
          <p className="mt-2">Logodaki pati Çakır&apos;ın.</p>
        </div>
      </section>

      <section className="rounded-[20px] border border-border bg-surface p-6 card-shadow">
        <div className="flex items-center gap-3">
          <CatFace className="h-12 w-12 shrink-0" blink />
          <div>
            <h2 className="text-[17px] font-bold tracking-[-0.02em]">Çakır Tufanbeyli</h2>
            <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-primary">Kalite kontrol</div>
          </div>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-[1.1fr_1fr]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/kedi/yuz.jpg" alt="Çakır Tufanbeyli kameraya bakıyor" className="aspect-square w-full rounded-[16px] object-cover" />
          <div className="grid gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/kedi/uzanma.jpg" alt="Çakır masanın altında uzanıyor" className="w-full rounded-[16px] object-cover" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/kedi/yatis.jpg" alt="Çakır yerde uzanmış" className="w-full rounded-[16px] object-cover" />
          </div>
        </div>

        <dl className="mt-5 grid gap-x-6 gap-y-3 text-[13px] sm:grid-cols-2">
          {facts.map(([k, v]) => (
            <div key={k} className="border-t border-border pt-3">
              <dt className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">{k}</dt>
              <dd className="mt-1 text-foreground">{v}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
