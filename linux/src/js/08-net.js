// ---------- network model, /etc/hosts, UFW, ss/netstat sockets ----------
const ip2n = ip => ip.split('.').reduce((a, x) => ((a << 8) >>> 0) + (+x), 0) >>> 0;
const isIp = s => /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.test(s) && s.split('.').every(x => +x <= 255);
const sameNet = (a, b, m) => (ip2n(a) & ip2n(m)) === (ip2n(b) & ip2n(m));
const maskBits = m => ip2n(m).toString(2).split('').filter(x => x === '1').length;
const bitsMask = b => [0, 1, 2, 3].map(i => (b >= (i + 1) * 8 ? 255 : b <= i * 8 ? 0 : 256 - Math.pow(2, 8 - (b - i * 8)))).join('.');
const ROUTER = '192.168.1.1';
const LAPTOP = { host: 'student-laptop', ip: '192.168.1.50', mask: '255.255.255.0', mac: '3c:22:fb:8a:41:6e', pubKey: 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIStudentLaptopLabKey student@student-laptop' };

const LAN = {
  '192.168.1.1': { name: 'router.lan', ping: true, ttl: 64, rtt: 1, mac: 'a4:2b:b0:5c:1e:77' },
  '192.168.1.20': { name: 'printer.lan', ping: true, ttl: 64, rtt: 3, mac: '00:1b:a9:7e:21:04' },
  '192.168.1.30': { name: 'nas.lan', ping: true, ttl: 64, rtt: 1, mac: '00:11:32:a8:5e:0c' },
  '192.168.1.42': { name: 'phone.lan', ping: false, ttl: 64, rtt: 9, mac: '6a:3f:11:c2:90:dd' },
  '192.168.1.50': { name: 'student-laptop.lan', ping: true, ttl: 64, rtt: 2, mac: LAPTOP.mac },
};

const WORLD = {
  'google.com': '142.250.187.110', 'www.google.com': '142.250.187.100',
  'ubuntu.com': '185.125.190.21', 'archive.ubuntu.com': '185.125.190.82', 'security.ubuntu.com': '185.125.190.83',
  'github.com': '140.82.121.4', 'wikipedia.org': '185.15.59.224', 'www.wikipedia.org': '185.15.59.224',
  'example.com': '93.184.215.14', 'cloudflare.com': '104.16.132.229', 'one.one.one.one': '1.1.1.1', 'dns.google': '8.8.8.8',
  'scanme.nmap.org': '45.33.32.156', 'kali.org': '104.18.4.159', 'owasp.org': '104.22.27.77',
};
const HOSTINFO = {
  '142.250.187.110': { ptr: 'sof02s48-in-f14.1e100.net', ttl: 117, rtt: 24, ping: true, hops: 9 },
  '142.250.187.100': { ptr: 'sof02s48-in-f4.1e100.net', ttl: 117, rtt: 24, ping: true, hops: 9 },
  '185.125.190.21': { ptr: 'canonical.ubuntu.com', ttl: 55, rtt: 38, ping: true, hops: 10 },
  '185.125.190.82': { ptr: 'archive.ubuntu.com', ttl: 55, rtt: 39, ping: true, hops: 10 },
  '185.125.190.83': { ptr: 'security.ubuntu.com', ttl: 55, rtt: 39, ping: true, hops: 10 },
  '140.82.121.4': { ptr: 'lb-140-82-121-4-fra.github.com', ttl: 52, rtt: 41, ping: false, hops: 11 },
  '185.15.59.224': { ptr: 'text-lb.esams.wikimedia.org', ttl: 56, rtt: 52, ping: true, hops: 12 },
  '93.184.215.14': { ptr: 'example.com', ttl: 52, rtt: 98, ping: true, hops: 13 },
  '104.16.132.229': { ttl: 58, rtt: 19, ping: true, hops: 8 },
  '1.1.1.1': { ptr: 'one.one.one.one', ttl: 58, rtt: 14, ping: true, hops: 7 },
  '8.8.8.8': { ptr: 'dns.google', ttl: 117, rtt: 19, ping: true, hops: 8 },
  '45.33.32.156': { ptr: 'scanme.nmap.org', ttl: 50, rtt: 170, ping: true, hops: 15 },
  '104.18.4.159': { ttl: 58, rtt: 20, ping: true, hops: 8 },
  '104.22.27.77': { ttl: 58, rtt: 20, ping: true, hops: 8 },
};
const DNS_SERVERS = { '192.168.1.1': 'router.lan', '8.8.8.8': 'dns.google', '8.8.4.4': 'dns.google', '1.1.1.1': 'one.one.one.one', '9.9.9.9': 'dns9.quad9.net' };
const ISP_HOPS = [['100.64.0.1', ''], ['10.48.12.1', 'core1.metro.isp-backbone.net'], ['10.48.0.9', 'edge2.metro.isp-backbone.net'], ['198.51.100.17', 'ix-fra.transit.net'], ['198.51.100.90', 'be-12.fra.transit.net'], ['203.0.113.5', ''], ['203.0.113.44', 'peer.cdn-edge.net']];

function nicUp() { return RT.svc && RT.svc.NetworkManager === 'active'; }
function netIf() {
  const up = nicUp();
  const hasIp = up && !ST.net.released;
  return { name: HW.nic, up, hasIp, ip: hasIp ? ST.net.ip : null, mask: hasIp ? ST.net.mask : null, gw: hasIp ? ST.net.gw : '', dns: hasIp ? (ST.net.dns || []).filter(Boolean) : [], dhcp: ST.net.dhcp };
}
function gwWorks(n) { return n.hasIp && n.gw === ROUTER && sameNet(n.ip, n.gw, n.mask); }
function dnsReachable(d, n) {
  n = n || netIf();
  if (!n.hasIp) return false;
  if (d === ROUTER) return sameNet(n.ip, d, n.mask);
  return !!DNS_SERVERS[d] && gwWorks(n);
}
function netStatus() {
  const n = netIf();
  if (!n.up) return 'off';
  if (!n.hasIp) return 'noip';
  if (!gwWorks(n) || !n.dns.some(d => dnsReachable(d, n))) return 'nointernet';
  return 'ok';
}

function reach(ip) {
  const n = netIf();
  if (ip.startsWith('127.')) return { ok: true, ttl: 64, rtt: 0.04 };
  if (!n.up || !n.hasIp) return { err: 'unreachable' };
  if (ip === n.ip) return { ok: true, ttl: 64, rtt: 0.05 };
  if (sameNet(ip, n.ip, n.mask)) {
    const h = LAN[ip] && sameNet(ip, ROUTER, '255.255.255.0') ? LAN[ip] : null;
    if (!h) return { err: 'host_unreach', from: n.ip };
    RT.arp[ip] = h.mac;
    return h.ping ? { ok: true, ttl: h.ttl, rtt: h.rtt } : { err: 'timeout' };
  }
  if (!n.gw || !sameNet(n.gw, n.ip, n.mask) || n.gw !== ROUTER) return { err: 'net_unreach' };
  RT.arp[ROUTER] = LAN[ROUTER].mac;
  const h = HOSTINFO[ip];
  if (!h) return { err: 'timeout' };
  return h.ping ? { ok: true, ttl: h.ttl, rtt: h.rtt } : { err: 'timeout' };
}

function hostsEntries() {
  const n = getNode('/etc/hosts');
  if (!n || !n.text) return [];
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

function resolveName(name, opts = {}) {
  name = lc(String(name || '').replace(/\.$/, ''));
  if (isIp(name)) return { ip: name, via: 'ip' };
  if (!opts.noHosts) {
    if (name === lc(ST.hostname)) return { ip: '127.0.1.1', via: 'hosts' };
    const h = hostsEntries().find(e => e.name === name);
    if (h) return { ip: h.ip, via: 'hosts' };
  }
  if (name === 'localhost') return { ip: '127.0.0.1', via: 'local' };
  const n = netIf();
  const server = n.dns.find(d => dnsReachable(d, n));
  if (!server) return { err: 'timeout' };
  const local = Object.entries(LAN).find(([, v]) => v.name === name || v.name.split('.')[0] === name);
  const ip = WORLD[name] || (local ? local[0] : null);
  if (!ip) return { err: 'nx', server };
  return { ip, via: 'dns', server };
}

function traceHops(ip) {
  const n = netIf(), hops = [];
  if (sameNet(ip, n.ip, n.mask)) return [{ ip, name: LAN[ip] ? LAN[ip].name : ip, rtt: 1.2 }];
  hops.push({ ip: ROUTER, name: 'router.lan', rtt: 1.1 });
  const h = HOSTINFO[ip];
  const count = h ? h.hops - 1 : 12;
  for (let i = 0; i < count; i++) {
    if (!h && i >= 4) { hops.push({ timeout: true }); continue; }
    const isp = ISP_HOPS[i % ISP_HOPS.length];
    if (i === 0) hops.push({ timeout: true });
    else hops.push({ ip: isp[0], name: isp[1] || isp[0], rtt: +(5 + i * ((h ? h.rtt : 40) / Math.max(1, count))).toFixed(1) });
  }
  if (h) hops.push(h.ping ? { ip, name: h.ptr || ip, rtt: h.rtt } : { timeout: true });
  return hops;
}

function connections() {
  const out = [];
  const n = netIf();
  const P = name => RT.procs.find(p => p.name === name);
  const add = (proto, la, ra, state, p) => { if (p) out.push({ proto, la, ra, state, pid: p.pid, name: p.name }); };
  const sshCfg = typeof getSshConfig === 'function' ? getSshConfig() : { port: 22 };
  if (RT.svc.ssh === 'active') add('TCP', `0.0.0.0:${sshCfg.port}`, '0.0.0.0:*', 'LISTEN', P('sshd'));
  if (RT.svc['systemd-resolved'] === 'active') {
    add('TCP', '127.0.0.53:53', '0.0.0.0:*', 'LISTEN', P('systemd-resolved'));
    add('UDP', '127.0.0.53:53', '0.0.0.0:*', '', P('systemd-resolved'));
  }
  if (RT.svc.cups === 'active') add('TCP', '127.0.0.1:631', '0.0.0.0:*', 'LISTEN', P('cupsd'));
  if (RT.svc.smbd === 'active') add('TCP', '0.0.0.0:445', '0.0.0.0:*', 'LISTEN', P('smbd'));
  if (RT.svc.apache2 === 'active') add('TCP', '0.0.0.0:80', '0.0.0.0:*', 'LISTEN', P('apache2'));
  if (RT.svc['avahi-daemon'] === 'active') add('UDP', '0.0.0.0:5353', '0.0.0.0:*', '', P('avahi-daemon'));
  for (const port in RT.httpServers) {
    const p = procByPid(RT.httpServers[port]);
    if (p) add('TCP', `0.0.0.0:${port}`, '0.0.0.0:*', 'LISTEN', p);
  }
  for (const s of RT.sshSessions || []) {
    if (n.hasIp) add('TCP', `${n.ip}:${sshCfg.port}`, `${s.ip}:${s.cport}`, 'ESTABLISHED', procByPid(s.pid) || P('sshd'));
  }
  if (n.hasIp && ST.mounts) for (const m of ST.mounts) add('TCP', `${n.ip}:${m.port || 48912}`, '192.168.1.30:445', 'ESTABLISHED', P('systemd'));
  return out;
}

// ---------- UFW Firewall ----------
function ufwCheck(srcIp, dstPort, proto = 'tcp') {
  const u = ST.cfg.ufw;
  if (!u.enabled) return { allowed: true, reason: 'ufw disabled' };
  const rule = u.rules.find(r => +r.port === +dstPort && (r.proto === 'any' || r.proto === proto) && (!r.from || r.from === 'Anywhere' || r.from === srcIp));
  if (rule) {
    if (rule.action === 'ALLOW') return { allowed: true, rule };
    if (u.logging !== 'off') logUfwBlock(srcIp, dstPort, proto);
    return { allowed: false, rule };
  }
  if (u.defaultIn === 'allow') return { allowed: true, reason: 'default allow' };
  if (u.logging !== 'off') logUfwBlock(srcIp, dstPort, proto);
  return { allowed: false, reason: 'default deny' };
}

function logUfwBlock(srcIp, dstPort, proto = 'tcp') {
  const n = netIf();
  const dst = n.ip || ST.net.ip;
  const spt = randInt(42000, 62000);
  addUfwLog(`[UFW BLOCK] IN=${HW.nic} OUT= MAC=${HW.mac}:${LAPTOP.mac}:08:00 SRC=${srcIp} DST=${dst} LEN=60 TOS=0x00 PREC=0x00 TTL=64 ID=${randInt(10000, 60000)} DF PROTO=${proto.toUpperCase()} SPT=${spt} DPT=${dstPort} WINDOW=64240 SYN URGP=0`);
}

function syncUfwFile() {
  const n = getNode('/etc/ufw/ufw.conf');
  if (n) { n.text = `ENABLED=${ST.cfg.ufw.enabled ? 'yes' : 'no'}\nLOGLEVEL=${ST.cfg.ufw.logging}\n`; n.s = n.text.length; }
}
function ufwAllow(spec, tok, from = 'Anywhere') {
  if (!tok.root) throw new Error('ERROR: You need to be root to run this script');
  const p = parseUfwPort(spec);
  const idx = ST.cfg.ufw.rules.findIndex(r => r.port === p.port && r.proto === p.proto && r.from === from);
  if (idx >= 0) ST.cfg.ufw.rules[idx].action = 'ALLOW';
  else ST.cfg.ufw.rules.push({ port: p.port, proto: p.proto, action: 'ALLOW', from, label: p.label });
  addSyslog('ufw.service', 'ufw', `Rule added: ALLOW ${p.port}/${p.proto} from ${from}`);
  saveState(); bus.emit('cfg');
}
function ufwDeny(spec, tok, from = 'Anywhere') {
  if (!tok.root) throw new Error('ERROR: You need to be root to run this script');
  const p = parseUfwPort(spec);
  const idx = ST.cfg.ufw.rules.findIndex(r => r.port === p.port && r.proto === p.proto && r.from === from);
  if (idx >= 0) ST.cfg.ufw.rules[idx].action = 'DENY';
  else ST.cfg.ufw.rules.push({ port: p.port, proto: p.proto, action: 'DENY', from, label: p.label });
  addSyslog('ufw.service', 'ufw', `Rule added: DENY ${p.port}/${p.proto} from ${from}`);
  saveState(); bus.emit('cfg');
}
function ufwDelete(idx, tok) {
  if (!tok.root) throw new Error('ERROR: You need to be root to run this script');
  const r = ST.cfg.ufw.rules[idx];
  if (!r) throw new Error('Could not delete rule');
  ST.cfg.ufw.rules.splice(idx, 1);
  addSyslog('ufw.service', 'ufw', `Rule deleted: ${r.action} ${r.port}/${r.proto}`);
  saveState(); bus.emit('cfg');
}
function parseUfwPort(spec) {
  const s = lc(String(spec).trim());
  const named = { ssh: [22, 'tcp'], http: [80, 'tcp'], https: [443, 'tcp'], samba: [445, 'tcp'], smb: [445, 'tcp'], dns: [53, 'any'], cups: [631, 'tcp'], mysql: [3306, 'tcp'] };
  if (named[s]) return { port: named[s][0], proto: named[s][1], label: s };
  const m = s.match(/^(\d+)(?:\/(tcp|udp|any))?$/);
  if (!m || +m[1] < 1 || +m[1] > 65535) throw new Error(`ERROR: Bad port '${spec}'`);
  return { port: +m[1], proto: m[2] || 'tcp', label: `${m[1]}/${m[2] || 'tcp'}` };
}

function syncNetplan() {
  const n = ST.net;
  const yaml = n.dhcp
    ? `network:\n  version: 2\n  ethernets:\n    ${HW.nic}:\n      dhcp4: true\n`
    : `network:\n  version: 2\n  ethernets:\n    ${HW.nic}:\n      addresses:\n        - ${n.ip}/${maskBits(n.mask)}\n      routes:\n        - to: default\n          via: ${n.gw || ROUTER}\n      nameservers:\n        addresses: [${(n.dns || []).join(', ')}]\n`;
  const nf = getNode('/etc/netplan/01-netcfg.yaml');
  if (nf) { nf.text = yaml; nf.s = yaml.length; }
  const rf = getNode('/etc/resolv.conf');
  if (rf) { rf.text = '# Managed by systemd-resolved\n' + (n.dns || []).map(d => 'nameserver ' + d).join('\n') + '\n'; rf.s = rf.text.length; }
}

function setNetConfig(o) {
  if (o.dhcp) {
    Object.assign(ST.net, { dhcp: true, released: false, ip: '192.168.1.105', mask: '255.255.255.0', gw: ROUTER, dns: [ROUTER] });
  } else {
    if (!isIp(o.ip) || !isIp(o.mask)) throw new Error('Invalid IPv4 address or netmask.');
    if (o.gw && !isIp(o.gw)) throw new Error('Invalid gateway IPv4 address.');
    const dns = (o.dns || []).filter(Boolean);
    for (const d of dns) if (!isIp(d)) throw new Error('Invalid DNS server IP.');
    Object.assign(ST.net, { dhcp: false, released: false, ip: o.ip, mask: o.mask, gw: o.gw || '', dns });
  }
  syncNetplan();
  saveState(); bus.emit('net');
}
