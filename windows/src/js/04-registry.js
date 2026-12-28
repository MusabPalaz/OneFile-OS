// ---------- registry ----------
// key node: { n, k:{lower:key}, v:{lower:{n,t,d}}, lv:{lower:{n,t,link}} (live values), alias }
function RK(n, vals = [], subs = []) {
  const key = { n, k: {}, v: {} };
  for (const v of vals) {
    if (v.link) { key.lv = key.lv || {}; key.lv[lc(v.n)] = v; }
    else key.v[lc(v[0])] = { n: v[0], t: v[1], d: v[2] };
  }
  for (const s of subs) key.k[lc(s.n)] = s;
  return key;
}
const L = (n, t, link) => ({ n, t, link });
const bin = s => s.trim().split(/\s+/).map(x => parseInt(x, 16));
const SZ = 'REG_SZ', EX = 'REG_EXPAND_SZ', DW = 'REG_DWORD', QW = 'REG_QWORD', BI = 'REG_BINARY', MU = 'REG_MULTI_SZ';
const APPROVED_ON = '02 00 00 00 00 00 00 00 00 00 00 00', APPROVED_OFF = '03 00 00 00 A1 7C 3B 52 6E 2A DB 01';
const NIC_GUID = '{8B2D7E4A-3C1F-4E6B-9A52-1D0F7C3E8B91}';

