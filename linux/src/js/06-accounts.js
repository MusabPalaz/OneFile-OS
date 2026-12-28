// ---------- Linux users, groups, /etc/passwd, /etc/shadow, /etc/group, PAM faillock ----------
const userByName = n => ST.users.find(u => u.name === String(n || '').trim());
const userByUid = uid => ST.users.find(u => u.uid === +uid);
const groupByName = n => ST.groups.find(g => g.name === String(n || '').trim());
const groupByGid = gid => ST.groups.find(g => g.gid === +gid);

function groupsOf(userName) {
  const u = userByName(userName);
  if (!u) return [];
  const pri = groupByGid(u.gid);
  const list = pri ? [pri.name] : [];
  for (const g of ST.groups) if (g.members.includes(u.name) && !list.includes(g.name)) list.push(g.name);
  return list;
}

function isSudoer(userName) {
  if (userName === 'root') return true;
  if (groupsOf(userName).includes('sudo') || groupsOf(userName).includes('admin')) return true;
  const n = getNode('/etc/sudoers');
  if (n && n.text) {
    const lines = n.text.split('\n').map(l => l.replace(/#.*/, '').trim()).filter(Boolean);
    for (const l of lines) {
      const m = l.match(/^([^\s]+)\s+/);
      if (!m) continue;
      if (m[1] === userName) return true;
      if (m[1].startsWith('%') && groupsOf(userName).includes(m[1].slice(1))) return true;
    }
  }
  return false;
}

function signInUsers() {
  return ST.users.filter(u => !u.system && u.shell !== '/usr/sbin/nologin' && u.shell !== '/bin/false');
}

function syncAccountFiles() {
  const pwLines = ST.users.slice().sort((a, b) => a.uid - b.uid).map(u => `${u.name}:x:${u.uid}:${u.gid}:${u.gecos || ''}:${u.home}:${u.shell}`);
  const shLines = ST.users.slice().sort((a, b) => a.uid - b.uid).map(u => {
    const hash = u.locked && u.pw ? '!' + shadowHash(u.pw) : (!u.pw ? (u.uid === 0 ? '!' : '*') : shadowHash(u.pw));
    return `${u.name}:${hash}:19950:0:99999:7:::`;
  });
  const grLines = ST.groups.slice().sort((a, b) => a.gid - b.gid).map(g => `${g.name}:x:${g.gid}:${g.members.join(',')}`);
  const setRaw = (p, txt) => { const n = getNode(p); if (n) { n.text = txt + '\n'; n.s = new Blob([n.text]).size; n.mt = Date.now(); } };
  setRaw('/etc/passwd', pwLines.join('\n'));
  setRaw('/etc/shadow', shLines.join('\n'));
  setRaw('/etc/group', grLines.join('\n'));
}

function lockRemaining(u) {
  if (!u || !u.lockUntil) return 0;
  const rem = u.lockUntil - Date.now();
  if (rem <= 0) { u.lockUntil = 0; u.bad = 0; saveState(); return 0; }
  return Math.ceil(rem / 1000);
}

class AcctError extends Error {}

function authenticate(name, pw, service = 'gdm-password', rhost = '', t) {
  const u = userByName(name);
  const tty = service === 'sshd' ? 'ssh' : service === 'sudo' ? 'pts/0' : 'tty1';
  const cport = randInt(41000, 62000), from = `from ${rhost || '127.0.0.1'} port ${cport}`;   // one connection = one port and one PID
  const pid = service === 'sshd' ? randInt(2000, 4900) : service === 'sudo' ? undefined : randInt(1200, 4900);   // sudo logs without a PID
  if (!u) {
    addAuthLog(service === 'sshd' ? 'sshd' : service, service === 'sshd' ? `Invalid user ${name || '(unknown)'} ${from}` : `pam_unix(${service}:auth): check pass; user unknown`, { pid, prio: 4, t });
    if (service === 'sshd') addAuthLog('sshd', `Failed password for invalid user ${name || 'unknown'} ${from} ssh2`, { pid, prio: 4, t });
    addLoginRecord(false, name || 'unknown', tty, rhost, t);
    return { ok: false, msg: 'Authentication failure' };
  }
  if (u.locked && u.uid !== 0 && !u.pw) {
    addAuthLog(service, `pam_unix(${service}:auth): account ${u.name} is locked`, { pid, prio: 4, t });
    addLoginRecord(false, u.name, tty, rhost, t);
    return { ok: false, msg: 'Account is locked or has no password.' };
  }
  const rem = lockRemaining(u);
  if (rem > 0) {
    addAuthLog(service, `pam_faillock(${service}:auth): Consecutive login failures for user ${u.name}, account temporarily locked (${rem}s left)`, { pid, prio: 4, t });
    addLoginRecord(false, u.name, tty, rhost, t);
    return { ok: false, locked: true, msg: `Account temporarily locked due to too many failed attempts (${rem}s remaining).` };
  }
  if (!u.pw || pw !== u.pw) {
    const P = ST.cfg.pam;
    if (u.lastBad && Date.now() - u.lastBad > P.unlockTime * 1000) u.bad = 0;
    u.bad = (u.bad || 0) + 1; u.lastBad = Date.now();
    if (service === 'sshd') {
      addAuthLog('sshd', `Failed password for ${u.name} ${from} ssh2`, { pid, prio: 4, t });
    } else {
      addAuthLog(service, `pam_unix(${service}:auth): authentication failure; ${service === 'sudo' ? `logname=${u.name} uid=${u.uid} euid=0 tty=/dev/${tty} ruser=${u.name} rhost=  user=${u.name}` : `logname=${u.name} uid=0 euid=0 tty=${tty} ruser= rhost=${rhost} user=${u.name}`}`, { pid, prio: 4, t });
    }
    if (P.deny > 0 && u.bad >= P.deny && u.uid !== 0) {
      u.lockUntil = Date.now() + P.unlockTime * 1000;
      addAuthLog(service, `pam_faillock(${service}:auth): User ${u.name} locked for ${P.unlockTime}s after ${u.bad} failed attempts`, { pid, prio: 3, t });
    }
    addLoginRecord(false, u.name, tty, rhost, t);
    saveState();
    return { ok: false, locked: !!u.lockUntil, msg: u.lockUntil ? 'Account locked due to consecutive failed login attempts.' : 'Sorry, password authentication failed.' };
  }
  u.bad = 0; u.lockUntil = 0;
  saveState();
  return { ok: true, user: u };
}

function validLinuxUser(name) {
  if (!name || !/^[a-z_][a-z0-9_-]{0,30}$/.test(name)) return `useradd: invalid user name '${name}'`;
  if (userByName(name)) return `useradd: user '${name}' already exists`;
  return null;
}

function createUser(o, tok) {
  if (!tok || !tok.root) throw new AcctError('Permission denied.');
  const name = String(o.name || '').trim();
  const bad = validLinuxUser(name);
  if (bad) throw new AcctError(bad);
  const uid = o.uid || ST.nextUid++;
  const gid = o.gid || uid;
  if (!groupByName(name)) ST.groups.push({ gid, name, members: [] });
  const home = o.home || '/home/' + name;
  const shell = o.shell || '/bin/bash';
  const u = { uid, gid, name, gecos: o.gecos || '', home, shell, pw: o.pw || '', locked: !o.pw, bad: 0, lastBad: 0, lockUntil: 0, created: Date.now(), pwSet: o.pw ? Date.now() : 0, logons: 0 };
  ST.users.push(u);
  if (o.createHome !== false && !getNode(home)) {
    const parent = walk(parentPath(home));
    if (parent && parent.node.t === 'd') parent.node.c[baseName(home)] = userHome(baseName(home), uid, gid, Date.now());
  }
  if (o.sudo || (o.groups || []).includes('sudo')) addUserToGroup('sudo', name, tok, true);
  for (const g of o.groups || []) if (g !== 'sudo' && groupByName(g)) addUserToGroup(g, name, tok, true);
  syncAccountFiles();
  addAuthLog('useradd', `new group: name=${name}, GID=${gid}`, { unit: 'systemd-logind.service' });
  addAuthLog('useradd', `new user: name=${name}, UID=${uid}, GID=${gid}, home=${home}, shell=${shell}`, { unit: 'systemd-logind.service' });
  if (typeof auditCheckFile === 'function') auditCheckFile('/etc/passwd', 'w', tok);
  usersChanged();
  return u;
}

function deleteUser(name, tok, removeHome = false) {
  if (!tok || !tok.root) throw new AcctError('Permission denied.');
  const u = userByName(name);
  if (!u) throw new AcctError(`userdel: user '${name}' does not exist`);
  if (u.fixed) throw new AcctError(`userdel: user '${u.name}' is the fixed account of Linux Lab and cannot be deleted.`);
  if (u.system || u.uid === 0) throw new AcctError(`userdel: cannot delete system account '${u.name}'`);
  if (RT.session && RT.session.user === u.name) throw new AcctError(`userdel: user ${u.name} is currently used by process ${RT.shellPid || 2010}`);
  for (const g of ST.groups) g.members = g.members.filter(m => m !== u.name);
  ST.groups = ST.groups.filter(g => !(g.name === u.name && g.members.length === 0));
  ST.users = ST.users.filter(x => x !== u);
  if (removeHome && getNode(u.home)) fsRm(u.home, tok, { recursive: true, force: true });
  syncAccountFiles();
  addAuthLog('userdel', `delete user '${u.name}'`, { unit: 'systemd-logind.service' });
  if (typeof auditCheckFile === 'function') auditCheckFile('/etc/passwd', 'w', tok);
  usersChanged();
}

function setPassword(name, pw, tok) {
  const u = userByName(name);
  if (!u) throw new AcctError(`passwd: user '${name}' does not exist`);
  if (!tok.root && tok.user !== u.name) throw new AcctError('passwd: You may not view or modify password information for ' + u.name);
  if (u.fixed) throw new AcctError(`passwd: '${MASTER}' password is fixed (1234) in Linux Lab.`);
  if (!pw || pw.length < ST.cfg.pam.minLen) throw new AcctError(`BAD PASSWORD: The password is shorter than ${ST.cfg.pam.minLen} characters`);
  u.pw = pw; u.locked = false; u.pwSet = Date.now();
  syncAccountFiles();
  addAuthLog('passwd', `pam_unix(passwd:chauthtok): password changed for ${u.name}`, { unit: 'systemd-logind.service' });
  if (typeof auditCheckFile === 'function') auditCheckFile('/etc/shadow', 'w', tok);
  usersChanged();
}

function setUserLock(name, lock, tok) {
  if (!tok || !tok.root) throw new AcctError('Permission denied.');
  const u = userByName(name);
  if (!u) throw new AcctError(`usermod: user '${name}' does not exist`);
  if (u.fixed && lock) throw new AcctError(`Cannot lock '${MASTER}' in Linux Lab.`);
  u.locked = !!lock;
  if (!lock) { u.bad = 0; u.lockUntil = 0; }
  syncAccountFiles();
  addAuthLog('usermod', `${lock ? 'lock' : 'unlock'} user '${u.name}' password`, { unit: 'systemd-logind.service' });
  usersChanged();
}

function unlockFaillock(name, tok) {
  if (!tok || !tok.root) throw new AcctError('Permission denied.');
  const u = userByName(name);
  if (!u) throw new AcctError(`faillock: User '${name}' not found`);
  u.bad = 0; u.lockUntil = 0;
  addAuthLog('faillock', `reset failure record for user ${u.name}`, { unit: 'systemd-logind.service' });
  usersChanged();
}

function createGroup(name, tok) {
  if (!tok || !tok.root) throw new AcctError('Permission denied.');
  if (!/^[a-z_][a-z0-9_-]{0,30}$/.test(name)) throw new AcctError(`groupadd: '${name}' is not a valid group name`);
  if (groupByName(name)) throw new AcctError(`groupadd: group '${name}' already exists`);
  const gid = Math.max(1000, ...ST.groups.map(g => g.gid)) + 1;
  ST.groups.push({ gid, name, members: [] });
  syncAccountFiles();
  addAuthLog('groupadd', `group added to /etc/group: name=${name}, GID=${gid}`);
  usersChanged();
}

function deleteGroup(name, tok) {
  if (!tok || !tok.root) throw new AcctError('Permission denied.');
  const g = groupByName(name);
  if (!g) throw new AcctError(`groupdel: group '${name}' does not exist`);
  if (['root', 'sudo', 'adm', 'shadow', MASTER].includes(g.name)) throw new AcctError(`groupdel: cannot remove essential group '${g.name}'`);
  ST.groups = ST.groups.filter(x => x !== g);
  syncAccountFiles();
  addAuthLog('groupdel', `group '${g.name}' removed from /etc/group`);
  usersChanged();
}

function addUserToGroup(group, user, tok, quiet) {
  if (!tok || !tok.root) throw new AcctError('Permission denied.');
  const g = groupByName(group), u = userByName(user);
  if (!g) throw new AcctError(`group '${group}' does not exist`);
  if (!u) throw new AcctError(`user '${user}' does not exist`);
  if (!g.members.includes(u.name)) g.members.push(u.name);
  syncAccountFiles();
  if (!quiet) addAuthLog('usermod', `add '${u.name}' to group '${g.name}'`);
  usersChanged();
}

function removeUserFromGroup(group, user, tok) {
  if (!tok || !tok.root) throw new AcctError('Permission denied.');
  const g = groupByName(group), u = userByName(user);
  if (!g) throw new AcctError(`group '${group}' does not exist`);
  if (!u) throw new AcctError(`user '${user}' does not exist`);
  if (u.fixed && (g.name === 'sudo' || g.name === 'adm')) throw new AcctError(`Cannot remove '${MASTER}' from '${g.name}' in Linux Lab.`);
  g.members = g.members.filter(m => m !== u.name);
  syncAccountFiles();
  addAuthLog('gpasswd', `user ${u.name} removed from ${g.name}`);
  usersChanged();
}

function usersChanged() { saveState(); bus.emit('users'); }
