; Extra steps for the Windows installer (used through tauri.conf.json > bundle > windows > nsis > installerHooks).
;
; Flash Video needs FFmpeg. The installer makes sure this PC has it: at the end of the installation it runs
; "flash-video.exe --install-ffmpeg", which does nothing if FFmpeg is already on the PC, and otherwise downloads
; it into an "ffmpeg" folder inside the install folder (checked against the publisher's checksum). If that fails
; (for example no internet), the installation still finishes, and the app offers the download when it starts.

!macro NSIS_HOOK_PREINSTALL
  ; Make the "space required" number on the folder page the real total (the program is small, FFmpeg is not).
  AddSize 216000
!macroend

!macro NSIS_HOOK_POSTINSTALL
  DetailPrint "Checking for FFmpeg..."
  nsExec::ExecToLog '"$INSTDIR\${MAINBINARYNAME}.exe" --install-ffmpeg'
  Pop $0
  ${If} $0 != 0
    DetailPrint "FFmpeg could not be downloaded now. Flash Video will offer to download it when it starts."
  ${EndIf}

  ; The size Windows lists for the app (Settings > Apps) was measured before FFmpeg arrived: measure again.
  ${GetSize} "$INSTDIR" "/M=*.* /S=0K /G=1" $0 $1 $2
  IntFmt $0 "0x%08X" $0
  WriteRegDWORD SHCTX "${UNINSTKEY}" "EstimatedSize" "$0"
!macroend

; Files the app creates later were not installed by this installer, so the normal uninstall would leave them behind:
;   ffmpeg   the downloaded FFmpeg
;   data     the app's own saved data (settings and the web view's profile)
; Remove both when the app is uninstalled, but not when it is only being updated (no repeat download, settings kept).
!macro NSIS_HOOK_PREUNINSTALL
  ${If} $UpdateMode <> 1
    RMDir /r "$INSTDIR\ffmpeg"
    RMDir /r "$INSTDIR\data"
  ${EndIf}
!macroend
