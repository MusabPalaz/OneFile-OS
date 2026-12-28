// ---------- GNOME CSD window manager, display scale, widgets, dialogs, pkexec ----------
const WM = { wins: [], z: 100, seq: 0, layer: null, active: null };
const TOPBAR_H = 28;
const DOCK_W = 56;
const DISPLAY_SCALES = [
  ['0.75', '75%'], ['0.9', '90%'], ['1', '100% (Default)'],
  ['1.1', '110%'], ['1.25', '125%'], ['1.5', '150%'], ['1.75', '175%'], ['2', '200%'],
];
function uiScale() {
  const v = ST && ST.cfg && Number(ST.cfg.scale);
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
    const cw = parseFloat(w.el.style.width) || 600, ch = parseFloat(w.el.style.height) || 400;
    const cl = parseFloat(w.el.style.left) || 0, ct = parseFloat(w.el.style.top) || 0;
    w.el.style.width = Math.min(cw, Math.max(w.minW || 280, ds.w - 16)) + 'px';
    w.el.style.height = Math.min(ch, Math.max(w.minH || 180, ds.h - 16)) + 'px';
    w.el.style.left = clamp(cl, 0, Math.max(0, ds.w - 80)) + 'px';
    w.el.style.top = clamp(ct, 0, Math.max(0, ds.h - 32)) + 'px';
  }
}
function deskSize() {
  const r = localRect($('#screen'));
  const w = r.width || screenW(), hh = r.height || screenH();
  return { w: Math.max(320, w - DOCK_W), h: Math.max(240, hh - TOPBAR_H) };
}

function openWin(o) {
  const ds = deskSize();
  const w = Math.min(o.w || 780, ds.w - 16), hh = Math.min(o.h || 520, ds.h - 16);
  const n = WM.seq++ % 7;
  let x = o.x != null ? o.x : (o.center || o.parent ? (ds.w - w) / 2 : 48 + n * 28);
  let y = o.y != null ? o.y : (o.center || o.parent ? (ds.h - hh) / 2.4 : 24 + n * 24);
  if (o.parent && !o.parent.closed) {
    const pr = localRect(o.parent.el), lr = localRect(WM.layer);
    x = pr.left - lr.left + (pr.width - w) / 2;
    y = Math.max(8, pr.top - lr.top + (pr.height - hh) / 3);
  }
  x = clamp(x, 0, Math.max(0, ds.w - w));
  y = clamp(y, 0, Math.max(0, ds.h - hh));
  const win = {
    id: 'w' + (++WM.z), title: o.title || '', icon: o.icon || 'terminal', app: o.app || 'app',
    proc: o.proc || null, parent: o.parent || null, modal: !!o.modal, dialog: !!o.dialog,
    taskbar: o.taskbar !== false && !o.dialog, subs: [], children: [], onClose: o.onClose, max: false, min: false,
  };
  const tb = h('div', { class: 'tbar' },
    h('div', { class: 'ti' }, o.dialog && !o.icon ? null : icon(win.icon), h('span', null, win.title)),
    o.minimizable === false || o.dialog ? null : h('button', { class: 'wb', title: 'Minimize', onclick: e => { e.stopPropagation(); minimizeWin(win); } }, icon('wmin')),
    o.resizable === false || o.dialog ? null : h('button', { class: 'wb mx', title: 'Maximize', onclick: e => { e.stopPropagation(); toggleMax(win); } }, icon('wmax')),
    h('button', { class: 'wb close', title: 'Close', onclick: e => { e.stopPropagation(); closeWin(win); } }, icon('wclose')));
  const body = h('div', { class: 'wbody' });
  const el = h('div', { class: 'win' + (o.dark ? ' dark' : '') + (o.dialog ? ' dialog' : '') + (o.cls ? ' ' + o.cls : ''), style: { left: x + 'px', top: y + 'px', width: w + 'px', height: hh + 'px', zIndex: ++WM.z } }, tb, body);
  if ((o.resizable !== false && !o.dialog) || o.sizable) {
    for (const d of ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']) el.appendChild(h('div', { class: 'rs ' + d, onpointerdown: e => startResize(e, win, d) }));
  }
  Object.assign(win, { el, body, tbar: tb, minW: o.minW || 300, minH: o.minH || 170 });
  win.setTitle = t => { win.title = t; tb.querySelector('.ti span').textContent = t; renderDock(); };
  win.close = () => closeWin(win);
  win.focus = () => focusWin(win);
  win.on = (topic, fn) => { win.subs.push(bus.on(topic, fn)); };
  tb.addEventListener('pointerdown', e => startDrag(e, win));
  tb.addEventListener('dblclick', e => { if (o.resizable !== false && !o.dialog && !e.target.closest('.wb, .term-fz')) toggleMax(win); });
  el.addEventListener('pointerdown', () => focusWin(win), true);
  WM.layer.appendChild(el);
  WM.wins.push(win);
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
  if (win.blockedBy && !win.blockedBy.closed) win = win.blockedBy;
  if (win.min) { win.min = false; win.el.classList.remove('min'); }
  win.el.style.zIndex = ++WM.z;
  for (const c of win.children) if (!c.closed) c.el.style.zIndex = ++WM.z;
  for (const w of WM.wins) w.el.classList.toggle('inactive', w !== win && !win.children.includes(w));
  WM.active = win;
  renderDock();
}
function minimizeWin(win) {
  win.min = true; win.el.classList.add('min');
  for (const c of win.children) if (!c.closed) c.el.classList.add('min');
  if (WM.active === win) { WM.active = null; const top = topWin(); if (top) focusWin(top); }
  renderDock();
}
function restoreFromMin(win) {
  win.min = false; win.el.classList.remove('min');
  for (const c of win.children) if (!c.closed) c.el.classList.remove('min');
  focusWin(win);
}
function topWin() { return WM.wins.filter(w => !w.min && !w.closed).sort((a, b) => +b.el.style.zIndex - +a.el.style.zIndex)[0]; }
function toggleMax(win) {
  if (!win.max) {
    win.prev = { left: win.el.style.left, top: win.el.style.top, width: win.el.style.width, height: win.el.style.height };
    Object.assign(win.el.style, { left: '0px', top: '0px', width: '100%', height: '100%' });
    win.max = true; win.el.classList.add('max');
  } else {
    Object.assign(win.el.style, win.prev); win.max = false; win.el.classList.remove('max');
  }
  const b = win.tbar.querySelector('.mx');
  if (b) { clear(b).appendChild(icon(win.max ? 'wrest' : 'wmax')); b.title = win.max ? 'Restore' : 'Maximize'; }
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
    if (p) { p.wins = p.wins.filter(x => x !== win.id); if (!p.wins.length && !p.keep) killProc(p.pid, 15); }
  }
  if (WM.active === win) { WM.active = null; const t = topWin(); if (t) focusWin(t); }
  renderDock();
}
function closeAllWins() { for (const w of WM.wins.slice()) closeWin(w, true); }

