@echo off
title Chatterbox ses sunucusu - Tufanbeyli Video Studyosu
cd /d "%~dp0"
echo.
echo  Chatterbox ses sunucusu (panel icin): http://127.0.0.1:3901
echo  Referans sesler: %~dp0sesler
echo  Bu pencere acik kaldikca panel Chatterbox ile seslendirir.
echo.
".venv\Scripts\python.exe" tufanbeyli_tts_server.py
echo.
echo  Sunucu kapandi. Hata varsa yukariya bakin.
pause
