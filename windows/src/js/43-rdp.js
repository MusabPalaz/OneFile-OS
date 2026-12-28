// ---------- Remote Desktop: the student's own computer connects to WINLAB-PC ----------
// The client window is NOT part of WINLAB-PC: it plays the Remote Desktop app on the student's laptop
// (STUDENT-LAPTOP, 192.168.1.50). It can only reach WINLAB-PC; WINLAB-PC itself can't go anywhere.
const RDP = { el: null, body: null, bar: null, seq: 0, lastTarget: '', lastUser: '', busy: false };

function rdpConnErr(target) {
  return 'Remote Desktop can\'t connect to the remote computer for one of these reasons:\n\n1) Remote access to the server is not enabled\n2) The remote computer is turned off\n3) The remote computer is not available on the network\n\nMake sure the remote computer is turned on and connected to the network, and that remote access is enabled.\n\nError code: 0x204\nExtended error code: 0x0\n\n' +
    'Windows Lab - things to check on WINLAB-PC:\n• Settings > System > Remote Desktop is On\n• "netstat -an | findstr 3389" shows LISTENING\n• the firewall allows "Remote Desktop"\n• the IP address from ipconfig (and the port, if it was changed)';
}
// what the laptop can see on the network
function rdpResolve(str) {
  let s = String(str || '').trim().replace(/^\\\\/, '');
  let port = 3389;
  const m = s.match(/^(.*):(\d{1,5})$/);
  if (m) { s = m[1]; port = +m[2]; }
  const n = netIf();
  const name = lc(s).replace(/\.(lan|local|home)$/, '');
  if (isIp(s)) return { ip: s, port };
  if (name === lc(ST.hostname)) return n.hasIp ? { ip: n.ip, port } : { err: 'notfound' };
  if (name === 'localhost' || name === lc(RDP_CLIENT.ws)) return { ip: RDP_CLIENT.ip, port };
  for (const ip in LAN) if (lc(LAN[ip].name).replace(/\.lan$/, '') === name) return { ip, port };
  if (WORLD[lc(s)]) return { ip: WORLD[lc(s)], port };
  return { err: 'notfound' };
}
// can a TCP connection from the laptop reach the RDP listener of WINLAB-PC?
function rdpReachable(t) {
  const n = netIf();
  if (!RT.on || !n.hasIp || t.ip !== n.ip) return false;
  if (!sameNet(n.ip, RDP_CLIENT.ip, n.mask) || !sameNet(RDP_CLIENT.ip, n.ip, RDP_CLIENT.mask)) return false;
  if (!(ST.cfg.rdp && RT.svc.TermService === 'Running' && t.port === ST.cfg.rdpPort)) return false;
  // the active network uses the Private profile; the built-in "Remote Desktop" rule only opens TCP 3389
  if (ST.cfg.fw.private && !(ST.cfg.fw.rules['Remote Desktop'] && t.port === 3389)) return false;
  return true;
}
function rcmEvent(id, d) { sysEvent('Microsoft-Windows-TerminalServices-RemoteConnectionManager/Operational', 'Microsoft-Windows-TerminalServices-RemoteConnectionManager', id, 4, d || {}, { u: 'S-1-5-20' }); }

