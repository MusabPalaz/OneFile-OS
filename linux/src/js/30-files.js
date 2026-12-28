// ---------- Files (Nautilus) ----------
function openFiles(c) {
  const home = '/home/' + (c.user || MASTER);
  let curPath = c.args || home;
  const st = { hist: [curPath], hi: 0, hidden: ST.cfg.hiddenFiles, search: '', editPath: false };
  const win = openWin({ title: 'Files', icon: 'files', app: 'files', proc: c.pid, w: 860, h: 540, minW: 540, minH: 340 });

  const backBtn = h('button', { class: 'naut-btn', title: 'Back', onclick: () => { if (st.hi > 0) { st.hi--; navTo(st.hist[st.hi], true); } } }, icon('back'));
  const fwdBtn = h('button', { class: 'naut-btn', title: 'Forward', onclick: () => { if (st.hi < st.hist.length - 1) { st.hi++; navTo(st.hist[st.hi], true); } } }, icon('fwd'));
  const upBtn = h('button', { class: 'naut-btn', title: 'Up', onclick: () => { if (!curPath.startsWith('trash:') && !curPath.startsWith('smb:') && curPath !== '/') navTo(parentPath(curPath)); } }, icon('up'));
  const pathBox = h('div', { class: 'naut-path', title: 'Click to edit path (Ctrl+L)', onclick: e => { if (e.target === pathBox) enterPathEdit(); } });
  const searchInp = h('input', { class: 'naut-search', placeholder: 'Filter current folder...' });
  const hiddenBtn = h('button', { class: 'naut-btn', title: 'Show Hidden Files (Ctrl+H)', onclick: () => { st.hidden = !st.hidden; ST.cfg.hiddenFiles = st.hidden; saveState(); draw(); } }, h('span', { class: 'mono', style: { fontSize: '12px' } }, '.*'));
  const termBtn = h('button', { class: 'naut-btn', title: 'Open in Terminal', onclick: () => launchApp('terminal', { cwd: curPath.startsWith('/') ? curPath : home }) }, icon('terminal'));

  const side = h('div', { class: 'naut-side' });
  const statBar = h('div', { class: 'naut-status' });
  const lv = listView({
    multi: true,
    sortKey: 'name',
    iconOf: r => r.icon || fileIcon(r.node),
    keyOf: r => r.key,
    columns: [
      { key: 'name', label: 'Name', w: 280 },
      { key: 'size', label: 'Size', w: 90, align: 'r', sort: r => r.sizeNum, fmt: r => r.node && r.node.t === 'd' ? `${Object.keys(r.node.c || {}).length} items` : fmtSize(r.sizeNum) },
      { key: 'mode', label: 'Permissions', w: 110, fmt: r => r.modeStr || '' },
      { key: 'owner', label: 'Owner', w: 95 },
      { key: 'mt', label: 'Modified', w: 135, sort: r => r.mtNum, fmt: r => fmtDT(r.mtNum, 'ls') },
    ],
    onOpen: r => {
      if (r.shareOpen) { navTo(`smb://${NAS_INFO.ip}/${r.name}`); return; }
      if (r.node && r.node.t === 'd') navTo(r.path);
      else if (curPath.startsWith('smb://')) infoBox(`Remote NAS file: ${r.path}\nSize: ${fmtSize(r.sizeNum)}\n\nContent:\n${r.node.text || '(binary file)'}`, win, r.name);
      else if (curPath === 'trash://') infoBox(`Trashed item: ${r.name}\nRight-click to Restore.`, win, r.name);
      else xdgOpen(r.path);
    },
    onRowEl: (tr, r) => {
      if (r.node && r.node.t === 'd' && r.path && !r.shareOpen && !r.path.startsWith('smb://') && curPath !== 'trash://') {
        tr.__dropTarget = { kind: 'dir', dir: r.path, label: r.name, win };
      }
    },
    onDragStart: (e, sel) => {
      if (curPath === 'trash://' || curPath.startsWith('smb://')) return;
      const ps = sel.filter(x => x.path && !x.shareOpen).map(x => x.path);
      if (ps.length && typeof startLinuxFileDrag === 'function') startLinuxFileDrag(e, ps, { win });
    },
    onDelete: sel => {
      if (curPath === 'trash://' || curPath.startsWith('smb://')) return;
      const tok = curToken();
      for (const x of sel) { try { fsTrash(x.path, tok); } catch (err) { errBox(err.message, win); break; } }
      draw();
    },
    onSelect: sel => updateStatus(sel),
    onContext: (r, e, sel) => itemContext(r, e, sel),
    onBgContext: e => bgContext(e),
    empty: 'This folder is empty.',
  });

  const content = h('div', { class: 'naut-content' }, lv.el, statBar);
  content.__dropTarget = () => curPath === 'trash://'
    ? { kind: 'trash', label: 'Trash', win }
    : (!curPath.startsWith('smb://') && curPath ? { kind: 'dir', dir: curPath, label: baseName(curPath) || '/', win } : null);
  win.__dropTarget = () => content.__dropTarget();
  const bar = h('div', { class: 'naut-bar' }, h('div', { class: 'naut-nav' }, backBtn, fwdBtn, upBtn), pathBox, searchInp, hiddenBtn, termBtn);
  win.body.appendChild(h('div', { class: 'naut' }, bar, h('div', { class: 'naut-main' }, side, makeSplitter(side, { min: 115, max: 380, def: 190 }), content)));

  function enterPathEdit() {
    if (st.editPath) return;
    st.editPath = true;
    clear(pathBox);
    const inp = h('input', { value: curPath });
    pathBox.appendChild(inp);
    inp.focus(); inp.select();
    const fin = ok => {
      st.editPath = false;
      if (ok && inp.value.trim()) navTo(inp.value.trim());
      else drawPath();
    };
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') fin(true); if (e.key === 'Escape') fin(false); });
    inp.addEventListener('blur', () => fin(false));
  }

  function drawPath() {
    if (st.editPath) return;
    clear(pathBox);
    if (curPath === 'trash://' || curPath.startsWith('smb://')) {
      pathBox.appendChild(h('span', { class: 'crumb', onclick: () => enterPathEdit() }, curPath));
      return;
    }
    const parts = curPath.split('/').filter(Boolean);
    pathBox.appendChild(h('span', { class: 'crumb', onclick: () => navTo('/') }, '/'));
    let acc = '';
    for (const p of parts) {
      acc += '/' + p;
      const target = acc;
      pathBox.append(h('span', { class: 'sep' }, '›'), h('span', { class: 'crumb', onclick: () => navTo(target) }, p));
    }
  }

  function drawSide() {
    clear(side);
    const places = [
      ['Home', home, 'home'],
      ['Desktop', home + '/Desktop', 'folder'],
      ['Documents', home + '/Documents', 'folder'],
      ['Downloads', home + '/Downloads', 'folder'],
      ['Pictures', home + '/Pictures', 'img'],
      ['Trash', 'trash://', trashItems(c.user).length ? 'trashfull' : 'trash'],
    ];
    side.appendChild(h('div', { class: 'sh' }, 'Places'));
    for (const [nm, p, ic] of places) {
      const si = h('div', { class: 'si' + (curPath === p ? ' on' : ''), onclick: () => navTo(p) }, icon(ic), nm);
      si.__dropTarget = p === 'trash://' ? { kind: 'trash', label: 'Trash', win } : { kind: 'dir', dir: p, label: nm, win };
      side.appendChild(si);
    }
    side.appendChild(h('div', { class: 'sh' }, 'Locations'));
    const rootSi = h('div', { class: 'si' + (curPath === '/' ? ' on' : ''), onclick: () => navTo('/') }, icon('drive'), 'Computer (/)');
    rootSi.__dropTarget = { kind: 'dir', dir: '/', label: 'Computer (/)', win };
    side.appendChild(rootSi);
    if (ST.usb.plugged && ST.usb.mounted) {
      const usbP = usbMountPath();
      const usbSi = h('div', { class: 'si' + (curPath === usbP ? ' on' : ''), onclick: () => navTo(usbP) }, icon('usb'), USB_DEV.label);
      usbSi.__dropTarget = { kind: 'dir', dir: usbP, label: USB_DEV.label, win };
      side.appendChild(usbSi);
    }
    side.appendChild(h('div', { class: 'si' + (curPath.startsWith('smb://') ? ' on' : ''), onclick: () => navTo('smb://' + NAS_INFO.ip) }, icon('net'), `NAS (${NAS_INFO.ip})`));
  }

  function updateStatus(sel = []) {
    const tot = lv.rows.length;
    statBar.textContent = sel.length ? `${sel.length} selected (${tot} items)` : `${tot} item${tot === 1 ? '' : 's'} — Free space: ${fmtSize(TOTAL_DISK - diskUsed())}`;
  }

  function navTo(p, fromHist) {
    let next = p;
    if (!next.startsWith('trash://') && !next.startsWith('smb://')) next = normPath(next, home, c.user);
    if (!fromHist && next !== curPath) {
      st.hist = st.hist.slice(0, st.hi + 1);
      st.hist.push(next); st.hi = st.hist.length - 1;
    }
    curPath = next;
    st.search = ''; searchInp.value = '';
    draw();
  }

  function draw() {
    backBtn.disabled = st.hi <= 0;
    fwdBtn.disabled = st.hi >= st.hist.length - 1;
    upBtn.disabled = curPath === '/' || curPath.startsWith('trash:') || curPath === 'smb://' + NAS_INFO.ip;
    win.setTitle((curPath === home ? 'Home' : baseName(curPath) || curPath) + ' — Files');
    drawSide(); drawPath();

    const tok = curToken();
    const q = lc(st.search);
    let rows = [];
    if (curPath === 'trash://') {
      for (const n of trashItems(c.user)) {
        rows.push({ key: 'trash:' + n.n, name: n.n, node: n, path: trashBase(c.user) + '/files/' + n.n, sizeNum: fileSize(n), modeStr: modeStr(n), owner: ownerName(n.uid), mtNum: n.mt || Date.now() });
      }
    } else if (curPath.startsWith('smb://')) {
      if (!nasReachable()) { errBox('Could not reach Office NAS (192.168.1.30). Check network configuration.', win, 'Network Error'); rows = []; }
      else {
        const rest = curPath.replace(/^smb:\/\/[^/]+\/?/, '');
        if (!rest) {
          rows = NAS_SHARES.filter(s => !s.hidden && !s.ipc).map(s => ({ key: 'share:' + s.name, name: s.name, icon: 'folder', shareOpen: true, node: { t: 'd', c: {} }, sizeNum: 0, modeStr: s.ro ? 'r-- (SMB)' : 'rw- (SMB)', owner: 'nas.lan', mtNum: ST.installedAt }));
        } else {
          const [shareName, ...sub] = rest.split('/').filter(Boolean);
          const root = NAS_TREE[shareName];
          if (root) {
            let cur = root;
            for (const part of sub) if (cur && cur.t === 'd') cur = cur.c[part];
            if (cur && cur.t === 'd') {
              for (const n of Object.values(cur.c)) rows.push({ key: n.n, name: n.n, node: n, path: curPath + '/' + n.n, sizeNum: fileSize(n), modeStr: n.t === 'd' ? 'drwxr-xr-x' : '-rw-r--r--', owner: 'nas', mtNum: n.mt || ST.installedAt });
            }
          }
        }
      }
    } else {
      try {
        const list = fsList(curPath, tok, st.hidden);
        for (const n of list) {
          const p = joinPath(curPath, n.n);
          rows.push({ key: p, name: n.n, node: n, path: p, sizeNum: fileSize(n), modeStr: modeStr(n), owner: `${ownerName(n.uid)}:${groupName(n.gid)}`, mtNum: n.mt || SYS_DATE });
        }
      } catch (e) {
        errBox(e.message, win, 'Files');
      }
    }
    if (q) rows = rows.filter(r => lc(r.name).includes(q));
    lv.setRows(rows);
    updateStatus([]);
  }

  function itemContext(r, e, sel) {
    const tok = curToken();
    if (curPath === 'trash://') {
      return contextMenu(e.clientX, e.clientY, [
        { label: 'Restore from Trash', icon: 'fwd', action: () => { try { fsRestoreTrash(r.name, tok); draw(); } catch (err) { errBox(err.message, win); } } },
        { label: 'Empty Trash', icon: 'trash', action: () => { fsEmptyTrash(tok); draw(); } },
      ]);
    }
    if (curPath.startsWith('smb://')) return;
    const paths = (sel.length ? sel : [r]).map(x => x.path);
    contextMenu(e.clientX, e.clientY, [
      { label: 'Open', bold: true, action: () => r.node.t === 'd' ? navTo(r.path) : xdgOpen(r.path) },
      r.node.t !== 'd' ? { label: 'Open in Text Editor', icon: 'editor', action: () => launchApp('editor', { args: r.path }) } : null,
      r.node.t === 'd' ? { label: 'Open in Terminal', icon: 'terminal', action: () => launchApp('terminal', { cwd: r.path }) } : null,
      { sep: 1 },
      { label: 'Copy', icon: 'file', action: () => { RT.clip = { mode: 'copy', paths }; } },
      { label: 'Cut', icon: 'file', action: () => { RT.clip = { mode: 'cut', paths }; } },
      { label: 'Rename...', action: async () => { const nm = await promptBox({ title: 'Rename', label: 'New name:', value: r.name, parent: win }); if (nm && nm !== r.name) { try { fsMv(r.path, joinPath(parentPath(r.path), nm), tok); draw(); } catch (err) { errBox(err.message, win); } } } },
      { label: 'Move to Trash', icon: 'trash', action: () => { try { for (const p of paths) fsTrash(p, tok); draw(); } catch (err) { errBox(err.message, win); } } },
      { sep: 1 },
      { label: 'Properties', icon: 'info', action: () => openFileProps(r.path, win, draw) },
    ]);
  }

  function bgContext(e) {
    if (curPath.startsWith('trash:') || curPath.startsWith('smb:')) return;
    const tok = curToken();
    contextMenu(e.clientX, e.clientY, [
      { label: 'New Folder...', icon: 'folder', action: async () => { const nm = await promptBox({ title: 'New Folder', label: 'Folder name:', value: 'New Folder', parent: win }); if (nm) { try { fsMkdir(joinPath(curPath, nm), tok); draw(); } catch (err) { errBox(err.message, win); } } } },
      { label: 'New File...', icon: 'txt', action: async () => { const nm = await promptBox({ title: 'New Document', label: 'File name:', value: 'notes.txt', parent: win }); if (nm) { try { fsWrite(joinPath(curPath, nm), '', tok); draw(); } catch (err) { errBox(err.message, win); } } } },
      RT.clip ? { label: `Paste (${RT.clip.paths.length})`, action: () => { try { for (const s of RT.clip.paths) { if (RT.clip.mode === 'copy') fsCp(s, curPath, tok, { recursive: true }); else fsMv(s, joinPath(curPath, baseName(s)), tok); } if (RT.clip.mode === 'cut') RT.clip = null; draw(); } catch (err) { errBox(err.message, win); } } } : null,
      { sep: 1 },
      { label: 'Open in Terminal', icon: 'terminal', action: () => launchApp('terminal', { cwd: curPath }) },
      { label: 'Show Hidden Files', check: st.hidden, action: () => { st.hidden = !st.hidden; ST.cfg.hiddenFiles = st.hidden; draw(); } },
    ]);
  }

  searchInp.addEventListener('input', () => { st.search = searchInp.value; draw(); });
  win.el.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && lc(e.key) === 'l') { e.preventDefault(); enterPathEdit(); }
    if ((e.ctrlKey || e.metaKey) && lc(e.key) === 'h') { e.preventDefault(); st.hidden = !st.hidden; draw(); }
  });
  win.on('fs', draw);
  win.on('usb', draw);
  draw();
  return win;
}

