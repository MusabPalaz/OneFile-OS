// ---------- MMC frame shared by the snap-ins ----------
function mmcFrame(win, o) {
  const tree = h('div', { class: 'tree' });
  const center = h('div', { class: 'center' });
  const actions = h('div', { class: 'actions' });
  const tb = h('div', { class: 'toolbar' },
    h('button', { class: 'tbi', title: 'Back', onclick: () => o.back && o.back() }, icon('back')), h('button', { class: 'tbi', title: 'Forward', onclick: () => o.fwd && o.fwd() }, icon('fwd')), h('span', { class: 'tsep' }),
    h('button', { class: 'tbi', title: 'Refresh', onclick: () => o.refresh && o.refresh() }, icon('refresh')), h('button', { class: 'tbi', title: 'Help', onclick: () => infoBox(o.help || 'Microsoft Management Console 3.0', win, 'Help') }, icon('question')));
  const mb = menuBar([
    { label: 'File', items: () => [{ label: 'Exit', action: () => win.close() }] },
    { label: 'Action', items: () => (o.actionMenu ? o.actionMenu() : [{ label: 'Refresh', action: () => o.refresh && o.refresh() }]) },
    { label: 'View', items: () => [{ label: 'Refresh', action: () => o.refresh && o.refresh() }] },
    { label: 'Help', items: () => [{ label: 'About Microsoft Management Console', action: () => infoBox('Microsoft Management Console\nVersion 3.0\n\n(Windows Lab)', win, 'About') }] },
  ]);
  win.body.appendChild(h('div', { style: { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 } }, mb, tb, h('div', { class: 'mmc' + (o.noActions ? ' noact' : '') },
    tree, makeSplitter(tree, { min: 130, max: 520, def: 230, reserve: o.noActions ? 200 : 320 }),
    center,
    o.noActions ? null : makeSplitter(actions, { min: 130, max: 400, def: 200, edge: 'left', reserve: 320 }),
    o.noActions ? null : actions)));
  return {
    tree, center, actions,
    setActions(groups) {
      clear(actions);
      for (const g of groups) {
        if (!g) continue;
        actions.appendChild(h('div', { class: 'ah' }, g.head));
        for (const it of g.items) if (it) actions.appendChild(h('div', { class: 'ai' + (it.disabled ? ' dis' : ''), onclick: () => { if (!it.disabled) it.action(); } }, it.icon ? icon(it.icon) : h('span', { class: 'sp' }), it.label));
      }
    },
  };
}

