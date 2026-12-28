// ---------- Linux logging: journald, syslog, auth.log, kern.log, ufw.log, wtmp/btmp ----------
const LOG_PRIO = { 0: 'emerg', 1: 'alert', 2: 'crit', 3: 'err', 4: 'warning', 5: 'notice', 6: 'info', 7: 'debug' };

function fmtSyslogTs(t) {
  const p = localParts(t);
  const mon = MONTHS_SHORT[p.mo - 1];
  const day = String(p.d).padStart(2, ' ');
  return `${mon} ${day} ${pad(p.h)}:${pad(p.mi)}:${pad(p.s)}`;
}

function appendLogFile(path, line) {
  const n = getNode(path);
  if (!n || n.t !== 'f') return;
  n.text = (n.text || '') + line + '\n';
  const lines = n.text.split('\n');
  if (lines.length > 1500) n.text = lines.slice(lines.length - 1200).join('\n');
  n.s = new Blob([n.text]).size;
  n.mt = Date.now();
}

function addJournal(o) {
  const entry = {
    id: ST.journalSeq++,
    t: o.t || Date.now(),
    unit: o.unit || 'kernel',
    tag: o.tag || o.unit || 'kernel',
    pid: o.pid != null ? o.pid : null,
    prio: o.prio != null ? o.prio : 6,
    cat: o.cat || 'system', // 'auth' | 'system' | 'kern' | 'ufw' | 'apps' | 'audit' | 'clamav' | 'pkg'
    msg: o.msg || '',
  };
  ST.journal.push(entry);
  if (ST.journal.length > 2600) ST.journal.splice(0, ST.journal.length - 2200);
  const host = ST.hostname || 'linuxlab';
  const tagStr = entry.pid != null ? `${entry.tag}[${entry.pid}]` : entry.tag;
  const line = `${fmtSyslogTs(entry.t)} ${host} ${tagStr}: ${entry.msg}`;
  if (entry.cat === 'auth') appendLogFile('/var/log/auth.log', line);
  else if (entry.cat === 'ufw') { appendLogFile('/var/log/ufw.log', line); appendLogFile('/var/log/kern.log', line); }
  else if (entry.cat === 'kern') appendLogFile('/var/log/kern.log', line);
  else if (entry.cat === 'clamav') appendLogFile('/var/log/clamav/clamav.log', line);
  if (entry.cat !== 'audit' && entry.cat !== 'dpkg') appendLogFile('/var/log/syslog', line);
  if (RT.on) { saveState(); bus.emit('logs', entry); }
  return entry;
}

const addAuthLog = (tag, msg, o = {}) => addJournal(Object.assign({ unit: o.unit || (/^sshd/.test(tag) ? 'ssh.service' : /^gdm/.test(tag) ? 'gdm.service' : tag), tag, cat: 'auth', prio: o.prio != null ? o.prio : 6, msg }, o));
const addSyslog = (unit, tag, msg, o = {}) => addJournal(Object.assign({ unit, tag, cat: o.cat || 'system', prio: o.prio != null ? o.prio : 6, msg }, o));
const addKernLog = (msg, o = {}) => addJournal(Object.assign({ unit: 'kernel', tag: 'kernel', cat: 'kern', prio: o.prio != null ? o.prio : 6, msg }, o));
const addUfwLog = (msg, t) => addJournal({ unit: 'ufw.service', tag: 'kernel', cat: 'ufw', prio: 4, msg, t });
const addClamLog = (msg, prio = 5, t) => addJournal({ unit: 'clamav-daemon.service', tag: 'clamd', cat: 'clamav', prio, msg, t });

function addAuditLog(type, body, t) {
  const ts = ((t || Date.now()) / 1000).toFixed(3);
  const seq = ST.cfg.audit.seq++;
  const line = `type=${type} msg=audit(${ts}:${seq}): ${body}`;
  appendLogFile('/var/log/audit/audit.log', line);
  ST.journal.push({ id: ST.journalSeq++, t: t || Date.now(), unit: 'auditd.service', tag: 'auditd', pid: procPid('auditd'), prio: 5, cat: 'audit', msg: line });
  if (ST.journal.length > 2600) ST.journal.splice(0, ST.journal.length - 2200);
  if (RT.on) { saveState(); bus.emit('audit'); bus.emit('logs'); }
  return line;
}

function addDpkgLog(action, pkg, ver, t) {
  const ts = fmtDT(t || Date.now(), 'iso_sec');
  appendLogFile('/var/log/dpkg.log', `${ts} ${action} ${pkg}:amd64 ${ver} <none>`);
  addJournal({ t, unit: 'apt-daily.service', tag: 'dpkg', cat: 'pkg', prio: 6, msg: `${action} ${pkg} (${ver})` });
}

function addLoginRecord(ok, user, tty, host, t) {
  const rec = { user, tty: tty || 'tty1', host: host || ':0', t: t || Date.now() };
  if (ok) { ST.wtmp.push(rec); if (ST.wtmp.length > 200) ST.wtmp.shift(); }
  else { ST.btmp.push(rec); if (ST.btmp.length > 200) ST.btmp.shift(); }
}

function procPid(name) { const p = RT.procs && RT.procs.find(x => x.name === name); return p ? p.pid : randInt(400, 1900); }

function syncLogFiles() {
  const files = { auth: [], sys: [], kern: [], ufw: [] };
  const host = ST.hostname || 'linuxlab';
  for (const e of ST.journal) {
    const tagStr = e.pid != null ? `${e.tag}[${e.pid}]` : e.tag;
    const line = `${fmtSyslogTs(e.t)} ${host} ${tagStr}: ${e.msg}`;
    if (e.cat === 'auth') files.auth.push(line);
    else if (e.cat === 'ufw') { files.ufw.push(line); files.kern.push(line); }
    else if (e.cat === 'kern') files.kern.push(line);
    if (e.cat !== 'audit' && e.cat !== 'pkg') files.sys.push(line);
  }
  const setText = (p, lines) => { const n = getNode(p); if (n) { n.text = lines.join('\n') + (lines.length ? '\n' : ''); n.s = new Blob([n.text]).size; } };
  setText('/var/log/auth.log', files.auth);
  setText('/var/log/syslog', files.sys);
  setText('/var/log/kern.log', files.kern);
  setText('/var/log/ufw.log', files.ufw);
}

function queryJournal(opts = {}) {
  let list = ST.journal.slice();
  if (opts.unit) {
    const u = lc(opts.unit.replace(/\.service$/, ''));
    list = list.filter(e => lc(e.unit.replace(/\.service$/, '')) === u || lc(e.tag) === u);
  }
  if (opts.cat) list = list.filter(e => e.cat === opts.cat);
  if (opts.kern) list = list.filter(e => e.cat === 'kern' || e.cat === 'ufw' || e.unit === 'kernel');
  if (opts.prio != null) list = list.filter(e => e.prio <= opts.prio);
  if (opts.since) list = list.filter(e => e.t >= opts.since);
  if (opts.boot && RT.bootTime) list = list.filter(e => e.t >= RT.bootTime - 5000);
  if (opts.grep) {
    const re = new RegExp(opts.grep, 'i');
    list = list.filter(e => re.test(e.msg) || re.test(e.tag) || re.test(e.unit));
  }
  if (opts.reverse) list.reverse();
  if (opts.lines > 0) list = opts.lines && opts.reverse ? list.slice(0, opts.lines) : list.slice(-opts.lines);
  return list;
}
