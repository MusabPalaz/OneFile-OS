// ---------- Sysinternals Tools: Process Explorer & Autoruns ----------

function peBuildProcessTree(procs, collapsedSet) {
  const list = Array.isArray(procs) ? procs : [];
  const byPid = new Map(list.map(p => [p.pid, p]));
  const kidsMap = new Map();
  const roots = [];

  for (const p of list) {
    const parent = p.ppid && p.ppid !== p.pid ? byPid.get(p.ppid) : null;
    if (parent) {
      if (!kidsMap.has(parent.pid)) kidsMap.set(parent.pid, []);
      kidsMap.get(parent.pid).push(p);
    } else {
      roots.push(p);
    }
  }

  const sortFn = (a, b) => {
    if (a.pid === 4 && b.pid !== 4) return -1;
    if (b.pid === 4 && a.pid !== 4) return 1;
    return (a.pid || 0) - (b.pid || 0);
  };
  roots.sort(sortFn);
  for (const arr of kidsMap.values()) arr.sort(sortFn);

  const out = [];
  const seen = new Set();
  function walkTree(p, depth) {
    if (!p || seen.has(p.pid)) return;
    seen.add(p.pid);
    const kids = kidsMap.get(p.pid) || [];
    out.push({ proc: p, depth, hasKids: kids.length > 0, childCount: kids.length });
    if (collapsedSet && collapsedSet.has(p.pid)) return;
    for (const ch of kids) walkTree(ch, depth + 1);
  }
  for (const r of roots) walkTree(r, 0);
  for (const p of list) if (!seen.has(p.pid)) walkTree(p, 0);
  return out;
}

function peVerifyInfo(proc) {
  const pPath = (proc && proc.path) || '';
  const nd = pPath ? getNode(pPath) : null;
  const sysDir = /\\windows\\(system32|syswow64|explorer\.exe|winsxs|servicing)/i.test(pPath) || /^(System|Registry|Memory Compression)$/i.test((proc && proc.name) || '');
  const sig = (nd && (nd.sig || nd.pub)) || '';
  if (sig) return { verified: true, signer: `(Verified) ${sig}`, suspicious: false };
  if (sysDir) return { verified: true, signer: '(Verified) Microsoft Windows', suspicious: false };
  const userLoc = /\\users\\|\\temp\\|\\downloads\\|\\appdata\\/i.test(pPath);
  return { verified: false, signer: 'Not Verified', suspicious: userLoc };
}

