// ---------- Student Laptop (student-laptop, 192.168.1.50): External SSH, SFTP/SMB, Port Probe ----------
const LAP = { el: null, body: null, tab: 'ssh', sshSession: null };

function openLaptopWindow(initialTab) {
  if (initialTab) LAP.tab = initialTab;
  if (LAP.el) { LAP.el.classList.remove('hidden'); drawLaptop(); return; }
  const head = h('div', { class: 'lap-head' },
    h('div', { class: 'lap-dots' }, h('i', { class: 'r', title: 'Close', onclick: () => closeLaptopWindow() }), h('i', { class: 'y' }), h('i', { class: 'g' })),
    h('div', { class: 'lap-ttl' }, 'Your own computer', h('span', null, `${LAPTOP.host} · ${LAPTOP.ip}`)));
  const tabsEl = h('div', { class: 'lap-tabs' });
  const body = h('div', { class: 'lap-body' });
  const el = h('div', { class: 'laptop' }, head, tabsEl, body);
  LAP.el = el; LAP.body = body; LAP.tabsEl = tabsEl;
  SH.screen.appendChild(el);

  head.addEventListener('pointerdown', e => {
    if (e.target.tagName === 'I') return;
    const r = el.getBoundingClientRect(), sr = SH.screen.getBoundingClientRect();
    const dx = e.clientX - r.left, dy = e.clientY - r.top;
    el.style.right = 'auto'; el.style.bottom = 'auto';
    el.style.left = (r.left - sr.left) + 'px'; el.style.top = (r.top - sr.top) + 'px';
    const mv = ev => { el.style.left = clamp(ev.clientX - sr.left - dx, 0, sr.width - 100) + 'px'; el.style.top = clamp(ev.clientY - sr.top - dy, 0, sr.height - 40) + 'px'; };
    const up = () => { document.removeEventListener('pointermove', mv); document.removeEventListener('pointerup', up); };
    document.addEventListener('pointermove', mv); document.addEventListener('pointerup', up);
  });
  el.addEventListener('keydown', e => {
    if (LAP.sshSession && LAP.sshSession.term && LAP.tab === 'ssh') LAP.sshSession.term._handleCtrlC(e);
    e.stopPropagation();
  });
  ['pointerdown', 'contextmenu'].forEach(ev => el.addEventListener(ev, e => e.stopPropagation()));
  drawLaptop();
}

function closeLaptopWindow() {
  disconnectLaptopSsh();
  if (LAP.el) { LAP.el.remove(); LAP.el = null; }
}

function disconnectLaptopSsh() {
  if (!LAP.sshSession) return;
  const s = LAP.sshSession;
  if (s.term) { s.term.closed = true; s.term.cancel = true; for (const w of (s.term._wakers || []).splice(0)) w(); }
  RT.sshSessions = (RT.sshSessions || []).filter(x => x !== s);
  addAuthLog('sshd', `Disconnected from user ${s.user} ${s.ip} port ${s.cport}`, { pid: s.pid });
  if (procByPid(s.pid)) killProc(s.pid, 15);
  LAP.sshSession = null;
  bus.emit('ssh'); bus.emit('net');
}

function checkExternalTcp(port) {
  const n = netIf();
  if (!RT.on || !n.hasIp) return { ok: false, reason: 'Network is unreachable (no IP assigned on linuxlab)' };
  if (!sameNet(n.ip, LAPTOP.ip, n.mask)) return { ok: false, reason: `Subnet mismatch (${n.ip} vs ${LAPTOP.ip})` };
  const fw = ufwCheck(LAPTOP.ip, port, 'tcp');
  if (!fw.allowed) return { ok: false, blocked: true, reason: `Connection timed out — blocked by UFW firewall (check /var/log/ufw.log or run "sudo ufw allow ${port}/tcp")` };
  return { ok: true };
}