function startDrag(e, win) {
  if (e.button !== 0 || e.target.closest('.wb, .term-fz')) return;
  const s = uiScale();
  const sx = e.clientX, sy = e.clientY;
  const lr = localRect(WM.layer);
  let r = localRect(win.el), ox = r.left - lr.left, oy = r.top - lr.top;
  const ds = deskSize();
  let moved = false;
  const mv = ev => {
    const dx = (ev.clientX - sx) / s, dy = (ev.clientY - sy) / s;
    if (!moved && Math.abs(dx) + Math.abs(dy) < 3) return;
    if (!moved && win.max) { toggleMax(win); const nr = localRect(win.el); ox = ev.clientX / s - lr.left - nr.width / 2; oy = 0; r = nr; }
    moved = true;
    win.el.style.left = clamp(ox + dx, -r.width + 80, ds.w - 80) + 'px';
    win.el.style.top = clamp(oy + dy, 0, ds.h - 32) + 'px';
  };
  const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); };
  window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
}
function startResize(e, win, d) {
  e.preventDefault(); e.stopPropagation();
  const s = uiScale();
  const sx = e.clientX, sy = e.clientY, r = localRect(win.el), lr = localRect(WM.layer);
  const ox = r.left - lr.left, oy = r.top - lr.top;
  const mv = ev => {
    const dx = (ev.clientX - sx) / s, dy = (ev.clientY - sy) / s;
    let left = ox, top = oy, width = r.width, height = r.height;
    if (d.includes('e')) width = Math.max(win.minW, r.width + dx);
    if (d.includes('s')) height = Math.max(win.minH, r.height + dy);
    if (d.includes('w')) { width = Math.max(win.minW, r.width - dx); left = ox + r.width - width; }
    if (d.includes('n')) { height = Math.max(win.minH, r.height - dy); top = Math.max(0, oy + r.height - height); }
    Object.assign(win.el.style, { left: left + 'px', top: top + 'px', width: width + 'px', height: height + 'px' });
    if (win.onResize) win.onResize();
  };
  const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); };
  window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
}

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
    }
    row.addEventListener('click', e => { e.stopPropagation(); if (it.disabled || it.sub) return; close(); if (it.action) it.action(); });
    m.appendChild(row);
  }
  return m;
}
function contextMenu(x, y, items, onclose) {
  closeMenu();
  const s = uiScale(), lx = x / s, ly = y / s;
  const m = menuEl(items, closeMenu);
  $('#screen').appendChild(m);
  const r = localRect(m), W = screenW(), H = screenH();
  m.style.left = Math.max(4, Math.min(lx, W - r.width - 6)) + 'px';
  m.style.top = Math.max(4, (ly + r.height > H - 6 ? Math.max(4, ly - r.height) : ly)) + 'px';
  MENU = { el: m, onclose };
  return m;
}
document.addEventListener('pointerdown', e => { if (MENU && !MENU.el.contains(e.target) && !(MENU.sub && MENU.sub.contains(e.target))) closeMenu(); }, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeMenu(); });

