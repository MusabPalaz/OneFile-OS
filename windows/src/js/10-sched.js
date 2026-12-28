// ---------- Task Scheduler engine ----------
const DAY = 86400000;
const RES = { 0: 'The operation completed successfully. (0x0)', 0x41303: 'The task has not yet run. (0x41303)', 0x41301: 'The task is currently running. (0x41301)', 0x80070002: 'The system cannot find the file specified. (0x80070002)', 0x8004131F: 'An instance of this task is already running. (0x8004131F)', 0x41306: 'The task is terminated. (0x41306)', 1: 'Incorrect function. (0x1)' };
const resText = r => RES[r >>> 0] || `(0x${(r >>> 0).toString(16).toUpperCase()})`;
const WD = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const taskFull = t => (t.path === '\\' ? '\\' : t.path + '\\') + t.name;
function defaultTasks(t0) {
  const sidM = MACHINE_SID + '-1001';
  const at = (h, mi) => { const p = localParts(t0); return localToTs(p.y, p.mo, p.d, h, mi); };
  const T = (path, name, o) => Object.assign({ id: guid(), path, name, author: 'Microsoft Corporation', desc: '', enabled: true, user: 'SYSTEM', highest: false, onlyLoggedOn: false, triggers: [], actions: [], created: t0, lastRun: 0, lastResult: 0x41303, sys: true }, o);
  return [
    T('\\', 'MicrosoftEdgeUpdateTaskMachineCore{2A0F1F0E-8A3D-4D1B-9C1E-3F2B6A8D9E10}', { author: '', desc: 'Keeps your Microsoft software up to date. If this task is disabled or stopped, your Microsoft software will not be kept up to date, meaning security vulnerabilities that may arise cannot be fixed and features may not work. This task uninstalls itself when there is no Microsoft software using it.', highest: true, triggers: [{ type: 'logon' }, { type: 'daily', at: at(10, 21), every: 1 }], actions: [{ exe: '"C:\\Program Files (x86)\\Microsoft\\EdgeUpdate\\MicrosoftEdgeUpdate.exe"', args: '/c' }] }),
    T('\\', 'MicrosoftEdgeUpdateTaskMachineUA{6D3C1B2A-4E5F-4A7B-8C9D-0E1F2A3B4C5D}', { author: '', desc: 'Keeps your Microsoft software up to date.', triggers: [{ type: 'daily', at: at(10, 51), every: 1 }], actions: [{ exe: '"C:\\Program Files (x86)\\Microsoft\\EdgeUpdate\\MicrosoftEdgeUpdate.exe"', args: '/ua /installsource scheduler' }] }),
    T('\\', 'OneDrive Reporting Task-' + sidM, { author: 'Microsoft Corporation', desc: 'Task to perform OneDrive reporting.', user: MASTER, onlyLoggedOn: true, triggers: [{ type: 'daily', at: at(14, 7), every: 1 }], actions: [{ exe: '%localappdata%\\Microsoft\\OneDrive\\OneDriveStandaloneUpdater.exe', args: '/reporting' }] }),
    T('\\', 'OneDrive Standalone Update Task-' + sidM, { author: 'Microsoft Corporation', desc: 'Keeps your OneDrive up to date.', user: MASTER, onlyLoggedOn: true, triggers: [{ type: 'daily', at: at(13, 2), every: 1 }], actions: [{ exe: '%localappdata%\\Microsoft\\OneDrive\\OneDriveStandaloneUpdater.exe', args: '' }] }),
    T('\\Microsoft\\Windows\\Defrag', 'ScheduledDefrag', { desc: 'This task optimizes local storage drives.', triggers: [{ type: 'weekly', at: at(1, 0), every: 1, days: [3] }], actions: [{ exe: '%windir%\\system32\\defrag.exe', args: '-c -h -o -$' }] }),
    T('\\Microsoft\\Windows\\Windows Defender', 'Windows Defender Scheduled Scan', { desc: 'Periodic scan task.', triggers: [{ type: 'daily', at: at(3, 15), every: 1 }], actions: [{ exe: '"C:\\Program Files\\Windows Defender\\MpCmdRun.exe"', args: 'Scan -ScheduleJob -ScanTrigger 55 -IdleScheduledJob' }] }),
    T('\\Microsoft\\Windows\\WindowsUpdate', 'Scheduled Start', { desc: 'This task is used to start the Windows Update service when needed to perform scheduled operations such as scans.', triggers: [{ type: 'daily', at: at(8, 33), every: 1 }], actions: [{ exe: 'C:\\Windows\\system32\\sc.exe', args: 'start wuauserv' }] }),
    T('\\Microsoft\\Windows\\UpdateOrchestrator', 'Schedule Scan Task', { desc: 'This task scans for updates.', triggers: [{ type: 'daily', at: at(11, 44), every: 1 }], actions: [{ exe: '%systemroot%\\system32\\usoclient.exe', args: 'StartScan' }] }),
    T('\\Microsoft\\Windows\\DiskCleanup', 'SilentCleanup', { desc: 'Maintenance task used by the system to launch a silent auto disk cleanup when running low on free disk space.', user: 'Users', triggers: [], actions: [{ exe: '%windir%\\system32\\cleanmgr.exe', args: '/autoclean /d %systemdrive%' }] }),
    T('\\Microsoft\\Windows\\Time Synchronization', 'SynchronizeTime', { desc: 'Maintains date and time synchronization on all clients and servers in the network.', user: 'LOCAL SERVICE', triggers: [{ type: 'weekly', at: at(1, 0), every: 1, days: [0] }], actions: [{ exe: '%windir%\\system32\\sc.exe', args: 'start w32time task_started' }] }),
    T('\\Microsoft\\Windows\\Registry', 'RegIdleBackup', { desc: 'Registry Idle Backup Task', triggers: [{ type: 'daily', at: at(0, 30), every: 10 }], actions: [{ exe: '%windir%\\system32\\reg.exe', args: 'save HKLM\\SYSTEM' }] }),
  ];
}
function trigText(tr) {
  const time = fmtDT(tr.at, 'times');
  const date = fmtDT(tr.at, 'date');
  if (tr.type === 'once') return `At ${time} on ${date}`;
  if (tr.type === 'daily') return `At ${time} every ${tr.every > 1 ? tr.every + ' days' : 'day'}`;
  if (tr.type === 'weekly') return `At ${time} every ${(tr.days || []).map(d => WD[d]).join(', ')} of every ${tr.every > 1 ? tr.every + ' weeks' : 'week'}, starting ${date}`;
  if (tr.type === 'logon') return tr.user ? `At log on of ${ST.hostname}\\${tr.user}` : 'At log on of any user';
  if (tr.type === 'boot') return 'At system startup';
  return 'Custom Trigger';
}
const trigKind = t => ({ once: 'One time', daily: 'Daily', weekly: 'Weekly', logon: 'At log on', boot: 'At startup' })[t.type] || 'Custom';
function nextFire(tr, from) {
  if (tr.disabled) return 0;
  if (tr.type === 'once') return tr.at > from ? tr.at : 0;
  if (tr.type === 'daily') {
    if (tr.at > from) return tr.at;
    const step = (tr.every || 1) * DAY; const k = Math.ceil((from - tr.at + 1) / step);
    return tr.at + k * step;
  }
  if (tr.type === 'weekly') {
    const p0 = localParts(tr.at);
    for (let i = 0; i < 15; i++) {
      const base = Math.max(from, tr.at);
      const p = localParts(base + i * DAY);
      const ts = localToTs(p.y, p.mo, p.d, p0.h, p0.mi, p0.s);
      const wd = WD.indexOf(p.wd);
      if (ts > from && ts >= tr.at && (tr.days || [WD.indexOf(p0.wd)]).includes(wd)) return ts;
    }
  }
  return 0;
}
function taskNext(t, from) {
  if (!t.enabled) return 0;
  const n = t.triggers.map(tr => nextFire(tr, from || Date.now())).filter(Boolean);
  return n.length ? Math.min(...n) : 0;
}
function taskStatus(t) { return !t.enabled ? 'Disabled' : t.running ? 'Running' : 'Ready'; }
function resolveExe(exe, user) {
  let p = expandEnv(String(exe).replace(/^"(.*)"$/, '$1'), user);
  if (!p.includes('\\')) {
    const env = envVars(user);
    const dirs = [('C:\\Users\\' + user)].concat(String(env.Path || '').split(';').filter(Boolean));
    const names = /\.[a-z0-9]{2,4}$/i.test(p) ? [p] : [p, p + '.com', p + '.exe', p + '.msc', p + '.cpl', p + '.bat', p + '.cmd'];
    for (const d of dirs) for (const n of names) { const full = normPath(n, d.replace(/\\$/, '') || 'C:\\'); if (getNode(full)) return full; }
    return null;
  }
  const full = normPath(p, 'C:\\Users\\' + user);
  return getNode(full) ? full : null;
}
function runTask(t, why, by) {
  const full = taskFull(t);
  const inst = '{' + guid().toLowerCase() + '}';
  const user = t.user === 'SYSTEM' || t.user === 'LOCAL SERVICE' || t.user === 'Users' ? (t.user === 'Users' ? (RT.session ? RT.session.user : 'SYSTEM') : 'NT AUTHORITY\\' + t.user) : `${ST.hostname}\\${t.user}`;
  const TS = 'Microsoft-Windows-TaskScheduler', LOG = 'Microsoft-Windows-TaskScheduler/Operational';
  const runAs = t.user === 'Users' ? (RT.session && RT.session.user) : t.user;
  if (t.onlyLoggedOn && !(RT.session && lc(RT.session.user) === lc(runAs))) return;
  if (t.running && why !== 'user') return;
  const trigId = { time: 107, user: 110, logon: 119, boot: 118 }[why];
  sysEvent(LOG, TS, trigId, 4, { task: full, inst, user: by ? `${ST.hostname}\\${by}` : user }, { u: 'S-1-5-18' });
  sysEvent(LOG, TS, 100, 4, { task: full, inst, user }, { u: 'S-1-5-18' });
  t.lastRun = Date.now();
  let failed = false;
  for (const a of t.actions) {
    const exe = expandEnv(String(a.exe).replace(/^"(.*)"$/, '$1'), runAs && userByName(runAs) ? runAs : MASTER);
    const path = resolveExe(a.exe, runAs && userByName(runAs) ? runAs : MASTER);
    sysEvent(LOG, TS, 200, 4, { task: full, inst, action: path || exe }, { u: 'S-1-5-18' });
    if (!path) {
      sysEvent(LOG, TS, 203, 2, { task: full, inst, action: exe, err: '2147942402' }, { u: 'S-1-5-18' });
      sysEvent(LOG, TS, 103, 2, { task: full, inst, user, err: '2147942402' }, { u: 'S-1-5-18' });
      t.lastResult = 0x80070002; failed = true; break;
    }
    let proc = null;
    if (t.sys || !userByName(runAs)) {
      const name = baseName(path);
      proc = spawnProc({ name, path, user: t.user === 'SYSTEM' ? 'SYSTEM' : t.user, sess: 0, kind: 'win', mem: 4200, cmd: `"${path}" ${expandEnv(a.args || '', MASTER)}` });
      setTimeout(() => killProc(proc.pid), randInt(2500, 5000));
    } else {
      proc = launchExe(path, expandEnv(a.args || '', runAs), { user: runAs, elevated: t.highest, viaTask: true, quietFail: true });
    }
    if (proc) {
      sysEvent(LOG, TS, 129, 4, { task: full, action: path, pid: proc.pid }, { u: 'S-1-5-18' });
      t.running = true; t.runPid = proc.pid; t.lastResult = 0x41301; t.inst = inst;
    } else { t.lastResult = 0; finishTask(t, inst, path, user); }
  }
  if (failed) t.running = false;
  saveState(); bus.emit('tasks');
}
function finishTask(t, inst, action, user) {
  const TS = 'Microsoft-Windows-TaskScheduler', LOG = 'Microsoft-Windows-TaskScheduler/Operational';
  const full = taskFull(t);
  sysEvent(LOG, TS, 201, 4, { task: full, inst: inst || t.inst, action: action || '', code: 0 }, { u: 'S-1-5-18' });
  sysEvent(LOG, TS, 102, 4, { task: full, inst: inst || t.inst, user: user || t.user }, { u: 'S-1-5-18' });
  t.running = false; t.runPid = 0; t.lastResult = 0;
  saveState(); bus.emit('tasks');
}
bus.on('procs', () => {
  if (!ST) return;
  for (const t of ST.tasks) if (t.running && t.runPid && !procByPid(t.runPid)) finishTask(t, t.inst, (t.actions[0] || {}).exe, t.user);
});
function endTask(t) {
  if (!t.running) return;
  const p = procByPid(t.runPid); if (p) killProc(p.pid);
  t.running = false; t.lastResult = 0x41306; saveState(); bus.emit('tasks');
}
function schedTick() {
  if (!RT.on) return;
  const now = Date.now();
  for (const t of ST.tasks) {
    if (!t.enabled) continue;
    for (const tr of t.triggers) {
      if (!['once', 'daily', 'weekly'].includes(tr.type) || tr.disabled) continue;
      if (!tr.nx) tr.nx = nextFire(tr, RT.bootTime || now);
      if (tr.nx && tr.nx <= now) { tr.nx = nextFire(tr, now + 1000); runTask(t, 'time'); }
    }
  }
}
function schedEvent(kind, user) {
  for (const t of ST.tasks) if (t.enabled && t.triggers.some(tr => !tr.disabled && tr.type === kind && (!tr.user || lc(tr.user) === lc(user || '')))) runTask(t, kind === 'logon' ? 'logon' : 'boot');
}
function taskXml(t) {
  const tr = t.triggers.map(x => {
    if (x.type === 'logon') return `    <LogonTrigger>\n      <Enabled>true</Enabled>${x.user ? `\n      <UserId>${ST.hostname}\\${x.user}</UserId>` : ''}\n    </LogonTrigger>`;
    if (x.type === 'boot') return '    <BootTrigger>\n      <Enabled>true</Enabled>\n    </BootTrigger>';
    const sb = new Date(x.at).toISOString().slice(0, 19);
    if (x.type === 'once') return `    <TimeTrigger>\n      <StartBoundary>${sb}</StartBoundary>\n      <Enabled>true</Enabled>\n    </TimeTrigger>`;
    if (x.type === 'daily') return `    <CalendarTrigger>\n      <StartBoundary>${sb}</StartBoundary>\n      <Enabled>true</Enabled>\n      <ScheduleByDay>\n        <DaysInterval>${x.every || 1}</DaysInterval>\n      </ScheduleByDay>\n    </CalendarTrigger>`;
    return `    <CalendarTrigger>\n      <StartBoundary>${sb}</StartBoundary>\n      <Enabled>true</Enabled>\n      <ScheduleByWeek>\n        <DaysOfWeek>${(x.days || []).map(d => `<${WD[d]} />`).join('')}</DaysOfWeek>\n        <WeeksInterval>${x.every || 1}</WeeksInterval>\n      </ScheduleByWeek>\n    </CalendarTrigger>`;
  }).join('\n');
  const ac = t.actions.map(a => `    <Exec>\n      <Command>${esc(a.exe)}</Command>${a.args ? `\n      <Arguments>${esc(a.args)}</Arguments>` : ''}\n    </Exec>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-16"?>\n<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">\n  <RegistrationInfo>\n    <Date>${new Date(t.created).toISOString().slice(0, 19)}</Date>\n    <Author>${esc(t.author)}</Author>${t.desc ? `\n    <Description>${esc(t.desc)}</Description>` : ''}\n    <URI>${esc(taskFull(t))}</URI>\n  </RegistrationInfo>\n  <Triggers>\n${tr}\n  </Triggers>\n  <Principals>\n    <Principal id="Author">\n      <UserId>${t.user === 'SYSTEM' ? 'S-1-5-18' : userSid(t.user)}</UserId>\n      <LogonType>InteractiveToken</LogonType>\n      <RunLevel>${t.highest ? 'HighestAvailable' : 'LeastPrivilege'}</RunLevel>\n    </Principal>\n  </Principals>\n  <Settings>\n    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>\n    <DisallowStartIfOnBatteries>true</DisallowStartIfOnBatteries>\n    <StopIfGoingOnBatteries>true</StopIfGoingOnBatteries>\n    <Enabled>${t.enabled}</Enabled>\n    <ExecutionTimeLimit>PT72H</ExecutionTimeLimit>\n  </Settings>\n  <Actions Context="Author">\n${ac}\n  </Actions>\n</Task>`;
}
function syncTaskFiles() {
  const root = getNode('C:\\Windows\\System32\\Tasks');
  if (!root) return;
  root.c = {};
  for (const t of ST.tasks) {
    let dir = root;
    for (const part of t.path.split('\\').filter(Boolean)) { dir.c[lc(part)] = dir.c[lc(part)] || D(part, [], { ct: ST.installedAt, mt: ST.installedAt }); dir = dir.c[lc(part)]; }
    dir.c[lc(t.name)] = { n: t.name, text: taskXml(t), ct: t.created, mt: t.created };
  }
  // Task Scheduler's registry cache
  const tree = regFind(ST.reg.HKLM, 'SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Schedule\\TaskCache\\Tree');
  if (tree) {
    tree.k = {};
    for (const t of ST.tasks) {
      let k = tree;
      for (const part of t.path.split('\\').filter(Boolean)) { k.k[lc(part)] = k.k[lc(part)] || RK(part); k = k.k[lc(part)]; }
      k.k[lc(t.name)] = RK(t.name, [['Id', SZ, '{' + t.id + '}'], ['Index', DW, 3], ['SD', BI, bin('01 00 04 80 78 00 00 00 88 00 00 00')]]);
    }
  }
}
function taskChanged() { syncTaskFiles(); saveState(); bus.emit('tasks'); }
function tsLog(id, task, user) { sysEvent('Microsoft-Windows-TaskScheduler/Operational', 'Microsoft-Windows-TaskScheduler', id, 4, { user: `${ST.hostname}\\${user}`, task }, { u: userSid(user) }); }
function createTask(o, tok) {
  if (o.path !== '\\' && !tok.elevated) throw new Error('Access is denied.');
  if (!o.name || /[\\/:*?"<>|]/.test(o.name)) throw new Error('The task name contains characters that are not allowed.');
  if (ST.tasks.some(t => t.path === (o.path || '\\') && lc(t.name) === lc(o.name))) throw new Error(`The task "${o.name}" already exists.`);
  if ((o.highest || (o.user && lc(o.user) !== lc(tok.user))) && !tok.elevated) throw new Error('Access is denied.');
  const t = Object.assign({ id: guid(), path: '\\', author: `${ST.hostname}\\${tok.user}`, desc: '', enabled: true, user: tok.user, highest: false, onlyLoggedOn: true, triggers: [], actions: [], created: Date.now(), lastRun: 0, lastResult: 0x41303 }, o);
  ST.tasks.push(t);
  tsLog(106, taskFull(t), tok.user);
  secEvent(4698, Object.assign(subjUser(tok.user), { TaskName: taskFull(t), TaskContent: taskXml(t) }));
  taskChanged();
  return t;
}
function taskWritable(t, tok) { return tok.elevated || (!t.sys && lc(t.user) === lc(tok.user)); }
function deleteTask(t, tok) {
  if (!taskWritable(t, tok)) throw new Error('Access is denied.');
  ST.tasks = ST.tasks.filter(x => x !== t);
  tsLog(141, taskFull(t), tok.user);
  secEvent(4699, Object.assign(subjUser(tok.user), { TaskName: taskFull(t) }));
  taskChanged();
}
function setTaskEnabled(t, on, tok) {
  if (!taskWritable(t, tok)) throw new Error('Access is denied.');
  if (t.enabled === on) return;
  t.enabled = on;
  if (!on) tsLog(142, taskFull(t), tok.user);
  secEvent(on ? 4700 : 4701, Object.assign(subjUser(tok.user), { TaskName: taskFull(t) }));
  taskChanged();
}
function updateTask(t, ch, tok) {
  if (!taskWritable(t, tok)) throw new Error('Access is denied.');
  Object.assign(t, ch);
  for (const tr of t.triggers) delete tr.nx;
  tsLog(140, taskFull(t), tok.user);
  secEvent(4702, Object.assign(subjUser(tok.user), { TaskName: taskFull(t) }));
  taskChanged();
}
