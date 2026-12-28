// ---------- boot, sign-in, lock, shutdown, and two-week history seeding ----------
function emitBootLogs(t) {
  addKernLog(`Linux version ${OS.kernel} (buildd@lcy02-amd64-042) (gcc-13) #48-Ubuntu SMP`, { t });
  addKernLog(`DMI: ${HW.maker} ${HW.model}, BIOS ${HW.bios}`, { t: t + 100 });
  addKernLog(`nvme0n1: p1 p2`, { t: t + 400 });
  addSyslog('systemd-journald.service', 'systemd', 'Started systemd-journald.service - Journal Service.', { t: t + 800 });
  addSyslog('NetworkManager.service', 'NetworkManager', `device (${HW.nic}): state change: config -> activated`, { t: t + 1400 });
  addSyslog('ufw.service', 'systemd', 'Finished ufw.service - Uncomplicated firewall.', { t: t + 1600 });
  addAuthLog('sshd', `Server listening on 0.0.0.0 port ${getSshConfig().port}.`, { t: t + 1900, pid: 842 });
}

function emitShutdownLogs(user, kind, t) {
  addSyslog('systemd-logind.service', 'systemd-logind', `System is ${kind === 'restart' ? 'rebooting' : 'powering down'} (initiated by ${user}).`, { t });
  addSyslog('sshd.service', 'sshd', 'Received signal 15; terminating.', { t: t + 300, cat: 'auth' });
  addSyslog('systemd-journald.service', 'systemd-journald', 'Journal stopped', { t: t + 600 });
}

function bootCore() {
  const now = Date.now();
  if (!ST.cleanShutdown && ST.boots > 0) {
    addKernLog('EXT4-fs (nvme0n1p2): recovery complete after unclean shutdown', { prio: 4, t: now - 1000 });
  }
  ST.boots++; ST.cleanShutdown = false; ST.lastBoot = now; ST.lastAlive = now;
  Object.assign(RT, { on: true, bootTime: now, arp: {}, dnsCache: [], ports: {}, session: null, locked: false, sshSessions: [], httpServers: {} });
  bootProcesses();
  emitBootLogs(now - 2500);
  syncAccountFiles();
  syncNetplan();
  syncUfwFile();
  syncAuditRulesFile();
  saveNow();
}

function logonCore(userName) {
  const u = userByName(userName);
  const now = Date.now();
  RT.session = { user: u.name, uid: u.uid, gid: u.gid, start: now };
  u.logons = (u.logons || 0) + 1; u.lastLogon = now;
  addAuthLog('gdm-password', `pam_unix(gdm-password:session): session opened for user ${u.name}(uid=${u.uid}) by (uid=0)`, { unit: 'gdm3.service', pid: randInt(1100, 1900) });
  addSyslog('systemd-logind.service', 'systemd-logind', `New session ${ST.boots} of user ${u.name}.`);
  addLoginRecord(true, u.name, 'tty2', ':0', now);
  userProcesses(u.name);
  RT.lastInput = now;
  saveState();
}

function unlockCore(userName) {
  RT.locked = false; RT.lastInput = Date.now();
  addAuthLog('gdm-password', `gkr-pam: unlocked login keyring for ${userName}`, { unit: 'gdm3.service', pid: randInt(1100, 1900) });
}

function lockCore() {
  RT.locked = true;
  if (RT.session) addSyslog('systemd-logind.service', 'systemd-logind', `Session locked for user ${RT.session.user}.`);
}

function logoffCore() {
  if (!RT.session) return;
  const u = RT.session.user;
  addAuthLog('gdm-password', `pam_unix(gdm-password:session): session closed for user ${u}`, { unit: 'gdm3.service' });
  addSyslog('systemd-logind.service', 'systemd-logind', `Removed session ${ST.boots} of user ${u}.`);
  for (const p of RT.procs.slice()) if (p.kind === 'session' || p.kind === 'app') killProc(p.pid, 15);
  RT.session = null; RT.locked = false;
  saveState();
}

