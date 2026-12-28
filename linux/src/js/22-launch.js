// ---------- application registry & launcher ----------
const APPS = {
  files: { name: 'Files', icon: 'files', cat: 'Utilities', exe: '/usr/bin/nautilus', kw: ['nautilus', 'files', 'folders', 'home'], mem: 54000, open: c => openFiles(c) },
  firefox: { name: 'Firefox', icon: 'firefox', cat: 'Internet', exe: '/usr/bin/firefox', kw: ['firefox', 'browser', 'web', 'internet'], mem: 145000, open: c => openFirefox(c) },
  terminal: { name: 'Terminal', icon: 'terminal', cat: 'System', exe: '/usr/bin/gnome-terminal', kw: ['terminal', 'bash', 'shell', 'console', 'cmd'], mem: 38000, open: c => openTerminal(c) },
  editor: { name: 'Text Editor', icon: 'editor', cat: 'Utilities', exe: '/usr/bin/gnome-text-editor', kw: ['editor', 'gedit', 'text', 'nano'], mem: 28000, open: c => openEditor(c) },
  sysmon: { name: 'System Monitor', icon: 'sysmon', cat: 'System', exe: '/usr/bin/gnome-system-monitor', kw: ['system monitor', 'processes', 'cpu', 'memory', 'top'], mem: 42000, open: c => openSysMon(c) },
  logs: { name: 'Logs', icon: 'logs', cat: 'System', exe: '/usr/bin/gnome-logs', kw: ['logs', 'journalctl', 'auth.log', 'syslog', 'ufw.log'], mem: 34000, open: c => openLogsGui(c) },
  settings: { name: 'Settings', icon: 'settings', cat: 'Preferences', exe: '/usr/bin/gnome-control-center', kw: ['settings', 'network', 'users', 'ssh', 'about', 'reset'], mem: 46000, open: c => openSettingsWin(c) },
  firewall: { name: 'Firewall (GUFW)', icon: 'firewall', cat: 'Security', exe: '/usr/bin/gufw', kw: ['firewall', 'ufw', 'gufw', 'ports'], mem: 29000, open: c => openGufw(c) },
  disks: { name: 'Disks', icon: 'disks', cat: 'Utilities', exe: '/usr/bin/gnome-disks', kw: ['disks', 'usb', 'partitions', 'lsblk'], mem: 26000, open: c => openDisks(c) },
  security: { name: 'Security & ClamAV', icon: 'shield', cat: 'Security', exe: '/usr/bin/clamscan', kw: ['clamav', 'antivirus', 'eicar', 'auditd', 'security'], mem: 31000, open: c => openSecurityApp(c) },
  software: { name: 'Ubuntu Software', icon: 'software', cat: 'System', exe: '/usr/bin/snap-store', kw: ['software', 'apt', 'packages', 'install'], mem: 64000, open: c => openSoftwareApp(c) },
};
const DOCK_PINNED = ['files', 'firefox', 'terminal', 'editor', 'sysmon', 'logs', 'settings', 'firewall'];

function allApps() {
  return Object.entries(APPS).map(([id, a]) => Object.assign(a, { id })).sort((a, b) => a.name.localeCompare(b.name));
}
function searchApps(q) {
  q = lc(q);
  const out = [];
  for (const [id, a] of Object.entries(APPS)) {
    a.id = id;
    const nm = lc(a.name);
    let s = 0;
    if (nm === q) s = 100;
    else if (nm.startsWith(q)) s = 80;
    else if ((a.kw || []).some(k => k === q)) s = 90;
    else if ((a.kw || []).some(k => k.startsWith(q))) s = 60;
    else if (nm.includes(q) || (a.kw || []).some(k => k.includes(q))) s = 35;
    if (s) out.push([s, a]);
  }
  return out.sort((a, b) => b[0] - a[0]).map(x => x[1]);
}

function launchApp(id, opts = {}) {
  const a = APPS[id];
  if (!a || !RT.session) return null;
  a.id = id;
  const user = opts.user || RT.session.user;
  const proc = spawnProc({
    name: baseName(a.exe),
    path: a.exe,
    cmd: a.exe + (opts.args ? ' ' + opts.args : ''),
    user,
    ppid: RT.shellPid || 1,
    kind: 'app',
    mem: a.mem || 24000,
    tty: 'tty2',
  });
  return a.open({ pid: proc.pid, user, args: opts.args, cwd: opts.cwd, page: opts.page });
}

function xdgOpen(path) {
  const abs = normPath(path);
  const n = getNode(abs);
  if (!n) return errBox(`${abs}: No such file or directory`);
  if (n.t === 'd') return launchApp('files', { args: abs });
  const ext = extOf(n.n);
  if (n.text != null || ['txt', 'md', 'sh', 'py', 'conf', 'log', 'yaml', 'service', 'rules', 'ini'].includes(ext) || !ext) {
    return launchApp('editor', { args: abs });
  }
  infoBox(`File: ${abs}\nSize: ${fmtSize(fileSize(n))}\nPermissions: ${modeStr(n)}\nOwner: ${ownerName(n.uid)}:${groupName(n.gid)}`, null, n.n);
}
