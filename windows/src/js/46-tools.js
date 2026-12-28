// ---------- forensic traces and admin tools: Mark of the Web, Prefetch, PowerShell history, AUDITPOL, NETSH ----------

// ===== Mark of the Web: the Zone.Identifier alternate data stream on downloaded files =====
const ZONE_NAMES = { 0: 'Local machine', 1: 'Local intranet', 2: 'Trusted sites', 3: 'Internet', 4: 'Restricted sites' };
function zoneText(zoneId, host, referrer) {
  return `[ZoneTransfer]\r\nZoneId=${zoneId}\r\n` + (referrer ? `ReferrerUrl=${referrer}\r\n` : '') + (host ? `HostUrl=${host}\r\n` : '');
}
// ZoneId from the Zone.Identifier stream (0 when the file has none)
function zoneOf(n) {
  const t = n && n.ads && n.ads['Zone.Identifier'];
  const m = t && t.match(/ZoneId=(\d)/);
  return m ? +m[1] : 0;
}
const streamSize = t => new Blob([t]).size;
// where the lab's downloads came from (used when the stream is first created)
const MOTW_SRC = {
  'vlc-3.0.21-win64.exe': ['https://get.videolan.org/vlc/3.0.21/win64/vlc-3.0.21-win64.exe', 'https://www.videolan.org/'],
  '7z2408-x64.exe': ['https://www.7-zip.org/a/7z2408-x64.exe', 'https://www.7-zip.org/download.html'],
  'ubuntu-24.04.1-desktop-amd64.iso': ['https://releases.ubuntu.com/24.04.1/ubuntu-24.04.1-desktop-amd64.iso', 'https://ubuntu.com/download/desktop'],
  'report-2026.pdf': ['https://mail.example.com/attachments/7731/report-2026.pdf', 'https://mail.example.com/'],
};
// turn the old "zone: 3" marker into a real Zone.Identifier stream (new and saved machines)
function migrateMotw(node) {
  (function walkAll(n) {
    if (n.d) { for (const k in n.c) walkAll(n.c[k]); return; }
    if (n.zone && !(n.ads && n.ads['Zone.Identifier'])) {
      const src = MOTW_SRC[lc(n.n)] || [];
      n.ads = Object.assign({}, n.ads, { 'Zone.Identifier': zoneText(n.zone, src[0], src[1]) });
    }
    delete n.zone;
  })(node);
}
// Unblock-File / the "Unblock" box in Properties: remove the stream
function unblockFile(path, tok) {
  const w = walk(path);
  if (!w || w.node.d) throw E_NOTFOUND(path);
  if (!(allowedMask(w.chain, tok, w.drive) & A.W)) throw E_DENIED();
  if (w.node.ads) { delete w.node.ads['Zone.Identifier']; if (!Object.keys(w.node.ads).length) delete w.node.ads; }
  fsChanged();
}