function openFileProps(path, parent, onChange) {
  const w = walk(path, false);
  if (!w) return;
  const n = w.node;
  dialogWin({ title: `${n.n} Properties`, parent, w: 460, h: 390, icon: fileIcon(n),
    build(win, done) {
      let curHash = '';
      const t = tabs([
        { label: 'Basic', render(p) {
          const hashOut = h('div', { class: 'mono small selectable', style: { wordBreak: 'break-all', marginTop: '4px' } }, curHash || 'Click "Compute SHA-256" to verify integrity.');
          p.appendChild(h('div', { style: { padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' } },
            h('div', { class: 'kv' },
              'Name:', n.n,
              'Type:', n.t === 'd' ? 'Folder (inode/directory)' : n.t === 'l' ? `Symbolic link -> ${n.target}` : 'File',
              'Location:', parentPath(w.abs),
              'Size:', n.t === 'd' ? `${Object.keys(n.c).length} items` : `${fmtSize(fileSize(n))} (${fmtNum(fileSize(n))} bytes)`,
              'Modified:', fmtDT(n.mt || SYS_DATE, 'iso_sec')),
            n.t !== 'd' ? h('div', null,
              h('button', { class: 'btn sm', onclick: () => { try { curHash = hashFile(w.abs, curToken(), 'SHA256'); hashOut.textContent = curHash; } catch (e) { hashOut.textContent = e.message; } } }, 'Compute SHA-256'),
              hashOut) : null));
        } },
        { label: 'Permissions', render(p) {
          const box = h('div', { style: { padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' } });
          const m = n.mode !== undefined ? n.mode : 0o644;
          const mkPerm = (shift) => selectEl([['0', 'None (---)'], ['4', 'Read-only (r--)'], ['6', 'Read and write (rw-)'], ['5', 'Read & execute (r-x)'], ['7', 'Read, write & execute (rwx)']], String((m >> shift) & 7), v => applyMode((n.mode & ~(7 << shift)) | (+v << shift)));
          const uSel = mkPerm(6), gSel = mkPerm(3), oSel = mkPerm(0);
          const execCb = h('input', { type: 'checkbox', checked: !!(m & 0o111) });
          const modeLbl = h('span', { class: 'mono' }, `0${(m & 0o7777).toString(8)} (${modeStr(n)})`);
          async function applyMode(newMode) {
            try {
              fsChmod(w.abs, newMode, curToken());
            } catch (e) {
              const ok = await withRoot(tok => fsChmod(w.abs, newMode, tok), win, `Change permissions on ${w.abs}`);
              if (!ok) return;
            }
            modeLbl.textContent = `0${(n.mode & 0o7777).toString(8)} (${modeStr(n)})`;
            execCb.checked = !!(n.mode & 0o111);
            if (onChange) onChange();
          }
          execCb.addEventListener('change', () => {
            const nm = execCb.checked ? (n.mode | 0o111) : (n.mode & ~0o111);
            applyMode(nm);
          });
          box.append(
            h('div', { class: 'perm-grid' },
              'Owner:', `${ownerName(n.uid)} (uid ${n.uid})`,
              'Access:', uSel,
              'Group:', `${groupName(n.gid)} (gid ${n.gid})`,
              'Access:', gSel,
              'Others:', oSel,
              'Octal / Mode:', modeLbl),
            n.t === 'f' ? h('label', { class: 'row' }, execCb, 'Allow executing file as program (+x)') : null);
          p.appendChild(box);
        } },
      ]);
      win.body.append(t.el, h('div', { style: { padding: '10px 16px', display: 'flex', justifyContent: 'flex-end', borderTop: '1px solid var(--line)' } }, h('button', { class: 'btn primary', onclick: () => done(true) }, 'Close')));
    } });
}
