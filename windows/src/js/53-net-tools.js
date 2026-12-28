// ---------- Windows Lab v2: curl, Invoke-WebRequest/RestMethod, OpenSSH (ssh.exe), PuTTY (putty.exe), pktmon.exe ----------

// ===== 1) curl.exe & PowerShell Invoke-WebRequest / Invoke-RestMethod =====
if (typeof SWITCHES !== 'undefined') {
  for (const s of ['usebasicparsing', 'skipcertificatecheck']) if (!SWITCHES.includes(s)) SWITCHES.push(s);
}

CMDS.curl = (T, a, io) => {
  if (!a.length || sw(a, 'h') || a.includes('--help')) {
    return io.print('Usage: curl [options...] <url>\n -I, --head          Show document info only (HEAD)\n -i, --include       Include protocol response headers in the output\n -v, --verbose       Make the operation more talkative\n -s, --silent        Silent mode\n -X, --request <cmd> Specify request method to use\n -d, --data <data>   HTTP POST data\n -o, --output <file> Write to file instead of stdout');
  }
  let headOnly = false, inclHeaders = false, verbose = false, method = null, outFile = null, url = null;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    if (x === '-I' || x === '--head') headOnly = true;
    else if (x === '-i' || x === '--include') inclHeaders = true;
    else if (x === '-v' || x === '--verbose') verbose = true;
    else if (x === '-s' || x === '--silent' || x === '-L' || x === '--location' || x === '-k') { /* accepted */ }
    else if ((x === '-X' || x === '--request') && a[i + 1]) method = a[++i].toUpperCase();
    else if ((x === '-d' || x === '--data') && a[i + 1]) { i++; if (!method) method = 'POST'; }
    else if ((x === '-H' || x === '--header') && a[i + 1]) { i++; }
    else if ((x === '-o' || x === '--output') && a[i + 1]) outFile = a[++i];
    else if (!x.startsWith('-')) url = x;
  }
  if (!url) return io.print('curl: try \'curl --help\' for more information');
  if (!method) method = headOnly ? 'HEAD' : 'GET';

  const parsed = parseHttpUrl(url);
  if (!parsed) return io.print(`curl: (3) URL rejected: Malformed input to a URL function`);

  const res = simHttpRequest(url, { method, ua: 'curl/8.9.1' });
  if (res.err) {
    const code = res.errCode === 'ERR_NAME_NOT_RESOLVED' || res.errCode === 'ERR_DNS_TIMED_OUT' ? 6 : 7;
    return io.print(`curl: (${code}) ${res.err}`);
  }

  const hdrLines = [
    `HTTP/1.1 ${res.status} ${res.statusText}`,
    `Date: ${new Date().toUTCString()}`,
    `Server: ${res.server || 'Microsoft-IIS/10.0'}`,
    `Content-Type: ${res.contentType || 'text/html; charset=utf-8'}`,
    `Content-Length: ${(res.body || '').length}`,
    'Connection: close',
  ];

  if (verbose) {
    io.print(`*   Trying ${res.ip}:${parsed.port}...`);
    io.print(`* Connected to ${parsed.host} (${res.ip}) port ${parsed.port}`);
    io.print(`> ${method} ${parsed.path}${parsed.query} HTTP/1.1`);
    io.print(`> Host: ${parsed.host}`);
    io.print(`> User-Agent: curl/8.9.1`);
    io.print(`> Accept: */*\n>`);
    for (const hl of hdrLines) io.print(`< ${hl}`);
    io.print('<');
  } else if (headOnly || inclHeaders) {
    io.print(hdrLines.join('\n') + '\n');
  }

  if (headOnly) return;

  if (outFile) {
    try {
      fsWrite(normPath(outFile, T.cwd), res.body || '', T.tok());
    } catch (e) { io.print(`curl: (23) Failure writing output to destination: ${e.message}`); }
    return;
  }
  if (res.body) io.print(res.body.replace(/\r?\n$/, ''));
};

PSC['invoke-webrequest'] = PSC.iwr = PSC.wget = (T, a) => {
  const rawUri = a.get('uri') || a.pos[0];
  if (!rawUri) throw psFail('Cannot validate argument on parameter \'Uri\'. The argument is null or empty.', 'InvalidData', 'ParameterArgumentValidationError,Microsoft.PowerShell.Commands.InvokeWebRequestCommand');
  const uri = String(psVal(rawUri, T));
  const method = String(psVal(a.get('method') || 'GET', T)).toUpperCase();
  const outFile = a.get('outfile');
  const res = simHttpRequest(uri, { method, ua: 'Mozilla/5.0 (Windows NT; Windows NT 10.0; en-US) WindowsPowerShell/5.1' });
  if (res.err) throw psFail(`Unable to connect to the remote server: ${res.err}`, 'InvalidOperation', 'WebCmdletWebResponseException,Microsoft.PowerShell.Commands.InvokeWebRequestCommand');
  if (outFile) {
    try { fsWrite(psResolve(T, outFile), res.body || '', T.tok()); return []; }
    catch (e) { throw psFail(e.message, 'WriteError', 'InvokeWebRequest'); }
  }
  return [PSO('HtmlWebResponseObject', {
    StatusCode: res.status,
    StatusDescription: res.statusText,
    Content: (res.body || '').slice(0, 240) + ((res.body || '').length > 240 ? '...' : ''),
    RawContentLength: (res.body || '').length,
    Headers: `{[Server, ${res.server}], [Content-Type, ${res.contentType}]}`,
  }, ['StatusCode', 'StatusDescription', 'RawContentLength', 'Content'])];
};

PSC['invoke-restmethod'] = PSC.irm = (T, a) => {
  const rawUri = a.get('uri') || a.pos[0];
  if (!rawUri) throw psFail('Cannot validate argument on parameter \'Uri\'.', 'InvalidData', 'InvokeRestMethodCommand');
  const uri = String(psVal(rawUri, T));
  const method = String(psVal(a.get('method') || 'GET', T)).toUpperCase();
  const res = simHttpRequest(uri, { method, ua: 'WindowsPowerShell/5.1' });
  if (res.err) throw psFail(`Unable to connect to the remote server: ${res.err}`, 'InvalidOperation', 'InvokeRestMethodCommand');
  if (/json/i.test(res.contentType || '')) {
    try {
      const obj = JSON.parse(res.body);
      return [PSO('PSCustomObject', obj, Object.keys(obj))];
    } catch (e) {}
  }
  return [res.body || ''];
};