function openProcExp(c) {
  const ex = existingWin('procexp');
  if (ex) {
    const p = c && c.pid ? procByPid(c.pid) : null;
    if (p) killProc(p.pid);
    restoreFromMin(ex);
    return ex;
  }
  const win = openWin({
    title: 'Process Explorer - Sysinternals',
    icon: 'procexp',
    app: 'procexp',
    proc: c && c.pid,
    w: 1000,
    h: 640,
    minW: 680,
    minH: 420,
  });

  let filterQ = '';
  let showLower = true;
  let selPid = null;
  const collapsed = new Set();
  let lowerTab = 'details';

  const fltInp = h('input', { placeholder: 'Filter processes (name, PID, user, cmdline)...' });
  const fltClr = h('button', { class: 'btn sm hidden', type: 'button', onclick: () => { fltInp.value = ''; filterQ = ''; fltClr.classList.add('hidden'); drawTree(); } }, '×');
  const bLower = h('button', { class: 'btn sm on', type: 'button', onclick: () => { showLower = !showLower; bLower.classList.toggle('on', showLower); drawLower(); } }, 'Lower Pane');
  const bKill = h('button', { class: 'btn sm', type: 'button', onclick: () => killSelected(false) }, 'Kill Process');
  const bKillTree = h('button', { class: 'btn sm', type: 'button', onclick: () => killSelected(true) }, 'Kill Tree');
  const bLoc = h('button', { class: 'btn sm', type: 'button', onclick: () => { const p = procByPid(selPid); if (p && p.path && getNode(p.path)) openExplorer(parentPath(p.path), baseName(p.path)); } }, 'Open Location');
  const bHash = h('button', { class: 'btn sm', type: 'button', onclick: () => { const p = procByPid(selPid); if (p && p.path && getNode(p.path)) showFileHashDialog(p.path, win); } }, 'SHA-256');
  const bRef = h('button', { class: 'btn sm', type: 'button', onclick: () => { drawTree(); drawLower(); } }, icon('refresh'), 'Refresh');

  const toolbar = h('div', { class: 'pe-bar' },
    h('div', { class: 'pe-srch' }, icon('search'), fltInp, fltClr),
    bRef, bLower, bKill, bKillTree, bLoc, bHash);

  const tblWrap = h('div', { class: 'pe-tree-wrap' });
  const lowerHdr = h('div', { class: 'pe-lower-tabs' });
  const lowerBody = h('div', { class: 'pe-lower-body' });
  const lowerPane = h('div', { class: 'pe-lower' }, lowerHdr, lowerBody);
  const statusEl = h('div', { class: 'statusbar pe-stat' });

  win.body.appendChild(h('div', { class: 'pe-app' }, toolbar, tblWrap, lowerPane, statusEl));

  fltInp.addEventListener('input', () => {
    filterQ = lc(fltInp.value.trim());
    fltClr.classList.toggle('hidden', !filterQ);
    drawTree();
  });

  function collectTreePids(pid, out = []) {
    out.push(pid);
    for (const p of RT.procs) {
      if (p.ppid === pid && p.pid !== pid && !out.includes(p.pid)) collectTreePids(p.pid, out);
    }
    return out;
  }

  async function killSelected(withTree) {
    const p = procByPid(selPid);
    if (!p) return;
    if (p.crit || CRITICAL.includes(lc(p.name))) {
      const ans = await msgBox({ title: 'Process Explorer', text: `${p.name} is a critical system process. Terminating it may make Windows unstable. Continue?`, icon: 'warn', parent: win, buttons: ['OK', 'Cancel'] });
      if (ans !== 'OK') return;
    }
    const pids = withTree ? collectTreePids(p.pid).reverse() : [p.pid];
    for (const id of pids) killProc(id, 'kill');
    if (selPid && !procByPid(selPid)) selPid = null;
    drawTree();
    drawLower();
  }

  function rowClass(p, ver) {
    if (ver.suspicious) return 'pe-warn';
    if (p.svcs && p.svcs.length) return 'pe-svc';
    if (p.user === 'SYSTEM' || /^(DWM|UMFD)-/.test(p.user || '')) return 'pe-sys';
    return 'pe-own';
  }

  function openRowMenu(e, p) {
    e.preventDefault();
    e.stopPropagation();
    selPid = p.pid;
    drawTree();
    drawLower();
    contextMenu(e.clientX, e.clientY, [
      { label: 'Kill Process', icon: 'del', action: () => killSelected(false) },
      { label: 'Kill Process Tree', icon: 'del', action: () => killSelected(true) },
      { sep: 1 },
      { label: 'Calculate SHA-256', icon: 'chip', disabled: !(p.path && getNode(p.path)), action: () => showFileHashDialog(p.path, win) },
      { label: 'Open file location', icon: 'folder', disabled: !(p.path && getNode(p.path)), action: () => openExplorer(parentPath(p.path), baseName(p.path)) },
      { label: 'Copy Command Line', icon: 'copy', action: () => { copyText(p.cmd || p.path || p.name); toast({ app: 'Process Explorer', icon: 'procexp', title: 'Copied', text: p.name + ' command line' }); } },
    ]);
  }

  function drawTree() {
    const rows = peBuildProcessTree(RT.procs, filterQ ? null : collapsed);
    const visRows = filterQ
      ? rows.filter(r => lc(`${r.proc.name} ${r.proc.pid} ${r.proc.user} ${r.proc.cmd || ''} ${procLabel(r.proc)}`).includes(filterQ))
      : rows;

    const tb = h('tbody');
    for (const r of visRows) {
      const p = r.proc;
      const ver = peVerifyInfo(p);
      const isSel = selPid === p.pid;
      const carets = r.hasKids && !filterQ
        ? h('button', {
          class: 'pe-exp', type: 'button',
          onclick: ev => {
            ev.stopPropagation();
            if (collapsed.has(p.pid)) collapsed.delete(p.pid); else collapsed.add(p.pid);
            drawTree();
          },
        }, collapsed.has(p.pid) ? '▸' : '▾')
        : h('span', { class: 'pe-exp-sp' });

      const icName = p.kind === 'app' && APPS[p.app] ? APPS[p.app].icon : ((p.svcs && p.svcs.length) ? 'services' : 'exe');
      const tr = h('tr', {
        class: rowClass(p, ver) + (isSel ? ' sel' : ''),
        'data-pid': String(p.pid),
        onclick: () => { selPid = p.pid; drawTree(); drawLower(); },
        oncontextmenu: e => openRowMenu(e, p),
      },
      h('td', { class: 'pe-name-col' },
        h('div', { class: 'pe-indent', style: { paddingLeft: (filterQ ? 4 : r.depth * 14 + 4) + 'px' } },
          carets, icon(icName), h('span', { class: 'pe-pn' }, p.name))),
      h('td', { class: 'r' }, String(p.pid)),
      h('td', { class: 'r' }, (p.cpu || 0).toFixed(1) + '%'),
      h('td', { class: 'r' }, fmtNum(p.mem || 0) + ' K'),
      h('td', null, p.user || ''),
      h('td', { class: ver.verified ? 'pe-ver' : 'pe-unver' }, ver.signer),
      h('td', null, procLabel(p)),
      h('td', { class: 'pe-cmd', title: p.cmd || p.path || '' }, p.cmd || p.path || ''));
      tb.appendChild(tr);
    }

    const tbl = h('table', { class: 'pe-tbl' },
      h('thead', null, h('tr', null,
        h('th', null, 'Process'), h('th', { class: 'r' }, 'PID'), h('th', { class: 'r' }, 'CPU'),
        h('th', { class: 'r' }, 'Private Bytes'), h('th', null, 'User Name'), h('th', null, 'Verified Signer'),
        h('th', null, 'Description'), h('th', null, 'Command Line'))),
      tb);
    clear(tblWrap);
    tblWrap.appendChild(tbl);

    const hasSel = !!procByPid(selPid);
    bKill.disabled = !hasSel;
    bKillTree.disabled = !hasSel;
    bLoc.disabled = !hasSel;
    bHash.disabled = !hasSel;
    statusEl.textContent = `Processes: ${visRows.length}/${RT.procs.length}  ·  CPU: ${(RT.cpuTotal || 0).toFixed(1)}%  ·  Commit: ${fmtNum(procMemKB())} KB`;
  }

  function drawLower() {
    lowerPane.classList.toggle('hidden', !showLower);
    if (!showLower) return;
    clear(lowerHdr);
    for (const [k, lbl] of [['details', 'Details & Hashes'], ['net', 'Connections'], ['svcs', 'Services']]) {
      lowerHdr.appendChild(h('button', {
        class: 'pe-ltab' + (lowerTab === k ? ' on' : ''), type: 'button',
        onclick: () => { lowerTab = k; drawLower(); },
      }, lbl));
    }
    clear(lowerBody);
    const p = procByPid(selPid);
    if (!p) {
      lowerBody.appendChild(h('div', { class: 'small muted', style: { padding: '12px' } }, 'Select a process to inspect its hashes, command line, network connections, and hosted services.'));
      return;
    }

    if (lowerTab === 'details') {
      const parent = procByPid(p.ppid);
      const ver = peVerifyInfo(p);
      const tok = curToken(true);
      let s256 = '-', s1 = '-', sm5 = '-';
      if (p.path && getNode(p.path)) {
        try {
          s256 = hashFile(p.path, tok, 'SHA256');
          s1 = hashFile(p.path, tok, 'SHA1');
          sm5 = hashFile(p.path, tok, 'MD5');
        } catch (e) {}
      }
      const kv = (lbl, val, copyable) => h('div', { class: 'pe-kv' },
        h('span', { class: 'pe-k' }, lbl),
        h('span', { class: 'pe-v' }, val || '-'),
        copyable && val && val !== '-' ? h('button', { class: 'btn sm', type: 'button', onclick: () => { copyText(val); toast({ app: 'Process Explorer', icon: 'procexp', title: 'Copied', text: lbl }); } }, 'Copy') : null);
      lowerBody.appendChild(h('div', { class: 'pe-det-grid' },
        kv('Image Path:', p.path || p.name, true),
        kv('Command Line:', p.cmd || p.path || p.name, true),
        kv('Parent Process:', parent ? `${parent.name} (${parent.pid})` : `PID ${p.ppid || 0}`),
        kv('Integrity / User:', `${p.user === 'SYSTEM' ? 'System' : p.elevated ? 'High' : 'Medium'}  ·  ${p.user || ''}`),
        kv('Verified Signer:', ver.signer),
        kv('SHA-256:', s256, true),
        kv('SHA-1:', s1, true),
        kv('MD5:', sm5, true)));
    } else if (lowerTab === 'net') {
      const conns = connections().filter(x => x.pid === p.pid);
      if (!conns.length) {
        lowerBody.appendChild(h('div', { class: 'small muted', style: { padding: '12px' } }, `No active TCP/UDP endpoints for ${p.name} (PID ${p.pid}).`));
        return;
      }
      const tb = h('tbody');
      for (const x of conns) {
        const idx = x.la.lastIndexOf(':');
        const port = idx >= 0 ? x.la.slice(idx + 1) : '';
        tb.appendChild(h('tr', null, h('td', null, x.proto), h('td', null, x.la), h('td', null, x.ra), h('td', null, x.state), h('td', null, portFirewallStatus(port, x.proto))));
      }
      lowerBody.appendChild(h('table', { class: 'pe-sub-tbl' },
        h('thead', null, h('tr', null, h('th', null, 'Proto'), h('th', null, 'Local Address'), h('th', null, 'Remote Address'), h('th', null, 'State'), h('th', null, 'Firewall'))),
        tb));
    } else {
      const svcs = (p.svcs || []).map(nm => SVCS.find(s => lc(s.name) === lc(nm)) || { name: nm, disp: nm, desc: '' });
      if (!svcs.length) {
        lowerBody.appendChild(h('div', { class: 'small muted', style: { padding: '12px' } }, `${p.name} does not host any Windows services.`));
        return;
      }
      const tb = h('tbody');
      for (const s of svcs) {
        tb.appendChild(h('tr', null, h('td', null, s.name), h('td', null, s.disp), h('td', null, RT.svc[s.name] || 'Stopped'), h('td', null, s.desc || '')));
      }
      lowerBody.appendChild(h('table', { class: 'pe-sub-tbl' },
        h('thead', null, h('tr', null, h('th', null, 'Service'), h('th', null, 'Display Name'), h('th', null, 'Status'), h('th', null, 'Description'))),
        tb));
    }
  }

  drawTree();
  drawLower();
  win.subs.push(bus.on('procs', () => { if (!win.closed) { drawTree(); drawLower(); } }));
  const timer = setInterval(() => { if (!win.closed) drawTree(); }, 2000);
  win.subs.push(() => clearInterval(timer));
  return win;
}

