# Tufanbeyli Video Stüdyosu

![Tufanbeyli Video Stüdyosu](docs/banner.png)

Windows için yerel çalışan bir video üretim paneli: senaryo, seslendirme, görsel, montaj ve YouTube'a yükleme tek yerde.
Next.js + Prisma (SQLite) panel, Electron masaüstü uygulaması olarak paketlenir. Her kurulum **boş** başlar;
hesaplarınızı (YouTube, ElevenLabs, OpenAI…) kendiniz bağlarsınız. İçinde hiçbir kişisel anahtar, oturum ya da veri yoktur.

*A local, Windows-based video production studio (script → voice → visuals → edit → YouTube upload). Every install starts empty;
you connect your own accounts. Interface is in Turkish; content and data fetching work in both Turkish and English.*

## Kurulum

### A) Hazır kurulum (önerilen)
1. [Releases](https://github.com/emresevli/tufanbeyli-video-studyosu/releases/latest) sayfasından **`tufanbeyli-video-studyosu-masaustu-setup-1.0.0.exe`** (Setup) dosyasını indirin.
2. Çalıştırın. Windows "Bilinmeyen yayıncı" derse **Ek bilgi → Yine de çalıştır** (uygulama imzasızdır).
3. İlk açılışta eksik bileşenler (FFmpeg, Python + yerel ses sunucuları, Whisper) GitHub Releases'ten,
   ses modelleri Hugging Face'ten kendiliğinden iner. Yarıda kalırsa kaldığı yerden devam eder.

### B) Kaynaktan
Gerekenler: Windows 10/11 64 bit, Node.js 22+, Git, FFmpeg (PATH'te). İsteğe bağlı: NVIDIA ekran kartı (yerel ses klonlama için).

```powershell
git clone https://github.com/emresevli/tufanbeyli-video-studyosu.git
cd tufanbeyli-video-studyosu
npm install
npx prisma migrate deploy
npm run build
npm start
```
Panel: http://localhost:3333 — ya da `KUR.cmd` (her şeyi kurar) ve `BASLAT.cmd`. Ayrıntı: `KURULUM-OKU.txt`.

## İlk açılış: boş kurulumu bağlama
1. Yönetici hesabınızı oluşturun (istenen kurulum kodu başlatma penceresinde yazar).
2. **Kurulum** sayfası adım adım yönlendirir:
   - **YouTube:** Google Cloud'da kendi OAuth istemcinizi (Masaüstü uygulaması) oluşturup *Ayarlar → YouTube*'a kimlik + gizli anahtarı girin, "Bağlan" deyin.
   - **Seslendirme:** *Ayarlar*'dan ElevenLabs ya da OpenAI anahtarı, veya yerel Chatterbox / Seed-VC ses sunucuları.
   - **Görsel:** Google Flow için programın kendi Chrome penceresinde bir kez Google girişi (şifre programa girmez).
   - Kanal profili: kanal adı, dil (Türkçe / İngilizce), konu, görsel stil.
3. Anahtarlar bilgisayarınızda şifreli saklanır; hiçbir yere gönderilmez.

## Bilgi çekme (Türkçe + İngilizce)
Panelin spor modülü maç verisini ESPN'den, oyuncu fotoğraflarını Wikimedia Commons / Wikidata'dan çeker.
Ayrıca komut satırı araçları (API anahtarı gerekmez):

```powershell
# RSS haberleri: dil tr|en|hepsi, kategori spor|genel|teknoloji|dizi-film|hepsi
node scripts/bilgi/haber-cek.cjs --dil tr --kategori spor --saat 24
node scripts/bilgi/haber-cek.cjs --dil en --anahtar "transfer,injury"

# Vikipedi özeti + görsel + Wikidata kimliği (Türkçe yoksa İngilizceye düşer)
node scripts/bilgi/wiki-ozet.cjs "Arda Güler" --dil tr
node scripts/bilgi/wiki-ozet.cjs "Gandalf" --dil en

# YouTube'da bu hafta en çok izlenenler (yt-dlp gerekir, YouTube API kotası harcamaz)
node scripts/bilgi/yt-trend.cjs --dil en --sorgu "premier league,champions league"
```
Sonuçlar `data/bilgi/` altına JSON olarak yazılır. Kaynak listesi `varsayilan-veri/haber-kaynaklari.json`;
kendi listeniz için onu `data/haber-kaynaklari.json` olarak kopyalayıp düzenleyin.

## Klasörler
| Klasör | İçerik |
|---|---|
| `src/` | Next.js panel (arayüz + API + üretim servisleri) |
| `prisma/` | Veritabanı şeması ve göçler (veritabanı her kurulumda boş oluşur) |
| `scripts/` | Kurulum, derleme, bilgi çekme ve yardımcı betikler |
| `masaustu/` | Electron masaüstü uygulaması ve kurulum paketleyici |
| `music/` | Arka plan müzikleri (CC BY 4.0, Kevin MacLeod — `music/KAYNAKLAR.txt`) |
| `varsayilan-veri/` | Başlangıç verisi: telaffuz sözlükleri, haber kaynakları |

## Masaüstü paketini kendiniz derlemek
```powershell
npm run build
cd masaustu
npm install
npm run panel-hazirla   # paneli masaustu/build/panel'e kopyalar, gizli bilgi taraması yapar
npm run dist            # masaustu/dist/…Setup.exe
```

## Lisans
MIT — bkz. [LICENSE](LICENSE). Müzikler ayrı lisanslıdır (CC BY 4.0).

## Destek
Tamamen ücretsiz. İşinize yaradıysa bir ⭐ yıldız bırakmanız yeterli; yorum ve önerileri okumaktan mutluluk duyarız.

[![yulee.com.tr](docs/yulee.png)](https://yulee.com.tr)
