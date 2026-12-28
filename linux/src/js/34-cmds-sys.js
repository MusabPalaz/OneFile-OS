// ---------- Linux sysadmin, networking, systemd, journalctl, ufw, auditd, smbclient, apt ----------

// ===== System & Hardware =====
CMDS.uname = (T, a, io) => {
  const { flags } = parseFlags(a);
  if (flags.has('a')) return io.print(`Linux ${ST.hostname} ${OS.kernel} #48-Ubuntu SMP PREEMPT_DYNAMIC ${OS.arch} GNU/Linux`);
  if (flags.has('r')) return io.print(OS.kernel);
  if (flags.has('n')) return io.print(ST.hostname);
  if (flags.has('m')) return io.print(OS.arch);
  io.print('Linux');
};
CMDS.hostname = (T, a, io) => {
  if (!a.length) return io.print(ST.hostname);
  if (!T.tok().root) { io.err('hostname: you must be root to change the host name'); return 1; }
  ST.hostname = a[0];
  const hf = getNode('/etc/hostname'); if (hf) { hf.text = a[0] + '\n'; hf.s = hf.text.length; }
  saveState();
};
CMDS.hostnamectl = (T, a, io) => {
  if (a[0] === 'set-hostname' && a[1]) return CMDS.hostname(T, [a[1]], io);
  io.print(` Static hostname: ${ST.hostname}\n       Icon name: computer-vm\n         Chassis: vm\n      Machine ID: 7c3d8e1a4b294481a92c001f4e8b7a12\n         Boot ID: ${guid().replace(/-/g, '')}\nOperating System: ${OS.name}\n          Kernel: Linux ${OS.kernel}\n    Architecture: x86-64\n Hardware Vendor: ${HW.maker}\n  Hardware Model: ${HW.model}`);
};
CMDS.timedatectl = (T, a, io) => {
  if (a[0] === 'set-timezone' && a[1]) {
    if (!T.tok().root) { io.err('Failed to set time zone: Interactive authentication required.'); return 1; }
    ST.tz = a[1]; saveState(); return 0;
  }
  io.print(`               Local time: ${fmtDT(Date.now(), 'date')}\n           Universal time: ${new Date().toUTCString()}\n                Time zone: ${ST.tz}`);
};
CMDS.uptime = (T, a, io) => {
  const u = RT.session ? 1 + (RT.sshSessions || []).length : (RT.sshSessions || []).length;
  io.print(` ${fmtDT(Date.now(), 'hms')} up ${fmtUptime(Date.now() - (RT.bootTime || Date.now()))},  ${u} user${u === 1 ? '' : 's'},  load average: 0.14, 0.11, 0.08`);
};
CMDS.free = (T, a, io) => {
  const hum = a.includes('-h'), mb = a.includes('-m');
  const tot = HW.ramMB * 1024, used = procMemKB(), buf = 420000, free = Math.max(256000, tot - used - buf);
  const f = kb => hum ? fmtSizeH(kb * 1024).padStart(7) : mb ? String(Math.round(kb / 1024)).padStart(7) : String(kb).padStart(11);
  io.print(`               total        used        free      shared  buff/cache   available`);
  io.print(`Mem:     ${f(tot)} ${f(used)} ${f(free)} ${f(38400)} ${f(buf)} ${f(free + buf)}`);
  io.print(`Swap:    ${f(2097152)} ${f(0)} ${f(2097152)}`);
};
CMDS.df = (T, a, io) => {
  const hum = a.includes('-h'), typ = a.includes('-T');
  const used = diskUsed(), avail = Math.max(0, TOTAL_DISK - used), pct = Math.round(used / TOTAL_DISK * 100);
  const f = b => hum ? fmtSizeH(b).padStart(6) : String(Math.round(b / 1024)).padStart(10);
  io.print(`Filesystem     ${typ ? 'Type     ' : ''}${hum ? '  Size  Used Avail Use%' : ' 1K-blocks      Used Available Use%'} Mounted on`);
  io.print(`/dev/nvme0n1p2 ${typ ? 'ext4     ' : ''}${f(TOTAL_DISK)} ${f(used)} ${f(avail)} ${String(pct).padStart(3)}% /`);
  io.print(`/dev/nvme0n1p1 ${typ ? 'vfat     ' : ''}${hum ? '  511M  6.1M  505M   2%' : '    523248      6240    517008   2%'} /boot/efi`);
  if (ST.usb.plugged && ST.usb.mounted) {
    const uUsed = treeSize(ST.usb.root), uAvail = Math.max(0, USB_DEV.size - uUsed);
    io.print(`${USB_DEV.part.padEnd(14)} ${typ ? 'vfat     ' : ''}${f(USB_DEV.size)} ${f(uUsed)} ${f(uAvail)} ${String(Math.round(uUsed / USB_DEV.size * 100)).padStart(3)}% ${usbMountPath()}`);
  }
  for (const m of ST.mounts || []) {
    io.print(`//${NAS_INFO.ip}/${m.share}`.padEnd(14) + ` ${typ ? 'cifs     ' : ''}${hum ? '  2.0T  410G  1.6T  21%' : '2147483648 429916160 1717567488  21%'} ${m.target}`);
  }
};
CMDS.du = (T, a, io) => {
  const { flags, pos } = parseFlags(a);
  const targets = pos.length ? pos : ['.'];
  for (const t of targets) {
    const w = walk(normPath(t, T.cwd, T.user));
    if (!w) { io.err(`du: cannot access '${t}': No such file or directory`); return 1; }
    const sz = treeSize(w.node);
    io.print(`${flags.has('h') ? fmtSizeH(sz).padEnd(8) : Math.ceil(sz / 1024) + '\t'}${t}`);
  }
};
CMDS.lsblk = (T, a, io) => {
  io.print('NAME        MAJ:MIN RM   SIZE RO TYPE MOUNTPOINTS');
  io.print('nvme0n1     259:0    0 465.8G  0 disk ');
  io.print('├─nvme0n1p1 259:1    0   512M  0 part /boot/efi');
  io.print('└─nvme0n1p2 259:2    0 465.3G  0 part /');
  if (ST.usb.plugged) {
    io.print('sdb           8:16   1  29.8G  0 disk ');
    io.print(`└─sdb1        8:17   1  29.8G  0 part ${ST.usb.mounted ? usbMountPath() : ''}`);
  }
};
CMDS.blkid = (T, a, io) => {
  io.print('/dev/nvme0n1p2: UUID="a1b2c3d4-0001-4a2b-8c3d-112233445566" BLOCK_SIZE="4096" TYPE="ext4"');
  io.print('/dev/nvme0n1p1: UUID="ABCD-1234" TYPE="vfat"');
  if (ST.usb.plugged) io.print(`${USB_DEV.part}: LABEL="${USB_DEV.label}" UUID="${USB_DEV.uuid}" TYPE="vfat"`);
};
CMDS.fdisk = (T, a, io) => {
  if (!T.tok().root) { io.err('fdisk: cannot open /dev/nvme0n1: Permission denied'); return 1; }
  io.print(`Disk ${HW.diskDev}: 465.76 GiB, ${HW.diskBytes} bytes, 976773168 sectors\nDisk model: ${HW.disk}\nDevice           Start       End   Sectors   Size Type\n/dev/nvme0n1p1    2048   1050623   1048576   512M EFI System\n/dev/nvme0n1p2 1050624 976771071 975720448 465.3G Linux filesystem`);
  if (ST.usb.plugged) io.print(`\nDisk ${USB_DEV.dev}: 29.81 GiB, ${USB_DEV.size} bytes\nDevice     Boot Start      End  Sectors  Size Id Type\n/dev/sdb1        2048 62521343 62519296 29.8G  c W95 FAT32 (LBA)`);
};
CMDS.mount = (T, a, io) => {
  if (!a.length) {
    io.print('/dev/nvme0n1p2 on / type ext4 (rw,relatime,errors=remount-ro)');
    io.print('proc on /proc type proc (rw,nosuid,nodev,noexec,relatime)');
    if (ST.usb.plugged && ST.usb.mounted) io.print(`${USB_DEV.part} on ${usbMountPath()} type vfat (rw,nosuid,nodev,uid=1000,gid=1000)`);
    for (const m of ST.mounts || []) io.print(`//${NAS_INFO.ip}/${m.share} on ${m.target} type cifs (${m.ro ? 'ro' : 'rw'},username=${m.user || 'guest'})`);
    return 0;
  }
  if (!T.tok().root) { io.err('mount: only root can use mount'); return 1; }
  const { opts, pos } = parseFlags(a, ['t', 'o']);
  if (opts.t === 'cifs' || (pos[0] && pos[0].startsWith('//'))) {
    const unc = pos[0] || '', target = normPath(pos[1] || '/mnt/nas', T.cwd, T.user);
    const m = unc.match(/^\/\/([^/]+)\/(.+)$/);
    if (!m || !nasReachable()) { io.err(`mount error(113): could not connect to ${unc}`); return 1; }
    const oStr = opts.o || '';
    const uM = oStr.match(/username=([^,]+)/), pM = oStr.match(/password=([^,]+)/);
    const auth = nasAuthShare(m[2], uM ? uM[1] : '', pM ? pM[1] : '');
    if (auth.err) { io.err(`mount error(13): Permission denied (${auth.err})`); return 1; }
    if (!getNode(target)) { io.err(`mount: ${target}: mount point does not exist.`); return 1; }
    ST.mounts = (ST.mounts || []).filter(x => x.target !== target);
    ST.mounts.push({ share: auth.share.name, target, user: uM ? uM[1] : 'guest', ro: auth.share.ro, port: randInt(42000, 58000) });
    saveState(); bus.emit('net'); fsChanged();
    return 0;
  }
  if (pos[0] === USB_DEV.part && ST.usb.plugged) { ST.usb.mounted = true; saveState(); fsChanged(); return 0; }
};
CMDS.umount = (T, a, io) => {
  if (!T.tok().root) { io.err('umount: must be superuser to unmount'); return 1; }
  const t = normPath(a[0] || '', T.cwd, T.user);
  if (t === usbMountPath() || a[0] === USB_DEV.part) { ST.usb.mounted = false; saveState(); fsChanged(); return 0; }
  const before = (ST.mounts || []).length;
  ST.mounts = (ST.mounts || []).filter(m => m.target !== t);
  if (ST.mounts.length === before) { io.err(`umount: ${a[0]}: not mounted.`); return 1; }
  saveState(); bus.emit('net'); fsChanged();
};
CMDS.lscpu = (T, a, io) => io.print(`Architecture:             x86_64\nCPU(s):                   ${HW.logical}\nThread(s) per core:       2\nCore(s) per socket:       ${HW.cores}\nModel name:               ${HW.cpu}\nCPU max MHz:              4400.0000`);
CMDS.lspci = (T, a, io) => io.print(`00:00.0 Host bridge: Intel Corporation 12th Gen Core Processor\n00:02.0 VGA compatible controller: ${HW.gpu}\n00:14.0 USB controller: Intel Corporation USB 3.20 xHCI\n00:1f.6 Ethernet controller: ${HW.nicDesc}\n01:00.0 Non-Volatile memory controller: ${HW.disk}`);
CMDS.lsusb = (T, a, io) => {
  io.print('Bus 001 Device 001: ID 1d6b:0002 Linux Foundation 2.0 root hub');
  io.print('Bus 002 Device 001: ID 1d6b:0003 Linux Foundation 3.0 root hub');
  if (ST.usb.plugged) io.print(`Bus 002 Device 003: ID 0781:5567 SanDisk Corp. ${USB_DEV.product}`);
};
CMDS.dmesg = (T, a, io) => {
  const list = queryJournal({ kern: true, lines: 80 });
  for (const e of list) io.print(`[${((e.t - (RT.bootTime || e.t)) / 1000).toFixed(6).padStart(12)}] ${e.msg}`);
};

