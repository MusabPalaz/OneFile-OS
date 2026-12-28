// ---------- Windows Lab v2: Intranet Web Portals (Router, IIS, NAS, Printer), IIS Manager & Network Troubleshooter ----------

// ===== 1) URL Parsing & Local/LAN Intranet Resolution =====
function parseHttpUrl(raw) {
  let s = String(raw || '').trim();
  if (!/^https?:\/\//i.test(s)) s = 'http://' + s;
  try {
    const u = new URL(s);
    const proto = u.protocol === 'https:' ? 'https' : 'http';
    const host = lc(u.hostname.replace(/^\[|\]$/g, ''));
    const port = u.port ? +u.port : (proto === 'https' ? 443 : 80);
    const path = u.pathname || '/';
    const query = u.search || '';
    return { proto, host, port, path, query, full: u.href };
  } catch (e) {
    return null;
  }
}

function isIntranetHost(host) {
  host = lc(String(host || ''));
  if (!host) return false;
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1') return true;
  if (ST && host === lc(ST.hostname)) return true;
  if (/^127\./.test(host) || /^192\.168\.1\.\d+$/.test(host)) return true;
  if (/\.lan$/.test(host) || ['router', 'nas', 'printer', 'student-laptop'].includes(host)) return true;
  // Also intercept any custom hostname mapped in C:\Windows\System32\drivers\etc\hosts to 127.x or 192.168.1.x!
  const he = hostsEntries().find(e => e.name === host);
  if (he && (/^127\./.test(he.ip) || /^192\.168\.1\./.test(he.ip) || he.ip === '::1')) return true;
  return false;
}

function resolveHttpTargetIp(host) {
  host = lc(host);
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1') return { ip: '127.0.0.1', loopback: true };
  const n = netIf();
  if (ST && host === lc(ST.hostname)) return { ip: n.hasIp ? n.ip : '127.0.0.1', loopback: true };
  if (isIp(host)) return { ip: host, loopback: host.startsWith('127.') || (n.hasIp && host === n.ip) };
  const r = resolveName(host);
  if (r.err) return { err: r.err === 'timeout' ? 'ERR_DNS_TIMED_OUT' : 'ERR_NAME_NOT_RESOLVED' };
  const ip = r.v6 ? '127.0.0.1' : r.ip;
  return { ip, loopback: ip.startsWith('127.') || (n.hasIp && ip === n.ip) };
}

// ===== 2) Local IIS 10.0 Web Server Engine + W3C Access Logging =====
function iisCfg() {
  ST.iis = ST.iis || { port: 80, root: 'C:\\inetpub\\wwwroot', dirBrowse: false };
  return ST.iis;
}

function iisWriteLog(method, uriStem, port, clientIp, ua, status, ms) {
  try {
    const sysTok = makeToken('SYSTEM');
    const dir = 'C:\\inetpub\\logs\\LogFiles\\W3SVC1';
    if (!walk(dir)) return;
    const p = localParts(Date.now());
    const fn = `u_ex${String(p.y).slice(-2)}${pad(p.mo)}${pad(p.d)}.log`;
    const logPath = joinPath(dir, fn);
    const existing = getNode(logPath);
    const header = existing && existing.text
      ? existing.text
      : `#Software: Microsoft Internet Information Services 10.0\r\n#Version: 1.0\r\n#Date: ${p.y}-${pad(p.mo)}-${pad(p.d)} ${pad(p.h)}:${pad(p.mi)}:${pad(p.s)}\r\n#Fields: date time s-ip cs-method cs-uri-stem s-port c-ip cs(User-Agent) sc-status time-taken\r\n`;
    const sIp = clientIp === '127.0.0.1' ? '127.0.0.1' : (netIf().ip || '127.0.0.1');
    const safeUa = String(ua || 'Mozilla/5.0').replace(/\s+/g, '+');
    const line = `${p.y}-${pad(p.mo)}-${pad(p.d)} ${pad(p.h)}:${pad(p.mi)}:${pad(p.s)} ${sIp} ${method} ${uriStem || '/'} ${port} ${clientIp} ${safeUa} ${status} ${ms}\r\n`;
    fsWrite(logPath, header + line, sysTok);
  } catch (e) {}
}

function iisHandleHttp(method, urlPath, port, clientIp, ua) {
  const cfg = iisCfg();
  if (RT.svc.W3SVC !== 'Running' || port !== +cfg.port) {
    return { connErr: 'ERR_CONNECTION_REFUSED' };
  }
  // Check Windows Firewall for non-loopback incoming HTTP
  if (clientIp !== '127.0.0.1' && ST.cfg.fw.private && !ST.cfg.fw.rules['World Wide Web Services (HTTP Traffic-In)']) {
    const customAllow = ST.cfg.fw.custom && Object.entries(ST.cfg.fw.custom).some(([k, c]) => ST.cfg.fw.rules[k] && c.dir !== 'out' && c.action !== 'block' && (c.port === 'Any' || +c.port === port));
    if (!customAllow) return { connErr: 'ERR_CONNECTION_TIMED_OUT' };
  }
  const cleanRel = decodeURIComponent(String(urlPath || '/').split('?')[0]).replace(/\//g, '\\').replace(/^\\+/, '');
  if (cleanRel.includes('..')) {
    iisWriteLog(method, urlPath, port, clientIp, ua, 403, 2);
    return { status: 403, statusText: 'Forbidden', contentType: 'text/html', body: '<h1>403 - Forbidden: Access is denied.</h1>' };
  }
  const rootDir = cfg.root || 'C:\\inetpub\\wwwroot';
  let targetPath = cleanRel ? joinPath(rootDir, cleanRel) : rootDir;
  let node = getNode(targetPath);

  if (node && node.d) {
    for (const def of ['index.html', 'index.htm', 'default.htm', 'iisstart.htm']) {
      const cand = getNode(joinPath(targetPath, def));
      if (cand && !cand.d) { node = cand; targetPath = joinPath(targetPath, def); break; }
    }
    if (node && node.d) {
      if (cfg.dirBrowse) {
        const items = Object.values(node.c).map(k => `<li><a href="${(urlPath.endsWith('/') ? urlPath : urlPath + '/') + k.n}">${esc(k.n)}${k.d ? '/' : ''}</a></li>`).join('');
        const body = `<!DOCTYPE html><html><body style="font-family:Segoe UI,sans-serif;padding:24px"><h2>${esc(ST.hostname)} - ${esc(urlPath)}</h2><hr><ul>${items}</ul></body></html>`;
        iisWriteLog(method, urlPath, port, clientIp, ua, 200, 3);
        return { status: 200, statusText: 'OK', contentType: 'text/html; charset=utf-8', body, server: 'Microsoft-IIS/10.0' };
      }
      iisWriteLog(method, urlPath, port, clientIp, ua, 403, 2);
      return { status: 403, statusText: 'Forbidden', contentType: 'text/html; charset=utf-8', body: '<h2>HTTP Error 403.14 - Forbidden</h2><p>The Web server is configured to not list the contents of this directory.</p>', server: 'Microsoft-IIS/10.0' };
    }
  }

  if (!node) {
    const err404 = `<!DOCTYPE html><html><body style="font-family:Segoe UI,sans-serif;padding:28px;background:#f4f4f4"><div style="background:#fff;padding:20px 26px;border:1px solid #ccc">
      <h2 style="color:#c42b1c;margin-top:0">Server Error in '/' Application.</h2>
      <h3>HTTP Error 404.0 - Not Found</h3>
      <p>The resource you are looking for has been removed, had its name changed, or is temporarily unavailable.</p>
      <p style="font-family:Consolas,monospace;font-size:12px">Requested URL: http://${esc(ST.hostname)}:${port}${esc(urlPath)}<br>Physical Path: ${esc(targetPath)}</p>
    </div></body></html>`;
    iisWriteLog(method, urlPath, port, clientIp, ua, 404, 2);
    return { status: 404, statusText: 'Not Found', contentType: 'text/html; charset=utf-8', body: err404, server: 'Microsoft-IIS/10.0' };
  }

  const ext = extOf(node.n);
  const mime = { html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', json: 'application/json', xml: 'application/xml', css: 'text/css', js: 'application/javascript', txt: 'text/plain; charset=utf-8', log: 'text/plain; charset=utf-8' }[ext] || 'text/plain; charset=utf-8';
  const body = node.text != null ? node.text : `[Binary file: ${node.n}, ${fileSize(node)} bytes]`;
  iisWriteLog(method, urlPath, port, clientIp, ua, 200, 4);
  return { status: 200, statusText: 'OK', contentType: mime, body, server: 'Microsoft-IIS/10.0' };
}

// ===== 3) Simulated HTTP Request Engine (shared by Edge, curl, Invoke-WebRequest) =====
function simHttpRequest(rawUrl, opts = {}) {
  const method = (opts.method || 'GET').toUpperCase();
  const ua = opts.ua || 'curl/8.9.1';
  const p = parseHttpUrl(rawUrl);
  if (!p) return { err: 'Invalid URL syntax.' };

  const resIp = resolveHttpTargetIp(p.host);
  if (resIp.err) return { errCode: resIp.err, err: `Could not resolve host: ${p.host}` };
  const ip = resIp.ip;
  const n = netIf();

  if (!resIp.loopback) {
    if (!n.up) return { errCode: 'ERR_INTERNET_DISCONNECTED', err: 'Network is unreachable (adapter disabled).' };
    if (!n.hasIp) return { errCode: 'ERR_ADDRESS_UNREACHABLE', err: 'No IPv4 address assigned to Ethernet.' };
    // Check LAN reachability or gateway
    if (sameNet(ip, n.ip, n.mask)) {
      if (!LAN[ip] && ip !== n.ip) return { errCode: 'ERR_ADDRESS_UNREACHABLE', err: `Failed to connect to ${ip} port ${p.port}: Host is unreachable` };
      if (LAN[ip]) addArp(ip, LAN[ip].mac);
    } else {
      if (!gwWorks(n)) return { errCode: 'ERR_ADDRESS_UNREACHABLE', err: `Failed to connect to ${ip} port ${p.port}: Network unreachable` };
      addArp(ROUTER, LAN[ROUTER].mac);
    }
  }

  const srcIp = resIp.loopback ? (ip === n.ip && n.hasIp ? n.ip : '127.0.0.1') : n.ip;
  const sp = randInt(49800, 64999);

  const mkHttpPayloads = (status, statusText, server, ct, body) => ({
    req: `${method} ${p.path} HTTP/1.1\r\nHost: ${p.host}\r\nUser-Agent: ${ua}\r\nAccept: */*\r\nConnection: keep-alive\r\n\r\n`,
    res: `HTTP/1.1 ${status} ${statusText}\r\nServer: ${server}\r\nContent-Type: ${ct}\r\nContent-Length: ${String(body || '').length}\r\n\r\n${String(body || '').slice(0, 320)}`,
  });

  // 1) Local WINLAB-PC IIS
  if (resIp.loopback) {
    const r = iisHandleHttp(method, p.path, p.port, srcIp, ua);
    if (r.connErr) {
      pktCapture({ proto: 'TCP', l4Proto: 'TCP', srcIp, srcPort: sp, dstIp: ip, dstPort: p.port, flags: 'S', len: 66, info: `${sp} -> ${p.port} [SYN] Seq=0 Win=64240 Len=0` });
      pktCapture({ proto: 'TCP', l4Proto: 'TCP', srcIp: ip, srcPort: p.port, dstIp: srcIp, dstPort: sp, flags: 'R.', len: 54, info: `${p.port} -> ${sp} [RST, ACK] Seq=1 Ack=1 Win=0 Len=0` });
      return { errCode: r.connErr, err: `Failed to connect to ${p.host} port ${p.port}: Connection refused` };
    }
    const pay = mkHttpPayloads(r.status, r.statusText, r.server, r.contentType, r.body);
    pktTcpFlow(srcIp, sp, ip, p.port, 'HTTP', `${method} ${p.path} HTTP/1.1 (Host: ${p.host})`, `HTTP/1.1 ${r.status} ${r.statusText} (${r.contentType.split(';')[0]})`, 140, (r.body || '').length, pay.req, pay.res);
    return Object.assign({ ip, url: p.full }, r);
  }

  // 2) Router (192.168.1.1) — also supports Port Forwarding on WAN IP or Router!
  if (ip === ROUTER) {
    if (p.port !== 80 && p.port !== 443) {
      return { errCode: 'ERR_CONNECTION_REFUSED', err: `Failed to connect to ${ip} port ${p.port}: Connection refused` };
    }
    const rc = routerCfg();
    const body = p.path === '/api/status'
      ? JSON.stringify({ router: 'WinLab-GW1', lanIp: ROUTER, wanIp: rc.wanIp, dhcp: rc.dhcpEnabled, pool: `${rc.dhcpStart}-${rc.dhcpEnd}`, clients: Object.keys(LAN).length })
      : `<!DOCTYPE html><html><head><title>WinLab Gateway Router (${ROUTER})</title></head><body><h1>WinLab Enterprise Gateway</h1><p>Model: WL-AX3000 | Firmware: 3.14.2 | LAN: ${ROUTER} | DHCP: ${rc.dhcpEnabled ? 'Enabled' : 'Disabled'}</p></body></html>`;
    const ct = p.path === '/api/status' ? 'application/json' : 'text/html; charset=utf-8';
    const pay = p.proto === 'https'
      ? { req: '[TLSv1.3 Encrypted Application Data]', res: '[TLSv1.3 Encrypted Application Data]' }
      : mkHttpPayloads(200, 'OK', 'lighttpd/1.4.74', ct, body);
    pktTcpFlow(srcIp, sp, ip, p.port, p.proto === 'https' ? 'TLSv1.3' : 'HTTP', `${method} ${p.path} HTTP/1.1 (Host: ${p.host})`, `HTTP/1.1 200 OK (${ct.split(';')[0]})`, 145, body.length, pay.req, pay.res);
    return { ip, url: p.full, status: 200, statusText: 'OK', contentType: ct, server: 'lighttpd/1.4.74', body };
  }

  // 3) NAS (192.168.1.30)
  if (ip === '192.168.1.30') {
    if (![80, 443, 5000].includes(p.port)) return { errCode: 'ERR_CONNECTION_REFUSED', err: `Failed to connect to ${ip} port ${p.port}: Connection refused` };
    const body = `<!DOCTYPE html><html><head><title>NAS-LAN Storage Manager</title></head><body><h1>WinLab NAS DSM 7.2</h1><p>Host: nas.lan (192.168.1.30) | RAID-1 Healthy | Shares: Public, Backup, IT$</p></body></html>`;
    const pay = p.proto === 'https'
      ? { req: '[TLSv1.3 Encrypted Application Data]', res: '[TLSv1.3 Encrypted Application Data]' }
      : mkHttpPayloads(200, 'OK', 'nginx/1.24.0', 'text/html; charset=utf-8', body);
    pktTcpFlow(srcIp, sp, ip, p.port, p.proto === 'https' ? 'TLSv1.3' : 'HTTP', `${method} ${p.path} HTTP/1.1 (Host: ${p.host})`, 'HTTP/1.1 200 OK (text/html)', 140, body.length, pay.req, pay.res);
    return { ip, url: p.full, status: 200, statusText: 'OK', contentType: 'text/html; charset=utf-8', server: 'nginx/1.24.0', body };
  }

  // 4) Network Printer (192.168.1.20)
  if (ip === '192.168.1.20') {
    if (p.port !== 80 && p.port !== 443) return { errCode: 'ERR_CONNECTION_REFUSED', err: `Failed to connect to ${ip} port ${p.port}: Connection refused` };
    const body = `<!DOCTYPE html><html><head><title>LaserJet Pro MFP M428fdn</title></head><body><h1>LaserJet Embedded Web Server</h1><p>Status: Ready | IP: 192.168.1.20 | Black Cartridge: 78%</p></body></html>`;
    const pay = p.proto === 'https'
      ? { req: '[TLSv1.3 Encrypted Application Data]', res: '[TLSv1.3 Encrypted Application Data]' }
      : mkHttpPayloads(200, 'OK', 'gSOAP/2.8', 'text/html; charset=utf-8', body);
    pktTcpFlow(srcIp, sp, ip, p.port, p.proto === 'https' ? 'TLSv1.3' : 'HTTP', `${method} ${p.path} HTTP/1.1 (Host: ${p.host})`, 'HTTP/1.1 200 OK (text/html)', 140, body.length, pay.req, pay.res);
    return { ip, url: p.full, status: 200, statusText: 'OK', contentType: 'text/html; charset=utf-8', server: 'gSOAP/2.8', body };
  }

  // 5) Other LAN devices (phone / laptop: no HTTP server running)
  if (LAN[ip]) {
    return { errCode: 'ERR_CONNECTION_REFUSED', err: `Failed to connect to ${ip} port ${p.port}: Connection refused` };
  }

  // 6) Public Internet hosts in WORLD
  if (HOSTINFO[ip] || Object.values(WORLD).includes(ip)) {
    if (p.port !== 80 && p.port !== 443) return { errCode: 'ERR_CONNECTION_TIMED_OUT', err: `Connection to ${ip} port ${p.port} timed out` };
    const body = `<!doctype html>\n<html>\n<head><title>${p.host}</title></head>\n<body>\n<h1>${p.host}</h1>\n<p>Simulated response from ${p.host} (${ip}) over ${p.proto.toUpperCase()}.</p>\n</body>\n</html>\n`;
    const pay = p.proto === 'https'
      ? { req: '[TLSv1.3 Encrypted Application Data]', res: '[TLSv1.3 Encrypted Application Data]' }
      : mkHttpPayloads(200, 'OK', 'ECS (fra/D41A)', 'text/html; charset=UTF-8', body);
    pktTcpFlow(srcIp, sp, ip, p.port, p.proto === 'https' ? 'TLSv1.3' : 'HTTP', `${method} ${p.path} HTTP/1.1 (Host: ${p.host})`, 'HTTP/1.1 200 OK (text/html)', 160, body.length, pay.req, pay.res);
    return { ip, url: p.full, status: 200, statusText: 'OK', contentType: 'text/html; charset=UTF-8', server: 'ECS (fra/D41A)', body };
  }

  return { errCode: 'ERR_CONNECTION_TIMED_OUT', err: `Failed to connect to ${ip} port ${p.port}: Timed out` };
}

// ===== 4) Rich Interactive Intranet Portals inside Microsoft Edge =====
let rtrAuthed = false;

function renderEdgeError(title, desc, code, retryFn) {
  return h('div', { class: 'eerr' },
    icon('netoff'),
    h('h2', null, title || 'Hmmm… can\'t reach this page'),
    h('p', null, desc),
    h('div', { class: 'eacts' },
      h('button', { class: 'btn primary', onclick: retryFn }, 'Refresh'),
      h('button', { class: 'btn', onclick: () => openNetTroubleshooter(null) }, 'Diagnose connection problems')),
    h('div', { class: 'ecode' }, code || 'ERR_CONNECTION_FAILED'));
}

function renderRouterPortal(refreshEdge) {
  const wrap = h('div', { class: 'elan-wrap' });
  let tab = 'overview';

  function rtrEmitPost(path, formBody, status, statusText, jsonObj, extraResHdr) {
    const srcIp = netIf().ip || '192.168.1.105';
    const sp = randInt(50000, 64999);
    const reqPayload = `POST ${path} HTTP/1.1\r\nHost: ${ROUTER}\r\nUser-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) Edg/131.0\r\nContent-Type: application/x-www-form-urlencoded\r\nContent-Length: ${formBody.length}\r\n\r\n${formBody}`;
    const resBody = JSON.stringify(jsonObj);
    const resPayload = `HTTP/1.1 ${status} ${statusText}\r\nServer: lighttpd/1.4.74\r\nContent-Type: application/json\r\n${extraResHdr || ''}Content-Length: ${resBody.length}\r\n\r\n${resBody}`;
    pktTcpFlow(srcIp, sp, ROUTER, 80, 'HTTP', `POST ${path} HTTP/1.1 (application/x-www-form-urlencoded)`, `HTTP/1.1 ${status} ${statusText} (application/json)`, reqPayload.length, resPayload.length, reqPayload, resPayload);
  }

  function draw() {
    clear(wrap);
    const rc = routerCfg();
    if (!rtrAuthed) {
      const uInp = h('input', { type: 'text', value: 'admin' });
      const pInp = h('input', { type: 'password', placeholder: 'Password' });
      const err = h('div', { style: { color: '#dc2626', fontSize: '12px', marginTop: '8px', minHeight: '16px' } });
      const login = () => {
        const uVal = uInp.value.trim(), pVal = pInp.value;
        const ok = uVal === rc.adminUser && pVal === rc.adminPw;
        const formBody = `username=${encodeURIComponent(uVal)}&password=${encodeURIComponent(pVal)}`;
        if (ok) {
          rtrEmitPost('/cgi-bin/login', formBody, 200, 'OK', { ok: true, user: uVal }, 'Set-Cookie: wl_sid=wlgw_94f1a2; Path=/\r\n');
          rtrAuthed = true;
          draw();
        } else {
          rtrEmitPost('/cgi-bin/login', formBody, 401, 'Unauthorized', { ok: false, error: 'Invalid credentials' });
          err.textContent = 'Invalid username or password.';
        }
      };
      pInp.addEventListener('keydown', e => { if (e.key === 'Enter') login(); });
      wrap.appendChild(h('div', { class: 'rtr-login' },
        h('div', { class: 'rtr-lcard' },
          h('div', { class: 'rtr-lhead' }, icon('router'), h('h3', null, 'WinLab Gateway')),
          h('div', { class: 'sub' }, `Model WL-AX3000 · ${ROUTER}`),
          h('label', null, 'Username'), uInp,
          h('label', null, 'Password'), pInp,
          err,
          h('button', { class: 'btn primary', style: { width: '100%', marginTop: '12px', height: '34px' }, onclick: login }, 'Sign In'),
          h('div', { class: 'hint' }, 'Default credentials: ', h('b', null, 'admin / admin')))));
      return;
    }

    const main = h('div', { class: 'rtr-main' });
    const navItems = [
      ['overview', 'Network Overview'],
      ['dhcp', 'DHCP Server'],
      ['clients', 'Connected Clients'],
      ['nat', 'Port Forwarding (NAT)'],
      ['admin', 'Administration'],
    ];
    const nav = h('div', { class: 'rtr-nav' },
      navItems.map(([id, lbl]) => h('button', { class: tab === id ? 'on' : '', onclick: () => { tab = id; draw(); } }, lbl)),
      h('div', { style: { flex: 1 } }),
      h('button', { onclick: () => { rtrEmitPost('/cgi-bin/logout', 'action=logout', 200, 'OK', { ok: true }); rtrAuthed = false; draw(); } }, 'Sign out'));

    const n = netIf();
    if (tab === 'overview') {
      const clientCount = Object.keys(LAN).length - 1 + (n.up && n.hasIp && sameNet(n.ip, ROUTER, '255.255.255.0') ? 1 : 0);
      main.append(
        h('div', { class: 'rtr-cards' },
          h('div', { class: 'rtr-card' }, h('h4', null, 'Internet (WAN)'), h('div', { class: 'big' }, rc.wanIp), h('div', { class: 'small muted' }, `Gateway: ${rc.wanGw} · Connected`)),
          h('div', { class: 'rtr-card' }, h('h4', null, 'LAN Gateway'), h('div', { class: 'big' }, ROUTER), h('div', { class: 'small muted' }, `Subnet: 255.255.255.0 (/24)`)),
          h('div', { class: 'rtr-card' }, h('h4', null, 'DHCP Server'), h('div', { class: 'big' }, h('span', { class: 'rtr-pill ' + (rc.dhcpEnabled ? 'ok' : 'off') }, rc.dhcpEnabled ? 'ENABLED' : 'DISABLED')), h('div', { class: 'small muted' }, `${rc.dhcpStart} – ${rc.dhcpEnd}`)),
          h('div', { class: 'rtr-card' }, h('h4', null, 'Active LAN Devices'), h('div', { class: 'big' }, String(clientCount)), h('div', { class: 'small muted' }, `Port Forward Rules: ${(rc.portFwd || []).filter(r => r.enabled).length} active`))),
        h('div', { class: 'rtr-panel' },
          h('h3', null, 'Gateway Interface Details'),
          h('div', { class: 'rtr-grid' },
            h('span', { class: 'rtr-lbl' }, 'Device Hostname:'), h('b', null, 'router.lan'),
            h('span', { class: 'rtr-lbl' }, 'LAN MAC Address:'), h('span', { style: { fontFamily: 'Consolas,monospace' } }, LAN[ROUTER].mac.toUpperCase()),
            h('span', { class: 'rtr-lbl' }, 'Wireless SSID (5 GHz):'), h('span', null, rc.ssid || 'WinLab-Corp-5G'),
            h('span', { class: 'rtr-lbl' }, 'DNS Relay:'), h('span', null, 'Active (forwards to 1.1.1.1 / 8.8.8.8)'),
            h('span', { class: 'rtr-lbl' }, 'Respond to Ping (ICMP):'), h('span', null, rc.icmpPing !== false ? 'Enabled' : 'Blocked'))));
    } else if (tab === 'dhcp') {
      const enCk = h('input', { type: 'checkbox', checked: rc.dhcpEnabled });
      const sInp = h('input', { type: 'text', value: rc.dhcpStart });
      const eInp = h('input', { type: 'text', value: rc.dhcpEnd });
      const dnsInp = h('input', { type: 'text', value: rc.dhcpDns || ROUTER });
      const lhInp = h('input', { type: 'number', value: String(rc.leaseHours || 24) });
      const msg = h('span', { style: { color: '#16a34a', fontSize: '12.5px', fontWeight: 600 } });
      const saveDhcp = () => {
        if (!isIp(sInp.value.trim()) || !isIp(eInp.value.trim()) || !isIp(dnsInp.value.trim())) {
          msg.style.color = '#dc2626';
          msg.textContent = 'Invalid IPv4 address in DHCP settings.';
          return;
        }
        rc.dhcpEnabled = enCk.checked;
        rc.dhcpStart = sInp.value.trim();
        rc.dhcpEnd = eInp.value.trim();
        rc.dhcpDns = dnsInp.value.trim();
        rc.leaseHours = clamp(+lhInp.value || 24, 1, 720);
        rtrEmitPost('/cgi-bin/dhcp', `enabled=${rc.dhcpEnabled ? 1 : 0}&start=${encodeURIComponent(rc.dhcpStart)}&end=${encodeURIComponent(rc.dhcpEnd)}&dns=${encodeURIComponent(rc.dhcpDns)}`, 200, 'OK', { ok: true });
        saveState();
        msg.style.color = '#16a34a';
        msg.textContent = 'Saved! Run "ipconfig /renew" on WINLAB-PC to test the updated DHCP policy.';
      };
      main.appendChild(h('div', { class: 'rtr-panel' },
        h('h3', null, 'DHCP Server Configuration'),
        h('div', { class: 'rtr-grid' },
          h('span', { class: 'rtr-lbl' }, 'Enable DHCP Server:'), h('label', { class: 'ck' }, enCk, 'Assign IPv4 addresses automatically on LAN'),
          h('span', { class: 'rtr-lbl' }, 'IP Pool Starting Address:'), sInp,
          h('span', { class: 'rtr-lbl' }, 'IP Pool Ending Address:'), eInp,
          h('span', { class: 'rtr-lbl' }, 'Subnet Mask:'), h('b', null, '255.255.255.0'),
          h('span', { class: 'rtr-lbl' }, 'Default Gateway:'), h('b', null, ROUTER),
          h('span', { class: 'rtr-lbl' }, 'Primary DNS Server:'), dnsInp,
          h('span', { class: 'rtr-lbl' }, 'Lease Time (hours):'), lhInp),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: '12px', marginTop: '16px' } },
          h('button', { class: 'btn primary', onclick: saveDhcp }, 'Save & Apply'), msg)));
    } else if (tab === 'clients') {
      const rows = [
        n.up && n.hasIp && sameNet(n.ip, ROUTER, '255.255.255.0')
          ? [ST.hostname + ' (This PC)', n.ip, HW.mac.toUpperCase(), ST.net.dhcp ? 'DHCP Lease' : 'Static IP', 'Ethernet 1 Gbps']
          : null,
        ['printer.lan', '192.168.1.20', LAN['192.168.1.20'].mac.toUpperCase(), 'DHCP Reservation', 'Ethernet 100 Mbps'],
        ['nas.lan', '192.168.1.30', LAN['192.168.1.30'].mac.toUpperCase(), 'Static IP', 'Ethernet 2.5 Gbps'],
        ['phone.lan', '192.168.1.42', LAN['192.168.1.42'].mac.toUpperCase(), 'DHCP Lease', 'Wi-Fi 5 GHz'],
        ['student-laptop.lan', '192.168.1.50', LAN['192.168.1.50'].mac.toUpperCase(), 'DHCP Lease', 'Wi-Fi 5 GHz'],
      ].filter(Boolean);
      main.appendChild(h('div', { class: 'rtr-panel' },
        h('h3', null, 'Connected LAN Clients & ARP Table'),
        h('table', { class: 'rtr-tbl' },
          h('thead', null, h('tr', null, ['Hostname', 'IPv4 Address', 'MAC Address', 'Allocation', 'Interface'].map(x => h('th', null, x)))),
          h('tbody', null, rows.map(r => h('tr', null,
            h('td', null, h('b', null, r[0])),
            h('td', { style: { fontFamily: 'Consolas,monospace' } }, r[1]),
            h('td', { style: { fontFamily: 'Consolas,monospace' } }, r[2]),
            h('td', null, r[3]),
            h('td', null, r[4])))))));
    } else if (tab === 'nat') {
      rc.portFwd = rc.portFwd || [];
      const nmInp = h('input', { type: 'text', placeholder: 'Service name (e.g. RDP-WAN)', style: { width: '150px' } });
      const prSel = selectEl(['TCP', 'UDP', 'TCP/UDP'], 'TCP');
      const exInp = h('input', { type: 'number', placeholder: 'Ext Port', value: '8080', style: { width: '85px' } });
      const ipInp = h('input', { type: 'text', placeholder: 'Internal IP', value: n.ip || '192.168.1.105', style: { width: '125px' } });
      const inInp = h('input', { type: 'number', placeholder: 'Int Port', value: '80', style: { width: '85px' } });
      const addRule = () => {
        const ep = +exInp.value, ip = ipInp.value.trim(), inp = +inInp.value;
        if (!nmInp.value.trim() || !isIp(ip) || ep < 1 || ep > 65535 || inp < 1 || inp > 65535) return;
        rc.portFwd.push({ id: 'pf' + Date.now(), name: nmInp.value.trim(), proto: prSel.value, extPort: ep, intIp: ip, intPort: inp, enabled: true });
        rtrEmitPost('/cgi-bin/nat', `name=${encodeURIComponent(nmInp.value.trim())}&proto=${encodeURIComponent(prSel.value)}&ext=${ep}&int_ip=${encodeURIComponent(ip)}&int_port=${inp}`, 200, 'OK', { ok: true });
        saveState(); draw();
      };
      main.appendChild(h('div', { class: 'rtr-panel' },
        h('h3', null, 'Port Forwarding / Virtual Servers (NAT)'),
        h('table', { class: 'rtr-tbl' },
          h('thead', null, h('tr', null, ['Service Name', 'Protocol', 'External Port', 'Internal IP', 'Internal Port', 'Status', 'Action'].map(x => h('th', null, x)))),
          h('tbody', null, rc.portFwd.map((r, idx) => h('tr', null,
            h('td', null, h('b', null, r.name)),
            h('td', null, r.proto),
            h('td', null, String(r.extPort)),
            h('td', { style: { fontFamily: 'Consolas,monospace' } }, r.intIp),
            h('td', null, String(r.intPort)),
            h('td', null, h('span', { class: 'rtr-pill ' + (r.enabled ? 'ok' : 'off'), style: { cursor: 'pointer' }, onclick: () => { r.enabled = !r.enabled; saveState(); draw(); } }, r.enabled ? 'ACTIVE' : 'DISABLED')),
            h('td', null, h('button', { class: 'btn sm', onclick: () => { rc.portFwd.splice(idx, 1); saveState(); draw(); } }, 'Delete')))))),
        h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center', marginTop: '14px' } },
          nmInp, prSel, exInp, ipInp, inInp,
          h('button', { class: 'btn primary', onclick: addRule }, 'Add Rule'))));
    } else if (tab === 'admin') {
      const icmpCk = h('input', { type: 'checkbox', checked: rc.icmpPing !== false });
      const telnetCk = h('input', { type: 'checkbox', checked: rc.telnetEnabled !== false });
      const pwInp = h('input', { type: 'password', value: rc.adminPw });
      const msg = h('span', { style: { color: '#16a34a', fontSize: '12.5px', fontWeight: 600 } });
      main.appendChild(h('div', { class: 'rtr-panel' },
        h('h3', null, 'Router Security & Access Settings'),
        h('div', { class: 'rtr-grid' },
          h('span', { class: 'rtr-lbl' }, 'ICMP Echo (Ping):'), h('label', { class: 'ck' }, icmpCk, 'Respond to ping requests on 192.168.1.1'),
          h('span', { class: 'rtr-lbl' }, 'Telnet Server (Port 23):'), h('label', { class: 'ck' }, telnetCk, 'Allow plaintext Telnet CLI access (unencrypted)'),
          h('span', { class: 'rtr-lbl' }, 'Admin Password:'), pwInp),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: '12px', marginTop: '16px' } },
          h('button', { class: 'btn primary', onclick: () => { rc.icmpPing = icmpCk.checked; rc.telnetEnabled = telnetCk.checked; if (pwInp.value) rc.adminPw = pwInp.value; rtrEmitPost('/cgi-bin/admin', `icmp_ping=${rc.icmpPing ? 1 : 0}&telnet_enabled=${rc.telnetEnabled ? 1 : 0}&admin_password=${encodeURIComponent(pwInp.value || rc.adminPw)}`, 200, 'OK', { ok: true }); saveState(); msg.textContent = 'Router administration settings updated.'; } }, 'Save'), msg)));
    }

    wrap.appendChild(h('div', { class: 'rtr-app' },
      h('div', { class: 'rtr-top' },
        h('div', { class: 'brand' }, icon('router'), 'WinLab Enterprise Gateway', h('span', { class: 'badge' }, 'WL-AX3000 · v3.14.2')),
        h('div', { style: { fontSize: '12px', color: '#94a3b8' } }, `WAN: ${rc.wanIp}  |  LAN: ${ROUTER}`)),
      h('div', { class: 'rtr-body' }, nav, main)));
  }

  draw();
  return wrap;
}

