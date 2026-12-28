// ---------- window manager & display scale ----------
const WM = { wins: [], z: 100, seq: 0, layer: null };
const TASKBAR_H = 48;
const DISPLAY_SCALES = [
  ['0.75', '75%'], ['0.9', '90%'], ['1', '100% (Recommended)'],
  ['1.1', '110%'], ['1.25', '125%'], ['1.5', '150%'], ['1.75', '175%'], ['2', '200%'],
];
function uiScale() {
  const v = ST && ST.cfg && ST.cfg.theme && Number(ST.cfg.theme.scale);
  return (v >= 0.75 && v <= 2) ? v : 1;
}
function screenW() { return (window.innerWidth || 1200) / uiScale(); }
function screenH() { return (window.innerHeight || 800) / uiScale(); }
function localRect(el) {
  const r = el.getBoundingClientRect(), s = uiScale();
  return { left: r.left / s, top: r.top / s, right: r.right / s, bottom: r.bottom / s, width: r.width / s, height: r.height / s };
}
function applyDisplayScale() {
  if (!SH.screen) return;
  const s = uiScale();
  if (s === 1) {
    Object.assign(SH.screen.style, { transform: '', transformOrigin: '', width: '', height: '', right: '', bottom: '' });
  } else {
    Object.assign(SH.screen.style, {
      transformOrigin: '0 0', transform: `scale(${s})`,
      width: (100 / s) + 'vw', height: (100 / s) + 'vh', right: 'auto', bottom: 'auto',
    });
  }
  const ds = deskSize();
  for (const w of WM.wins) {
    if (w.closed || w.max) continue;
    if (w.snapped) {
      const sr = snapZoneRect(ds, w.snapped);
      if (sr) {
        Object.assign(w.el.style, { left: sr.left + 'px', top: sr.top + 'px', width: sr.width + 'px', height: sr.height + 'px' });
        if (w.onResize) w.onResize();
      }
      continue;
    }
    const cw = parseFloat(w.el.style.width) || 600, ch = parseFloat(w.el.style.height) || 400;
    const cl = parseFloat(w.el.style.left) || 0, ct = parseFloat(w.el.style.top) || 0;
    const nw = Math.min(cw, Math.max(w.minW || 240, ds.w - 16));
    const nh = Math.min(ch, Math.max(w.minH || 160, ds.h - 16));
    w.el.style.width = nw + 'px';
    w.el.style.height = nh + 'px';
    w.el.style.left = clamp(cl, 0, Math.max(0, ds.w - 80)) + 'px';
    w.el.style.top = clamp(ct, 0, Math.max(0, ds.h - 32)) + 'px';
  }
}
function deskSize() { const r = localRect($('#screen')); return { w: r.width || screenW(), h: (r.height || screenH()) - TASKBAR_H }; }
function openWin(o) {
  const ds = deskSize();
  const w = Math.min(o.w || 760, ds.w - 20), hh = Math.min(o.h || 520, ds.h - 20);
  const n = WM.seq++ % 8;
  let x = o.x != null ? o.x : (o.center || o.parent ? (ds.w - w) / 2 : 70 + n * 28), y = o.y != null ? o.y : (o.center || o.parent ? (ds.h - hh) / 2.4 : 30 + n * 26);
  if (o.parent && !o.parent.closed) { const pr = localRect(o.parent.el); x = pr.left + (pr.width - w) / 2; y = Math.max(10, pr.top + (pr.height - hh) / 3); }
  x = clamp(x, 0, Math.max(0, ds.w - w)); y = clamp(y, 0, Math.max(0, ds.h - hh));
  const win = { id: 'w' + (++WM.z), title: o.title || '', icon: o.icon || 'exe', app: o.app || 'app', proc: o.proc || null, parent: o.parent || null, modal: !!o.modal, dialog: !!o.dialog, taskbar: o.taskbar !== false && !o.dialog, subs: [], children: [], onClose: o.onClose, max: false, min: false };
  const mxBtn = o.resizable === false || o.dialog ? null : h('button', { class: 'wb mx', title: 'Maximize', onclick: e => { e.stopPropagation(); closeSnapFlyout(); toggleMax(win); } }, icon('wmax'));
  const tb = h('div', { class: 'tbar' },
    h('div', { class: 'ti' }, o.dialog && !o.icon ? null : icon(win.icon), h('span', null, win.title)),
    o.minimizable === false || o.dialog ? null : h('button', { class: 'wb', title: 'Minimize', onclick: e => { e.stopPropagation(); minimizeWin(win); } }, icon('wmin')),
    mxBtn,
    h('button', { class: 'wb close', title: 'Close', onclick: e => { e.stopPropagation(); closeWin(win); } }, icon('wclose')));
  const body = h('div', { class: 'wbody' });
  const el = h('div', { class: 'win' + (o.dark ? ' dark' : '') + (o.dialog ? ' dialog' : '') + (o.cls ? ' ' + o.cls : ''), style: { left: x + 'px', top: y + 'px', width: w + 'px', height: hh + 'px', zIndex: ++WM.z } }, tb, body);
  // o.sizable: a dialog whose edges can still be dragged (like Event Properties)
  if ((o.resizable !== false && !o.dialog) || o.sizable) for (const d of ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']) el.appendChild(h('div', { class: 'rs ' + d, onpointerdown: e => startResize(e, win, d) }));
  Object.assign(win, { el, body, tbar: tb, minW: o.minW || 320, minH: o.minH || 180 });
  if (mxBtn) bindSnapFlyout(win, mxBtn);
  win.subs.push(() => { if (SNAP_UI.flyWin === win) closeSnapFlyout(); });
  win.setTitle = t => { win.title = t; tb.querySelector('.ti span').textContent = t; renderTaskbar(); };
  win.close = () => closeWin(win);
  win.focus = () => focusWin(win);
  win.on = (topic, fn) => { win.subs.push(bus.on(topic, fn)); };
  tb.addEventListener('pointerdown', e => startDrag(e, win));
  tb.addEventListener('dblclick', e => { if (o.resizable !== false && !o.dialog && !e.target.closest('.wb, .term-fz')) toggleMax(win); });
  el.addEventListener('pointerdown', () => focusWin(win), true);
  WM.layer.appendChild(el);
  WM.wins.push(win);
  if (typeof closeTaskView === 'function' && SH && SH.taskview) closeTaskView();
  if (win.parent) { win.parent.children.push(win); if (win.modal) blockWin(win.parent, win); }
  if (win.proc) { const p = procByPid(win.proc); if (p) { p.wins.push(win.id); if (!p.title) p.title = win.title; } }
  focusWin(win);
  if (o.max) toggleMax(win);
  return win;
}
function blockWin(parent, child) {
  parent.blockedBy = child;
  let cover = parent.body.querySelector(':scope > .modal-cover');
  if (!cover) { cover = h('div', { class: 'modal-cover', onpointerdown: e => { e.stopPropagation(); if (parent.blockedBy) focusWin(parent.blockedBy); } }); parent.body.appendChild(cover); }
  cover.style.display = 'block';
}
function unblockWin(parent) {
  parent.blockedBy = null;
  const cover = parent.body.querySelector(':scope > .modal-cover');
  if (cover) cover.style.display = 'none';
}
function focusWin(win) {
  if (!win || win.closed) return;
  if (win.blockedBy && !win.blockedBy.closed) { win = win.blockedBy; }
  if (win.min) { win.min = false; win.el.classList.remove('min'); }
  win.el.style.zIndex = ++WM.z;
  for (const c of win.children) if (!c.closed) c.el.style.zIndex = ++WM.z;
  for (const w of WM.wins) w.el.classList.toggle('inactive', w !== win && !win.children.includes(w));
  WM.active = win;
  renderTaskbar();
}
function minimizeWin(win) {
  win.min = true; win.el.classList.add('min');
  for (const c of win.children) if (!c.closed) c.el.classList.add('min');
  if (WM.active === win) { WM.active = null; const top = topWin(); if (top) focusWin(top); }
  renderTaskbar();
}
function restoreFromMin(win) { win.min = false; win.el.classList.remove('min'); for (const c of win.children) if (!c.closed) c.el.classList.remove('min'); focusWin(win); }
function topWin() { return WM.wins.filter(w => !w.min && !w.closed).sort((a, b) => +b.el.style.zIndex - +a.el.style.zIndex)[0]; }
function toggleMax(win) {
  if (!win.max) {
    if (!win.snapped) win.prev = { left: win.el.style.left, top: win.el.style.top, width: win.el.style.width, height: win.el.style.height };
    win.snapped = null;
    win.el.classList.remove('snapped');
    Object.assign(win.el.style, { left: '0px', top: '0px', width: '100%', height: `calc(100% - ${TASKBAR_H}px)` });
    win.max = true; win.el.classList.add('max');
  } else {
    if (win.prev) Object.assign(win.el.style, win.prev);
    win.max = false; win.el.classList.remove('max');
  }
  const b = win.tbar.querySelector('.mx'); if (b) { clear(b).appendChild(icon(win.max ? 'wrest' : 'wmax')); b.title = win.max ? 'Restore Down' : 'Maximize'; }
  if (win.onResize) win.onResize();
}
async function closeWin(win, force) {
  if (win.closed) return;
  if (!force && win.blockedBy && !win.blockedBy.closed) { focusWin(win.blockedBy); return; }
  if (!force && win.onClose) { const r = await win.onClose(); if (r === false) return; }
  win.closed = true;
  for (const c of win.children.slice()) closeWin(c, true);
  for (const u of win.subs) u();
  win.el.remove();
  WM.wins = WM.wins.filter(w => w !== win);
  if (win.parent) { win.parent.children = win.parent.children.filter(c => c !== win); if (win.parent.blockedBy === win) unblockWin(win.parent); if (!win.parent.closed) focusWin(win.parent); }
  if (win.resolve) win.resolve(win.result);
  if (win.proc) {
    const p = procByPid(win.proc);
    if (p) { p.wins = p.wins.filter(x => x !== win.id); if (!p.wins.length && !p.keep) killProc(p.pid, 'close'); }
  }
  if (WM.active === win) { WM.active = null; const t = topWin(); if (t) focusWin(t); }
  renderTaskbar();
}
function closeWinsOfProc(pid) { for (const w of WM.wins.slice()) if (w.proc === pid) closeWin(w, true); }
function closeAllWins() { for (const w of WM.wins.slice()) closeWin(w, true); }
const SNAP_LAYOUTS = [
  {
    id: '2v',
    title: "2'li Dikey (Sol / Sağ)",
    tiles: [
      { zone: 'left', l: 0, t: 0, w: 50, h: 100 },
      { zone: 'right', l: 50, t: 0, w: 50, h: 100 },
    ],
  },
  {
    id: '2h',
    title: "2'li Yatay (Üst / Alt)",
    tiles: [
      { zone: 'top', l: 0, t: 0, w: 100, h: 50 },
      { zone: 'bottom', l: 0, t: 50, w: 100, h: 50 },
    ],
  },
  {
    id: '3t',
    title: "3'lü (Üst Sol-Sağ + Alt Tam)",
    tiles: [
      { zone: 'tl', l: 0, t: 0, w: 50, h: 50 },
      { zone: 'tr', l: 50, t: 0, w: 50, h: 50 },
      { zone: 'bottom', l: 0, t: 50, w: 100, h: 50 },
    ],
  },
  {
    id: '3b',
    title: "3'lü (Üst Tam + Alt Sol-Sağ)",
    tiles: [
      { zone: 'top', l: 0, t: 0, w: 100, h: 50 },
      { zone: 'bl', l: 0, t: 50, w: 50, h: 50 },
      { zone: 'br', l: 50, t: 50, w: 50, h: 50 },
    ],
  },
  {
    id: '3r',
    title: "3'lü (Sol Tam + Sağ Üst-Alt)",
    tiles: [
      { zone: 'left', l: 0, t: 0, w: 50, h: 100 },
      { zone: 'tr', l: 50, t: 0, w: 50, h: 50 },
      { zone: 'br', l: 50, t: 50, w: 50, h: 50 },
    ],
  },
  {
    id: '4q',
    title: "4'lü Izgara (2×2)",
    tiles: [
      { zone: 'tl', l: 0, t: 0, w: 50, h: 50 },
      { zone: 'tr', l: 50, t: 0, w: 50, h: 50 },
      { zone: 'bl', l: 0, t: 50, w: 50, h: 50 },
      { zone: 'br', l: 50, t: 50, w: 50, h: 50 },
    ],
  },
];

const SNAP_LABELS = {
  max: 'Tam Ekran',
  left: 'Sol Yarı',
  right: 'Sağ Yarı',
  top: 'Üst Yarı',
  bottom: 'Alt Yarı',
  tl: 'Üst Sol',
  tr: 'Üst Sağ',
  bl: 'Alt Sol',
  br: 'Alt Sağ',
};

function snapZoneRect(ds, zone) {
  const w = Math.max(240, Math.round(ds.w || screenW()));
  const h = Math.max(160, Math.round(ds.h || (screenH() - TASKBAR_H)));
  const halfW = Math.round(w / 2);
  const halfH = Math.round(h / 2);
  if (zone === 'max') return { left: 0, top: 0, width: w, height: h };
  if (zone === 'left') return { left: 0, top: 0, width: halfW, height: h };
  if (zone === 'right') return { left: halfW, top: 0, width: w - halfW, height: h };
  if (zone === 'top') return { left: 0, top: 0, width: w, height: halfH };
  if (zone === 'bottom') return { left: 0, top: halfH, width: w, height: h - halfH };
  if (zone === 'tl') return { left: 0, top: 0, width: halfW, height: halfH };
  if (zone === 'tr') return { left: halfW, top: 0, width: w - halfW, height: halfH };
  if (zone === 'bl') return { left: 0, top: halfH, width: halfW, height: h - halfH };
  if (zone === 'br') return { left: halfW, top: halfH, width: w - halfW, height: h - halfH };
  return null;
}

const SNAP_UI = { preview: null, bar: null, barTiles: [], flyout: null, flyWin: null, showTimer: null, hideTimer: null };

function showSnapPreview(zone) {
  if (!zone) { hideSnapPreview(); return; }
  const rect = snapZoneRect(deskSize(), zone);
  if (!rect) { hideSnapPreview(); return; }
  if (!SNAP_UI.preview) {
    SNAP_UI.preview = h('div', { class: 'snap-preview' });
    $('#screen').appendChild(SNAP_UI.preview);
  }
  const pad = 6;
  Object.assign(SNAP_UI.preview.style, {
    left: (rect.left + pad) + 'px',
    top: (rect.top + pad) + 'px',
    width: Math.max(40, rect.width - pad * 2) + 'px',
    height: Math.max(40, rect.height - pad * 2) + 'px',
  });
}

function hideSnapPreview() {
  if (SNAP_UI.preview) { SNAP_UI.preview.remove(); SNAP_UI.preview = null; }
}

function buildSnapGrid(opts = {}) {
  const tiles = [];
  const cards = SNAP_LAYOUTS.map(lay => {
    const card = h('div', { class: 'snap-card', title: lay.title, 'data-layout': lay.id });
    for (const t of lay.tiles) {
      const tile = h('div', {
        class: 'snap-tile',
        'data-zone': t.zone,
        title: `${lay.title} — ${SNAP_LABELS[t.zone] || t.zone}`,
        style: {
          left: `calc(${t.l}% + 2px)`,
          top: `calc(${t.t}% + 2px)`,
          width: `calc(${t.w}% - 4px)`,
          height: `calc(${t.h}% - 4px)`,
        },
      });
      if (opts.onTileHover) tile.addEventListener('mouseenter', () => opts.onTileHover(t.zone, tile));
      if (opts.onTileLeave) tile.addEventListener('mouseleave', () => opts.onTileLeave(t.zone, tile));
      if (opts.onTileClick) tile.addEventListener('click', e => { e.stopPropagation(); opts.onTileClick(t.zone); });
      card.appendChild(tile);
      tiles.push(tile);
    }
    return card;
  });
  return { cards, tiles };
}

function openSnapBar() {
  if (SNAP_UI.bar) return SNAP_UI;
  closeSnapFlyout();
  const grid = buildSnapGrid();
  const bar = h('div', { class: 'snap-bar' },
    h('div', { class: 'snap-bar-cards' }, grid.cards),
    h('div', { class: 'snap-bar-hint' }, 'Bölüm seçmek için pencereyi bir alana bırakın'));
  $('#screen').appendChild(bar);
  SNAP_UI.bar = bar;
  SNAP_UI.barTiles = grid.tiles;
  return SNAP_UI;
}

function closeSnapBar() {
  if (SNAP_UI.bar) { SNAP_UI.bar.remove(); SNAP_UI.bar = null; }
  SNAP_UI.barTiles = [];
}

function closeSnapFlyout() {
  clearTimeout(SNAP_UI.showTimer); SNAP_UI.showTimer = null;
  clearTimeout(SNAP_UI.hideTimer); SNAP_UI.hideTimer = null;
  if (SNAP_UI.flyout) { SNAP_UI.flyout.remove(); SNAP_UI.flyout = null; }
  SNAP_UI.flyWin = null;
  if (!SNAP_UI.bar) hideSnapPreview();
}

function openSnapFlyout(win, anchorBtn) {
  if (!win || win.closed || win.dialog) return;
  closeSnapFlyout();
  const grid = buildSnapGrid({
    onTileHover: zone => showSnapPreview(zone),
    onTileLeave: () => hideSnapPreview(),
    onTileClick: zone => { closeSnapFlyout(); snapWin(win, zone); },
  });
  const fly = h('div', { class: 'snap-flyout' },
    h('div', { class: 'snap-fly-hdr' }, 'Ekran Düzeni Seç'),
    h('div', { class: 'snap-fly-grid' }, grid.cards));
  fly.addEventListener('mouseenter', () => { clearTimeout(SNAP_UI.hideTimer); });
  fly.addEventListener('mouseleave', () => {
    clearTimeout(SNAP_UI.hideTimer);
    SNAP_UI.hideTimer = setTimeout(closeSnapFlyout, 160);
  });
  $('#screen').appendChild(fly);
  const br = localRect(anchorBtn);
  const fr = localRect(fly);
  const fw = fr.width || 256, fh = fr.height || 136;
  const ds = deskSize();
  fly.style.left = clamp(br.right - fw, 6, Math.max(6, ds.w - fw - 6)) + 'px';
  fly.style.top = clamp(br.bottom + 4, 6, Math.max(6, ds.h - fh - 6)) + 'px';
  SNAP_UI.flyout = fly;
  SNAP_UI.flyWin = win;
}

function bindSnapFlyout(win, mxBtn) {
  mxBtn.addEventListener('mouseenter', () => {
    if (win.closed || win.dialog) return;
    clearTimeout(SNAP_UI.hideTimer);
    clearTimeout(SNAP_UI.showTimer);
    SNAP_UI.showTimer = setTimeout(() => { if (!win.closed) openSnapFlyout(win, mxBtn); }, 260);
  });
  mxBtn.addEventListener('mouseleave', () => {
    clearTimeout(SNAP_UI.showTimer);
    if (SNAP_UI.flyout && SNAP_UI.flyWin === win) {
      clearTimeout(SNAP_UI.hideTimer);
      SNAP_UI.hideTimer = setTimeout(closeSnapFlyout, 180);
    }
  });
}

function snapWin(win, mode) {
  if (!win || win.closed || win.dialog) return;
  const ds = deskSize();
  if (mode === 'max') { if (!win.max) toggleMax(win); return; }
  if (mode === 'restore') {
    if (win.max) toggleMax(win);
    if (win.prev) Object.assign(win.el.style, win.prev);
    win.snapped = null;
    win.el.classList.remove('snapped');
    if (win.onResize) win.onResize();
    return;
  }
  const rect = snapZoneRect(ds, mode);
  if (!rect) return;
  if (win.max) toggleMax(win);
  if (!win.snapped && !win.max) win.prev = { left: win.el.style.left, top: win.el.style.top, width: win.el.style.width, height: win.el.style.height };
  win.snapped = mode;
  win.el.classList.add('snapped');
  Object.assign(win.el.style, {
    left: rect.left + 'px',
    top: rect.top + 'px',
    width: rect.width + 'px',
    height: rect.height + 'px',
  });
  focusWin(win);
  if (win.onResize) win.onResize();
}

function startDrag(e, win) {
  if (e.button !== 0 || e.target.closest('.wb, .term-fz')) return;
  closeSnapFlyout();
  const s = uiScale();
  const sx = e.clientX, sy = e.clientY;
  let r = localRect(win.el);
  const ds = deskSize();
  const canSnap = !win.dialog && win.el.querySelector('.rs');
  let moved = false, snapZone = null;
  const setSnap = z => {
    if (snapZone === z) return;
    snapZone = z;
    if (!z) hideSnapPreview();
    else showSnapPreview(z);
  };
  const mv = ev => {
    const dx = (ev.clientX - sx) / s, dy = (ev.clientY - sy) / s;
    if (!moved && Math.abs(dx) + Math.abs(dy) < 3) return;
    if (!moved && (win.max || win.snapped)) {
      if (win.max) toggleMax(win);
      else if (win.prev) { Object.assign(win.el.style, win.prev); win.snapped = null; win.el.classList.remove('snapped'); }
      const nr = localRect(win.el);
      r = { left: ev.clientX / s - nr.width / 2, top: Math.max(0, ev.clientY / s - 16), width: nr.width };
    }
    moved = true;
    win.el.style.left = clamp(r.left + dx, -r.width + 80, ds.w - 80) + 'px';
    win.el.style.top = clamp(r.top + dy, 0, ds.h - 32) + 'px';
    if (canSnap) {
      const cx = ev.clientX / s, cy = ev.clientY / s;
      if (cy <= 26) openSnapBar();
      else if (SNAP_UI.bar) {
        const br = localRect(SNAP_UI.bar);
        if (cy > (br.bottom || 92) + 28) closeSnapBar();
      }
      let hitZone = null;
      for (const tile of SNAP_UI.barTiles) {
        const tr = localRect(tile);
        const inside = cx >= tr.left && cx <= tr.right && cy >= tr.top && cy <= tr.bottom;
        tile.classList.toggle('on', inside);
        if (inside) hitZone = tile.getAttribute('data-zone');
      }
      if (hitZone) setSnap(hitZone);
      else if (cx <= 28 && cy <= 28) setSnap('tl');
      else if (cx >= ds.w - 28 && cy <= 28) setSnap('tr');
      else if (cx <= 28 && cy >= ds.h - 28) setSnap('bl');
      else if (cx >= ds.w - 28 && cy >= ds.h - 28) setSnap('br');
      else if (cy <= 8 && !SNAP_UI.bar) setSnap('max');
      else if (cy <= 8 && SNAP_UI.bar && (cx < localRect(SNAP_UI.bar).left - 12 || cx > localRect(SNAP_UI.bar).right + 12)) setSnap('max');
      else if (cx <= 12) setSnap('left');
      else if (cx >= ds.w - 12) setSnap('right');
      else setSnap(null);
    }
  };
  const up = () => {
    window.removeEventListener('pointermove', mv);
    window.removeEventListener('pointerup', up);
    const z = snapZone;
    setSnap(null);
    closeSnapBar();
    if (z && canSnap) snapWin(win, z);
  };
  window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
}
function startResize(e, win, d) {
  e.preventDefault(); e.stopPropagation();
  if (win.snapped) { win.snapped = null; win.el.classList.remove('snapped'); }
  const s = uiScale();
  const sx = e.clientX, sy = e.clientY, r = localRect(win.el);
  const mv = ev => {
    const dx = (ev.clientX - sx) / s, dy = (ev.clientY - sy) / s;
    let { left, top, width, height } = r;
    if (d.includes('e')) width = Math.max(win.minW, r.width + dx);
    if (d.includes('s')) height = Math.max(win.minH, r.height + dy);
    if (d.includes('w')) { width = Math.max(win.minW, r.width - dx); left = r.left + r.width - width; }
    if (d.includes('n')) { height = Math.max(win.minH, r.height - dy); top = Math.max(0, r.top + r.height - height); }
    Object.assign(win.el.style, { left: left + 'px', top: top + 'px', width: width + 'px', height: height + 'px' });
    if (win.onResize) win.onResize();
  };
  const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); };
  window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
}

