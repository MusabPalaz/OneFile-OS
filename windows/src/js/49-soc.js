// ---------- SOC traces: command processes (4688), services (7045), Defender, Script Block Logging (4104),
//            Recent files (LNK), firewall log (pfirewall.log), shadow copies (vssadmin) ----------

// ===== new event logs =====
LOGS.push(
  { name: 'Microsoft-Windows-Windows Defender/Operational', file: 'Microsoft-Windows-Windows Defender%4Operational.evtx', max: 500, app: ['Microsoft', 'Windows', 'Windows Defender', 'Operational'] },
  { name: 'Microsoft-Windows-PowerShell/Operational', file: 'Microsoft-Windows-PowerShell%4Operational.evtx', max: 800, app: ['Microsoft', 'Windows', 'PowerShell', 'Operational'] },
  { name: 'Microsoft-Windows-Sysmon/Operational', file: 'Microsoft-Windows-Sysmon%4Operational.evtx', max: 1200, app: ['Microsoft', 'Windows', 'Sysmon', 'Operational'] }
);
Object.assign(SRC_LABEL, { 'Microsoft-Windows-Windows Defender': 'Windows Defender', 'Microsoft-Windows-PowerShell': 'PowerShell (Microsoft-Windows-PowerShell)', 'Microsoft-Windows-Sysmon': 'Microsoft-Windows-Sysmon', 'Service Control Manager': 'Service Control Manager', 'Microsoft-Windows-SystemRestore': 'SystemRestore' });
LVL[5] = 'Verbose';

// ===== 1) command-line programs run as real (short) processes =====
// whoami.exe, vssadmin.exe ... -> 4688 with the command line (if Process Creation is audited), Prefetch, 4689
async function runAsProcess(T, file, cmdline, fn) {
  const n = getNode(file) || {};
  const p = spawnProc({ name: baseName(file), path: file, user: T.user, elevated: T.elevated, kind: 'bg', mem: randInt(3000, 9000), cmd: cmdline, ppid: T.win && T.win.proc, desc: n.desc });
  try { return await fn(); } finally { setTimeout(() => { if (procByPid(p.pid)) killProc(p.pid); }, 300); }
}

// 4688 "Process Command Line" is only filled when this policy is on (Windows default: off)
const CMDLINE_KEY = 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System\\Audit';
function cmdLineAudit() { const v = regValues(regKey(CMDLINE_KEY)).find(x => lc(x.n) === 'processcreationincludecmdline_enabled'); return !!v && +v.d === 1; }

