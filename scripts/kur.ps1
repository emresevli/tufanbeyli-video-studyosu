<#
.SYNOPSIS
  Tufanbeyli Video Stüdyosu - tek tık kurulum (KUR.cmd bunu çağırır).

.DESCRIPTION
  Yeni bir Windows bilgisayarda programı ve ses araçlarını kurar. Her adım önce kontrol eder, var olanı atlar;
  yarıda kesilirse yeniden çalıştırmak kaldığı yerden sürdürür. Hiçbir şeyi silmez.

  Adımlar: Node.js 22+, Git, FFmpeg, Google Chrome, uv (winget ile) -> npm install -> .env -> veritabanı (prisma)
  -> next build -> Chatterbox TTS (araclar\chatterbox-tts-ui, port 3901) -> Seed-VC aksan düzeltme
  (araclar\seed-vc, port 3902, NVIDIA gerekir) + v2 modelleri -> masaüstü kısayolu.

.PARAMETER EksikleriTamamla
  Var olan kurulum için: yalnız eksik olanı kurar (ör. Seed-VC v2 modelleri). Var olan node_modules, .next,
  .venv'lere dokunmaz, derlemez, göç çalıştırmaz (BASLAT.cmd her açılışta göçleri zaten uygular).

.PARAMETER SadeceKontrol
  Hiçbir şey kurmaz/indirmez; yalnız neyin hazır, neyin eksik olduğunu yazar.

.PARAMETER SesAraclariniAtla
  Chatterbox ve Seed-VC adımlarını atlar (yalnız panel).

.PARAMETER YenidenDerle
  .next derlemesi olsa bile next build çalıştırır (panel kapalıyken).
#>
[CmdletBinding()]
param(
  [switch]$EksikleriTamamla,
  [switch]$SadeceKontrol,
  [switch]$SesAraclariniAtla,
  [switch]$YenidenDerle
)

$ErrorActionPreference = 'Continue'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}
$ProgressPreference = 'SilentlyContinue'

$App = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Set-Location -LiteralPath $App

$ChatterboxRepo = 'https://github.com/actepukc/chatterbox-tts-ui'
$ChatterboxCommit = '22460fd99ceb78c309f879b93878240241a0dc9b'
$SeedVcRepo = 'https://github.com/Plachtaa/seed-vc'
$SeedVcCommit = '51383efd921027683c89e5348211d93ff12ac2a8'
$TorchIndex = 'https://download.pytorch.org/whl/cu124'
$PanelPort = 3333

$Kontrol = [bool]$SadeceKontrol
$Eksik = [bool]$EksikleriTamamla
$Ekler = Join-Path $App 'araclar-ekleri'
$Sonuclar = New-Object System.Collections.Generic.List[object]

# ---------------- Yardımcılar ----------------
function Say([string]$Text, [string]$Color = 'Gray') { Write-Host $Text -ForegroundColor $Color }
function Head([string]$Title) { Write-Host ''; Write-Host "== $Title" -ForegroundColor Cyan }
function Result([string]$Adim, [string]$Durum, [string]$Ayrinti = '') {
  $renk = switch ($Durum) { 'TAMAM' { 'Green' } 'KURULDU' { 'Green' } 'EKSIK' { 'Yellow' } 'UYARI' { 'Yellow' } 'ATLANDI' { 'DarkGray' } default { 'Red' } }
  Say ("   [{0}] {1}" -f $Durum, $(if ($Ayrinti) { $Ayrinti } else { $Adim })) $renk
  $Sonuclar.Add([pscustomobject]@{ Adim = $Adim; Durum = $Durum; Ayrinti = $Ayrinti })
}
function Refresh-Path {
  $m = [Environment]::GetEnvironmentVariable('Path', 'Machine')
  $u = [Environment]::GetEnvironmentVariable('Path', 'User')
  $extra = @((Join-Path $env:USERPROFILE '.local\bin'), (Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Links'),
    (Join-Path $env:ProgramFiles 'nodejs'), (Join-Path $env:ProgramFiles 'Git\cmd'))
  $env:Path = (@($m, $u) + $extra | Where-Object { $_ }) -join ';'
}
function Has-Cmd([string]$Name) { return [bool](Get-Command $Name -ErrorAction SilentlyContinue) }
function Port-Open([int]$Port) {
  try { return [bool](Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction Stop) } catch { return $false }
}
function Run([string]$Exe, [string[]]$ArgList, [string]$Cwd = $App) {
  Push-Location -LiteralPath $Cwd
  # Çıktı ekrana gider (Out-Host), dönüş değeri yalnız çıkış kodudur
  try { & $Exe @ArgList | Out-Host; return $LASTEXITCODE } finally { Pop-Location }
}
function Winget-Install([string]$Id, [string]$Title, [string]$Boyut) {
  if (-not (Has-Cmd 'winget')) {
    Say "   winget yok. $Title'yi elle kurun (Microsoft Store > 'Uygulama Yükleyicisi' winget'i getirir)." 'Red'
    return $false
  }
  Say "   İndiriliyor ve kuruluyor: $Title (winget paketi $Id, yaklaşık $Boyut, kaynak: winget deposu)" 'White'
  Say "   Komut: winget install --id $Id -e --source winget --silent" 'DarkGray'
  & winget install --id $Id -e --source winget --accept-source-agreements --accept-package-agreements --silent --disable-interactivity | Out-Host
  $code = $LASTEXITCODE
  Refresh-Path
  # -1978335189 = zaten kurulu / güncelleme yok
  return ($code -eq 0 -or $code -eq -1978335189)
}
function Node-Major {
  if (-not (Has-Cmd 'node')) { return 0 }
  $v = (& node -v 2>$null) -replace '^v', ''
  try { return [int]($v.Split('.')[0]) } catch { return 0 }
}
function Find-Chrome {
  foreach ($p in @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe", "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
      "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe")) { if ($p -and (Test-Path -LiteralPath $p)) { return $p } }
  return $null
}
function Resolve-Tool([string]$Name) {
  foreach ($c in @((Join-Path $App "araclar\$Name"), (Join-Path $env:USERPROFILE $Name))) {
    if (Test-Path -LiteralPath $c -PathType Container) { return $c }
  }
  return (Join-Path $App "araclar\$Name")
}
function Py-Ok([string]$Dir, [string]$Code) {
  $py = Join-Path $Dir '.venv\Scripts\python.exe'
  if (-not (Test-Path -LiteralPath $py)) { return $false }
  & $py -c $Code *> $null
  return ($LASTEXITCODE -eq 0)
}
function Glob-Any([string]$Pattern) { return [bool](Get-ChildItem -Path $Pattern -File -ErrorAction SilentlyContinue | Select-Object -First 1) }

