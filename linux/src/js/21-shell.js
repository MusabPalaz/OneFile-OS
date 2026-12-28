// ---------- GNOME shell: screens, top bar, Ubuntu dock, activities, power ----------
const SH = { screen: null, wall: null, desk: null, icons: null, topbar: null, dock: null, overlay: null, lockEl: null, act: null, flyout: null };

function shellInit() {
  SH.screen = $('#screen');
  clear(SH.screen);
  SH.wall = h('div', { class: 'wall' });
  SH.icons = h('div', { class: 'dicons', tabindex: -1 });
  WM.layer = h('div', { class: 'winlayer' });
  SH.desk = h('div', { class: 'desktop hidden' }, SH.icons, WM.layer);
  SH.topbar = h('div', { class: 'topbar hidden' });
  SH.dock = h('div', { class: 'dock hidden' });
  SH.screen.append(SH.wall, SH.desk, SH.topbar, SH.dock);
  applyDisplayScale();

  SH.desk.addEventListener('contextmenu', e => { if (e.target === SH.desk || e.target === SH.icons) { e.preventDefault(); desktopMenu(e); } });
  SH.desk.addEventListener('pointerdown', e => { if (e.target === SH.desk || e.target === SH.icons) startDeskLasso(e); });
  initDeskKeys();
  ['pointerdown', 'keydown', 'pointermove'].forEach(ev => document.addEventListener(ev, () => { RT.lastInput = Date.now(); }, true));
  document.addEventListener('contextmenu', e => { if (!e.target.closest('input, textarea')) e.preventDefault(); });
  window.addEventListener('beforeunload', () => { if (ST && RT.on) { ST.lastAlive = Date.now(); saveNow(); } });

  bus.on('fs', debounce(() => { if (RT.session) renderDesktopIcons(); }, 120));
  bus.on('usb', () => { renderTopBar(); renderDock(); });
  bus.on('net', () => renderTopBar());
  bus.on('cfg', () => renderTopBar());
  ['fullscreenchange', 'webkitfullscreenchange'].forEach(ev => document.addEventListener(ev, () => renderTopBar()));

  setInterval(() => { if (RT.on) { ST.lastAlive = Date.now(); saveState(); } }, 20000);
  setInterval(tickClock, 1000);
  setInterval(() => { if (RT.on) { tickProcs(); bus.emit('tick'); } }, 1500);
  setInterval(() => { if (RT.on) cronTick(); }, 2000);
  setInterval(inactivityCheck, 1000);
}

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
let fsAuto = true;
function autoFullscreen() { if (fsAuto) { fsAuto = false; enterFullscreen(); } }

function overlay(el) { if (SH.overlay) SH.overlay.remove(); SH.overlay = el; if (el) SH.screen.appendChild(el); }

function tickClock() {
  if (SH.lockEl) {
    const t = $('.clock .t', SH.lockEl), d = $('.clock .d', SH.lockEl);
    if (t) { t.textContent = fmtDT(Date.now(), 'hm24'); d.textContent = fmtDT(Date.now(), 'long'); }
  }
  const c = $('.tb-center-clock', SH.topbar);
  if (c) c.textContent = fmtDT(Date.now(), 'top');
}

function inactivityCheck() {
  const lim = ST && ST.cfg.inactivity;
  if (!lim || !RT.session || RT.locked || !RT.on) return;
  if (Date.now() - RT.lastInput > lim * 1000) lockWorkstation();
}

// ---------- boot ----------
async function powerOn() {
  overlay(null); closeAllWins();
  SH.desk.classList.add('hidden'); SH.topbar.classList.add('hidden'); SH.dock.classList.add('hidden');
  const b = h('div', { class: 'boot' }, h('div', { class: 'boot-inner' },
    h('div', { class: 'ulogo' }, icon('ubuntu')),
    h('div', { class: 'spin' }),
    h('div', { class: 'brand' }, 'ubuntu', h('span', null, '24.04 LTS'))));
  overlay(b);
  await sleep(1400);
  bootCore();
  await sleep(400);
  showLock();
}

// ---------- GDM Lock / Login ----------
let lastUser = MASTER;
function showLock(msg) {
  SH.desk.classList.toggle('hidden', !RT.session);
  SH.topbar.classList.toggle('hidden', !RT.session);
  SH.dock.classList.toggle('hidden', !RT.session);
  closeActivities(); closeFlyout();
  const lock = h('div', { class: 'lock' },
    h('div', { class: 'wall' }),
    h('div', { class: 'clock' }, h('div', { class: 't' }), h('div', { class: 'd' })),
    h('div', { class: 'hint' }, 'Click or press any key to unlock'),
    h('div', { class: 'blur' }));
  const panel = h('div', { class: 'signin' });
  lock.appendChild(panel);
  SH.lockEl = lock;
  overlay(lock);
  tickClock();
  const up = () => { if (lock.classList.contains('up')) return; lock.classList.add('up'); showSignIn(panel, msg); document.removeEventListener('keydown', kd); };
  const kd = e => { if (SH.lockEl === lock) { if (e.key !== 'Escape') autoFullscreen(); up(); } };
  lock.addEventListener('click', () => { autoFullscreen(); if (!lock.classList.contains('up')) up(); });
  document.addEventListener('keydown', kd);
  if (msg) up();
}

