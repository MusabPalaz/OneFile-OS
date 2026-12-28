// ---------- machine state ----------
// ST = everything that survives closing the page (saved in localStorage).
// RT = what lives only while the machine is "on" (processes, windows, session).
const STORE_KEY = 'windows-lab-machine-v1';
const MASTER = 'Master', MASTER_PW = '1234';
const MACHINE_SID = 'S-1-5-21-3847592011-1290457836-2204718593';
const HW = {
  cpu: '12th Gen Intel(R) Core(TM) i5-12400', ghz: '2.50 GHz', cores: 6, logical: 12,
  ramMB: 16155, ramGB: '16.0 GB', usable: '15.8 GB',
  maker: 'WinLab Systems', model: 'WL-Desktop 5', bios: 'WinLab BIOS 1.12, 3/14/2025',
  disk: 'Samsung SSD 980 500GB', diskBytes: 499515465728,
  nic: 'Intel(R) Ethernet Connection (17) I219-V', mac: '3C-52-82-4F-1A-7E',
  ll6: 'fe80::8d3c:41b2:9e07:5a1f%12', gpu: 'Intel(R) UHD Graphics 770',
};
const OS = { name: 'Microsoft Windows 11 Pro', ver: '24H2', build: 26100, edition: 'Professional' };
let ST = null;
const RT = {
  on: false, session: null, procs: [], nextPid: 0, svc: {}, bootTime: 0, dnsCache: [],
  locked: false, lastInput: Date.now(), wins: [], clip: null, cwdByProc: {}, logonSeq: 0,
};

// ---------- filesystem node builders ----------
const SYS_DATE = Date.UTC(2024, 9, 4, 9, 12, 0);
function D(n, kids = [], o = {}) {
  const c = {};
  for (const k of kids) c[lc(k.n)] = k;
  return Object.assign({ n, d: 1, c, ct: o.ct || SYS_DATE, mt: o.mt || SYS_DATE }, o);
}
function F(n, s, o = {}) { return Object.assign({ n, s, ct: o.ct || SYS_DATE, mt: o.mt || SYS_DATE }, o); }
const MSW = { sig: 'Microsoft Windows', pub: 'Microsoft Corporation' };
// command-line programs added later (also added to machines saved by older versions, see migrateState)
const CMD_EXES = [
  ['attrib.exe', 23040, 'Attribute Utility'], ['icacls.exe', 36864, 'icacls'], ['findstr.exe', 36352, 'Find String (QGREP) Utility'], ['find.exe', 17408, 'Find String (grep) Utility'],
  ['more.com', 25600, 'More Utility'], ['sort.exe', 32256, 'Sort Utility'], ['tree.com', 20480, 'Tree Walk Utility'], ['timeout.exe', 30720, 'timeout - pauses command processing'],
  ['gpupdate.exe', 25088, 'Microsoft Windows Group Policy Update Utility'], ['certutil.exe', 1658880, 'CertUtil.exe'], ['quser.exe', 18944, 'Query User Utility'], ['qwinsta.exe', 19456, 'Query Session Utility'],
  ['query.exe', 24064, 'Query Utility'], ['tsdiscon.exe', 20480, 'Session Disconnection Utility'], ['clip.exe', 25600, 'Copies the data into clipboard'], ['where.exe', 51712, 'Where - Lists location of files'],
  ['HELP.EXE', 10240, 'Command line help utility'], ['auditpol.exe', 53248, 'Windows Audit Policy Management Tool'], ['netsh.exe', 96256, 'Network Command Shell'], ['vssadmin.exe', 162816, 'Command Line Interface for Microsoft Volume Shadow Copy Service'],
  ['resmon.exe', 98304, 'Resource Monitor'], ['tar.exe', 384000, 'bsdtar archive utility'],
  ['curl.exe', 524288, 'curl - transfer a URL'], ['ssh.exe', 948736, 'OpenSSH SSH client'],
  ['pktmon.exe', 196608, 'Packet Monitor'], ['msdt.exe', 143360, 'Microsoft Support Diagnostic Tool'],
];
function X(n, s, desc, o = {}) { return F(n, s, Object.assign({ desc, ver: '10.0.26100.1', acl: ACL_SYS }, MSW, o)); }
// ACL masks: R=1 W=2 X=4 D=8 P=16 ; F=31 M=15 RX=5
const A = { F: 31, M: 15, RX: 5, R: 1, W: 2, RW: 3, X: 4, D: 8, P: 16 };
const ACL_SYS = [{ p: 'TrustedInstaller', a: A.F }, { p: 'SYSTEM', a: A.RX }, { p: 'Administrators', a: A.RX }, { p: 'Users', a: A.RX }];
const ACL_WIN = [{ p: 'TrustedInstaller', a: A.F }, { p: 'SYSTEM', a: A.M }, { p: 'Administrators', a: A.M }, { p: 'Users', a: A.RX }];
const ACL_ROOT = [{ p: 'Administrators', a: A.F }, { p: 'SYSTEM', a: A.F }, { p: 'Users', a: A.RX }, { p: 'Authenticated Users', a: A.M }];
const ACL_PF = [{ p: 'TrustedInstaller', a: A.F }, { p: 'SYSTEM', a: A.M }, { p: 'Administrators', a: A.M }, { p: 'Users', a: A.RX }];
const userAcl = u => [{ p: 'SYSTEM', a: A.F }, { p: 'Administrators', a: A.F }, { p: u, a: A.F }];

