// ---------- SOC subsystems: ClamAV (EICAR), auditd, NAS & Samba ----------

// ===== 1) ClamAV / EICAR =====
const EICAR = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';
const CLAM_SIG = 'Win.Test.EICAR_HDB-1';
const isEicar = n => n && n.t === 'f' && n.text != null && /^\s*X5O!P%@AP\[4\\PZX54\(P\^\)7CC\)7\}\$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!\$H\+H\*/.test(n.text) && n.text.trim().length <= 128;

function clamQuarantine(path, how) {
  const w = walk(path);
  if (!w || !isEicar(w.node) || ST.cfg.av.allowed.includes(w.abs)) return false;
  if (w.abs.startsWith('/var/lib/clamav/quarantine')) return false;
  const user = (RT.session && RT.session.user) || MASTER;
  const det = { id: guid().slice(0, 8), path: w.abs, sig: CLAM_SIG, t: Date.now(), user, proc: how || 'clamonacc', state: 'Quarantined' };
  const qdir = getNode('/var/lib/clamav/quarantine');
  const qname = det.id + '_' + baseName(w.abs);
  if (qdir) qdir.c[qname] = clone(w.node);
  if (w.parent) delete w.parent.c[w.node.n];
  ST.cfg.av.quar.push({ id: det.id, qname, path: det.path, node: clone(w.node) });
  ST.cfg.av.det.push(det);
  addClamLog(`${det.path}: ${CLAM_SIG} FOUND -> moved to /var/lib/clamav/quarantine/${qname}`, 3);
  saveState(); fsChanged(); bus.emit('av');
  toast({ app: 'ClamAV Security', icon: 'shield', title: 'Malware quarantined', text: `${CLAM_SIG} detected in ${det.path}`, onclick: () => launchApp('security') });
  return true;
}

function clamOnWrite(path) {
  if (ST.cfg.av.onAccess && RT.svc['clamav-daemon'] === 'active') setTimeout(() => clamQuarantine(path, 'clamd'), 250);
}

function clamScanPath(rootPath, opts = {}) {
  const results = [];
  let scanned = 0, infected = 0;
  function rec(p) {
    const w = walk(p);
    if (!w || w.virt) return;
    if (w.node.t === 'd') {
      if (p.startsWith('/var/lib/clamav/quarantine')) return;
      for (const k of Object.keys(w.node.c)) if (opts.recursive || p === rootPath) rec(joinPath(p, k));
      return;
    }
    scanned++;
    if (isEicar(w.node) && !ST.cfg.av.allowed.includes(w.abs)) {
      infected++;
      if (opts.remove) {
        if (w.parent) delete w.parent.c[w.node.n];
        addClamLog(`${w.abs}: ${CLAM_SIG} FOUND (Removed)`, 3);
      } else {
        clamQuarantine(w.abs, 'clamscan');
      }
      results.push({ path: w.abs, sig: CLAM_SIG });
    }
  }
  rec(normPath(rootPath));
  ST.cfg.av.lastScan = Date.now();
  addClamLog(`Scan finished for ${rootPath}: ${scanned} scanned, ${infected} infected`);
  saveState(); bus.emit('av');
  return { scanned, infected, results };
}

// ===== 2) Linux Audit Daemon (auditd / auditctl / ausearch / aureport) =====
function syncAuditRulesFile() {
  const lines = ST.cfg.audit.rules.map(r => r.type === 'watch'
    ? `-w ${r.path} -p ${r.perms} -k ${r.key || 'none'}`
    : `-a always,exit -F arch=b64 -S ${r.syscall} -k ${r.key || 'none'}`);
  const f = getNode('/etc/audit/audit.rules');
  if (f) { f.text = lines.join('\n') + (lines.length ? '\n' : ''); f.s = f.text.length; }
}

function auditCheckFile(absPath, op, tok) {
  if (!ST.cfg.audit.enabled || RT.svc.auditd !== 'active') return;
  const rules = ST.cfg.audit.rules.filter(r => r.type === 'watch' && (absPath === r.path || absPath.startsWith(r.path + '/')) && r.perms.includes(op));
  for (const r of rules) {
    const uid = tok ? tok.uid : 0;
    addAuditLog('SYSCALL', `arch=c000003e syscall=${op === 'r' ? 257 : 2} success=yes exit=3 a0=ffffff9c items=1 ppid=${RT.shellPid || 1000} pid=${newPid()} auid=${uid} uid=${uid} gid=${tok ? tok.gid : 0} comm="${op === 'r' ? 'cat' : 'bash'}" exe="/usr/bin/${op === 'r' ? 'cat' : 'bash'}" key="${r.key || '(null)'}"`);
    addAuditLog('PATH', `item=0 name="${absPath}" inode=${randInt(10000, 99999)} dev=08:01 mode=0100640 ouid=0 ogid=0 nametype=NORMAL`);
  }
}

function auditLogExec(proc) {
  if (!ST.cfg.audit.enabled || RT.svc.auditd !== 'active') return;
  const rule = ST.cfg.audit.rules.find(r => r.type === 'syscall' && r.syscall === 'execve');
  if (!rule) return;
  const u = userByName(proc.user);
  const uid = u ? u.uid : 0;
  addAuditLog('SYSCALL', `arch=c000003e syscall=59 success=yes exit=0 ppid=${proc.ppid} pid=${proc.pid} auid=${uid} uid=${uid} gid=${u ? u.gid : 0} comm="${proc.name}" exe="${proc.path}" key="${rule.key || 'exec_log'}"`);
  addAuditLog('EXECVE', `argc=1 a0="${proc.cmd}"`);
}

