<#
.SYNOPSIS
  Masaüstü uygulamasının panel yükünü hazırlar: masaustu\build\panel (electron-builder bunu resources\panel olarak paketler).

.DESCRIPTION
  .next'in derlenmiş olduğu varsayılır (next build ana oturumun işi; bu betik derlemez).
  1. Ses araçları eşitleme (-AraclariEsitlemeAtla ile atlanır): Chatterbox / Seed-VC klasöründen (önce <panel>\araclar\<araç>,
     sonra %USERPROFILE%\<araç>) bizim sunucu dosyalarımız masaustu\ses-araclari\<araç>\ altına kopyalanır; .venv'ler
     "uv pip freeze" ile YALNIZ OKUNUR, sabitlenmiş requirements-tufanbeyli.txt üretilir; depo + commit + Python + PyTorch
     sürümleri surumler.json'a yazılır.
  2. Yük: .next (cache/trace/types/*.map hariç), node_modules (.cache hariç), prisma (şema + göçler, VERİTABANI YOK),
     package.json + kilit, next.config.ts, .env.example, scripts\{ensure-env,panel-info}.cjs, music (KAYNAKLAR.txt ile),
     fonts, brand\app-logo, public (varsa), kurulum\ses-araclari-kur.ps1, araclar-ekleri\ (1. adımın çıktısı).
     Girmeyenler: data\ (kullanıcılar, oturum/yerel anahtar, kurulum kodu, ağ erişimi, YouTube, Flow oturumu, kanallar,
     ses profilleri, oyuncu fotoğrafları, işler, günlükler, Flow hata ayıklama), config\ (şifreleme anahtarı), .env,
     prisma\*.db, projects\, output\, logs\, chrome-profile\, brand\ kanal kimliği (intro/outro/filigran/fonts), sesler\ (Emre'nin
     referans sesleri), src\, tests\, docs\.
  3. Mutlak yol temizliği: .next ve Prisma istemcisindeki derleme klasörü yolu (D:\...\<proje>) tutarlı olarak
     C:\TufanbeyliStudyo\uygulama yapılır (yalnız anahtar/hata metni olarak kullanılır; çalışmayı etkilemez).
  4. Tarama: Google/OpenAI/ElevenLabs/Azure anahtar desenleri, refresh_token DEĞERLERİ, özel anahtar blokları, kullanıcı adı
     (cakir), e-posta, D:\youtube bot ve eski marka; yasak dosya/klasör adları. Bulursa BAŞARISIZ (çıkış 1).

.PARAMETER Hedef               Varsayılan: <panel>\masaustu\build\panel
.PARAMETER MuzikHaric          music\ klasörünü koymaz (~284 MB, CC BY 4.0 Kevin MacLeod; atıf music\KAYNAKLAR.txt).
.PARAMETER AraclariEsitlemeAtla Ses aracı dosyalarını yeniden okumaz; masaustu\ses-araclari'daki hazır kopyayı kullanır.
.PARAMETER KuruCalisma         Hiçbir şey kopyalamaz; ne gireceğini ve boyutları yazar.
.PARAMETER YalnizTara          Kopyalamaz; var olan Hedef klasörünü tarar.
#>
[CmdletBinding()]
param(
  [string]$Hedef,
  [switch]$MuzikHaric,
  [switch]$AraclariEsitlemeAtla,
  [switch]$KuruCalisma,
  [switch]$YalnizTara
)

$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false } catch {}
$App = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$Masaustu = Join-Path $App 'masaustu'
$Ayna = Join-Path $Masaustu 'ses-araclari'
if (-not $Hedef) { $Hedef = Join-Path $Masaustu 'build\panel' }
$Hedef = [System.IO.Path]::GetFullPath($Hedef)
$Utf8 = New-Object System.Text.UTF8Encoding $false

function Say([string]$t, [string]$c = 'Gray') { Write-Host $t -ForegroundColor $c }
function Boyut([double]$b) { if ($b -ge 1GB) { '{0:N2} GB' -f ($b / 1GB) } elseif ($b -ge 1MB) { '{0:N1} MB' -f ($b / 1MB) } else { '{0:N0} KB' -f ($b / 1KB) } }
function KlasorBoyutu([string]$p) { if (Test-Path -LiteralPath $p) { (Get-ChildItem -LiteralPath $p -Recurse -File -Force -ErrorAction SilentlyContinue | Measure-Object Length -Sum).Sum } else { 0 } }

Say ''
Say '  Tufanbeyli Video Stüdyosu - masaüstü paketi için panel yükü' 'Cyan'
Say "  Kaynak: $App"
Say "  Hedef : $Hedef"
if ($KuruCalisma) { Say '  KURU ÇALIŞMA: hiçbir şey kopyalanmaz.' 'Yellow' }

# ---------------------------------------------------------------- 1. ses araçları eşitleme
$Araclar = [ordered]@{
  chatterbox = @{ klasor = 'chatterbox-tts-ui'; ad = 'Chatterbox ses sunucusu'; port = 3901
    dosyalar = @('tufanbeyli_tts_server.py', 'chatterbox-sunucu.bat', 'model_backends.py')
    kontrol = "import importlib.util as u, sys, torch, torchaudio; sys.exit(0 if u.find_spec('chatterbox') else 1)"
    modelKomut = "from huggingface_hub import snapshot_download; snapshot_download('ResembleAI/chatterbox')"
    modelGb = 3.0 }
  seedvc = @{ klasor = 'seed-vc'; ad = 'Seed-VC aksan düzeltme'; port = 3902
    dosyalar = @('tufanbeyli_seedvc_server.py', 'seedvc-sunucu.bat', 'tufanbeyli_seedvc_indir.py', 'cuda-constraints.txt')
    kontrol = 'import torch, torchaudio, hydra, librosa, transformers, yaml'
    modelKomut = 'import runpy; runpy.run_path("tufanbeyli_seedvc_indir.py", run_name="__main__")'
    modelGb = 2.6 }
}

function AracBul([string]$ad) {
  foreach ($c in @((Join-Path $App "araclar\$ad"), (Join-Path $env:USERPROFILE $ad))) { if (Test-Path -LiteralPath $c -PathType Container) { return $c } }
  return $null
}

if (-not $AraclariEsitlemeAtla -and -not $YalnizTara) {
  Say ''
  Say '  1 · Ses araçları (yalnız okuma: dosyalar, .git, pyvenv.cfg, uv pip freeze)' 'Cyan'
  $surumler = [ordered]@{}
  $eski = $null
  if (Test-Path -LiteralPath (Join-Path $Ayna 'surumler.json')) { $eski = Get-Content -LiteralPath (Join-Path $Ayna 'surumler.json') -Raw -Encoding UTF8 | ConvertFrom-Json }
  foreach ($k in $Araclar.Keys) {
    $a = $Araclar[$k]
    $dir = AracBul $a.klasor
    if (-not $dir) {
      if ($eski -and $eski.$k) { Say "    $($a.klasor) bu bilgisayarda yok; önceki eşitleme kullanılıyor." 'Yellow'; $surumler[$k] = $eski.$k; continue }
      throw "$($a.klasor) bulunamadı ve önceki eşitleme yok."
    }
    Say "    $($a.klasor): $dir"
    $hedefAyna = Join-Path $Ayna $a.klasor
    $depo = ((Get-Content -LiteralPath (Join-Path $dir '.git\config')) | Select-String -Pattern '^\s*url\s*=\s*(\S+)' | Select-Object -First 1).Matches[0].Groups[1].Value
    $head = (Get-Content -LiteralPath (Join-Path $dir '.git\HEAD') -Raw).Trim()
    if ($head -match '^ref:\s*(\S+)') {
      $refYol = Join-Path $dir ('.git\' + $Matches[1].Replace('/', '\'))
      if (Test-Path -LiteralPath $refYol) { $commit = (Get-Content -LiteralPath $refYol -Raw).Trim() }
      else { $commit = ((Get-Content -LiteralPath (Join-Path $dir '.git\packed-refs')) | Select-String -SimpleMatch $Matches[1] | Select-Object -First 1).Line.Split(' ')[0] }
    } else { $commit = $head }
    $cfg = Get-Content -LiteralPath (Join-Path $dir '.venv\pyvenv.cfg')
    $python = (($cfg | Select-String -Pattern '^version_info\s*=\s*(\S+)').Matches[0].Groups[1].Value)
    $py = Join-Path $dir '.venv\Scripts\python.exe'
    $ErrorActionPreference = 'Continue'   # uv bilgi satırını stderr'e yazar; PS 5.1 bunu hata sanmasın
    $freeze = @(& uv pip freeze --quiet --python $py 2>$null | ForEach-Object { "$_" })
    $ErrorActionPreference = 'Stop'
    if ($LASTEXITCODE -ne 0 -or $freeze.Count -lt 10) { throw "uv pip freeze başarısız: $py" }
    $temiz = New-Object System.Collections.Generic.List[string]
    foreach ($s in $freeze) {
      $s = $s.Trim()
      if ($s -match '^[A-Za-z0-9_.\-]+(\[[^\]]*\])?(==\S+| @ (git\+)?https://\S+)$') { $temiz.Add($s) }
      elseif ($s) { Say "      atlandı (yerel/özel kaynak): $s" 'Yellow' }
    }
    $torch = ($temiz | Where-Object { $_ -match '^torch==' } | Select-Object -First 1) -replace '^torch==', ''
    $cu = if ($torch -match '\+(cu\d+)$') { $Matches[1] } else { 'cpu' }
    $torchIndex = "https://download.pytorch.org/whl/$cu"
    $venvGb = [math]::Round((KlasorBoyutu (Join-Path $dir '.venv')) / 1GB, 1)
    if (-not $KuruCalisma) {
      New-Item -ItemType Directory -Path $hedefAyna -Force | Out-Null
      foreach ($f in $a.dosyalar) {
        $src = Join-Path $dir $f
        if (Test-Path -LiteralPath $src) { Copy-Item -LiteralPath $src -Destination (Join-Path $hedefAyna $f) -Force }
        else { Say "      dosya yok, atlandı: $f" 'Yellow' }
      }
      $baslik = "# $($a.ad) - sabitlenmiş gereksinimler ($($a.klasor) .venv, Python $python, $(Get-Date -Format yyyy-MM-dd))`r`n# Kurulum: uv pip install -r requirements-tufanbeyli.txt --extra-index-url $torchIndex --index-strategy unsafe-best-match`r`n"
      [System.IO.File]::WriteAllText((Join-Path $hedefAyna 'requirements-tufanbeyli.txt'), $baslik + (($temiz | Sort-Object) -join "`r`n") + "`r`n", $Utf8)
    }
    $surumler[$k] = [ordered]@{ ad = $a.ad; klasor = $a.klasor; port = $a.port; depo = $depo; commit = $commit; python = $python; torch = $torch
      torchIndex = $torchIndex; venvGb = $venvGb; modelGb = $a.modelGb; kontrol = $a.kontrol; modelKomut = $a.modelKomut; paketSayisi = $temiz.Count }
    Say ("      depo {0} @ {1}, Python {2}, torch {3} ({4} paket, .venv {5} GB)" -f $depo, $commit.Substring(0, 7), $python, $torch, $temiz.Count, $venvGb) 'Green'
  }
  if (-not $KuruCalisma) {
    New-Item -ItemType Directory -Path $Ayna -Force | Out-Null
    [System.IO.File]::WriteAllText((Join-Path $Ayna 'surumler.json'), ($surumler | ConvertTo-Json -Depth 4), $Utf8)
  }
}

# ---------------------------------------------------------------- 2. yük
$Plan = @(
  # *.nft.json: yalnız "standalone" çıktısı için dosya izleri; kullanıcı klasörüne göreli yollar (Playwright tarayıcıları) içerir
  @{ Kaynak = '.next'; XD = @('cache', 'types'); XF = @('trace', '*.map', '*.nft.json') }
  @{ Kaynak = 'node_modules'; XD = @('.cache'); XF = @() }
  @{ Kaynak = 'prisma'; XD = @(); XF = @('*.db', '*.db-journal', '*.db-wal', '*.db-shm', '*.sqlite*') }
  @{ Kaynak = 'fonts'; XD = @(); XF = @() }
  @{ Kaynak = 'brand\app-logo'; XD = @(); XF = @() }
  @{ Kaynak = 'public'; XD = @(); XF = @() }
  @{ Kaynak = 'varsayilan-veri'; XD = @(); XF = @() }
  @{ Kaynak = 'scripts\bilgi'; XD = @(); XF = @() }
)
if (-not $MuzikHaric) { $Plan += @{ Kaynak = 'music'; XD = @(); XF = @() } }
$Tekil = @('package.json', 'package-lock.json', 'next.config.ts', '.env.example', 'scripts\ensure-env.cjs', 'scripts\panel-info.cjs', 'scripts\video-gelen.cjs')

if (-not (Test-Path -LiteralPath (Join-Path $App '.next\BUILD_ID'))) { throw '.next\BUILD_ID yok: önce panel derlenmeli (next build, ana oturum).' }
$buildId = (Get-Content -LiteralPath (Join-Path $App '.next\BUILD_ID') -Raw).Trim()

if (-not $YalnizTara) {
  Say ''
  Say "  2 · Yük kopyalanıyor (BUILD_ID $buildId)" 'Cyan'
  foreach ($p in $Plan) {
    $src = Join-Path $App $p.Kaynak
    if (-not (Test-Path -LiteralPath $src)) { Say ("    {0,-16} yok, atlandı" -f $p.Kaynak) 'DarkGray'; continue }
    $dst = Join-Path $Hedef $p.Kaynak
    $rcArgs = @($src, $dst, '/MIR', '/NFL', '/NDL', '/NJH', '/NP', '/R:1', '/W:1', '/XJ', '/BYTES')
    if ($p.XD.Count) { $rcArgs += '/XD'; $rcArgs += $p.XD }
    if ($p.XF.Count) { $rcArgs += '/XF'; $rcArgs += $p.XF }
    if ($KuruCalisma) {
      # robocopy /L: yalnız listeler, hiçbir şey kopyalamaz; özetten toplam bayt
      $ozet = & robocopy @rcArgs /L
      $bayt = 0
      foreach ($s in $ozet) { if ($s -match '^\s*Bytes\s*:\s*(\d+)') { $bayt = [double]$Matches[1]; break } }
      Say ("    {0,-16} {1,10}" -f $p.Kaynak, (Boyut $bayt))
      continue
    }
    & robocopy @rcArgs /NJS | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "robocopy başarısız ($($p.Kaynak), kod $LASTEXITCODE)" }
    # /MIR hariç tutulanları hedefte silmez: önceki çalıştırmadan kalanları temizle
    foreach ($x in $p.XF) { Get-ChildItem -LiteralPath $dst -Recurse -File -Force -Filter $x -ErrorAction SilentlyContinue | Remove-Item -Force }
    foreach ($x in $p.XD) { Get-ChildItem -LiteralPath $dst -Recurse -Directory -Force -Filter $x -ErrorAction SilentlyContinue | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue }
    Say ("    {0,-16} {1,10}" -f $p.Kaynak, (Boyut (KlasorBoyutu $dst)))
  }
  if (-not $KuruCalisma) {
    # prisma: yalnız şema + göçler
    Get-ChildItem -LiteralPath (Join-Path $Hedef 'prisma') -Force | Where-Object { $_.Name -ne 'schema.prisma' -and $_.Name -ne 'migrations' } | Remove-Item -Recurse -Force
    foreach ($f in $Tekil) {
      $d = Join-Path $Hedef $f
      New-Item -ItemType Directory -Path (Split-Path -Parent $d) -Force | Out-Null
      Copy-Item -LiteralPath (Join-Path $App $f) -Destination $d -Force
    }
    # scripts: yalnız gerekenler (eski kopyadan kalanları sil)
    Get-ChildItem -LiteralPath (Join-Path $Hedef 'scripts') -File | Where-Object { $_.Name -notin @('ensure-env.cjs', 'panel-info.cjs', 'video-gelen.cjs') } | Remove-Item -Force
    New-Item -ItemType Directory -Path (Join-Path $Hedef 'kurulum') -Force | Out-Null
    Copy-Item -LiteralPath (Join-Path $Masaustu 'kurulum\ses-araclari-kur.ps1') -Destination (Join-Path $Hedef 'kurulum\ses-araclari-kur.ps1') -Force
    & robocopy $Ayna (Join-Path $Hedef 'araclar-ekleri') /MIR /NFL /NDL /NJH /NJS /NP /R:1 /W:1 | Out-Null
    if ($LASTEXITCODE -ge 8) { throw 'araclar-ekleri kopyalanamadı' }
    foreach ($eskiKlasor in @('data', 'projects', 'output', 'logs', 'config', 'chrome-profile')) {
      $e = Join-Path $Hedef $eskiKlasor
      if (Test-Path -LiteralPath $e) { Remove-Item -LiteralPath $e -Recurse -Force }
    }
    $sonBuild = (Get-Content -LiteralPath (Join-Path $App '.next\BUILD_ID') -Raw).Trim()
    if ($sonBuild -ne $buildId) { throw "Kopyalama sırasında .next yeniden derlendi ($buildId -> $sonBuild); betiği yeniden çalıştırın." }
  } else {
    Say '    + package.json, package-lock.json, next.config.ts, .env.example, scripts\{ensure-env,panel-info}.cjs, kurulum\ses-araclari-kur.ps1, araclar-ekleri\'
  }
}

if ($KuruCalisma) { Say ''; Say '  Kuru çalışma bitti (kopyalama, yol temizliği ve tarama yapılmadı).' 'Yellow'; exit 0 }

# ---------------------------------------------------------------- 3. mutlak yol temizliği
Say ''
Say '  3 · Derleme klasörü yolları temizleniyor' 'Cyan'
# Klasör 23.10.2026'da "Tufanbeyli Video Stüdyosu" oldu; derleme ü'yü düz, \xfc / ü ya da URL kodlu (%C3%BC) yazabiliyor. Eski ad da kalsın.
$yolDesen = New-Object System.Text.RegularExpressions.Regex('(?i)[a-z]:((?:\\)+|/)(?:[^"''\r\n\\/<>|*?]+\1)*?(?:byhickimse(?: |%20)sinema(?: |%20)studyosu|tufanbeyli(?: |%20)video(?: |%20)st(?:ü|\\+xfc|\\+u00fc|%c3%bc)dyosu)', 'Compiled')
# Metadata rotaları (icon.svg, favicon.ico) yolu URL kodlu taşır: D%3A%5C...%5CTufanbeyli%20Video%20St%C3%BCdyosu
$urlYolDesen = New-Object System.Text.RegularExpressions.Regex('(?i)[a-z]%3A%5C[^"''&\s]*?(?:byhickimse%20sinema%20studyosu|tufanbeyli%20video%20st%c3%bcdyosu)', 'Compiled')
$metinUz = @('.js', '.cjs', '.mjs', '.json', '.html', '.rsc', '.txt', '.meta', '.body', '.css', '.ts', '.prisma', '.md')
$degisen = 0
foreach ($kok in @((Join-Path $Hedef '.next'), (Join-Path $Hedef 'node_modules\.prisma'))) {
  if (-not (Test-Path -LiteralPath $kok)) { continue }
  foreach ($f in Get-ChildItem -LiteralPath $kok -Recurse -File -Force) {
    if ($metinUz -notcontains $f.Extension.ToLowerInvariant() -or $f.Length -gt 20MB) { continue }
    $t = [System.IO.File]::ReadAllText($f.FullName)
    if (-not $yolDesen.IsMatch($t) -and -not $urlYolDesen.IsMatch($t)) { continue }
    $yeni = $yolDesen.Replace($t, 'C:$1TufanbeyliStudyo$1uygulama')
    $yeni = $urlYolDesen.Replace($yeni, 'C%3A%5CTufanbeyliStudyo%5Cuygulama')
    [System.IO.File]::WriteAllText($f.FullName, $yeni, $Utf8)
    $degisen++
  }
}
Say "    $degisen dosyada yol C:\TufanbeyliStudyo\uygulama yapıldı"

# ---------------------------------------------------------------- 4. tarama
Say ''
Say '  4 · Gizli bilgi ve kişisel veri taraması' 'Cyan'
$desenler = [ordered]@{
  'Google API anahtarı'      = 'AIza[0-9A-Za-z_\-]{35}'
  'Google OAuth gizli anahtarı' = 'GOCSPX-[A-Za-z0-9_\-]{20,}'
  'Google erişim belirteci'  = 'ya29\.[0-9A-Za-z_\-]{30,}'
  'Google yenileme belirteci' = '1//0[0-9A-Za-z_\-]{30,}'
  'refresh_token değeri'     = '(?i)"refresh_token"\s*:\s*"[^"]{8,}"|refresh_token=[A-Za-z0-9/_\-]{8,}'
  'OpenAI anahtarı'          = 'sk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_\-]{40,}'
  'ElevenLabs anahtarı'      = 'sk_[a-f0-9]{48}'
  'Azure anahtarı'           = '(?i)(?:ocp-apim-subscription-key|azure[_-]?(?:speech[_-]?)?key)["''\s:=]+[a-f0-9]{32}'
  'Özel anahtar bloğu'       = '-----BEGIN [A-Z ]*PRIVATE KEY-----'
  'Kullanıcı adı (cakir)'    = '(?i)cakir'
  'E-posta'                  = '(?i)202802013|ogr\.cbu\.edu\.tr'
  'Geliştirici klasörü'      = '(?i)[a-z]:(?:\\+|/)youtube(?: |%20)bot'
  'Eski marka'               = '(?i)byhickimse'
}
$birlesik = New-Object System.Text.RegularExpressions.Regex((($desenler.Values | ForEach-Object { "(?:$_)" }) -join '|'), 'Compiled')
$tekTek = @{}; foreach ($k in $desenler.Keys) { $tekTek[$k] = New-Object System.Text.RegularExpressions.Regex($desenler[$k]) }
$ikili = @('.node', '.dll', '.exe', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.mp3', '.mp4', '.wav', '.woff', '.woff2', '.ttf', '.otf', '.wasm', '.zip', '.gz', '.br', '.pdf', '.pyc', '.bin', '.pt', '.pth')
$yasakAd = @('kullanicilar.json', 'yerel-anahtar', 'oturum-anahtari', 'ilk-kurulum-kodu.txt', 'flow-oturum.json', 'ag-erisimi.json', 'ses-profilleri.json',
  '.local-encryption-key', 'kanallar.json', 'youtube-state.json', 'spor-otomatik.json', 'kurulum.json', 'ek-ozellikler.json', 'dev.db')
$yasakKokKlasor = @('data', 'projects', 'output', 'logs', 'config', 'chrome-profile', 'src', 'tests', 'docs', 'sesler', 'oyuncu-fotolari')
$bulgular = New-Object System.Collections.Generic.List[string]
foreach ($d in Get-ChildItem -LiteralPath $Hedef -Directory -Force) { if ($yasakKokKlasor -contains $d.Name) { $bulgular.Add("Yasak klasör: $($d.Name)\") } }
if (Test-Path -LiteralPath (Join-Path $Hedef '.env')) { $bulgular.Add('Yasak dosya: .env') }
$sayac = 0; $taranan = 0
foreach ($f in Get-ChildItem -LiteralPath $Hedef -Recurse -File -Force) {
  $sayac++
  $rel = $f.FullName.Substring($Hedef.Length + 1)
  $ad = $f.Name.ToLowerInvariant()
  if ($yasakAd -contains $ad) { $bulgular.Add("Yasak dosya: $rel"); continue }
  if ($ad.EndsWith('.db') -or $ad.EndsWith('.sqlite') -or ($ad.EndsWith('.wav') -and $rel -like 'araclar-ekleri*')) { $bulgular.Add("Yasak dosya: $rel"); continue }
  if ($ikili -contains $f.Extension.ToLowerInvariant() -or $f.Length -gt 30MB) { continue }
  # base64 ile gömülü WebAssembly (Prisma *.wasm-base64.js) metin değil ikilidir; rastgele harfler yanlış alarm verir
  if ($ad -like '*.wasm-base64.*') { continue }
  $taranan++
  $t = [System.IO.File]::ReadAllText($f.FullName)
  if (-not $birlesik.IsMatch($t)) { continue }
  # Kütüphane belgeleri (ör. dotenv README) örnek "BEGIN PRIVATE KEY" bloğu içerir; gerçek anahtar değil
  $kutuphaneBelgesi = $rel -like 'node_modules\*' -and $f.Extension -ieq '.md'
  foreach ($k in $desenler.Keys) {
    if ($kutuphaneBelgesi -and $k -eq 'Özel anahtar bloğu') { continue }
    $m = $tekTek[$k].Match($t)
    if ($m.Success) {
      $parca = $m.Value; if ($parca.Length -gt 14) { $parca = $parca.Substring(0, 10) + '…' }
      $bulgular.Add("$k : $rel  ('$parca')")
    }
  }
}
Say "    $sayac dosya, $taranan metin dosyası tarandı"
$toplam = KlasorBoyutu $Hedef
if ($bulgular.Count -gt 0) {
  Say ''
  Say "  [BAŞARISIZ] $($bulgular.Count) bulgu:" 'Red'
  $bulgular | Select-Object -First 25 | ForEach-Object { Say "    - $_" 'Red' }
  Say '    Türe göre:' 'Red'
  $bulgular | Group-Object { ($_ -split ' : ')[0] } | ForEach-Object { Say ("      {0,4}  {1}  (ör. {2})" -f $_.Count, $_.Name, (($_.Group[0] -split ' : ', 2)[-1])) 'Red' }
  exit 1
}
Say ''
Say "  Hazır: $Hedef  ($(Boyut $toplam), $sayac dosya)" 'Green'
Say '  Tarama temiz: anahtar, belirteç, kişisel yol/ad ve yasak dosya yok.' 'Green'
Say '  Sonraki adım: cd masaustu; npm run dist  (NSIS kurulum: masaustu\dist)'
exit 0