// ===== 2) services installed by the user: sc create / New-Service -> 7045 (+ 4697) =====
function addCustomSvcDef(c) {
  if (svcDef(c.name)) return;
  SVCS.push({ name: c.name, disp: c.disp || c.name, desc: c.desc || '', st: c.start, run: false, host: '@custom', acct: 'Local System', custom: true, bin: c.bin });
  if (!ST.svc[c.name]) ST.svc[c.name] = c.start;
  if (RT.svc && !RT.svc[c.name]) RT.svc[c.name] = 'Stopped';
}
function customSvcInit() { for (const c of ST.customSvcs || []) addCustomSvcDef(c); }
function installService(o, tok) {
  if (!tok.elevated) throw new SvcError(5, 'Access is denied.');
  if (svcDef(o.name)) throw new SvcError(1073, 'The specified service already exists.');
  if (!o.bin) throw new SvcError(87, 'The parameter is incorrect.');
  const c = { name: o.name, disp: o.disp || o.name, desc: o.desc || '', bin: o.bin, start: o.start || 'M', t: Date.now(), by: tok.user };
  (ST.customSvcs = ST.customSvcs || []).push(c);
  addCustomSvcDef(c);
  const key = 'HKLM\\SYSTEM\\ControlSet001\\Services\\' + c.name;
  regPut(key, 'DisplayName', SZ, c.disp); regPut(key, 'ImagePath', EX, c.bin); regPut(key, 'ObjectName', SZ, 'LocalSystem');
  regPut(key, 'Start', DW, SVC_REG[c.start]); regPut(key, 'Type', DW, 0x10); regPut(key, 'ErrorControl', DW, 1);
  if (c.desc) regPut(key, 'Description', SZ, c.desc);
  const startWord = { A: 'auto start', M: 'demand start', X: 'disabled' }[c.start] || 'demand start';
  sysEvent('System', 'Service Control Manager', 7045, 4, { name: c.disp, file: c.bin, type: 'user mode service', start: startWord, acct: 'LocalSystem' }, { pid: RT.servicesPid, u: userSid(tok.user) });
  secEvent(4697, Object.assign(subjUser(tok.user), { ServiceName: c.name, ServiceFileName: c.bin, ServiceType: '0x10', ServiceStartType: String(SVC_REG[c.start]), ServiceAccount: 'LocalSystem' }));
  saveState(); bus.emit('svc');
  return c;
}
function deleteService(name, tok) {
  if (!tok.elevated) throw new SvcError(5, 'Access is denied.');
  const s = svcDef(name);
  if (!s) throw new SvcError(1060, 'The specified service does not exist as an installed service.');
  if (!s.custom) throw new SvcError(5, 'Access is denied.\n\n(Windows Lab: built-in Windows services can\'t be deleted in the lab.)');
  ST.customSvcs = (ST.customSvcs || []).filter(c => lc(c.name) !== lc(s.name));
  SVCS.splice(SVCS.indexOf(s), 1);
  delete ST.svc[s.name]; if (RT.svc) delete RT.svc[s.name];
  regRemove('HKLM\\SYSTEM\\ControlSet001\\Services\\' + s.name);
  saveState(); bus.emit('svc');
}
// a normal program is not a real service: Windows starts it (as SYSTEM, in session 0), waits, then reports 7009 + 7000
{
  const svcStartBase = svcStart;
  svcStart = function (name, tok) {
    const s = svcDef(name);
    if (!s || !s.custom) return svcStartBase(name, tok);
    if (!tok.elevated) throw new SvcError(5, 'Access is denied.');
    if (ST.svc[s.name] === 'X') throw new SvcError(1058, 'The service cannot be started, either because it is disabled or because it has no enabled devices associated with it.');
    customSvcRun(s);
    if (!getNode(s.bin.replace(/^"|"(\s.*)?$/g, '').replace(/\s+-.*$/, ''))) throw new SvcError(2, 'The system cannot find the file specified.');
    throw new SvcError(1053, 'The service did not respond to the start or control request in a timely fashion.');
  };
}
function customSvcRun(s) {
  const exe = s.bin.replace(/^"([^"]+)".*$/, '$1').replace(/\s+[-/].*$/, '');
  if (!getNode(exe)) { sysEvent('System', 'Service Control Manager', 7000, 2, { name: s.disp, err: 'The system cannot find the file specified.' }, { pid: RT.servicesPid }); return; }
  const p = spawnProc({ name: baseName(exe), path: exe, user: 'SYSTEM', sess: 0, kind: 'bg', mem: randInt(4000, 20000), cmd: s.bin, ppid: RT.servicesPid, desc: (getNode(exe) || {}).desc });
  setTimeout(() => {
    sysEvent('System', 'Service Control Manager', 7009, 2, { name: s.disp }, { pid: RT.servicesPid });
    sysEvent('System', 'Service Control Manager', 7000, 2, { name: s.disp, err: 'The service did not respond to the start or control request in a timely fashion.' }, { pid: RT.servicesPid });
  }, 1500);
  return p;
}
// auto-start services run at boot (that's why attackers install them)
function customSvcBoot() { for (const s of SVCS.filter(x => x.custom && ST.svc[x.name] === 'A')) setTimeout(() => { if (RT.on) customSvcRun(s); }, 2500); }
Object.assign(OTHER_MSG, {
  'Service Control Manager:7045': d => `A service was installed in the system.\n\nService Name:  ${d.name}\nService File Name:  ${d.file}\nService Type:  ${d.type}\nService Start Type:  ${d.start}\nService Account:  ${d.acct}`,
  'Service Control Manager:7000': d => `The ${d.name} service failed to start due to the following error: \n${d.err}`,
  'Service Control Manager:7009': d => `A timeout was reached (30000 milliseconds) while waiting for the ${d.name} service to connect.`,
});
SEC_MSG[4697] = d => `A service was installed in the system.\n\n${SUBJ(d)}\n\n${blk('Service Information', [['Service Name', d.ServiceName], ['Service File Name', d.ServiceFileName], ['Service Type', d.ServiceType], ['Service Start Type', d.ServiceStartType], ['Service Account', d.ServiceAccount]])}`;
AUDIT_OF[4697] = 'system'; SEC_TASK[4697] = ['Security System Extension', 12289];
{
  const scBefore = CMDS.sc;
  CMDS.sc = async (T, a, io, ...rest) => {
    const sub = lc(a[0] || '');
    if (sub !== 'create' && sub !== 'delete') return scBefore(T, a, io, ...rest);
    const name = a[1];
    if (!name) return io.print(sub === 'create' ? 'DESCRIPTION:\n        Creates a service entry in the registry and Service Database.\nUSAGE:\n        sc <server> create [service name] [binPath= ] <option1> <option2>...\n\nOPTIONS:\nNOTE: The option name includes the equal sign.\n      A space is required between the equal sign and the value.\n type= <own|share|interact|kernel|filesys|rec|userown|usershare>\n start= <boot|system|auto|demand|disabled|delayed-auto>\n binPath= <BinaryPathName to the .exe file>\n DisplayName= <display name>\n\nExample: sc create MyService binPath= "C:\\Tools\\app.exe" start= auto' : 'DESCRIPTION:\n        Deletes a service entry from the registry.\nUSAGE:\n        sc <server> delete [service name]');
    const opt = k => { const i = a.findIndex(x => lc(x) === k + '=' || lc(x).startsWith(k + '=')); if (i < 0) return undefined; return lc(a[i]) === k + '=' ? a[i + 1] : a[i].slice(k.length + 1); };
    try {
      if (sub === 'delete') { deleteService(name, T.tok()); return io.print('[SC] DeleteService SUCCESS'); }
      const start = { auto: 'A', 'delayed-auto': 'A', demand: 'M', disabled: 'X' }[lc(opt('start') || 'demand')] || 'M';
      installService({ name, bin: opt('binpath'), disp: opt('displayname'), start }, T.tok());
      io.print('[SC] CreateService SUCCESS');
    } catch (e) { io.print(`[SC] ${e.code === 5 && !T.tok().elevated ? 'OpenSCManager' : sub === 'delete' ? 'DeleteService' : 'CreateService'} FAILED ${e.code}:\n\n${e.message}\n`); }
  };
}
PSC['new-service'] = (T, a) => {
  const st = { automatic: 'A', manual: 'M', disabled: 'X' }[lc(String(psVal(a.get('startuptype') || 'Manual', T)))] || 'M';
  try {
    const c = installService({ name: String(psVal(a.get('name') || a.pos[0], T) || ''), bin: String(psVal(a.get('binarypathname') || a.pos[1], T) || ''), disp: a.get('displayname') ? String(psVal(a.get('displayname'), T)) : '', desc: a.get('description') ? String(psVal(a.get('description'), T)) : '', start: st }, T.tok());
    return [PSO('ServiceController', { Status: 'Stopped', Name: c.name, DisplayName: c.disp }, ['Status', 'Name', 'DisplayName'])];
  } catch (e) { throw psFail(e.code === 1073 ? `Service '${psVal(a.get('name'), T)}' cannot be created because a service with the same name already exists.` : e.message, e.code === 5 ? 'PermissionDenied' : 'InvalidOperation', 'CouldNotNewService,Microsoft.PowerShell.Commands.NewServiceCommand'); }
};

