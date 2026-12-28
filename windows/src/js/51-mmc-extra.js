// ---------- Group 2 System & MMC Consoles: Disk Management (diskmgmt.msc), Advanced Firewall (wf.msc),
//            Resource Monitor (resmon.exe), Shared Folders (fsmgmt.msc) ----------

// ===== 1) Disk Management (diskmgmt.msc) =====
function unusedDriveLetters() {
  const taken = new Set(drives().map(d => d.letter.toUpperCase()));
  const out = [];
  for (let c = 68; c <= 90; c++) { // D..Z
    const L = String.fromCharCode(c);
    if (!taken.has(L)) out.push(L);
  }
  return out;
}

function unallocBytes() {
  const shrunk = (ST && ST.cShrinkBytes) || 0;
  const usedExtra = (ST && ST.extraVols || []).reduce((a, v) => a + v.size, 0);
  return Math.max(0, shrunk - usedExtra);
}

function openDiskMgmt(c) {
  const win = openWin({ title: 'Disk Management', icon: 'storage', app: 'diskmgmt', proc: c.pid, w: 940, h: 600, minW: 660 });
  let selKey = 'vol:C';

  const actPane = h('div', { class: 'actions' });
  const mapBox = h('div', { class: 'dmgmt-map' });
  const legend = h('div', { class: 'dm-legend' },
    h('span', null, h('i', { style: { background: '#1e4e8c' } }), 'Primary partition'),
    h('span', null, h('i', { style: { background: '#2d6a4f' } }), 'System / Recovery'),
    h('span', null, h('i', { style: { background: '#111' } }), 'Unallocated'));

  const lv = listView({
    keyOf: r => r.key, sortKey: null, sortable: false,
    columns: [
      { key: 'name', label: 'Volume', w: 190 },
      { key: 'layout', label: 'Layout', w: 75 },
      { key: 'type', label: 'Type', w: 70 },
      { key: 'fs', label: 'File System', w: 85 },
      { key: 'status', label: 'Status', w: 155 },
      { key: 'cap', label: 'Capacity', w: 95, align: 'r' },
      { key: 'free', label: 'Free Space', w: 95, align: 'r' },
      { key: 'pct', label: '% Free', w: 70, align: 'r' },
    ],
    iconOf: () => 'drive',
    onSelect: s => { if (s[0]) { selKey = s[0].key; syncSel(); drawActions(); } },
    onContext: (r, e) => { selKey = r.key; syncSel(); drawActions(); contextMenu(e.clientX, e.clientY, partMenuItems(r.partRef)); },
  });

  const mb = menuBar([
    { label: 'File', items: () => [{ label: 'Exit', action: () => win.close() }] },
    { label: 'Action', items: () => [{ label: 'Refresh', action: draw }, { label: 'Rescan Disks', action: draw }] },
    { label: 'View', items: () => [{ label: 'Refresh', kb: 'F5', action: draw }] },
  ]);

  const center = h('div', { class: 'center' },
    h('div', { class: 'split-v' },
      h('div', { class: 'top' }, lv.el),
      h('div', { class: 'bot' }, mapBox, legend)));

  win.body.append(mb, h('div', { class: 'mmc' }, center, makeSplitter(actPane, { min: 145, max: 320, def: 195, edge: 'left' }), actPane));

  let curParts = [];
  function syncSel() {
    $$('.dm-part', mapBox).forEach(el => el.classList.toggle('sel', el.dataset.k === selKey));
  }

  function partMenuItems(p) {
    if (!p) return [{ label: 'Refresh', action: draw }];
    if (p.unalloc) {
      return [
        { label: 'New Simple Volume...', bold: true, action: () => newVolumeDlg(p.size) },
        { sep: 1 },
        { label: 'Properties', disabled: true },
      ];
    }
    const v = p.vol;
    const isC = v && v.ltr === 'C';
    const isExtra = v && !!v.extraId;
    const isUsb = v && !!v.removable;
    return [
      v && v.ltr ? { label: 'Open', bold: true, action: () => openExplorer(v.ltr + ':\\') } : null,
      v && v.ltr ? { label: 'Explore', action: () => openExplorer(v.ltr + ':\\') } : null,
      { label: 'Change Drive Letter and Paths...', disabled: !(isUsb || isExtra), action: () => changeLetterDlg(v) },
      { label: 'Format...', disabled: !isExtra, action: () => formatVolDlg(v) },
      { sep: 1 },
      { label: 'Extend Volume...', disabled: !(isC && unallocBytes() >= 16 * MB), action: () => extendCDlg() },
      { label: 'Shrink Volume...', disabled: !isC, action: () => shrinkCDlg() },
      { label: 'Delete Volume...', disabled: !isExtra, action: () => deleteVolDlg(v) },
      { sep: 1 },
      v && v.ltr ? { label: 'Properties', icon: 'props', action: () => showProps(v.ltr + ':\\', win) } : { label: 'Properties', disabled: true },
    ];
  }

  function drawActions() {
    clear(actPane);
    const found = curParts.find(x => x.key === selKey);
    actPane.appendChild(h('div', { class: 'ah' }, found ? found.title : 'Disk Management'));
    for (const it of partMenuItems(found ? found.part : null)) {
      if (!it) continue;
      if (it.sep) { actPane.appendChild(h('div', { class: 'sep', style: { margin: '4px 8px' } })); continue; }
      actPane.appendChild(h('div', { class: 'ai' + (it.disabled ? ' dis' : ''), onclick: () => !it.disabled && it.action && it.action() },
        it.icon ? icon(it.icon) : h('span', { class: 'sp' }), it.label));
    }
  }

  function draw() {
    if (win.closed) return;
    const L = dpLayout();
    const volRows = [];
    curParts = [];
    clear(mapBox);

    for (const d of L.disks) {
      const partsRow = h('div', { class: 'dm-parts' });
      const list = d.parts.slice();
      if (d.id === 0 && unallocBytes() >= MB) {
        // Insert Unallocated block right before Recovery partition
        const recIdx = list.findIndex(p => p.type === 'Recovery');
        const unPart = { type: 'Unallocated', size: unallocBytes(), unalloc: true, disk: d };
        if (recIdx >= 0) list.splice(recIdx, 0, unPart);
        else list.push(unPart);
      }

      for (const p of list) {
        const v = p.vol;
        const key = p.unalloc ? `unalloc:${d.id}` : v && v.ltr ? `vol:${v.ltr}` : `part:${d.id}:${p.num}`;
        const labelTitle = p.unalloc
          ? 'Unallocated'
          : v && v.ltr
            ? `${v.label ? v.label + ' ' : ''}(${v.ltr}:)`
            : (p.type === 'System' ? 'EFI System Partition' : p.type === 'Recovery' ? 'Recovery Partition' : p.type);
        curParts.push({ key, title: labelTitle, part: p });

        if (v) {
          const pct = Math.max(0, Math.min(100, Math.round((v.free / p.size) * 100)));
          const status = `Healthy (${v.info ? v.info + (p.type === 'Primary' ? ', Primary Partition' : ' Partition') : (v.removable ? 'Primary Partition' : 'Primary Partition')})`;
          volRows.push({
            key,
            partRef: p,
            name: v.ltr ? `${v.label ? v.label + ' ' : ''}(${v.ltr}:)` : `(${p.type === 'System' ? 'Disk 0 partition 1' : 'Recovery'})`,
            layout: 'Simple',
            type: d.removable ? 'Removable' : 'Basic',
            fs: v.fs || 'RAW',
            status,
            cap: fmtSize(p.size),
            free: fmtSize(Math.max(0, v.free)),
            pct: pct + ' %',
          });
        }

        if (p.type === 'Reserved') continue;
        const weight = Math.max(1, Math.log2(Math.max(64, p.size / MB)));
        const cls = p.unalloc ? 'unalloc' : (p.type === 'System' || p.type === 'Recovery') ? 'sys' : '';
        const pel = h('div', {
          class: 'dm-part ' + cls + (selKey === key ? ' sel' : ''),
          style: { flexGrow: weight.toFixed(1) },
        },
          h('div', { class: 'stripe' }),
          h('div', { class: 'pbody' },
            h('b', null, labelTitle), h('br'),
            `${fmtSize(p.size)} ${p.unalloc ? '' : (v && v.fs ? v.fs : '')}`, h('br'),
            h('span', { class: 'muted' }, p.unalloc ? 'Unallocated' : `Healthy (${p.type})`)));
        pel.dataset.k = key;
        pel.addEventListener('click', () => { selKey = key; lv.select(key); syncSel(); drawActions(); });
        pel.addEventListener('contextmenu', e => { e.preventDefault(); e.stopPropagation(); selKey = key; lv.select(key); syncSel(); drawActions(); contextMenu(e.clientX, e.clientY, partMenuItems(p)); });
        partsRow.appendChild(pel);
      }

      mapBox.appendChild(h('div', { class: 'dm-disk' },
        h('div', { class: 'dm-head' },
          h('b', null, `Disk ${d.id}`),
          h('span', null, d.removable ? 'Removable' : 'Basic'),
          h('span', null, fmtSize(d.size)),
          h('span', { class: 'ok-text' }, 'Online')),
        partsRow));
    }

    lv.setRows(volRows);
    syncSel();
    drawActions();
  }

  function shrinkCDlg() {
    const c = driveOf('C');
    const availMB = Math.max(0, Math.floor((c.total - driveUsed(c) - 10 * 1073741824) / MB));
    dialogWin({ title: 'Shrink C:', parent: win, icon: 'storage', w: 450, h: 270, build(dwin, done) {
      const inp = h('input', { type: 'number', value: String(Math.min(10240, availMB)), style: { width: '130px' } });
      const go = () => {
        const mbVal = Math.floor(+inp.value || 0);
        if (mbVal < 64 || mbVal > availMB) return errBox(`Enter an amount between 64 MB and ${availMB} MB.`, dwin, 'Shrink Volume');
        ST.cShrinkBytes = ((ST.cShrinkBytes || 0) + mbVal * MB);
        selKey = 'unalloc:0';
        saveState(); bus.emit('fs');
        done(true); draw();
      };
      dwin.body.appendChild(h('div', { class: 'dlg' },
        h('div', { class: 'form' },
          'Total size before shrink in MB:', h('b', null, fmtNum(Math.floor(c.total / MB))),
          'Size of available shrink space in MB:', h('b', null, fmtNum(availMB)),
          'Enter the amount of space to shrink in MB:', inp),
        h('div', { class: 'small muted' }, 'Shrinking C: creates Unallocated space on Disk 0 where you can create a New Simple Volume.'),
        h('div', { style: { flex: 1 } }),
        h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: go }, 'Shrink'), h('button', { class: 'btn', onclick: () => done(null) }, 'Cancel'))));
    } });
  }

  function extendCDlg() {
    const maxMB = Math.floor(unallocBytes() / MB);
    dialogWin({ title: 'Extend Volume Wizard — (C:)', parent: win, icon: 'storage', w: 440, h: 240, build(dwin, done) {
      const inp = h('input', { type: 'number', value: String(maxMB), style: { width: '130px' } });
      const go = () => {
        const mbVal = Math.floor(+inp.value || 0);
        if (mbVal < 1 || mbVal > maxMB) return errBox(`Enter an amount between 1 MB and ${maxMB} MB.`, dwin, 'Extend Volume');
        const usedExtra = (ST.extraVols || []).reduce((a, v) => a + v.size, 0);
        ST.cShrinkBytes = Math.max(usedExtra, (ST.cShrinkBytes || 0) - mbVal * MB);
        selKey = 'vol:C';
        saveState(); bus.emit('fs');
        done(true); draw();
      };
      dwin.body.appendChild(h('div', { class: 'dlg' },
        h('div', null, 'Select the amount of unallocated space (MB) to add back to (C:):'),
        h('div', { class: 'form' }, 'Maximum available space in MB:', h('b', null, fmtNum(maxMB)), 'Select the amount of space in MB:', inp),
        h('div', { style: { flex: 1 } }),
        h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: go }, 'Extend'), h('button', { class: 'btn', onclick: () => done(null) }, 'Cancel'))));
    } });
  }

  function newVolumeDlg(freeBytes) {
    const letters = unusedDriveLetters();
    if (!letters.length) return errBox('No drive letters are available.', win, 'New Simple Volume');
    const maxMB = Math.floor(freeBytes / MB);
    dialogWin({ title: 'New Simple Volume Wizard', parent: win, icon: 'drive', w: 450, h: 300, build(dwin, done) {
      const szInp = h('input', { type: 'number', value: String(maxMB), style: { width: '130px' } });
      const ltrSel = selectEl(letters.map(l => [l, l + ':']), letters[0]);
      const fsSel = selectEl(['NTFS', 'FAT32'], 'NTFS');
      const lblInp = h('input', { value: 'New Volume' });
      const go = () => {
        const mbVal = Math.floor(+szInp.value || 0);
        if (mbVal < 16 || mbVal > maxMB) return errBox(`Volume size must be between 16 MB and ${maxMB} MB.`, dwin, 'New Simple Volume');
        ST.extraVols = ST.extraVols || [];
        const id = 'vol_' + Date.now().toString(36);
        const ltr = ltrSel.value;
        ST.extraVols.push({
          id,
          letter: ltr,
          label: lblInp.value.trim() || 'New Volume',
          fs: fsSel.value,
          size: mbVal * MB,
          serial: hex(randInt(0x1000, 0xffff), 4).toUpperCase() + '-' + hex(randInt(0x1000, 0xffff), 4).toUpperCase(),
          root: D(ltr + ':', [], { acl: ACL_ROOT, ct: Date.now(), mt: Date.now() }),
        });
        selKey = 'vol:' + ltr;
        saveState(); bus.emit('fs');
        done(true); draw();
      };
      dwin.body.appendChild(h('div', { class: 'dlg' },
        h('div', { class: 'form' },
          `Simple volume size in MB (max ${maxMB}):`, szInp,
          'Assign the following drive letter:', ltrSel,
          'File system:', fsSel,
          'Volume label:', lblInp),
        h('div', { style: { flex: 1 } }),
        h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: go }, 'Finish'), h('button', { class: 'btn', onclick: () => done(null) }, 'Cancel'))));
    } });
  }

  function changeLetterDlg(v) {
    const opts = [v.ltr, ...unusedDriveLetters()].filter(Boolean);
    dialogWin({ title: `Change Drive Letter and Paths for ${v.ltr}:`, parent: win, w: 380, h: 210, build(dwin, done) {
      const sel = selectEl(opts.map(l => [l, l + ':']), v.ltr);
      const go = () => {
        const nl = sel.value;
        if (v.removable) { ST.usb.letter = nl; usbChanged(); }
        else {
          const ev = (ST.extraVols || []).find(x => x.id === v.extraId);
          if (ev) { ev.letter = nl; ev.root.n = nl + ':'; }
        }
        selKey = 'vol:' + nl;
        saveState(); bus.emit('fs');
        done(true); draw();
      };
      dwin.body.appendChild(h('div', { class: 'dlg' },
        h('div', { class: 'form' }, 'Assign the following drive letter:', sel),
        h('div', { style: { flex: 1 } }),
        h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: go }, 'OK'), h('button', { class: 'btn', onclick: () => done(null) }, 'Cancel'))));
    } });
  }

  function formatVolDlg(v) {
    const ev = (ST.extraVols || []).find(x => x.id === v.extraId);
    if (!ev) return;
    dialogWin({ title: `Format ${v.ltr}:`, parent: win, w: 400, h: 240, build(dwin, done) {
      const lbl = h('input', { value: ev.label });
      const fsSel = selectEl(['NTFS', 'FAT32'], ev.fs);
      const go = async () => {
        if (!(await confirmBox(`Formatting this volume will erase all data on it. Back up any data you want to keep before formatting. Do you want to continue?`, dwin, 'Format ' + v.ltr + ':'))) return;
        ev.label = lbl.value.trim() || 'New Volume';
        ev.fs = fsSel.value;
        ev.root = D(ev.letter + ':', [], { acl: ACL_ROOT, ct: Date.now(), mt: Date.now() });
        saveState(); bus.emit('fs');
        done(true); draw();
      };
      dwin.body.appendChild(h('div', { class: 'dlg' },
        h('div', { class: 'form' }, 'Volume label:', lbl, 'File system:', fsSel),
        h('div', { style: { flex: 1 } }),
        h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: go }, 'OK'), h('button', { class: 'btn', onclick: () => done(null) }, 'Cancel'))));
    } });
  }

  async function deleteVolDlg(v) {
    if (!(await confirmBox(`Deleting this volume will erase all data on it. Back up any data you want to keep before deleting. Do you want to continue?`, win, 'Delete Simple Volume'))) return;
    ST.extraVols = (ST.extraVols || []).filter(x => x.id !== v.extraId);
    selKey = 'unalloc:0';
    saveState(); bus.emit('fs');
    draw();
  }

  win.on('fs', draw);
  win.on('usb', draw);
  draw();
  return win;
}

