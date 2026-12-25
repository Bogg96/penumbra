Unicode true
!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "x64.nsh"
!include "WinVer.nsh"
!include "FileFunc.nsh"
!define APP "Penumbra"
!ifndef VER
  !define VER "0.0.0"
!endif
Var Updating
Var Bar ; our own progress bar, which follows the amount unpacked
Var Text ; our own line above it
Var Auto ; 1 when Penumbra itself started this to update
!define UNKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP}"
Name "${APP}"
OutFile "${OUT}"
InstallDir "$LOCALAPPDATA\Programs\${APP}"
InstallDirRegKey HKCU "Software\${APP}" "InstallDir"
RequestExecutionLevel user
SetCompressor /SOLID lzma
SetCompressorDictSize 64
BrandingText "${APP} ${VER}"
VIProductVersion "${VER}.0"
VIAddVersionKey "ProductName" "${APP}"
VIAddVersionKey "FileDescription" "${APP} setup"
VIAddVersionKey "FileVersion" "${VER}"
VIAddVersionKey "ProductVersion" "${VER}"
VIAddVersionKey "CompanyName" "Bogg"
VIAddVersionKey "LegalCopyright" ""
!define MUI_ICON "ui/icon.ico"
!define MUI_UNICON "ui/icon.ico"
!define MUI_HEADERIMAGE
!define MUI_ABORTWARNING
!define MUI_WELCOMEFINISHPAGE_BITMAP "build/side.bmp"
!define MUI_UNWELCOMEFINISHPAGE_BITMAP "build/side.bmp"
!define MUI_HEADERIMAGE_BITMAP "build/head.bmp"
!define MUI_HEADERIMAGE_RIGHT
!define MUI_WELCOMEPAGE_TITLE "Install Penumbra"
!define MUI_WELCOMEPAGE_TEXT "A video player with real HDR, AI sharpening, a file browser, automatic subtitles and torrent streaming.$\r$\n$\r$\nIt installs for your Windows account only and does not touch mpv or any other player.$\r$\n$\r$\nClick Next to continue."
!define MUI_FINISHPAGE_TITLE "Penumbra is installed"
!define MUI_FINISHPAGE_TEXT "One step is left if you want films to open here on double-click: Windows asks you to confirm the default player yourself.$\r$\n$\r$\nLeave the second box ticked, then press Set default at the top of the page that opens."
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_TEXT "Start Penumbra"
!define MUI_FINISHPAGE_RUN_FUNCTION RunApp
!define MUI_FINISHPAGE_SHOWREADME ""
!define MUI_FINISHPAGE_SHOWREADME_TEXT "Open Windows settings to make it the default player"
!define MUI_FINISHPAGE_SHOWREADME_FUNCTION OpenDefaults
!define MUI_PAGE_CUSTOMFUNCTION_PRE NotInUpdate
!insertmacro MUI_PAGE_WELCOME
!define MUI_PAGE_CUSTOMFUNCTION_PRE NotInUpdate
!insertmacro MUI_PAGE_DIRECTORY
!define MUI_COMPONENTSPAGE_NODESC
!define MUI_PAGE_CUSTOMFUNCTION_PRE NotInUpdate
!insertmacro MUI_PAGE_COMPONENTS
!define MUI_PAGE_CUSTOMFUNCTION_SHOW UpdateWindow
!insertmacro MUI_PAGE_INSTFILES
!define MUI_PAGE_CUSTOMFUNCTION_PRE NotInUpdate
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_COMPONENTS
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "Penumbra needs 64-bit Windows 10 or 11." /SD IDOK
    Abort
  ${EndIf}
  ${IfNot} ${AtLeastWin10}
    MessageBox MB_ICONSTOP "Penumbra needs Windows 10 or 11." /SD IDOK
    Abort
  ${EndIf}
  SetRegView 64
  ; /RUN comes from the Update button. Older versions also ask for a silent update, which left people with nothing to look at.
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "/RUN" $R1
  ${IfNot} ${Errors}
    StrCpy $Auto 1
    System::Call 'kernel32::CreateMutex(p 0, i 0, t "PenumbraUpdate") p .r1 ?e'
    Pop $0
    ${If} $0 = 183 ; an update is already running
      Abort
    ${EndIf}
    SetSilent normal
    SetAutoClose true
  ${EndIf}