function path2(p) { return p.split('\\').reduceRight((acc, n) => RK(n, [], acc ? [acc] : []), null); }
function userHive(user, withOneDrive) {
  const prof = 'C:\\Users\\' + user;
  const run = withOneDrive ? [['OneDrive', SZ, `"${prof}\\AppData\\Local\\Microsoft\\OneDrive\\OneDrive.exe" /background`]] : [];
  return RK('USER', [], [
    RK('AppEvents', [], [RK('Schemes', [['', SZ, '.Default']])]),
    RK('Console', [['FaceName', SZ, '__DefaultTnFont__'], ['FontSize', DW, 0x100000], ['QuickEdit', DW, 1], ['ScreenBufferSize', DW, 0x23290078]]),
    RK('Control Panel', [], [
      RK('Desktop', [['Wallpaper', SZ, 'C:\\Windows\\Web\\Wallpaper\\Windows\\img0.jpg'], ['ScreenSaveActive', SZ, '1'], ['WheelScrollLines', SZ, '3']]),
      RK('International', [['LocaleName', SZ, 'en-US'], ['sShortDate', SZ, 'M/d/yyyy'], ['sTimeFormat', SZ, 'h:mm:ss tt']]),
      RK('Mouse', [['DoubleClickSpeed', SZ, '500']]),
    ]),
    RK('Environment', [['OneDrive', SZ, prof + '\\OneDrive'], ['Path', EX, '%USERPROFILE%\\AppData\\Local\\Microsoft\\WindowsApps;'], ['TEMP', EX, '%USERPROFILE%\\AppData\\Local\\Temp'], ['TMP', EX, '%USERPROFILE%\\AppData\\Local\\Temp']]),
    RK('Keyboard Layout', [], [RK('Preload', [['1', SZ, '00000409']])]),
    RK('Network'), RK('Printers'),
    RK('Software', [], [
      RK('Classes', [], [RK('.txt'), RK('Local Settings')]),
      RK('Microsoft', [], [
        RK('Notepad', [['fWrap', DW, 0], ['StatusBar', DW, 1]]),
        RK('Windows', [], [RK('CurrentVersion', [], [
          RK('Explorer', [], [
            RK('Advanced', [L('Hidden', DW, 'showHidden'), L('HideFileExt', DW, 'hideExt'), ['ShowSuperHidden', DW, 0], ['LaunchTo', DW, 1], ['TaskbarAl', DW, 1]]),
            RK('AutoplayHandlers', [L('DisableAutoplay', DW, 'disableAutoplay')], [RK('UserChosenExecuteHandlers'), RK('EventHandlersDefaultSelection', [], [RK('StorageOnArrival', [L('', SZ, 'autoplayChoice')])])]),
            RK('RecentDocs', [['MRUListEx', BI, bin('00 00 00 00 ff ff ff ff')]], [RK('.txt')]),
            RK('RunMRU', []),
            RK('TypedPaths', []),
            RK('StartupApproved', [], [RK('Run', withOneDrive ? [['OneDrive', BI, bin(APPROVED_ON)]] : []), RK('StartupFolder')]),
            RK('User Shell Folders', [['Desktop', EX, '%USERPROFILE%\\Desktop'], ['Personal', EX, '%USERPROFILE%\\Documents'], ['{374DE290-123F-4565-9164-39C4925E467B}', EX, '%USERPROFILE%\\Downloads'], ['My Pictures', EX, '%USERPROFILE%\\Pictures'], ['Startup', EX, '%USERPROFILE%\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs\\Startup']]),
          ]),
          RK('Policies', [], [
            RK('Explorer', [L('NoControlPanel', DW, 'noCP')]),
            RK('System', [L('DisableRegistryTools', DW, 'noRegedit')]),
          ]),
          RK('Run', run),
          RK('RunOnce'),
          RK('Uninstall', [], withOneDrive ? [RK('OneDriveSetup.exe', [['DisplayName', SZ, 'Microsoft OneDrive'], ['DisplayVersion', SZ, '24.201.1006.0005'], ['Publisher', SZ, 'Microsoft Corporation'], ['UninstallString', SZ, `${prof}\\AppData\\Local\\Microsoft\\OneDrive\\24.201.1006.0005\\OneDriveSetup.exe  /uninstall `], ['EstimatedSize', DW, 301056]])] : []),
        ])]),
      ]),
      RK('Policies', [], [RK('Microsoft', [], [RK('Windows', [], [RK('System', [L('DisableCMD', DW, 'noCmd')])])])]),
    ]),
    RK('System', [], [RK('GameConfigStore')]),
  ]);
}
function sysHive(name) {
  return RK(name, [], [RK('Control Panel', [], [RK('Desktop', [['ScreenSaveActive', SZ, '1']])]), RK('Environment', [['TEMP', EX, '%SystemRoot%\\TEMP'], ['TMP', EX, '%SystemRoot%\\TEMP']]), RK('Software', [], [RK('Microsoft'), RK('Classes')])]);
}
function svcKeys() {
  return SVCS.map(s => {
    const exe = s.host.startsWith('@') ? (s.host === '@lsass' ? '%SystemRoot%\\System32\\lsass.exe' : s.host.slice(1) === 'MsMpEng.exe' ? '"C:\\Program Files\\Windows Defender\\MsMpEng.exe"' : s.host.slice(1) === 'MicrosoftEdgeUpdate.exe' ? '"C:\\Program Files (x86)\\Microsoft\\EdgeUpdate\\MicrosoftEdgeUpdate.exe" /svc' : '%SystemRoot%\\System32\\' + s.host.slice(1)) : `%SystemRoot%\\system32\\svchost.exe -k ${s.host} -p`;
    const obj = s.acct === 'Local System' ? 'LocalSystem' : 'NT AUTHORITY\\' + s.acct.replace(' ', '');
    const subs = [];
    if (!s.host.startsWith('@')) subs.push(RK('Parameters', [['ServiceDll', EX, `%SystemRoot%\\System32\\${lc(s.name)}.dll`]]));
    return RK(s.name, [['DisplayName', SZ, s.disp], ['Description', SZ, s.desc], ['ImagePath', EX, exe], ['ObjectName', SZ, obj], L('Start', DW, 'svcStart:' + s.name), ['Type', DW, s.host.startsWith('@') ? 0x10 : 0x20], ['ErrorControl', DW, 1]], subs);
  });
}
function uninstallKey(p) {
  const d = new Date(p.t);
  return RK(p.key, [['DisplayName', SZ, p.name], ['DisplayVersion', SZ, p.ver], ['Publisher', SZ, p.pub], ['InstallDate', SZ, `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`], ['EstimatedSize', DW, p.kb],
    ['UninstallString', SZ, p.msi ? `MsiExec.exe /X${p.key}` : `"${(p.dir || 'C:\\Program Files') + '\\uninstall.exe'}"`], ['InstallLocation', SZ, p.dir || ''], ['DisplayIcon', SZ, p.exe || ''], ['NoModify', DW, 1]]);
}
function buildRegistry(st) {
  const masterSid = MACHINE_SID + '-1001';
  const usbOld = 'Disk&Ven_SanDisk&Prod_Cruzer_Blade&Rev_1.00';
  const cs = RK('ControlSet001', [], [
    RK('Control', [], [
      RK('ComputerName', [], [RK('ActiveComputerName', [L('ComputerName', SZ, 'hostActive')]), RK('ComputerName', [L('ComputerName', SZ, 'hostPending')])]),
      RK('Lsa', [['LimitBlankPasswordUse', DW, 1], ['NoLmHash', DW, 1], ['RunAsPPL', DW, 2], ['everyoneincludesanonymous', DW, 0]]),
      RK('Session Manager', [['BootExecute', MU, ['autocheck autochk *']]], [
        RK('Environment', [['ComSpec', EX, '%SystemRoot%\\system32\\cmd.exe'], ['DriverData', SZ, 'C:\\Windows\\System32\\Drivers\\DriverData'], ['NUMBER_OF_PROCESSORS', SZ, String(HW.logical)], ['OS', SZ, 'Windows_NT'],
          ['Path', EX, '%SystemRoot%\\system32;%SystemRoot%;%SystemRoot%\\System32\\Wbem;%SYSTEMROOT%\\System32\\WindowsPowerShell\\v1.0\\'], ['PATHEXT', SZ, '.COM;.EXE;.BAT;.CMD;.VBS;.VBE;.JS;.JSE;.WSF;.WSH;.MSC'],
          ['PROCESSOR_ARCHITECTURE', SZ, 'AMD64'], ['PROCESSOR_IDENTIFIER', SZ, 'Intel64 Family 6 Model 151 Stepping 5, GenuineIntel'], ['PROCESSOR_LEVEL', SZ, '6'], ['PROCESSOR_REVISION', SZ, '9705'],
          ['PSModulePath', EX, '%ProgramFiles%\\WindowsPowerShell\\Modules;%SystemRoot%\\system32\\WindowsPowerShell\\v1.0\\Modules'], ['TEMP', EX, '%SystemRoot%\\TEMP'], ['TMP', EX, '%SystemRoot%\\TEMP'], ['USERNAME', SZ, 'SYSTEM'], ['windir', EX, '%SystemRoot%']]),
        RK('Memory Management', [['ClearPageFileAtShutdown', DW, 0], ['LargeSystemCache', DW, 0], L('PagingFiles', MU, 'pfFiles'), L('ExistingPageFiles', MU, 'pfExisting'), ['SwapfileControl', DW, 1]]),
      ]),
      RK('Terminal Server', [L('fDenyTSConnections', DW, 'rdpDeny'), ['fSingleSessionPerUser', DW, 1]], [RK('WinStations', [], [RK('RDP-Tcp', [L('PortNumber', DW, 'rdpPort'), L('UserAuthentication', DW, 'rdpNla'), ['SecurityLayer', DW, 2]])])]),
      RK('TimeZoneInformation', [L('Bias', DW, 'tzBias'), L('StandardName', SZ, 'tzStd'), L('DaylightName', SZ, 'tzDlt'), L('TimeZoneKeyName', SZ, 'tzKey'), ['DynamicDaylightTimeDisabled', DW, 0]]),
      RK('Windows', [['ShutdownTime', BI, bin('a1 7c 3b 52 6e 2a db 01')]]),
    ]),
    RK('Enum', [], [
      RK('USB', [], [RK('VID_0781&PID_5567', [], [RK(USB_DEV.serial, [['DeviceDesc', SZ, '@usbstor.inf,%generic.mass.storage%;USB Mass Storage Device'], ['Mfg', SZ, '@usbstor.inf,%generic.mfg%;Compatible USB storage device'], ['Service', SZ, 'USBSTOR'], ['HardwareID', MU, ['USB\\VID_0781&PID_5567&REV_0100', 'USB\\VID_0781&PID_5567']]])])]),
      RK('USBSTOR', [], [RK(usbOld, [], [RK(USB_DEV.serial + '&0', [['FriendlyName', SZ, 'SanDisk Cruzer Blade USB Device'], ['DeviceDesc', SZ, '@disk.inf,%disk_devdesc%;Disk drive'], ['Mfg', SZ, '@disk.inf,%genmanufacturer%;(Standard disk drives)'], ['Service', SZ, 'disk'], ['HardwareID', MU, ['USBSTOR\\DiskSanDisk_Cruzer_Blade_____1.00', 'USBSTOR\\DiskSanDisk_Cruzer_Blade_____', 'GenDisk']]], [RK('Properties')])])]),
      RK('PCI'), RK('ACPI'), RK('HID'), RK('DISPLAY'), RK('SWD'),
    ]),
    RK('Hardware Profiles', [], [RK('Current', [], [RK('Software'), RK('System')]), RK('0001')]),
    RK('Services', [], [...svcKeys(),
      RK('Tcpip', [], [RK('Parameters', [L('Hostname', SZ, 'hostActive'), L('NV Hostname', SZ, 'hostPending'), ['Domain', SZ, ''], ['EnableICMPRedirect', DW, 1]], [RK('Interfaces', [], [RK(NIC_GUID, [L('EnableDHCP', DW, 'netDhcp'), L('DhcpIPAddress', SZ, 'netDhcpIp'), L('DhcpSubnetMask', SZ, 'netDhcpMask'), L('DhcpDefaultGateway', MU, 'netDhcpGw'), L('DhcpNameServer', SZ, 'netDhcpDns'), L('DhcpServer', SZ, 'netDhcpSrv'), L('IPAddress', MU, 'netIp'), L('SubnetMask', MU, 'netMask'), L('DefaultGateway', MU, 'netGw'), L('NameServer', SZ, 'netDns')])])])]),
      RK('USBSTOR', [['Start', DW, 3], ['ImagePath', EX, 'System32\\drivers\\USBSTOR.SYS']]),
    ]),
  ]);
  const hklm = RK('HKEY_LOCAL_MACHINE', [], [
    RK('BCD00000000'),
    RK('HARDWARE', [], [RK('DESCRIPTION', [], [RK('System', [['Identifier', SZ, 'AT/AT COMPATIBLE']], [
      RK('BIOS', [['BIOSVendor', SZ, 'WinLab'], ['BIOSVersion', SZ, '1.12'], ['BIOSReleaseDate', SZ, '03/14/2025'], ['SystemManufacturer', SZ, HW.maker], ['SystemProductName', SZ, HW.model]]),
      RK('CentralProcessor', [], Array.from({ length: HW.logical }, (_, i) => RK(String(i), [['ProcessorNameString', SZ, HW.cpu], ['~MHz', DW, 2496], ['VendorIdentifier', SZ, 'GenuineIntel']]))),
    ])]), RK('DEVICEMAP'), RK('RESOURCEMAP')]),
    RK('SAM', [], [RK('SAM')]),
    RK('SECURITY'),
    RK('SOFTWARE', [], [
      RK('Classes', [], [RK('.exe', [['', SZ, 'exefile']]), RK('.txt', [['', SZ, 'txtfile']]), RK('.log', [['', SZ, 'txtfile']]), RK('.msc', [['', SZ, 'MSCFile']]),
        RK('exefile', [['', SZ, 'Application']], [RK('shell', [], [RK('open', [], [RK('command', [['', SZ, '"%1" %*']])]), RK('runas', [], [RK('command', [['', SZ, '"%1" %*']])])])]),
        RK('txtfile', [['', SZ, 'Text Document']], [RK('shell', [], [RK('open', [], [RK('command', [['', EX, '%SystemRoot%\\system32\\NOTEPAD.EXE %1']])])])])]),
      RK('Clients'),
      RK('Microsoft', [], [
        RK('Windows', [], [RK('CurrentVersion', [['ProgramFilesDir', SZ, 'C:\\Program Files'], ['CommonFilesDir', SZ, 'C:\\Program Files\\Common Files'], ['ProgramFilesPath', EX, '%ProgramFiles%']], [
          RK('App Paths', [], [RK('notepad++.exe', [['', SZ, 'C:\\Program Files\\Notepad++\\notepad++.exe']]), RK('msedge.exe', [['', SZ, 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe']])]),
          RK('Explorer', [], [RK('StartupApproved', [], [RK('Run', [['SecurityHealth', BI, bin('04 00 00 00 00 00 00 00 00 00 00 00')]]), RK('Run32'), RK('StartupFolder')]), RK('Shell Folders', [['Common Startup', SZ, 'C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs\\StartUp']])]),
          RK('Policies', [], [
            RK('Explorer', [L('NoDriveTypeAutoRun', DW, 'noAutorunPol'), ['NoAutorun', DW, 1]]),
            RK('System', [L('EnableLUA', DW, 'lua'), L('ConsentPromptBehaviorAdmin', DW, 'uacAdmin'), ['ConsentPromptBehaviorUser', DW, 3], ['PromptOnSecureDesktop', DW, 1], L('InactivityTimeoutSecs', DW, 'inact'), L('legalnoticecaption', SZ, 'legalTitle'), L('legalnoticetext', SZ, 'legalText'), L('dontdisplaylastusername', DW, 'hideLast'), ['EnableInstallerDetection', DW, 1]]),
          ]),
          RK('Run', [['SecurityHealth', EX, '%windir%\\system32\\SecurityHealthSystray.exe']]),
          RK('RunOnce'),
          RK('Uninstall', [], st.programs.filter(p => !p.user && !p.fixed).map(uninstallKey).concat([RK('Microsoft Edge', [['DisplayName', SZ, 'Microsoft Edge'], ['DisplayVersion', SZ, '131.0.2903.70'], ['Publisher', SZ, 'Microsoft Corporation'], ['NoRemove', DW, 1]])])),
          RK('WindowsUpdate', [], [RK('Auto Update', [['AUOptions', DW, 4]])]),
        ])]),
        RK('Windows NT', [], [RK('CurrentVersion', [['ProductName', SZ, 'Windows 10 Pro'], ['DisplayVersion', SZ, OS.ver], ['CurrentBuild', SZ, String(OS.build)], ['CurrentBuildNumber', SZ, String(OS.build)], L('UBR', DW, 'ubr'), ['EditionID', SZ, OS.edition], ['InstallationType', SZ, 'Client'], ['InstallDate', DW, Math.floor(st.installedAt / 1000)], ['RegisteredOwner', SZ, MASTER], ['RegisteredOrganization', SZ, ''], ['SystemRoot', SZ, 'C:\\Windows'], ['ProductId', SZ, '00330-80000-00000-AA412']], [
          RK('NetworkList', [], [
            RK('Profiles', [], [
              RK('{6A1F3C2D-8E44-4B0A-9C1E-2D7B5F9A0C31}', [['ProfileName', SZ, 'Network'], ['Description', SZ, 'Network'], ['Managed', DW, 0], ['Category', DW, 1], ['NameType', DW, 6], ['DateCreated', BI, bin('ea 07 0b 00 01 00 08 00 0a 00 0c 00 05 00 2c 01')]]),
              RK('{B7E2D41A-1F6C-4D3B-8A09-5C3E7F21D6A4}', [['ProfileName', SZ, 'HomeWiFi-5G'], ['Description', SZ, 'HomeWiFi-5G'], ['Managed', DW, 0], ['Category', DW, 1], ['NameType', DW, 71], ['DateCreated', BI, bin('e9 07 06 00 02 00 11 00 13 00 05 00 21 00 7a 00')]]),
              RK('{0C9A5E7B-2D1F-4A6C-B3E8-7F4D2A9C1B05}', [['ProfileName', SZ, 'Airport_Free_WiFi'], ['Description', SZ, 'Airport_Free_WiFi'], ['Managed', DW, 0], ['Category', DW, 0], ['NameType', DW, 71], ['DateCreated', BI, bin('e9 07 08 00 05 00 16 00 07 00 2a 00 0e 00 3c 02')]]),
            ]),
            RK('Signatures', [], [
              RK('Managed'),
              RK('Unmanaged', [], [
                RK('010103000F0000F0080000000F0000F0A1E8B6C4D2F7093E5C1B8A7D6E4F2C1B0A9D8E7F6C5B4A3D2E1F0A9B8C7D6E5', [['ProfileGuid', SZ, '{6A1F3C2D-8E44-4B0A-9C1E-2D7B5F9A0C31}'], ['Description', SZ, 'Network'], ['Source', DW, 8], ['DnsSuffix', SZ, '<none>'], ['FirstNetwork', SZ, 'Network'], ['DefaultGatewayMac', BI, bin('a4 2b b0 5c 1e 77')]]),
                RK('010103000F0000F0A00000000F0000F0C2D4E6F8A0B2C4D6E8F0A2B4C6D8E0F2A4B6C8D0E2F4A6B8C0D2E4F6A8B0C2D4', [['ProfileGuid', SZ, '{B7E2D41A-1F6C-4D3B-8A09-5C3E7F21D6A4}'], ['Description', SZ, 'HomeWiFi-5G'], ['Source', DW, 8], ['DnsSuffix', SZ, '<none>'], ['FirstNetwork', SZ, 'HomeWiFi-5G'], ['DefaultGatewayMac', BI, bin('8c 3b ad 21 f0 19')]]),
                RK('010103000F0000F0A00000000F0000F0F1E2D3C4B5A69788A9BACBDCEDFE0F1E2D3C4B5A69788A9BACBDCEDFE0F1E2D3', [['ProfileGuid', SZ, '{0C9A5E7B-2D1F-4A6C-B3E8-7F4D2A9C1B05}'], ['Description', SZ, 'Airport_Free_WiFi'], ['Source', DW, 8], ['DnsSuffix', SZ, 'airport.local'], ['FirstNetwork', SZ, 'Airport_Free_WiFi'], ['DefaultGatewayMac', BI, bin('00 1d 7e 4a 90 c2')]]),
              ]),
            ]),
          ]),
          RK('ProfileList', [['ProfilesDirectory', EX, '%SystemDrive%\\Users'], ['Default', EX, '%SystemDrive%\\Users\\Default'], ['Public', EX, '%SystemDrive%\\Users\\Public']], [
            RK('S-1-5-18', [['ProfileImagePath', EX, '%systemroot%\\system32\\config\\systemprofile'], ['Flags', DW, 12], ['State', DW, 0]]),
            RK('S-1-5-19', [['ProfileImagePath', EX, '%systemroot%\\ServiceProfiles\\LocalService'], ['Flags', DW, 0]]),
            RK('S-1-5-20', [['ProfileImagePath', EX, '%systemroot%\\ServiceProfiles\\NetworkService'], ['Flags', DW, 0]]),
            RK(masterSid, [['ProfileImagePath', EX, 'C:\\Users\\' + MASTER], ['Flags', DW, 0], ['State', DW, 0], ['FullProfile', DW, 1]]),
          ]),
          RK('Winlogon', [['Shell', SZ, 'explorer.exe'], ['Userinit', SZ, 'C:\\Windows\\system32\\userinit.exe,'], ['AutoAdminLogon', SZ, '0'], ['LastUsedUsername', SZ, MASTER]]),
          RK('Schedule', [], [RK('TaskCache', [], [RK('Tree')])]),
        ])]),
        RK('Windows Portable Devices', [], [RK('Devices', [], [RK('SWD#WPDBUSENUM#_??_USBSTOR#DISK&VEN_SANDISK&PROD_CRUZER_BLADE&REV_1.00#' + USB_DEV.serial + '&0#{53F56307-B6BF-11D0-94F2-00A0C91EFB8B}', [['FriendlyName', SZ, 'SANDISK']])])]),
        RK('Windows Defender', [['ProductStatus', DW, 0]], [RK('Exclusions', [], [RK('Paths'), RK('Extensions'), RK('Processes')])]),
      ]),
      RK('Policies', [], [RK('Microsoft', [], [RK('Windows', [], [RK('WindowsUpdate')]), RK('Windows NT', [], [RK('Terminal Services')])])]),
      RK('WOW6432Node', [], [RK('Microsoft', [], [RK('Windows', [], [RK('CurrentVersion', [], [RK('Run')])])])]),
      RK('VideoLAN', [], [RK('VLC', [['InstallDir', SZ, 'C:\\Program Files\\VideoLAN\\VLC'], ['Version', SZ, '3.0.21']])]),
      RK('7-Zip', [['Path', SZ, 'C:\\Program Files\\7-Zip\\'], ['Path64', SZ, 'C:\\Program Files\\7-Zip\\']]),
    ]),
    RK('SYSTEM', [], [cs, Object.assign(RK('CurrentControlSet'), { alias: 'ControlSet001' }),
      RK('MountedDevices', [['\\DosDevices\\C:', BI, bin('44 4d 49 4f 3a 49 44 3a 8a 3c 1e 6b 52 4d 0f 4a')], ['\\DosDevices\\E:', BI, bin('5f 00 3f 00 3f 00 5f 00 55 00 53 00 42 00 53 00 54 00 4f 00 52 00')]]),
      RK('Select', [['Current', DW, 1], ['Default', DW, 1], ['Failed', DW, 0], ['LastKnownGood', DW, 1]]),
      RK('Setup', [['SystemSetupInProgress', DW, 0]]),
    ]),
  ]);
  return { HKLM: hklm, U: { [masterSid]: userHive(MASTER, true) }, SYSU: { '.DEFAULT': sysHive('.DEFAULT'), 'S-1-5-18': sysHive('S-1-5-18'), 'S-1-5-19': sysHive('S-1-5-19'), 'S-1-5-20': sysHive('S-1-5-20') } };
}

// ---------- live (linked) values ----------
const dw = n => (n >>> 0);
const LINKS = {
  hostActive: { get: () => ST.hostname },
  hostPending: { get: () => ST.pendingHostname || ST.hostname, set: v => setPendingHostname(String(v)) },
  tzKey: { get: () => ST.tz, set: v => { if (!TZS.find(t => lc(t.id) === lc(v))) throw new Error('bad'); setTimeZone(TZS.find(t => lc(t.id) === lc(v)).id); } },
  tzBias: { get: () => dw(-tzOffsetMin(tzById(ST.tz).iana, Date.UTC(new Date().getFullYear(), 0, 15))) },
  tzStd: { get: () => tzById(ST.tz).id },
  tzDlt: { get: () => tzById(ST.tz).dlt || tzById(ST.tz).id },
  rdpDeny: { get: () => ST.cfg.rdp ? 0 : 1, set: v => setRdp(!(+v)) },
  rdpPort: { get: () => ST.cfg.rdpPort, set: v => { ST.cfg.rdpPort = clamp(+v || 3389, 1, 65535); cfgChanged(); } },
  rdpNla: { get: () => ST.cfg.rdpNla ? 1 : 0, set: v => { ST.cfg.rdpNla = !!(+v); cfgChanged(); } },
  pfFiles: { get: () => pfStrings(ST.cfg.pf), set: v => { ST.cfg.pf = parsePf(v); ST.cfg.pfPending = true; cfgChanged(); } },
  pfExisting: { get: () => ST.cfg.pfActive.mode === 'none' ? [] : ['\\??\\C:\\pagefile.sys'] },
  lua: { get: () => ST.cfg.gp.lua ? 1 : 0, set: v => { ST.cfg.gp.lua = !!(+v); cfgChanged(); } },
  uacAdmin: { get: () => ST.cfg.gp.uacAdmin, set: v => { ST.cfg.gp.uacAdmin = +v; cfgChanged(); } },
  inact: { get: () => ST.cfg.gp.inactivity > 0 ? ST.cfg.gp.inactivity : undefined, set: v => { ST.cfg.gp.inactivity = v == null ? 0 : clamp(+v, 0, 599940); cfgChanged(); } },
  legalTitle: { get: () => ST.cfg.gp.legalTitle, set: v => { ST.cfg.gp.legalTitle = v == null ? '' : String(v); cfgChanged(); } },
  legalText: { get: () => ST.cfg.gp.legalText, set: v => { ST.cfg.gp.legalText = v == null ? '' : String(v); cfgChanged(); } },
  hideLast: { get: () => ST.cfg.gp.hideLastUser ? 1 : 0, set: v => { ST.cfg.gp.hideLastUser = !!(+v); cfgChanged(); } },
  noAutorunPol: { get: () => ST.cfg.gp.noAutoplay === 'en' ? 255 : undefined, set: v => { ST.cfg.gp.noAutoplay = v == null ? 'nc' : 'en'; cfgChanged(); } },
  disableAutoplay: { get: () => ST.cfg.autoplay.on ? 0 : 1, set: v => { ST.cfg.autoplay.on = !(+v); cfgChanged(); } },
  autoplayChoice: { get: () => ({ ask: 'MSPromptEachTime', open: 'MSOpenFolder', none: 'MSTakeNoAction' })[ST.cfg.autoplay.removable] },
  noCmd: { get: () => gpDword(ST.cfg.gp.noCmd, 1), set: v => { ST.cfg.gp.noCmd = v == null ? 'nc' : (+v ? 'en' : 'dis'); cfgChanged(); } },
  noRegedit: { get: () => gpDword(ST.cfg.gp.noRegedit, 1), set: v => { ST.cfg.gp.noRegedit = v == null ? 'nc' : (+v ? 'en' : 'dis'); cfgChanged(); } },
  noCP: { get: () => gpDword(ST.cfg.gp.noControlPanel, 1), set: v => { ST.cfg.gp.noControlPanel = v == null ? 'nc' : (+v ? 'en' : 'dis'); cfgChanged(); } },
  showHidden: { get: () => ST.cfg.xp.hidden ? 1 : 2, set: v => { ST.cfg.xp.hidden = +v === 1; cfgChanged(); } },
  hideExt: { get: () => ST.cfg.xp.ext ? 0 : 1, set: v => { ST.cfg.xp.ext = !(+v); cfgChanged(); } },
  ubr: { get: () => ST.upd.ubr },
  netDhcp: { get: () => ST.net.dhcp ? 1 : 0 },
  netDhcpIp: { get: () => ST.net.dhcp ? (ST.net.released ? '0.0.0.0' : ST.net.ip) : undefined },
  netDhcpMask: { get: () => ST.net.dhcp ? (ST.net.released ? '0.0.0.0' : ST.net.mask) : undefined },
  netDhcpGw: { get: () => ST.net.dhcp ? [ST.net.released ? '' : ST.net.gw] : undefined },
  netDhcpDns: { get: () => ST.net.dhcp ? ST.net.dns.join(' ') : undefined },
  netDhcpSrv: { get: () => ST.net.dhcp ? '192.168.1.1' : undefined },
  netIp: { get: () => ST.net.dhcp ? ['0.0.0.0'] : [ST.net.ip] },
  netMask: { get: () => ST.net.dhcp ? ['0.0.0.0'] : [ST.net.mask] },
  netGw: { get: () => ST.net.dhcp ? [''] : [ST.net.gw] },
  netDns: { get: () => ST.net.dhcp ? '' : ST.net.dns.join(',') },
};
function gpDword(s, en) { return s === 'en' ? en : s === 'dis' ? 0 : undefined; }
function linkOf(name) {
  if (name.startsWith('svcStart:')) {
    const s = name.slice(9);
    return { get: () => SVC_REG[ST.svc[s]], set: v => setSvcStart(s, ({ 2: ST.svc[s] === 'D' ? 'D' : 'A', 3: ST.svc[s] === 'T' ? 'T' : 'M', 4: 'X' })[+v] || ST.svc[s]) };
  }
  return LINKS[name];
}
function pfStrings(pf) {
  if (pf.mode === 'auto') return ['?:\\pagefile.sys'];
  if (pf.mode === 'system') return ['C:\\pagefile.sys 0 0'];
  if (pf.mode === 'custom') return [`C:\\pagefile.sys ${pf.init} ${pf.max}`];
  return [];
}
function parsePf(v) {
  const s = (Array.isArray(v) ? v : [v]).join(' ').trim();
  if (!s) return { mode: 'none', init: 0, max: 0 };
  if (s.startsWith('?')) return { mode: 'auto', init: 2432, max: 16155 };
  const m = s.match(/pagefile\.sys\s+(\d+)\s+(\d+)/i);
  if (!m || (+m[1] === 0 && +m[2] === 0)) return { mode: 'system', init: 2432, max: 16155 };
  return { mode: 'custom', init: +m[1], max: Math.max(+m[1], +m[2]) };
}

// ---------- registry access ----------
const ROOTS = { HKEY_LOCAL_MACHINE: 'HKLM', HKLM: 'HKLM', HKEY_CURRENT_USER: 'HKCU', HKCU: 'HKCU', HKEY_USERS: 'HKU', HKU: 'HKU', HKEY_CLASSES_ROOT: 'HKCR', HKCR: 'HKCR', HKEY_CURRENT_CONFIG: 'HKCC', HKCC: 'HKCC' };
const ROOT_NAMES = { HKLM: 'HKEY_LOCAL_MACHINE', HKCU: 'HKEY_CURRENT_USER', HKU: 'HKEY_USERS', HKCR: 'HKEY_CLASSES_ROOT', HKCC: 'HKEY_CURRENT_CONFIG' };
function regParse(path) {
  let p = String(path || '').trim().replace(/^Computer\\/i, '').replace(/^Registry::/i, '').replace(/\//g, '\\');
  const m = p.match(/^([A-Za-z_]+):?\\?(.*)$/);
  if (!m) return null;
  const root = ROOTS[m[1].toUpperCase()];
  if (!root) return null;
  return { root, parts: m[2].split('\\').filter(Boolean) };
}
const curSid = () => userSid(RT.session ? RT.session.user : MASTER);
let HKU_NODE = null;
function hkuNode() {
  if (!HKU_NODE) HKU_NODE = { n: 'HKEY_USERS', k: {}, v: {}, virtual: true };
  const k = {};
  for (const n in ST.reg.SYSU) k[lc(n)] = wrapKey(ST.reg.SYSU[n], n);
  if (RT.session) { const sid = curSid(); const hv = ST.reg.U[sid]; if (hv) { k[lc(sid)] = wrapKey(hv, sid); const cl = regFind(hv, 'Software\\Classes'); if (cl) k[lc(sid + '_Classes')] = wrapKey(cl, sid + '_Classes'); } }
  HKU_NODE.k = k;
  return HKU_NODE;
}
function wrapKey(node, n) { node.k = node.k || {}; node.v = node.v || {}; return { n, k: node.k, v: node.v, lv: node.lv }; }
function regRootNode(root) {
  if (root === 'HKLM') return ST.reg.HKLM;
  if (root === 'HKU') return hkuNode();
  if (root === 'HKCU') { const hv = ST.reg.U[curSid()]; return hv ? wrapKey(hv, 'HKEY_CURRENT_USER') : null; }
  if (root === 'HKCR') return regFind(ST.reg.HKLM, 'SOFTWARE\\Classes');
  if (root === 'HKCC') return regFind(ST.reg.HKLM, 'SYSTEM\\ControlSet001\\Hardware Profiles\\Current');
}
function regChild(parent, name, owner) {
  if (!parent || !parent.k) return null;
  let c = parent.k[lc(name)];
  if (c && c.alias) { const real = parent.k[lc(c.alias)]; return real; }
  return c || null;
}
function regFind(node, rel) {
  let n = node;
  for (const p of String(rel).split('\\').filter(Boolean)) { n = regChild(n, p); if (!n) return null; }
  return n;
}
function regKey(path) {
  const r = regParse(path);
  if (!r) return null;
  let n = regRootNode(r.root);
  for (const p of r.parts) { n = regChild(n, p); if (!n) return null; }
  return n;
}
function regChildren(node) {
  if (!node || !node.k) return [];
  return Object.values(node.k).sort((a, b) => a.n.localeCompare(b.n, 'en', { sensitivity: 'base' }));
}
function regValues(node) {
  if (!node) return [];
  const out = [];
  for (const k in node.v) out.push(node.v[k]);
  if (node.lv) for (const k in node.lv) {
    const def = node.lv[k], l = linkOf(def.link);
    const d = l ? l.get() : undefined;
    if (d !== undefined) out.push({ n: def.n, t: def.t, d, link: def.link });
  }
  return out.sort((a, b) => (a.n === '' ? -1 : b.n === '' ? 1 : a.n.localeCompare(b.n, 'en', { sensitivity: 'base' })));
}
function regGet(path, name) {
  const k = regKey(path);
  if (!k) return undefined;
  const v = regValues(k).find(x => lc(x.n) === lc(name || ''));
  return v ? v.d : undefined;
}
function regCanonical(path) {
  const r = regParse(path);
  if (!r) return path;
  let n = regRootNode(r.root); const out = [ROOT_NAMES[r.root]];
  for (const p of r.parts) { const c = n && n.k ? n.k[lc(p)] : null; out.push(c ? c.n : p); n = regChild(n, p); }
  return out.join('\\');
}
class RegError extends Error { constructor(m) { super(m); } }
function regCheckWrite(path, tok) {
  const r = regParse(path);
  if (!r) throw new RegError('The system was unable to find the specified registry key or value.');
  const up = r.parts.map(lc);
  if (r.root === 'HKLM' && (up[0] === 'sam' || up[0] === 'security' || up[0] === 'hardware' || up[0] === 'bcd00000000')) throw new RegError('Access is denied.');
  if (r.root === 'HKCU') return r;
  if (r.root === 'HKU' && up[0] && lc(up[0]).startsWith(lc(curSid()))) return r;
  if (!tok.elevated) throw new RegError('Access is denied.');
  return r;
}
function regChanged(path, name, oldV, newV, type) {
  saveState(); bus.emit('reg', { path });
  if (name !== undefined && auditOn('objectAccess', true) && /\\(run|runonce|winlogon|services)\\?/i.test(path + '\\')) {
    secEvent(4657, Object.assign(subjUser(), { key: '\\REGISTRY\\' + regCanonical(path).replace(/^HKEY_LOCAL_MACHINE/, 'MACHINE').replace(/^HKEY_CURRENT_USER/, 'USER\\' + curSid()), name, oldType: type, oldV: oldV === undefined ? '-' : regStr(type, oldV), newType: type, newV: newV === undefined ? '-' : regStr(type, newV), op: oldV === undefined ? 'New registry value created' : newV === undefined ? 'Registry value deleted' : 'Existing registry value modified' }));
  }
  if (name !== undefined && newV !== undefined && typeof sysmonRegSet === 'function' && /\\(run|runonce|winlogon|services|policies|defender|scriptblocklogging|audit|explorer)\\?/i.test(path + '\\')) {
    sysmonRegSet(regCanonical(path) + '\\' + name, name, regStr(type, newV));
  }
}
function regSetValue(path, name, type, data, tok) {
  regCheckWrite(path, tok);
  const k = regKey(path);
  if (!k) throw new RegError('The system was unable to find the specified registry key or value.');
  const ln = k.lv && k.lv[lc(name)];
  const old = regValues(k).find(x => lc(x.n) === lc(name));
  if (ln) {
    const l = linkOf(ln.link);
    if (!l.set) throw new RegError(`Cannot edit ${name || '(Default)'}: Error writing the value's new contents.`);
    try { l.set(data); } catch (e) { throw new RegError(`Cannot edit ${name || '(Default)'}: Error writing the value's new contents.`); }
  } else {
    k.v[lc(name)] = { n: (k.v[lc(name)] || {}).n || name, t: type, d: data };
  }
  regChanged(path, name, old ? old.d : undefined, data, type);
}
function regDeleteValue(path, name, tok) {
  regCheckWrite(path, tok);
  const k = regKey(path);
  if (!k) throw new RegError('The system was unable to find the specified registry key or value.');
  const ln = k.lv && k.lv[lc(name)];
  const old = regValues(k).find(x => lc(x.n) === lc(name));
  if (!old) throw new RegError('The system was unable to find the specified registry key or value.');
  if (ln) { const l = linkOf(ln.link); if (!l.set) throw new RegError('Unable to delete all specified values.'); l.set(undefined); }
  else delete k.v[lc(name)];
  regChanged(path, name, old.d, undefined, old.t);
}
function regCreateKey(path, tok) {
  regCheckWrite(path, tok);
  const r = regParse(path);
  let n = regRootNode(r.root);
  for (const p of r.parts) {
    let c = regChild(n, p);
    if (!c) { c = RK(p); n.k[lc(p)] = c; }
    n = c;
  }
  regChanged(path);
  return n;
}
function regDeleteKey(path, tok) {
  regCheckWrite(path, tok);
  const r = regParse(path);
  if (!r.parts.length) throw new RegError('Access is denied.');
  const parent = regKey(ROOT_NAMES[r.root] + '\\' + r.parts.slice(0, -1).join('\\'));
  const name = r.parts[r.parts.length - 1];
  if (!parent || !parent.k[lc(name)]) throw new RegError('The system was unable to find the specified registry key or value.');
  const target = parent.k[lc(name)];
  if (target.lv || (target.k && Object.values(target.k).some(function deep(x) { return x.lv || Object.values(x.k || {}).some(deep); }))) throw new RegError('Unable to delete all specified values.');
  delete parent.k[lc(name)];
  regChanged(path);
}
function regRenameKey(path, newName, tok) {
  regCheckWrite(path, tok);
  const r = regParse(path);
  const parent = regKey(ROOT_NAMES[r.root] + '\\' + r.parts.slice(0, -1).join('\\'));
  const name = r.parts[r.parts.length - 1];
  const node = parent && parent.k[lc(name)];
  if (!node) throw new RegError('The system was unable to find the specified registry key or value.');
  if (node.lv) throw new RegError('The Registry Editor cannot rename ' + name + '. Error while renaming key.');
  if (parent.k[lc(newName)] && lc(newName) !== lc(name)) throw new RegError('The Registry Editor cannot rename ' + name + '. The specified key name already exists. Type another name and try again.');
  delete parent.k[lc(name)]; node.n = newName; parent.k[lc(newName)] = node;
  regChanged(path);
}
function regRenameValue(path, oldName, newName, tok) {
  regCheckWrite(path, tok);
  const k = regKey(path);
  if (k.lv && k.lv[lc(oldName)]) throw new RegError('The Registry Editor cannot rename ' + oldName + '. Error while renaming value.');
  const v = k.v[lc(oldName)];
  if (!v) throw new RegError('The system was unable to find the specified registry key or value.');
  if (k.v[lc(newName)] && lc(newName) !== lc(oldName)) throw new RegError('The Registry Editor cannot rename ' + oldName + '. The specified value name already exists. Type another name and try again.');
  delete k.v[lc(oldName)]; v.n = newName; k.v[lc(newName)] = v;
  regChanged(path, newName, undefined, v.d, v.t);
}
// internal (no permission checks): used by Windows itself
function regPut(path, name, type, data) {
  const r = regParse(path);
  let n = regRootNode(r.root);
  for (const p of r.parts) { let c = regChild(n, p); if (!c) { c = RK(p); n.k[lc(p)] = c; } n = c; }
  if (name !== undefined) n.v[lc(name)] = { n: name, t: type, d: data };
  saveState(); bus.emit('reg', { path });
  return n;
}
function regRemove(path, name) {
  const k = regKey(path);
  if (!k) return;
  if (name === undefined) {
    const r = regParse(path);
    const parent = regKey(ROOT_NAMES[r.root] + '\\' + r.parts.slice(0, -1).join('\\'));
    if (parent) delete parent.k[lc(r.parts[r.parts.length - 1])];
  } else delete k.v[lc(name)];
  saveState(); bus.emit('reg', { path });
}
function regStr(t, d) {
  if (d === undefined || d === null) return '(value not set)';
  if (t === DW) return '0x' + hex(dw(+d), 8) + ` (${dw(+d)})`;
  if (t === QW) return '0x' + hex(+d, 16) + ` (${+d})`;
  if (t === BI) return Array.isArray(d) ? (d.length ? d.map(x => hex(x, 2)).join(' ') : '(zero-length binary value)') : String(d);
  if (t === MU) return Array.isArray(d) ? d.join(' ') : String(d);
  return String(d);
}
// value of a user's hive, used for Run keys etc.
function hivePath(user) { return 'HKU\\' + userSid(user); }
