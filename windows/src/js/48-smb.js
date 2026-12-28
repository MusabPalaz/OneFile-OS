// ---------- SMB file sharing ----------
// 1) folders shared by WINLAB-PC (net share, New-SmbShare, Properties > Sharing) -> events 5142/5143/5144
// 2) the student's laptop connects to \\WINLAB-PC\share -> 4624 type 3, 5140, 5145, net session, port 445
// 3) WINLAB-PC maps shares of the office NAS (net view, net use Z:, Map network drive) -> 4648, HKCU\Network

const SHARE_RIGHTS = { R: A.RX, C: A.M, F: A.F };
const SHARE_LABEL = { R: 'Read', C: 'Change', F: 'Full Control' };
const BS2 = '\\\\';   // the two backslashes at the start of a UNC path
const smbErr = (msg, code) => Object.assign(new Error(msg), { code });

// ===== shares on WINLAB-PC =====
function adminShares() {
  return [{ name: 'C$', path: 'C:\\', remark: 'Default share', admin: true }, { name: 'IPC$', path: '', remark: 'Remote IPC', admin: true, ipc: true }, { name: 'ADMIN$', path: 'C:\\Windows', remark: 'Remote Admin', admin: true }];
}
function allShares() { return adminShares().concat(ST.shares || []); }
function shareByName(n) { return allShares().find(s => lc(s.name) === lc(n)); }
function shareOfPath(path) { return (ST.shares || []).filter(s => lc(s.path) === lc(canonical(path))); }
// share permission (Read / Change / Full Control) granted to a token; admin shares: Administrators only
function shareMask(s, tok) {
  if (s.admin) return tok.sids.has('Administrators') ? A.F : 0;
  let m = 0;
  for (const p of s.perms || []) if (tok.sids.has(p.p)) m |= SHARE_RIGHTS[p.a] || 0;
  return m;
}
const sidAbbr = p => p === 'Everyone' ? 'WD' : p === 'Administrators' ? 'BA' : p === 'Users' ? 'BU' : p === 'Authenticated Users' ? 'AU' : userSid(p);
const shareSd = s => 'O:BAG:SYD:' + (s.perms || []).map(p => `(A;;${p.a === 'F' ? 'FA' : p.a === 'C' ? '0x1301bf' : '0x1200a9'};;;${sidAbbr(p.p)})`).join('');
function shareEvent(id, s, extra) {
  secEvent(id, Object.assign(subjUser(), { ObjectType: 'Directory', ShareName: BS2 + '*\\' + s.name, ShareLocalPath: s.path ? '\\??\\' + s.path : '' }, extra || {}));
}
// HKLM\SYSTEM\CurrentControlSet\Services\LanmanServer\Shares (where Windows keeps the shares)
function smbRegSync() {
  const key = 'HKLM\\SYSTEM\\ControlSet001\\Services\\LanmanServer\\Shares';
  regPut(key);
  const k = regKey(key);
  if (k) for (const n in k.v) delete k.v[n];
  for (const s of ST.shares || []) regPut(key, s.name, MU, ['CSCFlags=0', 'MaxUses=4294967295', 'Path=' + s.path, 'Permissions=0', 'Remark=' + (s.remark || ''), 'ShareName=' + s.name, 'Type=0']);
}
function parsePerms(list) {   // ['Everyone,READ', 'ayse,FULL'] -> [{p, a}]
  const out = [];
  for (const g of list) {
    const [who, what] = g.split(',').map(x => (x || '').trim());
    const a = { read: 'R', r: 'R', change: 'C', c: 'C', full: 'F', f: 'F' }[lc(what || '')];
    if (!who || !a) throw smbErr('The syntax of this command is incorrect.', 'syntax');
    const p = lc(who) === 'everyone' ? 'Everyone' : groupByName(who) ? groupByName(who).name : userByName(who) ? userByName(who).name : null;
    if (!p) throw smbErr(`No mapping between account names and security IDs was done.\n\nAccount: ${who}`, 'account');
    out.push({ p, a });
  }
  return out;
}
function createShare(name, path, perms, remark, tok) {
  if (!tok.elevated) throw smbErr('Access is denied.', 5);
  name = String(name || '').trim();
  if (!name || name.length > 80 || /[\\/[\]:|<>+=;,?*"]/.test(name)) throw smbErr('The share name entered may not be accessible from some MS-DOS workstations.', 'name');
  if (shareByName(name)) throw smbErr('The name has already been shared.', 2118);
  const w = walk(normPath(path, 'C:\\'));
  if (!w || !w.node.d || w.drive.kind !== 'local') throw smbErr('The device or directory does not exist.', 2116);
  const s = { name, path: canonical(normPath(path, 'C:\\')), remark: remark || '', perms: perms && perms.length ? perms : [{ p: 'Everyone', a: 'R' }], t: Date.now() };
  (ST.shares = ST.shares || []).push(s);
  shareEvent(5142, s);
  smbRegSync(); fsChanged(); bus.emit('shares');
  return s;
}
function updateShare(name, o, tok) {
  if (!tok.elevated) throw smbErr('Access is denied.', 5);
  const s = (ST.shares || []).find(x => lc(x.name) === lc(name));
  if (!s) throw smbErr('This shared resource does not exist.', 2310);
  const oldSd = shareSd(s), oldRemark = s.remark;
  if (o.perms) s.perms = o.perms;
  if (o.remark !== undefined) s.remark = o.remark;
  shareEvent(5143, s, { OldRemark: oldRemark || 'N/A', NewRemark: s.remark || 'N/A', OldSD: oldSd, NewSD: shareSd(s) });
  smbRegSync(); bus.emit('shares');
}
function deleteShare(name, tok) {
  if (!tok.elevated) throw smbErr('Access is denied.', 5);
  const s = (ST.shares || []).find(x => lc(x.name) === lc(name));
  if (!s) throw smbErr(shareByName(name) ? 'Windows Lab: the default administrative shares (C$, ADMIN$, IPC$) stay in the lab.' : 'This shared resource does not exist.', 2310);
  ST.shares = ST.shares.filter(x => x !== s);
  for (const sess of RT.smbIn ? [RT.smbIn] : []) sess.trees.delete(lc(s.name));
  shareEvent(5144, s);
  smbRegSync(); fsChanged(); bus.emit('shares');
}

// ===== network logon tokens (inbound SMB) =====
// local admin accounts get a filtered token over the network (UAC remote restrictions),
// unless it is the built-in Administrator or LocalAccountTokenFilterPolicy = 1
function latfp() {
  const v = regValues(regKey('HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System')).find(x => lc(x.n) === 'localaccounttokenfilterpolicy');
  return !!v && +v.d === 1;
}
function netToken(user) {
  const u = userByName(user), groups = groupsOf(u.name);
  const full = groups.includes('Administrators') && (u.rid === 500 || latfp());
  const sids = new Set([u.name, 'Everyone', 'Authenticated Users', 'NETWORK', 'Users', ...groups.filter(g => g !== 'Administrators')]);
  if (full) sids.add('Administrators');
  return { user: u.name, admin: groups.includes('Administrators'), elevated: full, sids, network: true };
}
function smbServerUp(ip) {
  const n = netIf();
  return RT.on && n.hasIp && ip === n.ip && sameNet(n.ip, RDP_CLIENT.ip, n.mask) && RT.svc.LanmanServer === 'Running' && (!ST.cfg.fw.private || !!ST.cfg.fw.rules['File and Printer Sharing']);
}
const SMB_ACCESS = { list: ['0x1', 'ReadData (or ListDirectory)'], read: ['0x1', 'ReadData (or ListDirectory)'], write: ['0x2', 'WriteData (or AddFile)'], del: ['0x10000', 'DELETE'] };
function smb5145(sess, s, rel, kind, ok) {
  const [mask, txt] = SMB_ACCESS[kind];
  secEvent(5145, { SubjectUserSid: userSid(sess.user), SubjectUserName: sess.user, SubjectDomainName: ST.hostname, SubjectLogonId: sess.logonId, ObjectType: 'File', IpAddress: RDP_CLIENT.ip, IpPort: String(sess.port),
    ShareName: BS2 + '*\\' + s.name, ShareLocalPath: '\\??\\' + s.path, RelativeTargetName: rel || '\\', AccessMask: mask, AccessList: txt, AccessReason: ok ? '-' : 'Denied by share permissions or NTFS permissions' }, !ok);
}
// sign-in from the laptop: NTLM network logon
function smbLogon(name, pw) {
  const port = randInt(50100, 64900);
  const net = { ip: RDP_CLIENT.ip, port, ws: RDP_CLIENT.ws };
  const r = authenticate(name, pw, 3, net);
  if (!r.ok) throw smbErr(r.locked ? 'The account is locked out.' : 'The user name or password is incorrect.', 'auth');
  if (r.mustChange) throw smbErr('The password of this account must be changed before signing in. Sign in at WINLAB-PC first.', 'auth');
  if (!r.user.pw) { ev4625({ user: r.user.name, type: 3, net, status: '0xC000006E', sub: '0xC000006E', reason: 'Account restriction (blank password).' }); throw smbErr('Accounts with a blank password can\'t be used over the network.', 'auth'); }
  const tok = netToken(r.user.name), logonId = newLogonId();
  ev4624({ user: r.user.name, type: 3, logonId, net, elevated: tok.elevated });
  if (tok.elevated) ev4672(r.user.name, logonId);
  RT.smbIn = { user: r.user.name, logonId, port, since: Date.now(), last: Date.now(), trees: new Set(), opens: 0, tok };
  return RT.smbIn;
}
function smbLogoff() {
  const s = RT.smbIn;
  if (!s) return;
  secEvent(4634, { TargetUserSid: userSid(s.user), TargetUserName: s.user, TargetDomainName: ST.hostname, TargetLogonId: s.logonId, LogonType: '3' });
  RT.smbIn = null;
}
// tree connect: \\WINLAB-PC\share
function smbTree(sess, name) {
  const s = shareByName(name);
  if (!s || s.ipc) throw smbErr('The share does not exist on the server. Check the share name, and then try again.', 67);
  if (!shareMask(s, sess.tok)) { smb5145(sess, s, '', 'list', false); throw smbErr('You do not have permission to access this share.', 5); }
  if (!sess.trees.has(lc(s.name))) {
    sess.trees.add(lc(s.name));
    secEvent(5140, { SubjectUserSid: userSid(sess.user), SubjectUserName: sess.user, SubjectDomainName: ST.hostname, SubjectLogonId: sess.logonId, ObjectType: 'File', IpAddress: RDP_CLIENT.ip, IpPort: String(sess.port), ShareName: BS2 + '*\\' + s.name, ShareLocalPath: '\\??\\' + s.path, AccessMask: '0x1', AccessList: 'ReadData (or ListDirectory)' });
  }
  return s;
}
// file operations on a share: share permission AND NTFS permission must allow it
function smbOp(sess, s, rel, kind, fn) {
  sess.last = Date.now();
  const need = kind === 'write' ? A.W : kind === 'del' ? A.D : A.R;
  if ((shareMask(s, sess.tok) & need) !== need) { smb5145(sess, s, rel, kind, false); throw smbErr('You do not have permission to do this on the share (share permission).', 5); }
  const local = rel ? joinPath(s.path, rel) : s.path;
  try { const r = fn(local, sess.tok); smb5145(sess, s, rel, kind, true); return r; }
  catch (e) { smb5145(sess, s, rel, kind, false); throw e.code === 'EACCES' ? smbErr('You do not have permission to do this (NTFS permission on WINLAB-PC).', 5) : e; }
}

// ===== the office NAS (\\NAS, 192.168.1.30) =====
const NAS = { name: 'NAS', ip: '192.168.1.30', remark: 'Office NAS',
  shares: [['Public', 'Documents for everyone', null], ['Backup', 'Nightly backups', 'backup'], ['IT$', 'IT department', 'nasadmin']],
  users: { backup: 'Backup123', nasadmin: 'Ns!' + Math.random().toString(36).slice(2) } };
function nasRoot(share) {
  RT.nasFs = RT.nasFs || (() => {
    const t = Date.now() - 20 * 86400000, ro = { ct: t, mt: t, a: 'r' };
    const T = (n, text) => F(n, 0, Object.assign({ text }, ro));
    return {
      public: D('Public', [
        T('readme.txt', 'Office NAS\r\n==========\r\nPublic   - documents for everyone (read only)\r\nBackup   - nightly backups (IT only)\r\n\r\nNeed access to a share? Ask the IT team.\r\n'),
        D('IT', [T('notes.txt', 'Backup share temporary account (until the new backup tool is ready):\r\n  user: backup\r\n  password: Backup123\r\nTODO: remove this file!\r\n')], ro),
        D('Policies', [T('IT-Security-Policy.txt', 'IT Security Policy (short)\r\n1. Lock your screen (Win+L) when you leave.\r\n2. Never write passwords in files.\r\n3. Report strange pop-ups to IT.\r\n4. Only install software from the Software folder.\r\n')], ro),
        D('Software', [F('7z2408-x64.exe', 1598688, Object.assign({ desc: '7-Zip Installer', pub: 'Igor Pavlov' }, ro)), F('vlc-3.0.21-win64.exe', 44195616, Object.assign({ desc: 'VLC media player', sig: 'VideoLAN', pub: 'VideoLAN' }, ro))], ro),
        T('meeting-2026-11.txt', 'November meeting\r\n- New NAS is online (\\\\NAS)\r\n- Map Public as Z: on every PC\r\n'),
      ], ro),
      backup: D('Backup', [F('WINLAB-PC_2026-11-16.zip', 734003200, ro), F('WINLAB-PC_2026-11-23.zip', 735051776, ro), T('backup-log.txt', 'Backup job WINLAB-PC finished OK\r\nBackup job WINLAB-PC finished OK\r\n')], ro),
      'it$': D('IT$', [T('inventory.txt', 'PC inventory\r\nWINLAB-PC  192.168.1.105\r\nNAS        192.168.1.30\r\nPRINTER    192.168.1.20\r\n')], ro),
    };
  })();
  return RT.nasFs[lc(share)];
}
function nasReachable() { const n = netIf(); return n.hasIp && sameNet(n.ip, NAS.ip, n.mask); }
// host part of a UNC path -> 'nas' | 'self' | null
function smbHost(host) {
  const h = lc(String(host || '')).replace(/\.(lan|local)$/, '');
  const n = netIf();
  if (h === 'nas' || h === NAS.ip) return 'nas';
  if (h === lc(ST.hostname) || h === 'localhost' || h === '127.0.0.1' || (n.hasIp && h === n.ip)) return 'self';
  return null;
}
function parseUnc(p) {
  const m = String(p || '').replace(/\//g, '\\').match(/^\\\\([^\\]+)(?:\\([^\\]+))?(\\.*)?$/);
  return m ? { host: m[1], share: m[2] || '', rest: (m[3] || '').replace(/^\\+/, '') } : null;
}
// credentials used for a NAS share (guest for Public)
function nasAllowed(share, cred) {
  const sh = NAS.shares.find(x => lc(x[0]) === lc(share));
  if (!sh) return 'noshare';
  if (!sh[2]) return 'ok';
  if (!cred) return 'denied';
  if (lc(cred.user) !== sh[2]) return 'denied';
  return NAS.users[sh[2]] === cred.pw ? 'ok' : 'badpw';
}

// ===== mapped drives (net use) =====
function netUses() { return ST.netuse = ST.netuse || []; }
function netDrive(m) {
  const u = parseUnc(m.unc), where = smbHost(u.host);
  if (where === 'nas') {
    if (!m.letter || !nasReachable()) return null;
    const root = nasRoot(u.share);
    return root ? { letter: m.letter, label: `${root.n} (${BS2}${NAS.name})`, fs: 'NTFS', total: 1999307276288, used: 812345678901, root, serial: '3E1F-90AB', kind: 'net', unc: m.unc, shareMask: () => A.RX } : null;
  }
  if (where === 'self') {
    const s = shareByName(u.share);
    if (!m.letter || !s || s.ipc) return null;
    const w = walkC(s.path);   // not walk(): that would ask drives() -> netDrive() again
    if (!w) return null;
    return { letter: m.letter, label: `${s.name} (${BS2}${ST.hostname})`, fs: 'NTFS', total: C_TOTAL, root: w.node, baseChain: w.chain, serial: '6A1E-2F44', kind: 'net', unc: m.unc, self: true, shareMask: tok => shareMask(s, tok) };
  }
  return null;
}
// "\\NAS\Public" used directly (no drive letter): allowed for guest shares, or when a connection with
// the right account already exists (net use \\NAS\Backup /user:..., or the credentials prompt in Explorer)
function uncDrive(root) {
  const u = parseUnc(root);
  if (!u || !u.share || smbHost(u.host) !== 'nas' || !nasReachable()) return null;
  const sh = NAS.shares.find(x => lc(x[0]) === lc(u.share));
  if (!sh) return null;
  const connected = netUses().some(m => smbHost(parseUnc(m.unc).host) === 'nas' && lc(parseUnc(m.unc).share) === lc(sh[0]));
  if (!connected && nasAllowed(sh[0], null) !== 'ok') return null;
  return { letter: null, label: `${sh[0]} (${BS2}${NAS.name})`, fs: 'NTFS', total: 1999307276288, used: 812345678901, root: nasRoot(sh[0]), serial: '3E1F-90AB', kind: 'net', unc: BS2 + u.host.toUpperCase() + '\\' + sh[0], shareMask: () => A.RX };
}
// why a \\server\share can't be opened: 'nohost' | 'noshare' | 'creds' | null (it can)
function uncProblem(p) {
  const u = parseUnc(p);
  if (!u) return 'nohost';
  const where = smbHost(u.host);
  if (!where || (where === 'nas' && !nasReachable())) return 'nohost';
  if (!u.share) return null;
  if (where === 'self') { const s = shareByName(u.share); return !s || s.ipc ? 'noshare' : null; }
  if (!NAS.shares.some(x => lc(x[0]) === lc(u.share))) return 'noshare';
  return uncDrive(BS2 + u.host + '\\' + u.share) ? null : 'creds';
}
// the shares a computer offers (Explorer \\host view, net view)
function hostShares(host) {
  const where = smbHost(host);
  if (where === 'nas') return NAS.shares.map(([n, c]) => ({ name: n, remark: c }));
  if (where === 'self') return allShares().filter(s => !s.ipc).map(s => ({ name: s.name, remark: s.remark }));
  return [];
}
// "Enter network credentials" (Explorer, Run)
function netCredDialog(unc, parent) {
  return dialogWin({ title: 'Windows Security', parent, w: 400, h: 300, build(win, done) {
    const u = h('input', { placeholder: 'User name' }), p = h('input', { type: 'password', placeholder: 'Password' }), err = h('div', { class: 'small', style: { color: '#c42b1c' } });
    const ok = () => {
      try { smbConnectOut(unc, null, { user: u.value.trim().replace(/^.*\\/, ''), pw: p.value }, curToken()); done(true); }
      catch (e) { err.textContent = e.code === 86 ? 'The user name or password is incorrect.' : e.message; }
    };
    [u, p].forEach(x => x.addEventListener('keydown', e => { if (e.key === 'Enter') ok(); }));
    win.body.appendChild(h('div', { class: 'dlg' }, h('div', { style: { fontSize: '16px' } }, 'Enter network credentials'), h('div', { class: 'small' }, `Enter your credentials to connect to: ${parseUnc(unc).host}`),
      u, p, err, h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: ok }, 'OK'), h('button', { class: 'btn', onclick: () => done(false) }, 'Cancel'))));
    setTimeout(() => u.focus(), 50);
  } });
}
function walkC(path) {
  const { parts } = splitPath(path);
  const chain = [ST.fs]; let n = ST.fs;
  for (const p of parts) { if (!n.d) return null; n = n.c[lc(p)]; if (!n) return null; chain.push(n); }
  return { node: n, chain };
}
function smbConnectOut(unc, letter, cred, tok) {
  const u = parseUnc(unc);
  if (!u || !u.share) throw smbErr('The network name cannot be found.', 67);
  const where = smbHost(u.host);
  if (!where || (where === 'nas' && !nasReachable())) throw smbErr('The network path was not found.', 53);
  if (letter && (driveOf(letter) || netUses().some(m => m.letter === letter))) throw smbErr('The local device name is already in use.', 85);
  const net = netIf();
  if (where === 'nas' && net.hasIp && LAN[NAS.ip]) addArp(NAS.ip, LAN[NAS.ip].mac);
  const srcIp = net.ip || '127.0.0.1';
  const dstIp = where === 'nas' ? NAS.ip : srcIp;
  const sp = randInt(49800, 64000);
  const userLbl = cred ? cred.user : ((tok && tok.user) || 'Guest');
  const uncLbl = BS2 + (where === 'nas' ? NAS.name : u.host.toUpperCase()) + '\\' + u.share;
  const emitSmb = (statusStr, resLen) => {
    pktTcpFlow(
      srcIp, sp, dstIp, 445, 'SMB2',
      `Negotiate / Session Setup / Tree Connect ${uncLbl} (User: ${userLbl})`,
      `Tree Connect Response (${statusStr})`,
      220, resLen || 160,
      `SMB2 Negotiate Protocol Request (Dialect 3.1.1)\nSMB2 Session Setup Request (NTLMSSP_AUTH User: ${userLbl}, Password: [NTLMv2 Hash])\nSMB2 Tree Connect Request Tree: ${uncLbl}`,
      `SMB2 Negotiate Protocol Response (0x00000000 STATUS_SUCCESS)\nSMB2 Session Setup / Tree Connect Response: ${statusStr}`
    );
  };
  let shareName = u.share;
  if (where === 'nas') {
    const r = nasAllowed(u.share, cred);
    if (r === 'noshare') { emitSmb('STATUS_BAD_NETWORK_NAME (0xc00000cc)', 140); throw smbErr('The network name cannot be found.', 67); }
    if (cred) secEvent(4648, Object.assign(subjUser(), { TargetUserName: cred.user, TargetDomainName: NAS.name, TargetLogonGuid: '{00000000-0000-0000-0000-000000000000}', TargetServerName: NAS.name, TargetInfo: 'cifs/' + NAS.name, ProcessId: '0x4', ProcessName: '', IpAddress: NAS.ip, IpPort: '445' }));
    if (r === 'badpw') { emitSmb('STATUS_LOGON_FAILURE (0xc000006d)', 140); throw smbErr('The specified network password is not correct.', 86); }
    if (r === 'denied') { emitSmb('STATUS_ACCESS_DENIED (0xc0000022)', 140); throw smbErr('Access is denied.', 5); }
    shareName = NAS.shares.find(x => lc(x[0]) === lc(u.share))[0];
  } else {
    const s = shareByName(u.share);
    if (!s || s.ipc) { emitSmb('STATUS_BAD_NETWORK_NAME (0xc00000cc)', 140); throw smbErr('The network name cannot be found.', 67); }
    if (!shareMask(s, tok)) { emitSmb('STATUS_ACCESS_DENIED (0xc0000022)', 140); throw smbErr('Access is denied.', 5); }
    shareName = s.name;
  }
  emitSmb('STATUS_SUCCESS (0x00000000)', 200);
  const m = { letter: letter || '', unc: BS2 + (where === 'nas' ? NAS.name : u.host.toUpperCase()) + '\\' + shareName, user: cred ? cred.user : '', t: Date.now(), port: sp };
  ST.netuse = netUses().filter(x => !(lc(x.unc) === lc(m.unc) && x.letter === m.letter)).concat(m);
  if (m.letter) regPut('HKCU\\Network\\' + m.letter, 'RemotePath', SZ, m.unc), regPut('HKCU\\Network\\' + m.letter, 'UserName', SZ, m.user), regPut('HKCU\\Network\\' + m.letter, 'ProviderName', SZ, 'Microsoft Windows Network'), regPut('HKCU\\Network\\' + m.letter, 'ProviderType', DW, 0x20000), regPut('HKCU\\Network\\' + m.letter, 'ConnectionType', DW, 1);
  saveState(); bus.emit('fs'); bus.emit('net');
  return m;
}
function smbDisconnectOut(which) {
  const list = netUses();
  const hit = list.filter(m => which === '*' || lc(m.letter + ':') === lc(which) || lc(m.letter) === lc(which) || lc(m.unc) === lc(which));
  if (!hit.length) throw smbErr('The network connection could not be found.', 2250);
  ST.netuse = list.filter(m => !hit.includes(m));
  for (const m of hit) if (m.letter) regRemove('HKCU\\Network\\' + m.letter);
  saveState(); bus.emit('fs'); bus.emit('net');
  return hit;
}
function freeLetter() { for (const L of 'ZYXWVUTSRQPONMLKJIHG') if (!driveOf(L) && !netUses().some(m => m.letter === L)) return L; return null; }
// \\server\share\path typed in cmd / Explorer -> the mapped drive or the local folder behind a local share
function uncLocal(p) {
  const u = parseUnc(p);
  if (!u || !u.share) return null;
  const m = netUses().find(x => x.letter && lc(x.unc) === lc(BS2 + (smbHost(u.host) === 'nas' ? NAS.name : u.host) + '\\' + u.share)) ||
    netUses().find(x => x.letter && smbHost(parseUnc(x.unc).host) === smbHost(u.host) && lc(parseUnc(x.unc).share) === lc(u.share));
  if (m && driveOf(m.letter)) return m.letter + ':\\' + u.rest;
  if (smbHost(u.host) === 'self') { const s = shareByName(u.share); if (s && !s.ipc) return joinPath(s.path, u.rest); }
  return null;
}

