# Tufanbeyli Video Studyosu masaustu kisayolunu olusturur / gunceller.
# Uygulama hangi klasore kurulduysa oradan calisir: yollar $PSScriptRoot'tan (scripts\) turetilir.
# Kullanim: powershell -NoProfile -ExecutionPolicy Bypass -File scripts\masaustu-kisayolu.ps1 [-AllUsers]
# Not: Windows PowerShell 5.1 BOM'suz dosyayi ANSI okur; bu yuzden Turkce harfler [char] ile kuruluyor.
param(
  [switch]$AllUsers
)

$ErrorActionPreference = 'Stop'

$u = [char]0x00FC   # u-umlaut
$s = [char]0x015F   # s-cedilla
$i = [char]0x0131   # dotless i
$c = [char]0x00E7   # c-cedilla
$appName = "Tufanbeyli Video St${u}dyosu"

$appRoot = Split-Path -Parent $PSScriptRoot
$exe = Join-Path $appRoot "$appName.exe"
if (-not (Test-Path -LiteralPath $exe)) { $exe = Join-Path $appRoot 'TufanbeyliStudyo.exe' }
$bat = Join-Path $appRoot 'BASLAT.cmd'
$ico = Join-Path $appRoot 'brand\app-logo\tufanbeyli.ico'

if (Test-Path -LiteralPath $exe) {
  $target = $exe
  $arguments = ''
} elseif (Test-Path -LiteralPath $bat) {
  # Exe derlenmemisse BASLAT.cmd'ye dus (launcher\derle.cmd exe'yi uretir).
  $target = $bat
  $arguments = ''
} else {
  Write-Error "Uygulama bulunamadi: $appRoot"
  exit 1
}

if ($AllUsers) {
  $desktop = [Environment]::GetFolderPath('CommonDesktopDirectory')
} else {
  $desktop = [Environment]::GetFolderPath('Desktop')
}
$lnkPath = Join-Path $desktop "$appName.lnk"

$shell = New-Object -ComObject WScript.Shell
$lnk = $shell.CreateShortcut($lnkPath)
$lnk.TargetPath = $target
$lnk.Arguments = $arguments
$lnk.WorkingDirectory = $appRoot
if (Test-Path -LiteralPath $ico) {
  $lnk.IconLocation = "$ico,0"
} elseif ($target -like '*.exe') {
  $lnk.IconLocation = "$target,0"
}
$lnk.Description = "${appName}: paneli ba${s}lat${i}r ve a${c}ar (localhost:3333)"
$lnk.WindowStyle = 1
$lnk.Save()

Write-Host "K${i}sayol haz${i}r: $lnkPath -> $target"
