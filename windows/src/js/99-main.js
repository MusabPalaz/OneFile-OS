// ---------- start the machine ----------
function startLab() {
  ST = loadState();
  if (!ST) {
    ST = createMachine();
    ST.reg = buildRegistry(ST);
    genHistory();
    saveNow();
  }
  migrateState();
  shellInit();
  powerOn();
}
// machines saved by an older version of the lab get the files added since then
function migrateState() {
  const s32 = ST.fs.c.windows && ST.fs.c.windows.c.system32;
  if (!s32) return;
  if (!s32.c['diskpart.exe']) s32.c['diskpart.exe'] = X('diskpart.exe', 223232, 'DiskPart');
  for (const [n, s, d] of CMD_EXES) if (!s32.c[lc(n)]) s32.c[lc(n)] = X(n, s, d);
  for (const [n, s, d] of [['dsa.msc', 144998, 'Active Directory Users and Computers'], ['gpmc.msc', 146389, 'Group Policy Management']]) if (!s32.c[n]) s32.c[n] = X(n, s, d);
  migrateMotw(ST.fs);   // downloads get a real Zone.Identifier stream
  seedPrefetch();       // C:\Windows\Prefetch has the programs run in the first two weeks
  seedPsHistory();      // Master's PowerShell history file
  ST.shares = ST.shares || []; ST.netuse = ST.netuse || [];   // SMB: our shares and mapped drives
  customSvcInit();   // services installed with sc create / New-Service
  seedShadows();     // two restore points (shadow copies) from the first two weeks
  const pf7z = ST.fs.c['program files'] && ST.fs.c['program files'].c['7-zip'];
  if (pf7z && !pf7z.c['7z.exe']) pf7z.c['7z.exe'] = F('7z.exe', 547840, { desc: '7-Zip Console', pub: 'Igor Pavlov', sig: 'Igor Pavlov', ver: '24.08' });
  const pfRoot = ST.fs.c['program files'];
  if (pfRoot && !pfRoot.c.putty) {
    pfRoot.c.putty = D('PuTTY', [
      F('putty.exe', 1298432, { desc: 'SSH, Telnet, Rlogin, and SUPDUP client', sig: 'Simon Tatham', pub: 'Simon Tatham', ver: '0.81' }),
      F('plink.exe', 819200, { desc: 'Command-line interface to the PuTTY back ends', sig: 'Simon Tatham', pub: 'Simon Tatham', ver: '0.81' }),
    ], { acl: ACL_PF });
  }
  if (!s32.c.inetsrv) s32.c.inetsrv = D('inetsrv', [X('InetMgr.exe', 184320, 'IIS Manager'), X('w3wp.exe', 40960, 'IIS Worker Process')]);
  if (!ST.fs.c.inetpub) {
    ST.fs.c.inetpub = D('inetpub', [
      D('wwwroot', [
        F('index.html', IIS_DEFAULT_HTML.length, { text: IIS_DEFAULT_HTML }),
        F('iisstart.htm', IIS_DEFAULT_HTML.length, { text: IIS_DEFAULT_HTML }),
      ], { acl: [{ p: 'SYSTEM', a: A.F }, { p: 'Administrators', a: A.F }, { p: 'Users', a: A.RX }] }),
      D('logs', [D('LogFiles', [D('W3SVC1', [])])]),
    ], { acl: [{ p: 'SYSTEM', a: A.F }, { p: 'Administrators', a: A.F }, { p: 'Users', a: A.RX }] });
  }
  if (!ST.svc.W3SVC) ST.svc.W3SVC = 'A';
  if (ST.cfg && ST.cfg.fw && ST.cfg.fw.rules && !('World Wide Web Services (HTTP Traffic-In)' in ST.cfg.fw.rules)) {
    ST.cfg.fw.rules['World Wide Web Services (HTTP Traffic-In)'] = true;
  }
  if (ST.programs && !ST.programs.some(p => p.id === 'putty')) {
    ST.programs.push({ id: 'putty', name: 'PuTTY release 0.81 (64-bit)', pub: 'Simon Tatham', ver: '0.81.0.0', kb: 3840, t: ST.installedAt || Date.now(), exe: 'C:\\Program Files\\PuTTY\\putty.exe', dir: 'C:\\Program Files\\PuTTY', icon: 'putty', menu: 'PuTTY', key: 'PuTTY_is1' });
  }
  if (pfRoot) {
    if (pfRoot.c['cisco packet tracer 8.2'] && !pfRoot.c['packet tracer 8.2']) {
      const legacyPt = pfRoot.c['cisco packet tracer 8.2'];
      legacyPt.n = 'Packet Tracer 8.2';
      pfRoot.c['packet tracer 8.2'] = legacyPt;
      delete pfRoot.c['cisco packet tracer 8.2'];
    } else if (pfRoot.c['cisco packet tracer 8.2']) {
      delete pfRoot.c['cisco packet tracer 8.2'];
    }
    if (!pfRoot.c['packet tracer 8.2']) {
      pfRoot.c['packet tracer 8.2'] = D('Packet Tracer 8.2', [
        D('bin', [F('PacketTracer.exe', 112451584, { desc: 'Packet Tracer Network Simulator', sig: 'WinLab Networks', pub: 'WinLab Networks', ver: '8.2.2.0400' })]),
        D('saves', []),
      ], { acl: ACL_PF });
    } else if (pfRoot.c['packet tracer 8.2'].c && pfRoot.c['packet tracer 8.2'].c.bin && pfRoot.c['packet tracer 8.2'].c.bin.c['packettracer.exe']) {
      Object.assign(pfRoot.c['packet tracer 8.2'].c.bin.c['packettracer.exe'], { desc: 'Packet Tracer Network Simulator', sig: 'WinLab Networks', pub: 'WinLab Networks' });
    }
  }
  if (ST.programs) {
    const ptProg = ST.programs.find(p => p.id === 'packettracer');
    const ptMeta = { id: 'packettracer', name: 'Packet Tracer 8.2 (64-bit)', pub: 'WinLab Networks', ver: '8.2.2', kb: 482304, t: ST.installedAt || Date.now(), exe: 'C:\\Program Files\\Packet Tracer 8.2\\bin\\PacketTracer.exe', dir: 'C:\\Program Files\\Packet Tracer 8.2', icon: 'packettracer', menu: 'Packet Tracer', key: 'Packet Tracer' };
    if (ptProg) Object.assign(ptProg, ptMeta);
    else ST.programs.push(ptMeta);
  }
  if (pfRoot && !pfRoot.c.wireshark) {
    pfRoot.c.wireshark = D('Wireshark', [F('Wireshark.exe', 68421120, { desc: 'Wireshark Network Protocol Analyzer', sig: 'Wireshark Foundation', pub: 'Wireshark Foundation', ver: '4.4.1' })], { acl: ACL_PF });
  }
  if (ST.programs && !ST.programs.some(p => p.id === 'wireshark')) {
    ST.programs.push({ id: 'wireshark', name: 'Wireshark 4.4.1 (64-bit)', pub: 'Wireshark Foundation', ver: '4.4.1', kb: 196400, t: ST.installedAt || Date.now(), exe: 'C:\\Program Files\\Wireshark\\Wireshark.exe', dir: 'C:\\Program Files\\Wireshark', icon: 'wireshark', menu: 'Wireshark', key: 'Wireshark' });
  }
  if (typeof ptSeedFiles === 'function') ptSeedFiles();
  routerCfg();
  ST.iis = ST.iis || { port: 80, root: 'C:\\inetpub\\wwwroot', dirBrowse: false };
  if (!regKey('HKLM\\SYSTEM\\ControlSet001\\Services\\LanmanServer\\Shares')) smbRegSync();
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startLab); else startLab();
// handle for debugging in the browser console
window.__lab = { get ST() { return ST; }, RT, WM, SH, renderDesktopIcons, launchApp, runCommand, openControl, openSettings, usbPlug, lockWorkstation, signOut, powerAction, pinnedTaskbar, togglePinTaskbar, moveTaskbarApp, createDesktopShortcut, removeDesktopShortcut };
