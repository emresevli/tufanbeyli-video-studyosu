<#
.SYNOPSIS
  Tufanbeyli Video Stüdyosu - ses araçları ve ön koşullar (uygulamadaki "Ses araçlarını kur" penceresi bunu gizli çalıştırır).

.DESCRIPTION
  Her adım önce kontrol eder, hazır olanı atlar; yarıda kalırsa yeniden çalıştırmak kaldığı yerden sürdürür. Hiçbir şey silmez
  (bozuk .venv yeniden adlandırılarak kenara alınır).
    0. Sistem: Windows 10/11 x64, NVIDIA ekran kartı + sürücü (nvidia-smi), boş disk.
    1. Ön koşullar (winget, yalnız seçilen ve eksik olanlar): FFmpeg (Gyan.FFmpeg), Google Chrome, Git, uv.
       Node.js GEREKMEZ: panel uygulamanın kendi Node'u ile çalışır.
    2. Chatterbox (port 3901) ve Seed-VC (port 3902): depo sabit commit'e klonlanır, uv ile aynı Python sürümünde .venv kurulur,
       sabitlenmiş gereksinimler (requirements-tufanbeyli.txt, PyTorch CUDA dizini) yüklenir, sunucu dosyalarımız kopyalanır.
       Modeller sunucunun ilk açılışında Hugging Face'ten iner (uzun sürer); -ModelleriIndir ile şimdi indirilir.
  Araç klasörü: <VeriKlasoru>\araclar\<araç> (panel ve uygulama önce burayı arar).

.PARAMETER VeriKlasoru     Uygulamanın çalışma klasörü (kurulu uygulamada %LOCALAPPDATA%\TufanbeyliStudyo\calisma).
.PARAMETER EklerKlasoru    Sunucu dosyalarımız + gereksinim listeleri + surumler.json (paket: resources\panel\araclar-ekleri).
.PARAMETER Onkosullar      Virgülle: ffmpeg,chrome,git,uv  ("yok" = hiçbiri)
.PARAMETER Araclar         Virgülle: chatterbox,seedvc     ("yok" = hiçbiri)
.PARAMETER ModelleriIndir  Modelleri şimdi indirir (yoksa ilk açılışta).
.PARAMETER KuruCalisma     Hiçbir şey kurmaz/indirmez/kopyalamaz; yalnız ne yapılacağını yazar.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File ses-araclari-kur.ps1 -VeriKlasoru "$env:LOCALAPPDATA\TufanbeyliStudyo\calisma" -EklerKlasoru .\araclar-ekleri -KuruCalisma
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$VeriKlasoru,
  [Parameter(Mandatory = $true)][string]$EklerKlasoru,
  [string]$Onkosullar = 'ffmpeg,chrome,git,uv',
  [string]$Araclar = 'chatterbox,seedvc',
  [switch]$ModelleriIndir,
  [switch]$KuruCalisma
)

$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false } catch {}
$OutputEncoding = New-Object System.Text.UTF8Encoding $false

$Kuru = [bool]$KuruCalisma
$Sonuclar = New-Object System.Collections.Generic.List[object]
$secOn = @($Onkosullar.ToLower().Split(',') | ForEach-Object { $_.Trim() } | Where-Object { $_ -and $_ -ne 'yok' })
$secArac = @($Araclar.ToLower().Split(',') | ForEach-Object { $_.Trim() } | Where-Object { $_ -and $_ -ne 'yok' })

