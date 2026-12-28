// ---------- Group 1 UX: .zip Archive Engine, 7-Zip File Manager, Notepad++, Global Shortcuts ----------

// ===== 1) .zip Archive Engine (used by Explorer, 7-Zip GUI, 7z/tar CLI, Compress-Archive / Expand-Archive) =====
function synthZipTree(node) {
  const t = node.mt || SYS_DATE;
  const manifest = `Backup Archive: ${node.n}\r\nHost: ${ST ? ST.hostname : 'WINLAB-PC'}\r\nCreated: ${fmtDT(t, 'longdt')}\r\nUncompressed Size: ${fmtBytesLong(Math.round((node.s || 4096) * 1.45))}\r\nStatus: Verified OK\r\n`;
  return D('/', [
    F('backup-manifest.txt', manifest.length, { text: manifest, ct: t, mt: t }),
    D('Config', [
      F('system-summary.ini', 184, { text: `[System]\r\nComputerName=${ST ? ST.hostname : 'WINLAB-PC'}\r\nOS=Windows 11 Pro 24H2\r\nBackupType=Incremental\r\n`, ct: t, mt: t }),
    ], { ct: t, mt: t }),
    F('SystemState.bak', Math.max(1024, (node.s || 8192) - 512), { ct: t, mt: t }),
  ], { ct: t, mt: t });
}

function zipGetTree(node) {
  if (!node) return null;
  return node.zipTree || synthZipTree(node);
}

function zipWalkTree(root, innerRel) {
  let cur = root;
  const parts = String(innerRel || '').replace(/\\/g, '/').split('/').filter(Boolean);
  for (const p of parts) {
    if (!cur || !cur.d) return null;
    cur = cur.c[lc(p)];
  }
  return cur || null;
}

function zipFlatEntries(root, prefix = '') {
  const out = [];
  if (!root || !root.d) return out;
  for (const k of Object.keys(root.c).sort()) {
    const ch = root.c[k];
    const rel = prefix ? prefix + '\\' + ch.n : ch.n;
    const rawSz = ch.d ? 0 : fileSize(ch);
    out.push({
      rel,
      name: ch.n,
      node: ch,
      dir: !!ch.d,
      size: rawSz,
      packed: ch.d ? 0 : Math.max(32, Math.round(rawSz * 0.58)),
      mt: ch.mt || SYS_DATE,
    });
    if (ch.d) out.push(...zipFlatEntries(ch, rel));
  }
  return out;
}

function zipCalcPackedSize(tree) {
  let raw = 0;
  for (const e of zipFlatEntries(tree)) raw += e.packed;
  return Math.max(126, raw + 98);
}

function zipCreate(srcPaths, dstZipPath, tok, opts = {}) {
  if (!srcPaths || !srcPaths.length) throw new FsError('EINVAL', 'No input files specified.');
  dstZipPath = normPath(dstZipPath, 'C:\\');
  if (!/\.zip$/i.test(dstZipPath)) dstZipPath += '.zip';
  const existing = walk(dstZipPath);
  if (existing && existing.node.d) throw E_DENIED();
  if (existing && !opts.force && !opts.update) throw new FsError('EEXIST', `The file '${dstZipPath}' already exists.`);
  const pw = need(parentPath(dstZipPath), tok, A.W);
  if (!pw.node.d) throw E_NOTFOUND(parentPath(dstZipPath));

  const root = (existing && opts.update && existing.node.zipTree) ? clone(existing.node.zipTree) : D('/', [], { ct: Date.now(), mt: Date.now() });
  for (const sp of srcPaths) {
    const sw = need(normPath(sp, 'C:\\'), tok, A.R);
    const cp = clone(sw.node);
    delete cp.acl;
    root.c[lc(cp.n)] = cp;
  }
  const now = Date.now();
  const zname = existing ? existing.node.n : baseName(dstZipPath);
  const znode = F(zname, zipCalcPackedSize(root), {
    ct: existing ? existing.node.ct : now,
    mt: now,
    zipTree: root,
  });
  if (opts.pw) znode.zipPw = String(opts.pw);
  pw.node.c[lc(zname)] = znode;
  touch(pw.node);
  fsChanged();
  return joinPath(canonical(parentPath(dstZipPath)), zname);
}

function zipExtract(zipPath, dstDir, tok, opts = {}) {
  zipPath = normPath(zipPath, 'C:\\');
  const zw = need(zipPath, tok, A.R);
  if (zw.node.d || extOf(zw.node.n) !== 'zip') throw new FsError('EINVAL', `'${zipPath}' is not a valid .zip archive file.`);
  if (zw.node.zipPw && String(opts.pw || '') !== zw.node.zipPw) {
    throw new FsError('EACCES', 'Wrong password for encrypted archive.');
  }
  dstDir = normPath(dstDir, parentPath(zipPath));
  if (!walk(dstDir)) {
    // create destination folder chain inside writable parent
    const parts = splitPath(dstDir);
    let cur = driveRoot(parts.drive).replace(/\\$/, '');
    for (const part of parts.parts) {
      cur = cur + '\\' + part;
      if (!walk(cur)) fsMkdir(cur, tok);
    }
  }
  const dw = need(dstDir, tok, A.W);
  if (!dw.node.d) throw new FsError('ENOTDIR', 'Destination is not a folder.');

  const tree = zipGetTree(zw.node);
  const subRoot = opts.innerRel ? zipWalkTree(tree, opts.innerRel) : tree;
  if (!subRoot) throw E_NOTFOUND(opts.innerRel || zipPath);

  const writeInto = (srcNode, targetDirNode, targetDirPath) => {
    const existing = targetDirNode.c[lc(srcNode.n)];
    if (existing && !opts.force) throw new FsError('EEXIST', `The file '${joinPath(targetDirPath, srcNode.n)}' already exists.`);
    if (srcNode.d) {
      const folder = (existing && existing.d) ? existing : D(srcNode.n, [], { ct: Date.now(), mt: Date.now() });
      targetDirNode.c[lc(srcNode.n)] = folder;
      for (const k in srcNode.c) writeInto(srcNode.c[k], folder, joinPath(targetDirPath, folder.n));
    } else {
      const cp = clone(srcNode);
      delete cp.acl;
      cp.ct = Date.now(); cp.mt = Date.now();
      targetDirNode.c[lc(cp.n)] = cp;
      if (typeof avOnWrite === 'function') avOnWrite(joinPath(targetDirPath, cp.n));
    }
  };

  if (subRoot.d && !opts.asSingleNode) {
    for (const k in subRoot.c) writeInto(subRoot.c[k], dw.node, canonical(dstDir));
  } else {
    writeInto(subRoot, dw.node, canonical(dstDir));
  }
  touch(dw.node);
  fsChanged();
  return canonical(dstDir);
}