function showSignIn(panel, msg) {
  const lock = SH.lockEl, locked = !!RT.session;
  const users = signInUsers();
  let who = locked ? RT.session.user : (users.some(u => u.name === lastUser) ? lastUser : MASTER);
  clear(panel);
  for (const x of $$('.userlist, .lockicons', lock)) x.remove();
  const pw = h('input', { type: 'password', placeholder: 'Password', autocomplete: 'off' });
  const go = h('button', { title: 'Sign In', onclick: e => { e.stopPropagation(); submit(); } }, icon('arrowr'));
  const err = h('div', { class: 'err' }, msg || '');
  panel.appendChild(h('div', { class: 'gdm-card' },
    h('div', { class: 'avatar' }, icon('user')),
    h('div', { class: 'uname' }, who),
    locked ? h('div', { class: 'small' }, 'Locked Session') : h('div', { class: 'small' }, `${ST.hostname} · Ubuntu 24.04.1 LTS`),
    h('div', { class: 'pwrow' }, pw, go),
    err));
  pw.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') submit(); });
  setTimeout(() => pw.focus(), 60);

  if (!locked && users.length > 0) {
    const list = h('div', { class: 'userlist' });
    for (const u of users) list.appendChild(h('button', { class: u.name === who ? 'on' : '', onclick: e => { e.stopPropagation(); lastUser = u.name; showSignIn(panel); } }, h('div', { class: 'avatar sm' }, icon('user')), u.name));
    lock.appendChild(list);
  }
  lock.appendChild(h('div', { class: 'lockicons' },
    h('button', { title: 'Student Laptop (External SSH / SFTP / Port Probe)', onclick: e => { e.stopPropagation(); openLaptopWindow(); } }, icon('laptop'), 'Student Laptop'),
    h('button', { title: 'Network', onclick: e => e.stopPropagation() }, icon(netStatus() === 'ok' ? 'net' : 'netoff')),
    h('button', { title: 'Power', onclick: e => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); contextMenu(r.left - 80, r.bottom + 6, [{ label: 'Power Off', icon: 'power', action: () => powerAction('shutdown') }, { label: 'Restart', icon: 'restart', action: () => powerAction('restart') }]); } }, icon('power'))));

  function submit() {
    go.disabled = true;
    const r = authenticate(who, pw.value, 'gdm-password', ':0');
    if (!r.ok) {
      go.disabled = false; err.textContent = r.msg; pw.value = ''; pw.focus();
      return;
    }
    lastUser = r.user.name;
    if (locked) {
      unlockCore(r.user.name);
      overlay(null); SH.lockEl = null; showDesktop();
    } else {
      signInAs(r.user.name);
    }
  }
}

async function signInAs(name) {
  const lock = SH.lockEl;
  const panel = $('.signin', lock);
  for (const x of $$('.userlist, .lockicons', lock)) x.remove();
  clear(panel).appendChild(h('div', { class: 'gdm-card' }, h('div', { class: 'avatar' }, icon('user')), h('div', { class: 'uname' }, name), h('div', { class: 'spin' }), h('div', { class: 'small' }, 'Starting GNOME session...')));
  logonCore(name);
  await sleep(750);
  overlay(null); SH.lockEl = null;
  showDesktop();
}

function showDesktop() {
  applyDisplayScale();
  SH.desk.classList.remove('hidden'); SH.topbar.classList.remove('hidden'); SH.dock.classList.remove('hidden');
  renderDesktopIcons(); renderTopBar(); renderDock();
}

function lockWorkstation() {
  if (!RT.session || RT.locked) return;
  lockCore(); closeActivities(); closeFlyout(); closeMenu(); cancelPkexec();
  showLock();
}

async function signOut() {
  closeActivities(); closeFlyout(); cancelPkexec();
  closeAllWins();
  overlay(h('div', { class: 'boot' }, h('div', { class: 'boot-inner' }, h('div', { class: 'spin' }), h('div', { class: 'msg' }, 'Logging out...'))));
  await sleep(650);
  logoffCore();
  SH.desk.classList.add('hidden'); SH.topbar.classList.add('hidden'); SH.dock.classList.add('hidden');
  showLock();
}

async function powerAction(kind) {
  closeActivities(); closeFlyout(); closeMenu(); cancelPkexec(); closeAllWins();
  overlay(h('div', { class: 'boot' }, h('div', { class: 'boot-inner' }, h('div', { class: 'spin' }), h('div', { class: 'msg' }, kind === 'restart' ? 'Restarting Ubuntu...' : 'Powering off...'))));
  await sleep(1100);
  shutdownCore(kind);
  SH.desk.classList.add('hidden'); SH.topbar.classList.add('hidden'); SH.dock.classList.add('hidden');
  if (kind === 'restart') { await sleep(500); powerOn(); }
  else showPowerOff();
}

function showPowerOff() {
  overlay(h('div', { class: 'poweroff' }, h('div', null,
    h('h2', null, `${ST.hostname} is powered off`),
    h('p', null, 'All files, logs, firewall rules, and services are saved in this browser. Power on anytime to continue.'),
    h('div', { class: 'row' },
      h('button', { class: 'pbtn primary', onclick: () => powerOn() }, icon('power'), 'Power On'),
      h('button', { class: 'pbtn', onclick: () => resetLab() }, icon('restart'), 'Reset Linux Lab')))));
}