# ---------------- Yardımcılar ----------------
function Say([string]$Text) { Write-Output $Text }
function Head([string]$Title) { Say ''; Say "== $Title" }
function Result([string]$Adim, [string]$Durum, [string]$Ayrinti) {
  Say ("   [{0}] {1}" -f $Durum, $Ayrinti)
  $Sonuclar.Add([pscustomobject]@{ Adim = $Adim; Durum = $Durum; Ayrinti = $Ayrinti })
}
function Plan([string]$Text) { Say "   (kuru çalışma) yapılacak: $Text" }
function Refresh-Path {
  $m = [Environment]::GetEnvironmentVariable('Path', 'Machine')
  $u = [Environment]::GetEnvironmentVariable('Path', 'User')
  $extra = @((Join-Path $env:USERPROFILE '.local\bin'), (Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Links'), (Join-Path $env:ProgramFiles 'Git\cmd'))
  $env:Path = (@($m, $u) + $extra | Where-Object { $_ }) -join ';'
}
function Has-Cmd([string]$Name) { return [bool](Get-Command $Name -ErrorAction SilentlyContinue) }
function Run([string]$Exe, [string[]]$ArgList, [string]$Cwd) {
  if ($Cwd) { Push-Location -LiteralPath $Cwd }
  try { & $Exe @ArgList 2>&1 | ForEach-Object { Say "     $_" }; return $LASTEXITCODE } finally { if ($Cwd) { Pop-Location } }
}
function Find-Chrome {
  foreach ($p in @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe", "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
      "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe")) { if ($p -and (Test-Path -LiteralPath $p)) { return $p } }
  return $null
}
function Winget-Install([string]$Id, [string]$Title, [string]$Boyut) {
  if (-not (Has-Cmd 'winget')) { Say "   winget yok: $Title'yi elle kurun (Microsoft Store > 'Uygulama Yükleyicisi' winget'i getirir)."; return $false }
  Say "   İndiriliyor ve kuruluyor: $Title (winget $Id, ~$Boyut)"
  $code = Run 'winget' @('install', '--id', $Id, '-e', '--source', 'winget', '--accept-source-agreements', '--accept-package-agreements', '--silent', '--disable-interactivity') $null
  Refresh-Path
  return ($code -eq 0 -or $code -eq -1978335189)  # -1978335189: zaten kurulu
}
function Py-Ok([string]$Dir, [string]$Code) {
  $py = Join-Path $Dir '.venv\Scripts\python.exe'
  if (-not (Test-Path -LiteralPath $py)) { return $false }
  & $py -c $Code *> $null
  return ($LASTEXITCODE -eq 0)
}

# ---------------- Başlangıç ----------------
Refresh-Path
$VeriKlasoru = [System.IO.Path]::GetFullPath($VeriKlasoru)
$EklerKlasoru = [System.IO.Path]::GetFullPath($EklerKlasoru)
$AracKoku = Join-Path $VeriKlasoru 'araclar'
Say 'Tufanbeyli Video Stüdyosu - ses araçları kurulumu'
Say "Veri klasörü : $VeriKlasoru"
Say "Araç klasörü : $AracKoku"
Say ("Seçilenler   : programlar [{0}], ses araçları [{1}]{2}" -f ($secOn -join ', '), ($secArac -join ', '), $(if ($ModelleriIndir) { ', modeller şimdi' } else { '' }))
if ($Kuru) { Say 'Mod          : KURU ÇALIŞMA (hiçbir şey kurulmaz, indirilmez, kopyalanmaz)' }

$surumDosyasi = Join-Path $EklerKlasoru 'surumler.json'
if (-not (Test-Path -LiteralPath $surumDosyasi)) { Say "[HATA] $surumDosyasi yok."; exit 2 }
$Surumler = Get-Content -LiteralPath $surumDosyasi -Raw -Encoding UTF8 | ConvertFrom-Json

# ---------------- 0. Sistem ----------------
Head '0 · Sistem'
$os = [Environment]::OSVersion.Version
$x64 = [Environment]::Is64BitOperatingSystem
if ($os.Major -eq 10 -and $x64) {
  $ad = if ($os.Build -ge 22000) { 'Windows 11' } else { 'Windows 10' }
  Result 'Windows' 'TAMAM' "$ad x64 (derleme $($os.Build))"
} else { Result 'Windows' 'HATA' "Windows 10/11 64 bit gerekli (bulunan: $os, 64 bit: $x64)" }

$HasNvidia = $false; $Vram = 0
if (Has-Cmd 'nvidia-smi') {
  $gpu = & nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv,noheader,nounits 2>$null | Select-Object -First 1
  if ($LASTEXITCODE -eq 0 -and $gpu) {
    $p = $gpu.Split(',') | ForEach-Object { $_.Trim() }
    $HasNvidia = $true; $Vram = [int]$p[1]
    if ($Vram -lt 8000) { Result 'Ekran kartı' 'UYARI' "NVIDIA $($p[0]), $([math]::Round($Vram/1024,1)) GB, sürücü $($p[2]): 8 GB altı; Chatterbox ve Seed-VC aynı anda bellek yetmeyebilir." }
    else { Result 'Ekran kartı' 'TAMAM' "NVIDIA $($p[0]), $([math]::Round($Vram/1024,1)) GB, sürücü $($p[2])" }
  }
}
if (-not $HasNvidia) {
  Result 'Ekran kartı' 'UYARI' 'NVIDIA ekran kartı/sürücüsü bulunamadı (nvidia-smi yok). Ses sunucuları (Chatterbox, Seed-VC) CUDA ister ve kurulmaz; panel yine çalışır (hazır ses dosyası ya da başka ses kaynağıyla).'
}

New-Item -ItemType Directory -Path $VeriKlasoru -Force -ErrorAction SilentlyContinue | Out-Null
$surucu = New-Object System.IO.DriveInfo ([System.IO.Path]::GetPathRoot($VeriKlasoru))
$bosGb = [math]::Round($surucu.AvailableFreeSpace / 1GB, 1)
# Ölçüm (geliştirici PC'si): Chatterbox .venv 5.6 GB + model 3.0 GB; Seed-VC .venv 5.3 GB + modeller 2.6 GB; uv önbelleği kurulum sırasında +5 GB
$gerekGb = 0
if ($secArac -contains 'chatterbox') { $gerekGb += 9 }
if ($secArac -contains 'seedvc') { $gerekGb += 8 }
if ($gerekGb -gt 0) { $gerekGb += 5 }
if ($bosGb -lt $gerekGb) { Result 'Disk' 'HATA' "Boş yer $bosGb GB; seçilen araçlar için ~$gerekGb GB gerekir (öneri 30 GB)." }
else { Result 'Disk' 'TAMAM' "Boş yer $bosGb GB (gereken ~$gerekGb GB)" }
$diskYok = $bosGb -lt $gerekGb

# ---------------- 1. Ön koşullar ----------------
Head '1 · Programlar'
$onkosul = [ordered]@{
  ffmpeg = @{ Id = 'Gyan.FFmpeg'; Ad = 'FFmpeg'; Boyut = '100 MB'; Var = { (Has-Cmd 'ffmpeg') -and (Has-Cmd 'ffprobe') } }
  chrome = @{ Id = 'Google.Chrome'; Ad = 'Google Chrome'; Boyut = '120 MB'; Var = { [bool](Find-Chrome) } }
  git    = @{ Id = 'Git.Git'; Ad = 'Git'; Boyut = '65 MB'; Var = { Has-Cmd 'git' } }
  uv     = @{ Id = 'astral-sh.uv'; Ad = 'uv'; Boyut = '20 MB'; Var = { Has-Cmd 'uv' } }
}
foreach ($k in $onkosul.Keys) {
  $o = $onkosul[$k]
  if (& $o.Var) { Result $o.Ad 'TAMAM' "$($o.Ad) kurulu"; continue }
  if ($secOn -notcontains $k) { Result $o.Ad 'ATLANDI' "$($o.Ad) yok (seçilmedi)"; continue }
  if ($Kuru) { Plan "winget install --id $($o.Id) -e --silent  ($($o.Ad), ~$($o.Boyut))"; Result $o.Ad 'EKSIK' "$($o.Ad) kurulacak"; continue }
  [void](Winget-Install $o.Id $o.Ad $o.Boyut)
  if (& $o.Var) { Result $o.Ad 'KURULDU' "$($o.Ad) kuruldu" } else { Result $o.Ad 'HATA' "$($o.Ad) kurulamadı (yukarıya bakın)" }
}

# ---------------- 2. Ses araçları ----------------
function Install-Tool([string]$Key) {
  $s = $Surumler.$Key
  $dir = Join-Path $AracKoku $s.klasor
  $ekler = Join-Path $EklerKlasoru $s.klasor
  Head ("2 · {0} (port {1})" -f $s.ad, $s.port)
  Say "   Klasör: $dir"
  if (-not $HasNvidia) { Result $s.ad 'ATLANDI' "$($s.ad): NVIDIA ekran kartı yok"; return }
  if ($diskYok) { Result $s.ad 'ATLANDI' "$($s.ad): diskte yer yok"; return }

  # a) Kaynak: sabit commit
  $git = Join-Path $dir '.git'
  if (Test-Path -LiteralPath $git) {
    $head = (& git -C $dir rev-parse HEAD 2>$null)
    if ($head -eq $s.commit) { Result "$Key kaynak" 'TAMAM' "$($s.depo) @ $($s.commit.Substring(0,7))" }
    elseif ($Kuru) { Plan "git -C `"$dir`" checkout -f $($s.commit)"; Result "$Key kaynak" 'EKSIK' "commit $($s.commit.Substring(0,7))'e geçilecek (şu an $head)" }
    else {
      [void](Run 'git' @('-C', $dir, 'fetch', '--quiet', 'origin') $null)
      if ((Run 'git' @('-C', $dir, '-c', 'advice.detachedHead=false', 'checkout', '--quiet', '-f', $s.commit) $null) -eq 0) { Result "$Key kaynak" 'KURULDU' "commit $($s.commit.Substring(0,7))" }
      else { Result "$Key kaynak" 'HATA' 'git checkout başarısız'; return }
    }
  } elseif ((Test-Path -LiteralPath $dir) -and (Get-ChildItem -LiteralPath $dir -Force | Where-Object { $_.Name -notin @('sesler', '.venv') } | Select-Object -First 1)) {
    Result "$Key kaynak" 'HATA' "$dir boş değil ama git deposu değil; dokunulmadı. Klasörü kenara alıp yeniden deneyin."; return
  } elseif ($Kuru) {
    Plan "git clone $($s.depo) `"$dir`"; git checkout $($s.commit)"
    Result "$Key kaynak" 'EKSIK' "klonlanacak: $($s.depo) @ $($s.commit.Substring(0,7))"
  } else {
    if (-not (Has-Cmd 'git')) { Result "$Key kaynak" 'HATA' 'Git yok (Programlar bölümünde seçin)'; return }
    New-Item -ItemType Directory -Path $AracKoku -Force | Out-Null
    Say "   İndiriliyor: $($s.depo) (git clone)"
    $tmp = "$dir.klon"
    if (Test-Path -LiteralPath $tmp) { Rename-Item -LiteralPath $tmp -NewName ("{0}.yarim-{1}" -f (Split-Path -Leaf $tmp), (Get-Date -Format yyyyMMddHHmmss)) }
    if ((Run 'git' @('clone', '--quiet', $s.depo, $tmp) $null) -ne 0) { Result "$Key kaynak" 'HATA' 'git clone başarısız (internet?)'; return }
    if ((Run 'git' @('-C', $tmp, '-c', 'advice.detachedHead=false', 'checkout', '--quiet', '-f', $s.commit) $null) -ne 0) { Result "$Key kaynak" 'HATA' 'git checkout başarısız'; return }
    if (Test-Path -LiteralPath $dir) {
      # yalnız sesler/.venv olan klasör: içeriği klona taşı
      Get-ChildItem -LiteralPath $dir -Force | ForEach-Object { Move-Item -LiteralPath $_.FullName -Destination $tmp }
      Remove-Item -LiteralPath $dir
    }
    Rename-Item -LiteralPath $tmp -NewName (Split-Path -Leaf $dir)
    Result "$Key kaynak" 'KURULDU' "klonlandı ($($s.commit.Substring(0,7)))"
  }

  # b) Bizim dosyalarımız (sunucu, .bat, yamalar, gereksinimler)
  $kopya = @()
  foreach ($f in Get-ChildItem -LiteralPath $ekler -File) {
    $hedef = Join-Path $dir $f.Name
    if ((Test-Path -LiteralPath $hedef) -and ((Get-FileHash -LiteralPath $hedef).Hash -eq (Get-FileHash -LiteralPath $f.FullName).Hash)) { continue }
    $kopya += $f.Name
    if (-not $Kuru -and (Test-Path -LiteralPath $dir)) { Copy-Item -LiteralPath $f.FullName -Destination $hedef -Force }
  }
  if ($kopya.Count -eq 0) { Result "$Key dosyalar" 'TAMAM' 'sunucu dosyaları güncel' }
  elseif ($Kuru) { Plan ('kopyala: ' + ($kopya -join ', ')); Result "$Key dosyalar" 'EKSIK' ("kopyalanacak: " + ($kopya -join ', ')) }
  else { Result "$Key dosyalar" 'KURULDU' ("kopyalandı: " + ($kopya -join ', ')) }
  if ($Key -eq 'chatterbox' -and -not $Kuru) { New-Item -ItemType Directory -Path (Join-Path $dir 'sesler') -Force | Out-Null }

  # c) Python ortamı
  $py = Join-Path $dir '.venv\Scripts\python.exe'
  $req = Join-Path $dir 'requirements-tufanbeyli.txt'
  if (Py-Ok $dir $s.kontrol) { Result "$Key .venv" 'TAMAM' "Python ortamı hazır ($($s.python))" }
  elseif ($Kuru) {
    Plan "uv python install $($s.python); uv venv .venv --python $($s.python)"
    Plan "uv pip install --python .venv\Scripts\python.exe -r requirements-tufanbeyli.txt --extra-index-url $($s.torchIndex) --index-strategy unsafe-best-match  (~$($s.venvGb) GB)"
    Result "$Key .venv" 'EKSIK' "Python $($s.python) + PyTorch $($s.torch) kurulacak (~$($s.venvGb) GB)"
  } elseif (-not (Has-Cmd 'uv')) { Result "$Key .venv" 'HATA' 'uv yok (Programlar bölümünde seçin)'; return }
  else {
    if ((Test-Path -LiteralPath (Join-Path $dir '.venv')) -and -not (Py-Ok $dir 'import sys')) {
      $yeni = ".venv-bozuk-$(Get-Date -Format yyyyMMdd-HHmmss)"
      Say "   .venv çalışmıyor; '$yeni' adıyla kenara alındı."
      Rename-Item -LiteralPath (Join-Path $dir '.venv') -NewName $yeni
    }
    Say "   Python $($s.python) hazırlanıyor (uv python install, ~30 MB)"
    [void](Run 'uv' @('python', 'install', $s.python) $null)
    if (-not (Test-Path -LiteralPath $py)) { [void](Run 'uv' @('venv', '.venv', '--python', $s.python) $dir) }
    Say "   Gereksinimler indiriliyor: PyTorch $($s.torch) ($($s.torchIndex)) + pypi.org, ~$($s.venvGb) GB, 10-30 dk"
    $uvArgs = @('pip', 'install', '--python', $py, '-r', 'requirements-tufanbeyli.txt', '--extra-index-url', $s.torchIndex, '--index-strategy', 'unsafe-best-match')
    $code = Run 'uv' $uvArgs $dir
    if ($code -eq 0 -and (Py-Ok $dir $s.kontrol)) { Result "$Key .venv" 'KURULDU' 'Python ortamı kuruldu' }
    else { Result "$Key .venv" 'HATA' 'gereksinimler kurulamadı (yeniden çalıştırmak kaldığı yerden sürdürür)'; return }
  }

  # d) Modeller
  if (-not $ModelleriIndir) { Result "$Key modeller" 'BILGI' "Modeller sunucunun ilk açılışında iner (~$($s.modelGb) GB, internet hızına göre 5-30 dk; panel o sırada 'yükleniyor' der)"; return }
  if ($Kuru) { Plan "modelleri indir: $($s.modelKomut)"; Result "$Key modeller" 'EKSIK' "~$($s.modelGb) GB indirilecek"; return }
  Say "   Modeller indiriliyor (~$($s.modelGb) GB, Hugging Face)"
  $code = Run $py @('-c', $s.modelKomut) $dir
  if ($code -eq 0) { Result "$Key modeller" 'KURULDU' 'modeller indirildi' } else { Result "$Key modeller" 'HATA' 'model indirme tamamlanmadı (yeniden çalıştırın)' }
}

foreach ($k in @('chatterbox', 'seedvc')) {
  if ($secArac -contains $k) { Install-Tool $k }
}

# ---------------- Özet ----------------
Head 'Özet'
$say = { param($d) @($Sonuclar | Where-Object Durum -eq $d).Count }
Say ("   Hazır: {0}   Kuruldu: {1}   Eksik: {2}   Uyarı: {3}   Hata: {4}" -f (& $say 'TAMAM'), (& $say 'KURULDU'), (& $say 'EKSIK'), (& $say 'UYARI'), (& $say 'HATA'))
$hata = @($Sonuclar | Where-Object Durum -eq 'HATA')
foreach ($h in $hata) { Say "    - $($h.Adim): $($h.Ayrinti)" }
if ($Kuru) { Say '   Kuru çalışmaydı: hiçbir şey değişmedi. Kurmak için "Kur".' }
else { Say '   Sonra: menüden "Ses sunucularını yeniden başlat". Chatterbox arayüzü (run.bat) ile ses sunucusu aynı anda açılmaz.' }
if ($hata.Count) { exit 1 }
exit 0
