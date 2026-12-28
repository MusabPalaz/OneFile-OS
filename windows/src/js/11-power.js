// ---------- boot, sign-in, sign-out, shutdown (what Windows records) ----------
const PAGEFILE_AUTO = 2550136832;
function emitLogon(user, type, t, net) {
  const admin = isAdmin(user) && ST.cfg.gp.luaActive;
  const a = newLogonId(), b = admin ? newLogonId() : null;
  if (admin) {
    ev4624({ user, type, logonId: a, linked: b, elevated: true, t, net });
    ev4624({ user, type, logonId: b, linked: a, elevated: false, t, net });
    ev4672(user, a, t);
  } else {
    ev4624({ user, type, logonId: a, linked: '0x0', elevated: isAdmin(user), t, net });
    if (isAdmin(user)) ev4672(user, a, t);
  }
  return { logonId: b || a, linked: b ? a : null, type };
}
function emitLogoff(user, ids, t) {
  const sid = userSid(user);
  secEvent(4647, { TargetUserSid: sid, TargetUserName: user, TargetDomainName: ST.hostname, TargetLogonId: ids.logonId }, false, t);
  for (const id of [ids.linked, ids.logonId].filter(Boolean)) secEvent(4634, { TargetUserSid: sid, TargetUserName: user, TargetDomainName: ST.hostname, TargetLogonId: id, LogonType: String(ids.type || 2) }, false, t);
}
// 4778 / 4779: session (re)connected to / disconnected from a window station
function evSessionStation(id, s, station, t) {
  const r = station || { name: 'Console', ws: 'Unknown', ip: 'LOCAL' };
  return secEvent(id, { AccountName: s.user, AccountDomain: ST.hostname, LogonID: s.logonId, SessionName: r.name, ClientName: r.ws, ClientAddress: r.ip }, false, t);
}
const LSM_LOG = 'Microsoft-Windows-TerminalServices-LocalSessionManager/Operational', LSM_SRC = 'Microsoft-Windows-TerminalServices-LocalSessionManager';
function lsmEvent(id, user, ip, t) { sysEvent(LSM_LOG, LSM_SRC, id, 4, { user, sess: 1, ip: ip || '' }, { t, u: 'S-1-5-18' }); }
function emitBoot(t) {
  sysEvent('System', 'Microsoft-Windows-Kernel-General', 12, 4, { StartTime: isoTime(t - 4200).replace(/0000Z$/, '00Z') }, { t, u: 'S-1-5-18' });
  sysEvent('System', 'EventLog', 6009, 4, {}, { t: t + 2000 });
  sysEvent('System', 'EventLog', 6005, 4, {}, { t: t + 2000 });
  secEvent(4608, {}, false, t + 2500);
  ev4624({ user: 'SYSTEM', type: 5, logonId: '0x3E7', t: t + 3000 });
  ev4672('SYSTEM', '0x3E7', t + 3000);
}
function emitShutdown(user, kind, t, proc) {
  sysEvent('System', 'User32', 1074, 4, { proc: proc || 'C:\\Windows\\System32\\RuntimeBroker.exe', kind: kind === 'restart' ? 'restart' : 'power off', user: user || MASTER, reason: 'Other (Unplanned)' }, { t, u: userSid(user || MASTER) });
  sysEvent('System', 'Microsoft-Windows-Kernel-Power', 109, 4, {}, { t: t + 2500, u: 'S-1-5-18' });
  sysEvent('System', 'EventLog', 6006, 4, {}, { t: t + 3000 });
  sysEvent('System', 'Microsoft-Windows-Kernel-General', 13, 4, { StopTime: isoTime(t + 3500).replace(/0000Z$/, '00Z') }, { t: t + 3500, u: 'S-1-5-18' });
}
function emitSessionStart(user, t, ip) {
  sysEvent('System', 'Microsoft-Windows-Winlogon', 7001, 4, {}, { t, u: userSid(user) });
  lsmEvent(21, user, ip, t);
  lsmEvent(22, user, ip, t + 1500);
  sysEvent('Application', 'Desktop Window Manager', 9027, 4, {}, { t: t + 2000 });
}
function emitSessionEnd(user, t, ip) {
  sysEvent('System', 'Microsoft-Windows-Winlogon', 7002, 4, {}, { t, u: userSid(user) });
  lsmEvent(23, user, null, t + 500);
  if (ip) lsmEvent(24, user, ip, t + 600);
}

