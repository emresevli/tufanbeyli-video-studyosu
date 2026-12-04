@echo off
setlocal EnableExtensions
title Tufanbeyli Video Studyosu - Kurulum
cd /d "%~dp0"
chcp 65001 >nul

if not exist "%~dp0package.json" (
  echo.
  echo  [HATA] Bu dosya program klasorunde degil ya da zipin icinden calisiyor.
  echo  Zipe sag tiklayip "Tumunu ayikla" deyin, cikan klasordeki KUR.cmd'yi calistirin.
  echo.
  pause
  exit /b 1
)

echo.
echo  Tufanbeyli Video Studyosu kurulumu basliyor.
echo  Eksik programlar (Node.js, Git, FFmpeg, Chrome, uv) winget ile kurulur,
echo  ses araclari (Chatterbox, Seed-VC) "araclar" klasorune indirilir.
echo  Internet gerekir. Ilk kurulum ses araclariyla birlikte 30-60 dakika surebilir.
echo  Yarida kalirsa KUR.cmd'yi yeniden calistirin: biten adimlar atlanir.
echo.
echo  Secenekler:  KUR.cmd -SadeceKontrol      (hicbir sey kurmaz, durumu yazar)
echo               KUR.cmd -EksikleriTamamla   (var olan kurulumda yalniz eksikler)
echo               KUR.cmd -SesAraclariniAtla  (yalniz panel)
echo.

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\kur.ps1" %*
set "KOD=%ERRORLEVEL%"
echo.
if "%KOD%"=="0" (
  echo  Islem bitti. Programi acmak icin BASLAT.cmd'ye cift tiklayin.
) else (
  echo  Bazi adimlar tamamlanamadi. Yukaridaki ozete bakin, sorunu giderip KUR.cmd'yi yeniden calistirin.
)
echo.
if not defined TUFANBEYLI_NO_PAUSE pause
exit /b %KOD%
