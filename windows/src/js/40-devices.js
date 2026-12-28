// ---------- Device Manager ----------
function deviceList() {
  const out = [];
  for (const [cat, label, ic, devs] of DEVS) {
    const items = devs.filter(d => !ST.dev.removed[d[0]]).map(d => ({ id: d[0], name: d[1], maker: d[2], cat, catLabel: label, icon: ic }));
    if (cat === 'disk' && ST.usb.plugged && !ST.dev.removed.usbdisk) items.push({ id: 'usbdisk', name: 'SanDisk Cruzer Blade USB Device', maker: '(Standard disk drives)', cat, catLabel: label, icon: 'usb' });
    if (cat === 'usb' && ST.usb.plugged && !ST.dev.removed.usbmass) items.push({ id: 'usbmass', name: 'USB Mass Storage Device', maker: 'Compatible USB storage device', cat, catLabel: label, icon: 'usb' });
    if (items.length) out.push({ cat, label, icon: ic, items });
  }
  return out;
}
function openDevmgmt(c) {
  const win = openWin({ title: 'Device Manager', icon: 'devmgmt', app: 'devmgmt', proc: c.pid, w: 640, h: 600 });
  const admin = c.elevated;
  const st = { sel: null };
  const mb = menuBar([
    { label: 'File', items: () => [{ label: 'Exit', action: () => win.close() }] },
    { label: 'Action', items: () => actionItems() },
    { label: 'View', items: () => [{ label: 'Devices by type', check: true }, { label: 'Show hidden devices', check: false, disabled: true }] },
    { label: 'Help', items: () => [{ label: 'About Device Manager', action: () => infoBox('Device Manager lists the hardware of this computer and its drivers.', win, 'Device Manager') }] },
  ]);
  const sel = () => { if (!st.sel || !st.sel.startsWith('dev:')) return null; const id = st.sel.slice(4); for (const g of deviceList()) for (const d of g.items) if (d.id === id) return d; return null; };
  const tb = h('div', { class: 'toolbar' }, h('button', { class: 'tbi', title: 'Properties', onclick: () => { const d = sel(); if (d) devProps(d, win, admin); } }, icon('props')), h('button', { class: 'tbi', title: 'Scan for hardware changes', onclick: () => scan() }, icon('monitor')), h('span', { class: 'tsep' }),
    h('button', { class: 'tbi', title: 'Disable device', onclick: () => { const d = sel(); if (d) toggle(d); } }, icon('stop')), h('button', { class: 'tbi', title: 'Uninstall device', onclick: () => { const d = sel(); if (d) uninstall(d); } }, icon('del')));
  const tv = treeView({
    roots: () => [{ key: 'pc', label: ST.hostname, icon: 'pc', kids: () => deviceList().map(g => ({ key: 'cat:' + g.cat, label: g.label, icon: g.icon, kids: g.items.map(d => ({ key: 'dev:' + d.id, label: (ST.dev.disabled[d.id] ? '⤓ ' : '') + d.name, icon: d.icon, leaf: true })) })) }],
    open: ['pc'], sel: 'pc', onSelect: n => { st.sel = n.key; },
    onContext: (n, e) => { if (n.key.startsWith('dev:')) contextMenu(e.clientX, e.clientY, actionItems()); else contextMenu(e.clientX, e.clientY, [{ label: 'Scan for hardware changes', action: scan }]); },
  });
  tv.el.addEventListener('dblclick', () => { const d = sel(); if (d) devProps(d, win, admin); });
  tv.el.style.flex = '1';
  win.body.appendChild(h('div', { style: { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, background: '#fff' } }, mb, tb, tv.el));
  function actionItems() {
    const d = sel();
    return [
      { label: 'Update driver', disabled: !d, action: () => updateDriver(d, win) },
      { label: d && ST.dev.disabled[d.id] ? 'Enable device' : 'Disable device', disabled: !d || !admin, action: () => toggle(d) },
      { label: 'Uninstall device', disabled: !d || !admin, action: () => uninstall(d) },
      { sep: 1 }, { label: 'Scan for hardware changes', disabled: !admin, action: scan },
      { sep: 1 }, { label: 'Properties', bold: true, disabled: !d, action: () => devProps(d, win, admin) },
    ];
  }
  async function toggle(d) {
    if (!admin) return errBox('You must be logged on as an administrator to make changes.', win, 'Device Manager');
    if (!ST.dev.disabled[d.id] && !(await confirmBox('Disabling this device will cause it to stop functioning. Do you really want to disable it?', win, d.name))) return;
    setDeviceEnabled(d.id, !!ST.dev.disabled[d.id]);
  }
  async function uninstall(d) {
    if (!admin) return errBox('You must be logged on as an administrator to make changes.', win, 'Device Manager');
    if (!(await confirmBox(`Warning: You are about to uninstall this device from your system.\n\n${d.name}`, win, 'Uninstall Device', 'Uninstall', 'Cancel'))) return;
    uninstallDevice(d.id);
  }
  function scan() { const n = scanHardware(); if (!n) toast({ app: 'Device Manager', icon: 'devmgmt', title: 'Scan complete', text: 'No hardware changes were found.' }); }
  win.on('devices', () => tv.draw());
  win.on('usb', () => tv.draw());
  if (!admin) setTimeout(() => infoBox('You are logged on as a standard user. You can view device settings in Device Manager, but you must be logged on as an administrator to make changes.', win, 'Device Manager'), 200);
  return win;
}
function updateDriver(d, parent) {
  dialogWin({ title: 'Update Drivers - ' + d.name, parent, w: 520, h: 300, build(win, done) {
    const body = h('div', { class: 'dlg' }, h('h3', { style: { margin: 0, fontWeight: 400 } }, 'How do you want to search for drivers?'),
      h('button', { class: 'btn', style: { height: '54px', textAlign: 'left' }, onclick: async () => { clear(body).append(h('div', null, 'Searching online for drivers...')); await sleep(1500); clear(body).append(h('h3', { style: { margin: 0, fontWeight: 400 } }, 'The best drivers for your device are already installed'), h('div', null, 'Windows has determined that the best driver for this device is already installed.'), h('div', null, d.name), h('div', { style: { flex: 1 } }), h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: () => done(1) }, 'Close'))); } }, '→ Search automatically for drivers'),
      h('button', { class: 'btn', style: { height: '54px', textAlign: 'left' }, onclick: () => infoBox('Browsing for driver files is not part of Windows Lab.', win) }, '→ Browse my computer for drivers'),
      h('div', { style: { flex: 1 } }), h('div', { class: 'btns' }, h('button', { class: 'btn', onclick: () => done(null) }, 'Cancel')));
    win.body.appendChild(body);
  } });
}
function devProps(d, parent, admin) {
  const dis = !!ST.dev.disabled[d.id];
  const inst = devInst(d.id);
  const cls = { net: '{4d36e972-e325-11ce-bfc1-08002be10318}', disk: '{4d36e967-e325-11ce-bfc1-08002be10318}', usb: '{36fc9e60-c465-11cf-8056-444553540000}', display: '{4d36e968-e325-11ce-bfc1-08002be10318}', keyboard: '{4d36e96b-e325-11ce-bfc1-08002be10318}', mouse: '{4d36e96f-e325-11ce-bfc1-08002be10318}' }[d.cat] || '{4d36e97d-e325-11ce-bfc1-08002be10318}';
  const details = { 'Device description': d.name, 'Hardware Ids': d.id === 'usbdisk' ? 'USBSTOR\\DiskSanDisk_Cruzer_Blade_____1.00\nUSBSTOR\\DiskSanDisk_Cruzer_Blade_____\nUSBSTOR\\DiskSanDisk_\nGenDisk' : inst.split('\\').slice(0, 2).join('\\'), 'Device instance path': inst, 'Class Guid': cls, 'Driver key': cls + '\\0001', Manufacturer: d.maker, 'Install date': fmtDT(d.id.startsWith('usb') ? (ST.usb.seen || ST.installedAt) : ST.installedAt) };
  dialogWin({ title: d.name + ' Properties', parent, w: 440, h: 500, build(win, done) {
    const pages = [
      { label: 'General', render: pg => pg.append(h('div', { class: 'phead' }, icon(d.icon), h('b', null, d.name)), h('div', { class: 'pgrid' }, 'Device type:', d.catLabel, 'Manufacturer:', d.maker, 'Location:', d.cat === 'net' ? 'PCI bus 0, device 31, function 6' : d.id.startsWith('usb') ? 'Port_#0003.Hub_#0001' : 'on ACPI x64-based PC'),
        h('fieldset', { class: 'grp', style: { marginTop: '14px' } }, h('legend', null, 'Device status'), h('div', { style: { minHeight: '80px' } }, dis ? 'This device is disabled. (Code 22)\n\n' : 'This device is working properly.'))) },
      { label: 'Driver', render: pg => pg.append(h('div', { class: 'phead' }, icon(d.icon), h('b', null, d.name)), h('div', { class: 'pgrid' }, 'Driver Provider:', d.cat === 'net' ? 'Intel' : 'Microsoft', 'Driver Date:', d.cat === 'net' ? '5/15/2024' : '6/21/2006', 'Driver Version:', d.cat === 'net' ? '12.19.2.60' : '10.0.26100.1', 'Digital Signer:', d.cat === 'net' ? 'Microsoft Windows Hardware Compatibility Publisher' : 'Microsoft Windows'),
        h('div', { class: 'col', style: { marginTop: '14px' } },
          h('button', { class: 'btn', onclick: () => infoBox(`Driver files:\nC:\\Windows\\System32\\drivers\\${d.cat === 'net' ? 'e1d.sys' : d.cat === 'disk' ? 'disk.sys' : d.id.startsWith('usb') ? 'USBSTOR.SYS' : 'acpi.sys'}`, win, 'Driver File Details') }, 'Driver Details'),
          h('button', { class: 'btn', onclick: () => updateDriver(d, win) }, 'Update Driver'),
          h('button', { class: 'btn', disabled: true }, 'Roll Back Driver'),
          h('button', { class: 'btn', disabled: !admin, onclick: async () => { if (!dis && !(await confirmBox('Disabling this device will cause it to stop functioning. Do you really want to disable it?', win, d.name))) return; setDeviceEnabled(d.id, dis); done(1); } }, dis ? 'Enable Device' : 'Disable Device'),
          h('button', { class: 'btn', disabled: !admin, onclick: async () => { if (await confirmBox('Warning: You are about to uninstall this device from your system.', win, 'Uninstall Device', 'Uninstall', 'Cancel')) { uninstallDevice(d.id); done(1); } } }, 'Uninstall Device'))) },
      { label: 'Details', render: pg => { const out = h('div', { class: 'acl selectable', style: { minHeight: '200px', maxHeight: '260px', padding: '6px', whiteSpace: 'pre-wrap' } }); const s = selectEl(Object.keys(details), 'Hardware Ids', v => { out.textContent = details[v]; }); out.textContent = details['Hardware Ids']; pg.append(h('div', { class: 'phead' }, icon(d.icon), h('b', null, d.name)), h('div', null, 'Property'), s, h('div', { style: { margin: '8px 0 4px' } }, 'Value'), out); } },
      { label: 'Events', render: pg => { const ev = (ST.logs['Microsoft-Windows-Kernel-PnP/Configuration'] || []).filter(e => e.d && e.d.dev === inst).slice().reverse(); const l = listView({ keyOf: e => e.r, columns: [{ key: 't', label: 'Timestamp', w: 160, fmt: e => fmtDT(e.t) }, { key: 'd', label: 'Description', w: 220, fmt: e => ({ 400: 'Device configured (disk.inf)', 410: 'Device started (disk)', 420: 'Device deleted', 430: 'Device not migrated' })[e.id] || 'Event ' + e.id }], empty: 'No events.' }); l.setRows(ev); l.el.style.border = '1px solid #ddd'; l.el.style.height = '220px'; pg.append(l.el, h('div', { class: 'small muted', style: { marginTop: '8px' } }, 'From Event Viewer > Applications and Services Logs > Microsoft > Windows > Kernel-PnP > Configuration')); } },
    ];
    const t = tabs(pages);
    win.body.appendChild(h('div', { class: 'props' }, t.el, h('div', { class: 'dlgfoot' }, h('button', { class: 'btn primary', onclick: () => done(1) }, 'OK'), h('button', { class: 'btn', onclick: () => done(null) }, 'Cancel'))));
  } });
}

