"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowRight,
  Bot,
  CircleCheck,
  CircleHelp,
  Clapperboard,
  Compass,
  Crosshair,
  FolderTree,
  Globe,
  Hourglass,
  Images,
  Info,
  LayoutPanelTop,
  LifeBuoy,
  CirclePlus,
  Code,
  Download,
  Mic,
  Package,
  Rocket,
  Route,
  Search,
  Settings,
  ShieldCheck,
  TriangleAlert,
  Wrench,
  X,
} from "lucide-react";
import { PageHeader } from "@/components/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useExtraFeatures } from "@/components/extra-features-provider";
import type { ExtraFeatures } from "@/lib/extra-features";

/**
 * Kullanim rehberi: programin her ekrani, otomatik akis (otopilot,
 * otomatik kalibrasyon) ve sorun giderme tek sayfada. Bolumler arama
 * kutusuyla suzulur; genis ekranda solda sabit icindekiler durur.
 */

type IconType = React.ComponentType<{ className?: string }>;

interface GuideSection {
  id: string;
  title: string;
  summary: string;
  icon: IconType;
  /** Aramada eslesecek ek kelimeler */
  keywords: string;
  body: React.ReactNode;
  /** Yalniz ilgili ek ozellik aciksa gosterilir (kapali hatlar rehberi kalabaliklastirmasin). */
  show?: (features: ExtraFeatures) => boolean;
}

/* ---------- Kucuk yapi taslari ---------- */

function Steps({ items }: { items: React.ReactNode[] }) {
  return (
    <ol className="space-y-2.5">
      {items.map((item, index) => (
        <li key={index} className="flex gap-3 text-[13px] leading-relaxed">
          <span className="mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary-soft text-[11px] font-bold text-primary">
            {index + 1}
          </span>
          <span className="min-w-0 text-muted">{item}</span>
        </li>
      ))}
    </ol>
  );
}

function Bullets({ items }: { items: React.ReactNode[] }) {
  return (
    <ul className="space-y-1.5">
      {items.map((item, index) => (
        <li key={index} className="flex gap-2.5 text-[13px] leading-relaxed text-muted">
          <span className="mt-[9px] h-1 w-1 shrink-0 rounded-full bg-primary/60" />
          <span className="min-w-0">{item}</span>
        </li>
      ))}
    </ul>
  );
}

function Note({ tone = "info", title, children }: { tone?: "info" | "warn" | "ok"; title?: string; children: React.ReactNode }) {
  const Icon = tone === "warn" ? TriangleAlert : tone === "ok" ? CircleCheck : Info;
  return (
    <div
      className={cn(
        "flex gap-3 rounded-[12px] border p-3.5 text-[12.5px] leading-relaxed",
        tone === "info" && "border-primary/20 bg-primary-soft/50",
        tone === "warn" && "border-warning/30 bg-warning-soft",
        tone === "ok" && "border-success/25 bg-success-soft"
      )}
    >
      <Icon
        className={cn(
          "mt-0.5 h-4 w-4 shrink-0",
          tone === "info" && "text-primary",
          tone === "warn" && "text-warning",
          tone === "ok" && "text-success"
        )}
      />
      <div className="min-w-0 text-muted">
        {title && <div className="mb-0.5 font-semibold text-foreground">{title}</div>}
        {children}
      </div>
    </div>
  );
}

function Rows({ rows }: { rows: Array<[React.ReactNode, React.ReactNode]> }) {
  return (
    <div className="overflow-hidden rounded-[12px] border border-border">
      {rows.map(([term, description], index) => (
        <div
          key={index}
          className={cn(
            "grid grid-cols-1 gap-1 px-4 py-3 sm:grid-cols-[200px_1fr] sm:gap-4",
            index > 0 && "border-t border-border",
            index % 2 === 1 && "bg-surface-2/60"
          )}
        >
          <div className="text-[12.5px] font-semibold text-foreground">{term}</div>
          <div className="text-[12.5px] leading-relaxed text-muted">{description}</div>
        </div>
      ))}
    </div>
  );
}

function C({ children }: { children: React.ReactNode }) {
  return <code className="rounded bg-surface-3 px-1.5 py-0.5 font-mono text-[11.5px] text-foreground break-all">{children}</code>;
}

function B({ children }: { children: React.ReactNode }) {
  return <strong className="font-semibold text-foreground">{children}</strong>;
}

function GoTo({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="focus-ring inline-flex items-center gap-1 rounded-[8px] border border-primary/20 bg-primary-soft/60 px-2 py-0.5 text-[12px] font-semibold text-primary-strong hover:border-primary/40"
    >
      {children}
      <ArrowRight className="h-3 w-3" />
    </Link>
  );
}

function Commands({ lines }: { lines: string[] }) {
  return (
    <pre className="overflow-x-auto rounded-[12px] border border-border bg-surface-2 px-4 py-3 font-mono text-[12px] leading-relaxed text-foreground">
      {lines.join("\n")}
    </pre>
  );
}

function Sub({ children }: { children: React.ReactNode }) {
  return <h3 className="pt-1 text-[13.5px] font-bold text-foreground">{children}</h3>;
}

function Faq({ q, children }: { q: string; children: React.ReactNode }) {
  return (
    <details className="group rounded-[12px] border border-border bg-surface px-4 py-3 open:bg-surface-2/60">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-[13px] font-semibold text-foreground">
        {q}
        <CirclePlus className="h-4 w-4 shrink-0 text-muted-2 transition-transform group-open:rotate-45" />
      </summary>
      <div className="mt-2 text-[12.5px] leading-relaxed text-muted">{children}</div>
    </details>
  );
}

function LineCard({ icon: Icon, title, tag, children }: { icon: IconType; title: string; tag: string; children: React.ReactNode }) {
  return (
    <div className="rounded-[14px] border border-border bg-surface p-4">
      <div className="flex items-center gap-2.5">
        <span className="icon-tile icon-tile-primary h-8 w-8 shrink-0 rounded-[10px]">
          <Icon className="h-4 w-4" />
        </span>
        <div className="min-w-0">
          <div className="text-[13.5px] font-bold text-foreground">{title}</div>
          <div className="text-[10.5px] font-semibold text-primary">{tag}</div>
        </div>
      </div>
      <p className="mt-2 text-[12.5px] leading-relaxed text-muted">{children}</p>
    </div>
  );
}

/* ---------- Icerik ---------- */