let snapResizeT = null;
window.addEventListener('resize', () => {
  clearTimeout(snapResizeT);
  snapResizeT = setTimeout(() => applyDisplayScale(), 60);
});

// ---------- menus ----------
let MENU = null;
function closeMenu() { if (MENU) { MENU.el.remove(); if (MENU.sub) MENU.sub.remove(); if (MENU.onclose) MENU.onclose(); MENU = null; } }
function menuEl(items, close) {
  const m = h('div', { class: 'menu' });
  for (const it of items) {
    if (!it) continue;
    if (it.sep) { m.appendChild(h('div', { class: 'sepr' })); continue; }
    const row = h('div', { class: 'mi' + (it.disabled ? ' dis' : '') + (it.bold ? ' bold' : '') },
      it.check !== undefined ? h('span', { class: 'chk' }, it.check ? '✓' : '') : (it.icon ? icon(it.icon) : h('span', { class: 'sp' })),
      h('span', null, it.label), it.sub ? h('span', { class: 'arr' }, '›') : (it.kb ? h('span', { class: 'kb' }, it.kb) : null));
    if (it.sub && !it.disabled) {
      row.addEventListener('mouseenter', () => {
        if (MENU.sub) MENU.sub.remove();
        const s = menuEl(typeof it.sub === 'function' ? it.sub() : it.sub, close);
        const r = localRect(row);
        $('#screen').appendChild(s);
        const sr = localRect(s), W = screenW(), H = screenH();
        s.style.left = Math.max(4, (r.right + sr.width > W - 4 ? r.left - sr.width : r.right - 2)) + 'px';
        s.style.top = Math.max(4, Math.min(r.top - 4, H - sr.height - 4)) + 'px';
        MENU.sub = s;
      });
    } else row.addEventListener('mouseenter', () => { if (MENU && MENU.sub && m === MENU.el) { MENU.sub.remove(); MENU.sub = null; } });
    row.addEventListener('click', e => { e.stopPropagation(); if (it.disabled || it.sub) return; close(); if (it.action) it.action(); });
    m.appendChild(row);
  }
  return m;
}
function contextMenu(x, y, items, onclose, opts) {
  if (onclose && typeof onclose === 'object') { opts = onclose; onclose = opts.onclose; }
  closeMenu();
  const s = uiScale(), lx = x / s, ly = y / s;
  const m = menuEl(items, closeMenu);
  $('#screen').appendChild(m);
  const r = localRect(m), W = screenW(), H = screenH();
  m.style.left = Math.max(4, Math.min(lx, W - r.width - 4)) + 'px';
  let top;
  if (opts && opts.upFrom != null) {
    top = opts.upFrom / s - r.height;
  } else if (ly + r.height > H - 4) {
    top = ly - r.height >= 4 ? ly - r.height : H - r.height - 4;
  } else {
    top = ly;
  }
  m.style.top = Math.max(4, Math.min(top, H - r.height - 4)) + 'px';
  MENU = { el: m, onclose };
  return m;
}
document.addEventListener('pointerdown', e => {
  if (MENU && !MENU.el.contains(e.target) && !(MENU.sub && MENU.sub.contains(e.target))) closeMenu();
  if (SNAP_UI.flyout && !SNAP_UI.flyout.contains(e.target) && !e.target.closest('.wb.mx')) closeSnapFlyout();
}, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeMenu(); closeSnapFlyout(); } });
function menuBar(menus) {
  const bar = h('div', { class: 'menubar' });
  for (const mn of menus) {
    const b = h('div', { class: 'mb' }, mn.label);
    b.addEventListener('click', e => {
      const r = b.getBoundingClientRect();
      b.classList.add('on');
      contextMenu(r.left, r.bottom, typeof mn.items === 'function' ? mn.items() : mn.items, () => b.classList.remove('on'));
    });
    bar.appendChild(b);
  }
  return bar;
}