function extractWizard(zipPath, parentWin) {
  const zn = getNode(zipPath);
  if (!zn) return errBox('Archive not found.', parentWin, 'Extract Compressed (Zipped) Folders');
  const defDest = joinPath(parentPath(zipPath), zn.n.replace(/\.zip$/i, ''));
  dialogWin({ title: 'Extract Compressed (Zipped) Folders', parent: parentWin, icon: 'zip', w: 480, h: zn.zipPw ? 275 : 235, build(win, done) {
    const dstInp = h('input', { value: defDest, style: { flex: 1 } });
    const pwInp = zn.zipPw ? h('input', { type: 'password', placeholder: 'Archive password' }) : null;
    const showCk = h('input', { type: 'checkbox', checked: true });
    const go = async () => {
      const d = dstInp.value.trim();
      if (!d) return;
      try {
        await withAdmin(tok => zipExtract(zipPath, d, tok, { force: true, pw: pwInp ? pwInp.value : '' }), win, 'Destination Folder Access Denied');
        const openAfter = showCk.checked;
        done(true);
        if (openAfter) openExplorer(d);
      } catch (e) { errBox(e.message, win, 'Extract Compressed (Zipped) Folders'); }
    };
    win.body.appendChild(h('div', { class: 'dlg' },
      h('div', null, 'Select a Destination and Extract Files'),
      h('div', { class: 'small muted' }, 'Files will be extracted to this folder:'),
      h('div', { class: 'row' }, dstInp, h('button', { class: 'btn', onclick: async () => { const p = await fileDialog({ mode: 'open', title: 'Select a destination', path: parentPath(zipPath), parent: win }); if (p) dstInp.value = parentPath(p); } }, 'Browse...')),
      pwInp ? h('div', { class: 'row' }, h('span', null, 'Password:'), pwInp) : null,
      h('label', { class: 'ck' }, showCk, 'Show extracted files when complete'),
      h('div', { style: { flex: 1 } }),
      h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: go }, 'Extract'), h('button', { class: 'btn', onclick: () => done(null) }, 'Cancel'))));
    setTimeout(() => (pwInp || dstInp).focus(), 30);
  } });
}

async function compressPathsUI(paths, parentWin) {
  if (!paths || !paths.length) return;
  const first = getNode(paths[0]);
  const dir = parentPath(paths[0]);
  const stem = paths.length === 1 ? (first && first.d ? first.n : first.n.replace(/\.[^.]+$/, '')) : (baseName(dir) || 'Archive');
  const dNode = getNode(dir);
  const zipName = dNode ? uniqueName(dNode, stem + '.zip') : stem + '.zip';
  try {
    await withAdmin(tok => zipCreate(paths, joinPath(dir, zipName), tok, { force: true }), parentWin, 'Destination Folder Access Denied');
  } catch (e) { errBox(e.message, parentWin, 'Compressed (zipped) Folders'); }
}

// PowerShell Compress-Archive & Expand-Archive
SWITCHES.push('update');
PSC['compress-archive'] = (T, a, input) => {
  const rawPath = a.get('path', 'literalpath') || a.pos[0];
  const rawDst = a.get('destinationpath') || a.pos[1];
  const srcList = rawPath !== undefined
    ? psList(rawPath, T).map(x => psResolve(T, x))
    : (input || []).map(x => x && typeof x === 'object' && x.FullName ? x.FullName : psResolve(T, String(x))).filter(Boolean);
  if (!srcList.length || !rawDst) throw psFail('Cannot process command because of one or more missing mandatory parameters: Path, DestinationPath.', 'MissingMandatoryParameter', 'Compress-Archive');
  const dst = psResolve(T, psVal(rawDst, T));
  try {
    zipCreate(srcList, dst, T.tok(), { force: !!a.named.force, update: !!a.named.update });
    return [];
  } catch (e) {
    throw psFail(e.message, e.code === 'EACCES' ? 'PermissionDenied' : 'InvalidOperation', 'CompressArchiveError');
  }
};

PSC['expand-archive'] = (T, a) => {
  const rawPath = a.get('path', 'literalpath') || a.pos[0];
  if (!rawPath) throw psFail('Missing mandatory parameter: Path.', 'MissingMandatoryParameter', 'Expand-Archive');
  const zp = psResolve(T, psVal(rawPath, T));
  const rawDst = a.get('destinationpath') || a.pos[1];
  const dst = rawDst ? psResolve(T, psVal(rawDst, T)) : joinPath(T.ps.loc, baseName(zp).replace(/\.zip$/i, ''));
  try {
    zipExtract(zp, dst, T.tok(), { force: !!a.named.force });
    return [];
  } catch (e) {
    throw psFail(e.message, e.code === 'EACCES' ? 'PermissionDenied' : 'InvalidOperation', 'ExpandArchiveError');
  }
};

