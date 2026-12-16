<#
.SYNOPSIS
  Tufanbeyli Video Stüdyosu için dağıtım paketi (zip) hazırlar.

.DESCRIPTION
  Hafif paket (varsayılan): başkalarına verilecek kaynak paket. İçinde program kaynağı, prisma şeması + göçler
  (veritabanı YOK), betikler, marka dosyaları, müzik (KAYNAKLAR.txt atıflarıyla), belgeler, KUR.cmd, BASLAT.cmd,
  .env.example ve ses sunucularının ek dosyaları (araclar-ekleri\) vardır. Karşı taraf zipi çıkarıp KUR.cmd'ye
  çift tıklar.

  -Tam: sahibin kendi yedeği. Ek olarak node_modules, .next ve iki ses aracı klasörü (.venv ve model önbellekleriyle)
  girer. ~20 GB tutar ve yalnız Windows + NVIDIA (CUDA) bilgisayarda, tercihen aynı kullanıcı adıyla çalışır.

  Hiçbir modda girmeyenler: data\ (kullanıcılar, oturum anahtarı, yerel anahtar, kurulum kodu, YouTube, kanallar),
  config\ (şifreleme anahtarı), .env, chrome-profile\ (Google/Flow girişi), logs\, output\, prisma\*.db
  ve projects\ (yalnız -Tam -ProjelerDahil ile girer).

.PARAMETER Hedef
  Zip dosyasının yolu ya da klasörü. Varsayılan: Belgeler\TufanbeyliPaket\Tufanbeyli-Video-Studyosu-<yyyyMMdd>.zip

.PARAMETER Tam
  node_modules, .next ve ses araçlarını (.venv + modeller) da ekler (~20 GB).

.PARAMETER ProjelerDahil
  Yalnız -Tam ile: projects\ klasörünü ve prisma\dev.db'yi de ekler.

.PARAMETER Deneme
  Zip yazmaz; neyin gireceğini, dosya sayısını ve boyutu gösterir.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\paket-hazirla.ps1
  powershell -ExecutionPolicy Bypass -File scripts\paket-hazirla.ps1 -Hedef E:\Yedek -Tam
#>
[CmdletBinding()]
param(
  [string]$Hedef,
  [switch]$Tam,
  [switch]$ProjelerDahil,
  [switch]$Deneme
)

$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$App = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$Tarih = Get-Date -Format 'yyyyMMdd'

# Ses araçlarının sabitlenmiş sürümleri (KUR.cmd aynı sürümleri kurar)
$ChatterboxRepo = 'https://github.com/actepukc/chatterbox-tts-ui'
$ChatterboxCommit = '22460fd99ceb78c309f879b93878240241a0dc9b'
$SeedVcRepo = 'https://github.com/Plachtaa/seed-vc'
$SeedVcCommit = '51383efd921027683c89e5348211d93ff12ac2a8'

if ($ProjelerDahil -and -not $Tam) { throw '-ProjelerDahil yalnız -Tam ile kullanılır (projeler başkalarına giden pakete girmez).' }

function Say([string]$Text, [string]$Color = 'Gray') { Write-Host $Text -ForegroundColor $Color }
function Format-Size([double]$Bytes) {
  if ($Bytes -ge 1GB) { return '{0:N2} GB' -f ($Bytes / 1GB) }
  if ($Bytes -ge 1MB) { return '{0:N1} MB' -f ($Bytes / 1MB) }
  return '{0:N0} KB' -f ($Bytes / 1KB)
}