// ===== 2) Remote SSH Host Simulation (Router 192.168.1.1 & NAS 192.168.1.30) =====
function sshCheckTarget(host, port = 22, proto = 'ssh') {
  const isTelnet = lc(proto) === 'telnet' || +port === 23;
  const cmdName = isTelnet ? 'telnet' : 'ssh';
  const resIp = resolveHttpTargetIp(host);
  if (resIp.err) return { err: `${cmdName}: Could not resolve hostname ${host}: No such host is known.` };
  const ip = resIp.ip;
  const n = netIf();
  if (!resIp.loopback) {
    if (!n.up || !n.hasIp) return { err: `${cmdName}: connect to host ${ip} port ${port}: Network is unreachable` };
    const r = reach(ip);
    if (!r.ok && !(ip === ROUTER && sameNet(ip, n.ip, n.mask))) {
      return { err: `${cmdName}: connect to host ${ip} port ${port}: ${r.err === 'unreach' ? 'No route to host' : 'Connection timed out'}` };
    }
  }
  const pNum = +port;
  if (pNum !== 22 && pNum !== 23) return { err: `${cmdName}: connect to host ${ip} port ${port}: Connection refused` };
  if (ip === ROUTER) {
    if ((isTelnet || pNum === 23) && routerCfg().telnetEnabled === false) {
      return { err: `telnet: connect to host ${ip} port ${port}: Connection refused (Telnet disabled on gateway)` };
    }
    return { kind: 'router', ip, hostLabel: 'router', banner: 'WinLab-RouterOS v3.14.2 (Linux 5.15.148 armv7l)', proto: isTelnet || pNum === 23 ? 'telnet' : 'ssh' };
  }
  if (ip === '192.168.1.30') {
    return { kind: 'nas', ip, hostLabel: 'nas', banner: 'Synology DiskStation DSM 7.2 (GNU/Linux 4.4.302+ x86_64)', proto: isTelnet || pNum === 23 ? 'telnet' : 'ssh' };
  }
  return { err: `${cmdName}: connect to host ${ip} port ${port}: Connection refused` };
}

function sshCheckAuth(kind, user, pw) {
  if (kind === 'router') {
    const rc = routerCfg();
    return user === rc.adminUser && pw === rc.adminPw;
  }
  if (kind === 'nas') {
    return (user === 'nasadmin' || user === 'admin' || user === 'root') && (pw === 'nasadmin' || pw === '1234' || pw === 'admin');
  }
  return false;
}

function sshExecCommand(sess, rawLine) {
  const line = String(rawLine || '').trim();
  if (!line) return '';
  const parts = line.split(/\s+/);
  const cmd = lc(parts[0]);
  if (cmd === 'exit' || cmd === 'logout' || cmd === 'quit') return '__EXIT__';
  if (cmd === 'clear') return '__CLEAR__';

  if (sess.kind === 'router') {
    const rc = routerCfg();
    const sub = lc(parts.slice(1).join(' '));
    if (cmd === 'help' || cmd === '?') {
      return [
        'WinLab-RouterOS CLI commands:',
        '  show status          Display WAN/LAN & system summary',
        '  show ip interface    Display router network interfaces',
        '  show ip route        Display IPv4 routing table',
        '  show arp             Display router ARP table',
        '  show dhcp leases     Display active DHCP leases',
        '  show nat             Display Port Forwarding (NAT) rules',
        '  dhcp enable|disable  Enable or disable LAN DHCP server',
        '  ping <ip>            Send ICMP echo from router',
        '  uname -a | uptime | whoami | exit',
      ].join('\n');
    }
    if (cmd === 'whoami') return sess.user;
    if (cmd === 'uname') return 'Linux router.lan 5.15.148-winlab #1 SMP armv7l GNU/Linux';
    if (cmd === 'uptime') return ' 01:42:18 up 41 days, 6:14,  1 user,  load average: 0.04, 0.03, 0.01';
    if (cmd === 'show' && sub === 'status') {
      return `Model       : WL-AX3000 Enterprise Gateway\nLAN IP      : ${ROUTER}/24\nWAN IP      : ${rc.wanIp}/24 (GW ${rc.wanGw})\nDHCP Server : ${rc.dhcpEnabled ? 'Enabled' : 'Disabled'} (${rc.dhcpStart} - ${rc.dhcpEnd})\nICMP Ping   : ${rc.icmpPing !== false ? 'Enabled' : 'Disabled'}`;
    }
    if (cmd === 'show' && sub.startsWith('ip int')) {
      return `Interface    IP-Address       Mask             Status    Protocol\nbr-lan       ${ROUTER.padEnd(17)}255.255.255.0    up        up\neth0 (wan)   ${rc.wanIp.padEnd(17)}${rc.wanMask.padEnd(17)}up        up\nlo           127.0.0.1        255.0.0.0        up        up`;
    }
    if (cmd === 'show' && sub.startsWith('ip route')) {
      return `Codes: C - connected, S - static\nS*   0.0.0.0/0 [1/0] via ${rc.wanGw}, eth0\nC    100.64.0.0/24 is directly connected, eth0\nC    192.168.1.0/24 is directly connected, br-lan`;
    }
    if (cmd === 'show' && sub === 'arp') {
      const n = netIf();
      const list = [
        n.up && n.hasIp && sameNet(n.ip, ROUTER, '255.255.255.0') ? `${n.ip.padEnd(16)} ${HW.mac.toLowerCase()}   br-lan   (${ST.hostname})` : null,
        `192.168.1.20     ${LAN['192.168.1.20'].mac}   br-lan   (printer.lan)`,
        `192.168.1.30     ${LAN['192.168.1.30'].mac}   br-lan   (nas.lan)`,
        `192.168.1.42     ${LAN['192.168.1.42'].mac}   br-lan   (phone.lan)`,
        `192.168.1.50     ${LAN['192.168.1.50'].mac}   br-lan   (student-laptop.lan)`,
      ].filter(Boolean);
      return 'IP Address       HW Address          Interface\n' + list.join('\n');
    }
    if (cmd === 'show' && sub.startsWith('dhcp')) {
      const n = netIf();
      return `DHCP Server: ${rc.dhcpEnabled ? 'ENABLED' : 'DISABLED'} | Pool: ${rc.dhcpStart} - ${rc.dhcpEnd}\nLease IP         MAC Address         Hostname\n` +
        (n.up && n.hasIp && ST.net.dhcp ? `${n.ip.padEnd(16)} ${HW.mac.toLowerCase()}   ${ST.hostname}\n` : '') +
        `192.168.1.42     6a-3f-11-c2-90-dd   phone\n192.168.1.50     3c-22-fb-8a-41-6e   STUDENT-LAPTOP`;
    }
    if (cmd === 'show' && sub === 'nat') {
      if (!(rc.portFwd || []).length) return 'No NAT port forwarding rules configured.';
      return 'Proto  ExtPort  Internal Target       State    Name\n' + rc.portFwd.map(r => `${r.proto.padEnd(6)} ${String(r.extPort).padEnd(8)} ${(r.intIp + ':' + r.intPort).padEnd(21)} ${(r.enabled ? 'ACTIVE' : 'OFF').padEnd(8)} ${r.name}`).join('\n');
    }
    if (cmd === 'dhcp' && (parts[1] === 'enable' || parts[1] === 'disable')) {
      rc.dhcpEnabled = parts[1] === 'enable';
      saveState();
      return `DHCP server ${rc.dhcpEnabled ? 'enabled' : 'disabled'}.`;
    }
    if (cmd === 'ping') {
      const t = parts[1];
      if (!t) return 'Usage: ping <ip>';
      return `PING ${t} (${t}): 56 data bytes\n64 bytes from ${t}: seq=0 ttl=64 time=1.2 ms\n--- ${t} ping statistics ---\n1 packets transmitted, 1 packets received, 0% packet loss`;
    }
    return `-ash: ${parts[0]}: command not found (type 'help' for router commands)`;
  }

  // NAS Linux shell (192.168.1.30)
  sess.cwd = sess.cwd || '/volume1';
  if (cmd === 'help') {
    return 'NAS Linux commands: ls, cd, pwd, cat, df -h, uname -a, ip a, smbstatus, ps aux, netstat -tulpn, whoami, id, exit';
  }
  if (cmd === 'pwd') return sess.cwd;
  if (cmd === 'whoami') return sess.user;
  if (cmd === 'id') return `uid=1024(${sess.user}) gid=100(users) groups=100(users),101(administrators)`;
  if (cmd === 'uname') return 'Linux nas.lan 4.4.302+ #69057 SMP x86_64 GNU/Linux synology_geminilake_ds920+';
  if (cmd === 'uptime') return ' 01:42:55 up 41 days, 6:18,  1 user,  load average: 0.12, 0.08, 0.05';
  if (cmd === 'df') return 'Filesystem      Size  Used Avail Use% Mounted on\n/dev/md0        2.3G  1.4G  812M  64% /\n/dev/vg1/vol1   3.6T  1.8T  1.8T  50% /volume1';
  if (cmd === 'ip' || cmd === 'ifconfig') return 'eth0: inet 192.168.1.30/24 brd 192.168.1.255 scope global eth0\n      ether 00:11:32:a8:5e:0c txqueuelen 1000 (Ethernet)';
  if (cmd === 'smbstatus') return 'Samba version 4.15.13-Synology\nPID     Username     Group        Machine                                   Protocol Version\n------------------------------------------------------------------------------------------\n18422   guest        users        192.168.1.105 (ipv4:192.168.1.105:49870)  SMB3_11\n\nService      pid     Machine       Connected at\nPublic       18422   192.168.1.105 Wed Nov 25 01:10:00 2026';
  if (cmd === 'ps') return 'USER       PID %CPU %MEM COMMAND\nroot         1  0.0  0.1 /sbin/init\nroot       942  0.0  0.2 /usr/sbin/sshd -D\nroot      1410  0.1  0.8 /usr/sbin/smbd -F\nhttp      1890  0.0  0.4 nginx: master process';
  if (cmd === 'netstat') return 'Active Internet connections (only servers)\nProto Local Address   Foreign Address State   PID/Program name\ntcp   0.0.0.0:22      0.0.0.0:*       LISTEN  942/sshd\ntcp   0.0.0.0:80      0.0.0.0:*       LISTEN  1890/nginx\ntcp   0.0.0.0:445     0.0.0.0:*       LISTEN  1410/smbd\ntcp   0.0.0.0:5000    0.0.0.0:*       LISTEN  1890/nginx';
  if (cmd === 'cd') {
    const arg = parts[1] || '/volume1';
    if (arg === '..') sess.cwd = sess.cwd.split('/').slice(0, -1).join('/') || '/';
    else if (arg.startsWith('/')) sess.cwd = arg;
    else sess.cwd = (sess.cwd === '/' ? '' : sess.cwd) + '/' + arg;
    return '';
  }
  if (cmd === 'ls') {
    const p = parts.find(x => !x.startsWith('-')) || sess.cwd;
    if (p === '/') return 'bin  etc  home  lib  proc  root  sbin  tmp  usr  var  volume1';
    if (p === '/etc') return 'exports  fstab  group  hostname  hosts  passwd  samba  ssh';
    if (p === '/volume1') return 'Backup  IT$  Public';
    if (/Public/i.test(p)) return 'IT-Onboarding.txt  Network-Diagram.pdf  Tools';
    if (/Backup/i.test(p)) return 'config-2024-10.zip  workstation-backup.zip';
    return 'README.txt';
  }
  if (cmd === 'cat') {
    const f = parts[1] || '';
    if (f.includes('smb.conf')) return '[global]\n   workgroup = WORKGROUP\n   server string = WinLab NAS\n[Public]\n   path = /volume1/Public\n   guest ok = yes\n[Backup]\n   path = /volume1/Backup\n   valid users = @users\n[IT$]\n   path = /volume1/IT\n   browseable = no';
    if (f.includes('passwd')) return 'root:x:0:0:root:/root:/bin/ash\nnasadmin:x:1024:100:NAS Administrator:/var/services/homes/nasadmin:/bin/sh';
    return `cat: ${f || '(none)'}: No such file or directory`;
  }
  return `-sh: ${parts[0]}: not found (type 'help' for NAS shell commands)`;
}