// ---------- client window ----------
function openRdpClient(msg) {
  if (RDP.el) { RDP.el.classList.remove('hidden'); if (!RDP.busy) rdpIdle(msg); return; }
  const body = h('div', { class: 'rdpc-body' });
  const head = h('div', { class: 'rdpc-head' },
    h('div', { class: 'dots' }, h('i', { class: 'r', title: 'Close', onclick: () => closeRdpClient() }), h('i', { class: 'y' }), h('i', { class: 'g' })),
    h('div', { class: 'ttl' }, 'Your own computer', h('span', null, 'STUDENT-LAPTOP')));
  const el = h('div', { class: 'rdpc' }, head, body);
  RDP.el = el; RDP.body = body;
  SH.screen.appendChild(el);
  // drag by the title bar
  head.addEventListener('pointerdown', e => {
    if (e.target.tagName === 'I') return;
    const r = el.getBoundingClientRect(), sr = SH.screen.getBoundingClientRect();
    const dx = e.clientX - r.left, dy = e.clientY - r.top;
    const mv = ev => { el.style.left = clamp(ev.clientX - sr.left - dx, 0, sr.width - 80) + 'px'; el.style.top = clamp(ev.clientY - sr.top - dy, 0, sr.height - 40) + 'px'; el.style.transform = 'none'; };
    const up = () => { document.removeEventListener('pointermove', mv); document.removeEventListener('pointerup', up); };
    document.addEventListener('pointermove', mv); document.addEventListener('pointerup', up);
  });
  ['pointerdown', 'keydown', 'contextmenu'].forEach(ev => el.addEventListener(ev, e => e.stopPropagation()));
  rdpIdle(msg);
}
// closing the window abandons a connection attempt in progress
function closeRdpClient() { RDP.gen = (RDP.gen || 0) + 1; RDP.busy = false; if (RDP.el) { RDP.el.remove(); RDP.el = null; } }
function rdpView(...kids) { clear(RDP.body).append(...kids); }
function rdpIdle(msg) {
  const inp = h('input', { value: RDP.lastTarget, placeholder: 'PC name or IP address, e.g. 192.168.1.10', spellcheck: 'false' });
  const go = () => { const v = inp.value.trim(); if (v) rdpConnect(v); };
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
  rdpView(
    h('div', { class: 'who' }, icon('rdp'), h('div', null, h('b', null, RDP_CLIENT.ws), h('div', null, `IP ${RDP_CLIENT.ip} · same home network as WINLAB-PC (192.168.1.0/24)`))),
    msg ? h('div', { class: 'note' }, msg) : null,
    h('label', null, 'Remote Desktop to'), inp,
    h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: go }, 'Connect'), h('button', { class: 'btn', onclick: () => closeRdpClient() }, 'Close')),
    smbIdleSection(),
    h('p', { class: 'hint' }, 'This window is not part of WINLAB-PC. It is your own computer (Remote Desktop and file sharing). It can only reach WINLAB-PC. Find WINLAB-PC\'s IP address with ipconfig.'));
  setTimeout(() => inp.focus(), 50);
}
function rdpBusy(text) { rdpView(h('div', { class: 'busy' }, h('div', { class: 'spin' }), text)); }
function rdpError(text, title) {
  return new Promise(res => rdpView(h('div', { class: 'err' }, h('b', null, title || 'Remote Desktop Connection'), h('div', { class: 'pre' }, text)), h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: () => res() }, 'OK'))));
}
function rdpAsk(title, text, yes, no) {
  return new Promise(res => rdpView(h('div', { class: 'err' }, h('b', null, title), h('div', { class: 'pre' }, text)), h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: () => res(true) }, yes), h('button', { class: 'btn', onclick: () => res(false) }, no))));
}
function rdpCreds(target, nla) {
  return new Promise(res => {
    const u = h('input', { value: RDP.lastUser, placeholder: 'User name', spellcheck: 'false' }), p = h('input', { type: 'password', placeholder: 'Password', autocomplete: 'off' });
    const ok = () => res({ user: u.value.trim(), pw: p.value });
    [u, p].forEach(x => x.addEventListener('keydown', e => { if (e.key === 'Enter') ok(); }));
    rdpView(
      nla ? h('div', { class: 'ctitle' }, 'Enter your credentials') : h('div', { class: 'ctitle' }, `${ST.hostname} sign-in screen`),
      h('div', { class: 'sub' }, nla ? `These credentials will be used to connect to ${target}.` : 'Network Level Authentication is off, so the connection opened first and WINLAB-PC shows its own sign-in screen.'),
      u, p,
      h('div', { class: 'hint' }, `Examples: Master, ${ST.hostname}\\Master, .\\Master`),
      h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: ok }, 'OK'), h('button', { class: 'btn', onclick: () => res(null) }, 'Cancel')));
    setTimeout(() => (u.value ? p : u).focus(), 50);
  });
}
async function rdpCert(target) {
  if (ST.rdpCertOk) return true;
  return new Promise(res => {
    const cb = h('input', { type: 'checkbox' });
    rdpView(h('div', { class: 'err' }, h('b', null, 'The identity of the remote computer cannot be verified. Do you want to connect anyway?'),
      h('div', { class: 'pre' }, `The remote computer could not be authenticated due to problems with its security certificate. It may be unsafe to proceed.\n\nCertificate name\n    Name in the certificate from the remote computer: ${ST.hostname}\n\nCertificate errors\n    The certificate is not from a trusted certifying authority.`)),
      h('label', { class: 'chk' }, cb, 'Don\'t ask me again for connections to this computer'),
      h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: () => { if (cb.checked) { ST.rdpCertOk = true; saveState(); } res(true); } }, 'Yes'), h('button', { class: 'btn', onclick: () => res(false) }, 'No')));
  });
}