// ---------- Event Viewer ----------
const LVL_ICON = { Information: 'info', Warning: 'warn', Error: 'error', Critical: 'error' };
function openEventViewer(c) {
  const win = openWin({ title: 'Event Viewer', icon: 'eventvwr', app: 'eventvwr', proc: c.pid, w: 1080, h: 660, minW: 700 });
  win.elevated = c.elevated;
  const st = { node: 'root', filter: null, stale: false };
  const F = mmcFrame(win, { refresh: () => show(st.node, true), help: 'Event Viewer shows the event logs of this computer.\n\nTip: Security events (like 4624 and 4625) need administrator rights to read.' });
  const leaf = (key, label, ic) => ({ key, label, icon: ic || 'log', leaf: true });
  const appLogs = () => {
    const out = [leaf('log:Windows PowerShell', 'Windows PowerShell')];
    const ms = { key: 'ms', label: 'Microsoft', icon: 'folder', kids: [{ key: 'msw', label: 'Windows', icon: 'folder', kids: LOGS.filter(l => l.app && l.app[0] === 'Microsoft').map(l => ({ key: 'grp:' + l.app[2], label: l.app[2], icon: 'folder', kids: [leaf('log:' + l.name, l.app[3])] })) }] };
    return [ms].concat(out);
  };
  const roots = [{ key: 'root', label: 'Event Viewer (Local)', icon: 'eventvwr', kids: [
    { key: 'cv', label: 'Custom Views', icon: 'folder', kids: [leaf('admin', 'Administrative Events', 'filter')] },
    { key: 'wl', label: 'Windows Logs', icon: 'folder', kids: [leaf('log:Application', 'Application'), leaf('log:Security', 'Security'), leaf('log:Setup', 'Setup'), leaf('log:System', 'System'), leaf('fwd', 'Forwarded Events')] },
    { key: 'asl', label: 'Applications and Services Logs', icon: 'folder', kids: appLogs },
    leaf('subs', 'Subscriptions', 'folder'),
  ] }];
  const tv = treeView({ roots, open: ['root', 'wl'], sel: 'root', onSelect: n => { st.filter = null; show(n.key); } });
  F.tree.appendChild(tv.el);
  let lv = null, detail = null, cur = [];
  function logName(key) { return key.startsWith('log:') ? key.slice(4) : null; }
  function events(key) {
    if (key === 'admin') return LOGS.flatMap(l => (ST.logs[l.name] || []).filter(e => e.src !== SEC_SRC && [1, 2, 3].includes(e.lvl)).map(e => [e, l.name]));
    const n = logName(key);
    return n ? (ST.logs[n] || []).map(e => [e, n]) : [];
  }
  function applyFilter(list) {
    const f = st.filter;
    if (!f) return list;
    return list.filter(([e]) => {
      if (f.ids && f.ids.length) { const inc = f.ids.filter(x => !x.neg), exc = f.ids.filter(x => x.neg); if (inc.length && !inc.some(r => e.id >= r.a && e.id <= r.b)) return false; if (exc.some(r => e.id >= r.a && e.id <= r.b)) return false; }
      if (f.levels && f.levels.length) { const lvl = evtLevel(e); if (!f.levels.includes(lvl)) return false; }
      if (f.kw && f.kw.length && !f.kw.includes(e.kw)) return false;
      if (f.since && e.t < Date.now() - f.since) return false;
      if (f.src && !lc(srcLabel(e.src)).includes(lc(f.src)) && !lc(e.src).includes(lc(f.src))) return false;
      return true;
    });
  }
  function show(key, refresh) {
    st.node = key; st.stale = false;
    clear(F.center); lv = null;
    const n = logName(key);
    if (key === 'root' || key === 'cv' || key === 'wl' || key === 'asl' || key === 'ms' || key === 'msw' || key.startsWith('grp:') || key === 'subs' || key === 'fwd') {
      F.center.appendChild(h('div', { class: 'intro' }, h('h3', null, key === 'root' ? 'Overview and Summary' : tv.find(key) ? tv.find(key).label : ''),
        h('p', null, 'Event Viewer shows what happened on this computer. Every log is a list of events; every event has an ID, a time, a source and a message.'),
        key === 'root' ? h('div', null,
          h('p', null, h('b', null, 'Good to know:')),
          h('p', null, '• Windows Logs > Security: sign-ins (4624), failed sign-ins (4625), account changes (4720, 4732, 4740), log cleared (1102).'),
          h('p', null, '• Windows Logs > System: starts and shutdowns (6005, 6006, 6008, 1074), services (7036, 7040), updates (19).'),
          h('p', null, '• Use "Filter Current Log..." on the right to show only some Event IDs.'),
          h('div', { class: 'lv', style: { marginTop: '12px', maxHeight: '220px', border: '1px solid var(--line)' } }, h('table', null, h('thead', null, h('tr', null, h('th', null, 'Log Name'), h('th', null, 'Size'), h('th', null, 'Entries'))), h('tbody', null, LOGS.map(l => h('tr', null, h('td', null, l.name), h('td', null, fmtSize(logSizeBytes(l.name))), h('td', null, fmtNum((ST.logs[l.name] || []).length)))))))) : null));
      F.setActions([{ head: 'Event Viewer (Local)', items: [{ label: 'Open Saved Log...', icon: 'folderopen', action: () => openSaved() }, { label: 'Create Custom View...', icon: 'filter', action: () => infoBox('Use "Filter Current Log..." on a log instead. (Custom views are simplified in Windows Lab.)', win, 'Event Viewer') }, { label: 'Refresh', icon: 'refresh', action: () => show(key) }, { label: 'Help', icon: 'question', action: () => infoBox('Select a log on the left.', win) }] }]);
      return;
    }
    if (n === 'Security' && !canReadSecurityLog(c.user, win.elevated)) {
      F.center.appendChild(h('div', { class: 'intro' }, h('p', { class: 'err-text' }, 'Event Viewer cannot open the event log or custom view. Verify that Event Log service is running or query is too long. Access is denied (5)'), h('p', { class: 'muted' }, 'Only Administrators and members of Event Log Readers can read the Security log.')));
      F.setActions([]);
      return;
    }
    const all = events(key);
    cur = applyFilter(all).slice().sort((x, y) => y[0].t - x[0].t || y[0].r - x[0].r);
    const head = h('div', { class: 'panehead' }, h('b', null, key === 'admin' ? 'Administrative Events' : n), h('span', { class: 'muted' }, st.filter ? `Filtered: ${filterText()} Number of events: ${fmtNum(cur.length)}` : `Number of events: ${fmtNum(all.length)}`));
    const sec = n === 'Security';
    lv = listView({
      keyOf: r => r.k, sortKey: null,
      columns: [
        { key: 'lvl', label: sec ? 'Keywords' : 'Level', w: 120, fmt: r => h('span', { class: 'lvl-ic' }, icon(sec ? (r.e.kw === 'Audit Failure' ? 'audfail' : 'audsucc') : LVL_ICON[evtLevel(r.e)] || 'info'), sec ? r.e.kw : evtLevel(r.e)), sort: r => sec ? r.e.kw : evtLevel(r.e) },
        { key: 't', label: 'Date and Time', w: 170, fmt: r => fmtDT(r.e.t), sort: r => r.e.t },
        { key: 'src', label: 'Source', w: 200, fmt: r => srcLabel(r.e.src), sort: r => srcLabel(r.e.src) },
        { key: 'id', label: 'Event ID', w: 70, align: 'r', fmt: r => r.e.id, sort: r => r.e.id },
        { key: 'task', label: 'Task Category', w: 200, fmt: r => evtTask(r.e), sort: r => evtTask(r.e) },
      ],
      onSelect: s => { if (s[0]) showDetail(s[0]); },
      onOpen: r => eventProps(r),
      onContext: (r, e) => contextMenu(e.clientX, e.clientY, [{ label: 'Event Properties', bold: true, action: () => eventProps(r) }, { label: 'Copy', icon: 'copy', action: () => copyText(evtMessage(r.e)) }, { sep: 1 }, { label: 'Filter Current Log...', icon: 'filter', action: () => filterDlg() }, { label: 'Refresh', icon: 'refresh', action: () => show(key) }]),
      empty: st.filter ? 'There are no events that match the filter.' : 'There are no events in this log.',
    });
    detail = h('div', { style: { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 } }, h('div', { class: 'detail muted' }, 'Select an event to see its details.'));
    F.center.append(head, h('div', { class: 'split-v' }, h('div', { class: 'top' }, lv.el), h('div', { class: 'bot' }, detail)));
    lv.setRows(cur.map(([e, l]) => ({ k: l + e.r, e, log: l })));
    if (cur.length) lv.select(cur[0][1] + cur[0][0].r);
    const isLog = !!n;
    F.setActions([
      { head: key === 'admin' ? 'Administrative Events' : n, items: [
        { label: 'Open Saved Log...', icon: 'folderopen', action: () => openSaved() },
        isLog ? { label: 'Clear Log...', icon: 'clear', action: () => clearDlg(n) } : null,
        { label: 'Filter Current Log...', icon: 'filter', action: () => filterDlg() },
        { label: 'Clear Filter', icon: 'clear', disabled: !st.filter, action: () => { st.filter = null; show(key); } },
        isLog ? { label: 'Properties', icon: 'props', action: () => logProps(n) } : null,
        { label: 'Find...', icon: 'search', action: () => findDlg() },
        { label: 'Refresh', icon: 'refresh', action: () => show(key) },
      ] },
      { head: 'Event', items: [{ label: 'Event Properties', icon: 'props', action: () => { const s = lv.selected()[0]; if (s) eventProps(s); } }, { label: 'Copy', icon: 'copy', action: () => { const s = lv.selected()[0]; if (s) copyText(evtMessage(s.e)); } }, { label: 'Refresh', icon: 'refresh', action: () => show(key) }] },
    ]);
  }
  function filterText() { const f = st.filter; return `Log: ${logName(st.node) || 'Custom'};${f.src ? ' Source: ' + f.src + ';' : ''}${f.idText ? ' Event ID: ' + f.idText + '.' : ''}`; }
  function showDetail(r) {
    let mode = 0;
    const draw = () => {
      clear(detail);
      const e = r.e;
      const tabsEl = h('div', { class: 'tabs' }, h('div', { class: 'tab' + (mode === 0 ? ' on' : ''), onclick: () => { mode = 0; draw(); } }, 'General'), h('div', { class: 'tab' + (mode === 1 ? ' on' : ''), onclick: () => { mode = 1; draw(); } }, 'Details'));
      const body = h('div', { class: 'detail' });
      if (mode === 0) body.append(h('pre', null, evtMessage(e)), h('div', { class: 'evkv selectable' },
        'Log Name:', r.log, 'Source:', srcLabel(e.src), 'Event ID:', String(e.id), 'Logged:', fmtDT(e.t), 'Level:', evtLevel(e), 'Task Category:', evtTask(e), 'User:', evtUser(e), 'Keywords:', evtKeywords(e), 'OpCode:', evtOpcode(e), 'Computer:', ST.hostname));
      else body.append(h('pre', { class: 'xml' }, evtXml(e, r.log)));
      detail.append(h('div', { class: 'panehead', style: { padding: '4px 10px' } }, h('b', null, `Event ${e.id}, ${srcLabel(e.src)}`)), tabsEl, body);
    };
    draw();
  }
  function eventProps(r) {
    const w = openWin({ title: 'Event Properties - Event ' + r.e.id + ', ' + srcLabel(r.e.src), icon: 'eventvwr', dialog: true, sizable: true, minW: 460, minH: 360, parent: win, w: 640, h: 520, app: 'evprops' });
    // the message box takes the free space, so dragging the window's edges makes it bigger or smaller
    const t = tabs([{ label: 'General', render: pg => pg.append(h('pre', { class: 'selectable', style: { whiteSpace: 'pre-wrap', font: '13px/1.45 var(--ui)', border: '1px solid var(--line-d)', padding: '8px', flex: '1', minHeight: '90px', overflow: 'auto', margin: 0 } }, evtMessage(r.e)), h('div', { class: 'evkv selectable' }, 'Log Name:', r.log, 'Source:', srcLabel(r.e.src), 'Event ID:', String(r.e.id), 'Logged:', fmtDT(r.e.t), 'Level:', evtLevel(r.e), 'Task Category:', evtTask(r.e), 'User:', evtUser(r.e), 'Keywords:', evtKeywords(r.e), 'OpCode:', evtOpcode(r.e), 'Computer:', ST.hostname)) },
      { label: 'Details', render: pg => pg.append(h('pre', { class: 'selectable', style: { font: '12px/1.5 var(--mono)', margin: 0 } }, evtXml(r.e, r.log))) }], { pageCls: 'evpage' });
    w.body.appendChild(h('div', { class: 'props' }, t.el, h('div', { class: 'dlgfoot' }, h('button', { class: 'btn', onclick: () => copyText(evtMessage(r.e)) }, 'Copy'), h('button', { class: 'btn primary', onclick: () => w.close() }, 'Close'))));
  }
  function filterDlg() {
    const f = st.filter || {};
    dialogWin({ title: 'Filter Current Log', parent: win, w: 560, h: 500, build(dw, done) {
      const logged = selectEl([['0', 'Any time'], ['3600000', 'Last hour'], ['43200000', 'Last 12 hours'], ['86400000', 'Last 24 hours'], ['604800000', 'Last 7 days'], ['2592000000', 'Last 30 days']], String(f.since || 0));
      const lv = ['Critical', 'Warning', 'Verbose', 'Error', 'Information'].map(l => [l, h('input', { type: 'checkbox', checked: f.levels && f.levels.includes(l) })]);
      const ids = h('input', { value: f.idText || '', placeholder: '<All Event IDs>', style: { width: '100%' } });
      const kw = ['Audit Success', 'Audit Failure'].map(k => [k, h('input', { type: 'checkbox', checked: f.kw && f.kw.includes(k) })]);
      const src = h('input', { value: f.src || '', placeholder: 'Event sources (optional)', style: { width: '100%' } });
      const ok = () => {
        const parsed = [];
        for (const part of ids.value.split(',').map(x => x.trim()).filter(Boolean)) {
          const m = part.match(/^(-)?(\d+)(?:-(\d+))?$/);
          if (!m) { errBox('The Event IDs criteria contains an invalid value. Enter ID numbers and/or ID ranges separated by commas, e.g. 4624,4625 or 4720-4740 or -4672.', dw, 'Event Viewer'); return; }
          parsed.push({ neg: !!m[1], a: +m[2], b: +(m[3] || m[2]) });
        }
        const nf = { ids: parsed, idText: ids.value.trim(), levels: lv.filter(x => x[1].checked).map(x => x[0]), kw: kw.filter(x => x[1].checked).map(x => x[0]), since: +logged.value, src: src.value.trim() };
        st.filter = (nf.ids.length || nf.levels.length || nf.kw.length || nf.since || nf.src) ? nf : null;
        done(true); show(st.node);
      };
      ids.addEventListener('keydown', e => { if (e.key === 'Enter') ok(); });
      dw.body.appendChild(h('div', { class: 'dlg' },
        h('div', { class: 'form' }, 'Logged:', logged, 'Event level:', h('div', { class: 'row', style: { flexWrap: 'wrap' } }, lv.map(([l, c]) => h('label', { class: 'ck' }, c, l))), 'Event sources:', src),
        h('div', null, 'Includes/Excludes Event IDs: Enter ID numbers and/or ID ranges separated by commas. To exclude criteria, type a minus sign first. For example 1,3,5-99,-76'), ids,
        h('div', { class: 'form' }, 'Keywords:', h('div', { class: 'row' }, kw.map(([k, c]) => h('label', { class: 'ck' }, c, k)))),
        h('div', { style: { flex: 1 } }),
        h('div', { class: 'btns' }, h('button', { class: 'btn', onclick: () => { ids.value = ''; src.value = ''; logged.value = '0'; lv.concat(kw).forEach(x => { x[1].checked = false; }); } }, 'Clear'), h('button', { class: 'btn primary', onclick: ok }, 'OK'), h('button', { class: 'btn', onclick: () => done(null) }, 'Cancel'))));
      setTimeout(() => ids.focus(), 40);
    } });
  }
  function findDlg() {
    promptBox({ title: 'Find', label: 'Find what:', parent: win }).then(q => {
      if (!q || !lv) return;
      const rows = lv.rows.slice().sort((x, y) => y.e.t - x.e.t);
      const sel = lv.selected()[0];
      const start = sel ? rows.indexOf(sel) + 1 : 0;
      const hit = rows.slice(start).concat(rows.slice(0, start)).find(r => lc(evtMessage(r.e) + ' ' + r.e.id + ' ' + srcLabel(r.e.src)).includes(lc(q)));
      if (hit) lv.select(hit.k); else infoBox(`Search string "${q}" not found.`, win, 'Event Viewer');
    });
  }
  async function clearDlg(n) {
    if (!win.elevated) return errBox('Access is denied.', win, 'Event Viewer');
    const r = await msgBox({ title: 'Event Viewer', parent: win, icon: 'question', text: `Do you want to save "${n}" before clearing it?`, buttons: ['Save and Clear', 'Clear', 'Cancel'] });
    if (r === 'Cancel' || !r) return;
    if (r === 'Save and Clear') { const p = await fileDialog({ mode: 'save', parent: win, title: 'Save As', name: n.replace(/\//g, '-') + '.evtx', path: userDir('Documents') }); if (!p) return; try { const d = getNode(parentPath(p)); need(parentPath(p), curToken(), A.W); d.c[lc(baseName(p))] = { n: baseName(p), s: logSizeBytes(n), ct: Date.now(), mt: Date.now(), savedLog: clone(ST.logs[n] || []), logName: n }; fsChanged(); } catch (e) { return errBox(e.message, win); } }
    clearLog(n, RT.session.user);
    show(st.node);
  }
  function logProps(n) {
    const ev = ST.logs[n] || [];
    dialogWin({ title: 'Log Properties - ' + n + ' (Type: Administrative)', parent: win, w: 520, h: 360, build(dw, done) {
      dw.body.appendChild(h('div', { class: 'dlg' }, h('div', { class: 'pgrid', style: { gridTemplateColumns: '150px 1fr' } },
        'Full Name:', n, 'Log path:', '%SystemRoot%\\System32\\Winevt\\Logs\\' + logMeta(n).file, 'Log size:', fmtBytesLong(logSizeBytes(n)), 'Created:', fmtDT(ST.installedAt, 'longdt'), 'Modified:', fmtDT(ev.length ? ev[ev.length - 1].t : Date.now(), 'longdt'), 'Events:', fmtNum(ev.length), 'Maximum log size:', fmtNum(n === 'Security' ? 20480 : 20480) + ' KB', 'When maximum size is reached:', 'Overwrite events as needed (oldest events first)'),
        h('div', { style: { flex: 1 } }), h('div', { class: 'btns' }, h('button', { class: 'btn', onclick: () => { done(1); clearDlg(n); } }, 'Clear Log'), h('button', { class: 'btn primary', onclick: () => done(1) }, 'OK'))));
    } });
  }
  function showSavedNode(p, n) {
    const name = 'Saved: ' + baseName(p);
    const list = (n && n.savedLog) || [];
    clear(F.center);
    detail = h('div', { style: { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 } }, h('div', { class: 'detail muted' }, 'Select an event to see its details.'));
    const l2 = listView({
      keyOf: r => r.k,
      columns: [
        { key: 'lvl', label: 'Level', w: 120, fmt: r => r.e.kw && r.e.src === SEC_SRC ? r.e.kw : evtLevel(r.e) },
        { key: 't', label: 'Date and Time', w: 170, fmt: r => fmtDT(r.e.t), sort: r => r.e.t },
        { key: 'src', label: 'Source', w: 200, fmt: r => srcLabel(r.e.src) },
        { key: 'id', label: 'Event ID', w: 70, align: 'r', fmt: r => r.e.id },
        { key: 'task', label: 'Task Category', w: 180, fmt: r => evtTask(r.e) },
      ],
      onSelect: s => { if (s[0]) showDetail(s[0]); },
      onOpen: r => eventProps(r),
      empty: 'There are no events in this saved log.',
    });
    F.center.append(h('div', { class: 'panehead' }, h('b', null, name), h('span', { class: 'muted' }, `Number of events: ${list.length}`)), h('div', { class: 'split-v' }, h('div', { class: 'top' }, l2.el), h('div', { class: 'bot' }, detail)));
    const rows = list.slice().reverse().map((e, i) => ({ k: 'saved:' + (e.r || i), e, log: n.logName || name }));
    l2.setRows(rows);
    if (rows.length) l2.select(rows[0].k);
  }
  async function openSaved() {
    const p = await fileDialog({ mode: 'open', parent: win, title: 'Open Saved Log', path: userDir('Documents') });
    if (!p) return;
    const n = getNode(p);
    if (!n || (!n.savedLog && extOf(p) !== 'evtx')) return errBox('The file is not a valid event log file.', win, 'Event Viewer');
    if (lc(p).startsWith('c:\\windows\\system32\\winevt')) return errBox('The live logs are already shown under Windows Logs.', win, 'Event Viewer');
    showSavedNode(p, n);
  }
  win.on('events', logN => { if (logName(st.node) === logN || st.node === 'admin') { if (!st.stale) { st.stale = true; const hd = $('.panehead', F.center); if (hd) hd.appendChild(h('span', { class: 'lnk', style: { marginLeft: 'auto' }, onclick: () => show(st.node) }, '↻ New events are available. Click to refresh.')); } } });
  show('root');
  const arg = c.args ? String(c.args).replace(/"/g, '').trim() : '';
  if (arg && /\.evtx$/i.test(arg)) {
    const nd = getNode(normPath(arg));
    const L = LOGS.find(l => lc(baseName(arg)) === lc(l.file));
    if (nd && nd.savedLog) setTimeout(() => showSavedNode(arg, nd), 20);
    else if (L) setTimeout(() => { tv.expandPath(['root', L.app ? 'asl' : 'wl']); tv.select('log:' + L.name, true); }, 30);
  }
  return win;
}
function copyText(t) { try { navigator.clipboard.writeText(t); } catch (e) {} }