// ===== event text =====
Object.assign(AUDIT_OF, { 5140: 'objectAccess', 5142: 'objectAccess', 5143: 'objectAccess', 5144: 'objectAccess', 5145: 'objectAccess', 4648: 'logon' });
Object.assign(SEC_TASK, { 5140: ['File Share', 12808], 5142: ['File Share', 12808], 5143: ['File Share', 12808], 5144: ['File Share', 12808], 5145: ['Detailed File Share', 12811], 4648: ['Logon', 12544] });
const NETBLK = d => blk('Network Information', [['Object Type', d.ObjectType], ['Source Address', d.IpAddress], ['Source Port', d.IpPort]]);
Object.assign(SEC_MSG, {
  5140: d => `A network share object was accessed.\n\n${SUBJ(d)}\n\n${NETBLK(d)}\n\n${blk('Share Information', [['Share Name', d.ShareName], ['Share Path', d.ShareLocalPath]])}\n\n${blk('Access Request Information', [['Access Mask', d.AccessMask], ['Accesses', d.AccessList]])}`,
  5142: d => `A network share object was added.\n\n${SUBJ(d)}\n\n${blk('Share Information', [['Share Name', d.ShareName], ['Share Path', d.ShareLocalPath.replace(/^\\\?\?\\/, '')]])}`,
  5143: d => `A network share object was modified.\n\n${SUBJ(d)}\n\n${blk('Share Information', [['Object Type', d.ObjectType], ['Share Name', d.ShareName], ['Share Path', d.ShareLocalPath.replace(/^\\\?\?\\/, '')], ['Old Remark', d.OldRemark], ['New Remark', d.NewRemark], ['Old SD', d.OldSD], ['New SD', d.NewSD]])}`,
  5144: d => `A network share object was deleted.\n\n${SUBJ(d)}\n\n${blk('Share Information', [['Share Name', d.ShareName], ['Share Path', d.ShareLocalPath.replace(/^\\\?\?\\/, '')]])}`,
  5145: d => `A network share object was checked to see whether client can be granted desired access.\n\n${SUBJ(d)}\n\n${NETBLK(d)}\n\n${blk('Share Information', [['Share Name', d.ShareName], ['Share Path', d.ShareLocalPath], ['Relative Target Name', d.RelativeTargetName]])}\n\n${blk('Access Request Information', [['Access Mask', d.AccessMask], ['Accesses', d.AccessList], ['Access Check Results', d.AccessReason]])}`,
  4648: d => `A logon was attempted using explicit credentials.\n\n${SUBJ(d)}\n\n${blk('Account Whose Credentials Were Used', [['Account Name', d.TargetUserName], ['Account Domain', d.TargetDomainName], ['Logon GUID', d.TargetLogonGuid]])}\n\n${blk('Target Server', [['Target Server Name', d.TargetServerName], ['Additional Information', d.TargetInfo]])}\n\n${blk('Process Information', [['Process ID', d.ProcessId], ['Process Name', d.ProcessName || '']])}\n\n${blk('Network Information', [['Network Address', d.IpAddress], ['Port', d.IpPort]])}`,
});

