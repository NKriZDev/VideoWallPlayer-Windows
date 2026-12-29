Unicode true
!include "MUI2.nsh"
Name "VideoWall Player"
OutFile "..\publish\release-assets\VideoWallSetup.exe"
InstallDir "$LOCALAPPDATA\Programs\VideoWallPlayer"
RequestExecutionLevel user
SetCompressor /SOLID lzma
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Section "VideoWall Player"
    SetOutPath "$INSTDIR"
    File /r "..\publish\bundle\*"
    CreateDirectory "$SMPROGRAMS\VideoWall Player Standalone"
    CreateShortCut "$SMPROGRAMS\VideoWall Player Standalone\Player.lnk" "$INSTDIR\VideoWallPlayer.exe"
    CreateShortCut "$SMPROGRAMS\VideoWall Player Standalone\Configuration.lnk" "$INSTDIR\VideoWallConfig.exe"
    WriteUninstaller "$INSTDIR\Uninstall.exe"
    WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\VideoWallPlayerStandalone" "DisplayName" "VideoWall Player"
    WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\VideoWallPlayerStandalone" "DisplayVersion" "2.0.0"
    WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\VideoWallPlayerStandalone" "UninstallString" '"$INSTDIR\Uninstall.exe"'
    WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\VideoWallPlayerStandalone" "InstallLocation" "$INSTDIR"
SectionEnd

Section "Uninstall"
    Delete "$SMPROGRAMS\VideoWall Player Standalone\Player.lnk"
    Delete "$SMPROGRAMS\VideoWall Player Standalone\Configuration.lnk"
    RMDir "$SMPROGRAMS\VideoWall Player Standalone"
    DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\VideoWallPlayerStandalone"
    RMDir /r "$INSTDIR"
SectionEnd