async function resetLab() {
  const ok = await new Promise(res => {
    overlay(h('div', { class: 'poweroff' }, h('div', null,
      h('h2', null, 'Reset Linux Lab?'),
      h('p', null, 'This erases all files, user accounts, firewall rules, and logs in this browser and creates a fresh Ubuntu 24.04 machine.'),
      h('div', { class: 'row' }, h('button', { class: 'pbtn primary', onclick: () => res(true) }, 'Reset'), h('button', { class: 'pbtn', onclick: () => res(false) }, 'Cancel')))));
  });
  if (!ok) { if (RT.on) overlay(null); else showPowerOff(); return; }
  wipeState();
  location.reload();
}

function kernelPanic(reason) {
  closeAllWins(); closeActivities(); closeFlyout(); cancelPkexec();
  RT.on = false; RT.procs = []; RT.session = null;
  ST.cleanShutdown = false; saveNow();
  overlay(h('div', { class: 'panic' },
    h('h1', null, 'Kernel panic - not syncing: ' + (reason || 'Fatal exception')),
    h('pre', null, `CPU: 0 PID: 1 Comm: systemd Not tainted ${OS.kernel} #48-Ubuntu\nHardware name: ${HW.maker} ${HW.model}/QEMU\nCall Trace:\n <TASK>\n dump_stack_lvl+0x48/0x70\n panic+0x120/0x310\n do_exit+0x8f4/0xae0\n </TASK>\n---[ end Kernel panic - not syncing ]---`),
    h('button', { class: 'pbtn primary', style: { marginTop: '20px' }, onclick: () => powerOn() }, icon('restart'), 'Reboot System')));
}

// ---------- Desktop Icons, Marquee Selection & Drag-and-Drop ----------
const DESK_CW = 90, DESK_CH = 90;
let deskSel = new Set(), deskAnchor = null, deskItems = [];