// ---------- list view ----------
function listView(o) {
  const st = { rows: [], sel: new Set(), sortKey: o.sortKey || null, sortDir: o.sortDir || 1, anchor: null };
  const el = h('div', { class: 'lv' + (o.cls ? ' ' + o.cls : ''), tabindex: 0 });
  const keyOf = o.keyOf || (r => r.key || r.id || r.name || JSON.stringify(r));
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
    t.appendChild(h('colgroup', null, o.columns.map(c => h('col', { style: { width: (c.w || 120) + 'px' } }))));
    if (!o.noHeader) t.appendChild(h('thead', null, h('tr', null, o.columns.map(c => h('th', { class: c.align === 'r' ? 'r' : '', onclick: () => { if (o.sortable === false) return; st.sortDir = st.sortKey === c.key ? -st.sortDir : 1; st.sortKey = c.key; draw(); } }, c.label, st.sortKey === c.key ? h('span', { class: 'sa' }, st.sortDir > 0 ? '▲' : '▼') : null)))));
    const tb = h('tbody');
    st.trs = new Map();
    const rows = sorted();
    for (const r of rows) {
      const k = keyOf(r);
      const tr = h('tr', { class: (st.sel.has(k) ? 'sel' : '') + (o.rowClass ? ' ' + (o.rowClass(r) || '') : '') });
      st.trs.set(k, tr);
      o.columns.forEach((c, ci) => {
        const v = c.fmt ? c.fmt(r) : r[c.key];
        const cell = v instanceof Node ? v : document.createTextNode(v == null ? '' : String(v));
        const td = h('td', { class: c.align === 'r' ? 'r' : '' });
        if (ci === 0 && o.iconOf) td.appendChild(h('div', { class: 'cell' }, icon(o.iconOf(r)), h('span', null, cell)));
        else td.appendChild(cell);
        tr.appendChild(td);
      });
      if (o.onRowEl) o.onRowEl(tr, r);
      tr.addEventListener('mousedown', e => {
        if (e.button === 2 && st.sel.has(k)) return;
        let collapseSingle = false;
        if (o.multi && (e.ctrlKey || e.metaKey)) { if (st.sel.has(k)) st.sel.delete(k); else st.sel.add(k); st.anchor = k; }
        else if (o.multi && e.shiftKey && st.anchor) { const ks = rows.map(keyOf); const a = ks.indexOf(st.anchor), b = ks.indexOf(k); if (a >= 0 && b >= 0) st.sel = new Set(ks.slice(Math.min(a, b), Math.max(a, b) + 1)); else { st.sel = new Set([k]); st.anchor = k; } }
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
    t.appendChild(tb); el.appendChild(t);
    if (!rows.length && o.empty) el.appendChild(h('div', { class: 'empty' }, o.empty));
    el.scrollTop = scroll;
  }
  el.addEventListener('contextmenu', e => { if (e.target.closest('tr') && e.target.closest('tbody')) return; e.preventDefault(); st.sel.clear(); draw(); if (o.onSelect) o.onSelect([]); if (o.onBgContext) o.onBgContext(e); });
  el.addEventListener('mousedown', e => { if (!e.target.closest('tr') && e.button === 0 && e.target === el) { st.sel.clear(); paint(); if (o.onSelect) o.onSelect([]); } });
  el.addEventListener('keydown', e => {
    const rows = sorted(), ks = rows.map(keyOf);
    if ((e.key === 'a' || e.key === 'A') && (e.ctrlKey || e.metaKey) && o.multi) { e.preventDefault(); st.sel = new Set(ks); paint(); if (o.onSelect) o.onSelect(selected()); }
    if (e.key === 'Delete' && o.onDelete && st.sel.size) { e.preventDefault(); o.onDelete(selected()); }
  });
  function paint() { if (!st.trs) return draw(); for (const [k, tr] of st.trs) tr.classList.toggle('sel', st.sel.has(k)); }
  function selected() { return st.rows.filter(r => st.sel.has(keyOf(r))); }
  return { el, draw, setRows(rows) { st.rows = rows; const ks = new Set(rows.map(keyOf)); st.sel = new Set([...st.sel].filter(k => ks.has(k))); draw(); }, selected, select(key) { st.sel = new Set(key == null ? [] : [key]); paint(); if (o.onSelect) o.onSelect(selected()); }, get rows() { return st.rows; } };
}

// ---------- tabs & dialogs ----------
function tabs(pages, o = {}) {
  const head = h('div', { class: 'tabs' }), body = h('div', { class: 'tabpage' });
  const wrap = h('div', { style: { display: 'flex', flexDirection: 'column', flex: '1', minHeight: '0' } }, head, body);
  let cur = 0;
  function show(i) { cur = i; $$('.tab', head).forEach((t, k) => t.classList.toggle('on', k === i)); clear(body); pages[i].render(body); if (o.onChange) o.onChange(i); }
  pages.forEach((p, i) => head.appendChild(h('div', { class: 'tab', onclick: () => show(i) }, p.label)));
  show(o.start || 0);
  return { el: wrap, show, get cur() { return cur; }, body };
}
function dialogWin(o) {
  return new Promise(res => {
    const win = openWin(Object.assign({ dialog: true, modal: !!o.parent, w: o.w || 430, h: o.h || 200, center: true, taskbar: false, resizable: false }, o));
    win.resolve = res; win.result = o.cancelValue !== undefined ? o.cancelValue : null;
    o.build(win, v => { win.result = v; closeWin(win, true); });
    fitDialog(win);
  });
}
function fitDialog(win) {
  if (win.closed || !win.el.isConnected) return;
  const top = localRect(win.body).top;
  let need = 0;
  for (const c of win.body.children) {
    let bottom = localRect(c).bottom;
    for (const k of c.children) bottom = Math.max(bottom, localRect(k).bottom + 14);
    need = Math.max(need, bottom - top);
  }
  const extra = Math.ceil(need - win.body.clientHeight);
  if (extra <= 0) return;
  const max = WM.layer.clientHeight - 8;
  const hNew = Math.min(max, win.el.offsetHeight + extra + 4);
  win.el.style.height = hNew + 'px';
  const y = parseFloat(win.el.style.top) || 0;
  if (y + hNew > max) win.el.style.top = Math.max(4, max - hNew) + 'px';
}
function msgBox(o) {
  const buttons = o.buttons || ['OK'];
  const lines = String(o.text || '').split('\n').length;
  return dialogWin({ title: o.title || 'Linux Lab', parent: o.parent, w: o.w || 440, h: o.h || Math.min(420, 150 + lines * 19), icon: o.wicon, cancelValue: o.cancel || buttons[buttons.length - 1],
    build(win, done) {
      const btns = buttons.map((b, i) => h('button', { class: 'btn' + (i === (o.def || 0) ? ' primary' : ''), onclick: () => done(b) }, b));
      win.body.appendChild(h('div', { class: 'dlg' }, h('div', { class: 'msg' }, o.icon ? icon(o.icon) : null, h('div', { class: 'tx' }, o.text)), h('div', { style: { flex: 1 } }), h('div', { class: 'btns' }, btns)));
      setTimeout(() => btns[o.def || 0].focus(), 30);
    } });
}
const errBox = (text, parent, title) => msgBox({ title: title || 'Error', text, icon: 'error', parent });
const infoBox = (text, parent, title) => msgBox({ title: title || 'Information', text, icon: 'info', parent });
async function confirmBox(text, parent, title, yes = 'Confirm', no = 'Cancel', ic = 'warn') { return (await msgBox({ title: title || 'Confirm', text, icon: ic, parent, buttons: [yes, no] })) === yes; }
function promptBox(o) {
  return dialogWin({ title: o.title, parent: o.parent, w: o.w || 400, h: o.h || 175,
    build(win, done) {
      const inp = h('input', { type: o.password ? 'password' : 'text', value: o.value || '', style: { width: '100%' } });
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') done(inp.value); });
      win.body.appendChild(h('div', { class: 'dlg' }, h('div', null, o.label), inp, h('div', { style: { flex: 1 } }),
        h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: () => done(inp.value) }, 'OK'), h('button', { class: 'btn', onclick: () => done(null) }, 'Cancel'))));
      setTimeout(() => { inp.focus(); inp.select(); }, 30);
    } });
}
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
  const min = opts.min || 120, max = opts.max || 420;
  const sp = h('div', { class: 'splitter', title: 'Drag to resize sidebar (double-click to reset)' });
  let defW = opts.def || null;
  sp.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    e.preventDefault();
    const s = uiScale();
    const startX = e.clientX;
    const startW = localRect(sideEl).width || defW || 190;
    if (!defW) defW = startW;
    sp.classList.add('dragging');
    document.body.classList.add('col-resize');
    const mv = ev => { sideEl.style.width = clamp(Math.round(startW + (ev.clientX - startX) / s), min, max) + 'px'; };
    const up = () => {
      sp.classList.remove('dragging');
      document.body.classList.remove('col-resize');
      window.removeEventListener('pointermove', mv);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', mv);
    window.addEventListener('pointerup', up);
  });
  sp.addEventListener('dblclick', () => { sideEl.style.width = (defW || 190) + 'px'; });
  return sp;
}

