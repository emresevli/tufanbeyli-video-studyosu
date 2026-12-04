; Tufanbeyli Video Stüdyosu - NSIS ekleri (electron-builder "nsis.include")
; Kurarken: Setup.exe'nin yanındaki ses bileşeni parçaları açılır (bilesenler.nsh, kurulum/bilesen-paketle.cjs üretir).
; Kaldırırken kullanıcı verisi (projeler, veritabanı, ayarlar, ses araçları) SORULMADAN silinmez.
!include "${BUILD_RESOURCES_DIR}\bilesenler.nsh"
!macro customUnInstall
  ${ifNot} ${isUpdated}
    MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Kullanıcı verileri de silinsin mi?$\r$\n$\r$\nProjeler, veritabanı, ayarlar, günlükler ve ses araçları:$\r$\n$LOCALAPPDATA\TufanbeyliStudyo$\r$\n$\r$\nHayır derseniz bu klasör kalır; yeniden kurunca aynen kullanılır." /SD IDNO IDNO tufanbeyli_veri_kalsin
      RMDir /r "$LOCALAPPDATA\TufanbeyliStudyo"
      RMDir /r "$APPDATA\Tufanbeyli Video Stüdyosu"
    tufanbeyli_veri_kalsin:
  ${endIf}
!macroend