const SECTIONS: GuideSection[] = [
  {
    id: "hizli-baslangic",
    title: "Hızlı başlangıç",
    summary: "İlk videoya 6 adımda: kurulum, kanal, yeni anlatı, görseller + ses, render, YouTube.",
    icon: Rocket,
    keywords: "ilk kullanim baslangic adim adim kisa yol",
    body: (
      <div className="space-y-4">
        <Steps
          items={[
            <>
              <B>Kurulum</B> sihirbazındaki zorunlu adımları bitirin: sistem, Flow girişi, Flow seçicileri, Chatterbox ses sunucusu,
              kanal. <GoTo href="/setup">Kurulum</GoTo>
            </>,
            <>
              <B>Kanal</B> kurulumunda konu ve görsel stili belirleyin (stil promptlarını siz yazarsınız ya da Hazır şablon ile
              başlarsınız). <GoTo href="/kanallar">Kanallar</GoTo>
            </>,
            <>
              <B>Yeni anlatı</B> açın (kanal, ad, konu), sonra <B>Üretim</B> sekmesine sahne işaretli senaryonuzu (<C>## [S01] Başlık</C>)
              yapıştırın. <GoTo href="/anlatici/yeni">Yeni anlatı</GoTo>
            </>,
            <>
              Görseller: <B>Flow (kendi promptlarım)</B> ile prompt dosyanızdan üretin ya da <B>Kendi görsellerim</B> ile yükleyin.
              Ses: Chatterbox (gerekirse aksan düzeltme). <GoTo href="/ses">Ses Stüdyosu</GoTo>
            </>,
            <>
              <B>Render</B> ile final videoyu oluşturun (geçişler, müzik teması, alt yazı, kanal kimliği).
            </>,
            <>
              <B>YouTube'a yükle</B> sekmesinde başlık/açıklama/etiketleri kontrol edin, kapağı yükleyin, zamanı seçip yükleyin.
              Ardından <B>Shorts</B> sekmesinden kısa videoları üretin.
            </>,
          ]}
        />
        <Note tone="warn" title="Flow kredisi">
          Flow'daki üretimler Google hesabınızın Flow kredisinden düşer. Kredi ya da limit bitince program durur ve açık bir
          hata gösterir; limiti aşmaya çalışmaz.
        </Note>
      </div>
    ),
  },
  {
    id: "sifirdan-kurulum",
    title: "Sıfırdan kurulum (yeni bilgisayar)",
    summary: "Zipi çıkar, KUR.cmd'ye çift tıkla, BASLAT.cmd ile aç; ilk giriş ve Flow'a bir kez giriş.",
    icon: Download,
    keywords: "kur.cmd kurulum yeni bilgisayar winget node git ffmpeg chrome uv npm install build chatterbox seed-vc eksikleri tamamla sadece kontrol kurulum kodu ilk yonetici",
    body: (
      <div className="space-y-4">
        <Rows
          rows={[
            ["Windows 10/11, 64 bit", "İnternet ve ~25 GB boş disk (panel ~2 GB, ses araçları ve modeller ~15–20 GB)."],
            ["NVIDIA ekran kartı (önerilir)", "Chatterbox ve aksan düzeltme (Seed-VC) için. Yoksa Chatterbox CPU'da çok yavaş çalışır, Seed-VC kurulmaz."],
            ["Google hesabı + Flow", "Görseller Flow'da üretilir; kredi sizin hesabınızdan düşer."],
            ["İsteğe bağlı", "YouTube'a doğrudan yükleme için kendi Google Cloud OAuth istemciniz."],
          ]}
        />
        <Steps
          items={[
            <>
              Zipi kalıcı bir klasöre <B>çıkarın</B> (sağ tık › Tümünü ayıkla). Kısa bir yol iyidir: <C>C:\Tufanbeyli</C>.
            </>,
            <>
              <B>KUR.cmd</B>'ye çift tıklayın. Eksikse winget ile Node.js 22+, Git, FFmpeg, Google Chrome ve uv kurulur; sonra{" "}
              <C>npm install</C>, veritabanı, <C>next build</C>, <B>Chatterbox</B> (<C>araclar\chatterbox-tts-ui</C>) ve{" "}
              <B>Seed-VC</B> (<C>araclar\seed-vc</C>) + v2 modelleri, masaüstü kısayolu. Her adım ne indirdiğini yazar.
            </>,
            <>
              Yarıda kalırsa KUR.cmd'yi yeniden çalıştırın: biten adımlar atlanır, hiçbir şey silinmez.
            </>,
            <>
              <B>BASLAT.cmd</B>'ye (ya da masaüstü kısayoluna) çift tıklayın. Ses sunucuları (3901, 3902) kapalıysa simge durumunda
              açılır, panel <C>http://localhost:3333</C> adresinde açılır.
            </>,
            <>
              İlk açılışta <B>ilk yönetici</B> hesabını oluşturun; istenen <B>kurulum kodu</B> BASLAT penceresinde yazar.
            </>,
            <>
              <GoTo href="/setup">Kurulum</GoTo> sihirbazında <B>Flow'u aç</B> deyip Google hesabınızla <B>bir kez</B> elle giriş
              yapın. Google girişi hiçbir pakete konmaz; her bilgisayarda bir kez yapılır, sonra otomasyon kendiliğinden bağlanır.
            </>,
          ]}
        />
        <Sub>KUR.cmd seçenekleri</Sub>
        <Commands
          lines={[
            "KUR.cmd                     tam kurulum (var olanı atlar)",
            "KUR.cmd -SadeceKontrol      hiçbir şey kurmaz, neyin eksik olduğunu yazar",
            "KUR.cmd -EksikleriTamamla   var olan kurulumda yalnız eksikleri kurar (ör. Seed-VC v2 modelleri)",
            "KUR.cmd -SesAraclariniAtla  yalnız panel",
            "KUR.cmd -YenidenDerle       paneli yeniden derler (panel kapalıyken)",
          ]}
        />
        <Note tone="warn" title="Panel açıkken derleme yapılmaz">
          Panel çalışırken KUR.cmd <C>npm install</C>, veritabanı göçü ve <C>next build</C> adımlarını atlar (çalışan paneli bozmamak
          için). Önce BASLAT penceresini kapatın. Günlük: <C>logs\kurulum-*.log</C>.
        </Note>
      </div>
    ),
  },
  {
    id: "yol-haritasi",
    title: "Yol haritası: ilk videodan yayına",
    summary: "Kanal → senaryo → Flow promptları → görseller → ses → telaffuz → tempo → render → yayın → Shorts.",
    icon: Route,
    keywords: "yol haritasi ilk video senaryo sahne S01 kanal kurulumu stil referansi prompt dosyasi gorsel ses telaffuz tempo render yayin youtube shorts sonraki video",
    body: (
      <div className="space-y-4">
        <Steps
          items={[
            <>
              <B>Kanal</B>: <GoTo href="/kanallar">Kanallar</GoTo> › yeni kanal → kurulum sihirbazı: kimlik (konu, dil, ton), görsel stil
              (4 aday, seçilen <C>style-ref.png</C> kanalın stili olur), logo + banner, varsayılanlar.
            </>,
            <>
              <B>Senaryo</B>: kendi metniniz, sahne işaretli: <C>## [S01] Başlık</C>. En üstte <C># Video başlığı</C> (YouTube başlığı
              olur). <C>Kaynak:</C> satırları okunmaz, <C>[H]</C> hüzün sesiyle okunur, <C>[Y]</C> yüz videosu sesine çıkar. Hedef
              ~150 kelime/dk (13 dk ≈ 1.900–2.000 kelime).
            </>,
            <>
              <B>Yeni anlatı</B>: <GoTo href="/anlatici/yeni">Yeni anlatı</GoTo> › kanal, ad ve konu (zorunlu). Ayarlar kanalın son
              anlatısından devralınır. Senaryoyu <B>Stüdyo</B> sekmesine yapıştırın.
            </>,
            <>
              <B>Flow prompt dosyası</B>: görsel kaynağı <B>Flow (kendi promptlarım)</B>. Her görsel için <C>### S05a</C> başlığı ve
              altında İngilizce prompt. Uzun sahnelere 2–3 görsel (a/b/c); her ~8–15 sn'ye bir görsel.
            </>,
            <>
              <B>Görselleri üret</B>: program Flow'da Resim / 16:9 / x1 seçer, stil referansını ekler, 2K indirir. Yeniden üretilen
              görselin eskisi <C>my-images/_eski/</C>'ye taşınır. Hazır görseller için <B>Kendi görsellerim</B> (<C>S01.png</C>…).
            </>,
            <>
              <B>Ses</B>: Seslendirme › referans ses yükle (10–15 sn temiz kayıt) → Chatterbox; aksanlıysa <B>Aksan düzeltme</B>{" "}
              (aşağıdaki bölüm).
            </>,
            <>
              <B>Telaffuz listesi</B>: <C>isim = okunuş</C> satırları; yalnız sese gider, altyazıda doğru yazım kalır.
            </>,
            <>
              <B>Tempo</B>: hedef ~150 kelime/dk; sese göre <B>0.85–1.2</B>. Cümle arası es ~0.35, sahne sonu ~0.8 sn. Yeniden
              okutmaz, önbellekten birleşir.
            </>,
            <>
              <B>Render</B>: kareler arası geçiş (0.6 sn), müzik teması (<C>tema:&lt;ad&gt;</C>, konuşmada kısılır), kanal kimliği
              (outro, filigran, <B>bölüm kartları</B>), altyazı, çözünürlük. Yeni projede kanal kimliğinin açık olduğunu kontrol edin.
            </>,
            <>
              <B>YouTube yayını</B>: başlık, açıklama (bölümler, kaynaklar, müzik atfı), etiketler otomatik; düzenlediğiniz hâl korunur.
              Yükleme için bir kez <GoTo href="/settings/youtube">YouTube bağlantısı</GoTo> (redirect{" "}
              <C>http://localhost:3333/api/youtube/callback</C>, bu bilgisayardan).
            </>,
            <>
              <B>Shorts</B>: <C>longform/shorts.md</C> tarifi (<C>### slug</C>, Bant, Cümleler "17-29, 40", Müzik, Başlık, Etiketler,
              Açıklama) → 1080×1920, planlı yükleme (her gün 20:00). Tempo ~1.3× iyi gider.
            </>,
            <>
              <B>Sonraki video</B>: aynı kanala bağlayın; sıra numarası, stil, ses ve render ayarları devralınır. Telaffuz listesine yeni
              isimleri ekleyin.
            </>,
          ]}
        />
        <Note title="Ayrıntılı belge">
          Program klasöründe <C>docs\YOL-HARITASI.md</C> bu yolu örneklerle anlatır (senaryo, prompt dosyası ve Shorts tarifi
          biçimleri dahil).
        </Note>
      </div>
    ),
  },
  {
    id: "genel-bakis",
    title: "Program ne yapar?",
    summary: "Dört üretim hattı ve programın Google Flow ile nasıl çalıştığı.",
    icon: Compass,
    keywords: "gorsel anlati sinema film cizgi film zaman yolcusu playwright api",
    body: (
      <div className="space-y-4">
        <p className="text-[13px] leading-relaxed text-muted">
          Tufanbeyli Video Stüdyosu, sahne işaretli senaryonuzdan bitmiş videoya kadar zinciri yürütür: Google Flow'da kendi
          promptlarınızla görselleri ürettirir (ya da kendi görsellerinizi kullanır), Chatterbox ile seslendirir, müziği ekler,
          FFmpeg ile tek MP4'te birleştirir; YouTube'a yükler ve Shorts üretir. Sinema film, çizgi film ve Zaman Yolcusu
          hatları <B>Ek özellikler</B>'den açılır.
        </p>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <LineCard icon={Images} title="Görsel anlatı" tag="Seslendirme + slayt">
            Uzun anlatılar için. Metin parçalara bölünür; her 10, 15 ya da 20 saniyede o anı gösteren durağan bir görsel
            üretilir. Ses, müzik ve altyazıyla slayt videosu olur. Video klip üretilmez.
          </LineCard>
          <LineCard icon={Clapperboard} title="Sinema film" tag="Flow video klipleri">
            Kameraya konuşan anlatıcı ve film sahneleri. Her sahne Flow'da Veo ile video klip olarak üretilir, sonra
            birleştirilir.
          </LineCard>
          <LineCard icon={Bot} title="Çizgi film" tag="3D / 2D · Flow klipleri">
            Pixar tarzı 3D ya da 2D anime karakterler. Ön-arka kimlik kartı ve film boyunca kilitli kostüm sayesinde
            karakterler her klipte aynı kalır.
          </LineCard>
          <LineCard icon={Hourglass} title="Zaman Yolcusu" tag="Tarih vlogu">
            Geçmişe giden bir sunucu ve yanındaki hayvan. Program konuyu internette araştırıp durak durak plan çıkarır. Kendi
            bölümünde listelenir.
          </LineCard>
        </div>
        <Note title="Flow'un resmî API'si kullanılmaz">
          Program, bilgisayarınızda açılan gerçek Chrome penceresini Playwright ile yönetir: promptu yazar, Generate'e basar,
          biten klibi indirir. Üretim sürerken o Chrome penceresini kapatmayın; simge durumuna küçültebilirsiniz.
        </Note>
      </div>
    ),
  },
  {
    id: "kurulum",
    title: "Kurulum ve gereksinimler",
    summary: "Gerekli programlar, kurulum komutları ve güncelleme.",
    icon: Wrench,
    keywords: "node ffmpeg chrome npm install db deploy port 3333 guncelleme veritabani",
    body: (
      <div className="space-y-4">
        <Rows
          rows={[
            [
              "Node.js 22 veya üstü",
              <>
                Kontrol: <C>node --version</C> — nodejs.org
              </>,
            ],
            [
              "FFmpeg + ffprobe",
              <>
                Kurulum: <C>winget install Gyan.FFmpeg</C>, ardından terminali ve programı yeniden başlatın.
              </>,
            ],
            ["Google Chrome", "Program sizin Chrome'unuzu ayrı bir otomasyon profiliyle açar."],
            [
              "Google Flow erişimi",
              <>
                <C>https://flow.google.com</C> adresinde, Flow kullanabilen bir Google hesabı ve yeterli kredi.
              </>,
            ],
          ]}
        />
        <Sub>İlk kurulum (proje klasöründe)</Sub>
        <p className="text-[13px] leading-relaxed text-muted">
          En kolayı <B>KUR.cmd</B> (bkz. "Sıfırdan kurulum"). Elle kurmak isterseniz:
        </p>
        <Commands lines={["npm install", "npm run db:deploy", "npm run build", "BASLAT.cmd"]} />
        <p className="text-[13px] leading-relaxed text-muted">
          Panel <C>http://localhost:3333</C> adresinde açılır. Ayar dosyası (<C>.env</C>) yoksa kurulum sırasında kendiliğinden
          oluşturulur. Program güncellendiğinde <C>npm run db:deploy</C> komutunu bir kez çalıştırın; veritabanı yeni sürüme
          taşınır, verileriniz korunur.
        </p>
      </div>
    ),
  },
  {
    id: "ayarlar",
    title: "Ayarlar ekranı",
    summary: "Ek özellikler, Flow adresi, Chrome profili, zamanlamalar ve FFmpeg.",
    icon: Settings,
    keywords: "ek ozellikler openai anahtar sifreli bellek tts seslendirme google azure piper elevenlabs paralel zaman asimi model matrisi",
    body: (
      <div className="space-y-4">
        <Rows
          rows={[
            [
              "Google Flow URL",
              <>
                Varsayılan <C>https://flow.google.com/</C>. Eski labs.google adresi kaydederken kendiliğinden yenisine
                çevrilir. Burayı genelde değiştirmeniz gerekmez.
              </>,
            ],
            ["Chrome profil klasörü", "Google oturumunuzun saklandığı yer (chrome-profile). Silerseniz yeniden giriş gerekir."],
            ["Proje klasörü", "Kliplerin, final videoların ve yayın dosyalarının yazıldığı yer: program klasöründeki projects. Değiştirilemez."],
            [
              "Paralel proje sayısı",
              "Aynı anda kaç anlatının üretileceği (1–6). Her anlatı kendi Flow sekmesinde çalışır. Başlangıçta 1–2 önerilir.",
            ],
            ["SlowMo (ms)", "Tarayıcı adımları arasındaki bekleme. Flow ağır yükleniyorsa biraz artırın."],
            [
              "Otomasyon zamanlamaları",
              "Bir klip için en fazla deneme sayısı, iki üretim arasındaki bekleme, üretim zaman aşımı (varsayılan 7 dakika) ve kontrol aralığı.",
            ],
            [
              "Varsayılan üretim ayarları",
              "Konuşma hızları (süre tahmini). Video klip hatları açıksa Flow video modeli, klip süresi ve en-boy oranı da burada.",
            ],
            ["FFmpeg", "ffmpeg ve ffprobe PATH'te değilse tam yolunu yazın."],
            ["Model destek matrisi", "Yalnız video klip hatları açıkken: hangi Flow video modelinin hangi süre ve oranları desteklediği."],
          ]}
        />
      </div>
    ),
  },
  {
    id: "flow",
    title: "Google Flow bağlantısı (yeni adres)",
    summary: "flow.google.com, Google girişi, tanıtım sayfası, doğrulama ekranları ve proje linkleri.",
    icon: Globe,
    keywords: "flow.google.com labs.google adres degisti giris oturum login captcha dogrulama about tanitim proje linki",
    body: (
      <div className="space-y-4">
        <Note tone="ok" title="Adres değişikliği programa işlendi">
          Google Flow 2026'da <C>flow.google.com</C> adresine taşındı. Eski <C>labs.google/fx/tools/flow</C> adresleri
          kalıcı yönlendirmeyle oraya gidiyor ve proje kimlikleri aynı kalıyor. Program eski adresleri (Ayarlar ve proje
          linkleri dahil) kendiliğinden yeni adrese çevirir; sizin bir şey yapmanız gerekmez.
        </Note>
        <Sub>Google girişi (bir kez)</Sub>
        <Steps
          items={[
            <>
              Kalibrasyon ya da Kurulum ekranından <B>Flow'u Aç</B> deyin. Program kendi Chrome profiliyle bir pencere açar.
            </>,
            <>
              Oturum yoksa Flow tanıtım sayfası (<C>flow.google.com/about</C>) gelir. Program <B>Google Flow ile oluştur</B>{" "}
              düğmesine basar ve Google giriş ekranını açar.
            </>,
            <>
              Hesabınızı seçip girişi <B>siz</B> tamamlayın. Şifreniz programa hiçbir zaman girilmez ve saklanmaz.
            </>,
            <>Oturum chrome-profile klasöründe kalır; sonraki açılışlarda yeniden giriş gerekmez.</>,
          ]}
        />
        <Sub>Doğrulama ekranları</Sub>
        <Bullets
          items={[
            <>
              CAPTCHA, iki adımlı doğrulama ya da "Kimliğinizi doğrulayın" ekranı çıkarsa otomasyon <B>durur</B> ve panelde
              "Elle doğrulama gerekiyor" yazar. Chrome'da doğrulamayı tamamlayıp <B>Devam Ettir</B>'e basın.
            </>,
            <>
              Ekranda böyle bir doğrulama yoksa bu bir yanlış alarmdır: Kalibrasyon ekranındaki <B>Kontrolü Atla</B> ile devam
              edebilirsiniz. Program hiçbir doğrulamayı aşmaya çalışmaz.
            </>,
          ]}
        />
        <Sub>Flow proje linkleri</Sub>
        <Bullets
          items={[
            <>
              Her anlatı ilk üretimde Flow'da kendi projesini açar ve linkini kendisi kaydeder (Proje Ayarları &gt;{" "}
              <B>Flow proje linki</B>).
            </>,
            <>
              Belirli bir Flow projesini kullanmak için o alana <C>https://flow.google.com/project/…</C> adresini yapıştırın.
              Eski labs.google linkleri de kabul edilir.
            </>,
            <>Zaman Yolcusu kendi Flow projesini kullanır; Anlatılar'daki projelerle karışmaz.</>,
          ]}
        />
      </div>
    ),
  },
  {
    id: "kalibrasyon",
    title: "Kalibrasyon: her şey nasıl otomatik olur?",
    summary: "Tek tıkla otomatik kalibrasyon, kendini onaran seçiciler ve Flow arayüzü değişince ne yapılacağı.",
    icon: Crosshair,
    keywords: "kalibrasyon otomatik secici selector generate prompt kutusu kendini onarma test elle tiklayarak arayuz degisti",
    body: (
      <div className="space-y-4">
        <p className="text-[13px] leading-relaxed text-muted">
          Kalibrasyon, programın Flow'daki öğeleri (prompt kutusu, Generate düğmesi, indirme menüsü…) tanımasıdır. Öğelerin
          çoğu için <B>yerleşik tarif</B> vardır; hiç kalibrasyon yapmasanız da program onları kendisi arar.{" "}
          <B>Otomatik Kalibre Et</B> bu tarifleri sizin Flow ekranınızda doğrulayıp kaydeder.
        </p>
        <Sub>Tek tıkla otomatik kalibrasyon (önerilen)</Sub>
        <Steps
          items={[
            <>
              <GoTo href="/calibration">Flow Kalibrasyonu</GoTo> ekranında <B>Otomatik Kalibre Et</B>'e basın. Tarayıcı
              kapalıysa program kendisi açar.
            </>,
            <>Oturum yoksa Chrome'da Google giriş ekranı açılır. Elle giriş yapıp düğmeye tekrar basın.</>,
            <>
              Program proje editörünü kendisi açar. Önce son anlatınızın Flow projesini dener, yoksa Flow'daki en yeni
              projeyi, hiç proje yoksa boş yeni bir proje açar (boş proje kredi harcamaz).
            </>,
            <>Tüm öğeleri arar ve bulduklarını kaydeder. Sonuç bildiriminde kaç öğenin bulunduğu yazar.</>,
            <>
              <B>Seçicileri Test Et</B> ile kontrol edin.
            </>,
          ]}
        />
        <Note title="Bazı öğeler o an ekranda olmayabilir">
          İlerleme göstergesi, hata bandı ve indirme menüsü yalnızca üretim sırasında ya da menü açıkken görünür. Testte
          bunların "bulunamadı" çıkması normaldir; üretim sırasında yerleşik tarifle bulunurlar.
        </Note>
        <Sub>Çalışırken kendini onarma</Sub>
        <p className="text-[13px] leading-relaxed text-muted">
          Her öğe için tek seçici değil, sıralı bir <B>yedek zinciri</B> tutulur. Flow arayüzünde bir düğme değişirse sıradaki
          aday devreye girer ve birincil seçici olur. Otomasyon günlüğünde "Seçici kendini onardı" yazar. Generate düğmesi hiç
          bulunamazsa prompt kutusunda Enter ile gönderilir.
        </p>
        <Sub>Tıklayarak tanıtma (yalnızca gerekirse)</Sub>
        <Steps
          items={[
            <>Chrome'da bir Flow projesi açın (prompt kutusunun göründüğü ekran).</>,
            <>
              Listede bulunamayan öğenin <B>Kalibre Et</B> düğmesine basın.
            </>,
            <>
              Flow penceresinde fareyi gezdirin; hedefin çevresinde mavi çerçeve oluşur. Tarif edilen öğeye tıklayın.
              Vazgeçmek için ESC.
            </>,
            <>Menü içindeki bir öğeyi (ör. "İndir") tanıtacaksanız önce o menüyü Flow'da elle açın.</>,
          ]}
        />
        <Note title="Generate'e siz basmak isterseniz">
          Proje Ayarları &gt; <B>Generate düğmesi: Elle basarım</B>. Program promptu yazar ve referansı ekler; Generate'e siz
          basarsınız, gerisi yine otomatik ilerler.
        </Note>
        <Sub>Flow arayüzü değişirse kontrol listesi</Sub>
        <Steps
          items={[
            <>
              <B>Otomatik Kalibre Et</B>'e bir kez basın.
            </>,
            <>
              <B>Seçicileri Test Et</B>: Generate ve prompt kutusu bulunuyor mu?
            </>,
            <>Bulunmayan öğeyi tıklayarak tanıtın.</>,
            <>
              Sorun sürerse Otomasyon sekmesindeki canlı günlükte hatanın ekran görüntüsü yolunu bulun:{" "}
              <C>projects/&lt;anlatı&gt;/screenshots/</C>.
            </>,
          ]}
        />
      </div>
    ),
  },
  {
    id: "yeni-anlati",
    title: "Yeni anlatı oluşturma",
    summary: "Formdaki her alan ve iki oluşturma düğmesinin farkı.",
    icon: CirclePlus,
    keywords: "yeni proje anlati bicim tur hikaye oner konu gorunum seslendirme alt yazi olustur",
    body: (
      <div className="space-y-4">
        <Rows
          rows={[
            ["1 · Anlatı adı", "Listede ve stüdyoda görünen ad. Hikâye başlığından ayrıdır; sonra değiştirilebilir."],
            ["2 · Biçim", "Görsel anlatı: senaryo + ses + görseller + montaj."],
            [
              "3 · Konu",
              <>
                Konuyu kendiniz yazın (zorunlu).
              </>,
            ],
            ["4 · Görünüm / görsel aralığı", "Çizgi filmde 3D ya da 2D ve yaş aralığı. Görsel anlatıda kaç saniyede bir yeni görsel geleceği."],
            ["5 · Görsel motoru", "Kareler Flow'da Nano Banana ile üretilir. Pro'nun kotası dolarsa Nano Banana 2'ye geçin."],
            ["6 · Seslendirme", "Konuşma dili (hikâye hangi dilde) ve ses (metni kim okuyacak). Duygulu anlatım açılıp kapatılabilir."],
            ["7 · Alt yazı", "Açıksa her klibin metni filmde aynı konumda ve aynı stilde görünür."],
          ]}
        />
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <Note title="… oluştur">Anlatı açılır; adımları (hikâye, klipler, karakter, otomasyon) kendiniz yürütürsünüz.</Note>
          <Note tone="ok" title="Oluştur + Otomatik yürüt">
            Otopilot devreye girer: render dışındaki her şey kendiliğinden ilerler.
          </Note>
        </div>
      </div>
    ),
  },
  {
    id: "otopilot",
    title: "Otopilot",
    summary: "Render dışında tüm zinciri tek başına yürüten mod ve kesintiden sonra kaldığı yerden devam etmesi.",
    icon: Bot,
    keywords: "otopilot otomatik yurut devam kesinti yeniden basla tam otomatik",
    show: (f) => f.aiStory,
    body: (
      <div className="space-y-4">
        <Rows
          rows={[
            [
              "Sinema / çizgi film",
              "Hikâye → kliplere bölme (film planı ve kadro) → tüm kadro görselleri → Flow otomasyonu (klip videoları) → kapak. Render sizde kalır.",
            ],
            ["Görsel anlatı", "Senaryo → parçalar → ses → kareler. Montaj (render) sizde kalır."],
          ]}
        />
        <Bullets
          items={[
            <>Çalışma alanının üstündeki bant hangi adımda olduğunu gösterir.</>,
            <>
              Bir adım hata verirse program birkaç saniye bekleyip <B>kaldığı yerden</B> yeniden dener. Google girişi gibi elle
              müdahale gerekiyorsa açık bir mesajla durur.
            </>,
            <>Program kapanırsa yeniden açıldığında yarım kalan otopilot kendiliğinden sürer.</>,
            <>Adımlar tekrarlanabilir: var olan hikâye, klip ve görseller yeniden üretilmez, atlanır.</>,
          ]}
        />
      </div>
    ),
  },
  {
    id: "calisma-alani",
    title: "Sinema ve çizgi film çalışma alanı",
    summary: "Hikaye, Klipler, Karakter, Promptlar, Otomasyon, Render, Yayın ve Proje Ayarları sekmeleri.",
    icon: LayoutPanelTop,
    keywords: "sekme hikaye klipler karakter promptlar otomasyon render yayin proje ayarlari duraklat devam durdur basarisiz",
    show: (f) => f.cinemaFilm || f.cartoon,
    body: (
      <div className="space-y-4">
        <Rows
          rows={[
            [
              "Hikaye",
              <>
                <B>Hikaye Oluştur</B>, metni düzenleyin (yalnızca konuşulacak metin). Hazır eylemler: Daha Korkutucu, Daha
                Gizemli, Kısalt, Uzat, Açılışı Güçlendir, Sonu Değiştir, Yeniden Oluştur. Sonra <B>Hikayeyi Kliplere Böl</B>.
              </>,
            ],
            [
              "Klipler",
              "Her klibin metni, süresi ve türü (anlatıcı ya da dış sesli film sahnesi). Birleştir, böl, sürükleyip sırala, CSV/JSON dışa aktar.",
            ],
            [
              "Karakter",
              "Referans görseli yükleyin (önerilen) ya da üretip onaylayın. Karakter kilidindeki tarifler her klipte aynen kullanılır; yüz ve kıyafet sabit kalır.",
            ],
            ["Promptlar", "Prompt şablonunu düzenleyin, Tüm Promptları Oluşturun, bir klip seçip son promptu önizleyin."],
            [
              "Otomasyon",
              <>
                <B>Başlat</B>, <B>Duraklat</B>, <B>Devam Ettir</B>, <B>Durdur</B>, o anki klibi <B>İptal Et</B>,{" "}
                <B>Başarısızları Yeniden Dene</B>, <B>Sıfırla</B>. Üretim hattı her klibin anlık adımını, canlı günlük tüm
                olayları gösterir (gizli bilgiler maskelenir).
              </>,
            ],
            [
              "Render",
              <>
                Yöntem (otomatik, doğrudan birleştir ya da yeniden kodla), çözünürlük (kaynak, 1080p, 1440p, 4K) ve klip
                geçişlerinde ses yumuşatma. <B>Final Videoyu Oluştur</B> sonunda kalite raporu ve oynatıcı gelir.
              </>,
            ],
            [
              "Yayın",
              "Başlık ve açıklama, başlık varyantları, etiketler, bölümler, thumbnail ve konseptleri, SRT altyazı, çoklu dil varyantları, kanal ön ayarları, sabit yorum, community post, Shorts/CTA ve yükleme kontrol listesi.",
            ],
            [
              "Proje Ayarları",
              "Flow video modeli, klip süresi, en-boy oranı, çıktı sayısı, Generate düğmesi (otomatik/elle), otomasyon modu (tam/yarı otomatik), Flow proje linki, hedef süre, tür, konuşma dili ve hızı.",
            ],
          ]}
        />
        <Note title="Model seçimi">
          Veo 3.1 Fast çoğu iş için dengelidir. Quality daha yavaştır ve 10 saniyelik klip destekler. Lite referans görsel
          desteklemez; karakter tutarlılığı gereken işlerde Fast ya da Quality seçin.
        </Note>
      </div>
    ),
  },
  {
    id: "gorsel-anlati",
    title: "Görsel anlatı stüdyosu",
    summary: "Tek tuşla senaryo, ses ve zamanlı görseller; müzik ve slayt montajı.",
    icon: Images,
    keywords: "gorsel anlati longform slayt tek tus uret muzik music ken burns render fps",
    body: (
      <div className="space-y-4">
        <Steps
          items={[
            <>
              Stüdyoda konuyu girin ve <B>Tek tuş üret</B>'e basın: senaryo, seslendirme ve konuşmaya göre zamanlanmış görseller
              üretilir.
            </>,
            <>Görsel aralığını (10/15/20 sn), görsel hareketini, TTS hızını ve perdesini ayarlayın.</>,
            <>
              <B>Render (slayt montaj)</B> bölümünde çözünürlük, kare hızı ve kalite seçip videoyu oluşturun.
            </>,
          ]}
        />
        <Note title="Arka plan müziği">
          Telifsiz müziklerinizi <C>music</C> klasörüne koyun (.mp3 .wav .m4a .aac .ogg .flac). Dosya adına ruh hâli anahtarı
          yazarsanız (<C>dark-ambient</C>, <C>cinematic-soft</C>, <C>meditation</C>…) türe göre seçilir. Yalnızca bir anlatıya
          özel müzik için <C>projects/&lt;anlatı&gt;/longform/</C> klasörünü kullanın.
        </Note>
      </div>
    ),
  },
  {
    id: "ses-chatterbox",
    title: "Ses: Chatterbox + aksan düzeltme (Seed-VC)",
    summary: "Referans sesle klon anlatım, aksan düzeltme hattı, ses sunucuları ve sık hatalar.",
    icon: Mic,
    keywords: "ses seslendirme chatterbox seed-vc seedvc aksan duzeltme referans ses klon 3901 3902 sunucu tempo telaffuz exaggeration cfg",
    body: (
      <div className="space-y-4">
        <Rows
          rows={[
            [
              "Chatterbox (port 3901)",
              <>
                Seslendirme sunucusu. Senaryoyu cümle cümle, referans sesinizin klonuyla okur. Klasör{" "}
                <C>araclar\chatterbox-tts-ui</C> (yoksa <C>%USERPROFILE%\chatterbox-tts-ui</C>), referanslar <C>sesler\</C> içinde.
              </>,
            ],
            [
              "Seed-VC (port 3902)",
              <>
                Aksan düzeltme. Sesin <B>rengini</B> referansa çevirir. Klasör <C>araclar\seed-vc</C>; NVIDIA ekran kartı gerekir.
              </>,
            ],
            ["Kim açar?", "BASLAT.cmd, kapalıysa ikisini de simge durumunda açar. Elle: chatterbox-sunucu.bat / seedvc-sunucu.bat."],
          ]}
        />
        <Sub>Referans ses</Sub>
        <Bullets
          items={[
            <>
              Stüdyo › Seslendirme › <B>Referans ses yükle</B>: sakin, temiz (müziksiz, yankısız), anlatım tonunda 10–15 sn. Chatterbox
              yalnız <B>ilk ~10 saniyeyi</B> kullanır.
            </>,
            <>
              Sesi değiştirdiyseniz <B>yeni bir adla</B> yükleyin; aynı adla yüklenen ses önbellekteki eski cümleleri kullanır.
            </>,
            <>
              Exaggeration (duygu, 0.5 doğal), CFG / Pace, Temperature, Seed (0 = her seferinde farklı, sabit sayı = aynı metin hep aynı).
            </>,
          ]}
        />
        <Sub>Aksan düzeltme nasıl çalışır?</Sub>
        <Steps
          items={[
            <>
              <B>Aksan düzeltme (Seed-VC)</B> açıkken Chatterbox her cümleyi kendi anadili İngilizce sesiyle okur.
            </>,
            <>Seed-VC v2 o sesin rengini sizin referansınıza çevirir: sizin sesiniz, doğal aksan.</>,
            <>
              Kapalıyken Chatterbox referansı doğrudan klonlar (referans aksanlıysa okuma da aksanlı olur).
            </>,
          ]}
        />
        <Bullets
          items={[
            <>
              Ayarlar: Kalite adımı (difüzyon; çok = temiz ama yavaş), Referansa benzerlik, Anlaşılırlık, Uzunluk (1 = aynı), Top-p,
              Temperature, Tekrar cezası.
            </>,
            <>
              <B>Aksanı ve tonlamayı da referanstan al</B> genelde kapalı kalmalı; açarsanız aksan geri gelir.
            </>,
            <>
              Aksan düzeltme ayarları önbellek anahtarına girer: değiştirince yalnız etkilenen cümleler yeniden üretilir.
            </>,
          ]}
        />
        <Note tone="warn" title="Chatterbox arayüzü ile sunucu aynı anda açılmaz">
          Chatterbox'ın kendi arayüzü (<C>run.bat</C>) açıkken ses sunucusu bellek yetmediği için çöker. Arayüzü kapatıp sunucuyu açın;
          BASLAT bu durumda uyarı yazar.
        </Note>
        <Note title="Kurulu değilse">
          <C>KUR.cmd -EksikleriTamamla</C> yalnız eksik olanı kurar (ör. Seed-VC v2 modelleri: cfm_small, ar_base, ASTRAL, campplus,
          BigVGAN, whisper-small). Durumu görmek için <C>KUR.cmd -SadeceKontrol</C>.
        </Note>
      </div>
    ),
  },
  {
    id: "zaman-yolcusu",
    title: "Zaman Yolcusu",
    summary: "Tarih vlogu: araştırma, sunucu, yol arkadaşı ve kendi Flow projesi.",
    icon: Hourglass,
    keywords: "zaman yolcusu tarih vlog sunucu yol arkadasi hayvan arastirma donem",
    show: (f) => f.timeTravel,
    body: (
      <div className="space-y-4">
        <Steps
          items={[
            <>
              <GoTo href="/zaman-yolcusu/yeni">Yeni yolculuk</GoTo> açın ve hangi tarihe ya da olaya gidileceğini yazın. Yıl, yer ve
              görmek istediğiniz anları ne kadar açık yazarsanız plan o kadar isabetli olur.
            </>,
            <>Program internette araştırıp durak durak plan ve doğru bilgileri çıkarır. Dönemi seçin.</>,
            <>
              <B>Sunucu</B>: cinsiyet, görünüm (İngilizce yazarsanız Flow daha iyi anlar) ve tüm bölüm boyunca değişmeyen kıyafet.
            </>,
            <>
              <B>Yol arkadaşı</B>: sunucunun yanında gezen hayvan. Kendi referans görseli olur, konuşmaz.
            </>,
            <>Süre, konuşma dili, arka plan müziği ve kapak yazısını seçin.</>,
            <>
              Flow proje adresi bu bölüme özeldir. Boş bırakırsanız ilk üretimde yeni bir Flow projesi açılır ve yolculuğa
              bağlanır.
            </>,
          ]}
        />
        <Note tone="warn" title="Kimlik görselleri şart">
          Sunucunun ve yol arkadaşının referans görselleri olmadan otomasyon başlamaz; yoksa her klipte farklı bir yüz ya da
          farklı bir hayvan çıkar. Önce Karakter sekmesinden bu görselleri üretin.
        </Note>
      </div>
    ),
  },
  {
    id: "dosyalar",
    title: "Dosyalar nerede?",
    summary: "Proje klasörü düzeni, günlükler, Chrome profili ve veritabanı.",
    icon: FolderTree,
    keywords: "klasor dosya projects log screenshot final mp4 srt yedek veritabani dev.db",
    body: (
      <div className="space-y-4">
        <Commands
          lines={[
            "projects/<anlatı>/",
            "  story/            hikâye metni",
            "  clips.json        klip listesi",
            "  character/        referans görseller",
            "  prompts/          001.txt, 002.txt …",
            "  clips/            001.mp4, 002.mp4 …",
            "  frames/           son kareler, sahne görselleri",
            "  screenshots/      hata anındaki ekran görüntüsü + HTML",
            "  output/           final.mp4, final.srt, publish/",
          ]}
        />
        <Rows
          rows={[
            ["Klasörü Aç", "Çalışma alanının üstündeki düğme, anlatının klasörünü Windows Gezgini'nde açar."],
            ["logs/app.log", "Tüm olaylar. API anahtarları ve çerezler maskelenir."],
            ["chrome-profile/", "Otomasyon Chrome'unun profili ve Google oturumu."],
            ["prisma/dev.db", "Veritabanı. Yedeklemek için program kapalıyken kopyalayın."],
          ]}
        />
      </div>
    ),
  },
  {
    id: "paket",
    title: "Paket hazırlama / başka bilgisayara taşıma",
    summary: "Başkalarına hafif zip, kendinize tam yedek; pakete asla girmeyenler.",
    icon: Package,
    keywords: "paket zip dagitim yedek tasima baska bilgisayar paket-hazirla tam projeler dahil gizli chrome-profile",
    body: (
      <div className="space-y-4">
        <Commands
          lines={[
            "powershell -ExecutionPolicy Bypass -File scripts\\paket-hazirla.ps1",
            "    hafif paket → Belgeler\\TufanbeyliPaket\\Tufanbeyli-Video-Studyosu-<tarih>.zip",
            "    -Hedef E:\\Yedek        başka klasör / dosya adı",
            "    -Deneme                 zip yazmadan neyin gireceğini ve boyutu gösterir",
            "    -Tam                    + node_modules, .next, ses araçları (.venv + modeller) ~20 GB",
            "    -Tam -ProjelerDahil     + projects\\ ve veritabanı",
          ]}
        />
        <Rows
          rows={[
            [
              "Hafif paket (başkalarına)",
              "Program kaynağı, veritabanı şeması (veritabanı yok), betikler, marka, müzik (KAYNAKLAR.txt atıflarıyla), belgeler, KUR.cmd, BASLAT.cmd, .env.example ve ses sunucularının ek dosyaları. Karşı taraf zipi çıkarıp KUR.cmd'ye çift tıklar.",
            ],
            [
              "Tam paket (kendinize)",
              "Kurulumsuz açılış için yedek. Yalnız Windows + NVIDIA bilgisayarda, tercihen aynı kullanıcı adıyla sorunsuz; .venv bozulursa KUR.cmd onu kenara alıp yeniden kurar.",
            ],
            [
              "Asla girmeyenler",
              <>
                <C>data\</C> (kullanıcılar, oturum ve yerel anahtar, kurulum kodu, YouTube, kanallar), <C>config\</C> (şifreleme
                anahtarı), <C>.env</C>, <C>chrome-profile\</C> (Google/Flow girişi), <C>logs\</C>, <C>output\</C>. Betik zipi yazdıktan
                sonra tarar; yasak dosya bulursa zipi siler.
              </>,
            ],
          ]}
        />
        <Note title="Yeni bilgisayarda">
          Zipi çıkar → <B>KUR.cmd</B> → <B>BASLAT.cmd</B> → ilk yönetici (kurulum kodu) → <B>Kurulum</B> sihirbazında Flow'a bir kez giriş.
          Projeleri taşıyorsanız program klasörünün yolu aynı kalmalı (veritabanı mutlak yol tutar).
        </Note>
      </div>
    ),
  },
  {
    id: "gelistirici",
    title: "Geliştirmek isteyenler için",
    summary: "Yığın, klasörler, derleme kuralları, testler, güvenlik ve ses sunucusu API'leri — insanlar ve yapay zekâ ajanları için.",
    icon: Code,
    keywords: "gelistirici gelistirme kod ajan claude next build dev vitest tsc prisma api mimari middleware x-panel-key parmak izi",
    body: (
      <div className="space-y-4">
        <Rows
          rows={[
            ["Yığın", "Next.js 15 (App Router) + React 19 + Tailwind 4, Prisma 6 + SQLite, Playwright (sistem Chrome'u), FFmpeg, Python ses sunucuları."],
            [
              "Klasörler",
              <>
                <C>src/lib</C> saf mantık (testli), <C>src/server/services</C> iş mantığı, <C>src/server/automation</C> Flow,{" "}
                <C>src/app/api</C> rotalar, <C>tests/</C> vitest.
              </>,
            ],
            [
              "Kontrol",
              <>
                <C>npx tsc --noEmit -p .</C> ve <C>npx vitest run</C> (panel açıkken de güvenli).
              </>,
            ],
            [
              "Ajan / betik erişimi",
              <>
                API çağrısına <C>x-panel-key: &lt;data\yerel-anahtar&gt;</C> başlığı eklenir (yönetici sayılır, yalnız bu bilgisayar).
              </>,
            ],
            [
              "Ses sunucuları",
              <>
                Chatterbox <C>POST /v1/audio/speech</C> (3901), Seed-VC <C>POST /v1/convert?target=…</C> (3902); ikisi de yalnız 127.0.0.1.
              </>,
            ],
          ]}
        />
        <Note tone="warn" title="Çalışan panelde next dev yok">
          Panelin klasöründe <C>next dev</C> çalıştırmayın; <C>.next</C>'i ezer ve açık paneli bozar. Kod değişince: paneli kapatın →{" "}
          <C>npx next build</C> → BASLAT.cmd. Denemeler için klasörün bir kopyasında <C>npm run dev</C> kullanın.
        </Note>
        <Note title="Ayrıntılı belge">
          <C>docs\GELISTIRICI.md</C>: modüller ve sorumlulukları, parmak izi aşamaları, giriş/güvenlik modeli, veri dosyaları, ses
          sunucusu sözleşmeleri ve "yeni özellik eklerken" kontrol listesi. Bir yapay zekâ kodlama ajanına önce bu dosyayı okutun.
        </Note>
      </div>
    ),
  },
  {
    id: "sorun-giderme",
    title: "Sorun giderme",
    summary: "En sık karşılaşılan durumlar ve çözümleri.",
    icon: LifeBuoy,
    keywords: "hata sorun cozum giris bekliyor editor acik degil kota kredi politika zaman asimi ffmpeg profil kilitli port",
    body: (
      <div className="space-y-4">
        <Rows
          rows={[
            [
              "Üst çubukta \"Flow: müdahale\" / Giriş bekliyor",
              <>
                Google oturumu yok ya da düşmüş. Chrome penceresinde giriş yapın, sonra Otomasyon sekmesinde <B>Devam Ettir</B>.
              </>,
            ],
            [
              "Flow tanıtım sayfası açılıyor",
              <>
                Oturum kapanmış (<C>flow.google.com/about</C>). <B>Flow'u Aç</B> giriş ekranını kendisi açar; girişi siz
                tamamlayın.
              </>,
            ],
            [
              "\"Flow editörü açık değil\"",
              <>
                Proje sayfası açılamadı. Chrome'da projeyi açıp <B>Devam Ettir</B>'e basın. Kalıcı çözüm: Proje Ayarları &gt;
                Flow proje linki.
              </>,
            ],
            [
              "Öğe bulunamıyor / seçici hatası",
              <>
                Flow arayüzü değişmiş olabilir. <B>Otomatik Kalibre Et</B>'e basın; olmazsa o öğeyi tıklayarak tanıtın.
              </>,
            ],
            [
              "Generate'e basılıyor ama üretim başlamıyor",
              "Kredi bitmiş ya da ayar uyumsuz olabilir (ör. 10 sn + 9:16). Flow penceresine bakın; Proje Ayarları'nda model, süre ve oranı kontrol edin.",
            ],
            [
              "İçerik politikası uyarısı",
              <>
                Prompt Flow politikasına takıldı. Klibin metnini yumuşatıp klibi <B>Yeniden Yap</B>.
              </>,
            ],
            ["Üretim zaman aşımı", "Ayarlar > Üretim zaman aşımı değerini artırın. Hata anının ekran görüntüsü screenshots klasöründedir."],
            [
              "Chrome açılır açılmaz kapanıyor / profil kilitli",
              "Aynı otomasyon profilini kullanan başka bir Chrome penceresi açık. Onu kapatın; program da kilidi çözmeyi dener.",
            ],
            [
              "\"ffmpeg bulunamadı\"",
              <>
                <C>winget install Gyan.FFmpeg</C>, sonra terminali ve programı yeniden başlatın.
              </>,
            ],
            [
              "Program kapandı, iş yarım kaldı",
              <>
                Yeniden açın. Otopilot kendiliğinden sürer. Otomasyon "duraklatıldı" görünüyorsa <B>Devam Ettir</B>; biten
                klipler atlanır.
              </>,
            ],
            ["Panel açılmıyor (port 3333 dolu)", "Programın başka bir kopyası açık. Onu kapatıp yeniden başlatın."],
          ]}
        />
      </div>
    ),
  },
  {
    id: "guvenlik",
    title: "Güvenlik ve gizlilik",
    summary: "Anahtarlar, Google oturumu ve programın asla yapmadıkları.",
    icon: ShieldCheck,
    keywords: "guvenlik gizlilik sifre anahtar maskeleme captcha",
    body: (
      <Bullets
        items={[
          <>
            API anahtarları (YouTube ve seslendirme) tarayıcıya gönderilmez. Şifreli saklama seçilirse AES-256-GCM ile yerel veritabanına
            yazılır; şifreleme anahtarı <C>config/.local-encryption-key</C> dosyasındadır.
          </>,
          <>Günlüklerde API anahtarları, Google çerezleri ve tokenlar otomatik maskelenir.</>,
          <>Google şifreniz hiçbir ekranda istenmez; giriş her zaman sizin elinizdedir.</>,
          <>CAPTCHA ve doğrulama ekranları aşılmaya çalışılmaz; kredi ve limit engelleri de aşılmaz.</>,
        ]}
      />
    ),
  },
  {
    id: "sss",
    title: "Sık sorulan sorular",
    summary: "Kalibrasyon sıklığı, paralel üretim, kredi, eski linkler.",
    icon: CircleHelp,
    keywords: "sss soru kalibrasyon her seferinde paralel kredi eski link bilgisayar",
    body: (
      <div className="space-y-2">
        <Faq q="Kalibrasyonu her seferinde yapmam gerekir mi?">
          Hayır, bir kez yeterli. Flow arayüzü değişirse <B>Otomatik Kalibre Et</B>'e bir kez daha basmanız yeter; çalışma
          sırasında yedek seçiciler zaten kendiliğinden devreye girer.
        </Faq>
        <Faq q="Üretim sürerken bilgisayarı kullanabilir miyim?">
          Evet. Yalnızca otomasyonun açtığı Chrome penceresini kapatmayın ve aynı otomasyon profilini başka bir pencerede
          açmayın. Pencereyi küçültebilirsiniz.
        </Faq>
        <Faq q="Aynı anda birden fazla anlatı üretebilir miyim?">
          Evet, Ayarlar'daki paralel proje sayısı kadar. Her anlatı kendi Flow sekmesinde ve kendi Flow projesinde çalışır.
        </Faq>
        <Faq q="Flow kredim biterse ne olur?">
          Program durur ve açık bir hata gösterir. Kredi yenilenince Otomasyon sekmesinde <B>Başarısızları Yeniden Dene</B> ya da{" "}
          <B>Devam Ettir</B>'e basın.
        </Faq>
        <Faq q="Eski labs.google linkli projelerim çalışır mı?">
          Evet. Aynı proje kimliğiyle flow.google.com'da açılır; program linki kendiliğinden yeni adrese çevirir.
        </Faq>
      </div>
    ),
  },
];