// CLI: 7z & tar
CMDS['7z'] = (T, a, io) => {
  const sub = lc(a[0] || '');
  if (!sub || sub === '/?' || sub === '-h' || sub === '--help') {
    return io.print('\n7-Zip 24.08 (x64) : Copyright (c) 1999-2024 Igor Pavlov\n\nUsage: 7z <command> [<switches>...] <archive_name> [<file_names>...]\n\n<Commands>\n  a : Add files to archive\n  l : List contents of archive\n  x : eXtract files with full paths\n  e : Extract files from archive\n\n<Switches>\n  -o{Directory} : set Output directory\n  -p{Password}  : set Password\n  -y            : assume Yes on all queries\n');
  }
  let outDir = T.cwd, pw = '';
  const args = [];
  for (const x of a.slice(1)) {
    if (x.startsWith('-o')) outDir = normPath(expandEnv(x.slice(2), T.user), T.cwd);
    else if (x.startsWith('-p')) pw = x.slice(2);
    else if (x === '-y' || x === '-r') continue;
    else args.push(x);
  }
  const arch = args[0] ? normPath(expandEnv(args[0], T.user), T.cwd) : '';
  if (!arch) return io.print('Command Line Error:\nCannot find archive name');
  try {
    if (sub === 'l') {
      const w = need(arch, T.tok(), A.R);
      const entries = zipFlatEntries(zipGetTree(w.node));
      const lines = [
        `\n7-Zip 24.08 (x64)\nListing archive: ${arch}\n`,
        '   Date      Time    Attr         Size   Compressed  Name',
        '------------------- ----- ------------ ------------  ------------------------',
      ];
      let totS = 0, totP = 0;
      for (const e of entries) {
        totS += e.size; totP += e.packed;
        lines.push(`${fmtDT(e.mt, 'iso').slice(0, 19).replace('T', ' ')} ${e.dir ? 'D....' : '....A'} ${String(e.size).padStart(12)} ${String(e.packed).padStart(12)}  ${e.rel}`);
      }
      lines.push('------------------- ----- ------------ ------------  ------------------------');
      lines.push(`                          ${String(totS).padStart(12)} ${String(totP).padStart(12)}  ${entries.length} files`);
      return io.print(lines.join('\n'));
    }
    if (sub === 'a') {
      const inputs = args.slice(1).map(p => normPath(expandEnv(p, T.user), T.cwd));
      zipCreate(inputs, arch, T.tok(), { force: true, update: true, pw });
      return io.print(`\n7-Zip 24.08 (x64)\nCreating archive: ${arch}\n\nEverything is Ok`);
    }
    if (sub === 'x' || sub === 'e') {
      zipExtract(arch, outDir, T.tok(), { force: true, pw });
      return io.print(`\n7-Zip 24.08 (x64)\nExtracting archive: ${arch}\n\nEverything is Ok`);
    }
    io.print(`Unsupported command: ${sub}`);
  } catch (e) { io.print(`\nERROR: ${e.message}`); }
};

CMDS.tar = (T, a, io) => {
  if (!a.length || a.includes('/?') || a.includes('--help')) {
    return io.print('bsdtar 3.7.2 - libarchive 3.7.2\nUsage:\n  List:    tar -tf <archive.zip>\n  Extract: tar -xf <archive.zip> [-C <dir>]\n  Create:  tar -cf <archive.zip> <filenames...>');
  }
  let mode = '', arch = '', outDir = T.cwd;
  const rest = [];
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    if (x === '-C' && a[i + 1]) { outDir = normPath(expandEnv(a[++i], T.user), T.cwd); continue; }
    if (x.startsWith('-')) {
      if (x.includes('t')) mode = 't';
      if (x.includes('x')) mode = 'x';
      if (x.includes('c')) mode = 'c';
      if (x.includes('f') && a[i + 1] && !a[i + 1].startsWith('-')) arch = normPath(expandEnv(a[++i], T.user), T.cwd);
      continue;
    }
    if (!arch) arch = normPath(expandEnv(x, T.user), T.cwd);
    else rest.push(normPath(expandEnv(x, T.user), T.cwd));
  }
  if (!arch || !mode) return io.print('tar: Must specify one of -c, -t, -x and -f <archive>');
  try {
    if (mode === 't') {
      const w = need(arch, T.tok(), A.R);
      return io.print(zipFlatEntries(zipGetTree(w.node)).map(e => e.rel.replace(/\\/g, '/') + (e.dir ? '/' : '')).join('\n'));
    }
    if (mode === 'x') { zipExtract(arch, outDir, T.tok(), { force: true }); return; }
    if (mode === 'c') { zipCreate(rest, arch, T.tok(), { force: true }); return; }
  } catch (e) { io.print('tar: ' + e.message); }
};