CMDS.ssh = (T, a, io) => {
  if (!a.length || sw(a, 'h')) {
    return io.print('usage: ssh [-p port] [-l login_name] [user@]hostname [command]');
  }
  let port = 22, loginUser = null, target = null;
  const remCmd = [];
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    if (x === '-p' && a[i + 1]) port = +a[++i];
    else if (x === '-l' && a[i + 1]) loginUser = a[++i];
    else if (x.startsWith('-') && !target) { /* ignore flags like -v/-o */ }
    else if (!target) target = x;
    else remCmd.push(x);
  }
  if (!target) return io.print('usage: ssh [-p port] [user@]hostname [command]');
  let user = loginUser || T.user.toLowerCase();
  let host = target;
  if (target.includes('@')) { const idx = target.indexOf('@'); user = target.slice(0, idx); host = target.slice(idx + 1); }

  const chk = sshCheckTarget(host, port);
  if (chk.err) return io.print(chk.err);

  const srcIp = netIf().ip || '127.0.0.1';
  const sp = randInt(50000, 64999);
  const cBan = 'SSH-2.0-OpenSSH_for_Windows_9.5';
  const sBan = 'SSH-2.0-OpenSSH_9.2p1';
  pktTcpFlow(srcIp, sp, chk.ip, port, 'SSHv2', `Client: Protocol (${cBan})`, `Server: Protocol (${sBan}) [${chk.hostLabel}]`, 46, 360, `${cBan}\r\n`, `${sBan}\r\n[KEX: curve25519-sha256 | Cipher: chacha20-poly1305]`);

  T.ssh = {
    prevMode: T.mode,
    kind: chk.kind,
    ip: chk.ip,
    srcIp,
    srcPort: sp,
    port,
    hostLabel: chk.hostLabel,
    banner: chk.banner,
    user,
    tries: 0,
    oneShot: remCmd.length ? remCmd.join(' ') : null,
    stage: 'pw',
    cwd: '/volume1',
    prompt() {
      return this.stage === 'pw' ? `${this.user}@${this.ip}'s password: ` : `${this.user}@${this.hostLabel}:${this.kind === 'nas' ? this.cwd : '~'}$ `;
    },
  };
  T.mode = 'ssh';
};

