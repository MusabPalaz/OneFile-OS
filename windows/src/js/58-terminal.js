// ---------- Windows Terminal (Multi-Tab, Split Panes, Profiles & Find) ----------
const WT_PROFILES = [
  { id: 'ps', name: 'Windows PowerShell', kind: 'ps', elevated: false, icon: 'ps' },
  { id: 'cmd', name: 'Command Prompt', kind: 'cmd', elevated: false, icon: 'cmd' },
  { id: 'ps-admin', name: 'PowerShell (Admin)', kind: 'ps', elevated: true, icon: 'ps' },
  { id: 'cmd-admin', name: 'Command Prompt (Admin)', kind: 'cmd', elevated: true, icon: 'cmd' },
];

function openWinTerminal(c) {
  const user = (c && c.user) || (RT.session && RT.session.user) || MASTER;
  const win = openWin({
    title: 'Windows Terminal',
    icon: 'wt',
    app: 'terminal',
    proc: c && c.pid,
    w: 940,
    h: 560,
    minW: 540,
    minH: 320,
    dark: true,
  });

  const conhost = spawnProc({
    name: 'conhost.exe', user, kind: 'bg', mem: 8200,
    ppid: c && c.pid, desc: 'OpenConsole Terminal Host',
    cmd: 'C:\\Program Files\\WindowsApps\\Microsoft.WindowsTerminal\\OpenConsole.exe',
  }, true);
  const proc = c && c.pid ? procByPid(c.pid) : null;
  if (proc) {
    const prev = proc.onKill;
    proc.onKill = w => { killProc(conhost.pid); if (prev) prev(w); };
  }

  let tabSeq = 0;
  let paneSeq = 0;
  let activeTabId = null;
  let fontSize = (ST.cfg && ST.cfg.termFont) || 14;
  const tabsList = [];

  let findOpen = false;
  let findHits = [];
  let findIdx = -1;

  const tabsLeft = h('div', { class: 'wt-tabs-l' });
  const bNewTab = h('button', { class: 'wt-tbtn wt-add', type: 'button', title: 'New tab (Ctrl+Shift+T)', onclick: () => addTab('ps') }, '+');
  const bProfile = h('button', {
    class: 'wt-tbtn wt-prof', type: 'button', title: 'New tab with profile',
    onclick: e => {
      e.stopPropagation();
      const r = bProfile.getBoundingClientRect();
      contextMenu(r.left, r.bottom + 2, WT_PROFILES.map(p => ({
        label: p.name, icon: p.icon,
        action: () => addTab(p.id),
      })).concat([
        { sep: 1 },
        { label: 'Split Right (Alt+Shift+D)', action: () => splitActivePane('row') },
        { label: 'Split Down (Alt+Shift+-)', action: () => splitActivePane('col') },
      ]));
    },
  }, '▾');

  const bSplitR = h('button', { class: 'wt-tbtn', type: 'button', title: 'Split pane right (Alt+Shift+D)', onclick: () => splitActivePane('row') }, '◫');
  const bSplitD = h('button', { class: 'wt-tbtn', type: 'button', title: 'Split pane down (Alt+Shift+-)', onclick: () => splitActivePane('col') }, '⬓');
  const bCloseP = h('button', { class: 'wt-tbtn', type: 'button', title: 'Close active pane (Ctrl+Shift+W)', onclick: () => { const t = curTab(); if (t) closePane(t.activePaneId); } }, '✕');
  const bFind = h('button', { class: 'wt-tbtn', type: 'button', title: 'Find in pane (Ctrl+Shift+F)', onclick: () => toggleFind() }, icon('search'));
  const bFontDec = h('button', { class: 'wt-tbtn', type: 'button', title: 'Decrease font size', onclick: () => setFontSize(fontSize - 1) }, 'A-');
  const bFontInc = h('button', { class: 'wt-tbtn', type: 'button', title: 'Increase font size', onclick: () => setFontSize(fontSize + 1) }, 'A+');

  const tabBar = h('div', { class: 'wt-tabs' },
    tabsLeft,
    bNewTab,
    bProfile,
    h('div', { class: 'wt-tacts' }, bSplitR, bSplitD, bCloseP, bFind, bFontDec, bFontInc));

  const findInp = h('input', { class: 'wt-find-inp', placeholder: 'Find in terminal output...' });
  const findCnt = h('span', { class: 'wt-find-cnt' }, '0/0');
  const findPrev = h('button', { class: 'wt-tbtn', type: 'button', title: 'Previous match', onclick: () => stepFind(-1) }, '▲');
  const findNext = h('button', { class: 'wt-tbtn', type: 'button', title: 'Next match', onclick: () => stepFind(1) }, '▼');
  const findClose = h('button', { class: 'wt-tbtn', type: 'button', title: 'Close find (Esc)', onclick: () => toggleFind(false) }, '×');
  const findBar = h('div', { class: 'wt-find hidden' }, findInp, findCnt, findPrev, findNext, findClose);

  const body = h('div', { class: 'wt-body' });
  const wrap = h('div', { class: 'wt-app', tabindex: -1 }, tabBar, body, findBar);
  win.body.appendChild(wrap);

  const curTab = () => tabsList.find(t => t.id === activeTabId) || tabsList[0] || null;
  const profOf = id => WT_PROFILES.find(p => p.id === id) || WT_PROFILES[0];

  function allLeaves(node, out = []) {
    if (!node) return out;
    if (node.type === 'leaf') out.push(node);
    else { allLeaves(node.a, out); allLeaves(node.b, out); }
    return out;
  }

  function findLeaf(node, paneId) {
    if (!node) return null;
    if (node.type === 'leaf') return node.id === paneId ? node : null;
    return findLeaf(node.a, paneId) || findLeaf(node.b, paneId);
  }

  function replaceNode(root, targetId, replacement) {
    if (!root) return replacement;
    if (root.type === 'leaf') return root.id === targetId ? replacement : root;
    root.a = replaceNode(root.a, targetId, replacement);
    root.b = replaceNode(root.b, targetId, replacement);
    return root;
  }

  function removeLeafFromTree(node, paneId) {
    if (!node) return null;
    if (node.type === 'leaf') return node.id === paneId ? null : node;
    const na = removeLeafFromTree(node.a, paneId);
    const nb = removeLeafFromTree(node.b, paneId);
    if (!na) return nb;
    if (!nb) return na;
    node.a = na;
    node.b = nb;
    return node;
  }

  function makeLeaf(profileId, customOpts = {}) {
    const prof = profOf(profileId);
    const id = 'p' + (++paneSeq);
    const tabRef = { id: null };
    const paneCfg = {
      user,
      elevated: customOpts.elevated !== undefined ? customOpts.elevated : prof.elevated,
      cwd: customOpts.cwd || (c && c.cwd) || undefined,
      args: customOpts.args || '',
      opts: customOpts.opts,
    };
    const pane = createTermPane(paneCfg, prof.kind, win, {
      onTitle: title => {
        const t = tabsList.find(x => x.id === tabRef.tId);
        if (t && !t.customTitle) {
          t.title = title;
          renderTabs();
        }
      },
      onClose: () => closePane(id),
      isActive: () => WM.active === win && !win.closed && !win.min && !win.blockedBy && curTab() && curTab().activePaneId === id,
      isClosed: () => win.closed || !tabsList.some(x => findLeaf(x.root, id)),
      onFocus: () => {
        const t = tabsList.find(x => findLeaf(x.root, id));
        if (t && t.activePaneId !== id) {
          t.activePaneId = id;
          updateLeafFocusClasses();
        }
      },
    });
    pane.term.style.fontSize = fontSize + 'px';
    const leafEl = h('div', { class: 'wt-leaf', 'data-pane-id': id }, pane.term);
    leafEl.addEventListener('mousedown', () => {
      const t = curTab();
      if (t) {
        t.activePaneId = id;
        updateLeafFocusClasses();
      }
    });
    return { type: 'leaf', id, profileId: prof.id, pane, el: leafEl, tabRef };
  }

  function assignTabRefs(node, tabId) {
    for (const lf of allLeaves(node)) lf.tabRef.tId = tabId;
  }

  function updateLeafFocusClasses() {
    const t = curTab();
    for (const el of body.querySelectorAll('.wt-leaf')) {
      el.classList.toggle('active', !!(t && el.dataset && el.dataset.paneId === t.activePaneId));
    }
  }

  function setFontSize(next) {
    fontSize = clamp(next, 10, 24);
    for (const t of tabsList) {
      for (const lf of allLeaves(t.root)) lf.pane.term.style.fontSize = fontSize + 'px';
    }
  }

  function renderTabs() {
    clear(tabsLeft);
    for (const t of tabsList) {
      const prof = profOf(t.profileId);
      const on = t.id === activeTabId;
      const tabEl = h('div', {
        class: 'wt-tab' + (on ? ' on' : ''),
        title: t.title || prof.name,
        onclick: () => switchTab(t.id),
      },
      icon(prof.icon),
      h('span', { class: 'wt-tab-ttl' }, t.title || prof.name),
      h('button', { class: 'wt-tab-x', type: 'button', title: 'Close tab', onclick: e => { e.stopPropagation(); closeTab(t.id); } }, '×'));
      tabEl.addEventListener('contextmenu', e => {
        e.preventDefault();
        e.stopPropagation();
        contextMenu(e.clientX, e.clientY, [
          { label: 'Rename Tab...', action: async () => {
            const nm = await promptBox({ title: 'Rename Tab', label: 'Tab name:', value: t.title || prof.name, parent: win });
            if (nm && nm.trim()) { t.title = nm.trim(); t.customTitle = true; renderTabs(); }
          } },
          { label: 'Duplicate Tab', action: () => addTab(t.profileId) },
          { sep: 1 },
          { label: 'Split Right', action: () => { switchTab(t.id); splitActivePane('row'); } },
          { label: 'Split Down', action: () => { switchTab(t.id); splitActivePane('col'); } },
          { sep: 1 },
          { label: 'Close Tab', action: () => closeTab(t.id) },
        ]);
      });
      tabsLeft.appendChild(tabEl);
    }
    const at = curTab();
    win.setTitle(at ? `${at.title || profOf(at.profileId).name} - Windows Terminal` : 'Windows Terminal');
  }

  function renderTreeDom(node) {
    if (!node) return h('div');
    if (node.type === 'leaf') return node.el;
    return h('div', { class: 'wt-split ' + node.dir }, renderTreeDom(node.a), renderTreeDom(node.b));
  }

  function renderWorkspace() {
    clear(body);
    const t = curTab();
    if (!t) return;
    body.appendChild(renderTreeDom(t.root));
    updateLeafFocusClasses();
    const active = findLeaf(t.root, t.activePaneId);
    if (active) active.pane.focus();
    if (findOpen) runFind();
  }

  function switchTab(id) {
    if (!tabsList.some(t => t.id === id)) return;
    activeTabId = id;
    renderTabs();
    renderWorkspace();
  }

  function addTab(profileId = 'ps', customOpts = {}) {
    const prof = profOf(profileId);
    const tid = 't' + (++tabSeq);
    const leaf = makeLeaf(prof.id, customOpts);
    const tab = { id: tid, profileId: prof.id, title: prof.name, customTitle: false, root: leaf, activePaneId: leaf.id };
    assignTabRefs(tab.root, tid);
    tabsList.push(tab);
    activeTabId = tid;
    renderTabs();
    renderWorkspace();
    return tab;
  }

  function splitActivePane(dir, profileId) {
    const t = curTab();
    if (!t) return;
    const curLeaf = findLeaf(t.root, t.activePaneId) || allLeaves(t.root)[0];
    if (!curLeaf) return;
    const newLeaf = makeLeaf(profileId || curLeaf.profileId || t.profileId);
    const splitNode = { type: 'split', dir: dir === 'col' ? 'col' : 'row', a: curLeaf, b: newLeaf };
    t.root = replaceNode(t.root, curLeaf.id, splitNode);
    assignTabRefs(t.root, t.id);
    t.activePaneId = newLeaf.id;
    renderWorkspace();
  }

  function closeTab(tabId) {
    const idx = tabsList.findIndex(t => t.id === tabId);
    if (idx < 0) return;
    const [rem] = tabsList.splice(idx, 1);
    for (const lf of allLeaves(rem.root)) lf.pane.destroy();
    if (!tabsList.length) { win.close(); return; }
    if (activeTabId === tabId) activeTabId = tabsList[Math.min(idx, tabsList.length - 1)].id;
    renderTabs();
    renderWorkspace();
  }

  function closePane(paneId) {
    for (const t of tabsList) {
      const lf = findLeaf(t.root, paneId);
      if (!lf) continue;
      lf.pane.destroy();
      const nextRoot = removeLeafFromTree(t.root, paneId);
      if (!nextRoot) {
        const idx = tabsList.indexOf(t);
        tabsList.splice(idx, 1);
        if (!tabsList.length) { win.close(); return; }
        activeTabId = tabsList[Math.min(idx, tabsList.length - 1)].id;
        renderTabs();
        renderWorkspace();
        return;
      }
      t.root = nextRoot;
      if (t.activePaneId === paneId) {
        const rem = allLeaves(t.root);
        t.activePaneId = rem[0] ? rem[0].id : null;
      }
      if (t.id === activeTabId) renderWorkspace();
      return;
    }
  }

  function activeLeafObj() {
    const t = curTab();
    if (!t) return null;
    return findLeaf(t.root, t.activePaneId) || allLeaves(t.root)[0] || null;
  }

  function clearAllHits() {
    for (const t of tabsList) {
      for (const lf of allLeaves(t.root)) lf.pane.search('');
    }
    findHits = [];
    findIdx = -1;
    findCnt.textContent = '0/0';
  }

  function highlightHit() {
    for (const hEl of findHits) hEl.classList.remove('wt-hit-cur');
    if (!findHits.length || findIdx < 0) {
      findCnt.textContent = '0/0';
      return;
    }
    findIdx = (findIdx + findHits.length) % findHits.length;
    const cur = findHits[findIdx];
    cur.classList.add('wt-hit-cur');
    if (cur.scrollIntoView) cur.scrollIntoView({ block: 'center' });
    findCnt.textContent = `${findIdx + 1}/${findHits.length}`;
  }

  function runFind() {
    const lf = activeLeafObj();
    if (!lf) return;
    findHits = lf.pane.search(findInp.value);
    findIdx = findHits.length ? findHits.length - 1 : -1;
    highlightHit();
  }

  function stepFind(delta) {
    if (!findHits.length) { runFind(); return; }
    findIdx += delta;
    highlightHit();
  }

  function toggleFind(force) {
    findOpen = force !== undefined ? !!force : !findOpen;
    findBar.classList.toggle('hidden', !findOpen);
    if (findOpen) {
      runFind();
      findInp.focus();
      findInp.select();
    } else {
      clearAllHits();
      const lf = activeLeafObj();
      if (lf) lf.pane.focus();
    }
  }

  findInp.addEventListener('input', () => runFind());
  findInp.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.stopPropagation(); toggleFind(false); }
    else if (e.key === 'Enter') { e.preventDefault(); stepFind(e.shiftKey ? -1 : 1); }
  });

  win.el.addEventListener('keydown', e => {
    if (e.ctrlKey && e.shiftKey && lc(e.key) === 't') { e.preventDefault(); addTab('ps'); }
    else if (e.ctrlKey && e.shiftKey && lc(e.key) === 'w') { e.preventDefault(); const t = curTab(); if (t) closePane(t.activePaneId); }
    else if (e.ctrlKey && e.shiftKey && lc(e.key) === 'f') { e.preventDefault(); toggleFind(); }
    else if (e.altKey && e.shiftKey && (lc(e.key) === 'd' || e.key === '+' || e.key === '=')) { e.preventDefault(); splitActivePane('row'); }
    else if (e.altKey && e.shiftKey && (e.key === '-' || e.key === '_')) { e.preventDefault(); splitActivePane('col'); }
    else if (e.ctrlKey && e.key === 'Tab' && tabsList.length > 1) {
      e.preventDefault();
      const i = tabsList.findIndex(t => t.id === activeTabId);
      switchTab(tabsList[(i + 1) % tabsList.length].id);
    }
  });

  win.subs.push(() => {
    for (const t of tabsList) {
      for (const lf of allLeaves(t.root)) lf.pane.destroy();
    }
    tabsList.length = 0;
  });

  const initProfile = (c && c.opts && c.opts.profile) || (c && c.elevated ? 'ps-admin' : 'ps');
  addTab(initProfile, c && c.args ? { args: c.args, opts: c.opts } : {});
  return win;
}
