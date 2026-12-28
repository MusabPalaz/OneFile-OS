// ---------- GNOME Disks, Security & ClamAV, Ubuntu Software ----------
function openDisks(c) {
  const win = openWin({ title: 'Disks', icon: 'disks', app: 'disks', proc: c.pid, w: 720, h: 430, minW: 480, minH: 300 });
  let sel = 'nvme';
  const side = h('div', { class: 'disks-side' }), main = h('div', { class: 'disks-main' });
  win.body.appendChild(h('div', { class: 'disks-wrap' }, side, makeSplitter(side, { min: 140, max: 360, def: 220 }), main));

  function draw() {
    if (sel === 'usb' && !ST.usb.plugged) sel = 'nvme';
    clear(side).append(
      h('div', { class: 'disks-item' + (sel === 'nvme' ? ' on' : ''), onclick: () => { sel = 'nvme'; draw(); } }, icon('drive'), h('div', null, h('b', null, '500 GB SSD'), h('div', { class: 'small muted' }, HW.diskDev))),
      ST.usb.plugged ? h('div', { class: 'disks-item' + (sel === 'usb' ? ' on' : ''), onclick: () => { sel = 'usb'; draw(); } }, icon('usb'), h('div', null, h('b', null, `32 GB ${USB_DEV.vendor}`), h('div', { class: 'small muted' }, USB_DEV.dev))) : null);

    clear(main);
    if (sel === 'nvme') {
      main.append(
        h('h3', { style: { marginTop: 0 } }, `${HW.disk} (${HW.diskDev})`),
        h('div', { class: 'part-bar' },
          h('div', { class: 'part-seg efi', style: { width: '18%' } }, h('b', null, 'EFI System'), h('span', null, '537 MB · vfat')),
          h('div', { class: 'part-seg', style: { width: '82%' } }, h('b', null, 'Linux Filesystem'), h('span', null, '499 GB · ext4'))),
        h('div', { class: 'kv' },
          'Device:', '/dev/nvme0n1p2',
          'Mount Point:', '/ (ext4 — Read/Write)',
          'Used / Total:', `${fmtSize(diskUsed())} / ${fmtSize(TOTAL_DISK)}`,
          'UUID:', 'a1b2c3d4-0001-4a2b-8c3d-112233445566'));
    } else {
      main.append(
        h('h3', { style: { marginTop: 0 } }, `${USB_DEV.vendor} ${USB_DEV.product} (${USB_DEV.dev})`),
        h('div', { class: 'part-bar' },
          h('div', { class: 'part-seg usb', style: { width: '100%' } }, h('b', null, USB_DEV.label), h('span', null, '32.0 GB · FAT32 (vfat)'))),
        h('div', { class: 'kv' },
          'Device:', USB_DEV.part,
          'Filesystem:', 'vfat (FAT32 — no POSIX ownership/permissions)',
          'Mount Point:', ST.usb.mounted ? usbMountPath() : '(Not mounted)',
          'UUID:', USB_DEV.uuid),
        h('div', { class: 'row', style: { marginTop: '14px' } },
          h('button', { class: 'btn primary', onclick: () => { ST.usb.mounted = !ST.usb.mounted; saveState(); fsChanged(); draw(); } }, ST.usb.mounted ? 'Unmount' : 'Mount'),
          ST.usb.mounted ? h('button', { class: 'btn', onclick: () => launchApp('files', { args: usbMountPath() }) }, 'Open in Files') : null,
          h('button', { class: 'btn', onclick: () => { usbUnplug(true); draw(); } }, 'Power Off / Eject')));
    }
  }
  win.on('usb', draw);
  draw();
  return win;
}

