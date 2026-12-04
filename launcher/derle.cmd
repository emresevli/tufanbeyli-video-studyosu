@echo off
setlocal EnableExtensions
rem Tufanbeyli Video Studyosu baslaticisini (exe) yeniden derler.
rem Cikti: uygulama klasorunde "Tufanbeyli Video Studyosu.exe" (u yerine Turkce u-umlaut)
rem Gerekli: Windows'taki .NET Framework 4 derleyicisi (csc.exe) ve brand\app-logo\tufanbeyli.ico
rem Logo degistiyse once: node scripts\build-logo.cjs

cd /d "%~dp0.."
set "CSC=%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if not exist "%CSC%" set "CSC=%WINDIR%\Microsoft.NET\Framework\v4.0.30319\csc.exe"
if not exist "%CSC%" (
  echo  [HATA] csc.exe bulunamadi ^(.NET Framework 4^).
  exit /b 1
)
if not exist "brand\app-logo\tufanbeyli.ico" (
  echo  [HATA] brand\app-logo\tufanbeyli.ico yok. Once: node scripts\build-logo.cjs
  exit /b 1
)

"%CSC%" /nologo /codepage:65001 /optimize+ /platform:anycpu /target:winexe /win32icon:"brand\app-logo\tufanbeyli.ico" /out:"launcher\TufanbeyliStudyo.exe" "launcher\TufanbeyliStudyo.cs"
if errorlevel 1 (
  echo  [HATA] Derleme basarisiz.
  exit /b 1
)

rem Turkce karakterli ad bu dosyada yazilmaz (cmd kod sayfasi sorunu); PowerShell [char]0xFC ile kurar.
powershell -NoProfile -ExecutionPolicy Bypass -Command "$n = 'Tufanbeyli Video St' + [char]0xFC + 'dyosu.exe'; Move-Item -Force -LiteralPath 'launcher\TufanbeyliStudyo.exe' -Destination (Join-Path (Get-Location) $n); Write-Host (' Hazir: ' + $n)"
if errorlevel 1 (
  echo  [HATA] Exe tasinamadi ^(program acik olabilir^).
  exit /b 1
)
exit /b 0
