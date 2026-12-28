// ---------- File Explorer ----------
const HIDE_EXT = ['txt', 'exe', 'jpg', 'png', 'pdf', 'pptx', 'iso', 'log', 'ini', 'dll', 'sys', 'msc', 'cpl', 'bat', 'cmd', 'zip', 'ttf', 'xml', 'csv', 'ps1', 'tmp', 'evtx', 'dat'];
function displayName(n) {
  if (n.d) return n.n;
  const e = extOf(n.n);
  if (e === 'lnk') return n.n.slice(0, -4);
  if (!ST.cfg.xp.ext && HIDE_EXT.includes(e)) return n.n.slice(0, -(e.length + 1));
  return n.n;
}
function lnkIcon(n) {
  if (n.icon) return n.icon;
  if (n.appId && APPS[n.appId]) return APPS[n.appId].icon;
  const t = n.lnk && getNode(n.lnk);
  if (t) {
    if (t.d) return 'folder';
    const aid = typeof appIdForPath === 'function' ? appIdForPath(n.lnk) : null;
    if (aid && APPS[aid]) return APPS[aid].icon;
    return fileIcon(t);
  }
  return 'lnk';
}
const userDir = sub => 'C:\\Users\\' + RT.session.user + (sub ? '\\' + sub : '');
const QUICK = () => [['Desktop', 'Desktop'], ['Downloads', 'Downloads'], ['Documents', 'Documents'], ['Pictures', 'Pictures'], ['Music', 'Music'], ['Videos', 'Videos']].map(([n, s]) => ({ name: n, path: userDir(s) }));
// run an operation, asking for admin permission (UAC) when Windows would
async function withAdmin(fn, parent, what) {
  try { return fn(curToken()); } catch (e) {
    if (e.code !== 'EACCES' && !(e instanceof RegError && /denied/.test(e.message)) && e.message !== 'Access is denied.') throw e;
    if (!isAdmin(RT.session.user)) throw e;
    const ok = await msgBox({ title: what || 'Access Denied', text: 'You\'ll need to provide administrator permission to do this.', icon: 'shieldsm', parent, buttons: ['Continue', 'Cancel'] });
    if (ok !== 'Continue') return undefined;
    const r = await uacPrompt({ app: 'File Operation', icon: 'explorer', path: 'C:\\Windows\\explorer.exe' });
    if (!r) return undefined;
    return fn(makeToken(r.user, true));
  }
}
function fileContextItems(paths, o = {}) {
  const one = paths.length === 1 ? getNode(paths[0]) : null;
  const ext = one ? extOf(one.n) : '';
  const appId = one ? ((one.appId && APPS[one.appId]) ? one.appId : (typeof appIdForPath === 'function' ? appIdForPath(one.lnk || paths[0]) : null)) : null;
  const items = [{ label: 'Open', bold: true, action: () => paths.length === 1 && o.open ? o.open(paths[0]) : paths.forEach(p => openPath(p)) }];
  if (one && !one.d && ext === 'zip') {
    items.push({ label: 'Extract All...', icon: 'folderopen', action: () => extractWizard(paths[0], o.win) });
    if (progOk({ prog: '7zip' })) items.push({ label: 'Open with 7-Zip', icon: 'sevenzip', action: () => launchApp('7zip', { args: paths[0] }) });
  }
  if (one && !one.d && ext === 'exe') items.push({ label: 'Run as administrator', icon: 'shieldsm', action: () => launchExe(paths[0], '', { elevated: true }) });
  if (one && !one.d && ext !== 'exe' && ext !== 'lnk' && ext !== 'zip') {
    items.push({ label: 'Open with Notepad', icon: 'notepad', action: () => launchApp('notepad', { args: paths[0] }) });
    if (progOk({ prog: 'npp' })) items.push({ label: 'Edit with Notepad++', icon: 'npp', action: () => launchApp('npp', { args: paths[0] }) });
  }
  if (one && one.lnk) items.push({ label: 'Open file location', icon: 'folder', action: () => openExplorer(parentPath(one.lnk), baseName(one.lnk)) });
  if (appId && typeof togglePinTaskbar === 'function') {
    items.push({ label: isPinnedToTaskbar(appId) ? 'Unpin from taskbar' : 'Pin to taskbar', icon: isPinnedToTaskbar(appId) ? 'unpin' : 'pin', action: () => togglePinTaskbar(appId) });
  }
  if (one && typeof deskDir === 'function' && lc(parentPath(paths[0])) !== lc(deskDir())) {
    items.push({ label: 'Send to Desktop (create shortcut)', icon: 'lnk', action: () => appId ? createDesktopShortcut(appId) : createFileDesktopShortcut(paths[0]) });
  }
  items.push({ sep: 1 },
    { label: 'Copy as path', icon: 'copy', action: () => { copyText(paths.map(p => `"${p}"`).join('\r\n')); toast({ app: 'File Explorer', icon: 'explorer', title: 'Path Copied', text: paths[0] }); } },
    one && !one.d ? { label: 'Calculate SHA-256', icon: 'chip', action: () => showFileHashDialog(paths[0], o.win) } : null,
    { label: 'Compress to ZIP file', icon: 'zip', action: () => compressPathsUI(paths, o.win) },
    { sep: 1 },
    { label: 'Cut', icon: 'cut', action: () => { RT.clip = { paths, cut: true }; } },
    { label: 'Copy', icon: 'copy', action: () => { RT.clip = { paths, cut: false }; } });
  if (one && one.d && RT.clip) items.push({ label: 'Paste', icon: 'paste', action: () => pasteInto(paths[0], o.win) });
  items.push({ label: 'Rename', icon: 'rename', disabled: !one || !o.onRename, action: () => o.onRename && o.onRename() },
    { label: 'Delete', icon: 'del', action: () => deletePaths(paths, o.win) },
    { sep: 1 },
    { label: 'Create shortcut', icon: 'lnk', disabled: !one, action: () => makeShortcut(parentPath(paths[0]), paths[0], o.win) },
    { label: 'Properties', icon: 'props', disabled: !one, action: () => showProps(paths[0], o.win) });
  return items;
}
function newItems(dir, win) {
  return [
    { label: 'Folder', icon: 'folder', action: () => withAdmin(tok => { const nm = uniqueName(getNode(dir), 'New folder'); fsMkdir(joinPath(dir, nm), tok); }, win, 'Destination Folder Access Denied').catch(e => errBox(e.message, win)) },
    { label: 'Shortcut', icon: 'lnk', action: () => makeShortcut(dir, null, win) },
    { label: 'Text Document', icon: 'txt', action: () => withAdmin(tok => { const nm = uniqueName(getNode(dir), 'New Text Document.txt'); fsWrite(joinPath(dir, nm), '', tok); }, win, 'Destination Folder Access Denied').catch(e => errBox(e.message, win)) },
  ];
}
async function makeShortcut(dir, target, win) {
  if (!target) {
    target = await promptBox({ title: 'Create Shortcut', label: 'Type the location of the item (for example C:\\Windows\\notepad.exe):', parent: win, w: 460 });
    if (!target) return;
  }
  const t = splitCmd(target);
  const full = resolveExe(t.exe, RT.session.user) || (getNode(normPath(t.exe)) ? normPath(t.exe) : null);
  if (!full) return errBox(`The file ${t.exe} cannot be found.`, win, 'Create Shortcut');
  const nm = await promptBox({ title: 'Create Shortcut', label: 'Type a name for this shortcut:', value: baseName(full).replace(/\.[^.]+$/, ''), parent: win });
  if (!nm) return;
  try {
    await withAdmin(tok => {
      need(dir, tok, A.W);
      const d = getNode(dir), name = uniqueName(d, nm + '.lnk');
      d.c[lc(name)] = { n: name, lnk: full, args: t.args || '', s: 1426, ct: Date.now(), mt: Date.now() };
      fsChanged();
    }, win, 'Destination Folder Access Denied');
  } catch (e) { errBox(e.message, win); }
}
async function deletePaths(paths, win) {
  if (!paths.length) return;
  const w = walk(paths[0]);
  const usb = w && w.drive.kind === 'usb';
  const what = paths.length === 1 ? `this ${getNode(paths[0]).d ? 'folder' : 'file'}` : `these ${paths.length} items`;
  const ok = await confirmBox(usb ? `Are you sure you want to permanently delete ${what}?` : `Are you sure you want to move ${what} to the Recycle Bin?`, win, paths.length === 1 ? 'Delete File' : 'Delete Multiple Items');
  if (!ok) return;
  for (const p of paths) {
    try { await withAdmin(tok => fsDelete(p, tok, { toBin: true }), win, 'File Access Denied'); }
    catch (e) { await errBox(e.code === 'EBUSY' ? `The action can't be completed because the file is open in another program.\n\n${baseName(p)}` : e.code === 'EACCES' ? `You need permission to perform this action.\n\n${baseName(p)}` : e.message, win, 'File In Use'); }
  }
  renderDesktopIcons();
}
async function pasteInto(dir, win) {
  const c = RT.clip;
  if (!c) return;
  for (const p of c.paths) {
    try { await withAdmin(tok => fsCopy(p, dir, tok, c.cut), win, 'Destination Folder Access Denied'); }
    catch (e) { await errBox(e.message, win, e.code === 'E2BIG' ? 'File Too Large' : 'Error'); }
  }
  if (c.cut) RT.clip = null;
}
function emptyBin() {
  confirmBox(`Are you sure you want to permanently delete ${ST.bin.length === 1 ? 'this item' : 'these ' + ST.bin.length + ' items'}?`, null, 'Delete Multiple Items').then(ok => { if (ok) { ST.bin = []; fsChanged(); } });
}
function restoreFromBin(item) {
  const dir = parentPath(item.from);
  const d = getNode(dir);
  if (!d) return errBox('The folder ' + dir + ' no longer exists.');
  item.node.n = uniqueName(d, item.node.n);
  d.c[lc(item.node.n)] = item.node;
  ST.bin = ST.bin.filter(x => x !== item);
  fsChanged();
}