// ===== Processes & Signals =====
CMDS.ps = (T, a, io) => {
  const aux = a.some(x => x.includes('aux') || x.includes('a') || x.includes('e'));
  const forest = a.includes('--forest') || a.includes('f');
  const list = aux ? RT.procs : RT.procs.filter(p => p.user === T.user);
  io.print('USER         PID %CPU %MEM    VSZ   RSS TTY      STAT START   TIME COMMAND');
  const totMem = HW.ramMB * 1024;
  for (const p of list.slice().sort((x, y) => x.pid - y.pid)) {
    const pctMem = ((p.mem || 0) / totMem * 100).toFixed(1);
    const prefix = forest && p.ppid > 1 ? ' \\_ ' : '';
    io.print(`${p.user.padEnd(10).slice(0, 10)} ${String(p.pid).padStart(5)} ${p.cpu.toFixed(1).padStart(4)} ${pctMem.padStart(4)} ${String(Math.round((p.mem || 100) * 2.4)).padStart(6)} ${String(p.mem || 0).padStart(5)} ${(p.tty || '?').padEnd(8)} ${(p.stat || 'Ss').padEnd(4)} ${fmtDT(p.start, 'hm24')}   0:00 ${prefix}${p.cmd}`);
  }
};
CMDS.top = (T, a, io) => {
  io.print(`top - ${fmtDT(Date.now(), 'hms')} up ${fmtUptime(Date.now() - (RT.bootTime || Date.now()))},  1 user,  load average: 0.14, 0.11, 0.08`);
  io.print(`Tasks: ${RT.procs.length} total,   1 running, ${RT.procs.length - 1} sleeping,   0 stopped,   0 zombie`);
  io.print(`%Cpu(s):  ${(RT.cpuTotal || 2.1).toFixed(1)} us,  0.8 sy,  0.0 ni, 97.1 id`);
  io.print(`MiB Mem :  ${HW.ramMB.toFixed(1)} total,  ${(HW.ramMB - procMemKB() / 1024).toFixed(1)} free,  ${(procMemKB() / 1024).toFixed(1)} used\n`);
  io.print('    PID USER      PR  NI    VIRT    RES    SHR S  %CPU  %MEM     TIME+ COMMAND');
  for (const p of RT.procs.slice().sort((x, y) => y.cpu - x.cpu).slice(0, 14)) {
    io.print(`${String(p.pid).padStart(7)} ${p.user.padEnd(9).slice(0, 9)} 20   0 ${String(p.mem * 2).padStart(7)} ${String(p.mem).padStart(6)}   4200 S ${p.cpu.toFixed(1).padStart(5)} ${((p.mem / (HW.ramMB * 1024)) * 100).toFixed(1).padStart(5)}   0:00.12 ${p.name}`);
  }
};
CMDS.htop = CMDS.top;
CMDS.pgrep = (T, a, io) => {
  const { flags, opts, pos } = parseFlags(a, ['u']);
  const pat = pos[0] || '';
  const re = new RegExp(pat, 'i');
  const hits = RT.procs.filter(p => (!opts.u || p.user === opts.u) && (re.test(p.name) || re.test(p.cmd)));
  for (const p of hits) io.print(flags.has('a') || flags.has('l') ? `${p.pid} ${flags.has('a') ? p.cmd : p.name}` : String(p.pid));
  return hits.length ? 0 : 1;
};
CMDS.kill = (T, a, io) => {
  let sig = 15, pids = [];
  for (const x of a) {
    if (x === '-9' || x === '-KILL') sig = 9;
    else if (x === '-15' || x === '-TERM') sig = 15;
    else if (x === '-1' || x === '-HUP') sig = 1;
    else if (/^\d+$/.test(x)) pids.push(+x);
  }
  for (const pid of pids) {
    const r = killProc(pid, sig, T.tok());
    if (!r.ok) { io.err(r.msg); return 1; }
  }
};
CMDS.pkill = (T, a, io) => {
  const name = a[a.length - 1];
  const hits = RT.procs.filter(p => p.name.includes(name));
  if (!hits.length) return 1;
  for (const p of hits) { const r = killProc(p.pid, 15, T.tok()); if (!r.ok) { io.err(r.msg); return 1; } }
};
CMDS.killall = CMDS.pkill;
CMDS.lsof = (T, a, io) => {
  const { opts, flags } = parseFlags(a, ['i', 'p', 'u']);
  io.print('COMMAND     PID   USER   FD   TYPE DEVICE SIZE/OFF NODE NAME');
  for (const c of connections()) {
    const p = procByPid(c.pid) || { name: c.name, pid: c.pid, user: 'root' };
    if (opts.i) { const port = opts.i.replace(/^:/, ''); if (!c.la.endsWith(':' + port) && !c.ra.endsWith(':' + port)) continue; }
    if (opts.p && +opts.p !== p.pid) continue;
    if (opts.u && opts.u !== p.user) continue;
    io.print(`${p.name.padEnd(10)} ${String(p.pid).padStart(4)} ${p.user.padEnd(7)}  3u  IPv4  18420      0t0  ${c.proto} ${c.la}${c.state ? ' (' + c.state + ')' : ''}`);
  }
};