FunctionEnd
Function NotInUpdate
  ${If} $Auto == 1
    Abort
  ${EndIf}
FunctionEnd
; Only a title, a bar and one line of text. Nothing to press.
Function UpdateWindow
  ${If} $Auto == 1
    SendMessage $HWNDPARENT ${WM_SETTEXT} 0 "STR:Updating Penumbra"
    !insertmacro MUI_HEADER_TEXT "Updating to ${VER}" "Penumbra opens by itself when it is ready."
    GetDlgItem $0 $HWNDPARENT 1
    ShowWindow $0 0
    GetDlgItem $0 $HWNDPARENT 2
    ShowWindow $0 0
    GetDlgItem $0 $HWNDPARENT 3
    ShowWindow $0 0
    FindWindow $1 "#32770" "" $HWNDPARENT
    GetDlgItem $0 $1 1027
    ShowWindow $0 0
    ; the bar of the installer counts files, so it would stand still during the big ones
    GetDlgItem $0 $1 1004
    ShowWindow $0 0
    System::Call '*(i, i, i, i) p .R1'
    System::Call 'user32::GetWindowRect(p $0, p R1)'
    System::Call 'user32::MapWindowPoints(p 0, p $1, p R1, i 2)'
    System::Call '*$R1(i .R2, i .R3, i .R4, i .R5)'
    IntOp $R4 $R4 - $R2
    IntOp $R5 $R5 - $R3
    System::Call 'user32::CreateWindowEx(i 0, t "msctls_progress32", t "", i 0x50000001, i R2, i R3, i R4, i R5, p $1, p 0, p 0, p 0) p .s'
    Pop $Bar
    SendMessage $Bar 1030 0 1000 ; PBM_SETRANGE32
    ; the line of the installer shows file names, so it makes way for plain words
    GetDlgItem $0 $1 1006
    ShowWindow $0 0
    SendMessage $0 ${WM_GETFONT} 0 0 $R9
    System::Call 'user32::GetWindowRect(p $0, p R1)'
    System::Call 'user32::MapWindowPoints(p 0, p $1, p R1, i 2)'
    System::Call '*$R1(i .R2, i .R3, i .R6, i .R7)'
    IntOp $R7 $R7 - $R3
    System::Call 'user32::CreateWindowEx(i 0, t "static", t "Unpacking the new version", i 0x50000000, i R2, i R3, i R4, i R7, p $1, p 0, p 0, p 0) p .s'
    Pop $Text
    SendMessage $Text ${WM_SETFONT} $R9 1
    ; and the window only needs to be as high as the bar
    GetDlgItem $0 $HWNDPARENT 1028
    ShowWindow $0 0
    GetDlgItem $0 $HWNDPARENT 1256
    ShowWindow $0 0
    GetDlgItem $0 $HWNDPARENT 1035
    ShowWindow $0 0
    System::Call 'user32::GetWindowRect(p $Bar, p R1)'
    System::Call '*$R1(i, i, i, i .R6)'
    System::Call 'user32::GetWindowRect(p $HWNDPARENT, p R1)'
    System::Call '*$R1(i .R2, i .R3, i .R4, i .R7)'
    System::Free $R1
    IntOp $R4 $R4 - $R2
    IntOp $R8 $R5 * 2
    IntOp $R6 $R6 + $R8
    IntOp $R8 $R6 - $R3 ; new height
    IntOp $R7 $R7 - $R6
    IntOp $R7 $R7 / 2
    IntOp $R3 $R3 + $R7
    System::Call 'user32::SetWindowPos(p $HWNDPARENT, p -1, i R2, i R3, i R4, i R8, i 0x40)' ; stays on top, so it is not lost behind Penumbra
    BringToFront
    ; Penumbra waits for this before it closes, so that there is always something on the screen
    CreateDirectory "$TEMP\penumbra-update"
    FileOpen $0 "$TEMP\penumbra-update\window" w
    FileClose $0
  ${EndIf}
