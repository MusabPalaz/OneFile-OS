// ---------- Text Editor (gnome-text-editor / gedit) ----------
function openEditor(c) {
  let filePath = c.args ? normPath(c.args, '/home/' + (c.user || MASTER), c.user) : null;
  let dirty = false, readOnly = false;
  const win = openWin({ title: 'Text Editor', icon: 'editor', app: 'editor', proc: c.pid, w: 740, h: 500, minW: 400, minH: 260,
    onClose: async () => { if (!dirty) return true; return await confirmBox('Discard unsaved changes?', win, 'Unsaved Document', 'Discard', 'Cancel'); } });

  const openBtn = h('button', { class: 'btn sm', onclick: async () => { const p = await promptBox({ title: 'Open File', label: 'Enter full file path:', value: filePath || '/home/' + MASTER + '/', parent: win }); if (p) loadFile(normPath(p, '/home/' + MASTER)); } }, 'Open...');
  const saveBtn = h('button', { class: 'btn sm primary', onclick: () => saveFile(false) }, 'Save');
  const saveAsBtn = h('button', { class: 'btn sm', onclick: () => saveFile(true) }, 'Save As...');
  const pathLbl = h('span', { class: 'small muted mono grow', style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, 'Untitled Document');
  const banner = h('div', { class: 'gedit-banner hidden' });
  const gutter = h('div', { class: 'gedit-gutter' }, '1');
  const ta = h('textarea', { class: 'gedit-ta', spellcheck: 'false' });
  const stat = h('div', { class: 'gedit-stat' }, 'UTF-8', 'Ln 1, Col 1');

  win.body.appendChild(h('div', { class: 'gedit' },
    h('div', { class: 'gedit-bar' }, openBtn, saveBtn, saveAsBtn, pathLbl),
    banner,
    h('div', { class: 'gedit-wrap' }, gutter, ta),
    stat));

  function updateTitle() {
    const nm = filePath ? baseName(filePath) : 'Untitled';
    win.setTitle((dirty ? '• ' : '') + nm + ' — Text Editor');
    pathLbl.textContent = filePath || 'Untitled Document';
  }
  function updateGutter() {
    const lines = ta.value.split('\n').length;
    gutter.textContent = Array.from({ length: lines }, (_, i) => i + 1).join('\n');
    gutter.scrollTop = ta.scrollTop;
  }
  function updateCursor() {
    const upTo = ta.value.slice(0, ta.selectionStart).split('\n');
    stat.children[1] && (stat.children[1].textContent = `Ln ${upTo.length}, Col ${upTo[upTo.length - 1].length + 1}`);
  }

  function loadFile(p) {
    try {
      const text = fsRead(p, curToken());
      filePath = p;
      ta.value = text;
      dirty = false;
      const w = walk(p);
      readOnly = w && !canAccess(w.node, curToken(), 2);
      if (readOnly) {
        banner.classList.remove('hidden');
        clear(banner).append(h('span', null, `Owned by ${ownerName(w.node.uid)} — saving will request root authentication (pkexec).`));
      } else banner.classList.add('hidden');
      updateGutter(); updateTitle();
    } catch (e) {
      if (e.code === 'EACCES') {
        withRoot(tok => {
          const text = fsRead(p, tok);
          filePath = p; ta.value = text; dirty = false; readOnly = true;
          banner.classList.remove('hidden');
          clear(banner).append(h('span', null, `Opened with administrator privileges (${p})`));
          updateGutter(); updateTitle();
        }, win, `Authentication required to read ${p}`);
      } else errBox(e.message, win, 'Text Editor');
    }
  }

  async function saveFile(askPath) {
    let target = filePath;
    if (askPath || !target) {
      const p = await promptBox({ title: 'Save File', label: 'Enter path to save:', value: target || `/home/${MASTER}/notes.txt`, parent: win });
      if (!p) return;
      target = normPath(p, `/home/${MASTER}`);
    }
    try {
      fsWrite(target, ta.value, curToken());
      filePath = target; dirty = false; updateTitle();
    } catch (e) {
      if (e.code === 'EACCES') {
        const ok = await withRoot(tok => { fsWrite(target, ta.value, tok); return true; }, win, `Authentication required to write ${target}`);
        if (ok) { filePath = target; dirty = false; updateTitle(); }
      } else errBox(e.message, win, 'Save Error');
    }
  }

  ta.addEventListener('input', () => { dirty = true; updateGutter(); updateTitle(); updateCursor(); });
  ta.addEventListener('scroll', () => { gutter.scrollTop = ta.scrollTop; });
  ta.addEventListener('click', updateCursor);
  ta.addEventListener('keyup', updateCursor);
  ta.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && lc(e.key) === 's') { e.preventDefault(); saveFile(false); }
  });

  if (filePath) loadFile(filePath); else { updateGutter(); updateTitle(); }
  setTimeout(() => ta.focus(), 40);
  return win;
}
