// ---------- network model ----------
const ip2n = ip => ip.split('.').reduce((a, x) => (a << 8 >>> 0) + (+x), 0) >>> 0;
const isIp = s => /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.test(s) && s.split('.').every(x => +x <= 255);
const sameNet = (a, b, m) => (ip2n(a) & ip2n(m)) === (ip2n(b) & ip2n(m));
const maskBits = m => ip2n(m).toString(2).split('').filter(x => x === '1').length;
const bitsMask = b => [0, 1, 2, 3].map(i => (b >= (i + 1) * 8 ? 255 : b <= i * 8 ? 0 : 256 - Math.pow(2, 8 - (b - i * 8)))).join('.');
const ROUTER = '192.168.1.1';
const LAN = {
  '192.168.1.1': { name: 'router.lan', ping: true, ttl: 64, rtt: 1, mac: 'a4-2b-b0-5c-1e-77' },
  '192.168.1.20': { name: 'printer.lan', ping: true, ttl: 64, rtt: 3, mac: '00-1b-a9-7e-21-04' },
  '192.168.1.42': { name: 'phone.lan', ping: false, ttl: 64, rtt: 9, mac: '6a-3f-11-c2-90-dd' },
  '192.168.1.50': { name: 'student-laptop.lan', ping: true, ttl: 64, rtt: 2, mac: '3c-22-fb-8a-41-6e' },
  '192.168.1.30': { name: 'nas.lan', ping: true, ttl: 64, rtt: 1, mac: '00-11-32-a8-5e-0c' },
};
// the student's own computer (the Remote Desktop client in the lab)
const RDP_CLIENT = { ws: 'STUDENT-LAPTOP', ip: '192.168.1.50', mask: '255.255.255.0' };
// public names -> ip (what the lab's DNS knows); ttl/rtt/hops for ping/tracert
const WORLD = {
  'google.com': '142.250.187.110', 'www.google.com': '142.250.187.100', 'microsoft.com': '20.70.246.20', 'www.microsoft.com': '23.45.122.82',
  'bing.com': '13.107.21.200', 'www.bing.com': '13.107.21.200', 'github.com': '140.82.121.4', 'wikipedia.org': '185.15.59.224', 'www.wikipedia.org': '185.15.59.224',
  'example.com': '93.184.215.14', 'www.example.com': '93.184.215.14', 'cloudflare.com': '104.16.132.229', 'one.one.one.one': '1.1.1.1', 'dns.google': '8.8.8.8',
  'youtube.com': '142.250.187.142', 'www.youtube.com': '142.250.187.142', 'facebook.com': '157.240.9.35', 'amazon.com': '52.94.236.248', 'linkedin.com': '13.107.42.14',
  'windowsupdate.microsoft.com': '13.107.4.50', 'login.microsoftonline.com': '20.190.160.20', 'onedrive.live.com': '13.107.42.13', 'time.windows.com': '168.61.215.74',
  'testmyids.com': '31.3.245.133', 'scanme.nmap.org': '45.33.32.156', 'kali.org': '104.18.4.159', 'www.kali.org': '104.18.4.159', 'owasp.org': '104.22.27.77',
};
const HOSTINFO = {
  '142.250.187.110': { ptr: 'sof02s48-in-f14.1e100.net', ttl: 117, rtt: 24, ping: true, hops: 9 }, '142.250.187.100': { ptr: 'sof02s48-in-f4.1e100.net', ttl: 117, rtt: 24, ping: true, hops: 9 },
  '142.250.187.142': { ptr: 'sof02s48-in-f14.1e100.net', ttl: 117, rtt: 25, ping: true, hops: 9 },
  '20.70.246.20': { ttl: 108, rtt: 160, ping: false, hops: 14 }, '23.45.122.82': { ptr: 'a23-45-122-82.deploy.static.akamaitechnologies.com', ttl: 57, rtt: 18, ping: true, hops: 8 },
  '13.107.21.200': { ttl: 117, rtt: 21, ping: true, hops: 10 }, '140.82.121.4': { ptr: 'lb-140-82-121-4-fra.github.com', ttl: 52, rtt: 41, ping: false, hops: 11 },
  '185.15.59.224': { ptr: 'text-lb.esams.wikimedia.org', ttl: 56, rtt: 52, ping: true, hops: 12 }, '93.184.215.14': { ttl: 52, rtt: 98, ping: true, hops: 13 },
  '104.16.132.229': { ttl: 58, rtt: 19, ping: true, hops: 8 }, '1.1.1.1': { ptr: 'one.one.one.one', ttl: 58, rtt: 14, ping: true, hops: 7 }, '8.8.8.8': { ptr: 'dns.google', ttl: 117, rtt: 19, ping: true, hops: 8 },
  '9.9.9.9': { ptr: 'dns9.quad9.net', ttl: 57, rtt: 22, ping: true, hops: 8 },
  '157.240.9.35': { ptr: 'edge-star-mini-shv-01-sof1.facebook.com', ttl: 56, rtt: 30, ping: true, hops: 10 }, '52.94.236.248': { ttl: 240, rtt: 120, ping: false, hops: 15 },
  '13.107.42.14': { ttl: 117, rtt: 23, ping: true, hops: 10 }, '13.107.4.50': { ttl: 117, rtt: 21, ping: true, hops: 10 }, '20.190.160.20': { ttl: 110, rtt: 34, ping: false, hops: 12 },
  '13.107.42.13': { ttl: 117, rtt: 22, ping: true, hops: 10 }, '168.61.215.74': { ttl: 108, rtt: 150, ping: false, hops: 14 }, '31.3.245.133': { ttl: 50, rtt: 60, ping: true, hops: 12 },
  '45.33.32.156': { ptr: 'scanme.nmap.org', ttl: 50, rtt: 170, ping: true, hops: 15 }, '104.18.4.159': { ttl: 58, rtt: 20, ping: true, hops: 8 }, '104.22.27.77': { ttl: 58, rtt: 20, ping: true, hops: 8 },
  '204.79.197.200': { ptr: 'a-0001.a-msedge.net', ttl: 117, rtt: 21, ping: true, hops: 10 }, '20.10.31.115': { ttl: 110, rtt: 40, ping: false, hops: 12 },
};
const DNS_SERVERS = { '192.168.1.1': 'router.lan', '8.8.8.8': 'dns.google', '8.8.4.4': 'dns.google', '1.1.1.1': 'one.one.one.one', '1.0.0.1': 'one.one.one.one', '9.9.9.9': 'dns9.quad9.net' };
const ISP_HOPS = [['100.64.0.1', ''], ['10.48.12.1', 'core1.metro.isp-backbone.net'], ['10.48.0.9', 'edge2.metro.isp-backbone.net'], ['198.51.100.17', 'ix-fra.transit.net'], ['198.51.100.90', 'be-12.fra.transit.net'], ['203.0.113.5', ''], ['203.0.113.44', 'peer.cdn-edge.net'], ['192.0.2.33', ''], ['192.0.2.81', ''], ['192.0.2.129', ''], ['192.0.2.200', ''], ['198.18.0.11', ''], ['198.18.1.4', ''], ['198.18.2.9', '']];