// ---------- tree view ----------
// nodes: { key, label, icon, iconOpen, kids: array | () => array, leaf, data }
function treeView(o) {
  const st = { open: new Set(o.open || []), sel: o.sel || null };
  const el = h('div', { class: 'tree' + (o.cls ? ' ' + o.cls : ''), tabindex: 0 });
  const kidsOf = n => (typeof n.kids === 'function' ? n.kids() : n.kids) || [];
  const visible = [];
  function draw() {
    clear(el); visible.length = 0;
    const walkN = (n, depth) => {
      const open = st.open.has(n.key);
      const kids = open ? kidsOf(n) : null;
      const hasKids = n.leaf ? false : (n.hasKids !== undefined ? n.hasKids : kidsOf(n).length > 0);
      const row = h('div', { class: 'tn' + (open ? ' open' : '') + (st.sel === n.key ? ' sel' : ''), style: { paddingLeft: (4 + depth * 16) + 'px' } },
        h('span', { class: 'tw', onclick: e => { e.stopPropagation(); toggle(n); } }, hasKids ? icon('chev') : null),
        icon(open && n.iconOpen ? n.iconOpen : (n.icon || 'folder')), h('span', null, n.label));
      row.addEventListener('click', () => select(n.key, true));
      row.addEventListener('dblclick', () => { if (hasKids) toggle(n); });
      row.addEventListener('contextmenu', e => { e.preventDefault(); select(n.key, true); if (o.onContext) o.onContext(n, e); });
      el.appendChild(row); visible.push(n);
      if (kids) for (const k of kids) walkN(k, depth + 1);
    };
    for (const r of (typeof o.roots === 'function' ? o.roots() : o.roots)) walkN(r, 0);
  }
  function toggle(n) { if (st.open.has(n.key)) st.open.delete(n.key); else st.open.add(n.key); draw(); }
  function find(key) { let f = null; const w = (arr) => { for (const n of arr) { if (n.key === key) { f = n; return; } if (st.open.has(n.key)) w(kidsOf(n)); if (f) return; } }; w(typeof o.roots === 'function' ? o.roots() : o.roots); return f; }
  function select(key, user) {
    st.sel = key; draw();
    const n = find(key);
    if (n && o.onSelect) o.onSelect(n, user);
    const r = el.querySelector('.tn.sel'); if (r && r.scrollIntoView) r.scrollIntoView({ block: 'nearest' });
  }
  el.addEventListener('keydown', e => {
    const i = visible.findIndex(n => n.key === st.sel);
    if (e.key === 'ArrowDown' && i < visible.length - 1) { select(visible[i + 1].key, true); e.preventDefault(); }
    if (e.key === 'ArrowUp' && i > 0) { select(visible[i - 1].key, true); e.preventDefault(); }
    if (e.key === 'ArrowRight' && i >= 0 && !st.open.has(st.sel)) { st.open.add(st.sel); draw(); }
    if (e.key === 'ArrowLeft' && i >= 0 && st.open.has(st.sel)) { st.open.delete(st.sel); draw(); }
  });
  draw();
  return { el, draw, select, open: k => { st.open.add(k); }, isOpen: k => st.open.has(k), get sel() { return st.sel; }, find, expandPath(keys) { for (const k of keys) st.open.add(k); draw(); } };
}