<# Bozuk .venv silinmez; yanına adı değiştirilerek bırakılır. #>
function Park-BrokenVenv([string]$Dir) {
  $venv = Join-Path $Dir '.venv'
  $py = Join-Path $venv 'Scripts\python.exe'
  if (-not (Test-Path -LiteralPath $venv)) { return }
  $calisiyor = $false
  if (Test-Path -LiteralPath $py) { & $py -c 'import sys' *> $null; $calisiyor = ($LASTEXITCODE -eq 0) }
  if (-not $calisiyor) {
    $yeni = ".venv-bozuk-$(Get-Date -Format yyyyMMdd-HHmmss)"
    Say "   .venv çalışmıyor (Python yolu başka bilgisayara ait olabilir); '$yeni' adıyla kenara alındı." 'Yellow'
    Rename-Item -LiteralPath $venv -NewName $yeni
  }
}

<# Depoyu klonlar ve sabit commit'e geçer. Var olan klasöre dokunmaz. #>
function Ensure-Clone([string]$Dir, [string]$Repo, [string]$Commit, [string]$Anahtar) {
  if (Test-Path -LiteralPath (Join-Path $Dir $Anahtar)) { return 'var' }
  if ($Kontrol) { return 'eksik' }
  if (-not (Has-Cmd 'git')) { Say '   Git yok; klonlanamadı.' 'Red'; return 'hata' }
  if (Test-Path -LiteralPath (Join-Path $Dir '.git')) {
    Say "   Yarım kalmış klon sürdürülüyor: $Dir"
    Run 'git' @('-C', $Dir, 'fetch', '--quiet', 'origin') | Out-Null
  } elseif ((Test-Path -LiteralPath $Dir) -and (Get-ChildItem -LiteralPath $Dir -Force | Select-Object -First 1)) {
    Say "   $Dir boş değil ama git deposu da değil; dokunulmadı. Klasörü kenara alıp yeniden deneyin." 'Red'
    return 'hata'
  } else {
    New-Item -ItemType Directory -Path (Split-Path -Parent $Dir) -Force | Out-Null
    Say "   İndiriliyor: $Repo (git clone, birkaç MB)" 'White'
    if ((Run 'git' @('clone', '--quiet', $Repo, $Dir)) -ne 0) { return 'hata' }
  }
  if ((Run 'git' @('-C', $Dir, '-c', 'advice.detachedHead=false', 'checkout', '--quiet', '-f', $Commit)) -ne 0) { return 'hata' }
  return 'klonlandi'
}