function routerCfg() {
  if (!ST) return { dhcpEnabled: true, dhcpStart: '192.168.1.100', dhcpEnd: '192.168.1.199', dhcpDns: '192.168.1.1', leaseHours: 24, icmpPing: true, adminUser: 'admin', adminPw: 'admin', wanIp: '100.64.0.14', wanMask: '255.255.255.0', wanGw: '100.64.0.1', portFwd: [] };
  ST.router = ST.router || {
    ssid: 'WinLab-Corp-5G', adminUser: 'admin', adminPw: 'admin',
    wanIp: '100.64.0.14', wanMask: '255.255.255.0', wanGw: '100.64.0.1',
    dhcpEnabled: true, dhcpStart: '192.168.1.100', dhcpEnd: '192.168.1.199', dhcpDns: '192.168.1.1', leaseHours: 24,
    icmpPing: true,
    portFwd: [{ id: 'pf1', name: 'IIS-Web', proto: 'TCP', extPort: 8080, intIp: '192.168.1.105', intPort: 80, enabled: false }],
  };
  return ST.router;
}

// ---------- packet capture ring buffer (pktmon.exe & future Wireshark core) ----------
function pktState() {
  RT.pktmon = RT.pktmon || { running: false, startedAt: 0, seq: 0, pkts: [], dropped: 0, filters: [], etlPath: null };
  return RT.pktmon;
}
function pktMacOf(ip) {
  if (!ip || ip === '127.0.0.1' || ip === '::1') return '00-00-00-00-00-00';
  const n = netIf();
  if (n.hasIp && ip === n.ip) return HW.mac.toUpperCase();
  if (LAN[ip]) return LAN[ip].mac.toUpperCase();
  if (ip === '255.255.255.255') return 'FF-FF-FF-FF-FF-FF';
  return LAN[ROUTER].mac.toUpperCase();
}
function pktCapture(o) {
  const pm = pktState();
  if (!pm.running) return;
  const pr = String(o.proto || 'TCP').toUpperCase();
  const l4 = o.l4Proto || (pr === 'ARP' ? 'ARP' : pr === 'ICMP' ? 'ICMP' : (['UDP', 'DNS', 'DHCP', 'NTP', 'SNMP', 'RIP'].includes(pr) ? 'UDP' : 'TCP'));
  const pkt = {
    no: ++pm.seq,
    ts: Date.now(),
    iface: o.iface || 'Ethernet0',
    proto: o.proto || 'TCP',
    l4Proto: l4,
    srcIp: o.srcIp || (netIf().ip || '0.0.0.0'),
    dstIp: o.dstIp || '0.0.0.0',
    srcPort: o.srcPort || null,
    dstPort: o.dstPort || null,
    srcMac: o.srcMac || pktMacOf(o.srcIp || netIf().ip),
    dstMac: o.dstMac || pktMacOf(o.dstIp),
    vlan: o.vlan || 0,
    ttl: o.ttl || 128,
    device: o.device || '',
    flags: o.flags || '',
    len: o.len || 64,
    info: o.info || '',
    payload: o.payload || '',
    dropped: !!o.dropped,
  };
  if (pm.filters.length) {
    const match = pm.filters.some(f => {
      if (f.proto && lc(f.proto) !== lc(pkt.proto)) return false;
      if (f.ip && pkt.srcIp !== f.ip && pkt.dstIp !== f.ip) return false;
      if (f.port && pkt.srcPort !== +f.port && pkt.dstPort !== +f.port) return false;
      return true;
    });
    if (!match) return;
  }
  if (pm.pkts.length >= 2000) pm.pkts.shift();
  pm.pkts.push(pkt);
  bus.emit('pkt', pkt);
  return pkt;
}
function pktTcpFlow(srcIp, srcPort, dstIp, dstPort, appProto, reqInfo, resInfo, reqLen = 180, resLen = 540, reqPayload = '', resPayload = '') {
  pktCapture({ proto: 'TCP', l4Proto: 'TCP', srcIp, srcPort, dstIp, dstPort, flags: 'S', len: 66, info: `${srcPort} -> ${dstPort} [SYN] Seq=0 Win=64240 Len=0 MSS=1460` });
  pktCapture({ proto: 'TCP', l4Proto: 'TCP', srcIp: dstIp, srcPort: dstPort, dstIp: srcIp, dstPort: srcPort, flags: 'S.', len: 66, info: `${dstPort} -> ${srcPort} [SYN, ACK] Seq=0 Ack=1 Win=65535 Len=0` });
  pktCapture({ proto: 'TCP', l4Proto: 'TCP', srcIp, srcPort, dstIp, dstPort, flags: '.', len: 54, info: `${srcPort} -> ${dstPort} [ACK] Seq=1 Ack=1 Win=64240 Len=0` });
  if (reqInfo) pktCapture({ proto: appProto || 'TCP', l4Proto: 'TCP', srcIp, srcPort, dstIp, dstPort, flags: 'P.', len: 54 + (reqPayload ? reqPayload.length : reqLen), info: reqInfo, payload: reqPayload || '' });
  if (resInfo) pktCapture({ proto: appProto || 'TCP', l4Proto: 'TCP', srcIp: dstIp, srcPort: dstPort, dstIp: srcIp, dstPort: srcPort, flags: 'P.', len: 54 + (resPayload ? resPayload.length : resLen), info: resInfo, payload: resPayload || '' });
  if (typeof sysmonNetConn === 'function') sysmonNetConn(srcIp, srcPort, dstIp, dstPort, 'tcp', appProto || 'TCP');
}

