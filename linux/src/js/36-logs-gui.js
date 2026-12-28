// ---------- GNOME Logs (with Event Viewer–style Log Properties popup on double-click) ----------
function logFileOf(e) {
  if (!e) return '/var/log/syslog';
  if (e.cat === 'auth') return '/var/log/auth.log';
  if (e.cat === 'ufw') return '/var/log/ufw.log';
  if (e.cat === 'kern') return '/var/log/kern.log';
  if (e.cat === 'audit') return '/var/log/audit/audit.log';
  if (e.cat === 'clamav') return '/var/log/clamav/clamav.log';
  if (e.cat === 'pkg') return '/var/log/dpkg.log';
  return '/var/log/syslog';
}

function rawSyslogLine(e) {
  if (e.cat === 'audit') return e.msg;
  const host = ST.hostname || 'linuxlab';
  const tagStr = e.pid != null ? `${e.tag}[${e.pid}]` : e.tag;
  return `${fmtSyslogTs(e.t)} ${host} ${tagStr}: ${e.msg}`;
}

function openLogsGui(c) {
  const win = openWin({ title: 'Logs', icon: 'logs', app: 'logs', proc: c.pid, w: 900, h: 560, minW: 540, minH: 360 });
  let cat = c.args || 'all', search = '', curRows = [];
  const cats = [
    ['all', 'All Logs'],
    ['important', 'Important (Warn/Err)'],
    ['auth', 'Security & Auth (auth.log)'],
    ['ufw', 'Firewall (ufw.log)'],
    ['system', 'System (syslog)'],
    ['kern', 'Hardware / Kernel'],
    ['audit', 'Auditd (audit.log)'],
    ['clamav', 'ClamAV (clamav.log)'],
  ];
  const side = h('div', { class: 'glogs-side' });
  const qInp = h('input', { placeholder: 'Search messages, units, IPs...', style: { flex: 1 } });
  const refBtn = h('button', { class: 'btn sm', onclick: () => draw() }, 'Refresh');
  const detail = h('div', { class: 'glogs-detail' }, 'Select a log entry to preview, or double-click an entry to open Log Properties.');

  const showPreview = r => {
    if (!r) return;
    clear(detail).appendChild(h('div', { class: 'kv' },
      'Log File:', logFileOf(r),
      'Timestamp:', fmtDT(r.t, 'date'),
      'Systemd Unit:', r.unit,
      'Identifier:', `${r.tag}${r.pid ? '[' + r.pid + ']' : ''}`,
      'Priority:', `${LOG_PRIO[r.prio] || 'info'} (${r.prio})`,
      'Message:', h('span', { class: 'mono selectable' }, r.msg)));
  };

  const copyLine = txt => { try { navigator.clipboard.writeText(txt); } catch (e) {} };

  function openLogProps(entry) {
    let cur = entry;
    const w = openWin({
      title: `Log Properties — ${cur.tag} (#${cur.id})`,
      icon: 'logs',
      dialog: true,
      sizable: true,
      minW: 460,
      minH: 380,
      parent: win,
      w: 660,
      h: 520,
      app: 'logprops',
    });

    const bodyWrap = h('div', { class: 'logprops' });
    w.body.appendChild(bodyWrap);

    function renderProps(tabStart = 0) {
      clear(bodyWrap);
      w.setTitle(`Log Properties — ${cur.tag} (#${cur.id})`);
      const list = lv.rows.length ? lv.rows : curRows;
      const idx = list.findIndex(x => x.id === cur.id);
      const raw = rawSyslogLine(cur);
      const jsonObj = {
        __REALTIME_TIMESTAMP: String(cur.t * 1000),
        _HOSTNAME: ST.hostname || 'linuxlab',
        _SYSTEMD_UNIT: cur.unit,
        SYSLOG_IDENTIFIER: cur.tag,
        ...(cur.pid != null ? { _PID: String(cur.pid) } : {}),
        PRIORITY: String(cur.prio),
        PRIORITY_NAME: LOG_PRIO[cur.prio] || 'info',
        CATEGORY: cur.cat,
        LOG_FILE: logFileOf(cur),
        MESSAGE: cur.msg,
      };
      const t = tabs([
        { label: 'General', render: pg => pg.appendChild(h('div', { class: 'logprops-page' },
          h('pre', { class: 'log-msg-box selectable' }, cur.msg + '\n\nRaw log line:\n' + raw),
          h('div', { class: 'kv selectable' },
            'Log File:', logFileOf(cur),
            'Record ID:', String(cur.id),
            'Logged:', fmtDT(cur.t, 'date'),
            'ISO Timestamp:', fmtDT(cur.t, 'iso_sec'),
            'Systemd Unit:', cur.unit,
            'Process / PID:', `${cur.tag}${cur.pid != null ? ' [' + cur.pid + ']' : ''}`,
            'Priority:', `${LOG_PRIO[cur.prio] || 'info'} (${cur.prio})`,
            'Category:', cur.cat,
            'Hostname:', ST.hostname || 'linuxlab'))) },
        { label: 'Details (Journald JSON)', render: pg => pg.appendChild(h('div', { class: 'logprops-page' },
          h('pre', { class: 'log-json selectable' }, JSON.stringify(jsonObj, null, 2)),
          h('div', { class: 'small muted mono selectable' }, raw))) },
      ], { start: tabStart });

      const prevBtn = h('button', { class: 'btn', disabled: idx <= 0, onclick: () => { cur = list[idx - 1]; lv.select(cur.id); showPreview(cur); renderProps(t.cur); } }, '▲ Previous');
      const nextBtn = h('button', { class: 'btn', disabled: idx < 0 || idx >= list.length - 1, onclick: () => { cur = list[idx + 1]; lv.select(cur.id); showPreview(cur); renderProps(t.cur); } }, '▼ Next');
      const copyBtn = h('button', { class: 'btn', onclick: e => { copyLine(raw); e.target.textContent = 'Copied!'; setTimeout(() => { if (!w.closed) e.target.textContent = 'Copy'; }, 1200); } }, 'Copy');
      const closeBtn = h('button', { class: 'btn primary', onclick: () => w.close() }, 'Close');
      bodyWrap.append(t.el, h('div', { class: 'dlgfoot' }, prevBtn, nextBtn, h('div', { class: 'grow' }), copyBtn, closeBtn));
    }

    renderProps(0);
  }

  const lv = listView({
    sortKey: 't', sortDir: -1,
    keyOf: r => r.id,
    columns: [
      { key: 't', label: 'Time', w: 145, fmt: r => fmtDT(r.t, 'iso_sec') },
      { key: 'tag', label: 'Process / Tag', w: 135 },
      { key: 'prio', label: 'Level', w: 75, fmt: r => LOG_PRIO[r.prio] || 'info' },
      { key: 'msg', label: 'Message', w: 420 },
    ],
    onSelect: sel => showPreview(sel[0]),
    onOpen: r => openLogProps(r),
    onContext: (r, e) => contextMenu(e.clientX, e.clientY, [
      { label: 'Log Properties', bold: true, icon: 'info', action: () => openLogProps(r) },
      { label: 'Copy Raw Log Line', icon: 'file', action: () => copyLine(rawSyslogLine(r)) },
    ]),
    empty: 'No matching log entries.',
  });

  win.body.appendChild(h('div', { class: 'glogs' },
    side,
    makeSplitter(side, { min: 130, max: 360, def: 195 }),
    h('div', { class: 'glogs-main' },
      h('div', { class: 'glogs-top' }, qInp, refBtn),
      lv.el,
      detail)));

  function draw() {
    clear(side);
    for (const [k, lbl] of cats) {
      side.appendChild(h('div', { class: 'gi' + (cat === k ? ' on' : ''), onclick: () => { cat = k; draw(); } }, lbl));
    }
    let rows = ST.journal.slice();
    if (cat === 'important') rows = rows.filter(e => e.prio <= 4);
    else if (cat !== 'all') rows = rows.filter(e => e.cat === cat);
    if (search) {
      const q = lc(search);
      rows = rows.filter(e => lc(e.msg + ' ' + e.tag + ' ' + e.unit).includes(q));
    }
    curRows = rows.slice(-400);
    lv.setRows(curRows);
  }
  qInp.addEventListener('input', () => { search = qInp.value; draw(); });
  win.on('logs', debounce(draw, 250));
  draw();
  return win;
}