<# Ek dosyaları (sunucu, .bat, ...) araç klasörüne kopyalar: eksikse; tam kurulumda paketteki daha yeniyse. #>
function Copy-Ekler([string]$Grup, [string]$Dir) {
  $kaynak = Join-Path $Ekler $Grup
  if (-not (Test-Path -LiteralPath $kaynak)) {
    # Var olan kurulumda araclar-ekleri olmayabilir; gerekli dosyalar araçta varsa sorun yok
    $gerekli = if ($Grup -eq 'chatterbox') { @('tufanbeyli_tts_server.py', 'chatterbox-sunucu.bat') } else { @('tufanbeyli_seedvc_server.py', 'seedvc-sunucu.bat', 'tufanbeyli_seedvc_indir.py') }
    $yok = @($gerekli | Where-Object { -not (Test-Path -LiteralPath (Join-Path $Dir $_)) })
    if ($yok.Count -eq 0) { Result "$Grup ek dosyaları" 'TAMAM' "$Grup ek dosyaları araç klasöründe (araclar-ekleri gerekmedi)" }
    else { Result "$Grup ek dosyaları" 'HATA' ("eksik: " + ($yok -join ', ') + " ve araclar-ekleri\$Grup yok (paketten kopyalayın)") }
    return
  }
  $eksikler = @()
  foreach ($f in Get-ChildItem -LiteralPath $kaynak -File) {
    $hedef = Join-Path $Dir $f.Name
    $gerek = -not (Test-Path -LiteralPath $hedef)
    if (-not $gerek -and -not $Eksik) { $gerek = $f.LastWriteTimeUtc -gt (Get-Item -LiteralPath $hedef).LastWriteTimeUtc }
    if (-not $gerek) { continue }
    if ($Kontrol) { $eksikler += $f.Name; continue }
    Copy-Item -LiteralPath $f.FullName -Destination $hedef -Force
    $eksikler += $f.Name
  }
  if ($eksikler.Count -eq 0) { Result "$Grup ek dosyaları" 'TAMAM' "$Grup ek dosyaları yerinde" }
  elseif ($Kontrol) { Result "$Grup ek dosyaları" 'EKSIK' ("kopyalanacak: " + ($eksikler -join ', ')) }
  else { Result "$Grup ek dosyaları" 'KURULDU' ("kopyalandı: " + ($eksikler -join ', ')) }

  # Yamalar: yalnız git'e göre değiştirilmemiş dosyaların üstüne
  $yamaDir = Join-Path $kaynak 'yamalar'
  if (-not (Test-Path -LiteralPath $yamaDir)) { return }
  foreach ($f in Get-ChildItem -LiteralPath $yamaDir -File) {
    $hedef = Join-Path $Dir $f.Name
    if ((Test-Path -LiteralPath $hedef) -and ((Get-FileHash -LiteralPath $hedef).Hash -eq (Get-FileHash -LiteralPath $f.FullName).Hash)) { continue }
    & git -C $Dir diff --quiet -- $f.Name 2>$null
    if ($LASTEXITCODE -ne 0) { Say "   Yama atlandı (dosya elle değiştirilmiş): $($f.Name)" 'DarkGray'; continue }
    if ($Kontrol) { Result "$Grup yama" 'EKSIK' "yama uygulanacak: $($f.Name)"; continue }
    Copy-Item -LiteralPath $f.FullName -Destination $hedef -Force
    Result "$Grup yama" 'KURULDU' "yama uygulandı: $($f.Name)"
  }
}

# ---------------- Başlangıç ----------------
$modAdi = if ($Kontrol) { 'yalnız kontrol (hiçbir şey kurulmaz)' } elseif ($Eksik) { 'eksikleri tamamla' } else { 'tam kurulum' }
Say ''
Say '  Tufanbeyli Video Stüdyosu - kurulum' 'Cyan'
Say "  Klasör: $App"
Say "  Mod   : $modAdi"
if (-not $Kontrol) {
  New-Item -ItemType Directory -Path (Join-Path $App 'logs') -Force | Out-Null
  try { Start-Transcript -Path (Join-Path $App ("logs\kurulum-{0}.log" -f (Get-Date -Format 'yyyyMMdd-HHmmss'))) | Out-Null } catch {}
}
Refresh-Path

Head '0 · Ön kontrol'
if (-not (Test-Path -LiteralPath (Join-Path $App 'package.json'))) {
  Result 'Klasör' 'HATA' 'package.json yok. Zipi önce "Tümünü ayıkla" ile çıkarın, KUR.cmd''yi çıkan klasörde çalıştırın.'
  exit 1
}
if ($App -like "$env:TEMP*") { Result 'Klasör' 'UYARI' 'Zipin içinden ya da geçici klasörden çalışıyor gibi. Önce kalıcı bir klasöre çıkarın.' }
if ($App.Length -gt 80) { Result 'Klasör' 'UYARI' "Klasör yolu uzun ($($App.Length) karakter); Python paketlerinde sorun çıkarsa kısa bir yol (ör. C:\Tufanbeyli) seçin." }
$surucu = New-Object System.IO.DriveInfo ([System.IO.Path]::GetPathRoot($App))
$bosGb = [math]::Round($surucu.AvailableFreeSpace / 1GB, 1)
if ($bosGb -lt 25) { Result 'Disk' 'UYARI' "Boş yer $bosGb GB. Tam kurulum (ses araçlarıyla) ~20 GB ister." } else { Result 'Disk' 'TAMAM' "Boş yer $bosGb GB" }
$PanelAcik = Port-Open $PanelPort
if ($PanelAcik) { Result 'Panel' 'UYARI' "Panel şu an açık (port $PanelPort): npm install / göç / derleme bu çalıştırmada yapılmaz." }
$HasNvidia = $false
if (Has-Cmd 'nvidia-smi') {
  $gpu = (& nvidia-smi --query-gpu=name,memory.total --format=csv,noheader 2>$null | Select-Object -First 1)
  if ($LASTEXITCODE -eq 0 -and $gpu) { $HasNvidia = $true; Result 'Ekran kartı' 'TAMAM' "NVIDIA: $gpu" }
}
if (-not $HasNvidia) { Result 'Ekran kartı' 'UYARI' 'NVIDIA ekran kartı bulunamadı: Chatterbox CPU ile çok yavaş çalışır, aksan düzeltme (Seed-VC) kurulmaz.' }