// ===== Users, Sudo, Su, Login History =====
CMDS.whoami = (T, a, io) => io.print(T.user);
CMDS.id = (T, a, io) => {
  const u = userByName(a[0] || T.user);
  if (!u) { io.err(`id: '${a[0]}': no such user`); return 1; }
  const gs = groupsOf(u.name).map(gn => { const g = groupByName(gn); return `${g.gid}(${g.name})`; }).join(',');
  const pg = groupByGid(u.gid);
  io.print(`uid=${u.uid}(${u.name}) gid=${u.gid}(${pg ? pg.name : u.gid}) groups=${gs}`);
};
CMDS.groups = (T, a, io) => io.print(groupsOf(a[0] || T.user).join(' '));
CMDS.users = (T, a, io) => io.print(uniq([RT.session && RT.session.user, ...(RT.sshSessions || []).map(s => s.user)].filter(Boolean)).join(' '));
CMDS.who = (T, a, io) => {
  if (RT.session) io.print(`${RT.session.user.padEnd(10)} tty2         ${fmtDT(RT.session.start, 'iso_sec').slice(0, 16)} (:0)`);
  for (const s of RT.sshSessions || []) io.print(`${s.user.padEnd(10)} ${s.tty.padEnd(12)} ${fmtDT(s.start, 'iso_sec').slice(0, 16)} (${s.ip})`);
};
CMDS.w = (T, a, io) => { CMDS.uptime(T, [], io); io.print('USER     TTY      FROM             LOGIN@   IDLE   WHAT'); if (RT.session) io.print(`${RT.session.user.padEnd(8)} tty2     :0               ${fmtDT(RT.session.start, 'hm24')}    0.00s gnome-shell`); for (const s of RT.sshSessions || []) io.print(`${s.user.padEnd(8)} ${s.tty.padEnd(8)} ${s.ip.padEnd(16)} ${fmtDT(s.start, 'hm24')}    0.00s -bash`); };
CMDS.last = (T, a, io) => { for (const r of ST.wtmp.slice().reverse().slice(0, 20)) io.print(`${r.user.padEnd(10)} ${r.tty.padEnd(10)} ${r.host.padEnd(16)} ${fmtDT(r.t, 'date')}`); };
CMDS.lastb = (T, a, io) => {
  if (!T.tok().root) { io.err('lastb: failed to open /var/log/btmp: Permission denied'); return 1; }
  for (const r of ST.btmp.slice().reverse().slice(0, 20)) io.print(`${r.user.padEnd(10)} ${r.tty.padEnd(10)} ${r.host.padEnd(16)} ${fmtDT(r.t, 'date')}`);
};

