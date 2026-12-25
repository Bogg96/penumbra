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
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!define MUI_COMPONENTSPAGE_NODESC
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_INSTFILES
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
FunctionEnd
Function un.onInit
  SetRegView 64
FunctionEnd
; an update started from inside Penumbra opens it again
Function .onInstSuccess
  ${If} ${Silent}
    ${GetParameters} $R0
    ClearErrors
    ${GetOptions} $R0 "/RUN" $R1
    ${IfNot} ${Errors}
      Exec '"$INSTDIR\Penumbra.exe"'
    ${EndIf}
  ${EndIf}
FunctionEnd
Function RunApp
  Exec '"$INSTDIR\Penumbra.exe"'
FunctionEnd
Function OpenDefaults
  ExecShell "open" "ms-settings:defaultapps?registeredAppUser=Penumbra"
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
  !insertmacro CloseApp
  ; replace the previous version completely; settings live elsewhere
  ${If} ${FileExists} "$INSTDIR\Penumbra.exe"
    StrCpy $Updating 1
    RMDir /r "$INSTDIR\resources"
    RMDir /r "$INSTDIR\locales"
  ${EndIf}
  SetOutPath "$INSTDIR"
  File /r "${SRC}/*"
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
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  IntFmt $0 "0x%08X" $0
  WriteRegDWORD HKCU "${UNKEY}" "EstimatedSize" "$0"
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
  ${If} ${Silent}
  ${AndIf} $Updating == 1
  ${AndIfNot} ${FileExists} "$DESKTOP\Penumbra.lnk"
    Return
  ${EndIf}
  CreateShortCut "$DESKTOP\Penumbra.lnk" "$INSTDIR\Penumbra.exe"
SectionEnd

Section "un.Penumbra"
  SectionIn RO
  SetRegView 64
  !insertmacro CloseApp
  Delete "$SMPROGRAMS\Penumbra.lnk"
  Delete "$DESKTOP\Penumbra.lnk"
  ; only what this installer put there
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