// ===== 2) 7-Zip File Manager GUI =====
function open7Zip(c) {
  const tok = () => makeToken(c.user, c.elevated);
  const win = openWin({ title: '7-Zip File Manager', icon: 'sevenzip', app: '7zip', proc: c.pid, w: 820, h: 520 });
  // State: either browsing a real folder (zipPath = null) or inside a .zip archive (zipPath != null, inner = subpath)
  const st = { dir: userDir('Desktop'), zipPath: null, inner: '' };

  const parseLoc = raw => {
    raw = String(raw || '').replace(/^"(.*)"$/, '$1').trim();
    if (!raw) return;
    const zm = raw.match(/^(.*?\.zip)(?:\\(.*))?$/i);
    if (zm && getNode(normPath(zm[1], st.dir))) {
      const zp = canonical(normPath(zm[1], st.dir));
      st.zipPath = zp;
      st.dir = parentPath(zp);
      st.inner = (zm[2] || '').replace(/^\\+|\\+$/g, '');
      return;
    }
    const p = normPath(expandEnv(raw, c.user), st.dir);
    const n = getNode(p);
    if (n && !n.d && extOf(n.n) === 'zip') { st.zipPath = canonical(p); st.dir = parentPath(p); st.inner = ''; }
    else if (n && n.d) { st.dir = canonical(p); st.zipPath = null; st.inner = ''; }
    else errBox(`Cannot find '${raw}'.`, win, '7-Zip');
  };

  if (c.args) parseLoc(c.args);

  const addr = h('input', { value: '' });
  const status = h('div', { class: 'statusbar' });
  const addB = h('button', { onclick: () => addArchiveDlg() }, icon('plus'), 'Add');
  const extB = h('button', { onclick: () => extractDlg() }, icon('folderopen'), 'Extract');
  const testB = h('button', { onclick: () => testArchive() }, icon('ok'), 'Test');
  const delB = h('button', { onclick: () => delSelected() }, icon('del'), 'Delete');
  const infoB = h('button', { onclick: () => showInfo() }, icon('info'), 'Info');

  const lv = listView({
    multi: true, sortKey: 'name', keyOf: r => r.key,
    columns: [
      { key: 'name', label: 'Name', w: 290, sort: r => (r.dir ? '0' : '1') + lc(r.name) },
      { key: 'size', label: 'Size', w: 95, align: 'r', fmt: r => r.dir ? '' : fmtNum(r.size), sort: r => r.size || 0 },
      { key: 'packed', label: 'Packed Size', w: 105, align: 'r', fmt: r => r.packed == null ? '' : fmtNum(r.packed), sort: r => r.packed || 0 },
      { key: 'mt', label: 'Modified', w: 150, fmt: r => r.mt ? fmtDT(r.mt, 'xp') : '', sort: r => r.mt || 0 },
      { key: 'enc', label: 'Encrypted', w: 80 },
    ],
    iconOf: r => r.icon,
    onOpen: r => {
      if (st.zipPath) {
        if (r.dir) { st.inner = st.inner ? st.inner + '\\' + r.name : r.name; draw(); }
        else previewEntry(r);
      } else {
        if (r.dir) { st.dir = r.path; draw(); }
        else if (extOf(r.name) === 'zip') { st.zipPath = r.path; st.inner = ''; draw(); }
        else openPath(r.path);
      }
    },
    onSelect: () => syncBtns(),
  });

  const up = () => {
    if (st.zipPath) {
      if (st.inner) st.inner = st.inner.split('\\').slice(0, -1).join('\\');
      else st.zipPath = null;
      draw();
    } else {
      const p = parentPath(st.dir);
      if (p && p !== st.dir) { st.dir = p; draw(); }
    }
  };

  addr.addEventListener('keydown', e => { if (e.key === 'Enter') { parseLoc(addr.value); draw(); } });
  win.body.appendChild(h('div', { class: 'sz' },
    h('div', { class: 'sz-bar' }, addB, extB, testB, delB, infoB),
    h('div', { class: 'sz-addr' }, h('button', { class: 'btn sm', onclick: up, title: 'Up One Level' }, '↑'), addr),
    lv.el,
    status));

  function curLocStr() { return st.zipPath ? st.zipPath + (st.inner ? '\\' + st.inner : '\\') : st.dir; }
  function syncBtns() {
    const sel = lv.selected();
    addB.disabled = !!st.zipPath || !sel.length;
    extB.disabled = !st.zipPath && !(sel.length === 1 && extOf(sel[0].name) === 'zip');
    testB.disabled = extB.disabled;
    delB.disabled = !sel.length || !!st.zipPath;
  }
  function draw() {
    if (win.closed) return;
    addr.value = curLocStr();
    win.setTitle((st.zipPath ? baseName(st.zipPath) : st.dir) + ' - 7-Zip');
    let rows = [];
    if (st.zipPath) {
      const zn = getNode(st.zipPath);
      if (!zn) { st.zipPath = null; return draw(); }
      const sub = zipWalkTree(zipGetTree(zn), st.inner);
      if (sub && sub.d) {
        rows = Object.values(sub.c).map(ch => {
          const sz = ch.d ? 0 : fileSize(ch);
          return {
            key: ch.n, name: ch.n, dir: !!ch.d, node: ch,
            icon: ch.d ? 'folder' : fileIcon(ch),
            size: sz, packed: ch.d ? null : Math.max(32, Math.round(sz * 0.58)),
            mt: ch.mt, enc: zn.zipPw ? '+' : '-',
          };
        });
      }
    } else {
      try {
        rows = fsList(st.dir, tok(), ST.cfg.xp.hidden).map(n => ({
          key: n.n, name: n.n, path: joinPath(st.dir, n.n), dir: !!n.d, node: n,
          icon: n.d ? 'folder' : fileIcon(n),
          size: n.d ? 0 : fileSize(n), packed: extOf(n.n) === 'zip' ? fileSize(n) : null,
          mt: n.mt, enc: n.zipPw ? '+' : '',
        }));
      } catch (e) { errBox(e.message, win, '7-Zip'); }
    }
    lv.setRows(rows);
    syncBtns();
    clear(status).append(`${rows.length} object(s)`, st.zipPath ? 'Archive view' : '');
  }

  async function previewEntry(r) {
    const zn = getNode(st.zipPath);
    if (zn && zn.zipPw) {
      const pw = await promptBox({ title: 'Enter password', label: `Archive '${baseName(st.zipPath)}' is encrypted. Password:`, password: true, parent: win });
      if (pw == null) return;
      if (pw !== zn.zipPw) return errBox('Wrong password.', win, '7-Zip');
    }
    const txt = r.node.text != null ? r.node.text : `(Binary entry: ${r.name}, ${fmtBytesLong(r.size)})`;
    infoBox(txt, win, `${r.name} — ${baseName(st.zipPath)}`);
  }

  function addArchiveDlg() {
    const sel = lv.selected().filter(r => r.path);
    if (!sel.length) return;
    const defName = (sel.length === 1 ? sel[0].name.replace(/\.[^.]+$/, '') : (baseName(st.dir) || 'Archive')) + '.zip';
    dialogWin({ title: 'Add to Archive', parent: win, icon: 'sevenzip', w: 430, h: 250, build(dwin, done) {
      const archInp = h('input', { value: joinPath(st.dir, defName), style: { flex: 1 } });
      const pwInp = h('input', { type: 'password', placeholder: 'Optional password' });
      const go = async () => {
        try {
          await withAdmin(t => zipCreate(sel.map(x => x.path), archInp.value.trim(), t, { force: true, pw: pwInp.value }), dwin, 'Access Denied');
          done(true); draw();
        } catch (e) { errBox(e.message, dwin, '7-Zip'); }
      };
      dwin.body.appendChild(h('div', { class: 'dlg' },
        h('div', { class: 'form' }, 'Archive:', archInp, 'Archive format:', h('b', null, 'zip'), 'Encryption (password):', pwInp),
        h('div', { style: { flex: 1 } }),
        h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: go }, 'OK'), h('button', { class: 'btn', onclick: () => done(null) }, 'Cancel'))));
    } });
  }

  function extractDlg() {
    const zp = st.zipPath || (lv.selected()[0] && lv.selected()[0].path);
    if (!zp) return;
    extractWizard(zp, win);
  }

  async function testArchive() {
    const zp = st.zipPath || (lv.selected()[0] && lv.selected()[0].path);
    const zn = zp && getNode(zp);
    if (!zn) return;
    if (zn.zipPw) {
      const pw = await promptBox({ title: 'Enter password', label: 'Enter password to test encrypted archive:', password: true, parent: win });
      if (pw == null) return;
      if (pw !== zn.zipPw) return errBox('Data Error in encrypted file. Wrong password?', win, '7-Zip');
    }
    const entries = zipFlatEntries(zipGetTree(zn));
    infoBox(`Testing archive: ${zp}\n\nFolders: ${entries.filter(e => e.dir).length}\nFiles: ${entries.filter(e => !e.dir).length}\nCompressed size: ${fmtBytesLong(fileSize(zn))}\n\nThere are no errors.`, win, '7-Zip — Test Archive');
  }

  function showInfo() {
    const zp = st.zipPath || (lv.selected()[0] && lv.selected()[0].path);
    if (zp && extOf(zp) === 'zip') {
      const zn = getNode(zp);
      const entries = zipFlatEntries(zipGetTree(zn));
      const raw = entries.reduce((a, e) => a + e.size, 0);
      return infoBox(`Archive: ${zp}\nType: zip\nPhysical Size: ${fmtBytesLong(fileSize(zn))}\nUnpacked Size: ${fmtBytesLong(raw)}\nFiles: ${entries.filter(e => !e.dir).length}\nEncrypted: ${zn.zipPw ? 'Yes (ZipCrypto/AES)' : 'No'}`, win, 'Archive Properties');
    }
    const s = lv.selected()[0];
    if (s && s.path) showProps(s.path, win);
  }

  function delSelected() {
    const sel = lv.selected().filter(r => r.path);
    if (sel.length) deletePaths(sel.map(x => x.path), win);
  }

  win.on('fs', () => draw());
  draw();
  return win;
}