FunctionEnd
Function un.onInit
  SetRegView 64
FunctionEnd
Function RunApp
  Exec '"$INSTDIR\Penumbra.exe"'
FunctionEnd
Function OpenDefaults
  ExecShell "open" "ms-settings:defaultapps?registeredAppUser=Penumbra"
FunctionEnd

; New files are unpacked beside the old ones, so Penumbra keeps working until everything is there. Then each old file
; is moved away and the new one takes its place, which takes a moment.
Function Swap
  RMDir /r "$INSTDIR\old"
  CreateDirectory "$INSTDIR\old"
  StrCpy $3 0 ; tries
  FindFirst $0 $1 "$INSTDIR\new\*"
  ${DoWhile} $1 != ""
    ${If} $1 != "."
    ${AndIf} $1 != ".."
      again:
      ClearErrors
      ${If} ${FileExists} "$INSTDIR\$1"
        Rename "$INSTDIR\$1" "$INSTDIR\old\$1"
      ${EndIf}
      ${IfNot} ${Errors}
        Rename "$INSTDIR\new\$1" "$INSTDIR\$1"
      ${EndIf}
      ${If} ${Errors}
        ; still in use: the player engine can need a moment to close
        IntOp $3 $3 + 1
        ${If} $3 < 40
          Sleep 300
          Goto again
        ${EndIf}
        MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "Penumbra is still open, so it cannot be updated yet. Close it, then press Retry." /SD IDCANCEL IDRETRY more
        FindClose $0
        Abort "The update was stopped. Penumbra stays as it was."
        more:
        StrCpy $3 0
        Goto again
      ${EndIf}
    ${EndIf}
    FindNext $0 $1
  ${Loop}
  FindClose $0
  RMDir /r "$INSTDIR\new"
FunctionEnd

!macro CloseApp
  ; ask a running copy to close, so its files can be replaced
  nsExec::Exec 'taskkill /IM Penumbra.exe'
  Pop $0
  ${If} $0 == 0
    Sleep 2500
    nsExec::Exec 'taskkill /F /T /IM Penumbra.exe'
    Pop $0
    Sleep 500
  ${EndIf}
!macroend

; one file type: appears in "Open with" and in Default apps, never taken over silently
!macro Assoc EXT
  WriteRegStr HKCU "Software\Classes\.${EXT}\OpenWithProgids" "Penumbra.Video" ""
  WriteRegStr HKCU "Software\Penumbra\Capabilities\FileAssociations" ".${EXT}" "Penumbra.Video"
  WriteRegStr HKCU "Software\Classes\Applications\Penumbra.exe\SupportedTypes" ".${EXT}" ""
!macroend
!macro UnAssoc EXT
  DeleteRegValue HKCU "Software\Classes\.${EXT}\OpenWithProgids" "Penumbra.Video"
!macroend
!macro EachExt M
  !insertmacro ${M} mkv
  !insertmacro ${M} mp4
  !insertmacro ${M} m4v
  !insertmacro ${M} avi
  !insertmacro ${M} mov
  !insertmacro ${M} wmv
  !insertmacro ${M} flv
  !insertmacro ${M} webm
  !insertmacro ${M} ts
  !insertmacro ${M} m2ts
  !insertmacro ${M} mts
  !insertmacro ${M} mpg
  !insertmacro ${M} mpeg
  !insertmacro ${M} vob
  !insertmacro ${M} ogv
  !insertmacro ${M} ogm
  !insertmacro ${M} 3gp
  !insertmacro ${M} divx
  !insertmacro ${M} asf
  !insertmacro ${M} rm
  !insertmacro ${M} rmvb
  !insertmacro ${M} f4v
  !insertmacro ${M} hevc
  !insertmacro ${M} mk3d