CMDS.sudo = async (T, a, io) => {
  if (!a.length) { io.err('usage: sudo [-l | -i | -k] [command...]'); return 1; }
  if (a[0] === '-k') { T.sudoUntil = T.user === 'root' ? Infinity : 0; return 0; }
  if (!isSudoer(T.user)) {
    addAuthLog('sudo', `${T.user} : user NOT in sudoers ; TTY=${T.tty} ; PWD=${T.cwd} ; COMMAND=${a.join(' ')}`, { prio: 4, unit: 'sudo' });
    io.err(`${T.user} is not in the sudoers file. This incident will be reported.`);
    return 1;
  }
  if (Date.now() > T.sudoUntil && T.askPassword) {
    let ok = false;
    for (let i = 0; i < 3; i++) {
      const pw = await T.askPassword(`[sudo] password for ${T.user}: `);
      if (pw == null) return 1;
      const r = authenticate(T.user, pw, 'sudo', T.rhost || '');
      if (r.ok) { ok = true; T.sudoUntil = Date.now() + 300000; break; }
      io.print('Sorry, try again.');
    }
    if (!ok) { io.err('sudo: 3 incorrect password attempts'); return 1; }
  }
  if (a[0] === '-l') {
    io.print(`User ${T.user} may run the following commands on ${ST.hostname}:\n    (ALL : ALL) ALL`);
    return 0;
  }
  if (a[0] === '-i' || a[0] === '-s') {
    addAuthLog('sudo', `  ${T.user} : TTY=${T.tty} ; PWD=${T.cwd} ; USER=root ; COMMAND=/bin/bash`, { unit: 'sudo' });
    T.user = 'root'; T.root = true; T.env.USER = 'root'; T.env.HOME = '/root'; T.sudoUntil = Infinity;
    return 0;
  }
  addAuthLog('sudo', `  ${T.user} : TTY=${T.tty} ; PWD=${T.cwd} ; USER=root ; COMMAND=${a.join(' ')}`, { unit: 'sudo' });
  const prevUser = T.user, prevRoot = T.root;
  T.user = 'root'; T.root = true;
  try { await execSimpleCmd(T, a.map(x => /\s/.test(x) ? `"${x}"` : x).join(' '), io, null); }
  finally { T.user = prevUser; T.root = prevRoot; }
  return T.lastExit;
};

CMDS.su = async (T, a, io) => {
  const target = a.filter(x => x !== '-')[0] || 'root';
  const u = userByName(target);
  if (!u) { io.err(`su: user ${target} does not exist`); return 1; }
  if (!T.root && T.askPassword) {
    const pw = await T.askPassword('Password: ');
    if (pw == null || !u.pw || pw !== u.pw) { addAuthLog('su', `FAILED SU (to ${target}) ${T.user} on ${T.tty}`, { prio: 4 }); io.err('su: Authentication failure'); return 1; }
  }
  addAuthLog('su', `(to ${target}) ${T.user} on ${T.tty}`);
  T.user = u.name; T.root = u.uid === 0; T.env.USER = u.name; T.env.HOME = u.home;
  if (a.includes('-')) T.cwd = u.home;
};

CMDS.useradd = (T, a, io) => {
  const { flags, opts, pos } = parseFlags(a, ['s', 'G', 'c', 'd']);
  if (!pos[0]) { io.err('Usage: useradd [options] LOGIN'); return 2; }
  try { createUser({ name: pos[0], createHome: flags.has('m'), shell: opts.s, groups: opts.G ? opts.G.split(',') : [], gecos: opts.c, home: opts.d }, T.tok()); }
  catch (e) { io.err(e.message); return 1; }
};
CMDS.adduser = CMDS.useradd;
CMDS.userdel = (T, a, io) => {
  const { flags, pos } = parseFlags(a);
  if (!pos[0]) return 2;
  try { deleteUser(pos[0], T.tok(), flags.has('r')); } catch (e) { io.err(e.message); return 1; }
};
CMDS.usermod = (T, a, io) => {
  const { flags, opts, pos } = parseFlags(a, ['G', 's']);
  const name = pos[0]; if (!name) return 2;
  try {
    if (flags.has('L')) setUserLock(name, true, T.tok());
    if (flags.has('U')) setUserLock(name, false, T.tok());
    if (opts.G) for (const g of opts.G.split(',')) addUserToGroup(g, name, T.tok());
    if (opts.s) { const u = userByName(name); if (!T.tok().root) throw new Error('Permission denied.'); if (u) { u.shell = opts.s; syncAccountFiles(); usersChanged(); } }
  } catch (e) { io.err(e.message); return 1; }
};
CMDS.passwd = async (T, a, io) => {
  const { flags, pos } = parseFlags(a);
  const name = pos[0] || T.user;
  try {
    if (flags.has('S')) { const u = userByName(name); if (!u) throw new Error(`Unknown user ${name}`); io.print(`${u.name} ${u.locked ? 'L' : 'P'} ${fmtDT(u.pwSet || u.created, 'iso')} 0 99999 7 -1`); return 0; }
    if (flags.has('l')) { setUserLock(name, true, T.tok()); io.print('passwd: password expiry information changed.'); return 0; }
    if (flags.has('u')) { setUserLock(name, false, T.tok()); io.print('passwd: password expiry information changed.'); return 0; }
    const np = T.askPassword ? await T.askPassword(`New password for ${name}: `) : null;
    if (np == null) return 1;
    setPassword(name, np, T.tok());
    io.print('passwd: password updated successfully');
  } catch (e) { io.err(e.message); return 1; }
};
CMDS.groupadd = (T, a, io) => { try { createGroup(a[0], T.tok()); } catch (e) { io.err(e.message); return 1; } };
CMDS.groupdel = (T, a, io) => { try { deleteGroup(a[0], T.tok()); } catch (e) { io.err(e.message); return 1; } };
CMDS.gpasswd = (T, a, io) => {
  const { opts, pos } = parseFlags(a, ['a', 'd']);
  try {
    if (opts.a) { addUserToGroup(pos[0], opts.a, T.tok()); io.print(`Adding user ${opts.a} to group ${pos[0]}`); }
    else if (opts.d) { removeUserFromGroup(pos[0], opts.d, T.tok()); io.print(`Removing user ${opts.d} from group ${pos[0]}`); }
  } catch (e) { io.err(e.message); return 1; }
};
CMDS.faillock = (T, a, io) => {
  const { flags, opts } = parseFlags(a, ['user']);
  const uName = opts.user || MASTER;
  if (flags.has('reset')) { try { unlockFaillock(uName, T.tok()); } catch (e) { io.err(e.message); return 1; } return 0; }
  const u = userByName(uName);
  if (!u) { io.err(`faillock: User '${uName}' not found`); return 1; }
  io.print(`${u.name}: ${u.bad || 0} consecutive failed logins${lockRemaining(u) ? ` (LOCKED ${lockRemaining(u)}s left)` : ''}`);
};