function sshTermLine(T, line) {
  const s = T.ssh;
  if (!s) { T.mode = 'cmd'; return; }
  if (s.stage === 'pw') {
    const authOk = sshCheckAuth(s.kind, s.user, line);
    pktCapture({ proto: 'SSHv2', l4Proto: 'TCP', srcIp: s.srcIp, srcPort: s.srcPort, dstIp: s.ip, dstPort: s.port, flags: 'P.', len: 122, info: 'Client: Encrypted packet (len=68)', payload: `[SSHv2 Encrypted Auth Payload (${line.length ? 'password' : 'empty'} omitted · chacha20-poly1305)]` });
    pktCapture({ proto: 'SSHv2', l4Proto: 'TCP', srcIp: s.ip, srcPort: s.port, dstIp: s.srcIp, dstPort: s.srcPort, flags: 'P.', len: 98, info: `Server: Encrypted packet (${authOk ? 'auth ok' : 'auth denied'})`, payload: `[SSHv2 Encrypted Response · ${authOk ? 'SSH_MSG_USERAUTH_SUCCESS' : 'SSH_MSG_USERAUTH_FAILURE'}]` });
    if (!authOk) {
      s.tries++;
      T.print('Permission denied, please try again.');
      if (s.tries >= 3) {
        T.print(`${s.user}@${s.ip}: Permission denied (publickey,password).`);
        T.mode = s.prevMode || 'cmd';
        T.ssh = null;
      }
      return;
    }
    if (s.oneShot) {
      const out = sshExecCommand(s, s.oneShot);
      if (out && out !== '__EXIT__' && out !== '__CLEAR__') T.print(out);
      T.mode = s.prevMode || 'cmd';
      T.ssh = null;
      return;
    }
    s.stage = 'shell';
    T.print(`Welcome to ${s.banner}\nType 'help' for available commands, or 'exit' to disconnect.\n`);
    return;
  }
  const out = sshExecCommand(s, line);
  if (out === '__EXIT__') {
    T.print(`Connection to ${s.ip} closed.`);
    T.mode = s.prevMode || 'cmd';
    T.ssh = null;
    return;
  }
  if (out === '__CLEAR__') { T.clear(); return; }
  if (out) T.print(out);
}

// ===== 3) PuTTY GUI (Configuration Dialog + Dedicated SSH Terminal Window) =====
const PUTTY_THEMES = {
  classic: { bg: '#0c0c0c', fg: '#cccccc', caret: '#ffffff' },
  solarized: { bg: '#002b36', fg: '#93a1a1', caret: '#268bd2' },
  green: { bg: '#061408', fg: '#33ff66', caret: '#33ff66' },
  amber: { bg: '#160e04', fg: '#ffb000', caret: '#ffb000' },
  light: { bg: '#fdfdf9', fg: '#1e293b', caret: '#0067c0' },
};

function puttySessionsMap() {
  ST.puttySessions = ST.puttySessions || {
    'Router Gateway (192.168.1.1)': { host: 'admin@192.168.1.1', port: 22, proto: 'ssh' },
    'NAS Server (192.168.1.30)': { host: 'nasadmin@192.168.1.30', port: 22, proto: 'ssh' },
  };
  return ST.puttySessions;
}