// ===== 3) Notepad++ (Multi-tab code/log editor with line numbers & Regex Find/Replace) =====
function nppLangOf(path) {
  const e = extOf(path || '');
  return { ps1: 'PowerShell', bat: 'Batch', cmd: 'Batch', reg: 'Registry', ini: 'INI / Config', xml: 'XML', html: 'HTML', json: 'JSON', js: 'JavaScript', log: 'Log File', csv: 'CSV', md: 'Markdown' }[e] || 'Normal text file';
}

function openNotepadPP(c) {
  const tok = () => makeToken(c.user, c.elevated);
  const arg = c.args ? String(c.args).replace(/^"(.*)"$/, '$1').trim() : '';
  const ex = existingWin('npp');
  if (ex) {
    const p = procByPid(c.pid); if (p) killProc(p.pid);
    restoreFromMin(ex);
    if (arg && ex.openFile) ex.openFile(normPath(expandEnv(arg, c.user), c.cwd || userDir()));
    return ex;
  }

  const st = { tabs: [], cur: 0, seq: 1, wrap: false, fontPx: 13, findOpen: false, replaceMode: false };
  const win = openWin({ title: 'Notepad++', icon: 'npp', app: 'npp', proc: c.pid, w: 860, h: 560 });
  win.__openFiles = () => st.tabs.map(t => t.path).filter(Boolean);

  const tabBar = h('div', { class: 'npp-tabs' });
  const findBar = h('div', { class: 'npp-find', style: { display: 'none' } });
  const gutter = h('div', { class: 'npp-gutter' }, '1');
  const ta = h('textarea', { spellcheck: 'false' });
  const sb = h('div', { class: 'statusbar' },
    h('span', { class: 'lang grow' }, 'Normal text file'),
    h('span', { class: 'len' }, 'length : 0  lines : 1'),
    h('span', { class: 'pos' }, 'Ln : 1  Col : 1'),
    h('span', { class: 'zm' }, '100%'),
    h('span', null, 'Windows (CR LF)'),
    h('span', null, 'UTF-8'));

  const curTab = () => st.tabs[st.cur];
  const syncBuffer = () => { const t = curTab(); if (t) t.text = ta.value; };

  function addTab(path, text = '', saved = '') {
    if (path) {
      const idx = st.tabs.findIndex(t => t.path && lc(t.path) === lc(path));
      if (idx >= 0) { switchTab(idx); return; }
    }
    const label = path ? baseName(path) : `new ${st.seq++}`;
    st.tabs.push({ id: Math.random().toString(36).slice(2), label, path: path || null, text, saved });
    switchTab(st.tabs.length - 1);
  }

  function switchTab(i) {
    if (!st.tabs.length) addTab(null, '', '');
    st.cur = clamp(i, 0, st.tabs.length - 1);
    const t = curTab();
    ta.value = t.text;
    drawTabs();
    updateEditorMeta();
    ta.focus();
  }

  async function closeTab(i) {
    const t = st.tabs[i];
    if (!t) return;
    if (i === st.cur) syncBuffer();
    if (t.text !== t.saved) {
      const r = await msgBox({ title: 'Save', text: `Save file "${t.path || t.label}" ?`, parent: win, buttons: ['Yes', 'No', 'Cancel'] });
      if (r === 'Cancel') return;
      if (r === 'Yes') { st.cur = i; ta.value = t.text; if (!(await saveTab(false))) return; }
    }
    st.tabs.splice(i, 1);
    if (!st.tabs.length) addTab(null, '', '');
    else switchTab(Math.min(st.cur, st.tabs.length - 1));
  }

  function drawTabs() {
    clear(tabBar);
    st.tabs.forEach((t, i) => {
      const dirty = (i === st.cur ? ta.value : t.text) !== t.saved;
      const tb = h('div', { class: 'npp-tab' + (i === st.cur ? ' on' : ''), onclick: () => { syncBuffer(); switchTab(i); } },
        h('span', { class: 'tx' }, (dirty ? '* ' : '') + (t.path ? baseName(t.path) : t.label)),
        h('button', { class: 'x', title: 'Close tab', onclick: e => { e.stopPropagation(); closeTab(i); } }, '×'));
      tabBar.appendChild(tb);
    });
    const cur = curTab();
    if (cur) {
      const dirty = ta.value !== cur.saved;
      win.setTitle(`${dirty ? '*' : ''}${cur.path || cur.label} - Notepad++`);
    }
  }

  function updateEditorMeta() {
    const lines = ta.value.split('\n').length;
    let nums = '';
    for (let i = 1; i <= lines; i++) nums += i + (i < lines ? '\n' : '');
    gutter.textContent = nums;
    gutter.scrollTop = ta.scrollTop;
    const before = ta.value.slice(0, ta.selectionStart).split('\n');
    $('.lang', sb).textContent = nppLangOf(curTab() && curTab().path);
    $('.len', sb).textContent = `length : ${ta.value.length}   lines : ${lines}`;
    $('.pos', sb).textContent = `Ln : ${before.length}   Col : ${before[before.length - 1].length + 1}`;
    $('.zm', sb).textContent = Math.round(st.fontPx / 13 * 100) + '%';
  }

  async function openFile(p) {
    if (!p) {
      p = await fileDialog({ mode: 'open', parent: win, path: (curTab() && curTab().path) ? parentPath(curTab().path) : userDir(), tok: tok() });
      if (!p) return;
    }
    try {
      const n = getNode(p);
      if (!n) return errBox(`Cannot open file "${p}".`, win, 'Notepad++');
      const txt = fsRead(p, tok());
      const content = txt != null ? txt : binText(n);
      const cp = canonical(p);
      // reuse single untouched empty tab
      if (st.tabs.length === 1 && !st.tabs[0].path && st.tabs[0].text === '' && ta.value === '') st.tabs.pop();
      addTab(cp, content, content);
      recentAdd(cp);
    } catch (e) { errBox(e.message, win, 'Notepad++'); }
  }
  win.openFile = openFile;

  async function saveTab(saveAs) {
    syncBuffer();
    const t = curTab();
    if (!t) return false;
    let p = t.path;
    if (saveAs || !p) {
      p = await fileDialog({ mode: 'save', parent: win, ext: '.txt', name: p ? baseName(p) : t.label + '.txt', path: p ? parentPath(p) : userDir('Documents'), tok: tok() });
      if (!p) return false;
    }
    try {
      await withAdmin(tk => fsWrite(p, ta.value, tk), win, 'File Access Denied');
      t.path = canonical(p); t.label = baseName(t.path); t.saved = ta.value;
      drawTabs(); updateEditorMeta();
      return true;
    } catch (e) { await errBox(e.message, win, 'Notepad++'); return false; }
  }

  async function saveAll() {
    syncBuffer();
    const prev = st.cur;
    for (let i = 0; i < st.tabs.length; i++) {
      if (st.tabs[i].text !== st.tabs[i].saved) { switchTab(i); await saveTab(false); }
    }
    switchTab(prev);
  }

  // Find / Replace bar (supports plain & RegExp)
  const fInp = h('input', { placeholder: 'Find what...' });
  const rInp = h('input', { placeholder: 'Replace with...' });
  const rxCk = h('input', { type: 'checkbox' });
  const csCk = h('input', { type: 'checkbox' });
  const fMsg = h('span', { class: 'small muted' });

  const buildRegex = globalFlag => {
    const q = fInp.value;
    if (!q) return null;
    const flags = (globalFlag ? 'g' : '') + (csCk.checked ? '' : 'i');
    const pat = rxCk.checked ? q : q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    try { return new RegExp(pat, flags); } catch (e) { fMsg.textContent = 'Invalid regex'; return null; }
  };

  const findNext = () => {
    const re = buildRegex(true);
    if (!re) return;
    re.lastIndex = ta.selectionEnd;
    let m = re.exec(ta.value);
    if (!m) { re.lastIndex = 0; m = re.exec(ta.value); }
    if (!m) { fMsg.textContent = '0 matches'; return; }
    ta.focus();
    ta.setSelectionRange(m.index, m.index + m[0].length);
    fMsg.textContent = `Match at pos ${m.index + 1}`;
    updateEditorMeta();
  };

  const countMatches = () => {
    const re = buildRegex(true);
    if (!re) return;
    const matches = ta.value.match(re) || [];
    fMsg.textContent = `${matches.length} match${matches.length === 1 ? '' : 'es'}`;
  };

  const replaceOne = () => {
    const re = buildRegex(false);
    if (!re) return;
    const sel = ta.value.slice(ta.selectionStart, ta.selectionEnd);
    if (sel && re.test(sel)) {
      const rep = sel.replace(re, rInp.value);
      ta.setRangeText(rep, ta.selectionStart, ta.selectionEnd, 'end');
      syncBuffer(); drawTabs(); updateEditorMeta();
    }
    findNext();
  };

  const replaceAll = () => {
    const re = buildRegex(true);
    if (!re) return;
    const matches = ta.value.match(re) || [];
    ta.value = ta.value.replace(re, rInp.value);
    syncBuffer(); drawTabs(); updateEditorMeta();
    fMsg.textContent = `Replaced ${matches.length} occurrence(s)`;
  };

  function toggleFind(rep) {
    st.findOpen = true;
    st.replaceMode = !!rep;
    clear(findBar);
    findBar.style.display = 'flex';
    findBar.append(
      'Find:', fInp,
      rep ? ['Replace:', rInp] : null,
      h('button', { class: 'btn sm primary', onclick: findNext }, 'Find Next'),
      h('button', { class: 'btn sm', onclick: countMatches }, 'Count'),
      rep ? [h('button', { class: 'btn sm', onclick: replaceOne }, 'Replace'), h('button', { class: 'btn sm', onclick: replaceAll }, 'Replace All')] : null,
      h('label', { class: 'ck' }, csCk, 'Match case'),
      h('label', { class: 'ck' }, rxCk, 'RegExp'),
      fMsg,
      h('button', { class: 'btn sm', style: { marginLeft: 'auto' }, onclick: () => { st.findOpen = false; findBar.style.display = 'none'; ta.focus(); } }, '✕')
    );
    fInp.focus(); fInp.select();
  }
  fInp.addEventListener('keydown', e => { if (e.key === 'Enter') findNext(); if (e.key === 'Escape') { findBar.style.display = 'none'; ta.focus(); } });

  const setZoom = px => {
    st.fontPx = clamp(px, 10, 24);
    ta.style.fontSize = gutter.style.fontSize = st.fontPx + 'px';
    updateEditorMeta();
  };

  const mb = menuBar([
    { label: 'File', items: () => [
      { label: 'New', kb: 'Ctrl+N', action: () => { syncBuffer(); addTab(null, '', ''); } },
      { label: 'Open...', kb: 'Ctrl+O', action: () => openFile() },
      { label: 'Save', kb: 'Ctrl+S', action: () => saveTab(false) },
      { label: 'Save As...', action: () => saveTab(true) },
      { label: 'Save All', action: saveAll },
      { label: 'Close Tab', kb: 'Ctrl+W', action: () => closeTab(st.cur) },
      { sep: 1 }, { label: 'Exit', action: () => win.close() }] },
    { label: 'Edit', items: () => [
      { label: 'Select All', kb: 'Ctrl+A', action: () => { ta.focus(); ta.select(); } },
      { label: 'UPPERCASE Selection', action: () => { const s = ta.selectionStart, e = ta.selectionEnd; ta.setRangeText(ta.value.slice(s, e).toUpperCase(), s, e, 'select'); syncBuffer(); drawTabs(); } },
      { label: 'lowercase Selection', action: () => { const s = ta.selectionStart, e = ta.selectionEnd; ta.setRangeText(ta.value.slice(s, e).toLowerCase(), s, e, 'select'); syncBuffer(); drawTabs(); } },
      { label: 'Insert Date/Time', kb: 'F5', action: () => { ta.setRangeText(fmtDT(Date.now(), 'longdt'), ta.selectionStart, ta.selectionEnd, 'end'); syncBuffer(); drawTabs(); updateEditorMeta(); } }] },
    { label: 'Search', items: () => [
      { label: 'Find...', kb: 'Ctrl+F', action: () => toggleFind(false) },
      { label: 'Replace...', kb: 'Ctrl+H', action: () => toggleFind(true) }] },
    { label: 'View', items: () => [
      { label: 'Word wrap', check: st.wrap, action: () => { st.wrap = !st.wrap; ta.classList.toggle('wrap', st.wrap); } },
      { label: 'Zoom In', kb: 'Ctrl++', action: () => setZoom(st.fontPx + 1) },
      { label: 'Zoom Out', kb: 'Ctrl+-', action: () => setZoom(st.fontPx - 1) },
      { label: 'Restore Default Zoom', action: () => setZoom(13) }] },
  ]);

  const tools = h('div', { class: 'npp-tools' },
    h('button', { onclick: () => { syncBuffer(); addTab(null, '', ''); }, title: 'New Tab (Ctrl+N)' }, icon('plus'), 'New'),
    h('button', { onclick: () => openFile(), title: 'Open (Ctrl+O)' }, icon('folderopen'), 'Open'),
    h('button', { onclick: () => saveTab(false), title: 'Save (Ctrl+S)' }, icon('save'), 'Save'),
    h('button', { onclick: () => toggleFind(false), title: 'Find (Ctrl+F)' }, icon('search'), 'Find'),
    h('button', { onclick: () => toggleFind(true), title: 'Replace (Ctrl+H)' }, icon('rename'), 'Replace'),
    h('button', { onclick: () => { st.wrap = !st.wrap; ta.classList.toggle('wrap', st.wrap); }, title: 'Toggle Word Wrap' }, 'Wrap'),
    h('button', { onclick: () => setZoom(st.fontPx + 1), title: 'Zoom In' }, 'A+'),
    h('button', { onclick: () => setZoom(st.fontPx - 1), title: 'Zoom Out' }, 'A-'));

  ta.addEventListener('scroll', () => { gutter.scrollTop = ta.scrollTop; });
  ta.addEventListener('input', () => { syncBuffer(); drawTabs(); updateEditorMeta(); });
  ta.addEventListener('keyup', updateEditorMeta);
  ta.addEventListener('click', updateEditorMeta);
  ta.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && lc(e.key) === 's') { e.preventDefault(); saveTab(false); }
    if ((e.ctrlKey || e.metaKey) && lc(e.key) === 'o') { e.preventDefault(); openFile(); }
    if ((e.ctrlKey || e.metaKey) && lc(e.key) === 'n') { e.preventDefault(); syncBuffer(); addTab(null, '', ''); }
    if ((e.ctrlKey || e.metaKey) && lc(e.key) === 'w') { e.preventDefault(); closeTab(st.cur); }
    if ((e.ctrlKey || e.metaKey) && lc(e.key) === 'f') { e.preventDefault(); toggleFind(false); }
    if ((e.ctrlKey || e.metaKey) && lc(e.key) === 'h') { e.preventDefault(); toggleFind(true); }
    if (e.key === 'Tab') { e.preventDefault(); const s = ta.selectionStart; ta.setRangeText('    ', s, ta.selectionEnd, 'end'); syncBuffer(); drawTabs(); updateEditorMeta(); }
  });
  tabBar.addEventListener('dblclick', e => { if (e.target === tabBar) { syncBuffer(); addTab(null, '', ''); } });

  win.body.appendChild(h('div', { class: 'npp-wrap' }, mb, tools, tabBar, findBar, h('div', { class: 'npp-ed' }, gutter, ta), sb));
  addTab(null, '', '');
  if (arg) openFile(normPath(expandEnv(arg, c.user), c.cwd || userDir()));
  return win;
}