// ===== Systemd, Journalctl, Crontab =====
CMDS.systemctl = (T, a, io) => {
  const posArgs = a.filter(x => !x.startsWith('-'));
  const sub = posArgs[0], target = posArgs[1];
  if (sub === 'daemon-reload') { addSyslog('systemd', 'systemd', 'Reloading requested from client...'); return 0; }
  if (sub === 'list-units' || !sub) {
    io.print('  UNIT                      LOAD   ACTIVE SUB     DESCRIPTION');
    for (const s of allServices()) {
      const act = RT.svc[s.name] || 'inactive';
      if (a.includes('--all') || act === 'active' || act === 'failed') {
        io.print(`  ${(s.name + '.service').padEnd(25)} loaded ${act.padEnd(6)} ${(act === 'active' ? 'running' : 'dead').padEnd(7)} ${s.desc}`);
      }
    }
    return 0;
  }
  if (sub === 'list-unit-files') {
    io.print('UNIT FILE                   STATE');
    for (const s of allServices()) {
      const en = ST.svc[s.name] && ST.svc[s.name].en;
      io.print(`${(s.name + '.service').padEnd(27)} ${en ? 'enabled' : 'disabled'}`);
    }
    return 0;
  }
  if (!target) { io.err(`Usage: systemctl ${sub} UNIT`); return 1; }
  const s = svcDef(target);
  if (!s) { io.err(`Unit ${target}.service could not be found.`); return 4; }
  try {
    if (sub === 'status') {
      const act = RT.svc[s.name] || 'inactive', en = ST.svc[s.name] && ST.svc[s.name].en ? 'enabled' : 'disabled';
      const p = RT.procs.find(x => x.svc === s.name);
      io.print(`● ${s.name}.service - ${s.desc}`);
      io.print(`     Loaded: loaded (${s.custom ? '/etc/systemd/system' : '/usr/lib/systemd/system'}/${s.name}.service; ${en})`);
      io.print(`     Active: ${act} (${act === 'active' ? 'running' : 'dead'})`);
      if (p) io.print(`   Main PID: ${p.pid} (${p.name})\n     Memory: ${fmtSize(p.mem * 1024)}`);
      for (const e of queryJournal({ unit: s.name, lines: 5 })) io.print(`${fmtSyslogTs(e.t)} ${ST.hostname} ${e.tag}: ${e.msg}`);
      return act === 'active' ? 0 : 3;
    }
    if (sub === 'is-active') { const act = RT.svc[s.name] || 'inactive'; io.print(act); return act === 'active' ? 0 : 3; }
    if (sub === 'is-enabled') { const en = ST.svc[s.name] && ST.svc[s.name].en ? 'enabled' : 'disabled'; io.print(en); return en === 'enabled' ? 0 : 1; }
    if (sub === 'cat') { io.print(fsRead((s.custom ? '/etc/systemd/system/' : '/usr/lib/systemd/system/') + s.name + '.service', T.tok())); return 0; }
    if (sub === 'start') { svcStart(s.name, T.tok()); return 0; }
    if (sub === 'stop') { svcStop(s.name, T.tok()); return 0; }
    if (sub === 'restart') { svcRestart(s.name, T.tok()); return 0; }
    if (sub === 'enable') { svcEnable(s.name, T.tok()); if (a.includes('--now')) svcStart(s.name, T.tok()); return 0; }
    if (sub === 'disable') { svcDisable(s.name, T.tok()); if (a.includes('--now')) svcStop(s.name, T.tok()); return 0; }
  } catch (e) { io.err(e.message); return 1; }
};
CMDS.service = (T, a, io) => a.length >= 2 ? CMDS.systemctl(T, [a[1], a[0]], io) : 1;

CMDS.journalctl = (T, a, io) => {
  const { flags, opts } = parseFlags(a, ['u', 'p', 'n', 'g', 'grep', 'o', 'since']);
  const list = queryJournal({
    unit: opts.u,
    prio: opts.p != null ? +opts.p : null,
    lines: opts.n ? +opts.n : (flags.has('e') ? 50 : 80),
    kern: flags.has('k'),
    boot: flags.has('b'),
    reverse: flags.has('r'),
    grep: opts.g || opts.grep,
  });
  for (const e of list) {
    if (opts.o === 'json') io.print(JSON.stringify({ __REALTIME_TIMESTAMP: e.t * 1000, _SYSTEMD_UNIT: e.unit, SYSLOG_IDENTIFIER: e.tag, PRIORITY: String(e.prio), MESSAGE: e.msg }));
    else io.print(`${fmtSyslogTs(e.t)} ${ST.hostname} ${e.tag}${e.pid ? '[' + e.pid + ']' : ''}: ${e.msg}`);
  }
};

CMDS.crontab = async (T, a, io) => {
  const { flags, opts } = parseFlags(a, ['u']);
  const user = opts.u && T.tok().root ? opts.u : T.user;
  const path = '/var/spool/cron/crontabs/' + user;
  if (flags.has('l')) {
    const n = getNode(path);
    if (!n) { io.err(`no crontab for ${user}`); return 1; }
    io.print(n.text.replace(/\n$/, ''));
    return 0;
  }
  if (flags.has('r')) {
    if (getNode(path)) fsRm(path, makeToken('root', true));
    addSyslog('cron.service', 'crontab', `(${user}) DELETE (${user})`);
    return 0;
  }
  if (flags.has('e')) {
    if (!getNode(path)) {
      const uObj = userByName(user);
      const n = fsWrite(path, `# m h  dom mon dow   command\n`, makeToken('root', true), { mode: 0o600 });
      if (uObj && n) { n.uid = uObj.uid; n.gid = uObj.gid; fsChanged(); }
    }
    await openTermEditor(T, 'nano', path);
    addSyslog('cron.service', 'crontab', `(${user}) REPLACE (${user})`);
    return 0;
  }
  io.err('Usage: crontab [-u user] {-l | -e | -r}'); return 1;
};

// ===== Networking, UFW, SSH, SMB =====
CMDS.ip = (T, a, io) => {
  const sub = lc(a[0] || 'a');
  const n = netIf();
  if (sub === 'a' || sub === 'addr' || sub === 'address') {
    io.print(`1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536 state UNKNOWN\n    link/loopback 00:00:00:00:00:00 brd 00:00:00:00:00:00\n    inet 127.0.0.1/8 scope host lo\n    inet6 ::1/128 scope host`);
    io.print(`2: ${HW.nic}: <BROADCAST,MULTICAST${n.up ? ',UP,LOWER_UP' : ''}> mtu 1500 state ${n.up ? 'UP' : 'DOWN'}\n    link/ether ${HW.mac} brd ff:ff:ff:ff:ff:ff`);
    if (n.hasIp) io.print(`    inet ${n.ip}/${maskBits(n.mask)} brd 192.168.1.255 scope global ${n.dhcp ? 'dynamic ' : ''}${HW.nic}\n    inet6 ${HW.ll6}/64 scope link`);
    return 0;
  }
  if (sub === 'r' || sub === 'route') {
    if (n.gw) io.print(`default via ${n.gw} dev ${HW.nic} proto ${n.dhcp ? 'dhcp' : 'static'} metric 100`);
    if (n.hasIp) io.print(`192.168.1.0/24 dev ${HW.nic} proto kernel scope link src ${n.ip} metric 100`);
    return 0;
  }
  if (sub === 'n' || sub === 'neigh') {
    for (const [ip, mac] of Object.entries(RT.arp)) io.print(`${ip} dev ${HW.nic} lladdr ${mac} REACHABLE`);
    return 0;
  }
  io.print(`2: ${HW.nic}: <BROADCAST,MULTICAST${n.up ? ',UP,LOWER_UP' : ''}> state ${n.up ? 'UP' : 'DOWN'}`);
};
CMDS.ifconfig = (T, a, io) => CMDS.ip(T, ['a'], io);
CMDS.route = (T, a, io) => CMDS.ip(T, ['r'], io);
CMDS.arp = (T, a, io) => CMDS.ip(T, ['n'], io);