// ---------- Sysinternals Autoruns ----------
function arCollectEntries(user) {
  user = user || (RT.session && RT.session.user) || MASTER;
  const hk = hivePath(user);
  const out = [];

  const pubVerify = (imgPath, fallbackPub) => {
    const clean = (imgPath || '').replace(/^"(.*)"$/, '$1').trim();
    const nd = clean ? getNode(clean) : null;
    const pub = (nd && (nd.sig || nd.pub)) || fallbackPub || (/\\windows\\(system32|explorer\.exe|defender)/i.test(clean) ? 'Microsoft Corporation' : '');
    const verified = !!(nd && (nd.sig || nd.pub)) || (/\\windows\\system32\\|^%windir%\\system32\\|^%systemroot%\\system32\\/i.test(clean) && !!nd) || /microsoft/i.test(pub);
    return {
      pub: pub ? (verified ? `(Verified) ${pub}` : pub) : 'Not Verified',
      verified,
      isMicrosoft: /microsoft|windows/i.test(pub),
      exists: !!nd || !clean,
    };
  };

  // 1) Logon: startupItems (HKLM Run, WOW6432 Run, HKCU Run, Startup Folders)
  const keyForSrc = src => ({
    'Registry: HKLM Run': 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run',
    'Registry: HKLM Run (32-bit)': 'HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Run',
    'Registry: HKCU Run': hk + '\\Software\\Microsoft\\Windows\\CurrentVersion\\Run',
  })[src] || src;

  for (const s of startupItems(user)) {
    const nd = s.exe ? getNode(s.exe) : null;
    const pv = pubVerify(s.exe, s.pub);
    out.push({
      id: 'st:' + s.src + ':' + s.value,
      cat: 'Logon',
      name: s.name || s.value,
      enabled: !!s.enabled,
      desc: (nd && nd.desc) || s.value,
      publisher: pv.pub,
      verified: pv.verified,
      isMicrosoft: pv.isMicrosoft,
      imagePath: s.exe || '',
      launchStr: s.cmd || s.exe || '',
      location: s.file ? parentPath(s.file) : keyForSrc(s.src),
      kind: s.file ? 'startup-file' : 'startup-reg',
      rawKey: s.file ? '' : keyForSrc(s.src),
      rawVal: s.value,
      raw: s,
    });
  }

  // 1b) RunOnce keys
  for (const rk of ['HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\RunOnce', hk + '\\Software\\Microsoft\\Windows\\CurrentVersion\\RunOnce']) {
    const kn = regKey(rk);
    if (!kn) continue;
    for (const v of regValues(kn)) {
      if (!v.n) continue;
      const { exe } = splitCmd(expandEnv(String(v.d), user));
      const fullExe = exe.includes('\\') ? exe : 'C:\\Windows\\System32\\' + exe;
      const nd = getNode(fullExe);
      const pv = pubVerify(fullExe, nd && nd.pub);
      out.push({
        id: 'ro:' + rk + ':' + v.n,
        cat: 'Logon',
        name: v.n,
        enabled: true,
        desc: (nd && nd.desc) || 'RunOnce Registry Entry',
        publisher: pv.pub,
        verified: pv.verified,
        isMicrosoft: pv.isMicrosoft,
        imagePath: fullExe,
        launchStr: String(v.d),
        location: rk,
        kind: 'reg-value',
        rawKey: rk,
        rawVal: v.n,
        raw: v,
      });
    }
  }

  // 2) Winlogon values (Shell / Userinit)
  const wlKey = 'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Winlogon';
  const wlNode = regKey(wlKey);
  if (wlNode) {
    for (const v of regValues(wlNode)) {
      if (!['shell', 'userinit'].includes(lc(v.n || ''))) continue;
      const rawStr = String(v.d || '');
      const firstExe = splitCmd(expandEnv(rawStr.split(',')[0].trim(), user)).exe;
      const fullExe = firstExe.includes('\\') ? firstExe : (getNode('C:\\Windows\\' + firstExe) ? 'C:\\Windows\\' + firstExe : 'C:\\Windows\\System32\\' + firstExe);
      const nd = getNode(fullExe);
      const pv = pubVerify(fullExe, nd && nd.pub);
      out.push({
        id: 'wl:' + v.n,
        cat: 'Winlogon',
        name: v.n,
        enabled: true,
        desc: (nd && nd.desc) || 'Windows Logon Entry',
        publisher: pv.pub,
        verified: pv.verified,
        isMicrosoft: pv.isMicrosoft,
        imagePath: fullExe,
        launchStr: rawStr,
        location: wlKey,
        kind: 'reg-value',
        rawKey: wlKey,
        rawVal: v.n,
        raw: v,
      });
    }
  }

  // 3) Scheduled Tasks
  for (const t of (ST.tasks || [])) {
    const act = (t.actions && t.actions[0]) || {};
    const exeRaw = expandEnv(String(act.exe || '').replace(/^"(.*)"$/, '$1'), user);
    const fullExe = exeRaw ? (exeRaw.includes('\\') ? exeRaw : 'C:\\Windows\\System32\\' + exeRaw) : '';
    const nd = fullExe ? getNode(fullExe) : null;
    const pv = pubVerify(fullExe, t.author || (nd && nd.pub));
    const trigs = (t.triggers || []).map(trigText).join('; ');
    out.push({
      id: 'task:' + t.id,
      cat: 'Scheduled Tasks',
      name: taskFull(t),
      enabled: !!t.enabled,
      desc: t.desc || trigs || 'Scheduled Task',
      publisher: pv.pub,
      verified: pv.verified,
      isMicrosoft: pv.isMicrosoft,
      imagePath: fullExe || exeRaw,
      launchStr: `${act.exe || ''} ${act.args || ''}`.trim(),
      location: '\\Task Scheduler' + (t.path === '\\' ? '' : t.path),
      kind: 'task',
      raw: t,
    });
  }

  // 4) Services
  for (const s of SVCS) {
    const svcKey = `HKLM\\SYSTEM\\CurrentControlSet\\Services\\${s.name}`;
    const imgRaw = String(regGet(svcKey, 'ImagePath') || '');
    const exeOnly = splitCmd(expandEnv(imgRaw, user)).exe;
    const fullExe = exeOnly ? (exeOnly.includes('\\') ? exeOnly : 'C:\\Windows\\System32\\' + exeOnly) : '';
    const nd = fullExe ? getNode(fullExe) : null;
    const pv = pubVerify(fullExe, (nd && nd.pub) || 'Microsoft Corporation');
    out.push({
      id: 'svc:' + s.name,
      cat: 'Services',
      name: s.name,
      enabled: ST.svc[s.name] !== 'X',
      desc: s.disp + (s.desc ? ' — ' + s.desc : ''),
      publisher: pv.pub,
      verified: pv.verified,
      isMicrosoft: pv.isMicrosoft,
      imagePath: fullExe || imgRaw,
      launchStr: imgRaw,
      location: svcKey,
      kind: 'service',
      raw: s,
    });
  }

  return out;
}