function applyPendingAtBoot() {
  if (ST.pendingHostname) { ST.hostname = ST.pendingHostname; ST.pendingHostname = null; }
  if (ST.cfg.pfPending) {
    ST.cfg.pfActive = clone(ST.cfg.pf); ST.cfg.pfPending = false;
    const pf = ST.cfg.pfActive;
    if (pf.mode === 'none') delete ST.fs.c['pagefile.sys'];
    else ST.fs.c['pagefile.sys'] = Object.assign(ST.fs.c['pagefile.sys'] || { n: 'pagefile.sys', a: 'hs', lockedFile: true, ct: Date.now() }, { s: pf.mode === 'custom' ? pf.init * 1048576 : PAGEFILE_AUTO, mt: Date.now() });
  }
  ST.cfg.gp.luaActive = ST.cfg.gp.lua;
}
function bootCore() {
  const now = Date.now();
  if (!ST.cleanShutdown && ST.boots > 0) {
    const last = ST.lastAlive || now - 60000;
    sysEvent('System', 'Microsoft-Windows-Kernel-Power', 41, 1, {}, { t: now - 1000, u: 'S-1-5-18' });
    sysEvent('System', 'EventLog', 6008, 2, { time: fmtDT(last, 'times'), date: fmtDT(last, 'date') }, { t: now - 900 });
  }
  applyPendingAtBoot();
  ST.boots++; ST.cleanShutdown = false; ST.lastBoot = now; ST.lastAlive = now;
  Object.assign(RT, { on: true, bootTime: now, arp: {}, dnsCache: [], ports: {}, session: null, locked: false, logonSeq: randInt(1, 900) });
  bootProcesses();
  customSvcBoot();   // auto-start services added by the user run at boot
  emitBoot(now - 3600);
  spawnLogonUI();
  syncTaskFiles(); syncEvtxFiles();
  for (const t of ST.tasks) { t.running = false; for (const tr of t.triggers) delete tr.nx; }
  setTimeout(() => { if (RT.on) sysEvent('Application', 'Microsoft-Windows-Security-SPP', 16384, 4, { at: isoTime(Date.now() + 86400000).slice(0, 19) + 'Z' }); }, 25000);
  schedEvent('boot');
  saveNow();
}
function spawnLogonUI() { if (!procsByName('LogonUI.exe').length) spawnProc({ name: 'LogonUI.exe', user: 'SYSTEM', sess: 1, kind: 'win', mem: 31000, ppid: RT.winlogonPid }, true); }
function killLogonUI() { for (const p of procsByName('LogonUI.exe')) killProc(p.pid); }
const USER_PROCS = [
  ['sihost.exe', 24000, 'Shell Infrastructure Host'], ['taskhostw.exe', 9800, 'Host Process for Windows Tasks'], ['ctfmon.exe', 13000, 'CTF Loader'],
  ['RuntimeBroker.exe', 7200, 'Runtime Broker'], ['RuntimeBroker.exe', 5100, 'Runtime Broker'], ['RuntimeBroker.exe', 11800, 'Runtime Broker'],
  ['SearchHost.exe', 61000, 'Search', 'C:\\Windows\\SystemApps\\MicrosoftWindows.Client.CBS_cw5n1h2txyewy\\SearchHost.exe'],
  ['StartMenuExperienceHost.exe', 48000, 'Start', 'C:\\Windows\\SystemApps\\Microsoft.Windows.StartMenuExperienceHost_cw5n1h2txyewy\\StartMenuExperienceHost.exe'],
  ['ShellExperienceHost.exe', 39000, 'Windows Shell Experience Host', 'C:\\Windows\\SystemApps\\ShellExperienceHost_cw5n1h2txyewy\\ShellExperienceHost.exe'],
  ['TextInputHost.exe', 22000, 'Windows Input Experience', 'C:\\Windows\\SystemApps\\MicrosoftWindows.Client.CBS_cw5n1h2txyewy\\TextInputHost.exe'],
  ['dllhost.exe', 6200, 'COM Surrogate'],
];
function startExplorerProc(user) {
  const p = spawnProc({ name: 'explorer.exe', path: 'C:\\Windows\\explorer.exe', user, sess: 1, kind: 'win', mem: 98000, desc: 'Windows Explorer', ppid: RT.winlogonPid, cpuBase: 0.3, cmd: 'C:\\Windows\\Explorer.EXE' }, true);
  RT.explorerPid = p.pid; p.keep = true;
  p.onKill = why => {
    closeWinsOfProc(p.pid); RT.explorerPid = 0;
    if (why !== 'logoff' && SH.taskbar) { SH.taskbar.classList.add('hidden'); clear(SH.icons); closeStart(); }
  };
  return p;
}
function userProcesses(user) {
  startExplorerProc(user);
  for (const [name, mem, desc, path] of USER_PROCS) spawnProc({ name, mem, desc, path, user, sess: 1, kind: 'win' }, true);
}
// remote = { ip, port, ws, name } for a Remote Desktop (type 10) sign-in
function logonCore(user, remote) {
  const u = userByName(user);
  const first = !u.profile;
  if (first) firstLogonSetup(user);
  const now = Date.now();
  const type = remote ? 10 : 2;
  const ids = emitLogon(user, type, undefined, remote);
  RT.session = { user: u.name, logonId: ids.logonId, linked: ids.linked, type, start: now, remote: remote || null };
  u.lastLogon = now; u.logons = (u.logons || 0) + 1;
  emitSessionStart(user, now, remote && remote.ip);
  killLogonUI();
  userProcesses(u.name);
  RT.lastInput = Date.now();
  saveState();
  return { first };
}
function unlockCore(user) {
  const s = RT.session;
  const ids = emitLogon(user, 7, undefined, s.remote);
  s.unlockId = ids.logonId;
  if (s.disc) {   // signing in at the console after a Remote Desktop disconnect = reconnecting the session
    s.disc = false;
    evSessionStation(4778, s, null);
    lsmEvent(25, s.user, null);
  }
  RT.locked = false; RT.lastInput = Date.now();
  killLogonUI();
}
function lockCore() { RT.locked = true; spawnLogonUI(); }
function logoffCore() {
  if (!RT.session) return;
  const s = RT.session;
  emitLogoff(s.user, s, Date.now());
  emitSessionEnd(s.user, Date.now(), s.remote && s.remote.ip);
  if (s.remote) rdpDropped('logoff');
  for (const p of RT.procs.slice()) if (p.user === s.user && p.sess === 1) killProc(p.pid, 'logoff');
  RT.session = null; RT.locked = false;
  spawnLogonUI();
  saveState();
}
function shutdownCore(kind, proc) {
  const user = RT.session ? RT.session.user : MASTER;
  if (RT.session) logoffCore();
  emitShutdown(user, kind, Date.now(), proc);
  ST.cleanShutdown = true; ST.lastShutdown = Date.now();
  RT.on = false; RT.procs = []; RT.session = null;
  saveNow();
}