/** Turkce harfleri sadelestirip kucuk harfe cevirir (arama icin). */
function fold(text: string): string {
  return text
    .toLocaleLowerCase("tr")
    .replace(/ı/g, "i")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c");
}

export default function GuidePage() {
  const [query, setQuery] = React.useState("");
  const [activeId, setActiveId] = React.useState(SECTIONS[0].id);
  const { features } = useExtraFeatures();

  const visible = React.useMemo(() => {
    const enabled = SECTIONS.filter((section) => !section.show || section.show(features));
    const needle = fold(query.trim());
    if (!needle) return enabled;
    const words = needle.split(/\s+/).filter(Boolean);
    return enabled.filter((section) => {
      const haystack = fold(`${section.title} ${section.summary} ${section.keywords}`);
      return words.every((word) => haystack.includes(word));
    });
  }, [query, features]);

  // Ekranda olan bolumu icindekilerde vurgula
  React.useEffect(() => {
    const targets = visible.map((section) => document.getElementById(section.id)).filter((node): node is HTMLElement => !!node);
    if (targets.length === 0) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const top = entries.filter((entry) => entry.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (top) setActiveId(top.target.id);
      },
      { rootMargin: "-90px 0px -60% 0px" }
    );
    targets.forEach((node) => observer.observe(node));
    return () => observer.disconnect();
  }, [visible]);

  return (
    <div className="pb-16">
      <PageHeader
        eyebrow="Yardım"
        title="Kullanım Rehberi"
        description="Kurulumdan yayına kadar her ekran, otomatik akış (otopilot ve otomatik kalibrasyon), Google Flow'un yeni adresi ve sorun giderme — adım adım."
        actions={
          <Link href="/setup">
            <Button variant="outline" size="sm">
              <Wrench className="h-3.5 w-3.5" /> Kurulum kontrolü
            </Button>
          </Link>
        }
      />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[240px_minmax(0,1fr)]">
        <aside className="xl:sticky xl:top-[92px] xl:self-start">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-2" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Rehberde ara (ör. kalibrasyon)"
              aria-label="Rehberde ara"
              className="pl-8 pr-8"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="focus-ring absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-2 hover:text-foreground"
                aria-label="Aramayı temizle"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <nav aria-label="İçindekiler" className="mt-3 rounded-[14px] border border-border bg-surface p-2 card-shadow">
            <div className="px-2 pb-1.5 pt-1 text-[10px] font-bold uppercase tracking-[0.16em] text-muted-2">İçindekiler</div>
            <div className="flex flex-wrap gap-1 xl:flex-col xl:gap-0.5">
              {visible.map((section) => {
                const Icon = section.icon;
                const active = activeId === section.id;
                return (
                  <a
                    key={section.id}
                    href={`#${section.id}`}
                    aria-current={active ? "location" : undefined}
                    className={cn(
                      "focus-ring flex items-center gap-2 rounded-[9px] px-2 py-1.5 text-[12.5px] font-medium",
                      active ? "bg-primary-soft text-primary-strong" : "text-muted hover:bg-surface-2 hover:text-foreground"
                    )}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{section.title}</span>
                  </a>
                );
              })}
            </div>
          </nav>
        </aside>

        <div className="min-w-0 space-y-5">
          {visible.length === 0 && (
            <div className="rounded-[16px] border border-border bg-surface p-8 text-center text-[13px] text-muted card-shadow">
              &quot;{query}&quot; için sonuç yok. Daha kısa bir kelime deneyin (ör. &quot;flow&quot;, &quot;render&quot;, &quot;hata&quot;).
            </div>
          )}
          {visible.map((section) => {
            const Icon = section.icon;
            return (
              <section
                key={section.id}
                id={section.id}
                className="scroll-mt-[92px] rounded-[18px] border border-border bg-surface card-shadow"
              >
                <header className="flex items-start gap-3.5 rounded-t-[18px] border-b border-border bg-gradient-to-b from-surface-2 to-surface px-5 py-4">
                  <span className="icon-tile icon-tile-primary h-9 w-9 shrink-0 rounded-[11px]">
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <h2 className="text-[16px] font-bold tracking-[-0.01em] text-foreground">{section.title}</h2>
                    <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted">{section.summary}</p>
                  </div>
                </header>
                <div className="px-5 py-5">{section.body}</div>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
