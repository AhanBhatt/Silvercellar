[Setup]
AppId={{A56DF3AF-1C81-452F-9517-9B793256083D}
AppName=Silvercellar
AppVersion=2.0.0
AppPublisher=Silvercellar
AppPublisherURL=https://github.com/AhanBhatt/Silvercellar
VersionInfoVersion=2.0.0.0
VersionInfoDescription=Silvercellar Film Darkroom Installer
DefaultDirName={localappdata}\Programs\Silvercellar
DefaultGroupName=Silvercellar
DisableProgramGroupPage=yes
DisableDirPage=no
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
PrivilegesRequired=lowest
OutputDir=..\release
OutputBaseFilename=Silvercellar-2.0.0-Setup-x64
UninstallDisplayIcon={app}\Silvercellar.exe
SetupIconFile=..\silvercellar\data\Silvercellar.ico
Compression=lzma2/fast
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes
CloseApplicationsFilter=Silvercellar.exe
[Tasks]
Name: desktopicon; Description: "Create a desktop shortcut"; Flags: unchecked
[Files]
Source: "..\dist\Silvercellar\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
[Icons]
Name: "{group}\Silvercellar"; Filename: "{app}\Silvercellar.exe"
Name: "{autodesktop}\Silvercellar"; Filename: "{app}\Silvercellar.exe"; Tasks: desktopicon
[Run]
Filename: "{app}\Silvercellar.exe"; Description: "Open Silvercellar"; Flags: nowait postinstall skipifsilent
