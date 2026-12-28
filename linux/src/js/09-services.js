// ---------- systemd, cron, apt/dpkg, sshd_config, USB plug/unplug ----------
function parseSystemdUnit(name) {
  const unitName = name.endsWith('.service') ? name : name + '.service';
  for (const dir of ['/etc/systemd/system', '/usr/lib/systemd/system']) {
    const n = getNode(dir + '/' + unitName);
    if (n && n.t === 'f' && n.text) {
      const get = k => { const m = n.text.match(new RegExp('^' + k + '=(.+)$', 'm')); return m ? m[1].trim() : ''; };
      return {
        name: unitName.replace(/\.service$/, ''),
        desc: get('Description') || unitName,
        exec: get('ExecStart') || '/bin/true',
        user: get('User') || 'root',
        type: get('Type') || 'simple',
        custom: dir === '/etc/systemd/system',
      };
    }
  }
  return null;
}

function allServices() {
  const map = new Map();
  for (const s of DEFAULT_SVCS) map.set(s.name, s);
  const customDir = getNode('/etc/systemd/system');
  if (customDir && customDir.t === 'd') {
    for (const fn of Object.keys(customDir.c)) {
      if (fn.endsWith('.service')) {
        const u = parseSystemdUnit(fn);
        if (u) map.set(u.name, u);
      }
    }
  }
  return Array.from(map.values());
}

function resolveSvcName(name) {
  const n = String(name || '').replace(/\.service$/, '');
  const list = allServices();
  const s = list.find(x => x.name === n || x.alias === n);
  return s ? s.name : n;
}

function svcDef(name) {
  const n = resolveSvcName(name);
  return allServices().find(x => x.name === n) || null;
}

function customSvcBoot() {
  for (const s of allServices()) {
    if (!s.custom) continue;
    const cfg = ST.svc[s.name];
    if (cfg && cfg.en) {
      RT.svc[s.name] = 'active';
      runCustomUnit(s);
    }
  }
}

function runCustomUnit(s) {
  const bin = (s.exec || '').split(/\s+/)[0];
  if (!bin || !getNode(bin)) {
    RT.svc[s.name] = 'failed';
    addSyslog(s.name + '.service', 'systemd', `${s.name}.service: Failed at step EXEC spawning ${bin}: No such file or directory`, { prio: 3 });
    return false;
  }
  RT.svc[s.name] = 'active';
  const p = spawnProc({ name: baseName(bin), path: bin, cmd: s.exec, user: s.user || 'root', svc: s.name, stat: 'Ss', kind: 'svc', mem: randInt(4000, 14000) });
  addSyslog(s.name + '.service', 'systemd', `Started ${s.name}.service - ${s.desc}.`);
  return p;
}

function svcStart(name, tok) {
  if (!tok.root) throw new Error('Interactive authentication required.');
  const s = svcDef(name);
  if (!s) throw new Error(`Unit ${name}.service could not be found.`);
  ST.svc[s.name] = ST.svc[s.name] || { en: false, run: false };
  ST.svc[s.name].run = true;
  if (s.oneshot) {
    RT.svc[s.name] = 'active';
    if (s.name === 'ufw') { ST.cfg.ufw.enabled = true; syncUfwFile(); }
    addSyslog(s.name + '.service', 'systemd', `Finished ${s.name}.service - ${s.desc}.`);
  } else if (RT.svc[s.name] !== 'active') {
    if (s.custom) runCustomUnit(s);
    else {
      RT.svc[s.name] = 'active';
      const procName = s.name === 'ssh' ? 'sshd' : s.name === 'cups' ? 'cupsd' : s.name === 'rsyslog' ? 'rsyslogd' : s.name === 'clamav-daemon' ? 'clamd' : s.name;
      spawnProc({ name: procName, path: s.exec.split(' ')[0].replace(/^sshd:$/, '/usr/sbin/sshd'), cmd: s.exec, user: s.user || 'root', svc: s.name, mem: randInt(7000, 25000), stat: 'Ss', kind: 'svc' });
      addSyslog(s.name + '.service', 'systemd', `Started ${s.name}.service - ${s.desc}.`);
      if (s.name === 'ssh') addAuthLog('sshd', `Server listening on 0.0.0.0 port ${getSshConfig().port}.`, { pid: procPid('sshd') });
    }
  }
  saveState(); bus.emit('svc'); bus.emit('net');
}

