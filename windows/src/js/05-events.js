// ---------- event logs ----------
const LOGS = [
  { name: 'Application', file: 'Application.evtx', max: 1200 },
  { name: 'Security', file: 'Security.evtx', max: 2500 },
  { name: 'Setup', file: 'Setup.evtx', max: 300 },
  { name: 'System', file: 'System.evtx', max: 1500 },
  { name: 'Windows PowerShell', file: 'Windows PowerShell.evtx', max: 500, app: ['Windows PowerShell'] },
  { name: 'Microsoft-Windows-TaskScheduler/Operational', file: 'Microsoft-Windows-TaskScheduler%4Operational.evtx', max: 800, app: ['Microsoft', 'Windows', 'TaskScheduler', 'Operational'] },
  { name: 'Microsoft-Windows-Kernel-PnP/Configuration', file: 'Microsoft-Windows-Kernel-PnP%4Configuration.evtx', max: 300, app: ['Microsoft', 'Windows', 'Kernel-PnP', 'Configuration'] },
  { name: 'Microsoft-Windows-TerminalServices-LocalSessionManager/Operational', file: 'Microsoft-Windows-TerminalServices-LocalSessionManager%4Operational.evtx', max: 500, app: ['Microsoft', 'Windows', 'TerminalServices-LocalSessionManager', 'Operational'] },
  { name: 'Microsoft-Windows-TerminalServices-RemoteConnectionManager/Operational', file: 'Microsoft-Windows-TerminalServices-RemoteConnectionManager%4Operational.evtx', max: 500, app: ['Microsoft', 'Windows', 'TerminalServices-RemoteConnectionManager', 'Operational'] },
];
const logMeta = n => LOGS.find(l => lc(l.name) === lc(n));
const LVL = { 0: 'Information', 1: 'Critical', 2: 'Error', 3: 'Warning', 4: 'Information' };
const SEC_SRC = 'Microsoft-Windows-Security-Auditing';
const SRC_LABEL = { [SEC_SRC]: 'Microsoft Windows security auditing.', 'Microsoft-Windows-Eventlog': 'Eventlog', 'Microsoft-Windows-Kernel-General': 'Kernel-General', 'Microsoft-Windows-Kernel-Power': 'Kernel-Power', 'Microsoft-Windows-WindowsUpdateClient': 'WindowsUpdateClient', 'Microsoft-Windows-Winlogon': 'Winlogon', 'Microsoft-Windows-Servicing': 'Microsoft-Windows-Servicing', 'Microsoft-Windows-Security-SPP': 'Security-SPP', 'Microsoft-Windows-TaskScheduler': 'TaskScheduler', 'Microsoft-Windows-Kernel-PnP': 'Kernel-PnP', 'Microsoft-Windows-TerminalServices-LocalSessionManager': 'TerminalServices-LocalSessionManager', 'Microsoft-Windows-TerminalServices-RemoteConnectionManager': 'TerminalServices-RemoteConnectionManager','Microsoft-Windows-User32': 'User32' };
const srcLabel = s => SRC_LABEL[s] || s;

// audit categories: which Security events need which policy
const AUDIT_OF = {
  4608: 'system', 4624: 'logon', 4625: 'logon', 4634: 'logon', 4647: 'logon', 4672: 'logon', 4778: 'logon', 4779: 'logon',
  4720: 'accountMgmt', 4722: 'accountMgmt', 4723: 'accountMgmt', 4724: 'accountMgmt', 4725: 'accountMgmt', 4726: 'accountMgmt', 4738: 'accountMgmt', 4740: 'accountMgmt', 4767: 'accountMgmt', 4781: 'accountMgmt', 4732: 'accountMgmt', 4733: 'accountMgmt',
  4719: 'policyChange', 4739: 'policyChange', 4946: 'policyChange', 4947: 'policyChange', 4948: 'policyChange', 4950: 'policyChange',
  4688: 'processTracking', 4689: 'processTracking',
  4657: 'objectAccess', 4670: 'objectAccess', 4698: 'objectAccess', 4699: 'objectAccess', 4700: 'objectAccess', 4701: 'objectAccess', 4702: 'objectAccess',
};
const SEC_TASK = {
  4608: ['Security State Change', 12288], 4624: ['Logon', 12544], 4625: ['Logon', 12544], 4634: ['Logoff', 12545], 4647: ['Logoff', 12545], 4672: ['Special Logon', 12548], 4778: ['Other Logon/Logoff Events', 12551], 4779: ['Other Logon/Logoff Events', 12551],
  4720: ['User Account Management', 13824], 4722: ['User Account Management', 13824], 4723: ['User Account Management', 13824], 4724: ['User Account Management', 13824], 4725: ['User Account Management', 13824], 4726: ['User Account Management', 13824], 4738: ['User Account Management', 13824], 4740: ['User Account Management', 13824], 4767: ['User Account Management', 13824], 4781: ['User Account Management', 13824],
  4732: ['Security Group Management', 13826], 4733: ['Security Group Management', 13826],
  4719: ['Audit Policy Change', 13568], 4739: ['Authentication Policy Change', 13569], 4946: ['MPSSVC Rule-Level Policy Change', 13571], 4947: ['MPSSVC Rule-Level Policy Change', 13571], 4948: ['MPSSVC Rule-Level Policy Change', 13571], 4950: ['MPSSVC Rule-Level Policy Change', 13571],
  4688: ['Process Creation', 13312], 4689: ['Process Termination', 13313], 4657: ['Registry', 12801], 4670: ['Authorization Policy Change', 13570],
  4698: ['Other Object Access Events', 12804], 4699: ['Other Object Access Events', 12804], 4700: ['Other Object Access Events', 12804], 4701: ['Other Object Access Events', 12804], 4702: ['Other Object Access Events', 12804],
  1102: ['Log clear', 104],
};
function auditOn(cat, success) { const v = ST.cfg.audit[cat] || ''; return v.includes(success ? 'S' : 'F'); }
function canReadSecurityLog(user, elevated) {
  return !!elevated || (!!user && typeof groupsOf === 'function' && groupsOf(user).includes('Event Log Readers'));
}

