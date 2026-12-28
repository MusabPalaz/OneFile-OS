// ---------- GNOME System Monitor ----------
function openSysMon(c) {
  const win = openWin({ title: 'System Monitor', icon: 'sysmon', app: 'sysmon', proc: c.pid, w: 820, h: 520, minW: 520, minH: 340 });
  const cpuHist = Array(40).fill(3), memHist = Array(40).fill(Math.round(procMemKB() / (HW.ramMB * 1024) * 100));
  let showAll = true, filter = '', curTab = 0;

  const t = tabs([
    { label: 'Processes', render(p) {
      const inp = h('input', { placeholder: 'Filter processes...', value: filter, style: { width: '210px' } });
      const allChk = h('input', { type: 'checkbox', checked: showAll });
      const endBtn = h('button', { class: 'btn sm danger', disabled: true }, 'End Process');
      const bar = h('div', { class: 'sysmon-bar' }, inp, h('label', { class: 'row' }, allChk, 'All Processes'), h('div', { class: 'grow' }), endBtn);
      const lv = listView({
        sortKey: 'cpu', sortDir: -1,
        keyOf: r => r.pid,
        iconOf: r => r.kind === 'app' ? 'terminal' : 'bin',
        columns: [
          { key: 'name', label: 'Process Name', w: 190 },
          { key: 'user', label: 'User', w: 95 },
          { key: 'cpu', label: '% CPU', w: 75, align: 'r', fmt: r => r.cpu.toFixed(1) },
          { key: 'pid', label: 'ID', w: 65, align: 'r' },
          { key: 'mem', label: 'Memory', w: 95, align: 'r', fmt: r => fmtKB(r.mem) },
          { key: 'cmd', label: 'Command Line', w: 280 },
        ],
        onSelect: sel => { endBtn.disabled = !sel.length; },
        onContext: (r, e) => {
          contextMenu(e.clientX, e.clientY, [
            { label: 'Properties', icon: 'info', action: () => infoBox(`Process: ${r.name}\nPID: ${r.pid}\nPPID: ${r.ppid}\nUser: ${r.user}\nExecutable: ${r.path}\nCommand: ${r.cmd}\nMemory: ${fmtKB(r.mem)}`, win, r.name) },
            { sep: 1 },
            { label: 'Kill Process (SIGKILL)', icon: 'error', action: () => doKill(r, 9) },
          ]);
        },
      });
      async function doKill(r, sig) {
        if (!r) return;
        const ok = await confirmBox(`End process "${r.name}" (PID ${r.pid})?`, win, 'End Process', 'End Process', 'Cancel');
        if (!ok) return;
        const res = killProc(r.pid, sig, curToken());
        if (!res.ok) await withRoot(tok => killProc(r.pid, sig, tok), win, `Terminate process ${r.name} (PID ${r.pid})`);
        refresh();
      }
      endBtn.addEventListener('click', () => doKill(lv.selected()[0], 15));
      inp.addEventListener('input', () => { filter = lc(inp.value); refresh(); });
      allChk.addEventListener('change', () => { showAll = allChk.checked; refresh(); });

      const refresh = () => {
        if (curTab !== 0) return;
        let list = showAll ? RT.procs : RT.procs.filter(x => x.user === (RT.session && RT.session.user));
        if (filter) list = list.filter(x => lc(x.name + ' ' + x.cmd + ' ' + x.user).includes(filter));
        lv.setRows(list);
      };
      p.append(bar, lv.el);
      win._refreshProcs = refresh;
      refresh();
    } },
    { label: 'Resources', render(p) {
      const cpuLbl = h('span', { class: 'mono' });
      const memLbl = h('span', { class: 'mono' });
      const cpuCv = h('canvas', { width: 700, height: 110 });
      const memCv = h('canvas', { width: 700, height: 110 });
      p.appendChild(h('div', { class: 'res-grid' },
        h('div', { class: 'res-card' }, h('h4', null, h('span', null, `CPU (${HW.logical} threads — ${HW.cpu})`), cpuLbl), cpuCv),
        h('div', { class: 'res-card' }, h('h4', null, h('span', null, `Memory (${HW.ramMB / 1024} GiB RAM)`), memLbl), memCv)));
      const drawChart = (cv, data, color) => {
        const ctx = cv.getContext('2d'), w = cv.width, hh = cv.height;
        ctx.clearRect(0, 0, w, hh);
        ctx.strokeStyle = '#ececec'; ctx.lineWidth = 1;
        for (let y = 25; y < hh; y += 25) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
        ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.beginPath();
        data.forEach((v, i) => { const x = (i / (data.length - 1)) * w, y = hh - clamp(v, 0, 100) / 100 * (hh - 10) - 4; if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); });
        ctx.stroke();
      };
      win._refreshRes = () => {
        if (curTab !== 1) return;
        const cpu = +(RT.cpuTotal || 2.1).toFixed(1);
        const usedMB = Math.round(procMemKB() / 1024) + 1850;
        const memPct = Math.round(usedMB / HW.ramMB * 100);
        cpuLbl.textContent = `${cpu}%`;
        memLbl.textContent = `${(usedMB / 1024).toFixed(1)} GiB (${memPct}%) of 16.0 GiB`;
        drawChart(cpuCv, cpuHist, '#e95420');
        drawChart(memCv, memHist, '#3584e4');
      };
      win._refreshRes();
    } },
    { label: 'File Systems', render(p) {
      const lv = listView({
        columns: [
          { key: 'dev', label: 'Device', w: 140 },
          { key: 'dir', label: 'Directory', w: 150 },
          { key: 'type', label: 'Type', w: 70 },
          { key: 'tot', label: 'Total', w: 90, align: 'r' },
          { key: 'used', label: 'Used', w: 190, fmt: r => h('span', null, h('span', { class: 'fs-bar' }, h('i', { style: { width: r.pct + '%' } })), `${r.usedStr} (${r.pct}%)`) },
        ],
      });
      const used = diskUsed();
      const rows = [
        { dev: '/dev/nvme0n1p2', dir: '/', type: 'ext4', tot: fmtSize(TOTAL_DISK), usedStr: fmtSize(used), pct: Math.round(used / TOTAL_DISK * 100) },
        { dev: '/dev/nvme0n1p1', dir: '/boot/efi', type: 'vfat', tot: '511 MB', usedStr: '6.1 MB', pct: 2 },
      ];
      if (ST.usb.plugged && ST.usb.mounted) {
        const u = treeSize(ST.usb.root);
        rows.push({ dev: USB_DEV.part, dir: usbMountPath(), type: 'vfat', tot: fmtSize(USB_DEV.size), usedStr: fmtSize(u), pct: Math.max(1, Math.round(u / USB_DEV.size * 100)) });
      }
      for (const m of ST.mounts || []) rows.push({ dev: `//${NAS_INFO.ip}/${m.share}`, dir: m.target, type: 'cifs', tot: '2.0 TB', usedStr: '410 GB', pct: 21 });
      lv.setRows(rows);
      p.appendChild(lv.el);
    } },
  ], { onChange: i => { curTab = i; if (win._refreshProcs) win._refreshProcs(); if (win._refreshRes) win._refreshRes(); } });

  win.body.appendChild(h('div', { class: 'sysmon' }, t.el));
  win.on('tick', () => {
    cpuHist.push(RT.cpuTotal || 2); if (cpuHist.length > 40) cpuHist.shift();
    memHist.push(Math.round((procMemKB() / 1024 + 1850) / HW.ramMB * 100)); if (memHist.length > 40) memHist.shift();
    if (win._refreshProcs) win._refreshProcs();
    if (win._refreshRes) win._refreshRes();
  });
  win.on('procs', () => { if (win._refreshProcs) win._refreshProcs(); });
  return win;
}
