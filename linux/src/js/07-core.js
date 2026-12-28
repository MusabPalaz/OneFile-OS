// ---------- time & process engine ----------
const DTF = {};
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function localParts(ts) {
  const iana = tzById(ST ? ST.tz : 'UTC').iana;
  const f = DTF[iana] || (DTF[iana] = new Intl.DateTimeFormat('en-US', { timeZone: iana, hourCycle: 'h23', weekday: 'long', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }));
  const p = {};
  for (const x of f.formatToParts(new Date(ts))) p[x.type] = x.value;
  const wdIdx = WDAYS.indexOf(p.weekday);
  return { y: +p.year, mo: +p.month, d: +p.day, h: +p.hour % 24, mi: +p.minute, s: +p.second, wd: p.weekday, wds: WDAYS_SHORT[wdIdx >= 0 ? wdIdx : 0] };
}

function fmtDT(ts, kind = 'ev') {
  if (!ts) return '';
  const p = localParts(ts);
  const mon = MONTHS_SHORT[p.mo - 1];
  switch (kind) {
    case 'hm24': return `${pad(p.h)}:${pad(p.mi)}`;
    case 'hms': return `${pad(p.h)}:${pad(p.mi)}:${pad(p.s)}`;
    case 'top': return `${mon} ${p.d}  ${pad(p.h)}:${pad(p.mi)}`;
    case 'iso': return `${p.y}-${pad(p.mo)}-${pad(p.d)}`;
    case 'iso_sec': return `${p.y}-${pad(p.mo)}-${pad(p.d)} ${pad(p.h)}:${pad(p.mi)}:${pad(p.s)}`;
    case 'ls': return `${mon} ${String(p.d).padStart(2, ' ')} ${pad(p.h)}:${pad(p.mi)}`;
    case 'long': return `${p.wd}, ${MONTHS[p.mo - 1]} ${p.d}, ${p.y}`;
    case 'month': return `${MONTHS[p.mo - 1]} ${p.y}`;
    case 'date': return `${p.wds} ${mon} ${String(p.d).padStart(2, ' ')} ${pad(p.h)}:${pad(p.mi)}:${pad(p.s)} ${p.y}`;
    case 'syslog': return `${mon} ${String(p.d).padStart(2, ' ')} ${pad(p.h)}:${pad(p.mi)}:${pad(p.s)}`;
    default: return `${p.y}-${pad(p.mo)}-${pad(p.d)} ${pad(p.h)}:${pad(p.mi)}:${pad(p.s)}`;
  }
}

function localToTs(y, mo, d, h, mi, s = 0) {
  const iana = tzById(ST.tz).iana;
  let ts = Date.UTC(y, mo - 1, d, h, mi, s);
  for (let i = 0; i < 2; i++) ts = Date.UTC(y, mo - 1, d, h, mi, s) - tzOffsetMin(iana, ts) * 60000;
  return ts;
}
function startOfLocalDay(ts) { const p = localParts(ts); return localToTs(p.y, p.mo, p.d, 0, 0, 0); }