function openPuttyTerminal(c, hostInput, portInput, opts = {}) {
  let presetUser = '';
  let host = String(hostInput || '').trim();
  if (host.includes('@')) { const i = host.indexOf('@'); presetUser = host.slice(0, i); host = host.slice(i + 1); }
  else if (opts.autoUser) presetUser = String(opts.autoUser).trim();
  const isTelnet = lc(opts.connType || '') === 'telnet' || +portInput === 23;
  const port = +portInput || (isTelnet ? 23 : 22);
  const chk = sshCheckTarget(host, port, isTelnet ? 'telnet' : 'ssh');
  if (chk.err) {
    errBox(chk.err.replace(/^(?:ssh|telnet):\s*/i, ''), null, 'PuTTY Fatal Error');
    return null;
  }

  const srcIp = netIf().ip || '127.0.0.1';
  const sp = randInt(50000, 64999);
  const protoTag = isTelnet ? 'TELNET' : 'SSHv2';
  const titleProto = isTelnet ? 'Telnet' : 'SSH';
  if (isTelnet) {
    pktTcpFlow(srcIp, sp, chk.ip, port, 'TELNET', 'Telnet Negotiation (DO ECHO, DO SGA)', 'Server: Banner & login prompt', 32, 84, 'IAC DO ECHO, IAC DO SUPPRESS-GO-AHEAD\r\n', `${chk.banner}\r\n\r\nlogin: `);
    if (presetUser) {
      pktCapture({ proto: 'TELNET', l4Proto: 'TCP', srcIp, srcPort: sp, dstIp: chk.ip, dstPort: port, flags: 'P.', len: 54 + presetUser.length + 2, info: `Telnet Data (${presetUser})`, payload: `${presetUser}\r\n` });
      pktCapture({ proto: 'TELNET', l4Proto: 'TCP', srcIp: chk.ip, srcPort: port, dstIp: srcIp, dstPort: sp, flags: 'P.', len: 64, info: 'Telnet Data (Password prompt)', payload: 'Password: ' });
    }
  } else {
    const cBan = 'SSH-2.0-PuTTY_Release_0.81';
    const sBan = 'SSH-2.0-OpenSSH_9.2p1';
    pktTcpFlow(srcIp, sp, chk.ip, port, 'SSHv2', `Client: Protocol (${cBan})`, `Server: Protocol (${sBan}) [${chk.hostLabel}]`, 48, 360, `${cBan}\r\n`, `${sBan}\r\n[KEX: curve25519-sha256 | Cipher: aes256-gcm]`);
  }

  const th = PUTTY_THEMES[opts.theme] || PUTTY_THEMES.classic;
  const fontPx = +opts.fontSize || 14;
  const win = openWin({ title: `${chk.ip} (${titleProto}) - PuTTY`, icon: 'putty', app: 'putty', proc: c.pid, w: 740, h: 460, dark: opts.theme !== 'light' });
  const term = h('div', {
    class: 'term',
    tabindex: 0,
    style: { background: th.bg, color: th.fg, fontSize: fontPx + 'px' },
  });
  const pr = h('span');
  const inp = h('input', { spellcheck: 'false', autocomplete: 'off', style: { caretColor: th.caret } });
  const row = h('div', { class: 'inrow' }, pr, inp);
  term.appendChild(row);
  win.body.appendChild(term);
  attachTermFontBar(win, term, { initial: fontPx, persist: false });

  const logLines = [];
  const flushLog = () => {
    if (!opts.logMode || opts.logMode === 'none' || !opts.logPath) return;
    try {
      const hdr = `=~=~=~=~=~=~=~=~=~=~=~= PuTTY log ${fmtDT(Date.now(), 'longdt')} =~=~=~=~=~=~=~=~=~=~=~=\r\n`;
      fsWrite(normPath(opts.logPath, userDir('Desktop')), hdr + logLines.join('\r\n') + '\r\n', makeToken(c.user, true));
    } catch (e) {}
  };

  const sess = {
    kind: chk.kind, ip: chk.ip, srcIp, srcPort: sp, port, isTelnet, protoTag,
    hostLabel: chk.hostLabel, banner: chk.banner,
    user: presetUser || '', stage: presetUser ? 'pw' : 'user', tries: 0, cwd: '/volume1',
  };

  const print = s => {
    const lns = String(s).split('\n');
    for (const ln of lns) {
      term.insertBefore(h('div', { class: 'ln' }, ln), row);
      if (opts.logMode && opts.logMode !== 'none') logLines.push(ln);
    }
    const maxLines = Math.max(100, +opts.scrollback || 2000);
    while (term.children.length > maxLines) term.removeChild(term.firstChild);
    term.scrollTop = term.scrollHeight;
  };
  const syncPrompt = () => {
    if (sess.stage === 'user') { pr.textContent = 'login as: '; inp.type = 'text'; }
    else if (sess.stage === 'pw') { pr.textContent = `${sess.user}@${sess.ip}'s password: `; inp.type = 'password'; }
    else { pr.textContent = `${sess.user}@${sess.hostLabel}:${sess.kind === 'nas' ? sess.cwd : '~'}$ `; inp.type = 'text'; }
    inp.focus();
  };

  if (presetUser) print(isTelnet ? `Connected to ${chk.ip}:${port} (Telnet).\nlogin as: ${presetUser}` : `Using username "${presetUser}".`);
  else if (isTelnet) print(`Connected to ${chk.ip}:${port} (Telnet).`);
  syncPrompt();
  term.addEventListener('click', () => inp.focus());
  win.onClose = () => { flushLog(); return true; };

  inp.addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    const val = inp.value;
    inp.value = '';
    if (sess.stage === 'user') {
      print('login as: ' + val);
      if (!val.trim()) return syncPrompt();
      sess.user = val.trim();
      sess.stage = 'pw';
      if (sess.isTelnet) {
        pktCapture({ proto: 'TELNET', l4Proto: 'TCP', srcIp: sess.srcIp, srcPort: sess.srcPort, dstIp: sess.ip, dstPort: sess.port, flags: 'P.', len: 54 + sess.user.length + 2, info: `Telnet Data (username: ${sess.user})`, payload: `${sess.user}\r\n` });
        pktCapture({ proto: 'TELNET', l4Proto: 'TCP', srcIp: sess.ip, srcPort: sess.port, dstIp: sess.srcIp, dstPort: sess.srcPort, flags: 'P.', len: 64, info: 'Telnet Data (Password prompt)', payload: 'Password: ' });
      }
      syncPrompt();
      return;
    }
    if (sess.stage === 'pw') {
      print(pr.textContent);
      const authOk = sshCheckAuth(sess.kind, sess.user, val);
      if (sess.isTelnet) {
        pktCapture({ proto: 'TELNET', l4Proto: 'TCP', srcIp: sess.srcIp, srcPort: sess.srcPort, dstIp: sess.ip, dstPort: sess.port, flags: 'P.', len: 54 + val.length + 2, info: 'Telnet Data (password)', payload: `${val}\r\n` });
        pktCapture({ proto: 'TELNET', l4Proto: 'TCP', srcIp: sess.ip, srcPort: sess.port, dstIp: sess.srcIp, dstPort: sess.srcPort, flags: 'P.', len: 96, info: `Telnet Data (${authOk ? 'Login successful' : 'Login incorrect'})`, payload: authOk ? `Welcome to ${sess.banner}\r\n` : 'Login incorrect\r\n' });
      } else {
        pktCapture({ proto: 'SSHv2', l4Proto: 'TCP', srcIp: sess.srcIp, srcPort: sess.srcPort, dstIp: sess.ip, dstPort: sess.port, flags: 'P.', len: 122, info: 'Client: Encrypted packet (len=68)', payload: '[SSHv2 Encrypted Auth Payload (password omitted · aes256-gcm)]' });
        pktCapture({ proto: 'SSHv2', l4Proto: 'TCP', srcIp: sess.ip, srcPort: sess.port, dstIp: sess.srcIp, dstPort: sess.srcPort, flags: 'P.', len: 98, info: `Server: Encrypted packet (${authOk ? 'auth ok' : 'auth denied'})`, payload: `[SSHv2 Encrypted Response · ${authOk ? 'SSH_MSG_USERAUTH_SUCCESS' : 'SSH_MSG_USERAUTH_FAILURE'}]` });
      }
      if (!authOk) {
        sess.tries++;
        print('Access denied');
        flushLog();
        if (sess.tries >= 3) { win.close(); return; }
        syncPrompt();
        return;
      }
      sess.stage = 'shell';
      win.setTitle(`${sess.user}@${sess.hostLabel}:~ (${titleProto}) - PuTTY`);
      print(`Authenticating with password.\nWelcome to ${sess.banner}\nType 'help' for available commands.\n`);
      if (opts.remoteCmd && opts.remoteCmd.trim()) {
        print(`$ ${opts.remoteCmd.trim()}`);
        const rcOut = sshExecCommand(sess, opts.remoteCmd.trim());
        if (rcOut && rcOut !== '__EXIT__' && rcOut !== '__CLEAR__') print(rcOut);
      }
      flushLog();
      syncPrompt();
      return;
    }
    print(pr.textContent + val);
    const out = sshExecCommand(sess, val);
    if (out === '__EXIT__') {
      if (sess.isTelnet) {
        pktCapture({ proto: 'TELNET', l4Proto: 'TCP', srcIp: sess.srcIp, srcPort: sess.srcPort, dstIp: sess.ip, dstPort: sess.port, flags: 'FA', len: 56 + val.length, info: 'Telnet Data (exit) [FIN, ACK]', payload: `${val}\r\n` });
      } else {
        pktCapture({ proto: 'SSHv2', l4Proto: 'TCP', srcIp: sess.srcIp, srcPort: sess.srcPort, dstIp: sess.ip, dstPort: sess.port, flags: 'FA', len: 86, info: 'Client: Encrypted packet [FIN, ACK]', payload: '[SSHv2 Encrypted Channel Close]' });
      }
      flushLog();
      win.close();
      return;
    }
    if (sess.isTelnet) {
      if (val.trim()) pktCapture({ proto: 'TELNET', l4Proto: 'TCP', srcIp: sess.srcIp, srcPort: sess.srcPort, dstIp: sess.ip, dstPort: sess.port, flags: 'P.', len: 54 + val.length + 2, info: `Telnet Data (cmd: ${val.trim().slice(0, 32)})`, payload: `${val}\r\n` });
      if (out && out !== '__CLEAR__') pktCapture({ proto: 'TELNET', l4Proto: 'TCP', srcIp: sess.ip, srcPort: sess.port, dstIp: sess.srcIp, dstPort: sess.srcPort, flags: 'P.', len: 54 + Math.min(480, out.length), info: 'Telnet Data (command output)', payload: `${out}\r\n` });
    } else if (val.trim()) {
      pktCapture({ proto: 'SSHv2', l4Proto: 'TCP', srcIp: sess.srcIp, srcPort: sess.srcPort, dstIp: sess.ip, dstPort: sess.port, flags: 'P.', len: 102, info: 'Client: Encrypted packet (exec)', payload: '[SSHv2 Encrypted Channel Data]' });
      if (out && out !== '__CLEAR__') pktCapture({ proto: 'SSHv2', l4Proto: 'TCP', srcIp: sess.ip, srcPort: sess.port, dstIp: sess.srcIp, dstPort: sess.srcPort, flags: 'P.', len: 140, info: 'Server: Encrypted packet (reply)', payload: '[SSHv2 Encrypted Channel Output]' });
    }
    if (out === '__CLEAR__') { while (term.firstChild !== row) term.removeChild(term.firstChild); syncPrompt(); return; }
    if (out) print(out);
    flushLog();
    syncPrompt();
  });

  return win;
}