!macroend

Section "Penumbra" SecMain
  SectionIn RO
  SetRegView 64
  ${If} ${FileExists} "$INSTDIR\Penumbra.exe"
    StrCpy $Updating 1
  ${EndIf}
  RMDir /r "$INSTDIR\new"
  SetDetailsPrint textonly
  DetailPrint "Unpacking the new version"
  SendMessage $Text ${WM_SETTEXT} 0 "STR:Unpacking the new version"
  SetDetailsPrint none
  ${If} $Auto == 1
    InitPluginsDir
    File "/oname=$PLUGINSDIR\bar.exe" "${SRC}/resources/bin/hdrctl.exe"
    ExecShell "" "$PLUGINSDIR\bar.exe" 'progress $Bar ${KB}' SW_HIDE
  ${EndIf}
  SetOutPath "$INSTDIR\new"
  File /r "${SRC}/*"
  SetOutPath "$INSTDIR"
  SetDetailsPrint textonly
  DetailPrint "Putting it in place"
  SendMessage $Text ${WM_SETTEXT} 0 "STR:Putting it in place"
  SetDetailsPrint none
  !insertmacro CloseApp
  Call Swap
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "Software\Penumbra" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${UNKEY}" "DisplayName" "Penumbra"
  WriteRegStr HKCU "${UNKEY}" "DisplayVersion" "${VER}"
  WriteRegStr HKCU "${UNKEY}" "Publisher" "Bogg"
  WriteRegStr HKCU "${UNKEY}" "DisplayIcon" "$INSTDIR\Penumbra.exe"
  WriteRegStr HKCU "${UNKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNKEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${UNKEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${UNKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNKEY}" "NoRepair" 1
  WriteRegDWORD HKCU "${UNKEY}" "EstimatedSize" ${KB}
  ; what Windows needs to offer Penumbra as a player
  WriteRegStr HKCU "Software\Classes\Penumbra.Video" "" "Video"
  WriteRegStr HKCU "Software\Classes\Penumbra.Video" "FriendlyTypeName" "Video"
  WriteRegStr HKCU "Software\Classes\Penumbra.Video\DefaultIcon" "" "$INSTDIR\Penumbra.exe,0"
  WriteRegStr HKCU "Software\Classes\Penumbra.Video\shell\open" "FriendlyAppName" "Penumbra"
  WriteRegStr HKCU "Software\Classes\Penumbra.Video\shell\open\command" "" '"$INSTDIR\Penumbra.exe" "%1"'
  WriteRegStr HKCU "Software\Classes\Applications\Penumbra.exe" "FriendlyAppName" "Penumbra"
  WriteRegStr HKCU "Software\Classes\Applications\Penumbra.exe\shell\open\command" "" '"$INSTDIR\Penumbra.exe" "%1"'
  WriteRegStr HKCU "Software\Penumbra\Capabilities" "ApplicationName" "Penumbra"
  WriteRegStr HKCU "Software\Penumbra\Capabilities" "ApplicationDescription" "Video player with HDR, AI sharpening, subtitles and torrent streaming"
  WriteRegStr HKCU "Software\Penumbra\Capabilities" "ApplicationIcon" "$INSTDIR\Penumbra.exe,0"
  WriteRegStr HKCU "Software\RegisteredApplications" "Penumbra" "Software\Penumbra\Capabilities"
  WriteRegStr HKCU "Software\Classes\.torrent\OpenWithProgids" "Penumbra.Torrent" ""
  WriteRegStr HKCU "Software\Classes\Penumbra.Torrent" "" "Torrent"
  WriteRegStr HKCU "Software\Classes\Penumbra.Torrent\shell\open" "FriendlyAppName" "Penumbra"
  WriteRegStr HKCU "Software\Classes\Penumbra.Torrent\shell\open\command" "" '"$INSTDIR\Penumbra.exe" "%1"'
  !insertmacro EachExt Assoc
  WriteRegStr HKCU "Software\Classes\Directory\shell\Penumbra" "" "Play in Penumbra"
  WriteRegStr HKCU "Software\Classes\Directory\shell\Penumbra" "Icon" "$INSTDIR\Penumbra.exe,0"
  WriteRegStr HKCU "Software\Classes\Directory\shell\Penumbra\command" "" '"$INSTDIR\Penumbra.exe" "%1"'
  CreateShortCut "$SMPROGRAMS\Penumbra.lnk" "$INSTDIR\Penumbra.exe"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