const XP_KIND_MAP = {
  image: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg'],
  doc: ['txt', 'md', 'pdf', 'pptx', 'csv', 'xml', 'html', 'htm', 'ini'],
  code: ['js', 'ps1', 'bat', 'cmd', 'reg', 'inf', 'json', 'css'],
  archive: ['zip', '7z', 'rar', 'tar', 'gz'],
  log: ['log', 'evtx', 'etl', 'pcap', 'pktlog'],
  network: ['pkt', 'pktlab', 'pcap', 'pktlog'],
};

function xpParseSearchQuery(raw) {
  const s = String(raw || '').trim();
  const q = { raw: s, terms: [], exts: [], kinds: [], sizes: [], contents: [] };
  if (!s) return q;
  const toks = [];
  const re = /([a-z]+:)?(?:"([^"]*)"|'([^']*)')|(\S+)/gi;
  let m;
  while ((m = re.exec(s))) {
    if (m[4] !== undefined) toks.push(m[4]);
    else toks.push((m[1] || '') + (m[2] !== undefined ? m[2] : (m[3] || '')));
  }

  for (const tok of toks) {
    const low = lc(tok);
    if (low.startsWith('ext:') && tok.length > 4) {
      tok.slice(4).split(',').map(x => lc(x.replace(/^\./, '').trim())).filter(Boolean).forEach(x => q.exts.push(x));
    } else if (low.startsWith('kind:') && tok.length > 5) {
      q.kinds.push(lc(tok.slice(5)));
    } else if (low.startsWith('content:') && tok.length > 8) {
      q.contents.push(lc(tok.slice(8)));
    } else if (low.startsWith('size:') && tok.length > 5) {
      const sm = tok.slice(5).match(/^(>=|<=|>|<|=)?\s*(\d+(?:\.\d+)?)\s*(b|kb|mb|gb)?$/i);
      if (sm) {
        const mult = { '': 1, b: 1, kb: 1024, mb: 1048576, gb: 1073741824 }[lc(sm[3] || '')] || 1;
        q.sizes.push({ op: sm[1] || '=', bytes: parseFloat(sm[2]) * mult });
      }
    } else if (/[*?]/.test(tok)) {
      const escRe = tok.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
      q.terms.push({ wild: new RegExp('^' + escRe + '$', 'i'), text: low });
    } else {
      q.terms.push({ sub: low });
    }
  }
  return q;
}

function xpMatchSearchNode(node, q) {
  if (!node) return false;
  const real = lc(node.n || '');
  const disp = lc(displayName(node) || node.n || '');
  const ext = extOf(node.n || '');
  for (const ex of q.exts) { if (node.d || ext !== ex) return false; }
  for (const kd of q.kinds) {
    if (kd === 'folder' || kd === 'folders') { if (!node.d) return false; continue; }
    const list = XP_KIND_MAP[kd];
    if (list && (node.d || !list.includes(ext))) return false;
  }
  for (const sz of q.sizes) {
    if (node.d) return false;
    const fz = fileSize(node);
    if (sz.op === '>' && !(fz > sz.bytes)) return false;
    if (sz.op === '>=' && !(fz >= sz.bytes)) return false;
    if (sz.op === '<' && !(fz < sz.bytes)) return false;
    if (sz.op === '<=' && !(fz <= sz.bytes)) return false;
    if (sz.op === '=' && fz !== sz.bytes) return false;
  }
  for (const txt of q.contents) {
    if (node.d || node.text == null || !lc(node.text).includes(txt)) return false;
  }
  for (const t of q.terms) {
    if (t.wild) {
      if (!t.wild.test(node.n || '') && !t.wild.test(displayName(node) || '')) return false;
    } else if (t.sub) {
      if (!real.includes(t.sub) && !disp.includes(t.sub)) return false;
    }
  }
  return true;
}

function xpCollectSearchRows(basePath, q, tok, showHidden, recursive, openFn) {
  const out = [];
  const cap = 400;
  const makeRow = (n, fullPath, dirPath) => ({
    name: displayName(n),
    path: fullPath,
    folder: dirPath,
    node: n,
    icon: (n.lnk || n.appId) ? lnkIcon(n) : fileIcon(n),
    type: (n.lnk || n.appId) ? 'Shortcut' : fileType(n),
    size: n.d ? null : fileSize(n),
    date: n.mt,
    open: () => openFn(fullPath),
  });

  if (basePath === 'Recycle Bin') {
    for (const b of (ST.bin || [])) {
      if (xpMatchSearchNode(b.node, q)) {
        out.push({ name: displayName(b.node), path: 'bin:' + b.at + b.from, icon: b.node.d ? 'folder' : fileIcon(b.node), type: fileType(b.node), size: b.node.d ? null : fileSize(b.node), date: b.at, bin: b, open: () => showProps(null, null, b) });
      }
      if (out.length >= cap) break;
    }
    return out;
  }

  let roots = [];
  if (basePath === 'This PC' || basePath === 'Home') {
    roots = drives().map(d => d.letter + ':\\');
    recursive = true;
  } else if (/^\\\\[^\\]+$/.test(basePath)) {
    for (const s of hostShares(basePath.slice(2)).filter(x => !x.name.endsWith('$'))) {
      const sp = basePath + '\\' + s.name;
      if (xpMatchSearchNode({ n: s.name, d: true }, q)) out.push({ name: s.name, path: sp, icon: 'folder', type: 'Share', date: null, open: () => openFn(sp) });
      if (recursive) roots.push(sp);
    }
  } else {
    roots = [basePath];
  }

  function scan(dirPath) {
    if (out.length >= cap) return;
    let kids;
    try { kids = fsList(dirPath, tok, showHidden); } catch (e) { return; }
    for (const n of kids) {
      if (out.length >= cap) break;
      const fp = joinPath(dirPath, n.n);
      if (xpMatchSearchNode(n, q)) out.push(makeRow(n, fp, dirPath));
      if (recursive && n.d) scan(fp);
    }
  }
  for (const r of roots) scan(r);
  return out;
}

function searchFiles(rawQuery, limit = 16) {
  if (!RT.session) return [];
  const q = xpParseSearchQuery(rawQuery);
  if (!q.raw) return [];
  const tok = curToken();
  const showHidden = !!(ST.cfg.xp && ST.cfg.xp.hidden);
  const seen = new Set();
  const out = [];
  const addFrom = base => {
    for (const r of xpCollectSearchRows(base, q, tok, showHidden, true, p => openPath(p))) {
      const k = lc(r.path);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({
        id: null,
        isFile: true,
        name: r.node.n,
        icon: r.icon,
        type: r.type,
        sub: r.folder,
        path: r.path,
        folder: r.folder,
        size: r.size,
        node: r.node,
        run: () => openPath(r.path),
      });
      if (out.length >= limit) break;
    }
  };
  addFrom(userDir(''));
  if (out.length < limit) addFrom('This PC');
  return out;
}

function showFileHashDialog(path, parent) {
  const n = getNode(path);
  if (!n || n.d) return;
  let h256 = '-', h1 = '-', hm5 = '-';
  try {
    h256 = hashFile(path, curToken(), 'SHA256');
    h1 = hashFile(path, curToken(), 'SHA1');
    hm5 = hashFile(path, curToken(), 'MD5');
  } catch (e) { return errBox(e.message, parent, 'Hash Error'); }
  dialogWin({ title: `File Hashes — ${baseName(path)}`, icon: 'chip', parent, w: 580, h: 270, build(dw, done) {
    const mkRow = (lbl, val) => h('div', { class: 'row', style: { gap: '8px' } },
      h('span', { style: { width: '64px', fontWeight: '600' } }, lbl),
      h('input', { value: val, readonly: 'readonly', class: 'mono', style: { flex: '1', fontSize: '12px' } }),
      h('button', { class: 'btn sm', onclick: () => { copyText(val); toast({ app: 'File Explorer', icon: 'chip', title: `${lbl} Copied`, text: val.slice(0, 28) + '...' }); } }, 'Copy'));
    dw.body.appendChild(h('div', { class: 'dlg' },
      h('div', { class: 'small muted' }, `${path} (${fmtBytesLong(fileSize(n))})`),
      mkRow('SHA-256', h256),
      mkRow('SHA-1', h1),
      mkRow('MD5', hm5),
      h('div', { style: { flex: '1' } }),
      h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: () => done(true) }, 'Close'))));
  } });
}