function openPutty(c) {
  const arg = String(c.args || '').trim().replace(/^"(.*)"$/, '$1');
  if (arg && !arg.startsWith('-')) return openPuttyTerminal(c, arg, 22);

  const win = openWin({ title: 'PuTTY Configuration', icon: 'putty', app: 'putty', proc: c.pid, w: 540, h: 480, minW: 500, minH: 440 });
  const sessions = puttySessionsMap();
  const cfg = {
    page: 'session',
    host: 'admin@192.168.1.1',
    port: 22,
    connType: 'ssh',
    saveName: 'Router Gateway (192.168.1.1)',
    selSess: 'Router Gateway (192.168.1.1)',
    logMode: 'none',
    logPath: userDir('Desktop') + '\\putty.log',
    localEcho: 'auto',
    implicitCr: false,
    disableKeypad: false,
    bell: 'none',
    fontSize: 14,
    theme: 'classic',
    scrollback: 2000,
    autoUser: '',
    keepalive: 0,
    tcpKeepalive: true,
    sshVer: '2',
    compress: false,
    remoteCmd: '',
  };

  const CATS = [
    { id: 'session', label: 'Session', depth: 0, caret: '▾', title: 'Basic options for your PuTTY session' },
    { id: 'logging', label: 'Logging', depth: 1, title: 'Options controlling session logging' },
    { id: 'terminal', label: 'Terminal', depth: 0, title: 'Options controlling the terminal' },
    { id: 'window', label: 'Window', depth: 0, title: 'Options controlling PuTTY\'s window' },
    { id: 'connection', label: 'Connection', depth: 0, caret: '▾', title: 'Options controlling the connection' },
    { id: 'ssh', label: 'SSH', depth: 1, title: 'Options controlling SSH connections' },
  ];

  const treeBox = h('div', { class: 'putty-tree' });
  const rightPane = h('div', { class: 'putty-right' });

  const launch = () => {
    const hVal = cfg.host.trim();
    if (!hVal) { cfg.page = 'session'; drawAll(); return errBox('Specify a destination Host Name or IP address.', win, 'PuTTY'); }
    const pVal = +cfg.port || 22;
    const p = procByPid(c.pid);
    if (p) p.keep = true;
    win.close();
    const tw = openPuttyTerminal(c, hVal, pVal, cfg);
    if (p) { p.keep = false; if (!tw && !p.wins.length) killProc(p.pid); }
  };

  const ptItems = {};
  for (const cat of CATS) {
    ptItems[cat.id] = h('div', {
      class: 'pt-item' + (cfg.page === cat.id ? ' sel' : ''),
      style: { paddingLeft: (8 + cat.depth * 16) + 'px' },
      dataset: { cat: cat.id },
      onclick: () => { cfg.page = cat.id; drawAll(); },
    }, cat.caret ? h('span', { class: 'pt-caret' }, cat.caret) : h('span', { class: 'pt-dot' }, cat.depth ? '└ ' : ''), cat.label);
    treeBox.appendChild(ptItems[cat.id]);
  }
  function drawTree() {
    for (const cat of CATS) ptItems[cat.id].classList.toggle('sel', cfg.page === cat.id);
  }

  function drawRight() {
    clear(rightPane);
    const meta = CATS.find(x => x.id === cfg.page) || CATS[0];
    rightPane.appendChild(h('div', { class: 'putty-page-hdr' }, meta.title));

    if (cfg.page === 'session') {
      const hostInp = h('input', { type: 'text', value: cfg.host, style: { width: '100%' } });
      hostInp.addEventListener('input', () => { cfg.host = hostInp.value; });
      const portInp = h('input', { type: 'number', value: String(cfg.port), style: { width: '100%' } });
      portInp.addEventListener('input', () => { cfg.port = +portInp.value || 22; });
      const saveInp = h('input', { type: 'text', value: cfg.saveName, style: { width: '100%' } });
      saveInp.addEventListener('input', () => { cfg.saveName = saveInp.value; });

      const rName = 'pproto' + win.id;
      const protoRadios = [['ssh', 'SSH', 22], ['telnet', 'Telnet', 23], ['raw', 'Raw', 22]].map(([id, lbl, defP]) => {
        const rb = h('input', { type: 'radio', name: rName, checked: cfg.connType === id });
        rb.addEventListener('change', () => {
          if (rb.checked) { cfg.connType = id; cfg.port = defP; portInp.value = String(defP); }
        });
        return h('label', { class: 'ck' }, rb, lbl);
      });

      const sessBox = h('div', { class: 'putty-sessions' });
      const drawSess = () => {
        clear(sessBox);
        for (const k of ['Default Settings', ...Object.keys(sessions)]) {
          sessBox.appendChild(h('div', {
            class: cfg.selSess === k ? 'sel' : '',
            onclick: () => {
              cfg.selSess = k;
              cfg.saveName = k === 'Default Settings' ? '' : k;
              saveInp.value = cfg.saveName;
              drawSess();
            },
            ondblclick: () => {
              const s = sessions[k];
              if (s) {
                cfg.host = s.host; cfg.port = s.port || 22; cfg.connType = s.proto || 'ssh';
                launch();
              }
            },
          }, k));
        }
      };
      const loadSess = () => {
        const s = sessions[cfg.selSess];
        if (!s) return;
        cfg.host = s.host; cfg.port = s.port || 22; cfg.connType = s.proto || 'ssh';
        drawRight();
      };
      const saveSess = () => {
        const nm = saveInp.value.trim();
        if (!nm || !cfg.host.trim()) return;
        sessions[nm] = { host: cfg.host.trim(), port: +cfg.port || 22, proto: cfg.connType || 'ssh' };
        regPut(`HKCU\\Software\\SimonTatham\\PuTTY\\Sessions\\${encodeURIComponent(nm)}`, 'HostName', SZ, cfg.host.trim());
        cfg.selSess = nm; cfg.saveName = nm;
        saveState();
        drawSess();
      };
      const delSess = () => {
        if (sessions[cfg.selSess]) {
          delete sessions[cfg.selSess];
          saveState();
          cfg.selSess = 'Default Settings'; cfg.saveName = '';
          saveInp.value = '';
          drawSess();
        }
      };
      drawSess();

      rightPane.append(
        h('fieldset', { class: 'grp' },
          h('legend', null, 'Specify the destination you want to connect to'),
          h('div', { class: 'putty-fs-body' },
            h('div', { class: 'putty-host-row' },
              h('div', null, h('div', { class: 'small' }, 'Host Name (or IP address)'), hostInp),
              h('div', null, h('div', { class: 'small' }, 'Port'), portInp)),
            h('div', { class: 'putty-radio-row' }, h('span', { class: 'small muted' }, 'Connection type:'), protoRadios),
            h('div', { class: 'small muted' }, 'Lab hosts: admin@192.168.1.1 (Router) · nasadmin@192.168.1.30 (NAS)'))),
        h('fieldset', { class: 'grp putty-fs-grow' },
          h('legend', null, 'Load, save or delete a stored session'),
          h('div', { class: 'putty-fs-body grow' },
            h('div', { class: 'small' }, 'Saved Sessions'),
            saveInp,
            h('div', { class: 'putty-sess-row' },
              sessBox,
              h('div', { class: 'putty-sess-btns' },
                h('button', { class: 'btn sm', onclick: loadSess }, 'Load'),
                h('button', { class: 'btn sm', onclick: saveSess }, 'Save'),
                h('button', { class: 'btn sm', onclick: delSess }, 'Delete'))))));
      return;
    }

    if (cfg.page === 'logging') {
      const lName = 'plog' + win.id;
      const modes = [
        ['none', 'None (no session logging)'],
        ['printable', 'Printable output (commands & output)'],
        ['all', 'All session output'],
      ].map(([id, lbl]) => {
        const rb = h('input', { type: 'radio', name: lName, checked: cfg.logMode === id });
        rb.addEventListener('change', () => { if (rb.checked) cfg.logMode = id; });
        return h('label', { class: 'ck' }, rb, lbl);
      });
      const pathInp = h('input', { type: 'text', value: cfg.logPath, style: { width: '100%' } });
      pathInp.addEventListener('input', () => { cfg.logPath = pathInp.value; });
      rightPane.appendChild(
        h('fieldset', { class: 'grp' },
          h('legend', null, 'Session logging'),
          h('div', { class: 'putty-fs-body' },
            modes,
            h('div', { class: 'small', style: { marginTop: '6px' } }, 'Log file name:'),
            pathInp,
            h('div', { class: 'small muted' }, 'When enabled, session lines are written to this file in Windows Lab.'))));
      return;
    }

    if (cfg.page === 'terminal') {
      const crCk = h('input', { type: 'checkbox', checked: cfg.implicitCr });
      crCk.addEventListener('change', () => { cfg.implicitCr = crCk.checked; });
      const kpCk = h('input', { type: 'checkbox', checked: cfg.disableKeypad });
      kpCk.addEventListener('change', () => { cfg.disableKeypad = kpCk.checked; });
      const echoSel = selectEl([['auto', 'Auto'], ['on', 'Force on'], ['off', 'Force off']], cfg.localEcho, v => { cfg.localEcho = v; });
      const bellSel = selectEl([['none', 'None (bell disabled)'], ['visual', 'Visual bell (flash)']], cfg.bell, v => { cfg.bell = v; });
      rightPane.append(
        h('fieldset', { class: 'grp' },
          h('legend', null, 'Line discipline & behaviour'),
          h('div', { class: 'putty-fs-body' },
            h('label', { class: 'ck' }, crCk, 'Implicit CR in every LF'),
            h('label', { class: 'ck' }, kpCk, 'Disable application keypad mode'),
            h('div', { class: 'form', style: { marginTop: '4px' } },
              'Local echo:', echoSel,
              'Terminal bell:', bellSel))));
      return;
    }

    if (cfg.page === 'window') {
      const fsSel = selectEl([['12', '12 px (Compact)'], ['13', '13 px'], ['14', '14 px (Default)'], ['16', '16 px (Large)']], String(cfg.fontSize), v => { cfg.fontSize = +v; });
      const thSel = selectEl([
        ['classic', 'Classic Black (#0c0c0c)'],
        ['solarized', 'Solarized Dark'],
        ['green', 'Green Phosphor CRT'],
        ['amber', 'Amber CRT'],
        ['light', 'Light Paper'],
      ], cfg.theme, v => { cfg.theme = v; });
      const sbInp = h('input', { type: 'number', value: String(cfg.scrollback), style: { width: '120px' } });
      sbInp.addEventListener('input', () => { cfg.scrollback = Math.max(100, +sbInp.value || 2000); });
      rightPane.appendChild(
        h('fieldset', { class: 'grp' },
          h('legend', null, 'Appearance & scrollback'),
          h('div', { class: 'putty-fs-body' },
            h('div', { class: 'form' },
              'Font size:', fsSel,
              'Color scheme:', thSel,
              'Lines of scrollback:', sbInp))));
      return;
    }

    if (cfg.page === 'connection') {
      const auInp = h('input', { type: 'text', value: cfg.autoUser, placeholder: 'Optional (e.g. admin or nasadmin)', style: { width: '100%' } });
      auInp.addEventListener('input', () => { cfg.autoUser = auInp.value; });
      const kaInp = h('input', { type: 'number', value: String(cfg.keepalive), style: { width: '100px' } });
      kaInp.addEventListener('input', () => { cfg.keepalive = Math.max(0, +kaInp.value || 0); });
      const tcpCk = h('input', { type: 'checkbox', checked: cfg.tcpKeepalive });
      tcpCk.addEventListener('change', () => { cfg.tcpKeepalive = tcpCk.checked; });
      rightPane.append(
        h('fieldset', { class: 'grp' },
          h('legend', null, 'Connection details & keepalives'),
          h('div', { class: 'putty-fs-body' },
            h('div', { class: 'form' },
              'Auto-login username:', auInp,
              'Seconds between keepalives (0 off):', kaInp),
            h('label', { class: 'ck', style: { marginTop: '4px' } }, tcpCk, 'Enable TCP keepalives (SO_KEEPALIVE)'))));
      return;
    }

    if (cfg.page === 'ssh') {
      const verSel = selectEl([['2', 'SSH-2 only (Recommended)'], ['2-compat', 'SSH-2 / 1 fallback']], cfg.sshVer, v => { cfg.sshVer = v; });
      const cmpCk = h('input', { type: 'checkbox', checked: cfg.compress });
      cmpCk.addEventListener('change', () => { cfg.compress = cmpCk.checked; });
      const rcInp = h('input', { type: 'text', value: cfg.remoteCmd, placeholder: 'Optional command to run after login (e.g. show status)', style: { width: '100%' } });
      rcInp.addEventListener('input', () => { cfg.remoteCmd = rcInp.value; });
      rightPane.appendChild(
        h('fieldset', { class: 'grp' },
          h('legend', null, 'Protocol options'),
          h('div', { class: 'putty-fs-body' },
            h('div', { class: 'form' },
              'Preferred SSH protocol:', verSel,
              'Remote command:', rcInp),
            h('label', { class: 'ck', style: { marginTop: '4px' } }, cmpCk, 'Enable compression'))));
    }
  }

  function drawAll() {
    drawTree();
    drawRight();
  }

  drawAll();
  win.body.appendChild(h('div', { style: { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 } },
    h('div', { class: 'putty-cfg' },
      h('div', { class: 'putty-side' },
        h('div', { class: 'putty-label' }, 'Category:'),
        treeBox),
      rightPane),
    h('div', { class: 'dlgfoot' },
      h('button', { class: 'btn primary', onclick: launch }, 'Open'),
      h('button', { class: 'btn', onclick: () => win.close() }, 'Cancel'))));
  return win;
}

