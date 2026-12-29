Unicode true
RequestExecutionLevel user
SetCompressor /SOLID lzma
Name "Fold"
OutFile "Fold-${VERSION}-windows-x64-setup.exe"
InstallDir "$LOCALAPPDATA\Programs\Fold"
VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=1033 "ProductName" "Fold"
VIAddVersionKey /LANG=1033 "ProductVersion" "${VERSION}"
VIAddVersionKey /LANG=1033 "FileDescription" "Fold Setup"
VIAddVersionKey /LANG=1033 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=1033 "LegalCopyright" "Copyright (c) 2026 Fold contributors"

!include MUI2.nsh
!include x64.nsh
!define UNINSTALL_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Fold"
!define MUI_ICON "Fold.ico"
!define MUI_UNICON "Fold.ico"
!define MUI_WELCOMEPAGE_TEXT "Setup will install Fold for your Windows account. Close Fold before continuing.$\r$\n$\r$\nYour library is stored separately. Uninstalling Fold will keep your tasks and attachments."
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\Fold.exe"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_OK|MB_ICONSTOP "Fold requires 64-bit Windows." /SD IDOK
    Abort
  ${EndIf}
  SetRegView 64
  IfFileExists "$INSTDIR\Uninstall Fold.exe" ready
  IfFileExists "$INSTDIR\*.*" 0 ready
    MessageBox MB_OK|MB_ICONSTOP "The Fold installation folder already contains other files. Move them before installing." /SD IDOK
    Abort
  ready:
FunctionEnd

Function un.onInit
  SetRegView 64
  ReadRegStr $0 HKCU "${UNINSTALL_KEY}" "InstallLocation"
  StrCmp "$0" "$INSTDIR" ready
    MessageBox MB_OK|MB_ICONSTOP "Run the uninstaller from the installed Fold folder." /SD IDOK
    Abort
  ready:
FunctionEnd

Section "Fold"
  SetOutPath "$INSTDIR"
  File /r "bundle\Fold-win32-x64\*"
  WriteUninstaller "$INSTDIR\Uninstall Fold.exe"
  CreateShortcut "$SMPROGRAMS\Fold.lnk" "$INSTDIR\Fold.exe"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayName" "Fold"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "Publisher" "Fold contributors"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayIcon" "$INSTDIR\Fold.exe"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "UninstallString" '"$INSTDIR\Uninstall Fold.exe"'
  WriteRegStr HKCU "${UNINSTALL_KEY}" "QuietUninstallString" '"$INSTDIR\Uninstall Fold.exe" /S'
  WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  SetRegView 64
  !include "uninstall.nsh"
  Delete "$SMPROGRAMS\Fold.lnk"
  Delete "$INSTDIR\Uninstall Fold.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "${UNINSTALL_KEY}"
SectionEnd