function renderNasPortal() {
  return h('div', { class: 'elan-wrap' },
    h('div', { class: 'nas-top' },
      h('div', null, h('b', { style: { fontSize: '18px' } }, 'WinLab NAS — DiskStation Manager 7.2'), h('div', { style: { fontSize: '12px', opacity: .9 } }, 'nas.lan (192.168.1.30) · Uptime 41 days')),
      h('button', { class: 'btn', onclick: () => openExplorer('\\\\NAS\\Public') }, 'Open \\\\NAS\\Public in Explorer')),
    h('div', { style: { padding: '20px 24px' } },
      h('div', { class: 'rtr-cards' },
        h('div', { class: 'rtr-card' }, h('h4', null, 'Storage Pool 1 (RAID 1)'), h('div', { class: 'big', style: { color: '#16a34a' } }, 'Healthy'), h('div', { class: 'small muted' }, '1.82 TB free of 3.64 TB (2 × 4 TB NVMe/SATA)')),
        h('div', { class: 'rtr-card' }, h('h4', null, 'SMB / CIFS Service'), h('div', { class: 'big' }, 'Running (Port 445)'), h('div', { class: 'small muted' }, 'Workgroup: WORKGROUP · SMB2/SMB3')),
        h('div', { class: 'rtr-card' }, h('h4', null, 'SSH Management'), h('div', { class: 'big' }, 'Active (Port 22)'), h('div', { class: 'small muted' }, 'Connect via ssh nasadmin@192.168.1.30 or PuTTY'))),
      h('div', { class: 'rtr-panel' },
        h('h3', null, 'Shared Folders on \\\\NAS'),
        h('table', { class: 'rtr-tbl' },
          h('thead', null, h('tr', null, ['Share Name', 'UNC Path', 'Access Policy', 'Description'].map(x => h('th', null, x)))),
          h('tbody', null, [
            ['Public', '\\\\NAS\\Public', 'Everyone (Read)', 'Shared team documents & tools'],
            ['Backup', '\\\\NAS\\Backup', 'Authenticated Users (Read/Write)', 'System & archive backups (.zip)'],
            ['IT$', '\\\\NAS\\IT$', 'Hidden Administrative Share (nasadmin)', 'IT operations & scripts'],
          ].map(r => h('tr', null, h('td', null, h('b', null, r[0])), h('td', { style: { fontFamily: 'Consolas,monospace' } }, r[1]), h('td', null, r[2]), h('td', null, r[3]))))))));
}

