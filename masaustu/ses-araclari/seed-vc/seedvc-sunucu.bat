@echo off
title Seed-VC aksan duzeltme sunucusu - Tufanbeyli Video Studyosu
cd /d "%~dp0"
echo.
echo  Seed-VC aksan duzeltme sunucusu (panel icin): http://127.0.0.1:3902
echo  Bu pencere acik kaldikca panel "Aksan duzeltme" ile seslendirir.
echo  Sunucu kapanir ya da takilirsa kendiliginden yeniden acilir (kayit: sunucu.log).
echo.
set /a DENEME=0
:bas
".venv\Scripts\python.exe" tufanbeyli_seedvc_server.py
set /a DENEME+=1
echo.
echo  Sunucu kapandi (cikis kodu %ERRORLEVEL%, %DENEME%. kez). 5 sn sonra yeniden aciliyor...
if %DENEME% GEQ 10 goto dur
timeout /t 5 /nobreak >nul
goto bas
:dur
echo  10 kez ust uste kapandi; yukaridaki hataya bakin.
pause