CMDS.ss = (T, a, io) => {
  const { flags } = parseFlags(a);
  const onlyListen = flags.has('l'), showProc = flags.has('p');
  const wantTcp = flags.has('t') || !flags.has('u'), wantUdp = flags.has('u') || !flags.has('t');
  io.print('Netid  State      Recv-Q Send-Q   Local Address:Port      Peer Address:Port  ' + (showProc ? 'Process' : ''));
  for (const c of connections()) {
    if (c.proto === 'TCP' && !wantTcp) continue;
    if (c.proto === 'UDP' && !wantUdp) continue;
    if (onlyListen && c.state !== 'LISTEN' && c.proto === 'TCP') continue;
    const procCol = showProc ? `users:(("${c.name}",pid=${c.pid},fd=3))` : '';
    io.print(`${lc(c.proto).padEnd(6)} ${(c.state || 'UNCONN').padEnd(10)} 0      0      ${c.la.padEnd(23)} ${c.ra.padEnd(18)} ${procCol}`);
  }
};
CMDS.netstat = CMDS.ss;

CMDS.ping = async (T, a, io) => {
  const { opts, pos } = parseFlags(a, ['c']);
  const target = pos[0];
  if (!target) { io.err('ping: usage error: Destination address required'); return 1; }
  const count = opts.c ? Math.max(1, +opts.c) : Infinity;
  const res = resolveName(target);
  if (res.err) { io.err(`ping: ${target}: Temporary failure in name resolution`); return 2; }
  io.print(`PING ${target} (${res.ip}) 56(84) bytes of data.`);
  let tx = 0, rx = 0;
  for (let seq = 1; seq <= count; seq++) {
    if (io.cancelled || T.closed) break;
    tx++;
    const r = reach(res.ip);
    if (r.ok) { rx++; io.print(`64 bytes from ${res.ip}: icmp_seq=${seq} ttl=${r.ttl} time=${(r.rtt + Math.random() * 0.6).toFixed(1)} ms`); }
    else if (r.err === 'timeout') io.print(`Request timeout for icmp_seq ${seq}`);
    else { io.err(`ping: connect: Network is unreachable`); return 2; }
    if (seq < count && !(await io.sleep(1000))) break;
  }
  io.print(`\n--- ${target} ping statistics ---\n${tx} packets transmitted, ${rx} received, ${tx ? Math.round((tx - rx) / tx * 100) : 0}% packet loss`);
  return io.cancelled ? 130 : (rx > 0 ? 0 : 1);
};

CMDS.traceroute = async (T, a, io) => {
  const target = a[0]; if (!target) return 1;
  const res = resolveName(target);
  if (res.err) { io.err(`${target}: Name or service not known`); return 2; }
  io.print(`traceroute to ${target} (${res.ip}), 30 hops max, 60 byte packets`);
  const hops = traceHops(res.ip);
  for (let i = 0; i < hops.length; i++) {
    const h = hops[i];
    io.print(h.timeout ? ` ${String(i + 1).padStart(2)}  * * *` : ` ${String(i + 1).padStart(2)}  ${h.name || h.ip} (${h.ip})  ${h.rtt} ms`);
    if (!(await io.sleep(150))) break;
  }
};

CMDS.dig = (T, a, io) => {
  const host = a.find(x => !x.startsWith('@') && !x.startsWith('+'));
  if (!host) return 1;
  const r = resolveName(host, { noHosts: true });
  if (r.err) { io.print(`;; connection timed out / NXDOMAIN for ${host}`); return 1; }
  io.print(`; <<>> DiG 9.18.28-Ubuntu <<>> ${host}\n;; ANSWER SECTION:\n${host}.\t\t300\tIN\tA\t${r.ip}\n\n;; SERVER: ${r.server || '127.0.0.53'}#53`);
};
CMDS.nslookup = (T, a, io) => {
  const host = a[0]; if (!host) return 1;
  const r = resolveName(host, { noHosts: true });
  if (r.err) { io.print(`** server can't find ${host}: NXDOMAIN`); return 1; }
  io.print(`Server:\t\t${r.server || '127.0.0.53'}\nAddress:\t${r.server || '127.0.0.53'}#53\n\nNon-authoritative answer:\nName:\t${host}\nAddress: ${r.ip}`);
};
CMDS.host = (T, a, io) => { const r = resolveName(a[0], { noHosts: true }); if (r.err) return 1; io.print(`${a[0]} has address ${r.ip}`); };

CMDS.curl = (T, a, io) => {
  const { flags, opts, pos } = parseFlags(a, ['o']);
  const url = pos.find(x => !x.startsWith('-'));
  if (!url) { io.err('curl: try \'curl --help\''); return 2; }
  const m = url.match(/^https?:\/\/([^/:]+)(?::(\d+))?(\/.*)?$/i);
  const host = m ? m[1] : url, port = m && m[2] ? +m[2] : 80, path = (m && m[3]) || '/';
  const res = resolveName(host);
  if (res.err) { io.err(`curl: (6) Could not resolve host: ${host}`); return 6; }
  if (res.ip === '127.0.0.1' || res.ip === '127.0.1.1' || res.ip === ST.net.ip) {
    if ((port === 80 && RT.svc.apache2 === 'active') || RT.httpServers[port]) {
      const hdr = `HTTP/1.1 200 OK\r\nServer: ${RT.httpServers[port] ? 'SimpleHTTP/0.6 Python/3.12' : 'Apache/2.4.58 (Ubuntu)'}\r\nContent-Type: text/html\r\n`;
      const body = getNode('/var/www/html/index.html') ? getNode('/var/www/html/index.html').text : '<h1>It works!</h1>';
      if (opts.o) fsWrite(normPath(opts.o, T.cwd, T.user), body, T.tok());
      else io.print(flags.has('I') ? hdr : body);
      return 0;
    }
    io.err(`curl: (7) Failed to connect to ${host} port ${port}: Connection refused`); return 7;
  }
  const rc = reach(res.ip);
  if (!rc.ok) { io.err(`curl: (7) Failed to connect to ${host}: Network unreachable`); return 7; }
  io.print(flags.has('I') ? `HTTP/2 200\nserver: nginx\ncontent-type: text/html` : `<!doctype html><html><title>${host}</title><body><h1>${host}${path}</h1><p>200 OK from ${res.ip}</p></body></html>`);
};
CMDS.wget = CMDS.curl;

