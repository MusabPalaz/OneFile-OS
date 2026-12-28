// ---------- Task Manager ----------
function procLabel(p) {
  if (lc(p.name) === 'svchost.exe' && p.svcs && p.svcs.length) { const s = svcDef(p.svcs[0]); return 'Service Host: ' + (s ? s.disp : p.svcs[0]); }
  return p.desc || p.name;
}
function procGroup(p) {
  if (p.wins && p.wins.length && RT.session && p.user === RT.session.user) return 0;
  if (p.kind === 'win' || p.user === 'SYSTEM' || /SERVICE$|^(DWM|UMFD)-/.test(p.user)) return 2;
  return 1;
}
const memMB = kb => (kb / 1024).toFixed(1) + ' MB';
function endTaskUI(p, win, force) {
  const tok = makeToken(RT.session.user, win.elevated);
  if (CRITICAL.includes(lc(p.name)) || p.pid === 4) {
    msgBox({ title: 'Task Manager', parent: win, icon: 'warn', text: `Do you want to end the system process '${procLabel(p)}'?\n\nEnding this process will cause Windows to become unusable or shut down, causing you to lose unsaved data. Are you sure you want to continue?`, check: 'Abandon unsaved data and shut down.', buttons: ['Shut down', 'Cancel'], def: 1 })
      .then(r => { if (r && r.btn === 'Shut down' && r.checked) { if (!tok.elevated) errBox('Access is denied.', win, 'Task Manager'); else setTimeout(() => bsod('CRITICAL_PROCESS_DIED'), 300); } });
    return;
  }
  if (p.user !== RT.session.user && !tok.elevated) { errBox(`Unable to terminate process\n\nThe operation could not be completed.\n\nAccess is denied.`, win, 'Task Manager'); return; }
  if (lc(p.name) === 'svchost.exe' && p.svcs && p.svcs.some(s => NO_STOP.includes(s))) { errBox('The operation could not be completed.\n\nAccess is denied.', win, 'Task Manager'); return; }
  killProc(p.pid, 'kill');
}
function openTaskMgr(c) {
  const ex = existingWin('taskmgr'); if (ex) { restoreFromMin(ex); const p = procByPid(c.pid); if (p) killProc(p.pid); return ex; }
  const win = openWin({ title: 'Task Manager', icon: 'taskmgr', app: 'taskmgr', proc: c.pid, w: 980, h: 620, minW: 640 });
  win.elevated = c.elevated;
  const st = { page: 'proc', q: '', userOpen: false, hist: { cpu: [], mem: [], disk: [], net: [] }, perf: 'cpu' };
  const srchInp = h('input', { type: 'text', placeholder: 'Type a name, publisher, or PID to search' });
  const clrBtn = h('button', { class: 'tmclr hidden', title: 'Clear search', onclick: () => { srchInp.value = ''; st.q = ''; clrBtn.classList.add('hidden'); if (refresh) refresh(); srchInp.focus(); } }, '✕');
  const topBar = h('div', { class: 'tmtop' }, h('div', { class: 'tmsrch' }, icon('search'), srchInp, clrBtn));
  const side = h('div', { class: 'tmside' });
  const main = h('div', { class: 'tmmain' });
  win.body.appendChild(h('div', { class: 'tmwrap' }, topBar, h('div', { class: 'tm' }, side, makeSplitter(side, { min: 110, max: 340, def: 200 }), main)));
  const PAGES = [['proc', 'Processes', 'apps'], ['perf', 'Performance', 'taskmgr'], ['startup', 'Startup apps', 'run'], ['users', 'Users', 'users'], ['details', 'Details', 'view'], ['services', 'Services', 'services']];
  function drawSide() { clear(side); for (const [id, label, ic] of PAGES) side.appendChild(h('div', { class: 'si' + (st.page === id ? ' on' : ''), onclick: () => { st.page = id; draw(); } }, icon(ic), h('span', null, label))); }
  let lv = null, refresh = null;
  const matchQ = (...vals) => { const q = lc(st.q.trim()); return !q || vals.some(v => v != null && lc(String(v)).includes(q)); };
  srchInp.addEventListener('input', () => { st.q = srchInp.value; clrBtn.classList.toggle('hidden', !st.q); if (st.page === 'perf' && st.q.trim()) { st.page = 'proc'; draw(); return; } if (st.page === 'users' && st.q.trim()) st.userOpen = true; if (refresh) refresh(); });
  srchInp.addEventListener('keydown', e => { if (e.key === 'Escape' && st.q) { e.stopPropagation(); srchInp.value = ''; st.q = ''; clrBtn.classList.add('hidden'); if (refresh) refresh(); } });
  win.el.addEventListener('keydown', e => { if ((e.altKey && lc(e.key) === 'e') || ((e.ctrlKey || e.metaKey) && lc(e.key) === 'f')) { e.preventDefault(); srchInp.focus(); srchInp.select(); } });
  const head = (title, ...btns) => h('div', { class: 'tmhead' }, h('h2', null, title), ...btns);
  const runNew = h('button', { onclick: () => runNewTask(win) }, icon('plus'), 'Run new task');
  function draw() {
    drawSide(); clear(main); lv = null; refresh = null;
    ({ proc: pageProc, perf: pagePerf, startup: pageStartup, users: pageUsers, details: pageDetails, services: pageServices })[st.page]();
  }
  function pageProc() {
    const endB = h('button', { disabled: true, onclick: () => { const s = lv.selected()[0]; if (s) endTaskUI(procByPid(s.pid), win); } }, icon('wclose'), 'End task');
    main.appendChild(head('Processes', runNew, endB));
    lv = listView({
      keyOf: r => r.pid, sortKey: 'name', groupOf: r => r.g, groupLabel: (g, n) => `${['Apps', 'Background processes', 'Windows processes'][g]} (${n})`,
      columns: [
        { key: 'name', label: 'Name', w: 330, sort: r => lc(r.name) },
        { key: 'status', label: 'Status', w: 90 },
        { key: 'cpu', label: 'CPU', w: 70, align: 'r', fmt: r => r.cpu.toFixed(1) + '%', cls: r => r.cpu > 5 ? 'heat2' : r.cpu > 1 ? 'heat' : '' },
        { key: 'mem', label: 'Memory', w: 90, align: 'r', fmt: r => memMB(r.mem), cls: r => r.mem > 150000 ? 'heat2' : r.mem > 50000 ? 'heat' : '' },
        { key: 'disk', label: 'Disk', w: 80, align: 'r', fmt: r => r.disk.toFixed(1) + ' MB/s' },
        { key: 'net', label: 'Network', w: 80, align: 'r', fmt: r => r.net.toFixed(1) + ' Mbps' },
      ],
      iconOf: r => r.icon,
      onSelect: s => { endB.disabled = !s.length; },
      onContext: (r, e) => procMenu(e, procByPid(r.pid), true),
      empty: 'No matching processes.',
    });
    main.appendChild(lv.el);
    refresh = () => lv.setRows(RT.procs.filter(p => matchQ(procLabel(p), p.name, p.pid, p.desc, p.user, p.cmd)).map(p => ({ pid: p.pid, name: procLabel(p), status: '', cpu: p.cpu || 0, mem: p.mem, disk: Math.random() < 0.05 ? Math.random() * 0.4 : 0, net: Math.random() < 0.03 ? Math.random() * 0.2 : 0, g: procGroup(p), icon: appIconFor(p) })));
    refresh();
  }
  function appIconFor(p) {
    const n = lc(p.name);
    const id = EXE_APP[n] || (n === 'mmc.exe' && p.cmd ? MSC_APP[lc(baseName(p.cmd.replace(/"/g, '')))] : null);
    if (id && APPS[id]) return APPS[id].icon;
    if (n === 'svchost.exe') return 'services';
    if (n.includes('onedrive')) return 'onedrive';
    if (n.includes('msmpeng') || n.includes('securityhealth')) return 'shield';
    return p.kind === 'win' ? 'sys' : 'exe';
  }
  function procMenu(e, p, friendly) {
    if (!p) return;
    contextMenu(e.clientX, e.clientY, [
      lc(p.name) === 'explorer.exe' ? { label: 'Restart', icon: 'restart', action: () => { killProc(p.pid, 'restart'); setTimeout(() => { startExplorerProc(RT.session.user); showDesktop(); }, 700); } } : null,
      { label: 'End task', icon: 'wclose', action: () => endTaskUI(p, win) },
      { sep: 1 },
      friendly ? { label: 'Go to details', icon: 'view', action: () => { st.page = 'details'; draw(); setTimeout(() => lv && lv.select(p.pid), 20); } } : null,
      p.svcs && p.svcs.length ? { label: 'Go to service(s)', icon: 'services', action: () => { st.page = 'services'; draw(); setTimeout(() => lv && lv.select(p.svcs[0]), 20); } } : null,
      getNode(p.path) ? { label: 'Open file location', icon: 'folder', action: () => openExplorer(parentPath(p.path), baseName(p.path)) } : null,
      getNode(p.path) ? { label: 'Properties', icon: 'props', action: () => showProps(p.path, win) } : null,
    ]);
  }
  function pageDetails() {
    const endB = h('button', { disabled: true, onclick: () => { const s = lv.selected()[0]; if (s) endTaskUI(procByPid(s.pid), win); } }, icon('wclose'), 'End task');
    main.appendChild(head('Details', runNew, endB));
    const tok = makeToken(RT.session.user, win.elevated);
    lv = listView({
      keyOf: r => r.pid, sortKey: 'name',
      columns: [
        { key: 'name', label: 'Name', w: 190, sort: r => lc(r.name) }, { key: 'pid', label: 'PID', w: 60, align: 'r' }, { key: 'status', label: 'Status', w: 80 },
        { key: 'user', label: 'User name', w: 120 }, { key: 'cpu', label: 'CPU', w: 50, align: 'r', fmt: r => pad(Math.round(r.cpu), 2) }, { key: 'mem', label: 'Memory (active...)', w: 110, align: 'r', fmt: r => fmtNum(r.mem) + ' K' },
        { key: 'arch', label: 'Architecture', w: 85 }, { key: 'desc', label: 'Description', w: 220 }, { key: 'cmd', label: 'Command line', w: 360, title: true },
      ],
      iconOf: r => r.icon, onSelect: s => { endB.disabled = !s.length; },
      onContext: (r, e) => procMenu(e, procByPid(r.pid), false),
      empty: 'No matching processes.',
    });
    main.appendChild(lv.el);
    refresh = () => lv.setRows([{ pid: 0, name: 'System Idle Process', status: 'Running', user: 'SYSTEM', cpu: Math.max(0, 100 - (RT.cpuTotal || 3)), mem: 8, arch: '', desc: 'Percentage of time the processor is idle', cmd: '', icon: 'sys' }].concat(RT.procs.map(p => ({ pid: p.pid, name: p.name, status: 'Running', user: p.user === RT.session.user || tok.elevated ? p.user : '', cpu: p.cpu || 0, mem: p.mem, arch: 'x64', desc: p.desc || '', cmd: p.user === RT.session.user || tok.elevated ? (p.cmd || '') : '', icon: appIconFor(p) }))).filter(r => matchQ(r.name, r.pid, r.user, r.desc, r.cmd)));
    refresh();
  }
  function pageServices() {
    main.appendChild(head('Services', h('button', { onclick: () => launchApp('services') }, icon('services'), 'Open services')));
    const tok = () => makeToken(RT.session.user, win.elevated);
    lv = listView({
      keyOf: r => r.name, sortKey: 'name',
      columns: [{ key: 'name', label: 'Name', w: 170 }, { key: 'pid', label: 'PID', w: 60, align: 'r' }, { key: 'desc', label: 'Description', w: 300 }, { key: 'status', label: 'Status', w: 90 }, { key: 'group', label: 'Group', w: 220 }],
      iconOf: () => 'services',
      empty: 'No matching services.',
      onContext: (r, e) => contextMenu(e.clientX, e.clientY, [
        { label: 'Start', icon: 'run', disabled: r.status === 'Running', action: () => { try { svcStart(r.name, tok()); } catch (er) { errBox(er.message, win, 'Task Manager'); } } },
        { label: 'Stop', icon: 'stop', disabled: r.status !== 'Running', action: () => { try { svcStop(r.name, tok()); } catch (er) { errBox(er.message, win, 'Task Manager'); } } },
        { label: 'Restart', icon: 'restart', disabled: r.status !== 'Running', action: () => { try { svcStop(r.name, tok()); svcStart(r.name, tok()); } catch (er) { errBox(er.message, win, 'Task Manager'); } } },
        { sep: 1 }, { label: 'Open Services', icon: 'services', action: () => launchApp('services') },
        r.pid ? { label: 'Go to details', icon: 'view', action: () => { st.page = 'details'; draw(); setTimeout(() => lv && lv.select(r.pid), 20); } } : null,
      ]),
    });
    main.appendChild(lv.el);
    refresh = () => lv.setRows(SVCS.map(s => { const p = svcProc(s.name); return { name: s.name, pid: RT.svc[s.name] === 'Running' && p ? p.pid : '', desc: s.disp, status: RT.svc[s.name] || 'Stopped', group: s.host.startsWith('@') ? '' : s.host }; }).filter(r => matchQ(r.name, r.desc, r.pid, r.status, r.group)));
    refresh();
  }
  function pageStartup() {
    const tog = h('button', { disabled: true }, 'Disable');
    main.appendChild(head('Startup apps', runNew, tog));
    main.appendChild(h('div', { class: 'small muted', style: { padding: '0 16px 8px', textAlign: 'right' } }, 'Last BIOS time:  4.2 seconds'));
    lv = listView({
      keyOf: r => r.src + r.value, sortKey: 'name',
      columns: [{ key: 'name', label: 'Name', w: 260 }, { key: 'pub', label: 'Publisher', w: 180 }, { key: 'status', label: 'Status', w: 90 }, { key: 'impact', label: 'Startup impact', w: 110 }, { key: 'src', label: 'Where it starts from', w: 220 }, { key: 'cmd', label: 'Command', w: 360, title: true }],
      iconOf: r => r.exists ? fileIcon(getNode(r.exe) || { n: 'x.exe' }) : 'exe',
      empty: 'No matching startup apps.',
      onSelect: s => { tog.disabled = !s.length; if (s[0]) tog.textContent = s[0].enabled ? 'Disable' : 'Enable'; },
      onContext: (r, e) => contextMenu(e.clientX, e.clientY, [{ label: r.enabled ? 'Disable' : 'Enable', action: () => setStartupEnabled(r, !r.enabled) }, { sep: 1 }, { label: 'Open file location', icon: 'folder', disabled: !r.exists, action: () => openExplorer(parentPath(r.exe), baseName(r.exe)) }, { label: 'Properties', icon: 'props', disabled: !r.exists, action: () => showProps(r.exe, win) }]),
    });
    tog.onclick = () => { const s = lv.selected()[0]; if (s) setStartupEnabled(s, !s.enabled); };
    main.appendChild(lv.el);
    refresh = () => lv.setRows(startupItems(RT.session.user).map(i => Object.assign(i, { status: i.enabled ? 'Enabled' : 'Disabled' })).filter(r => matchQ(r.name, r.pub, r.status, r.src, r.cmd)));
    refresh();
  }
  function pageUsers() {
    const endB = h('button', { disabled: true, onclick: () => { const s = lv.selected()[0]; if (s && !s.isUser) endTaskUI(procByPid(s.pid), win); } }, icon('wclose'), 'End task');
    main.appendChild(head('Users', endB, h('button', { onclick: () => confirmBox('Are you sure you want to sign out?\nUnsaved data may be lost.', win, 'Task Manager', 'Sign out', 'Cancel').then(ok => { if (ok) signOut(); }) }, icon('signout'), 'Sign out')));
    if (st.q.trim()) st.userOpen = true;
    const toggleUser = () => { st.userOpen = !st.userOpen; refresh(); };
    lv = listView({
      keyOf: r => r.key, sortKey: null, sortable: false,
      columns: [
        { key: 'user', label: 'User', w: 330, fmt: r => r.isUser
          ? h('div', { class: 'cell tm-urow' }, h('span', { class: 'tmtw' + (st.userOpen ? ' open' : ''), title: st.userOpen ? 'Collapse' : 'Expand', onmousedown: e => e.stopPropagation(), onclick: e => { e.stopPropagation(); toggleUser(); } }, icon('chev')), icon('userico'), h('span', null, r.user))
          : h('div', { class: 'cell tm-uproc' }, icon(r.icon), h('span', null, r.user)) },
        { key: 'status', label: 'Status', w: 90 },
        { key: 'cpu', label: 'CPU', w: 70, align: 'r', fmt: r => r.cpu.toFixed(1) + '%', cls: r => !r.isUser && r.cpu > 5 ? 'heat2' : !r.isUser && r.cpu > 1 ? 'heat' : '' },
        { key: 'mem', label: 'Memory', w: 90, align: 'r', fmt: r => memMB(r.mem), cls: r => !r.isUser && r.mem > 150000 ? 'heat2' : !r.isUser && r.mem > 50000 ? 'heat' : '' },
      ],
      onSelect: s => { endB.disabled = !(s.length && !s[0].isUser); },
      onOpen: r => { if (r.isUser) toggleUser(); },
      onContext: (r, e) => {
        if (r.isUser) {
          contextMenu(e.clientX, e.clientY, [
            { label: st.userOpen ? 'Collapse' : 'Expand', bold: true, action: toggleUser },
            { sep: 1 },
            { label: 'Disconnect', icon: 'lock', action: () => { if (RT.session && RT.session.remote) rdpConfirmDisconnect(); else lockWorkstation(); } },
            { label: 'Sign out', icon: 'signout', action: () => confirmBox('Are you sure you want to sign out?\nUnsaved data may be lost.', win, 'Task Manager', 'Sign out', 'Cancel').then(ok => { if (ok) signOut(); }) },
            { sep: 1 },
            { label: 'Manage user accounts', icon: 'users', action: () => openSettings('accounts') },
          ]);
        } else {
          procMenu(e, procByPid(r.pid), true);
        }
      },
      empty: 'No matching items.',
    });
    main.appendChild(lv.el);
    refresh = () => {
      const allMine = RT.procs.filter(p => p.user === RT.session.user);
      const mine = allMine.filter(p => matchQ(procLabel(p), p.name, p.pid, p.user));
      if (!mine.length && st.q.trim()) { lv.setRows([]); return; }
      const rows = [{
        key: 'u:' + RT.session.user, isUser: true,
        user: `${RT.session.user} (${mine.length})`, status: 'Active',
        cpu: mine.reduce((a, p) => a + (p.cpu || 0), 0),
        mem: mine.reduce((a, p) => a + p.mem, 0),
      }];
      if (st.userOpen) {
        for (const p of mine) {
          rows.push({
            key: 'p:' + p.pid, pid: p.pid, isUser: false,
            user: procLabel(p), status: '', cpu: p.cpu || 0, mem: p.mem, icon: appIconFor(p),
          });
        }
      }
      lv.setRows(rows);
    };
    refresh();
  }
  function pagePerf() {
    main.appendChild(head('Performance', runNew, h('button', { onclick: () => launchApp('resmon') }, icon('taskmgr'), 'Open Resource Monitor')));
    const list = h('div', { class: 'plist' }), det = h('div', { class: 'pd' });
    main.appendChild(h('div', { class: 'perf' }, list, makeSplitter(list, { min: 140, max: 380, def: 220 }), det));
    const items = [['cpu', 'CPU'], ['mem', 'Memory'], ['disk', 'Disk 0 (C:)'], ['net', 'Ethernet']];
    const mini = {};
    let big = null, stats = null;
    for (const [k, label] of items) {
      const cv = h('canvas', { width: 140, height: 88 });
      mini[k] = { cv, sub: h('small') };
      list.appendChild(h('div', { class: 'pi' + (st.perf === k ? ' on' : ''), onclick: () => { st.perf = k; draw(); } }, cv, h('div', null, h('b', null, label), mini[k].sub)));
    }
    const pf = ST.cfg.pfActive, pfGB = pf.mode === 'none' ? 0 : (pf.mode === 'custom' ? pf.init : 2432) / 1024;
    big = h('canvas', { class: 'big', width: 900, height: 400 });
    stats = h('div', { class: 'stats' });
    const title = { cpu: ['CPU', HW.cpu], mem: ['Memory', '16.0 GB'], disk: ['Disk 0 (C:)', HW.disk], net: ['Ethernet', HW.nic] }[st.perf];
    det.append(h('div', { class: 'ph' }, h('h3', null, title[0]), h('span', null, title[1])), big, stats);
    if (st.perf === 'mem') det.appendChild(h('div', { class: 'small muted', style: { marginTop: '14px' } }, `Committed = physical memory (RAM) + page file (virtual memory). The page file C:\\pagefile.sys is ${pf.mode === 'none' ? 'turned off' : (pf.mode === 'custom' ? 'a custom size' : 'managed by Windows')}. `, h('span', { class: 'lnk', onclick: () => launchApp('sysdm', { args: 'vm' }) }, 'Change virtual memory')));
    refresh = () => {
      const memUsed = procMemKB() / 1048576 + 3.1;
      const n = netIf();
      const vals = { cpu: RT.cpuTotal || 3, mem: memUsed / 15.8 * 100, disk: Math.random() < 0.3 ? Math.random() * 6 : 0.3, net: netStatus() === 'ok' ? Math.random() * 8 : 0 };
      for (const k in vals) { st.hist[k].push(vals[k]); if (st.hist[k].length > 60) st.hist[k].shift(); drawGraph(mini[k].cv, st.hist[k], k); }
      mini.cpu.sub.textContent = `${Math.round(vals.cpu)}%  2.49 GHz`;
      mini.mem.sub.textContent = `${memUsed.toFixed(1)}/15.8 GB (${Math.round(vals.mem)}%)`;
      mini.disk.sub.textContent = `SSD\n${Math.round(vals.disk)}%`;
      mini.net.sub.textContent = !nicUp() ? 'Not connected' : `S: ${Math.round(vals.net * 3)} R: ${Math.round(vals.net * 9)} Kbps`;
      drawGraph(big, st.hist[st.perf], st.perf);
      const S = (l, v) => h('div', null, h('small', null, l), h('span', null, v));
      clear(stats);
      if (st.perf === 'cpu') stats.append(S('Utilization', Math.round(vals.cpu) + '%'), S('Speed', '2.49 GHz'), S('Processes', RT.procs.length), S('Threads', RT.procs.length * 13), S('Handles', RT.procs.length * 412), S('Up time', fmtUptime(Date.now() - RT.bootTime)), S('Base speed', HW.ghz), S('Sockets', 1), S('Cores', HW.cores), S('Logical processors', HW.logical), S('Virtualization', 'Enabled'), S('L3 cache', '18.0 MB'));
      if (st.perf === 'mem') stats.append(S('In use', memUsed.toFixed(1) + ' GB'), S('Available', (15.8 - memUsed).toFixed(1) + ' GB'), S('Committed', `${(memUsed + 1.4).toFixed(1)}/${(15.8 + pfGB).toFixed(1)} GB`), S('Cached', '5.2 GB'), S('Paged pool', '612 MB'), S('Non-paged pool', '388 MB'), S('Speed', '3200 MT/s'), S('Slots used', '2 of 4'), S('Form factor', 'DIMM'), S('Hardware reserved', '205 MB'));
      if (st.perf === 'disk') stats.append(S('Active time', Math.round(vals.disk) + '%'), S('Read speed', (vals.disk * 0.4).toFixed(1) + ' MB/s'), S('Write speed', (vals.disk * 0.2).toFixed(1) + ' MB/s'), S('Capacity', '466 GB'), S('Formatted', '464 GB'), S('System disk', 'Yes'), S('Page file', pf.mode === 'none' ? 'No' : 'Yes'), S('Type', 'SSD (NVMe)'));
      if (st.perf === 'net') stats.append(S('Send', nicUp() ? Math.round(vals.net * 3) + ' Kbps' : '0 Kbps'), S('Receive', nicUp() ? Math.round(vals.net * 9) + ' Kbps' : '0 Kbps'), S('Adapter name', 'Ethernet'), S('Connection type', 'Ethernet'), S('IPv4 address', n.ip || '-'), S('IPv6 address', nicUp() ? HW.ll6.replace(/%.*/, '') : '-'), S('Status', { ok: 'Connected', off: 'Disabled', noip: 'No IPv4 address', nointernet: 'No Internet' }[netStatus()]));
    };
    refresh();
  }
  function drawGraph(cv, data, k) {
    const ctx = cv.getContext('2d'), W = cv.width, H = cv.height;
    const col = { cpu: '#117dbb', mem: '#8b12ae', disk: '#4da60c', net: '#a74f01' }[k];
    ctx.clearRect(0, 0, W, H);
    ctx.strokeStyle = SH.screen && SH.screen.classList.contains('dark-theme') ? 'rgba(255,255,255,0.12)' : '#d9eaf7'; ctx.lineWidth = 1;
    for (let i = 1; i < 10; i++) { ctx.beginPath(); ctx.moveTo(0, H * i / 10); ctx.lineTo(W, H * i / 10); ctx.stroke(); ctx.beginPath(); ctx.moveTo(W * i / 10, 0); ctx.lineTo(W * i / 10, H); ctx.stroke(); }
    if (!data.length) return;
    const step = W / 59;
    ctx.beginPath(); ctx.moveTo(W, H);
    data.slice().reverse().forEach((v, i) => ctx.lineTo(W - i * step, H - clamp(v, 0, 100) / 100 * H));
    ctx.lineTo(W - (data.length - 1) * step, H); ctx.closePath();
    ctx.fillStyle = col + '22'; ctx.fill();
    ctx.beginPath(); data.slice().reverse().forEach((v, i) => { const x = W - i * step, y = H - clamp(v, 0, 100) / 100 * H; if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
    ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.stroke();
  }
  win.on('tick', () => { if (refresh && !win.min) refresh(); });
  win.on('procs', debounce(() => { if (refresh && st.page !== 'perf') refresh(); }, 50));
  win.on('reg', () => { if (st.page === 'startup' && refresh) refresh(); });
  win.on('startup', () => { if (st.page === 'startup' && refresh) refresh(); });
  win.on('fs', () => { if (st.page === 'startup' && refresh) refresh(); });
  draw();
  return win;
}
function runNewTask(parent) {
  dialogWin({ title: 'Create new task', parent, w: 440, h: 230, build(win, done) {
    const inp = h('input', { style: { flex: 1 } }), adm = h('input', { type: 'checkbox', checked: parent && parent.elevated });
    const go = () => { const v = inp.value.trim(); if (!v) return; done(true); runCommand(v, { elevated: adm.checked, noPrompt: !!(parent && parent.elevated && adm.checked) }); };
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
    win.body.appendChild(h('div', { class: 'dlg' }, h('div', { class: 'msg' }, icon('run'), h('div', { class: 'tx' }, 'Type the name of a program, folder, document, or Internet resource, and Windows will open it for you.')),
      h('div', { class: 'row' }, 'Open:', inp), h('label', { class: 'ck' }, adm, 'Create this task with administrative privileges.'),
      h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: go }, 'OK'), h('button', { class: 'btn', onclick: () => done(null) }, 'Cancel'))));
    setTimeout(() => inp.focus(), 40);
  } });
}