// ===== 2) Windows Defender Firewall with Advanced Security (wf.msc) =====
const DEFAULT_OUT_RULES = [
  { key: '__out_dns', name: 'Core Networking - DNS (UDP-Out)', group: 'Core Networking', enabled: true, action: 'Allow', proto: 'UDP', port: '53', program: '%SystemRoot%\\system32\\svchost.exe', builtinOut: true },
  { key: '__out_http', name: 'Microsoft Edge (HTTP/HTTPS-Out)', group: 'Microsoft Edge', enabled: true, action: 'Allow', proto: 'TCP', port: '80, 443', program: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', builtinOut: true },
  { key: '__out_smb', name: 'File and Printer Sharing (SMB-Out)', group: 'File and Printer Sharing', enabled: true, action: 'Allow', proto: 'TCP', port: '445', program: 'System', builtinOut: true },
];

function openWfMsc(c) {
  const win = openWin({ title: 'Windows Defender Firewall with Advanced Security', icon: 'firewall', app: 'wfmsc', proc: c.pid, w: 980, h: 600, minW: 680 });
  let curNode = 'root';

  const tree = treeView({
    open: ['root', 'mon'], sel: 'root',
    roots: () => [{
      key: 'root', label: 'Windows Defender Firewall with Advanced Security on Local Computer', icon: 'firewall',
      kids: [
        { key: 'in', label: 'Inbound Rules', icon: 'shield', leaf: true },
        { key: 'out', label: 'Outbound Rules', icon: 'arrowr', leaf: true },
        { key: 'mon', label: 'Monitoring', icon: 'monitor', kids: [{ key: 'monfw', label: 'Firewall', icon: 'firewall', leaf: true }] },
      ],
    }],
    onSelect: n => { curNode = n.key; draw(); },
  });

  const center = h('div', { class: 'center' });
  const actPane = h('div', { class: 'actions' });
  let lv = null;

  const mb = menuBar([
    { label: 'File', items: () => [{ label: 'Exit', action: () => win.close() }] },
    { label: 'Action', items: () => [
      { label: 'New Inbound Rule...', action: () => newRuleDlg('in') },
      { label: 'New Outbound Rule...', action: () => newRuleDlg('out') },
      { sep: 1 },
      { label: 'Properties', action: () => fwPropsDlg() },
      { label: 'Refresh', action: draw }] },
    { label: 'View', items: () => [{ label: 'Refresh', kb: 'F5', action: draw }] },
  ]);

  win.body.append(mb, h('div', { class: 'mmc' }, tree.el, makeSplitter(tree.el, { min: 150, max: 400, def: 245 }), center, makeSplitter(actPane, { min: 140, max: 320, def: 195, edge: 'left' }), actPane));

  function collectRules(dir) {
    ST.cfg.fw.outDisabled = ST.cfg.fw.outDisabled || {};
    const rows = [];
    if (dir === 'in') {
      for (const k of Object.keys(ST.cfg.fw.rules)) {
        const cust = ST.cfg.fw.custom && ST.cfg.fw.custom[k];
        if (cust && cust.dir === 'out') continue;
        const det = cust || FW_DETAIL[k] || { proto: 'Any', port: 'Any' };
        rows.push({
          key: k,
          name: (FW_RULES[k] && FW_RULES[k][1]) || k,
          group: cust ? '' : k,
          profile: 'All',
          enabled: !!ST.cfg.fw.rules[k],
          action: det.action === 'block' ? 'Block' : 'Allow',
          proto: det.proto || 'Any',
          port: det.port || 'Any',
          program: det.program || 'Any',
          custom: !!(cust && cust.custom),
        });
      }
    } else {
      for (const r of DEFAULT_OUT_RULES) {
        rows.push(Object.assign({}, r, { profile: 'All', enabled: !ST.cfg.fw.outDisabled[r.key] }));
      }
      if (ST.cfg.fw.custom) {
        for (const [k, cust] of Object.entries(ST.cfg.fw.custom)) {
          if (cust.dir !== 'out' || !(k in ST.cfg.fw.rules)) continue;
          rows.push({
            key: k, name: k, group: '', profile: 'All',
            enabled: !!ST.cfg.fw.rules[k],
            action: cust.action === 'block' ? 'Block' : 'Allow',
            proto: cust.proto || 'Any', port: cust.port || 'Any', program: cust.program || 'Any',
            custom: true,
          });
        }
      }
    }
    return rows;
  }

  function toggleRule(r) {
    if (r.builtinOut) {
      ST.cfg.fw.outDisabled = ST.cfg.fw.outDisabled || {};
      if (r.enabled) ST.cfg.fw.outDisabled[r.key] = true; else delete ST.cfg.fw.outDisabled[r.key];
      cfgChanged();
    } else {
      setFwRule(r.key, !r.enabled);
    }
    draw();
  }

  function deleteRuleUI(r) {
    if (!r.custom) return infoBox('Built-in Windows Firewall rules cannot be deleted (disable the rule instead).', win, 'Windows Defender Firewall');
    confirmBox(`Are you sure you want to delete rule "${r.name}"?`, win, 'Delete Rule').then(ok => {
      if (!ok) return;
      removeFwRule(r.key);
      if (ST.cfg.fw.custom) delete ST.cfg.fw.custom[r.key];
      cfgChanged();
      draw();
    });
  }

  function newRuleDlg(dir) {
    dialogWin({ title: `New ${dir === 'out' ? 'Outbound' : 'Inbound'} Rule Wizard`, parent: win, icon: 'firewall', w: 460, h: 350, build(dwin, done) {
      const nameInp = h('input', { placeholder: 'e.g. Block Port 8080 or Allow Custom App' });
      const protoSel = selectEl(['TCP', 'UDP', 'Any'], 'TCP');
      const portInp = h('input', { value: '8080', placeholder: 'e.g. 8080 or Any' });
      const progInp = h('input', { placeholder: 'Optional program path (leave empty for Any)' });
      const actSel = selectEl([['allow', 'Allow the connection'], ['block', 'Block the connection']], 'allow');
      protoSel.addEventListener('change', () => { portInp.disabled = protoSel.value === 'Any'; });
      const go = () => {
        const nm = nameInp.value.trim();
        if (!nm) return errBox('Please specify a name for the rule.', dwin, 'New Rule Wizard');
        ST.cfg.fw.custom = ST.cfg.fw.custom || {};
        ST.cfg.fw.custom[nm] = {
          custom: true,
          dir,
          action: actSel.value,
          proto: protoSel.value,
          port: protoSel.value === 'Any' ? 'Any' : (portInp.value.trim() || 'Any'),
          program: progInp.value.trim() || '',
        };
        setFwRule(nm, true);
        curNode = dir;
        tree.select(dir);
        done(true);
        draw();
      };
      dwin.body.appendChild(h('div', { class: 'dlg' },
        h('div', { class: 'form' },
          'Rule Name:', nameInp,
          'Action:', actSel,
          'Protocol:', protoSel,
          'Local Port:', portInp,
          'Program:', progInp),
        h('div', { class: 'small muted' }, 'Rules created here sync live with "netsh advfirewall firewall" and log Security Event 4946.'),
        h('div', { style: { flex: 1 } }),
        h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: go }, 'Finish'), h('button', { class: 'btn', onclick: () => done(null) }, 'Cancel'))));
      setTimeout(() => nameInp.focus(), 30);
    } });
  }

  function fwPropsDlg() {
    const log = typeof fwLogCfg === 'function' ? fwLogCfg() : { dropped: false, allowed: false };
    dialogWin({ title: 'Windows Defender Firewall Properties', parent: win, icon: 'firewall', w: 450, h: 340, build(dwin, done) {
      const privSel = selectEl([['on', 'On (recommended)'], ['off', 'Off']], ST.cfg.fw.private ? 'on' : 'off');
      const pubSel = selectEl([['on', 'On (recommended)'], ['off', 'Off']], ST.cfg.fw.public ? 'on' : 'off');
      const logDrop = h('input', { type: 'checkbox', checked: !!log.dropped });
      const logAllow = h('input', { type: 'checkbox', checked: !!log.allowed });
      const go = () => {
        setFwProfile('private', privSel.value === 'on');
        setFwProfile('public', pubSel.value === 'on');
        ST.cfg.fw.log = { dropped: logDrop.checked, allowed: logAllow.checked };
        cfgChanged();
        done(true); draw();
      };
      dwin.body.appendChild(h('div', { class: 'dlg' },
        h('div', { class: 'form' },
          'Private Profile Firewall state:', privSel,
          'Public Profile Firewall state:', pubSel),
        h('fieldset', { class: 'grp' }, h('legend', null, 'Logging (%systemroot%\\system32\\LogFiles\\Firewall\\pfirewall.log)'),
          h('div', { class: 'col' },
            h('label', { class: 'ck' }, logDrop, 'Log dropped packets'),
            h('label', { class: 'ck' }, logAllow, 'Log successful connections'))),
        h('div', { style: { flex: 1 } }),
        h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: go }, 'OK'), h('button', { class: 'btn', onclick: () => done(null) }, 'Cancel'))));
    } });
  }

  function drawActions() {
    clear(actPane);
    const sel = lv && lv.selected()[0];
    actPane.appendChild(h('div', { class: 'ah' }, curNode === 'in' ? 'Inbound Rules' : curNode === 'out' ? 'Outbound Rules' : 'Actions'));
    const ai = (lbl, ic, fn, dis) => actPane.appendChild(h('div', { class: 'ai' + (dis ? ' dis' : ''), onclick: () => !dis && fn() }, ic ? icon(ic) : h('span', { class: 'sp' }), lbl));
    if (curNode === 'in' || curNode === 'out') {
      ai('New Rule...', 'plus', () => newRuleDlg(curNode));
      ai('Refresh', 'refresh', draw);
      if (sel) {
        actPane.appendChild(h('div', { class: 'ah', style: { marginTop: '8px' } }, 'Selected Rule'));
        ai(sel.enabled ? 'Disable Rule' : 'Enable Rule', sel.enabled ? 'stop' : 'ok', () => toggleRule(sel));
        ai('Delete', 'del', () => deleteRuleUI(sel), !sel.custom);
      }
    } else {
      ai('Windows Defender Firewall Properties', 'props', fwPropsDlg);
      ai('Inbound Rules', 'shield', () => { curNode = 'in'; tree.select('in'); });
      ai('Outbound Rules', 'arrowr', () => { curNode = 'out'; tree.select('out'); });
      ai('Refresh', 'refresh', draw);
    }
  }

  function draw() {
    if (win.closed) return;
    clear(center); lv = null;
    if (curNode === 'root' || curNode === 'mon' || curNode === 'monfw') {
      const fw = ST.cfg.fw;
      const profCard = (title, on, active) => h('div', { class: 'card stack', style: { borderLeft: `5px solid ${on ? '#0f7b0f' : '#c42b1c'}`, marginBottom: '10px' } },
        h('b', null, `${title}${active ? ' is Active' : ''}`),
        h('div', { class: 'kv' },
          'Windows Defender Firewall:', on ? 'On' : 'Off',
          'Inbound connections:', on ? 'Block (default) unless matching an Allow rule' : 'Allow all connections',
          'Outbound connections:', 'Allow (default)'));
      center.appendChild(h('div', { class: 'intro' },
        h('h3', null, curNode === 'root' ? 'Overview' : 'Firewall Monitoring'),
        profCard('Domain Profile', true, false),
        profCard('Private Profile', fw.private, true),
        profCard('Public Profile', fw.public, false),
        h('div', { style: { marginTop: '10px' } }, h('span', { class: 'lnk', onclick: fwPropsDlg }, 'Windows Defender Firewall Properties'))));
      drawActions();
      return;
    }

    center.appendChild(h('div', { class: 'panehead' }, h('b', null, curNode === 'in' ? 'Inbound Rules' : 'Outbound Rules')));
    lv = listView({
      keyOf: r => r.key, sortKey: 'name',
      columns: [
        { key: 'name', label: 'Name', w: 260 },
        { key: 'group', label: 'Group', w: 165 },
        { key: 'profile', label: 'Profile', w: 65 },
        { key: 'enabled', label: 'Enabled', w: 70, fmt: r => r.enabled ? 'Yes' : 'No' },
        { key: 'action', label: 'Action', w: 70 },
        { key: 'program', label: 'Program', w: 210 },
        { key: 'proto', label: 'Protocol', w: 75 },
        { key: 'port', label: 'Local Port', w: 85 },
      ],
      rowClass: r => r.enabled ? '' : 'dimrow',
      iconOf: r => r.action === 'Block' ? 'stop' : (r.enabled ? 'ok' : 'policy'),
      onSelect: () => drawActions(),
      onOpen: r => toggleRule(r),
      onContext: (r, e) => contextMenu(e.clientX, e.clientY, [
        { label: r.enabled ? 'Disable Rule' : 'Enable Rule', bold: true, action: () => toggleRule(r) },
        { label: 'Delete', icon: 'del', disabled: !r.custom, action: () => deleteRuleUI(r) },
      ]),
    });
    lv.setRows(collectRules(curNode));
    center.appendChild(lv.el);
    drawActions();
  }

  win.on('cfg', draw);
  draw();
  return win;
}