CMDS.ufw = (T, a, io) => {
  const sub = lc(a[0] || 'status');
  const u = ST.cfg.ufw;
  if (sub === 'status') {
    if (!T.tok().root) { io.err('ERROR: You need to be root to run this script'); return 1; }
    if (!u.enabled) { io.print('Status: inactive'); return 0; }
    const verbose = a.includes('verbose'), numbered = a.includes('numbered');
    io.print('Status: active');
    if (verbose) io.print(`Logging: on (${u.logging})\nDefault: ${u.defaultIn} (incoming), ${u.defaultOut} (outgoing), disabled (routed)\nNew profiles: skip`);
    if (u.rules.length) {
      io.print('\n     To                         Action      From\n     --                         ------      ----');
      u.rules.forEach((r, i) => io.print(`${numbered ? `[${String(i + 1).padStart(2)}] ` : '     '}${`${r.port}/${r.proto}`.padEnd(26)} ${r.action.padEnd(11)} ${r.from || 'Anywhere'}`));
    }
    return 0;
  }
  if (!T.tok().root) { io.err('ERROR: You need to be root to run this script'); return 1; }
  try {
    if (sub === 'enable') { u.enabled = true; RT.svc.ufw = 'active'; syncUfwFile(); saveState(); bus.emit('cfg'); io.print('Firewall is active and enabled on system startup'); return 0; }
    if (sub === 'disable') { u.enabled = false; RT.svc.ufw = 'inactive'; syncUfwFile(); saveState(); bus.emit('cfg'); io.print('Firewall stopped and disabled on system startup'); return 0; }
    if (sub === 'allow' && a[1]) { ufwAllow(a[1], T.tok()); io.print('Rule added'); return 0; }
    if (sub === 'deny' && a[1]) { ufwDeny(a[1], T.tok()); io.print('Rule added'); return 0; }
    if (sub === 'delete') {
      if (/^\d+$/.test(a[1])) { ufwDelete(+a[1] - 1, T.tok()); io.print('Rule deleted'); return 0; }
      const idx = u.rules.findIndex(r => lc(`${r.port}/${r.proto}`) === lc(a[2] || a[1]) || lc(r.label) === lc(a[2] || a[1]));
      if (idx >= 0) { ufwDelete(idx, T.tok()); io.print('Rule deleted'); return 0; }
      io.err('Could not delete non-existent rule'); return 1;
    }
    if (sub === 'default' && a[1]) { u.defaultIn = lc(a[1]); saveState(); bus.emit('cfg'); io.print(`Default incoming policy changed to '${u.defaultIn}'`); return 0; }
    if (sub === 'logging' && a[1]) { u.logging = lc(a[1]); syncUfwFile(); saveState(); io.print(`Logging ${u.logging === 'off' ? 'disabled' : 'enabled (' + u.logging + ')'}`); return 0; }
    if (sub === 'reset') { u.rules = []; u.enabled = false; saveState(); bus.emit('cfg'); io.print('Resetting all rules to installed defaults.'); return 0; }
  } catch (e) { io.err(e.message); return 1; }
};

CMDS.iptables = (T, a, io) => {
  if (!T.tok().root) { io.err('iptables v1.8.10 (nf_tables): Could not fetch rule set generation id: Permission denied (you must be root)'); return 1; }
  const u = ST.cfg.ufw;
  io.print(`Chain INPUT (policy ${u.enabled && u.defaultIn === 'deny' ? 'DROP' : 'ACCEPT'})`);
  io.print('target     prot opt source               destination');
  if (u.enabled) for (const r of u.rules) io.print(`${r.action === 'ALLOW' ? 'ACCEPT' : 'DROP'}     ${r.proto.padEnd(4)} --  0.0.0.0/0            0.0.0.0/0            ${r.proto} dpt:${r.port}`);
  io.print(`\nChain FORWARD (policy DROP)\n\nChain OUTPUT (policy ACCEPT)`);
};

CMDS.smbclient = (T, a, io) => {
  const { opts, pos } = parseFlags(a, ['L', 'U', 'c']);
  if (opts.L) {
    if (!nasReachable()) { io.err('do_connect: Connection to ' + opts.L + ' failed (Error NT_STATUS_HOST_UNREACHABLE)'); return 1; }
    io.print('\tSharename       Type      Comment\n\t---------       ----      -------');
    for (const s of NAS_SHARES) io.print(`\t${s.name.padEnd(15)} ${s.ipc ? 'IPC' : 'Disk'}      ${s.comment}`);
    return 0;
  }
  const unc = pos[0] || '';
  const m = unc.match(/^\/\/([^/]+)\/([^/]+)$/);
  if (!m || !nasReachable()) { io.err(`tree connect failed: NT_STATUS_BAD_NETWORK_NAME`); return 1; }
  const [un, pw] = (opts.U || '').split('%');
  const auth = nasAuthShare(m[2], un || '', pw || '');
  if (auth.err) { io.err(`session setup failed: ${auth.err}`); return 1; }
  const cmds = (opts.c || 'ls').split(';').map(x => x.trim()).filter(Boolean);
  const root = NAS_TREE[auth.share.name];
  for (const c of cmds) {
    const [op, arg] = c.split(/\s+/);
    if (op === 'ls' || op === 'dir') {
      let cur = root;
      if (arg) for (const p of arg.split('/').filter(Boolean)) cur = cur && cur.c && cur.c[p];
      if (!cur) { io.err(`NT_STATUS_NO_SUCH_FILE listing ${arg}`); continue; }
      for (const k of Object.values(cur.c || {})) io.print(`  ${k.n.padEnd(28)} ${k.t === 'd' ? 'D' : 'A'} ${String(fileSize(k)).padStart(8)}`);
    } else if (op === 'get' && arg) {
      let cur = root;
      for (const p of arg.split('/').filter(Boolean)) cur = cur && cur.c && cur.c[p];
      if (!cur || cur.t === 'd') { io.err(`NT_STATUS_OBJECT_NAME_NOT_FOUND opening remote file ${arg}`); continue; }
      fsWrite(normPath(baseName(arg), T.cwd, T.user), cur.text || '', T.tok());
      io.print(`getting file ${arg} as ${baseName(arg)} (${fileSize(cur)} bytes)`);
    }
  }
};