// ---------- connect ----------
async function rdpConnect(target) {
  if (RDP.busy) return;
  RDP.busy = true;
  const gen = RDP.gen = (RDP.gen || 0) + 1;
  const live = () => gen === RDP.gen && !!RDP.el;
  try { await rdpConnectInner(target, live); } finally { if (gen === RDP.gen) RDP.busy = false; }
}
async function rdpConnectInner(target, live) {
  RDP.lastTarget = target;
  rdpBusy('Initiating remote connection...');
  await sleep(1200);
  if (!live()) return;
  const t = rdpResolve(target);
  if (t.err) { await rdpError(`Remote Desktop can't find the computer "${target}". This might mean that "${target}" does not belong to the specified network. Verify the computer name and domain that you are trying to connect to.`); return rdpIdle(); }
  fwFromLaptop(t.ip, t.port);   // the firewall sees the attempt (pfirewall.log)
  if (!rdpReachable(t)) { await sleep(1500); await rdpError(rdpConnErr(target)); return rdpIdle(); }
  const cport = randInt(50100, 64900);
  const net = { ip: RDP_CLIENT.ip, port: cport, ws: RDP_CLIENT.ws };
  rcmEvent(261);
  const nla = ST.cfg.rdpNla;
  if (!nla) { rdpBusy('Configuring remote session...'); await sleep(900); }
  const cr = await rdpCreds(target, nla);
  if (!cr) return rdpIdle();
  RDP.lastUser = cr.user;
  const m = cr.user.match(/^(.*)\\(.*)$/);
  const dom = m ? m[1] : '', name = m ? m[2] : cr.user;
  if (!rdpReachable(t)) { await rdpError(rdpConnErr(target)); return rdpIdle(); }
  const type = nla ? 3 : 10;
  if (dom && dom !== '.' && lc(dom) !== lc(ST.hostname)) { ev4625({ user: name, type, net, sub: '0xC0000064' }); await rdpError('The logon attempt failed', 'Your credentials did not work'); return rdpIdle(); }
  if (nla) rdpBusy('Connecting to ' + target + '...');
  await sleep(700);
  if (!live()) return;
  const r = authenticate(name, cr.pw, type, net);
  if (!r.ok) {
    if (nla) await rdpError(r.locked ? 'As a security precaution, the user account has been locked because there were too many logon attempts or password change attempts. Wait a while before trying again, or contact your system administrator or technical support.' : 'The logon attempt failed', 'Your credentials did not work');
    else await rdpError(r.msg, ST.hostname);
    return rdpIdle();
  }
  const u = r.user;
  if (r.mustChange) { ev4625({ user: u.name, type, net, status: '0xC0000224', sub: '0x0', reason: '%%2304' }); await rdpError('You must change your password before signing in for the first time. Sign in at WINLAB-PC itself once to set a new password.'); return rdpIdle(); }
  if (!u.pw) { ev4625({ user: u.name, type, net, status: '0xC000006E', sub: '0xC000006E', reason: 'Account restriction (blank password).' }); await rdpError('Account restrictions are preventing this user from signing in. For example: blank passwords aren\'t allowed, sign-in times are limited, or a policy restriction has been enforced.'); return rdpIdle(); }
  let nlaId = null;
  if (nla) { nlaId = newLogonId(); ev4624({ user: u.name, type: 3, logonId: nlaId, net }); }
  if (!(await rdpCert(target))) { if (nlaId) rdpNlaOff(u.name, nlaId); return rdpIdle(); }
  rcmEvent(1149, { user: u.name, dom: dom === '.' ? '' : dom, ip: RDP_CLIENT.ip });
  // SeRemoteInteractiveLogonRight: Administrators and Remote Desktop Users
  const g = groupsOf(u.name);
  if (!g.includes('Administrators') && !g.includes('Remote Desktop Users')) {
    ev4625({ user: u.name, type: 10, net, status: '0xC000015B', sub: '0x0', reason: 'The user has not been granted the requested logon type at this machine.' });
    if (nlaId) rdpNlaOff(u.name, nlaId);
    await rdpError('To sign in remotely, you need the right to sign in through Remote Desktop Services. By default, members of the Remote Desktop Users group have this right. If the group you\'re in doesn\'t have the right, or if the right has been removed from the Remote Desktop Users group, you need to be granted the right manually.', 'Remote Desktop Connection');
    return rdpIdle();
  }
  // Windows client editions allow only one session at a time
  const cur = RT.session;
  if (cur && lc(cur.user) !== lc(u.name)) {
    const yes = await rdpAsk('Another user is signed in', `${cur.user} is signed in to ${ST.hostname}. Windows 11 allows only one session at a time.\n\nIf you continue, ${cur.user} will be signed out and any unsaved work will be lost. Do you want to sign in anyway?`, 'Yes', 'No');
    if (!yes) { if (nlaId) rdpNlaOff(u.name, nlaId); return rdpIdle(); }
    rdpBusy('Signing out ' + cur.user + '...');
    closeStart(); closeFlyout(); closeMenu(); cancelUac(); closeAllWins();
    await sleep(900);
    logoffCore();
  }
  rdpBusy('Configuring remote session...');
  await sleep(900);
  if (!live()) { if (nlaId) rdpNlaOff(u.name, nlaId); return; }
  if (!RT.on || !rdpReachable(t)) { if (nlaId) rdpNlaOff(u.name, nlaId); await rdpError(rdpConnErr(target)); return rdpIdle(); }
  const station = { name: 'RDP-Tcp#' + (RDP.seq++), ws: RDP_CLIENT.ws, ip: RDP_CLIENT.ip, port: cport, lport: t.port, target, since: Date.now() };
  // the screen goes black, the remote computer's lock screen comes up, then it signs in
  RDP.el.classList.add('hidden');
  const curtain = rdpCurtain('Connecting to ' + target + '...');
  await curtain.ready;
  await sleep(800);
  const s = RT.session;
  closeStart(); closeFlyout(); closeMenu(); cancelUac();
  rdpShowSession(station);
  if (s) {
    // same user: the existing session moves from the console (or from a disconnected state) to this client
    if (!s.disc) { evSessionStation(4779, s, s.remote); lsmEvent(24, s.user, s.remote && s.remote.ip); }
    const ids = emitLogon(u.name, 10, undefined, station);
    Object.assign(s, { remote: station, disc: false, logonId: ids.logonId, linked: ids.linked, type: 10 });
    evSessionStation(4778, s, station);
    lsmEvent(25, s.user, station.ip);
    RT.locked = false; RT.lastInput = Date.now();
    killLogonUI();
    showLock();
    await curtain.done();
    await sleep(700);
    rdpWelcomePanel(s.user);
    await sleep(1400);
    overlay(null); SH.lockEl = null;
    showDesktop();
  } else {
    showLock();
    await curtain.done();
    await sleep(700);
    await signInAs(u.name, station);
  }
  if (nlaId) setTimeout(() => rdpNlaOff(u.name, nlaId), 1500);
  spawnProc({ name: 'rdpclip.exe', path: 'C:\\Windows\\System32\\rdpclip.exe', desc: 'RDP Clipboard Monitor', user: u.name, sess: 1, kind: 'win', mem: 7400, cmd: 'rdpclip' }, true);
  saveState();
}
function rdpNlaOff(user, id) { secEvent(4634, { TargetUserSid: userSid(user), TargetUserName: user, TargetDomainName: ST.hostname, TargetLogonId: id, LogonType: '3' }); }