function deskDir() { return '/home/' + RT.session.user + '/Desktop'; }
function userDeskPos() {
  ST.deskPos = ST.deskPos || {};
  const u = RT.session.user;
  ST.deskPos[u] = ST.deskPos[u] || {};
  return ST.deskPos[u];
}
function deskGridBounds() {
  const r = SH.icons ? localRect(SH.icons) : { width: 0, height: 0, left: 66, top: 38 };
  const w = r.width || Math.max(360, screenW() - 76);
  const hh = r.height || Math.max(280, screenH() - 48);
  return {
    left: r.left || 66,
    top: r.top || 38,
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
function uniquePosixName(dirPath, name, copyMode) {
  const d = getNode(dirPath);
  if (!d || d.t !== 'd' || !d.c[name]) return name;
  const i = name.lastIndexOf('.');
  const isFile = !d.c[name] || d.c[name].t !== 'd';
  const stem = i > 0 && isFile ? name.slice(0, i) : name;
  const ext = i > 0 && isFile ? name.slice(i) : '';
  if (copyMode) {
    let cand = `${stem} (copy)${ext}`, k = 2;
    while (d.c[cand]) cand = `${stem} (copy ${k++})${ext}`;
    return cand;
  }
  let k = 2, cand = `${stem} (${k})${ext}`;
  while (d.c[cand]) cand = `${stem} (${++k})${ext}`;
  return cand;
}
function paintDeskSel() {
  for (const it of deskItems) it.el.classList.toggle('sel', deskSel.has(it.key));
}
function selectedDeskItems() { return deskItems.filter(it => deskSel.has(it.key)); }
function selectedDeskPaths() { return selectedDeskItems().filter(it => it.path).map(it => it.path); }

async function pasteIntoDir(dstDir, parentWin) {
  if (!RT.clip || !RT.clip.paths || !RT.clip.paths.length) return;
  const tok = curToken();
  const isCopy = RT.clip.mode === 'copy';
  for (const s of RT.clip.paths) {
    const sameDir = normPath(parentPath(s)) === normPath(dstDir);
    if (!isCopy && sameDir) continue;
    const nm = uniquePosixName(dstDir, baseName(s), isCopy && sameDir);
    const dstPath = joinPath(dstDir, nm);
    try {
      if (isCopy) fsCp(s, dstPath, tok, { recursive: true });
      else fsMv(s, dstPath, tok);
    } catch (e) {
      if (e.code === 'EACCES') await withRoot(rtok => isCopy ? fsCp(s, dstPath, rtok, { recursive: true }) : fsMv(s, dstPath, rtok), parentWin, `Modify files in ${dstDir}`);
      else await errBox(e.message, parentWin, 'File Operation');
    }
  }
  if (!isCopy) RT.clip = null;
  renderDesktopIcons();
}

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
    if ((e.ctrlKey || e.metaKey) && lc(e.key) === 'c' && selPaths.length) { e.preventDefault(); RT.clip = { mode: 'copy', paths: selPaths }; return; }
    if ((e.ctrlKey || e.metaKey) && lc(e.key) === 'x' && selPaths.length) { e.preventDefault(); RT.clip = { mode: 'cut', paths: selPaths }; return; }
    if ((e.ctrlKey || e.metaKey) && lc(e.key) === 'v' && RT.clip) { e.preventDefault(); pasteIntoDir(deskDir(), null); return; }
    if (e.key === 'Delete' && selPaths.length) {
      e.preventDefault();
      const tok = curToken();
      for (const p of selPaths) { try { fsTrash(p, tok); } catch (err) { errBox(err.message); break; } }
      renderDesktopIcons();
      return;
    }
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
  closeFlyout(); closeActivities(); closeMenu();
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
  const gb = deskGridBounds();
  const boxes = deskItems.map(it => {
    const b = localRect(it.el);
    if (b.width > 0 && b.height > 0) return { key: it.key, left: b.left, top: b.top, right: b.right, bottom: b.bottom };
    const lx = gb.left + it.col * DESK_CW;
    const ly = gb.top + it.row * DESK_CH;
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

function canLinuxDropToDir(paths, dstDir, copyMode) {
  if (!paths.length || !dstDir || dstDir.startsWith('trash:') || dstDir.startsWith('smb:')) return false;
  const dst = normPath(dstDir);
  return paths.some(p => {
    if (!p || p === '__sys__' || p.startsWith('smb:')) return false;
    const sp = normPath(p);
    if (sp === dst || (dst + '/').startsWith(sp + '/')) return false;
    return copyMode || normPath(parentPath(sp)) !== dst;
  });
}

function hitTestLinuxDrop(clientX, clientY, dragPaths, dragDeskItems, copyMode) {
  const fromDesktop = !!(dragDeskItems && dragDeskItems.length);
  const realPaths = dragPaths.filter(p => p && p !== '__sys__');
  const hitEl = typeof document.elementFromPoint === 'function' ? document.elementFromPoint(clientX, clientY) : null;
  if (hitEl) {
    for (let cur = hitEl; cur && cur !== document.body; cur = cur.parentElement) {
      if (cur.__dropTarget) {
        const raw = typeof cur.__dropTarget === 'function' ? cur.__dropTarget() : cur.__dropTarget;
        if (raw) {
          if (raw.iconIt && dragDeskItems && dragDeskItems.includes(raw.iconIt)) break;
          if (raw.kind === 'trash' && realPaths.length) return Object.assign({}, raw, { hl: cur });
          if (raw.kind === 'dir' && canLinuxDropToDir(realPaths, raw.dir, copyMode)) return Object.assign({}, raw, { hl: cur });
        }
      }
      if (cur.classList && cur.classList.contains('win')) return { kind: 'none' };
    }
  } else {
    const openWins = WM.wins.filter(w => !w.min && !w.closed).sort((a, b) => (+b.el.style.zIndex || 0) - (+a.el.style.zIndex || 0));
    for (const w of openWins) {
      const wr = w.el.getBoundingClientRect();
      if (wr.width > 0 && clientX >= wr.left && clientX <= wr.right && clientY >= wr.top && clientY <= wr.bottom) {
        if (w.__dropTarget) {
          const raw = typeof w.__dropTarget === 'function' ? w.__dropTarget(clientX, clientY) : w.__dropTarget;
          if (raw && raw.kind === 'trash' && realPaths.length) return raw;
          if (raw && raw.kind === 'dir' && canLinuxDropToDir(realPaths, raw.dir, copyMode)) return raw;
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
        if (raw.kind === 'trash' && realPaths.length) return Object.assign({}, raw, { hl: it.el });
        if (raw.kind === 'dir' && canLinuxDropToDir(realPaths, raw.dir, copyMode)) return Object.assign({}, raw, { hl: it.el });
      }
    }
  }
  if (fromDesktop) return { kind: 'grid' };
  if (canLinuxDropToDir(realPaths, deskDir(), copyMode)) return { kind: 'dir', dir: deskDir(), label: 'Desktop', deskDrop: true };
  return { kind: 'none' };
}

async function executeLinuxDrop(paths, target, ev) {
  const realPaths = paths.filter(p => p && p !== '__sys__');
  if (!realPaths.length || !target) return;
  const tok = curToken();
  if (target.kind === 'trash') {
    for (const p of realPaths) {
      try { fsTrash(p, tok); }
      catch (err) {
        if (err.code === 'EACCES') await withRoot(rtok => fsTrash(p, rtok), target.win, `Move ${p} to Trash`);
        else await errBox(err.message, target.win, 'Move to Trash');
      }
    }
    renderDesktopIcons();
    return;
  }
  if (target.kind === 'dir') {
    const copyMode = !!ev.ctrlKey;
    const gb = deskGridBounds();
    const posMap = userDeskPos();
    const occupied = new Set(deskItems.map(it => it.col + ',' + it.row));
    let dropCol = target.deskDrop ? clamp(Math.floor((ev.clientX - gb.left) / DESK_CW), 0, gb.maxCols - 1) : 0;
    let dropRow = target.deskDrop ? clamp(Math.floor((ev.clientY - gb.top) / DESK_CH), 0, gb.maxRows - 1) : 0;
    const createdKeys = [];
    for (const p of realPaths) {
      if (!canLinuxDropToDir([p], target.dir, copyMode)) continue;
      const sameDir = normPath(parentPath(p)) === normPath(target.dir);
      const nm = uniquePosixName(target.dir, baseName(p), copyMode && sameDir);
      const dstPath = joinPath(normPath(target.dir), nm);
      try {
        if (copyMode) fsCp(p, dstPath, tok, { recursive: true });
        else fsMv(p, dstPath, tok);
      } catch (err) {
        if (err.code === 'EACCES') {
          const ok = await withRoot(rtok => { if (copyMode) fsCp(p, dstPath, rtok, { recursive: true }); else fsMv(p, dstPath, rtok); return true; }, target.win, `${copyMode ? 'Copy' : 'Move'} to ${target.dir}`);
          if (!ok) continue;
        } else {
          await errBox(err.message, target.win, 'File Operation');
          continue;
        }
      }
      if (normPath(target.dir) === normPath(deskDir())) {
        const k = 'p:' + dstPath;
        if (target.deskDrop) {
          const cell = nearestFreeCell(dropCol, dropRow, occupied, gb.maxCols, gb.maxRows);
          posMap[k] = cell;
          occupied.add(cell.c + ',' + cell.r);
          dropRow++;
        }
        createdKeys.push(k);
      }
    }
    if (createdKeys.length) deskSel = new Set(createdKeys);
    saveState();
    renderDesktopIcons();
  }
}

function startLinuxFileDrag(e, paths, opts = {}) {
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
    const target = hitTestLinuxDrop(ev.clientX, ev.clientY, paths, dragDeskItems, ev.ctrlKey);
    clearHl();
    if (target.hl) { hlEl = target.hl; hlEl.classList.add('drop-over'); }
    let txt = '';
    if (target.kind === 'trash') txt = 'Move to Trash';
    else if (target.kind === 'dir') txt = `${ev.ctrlKey ? 'Copy' : 'Move'} to ${target.label || baseName(target.dir) || '/'}`;
    else if (!dragDeskItems && paths.length) txt = `${paths.length} item${paths.length > 1 ? 's' : ''}`;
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
    const target = hitTestLinuxDrop(ev.clientX, ev.clientY, paths, dragDeskItems, ev.ctrlKey);
    if (target.kind === 'grid' && dragDeskItems) {
      if (ST.cfg.autoArrange) { renderDesktopIcons(); return; }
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
    if (target.kind === 'trash' || target.kind === 'dir') executeLinuxDrop(paths, target, ev);
  };

  window.addEventListener('pointermove', mv);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
}

function renameDesktop(el, it) {
  const nm = el.querySelector('.nm');
  if (!nm || !it.path) return;
  const inp = h('input', { value: it.node.n });
  nm.replaceWith(inp); inp.focus();
  const i = it.node.n.lastIndexOf('.');
  inp.setSelectionRange(0, i > 0 && it.node.t !== 'd' ? i : it.node.n.length);
  let done = false;
  const fin = ok => {
    if (done) return; done = true;
    const val = inp.value.trim();
    if (ok && val && val !== it.node.n && !val.includes('/')) {
      try {
        const oldKey = it.key;
        const posMap = userDeskPos();
        const savedCell = posMap[oldKey];
        const newPath = joinPath(parentPath(it.path), val);
        if (getNode(newPath, false)) throw fsErr('EEXIST', newPath);
        fsMv(it.path, newPath, curToken());
        const newKey = 'p:' + newPath;
        if (savedCell) { posMap[newKey] = savedCell; delete posMap[oldKey]; saveState(); }
        if (deskSel.has(oldKey)) { deskSel.delete(oldKey); deskSel.add(newKey); }
      } catch (err) { errBox(err.message, null, 'Rename'); }
    }
    renderDesktopIcons();
  };
  inp.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') fin(true); if (e.key === 'Escape') fin(false); });
  inp.addEventListener('blur', () => fin(true));
}

function renderDesktopIcons() {
  if (!RT.session || !SH.icons) return;
  clear(SH.icons);
  const homeDir = '/home/' + RT.session.user;
  const items = [
    { key: 'sys:Home', name: 'Home', icon: 'home', open: () => launchApp('files', { args: homeDir }), sys: true },
    { key: 'sys:Trash', name: 'Trash', icon: trashItems(RT.session.user).length ? 'trashfull' : 'trash', open: () => launchApp('files', { args: 'trash://' }), sys: true },
  ];
  const tok = curToken();
  let list = [];
  try { list = fsList(deskDir(), tok, ST.cfg.hiddenFiles); } catch (e) {}
  for (const n of list) {
    const p = joinPath(deskDir(), n.n);
    items.push({ key: 'p:' + p, name: n.n, icon: fileIcon(n), path: p, node: n, open: () => xdgOpen(p) });
  }

  const validKeys = new Set(items.map(x => x.key));
  deskSel = new Set([...deskSel].filter(k => validKeys.has(k)));
  if (deskAnchor && !validKeys.has(deskAnchor)) deskAnchor = null;

  const gb = deskGridBounds();
  const posMap = userDeskPos();
  const used = new Set();

  if (!ST.cfg.autoArrange) {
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

    if (it.sys && it.name === 'Trash') {
      el.__dropTarget = { kind: 'trash', label: 'Trash', iconIt: it };
    } else if (it.sys && it.name === 'Home') {
      el.__dropTarget = { kind: 'dir', dir: homeDir, label: 'Home', iconIt: it };
    } else if (it.node && it.node.t === 'd') {
      el.__dropTarget = { kind: 'dir', dir: it.path, label: it.name, iconIt: it };
    } else if (it.node && it.node.t === 'l') {
      const targetNode = getNode(it.path, true);
      if (targetNode && targetNode.t === 'd') el.__dropTarget = { kind: 'dir', dir: it.path, label: it.name, iconIt: it };
    }

    el.addEventListener('pointerdown', e => {
      if (e.target.tagName === 'INPUT') return;
      e.stopPropagation();
      closeFlyout(); closeActivities(); closeMenu();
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
        startLinuxFileDrag(e, dragPaths.length ? dragPaths : ['__sys__'], {
          deskItems: dragItems,
          onClickNoDrag: collapseOnClick ? () => { deskSel = new Set([it.key]); deskAnchor = it.key; paintDeskSel(); } : null,
        });
      }
    });
    el.addEventListener('dblclick', () => it.open());
    el.addEventListener('keydown', e => {
      if (e.target.tagName === 'INPUT') return;
      if (e.key === 'Enter') { e.stopPropagation(); it.open(); }
      if (e.key === 'Delete' && selectedDeskPaths().length) {
        e.stopPropagation();
        for (const p of selectedDeskPaths()) { try { fsTrash(p, tok); } catch (err) { errBox(err.message); break; } }
        renderDesktopIcons();
      }
      if (e.key === 'F2' && it.path) { e.stopPropagation(); renameDesktop(el, it); }
    });
    el.addEventListener('contextmenu', e => {
      e.preventDefault(); e.stopPropagation();
      if (!deskSel.has(it.key)) { deskSel = new Set([it.key]); deskAnchor = it.key; paintDeskSel(); }
      const selItems = selectedDeskItems();
      const selPaths = selectedDeskPaths();
      if (selItems.length === 1 && it.sys) {
        contextMenu(e.clientX, e.clientY, it.name === 'Home'
          ? [{ label: 'Open', bold: true, action: it.open }]
          : [{ label: 'Open Trash', bold: true, action: it.open }, { label: 'Empty Trash', icon: 'trash', disabled: !trashItems(RT.session.user).length, action: () => { fsEmptyTrash(tok); renderDesktopIcons(); } }]);
      } else if (selPaths.length) {
        const only = selPaths.length === 1 ? selItems.find(x => x.path) : null;
        contextMenu(e.clientX, e.clientY, [
          { label: 'Open', bold: true, action: () => selPaths.forEach(p => xdgOpen(p)) },
          only && only.node.t !== 'd' ? { label: 'Open in Text Editor', icon: 'editor', action: () => launchApp('editor', { args: only.path }) } : null,
          only && only.node.t === 'd' ? { label: 'Open in Terminal', icon: 'terminal', action: () => launchApp('terminal', { cwd: only.path }) } : null,
          { sep: 1 },
          { label: 'Copy', icon: 'file', action: () => { RT.clip = { mode: 'copy', paths: selPaths }; } },
          { label: 'Cut', icon: 'file', action: () => { RT.clip = { mode: 'cut', paths: selPaths }; } },
          only && RT.clip ? { label: 'Paste into Folder', display: only.node.t === 'd', action: () => pasteIntoDir(only.path, null) } : null,
          only ? { label: 'Rename...', action: () => renameDesktop(only.el, only) } : null,
          { label: 'Move to Trash', icon: 'trash', action: () => { try { for (const p of selPaths) fsTrash(p, curToken()); renderDesktopIcons(); } catch (err) { errBox(err.message); } } },
          only ? { sep: 1 } : null,
          only && typeof openFileProps === 'function' ? { label: 'Properties', icon: 'info', action: () => openFileProps(only.path, null, renderDesktopIcons) } : null,
        ].filter(x => x && x.display !== false));
      }
    });
    SH.icons.appendChild(el);
  }
}

function desktopMenu(e) {
  contextMenu(e.clientX, e.clientY, [
    { label: 'New Document', icon: 'txt', action: async () => { const nm = await promptBox({ title: 'New File', label: 'File name:', value: 'untitled.txt' }); if (nm) { try { fsWrite(joinPath(deskDir(), nm), '', curToken()); renderDesktopIcons(); } catch (err) { errBox(err.message); } } } },
    { label: 'New Folder', icon: 'folder', action: async () => { const nm = await promptBox({ title: 'New Folder', label: 'Folder name:', value: 'New Folder' }); if (nm) { try { fsMkdir(joinPath(deskDir(), nm), curToken()); renderDesktopIcons(); } catch (err) { errBox(err.message); } } } },
    RT.clip ? { label: `Paste (${RT.clip.paths.length})`, action: () => pasteIntoDir(deskDir(), null) } : { label: 'Paste', disabled: true },
    { sep: 1 },
    { label: 'Auto Arrange Icons', check: !!ST.cfg.autoArrange, action: () => { ST.cfg.autoArrange = !ST.cfg.autoArrange; saveState(); renderDesktopIcons(); } },
    { label: 'Show Hidden Files', check: !!ST.cfg.hiddenFiles, action: () => { ST.cfg.hiddenFiles = !ST.cfg.hiddenFiles; saveState(); renderDesktopIcons(); } },
    { sep: 1 },
    { label: 'Open in Terminal', icon: 'terminal', action: () => launchApp('terminal', { cwd: deskDir() }) },
    { label: 'Change Settings', icon: 'settings', action: () => launchApp('settings') },
  ]);
}

// ---------- Top Bar & Dock ----------
function renderTopBar() {
  if (!SH.topbar || !RT.session) return;
  const tb = SH.topbar;
  clear(tb);
  const st = netStatus();
  const left = h('div', { class: 'row' },
    h('button', { class: 'tb-pill' + (SH.act ? ' on' : ''), onclick: e => { e.stopPropagation(); toggleActivities(false); } }, 'Activities'));
  const center = h('button', { class: 'tb-pill tb-center-clock', onclick: e => { e.stopPropagation(); calendarFlyout(); } }, fmtDT(Date.now(), 'top'));
  const right = h('div', { class: 'tb-sys' },
    h('button', { class: 'tb-pill', title: 'Your own computer (External SSH / SFTP / Port Probe)', onclick: e => { e.stopPropagation(); openLaptopWindow(); } }, icon('laptop'), h('span', null, 'Student Laptop')),
    h('button', { class: 'tb-pill' + (ST.usb.plugged ? ' usb-on' : ''), title: ST.usb.plugged ? 'USB Connected: ' + USB_DEV.label : 'Plug in USB Flash Drive', onclick: e => { e.stopPropagation(); usbMenu(e.currentTarget); } }, icon('usbtray')),
    h('button', { class: 'tb-pill', title: fsElement() ? 'Exit Fullscreen (Esc)' : 'Fullscreen', onclick: e => { e.stopPropagation(); toggleFullscreen(); } }, icon(fsElement() ? 'fullscrx' : 'fullscr')),
    h('button', { class: 'tb-pill', title: 'System Menu', onclick: e => { e.stopPropagation(); systemFlyout(); } }, icon(st === 'ok' ? 'net' : 'netoff'), icon('power')));
  tb.append(left, center, right);
}

function renderDock() {
  if (!SH.dock || !RT.session) return;
  const d = SH.dock;
  clear(d);
  const list = h('div', { class: 'dock-list' });
  const groups = [];
  for (const id of DOCK_PINNED) groups.push({ app: id, pinned: true });
  for (const w of WM.wins) {
    if (!w.taskbar) continue;
    let g = groups.find(x => x.app === w.app);
    if (!g) { g = { app: w.app }; groups.push(g); }
    (g.wins = g.wins || []).push(w);
  }
  for (const g of groups) {
    const app = APPS[g.app];
    const ic = app ? app.icon : (g.wins && g.wins[0].icon) || 'terminal';
    const active = g.wins && g.wins.includes(WM.active);
    const b = h('button', { class: 'dock-btn' + (g.wins ? ' open' : '') + (active ? ' active' : ''), title: app ? app.name : (g.wins ? g.wins[0].title : '') }, icon(ic));
    b.addEventListener('click', e => {
      e.stopPropagation(); closeActivities();
      if (!g.wins) { launchApp(g.app); return; }
      if (g.wins.length === 1) { const w = g.wins[0]; if (w === WM.active && !w.min) minimizeWin(w); else restoreFromMin(w); return; }
      const r = b.getBoundingClientRect();
      contextMenu(r.right + 6, r.top, g.wins.map(w => ({ label: w.title, icon: w.icon, action: () => restoreFromMin(w) })));
    });
    b.addEventListener('contextmenu', e => {
      e.preventDefault(); e.stopPropagation();
      const items = [];
      if (app) items.push({ label: 'New Window: ' + app.name, icon: app.icon, action: () => launchApp(g.app) });
      if (g.wins) items.push({ sep: 1 }, { label: g.wins.length > 1 ? 'Close All' : 'Quit', icon: 'wclose', action: () => g.wins.forEach(w => closeWin(w)) });
      const r = b.getBoundingClientRect();
      contextMenu(r.right + 6, r.top, items);
    });
    list.appendChild(b);
  }
  const appsBtn = h('button', { class: 'dock-apps', title: 'Show Apps', onclick: e => { e.stopPropagation(); toggleActivities(true); } }, icon('apps'));
  d.append(list, appsBtn);
}

// ---------- Flyouts & Activities ----------
function closeFlyout() { if (SH.flyout) { SH.flyout.remove(); SH.flyout = null; } }
function flyout(el) {
  closeFlyout(); closeActivities();
  SH.flyout = el; SH.screen.appendChild(el);
  const off = e => { if (!el.contains(e.target)) { closeFlyout(); document.removeEventListener('pointerdown', off, true); } };
  setTimeout(() => document.addEventListener('pointerdown', off, true), 0);
}
function usbMenu(anchor) {
  const r = anchor.getBoundingClientRect();
  const items = ST.usb.plugged
    ? [{ label: 'Open ' + USB_DEV.label, icon: 'folder', action: () => launchApp('files', { args: usbMountPath() }) }, { label: 'Safely Eject ' + USB_DEV.product, icon: 'usb', action: () => usbUnplug(true) }, { label: 'Force Pull (without ejecting)', icon: 'warn', action: () => usbUnplug(false) }]
    : [{ label: `Plug in USB (${USB_DEV.vendor} ${USB_DEV.product} 32GB)`, icon: 'usb', action: () => usbPlug() }];
  contextMenu(r.left - 140, r.bottom + 6, items);
}
function systemFlyout() {
  const n = netIf(), st = netStatus();
  flyout(h('div', { class: 'flyout qpanel' },
    h('h4', null, `${RT.session.user}@${ST.hostname}`),
    h('div', { class: 'qcard' }, icon(st === 'ok' ? 'net' : 'netoff'), h('div', { class: 'grow' }, h('b', null, `Wired (${HW.nic})`), h('small', null, n.hasIp ? `${n.ip}/${maskBits(n.mask)} · ${st === 'ok' ? 'Connected' : 'No Internet'}` : 'Disconnected'))),
    h('div', { class: 'qcard' }, icon('firewall'), h('div', { class: 'grow' }, h('b', null, `UFW Firewall: ${ST.cfg.ufw.enabled ? 'Active' : 'Inactive'}`), h('small', null, `SSH server: ${RT.svc.ssh === 'active' ? 'Running (:' + getSshConfig().port + ')' : 'Stopped'}`))),
    h('div', { class: 'qbtns' },
      h('button', { class: 'qbtn', onclick: () => { closeFlyout(); launchApp('settings'); } }, icon('settings'), 'Settings'),
      h('button', { class: 'qbtn', onclick: () => { closeFlyout(); openLaptopWindow(); } }, icon('laptop'), 'Student Laptop'),
      h('button', { class: 'qbtn', onclick: () => { closeFlyout(); lockWorkstation(); } }, icon('lock'), 'Lock'),
      h('button', { class: 'qbtn', onclick: () => { closeFlyout(); signOut(); } }, icon('signout'), 'Log Out'),
      h('button', { class: 'qbtn', onclick: () => { closeFlyout(); powerAction('restart'); } }, icon('restart'), 'Restart'),
      h('button', { class: 'qbtn', onclick: () => { closeFlyout(); powerAction('shutdown'); } }, icon('power'), 'Power Off'))));
}
function calendarFlyout() {
  const p = localParts(Date.now());
  const first = new Date(Date.UTC(p.y, p.mo - 1, 1)).getUTCDay();
  const days = new Date(Date.UTC(p.y, p.mo, 0)).getUTCDate();
  const rows = []; let d = 1 - first;
  for (let w = 0; w < 6; w++) { const tr = h('tr'); for (let i = 0; i < 7; i++, d++) tr.appendChild(h('td', { class: d === p.d ? 'today' : (d < 1 || d > days ? 'out' : '') }, h('span', null, d < 1 || d > days ? '' : d))); rows.push(tr); if (d > days) break; }
  flyout(h('div', { class: 'flyout calendar' },
    h('div', { class: 'big' }, fmtDT(Date.now(), 'long')),
    h('div', { class: 'small', style: { color: '#bbb' } }, fmtDT(Date.now(), 'month')),
    h('table', null, h('tr', null, ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map(x => h('th', null, x))), rows),
    h('div', { class: 'small', style: { marginTop: '10px', color: '#bbb' } }, tzById(ST.tz).disp)));
}

function closeActivities() { if (SH.act) { SH.act.remove(); SH.act = null; renderTopBar(); } }
function toast(o) {
  if (!RT.session || RT.locked || !SH.screen) return;
  const t = h('div', { class: 'toast' }, icon(o.icon || 'info'), h('div', { class: 'grow' }, h('div', { class: 'app' }, icon(o.icon || 'info'), o.app || 'Ubuntu'), h('b', null, o.title), h('div', { class: 'small' }, o.text)), h('button', { class: 'x', onclick: e => { e.stopPropagation(); t.remove(); } }, '✕'));
  if (o.onclick) t.addEventListener('click', () => { t.remove(); o.onclick(); });
  for (const old of $$('.toast', SH.screen)) old.remove();
  SH.screen.appendChild(t);
  setTimeout(() => t.remove(), o.ms || 7000);
}
function toggleActivities(showGrid) {
  if (SH.act) { closeActivities(); return; }
  closeFlyout(); closeMenu();
  const sinp = h('input', { placeholder: 'Type to search apps or settings...' });
  const winsBox = h('div', { class: 'act-wins' });
  const grid = h('div', { class: 'act-grid' });
  const wrap = h('div', { class: 'activities' }, h('div', { class: 'act-search' }, icon('search'), sinp), winsBox, grid);
  wrap.addEventListener('pointerdown', e => { if (e.target === wrap) closeActivities(); });
  SH.act = wrap; SH.screen.appendChild(wrap); renderTopBar();

  function draw(q) {
    clear(winsBox); clear(grid);
    const open = WM.wins.filter(w => w.taskbar);
    if (!q && !showGrid && open.length) {
      for (const w of open) winsBox.appendChild(h('div', { class: 'act-win', onclick: () => { closeActivities(); restoreFromMin(w); } }, h('div', { class: 'cap' }, icon(w.icon), w.title), h('div', { class: 'pv' }, icon(w.icon))));
    }
    const list = q ? searchApps(q) : allApps();
    for (const a of list) {
      grid.appendChild(h('div', { class: 'act-app', onclick: () => { closeActivities(); launchApp(a.id); } }, icon(a.icon), h('div', null, a.name, a.cat ? h('small', null, a.cat) : null)));
    }
  }
  sinp.addEventListener('input', () => draw(sinp.value.trim()));
  sinp.addEventListener('keydown', e => {
    if (e.key === 'Escape') closeActivities();
    if (e.key === 'Enter') { const r = searchApps(sinp.value.trim()); if (r[0]) { closeActivities(); launchApp(r[0].id); } }
  });
  draw('');
  setTimeout(() => sinp.focus(), 40);
}