function drawLaptop() {
  if (!LAP.el) return;
  const tabDefs = [['ssh', 'SSH Client'], ['files', 'SFTP / Shared Folders'], ['probe', 'Port Probe']];
  clear(LAP.tabsEl).append(...tabDefs.map(([id, lbl]) => h('div', { class: 'lap-tab' + (LAP.tab === id ? ' on' : ''), onclick: () => { LAP.tab = id; drawLaptop(); } }, lbl)));
  const b = clear(LAP.body);

  if (LAP.tab === 'ssh') {
    if (LAP.sshSession) {
      const s = LAP.sshSession;
      const bar = h('div', { class: 'row' },
        h('span', { class: 'small mono grow' }, `Connected: ssh ${s.user}@${ST.net.ip} -p ${s.port} (${s.method})`),
        h('button', { class: 'btn sm danger', onclick: () => { disconnectLaptopSsh(); drawLaptop(); } }, 'Disconnect'));
      const termWrap = h('div', { style: { flex: 1, display: 'flex', minHeight: 0, borderRadius: '8px', overflow: 'hidden' } });
      b.append(bar, termWrap);
      if (s.term) { s.term.closed = true; s.term.cancel = true; for (const w of (s.term._wakers || []).splice(0)) w(); }
      s.term = attachTerminalUI(termWrap, {
        user: s.user,
        remote: true,
        tty: s.tty,
        rhost: LAPTOP.ip,
        pid: s.pid,
        banner: `Welcome to ${OS.name} (${OS.kernel} ${OS.arch})\nConnected via SSH (${s.method}) from ${LAPTOP.host} (${LAPTOP.ip})`,
        onExit: () => { disconnectLaptopSsh(); drawLaptop(); },
      });
      return;
    }

    const hostInp = h('input', { value: ST.net.ip || '192.168.1.105', placeholder: '192.168.1.105' });
    const portInp = h('input', { value: '22', style: { width: '70px' } });
    const userInp = h('input', { value: MASTER });
    const pwInp = h('input', { type: 'password', placeholder: 'Password (or leave blank for Pubkey)' });
    const out = h('div', { class: 'lap-out' },
      `Student Laptop Public Key (for ~/.ssh/authorized_keys):\n${LAPTOP.pubKey}\n\nReady to connect to linuxlab...`);

    const connect = () => {
      const targetHost = hostInp.value.trim();
      const port = +(portInp.value.trim() || 22);
      const user = userInp.value.trim() || MASTER;
      const pw = pwInp.value;

      if (targetHost !== ST.net.ip && targetHost !== ST.hostname && targetHost !== ST.hostname + '.lan') {
        out.textContent = `ssh: Could not resolve or reach "${targetHost}".\nStudent Laptop can only connect to linuxlab (${ST.net.ip}).`;
        return;
      }
      const netCheck = checkExternalTcp(port);
      if (!netCheck.ok) { out.textContent = `ssh: connect to host ${targetHost} port ${port}: ${netCheck.reason}`; return; }

      const sshCfg = getSshConfig();
      if (RT.svc.ssh !== 'active' || port !== sshCfg.port) {
        out.textContent = `ssh: connect to host ${targetHost} port ${port}: Connection refused\n(Is sshd running on port ${port}? Check: systemctl status ssh & /etc/ssh/sshd_config)`;
        return;
      }
      if (sshCfg.allowUsers && !sshCfg.allowUsers.includes(user)) {
        addAuthLog('sshd', `User ${user} from ${LAPTOP.ip} not allowed because not listed in AllowUsers`, { prio: 4 });
        out.textContent = `${user}@${targetHost}: Permission denied (AllowUsers policy).`;
        return;
      }
      if (user === 'root' && (sshCfg.permitRoot === 'no' || (sshCfg.permitRoot === 'prohibit-password' && pw))) {
        addAuthLog('sshd', `Failed password for root from ${LAPTOP.ip} port ${randInt(42000, 61000)} ssh2`, { pid: randInt(2000, 4900), prio: 4 });
        out.textContent = `root@${targetHost}: Permission denied (PermitRootLogin=${sshCfg.permitRoot}).`;
        return;
      }

      // Check Pubkey first if password blank or pubkey allowed
      const uObj = userByName(user);
      let method = null;
      if (uObj && sshCfg.pubkeyAuth) {
        const ak = getNode(uObj.home + '/.ssh/authorized_keys');
        if (ak && ak.text && ak.text.includes('student@student-laptop')) method = 'publickey';
      }
      if (!method) {
        if (!sshCfg.passwordAuth) {
          addAuthLog('sshd', `Connection closed by authenticating user ${user} ${LAPTOP.ip} [preauth] (PasswordAuthentication no)`, { prio: 4 });
          out.textContent = `${user}@${targetHost}: Permission denied (publickey).`;
          return;
        }
        const auth = authenticate(user, pw, 'sshd', LAPTOP.ip);
        if (!auth.ok) { out.textContent = `Permission denied: ${auth.msg}\n(Logged to /var/log/auth.log!)`; return; }
        method = 'password';
      }

      const cport = randInt(44000, 62000);
      const sshPid = spawnProc({ name: 'sshd', path: '/usr/sbin/sshd', cmd: `sshd: ${user}@pts/${(RT.sshSessions || []).length + 1}`, user, tty: `pts/${(RT.sshSessions || []).length + 1}`, kind: 'svc', mem: 11200 }).pid;
      addAuthLog('sshd', `Accepted ${method} for ${user} from ${LAPTOP.ip} port ${cport} ssh2`, { pid: sshPid });
      addAuthLog('sshd', `pam_unix(sshd:session): session opened for user ${user}(uid=${userByName(user).uid}) by ${user}(uid=0)`, { pid: sshPid });
      addLoginRecord(true, user, `pts/${(RT.sshSessions || []).length + 1}`, LAPTOP.ip);
      LAP.sshSession = { user, ip: LAPTOP.ip, cport, port, pid: sshPid, tty: `pts/${(RT.sshSessions || []).length + 1}`, start: Date.now(), method };
      RT.sshSessions.push(LAP.sshSession);
      bus.emit('ssh'); bus.emit('net');
      drawLaptop();
    };

    pwInp.addEventListener('keydown', e => { if (e.key === 'Enter') connect(); });
    b.append(
      h('div', { class: 'lap-note' }, 'External client outside linuxlab. Note: By default Ubuntu UFW blocks incoming port 22 until you allow it ("sudo ufw allow ssh" or GUFW).'),
      h('div', { class: 'lap-form' },
        h('div', null, h('label', null, 'Host / IP'), hostInp),
        h('div', null, h('label', null, 'Port'), portInp),
        h('div', null, h('label', null, 'Username'), userInp),
        h('div', null, h('label', null, 'Password'), pwInp),
        h('button', { class: 'btn primary', onclick: connect }, 'Connect SSH')),
      out);
  } else if (LAP.tab === 'files') {
    const pathInp = h('input', { value: `/home/${MASTER}` });
    const userInp = h('input', { value: MASTER });
    const pwInp = h('input', { type: 'password', value: MASTER_PW });
    const out = h('div', { class: 'lap-out' }, 'Enter credentials and click "List SFTP Directory" or "Check SMB Shares".');
    const listSftp = () => {
      const netCheck = checkExternalTcp(22);
      if (!netCheck.ok) { out.textContent = `sftp: ${netCheck.reason}`; return; }
      if (RT.svc.ssh !== 'active') { out.textContent = 'sftp: Connection refused (sshd not active)'; return; }
      const auth = authenticate(userInp.value.trim(), pwInp.value, 'sshd', LAPTOP.ip);
      if (!auth.ok) { out.textContent = `sftp: ${auth.msg}`; return; }
      addAuthLog('sshd', `subsystem request for sftp by user ${auth.user.name} from ${LAPTOP.ip}`);
      try {
        const items = fsList(pathInp.value.trim(), makeToken(auth.user.name, auth.user.uid === 0), true);
        out.textContent = `sftp> ls -l ${pathInp.value.trim()}\n` + items.map(n => `${modeStr(n)}  ${ownerName(n.uid).padEnd(8)} ${String(fileSize(n)).padStart(9)}  ${n.n}`).join('\n');
      } catch (e) { out.textContent = `sftp: ${e.message}`; }
    };
    const checkSmb = () => {
      const netCheck = checkExternalTcp(445);
      if (!netCheck.ok) { out.textContent = `smbclient: ${netCheck.reason}`; return; }
      if (RT.svc.smbd !== 'active') { out.textContent = 'smbclient: Connection refused on port 445 (start smbd in Settings > Sharing or "sudo systemctl start smbd")'; return; }
      const shares = smbShareConfigs();
      out.textContent = `Shares exported by ${ST.hostname} (${ST.net.ip}:445):\n` + shares.map(s => `  //${ST.net.ip}/${s.name} -> ${s.path || '(home)'} [${s.readOnly ? 'RO' : 'RW'}]`).join('\n');
    };
    b.append(
      h('div', { class: 'lap-form' },
        h('div', null, h('label', null, 'Remote Path'), pathInp),
        h('div', null, h('label', null, 'Username'), userInp),
        h('div', null, h('label', null, 'Password'), pwInp)),
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', onclick: listSftp }, 'List SFTP Directory (:22)'),
        h('button', { class: 'btn', onclick: checkSmb }, 'Check Samba Shares (:445)')),
      out);
  } else {
    const out = h('div', { class: 'lap-out' }, 'Click "Run Port Scan" to probe TCP ports on linuxlab (192.168.1.105) from student-laptop (192.168.1.50).\nBlocked ports will generate [UFW BLOCK] entries in /var/log/ufw.log!');
    const runProbe = () => {
      const n = netIf();
      if (!RT.on || !n.hasIp) { out.textContent = `Host ${ST.net.ip} appears down or has no IPv4 address.`; return; }
      const sshPort = getSshConfig().port;
      const ports = [
        [sshPort, 'ssh', RT.svc.ssh === 'active'],
        [80, 'http', RT.svc.apache2 === 'active' || !!RT.httpServers[80]],
        [443, 'https', false],
        [445, 'microsoft-ds', RT.svc.smbd === 'active'],
        [631, 'ipp', false],
        [3306, 'mysql', false],
      ];
      const lines = [`Starting Nmap scan from ${LAPTOP.ip} -> ${n.ip}`, 'PORT      STATE     SERVICE'];
      for (const [port, name, listening] of ports) {
        const fw = ufwCheck(LAPTOP.ip, port, 'tcp');
        const state = !fw.allowed ? 'filtered' : listening ? 'open' : 'closed';
        lines.push(`${(port + '/tcp').padEnd(9)} ${state.padEnd(9)} ${name}`);
      }
      out.textContent = lines.join('\n');
    };
    b.append(
      h('div', { class: 'lap-note' }, 'Simulates an external network probe against linuxlab. Inspect /var/log/ufw.log or GNOME Logs > Firewall afterwards!'),
      h('button', { class: 'btn primary', onclick: runProbe }, 'Run TCP Port Scan (nmap simulation)'),
      out);
  }
}
