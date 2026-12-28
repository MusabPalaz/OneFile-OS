// ---------- local users & groups ----------
const userByName = n => ST.users.find(u => lc(u.name) === lc(String(n || '').replace(/^.*\\/, '')));
const groupByName = n => ST.groups.find(g => lc(g.name) === lc(String(n || '').replace(/^.*\\/, '')));
function userSid(n) {
  if (n === 'SYSTEM') return 'S-1-5-18';
  const u = userByName(n);
  return u ? `${MACHINE_SID}-${u.rid}` : NULLSID;
}
const groupSid = g => 'S-1-5-32-' + g.rid;
const groupsOf = n => ST.groups.filter(g => g.members.some(m => lc(m) === lc(n))).map(g => g.name);
const isAdmin = n => groupsOf(n).includes('Administrators');
const realUsers = () => ST.users.filter(u => !['DefaultAccount', 'WDAGUtilityAccount'].includes(u.name));
function signInUsers() { return ST.users.filter(u => !u.disabled && !['DefaultAccount', 'WDAGUtilityAccount'].includes(u.name)); }
function lockInfo(u) {
  if (!u.locked) return null;
  const d = ST.cfg.lockout.duration;
  if (d > 0 && Date.now() - u.lockedAt >= d * 60000) { u.locked = false; u.bad = 0; saveState(); return null; }
  return { until: d > 0 ? u.lockedAt + d * 60000 : 0 };
}
function pwPolicyError(pw, name) {
  const p = ST.cfg.pw;
  if (pw.length < p.minLen) return true;
  if (p.complex) {
    if (pw.length < 6) return true;
    const cats = [/[A-Z]/, /[a-z]/, /[0-9]/, /[^A-Za-z0-9]/].filter(r => r.test(pw)).length;
    if (cats < 3) return true;
    if (name && name.length > 2 && lc(pw).includes(lc(name))) return true;
  }
  return false;
}
const PW_POLICY_MSG = 'The password does not meet the password policy requirements. Check the minimum password length, password complexity and password history requirements.';
class AcctError extends Error {}

// interactive sign-in (lock screen, unlock, UAC credential prompt)
function authenticate(name, pw, type, net) {
  const u = userByName(name);
  if (!u) { ev4625({ user: name || '-', type, net, sub: '0xC0000064' }); return { ok: false, msg: 'The user name or password is incorrect. Try again.' }; }
  if (u.disabled) { ev4625({ user: u.name, type, net, status: '0xC000006E', sub: '0xC0000072', reason: '%%2310' }); return { ok: false, msg: 'Your account has been disabled. Please see your system administrator.' }; }
  if (lockInfo(u)) { ev4625({ user: u.name, type, net, status: '0xC0000234', sub: '0x0', reason: '%%2307' }); return { ok: false, locked: true, msg: 'The referenced account is currently locked out and may not be logged on to.' }; }
  if (pw !== u.pw) {
    const L = ST.cfg.lockout;
    if (u.lastBad && Date.now() - u.lastBad > L.reset * 60000) u.bad = 0;
    u.bad = (u.bad || 0) + 1; u.lastBad = Date.now();
    ev4625({ user: u.name, type, net });
    const builtinAdmin = u.rid === 500 && !L.admin;
    if (L.threshold > 0 && u.bad >= L.threshold && !builtinAdmin) {
      u.locked = true; u.lockedAt = Date.now();
      secEvent(4740, Object.assign(subjSystem(), { TargetUserName: u.name, TargetDomainName: ST.hostname, TargetSid: userSid(u.name) }));
    }
    saveState();
    return { ok: false, msg: u.locked ? 'The referenced account is currently locked out and may not be logged on to.' : 'The password is incorrect. Try again.', locked: u.locked };
  }
  u.bad = 0;
  if (u.mustChange) return { ok: true, user: u, mustChange: true };
  saveState();
  return { ok: true, user: u };
}

