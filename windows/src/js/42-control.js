// ---------- Control Panel (classic) ----------
const CP_TITLES = { '': 'Control Panel', system: 'System and Security', network: 'Network and Internet', hardware: 'Hardware and Sound', programs: 'Programs', users: 'User Accounts', clock: 'Clock and Region', tools: 'Windows Tools', ncpa: 'Network Connections', appwiz: 'Programs and Features', updates: 'Installed Updates', firewall: 'Windows Defender Firewall', fwallow: 'Allowed apps', fwonoff: 'Customize Settings', acct: 'Manage Accounts' };
const CP_PARENT = { system: '', network: '', hardware: '', programs: '', users: '', clock: '', tools: 'system', ncpa: 'network', appwiz: 'programs', updates: 'appwiz', firewall: 'system', fwallow: 'firewall', fwonoff: 'firewall', acct: 'users' };
function openControl(page) {
  if (noCP()) { msgBox({ title: 'Restrictions', text: noCP(), icon: 'error' }); return; }
  page = page || '';
  const ex = existingWin('control');
  if (ex) { restoreFromMin(ex); ex.nav(page); return ex; }
  if (!procByPid(RT.explorerPid)) { startExplorerProc(RT.session.user); showDesktop(); }
  const win = openWin({ title: CP_TITLES[page] || 'Control Panel', icon: page === 'tools' ? 'tools' : 'control', app: 'control', proc: RT.explorerPid, w: 900, h: 600 });
  const st = { page, hist: [] };
  const addr = h('div', { class: 'addr' });
  const backB = h('button', { class: 'nb', onclick: () => { if (st.hist.length) { st.page = st.hist.pop(); draw(); } } }, icon('back'));
  const upB = h('button', { class: 'nb', onclick: () => { if (st.page in CP_PARENT) win.nav(CP_PARENT[st.page]); } }, icon('up'));
  const body = h('div', { class: 'cp' });
  win.body.appendChild(h('div', { class: 'xp' }, h('div', { class: 'nav' }, backB, upB, addr), body));
  win.nav = p => { if (p !== st.page) st.hist.push(st.page); st.page = p; draw(); };
  const L = (text, fn) => h('span', { class: 'l', onclick: fn }, text);
  const item = (ic, title, fn, links) => h('div', { class: 'item' }, icon(ic), h('div', null, h('div', { class: 't', onclick: fn }, title), links ? h('div', { class: 'links' }, links.map(([t, f]) => h('span', { onclick: f }, t))) : null));
  function crumbs() {
    clear(addr);
    const chain = []; let p = st.page;
    while (p !== undefined) { chain.unshift(p); if (p === '') break; p = CP_PARENT[p]; }
    const c = h('div', { class: 'crumbs' });
    chain.forEach((x, i) => { if (i) c.appendChild(h('span', { class: 'cs' }, '›')); c.appendChild(h('span', { class: 'crumb', onclick: () => win.nav(x) }, CP_TITLES[x])); });
    addr.appendChild(c);
  }
  function draw() {
    crumbs(); clear(body); backB.disabled = !st.hist.length; upB.disabled = !(st.page in CP_PARENT);
    win.setTitle(CP_TITLES[st.page] || 'Control Panel');
    (CP[st.page] || CP[''])();
  }
  const CP = {
    ''() {
      body.append(h('h2', null, 'Adjust your computer\'s settings'), h('div', { class: 'cats' },
        h('div', { class: 'cat' }, icon('shield'), h('div', null, h('div', { class: 't', onclick: () => win.nav('system') }, 'System and Security'), L('Windows Defender Firewall', () => win.nav('firewall')), L('System', () => launchApp('sysdm')), L('Windows Tools', () => win.nav('tools')))),
        h('div', { class: 'cat' }, icon('userico'), h('div', null, h('div', { class: 't', onclick: () => win.nav('users') }, 'User Accounts'), L('Change account type', () => win.nav('acct')))),
        h('div', { class: 'cat' }, icon('network'), h('div', null, h('div', { class: 't', onclick: () => win.nav('network') }, 'Network and Internet'), L('View network status and tasks', () => win.nav('network')), L('Network Connections', () => win.nav('ncpa')))),
        h('div', { class: 'cat' }, icon('time'), h('div', null, h('div', { class: 't', onclick: () => openSettings('time') }, 'Clock and Region'), L('Change date, time, or number formats', () => openSettings('time')))),
        h('div', { class: 'cat' }, icon('hardware'), h('div', null, h('div', { class: 't', onclick: () => win.nav('hardware') }, 'Hardware and Sound'), L('Device Manager', () => launchApp('devmgmt')), L('AutoPlay', () => openSettings('devices/autoplay')))),
        h('div', { class: 'cat' }, icon('programs'), h('div', null, h('div', { class: 't', onclick: () => win.nav('programs') }, 'Programs'), L('Uninstall a program', () => win.nav('appwiz'))))));
    },
    system() { body.append(h('h2', null, 'System and Security'), item('firewall', 'Windows Defender Firewall', () => win.nav('firewall'), [['Check firewall status', () => win.nav('firewall')], ['Allow an app through Windows Firewall', () => win.nav('fwallow')]]), item('system', 'System', () => launchApp('sysdm'), [['View amount of RAM and processor speed', () => openSettings('system/about')], ['Allow remote access', () => launchApp('sysdm', { args: 'remote' })], ['See the name of this computer', () => openSettings('system/about')]]), item('update', 'Windows Update', () => openSettings('update')), item('tools', 'Windows Tools', () => win.nav('tools'), [['View event logs', () => launchApp('eventvwr')], ['Schedule tasks', () => launchApp('taskschd')]])); },
    network() { const n = netIf(); body.append(h('h2', null, 'View your basic network information and set up connections'), h('div', { class: 'card stack' }, h('div', { class: 'kv' }, 'Network', netStatus() === 'ok' ? 'Network (Private network)' : 'Unidentified network', 'Access type:', netStatus() === 'ok' ? 'Internet' : 'No network access', 'Connections:', 'Ethernet', 'IPv4:', n.ip || '-')), item('network', 'Change adapter settings', () => win.nav('ncpa')), item('firewall', 'Windows Defender Firewall', () => win.nav('firewall'))); },
    hardware() { body.append(h('h2', null, 'Hardware and Sound'), item('devmgmt', 'Device Manager', () => launchApp('devmgmt')), item('autoplay', 'AutoPlay', () => openSettings('devices/autoplay'), [['Change default settings for media or devices', () => openSettings('devices/autoplay')]])); },
    programs() { body.append(h('h2', null, 'Programs'), item('programs', 'Programs and Features', () => win.nav('appwiz'), [['Uninstall a program', () => win.nav('appwiz')], ['View installed updates', () => win.nav('updates')]])); },
    users() { body.append(h('h2', null, 'User Accounts'), item('userico', 'User Accounts', () => win.nav('acct'), [['Change account type', () => win.nav('acct')], ['Remove user accounts', () => win.nav('acct')]]), item('users', 'Local Users and Groups (lusrmgr.msc)', () => launchApp('lusrmgr'))); },
    acct() {
      body.append(h('h2', null, 'Choose the user you would like to change'));
      const tiles = h('div', { class: 'tiles' });
      for (const u of ST.users.filter(x => !['DefaultAccount', 'WDAGUtilityAccount'].includes(x.name))) tiles.appendChild(h('div', { class: 'tile', onclick: () => acctPage(u) }, icon('userico'), h('div', null, h('b', null, u.name), h('div', { class: 'small muted' }, (isAdmin(u.name) ? 'Administrator' : 'Standard user') + (u.disabled ? ' · Disabled' : '') + (u.pw ? ' · Password protected' : '')))));
      body.append(tiles, h('div', { style: { marginTop: '18px' } }, h('span', { class: 'lnk', onclick: () => openSettings('accounts/other') }, 'Add a new user in PC settings')));
    },
    tools() {
      body.append(h('h2', null, 'Windows Tools'));
      const tiles = h('div', { class: 'tiles' });
      for (const id of ['cmd', 'devmgmt', 'diskmgmt', 'eventvwr', 'inetmgr', 'secpol', 'gpedit', 'lusrmgr', 'fsmgmt', 'regedit', 'mstsc', 'resmon', 'services', 'sysdm', 'taskschd', 'wfmsc', 'powershell', 'taskmgr']) { const a = APPS[id]; if (!a) continue; tiles.appendChild(h('div', { class: 'tile', ondblclick: () => launchApp(id), onclick: e => { if (e.detail === 1) {} } }, icon(a.icon), h('div', null, a.id === 'gpedit' ? 'Local Group Policy Editor' : a.name, h('div', { class: 'small muted' }, a.exe ? baseName(a.exe) : '')))); }
      body.append(tiles, h('p', { class: 'small muted', style: { marginTop: '16px' } }, 'Double-click a tool to open it.'));
    },
    ncpa() {
      const card2 = h('div', { class: 'netconn' });
      const draw2 = () => {
        clear(card2);
        if (ST.dev.removed.nic) { card2.appendChild(h('div', { class: 'muted' }, 'No network adapters. Open Device Manager and choose "Scan for hardware changes".')); return; }
        const up = nicUp(), stt = netStatus();
        const el = h('div', { class: 'nc' + (up ? '' : ' off') }, icon('ethernet'), h('div', null, h('b', null, 'Ethernet'), h('small', null, !up ? 'Disabled' : stt === 'ok' ? 'Network' : stt === 'noip' ? 'Unidentified network' : 'No Internet'), h('small', null, HW.nic)));
        el.addEventListener('click', () => el.classList.add('sel'));
        el.addEventListener('dblclick', () => up ? connStatus(win) : adminDo(() => setDeviceEnabled('nic', true), win));
        el.addEventListener('contextmenu', e => { e.preventDefault(); el.classList.add('sel'); contextMenu(e.clientX, e.clientY, [{ label: up ? 'Disable' : 'Enable', icon: 'shieldsm', action: () => adminDo(() => setDeviceEnabled('nic', !up), win) }, { label: 'Status', bold: true, disabled: !up, action: () => connStatus(win) }, { label: 'Diagnose', action: () => diagnose(win) }, { sep: 1 }, { label: 'Properties', icon: 'shieldsm', action: () => adapterProps(win) }]); });
        card2.appendChild(el);
      };
      body.append(h('h2', null, 'Network Connections'), h('div', { class: 'small muted', style: { margin: '-8px 0 10px' } }, 'Right-click an adapter to disable it, see its status or change its IPv4 settings.'), card2);
      draw2();
    },
    appwiz() {
      const ubtn = h('button', { class: 'btn sm', disabled: true }, 'Uninstall');
      const lv = listView({ keyOf: p => p.id, sortKey: 'name', columns: [{ key: 'name', label: 'Name', w: 330 }, { key: 'pub', label: 'Publisher', w: 170 }, { key: 't', label: 'Installed On', w: 100, fmt: p => fmtDT(p.t, 'date'), sort: p => p.t }, { key: 'kb', label: 'Size', w: 80, align: 'r', fmt: p => fmtSize(p.kb * 1024) }, { key: 'ver', label: 'Version', w: 120 }], iconOf: p => p.icon,
        onSelect: s => { ubtn.disabled = !s.length || s[0].fixed; }, onOpen: p => !p.fixed && uninstallUI(p, win), onContext: (p, e) => contextMenu(e.clientX, e.clientY, [{ label: 'Uninstall', bold: true, disabled: p.fixed, action: () => uninstallUI(p, win) }]) });
      ubtn.onclick = () => { const p = lv.selected()[0]; if (p) uninstallUI(p, win); };
      lv.setRows(ST.programs.slice());
      lv.el.style.border = '1px solid #e3e3e3'; lv.el.style.height = '360px';
      body.append(h('div', { class: 'page' }, h('div', { class: 'left' }, h('div', null, h('span', { class: 'lnk', onclick: () => win.nav('') }, 'Control Panel Home')), h('div', null, h('span', { class: 'lnk', onclick: () => win.nav('updates') }, 'View installed updates')), h('div', null, h('span', { class: 'lnk', onclick: () => infoBox('Windows features are not part of Windows Lab.', win) }, 'Turn Windows features on or off'))),
        h('div', null, h('h2', null, 'Uninstall or change a program'), h('div', { class: 'small muted', style: { margin: '-10px 0 10px' } }, 'To uninstall a program, select it from the list and then click Uninstall.'), h('div', { class: 'row', style: { marginBottom: '6px' } }, ubtn), lv.el, h('div', { class: 'small muted', style: { marginTop: '8px' } }, `Currently installed programs  Total size: ${fmtSize(ST.programs.reduce((a, p) => a + p.kb * 1024, 0))}   ${ST.programs.length} programs installed`))));
    },
    updates() {
      const lv = listView({ keyOf: u => u.kb, sortKey: 't', sortDir: -1, columns: [{ key: 'n', label: 'Name', w: 420, fmt: u => /Cumulative/.test(u.title) ? `Security Update for Microsoft Windows (${u.kb})` : u.title }, { key: 'p', label: 'Program', w: 160, fmt: () => 'Microsoft Windows' }, { key: 't', label: 'Installed On', w: 110, fmt: u => fmtDT(u.t, 'date'), sort: u => u.t }], iconOf: () => 'update' });
      lv.setRows(ST.upd.installed.filter(u => /^KB\d+$/.test(u.kb)));
      lv.el.style.border = '1px solid #e3e3e3'; lv.el.style.height = '360px';
      body.append(h('h2', null, 'Uninstall an update'), h('div', { class: 'small muted', style: { margin: '-10px 0 10px' } }, 'Updates are also listed by systeminfo (Hotfix(s)) and Get-HotFix.'), lv.el);
    },
    firewall() {
      const fw = ST.cfg.fw;
      const prof = (name, on, connected) => h('div', { class: 'card stack', style: { borderLeft: `6px solid ${on ? '#0f7b0f' : '#c42b1c'}` } }, h('b', null, `${name} networks  —  ${connected ? 'Connected' : 'Not connected'}`), h('div', { class: 'kv' }, 'Windows Defender Firewall state:', on ? 'On' : 'Off', 'Incoming connections:', 'Block all connections to apps that are not on the list of allowed apps', 'Active networks:', connected ? 'Network' : 'None', 'Notification state:', 'Notify me when Windows Defender Firewall blocks a new app'));
      body.append(h('div', { class: 'page' }, h('div', { class: 'left' }, h('div', null, h('span', { class: 'lnk', onclick: () => win.nav('fwallow') }, 'Allow an app or feature through Windows Defender Firewall')), h('div', null, h('span', { class: 'lnk', onclick: () => win.nav('fwonoff') }, '🛡 Turn Windows Defender Firewall on or off')), h('div', null, h('span', { class: 'lnk', onclick: () => launchApp('wfmsc') }, '🛡 Advanced settings'))),
        h('div', null, h('h2', null, 'Help protect your PC with Windows Defender Firewall'), h('p', { class: 'small' }, 'Windows Defender Firewall can help prevent hackers or malicious software from gaining access to your PC through the Internet or a network.'), prof('Private', fw.private, true), prof('Guest or public', fw.public, false))));
    },
    fwonoff() {
      const fw = ST.cfg.fw;
      const r = (prof) => { const nm = 'fw' + prof + win.id; const on = h('input', { type: 'radio', name: nm, checked: fw[prof] }), off = h('input', { type: 'radio', name: nm, checked: !fw[prof] }); return [on, off, h('fieldset', { class: 'grp' }, h('legend', null, prof === 'private' ? 'Private network settings' : 'Public network settings'), h('div', { class: 'col' }, h('label', { class: 'ck' }, on, 'Turn on Windows Defender Firewall'), h('label', { class: 'ck' }, off, 'Turn off Windows Defender Firewall (not recommended)')))]; };
      const [pon, , pbox] = r('private'), [uon, , ubox] = r('public');
      body.append(h('h2', null, 'Customize settings for each type of network'), pbox, ubox, h('div', { class: 'btns', style: { justifyContent: 'flex-start' } }, h('button', { class: 'btn primary', onclick: () => adminDo(() => { setFwProfile('private', pon.checked); setFwProfile('public', uon.checked); win.nav('firewall'); }, win) }, 'OK'), h('button', { class: 'btn', onclick: () => win.nav('firewall') }, 'Cancel')));
    },
    fwallow() {
      const rules = ST.cfg.fw.rules;
      let edit = false;
      const box = h('div', { class: 'acl', style: { maxHeight: '320px', minHeight: '260px' } });
      const changed = {};
      const drawR = () => { clear(box); for (const name of Object.keys(rules).sort()) { const cb = h('input', { type: 'checkbox', checked: name in changed ? changed[name] : rules[name], disabled: !edit }); cb.addEventListener('change', () => { changed[name] = cb.checked; }); box.appendChild(h('div', { class: 'ae' }, h('label', { class: 'ck' + (edit ? '' : ' dis') }, cb, name), FW_RULES[name] ? null : h('span', { class: 'small muted', style: { marginLeft: 'auto' } }, 'added'))); } };
      drawR();
      const chg = h('button', { class: 'btn', onclick: () => adminDo(() => { edit = true; chg.disabled = true; drawR(); }, win) }, '🛡 Change settings');
      body.append(h('h2', null, 'Allow apps to communicate through Windows Defender Firewall'), h('div', { class: 'small muted', style: { margin: '-10px 0 10px' } }, 'To add, change, or remove allowed apps and ports, click Change settings. Enabling "Remote Desktop" here is what Settings > Remote Desktop does too.'), h('div', { class: 'row', style: { justifyContent: 'flex-end', marginBottom: '6px' } }, chg), box,
        h('div', { class: 'btns', style: { justifyContent: 'space-between', marginTop: '10px' } }, h('div', { class: 'row' }, h('button', { class: 'btn', onclick: async () => { if (!edit) return infoBox('Click Change settings first.', win); const p = await promptBox({ title: 'Add an app', label: 'Path of the program to allow (e.g. C:\\Program Files\\7-Zip\\7zFM.exe):', parent: win }); if (!p) return; const n = getNode(normPath(p)); if (!n) return errBox('The file was not found.', win); setFwRule(n.desc || baseName(p), true); drawR(); } }, 'Allow another app...'), h('button', { class: 'btn', onclick: () => { if (!edit) return; const name = Object.keys(rules).filter(n => !FW_RULES[n]).pop(); if (name) { removeFwRule(name); drawR(); } } }, 'Remove')),
          h('div', { class: 'row' }, h('button', { class: 'btn primary', onclick: () => { for (const k in changed) setFwRule(k, changed[k]); if (changed['Remote Desktop'] !== undefined && changed['Remote Desktop'] !== ST.cfg.rdp) { /* firewall only */ } win.nav('firewall'); } }, 'OK'), h('button', { class: 'btn', onclick: () => win.nav('firewall') }, 'Cancel'))));
    },
  };
  function acctPage(u) {
    clear(body);
    const t = h('input', { type: 'radio', name: 'at' + win.id, checked: !isAdmin(u.name) }), a = h('input', { type: 'radio', name: 'at' + win.id, checked: isAdmin(u.name) });
    body.append(h('h2', null, `Make changes to ${u.name}'s account`), h('div', { class: 'row', style: { marginBottom: '16px' } }, icon('userico'), h('div', null, h('b', null, u.name), h('div', { class: 'small muted' }, isAdmin(u.name) ? 'Administrator' : 'Standard user'))),
      h('fieldset', { class: 'grp' }, h('legend', null, 'Change the account type'), h('div', { class: 'col' }, h('label', { class: 'ck' }, t, 'Standard — can use most software and change settings that do not affect other users.'), h('label', { class: 'ck' }, a, 'Administrator — has complete control over the PC.')), h('div', { class: 'btns', style: { marginTop: '10px' } }, h('button', { class: 'btn primary', onclick: async () => { try { await adminDo(tk => setAccountType(u.name, a.checked, tk), win); win.nav('acct'); draw(); } catch (e) { errBox(e.message, win); } } }, 'Change Account Type'))),
      h('div', { class: 'col' }, h('span', { class: 'lnk', onclick: () => removeUserDlg(u, win) }, 'Delete the account'), h('span', { class: 'lnk', onclick: () => launchApp('lusrmgr') }, 'More options in Local Users and Groups')));
  }
  for (const tp of ['net', 'devices', 'programs', 'cfg', 'users']) win.on(tp, () => { if (({ net: ['ncpa', 'network'], devices: ['ncpa'], programs: ['appwiz'], cfg: ['firewall', 'fwonoff'], users: ['acct'] })[tp].includes(st.page)) draw(); });
  draw();
  return win;
}
function connStatus(parent) {
  const n = netIf();
  dialogWin({ title: 'Ethernet Status', parent, w: 380, h: 440, build(win, done) {
    win.body.appendChild(h('div', { class: 'dlg' }, h('fieldset', { class: 'grp' }, h('legend', null, 'Connection'), h('div', { class: 'pgrid', style: { gridTemplateColumns: '150px 1fr' } }, 'IPv4 Connectivity:', { ok: 'Internet', nointernet: 'No Internet access', noip: 'No network access', off: 'No network access' }[netStatus()], 'IPv6 Connectivity:', 'No network access', 'Media State:', 'Enabled', 'Duration:', fmtUptime(Date.now() - RT.bootTime).replace(/^0:/, ''), 'Speed:', '1.0 Gbps')),
      h('button', { class: 'btn', style: { alignSelf: 'flex-start' }, onclick: () => connDetails(win) }, 'Details...'),
      h('fieldset', { class: 'grp' }, h('legend', null, 'Activity'), h('div', { class: 'pgrid', style: { gridTemplateColumns: '150px 1fr' } }, 'Bytes sent:', fmtNum(18_000_000 + (Date.now() - RT.bootTime) / 40), 'Bytes received:', fmtNum(240_000_000 + (Date.now() - RT.bootTime) / 7))),
      h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => { done(1); adapterProps(parent); } }, '🛡 Properties'), h('button', { class: 'btn', onclick: () => { done(1); adminDo(() => setDeviceEnabled('nic', false), parent); } }, '🛡 Disable'), h('button', { class: 'btn', onclick: () => diagnose(win) }, 'Diagnose')),
      h('div', { style: { flex: 1 } }), h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: () => done(1) }, 'Close'))));
  } });
}
function connDetails(parent) {
  const n = netIf();
  const rows = [['Connection-specific DNS Suffix', ST.net.dhcp ? 'lan' : ''], ['Description', HW.nic], ['Physical Address', HW.mac], ['DHCP Enabled', ST.net.dhcp ? 'Yes' : 'No'], ['IPv4 Address', n.ip || ''], ['IPv4 Subnet Mask', n.mask || ''], ['Lease Obtained', ST.net.dhcp ? fmtDT(ST.net.lease, 'longdt') : ''], ['Lease Expires', ST.net.dhcp ? fmtDT(ST.net.lease + 86400000, 'longdt') : ''], ['IPv4 Default Gateway', n.gw || ''], ['IPv4 DHCP Server', ST.net.dhcp ? ROUTER : ''], ['IPv4 DNS Server', n.dns.join(', ')], ['NetBIOS over Tcpip Enabled', 'Yes'], ['Link-local IPv6 Address', HW.ll6]];
  dialogWin({ title: 'Network Connection Details', parent, w: 470, h: 420, build(win, done) {
    const lv = listView({ keyOf: r => r[0], columns: [{ key: 0, label: 'Property', w: 200, fmt: r => r[0] }, { key: 1, label: 'Value', w: 240, fmt: r => r[1] }], sortable: false });
    lv.setRows(rows);
    win.body.appendChild(h('div', { class: 'dlg' }, 'Network Connection Details:', lv.el, h('div', { class: 'btns' }, h('button', { class: 'btn', onclick: () => copyText(rows.map(r => r[0] + ': ' + r[1]).join('\n')) }, 'Copy'), h('button', { class: 'btn primary', onclick: () => done(1) }, 'Close'))));
  } });
}
async function diagnose(parent) {
  return openNetTroubleshooter(parent);
}
function adapterProps(parent) {
  adminDo(() => {
    dialogWin({ title: 'Ethernet Properties', parent, w: 420, h: 470, build(win, done) {
      const items = ['Client for Microsoft Networks', 'File and Printer Sharing for Microsoft Networks', 'QoS Packet Scheduler', 'Internet Protocol Version 4 (TCP/IPv4)', 'Microsoft Network Adapter Multiplexor Protocol', 'Microsoft LLDP Protocol Driver', 'Internet Protocol Version 6 (TCP/IPv6)', 'Link-Layer Topology Discovery Responder'];
      let sel = 3;
      const list = h('div', { class: 'acl', style: { minHeight: '170px', maxHeight: '200px' } });
      const draw = () => { clear(list); items.forEach((it, i) => list.appendChild(h('div', { class: 'ae' + (i === sel ? ' sel' : ''), onclick: () => { sel = i; draw(); }, ondblclick: () => { if (i === 3) ipv4Props(win); } }, h('input', { type: 'checkbox', checked: i !== 4, disabled: true }), it))); };
      draw();
      win.body.appendChild(h('div', { class: 'dlg' }, h('div', null, 'Connect using:'), h('div', { class: 'card', style: { padding: '8px' } }, icon('ethernet'), HW.nic), h('div', null, 'This connection uses the following items:'), list,
        h('div', { class: 'btns', style: { justifyContent: 'flex-start' } }, h('button', { class: 'btn', disabled: true }, 'Install...'), h('button', { class: 'btn', disabled: true }, 'Uninstall'), h('button', { class: 'btn', onclick: () => { if (sel === 3) ipv4Props(win); else infoBox('This item has no properties in Windows Lab. Select Internet Protocol Version 4 (TCP/IPv4).', win); } }, 'Properties')),
        h('div', { style: { flex: 1 } }), h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: () => done(1) }, 'OK'), h('button', { class: 'btn', onclick: () => done(null) }, 'Cancel'))));
    } });
  }, parent);
}
function ipv4Props(parent) {
  dialogWin({ title: 'Internet Protocol Version 4 (TCP/IPv4) Properties', parent, w: 440, h: 500, build(win, done) {
    const m = ST.net.manual || {};
    const nm = 'ip' + win.id, nd = 'dn' + win.id;
    const auto = h('input', { type: 'radio', name: nm, checked: ST.net.dhcp }), man = h('input', { type: 'radio', name: nm, checked: !ST.net.dhcp });
    const dAuto = h('input', { type: 'radio', name: nd, checked: ST.net.dhcp && !ST.net.dnsManual }), dMan = h('input', { type: 'radio', name: nd, checked: !ST.net.dhcp || !!ST.net.dnsManual });
    const f = { ip: h('input', { value: ST.net.dhcp ? (m.ip || '') : ST.net.ip }), mask: h('input', { value: ST.net.dhcp ? (m.mask || '') : ST.net.mask }), gw: h('input', { value: ST.net.dhcp ? (m.gw || '') : ST.net.gw }), d1: h('input', { value: ST.net.dns[0] || '' }), d2: h('input', { value: ST.net.dns[1] || '' }) };
    const sync = () => { [f.ip, f.mask, f.gw].forEach(x => { x.disabled = auto.checked; }); if (man.checked) dMan.checked = true; dAuto.disabled = man.checked; [f.d1, f.d2].forEach(x => { x.disabled = dAuto.checked; }); };
    [auto, man, dAuto, dMan].forEach(x => x.addEventListener('change', sync));
    f.ip.addEventListener('blur', () => { if (isIp(f.ip.value) && !f.mask.value) f.mask.value = '255.255.255.0'; });
    const ok = () => {
      try {
        if (auto.checked) { ST.net.dnsManual = dMan.checked ? [f.d1.value.trim(), f.d2.value.trim()].filter(Boolean) : null; setIpConfig({ dhcp: true }); }
        else setIpConfig({ ip: f.ip.value.trim(), mask: f.mask.value.trim(), gw: f.gw.value.trim(), dns: [f.d1.value.trim(), f.d2.value.trim()] });
        done(1);
      } catch (e) { errBox(e.message, win, 'Microsoft TCP/IP'); }
    };
    win.body.appendChild(h('div', { class: 'dlg' }, h('div', { class: 'small' }, 'You can get IP settings assigned automatically if your network supports this capability. Otherwise, you need to ask your network administrator for the appropriate IP settings.'),
      h('label', { class: 'ck' }, auto, 'Obtain an IP address automatically'), h('fieldset', { class: 'grp' }, h('legend', null, h('label', { class: 'ck' }, man, 'Use the following IP address:')), h('div', { class: 'form' }, 'IP address:', f.ip, 'Subnet mask:', f.mask, 'Default gateway:', f.gw)),
      h('label', { class: 'ck' }, dAuto, 'Obtain DNS server address automatically'), h('fieldset', { class: 'grp' }, h('legend', null, h('label', { class: 'ck' }, dMan, 'Use the following DNS server addresses:')), h('div', { class: 'form' }, 'Preferred DNS server:', f.d1, 'Alternate DNS server:', f.d2)),
      h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: ok }, 'OK'), h('button', { class: 'btn', onclick: () => done(null) }, 'Cancel'))));
    sync();
  } });
}

