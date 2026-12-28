// ---------- Notepad ----------
function openNotepad(c) {
  const tok = () => makeToken(c.user, c.elevated);
  const st = { path: null, saved: '', wrap: false, status: true };
  const ta = h('textarea', { spellcheck: 'false' });
  const sb = h('div', { class: 'statusbar' }, h('span', { class: 'grow' }), h('span', { class: 'pos' }, 'Ln 1, Col 1'), h('span', null, '100%'), h('span', null, 'Windows (CRLF)'), h('span', null, 'UTF-8'));
  const win = openWin({ title: 'Untitled - Notepad', icon: 'notepad', app: 'notepad', proc: c.pid, w: 720, h: 480, onClose: () => confirmDiscard() });
  win.__openFiles = () => st.path ? [st.path] : [];
  const title = () => win.setTitle(`${ta.value !== st.saved ? '*' : ''}${st.path ? baseName(st.path) : 'Untitled'} - Notepad`);
  const mb = menuBar([
    { label: 'File', items: () => [
      { label: 'New', kb: 'Ctrl+N', action: async () => { if (await confirmDiscard() !== false) { st.path = null; ta.value = st.saved = ''; title(); } } },
      { label: 'New window', action: () => launchApp('notepad') },
      { label: 'Open...', kb: 'Ctrl+O', action: async () => { if (await confirmDiscard() === false) return; const p = await fileDialog({ mode: 'open', parent: win, path: st.path ? parentPath(st.path) : null, tok: tok() }); if (p) load(p); } },
      { label: 'Save', kb: 'Ctrl+S', action: () => save() },
      { label: 'Save as...', action: () => save(true) },
      { sep: 1 }, { label: 'Exit', action: () => win.close() }] },
    { label: 'Edit', items: () => [{ label: 'Select all', kb: 'Ctrl+A', action: () => { ta.focus(); ta.select(); } }, { label: 'Time/Date', kb: 'F5', action: insertTime }] },
    { label: 'Format', items: () => [{ label: 'Word wrap', check: st.wrap, action: () => { st.wrap = !st.wrap; ta.classList.toggle('wrap', st.wrap); } }] },
    { label: 'View', items: () => [{ label: 'Status bar', check: st.status, action: () => { st.status = !st.status; sb.style.display = st.status ? '' : 'none'; } }] },
  ]);
  win.body.appendChild(h('div', { class: 'np' }, mb, ta, sb));
  const pos = () => { const v = ta.value.slice(0, ta.selectionStart).split('\n'); $('.pos', sb).textContent = `Ln ${v.length}, Col ${v[v.length - 1].length + 1}`; };
  ta.addEventListener('input', () => { title(); pos(); });
  ta.addEventListener('keyup', pos); ta.addEventListener('click', pos);
  ta.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && lc(e.key) === 's') { e.preventDefault(); save(); }
    if ((e.ctrlKey || e.metaKey) && lc(e.key) === 'o') { e.preventDefault(); mb.children[0].click(); }
    if (e.key === 'F5') { e.preventDefault(); insertTime(); }
    if (e.key === 'Tab') { e.preventDefault(); const s = ta.selectionStart; ta.setRangeText('\t', s, ta.selectionEnd, 'end'); title(); }
  });
  function insertTime() { const s = ta.selectionStart; ta.setRangeText(fmtDT(Date.now(), 'time') + ' ' + fmtDT(Date.now(), 'date'), s, ta.selectionEnd, 'end'); title(); }
  async function load(p) {
    const n = getNode(p);
    if (!n) {
      const r = await msgBox({ title: 'Notepad', text: `Cannot find the ${p} file.\n\nDo you want to create a new file?`, icon: 'warn', parent: win, buttons: ['Yes', 'No', 'Cancel'] });
      if (r !== 'Yes') { if (!st.path && !ta.value) win.close(); return; }
      try { fsWrite(p, '', tok()); } catch (e) { errBox(e.message, win, 'Notepad'); return; }
    }
    try {
      const t = fsRead(p, tok());
      st.path = canonical(p); ta.value = st.saved = t != null ? t : binText(getNode(p)); title();
      recentAdd(st.path);
    } catch (e) { errBox(`${e.message}\n\n${p}`, win, 'Notepad'); }
  }
  async function save(as) {
    let p = st.path;
    if (as || !p) { p = await fileDialog({ mode: 'save', parent: win, ext: '.txt', name: p ? baseName(p) : '*.txt'.replace('*', 'Untitled'), path: p ? parentPath(p) : userDir('Documents'), tok: tok() }); if (!p) return false; }
    try { fsWrite(p, ta.value, tok()); st.path = canonical(p); st.saved = ta.value; title(); return true; }
    catch (e) {
      if (e.code === 'EACCES') { await errBox(`Access to ${p} was denied.`, win, 'Notepad'); return save(true); }
      await errBox(e.message, win, 'Notepad'); return false;
    }
  }
  async function confirmDiscard() {
    if (ta.value === st.saved) return true;
    const r = await msgBox({ title: 'Notepad', text: `Do you want to save changes to ${st.path || 'Untitled'}?`, parent: win, buttons: ['Save', 'Don\'t save', 'Cancel'] });
    if (r === 'Cancel') return false;
    if (r === 'Save') return (await save()) ? true : false;
    return true;
  }
  win.on('fs', () => { if (st.path && !getNode(st.path)) st.saved = null; });
  const arg = c.args ? String(c.args).replace(/^"(.*)"$/, '$1').trim() : '';
  if (arg) load(normPath(expandEnv(arg, c.user), c.cwd || userDir()));
  setTimeout(() => ta.focus(), 30);
  return win;
}
