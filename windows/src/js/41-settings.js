// ---------- Settings ----------
async function adminDo(fn, parent) {
  const t = curToken(false);
  if (t.elevated) return fn(t);
  const r = await uacPrompt({ app: 'Settings', icon: 'settings', path: 'C:\\Windows\\ImmersiveControlPanel\\SystemSettings.exe' });
  if (!r) return undefined;
  return fn(makeToken(r.user, true));
}
function oneFileMeta() {
  return typeof ONEFILE_META !== 'undefined'
    ? ONEFILE_META
    : { repo: 'MusabPalaz/OneFile-OS', branch: 'main', file: 'dist/Windows.html', builtAt: '', builtMs: 0, commit: '' };
}

async function checkOneFileUpdate() {
  const m = oneFileMeta();
  const repoUrl = `https://github.com/${m.repo}`;
  const rawUrl = `https://raw.githubusercontent.com/${m.repo}/${m.branch}/${m.file}`;
  RT.oneFileUpd = { checkedAt: Date.now(), state: 'checking', hasUpdate: false, repoUrl, rawUrl };
  bus.emit('updates');

  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = setTimeout(() => ctl && ctl.abort(), 10000);
  try {
    const api = `https://api.github.com/repos/${m.repo}/commits?path=${encodeURIComponent(m.file)}&sha=${encodeURIComponent(m.branch)}&per_page=1`;
    const r = await fetch(api, {
      signal: ctl ? ctl.signal : undefined,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      headers: { Accept: 'application/vnd.github+json' },
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const arr = await r.json();
    const top = Array.isArray(arr) ? arr[0] : null;
    if (!top || !top.sha) throw new Error('No commit metadata returned');
    const sha = String(top.sha).slice(0, 7);
    const msg = String((top.commit && top.commit.message) || '').split('\n')[0];
    const dateStr = (top.commit && ((top.commit.committer && top.commit.committer.date) || (top.commit.author && top.commit.author.date))) || '';
    const remoteMs = Date.parse(dateStr) || 0;
    const hasUpdate = !!(remoteMs && m.builtMs && remoteMs > m.builtMs + 120000);
    RT.oneFileUpd = {
      checkedAt: Date.now(),
      state: hasUpdate ? 'available' : 'uptodate',
      hasUpdate,
      sha,
      msg,
      dateStr,
      remoteMs,
      commitUrl: top.html_url || repoUrl,
      rawUrl,
      repoUrl,
    };
  } catch (err) {
    RT.oneFileUpd = {
      checkedAt: Date.now(),
      state: 'error',
      hasUpdate: false,
      error: (err && err.message) || 'Offline or GitHub unreachable',
      rawUrl,
      repoUrl,
    };
  } finally {
    clearTimeout(timer);
    bus.emit('updates');
  }
  return RT.oneFileUpd;
}

async function downloadOneFileUpdate(upd, parentWin) {
  const m = oneFileMeta();
  const rawUrl = (upd && upd.rawUrl) || `https://raw.githubusercontent.com/${m.repo}/${m.branch}/${m.file}`;
  const repoUrl = (upd && upd.repoUrl) || `https://github.com/${m.repo}`;
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = setTimeout(() => ctl && ctl.abort(), 15000);
  try {
    const r = await fetch(rawUrl, { signal: ctl ? ctl.signal : undefined, credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const html = await r.text();
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'Windows.html';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast({ app: 'Windows Update', icon: 'update', title: 'OneFileOS Update Downloaded', text: 'Replace your local Windows.html with the downloaded file to apply the update.' });
  } catch (err) {
    try { window.open(repoUrl, '_blank', 'noopener,noreferrer'); } catch (e) {}
    if (parentWin && !parentWin.closed) infoBox(`Direct download failed (${(err && err.message) || 'network error'}). Opened GitHub repository in your browser instead.`, parentWin, 'OneFileOS Update');
  } finally {
    clearTimeout(timer);
  }
}

function openSettingsWin(c) {
  const ex = existingWin('settings');
  if (ex) { const p = procByPid(c.pid); if (p) killProc(p.pid); restoreFromMin(ex); if (c.args !== undefined && c.args !== '') ex.nav(c.args); return ex; }
  const win = openWin({ title: 'Settings', icon: 'settings', app: 'settings', proc: c.pid, w: 1040, h: 680, minW: 720 });
  const side = h('div', { class: 'sside' }), main = h('div', { class: 'smain' });
  win.body.appendChild(h('div', { class: 'st' }, side, makeSplitter(side, { min: 150, max: 420, def: 270 }), main));
  const NAV = [['system', 'System', 'system'], ['devices', 'Bluetooth & devices', 'bt'], ['network', 'Network & internet', 'globe'], ['personalize', 'Personalization', 'monitor'], ['apps', 'Apps', 'apps'], ['accounts', 'Accounts', 'account'], ['time', 'Time & language', 'time'], ['update', 'Windows Update', 'update']];
  let page = 'system';
  win.nav = p => { page = (p || 'system').replace(/^ms-settings:/, ''); const map = { display: 'system/display', about: 'system/about', remotedesktop: 'system/rdp', recovery: 'system/recovery', personalization: 'personalize', themes: 'personalize', colors: 'personalize', background: 'personalize', windowsupdate: 'update', 'windowsupdate-history': 'update/history', network: 'network', 'network-ethernet': 'network/ethernet', 'network-advancedsettings': 'network/advanced', appsfeatures: 'apps', startupapps: 'apps/startup', otherusers: 'accounts/other', yourinfo: 'accounts', signinoptions: 'accounts/signin', 'dateandtime': 'time', autoplay: 'devices/autoplay', devices: 'devices' }; page = map[page] || page; draw(); };
  function drawSide() {
    clear(side);
    const s = h('input', { placeholder: 'Find a setting', style: { width: '100%', margin: '4px 0 10px' } });
    s.addEventListener('keydown', e => { if (e.key === 'Enter') { const r = searchApps(s.value).find(a => a.settingsPage); if (r) win.nav(r.settingsPage); } });
    side.append(h('div', { class: 'sme' }, h('div', { class: 'avatar' }, icon('user')), h('div', null, h('b', null, RT.session.user), h('small', null, 'Local Account'))), s);
    for (const [id, label, ic] of NAV) side.appendChild(h('div', { class: 'snav' + (page.split('/')[0] === id ? ' on' : ''), onclick: () => win.nav(id) }, icon(ic), h('span', null, label)));
  }
  const H1 = (...parts) => h('h1', null, parts.map((p, i) => [i ? h('span', { class: 'chev' }, '›') : null, i < parts.length - 1 ? h('span', { class: 'crumb', onclick: () => win.nav(p[1]) }, p[0]) : h('span', null, p[0])]));
  const card = (ic, title, sub, right, onclick) => h('div', { class: 'card' + (onclick ? ' click' : ''), onclick }, ic ? icon(ic) : null, h('div', { class: 'ct' }, h('div', null, title), sub ? h('small', null, sub) : null), right || (onclick ? h('span', { class: 'chev' }, '›') : null));
  const managed = () => h('div', { class: 'small', style: { color: '#c42b1c', margin: '-6px 0 12px' } }, '⚠ Some of these settings are managed by your organization (Group Policy).');
  function draw() {
    drawSide(); clear(main);
    const [top, sub] = page.split('/');
    try { (PAGES[top] || PAGES.system)(sub); } catch (e) { console.error(e); main.appendChild(h('div', null, e.message)); }
  }
  const PAGES = {
    system(sub) {
      if (sub === 'display') {
        ST.cfg.theme = ST.cfg.theme || { wall: 'bloom', dark: false, scale: 1 };
        const th = ST.cfg.theme;
        const curScale = uiScale();
        const scaleVals = DISPLAY_SCALES.map(x => Number(x[0]));
        const stepScale = dir => {
          const i = scaleVals.reduce((b, v, idx) => Math.abs(v - curScale) < Math.abs(scaleVals[b] - curScale) ? idx : b, 0);
          const next = scaleVals[clamp(i + dir, 0, scaleVals.length - 1)];
          th.scale = next;
          cfgChanged();
          renderDesktopIcons();
          draw();
        };
        const tfz = clamp(Number(ST.cfg.termFont) || TERM_FONT_DEF, TERM_FONT_MIN, TERM_FONT_MAX);
        const setTfz = v => {
          const nv = clamp(v, TERM_FONT_MIN, TERM_FONT_MAX);
          ST.cfg.termFont = nv;
          saveState();
          for (const w of WM.wins) if (w.__setTermFont) w.__setTermFont(nv);
          draw();
        };
        main.append(
          H1(['System', 'system'], ['Display']),
          h('h3', null, 'Scale & layout'),
          card('monitor', 'Scale', 'Change the size of text, apps, and desktop inside Windows Lab without zooming the browser',
            h('div', { class: 'row' },
              h('button', { class: 'btn sm', disabled: curScale <= scaleVals[0], onclick: () => stepScale(-1) }, '−'),
              selectEl(DISPLAY_SCALES, String(curScale), v => { th.scale = Number(v); cfgChanged(); renderDesktopIcons(); draw(); }),
              h('button', { class: 'btn sm', disabled: curScale >= scaleVals[scaleVals.length - 1], onclick: () => stepScale(1) }, '+'))),
          card('system', 'Display resolution (scaled viewport)', `${Math.round(screenW())} × ${Math.round(screenH())} px  (${Math.round(curScale * 100)}%)`,
            curScale !== 1 ? h('button', { class: 'btn', onclick: () => { th.scale = 1; cfgChanged(); renderDesktopIcons(); draw(); } }, 'Reset to 100%') : null),
          h('h3', null, 'Terminal'),
          card('cmd', 'Default terminal font size', `Applies to Command Prompt & Windows PowerShell (${tfz}px). You can also use the − / + controls in any terminal titlebar.`,
            h('div', { class: 'row' },
              h('button', { class: 'btn sm', disabled: tfz <= TERM_FONT_MIN, onclick: () => setTfz(tfz - TERM_FONT_STEP) }, '−'),
              h('span', { class: 'mono', style: { minWidth: '42px', textAlign: 'center' } }, tfz + 'px'),
              h('button', { class: 'btn sm', disabled: tfz >= TERM_FONT_MAX, onclick: () => setTfz(tfz + TERM_FONT_STEP) }, '+'))));
        return;
      }
      if (sub === 'about') {
        main.append(H1(['System', 'system'], ['About']),
          h('div', { class: 'hero' }, icon('system'), h('div', null, h('b', null, ST.hostname), h('span', { class: 'muted' }, HW.model)), h('div', { style: { flex: 1 } }), h('button', { class: 'btn', onclick: renamePc }, 'Rename this PC')),
          ST.pendingHostname ? h('div', { class: 'card', style: { background: '#fff4ce' } }, icon('warn'), h('div', { class: 'ct' }, `The new name (${ST.pendingHostname}) is used after you restart.`), h('button', { class: 'btn', onclick: () => powerAction('restart') }, 'Restart now')) : null,
          h('h3', null, 'Device specifications'), h('div', { class: 'card stack' }, h('div', { class: 'kv selectable' }, 'Device name', ST.hostname, 'Processor', `${HW.cpu}   ${HW.ghz}`, 'Installed RAM', `${HW.ramGB} (${HW.usable} usable)`, 'Device ID', '8A4F2C11-7B3E-4D59-9E21-60C3F1A2B7D4', 'Product ID', '00330-80000-00000-AA412', 'System type', '64-bit operating system, x64-based processor', 'Pen and touch', 'No pen or touch input is available for this display')),
          h('div', { class: 'card' }, h('div', { class: 'ct' }, 'Related links'), h('span', { class: 'lnk', onclick: () => launchApp('sysdm') }, 'Advanced system settings'), h('span', { class: 'lnk', onclick: () => launchApp('devmgmt') }, 'Device Manager')),
          h('h3', null, 'Windows specifications'), h('div', { class: 'card stack' }, h('div', { class: 'kv selectable' }, 'Edition', 'Windows 11 Pro', 'Version', OS.ver, 'Installed on', fmtDT(ST.installedAt, 'date'), 'OS build', `${OS.build}.${ST.upd.ubr}`, 'Experience', 'Windows Feature Experience Pack 1000.26100.36.0')));
        return;
      }
      if (sub === 'rdp') {
        const admin = isAdmin(RT.session.user);
        main.append(H1(['System', 'system'], ['Remote Desktop']),
          card('rdp', 'Remote Desktop', 'Connect to and use this PC from another device using the Remote Desktop app', h('div', { class: 'tglwrap' }, ST.cfg.rdp ? 'On' : 'Off', toggleBtn(ST.cfg.rdp, async v => {
            if (v) { const ok = await msgBox({ title: 'Remote Desktop', text: 'Enable Remote Desktop?\n\nYou and the users you select will be able to connect to and use this PC from other devices using Remote Desktop.', buttons: ['Confirm', 'Cancel'], parent: win }); if (ok !== 'Confirm') { draw(); return; } }
            const r = await adminDo(() => { setRdp(v); return true; }, win); if (!r) draw();
          }, !admin))),
          ST.cfg.rdp ? h('div', { class: 'card stack' }, h('div', { class: 'tglwrap' }, h('div', { class: 'grow' }, 'Require devices to use Network Level Authentication to connect (Recommended)'), toggleBtn(ST.cfg.rdpNla, v => { ST.cfg.rdpNla = v; cfgChanged(); }, !admin))) : null,
          h('div', { class: 'card stack' }, h('div', { class: 'kv selectable' }, 'PC name', ST.hostname, 'Remote Desktop port', String(ST.cfg.rdpPort), 'Firewall rule "Remote Desktop"', ST.cfg.fw.rules['Remote Desktop'] ? 'Allowed' : 'Blocked')),
          card('users', 'Remote Desktop users', 'Select who can remotely access this PC (members of Administrators can always connect)', null, () => adminDo(t => groupProps('Remote Desktop Users', win, () => t), win)),
          !admin ? h('div', { class: 'small muted' }, 'Only administrators can change these settings.') : null,
          h('p', { class: 'small muted' }, 'Tip: after turning it on, run "netstat -an | findstr 3389" in Command Prompt, and look at Event Viewer > System for event 7036 (Remote Desktop Services entered the running state).'));
        return;
      }
      if (sub === 'recovery') {
        main.append(H1(['System', 'system'], ['Recovery']), h('h3', null, 'Recovery options'),
          card('recovery', 'Reset this PC', 'Choose to keep or remove your personal files, and then reinstall Windows. In Windows Lab this turns the machine back into a brand-new one.', h('button', { class: 'btn', onclick: async () => { const r = await msgBox({ title: 'Reset this PC', parent: win, icon: 'warn', text: 'Remove everything?\n\nAll users, files, settings, scheduled tasks and event logs of this lab computer will be removed and a brand-new machine starts.', buttons: ['Reset', 'Cancel'] }); if (r === 'Reset') { closeAllWins(); wipeState(); location.reload(); } } }, 'Reset PC')));
        return;
      }
      main.append(H1(['System']),
        h('div', { class: 'hero' }, icon('system'), h('div', null, h('b', null, ST.hostname), h('span', { class: 'muted' }, HW.model + '  ·  '), h('span', { class: 'lnk', onclick: renamePc }, 'Rename'))),
        card('monitor', 'Display', `Monitors, brightness, scale (${Math.round(uiScale() * 100)}%), layout`, null, () => win.nav('system/display')),
        card('storage', 'Storage', `Local Disk (C:) ${fmtSize(C_TOTAL - driveUsed(drives()[0]))} free of ${fmtSize(C_TOTAL)}`, null, () => openExplorer('This PC')),
        card('rdp', 'Remote Desktop', 'Remote Desktop users, connection permissions', null, () => win.nav('system/rdp')),
        card('recovery', 'Recovery', 'Reset, advanced startup, go back', null, () => win.nav('system/recovery')),
        card('info', 'About', 'Device specifications, rename PC, Windows specifications', null, () => win.nav('system/about')));
    },
    devices(sub) {
      const off = ST.cfg.gp.noAutoplay === 'en';
      if (sub === 'autoplay') {
        main.append(H1(['Bluetooth & devices', 'devices'], ['AutoPlay']), off ? managed() : null,
          card('autoplay', 'Use AutoPlay for all media and devices', null, h('div', { class: 'tglwrap' }, ST.cfg.autoplay.on && !off ? 'On' : 'Off', toggleBtn(ST.cfg.autoplay.on && !off, v => { ST.cfg.autoplay.on = v; cfgChanged(); draw(); }, off))),
          h('h3', null, 'Choose AutoPlay defaults'),
          card('usb', 'Removable drive', null, selectEl([['none', 'Take no action'], ['open', 'Open folder to view files (File Explorer)'], ['ask', 'Ask me every time']], ST.cfg.autoplay.removable, v => { ST.cfg.autoplay.removable = v; cfgChanged(); })),
          h('p', { class: 'small muted' }, 'Plug in the USB drive with the USB icon next to the clock to see AutoPlay in action. Registry: HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\AutoplayHandlers'));
        return;
      }
      main.append(H1(['Bluetooth & devices']), h('h3', null, 'Devices'),
        card('keyboard', 'HID Keyboard Device', 'Connected'), card('mouse', 'HID-compliant mouse', 'Connected'), card('monitor', 'Generic PnP Monitor', 'Connected'),
        ST.usb.plugged ? card('usb', `${USB_DEV.vendor} ${USB_DEV.product}`, 'Connected to USB 3.0', h('button', { class: 'btn', onclick: () => usbUnplug(true) }, 'Remove device')) : null,
        h('h3', null, 'Device settings'), card('autoplay', 'AutoPlay', 'Defaults for removable drives and memory cards', null, () => win.nav('devices/autoplay')), card('devmgmt', 'Device Manager', 'Drivers and hardware', null, () => launchApp('devmgmt')));
    },
    network(sub) {
      const n = netIf(), stt = netStatus();
      if (sub === 'ethernet') {
        const dhcpTxt = ST.net.dhcp ? 'Automatic (DHCP)' : 'Manual';
        main.append(H1(['Network & internet', 'network'], ['Ethernet']),
          card('ethernet', 'Network', stt === 'ok' ? 'Connected' : stt === 'off' ? 'Not connected' : 'No internet'),
          card(null, 'IP assignment:', dhcpTxt, h('button', { class: 'btn', onclick: () => editIp() }, 'Edit')),
          card(null, 'DNS server assignment:', ST.net.dnsManual ? 'Manual' : 'Automatic (DHCP)', h('button', { class: 'btn', onclick: () => editDns() }, 'Edit')),
          h('div', { class: 'card stack' }, h('div', { class: 'kv selectable' }, 'Link speed (Receive/Transmit):', nicUp() ? '1000/1000 (Mbps)' : '-', 'Link-local IPv6 address:', nicUp() ? HW.ll6 : '-', 'IPv4 address:', n.ip || '-', 'IPv4 default gateway:', n.gw || '-', 'IPv4 DNS servers:', n.dns.join(', ') || '-', 'Manufacturer:', 'Intel', 'Description:', HW.nic, 'Driver version:', '12.19.2.60', 'Physical address (MAC):', HW.mac), h('div', null, h('button', { class: 'btn', onclick: () => copyText(`IPv4 address: ${n.ip}\nPhysical address (MAC): ${HW.mac}`) }, 'Copy'))));
        return;
      }
      if (sub === 'advanced') {
        const up = nicUp();
        main.append(H1(['Network & internet', 'network'], ['Advanced network settings']), h('h3', null, 'Network adapters'),
          card('ethernet', 'Ethernet', (ST.dev.removed.nic ? 'Not installed' : up ? 'Enabled' : 'Disabled') + ' · ' + HW.nic, ST.dev.removed.nic ? null : h('button', { class: 'btn', onclick: () => adminDo(() => setDeviceEnabled('nic', !up), win) }, up ? 'Disable' : 'Enable')),
          h('h3', null, 'Related settings'), card('network', 'More network adapter options', 'Opens Network Connections (ncpa.cpl)', null, () => openNcpa()), card('firewall', 'Windows Firewall', null, null, () => openFirewall()));
        return;
      }
      main.append(H1(['Network & internet']),
        h('div', { class: 'hero' }, icon('ethernet'), h('div', { class: 'grow' }, h('b', null, 'Ethernet'), h('span', { class: 'muted' }, { ok: 'Connected, Private network', nointernet: 'No internet', noip: 'No network access', off: 'Not connected' }[stt])),
          stt !== 'ok' ? h('button', { class: 'btn primary', onclick: () => openNetTroubleshooter(win) }, 'Troubleshoot') : h('button', { class: 'btn', onclick: () => openNetTroubleshooter(win) }, 'Diagnose')),
        card('ethernet', 'Ethernet', 'Authentication, IP and DNS settings, metered network', null, () => win.nav('network/ethernet')),
        card('settings', 'Advanced network settings', 'View all network adapters, network reset', null, () => win.nav('network/advanced')));
    },
    personalize() {
      ST.cfg.theme = ST.cfg.theme || { wall: 'bloom', dark: false };
      const th = ST.cfg.theme;
      const walls = [
        ['bloom', 'Windows Bloom (Light)', ''],
        ['dark', 'Windows Bloom (Dark)', 'w-dark'],
        ['glow', 'Glow (Violet & Coral)', 'w-glow'],
        ['motion', 'Captured Motion (Teal)', 'w-motion'],
        ['sunrise', 'Sunrise Horizon', 'w-sunrise'],
        ['slate', 'Solid Matte Slate', 'w-slate'],
      ];
      const grid = h('div', { class: 'wall-grid' });
      for (const [id, name, cls] of walls) {
        grid.appendChild(h('button', {
          class: 'wall-sw' + ((th.wall || 'bloom') === id ? ' on' : ''),
          onclick: () => { th.wall = id; cfgChanged(); draw(); },
        }, h('div', { class: 'pv wall ' + cls, style: { position: 'relative' } }), h('div', { class: 'lb' }, name)));
      }
      main.append(
        H1(['Personalization']),
        h('h3', null, 'Select a theme / background to apply'),
        grid,
        h('h3', null, 'Colors'),
        card('monitor', 'Choose your mode', 'Change the colors that appear in Windows and apps (Taskbar, Start, Explorer, Settings)', selectEl([['light', 'Light'], ['dark', 'Dark']], th.dark ? 'dark' : 'light', v => {
          th.dark = v === 'dark';
          if (th.dark && (!th.wall || th.wall === 'bloom')) th.wall = 'dark';
          cfgChanged();
          draw();
        }))
      );
    },
    apps(sub) {
      if (sub === 'startup') {
        main.append(H1(['Apps', 'apps'], ['Startup']), h('p', { class: 'muted' }, 'Apps can be configured to start when you log in. In most cases, they will start minimized or may only start a background task.'));
        for (const it of startupItems(RT.session.user)) main.appendChild(card(fileIcon(getNode(it.exe) || { n: 'x.exe' }), it.name, it.pub || it.src, h('div', { class: 'tglwrap' }, it.enabled ? 'On' : 'Off', toggleBtn(it.enabled, v => { setStartupEnabled(it, v); draw(); }))));
        return;
      }
      main.append(H1(['Apps', 'apps'], ['Installed apps']), h('div', { class: 'small muted', style: { marginBottom: '10px' } }, `${ST.programs.length} apps found`), h('span', { class: 'lnk', onclick: () => win.nav('apps/startup') }, 'Startup apps ›'), h('div', { style: { height: '10px' } }));
      for (const p of ST.programs.slice().sort((a, b) => a.name.localeCompare(b.name))) {
        const more = h('button', { class: 'btn sm', onclick: e => { const r = e.currentTarget.getBoundingClientRect(); contextMenu(r.left - 100, r.bottom, [{ label: 'Uninstall', disabled: p.fixed, action: () => uninstallUI(p, win) }]); } }, '···');
        main.appendChild(card(p.icon, p.name, `${p.ver}  |  ${p.pub}  |  ${fmtDT(p.t, 'date')}`, h('div', { class: 'row' }, h('span', { class: 'small muted' }, fmtSize(p.kb * 1024)), more)));
      }
    },
    accounts(sub) {
      const me = userByName(RT.session.user);
      const typ = n => isAdmin(n) ? 'Administrator' : 'Standard User';
      if (sub === 'other') {
        main.append(H1(['Accounts', 'accounts'], ['Other users']), card('userico', 'Add other user', null, h('button', { class: 'btn primary', onclick: () => addUserDlg(win) }, 'Add account')), h('h3', null, 'Other users'));
        const others = ST.users.filter(u => !u.builtin && lc(u.name) !== lc(me.name));
        if (!others.length) main.appendChild(h('div', { class: 'muted' }, 'No other users yet.'));
        for (const u of others) {
          main.appendChild(h('div', { class: 'card stack' }, h('div', { class: 'row' }, icon('userico'), h('div', { class: 'grow' }, h('div', null, u.name), h('small', { class: 'muted' }, typ(u.name) + ' · Local account' + (u.disabled ? ' · Disabled' : ''))), ),
            h('div', { class: 'row' }, h('span', { class: 'grow small' }, 'Account options'), h('button', { class: 'btn', onclick: () => accountTypeDlg(u, win) }, 'Change account type')),
            h('div', { class: 'row' }, h('span', { class: 'grow small' }, 'Account and data'), h('button', { class: 'btn', onclick: () => removeUserDlg(u, win) }, 'Remove'))));
        }
        return;
      }
      if (sub === 'signin') {
        main.append(H1(['Accounts', 'accounts'], ['Sign-in options']), card('lock', 'Password', 'Sign in with your account\'s password', h('button', { class: 'btn', onclick: () => changeOwnPw(win) }, 'Change')),
          card('lock', 'Lock the screen automatically', ST.cfg.gp.inactivity ? `After ${ST.cfg.gp.inactivity} seconds of inactivity (Local Security Policy)` : 'Set it with secpol.msc > Security Options > Interactive logon: Machine inactivity limit'));
        return;
      }
      main.append(H1(['Accounts']), h('div', { class: 'hero' }, h('div', { class: 'avatar', style: { width: '80px', height: '80px', background: '#c9d6e6' } }, icon('user')), h('div', null, h('b', null, me.name), h('span', { class: 'muted' }, 'Local Account'), h('br'), h('span', { class: 'muted' }, typ(me.name)))),
        card('account', 'Your info', `SID ${userSid(me.name)}`), card('lock', 'Sign-in options', 'Password, automatic lock', null, () => win.nav('accounts/signin')), card('users', 'Other users', 'Device access, add account, account type', null, () => win.nav('accounts/other')));
    },
    time() {
      const tz = tzById(ST.tz);
      main.append(H1(['Time & language'], ), h('h3', null, 'Date & time'),
        h('div', { class: 'hero' }, icon('time'), h('div', null, h('b', { style: { fontSize: '28px' } }, fmtDT(Date.now(), 'time')), h('span', { class: 'muted' }, fmtDT(Date.now(), 'long')))),
        card('clock', 'Set time automatically', null, h('div', { class: 'tglwrap' }, 'On', toggleBtn(true, () => {}, true))),
        card('globe', 'Time zone', null, selectEl(TZS.map(t => [t.id, t.disp]), ST.tz, v => { setTimeZone(v); draw(); })),
        card('refresh', 'Sync now', `Last successful time synchronization: ${fmtDT(RT.bootTime)}   Time server: time.windows.com`, h('button', { class: 'btn', onclick: () => toast({ app: 'Settings', icon: 'time', title: 'Time synced', text: 'Synchronized with time.windows.com' }) }, 'Sync now')),
        h('p', { class: 'small muted' }, `Registry: HKLM\\SYSTEM\\CurrentControlSet\\Control\\TimeZoneInformation  →  TimeZoneKeyName = ${tz.id}. Event Viewer shows times in this time zone.`));
    },
    update(sub) {
      if (sub === 'history') {
        main.append(H1(['Windows Update', 'update'], ['Update history']));
        const groups = [['Quality Updates', u => /Cumulative/.test(u.title)], ['Definition Updates', u => /Intelligence/.test(u.title)], ['Other Updates', u => !/Cumulative|Intelligence/.test(u.title)]];
        for (const [g, f] of groups) {
          const list = ST.upd.installed.filter(f).slice().reverse();
          main.append(h('h3', null, `${g} (${list.length})`));
          for (const u of list) main.appendChild(card(null, u.title, `Successfully installed on ${fmtDT(u.t, 'date')}`));
        }
        main.append(h('h3', null, 'Related settings'), card('programs', 'Uninstall updates', 'Opens the list of installed updates', null, () => openControl('updates')));
        return;
      }
      const pend = ST.upd.pending.length, offer = ST.upd.offer || [];
      const p = localParts(Date.now());
      let [ny, nm] = [p.y, p.mo];
      if (p.d >= secondTuesday(p.y, p.mo)) [ny, nm] = nm === 12 ? [ny + 1, 1] : [ny, nm + 1];
      const nextPT = `Tuesday, ${MONTHS[nm - 1]} ${secondTuesday(ny, nm)}`;
      const status = pend ? 'Restart required' : offer.length ? 'Updates available' : 'You\'re up to date';
      const prog = h('div');
      main.append(H1(['Windows Update']),
        h('div', { class: 'hero' }, icon(pend ? 'restart' : offer.length ? 'update' : 'ok'), h('div', { class: 'grow' }, h('b', null, status), h('span', { class: 'muted' }, `Last checked: ${ST.upd.lastCheck ? fmtDT(ST.upd.lastCheck, 'longdt') : 'never'}`)),
          pend ? h('button', { class: 'btn primary', onclick: () => powerAction('restart') }, 'Restart now') : offer.length ? h('button', { class: 'btn primary', onclick: () => installAll() }, 'Download & install all') : h('button', { class: 'btn primary', onclick: () => check() }, 'Check for updates')),
        prog);
      for (const u of ST.upd.pending) main.appendChild(card('update', u.title, 'Pending restart'));
      for (const u of offer) main.appendChild(h('div', { class: 'card stack', dataset: { kb: u.kb } }, h('div', null, u.title), h('small', { class: 'muted' }, 'Pending download'), h('div', { class: 'prog' }, h('i'))));
      const m = oneFileMeta();
      const u = RT.oneFileUpd;
      const buildLine = `Local build: ${m.builtAt ? fmtDT(m.builtMs, 'longdt') : 'Local dev'}${m.commit ? ' · ' + m.commit : ''}`;
      let ofSub = `${buildLine}  —  Check GitHub (${m.repo}) for newer standalone Windows.html builds.`;
      if (u && u.state === 'checking') ofSub = `${buildLine}  —  Checking GitHub for a newer Windows.html build...`;
      else if (u && u.state === 'uptodate') ofSub = `${buildLine}  —  Up to date with GitHub (${u.sha}: ${u.msg})`;
      else if (u && u.state === 'available') ofSub = `${buildLine}  —  Update available on GitHub (${u.sha}: ${u.msg})`;
      else if (u && u.state === 'error') ofSub = `${buildLine}  —  Could not reach GitHub (${u.error}). Open repo manually to check.`;
      const ofBtns = h('div', { class: 'row', style: { gap: '6px', flexShrink: 0 } },
        h('button', { class: 'btn primary', type: 'button', disabled: !!(u && u.state === 'checking'), onclick: () => checkOneFileUpdate() }, (u && u.state === 'checking') ? 'Checking...' : 'Check GitHub'),
        u && u.hasUpdate ? h('button', { class: 'btn', type: 'button', onclick: () => downloadOneFileUpdate(u, win) }, 'Download Windows.html') : null,
        h('button', { class: 'btn', type: 'button', onclick: () => { try { window.open(`https://github.com/${m.repo}`, '_blank', 'noopener,noreferrer'); } catch (e) {} } }, 'GitHub ↗'));
      main.append(h('h3', null, 'More options'),
        card('calendar', 'Next quality update', `${nextPT}  —  Microsoft releases security updates on "Patch Tuesday", the second Tuesday of every month.`),
        card('clock', 'Update history', null, null, () => win.nav('update/history')),
        h('h3', null, 'OneFileOS (GitHub)'),
        card(u && u.hasUpdate ? 'update' : 'globe', 'OneFileOS Standalone HTML Update', ofSub, ofBtns));
      async function check() { clear(prog).append(card('update', 'Checking for updates...', null, null)); await sleep(1800); checkForUpdates(); draw(); }
      async function installAll() {
        const ok = await adminDo(() => true, win); if (!ok) return;
        for (const u of offer.slice()) {
          const el = $(`[data-kb="${u.kb}"]`, main); const bar = el && $('.prog i', el), lab = el && $('small', el);
          for (let pc = 0; pc <= 100; pc += randInt(12, 30)) { if (bar) bar.style.width = Math.min(100, pc) + '%'; if (lab) lab.textContent = pc < 50 ? `Downloading - ${Math.min(100, pc * 2)}%` : `Installing - ${Math.min(100, (pc - 50) * 2)}%`; await sleep(280); }
          installUpdate(u);
        }
        draw();
        if (ST.upd.pending.length) toast({ app: 'Windows Update', icon: 'update', title: 'Restart required', text: 'Your device needs to restart to finish installing updates.' });
      }
    },
  };
  async function renamePc() {
    const n = await promptBox({ title: 'Rename your PC', label: 'You can use a combination of letters, hyphens, and numbers (max 15 characters).', value: ST.pendingHostname || ST.hostname, parent: win });
    if (!n) return;
    try { await adminDo(() => setPendingHostname(n), win); const r = await msgBox({ title: 'Rename your PC', text: 'Restart now?\nYour PC will be renamed after it restarts.', parent: win, buttons: ['Restart now', 'Restart later'] }); if (r === 'Restart now') powerAction('restart'); else draw(); }
    catch (e) { errBox(e.message, win, 'Rename your PC'); }
  }
  function editIp() {
    dialogWin({ title: 'Edit IP settings', parent: win, w: 430, h: 470, build(dw, done) {
      const mode = selectEl([['dhcp', 'Automatic (DHCP)'], ['manual', 'Manual']], ST.net.dhcp ? 'dhcp' : 'manual');
      const m = ST.net.manual || { ip: ST.net.ip, mask: ST.net.mask, gw: ST.net.gw, dns: ST.net.dns };
      const f = { ip: h('input', { value: m.ip || '' }), pre: h('input', { value: String(maskBits(m.mask || '255.255.255.0')) }), gw: h('input', { value: m.gw || '' }), d1: h('input', { value: (m.dns || [])[0] || '' }), d2: h('input', { value: (m.dns || [])[1] || '' }) };
      const box = h('div', { class: 'form' }, 'IP address', f.ip, 'Subnet prefix length', f.pre, 'Gateway', f.gw, 'Preferred DNS', f.d1, 'Alternate DNS', f.d2);
      const sync = () => { box.style.display = mode.value === 'manual' ? '' : 'none'; };
      mode.addEventListener('change', sync); sync();
      const save = async () => {
        try {
          const o = mode.value === 'dhcp' ? { dhcp: true } : { ip: f.ip.value.trim(), mask: bitsMask(clamp(+f.pre.value || 24, 1, 32)), gw: f.gw.value.trim(), dns: [f.d1.value.trim(), f.d2.value.trim()] };
          if (await adminDo(() => { setIpConfig(o); return true; }, dw)) { done(1); draw(); }
        } catch (e) { errBox(e.message, dw, 'Edit IP settings'); }
      };
      dw.body.appendChild(h('div', { class: 'dlg' }, h('div', null, 'Edit IP settings'), mode, box, h('div', { class: 'small muted' }, 'Example (this network): IP 192.168.1.150, prefix 24, gateway 192.168.1.1, DNS 192.168.1.1. Try a wrong gateway and then ping google.com!'), h('div', { style: { flex: 1 } }), h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: save }, 'Save'), h('button', { class: 'btn', onclick: () => done(null) }, 'Cancel'))));
    } });
  }
  function editDns() {
    dialogWin({ title: 'Edit DNS settings', parent: win, w: 420, h: 330, build(dw, done) {
      const mode = selectEl([['auto', 'Automatic (DHCP)'], ['manual', 'Manual']], ST.net.dnsManual ? 'manual' : 'auto');
      const d1 = h('input', { value: ST.net.dns[0] || '' }), d2 = h('input', { value: ST.net.dns[1] || '' });
      const box = h('div', { class: 'form' }, 'Preferred DNS', d1, 'Alternate DNS', d2);
      const sync = () => { box.style.display = mode.value === 'manual' ? '' : 'none'; }; mode.addEventListener('change', sync); sync();
      const save = async () => {
        const list = mode.value === 'manual' ? [d1.value.trim(), d2.value.trim()].filter(Boolean) : null;
        if (list && list.some(x => !isIp(x))) return errBox('The DNS server address you entered is not valid.', dw);
        if (await adminDo(() => { ST.net.dnsManual = list; setDnsServers(list || (ST.net.dhcp ? [ROUTER] : ST.net.dns)); return true; }, dw)) { done(1); draw(); }
      };
      dw.body.appendChild(h('div', { class: 'dlg' }, mode, box, h('div', { class: 'small muted' }, 'Public DNS servers you can try: 8.8.8.8, 1.1.1.1, 9.9.9.9'), h('div', { style: { flex: 1 } }), h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: save }, 'Save'), h('button', { class: 'btn', onclick: () => done(null) }, 'Cancel'))));
    } });
  }
  win.on('cfg', () => { if (!$('input:focus, select:focus', main)) draw(); });
  win.on('net', draw); win.on('updates', () => { if (page.startsWith('update')) draw(); }); win.on('users', () => { if (page.startsWith('accounts')) draw(); }); win.on('usb', () => { if (page.startsWith('devices')) draw(); }); win.on('programs', () => { if (page.startsWith('apps')) draw(); }); win.on('devices', () => { if (page.startsWith('network')) draw(); });
  win.nav(c.args || 'system');
  return win;
}
async function uninstallUI(p, parent) {
  const ok = await confirmBox(`This app and its related info will be uninstalled.\n\n${p.name}`, parent, 'Uninstall', 'Uninstall', 'Cancel');
  if (!ok) return;
  const go = t => uninstallProgram(p.id, t);
  try { if (p.user) go(curToken()); else await adminDo(go, parent); } catch (e) { errBox(e.message, parent, 'Uninstall'); }
}
function addUserDlg(parent) {
  dialogWin({ title: 'Create a user for this PC', parent, w: 460, h: 380, build(win, done) {
    const n = h('input', { placeholder: 'User name' }), a = h('input', { type: 'password', placeholder: 'Enter password' }), b = h('input', { type: 'password', placeholder: 'Re-enter password' }), adm = h('input', { type: 'checkbox' });
    const ok = async () => {
      if (a.value !== b.value) return errBox('The passwords don\'t match.', win, 'Create a user');
      try { const r = await adminDo(t => createUser({ name: n.value.trim(), pw: a.value, admin: adm.checked }, t), win); if (r) done(1); }
      catch (e) { errBox(e.message, win, 'Create a user'); }
    };
    win.body.appendChild(h('div', { class: 'dlg' }, h('div', { style: { fontSize: '18px' } }, 'Who\'s going to use this PC?'), n, h('div', null, 'Make it secure.'), a, b, h('label', { class: 'ck' }, adm, 'Make this an administrator account'),
      h('div', { class: 'small muted' }, 'The new account appears on the sign-in screen. When it signs in the first time Windows creates its profile folder (C:\\Users\\name) and a new SID.'),
      h('div', { style: { flex: 1 } }), h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: ok }, 'Next'), h('button', { class: 'btn', onclick: () => done(null) }, 'Cancel'))));
    setTimeout(() => n.focus(), 40);
  } });
}
function accountTypeDlg(u, parent) {
  dialogWin({ title: 'Change account type', parent, w: 380, h: 240, build(win, done) {
    const s = selectEl([['admin', 'Administrator'], ['std', 'Standard User']], isAdmin(u.name) ? 'admin' : 'std');
    win.body.appendChild(h('div', { class: 'dlg' }, h('div', { class: 'row' }, icon('userico'), h('b', null, u.name)), 'Account type', s, h('div', { style: { flex: 1 } }),
      h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: async () => { try { await adminDo(t => setAccountType(u.name, s.value === 'admin', t), win); done(1); } catch (e) { errBox(e.message, win); } } }, 'OK'), h('button', { class: 'btn', onclick: () => done(null) }, 'Cancel'))));
  } });
}
async function removeUserDlg(u, parent) {
  const r = await msgBox({ title: 'Delete account and data?', parent, icon: 'warn', text: `Deleting ${u.name}'s account will remove this user's data from this PC, including items on their desktop, downloads, documents, photos, music, and other files.`, buttons: ['Delete account and data', 'Cancel'] });
  if (r !== 'Delete account and data') return;
  try {
    await adminDo(t => { deleteUser(u.name, t); const users = ST.fs.c.users; if (users.c[lc(u.name)]) { delete users.c[lc(u.name)]; fsChanged(); } }, parent);
  } catch (e) { errBox(e.message, parent); }
}
function changeOwnPw(parent) {
  const u = userByName(RT.session.user);
  if (u.fixed) return infoBox('The password of Master is fixed (1234) in Windows Lab and can\'t be changed.\nSign in with another account to try changing a password.', parent, 'Change your password');
  dialogWin({ title: 'Change your password', parent, w: 400, h: 290, build(win, done) {
    const cur = h('input', { type: 'password' }), a = h('input', { type: 'password' }), b = h('input', { type: 'password' });
    const ok = () => {
      if (cur.value !== u.pw) return errBox('Your current password is incorrect.', win);
      if (a.value !== b.value) return errBox('The passwords don\'t match.', win);
      try { setPassword(u.name, a.value, curToken(), true); done(1); infoBox('Your password has been changed.', parent); } catch (e) { errBox(e.message, win); }
    };
    win.body.appendChild(h('div', { class: 'dlg' }, h('div', { class: 'form' }, 'Current password', cur, 'New password', a, 'Confirm password', b), h('div', { style: { flex: 1 } }), h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: ok }, 'Next'), h('button', { class: 'btn', onclick: () => done(null) }, 'Cancel'))));
  } });
}