// ---------- System Properties (sysdm.cpl) ----------
function openSysdm(c) {
  const start = { name: 0, hw: 1, adv: 2, vm: 2, remote: 3 }[lc(String(c.args || ''))] || 0;
  const win = openWin({ title: 'System Properties', icon: 'system', app: 'sysdm', proc: c.pid, w: 440, h: 520, resizable: false });
  const tok = () => makeToken(c.user, c.elevated);
  let rdpChoice = ST.cfg.rdp, nla = ST.cfg.rdpNla;
  const t = tabs([
    { label: 'Computer Name', render: pg => pg.append(h('div', { class: 'phead' }, icon('system'), h('div', null, 'Windows uses the following information to identify your computer on the network.')), h('div', { class: 'pgrid', style: { gridTemplateColumns: '150px 1fr' } }, 'Full computer name:', ST.hostname, 'Workgroup:', 'WORKGROUP'),
      ST.pendingHostname ? h('p', { class: 'warn-text small' }, `Changes will take effect after you restart this computer (new name: ${ST.pendingHostname}).`) : null,
      h('div', { class: 'row', style: { marginTop: '14px' } }, h('span', { class: 'grow small' }, 'To rename this computer or change its domain or workgroup, click Change.'), h('button', { class: 'btn', onclick: () => renameDlg() }, 'Change...'))) },
    { label: 'Hardware', render: pg => pg.append(h('fieldset', { class: 'grp' }, h('legend', null, 'Device Manager'), h('div', { class: 'small' }, 'The Device Manager lists all the hardware devices installed on your computer. Use the Device Manager to change the properties of any device.'), h('div', { class: 'btns', style: { marginTop: '8px' } }, h('button', { class: 'btn', onclick: () => launchApp('devmgmt') }, 'Device Manager')))) },
    { label: 'Advanced', render: pg => pg.append(h('div', { class: 'small' }, 'You must be logged on as an Administrator to make most of these changes.'),
      h('fieldset', { class: 'grp' }, h('legend', null, 'Performance'), h('div', { class: 'small' }, 'Visual effects, processor scheduling, memory usage, and virtual memory'), h('div', { class: 'btns', style: { marginTop: '8px' } }, h('button', { class: 'btn', onclick: () => vmDialog(win, tok) }, 'Settings...'))),
      h('fieldset', { class: 'grp' }, h('legend', null, 'User Profiles'), h('div', { class: 'small' }, 'Desktop settings related to your sign-in'), h('div', { class: 'btns', style: { marginTop: '8px' } }, h('button', { class: 'btn', onclick: () => openExplorer('C:\\Users') }, 'Settings...'))),
      h('fieldset', { class: 'grp' }, h('legend', null, 'Startup and Recovery'), h('div', { class: 'small' }, 'System startup, system failure, and debugging information'), h('div', { class: 'btns', style: { marginTop: '8px' } }, h('button', { class: 'btn', onclick: () => infoBox('Write debugging information: Automatic memory dump\nDump file: %SystemRoot%\\MEMORY.DMP\n\nAutomatically restart: on', win, 'Startup and Recovery') }, 'Settings...'))),
      h('div', { class: 'btns' }, h('button', { class: 'btn', onclick: () => envDialog(win, tok, c.user) }, 'Environment Variables...'))) },
    { label: 'Remote', render: pg => {
      const nm = 'rd' + win.id;
      const no = h('input', { type: 'radio', name: nm, checked: !rdpChoice }), yes = h('input', { type: 'radio', name: nm, checked: rdpChoice }), nl = h('input', { type: 'checkbox', checked: nla, disabled: !rdpChoice });
      [no, yes].forEach(x => x.addEventListener('change', () => { rdpChoice = yes.checked; nl.disabled = !rdpChoice; }));
      nl.addEventListener('change', () => { nla = nl.checked; });
      pg.append(h('fieldset', { class: 'grp' }, h('legend', null, 'Remote Assistance'), h('label', { class: 'ck' }, h('input', { type: 'checkbox', checked: true }), 'Allow Remote Assistance connections to this computer')),
        h('fieldset', { class: 'grp' }, h('legend', null, 'Remote Desktop'), h('div', { class: 'small' }, 'Choose an option, and then specify who can connect.'), h('div', { class: 'col', style: { marginTop: '8px' } }, h('label', { class: 'ck' }, no, 'Don\'t allow remote connections to this computer'), h('label', { class: 'ck' }, yes, 'Allow remote connections to this computer'), h('label', { class: 'ck', style: { marginLeft: '22px' } }, nl, 'Allow connections only from computers running Remote Desktop with Network Level Authentication (recommended)')),
          h('div', { class: 'btns', style: { marginTop: '8px' } }, h('button', { class: 'btn', onclick: () => groupProps('Remote Desktop Users', win, tok) }, 'Select Users...'))));
    } },
  ], { start });
  const apply = () => { if (!tok().elevated) { errBox('You must be logged on as an administrator to change these settings.', win, 'System Properties'); return false; } if (rdpChoice !== ST.cfg.rdp) setRdp(rdpChoice); if (nla !== ST.cfg.rdpNla) { ST.cfg.rdpNla = nla; cfgChanged(); } return true; };
  win.body.appendChild(h('div', { class: 'props' }, t.el, h('div', { class: 'dlgfoot' }, h('button', { class: 'btn primary', onclick: () => { if (apply()) win.close(); } }, 'OK'), h('button', { class: 'btn', onclick: () => win.close() }, 'Cancel'), h('button', { class: 'btn', onclick: apply }, 'Apply'))));
  async function renameDlg() {
    const n = await promptBox({ title: 'Computer Name/Domain Changes', label: 'Computer name:', value: ST.pendingHostname || ST.hostname, parent: win });
    if (!n) return;
    if (!tok().elevated) return errBox('Access is denied.', win);
    try { setPendingHostname(n); await infoBox('You must restart your computer to apply these changes.\n\nBefore restarting, save any open files and close all programs.', win, 'Computer Name/Domain Changes'); t.show(0); } catch (e) { errBox(e.message, win, 'Computer Name/Domain Changes'); }
  }
  if (lc(String(c.args || '')) === 'vm') setTimeout(() => vmDialog(win, tok), 50);
  return win;
}
function vmDialog(parent, tok) {
  dialogWin({ title: 'Virtual Memory', parent, w: 420, h: 520, build(win, done) {
    const pf = clone(ST.cfg.pf);
    const autoCk = h('input', { type: 'checkbox', checked: pf.mode === 'auto' });
    const nm = 'vm' + win.id;
    const rc = h('input', { type: 'radio', name: nm, checked: pf.mode === 'custom' }), rs = h('input', { type: 'radio', name: nm, checked: pf.mode === 'system' || pf.mode === 'auto' }), rn = h('input', { type: 'radio', name: nm, checked: pf.mode === 'none' });
    const init = h('input', { type: 'number', value: pf.mode === 'custom' ? pf.init : '', style: { width: '120px' } }), max = h('input', { type: 'number', value: pf.mode === 'custom' ? pf.max : '', style: { width: '120px' } });
    const drv = h('div', { class: 'acl', style: { minHeight: '40px' } });
    const label = () => pf.mode === 'auto' || pf.mode === 'system' ? 'System managed' : pf.mode === 'none' ? 'None' : `${pf.init} - ${pf.max}`;
    const drawDrv = () => { clear(drv).appendChild(h('div', { class: 'ae sel' }, `C:  [Local Disk]`, h('span', { style: { marginLeft: 'auto' } }, label()))); };
    const sync = () => { const a = autoCk.checked; [rc, rs, rn, init, max].forEach(x => { x.disabled = a; }); if (!a) { init.disabled = max.disabled = !rc.checked; } drawDrv(); };
    [autoCk, rc, rs, rn].forEach(x => x.addEventListener('change', sync));
    const set = () => {
      if (autoCk.checked) { pf.mode = 'auto'; }
      else if (rc.checked) { const i = +init.value, m = +max.value; if (!(i >= 16) || !(m >= i) || m > 49152) return errBox('Enter a numeric value between 16 MB and 49,152 MB for the initial size, and a maximum size that is at least as large.', win, 'System Properties'); Object.assign(pf, { mode: 'custom', init: i, max: m }); }
      else if (rs.checked) pf.mode = 'system'; else pf.mode = 'none';
      if (pf.mode === 'none') infoBox('If you disable the paging file or set the initial size to less than 400 megabytes and a system error occurs, Windows might not record details that could help identify the problem.', win, 'System Properties');
      drawDrv();
    };
    const cur = ST.cfg.pfActive;
    win.body.appendChild(h('div', { class: 'dlg' }, h('label', { class: 'ck' }, autoCk, 'Automatically manage paging file size for all drives'),
      h('fieldset', { class: 'grp' }, h('legend', null, 'Paging file size for each drive'), h('div', { class: 'small row', style: { justifyContent: 'space-between' } }, 'Drive [Volume Label]', 'Paging File Size (MB)'), drv,
        h('div', { class: 'small', style: { margin: '6px 0' } }, `Selected drive: C:   Space available: ${fmtNum((C_TOTAL - driveUsed(drives()[0])) / 1048576)} MB`),
        h('div', { class: 'col' }, h('label', { class: 'ck' }, rc, 'Custom size:'), h('div', { class: 'form', style: { marginLeft: '22px' } }, 'Initial size (MB):', init, 'Maximum size (MB):', max), h('label', { class: 'ck' }, rs, 'System managed size'), h('label', { class: 'ck' }, rn, 'No paging file')),
        h('div', { class: 'btns' }, h('button', { class: 'btn', onclick: set }, 'Set'))),
      h('fieldset', { class: 'grp' }, h('legend', null, 'Total paging file size for all drives'), h('div', { class: 'pgrid', style: { gridTemplateColumns: '150px 1fr' } }, 'Minimum allowed:', '16 MB', 'Recommended:', '2432 MB', 'Currently allocated:', cur.mode === 'none' ? '0 MB' : (cur.mode === 'custom' ? cur.init : 2432) + ' MB')),
      h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: async () => {
        set();
        if (JSON.stringify(pf) === JSON.stringify(ST.cfg.pf)) return done(1);
        if (!tok().elevated) return errBox('You must be logged on as an administrator to change virtual memory.', win);
        ST.cfg.pf = pf; ST.cfg.pfPending = true; cfgChanged();
        await infoBox('The changes you have made require you to restart your computer before they take effect.', win, 'System Properties');
        done(1);
      } }, 'OK'), h('button', { class: 'btn', onclick: () => done(null) }, 'Cancel'))));
    sync();
  } });
}
function envDialog(parent, tok, user) {
  const uKey = hivePath(user) + '\\Environment', sKey = 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment';
  dialogWin({ title: 'Environment Variables', parent, w: 560, h: 560, build(win, done) {
    const mk = key => listView({ keyOf: v => v.n, sortKey: 'n', columns: [{ key: 'n', label: 'Variable', w: 170 }, { key: 'd', label: 'Value', w: 330, fmt: v => String(v.d) }], onOpen: v => edit(key, v) });
    const ul = mk(uKey), sl = mk(sKey);
    [ul, sl].forEach(l => { l.el.style.border = '1px solid #ccc'; l.el.style.height = '160px'; l.el.style.flex = 'none'; });
    const draw = () => { ul.setRows(regValues(regKey(uKey)).filter(v => v.n)); sl.setRows(regValues(regKey(sKey)).filter(v => v.n)); };
    const edit = async (key, v) => {
      const name = v ? v.n : await promptBox({ title: 'New Variable', label: 'Variable name:', parent: win });
      if (!name) return;
      const val = await promptBox({ title: v ? 'Edit Variable' : 'New Variable', label: `Variable value for ${name}:`, value: v ? String(v.d) : '', parent: win, w: 480 });
      if (val === null) return;
      try { regSetValue(key, name, String(val).includes('%') ? EX : SZ, val, tok()); draw(); } catch (e) { errBox(e.message === 'Access is denied.' ? 'You must be an administrator to change system variables.' : e.message, win); }
    };
    const del = async (key, l) => { const v = l.selected()[0]; if (!v) return; try { regDeleteValue(key, v.n, tok()); draw(); } catch (e) { errBox(e.message, win); } };
    win.body.appendChild(h('div', { class: 'dlg' }, h('div', null, `User variables for ${user}`), ul.el, h('div', { class: 'btns' }, h('button', { class: 'btn', onclick: () => edit(uKey) }, 'New...'), h('button', { class: 'btn', onclick: () => { const v = ul.selected()[0]; if (v) edit(uKey, v); } }, 'Edit...'), h('button', { class: 'btn', onclick: () => del(uKey, ul) }, 'Delete')),
      h('div', null, 'System variables'), sl.el, h('div', { class: 'btns' }, h('button', { class: 'btn', onclick: () => edit(sKey) }, 'New...'), h('button', { class: 'btn', onclick: () => { const v = sl.selected()[0]; if (v) edit(sKey, v); } }, 'Edit...'), h('button', { class: 'btn', onclick: () => del(sKey, sl) }, 'Delete')),
      h('div', { class: 'small muted' }, 'These are stored in the registry (HKCU\\Environment and HKLM\\...\\Session Manager\\Environment). New Command Prompt windows see the changes: echo %VARIABLE%'),
      h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: () => done(1) }, 'OK'))));
    draw();
  } });
}