function svcStop(name, tok) {
  if (!tok.root) throw new Error('Interactive authentication required.');
  const s = svcDef(name);
  if (!s) throw new Error(`Unit ${name}.service could not be found.`);
  ST.svc[s.name] = ST.svc[s.name] || { en: false, run: false };
  ST.svc[s.name].run = false;
  RT.svc[s.name] = 'inactive';
  if (s.name === 'ufw') { ST.cfg.ufw.enabled = false; syncUfwFile(); }
  for (const p of RT.procs.filter(x => x.svc === s.name)) killProc(p.pid, 'svc_stop', tok);
  addSyslog(s.name + '.service', 'systemd', `Stopped ${s.name}.service - ${s.desc}.`);
  saveState(); bus.emit('svc'); bus.emit('net');
}

function svcRestart(name, tok) { svcStop(name, tok); svcStart(name, tok); }

function svcEnable(name, tok) {
  if (!tok.root) throw new Error('Interactive authentication required.');
  const s = svcDef(name);
  if (!s) throw new Error(`Unit ${name}.service does not exist.`);
  ST.svc[s.name] = ST.svc[s.name] || { en: false, run: false };
  ST.svc[s.name].en = true;
  addSyslog(s.name + '.service', 'systemd', `Created symlink /etc/systemd/system/multi-user.target.wants/${s.name}.service.`);
  saveState(); bus.emit('svc');
}

function svcDisable(name, tok) {
  if (!tok.root) throw new Error('Interactive authentication required.');
  const s = svcDef(name);
  if (!s) throw new Error(`Unit ${name}.service does not exist.`);
  ST.svc[s.name] = ST.svc[s.name] || { en: false, run: false };
  ST.svc[s.name].en = false;
  addSyslog(s.name + '.service', 'systemd', `Removed /etc/systemd/system/multi-user.target.wants/${s.name}.service.`);
  saveState(); bus.emit('svc');
}

// ---------- sshd_config live parser ----------
function getSshConfig() {
  const n = getNode('/etc/ssh/sshd_config');
  const cfg = { port: 22, permitRoot: 'prohibit-password', passwordAuth: true, pubkeyAuth: true, allowUsers: null };
  if (!n || !n.text) return cfg;
  for (const raw of n.text.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    if (!line) continue;
    const [k, ...rest] = line.split(/\s+/);
    const v = rest.join(' ');
    if (lc(k) === 'port' && +v > 0) cfg.port = +v;
    else if (lc(k) === 'permitrootlogin') cfg.permitRoot = lc(v);
    else if (lc(k) === 'passwordauthentication') cfg.passwordAuth = lc(v) === 'yes';
    else if (lc(k) === 'pubkeyauthentication') cfg.pubkeyAuth = lc(v) === 'yes';
    else if (lc(k) === 'allowusers') cfg.allowUsers = rest;
  }
  return cfg;
}

// ---------- cron engine ----------
let lastCronMin = -1;
function parseCronLines(text, defaultUser) {
  const jobs = [];
  for (const raw of (text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || /^[A-Za-z_][A-Za-z0-9_]*=/.test(line)) continue;
    const parts = line.split(/\s+/);
    if (parts.length < (defaultUser ? 6 : 7)) continue;
    const [mi, hr, dom, mo, dow] = parts.slice(0, 5);
    const user = defaultUser || parts[5];
    const cmd = parts.slice(defaultUser ? 5 : 6).join(' ');
    jobs.push({ mi, hr, dom, mo, dow, user, cmd });
  }
  return jobs;
}
function allCronJobs() {
  const jobs = [];
  const ct = getNode('/etc/crontab');
  if (ct && ct.text) jobs.push(...parseCronLines(ct.text, null));
  const cd = getNode('/etc/cron.d');
  if (cd && cd.t === 'd') for (const f of Object.values(cd.c)) if (f.t === 'f') jobs.push(...parseCronLines(f.text, null));
  const spool = getNode('/var/spool/cron/crontabs');
  if (spool && spool.t === 'd') for (const f of Object.values(spool.c)) if (f.t === 'f') jobs.push(...parseCronLines(f.text, f.n));
  return jobs;
}
function cronMatchField(spec, val) {
  if (spec === '*') return true;
  for (const part of spec.split(',')) {
    const [rng, stepStr] = part.split('/');
    const step = stepStr ? Math.max(1, +stepStr) : 1;
    if (rng === '*') { if (val % step === 0) return true; continue; }
    if (rng.includes('-')) { const [a, b] = rng.split('-').map(Number); if (val >= a && val <= b && (val - a) % step === 0) return true; continue; }
    if (+rng === val) return true;
  }
  return false;
}
function cronTick() {
  if (!RT.on || RT.svc.cron !== 'active') return;
  const now = Date.now(), minIdx = Math.floor(now / 60000);
  if (minIdx === lastCronMin) return;
  lastCronMin = minIdx;
  const p = localParts(now), dow = new Date(now).getDay();
  for (const j of allCronJobs()) {
    if (cronMatchField(j.mi, p.mi) && cronMatchField(j.hr, p.h) && cronMatchField(j.dom, p.d) && cronMatchField(j.mo, p.mo) && cronMatchField(j.dow, dow)) {
      addSyslog('cron.service', 'CRON', `(${j.user}) CMD (${j.cmd})`, { pid: newPid() });
      if (typeof createBashContext === 'function' && typeof runBashLine === 'function') {
        runBashLine(createBashContext({ user: j.user, print: () => {} }), j.cmd, { noHist: true }).catch(() => {});
      }
    }
  }
}