// ===== 3) Microsoft Defender Antivirus =====
const EICAR = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';
const AV_THREAT = { name: 'Virus:DOS/EICAR_Test_File', id: 2147519003, sev: 'Severe', cat: 'Virus' };
function av() { ST.cfg.av = ST.cfg.av || { rt: true, tamper: true, excl: [], det: [], quar: [], lastScan: 0, allowed: [] }; return ST.cfg.av; }
const avLog = (id, lvl, d) => sysEvent('Microsoft-Windows-Windows Defender/Operational', 'Microsoft-Windows-Windows Defender', id, lvl, d, { u: 'S-1-5-18' });
const avExcluded = p => av().excl.some(x => lc(p).startsWith(lc(x).replace(/\\$/, '') + '\\') || lc(p) === lc(x));
// like the EICAR definition: the file starts with the test string and is at most 128 characters
// (so a log or history file that only mentions it is not quarantined)
const isEicar = n => n && !n.d && n.text != null && /^\s*X5O!P%@AP\[4\\PZX54\(P\^\)7CC\)7\}\$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!\$H\+H\*/.test(n.text) && n.text.trim().length <= 128;
// found a threat: quarantine it (1116 detected, 1117 action taken)
function avDetect(path, how) {
  const w = walk(path);
  if (!w || !isEicar(w.node) || avExcluded(path) || av().allowed.includes(lc(path))) return false;
  const user = (RT.session && RT.session.user) || MASTER;
  const det = { id: '{' + guid() + '}', path: canonical(path), t: Date.now(), user, proc: how || 'C:\\Windows\\explorer.exe', action: 'Quarantine', state: 'Quarantined' };
  const d = { name: AV_THREAT.name, id: AV_THREAT.id, sev: AV_THREAT.sev, cat: AV_THREAT.cat, path: 'file:_' + det.path, user: ST.hostname + '\\' + user, proc: det.proc, detId: det.id };
  avLog(1116, 3, d);
  // move the file into quarantine
  const parent = w.chain[w.chain.length - 2];
  av().quar.push({ id: det.id, path: det.path, node: clone(w.node) });
  delete parent.c[lc(w.node.n)]; touch(parent);
  avLog(1117, 4, Object.assign({ action: 'Quarantine' }, d));
  av().det.push(det);
  fsChanged();
  toast({ app: 'Windows Security', icon: 'shield', title: 'Threats found', text: 'Microsoft Defender Antivirus found threats. Get details.', onclick: () => openWinSec('history') });
  return true;
}
function avOnWrite(path) { if (av().rt) setTimeout(() => avDetect(path), 400); }
function avScan(kind) {
  avLog(1000, 4, { scan: kind || 'Quick Scan', user: ST.hostname + '\\' + ((RT.session && RT.session.user) || MASTER) });
  let found = 0;
  (function walkAll(n, path) {
    if (n.d) { for (const k in n.c) walkAll(n.c[k], joinPath(path, n.c[k].n)); return; }
    if (isEicar(n) && avDetect(path, 'C:\\ProgramData\\Microsoft\\Windows Defender\\Platform\\4.18.24090.11-0\\MsMpEng.exe')) found++;
  })(ST.fs.c.users, 'C:\\Users');
  av().lastScan = Date.now();
  avLog(1001, 4, { scan: kind || 'Quick Scan', user: ST.hostname + '\\' + ((RT.session && RT.session.user) || MASTER) });
  saveState();
  return found;
}
function avSetRt(on, tok, fromPs) {
  if (!tok.elevated) throw smbErr('Access is denied.', 5);
  if (fromPs && av().tamper) return false;   // Tamper Protection silently keeps the setting
  if (av().rt === on) return true;
  av().rt = on;
  avLog(on ? 5000 : 5001, on ? 4 : 3, {});
  avLog(5007, 4, { old: `HKLM\\SOFTWARE\\Microsoft\\Windows Defender\\Real-Time Protection\\DisableRealtimeMonitoring = 0x${on ? 1 : 0}`, now: `HKLM\\SOFTWARE\\Microsoft\\Windows Defender\\Real-Time Protection\\DisableRealtimeMonitoring = 0x${on ? 0 : 1}` });
  saveState(); bus.emit('av');
  if (!on) toast({ app: 'Windows Security', icon: 'shield', title: 'Virus & threat protection', text: 'Real-time protection is off, leaving your device vulnerable.', onclick: () => openWinSec() });
  return true;
}
function avExclusion(path, add, tok) {
  if (!tok.elevated) throw smbErr('Access is denied.', 5);
  const p = canonical(normPath(path, 'C:\\'));
  const has = av().excl.some(x => lc(x) === lc(p));
  if (add && !has) av().excl.push(p);
  if (!add && has) av().excl = av().excl.filter(x => lc(x) !== lc(p));
  if (add !== has) avLog(5007, 4, { old: add ? '' : `HKLM\\SOFTWARE\\Microsoft\\Windows Defender\\Exclusions\\Paths\\${p} = 0x0`, now: add ? `HKLM\\SOFTWARE\\Microsoft\\Windows Defender\\Exclusions\\Paths\\${p} = 0x0` : '' });
  saveState(); bus.emit('av');
}
Object.assign(OTHER_MSG, {
  'Microsoft-Windows-Windows Defender:1116': d => `Microsoft Defender Antivirus has detected malware or other potentially unwanted software.\n For more information please see the following:\nhttps://go.microsoft.com/fwlink/?linkid=37020&name=${d.name}&threatid=${d.id}&enterprise=0\n \tName: ${d.name}\n \tID: ${d.id}\n \tSeverity: ${d.sev}\n \tCategory: ${d.cat}\n \tPath: ${d.path}\n \tDetection Origin: Local machine\n \tDetection Type: Concrete\n \tDetection Source: Real-Time Protection\n \tUser: ${d.user}\n \tProcess Name: ${d.proc}\n \tSecurity intelligence Version: AV: 1.421.311.0, AS: 1.421.311.0, NIS: 1.421.311.0\n \tEngine Version: AM: 1.1.24090.11, NIS: 1.1.24090.11`,
  'Microsoft-Windows-Windows Defender:1117': d => `Microsoft Defender Antivirus has taken action to protect this machine from malware or other potentially unwanted software.\n For more information please see the following:\nhttps://go.microsoft.com/fwlink/?linkid=37020&name=${d.name}&threatid=${d.id}&enterprise=0\n \tName: ${d.name}\n \tID: ${d.id}\n \tSeverity: ${d.sev}\n \tCategory: ${d.cat}\n \tPath: ${d.path}\n \tDetection Origin: Local machine\n \tDetection Type: Concrete\n \tDetection Source: Real-Time Protection\n \tUser: NT AUTHORITY\\SYSTEM\n \tProcess Name: ${d.proc}\n \tAction: ${d.action}\n \tAction Status:  No additional actions required`,
  'Microsoft-Windows-Windows Defender:5000': () => 'Microsoft Defender Antivirus Real-time Protection scanning for malware and other potentially unwanted software was enabled.',
  'Microsoft-Windows-Windows Defender:5001': () => 'Microsoft Defender Antivirus Real-time Protection scanning for malware and other potentially unwanted software was disabled.',
  'Microsoft-Windows-Windows Defender:5007': d => `Microsoft Defender Antivirus Configuration has changed. If this is an unexpected event you should review the settings as this may be the result of malware.\n \tOld value: ${d.old || ''}\n \tNew value: ${d.now || ''}`,
  'Microsoft-Windows-Windows Defender:1000': d => `Microsoft Defender Antivirus scan has started.\n \tScan ID: {${guid()}}\n \tScan Type: Antimalware\n \tScan Parameters: ${d.scan}\n \tUser: ${d.user}`,
  'Microsoft-Windows-Windows Defender:1001': d => `Microsoft Defender Antivirus scan has finished.\n \tScan ID: {${guid()}}\n \tScan Type: Antimalware\n \tScan Parameters: ${d.scan}\n \tUser: ${d.user}\n \tScan Time: 0:00:41`,
});
// PowerShell
const boolArg = v => /^\$?true$|^1$/i.test(String(v));
PSC['get-mpcomputerstatus'] = () => { const s = av(); return [PSO('MSFT_MpComputerStatus', { AMRunningMode: 'Normal', AMServiceEnabled: true, AntispywareEnabled: true, AntivirusEnabled: true, BehaviorMonitorEnabled: s.rt, IoavProtectionEnabled: s.rt, IsTamperProtected: s.tamper, OnAccessProtectionEnabled: s.rt, RealTimeProtectionEnabled: s.rt, AntivirusSignatureLastUpdated: fmtDT(Date.now() - 5 * 3600000, 'xp'), QuickScanEndTime: s.lastScan ? fmtDT(s.lastScan, 'xp') : '', ComputerState: 0 }, null, ['AMRunningMode', 'AMServiceEnabled', 'AntispywareEnabled', 'AntivirusEnabled', 'BehaviorMonitorEnabled', 'IoavProtectionEnabled', 'IsTamperProtected', 'OnAccessProtectionEnabled', 'RealTimeProtectionEnabled', 'AntivirusSignatureLastUpdated', 'QuickScanEndTime', 'ComputerState'])]; };
PSC['get-mpthreatdetection'] = () => av().det.map(d => PSO('MSFT_MpThreatDetection', { ActionSuccess: true, AMProductVersion: '4.18.24090.11', DetectionID: d.id, DomainUser: ST.hostname + '\\' + d.user, InitialDetectionTime: fmtDT(d.t, 'xp'), ProcessName: d.proc, Resources: '{file:_' + d.path + '}', ThreatID: AV_THREAT.id, ThreatStatusID: d.state === 'Quarantined' ? 3 : 6 }, null, ['ActionSuccess', 'AMProductVersion', 'DetectionID', 'DomainUser', 'InitialDetectionTime', 'ProcessName', 'Resources', 'ThreatID', 'ThreatStatusID']));
PSC['get-mpthreat'] = () => av().det.length ? [PSO('MSFT_MpThreat', { CategoryID: 42, DidThreatExecute: false, IsActive: false, Resources: '{file:_' + av().det[av().det.length - 1].path + '}', SeverityID: 5, ThreatID: AV_THREAT.id, ThreatName: AV_THREAT.name }, null, ['CategoryID', 'DidThreatExecute', 'IsActive', 'Resources', 'SeverityID', 'ThreatID', 'ThreatName'])] : [];
PSC['get-mppreference'] = () => [PSO('MSFT_MpPreference', { DisableRealtimeMonitoring: !av().rt, ExclusionPath: av().excl.length ? '{' + av().excl.join(', ') + '}' : '', ExclusionExtension: '', ExclusionProcess: '', MAPSReporting: 2, SubmitSamplesConsent: 1 }, null, ['DisableRealtimeMonitoring', 'ExclusionPath', 'ExclusionExtension', 'ExclusionProcess', 'MAPSReporting', 'SubmitSamplesConsent'])];
PSC['set-mppreference'] = (T, a) => {
  if (!T.tok().elevated) throw psFail('You don\'t have enough permissions to perform the requested operation.', 'PermissionDenied', 'HRESULT 0xc0000142,Set-MpPreference');
  if (a.get('disablerealtimemonitoring') !== undefined) avSetRt(!boolArg(psVal(a.get('disablerealtimemonitoring'), T)), T.tok(), true);
  if (a.get('exclusionpath')) { av().excl = []; for (const p of String(psVal(a.get('exclusionpath'), T)).split(',')) avExclusion(p.trim().replace(/^["']|["']$/g, ''), true, T.tok()); }
};
PSC['add-mppreference'] = (T, a) => {
  if (!T.tok().elevated) throw psFail('You don\'t have enough permissions to perform the requested operation.', 'PermissionDenied', 'HRESULT 0xc0000142,Add-MpPreference');
  if (a.get('exclusionpath')) for (const p of String(psVal(a.get('exclusionpath'), T)).split(',')) avExclusion(p.trim().replace(/^["']|["']$/g, ''), true, T.tok());
};
PSC['remove-mppreference'] = (T, a) => {
  if (!T.tok().elevated) throw psFail('You don\'t have enough permissions to perform the requested operation.', 'PermissionDenied', 'HRESULT 0xc0000142,Remove-MpPreference');
  if (a.get('exclusionpath')) for (const p of String(psVal(a.get('exclusionpath'), T)).split(',')) avExclusion(p.trim().replace(/^["']|["']$/g, ''), false, T.tok());
};
PSC['start-mpscan'] = () => { avScan('Quick Scan'); };
CMDS.mpcmdrun = async (T, a, io) => {
  if (!a.some(x => /^-scan$/i.test(x))) return io.print('Usage:\nMpCmdRun.exe [command] [-options]\n\n    -Scan [-ScanType [0|1|2|3]]\n        Scans for malicious software (1 = quick scan, 2 = full scan)\n\nExample: MpCmdRun.exe -Scan -ScanType 1');
  io.print('Scan starting...'); if (!(await io.sleep(1200))) { io.print('^C'); return; }
  const n = avScan('Quick Scan');
  io.print('Scan finished.');
  io.print(n ? `Scanning found ${n} threats.\nCleaning started...\nCleaning finished.` : 'Scanning found no threats.');
};
// Windows Security app
function openWinSec(page) {
  if (!RT.session) return;
  const win = openWin({ title: 'Windows Security', icon: 'shield', app: 'winsec', w: 760, h: 560 });
  const side = h('div', { class: 'wsside' }), main = h('div', { class: 'wsmain' });
  win.body.appendChild(h('div', { class: 'winsec' }, side, makeSplitter(side, { min: 130, max: 380, def: 220 }), main));
  const pages = [['home', 'Home', 'shield'], ['virus', 'Virus & threat protection', 'shield'], ['history', 'Protection history', 'eventvwr'], ['fw', 'Firewall & network protection', 'firewall']];
  const go = p => { page = p; draw(); };
  const draw = () => {
    clear(side).append(...pages.map(([k, l, ic]) => h('div', { class: 'wsnav' + (k === page ? ' on' : ''), onclick: () => k === 'fw' ? openFirewall() : go(k) }, icon(ic), h('span', null, l))));
    clear(main);
    const s = av();
    if (page === 'home') {
      main.append(h('h2', null, 'Security at a glance'), h('div', { class: 'wscards' },
        h('div', { class: 'wscard' + (s.rt ? '' : ' bad'), onclick: () => go('virus') }, icon('shield'), h('b', null, 'Virus & threat protection'), h('span', null, s.rt ? 'No action needed.' : 'Real-time protection is off.')),
        h('div', { class: 'wscard' + (ST.cfg.fw.private && ST.cfg.fw.public ? '' : ' bad'), onclick: () => openFirewall() }, icon('firewall'), h('b', null, 'Firewall & network protection'), h('span', null, ST.cfg.fw.private && ST.cfg.fw.public ? 'No action needed.' : 'A firewall profile is off.'))));
    } else if (page === 'virus') {
      const rt = toggleBtn(s.rt, async v => { const r = await withAdmin(t => { if (!t.elevated) throw new Error('Access is denied.'); return avSetRt(v, t); }, win, 'Windows Security').catch(() => null); if (!r) draw(); else draw(); });
      const tp = toggleBtn(s.tamper, async v => { const r = await withAdmin(t => { if (!t.elevated) throw new Error('Access is denied.'); s.tamper = v; avLog(5007, 4, { old: `HKLM\\SOFTWARE\\Microsoft\\Windows Defender\\Features\\TamperProtection = 0x${v ? 4 : 5}`, now: `HKLM\\SOFTWARE\\Microsoft\\Windows Defender\\Features\\TamperProtection = 0x${v ? 5 : 4}` }); saveState(); return true; }, win, 'Windows Security').catch(() => null); draw(); });
      const exList = h('div', { class: 'wsexcl' }, s.excl.length ? s.excl.map(x => h('div', { class: 'row' }, icon('folder'), h('span', null, x), h('button', { class: 'btn sm', onclick: () => withAdmin(t => { if (!t.elevated) throw new Error('Access is denied.'); avExclusion(x, false, t); draw(); }, win, 'Windows Security').catch(() => {}) }, 'Remove'))) : h('div', { class: 'small muted' }, 'No exclusions.'));
      main.append(h('h2', null, 'Virus & threat protection'),
        h('div', { class: 'wsbox' }, h('b', null, 'Current threats'), h('div', { class: 'small' }, `No current threats. Last scan: ${s.lastScan ? fmtDT(s.lastScan) : 'never'}`),
          h('button', { class: 'btn primary', style: { marginTop: '8px' }, onclick: async e => { e.target.disabled = true; e.target.textContent = 'Scanning...'; await sleep(1500); const n = avScan('Quick Scan'); draw(); infoBox(n ? `${n} threat(s) found and quarantined.` : 'No current threats.', win, 'Windows Security'); } }, 'Quick scan'),
          h('a', { class: 'lnk', onclick: () => go('history') }, 'Protection history')),
        h('div', { class: 'wsbox' }, h('b', null, 'Virus & threat protection settings'),
          h('div', { class: 'tglwrap' }, h('div', { class: 'grow' }, 'Real-time protection', h('div', { class: 'small muted' }, 'Locates and stops malware from installing or running on your device.')), rt),
          h('div', { class: 'tglwrap' }, h('div', { class: 'grow' }, 'Tamper Protection', h('div', { class: 'small muted' }, 'Prevents others from changing important security features (for example Set-MpPreference in PowerShell).')), tp)),
        h('div', { class: 'wsbox' }, h('b', null, 'Exclusions'), h('div', { class: 'small muted' }, 'Items excluded here are not scanned. Attackers like to add exclusions (event 5007).'), exList,
          h('button', { class: 'btn', onclick: () => withAdmin(async t => { if (!t.elevated) throw new Error('Access is denied.'); const p = await promptBox({ label: 'Folder to exclude:', value: 'C:\\Users\\Public', parent: win, title: 'Add an exclusion' }); if (p) { avExclusion(p, true, t); draw(); } }, win, 'Windows Security').catch(() => {}) }, '+ Add an exclusion')));
    } else if (page === 'history') {
      main.append(h('h2', null, 'Protection history'), s.det.length ? null : h('p', { class: 'small muted' }, 'No recent actions. Tip: save the EICAR test text (search "EICAR test file") into a .txt file to see Defender at work.'),
        ...s.det.slice().reverse().map(d => h('div', { class: 'wsbox' }, h('b', null, `Threat ${d.state === 'Quarantined' ? 'quarantined' : d.state === 'Removed' ? 'removed' : 'allowed'}`), h('div', { class: 'small' }, fmtDT(d.t)),
          h('div', { class: 'kv small' }, 'Detected:', AV_THREAT.name, 'Status:', d.state, 'Severity:', AV_THREAT.sev, 'Affected item:', 'file: ' + d.path),
          d.state === 'Quarantined' ? h('div', { class: 'row', style: { gap: '8px', marginTop: '6px' } },
            h('button', { class: 'btn sm', onclick: () => { const q = s.quar.find(x => x.id === d.id); s.quar = s.quar.filter(x => x.id !== d.id); d.state = 'Removed'; saveState(); draw(); } }, 'Remove'),
            h('button', { class: 'btn sm', onclick: () => withAdmin(t => { if (!t.elevated) throw new Error('Access is denied.'); const q = s.quar.find(x => x.id === d.id); const pw = q && walk(parentPath(q.path)); if (pw) { pw.node.c[lc(q.node.n)] = q.node; s.allowed.push(lc(q.path)); } s.quar = s.quar.filter(x => x.id !== d.id); d.state = 'Allowed'; fsChanged(); draw(); }, win, 'Windows Security').catch(() => {}) }, 'Restore')) : null)));
    }
  };
  draw();
  win.on('av', draw);
  return win;
}
APPS.winsec = { id: 'winsec', name: 'Windows Security', icon: 'shield', exe: 'C:\\Windows\\SystemApps\\Microsoft.Windows.SecHealthUI_cw5n1h2txyewy\\SecHealthUI.exe', kw: ['windows security', 'defender', 'antivirus', 'virus', 'security'], start: true, noProc: false, mem: 42000, open: () => openWinSec('home') };
RUN_NAMES['windowsdefender:'] = 'winsec';

// ===== 4) PowerShell Script Block Logging (4104) =====
const SBL_KEY = 'HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows\\PowerShell\\ScriptBlockLogging';
function sblOn() { const v = regValues(regKey(SBL_KEY)).find(x => lc(x.n) === 'enablescriptblocklogging'); return !!v && +v.d === 1; }
function sblSet(state) {   // 'en' | 'dis' | 'nc' from gpedit
  if (state === 'en') regPut(SBL_KEY, 'EnableScriptBlockLogging', DW, 1);
  else if (state === 'dis') regPut(SBL_KEY, 'EnableScriptBlockLogging', DW, 0);
  else regRemove(SBL_KEY, 'EnableScriptBlockLogging');
}
// commands that PowerShell always logs as a warning, even without the policy
const SBL_SUSPICIOUS = /invoke-expression|\biex\b|downloadstring|downloadfile|net\.webclient|frombase64string|-enc(odedcommand)?\b|invoke-mimikatz|bypass|set-mppreference|add-mppreference|reflection\.assembly|virtualalloc|invoke-webrequest|\biwr\b|start-bitstransfer|vssadmin|shadowcopy/i;
function psScriptBlock(T, text) {
  const sus = SBL_SUSPICIOUS.test(text);
  if (!sblOn() && !sus) return;
  sysEvent('Microsoft-Windows-PowerShell/Operational', 'Microsoft-Windows-PowerShell', 4104, sus ? 3 : 5, { text, id: guid().toLowerCase(), path: '' }, { u: userSid(T.user), kw: 'None' });
}
OTHER_MSG['Microsoft-Windows-PowerShell:4104'] = d => `Creating Scriptblock text (1 of 1):\n${d.text}\n\nScriptBlock ID: ${d.id}\nPath: ${d.path || ''}`;
OTHER_TASK['Microsoft-Windows-PowerShell:4104'] = 'Execute a Remote Command';

// ===== 5) Recent files: %APPDATA%\Microsoft\Windows\Recent\*.lnk + RecentDocs =====
function recentAdd(path) {
  if (!RT.session) return;
  const user = RT.session.user, n = getNode(path);
  if (!n || /^c:\\users\\[^\\]+\\appdata\\roaming\\microsoft\\windows\\recent/i.test(path)) return;
  const dir = ensureDirs(`C:\\Users\\${user}\\AppData\\Roaming\\Microsoft\\Windows\\Recent`), t = Date.now();
  const put = (target, name) => { const k = lc(name + '.lnk'); dir.c[k] = Object.assign(dir.c[k] || { n: name + '.lnk', s: 800 + (name.length * 37) % 900, ct: t }, { lnk: target, mt: t }); };
  put(canonical(path), baseName(path));
  if (!n.d && parentPath(path) !== path) put(canonical(parentPath(path)), baseName(parentPath(path)));
  // HKCU\...\Explorer\RecentDocs (and the per-extension subkey): names as UTF-16, newest first in MRUListEx
  const utf16 = s => { const b = []; for (const ch of s) { const c = ch.charCodeAt(0); b.push(c & 255, c >> 8); } return b.concat([0, 0]); };
  const recentKey = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\RecentDocs';
  for (const key of [recentKey, n.d ? recentKey + '\\Folder' : recentKey + '\\.' + (extOf(n.n) || 'file')]) {
    const k = regKey(key) || regPut(key);
    const vals = regValues(k).filter(v => /^\d+$/.test(v.n));
    const same = vals.find(v => { const b = v.d || []; let s = ''; for (let i = 0; i + 1 < b.length; i += 2) { const c = b[i] | (b[i + 1] << 8); if (!c) break; s += String.fromCharCode(c); } return lc(s) === lc(n.n); });
    const idx = same ? +same.n : vals.length;
    regPut(key, String(idx), BI, utf16(n.n));
    const mru = regValues(regKey(key)).find(v => v.n === 'MRUListEx');
    const order = []; const md = (mru && mru.d) || [];
    for (let i = 0; i + 3 < md.length; i += 4) { const x = md[i] | (md[i + 1] << 8) | (md[i + 2] << 16) | (md[i + 3] << 24); if (x === -1 || x === 0xffffffff) break; if (x !== idx) order.push(x); }
    order.unshift(idx);
    regPut(key, 'MRUListEx', BI, order.flatMap(x => [x & 255, (x >> 8) & 255, 0, 0]).concat([255, 255, 255, 255]));
  }
}
const RECENT_SKIP = ['exe', 'com', 'msc', 'cpl', 'bat', 'cmd', 'lnk', 'sys', 'dll'];

// ===== 6) firewall log: %systemroot%\System32\LogFiles\Firewall\pfirewall.log =====
const FWLOG = 'C:\\Windows\\System32\\LogFiles\\Firewall\\pfirewall.log';
function fwLogCfg() { ST.cfg.fw.log = ST.cfg.fw.log || { dropped: false, allowed: false }; return ST.cfg.fw.log; }
// does the firewall let an inbound TCP connection to this port in?
function fwAllowsPort(port) {
  if (!ST.cfg.fw.private) return true;
  const r = ST.cfg.fw.rules;
  if (port === 3389 && r['Remote Desktop']) return true;
  if ((port === 445 || port === 139) && r['File and Printer Sharing']) return true;
  if (port === 5985 && r['Windows Remote Management']) return true;
  return Object.entries(ST.cfg.fw.custom || {}).some(([n, c]) => r[n] && c.dir !== 'out' && c.action !== 'block' && (c.port === 'Any' || String(c.port).split(',').includes(String(port))));
}
// an inbound attempt from the laptop: logs DROP / ALLOW (when logging is on) and says if it got through
function fwInbound(srcIp, srcPort, dstPort) {
  const ok = fwAllowsPort(dstPort), L = fwLogCfg();
  if ((ok && L.allowed) || (!ok && L.dropped)) {
    const dir = ensureDirs(parentPath(FWLOG));
    const f = dir.c['pfirewall.log'] || (dir.c['pfirewall.log'] = F('pfirewall.log', 0, { text: '#Version: 1.5\r\n#Software: Microsoft Windows Firewall\r\n#Time Format: Local\r\n#Fields: date time action protocol src-ip dst-ip src-port dst-port size tcpflags tcpsyn tcpack tcpwin icmptype icmpcode info path pid\r\n\r\n', ct: Date.now(), mt: Date.now(), acl: ACL_SYS }));
    const p = localParts(Date.now());
    const ts = `${p.y}-${pad(p.mo)}-${pad(p.d)} ${pad(p.h)}:${pad(p.mi)}:${pad(p.s)}`;
    for (let i = 0; i < (ok ? 1 : 2); i++) f.text += `${ts} ${ok ? 'ALLOW' : 'DROP'} TCP ${srcIp} ${netIf().ip} ${srcPort} ${dstPort} ${ok ? 0 : 52} ${ok ? '-' : 'S'} ${ok ? '-' : randInt(100000000, 999999999)} ${ok ? '-' : 0} ${ok ? '-' : 64240} - - - RECEIVE ${ok ? 4 : '-'}\r\n`;
    f.mt = Date.now(); delete f.s; fsChanged();
  }
  return ok;
}
// the laptop tries to reach WINLAB-PC on a port (RDP 3389, SMB 445): the firewall decides and may log it
function fwFromLaptop(ip, port) {
  const n = netIf();
  if (RT.on && n.hasIp && ip === n.ip && sameNet(n.ip, RDP_CLIENT.ip, n.mask)) fwInbound(RDP_CLIENT.ip, randInt(50100, 64900), port);
}
{
  const netshBefore = CMDS.netsh;
  CMDS.netsh = async (T, a, io, rest) => {
    const w = String(rest || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const m = w.match(/^advfirewall set (allprofiles|currentprofile|privateprofile|publicprofile|domainprofile) logging (droppedconnections|allowedconnections) (enable|disable)$/);
    if (!m) return netshBefore(T, a, io, rest);
    if (!T.elevated) return io.print('The requested operation requires elevation (Run as administrator).');
    fwLogCfg()[m[2] === 'droppedconnections' ? 'dropped' : 'allowed'] = m[3] === 'enable';
    saveState();
    io.print('Ok.');
  };
}
PSC['get-netfirewallprofile'] = () => ['Domain', 'Private', 'Public'].map(n => PSO('NetFirewallProfile', { Name: n, Enabled: n === 'Domain' ? true : n === 'Private' ? ST.cfg.fw.private : ST.cfg.fw.public, DefaultInboundAction: 'NotConfigured', DefaultOutboundAction: 'NotConfigured', LogFileName: '%systemroot%\\system32\\LogFiles\\Firewall\\pfirewall.log', LogMaxSizeKilobytes: 4096, LogAllowed: fwLogCfg().allowed, LogBlocked: fwLogCfg().dropped }, null, ['Name', 'Enabled', 'DefaultInboundAction', 'DefaultOutboundAction', 'LogFileName', 'LogMaxSizeKilobytes', 'LogAllowed', 'LogBlocked']));
PSC['set-netfirewallprofile'] = (T, a) => {
  if (!T.tok().elevated) throw psFail('Access is denied.', 'PermissionDenied', 'Windows System Error 5,Set-NetFirewallProfile');
  if (a.get('logblocked') !== undefined) fwLogCfg().dropped = boolArg(psVal(a.get('logblocked'), T));
  if (a.get('logallowed') !== undefined) fwLogCfg().allowed = boolArg(psVal(a.get('logallowed'), T));
  if (a.get('enabled') !== undefined) { const on = boolArg(psVal(a.get('enabled'), T)); setFwProfile('private', on); setFwProfile('public', on); }
  saveState();
};

// ===== 7) shadow copies: vssadmin, Checkpoint-Computer =====
function shadows() { return ST.shadows = ST.shadows || []; }
function newShadow(t, desc) {
  const s = { id: '{' + guid().toLowerCase() + '}', set: '{' + guid().toLowerCase() + '}', t: t || Date.now(), n: (ST.shadowSeq = (ST.shadowSeq || 0) + 1), desc: desc || 'Windows Update' };
  shadows().push(s); return s;
}
function seedShadows() { if (ST.shadowSeq) return; const base = ST.installedAt || Date.now() - 14 * 86400000; newShadow(base + 3 * 86400000, 'Windows Modules Installer'); newShadow(base + 10 * 86400000, 'Installed Windows Update'); }
const VSS_HEAD = 'vssadmin 1.1 - Volume Shadow Copy Service administrative command-line tool\n(C) Copyright 2001-2013 Microsoft Corp.\n';
CMDS.vssadmin = async (T, a, io) => {
  const cmd = a.filter(x => !x.startsWith('/')).map(lc).join(' ');
  io.print(VSS_HEAD);
  const usage = 'Commands Supported ----\n\nDelete Shadows        - Delete volume shadow copies\nList Providers        - List registered volume shadow copy providers\nList Shadows          - List existing volume shadow copies\nList ShadowStorage    - List volume shadow copy storage associations\nList Volumes          - List volumes eligible for shadow copies\nList Writers          - List subscribed volume shadow copy writers\nResize ShadowStorage  - Resize a volume shadow copy storage association';
  if (!cmd || a.includes('/?')) return io.print(usage);
  if (!T.elevated) return io.print('Error: You don\'t have the correct permissions to run this command.  Please run this utility\nfrom a command window that has elevated administrator privileges.');
  const vol = '\\\\?\\Volume{4c1b02f3-7e2a-4a8b-9c61-0d3e5f2a9b17}\\';
  if (cmd === 'list shadows') {
    if (!shadows().length) return io.print('No items found that satisfy the query.');
    return io.print(shadows().map(s => `Contents of shadow copy set ID: ${s.set}\n   Contained 1 shadow copies at creation time: ${fmtDT(s.t)}\n      Shadow Copy ID: ${s.id}\n         Original Volume: (C:)${vol}\n         Shadow Copy Volume: \\\\?\\GLOBALROOT\\Device\\HarddiskVolumeShadowCopy${s.n}\n         Originating Machine: ${ST.hostname}\n         Service Machine: ${ST.hostname}\n         Provider: 'Microsoft Software Shadow Copy provider 1.0'\n         Type: ClientAccessibleWriters\n         Attributes: Persistent, Client-accessible, No auto release, Differential, Auto recovered\n`).join('\n'));
  }
  if (cmd === 'list shadowstorage') return io.print(`Shadow Copy Storage association\n   For volume: (C:)${vol}\n   Shadow Copy Storage volume: (C:)${vol}\n   Used Shadow Copy Storage space: ${fmtSize(shadows().length * 734003200)} (0%)\n   Allocated Shadow Copy Storage space: ${fmtSize(shadows().length * 838860800)} (0%)\n   Maximum Shadow Copy Storage space: 23.2 GB (5%)`);
  if (cmd === 'list volumes') return io.print(`Volume path: C:\\\n    Volume name: ${vol}`);
  if (cmd === 'list providers') return io.print("Provider name: 'Microsoft Software Shadow Copy provider 1.0'\n   Provider type: System\n   Provider Id: {b5946137-7b9f-4925-af80-51abd60b20d5}\n   Version: 1.0.0.7");
  if (cmd === 'list writers') return io.print("Writer name: 'Task Scheduler Writer'\n   State: [1] Stable\n   Last error: No error\n\nWriter name: 'VSS Metadata Store Writer'\n   State: [1] Stable\n   Last error: No error\n\nWriter name: 'Registry Writer'\n   State: [1] Stable\n   Last error: No error\n\nWriter name: 'WMI Writer'\n   State: [1] Stable\n   Last error: No error");
  if (cmd === 'delete shadows') {
    const all = a.some(x => /^\/all$/i.test(x)), oldest = a.some(x => /^\/oldest$/i.test(x)), quiet = a.some(x => /^\/quiet$/i.test(x));
    if (!all && !oldest && !a.some(x => /^\/for=/i.test(x))) return io.print('Error: Invalid option value.');
    const list = oldest ? shadows().slice(0, 1) : shadows().slice();
    if (!list.length) return io.print('No items found that satisfy the query.');
    if (!quiet) io.print(`Do you really want to delete ${list.length} shadow copies (Y/N): [N]? Y\n`);
    ST.shadows = shadows().filter(s => !list.includes(s));
    sysEvent('Application', 'VSS', 8224, 4, { msg: 'The VSS service is shutting down due to idle timeout.' }, {});
    saveState();
    return io.print(`Successfully deleted ${list.length} shadow copies.`);
  }
  if (/^create shadow/.test(cmd)) return io.print('Error: Invalid command.');
  io.print('Error: Invalid command.\n\n' + usage);
};
PSC['checkpoint-computer'] = (T, a) => {
  if (!T.tok().elevated) throw psFail('This command requires administrator privileges.', 'PermissionDenied', 'Checkpoint-Computer');
  const desc = String(psVal(a.get('description') || a.pos[0] || 'Restore point', T));
  newShadow(Date.now(), desc);
  sysEvent('Application', 'Microsoft-Windows-SystemRestore', 8194, 4, { msg: `Successfully created restore point (Process = C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe; Description = ${desc}).` }, { u: userSid(T.user) });
  saveState();
};
PSC['get-computerrestorepoint'] = () => shadows().map(s => PSO('SystemRestore', { CreationTime: fmtDT(s.t, 'xp'), Description: s.desc, SequenceNumber: s.n, EventType: 'BEGIN_SYSTEM_CHANGE', RestorePointType: s.desc === 'Windows Update' || /update|installer/i.test(s.desc) ? 'APPLICATION_INSTALL' : 'MODIFY_SETTINGS' }, ['CreationTime', 'Description', 'SequenceNumber', 'EventType', 'RestorePointType']));

// ===== 8) Sysmon Operational Event Channel (IDs 1, 3, 11, 13, 22) =====
function sysmonUtc(ts) {
  return new Date(ts || Date.now()).toISOString().replace('T', ' ').replace('Z', '');
}
function sysmonLog(id, d) {
  if (!ST || !ST.logs) return null;
  return sysEvent('Microsoft-Windows-Sysmon/Operational', 'Microsoft-Windows-Sysmon', id, 4, Object.assign({ UtcTime: sysmonUtc() }, d), { u: 'S-1-5-18' });
}
function sysmonActiveImg() {
  const act = WM && WM.active;
  const pr = act && act.proc ? procByPid(act.proc) : null;
  return (pr && pr.path) || 'C:\\Windows\\explorer.exe';
}
function sysmonProcCreate(p) {
  if (!p) return null;
  const parent = procByPid(p.ppid);
  const nd = getNode(p.path);
  let h256 = '';
  try { h256 = sha256(fileBytes(nd || { n: p.name || 'app.exe', s: p.mem || 0 })).toUpperCase(); } catch (e) {}
  return sysmonLog(1, {
    ProcessGuid: '{' + guid().toUpperCase() + '}',
    ProcessId: String(p.pid),
    Image: p.path || ('C:\\Windows\\System32\\' + (p.name || 'app.exe')),
    CommandLine: p.cmd || p.path || p.name,
    User: p.user === 'SYSTEM' ? 'NT AUTHORITY\\SYSTEM' : `${ST.hostname}\\${p.user || MASTER}`,
    IntegrityLevel: p.user === 'SYSTEM' ? 'System' : (p.elevated ? 'High' : 'Medium'),
    Hashes: h256 ? `SHA256=${h256}` : '-',
    ParentProcessId: String(parent ? parent.pid : (p.ppid || 4)),
    ParentImage: parent ? parent.path : 'C:\\Windows\\System32\\services.exe',
    ParentCommandLine: parent ? (parent.cmd || parent.path) : '',
  });
}
function sysmonNetConn(srcIp, srcPort, dstIp, dstPort, proto, imgLabel) {
  const usr = (RT.session && RT.session.user) || MASTER;
  const img = /^smb/i.test(imgLabel || '') ? 'System' : sysmonActiveImg();
  return sysmonLog(3, {
    ProcessId: String((WM.active && WM.active.proc) || 4),
    Image: img,
    User: `${ST.hostname}\\${usr}`,
    Protocol: lc(proto || 'tcp'),
    Initiated: 'true',
    SourceIp: srcIp || '0.0.0.0',
    SourcePort: String(srcPort || 0),
    DestinationIp: dstIp || '0.0.0.0',
    DestinationPort: String(dstPort || 0),
  });
}
function sysmonFileCreate(path) {
  const p = lc(path || '');
  if (/\\winevt\\logs\\|\\appdata\\roaming\\microsoft\\windows\\recent\\|\\windows\\prefetch\\|pfirewall\.log$/i.test(p)) return null;
  return sysmonLog(11, {
    ProcessId: String((WM.active && WM.active.proc) || RT.explorerPid || 4),
    Image: sysmonActiveImg(),
    TargetFilename: path,
    CreationUtcTime: sysmonUtc(),
  });
}
function sysmonRegSet(targetObj, _name, details) {
  return sysmonLog(13, {
    EventType: 'SetValue',
    ProcessId: String((WM.active && WM.active.proc) || RT.regeditPid || 4120),
    Image: sysmonActiveImg(),
    TargetObject: targetObj,
    Details: details || '',
  });
}
function sysmonDnsQuery(queryName, resultIp, status) {
  return sysmonLog(22, {
    ProcessId: String((WM.active && WM.active.proc) || 4),
    Image: sysmonActiveImg(),
    QueryName: queryName,
    QueryStatus: String(status || '0'),
    QueryResults: resultIp ? `type: 1 ${resultIp};` : '-',
  });
}
Object.assign(OTHER_TASK, {
  'Microsoft-Windows-Sysmon:1': 'Process Create (rule: ProcessCreate)',
  'Microsoft-Windows-Sysmon:3': 'Network connection detected (rule: NetworkConnect)',
  'Microsoft-Windows-Sysmon:11': 'File created (rule: FileCreate)',
  'Microsoft-Windows-Sysmon:13': 'Registry value set (rule: RegistryEvent)',
  'Microsoft-Windows-Sysmon:22': 'Dns query (rule: DnsQuery)',
});
Object.assign(OTHER_MSG, {
  'Microsoft-Windows-Sysmon:1': d => `Process Create:\nUtcTime: ${d.UtcTime}\nProcessGuid: ${d.ProcessGuid}\nProcessId: ${d.ProcessId}\nImage: ${d.Image}\nCommandLine: ${d.CommandLine}\nUser: ${d.User}\nIntegrityLevel: ${d.IntegrityLevel}\nHashes: ${d.Hashes}\nParentProcessId: ${d.ParentProcessId}\nParentImage: ${d.ParentImage}\nParentCommandLine: ${d.ParentCommandLine}`,
  'Microsoft-Windows-Sysmon:3': d => `Network connection detected:\nUtcTime: ${d.UtcTime}\nProcessId: ${d.ProcessId}\nImage: ${d.Image}\nUser: ${d.User}\nProtocol: ${d.Protocol}\nInitiated: ${d.Initiated}\nSourceIp: ${d.SourceIp}\nSourcePort: ${d.SourcePort}\nDestinationIp: ${d.DestinationIp}\nDestinationPort: ${d.DestinationPort}`,
  'Microsoft-Windows-Sysmon:11': d => `File created:\nUtcTime: ${d.UtcTime}\nProcessId: ${d.ProcessId}\nImage: ${d.Image}\nTargetFilename: ${d.TargetFilename}\nCreationUtcTime: ${d.CreationUtcTime}`,
  'Microsoft-Windows-Sysmon:13': d => `Registry object added or deleted / Registry value set:\nEventType: ${d.EventType}\nUtcTime: ${d.UtcTime}\nProcessId: ${d.ProcessId}\nImage: ${d.Image}\nTargetObject: ${d.TargetObject}\nDetails: ${d.Details}`,
  'Microsoft-Windows-Sysmon:22': d => `Dns query:\nUtcTime: ${d.UtcTime}\nProcessId: ${d.ProcessId}\nImage: ${d.Image}\nQueryName: ${d.QueryName}\nQueryStatus: ${d.QueryStatus}\nQueryResults: ${d.QueryResults}`,
});