// ---------- list view ----------
function listView(o) {
  const st = { rows: [], sel: new Set(), sortKey: o.sortKey || null, sortDir: o.sortDir || 1, anchor: null };
  const el = h('div', { class: 'lv' + (o.cls ? ' ' + o.cls : ''), tabindex: 0 });
  const keyOf = o.keyOf || (r => r.key || r.id || JSON.stringify(r));
  function sorted() {
    if (!st.sortKey) return st.rows;
    const col = o.columns.find(c => c.key === st.sortKey);
    const val = col && col.sort ? col.sort : (r => r[st.sortKey]);
    return st.rows.slice().sort((a, b) => {
      if (o.groupOf) { const ga = o.groupOf(a), gb = o.groupOf(b); if (ga !== gb) return ga - gb; }
      const x = val(a), y = val(b);
      return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'en', { numeric: true, sensitivity: 'base' })) * st.sortDir;
    });
  }
  function draw() {
    const scroll = el.scrollTop;
    clear(el);
    const t = h('table');
    const cg = h('colgroup', null, o.columns.map(c => h('col', { style: { width: (c.w || 120) + 'px' } })));
    t.appendChild(cg);
    if (!o.noHeader) t.appendChild(h('thead', null, h('tr', null, o.columns.map(c => h('th', { class: c.align === 'r' ? 'r' : '', onclick: () => { if (o.sortable === false) return; st.sortDir = st.sortKey === c.key ? -st.sortDir : 1; st.sortKey = c.key; draw(); } }, c.label, st.sortKey === c.key ? h('span', { class: 'sa' }, st.sortDir > 0 ? '▲' : '▼') : null)))));
    const tb = h('tbody');
    st.trs = new Map();
    let lastGroup = null;
    const rows = sorted();
    for (const r of rows) {
      if (o.groupOf && o.groupLabel) { const g = o.groupOf(r); if (g !== lastGroup) { lastGroup = g; tb.appendChild(h('tr', { class: 'grouprow' }, h('td', { colspan: o.columns.length }, o.groupLabel(g, rows.filter(x => o.groupOf(x) === g).length)))); } }
      const k = keyOf(r);
      const tr = h('tr', { class: (st.sel.has(k) ? 'sel' : '') + (o.rowClass ? ' ' + (o.rowClass(r) || '') : '') });
      st.trs.set(k, tr);
      o.columns.forEach((c, ci) => {
        const v = c.fmt ? c.fmt(r) : r[c.key];
        const cell = v instanceof Node ? v : document.createTextNode(v == null ? '' : String(v));
        const td = h('td', { class: (c.align === 'r' ? 'r ' : '') + (c.cls ? c.cls(r) || '' : '') });
        if (ci === 0 && o.iconOf) td.appendChild(h('div', { class: 'cell' }, icon(o.iconOf(r)), h('span', { class: o.nameClass ? o.nameClass(r) : '' }, cell)));
        else td.appendChild(cell);
        if (c.title) td.title = typeof c.title === 'function' ? c.title(r) : String(v);
        tr.appendChild(td);
      });
      if (o.onRowEl) o.onRowEl(tr, r);
      tr.addEventListener('mousedown', e => {
        if (e.button === 2 && st.sel.has(k)) return;
        let collapseSingle = false;
        if (o.multi && (e.ctrlKey || e.metaKey)) { if (st.sel.has(k)) st.sel.delete(k); else st.sel.add(k); }
        else if (o.multi && e.shiftKey && st.anchor) { const ks = rows.map(keyOf); const a = ks.indexOf(st.anchor), b = ks.indexOf(k); st.sel = new Set(ks.slice(Math.min(a, b), Math.max(a, b) + 1)); }
        else if (e.button === 0 && o.onDragStart && st.sel.has(k) && st.sel.size > 1) { collapseSingle = true; }
        else { st.sel = new Set([k]); st.anchor = k; }
        paint(); if (o.onSelect) o.onSelect(selected());
        if (collapseSingle) {
          const upCollapse = () => { window.removeEventListener('pointerup', upCollapse); if (!document.body.dataset.fileDragging) { st.sel = new Set([k]); st.anchor = k; paint(); if (o.onSelect) o.onSelect(selected()); } };
          window.addEventListener('pointerup', upCollapse);
        }
      });
      if (o.onDragStart) {
        tr.addEventListener('pointerdown', e => {
          if (e.button !== 0 || e.target.closest('input')) return;
          const curSel = st.sel.has(k) ? selected() : [r];
          if (curSel.length) o.onDragStart(e, curSel);
        });
      }
      tr.addEventListener('dblclick', () => { if (o.onOpen) o.onOpen(r); });
      tr.addEventListener('contextmenu', e => { e.preventDefault(); e.stopPropagation(); if (o.onContext) o.onContext(r, e, selected()); });
      tb.appendChild(tr);
    }
    t.appendChild(tb);
    el.appendChild(t);
    if (!rows.length && o.empty) el.appendChild(h('div', { class: 'empty' }, o.empty));
    el.scrollTop = scroll;
  }
  el.addEventListener('contextmenu', e => { if (e.target.closest('tr') && e.target.closest('tbody')) return; e.preventDefault(); st.sel.clear(); draw(); if (o.onSelect) o.onSelect([]); if (o.onBgContext) o.onBgContext(e); });
  el.addEventListener('mousedown', e => { if (!e.target.closest('tr') && e.button === 0 && e.target === el) { st.sel.clear(); paint(); if (o.onSelect) o.onSelect([]); } });
  el.addEventListener('keydown', e => {
    const rows = sorted(), ks = rows.map(keyOf);
    const i = ks.findIndex(k => st.sel.has(k));
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const j = clamp(i + (e.key === 'ArrowDown' ? 1 : -1), 0, ks.length - 1);
      if (ks[j]) { st.sel = new Set([ks[j]]); st.anchor = ks[j]; paint(); if (o.onSelect) o.onSelect(selected()); const tr = el.querySelectorAll('tbody tr:not(.grouprow)')[j]; if (tr) tr.scrollIntoView({ block: 'nearest' }); }
    }
    if (e.key === 'Enter' && i >= 0 && o.onOpen) o.onOpen(rows[i]);
    if (e.key === 'Delete' && o.onDelete && i >= 0) o.onDelete(selected());
    if (e.key === 'F2' && o.onRename && i >= 0) o.onRename(rows[i]);
    if ((e.key === 'a' || e.key === 'A') && (e.ctrlKey || e.metaKey) && o.multi) { e.preventDefault(); st.sel = new Set(ks); draw(); if (o.onSelect) o.onSelect(selected()); }
  });
  function paint() { if (!st.trs) return draw(); for (const [k, tr] of st.trs) tr.classList.toggle('sel', st.sel.has(k)); }
  function selected() { return st.rows.filter(r => st.sel.has(keyOf(r))); }
  return {
    el, draw,
    setRows(rows) { st.rows = rows; const ks = new Set(rows.map(keyOf)); st.sel = new Set([...st.sel].filter(k => ks.has(k))); draw(); },
    selected, select(key) { st.sel = new Set(key == null ? [] : [key]); paint(); const tr = st.trs && st.trs.get(key); if (tr) tr.scrollIntoView({ block: 'nearest' }); if (o.onSelect) o.onSelect(selected()); },
    get rows() { return st.rows; }, sortBy(k, d) { st.sortKey = k; st.sortDir = d || 1; draw(); },
    rowEl(key) { const rows = sorted(); const i = rows.findIndex(r => keyOf(r) === key); return i >= 0 ? el.querySelectorAll('tbody tr:not(.grouprow)')[i] : null; },
  };
}