// ===== 4) Global Windows 11 Keyboard Shortcuts =====
{
  let deskRestoreSet = null;
  document.addEventListener('keydown', e => {
    if (!RT.on || !RT.session || RT.locked || document.querySelector('.uac-cover')) return;
    if (e.ctrlKey && e.shiftKey && e.key === 'Escape') { e.preventDefault(); launchApp('taskmgr'); return; }
    if (e.altKey && e.key === 'F4' && WM.active && !WM.active.modal) { e.preventDefault(); closeWin(WM.active); return; }
    if (e.altKey && e.key === 'Tab') {
      const list = WM.wins.filter(w => w.taskbar && !w.closed);
      if (list.length > 1) {
        e.preventDefault();
        if (typeof closeTaskView === 'function') closeTaskView();
        const i = list.indexOf(WM.active);
        restoreFromMin(list[(i + 1) % list.length]);
      }
      return;
    }
    const winCombo = e.metaKey || (e.ctrlKey && e.altKey);
    if (!winCombo) return;
    if (e.key === 'Tab') { e.preventDefault(); if (typeof toggleTaskView === 'function') toggleTaskView(); return; }
    const k = lc(e.key);
    if (k === 'e') { e.preventDefault(); openExplorer('Home'); }
    else if (k === 's' && e.shiftKey) { e.preventDefault(); launchApp('snipping', { mode: 'region' }); }
    else if (k === 'r') { e.preventDefault(); runDialog(); }
    else if (k === 'i') { e.preventDefault(); openSettings(''); }
    else if (k === 'l') { e.preventDefault(); lockWorkstation(); }
    else if (k === 'd') {
      e.preventDefault();
      if (typeof closeTaskView === 'function') closeTaskView();
      const vis = WM.wins.filter(w => !w.min && !w.closed && w.taskbar);
      if (vis.length) { deskRestoreSet = vis; vis.forEach(w => minimizeWin(w)); }
      else if (deskRestoreSet) { deskRestoreSet.filter(w => !w.closed).forEach(w => restoreFromMin(w)); deskRestoreSet = null; }
    } else if (WM.active && !WM.active.dialog) {
      const sn = WM.active.snapped;
      if (e.key === 'ArrowLeft') { e.preventDefault(); snapWin(WM.active, 'left'); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); snapWin(WM.active, 'right'); }
      else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (sn === 'left') snapWin(WM.active, 'tl');
        else if (sn === 'right') snapWin(WM.active, 'tr');
        else if (sn === 'bl') snapWin(WM.active, 'left');
        else if (sn === 'br') snapWin(WM.active, 'right');
        else snapWin(WM.active, 'max');
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (sn === 'left') snapWin(WM.active, 'bl');
        else if (sn === 'right') snapWin(WM.active, 'br');
        else if (sn === 'tl') snapWin(WM.active, 'left');
        else if (sn === 'tr') snapWin(WM.active, 'right');
        else if (WM.active.max || sn) snapWin(WM.active, 'restore');
        else minimizeWin(WM.active);
      }
    }
  });
}