// ===== NET SHARE / SESSION / USE / VIEW =====
{
  const netBefore = CMDS.net;
  CMDS.net = async (T, a, io, ...rest) => {
    const sub = lc(a[0] || '');
    if (a.includes('/?') || !['share', 'session', 'sessions', 'use', 'view'].includes(sub)) return netBefore(T, a, io, ...rest);
    const tok = T.tok();
    const fail = e => io.print(typeof e.code === 'number' ? `System error ${e.code} has occurred.\n\n${e.message}\n` : e.message + '\n');
    if (sub === 'share') {
      const args = a.slice(1);
      if (!args.length) {
        const rows = allShares().map(s => s.name.padEnd(13) + (s.path || '').padEnd(32) + s.remark);
        return io.print('\nShare name   Resource                        Remark\n\n' + '-'.repeat(79) + '\n' + rows.join('\n') + '\n' + OKNET);
      }
      const first = args[0], eq = first.indexOf('=');
      if (eq > 0) {   // NET SHARE name=path [/GRANT:user,perm] [/REMARK:"text"]
        try {
          const perms = parsePerms(args.filter(x => /^\/grant:/i.test(x)).map(x => x.slice(7)));
          const rm = args.find(x => /^\/remark:/i.test(x));
          const s = createShare(first.slice(0, eq), first.slice(eq + 1), perms, rm ? rm.slice(8) : '', tok);
          return io.print(`${s.name} was shared successfully.\n`);
        } catch (e) { return fail(e); }
      }
      if (args.some(x => /^\/delete$/i.test(x))) { try { deleteShare(first, tok); return io.print(`${first} was deleted successfully.\n`); } catch (e) { return fail(e); } }
      const s = shareByName(first);
      if (!s) return io.print('This shared resource does not exist.\n\nMore help is available by typing NET HELPMSG 2310.\n');
      const L = (k, v) => k.padEnd(18) + v;
      return io.print([L('Share name', s.name), L('Path', s.path), L('Remark', s.remark), L('Maximum users', 'No limit'), L('Users', RT.smbIn && RT.smbIn.trees.has(lc(s.name)) ? RT.smbIn.user.toUpperCase() : ''), L('Caching', 'Manual caching of documents'),
        L('Permission', s.admin ? 'BUILTIN\\Administrators, FULL' : s.perms.map(p => `${p.p === 'Everyone' ? 'Everyone' : (groupByName(p.p) ? 'BUILTIN\\' : ST.hostname + '\\') + p.p}, ${SHARE_LABEL[p.a].toUpperCase()}`).join('\n' + ' '.repeat(18))), '', OKNET].join('\n'));
    }
    if (sub === 'session' || sub === 'sessions') {
      if (!tok.elevated) return io.print(SYSERR5);
      const s = RT.smbIn;
      if (a.some(x => /^\/delete$/i.test(x))) { if (s) smbLogoff(); return io.print(OKNET); }
      if (!s) return io.print('There are no entries in the list.\n');
      const idle = Math.floor((Date.now() - s.last) / 1000);
      return io.print('\nComputer               User name            Client Type       Opens Idle time\n\n' + '-'.repeat(79) + '\n' + ('\\\\' + RDP_CLIENT.ip).padEnd(23) + s.user.padEnd(21) + ''.padEnd(18) + String(s.opens).padStart(5) + ' ' + `${pad(Math.floor(idle / 3600))}:${pad(Math.floor(idle / 60) % 60)}:${pad(idle % 60)}` + '\n' + OKNET);
    }
    if (sub === 'view') {
      const target = a[1] && a[1].startsWith('\\\\') ? a[1] : null;
      if (!target) {
        const n = netIf();
        if (!n.hasIp) return io.print('System error 6118 has occurred.\n\nThe list of servers for this workgroup is not currently available\n');
        return io.print('Server Name            Remark\n\n' + '-'.repeat(79) + '\n' + (nasReachable() ? '\\\\NAS'.padEnd(23) + NAS.remark + '\n' : '') + ('\\\\' + ST.hostname).padEnd(23) + '\n' + OKNET);
      }
      const u = parseUnc(target), where = smbHost(u && u.host), all = a.some(x => /^\/all$/i.test(x));
      if (!where || (where === 'nas' && !nasReachable())) return io.print('System error 53 has occurred.\n\nThe network path was not found.\n');
      const list = where === 'nas' ? NAS.shares.map(([n, c]) => ({ name: n, remark: c })).concat([{ name: 'IPC$', remark: 'IPC Service' }]) : allShares().map(s => ({ name: s.name, remark: s.remark }));
      const used = n => (netUses().find(m => m.letter && lc(parseUnc(m.unc).share) === lc(n) && smbHost(parseUnc(m.unc).host) === where) || {}).letter;
      const rows = list.filter(s => all || !s.name.endsWith('$')).map(s => s.name.padEnd(13) + (s.name === 'IPC$' ? 'IPC ' : 'Disk').padEnd(6) + (used(s.name) ? used(s.name) + ':' : '').padEnd(9) + s.remark);
      return io.print(`Shared resources at ${target}\n\n${where === 'nas' ? NAS.remark : ''}\n\nShare name   Type  Used as  Comment\n\n${'-'.repeat(79)}\n${rows.join('\n')}\n${OKNET}`);
    }
    // NET USE
    const args = a.slice(1);
    if (!args.length) {
      const list = netUses();
      if (!list.length) return io.print('New connections will be remembered.\n\nThere are no entries in the list.\n');
      const rows = list.map(m => (smbHost(parseUnc(m.unc).host) !== 'nas' || nasReachable() ? 'OK' : 'Unavailable').padEnd(13) + (m.letter ? m.letter + ':' : '').padEnd(10) + m.unc.padEnd(26) + 'Microsoft Windows Network');
      return io.print('New connections will be remembered.\n\n\nStatus       Local     Remote                    Network\n\n' + '-'.repeat(79) + '\n' + rows.join('\n') + '\n' + OKNET);
    }
    if (args.some(x => /^\/delete$/i.test(x))) {
      try { const hit = smbDisconnectOut(args[0]); return io.print(hit.map(m => `${m.letter ? m.letter + ':' : m.unc} was deleted successfully.`).join('\n') + '\n'); } catch (e) { return fail(e); }
    }
    let letter = null, unc = null;
    const pos = args.filter(x => !x.startsWith('/'));
    if (/^([a-z]:|\*)$/i.test(pos[0] || '')) { letter = pos[0] === '*' ? freeLetter() : pos[0][0].toUpperCase(); unc = pos[1]; } else unc = pos[0];
    const passArg = pos[letter ? 2 : 1];
    const userArg = args.find(x => /^\/user:/i.test(x));
    const cred = userArg ? { user: userArg.slice(6).replace(/^.*\\/, ''), pw: passArg || '' } : null;
    try {
      const m = smbConnectOut(unc, letter, cred, tok);
      return io.print((pos[0] === '*' ? `Drive ${m.letter}: is now connected to ${m.unc}.\n\n` : '') + OKNET);
    } catch (e) { return fail(e); }
  };
}

