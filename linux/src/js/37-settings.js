// ---------- GNOME Settings ----------
function openSettingsWin(c) {
  const win = openWin({ title: 'Settings', icon: 'settings', app: 'settings', proc: c.pid, w: 800, h: 540, minW: 520, minH: 360 });
  let page = c.page || 'network';
  const side = h('div', { class: 'gset-side' }), main = h('div', { class: 'gset-main' });
  win.body.appendChild(h('div', { class: 'gset' }, side, makeSplitter(side, { min: 130, max: 340, def: 200 }), main));

  const pages = [
    ['display', 'Displays', 'display'],
    ['network', 'Network', 'net'],
    ['sharing', 'Sharing (SSH & SMB)', 'ssh'],
    ['users', 'Users', 'users'],
    ['privacy', 'Privacy & Screen Lock', 'lock'],
    ['datetime', 'Date & Time', 'clock'],
    ['about', 'System / About', 'ubuntu'],
  ];

  function draw() {
    clear(side);
    for (const [id, lbl, ic] of pages) {
      side.appendChild(h('div', { class: 'si' + (page === id ? ' on' : ''), onclick: () => { page = id; draw(); } }, icon(ic), lbl));
    }
    clear(main);
    if (page === 'display') renderDisplay();
    else if (page === 'network') renderNetwork();
    else if (page === 'sharing') renderSharing();
    else if (page === 'users') renderUsers();
    else if (page === 'privacy') renderPrivacy();
    else if (page === 'datetime') renderDateTime();
    else renderAbout();
  }

  function renderDisplay() {
    const curScale = uiScale();
    const scaleVals = DISPLAY_SCALES.map(x => Number(x[0]));
    const applyScale = val => {
      ST.cfg.scale = val;
      saveState();
      applyDisplayScale();
      renderDesktopIcons();
      draw();
    };
    const stepScale = dir => {
      const i = scaleVals.reduce((b, v, idx) => Math.abs(v - curScale) < Math.abs(scaleVals[b] - curScale) ? idx : b, 0);
      applyScale(scaleVals[clamp(i + dir, 0, scaleVals.length - 1)]);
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
      h('h2', null, 'Displays'),
      h('div', { class: 'scard' },
        h('div', { class: 'scard-row' },
          h('div', { class: 'lbl' }, h('b', null, 'Scale'), h('small', null, 'Scale the Ubuntu desktop inside the browser without browser zoom')),
          h('div', { class: 'row' },
            h('button', { class: 'btn sm', disabled: curScale <= scaleVals[0], onclick: () => stepScale(-1) }, '−'),
            selectEl(DISPLAY_SCALES, String(curScale), v => applyScale(Number(v))),
            h('button', { class: 'btn sm', disabled: curScale >= scaleVals[scaleVals.length - 1], onclick: () => stepScale(1) }, '+'))),
        h('div', { class: 'scard-row' },
          h('div', { class: 'lbl' }, h('b', null, 'Scaled Viewport'), h('small', null, `${Math.round(screenW())} × ${Math.round(screenH())} px (${Math.round(curScale * 100)}%)`)),
          curScale !== 1 ? h('button', { class: 'btn sm', onclick: () => applyScale(1) }, 'Reset 100%') : h('span', { class: 'muted small' }, 'Native 100%'))),
      h('div', { class: 'scard' },
        h('div', { class: 'scard-row' },
          h('div', { class: 'lbl' }, h('b', null, 'Terminal Font Size'), h('small', null, `Default GNOME Terminal size (${tfz}px). Also adjustable via − / + in the Terminal titlebar.`)),
          h('div', { class: 'row' },
            h('button', { class: 'btn sm', disabled: tfz <= TERM_FONT_MIN, onclick: () => setTfz(tfz - TERM_FONT_STEP) }, '−'),
            h('span', { class: 'mono', style: { minWidth: '42px', textAlign: 'center' } }, tfz + 'px'),
            h('button', { class: 'btn sm', disabled: tfz >= TERM_FONT_MAX, onclick: () => setTfz(tfz + TERM_FONT_STEP) }, '+')))));
  }

  function renderNetwork() {
    const n = netIf();
    const dhcpSel = selectEl([['dhcp', 'Automatic (DHCP)'], ['manual', 'Manual (Static IPv4)']], n.dhcp ? 'dhcp' : 'manual', () => toggleManual());
    const ipInp = h('input', { value: ST.net.ip });
    const maskInp = h('input', { value: ST.net.mask });
    const gwInp = h('input', { value: ST.net.gw });
    const dnsInp = h('input', { value: (ST.net.dns || []).join(', ') });
    const manualCard = h('div', { class: 'scard' },
      h('div', { class: 'scard-row' }, h('div', { class: 'lbl' }, h('b', null, 'IPv4 Address')), ipInp),
      h('div', { class: 'scard-row' }, h('div', { class: 'lbl' }, h('b', null, 'Netmask')), maskInp),
      h('div', { class: 'scard-row' }, h('div', { class: 'lbl' }, h('b', null, 'Gateway')), gwInp),
      h('div', { class: 'scard-row' }, h('div', { class: 'lbl' }, h('b', null, 'DNS Servers')), dnsInp));
    const toggleManual = () => { const m = dhcpSel.value === 'manual'; [ipInp, maskInp, gwInp, dnsInp].forEach(x => x.disabled = !m); };
    toggleManual();
    main.append(
      h('h2', null, 'Network'),
      h('div', { class: 'scard' },
        h('div', { class: 'scard-row' }, h('div', { class: 'lbl' }, h('b', null, `Wired (${HW.nic})`), h('small', null, `MAC ${HW.mac} · ${netStatus() === 'ok' ? 'Connected' : 'Disconnected'}`)), h('span', { class: 'mono' }, n.hasIp ? `${n.ip}/${maskBits(n.mask)}` : 'No IP')),
        h('div', { class: 'scard-row' }, h('div', { class: 'lbl' }, h('b', null, 'IPv4 Method'), h('small', null, 'Writes /etc/netplan/01-netcfg.yaml')), dhcpSel)),
      manualCard,
      h('button', { class: 'btn primary', onclick: () => {
        try {
          setNetConfig({ dhcp: dhcpSel.value === 'dhcp', ip: ipInp.value.trim(), mask: maskInp.value.trim(), gw: gwInp.value.trim(), dns: dnsInp.value.split(',').map(x => x.trim()).filter(Boolean) });
          infoBox('Network configuration applied.', win, 'Network'); draw();
        } catch (e) { errBox(e.message, win, 'Network'); }
      } }, 'Apply'));
  }

  function renderSharing() {
    const sshOn = RT.svc.ssh === 'active';
    const sshCfg = getSshConfig();
    const smbOn = RT.svc.smbd === 'active';
    main.append(
      h('h2', null, 'Sharing'),
      h('div', { class: 'scard' },
        h('div', { class: 'scard-row' },
          h('div', { class: 'lbl' }, h('b', null, 'Remote Login (OpenSSH Server)'), h('small', null, `Port ${sshCfg.port} · PasswordAuth: ${sshCfg.passwordAuth ? 'yes' : 'no'} · PermitRootLogin: ${sshCfg.permitRoot}`)),
          toggleBtn(sshOn, async v => {
            await withRoot(tok => v ? svcStart('ssh', tok) : svcStop('ssh', tok), win, 'Toggle OpenSSH Server');
            draw();
          })),
        h('div', { class: 'scard-row' },
          h('div', { class: 'lbl' }, h('b', null, 'File Sharing (Samba smbd)'), h('small', null, 'Config file: /etc/samba/smb.conf')),
          toggleBtn(smbOn, async v => {
            await withRoot(tok => v ? svcStart('smbd', tok) : svcStop('smbd', tok), win, 'Toggle Samba File Sharing');
            draw();
          }))),
      h('div', { class: 'small muted' }, 'Tip: Incoming SSH from Student Laptop (192.168.1.50) also requires UFW to allow port 22/tcp (open Firewall / GUFW or run "sudo ufw allow ssh").'));
  }

  function renderUsers() {
    const users = signInUsers();
    main.append(
      h('h2', null, 'Users'),
      h('div', { class: 'scard' },
        users.map(u => h('div', { class: 'scard-row' },
          h('div', { class: 'lbl' },
            h('b', null, u.name + (u.fixed ? ' (Lab Account)' : '')),
            h('small', null, `UID ${u.uid} · ${isSudoer(u.name) ? 'Administrator (sudo)' : 'Standard User'}${lockRemaining(u) ? ' · LOCKED' : ''}`)),
          h('div', { class: 'row' },
            lockRemaining(u) ? h('button', { class: 'btn sm', onclick: async () => { await withRoot(tok => unlockFaillock(u.name, tok), win, `Unlock ${u.name}`); draw(); } }, 'Unlock') : null,
            !u.fixed ? h('button', { class: 'btn sm', onclick: async () => {
              const np = await promptBox({ title: 'Change Password', label: `New password for ${u.name}:`, password: true, parent: win });
              if (np != null) await withRoot(tok => setPassword(u.name, np, tok), win, `Change password for ${u.name}`);
              draw();
            } }, 'Password') : null,
            !u.fixed ? h('button', { class: 'btn sm danger', onclick: async () => {
              if (await confirmBox(`Delete user ${u.name} and home directory?`, win)) await withRoot(tok => deleteUser(u.name, tok, true), win, `Delete user ${u.name}`);
              draw();
            } }, 'Remove') : null)))),
      h('button', { class: 'btn primary', onclick: async () => {
        const name = await promptBox({ title: 'Add User', label: 'Username (lowercase, e.g. analyst):', parent: win });
        if (!name) return;
        const pw = await promptBox({ title: 'Add User', label: `Password for ${name}:`, password: true, parent: win });
        if (pw == null) return;
        const adm = await confirmBox(`Grant ${name} sudo administrator privileges?`, win, 'Account Type', 'Administrator (sudo)', 'Standard');
        await withRoot(tok => createUser({ name, pw, sudo: adm, createHome: true }, tok), win, `Create user ${name}`);
        draw();
      } }, '+ Add User...'));
  }

  function renderPrivacy() {
    main.append(
      h('h2', null, 'Privacy & Screen Lock'),
      h('div', { class: 'scard' },
        h('div', { class: 'scard-row' },
          h('div', { class: 'lbl' }, h('b', null, 'Automatic Screen Lock Delay'), h('small', null, 'Locks GNOME session after inactivity')),
          selectEl([['0', 'Never'], ['60', '1 minute'], ['300', '5 minutes'], ['900', '15 minutes']], String(ST.cfg.inactivity || 0), v => { ST.cfg.inactivity = +v; saveState(); })),
        h('div', { class: 'scard-row' },
          h('div', { class: 'lbl' }, h('b', null, 'PAM Faillock Threshold'), h('small', null, 'Lock account temporarily after consecutive failed logins')),
          selectEl([['0', 'Disabled'], ['3', '3 attempts'], ['5', '5 attempts'], ['10', '10 attempts']], String(ST.cfg.pam.deny), async v => {
            await withRoot(() => { ST.cfg.pam.deny = +v; saveState(); }, win, 'Change PAM lockout policy');
            draw();
          }))));
  }

  function renderDateTime() {
    main.append(
      h('h2', null, 'Date & Time'),
      h('div', { class: 'scard' },
        h('div', { class: 'scard-row' },
          h('div', { class: 'lbl' }, h('b', null, 'Time Zone'), h('small', null, fmtDT(Date.now(), 'date'))),
          selectEl(TZS.map(t => [t.id, t.disp]), ST.tz, v => { ST.tz = v; saveState(); renderTopBar(); draw(); }))));
  }

  function renderAbout() {
    main.append(
      h('h2', null, 'System'),
      h('div', { class: 'scard' },
        h('div', { class: 'scard-row' }, h('div', { class: 'lbl' }, h('b', null, 'Device Name')), h('div', { class: 'row' }, h('span', { class: 'mono' }, ST.hostname), h('button', { class: 'btn sm', onclick: async () => {
          const hn = await promptBox({ title: 'Rename Device', label: 'New hostname:', value: ST.hostname, parent: win });
          if (hn) await withRoot(() => { ST.hostname = hn; const hf = getNode('/etc/hostname'); if (hf) hf.text = hn + '\n'; saveState(); }, win, 'Change hostname');
          draw();
        } }, 'Rename'))),
        h('div', { class: 'scard-row' }, h('div', { class: 'lbl' }, h('b', null, 'OS Name')), OS.version),
        h('div', { class: 'scard-row' }, h('div', { class: 'lbl' }, h('b', null, 'Kernel')), OS.kernel + ' (' + OS.arch + ')'),
        h('div', { class: 'scard-row' }, h('div', { class: 'lbl' }, h('b', null, 'Processor')), HW.cpu),
        h('div', { class: 'scard-row' }, h('div', { class: 'lbl' }, h('b', null, 'Memory')), (HW.ramMB / 1024) + '.0 GiB'),
        h('div', { class: 'scard-row' }, h('div', { class: 'lbl' }, h('b', null, 'Disk')), HW.disk)),
      h('div', { class: 'scard' },
        h('div', { class: 'scard-row' },
          h('div', { class: 'lbl' }, h('b', null, 'Recovery — Reset Linux Lab'), h('small', null, 'Erase browser state and restore a clean Ubuntu 24.04 machine')),
          h('button', { class: 'btn danger', onclick: () => resetLab() }, 'Reset Linux Lab'))));
  }

  win.on('users', draw);
  win.on('svc', draw);
  win.on('net', draw);
  draw();
  return win;
}
