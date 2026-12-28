// ---------- shell: screens, desktop, taskbar, start, tray ----------
const SH = { screen: null, wall: null, desk: null, icons: null, taskbar: null, overlay: null, lockEl: null, start: null, flyout: null, taskview: null };
function shellInit() {
  SH.screen = $('#screen');
  clear(SH.screen);
  SH.wall = h('div', { class: 'wall' });
  SH.icons = h('div', { class: 'dicons', tabindex: -1 });
  WM.layer = h('div', { class: 'winlayer', style: { position: 'absolute', inset: '0', pointerEvents: 'none' } });
  SH.desk = h('div', { class: 'desktop hidden' }, SH.icons, WM.layer);
  SH.taskbar = h('div', { class: 'taskbar hidden' });
  SH.screen.append(SH.wall, SH.desk, SH.taskbar);
  applyDisplayScale();
  const st = document.createElement('style'); st.textContent = '.winlayer > .win { pointer-events: auto; }'; document.head.appendChild(st);
  SH.desk.addEventListener('contextmenu', e => { if (e.target === SH.desk || e.target === SH.icons) { e.preventDefault(); desktopMenu(e); } });
  SH.desk.addEventListener('pointerdown', e => { if (e.target === SH.desk || e.target === SH.icons) startDeskLasso(e); });
  SH.desk.addEventListener('dragover', e => {
    if (RT.session && e.dataTransfer && e.dataTransfer.types && Array.from(e.dataTransfer.types).includes('Files')) {
      e.preventDefault();
    }
  });
  SH.desk.addEventListener('drop', e => {
    if (RT.session && e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length && typeof importHostFilesToDir === 'function') {
      e.preventDefault();
      importHostFilesToDir(deskDir(), e.dataTransfer.files, null);
    }
  });
  initDeskKeys();
  ['pointerdown', 'keydown', 'pointermove'].forEach(ev => document.addEventListener(ev, () => { RT.lastInput = Date.now(); }, true));
  document.addEventListener('contextmenu', e => { if (!e.target.closest('input, textarea')) e.preventDefault(); });
  window.addEventListener('beforeunload', () => { if (ST && RT.on) { ST.lastAlive = Date.now(); saveNow(); } });
  bus.on('fs', debounce(() => { if (RT.session) renderDesktopIcons(); }, 100));
  bus.on('usb', () => { renderTaskbar(); });
  bus.on('net', () => renderTaskbar());
  bus.on('cfg', () => { applyTheme(); renderTaskbar(); if (RT.session) renderDesktopIcons(); });
  bus.on('programs', () => renderTaskbar());
  ['fullscreenchange', 'webkitfullscreenchange'].forEach(ev => document.addEventListener(ev, () => renderTaskbar()));
  setInterval(() => { if (RT.on) { ST.lastAlive = Date.now(); saveState(); } }, 20000);
  setInterval(tickClock, 1000);
  setInterval(() => { if (RT.on) { tickProcs(); bus.emit('tick'); } }, 1500);
  setInterval(() => { if (RT.on) schedTick(); }, 1000);
  setInterval(inactivityCheck, 1000);
}
// ---------- full screen (hides the browser's address bar and tabs; Esc leaves it) ----------
const fsElement = () => document.fullscreenElement || document.webkitFullscreenElement || null;
function enterFullscreen() {
  if (fsElement()) return;
  const d = document.documentElement;
  try { const r = (d.requestFullscreen || d.webkitRequestFullscreen || (() => null)).call(d); if (r && r.catch) r.catch(() => {}); } catch (e) {}
}
function exitFullscreen() {
  try { const r = (document.exitFullscreen || document.webkitExitFullscreen || (() => null)).call(document); if (r && r.catch) r.catch(() => {}); } catch (e) {}
}
function toggleFullscreen() { if (fsElement()) exitFullscreen(); else enterFullscreen(); }
// browsers only allow full screen right after a click or key press, so the first one at the lock screen does it
let fsAuto = true;
function autoFullscreen() { if (fsAuto) { fsAuto = false; enterFullscreen(); } }
function overlay(el) { if (SH.overlay) SH.overlay.remove(); SH.overlay = el; if (el) SH.screen.appendChild(el); }
function tickClock() {
  if (SH.lockEl) { const t = $('.clock .t', SH.lockEl), d = $('.clock .d', SH.lockEl); if (t) { t.textContent = fmtDT(Date.now(), 'time').replace(/ [AP]M$/, ''); d.textContent = fmtDT(Date.now(), 'long'); } }
  const c = $('.tray.clock', SH.taskbar);
  if (c) { c.children[0].textContent = fmtDT(Date.now(), 'time'); c.children[1].textContent = fmtDT(Date.now(), 'date'); }
}
function inactivityCheck() {
  const lim = ST && ST.cfg.gp.inactivity;
  if (!lim || !RT.session || RT.locked || !RT.on) return;
  if (Date.now() - RT.lastInput > lim * 1000) lockWorkstation();
}