// ===== PowerShell: *-SmbShare, Get-SmbSession, *-SmbMapping, Get-SmbServerConfiguration =====
const smbPsShare = s => PSO('SmbShare', { Name: s.name, ScopeName: '*', Path: s.path, Description: s.remark, ShareState: 'Online', CurrentUsers: RT.smbIn && RT.smbIn.trees.has(lc(s.name)) ? 1 : 0 }, ['Name', 'ScopeName', 'Path', 'Description']);
PSC['get-smbshare'] = (T, a) => { const n = a.get('name') || a.pos[0]; const list = allShares().filter(s => !n || lc(s.name) === lc(String(psVal(n, T)))); if (n && !list.length) throw psFail(`No MSFT_SMBShare objects found with property 'Name' equal to '${psVal(n, T)}'.`, 'ObjectNotFound', 'Get-SmbShare'); return list.map(smbPsShare); };
PSC['new-smbshare'] = (T, a) => {
  const perms = [];
  for (const [k, r] of [['fullaccess', 'F'], ['changeaccess', 'C'], ['readaccess', 'R']]) if (a.get(k)) for (const who of String(psVal(a.get(k), T)).split(',').map(x => x.trim().replace(/^["']|["']$/g, '')).filter(Boolean)) perms.push(...parsePerms([who + ',' + r]));
  try { return [smbPsShare(createShare(String(psVal(a.get('name'), T) || ''), String(psVal(a.get('path'), T) || ''), perms, a.get('description') ? String(psVal(a.get('description'), T)) : '', T.tok()))]; }
  catch (e) { throw psFail(e.code === 5 ? 'Access is denied.' : e.message, e.code === 5 ? 'PermissionDenied' : 'InvalidArgument', 'Windows System Error ' + (typeof e.code === 'number' ? e.code : 87) + ',New-SmbShare'); }
};
PSC['remove-smbshare'] = (T, a) => { try { deleteShare(String(psVal(a.get('name') || a.pos[0], T) || ''), T.tok()); } catch (e) { throw psFail(e.message, 'InvalidArgument', 'Remove-SmbShare'); } };
PSC['get-smbshareaccess'] = (T, a) => {
  const s = shareByName(String(psVal(a.get('name') || a.pos[0], T) || ''));
  if (!s) throw psFail('No MSFT_SMBShare objects found.', 'ObjectNotFound', 'Get-SmbShareAccess');
  const rows = s.admin ? [{ p: 'BUILTIN\\Administrators', a: 'Full' }] : s.perms.map(p => ({ p: p.p === 'Everyone' ? 'Everyone' : (groupByName(p.p) ? 'BUILTIN\\' : ST.hostname + '\\') + p.p, a: { R: 'Read', C: 'Change', F: 'Full' }[p.a] }));
  return rows.map(r => PSO('SmbShareAccessControlEntry', { Name: s.name, ScopeName: '*', AccountName: r.p, AccessControlType: 'Allow', AccessRight: r.a }, ['Name', 'ScopeName', 'AccountName', 'AccessControlType', 'AccessRight']));
};
PSC['get-smbsession'] = () => RT.smbIn ? [PSO('SmbSession', { SessionId: '0x' + hex(parseInt(RT.smbIn.logonId, 16) * 37 % 0xffffff), ClientComputerName: RDP_CLIENT.ip, ClientUserName: ST.hostname + '\\' + RT.smbIn.user, NumOpens: RT.smbIn.opens }, ['SessionId', 'ClientComputerName', 'ClientUserName', 'NumOpens'])] : [];
PSC['get-smbmapping'] = () => netUses().map(m => PSO('SmbMapping', { Status: smbHost(parseUnc(m.unc).host) !== 'nas' || nasReachable() ? 'OK' : 'Unavailable', LocalPath: m.letter ? m.letter + ':' : '', RemotePath: m.unc }, ['Status', 'LocalPath', 'RemotePath']));
PSC['new-smbmapping'] = (T, a) => {
  const lp = a.get('localpath') ? String(psVal(a.get('localpath'), T)) : '';
  const user = a.get('username') ? String(psVal(a.get('username'), T)) : '';
  try { const m = smbConnectOut(String(psVal(a.get('remotepath') || a.pos[0], T) || ''), lp ? lp[0].toUpperCase() : null, user ? { user: user.replace(/^.*\\/, ''), pw: String(psVal(a.get('password'), T) || '') } : null, T.tok()); return [PSO('SmbMapping', { Status: 'OK', LocalPath: m.letter ? m.letter + ':' : '', RemotePath: m.unc }, ['Status', 'LocalPath', 'RemotePath'])]; }
  catch (e) { throw psFail(e.message, 'NotSpecified', 'Windows System Error ' + (typeof e.code === 'number' ? e.code : 0) + ',New-SmbMapping'); }
};
PSC['remove-smbmapping'] = (T, a) => { try { smbDisconnectOut(String(psVal(a.get('localpath') || a.get('remotepath') || a.pos[0], T) || '')); } catch (e) { throw psFail(e.message, 'ObjectNotFound', 'Remove-SmbMapping'); } };
PSC['get-smbserverconfiguration'] = () => [PSO('SmbServerConfiguration', { EnableSMB1Protocol: false, EnableSMB2Protocol: true, RequireSecuritySignature: false, EnableSecuritySignature: false, EncryptData: false, RejectUnencryptedAccess: true, AutoShareServer: true, AutoShareWorkstation: true, AnnounceServer: false }, null, ['EnableSMB1Protocol', 'EnableSMB2Protocol', 'RequireSecuritySignature', 'EnableSecuritySignature', 'EncryptData', 'RejectUnencryptedAccess', 'AutoShareServer', 'AutoShareWorkstation', 'AnnounceServer'])];

// ===== laptop side: Finder-like "Connect to Server" in the "your own computer" window =====
function smbIdleSection() {
  const inp = h('input', { value: RDP.lastSmb || '', placeholder: '\\\\WINLAB-PC\\ShareName  or  smb://192.168.1.105/ShareName', spellcheck: 'false' });
  const go = () => { const v = inp.value.trim(); if (v) smbClientConnect(v); };
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
  return [h('div', { class: 'sep2' }), h('label', null, 'Shared folder (SMB)'), inp,
    h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: go }, 'Connect to server')),
    h('p', { class: 'hint' }, 'Leave out the share name (\\\\WINLAB-PC) to see the list of shares. Admin shares like C$ are not listed.')];
}
function smbClientParse(v) {
  let s = String(v).trim().replace(/^smb:\/\//i, '\\\\').replace(/\//g, '\\');
  if (!s.startsWith('\\\\')) s = '\\\\' + s;
  return parseUnc(s);
}
async function smbClientConnect(v) {
  if (RDP.busy) return;
  RDP.busy = true;
  try { await smbClientConnectInner(v); } finally { RDP.busy = false; }
}
async function smbClientConnectInner(v) {
  RDP.lastSmb = v;
  const u = smbClientParse(v);
  const serverErr = host => rdpError(`There was a problem connecting to the server "${host}".\n\nThe server may not exist or it is unavailable at this time. Check the server name or IP address, check your network connection, and then try again.`, 'Connect to Server');
  if (!u) { await rdpError('Type a server address like \\\\WINLAB-PC\\Data or smb://192.168.1.105/Data', 'Connect to Server'); return rdpIdle(); }
  rdpBusy(`Connecting to "${u.host}"...`);
  await sleep(900);
  const t = rdpResolve(u.host);
  if (!t.err) fwFromLaptop(t.ip, 445);
  if (t.err || !smbServerUp(t.ip)) { await sleep(900); await serverErr(u.host); return rdpIdle(); }
  let sess = RT.smbIn;
  if (!sess) {
    const cr = await rdpCredsSmb(u.host);
    if (!cr) return rdpIdle();
    const m = cr.user.match(/^(.*)\\(.*)$/);
    try { sess = smbLogon(m ? m[2] : cr.user, cr.pw); }
    catch (e) { await rdpError(e.message, 'Connect to Server'); return rdpIdle(); }
  }
  if (!u.share) return smbShareList(u.host);
  smbOpenShare(u.host, u.share, u.rest);
}
function rdpCredsSmb(host) {
  return new Promise(res => {
    const u = h('input', { value: RDP.lastUser || '', placeholder: 'Name', spellcheck: 'false' }), p = h('input', { type: 'password', placeholder: 'Password', autocomplete: 'off' });
    const ok = () => res({ user: u.value.trim(), pw: p.value });
    [u, p].forEach(x => x.addEventListener('keydown', e => { if (e.key === 'Enter') ok(); }));
    rdpView(h('div', { class: 'ctitle' }, `Enter your name and password for the server "${host}".`), h('div', { class: 'sub' }, 'Connect as: Registered User'), u, p,
      h('div', { class: 'hint' }, 'A WINLAB-PC account, for example Master or ' + ST.hostname + '\\Master'),
      h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: ok }, 'Connect'), h('button', { class: 'btn', onclick: () => res(null) }, 'Cancel')));
    setTimeout(() => (u.value ? p : u).focus(), 50);
  });
}
function smbShareList(host) {
  const list = allShares().filter(s => !s.name.endsWith('$'));
  RDP.el.classList.add('wide');
  rdpView(h('div', { class: 'ctitle' }, `Shares on "${host}"`), h('div', { class: 'sub' }, `Signed in as ${RT.smbIn.user}. Hidden shares (ending with $) are not listed, but you can type them.`),
    list.length ? h('div', { class: 'smblist' }, list.map(s => h('div', { class: 'row', ondblclick: () => smbOpenShare(host, s.name, '') }, icon('folder'), h('span', null, s.name), h('small', null, s.remark || '')))) : h('div', { class: 'note' }, 'WINLAB-PC has not shared any folders yet. Share one on WINLAB-PC (folder Properties > Sharing, or net share).'),
    h('div', { class: 'btns' }, h('button', { class: 'btn', onclick: () => smbClientDisconnect() }, 'Disconnect')));
}
function smbOpenShare(host, share, rel, msg) {
  const sess = RT.smbIn;
  if (!sess) return rdpIdle();
  let s;
  try { s = smbTree(sess, share); } catch (e) { rdpError(e.message, 'Connect to Server').then(() => smbShareList(host)); return; }
  RDP.el.classList.add('wide');
  let kids;
  try { kids = smbOp(sess, s, rel, 'list', (p, tok) => fsList(p, tok, false)); }
  catch (e) { return rdpError(e.message, s.name).then(() => rel ? smbOpenShare(host, share, parentRel(rel)) : smbShareList(host)); }
  const up = rel ? h('button', { class: 'btn', onclick: () => smbOpenShare(host, share, parentRel(rel)) }, '↑ Up') : null;
  const rows = kids.sort((x, y) => (y.d ? 1 : 0) - (x.d ? 1 : 0) || x.n.localeCompare(y.n)).map(n => {
    const r = rel ? rel + '\\' + n.n : n.n;
    return h('div', { class: 'row', ondblclick: () => n.d ? smbOpenShare(host, share, r) : smbOpenFile(host, share, r) },
      icon(n.d ? 'folder' : fileIcon(n)), h('span', null, n.n), h('small', null, n.d ? 'Folder' : fmtSize(fileSize(n))),
      n.d ? null : h('button', { class: 'del', title: 'Delete', onclick: e => { e.stopPropagation(); smbDelete(host, share, r, rel); } }, '🗑'));
  });
  rdpView(h('div', { class: 'smbpath' }, icon('folder'), `\\\\${host}\\${s.name}${rel ? '\\' + rel : ''}`),
    msg ? h('div', { class: 'note' }, msg) : null,
    h('div', { class: 'smblist' }, rows.length ? rows : h('div', { class: 'empty' }, 'This folder is empty.')),
    h('div', { class: 'btns' }, up, h('button', { class: 'btn', onclick: () => smbNewFile(host, share, rel) }, 'New text file'), h('button', { class: 'btn', onclick: () => smbClientDisconnect() }, 'Disconnect')),
    h('p', { class: 'hint' }, 'Double-click a folder to open it, a file to read it. Share permission AND the NTFS permissions on WINLAB-PC both have to allow what you do.'));
}
const parentRel = rel => rel.split('\\').slice(0, -1).join('\\');
function smbOpenFile(host, share, rel) {
  const sess = RT.smbIn, s = shareByName(share);
  try {
    const text = smbOp(sess, s, rel, 'read', (p, tok) => fsRead(p, tok));
    sess.opens++;
    const n = getNode(joinPath(s.path, rel));
    rdpView(h('div', { class: 'smbpath' }, icon('txt'), `\\\\${host}\\${s.name}\\${rel}`),
      h('pre', { class: 'smbfile' }, text != null ? text : `(binary file, ${fmtSize(fileSize(n))})`),
      h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: () => { sess.opens = Math.max(0, sess.opens - 1); smbOpenShare(host, share, parentRel(rel)); } }, 'Close')));
  } catch (e) { smbOpenShare(host, share, parentRel(rel), e.message); }
}
function smbNewFile(host, share, rel) {
  const name = h('input', { value: 'from-laptop.txt', spellcheck: 'false' }), text = h('textarea', { rows: 5, spellcheck: 'false' });
  rdpView(h('div', { class: 'ctitle' }, 'New text file on the share'), h('label', null, 'Name'), name, h('label', null, 'Text'), text,
    h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: () => {
      const r = (rel ? rel + '\\' : '') + name.value.trim();
      if (!name.value.trim()) return;
      try { smbOp(RT.smbIn, shareByName(share), r, 'write', (p, tok) => fsWrite(p, text.value.replace(/\r?\n/g, '\r\n'), tok)); smbOpenShare(host, share, rel, `Saved ${name.value.trim()} to WINLAB-PC.`); }
      catch (e) { smbOpenShare(host, share, rel, e.message); }
    } }, 'Save'), h('button', { class: 'btn', onclick: () => smbOpenShare(host, share, rel) }, 'Cancel')));
  setTimeout(() => text.focus(), 50);
}
function smbDelete(host, share, r, rel) {
  try { smbOp(RT.smbIn, shareByName(share), r, 'del', (p, tok) => fsDelete(p, tok)); smbOpenShare(host, share, rel, `Deleted ${r.split('\\').pop()}.`); }
  catch (e) { smbOpenShare(host, share, rel, e.message); }
}
function smbClientDisconnect(msg) {
  smbLogoff();
  if (RDP.el) RDP.el.classList.remove('wide');
  rdpIdle(msg || 'Disconnected from the shared folder.');
}
// the laptop's connection breaks when WINLAB-PC stops sharing (service, firewall, network)
['svc', 'cfg', 'net', 'devices'].forEach(t => bus.on(t, () => setTimeout(() => {
  if (RT.smbIn && !smbServerUp(netIf().ip)) { smbLogoff(); if (RDP.el && RDP.el.classList.contains('wide')) smbClientDisconnect('The connection to the server was lost.'); }
}, 0)));