# ---------------- 1. Sistem programları ----------------
Head '1 · Sistem programları'
$nm = Node-Major
if ($nm -ge 22) { Result 'Node.js' 'TAMAM' "Node.js v$nm" }
elseif ($Kontrol) { Result 'Node.js' 'EKSIK' $(if ($nm) { "Node.js v$nm eski; 22+ kurulacak (OpenJS.NodeJS.LTS)" } else { 'Node.js 22+ kurulacak (OpenJS.NodeJS.LTS)' }) }
else {
  [void](Winget-Install 'OpenJS.NodeJS.LTS' 'Node.js LTS' '30 MB')
  $nm = Node-Major
  if ($nm -ge 22) { Result 'Node.js' 'KURULDU' "Node.js v$nm" } else { Result 'Node.js' 'HATA' 'Node.js 22+ kurulamadı: https://nodejs.org (LTS) adresinden elle kurun, sonra KUR.cmd''yi yeniden çalıştırın.' }
}

if (Has-Cmd 'git') { Result 'Git' 'TAMAM' 'Git kurulu' }
elseif ($Kontrol) { Result 'Git' 'EKSIK' 'Git kurulacak (Git.Git)' }
elseif ($SesAraclariniAtla) { Result 'Git' 'ATLANDI' 'Git yalnız ses araçları için gerekli' }
else {
  [void](Winget-Install 'Git.Git' 'Git' '65 MB')
  if (Has-Cmd 'git') { Result 'Git' 'KURULDU' 'Git kuruldu' } else { Result 'Git' 'HATA' 'Git kurulamadı: https://git-scm.com' }
}

if ((Has-Cmd 'ffmpeg') -and (Has-Cmd 'ffprobe')) { Result 'FFmpeg' 'TAMAM' 'FFmpeg + ffprobe kurulu' }
elseif ($Kontrol) { Result 'FFmpeg' 'EKSIK' 'FFmpeg kurulacak (Gyan.FFmpeg)' }
else {
  [void](Winget-Install 'Gyan.FFmpeg' 'FFmpeg' '100 MB')
  if (Has-Cmd 'ffmpeg') { Result 'FFmpeg' 'KURULDU' 'FFmpeg kuruldu (pencereyi kapatıp açınca PATH''e girer)' } else { Result 'FFmpeg' 'HATA' 'FFmpeg kurulamadı: PowerShell''de winget install Gyan.FFmpeg' }
}

if (Find-Chrome) { Result 'Chrome' 'TAMAM' 'Google Chrome kurulu (Flow otomasyonu sistem Chrome''unu kullanır)' }
elseif ($Kontrol) { Result 'Chrome' 'EKSIK' 'Google Chrome kurulacak (Google.Chrome)' }
else {
  [void](Winget-Install 'Google.Chrome' 'Google Chrome' '120 MB')
  if (Find-Chrome) { Result 'Chrome' 'KURULDU' 'Google Chrome kuruldu' } else { Result 'Chrome' 'HATA' 'Chrome kurulamadı: https://www.google.com/chrome/' }
}

if (Has-Cmd 'uv') { Result 'uv' 'TAMAM' 'uv kurulu (Python araç yöneticisi)' }
elseif ($Kontrol) { Result 'uv' 'EKSIK' 'uv kurulacak (astral-sh.uv)' }
elseif ($SesAraclariniAtla) { Result 'uv' 'ATLANDI' 'uv yalnız ses araçları için gerekli' }
else {
  if (-not (Winget-Install 'astral-sh.uv' 'uv' '20 MB') -or -not (Has-Cmd 'uv')) {
    Say '   winget olmadı; resmi kurucu deneniyor: https://astral.sh/uv/install.ps1 (uv, ~20 MB, %USERPROFILE%\.local\bin)' 'White'
    & powershell -NoProfile -ExecutionPolicy Bypass -Command 'irm https://astral.sh/uv/install.ps1 | iex'
    Refresh-Path
  }
  if (Has-Cmd 'uv') { Result 'uv' 'KURULDU' 'uv kuruldu' } else { Result 'uv' 'HATA' 'uv kurulamadı: https://docs.astral.sh/uv/' }
}