function validUserName(name) {
  if (!name || name.length > 20 || /["/\\[\]:;|=,+*?<>@]/.test(name) || /^[. ]+$/.test(name)) return 'The user name or group name specified is not valid.';
  if (userByName(name) || groupByName(name) || lc(name) === lc(ST.hostname)) return `The user ${name} already exists.`;
  return null;
}
function createUser(o, tok) {
  if (!tok.elevated) throw new AcctError('Access is denied.');
  const name = String(o.name || '').trim();
  const bad = validUserName(name);
  if (bad) throw new AcctError(bad);
  if (pwPolicyError(o.pw || '', name)) throw new AcctError(PW_POLICY_MSG);
  const u = { rid: ST.nextRid++, name, full: o.full || '', desc: o.desc || '', pw: o.pw || '', disabled: !!o.disabled, mustChange: !!o.mustChange, cantChange: !!o.cantChange, neverExpires: !!o.neverExpires, created: Date.now(), pwSet: Date.now(), logons: 0 };
  ST.users.push(u);
  evAcct(4720, name, { DisplayName: u.full });
  if (!u.disabled) evAcct(4722, name);
  evAcct(4724, name);
  evAcct(4738, name, { Changed: "'Password Last Set' changed" });
  const users = groupByName('Users');
  users.members.push(name);
  secEvent(4732, Object.assign({ MemberSid: userSid(name), TargetUserName: 'Users', TargetDomainName: 'Builtin', TargetSid: groupSid(users) }, subjUser()));
  if (o.admin) addMember('Administrators', name, tok);
  usersChanged();
  return u;
}
function deleteUser(name, tok) {
  if (!tok.elevated) throw new AcctError('Access is denied.');
  const u = userByName(name);
  if (!u) throw new AcctError('The user name could not be found.');
  if (u.fixed) throw new AcctError('Master is the fixed account of Windows Lab and can\'t be deleted.');
  if (u.builtin) throw new AcctError('Cannot perform this operation on built-in accounts.');
  if (RT.session && lc(RT.session.user) === lc(u.name)) throw new AcctError('You can\'t delete the account you are signed in with.');
  const sid = userSid(u.name);
  for (const g of ST.groups) if (g.members.some(m => lc(m) === lc(u.name))) {
    g.members = g.members.filter(m => lc(m) !== lc(u.name));
    secEvent(4733, Object.assign({ MemberSid: sid, TargetUserName: g.name, TargetDomainName: 'Builtin', TargetSid: groupSid(g) }, subjUser()));
  }
  secEvent(4726, Object.assign({ TargetUserName: u.name, TargetDomainName: ST.hostname, TargetSid: sid }, subjUser()));
  ST.users = ST.users.filter(x => x !== u);
  usersChanged();
}
function renameUser(name, newName, tok) {
  if (!tok.elevated) throw new AcctError('Access is denied.');
  const u = userByName(name);
  if (!u) throw new AcctError('The user name could not be found.');
  if (u.fixed) throw new AcctError('Master is the fixed account of Windows Lab and can\'t be renamed.');
  newName = String(newName).trim();
  if (lc(newName) === lc(u.name)) { u.name = newName; usersChanged(); return; }
  const bad = validUserName(newName);
  if (bad) throw new AcctError(bad);
  const old = u.name;
  for (const g of ST.groups) g.members = g.members.map(m => lc(m) === lc(old) ? newName : m);
  u.name = newName;
  secEvent(4781, Object.assign({ OldTargetUserName: old, NewTargetUserName: newName, TargetDomainName: ST.hostname, TargetSid: userSid(newName) }, subjUser()));
  evAcct(4738, newName, { Changed: "'SAM Account Name' changed" });
  usersChanged();
}
function setPassword(name, pw, tok, self) {
  const u = userByName(name);
  if (!u) throw new AcctError('The user name could not be found.');
  if (u.fixed) throw new AcctError('The password of Master is fixed (1234) in Windows Lab and can\'t be changed.');
  if (!self && !tok.elevated) throw new AcctError('Access is denied.');
  if (self && u.cantChange) throw new AcctError('Access is denied. This account is not allowed to change its password.');
  if (pwPolicyError(pw, u.name)) throw new AcctError(PW_POLICY_MSG);
  u.pw = pw; u.pwSet = Date.now(); u.mustChange = false;
  evAcct(self ? 4723 : 4724, u.name);
  evAcct(4738, u.name, { Changed: "'Password Last Set' changed" });
  usersChanged();
}
function updateUser(name, ch, tok) {
  if (!tok.elevated) throw new AcctError('Access is denied.');
  const u = userByName(name);
  if (!u) throw new AcctError('The user name could not be found.');
  if (u.fixed && (ch.disabled || ch.mustChange)) throw new AcctError('Master is the fixed account of Windows Lab and can\'t be disabled.');
  if (ch.disabled !== undefined && ch.disabled !== u.disabled) {
    if (ch.disabled && RT.session && lc(RT.session.user) === lc(u.name)) throw new AcctError('You can\'t disable the account you are signed in with.');
    u.disabled = ch.disabled; evAcct(ch.disabled ? 4725 : 4722, u.name);
  }
  if (ch.unlock && u.locked) { u.locked = false; u.bad = 0; secEvent(4767, Object.assign({ TargetUserName: u.name, TargetDomainName: ST.hostname, TargetSid: userSid(u.name) }, subjUser())); }
  const keys = ['full', 'desc', 'mustChange', 'cantChange', 'neverExpires'];
  const changed = keys.filter(k => ch[k] !== undefined && ch[k] !== u[k]);
  for (const k of changed) u[k] = ch[k];
  if (changed.length) evAcct(4738, u.name, { Changed: changed.map(k => ({ full: "'Display Name'", desc: "'Comment'", mustChange: "'Password Last Set'", cantChange: "'User Account Control'", neverExpires: "'User Account Control'" })[k] + ' changed').join(', ') });
  usersChanged();
}
function addMember(group, name, tok) {
  if (!tok.elevated) throw new AcctError('Access is denied.');
  const g = groupByName(group), u = userByName(name);
  if (!g) throw new AcctError('The specified local group does not exist.');
  if (!u) throw new AcctError('There is no such global user or group: ' + name + '.');
  if (g.members.some(m => lc(m) === lc(u.name))) throw new AcctError('The specified account name is already a member of the group.');
  g.members.push(u.name);
  secEvent(4732, Object.assign({ MemberSid: userSid(u.name), TargetUserName: g.name, TargetDomainName: 'Builtin', TargetSid: groupSid(g) }, subjUser()));
  usersChanged();
}
function removeMember(group, name, tok) {
  if (!tok.elevated) throw new AcctError('Access is denied.');
  const g = groupByName(group), u = userByName(name);
  if (!g) throw new AcctError('The specified local group does not exist.');
  if (!u || !g.members.some(m => lc(m) === lc(u.name))) throw new AcctError('The specified account name is not a member of the group.');
  if (u.fixed && (g.name === 'Administrators' || g.name === 'Users')) throw new AcctError('Master must stay in the ' + g.name + ' group in Windows Lab.');
  g.members = g.members.filter(m => lc(m) !== lc(u.name));
  secEvent(4733, Object.assign({ MemberSid: userSid(u.name), TargetUserName: g.name, TargetDomainName: 'Builtin', TargetSid: groupSid(g) }, subjUser()));
  usersChanged();
}
function setAccountType(name, admin, tok) {
  const isA = isAdmin(name);
  if (admin && !isA) addMember('Administrators', name, tok);
  if (!admin && isA) removeMember('Administrators', name, tok);
}
function usersChanged() { saveState(); bus.emit('users'); }
// first sign-in of a new account: profile folder, ProfileList, registry hive
function firstLogonSetup(name) {
  const sid = userSid(name);
  const created = ensureProfile(name);
  if (!ST.reg.U[sid]) ST.reg.U[sid] = userHive(name, false);
  const plist = 'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\ProfileList\\' + sid;
  if (!regKey(plist)) { regPut(plist, 'ProfileImagePath', EX, 'C:\\Users\\' + name); regPut(plist, 'Flags', DW, 0); regPut(plist, 'State', DW, 0); regPut(plist, 'FullProfile', DW, 1); }
  const u = userByName(name); u.profile = true;
  return created;
}
function fmtUserTime(ts) { return ts ? fmtDT(ts, 'net') : 'Never'; }