// ===== Explorer: Properties > Sharing, Map network drive =====
function sharingPage(pg, path, win) {
  const draw = () => {
    clear(pg);
    const list = shareOfPath(path);
    pg.append(h('div', { class: 'grp-t' }, 'Network File and Folder Sharing'),
      h('div', { class: 'row', style: { gap: '10px', margin: '8px 0' } }, icon('folder'), h('div', null, h('b', null, baseName(path)), h('div', { class: 'small muted' }, list.length ? 'Shared' : 'Not Shared'))),
      h('div', { class: 'small' }, 'Network Path:'), h('div', { class: 'small selectable', style: { margin: '2px 0 12px' } }, list.length ? list.map(s => `\\\\${ST.hostname}\\${s.name}`).join('\n') : 'Not Shared'),
      h('div', { class: 'sep' }),
      h('div', { class: 'grp-t' }, 'Advanced Sharing'),
      h('p', { class: 'small' }, 'Set custom permissions, create multiple shares, and set other advanced sharing options.'),
      // the shield: Advanced Sharing always needs an administrator (UAC) before it opens
      h('button', { class: 'btn', onclick: () => withAdmin(t => { if (!t.elevated) throw new Error('Access is denied.'); return advancedSharing(path, win, t, draw); }, win, 'Advanced Sharing').catch(e => errBox(e.message, win, 'Advanced Sharing')) }, icon('shieldsm'), ' Advanced Sharing...'),
      h('p', { class: 'small muted', style: { marginTop: '14px' } }, 'Who can reach the share over the network: share permission (here) AND NTFS permission (Security tab). The more restrictive one wins.'));
  };
  draw();
  const off = bus.on('shares', () => { if (pg.isConnected) draw(); else off(); });
}
function advancedSharing(path, parent, tok, after) {
  const cur = shareOfPath(path)[0];
  let perms = cur ? cur.perms.map(p => Object.assign({}, p)) : [{ p: 'Everyone', a: 'R' }];
  return dialogWin({ title: 'Advanced Sharing', parent, w: 430, h: 420, build(win, done) {
    const on = h('input', { type: 'checkbox', checked: !!cur }), name = h('input', { value: cur ? cur.name : baseName(path) }), remark = h('input', { value: cur ? cur.remark : '' });
    const plist = h('div', { class: 'plist' });
    const principals = ['Everyone', 'Users', 'Administrators', 'Remote Desktop Users'].concat(ST.users.filter(u => !u.disabled && !['DefaultAccount', 'WDAGUtilityAccount', 'Guest'].includes(u.name)).map(u => u.name));
    const drawP = () => {
      clear(plist);
      perms.forEach((p, i) => {
        const sel = selectEl([['R', 'Read'], ['C', 'Change'], ['F', 'Full Control']], p.a);
        sel.addEventListener('change', () => { p.a = sel.value; });
        plist.appendChild(h('div', { class: 'prow' }, h('span', null, p.p), sel, h('button', { class: 'btn sm', onclick: () => { perms.splice(i, 1); drawP(); } }, 'Remove')));
      });
      const add = selectEl([['', 'Add...']].concat(principals.filter(x => !perms.some(p => p.p === x)).map(x => [x, x])), '');
      add.addEventListener('change', () => { if (add.value) { perms.push({ p: add.value, a: 'R' }); drawP(); } });
      plist.appendChild(add);
    };
    drawP();
    const sync = () => { name.disabled = remark.disabled = !on.checked; plist.style.opacity = on.checked ? 1 : .45; };
    on.addEventListener('change', sync); sync();
    const apply = () => {
      try {
        if (!on.checked) { if (cur) deleteShare(cur.name, tok); }
        else if (!cur) {
          createShare(name.value, path, perms, remark.value, tok);
          // like Windows: sharing a folder turns on the "File and Printer Sharing" firewall rule
          if (!ST.cfg.fw.rules['File and Printer Sharing']) setFwRule('File and Printer Sharing', true);
        } else if (lc(cur.name) !== lc(name.value)) { deleteShare(cur.name, tok); createShare(name.value, path, perms, remark.value, tok); }
        else updateShare(cur.name, { perms, remark: remark.value }, tok);
        done(true); if (after) after();
      } catch (e) { errBox(e.message, win, 'Advanced Sharing'); }
    };
    win.body.appendChild(h('div', { class: 'dlg' },
      h('label', { class: 'ck' }, on, 'Share this folder'),
      h('div', { class: 'form' }, 'Share name:', name, 'Comments:', remark),
      h('div', { class: 'small' }, 'Permissions for this share:'), plist,
      h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: apply }, 'OK'), h('button', { class: 'btn', onclick: () => done(false) }, 'Cancel'))));
  } });
}
function mapDriveDialog(parent, presetUnc) {
  return dialogWin({ title: 'Map Network Drive', parent, w: 470, h: 330, build(win, done) {
    const letters = 'ZYXWVUTSRQPONMLKJIHG'.split('').filter(L => !driveOf(L) && !netUses().some(m => m.letter === L));
    const drv = selectEl(letters.map(L => [L, L + ':']), letters[0]);
    const folder = h('input', { value: presetUnc || '\\\\NAS\\Public', style: { width: '100%' } });
    const other = h('input', { type: 'checkbox' }), user = h('input', { placeholder: 'User name' }), pw = h('input', { type: 'password', placeholder: 'Password' });
    const credRow = h('div', { class: 'form', style: { display: 'none' } }, 'User name:', user, 'Password:', pw);
    other.addEventListener('change', () => { credRow.style.display = other.checked ? '' : 'none'; });
    const finish = () => {
      try {
        const m = smbConnectOut(folder.value.trim(), drv.value, other.checked ? { user: user.value.trim().replace(/^.*\\/, ''), pw: pw.value } : null, curToken());
        done(true); openExplorer(m.letter + ':\\');
      } catch (e) { errBox(e.code === 86 || e.code === 5 ? e.message + (e.code === 5 && !other.checked ? '\n\nTick "Connect using different credentials" to sign in with another account.' : '') : 'Windows can\'t access ' + folder.value.trim() + '\n\n' + e.message, win, 'Map Network Drive'); }
    };
    win.body.appendChild(h('div', { class: 'dlg' },
      h('div', { style: { fontSize: '15px' } }, 'What network folder would you like to map?'),
      h('div', { class: 'form' }, 'Drive:', drv, 'Folder:', folder),
      h('div', { class: 'small muted' }, 'Example: \\\\NAS\\Public  or  \\\\' + ST.hostname + '\\ShareName'),
      h('label', { class: 'ck' }, other, 'Connect using different credentials'), credRow,
      h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: finish }, 'Finish'), h('button', { class: 'btn', onclick: () => done(false) }, 'Cancel'))));
  } });
}