function renderPrinterPortal() {
  const statusMsg = h('span', { style: { color: '#16a34a', fontWeight: 600, fontSize: '12.5px' } });
  const queueBody = h('tbody', null,
    h('tr', null, h('td', null, '1042'), h('td', null, 'Quarterly-Report.pdf'), h('td', null, 'STUDENT-LAPTOP'), h('td', null, 'Completed (4 pages)')));
  const printTest = () => {
    queueBody.insertBefore(h('tr', null,
      h('td', null, String(randInt(1043, 1999))),
      h('td', null, 'HP_SelfTest_ConfigPage.ps'),
      h('td', null, ST.hostname),
      h('td', { style: { color: '#16a34a', fontWeight: 600 } }, 'Printed OK')), queueBody.firstChild);
    statusMsg.textContent = 'Test page sent to tray 2!';
  };
  return h('div', { class: 'elan-wrap' },
    h('div', { class: 'prt-top' },
      h('div', null, h('b', { style: { fontSize: '17px' } }, 'LaserJet Pro MFP M428fdn — Embedded Web Server'), h('div', { style: { fontSize: '12px', opacity: .9 } }, 'printer.lan (192.168.1.20) · MAC 00-1B-A9-7E-21-04')),
      h('span', { class: 'rtr-pill ok' }, 'READY')),
    h('div', { style: { padding: '20px 24px' } },
      h('div', { class: 'rtr-panel' },
        h('h3', null, 'Supply & Cartridge Status'),
        h('div', { class: 'toner-row' }, [
          ['Black (K)', 78, '#1e293b'],
          ['Cyan (C)', 64, '#06b6d4'],
          ['Magenta (M)', 52, '#ec4899'],
          ['Yellow (Y)', 89, '#eab308'],
        ].map(([lbl, pct, col]) => h('div', { class: 'toner-box' }, h('b', null, lbl), h('div', { class: 'small muted' }, pct + '% remaining'), h('div', { class: 'toner-bar' }, h('i', { style: { width: pct + '%', background: col } })))))),
      h('div', { class: 'rtr-panel' },
        h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' } },
          h('h3', { style: { margin: 0 } }, 'Print Job History'),
          h('div', { style: { display: 'flex', gap: '10px', alignItems: 'center' } }, statusMsg, h('button', { class: 'btn primary', onclick: printTest }, 'Print Test Page'))),
        h('table', { class: 'rtr-tbl' },
          h('thead', null, h('tr', null, ['Job ID', 'Document Name', 'Submitted By', 'Status'].map(x => h('th', null, x)))),
          queueBody))));
}