// ===== 3) Resource Monitor (resmon.exe) =====
function gatherSystemHandles() {
  const handles = [];
  const sys = procByPid(4) || { pid: 4, name: 'System' };
  const evProc = svcProc('EventLog') || sys;
  handles.push({ pid: sys.pid, image: sys.name, type: 'File', name: 'C:\\pagefile.sys' });
  if (RT.session) handles.push({ pid: sys.pid, image: sys.name, type: 'File', name: `C:\\Users\\${RT.session.user}\\NTUSER.DAT` });
  handles.push({ pid: evProc.pid, image: evProc.name, type: 'File', name: 'C:\\Windows\\System32\\winevt\\Logs\\Security.evtx' });
  handles.push({ pid: evProc.pid, image: evProc.name, type: 'File', name: 'C:\\Windows\\System32\\winevt\\Logs\\System.evtx' });

  // Scan filesystem for any .lockedFile nodes
  (function walkLocked(n, path) {
    if (!n) return;
    if (n.d) { for (const k in n.c) walkLocked(n.c[k], joinPath(path, n.c[k].n)); return; }
    if (n.lockedFile && !handles.some(h => lc(h.name) === lc(path))) {
      handles.push({ pid: sys.pid, image: sys.name, type: 'File', name: path });
    }
  })(ST.fs, 'C:');

  // Open files in Notepad / Notepad++ windows
  for (const w of WM.wins) {
    if (w.closed || typeof w.__openFiles !== 'function') continue;
    const p = procByPid(w.proc);
    if (!p) continue;
    for (const fp of w.__openFiles()) {
      handles.push({ pid: p.pid, image: p.name, type: 'File', name: fp });
    }
  }

  // Running process image & working directory handles
  for (const p of RT.procs) {
    if (p.path) handles.push({ pid: p.pid, image: p.name, type: 'Module', name: p.path });
  }
  return handles;
}