// ---------- inside the session: the connection bar ----------
function rdpShowSession(station) {
  const st = station || (RT.session && RT.session.remote);
  if (RDP.el) RDP.el.classList.add('hidden');
  if (RDP.bar) RDP.bar.remove();
  RDP.bar = h('div', { class: 'rdpbar', title: 'You are working on WINLAB-PC over Remote Desktop from ' + RDP_CLIENT.ws },
    icon('rdp'), h('span', null, st ? st.target : ST.hostname),
    h('button', { title: 'Disconnect', onclick: e => { e.stopPropagation(); rdpConfirmDisconnect(); } }, '✕'));
  SH.screen.appendChild(RDP.bar);
  renderTaskbar();
}
async function rdpConfirmDisconnect() {
  openRdpClient();
  RDP.el.classList.remove('hidden');
  const ok = await rdpAsk('Remote Desktop Connection', 'Your remote session will be disconnected.\n\nThe programs you opened keep running on WINLAB-PC. Sign in again later (remotely or at WINLAB-PC itself) to continue where you left off.', 'OK', 'Cancel');
  if (!ok) { if (RT.session && RT.session.remote) RDP.el.classList.add('hidden'); return; }
  rdpDisconnect('Disconnected from ' + ST.hostname + '.');
}
// session stays on WINLAB-PC, the client goes away
function rdpDisconnect(msg) {
  const s = RT.session;
  if (!s || !s.remote) return;
  const st = s.remote;
  evSessionStation(4779, s, st);
  lsmEvent(24, s.user, st.ip);
  s.remote = null; s.disc = true;
  for (const p of procsByName('rdpclip.exe')) killProc(p.pid);
  closeStart(); closeFlyout(); closeMenu(); cancelUac();
  RT.locked = true; spawnLogonUI();
  saveState();
  // black screen, then WINLAB-PC's own (console) lock screen appears
  rdpUiEnd(msg, () => showLock());
}
// called when the remote session ended (sign out / shutdown) or the machine died
function rdpDropped(why) {
  for (const p of procsByName('rdpclip.exe')) killProc(p.pid);
  if (RDP.quiet) { if (RDP.bar) { RDP.bar.remove(); RDP.bar = null; } return; }   // signOut() runs its own transition
  rdpUiEnd(why === 'logoff' ? 'Your remote session has ended.' : 'Your Remote Desktop Services session has ended.\n\nThe connection to the remote computer was lost, possibly due to network connectivity problems.');
}
async function rdpUiEnd(msg, behindCurtain) {
  if (RDP.el) RDP.el.classList.add('hidden');
  const c = rdpCurtain();
  await c.ready;
  if (RDP.bar) { RDP.bar.remove(); RDP.bar = null; }
  if (behindCurtain) behindCurtain();
  await sleep(600);
  await c.done();
  openRdpClient(msg);
}
// full-screen black layer used while the view switches between the remote session and the console
function rdpCurtain(text) {
  const c = h('div', { class: 'rdpcurtain' }, text ? h('div', { class: 'msg' }, h('div', { class: 'spin' }), text) : null);
  SH.screen.appendChild(c);
  void c.offsetWidth; c.classList.add('on');
  // wait for the fade itself (slow machines may lag), with a timeout as a fallback
  // if the fade hasn't finished in time it jumps to its end state, so nothing switches before the screen is black
  const fade = () => new Promise(res => { let fin = false; const f = () => { if (fin) return; fin = true; c.removeEventListener('transitionend', f); res(); }; c.addEventListener('transitionend', f); setTimeout(() => { c.style.transition = 'none'; f(); }, 900); });
  const ready = fade().then(() => sleep(200));   // resolves once the screen is fully black
  return { el: c, ready, async done() { await ready; c.style.transition = ''; void c.offsetWidth; c.classList.remove('on'); await fade(); c.remove(); } };
}
// the "Welcome" spinner on the lock screen while the session is handed to the remote client
function rdpWelcomePanel(user) {
  const lock = SH.lockEl;
  if (!lock) return;
  lock.classList.add('up');
  for (const x of $$('.userlist, .lockicons', lock)) x.remove();
  clear($('.signin', lock)).append(h('div', { class: 'avatar' }, icon('user')), h('div', { class: 'uname' }, user),
    h('div', { class: 'spin', style: { width: '28px', height: '28px', borderRadius: '50%', border: '3px solid rgba(255,255,255,.3)', borderTopColor: '#fff', animation: 'spin 1s linear infinite' } }), h('div', null, 'Welcome'));
}
// a running connection breaks when the listener or the network goes away
function rdpWatch() {
  const s = RT.session;
  if (!s || !s.remote) return;
  const n = netIf();
  if (!RT.on || !n.hasIp || !ST.cfg.rdp || RT.svc.TermService !== 'Running' || !sameNet(n.ip, RDP_CLIENT.ip, n.mask)) rdpDisconnect('Your Remote Desktop Services session has ended.\n\nThe connection to the remote computer was lost, possibly due to network connectivity problems.');
}
['svc', 'cfg', 'net', 'devices'].forEach(t => bus.on(t, () => setTimeout(rdpWatch, 0)));