SectionEnd
Section "Desktop shortcut" SecDesk
  ; an update does not bring back a shortcut you deleted
  ${If} $Auto == 1
  ${AndIf} $Updating == 1
  ${AndIfNot} ${FileExists} "$DESKTOP\Penumbra.lnk"
    Return
  ${EndIf}
  CreateShortCut "$DESKTOP\Penumbra.lnk" "$INSTDIR\Penumbra.exe"
SectionEnd
; an update opens Penumbra again and stays on the screen until its window is there
Section "-Start"
  ${If} $Auto == 1
    SetDetailsPrint textonly
    DetailPrint "Starting Penumbra"
    SendMessage $Text ${WM_SETTEXT} 0 "STR:Starting Penumbra"
    SetDetailsPrint none
    SendMessage $Bar 1026 970 0
    SetOutPath "$INSTDIR"
    Exec '"$INSTDIR\Penumbra.exe" --updated'
    StrCpy $1 0
    ${Do}
      Sleep 200
      IntOp $1 $1 + 1
      FindWindow $0 "Chrome_WidgetWin_1" "Penumbra"
      ${If} $1 > 60
        ${ExitDo}
      ${EndIf}
    ${LoopUntil} $0 <> 0
    SendMessage $Bar 1026 1000 0
    Sleep 500
  ${EndIf}
  RMDir /r "$INSTDIR\old" ; the previous version, once nobody waits for it
SectionEnd

Section "un.Penumbra"
  SectionIn RO
  SetRegView 64
  !insertmacro CloseApp
  Delete "$SMPROGRAMS\Penumbra.lnk"
  Delete "$DESKTOP\Penumbra.lnk"
  ; only what this installer put there
  RMDir /r "$INSTDIR\new"
  RMDir /r "$INSTDIR\old"
  RMDir /r "$INSTDIR\resources"
  RMDir /r "$INSTDIR\locales"
  Delete "$INSTDIR\*.dll"
  Delete "$INSTDIR\*.pak"
  Delete "$INSTDIR\*.bin"
  Delete "$INSTDIR\*.dat"
  Delete "$INSTDIR\*.json"
  Delete "$INSTDIR\LICENSE"
  Delete "$INSTDIR\LICENSE*.*"
  Delete "$INSTDIR\Penumbra.exe"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  !insertmacro EachExt UnAssoc
  DeleteRegValue HKCU "Software\Classes\.torrent\OpenWithProgids" "Penumbra.Torrent"
  DeleteRegKey HKCU "Software\Classes\Penumbra.Video"
  DeleteRegKey HKCU "Software\Classes\Penumbra.Torrent"
  DeleteRegKey HKCU "Software\Classes\Applications\Penumbra.exe"
  DeleteRegKey HKCU "Software\Classes\Directory\shell\Penumbra"
  DeleteRegValue HKCU "Software\RegisteredApplications" "Penumbra"
  DeleteRegKey HKCU "Software\Penumbra"
  DeleteRegKey HKCU "${UNKEY}"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
SectionEnd
Section /o "un.Also delete my settings and watch history"
  RMDir /r "$APPDATA\Penumbra"
SectionEnd
