// ---------- Task Scheduler ----------
function openTaskSched(c) {
  const win = openWin({ title: 'Task Scheduler', icon: 'taskschd', app: 'taskschd', proc: c.pid, w: 1100, h: 660, minW: 760 });
  const tok = () => makeToken(c.user, c.elevated);
  const st = { node: 'root', sel: null, tab: 0 };
  const F = mmcFrame(win, { refresh: () => show(st.node), help: 'Task Scheduler runs programs automatically: at a time, every day, when the computer starts or when a user signs in.\nAttackers like it for the same reason (persistence).' });
  const folders = () => uniq(ST.tasks.map(t => t.path).concat(ST.extraFolders || []));
  function kidsOf(path) {
    const pre = path === '\\' ? '\\' : path + '\\';
    const names = uniq(folders().filter(f => f !== path && lc(f).startsWith(lc(pre))).map(f => f.slice(pre.length).split('\\')[0]));
    return names.sort().map(n => ({ key: pre + n, label: n, icon: 'folder', kids: () => kidsOf(pre + n) }));
  }
  const tv = treeView({ roots: () => [{ key: 'root', label: 'Task Scheduler (Local)', icon: 'taskschd', kids: () => [{ key: '\\', label: 'Task Scheduler Library', icon: 'folder', kids: () => kidsOf('\\') }] }], open: ['root', '\\'], sel: 'root', onSelect: n => show(n.key) });
  F.tree.appendChild(tv.el);
  let lv = null, bottom = null;
  function show(key) {
    st.node = key; clear(F.center); lv = null;
    if (key === 'root') { summary(); actionsFor(null); return; }
    const head = h('div', { class: 'panehead' }, h('b', null, key === '\\' ? 'Task Scheduler Library' : key));
    lv = listView({
      keyOf: t => t.id, sortKey: 'name',
      columns: [
        { key: 'name', label: 'Name', w: 260, sort: t => lc(t.name) }, { key: 'status', label: 'Status', w: 80, fmt: t => taskStatus(t), sort: t => taskStatus(t) },
        { key: 'trig', label: 'Triggers', w: 260, fmt: t => t.triggers.length ? (t.triggers.length > 1 ? 'Multiple triggers defined' : trigText(t.triggers[0])) : '', title: t => t.triggers.map(trigText).join('\n') },
        { key: 'next', label: 'Next Run Time', w: 150, fmt: t => { const n = taskNext(t); return n ? fmtDT(n) : ''; }, sort: t => taskNext(t) || 0 },
        { key: 'last', label: 'Last Run Time', w: 150, fmt: t => t.lastRun ? fmtDT(t.lastRun) : '11/30/1999 12:00:00 AM', sort: t => t.lastRun || 0 },
        { key: 'res', label: 'Last Run Result', w: 250, fmt: t => resText(t.lastResult), title: true },
        { key: 'author', label: 'Author', w: 180 }, { key: 'created', label: 'Created', w: 150, fmt: t => fmtDT(t.created), sort: t => t.created },
      ],
      iconOf: () => 'task',
      onSelect: s => { st.sel = s[0] ? s[0].id : null; drawBottom(); actionsFor(s[0]); },
      onOpen: t => taskProps(t),
      onContext: (t, e) => contextMenu(e.clientX, e.clientY, itemActions(t).map(x => x && { label: x.label, icon: x.icon, action: x.action, disabled: x.disabled })),
      empty: 'There are no items to show in this view.',
    });
    bottom = h('div', { style: { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 } });
    F.center.append(head, h('div', { class: 'split-v' }, h('div', { class: 'top' }, lv.el), h('div', { class: 'bot' }, bottom)));
    refresh();
    actionsFor(null);
  }
  function refresh() {
    if (!lv) return;
    lv.setRows(ST.tasks.filter(t => t.path === st.node));
    if (st.sel) { const t = ST.tasks.find(x => x.id === st.sel); if (t && t.path === st.node) lv.select(t.id); else { st.sel = null; drawBottom(); } }
    else drawBottom();
  }
  function summary() {
    const since = Date.now() - 86400000;
    const evs = (ST.logs['Microsoft-Windows-TaskScheduler/Operational'] || []).filter(e => e.t >= since);
    const run = evs.filter(e => e.id === 100).length, ok = evs.filter(e => e.id === 102).length, bad = evs.filter(e => [101, 103, 203].includes(e.id)).length;
    const active = ST.tasks.filter(t => t.enabled && taskNext(t));
    const l2 = listView({ keyOf: t => t.id, sortKey: 'next', columns: [{ key: 'name', label: 'Task Name', w: 330 }, { key: 'next', label: 'Next Run Time', w: 170, fmt: t => fmtDT(taskNext(t)), sort: t => taskNext(t) }, { key: 'trig', label: 'Triggers', w: 260, fmt: t => t.triggers.map(trigText).join('; ') }, { key: 'loc', label: 'Location', w: 200, fmt: t => t.path }], onOpen: t => { tv.select(t.path, true); setTimeout(() => lv && lv.select(t.id), 30); } });
    l2.setRows(active);
    F.center.append(h('div', { class: 'intro' }, h('h3', null, 'Overview of Task Scheduler'), h('p', null, 'You can use Task Scheduler to create and manage common tasks that your computer will carry out automatically at the times you specify. To begin, click a command in the Action menu.'),
      h('h3', { style: { marginTop: '14px' } }, 'Task Status'), h('p', null, `Status of tasks that have started in the last 24 hours:  Total: ${run} - ${ok} succeeded, ${bad} failed, ${ST.tasks.filter(t => t.running).length} running`),
      h('h3', { style: { marginTop: '14px' } }, 'Active Tasks'), h('p', { class: 'muted' }, 'Active tasks are tasks that are currently enabled and have not expired.')), h('div', { style: { flex: 1, minHeight: '160px', display: 'flex' } }, l2.el));
  }
  function drawBottom() {
    if (!bottom) return;
    clear(bottom);
    const t = ST.tasks.find(x => x.id === st.sel);
    if (!t) { bottom.appendChild(h('div', { class: 'detail muted' }, 'Select a task to see its details.')); return; }
    const pages = [
      { label: 'General', render: pg => pg.append(h('div', { class: 'pgrid', style: { gridTemplateColumns: '150px 1fr' } }, 'Name:', t.name, 'Location:', t.path, 'Author:', t.author || '', 'Description:', t.desc || ''),
        h('fieldset', { class: 'grp', style: { marginTop: '10px' } }, h('legend', null, 'Security options'), h('div', null, 'When running the task, use the following user account:  ', h('b', null, t.user === 'SYSTEM' ? 'SYSTEM' : t.user === 'LOCAL SERVICE' ? 'LOCAL SERVICE' : `${ST.hostname}\\${t.user}`)), h('div', null, t.onlyLoggedOn ? '◉ Run only when user is logged on' : '◉ Run whether user is logged on or not'), h('div', null, (t.highest ? '☑' : '☐') + ' Run with highest privileges'))) },
      { label: 'Triggers', render: pg => { const l = listView({ keyOf: (x, i) => JSON.stringify(x), columns: [{ key: 'k', label: 'Trigger', w: 120, fmt: x => trigKind(x) }, { key: 'd', label: 'Details', w: 420, fmt: x => trigText(x) }, { key: 's', label: 'Status', w: 90, fmt: x => x.disabled ? 'Disabled' : 'Enabled' }] }); l.setRows(t.triggers); l.el.style.border = '1px solid #ddd'; pg.appendChild(l.el); } },
      { label: 'Actions', render: pg => { const l = listView({ keyOf: x => x.exe + x.args, columns: [{ key: 'k', label: 'Action', w: 140, fmt: () => 'Start a program' }, { key: 'd', label: 'Details', w: 520, fmt: x => x.exe + (x.args ? ' ' + x.args : '') }] }); l.setRows(t.actions); l.el.style.border = '1px solid #ddd'; pg.appendChild(l.el); } },
      { label: 'History', render: pg => { const ev = (ST.logs['Microsoft-Windows-TaskScheduler/Operational'] || []).filter(e => e.d && e.d.task === taskFull(t)).slice().reverse(); const l = listView({ keyOf: e => e.r, columns: [{ key: 'l', label: 'Level', w: 100, fmt: e => evtLevel(e) }, { key: 't', label: 'Date and Time', w: 170, fmt: e => fmtDT(e.t), sort: e => e.t }, { key: 'id', label: 'Event ID', w: 70 }, { key: 'c', label: 'Task Category', w: 170, fmt: e => evtTask(e) }, { key: 'm', label: 'Message', w: 500, fmt: e => evtMessage(e), title: true }], empty: 'No history for this task.' }); l.setRows(ev); l.el.style.border = '1px solid #ddd'; pg.appendChild(l.el); } },
    ];
    const tb = tabs(pages, { start: st.tab, onChange: i => { st.tab = i; } });
    bottom.appendChild(tb.el);
  }
  function itemActions(t) {
    return [
      { label: 'Run', icon: 'run', action: () => { runTask(t, 'user', c.user); } },
      { label: 'End', icon: 'stop', disabled: !t.running, action: () => endTask(t) },
      { label: t.enabled ? 'Disable' : 'Enable', icon: t.enabled ? 'pause' : 'run', action: () => { try { setTaskEnabled(t, !t.enabled, tok()); } catch (e) { errBox(e.message, win, 'Task Scheduler'); } } },
      { label: 'Properties', icon: 'props', action: () => taskProps(t) },
      { label: 'Delete', icon: 'del', action: async () => { if (await confirmBox('Are you sure you want to delete this task?', win, 'Task Scheduler')) { try { deleteTask(t, tok()); st.sel = null; } catch (e) { errBox(e.message, win, 'Task Scheduler'); } } } },
    ];
  }
  function actionsFor(t) {
    const folder = st.node === 'root' ? '\\' : st.node;
    F.setActions([
      { head: st.node === 'root' ? 'Task Scheduler (Local)' : (st.node === '\\' ? 'Task Scheduler Library' : baseName('C:' + st.node)), items: [
        { label: 'Create Basic Task...', icon: 'task', action: () => basicTaskWizard(win, folder, c) },
        { label: 'Display All Running Tasks', icon: 'run', action: () => { const r = ST.tasks.filter(x => x.running); infoBox(r.length ? r.map(x => taskFull(x)).join('\n') : 'There are no running tasks.', win, 'All Running Tasks'); } },
        st.node !== 'root' ? { label: 'New Folder...', icon: 'newf', action: async () => { const n = await promptBox({ title: 'Create Folder', label: 'Name:', parent: win }); if (!n) return; if (!tok().elevated && folder !== '\\') return errBox('Access is denied.', win); ST.extraFolders = (ST.extraFolders || []).concat([(folder === '\\' ? '\\' : folder + '\\') + n]); saveState(); tv.draw(); } } : null,
        { label: 'Refresh', icon: 'refresh', action: () => show(st.node) },
        { label: 'Help', icon: 'question', action: () => infoBox('Create Basic Task... walks you through: name > trigger > time > action (program) > finish.', win, 'Task Scheduler') },
      ] },
      t ? { head: 'Selected Item', items: itemActions(t) } : null,
    ]);
  }
  win.on('tasks', debounce(() => { if (st.node === 'root') show('root'); else refresh(); tv.draw(); }, 80));
  win.on('tick', () => { if (lv && st.node !== 'root') lv.draw(); });
  show('root');
  return win;
}
function basicTaskWizard(parent, folder, c) {
  const S = { step: 0, name: '', desc: '', trig: 'daily', at: null, every: 1, days: [], action: 'program', exe: '', args: '', dir: '' };
  const now = localParts(Date.now() + 120000);
  S.date = `${now.y}-${pad(now.mo)}-${pad(now.d)}`; S.time = `${pad(now.h)}:${pad(now.mi)}`;
  S.days = [WD.indexOf(now.wd)];
  dialogWin({ title: 'Create Basic Task Wizard', parent, w: 720, h: 470, build(win, done) {
    const steps = h('div', { class: 'steps' }), page = h('div', { class: 'page' });
    const back = h('button', { class: 'btn', onclick: () => { S.step = S.step === 3 && !timed() ? 1 : S.step - 1; draw(); } }, '< Back');
    const next = h('button', { class: 'btn primary' }, 'Next >');
    win.body.appendChild(h('div', { style: { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 } }, h('div', { class: 'wiz', style: { flex: 1, minHeight: 0 } }, steps, page), h('div', { class: 'dlgfoot' }, back, next, h('button', { class: 'btn', onclick: () => done(null) }, 'Cancel'))));
    const timed = () => ['daily', 'weekly', 'once'].includes(S.trig);
    const NAMES = ['Create a Basic Task', 'Trigger', timed() ? ({ daily: 'Daily', weekly: 'Weekly', once: 'One Time' })[S.trig] : '', 'Action', 'Start a Program', 'Finish'];
    function draw() {
      const names = ['Create a Basic Task', 'Trigger', ({ daily: 'Daily', weekly: 'Weekly', once: 'One Time' })[S.trig] || '', 'Action', 'Start a Program', 'Finish'];
      clear(steps); names.forEach((n, i) => { if (n) steps.appendChild(h('div', { class: i === S.step ? 'on' : '' }, n)); });
      clear(page); back.disabled = S.step === 0; next.textContent = S.step === 5 ? 'Finish' : 'Next >';
      const radio = (group, val, label) => { const r = h('input', { type: 'radio', name: group + win.id, checked: S[group] === val }); r.addEventListener('change', () => { S[group] = val; }); return h('label', { class: 'ck' }, r, label); };
      if (S.step === 0) {
        const n = h('input', { value: S.name, style: { width: '100%' } }), d = h('textarea', { class: 'inp', rows: 3, style: { width: '100%' } }, S.desc);
        n.addEventListener('input', () => { S.name = n.value; }); d.addEventListener('input', () => { S.desc = d.value; });
        page.append(h('h3', null, 'Create a Basic Task'), h('div', { class: 'muted' }, 'Use this wizard to quickly schedule a common task.'), h('div', { class: 'form' }, 'Name:', n, 'Description:', d));
        setTimeout(() => n.focus(), 30);
      }
      if (S.step === 1) page.append(h('h3', null, 'Task Trigger'), h('div', null, 'When do you want the task to start?'), h('div', { class: 'col' }, radio('trig', 'daily', 'Daily'), radio('trig', 'weekly', 'Weekly'), radio('trig', 'once', 'One time'), radio('trig', 'boot', 'When the computer starts'), radio('trig', 'logon', 'When I log on')));
      if (S.step === 2) {
        const d = h('input', { type: 'date', value: S.date }), t = h('input', { type: 'time', value: S.time, step: 1 }), ev = h('input', { type: 'number', value: S.every, min: 1, style: { width: '70px' } });
        d.addEventListener('change', () => { S.date = d.value; }); t.addEventListener('change', () => { S.time = t.value; }); ev.addEventListener('input', () => { S.every = Math.max(1, +ev.value || 1); });
        page.append(h('h3', null, ({ daily: 'Daily', weekly: 'Weekly', once: 'One Time' })[S.trig]), h('div', { class: 'form' }, 'Start:', h('div', { class: 'row' }, d, t)));
        if (S.trig === 'daily') page.append(h('div', { class: 'row' }, 'Recur every:', ev, 'days'));
        if (S.trig === 'weekly') page.append(h('div', { class: 'row' }, 'Recur every:', ev, 'weeks on:'), h('div', { class: 'row', style: { flexWrap: 'wrap' } }, WD.map((w, i) => { const cb = h('input', { type: 'checkbox', checked: S.days.includes(i) }); cb.addEventListener('change', () => { S.days = cb.checked ? uniq(S.days.concat([i])) : S.days.filter(x => x !== i); }); return h('label', { class: 'ck' }, cb, w); })));
        page.append(h('div', { class: 'small muted' }, 'Tip: choose a time 1-2 minutes from now and watch the task start by itself.'));
      }
      if (S.step === 3) page.append(h('h3', null, 'Action'), h('div', null, 'What action do you want the task to perform?'), h('div', { class: 'col' }, radio('action', 'program', 'Start a program'), h('label', { class: 'ck dis' }, h('input', { type: 'radio', disabled: true }), 'Send an e-mail (deprecated)'), h('label', { class: 'ck dis' }, h('input', { type: 'radio', disabled: true }), 'Display a message (deprecated)')));
      if (S.step === 4) {
        const p = h('input', { value: S.exe, style: { flex: 1 } }), a = h('input', { value: S.args, style: { width: '100%' } }), d = h('input', { value: S.dir, style: { width: '100%' } });
        p.addEventListener('input', () => { S.exe = p.value; }); a.addEventListener('input', () => { S.args = a.value; }); d.addEventListener('input', () => { S.dir = d.value; });
        page.append(h('h3', null, 'Start a Program'), h('div', null, 'Program/script:'), h('div', { class: 'row' }, p, h('button', { class: 'btn', onclick: async () => { const f = await fileDialog({ mode: 'open', parent: win, path: 'C:\\Windows\\System32' }); if (f) { S.exe = f; p.value = f; } } }, 'Browse...')),
          h('div', { class: 'form' }, 'Add arguments (optional):', a, 'Start in (optional):', d), h('div', { class: 'small muted' }, 'Examples: notepad.exe   |   C:\\Windows\\System32\\cmd.exe with arguments /k echo Hello from Task Scheduler'));
        setTimeout(() => p.focus(), 30);
      }
      if (S.step === 5) page.append(h('h3', null, 'Summary'), h('div', { class: 'pgrid', style: { gridTemplateColumns: '120px 1fr' } }, 'Name:', S.name, 'Description:', S.desc, 'Trigger:', ({ daily: 'Daily', weekly: 'Weekly', once: 'One time', boot: 'When the computer starts', logon: 'When I log on' })[S.trig] + (timed() ? `; At ${S.time}` : ''), 'Action:', 'Start a program; ' + S.exe + (S.args ? ' ' + S.args : '')), h('div', { class: 'muted' }, 'When you click Finish, the new task will be created and added to your Windows schedule.'));
    }
    next.onclick = () => {
      if (S.step === 0 && !S.name.trim()) return errBox('The task name cannot be empty.', win, 'Task Scheduler');
      if (S.step === 4 && !S.exe.trim()) return errBox('The Program/script field cannot be empty.', win, 'Task Scheduler');
      if (S.step === 1 && !timed()) { S.step = 3; draw(); return; }
      if (S.step < 5) { S.step++; draw(); return; }
      const [y, mo, d] = S.date.split('-').map(Number), [hh, mi, ss] = S.time.split(':').map(Number);
      const at = localToTs(y, mo, d, hh, mi, ss || 0);
      const trig = timed() ? { type: S.trig, at, every: S.every, days: S.trig === 'weekly' ? (S.days.length ? S.days : [WD.indexOf(localParts(at).wd)]) : undefined } : S.trig === 'logon' ? { type: 'logon', user: c.user } : { type: 'boot' };
      try { createTask({ path: folder, name: S.name.trim(), desc: S.desc, triggers: [trig], actions: [{ exe: S.exe.trim(), args: S.args.trim(), dir: S.dir.trim() }], user: c.user }, makeToken(c.user, c.elevated)); done(true); }
      catch (e) { errBox(e.message, win, 'Task Scheduler'); }
    };
    draw();
  } });
}
function taskProps(t) {
  const parent = WM.wins.find(w => w.app === 'taskschd');
  const tok = curToken(parent && parent.elevated);
  dialogWin({ title: t.name + ' Properties (Local Computer)', parent, w: 620, h: 470, build(win, done) {
    const desc = h('textarea', { class: 'inp', rows: 3, style: { width: '100%' } }, t.desc || '');
    const hi = h('input', { type: 'checkbox', checked: t.highest });
    const exe = h('input', { value: (t.actions[0] || {}).exe || '', style: { width: '100%' } }), args = h('input', { value: (t.actions[0] || {}).args || '', style: { width: '100%' } });
    const trigs = t.triggers.slice();
    const tl = h('div');
    const drawT = () => { clear(tl); trigs.forEach((x, i) => tl.appendChild(h('div', { class: 'row', style: { justifyContent: 'space-between', borderBottom: '1px solid #eee', padding: '4px 0' } }, h('span', null, `${trigKind(x)} — ${trigText(x)}`), h('button', { class: 'btn sm', onclick: () => { trigs.splice(i, 1); drawT(); } }, 'Delete')))); if (!trigs.length) tl.appendChild(h('div', { class: 'muted' }, 'No triggers (the task only runs when you click Run).')); };
    drawT();
    const t2 = tabs([
      { label: 'General', render: pg => pg.append(h('div', { class: 'form' }, 'Name:', t.name, 'Location:', t.path, 'Author:', t.author || '', 'Description:', desc), h('div', { style: { marginTop: '10px' } }, 'Run as: ', h('b', null, t.user)), h('label', { class: 'ck', style: { marginTop: '8px' } }, hi, 'Run with highest privileges')) },
      { label: 'Triggers', render: pg => pg.appendChild(tl) },
      { label: 'Actions', render: pg => pg.append(h('div', { class: 'form' }, 'Program/script:', exe, 'Add arguments:', args)) },
    ]);
    win.body.appendChild(h('div', { class: 'props' }, t2.el, h('div', { class: 'dlgfoot' }, h('button', { class: 'btn primary', onclick: () => {
      try { updateTask(t, { desc: desc.value, highest: hi.checked, triggers: trigs, actions: [{ exe: exe.value.trim(), args: args.value.trim() }].concat(t.actions.slice(1)) }, tok); done(true); } catch (e) { errBox(e.message, win, 'Task Scheduler'); }
    } }, 'OK'), h('button', { class: 'btn', onclick: () => done(null) }, 'Cancel'))));
  } });
}
