// ---------- time in the machine's time zone ----------
const DTF = {};
function localParts(ts) {
  const iana = tzById(ST ? ST.tz : 'UTC').iana;
  const f = DTF[iana] || (DTF[iana] = new Intl.DateTimeFormat('en-US', { timeZone: iana, hourCycle: 'h23', weekday: 'long', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }));
  const p = {};
  for (const x of f.formatToParts(new Date(ts))) p[x.type] = x.value;
  return { y: +p.year, mo: +p.month, d: +p.day, h: +p.hour % 24, mi: +p.minute, s: +p.second, wd: p.weekday };
}
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
function h12(h) { return { h: h % 12 || 12, ap: h < 12 ? 'AM' : 'PM' }; }
function fmtDT(ts, kind = 'ev') {
  if (!ts) return '';
  const p = localParts(ts), t = h12(p.h);
  const date = `${p.mo}/${p.d}/${p.y}`;
  switch (kind) {
    case 'date': return date;
    case 'time': return `${t.h}:${pad(p.mi)} ${t.ap}`;
    case 'times': return `${t.h}:${pad(p.mi)}:${pad(p.s)} ${t.ap}`;
    case 'dir': return `${pad(p.mo)}/${pad(p.d)}/${p.y}  ${pad(t.h)}:${pad(p.mi)} ${t.ap}`;
    case 'xp': return `${date} ${t.h}:${pad(p.mi)} ${t.ap}`;
    case 'long': return `${p.wd}, ${MONTHS[p.mo - 1]} ${p.d}, ${p.y}`;
    case 'longdt': return `${p.wd}, ${MONTHS[p.mo - 1]} ${p.d}, ${p.y}, ${t.h}:${pad(p.mi)}:${pad(p.s)} ${t.ap}`;
    case 'month': return `${MONTHS[p.mo - 1]} ${p.y}`;
    case 'iso': return `${p.y}-${pad(p.mo)}-${pad(p.d)}`;
    case 'hm24': return `${pad(p.h)}:${pad(p.mi)}`;
    case 'cmddate': return `${p.wd.slice(0, 3)} ${pad(p.mo)}/${pad(p.d)}/${p.y}`;
    default: return `${date} ${t.h}:${pad(p.mi)}:${pad(p.s)} ${t.ap}`;
  }
}
// local wall-clock -> timestamp
function localToTs(y, mo, d, h, mi, s = 0) {
  const iana = tzById(ST.tz).iana;
  let ts = Date.UTC(y, mo - 1, d, h, mi, s);
  for (let i = 0; i < 2; i++) ts = Date.UTC(y, mo - 1, d, h, mi, s) - tzOffsetMin(iana, ts) * 60000;
  return ts;
}
function startOfLocalDay(ts) { const p = localParts(ts); return localToTs(p.y, p.mo, p.d, 0, 0, 0); }
function secondTuesday(y, mo) {
  const first = new Date(Date.UTC(y, mo - 1, 1)).getUTCDay();
  return 1 + ((2 - first + 7) % 7) + 7;
}
function fmtUptime(ms) {
  const s = Math.floor(ms / 1000), d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
  return `${d}:${pad(h)}:${pad(m)}:${pad(s % 60)}`;
}