function openAutoruns(c) {
  const ex = existingWin('autoruns');
  if (ex) {
    const p = c && c.pid ? procByPid(c.pid) : null;
    if (p) killProc(p.pid);
    restoreFromMin(ex);
    return ex;
  }
  const win = openWin({
    title: 'Autoruns - Sysinternals',
    icon: 'autoruns',
    app: 'autoruns',
    proc: c && c.pid,
    w: 1020,
    h: 640,
    minW: 700,
    minH: 420,
  });

  const user = (c && c.user) || (RT.session && RT.session.user) || MASTER;
  let activeCat = 'Everything';
  let filterQ = '';
  let hideMs = false;
  let selId = null;

  const CATS = ['Everything', 'Logon', 'Scheduled Tasks', 'Services', 'Winlogon'];
  const tabBar = h('div', { class: 'ar-tabs' });
  const fltInp = h('input', { placeholder: 'Filter entries (name, publisher, path, location)...' });
  const hideCb = h('input', { type: 'checkbox', class: 'ar-hidems' });
  const bRef = h('button', { class: 'btn sm', type: 'button', onclick: () => render() }, icon('refresh'), 'Refresh');
  const bJumpEntry = h('button', { class: 'btn sm', type: 'button', onclick: () => jumpToEntry(selectedEntry()) }, 'Jump to Entry');
  const bJumpImg = h('button', { class: 'btn sm', type: 'button', onclick: () => jumpToImage(selectedEntry()) }, 'Jump to Image');
  const bHash = h('button', { class: 'btn sm', type: 'button', onclick: () => { const e = selectedEntry(); if (e && e.imagePath && getNode(e.imagePath)) showFileHashDialog(e.imagePath, win); } }, 'SHA-256');
  const bDel = h('button', { class: 'btn sm', type: 'button', onclick: () => deleteEntry(selectedEntry()) }, 'Delete');

  const toolbar = h('div', { class: 'pe-bar' },
    h('div', { class: 'pe-srch' }, icon('search'), fltInp),
    h('label', { class: 'ck ar-ms-lbl' }, hideCb, 'Hide Microsoft entries'),
    bRef, bJumpEntry, bJumpImg, bHash, bDel);

  const tblWrap = h('div', { class: 'pe-tree-wrap' });
  const detailBar = h('div', { class: 'ar-detail' });
  const statusEl = h('div', { class: 'statusbar pe-stat' });
  win.body.appendChild(h('div', { class: 'ar-app' }, tabBar, toolbar, tblWrap, detailBar, statusEl));

  fltInp.addEventListener('input', () => { filterQ = lc(fltInp.value.trim()); render(); });
  hideCb.addEventListener('change', () => { hideMs = !!hideCb.checked; render(); });

  let curList = [];
  const selectedEntry = () => curList.find(x => x.id === selId) || null;

  function toggleEnabled(entry, checked) {
    if (!entry) return;
    if (entry.kind === 'startup-reg' || entry.kind === 'startup-file') {
      setStartupEnabled(entry.raw, checked);
    } else if (entry.kind === 'task') {
      entry.raw.enabled = checked;
      saveState();
      bus.emit('tasks');
    } else if (entry.kind === 'service') {
      setSvcStart(entry.raw.name, checked ? 'A' : 'X');
      if (!checked && RT.svc[entry.raw.name] === 'Running') {
        try { svcStop(entry.raw.name, curToken(true)); } catch (e) {}
      }
    }
    render();
  }

  async function deleteEntry(entry) {
    if (!entry) return;
    if (entry.kind === 'service' || (entry.kind === 'reg-value' && entry.cat === 'Winlogon')) {
      return infoBox('Disable or edit this critical system entry rather than deleting it directly.', win, 'Autoruns');
    }
    const ans = await msgBox({ title: 'Delete Autorun Entry', text: `Are you sure you want to delete "${entry.name}"?`, icon: 'warn', parent: win, buttons: ['Yes', 'No'] });
    if (ans !== 'Yes') return;
    if (entry.kind === 'startup-reg' || entry.kind === 'reg-value') {
      regRemove(entry.rawKey, entry.rawVal);
      bus.emit('startup');
    } else if (entry.kind === 'startup-file') {
      fsDelete(entry.raw.file, curToken(true), { permanent: true });
      bus.emit('startup');
    } else if (entry.kind === 'task') {
      ST.tasks = (ST.tasks || []).filter(t => t !== entry.raw);
      saveState();
      bus.emit('tasks');
    }
    selId = null;
    render();
  }

  function jumpToEntry(entry) {
    if (!entry) return;
    if (entry.kind === 'task') launchApp('taskschd');
    else if (entry.kind === 'service') launchApp('services');
    else if (entry.kind === 'startup-file') openExplorer(parentPath(entry.raw.file), baseName(entry.raw.file));
    else launchApp('regedit');
  }

  function jumpToImage(entry) {
    if (!entry || !entry.imagePath || !getNode(entry.imagePath)) return infoBox('Image file not found on disk.', win, 'Autoruns');
    openExplorer(parentPath(entry.imagePath), baseName(entry.imagePath));
  }

  function renderDetail() {
    const e = selectedEntry();
    clear(detailBar);
    const hasImg = !!(e && e.imagePath && getNode(e.imagePath));
    bJumpEntry.disabled = !e;
    bJumpImg.disabled = !hasImg;
    bHash.disabled = !hasImg;
    bDel.disabled = !e;
    if (!e) {
      detailBar.appendChild(h('div', { class: 'small muted' }, 'Select an autorun entry to inspect its location, command line, and SHA-256 hash.'));
      return;
    }
    let sha = '-';
    if (hasImg) {
      try { sha = hashFile(e.imagePath, curToken(true), 'SHA256'); } catch (er) {}
    }
    detailBar.append(
      h('div', { class: 'ar-dline' }, h('b', null, 'Location: '), e.location),
      h('div', { class: 'ar-dline' }, h('b', null, 'Launch: '), e.launchStr || e.imagePath || '-'),
      h('div', { class: 'ar-dline' }, h('b', null, 'Publisher: '), e.publisher, '  ·  ', h('b', null, 'SHA-256: '), sha));
  }

  function render() {
    const all = arCollectEntries(user);
    const baseFiltered = all.filter(e => (!hideMs || !e.isMicrosoft));
    clear(tabBar);
    for (const cat of CATS) {
      const cnt = cat === 'Everything' ? baseFiltered.length : baseFiltered.filter(e => e.cat === cat).length;
      tabBar.appendChild(h('button', {
        class: 'ar-tab' + (activeCat === cat ? ' on' : ''), type: 'button',
        onclick: () => { activeCat = cat; render(); },
      }, `${cat} (${cnt})`));
    }

    curList = baseFiltered.filter(e => (activeCat === 'Everything' || e.cat === activeCat)
      && (!filterQ || lc(`${e.name} ${e.desc} ${e.publisher} ${e.imagePath} ${e.location}`).includes(filterQ)));

    const tb = h('tbody');
    for (const e of curList) {
      const cb = h('input', { type: 'checkbox', checked: e.enabled, disabled: e.cat === 'Winlogon' || e.kind === 'reg-value' });
      cb.addEventListener('click', ev => ev.stopPropagation());
      cb.addEventListener('change', () => toggleEnabled(e, !!cb.checked));

      const tr = h('tr', {
        class: (selId === e.id ? 'sel ' : '') + (!e.verified ? 'ar-row-warn' : ''),
        'data-entry-id': e.id,
        onclick: () => { selId = e.id; render(); },
        oncontextmenu: ev => {
          ev.preventDefault(); ev.stopPropagation();
          selId = e.id; render();
          contextMenu(ev.clientX, ev.clientY, [
            { label: 'Jump to Entry', action: () => jumpToEntry(e) },
            { label: 'Jump to Image', disabled: !(e.imagePath && getNode(e.imagePath)), action: () => jumpToImage(e) },
            { label: 'Calculate SHA-256', icon: 'chip', disabled: !(e.imagePath && getNode(e.imagePath)), action: () => showFileHashDialog(e.imagePath, win) },
            { sep: 1 },
            { label: 'Delete', icon: 'del', action: () => deleteEntry(e) },
          ]);
        },
      },
      h('td', { class: 'ar-chk' }, cb),
      h('td', null, e.name),
      h('td', null, e.desc),
      h('td', { class: e.verified ? 'pe-ver' : 'pe-unver' }, e.publisher),
      h('td', { class: 'pe-cmd', title: e.imagePath }, e.imagePath || '-'),
      h('td', { class: 'pe-cmd', title: e.location }, e.location));
      tb.appendChild(tr);
    }

    clear(tblWrap);
    tblWrap.appendChild(h('table', { class: 'pe-tbl ar-tbl' },
      h('thead', null, h('tr', null,
        h('th', null, 'On'), h('th', null, 'Autorun Entry'), h('th', null, 'Description'),
        h('th', null, 'Publisher'), h('th', null, 'Image Path'), h('th', null, 'Location'))),
      tb));
    renderDetail();
    statusEl.textContent = `Showing ${curList.length} of ${all.length} autorun entries${hideMs ? ' (Microsoft hidden)' : ''}`;
  }

  render();
  win.subs.push(bus.on('startup', () => !win.closed && render()));
  win.subs.push(bus.on('tasks', () => !win.closed && render()));
  win.subs.push(bus.on('svc', () => !win.closed && render()));
  return win;
}