function importHostFilesToDir(dirPath, fileList, win) {
  if (!fileList || !fileList.length || !RT.session) return;
  const targetDir = (dirPath && !['Home', 'This PC', 'Recycle Bin'].includes(dirPath) && !/^\\\\[^\\]+$/.test(dirPath))
    ? normPath(dirPath, userDir()) : userDir('Documents');
  const w = walk(targetDir);
  if (!w || !w.node.d) { errBox(`Cannot import into "${targetDir}".`, win, 'Import'); return; }
  const tok = curToken();
  try { need(targetDir, tok, A.W); } catch (e) { errBox(e.message, win, 'Destination Folder Access Denied'); return; }

  const files = Array.from(fileList);
  let imported = 0;
  const total = files.length;
  const finishOne = () => {
    imported++;
    fsChanged();
    if (imported === total) {
      toast({ app: 'File Explorer', icon: 'explorer', title: 'Imported from PC', text: `${total} file${total === 1 ? '' : 's'} added to ${targetDir}` });
    }
  };

  for (const file of files) {
    const cleanName = (file.name || 'imported.bin').replace(/[\\/:*?"<>|]/g, '_');
    const name = uniqueName(w.node, cleanName);
    const destPath = joinPath(targetDir, name);
    const e = extOf(name);
    const isImg = /^image\//i.test(file.type || '') || ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg'].includes(e);
    const isTxt = /^text\//i.test(file.type || '') || ['txt', 'log', 'ini', 'xml', 'csv', 'ps1', 'reg', 'inf', 'md', 'json', 'js', 'css', 'html', 'htm', 'bat', 'cmd'].includes(e);
    const reader = new FileReader();
    reader.onload = () => {
      if (isTxt) {
        try { fsWrite(destPath, String(reader.result || ''), tok); } catch (er) { errBox(er.message, win); }
      } else {
        const dataUrl = String(reader.result || '');
        const now = Date.now();
        const extra = { ct: now, mt: now };
        if (isImg) {
          extra.imgData = dataUrl;
          if (typeof photosInspectDataUrl === 'function') extra.imgMeta = photosInspectDataUrl(dataUrl, name);
        } else {
          extra.binData = dataUrl;
        }
        w.node.c[lc(name)] = F(name, file.size || Math.round(dataUrl.length * 0.75), extra);
        touch(w.node);
        if (typeof sysmonFileCreate === 'function') sysmonFileCreate(destPath);
      }
      finishOne();
    };
    if (isTxt) reader.readAsText(file);
    else reader.readAsDataURL(file);
  }
}

function openExplorer(path, selectName, opts) {
  if (!RT.session) return;
  if (!procByPid(RT.explorerPid)) { startExplorerProc(RT.session.user); showDesktop(); }
  const win = openWin({ title: 'File Explorer', icon: 'explorer', app: 'explorer', proc: RT.explorerPid, w: 940, h: 580 });
  const tabsList = [];
  let activeTabId = null;
  let tabSeq = 0;
  const st = { path: null, hist: [], fwd: [], tok: curToken(), filter: '', recursive: true, view: (ST.cfg.xp && ST.cfg.xp.view) || 'details', pane: (ST.cfg.xp && ST.cfg.xp.pane) || '' };
  win.user = RT.session.user;

  const hostView = p => /^\\\\[^\\]+$/.test(p);
  const special = p => ['Home', 'This PC', 'Recycle Bin'].includes(p) || hostView(p);
  const tabLabel = p => !p ? 'Home' : hostView(p) ? p.slice(2) : special(p) ? p : (splitPath(p).parts.length || splitPath(p).drive.length > 1 ? baseName(p) : `${driveOf(splitPath(p).drive) ? driveOf(splitPath(p).drive).label : 'Drive'} (${splitPath(p).drive}:)`);
  const curTab = () => tabsList.find(t => t.id === activeTabId) || tabsList[0];

  function syncTabOut() {
    const t = curTab();
    if (!t) return;
    t.path = st.path; t.hist = st.hist; t.fwd = st.fwd; t.filter = st.filter; t.recursive = st.recursive;
  }
  function syncTabIn(t) {
    activeTabId = t.id;
    st.path = t.path; st.hist = t.hist; st.fwd = t.fwd; st.filter = t.filter; st.recursive = t.recursive;
    srch.value = st.filter || '';
    srchClr.classList.toggle('hidden', !st.filter);
    win.setTitle(tabLabel(st.path));
    draw();
  }
  function addTab(initPath, switchTo = true) {
    syncTabOut();
    const t = { id: ++tabSeq, path: initPath || 'Home', hist: [], fwd: [], filter: '', recursive: true };
    tabsList.push(t);
    if (switchTo) {
      activeTabId = t.id;
      st.path = null; st.hist = t.hist; st.fwd = t.fwd; st.filter = ''; st.recursive = true;
      srch.value = ''; srchClr.classList.add('hidden');
      go(t.path, true);
    } else renderTabBar();
    return t;
  }
  function closeTab(id) {
    if (tabsList.length <= 1) { win.close(); return; }
    const idx = tabsList.findIndex(t => t.id === id);
    if (idx < 0) return;
    tabsList.splice(idx, 1);
    if (activeTabId === id) {
      const next = tabsList[Math.min(idx, tabsList.length - 1)];
      syncTabIn(next);
    } else renderTabBar();
  }

  const tabBar = h('div', { class: 'xp-tabs' });
  const backB = h('button', { class: 'nb', title: 'Back', onclick: () => { if (st.hist.length) { st.fwd.push(st.path); go(st.hist.pop(), true); } } }, icon('back'));
  const fwdB = h('button', { class: 'nb', title: 'Forward', onclick: () => { if (st.fwd.length) { st.hist.push(st.path); go(st.fwd.pop(), true); } } }, icon('fwd'));
  const upB = h('button', { class: 'nb', title: 'Up', onclick: () => { const p = upOf(st.path); if (p) go(p); } }, icon('up'));
  const addr = h('div', { class: 'addr' });
  const srch = h('input', { placeholder: 'Search (*.txt, ext:, size:, content:)' });
  const srchClr = h('button', { class: 'xp-srch-clr hidden', type: 'button', title: 'Clear search', onclick: () => { srch.value = ''; st.filter = ''; srchClr.classList.add('hidden'); syncTabOut(); draw(); } }, '×');
  srch.addEventListener('input', () => { st.filter = srch.value.trim(); srchClr.classList.toggle('hidden', !st.filter); syncTabOut(); draw(); });
  const srchInfoBar = h('div', { class: 'xp-srch-bar hidden' });
  const cmdbar = h('div', { class: 'cmdbar' });
  const side = h('div', { class: 'side' });
  const content = h('div', { class: 'content' });
  const gridEl = h('div', { class: 'xp-grid', tabindex: 0, style: { display: 'none' } });
  const pvPane = h('div', { class: 'xp-preview', style: { display: 'none' } });
  const status = h('div', { class: 'statusbar' });
  const xpWrap = h('div', { class: 'xp', tabindex: -1 },
    tabBar,
    h('div', { class: 'nav' }, backB, fwdB, upB, h('button', { class: 'nb', title: 'Refresh', onclick: () => draw() }, icon('refresh')), addr, h('div', { class: 'srch' }, icon('search'), srch, srchClr)),
    srchInfoBar,
    cmdbar,
    h('div', { class: 'main' }, side, makeSplitter(side, { min: 120, max: 460, def: 200 }), content, pvPane),
    status);
  win.body.appendChild(xpWrap);

  const lv = listView({
    multi: true, sortKey: 'name', keyOf: r => r.path || r.name,
    columns: [
      { key: 'name', label: 'Name', w: 290, sort: r => (r.node && r.node.d ? '0' : '1') + lc(r.name) },
      { key: 'date', label: 'Date modified', w: 150, fmt: r => r.date ? fmtDT(r.date, 'xp') : '', sort: r => r.date || 0 },
      { key: 'type', label: 'Type', w: 150 },
      { key: 'size', label: 'Size', w: 90, align: 'r', fmt: r => r.size == null ? '' : fmtKB(r.size), sort: r => r.size || 0 },
    ],
    iconOf: r => r.icon,
    nameClass: r => r.node ? ['fname', r.node.comp ? 'comp' : '', r.node.enc ? 'enc' : '', /h/.test(r.node.a || '') ? 'hid' : ''].join(' ') : '',
    onRowEl: (tr, r) => {
      if (r.node && r.node.d && r.path) tr.__dropTarget = { kind: 'dir', dir: r.path, label: r.name, win };
      else if (r.node && r.node.lnk) {
        const tgt = resolveExe(r.node.lnk, RT.session.user) || normPath(r.node.lnk);
        const tn = tgt ? getNode(tgt) : null;
        if (tn && tn.d) tr.__dropTarget = { kind: 'dir', dir: tgt, label: r.name, win };
      }
    },
    onDragStart: (e, sel) => {
      const ps = sel.filter(x => x.node && x.path).map(x => x.path);
      if (ps.length && typeof startWinFileDrag === 'function') startWinFileDrag(e, ps, { win });
    },
    onOpen: r => r.open(),
    onSelect: () => { drawStatus(); drawCmd(); drawPreview(); },
    onContext: (r, e, sel) => itemMenu(e, sel.length ? sel : [r]),
    onBgContext: e => bgMenu(e),
    onDelete: sel => { if (sel[0] && sel[0].path) deletePaths(sel.map(x => x.path), win); },
    onRename: r => rename(r),
    empty: 'No items match your search or this folder is empty.',
  });
  content.append(lv.el, gridEl);
  content.__dropTarget = () => st.path === 'Recycle Bin'
    ? { kind: 'bin', label: 'Recycle Bin', win }
    : (!special(st.path) && st.path ? { kind: 'dir', dir: st.path, label: baseName(st.path) || st.path, win } : null);
  win.__dropTarget = () => content.__dropTarget();

  // Host OS file drag & drop onto Explorer window
  content.addEventListener('dragover', e => {
    if (e.dataTransfer && e.dataTransfer.types && Array.from(e.dataTransfer.types).includes('Files')) {
      e.preventDefault();
      content.classList.add('drop-over');
    }
  });
  content.addEventListener('dragleave', () => content.classList.remove('drop-over'));
  content.addEventListener('drop', e => {
    content.classList.remove('drop-over');
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
      e.preventDefault();
      e.stopPropagation();
      importHostFilesToDir(st.path, e.dataTransfer.files, win);
    }
  });

  // Explorer tabs keyboard shortcuts
  xpWrap.addEventListener('keydown', e => {
    if (e.target && e.target.tagName === 'INPUT' && !(e.ctrlKey && ['t', 'w', 'f'].includes(lc(e.key)))) return;
    if (e.ctrlKey && lc(e.key) === 't') { e.preventDefault(); addTab('Home', true); }
    else if (e.ctrlKey && lc(e.key) === 'w') { e.preventDefault(); closeTab(activeTabId); }
    else if (e.ctrlKey && lc(e.key) === 'f') { e.preventDefault(); srch.focus(); }
    else if (e.ctrlKey && e.key === 'Tab' && tabsList.length > 1) {
      e.preventDefault();
      const idx = tabsList.findIndex(t => t.id === activeTabId);
      syncTabOut();
      syncTabIn(tabsList[(idx + 1) % tabsList.length]);
    }
  });

  const upOf = p => hostView(p) ? 'This PC' : special(p) ? (p === 'Home' ? null : 'Home') : (splitPath(p).parts.length ? parentPath(p) : splitPath(p).drive.length > 1 ? BS2 + parseUnc(p).host : 'This PC');
  const netErr = p => errBox(`Windows can't access ${p}\n\nCheck the spelling of the name. Otherwise, there might be a problem with your network.\n\nError code: 0x80070035\nThe network path was not found.`, win, 'Network Error');
  function openHere(p) {
    const n = getNode(p);
    const target = n && n.lnk ? resolveExe(n.lnk, RT.session.user) : null;
    if (n && n.d) go(p);
    else if (target && getNode(target) && getNode(target).d) go(target);
    else openPath(p);
  }
  function renderTabBar() {
    clear(tabBar);
    for (const t of tabsList) {
      const on = t.id === activeTabId;
      const lbl = t.filter ? `Search: ${t.filter}` : tabLabel(t.path);
      const ic = t.filter ? 'search' : (t.path === 'Home' ? 'explorer' : t.path === 'This PC' ? 'thispc' : t.path === 'Recycle Bin' ? 'bin' : 'folder');
      const tel = h('div', {
        class: 'xp-tab' + (on ? ' on' : ''),
        title: t.path || 'Home',
        onclick: () => { if (!on) { syncTabOut(); syncTabIn(t); } },
      },
      icon(ic),
      h('span', { class: 'xp-tab-ttl' }, lbl),
      h('button', { class: 'xp-tab-x', type: 'button', title: 'Close tab (Ctrl+W)', onclick: e => { e.stopPropagation(); closeTab(t.id); } }, '×'));
      if (t.path && !special(t.path)) tel.__dropTarget = { kind: 'dir', dir: t.path, label: tabLabel(t.path), win };
      tabBar.appendChild(tel);
    }
    tabBar.appendChild(h('button', { class: 'xp-tab-add', type: 'button', title: 'New tab (Ctrl+T)', onclick: () => addTab('Home', true) }, '+'));
  }
  function go(p, noHist) {
    if (/^\\\\[^\\]+\\?$/.test(p)) {
      if (uncProblem(p) === 'nohost') { netErr(p); return; }
      p = p.replace(/\\$/, '');
    } else if (/^\\\\/.test(p) && !uncLocal(p)) {
      const pr = uncProblem(p);
      if (pr === 'nohost' || pr === 'noshare') { netErr(p); return; }
      if (pr === 'creds') { netCredDialog(p, win).then(ok => { if (ok) go(p, noHist); }); return; }
    }
    if (!special(p)) p = normPath(p, userDir());
    if (!special(p)) {
      const w = walk(p);
      if (!w) {
        const d = splitPath(p).drive;
        if (!driveOf(d)) { errBox(`${d}:\\ is not accessible.\n\nThe device is not ready.`, win, 'Location is not available'); return; }
        errBox(`Windows can't find '${p}'. Check the spelling and try again.`, win, 'File Explorer'); return;
      }
      if (!w.node.d) { openPath(p); return; }
      if (!canAccess(p, st.tok, A.R)) { denied(p, noHist); return; }
      addTypedPath(p);
    }
    if (st.path && !noHist) { st.hist.push(st.path); st.fwd = []; }
    st.path = p; st.filter = ''; srch.value = ''; srchClr.classList.add('hidden');
    syncTabOut();
    win.setTitle(tabLabel(p));
    draw();
  }
  async function denied(p, noHist) {
    if (!isAdmin(RT.session.user) || st.tok.elevated) { errBox(`${p} is not accessible.\n\nAccess is denied.`, win, 'Location is not available'); return; }
    const r = await msgBox({ title: baseName(p), text: 'You don\'t currently have permission to access this folder.\n\nClick Continue to get access to this folder (an administrator prompt will appear).', icon: 'shieldsm', parent: win, buttons: ['Continue', 'Cancel'] });
    if (r !== 'Continue') return;
    const u = await uacPrompt({ app: 'File Explorer', icon: 'explorer', path: 'C:\\Windows\\explorer.exe' });
    if (!u) return;
    st.tok = makeToken(u.user, true);
    go(p, noHist);
  }
  function rows() {
    const p = st.path;
    if (p === 'Home') return QUICK().map(q => ({ name: q.name, path: q.path, icon: 'folder', type: 'Quick access', node: getNode(q.path), date: (getNode(q.path) || {}).mt, open: () => go(q.path) }));
    if (p === 'This PC') return [];
    // like Windows, hidden shares (C$, ADMIN$, IT$) are not listed: type them in the address bar
    if (hostView(p)) return hostShares(p.slice(2)).filter(s => !s.name.endsWith('$')).map(s => ({ name: s.name, path: p + '\\' + s.name, icon: 'folder', type: 'Share', date: null, open: () => go(p + '\\' + s.name) }));
    if (p === 'Recycle Bin') return ST.bin.map(b => ({ name: displayName(b.node), path: 'bin:' + b.at + b.from, icon: b.node.d ? 'folder' : fileIcon(b.node), type: fileType(b.node), size: b.node.d ? null : fileSize(b.node), date: b.at, bin: b, open: () => showProps(null, win, b) }));
    let list = [];
    try { list = fsList(p, st.tok, ST.cfg.xp.hidden); } catch (e) { return []; }
    return list.map(n => ({ name: displayName(n), path: joinPath(p, n.n), node: n, icon: (n.lnk || n.appId) ? lnkIcon(n) : fileIcon(n), type: (n.lnk || n.appId) ? 'Shortcut' : fileType(n), size: n.d ? null : fileSize(n), date: n.mt, open: () => openHere(joinPath(p, n.n)) }));
  }
  function drawGrid(r) {
    clear(gridEl);
    if (!r.length) { gridEl.appendChild(h('div', { class: 'muted', style: { padding: '20px', width: '100%', textAlign: 'center' } }, 'This folder is empty.')); return; }
    const selKeys = new Set(lv.selected().map(x => x.path || x.name));
    for (const row of r) {
      const k = row.path || row.name;
      const tile = h('div', { class: 'xp-tile' + (selKeys.has(k) ? ' sel' : '') }, icon(row.icon), h('div', { class: 'nm' }, row.name));
      if (row.node && row.node.d && row.path) tile.__dropTarget = { kind: 'dir', dir: row.path, label: row.name, win };
      tile.addEventListener('pointerdown', e => {
        if (e.button === 2 && selKeys.has(k)) return;
        e.stopPropagation();
        lv.select(k);
        $$('.xp-tile', gridEl).forEach((t, idx) => t.classList.toggle('sel', (r[idx].path || r[idx].name) === k));
        drawStatus(); drawCmd(); drawPreview();
        if (e.button === 0 && row.node && row.path && typeof startWinFileDrag === 'function') startWinFileDrag(e, [row.path], { win });
      });
      tile.addEventListener('dblclick', () => row.open());
      tile.addEventListener('contextmenu', e => { e.preventDefault(); e.stopPropagation(); lv.select(k); itemMenu(e, [row]); });
      gridEl.appendChild(tile);
    }
    gridEl.oncontextmenu = e => { if (e.target === gridEl) { e.preventDefault(); lv.select(null); bgMenu(e); } };
    gridEl.onpointerdown = e => { if (e.target === gridEl && e.button === 0) { lv.select(null); $$('.xp-tile.sel', gridEl).forEach(t => t.classList.remove('sel')); drawStatus(); drawCmd(); drawPreview(); } };
  }
  function drawPreview() {
    pvPane.style.display = st.pane && st.path !== 'This PC' ? 'flex' : 'none';
    if (!st.pane || st.path === 'This PC') return;
    clear(pvPane);
    const sel = lv.selected()[0];
    if (!sel) {
      pvPane.append(h('div', { class: 'pv-head' }, icon('folder'), h('b', null, special(st.path) ? st.path : (baseName(st.path) || st.path))),
        h('div', { class: 'small muted', style: { textAlign: 'center', whiteSpace: 'pre-line' } }, `${lv.rows.length} item${lv.rows.length === 1 ? '' : 's'}\nSelect a file to ${st.pane === 'preview' ? 'preview its contents' : 'see its details'}.`));
      return;
    }
    pvPane.appendChild(h('div', { class: 'pv-head' }, icon(sel.icon), h('b', null, sel.name), h('span', { class: 'small muted' }, sel.type || '')));
    const kv = h('div', { class: 'kv', style: { fontSize: '12px', gap: '4px 10px' } });
    if (sel.size != null) kv.append('Size:', fmtBytesLong(sel.size));
    if (sel.date) kv.append('Modified:', fmtDT(sel.date, 'xp'));
    if (sel.node && sel.node.ct) kv.append('Created:', fmtDT(sel.node.ct, 'xp'));
    if (sel.node && sel.node.a) kv.append('Attributes:', sel.node.a.toUpperCase());
    if (sel.node && zoneOf(sel.node) >= 3) kv.append('Origin:', 'Internet (MOTW)');
    pvPane.appendChild(kv);
    if (st.pane === 'preview' && sel.node && !sel.node.d) {
      if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg'].includes(extOf(sel.node.n))) {
        const url = sel.node.imgData || (typeof photosSampleAsset === 'function' ? photosSampleAsset(sel.path, sel.node).url : '');
        if (url) pvPane.appendChild(h('img', { class: 'pv-img', src: url, alt: sel.node.n }));
      } else if (extOf(sel.node.n) === 'zip' && typeof zipFlatEntries === 'function') {
        const list = zipFlatEntries(zipGetTree(sel.node));
        pvPane.append(h('b', { class: 'small' }, `Archive contents (${list.length}):`), h('div', { class: 'pv-text' }, list.map(e => (e.dir ? '[DIR] ' : '') + e.rel).join('\n') || '(empty archive)'));
      } else if (sel.node.text != null) {
        pvPane.append(h('b', { class: 'small' }, 'Preview:'), h('div', { class: 'pv-text' }, sel.node.text.slice(0, 2000) || '(empty file)'));
      } else {
        pvPane.appendChild(h('div', { class: 'small muted' }, 'No text preview available for this binary file.'));
      }
    }
  }
  function viewMenuItems() {
    const setView = v => { st.view = v; ST.cfg.xp.view = v; cfgChanged(); draw(); };
    const setPane = p => { st.pane = st.pane === p ? '' : p; ST.cfg.xp.pane = st.pane; cfgChanged(); drawPreview(); };
    return [
      { label: 'Large icons', check: st.view === 'icons', action: () => setView('icons') },
      { label: 'Details', check: st.view === 'details', action: () => setView('details') },
      { sep: 1 },
      { label: 'Preview pane', check: st.pane === 'preview', action: () => setPane('preview') },
      { label: 'Details pane', check: st.pane === 'details', action: () => setPane('details') },
      { sep: 1 },
      { label: 'File name extensions', check: ST.cfg.xp.ext, action: () => { ST.cfg.xp.ext = !ST.cfg.xp.ext; cfgChanged(); fsChanged(); } },
      { label: 'Hidden items', check: ST.cfg.xp.hidden, action: () => { ST.cfg.xp.hidden = !ST.cfg.xp.hidden; cfgChanged(); fsChanged(); } },
    ];
  }
  function draw() {
    if (win.closed) return;
    renderTabBar();
    backB.disabled = !st.hist.length; fwdB.disabled = !st.fwd.length; upB.disabled = !upOf(st.path);
    drawAddr(); drawSide(); drawCmd();
    let r;
    if (st.filter) {
      const q = xpParseSearchQuery(st.filter);
      r = xpCollectSearchRows(st.path, q, st.tok, ST.cfg.xp.hidden, st.recursive, openHere);
      clear(srchInfoBar);
      srchInfoBar.classList.remove('hidden');
      const recBtn = h('button', {
        class: 'btn sm' + (st.recursive ? ' primary' : ''),
        onclick: () => { st.recursive = !st.recursive; syncTabOut(); draw(); },
      }, st.recursive ? 'Subfolders: On' : 'Subfolders: Off');
      srchInfoBar.append(
        h('span', null, `Search results in ${tabLabel(st.path)} (${r.length}${r.length >= 400 ? '+' : ''})`),
        st.path === 'This PC' || st.path === 'Home' ? null : recBtn
      );
    } else {
      srchInfoBar.classList.add('hidden');
      r = rows();
    }
    if (st.path === 'This PC' && !st.filter) { lv.el.style.display = 'none'; gridEl.style.display = 'none'; pvPane.style.display = 'none'; drawThisPc(); }
    else {
      const old = $('.drives', content); if (old) old.remove();
      lv.setRows(r);
      if (st.view === 'icons') { lv.el.style.display = 'none'; gridEl.style.display = 'flex'; drawGrid(r); }
      else { gridEl.style.display = 'none'; lv.el.style.display = ''; }
      drawPreview();
    }
    drawStatus();
  }
  function drawThisPc() {
    let box = $('.drives', content);
    if (box) box.remove();
    box = h('div', { class: 'drives' }, h('h4', null, 'Folders'));
    for (const q of QUICK()) box.appendChild(h('div', { class: 'drv', ondblclick: () => go(q.path) }, icon('folder'), h('div', null, q.name, h('br'), h('small', null, 'Folder'))));
    box.appendChild(h('h4', { style: { marginTop: '12px' } }, 'Devices and drives'));
    for (const d of drives()) {
      const used = driveUsed(d), pct = used / d.total * 100;
      const el = h('div', { class: 'drv', ondblclick: () => go(d.letter + ':\\') }, icon(d.kind === 'usb' ? 'usb' : 'drive'), h('div', { class: 'grow' }, `${d.label} (${d.letter}:)`, h('div', { class: 'bar' }, h('i', { class: pct > 90 ? 'full' : '', style: { width: pct + '%' } })), h('small', null, `${fmtSize(d.total - used)} free of ${fmtSize(d.total)}`)));
      el.addEventListener('contextmenu', e => { e.preventDefault(); contextMenu(e.clientX, e.clientY, [{ label: 'Open', bold: true, action: () => go(d.letter + ':\\') }, d.kind === 'usb' ? { label: 'Eject', icon: 'usb', action: () => usbUnplug(true) } : null, { sep: 1 }, { label: 'Properties', icon: 'props', action: () => showProps(d.letter + ':\\', win) }]); });
      el.addEventListener('click', () => { $$('.drv', box).forEach(x => x.classList.remove('sel')); el.classList.add('sel'); });
      if (d.kind === 'net') el.addEventListener('contextmenu', e => { e.preventDefault(); e.stopImmediatePropagation(); contextMenu(e.clientX, e.clientY, [{ label: 'Open', bold: true, action: () => go(d.letter + ':\\') }, { label: 'Disconnect', action: () => { smbDisconnectOut(d.letter); draw(); } }]); }, true);
      box.appendChild(el);
    }
    // network drives (net use) and the "Map network drive" wizard
    box.appendChild(h('div', { class: 'drv mapnet', onclick: () => mapDriveDialog(win).then(() => draw()) }, icon('drive'), h('div', null, 'Map network drive...', h('br'), h('small', null, 'Connect to a shared folder, for example \\\\NAS\\Public'))));
    content.appendChild(box);
  }
  function drawAddr() {
    clear(addr);
    const crumbs = h('div', { class: 'crumbs' });
    const parts = hostView(st.path) ? [['This PC', 'This PC'], [st.path.slice(2), st.path]] : special(st.path) ? [[st.path, st.path]] : splitPath(st.path).drive.length > 1 ? (() => {
      // \\NAS\Public\IT -> This PC > NAS > Public > IT
      const sp = splitPath(st.path), host = parseUnc(sp.drive).host, out = [['This PC', 'This PC'], [host, BS2 + host], [baseName(sp.drive), sp.drive]];
      let acc = sp.drive; for (const x of sp.parts) { acc += '\\' + x; out.push([x, acc]); } return out;
    })() : (() => { const sp = splitPath(st.path); const out = [['This PC', 'This PC'], [`${driveOf(sp.drive) ? driveOf(sp.drive).label : 'Drive'} (${sp.drive}:)`, sp.drive + ':\\']]; let acc = sp.drive + ':'; for (const p of sp.parts) { acc += '\\' + p; out.push([p, acc]); } return out; })();
    parts.forEach(([label, p], i) => { if (i) crumbs.appendChild(h('span', { class: 'cs' }, '›')); crumbs.appendChild(h('span', { class: 'crumb', onclick: e => { e.stopPropagation(); go(p); } }, label)); });
    addr.appendChild(crumbs);
    addr.onclick = () => {
      clear(addr);
      const inp = h('input', { value: special(st.path) ? st.path : st.path });
      inp.addEventListener('keydown', e => { if (e.key === 'Enter' && /^\\\\[^\\]/.test(inp.value.trim())) {
        // \\server\share: open it if it is mapped (or one of our own shares), otherwise offer to map it
        go(inp.value.trim());
        return;
      } if (e.key === 'Enter') { const v = inp.value.trim(); if (special(v)) go(v); else { const ex = expandEnv(v, RT.session.user); if (/^[a-z]:|^\\|^%/i.test(v) || getNode(normPath(ex, st.path === 'Home' ? userDir() : st.path))) go(normPath(ex, special(st.path) ? userDir() : st.path)); else { runCommand(v); drawAddr(); } } } if (e.key === 'Escape') drawAddr(); });
      inp.addEventListener('blur', () => setTimeout(drawAddr, 100));
      addr.appendChild(inp); inp.focus(); inp.select();
      addr.onclick = null;
    };
  }
  function drawSide() {
    clear(side);
    const link = (label, ic, p, drop) => {
      const el = h('div', { class: 'tn' + (st.path === p ? ' sel' : ''), onclick: () => go(p) }, h('span', { class: 'tw' }), icon(ic), h('span', null, label));
      if (drop) el.__dropTarget = drop;
      return el;
    };
    side.append(link('Home', 'explorer', 'Home'), h('div', { class: 'grp' }));
    for (const q of QUICK()) side.appendChild(link(q.name, 'folder', q.path, { kind: 'dir', dir: q.path, label: q.name, win }));
    side.append(h('div', { class: 'grp' }), link('This PC', 'thispc', 'This PC'));
    for (const d of drives()) {
      const dp = d.letter + ':\\';
      const el = h('div', { class: 'tn' + (st.path === dp ? ' sel' : ''), style: { paddingLeft: '26px' }, onclick: () => go(dp) }, icon(d.kind === 'usb' ? 'usb' : 'drive'), h('span', null, `${d.label} (${d.letter}:)`));
      el.__dropTarget = { kind: 'dir', dir: dp, label: `${d.label} (${d.letter}:)`, win };
      side.appendChild(el);
    }
    side.append(h('div', { class: 'grp' }), link('Recycle Bin', ST.bin.length ? 'binfull' : 'bin', 'Recycle Bin', { kind: 'bin', label: 'Recycle Bin', win }));
  }
  function drawCmd() {
    clear(cmdbar);
    const sel = lv.selected().filter(r => r.node);
    const real = !special(st.path);
    const btn = (ic, label, fn, dis) => h('button', { disabled: dis, onclick: fn }, icon(ic), label);
    if (st.path === 'Recycle Bin') {
      const bsel = lv.selected().filter(r => r.bin);
      cmdbar.append(btn('del', 'Empty Recycle Bin', emptyBin, !ST.bin.length), btn('restart', 'Restore', () => bsel.forEach(r => restoreFromBin(r.bin)), !bsel.length));
      return;
    }
    cmdbar.append(
      h('button', { disabled: !real, onclick: e => { const r = e.currentTarget.getBoundingClientRect(); contextMenu(r.left, r.bottom, newItems(st.path, win)); } }, icon('plus'), 'New'),
      h('span', { class: 'tsep' }),
      btn('cut', '', () => { RT.clip = { paths: sel.map(r => r.path), cut: true }; }, !sel.length),
      btn('copy', '', () => { RT.clip = { paths: sel.map(r => r.path), cut: false }; }, !sel.length),
      btn('paste', '', () => pasteInto(st.path, win), !real || !RT.clip),
      btn('rename', '', () => rename(sel[0]), sel.length !== 1),
      btn('del', '', () => deletePaths(sel.map(r => r.path), win), !sel.length),
      btn('props', '', () => showProps(sel[0] ? sel[0].path : st.path, win), !sel.length && !real),
      sel.length === 1 && sel[0].node && extOf(sel[0].node.n) === 'zip' ? btn('folderopen', 'Extract all', () => extractWizard(sel[0].path, win), false) : null,
      h('span', { class: 'tsep' }),
      h('button', { onclick: e => { const r = e.currentTarget.getBoundingClientRect(); contextMenu(r.left, r.bottom, viewMenuItems()); } }, icon('view'), 'View ▾'),
      st.tok.elevated ? h('span', { class: 'small muted', style: { marginLeft: 'auto' } }, 'Administrator access') : null);
  }
  function drawStatus() {
    const all = st.path === 'This PC' ? QUICK().length + drives().length : lv.rows.length;
    const sel = lv.selected();
    const size = sel.reduce((a, r) => a + (r.size || 0), 0);
    clear(status).append(`${all} item${all === 1 ? '' : 's'}`, sel.length ? `${sel.length} item${sel.length > 1 ? 's' : ''} selected${size ? '  ' + fmtSize(size) : ''}` : '');
  }
  function itemMenu(e, sel) {
    if (sel[0] && sel[0].bin) return contextMenu(e.clientX, e.clientY, [{ label: 'Restore', bold: true, action: () => sel.forEach(r => restoreFromBin(r.bin)) }, { label: 'Delete', icon: 'del', action: () => confirmBox('Are you sure you want to permanently delete this item?', win).then(ok => { if (ok) { ST.bin = ST.bin.filter(b => !sel.some(r => r.bin === b)); fsChanged(); } }) }]);
    if (!sel[0] || !sel[0].node) return contextMenu(e.clientX, e.clientY, [{ label: 'Open', bold: true, action: () => sel[0].open() }, { label: 'Properties', icon: 'props', action: () => showProps(sel[0].path, win) }]);
    contextMenu(e.clientX, e.clientY, fileContextItems(sel.map(r => r.path), { win, open: openHere, onRename: () => rename(sel[0]) }));
  }
  function bgMenu(e) {
    if (special(st.path)) return;
    contextMenu(e.clientX, e.clientY, [
      { label: 'View', icon: 'view', sub: viewMenuItems() },
      { label: 'Refresh', icon: 'refresh', action: draw },
      { sep: 1 },
      { label: 'Paste', icon: 'paste', disabled: !RT.clip, action: () => pasteInto(st.path, win) },
      { label: 'New', icon: 'plus', sub: newItems(st.path, win) },
      { sep: 1 },
      { label: 'Open in Terminal', icon: 'cmd', action: () => launchApp('cmd', { cwd: st.path }) },
      { label: 'Properties', icon: 'props', action: () => showProps(st.path, win) },
    ]);
  }
  async function rename(r) {
    if (!r || !r.node) return;
    const tr = st.view === 'details' ? lv.rowEl(r.path) : null;
    if (!tr) {
      const nv = await promptBox({ title: 'Rename', label: `New name for "${r.node.n}":`, value: r.node.n, parent: win });
      if (nv && nv.trim() && nv !== r.node.n) {
        try { await withAdmin(tok => fsRename(r.path, nv, tok), win, 'File Access Denied'); }
        catch (e) { errBox(e.message, win, 'Rename'); }
        draw();
      }
      return;
    }
    const td = tr.querySelector('td .cell span:last-child') || tr.querySelector('td');
    const inp = h('input', { class: 'ren', value: r.node.n });
    td.replaceWith(inp); inp.focus();
    const i = r.node.n.lastIndexOf('.'); inp.setSelectionRange(0, i > 0 && !r.node.d ? i : r.node.n.length);
    let done = false;
    const fin = async ok => {
      if (done) return; done = true;
      if (ok && inp.value.trim() && inp.value !== r.node.n) { try { await withAdmin(tok => fsRename(r.path, inp.value, tok), win, 'File Access Denied'); } catch (e) { errBox(e.message, win, 'Rename'); } }
      draw();
    };
    inp.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') fin(true); if (e.key === 'Escape') fin(false); });
    inp.addEventListener('blur', () => fin(true));
    inp.addEventListener('mousedown', e => e.stopPropagation());
  }
  win.on('fs', debounce(() => { if (st.path && !special(st.path) && !walk(st.path)) go('This PC', true); else draw(); }, 50));
  win.on('usb', () => draw());
  win.on('cfg', () => draw());
  addTab(path && path !== 'Home' ? path : 'Home', true);
  if (!st.path) go('This PC', true);
  if (opts && opts.search) {
    st.filter = String(opts.search).trim();
    srch.value = st.filter;
    srchClr.classList.toggle('hidden', !st.filter);
    syncTabOut();
    draw();
  }
  if (selectName && !special(st.path)) setTimeout(() => lv.select(joinPath(st.path, getNode(joinPath(st.path, selectName)) ? getNode(joinPath(st.path, selectName)).n : selectName)), 30);
  return win;
}
function addTypedPath(p) {
  ST.typedPaths = [p].concat((ST.typedPaths || []).filter(x => lc(x) !== lc(p))).slice(0, 25);
  const k = regKey(hivePath(RT.session.user) + '\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\TypedPaths');
  if (k) { k.v = {}; ST.typedPaths.forEach((t, i) => { k.v['url' + (i + 1)] = { n: 'url' + (i + 1), t: SZ, d: t }; }); }
}

