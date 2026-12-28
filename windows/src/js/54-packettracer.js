// ---------- Packet Tracer (Topology Canvas, L2/L3 & OSPF Engine, Router CLI, Desktop Apps, .pkt Importer) ----------

// ===== 1) IP / Subnet / Wildcard Utilities =====
const ptN2ip = n => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
function ptValidMask(m) {
  if (!isIp(m)) return false;
  const v = ip2n(m);
  if (v === 0) return true;
  const inv = (~v) >>> 0;
  return ((inv + 1) & inv) === 0;
}
function ptDefaultMaskForIp(ip) {
  if (!isIp(ip)) return '';
  const first = +String(ip).split('.')[0];
  if (first >= 1 && first <= 126) return '255.0.0.0';
  if (first >= 128 && first <= 191) return '255.255.0.0';
  if (first >= 192 && first <= 223) return '255.255.255.0';
  return '';
}
function ptBindAutoMask(ipInp, maskInp) {
  if (!ipInp || !maskInp) return;
  let lastAuto = '';
  let userEdited = false;
  maskInp.addEventListener('input', () => {
    const v = maskInp.value.trim();
    if (!v) { userEdited = false; lastAuto = ''; }
    else if (v !== lastAuto) userEdited = true;
  });
  const syncMask = () => {
    const def = ptDefaultMaskForIp(ipInp.value.trim());
    const cur = maskInp.value.trim();
    if (def && (!cur || (!userEdited && cur === lastAuto))) {
      maskInp.value = def;
      lastAuto = def;
      userEdited = false;
    }
  };
  ipInp.addEventListener('input', syncMask);
  ipInp.addEventListener('blur', syncMask);
  maskInp.addEventListener('focus', syncMask);
}
const ptNetAddr = (ip, mask) => ptN2ip((ip2n(ip) & ip2n(mask)) >>> 0);
const ptBcastAddr = (ip, mask) => ptN2ip(((ip2n(ip) & ip2n(mask)) | (~ip2n(mask))) >>> 0);
const ptSameNet = (ip1, m1, ip2, m2) => (ip2n(ip1) & ip2n(m1)) === (ip2n(ip2) & ip2n(m2)) && ip2n(m1) === ip2n(m2);
const ptWildMatch = (ip, net, wild) => ((ip2n(ip) ^ ip2n(net)) & (~ip2n(wild) >>> 0)) === 0;
const ptMaskToWild = mask => ptN2ip((~ip2n(mask)) >>> 0);

let ptMacSeq = 0x1000;
function ptGenMac() {
  ptMacSeq = (ptMacSeq + 17) & 0xffffff;
  const h = ptMacSeq.toString(16).padStart(6, '0').toUpperCase();
  return `000C.${h.slice(0, 4)}.${h.slice(4)}`.slice(0, 14).replace(/(\w{4})(\w{4})(\w{4})/, '$1.$2.$3');
}
function ptRandMac() {
  const b = () => Math.floor(Math.random() * 256).toString(16).padStart(2, '0').toUpperCase();
  return `00${b()}.${b()}${b()}.${b()}${b()}`;
}

function ptNormPortName(raw) {
  const s = String(raw || '').trim().toLowerCase();
  let m = s.match(/^(?:gigabitethernet|gi|g)\s*(.+)$/);
  if (m) return 'GigabitEthernet' + m[1];
  m = s.match(/^(?:fastethernet|fa|f)\s*(.+)$/);
  if (m) return 'FastEthernet' + m[1];
  m = s.match(/^(?:serial|se|s)\s*(.+)$/);
  if (m) return 'Serial' + m[1];
  m = s.match(/^(?:vlan|vl)\s*(\d+)$/);
  if (m) return 'Vlan' + m[1];
  m = s.match(/^(?:loopback|lo)\s*(\d+)$/);
  if (m) return 'Loopback' + m[1];
  return String(raw || '').trim();
}
function ptShortPort(name) {
  return String(name || '')
    .replace(/^GigabitEthernet/i, 'Gi')
    .replace(/^FastEthernet/i, 'Fa')
    .replace(/^Serial/i, 'Se')
    .replace(/^Loopback/i, 'Lo')
    .replace(/^Console$/i, 'Con0')
    .replace(/^RS-232$/i, 'RS232');
}

// ===== 2) Device Models & SVG Artwork =====
const PT_MODELS = {
  '2911': {
    kind: 'router', label: '2911', desc: '2911 ISR Router',
    ports: ['GigabitEthernet0/0', 'GigabitEthernet0/1', 'GigabitEthernet0/2', 'Serial0/1/0', 'Serial0/1/1', 'Console'],
  },
  'ISR4331': {
    kind: 'router', label: 'ISR4331', desc: 'ISR 4331 Router',
    ports: ['GigabitEthernet0/0/0', 'GigabitEthernet0/0/1', 'GigabitEthernet0/0/2', 'Console'],
  },
  '1941': {
    kind: 'router', label: '1941', desc: '1941 Router',
    ports: ['GigabitEthernet0/0', 'GigabitEthernet0/1', 'Serial0/0/0', 'Serial0/0/1', 'Console'],
  },
  '2960-24TT': {
    kind: 'switch', label: '2960-24TT', desc: '2960-24TT L2 Switch',
    ports: [...Array.from({ length: 24 }, (_, i) => `FastEthernet0/${i + 1}`), 'GigabitEthernet0/1', 'GigabitEthernet0/2', 'Console'],
  },
  'PC-PT': { kind: 'pc', label: 'PC-PT', desc: 'Generic Desktop PC', ports: ['FastEthernet0', 'RS-232'] },
  'Laptop-PT': { kind: 'laptop', label: 'Laptop-PT', desc: 'Generic Laptop', ports: ['FastEthernet0', 'RS-232'] },
  'Server-PT': { kind: 'server', label: 'Server-PT', desc: 'Generic Server (DHCP/DNS/HTTP)', ports: ['FastEthernet0'] },
};

function ptDeviceSvg(kind) {
  if (kind === 'router') {
    return `<svg viewBox="0 0 48 40"><ellipse cx="24" cy="27" rx="19" ry="9" fill="#0d5c8a" stroke="#083c5c" stroke-width="1.4"/><rect x="5" y="15" width="38" height="12" fill="#0d5c8a"/><path d="M5 15v12M43 15v12" stroke="#083c5c" stroke-width="1.4"/><ellipse cx="24" cy="15" rx="19" ry="9" fill="#1e88c9" stroke="#bae6fd" stroke-width="1.1"/><path d="M12.5 10.5L19.8 13.3M35.5 19.5L28.2 16.7M26.2 14.1L33.2 11.4M21.8 15.9L14.8 18.6" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/><polygon points="22.2,14.3 18.0,15.0 19.6,11.0" fill="#fff"/><polygon points="25.8,15.7 30.0,15.0 28.4,19.0" fill="#fff"/><polygon points="35.6,10.4 31.4,9.7 33.0,13.7" fill="#fff"/><polygon points="12.4,19.6 16.6,20.3 15.0,16.3" fill="#fff"/></svg>`;
  }
  if (kind === 'switch') {
    return `<svg viewBox="0 0 48 40"><polygon points="6,15 15,8 44,8 35,15" fill="#38a3d1" stroke="#0c4a6e" stroke-width="1.1"/><rect x="6" y="15" width="29" height="14" rx="1.5" fill="#0e7490" stroke="#0c4a6e" stroke-width="1.2"/><polygon points="35,15 44,8 44,22 35,29" fill="#095066" stroke="#0c4a6e" stroke-width="1.1"/><path d="M11 19h14m-2-2 2 2-2 2M29 24H15m2-2-2 2 2 2" stroke="#e0f2fe" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  }
  if (kind === 'server') {
    return `<svg viewBox="0 0 48 40"><rect x="13" y="4" width="22" height="32" rx="2" fill="#334155" stroke="#0f172a" stroke-width="1.4"/><rect x="16" y="8" width="16" height="4" rx="1" fill="#64748b"/><rect x="16" y="14" width="16" height="4" rx="1" fill="#64748b"/><circle cx="19" cy="24" r="1.8" fill="#22c55e"/><circle cx="24" cy="24" r="1.8" fill="#38bdf8"/><path d="M17 30h14" stroke="#94a3b8" stroke-width="1.5"/></svg>`;
  }
  if (kind === 'laptop') {
    return `<svg viewBox="0 0 48 40"><rect x="9" y="7" width="30" height="19" rx="2" fill="#1e293b" stroke="#475569" stroke-width="1.4"/><rect x="11.5" y="9.5" width="25" height="14" fill="#60a5fa"/><polygon points="5,27 43,27 46,34 2,34" fill="#94a3b8" stroke="#475569" stroke-width="1.2"/><rect x="19" y="30" width="10" height="2" rx="1" fill="#475569"/></svg>`;
  }
  return `<svg viewBox="0 0 48 40"><rect x="8" y="5" width="32" height="21" rx="2" fill="#1e293b" stroke="#475569" stroke-width="1.4"/><rect x="10.5" y="7.5" width="27" height="16" fill="#60a5fa"/><rect x="20" y="26" width="8" height="4" fill="#64748b"/><rect x="13" y="30" width="22" height="4" rx="1" fill="#94a3b8" stroke="#475569" stroke-width="1.1"/></svg>`;
}

function ptMakePort(name, kind) {
  const isEnd = kind === 'pc' || kind === 'laptop' || kind === 'server';
  const isSwitch = kind === 'switch';
  const isMgmt = /^(Console|RS-232)$/i.test(name);
  return {
    name,
    up: isEnd || isSwitch || isMgmt, // routers default to shutdown; switches/PCs/mgmt default to up
    ip: '',
    mask: '',
    helper: '',
    mac: isMgmt ? '' : ptRandMac(),
    vlan: 1,
    mode: 'access', // 'access' | 'trunk'
    desc: '',
    duplex: 'auto',
    speed: 'auto',
  };
}

function ptCreateDevice(lab, modelKey, x, y, customName) {
  const tmpl = PT_MODELS[modelKey] || PT_MODELS['PC-PT'];
  const basePrefix = tmpl.kind === 'router' ? 'Router' : tmpl.kind === 'switch' ? 'Switch' : tmpl.kind === 'server' ? 'Server' : tmpl.kind === 'laptop' ? 'Laptop' : 'PC';
  let name = customName;
  if (!name) {
    let idx = 0;
    while (lab.devices.some(d => lc(d.name) === lc(basePrefix + idx))) idx++;
    name = basePrefix + idx;
  }
  const ports = {};
  for (const pn of tmpl.ports) ports[pn] = ptMakePort(pn, tmpl.kind);
  const dev = {
    id: 'd' + (++lab.seq),
    name,
    hostname: tmpl.kind === 'router' ? 'Router' : tmpl.kind === 'switch' ? 'Switch' : name,
    model: tmpl.label,
    kind: tmpl.kind,
    x: Math.round(x),
    y: Math.round(y),
    ports,
    gw: '',
    dns: '',
    dhcp: false,
    staticRoutes: [], // { net, mask, nextHop?, outPort? }
    subifs: {}, // e.g. 'GigabitEthernet0/0.10': { name, parent, vlan, up, ip, mask, helper, mac, desc }
    loopbacks: {}, // e.g. 'Loopback0': { name, up: true, ip, mask, desc, mac }
    dhcpServer: { excluded: [], pools: [] }, // IOS router DHCP server
    ospf: { pid: null, routerId: '', networks: [], passive: [], defaultOriginate: false }, // networks: [{ net, wild, area }]
    rip: { enabled: false, version: 2, networks: [] },
    vlans: { 1: 'default' },
    svis: { Vlan1: { up: false, ip: '', mask: '', mac: ptRandMac() } },
    macTable: [],
    arpTable: {},
    services: tmpl.kind === 'server' ? {
      dhcp: { enabled: false, pools: [] },
      dns: { enabled: false, records: [] },
      http: { enabled: true, title: `${name} - Packet Tracer Web Server`, html: `<h2>Welcome to Packet Tracer</h2><p>Served by <b>${esc(name)}</b></p>` },
    } : null,
    banner: '',
    startupCfg: '',
    _rt: [],
    _ospfNeighbors: [],
  };
  lab.devices.push(dev);
  return dev;
}

// ===== 3) L2 / L3 / OSPF / RIP / DHCP Simulation Engine =====
function ptFindLinkByPort(lab, devId, portName) {
  return lab.links.find(l => (l.a === devId && l.pa === portName) || (l.b === devId && l.pb === portName));
}
function ptOtherEnd(link, devId) {
  return link.a === devId ? { devId: link.b, portName: link.pb } : { devId: link.a, portName: link.pa };
}
function ptPortObj(dev, portName) {
  if (!dev) return null;
  if (dev.ports[portName]) return dev.ports[portName];
  if (dev.subifs && dev.subifs[portName]) return dev.subifs[portName];
  if (dev.loopbacks && dev.loopbacks[portName]) return dev.loopbacks[portName];
  if (dev.svis && dev.svis[portName]) return dev.svis[portName];
  return null;
}
function ptLinkUp(lab, link) {
  if (!link || link.cable === 'console') return false;
  const da = lab.devices.find(d => d.id === link.a);
  const db = lab.devices.find(d => d.id === link.b);
  if (!da || !db) return false;
  const pa = da.ports[link.pa], pb = db.ports[link.pb];
  if (!pa || !pb || !pa.up || !pb.up) return false;
  if (/^(Console|RS-232)$/i.test(link.pa) || /^(Console|RS-232)$/i.test(link.pb)) return false;
  return true;
}
function ptConsoleLinkUp(lab, link) {
  if (!link || link.cable !== 'console') return false;
  const da = lab.devices.find(d => d.id === link.a);
  const db = lab.devices.find(d => d.id === link.b);
  if (!da || !db) return false;
  return !!(da.ports[link.pa] && db.ports[link.pb]);
}
function ptPortLineUp(lab, dev, portName) {
  const p = ptPortObj(dev, portName);
  if (!p || !p.up) return false;
  if (dev.loopbacks && dev.loopbacks[portName]) return true;
  if (dev.subifs && dev.subifs[portName]) return ptPortLineUp(lab, dev, p.parent);
  if (/^(Vlan|Loopback)/i.test(portName)) return true;
  const l = ptFindLinkByPort(lab, dev.id, portName);
  return ptLinkUp(lab, l);
}

// Broadcast / L2 domain BFS through switches (supports 802.1Q subinterfaces & trunks)
function ptL2Domain(lab, startDevId, startPortName, vlanId = 1) {
  const peers = [];
  const visitedPorts = new Set();
  const q = [];
  const startDev = lab.devices.find(d => d.id === startDevId);
  if (startDev && startDev.subifs && startDev.subifs[startPortName]) {
    const sub = startDev.subifs[startPortName];
    if (!sub.up) return peers;
    q.push({ devId: startDevId, portName: sub.parent, vlan: sub.vlan || 1, tagged: true, fromSwitch: false, hops: [] });
  } else if (startDev && startDev.kind === 'switch' && /^Vlan(\d+)$/i.test(startPortName)) {
    const sv = +startPortName.replace(/^Vlan/i, '');
    for (const [pn, sp] of Object.entries(startDev.ports)) {
      if (sp.up && (sp.mode === 'trunk' || sp.vlan === sv)) {
        q.push({ devId: startDevId, portName: pn, vlan: sv, tagged: sp.mode === 'trunk', fromSwitch: true, hops: [] });
      }
    }
  } else {
    q.push({ devId: startDevId, portName: startPortName, vlan: vlanId, tagged: false, fromSwitch: !!(startDev && startDev.kind === 'switch'), hops: [] });
  }

  while (q.length) {
    const cur = q.shift();
    const key = cur.devId + ':' + cur.portName + ':' + cur.vlan;
    if (visitedPorts.has(key)) continue;
    visitedPorts.add(key);
    const link = ptFindLinkByPort(lab, cur.devId, cur.portName);
    if (!ptLinkUp(lab, link)) continue;
    const next = ptOtherEnd(link, cur.devId);
    const nd = lab.devices.find(d => d.id === next.devId);
    if (!nd) continue;
    const np = nd.ports[next.portName];
    if (!np || !np.up) continue;
    const nextHops = cur.hops.concat([{ link, from: cur.devId, to: nd.id }]);
    if (nd.kind === 'switch') {
      if ((cur.fromSwitch || cur.tagged) && np.mode !== 'trunk' && np.vlan !== cur.vlan) continue;
      const ingressVlan = np.mode === 'trunk' ? cur.vlan : np.vlan;
      for (const [pn, sp] of Object.entries(nd.ports)) {
        if (pn === next.portName || !sp.up) continue;
        if (sp.mode === 'trunk' || sp.vlan === ingressVlan) {
          q.push({ devId: nd.id, portName: pn, vlan: ingressVlan, tagged: sp.mode === 'trunk', fromSwitch: true, hops: nextHops });
        }
      }
      // Also expose switch SVI if same VLAN and up
      const svi = nd.svis && nd.svis['Vlan' + ingressVlan];
      if (svi && svi.up && svi.ip) {
        peers.push({ dev: nd, portName: 'Vlan' + ingressVlan, port: svi, pathLinks: nextHops, vlan: ingressVlan });
      }
    } else {
      const subMatches = Object.values(nd.subifs || {}).filter(s => s.parent === next.portName && s.up && s.vlan === cur.vlan);
      for (const sm of subMatches) {
        peers.push({
          dev: nd, portName: sm.name,
          port: sm.mac ? sm : Object.assign({}, sm, { mac: np.mac }),
          pathLinks: nextHops, vlan: cur.vlan,
        });
      }
      const hasAnySub = Object.values(nd.subifs || {}).some(s => s.parent === next.portName);
      if (!subMatches.length && (cur.vlan === 1 || nd.kind !== 'router' || !hasAnySub)) {
        peers.push({ dev: nd, portName: next.portName, port: np, pathLinks: nextHops, vlan: cur.vlan });
      }
    }
  }
  return peers;
}

function ptLearnMacs(lab, srcDev, srcPortName, pathLinks, overrideVlan) {
  const p = ptPortObj(srcDev, srcPortName);
  const parentP = p && p.parent && srcDev.ports ? srcDev.ports[p.parent] : null;
  const mac = (p && p.mac) || (parentP && parentP.mac);
  if (!mac) return;
  const srcVlan = overrideVlan || (p && p.vlan) || 1;
  for (const h of pathLinks) {
    const sw = lab.devices.find(d => d.id === h.to);
    if (sw && sw.kind === 'switch') {
      const enterPort = h.link.a === sw.id ? h.link.pa : h.link.pb;
      const sp = sw.ports[enterPort];
      const vlan = (sp && sp.mode === 'trunk') ? srcVlan : ((sp && sp.vlan) || srcVlan || 1);
      sw.macTable = (sw.macTable || []).filter(m => !(m.mac === mac && m.vlan === vlan));
      sw.macTable.push({ vlan, mac, type: 'DYNAMIC', port: enterPort });
    }
  }
}

function ptAllRoutablePorts(lab, dev) {
  const list = [];
  for (const [pn, p] of Object.entries(dev.ports)) {
    if (p.ip && p.mask && isIp(p.ip) && isIp(p.mask)) {
      list.push({ name: pn, port: p, up: ptPortLineUp(lab, dev, pn), vlan: 1 });
    }
  }
  for (const [sn, s] of Object.entries(dev.subifs || {})) {
    if (s.ip && s.mask && isIp(s.ip) && isIp(s.mask)) {
      list.push({ name: sn, port: s, up: ptPortLineUp(lab, dev, sn), vlan: s.vlan || 1 });
    }
  }
  for (const [ln, lo] of Object.entries(dev.loopbacks || {})) {
    if (lo.ip && lo.mask && isIp(lo.ip) && isIp(lo.mask)) {
      list.push({ name: ln, port: lo, up: !!lo.up, isLoopback: true });
    }
  }
  for (const [sn, s] of Object.entries(dev.svis || {})) {
    if (s.ip && s.mask && isIp(s.ip) && isIp(s.mask)) {
      list.push({ name: sn, port: s, up: !!s.up });
    }
  }
  return list;
}

function ptOspfAreaForPort(dev, ip) {
  if (!dev.ospf || !dev.ospf.pid) return null;
  for (const n of dev.ospf.networks) {
    if (ptWildMatch(ip, n.net, n.wild)) return +n.area;
  }
  return null;
}

function ptOspfCost(portName) {
  if (/^Serial/i.test(portName)) return 64;
  if (/^FastEthernet/i.test(portName)) return 1;
  return 1;
}

function ptComputeOspf(lab) {
  const routers = lab.devices.filter(d => d.kind === 'router' && d.ospf && d.ospf.pid);
  for (const d of lab.devices) {
    d._ospfNeighbors = [];
    d._ospfRoutes = [];
    d._ospfRid = '';
  }
  if (!routers.length) return;

  // 1) Assign Router IDs (explicit RID -> highest up Loopback -> highest up interface)
  for (const r of routers) {
    if (r.ospf.routerId && isIp(r.ospf.routerId)) { r._ospfRid = r.ospf.routerId; continue; }
    let best = 0, bestIp = '0.0.0.0';
    for (const rp of ptAllRoutablePorts(lab, r)) {
      if (!rp.up || !rp.isLoopback) continue;
      const v = ip2n(rp.port.ip);
      if (v > best) { best = v; bestIp = rp.port.ip; }
    }
    if (!best) {
      for (const rp of ptAllRoutablePorts(lab, r)) {
        if (!rp.up) continue;
        const v = ip2n(rp.port.ip);
        if (v > best) { best = v; bestIp = rp.port.ip; }
      }
    }
    r._ospfRid = bestIp;
  }

  // 2) Build OSPF adjacency graph & advertised stub/transit networks
  const adj = new Map(); // router.id -> [{ toId, cost, area, outPort, nextHopIp }]
  const lsaNets = [];    // { routerId, net, mask, bits, area, cost, extDefault? }
  for (const r of routers) adj.set(r.id, []);

  for (const r of routers) {
    const defOrig = r.ospf.defaultOriginate;
    if (defOrig === 'always' || (defOrig && (r.staticRoutes || []).some(sr => sr.net === '0.0.0.0' && sr.mask === '0.0.0.0'))) {
      lsaNets.push({ routerId: r.id, net: '0.0.0.0', mask: '0.0.0.0', bits: 0, area: 0, cost: 1, extDefault: true });
    }
    for (const rp of ptAllRoutablePorts(lab, r)) {
      if (!rp.up) continue;
      const area = ptOspfAreaForPort(r, rp.port.ip);
      if (area === null) continue;
      const net = ptNetAddr(rp.port.ip, rp.port.mask);
      const bits = maskBits(rp.port.mask);
      const cost = ptOspfCost(rp.name);
      lsaNets.push({ routerId: r.id, net, mask: rp.port.mask, bits, area, cost });

      if (rp.isLoopback || (r.ospf.passive && r.ospf.passive.includes(rp.name))) continue;
      const peers = ptL2Domain(lab, r.id, rp.name);
      for (const peer of peers) {
        if (peer.dev.kind !== 'router' || !peer.dev.ospf || !peer.dev.ospf.pid) continue;
        if (!peer.port.ip || !peer.port.mask || !ptSameNet(rp.port.ip, rp.port.mask, peer.port.ip, peer.port.mask)) continue;
        if (peer.dev.ospf.passive && peer.dev.ospf.passive.includes(peer.portName)) continue;
        const peerArea = ptOspfAreaForPort(peer.dev, peer.port.ip);
        if (peerArea === null || peerArea !== area) continue;
        adj.get(r.id).push({ toId: peer.dev.id, cost, area, outPort: rp.name, nextHopIp: peer.port.ip });
        if (!r._ospfNeighbors.some(n => n.id === peer.dev.id && n.iface === rp.name)) {
          r._ospfNeighbors.push({
            id: peer.dev.id,
            rid: peer.dev._ospfRid,
            addr: peer.port.ip,
            iface: rp.name,
            area,
            state: 'FULL/DR',
          });
        }
      }
    }
  }

  // 3) Run Dijkstra SPF from each OSPF router
  for (const src of routers) {
    const dist = new Map([[src.id, 0]]);
    const firstHop = new Map(); // id -> { nextHop, outPort, areas: Set }
    const visited = new Set();
    const q = [{ id: src.id, d: 0 }];
    while (q.length) {
      q.sort((a, b) => a.d - b.d);
      const cur = q.shift();
      if (visited.has(cur.id)) continue;
      visited.add(cur.id);
      for (const e of (adj.get(cur.id) || [])) {
        const nd = cur.d + e.cost;
        if (!dist.has(e.toId) || nd < dist.get(e.toId)) {
          dist.set(e.toId, nd);
          const fh = cur.id === src.id
            ? { nextHop: e.nextHopIp, outPort: e.outPort, areas: new Set([e.area]) }
            : { nextHop: firstHop.get(cur.id).nextHop, outPort: firstHop.get(cur.id).outPort, areas: new Set([...firstHop.get(cur.id).areas, e.area]) };
          firstHop.set(e.toId, fh);
          q.push({ id: e.toId, d: nd });
        }
      }
    }

    // Collect local connected networks on src so we don't overwrite C routes
    const localNets = new Set(ptAllRoutablePorts(lab, src).filter(p => p.up).map(p => ptNetAddr(p.port.ip, p.port.mask) + '/' + maskBits(p.port.mask)));
    const srcAreas = new Set(ptAllRoutablePorts(lab, src).filter(p => p.up).map(p => ptOspfAreaForPort(src, p.port.ip)).filter(a => a !== null));

    const bestByNet = new Map();
    for (const lsa of lsaNets) {
      if (!dist.has(lsa.routerId) || lsa.routerId === src.id) continue;
      const key = lsa.net + '/' + lsa.bits;
      if (localNets.has(key)) continue;
      const metric = lsa.extDefault ? 1 : (dist.get(lsa.routerId) + lsa.cost);
      const fh = firstHop.get(lsa.routerId);
      if (!fh) continue;
      const interArea = !lsa.extDefault && (!srcAreas.has(lsa.area) || fh.areas.size > 1);
      const prev = bestByNet.get(key);
      if (!prev || dist.get(lsa.routerId) + lsa.cost < prev._pathDist) {
        bestByNet.set(key, {
          code: lsa.extDefault ? 'O*E2' : (interArea ? 'O IA' : 'O'),
          net: lsa.net,
          mask: lsa.mask,
          bits: lsa.bits,
          ad: 110,
          metric,
          nextHop: fh.nextHop,
          outPort: fh.outPort,
          area: lsa.area,
          _pathDist: dist.get(lsa.routerId) + lsa.cost,
        });
      }
    }
    src._ospfRoutes = [...bestByNet.values()].map(x => { delete x._pathDist; return x; });
  }
}

function ptComputeRip(lab) {
  const routers = lab.devices.filter(d => d.kind === 'router' && d.rip && d.rip.enabled);
  for (const d of lab.devices) d._ripRoutes = [];
  if (!routers.length) return;

  const tables = new Map();
  for (const r of routers) {
    const m = new Map();
    for (const rp of ptAllRoutablePorts(lab, r)) {
      if (!rp.up) continue;
      const net = ptNetAddr(rp.port.ip, rp.port.mask);
      const bits = maskBits(rp.port.mask);
      const classNet = ptNetAddr(rp.port.ip, '255.0.0.0');
      if (!r.rip.networks.length || r.rip.networks.some(rn => rn === net || rn === classNet || ptSameNet(rp.port.ip, rp.port.mask, rn, rp.port.mask))) {
        m.set(net + '/' + bits, { net, mask: rp.port.mask, bits, metric: 0, nextHop: null, outPort: rp.name, local: true });
      }
    }
    tables.set(r.id, m);
  }

  for (let iter = 0; iter < routers.length; iter++) {
    for (const r of routers) {
      const myMap = tables.get(r.id);
      for (const rp of ptAllRoutablePorts(lab, r)) {
        if (!rp.up) continue;
        for (const peer of ptL2Domain(lab, r.id, rp.name)) {
          if (peer.dev.kind !== 'router' || !peer.dev.rip || !peer.dev.rip.enabled) continue;
          if (!peer.port.ip || !ptSameNet(rp.port.ip, rp.port.mask, peer.port.ip, peer.port.mask)) continue;
          const peerMap = tables.get(peer.dev.id);
          for (const [k, ent] of peerMap.entries()) {
            const nm = ent.metric + 1;
            if (nm >= 16) continue;
            const cur = myMap.get(k);
            if (!cur || (!cur.local && nm < cur.metric)) {
              myMap.set(k, { net: ent.net, mask: ent.mask, bits: ent.bits, metric: nm, nextHop: peer.port.ip, outPort: rp.name, local: false });
            }
          }
        }
      }
    }
  }
  for (const r of routers) {
    r._ripRoutes = [...tables.get(r.id).values()].filter(x => !x.local).map(x => ({
      code: 'R', net: x.net, mask: x.mask, bits: x.bits, ad: 120, metric: x.metric, nextHop: x.nextHop, outPort: x.outPort,
    }));
  }
}

function ptBuildRoutingTable(lab, dev) {
  const routes = [];
  for (const rp of ptAllRoutablePorts(lab, dev)) {
    if (!rp.up) continue;
    const bits = maskBits(rp.port.mask);
    const net = ptNetAddr(rp.port.ip, rp.port.mask);
    routes.push({ code: 'C', net, mask: rp.port.mask, bits, ad: 0, metric: 0, nextHop: null, outPort: rp.name });
    if (dev.kind === 'router') {
      routes.push({ code: 'L', net: rp.port.ip, mask: '255.255.255.255', bits: 32, ad: 0, metric: 0, nextHop: null, outPort: rp.name });
    }
  }
  // Static routes (supports next-hop IP or exit interface)
  for (const sr of (dev.staticRoutes || [])) {
    if (!isIp(sr.net) || !isIp(sr.mask)) continue;
    const bits = maskBits(sr.mask);
    if (sr.nextHop && isIp(sr.nextHop)) {
      const out = routes.find(r => r.code === 'C' && ((ip2n(sr.nextHop) & ip2n(r.mask)) >>> 0) === ip2n(r.net));
      if (out) {
        routes.push({ code: bits === 0 ? 'S*' : 'S', net: sr.net, mask: sr.mask, bits, ad: 1, metric: 0, nextHop: sr.nextHop, outPort: out.outPort });
      }
    } else if (sr.outPort && ptPortLineUp(lab, dev, sr.outPort)) {
      const lk = ptFindLinkByPort(lab, dev.id, sr.outPort);
      let nh = null;
      if (lk) {
        const oth = ptOtherEnd(lk, dev.id);
        const od = lab.devices.find(d => d.id === oth.devId);
        const op = od && ptPortObj(od, oth.portName);
        if (op && op.ip && od.kind === 'router') nh = op.ip;
      }
      routes.push({ code: bits === 0 ? 'S*' : 'S', net: sr.net, mask: sr.mask, bits, ad: 1, metric: 0, nextHop: nh, outPort: sr.outPort });
    }
  }
  // OSPF & RIP
  for (const r of (dev._ospfRoutes || [])) {
    if (!routes.some(x => x.net === r.net && x.bits === r.bits && x.ad <= r.ad)) routes.push(r);
  }
  for (const r of (dev._ripRoutes || [])) {
    if (!routes.some(x => x.net === r.net && x.bits === r.bits && x.ad <= r.ad)) routes.push(r);
  }
  // End devices default gateway as S*
  if (dev.kind !== 'router' && dev.gw && isIp(dev.gw)) {
    const out = routes.find(r => r.code === 'C' && ((ip2n(dev.gw) & ip2n(r.mask)) >>> 0) === ip2n(r.net));
    if (out) routes.push({ code: 'S*', net: '0.0.0.0', mask: '0.0.0.0', bits: 0, ad: 1, metric: 0, nextHop: dev.gw, outPort: out.outPort });
  }
  routes.sort((a, b) => b.bits - a.bits || a.ad - b.ad || a.net.localeCompare(b.net));
  dev._rt = routes;
  return routes;
}

function ptRecompute(lab) {
  if (!lab) return;
  ptComputeOspf(lab);
  ptComputeRip(lab);
  for (const d of lab.devices) ptBuildRoutingTable(lab, d);
}

function ptLookupRoute(dev, dstIp) {
  const dstN = ip2n(dstIp);
  let best = null;
  for (const r of (dev._rt || [])) {
    if (r.code === 'L') continue;
    const m = ip2n(r.mask);
    if ((dstN & m) >>> 0 === ip2n(r.net)) {
      if (!best || r.bits > best.bits || (r.bits === best.bits && r.ad < best.ad)) best = r;
    }
  }
  return best;
}

function ptPrimaryIp(dev) {
  if (!dev) return '';
  if (dev.ports.FastEthernet0 && dev.ports.FastEthernet0.ip) return dev.ports.FastEthernet0.ip;
  for (const p of Object.values(dev.ports)) if (p.up && p.ip) return p.ip;
  for (const p of Object.values(dev.ports)) if (p.ip) return p.ip;
  for (const s of Object.values(dev.subifs || {})) if (s.up && s.ip) return s.ip;
  for (const l of Object.values(dev.loopbacks || {})) if (l.up && l.ip) return l.ip;
  if (dev.svis && dev.svis.Vlan1 && dev.svis.Vlan1.ip) return dev.svis.Vlan1.ip;
  return '';
}

function ptPrimaryMac(dev) {
  if (!dev || !dev.ports) return '';
  if (dev.kind === 'switch') {
    const v1 = dev.svis && dev.svis.Vlan1;
    if (!v1 || !v1.ip) return '';
    if (v1.mac) return v1.mac;
    for (const p of Object.values(dev.ports)) if (p.mac) return p.mac;
    return '';
  }
  if (dev.ports.FastEthernet0 && dev.ports.FastEthernet0.mac) return dev.ports.FastEthernet0.mac;
  for (const p of Object.values(dev.ports)) if (!/^(Console|RS-232)$/i.test(p.name) && p.up && p.ip && p.mac) return p.mac;
  for (const p of Object.values(dev.ports)) if (!/^(Console|RS-232)$/i.test(p.name) && p.up && p.mac) return p.mac;
  for (const p of Object.values(dev.ports)) if (!/^(Console|RS-232)$/i.test(p.name) && p.mac) return p.mac;
  return '';
}

function ptRepeatTraceForPing(trace, count) {
  const base = (trace && trace.osiEvents) || [];
  if (!base.length || count <= 1) return trace;
  const nonArp = base.filter(e => e.protocol !== 'ARP' && !e._arpHold);
  const out = [];
  let nextPktId = 0;
  for (let round = 0; round < count; round++) {
    const roundEvs = (round === 0 || !nonArp.length) ? base : nonArp;
    const roundPktMap = new Map();
    for (let j = 0; j < roundEvs.length; j++) {
      const ev = roundEvs[j];
      const key = ev._pktId != null ? ev._pktId : `${ev.protocol || ''}|${ev.phase || ''}`;
      if (!roundPktMap.has(key)) roundPktMap.set(key, nextPktId++);
      out.push({
        ...ev,
        idx: out.length,
        _pktId: roundPktMap.get(key),
        _round: round,
        _roundCount: count,
        _roundEnd: j === roundEvs.length - 1,
      });
    }
  }
  return { ...trace, osiEvents: out };
}

function ptIpUsedAnywhere(lab, ip, ignoreDevId) {
  for (const d of lab.devices) {
    if (d.id === ignoreDevId) continue;
    for (const p of Object.values(d.ports)) if (p.ip === ip) return true;
    for (const s of Object.values(d.subifs || {})) if (s.ip === ip) return true;
    for (const l of Object.values(d.loopbacks || {})) if (l.ip === ip) return true;
  }
  return false;
}

function ptIpExcluded(excluded, ip) {
  const n = ip2n(ip);
  for (const r of (excluded || [])) {
    if (!isIp(r.start)) continue;
    const lo = ip2n(r.start);
    const hi = isIp(r.end) ? ip2n(r.end) : lo;
    if (n >= Math.min(lo, hi) && n <= Math.max(lo, hi)) return true;
  }
  return false;
}

function ptEmitGratuitousArp(lab, dev, portName, ip, opts = {}) {
  const p = ptPortObj(dev, portName);
  if (!dev || !p || !isIp(ip) || !ptPortLineUp(lab, dev, p.name)) return null;
  let vlan = p.vlan > 1 ? p.vlan : 0;
  if (!vlan) {
    const lk = ptFindLinkByPort(lab, dev.id, p.name);
    if (lk) {
      const oth = ptOtherEnd(lk, dev.id);
      const od = lab.devices.find(d => d.id === oth.devId);
      const op = od && ptPortObj(od, oth.portName);
      if (od && od.kind === 'switch' && op && op.mode !== 'trunk' && op.vlan > 1) vlan = op.vlan;
    }
  }
  const mac = p.mac || ptGenMac();
  const pkt = {
    iface: 'Packet Tracer',
    device: dev.name,
    proto: 'ARP',
    l4Proto: 'ARP',
    srcIp: ip,
    dstIp: ip,
    srcMac: mac,
    dstMac: 'FF-FF-FF-FF-FF-FF',
    vlan,
    ttl: 1,
    len: 42,
    info: `[${dev.name}] Gratuitous ARP for ${ip} (Request)${vlan > 1 ? ` (VLAN ${vlan})` : ''}`,
    payload: `Gratuitous ARP Announcement (RFC 5227): ${dev.name} (${mac}) announces ${ip}`,
  };
  if (!opts.silent && typeof pktCapture === 'function') pktCapture(pkt);
  return pkt;
}

function ptDhcpRequest(lab, dev, opts = {}) {
  const p = dev.ports.FastEthernet0 || Object.values(dev.ports)[0];
  if (!p || !ptPortLineUp(lab, dev, p.name)) {
    return { ok: false, msg: 'Link is down.', dhcpEvents: [] };
  }
  let clientVlan = p.vlan > 1 ? p.vlan : 0;
  if (!clientVlan) {
    const firstLink = ptFindLinkByPort(lab, dev.id, p.name);
    if (firstLink) {
      const oth = ptOtherEnd(firstLink, dev.id);
      const od = lab.devices.find(d => d.id === oth.devId);
      const op = od && ptPortObj(od, oth.portName);
      if (od && od.kind === 'switch' && op && op.mode !== 'trunk' && op.vlan > 1) clientVlan = op.vlan;
    }
  }
  const xid = '0x' + hex(randInt(0x10000000, 0xffffffff), 8);
  const dhcpEvents = [];
  const pushDhcp = ev => {
    dhcpEvents.push(ev);
    if (!opts.silent && typeof pktCapture === 'function') pktCapture(ev);
  };
  const vTag = clientVlan > 1 ? ` (VLAN ${clientVlan})` : '';
  pushDhcp({
    iface: 'Packet Tracer', device: dev.name, proto: 'DHCP', l4Proto: 'UDP',
    srcIp: '0.0.0.0', srcPort: 68, dstIp: '255.255.255.255', dstPort: 67,
    srcMac: p.mac, dstMac: 'FF-FF-FF-FF-FF-FF', vlan: clientVlan, ttl: 128, len: 342,
    info: `[${dev.name}] DHCP Discover - Transaction ID ${xid}${vTag}`,
    payload: `DHCP Message Type: DHCP Discover (1)\nTransaction ID: ${xid}\nClient MAC Address: ${p.mac}\nRequested Options: Subnet Mask (1), Router (3), DNS (6)`,
  });

  // Search L2 peers for an enabled Server-PT DHCP server, Router IOS DHCP pool, OR ip helper-address relay
  const peers = ptL2Domain(lab, dev.id, p.name);
  const candidates = [];
  for (const peer of peers) {
    if (peer.dev.kind === 'server' && peer.dev.services && peer.dev.services.dhcp.enabled && peer.port.ip && peer.port.mask) {
      candidates.push({ srv: peer.dev, pools: peer.dev.services.dhcp.pools || [], excluded: [], srvIp: peer.port.ip, srvMac: peer.port.mac, netIp: peer.port.ip, netMask: peer.port.mask, pathLinks: peer.pathLinks, vlan: peer.vlan || 1 });
    } else if (peer.dev.kind === 'router' && peer.port.ip && peer.port.mask) {
      if (peer.dev.dhcpServer && peer.dev.dhcpServer.pools && peer.dev.dhcpServer.pools.length) {
        candidates.push({ srv: peer.dev, pools: peer.dev.dhcpServer.pools, excluded: peer.dev.dhcpServer.excluded || [], srvIp: peer.port.ip, srvMac: peer.port.mac, netIp: peer.port.ip, netMask: peer.port.mask, pathLinks: peer.pathLinks, vlan: peer.vlan || 1 });
      }
      if (peer.port.helper && isIp(peer.port.helper)) {
        const res = ptTracePacket(lab, peer.dev.id, peer.port.helper, { checkReturn: false, skipOsi: true, skipArp: true });
        if (res.ok && res.targetDev) {
          const hp = res.hops && res.hops.length ? ptPortObj(res.targetDev, res.hops[res.hops.length - 1].port) : null;
          const tIp = (hp && hp.ip) || ptPrimaryIp(res.targetDev);
          const tMac = (hp && hp.mac) || (Object.values(res.targetDev.ports)[0] || {}).mac || '';
          if (res.targetDev.kind === 'server' && res.targetDev.services && res.targetDev.services.dhcp.enabled) {
            candidates.push({ srv: res.targetDev, pools: res.targetDev.services.dhcp.pools || [], excluded: [], srvIp: tIp, srvMac: tMac, relayDev: peer.dev, relayIp: peer.port.ip, relayMac: peer.port.mac, netIp: peer.port.ip, netMask: peer.port.mask, pathLinks: peer.pathLinks.concat(res.pathLinks), vlan: peer.vlan || 1 });
          } else if (res.targetDev.kind === 'router' && res.targetDev.dhcpServer && res.targetDev.dhcpServer.pools.length) {
            candidates.push({ srv: res.targetDev, pools: res.targetDev.dhcpServer.pools, excluded: res.targetDev.dhcpServer.excluded || [], srvIp: tIp, srvMac: tMac, relayDev: peer.dev, relayIp: peer.port.ip, relayMac: peer.port.mac, netIp: peer.port.ip, netMask: peer.port.mask, pathLinks: peer.pathLinks.concat(res.pathLinks), vlan: peer.vlan || 1 });
          }
        }
      }
    }
  }

  for (const c of candidates) {
    const pools = c.pools || [];
    const pool = pools.find(pl => {
      if (!isIp(pl.net) || !isIp(pl.mask)) return false;
      return ((ip2n(c.netIp) & ip2n(pl.mask)) >>> 0) === ip2n(pl.net);
    });
    if (!pool) continue;
    pool.leases = pool.leases || [];
    const existing = pool.leases.find(l => l.mac === p.mac);
    let ip = existing ? existing.ip : null;
    const minN = ip2n(pool.startIp || ptN2ip(ip2n(pool.net) + 1));
    const maxN = ip2n(pool.endIp || ptN2ip(ip2n(ptBcastAddr(pool.net, pool.mask)) - 1));
    if (!ip || ip2n(ip) < minN || ip2n(ip) > maxN || ptIpUsedAnywhere(lab, ip, dev.id) || ptIpExcluded(c.excluded, ip)) {
      ip = null;
      for (let n = minN; n <= maxN; n++) {
        const candIp = ptN2ip(n);
        if (candIp === pool.gw || candIp === pool.dns) continue;
        if (ptIpExcluded(c.excluded, candIp)) continue;
        if (ptIpUsedAnywhere(lab, candIp, dev.id)) continue;
        if (pool.leases.some(l => l.ip === candIp && l.mac !== p.mac)) continue;
        ip = candIp;
        break;
      }
    }
    if (!ip) continue;
    const srvIp = c.srvIp || c.netIp || ptPrimaryIp(c.srv) || '0.0.0.0';
    const srvMac = c.srvMac || (Object.values(c.srv.ports)[0] || {}).mac || ptGenMac();
    const vlan = (c.vlan && c.vlan > 1) ? c.vlan : clientVlan;
    const cTag = vlan > 1 ? ` (VLAN ${vlan})` : '';
    if (c.relayDev) {
      pushDhcp({
        iface: 'Packet Tracer', device: c.relayDev.name, proto: 'DHCP', l4Proto: 'UDP',
        srcIp: c.relayIp, srcPort: 67, dstIp: srvIp, dstPort: 67,
        srcMac: c.relayMac || ptGenMac(), dstMac: srvMac, vlan, ttl: 128, len: 342,
        info: `[${c.relayDev.name}] DHCP Discover (Relayed via ip helper-address -> ${srvIp}) [${xid}]${cTag}`,
        payload: `DHCP Message Type: DHCP Discover (Relayed)\nTransaction ID: ${xid}\nRelay Agent IP (giaddr): ${c.relayIp}\nDestination DHCP Server: ${srvIp}\nClient MAC Address: ${p.mac}`,
      });
    }
    pushDhcp({
      iface: 'Packet Tracer', device: c.srv.name, proto: 'DHCP', l4Proto: 'UDP',
      srcIp: srvIp, srcPort: 67, dstIp: '255.255.255.255', dstPort: 68,
      srcMac: srvMac, dstMac: 'FF-FF-FF-FF-FF-FF', vlan, ttl: 128, len: 342,
      info: `[${c.srv.name}] DHCP Offer - Offered ${ip} (Mask ${pool.mask}, GW ${pool.gw || '-'}) [${xid}]${cTag}`,
      payload: `DHCP Message Type: DHCP Offer (2)\nTransaction ID: ${xid}\nYour IP Address: ${ip}\nSubnet Mask: ${pool.mask}\nDefault Gateway: ${pool.gw || '-'}\nDNS Server: ${pool.dns || '-'}\nServer Identifier: ${srvIp}`,
    });
    pushDhcp({
      iface: 'Packet Tracer', device: dev.name, proto: 'DHCP', l4Proto: 'UDP',
      srcIp: '0.0.0.0', srcPort: 68, dstIp: '255.255.255.255', dstPort: 67,
      srcMac: p.mac, dstMac: 'FF-FF-FF-FF-FF-FF', vlan, ttl: 128, len: 342,
      info: `[${dev.name}] DHCP Request - Requested ${ip} (Server ${srvIp}) [${xid}]${cTag}`,
      payload: `DHCP Message Type: DHCP Request (3)\nTransaction ID: ${xid}\nRequested IP Address: ${ip}\nServer Identifier: ${srvIp}\nClient MAC Address: ${p.mac}`,
    });
    pushDhcp({
      iface: 'Packet Tracer', device: c.srv.name, proto: 'DHCP', l4Proto: 'UDP',
      srcIp: srvIp, srcPort: 67, dstIp: ip, dstPort: 68,
      srcMac: srvMac, dstMac: p.mac, vlan, ttl: 128, len: 342,
      info: `[${c.srv.name}] DHCP ACK - Assigned ${ip}/${maskBits(pool.mask)} GW ${pool.gw || '-'} DNS ${pool.dns || '-'} [${xid}]${cTag}`,
      payload: `DHCP Message Type: DHCP ACK (5)\nTransaction ID: ${xid}\nYour IP Address: ${ip}\nSubnet Mask: ${pool.mask}\nDefault Gateway: ${pool.gw || '-'}\nDNS Server: ${pool.dns || '-'}\nIP Lease Time: 86400s`,
    });
    pushDhcp({
      iface: 'Packet Tracer', device: dev.name, proto: 'ARP', l4Proto: 'ARP',
      srcIp: ip, dstIp: ip, srcMac: p.mac, dstMac: 'FF-FF-FF-FF-FF-FF', vlan, ttl: 1, len: 42,
      info: `[${dev.name}] Gratuitous ARP for ${ip} (Request)${cTag}`,
      payload: `Gratuitous ARP Announcement (RFC 5227): ${dev.name} (${p.mac}) announces ${ip}`,
    });

    pool.leases = pool.leases.filter(l => l.mac !== p.mac);
    pool.leases.push({ mac: p.mac, ip, host: dev.name, t: Date.now() });
    p.ip = ip;
    p.mask = pool.mask;
    dev.gw = pool.gw && pool.gw !== '0.0.0.0' ? pool.gw : '';
    dev.dns = pool.dns && pool.dns !== '0.0.0.0' ? pool.dns : '';
    dev.dhcp = true;
    dev._dhcpServerIp = srvIp;
    dev._dhcpServerMac = srvMac;
    ptLearnMacs(lab, dev, p.name, c.pathLinks || [], c.vlan);
    ptRecompute(lab);
    return { ok: true, ip, mask: pool.mask, gw: dev.gw, dns: dev.dns, server: c.srv.name, serverIp: srvIp, serverDev: c.srv, pathLinks: c.pathLinks || [], dhcpEvents };
  }

  // Fallback to APIPA 169.254.x.y
  let hash = 0;
  for (const ch of (dev.id + p.mac)) hash = (hash * 31 + ch.charCodeAt(0)) & 0xffff;
  const apipa = `169.254.${((hash >> 8) & 254) || 1}.${(hash & 253) || 2}`;
  p.ip = apipa;
  p.mask = '255.255.0.0';
  dev.gw = '';
  dev.dns = '';
  dev.dhcp = true;
  dev._dhcpServerIp = '';
  dev._dhcpServerMac = '';
  pushDhcp({
    iface: 'Packet Tracer', device: dev.name, proto: 'ARP', l4Proto: 'ARP',
    srcIp: '0.0.0.0', dstIp: apipa, srcMac: p.mac, dstMac: 'FF-FF-FF-FF-FF-FF', vlan: clientVlan, ttl: 1, len: 42,
    info: `[${dev.name}] ARP Probe for ${apipa} (APIPA fallback)${vTag}`,
    payload: `ARP Probe (RFC 5227): DHCP timed out; ${dev.name} probes link-local ${apipa}`,
  });
  ptRecompute(lab);
  return { ok: false, apipa: true, ip: apipa, mask: '255.255.0.0', msg: 'DHCP failed. APIPA is being used.', dhcpEvents };
}

function ptFindLocalTargetOnDomain(lab, dev, outPortName, targetIp) {
  const peers = ptL2Domain(lab, dev.id, outPortName);
  for (const peer of peers) {
    if (peer.port.ip === targetIp) return peer;
  }
  return null;
}

const PT_ARP_TTL_MS = 120000; // 2 minutes idle timeout for dynamic ARP entries

function ptClearAllArpTables(lab) {
  if (!lab || !Array.isArray(lab.devices)) return;
  for (const d of lab.devices) d.arpTable = {};
}

function ptPruneExpiredArp(dev, now = Date.now()) {
  if (!dev || !dev.arpTable) return;
  for (const [ip, ent] of Object.entries(dev.arpTable)) {
    if (!ent || !ent.t || (now - ent.t >= PT_ARP_TTL_MS)) {
      delete dev.arpTable[ip];
    }
  }
}

function ptTracePacket(lab, srcDevId, dstIp, opts = {}) {
  const srcDev = lab.devices.find(d => d.id === srcDevId);
  if (!srcDev) return { ok: false, reason: 'Source device not found', hops: [], pathLinks: [] };
  if (!isIp(dstIp)) return { ok: false, reason: 'Invalid destination IP address', hops: [], pathLinks: [] };

  ptRecompute(lab);
  const arpEvents = [];
  // Self-IP check
  for (const rp of ptAllRoutablePorts(lab, srcDev)) {
    if (rp.up && rp.port.ip === dstIp) {
      const selfRes = { ok: true, srcIp: dstIp, dstIp, targetDev: srcDev, hops: [{ fromDev: srcDev, outPort: rp.name, route: null, dev: srcDev, ip: dstIp, port: rp.name, pathLinks: [], vlan: rp.vlan || 1, ms: 0 }], pathLinks: [], returnPathLinks: [], returnHops: [], arpEvents, rtt: 1 };
      if (!opts.skipOsi) selfRes.osiEvents = ptBuildOsiEvents(lab, srcDev, dstIp, selfRes, opts.protoMeta);
      return selfRes;
    }
  }

  // Pick initial route from srcDev
  const r0 = ptLookupRoute(srcDev, dstIp);
  if (!r0) {
    const fail0 = { ok: false, srcIp: ptPrimaryIp(srcDev) || '0.0.0.0', dstIp, reason: 'Destination host unreachable (no route)', hops: [], pathLinks: [], returnPathLinks: [], returnHops: [], arpEvents };
    if (!opts.skipOsi) fail0.osiEvents = ptBuildOsiEvents(lab, srcDev, dstIp, fail0, opts.protoMeta);
    return fail0;
  }
  const outP0 = ptPortObj(srcDev, r0.outPort);
  const srcIp = (outP0 && outP0.ip) || ptPrimaryIp(srcDev);
  if (!srcIp) {
    const failIp = { ok: false, srcIp: '0.0.0.0', dstIp, reason: 'Source has no IP address configured', hops: [], pathLinks: [], returnPathLinks: [], returnHops: [], arpEvents };
    if (!opts.skipOsi) failIp.osiEvents = ptBuildOsiEvents(lab, srcDev, dstIp, failIp, opts.protoMeta);
    return failIp;
  }

  let cur = srcDev;
  let ttl = 32;
  const hops = [];
  const pathLinks = [];
  const visitedDevs = new Set([cur.id]);
  let targetDev = null;

  let hopArpCur = [];
  const failRet = (reason, tDev) => {
    if (hops.length && hopArpCur.length) {
      hops[hops.length - 1].postArpEvents = hopArpCur.slice();
    }
    const res = { ok: false, srcIp, dstIp, targetDev: tDev || null, reason, hops, pathLinks, returnPathLinks: [], returnHops: [], arpEvents };
    if (!opts.skipOsi) res.osiEvents = ptBuildOsiEvents(lab, srcDev, dstIp, res, opts.protoMeta);
    return res;
  };

  while (ttl-- > 0) {
    hopArpCur = [];
    const route = ptLookupRoute(cur, dstIp);
    if (!route) return failRet(`Destination unreachable at ${cur.name}`);
    const nextIp = route.nextHop || dstIp;
    let hit = ptFindLocalTargetOnDomain(lab, cur, route.outPort, nextIp);
    // Support router loopback IPs reachable on the router reached via route.nextHop or connected peer
    if (!hit && route.nextHop) {
      const nhHit = ptFindLocalTargetOnDomain(lab, cur, route.outPort, route.nextHop);
      if (nhHit) hit = nhHit;
    }
    const arpTargetIp = (route.nextHop && hit && hit.port && hit.port.ip === route.nextHop) ? route.nextHop : nextIp;
    if (!opts.skipArp && !/^Serial/i.test(route.outPort || '')) {
      const now = Date.now();
      cur.arpTable = cur.arpTable || {};
      ptPruneExpiredArp(cur, now);
      const srcPortObj = ptPortObj(cur, route.outPort);
      const hopSrcIp = (srcPortObj && srcPortObj.ip) || srcIp;
      if (!cur.arpTable[arpTargetIp]) {
        const srcMac = (srcPortObj && srcPortObj.mac) || ptGenMac();
        const vlan = (hit && hit.vlan > 1) ? hit.vlan : ((srcPortObj && srcPortObj.vlan > 1) ? srcPortObj.vlan : 0);
        const l2Peers = ptL2Domain(lab, cur.id, route.outPort);
        const floodMap = new Map();
        for (const peer of l2Peers) {
          if (peer.dev.id === cur.id) continue;
          if (hit && peer.dev.id === hit.dev.id) continue;
          if (!floodMap.has(peer.dev.id)) {
            floodMap.set(peer.dev.id, {
              devId: peer.dev.id, devName: peer.dev.name, portName: peer.portName, pathLinks: peer.pathLinks || [],
            });
          }
        }
        const floodPeers = [...floodMap.values()];
        const reqAe = {
          iface: 'Packet Tracer', device: cur.name, proto: 'ARP', l4Proto: 'ARP',
          srcIp: hopSrcIp, dstIp: arpTargetIp, srcMac, dstMac: 'FF-FF-FF-FF-FF-FF',
          vlan, ttl: 1, len: 42,
          isReply: false,
          srcDevId: cur.id,
          dstDevId: hit ? hit.dev.id : null,
          outPort: route.outPort,
          inPort: hit ? hit.portName : '-',
          pathLinks: hit ? (hit.pathLinks || []) : [],
          floodPeers,
          info: `[${cur.name}] Who has ${arpTargetIp}? Tell ${hopSrcIp}${vlan > 1 ? ` (VLAN ${vlan})` : ''}`,
          payload: `ARP Request (Broadcast): ${cur.name} (${hopSrcIp}, ${srcMac}) asks Who has ${arpTargetIp}?`,
        };
        arpEvents.push(reqAe);
        hopArpCur.push(reqAe);
        if (hit && hit.port && hit.port.mac) {
          cur.arpTable[arpTargetIp] = { mac: hit.port.mac, port: route.outPort, vlan: vlan || 1, t: now };
          hit.dev.arpTable = hit.dev.arpTable || {};
          hit.dev.arpTable[hopSrcIp] = { mac: srcMac, port: hit.portName, vlan: vlan || 1, t: now };
          const repAe = {
            iface: 'Packet Tracer', device: hit.dev.name, proto: 'ARP', l4Proto: 'ARP',
            srcIp: arpTargetIp, dstIp: hopSrcIp, srcMac: hit.port.mac, dstMac: srcMac,
            vlan, ttl: 1, len: 42,
            isReply: true,
            srcDevId: hit.dev.id,
            dstDevId: cur.id,
            outPort: hit.portName,
            inPort: route.outPort,
            pathLinks: (hit.pathLinks || []).slice().reverse().map(l => ({ ...l, from: l.to, to: l.from })),
            info: `[${hit.dev.name}] ${arpTargetIp} is at ${hit.port.mac}${vlan > 1 ? ` (VLAN ${vlan})` : ''}`,
            payload: `ARP Reply (Unicast): ${hit.dev.name} answers ${arpTargetIp} is at ${hit.port.mac}`,
          };
          arpEvents.push(repAe);
          hopArpCur.push(repAe);
        }
      } else {
        cur.arpTable[arpTargetIp].t = now;
        if (hit && hit.dev && hit.dev.arpTable && hit.dev.arpTable[hopSrcIp]) {
          hit.dev.arpTable[hopSrcIp].t = now;
        }
      }
    }
    if (!hit) {
      return failRet(route.nextHop ? `Next hop ${route.nextHop} unreachable from ${cur.name}` : `Request timed out (ARP failed for ${dstIp})`);
    }
    ptLearnMacs(lab, cur, route.outPort, hit.pathLinks, hit.vlan);
    for (const pl of hit.pathLinks) pathLinks.push(pl);
    hops.push({ fromDev: cur, outPort: route.outPort, route, dev: hit.dev, ip: hit.port.ip, port: hit.portName, pathLinks: hit.pathLinks, vlan: hit.vlan || 1, ms: hops.length + 1, arpEvents: hopArpCur });
    hopArpCur = [];

    // Did we reach the final destination IP (either on peer interface or loopback on peer router)?
    const hasLoopTarget = Object.values(hit.dev.loopbacks || {}).some(l => l.up && l.ip === dstIp);
    if ((nextIp === dstIp && hit.port.ip === dstIp) || (hasLoopTarget && !route.nextHop) || hasLoopTarget && route.nextHop === hit.port.ip) {
      targetDev = hit.dev;
      break;
    }
    if (visitedDevs.has(hit.dev.id)) return failRet('Routing loop detected');
    visitedDevs.add(hit.dev.id);
    if (hit.dev.kind !== 'router') return failRet(`${hit.dev.name} cannot forward packets`);
    cur = hit.dev;
  }

  if (!targetDev) return failRet('TTL expired in transit');

  let returnPathLinks = [], returnHops = [];
  if (opts.checkReturn !== false) {
    const rev = ptTracePacket(lab, targetDev.id, srcIp, { checkReturn: false, skipOsi: true, skipArp: opts.skipArp });
    if (rev.arpEvents && rev.arpEvents.length) arpEvents.push(...rev.arpEvents);
    returnPathLinks = rev.pathLinks || [];
    returnHops = rev.hops || [];
    if (!rev.ok) {
      return failRet(`Request timed out (no return route from ${targetDev.name} to ${srcIp})`, targetDev);
    }
  }

  const outRes = { ok: true, srcIp, dstIp, targetDev, hops, pathLinks, returnPathLinks, returnHops, arpEvents, rtt: Math.max(1, hops.length * 2) };
  if (!opts.skipOsi) outRes.osiEvents = ptBuildOsiEvents(lab, srcDev, dstIp, outRes, opts.protoMeta);
  return outRes;
}

function ptBuildOsiEvents(lab, srcDev, dstIp, res, protoMeta) {
  const pm = Object.assign({ protocol: 'ICMP', l4Proto: 'ICMP', reqSummary: '', repSummary: '', srcPort: 0, dstPort: 0 }, protoMeta || {});
  const isAppProto = pm.protocol !== 'ICMP';
  const events = [];
  let pktSeq = 0;
  const empty7 = () => ({ 7: null, 6: null, 5: null, 4: null, 3: null, 2: null, 1: null });
  const linkPortOn = (link, devId) => (link.a === devId ? link.pa : link.pb);

  function addArpEvent(ae) {
    if (!ae || !ae.srcDevId) return;
    const aDev = lab.devices.find(d => d.id === ae.srcDevId);
    if (!aDev) return;
    const floodPeers = (!ae.isReply && Array.isArray(ae.floodPeers)) ? ae.floodPeers : [];
    const rawBDev = ae.dstDevId ? lab.devices.find(d => d.id === ae.dstDevId) : null;
    const fallbackPeer = (!rawBDev && floodPeers.length) ? floodPeers[0] : null;
    const bDev = rawBDev || (fallbackPeer ? lab.devices.find(d => d.id === fallbackPeer.devId) : null);
    const pktId = pktSeq++;
    const isReply = !!ae.isReply;
    const phase = isReply ? 'ARP Reply' : 'ARP Request';
    const direction = isReply ? 'Response' : 'Request';
    const v = Number(ae.vlan) > 1 ? Number(ae.vlan) : 1;
    const vTag = v > 1 ? ` (802.1Q VLAN ${v})` : '';
    const outPort = ae.outPort || '-';
    const inPort = rawBDev ? (ae.inPort || '-') : (fallbackPeer ? fallbackPeer.portName : '-');
    const pLinks = rawBDev ? (ae.pathLinks || []) : (fallbackPeer ? (fallbackPeer.pathLinks || []) : []);
    const summary = isReply ? `${ae.srcIp} is at ${ae.srcMac}` : `Who has ${ae.dstIp}? Tell ${ae.srcIp}`;

    const origOut = empty7();
    origOut[3] = `ARP ${phase}: ${summary}`;
    origOut[2] = `Ethernet II ${ae.srcMac} -> ${ae.dstMac}${vTag}`;
    origOut[1] = outPort !== '-' ? `Port ${ptShortPort(outPort)}` : '-';
    events.push({
      idx: events.length, _pktId: pktId, direction, phase, protocol: 'ARP', l4Proto: 'ARP',
      srcPort: 0, dstPort: 0, appSummary: summary, icmpType: 0, icmpCode: 0,
      devId: aDev.id, devName: aDev.name, devKind: aDev.kind,
      inPort: '-', outPort,
      segFrom: pLinks[0] ? pLinks[0].from : aDev.id,
      segTo: pLinks[0] ? pLinks[0].to : (bDev ? bDev.id : null),
      ttlIn: 1, ttlOut: 1, srcIp: ae.srcIp || '0.0.0.0', dstIp: ae.dstIp || '0.0.0.0',
      inMacSrc: '-', inMacDst: '-', outMacSrc: ae.srcMac || '-', outMacDst: ae.dstMac || '-',
      vlan: v, routeStr: 'Local ARP Resolution',
      inLayers: empty7(), outLayers: origOut, dropped: !isReply && !rawBDev && !pLinks.length,
      dropReason: (!isReply && !rawBDev && !pLinks.length) ? `ARP timeout (no host for ${ae.dstIp})` : '',
      steps: [
        `1. Device ${aDev.name} creates ${phase}: ${summary}.`,
        `2. Layer 2 builds Ethernet II ${isReply ? 'Unicast' : 'Broadcast'} frame${vTag}: Src ${ae.srcMac}, Dst ${ae.dstMac}.`,
        `3. Layer 1 transmits frame out ${ptShortPort(outPort)}.`,
      ],
    });
    if (!bDev) return;

    for (let si = 0; si < pLinks.length - 1; si++) {
      const segIn = pLinks[si];
      const segOut = pLinks[si + 1];
      const sw = lab.devices.find(d => d.id === segIn.to);
      if (!sw || sw.kind !== 'switch') continue;
      const swInPort = linkPortOn(segIn.link, sw.id);
      const swOutPort = linkPortOn(segOut.link, sw.id);
      const swInL = empty7(), swOutL = empty7();
      swInL[1] = `Port ${ptShortPort(swInPort)}`;
      swInL[2] = `Ethernet II ${ae.srcMac} -> ${ae.dstMac} (VLAN ${v})`;
      swOutL[1] = `Port ${ptShortPort(swOutPort)}`;
      swOutL[2] = `Ethernet II ${ae.srcMac} -> ${ae.dstMac} (VLAN ${v})`;
      let broadcastTargets = null;
      if (!isReply && floodPeers.length) {
        const bMap = new Map();
        if (segOut && segOut.to) bMap.set(segOut.to, { fromDevId: sw.id, toDevId: segOut.to, isMatch: !!rawBDev });
        for (const fp of floodPeers) {
          for (const fpl of (fp.pathLinks || [])) {
            if (fpl.from === sw.id && fpl.to !== segIn.from && !bMap.has(fpl.to)) {
              bMap.set(fpl.to, { fromDevId: sw.id, toDevId: fpl.to, isMatch: false });
            }
          }
        }
        if (bMap.size > 1) broadcastTargets = [...bMap.values()];
      }
      events.push({
        idx: events.length, _pktId: pktId, direction, phase, protocol: 'ARP', l4Proto: 'ARP',
        srcPort: 0, dstPort: 0, appSummary: summary, icmpType: 0, icmpCode: 0,
        devId: sw.id, devName: sw.name, devKind: sw.kind,
        inPort: swInPort, outPort: swOutPort, segFrom: sw.id, segTo: segOut.to,
        broadcastTargets,
        ttlIn: 1, ttlOut: 1, srcIp: ae.srcIp || '0.0.0.0', dstIp: ae.dstIp || '0.0.0.0',
        inMacSrc: ae.srcMac || '-', inMacDst: ae.dstMac || '-', outMacSrc: ae.srcMac || '-', outMacDst: ae.dstMac || '-',
        vlan: v, routeStr: 'L2 Switching (ARP)',
        inLayers: swInL, outLayers: swOutL, dropped: false, dropReason: '',
        steps: [
          `1. ARP frame arrives at ${ptShortPort(swInPort)} (VLAN ${v}).`,
          `2. Switch ${sw.name} learns Src MAC ${ae.srcMac} and ${isReply ? `forwards toward ${ptShortPort(swOutPort)}` : (broadcastTargets ? `floods broadcast frame across ${broadcastTargets.length} port(s)` : `floods broadcast out ${ptShortPort(swOutPort)}`)}.`,
        ],
      });
    }

    const dropPeers = !isReply ? floodPeers.filter(fp => fp.devId !== bDev.id) : [];
    const broadcastDrops = dropPeers.length
      ? dropPeers.map(fp => ({ devId: fp.devId, devName: fp.devName, portName: fp.portName }))
      : null;
    const dstInL = empty7();
    dstInL[1] = inPort !== '-' ? `Port ${ptShortPort(inPort)}` : '-';
    dstInL[2] = `Ethernet II ${ae.srcMac} -> ${ae.dstMac}${vTag}`;
    dstInL[3] = `ARP ${phase}: ${summary}`;
    events.push({
      idx: events.length, _pktId: pktId, direction, phase, protocol: 'ARP', l4Proto: 'ARP',
      srcPort: 0, dstPort: 0, appSummary: summary, icmpType: 0, icmpCode: 0,
      devId: bDev.id, devName: bDev.name, devKind: bDev.kind,
      inPort, outPort: '-', segFrom: null, segTo: null,
      broadcastDrops,
      ttlIn: 1, ttlOut: 1, srcIp: ae.srcIp || '0.0.0.0', dstIp: ae.dstIp || '0.0.0.0',
      inMacSrc: ae.srcMac || '-', inMacDst: ae.dstMac || '-', outMacSrc: '-', outMacDst: '-',
      vlan: v, routeStr: 'Local Delivery',
      inLayers: dstInL, outLayers: empty7(), dropped: !rawBDev,
      dropReason: !rawBDev ? `Target IP ${ae.dstIp} does not match ${bDev.name}` : '',
      steps: !rawBDev ? [
        `1. Broadcast ARP Request arrives on ${ptShortPort(inPort)}${vTag} at ${bDev.name}.`,
        `2. Target IP ${ae.dstIp} does not match ${bDev.name} — frame discarded.`,
      ] : [
        `1. Frame arrives on ${ptShortPort(inPort)}${vTag} at ${bDev.name}.`,
        isReply
          ? `2. ${bDev.name} updates its ARP cache: ${ae.srcIp} -> ${ae.srcMac}.`
          : `2. Target IP ${ae.dstIp} matches ${bDev.name}; prepares ARP Reply with MAC.`,
        ...(broadcastDrops ? [`3. Non-target hosts (${broadcastDrops.map(d => d.devName).join(', ')}) discard broadcast ARP.`] : []),
      ],
    });
  }

  function addPhase(phase, pSrcDev, pSrcIp, pDstIp, pHops, pOk, pReason, fallbackArpEvents) {
    const pktId = pktSeq++;
    const isReply = /Reply|Response|200 OK|Offer|Ack/i.test(phase);
    const direction = isReply ? 'Response' : 'Request';
    const icmpType = !isAppProto ? (phase === 'Echo Request' ? 8 : 0) : 0;
    const sp = isReply ? pm.dstPort : pm.srcPort;
    const dp = isReply ? pm.srcPort : pm.dstPort;
    const l7Txt = isAppProto ? (isReply ? pm.repSummary : pm.reqSummary) : null;
    const l4Txt = isAppProto
      ? `${pm.l4Proto} SrcPort:${sp} -> DstPort:${dp}`
      : `ICMP ${phase} (Type ${icmpType}, Code 0)`;
    let ttl = 128;

    if (!pHops.length) {
      for (const ae of (fallbackArpEvents || [])) addArpEvent(ae);
      const outL = empty7();
      if (l7Txt) outL[7] = l7Txt;
      outL[4] = l4Txt;
      outL[3] = `IPv4 ${pSrcIp} -> ${pDstIp}`;
      events.push({
        idx: events.length, _pktId: pktId, direction, phase, protocol: pm.protocol, l4Proto: pm.l4Proto,
        srcPort: sp, dstPort: dp, appSummary: l7Txt || '',
        icmpType, icmpCode: 0,
        devId: pSrcDev.id, devName: pSrcDev.name, devKind: pSrcDev.kind,
        inPort: '-', outPort: '-', segFrom: null, segTo: null,
        ttlIn: ttl, ttlOut: ttl, srcIp: pSrcIp, dstIp: pDstIp,
        inMacSrc: '-', inMacDst: '-', outMacSrc: '-', outMacDst: '-', vlan: 1, routeStr: 'None',
        inLayers: empty7(), outLayers: outL, dropped: true, dropReason: pReason,
        steps: [
          `1. Device ${pSrcDev.name} generates ${pm.protocol} ${phase} to ${pDstIp}.`,
          `2. Layer 3 routing table lookup for ${pDstIp} failed: ${pReason}.`,
          `3. Packet dropped before transmission.`,
        ],
      });
      return;
    }

    const h0 = pHops[0];
    if (h0.arpEvents && h0.arpEvents.length) {
      for (const ae of h0.arpEvents) addArpEvent(ae);
    }
    const pOut0 = ptPortObj(pSrcDev, h0.outPort);
    const pIn0 = ptPortObj(h0.dev, h0.port);
    const macS0 = (pOut0 && pOut0.mac) || ptGenMac();
    const macD0 = (pIn0 && pIn0.mac) || ptGenMac();
    const v0 = h0.vlan || 1;
    const v0Tag = v0 > 1 ? ` (802.1Q VLAN ${v0})` : '';
    const origOut = empty7();
    if (l7Txt) origOut[7] = l7Txt;
    origOut[4] = l4Txt;
    origOut[3] = `IPv4 ${pSrcIp} -> ${pDstIp} (TTL ${ttl})`;
    origOut[2] = `Ethernet II ${macS0} -> ${macD0}${v0Tag}`;
    origOut[1] = `Port ${ptShortPort(h0.outPort)}`;
    events.push({
      idx: events.length, _pktId: pktId, direction, phase, protocol: pm.protocol, l4Proto: pm.l4Proto,
      srcPort: sp, dstPort: dp, appSummary: l7Txt || '',
      icmpType, icmpCode: 0,
      devId: pSrcDev.id, devName: pSrcDev.name, devKind: pSrcDev.kind,
      inPort: '-', outPort: h0.outPort,
      segFrom: h0.pathLinks[0] ? h0.pathLinks[0].from : pSrcDev.id,
      segTo: h0.pathLinks[0] ? h0.pathLinks[0].to : h0.dev.id,
      ttlIn: ttl, ttlOut: ttl, srcIp: pSrcIp, dstIp: pDstIp,
      inMacSrc: '-', inMacDst: '-', outMacSrc: macS0, outMacDst: macD0, vlan: v0,
      routeStr: h0.route ? `${h0.route.code} ${h0.route.net}/${h0.route.bits}` : 'Connected',
      inLayers: empty7(), outLayers: origOut, dropped: false, dropReason: '',
      steps: [
        l7Txt
          ? `1. Application layer builds ${l7Txt}; Layer 4 encapsulates ${l4Txt}.`
          : `1. Higher layer creates ICMP ${phase} payload (Type ${icmpType}, Code 0).`,
        `2. Layer 3 encapsulates IPv4 header: Src ${pSrcIp}, Dst ${pDstIp}, TTL=${ttl}.`,
        `3. Routing lookup selects ${h0.route ? `${h0.route.code} ${h0.route.net}/${h0.route.bits}` : 'local subnet'} out ${ptShortPort(h0.outPort)}.`,
        `4. Layer 2 encapsulates Ethernet II frame${v0Tag}: Src MAC ${macS0}, Dst MAC ${macD0}.`,
        `5. Layer 1 transmits bits out ${ptShortPort(h0.outPort)}.`,
      ],
    });

    for (let hi = 0; hi < pHops.length; hi++) {
      const h = pHops[hi];
      const pOutCur = ptPortObj(h.fromDev, h.outPort);
      const pInCur = ptPortObj(h.dev, h.port);
      const segMacSrc = (pOutCur && pOutCur.mac) || ptGenMac();
      const segMacDst = (pInCur && pInCur.mac) || ptGenMac();
      const hv = h.vlan || 1;
      const hvTag = hv > 1 ? ` (802.1Q VLAN ${hv})` : '';

      // Intermediate switches along this L2 hop
      for (let si = 0; si < h.pathLinks.length - 1; si++) {
        const segIn = h.pathLinks[si];
        const segOut = h.pathLinks[si + 1];
        const sw = lab.devices.find(d => d.id === segIn.to);
        if (!sw || sw.kind !== 'switch') continue;
        const swInPort = linkPortOn(segIn.link, sw.id);
        const swOutPort = linkPortOn(segOut.link, sw.id);
        const swInL = empty7(), swOutL = empty7();
        swInL[1] = `Port ${ptShortPort(swInPort)}`;
        swInL[2] = `Ethernet II ${segMacSrc} -> ${segMacDst} (VLAN ${hv})`;
        swOutL[1] = `Port ${ptShortPort(swOutPort)}`;
        swOutL[2] = `Ethernet II ${segMacSrc} -> ${segMacDst} (VLAN ${hv})`;
        events.push({
          idx: events.length, _pktId: pktId, direction, phase, protocol: pm.protocol, l4Proto: pm.l4Proto,
          srcPort: sp, dstPort: dp, appSummary: l7Txt || '',
          icmpType, icmpCode: 0,
          devId: sw.id, devName: sw.name, devKind: sw.kind,
          inPort: swInPort, outPort: swOutPort, segFrom: sw.id, segTo: segOut.to,
          ttlIn: ttl, ttlOut: ttl, srcIp: pSrcIp, dstIp: pDstIp,
          inMacSrc: segMacSrc, inMacDst: segMacDst, outMacSrc: segMacSrc, outMacDst: segMacDst,
          vlan: hv, routeStr: 'L2 Switching (No L3 lookup)',
          inLayers: swInL, outLayers: swOutL, dropped: false, dropReason: '',
          steps: [
            `1. Frame arrives at Layer 1 on ${ptShortPort(swInPort)} (VLAN ${hv}).`,
            `2. Switch ${sw.name} inspects Layer 2 Ethernet header; learns Src MAC ${segMacSrc} on ${ptShortPort(swInPort)}.`,
            `3. MAC table lookup for Dst MAC ${segMacDst} matches ${ptShortPort(swOutPort)}.`,
            `4. Switch forwards frame untouched at Layer 3 out ${ptShortPort(swOutPort)}.`,
          ],
        });
      }

      const nextH = pHops[hi + 1];
      const inL = empty7();
      inL[1] = `Port ${ptShortPort(h.port)}`;
      inL[2] = `Ethernet II ${segMacSrc} -> ${segMacDst}${hvTag}`;
      inL[3] = `IPv4 ${pSrcIp} -> ${pDstIp} (TTL ${ttl})`;
      if (!nextH) {
        inL[4] = l4Txt;
        if (l7Txt) inL[7] = l7Txt;
      }

      if (nextH) {
        const ttlIn = ttl;
        ttl = Math.max(1, ttl - 1);
        const rOutP = ptPortObj(h.dev, nextH.outPort);
        const rNextInP = ptPortObj(nextH.dev, nextH.port);
        const newMacSrc = (rOutP && rOutP.mac) || ptGenMac();
        const newMacDst = (rNextInP && rNextInP.mac) || ptGenMac();
        const nv = nextH.vlan || 1;
        const nvTag = nv > 1 ? ` (802.1Q VLAN ${nv})` : '';
        const outL = empty7();
        outL[3] = `IPv4 ${pSrcIp} -> ${pDstIp} (TTL ${ttl})`;
        outL[2] = `Ethernet II ${newMacSrc} -> ${newMacDst}${nvTag}`;
        outL[1] = `Port ${ptShortPort(nextH.outPort)}`;
        const rtStr = nextH.route ? `${nextH.route.code} ${nextH.route.net}/${nextH.route.bits}` : 'Connected';
        if (nextH.arpEvents && nextH.arpEvents.length) {
          events.push({
            idx: events.length, _pktId: pktId, _arpHold: true, direction, phase, protocol: pm.protocol, l4Proto: pm.l4Proto,
            srcPort: sp, dstPort: dp, appSummary: l7Txt || '',
            icmpType, icmpCode: 0,
            devId: h.dev.id, devName: h.dev.name, devKind: h.dev.kind,
            inPort: h.port, outPort: '-',
            segFrom: null, segTo: null,
            ttlIn, ttlOut: ttl, srcIp: pSrcIp, dstIp: pDstIp,
            inMacSrc: segMacSrc, inMacDst: segMacDst, outMacSrc: '-', outMacDst: '-',
            vlan: nv, routeStr: rtStr,
            inLayers: inL, outLayers: empty7(), dropped: false, dropReason: '',
            steps: [
              `1. Frame received on ${ptShortPort(h.port)}${hvTag}; IPv4 header inspected (Dst ${pDstIp}, TTL ${ttlIn} -> ${ttl}).`,
              `2. Routing table lookup matches ${rtStr} via ${ptShortPort(nextH.outPort)}.`,
              `3. Next-hop MAC not cached — buffering packet while ARP resolves ${ptShortPort(nextH.outPort)}.`,
            ],
          });
          for (const ae of nextH.arpEvents) addArpEvent(ae);
        }
        events.push({
          idx: events.length, _pktId: pktId, direction, phase, protocol: pm.protocol, l4Proto: pm.l4Proto,
          srcPort: sp, dstPort: dp, appSummary: l7Txt || '',
          icmpType, icmpCode: 0,
          devId: h.dev.id, devName: h.dev.name, devKind: h.dev.kind,
          inPort: h.port, outPort: nextH.outPort,
          segFrom: nextH.pathLinks[0] ? nextH.pathLinks[0].from : h.dev.id,
          segTo: nextH.pathLinks[0] ? nextH.pathLinks[0].to : nextH.dev.id,
          ttlIn, ttlOut: ttl, srcIp: pSrcIp, dstIp: pDstIp,
          inMacSrc: segMacSrc, inMacDst: segMacDst, outMacSrc: newMacSrc, outMacDst: newMacDst,
          vlan: nv, routeStr: rtStr,
          inLayers: inL, outLayers: outL, dropped: false, dropReason: '',
          steps: [
            `1. Frame received on ${ptShortPort(h.port)}${hvTag}; Layer 2 destination MAC ${segMacDst} matches router interface.`,
            `2. Layer 2 Ethernet header stripped; IPv4 header inspected (Dst ${pDstIp}, TTL ${ttlIn} -> ${ttl}).`,
            `3. Routing table lookup matches ${rtStr} via ${ptShortPort(nextH.outPort)}.`,
            `4. New Ethernet II header built${nvTag}: Src MAC ${newMacSrc}, Dst MAC ${newMacDst}.`,
            `5. Frame transmitted out ${ptShortPort(nextH.outPort)}.`,
          ],
        });
      } else {
        if (h.postArpEvents && h.postArpEvents.length) {
          events.push({
            idx: events.length, _pktId: pktId, _arpHold: true, direction, phase, protocol: pm.protocol, l4Proto: pm.l4Proto,
            srcPort: sp, dstPort: dp, appSummary: l7Txt || '',
            icmpType, icmpCode: 0,
            devId: h.dev.id, devName: h.dev.name, devKind: h.dev.kind,
            inPort: h.port, outPort: '-', segFrom: null, segTo: null,
            ttlIn: ttl, ttlOut: ttl, srcIp: pSrcIp, dstIp: pDstIp,
            inMacSrc: segMacSrc, inMacDst: segMacDst, outMacSrc: '-', outMacDst: '-',
            vlan: hv, routeStr: 'ARP Lookup',
            inLayers: inL, outLayers: empty7(), dropped: false, dropReason: '',
            steps: [
              `1. Packet arrives at ${h.dev.name}; buffering while attempting ARP resolution for next hop.`,
            ],
          });
          for (const ae of h.postArpEvents) addArpEvent(ae);
        }
        const dropped = !pOk;
        events.push({
          idx: events.length, _pktId: pktId, direction, phase, protocol: pm.protocol, l4Proto: pm.l4Proto,
          srcPort: sp, dstPort: dp, appSummary: l7Txt || '',
          icmpType, icmpCode: 0,
          devId: h.dev.id, devName: h.dev.name, devKind: h.dev.kind,
          inPort: h.port, outPort: '-', segFrom: null, segTo: null,
          ttlIn: ttl, ttlOut: ttl, srcIp: pSrcIp, dstIp: pDstIp,
          inMacSrc: segMacSrc, inMacDst: segMacDst, outMacSrc: '-', outMacDst: '-',
          vlan: hv, routeStr: 'Local Delivery',
          inLayers: inL, outLayers: empty7(), dropped, dropReason: dropped ? pReason : '',
          steps: dropped ? [
            `1. Packet arrives on ${ptShortPort(h.port)} at ${h.dev.name}.`,
            `2. Processing failed: ${pReason}.`,
            `3. Device drops the packet.`,
          ] : [
            `1. Frame arrives on ${ptShortPort(h.port)}${hvTag}; Dst MAC ${segMacDst} matches ${h.dev.name}.`,
            `2. IPv4 destination ${pDstIp} matches local interface.`,
            isReply
              ? `3. ${pm.protocol} ${phase} delivered to ${h.dev.name} — Transaction Successful!`
              : `3. ${pm.protocol} ${phase} delivered; ${h.dev.name} prepares reply to ${pSrcIp}.`,
          ],
        });
      }
    }
  }

  const reqName = isAppProto ? (pm.reqPhase || `${pm.protocol} Request`) : 'Echo Request';
  const repName = isAppProto ? (pm.repPhase || `${pm.protocol} Response`) : 'Echo Reply';
  addPhase(reqName, srcDev, res.srcIp, dstIp, res.hops, res.ok || !!res.targetDev, res.reason, res.arpEvents);
  if (res.ok && res.targetDev && res.returnHops && res.returnHops.length) {
    addPhase(repName, res.targetDev, dstIp, res.srcIp, res.returnHops, true, '');
  }
  return events;
}

function ptBuildDhcpPdu(lab, srcDev, r) {
  const empty7 = () => ({ 7: null, 6: null, 5: null, 4: null, 3: null, 2: null, 1: null });
  const linkPortOn = (link, devId) => (link.a === devId ? link.pa : link.pb);
  const p0 = srcDev.ports.FastEthernet0 || Object.values(srcDev.ports)[0];
  const cliMac = (p0 && p0.mac) || ptGenMac();
  if (!r || !r.ok || !r.serverDev || !r.pathLinks || !r.pathLinks.length) {
    const linkUp = p0 && ptPortLineUp(lab, srcDev, p0.name);
    const l2Peers = linkUp ? ptL2Domain(lab, srcDev.id, p0.name).filter(pr => pr.dev.id !== srcDev.id) : [];
    const peerMap = new Map();
    for (const pr of l2Peers) if (!peerMap.has(pr.dev.id)) peerMap.set(pr.dev.id, pr);
    const bPeers = [...peerMap.values()];
    const firstPeer = bPeers[0] || null;
    const pLinks = (firstPeer && firstPeer.pathLinks && firstPeer.pathLinks.length) ? firstPeer.pathLinks : [];
    const errMsg = (r && r.msg) || 'No DHCP Server reachable';

    if (firstPeer && pLinks.length >= 2) {
      const evs = [];
      const bSegs = [];
      const outL = empty7();
      outL[7] = 'DHCP Discover (Broadcast)';
      outL[4] = 'UDP SrcPort:68 -> DstPort:67';
      outL[3] = 'IPv4 0.0.0.0 -> 255.255.255.255 (TTL 128)';
      outL[2] = `Ethernet II ${cliMac} -> FF-FF-FF-FF-FF-FF`;
      outL[1] = `Port ${ptShortPort(p0.name)}`;
      evs.push({
        idx: 0, _pktId: 0, direction: 'Request', phase: 'DHCP Discover', protocol: 'DHCP', l4Proto: 'UDP',
        srcPort: 68, dstPort: 67, appSummary: `DHCP Discover (Broadcast): ${errMsg}`,
        icmpType: 0, icmpCode: 0, devId: srcDev.id, devName: srcDev.name, devKind: srcDev.kind,
        inPort: '-', outPort: p0.name, segFrom: pLinks[0].from, segTo: pLinks[0].to,
        ttlIn: 128, ttlOut: 128, srcIp: '0.0.0.0', dstIp: '255.255.255.255',
        inMacSrc: '-', inMacDst: '-', outMacSrc: cliMac, outMacDst: 'FF-FF-FF-FF-FF-FF',
        vlan: 1, routeStr: 'DHCP Broadcast', inLayers: empty7(), outLayers: outL, dropped: false, dropReason: '',
        steps: [`1. ${srcDev.name} sends DHCP Discover broadcast out ${ptShortPort(p0.name)}.`],
      });
      bSegs.push({ from: pLinks[0].from, to: pLinks[0].to, phase: 'DHCP', proto: 'DHCP', colorMode: 'req' });

      for (let i = 0; i < pLinks.length - 1; i++) {
        const segIn = pLinks[i], segOut = pLinks[i + 1];
        const sw = lab.devices.find(d => d.id === segIn.to);
        if (!sw || sw.kind !== 'switch') continue;
        const inP = linkPortOn(segIn.link, sw.id), outP = linkPortOn(segOut.link, sw.id);
        const bMap = new Map();
        for (const bp of bPeers) {
          for (const pl of (bp.pathLinks || [])) {
            if (pl.from === sw.id && pl.to !== segIn.from && !bMap.has(pl.to)) {
              bMap.set(pl.to, { fromDevId: sw.id, toDevId: pl.to, isMatch: false });
            }
          }
        }
        const broadcastTargets = bMap.size > 1 ? [...bMap.values()] : null;
        const swInL = empty7(), swOutL = empty7();
        swInL[1] = `Port ${ptShortPort(inP)}`; swInL[2] = `Ethernet II ${cliMac} -> FF-FF-FF-FF-FF-FF`;
        swOutL[1] = `Port ${ptShortPort(outP)}`; swOutL[2] = `Ethernet II ${cliMac} -> FF-FF-FF-FF-FF-FF`;
        evs.push({
          idx: evs.length, _pktId: 0, direction: 'Request', phase: 'DHCP Discover', protocol: 'DHCP', l4Proto: 'UDP',
          srcPort: 68, dstPort: 67, appSummary: `DHCP Discover (Broadcast): ${errMsg}`,
          icmpType: 0, icmpCode: 0, devId: sw.id, devName: sw.name, devKind: sw.kind,
          inPort: inP, outPort: outP, segFrom: sw.id, segTo: segOut.to, broadcastTargets,
          ttlIn: 128, ttlOut: 128, srcIp: '0.0.0.0', dstIp: '255.255.255.255',
          inMacSrc: cliMac, inMacDst: 'FF-FF-FF-FF-FF-FF', outMacSrc: cliMac, outMacDst: 'FF-FF-FF-FF-FF-FF',
          vlan: 1, routeStr: 'L2 Switching (DHCP Broadcast)', inLayers: swInL, outLayers: swOutL, dropped: false, dropReason: '',
          steps: [`1. Switch ${sw.name} floods DHCP Discover broadcast across ${broadcastTargets ? broadcastTargets.length : 1} port(s).`],
        });
        const bList = broadcastTargets ? broadcastTargets.map(bt => ({ from: bt.fromDevId, to: bt.toDevId })) : null;
        bSegs.push({
          from: segOut.from, to: segOut.to, phase: 'DHCP', proto: 'DHCP', colorMode: 'req',
          broadcast: bList, dropIds: i === pLinks.length - 2 ? bPeers.map(bp => bp.dev.id) : null,
        });
      }

      const bDrops = bPeers.length > 1 ? bPeers.slice(1).map(bp => ({ devId: bp.dev.id, devName: bp.dev.name, portName: bp.portName })) : null;
      const dstIn = empty7();
      dstIn[1] = `Port ${ptShortPort(firstPeer.portName)}`; dstIn[2] = `Ethernet II ${cliMac} -> FF-FF-FF-FF-FF-FF`;
      dstIn[3] = 'IPv4 0.0.0.0 -> 255.255.255.255'; dstIn[4] = 'UDP SrcPort:68 -> DstPort:67'; dstIn[7] = 'DHCP Discover';
      evs.push({
        idx: evs.length, _pktId: 0, direction: 'Request', phase: 'DHCP Discover', protocol: 'DHCP', l4Proto: 'UDP',
        srcPort: 68, dstPort: 67, appSummary: `DHCP Discover failed: ${errMsg}`,
        icmpType: 0, icmpCode: 0, devId: firstPeer.dev.id, devName: firstPeer.dev.name, devKind: firstPeer.dev.kind,
        inPort: firstPeer.portName, outPort: '-', segFrom: null, segTo: null, broadcastDrops: bDrops,
        ttlIn: 128, ttlOut: 128, srcIp: '0.0.0.0', dstIp: '255.255.255.255',
        inMacSrc: cliMac, inMacDst: 'FF-FF-FF-FF-FF-FF', outMacSrc: '-', outMacDst: '-',
        vlan: 1, routeStr: 'DHCP Broadcast', inLayers: dstIn, outLayers: empty7(), dropped: true, dropReason: errMsg,
        steps: [`1. ${firstPeer.dev.name} receives DHCP Discover broadcast.`, `2. No DHCP Server active: ${errMsg}.`],
      });
      return {
        ok: false, src: srcDev.name, dst: '255.255.255.255 (DHCP)', type: 'DHCP', baseType: 'DHCP',
        hops: pLinks.length, msg: errMsg,
        trace: { ok: false, hops: [], pathLinks: pLinks, dhcpSegs: bSegs, arpEvents: [], dhcpEvents: (r && r.dhcpEvents) || [], osiEvents: evs },
        srcDevId: srcDev.id, dstIp: '255.255.255.255',
      };
    }

    const outL = empty7();
    outL[7] = 'DHCP Discover (Broadcast)';
    outL[4] = 'UDP SrcPort:68 -> DstPort:67';
    outL[3] = 'IPv4 0.0.0.0 -> 255.255.255.255 (TTL 128)';
    outL[2] = `Ethernet II ${cliMac} -> FF-FF-FF-FF-FF-FF`;
    outL[1] = p0 ? `Port ${ptShortPort(p0.name)}` : '-';
    const ev = {
      idx: 0, _pktId: 0, direction: 'Request', phase: 'DHCP Discover', protocol: 'DHCP', l4Proto: 'UDP',
      srcPort: 68, dstPort: 67, appSummary: `DHCP Discover failed: ${errMsg}`,
      icmpType: 0, icmpCode: 0, devId: srcDev.id, devName: srcDev.name, devKind: srcDev.kind,
      inPort: '-', outPort: p0 ? p0.name : '-', segFrom: null, segTo: null,
      ttlIn: 128, ttlOut: 128, srcIp: '0.0.0.0', dstIp: '255.255.255.255',
      inMacSrc: '-', inMacDst: '-', outMacSrc: cliMac, outMacDst: 'FF-FF-FF-FF-FF-FF',
      vlan: 1, routeStr: 'DHCP Broadcast', inLayers: empty7(), outLayers: outL,
      dropped: true, dropReason: errMsg,
      steps: [`1. ${srcDev.name} sends DHCP Discover.`, `2. Failed: ${errMsg}.`],
    };
    return {
      ok: false, src: srcDev.name, dst: '255.255.255.255 (DHCP)', type: 'DHCP', baseType: 'DHCP',
      hops: 0, msg: errMsg,
      trace: { ok: false, hops: [], pathLinks: [], arpEvents: [], dhcpEvents: (r && r.dhcpEvents) || [], osiEvents: [ev] },
      srcDevId: srcDev.id, dstIp: '255.255.255.255',
    };
  }

  const srvDev = r.serverDev;
  const srvIp = r.serverIp || ptPrimaryIp(srvDev) || '0.0.0.0';
  const fwdLinks = r.pathLinks.slice();
  const revLinks = fwdLinks.slice().reverse().map(l => ({ ...l, from: l.to, to: l.from }));
  const events = [];
  const segs = [];

  const pushLeg = (pktId, direction, phase, fromD, toD, links, sIp, dIp, sp, dp, summary) => {
    const outPort0 = links[0] ? linkPortOn(links[0].link, fromD.id) : '-';
    const inPortLast = links[links.length - 1] ? linkPortOn(links[links.length - 1].link, toD.id) : '-';
    const pFrom0 = ptPortObj(fromD, outPort0);
    const pToLast = ptPortObj(toD, inPortLast);
    const sMac0 = (pFrom0 && pFrom0.mac) || ptGenMac();
    const dMac0 = (pToLast && pToLast.mac) || (/Offer|Discover|Request/i.test(phase) ? 'FF-FF-FF-FF-FF-FF' : ptGenMac());
    const frameMacDst = /Discover|Offer|Request/i.test(phase) ? 'FF-FF-FF-FF-FF-FF' : dMac0;

    const origOut = empty7();
    origOut[7] = summary;
    origOut[4] = `UDP SrcPort:${sp} -> DstPort:${dp}`;
    origOut[3] = `IPv4 ${sIp} -> ${dIp} (TTL 128)`;
    origOut[2] = `Ethernet II ${sMac0} -> ${frameMacDst}`;
    origOut[1] = outPort0 !== '-' ? `Port ${ptShortPort(outPort0)}` : '-';
    events.push({
      idx: events.length, _pktId: pktId, direction, phase, protocol: 'DHCP', l4Proto: 'UDP',
      srcPort: sp, dstPort: dp, appSummary: summary, icmpType: 0, icmpCode: 0,
      devId: fromD.id, devName: fromD.name, devKind: fromD.kind,
      inPort: '-', outPort: outPort0, segFrom: links[0].from, segTo: links[0].to,
      ttlIn: 128, ttlOut: 128, srcIp: sIp, dstIp: dIp,
      inMacSrc: '-', inMacDst: '-', outMacSrc: sMac0, outMacDst: frameMacDst,
      vlan: 1, routeStr: 'DHCP UDP :67/68', inLayers: empty7(), outLayers: origOut,
      dropped: false, dropReason: '',
      steps: [`1. ${fromD.name} builds ${phase}: ${summary}.`, `2. UDP ${sp} -> ${dp}, transmitted out ${ptShortPort(outPort0)}.`],
    });

    for (let i = 0; i < links.length - 1; i++) {
      const segIn = links[i], segOut = links[i + 1];
      const mid = lab.devices.find(d => d.id === segIn.to);
      if (!mid) continue;
      const inP = linkPortOn(segIn.link, mid.id);
      const outP = linkPortOn(segOut.link, mid.id);
      const inL = empty7(), outL = empty7();
      inL[1] = `Port ${ptShortPort(inP)}`; inL[2] = `Ethernet II ${sMac0} -> ${frameMacDst}`;
      outL[1] = `Port ${ptShortPort(outP)}`; outL[2] = `Ethernet II ${sMac0} -> ${frameMacDst}`;
      if (mid.kind !== 'switch') {
        inL[3] = `IPv4 ${sIp} -> ${dIp} (TTL 128)`;
        outL[3] = `IPv4 ${sIp} -> ${dIp} (TTL 127)`;
      }
      events.push({
        idx: events.length, _pktId: pktId, direction, phase, protocol: 'DHCP', l4Proto: 'UDP',
        srcPort: sp, dstPort: dp, appSummary: summary, icmpType: 0, icmpCode: 0,
        devId: mid.id, devName: mid.name, devKind: mid.kind,
        inPort: inP, outPort: outP, segFrom: mid.id, segTo: segOut.to,
        ttlIn: 128, ttlOut: mid.kind === 'switch' ? 128 : 127, srcIp: sIp, dstIp: dIp,
        inMacSrc: sMac0, inMacDst: frameMacDst, outMacSrc: sMac0, outMacDst: frameMacDst,
        vlan: 1, routeStr: mid.kind === 'switch' ? 'L2 Switching (DHCP)' : 'DHCP Relay (ip helper-address)',
        inLayers: inL, outLayers: outL, dropped: false, dropReason: '',
        steps: [
          mid.kind === 'switch'
            ? `1. Switch ${mid.name} receives ${phase} on ${ptShortPort(inP)} and forwards out ${ptShortPort(outP)}.`
            : `1. Router ${mid.name} relays ${phase} via ip helper-address out ${ptShortPort(outP)}.`,
        ],
      });
    }

    const dstIn = empty7();
    dstIn[1] = inPortLast !== '-' ? `Port ${ptShortPort(inPortLast)}` : '-';
    dstIn[2] = `Ethernet II ${sMac0} -> ${frameMacDst}`;
    dstIn[3] = `IPv4 ${sIp} -> ${dIp} (TTL 128)`;
    dstIn[4] = `UDP SrcPort:${sp} -> DstPort:${dp}`;
    dstIn[7] = summary;
    events.push({
      idx: events.length, _pktId: pktId, direction, phase, protocol: 'DHCP', l4Proto: 'UDP',
      srcPort: sp, dstPort: dp, appSummary: summary, icmpType: 0, icmpCode: 0,
      devId: toD.id, devName: toD.name, devKind: toD.kind,
      inPort: inPortLast, outPort: '-', segFrom: null, segTo: null,
      ttlIn: 128, ttlOut: 128, srcIp: sIp, dstIp: dIp,
      inMacSrc: sMac0, inMacDst: frameMacDst, outMacSrc: '-', outMacDst: '-',
      vlan: 1, routeStr: 'Local Delivery', inLayers: dstIn, outLayers: empty7(),
      dropped: false, dropReason: '',
      steps: [`1. ${toD.name} receives ${phase} on ${ptShortPort(inPortLast)}: ${summary}.`],
    });
    const mode = direction === 'Response' ? 'reply' : 'req';
    for (const l of links) segs.push({ from: l.from, to: l.to, phase: 'DHCP', proto: 'DHCP', colorMode: mode });
  };

  pushLeg(0, 'Request', 'DHCP Discover', srcDev, srvDev, fwdLinks, '0.0.0.0', '255.255.255.255', 68, 67, `DHCP Discover (Client MAC ${cliMac})`);
  pushLeg(1, 'Response', 'DHCP Offer', srvDev, srcDev, revLinks, srvIp, '255.255.255.255', 67, 68, `DHCP Offer (${r.ip}, Mask ${r.mask}, GW ${r.gw || '-'})`);
  pushLeg(2, 'Request', 'DHCP Request', srcDev, srvDev, fwdLinks, '0.0.0.0', '255.255.255.255', 68, 67, `DHCP Request (Requested ${r.ip}, Server ${srvIp})`);
  pushLeg(3, 'Response', 'DHCP ACK', srvDev, srcDev, revLinks, srvIp, r.ip, 67, 68, `DHCP ACK (Assigned ${r.ip}/${maskBits(r.mask)})`);

  const trace = {
    ok: true,
    srcIp: '0.0.0.0',
    dstIp: srvIp,
    targetDev: srvDev,
    hops: [],
    pathLinks: fwdLinks,
    returnPathLinks: revLinks,
    dhcpSegs: segs,
    arpEvents: [],
    dhcpEvents: r.dhcpEvents || [],
    osiEvents: events,
    rtt: Math.max(1, fwdLinks.length * 2),
  };
  return {
    ok: true, src: srcDev.name, dst: `${srvDev.name} (${srvIp})`, type: 'DHCP', baseType: 'DHCP',
    hops: fwdLinks.length, msg: `Assigned ${r.ip} from ${srvDev.name}`, trace, srcDevId: srcDev.id, dstIp: srvIp,
  };
}

function ptTraceComplexPdu(lab, srcDevId, protocol, target) {
  const srcDev = lab.devices.find(d => d.id === srcDevId);
  if (!srcDev) return { ok: false, src: '?', dst: target || '', type: protocol, hops: 0, msg: 'Source device not found', trace: null };
  const proto = String(protocol || 'ICMP').toUpperCase();

  if (proto === 'DHCP') {
    const r = ptDhcpRequest(lab, srcDev, { silent: true });
    return ptBuildDhcpPdu(lab, srcDev, r);
  }

  if (proto === 'DNS') {
    const dnsIp = srcDev.dns || (isIp(target) ? target : '');
    const queryHost = !isIp(target) && target ? target : 'dhcp11.lan';
    if (!isIp(dnsIp)) {
      return { ok: false, src: srcDev.name, dst: queryHost, type: 'DNS', hops: 0, msg: 'No DNS server IP configured on source', trace: null, srcDevId: srcDev.id };
    }
    const dRes = ptDnsLookup(lab, srcDev, queryHost);
    const trace = ptTracePacket(lab, srcDev.id, dnsIp, {
      protoMeta: {
        protocol: 'DNS', l4Proto: 'UDP', srcPort: 51234, dstPort: 53,
        reqPhase: 'DNS Query', repPhase: 'DNS Response',
        reqSummary: `DNS Standard Query A ${queryHost}`,
        repSummary: dRes.ok ? `DNS Response A ${queryHost} -> ${dRes.ip}` : `DNS Error: ${dRes.reason}`,
      },
    });
    const ok = trace.ok && dRes.ok;
    return {
      ok, src: srcDev.name, dst: `${queryHost} @ ${dnsIp}`, type: 'DNS',
      hops: trace.hops.length, msg: ok ? `${queryHost} -> ${dRes.ip}` : (dRes.reason || trace.reason), trace, srcDevId: srcDev.id, dstIp: dnsIp,
    };
  }

  if (proto === 'HTTP') {
    let dstIp = String(target || '').trim();
    const hostLbl = dstIp || 'HTTP Server';
    if (!isIp(dstIp)) {
      const d = ptDnsLookup(lab, srcDev, dstIp);
      if (!d.ok) return { ok: false, src: srcDev.name, dst: hostLbl, type: 'HTTP', hops: 0, msg: d.reason, trace: null, srcDevId: srcDev.id };
      dstIp = d.ip;
    }
    const trace = ptTracePacket(lab, srcDev.id, dstIp, {
      protoMeta: {
        protocol: 'HTTP', l4Proto: 'TCP', srcPort: 49152, dstPort: 80,
        reqPhase: 'HTTP GET', repPhase: 'HTTP 200 OK',
        reqSummary: `HTTP/1.1 GET / Host: ${hostLbl}`,
        repSummary: 'HTTP/1.1 200 OK (text/html)',
      },
    });
    const httpOk = trace.ok && trace.targetDev && trace.targetDev.services && trace.targetDev.services.http && trace.targetDev.services.http.enabled;
    return {
      ok: !!httpOk, src: srcDev.name, dst: `${hostLbl} (${dstIp}:80)`, type: 'HTTP',
      hops: trace.hops.length,
      msg: httpOk ? `HTTP 200 OK (${trace.rtt} ms)` : (trace.ok ? 'Connection Refused (HTTP disabled)' : trace.reason),
      trace, srcDevId: srcDev.id, dstIp,
    };
  }

  // Default: ICMP
  let dstIp = String(target || '').trim();
  if (!isIp(dstIp)) {
    const devHit = lab.devices.find(d => lc(d.name) === lc(dstIp));
    if (devHit) dstIp = ptPrimaryIp(devHit);
    else {
      const d = ptDnsLookup(lab, srcDev, dstIp);
      if (d.ok) dstIp = d.ip;
    }
  }
  const trace = ptTracePacket(lab, srcDev.id, dstIp);
  return {
    ok: trace.ok, src: srcDev.name, dst: dstIp || target || '?', type: 'ICMP',
    hops: trace.hops.length, msg: trace.ok ? `Reply in ${trace.rtt} ms` : trace.reason, trace, srcDevId: srcDev.id, dstIp,
  };
}

function ptDnsLookup(lab, dev, name) {
  if (isIp(name)) return { ok: true, ip: name };
  if (!dev.dns || !isIp(dev.dns)) return { ok: false, reason: 'DNS server not configured' };
  const tr = ptTracePacket(lab, dev.id, dev.dns, {
    protoMeta: {
      protocol: 'DNS', l4Proto: 'UDP', srcPort: 51234, dstPort: 53,
      reqPhase: 'DNS Query', repPhase: 'DNS Response',
      reqSummary: `DNS Standard Query A ${name}`,
      repSummary: `DNS Response A ${name}`,
    },
  });
  if (!tr.ok || !tr.targetDev || !tr.targetDev.services || !tr.targetDev.services.dns.enabled) {
    return { ok: false, reason: `DNS request timed out (server ${dev.dns})`, trace: tr };
  }
  const rec = (tr.targetDev.services.dns.records || []).find(r => lc(r.name) === lc(name));
  if (!rec) return { ok: false, reason: `Non-existent domain: ${name}`, trace: tr, server: tr.targetDev.name };
  return { ok: true, ip: rec.ip, server: tr.targetDev.name, trace: tr };
}

function ptHttpFetch(lab, dev, rawUrl) {
  let host = String(rawUrl || '').trim().replace(/^https?:\/\//i, '').split('/')[0].split(':')[0];
  if (!host) return { ok: false, reason: 'Enter a URL or IP address' };
  let ip = host, dnsTrace = null;
  if (!isIp(host)) {
    const d = ptDnsLookup(lab, dev, host);
    dnsTrace = d.trace || null;
    if (!d.ok) return { ok: false, reason: 'Host Name Unresolved (' + d.reason + ')', dnsTrace };
    ip = d.ip;
  }
  const tr = ptTracePacket(lab, dev.id, ip, {
    protoMeta: {
      protocol: 'HTTP', l4Proto: 'TCP', srcPort: 49152, dstPort: 80,
      reqPhase: 'HTTP GET', repPhase: 'HTTP 200 OK',
      reqSummary: `HTTP/1.1 GET / Host: ${host}`,
      repSummary: 'HTTP/1.1 200 OK (text/html)',
    },
  });
  if (!tr.ok) return { ok: false, reason: 'Request Timeout (' + tr.reason + ')', trace: tr, dnsTrace };
  if (!tr.targetDev || !tr.targetDev.services || !tr.targetDev.services.http.enabled) {
    return { ok: false, reason: 'Connection Refused (HTTP service is disabled on target)', trace: tr, dnsTrace };
  }
  return { ok: true, ip, server: tr.targetDev, html: tr.targetDev.services.http.html || '<h1>It works!</h1>', title: tr.targetDev.services.http.title || tr.targetDev.name, trace: tr, dnsTrace };
}

function ptTraceToWsPackets(trace, pduRec) {
  if (!trace) return [];
  const out = [];
  if (Array.isArray(trace.arpEvents)) {
    for (const a of trace.arpEvents) out.push(Object.assign({}, a));
  }
  if (Array.isArray(trace.dhcpEvents) && trace.dhcpEvents.length) {
    for (const d of trace.dhcpEvents) out.push(Object.assign({}, d));
    return out;
  }
  if (!Array.isArray(trace.osiEvents)) return out;
  for (const ev of trace.osiEvents) {
    if (ev.protocol === 'ARP') continue;
    const proto = String(ev.protocol || (pduRec && pduRec.type) || 'ICMP').toUpperCase();
    const l4 = String(ev.l4Proto || (proto === 'DNS' || proto === 'DHCP' ? 'UDP' : proto === 'HTTP' ? 'TCP' : 'ICMP')).toUpperCase();
    const vlan = Number(ev.vlan) > 1 ? Number(ev.vlan) : 0;
    const sum = ev.appSummary ? ` · ${ev.appSummary}` : '';
    const vTxt = vlan ? ` (VLAN ${vlan})` : '';
    const dropTxt = ev.dropped ? ` [DROPPED: ${ev.dropReason || 'Error'}]` : '';
    out.push({
      iface: 'Packet Tracer',
      device: ev.devName || '',
      proto,
      l4Proto: l4,
      srcIp: ev.srcIp || '0.0.0.0',
      dstIp: ev.dstIp || '0.0.0.0',
      srcPort: ev.srcPort || 0,
      dstPort: ev.dstPort || 0,
      srcMac: ev.outMacSrc || ev.inMacSrc || '',
      dstMac: ev.outMacDst || ev.inMacDst || '',
      vlan,
      ttl: ev.ttlOut || ev.ttlIn || 128,
      dropped: !!ev.dropped,
      len: proto === 'HTTP' ? 240 : (proto === 'DHCP' ? 320 : (proto === 'DNS' ? 92 : 74)),
      info: `[${ev.devName}] ${ev.phase}${sum}${vTxt}${dropTxt}`,
      payload: Array.isArray(ev.steps) && ev.steps.length ? ev.steps.join('\n') : (ev.appSummary || ev.phase || ''),
    });
  }
  return out;
}

function ptEmitCapture(trace, pduRec) {
  if (typeof pktCapture !== 'function' || !trace) return [];
  const pkts = ptTraceToWsPackets(trace, pduRec);
  const captured = [];
  for (const p of pkts) {
    const rec = pktCapture(p);
    if (rec) captured.push(rec);
  }
  return captured;
}

// ===== 4) Sample Topologies =====
function ptConnect(lab, devA, portA, devB, portB, cable = 'straight') {
  lab.links.push({ id: 'l' + (++lab.seq), a: devA.id, pa: portA, b: devB.id, pb: portB, cable });
}

function ptBuildSample(which) {
  const lab = { version: 1, seq: 0, name: 'Untitled', devices: [], links: [], pdus: [], notes: [] };
  if (which === 'basic-lan') {
    lab.name = 'Basic-LAN-DHCP-Web';
    const sw = ptCreateDevice(lab, '2960-24TT', 340, 220, 'Switch0');
    const srv = ptCreateDevice(lab, 'Server-PT', 140, 220, 'WebDHCP-Srv');
    const pc0 = ptCreateDevice(lab, 'PC-PT', 230, 390, 'PC0');
    const pc1 = ptCreateDevice(lab, 'Laptop-PT', 450, 390, 'Laptop0');
    Object.assign(srv.ports['FastEthernet0'], { up: true, ip: '192.168.10.2', mask: '255.255.255.0' });
    srv.gw = '192.168.10.1'; srv.dns = '192.168.10.2';
    srv.services.dhcp = { enabled: true, pools: [{ name: 'lanPool', net: '192.168.10.0', mask: '255.255.255.0', gw: '192.168.10.1', dns: '192.168.10.2', startIp: '192.168.10.10', endIp: '192.168.10.100', leases: [] }] };
    srv.services.dns = { enabled: true, records: [{ name: 'intranet.local', ip: '192.168.10.2' }] };
    ptConnect(lab, srv, 'FastEthernet0', sw, 'FastEthernet0/1');
    ptConnect(lab, pc0, 'FastEthernet0', sw, 'FastEthernet0/2');
    ptConnect(lab, pc1, 'FastEthernet0', sw, 'FastEthernet0/3');
    ptRecompute(lab);
    ptDhcpRequest(lab, pc0, { silent: true });
    ptDhcpRequest(lab, pc1, { silent: true });
  } else if (which === 'static-route') {
    lab.name = 'Two-Subnets-Static-Routing';
    const pc0 = ptCreateDevice(lab, 'PC-PT', 110, 340, 'PC0');
    const sw0 = ptCreateDevice(lab, '2960-24TT', 220, 240, 'Switch0');
    const r0 = ptCreateDevice(lab, '1941', 330, 140, 'Router0');
    const r1 = ptCreateDevice(lab, '1941', 570, 140, 'Router1');
    const sw1 = ptCreateDevice(lab, '2960-24TT', 680, 240, 'Switch1');
    const pc1 = ptCreateDevice(lab, 'PC-PT', 790, 340, 'PC1');

    Object.assign(pc0.ports['FastEthernet0'], { up: true, ip: '192.168.1.10', mask: '255.255.255.0' }); pc0.gw = '192.168.1.1';
    Object.assign(pc1.ports['FastEthernet0'], { up: true, ip: '192.168.2.10', mask: '255.255.255.0' }); pc1.gw = '192.168.2.1';
    Object.assign(r0.ports['GigabitEthernet0/0'], { up: true, ip: '192.168.1.1', mask: '255.255.255.0' });
    Object.assign(r0.ports['Serial0/0/0'], { up: true, ip: '10.0.0.1', mask: '255.255.255.252' });
    r0.staticRoutes.push({ net: '192.168.2.0', mask: '255.255.255.0', nextHop: '10.0.0.2' });
    Object.assign(r1.ports['GigabitEthernet0/0'], { up: true, ip: '192.168.2.1', mask: '255.255.255.0' });
    Object.assign(r1.ports['Serial0/0/0'], { up: true, ip: '10.0.0.2', mask: '255.255.255.252' });
    r1.staticRoutes.push({ net: '192.168.1.0', mask: '255.255.255.0', nextHop: '10.0.0.1' });

    ptConnect(lab, pc0, 'FastEthernet0', sw0, 'FastEthernet0/1');
    ptConnect(lab, sw0, 'FastEthernet0/24', r0, 'GigabitEthernet0/0');
    ptConnect(lab, r0, 'Serial0/0/0', r1, 'Serial0/0/0', 'serial');
    ptConnect(lab, r1, 'GigabitEthernet0/0', sw1, 'FastEthernet0/24');
    ptConnect(lab, sw1, 'FastEthernet0/1', pc1, 'FastEthernet0');
    ptRecompute(lab);
  } else if (which === 'vlan-roas') {
    lab.name = 'Router-on-a-Stick-VLANs';
    lab.notes.push(
      { id: 'n1', x: 320, y: 65, text: 'Router-on-a-Stick (802.1Q Trunk)\nGi0/0.10 -> VLAN 10\nGi0/0.20 -> VLAN 20\n+ IOS DHCP Server', color: 'blue' },
      { id: 'n2', x: 95, y: 420, text: 'VLAN 10 (Sales)\n192.168.10.0/24', color: 'green' },
      { id: 'n3', x: 520, y: 420, text: 'VLAN 20 (IT)\n192.168.20.0/24', color: 'yellow' }
    );
    const r0 = ptCreateDevice(lab, '2911', 390, 170, 'Router0');
    const sw0 = ptCreateDevice(lab, '2960-24TT', 390, 320, 'Switch0');
    const pc1 = ptCreateDevice(lab, 'PC-PT', 220, 470, 'PC-VLAN10');
    const pc2 = ptCreateDevice(lab, 'PC-PT', 560, 470, 'PC-VLAN20');

    r0.ports['GigabitEthernet0/0'].up = true;
    r0.subifs['GigabitEthernet0/0.10'] = { name: 'GigabitEthernet0/0.10', parent: 'GigabitEthernet0/0', vlan: 10, up: true, ip: '192.168.10.1', mask: '255.255.255.0', helper: '', mac: r0.ports['GigabitEthernet0/0'].mac, desc: 'VLAN 10 Gateway' };
    r0.subifs['GigabitEthernet0/0.20'] = { name: 'GigabitEthernet0/0.20', parent: 'GigabitEthernet0/0', vlan: 20, up: true, ip: '192.168.20.1', mask: '255.255.255.0', helper: '', mac: r0.ports['GigabitEthernet0/0'].mac, desc: 'VLAN 20 Gateway' };
    r0.dhcpServer = {
      excluded: [{ start: '192.168.10.1', end: '192.168.10.9' }, { start: '192.168.20.1', end: '192.168.20.9' }],
      pools: [
        { name: 'VLAN10_POOL', net: '192.168.10.0', mask: '255.255.255.0', gw: '192.168.10.1', dns: '192.168.10.1', startIp: '192.168.10.1', endIp: '192.168.10.254', leases: [] },
        { name: 'VLAN20_POOL', net: '192.168.20.0', mask: '255.255.255.0', gw: '192.168.20.1', dns: '192.168.20.1', startIp: '192.168.20.1', endIp: '192.168.20.254', leases: [] },
      ],
    };

    sw0.vlans[10] = 'Sales';
    sw0.vlans[20] = 'IT';
    sw0.ports['FastEthernet0/24'].mode = 'trunk';
    sw0.ports['FastEthernet0/1'].vlan = 10;
    sw0.ports['FastEthernet0/2'].vlan = 20;

    ptConnect(lab, r0, 'GigabitEthernet0/0', sw0, 'FastEthernet0/24');
    ptConnect(lab, pc1, 'FastEthernet0', sw0, 'FastEthernet0/1');
    ptConnect(lab, pc2, 'FastEthernet0', sw0, 'FastEthernet0/2');
    ptRecompute(lab);
    ptDhcpRequest(lab, pc1, { silent: true });
    ptDhcpRequest(lab, pc2, { silent: true });
  }
  return lab;
}

function ptSerializeLab(lab, opts = {}) {
  const clean = {
    version: 1, seq: lab.seq, name: lab.name,
    notes: clone(lab.notes || []),
    devices: lab.devices.map(d => {
      const c = clone(d);
      delete c._rt; delete c._ospfNeighbors; delete c._ospfRoutes; delete c._ripRoutes; delete c._ospfRid;
      if (!opts.keepArp) c.arpTable = {};
      return c;
    }),
    links: clone(lab.links),
  };
  return JSON.stringify(clean, null, 2);
}

function ptDeserializeLab(raw, opts = {}) {
  const o = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!o || !Array.isArray(o.devices) || !Array.isArray(o.links)) throw new Error('Invalid Packet Tracer lab file.');
  o.pdus = o.pdus || [];
  o.notes = o.notes || [];
  for (const d of o.devices) {
    d.subifs = d.subifs || {};
    d.loopbacks = d.loopbacks || {};
    d.dhcpServer = d.dhcpServer || { excluded: [], pools: [] };
    d.ospf = Object.assign({ pid: null, routerId: '', networks: [], passive: [], defaultOriginate: false }, d.ospf || {});
    if ((d.kind === 'router' || d.kind === 'switch') && !d.ports.Console) d.ports.Console = ptMakePort('Console', d.kind);
    if ((d.kind === 'pc' || d.kind === 'laptop') && !d.ports['RS-232']) d.ports['RS-232'] = ptMakePort('RS-232', d.kind);
    if (!opts.keepArp) d.arpTable = {};
    else d.arpTable = d.arpTable || {};
  }
  ptRecompute(o);
  return o;
}

function ptSeedFiles() {
  try {
    ensureDirs('C:\\Users\\' + MASTER + '\\Documents\\PacketTracer');
  } catch (e) {}
}

// ===== 5) Router CLI Engine =====
function ptGenRunningConfig(lab, dev) {
  const out = ['Building configuration...', '', `Current configuration : ${850 + Object.keys(dev.ports).length * 40} bytes`, '!', 'version 15.2', 'service timestamps debug datetime msec', 'service timestamps log datetime msec', '!', `hostname ${dev.hostname || dev.name}`, '!'];
  if (dev.banner) out.push(`banner motd ^C${dev.banner}^C`, '!');
  if (dev.dhcpServer) {
    for (const ex of (dev.dhcpServer.excluded || [])) {
      out.push(`ip dhcp excluded-address ${ex.start}${ex.end && ex.end !== ex.start ? ' ' + ex.end : ''}`);
    }
    for (const pl of (dev.dhcpServer.pools || [])) {
      out.push(`ip dhcp pool ${pl.name}`, ` network ${pl.net} ${pl.mask}`);
      if (pl.gw) out.push(` default-router ${pl.gw}`);
      if (pl.dns) out.push(` dns-server ${pl.dns}`);
      out.push('!');
    }
  }
  for (const [vid, vname] of Object.entries(dev.vlans || {})) {
    if (+vid !== 1) out.push(`vlan ${vid}`, ` name ${vname}`, '!');
  }
  for (const [ln, lo] of Object.entries(dev.loopbacks || {})) {
    out.push(`interface ${ln}`);
    if (lo.desc) out.push(` description ${lo.desc}`);
    if (lo.ip && lo.mask) out.push(` ip address ${lo.ip} ${lo.mask}`);
    else out.push(' no ip address');
    if (!lo.up) out.push(' shutdown');
    out.push('!');
  }
  for (const [pn, p] of Object.entries(dev.ports)) {
    if (/^(Console|RS-232)$/i.test(pn)) continue;
    out.push(`interface ${pn}`);
    if (p.desc) out.push(` description ${p.desc}`);
    if (dev.kind === 'switch') {
      if (p.mode === 'trunk') out.push(' switchport mode trunk');
      else if (p.vlan !== 1) out.push(` switchport access vlan ${p.vlan}`, ' switchport mode access');
      if (!p.up) out.push(' shutdown');
    } else {
      if (p.ip && p.mask) out.push(` ip address ${p.ip} ${p.mask}`);
      else out.push(' no ip address');
      if (p.helper) out.push(` ip helper-address ${p.helper}`);
      if (!p.up) out.push(' shutdown');
    }
    out.push('!');
  }
  for (const [sn, sb] of Object.entries(dev.subifs || {})) {
    out.push(`interface ${sn}`);
    if (sb.desc) out.push(` description ${sb.desc}`);
    if (sb.vlan) out.push(` encapsulation dot1Q ${sb.vlan}`);
    if (sb.ip && sb.mask) out.push(` ip address ${sb.ip} ${sb.mask}`);
    else out.push(' no ip address');
    if (sb.helper) out.push(` ip helper-address ${sb.helper}`);
    if (!sb.up) out.push(' shutdown');
    out.push('!');
  }
  for (const [sn, s] of Object.entries(dev.svis || {})) {
    out.push(`interface ${sn}`);
    if (s.ip && s.mask) out.push(` ip address ${s.ip} ${s.mask}`); else out.push(' no ip address');
    if (!s.up) out.push(' shutdown');
    out.push('!');
  }
  if (dev.ospf && dev.ospf.pid) {
    out.push(`router ospf ${dev.ospf.pid}`);
    if (dev.ospf.routerId) out.push(` router-id ${dev.ospf.routerId}`);
    for (const p of (dev.ospf.passive || [])) out.push(` passive-interface ${p}`);
    if (dev.ospf.defaultOriginate) out.push(` default-information originate${dev.ospf.defaultOriginate === 'always' ? ' always' : ''}`);
    for (const n of (dev.ospf.networks || [])) out.push(` network ${n.net} ${n.wild} area ${n.area}`);
    out.push('!');
  }
  if (dev.rip && dev.rip.enabled) {
    out.push('router rip', ` version ${dev.rip.version || 2}`);
    for (const n of (dev.rip.networks || [])) out.push(` network ${n}`);
    out.push('!');
  }
  for (const sr of (dev.staticRoutes || [])) out.push(`ip route ${sr.net} ${sr.mask} ${sr.nextHop || sr.outPort}`);
  if (dev.gw && dev.kind === 'switch') out.push(`ip default-gateway ${dev.gw}`);
  out.push('line con 0', 'line vty 0 4', ' login', '!', 'end');
  return out.join('\n');
}

function ptMatchAbbrev(word, candidates) {
  const lw = lc(word);
  const exact = candidates.find(c => lc(c) === lw);
  if (exact) return { match: exact };
  const hits = candidates.filter(c => lc(c).startsWith(lw));
  if (hits.length === 1) return { match: hits[0] };
  if (hits.length > 1) return { ambiguous: hits };
  return { none: true };
}

function ptResolveDevInterfaces(dev, spec) {
  const s = String(spec || '').trim();
  const rm = s.match(/^([a-zA-Z]+[\d/]*\/)(\d+)\s*-\s*(\d+)$/);
  if (rm) {
    const a = +rm[2], b = +rm[3], list = [];
    for (let i = Math.min(a, b); i <= Math.max(a, b); i++) {
      const pn = ptNormPortName(rm[1] + i);
      if (dev.ports[pn]) list.push(pn);
    }
    return list;
  }
  const pn = ptNormPortName(s);
  if (dev.ports[pn]) return [pn];
  if (dev.subifs && dev.subifs[pn]) return [pn];
  if (dev.loopbacks && dev.loopbacks[pn]) return [pn];
  if (dev.svis && dev.svis[pn]) return [pn];
  const all = [
    ...Object.keys(dev.ports),
    ...Object.keys(dev.subifs || {}),
    ...Object.keys(dev.loopbacks || {}),
    ...Object.keys(dev.svis || {}),
  ];
  const m = ptMatchAbbrev(pn, all);
  return m.match ? [m.match] : [];
}

function ptIosInit(dev) {
  return { mode: 'user', ifaces: [], vlanId: null, ospfPid: dev.ospf.pid || 1, dhcpPool: null };
}
function ptIosPrompt(dev, sess) {
  const h = dev.hostname || dev.name;
  if (sess.mode === 'user') return `${h}>`;
  if (sess.mode === 'priv') return `${h}#`;
  if (sess.mode === 'config') return `${h}(config)#`;
  if (sess.mode === 'if') return `${h}(config-if)#`;
  if (sess.mode === 'subif') return `${h}(config-subif)#`;
  if (sess.mode === 'router-ospf' || sess.mode === 'router-rip') return `${h}(config-router)#`;
  if (sess.mode === 'dhcp') return `${h}(dhcp-config)#`;
  if (sess.mode === 'vlan') return `${h}(config-vlan)#`;
  if (sess.mode === 'line') return `${h}(config-line)#`;
  return `${h}>`;
}

function ptIosComplete(dev, sess, inputText) {
  const raw = String(inputText || '');
  const parts = raw.trimStart().split(/\s+/);
  const trailingSpace = /\s$/.test(raw);
  const word = trailingSpace ? '' : (parts.pop() || '');
  const prev = parts.map(lc);

  let cands = [];
  if (!prev.length) {
    if (sess.mode === 'user') cands = ['enable', 'show', 'ping', 'traceroute', 'logout'];
    else if (sess.mode === 'priv') cands = ['configure', 'show', 'ping', 'traceroute', 'copy', 'write', 'disable', 'clear', 'reload'];
    else if (sess.mode === 'config') cands = ['hostname', 'interface', 'ip', 'router', 'vlan', 'banner', 'line', 'no', 'exit', 'end', 'do'];
    else if (sess.mode === 'if') cands = ['ip', 'shutdown', 'description', 'switchport', 'duplex', 'speed', 'clock', 'no', 'exit', 'end', 'do'];
    else if (sess.mode === 'subif') cands = ['encapsulation', 'ip', 'shutdown', 'description', 'no', 'exit', 'end', 'do'];
    else if (sess.mode === 'router-ospf') cands = ['network', 'router-id', 'passive-interface', 'default-information', 'log-adjacency-changes', 'no', 'exit', 'end', 'do'];
    else if (sess.mode === 'router-rip') cands = ['network', 'version', 'no-auto-summary', 'no', 'exit', 'end', 'do'];
    else if (sess.mode === 'dhcp') cands = ['network', 'default-router', 'dns-server', 'no', 'exit', 'end', 'do'];
    else if (sess.mode === 'vlan') cands = ['name', 'exit', 'end', 'do'];
  } else {
    const p0 = prev[0] === 'no' ? (prev[1] || '') : prev[0];
    const last = prev[prev.length - 1];
    if (p0 === 'configure' || p0 === 'conf') cands = ['terminal'];
    else if (p0 === 'show' || p0 === 'sh' || (prev[0] === 'do' && prev[1] && 'show'.startsWith(prev[1]))) {
      if (prev.length === 1 || (prev[0] === 'do' && prev.length === 2)) cands = ['running-config', 'startup-config', 'ip', 'vlan', 'mac-address-table', 'cdp', 'version'];
      else if (last === 'ip') cands = ['interface', 'route', 'ospf', 'dhcp'];
      else if (last === 'interface' || last === 'int') cands = ['brief'];
      else if (last === 'ospf') cands = ['neighbor'];
      else if (last === 'dhcp') cands = ['binding', 'pool'];
      else if (last === 'cdp') cands = ['neighbors'];
    } else if (p0 === 'interface' || p0 === 'int') {
      cands = [...Object.keys(dev.ports), ...Object.keys(dev.subifs || {}), ...Object.keys(dev.loopbacks || {}), 'Loopback0', 'Vlan1', 'range'];
    } else if (p0 === 'router') {
      cands = ['ospf', 'rip'];
    } else if (p0 === 'ip' && sess.mode === 'config') {
      if (last === 'ip') cands = ['route', 'dhcp', 'default-gateway', 'routing'];
      else if (last === 'dhcp') cands = ['pool', 'excluded-address'];
    } else if (p0 === 'ip' && (sess.mode === 'if' || sess.mode === 'subif')) {
      cands = ['address', 'helper-address'];
    } else if (p0 === 'switchport') {
      if (last === 'switchport') cands = ['mode', 'access'];
      else if (last === 'mode') cands = ['access', 'trunk'];
      else if (last === 'access') cands = ['vlan'];
    } else if (p0 === 'encapsulation' || p0 === 'enc') {
      cands = ['dot1Q'];
    } else if (p0 === 'default-information') {
      cands = last === 'originate' ? ['always'] : ['originate'];
    } else if (p0 === 'copy') {
      cands = last === 'copy' ? ['running-config'] : ['startup-config'];
    }
  }

  const lw = lc(word);
  const normWord = (prev.length && (prev[prev.length - 1] === 'interface' || prev[prev.length - 1] === 'int')) ? lc(ptNormPortName(word)) : '';
  const hits = cands.filter(c => lc(c).startsWith(lw) || (normWord && lc(c).startsWith(normWord)));
  if (hits.length === 1) {
    const prefix = raw.slice(0, raw.length - word.length);
    return { completed: prefix + hits[0] + ' ', choices: null };
  }
  if (hits.length > 1) {
    // Expand longest common prefix if helpful
    let lcp = hits[0];
    for (const h of hits.slice(1)) {
      while (lcp && !lc(h).startsWith(lc(lcp))) lcp = lcp.slice(0, -1);
    }
    if (lcp.length > word.length) {
      const prefix = raw.slice(0, raw.length - word.length);
      return { completed: prefix + hits[0].slice(0, lcp.length), choices: hits };
    }
    return { completed: null, choices: hits };
  }
  return { completed: null, choices: null };
}

function ptIosExec(lab, dev, sess, rawLine, onChange) {
  const out = [];
  const line = String(rawLine || '').trim();
  if (!line || line.startsWith('!')) return out;
  const parts = line.split(/\s+/);
  const cmd = lc(parts[0]);

  if (line === '?') {
    if (sess.mode === 'user') out.push('Exec commands:\n  enable   Turn on privileged commands\n  ping     Send echo messages\n  show     Show running system information\n  traceroute Trace route to destination\n  exit     Exit from the EXEC');
    else if (sess.mode === 'priv') out.push('Exec commands:\n  configure  Enter configuration mode\n  copy       Copy from one file to another\n  ping       Send echo messages\n  show       Show running system information\n  traceroute Trace route to destination\n  write      Write running configuration to memory\n  disable    Turn off privileged commands');
    else if (sess.mode === 'config') out.push('Configure commands:\n  hostname     Set system network name\n  interface    Select an interface to configure (e.g. g0/0, g0/0.10, lo0)\n  ip           Global IP / DHCP / static route config\n  router       Enable a routing process (ospf, rip)\n  vlan         Configure VLAN parameters\n  no           Negate a command or set its defaults\n  exit         Exit from configure mode');
    else if (sess.mode === 'if') out.push('Interface configuration commands:\n  description     Interface specific description\n  ip              Interface Internet Protocol config commands\n  no              Negate a command or set its defaults\n  shutdown        Shutdown the selected interface\n  switchport      Set switching mode characteristics\n  exit            Exit from interface configuration mode');
    else if (sess.mode === 'subif') out.push('Subinterface configuration commands:\n  encapsulation dot1Q <vlan>  Set IEEE 802.1Q VLAN ID\n  ip address <ip> <mask>      Set IP address\n  ip helper-address <ip>      Forward DHCP broadcasts\n  shutdown / no shutdown      Toggle subinterface state\n  exit                        Exit subinterface mode');
    else if (sess.mode === 'dhcp') out.push('DHCP pool configuration commands:\n  network <net> <mask>   Network number and mask\n  default-router <ip>    Default gateway for clients\n  dns-server <ip>        DNS server for clients\n  exit                   Exit DHCP pool mode');
    else if (sess.mode === 'router-ospf') out.push('Router OSPF configuration commands:\n  network                     Enable routing on an IP network\n  passive-interface           Suppress routing updates on an interface\n  router-id                   router-id for this OSPF process\n  default-information originate  Distribute a default route\n  exit                        Exit from routing protocol mode');
    else out.push('  exit  Exit current mode');
    return out;
  }

  // "do <exec command>" from any config mode
  if (cmd === 'do' && sess.mode !== 'user' && sess.mode !== 'priv') {
    if (parts.length < 2) { out.push('% Incomplete command.'); return out; }
    const saved = sess.mode;
    sess.mode = 'priv';
    const res = ptIosExec(lab, dev, sess, parts.slice(1).join(' '), onChange);
    sess.mode = saved;
    return res;
  }

  // Mode exit / end
  if (cmd === 'end' || cmd === 'exit' || cmd === 'ex') {
    if (cmd === 'end' && sess.mode !== 'user' && sess.mode !== 'priv') {
      sess.mode = 'priv';
      out.push('%SYS-5-CONFIG_I: Configured from console by console');
      return out;
    }
    if (sess.mode === 'if' || sess.mode === 'subif' || sess.mode === 'router-ospf' || sess.mode === 'router-rip' || sess.mode === 'dhcp' || sess.mode === 'vlan' || sess.mode === 'line') sess.mode = 'config';
    else if (sess.mode === 'config') { sess.mode = 'priv'; out.push('%SYS-5-CONFIG_I: Configured from console by console'); }
    else if (sess.mode === 'priv') sess.mode = 'user';
    return out;
  }

  // User EXEC
  if (sess.mode === 'user') {
    const m = ptMatchAbbrev(cmd, ['enable', 'show', 'ping', 'traceroute', 'logout']);
    if (m.match === 'enable') { sess.mode = 'priv'; return out; }
    if (m.match === 'show' || m.match === 'ping' || m.match === 'traceroute') {
      return ptExecShowPing(lab, dev, m.match, parts.slice(1));
    }
    out.push(m.ambiguous ? `% Ambiguous command: "${line}"` : "% Invalid input detected at '^' marker.");
    return out;
  }

  // Privileged EXEC
  if (sess.mode === 'priv') {
    const m = ptMatchAbbrev(cmd, ['configure', 'show', 'ping', 'traceroute', 'copy', 'write', 'disable', 'clear', 'reload']);
    if (m.match === 'disable') { sess.mode = 'user'; return out; }
    if (m.match === 'configure') {
      if (!parts[1] || lc(parts[1]).startsWith('t')) {
        sess.mode = 'config';
        out.push('Enter configuration commands, one per line.  End with CNTL/Z.');
      } else out.push("% Invalid input detected at '^' marker.");
      return out;
    }
    if (m.match === 'write' || (m.match === 'copy' && /^run/i.test(parts[1] || '') && /^st/i.test(parts[2] || ''))) {
      dev.startupCfg = ptGenRunningConfig(lab, dev);
      out.push('Building configuration...', '[OK]');
      if (onChange) onChange();
      return out;
    }
    if (m.match === 'clear' && /^mac/i.test(parts[1] || '')) {
      dev.macTable = [];
      return out;
    }
    if (m.match === 'clear' && /^arp/i.test(parts[1] || '')) {
      dev.arpTable = {};
      out.push('ARP cache cleared.');
      return out;
    }
    if (m.match === 'show' || m.match === 'ping' || m.match === 'traceroute') {
      return ptExecShowPing(lab, dev, m.match, parts.slice(1));
    }
    out.push(m.ambiguous ? `% Ambiguous command: "${line}"` : "% Invalid input detected at '^' marker.");
    return out;
  }

  // Global Config
  if (sess.mode === 'config') {
    const neg = cmd === 'no';
    const sub = neg ? lc(parts[1] || '') : cmd;
    const args = neg ? parts.slice(2) : parts.slice(1);
    const m = ptMatchAbbrev(sub, ['hostname', 'interface', 'ip', 'router', 'vlan', 'banner', 'line', 'service', 'license', 'spanning-tree']);
    if (m.match === 'hostname' && args[0]) {
      dev.hostname = neg ? (dev.kind === 'router' ? 'Router' : 'Switch') : args[0];
      if (onChange) onChange();
      return out;
    }
    if (m.match === 'interface' && args[0]) {
      const isRange = /^ra/i.test(args[0]);
      const spec = isRange ? args.slice(1).join(' ') : args.join(' ');
      let targets = ptResolveDevInterfaces(dev, spec);
      let nextMode = 'if';

      // Create/remove Loopback interface (e.g. lo0 / Loopback0)
      if (!isRange && /^(loopback|lo)\s*\d+$/i.test(spec.trim())) {
        const ln = ptNormPortName(spec.trim());
        dev.loopbacks = dev.loopbacks || {};
        if (neg) { delete dev.loopbacks[ln]; ptRecompute(lab); if (onChange) onChange(); return out; }
        dev.loopbacks[ln] = dev.loopbacks[ln] || { name: ln, up: true, ip: '', mask: '', desc: '', mac: ptRandMac() };
        targets = [ln];
      }
      // Create/remove Router 802.1Q Subinterface (e.g. g0/0.10)
      const subM = !isRange && ptNormPortName(spec.trim()).match(/^([A-Za-z]+[\d/]+)\.(\d+)$/);
      if (subM && dev.kind === 'router') {
        const parent = subM[1], subNum = +subM[2], full = `${parent}.${subNum}`;
        if (!dev.ports[parent]) { out.push("% Invalid parent interface"); return out; }
        dev.subifs = dev.subifs || {};
        if (neg) { delete dev.subifs[full]; ptRecompute(lab); if (onChange) onChange(); return out; }
        dev.subifs[full] = dev.subifs[full] || { name: full, parent, vlan: subNum, up: true, ip: '', mask: '', helper: '', mac: dev.ports[parent].mac, desc: '' };
        targets = [full];
        nextMode = 'subif';
      }
      if (!targets.length && /^vlan\s*(\d+)$/i.test(spec)) {
        const vn = 'Vlan' + spec.replace(/^vlan\s*/i, '');
        dev.svis[vn] = dev.svis[vn] || { up: false, ip: '', mask: '', mac: ptRandMac() };
        targets = [vn];
      }
      if (!targets.length) { out.push("% Invalid interface type and number"); return out; }
      sess.mode = targets.some(t => dev.subifs && dev.subifs[t]) ? 'subif' : nextMode;
      sess.ifaces = targets;
      return out;
    }
    if (m.match === 'router' && args[0]) {
      if (lc(args[0]) === 'ospf') {
        const pid = +(args[1] || 1);
        if (neg) { dev.ospf = { pid: null, routerId: '', networks: [], passive: [], defaultOriginate: false }; }
        else { dev.ospf.pid = pid; sess.mode = 'router-ospf'; sess.ospfPid = pid; }
        ptRecompute(lab); if (onChange) onChange();
        return out;
      }
      if (lc(args[0]) === 'rip') {
        if (neg) dev.rip = { enabled: false, version: 2, networks: [] };
        else { dev.rip.enabled = true; sess.mode = 'router-rip'; }
        ptRecompute(lab); if (onChange) onChange();
        return out;
      }
    }
    if (m.match === 'ip' && args[0]) {
      const subIp = lc(args[0]);
      if (subIp === 'route' && args.length >= 4) {
        const [net, mask, nhRaw] = [args[1], args[2], args[3]];
        if (!isIp(net) || !ptValidMask(mask)) { out.push("% Inconsistent address and mask"); return out; }
        if (isIp(nhRaw)) {
          if (neg) dev.staticRoutes = dev.staticRoutes.filter(r => !(r.net === net && r.mask === mask && r.nextHop === nhRaw));
          else if (!dev.staticRoutes.some(r => r.net === net && r.mask === mask && r.nextHop === nhRaw)) dev.staticRoutes.push({ net, mask, nextHop: nhRaw });
        } else {
          const ifs = ptResolveDevInterfaces(dev, nhRaw);
          if (!ifs.length) { out.push("% Invalid next hop address or interface"); return out; }
          const outP = ifs[0];
          if (neg) dev.staticRoutes = dev.staticRoutes.filter(r => !(r.net === net && r.mask === mask && r.outPort === outP));
          else if (!dev.staticRoutes.some(r => r.net === net && r.mask === mask && r.outPort === outP)) dev.staticRoutes.push({ net, mask, outPort: outP });
        }
        ptRecompute(lab); if (onChange) onChange();
        return out;
      }
      if (subIp === 'dhcp' && args[1]) {
        const ds = lc(args[1]);
        dev.dhcpServer = dev.dhcpServer || { excluded: [], pools: [] };
        if (ds === 'pool' && args[2]) {
          const pname = args[2];
          if (neg) {
            dev.dhcpServer.pools = dev.dhcpServer.pools.filter(p => lc(p.name) !== lc(pname));
          } else {
            let pl = dev.dhcpServer.pools.find(p => lc(p.name) === lc(pname));
            if (!pl) {
              pl = { name: pname, net: '', mask: '255.255.255.0', gw: '', dns: '', startIp: '', endIp: '', leases: [] };
              dev.dhcpServer.pools.push(pl);
            }
            sess.mode = 'dhcp';
            sess.dhcpPool = pl.name;
          }
          if (onChange) onChange();
          return out;
        }
        if (ds === 'excluded-address' && isIp(args[2])) {
          const st = args[2], en = (args[3] && isIp(args[3])) ? args[3] : st;
          if (neg) dev.dhcpServer.excluded = dev.dhcpServer.excluded.filter(x => !(x.start === st && x.end === en));
          else if (!dev.dhcpServer.excluded.some(x => x.start === st && x.end === en)) dev.dhcpServer.excluded.push({ start: st, end: en });
          if (onChange) onChange();
          return out;
        }
      }
      if (subIp === 'default-gateway' && args[1]) {
        dev.gw = neg ? '' : args[1];
        ptRecompute(lab); if (onChange) onChange();
        return out;
      }
      if (['routing', 'cef', 'classless', 'domain-lookup', 'flow-export'].some(x => x.startsWith(subIp))) return out;
    }
    if (m.match === 'vlan' && args[0] && /^\d+$/.test(args[0])) {
      const vid = +args[0];
      if (neg) { delete dev.vlans[vid]; }
      else {
        dev.vlans[vid] = dev.vlans[vid] || ('VLAN' + String(vid).padStart(4, '0'));
        sess.mode = 'vlan'; sess.vlanId = vid;
      }
      ptRecompute(lab); if (onChange) onChange();
      return out;
    }
    if (m.match === 'banner' && args.length >= 2) {
      dev.banner = neg ? '' : args.slice(1).join(' ').replace(/^.(.*).$/, '$1');
      return out;
    }
    if (m.match === 'line') { sess.mode = 'line'; return out; }
    if (m.match === 'service' || m.match === 'license' || m.match === 'spanning-tree') return out;
    out.push("% Invalid input detected at '^' marker.");
    return out;
  }

  // Interface & Subinterface Config
  if (sess.mode === 'if' || sess.mode === 'subif') {
    const neg = cmd === 'no';
    const sub = neg ? lc(parts[1] || '') : cmd;
    const args = neg ? parts.slice(2) : parts.slice(1);
    const m = ptMatchAbbrev(sub, ['ip', 'shutdown', 'description', 'switchport', 'encapsulation', 'duplex', 'speed', 'clock', 'negotiation', 'bandwidth']);
    for (const pn of sess.ifaces) {
      const p = ptPortObj(dev, pn);
      if (!p) continue;
      if (m.match === 'shutdown') {
        const nextUp = neg ? true : false;
        if (p.up !== nextUp) {
          p.up = nextUp;
          out.push(`%LINK-5-CHANGED: Interface ${pn}, changed state to ${nextUp ? 'up' : 'administratively down'}`);
        }
      } else if (m.match === 'encapsulation' && args[0] && /^dot1q$/i.test(args[0]) && /^\d+$/.test(args[1] || '')) {
        p.vlan = +args[1];
      } else if (m.match === 'description') {
        p.desc = neg ? '' : args.join(' ');
      } else if (m.match === 'ip' && args[0]) {
        const ipSub = lc(args[0]);
        if (ipSub.startsWith('addr')) {
          if (neg) { p.ip = ''; p.mask = ''; }
          else if (isIp(args[1]) && ptValidMask(args[2])) { p.ip = args[1]; p.mask = args[2]; }
          else { out.push('% Bad IP address or subnet mask'); break; }
        } else if (ipSub.startsWith('helper')) {
          p.helper = neg ? '' : (isIp(args[1]) ? args[1] : p.helper);
        }
      } else if (m.match === 'switchport' && args[0]) {
        if (lc(args[0]) === 'mode' && args[1]) p.mode = lc(args[1]).startsWith('tr') ? 'trunk' : 'access';
        else if (lc(args[0]) === 'access' && lc(args[1] || '') === 'vlan' && args[2]) {
          const vid = +args[2];
          dev.vlans[vid] = dev.vlans[vid] || ('VLAN' + String(vid).padStart(4, '0'));
          p.vlan = vid;
        }
      } else if (m.match === 'duplex' || m.match === 'speed' || m.match === 'clock' || m.match === 'negotiation' || m.match === 'bandwidth') {
        // accepted
      } else {
        out.push("% Invalid input detected at '^' marker.");
        break;
      }
    }
    ptRecompute(lab); if (onChange) onChange();
    return out;
  }

  // Router DHCP Pool Config
  if (sess.mode === 'dhcp') {
    const neg = cmd === 'no';
    const sub = neg ? lc(parts[1] || '') : cmd;
    const args = neg ? parts.slice(2) : parts.slice(1);
    const pl = (dev.dhcpServer && dev.dhcpServer.pools || []).find(p => p.name === sess.dhcpPool);
    if (!pl) { sess.mode = 'config'; return out; }
    const m = ptMatchAbbrev(sub, ['network', 'default-router', 'dns-server']);
    if (m.match === 'network' && isIp(args[0]) && ptValidMask(args[1])) {
      pl.net = ptNetAddr(args[0], args[1]);
      pl.mask = args[1];
      pl.startIp = ptN2ip(ip2n(pl.net) + 1);
      pl.endIp = ptN2ip(ip2n(ptBcastAddr(pl.net, pl.mask)) - 1);
    } else if (m.match === 'default-router' && (neg || isIp(args[0]))) {
      pl.gw = neg ? '' : args[0];
    } else if (m.match === 'dns-server' && (neg || isIp(args[0]))) {
      pl.dns = neg ? '' : args[0];
    } else {
      out.push("% Invalid input detected at '^' marker.");
    }
    if (onChange) onChange();
    return out;
  }

  // Router OSPF
  if (sess.mode === 'router-ospf') {
    const neg = cmd === 'no';
    const sub = neg ? lc(parts[1] || '') : cmd;
    const args = neg ? parts.slice(2) : parts.slice(1);
    const m = ptMatchAbbrev(sub, ['network', 'router-id', 'passive-interface', 'default-information', 'log-adjacency-changes', 'auto-cost']);
    if (m.match === 'network' && args.length >= 4 && lc(args[2]) === 'area') {
      const [net, wild, area] = [args[0], args[1], +args[3]];
      if (!isIp(net) || !isIp(wild) || isNaN(area)) { out.push("% Invalid input detected at '^' marker."); return out; }
      if (neg) dev.ospf.networks = dev.ospf.networks.filter(n => !(n.net === net && n.wild === wild && n.area === area));
      else if (!dev.ospf.networks.some(n => n.net === net && n.wild === wild && n.area === area)) dev.ospf.networks.push({ net, wild, area });
      ptRecompute(lab); if (onChange) onChange();
      return out;
    }
    if (m.match === 'router-id' && args[0]) {
      dev.ospf.routerId = neg ? '' : args[0];
      ptRecompute(lab); if (onChange) onChange();
      return out;
    }
    if (m.match === 'passive-interface' && args[0]) {
      const pn = ptNormPortName(args[0]);
      if (neg) dev.ospf.passive = dev.ospf.passive.filter(x => x !== pn);
      else if (!dev.ospf.passive.includes(pn)) dev.ospf.passive.push(pn);
      ptRecompute(lab); if (onChange) onChange();
      return out;
    }
    if (m.match === 'default-information' && lc(args[0] || '').startsWith('orig')) {
      dev.ospf.defaultOriginate = neg ? false : (lc(args[1] || '') === 'always' ? 'always' : 'if-default');
      ptRecompute(lab); if (onChange) onChange();
      return out;
    }
    if (m.match === 'log-adjacency-changes' || m.match === 'auto-cost') return out;
    out.push("% Invalid input detected at '^' marker.");
    return out;
  }

  // Router RIP
  if (sess.mode === 'router-rip') {
    const neg = cmd === 'no';
    const sub = neg ? lc(parts[1] || '') : cmd;
    const args = neg ? parts.slice(2) : parts.slice(1);
    if (sub.startsWith('net') && isIp(args[0])) {
      if (neg) dev.rip.networks = dev.rip.networks.filter(x => x !== args[0]);
      else if (!dev.rip.networks.includes(args[0])) dev.rip.networks.push(args[0]);
      ptRecompute(lab); if (onChange) onChange();
      return out;
    }
    if (sub.startsWith('ver')) { dev.rip.version = +(args[0] || 2); return out; }
    if (sub.startsWith('no') || sub.startsWith('auto')) return out;
    out.push("% Invalid input detected at '^' marker.");
    return out;
  }

  // VLAN config
  if (sess.mode === 'vlan') {
    if (cmd.startsWith('na') && parts[1]) { dev.vlans[sess.vlanId] = parts[1]; if (onChange) onChange(); return out; }
    out.push("% Invalid input detected at '^' marker.");
    return out;
  }

  return out;
}

function ptExecShowPing(lab, dev, cmd, args) {
  const out = [];
  if (cmd === 'ping') {
    const target = args[0];
    if (!target) { out.push('% Incomplete command.'); return out; }
    const r = ptTracePacket(lab, dev.id, target);
    const simRes = typeof lab._onTrace === 'function'
      ? lab._onTrace(dev, target, r, { type: 'ICMP', mode: 'ios-ping', count: 5 })
      : (ptEmitCapture(r, { type: 'ICMP' }), false);
    out.push('Type escape sequence to abort.', `Sending 5, 100-byte ICMP Echos to ${target}, timeout is 2 seconds:`);
    if (simRes === 'deferred') return out;
    if (r.ok) {
      out.push('!!!!!', `Success rate is 100 percent (5/5), round-trip min/avg/max = ${r.rtt}/${r.rtt + 1}/${r.rtt + 3} ms`);
    } else {
      out.push('.....', `Success rate is 0 percent (0/5)  [${r.reason}]`);
    }
    if (simRes) out.push('[Simulation Mode] Packet queued in Simulation Panel — use Step ▶ / ▶ Play in Packet Tracer.');
    return out;
  }
  if (cmd === 'traceroute') {
    const target = args[0];
    if (!target) { out.push('% Incomplete command.'); return out; }
    const r = ptTracePacket(lab, dev.id, target);
    const simRes = typeof lab._onTrace === 'function'
      ? lab._onTrace(dev, target, r, { type: 'ICMP', mode: 'ios-traceroute', okMsg: `Traced ${r.hops.length} hop(s)` })
      : (ptEmitCapture(r, { type: 'ICMP' }), false);
    out.push(`Type escape sequence to abort.`, `Tracing the route to ${target}`, '');
    if (simRes === 'deferred') return out;
    if (!r.hops.length) out.push(`  1  *  *  *`);
    else r.hops.forEach((h, i) => out.push(`  ${i + 1}  ${h.ip}  ${h.ms} msec  ${h.ms} msec  ${h.ms + 1} msec`));
    if (!r.ok) out.push(`  ${r.hops.length + 1}  *  *  * (${r.reason})`);
    if (simRes) out.push('[Simulation Mode] Packet queued in Simulation Panel — use Step ▶ / ▶ Play in Packet Tracer.');
    return out;
  }

  // show ...
  const s = args.map(lc).join(' ');
  if (/^run/.test(s)) { out.push(ptGenRunningConfig(lab, dev)); return out; }
  if (/^start/.test(s)) { out.push(dev.startupCfg || 'startup-config is not present'); return out; }
  if (/^ip int(erface)? br/.test(s)) {
    out.push('Interface              IP-Address      OK? Method Status                Protocol');
    for (const [pn, p] of Object.entries(dev.ports)) {
      if (/^(Console|RS-232)$/i.test(pn)) continue;
      const linkUp = ptPortLineUp(lab, dev, pn);
      const status = !p.up ? 'administratively down' : (linkUp ? 'up' : 'down');
      const proto = linkUp ? 'up' : 'down';
      out.push(`${pn.padEnd(23)}${(p.ip || 'unassigned').padEnd(16)}YES manual ${status.padEnd(22)}${proto}`);
    }
    for (const [sn, sb] of Object.entries(dev.subifs || {})) {
      const linkUp = ptPortLineUp(lab, dev, sn);
      out.push(`${sn.padEnd(23)}${(sb.ip || 'unassigned').padEnd(16)}YES manual ${(sb.up ? (linkUp ? 'up' : 'down') : 'administratively down').padEnd(22)}${linkUp ? 'up' : 'down'}`);
    }
    for (const [ln, lo] of Object.entries(dev.loopbacks || {})) {
      out.push(`${ln.padEnd(23)}${(lo.ip || 'unassigned').padEnd(16)}YES manual ${(lo.up ? 'up' : 'administratively down').padEnd(22)}${lo.up ? 'up' : 'down'}`);
    }
    for (const [sn, sv] of Object.entries(dev.svis || {})) {
      out.push(`${sn.padEnd(23)}${(sv.ip || 'unassigned').padEnd(16)}YES manual ${(sv.up ? 'up' : 'administratively down').padEnd(22)}${sv.up ? 'up' : 'down'}`);
    }
    return out;
  }
  if (/^ip ro/.test(s)) {
    ptRecompute(lab);
    out.push('Codes: L - local, C - connected, S - static, R - RIP, O - OSPF, IA - OSPF inter area, E2 - OSPF external 2', '       * - candidate default', '');
    for (const r of (dev._rt || [])) {
      const prefix = `${r.net}/${r.bits}`;
      if (r.code === 'C' || r.code === 'L' || !r.nextHop) out.push(`${r.code.padEnd(6)} ${prefix.padEnd(20)} is directly connected, ${r.outPort}`);
      else out.push(`${r.code.padEnd(6)} ${prefix.padEnd(20)} [${r.ad}/${r.metric}] via ${r.nextHop}, ${r.outPort}`);
    }
    return out;
  }
  if (/^ip dhcp bind/.test(s)) {
    out.push('IP address       Client-ID/Hardware address     Type');
    for (const pl of ((dev.dhcpServer && dev.dhcpServer.pools) || [])) {
      for (const l of (pl.leases || [])) out.push(`${l.ip.padEnd(17)}${(l.mac || '').padEnd(31)}Automatic (${pl.name})`);
    }
    return out;
  }
  if (/^ip dhcp pool/.test(s)) {
    for (const pl of ((dev.dhcpServer && dev.dhcpServer.pools) || [])) {
      out.push(`Pool ${pl.name} : network ${pl.net} ${pl.mask}, gateway ${pl.gw || '-'}, leases ${(pl.leases || []).length}`);
    }
    return out;
  }
  if (/^ip ospf nei/.test(s)) {
    ptRecompute(lab);
    out.push('Neighbor ID     Pri   State           Dead Time   Address         Interface');
    for (const n of (dev._ospfNeighbors || [])) {
      out.push(`${n.rid.padEnd(16)}1     ${n.state.padEnd(16)}00:00:34    ${n.addr.padEnd(16)}${n.iface}`);
    }
    return out;
  }
  if (/^ip ospf$/.test(s)) {
    ptRecompute(lab);
    if (!dev.ospf || !dev.ospf.pid) { out.push('OSPF not enabled'); return out; }
    out.push(`Routing Process "ospf ${dev.ospf.pid}" with ID ${dev._ospfRid || '0.0.0.0'}`);
    out.push(`Number of areas in this router is ${new Set(dev.ospf.networks.map(n => n.area)).size}`);
    return out;
  }
  if (/^vl/.test(s)) {
    out.push('VLAN Name                             Status    Ports');
    out.push('---- -------------------------------- --------- -------------------------------');
    for (const [vid, vn] of Object.entries(dev.vlans || {})) {
      const pList = Object.values(dev.ports).filter(p => p.mode !== 'trunk' && p.vlan === +vid).map(p => ptShortPort(p.name)).join(', ');
      out.push(`${String(vid).padEnd(5)}${vn.padEnd(33)}active    ${pList}`);
    }
    return out;
  }
  if (/^mac/.test(s)) {
    out.push('          Mac Address Table', '-------------------------------------------', 'Vlan    Mac Address       Type        Ports');
    for (const m of (dev.macTable || [])) {
      out.push(`${String(m.vlan).padEnd(8)}${m.mac.padEnd(18)}${m.type.padEnd(12)}${ptShortPort(m.port)}`);
    }
    return out;
  }
  if (/^(?:ip )?arp$/.test(s)) {
    out.push('Protocol  Address          Age (min)  Hardware Addr   Type   Interface');
    for (const [pn, p] of Object.entries(dev.ports)) {
      if (p.ip) out.push(`Internet  ${p.ip.padEnd(17)}-          ${(p.mac || '').padEnd(16)}ARPA   ${pn}`);
    }
    ptPruneExpiredArp(dev);
    for (const [ip, ent] of Object.entries(dev.arpTable || {})) {
      const age = Math.floor((Date.now() - (ent.t || Date.now())) / 60000);
      out.push(`Internet  ${ip.padEnd(17)}${String(age).padEnd(11)}${(ent.mac || '').padEnd(16)}ARPA   ${ent.port || '-'}`);
    }
    return out;
  }
  if (/^cdp nei/.test(s)) {
    out.push('Device ID        Local Intrfce     Holdtme    Capability  Platform    Port ID');
    for (const pn of Object.keys(dev.ports)) {
      const l = ptFindLinkByPort(lab, dev.id, pn);
      if (!ptLinkUp(lab, l)) continue;
      const other = ptOtherEnd(l, dev.id);
      const nd = lab.devices.find(d => d.id === other.devId);
      if (!nd || (nd.kind !== 'router' && nd.kind !== 'switch')) continue;
      out.push(`${(nd.hostname || nd.name).padEnd(17)}${ptShortPort(pn).padEnd(18)}150        ${nd.kind === 'router' ? 'R' : 'S'}           ${nd.model.padEnd(12)}${ptShortPort(other.portName)}`);
    }
    return out;
  }
  if (/^ver/.test(s)) {
    out.push(`NetOS Router Software, ${dev.model} Software, Version 15.7(3)M, RELEASE SOFTWARE`, `${dev.hostname || dev.name} uptime is 1 hour, 12 minutes`);
    return out;
  }
  out.push("% Invalid input detected at '^' marker.");
  return out;
}

// ===== 6) Packet Tracer (.pkt) Binary Importer =====
const PT_TWOFISH = (() => {
  const Q0 = [[0x8,0x1,0x7,0xd,0x6,0xf,0x3,0x2,0x0,0xb,0x5,0x9,0xe,0xc,0xa,0x4],[0xe,0xc,0xb,0x8,0x1,0x2,0x3,0x5,0xf,0x4,0xa,0x6,0x7,0x0,0x9,0xd],[0xb,0xa,0x5,0xe,0x6,0xd,0x9,0x0,0xc,0x8,0xf,0x3,0x2,0x4,0x7,0x1],[0xd,0x7,0xf,0x4,0x1,0x2,0x6,0xe,0x9,0xb,0x3,0x0,0x8,0x5,0xc,0xa]];
  const Q1 = [[0x2,0x8,0xb,0xd,0xf,0x7,0x6,0xe,0x3,0x1,0x9,0x4,0x0,0xa,0xc,0x5],[0x1,0xe,0x2,0xb,0x4,0xc,0x3,0x7,0x6,0xd,0xa,0x5,0xf,0x9,0x0,0x8],[0x4,0xc,0x7,0x5,0x1,0x6,0x9,0xa,0x0,0xe,0xd,0x8,0x2,0xb,0x3,0xf],[0xb,0x9,0x5,0x1,0xc,0x3,0xd,0xe,0x6,0x4,0x7,0xf,0x2,0x0,0x8,0xa]];
  const qperm = (t, x) => {
    const a0 = x >>> 4, b0 = x & 0xf, a1 = a0 ^ b0, b1 = (a0 ^ ((b0 >>> 1) | ((b0 & 1) << 3)) ^ ((8 * a0) & 0xf)) & 0xf;
    const a2 = t[0][a1], b2 = t[1][b1], a3 = a2 ^ b2, b3 = (a2 ^ ((b2 >>> 1) | ((b2 & 1) << 3)) ^ ((8 * a2) & 0xf)) & 0xf;
    return (t[3][b3] << 4) | t[2][a3];
  };
  const q0 = new Uint8Array(256), q1 = new Uint8Array(256);
  for (let i = 0; i < 256; i++) { q0[i] = qperm(Q0, i); q1[i] = qperm(Q1, i); }
  const gfMul = (a, b, mod) => { let r = 0; for (let i = 0; i < 8; i++) { if (b & 1) r ^= a; const hi = a & 0x80; a = (a << 1) & 0xff; if (hi) a ^= (mod & 0xff); b >>>= 1; } return r; };
  const MDS = [[0x01,0xef,0x5b,0x5b],[0x5b,0xef,0xef,0x01],[0xef,0x5b,0x01,0xef],[0xef,0x01,0xef,0x5b]];
  const RS = [[0x01,0xa4,0x55,0x87,0x5a,0x58,0xdb,0x9e],[0xa4,0x56,0x82,0xf3,0x1e,0xc6,0x68,0xe5],[0x02,0xa1,0xfc,0xc1,0x47,0xae,0x3d,0x19],[0xa4,0x55,0x87,0x5a,0x58,0xdb,0x9e,0x03]];
  const u32le = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
  const rol = (v, n) => ((v << n) | (v >>> (32 - n))) >>> 0;
  const ror = (v, n) => ((v >>> n) | (v << (32 - n))) >>> 0;
  function make(key) {
    const Me = [u32le(key, 0), u32le(key, 8)], Mo = [u32le(key, 4), u32le(key, 12)], S = [0, 0];
    for (let i = 0; i < 2; i++) { let v = 0; for (let r = 0; r < 4; r++) { let b = 0; for (let c = 0; c < 8; c++) b ^= gfMul(RS[r][c], key[8 * i + c], 0x14d); v |= (b << (8 * r)); } S[1 - i] = v >>> 0; }
    const hfun = (x, L) => {
      const b0 = q0[x & 0xff] ^ (L[1] & 0xff), b1 = q1[(x >>> 8) & 0xff] ^ ((L[1] >>> 8) & 0xff), b2 = q0[(x >>> 16) & 0xff] ^ ((L[1] >>> 16) & 0xff), b3 = q1[(x >>> 24) & 0xff] ^ ((L[1] >>> 24) & 0xff);
      const y = [q1[q0[b0] ^ (L[0] & 0xff)], q0[q0[b1] ^ ((L[0] >>> 8) & 0xff)], q1[q1[b2] ^ ((L[0] >>> 16) & 0xff)], q0[q1[b3] ^ ((L[0] >>> 24) & 0xff)]];
      let out = 0; for (let r = 0; r < 4; r++) { let z = 0; for (let c = 0; c < 4; c++) z ^= gfMul(MDS[r][c], y[c], 0x169); out |= (z << (8 * r)); }
      return out >>> 0;
    };
    const K = new Uint32Array(40);
    for (let i = 0; i < 20; i++) { const A = hfun((2 * i * 0x01010101) >>> 0, Me), B = rol(hfun(((2 * i + 1) * 0x01010101) >>> 0, Mo), 8); K[2 * i] = (A + B) >>> 0; K[2 * i + 1] = rol((A + 2 * B) >>> 0, 9); }
    const g = x => hfun(x, S);
    return function encBlock(inp) {
      let R0 = (u32le(inp, 0) ^ K[0]) >>> 0, R1 = (u32le(inp, 4) ^ K[1]) >>> 0, R2 = (u32le(inp, 8) ^ K[2]) >>> 0, R3 = (u32le(inp, 12) ^ K[3]) >>> 0;
      for (let r = 0; r < 16; r++) { const T0 = g(R0), T1 = g(rol(R1, 8)), F0 = (T0 + T1 + K[2 * r + 8]) >>> 0, F1 = (T0 + 2 * T1 + K[2 * r + 9]) >>> 0, nR2 = ror((R2 ^ F0) >>> 0, 1), nR3 = (rol(R3, 1) ^ F1) >>> 0; R2 = R0; R3 = R1; R0 = nR2; R1 = nR3; }
      const out = new Uint8Array(16);
      const w = (v, o) => { out[o] = v & 255; out[o + 1] = (v >>> 8) & 255; out[o + 2] = (v >>> 16) & 255; out[o + 3] = (v >>> 24) & 255; };
      w((R2 ^ K[4]) >>> 0, 0); w((R3 ^ K[5]) >>> 0, 4); w((R0 ^ K[6]) >>> 0, 8); w((R1 ^ K[7]) >>> 0, 12);
      return out;
    };
  }
  function dbl(b) { const out = new Uint8Array(16); let carry = 0; for (let i = 15; i >= 0; i--) { out[i] = ((b[i] << 1) | carry) & 0xff; carry = (b[i] & 0x80) ? 1 : 0; } if (carry) out[15] ^= 0x87; return out; }
  function omac(enc, tag, data) {
    const L = enc(new Uint8Array(16)), B = dbl(L), P = dbl(B);
    const full = new Uint8Array(16 + data.length);
    full[15] = tag; full.set(data, 16);
    let X = new Uint8Array(16);
    const nBlocks = Math.max(1, Math.ceil(full.length / 16));
    for (let i = 0; i < nBlocks - 1; i++) { for (let j = 0; j < 16; j++) X[j] ^= full[i * 16 + j]; X = enc(X); }
    const start = (nBlocks - 1) * 16, rem = full.length - start;
    if (rem === 16) { for (let j = 0; j < 16; j++) X[j] ^= full[start + j] ^ B[j]; }
    else { const pad = new Uint8Array(16); pad.set(full.subarray(start)); pad[rem] = 0x80; for (let j = 0; j < 16; j++) X[j] ^= pad[j] ^ P[j]; }
    return enc(X);
  }
  function decryptPktBytes(rawBytes) {
    const raw = new Uint8Array(rawBytes), L = raw.length;
    if (L < 24) throw new Error('File too small to be a Packet Tracer topology.');
    // Try PT 7/8 format: Stage1 rev + XOR(L - i*L) -> Twofish-EAX -> Stage2 XOR(len - i)
    const enc = make(new Uint8Array(16).fill(0x89));
    const N = omac(enc, 0, new Uint8Array(16).fill(0x10));
    const H = omac(enc, 1, new Uint8Array(0));
    const s1 = new Uint8Array(L);
    for (let i = 0; i < L; i++) s1[i] = raw[L - 1 - i] ^ ((L - i * L) & 0xff);
    const ct = s1.subarray(0, L - 16), tag = s1.subarray(L - 16);
    const C = omac(enc, 2, ct);
    let tagOk = true;
    for (let i = 0; i < 16; i++) if ((N[i] ^ H[i] ^ C[i]) !== tag[i]) { tagOk = false; break; }
    if (tagOk) {
      const pt = new Uint8Array(ct.length), ctr = new Uint8Array(N);
      for (let off = 0; off < ct.length; off += 16) {
        const ks = enc(ctr), len = Math.min(16, ct.length - off);
        for (let j = 0; j < len; j++) pt[off + j] = ct[off + j] ^ ks[j];
        for (let j = 15; j >= 0; j--) { ctr[j] = (ctr[j] + 1) & 0xff; if (ctr[j] !== 0) break; }
      }
      const s2 = new Uint8Array(pt.length);
      for (let i = 0; i < pt.length; i++) s2[i] = pt[i] ^ ((pt.length - i) & 0xff);
      return s2.subarray(4);
    }
    // Fallback: older Packet Tracer XOR-only format
    const old = new Uint8Array(L);
    for (let i = 0; i < L; i++) old[i] = raw[i] ^ ((L - i) & 0xff);
    return old.subarray(4);
  }
  return { decryptPktBytes };
})();

async function ptInflateZlib(zlibBytes) {
  if (typeof DecompressionStream !== 'undefined') {
    const ds = new DecompressionStream('deflate');
    const stream = new Blob([zlibBytes]).stream().pipeThrough(ds);
    return await new Response(stream).text();
  }
  if (typeof require === 'function') {
    return require('zlib').inflateSync(Buffer.from(zlibBytes)).toString('utf8');
  }
  throw new Error('Browser does not support DecompressionStream deflate.');
}

function ptImportXmlString(xmlStr, fileName) {
  const lab = { version: 1, seq: 0, name: (fileName || 'Imported').replace(/\.(pkt|pka|xml)$/i, ''), devices: [], links: [], pdus: [], notes: [] };
  const doc = new DOMParser().parseFromString(xmlStr, 'text/xml');
  const devEls = [...doc.querySelectorAll('NETWORK > DEVICES > DEVICE')];
  const refToId = new Map();

  // Compute bounding box to normalize canvas coordinates cleanly
  const coords = [];
  for (const el of devEls) {
    const typeEl = el.querySelector('ENGINE > TYPE');
    const typeText = typeEl ? typeEl.textContent : '';
    if (/Power Distribution/i.test(typeText)) continue;
    const x = parseFloat((el.querySelector('WORKSPACE > LOGICAL > X') || {}).textContent || '200');
    const y = parseFloat((el.querySelector('WORKSPACE > LOGICAL > Y') || {}).textContent || '200');
    coords.push({ el, x, y });
  }
  const minX = coords.length ? Math.min(...coords.map(c => c.x)) : 0;
  const minY = coords.length ? Math.min(...coords.map(c => c.y)) : 0;

  for (const item of coords) {
    const el = item.el;
    const typeEl = el.querySelector('ENGINE > TYPE');
    const typeText = typeEl ? typeEl.textContent : '';
    const modelAttr = typeEl ? (typeEl.getAttribute('model') || '') : '';
    const name = (el.querySelector('ENGINE > NAME') || {}).textContent || 'Device';
    const refId = (el.querySelector('ENGINE > SAVE_REF_ID') || {}).textContent || '';

    let modelKey = 'PC-PT';
    if (/Router/i.test(typeText)) modelKey = PT_MODELS[modelAttr] ? modelAttr : '2911';
    else if (/Switch/i.test(typeText)) modelKey = '2960-24TT';
    else if (/Server/i.test(typeText)) modelKey = 'Server-PT';
    else if (/Laptop/i.test(typeText)) modelKey = 'Laptop-PT';
    else if (/Pc/i.test(typeText)) modelKey = 'PC-PT';

    const nx = Math.round(item.x - minX + 90);
    const ny = Math.round(item.y - minY + 90);
    const dev = ptCreateDevice(lab, modelKey, nx, ny, name);
    if (refId) refToId.set(refId, dev.id);

    // Replay RUNNINGCONFIG lines through IOS parser if Router/Switch
    const cfgLines = [...el.querySelectorAll('RUNNINGCONFIG > LINE')].map(l => l.textContent);
    if (cfgLines.length && (dev.kind === 'router' || dev.kind === 'switch')) {
      const sess = ptIosInit(dev);
      sess.mode = 'config';
      for (const ln of cfgLines) {
        const t = ln.trim();
        if (!t || t === '!' || /^version|^no service|^service |^no ip domain|^ip cef|^no ipv6|^ip flow-export|^ip classless|^license|^spanning-tree|^line |^ login|^end$/.test(t)) continue;
        if (/^interface |^router |^vlan \d+$|^ip dhcp pool |^ip dhcp excluded-address /.test(t)) sess.mode = 'config';
        ptIosExec(lab, dev, sess, t);
      }
      // On PT routers/switches, ports without explicit 'shutdown' in RUNNINGCONFIG are up!
      for (const p of Object.values(dev.ports)) {
        const idx = cfgLines.findIndex(l => l.trim() === 'interface ' + p.name);
        if (idx >= 0) {
          let hasShut = false;
          for (let j = idx + 1; j < cfgLines.length; j++) {
            const tl = cfgLines[j].trim();
            if (tl === '!' || tl.startsWith('interface ')) break;
            if (tl === 'shutdown') hasShut = true;
          }
          p.up = !hasShut;
        }
      }
    } else if (dev.kind === 'pc' || dev.kind === 'laptop' || dev.kind === 'server') {
      const p0 = dev.ports.FastEthernet0;
      const ipEls = [...el.querySelectorAll('PORT > IP')].map(x => x.textContent).filter(x => x && x !== '0.0.0.0' && !x.startsWith('169.254.'));
      const maskEls = [...el.querySelectorAll('PORT > SUBNET')].map(x => x.textContent).filter(x => x && x !== '0.0.0.0');
      const gwEl = [...el.querySelectorAll('PORT > PORT_GATEWAY, PORT > DEFAULT_GATEWAY, ENGINE > GATEWAY')].map(x => x.textContent).find(x => x && x !== '0.0.0.0');
      const dnsEl = [...el.querySelectorAll('PORT > PORT_DNS')].map(x => x.textContent).find(x => x && x !== '0.0.0.0');
      if (ipEls[0] && maskEls[0]) {
        p0.ip = ipEls[0]; p0.mask = maskEls[0];
      }
      if (gwEl) dev.gw = gwEl;
      if (dnsEl) dev.dns = dnsEl;
      const dhcpEnPort = [...el.querySelectorAll('PORT > PORT_DHCP_ENABLE')].some(x => x.textContent === 'true' || x.textContent === '1');
      const dhcpClientPorts = [...el.querySelectorAll('DHCP_CLIENT > PORT_DATA_MAP > PORT_DATA_ENTRY > PORT')].map(x => x.textContent);
      if (dhcpEnPort || dhcpClientPorts.some(x => /FastEthernet0/i.test(x))) dev.dhcp = true;
      if (dev.kind === 'server' && dev.services) {
        const dhcpEn = (el.querySelector('DHCP_SERVER > ENABLED') || {}).textContent;
        if (dhcpEn === '1' || dhcpEn === 'true') {
          dev.services.dhcp.enabled = true;
          for (const plEl of el.querySelectorAll('DHCP_SERVER > POOLS > POOL')) {
            const g = tag => (plEl.querySelector(tag) || {}).textContent || '';
            dev.services.dhcp.pools.push({
              name: g('NAME') || 'pool', net: g('NETWORK'), mask: g('MASK'),
              gw: g('DEFAULT_ROUTER') === '0.0.0.0' ? '' : g('DEFAULT_ROUTER'),
              dns: g('DNS_SERVER') === '0.0.0.0' ? '' : g('DNS_SERVER'),
              startIp: g('START_IP'), endIp: g('END_IP'), leases: [],
            });
          }
        }
        const dnsEn = (el.querySelector('DNS_SERVER > ENABLED') || {}).textContent;
        if (dnsEn === '1' || dnsEn === 'true') dev.services.dns.enabled = true;
        // Import DNS A resource records from NAMESERVER-DATABASE / RESOURCE_RECORDS
        for (const recEl of el.querySelectorAll('DNS_SERVER > NAMESERVER-DATABASE > RECORD, DNS_SERVER > RESOURCE_RECORDS > RESOURCE_RECORD')) {
          const nm = (recEl.querySelector('NAME, DOMAIN_NAME') || {}).textContent || '';
          const ip = (recEl.querySelector('IP, ADDRESS') || {}).textContent || '';
          if (nm && isIp(ip) && !dev.services.dns.records.some(r => lc(r.name) === lc(nm))) {
            dev.services.dns.records.push({ name: nm.trim(), ip: ip.trim() });
          }
        }
        const httpEn = (el.querySelector('HTTP_SERVER > ENABLED') || {}).textContent;
        if (httpEn === '1' || httpEn === 'true') dev.services.http.enabled = true;
      }
    }
  }

  for (const noteEl of doc.querySelectorAll('NOTES > NOTE')) {
    const txt = ((noteEl.querySelector('TEXT') || {}).textContent || '').trim();
    if (!txt) continue;
    const x = parseFloat((noteEl.querySelector('X') || {}).textContent || '120');
    const y = parseFloat((noteEl.querySelector('Y') || {}).textContent || '120');
    lab.notes.push({
      id: 'n' + (++lab.seq),
      x: clamp(Math.round(x - minX + 90), 20, 2260),
      y: clamp(Math.round(y - minY + 90), 20, 1520),
      text: txt,
      color: 'yellow',
    });
  }

  for (const lk of doc.querySelectorAll('NETWORK > LINKS > LINK')) {
    const from = (lk.querySelector('CABLE > FROM') || {}).textContent || '';
    const to = (lk.querySelector('CABLE > TO') || {}).textContent || '';
    const cableType = (lk.querySelector('CABLE > TYPE') || {}).textContent || '';
    const ports = [...lk.querySelectorAll('CABLE > PORT')].map(x => x.textContent);
    const idA = refToId.get(from), idB = refToId.get(to);
    if (idA && idB && ports.length >= 2) {
      const cable = /Serial|Dce|Dte/i.test(cableType) ? 'serial' : /Cross/i.test(cableType) ? 'cross' : /Console/i.test(cableType) ? 'console' : 'straight';
      ptConnect(lab, { id: idA }, ptNormPortName(ports[0]), { id: idB }, ptNormPortName(ports[1]), cable);
    }
  }

  ptRecompute(lab);
  for (const d of lab.devices) if ((d.kind === 'pc' || d.kind === 'laptop') && d.dhcp) ptDhcpRequest(lab, d, { silent: true });
  return lab;
}

async function ptImportPktArrayBuffer(buf, fileName) {
  const zlibBytes = PT_TWOFISH.decryptPktBytes(buf);
  const xmlStr = await ptInflateZlib(zlibBytes);
  return ptImportXmlString(xmlStr, fileName);
}

// ===== 7) Packet Tracer GUI Window + Device Inspector =====
function openPacketTracer(c) {
  let lab = ptBuildSample('blank');
  let activeFile = null;
  if (c && c.args) {
    const argPath = String(c.args).replace(/"/g, '').trim();
    const n = getNode(argPath);
    if (n && n.text) {
      try { lab = ptDeserializeLab(n.text); activeFile = argPath; } catch (e) {}
    }
  }
  ptClearAllArpTables(lab);

  const win = openWin({ title: `${lab.name} - Packet Tracer`, icon: 'packettracer', app: 'packettracer', proc: c.pid, w: 1120, h: 700, minW: 780, minH: 500 });

  const ui = {
    tool: 'select', // 'select' | 'pan' | 'place' | 'cable' | 'pdu' | 'cpdu' | 'note' | 'delete'
    placeModel: '2911',
    cableType: 'auto', // 'auto' | 'straight' | 'cross' | 'serial' | 'console'
    palCat: 'net', // 'net' | 'end' | 'conn'
    selDevIds: new Set(),
    selLinkId: null,
    cableSrc: null, // { devId, portName }
    cablePos: null, // { x, y } in stage coords
    pduSrcId: null,
    showPorts: true,
    showIps: true,
    showMacs: false,
    zoom: 1,
    speed: 1,
    simMode: false,
    simState: null,
    activeCliSink: null,
    animToken: 0,
    animPkts: [],
    pduInspectWin: null,
    spacePan: false,
    dragging: false,
    undoStack: [],
    redoStack: [],
    clipboard: null,
    dialogs: new Map(), // devId -> childWin
    sessions: new Map(), // devId -> iosSession
  };

  function updateTitle() { win.setTitle(`${lab.name}${activeFile ? '' : ' *'} - Packet Tracer`); }

  // Hidden file input for importing real .pkt / .pktlab / .json from host PC
  const fileInp = h('input', { type: 'file', accept: '.pkt,.pka,.pktlab,.json,.xml', style: { display: 'none' } });
  fileInp.addEventListener('change', async () => {
    const f = fileInp.files && fileInp.files[0];
    fileInp.value = '';
    if (!f) return;
    try {
      if (/\.(json|pktlab)$/i.test(f.name)) {
        lab = ptDeserializeLab(await f.text());
      } else if (/\.xml$/i.test(f.name)) {
        lab = ptImportXmlString(await f.text(), f.name);
      } else {
        lab = await ptImportPktArrayBuffer(await f.arrayBuffer(), f.name);
      }
      activeFile = null;
      ptClearAllArpTables(lab);
      closeAllDeviceDialogs();
      ui.selDevIds = new Set(); ui.selLinkId = null; ui.cableSrc = null; ui.cablePos = null; ui.pduSrcId = null;
      renderAll();
      toast({ app: 'Packet Tracer', icon: 'packettracer', title: 'Topology Imported', text: `${f.name}: ${lab.devices.length} devices, ${lab.links.length} links.` });
    } catch (err) {
      errBox(`Could not import "${f.name}".\n\n${err.message || err}`, win, 'Packet Tracer');
    }
  });

  function closeAllDeviceDialogs() {
    flushSimCli(true);
    for (const dw of ui.dialogs.values()) if (dw && !dw.closed) dw.close();
    ui.dialogs.clear();
    if (ui.pduInspectWin && !ui.pduInspectWin.closed) ui.pduInspectWin.close();
    ui.pduInspectWin = null;
    ui.animToken++;
    ui.animPkts = [];
    ui.simState = null;
  }
  const arpPruneTimer = setInterval(() => {
    if (lab && Array.isArray(lab.devices)) {
      const now = Date.now();
      for (const d of lab.devices) ptPruneExpiredArp(d, now);
    }
  }, 15000);
  win.subs.push(() => {
    clearInterval(arpPruneTimer);
    ptClearAllArpTables(lab);
    closeAllDeviceDialogs();
  });

  function loadSample(which) {
    closeAllDeviceDialogs();
    lab = ptBuildSample(which);
    ptClearAllArpTables(lab);
    activeFile = null;
    ui.selDevIds = new Set(); ui.selLinkId = null; ui.cableSrc = null; ui.cablePos = null; ui.pduSrcId = null;
    renderAll();
    setTimeout(fitView, 20);
  }

  async function saveToLabPc(saveAs) {
    const defDir = 'C:\\Users\\' + (c.user || MASTER) + '\\Documents\\PacketTracer';
    ensureDirs(defDir);
    let path = activeFile;
    if (!path || saveAs) {
      const nm = await promptBox({ title: 'Save Topology', label: 'File name (.pktlab):', value: (lab.name || 'topology') + '.pktlab', parent: win });
      if (!nm) return;
      path = joinPath(defDir, /\.pktlab$/i.test(nm) ? nm : nm + '.pktlab');
    }
    try {
      fsWrite(path, ptSerializeLab(lab), makeToken(c.user || MASTER, true));
      activeFile = path;
      lab.name = baseName(path).replace(/\.pktlab$/i, '');
      updateTitle();
      toast({ app: 'Packet Tracer', icon: 'packettracer', title: 'Saved', text: path });
    } catch (e) { errBox(e.message, win); }
  }

  async function openFromLabPc() {
    const defDir = 'C:\\Users\\' + (c.user || MASTER) + '\\Documents\\PacketTracer';
    const d = getNode(defDir);
    const files = d && d.d ? Object.values(d.c).filter(x => !x.d && /\.(pktlab|json)$/i.test(x.n)) : [];
    if (!files.length) return infoBox('No saved .pktlab topologies found in ' + defDir, win, 'Open Topology');
    const pick = await dialogWin({
      title: 'Open Topology from Documents\\PacketTracer', parent: win, w: 460, h: 320,
      build(dw, done) {
        let sel = files[0].n;
        const lv = listView({
          keyOf: r => r.n, sortKey: 'n',
          columns: [{ key: 'n', label: 'File Name', w: 280 }, { key: 's', label: 'Size', w: 90, align: 'r', fmt: r => fmtSize(fileSize(r)) }],
          iconOf: () => 'packettracer',
          onSelect: rs => { if (rs[0]) sel = rs[0].n; },
          onOpen: r => done(r.n),
        });
        lv.setRows(files);
        dw.body.appendChild(h('div', { class: 'dlg', style: { padding: '10px', gap: '8px' } },
          h('div', { style: { flex: 1, minHeight: 0, display: 'flex' } }, lv.el),
          h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: () => done(sel) }, 'Open'), h('button', { class: 'btn', onclick: () => done(null) }, 'Cancel'))));
      },
    });
    if (!pick) return;
    const p = joinPath(defDir, pick);
    const n = getNode(p);
    if (!n || !n.text) return;
    try {
      closeAllDeviceDialogs();
      lab = ptDeserializeLab(n.text);
      activeFile = p;
      ui.selDevIds = new Set(); ui.selLinkId = null; ui.cableSrc = null; ui.cablePos = null; ui.pduSrcId = null;
      renderAll();
    } catch (e) { errBox(e.message, win); }
  }

  function exportJsonHost() {
    const blob = new Blob([ptSerializeLab(lab)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = (lab.name || 'topology') + '.pktlab';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  }

  function showCheatSheet() {
    infoBox(
      'Quick Router CLI & Lab Guide:\n' +
      '• Click a device (Router/Switch/PC/Server) to open CLI, Config & Desktop.\n' +
      '• Multi-Select & Edit: Box-select on canvas, Ctrl/Shift+Click, Ctrl+A, Ctrl+C/V, Ctrl+Z/Y Undo/Redo, Ctrl+S Save.\n' +
      '• Pan & Notes: Use ✋ Pan / Space+drag / Right-drag to scroll. Use 📝 Note to place labels on canvas.\n' +
      '• Router CLI (Tab completion supported!): enable -> conf t -> int g0/0[.10] -> ip addr ... -> no sh (Ctrl+Z exits to #)\n' +
      '• OSPF & DHCP: router ospf 1 -> network ... area 0 | ip dhcp pool NAME -> network ...\n' +
      '• Simple/Complex PDU: Watch ARP, ICMP, DNS, HTTP & DHCP packets with full 7-layer OSI inspection!',
      win, 'Packet Tracer Help');
  }

  // Menu bar
  const mb = menuBar([
    {
      label: 'File', items: [
        { label: 'New Blank Topology', action: () => loadSample('blank') },
        {
          label: 'Sample Labs', sub: [
            { label: 'Router-on-a-Stick (VLANs + Router DHCP)', action: () => loadSample('vlan-roas') },
            { label: 'Basic LAN (DHCP + DNS + Web)', action: () => loadSample('basic-lan') },
            { label: 'Two Subnets (Static Routing)', action: () => loadSample('static-route') },
          ],
        },
        { sep: true },
        { label: 'Open from Documents\\PacketTracer...', action: openFromLabPc },
        { label: 'Save', kb: 'Ctrl+S', action: () => saveToLabPc(false) },
        { label: 'Save As...', action: () => saveToLabPc(true) },
        { sep: true },
        { label: 'Import Real .pkt / .pktlab from PC...', action: () => fileInp.click() },
        { label: 'Export .pktlab to Host PC...', action: exportJsonHost },
        { sep: true },
        { label: 'Exit', action: () => win.close() },
      ],
    },
    {
      label: 'Edit', items: () => [
        { label: 'Undo', kb: 'Ctrl+Z', disabled: !ui.undoStack.length, action: undo },
        { label: 'Redo', kb: 'Ctrl+Y', disabled: !ui.redoStack.length, action: redo },
        { sep: true },
        { label: 'Copy Selected', kb: 'Ctrl+C', disabled: !ui.selDevIds.size, action: copySelected },
        { label: 'Paste', kb: 'Ctrl+V', disabled: !ui.clipboard, action: pasteClipboard },
        { sep: true },
        { label: 'Select All', kb: 'Ctrl+A', action: selectAllDevices },
        { label: ui.selDevIds.size > 1 ? `Delete Selected (${ui.selDevIds.size} devices)` : 'Delete Selected', kb: 'Del', disabled: !ui.selDevIds.size && !ui.selLinkId, action: deleteSelected },
        { sep: true },
        { label: 'Clear PDU History', action: () => { lab.pdus = []; renderPduTable(); } },
      ],
    },
    {
      label: 'View', items: () => [
        { label: 'Show Port Labels', check: ui.showPorts, action: () => { ui.showPorts = !ui.showPorts; tPorts.classList.toggle('on', ui.showPorts); renderCanvas(); } },
        { label: 'Show IP Labels', check: ui.showIps, action: () => { ui.showIps = !ui.showIps; tIps.classList.toggle('on', ui.showIps); renderCanvas(); } },
        { label: 'Show MAC Addresses', check: ui.showMacs, action: () => { ui.showMacs = !ui.showMacs; tMacs.classList.toggle('on', ui.showMacs); renderCanvas(); } },
        { sep: true },
        { label: 'Zoom In', action: () => setZoom(ui.zoom + 0.1) },
        { label: 'Zoom Out', action: () => setZoom(ui.zoom - 0.1) },
        { label: 'Reset Zoom (100%)', action: () => setZoom(1) },
      ],
    },
    {
      label: 'Help', items: [{ label: 'IOS & Simulator Guide', action: showCheatSheet }],
    },
  ]);

  // Toolbar
  const tb = h('div', { class: 'pt-toolbar' });
  const tSelect = h('button', { class: 'pt-tbtn on', title: 'Select / Box-select & Move devices (Space/Right-drag to pan)', onclick: () => setTool('select') }, '↖ Select');
  const tPan = h('button', { class: 'pt-tbtn', title: 'Pan canvas (or hold Space / Middle-drag / Right-drag)', onclick: () => setTool('pan') }, '✋ Pan');
  const tDel = h('button', { class: 'pt-tbtn', title: 'Delete device, cable or note', onclick: () => setTool('delete') }, '✕ Delete');
  const tPdu = h('button', { class: 'pt-tbtn', title: 'Simple PDU (ICMP Ping between two devices)', onclick: () => setTool('pdu') }, '✉ Simple PDU');
  const tCpdu = h('button', { class: 'pt-tbtn', title: 'Complex PDU (DNS / HTTP / DHCP / ICMP with L7 OSI)', onclick: () => setTool('cpdu') }, '📨 Complex PDU');
  const tCable = h('button', { class: 'pt-tbtn', title: 'Auto Connect Cable', onclick: () => { ui.cableType = 'auto'; setTool('cable'); } }, '⚡ Cable');
  const tNote = h('button', { class: 'pt-tbtn', title: 'Place Sticky Note on Canvas', onclick: () => setTool('note') }, '📝 Note');
  const tUndo = h('button', { class: 'pt-tbtn', title: 'Undo (Ctrl+Z)', onclick: () => undo() }, '↶');
  const tRedo = h('button', { class: 'pt-tbtn', title: 'Redo (Ctrl+Y)', onclick: () => redo() }, '↷');
  const tConv = h('button', { class: 'pt-tbtn', title: 'Fast Forward: Re-converge OSPF & Renew DHCP', onclick: fastForward }, '⏩ Fast Forward');
  const tMode = h('button', { class: 'pt-tbtn', title: 'Toggle Realtime / Simulation (step-by-step)', onclick: toggleSimMode }, '⏱ Realtime');
  const tSpeed = h('select', {
    class: 'pt-speed-sel', title: 'PDU Animation Speed',
    onchange: e => { ui.speed = parseFloat(e.target.value) || 1; },
  }, h('option', { value: '0.5' }, '0.5x Slow'), h('option', { value: '1', selected: true }, '1x Normal'), h('option', { value: '2' }, '2x Fast'));
  const tPorts = h('button', { class: 'pt-tbtn on', title: 'Toggle Port Labels', onclick: () => { ui.showPorts = !ui.showPorts; tPorts.classList.toggle('on', ui.showPorts); renderCanvas(); } }, 'Ports');
  const tIps = h('button', { class: 'pt-tbtn on', title: 'Toggle IP Labels', onclick: () => { ui.showIps = !ui.showIps; tIps.classList.toggle('on', ui.showIps); renderCanvas(); } }, 'IPs');
  const tMacs = h('button', { class: 'pt-tbtn', title: 'Toggle MAC Addresses', onclick: () => { ui.showMacs = !ui.showMacs; tMacs.classList.toggle('on', ui.showMacs); renderCanvas(); } }, 'MACs');
  const tFit = h('button', { class: 'pt-tbtn', title: 'Center topology in view', onclick: fitView }, 'Fit');
  const tZoomOut = h('button', { class: 'pt-tbtn', title: 'Zoom Out', onclick: () => setZoom(ui.zoom - 0.1) }, '−');
  const tZoomLbl = h('span', { class: 'small muted', style: { minWidth: '38px', textAlign: 'center' } }, '100%');
  const tZoomIn = h('button', { class: 'pt-tbtn', title: 'Zoom In', onclick: () => setZoom(ui.zoom + 0.1) }, '+');
  const tStatus = h('div', { class: 'pt-tstatus' }, 'Box-select to multi-select · Drag to move · Hover device for ports');
  tb.append(tSelect, tPan, tDel, tPdu, tCpdu, tCable, tNote, tUndo, tRedo, h('div', { class: 'pt-tsep' }), tConv, tMode, tSpeed, h('div', { class: 'pt-tsep' }), tPorts, tIps, tMacs, tFit, tZoomOut, tZoomLbl, tZoomIn, tStatus);

  // Canvas, Hover Card & Banner
  const banner = h('div', { class: 'pt-banner hidden' });
  const hoverTip = h('div', { class: 'pt-hover-tip hidden' });
  const stage = h('div', { class: 'pt-stage' });
  const canvasWrap = h('div', { class: 'pt-canvas-wrap', tabindex: 0 }, stage);
  const mainArea = h('div', { class: 'pt-main' }, banner, hoverTip, canvasWrap);

  // Bottom Dock (Palette + PDU Log) with draggable vertical & horizontal splitters
  const palCats = h('div', { class: 'pt-pal-cats' });
  const palItems = h('div', { class: 'pt-pal-items' });
  const palBox = h('div', { class: 'pt-pal' }, palCats, palItems);
  const palSplit = h('div', { class: 'pt-pal-split', title: 'Drag to resize palette / PDU panels (double-click to reset)' });
  const simBar = h('div', { class: 'pt-sim-bar hidden' });
  const pduBody = h('tbody');
  const pduPanel = h('div', { class: 'pt-pdu-panel' },
    h('div', { class: 'pt-pdu-hdr' }, h('span', null, 'PDU List (Click any row for OSI Layers & Headers)'),
      h('div', { class: 'row', style: { gap: '6px' } },
        h('button', {
          class: 'btn sm',
          title: 'Open logged PDUs or live capture in Wireshark',
          onclick: () => {
            const pkts = [];
            const seenTraces = new Set();
            for (const p of [...lab.pdus].reverse()) {
              if (p.trace && !seenTraces.has(p.trace)) {
                seenTraces.add(p.trace);
                pkts.push(...ptTraceToWsPackets(p.trace, p));
              }
            }
            if (pkts.length) {
              pkts.forEach((pk, idx) => { pk.no = idx + 1; pk.ts = Date.now() + idx * 4; });
              launchApp('wireshark', { packets: pkts, title: `${lab.name || 'Packet Tracer'} (${pkts.length} frames)` });
            } else {
              launchApp('wireshark');
            }
          },
        }, '🦈 Wireshark'),
        h('button', { class: 'btn sm', onclick: () => { flushSimCli(true); lab.pdus = []; ui.simState = null; ui.animToken++; ui.animPkts = []; renderAnimLayer(); renderSimBar(); renderPduTable(); } }, 'Clear'))),
    simBar,
    h('div', { class: 'pt-pdu-tbl-wrap' },
      h('table', { class: 'pt-pdu-tbl' },
        h('thead', null, h('tr', null, h('th', null, 'Status'), h('th', null, 'Source'), h('th', null, 'Destination'), h('th', null, 'Type'), h('th', null, 'Hops'), h('th', null, 'Details'), h('th', null, 'Inspect'))),
        pduBody)));
  const dockSplit = h('div', { class: 'pt-dock-split', title: 'Drag to resize bottom dock height (double-click to reset)' });
  const dock = h('div', { class: 'pt-dock' }, palBox, palSplit, pduPanel);
  const ptApp = h('div', { class: 'pt-app' }, fileInp, mb, tb, mainArea, dockSplit, dock);

  win.body.appendChild(ptApp);

  let ptActiveSplitClean = null;
  function ptBindSplit(barEl, onDrag, onReset) {
    barEl.addEventListener('mousedown', e => {
      e.preventDefault();
      const sx = e.clientX, sy = e.clientY;
      const startDockH = dock.getBoundingClientRect().height || parseInt(dock.style.height, 10) || 162;
      const startPalW = palBox.getBoundingClientRect().width || parseInt(palBox.style.width, 10) || 470;
      barEl.classList.add('drag');
      const move = ev => onDrag(ev.clientX - sx, ev.clientY - sy, startDockH, startPalW);
      const up = () => {
        barEl.classList.remove('drag');
        window.removeEventListener('mousemove', move);
        window.removeEventListener('mouseup', up);
        ptActiveSplitClean = null;
      };
      ptActiveSplitClean = up;
      window.addEventListener('mousemove', move);
      window.addEventListener('mouseup', up);
    });
    barEl.addEventListener('dblclick', () => onReset());
  }
  win.subs.push(() => { if (ptActiveSplitClean) ptActiveSplitClean(); });

  ptBindSplit(dockSplit, (_dx, dy, startDockH) => {
    const appH = ptApp.getBoundingClientRect().height || 620;
    const nextH = clamp(Math.round(startDockH - dy), 120, Math.max(130, appH - 150));
    dock.style.height = nextH + 'px';
  }, () => { dock.style.height = '162px'; });

  ptBindSplit(palSplit, (dx, _dy, _sH, startPalW) => {
    const dockW = dock.getBoundingClientRect().width || 960;
    const nextW = clamp(Math.round(startPalW + dx), 260, Math.max(270, dockW - 260));
    palBox.style.width = nextW + 'px';
  }, () => { palBox.style.width = '470px'; });

  function setZoom(z) {
    ui.zoom = clamp(Math.round(z * 10) / 10, 0.5, 1.5);
    stage.style.transform = `scale(${ui.zoom})`;
    tZoomLbl.textContent = Math.round(ui.zoom * 100) + '%';
  }

  function fitView() {
    if (!lab.devices.length) { canvasWrap.scrollLeft = 0; canvasWrap.scrollTop = 0; return; }
    const xs = lab.devices.map(d => d.x), ys = lab.devices.map(d => d.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const cx = ((minX + maxX) / 2) * ui.zoom;
    const cy = ((minY + maxY) / 2) * ui.zoom;
    canvasWrap.scrollLeft = Math.max(0, Math.round(cx - (canvasWrap.clientWidth || 600) / 2));
    canvasWrap.scrollTop = Math.max(0, Math.round(cy - (canvasWrap.clientHeight || 400) / 2));
  }

  function toggleSimMode() {
    ui.simMode = !ui.simMode;
    tMode.classList.toggle('on', ui.simMode);
    tMode.textContent = ui.simMode ? '⏸ Simulation' : '⏱ Realtime';
    if (!ui.simMode) {
      flushSimCli(false);
      if (ui.simState) ui.simState.playing = false;
      ui.simState = null;
      ui.animToken++;
      ui.animPkts = [];
      renderAnimLayer();
      if (ui.pduInspectWin && !ui.pduInspectWin.closed && ui.pduInspectWin.__refresh) ui.pduInspectWin.__refresh();
    } else if (!ui.simState && lab.pdus.length && lab.pdus[0].trace) {
      startSimulationForPdu(lab.pdus[0]);
    }
    renderSimBar();
  }

  function setBanner(txt) {
    clear(banner);
    if (!txt) { banner.classList.add('hidden'); return; }
    banner.classList.remove('hidden');
    banner.append(h('span', null, txt), h('button', { class: 'btn sm', onclick: () => { ui.cableSrc = null; ui.cablePos = null; ui.pduSrcId = null; setTool('select'); } }, 'Cancel'));
  }

  function setTool(t) {
    ui.tool = t;
    if (t !== 'cable') { ui.cableSrc = null; ui.cablePos = null; }
    if (t !== 'pdu') ui.pduSrcId = null;
    tSelect.classList.toggle('on', t === 'select');
    tPan.classList.toggle('on', t === 'pan');
    tDel.classList.toggle('on', t === 'delete');
    tPdu.classList.toggle('on', t === 'pdu');
    tCpdu.classList.toggle('on', t === 'cpdu');
    tCable.classList.toggle('on', t === 'cable');
    tNote.classList.toggle('on', t === 'note');
    canvasWrap.className = 'pt-canvas-wrap' + (t !== 'select' ? ' tool-' + t : '') + (ui.spacePan ? ' tool-pan' : '');
    if (t === 'place') setBanner(`Click on canvas to place: ${ui.placeModel}`);
    else if (t === 'pan') setBanner('Pan mode: Drag anywhere to scroll canvas');
    else if (t === 'note') setBanner('Note mode: Click anywhere on canvas to place a label');
    else if (t === 'cable') setBanner(`Cable (${ui.cableType}): Click source device`);
    else if (t === 'pdu') setBanner('Simple PDU: Click source device');
    else if (t === 'cpdu') setBanner('Complex PDU: Click source device to configure protocol (DNS/HTTP/DHCP/ICMP)');
    else if (t === 'delete') setBanner('Delete mode: Click a device, cable or note to remove it');
    else setBanner('');
    renderPalette();
    renderCanvas();
  }

  function fastForward() {
    ptRecompute(lab);
    for (const d of lab.devices) if ((d.kind === 'pc' || d.kind === 'laptop') && d.dhcp) ptDhcpRequest(lab, d);
    renderCanvas();
    refreshOpenDialogs();
    tStatus.textContent = 'OSPF/RIP converged & DHCP leases refreshed.';
  }

  function snapshotLab() {
    return ptSerializeLab(lab, { keepArp: true });
  }
  function pushUndo() {
    ui.undoStack.push(snapshotLab());
    if (ui.undoStack.length > 35) ui.undoStack.shift();
    ui.redoStack = [];
  }
  function undo() {
    if (!ui.undoStack.length) return false;
    ui.redoStack.push(snapshotLab());
    closeAllDeviceDialogs();
    const prevPdus = lab.pdus;
    lab = ptDeserializeLab(ui.undoStack.pop(), { keepArp: true });
    lab.pdus = prevPdus;
    ui.selDevIds.clear(); ui.selLinkId = null; ui.cableSrc = null; ui.cablePos = null;
    renderAll();
    tStatus.textContent = 'Undo applied.';
    return true;
  }
  function redo() {
    if (!ui.redoStack.length) return false;
    ui.undoStack.push(snapshotLab());
    closeAllDeviceDialogs();
    const prevPdus = lab.pdus;
    lab = ptDeserializeLab(ui.redoStack.pop(), { keepArp: true });
    lab.pdus = prevPdus;
    ui.selDevIds.clear(); ui.selLinkId = null; ui.cableSrc = null; ui.cablePos = null;
    renderAll();
    tStatus.textContent = 'Redo applied.';
    return true;
  }
  function copySelected() {
    const devs = lab.devices.filter(d => ui.selDevIds.has(d.id));
    if (!devs.length) return false;
    const idSet = new Set(devs.map(d => d.id));
    ui.clipboard = {
      devices: devs.map(d => {
        const c = clone(d);
        delete c._rt; delete c._ospfNeighbors; delete c._ospfRoutes; delete c._ripRoutes; delete c._ospfRid;
        return c;
      }),
      links: lab.links.filter(l => idSet.has(l.a) && idSet.has(l.b)).map(l => clone(l)),
    };
    tStatus.textContent = `Copied ${devs.length} device(s). Press Ctrl+V to paste.`;
    return true;
  }
  function pasteClipboard() {
    if (!ui.clipboard || !ui.clipboard.devices.length) return [];
    pushUndo();
    const idMap = new Map();
    const pastedIds = [];
    for (const src of ui.clipboard.devices) {
      const c = clone(src);
      const oldId = c.id;
      c.id = 'd' + (++lab.seq);
      let idx = 1;
      const base = src.name.replace(/-Copy(\d*)$/, '');
      let nm = `${base}-Copy`;
      while (lab.devices.some(d => lc(d.name) === lc(nm))) nm = `${base}-Copy${++idx}`;
      c.name = nm;
      c.hostname = (src.kind === 'router' || src.kind === 'switch') ? nm : nm;
      c.x = clamp(c.x + 55, 45, 2340);
      c.y = clamp(c.y + 55, 45, 1540);
      // Randomize MACs cleanly so pasted clone does not collide on switches
      for (const p of Object.values(c.ports || {})) p.mac = ptRandMac();
      lab.devices.push(c);
      idMap.set(oldId, c.id);
      pastedIds.push(c.id);
    }
    for (const lk of ui.clipboard.links) {
      const a = idMap.get(lk.a), b = idMap.get(lk.b);
      if (a && b) lab.links.push({ id: 'l' + (++lab.seq), a, pa: lk.pa, b, pb: lk.pb, cable: lk.cable });
    }
    ptRecompute(lab);
    ui.selDevIds = new Set(pastedIds);
    ui.selLinkId = null;
    renderAll();
    tStatus.textContent = `Pasted ${pastedIds.length} device(s).`;
    return pastedIds;
  }

  function paintSelection() {
    for (const el of $$('.pt-dev', stage)) {
      el.classList.toggle('sel', ui.selDevIds.has(el.dataset.devId));
    }
  }
  function selectAllDevices() {
    ui.selDevIds = new Set(lab.devices.map(d => d.id));
    ui.selLinkId = null;
    paintSelection();
    tStatus.textContent = ui.selDevIds.size ? `Selected all ${ui.selDevIds.size} device(s)` : 'No devices on canvas';
  }
  function deleteDevices(ids) {
    const idSet = new Set(ids);
    if (!idSet.size) return;
    pushUndo();
    for (const id of idSet) {
      const dw = ui.dialogs.get(id);
      if (dw && !dw.closed) dw.close();
      ui.dialogs.delete(id);
      ui.selDevIds.delete(id);
    }
    lab.devices = lab.devices.filter(d => !idSet.has(d.id));
    lab.links = lab.links.filter(l => !idSet.has(l.a) && !idSet.has(l.b));
    ptRecompute(lab);
    renderAll();
  }
  function deleteSelected() {
    if (ui.selDevIds.size) deleteDevices([...ui.selDevIds]);
    else if (ui.selLinkId) deleteLink(ui.selLinkId);
  }
  function deleteDevice(id) { deleteDevices([id]); }
  function deleteLink(id) {
    pushUndo();
    lab.links = lab.links.filter(l => l.id !== id);
    if (ui.selLinkId === id) ui.selLinkId = null;
    ptRecompute(lab);
    renderAll();
  }
  function deleteNote(id) {
    pushUndo();
    lab.notes = (lab.notes || []).filter(n => n.id !== id);
    renderCanvas();
  }

  // Palette
  function renderPalette() {
    clear(palCats);
    for (const [k, lbl] of [['net', 'Network Devices'], ['end', 'End Devices'], ['conn', 'Connections']]) {
      palCats.appendChild(h('button', { class: 'pt-pal-cat' + (ui.palCat === k ? ' on' : ''), onclick: () => { ui.palCat = k; renderPalette(); } }, lbl));
    }
    clear(palItems);
    if (ui.palCat === 'net' || ui.palCat === 'end') {
      const list = ui.palCat === 'net' ? ['2911', 'ISR4331', '1941', '2960-24TT'] : ['PC-PT', 'Laptop-PT', 'Server-PT'];
      for (const mk of list) {
        const tm = PT_MODELS[mk];
        const card = h('div', {
          class: 'pt-pal-card' + (ui.tool === 'place' && ui.placeModel === mk ? ' on' : ''),
          title: tm.desc,
          onclick: () => { ui.placeModel = mk; setTool('place'); },
        }, h('small', null, tm.kind.toUpperCase()), h('span', null, tm.label));
        const pic = document.createElement('div');
        pic.innerHTML = ptDeviceSvg(tm.kind);
        card.insertBefore(pic.firstChild, card.children[1]);
        palItems.appendChild(card);
      }
    } else {
      const cables = [
        ['auto', 'Auto', 'Smart'],
        ['straight', 'Straight', 'Copper'],
        ['cross', 'Cross-Over', 'Copper'],
        ['serial', 'Serial DCE', 'WAN'],
        ['console', 'Console', 'Rollover'],
      ];
      for (const [ck, nm, sub] of cables) {
        const stroke = ck === 'serial' ? '#dc2626' : ck === 'console' ? '#0284c7' : ck === 'auto' ? '#f59e0b' : '#16a34a';
        const dash = ck === 'cross' || ck === 'console' ? 'stroke-dasharray="4 3"' : '';
        const card = h('div', {
          class: 'pt-pal-card' + (ui.tool === 'cable' && ui.cableType === ck ? ' on' : ''),
          onclick: () => { ui.cableType = ck; setTool('cable'); },
        });
        card.innerHTML = `<svg viewBox="0 0 36 28"><line x1="4" y1="22" x2="32" y2="6" stroke="${stroke}" stroke-width="3" ${dash} stroke-linecap="round"/></svg><span>${nm}</span><small>${sub}</small>`;
        palItems.appendChild(card);
      }
    }
  }

  // Canvas coordinates helper
  function clientToStage(cx, cy) {
    const r = stage.getBoundingClientRect();
    const s = uiScale() * ui.zoom;
    return { x: (cx - r.left) / s, y: (cy - r.top) / s };
  }

  // Cable Connection Helper
  function pickPortForCable(dev, cableType, clientX, clientY, cb) {
    const freePorts = Object.values(dev.ports).filter(p => {
      if (ptFindLinkByPort(lab, dev.id, p.name)) return false;
      if (cableType === 'console') return /^(Console|RS-232)$/i.test(p.name);
      if (cableType === 'serial') return /^Serial/i.test(p.name);
      if (cableType === 'straight' || cableType === 'cross') return !/^(Serial|Console|RS-232)$/i.test(p.name);
      return !/^(Console|RS-232)$/i.test(p.name);
    });
    if (!freePorts.length) return errBox(`No free compatible ports available on ${dev.name}.`, win, 'Packet Tracer');
    if (cableType === 'auto') {
      const pref = freePorts.find(p => !/^Serial/i.test(p.name)) || freePorts[0];
      return cb(pref.name);
    }
    if (cableType === 'console' && freePorts.length === 1) return cb(freePorts[0].name);
    contextMenu(clientX, clientY, freePorts.map(p => ({ label: p.name, action: () => cb(p.name) })));
  }

  function handleCableClick(dev, e) {
    if (!ui.cableSrc) {
      pickPortForCable(dev, ui.cableType, e.clientX, e.clientY, pn => {
        ui.cableSrc = { devId: dev.id, portName: pn };
        ui.cablePos = clientToStage(e.clientX, e.clientY);
        setBanner(`Cable (${ui.cableType}): ${dev.name} [${ptShortPort(pn)}] -> Click destination device`);
        renderCanvas();
      });
    } else {
      if (ui.cableSrc.devId === dev.id) {
        ui.cableSrc = null;
        ui.cablePos = null;
        setBanner('Cable cancelled. Click source device');
        renderCanvas();
        return;
      }
      const srcDev = lab.devices.find(d => d.id === ui.cableSrc.devId);
      const srcPort = ui.cableSrc.portName;
      pickPortForCable(dev, ui.cableType, e.clientX, e.clientY, dstPort => {
        if (ui.cableType === 'console') {
          const validConsole = (/^RS-232$/i.test(srcPort) && /^Console$/i.test(dstPort)) || (/^Console$/i.test(srcPort) && /^RS-232$/i.test(dstPort));
          if (!validConsole) {
            ui.cableSrc = null; ui.cablePos = null; renderCanvas();
            return errBox('Console cable must connect a PC/Laptop RS-232 port to a Router/Switch Console port.', win, 'Packet Tracer');
          }
        }
        let actualCable = ui.cableType;
        if (actualCable === 'auto') {
          const srcSerial = /^Serial/i.test(srcPort), dstSerial = /^Serial/i.test(dstPort);
          if (srcSerial !== dstSerial) {
            ui.cableSrc = null; ui.cablePos = null; renderCanvas();
            return errBox('Cannot mix Serial and Ethernet ports with auto-connect.', win, 'Packet Tracer');
          }
          if (srcSerial || dstSerial) actualCable = 'serial';
          else actualCable = srcDev.kind === dev.kind ? 'cross' : 'straight';
        }
        pushUndo();
        ptConnect(lab, srcDev, srcPort, dev, dstPort, actualCable);
        ui.cableSrc = null;
        ui.cablePos = null;
        ptRecompute(lab);
        setBanner(`Connected ${srcDev.name} [${ptShortPort(srcPort)}] <-> ${dev.name} [${ptShortPort(dstPort)}]. Click next source or Cancel.`);
        renderCanvas();
        refreshOpenDialogs();
      });
    }
  }

  // Complex PDU Dialog (DNS / HTTP / DHCP / ICMP)
  async function openComplexPduDialog(srcDev) {
    const protoList = [['ICMP', 'ICMP (Ping)'], ['DNS', 'DNS (UDP :53)'], ['HTTP', 'HTTP (TCP :80)'], ['DHCP', 'DHCP (UDP :67/68)']];
    const targetOpts = lab.devices.filter(d => d.id !== srcDev.id).map(d => {
      const ip = ptPrimaryIp(d);
      return ip ? `${ip} (${d.name})` : d.name;
    });
    const res = await dialogWin({
      title: `Create Complex PDU — Source: ${srcDev.name}`, parent: win, w: 430, h: 270,
      build(dw, done) {
        const pSel = selectEl(protoList, 'ICMP');
        const tInp = h('input', { value: targetOpts[0] ? targetOpts[0].split(' ')[0] : 'dhcp11.lan', placeholder: 'Target IP or hostname (e.g. dhcp11.lan)' });
        const qSel = h('select', {
          onchange: () => { if (qSel.value) tInp.value = qSel.value; },
        }, h('option', { value: '' }, '-- Pick device --'), lab.devices.filter(d => d.id !== srcDev.id).map(d => {
          const ip = ptPrimaryIp(d);
          return h('option', { value: ip || d.name }, `${d.name}${ip ? ' (' + ip + ')' : ''}`);
        }));
        dw.body.appendChild(h('div', { class: 'dlg', style: { padding: '12px', gap: '10px' } },
          h('div', { class: 'pt-form-grid' },
            h('label', null, 'Protocol'), pSel,
            h('label', null, 'Destination'), tInp,
            h('label', null, 'Quick Target'), qSel),
          h('div', { class: 'small muted' }, 'DNS uses configured DNS server & hostname; DHCP requests a lease from DHCP Server/Router.'),
          h('div', { style: { flex: 1 } }),
          h('div', { class: 'btns' },
            h('button', { class: 'btn primary', onclick: () => done({ proto: pSel.value, target: tInp.value.trim() }) }, 'Create PDU'),
            h('button', { class: 'btn', onclick: () => done(null) }, 'Cancel'))));
      },
    });
    if (!res) return;
    const pduRec = ptTraceComplexPdu(lab, srcDev.id, res.proto, res.target);
    if (pduRec.trace) ptEmitCapture(pduRec.trace, pduRec);
    if (ui.simMode && pduRec.trace && pduRec.trace.osiEvents && pduRec.trace.osiEvents.length) {
      renderAll();
      startSimulationForPdu(pduRec);
    } else {
      pushPduRows(ptBuildPacketRows(pduRec));
      renderAll();
      if (pduRec.trace) animatePacketTrace(pduRec.trace, pduRec);
    }
    setTool('select');
  }

  // Simple PDU Send & Hop Animation + Simulation Stepping + OSI Inspector
  function handlePduClick(dev) {
    if (!ui.pduSrcId) {
      ui.pduSrcId = dev.id;
      setBanner(`Simple PDU: Source = ${dev.name}. Click destination device.`);
      renderCanvas();
      return;
    }
    const srcDev = lab.devices.find(d => d.id === ui.pduSrcId);
    ui.pduSrcId = null;
    if (!srcDev) { setTool('select'); return; }
    const dstIp = ptPrimaryIp(dev);
    if (!dstIp) {
      pushPduRows([{ ok: false, pending: false, src: srcDev.name, dst: dev.name, type: 'Request ICMP', baseType: 'ICMP', hops: 0, msg: `${dev.name} has no IP address`, trace: null }]);
      renderPduTable();
      setBanner('Simple PDU: Click source device');
      renderCanvas();
      return;
    }
    const res = ptTracePacket(lab, srcDev.id, dstIp);
    const pduRec = {
      ok: res.ok, src: srcDev.name, dst: `${dev.name} (${dstIp})`, type: 'ICMP', baseType: 'ICMP',
      hops: res.hops.length, msg: res.ok ? `Reply in ${res.rtt} ms` : res.reason, trace: res, srcDevId: srcDev.id, dstIp,
    };
    ptEmitCapture(res, pduRec);
    if (ui.simMode && res.osiEvents && res.osiEvents.length) {
      startSimulationForPdu(pduRec);
    } else {
      pushPduRows(ptBuildPacketRows(pduRec));
      renderPduTable();
      animatePacketTrace(res, pduRec);
    }
    setBanner('Simple PDU: Click source device');
    renderCanvas();
  }

  function pktLabelFor(ev, pduRec) {
    return String((ev && ev.protocol) || (pduRec && (pduRec.baseType || pduRec.type)) || 'ICMP')
      .replace(/^(Request|Response)\s+/i, '')
      .toUpperCase();
  }

  function ptBuildPacketRows(pduRec) {
    const tr = pduRec && pduRec.trace;
    const evs = (tr && tr.osiEvents) || [];
    const baseProto = String((pduRec && (pduRec.baseType || pduRec.type)) || 'ICMP').replace(/^(Request|Response)\s+/i, '').toUpperCase();
    if (!evs.length) {
      const typ = /^(Request|Response)\s+/i.test(pduRec.type || '') ? pduRec.type : `Request ${baseProto}`;
      return [{ ...pduRec, type: typ, baseType: baseProto, pending: false, parentPdu: pduRec, startEvIdx: 0, endEvIdx: 0 }];
    }
    const groupMap = new Map();
    for (const ev of evs) {
      const key = ev._pktId != null ? `id:${ev._pktId}` : `ph:${ev.protocol || ''}|${ev.phase || ''}`;
      if (!groupMap.has(key)) groupMap.set(key, []);
      groupMap.get(key).push(ev);
    }
    const groups = [...groupMap.values()];
    return groups.map(grp => {
      const firstEv = grp[0];
      const lastEv = grp[grp.length - 1];
      const proto = String(firstEv.protocol || baseProto).replace(/^(Request|Response)\s+/i, '').toUpperCase();
      const dir = firstEv.direction || (/Reply|Response|200 OK|Offer|Ack/i.test(firstEv.phase || '') ? 'Response' : 'Request');
      const type = `${dir} ${proto}`;
      const src = firstEv.devName || pduRec.src;
      const dst = (proto === 'ARP' && dir === 'Request')
        ? `Broadcast (${firstEv.dstIp || ''})`
        : (lastEv.devId && lastEv.devId !== firstEv.devId
          ? `${lastEv.devName}${firstEv.dstIp ? ` (${firstEv.dstIp})` : ''}`
          : (firstEv.dstIp || pduRec.dst));
      const msg = lastEv.dropped
        ? (lastEv.dropReason || pduRec.msg || 'Dropped')
        : (firstEv.appSummary
          || (dir === 'Response' && proto === 'ICMP' ? `Reply in ${tr.rtt || 1} ms` : firstEv.phase));
      return {
        ok: !lastEv.dropped,
        pending: false,
        src,
        dst,
        type,
        baseType: proto,
        hops: Math.max(0, grp.length - 1),
        msg,
        trace: tr,
        parentPdu: pduRec,
        startEvIdx: firstEv.idx,
        endEvIdx: lastEv.idx,
        srcDevId: firstEv.devId || pduRec.srcDevId,
        dstIp: firstEv.dstIp || pduRec.dstIp,
      };
    });
  }

  function pushPduRows(rows) {
    for (const r of (rows || [])) lab.pdus.unshift(r);
    if (lab.pdus.length > 100) lab.pdus.length = 100;
  }

  function syncSimPduRows(curIdx, flushAll) {
    const st = ui.simState;
    if (!st || !st.simPktRows) return;
    let changed = false;
    for (const r of st.simPktRows) {
      if (flushAll || curIdx >= r.startEvIdx) {
        if (!r._added) {
          r._added = true;
          r.pending = !flushAll && curIdx < r.endEvIdx;
          lab.pdus.unshift(r);
          if (lab.pdus.length > 100) lab.pdus.length = 100;
          changed = true;
        } else if (r.pending && (flushAll || curIdx >= r.endEvIdx)) {
          r.pending = false;
          changed = true;
        }
      }
    }
    if (changed) renderPduTable();
  }

  function flushSimCli(aborted) {
    const st = ui.simState;
    if (!st) return;
    if (st.simPktRows) {
      if (!aborted) syncSimPduRows(Infinity, true);
      else {
        let ch = false;
        for (const r of st.simPktRows) if (r._added && r.pending) { r.pending = false; ch = true; }
        if (ch) renderPduTable();
      }
    }
    if (st.simHooks && !st.simHooks.finished) {
      st.simHooks.finished = true;
      if (typeof st.simHooks.onFlush === 'function') st.simHooks.onFlush(!!aborted);
    }
  }

  function dispatchTrafficPdu(srcDev, target, trace, opts = {}) {
    if (!srcDev || !trace) return false;
    const type = opts.type || 'ICMP';
    const dstIp = opts.dstIp || trace.dstIp || (isIp(target) ? target : (trace.osiEvents && trace.osiEvents[0] && trace.osiEvents[0].dstIp) || target || '');
    const dstDev = trace.targetDev || (dstIp ? lab.devices.find(d => ptPrimaryIp(d) === dstIp
      || Object.values(d.ports || {}).some(p => p.ip === dstIp)
      || Object.values(d.subifs || {}).some(s => s.ip === dstIp)
      || Object.values(d.loopbacks || {}).some(l => l.ip === dstIp)) : null);
    const dstLabel = opts.dstLabel || (dstDev ? `${dstDev.name} (${dstIp})` : (target && target !== dstIp ? `${target} (${dstIp})` : (dstIp || target || 'Unknown')));
    const pduRec = {
      ok: !!trace.ok,
      src: srcDev.name,
      dst: dstLabel,
      type,
      baseType: type,
      hops: (trace.hops || []).length,
      msg: trace.ok ? (opts.okMsg || `Reply in ${trace.rtt} ms`) : (trace.reason || 'Failed'),
      trace,
      srcDevId: srcDev.id,
      dstIp,
    };
    if (!opts.skipEmit) ptEmitCapture(trace, pduRec);
    if (ui.simMode) {
      if (opts.mode === 'ios-ping' && ui.activeCliSink) {
        const sink = ui.activeCliSink;
        const count = opts.count || 5;
        const simTrace = ptRepeatTraceForPing(trace, count);
        const baseLen = (trace.osiEvents || []).length || 1;
        pduRec.trace = simTrace;
        let sent = 0, recv = 0, bangLine = null;
        const emitRound = () => {
          if (!bangLine) bangLine = sink.createInlineLine();
          bangLine.append(trace.ok ? '!' : '.');
          sent++;
          if (trace.ok) recv++;
        };
        const finish = aborted => {
          if (!aborted) { while (sent < count) emitRound(); }
          const used = Math.max(sent, 1);
          if (recv > 0) {
            sink.print(`Success rate is ${Math.round((recv / used) * 100)} percent (${recv}/${used}), round-trip min/avg/max = ${trace.rtt}/${trace.rtt + 1}/${trace.rtt + 3} ms`);
          } else {
            sink.print(`Success rate is 0 percent (0/${sent || count})  [${aborted ? 'Aborted' : trace.reason}]`);
          }
          sink.updatePrompt();
        };
        const simHooks = {
          onStep(k, ev, total) {
            if (baseLen === 1) {
              const targetSent = k >= total - 1 ? count : k;
              while (sent < targetSent) emitRound();
            } else if (ev && ev._roundEnd) {
              while (sent <= ev._round) emitRound();
            }
            if (sent >= count || k >= total - 1) {
              if (ui.simState && ui.simState.simHooks) ui.simState.simHooks.finished = true;
              finish(false);
            }
          },
          onFlush(aborted) { finish(aborted); },
        };
        startSimulationForPdu(pduRec, simHooks);
        tStatus.textContent = `Simulation ready: ${srcDev.name} → ${dstLabel} (${type}) — click Step ▶ or ▶ Play.`;
        return 'deferred';
      }
      if (opts.mode === 'ios-traceroute' && ui.activeCliSink) {
        const sink = ui.activeCliSink;
        const hops = trace.hops || [];
        let hopPrinted = 0;
        const finish = aborted => {
          if (!aborted) {
            while (hopPrinted < hops.length) {
              const hh = hops[hopPrinted++];
              sink.print(`  ${hopPrinted}  ${hh.ip}  ${hh.ms} msec  ${hh.ms} msec  ${hh.ms + 1} msec`);
            }
            if (!hops.length && trace.ok) sink.print(`  1  ${dstIp}  1 msec  1 msec  1 msec`);
            if (!trace.ok) sink.print(`  ${hops.length + 1}  *  *  * (${trace.reason})`);
          }
          sink.updatePrompt();
        };
        const simHooks = {
          onStep(k, ev, total) {
            while (hopPrinted < hops.length && ev && ev.devId === hops[hopPrinted].dev.id) {
              const hh = hops[hopPrinted++];
              sink.print(`  ${hopPrinted}  ${hh.ip}  ${hh.ms} msec  ${hh.ms} msec  ${hh.ms + 1} msec`);
            }
            if (k >= total - 1) {
              if (ui.simState && ui.simState.simHooks) ui.simState.simHooks.finished = true;
              finish(false);
            }
          },
          onFlush(aborted) { finish(aborted); },
        };
        startSimulationForPdu(pduRec, simHooks);
        tStatus.textContent = `Simulation ready: ${srcDev.name} → ${dstLabel} (${type}) — click Step ▶ or ▶ Play.`;
        return 'deferred';
      }
      if (opts.simTrace) pduRec.trace = opts.simTrace;
      startSimulationForPdu(pduRec, opts.simHooks);
      tStatus.textContent = `Simulation ready: ${srcDev.name} → ${dstLabel} (${type}) — click Step ▶ or ▶ Play.`;
      return true;
    }
    pushPduRows(ptBuildPacketRows(pduRec));
    renderPduTable();
    animatePacketTrace(trace, pduRec);
    return false;
  }

  function startSimulationForPdu(pduRec, simHooks, opts = {}) {
    if (!pduRec || !pduRec.trace || !pduRec.trace.osiEvents || !pduRec.trace.osiEvents.length) return;
    flushSimCli(true);
    ui.animToken++;
    const simPktRows = opts.skipLogRows ? null : ptBuildPacketRows(pduRec);
    ui.simState = {
      pduRec,
      stepIdx: 0,
      playing: false,
      stepping: false,
      inFlight: null,
      maxStepIdx: 0,
      simPktRows,
      simHooks: simHooks ? { ...simHooks, finished: false } : null,
    };
    if (simPktRows) syncSimPduRows(0, false);
    placeSimPacketAt(0, false);
    renderSimBar();
  }

  function placeSimPacketAt(idx, fromStep) {
    if (!ui.simState) return;
    const evs = ui.simState.pduRec.trace.osiEvents;
    idx = clamp(idx, 0, evs.length - 1);
    ui.simState.stepIdx = idx;
    ui.simState.inFlight = null;
    ui.simState.stepping = false;
    const ev = evs[idx];
    const lbl = pktLabelFor(ev, ui.simState.pduRec);
    const isRep = ev.direction === 'Response' || /Reply|Response|200 OK|Offer|Ack/i.test(ev.phase || '');
    const d = lab.devices.find(x => x.id === ev.devId);
    if (d) {
      const pkts = [{
        x: d.x, y: d.y - 18,
        anchorDevId: d.id, offsetY: -18,
        phase: lbl,
        proto: lbl,
        ok: ev.dropped ? false : (isRep ? 'reply' : true),
        dropped: !!ev.dropped,
        pduRec: ui.simState.pduRec,
        evIdx: idx,
      }];
      if (ev.broadcastDrops && ev.broadcastDrops.length) {
        for (const bdInfo of ev.broadcastDrops) {
          const bd = lab.devices.find(x => x.id === bdInfo.devId);
          if (bd) {
            pkts.push({
              x: bd.x, y: bd.y - 18,
              anchorDevId: bd.id, offsetY: -18,
              phase: lbl,
              proto: lbl,
              ok: false,
              dropped: true,
              pduRec: ui.simState.pduRec,
              evIdx: idx,
            });
          }
        }
      }
      ui.animPkts = pkts;
      renderAnimLayer();
    }
    syncSimPduRows(idx, false);
    const prevMax = ui.simState.maxStepIdx || 0;
    if (fromStep && idx > prevMax) ui.simState.maxStepIdx = idx;
    if (fromStep && ui.simState.simHooks && !ui.simState.simHooks.finished && idx > prevMax) {
      const hooks = ui.simState.simHooks;
      if (typeof hooks.onStep === 'function') {
        for (let k = prevMax + 1; k <= idx; k++) {
          if (hooks.finished) break;
          hooks.onStep(k, evs[k], evs.length);
        }
      }
    }
    renderSimBar();
    if (ui.pduInspectWin && !ui.pduInspectWin.closed && ui.pduInspectWin.__setIdx && ui.pduInspectWin.__pdu === ui.simState.pduRec) {
      ui.pduInspectWin.__setIdx(idx);
    }
  }

  async function simStep(delta) {
    if (!ui.simState) return;
    const st = ui.simState;
    const evs = st.pduRec.trace.osiEvents;
    if (delta < 0) {
      const wasInFlight = !!st.inFlight;
      st.inFlight = null;
      st.stepping = false;
      ui.animToken++;
      const prevIdx = wasInFlight ? st.stepIdx : clamp(st.stepIdx + delta, 0, evs.length - 1);
      if (wasInFlight || prevIdx !== st.stepIdx) placeSimPacketAt(prevIdx, false);
      return;
    }
    if (st.stepping) return;
    const resume = st.inFlight && st.inFlight.fromIdx === st.stepIdx;
    const nextIdx = resume ? st.inFlight.toIdx : clamp(st.stepIdx + delta, 0, evs.length - 1);
    if (nextIdx === st.stepIdx) return;

    const curEv = evs[st.stepIdx];
    const nextEv = evs[nextIdx];
    let pkts = null;
    let startFrame = 0;
    if (resume) {
      pkts = st.inFlight.pkts;
      startFrame = Math.min(18, (st.inFlight.frame || 0) + 1);
    } else {
      const a = lab.devices.find(d => d.id === curEv.devId);
      const b = lab.devices.find(d => d.id === nextEv.devId);
      const samePacket = curEv._pktId != null && curEv._pktId === nextEv._pktId;
      const lbl = pktLabelFor(curEv, st.pduRec);
      const isRep = curEv.direction === 'Response' || /Reply|Response|200 OK|Offer|Ack/i.test(curEv.phase || '');
      if (samePacket && curEv.broadcastTargets && curEv.broadcastTargets.length > 1) {
        pkts = [];
        for (const bt of curEv.broadcastTargets) {
          const fa = lab.devices.find(d => d.id === bt.fromDevId);
          const fb = lab.devices.find(d => d.id === bt.toDevId);
          if (fa && fb) {
            pkts.push({
              x: fa.x, y: fa.y, fromDevId: fa.id, toDevId: fb.id, progress: 0,
              phase: lbl, proto: lbl, ok: isRep ? 'reply' : true, dropped: false, pduRec: st.pduRec, evIdx: st.stepIdx,
            });
          }
        }
      } else {
        const directLink = a && b && a !== b && lab.links.some(l => (l.a === a.id && l.b === b.id) || (l.a === b.id && l.b === a.id));
        if (samePacket && directLink) {
          pkts = [{
            x: a.x, y: a.y, fromDevId: a.id, toDevId: b.id, progress: 0,
            phase: lbl, proto: lbl, ok: isRep ? 'reply' : true, dropped: false, pduRec: st.pduRec, evIdx: st.stepIdx,
          }];
        }
      }
    }

    if (pkts && pkts.length) {
      const tok = ++ui.animToken;
      st.stepping = true;
      st.inFlight = { fromIdx: st.stepIdx, toIdx: nextIdx, frame: startFrame, totalFrames: 18, pkts };
      const stepMs = Math.max(10, Math.round(48 / ui.speed));
      for (let f = startFrame; f <= 18; f++) {
        if (win.closed || tok !== ui.animToken || ui.simState !== st) {
          st.stepping = false;
          return;
        }
        st.inFlight.frame = f;
        for (const pkt of pkts) {
          pkt.progress = f / 18;
          const fa = lab.devices.find(d => d.id === pkt.fromDevId);
          const fb = lab.devices.find(d => d.id === pkt.toDevId);
          if (fa && fb) {
            pkt.x = fa.x + (fb.x - fa.x) * pkt.progress;
            pkt.y = fa.y + (fb.y - fa.y) * pkt.progress;
          }
        }
        ui.animPkts = pkts;
        renderAnimLayer();
        await sleep(stepMs);
      }
      if (win.closed || tok !== ui.animToken || ui.simState !== st) {
        st.stepping = false;
        return;
      }
      st.inFlight = null;
      st.stepping = false;
    }
    placeSimPacketAt(nextIdx, true);
  }

  async function simPlayToggle() {
    if (!ui.simState) return;
    const st = ui.simState;
    if (st.playing) {
      st.playing = false;
      st.stepping = false;
      ui.animToken++;
      renderSimBar();
      return;
    }
    st.playing = true;
    renderSimBar();
    const evs = st.pduRec.trace.osiEvents;
    while (ui.simState === st && st.playing && !win.closed && (st.inFlight || st.stepIdx < evs.length - 1)) {
      await simStep(1);
      if (ui.simState !== st || !st.playing || win.closed) break;
      await sleep(Math.round(700 / ui.speed));
    }
    if (ui.simState === st) { st.playing = false; renderSimBar(); }
  }

  function renderSimBar() {
    clear(simBar);
    if (!ui.simMode) { simBar.classList.add('hidden'); return; }
    simBar.classList.remove('hidden');
    if (!ui.simState) {
      simBar.append(h('span', { class: 'muted' }, 'Simulation Mode: Send a Simple/Complex PDU, run ping/tracert in a device terminal, or click ▶ on a PDU row to step through hops & OSI layers.'));
      return;
    }
    const st = ui.simState;
    const evs = st.pduRec.trace.osiEvents;
    const ev = evs[st.stepIdx];
    const roundInfo = ev._roundCount > 1 ? ` [Ping ${ev._round + 1}/${ev._roundCount}]` : '';
    const midNote = (st.inFlight && !st.playing) ? ' · (Paused mid-link)' : '';
    simBar.append(
      h('button', { class: 'btn sm', title: 'Reset to first hop', onclick: () => { st.playing = false; st.inFlight = null; st.stepping = false; ui.animToken++; placeSimPacketAt(0, false); } }, '|◀'),
      h('button', { class: 'btn sm', disabled: st.stepIdx <= 0 && !st.inFlight, onclick: () => { st.playing = false; simStep(-1); } }, '◀ Prev'),
      h('button', { class: 'btn sm primary', disabled: st.stepIdx >= evs.length - 1 && !st.inFlight, onclick: () => { st.playing = false; simStep(1); } }, 'Step ▶'),
      h('button', { class: 'btn sm', onclick: simPlayToggle }, st.playing ? '⏸ Pause' : '▶ Play'),
      h('button', { class: 'btn sm', onclick: () => openPduInspector(st.pduRec, st.stepIdx) }, 'Inspect OSI'),
      h('span', { class: 'pt-sim-info' }, `Event ${st.stepIdx + 1}/${evs.length}: ${ev.devName} · ${ev.phase}${ev.dropped ? ' (DROPPED)' : ''}${roundInfo}${midNote}`));
  }

  async function animatePacketTrace(res, pduRec) {
    if (!res) return;
    const mainProto = String((pduRec && (pduRec.baseType || pduRec.type)) || 'ICMP').replace(/^(Request|Response)\s+/i, '').toUpperCase();
    const pushHopSegs = (hopList, colorMode) => {
      const list = [];
      for (const h of (hopList || [])) {
        for (const ae of (h.arpEvents || [])) {
          const fps = !ae.isReply ? (ae.floodPeers || []) : [];
          for (let li = 0; li < (ae.pathLinks || []).length; li++) {
            const l = ae.pathLinks[li];
            const dstNd = lab.devices.find(d => d.id === l.from);
            let bcast = null, bDrops = null;
            if (!ae.isReply && dstNd && dstNd.kind === 'switch' && fps.length) {
              const bSet = new Map();
              bSet.set(l.to, { from: l.from, to: l.to });
              for (const fp of fps) {
                for (const fpl of (fp.pathLinks || [])) {
                  if (fpl.from === l.from && !bSet.has(fpl.to)) bSet.set(fpl.to, { from: fpl.from, to: fpl.to });
                }
              }
              if (bSet.size > 1) {
                bcast = [...bSet.values()];
                if (li === ae.pathLinks.length - 1) bDrops = fps.map(fp => fp.devId);
              }
            }
            list.push({ from: l.from, to: l.to, phase: 'ARP', proto: 'ARP', colorMode: ae.isReply ? 'reply' : 'req', broadcast: bcast, dropIds: bDrops });
          }
        }
        for (const s of (h.pathLinks || [])) {
          list.push({ from: s.from, to: s.to, phase: mainProto, proto: mainProto, colorMode });
        }
        for (const ae of (h.postArpEvents || [])) {
          for (const l of (ae.pathLinks || [])) {
            list.push({ from: l.from, to: l.to, phase: 'ARP', proto: 'ARP', colorMode: ae.isReply ? 'reply' : 'req' });
          }
        }
      }
      return list;
    };
    let segs = [];
    if (Array.isArray(res.dhcpSegs) && res.dhcpSegs.length) {
      segs = res.dhcpSegs.slice();
    } else if (Array.isArray(res.hops) && res.hops.length) {
      segs.push(...pushHopSegs(res.hops, 'req'));
      if (res.ok && Array.isArray(res.returnHops) && res.returnHops.length) {
        segs.push(...pushHopSegs(res.returnHops, 'reply'));
      }
    } else {
      for (const ae of (res.arpEvents || [])) {
        for (const l of (ae.pathLinks || [])) {
          segs.push({ from: l.from, to: l.to, phase: 'ARP', proto: 'ARP', colorMode: ae.isReply ? 'reply' : 'req' });
        }
      }
      for (const s of (res.pathLinks || [])) segs.push({ from: s.from, to: s.to, phase: mainProto, proto: mainProto, colorMode: 'req' });
      if (res.ok && res.returnPathLinks) {
        for (const s of res.returnPathLinks) segs.push({ from: s.from, to: s.to, phase: mainProto, proto: mainProto, colorMode: 'reply' });
      }
    }
    if (!segs.length) {
      const src = lab.devices.find(d => d.id === (pduRec && pduRec.srcDevId));
      if (!src) return;
      const tok = ++ui.animToken;
      ui.animPkts = [{ x: src.x, y: src.y - 20, anchorDevId: src.id, offsetY: -20, phase: mainProto, proto: mainProto, ok: res.ok, dropped: !res.ok, pduRec, evIdx: 0 }];
      renderAnimLayer();
      await sleep(Math.round(1400 / ui.speed));
      if (tok === ui.animToken) { ui.animPkts = []; renderAnimLayer(); }
      return;
    }

    const tok = ++ui.animToken;
    const evs = res.osiEvents || [];
    const stepMs = Math.max(10, Math.round(64 / ui.speed));
    const dwellMs = Math.max(60, Math.round(480 / ui.speed));
    let lastPkt = null;

    for (let si = 0; si < segs.length; si++) {
      const seg = segs[si];
      const legs = (seg.broadcast && seg.broadcast.length > 1) ? seg.broadcast : [{ from: seg.from, to: seg.to }];
      const movePkts = [];
      for (const lg of legs) {
        const a = lab.devices.find(d => d.id === lg.from);
        const b = lab.devices.find(d => d.id === lg.to);
        if (!a || !b) continue;
        const matchEv = evs.findIndex(e => e.devId === a.id && pktLabelFor(e, pduRec) === seg.proto);
        movePkts.push({
          x: a.x, y: a.y, fromDevId: a.id, toDevId: b.id, progress: 0,
          phase: seg.phase, proto: seg.proto,
          ok: seg.colorMode === 'reply' ? 'reply' : true,
          dropped: false, pduRec, evIdx: matchEv >= 0 ? matchEv : 0,
        });
      }
      if (!movePkts.length) continue;
      lastPkt = movePkts[0];
      ui.animPkts = movePkts;

      for (let t = 0; t <= 24; t++) {
        if (win.closed || tok !== ui.animToken) return;
        const prog = t / 24;
        for (const mp of movePkts) {
          mp.progress = prog;
          const fa = lab.devices.find(d => d.id === mp.fromDevId);
          const fb = lab.devices.find(d => d.id === mp.toDevId);
          if (fa && fb) {
            mp.x = fa.x + (fb.x - fa.x) * prog;
            mp.y = fa.y + (fb.y - fa.y) * prog;
          }
        }
        renderAnimLayer();
        await sleep(stepMs);
      }
      if (win.closed || tok !== ui.animToken) return;
      if (seg.dropIds && seg.dropIds.length) {
        for (const mp of movePkts) {
          if (seg.dropIds.includes(mp.toDevId)) { mp.dropped = true; mp.ok = false; }
        }
        renderAnimLayer();
      }
      await sleep(dwellMs);
    }

    if (!res.ok && lastPkt) {
      lastPkt.phase = mainProto;
      lastPkt.proto = mainProto;
      lastPkt.ok = false;
      lastPkt.dropped = true;
      lastPkt.evIdx = Math.max(0, evs.length - 1);
      ui.animPkts = [lastPkt];
      renderAnimLayer();
      await sleep(Math.round(1300 / ui.speed));
    }
    if (tok === ui.animToken) {
      ui.animPkts = [];
      renderAnimLayer();
    }
  }

  function renderPduTable() {
    clear(pduBody);
    for (const p of lab.pdus) {
      const pillCls = p.pending ? 'prog' : (p.ok ? 'ok' : 'fail');
      const pillTxt = p.pending ? 'In Progress' : (p.ok ? 'Successful' : 'Failed');
      const pill = h('span', { class: 'pt-pill ' + pillCls }, pillTxt);
      const inspectTarget = p.parentPdu || p;
      const inspectIdx = p.startEvIdx || 0;
      const osiBtn = h('button', {
        class: 'btn sm', disabled: !(inspectTarget.trace && inspectTarget.trace.osiEvents && inspectTarget.trace.osiEvents.length),
        title: 'Inspect OSI Layers & PDU Headers',
        onclick: e => { e.stopPropagation(); openPduInspector(inspectTarget, inspectIdx); },
      }, 'OSI');
      const replay = () => {
        if (p.srcDevId && p.dstIp) {
          const r = (p.baseType && p.baseType !== 'ICMP' && inspectTarget.trace) ? inspectTarget.trace : ptTracePacket(lab, p.srcDevId, p.dstIp);
          inspectTarget.trace = r;
          ptEmitCapture(r, inspectTarget);
          if (ui.simMode) startSimulationForPdu(inspectTarget, null, { skipLogRows: true });
          else animatePacketTrace(r, inspectTarget);
        }
      };
      const playBtn = h('button', {
        class: 'btn sm', disabled: !p.srcDevId || !p.dstIp,
        title: ui.simMode ? 'Load into Simulation stepper' : 'Replay animation',
        onclick: e => { e.stopPropagation(); replay(); },
      }, '▶');
      const tr = h('tr', {
        class: 'pdu-row',
        title: 'Click to inspect OSI layers · Double-click to replay',
        onclick: () => { if (inspectTarget.trace && inspectTarget.trace.osiEvents) openPduInspector(inspectTarget, inspectIdx); },
        ondblclick: replay,
      }, h('td', null, pill), h('td', null, p.src), h('td', null, p.dst), h('td', null, p.type), h('td', null, String(p.hops)), h('td', null, p.msg), h('td', null, h('div', { class: 'row', style: { gap: '4px' } }, osiBtn, playBtn)));
      pduBody.appendChild(tr);
    }
  }

  function openPduInspector(pduRec, startIdx = 0) {
    if (!pduRec || !pduRec.trace || !pduRec.trace.osiEvents || !pduRec.trace.osiEvents.length) return;
    if (ui.pduInspectWin && !ui.pduInspectWin.closed) {
      ui.pduInspectWin.close();
    }
    const evs = pduRec.trace.osiEvents;
    const isLiveSim = () => !!(ui.simMode && ui.simState && ui.simState.pduRec === pduRec);
    const maxVisibleIdx = () => isLiveSim()
      ? clamp(Math.max(ui.simState.maxStepIdx || 0, ui.simState.stepIdx || 0), 0, evs.length - 1)
      : (evs.length - 1);
    let curIdx = clamp(startIdx, 0, maxVisibleIdx());
    let curTab = 'osi'; // 'osi' | 'pdu'
    let selLayer = 3;

    const dw = openWin({
      title: `PDU Information — ${pduRec.src} → ${pduRec.dst}`,
      icon: 'packettracer',
      app: 'pt-pdu-info',
      parent: win,
      w: 760, h: 550, minW: 580, minH: 420,
      onClose: () => { if (ui.pduInspectWin === dw) ui.pduInspectWin = null; },
    });
    ui.pduInspectWin = dw;
    dw.__pdu = pduRec;

    const hopBar = h('div', { class: 'pt-osi-top' });
    const tabBar = h('div', { class: 'tabs' });
    const body = h('div', { class: 'pt-osi-body' });
    dw.body.appendChild(h('div', { class: 'pt-dlg' }, hopBar, tabBar, body));

    function drawAll() {
      const maxVis = maxVisibleIdx();
      curIdx = clamp(curIdx, 0, maxVis);
      const ev = evs[curIdx];
      dw.setTitle(`PDU Information at ${ev.devName} — ${pduRec.src} → ${pduRec.dst}`);

      // Top hop stepper + clickable hop chips (scoped to reached hops in Simulation Mode)
      clear(hopBar);
      const navRow = h('div', { class: 'row', style: { gap: '6px' } },
        h('button', { class: 'btn sm', disabled: curIdx <= 0, onclick: () => { curIdx--; drawAll(); } }, '◀ Prev Device'),
        h('button', { class: 'btn sm', disabled: curIdx >= maxVis, onclick: () => { curIdx++; drawAll(); } }, 'Next Device ▶'),
        h('span', { class: 'pt-pill ' + (ev.dropped ? 'fail' : 'ok') }, `${ev.phase}${ev.dropped ? ' (Dropped)' : ''}`),
        h('b', null, `${ev.devName} (${ev.devKind.toUpperCase()})`),
        h('button', {
          class: 'btn sm',
          style: { marginLeft: 'auto' },
          title: 'Inspect reached hops of this PDU in Wireshark',
          onclick: () => {
            const tr = maxVis < evs.length - 1 ? { ...pduRec.trace, osiEvents: evs.slice(0, maxVis + 1) } : pduRec.trace;
            const pkts = ptTraceToWsPackets(tr, pduRec);
            pkts.forEach((pk, idx) => { pk.no = idx + 1; pk.ts = Date.now() + idx * 4; });
            launchApp('wireshark', { packets: pkts, title: `${pduRec.type || 'PDU'}: ${pduRec.src} → ${pduRec.dst}` });
          },
        }, '🦈 Wireshark'),
        h('span', { class: 'small muted' }, `Hop ${curIdx + 1} of ${maxVis + 1}`));
      const strip = h('div', { class: 'pt-hop-strip' });
      for (let i = 0; i <= maxVis; i++) {
        const item = evs[i];
        const isRepChip = item.direction === 'Response' || /Reply|Response|200 OK|Offer|Ack/i.test(item.phase || '');
        const cls = ['pt-hop-chip', i === curIdx ? 'on' : '', isRepChip ? 'rep' : '', item.dropped ? 'drop' : ''].filter(Boolean).join(' ');
        strip.appendChild(h('button', { class: cls, onclick: () => { curIdx = i; drawAll(); } }, `${i + 1}. ${item.devName}`));
      }
      hopBar.append(navRow, strip);

      // Tabs
      clear(tabBar);
      for (const [k, l] of [['osi', 'OSI Model'], ['pdu', 'PDU Details (Inbound / Outbound)']]) {
        tabBar.appendChild(h('div', { class: 'tab' + (curTab === k ? ' on' : ''), onclick: () => { curTab = k; drawAll(); } }, l));
      }

      clear(body);
      if (curTab === 'osi') {
        const mkCol = (title, portLbl, layersMap) => {
          const col = h('div', { class: 'pt-osi-col' },
            h('div', { class: 'pt-osi-col-hdr' }, h('span', null, title), h('span', { class: 'small muted' }, portLbl)));
          for (let L = 7; L >= 1; L--) {
            const val = layersMap[L];
            const active = !!val;
            const row = h('div', {
              class: 'pt-osi-layer' + (active ? ' active' : ' off') + (selLayer === L ? ' sel' : ''),
              onclick: () => { if (active) { selLayer = L; drawAll(); } },
            }, h('span', { class: 'lnum' }, `Layer ${L}`), h('span', { class: 'lval' }, val || '—'));
            col.appendChild(row);
          }
          return col;
        };

        const grid = h('div', { class: 'pt-osi-grid' },
          mkCol('In Layers', ev.inPort !== '-' ? `Port: ${ptShortPort(ev.inPort)}` : 'Originating', ev.inLayers),
          mkCol('Out Layers', ev.outPort !== '-' ? `Port: ${ptShortPort(ev.outPort)}` : (ev.dropped ? 'Dropped' : 'Local'), ev.outLayers));

        const layerNames = { 7: 'Application', 6: 'Presentation', 5: 'Session', 4: 'Transport / ICMP', 3: 'Network (IPv4)', 2: 'Data Link (Ethernet II)', 1: 'Physical' };
        const detail = h('div', { class: 'pt-osi-detail' },
          h('b', null, `Layer ${selLayer}: ${layerNames[selLayer]} at ${ev.devName}`),
          h('div', { class: 'small' }, `In: ${ev.inLayers[selLayer] || 'Not active'}  |  Out: ${ev.outLayers[selLayer] || 'Not active'}`),
          h('div', { class: 'sep', style: { margin: '4px 0' } }),
          h('b', null, 'Device Processing Steps:'),
          h('ol', { class: 'pt-osi-steps' }, ev.steps.map(s => h('li', null, s.replace(/^\d+\.\s*/, '')))));

        body.append(grid, detail);
      } else {
        const mkHdrBox = (title, isOut) => {
          const macS = isOut ? ev.outMacSrc : ev.inMacSrc;
          const macD = isOut ? ev.outMacDst : ev.inMacDst;
          const ttl = isOut ? ev.ttlOut : ev.ttlIn;
          const active = isOut ? (ev.outPort !== '-' && !ev.dropped) : (ev.inPort !== '-');
          const box = h('div', { class: 'pt-hdr-box' }, h('h4', null, title));
          if (!active) {
            box.appendChild(h('div', { class: 'pt-hdr-sec muted' }, isOut ? (ev.dropped ? `Packet dropped: ${ev.dropReason}` : 'Local delivery (no outbound frame).') : 'Packet originates on this device (no inbound frame).'));
            return box;
          }
          box.appendChild(h('div', { class: 'pt-hdr-sec' }, h('b', null, 'Ethernet II (Layer 2)'),
            h('div', { class: 'pt-hdr-kv' },
              h('span', null, 'Src MAC:'), h('span', null, macS),
              h('span', null, 'Dst MAC:'), h('span', null, macD),
              h('span', null, 'EtherType:'), h('span', null, ev.protocol === 'ARP' ? (ev.vlan > 1 ? '0x8100 (802.1Q) / 0x0806 (ARP)' : '0x0806 (ARP)') : (ev.vlan > 1 ? '0x8100 (802.1Q) / 0x0800' : '0x0800 (IPv4)')),
              h('span', null, 'VLAN / Port:'), h('span', null, `VLAN ${ev.vlan} · ${ptShortPort(isOut ? ev.outPort : ev.inPort)}`))));
          if (ev.devKind !== 'switch') {
            if (ev.protocol === 'ARP') {
              box.appendChild(h('div', { class: 'pt-hdr-sec' }, h('b', null, 'ARP (Address Resolution Protocol)'),
                h('div', { class: 'pt-hdr-kv' },
                  h('span', null, 'Opcode:'), h('span', null, ev.direction === 'Response' ? '2 (ARP Reply)' : '1 (ARP Request)'),
                  h('span', null, 'Sender IP / MAC:'), h('span', null, `${ev.srcIp} (${macS})`),
                  h('span', null, 'Target IP / MAC:'), h('span', null, `${ev.dstIp} (${macD})`))));
            } else {
              const protoNum = ev.l4Proto === 'TCP' ? '6 (TCP)' : ev.l4Proto === 'UDP' ? '17 (UDP)' : '1 (ICMP)';
              box.appendChild(h('div', { class: 'pt-hdr-sec' }, h('b', null, 'IPv4 (Layer 3)'),
                h('div', { class: 'pt-hdr-kv' },
                  h('span', null, 'Version / IHL:'), h('span', null, '4 / 20 bytes'),
                  h('span', null, 'TTL:'), h('span', null, String(ttl)),
                  h('span', null, 'Protocol:'), h('span', null, protoNum),
                  h('span', null, 'Source IP:'), h('span', null, ev.srcIp),
                  h('span', null, 'Destination IP:'), h('span', null, ev.dstIp),
                  isOut ? h('span', null, 'Route Match:') : null, isOut ? h('span', null, ev.routeStr) : null)));
              if (ev.l4Proto === 'TCP' || ev.l4Proto === 'UDP') {
                box.appendChild(h('div', { class: 'pt-hdr-sec' }, h('b', null, `${ev.l4Proto} (Layer 4)`),
                  h('div', { class: 'pt-hdr-kv' },
                    h('span', null, 'Source Port:'), h('span', null, String(ev.srcPort || '-')),
                    h('span', null, 'Dest Port:'), h('span', null, String(ev.dstPort || '-')))));
              } else {
                box.appendChild(h('div', { class: 'pt-hdr-sec' }, h('b', null, 'ICMP (Layer 4)'),
                  h('div', { class: 'pt-hdr-kv' },
                    h('span', null, 'Type:'), h('span', null, `${ev.icmpType} (${ev.phase})`),
                    h('span', null, 'Code:'), h('span', null, String(ev.icmpCode)))));
              }
              if (ev.appSummary) {
                box.appendChild(h('div', { class: 'pt-hdr-sec' }, h('b', null, `${ev.protocol || 'Application'} (Layer 7)`),
                  h('div', { class: 'small', style: { fontFamily: 'var(--mono)', wordBreak: 'break-word' } }, ev.appSummary)));
              }
            }
          } else {
            box.appendChild(h('div', { class: 'pt-hdr-sec muted small' }, `Switch operates at Layer 2 only (VLAN ${ev.vlan}) — Layer 3+ headers pass through unmodified.`));
          }
          return box;
        };
        body.appendChild(h('div', { class: 'pt-hdr-grid' },
          mkHdrBox('Inbound PDU Details', false),
          mkHdrBox('Outbound PDU Details', true)));
      }
    }

    dw.__setIdx = idx => { curIdx = clamp(idx, 0, maxVisibleIdx()); drawAll(); };
    dw.__refresh = () => drawAll();
    drawAll();
  }

  // Canvas Render
  let svgEl = null, previewG = null, animG = null;
  function renderCablePreview() {
    if (!previewG) return;
    while (previewG.firstChild) previewG.removeChild(previewG.firstChild);
    if (ui.tool !== 'cable' || !ui.cableSrc || !ui.cablePos) return;
    const srcDev = lab.devices.find(d => d.id === ui.cableSrc.devId);
    if (!srcDev) return;
    const x1 = srcDev.x, y1 = srcDev.y;
    const x2 = clamp(Math.round(ui.cablePos.x), 0, 2400);
    const y2 = clamp(Math.round(ui.cablePos.y), 0, 1600);
    const ctype = ui.cableType || 'auto';

    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.setAttribute('x1', x1); line.setAttribute('y1', y1);
    line.setAttribute('x2', x2); line.setAttribute('y2', y2);
    line.setAttribute('class', `pt-cable-preview ${ctype}`);
    previewG.appendChild(line);

    const srcDot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    srcDot.setAttribute('cx', x1); srcDot.setAttribute('cy', y1); srcDot.setAttribute('r', '5');
    srcDot.setAttribute('class', `pt-cable-preview-dot ${ctype}`);
    previewG.appendChild(srcDot);

    const tipDot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    tipDot.setAttribute('cx', x2); tipDot.setAttribute('cy', y2); tipDot.setAttribute('r', '4.5');
    tipDot.setAttribute('class', `pt-cable-preview-tip ${ctype}`);
    previewG.appendChild(tipDot);
  }

  function renderAnimLayer() {
    if (!animG) return;
    while (animG.firstChild) animG.removeChild(animG.firstChild);
    for (const p of ui.animPkts) {
      let px = p.x, py = p.y;
      if (p.anchorDevId) {
        const d = lab.devices.find(x => x.id === p.anchorDevId);
        if (!d) continue;
        px = d.x;
        py = d.y + (p.offsetY || 0);
      } else if (p.fromDevId && p.toDevId) {
        const a = lab.devices.find(x => x.id === p.fromDevId);
        const b = lab.devices.find(x => x.id === p.toDevId);
        if (!a || !b) continue;
        const t = p.progress || 0;
        px = a.x + (b.x - a.x) * t;
        py = a.y + (b.y - a.y) * t;
      }
      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      g.setAttribute('class', 'pt-pkt-anim');
      g.setAttribute('transform', `translate(${px - 13}, ${py - 10})`);
      const fill = (p.dropped || p.ok === false) ? '#fca5a5'
        : p.proto === 'ARP' ? (p.ok === 'reply' ? '#bae6fd' : '#ddd6fe')
        : (p.ok === 'reply' ? '#86efac' : '#fde047');
      const stroke = (p.dropped || p.ok === false) ? '#991b1b'
        : p.proto === 'ARP' ? (p.ok === 'reply' ? '#0369a1' : '#5b21b6')
        : (p.ok === 'reply' ? '#166534' : '#854d0e');
      const dropMark = (p.dropped || p.ok === false)
        ? '<text x="22" y="14" text-anchor="middle" font-size="10" font-weight="900" fill="#991b1b">✕</text>'
        : '';
      g.innerHTML = `<rect width="26" height="17" rx="3" fill="${fill}" stroke="${stroke}" stroke-width="1.6"/><path d="M1.5 1.5l11.5 8 11.5-8" fill="none" stroke="${stroke}" stroke-width="1.4"/>${dropMark}<text x="13" y="-4" text-anchor="middle" font-size="9.5" font-weight="700" fill="${stroke}">${p.phase || 'ICMP'}</text>`;
      if (p.pduRec) {
        g.addEventListener('pointerdown', e => { e.stopPropagation(); openPduInspector(p.pduRec, p.evIdx || 0); });
      }
      animG.appendChild(g);
    }
  }

  function renderCanvas() {
    clear(stage);
    svgEl = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svgEl.setAttribute('class', 'pt-svg');
    const linksG = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    previewG = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    animG = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    svgEl.append(linksG, previewG, animG);
    stage.appendChild(svgEl);

    for (const l of lab.links) {
      const da = lab.devices.find(d => d.id === l.a), db = lab.devices.find(d => d.id === l.b);
      if (!da || !db) continue;
      const pa = da.ports[l.pa], pb = db.ports[l.pb];
      const isConsole = l.cable === 'console';
      const upA = isConsole ? ptConsoleLinkUp(lab, l) : !!(pa && pa.up);
      const upB = isConsole ? ptConsoleLinkUp(lab, l) : !!(pb && pb.up);
      const bothUp = upA && upB;
      const cls = ['pt-link-line', bothUp ? '' : 'down', l.cable || '', ui.selLinkId === l.id ? 'sel' : ''].filter(Boolean).join(' ');

      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('x1', da.x); line.setAttribute('y1', da.y);
      line.setAttribute('x2', db.x); line.setAttribute('y2', db.y);
      line.setAttribute('class', cls);
      if (bothUp && l.cable !== 'serial' && l.cable !== 'console') line.setAttribute('stroke', '#334155');
      linksG.appendChild(line);

      // Hit target for selecting/deleting link
      const hit = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      hit.setAttribute('x1', da.x); hit.setAttribute('y1', da.y);
      hit.setAttribute('x2', db.x); hit.setAttribute('y2', db.y);
      hit.setAttribute('class', 'pt-link-hit');
      hit.addEventListener('pointerdown', e => {
        e.stopPropagation();
        if (ui.tool === 'delete') return deleteLink(l.id);
        ui.selLinkId = l.id; ui.selDevIds.clear();
        tStatus.textContent = `Link: ${da.name} [${l.pa}] <-> ${db.name} [${l.pb}] (${isConsole ? 'CONSOLE 9600bps' : (bothUp ? 'UP' : 'DOWN')})`;
        renderCanvas();
      });
      linksG.appendChild(hit);

      // Green/Red/Cyan Link LEDs near endpoints
      const dx = db.x - da.x, dy = db.y - da.y, dist = Math.hypot(dx, dy) || 1;
      const ux = dx / dist, uy = dy / dist;
      const off = Math.min(34, dist * 0.28);
      for (const [px, py, isUp, pname] of [[da.x + ux * off, da.y + uy * off, bothUp && upA, l.pa], [db.x - ux * off, db.y - uy * off, bothUp && upB, l.pb]]) {
        const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        dot.setAttribute('cx', px); dot.setAttribute('cy', py); dot.setAttribute('r', '4.2');
        dot.setAttribute('fill', isUp ? (isConsole ? '#0ea5e9' : '#22c55e') : '#ef4444');
        dot.setAttribute('stroke', '#fff'); dot.setAttribute('stroke-width', '1');
        linksG.appendChild(dot);
        if (ui.showPorts) {
          const txt = document.createElementNS('http://www.w3.org/2000/svg', 'text');
          txt.setAttribute('x', px + (uy > 0 ? 7 : -7));
          txt.setAttribute('y', py + (ux > 0 ? -6 : 11));
          txt.setAttribute('class', 'pt-port-lbl');
          txt.textContent = ptShortPort(pname);
          linksG.appendChild(txt);
        }
      }
    }

    // Hover Summary Tooltip helpers
    function hideHoverTip() { hoverTip.classList.add('hidden'); }
    function showHoverTip(dev) {
      if (ui.dragging) return;
      clear(hoverTip);
      const tbl = h('table', { class: 'pt-hover-tbl' });
      const rows = [];
      for (const [pn, p] of Object.entries(dev.ports)) {
        const lk = ptFindLinkByPort(lab, dev.id, pn);
        const up = ptPortLineUp(lab, dev, pn);
        if (dev.kind === 'switch' && !lk && !p.ip && p.mode === 'access' && p.vlan === 1) continue;
        const val = p.ip ? `${p.ip}/${maskBits(p.mask)}` : (dev.kind === 'switch' ? (p.mode === 'trunk' ? 'Trunk' : `VLAN ${p.vlan}`) : (lk ? 'Connected' : 'Down'));
        rows.push([ptShortPort(pn), up, val]);
      }
      for (const [sn, sb] of Object.entries(dev.subifs || {})) {
        rows.push([ptShortPort(sn), ptPortLineUp(lab, dev, sn), sb.ip ? `${sb.ip}/${maskBits(sb.mask)} (V${sb.vlan})` : `VLAN ${sb.vlan}`]);
      }
      for (const [ln, lo] of Object.entries(dev.loopbacks || {})) {
        rows.push([ptShortPort(ln), !!lo.up, lo.ip ? `${lo.ip}/${maskBits(lo.mask)}` : 'Unassigned']);
      }
      for (const [sn, sv] of Object.entries(dev.svis || {})) {
        if (sv.ip || sv.up) rows.push([sn, !!sv.up, sv.ip ? `${sv.ip}/${maskBits(sv.mask)}` : 'Down']);
      }
      for (const [lbl, isUp, val] of rows.slice(0, 10)) {
        tbl.appendChild(h('tr', null,
          h('td', null, h('span', { class: 'pt-led ' + (isUp ? 'up' : 'down'), style: { marginRight: '5px' } }), lbl),
          h('td', null, val)));
      }
      if (dev.gw && dev.kind !== 'router') {
        tbl.appendChild(h('tr', null, h('td', { class: 'muted' }, 'Gateway'), h('td', null, dev.gw)));
      }
      if (!rows.length) tbl.appendChild(h('tr', null, h('td', { class: 'muted' }, 'Ports'), h('td', null, 'Not configured')));
      hoverTip.append(h('div', { class: 'pt-hover-hdr' }, h('span', null, dev.name), h('span', { class: 'small muted' }, dev.model)), tbl);
      const cw = canvasWrap.clientWidth || 800;
      const vx = dev.x * ui.zoom - canvasWrap.scrollLeft;
      const vy = dev.y * ui.zoom - canvasWrap.scrollTop;
      hoverTip.style.left = clamp(Math.round(vx + 46), 8, Math.max(8, cw - 260)) + 'px';
      hoverTip.style.top = clamp(Math.round(vy - 18), 8, Math.max(8, (canvasWrap.clientHeight || 420) - 180)) + 'px';
      hoverTip.classList.remove('hidden');
    }

    // Canvas Sticky Notes
    for (const note of (lab.notes || [])) {
      const nel = h('div', {
        class: 'pt-note' + (note.color && note.color !== 'yellow' ? ' c-' + note.color : ''),
        style: { left: note.x + 'px', top: note.y + 'px' },
        title: 'Drag to move · Double-click to edit · Right-click for color/delete',
      }, note.text);
      nel.addEventListener('pointerdown', e => {
        if (e.button === 1 || (e.button === 0 && (ui.tool === 'pan' || ui.spacePan))) { e.stopPropagation(); startCanvasPan(e); return; }
        if (e.button !== 0) return;
        e.stopPropagation();
        if (ui.tool === 'delete') return deleteNote(note.id);
        const start = clientToStage(e.clientX, e.clientY);
        const origX = note.x, origY = note.y;
        let moved = false;
        const mv = ev => {
          const cur = clientToStage(ev.clientX, ev.clientY);
          const dx = cur.x - start.x, dy = cur.y - start.y;
          if (!moved && Math.hypot(dx, dy) > 4) { moved = true; pushUndo(); }
          if (moved) {
            note.x = clamp(Math.round(origX + dx), 10, 2260);
            note.y = clamp(Math.round(origY + dy), 10, 1520);
            nel.style.left = note.x + 'px';
            nel.style.top = note.y + 'px';
          }
        };
        const up = () => {
          window.removeEventListener('pointermove', mv);
          window.removeEventListener('pointerup', up);
        };
        window.addEventListener('pointermove', mv);
        window.addEventListener('pointerup', up);
      });
      nel.addEventListener('dblclick', async e => {
        e.stopPropagation();
        const txt = await promptBox({ title: 'Edit Note', label: 'Note text:', value: note.text, parent: win });
        if (txt != null && txt.trim()) { pushUndo(); note.text = txt.trim(); renderCanvas(); }
      });
      nel.addEventListener('contextmenu', e => {
        e.preventDefault(); e.stopPropagation();
        contextMenu(e.clientX, e.clientY, [
          { label: 'Edit Note...', bold: true, action: async () => {
            const txt = await promptBox({ title: 'Edit Note', label: 'Note text:', value: note.text, parent: win });
            if (txt != null && txt.trim()) { pushUndo(); note.text = txt.trim(); renderCanvas(); }
          } },
          {
            label: 'Color', sub: [
              { label: 'Yellow', check: (note.color || 'yellow') === 'yellow', action: () => { pushUndo(); note.color = 'yellow'; renderCanvas(); } },
              { label: 'Blue', check: note.color === 'blue', action: () => { pushUndo(); note.color = 'blue'; renderCanvas(); } },
              { label: 'Green', check: note.color === 'green', action: () => { pushUndo(); note.color = 'green'; renderCanvas(); } },
              { label: 'Gray', check: note.color === 'gray', action: () => { pushUndo(); note.color = 'gray'; renderCanvas(); } },
            ],
          },
          { sep: true },
          { label: 'Delete Note', icon: 'del', action: () => deleteNote(note.id) },
        ]);
      });
      stage.appendChild(nel);
    }

    // Device Nodes
    for (const dev of lab.devices) {
      const ipStr = ptPrimaryIp(dev);
      const subLbl = ui.showIps && ipStr ? ipStr : (dev.kind === 'router' && dev.ospf && dev.ospf.pid ? `OSPF ${dev.ospf.pid}` : '');
      const macStr = ui.showMacs ? ptPrimaryMac(dev) : '';
      const el = h('div', {
        class: 'pt-dev' + (ui.selDevIds.has(dev.id) ? ' sel' : '') + (ui.dragging && ui.selDevIds.has(dev.id) ? ' dragging' : '') + (ui.pduSrcId === dev.id ? ' pdu-src' : '') + (ui.cableSrc && ui.cableSrc.devId === dev.id ? ' cable-src' : ''),
        style: { left: dev.x + 'px', top: dev.y + 'px' },
        title: `${dev.name} (${dev.model})`,
      });
      el.dataset.devId = dev.id;
      const pic = h('div', { class: 'pt-dev-pic' });
      pic.innerHTML = ptDeviceSvg(dev.kind);
      el.append(pic, h('div', { class: 'pt-dev-name' }, dev.name));
      if (subLbl) el.appendChild(h('div', { class: 'pt-dev-sub' }, subLbl));
      if (macStr) el.appendChild(h('div', { class: 'pt-dev-mac' }, macStr));

      el.addEventListener('pointerenter', () => showHoverTip(dev));
      el.addEventListener('pointerleave', hideHoverTip);

      el.addEventListener('pointerdown', e => {
        hideHoverTip();
        if (e.button === 1 || (e.button === 0 && (ui.tool === 'pan' || ui.spacePan))) {
          e.stopPropagation();
          startCanvasPan(e);
          return;
        }
        if (e.button === 2) return;
        e.stopPropagation();
        if (canvasWrap.focus) canvasWrap.focus();
        if (ui.tool === 'delete') return deleteDevice(dev.id);
        if (ui.tool === 'cable') return handleCableClick(dev, e);
        if (ui.tool === 'pdu') return handlePduClick(dev);
        if (ui.tool === 'cpdu') return openComplexPduDialog(dev);

        const mod = !!(e.ctrlKey || e.metaKey || e.shiftKey);
        let collapseOnClick = false;
        if (mod) {
          if (ui.selDevIds.has(dev.id)) ui.selDevIds.delete(dev.id);
          else ui.selDevIds.add(dev.id);
          ui.selLinkId = null;
          paintSelection();
          tStatus.textContent = ui.selDevIds.size > 1
            ? `${ui.selDevIds.size} devices selected — drag any to move together, Delete to remove`
            : (ui.selDevIds.size === 1 ? `${dev.name} (${dev.model})${ipStr ? ' · ' + ipStr : ''}` : 'Selection cleared');
          if (!ui.selDevIds.has(dev.id)) return;
        } else if (ui.selDevIds.has(dev.id) && ui.selDevIds.size > 1) {
          collapseOnClick = true;
        } else {
          ui.selDevIds = new Set([dev.id]);
          ui.selLinkId = null;
          paintSelection();
          tStatus.textContent = `${dev.name} (${dev.model})${ipStr ? ' · ' + ipStr : ''}`;
        }

        const dragDevs = lab.devices.filter(d => ui.selDevIds.has(d.id));
        const origPos = dragDevs.map(d => ({ dev: d, x: d.x, y: d.y }));
        const minDx = Math.max(...origPos.map(p => 45 - p.x));
        const maxDx = Math.min(...origPos.map(p => 2340 - p.x));
        const minDy = Math.max(...origPos.map(p => 45 - p.y));
        const maxDy = Math.min(...origPos.map(p => 1540 - p.y));
        const start = clientToStage(e.clientX, e.clientY);
        let moved = false;
        const mv = ev => {
          const cur = clientToStage(ev.clientX, ev.clientY);
          const dx = cur.x - start.x, dy = cur.y - start.y;
          if (!moved && Math.hypot(dx, dy) > 4) { moved = true; ui.dragging = true; pushUndo(); }
          if (moved) {
            const cdx = clamp(Math.round(dx), minDx, maxDx);
            const cdy = clamp(Math.round(dy), minDy, maxDy);
            for (const p of origPos) {
              p.dev.x = p.x + cdx;
              p.dev.y = p.y + cdy;
            }
            renderCanvas();
          }
        };
        const up = () => {
          window.removeEventListener('pointermove', mv);
          window.removeEventListener('pointerup', up);
          ui.dragging = false;
          if (moved) {
            renderCanvas();
            if (dragDevs.length > 1) tStatus.textContent = `Moved ${dragDevs.length} devices together.`;
          } else if (!mod) {
            if (collapseOnClick) {
              ui.selDevIds = new Set([dev.id]);
            }
            renderCanvas();
            openDeviceDialog(dev);
          }
        };
        window.addEventListener('pointermove', mv);
        window.addEventListener('pointerup', up);
      });

      el.addEventListener('contextmenu', e => {
        e.preventDefault(); e.stopPropagation();
        if (!ui.selDevIds.has(dev.id)) {
          ui.selDevIds = new Set([dev.id]);
          ui.selLinkId = null;
          renderCanvas();
        }
        if (ui.selDevIds.size > 1) {
          contextMenu(e.clientX, e.clientY, [
            { label: `Open Inspector (${dev.name})`, bold: true, action: () => openDeviceDialog(dev) },
            { label: `Copy Selected (${ui.selDevIds.size})`, icon: 'copy', action: copySelected },
            { sep: true },
            { label: `Delete Selected (${ui.selDevIds.size} devices)`, icon: 'del', action: deleteSelected },
          ]);
          return;
        }
        contextMenu(e.clientX, e.clientY, [
          { label: 'Open Inspector', bold: true, action: () => openDeviceDialog(dev) },
          dev.kind === 'router' || dev.kind === 'switch'
            ? { label: 'Open IOS CLI', action: () => openDeviceDialog(dev, 'cli') }
            : { label: 'Open Command Prompt', action: () => openDeviceDialog(dev, 'desktop', 'cmd') },
          { label: 'Send Complex PDU...', action: () => openComplexPduDialog(dev) },
          {
            label: 'Rename Device...', action: async () => {
              const nm = await promptBox({ title: 'Rename Device', label: 'Display Name:', value: dev.name, parent: win });
              if (nm && nm.trim()) { pushUndo(); dev.name = nm.trim(); renderCanvas(); refreshOpenDialogs(); }
            },
          },
          { label: 'Copy', icon: 'copy', action: copySelected },
          { sep: true },
          { label: 'Delete', icon: 'del', action: () => deleteDevice(dev.id) },
        ]);
      });

      stage.appendChild(el);
    }
    renderCablePreview();
    renderAnimLayer();
  }

  function startCanvasPan(e) {
    if (e.button === 1) e.preventDefault();
    const s = uiScale();
    const startX = e.clientX, startY = e.clientY;
    const origL = canvasWrap.scrollLeft, origT = canvasWrap.scrollTop;
    let panned = false;
    const mv = ev => {
      const dx = ev.clientX - startX, dy = ev.clientY - startY;
      if (!panned && Math.hypot(dx, dy) > 3) { panned = true; canvasWrap.classList.add('panning'); }
      if (panned) {
        canvasWrap.scrollLeft = origL - dx / s;
        canvasWrap.scrollTop = origT - dy / s;
      }
    };
    const up = () => {
      window.removeEventListener('pointermove', mv);
      window.removeEventListener('pointerup', up);
      canvasWrap.classList.remove('panning');
    };
    window.addEventListener('pointermove', mv);
    window.addEventListener('pointerup', up);
  }

  canvasWrap.addEventListener('pointerdown', async e => {
    if (e.button === 1 || e.button === 2 || (e.button === 0 && (ui.tool === 'pan' || ui.spacePan))) {
      startCanvasPan(e);
      return;
    }
    if (e.button !== 0) return;
    if (canvasWrap.focus) canvasWrap.focus();
    if (ui.tool === 'place') {
      pushUndo();
      const pt = clientToStage(e.clientX, e.clientY);
      const d = ptCreateDevice(lab, ui.placeModel, clamp(pt.x, 45, 2340), clamp(pt.y, 45, 1540));
      ui.selDevIds = new Set([d.id]);
      ui.selLinkId = null;
      setTool('select');
      renderCanvas();
      return;
    }
    if (ui.tool === 'note') {
      const pt = clientToStage(e.clientX, e.clientY);
      const txt = await promptBox({ title: 'Place Canvas Note', label: 'Note text:', value: '', parent: win });
      if (txt && txt.trim()) {
        pushUndo();
        lab.notes = lab.notes || [];
        lab.notes.push({ id: 'n' + (++lab.seq), x: clamp(Math.round(pt.x), 10, 2260), y: clamp(Math.round(pt.y), 10, 1520), text: txt.trim(), color: 'yellow' });
      }
      setTool('select');
      return;
    }
    if (ui.tool === 'select') {
      const ctrl = !!(e.ctrlKey || e.metaKey);
      const additive = !!(ctrl || e.shiftKey);
      const baseSel = new Set(ui.selDevIds);
      const start = clientToStage(e.clientX, e.clientY);
      let lasso = null;
      const mv = ev => {
        const cur = clientToStage(ev.clientX, ev.clientY);
        const dx = cur.x - start.x, dy = cur.y - start.y;
        if (!lasso && Math.hypot(dx, dy) <= 4) return;
        if (!lasso) {
          lasso = h('div', { class: 'pt-lasso' });
          stage.appendChild(lasso);
        }
        const x1 = clamp(Math.min(start.x, cur.x), 0, 2400);
        const y1 = clamp(Math.min(start.y, cur.y), 0, 1600);
        const x2 = clamp(Math.max(start.x, cur.x), 0, 2400);
        const y2 = clamp(Math.max(start.y, cur.y), 0, 1600);
        Object.assign(lasso.style, {
          left: x1 + 'px',
          top: y1 + 'px',
          width: (x2 - x1) + 'px',
          height: (y2 - y1) + 'px',
        });
        const next = additive ? new Set(baseSel) : new Set();
        for (const d of lab.devices) {
          const hit = (d.x + 36 >= x1 && d.x - 36 <= x2 && d.y + 32 >= y1 && d.y - 32 <= y2);
          if (!hit) continue;
          if (ctrl) {
            if (baseSel.has(d.id)) next.delete(d.id); else next.add(d.id);
          } else {
            next.add(d.id);
          }
        }
        ui.selDevIds = next;
        ui.selLinkId = null;
        paintSelection();
        tStatus.textContent = next.size ? `${next.size} device(s) selected` : 'Drag to select devices';
      };
      const up = () => {
        window.removeEventListener('pointermove', mv);
        window.removeEventListener('pointerup', up);
        if (lasso) lasso.remove();
        else if (!additive) {
          ui.selDevIds.clear();
          ui.selLinkId = null;
          renderCanvas();
        }
        if (ui.selDevIds.size > 1) {
          tStatus.textContent = `${ui.selDevIds.size} devices selected — drag any to move together, Delete to remove`;
        } else if (ui.selDevIds.size === 1) {
          const sd = lab.devices.find(d => ui.selDevIds.has(d.id));
          if (sd) tStatus.textContent = `${sd.name} (${sd.model})`;
        } else if (!lasso && !additive) {
          tStatus.textContent = 'Box-select to multi-select · Drag to move · Hover device for ports';
        }
      };
      window.addEventListener('pointermove', mv);
      window.addEventListener('pointerup', up);
      return;
    }
    if (ui.tool === 'cable' && ui.cableSrc) {
      ui.cableSrc = null;
      ui.cablePos = null;
      setBanner(`Cable (${ui.cableType}): Click source device`);
      renderCanvas();
      return;
    }
    ui.selDevIds.clear(); ui.selLinkId = null;
    renderCanvas();
  });

  canvasWrap.addEventListener('pointermove', e => {
    if (ui.tool !== 'cable' || !ui.cableSrc) return;
    ui.cablePos = clientToStage(e.clientX, e.clientY);
    renderCablePreview();
  });

  canvasWrap.addEventListener('contextmenu', e => { e.preventDefault(); });

  canvasWrap.addEventListener('wheel', e => {
    if (e.ctrlKey) {
      e.preventDefault();
      setZoom(ui.zoom + (e.deltaY < 0 ? 0.1 : -0.1));
    }
  }, { passive: false });

  win.el.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && lc(e.key) === 's') {
      e.preventDefault();
      saveToLabPc(false);
    }
  });

  canvasWrap.addEventListener('keydown', e => {
    const mod = e.ctrlKey || e.metaKey;
    if ((e.key === 'Delete' || e.key === 'Backspace') && (ui.selDevIds.size || ui.selLinkId)) {
      e.preventDefault();
      deleteSelected();
    } else if (mod && lc(e.key) === 'a') {
      e.preventDefault();
      selectAllDevices();
    } else if (mod && lc(e.key) === 'z') {
      e.preventDefault();
      undo();
    } else if (mod && lc(e.key) === 'y') {
      e.preventDefault();
      redo();
    } else if (mod && lc(e.key) === 'c') {
      e.preventDefault();
      copySelected();
    } else if (mod && lc(e.key) === 'v') {
      e.preventDefault();
      pasteClipboard();
    } else if (e.key === 'Escape') {
      ui.selDevIds.clear();
      ui.selLinkId = null;
      setTool('select');
    } else if (e.key === ' ' && !ui.spacePan) {
      e.preventDefault();
      ui.spacePan = true;
      canvasWrap.classList.add('tool-pan');
    }
  });
  const endSpacePan = e => {
    if (!e || e.key === ' ') {
      if (ui.spacePan) {
        ui.spacePan = false;
        if (ui.tool !== 'pan') canvasWrap.classList.remove('tool-pan');
      }
    }
  };
  const onWinBlur = () => endSpacePan();
  window.addEventListener('keyup', endSpacePan);
  window.addEventListener('blur', onWinBlur);
  win.subs.push(() => {
    window.removeEventListener('keyup', endSpacePan);
    window.removeEventListener('blur', onWinBlur);
  });

  function bindLabHooks() {
    if (lab) lab._onTrace = (srcDev, target, trace, opts) => dispatchTrafficPdu(srcDev, target, trace, opts);
  }

  function renderAll() {
    bindLabHooks();
    updateTitle();
    renderPalette();
    renderCanvas();
    renderSimBar();
    renderPduTable();
  }

  // ===== 8) Device Inspector Sub-Window (Physical / Config / CLI / Desktop / Services) =====
  function refreshOpenDialogs() {
    for (const dw of ui.dialogs.values()) if (dw && !dw.closed && dw.__refresh) dw.__refresh();
  }

  function openDeviceDialog(dev, initialTab, initialDeskApp) {
    const existing = ui.dialogs.get(dev.id);
    if (existing && !existing.closed) {
      if (initialTab && existing.__setTab) existing.__setTab(initialTab, initialDeskApp);
      existing.focus();
      return;
    }
    const dw = openWin({
      title: `${dev.name} (${dev.model})`,
      icon: dev.kind === 'router' ? 'router' : dev.kind === 'switch' ? 'network' : 'monitor',
      app: 'pt-dev',
      parent: win,
      w: 760, h: 520, minW: 540, minH: 380,
      onClose: () => ui.dialogs.delete(dev.id),
    });
    ui.dialogs.set(dev.id, dw);

    const isNet = dev.kind === 'router' || dev.kind === 'switch';
    const tabList = isNet
      ? [['phys', 'Physical'], ['cfg', 'Config'], ['cli', 'CLI']]
      : dev.kind === 'server'
        ? [['phys', 'Physical'], ['cfg', 'Config'], ['svc', 'Services'], ['desktop', 'Desktop']]
        : [['phys', 'Physical'], ['cfg', 'Config'], ['desktop', 'Desktop']];

    let curTab = initialTab || (isNet ? 'cli' : 'desktop');
    if (!tabList.some(t => t[0] === curTab)) curTab = tabList[0][0];
    let cfgPage = 'global';
    let svcPage = 'dhcp';
    let deskApp = initialDeskApp || null;

    const tabBar = h('div', { class: 'tabs' });
    const body = h('div', { class: 'pt-dlg-body' });
    dw.body.appendChild(h('div', { class: 'pt-dlg' }, tabBar, body));

    function drawTabs() {
      clear(tabBar);
      for (const [id, lbl] of tabList) {
        tabBar.appendChild(h('div', {
          class: 'tab' + (curTab === id ? ' on' : ''),
          onclick: () => { curTab = id; if (id === 'desktop') deskApp = null; drawAll(); },
        }, lbl));
      }
    }

    function drawPhysical() {
      const pic = h('div'); pic.innerHTML = ptDeviceSvg(dev.kind);
      const portsGrid = h('div', { class: 'pt-port-grid' });
      for (const [pn, p] of Object.entries(dev.ports)) {
        const link = ptFindLinkByPort(lab, dev.id, pn);
        const up = (link && link.cable === 'console') ? ptConsoleLinkUp(lab, link) : ptPortLineUp(lab, dev, pn);
        const peer = link ? lab.devices.find(d => d.id === ptOtherEnd(link, dev.id).devId) : null;
        portsGrid.appendChild(h('div', { class: 'pt-port-pill' },
          h('div', { class: 'row', style: { gap: '6px' } }, h('span', { class: 'pt-led ' + (up ? 'up' : 'down') }), h('b', null, ptShortPort(pn))),
          h('span', { class: 'small muted' }, p.ip ? p.ip : (peer ? '-> ' + peer.name : (p.up ? 'Ready' : 'Admin Down')))));
      }
      body.appendChild(h('div', { class: 'pt-phys' },
        h('div', { class: 'pt-phys-card' }, pic.firstChild,
          h('div', null, h('h3', { style: { margin: '0 0 4px' } }, `${dev.name} — ${PT_MODELS[dev.model] ? PT_MODELS[dev.model].desc : dev.model}`),
            h('div', { class: 'small muted' }, `Hostname: ${dev.hostname} · Power: ON · ${Object.keys(dev.ports).length} Interfaces`))),
        h('b', null, 'Hardware Interfaces'),
        portsGrid));
    }

    function drawConfig() {
      const nav = h('div', { class: 'pt-cfg-nav' });
      const pane = h('div', { class: 'pt-cfg-pane' });
      const addNav = (id, lbl) => nav.appendChild(h('div', { class: 'pt-cfg-item' + (cfgPage === id ? ' on' : ''), onclick: () => { cfgPage = id; drawConfigPane(); } }, lbl));
      const drawNav = () => {
        clear(nav);
        nav.appendChild(h('div', { class: 'pt-cfg-grp' }, 'Global'));
        addNav('global', 'Settings');
        if (dev.kind === 'router') {
          nav.appendChild(h('div', { class: 'pt-cfg-grp' }, 'Routing & DHCP'));
          addNav('static', 'Static');
          addNav('ospf', 'OSPF');
          addNav('rip', 'RIP');
          addNav('rdhcp', 'DHCP Pools');
        }
        if (dev.kind === 'switch') {
          nav.appendChild(h('div', { class: 'pt-cfg-grp' }, 'Switching'));
          addNav('vlans', 'VLAN Database');
        }
        nav.appendChild(h('div', { class: 'pt-cfg-grp' }, 'Interface'));
        for (const pn of Object.keys(dev.ports)) if (!/^(Console|RS-232)$/i.test(pn)) addNav('if:' + pn, ptShortPort(pn));
        for (const sn of Object.keys(dev.subifs || {})) addNav('if:' + sn, ptShortPort(sn));
        for (const ln of Object.keys(dev.loopbacks || {})) addNav('if:' + ln, ptShortPort(ln));
        if (dev.kind === 'switch') {
          for (const sn of Object.keys(dev.svis || {})) addNav('svi:' + sn, sn);
        }
      };

      const drawConfigPane = () => {
        drawNav();
        clear(pane);
        if (cfgPage === 'global') {
          const dnInp = h('input', { value: dev.name });
          const hnInp = h('input', { value: dev.hostname });
          const saveBtn = h('button', { class: 'btn primary sm', onclick: () => { dev.name = dnInp.value.trim() || dev.name; dev.hostname = hnInp.value.trim() || dev.hostname; dw.setTitle(`${dev.name} (${dev.model})`); renderCanvas(); } }, 'Apply');
          pane.append(h('b', null, 'Global Settings'),
            h('div', { class: 'pt-form-grid' },
              h('label', null, 'Display Name'), dnInp,
              h('label', null, 'Hostname'), hnInp),
            h('div', null, saveBtn));
          if (!isNet || dev.kind === 'switch') {
            const gwInp = h('input', { value: dev.gw, placeholder: 'e.g. 10.11.11.1' });
            const dnsInp = !isNet ? h('input', { value: dev.dns, placeholder: 'e.g. 10.11.11.2' }) : null;
            pane.append(h('div', { class: 'sep' }), h('b', null, dev.kind === 'switch' ? 'Switch Management Gateway' : 'Gateway / DNS'),
              h('div', { class: 'pt-form-grid' },
                h('label', null, 'Default Gateway'), gwInp,
                dnsInp ? h('label', null, 'DNS Server') : null, dnsInp),
              h('div', null, h('button', { class: 'btn primary sm', onclick: () => {
                dev.gw = gwInp.value.trim();
                if (dnsInp) dev.dns = dnsInp.value.trim();
                ptRecompute(lab); renderCanvas();
              } }, 'Save Gateway')));
          }
        } else if (cfgPage === 'static') {
          const netI = h('input', { placeholder: '192.168.2.0' }), maskI = h('input', { placeholder: '255.255.255.0' }), nhI = h('input', { placeholder: '10.0.0.2 or Gi0/0' });
          const tbl = h('table', { class: 'pt-tbl' }, h('thead', null, h('tr', null, h('th', null, 'Network'), h('th', null, 'Mask'), h('th', null, 'Next Hop / Out'), h('th', null, ''))));
          const tb = h('tbody');
          for (const sr of dev.staticRoutes) {
            tb.appendChild(h('tr', null, h('td', null, sr.net), h('td', null, sr.mask), h('td', null, sr.nextHop || sr.outPort),
              h('td', null, h('button', { class: 'btn sm', onclick: () => { dev.staticRoutes = dev.staticRoutes.filter(x => x !== sr); ptRecompute(lab); drawConfigPane(); } }, 'Remove'))));
          }
          tbl.appendChild(tb);
          pane.append(h('b', null, 'Static Routes'),
            h('div', { class: 'pt-form-grid' }, h('label', null, 'Network'), netI, h('label', null, 'Mask'), maskI, h('label', null, 'Next Hop / Interface'), nhI),
            h('div', null, h('button', { class: 'btn primary sm', onclick: () => {
              const nh = nhI.value.trim();
              if (!isIp(netI.value) || !ptValidMask(maskI.value)) return errBox('Invalid Network or Mask.', dw);
              if (isIp(nh)) dev.staticRoutes.push({ net: netI.value.trim(), mask: maskI.value.trim(), nextHop: nh });
              else {
                const ifs = ptResolveDevInterfaces(dev, nh);
                if (!ifs.length) return errBox('Invalid Next-Hop IP or interface name.', dw);
                dev.staticRoutes.push({ net: netI.value.trim(), mask: maskI.value.trim(), outPort: ifs[0] });
              }
              ptRecompute(lab); drawConfigPane();
            } }, 'Add Route')), tbl);
        } else if (cfgPage === 'ospf') {
          const pidI = h('input', { type: 'number', value: dev.ospf.pid || 1 });
          const netI = h('input', { placeholder: '10.0.0.0' }), wildI = h('input', { placeholder: '0.0.0.3' }), areaI = h('input', { type: 'number', value: 0 });
          const defCk = h('input', { type: 'checkbox', checked: !!dev.ospf.defaultOriginate, onchange: () => { dev.ospf.defaultOriginate = defCk.checked ? 'always' : false; ptRecompute(lab); } });
          const tbl = h('table', { class: 'pt-tbl' }, h('thead', null, h('tr', null, h('th', null, 'Network'), h('th', null, 'Wildcard'), h('th', null, 'Area'), h('th', null, ''))));
          const tb = h('tbody');
          for (const n of dev.ospf.networks) {
            tb.appendChild(h('tr', null, h('td', null, n.net), h('td', null, n.wild), h('td', null, String(n.area)),
              h('td', null, h('button', { class: 'btn sm', onclick: () => { dev.ospf.networks = dev.ospf.networks.filter(x => x !== n); ptRecompute(lab); drawConfigPane(); renderCanvas(); } }, 'Remove'))));
          }
          tbl.appendChild(tb);
          pane.append(h('b', null, 'OSPF Routing'),
            h('label', { class: 'ck' }, defCk, 'Default-information originate (advertise 0.0.0.0/0)'),
            h('div', { class: 'pt-form-grid' }, h('label', null, 'Process ID'), pidI, h('label', null, 'Network'), netI, h('label', null, 'Wildcard Mask'), wildI, h('label', null, 'Area'), areaI),
            h('div', null, h('button', { class: 'btn primary sm', onclick: () => {
              if (!isIp(netI.value) || !isIp(wildI.value)) return errBox('Invalid Network or Wildcard mask.', dw);
              dev.ospf.pid = +pidI.value || 1;
              dev.ospf.networks.push({ net: netI.value.trim(), wild: wildI.value.trim(), area: +areaI.value || 0 });
              ptRecompute(lab); drawConfigPane(); renderCanvas();
            } }, 'Add Network')), tbl);
        } else if (cfgPage === 'rdhcp') {
          dev.dhcpServer = dev.dhcpServer || { excluded: [], pools: [] };
          const nmI = h('input', { placeholder: 'LAN_POOL' }), netI = h('input', { placeholder: '192.168.10.0' }), maskI = h('input', { value: '255.255.255.0' });
          const gwI = h('input', { placeholder: '192.168.10.1' }), dnsI = h('input', { placeholder: '192.168.10.1' });
          const exS = h('input', { placeholder: '192.168.10.1' }), exE = h('input', { placeholder: '192.168.10.10' });
          const tbl = h('table', { class: 'pt-tbl' }, h('thead', null, h('tr', null, h('th', null, 'Pool'), h('th', null, 'Network'), h('th', null, 'Gateway'), h('th', null, 'Leases'), h('th', null, ''))));
          const tb = h('tbody');
          for (const pl of dev.dhcpServer.pools) {
            tb.appendChild(h('tr', null, h('td', null, pl.name), h('td', null, `${pl.net}/${maskBits(pl.mask)}`), h('td', null, pl.gw || '-'), h('td', null, String((pl.leases || []).length)),
              h('td', null, h('button', { class: 'btn sm', onclick: () => { dev.dhcpServer.pools = dev.dhcpServer.pools.filter(x => x !== pl); drawConfigPane(); } }, 'Remove'))));
          }
          tbl.appendChild(tb);
          pane.append(h('b', null, 'IOS Router DHCP Pools'),
            h('div', { class: 'pt-form-grid' },
              h('label', null, 'Pool Name'), nmI, h('label', null, 'Network'), netI, h('label', null, 'Subnet Mask'), maskI,
              h('label', null, 'Default Router'), gwI, h('label', null, 'DNS Server'), dnsI),
            h('div', null, h('button', { class: 'btn primary sm', onclick: () => {
              if (!isIp(netI.value) || !ptValidMask(maskI.value)) return errBox('Invalid Network or Mask.', dw);
              const net = ptNetAddr(netI.value.trim(), maskI.value.trim()), mask = maskI.value.trim();
              dev.dhcpServer.pools.push({
                name: nmI.value.trim() || 'POOL1', net, mask,
                gw: gwI.value.trim(), dns: dnsI.value.trim(),
                startIp: ptN2ip(ip2n(net) + 1), endIp: ptN2ip(ip2n(ptBcastAddr(net, mask)) - 1), leases: [],
              });
              drawConfigPane();
            } }, 'Add DHCP Pool')),
            tbl,
            h('div', { class: 'sep' }),
            h('b', null, 'Excluded IP Ranges'),
            h('div', { class: 'row', style: { gap: '6px' } }, exS, exE, h('button', { class: 'btn sm', onclick: () => {
              if (!isIp(exS.value)) return errBox('Invalid Start IP', dw);
              dev.dhcpServer.excluded.push({ start: exS.value.trim(), end: isIp(exE.value) ? exE.value.trim() : exS.value.trim() });
              drawConfigPane();
            } }, 'Exclude')),
            h('div', { class: 'col' }, dev.dhcpServer.excluded.map(ex => h('div', { class: 'row' },
              h('span', { class: 'mono small' }, `${ex.start} .. ${ex.end}`),
              h('button', { class: 'btn sm', onclick: () => { dev.dhcpServer.excluded = dev.dhcpServer.excluded.filter(x => x !== ex); drawConfigPane(); } }, 'Remove')))));
        } else if (cfgPage === 'rip') {
          const netI = h('input', { placeholder: '10.0.0.0' });
          const ck = h('input', { type: 'checkbox', checked: dev.rip.enabled, onchange: () => { dev.rip.enabled = ck.checked; ptRecompute(lab); } });
          pane.append(h('b', null, 'RIP v2 Routing'), h('label', { class: 'ck' }, ck, 'Enable RIP'),
            h('div', { class: 'row' }, netI, h('button', { class: 'btn primary sm', onclick: () => {
              if (!isIp(netI.value)) return errBox('Invalid network IP', dw);
              dev.rip.enabled = true; dev.rip.networks.push(netI.value.trim()); ptRecompute(lab); drawConfigPane();
            } }, 'Add')),
            h('div', { class: 'col' }, dev.rip.networks.map(n => h('div', { class: 'row' }, h('span', { class: 'mono' }, n), h('button', { class: 'btn sm', onclick: () => { dev.rip.networks = dev.rip.networks.filter(x => x !== n); ptRecompute(lab); drawConfigPane(); } }, 'Remove')))));
        } else if (cfgPage === 'vlans') {
          const idI = h('input', { type: 'number', placeholder: '10' }), nmI = h('input', { placeholder: 'Sales' });
          const tbl = h('table', { class: 'pt-tbl' }, h('thead', null, h('tr', null, h('th', null, 'VLAN ID'), h('th', null, 'Name'), h('th', null, ''))));
          const tb = h('tbody');
          for (const [vid, vn] of Object.entries(dev.vlans)) {
            tb.appendChild(h('tr', null, h('td', null, vid), h('td', null, vn),
              h('td', null, +vid !== 1 ? h('button', { class: 'btn sm', onclick: () => { delete dev.vlans[vid]; drawConfigPane(); } }, 'Remove') : '')));
          }
          tbl.appendChild(tb);
          pane.append(h('b', null, 'VLAN Database'),
            h('div', { class: 'pt-form-grid' }, h('label', null, 'VLAN Number'), idI, h('label', null, 'VLAN Name'), nmI),
            h('div', null, h('button', { class: 'btn primary sm', onclick: () => {
              const v = +idI.value; if (!v || v < 2 || v > 4094) return errBox('VLAN ID must be 2-4094.', dw);
              dev.vlans[v] = nmI.value.trim() || ('VLAN' + v); drawConfigPane();
            } }, 'Add VLAN')), tbl);
        } else if (cfgPage.startsWith('svi:')) {
          const sn = cfgPage.slice(4), sv = dev.svis[sn];
          const upCk = h('input', { type: 'checkbox', checked: sv.up });
          const ipI = h('input', { value: sv.ip, placeholder: '192.168.1.2' });
          const maskI = h('input', { value: sv.mask, placeholder: '255.255.255.0' });
          ptBindAutoMask(ipI, maskI);
          pane.append(h('b', null, `Interface ${sn}`), h('label', { class: 'ck' }, upCk, 'SVI Status: Up (no shutdown)'),
            h('div', { class: 'pt-form-grid' }, h('label', null, 'IPv4 Address'), ipI, h('label', null, 'Subnet Mask'), maskI),
            h('div', null, h('button', { class: 'btn primary sm', onclick: () => {
              const ipV = ipI.value.trim(), mV = maskI.value.trim();
              if (ipV && (!isIp(ipV) || !ptValidMask(mV))) return errBox('Invalid IPv4 address or mask.', dw);
              sv.up = upCk.checked; sv.ip = ipV; sv.mask = ipV ? mV : '';
              ptRecompute(lab); renderCanvas();
            } }, 'Apply')));
        } else if (cfgPage.startsWith('if:')) {
          const pn = cfgPage.slice(3), p = ptPortObj(dev, pn);
          const upCk = h('input', { type: 'checkbox', checked: p.up });
          pane.append(h('b', null, pn), h('label', { class: 'ck' }, upCk, 'Port Status: On (no shutdown)'));
          if (dev.kind === 'switch') {
            const modeSel = selectEl(['access', 'trunk'], p.mode);
            const vlanSel = selectEl(Object.entries(dev.vlans).map(([id, nm]) => [String(id), `${id} - ${nm}`]), String(p.vlan));
            pane.append(h('div', { class: 'pt-form-grid' }, h('label', null, 'Port Mode'), modeSel, h('label', null, 'Access VLAN'), vlanSel),
              h('div', null, h('button', { class: 'btn primary sm', onclick: () => {
                p.up = upCk.checked; p.mode = modeSel.value; p.vlan = +vlanSel.value || 1;
                ptRecompute(lab); renderCanvas();
              } }, 'Apply')));
          } else {
            const isSub = !!(dev.subifs && dev.subifs[pn]);
            const vlanI = isSub ? h('input', { type: 'number', value: p.vlan || 1 }) : null;
            const ipI = h('input', { value: p.ip, placeholder: '10.0.0.1' });
            const maskI = h('input', { value: p.mask, placeholder: '255.255.255.0' });
            ptBindAutoMask(ipI, maskI);
            const helpI = dev.kind === 'router' && !(dev.loopbacks && dev.loopbacks[pn]) ? h('input', { value: p.helper || '', placeholder: 'Optional DHCP relay IP' }) : null;
            pane.append(h('div', { class: 'pt-form-grid' },
              vlanI ? h('label', null, '802.1Q VLAN ID') : null, vlanI,
              h('label', null, 'IPv4 Address'), ipI,
              h('label', null, 'Subnet Mask'), maskI,
              helpI ? h('label', null, 'ip helper-address') : null, helpI),
              h('div', null, h('button', { class: 'btn primary sm', onclick: () => {
                const ipV = ipI.value.trim(), mV = maskI.value.trim();
                if (ipV && (!isIp(ipV) || !ptValidMask(mV))) return errBox('Invalid IPv4 address or subnet mask.', dw);
                if (vlanI) p.vlan = +vlanI.value || 1;
                const prevIp = p.ip;
                p.up = upCk.checked; p.ip = ipV; p.mask = ipV ? mV : '';
                if (helpI) p.helper = helpI.value.trim();
                if (!isNet && ipV) dev.dhcp = false;
                ptRecompute(lab); renderCanvas();
                if (ipV && ipV !== prevIp) ptEmitGratuitousArp(lab, dev, pn, ipV);
              } }, 'Apply')));
          }
        }
      };
      drawConfigPane();
      body.appendChild(h('div', { class: 'pt-cfg-split' }, nav, pane));
    }

    function drawCli() {
      let sess = ui.sessions.get(dev.id);
      if (!sess) { sess = ptIosInit(dev); ui.sessions.set(dev.id, sess); }
      sess.hist = sess.hist || [];
      sess.lines = sess.lines || [
        { txt: `NetOS Router Software, ${dev.model} Software (${dev.name})\nPress Enter or type ? for commands (Tab completes commands, Ctrl+Z exits to #).\n`, cls: 'sys' },
      ];
      const term = h('div', { class: 'pt-cli', tabindex: 0 });
      const pr = h('span');
      const inp = h('input', { spellcheck: 'false', autocomplete: 'off' });
      const row = h('div', { class: 'inrow' }, pr, inp);
      let hi = sess.hist.length;

      const appendLineEl = (txt, cls) => {
        for (const ln of String(txt).split('\n')) term.insertBefore(h('div', { class: 'ln' + (cls ? ' ' + cls : '') }, ln), row);
      };
      const createInlineLine = () => {
        const el = h('div', { class: 'ln' });
        const entry = { txt: '', cls: '' };
        term.insertBefore(el, row);
        sess.lines.push(entry);
        if (sess.lines.length > 400) sess.lines.splice(0, sess.lines.length - 400);
        return {
          append(ch) {
            el.textContent += ch;
            entry.txt += ch;
            term.scrollTop = term.scrollHeight;
          },
        };
      };
      const print = (txt, cls) => {
        appendLineEl(txt, cls);
        sess.lines.push({ txt: String(txt), cls: cls || '' });
        if (sess.lines.length > 400) sess.lines.splice(0, sess.lines.length - 400);
        term.scrollTop = term.scrollHeight;
      };
      const updatePrompt = () => { pr.textContent = ptIosPrompt(dev, sess) + ' '; term.scrollTop = term.scrollHeight; };

      term.appendChild(row);
      for (const item of sess.lines) appendLineEl(item.txt, item.cls);
      updatePrompt();

      term.addEventListener('click', () => { if (!window.getSelection || !window.getSelection().toString()) inp.focus(); });
      inp.addEventListener('keydown', e => {
        if (e.key === 'Delete' || e.key === 'Escape') e.stopPropagation();
        const selTxt = window.getSelection && window.getSelection().toString();
        if ((e.ctrlKey || e.metaKey) && lc(e.key) === 'c' && !selTxt && ui.simState && ui.simState.simHooks && !ui.simState.simHooks.finished) {
          e.preventDefault(); e.stopPropagation();
          flushSimCli(true);
          return;
        }
        if ((e.ctrlKey || e.metaKey) && lc(e.key) === 'z') {
          e.preventDefault();
          e.stopPropagation();
          if (sess.mode !== 'user' && sess.mode !== 'priv') {
            print(ptIosPrompt(dev, sess) + ' ' + inp.value + '^Z');
            inp.value = '';
            for (const ln of ptIosExec(lab, dev, sess, 'end', () => { dw.setTitle(`${dev.name} (${dev.model})`); renderCanvas(); })) print(ln, 'sys');
            updatePrompt();
          }
          return;
        }
        if (e.key === 'Tab') {
          e.preventDefault();
          e.stopPropagation();
          const comp = ptIosComplete(dev, sess, inp.value);
          if (comp.completed != null) inp.value = comp.completed;
          if (comp.choices && comp.choices.length > 1) {
            print(ptIosPrompt(dev, sess) + ' ' + inp.value);
            print(comp.choices.join('   '), 'sys');
          }
          return;
        }
        if (e.key === 'ArrowUp') { e.preventDefault(); if (sess.hist.length) { hi = Math.max(0, hi - 1); inp.value = sess.hist[hi] || ''; } return; }
        if (e.key === 'ArrowDown') { e.preventDefault(); hi = Math.min(sess.hist.length, hi + 1); inp.value = sess.hist[hi] || ''; return; }
        if (e.key === '?') {
          e.preventDefault();
          const cur = inp.value;
          print(ptIosPrompt(dev, sess) + ' ' + cur + '?');
          for (const ln of ptIosExec(lab, dev, sess, cur.trim() ? cur.trim() : '?')) print(ln);
          updatePrompt();
          return;
        }
        if (e.key !== 'Enter') return;
        const line = inp.value; inp.value = '';
        print(ptIosPrompt(dev, sess) + ' ' + line);
        if (line.trim()) { sess.hist.push(line); hi = sess.hist.length; }
        ui.activeCliSink = { print, createInlineLine, updatePrompt };
        let res;
        try {
          res = ptIosExec(lab, dev, sess, line, () => { dw.setTitle(`${dev.name} (${dev.model})`); renderCanvas(); });
        } finally {
          ui.activeCliSink = null;
        }
        for (const ln of res) print(ln, ln.startsWith('%') && !ln.includes('SYS-5') && !ln.includes('LINK-5') ? 'err' : ln.startsWith('%') ? 'sys' : '');
        updatePrompt();
      });

      body.appendChild(term);
      setTimeout(() => inp.focus(), 40);
    }

    function drawServices() {
      const nav = h('div', { class: 'pt-cfg-nav' });
      const pane = h('div', { class: 'pt-cfg-pane' });
      const drawSvc = () => {
        clear(nav);
        for (const [k, l] of [['dhcp', 'DHCP'], ['dns', 'DNS'], ['http', 'HTTP']]) {
          nav.appendChild(h('div', { class: 'pt-cfg-item' + (svcPage === k ? ' on' : ''), onclick: () => { svcPage = k; drawSvc(); } }, l));
        }
        clear(pane);
        const s = dev.services;
        if (svcPage === 'dhcp') {
          const enCk = h('input', { type: 'checkbox', checked: s.dhcp.enabled, onchange: () => { s.dhcp.enabled = enCk.checked; } });
          const pl = s.dhcp.pools[0] || { name: 'serverPool', net: '10.11.11.0', mask: '255.255.255.0', gw: '', dns: '', startIp: '10.11.11.21', endIp: '10.11.11.255', leases: [] };
          const nmI = h('input', { value: pl.name }), gwI = h('input', { value: pl.gw }), dnsI = h('input', { value: pl.dns });
          const stI = h('input', { value: pl.startIp }), endI = h('input', { value: pl.endIp }), maskI = h('input', { value: pl.mask });
          const tbl = h('table', { class: 'pt-tbl' }, h('thead', null, h('tr', null, h('th', null, 'Pool Name'), h('th', null, 'Gateway'), h('th', null, 'Start IP'), h('th', null, 'Mask'), h('th', null, 'Leases'))));
          const tb = h('tbody');
          for (const x of s.dhcp.pools) tb.appendChild(h('tr', null, h('td', null, x.name), h('td', null, x.gw || '-'), h('td', null, x.startIp), h('td', null, x.mask), h('td', null, String((x.leases || []).length))));
          tbl.appendChild(tb);
          pane.append(h('b', null, 'DHCP Server'), h('label', { class: 'ck' }, enCk, 'Service On'),
            h('div', { class: 'pt-form-grid' },
              h('label', null, 'Pool Name'), nmI, h('label', null, 'Default Gateway'), gwI,
              h('label', null, 'DNS Server'), dnsI, h('label', null, 'Start IP Address'), stI,
              h('label', null, 'End IP Address'), endI, h('label', null, 'Subnet Mask'), maskI),
            h('div', null, h('button', { class: 'btn primary sm', onclick: () => {
              if (!isIp(stI.value) || !ptValidMask(maskI.value)) return errBox('Invalid Start IP or Mask.', dw);
              const np = { name: nmI.value.trim() || 'pool', net: ptNetAddr(stI.value.trim(), maskI.value.trim()), mask: maskI.value.trim(), gw: gwI.value.trim(), dns: dnsI.value.trim(), startIp: stI.value.trim(), endIp: endI.value.trim() || stI.value.trim(), leases: pl.leases || [] };
              const idx = s.dhcp.pools.findIndex(x => x.name === np.name);
              if (idx >= 0) s.dhcp.pools[idx] = np; else s.dhcp.pools.push(np);
              drawSvc();
            } }, 'Save Pool')), tbl);
        } else if (svcPage === 'dns') {
          const enCk = h('input', { type: 'checkbox', checked: s.dns.enabled, onchange: () => { s.dns.enabled = enCk.checked; } });
          const nmI = h('input', { placeholder: 'server.lan' }), ipI = h('input', { placeholder: '10.11.11.2' });
          const tbl = h('table', { class: 'pt-tbl' }, h('thead', null, h('tr', null, h('th', null, 'Name'), h('th', null, 'Type'), h('th', null, 'Address'), h('th', null, ''))));
          const tb = h('tbody');
          for (const r of s.dns.records) tb.appendChild(h('tr', null, h('td', null, r.name), h('td', null, 'A'), h('td', null, r.ip), h('td', null, h('button', { class: 'btn sm', onclick: () => { s.dns.records = s.dns.records.filter(x => x !== r); drawSvc(); } }, 'Delete'))));
          tbl.appendChild(tb);
          pane.append(h('b', null, 'DNS Service'), h('label', { class: 'ck' }, enCk, 'DNS Service On'),
            h('div', { class: 'pt-form-grid' }, h('label', null, 'Name'), nmI, h('label', null, 'IPv4 Address'), ipI),
            h('div', null, h('button', { class: 'btn primary sm', onclick: () => {
              if (!nmI.value.trim() || !isIp(ipI.value.trim())) return errBox('Invalid hostname or IP.', dw);
              s.dns.records.push({ name: nmI.value.trim(), ip: ipI.value.trim() }); drawSvc();
            } }, 'Add Record')), tbl);
        } else {
          const enCk = h('input', { type: 'checkbox', checked: s.http.enabled, onchange: () => { s.http.enabled = enCk.checked; } });
          const ta = h('textarea', { class: 'inp', rows: 8, style: { width: '100%', fontFamily: 'var(--mono)' } });
          ta.value = s.http.html || '';
          pane.append(h('b', null, 'HTTP Server'), h('label', { class: 'ck' }, enCk, 'HTTP On (Port 80)'), ta,
            h('div', null, h('button', { class: 'btn primary sm', onclick: () => { s.http.html = ta.value; infoBox('HTTP page saved.', dw); } }, 'Save HTML')));
        }
      };
      drawSvc();
      body.appendChild(h('div', { class: 'pt-cfg-split' }, nav, pane));
    }

    function drawDesktop() {
      const wrap = h('div', { class: 'pt-desk-wrap' });
      const p0 = dev.ports.FastEthernet0 || Object.values(dev.ports)[0];
      if (!deskApp) {
        const grid = h('div', { class: 'pt-desk-grid' });
        const mkTile = (ic, label, key) => h('div', { class: 'pt-desk-app', onclick: () => { deskApp = key; drawAll(); } }, icon(ic), h('span', null, label));
        grid.append(
          mkTile('ethernet', 'IP Configuration', 'ipcfg'),
          mkTile('cmd', 'Command Prompt', 'cmd'),
          (dev.kind === 'pc' || dev.kind === 'laptop') ? mkTile('wt', 'Terminal', 'term') : null,
          mkTile('edge', 'Web Browser', 'web'));
        wrap.appendChild(grid);
        body.appendChild(wrap);
        return;
      }
      wrap.appendChild(h('div', { class: 'pt-desk-subbar' },
        h('button', { class: 'btn sm', onclick: () => { deskApp = null; drawAll(); } }, '← Desktop'),
        h('span', null, deskApp === 'ipcfg' ? 'IP Configuration' : deskApp === 'cmd' ? 'Command Prompt' : deskApp === 'term' ? 'Terminal (RS-232 Console)' : 'Web Browser')));

      if (deskApp === 'ipcfg') {
        const rDhcp = h('input', { type: 'radio', name: 'ipm_' + dev.id, checked: dev.dhcp });
        const rStat = h('input', { type: 'radio', name: 'ipm_' + dev.id, checked: !dev.dhcp });
        const ipI = h('input', { value: p0.ip, disabled: dev.dhcp });
        const maskI = h('input', { value: p0.mask, disabled: dev.dhcp });
        const gwI = h('input', { value: dev.gw, disabled: dev.dhcp });
        const dnsI = h('input', { value: dev.dns, disabled: dev.dhcp });
        const msg = h('div', { class: 'small muted' }, dev.dhcp ? 'DHCP configured.' : 'Static configuration.');
        ptBindAutoMask(ipI, maskI);

        const applyStatic = () => {
          if (dev.dhcp) return;
          const ipV = ipI.value.trim(), mV = maskI.value.trim() || ptDefaultMaskForIp(ipI.value.trim()), gwV = gwI.value.trim(), dV = dnsI.value.trim();
          if (ipV && mV && !maskI.value.trim()) maskI.value = mV;
          if (ipV && (!isIp(ipV) || !ptValidMask(mV))) { msg.textContent = 'Invalid IP or Subnet Mask.'; return; }
          if (gwV && !isIp(gwV)) { msg.textContent = 'Invalid Gateway IP.'; return; }
          if (dV && !isIp(dV)) { msg.textContent = 'Invalid DNS IP.'; return; }
          const prevIp = p0.ip;
          p0.ip = ipV; p0.mask = ipV ? mV : ''; dev.gw = gwV; dev.dns = dV;
          ptRecompute(lab); renderCanvas();
          if (ipV && ipV !== prevIp) ptEmitGratuitousArp(lab, dev, p0.name, ipV);
          msg.textContent = 'Static IP saved.';
        };
        rDhcp.addEventListener('change', () => {
          if (!rDhcp.checked) return;
          dev.dhcp = true;
          ipI.disabled = maskI.disabled = gwI.disabled = dnsI.disabled = true;
          msg.textContent = 'Requesting IP address...';
          const r = ptDhcpRequest(lab, dev, { silent: true });
          const pduRec = ptBuildDhcpPdu(lab, dev, r);
          ptEmitCapture(pduRec.trace, pduRec);
          if (ui.simMode && pduRec.trace && pduRec.trace.osiEvents && pduRec.trace.osiEvents.length) {
            const lease = { ip: p0.ip, mask: p0.mask, gw: dev.gw, dns: dev.dns };
            p0.ip = ''; p0.mask = ''; dev.gw = ''; dev.dns = '';
            ptRecompute(lab); renderCanvas();
            ipI.value = ''; maskI.value = ''; gwI.value = ''; dnsI.value = '';
            msg.textContent = 'Requesting IP via DHCP (Simulation Mode — use Step ▶ / ▶ Play)...';
            let applied = false;
            const applyLease = aborted => {
              if (applied) return;
              applied = true;
              if (!aborted) {
                p0.ip = lease.ip; p0.mask = lease.mask; dev.gw = lease.gw; dev.dns = lease.dns;
                ptRecompute(lab); renderCanvas();
                ipI.value = p0.ip; maskI.value = p0.mask; gwI.value = dev.gw; dnsI.value = dev.dns;
                msg.textContent = r.ok ? `DHCP request successful (${r.ip} from ${r.server}).` : r.msg;
              } else {
                msg.textContent = 'DHCP request aborted.';
              }
            };
            startSimulationForPdu(pduRec, {
              onStep(k, ev, total) { if (k >= total - 1) applyLease(false); },
              onFlush(aborted) { applyLease(aborted); },
            });
            if (pduRec.trace.osiEvents.length <= 1) applyLease(false);
          } else {
            pushPduRows(ptBuildPacketRows(pduRec));
            renderPduTable();
            if (pduRec.trace) animatePacketTrace(pduRec.trace, pduRec);
            ipI.value = p0.ip; maskI.value = p0.mask; gwI.value = dev.gw; dnsI.value = dev.dns;
            msg.textContent = r.ok ? `DHCP request successful (${r.ip} from ${r.server}).` : r.msg;
            renderCanvas();
          }
        });
        rStat.addEventListener('change', () => {
          if (!rStat.checked) return;
          dev.dhcp = false;
          ipI.disabled = maskI.disabled = gwI.disabled = dnsI.disabled = false;
          msg.textContent = 'Static configuration.';
        });
        wrap.appendChild(h('div', { style: { padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' } },
          h('div', { class: 'row', style: { gap: '18px' } }, h('label', { class: 'ck' }, rDhcp, 'DHCP'), h('label', { class: 'ck' }, rStat, 'Static')),
          h('div', { class: 'pt-form-grid' },
            h('label', null, 'IPv4 Address'), ipI,
            h('label', null, 'Subnet Mask'), maskI,
            h('label', null, 'Default Gateway'), gwI,
            h('label', null, 'DNS Server'), dnsI),
          h('div', { class: 'row' }, h('button', { class: 'btn primary sm', onclick: applyStatic }, 'Apply Static')),
          msg));
      } else if (deskApp === 'term') {
        const conLink = lab.links.find(l => l.cable === 'console' && (l.a === dev.id || l.b === dev.id));
        const oth = conLink ? ptOtherEnd(conLink, dev.id) : null;
        const targetDev = oth ? lab.devices.find(d => d.id === oth.devId) : null;
        const canConsole = targetDev && (targetDev.kind === 'router' || targetDev.kind === 'switch') && ptConsoleLinkUp(lab, conLink);
        if (!canConsole) {
          wrap.appendChild(h('div', { style: { padding: '18px', display: 'flex', flexDirection: 'column', gap: '12px' } },
            h('b', null, 'RS-232 Serial Console Configuration'),
            h('div', { class: 'pt-form-grid' },
              h('label', null, 'Bits per second'), h('span', null, '9600'),
              h('label', null, 'Data bits'), h('span', null, '8'),
              h('label', null, 'Parity'), h('span', null, 'None'),
              h('label', null, 'Stop bits'), h('span', null, '1')),
            h('div', { class: 'small muted' }, 'No active Console cable connected to RS-232. Select the Console (blue) cable in the palette and connect this device\'s RS-232 port to a Router or Switch Console port.')));
        } else {
          let sess = ui.sessions.get(targetDev.id);
          if (!sess) { sess = ptIosInit(targetDev); ui.sessions.set(targetDev.id, sess); }
          sess.hist = sess.hist || [];
          sess.lines = sess.lines || [
            { txt: `Connected via RS-232 (9600 8-N-1) -> ${targetDev.name} [Console]\nNetOS Router Software, ${targetDev.model} Software (${targetDev.name})\n`, cls: 'sys' },
          ];
          const term = h('div', { class: 'pt-cli', tabindex: 0 });
          const pr = h('span');
          const inp = h('input', { spellcheck: 'false', autocomplete: 'off' });
          const row = h('div', { class: 'inrow' }, pr, inp);
          let hi = sess.hist.length;
          const appendLineEl = (txt, cls) => {
            for (const ln of String(txt).split('\n')) term.insertBefore(h('div', { class: 'ln' + (cls ? ' ' + cls : '') }, ln), row);
          };
          const createInlineLine = () => {
            const el = h('div', { class: 'ln' });
            const entry = { txt: '', cls: '' };
            term.insertBefore(el, row);
            sess.lines.push(entry);
            if (sess.lines.length > 400) sess.lines.splice(0, sess.lines.length - 400);
            return { append(ch) { el.textContent += ch; entry.txt += ch; term.scrollTop = term.scrollHeight; } };
          };
          const print = (txt, cls) => {
            appendLineEl(txt, cls);
            sess.lines.push({ txt: String(txt), cls: cls || '' });
            if (sess.lines.length > 400) sess.lines.splice(0, sess.lines.length - 400);
            term.scrollTop = term.scrollHeight;
          };
          const updatePrompt = () => { pr.textContent = ptIosPrompt(targetDev, sess) + ' '; term.scrollTop = term.scrollHeight; };
          term.appendChild(row);
          for (const item of sess.lines) appendLineEl(item.txt, item.cls);
          updatePrompt();
          term.addEventListener('click', () => { if (!window.getSelection || !window.getSelection().toString()) inp.focus(); });
          inp.addEventListener('keydown', e => {
            if (e.key === 'Delete' || e.key === 'Escape') e.stopPropagation();
            const selTxt = window.getSelection && window.getSelection().toString();
            if ((e.ctrlKey || e.metaKey) && lc(e.key) === 'c' && !selTxt && ui.simState && ui.simState.simHooks && !ui.simState.simHooks.finished) {
              e.preventDefault(); e.stopPropagation();
              flushSimCli(true);
              return;
            }
            if ((e.ctrlKey || e.metaKey) && lc(e.key) === 'z') {
              e.preventDefault(); e.stopPropagation();
              if (sess.mode !== 'user' && sess.mode !== 'priv') {
                print(ptIosPrompt(targetDev, sess) + ' ' + inp.value + '^Z');
                inp.value = '';
                for (const ln of ptIosExec(lab, targetDev, sess, 'end', () => { renderCanvas(); refreshOpenDialogs(); })) print(ln, 'sys');
                updatePrompt();
              }
              return;
            }
            if (e.key === 'Tab') {
              e.preventDefault(); e.stopPropagation();
              const comp = ptIosComplete(targetDev, sess, inp.value);
              if (comp.completed != null) inp.value = comp.completed;
              if (comp.choices && comp.choices.length > 1) {
                print(ptIosPrompt(targetDev, sess) + ' ' + inp.value);
                print(comp.choices.join('   '), 'sys');
              }
              return;
            }
            if (e.key === 'ArrowUp') { e.preventDefault(); if (sess.hist.length) { hi = Math.max(0, hi - 1); inp.value = sess.hist[hi] || ''; } return; }
            if (e.key === 'ArrowDown') { e.preventDefault(); hi = Math.min(sess.hist.length, hi + 1); inp.value = sess.hist[hi] || ''; return; }
            if (e.key === '?') {
              e.preventDefault();
              const cur = inp.value;
              print(ptIosPrompt(targetDev, sess) + ' ' + cur + '?');
              for (const ln of ptIosExec(lab, targetDev, sess, cur.trim() ? cur.trim() : '?')) print(ln);
              updatePrompt();
              return;
            }
            if (e.key !== 'Enter') return;
            const line = inp.value; inp.value = '';
            print(ptIosPrompt(targetDev, sess) + ' ' + line);
            if (line.trim()) { sess.hist.push(line); hi = sess.hist.length; }
            ui.activeCliSink = { print, createInlineLine, updatePrompt };
            let res;
            try {
              res = ptIosExec(lab, targetDev, sess, line, () => { renderCanvas(); refreshOpenDialogs(); });
            } finally {
              ui.activeCliSink = null;
            }
            for (const ln of res) print(ln, ln.startsWith('%') && !ln.includes('SYS-5') && !ln.includes('LINK-5') ? 'err' : ln.startsWith('%') ? 'sys' : '');
            updatePrompt();
          });
          wrap.appendChild(term);
          setTimeout(() => inp.focus(), 40);
        }
      } else if (deskApp === 'cmd') {
        const term = h('div', { class: 'pt-cli', tabindex: 0 });
        const pr = h('span', null, `C:\\> `);
        const inp = h('input', { spellcheck: 'false', autocomplete: 'off' });
        const row = h('div', { class: 'inrow' }, pr, inp);
        const hist = []; let hi = 0;
        const print = s => { for (const ln of String(s).split('\n')) term.insertBefore(h('div', { class: 'ln' }, ln), row); term.scrollTop = term.scrollHeight; };
        term.appendChild(row);
        print('Packet Tracer PC Command Line 1.0\nType: ipconfig, ipconfig /renew, ping <ip|host>, tracert <ip>, arp -a, route print, nslookup <host>\n');
        term.addEventListener('click', () => { if (!window.getSelection || !window.getSelection().toString()) inp.focus(); });
        inp.addEventListener('keydown', e => {
          if (e.key === 'Delete' || e.key === 'Escape') e.stopPropagation();
          const selTxt = window.getSelection && window.getSelection().toString();
          if ((e.ctrlKey || e.metaKey) && lc(e.key) === 'c' && !selTxt && ui.simState && ui.simState.simHooks && !ui.simState.simHooks.finished) {
            e.preventDefault(); e.stopPropagation();
            print('^C');
            flushSimCli(true);
            return;
          }
          if (e.key === 'ArrowUp') { e.preventDefault(); if (hist.length) { hi = Math.max(0, hi - 1); inp.value = hist[hi] || ''; } return; }
          if (e.key === 'ArrowDown') { e.preventDefault(); hi = Math.min(hist.length, hi + 1); inp.value = hist[hi] || ''; return; }
          if (e.key !== 'Enter') return;
          const line = inp.value.trim(); inp.value = '';
          print('C:\\> ' + line);
          if (!line) return;
          hist.push(line); hi = hist.length;
          const parts = line.split(/\s+/), cmd = lc(parts[0]);
          if (cmd === 'cls') { while (term.firstChild !== row) term.removeChild(term.firstChild); return; }
          if (cmd === 'exit') { deskApp = null; drawAll(); return; }
          if (cmd === 'ipconfig') {
            const arg = lc(parts[1] || '');
            if (arg === '/release') {
              if (p0.ip && ptPortLineUp(lab, dev, p0.name) && typeof pktCapture === 'function') {
                const srvIp = dev._dhcpServerIp || '255.255.255.255';
                pktCapture({
                  iface: 'Packet Tracer', device: dev.name, proto: 'DHCP', l4Proto: 'UDP',
                  srcIp: p0.ip, srcPort: 68, dstIp: srvIp, dstPort: 67,
                  srcMac: p0.mac, dstMac: dev._dhcpServerMac || 'FF-FF-FF-FF-FF-FF', ttl: 128, len: 300,
                  info: `[${dev.name}] DHCP Release - Releasing ${p0.ip}`,
                  payload: `DHCP Message Type: DHCP Release (7)\nClient IP Address: ${p0.ip}\nClient MAC Address: ${p0.mac}\nServer Identifier: ${srvIp}`,
                });
              }
              p0.ip = ''; p0.mask = ''; dev.gw = ''; dev.dns = ''; ptRecompute(lab); renderCanvas();
            }
            if (arg === '/renew') {
              const r = ptDhcpRequest(lab, dev, { silent: true });
              const pduRec = ptBuildDhcpPdu(lab, dev, r);
              ptEmitCapture(pduRec.trace, pduRec);
              if (ui.simMode && pduRec.trace && pduRec.trace.osiEvents && pduRec.trace.osiEvents.length) {
                const lease = { ip: p0.ip, mask: p0.mask, gw: dev.gw, dns: dev.dns };
                p0.ip = ''; p0.mask = ''; dev.gw = ''; dev.dns = '';
                ptRecompute(lab); renderCanvas();
                print('Renewing IP address via DHCP...');
                pr.textContent = '(Simulation) C:\\> ';
                let finished = false;
                const finishRenew = aborted => {
                  if (finished) return;
                  finished = true;
                  if (!aborted) {
                    p0.ip = lease.ip; p0.mask = lease.mask; dev.gw = lease.gw; dev.dns = lease.dns;
                    ptRecompute(lab); renderCanvas();
                    if (!r.ok) print(r.msg);
                    print(`\nFastEthernet0 Connection:\n   Connection-specific DNS Suffix  . :\n   Physical Address. . . . . . . . . : ${p0.mac}\n   DHCP Enabled. . . . . . . . . . . : ${dev.dhcp ? 'Yes' : 'No'}\n   IPv4 Address. . . . . . . . . . . : ${p0.ip || '0.0.0.0'}\n   Subnet Mask . . . . . . . . . . . : ${p0.mask || '0.0.0.0'}\n   Default Gateway . . . . . . . . . : ${dev.gw || '0.0.0.0'}\n   DNS Servers . . . . . . . . . . . : ${dev.dns || '0.0.0.0'}\n`);
                  } else {
                    print('DHCP renewal aborted.');
                  }
                  pr.textContent = 'C:\\> ';
                };
                startSimulationForPdu(pduRec, {
                  onStep(k, ev, total) { if (k >= total - 1) finishRenew(false); },
                  onFlush(aborted) { finishRenew(aborted); },
                });
                if (pduRec.trace.osiEvents.length <= 1) finishRenew(false);
                return;
              }
              pushPduRows(ptBuildPacketRows(pduRec));
              renderPduTable();
              if (pduRec.trace) animatePacketTrace(pduRec.trace, pduRec);
              renderCanvas();
              if (!r.ok) print(r.msg);
            }
            print(`\nFastEthernet0 Connection:\n   Connection-specific DNS Suffix  . :\n   Physical Address. . . . . . . . . : ${p0.mac}\n   DHCP Enabled. . . . . . . . . . . : ${dev.dhcp ? 'Yes' : 'No'}\n   IPv4 Address. . . . . . . . . . . : ${p0.ip || '0.0.0.0'}\n   Subnet Mask . . . . . . . . . . . : ${p0.mask || '0.0.0.0'}\n   Default Gateway . . . . . . . . . : ${dev.gw || '0.0.0.0'}\n   DNS Servers . . . . . . . . . . . : ${dev.dns || '0.0.0.0'}\n`);
            return;
          }
          if (cmd === 'ping') {
            let count = 4, target = null;
            for (let i = 1; i < parts.length; i++) {
              if (lc(parts[i]) === '-n' && parts[i + 1]) { count = clamp(parseInt(parts[++i], 10) || 4, 1, 8); }
              else if (!parts[i].startsWith('-')) { target = parts[i]; }
            }
            if (!target) { print('Usage: ping [-n count] target_name'); return; }
            const d = ptDnsLookup(lab, dev, target);
            if (d.trace) ptEmitCapture(d.trace, { type: 'DNS' });
            if (!d.ok) { print(`Ping request could not find host ${target}. Please check the name and try again.`); return; }
            const r = ptTracePacket(lab, dev.id, d.ip);
            print(`\nPinging ${target} [${d.ip}] with 32 bytes of data:`);
            if (ui.simMode) {
              const simTrace = ptRepeatTraceForPing(r, count);
              const baseLen = (r.osiEvents || []).length || 1;
              let sent = 0, recv = 0;
              const emitRound = idx => {
                if (r.ok) {
                  print(`Reply from ${d.ip}: bytes=32 time=${r.rtt + (idx % 2)}ms TTL=${Math.max(1, 128 - r.hops.length)}`);
                  recv++;
                } else {
                  print(r.reason);
                }
                sent++;
              };
              const finish = aborted => {
                if (!aborted) { while (sent < count) emitRound(sent); }
                const lost = sent - recv;
                const pct = sent ? Math.round((lost / sent) * 100) : 0;
                print(`\nPing statistics for ${d.ip}:\n    Packets: Sent = ${sent}, Received = ${recv}, Lost = ${lost} (${pct}% loss)\n`);
                pr.textContent = 'C:\\> ';
              };
              pr.textContent = '(Simulation) C:\\> ';
              dispatchTrafficPdu(dev, target, r, {
                type: 'ICMP', dstIp: d.ip, simTrace,
                simHooks: {
                  onStep(k, ev, total) {
                    if (baseLen === 1) {
                      const targetSent = k >= total - 1 ? count : k;
                      while (sent < targetSent) emitRound(sent);
                    } else if (ev && ev._roundEnd) {
                      while (sent <= ev._round) emitRound(sent);
                    }
                    if (sent >= count || k >= total - 1) {
                      if (ui.simState && ui.simState.simHooks) ui.simState.simHooks.finished = true;
                      finish(false);
                    }
                  },
                  onFlush(aborted) { finish(aborted); },
                },
              });
              return;
            }
            dispatchTrafficPdu(dev, target, r, { type: 'ICMP', dstIp: d.ip });
            if (r.ok) {
              for (let i = 0; i < count; i++) print(`Reply from ${d.ip}: bytes=32 time=${r.rtt + (i % 2)}ms TTL=${Math.max(1, 128 - r.hops.length)}`);
              print(`\nPing statistics for ${d.ip}:\n    Packets: Sent = ${count}, Received = ${count}, Lost = 0 (0% loss)\n`);
            } else {
              for (let i = 0; i < count; i++) print(r.reason);
              print(`\nPing statistics for ${d.ip}:\n    Packets: Sent = ${count}, Received = 0, Lost = ${count} (100% loss)\n`);
            }
            return;
          }
          if (cmd === 'tracert' || cmd === 'traceroute') {
            const target = parts.slice(1).find(x => !x.startsWith('-'));
            if (!target) { print('Usage: tracert target_name'); return; }
            const d = ptDnsLookup(lab, dev, target);
            if (d.trace) ptEmitCapture(d.trace, { type: 'DNS' });
            if (!d.ok) { print(`Unable to resolve target system name ${target}.`); return; }
            const r = ptTracePacket(lab, dev.id, d.ip);
            print(`\nTracing route to ${target} [${d.ip}] over a maximum of 30 hops:\n`);
            if (ui.simMode) {
              const hops = r.hops || [];
              let hopPrinted = 0;
              const finish = aborted => {
                if (!aborted) {
                  while (hopPrinted < hops.length) {
                    const hh = hops[hopPrinted++];
                    print(`  ${String(hopPrinted).padStart(2)}    ${hh.ms} ms    ${hh.ms} ms    ${hh.ms + 1} ms  ${hh.ip} (${hh.dev.name})`);
                  }
                  if (!r.ok) print(`  ${hops.length + 1}    *        *        *     ${r.reason}`);
                  print('\nTrace complete.\n');
                }
                pr.textContent = 'C:\\> ';
              };
              pr.textContent = '(Simulation) C:\\> ';
              dispatchTrafficPdu(dev, target, r, {
                type: 'ICMP', dstIp: d.ip, okMsg: `Traced ${hops.length} hop(s)`,
                simHooks: {
                  onStep(k, ev, total) {
                    while (hopPrinted < hops.length && ev && ev.devId === hops[hopPrinted].dev.id) {
                      const hh = hops[hopPrinted++];
                      print(`  ${String(hopPrinted).padStart(2)}    ${hh.ms} ms    ${hh.ms} ms    ${hh.ms + 1} ms  ${hh.ip} (${hh.dev.name})`);
                    }
                    if (k >= total - 1) {
                      if (ui.simState && ui.simState.simHooks) ui.simState.simHooks.finished = true;
                      finish(false);
                    }
                  },
                  onFlush(aborted) { finish(aborted); },
                },
              });
              return;
            }
            dispatchTrafficPdu(dev, target, r, { type: 'ICMP', dstIp: d.ip, okMsg: `Traced ${r.hops.length} hop(s)` });
            r.hops.forEach((h, i) => print(`  ${String(i + 1).padStart(2)}    ${h.ms} ms    ${h.ms} ms    ${h.ms + 1} ms  ${h.ip} (${h.dev.name})`));
            if (!r.ok) print(`  ${r.hops.length + 1}    *        *        *     ${r.reason}`);
            print('\nTrace complete.\n');
            return;
          }
          if (cmd === 'arp') {
            if (lc(parts[1] || '') === '-d') {
              dev.arpTable = {};
              print('ARP cache cleared.');
              return;
            }
            ptPruneExpiredArp(dev);
            const ents = Object.entries(dev.arpTable || {});
            print(`\nInterface: ${p0.ip || '0.0.0.0'} --- 0x1`);
            if (!ents.length) { print('  No ARP Entries Found.\n'); return; }
            print('  Internet Address      Physical Address      Type');
            for (const [ip, ent] of ents) print(`  ${ip.padEnd(22)}${(ent.mac || '').padEnd(22)}dynamic`);
            print('');
            return;
          }
          if (cmd === 'route' && lc(parts[1] || '') === 'print') {
            ptRecompute(lab);
            print('\nIPv4 Route Table\n===========================================================================');
            print('Network Destination        Netmask          Gateway       Interface  Metric');
            for (const rt of (dev._rt || [])) {
              print(`${rt.net.padEnd(27)}${rt.mask.padEnd(17)}${(rt.nextHop || 'On-link').padEnd(14)}${(p0.ip || '0.0.0.0').padEnd(11)}${rt.metric + 1}`);
            }
            print('===========================================================================\n');
            return;
          }
          if (cmd === 'nslookup' && parts[1]) {
            const d = ptDnsLookup(lab, dev, parts[1]);
            if (d.trace) dispatchTrafficPdu(dev, dev.dns || parts[1], d.trace, { type: 'DNS', dstIp: dev.dns, okMsg: d.ok ? `Resolved ${d.ip}` : d.reason });
            if (!d.ok) print(`*** ${d.reason}`);
            else print(`Server:  ${d.server || dev.dns}\nAddress:  ${dev.dns}\n\nName:    ${parts[1]}\nAddress:  ${d.ip}\n`);
            return;
          }
          if (cmd === 'help') { print('Commands: ipconfig [/release|/renew], ping [-n count] <ip|host>, tracert <ip|host>, arp -a, route print, nslookup <host>, cls, exit'); return; }
          print(`'${parts[0]}' is not recognized as an internal or external command.`);
        });
        wrap.appendChild(term);
        setTimeout(() => inp.focus(), 40);
      } else if (deskApp === 'web') {
        const urlI = h('input', { style: { flex: 1 }, placeholder: 'http://10.11.11.2 or http://intranet.local' });
        const frame = h('div', { class: 'pt-web-frame' }, h('p', { class: 'muted' }, 'Enter a URL or Server IP above and click Go.'));
        const go = () => {
          const res = ptHttpFetch(lab, dev, urlI.value);
          if (res.dnsTrace) ptEmitCapture(res.dnsTrace, { type: 'DNS' });
          if (res.trace) {
            dispatchTrafficPdu(dev, urlI.value.trim(), res.trace, { type: 'HTTP', dstIp: res.ip, okMsg: res.ok ? 'HTTP 200 OK' : res.reason });
          } else if (res.dnsTrace) {
            dispatchTrafficPdu(dev, dev.dns || urlI.value.trim(), res.dnsTrace, { type: 'DNS', dstIp: dev.dns, skipEmit: true, okMsg: res.reason });
          }
          clear(frame);
          if (!res.ok) frame.appendChild(h('div', { style: { color: '#c42b1c' } }, h('h3', null, 'Cannot Reach Page'), h('p', null, res.reason)));
          else frame.innerHTML = res.html;
        };
        urlI.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
        wrap.append(h('div', { class: 'pt-web-bar' }, urlI, h('button', { class: 'btn primary sm', onclick: go }, 'Go')), frame);
      }
      body.appendChild(wrap);
    }

    function drawAll() {
      drawTabs();
      clear(body);
      if (curTab === 'phys') drawPhysical();
      else if (curTab === 'cfg') drawConfig();
      else if (curTab === 'cli') drawCli();
      else if (curTab === 'svc') drawServices();
      else if (curTab === 'desktop') drawDesktop();
    }

    dw.__setTab = (t, da) => { curTab = t; if (da) deskApp = da; drawAll(); };
    dw.__refresh = () => { if (curTab !== 'cli' && deskApp !== 'cmd') drawAll(); };
    drawAll();
  }

  renderAll();
  setTimeout(fitView, 20);
  return win;
}