const HOSTS_DEFAULT = `# Copyright (c) 1993-2009 Microsoft Corp.
#
# This is a sample HOSTS file used by Microsoft TCP/IP for Windows.
#
# This file contains the mappings of IP addresses to host names. Each
# entry should be kept on an individual line. The IP address should
# be placed in the first column followed by the corresponding host name.
# The IP address and the host name should be separated by at least one
# space.
#
# Additionally, comments (such as these) may be inserted on individual
# lines or following the machine name denoted by a '#' symbol.
#
# For example:
#
#      102.54.94.97     rhino.acme.com          # source server
#       38.25.63.10     x.acme.com              # x client host

# localhost name resolution is handled within DNS itself.
#	127.0.0.1       localhost
#	::1             localhost
`;
const IIS_DEFAULT_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>IIS Windows 11 — WINLAB-PC</title>
  <style>
    body { margin: 0; font-family: "Segoe UI", sans-serif; background: linear-gradient(135deg, #0b2a5b 0%, #155799 100%); color: #fff; min-height: 100vh; display: grid; place-items: center; }
    .box { background: rgba(255,255,255,.1); border: 1px solid rgba(255,255,255,.22); border-radius: 14px; padding: 36px 44px; max-width: 620px; text-align: center; box-shadow: 0 18px 48px rgba(0,0,0,.3); }
    h1 { margin: 0 0 8px; font-size: 34px; font-weight: 600; letter-spacing: -.5px; }
    .sub { opacity: .88; font-size: 15px; margin-bottom: 20px; }
    .pill { display: inline-block; background: rgba(0,0,0,.28); padding: 6px 14px; border-radius: 999px; font-family: Consolas, monospace; font-size: 13px; }
  </style>
</head>
<body>
  <div class="box">
    <h1>Internet Information Services 10.0</h1>
    <div class="sub">Default Web Site is running on <b>WINLAB-PC</b>.</div>
    <div class="pill">Root: C:\\inetpub\\wwwroot\\index.html</div>
  </div>
</body>
</html>
`;
const README = `Welcome to Windows Lab
======================

This is a simplified Windows 11 computer that runs inside a single file.
Nothing you do here touches your real computer. Break things, explore, try again.

  Computer name : WINLAB-PC
  User          : Master
  Password      : 1234   (this password can't be changed)

Where to start
--------------
  * Start button (bottom, middle)  -> all apps and a search box
  * Right-click the Start button   -> Task Manager, Event Viewer, Device Manager,
                                      Network Connections, Run ...
  * Run box (right-click Start > Run) understands real names, for example:
      cmd, powershell, notepad, taskmgr, regedit, control,
      eventvwr.msc, taskschd.msc, lusrmgr.msc, secpol.msc, gpedit.msc,
      devmgmt.msc, services.msc, ncpa.cpl, appwiz.cpl, sysdm.cpl, firewall.cpl

Things Windows remembers about you
----------------------------------
  * Sign out and sign in again, lock the screen and unlock it, type a wrong
    password ... then look in Event Viewer > Windows Logs > Security.
  * The small USB icon next to the clock plugs a USB flash drive in and out.

Your changes are saved in this browser. To start over:
  Settings > System > Recovery > Reset this PC
`;

function userProfile(u, t) {
  const o = { ct: t, mt: t };
  const ud = (n, kids = []) => D(n, kids, o);
  return D(u, [
    ud('3D Objects'), ud('Contacts'), ud('Desktop'), ud('Documents'), ud('Downloads'), ud('Favorites'), ud('Links'), ud('Music'), ud('Pictures'), ud('Saved Games'), ud('Searches'), ud('Videos'),
    D('AppData', [
      ud('Local', [ud('Microsoft', [ud('WindowsApps')]), ud('Temp')]),
      ud('LocalLow'),
      ud('Roaming', [ud('Microsoft', [ud('Windows', [ud('Start Menu', [ud('Programs', [ud('Startup')])]), ud('Recent')])])]),
    ], { a: 'h', ct: t, mt: t }),
    F('NTUSER.DAT', 2621440, { a: 'hs', ct: t, mt: t, lockedFile: true }),
  ], { acl: userAcl(u), ct: t, mt: t });
}

function buildFs(t0) {
  const day = 86400000;
  const tInst = t0, tU = t0 + 3600000;
  const master = userProfile(MASTER, tInst);
  const mc = master.c;
  mc.desktop.c['welcome to windows lab.txt'] = F('Welcome to Windows Lab.txt', README.length, { text: README, ct: tU, mt: tU });
  mc.documents.c['meeting notes.txt'] = F('Meeting notes.txt', 0, { text: 'Weekly meeting\n- Patch Tuesday is the 2nd Tuesday of every month\n- Check Event Viewer every morning\n- Do not share passwords\n', ct: tU + day, mt: tU + 2 * day });
  mc.documents.c['shopping list.txt'] = F('Shopping list.txt', 0, { text: 'milk\nbread\ncoffee\nUSB flash drive (32 GB)\n', ct: tU + 3 * day, mt: tU + 3 * day });
  mc.documents.c['projects'] = D('Projects', [F('plan.txt', 0, { text: 'Lab plan\n1. Learn Task Manager\n2. Learn Event Viewer\n3. Learn the Registry\n', ct: tU + 4 * day, mt: tU + 4 * day })], { ct: tU + 4 * day, mt: tU + 4 * day });
  mc.downloads.c['vlc-3.0.21-win64.exe'] = F('vlc-3.0.21-win64.exe', 44195616, { desc: 'VLC media player', sig: 'VideoLAN', pub: 'VideoLAN', ver: '3.0.21', ct: tU + day, mt: tU + day, zone: 3 });
  mc.downloads.c['7z2408-x64.exe'] = F('7z2408-x64.exe', 1598688, { desc: '7-Zip Installer', pub: 'Igor Pavlov', ver: '24.08', ct: tU + day, mt: tU + day, zone: 3 });
  mc.downloads.c['ubuntu-24.04.1-desktop-amd64.iso'] = F('ubuntu-24.04.1-desktop-amd64.iso', 6203355136, { ct: tU + 5 * day, mt: tU + 5 * day, zone: 3 });
  mc.downloads.c['report-2026.pdf'] = F('report-2026.pdf', 482113, { ct: tU + 6 * day, mt: tU + 6 * day, zone: 3 });
  mc.pictures.c['holiday.jpg'] = F('holiday.jpg', 3245112, { ct: tU + 2 * day, mt: tU + 2 * day });
  mc.pictures.c['screenshots'] = D('Screenshots', [], { ct: tU, mt: tU });
  mc.appdata.c.local.c.microsoft.c['onedrive'] = D('OneDrive', [F('OneDrive.exe', 4120880, { desc: 'Microsoft OneDrive', sig: 'Microsoft Corporation', pub: 'Microsoft Corporation', ver: '24.201.1006.0005' }), F('OneDriveStandaloneUpdater.exe', 3624960, { desc: 'Microsoft OneDrive Standalone Updater', sig: 'Microsoft Corporation', pub: 'Microsoft Corporation', ver: '24.201.1006.0005' })], { ct: tInst, mt: tInst });
  mc.appdata.c.local.c.temp.c['wct6f21.tmp'] = F('wct6F21.tmp', 0, { ct: tU, mt: tU });

  const sys32 = D('System32', [
    X('cmd.exe', 323584, 'Windows Command Processor'), X('conhost.exe', 1007616, 'Console Window Host'),
    X('notepad.exe', 201728, 'Notepad'), X('Taskmgr.exe', 1695744, 'Task Manager'), X('mmc.exe', 2469888, 'Microsoft Management Console'),
    X('svchost.exe', 57360, 'Host Process for Windows Services'), X('lsass.exe', 85336, 'Local Security Authority Process'),
    X('csrss.exe', 18960, 'Client Server Runtime Process'), X('smss.exe', 155648, 'Windows Session Manager'), X('wininit.exe', 438272, 'Windows Start-Up Application'),
    X('winlogon.exe', 905216, 'Windows Logon Application'), X('services.exe', 724136, 'Services and Controller app'), X('dwm.exe', 122880, 'Desktop Window Manager'),
    X('RuntimeBroker.exe', 139264, 'Runtime Broker'), X('sihost.exe', 131072, 'Shell Infrastructure Host'), X('taskhostw.exe', 98304, 'Host Process for Windows Tasks'),
    X('ctfmon.exe', 14336, 'CTF Loader'), X('fontdrvhost.exe', 856064, 'Usermode Font Driver Host'), X('spoolsv.exe', 1072128, 'Spooler SubSystem App'),
    X('SearchIndexer.exe', 946176, 'Microsoft Windows Search Indexer'), X('SecurityHealthService.exe', 1294336, 'Windows Security Health Service'), X('SecurityHealthSystray.exe', 93696, 'Windows Security notification icon'),
    X('userinit.exe', 32768, 'Userinit Logon Application'), X('LogonUI.exe', 12288, 'Windows Logon User Interface Host'), X('dllhost.exe', 20480, 'COM Surrogate'), X('consent.exe', 172032, 'Consent UI for administrative applications'),
    ...CMD_EXES.map(([n, s, d]) => X(n, s, d)),
    X('PING.EXE', 22016, 'TCP/IP Ping Command'), X('ipconfig.exe', 35840, 'IP Configuration Utility'), X('whoami.exe', 74752, 'whoami - displays logged on user information'), X('HOSTNAME.EXE', 14848, 'Hostname APP'),
    X('NETSTAT.EXE', 39936, 'TCP/IP Netstat Command'), X('TRACERT.EXE', 19456, 'Trace Route Command'), X('nslookup.exe', 101888, 'nslookup'), X('tasklist.exe', 86528, 'Lists the current running tasks'), X('taskkill.exe', 86016, 'Terminates Processes'),
    X('net.exe', 59392, 'Net Command'), X('net1.exe', 172032, 'Net Command'), X('schtasks.exe', 236544, 'Task Scheduler Configuration Tool'), X('reg.exe', 77824, 'Registry Console Tool'), X('sc.exe', 72704, 'Service Control Manager Configuration Tool'),
    X('wevtutil.exe', 237568, 'Eventing Command Line Utility'), X('systeminfo.exe', 90624, 'Displays system information'), X('shutdown.exe', 26624, 'Windows Shutdown and Annotation Tool'), X('control.exe', 145408, 'Windows Control Panel'),
    X('mstsc.exe', 3635200, 'Remote Desktop Connection'), X('diskpart.exe', 223232, 'DiskPart'), X('defrag.exe', 112640, 'Disk Defragmenter Module'), X('winver.exe', 48640, 'Version Reporter Applet'), X('ARP.EXE', 30208, 'TCP/IP Arp Command'), X('ROUTE.EXE', 24064, 'TCP/IP Route Command'), X('getmac.exe', 79872, 'Displays NIC MAC information'),
    X('eventvwr.exe', 92160, 'Event Viewer Snapin Launcher'), X('SystemPropertiesAdvanced.exe', 86016, 'Change System Settings'), X('MpCmdRun.exe', 1515864, 'Microsoft Malware Protection Command Line Utility'), X('usoclient.exe', 77824, 'UsoClient'), X('cleanmgr.exe', 397312, 'Disk Space Cleanup Manager for Windows'),
    X('eventvwr.msc', 145127, 'Event Viewer'), X('taskschd.msc', 145127, 'Task Scheduler'), X('lusrmgr.msc', 144909, 'Local Users and Groups'), X('secpol.msc', 120942, 'Local Security Policy'), X('gpedit.msc', 147439, 'Local Group Policy Editor'),
    X('devmgmt.msc', 145059, 'Device Manager'), X('services.msc', 92746, 'Services'),
    X('ncpa.cpl', 5632, 'Network Connections Control-Panel Stub'), X('appwiz.cpl', 650752, 'Shell Application Manager'), X('sysdm.cpl', 135680, 'System Applet for the Control Panel'), X('Firewall.cpl', 4096, 'Windows Defender Firewall Control Panel DLL Launching Stub'),
    X('kernel32.dll', 815976, 'Windows NT BASE API Client DLL'), X('ntdll.dll', 2507232, 'NT Layer DLL'), X('user32.dll', 1844112, 'Multi-User Windows USER API Client DLL'), X('advapi32.dll', 728288, 'Advanced Windows 32 Base API'),
    X('ntoskrnl.exe', 12054984, 'NT Kernel & System'),
    D('drivers', [
      D('etc', [F('hosts', HOSTS_DEFAULT.length, { text: HOSTS_DEFAULT, acl: [{ p: 'Administrators', a: A.F }, { p: 'SYSTEM', a: A.F }, { p: 'Users', a: A.RX }] }),
        F('lmhosts.sam', 3683, { text: '# This is a sample LMHOSTS file used by the Microsoft TCP/IP for Windows.\n' }),
        F('networks', 407, { text: '# This file contains network name/network number mappings for\n# local networks. Network numbers are recognized in dotted decimal form.\n\nloopback             127\ncampus               284.122.107\nlondon               284.122.108\n' }),
        F('protocol', 1358, { text: '# This file contains the Internet protocols as defined by RFC 1700\n\nip       0     IP       # Internet protocol\nicmp     1     ICMP     # Internet control message protocol\ntcp      6     TCP      # Transmission control protocol\nudp      17    UDP      # User datagram protocol\n' }),
        F('services', 17635, { text: '# This file contains port numbers for well-known services defined by IANA\n\nftp-data          20/tcp                           #FTP, data\nftp               21/tcp                           #FTP. control\nssh               22/tcp                           #SSH Remote Login Protocol\ntelnet            23/tcp\nsmtp              25/tcp    mail                   #Simple Mail Transfer Protocol\ndomain            53/tcp                           #Domain Name Server\ndomain            53/udp                           #Domain Name Server\nhttp              80/tcp    www www-http           #World Wide Web\nkerberos         88/tcp    krb5 kerberos-sec      #Kerberos\npop3             110/tcp                           #Post Office Protocol - Version 3\nepmap            135/tcp    loc-srv                #DCE endpoint resolution\nnetbios-ssn      139/tcp    nbsession              #NETBIOS session service\nhttps            443/tcp    MCom                   #HTTP over TLS/SSL\nmicrosoft-ds     445/tcp\nms-wbt-server   3389/tcp                           #MS WBT Server\n' }),
      ]),
      X('ntfs.sys', 3446128, 'NT File System Driver'), X('tcpip.sys', 3519824, 'TCP/IP Driver'), X('usbstor.sys', 89464, 'USB Mass Storage Class Driver'),
    ]),
    D('config', [F('SAM', 65536, { lockedFile: true }), F('SECURITY', 65536, { lockedFile: true }), F('SOFTWARE', 92274688, { lockedFile: true }), F('SYSTEM', 20185088, { lockedFile: true }), F('DEFAULT', 524288, { lockedFile: true }),
      D('systemprofile', [], { a: 'h' })], { acl: [{ p: 'SYSTEM', a: A.F }, { p: 'Administrators', a: A.F }, { p: 'Users', a: A.RX }] }),
    D('winevt', [D('Logs', [], { acl: [{ p: 'SYSTEM', a: A.F }, { p: 'Administrators', a: A.F }, { p: 'EventLog', a: A.F }] })]),
    D('Tasks', [], { acl: [{ p: 'SYSTEM', a: A.F }, { p: 'Administrators', a: A.F }] }),
    D('WindowsPowerShell', [D('v1.0', [X('powershell.exe', 455680, 'Windows PowerShell')])]),
    D('inetsrv', [X('InetMgr.exe', 184320, 'IIS Manager'), X('w3wp.exe', 40960, 'IIS Worker Process')]),
    D('LogFiles', []), D('spool', [D('PRINTERS', [])]), D('wbem', [X('WmiPrvSE.exe', 559104, 'WMI Provider Host')]),
  ], { acl: ACL_WIN });

  const windows = D('Windows', [
    sys32,
    D('SysWOW64', [X('cmd.exe', 288256, 'Windows Command Processor'), X('notepad.exe', 199168, 'Notepad')], { acl: ACL_WIN }),
    X('explorer.exe', 5509120, 'Windows Explorer'), X('regedit.exe', 370688, 'Registry Editor'), X('notepad.exe', 201728, 'Notepad'), X('HelpPane.exe', 1072640, 'Microsoft Help and Support'),
    F('win.ini', 92, { text: '; for 16-bit app support\n[fonts]\n[extensions]\n[mci extensions]\n[files]\n[Mail]\nMAPI=1\n' }), F('system.ini', 219, { text: '; for 16-bit app support\n[386Enh]\nwoafont=dosapp.fon\nEGA80WOA.FON=EGA80WOA.FON\n\n[drivers]\nwave=mmdrv.dll\ntimer=timer.drv\n\n[mci]\n' }),
    D('Temp', [F('MpCmdRun.log', 81920, { text: 'MpCmdRun: Command Line: "C:\\Program Files\\Windows Defender\\MpCmdRun.exe" -wdenable\nStart Time: ...\nMpCmdRun: End Time\n' })], { acl: [{ p: 'SYSTEM', a: A.F }, { p: 'Administrators', a: A.F }, { p: 'Users', a: A.W | A.X }] }),
    D('Web', [D('Wallpaper', [D('Windows', [F('img0.jpg', 1284901), F('img19.jpg', 2417665)])])]),
    D('Logs', [D('CBS', [F('CBS.log', 9437184, { text: 'Info  CBS  Loaded Servicing Stack v10.0.26100.2314 with Core: C:\\Windows\\winsxs\\amd64_microsoft-windows-servicingstack\\cbscore.dll\n' })]), D('WindowsUpdate', [])]),
    D('Fonts', [F('arial.ttf', 1036584), F('consola.ttf', 459180), F('segoeui.ttf', 978920)]),
    D('Prefetch', [], { acl: [{ p: 'SYSTEM', a: A.F }, { p: 'Administrators', a: A.F }] }),
    D('SoftwareDistribution', [D('Download', [])]),
    D('WinSxS', [], {}),
  ], { acl: ACL_WIN });

  const pf = (n, kids) => D(n, kids, { acl: ACL_PF });
  const progFiles = D('Program Files', [
    pf('7-Zip', [F('7zFM.exe', 1000960, { desc: '7-Zip File Manager', pub: 'Igor Pavlov', ver: '24.08' }), F('7z.exe', 556544, { desc: '7-Zip Console', pub: 'Igor Pavlov', ver: '24.08' }), F('Uninstall.exe', 15360, { pub: 'Igor Pavlov' })]),
    pf('VideoLAN', [D('VLC', [F('vlc.exe', 993856, { desc: 'VLC media player', sig: 'VideoLAN', pub: 'VideoLAN', ver: '3.0.21' }), F('uninstall.exe', 289928, { pub: 'VideoLAN', sig: 'VideoLAN' })])]),
    pf('Notepad++', [F('notepad++.exe', 8262744, { desc: 'Notepad++', sig: 'Notepad++', pub: 'Don HO don.h@free.fr', ver: '8.7.1' }), F('uninstall.exe', 268392, { sig: 'Notepad++' })]),
    pf('PuTTY', [F('putty.exe', 1298432, { desc: 'SSH, Telnet, Rlogin, and SUPDUP client', sig: 'Simon Tatham', pub: 'Simon Tatham', ver: '0.81' }), F('plink.exe', 819200, { desc: 'Command-line interface to the PuTTY back ends', sig: 'Simon Tatham', pub: 'Simon Tatham', ver: '0.81' })]),
    pf('Packet Tracer 8.2', [D('bin', [F('PacketTracer.exe', 112451584, { desc: 'Packet Tracer Network Simulator', sig: 'WinLab Networks', pub: 'WinLab Networks', ver: '8.2.2.0400' })]), D('saves', [])]),
    pf('Wireshark', [F('Wireshark.exe', 68421120, { desc: 'Wireshark Network Protocol Analyzer', sig: 'Wireshark Foundation', pub: 'Wireshark Foundation', ver: '4.4.1' })]),
    pf('Windows Defender', [F('MsMpEng.exe', 133960, { desc: 'Antimalware Service Executable', sig: 'Microsoft Windows Publisher', pub: 'Microsoft Corporation', ver: '4.18.24090.11' }), F('MpCmdRun.exe', 1515864, { desc: 'Microsoft Malware Protection Command Line Utility', sig: 'Microsoft Windows Publisher', pub: 'Microsoft Corporation' })]),
    pf('Common Files', [D('microsoft shared', [])]),
    pf('WindowsApps', []),
  ], { acl: ACL_PF });
  const progFiles86 = D('Program Files (x86)', [
    pf('Microsoft', [D('Edge', [D('Application', [F('msedge.exe', 4132904, { desc: 'Microsoft Edge', sig: 'Microsoft Corporation', pub: 'Microsoft Corporation', ver: '131.0.2903.70' })])]),
      D('EdgeUpdate', [F('MicrosoftEdgeUpdate.exe', 216712, { desc: 'Microsoft Edge Update', sig: 'Microsoft Corporation', pub: 'Microsoft Corporation', ver: '1.3.195.31' })])]),
    pf('Common Files', []),
  ], { acl: ACL_PF });
  const users = D('Users', [
    master,
    D('Public', [D('Desktop', [], { a: 'h' }), D('Documents', []), D('Downloads', []), D('Music', []), D('Pictures', []), D('Videos', [])], { acl: [{ p: 'Administrators', a: A.F }, { p: 'SYSTEM', a: A.F }, { p: 'Everyone', a: A.RX }, { p: 'Users', a: A.M }] }),
    D('Default', [D('AppData', [D('Local', []), D('Roaming', [])], { a: 'h' }), D('Desktop', []), D('Documents', []), D('Downloads', []), F('NTUSER.DAT', 262144, { a: 'h' })], { a: 'h', acl: [{ p: 'Administrators', a: A.F }, { p: 'SYSTEM', a: A.F }, { p: 'Everyone', a: A.RX }] }),
    F('desktop.ini', 174, { a: 'hs', text: '[.ShellClassInfo]\nLocalizedResourceName=@%SystemRoot%\\system32\\shell32.dll,-21813\n' }),
  ], { acl: [{ p: 'Administrators', a: A.F }, { p: 'SYSTEM', a: A.F }, { p: 'Users', a: A.RX }, { p: 'Everyone', a: A.RX }] });
  const programData = D('ProgramData', [
    D('Microsoft', [D('Windows', [D('Start Menu', [D('Programs', [D('StartUp', [])])])]), D('Windows Defender', [])]),
    D('Package Cache', []),
  ], { a: 'h', acl: [{ p: 'SYSTEM', a: A.F }, { p: 'Administrators', a: A.F }, { p: 'Users', a: A.RX | A.W }] });
  const inetpub = D('inetpub', [
    D('wwwroot', [
      F('index.html', IIS_DEFAULT_HTML.length, { text: IIS_DEFAULT_HTML }),
      F('iisstart.htm', IIS_DEFAULT_HTML.length, { text: IIS_DEFAULT_HTML }),
    ], { acl: [{ p: 'SYSTEM', a: A.F }, { p: 'Administrators', a: A.F }, { p: 'Users', a: A.RX }] }),
    D('logs', [D('LogFiles', [D('W3SVC1', [])])]),
  ], { acl: [{ p: 'SYSTEM', a: A.F }, { p: 'Administrators', a: A.F }, { p: 'Users', a: A.RX }] });
  const root = D('C:', [
    D('$Recycle.Bin', [], { a: 'hs' }), inetpub, D('PerfLogs', []), progFiles, progFiles86, programData, users, windows,
    D('System Volume Information', [], { a: 'hs', acl: [{ p: 'SYSTEM', a: A.F }] }),
    F('pagefile.sys', 2550136832, { a: 'hs', lockedFile: true, ct: tInst, mt: tInst }),
    F('swapfile.sys', 16777216, { a: 'hs', lockedFile: true, ct: tInst, mt: tInst }),
    F('DumpStack.log.tmp', 12288, { a: 'hs', lockedFile: true }),
  ], { acl: ACL_ROOT });
  return root;
}

// ---------- services ----------
// st: A auto, D delayed, M manual, T manual trigger, X disabled ; run: running at boot ; host: svchost group or exe
const SVCS = [
  ['Appinfo', 'Application Information', 'Facilitates the running of interactive applications with additional administrative privileges.', 'T', 1, 'netsvcs'],
  ['AudioSrv', 'Windows Audio', 'Manages audio for Windows-based programs.', 'A', 1, 'LocalServiceNetworkRestricted', 'LOCAL SERVICE'],
  ['BFE', 'Base Filtering Engine', 'The Base Filtering Engine (BFE) is a service that manages firewall and Internet Protocol security (IPsec) policies.', 'A', 1, 'LocalServiceNoNetworkFirewall', 'LOCAL SERVICE'],
  ['BrokerInfrastructure', 'Background Tasks Infrastructure Service', 'Windows infrastructure service that controls which background tasks can run on the system.', 'A', 1, 'DcomLaunch'],
  ['CryptSvc', 'Cryptographic Services', 'Provides key management services and confirms the signatures of Windows files.', 'A', 1, 'NetworkService', 'NETWORK SERVICE'],
  ['DcomLaunch', 'DCOM Server Process Launcher', 'Launches COM and DCOM servers in response to object activation requests.', 'A', 1, 'DcomLaunch'],
  ['Dhcp', 'DHCP Client', 'Registers and updates IP addresses and DNS records for this computer.', 'A', 1, 'LocalServiceNetworkRestricted', 'LOCAL SERVICE'],
  ['Dnscache', 'DNS Client', 'The DNS Client service (dnscache) caches Domain Name System (DNS) names and registers the full computer name for this computer.', 'A', 1, 'NetworkService', 'NETWORK SERVICE'],
  ['DPS', 'Diagnostic Policy Service', 'Enables problem detection, troubleshooting and resolution for Windows components.', 'D', 1, 'LocalServiceNoNetwork', 'LOCAL SERVICE'],
  ['EventLog', 'Windows Event Log', 'This service manages events and event logs. It supports logging events, querying events, subscribing to events, archiving event logs, and managing event metadata.', 'A', 1, 'LocalServiceNetworkRestricted', 'LOCAL SERVICE'],
  ['EventSystem', 'COM+ Event System', 'Supports System Event Notification Service (SENS), which provides automatic distribution of events to subscribing COM components.', 'A', 1, 'LocalService', 'LOCAL SERVICE'],
  ['FontCache', 'Windows Font Cache Service', 'Optimizes performance of applications by caching commonly used font data.', 'A', 1, 'LocalService', 'LOCAL SERVICE'],
  ['gpsvc', 'Group Policy Client', 'The service is responsible for applying settings configured by administrators for the computer and users through the Group Policy component.', 'T', 1, 'netsvcs'],
  ['iphlpsvc', 'IP Helper', 'Provides tunnel connectivity using IPv6 transition technologies.', 'A', 1, 'NetSvcs'],
  ['LanmanServer', 'Server', 'Supports file, print, and named-pipe sharing over the network for this computer.', 'A', 1, 'smbsvcs'],
  ['LanmanWorkstation', 'Workstation', 'Creates and maintains client network connections to remote servers using the SMB protocol.', 'A', 1, 'NetworkService', 'NETWORK SERVICE'],
  ['LSM', 'Local Session Manager', 'Core Windows Service that manages local user sessions.', 'A', 1, 'DcomLaunch'],
  ['mpssvc', 'Windows Defender Firewall', 'Windows Defender Firewall helps protect your computer by preventing unauthorized users from gaining access to your computer through the Internet or a network.', 'A', 1, 'LocalServiceNoNetworkFirewall', 'LOCAL SERVICE'],
  ['Netman', 'Network Connections', 'Manages objects in the Network and Dial-Up Connections folder, in which you can view both local area network and remote connections.', 'M', 0, 'LocalSystemNetworkRestricted'],
  ['netprofm', 'Network List Service', 'Identifies the networks to which the computer has connected, collects and stores properties for these networks.', 'M', 1, 'LocalService', 'LOCAL SERVICE'],
  ['NlaSvc', 'Network Location Awareness', 'Collects and stores configuration information for the network and notifies programs when this information is modified.', 'A', 1, 'NetworkService', 'NETWORK SERVICE'],
  ['nsi', 'Network Store Interface Service', 'This service delivers network notifications (e.g. interface addition/deleting etc) to user mode clients.', 'A', 1, 'LocalService', 'LOCAL SERVICE'],
  ['PlugPlay', 'Plug and Play', 'Enables a computer to recognize and adapt to hardware changes with little or no user input.', 'M', 1, 'DcomLaunch'],
  ['Power', 'Power', 'Manages power policy and power policy notification delivery.', 'A', 1, 'DcomLaunch'],
  ['ProfSvc', 'User Profile Service', 'This service is responsible for loading and unloading user profiles.', 'A', 1, 'netsvcs'],
  ['RpcEptMapper', 'RPC Endpoint Mapper', 'Resolves RPC interfaces identifiers to transport endpoints.', 'A', 1, 'RPCSS', 'NETWORK SERVICE'],
  ['RpcSs', 'Remote Procedure Call (RPC)', 'The RPCSS service is the Service Control Manager for COM and DCOM servers.', 'A', 1, 'rpcss', 'NETWORK SERVICE'],
  ['SamSs', 'Security Accounts Manager', 'The startup of this service signals other services that the Security Accounts Manager (SAM) is ready to accept requests.', 'A', 1, '@lsass'],
  ['Schedule', 'Task Scheduler', 'Enables a user to configure and schedule automated tasks on this computer.', 'A', 1, 'netsvcs'],
  ['SecurityHealthService', 'Windows Security Service', 'Windows Security Service handles unified device protection and health information.', 'M', 1, '@SecurityHealthService.exe'],
  ['SENS', 'System Event Notification Service', 'Monitors system events and notifies subscribers to COM+ Event System of these events.', 'A', 1, 'netsvcs'],
  ['Spooler', 'Print Spooler', 'This service spools print jobs and handles interaction with the printer.', 'A', 1, '@spoolsv.exe'],
  ['SysMain', 'SysMain', 'Maintains and improves system performance over time.', 'A', 1, 'LocalSystemNetworkRestricted'],
  ['TermService', 'Remote Desktop Services', 'Allows users to connect interactively to a remote computer. Remote Desktop and Remote Desktop Session Host Server depend on this service.', 'M', 0, 'termsvcs', 'NETWORK SERVICE'],
  ['Themes', 'Themes', 'Provides user experience theme management.', 'A', 1, 'netsvcs'],
  ['TrkWks', 'Distributed Link Tracking Client', 'Maintains links between NTFS files within a computer or across computers in a network.', 'A', 1, 'LocalSystemNetworkRestricted'],
  ['UserManager', 'User Manager', 'User Manager provides the runtime components required for multi-user interaction.', 'A', 1, 'netsvcs'],
  ['W32Time', 'Windows Time', 'Maintains date and time synchronization on all clients and servers in the network.', 'T', 0, 'LocalService', 'LOCAL SERVICE'],
  ['WinDefend', 'Microsoft Defender Antivirus Service', 'Helps protect users from malware and other potentially unwanted software.', 'A', 1, '@MsMpEng.exe'],
  ['Winmgmt', 'Windows Management Instrumentation', 'Provides a common interface and object model to access management information about operating system, devices, applications and services.', 'A', 1, 'netsvcs'],
  ['WinRM', 'Windows Remote Management (WS-Management)', 'Windows Remote Management (WinRM) service implements the WS-Management protocol for remote management.', 'M', 0, 'NetworkService', 'NETWORK SERVICE'],
  ['W3SVC', 'World Wide Web Publishing Service', 'Provides Web connectivity and administration through the Internet Information Services Manager.', 'A', 1, 'iissvcs'],
  ['WSearch', 'Windows Search', 'Provides content indexing, property caching, and search results for files, e-mail, and other content.', 'D', 1, '@SearchIndexer.exe'],
  ['wuauserv', 'Windows Update', 'Enables the detection, download, and installation of updates for Windows and other programs.', 'T', 0, 'netsvcs'],
  ['edgeupdate', 'Microsoft Edge Update Service (edgeupdate)', 'Keeps your Microsoft software up to date.', 'D', 0, '@MicrosoftEdgeUpdate.exe'],
].map(([name, disp, desc, st, run, host, acct]) => ({ name, disp, desc, st, run: !!run, host, acct: acct || 'Local System' }));
const SVC_START = { A: 'Automatic', D: 'Automatic (Delayed Start)', M: 'Manual', T: 'Manual (Trigger Start)', X: 'Disabled' };
const SVC_REG = { A: 2, D: 2, M: 3, T: 3, X: 4 };

// ---------- devices ----------
const DEVS = [
  ['audio', 'Audio inputs and outputs', 'speaker', [['spk', 'Speakers (Realtek(R) Audio)', 'Realtek'], ['mic', 'Microphone (Realtek(R) Audio)', 'Realtek']]],
  ['computer', 'Computer', 'pc', [['acpi', 'ACPI x64-based PC', '(Standard computers)']]],
  ['disk', 'Disk drives', 'storage', [['ssd', HW.disk, '(Standard disk drives)']]],
  ['display', 'Display adapters', 'gpu', [['gpu', HW.gpu, 'Intel Corporation']]],
  ['keyboard', 'Keyboards', 'keyboard', [['kbd', 'HID Keyboard Device', '(Standard keyboards)']]],
  ['mouse', 'Mice and other pointing devices', 'mouse', [['mse', 'HID-compliant mouse', 'Microsoft']]],
  ['monitor', 'Monitors', 'monitor', [['mon', 'Generic PnP Monitor', '(Standard monitor types)']]],
  ['net', 'Network adapters', 'ethernet', [['nic', HW.nic, 'Intel'], ['wanip', 'WAN Miniport (IP)', 'Microsoft'], ['wanip6', 'WAN Miniport (IPv6)', 'Microsoft']]],
  ['cpu', 'Processors', 'chip', Array.from({ length: HW.logical }, (_, i) => ['cpu' + i, HW.cpu, 'Intel'])],
  ['security', 'Security devices', 'tpm', [['tpm', 'Trusted Platform Module 2.0', 'Microsoft']]],
  ['storage', 'Storage controllers', 'storage', [['nvme', 'Standard NVM Express Controller', 'Standard NVM Express Controller']]],
  ['system', 'System devices', 'pc', [['pci', 'PCI Express Root Complex', '(Standard system devices)'], ['rtc', 'System CMOS/real time clock', '(Standard system devices)'], ['timer', 'High precision event timer', '(Standard system devices)']]],
  ['usb', 'Universal Serial Bus controllers', 'usb', [['xhci', 'Intel(R) USB 3.20 eXtensible Host Controller - 1.20 (Microsoft)', 'Generic USB xHCI Host Controller'], ['roothub', 'USB Root Hub (USB 3.0)', '(Standard USB HUBs)']]],
];
const USB_DEV = { vendor: 'SanDisk', product: 'Cruzer Blade', rev: '1.00', serial: '4C530001230508105464', vid: '0781', pid: '5567', label: 'SANDISK', size: 32010928128 };

// ---------- installed programs ----------
function basePrograms(t0) {
  const d = t0 + 3600000;
  return [
    { id: '7zip', name: '7-Zip 24.08 (x64)', pub: 'Igor Pavlov', ver: '24.08', kb: 5859, t: d + 86400000, exe: 'C:\\Program Files\\7-Zip\\7zFM.exe', dir: 'C:\\Program Files\\7-Zip', icon: 'sevenzip', menu: '7-Zip File Manager', key: '7-Zip' },
    { id: 'vlc', name: 'VLC media player', pub: 'VideoLAN', ver: '3.0.21', kb: 172410, t: d + 86400000, exe: 'C:\\Program Files\\VideoLAN\\VLC\\vlc.exe', dir: 'C:\\Program Files\\VideoLAN', icon: 'vlc', menu: 'VLC media player', key: 'VLC media player' },
    { id: 'npp', name: 'Notepad++ (64-bit x64)', pub: 'Notepad++ Team', ver: '8.7.1', kb: 14772, t: d + 2 * 86400000, exe: 'C:\\Program Files\\Notepad++\\notepad++.exe', dir: 'C:\\Program Files\\Notepad++', icon: 'npp', menu: 'Notepad++', key: 'Notepad++' },
    { id: 'putty', name: 'PuTTY release 0.81 (64-bit)', pub: 'Simon Tatham', ver: '0.81.0.0', kb: 3840, t: d + 2 * 86400000, exe: 'C:\\Program Files\\PuTTY\\putty.exe', dir: 'C:\\Program Files\\PuTTY', icon: 'putty', menu: 'PuTTY', key: 'PuTTY_is1' },
    { id: 'packettracer', name: 'Packet Tracer 8.2 (64-bit)', pub: 'WinLab Networks', ver: '8.2.2', kb: 482304, t: d + 2 * 86400000, exe: 'C:\\Program Files\\Packet Tracer 8.2\\bin\\PacketTracer.exe', dir: 'C:\\Program Files\\Packet Tracer 8.2', icon: 'packettracer', menu: 'Packet Tracer', key: 'Packet Tracer' },
    { id: 'wireshark', name: 'Wireshark 4.4.1 (64-bit)', pub: 'Wireshark Foundation', ver: '4.4.1', kb: 196400, t: d + 2 * 86400000, exe: 'C:\\Program Files\\Wireshark\\Wireshark.exe', dir: 'C:\\Program Files\\Wireshark', icon: 'wireshark', menu: 'Wireshark', key: 'Wireshark' },
    { id: 'edge', name: 'Microsoft Edge', pub: 'Microsoft Corporation', ver: '131.0.2903.70', kb: 593920, t: t0, exe: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', icon: 'edge', key: 'Microsoft Edge', fixed: true },
    { id: 'onedrive', name: 'Microsoft OneDrive', pub: 'Microsoft Corporation', ver: '24.201.1006.0005', kb: 301056, t: t0, icon: 'onedrive', key: 'OneDriveSetup.exe', user: true },
    { id: 'vcredist', name: 'Microsoft Visual C++ 2015-2022 Redistributable (x64) - 14.40.33810', pub: 'Microsoft Corporation', ver: '14.40.33810.0', kb: 20520, t: t0, icon: 'programs', key: '{5af95fd8-a22e-458f-acee-c61bd787178e}', msi: true },
    { id: 'healthtools', name: 'Microsoft Update Health Tools', pub: 'Microsoft Corporation', ver: '5.72.0.0', kb: 1024, t: t0, icon: 'programs', key: '{1FC1A6C2-576E-489A-9B4A-92D21F542136}', msi: true },
  ];
}

// ---------- new machine ----------
function createMachine() {
  const now = Date.now();
  const t0 = now - 14 * 86400000 - randInt(0, 3) * 3600000; // "installed" two weeks ago
  const tz = detectTz();
  const st = {
    v: 1, created: now, installedAt: t0, hostname: 'WINLAB-PC', pendingHostname: null, tz,
    cleanShutdown: true, boots: 0, lastBoot: 0, lastShutdown: 0,
    users: [
      { rid: 500, name: 'Administrator', full: '', desc: 'Built-in account for administering the computer/domain', pw: '', disabled: true, builtin: true, created: t0 },
      { rid: 501, name: 'Guest', full: '', desc: 'Built-in account for guest access to the computer/domain', pw: '', disabled: true, builtin: true, created: t0 },
      { rid: 503, name: 'DefaultAccount', full: '', desc: 'A user account managed by the system.', pw: '', disabled: true, builtin: true, created: t0 },
      { rid: 504, name: 'WDAGUtilityAccount', full: '', desc: 'A user account managed and used by the system for Windows Defender Application Guard scenarios.', pw: 'x', disabled: true, builtin: true, created: t0 },
      { rid: 1001, name: MASTER, full: 'Master', desc: '', pw: MASTER_PW, disabled: false, fixed: true, created: t0, pwSet: t0, profile: true, neverExpires: true, logons: 0 },
    ],
    nextRid: 1002,
    groups: [
      { name: 'Administrators', rid: 544, desc: 'Administrators have complete and unrestricted access to the computer/domain', members: ['Administrator', MASTER] },
      { name: 'Backup Operators', rid: 551, desc: 'Backup Operators can override security restrictions for the sole purpose of backing up or restoring files', members: [] },
      { name: 'Device Owners', rid: 583, desc: 'Members of this group can change system-wide settings.', members: [] },
      { name: 'Event Log Readers', rid: 573, desc: 'Members of this group can read event logs from local machine', members: [] },
      { name: 'Guests', rid: 546, desc: 'Guests have the same access as members of the Users group by default, except for the Guest account which is further restricted', members: ['Guest'] },
      { name: 'Network Configuration Operators', rid: 556, desc: 'Members in this group can have some administrative privileges to manage configuration of networking features', members: [] },
      { name: 'Performance Log Users', rid: 559, desc: 'Members of this group may schedule logging of performance counters, enable trace providers, and collect event traces both locally and via remote access to this computer', members: [] },
      { name: 'Power Users', rid: 547, desc: 'Power Users are included for backwards compatibility and possess limited administrative powers', members: [] },
      { name: 'Remote Desktop Users', rid: 555, desc: 'Members in this group are granted the right to logon remotely', members: [] },
      { name: 'Remote Management Users', rid: 580, desc: 'Members of this group can access WMI resources over management protocols (such as WS-Management via the Windows Remote Management service).', members: [] },
      { name: 'Users', rid: 545, desc: 'Users are prevented from making accidental or intentional system-wide changes and can run most applications', members: [MASTER] },
    ],
    cfg: {
      pw: { history: 0, maxAge: 42, minAge: 0, minLen: 0, complex: false, reversible: false },
      lockout: { threshold: 10, duration: 10, reset: 10, admin: true },
      audit: { accountLogon: 'S', accountMgmt: 'S', dsAccess: '', logon: 'SF', objectAccess: '', policyChange: 'S', privilegeUse: '', processTracking: '', system: 'S' },
      gp: { inactivity: 0, legalTitle: '', legalText: '', hideLastUser: false, noAutoplay: 'nc', noCmd: 'nc', noRegedit: 'nc', noControlPanel: 'nc', uacAdmin: 5, lua: true, luaActive: true },
      autoplay: { on: true, removable: 'ask' },
      rdp: false, rdpPort: 3389, rdpNla: true,
      fw: { private: true, public: true, rules: { 'Core Networking': true, 'File and Printer Sharing': false, 'Remote Desktop': false, 'Remote Assistance': true, 'Network Discovery': true, 'Windows Remote Management': false, 'World Wide Web Services (HTTP Traffic-In)': true, 'Cast to Device functionality': true, 'Delivery Optimization': true, 'Microsoft Edge': true, 'VLC media player': true } },
      xp: { hidden: false, ext: false },
      pinnedTaskbar: ['explorer', 'settings', 'cmd', 'taskmgr', 'notepad'],
      pf: { mode: 'auto', init: 2432, max: 16155 }, pfActive: { mode: 'auto', init: 2432, max: 16155 }, pfPending: false,
      showUsbTip: true,
    },
    net: { dhcp: true, ip: '192.168.1.105', mask: '255.255.255.0', gw: '192.168.1.1', dns: ['192.168.1.1'], manual: null, released: false, lease: now },
    router: {
      ssid: 'WinLab-Corp-5G', adminUser: 'admin', adminPw: 'admin',
      wanIp: '100.64.0.14', wanMask: '255.255.255.0', wanGw: '100.64.0.1',
      dhcpEnabled: true, dhcpStart: '192.168.1.100', dhcpEnd: '192.168.1.199', dhcpDns: '192.168.1.1', leaseHours: 24,
      icmpPing: true,
      portFwd: [{ id: 'pf1', name: 'IIS-Web', proto: 'TCP', extPort: 8080, intIp: '192.168.1.105', intPort: 80, enabled: false }],
    },
    iis: { port: 80, root: 'C:\\inetpub\\wwwroot', dirBrowse: false },
    dev: { disabled: {}, removed: {} },
    usb: { plugged: false, seen: 0, root: null, letter: 'E' },
    svc: {},
    programs: basePrograms(t0),
    upd: { installed: [], ubr: 2314, lastCheck: 0, offer: null, pending: [] },
    tasks: [],
    bin: [],
    runMru: [], typedPaths: [],
    logs: {}, recNo: {},
  };
  for (const s of SVCS) st.svc[s.name] = s.st;
  st.fs = buildFs(t0);
  st.usb.root = D('E:', [D('Backup', [F('notes.txt', 0, { text: 'USB backup notes\n- copy Documents every Friday\n' })]), F('photo-001.jpg', 2093187), F('presentation.pptx', 5872311)], { ct: t0 - 30 * 86400000, mt: t0 - 2 * 86400000 });
  return st;
}

// ---------- persistence ----------
let saveBlocked = false;
const saveNow = () => {
  if (!ST || saveBlocked) return;
  try { localStorage.setItem(STORE_KEY, JSON.stringify(ST)); } catch (e) { console.warn('save failed', e); }
};
const saveState = debounce(saveNow, 600);
function loadState() {
  try { const s = localStorage.getItem(STORE_KEY); if (s) { const o = JSON.parse(s); if (o && o.v === 1 && o.fs) return o; } } catch (e) {}
  return null;
}
function wipeState() { saveBlocked = true; try { localStorage.removeItem(STORE_KEY); } catch (e) {} }