function shutdownCore(kind) {
  const user = RT.session ? RT.session.user : MASTER;
  if (RT.session) logoffCore();
  emitShutdownLogs(user, kind, Date.now());
  ST.cleanShutdown = true; ST.lastShutdown = Date.now();
  RT.on = false; RT.procs = []; RT.session = null; RT.sshSessions = [];
  saveNow();
}

// ---------- two weeks of believable history ----------
function genHistory() {
  const now = Date.now();
  const H = 3600000, M = 60000;
  let day = startOfLocalDay(ST.installedAt);
  const lastDay = startOfLocalDay(now) - DAY;
  let i = 0;
  while (day <= lastDay) {
    const boot = i === 0 ? ST.installedAt : day + 8.5 * H + randInt(0, 60) * M;
    addKernLog(`Linux version ${OS.kernel} #48-Ubuntu SMP`, { t: boot });
    addSyslog('systemd-journald.service', 'systemd', 'Started systemd-journald.service - Journal Service.', { t: boot + 2000 });
    addAuthLog('sshd', 'Server listening on 0.0.0.0 port 22.', { t: boot + 3500, pid: 800 + i });

    const logon = boot + randInt(40, 180) * 1000;
    addAuthLog('gdm-password', `pam_unix(gdm-password:session): session opened for user ${MASTER}(uid=1000) by (uid=0)`, { t: logon, unit: 'gdm3.service', pid: 1200 + i });
    addLoginRecord(true, MASTER, 'tty2', ':0', logon);

    const end = day + 17.5 * H + randInt(0, 90) * M;
    // daily cron & sudo activity
    if (day + 10 * H < end) addSyslog('cron.service', 'CRON', '(root) CMD (   cd / && run-parts --report /etc/cron.hourly)', { t: day + 10.28 * H, pid: 2200 + i });
    if (i % 3 === 1) {
      const st = logon + 1.5 * H;
      addAuthLog('sudo', `  ${MASTER} : TTY=pts/0 ; PWD=/home/${MASTER} ; USER=root ; COMMAND=/usr/bin/apt update`, { t: st, unit: 'sudo', pid: 3100 + i });
    }
    if (i === 4) { // one past USB insertion
      const ut = logon + 2 * H;
      addKernLog(`usb 2-1: new high-speed USB device (${USB_DEV.vendor} ${USB_DEV.product})`, { t: ut });
      ST.usb.seen = ut;
    }
    if (i === 6) { // one past blocked UFW probe from student-laptop
      const pt = logon + 3 * H;
      addUfwLog(`[UFW BLOCK] IN=${HW.nic} OUT= MAC=${HW.mac}:${LAPTOP.mac}:08:00 SRC=${LAPTOP.ip} DST=192.168.1.105 LEN=60 PROTO=TCP SPT=51422 DPT=22 WINDOW=64240 SYN`, pt);
      addAuthLog('sshd', `Failed password for invalid user admin from 192.168.1.50 port 51420 ssh2`, { t: pt - 4000, prio: 4, pid: 800 + i });
      addLoginRecord(false, 'admin', 'ssh', '192.168.1.50', pt - 4000);
    }
    if (i === 8) { // past sudo authentication failure typo
      addAuthLog('sudo', `pam_unix(sudo:auth): authentication failure; logname=${MASTER} uid=1000 tty=/dev/pts/0 user=${MASTER}`, { t: logon + 4 * H, prio: 4, unit: 'sudo', pid: 4100 });
    }
    addAuthLog('gdm-password', `pam_unix(gdm-password:session): session closed for user ${MASTER}`, { t: end, unit: 'gdm3.service', pid: 1200 + i });
    addSyslog('systemd-logind.service', 'systemd-logind', 'System is powering down.', { t: end + 2000 });
    day += DAY; i++;
  }
  ST.cleanShutdown = true; ST.lastShutdown = now - 3600000; ST.boots = i;
  const hist = getNode(`/home/${MASTER}/.bash_history`);
  if (hist) { hist.text = 'ls -la\nuname -a\nip a\nps aux\n'; hist.s = hist.text.length; }
  syncAccountFiles();
  syncNetplan();
  syncUfwFile();
  syncAuditRulesFile();
  syncLogFiles();
}