# ---------------- 2. Panel ----------------
Head '2 · Panel (Node paketleri, veritabanı, derleme)'
$nodeOk = (Node-Major) -ge 22
$nmVar = Test-Path -LiteralPath (Join-Path $App 'node_modules\next\package.json')
$nmEski = $false
if ($nmVar -and -not $Eksik) {
  # Eksik ya da uyumsuz paket varsa npm ls sıfırdan farklı döner
  Push-Location -LiteralPath $App
  & npm.cmd ls --depth=0 --silent *> $null
  $nmEski = ($LASTEXITCODE -ne 0)
  Pop-Location
}
if ($nmVar -and -not $nmEski) { Result 'npm install' 'TAMAM' 'Node paketleri kurulu' }
elseif ($Kontrol) { Result 'npm install' 'EKSIK' 'npm install çalışacak (~700 MB)' }
elseif (-not $nodeOk) { Result 'npm install' 'HATA' 'Önce Node.js 22+ gerekli' }
elseif ($PanelAcik) { Result 'npm install' 'UYARI' 'Panel açık; npm install yapılmadı. Paneli kapatıp yeniden çalıştırın.' }
else {
  Say '   Node paketleri indiriliyor: npm install (npmjs.com, ~700 MB, 2-5 dk)' 'White'
  if ((Run 'npm.cmd' @('install', '--no-audit', '--no-fund')) -eq 0) { Result 'npm install' 'KURULDU' 'Node paketleri kuruldu' }
  else { Result 'npm install' 'HATA' 'npm install başarısız (internet bağlantısını kontrol edip yeniden çalıştırın)' }
}

if (Test-Path -LiteralPath (Join-Path $App '.env')) { Result '.env' 'TAMAM' '.env var' }
elseif ($Kontrol) { Result '.env' 'EKSIK' '.env, .env.example''dan oluşturulacak' }
elseif ($nodeOk) {
  Run 'node' @('scripts\ensure-env.cjs') | Out-Null
  if (Test-Path -LiteralPath (Join-Path $App '.env')) { Result '.env' 'KURULDU' '.env oluşturuldu' } else { Result '.env' 'HATA' '.env oluşturulamadı' }
}

$prisma = Join-Path $App 'node_modules\.bin\prisma.cmd'
$dbVar = Test-Path -LiteralPath (Join-Path $App 'prisma\dev.db')
if ($Kontrol) { Result 'Veritabanı' $(if ($dbVar) { 'TAMAM' } else { 'EKSIK' }) $(if ($dbVar) { 'prisma\dev.db var (BASLAT her açılışta göçleri uygular)' } else { 'veritabanı oluşturulacak (prisma migrate deploy)' }) }
elseif ($Eksik -and $dbVar) { Result 'Veritabanı' 'TAMAM' 'prisma\dev.db var (BASLAT her açılışta göçleri uygular)' }
elseif ($PanelAcik) { Result 'Veritabanı' 'ATLANDI' 'Panel açık; göçleri BASLAT.cmd uygular' }
elseif (-not (Test-Path -LiteralPath $prisma)) { Result 'Veritabanı' 'HATA' 'prisma bulunamadı (npm install başarısız mı?)' }
else {
  if ((Run $prisma @('migrate', 'deploy')) -eq 0) { Result 'Veritabanı' $(if ($dbVar) { 'TAMAM' } else { 'KURULDU' }) 'Veritabanı güncel (prisma migrate deploy)' }
  else { Result 'Veritabanı' 'HATA' 'prisma migrate deploy başarısız' }
}

$buildId = Join-Path $App '.next\BUILD_ID'
$derlemeVar = Test-Path -LiteralPath $buildId
$derlemeEski = $false
if ($derlemeVar) {
  $bt = (Get-Item -LiteralPath $buildId).LastWriteTimeUtc
  $derlemeEski = [bool](Get-ChildItem -LiteralPath (Join-Path $App 'src') -Recurse -File -ErrorAction SilentlyContinue | Where-Object { $_.LastWriteTimeUtc -gt $bt } | Select-Object -First 1)
}
$derle = (-not $derlemeVar) -or $YenidenDerle -or ($derlemeEski -and -not $Eksik)
if (-not $derle) {
  if ($derlemeEski) { Result 'Derleme' 'UYARI' 'Derleme var ama src daha yeni; paneli kapatıp "KUR.cmd -YenidenDerle" çalıştırın' }
  else { Result 'Derleme' 'TAMAM' '.next derlemesi var' }
}
elseif ($Kontrol) { Result 'Derleme' 'EKSIK' 'next build çalışacak (1-3 dk)' }
elseif ($PanelAcik) { Result 'Derleme' 'UYARI' 'Panel açık; derleme yapılmadı (çalışan paneli bozar). Paneli kapatıp yeniden çalıştırın.' }
elseif (-not (Test-Path -LiteralPath (Join-Path $App 'node_modules\.bin\next.cmd'))) { Result 'Derleme' 'HATA' 'next bulunamadı (npm install başarısız mı?)' }
else {
  Say '   Panel derleniyor: next build (1-3 dk)' 'White'
  $env:NEXT_TELEMETRY_DISABLED = '1'
  if ((Run (Join-Path $App 'node_modules\.bin\next.cmd') @('build')) -eq 0) { Result 'Derleme' 'KURULDU' 'Panel derlendi' }
  else { Result 'Derleme' 'HATA' 'next build başarısız (yukarıdaki hataya bakın)' }
}