// ---------- Properties ----------
function showProps(path, parent, binItem) {
  const node = binItem ? binItem.node : getNode(path);
  if (!node) return;
  const w = binItem ? null : walk(path);
  const isDrive = w && w.chain.length === 1;
  const drive = w ? w.drive : null;
  const name = isDrive ? `${drive.label} (${drive.letter}:)` : node.n;
  const win = openWin({ title: name + ' Properties', icon: isDrive ? 'drive' : node.d ? 'folder' : fileIcon(node), dialog: true, w: 400, h: zoneOf(node) ? 580 : 520, parent, taskbar: false, app: 'props' });   // taller when the "Security: ... Unblock" row is shown
  const pages = [];
  if (isDrive) pages.push({ label: 'General', render: pg => driveGeneral(pg, drive) });
  else pages.push({ label: 'General', render: pg => fileGeneral(pg, path, node, binItem, win) });
  if (!binItem && node.sig) pages.push({ label: 'Digital Signatures', render: pg => sigPage(pg, node) });
  if (!binItem && node.d && !isDrive && drive && drive.kind === 'local') pages.push({ label: 'Sharing', render: pg => sharingPage(pg, path, win) });
  if (!binItem && drive && drive.fs === 'NTFS') pages.push({ label: 'Security', render: pg => securityPage(pg, path, win) });
  if (!binItem && !node.d && !isDrive) pages.push({ label: 'Details', render: pg => detailsPage(pg, node) });
  const t = tabs(pages);
  win.body.appendChild(h('div', { class: 'props' }, t.el, h('div', { class: 'dlgfoot' }, h('button', { class: 'btn primary', onclick: () => { if (win.apply) win.apply(); win.close(); } }, 'OK'), h('button', { class: 'btn', onclick: () => win.close() }, 'Cancel'), h('button', { class: 'btn', onclick: () => { if (win.apply) win.apply(); } }, 'Apply'))));
}
function driveGeneral(pg, d) {
  const used = driveUsed(d), free = d.total - used, pct = used / d.total * 100;
  pg.append(h('div', { class: 'phead' }, icon(d.kind === 'usb' ? 'usb' : 'drive'), h('input', { value: d.label, disabled: true })), h('div', { class: 'sep' }),
    h('div', { class: 'pgrid' }, 'Type:', d.kind === 'usb' ? 'USB Drive' : 'Local Disk', 'File system:', h('b', null, d.fs)), h('div', { class: 'sep' }),
    h('div', { class: 'pgrid' }, 'Used space:', fmtBytesLong(used), 'Free space:', fmtBytesLong(free)), h('div', { class: 'sep' }),
    h('div', { class: 'pgrid' }, 'Capacity:', fmtBytesLong(d.total)),
    h('div', { style: { display: 'flex', justifyContent: 'center', margin: '12px 0' } }, h('div', { class: 'pie', style: { background: `conic-gradient(#2f7bd8 0 ${pct}%, #e0b0ff ${pct}% 100%)` } })),
    h('div', { class: 'row', style: { justifyContent: 'center' } }, `Drive ${d.letter}:`),
    d.fs === 'FAT32' ? h('p', { class: 'small muted' }, 'FAT32 has no file permissions (no Security tab), no compression or encryption, and cannot store files bigger than 4 GB.') : h('p', { class: 'small muted' }, 'NTFS supports permissions, compression, encryption (EFS) and files larger than 4 GB.'));
}
function fileGeneral(pg, path, node, binItem, win) {
  const tok = curToken();
  const files = node.d ? (function cnt(n) { let f = 0, d = 0; for (const k in n.c) { if (n.c[k].d) { d++; const r = cnt(n.c[k]); f += r[0]; d += r[1]; } else f++; } return [f, d]; })(node) : null;
  const size = treeSize(node);
  const ro = h('input', { type: 'checkbox', checked: /r/.test(node.a || '') }), hid = h('input', { type: 'checkbox', checked: /h/.test(node.a || '') });
  const nameInp = h('input', { value: node.n });
  const w = binItem ? null : walk(path);
  const ntfs = w && w.drive.fs === 'NTFS';
  let adv = { comp: !!node.comp, enc: !!node.enc };
  const unblock = h('input', { type: 'checkbox' });
  pg.append(h('div', { class: 'phead' }, icon(node.d ? 'folder' : node.lnk ? lnkIcon(node) : fileIcon(node)), nameInp), h('div', { class: 'sep' }),
    h('div', { class: 'pgrid' },
      'Type of file:', node.lnk ? 'Shortcut (.lnk)' : fileType(node) + (node.d ? '' : extOf(node.n) ? ` (.${extOf(node.n)})` : ''),
      node.lnk ? 'Target:' : null, node.lnk ? node.lnk + (node.args ? ' ' + node.args : '') : null,
      node.text != null && !node.d ? 'Opens with:' : null, node.text != null && !node.d ? 'Notepad' : null),
    h('div', { class: 'sep' }),
    h('div', { class: 'pgrid' }, 'Location:', binItem ? parentPath(binItem.from) : parentPath(path), 'Size:', fmtBytesLong(size), 'Size on disk:', fmtBytesLong(Math.ceil(size / 4096) * 4096), node.d ? 'Contains:' : null, node.d ? `${files[0]} Files, ${files[1]} Folders` : null),
    h('div', { class: 'sep' }),
    h('div', { class: 'pgrid' }, 'Created:', fmtDT(node.ct, 'longdt'), 'Modified:', fmtDT(node.mt, 'longdt'), 'Accessed:', fmtDT(Math.max(node.mt || 0, Date.now() - 60000), 'longdt'), binItem ? 'Deleted:' : null, binItem ? fmtDT(binItem.at, 'longdt') : null),
    h('div', { class: 'sep' }),
    h('div', { class: 'row' }, 'Attributes:', h('label', { class: 'ck' }, ro, 'Read-only'), h('label', { class: 'ck' }, hid, 'Hidden'),
      ntfs ? h('button', { class: 'btn sm', onclick: () => advancedAttrs(node, adv, win, a => { adv = a; }) }, 'Advanced...') : null),
    // Mark of the Web: the file has a Zone.Identifier stream from the Internet
    zoneOf(node) >= 3 ? h('div', { class: 'motw' }, h('span', { class: 'lbl' }, 'Security:'), h('span', null, 'This file came from another computer and might be blocked to help protect this computer.'), h('label', { class: 'ck' }, unblock, 'Unblock')) : null);
  if (binItem) { nameInp.disabled = true; ro.disabled = hid.disabled = true; return; }
  win.apply = async () => {
    const attrs = (ro.checked ? 'r' : '') + (hid.checked ? 'h' : '') + (/s/.test(node.a || '') ? 's' : '');
    const changed = attrs !== (node.a || '').replace(/[^rhs]/g, '') || adv.comp !== !!node.comp || adv.enc !== !!node.enc;
    try {
      if (changed) await withAdmin(t => {
        const ww = need(path, t, 0);
        if (!(allowedMask(ww.chain, t, ww.drive) & A.W) && !t.elevated) throw E_DENIED();
        node.a = attrs; node.comp = adv.comp && !adv.enc; node.enc = adv.enc ? (node.enc || t.user) : undefined; if (!node.enc) delete node.enc;
        fsChanged();
      }, win, 'Access Denied');
      if (unblock.checked && zoneOf(node)) { await withAdmin(t => unblockFile(path, t), win, 'Access Denied'); const m = pg.querySelector('.motw'); if (m) m.remove(); }
      if (nameInp.value !== node.n) { await withAdmin(t => fsRename(path, nameInp.value, t), win, 'File Access Denied'); path = joinPath(parentPath(path), nameInp.value); }
    } catch (e) { errBox(e.message, win); }
  };
}
function advancedAttrs(node, adv, parent, set) {
  dialogWin({ title: 'Advanced Attributes', parent, w: 400, h: 280, build(win, done) {
    const comp = h('input', { type: 'checkbox', checked: adv.comp }), enc = h('input', { type: 'checkbox', checked: adv.enc });
    comp.addEventListener('change', () => { if (comp.checked) enc.checked = false; });
    enc.addEventListener('change', () => { if (enc.checked) comp.checked = false; });
    win.body.appendChild(h('div', { class: 'dlg' }, h('div', null, 'Choose the settings you want for this ' + (node.d ? 'folder' : 'file') + '.'),
      h('fieldset', { class: 'grp' }, h('legend', null, 'Compress or Encrypt attributes'), h('div', { class: 'col' }, h('label', { class: 'ck' }, comp, 'Compress contents to save disk space'), h('label', { class: 'ck' }, enc, 'Encrypt contents to secure data'))),
      h('div', { class: 'small muted' }, 'Compressed names turn blue, encrypted names turn green in File Explorer. An encrypted (EFS) file can only be opened by the user who encrypted it.'),
      h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: () => { set({ comp: comp.checked, enc: enc.checked }); done(true); } }, 'OK'), h('button', { class: 'btn', onclick: () => done(null) }, 'Cancel'))));
  } });
}
function sigPage(pg, node) {
  const ts = fmtDT(node.mt || SYS_DATE, 'longdt');
  pg.append(h('div', { class: 'muted', style: { marginBottom: '6px' } }, 'Signature list'),
    h('div', { class: 'lv', style: { height: '110px', flex: 'none', border: '1px solid #ccc' } }, h('table', null, h('thead', null, h('tr', null, h('th', null, 'Name of signer:'), h('th', null, 'Digest algorithm'), h('th', null, 'Timestamp'))), h('tbody', null, h('tr', { class: 'sel' }, h('td', null, node.sig), h('td', null, 'sha256'), h('td', null, ts))))),
    h('div', { class: 'btns', style: { marginTop: '10px' } }, h('button', { class: 'btn', onclick: () => infoBox(`Digital Signature Information\nThis digital signature is OK.\n\nSigner information\nName: ${node.sig}\nE-mail: Not available\nSigning time: ${ts}\n\nCountersignatures\nName of signer: Microsoft Time-Stamp Service`, null, 'Digital Signature Details') }, 'Details')),
    h('p', { class: 'small muted', style: { marginTop: '14px' } }, 'The signer shows who published this file. A file named like a Windows file but signed by someone else (or not signed at all) is suspicious.'));
}
function detailsPage(pg, node) {
  pg.append(h('div', { class: 'pgrid' },
    'File description', node.desc || '', 'Type', fileType(node), 'File version', node.ver || '', 'Product name', node.pub === 'Microsoft Corporation' || node.sig === 'Microsoft Windows' ? 'Microsoft® Windows® Operating System' : (node.desc || ''), 'Product version', node.ver || '',
    'Copyright', node.pub ? '© ' + node.pub + '. All rights reserved.' : '', 'Size', fmtSize(fileSize(node)), 'Date modified', fmtDT(node.mt, 'xp'), 'Language', node.pub ? 'English (United States)' : ''));
}
function securityPage(pg, path, win) {
  const draw = () => {
    clear(pg);
    const w = walk(path);
    const { acl, inherited } = effAcl(w.chain);
    let sel = 0;
    const list = h('div', { class: 'acl' });
    const perm = h('table', { class: 'perm' });
    const drawPerm = () => {
      clear(perm).appendChild(h('tr', null, h('th', null, `Permissions for ${acl[sel] ? acl[sel].p : ''}`), h('th', null, 'Allow'), h('th', null, 'Deny')));
      const m = acl[sel] ? acl[sel].a : 0;
      for (const [label, bits, folderOnly] of PERM_ROWS) { if (folderOnly && !w.node.d) continue; perm.appendChild(h('tr', null, h('td', null, label), h('td', null, (m & bits) === bits ? '✓' : ''), h('td', null, ''))); }
      $$('.ae', list).forEach((e, i) => e.classList.toggle('sel', i === sel));
    };
    acl.forEach((e, i) => list.appendChild(h('div', { class: 'ae', onclick: () => { sel = i; drawPerm(); } }, icon(['SYSTEM', 'Administrators', 'Users', 'Authenticated Users', 'Everyone', 'TrustedInstaller'].includes(e.p) ? 'group' : 'userico'), principalLabel(e.p))));
    pg.append(h('div', { class: 'pgrid' }, 'Object name:', path), h('div', { style: { margin: '10px 0 4px' } }, 'Group or user names:'), list,
      h('div', { class: 'row', style: { justifyContent: 'space-between', margin: '6px 0' } }, h('span', { class: 'small muted' }, 'To change permissions, click Edit.'), h('button', { class: 'btn sm', onclick: () => editAcl(path, win, draw) }, 'Edit...')),
      perm, h('div', { class: 'small muted', style: { marginTop: '8px' } }, inherited ? 'These permissions are inherited from a parent folder.' : 'These permissions are set directly on this item.'));
    drawPerm();
  };
  draw();
}
function applyAclPermToggle(mask, bits, checked) {
  if (checked) return mask | bits;
  if (bits === A.F) return mask & ~A.P;
  if (bits === A.M) return mask & ~(A.P | A.D);
  if (bits === A.RX) return mask & ~(A.P | A.D | A.X);
  if (bits === A.R) return mask & ~(A.P | A.D | A.X | A.R);
  if (bits === A.W) return mask & ~(A.P | A.D | A.W);
  return mask & ~bits;
}
function editAcl(path, parent, after) {
  const w = walk(path);
  let acl = clone(effAcl(w.chain).acl);
  dialogWin({ title: 'Permissions for ' + baseName(path), parent, w: 400, h: 470, build(win, done) {
    let sel = 0;
    const list = h('div', { class: 'acl' }), perm = h('table', { class: 'perm' });
    let ckPairs = [];
    const syncChecks = () => {
      const e = acl[sel];
      for (const [ck, bits] of ckPairs) {
        ck.disabled = !e;
        ck.checked = !!(e && (e.a & bits) === bits);
      }
    };
    const draw = () => {
      if (sel >= acl.length) sel = Math.max(0, acl.length - 1);
      clear(list);
      acl.forEach((e, i) => list.appendChild(h('div', { class: 'ae' + (i === sel ? ' sel' : ''), onclick: () => { sel = i; draw(); } }, icon(['SYSTEM', 'Administrators', 'Users', 'Authenticated Users', 'Everyone', 'TrustedInstaller'].includes(e.p) ? 'group' : 'userico'), principalLabel(e.p))));
      clear(perm).appendChild(h('tr', null, h('th', null, `Permissions for ${acl[sel] ? acl[sel].p : ''}`), h('th', null, 'Allow')));
      ckPairs = [];
      const e = acl[sel];
      for (const [label, bits, folderOnly] of PERM_ROWS) {
        if (folderOnly && !w.node.d) continue;
        const ck = h('input', { type: 'checkbox', checked: !!(e && (e.a & bits) === bits), disabled: !e });
        const onToggle = () => {
          const cur = acl[sel];
          if (!cur) return;
          cur.a = applyAclPermToggle(cur.a, bits, ck.checked);
          syncChecks();
        };
        ck.addEventListener('change', onToggle);
        const allowTd = h('td', { class: 'ck-cell', onclick: ev => {
          if (ev.target === ck || ck.disabled) return;
          ck.checked = !ck.checked;
          onToggle();
        } }, ck);
        const labelTd = h('td', { class: 'perm-lbl', onclick: () => {
          if (ck.disabled) return;
          ck.checked = !ck.checked;
          onToggle();
        } }, label);
        ckPairs.push([ck, bits]);
        perm.appendChild(h('tr', null, labelTd, allowTd));
      }
    };
    const add = async () => {
      const n = await promptBox({ title: 'Select Users or Groups', label: 'Enter the object name (a user or group, e.g. Users, Everyone, Guest):', parent: win });
      if (!n) return;
      const known = ['SYSTEM', 'Everyone', 'Authenticated Users', 'INTERACTIVE'].find(x => lc(x) === lc(n)) || (userByName(n) || groupByName(n) || {}).name;
      if (!known) return errBox(`An object named "${n}" cannot be found. Check the selected object types and location for accuracy and ensure that you typed the object name correctly.`, win, 'Name Not Found');
      if (!acl.some(e => lc(e.p) === lc(known))) acl.push({ p: known, a: A.RX });
      sel = acl.findIndex(e => lc(e.p) === lc(known)); draw();
    };
    win.body.appendChild(h('div', { class: 'dlg' }, h('div', null, 'Object name: ' + path), h('div', null, 'Group or user names:'), list,
      h('div', { class: 'btns' }, h('button', { class: 'btn sm', onclick: add }, 'Add...'), h('button', { class: 'btn sm', onclick: () => { acl.splice(sel, 1); sel = 0; draw(); } }, 'Remove')), perm,
      h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: async () => {
        try {
          await withAdmin(tok => {
            const mask = allowedMask(w.chain, tok, w.drive);
            if (!(mask & A.P) && !tok.elevated && !lc(path).startsWith(lc('C:\\Users\\' + tok.user))) throw E_DENIED();
            const old = effAcl(w.chain).acl;
            w.node.acl = acl;
            secEvent(4670, Object.assign(subjUser(tok.user), { ObjectType: w.node.d ? 'File' : 'File', ObjectName: path, ProcessId: '0x' + hex(RT.explorerPid || 4), ProcessName: 'C:\\Windows\\explorer.exe', OldSd: sddl(old), NewSd: sddl(acl) }));
            fsChanged();
          }, win, 'Windows Security');
          done(true); after();
        } catch (e) { errBox('Unable to save permission changes on ' + baseName(path) + '.\n\n' + e.message, win, 'Error Applying Security'); }
      } }, 'OK'), h('button', { class: 'btn', onclick: () => done(null) }, 'Cancel'))));
    draw();
  } });
}
function sddl(acl) {
  const sid = p => ({ SYSTEM: 'SY', Administrators: 'BA', Users: 'BU', Everyone: 'WD', 'Authenticated Users': 'AU', TrustedInstaller: 'S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464' })[p] || userSid(p);
  const r = m => m === A.F ? 'FA' : m === A.M ? '0x1301bf' : m === A.RX ? '0x1200a9' : m === A.R ? 'FR' : '0x' + hex(m);
  return 'D:' + acl.map(e => `(A;OICI;${r(e.a)};;;${sid(e.p)})`).join('');
}