// ---------- processes ----------
function newPid() {
  let p;
  do { p = randInt(25, 7400) * 4; } while (RT.procs.some(x => x.pid === p));
  return p;
}
const procByPid = pid => RT.procs.find(p => p.pid === +pid);
const procsByName = n => RT.procs.filter(p => lc(p.name) === lc(n));
function spawnProc(o, quiet) {
  const p = Object.assign({ pid: o.pid || newPid(), sess: 1, user: (RT.session && RT.session.user) || 'SYSTEM', mem: 8000, cpu: 0, kind: 'bg', start: Date.now(), wins: [], status: 'Running', elevated: false }, o);
  // a program started in a user session leaves a Prefetch file (evidence that it ran)
  if (o.path && RT.on && RT.session && p.user !== 'SYSTEM' && !/^(DWM|UMFD)-/.test(p.user)) prefetchRun(o.path);
  if (!p.path) p.path = 'C:\\Windows\\System32\\' + p.name;
  if (!p.cmd) p.cmd = `"${p.path}"`;
  if (!p.desc) { const n = getNode(p.path); p.desc = (n && n.desc) || p.name.replace(/\.exe$/i, ''); }
  if (!p.ppid) { const parent = RT.procs.find(x => lc(x.name) === 'explorer.exe' && x.user === p.user); p.ppid = parent ? parent.pid : 4; }
  RT.procs.push(p);
  if (!quiet && auditOn('processTracking', true)) {
    const parent = procByPid(p.ppid);
    secEvent(4688, Object.assign(p.user === 'SYSTEM' || !RT.session ? subjSystem() : subjUser(p.user), {
      NewProcessId: '0x' + hex(p.pid), NewProcessName: p.path, TokenElevationType: p.elevated ? '%%1937' : (isAdmin(p.user) ? '%%1938' : '%%1936'),
      ProcessId: '0x' + hex(p.ppid), CommandLine: cmdLineAudit() ? (p.cmd || '') : '', TargetUserSid: NULLSID, ParentProcessName: parent ? parent.path : 'C:\\Windows\\System32\\services.exe',
      MandatoryLabel: p.user === 'SYSTEM' ? 'Mandatory Label\\System Mandatory Level' : p.elevated ? 'Mandatory Label\\High Mandatory Level' : 'Mandatory Label\\Medium Mandatory Level',
    }));
  }
  if (!quiet && typeof sysmonProcCreate === 'function') sysmonProcCreate(p);
  bus.emit('procs');
  return p;
}
MSG_STR['%%1936'] = 'TokenElevationTypeDefault (1)'; MSG_STR['%%1937'] = 'TokenElevationTypeFull (2)'; MSG_STR['%%1938'] = 'TokenElevationTypeLimited (3)';
function killProc(pid, why) {
  const p = procByPid(pid);
  if (!p) return false;
  RT.procs = RT.procs.filter(x => x !== p);
  if (auditOn('processTracking', true)) secEvent(4689, Object.assign(p.user === 'SYSTEM' ? subjSystem() : subjUser(p.user), { Status: why === 'kill' ? '0x1' : '0x0', ProcessId: '0x' + hex(p.pid), ProcessName: p.path }));
  if (p.onKill) try { p.onKill(why); } catch (e) { console.error(e); }
  for (const s of (p.svcs || [])) if (RT.svc[s] === 'Running' && why === 'kill') { RT.svc[s] = 'Stopped'; svcEvent7036(s, 'stopped'); }
  bus.emit('procs');
  return true;
}
const CRITICAL = ['system', 'registry', 'smss.exe', 'csrss.exe', 'wininit.exe', 'services.exe', 'lsass.exe', 'winlogon.exe'];
function tickProcs() {
  let total = 0;
  for (const p of RT.procs) {
    const base = p.cpuBase != null ? p.cpuBase : (p.kind === 'app' ? 0.2 : 0.05);
    p.cpu = Math.max(0, base + (Math.random() < 0.15 ? Math.random() * (p.burst || 1.5) : Math.random() * base));
    p.mem = Math.max(400, Math.round(p.mem + (Math.random() - 0.5) * (p.mem * 0.01)));
    total += p.cpu;
  }
  if (total > 90) for (const p of RT.procs) p.cpu = p.cpu * 90 / total;
  RT.cpuTotal = Math.min(100, total + 1.5);
}
function procMemKB() { return RT.procs.reduce((a, p) => a + p.mem, 0); }

// processes that make up a running Windows
function sysProc(name, mem, o = {}) { return spawnProc(Object.assign({ name, mem, user: 'SYSTEM', sess: 0, kind: 'win', crit: CRITICAL.includes(lc(name)) }, o), true); }
function bootProcesses() {
  RT.procs = [];
  sysProc('System', 152, { pid: 4, path: 'C:\\Windows\\System32\\ntoskrnl.exe', desc: 'NT Kernel & System', ppid: 0, cpuBase: 0.3 });
  sysProc('Registry', 52364, { pid: 140, path: 'Registry', desc: 'Registry', ppid: 4, cpuBase: 0 });
  sysProc('smss.exe', 1088, { ppid: 4 });
  const csrss0 = sysProc('csrss.exe', 5520), wininit = sysProc('wininit.exe', 6800, { ppid: 0 });
  const services = sysProc('services.exe', 9128, { ppid: wininit.pid }); RT.servicesPid = services.pid;
  const lsass = sysProc('lsass.exe', 17456, { ppid: wininit.pid, desc: 'Local Security Authority Process', svcs: ['SamSs', 'KeyIso'] }); RT.lsassPid = lsass.pid;
  sysProc('csrss.exe', 6220, { sess: 1 });
  const wl = sysProc('winlogon.exe', 11200, { sess: 1, ppid: 0 }); RT.winlogonPid = wl.pid;
  sysProc('fontdrvhost.exe', 3320, { user: 'UMFD-0', ppid: wininit.pid });
  sysProc('fontdrvhost.exe', 6020, { user: 'UMFD-1', sess: 1, ppid: wl.pid });
  sysProc('dwm.exe', 88400, { user: 'DWM-1', sess: 1, ppid: wl.pid, cpuBase: 0.8, burst: 3 });
  sysProc('Memory Compression', 41000, { path: 'MemCompression', desc: 'Memory Compression', ppid: 4, cpuBase: 0 });
  RT.svc = {};
  // one svchost per service (like Windows on PCs with more than 3.5 GB RAM)
  for (const s of SVCS) {
    const auto = ST.svc[s.name] === 'A' || ST.svc[s.name] === 'D';
    const runs = s.run && ST.svc[s.name] !== 'X' && (auto || s.run);
    if (s.name === 'TermService' && ST.cfg.rdp) RT.svc[s.name] = 'Running';
    else RT.svc[s.name] = runs ? 'Running' : 'Stopped';
    if (RT.svc[s.name] === 'Running') startSvcProcess(s, true);
  }
  sysProc('WmiPrvSE.exe', 9800, { path: 'C:\\Windows\\System32\\wbem\\WmiPrvSE.exe', user: 'NETWORK SERVICE', ppid: services.pid });
  sysProc('dllhost.exe', 5400, { desc: 'COM Surrogate' });
}
function startSvcProcess(s, quiet) {
  const user = s.acct === 'Local System' ? 'SYSTEM' : s.acct;
  if (s.host === '@lsass') return;
  if (s.host.startsWith('@')) {
    const exe = s.host.slice(1);
    const paths = { 'MsMpEng.exe': 'C:\\Program Files\\Windows Defender\\MsMpEng.exe', 'MicrosoftEdgeUpdate.exe': 'C:\\Program Files (x86)\\Microsoft\\EdgeUpdate\\MicrosoftEdgeUpdate.exe' };
    const mem = { 'MsMpEng.exe': 186000, 'SearchIndexer.exe': 24000, 'spoolsv.exe': 9400, 'SecurityHealthService.exe': 7600 }[exe] || 6000;
    return spawnProc({ name: exe, path: paths[exe] || 'C:\\Windows\\System32\\' + exe, user, sess: 0, kind: 'win', mem, svcs: [s.name], ppid: RT.servicesPid, cpuBase: exe === 'MsMpEng.exe' ? 0.4 : 0.05 }, quiet);
  }
  return spawnProc({ name: 'svchost.exe', path: 'C:\\Windows\\System32\\svchost.exe', cmd: `C:\\Windows\\system32\\svchost.exe -k ${s.host} -p -s ${s.name}`, user, sess: 0, kind: 'win', mem: randInt(1800, 14000), svcs: [s.name], ppid: RT.servicesPid, desc: 'Host Process for Windows Services' }, quiet);
}
function svcProc(name) { return RT.procs.find(p => (p.svcs || []).includes(name)); }