// ---------- tabs ----------
function tabs(pages, o = {}) {
  const head = h('div', { class: 'tabs' });
  const body = h('div', { class: 'tabpage' + (o.pageCls ? ' ' + o.pageCls : '') });
  const wrap = h('div', { style: { display: 'flex', flexDirection: 'column', flex: '1', minHeight: '0' } }, head, body);
  let cur = 0;
  function show(i) {
    cur = i;
    $$('.tab', head).forEach((t, k) => t.classList.toggle('on', k === i));
    clear(body); pages[i].render(body);
    if (o.onChange) o.onChange(i);
  }
  pages.forEach((p, i) => head.appendChild(h('div', { class: 'tab', onclick: () => show(i) }, p.label)));
  show(o.start || 0);
  return { el: wrap, show, get cur() { return cur; }, body };
}

// ---------- dialogs ----------
function dialogWin(o) {
  return new Promise(res => {
    const win = openWin(Object.assign({ dialog: true, modal: !!o.parent, w: o.w || 420, h: o.h || 200, center: true, taskbar: false, resizable: false }, o));
    win.resolve = res; win.result = o.cancelValue !== undefined ? o.cancelValue : null;
    o.build(win, v => { win.result = v; closeWin(win, true); });
    fitDialog(win);
  });
}
// a dialog grows to fit its content, so buttons at the bottom are never cut off
function fitDialog(win) {
  if (win.closed || !win.el.isConnected) return;
  // where the content really ends (last element's bottom edge + its container's bottom padding)
  const top = win.body.getBoundingClientRect().top;
  let need = 0;
  for (const c of win.body.children) {
    let bottom = c.getBoundingClientRect().bottom;
    for (const k of c.children) bottom = Math.max(bottom, k.getBoundingClientRect().bottom + parseFloat(getComputedStyle(c).paddingBottom || 0));
    need = Math.max(need, bottom - top);
  }
  const extra = Math.ceil(need - win.body.clientHeight);
  if (extra <= 0) return;
  const max = WM.layer.clientHeight - 8;
  const hNew = Math.min(max, win.el.offsetHeight + extra + 2);
  win.el.style.height = hNew + 'px';
  const y = parseFloat(win.el.style.top) || 0;
  if (y + hNew > max) win.el.style.top = Math.max(4, max - hNew) + 'px';
}
function msgBox(o) {
  const buttons = o.buttons || ['OK'];
  const lines = String(o.text || '').split('\n').length;
  return dialogWin({ title: o.title || 'Windows Lab', parent: o.parent, w: o.w || 440, h: o.h || Math.min(420, 150 + lines * 19 + (o.check ? 30 : 0)), icon: o.wicon, cancelValue: o.cancel || buttons[buttons.length - 1],
    build(win, done) {
      const ck = o.check ? h('input', { type: 'checkbox' }) : null;
      const btns = buttons.map((b, i) => h('button', { class: 'btn' + (i === (o.def || 0) ? ' primary' : ''), onclick: () => done(o.check ? { btn: b, checked: ck.checked } : b) }, b));
      win.body.appendChild(h('div', { class: 'dlg' },
        h('div', { class: 'msg' }, o.icon ? icon(o.icon) : null, h('div', { class: 'tx' }, o.text)),
        o.check ? h('label', { class: 'ck' }, ck, o.check) : null,
        h('div', { style: { flex: 1 } }),
        h('div', { class: 'btns' }, btns)));
      setTimeout(() => btns[o.def || 0].focus(), 30);
    } });
}
const errBox = (text, parent, title) => msgBox({ title: title || 'Error', text, icon: 'error', parent });
const infoBox = (text, parent, title) => msgBox({ title: title || 'Information', text, icon: 'info', parent });
async function confirmBox(text, parent, title, yes = 'Yes', no = 'No', ic = 'warn') { return (await msgBox({ title: title || 'Confirm', text, icon: ic, parent, buttons: [yes, no] })) === yes; }
function promptBox(o) {
  return dialogWin({ title: o.title, parent: o.parent, w: o.w || 400, h: o.h || 180,
    build(win, done) {
      const inp = h('input', { type: o.password ? 'password' : 'text', value: o.value || '', style: { width: '100%' } });
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') done(inp.value); });
      win.body.appendChild(h('div', { class: 'dlg' }, h('div', null, o.label), inp, h('div', { style: { flex: 1 } }),
        h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: () => done(inp.value) }, 'OK'), h('button', { class: 'btn', onclick: () => done(null) }, 'Cancel'))));
      setTimeout(() => { inp.focus(); inp.select(); }, 30);
    } });
}
function field(label, input) { return [h('label', null, label), input]; }
function toggleBtn(on, onchange, disabled) {
  const b = h('button', { class: 'toggle' + (on ? ' on' : ''), disabled, type: 'button' });
  b.addEventListener('click', () => { const v = !b.classList.contains('on'); b.classList.toggle('on', v); onchange(v); });
  return b;
}
function selectEl(options, value, onchange) {
  const s = h('select', null, options.map(o => Array.isArray(o) ? h('option', { value: o[0], selected: o[0] === value }, o[1]) : h('option', { value: o, selected: o === value }, o)));
  if (onchange) s.addEventListener('change', () => onchange(s.value));
  return s;
}