# ---------------- Hedef dosya ----------------
$adKok = if ($Tam) { "Tufanbeyli-Video-Studyosu-TAM-$Tarih.zip" } else { "Tufanbeyli-Video-Studyosu-$Tarih.zip" }
if (-not $Hedef) { $Hedef = Join-Path (Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'TufanbeyliPaket') $adKok }
elseif (-not $Hedef.ToLower().EndsWith('.zip')) { $Hedef = Join-Path $Hedef $adKok }
$Hedef = [System.IO.Path]::GetFullPath($Hedef)
if ($Hedef.StartsWith($App + '\', [System.StringComparison]::OrdinalIgnoreCase)) {
  throw "Zip program klasörünün içine yazılamaz: $Hedef"
}

# ---------------- Kurallar ----------------
# Hiçbir zaman pakete girmeyen dosya adları (her klasörde)
$GizliAdlar = @('.env', 'kullanicilar.json', 'oturum-anahtari', 'yerel-anahtar', 'ilk-kurulum-kodu.txt', '.local-encryption-key', 'flow-oturum.json', 'youtube.json',
  'id_rsa', 'id_ed25519')
$GizliUzantilar = @('.pem', '.pfx', '.p12', '.tsbuildinfo', '.db', '.db-journal', '.db-wal', '.db-shm', '.sqlite', '.sqlite3')
# Her yerde atlanan klasör adları (Tam'da ses araçlarının .venv'i ayrıca eklenir)
$HepAtlananKlasorler = @('chrome-profile', '__pycache__', '.pytest_cache', '.turbo')
# Zaten sıkıştırılmış dosyalar sıkıştırılmadan saklanır (hız)
$SikistirmaYok = @('.mp3', '.mp4', '.m4a', '.aac', '.ogg', '.flac', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.zip', '.7z', '.gz',
  '.whl', '.pth', '.pt', '.safetensors', '.bin', '.woff', '.woff2', '.exe', '.dll', '.pyd', '.node')

$Items = New-Object System.Collections.Generic.List[object]
$EntrySet = New-Object 'System.Collections.Generic.HashSet[string]' ([System.StringComparer]::OrdinalIgnoreCase)
$Atlanan = New-Object System.Collections.Generic.List[string]
$Uyarilar = New-Object System.Collections.Generic.List[string]
$script:VeritabaniIzinli = $false

function Test-Gizli([string]$Name, [bool]$YalnizAd = $false) {
  $lower = $Name.ToLowerInvariant()
  if ($GizliAdlar -contains $lower) { return $true }
  if ($YalnizAd) { return $false }
  foreach ($ext in $GizliUzantilar) { if ($lower.EndsWith($ext)) { return $true } }
  return $false
}

function Add-FileItem([string]$Src, [string]$Entry, [switch]$GizliKontrolYok, [switch]$YalnizAd) {
  $Entry = $Entry.Replace('\', '/').TrimStart('/')
  $name = [System.IO.Path]::GetFileName($Src)
  if (-not $GizliKontrolYok -and (Test-Gizli $name ([bool]$YalnizAd))) { $Atlanan.Add($Entry); return }
  if (-not $EntrySet.Add($Entry)) { return }
  $fi = New-Object System.IO.FileInfo $Src
  $Items.Add([pscustomobject]@{ Src = $Src; Entry = $Entry; Size = $fi.Length; Text = $null; Time = $fi.LastWriteTime })
}

function Add-TextItem([string]$Entry, [string]$Text) {
  $Entry = $Entry.Replace('\', '/').TrimStart('/')
  if (-not $EntrySet.Add($Entry)) { return }
  $bytes = (New-Object System.Text.UTF8Encoding $false).GetBytes($Text)
  $Items.Add([pscustomobject]@{ Src = $null; Entry = $Entry; Size = $bytes.Length; Text = $bytes; Time = Get-Date })
}

<#
  Bir klasörü özyinelemeli ekler. $Atla: bu klasörde (her derinlikte) atlanacak klasör adları.
  Bağlantı (junction/symlink) klasörlere girilmez.
#>
function Add-Tree([string]$SrcDir, [string]$EntryPrefix, [string[]]$Atla = @(), [scriptblock]$Filtre = $null, [switch]$YalnizAd) {
  if (-not (Test-Path -LiteralPath $SrcDir -PathType Container)) { return $false }
  $atlaSet = New-Object 'System.Collections.Generic.HashSet[string]' ([System.StringComparer]::OrdinalIgnoreCase)
  foreach ($a in ($Atla + $HepAtlananKlasorler)) { [void]$atlaSet.Add($a) }
  $root = (New-Object System.IO.DirectoryInfo $SrcDir).FullName.TrimEnd('\')
  $stack = New-Object System.Collections.Generic.Stack[System.IO.DirectoryInfo]
  $stack.Push((New-Object System.IO.DirectoryInfo $root))
  while ($stack.Count -gt 0) {
    $dir = $stack.Pop()
    try {
      foreach ($sub in $dir.EnumerateDirectories()) {
        if ($atlaSet.Contains($sub.Name)) { continue }
        if (($sub.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
          $Uyarilar.Add("Bağlantı klasörü atlandı: $($sub.FullName)"); continue
        }
        $stack.Push($sub)
      }
      foreach ($f in $dir.EnumerateFiles()) {
        $rel = $f.FullName.Substring($root.Length).TrimStart('\')
        if ($Filtre -and -not (& $Filtre $rel)) { continue }
        Add-FileItem $f.FullName ("$EntryPrefix/$rel") -YalnizAd:$YalnizAd
      }
    } catch {
      $Uyarilar.Add("Okunamadı: $($dir.FullName) ($($_.Exception.Message))")
    }
  }
  return $true
}

function Resolve-ToolDir([string]$Name) {
  foreach ($cand in @((Join-Path $App "araclar\$Name"), (Join-Path $env:USERPROFILE $Name))) {
    if (Test-Path -LiteralPath $cand -PathType Container) { return $cand }
  }
  return $null
}

Say ''
Say '  Tufanbeyli Video Stüdyosu - paket hazırlama' 'Cyan'
Say ("  Mod: " + $(if ($Tam) { 'TAM (sahibin yedeği)' } else { 'HAFİF (başkalarına dağıtım)' })) 'Cyan'
Say "  Kaynak: $App"
Say "  Hedef : $Hedef"
Say ''

if ($Tam) {
  Say '  [UYARI] Tam paket yaklaşık 20 GB tutar ve yalnız Windows + NVIDIA ekran kartlı (CUDA) bilgisayarda çalışır.' 'Yellow'
  Say '          .venv klasörleri uv''nin Python yoluna bağlıdır; başka kullanıcı adında bozulabilir (KUR.cmd onarır).' 'Yellow'
  Say '          Sırlar, chrome-profile ve projeler yine dahil DEĞİL (projeler için -ProjelerDahil).' 'Yellow'
  Say ''
}

# ---------------- 1. Program kaynağı ----------------
$appAtla = @('node_modules', '.next', '.git', '.venv')
foreach ($d in @('src', 'scripts', 'public', 'brand', 'music', 'tests', 'docs')) {
  [void](Add-Tree (Join-Path $App $d) $d $appAtla)
}
if (-not (Test-Path -LiteralPath (Join-Path $App 'music\KAYNAKLAR.txt'))) {
  $Uyarilar.Add('music\KAYNAKLAR.txt yok: CC BY müzik atıfları pakete girmedi!')
}
# Başlatıcı kaynağı varsa (derleme çıktıları hariç)
foreach ($d in @('launcher', 'baslatici')) { [void](Add-Tree (Join-Path $App $d) $d (@('bin', 'obj') + $appAtla)) }

# prisma: yalnız şema + göçler (veritabanı yok)
Add-FileItem (Join-Path $App 'prisma\schema.prisma') 'prisma/schema.prisma'
[void](Add-Tree (Join-Path $App 'prisma\migrations') 'prisma/migrations')

# Kök dosyalar: izin listesi
$kokDesen = @('*.cmd', '*.bat', '*.txt', '*.md', 'package.json', 'package-lock.json', '*.config.ts', '*.config.mjs', '*.config.js',
  'tsconfig.json', 'next-env.d.ts', '.env.example', '.gitignore', '.npmrc', '.nvmrc', 'components.json', '*.exe', '*.ico')
foreach ($f in Get-ChildItem -LiteralPath $App -File -Force) {
  $eslesti = $false
  foreach ($p in $kokDesen) { if ($f.Name -like $p) { $eslesti = $true; break } }
  if (-not $eslesti) { continue }
  # CLAUDE.md sahibin kişisel ajan notlarıdır; hafif pakete genel bir sürümü girer (aşağıda)
  if ($f.Name -ieq 'CLAUDE.md' -and -not $Tam) { continue }
  Add-FileItem $f.FullName $f.Name
}
foreach ($exe in @('Tufanbeyli Video Stüdyosu.exe', 'TufanbeyliStudyo.exe')) {
  if (Test-Path -LiteralPath (Join-Path $App $exe)) { Say "  Başlatıcı bulundu: $exe" 'Green' }
}
if (-not (Get-ChildItem -LiteralPath $App -Filter '*.exe' -File -ErrorAction SilentlyContinue)) {
  $Uyarilar.Add('Başlatıcı exe bulunamadı (Tufanbeyli Video Stüdyosu.exe / TufanbeyliStudyo.exe); paket BASLAT.cmd ile çalışır.')
}
if (-not (Test-Path -LiteralPath (Join-Path $App 'KUR.cmd'))) { $Uyarilar.Add('KUR.cmd yok!') }

if (-not $Tam) {
  Add-TextItem 'CLAUDE.md' @"
# Tufanbeyli Video Stüdyosu - yapay zekâ ajanı notları

Bu klasörde çalışan bir kodlama ajanıysan (Claude Code vb.) önce şunları oku:

- docs/GELISTIRICI.md : mimari, klasörler, modüller, derleme kuralları, güvenlik, ses sunucusu API'leri
- docs/YOL-HARITASI.md : kurulumdan yayına kullanıcı akışı
- KURULUM-OKU.txt     : kısa kurulum

Kesin kurallar:
- Panel çalışırken (port 3333) ``next dev`` ya da ``next build`` çalıştırma. Önce paneli kapat, ``npx next build`` al, BASLAT.cmd ile aç.
- Kontrol: ``npx tsc --noEmit -p .`` ve ``npx vitest run``.
- data\, config\, .env, chrome-profile\ kişiseldir: içeriğini okuma/kopyalama/paylaşma.
- Ajan API çağrılarında başlık: ``x-panel-key: <data\yerel-anahtar içeriği>`` (yalnız bu bilgisayarda).
- Arayüz ve belgeler Türkçe. Bazı dosyalar CRLF.
"@
}

# ---------------- 2. Ses sunucusu ek dosyaları ----------------
$cbDir = Resolve-ToolDir 'chatterbox-tts-ui'
$svDir = Resolve-ToolDir 'seed-vc'
$eklerYedek = Join-Path $App 'araclar-ekleri'   # program klasöründe hazır ek dosyalar varsa yedek kaynak

function Add-Ekler([string]$ToolDir, [string]$Grup, [string[]]$Dosyalar, [string[]]$Yamalar = @()) {
  foreach ($n in $Dosyalar) {
    $src = $null
    if ($ToolDir -and (Test-Path -LiteralPath (Join-Path $ToolDir $n))) { $src = Join-Path $ToolDir $n }
    elseif (Test-Path -LiteralPath (Join-Path $eklerYedek "$Grup\$n")) { $src = Join-Path $eklerYedek "$Grup\$n" }
    if ($src) { Add-FileItem $src "araclar-ekleri/$Grup/$n" }
    else { $Uyarilar.Add("Ek dosya bulunamadı, atlandı: $Grup\$n") }
  }
  foreach ($n in $Yamalar) {
    $src = $null
    if ($ToolDir -and (Test-Path -LiteralPath (Join-Path $ToolDir $n))) { $src = Join-Path $ToolDir $n }
    elseif (Test-Path -LiteralPath (Join-Path $eklerYedek "$Grup\yamalar\$n")) { $src = Join-Path $eklerYedek "$Grup\yamalar\$n" }
    if ($src) { Add-FileItem $src "araclar-ekleri/$Grup/yamalar/$n" }
    else { $Uyarilar.Add("Yama dosyası bulunamadı, atlandı: $Grup\yamalar\$n") }
  }
}

# Chatterbox: kendi sunucumuz + başlatıcı; yamalar = sabit sürüme göre değiştirdiğimiz iki dosya
# (model_backends.py: RTX 40 / sm_89 kartlarda CUDA kabulü; requirements.lock.txt: Perth bağımlılığı master'dan)
Add-Ekler $cbDir 'chatterbox' @('tufanbeyli_tts_server.py', 'chatterbox-sunucu.bat') @('model_backends.py', 'requirements.lock.txt')
Add-Ekler $svDir 'seed-vc' @('tufanbeyli_seedvc_server.py', 'seedvc-sunucu.bat', 'tufanbeyli_seedvc_indir.py',
  'requirements-windows.txt', 'cuda-constraints.txt')
Add-TextItem 'araclar-ekleri/SURUMLER.txt' @"
Tufanbeyli Video Stüdyosu - ses araçları (KUR.cmd bunları kurar)

Chatterbox TTS arayüzü (sunucu portu 3901)
  depo   : $ChatterboxRepo
  commit : $ChatterboxCommit
  ekler  : chatterbox\tufanbeyli_tts_server.py, chatterbox\chatterbox-sunucu.bat
  yamalar: chatterbox\yamalar\* (yalnız değiştirilmemiş dosyaların üstüne yazılır)
  Python 3.11 (.venv, kendi setup_env.bat'ı ile, uv kullanır)

Seed-VC (aksan düzeltme / ses rengi dönüştürme, port 3902)
  depo   : $SeedVcRepo
  commit : $SeedVcCommit
  ekler  : seed-vc\* (sunucu, başlatıcı, model indirme, Windows gereksinimleri, CUDA kısıtları)
  Python 3.10 (.venv: uv venv --python 3.10), torch 2.4.0 + cu124
  Modeller (Hugging Face): Plachta/Seed-VC v2/cfm_small.pth + v2/ar_base.pth, Plachta/ASTRAL-quantization,
  funasr/campplus, nvidia/bigvgan_v2_22khz_80band_256x, openai/whisper-small

Klasör sırası (panel ve BASLAT.cmd): <program>\araclar\<araç>, yoksa %USERPROFILE%\<araç>
"@

# ---------------- 3. Tam paket ekleri ----------------
if ($Tam) {
  Say '  node_modules ve .next taranıyor (biraz sürer)...'
  [void](Add-Tree (Join-Path $App 'node_modules') 'node_modules' @('.cache') -YalnizAd)
  [void](Add-Tree (Join-Path $App '.next') '.next' @('cache') -YalnizAd)
  $toolAtla = @('logs', 'chatterbox_outputs', '__pycache__')
  if ($cbDir) { Say "  Chatterbox: $cbDir"; [void](Add-Tree $cbDir 'araclar/chatterbox-tts-ui' $toolAtla -YalnizAd) }
  else { $Uyarilar.Add('Chatterbox klasörü bulunamadı; tam pakete girmedi.') }
  if ($svDir) { Say "  Seed-VC   : $svDir"; [void](Add-Tree $svDir 'araclar/seed-vc' $toolAtla -YalnizAd) }
  else { $Uyarilar.Add('Seed-VC klasörü bulunamadı; tam pakete girmedi.') }
  # Chatterbox modeli kullanıcının Hugging Face önbelleğinde durur
  $hfHub = if ($env:HF_HOME) { Join-Path $env:HF_HOME 'hub' } else { Join-Path $env:USERPROFILE '.cache\huggingface\hub' }
  $cbModel = Join-Path $hfHub 'models--ResembleAI--chatterbox'
  if (Test-Path -LiteralPath $cbModel) { [void](Add-Tree $cbModel 'araclar/_hf-cache/hub/models--ResembleAI--chatterbox' @('.locks') -YalnizAd) }
  else { $Uyarilar.Add("Chatterbox modeli önbellekte yok ($cbModel); ilk açılışta indirilir.") }
  if ($ProjelerDahil) {
    Say '  [UYARI] Projeler ve prisma\dev.db ekleniyor. Veritabanında ayarlar ve mutlak klasör yolları var;' 'Yellow'
    Say '          şifreli saklanan anahtarlar config\ olmadan çözülemez.' 'Yellow'
    [void](Add-Tree (Join-Path $App 'projects') 'projects' @('node_modules'))
    $db = Join-Path $App 'prisma\dev.db'
    if (Test-Path -LiteralPath $db) { Add-FileItem $db 'prisma/dev.db' -GizliKontrolYok }
  }
}

# ---------------- 4. Özet + gizli bilgi taraması ----------------
$toplam = ($Items | Measure-Object Size -Sum).Sum
Say ''
Say ("  Dosya sayısı: {0:N0}   Sıkıştırılmamış boyut: {1}" -f $Items.Count, (Format-Size $toplam))
if ($Atlanan.Count -gt 0) {
  Say "  Gizli/kişisel olduğu için atlanan dosyalar ($($Atlanan.Count)):" 'DarkYellow'
  $Atlanan | Select-Object -First 15 | ForEach-Object { Say "    - $_" 'DarkYellow' }
}

# Metin dosyalarında anahtar benzeri dizgi ara (yalnız program dosyaları)
$anahtarDesen = 'sk-(proj-)?[A-Za-z0-9_\-]{32,}|AIza[0-9A-Za-z_\-]{35}|ya29\.[0-9A-Za-z_\-]{30,}|GOCSPX-[A-Za-z0-9_\-]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----'
$metinUz = @('.ts', '.tsx', '.js', '.cjs', '.mjs', '.json', '.md', '.txt', '.cmd', '.bat', '.ps1', '.py', '.example', '.yaml', '.yml', '.prisma', '.sql')
foreach ($it in $Items) {
  if (-not $it.Src -or $it.Size -gt 2MB) { continue }
  if ($it.Entry -match '^(node_modules|\.next|araclar)/') { continue }
  if ($metinUz -notcontains ([System.IO.Path]::GetExtension($it.Src).ToLowerInvariant())) { continue }
  $txt = [System.IO.File]::ReadAllText($it.Src)
  if ($txt -match $anahtarDesen) { $Uyarilar.Add("Anahtara benzeyen dizgi: $($it.Entry) -> '$($Matches[0].Substring(0, [Math]::Min(12, $Matches[0].Length)))...' (kontrol edin)") }
}

foreach ($u in $Uyarilar) { Say "  [UYARI] $u" 'Yellow' }

if ($Deneme) {
  Say ''
  Say '  Deneme modu: zip yazılmadı. Üst klasörlere göre boyutlar:' 'Cyan'
  $Items | Group-Object { ($_.Entry -split '/')[0] } | Sort-Object { -($_.Group | Measure-Object Size -Sum).Sum } | ForEach-Object {
    Say ("    {0,-28} {1,8:N0} dosya  {2,10}" -f $_.Name, $_.Count, (Format-Size (($_.Group | Measure-Object Size -Sum).Sum)))
  }
  exit 0
}

# ---------------- 5. Zip yaz ----------------
$hedefKlasor = Split-Path -Parent $Hedef
if (-not (Test-Path -LiteralPath $hedefKlasor)) { New-Item -ItemType Directory -Path $hedefKlasor -Force | Out-Null }
$surucu = New-Object System.IO.DriveInfo ([System.IO.Path]::GetPathRoot($Hedef))
if ($surucu.AvailableFreeSpace -lt ($toplam * 1.05 + 200MB)) {
  throw ("Hedef sürücüde yer yok: gereken ~{0}, boş {1}" -f (Format-Size ($toplam * 1.05)), (Format-Size $surucu.AvailableFreeSpace))
}

$gecici = "$Hedef.part"
if (Test-Path -LiteralPath $gecici) { Remove-Item -LiteralPath $gecici -Force }
$seviye = if ($Tam) { [System.IO.Compression.CompressionLevel]::Fastest } else { [System.IO.Compression.CompressionLevel]::Optimal }
$hatalar = 0
$fs = [System.IO.File]::Open($gecici, [System.IO.FileMode]::CreateNew)
$zip = New-Object System.IO.Compression.ZipArchive($fs, [System.IO.Compression.ZipArchiveMode]::Create, $false, [System.Text.Encoding]::UTF8)
try {
  $i = 0
  foreach ($it in $Items) {
    $i++
    if ($i % 200 -eq 0) { Write-Progress -Activity 'Zip yazılıyor' -Status $it.Entry -PercentComplete ([int](100 * $i / $Items.Count)) }
    $ext = [System.IO.Path]::GetExtension($it.Entry).ToLowerInvariant()
    $lvl = if ($SikistirmaYok -contains $ext) { [System.IO.Compression.CompressionLevel]::NoCompression } else { $seviye }
    try {
      $entry = $zip.CreateEntry($it.Entry, $lvl)
      $entry.LastWriteTime = [DateTimeOffset]$it.Time
      $out = $entry.Open()
      try {
        if ($it.Text) { $out.Write($it.Text, 0, $it.Text.Length) }
        else {
          $in = [System.IO.File]::Open($it.Src, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read,
            ([System.IO.FileShare]::ReadWrite -bor [System.IO.FileShare]::Delete))
          try { $in.CopyTo($out, 1MB) } finally { $in.Dispose() }
        }
      } finally { $out.Dispose() }
    } catch {
      $hatalar++
      if ($hatalar -le 20) { Say "  [HATA] $($it.Entry): $($_.Exception.Message)" 'Red' }
    }
  }
} finally {
  $zip.Dispose(); $fs.Dispose()
  Write-Progress -Activity 'Zip yazılıyor' -Completed
}

# ---------------- 6. Doğrulama: yasak yol var mı? ----------------
$yasak = @(
  '(^|/)\.env$', '(^|/)kullanicilar\.json$', '(^|/)oturum-anahtari$', '(^|/)yerel-anahtar$', '(^|/)ilk-kurulum-kodu\.txt$',
  '(^|/)\.local-encryption-key$', '^data/', '^config/', '(^|/)chrome-profile/', '^logs/', '^output/'
)
if (-not $Tam) { $yasak += @('^projects/', '\.db(-journal|-wal|-shm)?$', '^node_modules/', '^\.next/', '/\.venv/', '^araclar/') }
elseif (-not $ProjelerDahil) { $yasak += @('^projects/', '^prisma/[^/]*\.db') }
$ihlal = New-Object System.Collections.Generic.List[string]
$okuma = [System.IO.Compression.ZipFile]::OpenRead($gecici)
try {
  $girdiSayisi = $okuma.Entries.Count
  foreach ($e in $okuma.Entries) {
    foreach ($y in $yasak) { if ($e.FullName -match $y) { $ihlal.Add($e.FullName); break } }
  }
} finally { $okuma.Dispose() }
if ($ihlal.Count -gt 0) {
  Remove-Item -LiteralPath $gecici -Force
  $ihlal | Select-Object -First 20 | ForEach-Object { Say "  [YASAK] $_" 'Red' }
  throw "Pakette yasak dosya bulundu ($($ihlal.Count)); zip silindi."
}

if (Test-Path -LiteralPath $Hedef) { Remove-Item -LiteralPath $Hedef -Force }
Move-Item -LiteralPath $gecici -Destination $Hedef
$boyut = (Get-Item -LiteralPath $Hedef).Length
Say ''
Say "  Paket hazır: $Hedef" 'Green'
Say ("  Boyut: {0}  ({1:N0} dosya, sıkıştırılmamış {2})" -f (Format-Size $boyut), $girdiSayisi, (Format-Size $toplam)) 'Green'
Say '  Doğrulama: data\, config\, .env, chrome-profile\, logs\ ve gizli anahtar dosyaları pakette yok.' 'Green'
if ($hatalar -gt 0) { Say "  [UYARI] $hatalar dosya okunamadı (yukarıya bakın)." 'Yellow' }
if (-not $Tam) { Say '  Karşı taraf: zipi çıkarıp KUR.cmd''ye çift tıklar (ayrıntı: KURULUM-OKU.txt).' }
exit 0