// ===== Packages, ClamAV, Auditd, Power =====
CMDS.apt = (T, a, io) => {
  const sub = a[0];
  if (sub === 'update') {
    if (!T.tok().root) { io.err('E: Could not open lock file /var/lib/apt/lists/lock - open (13: Permission denied)'); return 100; }
    io.print('Hit:1 http://archive.ubuntu.com/ubuntu noble InRelease\nReading package lists... Done'); return 0;
  }
  if (sub === 'list') {
    for (const p of PKG_CATALOG) if (!a.includes('--installed') || ST.pkgs[p.name]) io.print(`${p.name}/noble ${p.ver} amd64 ${ST.pkgs[p.name] ? '[installed]' : ''}`);
    return 0;
  }
  if (sub === 'search' && a[1]) {
    for (const p of PKG_CATALOG) if (lc(p.name + p.desc).includes(lc(a[1]))) io.print(`${p.name}/noble ${p.ver} amd64\n  ${p.desc}`);
    return 0;
  }
  if (sub === 'install') {
    const names = a.slice(1).filter(x => !x.startsWith('-'));
    for (const nm of names) {
      try { const r = aptInstall(nm, T.tok()); io.print(r.already ? `${nm} is already the newest version (${r.pkg.ver}).` : `Setting up ${nm} (${r.pkg.ver}) ...`); }
      catch (e) { io.err(e.message); return 100; }
    }
    return 0;
  }
  if (sub === 'remove' || sub === 'purge') {
    const names = a.slice(1).filter(x => !x.startsWith('-'));
    for (const nm of names) {
      try { const p = aptRemove(nm, T.tok()); io.print(`Removing ${p.name} (${p.ver}) ...`); }
      catch (e) { io.err(e.message); return 100; }
    }
    return 0;
  }
  io.print('Usage: apt [update | install <pkg> | remove <pkg> | list | search <term>]');
};
CMDS['apt-get'] = CMDS.apt;
CMDS.dpkg = (T, a, io) => {
  if (a[0] === '-l') {
    io.print('ii  Name                         Version                       Description');
    for (const p of PKG_CATALOG) if (ST.pkgs[p.name]) io.print(`ii  ${p.name.padEnd(28)} ${p.ver.padEnd(29)} ${p.desc}`);
    return 0;
  }
  if (a[0] === '-S' && a[1]) {
    const hit = PKG_CATALOG.find(p => p.bin === a[1] || (p.bin && p.bin.endsWith('/' + baseName(a[1]))));
    if (hit && ST.pkgs[hit.name]) io.print(`${hit.name}: ${hit.bin}`); else { io.err(`dpkg-query: no path found matching pattern ${a[1]}`); return 1; }
  }
};

CMDS.clamscan = (T, a, io) => {
  const { flags, pos } = parseFlags(a);
  const target = normPath(pos[0] || '.', T.cwd, T.user);
  const r = clamScanPath(target, { recursive: flags.has('r'), remove: flags.has('remove') });
  for (const hit of r.results) io.print(`${hit.path}: ${hit.sig} FOUND`);
  io.print(`\n----------- SCAN SUMMARY -----------\nScanned files: ${r.scanned}\nInfected files: ${r.infected}`);
  return r.infected > 0 ? 1 : 0;
};
CMDS.freshclam = (T, a, io) => io.print('ClamAV update process started\ndaily.cvd database is up-to-date (version: 27450)');

CMDS.auditctl = (T, a, io) => {
  if (!T.tok().root) { io.err('You must be root to run auditctl.'); return 1; }
  if (a[0] === '-l') {
    if (!ST.cfg.audit.rules.length) { io.print('No rules'); return 0; }
    for (const r of ST.cfg.audit.rules) io.print(r.type === 'watch' ? `-w ${r.path} -p ${r.perms} -k ${r.key}` : `-a always,exit -F arch=b64 -S ${r.syscall} -F key=${r.key}`);
    return 0;
  }
  if (a[0] === '-D') { auditClearRules(T.tok()); io.print('No rules'); return 0; }
  const { opts } = parseFlags(a, ['w', 'p', 'k', 'a', 'F', 'S']);
  try {
    if (opts.w) { auditAddWatch(opts.w, opts.p || 'rwxa', opts.k || 'custom', T.tok()); return 0; }
    if (opts.S) { auditAddSyscall(opts.S, opts.k || 'exec_log', T.tok()); return 0; }
  } catch (e) { io.err(e.message); return 1; }
};
CMDS.ausearch = (T, a, io) => {
  if (!T.tok().root) { io.err('Error opening /var/log/audit/audit.log (Permission denied)'); return 1; }
  const { opts } = parseFlags(a, ['k', 'm']);
  const txt = fsRead('/var/log/audit/audit.log', T.tok());
  const rawLines = txt.split('\n').filter(Boolean);
  let lines = [];
  if (opts.k) {
    let keepFollow = false;
    for (const l of rawLines) {
      if (l.includes(`key="${opts.k}"`)) {
        keepFollow = true;
        if (!opts.m || l.includes(`type=${opts.m}`)) lines.push(l);
      } else if (keepFollow && (l.startsWith('type=EXECVE') || l.startsWith('type=PATH'))) {
        if (!opts.m || l.includes(`type=${opts.m}`)) lines.push(l);
      } else {
        keepFollow = false;
      }
    }
  } else {
    lines = rawLines.filter(l => !opts.m || l.includes(`type=${opts.m}`));
  }
  if (!lines.length) { io.print('<no matches>'); return 1; }
  io.print(lines.join('\n'));
};
CMDS.aureport = (T, a, io) => {
  if (!T.tok().root) { io.err('Error opening /var/log/audit/audit.log (Permission denied)'); return 1; }
  const txt = fsRead('/var/log/audit/audit.log', T.tok());
  const lines = txt.split('\n').filter(Boolean);
  io.print(`Summary Report\n======================\nNumber of events in /var/log/audit/audit.log: ${lines.length}\nNumber of failed logins (btmp): ${ST.btmp.length}\nNumber of active audit rules: ${ST.cfg.audit.rules.length}`);
};

CMDS['xdg-open'] = (T, a, io) => { if (!a[0]) return 1; xdgOpen(normPath(a[0], T.cwd, T.user)); };
CMDS.reboot = (T, a, io) => { if (!T.tok().root) { io.err('Failed to reboot: Interactive authentication required.'); return 1; } powerAction('restart'); };
CMDS.poweroff = (T, a, io) => { if (!T.tok().root) { io.err('Failed to power off: Interactive authentication required.'); return 1; } powerAction('shutdown'); };
CMDS.shutdown = CMDS.poweroff;
CMDS.ssh = (T, a, io) => { io.print('Tip: To test external SSH connections into linuxlab from another machine,\nclick "Student Laptop" in the top-right bar!'); };
