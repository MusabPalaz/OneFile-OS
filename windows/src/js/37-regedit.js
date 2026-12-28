// ---------- Registry Editor ----------
const REG_ROOTS = ['HKEY_CLASSES_ROOT', 'HKEY_CURRENT_USER', 'HKEY_LOCAL_MACHINE', 'HKEY_USERS', 'HKEY_CURRENT_CONFIG'];
function openRegedit(c) {
  const ex = existingWin('regedit'); if (ex) { restoreFromMin(ex); const p = procByPid(c.pid); if (p) killProc(p.pid); return ex; }
  RT.regeditPid = c.pid;
  const win = openWin({ title: 'Registry Editor', icon: 'regedit', app: 'regedit', proc: c.pid, w: 1000, h: 620, minW: 600 });
  const tok = () => makeToken(c.user, c.elevated);
  const lastKeyPath = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Applets\\Regedit';
  const st = { key: regGet(lastKeyPath, 'LastKey') || 'Computer', find: null };
  const nodeFor = path => {
    const parts = path.split('\\');
    return { key: path, label: parts[parts.length - 1], icon: 'key', iconOpen: 'folderopen', kids: () => { const k = regKey(path); return regChildren(k).map(x => nodeFor(path + '\\' + x.n)); }, get hasKids() { const k = regKey(path); return !!(k && Object.keys(k.k || {}).length); } };
  };
  const roots = [{ key: 'Computer', label: 'Computer', icon: 'thispc', kids: () => REG_ROOTS.map(r => nodeFor(r)) }];
  const addr = h('input', { value: '' });
  const tv = treeView({ roots, open: ['Computer'], sel: 'Computer', onSelect: n => go(n.key, false), onContext: (n, e) => keyMenu(e, n.key) });
  const lv = listView({
    keyOf: v => v.n, sortKey: 'name',
    columns: [{ key: 'name', label: 'Name', w: 260, fmt: v => v.n || '(Default)', sort: v => v.n === '' ? '' : lc(v.n) }, { key: 't', label: 'Type', w: 140 }, { key: 'd', label: 'Data', w: 520, fmt: v => v.n === '' && v.d === undefined ? '(value not set)' : regStr(v.t, v.d), title: true }],
    iconOf: v => [SZ, EX, MU].includes(v.t) ? 'regsz' : 'regbin',
    onOpen: v => modify(v),
    onContext: (v, e) => contextMenu(e.clientX, e.clientY, [{ label: 'Modify...', bold: true, action: () => modify(v) }, { label: 'Modify Binary Data...', action: () => modify(v, true) }, { sep: 1 }, { label: 'Delete', icon: 'del', disabled: v.n === '' && v.d === undefined, action: () => delValue(v) }, { label: 'Rename', icon: 'rename', disabled: v.n === '', action: () => renameValue(v) }]),
    onBgContext: e => { if (st.key !== 'Computer') contextMenu(e.clientX, e.clientY, [{ label: 'New', sub: newItems() }]); },
    onDelete: s => s[0] && delValue(s[0]),
  });
  const mb = menuBar([
    { label: 'File', items: () => [{ label: 'Export...', action: () => exportKey() }, { sep: 1 }, { label: 'Exit', action: () => win.close() }] },
    { label: 'Edit', items: () => [{ label: 'Modify...', disabled: !lv.selected()[0], action: () => modify(lv.selected()[0]) }, { sep: 1 }, { label: 'New', sub: newItems(), disabled: st.key === 'Computer' }, { sep: 1 }, { label: 'Delete', kb: 'Del', action: () => { const v = lv.selected()[0]; if (v) delValue(v); else delKey(st.key); } }, { label: 'Rename', action: () => { const v = lv.selected()[0]; if (v) renameValue(v); else renameKey(st.key); } }, { sep: 1 }, { label: 'Copy Key Name', action: () => copyText(st.key.replace(/^Computer\\/, '')) }, { sep: 1 }, { label: 'Find...', kb: 'Ctrl+F', action: () => findDlg() }, { label: 'Find Next', kb: 'F3', action: () => findNext() }] },
    { label: 'View', items: () => [{ label: 'Address Bar', check: true }, { sep: 1 }, { label: 'Refresh', kb: 'F5', action: () => { tv.draw(); drawValues(); } }] },
    { label: 'Favorites', items: () => [{ label: 'Run keys (HKLM)', action: () => goPath('HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run') }, { label: 'Run keys (HKCU)', action: () => goPath('HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Run') }, { label: 'USBSTOR', action: () => goPath('HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Enum\\USBSTOR') }, { label: 'ComputerName', action: () => goPath('HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Control\\ComputerName\\ComputerName') }, { label: 'ProfileList (SIDs)', action: () => goPath('HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\ProfileList') }, { label: 'Network profiles', action: () => goPath('HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\NetworkList\\Signatures\\Unmanaged') }] },
    { label: 'Help', items: () => [{ label: 'About Registry Editor', action: () => infoBox('Registry Editor\n\nThe registry is the database where Windows keeps its settings.\nChanges here are saved immediately - there is no Undo.', win, 'About Registry Editor') }] },
  ]);
  const bar = h('div', { class: 'rgaddr' }, addr);
  win.body.appendChild(h('div', { style: { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 } }, mb, bar, h('div', { class: 'rg' }, tv.el, makeSplitter(tv.el, { min: 150, max: 600, def: 300 }), lv.el)));
  addr.addEventListener('keydown', e => { if (e.key === 'Enter') goPath(addr.value.trim()); });
  win.body.addEventListener('keydown', e => { if (e.key === 'F3') { e.preventDefault(); findNext(); } if (e.key === 'f' && e.ctrlKey) { e.preventDefault(); findDlg(); } if (e.key === 'F5') { e.preventDefault(); tv.draw(); drawValues(); } });
  tv.el.addEventListener('keydown', e => { if (e.key === 'Delete') delKey(st.key); if (e.key === 'F2') renameKey(st.key); });
  function curPath() { return st.key.replace(/^Computer\\?/, ''); }
  function go(key, fromAddr) {
    st.key = key;
    addr.value = key === 'Computer' ? 'Computer' : 'Computer\\' + key;
    if (key !== 'Computer') { try { regPut(lastKeyPath, 'LastKey', SZ, key); } catch (e) {} }
    drawValues();
  }
  function goPath(p) {
    p = p.replace(/^Computer\\?/i, '').replace(/\\$/, '');
    if (!p) { tv.select('Computer', true); return; }
    const r = regParse(p);
    if (!r || !regKey(p)) { errBox('Registry Editor cannot find the key\n' + p, win, 'Registry Editor'); addr.value = st.key; return; }
    const canon = regCanonical(p);
    const parts = canon.split('\\');
    const keys = ['Computer']; let acc = '';
    for (let i = 0; i < parts.length - 1; i++) { acc = acc ? acc + '\\' + parts[i] : parts[i]; keys.push(acc); }
    tv.expandPath(keys);
    tv.select(canon, true);
  }
  function drawValues() {
    if (st.key === 'Computer') { lv.setRows([]); return; }
    const k = regKey(curPath());
    if (!k) { lv.setRows([]); return; }
    const vals = regValues(k);
    if (!vals.some(v => v.n === '')) vals.unshift({ n: '', t: SZ, d: undefined });
    lv.setRows(vals);
  }
  function newItems() {
    return [{ label: 'Key', action: () => newKey() }, { sep: 1 }, ...[['String Value', SZ], ['Binary Value', BI], ['DWORD (32-bit) Value', DW], ['QWORD (64-bit) Value', QW], ['Multi-String Value', MU], ['Expandable String Value', EX]].map(([l, t]) => ({ label: l, action: () => newValue(t) }))];
  }
  function keyMenu(e, key) {
    if (key === 'Computer') return;
    const isRoot = REG_ROOTS.includes(key);
    contextMenu(e.clientX, e.clientY, [
      { label: tv.isOpen(key) ? 'Collapse' : 'Expand', bold: true, action: () => { if (tv.isOpen(key)) tv.expandPath([]); tv.open(key); tv.draw(); } },
      { label: 'New', sub: newItems() }, { label: 'Find...', icon: 'search', action: () => findDlg() }, { sep: 1 },
      { label: 'Delete', icon: 'del', disabled: isRoot, action: () => delKey(key) }, { label: 'Rename', icon: 'rename', disabled: isRoot, action: () => renameKey(key) }, { sep: 1 },
      { label: 'Export', action: () => exportKey() }, { label: 'Copy Key Name', icon: 'copy', action: () => copyText(key) },
    ]);
  }
  const fail = (e, what) => errBox(e.message === 'Access is denied.' ? `${what}: Error writing to the registry.` : e.message, win, 'Registry Editor');
  function newKey() {
    const k = regKey(curPath()); if (!k) return;
    let n = 1; while (k.k && k.k[lc('New Key #' + n)]) n++;
    try { regCreateKey(curPath() + '\\New Key #' + n, tok()); tv.open(st.key); tv.draw(); renameKey(regCanonical(curPath() + '\\New Key #' + n), true); } catch (e) { fail(e, 'Cannot create key'); }
  }
  function newValue(t) {
    const k = regKey(curPath()); if (!k) return;
    let n = 1; while (regValues(k).some(v => lc(v.n) === lc('New Value #' + n))) n++;
    const d = t === DW || t === QW ? 0 : t === BI ? [] : t === MU ? [] : '';
    try { regSetValue(curPath(), 'New Value #' + n, t, d, tok()); drawValues(); renameValue(regValues(regKey(curPath())).find(v => v.n === 'New Value #' + n)); } catch (e) { fail(e, 'Cannot create value'); }
  }
  async function delValue(v) {
    if (!(await confirmBox('Deleting certain registry values could cause system instability. Are you sure you want to permanently delete this value?', win, 'Confirm Value Delete'))) return;
    try { regDeleteValue(curPath(), v.n, tok()); } catch (e) { errBox(`Unable to delete all specified values.`, win, 'Error Deleting Values'); }
  }
  async function delKey(key) {
    if (key === 'Computer' || REG_ROOTS.includes(key)) return;
    if (!(await confirmBox('Are you sure you want to permanently delete this key and all of its subkeys?', win, 'Confirm Key Delete'))) return;
    try { regDeleteKey(key, tok()); tv.select(key.split('\\').slice(0, -1).join('\\'), true); } catch (e) { errBox(`Unable to delete all specified values.\n\n(${e.message})`, win, 'Error Deleting Key'); }
  }
  async function renameKey(key, fresh) {
    if (REG_ROOTS.includes(key) || key === 'Computer') return;
    const old = key.split('\\').pop();
    const n = await promptBox({ title: 'Rename Key', label: 'New name:', value: old, parent: win });
    if (!n || n === old) { if (fresh) tv.select(key, true); return; }
    try { regRenameKey(key, n, tok()); const np = key.split('\\').slice(0, -1).concat([n]).join('\\'); tv.draw(); tv.select(np, true); } catch (e) { errBox(e.message, win, 'Error Renaming Key'); }
  }
  async function renameValue(v) {
    if (!v || v.n === '') return;
    const n = await promptBox({ title: 'Rename Value', label: 'New name:', value: v.n, parent: win });
    if (!n || n === v.n) return;
    try { regRenameValue(curPath(), v.n, n, tok()); } catch (e) { errBox(e.message, win, 'Error Renaming Value'); }
  }
  function modify(v, binary) {
    if (!v) return;
    const t = v.t;
    const title = binary || t === BI ? 'Edit Binary Value' : t === DW ? 'Edit DWORD (32-bit) Value' : t === QW ? 'Edit QWORD (64-bit) Value' : t === MU ? 'Edit Multi-String' : 'Edit String';
    dialogWin({ title, parent: win, w: 430, h: t === MU || binary || t === BI ? 360 : t === DW || t === QW ? 270 : 230, build(dw, done) {
      const name = h('input', { value: v.n || '(Default)', readOnly: true, style: { width: '100%', background: '#f3f3f3' } });
      let get;
      const box = h('div');
      if (t === DW || t === QW) {
        let base = 16;
        const inp = h('input', { value: hex(dw(+(v.d || 0))), style: { width: '100%' } });
        const rb = (b, l) => { const r = h('input', { type: 'radio', name: 'base' + dw.id, checked: b === base }); r.addEventListener('change', () => { const cur = parseInt(inp.value || '0', base) || 0; base = b; inp.value = cur.toString(b); }); return h('label', { class: 'ck' }, r, l); };
        box.append(h('div', { class: 'row', style: { alignItems: 'flex-start', gap: '20px' } }, h('div', { class: 'grow' }, 'Value data:', inp), h('fieldset', { class: 'grp' }, h('legend', null, 'Base'), h('div', { class: 'col' }, rb(16, 'Hexadecimal'), rb(10, 'Decimal')))));
        get = () => { const n = parseInt(inp.value || '0', base); if (isNaN(n)) throw new Error('bad'); return n >>> 0; };
        setTimeout(() => { inp.focus(); inp.select(); }, 40);
      } else if (binary || t === BI) {
        const ta = h('textarea', { class: 'inp mono', rows: 6, style: { width: '100%' } }, Array.isArray(v.d) ? v.d.map(x => hex(x, 2)).join(' ') : '');
        box.append('Value data:', ta);
        get = () => ta.value.trim() ? ta.value.trim().split(/[\s,]+/).map(x => { const n = parseInt(x, 16); if (isNaN(n) || n > 255) throw new Error('bad'); return n; }) : [];
      } else if (t === MU) {
        const ta = h('textarea', { class: 'inp', rows: 6, style: { width: '100%' } }, Array.isArray(v.d) ? v.d.join('\n') : (v.d || ''));
        box.append('Value data:', ta); get = () => ta.value.split('\n').filter(Boolean);
      } else {
        const inp = h('input', { value: v.d === undefined ? '' : String(v.d), style: { width: '100%' } });
        inp.addEventListener('keydown', e => { if (e.key === 'Enter') ok(); });
        box.append('Value data:', inp); get = () => inp.value;
        setTimeout(() => { inp.focus(); inp.select(); }, 40);
      }
      const ok = () => {
        let d; try { d = get(); } catch (e) { return errBox('The value data is not valid.', dw, 'Registry Editor'); }
        try { regSetValue(curPath(), v.n, binary ? BI : t, d, tok()); done(true); } catch (e) { errBox(`Cannot edit ${v.n || '(Default)'}: ${e.message.includes('Error writing') ? 'Error writing the value\'s new contents.' : e.message}`, dw, 'Error Editing Value'); }
      };
      dw.body.appendChild(h('div', { class: 'dlg' }, h('div', null, 'Value name:'), name, box, h('div', { style: { flex: 1 } }), h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: ok }, 'OK'), h('button', { class: 'btn', onclick: () => done(null) }, 'Cancel'))));
    } });
  }
  function findDlg() {
    dialogWin({ title: 'Find', parent: win, w: 420, h: 250, build(dw, done) {
      const q = h('input', { value: st.find ? st.find.q : '', style: { flex: 1 } });
      const ck = (l, v) => { const c2 = h('input', { type: 'checkbox', checked: v }); return [c2, h('label', { class: 'ck' }, c2, l)]; };
      const [ks, ksl] = ck('Keys', true), [vs, vsl] = ck('Values', true), [ds, dsl] = ck('Data', true);
      const go2 = () => { if (!q.value.trim()) return; st.find = { q: lc(q.value.trim()), keys: ks.checked, vals: vs.checked, data: ds.checked }; done(true); findNext(); };
      q.addEventListener('keydown', e => { if (e.key === 'Enter') go2(); });
      dw.body.appendChild(h('div', { class: 'dlg' }, h('div', { class: 'row' }, 'Find what:', q), h('fieldset', { class: 'grp' }, h('legend', null, 'Look at'), h('div', { class: 'col' }, ksl, vsl, dsl)), h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: go2 }, 'Find Next'), h('button', { class: 'btn', onclick: () => done(null) }, 'Cancel'))));
      setTimeout(() => q.focus(), 40);
    } });
  }
  function findNext() {
    const f = st.find; if (!f) return findDlg();
    // depth-first walk of all keys after the current one
    const all = [];
    const rec = (path, depth) => {
      all.push(path);
      if (depth > 12) return;
      const k = regKey(path);
      for (const c2 of regChildren(k)) rec(path + '\\' + c2.n, depth + 1);
    };
    for (const r of REG_ROOTS.slice(1, 4)) rec(r, 0);
    const cur = st.key === 'Computer' ? -1 : all.findIndex(p => lc(p) === lc(regCanonical(curPath())));
    const selV = lv.selected()[0];
    for (let i = Math.max(0, cur); i < all.length; i++) {
      const p = all[i], k = regKey(p);
      if (i > cur && f.keys && lc(p.split('\\').pop()).includes(f.q)) { goPath(p); return; }
      const vals = regValues(k);
      const startV = i === cur && selV ? vals.findIndex(v => v.n === selV.n) + 1 : 0;
      for (const v of vals.slice(i === cur ? startV : 0)) {
        if ((f.vals && lc(v.n).includes(f.q)) || (f.data && lc(regStr(v.t, v.d)).includes(f.q))) { if (i !== cur) goPath(p); setTimeout(() => lv.select(v.n), 30); return; }
      }
    }
    infoBox('Finished searching through the registry.', win, 'Registry Editor');
  }
  function exportKey() {
    if (st.key === 'Computer') return;
    const lines = ['Windows Registry Editor Version 5.00', ''];
    const rec = (path, depth) => {
      const k = regKey(path); lines.push(`[${regCanonical(path)}]`);
      for (const v of regValues(k)) lines.push(`"${v.n || '@'}"=` + (v.t === DW ? 'dword:' + hex(dw(+v.d), 8) : v.t === SZ ? `"${String(v.d).replace(/\\/g, '\\\\')}"` : `hex:${(Array.isArray(v.d) ? v.d : []).map(x => hex(+x || 0, 2)).join(',')}`));
      lines.push('');
      if (depth < 4) for (const c2 of regChildren(k)) rec(path + '\\' + c2.n, depth + 1);
    };
    rec(curPath(), 0);
    fileDialog({ mode: 'save', parent: win, title: 'Export Registry File', name: (st.key.split('\\').pop() || 'export') + '.reg', path: userDir('Documents') }).then(p => { if (!p) return; try { fsWrite(p, lines.join('\r\n'), makeToken(c.user, c.elevated)); } catch (e) { errBox(e.message, win); } });
  }
  win.on('reg', debounce(() => { tv.draw(); drawValues(); }, 60));
  win.on('cfg', debounce(drawValues, 60));
  setTimeout(() => goPath(st.key), 10);
  return win;
}
