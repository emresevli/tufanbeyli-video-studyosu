@echo off
setlocal EnableExtensions
title Tufanbeyli Video Studyosu - Emre Tufanbeyli
cd /d "%~dp0"
if not defined PORT set "PORT=3333"
set "NEXT_TELEMETRY_DISABLED=1"

echo.
echo  Tufanbeyli Video Studyosu baslatiliyor... (Emre Tufanbeyli - The Sunrise Lands)
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo  [HATA] Node.js bulunamadi.
  echo  Node.js 22 veya ustunu kurun: https://nodejs.org  ^(LTS surumu^)
  echo  Kurduktan sonra bu dosyayi yeniden calistirin.
  echo.
  pause
  exit /b 1
)
node -e "process.exit(Number(process.versions.node.split('.')[0])>=22?0:1)"
if errorlevel 1 (
  echo  [HATA] Node.js surumu eski. En az 22 gerekli: https://nodejs.org
  node -v
  echo.
  pause
  exit /b 1
)

where ffmpeg >nul 2>nul
if errorlevel 1 (
  echo  [UYARI] FFmpeg bulunamadi. Final videoyu birlestirmek icin gerekli.
  echo          Kurmak icin PowerShell'de: winget install Gyan.FFmpeg
  echo          Kurduktan sonra bu pencereyi kapatip BASLAT.cmd'yi yeniden calistirin.
  echo.
)

rem Ses araclari: once bu klasordeki araclar\, yoksa kullanici klasoru (tasinabilir kurulum)
set "CHATTERBOX_BAT=%~dp0araclar\chatterbox-tts-ui\chatterbox-sunucu.bat"
if not exist "%CHATTERBOX_BAT%" set "CHATTERBOX_BAT=%USERPROFILE%\chatterbox-tts-ui\chatterbox-sunucu.bat"
set "SEEDVC_BAT=%~dp0araclar\seed-vc\seedvc-sunucu.bat"
if not exist "%SEEDVC_BAT%" set "SEEDVC_BAT=%USERPROFILE%\seed-vc\seedvc-sunucu.bat"

rem Seed-VC aksan duzeltme sunucusu (3902) kapaliysa ayri pencerede ac
netstat -ano | findstr /r /c:":3902 .*LISTENING" >nul
if errorlevel 1 if exist "%SEEDVC_BAT%" (
  echo  Seed-VC aksan duzeltme sunucusu aciliyor ^(ayri pencere^)...
  start "Seed-VC aksan duzeltme" /min cmd /c ""%SEEDVC_BAT%""
)

rem Chatterbox ses sunucusu (3901) kapaliysa ayri pencerede (simge durumunda) ac
netstat -ano | findstr /r /c:":3901 .*LISTENING" >nul
if errorlevel 1 if exist "%CHATTERBOX_BAT%" (
  powershell -NoProfile -Command "if(Get-CimInstance Win32_Process -Filter \"Name like 'python%%'\" | Where-Object { $_.CommandLine -match 'launch_app|main\.py' }){exit 1}" >nul 2>nul
  if errorlevel 1 (
    echo  [UYARI] Chatterbox arayuzu acik. Ses sunucusu bellek yetmedigi icin acilmadi.
    echo          Arayuzu kapatip masaustundeki "Chatterbox ses sunucusu" kisayolunu acin.
    echo.
  ) else (
    echo  Chatterbox ses sunucusu aciliyor ^(ayri pencere^)...
    start "Chatterbox ses sunucusu" /min cmd /c ""%CHATTERBOX_BAT%""
  )
)

rem Program zaten aciksa yalnizca paneli ac
netstat -ano | findstr /r /c:":%PORT% .*LISTENING" >nul
if not errorlevel 1 (
  echo  Program zaten calisiyor. Panel aciliyor: http://localhost:%PORT%
  if not defined TUFANBEYLI_NO_BROWSER start "" "http://localhost:%PORT%"
  timeout /t 3 >nul
  exit /b 0
)

if not exist "node_modules\next\package.json" (
  echo  Ilk kurulum: kutuphaneler indiriliyor ^(internet gerekir, 1-2 dakika^)...
  call npm install --no-audit --no-fund
  if errorlevel 1 goto fail
)

node scripts\ensure-env.cjs
echo  Veritabani hazirlaniyor...
call "node_modules\.bin\prisma.cmd" migrate deploy >nul
if errorlevel 1 goto fail

if not exist ".next\BUILD_ID" (
  echo  Ilk acilis hazirligi yapiliyor ^(1-2 dakika, yalnizca bir kez^)...
  call "node_modules\.bin\next.cmd" build >nul
  if errorlevel 1 goto fail
)

echo.
node scripts\panel-info.cjs --show
echo.
echo  Bu pencere acik kaldikca program calisir. Kapatmak icin pencereyi kapatin.
echo.
if not defined TUFANBEYLI_NO_BROWSER start "" powershell -NoProfile -WindowStyle Hidden -Command "for($i=0;$i -lt 90;$i++){try{Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 'http://localhost:%PORT%/api/auth/status' | Out-Null; Start-Process 'http://localhost:%PORT%'; break}catch{Start-Sleep -Seconds 1}}"
rem Ag erisimi: data\ag-erisimi.json {"lan":true} ise ev agina acik (0.0.0.0), degilse yalniz bu PC
set "PANEL_HOST=127.0.0.1"
for /f "usebackq delims=" %%h in (`node scripts\panel-info.cjs --host`) do set "PANEL_HOST=%%h"
call "node_modules\.bin\next.cmd" start -H %PANEL_HOST% -p %PORT%
if errorlevel 1 goto fail
exit /b 0

:fail
echo.
echo  [HATA] Baslatma basarisiz. Yukaridaki mesaji kontrol edin.
echo  Yardim: README.md ve programdaki Kullanim Rehberi ^> Sorun giderme.
echo.
pause
exit /b 1