function portFirewallStatus(port, proto) {
  if (!ST.cfg.fw.private) return 'Allowed, not restricted (Firewall Off)';
  if (port === '445') return ST.cfg.fw.rules['File and Printer Sharing'] ? 'Allowed, not restricted' : 'Blocked by Firewall';
  if (port === String(ST.cfg.rdpPort)) return ST.cfg.fw.rules['Remote Desktop'] ? 'Allowed, not restricted' : 'Blocked by Firewall';
  if (ST.cfg.fw.custom) {
    for (const [k, c] of Object.entries(ST.cfg.fw.custom)) {
      if (ST.cfg.fw.rules[k] && c.dir !== 'out' && (c.proto === 'Any' || c.proto === proto) && (c.port === 'Any' || String(c.port) === String(port))) {
        return c.action === 'block' ? 'Blocked by Rule' : 'Allowed, not restricted';
      }
    }
  }
  return 'Allowed, restricted';
}

function openResmon(c) {
  const ex = existingWin('resmon');
  if (ex) { const p = procByPid(c.pid); if (p) killProc(p.pid); restoreFromMin(ex); return ex; }
  const win = openWin({ title: 'Resource Monitor', icon: 'taskmgr', app: 'resmon', proc: c.pid, w: 940, h: 610, minW: 640 });
  let handleQuery = '';
  let refreshFn = null;

  const procRows = () => RT.procs.map(p => ({
    pid: p.pid, name: p.name, desc: procLabel(p), status: 'Running',
    threads: Math.max(1, Math.round(p.mem / 4500) + 2),
    cpu: (p.cpu || 0).toFixed(2),
    commit: p.mem + 1200, ws: p.mem, priv: Math.round(p.mem * 0.72),
  }));

  const t = tabs([
    { label: 'Overview', render(pg) {
      pg.style.padding = '0'; pg.style.display = 'flex'; pg.style.flexDirection = 'column';
      const lvP = listView({
        keyOf: r => r.pid, sortKey: 'cpu', sortDir: -1,
        columns: [
          { key: 'name', label: 'Image', w: 200 }, { key: 'pid', label: 'PID', w: 65, align: 'r' },
          { key: 'desc', label: 'Description', w: 280 }, { key: 'status', label: 'Status', w: 85 },
          { key: 'threads', label: 'Threads', w: 75, align: 'r' }, { key: 'cpu', label: 'Average CPU', w: 95, align: 'r', sort: r => +r.cpu },
          { key: 'ws', label: 'Working Set (KB)', w: 125, align: 'r', fmt: r => fmtNum(r.ws) },
        ],
        iconOf: () => 'exe',
      });
      pg.appendChild(h('div', { class: 'rm-sec' }, h('div', { class: 'rm-head' }, `CPU & Memory Overview (${RT.procs.length} processes)`), lvP.el));
      refreshFn = () => lvP.setRows(procRows());
      refreshFn();
    } },
    { label: 'CPU', render(pg) {
      pg.style.padding = '0'; pg.style.display = 'flex'; pg.style.flexDirection = 'column';
      const lvCpu = listView({
        keyOf: r => r.pid, sortKey: 'name',
        columns: [
          { key: 'name', label: 'Image', w: 190 }, { key: 'pid', label: 'PID', w: 65, align: 'r' },
          { key: 'desc', label: 'Description', w: 260 }, { key: 'threads', label: 'Threads', w: 75, align: 'r' },
          { key: 'cpu', label: 'Average CPU', w: 95, align: 'r', sort: r => +r.cpu },
        ],
        iconOf: () => 'exe',
        onContext: (r, e) => contextMenu(e.clientX, e.clientY, [{ label: 'End Process', icon: 'wclose', action: () => endTaskUI(procByPid(r.pid), win) }]),
      });
      const hInp = h('input', { value: handleQuery, placeholder: 'Search Handles (e.g. NTUSER.DAT, .txt, .evtx)...', style: { width: '280px', height: '24px' } });
      const lvH = listView({
        keyOf: r => r.pid + ':' + r.name, sortKey: 'image',
        columns: [
          { key: 'image', label: 'Image', w: 170 }, { key: 'pid', label: 'PID', w: 65, align: 'r' },
          { key: 'type', label: 'Type', w: 85 }, { key: 'name', label: 'Handle Name', w: 520 },
        ],
      });
      const updateHandles = () => {
        const q = lc(handleQuery.trim());
        const all = gatherSystemHandles();
        lvH.setRows(q ? all.filter(x => lc(x.name).includes(q) || lc(x.image).includes(q)) : all.slice(0, 40));
      };
      hInp.addEventListener('input', () => { handleQuery = hInp.value; updateHandles(); });
      pg.append(
        h('div', { class: 'rm-sec' }, h('div', { class: 'rm-head' }, 'Processes'), lvCpu.el),
        h('div', { class: 'rm-sec' }, h('div', { class: 'rm-head' }, h('span', null, 'Associated Handles'), h('div', { class: 'row' }, 'Search Handles:', hInp)), lvH.el));
      refreshFn = () => { lvCpu.setRows(procRows()); updateHandles(); };
      refreshFn();
    } },
    { label: 'Memory', render(pg) {
      pg.style.padding = '0'; pg.style.display = 'flex'; pg.style.flexDirection = 'column';
      const usedMB = Math.round(procMemKB() / 1024 + 3100);
      const stbyMB = 4800;
      const freeMB = Math.max(256, HW.ramMB - 205 - usedMB - stbyMB);
      const bar = h('div', { class: 'rm-membar' },
        h('div', { style: { width: '3%', background: '#777' }, title: 'Hardware Reserved: 205 MB' }),
        h('div', { style: { width: Math.round(usedMB / HW.ramMB * 100) + '%', background: '#2ecc71' } }, `In Use (${usedMB} MB)`),
        h('div', { style: { width: Math.round(stbyMB / HW.ramMB * 100) + '%', background: '#3498db' } }, `Standby (${stbyMB} MB)`),
        h('div', { style: { flex: 1, background: '#5bc0de', color: '#111' } }, `Free (${freeMB} MB)`));
      const lvM = listView({
        keyOf: r => r.pid, sortKey: 'ws', sortDir: -1,
        columns: [
          { key: 'name', label: 'Image', w: 200 }, { key: 'pid', label: 'PID', w: 65, align: 'r' },
          { key: 'commit', label: 'Commit (KB)', w: 120, align: 'r', fmt: r => fmtNum(r.commit) },
          { key: 'ws', label: 'Working Set (KB)', w: 130, align: 'r', fmt: r => fmtNum(r.ws) },
          { key: 'priv', label: 'Private (KB)', w: 120, align: 'r', fmt: r => fmtNum(r.priv) },
        ],
        iconOf: () => 'exe',
      });
      pg.append(bar, h('div', { class: 'rm-sec' }, h('div', { class: 'rm-head' }, 'Processes'), lvM.el));
      refreshFn = () => lvM.setRows(procRows());
      refreshFn();
    } },
    { label: 'Disk', render(pg) {
      pg.style.padding = '0'; pg.style.display = 'flex'; pg.style.flexDirection = 'column';
      const lvS = listView({
        keyOf: r => r.ltr, sortKey: 'ltr',
        columns: [
          { key: 'ltr', label: 'Logical Disk', w: 110 }, { key: 'label', label: 'Volume', w: 160 },
          { key: 'fs', label: 'File System', w: 100 }, { key: 'free', label: 'Free Space', w: 130, align: 'r' },
          { key: 'total', label: 'Total Space', w: 130, align: 'r' }, { key: 'act', label: 'Active Time', w: 100, align: 'r' },
        ],
        iconOf: () => 'drive',
      });
      pg.appendChild(h('div', { class: 'rm-sec' }, h('div', { class: 'rm-head' }, 'Storage'), lvS.el));
      refreshFn = () => lvS.setRows(drives().map(d => ({
        ltr: d.letter + ':', label: d.label, fs: d.fs,
        free: fmtSize(Math.max(0, d.total - driveUsed(d))), total: fmtSize(d.total), act: '1 %',
      })));
      refreshFn();
    } },
    { label: 'Network', render(pg) {
      pg.style.padding = '0'; pg.style.display = 'flex'; pg.style.flexDirection = 'column';
      const lvConn = listView({
        keyOf: r => r.key, sortKey: 'name',
        columns: [
          { key: 'name', label: 'Image', w: 170 }, { key: 'pid', label: 'PID', w: 60, align: 'r' },
          { key: 'la', label: 'Local Address', w: 175 }, { key: 'ra', label: 'Remote Address', w: 175 },
          { key: 'state', label: 'State', w: 110 },
        ],
      });
      const lvPort = listView({
        keyOf: r => r.key, sortKey: 'portNum',
        columns: [
          { key: 'name', label: 'Image', w: 165 }, { key: 'pid', label: 'PID', w: 60, align: 'r' },
          { key: 'addr', label: 'Address', w: 135 }, { key: 'portNum', label: 'Port', w: 75, align: 'r' },
          { key: 'proto', label: 'Protocol', w: 80 }, { key: 'fw', label: 'Firewall Status', w: 260 },
        ],
      });
      pg.append(
        h('div', { class: 'rm-sec' }, h('div', { class: 'rm-head' }, 'TCP Connections'), lvConn.el),
        h('div', { class: 'rm-sec' }, h('div', { class: 'rm-head' }, 'Listening Ports'), lvPort.el));
      refreshFn = () => {
        const conns = connections();
        lvConn.setRows(conns.filter(x => x.proto === 'TCP' && x.state !== 'LISTENING').map((x, i) => ({
          key: i + ':' + x.la + x.ra, name: x.name, pid: x.pid, la: x.la, ra: x.ra, state: x.state,
        })));
        lvPort.setRows(conns.filter(x => x.state === 'LISTENING' || x.proto === 'UDP').map((x, i) => {
          const idx = x.la.lastIndexOf(':');
          const addr = x.la.slice(0, idx), port = x.la.slice(idx + 1);
          return {
            key: i + ':' + x.proto + ':' + x.la,
            name: x.name, pid: x.pid, addr, portNum: +port || 0, proto: x.proto,
            fw: portFirewallStatus(port, x.proto),
          };
        }));
      };
      refreshFn();
    } },
  ]);

  win.body.appendChild(h('div', { class: 'resmon' }, t.el));
  win.on('tick', () => { if (refreshFn && !win.min) refreshFn(); });
  win.on('cfg', () => { if (refreshFn) refreshFn(); });
  return win;
}