function renderIntranetEdgeView(u, retryFn) {
  const p = parseHttpUrl(u);
  if (!p) return { title: 'Invalid URL', el: renderEdgeError('Invalid URL', 'Check the address and try again.', 'ERR_INVALID_URL', retryFn) };

  const res = simHttpRequest(u, { method: 'GET', ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Edg/131.0' });
  if (res.errCode || res.err) {
    const msgs = {
      ERR_INTERNET_DISCONNECTED: ['You\'re not connected', 'The Ethernet network adapter on WINLAB-PC is disabled or disconnected.'],
      ERR_NAME_NOT_RESOLVED: [`Hmmm… can't reach ${p.host}`, `Check if there is a typo in ${p.host}, or verify your DNS server settings.`],
      ERR_DNS_TIMED_OUT: [`DNS server isn't responding`, `WINLAB-PC couldn't contact its configured DNS server to look up ${p.host}.`],
      ERR_ADDRESS_UNREACHABLE: [`${p.host} is unreachable`, 'Your IP address, subnet mask, or default gateway cannot reach this address.'],
      ERR_CONNECTION_REFUSED: [`${p.host} refused to connect`, p.host === 'localhost' || p.host === '127.0.0.1' || p.host === lc(ST.hostname) ? 'World Wide Web Publishing Service (W3SVC) may be stopped, or IIS is listening on another port.' : `No web server is listening on ${p.host}:${p.port}.`],
      ERR_CONNECTION_TIMED_OUT: [`${p.host} took too long to respond`, 'A firewall rule (such as World Wide Web Services HTTP-In) or router policy may be blocking the connection.'],
    };
    const [t, d] = msgs[res.errCode] || ['Can\'t reach this page', res.err];
    return { title: `${p.host} - Network Error`, el: renderEdgeError(t, d, res.errCode || 'ERR_FAILED', retryFn) };
  }

  if (res.ip === ROUTER) return { title: `WinLab Gateway (${ROUTER})`, el: renderRouterPortal(retryFn) };
  if (res.ip === '192.168.1.30') return { title: 'NAS-LAN — DiskStation Manager', el: renderNasPortal() };
  if (res.ip === '192.168.1.20') return { title: 'LaserJet Pro MFP — Web Server', el: renderPrinterPortal() };

  // Local IIS HTML/Text response rendered in a clean sandboxed iframe
  const titleMatch = (res.body || '').match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const pgTitle = titleMatch ? titleMatch[1].trim() : `${p.host}:${p.port}${p.path}`;
  const isHtml = /html/i.test(res.contentType || '');
  const iframe = h('iframe', {
    sandbox: 'allow-scripts allow-forms',
    srcdoc: isHtml ? res.body : `<pre style="font-family:Consolas,monospace;padding:16px;white-space:pre-wrap">${esc(res.body || '')}</pre>`,
    style: { border: '0', width: '100%', height: '100%', flex: 1, background: '#fff' },
    title: pgTitle,
  });
  return { title: pgTitle, el: iframe };
}

// ===== 5) Internet Information Services (IIS) Manager (inetmgr / InetMgr.exe) =====
function openIisMgr(c) {
  const win = openWin({ title: 'Internet Information Services (IIS) Manager', icon: 'iis', app: 'inetmgr', proc: c.pid, w: 940, h: 560, minW: 640 });
  const tok = () => makeToken(c.user, c.elevated);
  let curNode = 'site';

  const treePane = h('div', { class: 'tree', style: { width: '235px', flex: 'none' } });
  const center = h('div', { class: 'center' });
  const actPane = h('div', { class: 'actions', style: { width: '215px' } });

  const mb = menuBar([
    { label: 'File', items: () => [{ label: 'Exit', action: () => win.close() }] },
    { label: 'Action', items: () => [
      { label: 'Start Website', icon: 'ok', disabled: RT.svc.W3SVC === 'Running', action: () => toggleW3svc(true) },
      { label: 'Stop Website', icon: 'stop', disabled: RT.svc.W3SVC !== 'Running', action: () => toggleW3svc(false) },
      { label: 'Restart Website', icon: 'refresh', disabled: RT.svc.W3SVC !== 'Running', action: () => { toggleW3svc(false); toggleW3svc(true); } },
      { sep: 1 },
      { label: 'Bindings...', action: editBindingsDlg },
      { label: 'Refresh', action: draw }] },
    { label: 'View', items: () => [{ label: 'Refresh', kb: 'F5', action: draw }] },
  ]);

  win.body.append(mb, h('div', { class: 'mmc' },
    treePane, makeSplitter(treePane, { min: 170, max: 380, def: 235 }),
    center, makeSplitter(actPane, { min: 160, max: 320, def: 215, edge: 'left' }),
    actPane));

  function toggleW3svc(wantRun) {
    try {
      if (wantRun && RT.svc.W3SVC !== 'Running') {
        if (ST.svc.W3SVC === 'X') ST.svc.W3SVC = 'M';
        svcStart('W3SVC', tok());
      } else if (!wantRun && RT.svc.W3SVC === 'Running') {
        svcStop('W3SVC', tok());
      }
      draw();
    } catch (e) { errBox(e.message, win, 'IIS Manager'); }
  }

  function editBindingsDlg() {
    const cfg = iisCfg();
    dialogWin({ title: 'Site Bindings — Default Web Site', parent: win, icon: 'iis', w: 380, h: 220, build(dwin, done) {
      const pInp = h('input', { type: 'number', value: String(cfg.port || 80), style: { width: '110px' } });
      const save = () => {
        const prt = +pInp.value;
        if (prt < 1 || prt > 65535) return errBox('Port must be between 1 and 65535.', dwin, 'Site Bindings');
        cfg.port = prt;
        saveState(); bus.emit('net');
        done(true); draw();
      };
      dwin.body.appendChild(h('div', { class: 'dlg' },
        h('div', { class: 'form' }, 'Type:', h('b', null, 'http'), 'IP address:', h('b', null, 'All Unassigned (*)'), 'Port:', pInp),
        h('div', { style: { flex: 1 } }),
        h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: save }, 'OK'), h('button', { class: 'btn', onclick: () => done(null) }, 'Cancel'))));
    } });
  }

  function draw() {
    if (win.closed) return;
    const cfg = iisCfg();
    const running = RT.svc.W3SVC === 'Running';

    clear(treePane);
    [
      ['server', `${ST.hostname} (${ST.hostname}\\${c.user})`, 0, 'pc'],
      ['pools', 'Application Pools', 1, 'services'],
      ['site', `Default Web Site (${running ? 'Started' : 'Stopped'})`, 1, 'iis'],
      ['logs', 'W3C Access Logs', 2, 'log'],
    ].forEach(([id, lbl, depth, ic]) => {
      treePane.appendChild(h('div', {
        class: 'tn' + (curNode === id ? ' sel' : ''),
        style: { paddingLeft: (8 + depth * 16) + 'px' },
        onclick: () => { curNode = id; draw(); },
      }, icon(ic), h('span', null, lbl)));
    });

    clear(actPane);
    actPane.appendChild(h('div', { class: 'ah' }, 'Manage Website'));
    [
      { label: 'Start', icon: 'ok', dis: running, fn: () => toggleW3svc(true) },
      { label: 'Stop', icon: 'stop', dis: !running, fn: () => toggleW3svc(false) },
      { label: 'Restart', icon: 'refresh', dis: !running, fn: () => { toggleW3svc(false); toggleW3svc(true); } },
      { sep: 1 },
      { label: `Browse *:${cfg.port} (http)`, icon: 'edge', fn: () => launchApp('edge', { args: `http://localhost${cfg.port === 80 ? '' : ':' + cfg.port}` }) },
      { label: 'Explore wwwroot', icon: 'folderopen', fn: () => openExplorer(cfg.root) },
      { label: 'Edit index.html (Notepad++)', icon: 'npp', fn: () => launchApp('npp', { args: joinPath(cfg.root, 'index.html') }) },
      { sep: 1 },
      { label: 'Bindings...', icon: 'network', fn: editBindingsDlg },
    ].forEach(it => {
      if (it.sep) { actPane.appendChild(h('div', { class: 'sep', style: { margin: '4px 8px' } })); return; }
      actPane.appendChild(h('div', { class: 'ai' + (it.dis ? ' dis' : ''), onclick: () => !it.dis && it.fn() }, icon(it.icon), it.label));
    });

    clear(center);
    if (curNode === 'pools') {
      const lv = listView({
        keyOf: r => r.name,
        columns: [
          { key: 'name', label: 'Name', w: 180 },
          { key: 'status', label: 'Status', w: 95 },
          { key: 'clr', label: '.NET CLR Version', w: 120 },
          { key: 'pipe', label: 'Managed Pipeline', w: 125 },
          { key: 'id', label: 'Identity', w: 140 },
        ],
      });
      lv.setRows([{ name: 'DefaultAppPool', status: running ? 'Started' : 'Stopped', clr: 'v4.0', pipe: 'Integrated', id: 'ApplicationPoolIdentity' }]);
      center.append(h('div', { class: 'panehead' }, h('b', null, 'Application Pools')), lv.el);
      return;
    }

    if (curNode === 'logs') {
      const logDir = 'C:\\inetpub\\logs\\LogFiles\\W3SVC1';
      const dn = getNode(logDir);
      const files = dn && dn.d ? Object.values(dn.c) : [];
      const latest = files[files.length - 1];
      center.append(
        h('div', { class: 'panehead' }, h('b', null, 'W3C Access Logs'), h('span', { class: 'muted' }, 'C:\\inetpub\\logs\\LogFiles\\W3SVC1')),
        h('div', { class: 'intro' },
          h('p', { class: 'small muted' }, 'Every HTTP request from Edge, curl, or Invoke-WebRequest to localhost / WINLAB-PC is recorded below:'),
          h('pre', { class: 'selectable', style: { background: 'var(--panel)', border: '1px solid var(--line-d)', padding: '12px', borderRadius: '6px', fontSize: '12px', fontFamily: 'Consolas,monospace', overflowX: 'auto', minHeight: '240px', margin: 0 } },
            latest && latest.text ? latest.text : '(No HTTP requests logged yet. Click "Browse *:80 (http)" on the right or run "curl http://localhost" in Command Prompt!)')));
      return;
    }

    const dirCk = h('input', { type: 'checkbox', checked: !!cfg.dirBrowse });
    dirCk.addEventListener('change', () => { cfg.dirBrowse = dirCk.checked; saveState(); });
    const wwwNode = getNode(cfg.root);
    const files = wwwNode && wwwNode.d ? Object.values(wwwNode.c) : [];
    center.append(
      h('div', { class: 'panehead' }, h('b', null, 'Default Web Site Home'), h('span', { class: 'muted' }, `http://*:${cfg.port}`)),
      h('div', { class: 'intro' },
        h('div', { class: 'card stack', style: { marginBottom: '14px' } },
          h('div', { class: 'kv' },
            'Service (W3SVC):', h('b', { style: { color: running ? '#15803d' : '#b91c1c' } }, running ? 'Running (Started)' : 'Stopped'),
            'Physical Path:', cfg.root,
            'HTTP Binding:', `http://*:${cfg.port}`,
            'Firewall HTTP-In Rule:', ST.cfg.fw.rules['World Wide Web Services (HTTP Traffic-In)'] ? 'Allowed' : 'Blocked on LAN'),
          h('label', { class: 'ck', style: { marginTop: '6px' } }, dirCk, 'Enable Directory Browsing when index.html is missing')),
        h('h4', { style: { margin: '10px 0 6px' } }, `Files in ${cfg.root} (${files.length})`),
        h('div', { class: 'card stack' },
          files.map(f => h('div', { class: 'row', style: { justifyContent: 'space-between' } },
            h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '6px', minWidth: 0 } }, icon(fileIcon(f)), h('b', null, f.n), h('span', { class: 'muted small' }, `(${fmtSize(fileSize(f))})`)),
            h('button', { class: 'btn sm', onclick: () => launchApp('npp', { args: joinPath(cfg.root, f.n) }) }, 'Edit in Notepad++'))))));
  }

  win.on('svc', draw);
  win.on('fs', draw);
  win.on('cfg', draw);
  draw();
  return win;
}