function nicUp() { return !ST.dev.disabled.nic && !ST.dev.removed.nic; }
function netIf() {
  const up = nicUp();
  const hasIp = up && !(ST.net.dhcp && ST.net.released);
  return { up, hasIp, ip: hasIp ? ST.net.ip : null, mask: hasIp ? ST.net.mask : null, gw: hasIp ? ST.net.gw : '', dns: hasIp ? ST.net.dns.filter(Boolean) : [], dhcp: ST.net.dhcp };
}
function gwWorks(n) { return n.hasIp && n.gw === ROUTER && sameNet(n.ip, n.gw, n.mask); }
function netStatus() {
  const n = netIf();
  if (!n.up) return 'off';
  if (!n.hasIp) return 'noip';
  if (!gwWorks(n)) return 'nointernet';
  if (!n.dns.some(d => dnsReachable(d, n))) return 'nointernet';
  return 'ok';
}
function dnsReachable(d, n) {
  n = n || netIf();
  if (!n.hasIp) return false;
  if (d === ROUTER) return sameNet(n.ip, d, n.mask);
  return !!DNS_SERVERS[d] && gwWorks(n);
}
// reach an IPv4 address: { ok, ttl, rtt } or { err: 'general'|'unreach'|'timeout', from }
function reach(ip) {
  const n = netIf();
  if (ip.startsWith('127.')) return { ok: true, ttl: 128, rtt: 0 };
  if (!n.up || !n.hasIp) return { err: 'general' };
  if (ip === n.ip) return { ok: true, ttl: 128, rtt: 0 };
  if (sameNet(ip, n.ip, n.mask)) {
    const h = LAN[ip] && sameNet(ip, ROUTER, '255.255.255.0') ? LAN[ip] : null;
    if (!h) return { err: 'unreach', from: n.ip };
    addArp(ip, h.mac);
    if (ip === ROUTER && routerCfg().icmpPing === false) return { err: 'timeout' };
    return h.ping ? { ok: true, ttl: h.ttl, rtt: h.rtt } : { err: 'timeout' };
  }
  if (!n.gw) return { err: 'general' };
  if (!sameNet(n.gw, n.ip, n.mask) || n.gw !== ROUTER) return { err: 'unreach', from: n.ip };
  addArp(ROUTER, LAN[ROUTER].mac);
  const h = HOSTINFO[ip];
  if (!h) return { err: 'timeout' };
  return h.ping ? { ok: true, ttl: h.ttl, rtt: h.rtt } : { err: 'timeout' };
}
function addArp(ip, mac) {
  RT.arp = RT.arp || {};
  const isNew = !RT.arp[ip];
  RT.arp[ip] = mac;
  if (isNew && netIf().hasIp) {
    const myIp = netIf().ip;
    const myMac = HW.mac.toUpperCase();
    const tgtMac = mac.toUpperCase();
    pktCapture({ proto: 'ARP', l4Proto: 'ARP', srcIp: myIp, dstIp: ip, srcMac: myMac, dstMac: 'FF-FF-FF-FF-FF-FF', len: 42, info: `Who has ${ip}? Tell ${myIp}`, payload: `ARP Request (Broadcast): Sender ${myIp} (${myMac}) asks Who has ${ip}?` });
    pktCapture({ proto: 'ARP', l4Proto: 'ARP', srcIp: ip, dstIp: myIp, srcMac: tgtMac, dstMac: myMac, len: 42, info: `${ip} is at ${tgtMac}`, payload: `ARP Reply (Unicast): ${ip} is at ${tgtMac}` });
  }
}
function hostsEntries() {
  const n = getNode('C:\\Windows\\System32\\drivers\\etc\\hosts');
  if (!n || n.text == null) return [];
  const out = [];
  for (const line of n.text.split(/\r?\n/)) {
    const s = line.replace(/#.*/, '').trim();
    if (!s) continue;
    const [ip, ...names] = s.split(/\s+/);
    if (!isIp(ip) && !/^[0-9a-f:]+$/i.test(ip)) continue;
    for (const nm of names) out.push({ ip, name: lc(nm) });
  }
  return out;
}
// name resolution like Windows: hosts file -> DNS cache -> DNS server
function resolveName(name, opts = {}) {
  name = lc(String(name).replace(/\.$/, ''));
  if (isIp(name)) return { ip: name, via: 'ip' };
  if (name === 'localhost') return { ip: '::1', v6: true, via: 'local' };
  if (name === lc(ST.hostname)) return netIf().hasIp ? { ip: HW.ll6.replace(/%.*/, ''), v6: true, scope: '%12', via: 'local' } : { ip: '::1', v6: true, via: 'local' };
  if (!opts.noHosts) {
    const h = hostsEntries().find(e => e.name === name);
    if (h) { cacheDns(name, h.ip, 'hosts'); return { ip: h.ip, via: 'hosts', v6: !isIp(h.ip) }; }
    const c = (RT.dnsCache || []).find(e => e.name === name && e.exp > Date.now());
    if (c && c.ip) return { ip: c.ip, via: 'cache' };
  }
  const n = netIf();
  const server = n.dns.find(d => dnsReachable(d, n));
  if (!server) return { err: 'timeout' };
  const sp = randInt(50000, 64999);
  const txId = '0x' + hex(randInt(0x1000, 0xffff), 4);
  pktCapture({ proto: 'DNS', l4Proto: 'UDP', srcIp: n.ip, srcPort: sp, dstIp: server, dstPort: 53, len: 74, info: `Standard query ${txId} A ${name}`, payload: `DNS Standard Query ${txId}\nQuestion: ${name} IN A` });
  const local = Object.entries(LAN).find(([, v]) => v.name === name || v.name.split('.')[0] === name);
  const ip = WORLD[name] || (local ? local[0] : null);
  if (!ip) {
    pktCapture({ proto: 'DNS', l4Proto: 'UDP', srcIp: server, srcPort: 53, dstIp: n.ip, dstPort: sp, len: 92, info: `Standard query response ${txId} No such name A ${name}`, payload: `DNS Standard Query Response ${txId}\nReply code: Non-existent domain (NXDOMAIN)\nQuestion: ${name} IN A` });
    if (typeof sysmonDnsQuery === 'function') sysmonDnsQuery(name, '', '9003');
    return { err: 'nx', server };
  }
  pktCapture({ proto: 'DNS', l4Proto: 'UDP', srcIp: server, srcPort: 53, dstIp: n.ip, dstPort: sp, len: 90, info: `Standard query response ${txId} A ${name} -> ${ip}`, payload: `DNS Standard Query Response ${txId}\nQuestion: ${name} IN A\nAnswer: ${name} IN A ${ip} (TTL 300)` });
  if (typeof sysmonDnsQuery === 'function') sysmonDnsQuery(name, ip, '0');
  if (!opts.noHosts) cacheDns(name, ip, 'dns');
  return { ip, via: 'dns', server };
}
function cacheDns(name, ip, src) {
  RT.dnsCache = (RT.dnsCache || []).filter(e => e.name !== name);
  RT.dnsCache.push({ name, ip, src, exp: src === 'hosts' ? Infinity : Date.now() + 300000, ttl: src === 'hosts' ? 86400 : 300 });
}
function ptrName(ip) {
  if (LAN[ip]) return LAN[ip].name;
  if (HOSTINFO[ip] && HOSTINFO[ip].ptr) return HOSTINFO[ip].ptr;
  return null;
}
function traceHops(ip) {
  const n = netIf();
  const hops = [];
  if (sameNet(ip, n.ip, n.mask)) return [{ ip, name: ptrName(ip), rtt: 1 }];
  hops.push({ ip: ROUTER, name: 'router.lan', rtt: 1 });
  const h = HOSTINFO[ip];
  const count = h ? h.hops - 1 : 30;
  for (let i = 0; i < count && hops.length < 30; i++) {
    if (!h && i >= 5) { hops.push({ timeout: true }); continue; }
    const isp = ISP_HOPS[i % ISP_HOPS.length];
    if (i === 0) hops.push({ timeout: true });
    else hops.push({ ip: isp[0], name: isp[1], rtt: Math.round(6 + i * ((h ? h.rtt : 40) / Math.max(1, count))) });
  }
  if (h) hops.push(h.ping ? { ip, name: h.ptr, rtt: h.rtt } : { timeout: true });
  return hops;
}
// connections for netstat (built from what is running)
function connections() {
  const out = [];
  const n = netIf();
  const P = name => RT.procs.find(p => lc(p.name) === name);
  const S = svc => svcProc(svc);
  const add = (proto, la, ra, state, p) => { if (p) out.push({ proto, la, ra, state, pid: p.pid, name: p.name, svc: (p.svcs || [])[0] }); };
  const sys = procByPid(4);
  add('TCP', '0.0.0.0:135', '0.0.0.0:0', 'LISTENING', S('RpcEptMapper') || S('RpcSs'));
  if (RT.svc.W3SVC === 'Running') {
    const iisPort = (ST.iis && ST.iis.port) || 80;
    add('TCP', `0.0.0.0:${iisPort}`, '0.0.0.0:0', 'LISTENING', S('W3SVC') || sys);
  }
  add('TCP', '0.0.0.0:445', '0.0.0.0:0', 'LISTENING', RT.svc.LanmanServer === 'Running' ? sys : null);
  if (ST.cfg.rdp && RT.svc.TermService === 'Running') add('TCP', `0.0.0.0:${ST.cfg.rdpPort}`, '0.0.0.0:0', 'LISTENING', S('TermService'));
  const rs = RT.session && RT.session.remote;
  if (rs && n.hasIp) add('TCP', `${n.ip}:${rs.lport}`, `${rs.ip}:${rs.port}`, 'ESTABLISHED', S('TermService'));
  // SMB runs in the kernel (PID 4 "System"): the laptop connected to our shares, and our mapped NAS drives
  if (RT.smbIn && n.hasIp) add('TCP', `${n.ip}:445`, `${RDP_CLIENT.ip}:${RT.smbIn.port}`, 'ESTABLISHED', sys);
  if (n.hasIp && ST.netuse) for (const m of ST.netuse) if (/^\\\\nas\\/i.test(m.unc) && sameNet(n.ip, '192.168.1.30', n.mask)) add('TCP', `${n.ip}:${m.port || 49870}`, '192.168.1.30:445', 'ESTABLISHED', sys);
  add('TCP', '0.0.0.0:5040', '0.0.0.0:0', 'LISTENING', S('Themes'));
  add('TCP', '0.0.0.0:49664', '0.0.0.0:0', 'LISTENING', P('lsass.exe'));
  add('TCP', '0.0.0.0:49665', '0.0.0.0:0', 'LISTENING', P('wininit.exe'));
  add('TCP', '0.0.0.0:49666', '0.0.0.0:0', 'LISTENING', S('EventLog'));
  add('TCP', '0.0.0.0:49667', '0.0.0.0:0', 'LISTENING', S('Schedule'));
  add('TCP', '0.0.0.0:49668', '0.0.0.0:0', 'LISTENING', S('Spooler'));
  add('TCP', '0.0.0.0:49669', '0.0.0.0:0', 'LISTENING', P('services.exe'));
  if (n.hasIp) add('TCP', `${n.ip}:139`, '0.0.0.0:0', 'LISTENING', sys);
  if (netStatus() === 'ok') {
    RT.ports = RT.ports || {};
    const port = k => RT.ports[k] || (RT.ports[k] = randInt(49700, 64999));
    add('TCP', `${n.ip}:${port('od')}`, '20.190.160.20:443', 'ESTABLISHED', P('onedrive.exe'));
    add('TCP', `${n.ip}:${port('sh')}`, '204.79.197.200:443', 'ESTABLISHED', P('searchhost.exe'));
    add('TCP', `${n.ip}:${port('mp')}`, '20.10.31.115:443', 'ESTABLISHED', P('msmpeng.exe'));
    if (RT.svc.wuauserv === 'Running') add('TCP', `${n.ip}:${port('wu')}`, '13.107.4.50:443', 'ESTABLISHED', S('wuauserv'));
    if (RT.svc.wuauserv === 'Running') add('TCP', `${n.ip}:${port('wu2')}`, '13.107.4.50:80', 'TIME_WAIT', { pid: 0, name: 'System Idle Process' });
  }
  add('UDP', '0.0.0.0:500', '*:*', '', S('iphlpsvc'));
  add('UDP', '0.0.0.0:5353', '*:*', '', S('Dnscache'));
  add('UDP', '0.0.0.0:5355', '*:*', '', S('Dnscache'));
  if (n.hasIp) { add('UDP', `${n.ip}:137`, '*:*', '', sys); add('UDP', `${n.ip}:138`, '*:*', '', sys); }
  add('UDP', '127.0.0.1:1900', '*:*', '', S('SENS'));
  return out;
}
// DHCP
function dhcpRelease() {
  if (!ST.net.dhcp) return false;
  if (nicUp() && ST.net.ip && !ST.net.released) {
    const myMac = HW.mac.toUpperCase();
    const gwMac = LAN[ROUTER].mac.toUpperCase();
    pktCapture({
      proto: 'DHCP', l4Proto: 'UDP', srcIp: ST.net.ip, srcPort: 68, dstIp: ROUTER, dstPort: 67,
      srcMac: myMac, dstMac: gwMac, len: 300,
      info: `DHCP Release  - Releasing ${ST.net.ip}`,
      payload: `DHCP Message Type: DHCP Release (7)\nClient IP Address: ${ST.net.ip}\nClient MAC Address: ${myMac}\nServer Identifier: ${ROUTER}`,
    });
  }
  ST.net.released = true; RT.dnsCache = []; netChanged(); return true;
}
function dhcpRenew() {
  if (!ST.net.dhcp || !nicUp()) return false;
  const rc = routerCfg();
  const myMac = HW.mac.toUpperCase();
  const gwMac = LAN[ROUTER].mac.toUpperCase();
  const xid = '0x' + hex(randInt(0x10000000, 0xffffffff), 8);
  pktCapture({
    proto: 'DHCP', l4Proto: 'UDP', srcIp: '0.0.0.0', srcPort: 68, dstIp: '255.255.255.255', dstPort: 67,
    srcMac: myMac, dstMac: 'FF-FF-FF-FF-FF-FF', len: 342,
    info: `DHCP Discover - Transaction ID ${xid}`,
    payload: `DHCP Message Type: DHCP Discover (1)\nTransaction ID: ${xid}\nClient MAC: ${myMac}\nHost Name: ${ST.hostname}\nParameter Request List: Subnet Mask (1), Router (3), DNS (6)`,
  });
  if (!rc.dhcpEnabled) {
    ST.net.released = true;
    netChanged();
    return false;
  }
  let leaseIp = '192.168.1.105';
  if (isIp(rc.dhcpStart) && isIp(rc.dhcpEnd)) {
    const s = ip2n(rc.dhcpStart), e = ip2n(rc.dhcpEnd), def = ip2n('192.168.1.105');
    if (def < s || def > e) {
      let pick = s;
      while (pick <= e) {
        const cand = [(pick >>> 24) & 255, (pick >>> 16) & 255, (pick >>> 8) & 255, pick & 255].join('.');
        if (!LAN[cand] && cand !== ROUTER) { leaseIp = cand; break; }
        pick++;
      }
    }
  }
  const dnsVal = rc.dhcpDns && isIp(rc.dhcpDns) ? rc.dhcpDns : ROUTER;
  pktCapture({
    proto: 'DHCP', l4Proto: 'UDP', srcIp: ROUTER, srcPort: 67, dstIp: '255.255.255.255', dstPort: 68,
    srcMac: gwMac, dstMac: 'FF-FF-FF-FF-FF-FF', len: 342,
    info: `DHCP Offer    - ${leaseIp} (${xid})`,
    payload: `DHCP Message Type: DHCP Offer (2)\nTransaction ID: ${xid}\nYour IP Address: ${leaseIp}\nSubnet Mask: 255.255.255.0\nRouter: ${ROUTER}\nDNS Server: ${dnsVal}\nServer Identifier: ${ROUTER}`,
  });
  pktCapture({
    proto: 'DHCP', l4Proto: 'UDP', srcIp: '0.0.0.0', srcPort: 68, dstIp: '255.255.255.255', dstPort: 67,
    srcMac: myMac, dstMac: 'FF-FF-FF-FF-FF-FF', len: 342,
    info: `DHCP Request  - ${leaseIp} (${xid})`,
    payload: `DHCP Message Type: DHCP Request (3)\nTransaction ID: ${xid}\nRequested IP Address: ${leaseIp}\nServer Identifier: ${ROUTER}\nClient MAC: ${myMac}`,
  });
  pktCapture({
    proto: 'DHCP', l4Proto: 'UDP', srcIp: ROUTER, srcPort: 67, dstIp: leaseIp, dstPort: 68,
    srcMac: gwMac, dstMac: myMac, len: 342,
    info: `DHCP ACK      - ${leaseIp} Mask 255.255.255.0 GW ${ROUTER} (${xid})`,
    payload: `DHCP Message Type: DHCP ACK (5)\nTransaction ID: ${xid}\nYour IP Address: ${leaseIp}\nSubnet Mask: 255.255.255.0\nRouter: ${ROUTER}\nDNS Server: ${dnsVal}\nIP Lease Time: 86400s`,
  });
  pktCapture({
    proto: 'ARP', l4Proto: 'ARP', srcIp: leaseIp, dstIp: leaseIp,
    srcMac: myMac, dstMac: 'FF-FF-FF-FF-FF-FF', ttl: 1, len: 42,
    info: `Gratuitous ARP for ${leaseIp} (Request)`,
    payload: `Gratuitous ARP Announcement (RFC 5227): ${ST.hostname} (${myMac}) announces ${leaseIp}`,
  });
  ST.net.released = false; ST.net.ip = leaseIp; ST.net.mask = '255.255.255.0'; ST.net.gw = ROUTER;
  ST.net.dns = ST.net.dnsManual || [dnsVal];
  ST.net.lease = Date.now();
  netChanged(); return true;
}
function setIpConfig(o) {
  if (o.dhcp) { ST.net.dhcp = true; ST.net.released = false; dhcpRenew(); return; }
  for (const k of ['ip', 'mask']) if (!isIp(o[k])) throw new Error('The IP address you entered is not valid.');
  if (o.gw && !isIp(o.gw)) throw new Error('The default gateway you entered is not valid.');
  const dns = (o.dns || []).filter(Boolean);
  for (const d of dns) if (!isIp(d)) throw new Error('The DNS server address you entered is not valid.');
  Object.assign(ST.net, { dhcp: false, released: false, ip: o.ip, mask: o.mask, gw: o.gw || '', dns, manual: { ip: o.ip, mask: o.mask, gw: o.gw, dns } });
  if (nicUp()) {
    const myMac = HW.mac.toUpperCase();
    pktCapture({
      proto: 'ARP', l4Proto: 'ARP', srcIp: o.ip, dstIp: o.ip, srcMac: myMac, dstMac: 'FF-FF-FF-FF-FF-FF', ttl: 1, len: 42,
      info: `Gratuitous ARP for ${o.ip} (Request)`,
      payload: `Gratuitous ARP Announcement (RFC 5227): ${ST.hostname} (${myMac}) announces ${o.ip}`,
    });
  }
  RT.dnsCache = [];
  netChanged();
}
function setDnsServers(dns) { ST.net.dns = dns.filter(Boolean); RT.dnsCache = []; netChanged(); }
function netChanged() { saveState(); bus.emit('net'); }