function auditAddWatch(path, perms = 'rwxa', key = 'custom', tok) {
  if (!tok.root) throw new Error('You must be root to run auditctl.');
  const abs = normPath(path);
  ST.cfg.audit.rules.push({ type: 'watch', path: abs, perms, key });
  syncAuditRulesFile(); saveState(); bus.emit('audit');
}
function auditAddSyscall(syscall, key = 'exec_log', tok) {
  if (!tok.root) throw new Error('You must be root to run auditctl.');
  ST.cfg.audit.rules.push({ type: 'syscall', syscall, key });
  syncAuditRulesFile(); saveState(); bus.emit('audit');
}
function auditClearRules(tok) {
  if (!tok.root) throw new Error('You must be root to run auditctl.');
  ST.cfg.audit.rules = [];
  syncAuditRulesFile(); saveState(); bus.emit('audit');
}

// ===== 3) Office NAS (192.168.1.30) & Samba =====
const NAS_INFO = { host: 'nas.lan', ip: '192.168.1.30' };
const NAS_SHARES = [
  { name: 'Public', comment: 'Shared office files (read-only)', hidden: false, auth: false, ro: true },
  { name: 'Backup', comment: 'IT Backup repository', hidden: false, auth: { user: 'backup', pw: 'Backup123' }, ro: false },
  { name: 'IT$', comment: 'Internal IT tools', hidden: true, auth: { user: 'backup', pw: 'Backup123' }, ro: false },
  { name: 'IPC$', comment: 'IPC Service', hidden: true, ipc: true },
];
const NAS_TREE = {
  Public: D('Public', [
    F('readme.txt', 0, { mode: 0o644, text: 'Office NAS - Public Share\nIP: 192.168.1.30\nOnly authorized IT personnel may access //192.168.1.30/Backup.\n' }),
    D('IT', [
      F('notes.txt', 0, { mode: 0o644, text: 'TODO:\n- Rotate the Backup share password!\n- Temporary credentials -> user: backup   pass: Backup123\n- Mount test: sudo mount -t cifs //192.168.1.30/Backup /mnt/nas -o username=backup,password=Backup123\n' }),
    ]),
  ]),
  Backup: D('Backup', [
    F('db-backup-2026-11.tar.gz', 84210000, { mode: 0o640 }),
    F('linux-restore-notes.txt', 0, { mode: 0o644, text: 'Weekly Linux backup target.\nVerify SHA-256 checksums before archiving.\n' }),
  ]),
  'IT$': D('IT$', [
    F('audit-baseline.rules', 0, { text: '-a always,exit -F arch=b64 -S execve -k proc_exec\n-w /etc/passwd -p wa -k identity\n' }),
  ]),
};

function nasReachable() {
  const n = netIf();
  return RT.on && n.hasIp && sameNet(n.ip, NAS_INFO.ip, n.mask);
}
function nasAuthShare(shareName, user, pw) {
  const s = NAS_SHARES.find(x => lc(x.name) === lc(shareName));
  if (!s || s.ipc) return { err: 'NT_STATUS_BAD_NETWORK_NAME' };
  if (!s.auth) return { ok: true, share: s };
  if (user === s.auth.user && pw === s.auth.pw) return { ok: true, share: s };
  return { err: 'NT_STATUS_LOGON_FAILURE' };
}
function nasWalk(abs) {
  if (!ST.mounts) return null;
  for (const m of ST.mounts) {
    if (abs === m.target || abs.startsWith(m.target + '/')) {
      const root = NAS_TREE[m.share];
      if (!root) return null;
      const rest = abs.slice(m.target.length).split('/').filter(Boolean);
      let n = root; const chain = [n];
      for (const p of rest) { if (n.t !== 'd' || !n.c[p]) return null; n = n.c[p]; chain.push(n); }
      return { node: n, parent: chain.length > 1 ? chain[chain.length - 2] : null, chain, abs, ro: m.ro };
    }
  }
  return null;
}

function smbShareConfigs() {
  const n = getNode('/etc/samba/smb.conf');
  if (!n || !n.text) return [];
  const shares = []; let cur = null;
  for (const raw of n.text.split(/\r?\n/)) {
    const line = raw.replace(/[;#].*/, '').trim();
    if (!line) continue;
    const sec = line.match(/^\[(.+)\]$/);
    if (sec) { if (lc(sec[1]) !== 'global') { cur = { name: sec[1], path: '', readOnly: true }; shares.push(cur); } else cur = null; continue; }
    if (!cur) continue;
    const kv = line.match(/^([^=]+)=(.+)$/);
    if (!kv) continue;
    const k = lc(kv[1].trim()), v = kv[2].trim();
    if (k === 'path') cur.path = v;
    if (k === 'read only') cur.readOnly = lc(v) === 'yes';
    if (k === 'writable' || k === 'writeable') cur.readOnly = lc(v) !== 'yes';
  }
  return shares;
}