// ===== 6) Interactive Windows Network Diagnostics (Troubleshooter) =====
function analyzeNetworkProblems() {
  const issues = [];
  const rc = routerCfg();
  if (ST.dev.removed.nic) {
    issues.push({
      title: 'Network hardware driver is missing or uninstalled',
      detail: `${HW.nic} was removed from Device Manager.`,
      fixTitle: 'Scan for hardware changes and reinstall the network adapter',
      fix: () => scanHardware(),
    });
    return issues;
  }
  if (!nicUp()) {
    issues.push({
      title: 'The "Ethernet" adapter is disabled',
      detail: 'Network connectivity is unavailable because the Ethernet adapter is administratively disabled.',
      fixTitle: 'Enable the "Ethernet" network adapter',
      fix: () => setDeviceEnabled('nic', true),
    });
    return issues;
  }
  const n = netIf();
  if (ST.net.dhcp && ST.net.released) {
    if (!rc.dhcpEnabled) {
      issues.push({
        title: 'DHCP server (192.168.1.1) is not responding',
        detail: 'DHCP is disabled on router.lan (192.168.1.1), so WINLAB-PC could not obtain an IP address automatically.',
        fixTitle: 'Re-enable Router DHCP Server and renew IPv4 lease',
        fix: () => { rc.dhcpEnabled = true; dhcpRenew(); },
      });
    } else {
      issues.push({
        title: '"Ethernet" doesn\'t have a valid IP configuration (DHCP lease released)',
        detail: 'The adapter\'s IPv4 lease was released with ipconfig /release.',
        fixTitle: 'Renew the IPv4 address lease (ipconfig /renew)',
        fix: () => dhcpRenew(),
      });
    }
    return issues;
  }
  if (n.hasIp && LAN[n.ip]) {
    issues.push({
      title: `Windows has detected an IP address conflict (${n.ip})`,
      detail: `Another device on the network (${LAN[n.ip].name}, MAC ${LAN[n.ip].mac.toUpperCase()}) is already using ${n.ip}.`,
      fixTitle: 'Reset Ethernet to obtain an IP address automatically (DHCP)',
      fix: () => { rc.dhcpEnabled = true; setIpConfig({ dhcp: true }); },
    });
  }
  if (!sameNet(n.ip, ROUTER, n.mask) || n.mask !== '255.255.255.0') {
    issues.push({
      title: `"Ethernet" IPv4 subnet (${n.ip} / ${n.mask}) cannot reach the local LAN (192.168.1.0/24)`,
      detail: `The router resides on 192.168.1.1/24, so ${n.ip} cannot communicate with the gateway.`,
      fixTitle: 'Restore automatic DHCP IPv4 settings (192.168.1.x / 255.255.255.0)',
      fix: () => { rc.dhcpEnabled = true; setIpConfig({ dhcp: true }); },
    });
  } else if (!gwWorks(n)) {
    issues.push({
      title: 'The default gateway is not available',
      detail: `Default gateway is set to "${n.gw || '(blank)'}", but the LAN router is at ${ROUTER}.`,
      fixTitle: `Set default gateway to ${ROUTER}`,
      fix: () => setIpConfig({ ip: n.ip, mask: n.mask, gw: ROUTER, dns: n.dns.length ? n.dns : [ROUTER] }),
    });
  }
  const nAfter = netIf();
  if (gwWorks(nAfter) && !nAfter.dns.some(d => dnsReachable(d, nAfter))) {
    issues.push({
      title: 'Your computer appears to be correctly configured, but the DNS server is not responding',
      detail: `Configured DNS (${nAfter.dns.join(', ') || 'none'}) is unreachable or invalid.`,
      fixTitle: `Configure DNS server to ${ROUTER} (router.lan) and 8.8.8.8`,
      fix: () => { ST.net.dnsManual = null; setDnsServers([ROUTER, '8.8.8.8']); },
    });
  }
  return issues;
}

