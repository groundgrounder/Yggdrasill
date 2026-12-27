#ifndef ArchAllowed
  #define ArchAllowed "x64compatible"
#endif

#define ChineseMessages AddBackslash(CompilerPath) + "Languages\ChineseSimplified.isl"

[Setup]
AppId={{B3736710-33B8-4FC6-9F4C-847CAF5CE359}
AppName=Yggdrasill
AppVersion={#AppVersion}
DefaultDirName={autopf}\Yggdrasill
DefaultGroupName=Yggdrasill
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
ArchitecturesAllowed={#ArchAllowed}
ArchitecturesInstallIn64BitMode={#ArchAllowed}
SetupIconFile={#AddBackslash(SourcePath)}..\runner\resources\app_icon.ico
UninstallDisplayIcon={app}\yggdrasill_client.exe
OutputDir={#OutputDir}
OutputBaseFilename={#OutputBaseFilename}

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"
#if FileExists(ChineseMessages)
Name: "chinesesimplified"; MessagesFile: "{#ChineseMessages}"
#endif

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; Flags: unchecked

[Files]
Source: "{#SourceDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\Yggdrasill"; Filename: "{app}\yggdrasill_client.exe"; WorkingDir: "{app}"
Name: "{autodesktop}\Yggdrasill"; Filename: "{app}\yggdrasill_client.exe"; WorkingDir: "{app}"; Tasks: desktopicon