# ---------------- 3. Ses araçları ----------------
$hfHub = if ($env:HF_HOME) { Join-Path $env:HF_HOME 'hub' } else { Join-Path $env:USERPROFILE '.cache\huggingface\hub' }
if ($SesAraclariniAtla) {
  Head '3 · Ses araçları'
  Result 'Ses araçları' 'ATLANDI' 'Chatterbox ve Seed-VC atlandı (-SesAraclariniAtla)'
} else {
  # ---- Chatterbox ----
  Head '3 · Chatterbox TTS (seslendirme sunucusu, port 3901)'
  $cb = Resolve-Tool 'chatterbox-tts-ui'
  Say "   Klasör: $cb"
  $r = Ensure-Clone $cb $ChatterboxRepo $ChatterboxCommit 'main.py'
  switch ($r) {
    'var' { Result 'Chatterbox kaynak' 'TAMAM' 'chatterbox-tts-ui var' }
    'eksik' { Result 'Chatterbox kaynak' 'EKSIK' "klonlanacak: $ChatterboxRepo @ $($ChatterboxCommit.Substring(0,7))" }
    'klonlandi' { Result 'Chatterbox kaynak' 'KURULDU' "klonlandı ($($ChatterboxCommit.Substring(0,7)))" }
    default { Result 'Chatterbox kaynak' 'HATA' 'chatterbox-tts-ui indirilemedi' }
  }
  if (Test-Path -LiteralPath (Join-Path $cb 'main.py')) {
    Copy-Ekler 'chatterbox' $cb
    $sesler = Join-Path $cb 'sesler'
    if (-not (Test-Path -LiteralPath $sesler) -and -not $Kontrol) { New-Item -ItemType Directory -Path $sesler | Out-Null }
    $seslerSay = @(Get-ChildItem -LiteralPath $sesler -Filter '*.wav' -File -ErrorAction SilentlyContinue).Count
    if ($seslerSay -gt 0) { Result 'Referans sesler' 'TAMAM' "sesler\ klasöründe $seslerSay referans ses" }
    else { Result 'Referans sesler' 'UYARI' 'Henüz referans ses yok: panelde Stüdyo › Seslendirme › "Referans ses yükle" (10-15 sn temiz kayıt)' }

    if (Py-Ok $cb "import importlib.util as u, torch, torchaudio; import sys; sys.exit(0 if u.find_spec('chatterbox') else 1)") {
      Result 'Chatterbox .venv' 'TAMAM' 'Chatterbox Python ortamı hazır'
    } elseif ($Kontrol) { Result 'Chatterbox .venv' 'EKSIK' 'Python 3.11 ortamı + PyTorch + Chatterbox kurulacak (~5 GB)' }
    elseif (-not (Has-Cmd 'uv')) { Result 'Chatterbox .venv' 'HATA' 'uv yok' }
    else {
      Park-BrokenVenv $cb
      Say '   Python 3.11 hazırlanıyor (uv python install 3.11, ~30 MB)' 'White'
      & uv python install 3.11
      $py311 = (& uv python find 3.11 2>$null | Select-Object -First 1)
      if ($py311) { $env:Path = (Split-Path -Parent $py311) + ';' + $env:Path }   # setup_env.bat "where python" ister
      Say '   Chatterbox bağımlılıkları + PyTorch indiriliyor (setup_env.bat; pypi.org + download.pytorch.org, ~5 GB, 10-30 dk)' 'White'
      $code = Run 'cmd.exe' @('/c', 'setup_env.bat') $cb
      if ($code -eq 0 -and (Py-Ok $cb 'import torch, torchaudio')) { Result 'Chatterbox .venv' 'KURULDU' 'Chatterbox Python ortamı kuruldu' }
      else { Result 'Chatterbox .venv' 'HATA' "setup_env.bat başarısız; günlük: $cb\logs\installer_*.log" }
    }
    if (Glob-Any (Join-Path $hfHub 'models--ResembleAI--chatterbox\snapshots\*\*')) { Result 'Chatterbox modeli' 'TAMAM' 'Chatterbox modeli önbellekte' }
    else {
      $paketModel = Join-Path $App 'araclar\_hf-cache\hub\models--ResembleAI--chatterbox'
      if ((Test-Path -LiteralPath $paketModel) -and -not $Kontrol) {
        Say '   Tam paketteki Chatterbox modeli Hugging Face önbelleğine kopyalanıyor...'
        New-Item -ItemType Directory -Path $hfHub -Force | Out-Null
        & robocopy $paketModel (Join-Path $hfHub 'models--ResembleAI--chatterbox') /E /NFL /NDL /NJH /NJS /NP | Out-Null
        Result 'Chatterbox modeli' 'KURULDU' 'Model paketten kopyalandı'
      } else {
        Result 'Chatterbox modeli' 'UYARI' 'Model yok: sunucu ilk açılışta Hugging Face''ten indirir (ResembleAI/chatterbox, birkaç GB, bir kez)'
      }
    }
  }

  # ---- Seed-VC ----
  Head '4 · Seed-VC aksan düzeltme (port 3902, isteğe bağlı)'
  $sv = Resolve-Tool 'seed-vc'
  Say "   Klasör: $sv"
  if (-not $HasNvidia -and -not (Test-Path -LiteralPath (Join-Path $sv '.venv'))) {
    Result 'Seed-VC' 'ATLANDI' 'NVIDIA ekran kartı yok; aksan düzeltme kurulmadı (Chatterbox tek başına çalışır)'
  } else {
    $r = Ensure-Clone $sv $SeedVcRepo $SeedVcCommit 'inference_v2.py'
    switch ($r) {
      'var' { Result 'Seed-VC kaynak' 'TAMAM' 'seed-vc var' }
      'eksik' { Result 'Seed-VC kaynak' 'EKSIK' "klonlanacak: $SeedVcRepo @ $($SeedVcCommit.Substring(0,7))" }
      'klonlandi' { Result 'Seed-VC kaynak' 'KURULDU' "klonlandı ($($SeedVcCommit.Substring(0,7)))" }
      default { Result 'Seed-VC kaynak' 'HATA' 'seed-vc indirilemedi' }
    }
    if (Test-Path -LiteralPath (Join-Path $sv 'inference_v2.py')) {
      Copy-Ekler 'seed-vc' $sv
      if (Py-Ok $sv 'import torch, torchaudio, hydra, librosa, transformers, yaml') { Result 'Seed-VC .venv' 'TAMAM' 'Seed-VC Python ortamı hazır' }
      elseif ($Kontrol) { Result 'Seed-VC .venv' 'EKSIK' 'Python 3.10 ortamı + torch 2.4.0 cu124 + gereksinimler kurulacak (~4 GB)' }
      elseif (-not (Has-Cmd 'uv')) { Result 'Seed-VC .venv' 'HATA' 'uv yok' }
      elseif (-not (Test-Path -LiteralPath (Join-Path $sv 'requirements-windows.txt'))) { Result 'Seed-VC .venv' 'HATA' 'requirements-windows.txt yok (araclar-ekleri\seed-vc eksik)' }
      else {
        Park-BrokenVenv $sv
        $py = Join-Path $sv '.venv\Scripts\python.exe'
        Say '   Python 3.10 hazırlanıyor (uv python install 3.10, ~30 MB)' 'White'
        & uv python install 3.10
        if (-not (Test-Path -LiteralPath $py)) { Run 'uv' @('venv', '.venv', '--python', '3.10') $sv | Out-Null }
        Say "   PyTorch 2.4.0 + CUDA 12.4 indiriliyor ($TorchIndex, ~2.5 GB)" 'White'
        $c1 = Run 'uv' @('pip', 'install', '--python', $py, 'torch==2.4.0+cu124', 'torchvision==0.19.0+cu124', 'torchaudio==2.4.0+cu124', '--index-url', $TorchIndex) $sv
        Say '   Seed-VC gereksinimleri indiriliyor (requirements-windows.txt, pypi.org, ~1.5 GB)' 'White'
        $uvArgs = @('pip', 'install', '--python', $py, '-r', 'requirements-windows.txt', '--extra-index-url', $TorchIndex, '--index-strategy', 'unsafe-best-match')
        if (Test-Path -LiteralPath (Join-Path $sv 'cuda-constraints.txt')) { $uvArgs += @('-c', 'cuda-constraints.txt') }
        $c2 = Run 'uv' $uvArgs $sv
        if ($c1 -eq 0 -and $c2 -eq 0 -and (Py-Ok $sv 'import torch, hydra, librosa')) { Result 'Seed-VC .venv' 'KURULDU' 'Seed-VC Python ortamı kuruldu' }
        else { Result 'Seed-VC .venv' 'HATA' 'Seed-VC bağımlılıkları kurulamadı (yukarıya bakın; yeniden çalıştırmak kaldığı yerden sürdürür)' }
      }

      $ck = Join-Path $sv 'checkpoints'
      $modeller = [ordered]@{
        'Seed-VC v2 cfm_small.pth' = "$ck\models--Plachta--Seed-VC\snapshots\*\v2\cfm_small.pth"
        'Seed-VC v2 ar_base.pth'   = "$ck\models--Plachta--Seed-VC\snapshots\*\v2\ar_base.pth"
        'ASTRAL-quantization'      = "$ck\models--Plachta--ASTRAL-quantization\snapshots\*\*\*.pth"
        'campplus'                 = "$ck\models--funasr--campplus\snapshots\*\campplus_cn_common.bin"
        'BigVGAN'                  = "$ck\hf_cache\models--nvidia--bigvgan_v2_22khz_80band_256x\snapshots\*\bigvgan_generator.pt"
        'whisper-small'            = "$ck\hf_cache\models--openai--whisper-small\snapshots\*\model.safetensors"
      }
      $eksikModel = @($modeller.Keys | Where-Object { -not (Glob-Any $modeller[$_]) })
      if ($eksikModel.Count -eq 0) { Result 'Seed-VC modelleri' 'TAMAM' 'Seed-VC v2 modelleri hazır' }
      elseif ($Kontrol) { Result 'Seed-VC modelleri' 'EKSIK' ('indirilecek: ' + ($eksikModel -join ', ')) }
      elseif (-not (Py-Ok $sv 'import torch, hydra')) { Result 'Seed-VC modelleri' 'HATA' 'Önce Seed-VC .venv kurulmalı' }
      elseif (-not (Test-Path -LiteralPath (Join-Path $sv 'tufanbeyli_seedvc_indir.py'))) { Result 'Seed-VC modelleri' 'HATA' 'tufanbeyli_seedvc_indir.py yok' }
      else {
        Say '   Hugging Face''ten indiriliyor (eksik olanlar, toplam en fazla ~2.3 GB):' 'White'
        Say '     Plachta/Seed-VC v2/cfm_small.pth + v2/ar_base.pth (~680 MB), Plachta/ASTRAL-quantization (~150 MB),' 'White'
        Say '     funasr/campplus (~27 MB), nvidia/bigvgan_v2_22khz_80band_256x (~430 MB), openai/whisper-small (~920 MB)' 'White'
        $code = Run (Join-Path $sv '.venv\Scripts\python.exe') @('tufanbeyli_seedvc_indir.py') $sv
        $eksikModel = @($modeller.Keys | Where-Object { -not (Glob-Any $modeller[$_]) })
        if ($code -eq 0 -and $eksikModel.Count -eq 0) { Result 'Seed-VC modelleri' 'KURULDU' 'Seed-VC v2 modelleri indirildi' }
        else { Result 'Seed-VC modelleri' 'HATA' ('model indirme tamamlanmadı: ' + ($eksikModel -join ', ') + ' (yeniden çalıştırın)') }
      }
    }
  }
}