// ===== 4) Shared Folders MMC (fsmgmt.msc) =====
function openFsmgmt(c) {
  const tok = () => makeToken(c.user, c.elevated);
  const win = openWin({ title: 'Shared Folders', icon: 'folder', app: 'fsmgmt', proc: c.pid, w: 880, h: 520, minW: 620 });
  let cur = 'shares';

  const tree = treeView({
    open: ['root'], sel: 'shares',
    roots: () => [{
      key: 'root', label: `Shared Folders (${BS2}${ST.hostname})`, icon: 'folder',
      kids: [
        { key: 'shares', label: 'Shares', icon: 'folder', leaf: true },
        { key: 'sessions', label: 'Sessions', icon: 'users', leaf: true },
        { key: 'files', label: 'Open Files', icon: 'file', leaf: true },
      ],
    }],
    onSelect: n => { if (n.key !== 'root') { cur = n.key; draw(); } },
  });

  const center = h('div', { class: 'center' });
  const actPane = h('div', { class: 'actions' });
  let lv = null;

  const mb = menuBar([
    { label: 'File', items: () => [{ label: 'Exit', action: () => win.close() }] },
    { label: 'Action', items: () => [
      { label: 'New Share...', disabled: cur !== 'shares', action: newShareDlg },
      { label: 'Refresh', action: draw }] },
  ]);

  win.body.append(mb, h('div', { class: 'mmc' }, tree.el, makeSplitter(tree.el, { min: 140, max: 360, def: 215 }), center, makeSplitter(actPane, { min: 130, max: 300, def: 185, edge: 'left' }), actPane));

  function newShareDlg() {
    dialogWin({ title: 'Create A Shared Folder Wizard', parent: win, icon: 'folder', w: 440, h: 280, build(dwin, done) {
      const pathInp = h('input', { placeholder: 'e.g. C:\\Users\\Public\\Documents' });
      const nameInp = h('input', { placeholder: 'Share name (e.g. PublicDocs)' });
      const remInp = h('input', { placeholder: 'Optional description' });
      const permSel = selectEl([['R', 'All users have read-only access'], ['C', 'Administrators have full access; others have read/write'], ['F', 'All users have full control']], 'R');
      const go = () => {
        try {
          createShare(nameInp.value.trim(), pathInp.value.trim(), [{ p: 'Everyone', a: permSel.value }], remInp.value.trim(), tok());
          done(true); draw();
        } catch (e) { errBox(e.message, dwin, 'Shared Folders'); }
      };
      dwin.body.appendChild(h('div', { class: 'dlg' },
        h('div', { class: 'form' }, 'Folder path:', pathInp, 'Share name:', nameInp, 'Description:', remInp, 'Permissions:', permSel),
        h('div', { style: { flex: 1 } }),
        h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: go }, 'Finish'), h('button', { class: 'btn', onclick: () => done(null) }, 'Cancel'))));
    } });
  }

  function stopSharingUI(s) {
    if (s.admin) return infoBox('Default administrative shares remain enabled in Windows Lab.', win, 'Shared Folders');
    confirmBox(`Are you sure you want to stop sharing "${s.name}"?`, win, 'Shared Folders').then(ok => {
      if (!ok) return;
      try { deleteShare(s.name, tok()); draw(); } catch (e) { errBox(e.message, win, 'Shared Folders'); }
    });
  }

  function drawActions() {
    clear(actPane);
    actPane.appendChild(h('div', { class: 'ah' }, cur === 'shares' ? 'Shares' : cur === 'sessions' ? 'Sessions' : 'Open Files'));
    const ai = (lbl, ic, fn, dis) => actPane.appendChild(h('div', { class: 'ai' + (dis ? ' dis' : ''), onclick: () => !dis && fn() }, ic ? icon(ic) : h('span', { class: 'sp' }), lbl));
    if (cur === 'shares') {
      ai('New Share...', 'plus', newShareDlg);
      const sel = lv && lv.selected()[0];
      if (sel && !sel.admin) ai('Stop Sharing', 'del', () => stopSharingUI(sel));
    } else if (cur === 'sessions') {
      ai('Disconnect All Sessions', 'wclose', () => { smbLogoff(); draw(); }, !RT.smbIn);
    }
    ai('Refresh', 'refresh', draw);
  }

  function draw() {
    if (win.closed) return;
    clear(center);
    if (cur === 'shares') {
      lv = listView({
        keyOf: r => r.name, sortKey: 'name',
        columns: [
          { key: 'name', label: 'Share Name', w: 145 },
          { key: 'path', label: 'Folder Path', w: 220 },
          { key: 'type', label: 'Type', w: 90, fmt: () => 'Windows' },
          { key: 'clients', label: '# Client Connections', w: 135, align: 'r', fmt: r => RT.smbIn && RT.smbIn.trees.has(lc(r.name)) ? '1' : '0' },
          { key: 'remark', label: 'Description', w: 200 },
        ],
        iconOf: () => 'folder',
        onSelect: drawActions,
        onContext: (r, e) => contextMenu(e.clientX, e.clientY, [
          r.path ? { label: 'Open', bold: true, action: () => openExplorer(r.path) } : null,
          { label: 'Stop Sharing', icon: 'del', disabled: !!r.admin, action: () => stopSharingUI(r) },
        ]),
      });
      lv.setRows(allShares());
      center.appendChild(lv.el);
    } else if (cur === 'sessions') {
      lv = listView({
        keyOf: r => r.id, sortKey: 'user', empty: 'There are no items to show in this view.',
        columns: [
          { key: 'user', label: 'User', w: 140 }, { key: 'comp', label: 'Computer', w: 170 },
          { key: 'type', label: 'Type', w: 95 }, { key: 'opens', label: '# Open Files', w: 100, align: 'r' },
          { key: 'conn', label: 'Connected Time', w: 120 },
        ],
        iconOf: () => 'userico',
        onContext: (_, e) => contextMenu(e.clientX, e.clientY, [{ label: 'Close Session', action: () => { smbLogoff(); draw(); } }]),
      });
      const rows = RT.smbIn ? [{
        id: 'smb1', user: RT.smbIn.user, comp: `${RDP_CLIENT.ws} (${RDP_CLIENT.ip})`,
        type: 'Windows', opens: RT.smbIn.opens || 0, conn: fmtUptime(Date.now() - RT.smbIn.since),
      }] : [];
      lv.setRows(rows);
      center.appendChild(lv.el);
    } else {
      lv = listView({
        keyOf: r => r.id, sortKey: 'path', empty: 'There are no open shared files.',
        columns: [{ key: 'path', label: 'Open File', w: 320 }, { key: 'user', label: 'Accessed By', w: 140 }, { key: 'mode', label: 'Open Mode', w: 120 }],
      });
      const rows = (RT.smbIn && RT.smbIn.opens) ? [...RT.smbIn.trees].map((sn, i) => ({
        id: i, path: (shareByName(sn) || {}).path || sn, user: RT.smbIn.user, mode: 'Read',
      })) : [];
      lv.setRows(rows);
      center.appendChild(lv.el);
    }
    drawActions();
  }

  win.on('shares', draw);
  draw();
  return win;
}