function openNetTroubleshooter(parent) {
  return dialogWin({ title: 'Windows Network Diagnostics', parent, icon: 'network', w: 490, h: 350, build(win, done) {
    const box = h('div', { class: 'ntdiag' });
    win.body.appendChild(box);

    function showResults() {
      clear(box);
      const issues = analyzeNetworkProblems();
      if (!issues.length) {
        box.append(
          h('h2', null, 'Troubleshooting couldn\'t identify the problem'),
          h('div', { class: 'issue-box' },
            h('div', { class: 'row' }, icon('ok'), h('b', null, 'Ethernet is connected and working properly.')),
            h('div', { class: 'small muted' }, `IPv4: ${netIf().ip}  ·  Gateway: ${netIf().gw}  ·  DNS: ${netIf().dns.join(', ')}`)),
          h('div', { style: { flex: 1 } }),
          h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: () => done(true) }, 'Close the troubleshooter')));
        return;
      }
      const first = issues[0];
      box.append(
        h('h2', null, 'Problems found'),
        h('div', { class: 'issue-box' },
          h('div', { class: 'row' }, icon('warn'), h('b', null, first.title)),
          h('div', { class: 'small muted' }, first.detail)),
        h('div', { class: 'fix-card', onclick: async () => {
          const ok = await adminDo(() => { first.fix(); return true; }, win);
          if (!ok) return;
          clear(box).append(
            h('h2', null, 'Troubleshooting has completed'),
            h('div', { class: 'issue-box' },
              h('div', { class: 'row' }, icon('ok'), h('b', null, first.title + ' — Fixed')),
              h('div', { class: 'small muted' }, 'Applied fix: ' + first.fixTitle)),
            h('div', { style: { flex: 1 } }),
            h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: () => done(true) }, 'Close')));
        } },
          h('b', null, '→ Apply this fix (Administrator)'),
          h('span', { class: 'small muted' }, first.fixTitle)),
        h('div', { style: { flex: 1 } }),
        h('div', { class: 'btns' }, h('button', { class: 'btn', onclick: () => done(false) }, 'Cancel')));
    }

    box.append(
      h('h2', null, 'Detecting problems...'),
      h('div', { class: 'small muted' }, 'Checking network adapter, DHCP lease, default gateway (192.168.1.1), and DNS resolution...'),
      h('div', { class: 'prog' }, h('i', { style: { width: '65%' } })));
    setTimeout(() => { if (!win.closed) showResults(); }, 350);
  } });
}