function addEvent(log, e) {
  const L = logMeta(log);
  const arr = ST.logs[L.name] = ST.logs[L.name] || [];
  ST.recNo[L.name] = (ST.recNo[L.name] || 0) + 1;
  e.r = ST.recNo[L.name];
  if (!e.t) e.t = Date.now();
  arr.push(e);
  if (arr.length > L.max) arr.splice(0, arr.length - L.max);
  saveState();
  bus.emit('events', L.name);
  return e;
}
// security event (honours audit policy)
function secEvent(id, d, failure, t) {
  const cat = AUDIT_OF[id];
  if (cat && !auditOn(cat, !failure)) return null;
  return addEvent('Security', { id, src: SEC_SRC, lvl: 0, kw: failure ? 'Audit Failure' : 'Audit Success', d, t, pid: RT.lsassPid || 812 });
}
function sysEvent(log, src, id, lvl, d, opts = {}) {
  return addEvent(log, Object.assign({ id, src, lvl, d: d || {}, kw: opts.kw || 'Classic' }, opts));
}

// ---------- identity helpers ----------
const SYS = { sid: 'S-1-5-18', name: () => ST.hostname + '$', dom: 'WORKGROUP', id: '0x3E7' };
const NULLSID = 'S-1-0-0';
function subjSystem() { return { SubjectUserSid: SYS.sid, SubjectUserName: SYS.name(), SubjectDomainName: SYS.dom, SubjectLogonId: SYS.id }; }
function subjUser(u) {
  u = u || (RT.session && RT.session.user) || MASTER;
  return { SubjectUserSid: userSid(u), SubjectUserName: u, SubjectDomainName: ST.hostname, SubjectLogonId: (RT.session && RT.session.user === u ? RT.session.logonId : '0x0') };
}
function newLogonId() { RT.logonSeq += randInt(800, 40000); return '0x' + hex(0x5c000 + RT.logonSeq).toUpperCase(); }
const LOGON_TYPES = { 0: 'System', 2: 'Interactive', 3: 'Network', 4: 'Batch', 5: 'Service', 7: 'Unlock', 8: 'NetworkCleartext', 9: 'NewCredentials', 10: 'RemoteInteractive', 11: 'CachedInteractive' };

// o.net (remote logons): { ip, port, ws }; type 3 = network logon (RDP with NLA uses NTLM first)
function ev4624(o) {
  const svc = o.type === 5 || o.type === 0;
  const net = o.net, ntlm = o.type === 3;
  const tgtSid = o.user === 'SYSTEM' ? SYS.sid : userSid(o.user);
  return secEvent(4624, Object.assign(svc ? { SubjectUserSid: SYS.sid, SubjectUserName: SYS.name(), SubjectDomainName: SYS.dom, SubjectLogonId: SYS.id } : subjSystem(), {
    TargetUserSid: tgtSid, TargetUserName: o.user, TargetDomainName: o.user === 'SYSTEM' ? 'NT AUTHORITY' : ST.hostname, TargetLogonId: o.logonId || (o.user === 'SYSTEM' ? '0x3E7' : newLogonId()),
    LogonType: String(o.type), LogonProcessName: svc ? 'Advapi  ' : ntlm ? 'NtLmSsp ' : 'User32 ', AuthenticationPackageName: ntlm ? 'NTLM' : 'Negotiate', WorkstationName: svc ? '-' : ntlm && net ? net.ws : ST.hostname,
    LogonGuid: '{00000000-0000-0000-0000-000000000000}', TransmittedServices: '-', LmPackageName: ntlm ? 'NTLM V2' : '-', KeyLength: ntlm ? '128' : '0',
    ProcessId: ntlm ? '0x0' : '0x' + hex(svc ? (RT.servicesPid || 780) : (RT.winlogonPid || 868)), ProcessName: ntlm ? '-' : svc ? 'C:\\Windows\\System32\\services.exe' : 'C:\\Windows\\System32\\svchost.exe',
    IpAddress: svc ? '-' : net ? net.ip : '127.0.0.1', IpPort: svc ? '-' : net && ntlm ? String(net.port) : '0', ImpersonationLevel: '%%1833', RestrictedAdminMode: '-', RemoteCredentialGuard: '-', TargetOutboundUserName: '-', TargetOutboundDomainName: '-',
    VirtualAccount: '%%1843', TargetLinkedLogonId: o.linked || '0x0', ElevatedLogonToken: o.elevated ? '%%1842' : '%%1843',
  }, ntlm ? { SubjectUserSid: NULLSID, SubjectUserName: '-', SubjectDomainName: '-', SubjectLogonId: '0x0' } : {}), false, o.t);
}
function ev4625(o) {
  const exists = !!userByName(o.user);
  const net = o.net, ntlm = o.type === 3;
  return secEvent(4625, Object.assign(subjSystem(), {
    TargetUserSid: NULLSID, TargetUserName: o.user, TargetDomainName: exists ? ST.hostname : ST.hostname,
    Status: o.status || '0xC000006D', FailureReason: o.reason || '%%2313', SubStatus: o.sub || '0xC000006A',
    LogonType: String(o.type), LogonProcessName: ntlm ? 'NtLmSsp ' : 'User32 ', AuthenticationPackageName: ntlm ? 'NTLM' : 'Negotiate', WorkstationName: ntlm && net ? net.ws : ST.hostname, TransmittedServices: '-', LmPackageName: '-', KeyLength: '0',
    ProcessId: ntlm ? '0x0' : '0x' + hex(RT.winlogonPid || 868), ProcessName: ntlm ? '-' : 'C:\\Windows\\System32\\svchost.exe', IpAddress: net ? net.ip : '127.0.0.1', IpPort: net && ntlm ? String(net.port) : '0',
  }, ntlm ? { SubjectUserSid: NULLSID, SubjectUserName: '-', SubjectDomainName: '-', SubjectLogonId: '0x0' } : {}), true, o.t);
}
const PRIVS_ADMIN = ['SeSecurityPrivilege', 'SeTakeOwnershipPrivilege', 'SeLoadDriverPrivilege', 'SeBackupPrivilege', 'SeRestorePrivilege', 'SeDebugPrivilege', 'SeSystemEnvironmentPrivilege', 'SeImpersonatePrivilege', 'SeDelegateSessionUserImpersonatePrivilege'];
function ev4672(user, logonId, t) {
  return secEvent(4672, { SubjectUserSid: user === 'SYSTEM' ? SYS.sid : userSid(user), SubjectUserName: user === 'SYSTEM' ? 'SYSTEM' : user, SubjectDomainName: user === 'SYSTEM' ? 'NT AUTHORITY' : ST.hostname, SubjectLogonId: logonId, PrivilegeList: (user === 'SYSTEM' ? ['SeAssignPrimaryTokenPrivilege', 'SeTcbPrivilege'] : []).concat(PRIVS_ADMIN).join('\n\t\t\t') }, false, t);
}
function evAcct(id, target, extra) {
  const u = userByName(target);
  return secEvent(id, Object.assign({ TargetUserName: target, TargetDomainName: ST.hostname, TargetSid: u ? userSid(target) : (extra && extra.sid) || NULLSID }, subjUser(), extra || {}));
}