# ---------------- 5. Masaüstü kısayolu ----------------
Head '5 · Masaüstü kısayolu'
$kisayolBetik = Join-Path $App 'scripts\masaustu-kisayolu.ps1'
$masaustu = [Environment]::GetFolderPath('Desktop')
# Kısayol var ve bu klasörü gösteriyorsa tamam (klasör taşındıysa yeniden oluşturulur)
$kisayolVar = $false
try {
  $wsh = New-Object -ComObject WScript.Shell
  foreach ($l in Get-ChildItem -LiteralPath $masaustu -Filter '*Tufanbeyli*.lnk' -File -ErrorAction SilentlyContinue) {
    $hedefYol = $wsh.CreateShortcut($l.FullName).TargetPath
    if ($hedefYol -and $hedefYol.StartsWith($App + '\', [System.StringComparison]::OrdinalIgnoreCase)) { $kisayolVar = $true }
  }
} catch {}
if ($kisayolVar) { Result 'Kısayol' 'TAMAM' 'Masaüstünde bu klasörü açan Tufanbeyli kısayolu var' }
elseif (-not (Test-Path -LiteralPath $kisayolBetik)) { Result 'Kısayol' 'ATLANDI' 'scripts\masaustu-kisayolu.ps1 yok; programı BASLAT.cmd ile açın' }
elseif ($Kontrol) { Result 'Kısayol' 'EKSIK' 'masaüstü kısayolu oluşturulacak' }
else {
  & powershell -NoProfile -ExecutionPolicy Bypass -File $kisayolBetik
  if ($LASTEXITCODE -eq 0) { Result 'Kısayol' 'KURULDU' 'Masaüstü kısayolu oluşturuldu' } else { Result 'Kısayol' 'HATA' 'Kısayol oluşturulamadı' }
}

# ---------------- Özet ----------------
Head 'Özet'
$hata = @($Sonuclar | Where-Object Durum -eq 'HATA')
$eksikler = @($Sonuclar | Where-Object Durum -eq 'EKSIK')
$kurulan = @($Sonuclar | Where-Object Durum -eq 'KURULDU')
Say ("   Hazır: {0}   Kuruldu: {1}   Eksik: {2}   Uyarı: {3}   Hata: {4}" -f @($Sonuclar | Where-Object Durum -eq 'TAMAM').Count,
  $kurulan.Count, $eksikler.Count, @($Sonuclar | Where-Object Durum -eq 'UYARI').Count, $hata.Count)
if ($hata.Count) { Say ''; Say '   Hatalı adımlar (sorunu giderip KUR.cmd''yi yeniden çalıştırın; biten adımlar atlanır):' 'Red'; $hata | ForEach-Object { Say "    - $($_.Adim): $($_.Ayrinti)" 'Red' } }
if ($Kontrol -and $eksikler.Count) { Say ''; Say '   Eksikleri kurmak için: KUR.cmd (yeni kurulum) ya da KUR.cmd -EksikleriTamamla (var olan kurulum)' 'Yellow' }
Say ''
Say '   Sonraki adımlar:' 'Cyan'
Say '    1. BASLAT.cmd''ye (ya da masaüstü kısayoluna) çift tıklayın. Ses sunucuları kendiliğinden açılır.'
Say '    2. İlk açılışta tarayıcıda yönetici hesabı oluşturun: kurulum kodu BASLAT penceresinde yazar.'
Say '    3. Panelde Kurulum sihirbazı (/setup): Flow''a bir kez Google ile giriş yapın, kalibrasyon, kanal kurulumu.'
Say '    4. Yol haritası: docs\YOL-HARITASI.md ya da paneldeki Kullanım Rehberi.'
Say '   Not: Chatterbox arayüzü (run.bat) ile ses sunucusu aynı anda açılmaz (bellek yetmez).' 'DarkGray'
if (-not $Kontrol) { try { Stop-Transcript | Out-Null } catch {} }
if ($hata.Count) { exit 1 }
exit 0