// ---------- Services (services.msc) ----------
function openServices(c) {
  const win = openWin({ title: 'Services', icon: 'services', app: 'services', proc: c.pid, w: 1040, h: 620 });
  const tok = () => makeToken(c.user, c.elevated);
  const F = mmcFrame(win, { noActions: true, refresh: () => draw() });
  const tv = treeView({ roots: [{ key: 'svc', label: 'Services (Local)', icon: 'services', leaf: true }], sel: 'svc' });
  F.tree.appendChild(tv.el);
  const side = h('div', { style: { width: '240px', flex: 'none', minWidth: 0, padding: '14px', borderRight: '1px solid #e3e3e3', overflow: 'auto' } });
  const lv = listView({
    keyOf: s => s.name, sortKey: 'disp',
    columns: [{ key: 'disp', label: 'Name', w: 260 }, { key: 'desc', label: 'Description', w: 280 }, { key: 'status', label: 'Status', w: 80, fmt: s => RT.svc[s.name] === 'Running' ? 'Running' : '', sort: s => RT.svc[s.name] || '' }, { key: 'start', label: 'Startup Type', w: 170, fmt: s => SVC_START[ST.svc[s.name]], sort: s => SVC_START[ST.svc[s.name]] }, { key: 'acct', label: 'Log On As', w: 120 }],
    iconOf: () => 'services',
    onSelect: s => drawSide(s[0]), onOpen: s => svcProps(s, win, tok),
    onContext: (s, e) => contextMenu(e.clientX, e.clientY, svcMenu(s)),
  });
  F.center.appendChild(h('div', { style: { display: 'flex', flex: 1, minHeight: 0 } }, side, makeSplitter(side, { min: 140, max: 460, def: 240 }), lv.el));
  const act = (fn, s) => { try { fn(s.name, tok()); } catch (e) { errBox(`Windows could not ${fn === svcStart ? 'start' : 'stop'} the ${s.disp} service on Local Computer.\n\nError ${e.code}: ${e.message}`, win, 'Services'); } };
  function svcMenu(s) {
    const run = RT.svc[s.name] === 'Running';
    return [{ label: 'Start', disabled: run, action: () => act(svcStart, s) }, { label: 'Stop', disabled: !run, action: () => act(svcStop, s) }, { label: 'Pause', disabled: true }, { label: 'Resume', disabled: true }, { label: 'Restart', disabled: !run, action: () => { act(svcStop, s); act(svcStart, s); } }, { sep: 1 }, { label: 'Refresh', action: draw }, { sep: 1 }, { label: 'Properties', bold: true, action: () => svcProps(s, win, tok) }];
  }
  function drawSide(s) {
    clear(side);
    if (!s) { side.appendChild(h('div', { class: 'muted' }, 'Select an item to view its description.')); return; }
    const run = RT.svc[s.name] === 'Running';
    side.append(h('h3', { style: { margin: '0 0 10px', fontSize: '15px' } }, s.disp),
      run ? h('div', null, h('span', { class: 'lnk', onclick: () => act(svcStop, s) }, 'Stop'), ' the service') : h('div', null, h('span', { class: 'lnk', onclick: () => act(svcStart, s) }, 'Start'), ' the service'),
      run ? h('div', null, h('span', { class: 'lnk', onclick: () => { act(svcStop, s); act(svcStart, s); } }, 'Restart'), ' the service') : null,
      h('div', { style: { marginTop: '14px' } }, h('b', null, 'Description:'), h('br'), s.desc));
  }
  function draw() { lv.setRows(SVCS.slice()); const s = lv.selected()[0]; drawSide(s); }
  win.on('svc', draw); win.on('procs', debounce(draw, 100));
  draw();
  return win;
}
function svcProps(s, parent, tok) {
  dialogWin({ title: `${s.disp} Properties (Local Computer)`, parent, w: 460, h: 520, build(win, done) {
    const startSel = selectEl([['D', 'Automatic (Delayed Start)'], ['A', 'Automatic'], ['M', 'Manual'], ['X', 'Disabled']], ST.svc[s.name] === 'T' ? 'M' : ST.svc[s.name]);
    const status = h('b');
    const img = expandEnv(regGet('HKLM\\SYSTEM\\CurrentControlSet\\Services\\' + s.name, 'ImagePath') || '', RT.session.user);
    const btns = {};
    const upd = () => { const run = RT.svc[s.name] === 'Running'; status.textContent = run ? 'Running' : 'Stopped'; btns.start.disabled = run || startSel.value === 'X'; btns.stop.disabled = !run; };
    const act = fn => { try { fn(s.name, tok()); } catch (e) { errBox(`Windows could not ${fn === svcStart ? 'start' : 'stop'} the ${s.disp} service on Local Computer.\n\nError ${e.code}: ${e.message}`, win, 'Services'); } upd(); };
    btns.start = h('button', { class: 'btn', onclick: () => act(svcStart) }, 'Start'); btns.stop = h('button', { class: 'btn', onclick: () => act(svcStop) }, 'Stop');
    const apply = () => { const v = startSel.value; if (ST.svc[s.name] === 'T' && v === 'M') return true; if (v === ST.svc[s.name]) return true; if (!tok().elevated) { errBox('Access is denied.', win, 'Services'); return false; } setSvcStart(s.name, v); return true; };
    const t = tabs([
      { label: 'General', render: pg => pg.append(h('div', { class: 'pgrid', style: { gridTemplateColumns: '120px 1fr' } }, 'Service name:', s.name, 'Display name:', s.disp, 'Description:', s.desc, 'Path to executable:', img), h('div', { class: 'sep' }), h('div', { class: 'form' }, 'Startup type:', startSel), h('div', { class: 'sep' }), h('div', { class: 'row' }, 'Service status:', status), h('div', { class: 'row', style: { marginTop: '10px' } }, btns.start, btns.stop, h('button', { class: 'btn', disabled: true }, 'Pause'), h('button', { class: 'btn', disabled: true }, 'Resume'))) },
      { label: 'Log On', render: pg => pg.append(h('div', null, 'Log on as:'), h('div', { class: 'col', style: { marginTop: '8px' } }, h('label', { class: 'ck' }, h('input', { type: 'radio', checked: s.acct === 'Local System', disabled: true }), 'Local System account'), h('label', { class: 'ck' }, h('input', { type: 'radio', checked: s.acct !== 'Local System', disabled: true }), 'This account: ' + (s.acct === 'Local System' ? '' : 'NT AUTHORITY\\' + s.acct.replace(' ', ''))))) },
      { label: 'Dependencies', render: pg => pg.append(h('div', null, 'This service depends on the following system components:'), h('div', { class: 'acl', style: { padding: '6px' } }, 'Remote Procedure Call (RPC)')) },
    ]);
    win.body.appendChild(h('div', { class: 'props' }, t.el, h('div', { class: 'dlgfoot' }, h('button', { class: 'btn primary', onclick: () => { if (apply()) done(1); } }, 'OK'), h('button', { class: 'btn', onclick: () => done(null) }, 'Cancel'), h('button', { class: 'btn', onclick: () => { apply(); upd(); } }, 'Apply'))));
    upd();
  } });
}