// ---------- open / save dialog ----------
function fileDialog(o) {
  return dialogWin({ title: o.title || (o.mode === 'save' ? 'Save As' : 'Open'), parent: o.parent, w: 640, h: 440, build(win, done) {
    let dir = o.path && getNode(o.path) ? o.path : userDir('Documents');
    const tok = o.tok || curToken();
    const addr = h('input', { value: dir, style: { flex: 1 } });
    const name = h('input', { value: o.name || '', style: { flex: 1 } });
    const lv = listView({ keyOf: r => r.n, sortKey: 'n', columns: [{ key: 'n', label: 'Name', w: 330, sort: r => (r.d ? '0' : '1') + lc(r.n) }, { key: 'mt', label: 'Date modified', w: 150, fmt: r => fmtDT(r.mt, 'xp') }, { key: 't', label: 'Type', w: 120, fmt: r => fileType(r) }],
      iconOf: r => fileIcon(r), onSelect: s => { if (s[0] && !s[0].d) name.value = s[0].n; }, onOpen: r => { if (r.d) nav(joinPath(dir, r.n)); else finish(); } });
    const nav = p => {
      p = normPath(expandEnv(p, RT.session.user), dir);
      try { lv.setRows(fsList(p, tok, ST.cfg.xp.hidden)); dir = p; addr.value = p; } catch (e) { errBox(e.message, win, 'Location is not available'); }
    };
    const finish = async () => {
      let n = name.value.trim(); if (!n) return;
      if (o.mode === 'save' && o.ext && !/\.[a-z0-9]+$/i.test(n)) n += o.ext;
      const p = /[:\\]/.test(n) ? normPath(n, dir) : joinPath(dir, n);
      const node = getNode(p);
      if (o.mode === 'open' && !node) return errBox(`${n}\nFile not found.\nCheck the file name and try again.`, win, o.title || 'Open');
      if (node && node.d) { nav(p); name.value = ''; return; }
      if (o.mode === 'save' && node && !(await confirmBox(`${n} already exists.\nDo you want to replace it?`, win, 'Confirm Save As'))) return;
      done(p);
    };
    addr.addEventListener('keydown', e => { if (e.key === 'Enter') nav(addr.value); });
    name.addEventListener('keydown', e => { if (e.key === 'Enter') finish(); });
    const side = h('div', { class: 'side', style: { width: '150px', flex: 'none', minWidth: 0, overflowY: 'auto', overflowX: 'hidden', borderRight: '1px solid #e3e3e3' } }, [...QUICK(), { name: 'Local Disk (C:)', path: 'C:\\' }].concat(usbReady() ? [{ name: `${USB_DEV.label} (${ST.usb.letter}:)`, path: ST.usb.letter + ':\\' }] : []).map(q => h('div', { class: 'tn', style: { paddingLeft: '8px', overflow: 'hidden' }, onclick: () => nav(q.path) }, icon(q.path.length <= 3 ? 'drive' : 'folder'), h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis' } }, q.name))));
    win.body.appendChild(h('div', { style: { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 } },
      h('div', { class: 'row', style: { padding: '8px' } }, h('button', { class: 'btn sm', onclick: () => nav(parentPath(dir)) }, '↑'), addr),
      h('div', { style: { display: 'flex', flex: 1, minHeight: 0, borderTop: '1px solid #e3e3e3', borderBottom: '1px solid #e3e3e3' } }, side, makeSplitter(side, { min: 100, max: 320, def: 150 }), lv.el),
      h('div', { class: 'row', style: { padding: '10px' } }, h('span', null, 'File name:'), name, h('button', { class: 'btn primary', onclick: finish }, o.mode === 'save' ? 'Save' : 'Open'), h('button', { class: 'btn', onclick: () => done(null) }, 'Cancel'))));
    nav(dir);
    setTimeout(() => name.focus(), 40);
  } });
}