// ===== 4) pktmon.exe — Windows 11 Built-in Packet Monitor =====
function pktFormatLine(p) {
  const d = new Date(p.ts);
  const ts = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${String(d.getMilliseconds()).padStart(3, '0')}${pad((p.no * 137) % 1000, 3)}`;
  const endpoints = p.srcPort
    ? `${p.srcIp}.${p.srcPort} > ${p.dstIp}.${p.dstPort}`
    : `${p.srcIp} > ${p.dstIp}`;
  return `${ts}  MAC ${p.srcMac} > ${p.dstMac}, ethertype IPv4 (0x0800), length ${p.len}: ${endpoints}: ${p.proto}, ${p.info}`;
}

CMDS.pktmon = (T, a, io) => {
  if (!T.elevated) return io.print(NEED_ELEV);
  const sub = lc(a[0] || '');
  const pm = pktState();

  if (!sub || sub === 'help' || sw(a, '?')) {
    return io.print([
      'pktmon - Windows Packet Monitor',
      '',
      'Commands:',
      '  pktmon start --capture [-p <port>] [-f <file.etl>]  Start packet capture across network adapters',
      '  pktmon stop                                         Stop packet capture and flush PktMon.etl',
      '  pktmon status                                       Display current capture status',
      '  pktmon counters                                     Display packet counters by protocol',
      '  pktmon format [PktMon.etl] [-o <out.txt>]           Convert .etl capture to human-readable text',
      '  pktmon filter add [name] [-p <port>] [-i <ip>] [-t <proto>]',
      '  pktmon filter list | pktmon filter remove',
      '  pktmon reset                                        Clear captured packet buffer',
    ].join('\n'));
  }

  if (sub === 'start') {
    const portIdx = a.findIndex(x => x === '-p' || x === '--port');
    if (portIdx >= 0 && a[portIdx + 1]) {
      pm.filters.push({ name: 'Port-' + a[portIdx + 1], port: +a[portIdx + 1] });
    }
    const fIdx = a.findIndex(x => x === '-f' || x === '--file-name');
    const etlName = fIdx >= 0 && a[fIdx + 1] ? a[fIdx + 1] : 'PktMon.etl';
    pm.etlPath = normPath(etlName, T.cwd);
    pm.running = true;
    pm.startedAt = Date.now();
    pm.pkts = [];
    pm.seq = 0;
    return io.print([
      'Logger Parameters:',
      '    Logger name:        PktMon',
      '    Logging mode:       Circular',
      `    Log file:           ${pm.etlPath}`,
      '    Max file size:      512 MB',
      `    Active filters:     ${pm.filters.length ? pm.filters.map(f => `${f.name}(${f.proto || '*'}:${f.ip || '*'}:${f.port || '*'})`).join(', ') : 'None (capturing all packets)'}`,
      '',
      'Packet capture started.',
    ].join('\n'));
  }

  if (sub === 'stop') {
    if (!pm.running) return io.print('Packet Monitor is not currently running.');
    pm.running = false;
    const etl = pm.etlPath || normPath('PktMon.etl', T.cwd);
    try {
      const formatted = pm.pkts.map(pktFormatLine).join('\r\n');
      fsWrite(etl, formatted ? `ElfPktMon\r\n${formatted}\r\n` : 'ElfPktMon\r\n', T.tok());
      const node = getNode(etl);
      if (node) node.pktData = clone(pm.pkts);
    } catch (e) {
      return io.print(`Error writing ${etl}: ${e.message}`);
    }
    return io.print(`Stopping Packet Monitor...\nFlushing logs...\nLog file: ${etl} (${pm.pkts.length} packet(s) captured, 0 events lost).`);
  }

  if (sub === 'status') {
    return io.print([
      `Status          : ${pm.running ? 'Running (Capturing)' : 'Stopped'}`,
      `Log file        : ${pm.etlPath || normPath('PktMon.etl', T.cwd)}`,
      `Captured frames : ${pm.pkts.length}`,
      `Filters         : ${pm.filters.length}`,
    ].join('\n'));
  }

  if (sub === 'counters') {
    if (!pm.pkts.length) return io.print('All counters are zero.');
    const byProto = {};
    for (const p of pm.pkts) {
      byProto[p.proto] = byProto[p.proto] || { count: 0, bytes: 0 };
      byProto[p.proto].count++;
      byProto[p.proto].bytes += p.len;
    }
    const lines = [`Ethernet (${HW.nic}) — Total: ${pm.pkts.length} packets`, '  Protocol      Packets         Bytes', '  ---------- ---------- -------------'];
    for (const [pr, v] of Object.entries(byProto)) {
      lines.push(`  ${pr.padEnd(10)} ${String(v.count).padStart(10)} ${fmtNum(v.bytes).padStart(13)}`);
    }
    return io.print(lines.join('\n'));
  }

  if (sub === 'filter') {
    const fsub = lc(a[1] || 'list');
    if (fsub === 'list') {
      if (!pm.filters.length) return io.print('There are no packet filters.');
      return io.print(' # Name                 Protocol   IP Address       Port\n-- -------------------- ---------- ---------------- ------\n' +
        pm.filters.map((f, i) => `${String(i + 1).padStart(2)} ${(f.name || 'Filter').padEnd(20)} ${(f.proto || 'Any').padEnd(10)} ${(f.ip || 'Any').padEnd(16)} ${f.port || 'Any'}`).join('\n'));
    }
    if (fsub === 'remove') { pm.filters = []; return io.print('All filters removed.'); }
    if (fsub === 'add') {
      let name = 'Filter-' + (pm.filters.length + 1), port = null, ip = null, proto = null;
      for (let i = 2; i < a.length; i++) {
        if (a[i] === '-p' && a[i + 1]) port = +a[++i];
        else if (a[i] === '-i' && a[i + 1]) ip = a[++i];
        else if (a[i] === '-t' && a[i + 1]) proto = a[++i].toUpperCase();
        else if (!a[i].startsWith('-')) name = a[i];
      }
      pm.filters.push({ name, port, ip, proto });
      return io.print('Filter added.');
    }
  }

  if (sub === 'format' || sub === 'etl2txt') {
    let etlArg = null, outArg = null;
    for (let i = 1; i < a.length; i++) {
      if ((a[i] === '-o' || a[i] === '--out') && a[i + 1]) outArg = a[++i];
      else if (!a[i].startsWith('-')) etlArg = a[i];
    }
    const etlPath = normPath(etlArg || pm.etlPath || 'PktMon.etl', T.cwd);
    const node = getNode(etlPath);
    const pkts = (node && node.pktData) ? node.pktData : pm.pkts;
    if (!node && !pm.pkts.length) return io.print(`The system cannot find the file specified: ${etlPath}`);
    const lines = pkts.length ? pkts.map(pktFormatLine) : ['(0 packets in capture)'];
    if (outArg) {
      const outPath = normPath(outArg, T.cwd);
      try {
        fsWrite(outPath, lines.join('\r\n') + '\r\n', T.tok());
        return io.print(`Processing ${etlPath} ...\nFormatted ${pkts.length} packet(s) -> ${outPath}`);
      } catch (e) { return io.print(e.message); }
    }
    return io.print(`Processing ${etlPath} (${pkts.length} packets):\n\n` + lines.join('\n'));
  }

  if (sub === 'reset') {
    pm.pkts = [];
    pm.seq = 0;
    return io.print('Packet counters and capture buffer reset.');
  }

  io.print(`Unrecognized command '${sub}'. Run 'pktmon help' for usage.`);
};
