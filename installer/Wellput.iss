[Setup]
AppId=WellputCompanion{#Suffix}
AppName=Wellput Companion{#Suffix}
AppVersion={#Version}
AppPublisher=Wellput
DefaultDirName={localappdata}\Programs\Wellput{#Suffix}
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
MinVersion=10.0
WizardStyle=modern
SetupIconFile=..\build\wellput.ico
UninstallDisplayIcon={app}\wellput.ico
DisableDirPage=yes
DisableProgramGroupPage=yes
DisableWelcomePage=yes
DisableFinishedPage=yes
DisableReadyMemo=yes
Compression=lzma2/normal
SolidCompression=yes
OutputDir=..\dist
OutputBaseFilename=WellputSetup{#Suffix}
CloseApplications=no

[Messages]
ReadyLabel1=Connect Wellput to ChatGPT
ReadyLabel2b=Install the companion for your Windows account. It connects Chrome to OpenAI and protects your sign-in on this PC.%n%nAfter installation, return to Wellput in Chrome to sign in. This window will close automatically.

[Files]
Source: "..\build\Wellput.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\build\Vault.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\build\wellput.ico"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\build\native.json"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\build\ThirdParty.txt"; DestDir: "{app}"; Flags: ignoreversion

[Registry]
Root: HKCU; Subkey: "Software\Google\Chrome\NativeMessagingHosts\{#HostName}"; ValueType: string; ValueName: ""; ValueData: "{app}\native.json"

[UninstallDelete]
Type: files; Name: "{localappdata}\Wellput{#Suffix}\ChatGPT\session.dpapi"
Type: files; Name: "{localappdata}\Wellput{#Suffix}\ChatGPT\session.dpapi.tmp"
Type: dirifempty; Name: "{localappdata}\Wellput{#Suffix}\ChatGPT"
Type: dirifempty; Name: "{localappdata}\Wellput{#Suffix}"

[Code]
procedure CurUninstallStepChanged(Step: TUninstallStep);
var
  Key, Manifest: String;
begin
  if Step <> usUninstall then exit;
  Key := 'Software\Google\Chrome\NativeMessagingHosts\{#HostName}';
  if RegQueryStringValue(HKCU, Key, '', Manifest) and
    (CompareText(Manifest, ExpandConstant('{app}\native.json')) = 0) then
  begin
    RegDeleteValue(HKCU, Key, '');
    RegDeleteKeyIfEmpty(HKCU, Key);
  end;
end;