// ---------- message text ----------
const T2 = (k, v) => `\t${k}:${'\t'.repeat(k.length < 14 ? 2 : 1)}${v}`;
function blk(title, rows) { return `${title}:\n` + rows.map(([k, v]) => T2(k, v)).join('\n'); }
const SUBJ = d => blk('Subject', [['Security ID', sidName(d.SubjectUserSid, d.SubjectDomainName, d.SubjectUserName)], ['Account Name', d.SubjectUserName], ['Account Domain', d.SubjectDomainName], ['Logon ID', d.SubjectLogonId]]);
function sidName(sid, dom, name) {
  if (sid === 'S-1-5-18') return 'SYSTEM';
  if (sid === NULLSID) return 'NULL SID';
  if (sid === 'S-1-5-19') return 'LOCAL SERVICE';
  if (sid === 'S-1-5-20') return 'NETWORK SERVICE';
  const u = (ST.users || []).find(x => userSid(x.name) === sid);
  if (u) return `${ST.hostname}\\${u.name}`;
  return name && dom ? `${dom}\\${name}` : sid;
}
const MSG_STR = { '%%1833': 'Impersonation', '%%1842': 'Yes', '%%1843': 'No', '%%2313': 'Unknown user name or bad password.', '%%2307': 'Account locked out.', '%%2310': 'Account currently disabled.', '%%2304': 'An Error occured during Logon.' };
const ms = v => MSG_STR[v] || v;
const SEC_MSG = {
  1102: d => `The audit log was cleared.\n${blk('Subject', [['Security ID', sidName(d.SubjectUserSid)], ['Account Name', d.SubjectUserName], ['Domain Name', d.SubjectDomainName], ['Logon ID', d.SubjectLogonId]])}`,
  4608: () => 'Windows is starting up.\n\nThis event is logged when LSASS.EXE starts and the auditing subsystem is initialized.',
  4624: d => `An account was successfully logged on.\n\n${SUBJ(d)}\n\n${blk('Logon Information', [['Logon Type', d.LogonType], ['Restricted Admin Mode', d.RestrictedAdminMode], ['Remote Credential Guard', d.RemoteCredentialGuard], ['Virtual Account', ms(d.VirtualAccount)], ['Elevated Token', ms(d.ElevatedLogonToken)]])}\n\nImpersonation Level:\t\t${ms(d.ImpersonationLevel)}\n\n${blk('New Logon', [['Security ID', sidName(d.TargetUserSid, d.TargetDomainName, d.TargetUserName)], ['Account Name', d.TargetUserName], ['Account Domain', d.TargetDomainName], ['Logon ID', d.TargetLogonId], ['Linked Logon ID', d.TargetLinkedLogonId], ['Network Account Name', d.TargetOutboundUserName], ['Network Account Domain', d.TargetOutboundDomainName], ['Logon GUID', d.LogonGuid]])}\n\n${blk('Process Information', [['Process ID', d.ProcessId], ['Process Name', d.ProcessName]])}\n\n${blk('Network Information', [['Workstation Name', d.WorkstationName], ['Source Network Address', d.IpAddress], ['Source Port', d.IpPort]])}\n\n${blk('Detailed Authentication Information', [['Logon Process', d.LogonProcessName], ['Authentication Package', d.AuthenticationPackageName], ['Transited Services', d.TransmittedServices], ['Package Name (NTLM only)', d.LmPackageName], ['Key Length', d.KeyLength]])}\n\nLogon Type ${d.LogonType} = ${LOGON_TYPES[d.LogonType] || 'Unknown'}. The New Logon fields show who signed in.`,
  4625: d => `An account failed to log on.\n\n${SUBJ(d)}\n\nLogon Type:\t\t\t${d.LogonType}\n\n${blk('Account For Which Logon Failed', [['Security ID', sidName(d.TargetUserSid)], ['Account Name', d.TargetUserName], ['Account Domain', d.TargetDomainName]])}\n\n${blk('Failure Information', [['Failure Reason', ms(d.FailureReason)], ['Status', d.Status], ['Sub Status', d.SubStatus]])}\n\n${blk('Process Information', [['Caller Process ID', d.ProcessId], ['Caller Process Name', d.ProcessName]])}\n\n${blk('Network Information', [['Workstation Name', d.WorkstationName], ['Source Network Address', d.IpAddress], ['Source Port', d.IpPort]])}\n\n${blk('Detailed Authentication Information', [['Logon Process', d.LogonProcessName], ['Authentication Package', d.AuthenticationPackageName], ['Transited Services', d.TransmittedServices], ['Package Name (NTLM only)', d.LmPackageName], ['Key Length', d.KeyLength]])}`,
  4634: d => `An account was logged off.\n\n${blk('Subject', [['Security ID', sidName(d.TargetUserSid)], ['Account Name', d.TargetUserName], ['Account Domain', d.TargetDomainName], ['Logon ID', d.TargetLogonId]])}\n\nLogon Type:\t\t\t${d.LogonType}`,
  4647: d => `User initiated logoff:\n\n${blk('Subject', [['Security ID', sidName(d.TargetUserSid)], ['Account Name', d.TargetUserName], ['Account Domain', d.TargetDomainName], ['Logon ID', d.TargetLogonId]])}`,
  4778: d => `A session was reconnected to a Window Station.\n\n${blk('Subject', [['Account Name', d.AccountName], ['Account Domain', d.AccountDomain], ['Logon ID', d.LogonID]])}\n\n${blk('Session', [['Session Name', d.SessionName]])}\n\n${blk('Additional Information', [['Client Name', d.ClientName], ['Client Address', d.ClientAddress]])}\n\nThis event is generated when a user reconnects to an existing Terminal Services session, or when a user switches to an existing desktop using Fast User Switching.`,
  4779: d => `A session was disconnected from a Window Station.\n\n${blk('Subject', [['Account Name', d.AccountName], ['Account Domain', d.AccountDomain], ['Logon ID', d.LogonID]])}\n\n${blk('Session', [['Session Name', d.SessionName]])}\n\n${blk('Additional Information', [['Client Name', d.ClientName], ['Client Address', d.ClientAddress]])}\n\nThis event is generated when a user disconnects from an existing Terminal Services session, or when a user switches away from an existing desktop using Fast User Switching.`,
  4672: d => `Special privileges assigned to new logon.\n\n${SUBJ(d)}\n\nPrivileges:\t\t${d.PrivilegeList}`,
  4688: d => `A new process has been created.\n\n${blk('Creator Subject', [['Security ID', sidName(d.SubjectUserSid)], ['Account Name', d.SubjectUserName], ['Account Domain', d.SubjectDomainName], ['Logon ID', d.SubjectLogonId]])}\n\n${blk('Target Subject', [['Security ID', 'NULL SID'], ['Account Name', '-'], ['Account Domain', '-'], ['Logon ID', '0x0']])}\n\n${blk('Process Information', [['New Process ID', d.NewProcessId], ['New Process Name', d.NewProcessName], ['Token Elevation Type', ms(d.TokenElevationType)], ['Mandatory Label', d.MandatoryLabel], ['Creator Process ID', d.ProcessId], ['Creator Process Name', d.ParentProcessName], ['Process Command Line', d.CommandLine]])}`,
  4689: d => `A process has exited.\n\n${SUBJ(d)}\n\n${blk('Process Information', [['Process ID', d.ProcessId], ['Process Name', d.ProcessName], ['Exit Status', d.Status]])}`,
  4657: d => `A registry value was modified.\n\n${SUBJ(d)}\n\n${blk('Object', [['Object Name', d.key], ['Object Value Name', d.name], ['Handle ID', '0x1f4'], ['Operation Type', d.op]])}\n\n${blk('Process Information', [['Process ID', '0x' + hex(RT.regeditPid || 4120)], ['Process Name', 'C:\\Windows\\regedit.exe']])}\n\n${blk('Change Information', [['Old Value Type', d.oldType], ['Old Value', d.oldV], ['New Value Type', d.newType], ['New Value', d.newV]])}`,
  4670: d => `Permissions on an object were changed.\n\n${SUBJ(d)}\n\n${blk('Object', [['Object Server', 'Security'], ['Object Type', d.ObjectType], ['Object Name', d.ObjectName], ['Handle ID', '0x5d4']])}\n\n${blk('Process', [['Process ID', d.ProcessId], ['Process Name', d.ProcessName]])}\n\n${blk('Permissions Change', [['Original Security Descriptor', d.OldSd], ['New Security Descriptor', d.NewSd]])}`,
  4698: d => `A scheduled task was created.\n\n${SUBJ(d)}\n\n${blk('Task Information', [['Task Name', d.TaskName], ['Task Content', d.TaskContent]])}`,
  4699: d => `A scheduled task was deleted.\n\n${SUBJ(d)}\n\n${blk('Task Information', [['Task Name', d.TaskName]])}`,
  4700: d => `A scheduled task was enabled.\n\n${SUBJ(d)}\n\n${blk('Task Information', [['Task Name', d.TaskName]])}`,
  4701: d => `A scheduled task was disabled.\n\n${SUBJ(d)}\n\n${blk('Task Information', [['Task Name', d.TaskName]])}`,
  4702: d => `A scheduled task was updated.\n\n${SUBJ(d)}\n\n${blk('Task Information', [['Task Name', d.TaskName]])}`,
  4719: d => `System audit policy was changed.\n\n${SUBJ(d)}\n\n${blk('Audit Policy Change', [['Category', d.Category], ['Subcategory', d.Subcategory], ['Changes', d.Changes]])}`,
  4720: d => `A user account was created.\n\n${SUBJ(d)}\n\n${blk('New Account', [['Security ID', sidName(d.TargetSid) || d.TargetSid], ['Account Name', d.TargetUserName], ['Account Domain', d.TargetDomainName]])}\n\n${blk('Attributes', [['SAM Account Name', d.TargetUserName], ['Display Name', d.DisplayName || '<value not set>'], ['User Principal Name', '-'], ['Home Directory', '<value not set>'], ['Home Drive', '<value not set>'], ['Script Path', '<value not set>'], ['Profile Path', '<value not set>'], ['User Workstations', '<value not set>'], ['Password Last Set', '<never>'], ['Account Expires', '<never>'], ['Primary Group ID', '513'], ['Old UAC Value', '0x0'], ['New UAC Value', '0x15'], ['User Account Control', '\n\t\tAccount Disabled\n\t\t\'Password Not Required\' - Enabled\n\t\t\'Normal Account\' - Enabled'], ['Logon Hours', 'All']])}`,
  4722: d => `A user account was enabled.\n\n${SUBJ(d)}\n\n${blk('Target Account', [['Security ID', sidName(d.TargetSid)], ['Account Name', d.TargetUserName], ['Account Domain', d.TargetDomainName]])}`,
  4723: d => `An attempt was made to change an account's password.\n\n${SUBJ(d)}\n\n${blk('Target Account', [['Security ID', sidName(d.TargetSid)], ['Account Name', d.TargetUserName], ['Account Domain', d.TargetDomainName]])}`,
  4724: d => `An attempt was made to reset an account's password.\n\n${SUBJ(d)}\n\n${blk('Target Account', [['Security ID', sidName(d.TargetSid)], ['Account Name', d.TargetUserName], ['Account Domain', d.TargetDomainName]])}`,
  4725: d => `A user account was disabled.\n\n${SUBJ(d)}\n\n${blk('Target Account', [['Security ID', sidName(d.TargetSid)], ['Account Name', d.TargetUserName], ['Account Domain', d.TargetDomainName]])}`,
  4726: d => `A user account was deleted.\n\n${SUBJ(d)}\n\n${blk('Target Account', [['Security ID', d.TargetSid], ['Account Name', d.TargetUserName], ['Account Domain', d.TargetDomainName]])}`,
  4738: d => `A user account was changed.\n\n${SUBJ(d)}\n\n${blk('Target Account', [['Security ID', sidName(d.TargetSid)], ['Account Name', d.TargetUserName], ['Account Domain', d.TargetDomainName]])}\n\n${blk('Changed Attributes', [['Changed', d.Changed || '-']])}`,
  4740: d => `A user account was locked out.\n\n${SUBJ(d)}\n\n${blk('Account That Was Locked Out', [['Security ID', sidName(d.TargetSid)], ['Account Name', d.TargetUserName]])}\n\n${blk('Additional Information', [['Caller Computer Name', ST.hostname]])}`,
  4767: d => `A user account was unlocked.\n\n${SUBJ(d)}\n\n${blk('Target Account', [['Security ID', sidName(d.TargetSid)], ['Account Name', d.TargetUserName], ['Account Domain', d.TargetDomainName]])}`,
  4781: d => `The name of an account was changed:\n\n${SUBJ(d)}\n\n${blk('Target Account', [['Security ID', sidName(d.TargetSid)], ['Account Domain', d.TargetDomainName], ['Old Account Name', d.OldTargetUserName], ['New Account Name', d.NewTargetUserName]])}`,
  4732: d => `A member was added to a security-enabled local group.\n\n${SUBJ(d)}\n\n${blk('Member', [['Security ID', sidName(d.MemberSid)], ['Account Name', '-']])}\n\n${blk('Group', [['Security ID', `BUILTIN\\${d.TargetUserName}`], ['Group Name', d.TargetUserName], ['Group Domain', 'Builtin']])}`,
  4733: d => `A member was removed from a security-enabled local group.\n\n${SUBJ(d)}\n\n${blk('Member', [['Security ID', sidName(d.MemberSid)], ['Account Name', '-']])}\n\n${blk('Group', [['Security ID', `BUILTIN\\${d.TargetUserName}`], ['Group Name', d.TargetUserName], ['Group Domain', 'Builtin']])}`,
  4739: d => `Domain Policy was changed.\n\nChange Type:\t\t${d.ChangeType} modified\n\n${SUBJ(d)}\n\n${blk('Domain', [['Domain Name', ST.hostname], ['Domain ID', ST.hostname + '\\']])}\n\nChanged Attributes:\n${d.Changes}`,
  4946: d => `A change has been made to Windows Defender Firewall exception list. A rule was added.\n\nProfile Changed:\t${d.Profile}\n\n${blk('Added Rule', [['Rule ID', d.RuleId], ['Rule Name', d.RuleName]])}`,
  4947: d => `A change has been made to Windows Defender Firewall exception list. A rule was modified.\n\nProfile Changed:\t${d.Profile}\n\n${blk('Modified Rule', [['Rule ID', d.RuleId], ['Rule Name', d.RuleName]])}`,
  4948: d => `A change has been made to Windows Defender Firewall exception list. A rule was deleted.\n\nProfile Changed:\t${d.Profile}\n\n${blk('Deleted Rule', [['Rule ID', d.RuleId], ['Rule Name', d.RuleName]])}`,
  4950: d => `A Windows Defender Firewall setting has changed.\n\nChanged Profile:\t${d.Profile}\n\n${blk('New Setting', [['Type', d.SettingType], ['Value', d.SettingValue]])}`,
};
const TS_OP = (n, task) => `"${task}"`;
const OTHER_MSG = {
  'Microsoft-Windows-Eventlog:104': d => `The ${d.Channel} log file was cleared.`,
  'EventLog:6005': () => 'The Event log service was started.',
  'EventLog:6006': () => 'The Event log service was stopped.',
  'EventLog:6008': d => `The previous system shutdown at ${d.time} on ${d.date} was unexpected.`,
  'EventLog:6009': () => `Microsoft (R) Windows (R) 10.00. ${OS.build}  Multiprocessor Free.`,
  'EventLog:6013': d => `The system uptime is ${d.secs} seconds.`,
  'Microsoft-Windows-Kernel-General:12': d => `The operating system started at system time ${d.StartTime}.`,
  'Microsoft-Windows-Kernel-General:13': d => `The operating system is shutting down at system time ${d.StopTime}.`,
  'Microsoft-Windows-Kernel-Power:41': () => 'The system has rebooted without cleanly shutting down first. This error could be caused if the system stopped responding, crashed, or lost power unexpectedly.',
  'Microsoft-Windows-Kernel-Power:109': () => 'The kernel power manager has initiated a shutdown transition.\n\nShutdown Reason: Kernel API',
  'User32:1074': d => `The process ${d.proc} (${ST.hostname}) has initiated the ${d.kind} of computer ${ST.hostname} on behalf of user ${ST.hostname}\\${d.user} for the following reason: ${d.reason || 'Other (Unplanned)'}\n Reason Code: ${d.code || '0x0'}\n Shutdown Type: ${d.kind}\n Comment: ${d.comment || ''}`,
  'Service Control Manager:7036': d => `The ${d.name} service entered the ${d.state} state.`,
  'Service Control Manager:7040': d => `The start type of the ${d.name} service was changed from ${d.from} to ${d.to}.`,
  'Microsoft-Windows-WindowsUpdateClient:19': d => `Installation Successful: Windows successfully installed the following update: ${d.title}`,
  'Microsoft-Windows-WindowsUpdateClient:43': d => `Installation Started: Windows has started installing the following update: ${d.title}`,
  'Microsoft-Windows-WindowsUpdateClient:44': d => `Windows Update started downloading an update.`,
  'Microsoft-Windows-Winlogon:7001': () => 'User Logon Notification for Customer Experience Improvement Program',
  'Microsoft-Windows-Winlogon:7002': () => 'User Logoff Notification for Customer Experience Improvement Program',
  'e1dexpress:27': () => `${HW.nic}\n Network link is disconnected.`,
  'e1dexpress:32': () => `${HW.nic}\n Network link has been established at 1Gbps full duplex.`,
  'Microsoft-Windows-Security-SPP:16384': d => `Successfully scheduled Software Protection service for re-start at ${d.at}. Reason: RulesEngine.`,
  'Microsoft-Windows-Security-SPP:16394': () => 'Offline downlevel migration succeeded.',
  'VSS:8224': () => 'The VSS service is shutting down due to idle timeout.',
  'Desktop Window Manager:9027': () => 'The Desktop Window Manager has registered the session port.',
  'Windows Error Reporting:1001': d => `Fault bucket , type 0\nEvent Name: ${d.ev || 'StoreAgentScanForUpdatesFailure0'}\nResponse: Not available\nCab Id: 0\n\nProblem signature:\nP1: ${d.p1 || 'Update;'}\nP2: 8024500c\nP3: 26100\nP4: 2314\nP5: Windows.Desktop\n\nThese files may be available here:\n\nAnalysis symbol: \nRechecking for solution: 0\nReport Id: ${d.id}\nReport Status: 268435456\nHashed bucket: `,
  'MsiInstaller:11724': d => `Product: ${d.product} -- Removal completed successfully.`,
  'MsiInstaller:1034': d => `Windows Installer removed the product. Product Name: ${d.product}. Product Version: ${d.ver}. Product Language: 1033. Manufacturer: ${d.pub}. Removal success or error status: 0.`,
  'Microsoft-Windows-Servicing:1': d => `Initiating changes for package ${d.kb}. Current state is Absent. Target state is Installed. Client id: UpdateAgentLCU.`,
  'Microsoft-Windows-Servicing:4': d => `A reboot is necessary before package ${d.kb} can be changed to the Installed state.`,
  'Microsoft-Windows-Servicing:2': d => `Package ${d.kb} was successfully changed to the Installed state.`,
  'PowerShell:400': d => `Engine state is changed from None to Available. \n\nDetails: \n\tNewEngineState=Available\n\tPreviousEngineState=None\n\n\tSequenceNumber=13\n\n\tHostName=ConsoleHost\n\tHostVersion=5.1.26100.2161\n\tHostId=${d.host}\n\tHostApplication=C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe\n\tEngineVersion=5.1.26100.2161\n\tRunspaceId=${d.rs}\n\tPipelineId=\n\tCommandName=\n\tCommandType=\n\tScriptName=\n\tCommandPath=\n\tCommandLine=`,
  'PowerShell:403': d => `Engine state is changed from Available to Stopped. \n\nDetails: \n\tNewEngineState=Stopped\n\tPreviousEngineState=Available\n\n\tHostName=ConsoleHost\n\tHostId=${d.host}\n\tHostApplication=C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`,
  'PowerShell:600': d => `Provider "${d.prov}" is Started. \n\nDetails: \n\tProviderName=${d.prov}\n\tNewProviderState=Started\n\n\tSequenceNumber=${d.seq}\n\n\tHostName=ConsoleHost\n\tHostApplication=C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`,
  'Microsoft-Windows-TaskScheduler:106': d => `User "${d.user}"  registered Task Scheduler task "${d.task}"`,
  'Microsoft-Windows-TaskScheduler:140': d => `User "${d.user}"  updated Task Scheduler task "${d.task}"`,
  'Microsoft-Windows-TaskScheduler:141': d => `User "${d.user}"  deleted Task Scheduler task "${d.task}"`,
  'Microsoft-Windows-TaskScheduler:142': d => `User "${d.user}"  disabled Task Scheduler task "${d.task}"`,
  'Microsoft-Windows-TaskScheduler:107': d => `Task Scheduler launched "${d.inst}"  instance of task "${d.task}" due to a time trigger condition.`,
  'Microsoft-Windows-TaskScheduler:110': d => `Task Scheduler launched "${d.inst}"  instance of task "${d.task}"  for user "${d.user}" .`,
  'Microsoft-Windows-TaskScheduler:118': d => `Task Scheduler launched "${d.inst}"  instance of task "${d.task}" due to system startup.`,
  'Microsoft-Windows-TaskScheduler:119': d => `Task Scheduler launched "${d.inst}"  instance of task "${d.task}" due to user "${d.user}" logon.`,
  'Microsoft-Windows-TaskScheduler:100': d => `Task Scheduler started "${d.inst}" instance of the "${d.task}" task for user "${d.user}".`,
  'Microsoft-Windows-TaskScheduler:200': d => `Task Scheduler launched action "${d.action}" in instance "${d.inst}" of task "${d.task}".`,
  'Microsoft-Windows-TaskScheduler:129': d => `Task Scheduler launch task "${d.task}" , instance "${d.action}"  with process ID ${d.pid}.`,
  'Microsoft-Windows-TaskScheduler:201': d => `Task Scheduler successfully completed task "${d.task}" , instance "${d.inst}" , action "${d.action}" with return code ${d.code}.`,
  'Microsoft-Windows-TaskScheduler:102': d => `Task Scheduler successfully finished "${d.inst}" instance of the "${d.task}" task for user "${d.user}".`,
  'Microsoft-Windows-TaskScheduler:101': d => `Task Scheduler failed to start "${d.task}" task for user "${d.user}". Additional Data: Error Value: ${d.err}.`,
  'Microsoft-Windows-TaskScheduler:203': d => `Task Scheduler failed to launch action "${d.action}" in instance "${d.inst}" of task "${d.task}". Additional Data: Error Value: ${d.err}.`,
  'Microsoft-Windows-TaskScheduler:103': d => `Task Scheduler failed to start instance "${d.inst}" of "${d.task}"  task for user "${d.user}" . Additional Data: Error Value: ${d.err}.`,
  'Microsoft-Windows-Kernel-PnP:400': d => `Device ${d.dev} was configured.\n\nDriver Name: ${d.inf}\nClass Guid: ${d.cls}\nDriver Date: 06/21/2006\nDriver Version: 10.0.26100.1\nDriver Provider: Microsoft\nDriver Section: ${d.sect}\nDriver Rank: 0xFF0006\nMatching Device Id: ${d.match}\nOutranked Drivers: \nDevice Updated: false\nParent Device: ${d.parent}`,
  'Microsoft-Windows-Kernel-PnP:410': d => `Device ${d.dev} was started.\n\nDriver Name: ${d.inf}\nClass Guid: ${d.cls}\nService: ${d.svc}\nLower Filters: \nUpper Filters: \nProblem: 0x0\nProblem Status: 0x0`,
  'Microsoft-Windows-Kernel-PnP:420': d => `Device ${d.dev} was deleted.\n\nClass Guid: ${d.cls}`,
  'Microsoft-Windows-Kernel-PnP:430': d => `Device ${d.dev} requires further installation.`,
  'Microsoft-Windows-TerminalServices-LocalSessionManager:21': d => `Remote Desktop Services: Session logon succeeded:\n\nUser: ${ST.hostname}\\${d.user}\nSession ID: ${d.sess}\nSource Network Address: ${d.ip || 'LOCAL'}`,
  'Microsoft-Windows-TerminalServices-LocalSessionManager:22': d => `Remote Desktop Services: Shell start notification received:\n\nUser: ${ST.hostname}\\${d.user}\nSession ID: ${d.sess}\nSource Network Address: ${d.ip || 'LOCAL'}`,
  'Microsoft-Windows-TerminalServices-LocalSessionManager:24': d => `Remote Desktop Services: Session has been disconnected:\n\nUser: ${ST.hostname}\\${d.user}\nSession ID: ${d.sess}\nSource Network Address: ${d.ip || 'LOCAL'}`,
  'Microsoft-Windows-TerminalServices-LocalSessionManager:25': d => `Remote Desktop Services: Session reconnection succeeded:\n\nUser: ${ST.hostname}\\${d.user}\nSession ID: ${d.sess}\nSource Network Address: ${d.ip || 'LOCAL'}`,
  'Microsoft-Windows-TerminalServices-RemoteConnectionManager:261': () => 'Listener RDP-Tcp received a connection',
  'Microsoft-Windows-TerminalServices-RemoteConnectionManager:1149': d => `Remote Desktop Services: User authentication succeeded:\n\nUser: ${d.user}\nDomain: ${d.dom || ''}\nSource Network Address: ${d.ip}`,
  'Microsoft-Windows-TerminalServices-LocalSessionManager:23': d => `Remote Desktop Services: Session logoff succeeded:\n\nUser: ${ST.hostname}\\${d.user}\nSession ID: ${d.sess}`,
};
const OTHER_TASK = { 'Microsoft-Windows-Kernel-Power:41': '(63)', 'Microsoft-Windows-Kernel-General:12': '(1)', 'Microsoft-Windows-Kernel-General:13': '(1)', 'Microsoft-Windows-Winlogon:7001': '(1101)', 'Microsoft-Windows-Winlogon:7002': '(1102)', 'Microsoft-Windows-WindowsUpdateClient:19': 'Windows Update Agent', 'Microsoft-Windows-WindowsUpdateClient:43': 'Windows Update Agent', 'Microsoft-Windows-WindowsUpdateClient:44': 'Windows Update Agent', 'Microsoft-Windows-Eventlog:104': 'Log clear', 'PowerShell:400': 'Engine Lifecycle', 'PowerShell:403': 'Engine Lifecycle', 'PowerShell:600': 'Provider Lifecycle', 'Microsoft-Windows-Servicing:1': '(1)', 'Microsoft-Windows-Servicing:2': '(1)', 'Microsoft-Windows-Servicing:4': '(1)', 'Microsoft-Windows-Kernel-PnP:400': '(223)', 'Microsoft-Windows-Kernel-PnP:410': '(223)', 'Microsoft-Windows-Kernel-PnP:420': '(223)', 'Microsoft-Windows-Kernel-PnP:430': '(223)' };
const TS_TASK = { 106: 'Task registered', 140: 'Task registration updated', 141: 'Task registration deleted', 142: 'Task disabled', 107: 'Task triggered on scheduler', 110: 'Task triggered by user', 118: 'Task triggered by computer startup', 119: 'Task triggered on logon', 100: 'Task Started', 200: 'Action started', 129: 'Created Task Process', 201: 'Action completed', 102: 'Task completed', 101: 'Task Start Failed', 203: 'Action failed to start', 103: 'Action start failed' };
const LSM_TASK = { 21: 'None', 22: 'None', 23: 'None', 24: 'None', 25: 'None' };
function evtTask(e) {
  if (e.src === SEC_SRC || (e.src === 'Microsoft-Windows-Eventlog' && e.id === 1102)) return (SEC_TASK[e.id] || ['None'])[0];
  if (e.src === 'Microsoft-Windows-TaskScheduler') return TS_TASK[e.id] || 'None';
  if (e.src === 'Microsoft-Windows-TerminalServices-LocalSessionManager') return LSM_TASK[e.id] || 'None';
  return OTHER_TASK[e.src + ':' + e.id] || 'None';
}
function evtMessage(e) {
  if (e.src === SEC_SRC || (e.src === 'Microsoft-Windows-Eventlog' && e.id === 1102)) { const f = SEC_MSG[e.id]; return f ? f(e.d) : 'Event ' + e.id; }
  const f = OTHER_MSG[e.src + ':' + e.id];
  return f ? f(e.d) : (e.d && e.d.msg) || `The description for Event ID ${e.id} from source ${e.src} cannot be found.`;
}
function evtLevel(e) { return e.src === SEC_SRC || e.id === 1102 && e.src === 'Microsoft-Windows-Eventlog' ? 'Information' : LVL[e.lvl] || 'Information'; }
function evtKeywords(e) { return e.kw || 'Classic'; }
function evtUser(e) {
  if (e.src === SEC_SRC || e.id === 1102) return 'N/A';
  if (e.u) return e.u === 'S-1-5-18' ? 'SYSTEM' : sidName(e.u);
  return 'N/A';
}
function evtOpcode(e) { return e.src === SEC_SRC ? 'Info' : (e.id === 6005 || e.id === 6006 ? '' : 'Info'); }
function isoTime(ts) { return new Date(ts).toISOString().replace('Z', '0000Z'); }
function evtXml(e, logName) {
  const lines = [];
  const sec = e.src === SEC_SRC;
  const isAudit1102 = e.src === 'Microsoft-Windows-Eventlog' && e.id === 1102;
  const isSecAudit = sec || isAudit1102;
  const kwHex = isSecAudit ? (e.kw === 'Audit Failure' ? '0x8010000000000000' : '0x8020000000000000') : '0x8000000000000000';
  lines.push('<Event xmlns="http://schemas.microsoft.com/win/2004/08/events/event">');
  lines.push('  <System>');
  lines.push(`    <Provider Name="${esc(e.src)}"${sec ? ' Guid="{54849625-5478-4994-a5ba-3e3b0328c30d}"' : ''} />`);
  lines.push(`    <EventID>${e.id}</EventID>`);
  lines.push(`    <Version>${sec && e.id === 4624 ? 3 : 0}</Version>`);
  lines.push(`    <Level>${sec ? 0 : e.lvl}</Level>`);
  lines.push(`    <Task>${isSecAudit ? (SEC_TASK[e.id] || [0, 0])[1] : 0}</Task>`);
  lines.push('    <Opcode>0</Opcode>');
  lines.push(`    <Keywords>${kwHex}</Keywords>`);
  lines.push(`    <TimeCreated SystemTime="${isoTime(e.t)}" />`);
  lines.push(`    <EventRecordID>${e.r}</EventRecordID>`);
  lines.push('    <Correlation />');
  lines.push(`    <Execution ProcessID="${e.pid || 4}" ThreadID="${(e.r * 37) % 9000 + 100}" />`);
  lines.push(`    <Channel>${esc(logName || (isSecAudit ? 'Security' : 'System'))}</Channel>`);
  lines.push(`    <Computer>${esc(ST.hostname)}</Computer>`);
  lines.push(e.u ? `    <Security UserID="${e.u}" />` : '    <Security />');
  lines.push('  </System>');
  lines.push('  <EventData>');
  for (const k in (e.d || {})) lines.push(`    <Data Name="${esc(k)}">${esc(String(e.d[k]).replace(/\n\t+/g, ' '))}</Data>`);
  lines.push('  </EventData>');
  lines.push('</Event>');
  return lines.join('\n');
}
function clearLog(name, user) {
  const L = logMeta(name);
  ST.logs[L.name] = [];
  if (L.name === 'Security') addEvent('Security', { id: 1102, src: 'Microsoft-Windows-Eventlog', lvl: 4, kw: 'Audit Success', d: subjUser(user), pid: RT.eventlogPid || 1484 });
  else sysEvent('System', 'Microsoft-Windows-Eventlog', 104, 4, { Channel: L.name, SubjectUserName: user, SubjectDomainName: ST.hostname }, { u: userSid(user) });
  saveState(); bus.emit('events', L.name);
}
function logSizeBytes(name) { return 69632 + (ST.logs[name] || []).length * 1100; }
// keep the winevt\Logs folder in step with the logs
function syncEvtxFiles() {
  const dir = getNode('C:\\Windows\\System32\\winevt\\Logs');
  if (!dir) return;
  for (const L of LOGS) dir.c[lc(L.file)] = Object.assign(dir.c[lc(L.file)] || { n: L.file, ct: ST.installedAt }, { s: logSizeBytes(L.name), mt: Date.now(), lockedFile: true });
}