// ---------- boot ----------
async function powerOn() {
  overlay(null); closeAllWins();
  SH.desk.classList.add('hidden'); SH.taskbar.classList.add('hidden');
  const b = h('div', { class: 'boot' }, h('div', { style: { display: 'flex', flexDirection: 'column', alignItems: 'center' } }, h('div', { class: 'logo' }, h('i'), h('i'), h('i'), h('i')), h('div', { class: 'spin' })));
  overlay(b);
  await sleep(1600);
  if (ST.upd.pending.length) {
    const msg = h('div', { class: 'msg' }, 'Working on updates 0%'), sub = h('div', { class: 'sub' }, 'Don\'t turn off your PC. This will take a while.');
    clear(b).appendChild(h('div', { style: { display: 'flex', flexDirection: 'column', alignItems: 'center' } }, h('div', { class: 'spin' }), msg, sub));
    for (let p = 0; p <= 100; p += randInt(7, 19)) { msg.textContent = `Working on updates ${Math.min(100, p)}%`; await sleep(380); }
    finishPendingUpdates();
  }
  bootCore();
  if (ST.bugcheck) { sysEvent('System', 'BugCheck', 1001, 2, { msg: `The computer has rebooted from a bugcheck.  The bugcheck was: 0x000000ef (0xffffb10c${hex(randInt(0x1000000, 0xfffffff))}, 0x0000000000000000, 0x0000000000000000, 0x0000000000000000). A dump was saved in: C:\\Windows\\MEMORY.DMP. Report Id: ${guid().toLowerCase()}.` }, { u: 'S-1-5-18' }); ST.bugcheck = false; }
  await sleep(500);
  showLock();
}
// ---------- lock / sign-in ----------
let lastUser = MASTER;
function showLock(msg) {
  SH.desk.classList.toggle('hidden', !RT.session); SH.taskbar.classList.toggle('hidden', !RT.session);
  closeStart(); closeFlyout(); closeTaskView();
  const th = (ST && ST.cfg && ST.cfg.theme) || {};
  const lockWallCls = 'wall' + (th.wall && th.wall !== 'bloom' ? ' w-' + th.wall : '');
  const lock = h('div', { class: 'lock' }, h('div', { class: lockWallCls }), h('div', { class: 'clock' }, h('div', { class: 't' }), h('div', { class: 'd' })), h('div', { class: 'hint' }, 'Click or press any key to sign in'), h('div', { class: 'blur' }));
  const panel = h('div', { class: 'signin' });
  lock.appendChild(panel);
  SH.lockEl = lock;
  overlay(lock);
  tickClock();
  const up = () => { if (lock.classList.contains('up')) return; lock.classList.add('up'); showSignIn(panel, msg); document.removeEventListener('keydown', kd); };
  const kd = e => { if (SH.lockEl === lock) { if (e.key !== 'Escape') autoFullscreen(); up(); } };
  lock.addEventListener('click', e => { autoFullscreen(); if (!lock.classList.contains('up')) up(); });
  document.addEventListener('keydown', kd);
  if (msg) up();
}
function showSignIn(panel, msg) {
  const lock = SH.lockEl;
  const locked = !!RT.session;
  const g = ST.cfg.gp;
  if ((g.legalTitle || g.legalText) && !panel.dataset.noticed) {
    clear(panel).append(h('div', { style: { fontSize: '24px', fontWeight: 600 } }, g.legalTitle || ''), h('div', { style: { maxWidth: '460px', textAlign: 'center', whiteSpace: 'pre-wrap' } }, g.legalText || ''), h('button', { class: 'okbtn', onclick: e => { e.stopPropagation(); panel.dataset.noticed = '1'; showSignIn(panel, msg); } }, 'OK'));
    return;
  }
  const hideName = g.hideLastUser && !locked;
  let who = locked ? RT.session.user : (userByName(lastUser) && !userByName(lastUser).disabled ? userByName(lastUser).name : MASTER);
  clear(panel);
  for (const x of $$('.userlist, .lockicons', lock)) x.remove();
  const nameInp = hideName ? h('input', { type: 'text', placeholder: 'User name', style: { width: '300px', height: '36px', borderRadius: '4px', border: '0', padding: '0 10px', color: '#000' } }) : null;
  const pw = h('input', { type: 'password', placeholder: 'Password', autocomplete: 'off' });
  const go = h('button', { title: 'Submit', onclick: e => { e.stopPropagation(); submit(); } }, icon('arrowr'));
  const err = h('div', { class: 'err' });
  panel.append(
    h('div', { class: 'avatar' }, icon('user')),
    hideName ? nameInp : h('div', { class: 'uname' }, who),
    locked ? h('div', { class: 'small' }, 'Locked') : null,
    h('div', { class: 'pwrow' }, pw, go), err,
    h('div', { class: 'small', style: { opacity: .7 } }, 'Sign-in options: Password'));
  pw.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') submit(); });
  if (nameInp) nameInp.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') pw.focus(); });
  setTimeout(() => (nameInp || pw).focus(), 80);
  if (msg) err.textContent = msg;
  if (!locked && !hideName) {
    const list = h('div', { class: 'userlist' });
    for (const u of signInUsers()) list.appendChild(h('button', { class: lc(u.name) === lc(who) ? 'on' : '', onclick: e => { e.stopPropagation(); lastUser = u.name; showSignIn(panel); } }, h('div', { class: 'avatar' }, icon('user')), u.name));
    lock.appendChild(list);
  }
  const inRdp = RT.session && RT.session.remote;
  lock.appendChild(h('div', { class: 'lockicons' },
    inRdp ? null : h('button', { title: 'Windows Lab: your own computer (Remote Desktop, shared folders)', onclick: e => { e.stopPropagation(); openRdpClient(); } }, icon('rdp')),
    h('button', { title: 'Network', onclick: e => e.stopPropagation() }, icon(netStatus() === 'ok' ? 'nettray' : 'netoff')),
    h('button', { title: 'Power', onclick: e => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); contextMenu(r.left - 60, r.top - 4, [{ label: 'Shut down', icon: 'power', action: () => powerAction('shutdown') }, { label: 'Restart', icon: 'restart', action: () => powerAction('restart') }], null, { upFrom: r.top - 4 }); } }, icon('power'))));
  async function submit() {
    const name = hideName ? nameInp.value.trim().replace(/^\.\\|^.*\\/, '') : who;
    if (!name) return;
    go.disabled = true;
    const r = authenticate(name, pw.value, locked ? 7 : 2);
    if (!r.ok) {
      clear(panel).append(h('div', { class: 'avatar' }, icon('user')), h('div', { class: 'err', style: { fontSize: '15px' } }, r.msg), h('button', { class: 'okbtn', onclick: e => { e.stopPropagation(); showSignIn(panel); } }, 'OK'));
      for (const x of $$('.userlist', lock)) x.remove();
      setTimeout(() => { const b = $('.okbtn', panel); if (b) b.focus(); }, 50);
      return;
    }
    if (r.mustChange) { changePwFirst(panel, r.user, pw.value); return; }
    lastUser = r.user.name;
    if (locked) {
      if (lc(r.user.name) !== lc(RT.session.user)) { showSignIn(panel, 'Only ' + RT.session.user + ' can unlock this computer.'); return; }
      unlockCore(r.user.name);
      overlay(null); SH.lockEl = null; showDesktop();
    } else signInAs(r.user.name);
  }
}
function changePwFirst(panel, u, oldPw) {
  clear(panel);
  const a = h('input', { type: 'password', placeholder: 'New password' }), b = h('input', { type: 'password', placeholder: 'Confirm password' });
  const err = h('div', { class: 'err' });
  const st = { width: '300px', height: '36px', borderRadius: '4px', border: '0', padding: '0 10px', color: '#000' };
  Object.assign(a.style, st); Object.assign(b.style, st);
  panel.append(h('div', { class: 'avatar' }, icon('user')), h('div', { class: 'uname' }, u.name), h('div', null, 'The user\'s password must be changed before signing in.'), a, b, err,
    h('button', { class: 'okbtn', onclick: e => { e.stopPropagation(); go(); } }, 'OK'));
  [a, b].forEach(x => x.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') go(); }));
  setTimeout(() => a.focus(), 50);
  function go() {
    if (a.value !== b.value) { err.textContent = 'The passwords don\'t match.'; return; }
    try { u.mustChange = false; setPassword(u.name, a.value, makeToken(u.name), true); } catch (e) { u.mustChange = true; err.textContent = e.message; return; }
    clear(panel).append(h('div', null, 'Your password has been changed.'), h('button', { class: 'okbtn', onclick: ev => { ev.stopPropagation(); signInAs(u.name); } }, 'OK'));
  }
}
async function signInAs(name, remote) {
  const lock = SH.lockEl;
  lock.classList.add('up');
  const panel = $('.signin', lock);
  for (const x of $$('.userlist, .lockicons', lock)) x.remove();
  const res = logonCore(name, remote);
  clear(panel).append(h('div', { class: 'avatar' }, icon('user')), h('div', { class: 'uname' }, name), h('div', { class: 'spin', style: { width: '28px', height: '28px', borderRadius: '50%', border: '3px solid rgba(255,255,255,.3)', borderTopColor: '#fff', animation: 'spin 1s linear infinite' } }), h('div', null, 'Welcome'));
  await sleep(1100);
  if (res.first) {
    const b = h('div', { class: 'boot', style: { background: '#0a3d7a' } }, h('div', { style: { textAlign: 'center' } }, h('div', { class: 'msg', style: { fontSize: '34px' } }, 'Hi'), h('div', { class: 'sub', style: { fontSize: '16px' } }, 'We\'re getting things ready for you')));
    overlay(b); await sleep(1700);
    clear(b.firstChild).append(h('div', { class: 'msg', style: { fontSize: '26px' } }, 'This might take a few minutes'), h('div', { class: 'sub' }, 'Don\'t turn off your PC'));
    await sleep(1500);
  }
  overlay(null); SH.lockEl = null;
  showDesktop();
  setTimeout(() => { if (RT.session && lc(RT.session.user) === lc(name)) { runStartup(name); schedEvent('logon', name); } }, 900);
}
function applyTheme() {
  if (!SH.screen || !ST) return;
  const th = (ST.cfg && ST.cfg.theme) || {};
  const wallCls = 'wall' + (th.wall && th.wall !== 'bloom' ? ' w-' + th.wall : '');
  SH.screen.classList.toggle('dark-theme', !!th.dark);
  if (SH.wall) SH.wall.className = wallCls;
  if (SH.lockEl) {
    const lw = $('.wall', SH.lockEl);
    if (lw) lw.className = wallCls;
  }
  applyDisplayScale();
}
function showDesktop() {
  applyTheme();
  SH.desk.classList.remove('hidden'); SH.taskbar.classList.remove('hidden');
  renderDesktopIcons(); renderTaskbar();
}
function lockWorkstation() {
  if (!RT.session || RT.locked) return;
  lockCore(); closeStart(); closeFlyout(); closeTaskView(); closeMenu(); cancelUac();
  showLock();
}
async function signOut() {
  closeStart(); closeFlyout(); closeTaskView(); cancelUac();
  const n = WM.wins.filter(w => w.proc).length;
  closeAllWins();
  overlay(h('div', { class: 'boot', style: { background: '#0a3d7a' } }, h('div', { style: { display: 'flex', flexDirection: 'column', alignItems: 'center' } }, h('div', { class: 'spin' }), h('div', { class: 'msg' }, 'Signing out'))));
  await sleep(n ? 1300 : 900);
  const wasRdp = !!(RT.session && RT.session.remote);
  let curtain = null;
  if (wasRdp) { RDP.quiet = true; curtain = rdpCurtain(); await curtain.ready; }
  logoffCore();
  RDP.quiet = false;
  SH.desk.classList.add('hidden'); SH.taskbar.classList.add('hidden');
  showLock();
  if (curtain) { await sleep(600); await curtain.done(); openRdpClient('Your remote session has ended.'); }
}
async function powerAction(kind, proc) {
  closeStart(); closeFlyout(); closeTaskView(); closeMenu(); cancelUac();
  closeAllWins();
  overlay(h('div', { class: 'boot', style: { background: '#0a3d7a' } }, h('div', { style: { display: 'flex', flexDirection: 'column', alignItems: 'center' } }, h('div', { class: 'spin' }), h('div', { class: 'msg' }, kind === 'restart' ? 'Restarting' : 'Shutting down'))));
  await sleep(1800);
  shutdownCore(kind, proc);
  SH.desk.classList.add('hidden'); SH.taskbar.classList.add('hidden');
  if (kind === 'restart') { overlay(h('div', { class: 'boot' })); await sleep(700); powerOn(); }
  else showPowerOff();
}
function showPowerOff() {
  overlay(h('div', { class: 'poweroff' }, h('div', null,
    h('h2', null, 'WINLAB-PC is turned off'),
    h('p', null, 'Your changes are saved in this browser. Turn the computer on again whenever you like.'),
    h('div', { class: 'row' },
      h('button', { class: 'pbtn primary', onclick: () => powerOn() }, icon('power'), 'Power on'),
      h('button', { class: 'pbtn', onclick: () => resetLab() }, icon('recovery'), 'Reset Windows Lab')))));
}
async function resetLab() {
  const ok = await new Promise(res => {
    const box = h('div', { class: 'poweroff' }, h('div', null, h('h2', null, 'Reset Windows Lab?'), h('p', null, 'This removes everything you did in this lab (users, files, settings, event logs) and starts a brand-new computer.'),
      h('div', { class: 'row' }, h('button', { class: 'pbtn primary', onclick: () => res(true) }, 'Reset'), h('button', { class: 'pbtn', onclick: () => res(false) }, 'Cancel'))));
    overlay(box);
  });
  if (!ok) { if (RT.on) { overlay(null); } else showPowerOff(); return; }
  wipeState();
  location.reload();
}
async function bsod(stop) {
  closeAllWins(); closeStart(); closeMenu(); cancelUac();
  if (RT.session && RT.session.remote) rdpDropped('lost');
  RT.on = false; RT.procs = []; RT.session = null;
  ST.bugcheck = true; ST.lastAlive = Date.now(); saveNow();
  const pct = h('span', null, '0');
  overlay(h('div', { class: 'boot', style: { background: '#0e6bb8', placeItems: 'center start', padding: '0 12%' } }, h('div', { style: { maxWidth: '760px' } },
    h('div', { style: { fontSize: '120px', lineHeight: 1, marginBottom: '30px' } }, ':('),
    h('div', { style: { fontSize: '26px', lineHeight: 1.4 } }, 'Your device ran into a problem and needs to restart. We\'re just collecting some error info, and then we\'ll restart for you.'),
    h('div', { style: { fontSize: '26px', margin: '26px 0' } }, pct, '% complete'),
    h('div', { style: { fontSize: '14px' } }, 'For more information about this issue and possible fixes, search online for the stop code.', h('br'), h('br'), 'Stop code: ' + (stop || 'CRITICAL_PROCESS_DIED')))));
  for (let p = 0; p <= 100; p += 20) { pct.textContent = p; await sleep(700); }
  overlay(h('div', { class: 'boot' })); await sleep(800);
  powerOn();
}

// ---------- desktop icons, marquee selection & drag-and-drop ----------
const DESK_CW = 90, DESK_CH = 90;
let deskSel = new Set(), deskAnchor = null, deskItems = [];

function deskDir() { return 'C:\\Users\\' + RT.session.user + '\\Desktop'; }
function userDeskPos() {
  ST.deskPos = ST.deskPos || {};
  const u = lc(RT.session.user);
  ST.deskPos[u] = ST.deskPos[u] || {};
  return ST.deskPos[u];
}
function deskGridBounds() {
  const r = SH.icons ? localRect(SH.icons) : { width: 0, height: 0, left: 6, top: 8 };
  const w = r.width || Math.max(360, screenW() - 12);
  const hh = r.height || Math.max(280, screenH() - 64);
  return {
    left: r.left || 6,
    top: r.top || 8,
    maxCols: Math.max(1, Math.floor(w / DESK_CW)),
    maxRows: Math.max(1, Math.floor(hh / DESK_CH)),
  };
}
function nearestFreeCell(dc, dr, occupied, maxCols, maxRows) {
  dc = clamp(dc, 0, maxCols - 1);
  dr = clamp(dr, 0, maxRows - 1);
  if (!occupied.has(dc + ',' + dr)) return { c: dc, r: dr };
  let best = null, bestDist = Infinity;
  for (let c = 0; c < maxCols; c++) {
    for (let r = 0; r < maxRows; r++) {
      if (occupied.has(c + ',' + r)) continue;
      const d = (c - dc) * (c - dc) + (r - dr) * (r - dr);
      if (d < bestDist) { bestDist = d; best = { c, r }; }
    }
  }
  return best || { c: dc, r: dr };
}
function paintDeskSel() {
  for (const it of deskItems) it.el.classList.toggle('sel', deskSel.has(it.key));
}
function selectedDeskItems() { return deskItems.filter(it => deskSel.has(it.key)); }
function selectedDeskPaths() { return selectedDeskItems().filter(it => it.path).map(it => it.path); }

function initDeskKeys() {
  SH.icons.addEventListener('keydown', e => {
    if (!RT.session || e.target.tagName === 'INPUT') return;
    if ((e.ctrlKey || e.metaKey) && lc(e.key) === 'a') {
      e.preventDefault();
      deskSel = new Set(deskItems.map(x => x.key));
      paintDeskSel();
      return;
    }
    const selPaths = selectedDeskPaths();
    if ((e.ctrlKey || e.metaKey) && lc(e.key) === 'c' && selPaths.length) { e.preventDefault(); RT.clip = { paths: selPaths, cut: false }; return; }
    if ((e.ctrlKey || e.metaKey) && lc(e.key) === 'x' && selPaths.length) { e.preventDefault(); RT.clip = { paths: selPaths, cut: true }; return; }
    if ((e.ctrlKey || e.metaKey) && lc(e.key) === 'v' && RT.clip) { e.preventDefault(); pasteInto(deskDir(), null); return; }
    if (e.key === 'Delete' && selPaths.length) { e.preventDefault(); deletePaths(selPaths); return; }
    if (e.key === 'Enter') {
      const sel = selectedDeskItems();
      if (sel.length) { e.preventDefault(); sel.forEach(it => it.open()); }
      return;
    }
    if (e.key === 'F2') {
      const sel = selectedDeskItems();
      if (sel.length === 1 && sel[0].path) { e.preventDefault(); renameDesktop(sel[0].el, sel[0]); }
    }
  });
}

function startDeskLasso(e) {
  if (e.button !== 0) return;
  closeFlyout(); closeStart(); closeMenu();
  if (SH.icons && SH.icons.focus) SH.icons.focus();
  const ctrl = e.ctrlKey || e.metaKey;
  const shift = e.shiftKey;
  const additive = ctrl || shift;
  const baseSel = new Set(deskSel);
  if (!additive) { deskSel.clear(); paintDeskSel(); }

  const s = uiScale();
  const sx = e.clientX / s, sy = e.clientY / s;
  const dr = localRect(SH.desk);
  const deskW = dr.width || screenW();
  const deskH = dr.height || screenH();
  const boxes = deskItems.map(it => {
    const b = localRect(it.el);
    if (b.width > 0 && b.height > 0) return { key: it.key, left: b.left, top: b.top, right: b.right, bottom: b.bottom };
    const lx = (dr.left || 0) + 6 + it.col * DESK_CW;
    const ly = (dr.top || 0) + 8 + it.row * DESK_CH;
    return { key: it.key, left: lx, top: ly, right: lx + 84, bottom: ly + 78 };
  });
  let lasso = null;
  const mv = ev => {
    const scx = ev.clientX / s, scy = ev.clientY / s;
    const dx = scx - sx, dy = scy - sy;
    if (!lasso && Math.hypot(dx, dy) < 4) return;
    if (!lasso) { lasso = h('div', { class: 'desk-lasso' }); SH.desk.appendChild(lasso); }
    const cx = clamp(scx, dr.left, dr.left + deskW);
    const cy = clamp(scy, dr.top, dr.top + deskH);
    const x1 = Math.min(sx, cx), y1 = Math.min(sy, cy), x2 = Math.max(sx, cx), y2 = Math.max(sy, cy);
    Object.assign(lasso.style, {
      left: (x1 - dr.left) + 'px',
      top: (y1 - dr.top) + 'px',
      width: (x2 - x1) + 'px',
      height: (y2 - y1) + 'px',
    });
    const next = additive ? new Set(baseSel) : new Set();
    for (const b of boxes) {
      const hit = b.left < x2 && b.right > x1 && b.top < y2 && b.bottom > y1;
      if (!hit) continue;
      if (ctrl) { if (baseSel.has(b.key)) next.delete(b.key); else next.add(b.key); }
      else next.add(b.key);
    }
    deskSel = next;
    paintDeskSel();
  };
  const up = () => {
    if (lasso) lasso.remove();
    window.removeEventListener('pointermove', mv);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
  };
  window.addEventListener('pointermove', mv);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
}

function canWinDropToDir(paths, dstDir, copyMode) {
  if (!paths.length || !dstDir) return false;
  const dst = lc(canonical(dstDir));
  return paths.some(p => {
    if (!p || p === '__sys__') return false;
    const sp = lc(canonical(p));
    if (sp === dst || (dst + '\\').startsWith(sp + '\\')) return false;
    return copyMode || lc(parentPath(p)) !== dst;
  });
}

function hitTestWinDrop(clientX, clientY, dragPaths, dragDeskItems, copyMode) {
  const fromDesktop = !!(dragDeskItems && dragDeskItems.length);
  const realPaths = dragPaths.filter(p => p && p !== '__sys__');
  let hitEl = typeof document.elementFromPoint === 'function' ? document.elementFromPoint(clientX, clientY) : null;
  if (hitEl) {
    for (let cur = hitEl; cur && cur !== document.body; cur = cur.parentElement) {
      if (cur.__dropTarget) {
        const raw = typeof cur.__dropTarget === 'function' ? cur.__dropTarget() : cur.__dropTarget;
        if (raw) {
          if (raw.iconIt && dragDeskItems && dragDeskItems.includes(raw.iconIt)) break;
          if (raw.kind === 'bin' && realPaths.length) return Object.assign({}, raw, { hl: cur });
          if (raw.kind === 'dir' && canWinDropToDir(realPaths, raw.dir, copyMode)) return Object.assign({}, raw, { hl: cur });
        }
      }
      if (cur.classList && cur.classList.contains('win')) return { kind: 'none' };
    }
  } else {
    // Fallback hit-test for headless test environments without elementFromPoint
    const openWins = WM.wins.filter(w => !w.min && !w.closed).sort((a, b) => (+b.el.style.zIndex || 0) - (+a.el.style.zIndex || 0));
    for (const w of openWins) {
      const wr = w.el.getBoundingClientRect();
      if (wr.width > 0 && clientX >= wr.left && clientX <= wr.right && clientY >= wr.top && clientY <= wr.bottom) {
        if (w.__dropTarget) {
          const raw = typeof w.__dropTarget === 'function' ? w.__dropTarget(clientX, clientY) : w.__dropTarget;
          if (raw && raw.kind === 'bin' && realPaths.length) return raw;
          if (raw && raw.kind === 'dir' && canWinDropToDir(realPaths, raw.dir, copyMode)) return raw;
        }
        return { kind: 'none' };
      }
    }
    const gb = deskGridBounds();
    for (const it of deskItems) {
      if (dragDeskItems && dragDeskItems.includes(it)) continue;
      const b = it.el.getBoundingClientRect();
      const left = b.width > 0 ? b.left : gb.left + it.col * DESK_CW;
      const top = b.height > 0 ? b.top : gb.top + it.row * DESK_CH;
      const right = b.width > 0 ? b.right : left + 84;
      const bottom = b.height > 0 ? b.bottom : top + 78;
      if (clientX >= left && clientX <= right && clientY >= top && clientY <= bottom && it.el.__dropTarget) {
        const raw = it.el.__dropTarget;
        if (raw.kind === 'bin' && realPaths.length) return Object.assign({}, raw, { hl: it.el });
        if (raw.kind === 'dir' && canWinDropToDir(realPaths, raw.dir, copyMode)) return Object.assign({}, raw, { hl: it.el });
      }
    }
  }
  if (fromDesktop) return { kind: 'grid' };
  if (canWinDropToDir(realPaths, deskDir(), copyMode)) return { kind: 'dir', dir: deskDir(), label: 'Desktop', deskDrop: true };
  return { kind: 'none' };
}

async function executeWinDrop(paths, target, ev) {
  const realPaths = paths.filter(p => p && p !== '__sys__');
  if (!realPaths.length || !target) return;
  if (target.kind === 'bin') {
    const hasUsb = realPaths.some(p => { const w = walk(p); return w && w.drive.kind === 'usb'; });
    if (hasUsb) { await deletePaths(realPaths, target.win); return; }
    for (const p of realPaths) {
      try { await withAdmin(tok => fsDelete(p, tok, { toBin: true }), target.win, 'File Access Denied'); }
      catch (err) { await errBox(err.message, target.win, 'Delete File'); }
    }
    renderDesktopIcons();
    return;
  }
  if (target.kind === 'dir') {
    const gb = deskGridBounds();
    const posMap = userDeskPos();
    const occupied = new Set(deskItems.map(it => it.col + ',' + it.row));
    let dropCol = target.deskDrop ? clamp(Math.floor((ev.clientX - gb.left) / DESK_CW), 0, gb.maxCols - 1) : 0;
    let dropRow = target.deskDrop ? clamp(Math.floor((ev.clientY - gb.top) / DESK_CH), 0, gb.maxRows - 1) : 0;
    const createdKeys = [];
    for (const p of realPaths) {
      const sameDrive = splitPath(p).drive.toUpperCase() === splitPath(target.dir).drive.toUpperCase();
      const move = ev.ctrlKey ? false : (ev.shiftKey ? true : sameDrive);
      if (!canWinDropToDir([p], target.dir, !move)) continue;
      try {
        const created = await withAdmin(tok => fsCopy(p, target.dir, tok, move), target.win, 'Destination Folder Access Denied');
        if (created && lc(canonical(target.dir)) === lc(canonical(deskDir()))) {
          const k = 'p:' + lc(created);
          if (target.deskDrop) {
            const cell = nearestFreeCell(dropCol, dropRow, occupied, gb.maxCols, gb.maxRows);
            posMap[k] = cell;
            occupied.add(cell.c + ',' + cell.r);
            dropRow++;
          }
          createdKeys.push(k);
        }
      } catch (err) {
        await errBox(err.message, target.win, err.code === 'E2BIG' ? 'File Too Large' : 'Error');
      }
    }
    if (createdKeys.length) deskSel = new Set(createdKeys);
    saveState();
    renderDesktopIcons();
  }
}

function startWinFileDrag(e, paths, opts = {}) {
  if (!paths || !paths.length || document.body.dataset.fileDragging) return;
  const sx = e.clientX, sy = e.clientY;
  const dragDeskItems = opts.deskItems || null;
  let moved = false, ghost = null, badge = null, hlEl = null;

  const clearHl = () => { if (hlEl) { hlEl.classList.remove('drop-over'); hlEl = null; } };
  const mv = ev => {
    const s = uiScale();
    const dx = (ev.clientX - sx) / s, dy = (ev.clientY - sy) / s;
    if (!moved && Math.hypot(dx, dy) < 5) return;
    if (!moved) {
      moved = true;
      document.body.dataset.fileDragging = '1';
      closeMenu();
      ghost = h('div', { class: 'desk-drag-ghost' });
      if (dragDeskItems) {
        const gb = deskGridBounds();
        for (const it of dragDeskItems) {
          it.el.classList.add('dragging');
          const r = localRect(it.el);
          const gx = r.width > 0 ? r.left : gb.left + it.col * DESK_CW;
          const gy = r.height > 0 ? r.top : gb.top + it.row * DESK_CH;
          const cl = it.el.cloneNode(true);
          cl.classList.remove('dragging');
          cl.__gx = gx; cl.__gy = gy;
          Object.assign(cl.style, { left: gx + 'px', top: gy + 'px' });
          ghost.appendChild(cl);
        }
      }
      badge = h('div', { class: 'desk-drag-badge' });
      SH.screen.append(ghost, badge);
    }
    for (const cl of ghost.children) {
      cl.style.left = (cl.__gx + dx) + 'px';
      cl.style.top = (cl.__gy + dy) + 'px';
    }
    const target = hitTestWinDrop(ev.clientX, ev.clientY, paths, dragDeskItems, ev.ctrlKey);
    clearHl();
    if (target.hl) { hlEl = target.hl; hlEl.classList.add('drop-over'); }
    let txt = '';
    if (target.kind === 'bin') txt = 'Move to Recycle Bin';
    else if (target.kind === 'dir') {
      const sameDrive = paths[0] && splitPath(paths[0]).drive.toUpperCase() === splitPath(target.dir).drive.toUpperCase();
      const move = ev.ctrlKey ? false : (ev.shiftKey ? true : sameDrive);
      txt = `${move ? 'Move' : 'Copy'} to ${target.label || baseName(target.dir)}`;
    } else if (!dragDeskItems && paths.length) {
      txt = `${paths.length} item${paths.length > 1 ? 's' : ''}`;
    }
    badge.textContent = txt;
    badge.style.display = txt ? 'block' : 'none';
    badge.style.left = (ev.clientX / s + 14) + 'px';
    badge.style.top = (ev.clientY / s + 14) + 'px';
  };

  const up = ev => {
    window.removeEventListener('pointermove', mv);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    clearHl();
    if (ghost) ghost.remove();
    if (badge) badge.remove();
    if (dragDeskItems) for (const it of dragDeskItems) it.el.classList.remove('dragging');
    if (moved) setTimeout(() => { delete document.body.dataset.fileDragging; }, 0);
    else delete document.body.dataset.fileDragging;
    if (!moved) {
      if (opts.onClickNoDrag) opts.onClickNoDrag();
      return;
    }
    const target = hitTestWinDrop(ev.clientX, ev.clientY, paths, dragDeskItems, ev.ctrlKey);
    if (target.kind === 'grid' && dragDeskItems) {
      if (ST.cfg.xp && ST.cfg.xp.autoArrange) { renderDesktopIcons(); return; }
      const s = uiScale();
      const dx = (ev.clientX - sx) / s, dy = (ev.clientY - sy) / s;
      const gb = deskGridBounds();
      const posMap = userDeskPos();
      const dragSet = new Set(dragDeskItems.map(x => x.key));
      const occupied = new Set();
      for (const it of deskItems) if (!dragSet.has(it.key)) occupied.add(it.col + ',' + it.row);
      const ordered = dragDeskItems.slice().sort((a, b) => a.col - b.col || a.row - b.row);
      for (const it of ordered) {
        const dc = Math.round((it.col * DESK_CW + dx) / DESK_CW);
        const dr = Math.round((it.row * DESK_CH + dy) / DESK_CH);
        const cell = nearestFreeCell(dc, dr, occupied, gb.maxCols, gb.maxRows);
        posMap[it.key] = cell;
        occupied.add(cell.c + ',' + cell.r);
      }
      saveState();
      renderDesktopIcons();
      return;
    }
    if (target.kind === 'bin' || target.kind === 'dir') executeWinDrop(paths, target, ev);
  };

  window.addEventListener('pointermove', mv);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
}

function renderDesktopIcons() {
  if (!RT.session || !SH.icons) return;
  clear(SH.icons);
  if (ST.cfg.xp && ST.cfg.xp.deskIcons === false) { deskItems = []; return; }
  const items = [
    { key: 'sys:this pc', name: 'This PC', icon: 'thispc', open: () => openExplorer('This PC'), sys: true },
    { key: 'sys:recycle bin', name: 'Recycle Bin', icon: ST.bin.length ? 'binfull' : 'bin', open: () => openExplorer('Recycle Bin'), sys: true },
  ];
  const tok = curToken();
  for (const dir of [deskDir(), 'C:\\Users\\Public\\Desktop']) {
    let list = [];
    try { list = fsList(dir, tok, ST.cfg.xp.hidden); } catch (e) {}
    for (const n of list) {
      if (/desktop\.ini/i.test(n.n)) continue;
      const path = joinPath(dir, n.n);
      items.push({ key: 'p:' + lc(path), name: displayName(n), icon: (n.lnk || n.appId) ? lnkIcon(n) : fileIcon(n), path, node: n, open: () => openPath(path) });
    }
  }

  const validKeys = new Set(items.map(x => x.key));
  deskSel = new Set([...deskSel].filter(k => validKeys.has(k)));
  if (deskAnchor && !validKeys.has(deskAnchor)) deskAnchor = null;

  const gb = deskGridBounds();
  const posMap = userDeskPos();
  const autoArrange = !!(ST.cfg.xp && ST.cfg.xp.autoArrange);
  const used = new Set();

  if (!autoArrange) {
    for (const it of items) {
      const saved = posMap[it.key];
      if (!saved || typeof saved.c !== 'number' || typeof saved.r !== 'number') continue;
      const c = clamp(saved.c, 0, gb.maxCols - 1), r = clamp(saved.r, 0, gb.maxRows - 1);
      if (!used.has(c + ',' + r)) {
        it.col = c; it.row = r;
        posMap[it.key] = { c, r };
        used.add(c + ',' + r);
      }
    }
  }
  for (const it of items) {
    if (it.col !== undefined) continue;
    let placed = false;
    for (let c = 0; c < gb.maxCols && !placed; c++) {
      for (let r = 0; r < gb.maxRows && !placed; r++) {
        if (!used.has(c + ',' + r)) {
          it.col = c; it.row = r;
          posMap[it.key] = { c, r };
          used.add(c + ',' + r);
          placed = true;
        }
      }
    }
    if (!placed) { it.col = 0; it.row = items.indexOf(it); posMap[it.key] = { c: it.col, r: it.row }; }
  }

  deskItems = items;
  for (const it of items) {
    const el = h('div', {
      class: 'dicon' + (deskSel.has(it.key) ? ' sel' : ''),
      tabindex: 0,
      style: { left: (it.col * DESK_CW) + 'px', top: (it.row * DESK_CH) + 'px' },
    }, icon(it.icon), h('div', { class: 'nm' }, it.name));
    it.el = el;

    if (it.sys && it.name === 'Recycle Bin') {
      el.__dropTarget = { kind: 'bin', label: 'Recycle Bin', iconIt: it };
    } else if (it.node && it.node.d) {
      el.__dropTarget = { kind: 'dir', dir: it.path, label: it.name, iconIt: it };
    } else if (it.node && it.node.lnk) {
      const tgt = resolveExe(it.node.lnk, RT.session.user) || normPath(it.node.lnk);
      const tn = tgt ? getNode(tgt) : null;
      if (tn && tn.d) el.__dropTarget = { kind: 'dir', dir: tgt, label: it.name, iconIt: it };
    }

    el.addEventListener('pointerdown', e => {
      if (e.target.tagName === 'INPUT') return;
      e.stopPropagation();
      closeFlyout(); closeStart(); closeMenu();
      if (SH.icons && SH.icons.focus) SH.icons.focus();
      if (e.button === 2) {
        if (!deskSel.has(it.key)) { deskSel = new Set([it.key]); deskAnchor = it.key; paintDeskSel(); }
        return;
      }
      if (e.button !== 0) return;
      let collapseOnClick = false;
      if (e.shiftKey && deskAnchor && validKeys.has(deskAnchor)) {
        const ks = items.map(x => x.key);
        const a = ks.indexOf(deskAnchor), b = ks.indexOf(it.key);
        deskSel = new Set(ks.slice(Math.min(a, b), Math.max(a, b) + 1));
      } else if (e.ctrlKey || e.metaKey) {
        if (deskSel.has(it.key)) deskSel.delete(it.key); else deskSel.add(it.key);
        deskAnchor = it.key;
      } else if (deskSel.has(it.key) && deskSel.size > 1) {
        collapseOnClick = true;
      } else {
        deskSel = new Set([it.key]);
        deskAnchor = it.key;
      }
      paintDeskSel();
      if (deskSel.has(it.key)) {
        const dragItems = selectedDeskItems();
        const dragPaths = dragItems.filter(x => x.path).map(x => x.path);
        startWinFileDrag(e, dragPaths.length ? dragPaths : ['__sys__'], {
          deskItems: dragItems,
          onClickNoDrag: collapseOnClick ? () => { deskSel = new Set([it.key]); deskAnchor = it.key; paintDeskSel(); } : null,
        });
      }
    });
    el.addEventListener('dblclick', () => it.open());
    el.addEventListener('keydown', e => {
      if (e.target.tagName === 'INPUT') return;
      if (e.key === 'Enter') { e.stopPropagation(); it.open(); }
      if (e.key === 'Delete' && selectedDeskPaths().length) { e.stopPropagation(); deletePaths(selectedDeskPaths()); }
      if (e.key === 'F2' && it.path) { e.stopPropagation(); renameDesktop(el, it); }
    });
    el.addEventListener('contextmenu', e => {
      e.preventDefault(); e.stopPropagation();
      if (!deskSel.has(it.key)) { deskSel = new Set([it.key]); deskAnchor = it.key; paintDeskSel(); }
      const selItems = selectedDeskItems();
      const selPaths = selectedDeskPaths();
      if (selItems.length === 1 && it.sys) {
        contextMenu(e.clientX, e.clientY, it.name === 'This PC'
          ? [{ label: 'Open', bold: true, action: it.open }, { sep: 1 }, { label: 'Properties', icon: 'props', action: () => openSettings('system/about') }]
          : [{ label: 'Open', bold: true, action: it.open }, { label: 'Empty Recycle Bin', icon: 'del', disabled: !ST.bin.length, action: emptyBin }]);
      } else if (selPaths.length) {
        const onlyItem = selPaths.length === 1 ? selItems.find(x => x.path) : null;
        contextMenu(e.clientX, e.clientY, fileContextItems(selPaths, { onRename: onlyItem ? () => renameDesktop(onlyItem.el, onlyItem) : null }));
      }
    });
    SH.icons.appendChild(el);
  }
}

function renameDesktop(el, it) {
  const nm = el.querySelector('.nm');
  if (!nm) return;
  const inp = h('input', { value: it.node.n });
  nm.replaceWith(inp); inp.focus();
  const i = it.node.n.lastIndexOf('.'); inp.setSelectionRange(0, i > 0 && !it.node.d ? i : it.node.n.length);
  let done = false;
  const fin = ok => {
    if (done) return; done = true;
    if (ok && inp.value.trim() && inp.value !== it.node.n) {
      try {
        const oldKey = it.key;
        const posMap = userDeskPos();
        const savedCell = posMap[oldKey];
        fsRename(it.path, inp.value, curToken());
        const newKey = 'p:' + lc(joinPath(parentPath(it.path), inp.value.trim()));
        if (savedCell) { posMap[newKey] = savedCell; delete posMap[oldKey]; saveState(); }
        if (deskSel.has(oldKey)) { deskSel.delete(oldKey); deskSel.add(newKey); }
      } catch (e) { errBox(e.message, null, 'Rename'); }
    }
    renderDesktopIcons();
  };
  inp.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') fin(true); if (e.key === 'Escape') fin(false); });
  inp.addEventListener('blur', () => fin(true));
}

function desktopMenu(e) {
  const showIcons = !(ST.cfg.xp && ST.cfg.xp.deskIcons === false);
  const autoArr = !!(ST.cfg.xp && ST.cfg.xp.autoArrange);
  contextMenu(e.clientX, e.clientY, [
    { label: 'View', icon: 'view', sub: [
      { label: 'Auto arrange icons', check: autoArr, action: () => { ST.cfg.xp.autoArrange = !autoArr; cfgChanged(); renderDesktopIcons(); } },
      { label: 'Show desktop icons', check: showIcons, action: () => { ST.cfg.xp.deskIcons = !showIcons; cfgChanged(); renderDesktopIcons(); } },
    ] },
    { label: 'Refresh', icon: 'refresh', action: renderDesktopIcons },
    { sep: 1 },
    { label: 'Paste', icon: 'paste', disabled: !RT.clip, action: () => pasteInto(deskDir(), null) },
    { label: 'New', icon: 'plus', sub: newItems(deskDir()) },
    { sep: 1 },
    { label: 'Open in Terminal', icon: 'cmd', action: () => launchApp('cmd', { cwd: deskDir() }) },
    { label: 'Display settings', icon: 'monitor', action: () => openSettings('system/display') },
    { label: 'Personalize', icon: 'settings', action: () => openSettings('personalize') },
  ]);
}

// ---------- taskbar & shortcuts ----------
const DEFAULT_PINNED = ['explorer', 'settings', 'cmd', 'taskmgr', 'notepad'];
const PINNED = DEFAULT_PINNED;

function pinnedTaskbar() {
  if (!ST || !ST.cfg) return DEFAULT_PINNED.slice();
  if (!Array.isArray(ST.cfg.pinnedTaskbar)) ST.cfg.pinnedTaskbar = DEFAULT_PINNED.slice();
  return ST.cfg.pinnedTaskbar.filter(id => APPS[id] && progOk(APPS[id]));
}
function isPinnedToTaskbar(id) { return pinnedTaskbar().includes(id); }
function togglePinTaskbar(id) {
  const a = APPS[id];
  if (!a || !ST || !ST.cfg) return false;
  if (!Array.isArray(ST.cfg.pinnedTaskbar)) ST.cfg.pinnedTaskbar = DEFAULT_PINNED.slice();
  const idx = ST.cfg.pinnedTaskbar.indexOf(id);
  const pinned = idx < 0;
  if (pinned) ST.cfg.pinnedTaskbar.push(id);
  else ST.cfg.pinnedTaskbar.splice(idx, 1);
  if (RT && Array.isArray(RT.tbOrder)) {
    const oIdx = RT.tbOrder.indexOf(id);
    if (pinned && oIdx < 0) RT.tbOrder.push(id);
  }
  cfgChanged();
  renderTaskbar();
  if (typeof toast === 'function') toast({ app: 'Windows Shell', icon: a.icon, title: a.name, text: pinned ? 'Pinned to taskbar.' : 'Unpinned from taskbar.' });
  return pinned;
}
function taskbarOrderList(groupsMap) {
  if (!RT) return [...groupsMap.keys()];
  if (!Array.isArray(RT.tbOrder)) RT.tbOrder = pinnedTaskbar().slice();
  const valid = [];
  const seen = new Set();
  for (const id of RT.tbOrder) {
    if (groupsMap.has(id) && !seen.has(id)) { seen.add(id); valid.push(id); }
  }
  for (const id of groupsMap.keys()) {
    if (!seen.has(id)) { seen.add(id); valid.push(id); }
  }
  RT.tbOrder = valid;
  return valid;
}
function moveTaskbarApp(fromApp, toApp, placeAfter) {
  if (!fromApp || !toApp || fromApp === toApp || !RT) return false;
  const groupsMap = new Map();
  for (const id of pinnedTaskbar()) groupsMap.set(id, true);
  for (const w of WM.wins) if (w.taskbar) groupsMap.set(w.app, true);
  const order = taskbarOrderList(groupsMap).slice();
  const fromIdx = order.indexOf(fromApp);
  if (fromIdx < 0 || !order.includes(toApp)) return false;
  order.splice(fromIdx, 1);
  let toIdx = order.indexOf(toApp);
  if (placeAfter) toIdx++;
  order.splice(toIdx, 0, fromApp);
  RT.tbOrder = order;
  if (ST && ST.cfg && Array.isArray(ST.cfg.pinnedTaskbar)) {
    const pinnedSet = new Set(pinnedTaskbar());
    const nextPinned = order.filter(id => pinnedSet.has(id));
    if (nextPinned.length) {
      ST.cfg.pinnedTaskbar = nextPinned;
      cfgChanged();
    }
  }
  renderTaskbar();
  return true;
}
function findDesktopShortcut(appId) {
  if (!RT.session || !appId) return null;
  const a = APPS[appId];
  const d = getNode(deskDir());
  if (!a || !d || !d.d) return null;
  for (const k of Object.keys(d.c)) {
    const x = d.c[k];
    if (!x || x.d || extOf(x.n) !== 'lnk') continue;
    if (x.appId === appId || (a.exe && x.lnk && lc(x.lnk) === lc(a.exe))) return { key: k, node: x, path: joinPath(deskDir(), x.n) };
  }
  return null;
}
function hasDesktopShortcut(appId) { return !!findDesktopShortcut(appId); }
function createDesktopShortcut(appId) {
  if (!RT.session) return false;
  const a = APPS[appId];
  if (!a || !progOk(a)) return false;
  if (findDesktopShortcut(appId)) {
    if (typeof toast === 'function') toast({ app: 'Desktop', icon: a.icon, title: a.name, text: 'Already has a shortcut on Desktop.' });
    return false;
  }
  const d = getNode(deskDir());
  if (!d || !d.d) return false;
  const cleanName = (a.short || a.name).replace(/[<>:"/\\|?*]/g, '').trim() || appId;
  const name = uniqueName(d, cleanName + '.lnk');
  const now = Date.now();
  d.c[lc(name)] = { n: name, lnk: a.exe || '', appId: a.id || appId, icon: a.icon, s: 1426, ct: now, mt: now };
  touch(d);
  fsChanged();
  renderDesktopIcons();
  if (typeof toast === 'function') toast({ app: 'Desktop', icon: a.icon, title: a.name, text: 'Shortcut added to Desktop.' });
  return true;
}
function removeDesktopShortcut(appId) {
  const hit = findDesktopShortcut(appId);
  if (!hit) return false;
  const d = getNode(deskDir());
  if (!d || !d.d) return false;
  delete d.c[hit.key];
  touch(d);
  const posMap = userDeskPos();
  delete posMap['p:' + lc(hit.path)];
  fsChanged();
  renderDesktopIcons();
  const a = APPS[appId];
  if (typeof toast === 'function' && a) toast({ app: 'Desktop', icon: a.icon, title: a.name, text: 'Removed shortcut from Desktop.' });
  return true;
}
function createFileDesktopShortcut(targetPath) {
  if (!RT.session || !targetPath) return false;
  const targetNode = getNode(targetPath);
  const d = getNode(deskDir());
  if (!targetNode || !d || !d.d) return false;
  const base = displayName(targetNode).replace(/[<>:"/\\|?*]/g, '').trim() || 'Shortcut';
  const name = uniqueName(d, base + '.lnk');
  const now = Date.now();
  d.c[lc(name)] = { n: name, lnk: normPath(targetPath), args: '', icon: targetNode.d ? 'folder' : fileIcon(targetNode), s: 1426, ct: now, mt: now };
  touch(d);
  fsChanged();
  renderDesktopIcons();
  if (typeof toast === 'function') toast({ app: 'Desktop', icon: targetNode.d ? 'folder' : fileIcon(targetNode), title: base, text: 'Shortcut added to Desktop.' });
  return true;
}

function renderTaskbar() {
  if (!SH.taskbar || !RT.session) return;
  const tb = SH.taskbar;
  clear(tb);
  const center = h('div', { class: 'tb-center' });
  center.appendChild(h('button', { class: 'tb-btn' + (SH.start ? ' active' : ''), title: 'Start', onclick: e => { e.stopPropagation(); toggleStart(); }, oncontextmenu: e => { e.preventDefault(); e.stopPropagation(); winXMenu(e); } }, icon('start')));
  center.appendChild(h('div', { class: 'tb-search', onclick: e => { e.stopPropagation(); toggleStart(true); } }, icon('search'), h('span', null, 'Search')));
  center.appendChild(h('button', { class: 'tb-btn' + (SH.taskview ? ' active' : ''), title: 'Task View', onclick: e => { e.stopPropagation(); toggleTaskView(); } }, icon('taskview')));
  const groupsMap = new Map();
  for (const id of pinnedTaskbar()) groupsMap.set(id, { app: id, pinned: true });
  for (const w of WM.wins) {
    if (!w.taskbar) continue;
    let g = groupsMap.get(w.app);
    if (!g) { g = { app: w.app }; groupsMap.set(w.app, g); }
    (g.wins = g.wins || []).push(w);
  }
  const orderedIds = taskbarOrderList(groupsMap);
  const tbButtons = [];
  for (const id of orderedIds) {
    const g = groupsMap.get(id);
    const app = APPS[g.app];
    const ic = app ? app.icon : (g.wins && g.wins[0].icon) || 'exe';
    const active = g.wins && g.wins.includes(WM.active);
    const b = h('button', {
      class: 'tb-btn' + (g.wins ? ' open' : '') + (active ? ' active' : ''),
      'data-app': g.app,
      title: app ? app.name : (g.wins ? g.wins[0].title : ''),
    }, icon(g.wins && !app ? g.wins[0].icon : ic));
    tbButtons.push({ el: b, app: g.app });

    b.addEventListener('mousedown', e => {
      if (e.button != null && e.button !== 0) return;
      const sx = e.clientX;
      let dragged = false, targetApp = null, placeAfter = false;
      const clearMarkers = () => {
        for (const item of tbButtons) item.el.classList.remove('tb-drop-left', 'tb-drop-right');
      };
      const move = ev => {
        if (!dragged && Math.abs(ev.clientX - sx) < 5) return;
        if (!dragged) {
          dragged = true;
          b.classList.add('tb-dragging');
        }
        clearMarkers();
        targetApp = null;
        for (const item of tbButtons) {
          if (item.app === g.app) continue;
          const r = item.el.getBoundingClientRect();
          if (ev.clientX >= r.left && ev.clientX <= r.right) {
            targetApp = item.app;
            placeAfter = ev.clientX > r.left + r.width / 2;
            item.el.classList.add(placeAfter ? 'tb-drop-right' : 'tb-drop-left');
            break;
          }
        }
      };
      const up = () => {
        window.removeEventListener('mousemove', move);
        window.removeEventListener('mouseup', up);
        b.classList.remove('tb-dragging');
        clearMarkers();
        if (dragged) {
          b._skipClick = true;
          setTimeout(() => { b._skipClick = false; }, 0);
          if (targetApp && targetApp !== g.app) moveTaskbarApp(g.app, targetApp, placeAfter);
        }
      };
      window.addEventListener('mousemove', move);
      window.addEventListener('mouseup', up);
    });

    b.addEventListener('click', e => {
      if (b._skipClick) { b._skipClick = false; e.stopPropagation(); return; }
      e.stopPropagation();
      const r = b.getBoundingClientRect();
      closeStart(); closeTaskView();
      if (!g.wins) { launchApp(g.app); return; }
      if (g.wins.length === 1) { const w = g.wins[0]; if (w === WM.active && !w.min) minimizeWin(w); else restoreFromMin(w); return; }
      contextMenu(r.left, r.top - 4, g.wins.map(w => ({ label: w.title, icon: w.icon, action: () => restoreFromMin(w) })), null, { upFrom: r.top - 4 });
    });
    b.addEventListener('contextmenu', e => {
      e.preventDefault(); e.stopPropagation();
      const r = b.getBoundingClientRect();
      closeStart(); closeTaskView();
      const items = [];
      if (app) {
        items.push({ label: app.name, icon: app.icon, action: () => launchApp(g.app) });
        items.push({ sep: 1 });
        items.push({ label: isPinnedToTaskbar(g.app) ? 'Unpin from taskbar' : 'Pin to taskbar', icon: isPinnedToTaskbar(g.app) ? 'unpin' : 'pin', action: () => togglePinTaskbar(g.app) });
        items.push({ label: hasDesktopShortcut(g.app) ? 'Remove from Desktop' : 'Add to Desktop', icon: 'lnk', action: () => hasDesktopShortcut(g.app) ? removeDesktopShortcut(g.app) : createDesktopShortcut(g.app) });
      }
      if (g.wins) items.push({ sep: 1 }, { label: g.wins.length > 1 ? 'Close all windows' : 'Close window', icon: 'wclose', action: () => g.wins.forEach(w => closeWin(w)) });
      if (items.length) contextMenu(r.left, r.top - 4, items, null, { upFrom: r.top - 4 });
    });
    center.appendChild(b);
  }
  tb.appendChild(center);
  const right = h('div', { class: 'tb-right' });
  const st = netStatus();
  const trayIcons = h('div', { class: 'tray', title: 'Show hidden icons', onclick: e => { e.stopPropagation(); hiddenIcons(e.currentTarget); } }, h('span', { style: { fontSize: '11px' } }, '⌃'));
  right.appendChild(trayIcons);
  if (!RT.session.remote) right.appendChild(h('div', { class: 'tray rdptray', title: 'Windows Lab: your own computer (Remote Desktop, shared folders)', onclick: e => { e.stopPropagation(); openRdpClient(); } }, icon('rdp')));
  right.appendChild(h('div', { class: 'tray usb' + (ST.usb.plugged ? ' on' : ''), title: ST.usb.plugged ? 'Safely Remove Hardware and Eject Media' : 'Windows Lab: plug in a USB flash drive', onclick: e => { e.stopPropagation(); usbMenu(e.currentTarget); } }, icon('usbtray')));
  right.appendChild(h('div', {
    class: 'tray',
    title: st === 'ok' ? 'Network\nInternet access' : st === 'off' ? 'Not connected - No connections are available' : 'Network\nNo Internet',
    onclick: e => { e.stopPropagation(); netFlyout(); },
    oncontextmenu: e => {
      e.preventDefault(); e.stopPropagation();
      const r = e.currentTarget.getBoundingClientRect();
      contextMenu(r.left - 140, r.top - 4, [
        { label: 'Diagnose network problems', icon: 'network', action: () => openNetTroubleshooter(null) },
        { label: 'Network and Internet settings', icon: 'settings', action: () => openSettings('network') },
      ], null, { upFrom: r.top - 4 });
    },
  }, icon(st === 'ok' ? 'nettray' : 'netoff'), icon('speakertray')));
  right.appendChild(h('div', { class: 'tray', title: fsElement() ? 'Windows Lab: leave full screen (Esc)' : 'Windows Lab: full screen (hides the browser bar)', onclick: e => { e.stopPropagation(); toggleFullscreen(); } }, icon(fsElement() ? 'fullscrx' : 'fullscr')));
  right.appendChild(h('div', { class: 'tray clock', onclick: e => { e.stopPropagation(); calendarFlyout(); } }, h('div'), h('div')));
  tb.appendChild(right);
  tickClock();
}
function hiddenIcons(anchor) {
  const r = anchor.getBoundingClientRect();
  const items = [];
  if (procsByName('OneDrive.exe').length) items.push({ label: 'OneDrive - Personal', icon: 'onedrive', action: () => infoBox('OneDrive isn\'t signed in. (There is no cloud in Windows Lab.)', null, 'Microsoft OneDrive') });
  if (procsByName('SecurityHealthSystray.exe').length) items.push({ label: av().rt ? 'Windows Security - No actions needed.' : 'Windows Security - Actions recommended.', icon: 'shield', action: () => openWinSec('home') });
  if (!items.length) items.push({ label: 'No hidden icons', disabled: true });
  contextMenu(r.left - 100, r.top - 4, items, null, { upFrom: r.top - 4 });
}
function usbMenu(anchor) {
  const r = anchor.getBoundingClientRect();
  const items = ST.usb.plugged
    ? [{ label: 'Eject ' + USB_DEV.product, icon: 'usb', action: () => usbUnplug(true) }, { label: 'Pull it out without ejecting', icon: 'usb', action: () => usbUnplug(false) }]
    : [{ label: `Plug in USB flash drive (${USB_DEV.vendor} ${USB_DEV.product} 32 GB)`, icon: 'usb', action: () => usbPlug() }];
  contextMenu(r.left - 150, r.top - 4, items, null, { upFrom: r.top - 4 });
}
function closeFlyout() { if (SH.flyout) { SH.flyout.remove(); SH.flyout = null; } }
function flyout(el) { closeFlyout(); closeStart(); closeTaskView(); SH.flyout = el; SH.screen.appendChild(el); const off = e => { if (!el.contains(e.target)) { closeFlyout(); document.removeEventListener('pointerdown', off, true); } }; setTimeout(() => document.addEventListener('pointerdown', off, true), 0); }
function netFlyout() {
  const n = netIf(), st = netStatus();
  flyout(h('div', { class: 'flyout qpanel' },
    h('h4', null, 'Network'),
    h('div', { class: 'card' }, icon('ethernet'), h('div', { class: 'ct' }, h('b', null, 'Ethernet'), h('small', null, st === 'ok' ? 'Connected, secured' : st === 'off' ? 'Network cable unplugged or adapter disabled' : st === 'noip' ? 'No network access' : 'No Internet'))),
    h('div', { class: 'small muted', style: { margin: '8px 2px' } }, n.hasIp ? `IPv4: ${n.ip}` : 'IPv4: not assigned'),
    h('div', { class: 'row', style: { marginTop: '8px', flexWrap: 'wrap' } }, h('button', { class: 'btn', onclick: () => { closeFlyout(); openSettings('network'); } }, 'Network settings'), h('button', { class: 'btn', onclick: () => { closeFlyout(); openNcpa(); } }, 'Adapters'), h('button', { class: 'btn', onclick: () => { closeFlyout(); openNetTroubleshooter(null); } }, 'Troubleshoot'))));
}
function calendarFlyout() {
  const p = localParts(Date.now());
  const first = new Date(Date.UTC(p.y, p.mo - 1, 1)).getUTCDay();
  const days = new Date(Date.UTC(p.y, p.mo, 0)).getUTCDate();
  const rows = []; let d = 1 - first;
  for (let w = 0; w < 6; w++) { const tr = h('tr'); for (let i = 0; i < 7; i++, d++) tr.appendChild(h('td', { class: d === p.d ? 'today' : (d < 1 || d > days ? 'out' : '') }, h('span', null, d < 1 || d > days ? '' : d))); rows.push(tr); if (d > days) break; }
  flyout(h('div', { class: 'flyout calendar' }, h('div', { class: 'big' }, fmtDT(Date.now(), 'long')), h('div', { class: 'muted', style: { marginBottom: '8px' } }, fmtDT(Date.now(), 'month')), h('table', null, h('tr', null, ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map(x => h('th', null, x))), rows),
    h('div', { class: 'small muted', style: { marginTop: '10px' } }, tzById(ST.tz).disp)));
}
function closeTaskView() {
  if (!SH.taskview) {
    if (SH.screen) for (const old of $$('.taskview', SH.screen)) old.remove();
    return;
  }
  const tv = SH.taskview;
  SH.taskview = null;
  if (tv.__esc) document.removeEventListener('keydown', tv.__esc);
  tv.remove();
  if (SH.screen) for (const old of $$('.taskview', SH.screen)) old.remove();
  renderTaskbar();
}
function toggleTaskView() {
  if (SH.taskview) { closeTaskView(); return; }
  closeStart(); closeFlyout(); closeMenu();
  if (SH.screen) for (const old of $$('.taskview', SH.screen)) old.remove();
  const tv = h('div', { class: 'taskview', onclick: e => { if (!e.target.closest('.tv')) closeTaskView(); } });
  const renderCards = () => {
    clear(tv);
    const list = WM.wins.filter(w => w.taskbar && !w.closed);
    if (!list.length) {
      tv.appendChild(h('div', { class: 'empty' }, 'No open windows'));
      return;
    }
    for (const w of list) {
      const isAct = w === WM.active && !w.min;
      const card = h('div', {
        class: 'tv' + (isAct ? ' active' : '') + (w.min ? ' is-min' : ''),
        onclick: () => { closeTaskView(); restoreFromMin(w); },
      },
        h('div', { class: 'cap' },
          icon(w.icon),
          h('span', { class: 'ttl' }, w.title),
          h('button', {
            class: 'tv-close',
            title: 'Close window',
            onclick: e => {
              e.stopPropagation();
              Promise.resolve(closeWin(w)).then(() => { if (SH.taskview === tv) renderCards(); });
            },
          }, '✕')),
        h('div', { class: 'th' },
          h('div', { class: 'th-bar' }, h('span', null, w.title), h('span', { class: 'th-dots' }, '— □ ✕')),
          h('div', { class: 'th-body' },
            icon(w.icon),
            w.min ? h('span', { class: 'tv-badge' }, 'Minimized') : null)));
      tv.appendChild(card);
    }
  };
  renderCards();
  tv.__esc = e => { if (e.key === 'Escape') { e.preventDefault(); closeTaskView(); } };
  document.addEventListener('keydown', tv.__esc);
  SH.taskview = tv;
  SH.screen.appendChild(tv);
  renderTaskbar();
}
function taskView() { toggleTaskView(); }
// ---------- toast ----------
function toast(o) {
  if (!RT.session || RT.locked) return;
  const t = h('div', { class: 'toast' }, icon(o.icon || 'info'), h('div', { class: 'grow' }, h('div', { class: 'app' }, icon(o.icon || 'info'), o.app || 'Windows'), h('b', null, o.title), h('div', { class: 'small' }, o.text), o.extra || null), h('button', { class: 'x', onclick: e => { e.stopPropagation(); t.remove(); } }, '✕'));
  if (o.onclick) t.addEventListener('click', () => { t.remove(); o.onclick(); });
  for (const old of $$('.toast', SH.screen)) old.remove();
  SH.screen.appendChild(t);
  setTimeout(() => t.remove(), o.ms || 7000);
}
function autoplayChooser() {
  const box = h('div', { class: 'toast', style: { flexDirection: 'column', width: '380px' } },
    h('div', { class: 'row' }, icon('usb'), h('div', null, h('b', null, `${USB_DEV.label} (${ST.usb.letter}:)`), h('div', { class: 'small muted' }, 'Choose what to do with removable drives.'))),
    h('div', { class: 'opts' },
      h('button', { class: 'btn', onclick: () => { box.remove(); ST.cfg.autoplay.removable = 'open'; cfgChanged(); openExplorer(ST.usb.letter + ':\\'); } }, 'Open folder to view files (File Explorer)'),
      h('button', { class: 'btn', onclick: () => { box.remove(); ST.cfg.autoplay.removable = 'none'; cfgChanged(); } }, 'Take no action'),
      h('button', { class: 'btn', onclick: () => { box.remove(); openSettings('devices/autoplay'); } }, 'Configure this drive in Settings')));
  for (const old of $$('.toast', SH.screen)) old.remove();
  SH.screen.appendChild(box);
  setTimeout(() => box.remove(), 15000);
}

// ---------- UAC ----------
function cancelUac() { for (const c of $$('.uac-cover', SH.screen)) { if (c.__fin) c.__fin(null); else c.remove(); } }
function uacPrompt(o) {
  return new Promise(res => {
    const admin = isAdmin(RT.session.user);
    const cover = h('div', { class: 'uac-cover' });
    const err = h('div', { class: 'err' });
    const uName = h('select', null, ST.users.filter(u => isAdmin(u.name) && !u.disabled).map(u => h('option', { value: u.name }, u.name)));
    const pw = h('input', { type: 'password', placeholder: 'Password' });
    const yes = h('button', { class: 'btn primary', onclick: () => ok() }, 'Yes'), no = h('button', { class: 'btn', onclick: () => fin(null) }, 'No');
    cover.appendChild(h('div', { class: 'uac' },
      h('div', { class: 'top' }, h('div', { class: 'lb' }, 'User Account Control'), h('h3', null, 'Do you want to allow this app to make changes to your device?'),
        h('div', { class: 'app' }, icon(o.icon || 'exe'), h('b', null, o.app)),
        h('div', { class: 'meta' }, `Verified publisher: ${o.pub || 'Microsoft Windows'}`, h('br'), `File origin: Hard drive on this computer`, h('br'), h('span', { class: 'lnk', onclick: e => { e.target.textContent = `Program location: "${o.path || ''}"`; } }, 'Show more details'))),
      h('div', { class: 'body' },
        admin ? null : [h('div', null, 'To continue, enter an admin user name and password.'), h('div', { class: 'acct' }, h('div', { class: 'avatar sm', style: { background: '#c9d6e6' } }, icon('user')), uName), pw, err],
        h('div', { class: 'btns' }, yes, no))));
    SH.screen.appendChild(cover);
    setTimeout(() => (admin ? yes : pw).focus(), 50);
    pw.addEventListener('keydown', e => { if (e.key === 'Enter') ok(); });
    function fin(v) { cover.remove(); res(v); }
    cover.__fin = fin;
    function ok() {
      if (admin) return fin({ user: RT.session.user });
      const r = authenticate(uName.value, pw.value, 2);
      if (!r.ok) { err.textContent = r.msg.replace('Try again.', ''); pw.value = ''; return; }
      emitLogon(r.user.name, 2);
      fin({ user: r.user.name });
    }
  });
}

// ---------- start menu ----------
function closeStart() { if (SH.start) { SH.start.remove(); SH.start = null; renderTaskbar(); } }
function toggleStart(search) {
  if (SH.start && !search) { closeStart(); return; }
  closeFlyout(); closeTaskView(); closeMenu();
  if (SH.start) closeStart();
  const sinp = h('input', { placeholder: 'Search apps, files (*.txt, ext:, content:), and settings' });
  const body = h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 } });
  const st = h('div', { class: 'flyout start' }, h('div', { class: 'sbox' }, icon('search'), sinp), body,
    h('div', { class: 'sfoot' },
      h('div', { class: 'me', onclick: e => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); contextMenu(r.left, r.top - 4, [{ label: 'Change account settings', icon: 'settings', action: () => { closeStart(); openSettings('accounts'); } }, { label: 'Lock', icon: 'lock', action: () => { closeStart(); lockWorkstation(); } }, { label: 'Sign out', icon: 'signout', action: () => signOut() }], null, { upFrom: r.top - 4 }); } }, h('div', { class: 'avatar sm' }, icon('user')), RT.session.user),
      h('div', { class: 'pw', title: 'Power', onclick: e => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); contextMenu(r.left - 60, r.top - 4, [{ label: 'Lock', icon: 'lock', action: () => { closeStart(); lockWorkstation(); } }, RT.session.remote ? { label: 'Disconnect', icon: 'rdp', action: () => { closeStart(); rdpConfirmDisconnect(); } } : null, { label: 'Shut down', icon: 'power', action: () => powerAction('shutdown') }, { label: 'Restart', icon: 'restart', action: () => powerAction('restart') }], null, { upFrom: r.top - 4 }); } }, icon('power'))));
  st.addEventListener('pointerdown', e => e.stopPropagation());
  SH.start = st; SH.screen.appendChild(st);
  renderTaskbar();
  const off = e => { if (SH.start === st && !st.contains(e.target) && !e.target.closest('.menu')) { closeStart(); document.removeEventListener('pointerdown', off); } };
  setTimeout(() => document.addEventListener('pointerdown', off), 0);
  let mode = 'pinned';
  function showPinned() {
    clear(body);
    body.append(h('div', { class: 'shead' }, 'Pinned', h('button', { onclick: () => { mode = 'all'; showAll(); } }, 'All apps ›')));
    const grid = h('div', { class: 'grid' });
    for (const id of START_PINNED) { const a = APPS[id]; if (!a || (a.prog && !ST.programs.find(p => p.id === a.prog))) continue; grid.appendChild(startTile(a)); }
    body.appendChild(grid);
  }
  function showAll() {
    clear(body);
    body.append(h('div', { class: 'shead' }, 'All apps', h('button', { onclick: () => { mode = 'pinned'; showPinned(); } }, '‹ Back')));
    const list = h('div', { class: 'alist' });
    let letter = '';
    for (const a of allApps()) {
      const L = a.name[0].toUpperCase();
      if (L !== letter) { letter = L; list.appendChild(h('div', { class: 'letter' }, L)); }
      list.appendChild(appRow(a));
    }
    body.appendChild(list);
  }
  // search results are apps (launchApp), files (openPath), or System32 programs found as "Run command" (a.run)
  function openResult(a, elevated) { closeStart(); if (a.run) a.run(elevated); else launchApp(a.id, elevated ? { elevated: true } : undefined); }
  function appRow(a) {
    const r = h('div', { class: 'row', onclick: () => openResult(a) }, icon(a.icon), h('div', null, a.name, a.isFile ? h('small', null, a.folder) : a.run ? h('small', null, a.type) : a.sub ? h('small', null, a.sub) : null));
    r.addEventListener('contextmenu', e => {
      e.preventDefault();
      e.stopPropagation();
      if (a.isFile && typeof fileContextItems === 'function') {
        contextMenu(e.clientX, e.clientY, fileContextItems([a.path], { open: () => { closeStart(); openPath(a.path); } }));
      } else if (!a.run) appMenu(a, e);
    });
    return r;
  }
  function startTile(a) {
    const t = h('div', { class: 'sapp', onclick: () => { closeStart(); launchApp(a.id); } }, icon(a.icon), a.short || a.name);
    t.addEventListener('contextmenu', e => { e.preventDefault(); e.stopPropagation(); appMenu(a, e); });
    return t;
  }
  const isFileSearchQuery = q => /[*?]|(?:^|\s)(?:ext|kind|size|content):/i.test(q);
  function combinedSearch(q) {
    const apps = searchApps(q);
    const files = typeof searchFiles === 'function' ? searchFiles(q, 16) : [];
    const fileFirst = isFileSearchQuery(q);
    const best = fileFirst ? (files[0] || apps[0] || null) : (apps[0] || files[0] || null);
    return { apps, files, fileFirst, best };
  }
  function showSearch(q) {
    clear(body);
    const { apps, files, fileFirst, best } = combinedSearch(q);
    if (!best) { body.appendChild(h('div', { style: { padding: '30px 40px', color: '#555' } }, `No results for "${q}". Press Enter to run it as a command.`)); return; }
    const grid = h('div', { class: 'sres' });
    const otherApps = apps.filter(a => a !== best);
    const otherFiles = files.filter(f => f !== best);
    const others = h('div', { class: 'alist', style: { margin: 0 } }, h('div', { class: 'letter' }, 'Best match'), appRow(best));
    if (fileFirst) {
      if (otherFiles.length) others.append(h('div', { class: 'letter' }, 'Documents & files'), otherFiles.slice(0, 8).map(appRow));
      if (otherApps.length) others.append(h('div', { class: 'letter' }, 'Apps & settings'), otherApps.slice(0, 6).map(appRow));
    } else {
      if (otherApps.length) others.append(h('div', { class: 'letter' }, 'Apps & settings'), otherApps.slice(0, 6).map(appRow));
      if (otherFiles.length) others.append(h('div', { class: 'letter' }, 'Documents & files'), otherFiles.slice(0, 8).map(appRow));
    }
    if (files.length > 0) {
      others.appendChild(h('div', { class: 'row', onclick: () => { closeStart(); openExplorer('This PC', null, { search: q }); } }, icon('search'), h('div', null, 'See all results in File Explorer')));
    }
    let bestCard;
    if (best.isFile) {
      const url = best.node && !best.node.d && ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg'].includes(extOf(best.name))
        ? (best.node.imgData || (typeof photosSampleAsset === 'function' ? photosSampleAsset(best.path, best.node).url : ''))
        : '';
      const acts = h('div', { class: 'acts' },
        h('div', { onclick: () => openResult(best) }, icon('fwd'), 'Open'),
        h('div', { onclick: () => { closeStart(); openExplorer(parentPath(best.path), baseName(best.path)); } }, icon('folder'), 'Open file location'),
        h('div', { onclick: () => { copyText('"' + best.path + '"'); toast({ app: 'Search', icon: 'search', title: 'Path Copied', text: best.path }); closeStart(); } }, icon('copy'), 'Copy as path'),
        best.node && !best.node.d && typeof showFileHashDialog === 'function'
          ? h('div', { onclick: () => { closeStart(); showFileHashDialog(best.path); } }, icon('chip'), 'Calculate SHA-256')
          : null,
        h('div', { onclick: () => { closeStart(); openExplorer('This PC', null, { search: q }); } }, icon('search'), 'Search in File Explorer'));
      bestCard = h('div', { class: 'best' },
        url ? h('img', { class: 'sres-thumb', src: url, alt: best.name }) : icon(best.icon),
        h('b', null, best.name),
        h('div', { class: 'muted' }, best.node && best.node.d ? 'File folder' : `${best.type}${best.size != null ? ' · ' + fmtSize(best.size) : ''}`),
        h('div', { class: 'muted', style: { fontSize: '11px', wordBreak: 'break-all' } }, best.path),
        acts);
    } else {
      const acts = h('div', { class: 'acts' },
        h('div', { onclick: () => openResult(best) }, icon('fwd'), 'Open'),
        best.admin !== false && best.exe ? h('div', { onclick: () => openResult(best, true) }, icon('shieldsm'), 'Run as administrator') : null,
        best.id && APPS[best.id] ? h('div', { onclick: () => { togglePinTaskbar(best.id); showSearch(q); } }, icon(isPinnedToTaskbar(best.id) ? 'unpin' : 'pin'), isPinnedToTaskbar(best.id) ? 'Unpin from taskbar' : 'Pin to taskbar') : null,
        best.id && APPS[best.id] ? h('div', { onclick: () => { if (hasDesktopShortcut(best.id)) removeDesktopShortcut(best.id); else createDesktopShortcut(best.id); showSearch(q); } }, icon('lnk'), hasDesktopShortcut(best.id) ? 'Remove from Desktop' : 'Add to Desktop') : null,
        best.exe ? h('div', { onclick: () => { closeStart(); openExplorer(parentPath(best.exe), baseName(best.exe)); } }, icon('folder'), 'Open file location') : null);
      bestCard = h('div', { class: 'best' }, icon(best.icon), h('b', null, best.name), h('div', { class: 'muted' }, best.type || 'App'), acts);
    }
    grid.append(others, bestCard);
    body.appendChild(grid);
  }
  sinp.addEventListener('input', () => { const q = sinp.value.trim(); if (q) showSearch(q); else (mode === 'all' ? showAll() : showPinned()); });
  sinp.addEventListener('keydown', e => {
    if (e.key === 'Escape') closeStart();
    if (e.key === 'Enter') {
      const q = sinp.value.trim();
      if (!q) return;
      const { apps, files, fileFirst } = combinedSearch(q);
      closeStart();
      if (fileFirst && files.length) openPath(files[0].path);
      else if (apps.length && (lc(apps[0].name).includes(lc(q)) || (apps[0].kw || []).includes(lc(q)))) {
        if (apps[0].run) apps[0].run(); else launchApp(apps[0].id);
      } else if (files.length) openPath(files[0].path);
      else runCommand(q);
    }
  });
  showPinned();
  setTimeout(() => sinp.focus(), 30);
}
function appMenu(a, e) {
  const canManage = !!(a && a.id && APPS[a.id]);
  const pinned = canManage && isPinnedToTaskbar(a.id);
  const onDesk = canManage && hasDesktopShortcut(a.id);
  contextMenu(e.clientX, e.clientY, [
    { label: 'Open', bold: true, action: () => { closeStart(); launchApp(a.id); } },
    a.admin !== false && a.exe ? { label: 'Run as administrator', icon: 'shieldsm', action: () => { closeStart(); launchApp(a.id, { elevated: true }); } } : null,
    canManage ? { sep: 1 } : null,
    canManage ? { label: pinned ? 'Unpin from taskbar' : 'Pin to taskbar', icon: pinned ? 'unpin' : 'pin', action: () => { closeStart(); togglePinTaskbar(a.id); } } : null,
    canManage ? { label: onDesk ? 'Remove from Desktop' : 'Add to Desktop', icon: 'lnk', action: () => { closeStart(); if (onDesk) removeDesktopShortcut(a.id); else createDesktopShortcut(a.id); } } : null,
    a.exe ? { label: 'Open file location', icon: 'folder', action: () => { closeStart(); openExplorer(parentPath(a.exe), baseName(a.exe)); } } : null,
  ]);
}
function winXMenu(e) {
  const r = e.currentTarget && e.currentTarget.getBoundingClientRect ? e.currentTarget.getBoundingClientRect() : null;
  const x = r && (r.width || r.left) ? r.left : (e.clientX || 8);
  const upFrom = r && (r.height || r.top) ? r.top - 4 : (window.innerHeight - 52);
  closeStart(); closeTaskView();
  contextMenu(x, upFrom, [
    { label: 'Installed apps', action: () => openSettings('apps') },
    { label: 'Event Viewer', action: () => launchApp('eventvwr') },
    { label: 'System', action: () => openSettings('system/about') },
    { label: 'Device Manager', action: () => launchApp('devmgmt') },
    { label: 'Disk Management', action: () => launchApp('diskmgmt') },
    { label: 'Network Connections', action: () => launchApp('ncpa') },
    { sep: 1 },
    { label: 'Terminal', action: () => launchApp('powershell') },
    { label: 'Terminal (Admin)', action: () => launchApp('powershell', { elevated: true }) },
    { label: 'Command Prompt (Admin)', action: () => launchApp('cmd', { elevated: true }) },
    { label: 'Task Manager', action: () => launchApp('taskmgr') },
    { label: 'Settings', action: () => launchApp('settings') },
    { label: 'File Explorer', action: () => launchApp('explorer') },
    { label: 'Search', action: () => toggleStart(true) },
    { label: 'Run', action: () => runDialog() },
    { sep: 1 },
    { label: 'Shut down or sign out', sub: [{ label: 'Sign out', action: () => signOut() }, { label: 'Lock', action: () => lockWorkstation() }, { label: 'Shut down', action: () => powerAction('shutdown') }, { label: 'Restart', action: () => powerAction('restart') }] },
    { label: 'Desktop', action: () => WM.wins.forEach(w => minimizeWin(w)) },
  ], null, { upFrom });
}
// ---------- Run dialog ----------
function runDialog() {
  const mru = ST.runMru || [];
  dialogWin({ title: 'Run', w: 410, h: 210, icon: 'run', x: 12, y: deskSize().h - 230, build(win, done) {
    const inp = h('input', { list: 'runmru', value: mru[0] || '', style: { flex: 1 } });
    const dl = h('datalist', { id: 'runmru' }, mru.map(m => h('option', { value: m })));
    const go = () => { const v = inp.value.trim(); if (!v) return; done(v); addRunMru(v); runCommand(v, { fromRun: true }); };
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
    win.body.appendChild(h('div', { class: 'dlg' },
      h('div', { class: 'msg' }, icon('run'), h('div', { class: 'tx' }, 'Type the name of a program, folder, document, or Internet resource, and Windows will open it for you.')),
      h('div', { class: 'row' }, h('span', null, 'Open:'), inp, dl),
      h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: go }, 'OK'), h('button', { class: 'btn', onclick: () => done(null) }, 'Cancel'), h('button', { class: 'btn', onclick: async () => { const p = await fileDialog({ mode: 'open', title: 'Browse', path: 'C:\\Windows\\System32', parent: win }); if (p) inp.value = `"${p}"`; } }, 'Browse...'))));
    setTimeout(() => { inp.focus(); inp.select(); }, 40);
  } });
}
function addRunMru(v) {
  ST.runMru = [v].concat((ST.runMru || []).filter(x => lc(x) !== lc(v))).slice(0, 26);
  // the real place Windows keeps this: HKCU\...\Explorer\RunMRU
  const key = hivePath(RT.session.user) + '\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\RunMRU';
  const k = regKey(key);
  if (!k) return;
  k.v = {};
  const letters = 'abcdefghijklmnopqrstuvwxyz';
  ST.runMru.forEach((m, i) => { k.v[letters[i]] = { n: letters[i], t: SZ, d: m + '\\1' }; });
  k.v.mrulist = { n: 'MRUList', t: SZ, d: letters.slice(0, ST.runMru.length) };
  saveState(); bus.emit('reg', { path: key });
}