// ---------- services ----------
const svcDef = n => SVCS.find(s => lc(s.name) === lc(n) || lc(s.disp) === lc(n));
const NO_STOP = ['EventLog', 'RpcSs', 'DcomLaunch', 'LSM', 'SamSs', 'Power', 'PlugPlay', 'BrokerInfrastructure', 'RpcEptMapper', 'mpssvc', 'BFE', 'WinDefend', 'ProfSvc', 'UserManager'];
class SvcError extends Error { constructor(code, msg) { super(msg); this.code = code; } }
function svcEvent7036(name, state) { const s = svcDef(name); sysEvent('System', 'Service Control Manager', 7036, 4, { name: s ? s.disp : name, state }, { kw: 'Classic', pid: RT.servicesPid }); }
function svcStart(name, tok) {
  const s = svcDef(name);
  if (!s) throw new SvcError(1060, 'The specified service does not exist as an installed service.');
  if (!tok.elevated) throw new SvcError(5, 'Access is denied.');
  if (ST.svc[s.name] === 'X') throw new SvcError(1058, 'The service cannot be started, either because it is disabled or because it has no enabled devices associated with it.');
  if (RT.svc[s.name] === 'Running') throw new SvcError(1056, 'An instance of the service is already running.');
  RT.svc[s.name] = 'Running'; startSvcProcess(s);
  svcEvent7036(s.name, 'running');
  bus.emit('svc'); return s;
}
function svcStop(name, tok) {
  const s = svcDef(name);
  if (!s) throw new SvcError(1060, 'The specified service does not exist as an installed service.');
  if (!tok.elevated) throw new SvcError(5, 'Access is denied.');
  if (RT.svc[s.name] !== 'Running') throw new SvcError(1062, 'The service has not been started.');
  if (NO_STOP.includes(s.name)) throw new SvcError(1052, 'The requested control is not valid for this service.');
  RT.svc[s.name] = 'Stopped';
  const p = svcProc(s.name); if (p) { p.svcs = p.svcs.filter(x => x !== s.name); if (!p.svcs.length) killProc(p.pid); }
  svcEvent7036(s.name, 'stopped');
  bus.emit('svc'); return s;
}
const START_WORD = { A: 'auto start', D: 'auto start', M: 'demand start', T: 'demand start', X: 'disabled' };
function setSvcStart(name, code) {
  const s = svcDef(name);
  if (!s || ST.svc[s.name] === code) return;
  const from = START_WORD[ST.svc[s.name]], to = START_WORD[code];
  ST.svc[s.name] = code;
  if (from !== to) sysEvent('System', 'Service Control Manager', 7040, 4, { name: s.disp, from, to }, { pid: RT.servicesPid, u: userSid((RT.session && RT.session.user) || MASTER) });
  saveState(); bus.emit('svc');
}
function cfgChanged() { saveState(); bus.emit('cfg'); }