// ---------- apt / dpkg ----------
function aptInstall(pkgName, tok) {
  if (!tok.root) throw new Error('E: Could not open lock file /var/lib/dpkg/lock-frontend - open (13: Permission denied)');
  const p = PKG_CATALOG.find(x => x.name === pkgName);
  if (!p) throw new Error(`E: Unable to locate package ${pkgName}`);
  if (ST.pkgs[p.name]) return { already: true, pkg: p };
  ST.pkgs[p.name] = { ver: p.ver, t: Date.now() };
  if (p.bin && !getNode(p.bin)) {
    const dir = walk(parentPath(p.bin));
    if (dir && dir.node.t === 'd') dir.node.c[baseName(p.bin)] = B(baseName(p.bin), p.size * 100, p.desc);
  }
  if (p.svc && ST.svc[p.svc]) { ST.svc[p.svc].en = true; svcStart(p.svc, tok); }
  addDpkgLog('install', p.name, p.ver);
  appendLogFile('/var/log/apt/history.log', `Start-Date: ${fmtDT(Date.now(), 'iso_sec')}\nCommandline: apt install -y ${p.name}\nInstall: ${p.name}:amd64 (${p.ver})\nEnd-Date: ${fmtDT(Date.now(), 'iso_sec')}\n`);
  saveState(); bus.emit('pkgs'); fsChanged();
  return { already: false, pkg: p };
}

function aptRemove(pkgName, tok) {
  if (!tok.root) throw new Error('E: Could not open lock file /var/lib/dpkg/lock-frontend - open (13: Permission denied)');
  const p = PKG_CATALOG.find(x => x.name === pkgName);
  if (!p || !ST.pkgs[p.name]) throw new Error(`Package '${pkgName}' is not installed, so not removed`);
  if (['bash', 'coreutils'].includes(p.name)) throw new Error(`E: Essential package '${p.name}' cannot be removed in Linux Lab.`);
  delete ST.pkgs[p.name];
  if (p.svc && RT.svc[p.svc] === 'active') svcStop(p.svc, tok);
  if (p.bin && getNode(p.bin)) { const pw = walk(parentPath(p.bin)); if (pw) delete pw.node.c[baseName(p.bin)]; }
  addDpkgLog('remove', p.name, p.ver);
  appendLogFile('/var/log/apt/history.log', `Start-Date: ${fmtDT(Date.now(), 'iso_sec')}\nCommandline: apt remove -y ${p.name}\nRemove: ${p.name}:amd64 (${p.ver})\nEnd-Date: ${fmtDT(Date.now(), 'iso_sec')}\n`);
  saveState(); bus.emit('pkgs'); fsChanged();
  return p;
}

// ---------- USB flash drive ----------
function usbPlug() {
  if (ST.usb.plugged) return;
  ST.usb.plugged = true; ST.usb.mounted = true; ST.usb.seen = Date.now();
  addKernLog(`usb 2-1: new high-speed USB device number 3 using xhci_hcd`);
  addKernLog(`usb-storage 2-1:1.0: USB Mass Storage device detected (${USB_DEV.vendor} ${USB_DEV.product})`);
  addKernLog(`sd 2:0:0:0: [sdb] 62521344 512-byte logical blocks: (32.0 GB/29.8 GiB)`);
  addKernLog(`sdb: sdb1 mounted on ${usbMountPath()}`);
  saveState(); bus.emit('usb'); fsChanged();
  toast({ app: 'Files', icon: 'usb', title: `${USB_DEV.label} connected`, text: `Mounted at ${usbMountPath()}`, onclick: () => launchApp('files', { args: usbMountPath() }) });
}
function usbUnplug(clean = true) {
  if (!ST.usb.plugged) return;
  ST.usb.plugged = false; ST.usb.mounted = false;
  addKernLog(clean ? `usb 2-1: USB disconnect, device number 3 (cleanly unmounted)` : `usb 2-1: USB disconnect, device number 3 (WARN: removed without umount)`);
  saveState(); bus.emit('usb'); fsChanged();
}
