// ---------- app registry & launching ----------
const S32 = 'C:\\Windows\\System32\\';
const MMC = S32 + 'mmc.exe';
const snap = (id, name, msc, icon, o = {}) => Object.assign({ id, name, icon, exe: S32 + msc, proc: 'mmc.exe', procPath: MMC, cmd: `"C:\\Windows\\system32\\mmc.exe" "C:\\Windows\\system32\\${msc}"`, elevate: 'auto', kw: [msc, msc.replace('.msc', '')], type: 'System', uacName: 'Microsoft Management Console', mem: 34000, start: true }, o);
const APPS = {
  explorer: { name: 'File Explorer', icon: 'explorer', exe: 'C:\\Windows\\explorer.exe', kw: ['explorer', 'files', 'this pc', 'folder'], noProc: true, admin: false, start: true, open: c => openExplorer(c.args || 'Home') },
  notepad: { name: 'Notepad', icon: 'notepad', exe: 'C:\\Windows\\System32\\notepad.exe', kw: ['notepad', 'text', 'editor'], start: true, mem: 18000, open: c => openNotepad(c) },
  cmd: { name: 'Command Prompt', short: 'Command Prompt', icon: 'cmd', exe: S32 + 'cmd.exe', kw: ['cmd', 'command', 'terminal', 'prompt', 'console'], start: true, mem: 4200, sub: 'Windows Tools', open: c => openTerminal(c, 'cmd') },
  powershell: { name: 'Windows PowerShell', short: 'PowerShell', icon: 'ps', exe: S32 + 'WindowsPowerShell\\v1.0\\powershell.exe', kw: ['powershell', 'ps', 'terminal', 'shell'], start: true, mem: 62000, sub: 'Windows Tools', open: c => openTerminal(c, 'ps') },
  terminal: { name: 'Windows Terminal', short: 'Terminal', icon: 'wt', exe: 'C:\\Program Files\\WindowsApps\\Microsoft.WindowsTerminal\\wt.exe', kw: ['terminal', 'windows terminal', 'wt', 'wt.exe', 'tabs', 'shell', 'powershell', 'cmd'], start: true, mem: 48000, pub: 'Microsoft Corporation', open: c => openWinTerminal(c) },
  procexp: { name: 'Process Explorer', short: 'Process Explorer', icon: 'procexp', exe: 'C:\\Tools\\Sysinternals\\procexp.exe', kw: ['procexp', 'procexp.exe', 'procexp64', 'process explorer', 'sysinternals', 'process tree'], elevate: 'auto', start: true, mem: 36000, pub: 'Sysinternals - www.sysinternals.com', open: c => openProcExp(c) },
  autoruns: { name: 'Autoruns', short: 'Autoruns', icon: 'autoruns', exe: 'C:\\Tools\\Sysinternals\\autoruns.exe', kw: ['autoruns', 'autoruns.exe', 'autoruns64', 'startup', 'persistence', 'sysinternals'], elevate: 'auto', start: true, mem: 28000, pub: 'Sysinternals - www.sysinternals.com', open: c => openAutoruns(c) },
  taskmgr: { name: 'Task Manager', icon: 'taskmgr', exe: S32 + 'Taskmgr.exe', kw: ['taskmgr', 'task manager', 'processes', 'performance'], elevate: 'auto', start: true, mem: 39000, open: c => openTaskMgr(c) },
  diskpart: { name: 'DiskPart', short: 'DiskPart', icon: 'drive', exe: S32 + 'diskpart.exe', kw: ['diskpart', 'disk', 'partition', 'volume'], elevate: 'prompt', requireAdmin: true, start: false, mem: 9100, sub: 'Windows Tools', open: c => openTerminal(c, 'diskpart') },
  regedit: { name: 'Registry Editor', short: 'Registry Editor', icon: 'regedit', exe: 'C:\\Windows\\regedit.exe', kw: ['regedit', 'registry', 'regedt32'], elevate: 'prompt', requireAdmin: true, start: true, mem: 9800, sub: 'Windows Tools', gp: () => ST.cfg.gp.noRegedit === 'en' && 'Registry editing has been disabled by your administrator.', open: c => openRegedit(c) },
  control: { name: 'Control Panel', icon: 'control', exe: S32 + 'control.exe', kw: ['control', 'control panel'], noProc: true, start: true, gp: noCP, open: c => openControl(c.args) },
  settings: { name: 'Settings', icon: 'settings', exe: 'C:\\Windows\\ImmersiveControlPanel\\SystemSettings.exe', kw: ['settings', 'ms-settings:', 'pc settings'], start: true, mem: 31000, admin: false, gp: noCP, open: c => openSettingsWin(c) },
  tools: { name: 'Windows Tools', icon: 'tools', exe: null, kw: ['windows tools', 'administrative tools', 'admin tools'], noProc: true, start: true, gp: noCP, open: () => openControl('tools') },
  eventvwr: snap('eventvwr', 'Event Viewer', 'eventvwr.msc', 'eventvwr', { kw: ['eventvwr', 'eventvwr.msc', 'event viewer', 'logs', 'event log'], open: c => openEventViewer(c) }),
  taskschd: snap('taskschd', 'Task Scheduler', 'taskschd.msc', 'taskschd', { kw: ['taskschd', 'taskschd.msc', 'task scheduler', 'scheduled tasks'], open: c => openTaskSched(c) }),
  lusrmgr: snap('lusrmgr', 'Local Users and Groups', 'lusrmgr.msc', 'users', { requireAdmin: true, kw: ['lusrmgr', 'lusrmgr.msc', 'users', 'groups', 'local users'], open: c => openLusrmgr(c) }),
  secpol: snap('secpol', 'Local Security Policy', 'secpol.msc', 'secpol', { requireAdmin: true, kw: ['secpol', 'secpol.msc', 'security policy', 'password policy', 'lockout', 'audit policy'], open: c => openSecpol(c) }),
  gpedit: snap('gpedit', 'Edit group policy', 'gpedit.msc', 'gpedit', { requireAdmin: true, kw: ['gpedit', 'gpedit.msc', 'group policy', 'local group policy editor'], open: c => openGpedit(c) }),
  devmgmt: snap('devmgmt', 'Device Manager', 'devmgmt.msc', 'devmgmt', { kw: ['devmgmt', 'devmgmt.msc', 'device manager', 'drivers', 'hardware'], open: c => openDevmgmt(c) }),
  diskmgmt: snap('diskmgmt', 'Disk Management', 'diskmgmt.msc', 'storage', { requireAdmin: true, kw: ['diskmgmt', 'diskmgmt.msc', 'disk management', 'partitions', 'volumes', 'shrink'], open: c => openDiskMgmt(c) }),
  wfmsc: snap('wfmsc', 'Windows Defender Firewall with Advanced Security', 'wf.msc', 'firewall', { requireAdmin: true, kw: ['wf.msc', 'advanced firewall', 'inbound rules', 'outbound rules', 'firewall rules'], open: c => openWfMsc(c) }),
  fsmgmt: snap('fsmgmt', 'Shared Folders', 'fsmgmt.msc', 'folder', { requireAdmin: true, kw: ['fsmgmt', 'fsmgmt.msc', 'shared folders', 'shares', 'smb sessions'], open: c => openFsmgmt(c) }),
  resmon: { name: 'Resource Monitor', icon: 'taskmgr', exe: S32 + 'resmon.exe', kw: ['resmon', 'resmon.exe', 'resource monitor', 'listening ports', 'handles'], elevate: 'auto', start: true, mem: 28000, sub: 'Windows Tools', open: c => openResmon(c) },
  inetmgr: { name: 'Internet Information Services (IIS) Manager', short: 'IIS Manager', icon: 'iis', exe: S32 + 'inetsrv\\InetMgr.exe', kw: ['inetmgr', 'iis', 'web server', 'wwwroot', 'localhost', 'w3svc'], requireAdmin: true, elevate: 'auto', start: true, mem: 32000, sub: 'Windows Tools', open: c => openIisMgr(c) },
  services: snap('services', 'Services', 'services.msc', 'services', { kw: ['services', 'services.msc', 'service'], open: c => openServices(c) }),
  ncpa: { name: 'Network Connections', icon: 'network', exe: S32 + 'ncpa.cpl', kw: ['ncpa', 'ncpa.cpl', 'network connections', 'adapter', 'ethernet'], noProc: true, type: 'Control panel', start: false, gp: noCP, open: () => openControl('ncpa') },
  appwiz: { name: 'Programs and Features', icon: 'programs', exe: S32 + 'appwiz.cpl', kw: ['appwiz', 'appwiz.cpl', 'programs', 'uninstall', 'programs and features'], noProc: true, type: 'Control panel', gp: noCP, open: () => openControl('appwiz') },
  sysdm: { name: 'System Properties', icon: 'system', exe: S32 + 'sysdm.cpl', proc: 'SystemPropertiesAdvanced.exe', procPath: S32 + 'SystemPropertiesAdvanced.exe', kw: ['sysdm', 'sysdm.cpl', 'system properties', 'advanced system settings', 'virtual memory', 'environment variables', 'computer name'], elevate: 'auto', type: 'Control panel', mem: 7000, gp: noCP, open: c => openSysdm(c) },
  firewall: { name: 'Windows Defender Firewall', icon: 'firewall', exe: S32 + 'Firewall.cpl', kw: ['firewall', 'firewall.cpl', 'defender firewall'], noProc: true, type: 'Control panel', gp: noCP, open: () => openControl('firewall') },
  mstsc: { name: 'Remote Desktop Connection', short: 'Remote Desktop', icon: 'rdp', exe: S32 + 'mstsc.exe', kw: ['mstsc', 'remote desktop', 'rdp'], start: true, mem: 21000, sub: 'Windows Tools', open: c => openMstsc(c) },
  winver: { name: 'About Windows', icon: 'winver', exe: S32 + 'winver.exe', kw: ['winver', 'version', 'about windows'], mem: 5000, open: c => openWinver(c) },
  '7zip': { name: '7-Zip File Manager', short: '7-Zip', icon: 'sevenzip', exe: 'C:\\Program Files\\7-Zip\\7zFM.exe', prog: '7zip', kw: ['7zip', '7-zip', 'zip', 'archive'], start: true, mem: 9000, pub: 'Igor Pavlov', open: c => open7Zip(c) },
  vlc: { name: 'VLC media player', short: 'VLC', icon: 'vlc', exe: 'C:\\Program Files\\VideoLAN\\VLC\\vlc.exe', prog: 'vlc', kw: ['vlc', 'video', 'media'], start: true, mem: 41000, pub: 'VideoLAN', open: c => openGeneric(c, 'VLC media player', 'vlc') },
  npp: { name: 'Notepad++', icon: 'npp', exe: 'C:\\Program Files\\Notepad++\\notepad++.exe', prog: 'npp', kw: ['notepad++', 'npp', 'editor', 'code'], start: true, mem: 22000, pub: 'Notepad++', open: c => openNotepadPP(c) },
  putty: { name: 'PuTTY', icon: 'putty', exe: 'C:\\Program Files\\PuTTY\\putty.exe', prog: 'putty', kw: ['putty', 'ssh', 'telnet', 'serial', 'terminal'], start: true, mem: 11000, pub: 'Simon Tatham', open: c => openPutty(c) },
  packettracer: { name: 'Packet Tracer', short: 'Packet Tracer', icon: 'packettracer', exe: 'C:\\Program Files\\Packet Tracer 8.2\\bin\\PacketTracer.exe', prog: 'packettracer', kw: ['packet tracer', 'pkt', 'network', 'router', 'switch', 'ospf', 'topology'], start: true, mem: 148000, pub: 'WinLab Networks', open: c => openPacketTracer(c) },
  wireshark: { name: 'Wireshark', short: 'Wireshark', icon: 'wireshark', exe: 'C:\\Program Files\\Wireshark\\Wireshark.exe', prog: 'wireshark', kw: ['wireshark', 'pcap', 'packet', 'capture', 'sniffer', 'log'], start: true, mem: 112000, pub: 'Wireshark Foundation', open: c => openWireshark(c) },
  photos: { name: 'Photos', short: 'Photos', icon: 'img', exe: 'C:\\Program Files\\WindowsApps\\Microsoft.Windows.Photos\\Photos.exe', kw: ['photos', 'image', 'picture', 'jpeg', 'jpg', 'png', 'viewer', 'exif'], start: true, mem: 36000, pub: 'Microsoft Corporation', open: c => openPhotos(c) },
  snipping: { name: 'Snipping Tool', short: 'Snipping Tool', icon: 'snip', exe: 'C:\\Program Files\\WindowsApps\\Microsoft.ScreenSketch\\SnippingTool.exe', kw: ['snipping tool', 'screenshot', 'snip', 'capture', 'ekran'], start: true, mem: 44000, pub: 'Microsoft Corporation', open: c => openSnippingTool(c) },
  edge: { name: 'Microsoft Edge', short: 'Edge', icon: 'edge', exe: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', prog: 'edge', kw: ['edge', 'browser', 'internet'], start: true, mem: 120000, open: c => openGeneric(c, 'Microsoft Edge', 'edge', 'There is no internet browsing in Windows Lab. Use ping, tracert and nslookup in Command Prompt to explore the network instead.') },
};
function noCP() { return ST.cfg.gp.noControlPanel === 'en' && 'This operation has been cancelled due to restrictions in effect on this computer. Please contact your system administrator.'; }
const SETTING_LINKS = [
  ['About your PC', 'system/about', ['about', 'pc name', 'rename', 'specs', 'computer name']], ['Remote Desktop settings', 'system/rdp', ['remote desktop', 'rdp', '3389']], ['Reset this PC', 'system/recovery', ['reset', 'recovery']],
  ['Windows Update', 'update', ['update', 'windows update', 'patch']], ['AutoPlay settings', 'devices/autoplay', ['autoplay', 'usb']], ['Date & time', 'time', ['time zone', 'date', 'clock', 'time']],
  ['Ethernet settings', 'network/ethernet', ['ip address', 'dns', 'ethernet', 'dhcp', 'network settings']], ['Add, edit, or remove other users', 'accounts/other', ['add user', 'other users', 'accounts', 'family']],
  ['Startup apps', 'apps/startup', ['startup']], ['Installed apps', 'apps', ['installed apps', 'apps']], ['Devices', 'devices', ['bluetooth', 'devices']],
  ['Personalization', 'personalize', ['wallpaper', 'background', 'dark mode', 'theme', 'colors', 'personalize']],
];
for (const [name, page, kw] of SETTING_LINKS) APPS['set:' + page] = { name, icon: 'settings', kw, type: 'System settings', hidden: true, admin: false, settingsPage: page };
const START_PINNED = ['explorer', 'settings', 'notepad', 'terminal', 'cmd', 'powershell', 'taskmgr', 'procexp', 'autoruns', 'control', 'tools', 'eventvwr', 'taskschd', 'regedit', 'mstsc', 'edge', 'photos', 'snipping', '7zip', 'vlc', 'npp', 'putty', 'packettracer', 'wireshark', 'inetmgr'];
const progOk = a => !a.prog || ST.programs.some(p => p.id === a.prog);
function allApps() { return Object.entries(APPS).map(([id, a]) => Object.assign(a, { id })).filter(a => a.start && progOk(a)).sort((a, b) => a.name.localeCompare(b.name)); }
function searchApps(q) {
  q = lc(q);
  const out = [];
  for (const [id, a] of Object.entries(APPS)) {
    a.id = id;
    if (!progOk(a)) continue;
    const name = lc(a.name);
    let s = 0;
    if (name === q) s = 100; else if (name.startsWith(q)) s = 80; else if ((a.kw || []).some(k => k === q)) s = 90; else if ((a.kw || []).some(k => k.startsWith(q))) s = 60; else if (name.includes(q)) s = 40; else if ((a.kw || []).some(k => k.includes(q))) s = 30;
    if (s) out.push([s - (a.hidden ? 5 : 0), a]);
  }
  // command-line programs in System32 (ipconfig, ping, tree ...) show up as "Run command", like Windows search
  const s32 = getNode(S32.slice(0, -1));
  if (s32 && q.length >= 2) for (const k in s32.c) {
    const n = s32.c[k];
    if (n.d || !CMD_FILES[k]) continue;
    const base = lc(n.n).replace(/\.(exe|com)$/, '');
    const s = base === q || lc(n.n) === q ? 95 : base.startsWith(q) ? 70 : 0;
    if (s && !out.some(([, a]) => a.exe && lc(baseName(a.exe)) === k)) {
      const path = S32 + n.n;
      out.push([s, { id: null, name: base, icon: 'cmd', type: 'Run command', exe: path, kw: [base, lc(n.n)],
        run: elevated => launchExe(path, '', { elevated: !!elevated }) }]);
    }
  }
  return out.sort((x, y) => y[0] - x[0]).map(x => x[1]);
}
const EXE_APP = { 'notepad.exe': 'notepad', 'cmd.exe': 'cmd', 'powershell.exe': 'powershell', 'wt.exe': 'terminal', 'procexp.exe': 'procexp', 'procexp64.exe': 'procexp', 'autoruns.exe': 'autoruns', 'autoruns64.exe': 'autoruns', 'taskmgr.exe': 'taskmgr', 'resmon.exe': 'resmon', 'inetmgr.exe': 'inetmgr', 'regedit.exe': 'regedit', 'explorer.exe': 'explorer', 'control.exe': 'control', 'mstsc.exe': 'mstsc', 'diskpart.exe': 'diskpart', 'winver.exe': 'winver', 'eventvwr.exe': 'eventvwr', 'systempropertiesadvanced.exe': 'sysdm', 'photos.exe': 'photos', 'snippingtool.exe': 'snipping', '7zfm.exe': '7zip', 'vlc.exe': 'vlc', 'notepad++.exe': 'npp', 'putty.exe': 'putty', 'packettracer.exe': 'packettracer', 'wireshark.exe': 'wireshark', 'msedge.exe': 'edge' };
const MSC_APP = { 'eventvwr.msc': 'eventvwr', 'taskschd.msc': 'taskschd', 'lusrmgr.msc': 'lusrmgr', 'secpol.msc': 'secpol', 'gpedit.msc': 'gpedit', 'devmgmt.msc': 'devmgmt', 'diskmgmt.msc': 'diskmgmt', 'wf.msc': 'wfmsc', 'fsmgmt.msc': 'fsmgmt', 'services.msc': 'services', 'ncpa.cpl': 'ncpa', 'appwiz.cpl': 'appwiz', 'sysdm.cpl': 'sysdm', 'firewall.cpl': 'firewall' };
const RUN_NAMES = { cmd: 'cmd', diskpart: 'diskpart', powershell: 'powershell', pwsh: 'powershell', wt: 'terminal', terminal: 'terminal', procexp: 'procexp', procexp64: 'procexp', autoruns: 'autoruns', autoruns64: 'autoruns', notepad: 'notepad', npp: 'npp', 'notepad++': 'npp', putty: 'putty', packettracer: 'packettracer', pt: 'packettracer', wireshark: 'wireshark', photos: 'photos', snippingtool: 'snipping', snip: 'snipping', inetmgr: 'inetmgr', '7zfm': '7zip', taskmgr: 'taskmgr', resmon: 'resmon', regedit: 'regedit', regedt32: 'regedit', control: 'control', explorer: 'explorer', mstsc: 'mstsc', winver: 'winver', eventvwr: 'eventvwr', diskmgmt: 'diskmgmt', fsmgmt: 'fsmgmt', mmc: null, 'ms-settings:': 'settings', sysdm: 'sysdm', 'systempropertiesadvanced': 'sysdm' };

function appIdForPath(path) {
  if (!path) return null;
  const p = lc(normPath(path));
  const b = lc(baseName(p));
  for (const [id, a] of Object.entries(APPS)) {
    if (a.exe && lc(a.exe) === p && progOk(a)) return id;
  }
  const cand = EXE_APP[b] || MSC_APP[b] || null;
  if (cand && APPS[cand] && progOk(APPS[cand])) return cand;
  return null;
}

// returns the process (or null; a UAC prompt finishes asynchronously)
function launchApp(id, opts = {}) {
  const a = APPS[id];
  if (!a || !RT.session) return null;
  if (a.settingsPage) return openSettings(a.settingsPage);
  if (!progOk(a)) { errBox(`Windows cannot find '${a.exe}'. Make sure you typed the name correctly, and then try again.`, null, a.name); return null; }
  if (a.gp && a.gp() && id !== 'cmd') { msgBox({ title: 'Restrictions', text: a.gp(), icon: 'error' }); return null; }
  if (id === 'explorer' && !procByPid(RT.explorerPid)) { startExplorerProc(RT.session.user); renderTaskbar(); SH.desk.classList.remove('hidden'); renderDesktopIcons(); if (!opts.args) return procByPid(RT.explorerPid); }
  const user = opts.user || RT.session.user;
  const adminUser = isAdmin(user), g = ST.cfg.gp;
  const want = (opts.elevated || a.requireAdmin) && a.admin !== false;
  const go = (u, elev) => startApp(id, a, Object.assign({}, opts, { user: u, elevated: elev }));
  if (!g.luaActive) return go(user, adminUser);
  if (opts.noPrompt) return go(user, adminUser && (opts.elevated || a.elevate === 'auto'));
  if (want) {
    if (adminUser && (g.uacAdmin === 0 || (a.elevate === 'auto' && g.uacAdmin !== 2))) return go(user, true);
    uacPrompt({ app: a.uacName || a.name, icon: a.icon, path: a.procPath || a.exe, pub: a.pub }).then(r => { if (r) go(r.user, true); });
    return null;
  }
  return go(user, adminUser && a.elevate === 'auto' && g.uacAdmin !== 2);
}
function startApp(id, a, o) {
  let proc;
  if (a.noProc) proc = procByPid(RT.explorerPid);
  else {
    proc = spawnProc({ name: a.proc || baseName(a.exe), path: a.procPath || a.exe, user: o.user, elevated: o.elevated, kind: 'app', mem: a.mem || 20000, cmd: a.cmd || `"${a.procPath || a.exe}"${o.args ? ' ' + o.args : ''}`, desc: a.desc || a.name, ppid: o.ppid });
    proc.onKill = () => closeWinsOfProc(proc.pid);
    if (o.viaTask) proc.viaTask = true;
  }
  const ctx = { proc, pid: proc ? proc.pid : null, user: o.user, elevated: !!o.elevated, args: o.args, cwd: o.cwd, opts: o, app: id };
  try { a.open(ctx); } catch (e) { console.error(e); errBox('The application could not be started.\n' + e.message); }
  if (proc && !a.noProc && !proc.wins.length && !proc.keep) setTimeout(() => { if (!proc.wins.length && procByPid(proc.pid)) killProc(proc.pid); }, 0);
  return proc;
}
function launchExe(exe, args, opts = {}) {
  const user = opts.user || (RT.session && RT.session.user);
  if (!user) return null;
  const path = resolveExe(exe, user);
  if (!path) { if (!opts.quietFail) errBox(`Windows cannot find '${String(exe).replace(/"/g, '')}'. Make sure you typed the name correctly, and then try again.`, null, String(exe).replace(/"/g, '')); return null; }
  const n = getNode(path), b = lc(baseName(path)), e = extOf(path);
  if (!canAccess(path, makeToken(user, opts.elevated), A.R)) { if (!opts.quietFail) errBox(`Windows cannot access the specified device, path, or file. You may not have the appropriate permissions to access the item.`, null, baseName(path)); return null; }
  if (n.d) { openExplorer(path); return procByPid(RT.explorerPid); }
  if (!RECENT_SKIP.includes(e)) recentAdd(path);   // opened documents leave a .lnk in Recent + RecentDocs
  if (n.appId && APPS[n.appId]) return launchApp(n.appId, Object.assign({}, opts, n.args ? { args: n.args } : {}));
  if (n.lnk) return launchExe(n.lnk, n.args || args, opts);
  const o = Object.assign({}, opts, { args });
  if (EXE_APP[b] && !(b === 'notepad.exe' && false)) {
    if (b === 'mmc.exe' && args) { const m = MSC_APP[lc(baseName(args.replace(/"/g, '')))]; if (m) return launchApp(m, o); }
    return launchApp(EXE_APP[b], o);
  }
  if (MSC_APP[b]) return launchApp(MSC_APP[b], o);
  if (b === 'mmc.exe') { infoBox('Microsoft Management Console opened without a snap-in. Try eventvwr.msc, taskschd.msc, lusrmgr.msc ...'); return null; }
  if (['txt', 'log', 'ini', 'xml', 'csv', 'ps1', 'reg', 'inf', 'md', ''].includes(e) && n.text != null || (!e && !n.s)) return launchApp('notepad', Object.assign(o, { args: path }));
  if (e === 'html' || e === 'htm') {
    if (lc(path).startsWith('c:\\inetpub\\wwwroot\\')) {
      const rel = path.slice('C:\\inetpub\\wwwroot\\'.length).replace(/\\/g, '/');
      const port = (ST.iis && ST.iis.port) || 80;
      return launchApp('edge', Object.assign(o, { args: `http://localhost${port === 80 ? '' : ':' + port}/${rel}` }));
    }
    return launchApp('npp', Object.assign(o, { args: path }));
  }
  if (b === 'msdt.exe') { openNetTroubleshooter(null); return procByPid(RT.explorerPid); }
  if (e === 'bat' || e === 'cmd') return launchApp('cmd', Object.assign(o, { script: path, args: '/c "' + path + '"', cwd: parentPath(path) }));
  if (e === 'evtx') return launchApp('eventvwr', Object.assign(o, { args: path }));
  if (e === 'pkt' || e === 'pktlab') return launchApp('packettracer', Object.assign(o, { args: path }));
  if (e === 'pcap' || e === 'pktlog' || e === 'etl') return launchApp('wireshark', Object.assign(o, { args: path }));
  if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg'].includes(e)) return launchApp('photos', Object.assign(o, { args: path }));
  if (e === 'zip') {
    if (progOk({ prog: '7zip' })) return launchApp('7zip', Object.assign(o, { args: path }));
    if (typeof extractWizard === 'function') { extractWizard(path, null); return procByPid(RT.explorerPid); }
  }
  if (e === 'exe' || e === 'com') {
    // Mark of the Web: a program downloaded from the Internet asks first (Attachment Manager)
    if (zoneOf(n) >= 3 && !opts.motwOk && !opts.startup) {
      const signed = !!n.sig;
      msgBox({ title: 'Open File - Security Warning', icon: signed ? 'warn' : 'shield', w: 470,
        text: `${signed ? 'Do you want to run this file?' : 'The publisher could not be verified. Are you sure you want to run this software?'}\n\nName:\t${path}\nPublisher:\t${signed ? n.pub || n.sig : 'Unknown Publisher'}\nType:\tApplication\nFrom:\t${path}\n\n${signed ? 'While files from the Internet can be useful, this file type can potentially harm your computer. Only run software from publishers you trust.' : 'This file does not have a valid digital signature that verifies its publisher. You should only run software from publishers you trust.'}`,
        buttons: ['Run', 'Cancel'], def: 1 })
        .then(b => { if (b === 'Run') launchExe(exe, args, Object.assign({}, opts, { motwOk: true })); });
      return null;
    }
    // a command-line program opened by double-click: a console flashes up, runs it and closes
    if (CMD_FILES[b]) return launchApp('cmd', Object.assign(o, { args: '/c "' + path + '"' + (args ? ' ' + args : ''), flash: true }));
    const p = spawnProc({ name: baseName(path), path, user, kind: n.desc ? 'app' : 'bg', mem: randInt(6000, 40000), cmd: `"${path}"${args ? ' ' + args : ''}`, desc: n.desc || baseName(path), elevated: !!opts.elevated });
    if (opts.startup && /onedrive|securityhealthsystray/i.test(b)) { p.kind = 'bg'; return p; }
    if (/^(vlc-|7z\d|.*setup|.*install)/i.test(b)) { p.kind = 'app'; p.onKill = () => closeWinsOfProc(p.pid); openGeneric({ pid: p.pid, user }, (n.desc || baseName(path)) + ' Setup', fileIcon(n), 'This program is already installed on this computer, so Windows Lab doesn\'t run its setup again.'); return p; }
    p.onKill = () => closeWinsOfProc(p.pid);
    openGeneric({ pid: p.pid, user }, n.desc || baseName(path).replace(/\.exe$/i, ''), fileIcon(n));
    return p;
  }
  if (!opts.quietFail) msgBox({ title: baseName(path), text: `There is no app in Windows Lab that opens .${e} files.\n\nWindows Lab can open text files (Notepad), folders, programs, .msc consoles and .bat scripts.`, icon: 'info' });
  return null;
}
function runCommand(s, opts = {}) {
  s = String(s).trim();
  const l = lc(s);
  if (!s) return;
  if (l.startsWith('ms-settings:')) return openSettings(l.slice(12));
  const shells = { 'shell:recent': 'C:\\Users\\' + RT.session.user + '\\AppData\\Roaming\\Microsoft\\Windows\\Recent', 'shell:startup': 'C:\\Users\\' + RT.session.user + '\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs\\Startup', 'shell:common startup': 'C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs\\StartUp', 'shell:downloads': 'C:\\Users\\' + RT.session.user + '\\Downloads', 'shell:desktop': 'C:\\Users\\' + RT.session.user + '\\Desktop', 'shell:recyclebinfolder': 'Recycle Bin', 'shell:mycomputerfolder': 'This PC' };
  if (shells[l]) return openExplorer(shells[l]);
  if (/^(https?:\/\/|www\.)/.test(l)) return launchApp('edge', { args: s });   // web addresses open in Edge
  if (false) return msgBox({ title: 'Windows Lab', text: 'There is no web browser in Windows Lab.\nTry: ping ' + s.replace(/^https?:\/\//, '').split('/')[0] + ' in Command Prompt.', icon: 'info' });
  // \\server or \\server\share opens in File Explorer (it shows the error itself when the path can't be reached)
  if (l.startsWith('\\\\')) {
    if (typeof uncProblem === 'function' && uncProblem(s) === 'nohost') return errBox(`Windows cannot access ${s}\n\nCheck the spelling of the name. Otherwise, there might be a problem with your network.\n\nError code: 0x80070035\nThe network path was not found.`, null, 'Network Error');
    return openExplorer(s);
  }
  const ex = expandEnv(s, RT.session.user);
  const c = splitCmd(ex);
  const key = lc(c.exe).replace(/\.exe$/, '');
  if (key === 'control' && c.args) { const m = { 'admintools': 'tools', 'userpasswords': 'users', 'netconnections': 'ncpa', 'firewall.cpl': 'firewall', 'appwiz.cpl': 'appwiz', 'ncpa.cpl': 'ncpa', 'sysdm.cpl': 'sysdm', 'system': 'system' }[lc(c.args)]; if (m === 'sysdm') return launchApp('sysdm', opts); return openControl(m || ''); }
  if (key === 'mmc' && c.args) { const m = MSC_APP[lc(baseName(c.args.replace(/"/g, '')))]; if (m) return launchApp(m, opts); }
  if (RUN_NAMES[key]) return launchApp(RUN_NAMES[key], Object.assign({}, opts, { args: c.args || undefined }));
  if (MSC_APP[lc(c.exe)]) return launchApp(MSC_APP[lc(c.exe)], opts);
  if (/[:\\]/.test(c.exe)) {
    const p = normPath(c.exe, 'C:\\Users\\' + RT.session.user);
    const n = getNode(p);
    if (n && n.d) return openExplorer(p);
    if (n) return launchExe(p, c.args, opts);
    if (/^[a-z]:\\?$/i.test(c.exe)) return errBox(`${c.exe} is not accessible.\n\nThe device is not ready.`, null, 'Location is not available');
  }
  const r = resolveExe(c.exe, RT.session.user);
  if (r) return launchExe(r, c.args, opts);
  errBox(`Windows cannot find '${s}'. Make sure you typed the name correctly, and then try again.`, null, s);
}
function openSettings(page) { return launchApp('settings', { args: page || '' }); }
function openNcpa() { return openControl('ncpa'); }
function openFirewall() { return openControl('firewall'); }
function openPath(path) { return launchExe(path, '', {}); }
// reuse an existing window of an app if one is open
function existingWin(app, user) { return WM.wins.find(w => w.app === app && !w.closed && (!user || w.user === user)); }

// ---------- small apps ----------
function openGeneric(c, title, ic, text) {
  const win = openWin({ title, icon: ic || 'app', app: 'gen:' + title, proc: c.pid, w: 620, h: 420 });
  win.body.appendChild(h('div', { class: 'gapp' }, h('div', null, icon(ic || 'app'), h('h3', { style: { margin: '0 0 6px', color: '#333' } }, title),
    h('p', { style: { maxWidth: '420px', margin: '0 auto' } }, text || 'This program is installed and running (look for it in Task Manager), but its own features are not part of Windows Lab.'))));
  return win;
}
function openWinver(c) {
  const win = openWin({ title: 'About Windows', icon: 'winver', app: 'winver', proc: c.pid, w: 460, h: 360, resizable: false });
  win.body.appendChild(h('div', { class: 'dlg' },
    h('div', { class: 'row', style: { gap: '14px' } }, icon('winver'), h('div', { style: { fontSize: '26px', fontWeight: 300 } }, 'Windows 11')),
    h('div', { class: 'sep' }),
    h('div', null, 'Microsoft Windows', h('br'), `Version ${OS.ver} (OS Build ${OS.build}.${ST.upd.ubr})`, h('br'), '© Microsoft Corporation. All rights reserved. (Windows Lab simulation)'),
    h('div', { class: 'small muted' }, `The Windows 11 Pro operating system and its user interface are protected by trademark and other pending or existing intellectual property rights.`),
    h('div', null, 'This product is licensed to:', h('br'), h('b', null, MASTER)),
    h('div', { style: { flex: 1 } }), h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: () => win.close() }, 'OK'))));
}
function openMstsc(c) {
  const win = openWin({ title: 'Remote Desktop Connection', icon: 'rdp', app: 'mstsc', proc: c.pid, w: 480, h: 330, resizable: false });
  const inp = h('input', { value: (ST.lastRdp || ''), placeholder: 'Example: computer.fabrikam.com', style: { flex: 1 } });
  const user = h('div', { class: 'small muted' }, 'You will be asked for credentials when you connect.');
  const connect = async () => {
    const target = inp.value.trim();
    if (!target) return errBox('Please type a computer name or IP address.', win, 'Remote Desktop Connection');
    ST.lastRdp = target; saveState();
    clear(user).append('Initiating remote connection...');
    await sleep(1800);
    const r = resolveName(target.replace(/:\d+$/, ''));
    clear(user).append('You will be asked for credentials when you connect.');
    if (r.err) return errBox('Remote Desktop can\'t find the computer "' + target + '". This might mean that "' + target + '" does not belong to the specified network. Verify the computer name and domain that you are trying to connect to.', win, 'Remote Desktop Connection');
    const self = r.v6 || r.ip === netIf().ip || r.ip.startsWith('127.');
    if (self) return errBox('Your computer could not connect to another console session on the remote computer because you already have a console session in progress.\n\nWindows Lab: this Remote Desktop Connection runs on WINLAB-PC itself, and a PC can\'t connect to itself. To connect to WINLAB-PC from your own computer, use the Remote Desktop icon next to the clock (or on the lock screen).', win, 'Remote Desktop Connection');
    errBox('Remote Desktop can\'t connect to the remote computer for one of these reasons:\n\n1) Remote access to the server is not enabled\n2) The remote computer is turned off\n3) The remote computer is not available on the network\n\nMake sure the remote computer is turned on and connected to the network, and that remote access is enabled.\n\nWindows Lab: WINLAB-PC can\'t reach other computers. To practice Remote Desktop, connect TO WINLAB-PC with the Remote Desktop icon next to the clock.', win, 'Remote Desktop Connection');
  };
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') connect(); });
  win.body.appendChild(h('div', { class: 'rdc' },
    h('div', { class: 'banner' }, icon('rdp'), h('div', null, h('span', null, 'Remote Desktop'), h('b', null, 'Connection'))),
    h('div', { class: 'row' }, h('span', { style: { width: '80px' } }, 'Computer:'), inp), user,
    h('div', { class: 'small muted' }, `Remote Desktop uses TCP port ${ST.cfg.rdpPort} by default. To let others connect to this PC, turn it on in Settings > System > Remote Desktop.`),
    h('div', { style: { flex: 1 } }),
    h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: connect }, 'Connect'), h('button', { class: 'btn', onclick: () => win.close() }, 'Close'))));
  setTimeout(() => inp.focus(), 50);
}

// every app knows its own id (Start tiles, taskbar and search all launch by id)
for (const [id, a] of Object.entries(APPS)) a.id = id;