function fmtUptime(ms) {
  const s = Math.max(0, Math.floor(ms / 1000)), d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d} day${d > 1 ? 's' : ''}, ${h}:${pad(m)}`;
  if (h > 0) return `${h}:${pad(m)}`;
  return `${m} min`;
}

// ---------- processes ----------
function newPid() {
  let p = Math.max(100, (RT.nextPid || 900) + randInt(1, 7));
  while (RT.procs.some(x => x.pid === p)) p++;
  RT.nextPid = p;
  return p;
}
const procByPid = pid => RT.procs.find(p => p.pid === +pid);
const procsByName = n => RT.procs.filter(p => p.name === n);

function spawnProc(o, quiet) {
  const p = Object.assign({
    pid: o.pid || newPid(),
    ppid: o.ppid != null ? o.ppid : 1,
    user: (RT.session && RT.session.user) || 'root',
    tty: o.tty || '?',
    stat: o.stat || 'Ss',
    mem: 8200,
    cpu: 0,
    kind: 'bg',
    start: Date.now(),
    wins: [],
    path: o.path || ('/usr/bin/' + o.name),
    cmd: o.cmd || o.path || o.name,
  }, o);
  RT.procs.push(p);
  if (!quiet && typeof auditLogExec === 'function') auditLogExec(p);
  bus.emit('procs');
  return p;
}

const CRITICAL_PIDS = new Set([1, 2]);
function killProc(pid, sig = 15, tok) {
  const p = procByPid(pid);
  if (!p) return { ok: false, msg: `kill: (${pid}) - No such process` };
  if (tok && !tok.root && p.user !== tok.user) return { ok: false, msg: `kill: (${pid}) - Operation not permitted` };
  if (CRITICAL_PIDS.has(p.pid) || p.name === 'systemd') {
    kernelPanic('Attempted to kill init! exitcode=0x00000009');
    return { ok: true };
  }
  if (sig === 1) { // SIGHUP reloads daemon config
    if (p.svc === 'ssh') addAuthLog('sshd', 'Received SIGHUP; restarting.', { pid: p.pid });
    return { ok: true };
  }
  RT.procs = RT.procs.filter(x => x !== p);
  if (p.onKill) try { p.onKill('kill'); } catch (e) {}
  if (p.svc && ST.svc[p.svc] && sig !== 'svc_stop') {
    ST.svc[p.svc].run = false;
    RT.svc[p.svc] = 'inactive';
    addSyslog(p.svc + '.service', 'systemd', `${p.svc}.service: Main process exited, code=killed, status=${sig}/KILL`, { prio: 4 });
    bus.emit('svc');
  }
  bus.emit('procs');
  return { ok: true };
}

function bootProcesses() {
  RT.procs = [];
  RT.nextPid = 100;
  RT.svc = {};
  const addBoot = o => spawnProc(o, true);
  addBoot({ pid: 1, ppid: 0, name: 'systemd', path: '/lib/systemd/systemd', cmd: '/sbin/init splash', user: 'root', mem: 14200, stat: 'Ss', kind: 'sys' });
  addBoot({ pid: 2, ppid: 0, name: 'kthreadd', path: '[kthreadd]', cmd: '[kthreadd]', user: 'root', mem: 0, stat: 'S', kind: 'sys' });
  addBoot({ pid: 3, ppid: 2, name: 'kworker/0:0H', path: '[kworker/0:0H]', cmd: '[kworker/0:0H-events_highpri]', user: 'root', mem: 0, stat: 'I<', kind: 'sys' });
  for (const s of DEFAULT_SVCS) {
    const cfg = ST.svc[s.name] || { en: s.en, run: s.run };
    if (s.oneshot) { RT.svc[s.name] = cfg.en ? 'active' : 'inactive'; continue; }
    const shouldRun = cfg.en || cfg.run;
    RT.svc[s.name] = shouldRun ? 'active' : 'inactive';
    if (shouldRun) {
      addBoot({
        name: s.name === 'ssh' ? 'sshd' : s.name === 'cups' ? 'cupsd' : s.name === 'rsyslog' ? 'rsyslogd' : s.name === 'clamav-daemon' ? 'clamd' : s.name,
        path: s.exec.split(' ')[0].replace(/^sshd:$/, '/usr/sbin/sshd'),
        cmd: s.exec,
        user: s.user || 'root',
        svc: s.name,
        mem: s.name === 'NetworkManager' ? 28400 : s.name === 'clamav-daemon' ? 412000 : randInt(6000, 24000),
        stat: 'Ss',
        kind: 'svc',
      });
    }
  }
  if (typeof customSvcBoot === 'function') customSvcBoot();
}

function userProcesses(user) {
  const gdm = RT.procs.find(p => p.name === 'gdm3');
  const ppid = gdm ? gdm.pid : 1;
  const procs = [
    ['systemd', '/lib/systemd/systemd --user', 18400, '?'],
    ['gnome-shell', '/usr/bin/gnome-shell', 248000, 'tty2'],
    ['Xwayland', '/usr/bin/Xwayland :0 -rootless', 64200, 'tty2'],
    ['pipewire', '/usr/bin/pipewire', 14200, '?'],
    ['xdg-desktop-portal', '/usr/libexec/xdg-desktop-portal', 21600, '?'],
    ['gsd-power', '/usr/libexec/gsd-power', 16800, 'tty2'],
  ];
  for (const [name, cmd, mem, tty] of procs) {
    const p = spawnProc({ name, path: cmd.split(' ')[0], cmd, user, ppid, tty, mem, stat: 'Ssl', kind: 'session', cpuBase: name === 'gnome-shell' ? 0.8 : 0.05 }, true);
    if (name === 'gnome-shell') RT.shellPid = p.pid;
  }
}

function tickProcs() {
  let total = 0;
  for (const p of RT.procs) {
    if (p.mem === 0) continue;
    const base = p.cpuBase != null ? p.cpuBase : (p.kind === 'app' ? 0.35 : 0.04);
    p.cpu = Math.max(0, base + (Math.random() < 0.14 ? Math.random() * 1.4 : Math.random() * base));
    p.mem = Math.max(400, Math.round(p.mem + (Math.random() - 0.5) * (p.mem * 0.008)));
    total += p.cpu;
  }
  if (total > 90) for (const p of RT.procs) p.cpu = p.cpu * 90 / total;
  RT.cpuTotal = Math.min(100, total + 1.2);
}

function procMemKB() { return RT.procs.reduce((a, p) => a + (p.mem || 0), 0); }