// ---------- Terminal titlebar font-size controls ----------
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

// ---------- Polkit / pkexec GUI Authentication ----------
function cancelPkexec() { for (const c of $$('.pkexec-cover', SH.screen)) { if (c.__fin) c.__fin(null); else c.remove(); } }
function pkexecPrompt(actionMsg = 'Authentication is required to run this administrative action') {
  return new Promise(res => {
    const cover = h('div', { class: 'pkexec-cover' });
    const sudoUsers = ST.users.filter(u => isSudoer(u.name) && u.name !== 'root');
    const cur = RT.session && isSudoer(RT.session.user) ? RT.session.user : (sudoUsers[0] ? sudoUsers[0].name : MASTER);
    const uSel = selectEl(sudoUsers.map(u => u.name), cur);
    const pw = h('input', { type: 'password', placeholder: 'Password' });
    const err = h('div', { class: 'err' });
    const fin = v => { cover.remove(); res(v); };
    cover.__fin = fin;
    const go = () => {
      const r = authenticate(uSel.value, pw.value, 'polkit-1');
      if (!r.ok) { err.textContent = r.msg; pw.value = ''; pw.focus(); return; }
      addAuthLog('polkitd', `Operator of unix-session:${ST.boots} successfully authenticated as unix-user:${r.user.name} to gain ONE-SHOT authorization`, { unit: 'polkit.service' });
      fin(makeToken('root', true));
    };
    pw.addEventListener('keydown', e => { if (e.key === 'Enter') go(); if (e.key === 'Escape') fin(null); });
    cover.appendChild(h('div', { class: 'pkexec' },
      h('div', { class: 'top' }, icon('key'), h('div', null, h('h3', null, 'Authentication Required'), h('p', null, actionMsg))),
      h('div', { class: 'body' },
        h('div', { class: 'acct' }, h('span', null, 'Administrator:'), uSel),
        pw, err,
        h('div', { class: 'btns' }, h('button', { class: 'btn', onclick: () => fin(null) }, 'Cancel'), h('button', { class: 'btn primary', onclick: go }, 'Authenticate')))));
    SH.screen.appendChild(cover);
    setTimeout(() => pw.focus(), 40);
  });
}
async function withRoot(fn, parentWin, msg) {
  const tok = await pkexecPrompt(msg);
  if (!tok) return null;
  try { return await fn(tok); } catch (e) { errBox(e.message, parentWin, 'Authentication / Permission Error'); return null; }
}
