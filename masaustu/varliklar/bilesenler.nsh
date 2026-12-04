; Otomatik üretildi: masaustu/kurulum/bilesen-paketle.cjs (elle değiştirme)
!macro customInstall
  SetOutPath "$INSTDIR"
  ; FFmpeg 9.0.2 (ffmpeg.exe, ffprobe.exe)
  IfFileExists "$LOCALAPPDATA\TufanbeyliStudyo\bilesenler\ffmpeg-9.0.2-1\.tamam" tb_ffmpeg_son 0
  IfFileExists "$EXEDIR\bilesen-ffmpeg-9.0.2-1.7z.001" 0 tb_ffmpeg_son
  StrCpy $R1 "$LOCALAPPDATA\TufanbeyliStudyo\bilesenler\ffmpeg-9.0.2-1"
  IfFileExists "$LOCALAPPDATA\TufanbeyliStudyo\bilesenler\ffmpeg-9.0.2-1\*.*" 0 +2
    StrCpy $R1 "$LOCALAPPDATA\TufanbeyliStudyo\bilesenler\ffmpeg-9.0.2-1.acilis"
  DetailPrint "Ses bileşeni açılıyor: FFmpeg 9.0.2 (ffmpeg.exe, ffprobe.exe) (birkaç dakika sürebilir)..."
  RMDir /r "$LOCALAPPDATA\TufanbeyliStudyo\bilesenler\ffmpeg-9.0.2-1.acilis"
  CreateDirectory "$R1"
  nsExec::ExecToLog '"$INSTDIR\resources\7za.exe" x "$EXEDIR\bilesen-ffmpeg-9.0.2-1.7z.001" -o"$R1" -y -bso0 -bsp0'
  Pop $R0
  StrCmp $R0 "0" 0 tb_ffmpeg_hata
  FileOpen $R2 "$R1\.tamam" w
  FileWrite $R2 "9.0.2-1"
  FileClose $R2
  DetailPrint "Ses bileşeni hazır: ffmpeg-9.0.2-1"
  Goto tb_ffmpeg_son
  tb_ffmpeg_hata:
    DetailPrint "Ses bileşeni açılamadı (kod $R0). Uygulama ilk açılışta yeniden dener."
  tb_ffmpeg_son:
  ; Python 3.11 + PyTorch 2.6 (CUDA 12.6) + Chatterbox + Seed-VC sunucuları
  IfFileExists "$LOCALAPPDATA\TufanbeyliStudyo\bilesenler\python-py311-cu126-1\.tamam" tb_python_son 0
  IfFileExists "$EXEDIR\bilesen-python-py311-cu126-1.7z.001" 0 tb_python_son
  StrCpy $R1 "$LOCALAPPDATA\TufanbeyliStudyo\bilesenler\python-py311-cu126-1"
  IfFileExists "$LOCALAPPDATA\TufanbeyliStudyo\bilesenler\python-py311-cu126-1\*.*" 0 +2
    StrCpy $R1 "$LOCALAPPDATA\TufanbeyliStudyo\bilesenler\python-py311-cu126-1.acilis"
  DetailPrint "Ses bileşeni açılıyor: Python 3.11 + PyTorch 2.6 (CUDA 12.6) + Chatterbox + Seed-VC sunucuları (birkaç dakika sürebilir)..."
  RMDir /r "$LOCALAPPDATA\TufanbeyliStudyo\bilesenler\python-py311-cu126-1.acilis"
  CreateDirectory "$R1"
  nsExec::ExecToLog '"$INSTDIR\resources\7za.exe" x "$EXEDIR\bilesen-python-py311-cu126-1.7z.001" -o"$R1" -y -bso0 -bsp0'
  Pop $R0
  StrCmp $R0 "0" 0 tb_python_hata
  FileOpen $R2 "$R1\.tamam" w
  FileWrite $R2 "py311-cu126-1"
  FileClose $R2
  DetailPrint "Ses bileşeni hazır: python-py311-cu126-1"
  Goto tb_python_son
  tb_python_hata:
    DetailPrint "Ses bileşeni açılamadı (kod $R0). Uygulama ilk açılışta yeniden dener."
  tb_python_son:
  ; Türkçe telaffuz denetimi: faster-whisper 1.2.1 + small modeli (CPU)
  IfFileExists "$LOCALAPPDATA\TufanbeyliStudyo\bilesenler\whisper-fw-small-1\.tamam" tb_whisper_son 0
  IfFileExists "$EXEDIR\bilesen-whisper-fw-small-1.7z.001" 0 tb_whisper_son
  StrCpy $R1 "$LOCALAPPDATA\TufanbeyliStudyo\bilesenler\whisper-fw-small-1"
  IfFileExists "$LOCALAPPDATA\TufanbeyliStudyo\bilesenler\whisper-fw-small-1\*.*" 0 +2
    StrCpy $R1 "$LOCALAPPDATA\TufanbeyliStudyo\bilesenler\whisper-fw-small-1.acilis"
  DetailPrint "Ses bileşeni açılıyor: Türkçe telaffuz denetimi: faster-whisper 1.2.1 + small modeli (CPU) (birkaç dakika sürebilir)..."
  RMDir /r "$LOCALAPPDATA\TufanbeyliStudyo\bilesenler\whisper-fw-small-1.acilis"
  CreateDirectory "$R1"
  nsExec::ExecToLog '"$INSTDIR\resources\7za.exe" x "$EXEDIR\bilesen-whisper-fw-small-1.7z.001" -o"$R1" -y -bso0 -bsp0'
  Pop $R0
  StrCmp $R0 "0" 0 tb_whisper_hata
  FileOpen $R2 "$R1\.tamam" w
  FileWrite $R2 "fw-small-1"
  FileClose $R2
  DetailPrint "Ses bileşeni hazır: whisper-fw-small-1"
  Goto tb_whisper_son
  tb_whisper_hata:
    DetailPrint "Ses bileşeni açılamadı (kod $R0). Uygulama ilk açılışta yeniden dener."
  tb_whisper_son:
  ; Ses modelleri (çevrimdışı paket)
  IfFileExists "$LOCALAPPDATA\TufanbeyliStudyo\modeller\.tamam-chatterbox-1" 0 tb_modeller_ac
  IfFileExists "$LOCALAPPDATA\TufanbeyliStudyo\modeller\.tamam-seedvc-1" 0 tb_modeller_ac
  Goto tb_modeller_son
  tb_modeller_ac:
  IfFileExists "$EXEDIR\modeller-1.7z.001" 0 tb_modeller_son
  DetailPrint "Ses modelleri açılıyor (yaklaşık 5,4 GB, birkaç dakika sürebilir)..."
  CreateDirectory "$LOCALAPPDATA\TufanbeyliStudyo"
  nsExec::ExecToLog '"$INSTDIR\resources\7za.exe" x "$EXEDIR\modeller-1.7z.001" -o"$LOCALAPPDATA\TufanbeyliStudyo" -y -bso0 -bsp0'
  Pop $R0
  StrCmp $R0 "0" 0 tb_modeller_hata
  FileOpen $R2 "$LOCALAPPDATA\TufanbeyliStudyo\modeller\.tamam-chatterbox-1" w
  FileWrite $R2 "kurulum"
  FileClose $R2
  FileOpen $R2 "$LOCALAPPDATA\TufanbeyliStudyo\modeller\.tamam-seedvc-1" w
  FileWrite $R2 "kurulum"
  FileClose $R2
  DetailPrint "Ses modelleri hazır"
  Goto tb_modeller_son
  tb_modeller_hata:
    DetailPrint "Ses modelleri açılamadı (kod $R0). Kurulum sihirbazı ilk açılışta indirir."
  tb_modeller_son:
!macroend