function makeSplitter(sideEl, opts = {}) {
  const min = opts.min || 120, max = opts.max || 480;
  const isRight = opts.edge === 'left';
  const sp = h('div', { class: 'splitter', title: 'Drag to resize panel (double-click to reset)' });
  let defW = opts.def || null;
  sp.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    e.preventDefault();
    const s = uiScale();
    const startX = e.clientX;
    const startW = localRect(sideEl).width || defW || 200;
    if (!defW) defW = startW;
    sp.classList.add('dragging');
    document.body.classList.add('col-resize');
    const mv = ev => {
      const pw = sideEl.parentElement && sideEl.parentElement.clientWidth;
      const lim = pw ? Math.min(max, Math.max(min, pw - (opts.reserve || 180))) : max;
      const delta = (isRight ? (startX - ev.clientX) : (ev.clientX - startX)) / s;
      sideEl.style.width = clamp(Math.round(startW + delta), min, lim) + 'px';
    };
    const up = () => {
      sp.classList.remove('dragging');
      document.body.classList.remove('col-resize');
      window.removeEventListener('pointermove', mv);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    window.addEventListener('pointermove', mv);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  });
  sp.addEventListener('dblclick', () => { sideEl.style.width = (defW || 200) + 'px'; });
  return sp;
}

// ---------- terminal titlebar font-size controls ----------
const TERM_FONT_MIN = 10, TERM_FONT_MAX = 28, TERM_FONT_DEF = 14, TERM_FONT_STEP = 2;
function attachTermFontBar(win, termEl, opts = {}) {
  if (!win || !win.tbar || !termEl) return null;
  let sz = clamp(Number(opts.initial != null ? opts.initial : (ST && ST.cfg && ST.cfg.termFont)) || TERM_FONT_DEF, TERM_FONT_MIN, TERM_FONT_MAX);
  const minus = h('button', { type: 'button', class: 'tfz-btn', title: 'Decrease font size (Ctrl + -)' }, '−');
  const valBtn = h('button', { type: 'button', class: 'tfz-val', title: 'Reset font size (14px / Ctrl + 0)' }, sz + 'px');
  const plus = h('button', { type: 'button', class: 'tfz-btn', title: 'Increase font size (Ctrl + +)' }, '+');
  const fz = h('div', { class: 'term-fz' }, minus, valBtn, plus);
  const sp = h('div', { class: 'tfz-sp' });
  const wbs = $$('.wb', win.tbar);
  win.tbar.append(fz, sp, ...wbs);
  win.el.classList.add('has-tfz');
  win.__termFontEl = termEl;
  const stop = e => e.stopPropagation();
  fz.addEventListener('pointerdown', stop);
  fz.addEventListener('mousedown', stop);
  fz.addEventListener('dblclick', stop);
  function apply(next, persist = true) {
    sz = clamp(Math.round(Number(next) || TERM_FONT_DEF), TERM_FONT_MIN, TERM_FONT_MAX);
    termEl.style.fontSize = sz + 'px';
    valBtn.textContent = sz + 'px';
    minus.disabled = sz <= TERM_FONT_MIN;
    plus.disabled = sz >= TERM_FONT_MAX;
    if (persist && opts.persist !== false && ST && ST.cfg) {
      ST.cfg.termFont = sz;
      saveState();
    }
  }
  minus.addEventListener('click', e => { e.stopPropagation(); apply(sz - TERM_FONT_STEP); });
  plus.addEventListener('click', e => { e.stopPropagation(); apply(sz + TERM_FONT_STEP); });
  valBtn.addEventListener('click', e => { e.stopPropagation(); apply(TERM_FONT_DEF); });
  win.el.addEventListener('keydown', e => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    if (e.key === '+' || e.key === '=') { e.preventDefault(); apply(sz + TERM_FONT_STEP); }
    else if (e.key === '-' || e.key === '_') { e.preventDefault(); apply(sz - TERM_FONT_STEP); }
    else if (e.key === '0') { e.preventDefault(); apply(TERM_FONT_DEF); }
  });
  win.__setTermFont = v => apply(v, false);
  apply(sz, false);
  return { get: () => sz, set: apply };
}