function openSecurityApp(c) {
  const win = openWin({ title: 'Security & ClamAV', icon: 'shield', app: 'security', proc: c.pid, w: 760, h: 520, minW: 500, minH: 340 });
  const t = tabs([
    { label: 'ClamAV Antivirus', render(p) {
      const wrap = h('div', { style: { padding: '18px', display: 'flex', flexDirection: 'column', gap: '14px' } });
      p.appendChild(wrap);
      const draw = () => {
        const av = ST.cfg.av;
        clear(wrap).append(
          h('div', { class: 'scard' },
            h('div', { class: 'scard-row' },
              h('div', { class: 'lbl' }, h('b', null, 'On-Access Malware Protection (clamonacc)'), h('small', null, 'Automatically quarantines EICAR / known signatures into /var/lib/clamav/quarantine/')),
              toggleBtn(av.onAccess, async v => {
                await withRoot(() => { av.onAccess = v; saveState(); bus.emit('av'); }, win, 'Toggle ClamAV On-Access Protection');
                draw();
              })),
            h('div', { class: 'scard-row' },
              h('div', { class: 'lbl' }, h('b', null, 'Manual Scan (/home)'), h('small', null, `Last scan: ${av.lastScan ? fmtDT(av.lastScan, 'iso_sec') : 'never'}`)),
              h('button', { class: 'btn primary', onclick: () => { const r = clamScanPath('/home', { recursive: true }); infoBox(`Scanned ${r.scanned} files. Infected: ${r.infected}.`, win, 'ClamAV Scan'); draw(); } }, 'Scan /home Now'))),
          h('div', { class: 'small muted' }, 'Tip: Save the standard EICAR test string into a file in ~/Downloads or run "clamscan -r ~" in Terminal.'),
          h('h4', { style: { margin: '4px 0' } }, `Quarantine & Detections (${av.det.length})`),
          !av.det.length ? h('div', { class: 'small muted' }, 'No threats detected.') :
            av.det.slice().reverse().map(d => h('div', { class: 'scard', style: { padding: '12px 14px', marginBottom: '6px' } },
              h('div', { class: 'row' }, icon('warn'), h('b', null, d.sig), h('span', { class: 'small muted' }, `${d.state} · ${fmtDT(d.t, 'iso_sec')}`)),
              h('div', { class: 'mono small', style: { margin: '6px 0' } }, d.path),
              d.state === 'Quarantined' ? h('div', { class: 'row' },
                h('button', { class: 'btn sm', onclick: () => { av.quar = av.quar.filter(q => q.id !== d.id); d.state = 'Removed'; saveState(); draw(); } }, 'Remove'),
                h('button', { class: 'btn sm', onclick: async () => {
                  await withRoot(() => {
                    const q = av.quar.find(x => x.id === d.id);
                    const pw = q && walk(parentPath(q.path));
                    if (pw && pw.node.t === 'd') { pw.node.c[q.node.n] = q.node; av.allowed.push(q.path); }
                    av.quar = av.quar.filter(x => x.id !== d.id); d.state = 'Restored'; saveState(); fsChanged();
                  }, win, 'Restore quarantined file');
                  draw();
                } }, 'Restore')) : null)));
      };
      draw();
      win.on('av', draw);
    } },
    { label: 'Auditd Rules', render(p) {
      const wrap = h('div', { style: { padding: '18px', display: 'flex', flexDirection: 'column', gap: '12px' } });
      p.appendChild(wrap);
      const draw = () => {
        clear(wrap).append(
          h('div', { class: 'row' },
            h('b', null, `auditd status: ${RT.svc.auditd === 'active' ? 'active (running)' : 'inactive'}`),
            h('div', { class: 'grow' }),
            h('button', { class: 'btn sm', onclick: async () => {
              await withRoot(tok => auditAddSyscall('execve', 'exec_log', tok), win, 'Add execve process execution audit rule');
              draw();
            } }, '+ Audit execve (processes)')),
          h('div', { class: 'scard' }, ST.cfg.audit.rules.length
            ? ST.cfg.audit.rules.map(r => h('div', { class: 'scard-row mono small' }, r.type === 'watch' ? `-w ${r.path} -p ${r.perms} -k ${r.key}` : `-a always,exit -F arch=b64 -S ${r.syscall} -k ${r.key}`))
            : h('div', { class: 'scard-row small muted' }, 'No active audit rules.')),
          h('button', { class: 'btn', onclick: () => launchApp('logs', { args: 'audit' }) }, 'Inspect /var/log/audit/audit.log'));
      };
      draw();
      win.on('audit', draw);
    } },
  ]);
  win.body.appendChild(t.el);
  return win;
}

function openSoftwareApp(c) {
  const win = openWin({ title: 'Ubuntu Software', icon: 'software', app: 'software', proc: c.pid, w: 720, h: 480, minW: 480, minH: 320 });
  const wrap = h('div', { style: { padding: '16px', overflow: 'auto', flex: '1' } });
  win.body.appendChild(wrap);
  const draw = () => {
    clear(wrap).append(
      h('h3', { style: { marginTop: 0 } }, 'APT Package Catalog (Ubuntu 24.04 Noble)'),
      h('div', { class: 'scard' }, PKG_CATALOG.map(p => {
        const inst = !!ST.pkgs[p.name];
        return h('div', { class: 'scard-row' },
          h('div', { class: 'lbl' }, h('b', null, `${p.name} (${p.ver})`), h('small', null, p.desc)),
          h('button', { class: 'btn sm ' + (inst ? 'danger' : 'primary'), onclick: async () => {
            await withRoot(tok => inst ? aptRemove(p.name, tok) : aptInstall(p.name, tok), win, `${inst ? 'Remove' : 'Install'} ${p.name}`);
            draw();
          } }, inst ? 'Remove' : 'Install'));
      })));
  };
  win.on('pkgs', draw);
  draw();
  return win;
}