// ===== Prefetch: C:\Windows\Prefetch\NAME.EXE-XXXXXXXX.pf, written when a program runs =====
function pfHash(path) {   // stand-in for Windows' path hash: 8 hex digits from the full path
  let h = 0x811c9dc5;
  for (const ch of lc(path)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return hex(h, 8).toUpperCase();
}
function prefetchRun(path, t) {
  const dir = ST.fs.c.windows && ST.fs.c.windows.c.prefetch;
  if (!dir || !path || !/\.(exe|com)$/i.test(path)) return;
  t = t || Date.now();
  const name = baseName(path).toUpperCase() + '-' + pfHash(path) + '.pf';
  const k = lc(name), n = dir.c[k];
  if (n) { n.mt = t; n.rc = (n.rc || 1) + 1; n.s = Math.min(n.s + 600, 120000); }
  else dir.c[k] = F(name, 4000 + (pfHash(path).charCodeAt(0) * 211) % 40000, { ct: t, mt: t, rc: 1, pfPath: path });
  dir.mt = t;
  saveState();
}
// programs the machine "ran" during its first two weeks
function seedPrefetch() {
  const dir = ST.fs.c.windows && ST.fs.c.windows.c.prefetch;
  if (!dir || Object.keys(dir.c).length) return;
  const t0 = ST.installedAt || Date.now() - 14 * 86400000, span = Math.max(3600000, Date.now() - t0);
  const runs = ['C:\\Windows\\explorer.exe', 'C:\\Windows\\System32\\notepad.exe', 'C:\\Windows\\System32\\cmd.exe', 'C:\\Windows\\System32\\Taskmgr.exe',
    'C:\\Windows\\System32\\svchost.exe', 'C:\\Windows\\System32\\conhost.exe', 'C:\\Windows\\System32\\RuntimeBroker.exe', 'C:\\Windows\\System32\\ipconfig.exe', 'C:\\Windows\\System32\\PING.EXE',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', 'C:\\Windows\\System32\\SearchIndexer.exe', 'C:\\Windows\\System32\\mmc.exe'];
  runs.forEach((p, i) => { const t = t0 + Math.floor(span * (0.2 + 0.05 * i)); prefetchRun(p, t - 86400000); prefetchRun(p, t); });
}

// ===== PowerShell (PSReadLine) history file =====
function psHistoryPath(user) { return `C:\\Users\\${user}\\AppData\\Roaming\\Microsoft\\Windows\\PowerShell\\PSReadLine\\ConsoleHost_history.txt`; }
function ensureDirs(path) {   // creates missing folders (no permission checks: Windows itself writes these)
  const parts = path.split('\\').filter(Boolean);
  let n = ST.fs;
  for (const p of parts.slice(1)) { if (!n.c[lc(p)]) n.c[lc(p)] = D(p, [], { ct: Date.now(), mt: Date.now() }); n = n.c[lc(p)]; }
  return n;
}
function psHistoryAdd(user, line) {
  if (!line.trim() || !userByName(user)) return;
  const p = psHistoryPath(user);
  const dir = ensureDirs(parentPath(p));
  const k = 'consolehost_history.txt';
  const f = dir.c[k] || (dir.c[k] = F('ConsoleHost_history.txt', 0, { text: '', ct: Date.now(), mt: Date.now() }));
  f.text = (f.text || '') + line + '\r\n'; f.mt = Date.now(); delete f.s;
  fsChanged();
}
function seedPsHistory() {
  const mu = ST.fs.c.users && ST.fs.c.users.c[lc(MASTER)];
  if (!mu || getNode(psHistoryPath(MASTER))) return;
  for (const l of ['Get-Process', 'Get-Service | Where-Object Status -eq Running', 'ipconfig /all', 'Get-LocalUser', 'Get-WinEvent -LogName Security -MaxEvents 20', 'Test-NetConnection google.com -Port 443', 'Get-ChildItem C:\\Users\\Master\\Downloads'])
    psHistoryAdd(MASTER, l);
}
PSC['get-psreadlineoption'] = T => [PSO('PSConsoleReadLineOptions', { EditMode: 'Windows', HistoryNoDuplicates: true, HistorySavePath: psHistoryPath(T.user), HistorySaveStyle: 'SaveIncrementally', MaximumHistoryCount: 4096, PredictionSource: 'History', BellStyle: 'Audible' }, null, ['EditMode', 'HistoryNoDuplicates', 'HistorySavePath', 'HistorySaveStyle', 'MaximumHistoryCount', 'PredictionSource', 'BellStyle'])];

// ===== AUDITPOL =====
const AUDIT_CATS = [
  ['system', 'System', ['Security State Change', 'Security System Extension', 'System Integrity', 'IPsec Driver', 'Other System Events']],
  ['logon', 'Logon/Logoff', ['Logon', 'Logoff', 'Account Lockout', 'IPsec Main Mode', 'IPsec Quick Mode', 'IPsec Extended Mode', 'Special Logon', 'Other Logon/Logoff Events', 'Network Policy Server', 'User / Device Claims', 'Group Membership']],
  ['objectAccess', 'Object Access', ['File System', 'Registry', 'Kernel Object', 'SAM', 'Certification Services', 'Application Generated', 'Handle Manipulation', 'File Share', 'Filtering Platform Packet Drop', 'Filtering Platform Connection', 'Other Object Access Events', 'Detailed File Share', 'Removable Storage', 'Central Policy Staging']],
  ['privilegeUse', 'Privilege Use', ['Non Sensitive Privilege Use', 'Other Privilege Use Events', 'Sensitive Privilege Use']],
  ['processTracking', 'Detailed Tracking', ['Process Creation', 'Process Termination', 'DPAPI Activity', 'RPC Events', 'Plug and Play Events', 'Token Right Adjusted Events']],
  ['policyChange', 'Policy Change', ['Audit Policy Change', 'Authentication Policy Change', 'Authorization Policy Change', 'MPSSVC Rule-Level Policy Change', 'Filtering Platform Policy Change', 'Other Policy Change Events']],
  ['accountMgmt', 'Account Management', ['Computer Account Management', 'Security Group Management', 'Distribution Group Management', 'Application Group Management', 'Other Account Management Events', 'User Account Management']],
  ['dsAccess', 'DS Access', ['Directory Service Access', 'Directory Service Changes', 'Directory Service Replication', 'Detailed Directory Service Replication']],
  ['accountLogon', 'Account Logon', ['Kerberos Service Ticket Operations', 'Other Account Logon Events', 'Kerberos Authentication Service', 'Credential Validation']],
];
const auditpolText = v => v.includes('S') && v.includes('F') ? 'Success and Failure' : v.includes('S') ? 'Success' : v.includes('F') ? 'Failure' : 'No Auditing';
// switches like /get /category:"Logon/Logoff" /success:enable
function slashArgs(rest) {
  const o = {}, re = /\/([a-z]+)(?::("([^"]*)"|[^\s/][^\s]*|))?/gi;
  let m; while ((m = re.exec(rest))) o[lc(m[1])] = m[3] !== undefined ? m[3] : (m[2] || '');
  return o;
}
function auditFind(name) {
  const n = lc(String(name || '').trim());
  for (const [key, cat, subs] of AUDIT_CATS) {
    if (lc(cat) === n) return { key, cat, subs };
    const s = subs.find(x => lc(x) === n);
    if (s) return { key, cat, subs: [s], sub: true };
  }
  return null;
}
CMDS.auditpol = (T, a, io, rest) => {
  const o = slashArgs(rest || '');
  if (!('get' in o) && !('set' in o) && !('list' in o)) return io.print(CMD_USAGE.auditpol);
  if (!T.elevated) return io.print('Error 0x00000522 occurred:\nA required privilege is not held by the client.');
  const cats = v => v === '*' || v === '' ? AUDIT_CATS.map(([key, cat, subs]) => ({ key, cat, subs })) : String(v).split(',').map(auditFind);
  if ('list' in o) {
    if ('subcategory' in o) return io.print('Category/Subcategory\n' + AUDIT_CATS.map(([, cat, subs]) => cat + '\n' + subs.map(s => '  ' + s).join('\n')).join('\n'));
    return io.print('Category/Subcategory\n' + AUDIT_CATS.map(([, cat]) => cat).join('\n'));
  }
  if ('get' in o) {
    const sel = 'subcategory' in o ? cats(o.subcategory) : cats('category' in o ? o.category : '*');
    if (sel.some(x => !x)) return io.print('Error 0x00000057 occurred:\nThe parameter is incorrect.');
    const lines = ['System audit policy', 'Category/Subcategory'.padEnd(42) + 'Setting'];
    for (const c of sel) { lines.push(c.cat); for (const s of c.subs) lines.push(('  ' + s).padEnd(42) + auditpolText(ST.cfg.audit[c.key] || '')); }
    return io.print(lines.join('\n'));
  }
  // /set
  const target = 'subcategory' in o ? auditFind(o.subcategory) : 'category' in o ? auditFind(o.category) : null;
  if (!target || (!('success' in o) && !('failure' in o))) return io.print('Error 0x00000057 occurred:\nThe parameter is incorrect.');
  let v = ST.cfg.audit[target.key] || '';
  const flag = (x, c) => { if (x === undefined) return; v = v.replace(c, ''); if (lc(x) === 'enable') v += c; };
  flag(o.success, 'S'); flag(o.failure, 'F');
  setAuditPolicy(target.key, (v.includes('S') ? 'S' : '') + (v.includes('F') ? 'F' : ''));
  io.print('The command was successfully executed.');
};

// ===== NETSH =====
// details of the built-in rules (others: program rules or rules added with "add rule")
const FW_DETAIL = {
  'Remote Desktop': { proto: 'TCP', port: '3389' }, 'File and Printer Sharing': { proto: 'TCP', port: '445' }, 'Remote Assistance': { proto: 'TCP', port: 'Any' },
  'Network Discovery': { proto: 'UDP', port: '3702' }, 'Windows Remote Management': { proto: 'TCP', port: '5985' }, 'Core Networking': { proto: 'ICMPv6', port: 'Any' },
  'Cast to Device functionality': { proto: 'UDP', port: 'Any' }, 'Delivery Optimization': { proto: 'TCP', port: '7680' },
  'Microsoft Edge': { proto: 'Any', port: 'Any', program: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe' }, 'VLC media player': { proto: 'Any', port: 'Any', program: 'C:\\Program Files\\VideoLAN\\VLC\\vlc.exe' },
};
// split a netsh line into words (quotes kept together) and key=value pairs
function netshParse(rest) {
  const words = [], kv = {};
  const re = /([a-z]+)=("([^"]*)"|\S*)|"([^"]*)"|(\S+)/gi;
  let m; while ((m = re.exec(rest))) { if (m[1]) kv[lc(m[1])] = m[3] !== undefined ? m[3] : m[2]; else words.push(m[4] !== undefined ? m[4] : m[5]); }
  return { words: words.map(lc), raw: words, kv };
}
function fwRuleView(group) {
  const d = (ST.cfg.fw.custom && ST.cfg.fw.custom[group]) || FW_DETAIL[group] || { proto: 'Any', port: 'Any' };
  const name = (FW_RULES[group] || [0, group])[1];
  const L = (k, v) => (k + ':').padEnd(38) + v;
  return ['', L('Rule Name', name), '-'.repeat(70), L('Enabled', ST.cfg.fw.rules[group] ? 'Yes' : 'No'), L('Direction', d.dir === 'out' ? 'Out' : 'In'), L('Profiles', 'Domain,Private,Public'),
    L('Grouping', d.custom ? '' : group), L('LocalIP', 'Any'), L('RemoteIP', 'Any'), L('Protocol', d.proto), d.proto === 'TCP' || d.proto === 'UDP' ? L('LocalPort', d.port) : null,
    d.proto === 'TCP' || d.proto === 'UDP' ? L('RemotePort', 'Any') : null, d.program ? L('Program', d.program) : null, L('Edge traversal', 'No'), L('Action', d.action === 'block' ? 'Block' : 'Allow')].filter(x => x !== null).join('\n');
}
function fwFindRules(name) {
  const n = lc(name || '');
  const all = Object.keys(ST.cfg.fw.rules);
  if (n === 'all') return all;
  return all.filter(g => lc(g) === n || lc((FW_RULES[g] || [0, ''])[1]) === n);
}
CMDS.netsh = (T, a, io, rest) => {
  const { words, raw, kv } = netshParse(rest || '');
  const need = () => { if (!T.elevated) { io.print('The requested operation requires elevation (Run as administrator).'); return false; } return true; };
  const w = words.join(' ');
  if (!words.length || words[0] === '/?' || words[0] === '?' || words[0] === 'help') return io.print(CMD_USAGE.netsh);
  // --- advfirewall ---
  if (words[0] === 'advfirewall') {
    if (/^advfirewall show (allprofiles|currentprofile|privateprofile|publicprofile|domainprofile)/.test(w)) {
      const which = words[2];
      const profs = which === 'allprofiles' ? ['Domain', 'Private', 'Public'] : which === 'currentprofile' ? ['Private'] : [which.replace('profile', '').replace(/^./, c => c.toUpperCase())];
      const st = p => p === 'Private' ? ST.cfg.fw.private : p === 'Public' ? ST.cfg.fw.public : true;
      const L = (k, v) => k.padEnd(38) + v;
      const out = [];
      for (const p of profs) out.push('', `${p} Profile Settings:`, '-'.repeat(70), L('State', st(p) ? 'ON' : 'OFF'), L('Firewall Policy', 'BlockInbound,AllowOutbound'), L('LocalFirewallRules', 'N/A (GPO-store only)'), L('InboundUserNotification', 'Enable'), L('RemoteManagement', 'Disable'), L('UnicastResponseToMulticast', 'Enable'), '', 'Logging:', L('LogAllowedConnections', fwLogCfg().allowed ? 'Enable' : 'Disable'), L('LogDroppedConnections', fwLogCfg().dropped ? 'Enable' : 'Disable'), L('FileName', '%systemroot%\\system32\\LogFiles\\Firewall\\pfirewall.log'), L('MaxFileSize', '4096'));
      return io.print(out.join('\n') + '\nOk.');
    }
    if (/^advfirewall set (allprofiles|currentprofile|privateprofile|publicprofile) state (on|off)$/.test(w)) {
      if (!need()) return;
      const on = words[4] === 'on', which = words[2];
      if (which !== 'publicprofile') setFwProfile('private', on);
      if (which === 'allprofiles' || which === 'publicprofile') setFwProfile('public', on);
      return io.print('Ok.');
    }
    if (/^advfirewall firewall show rule/.test(w)) {
      const list = fwFindRules(kv.name);
      if (!kv.name) return io.print('The syntax supplied for this command is not valid. Check help for the correct syntax.\n\nUsage: show rule name=<string>|all [dir=in|out] [verbose]');
      if (!list.length) return io.print('No rules match the specified criteria.');
      return io.print(list.map(fwRuleView).join('\n') + '\nOk.');
    }
    if (/^advfirewall firewall set rule/.test(w)) {
      if (!need()) return;
      const sel = kv.group ? Object.keys(ST.cfg.fw.rules).filter(g => lc(g) === lc(kv.group)) : fwFindRules(kv.name);
      if (!sel.length) return io.print('No rules match the specified criteria.');
      if (!('enable' in kv)) return io.print('The syntax supplied for this command is not valid. Check help for the correct syntax.\n\nUsage: set rule group=<string> | name=<string> new enable=yes|no');
      for (const g of sel) setFwRule(g, lc(kv.enable) === 'yes');
      return io.print(`\nUpdated ${sel.length} rule(s).\nOk.`);
    }
    if (/^advfirewall firewall add rule/.test(w)) {
      if (!need()) return;
      if (!kv.name || !kv.dir || !kv.action) return io.print('The syntax supplied for this command is not valid. Check help for the correct syntax.\n\nUsage: add rule name=<string> dir=in|out action=allow|block [protocol=TCP|UDP|any] [localport=<port>] [program=<path>]');
      ST.cfg.fw.custom = ST.cfg.fw.custom || {};
      ST.cfg.fw.custom[kv.name] = { custom: true, dir: lc(kv.dir), action: lc(kv.action), proto: (kv.protocol || 'Any').toUpperCase().replace('ANY', 'Any'), port: kv.localport || 'Any', program: kv.program || '' };
      setFwRule(kv.name, lc(kv.enable || 'yes') === 'yes');
      return io.print('Ok.');
    }
    if (/^advfirewall firewall delete rule/.test(w)) {
      if (!need()) return;
      const sel = fwFindRules(kv.name);
      if (!sel.length) return io.print('\nNo rules match the specified criteria.');
      for (const g of sel) { removeFwRule(g); if (ST.cfg.fw.custom) delete ST.cfg.fw.custom[g]; }
      return io.print(`\nDeleted ${sel.length} rule(s).\nOk.`);
    }
    return io.print(CMD_USAGE.netsh);
  }
  // --- interface ---
  if (words[0] === 'interface' || words[0] === 'int') {
    const n = netIf();
    if (/^(interface|int) show interface/.test(w)) {
      return io.print(`\nAdmin State    State          Type             Interface Name\n${'-'.repeat(73)}\n${(n.up ? 'Enabled' : 'Disabled').padEnd(15)}${(n.up ? 'Connected' : 'Disconnected').padEnd(15)}${'Dedicated'.padEnd(17)}Ethernet\n`);
    }
    if (/^(interface|int) (ip|ipv4) show (config|addresses)/.test(w)) {
      const L = (k, v) => ('    ' + k).padEnd(42) + v;
      const pre = n.hasIp ? (() => { const m = n.mask.split('.').map(Number); const ip = n.ip.split('.').map(Number); return ip.map((x, i) => x & m[i]).join('.') + '/' + maskBits(n.mask); })() : '';
      const eth = n.hasIp ? [L('DHCP enabled:', n.dhcp ? 'Yes' : 'No'), L('IP Address:', n.ip), L('Subnet Prefix:', `${pre} (mask ${n.mask})`), n.gw ? L('Default Gateway:', n.gw) : null, n.gw ? L('Gateway Metric:', '0') : null, L('InterfaceMetric:', '25'),
        L(n.dhcp && !ST.net.dnsManual ? 'DNS servers configured through DHCP:' : 'Statically Configured DNS Servers:', n.dns.join('\n' + ' '.repeat(42)) || 'None'), L('Register with which suffix:', 'Primary only'), L('WINS servers configured through DHCP:', 'None')]
        : [L('DHCP enabled:', n.dhcp ? 'Yes' : 'No'), L('InterfaceMetric:', '25'), L('DNS servers configured through DHCP:', 'None')];
      return io.print(`\nConfiguration for interface "Ethernet"\n${eth.filter(Boolean).join('\n')}\n\nConfiguration for interface "Loopback Pseudo-Interface 1"\n${[L('DHCP enabled:', 'No'), L('IP Address:', '127.0.0.1'), L('Subnet Prefix:', '127.0.0.0/8 (mask 255.0.0.0)'), L('InterfaceMetric:', '75'), L('Statically Configured DNS Servers:', 'None'), L('Register with which suffix:', 'None'), L('Statically Configured WINS Servers:', 'None')].join('\n')}\n`);
    }
    if (/^(interface|int) (ip|ipv4) set address/.test(w)) {
      if (!need()) return;
      const pos = raw.slice(4);   // [name] static ip mask [gw]  |  [name] dhcp
      const iface = kv.name || pos.shift();
      if (!iface || lc(iface) !== 'ethernet') return io.print('The filename, directory name, or volume label syntax is incorrect.');
      const mode = lc(kv.source || pos.shift() || '');
      try {
        if (mode === 'dhcp') setIpConfig({ dhcp: true });
        else if (mode === 'static') setIpConfig({ ip: kv.address || pos[0], mask: kv.mask || pos[1], gw: kv.gateway || pos[2] || '', dns: ST.net.dns });
        else return io.print('The syntax supplied for this command is not valid. Check help for the correct syntax.\n\nUsage: set address name=Ethernet source=dhcp|static address=<IP> mask=<mask> gateway=<IP>');
      } catch (e) { return io.print(e.message); }
      return;
    }
    if (/^(interface|int) (ip|ipv4) set dns(servers)?/.test(w)) {
      if (!need()) return;
      const pos = raw.slice(4);
      const iface = kv.name || pos.shift();
      if (!iface || lc(iface) !== 'ethernet') return io.print('The filename, directory name, or volume label syntax is incorrect.');
      const mode = lc(kv.source || pos.shift() || '');
      if (mode === 'dhcp') { ST.net.dnsManual = null; setDnsServers([ROUTER]); return; }
      const ip = kv.address || pos[0];
      if (mode !== 'static' || !isIp(ip || '')) return io.print('The syntax supplied for this command is not valid. Check help for the correct syntax.\n\nUsage: set dns name=Ethernet source=dhcp|static address=<IP>');
      ST.net.dnsManual = [ip]; setDnsServers([ip]);
      return;
    }
    return io.print(CMD_USAGE.netsh);
  }
  if (words[0] === 'wlan') return io.print('There is no wireless interface on the system.');
  io.print(`The following command was not found: ${raw.join(' ')}.`);
};

// ===== PowerShell: Get-Item [-Stream], Get-Content -Stream, Unblock-File =====
ALIAS.gi = 'get-item';
PSC['get-item'] = (T, a) => {
  const p = psResolve(T, a.get('path', 'literalpath') || a.pos[0] || '.');
  const n = getNode(p);
  if (!n || isRegPath(p)) {
    if (isRegPath(p)) return PSC['get-childitem'](T, a);
    throw psFail(`Cannot find path '${p}' because it does not exist.`, `ObjectNotFound: (${p}:String) [Get-Item], ItemNotFoundException`, 'PathNotFound,Microsoft.PowerShell.Commands.GetItemCommand');
  }
  const stream = a.get('stream');
  if (stream === undefined) {
    if (p.length <= 3) return [PSO('DirectoryInfo', { Name: p, FullName: p, Mode: 'd--hs-', LastWriteTime: fmtDT(n.mt, 'xp') }, ['Mode', 'LastWriteTime', 'Name'])];
    const parent = PSC['get-childitem'](T, psArgs([`"${parentPath(p)}"`, '-Force']));
    return parent.filter(o => lc(o.Name) === lc(n.n));
  }
  if (n.d) return [];
  try { fsRead(p, T.tok()); } catch (e) { throw psFail(`Access to the path '${p}' is denied.`, 'PermissionDenied', 'GetItemUnauthorizedAccessError'); }
  const want = String(psVal(stream, T));
  const all = [[':$DATA', fileSize(n)]].concat(Object.keys(n.ads || {}).map(k => [k, streamSize(n.ads[k])]));
  const pick = want === '*' ? all : all.filter(([k]) => lc(k) === lc(want));
  if (!pick.length) throw psFail(`Could not open the alternate data stream '${want}' of the file '${p}'.`, `ObjectNotFound: (${p}:String) [Get-Item], FileNotFoundException`, 'AlternateDataStreamNotFound,Microsoft.PowerShell.Commands.GetItemCommand');
  return pick.map(([k, len]) => PSO('AlternateStreamData', { PSPath: `Microsoft.PowerShell.Core\\FileSystem::${canonical(p)}:${k === ':$DATA' ? ':$DATA' : k}`, PSChildName: `${n.n}:${k === ':$DATA' ? ':$DATA' : k}`, FileName: canonical(p), Stream: k, Length: len }, null, ['PSPath', 'PSChildName', 'FileName', 'Stream', 'Length']));
};
{
  const plainGetContent = PSC['get-content'];
  PSC['get-content'] = (T, a, ...rest) => {
    const stream = a.get('stream');
    if (stream === undefined) return plainGetContent(T, a, ...rest);
    const p = psResolve(T, a.get('path', 'literalpath') || a.pos[0]);
    const n = getNode(p);
    if (!n) throw psFail(`Cannot find path '${p}' because it does not exist.`, `ObjectNotFound: (${p}:String) [Get-Content], ItemNotFoundException`, 'PathNotFound,Microsoft.PowerShell.Commands.GetContentCommand');
    try { fsRead(p, T.tok()); } catch (e) { throw psFail(`Access to the path '${p}' is denied.`, 'PermissionDenied', 'GetContentReaderUnauthorizedAccessError'); }
    const s = String(psVal(stream, T));
    const key = Object.keys(n.ads || {}).find(k => lc(k) === lc(s));
    if (!key) throw psFail(`Could not open the alternate data stream '${s}' of the file '${p}'.`, `ObjectNotFound: (${p}:String) [Get-Content], FileNotFoundException`, 'GetContentReaderFileNotFoundError,Microsoft.PowerShell.Commands.GetContentCommand');
    return n.ads[key].replace(/\r?\n$/, '').split(/\r?\n/);
  };
}
PSC['unblock-file'] = (T, a, input) => {
  const raw = a.get('path', 'literalpath') || a.pos[0];
  const paths = raw != null ? [psResolve(T, psVal(raw, T))] : (input || []).map(x => x && typeof x === 'object' ? x.FullName : psResolve(T, String(x))).filter(Boolean);
  for (const p of paths) {
    try { unblockFile(p, T.tok()); }
    catch (e) { throw psFail(e.code === 'EACCES' ? `Access to the path '${p}' is denied.` : `Cannot find path '${p}' because it does not exist.`, e.code === 'EACCES' ? 'PermissionDenied' : 'ObjectNotFound', 'Unblock-File'); }
  }
};