// ---------- two weeks of believable history for a brand-new machine ----------
function genHistory() {
  const now = Date.now();
  const H = 3600000, M = 60000;
  let day = startOfLocalDay(ST.installedAt);
  const lastDay = startOfLocalDay(now) - DAY;
  const [cy, cm] = latestPatch(now);
  const [py, pm] = prevMonth(cy, cm);
  const [ppy, ppm] = prevMonth(py, pm);
  ST.upd.installed.push({ kb: kbFor(ppy, ppm), title: cuTitle(ppy, ppm), type: 'Quality Updates', restart: true, t: ST.installedAt - 20 * DAY });
  ST.tasks = defaultTasks(ST.installedAt);
  let i = 0, lastShut = 0;
  const TSL = 'Microsoft-Windows-TaskScheduler/Operational', TSS = 'Microsoft-Windows-TaskScheduler';
  while (day <= lastDay) {
    const boot = i === 0 ? ST.installedAt : day + 8.5 * H + randInt(0, 70) * M;
    emitBoot(boot);
    if (i > 0 && i === 5) { // finish last month's update at boot
      const u = { kb: kbFor(py, pm), title: cuTitle(py, pm), type: 'Quality Updates', restart: true };
      sysEvent('Setup', 'Microsoft-Windows-Servicing', 2, 4, { kb: u.kb }, { t: boot - 30000, u: 'S-1-5-18' });
      sysEvent('System', 'Microsoft-Windows-WindowsUpdateClient', 19, 4, { title: u.title }, { t: boot + 60000, u: 'S-1-5-18' });
      ST.upd.installed.push(Object.assign(u, { t: boot }));
    }
    sysEvent('Application', 'Microsoft-Windows-Security-SPP', 16384, 4, { at: isoTime(boot + DAY).slice(0, 19) + 'Z' }, { t: boot + 30000 });
    const logon = boot + randInt(60, 200) * 1000;
    const ids = emitLogon(MASTER, 2, logon);
    emitSessionStart(MASTER, logon);
    let t = logon;
    sysEvent('System', 'Service Control Manager', 7036, 4, { name: 'Windows Update', state: 'running' }, { t: t + 14 * M });
    sysEvent('System', 'Service Control Manager', 7036, 4, { name: 'Windows Update', state: 'stopped' }, { t: t + 26 * M });
    if (i % 3 === 1) sysEvent('Application', 'VSS', 8224, 4, {}, { t: t + 40 * M });
    const end = day + 17.5 * H + randInt(0, 100) * M;
    // Edge update task + OneDrive reporting task in the operational log
    for (const [task, hh, mm, exe] of [[ST.tasks[0], 10, 21, 'C:\\Program Files (x86)\\Microsoft\\EdgeUpdate\\MicrosoftEdgeUpdate.exe'], [ST.tasks[2], 14, 7, 'C:\\Users\\Master\\AppData\\Local\\Microsoft\\OneDrive\\OneDriveStandaloneUpdater.exe']]) {
      const p = localParts(day), at = localToTs(p.y, p.mo, p.d, hh, mm);
      if (at < logon || at > end) continue;
      const inst = '{' + guid().toLowerCase() + '}', full = taskFull(task), usr = task.user === 'SYSTEM' ? 'NT AUTHORITY\\SYSTEM' : `${ST.hostname}\\${task.user}`;
      sysEvent(TSL, TSS, 107, 4, { task: full, inst }, { t: at, u: 'S-1-5-18' });
      sysEvent(TSL, TSS, 100, 4, { task: full, inst, user: usr }, { t: at + 200, u: 'S-1-5-18' });
      sysEvent(TSL, TSS, 200, 4, { task: full, inst, action: exe }, { t: at + 300, u: 'S-1-5-18' });
      sysEvent(TSL, TSS, 129, 4, { task: full, action: exe, pid: randInt(400, 9000) * 4 }, { t: at + 400, u: 'S-1-5-18' });
      sysEvent(TSL, TSS, 201, 4, { task: full, inst, action: exe, code: 0 }, { t: at + 4000, u: 'S-1-5-18' });
      sysEvent(TSL, TSS, 102, 4, { task: full, inst, user: usr }, { t: at + 4100, u: 'S-1-5-18' });
      task.lastRun = at; task.lastResult = 0;
    }
    if (i === 3) { // the USB stick that is in the registry
      const at = logon + 2.2 * H;
      sysEvent('Microsoft-Windows-Kernel-PnP/Configuration', 'Microsoft-Windows-Kernel-PnP', 400, 4, { dev: devInst('usbdisk'), inf: 'disk.inf', cls: '{4d36e967-e325-11ce-bfc1-08002be10318}', sect: 'disk_install.NT', match: 'GenDisk', parent: devInst('usbmass') }, { t: at, u: 'S-1-5-18' });
      sysEvent('Microsoft-Windows-Kernel-PnP/Configuration', 'Microsoft-Windows-Kernel-PnP', 410, 4, { dev: devInst('usbdisk'), inf: 'disk.inf', cls: '{4d36e967-e325-11ce-bfc1-08002be10318}', svc: 'disk' }, { t: at + 800, u: 'S-1-5-18' });
      ST.usb.seen = at;
    }
    if (i === 4) { // last month's update installed, waits for restart
      const at = logon + 3 * H, u = { kb: kbFor(py, pm), title: cuTitle(py, pm) };
      sysEvent('System', 'Microsoft-Windows-WindowsUpdateClient', 44, 4, { title: u.title }, { t: at, u: 'S-1-5-18' });
      sysEvent('System', 'Microsoft-Windows-WindowsUpdateClient', 43, 4, { title: u.title }, { t: at + 5 * M, u: 'S-1-5-18' });
      sysEvent('Setup', 'Microsoft-Windows-Servicing', 1, 4, { kb: u.kb }, { t: at + 6 * M, u: 'S-1-5-18' });
      sysEvent('Setup', 'Microsoft-Windows-Servicing', 4, 4, { kb: u.kb }, { t: at + 19 * M, u: 'S-1-5-18' });
    }
    if (i === 6) { // someone used PowerShell
      const at = logon + 1.5 * H, host = guid().toLowerCase(), rs = guid().toLowerCase();
      ['Registry', 'Alias', 'Environment', 'FileSystem', 'Function', 'Variable'].forEach((prov, j) => sysEvent('Windows PowerShell', 'PowerShell', 600, 4, { prov, seq: j + 1 }, { t: at - 1000 + j * 40 }));
      sysEvent('Windows PowerShell', 'PowerShell', 400, 4, { host, rs }, { t: at });
      sysEvent('Windows PowerShell', 'PowerShell', 403, 4, { host }, { t: at + 12 * M });
    }
    if (i === 8) sysEvent('Application', 'Windows Error Reporting', 1001, 4, { id: guid().toLowerCase() }, { t: logon + 2 * H });
    // lock / unlock during the day (Logon Type 7), one typo on some days
    const n = randInt(1, 3);
    for (let k = 0; k < n; k++) {
      t = logon + (1 + k * 2.4) * H + randInt(0, 50) * M;
      const back = t + randInt(4, 45) * M;
      if (back > end - 10 * M) break;
      if (i % 4 === 2 && k === 0) ev4625({ user: MASTER, type: 7, t: back - 4000 });
      emitLogon(MASTER, 7, back);
    }
    if (localParts(day + 12 * H).h === 12 && end > day + 12 * H) sysEvent('System', 'EventLog', 6013, 4, { secs: Math.round((day + 12 * H - boot) / 1000) }, { t: day + 12 * H });
    emitLogoff(MASTER, ids, end);
    emitSessionEnd(MASTER, end + 500);
    emitShutdown(MASTER, 'shutdown', end + 2000);
    lastShut = end + 6000;
    day += DAY; i++;
  }
  ST.cleanShutdown = true; ST.lastShutdown = lastShut || now - 3600000; ST.boots = i;
  ST.upd.lastCheck = ST.lastShutdown - 5 * H;
  for (const t of ST.tasks) if (t.sys && !t.lastRun && t.triggers.some(tr => tr.type === 'daily')) { t.lastRun = ST.lastShutdown - randInt(3, 9) * H; t.lastResult = 0; }
  for (const name in ST.logs) { const arr = ST.logs[name]; arr.sort((a, b) => a.t - b.t); arr.forEach((e, k) => { e.r = k + 1; }); ST.recNo[name] = arr.length; }
}
