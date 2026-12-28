// ---------- Wireshark: Lightweight Packet Analyzer, Display Filter & Log Exporter ----------

function wsParseMacBytes(macStr) {
  const hexOnly = String(macStr || '').replace(/[^0-9a-f]/gi, '');
  if (hexOnly.length >= 12) {
    const out = [];
    for (let i = 0; i < 12; i += 2) out.push(parseInt(hexOnly.slice(i, i + 2), 16) || 0);
    return out;
  }
  return [0x00, 0x0c, 0x29, 0x1a, 0x2b, 0x3c];
}

function wsIpToBytes(ip) {
  if (!isIp(ip)) return [0, 0, 0, 0];
  return String(ip).split('.').map(x => (+x) & 0xff);
}

// RFC 1071 16-bit one's complement Internet checksum
function wsChecksum16(arr, start, len) {
  let sum = 0;
  for (let i = 0; i < len; i += 2) {
    const hi = arr[start + i] || 0;
    const lo = (i + 1 < len) ? (arr[start + i + 1] || 0) : 0;
    sum += (hi << 8) | lo;
    while (sum >>> 16) sum = (sum & 0xffff) + (sum >>> 16);
  }
  return (~sum) & 0xffff;
}

function wsFmtRange(start, end) {
  if (start == null || end == null || end <= start) return '';
  return end - start === 1 ? `[${start}]` : `[${start}..${end - 1}]`;
}

// Single source of truth: builds Ethernet II raw bytes + protocol dissection tree with exact byte offsets
function wsDissectPacket(pkt, relSec) {
  const dstMacStr = pkt.dstMac || 'ff:ff:ff:ff:ff:ff';
  const srcMacStr = pkt.srcMac || '00:0c:29:00:00:01';
  const dstMac = wsParseMacBytes(dstMacStr);
  const srcMac = wsParseMacBytes(srcMacStr);
  const proto = String(pkt.proto || 'TCP').toUpperCase();
  const vlan = pkt.vlan && +pkt.vlan > 1 ? (+pkt.vlan & 0x0fff) : 0;
  const payloadStr = String(pkt.payload || pkt.info || '');
  const payloadBytes = Array.from(new TextEncoder().encode(payloadStr).slice(0, 512));

  const bytes = [...dstMac, ...srcMac];
  if (vlan) bytes.push(0x81, 0x00, (vlan >>> 8) & 0xff, vlan & 0xff);

  const l3Off = vlan ? 18 : 14;
  let l4 = [];
  let l4Proto = 'TCP';
  let ipProto = 6;
  let l4Off = l3Off + 20;
  let l4HdrLen = 20;
  let sp = 0, dp = 0, tcpFlags = 0x18, isArpReply = false, isArpGratuitous = false, arpOp = 1;
  let ttl = clamp(+pkt.ttl || 128, 1, 255);
  let totLen = 0;
  let ipCsum = 0;
  let icmpType = 8, icmpCode = 0, icmpCsum = 0, icmpId = 1, icmpSeq = (pkt.no || 1) & 0xff;
  let udpLen = 0;

  if (proto === 'ARP') {
    bytes.push(0x08, 0x06);
    isArpReply = /is at|reply/i.test(pkt.info || '');
    isArpGratuitous = !isArpReply && ((!!pkt.srcIp && pkt.srcIp === pkt.dstIp) || /gratuitous/i.test(pkt.info || ''));
    arpOp = isArpReply ? 2 : 1;
    bytes.push(0x00, 0x01, 0x08, 0x00, 0x06, 0x04, 0x00, arpOp);
    bytes.push(...srcMac, ...wsIpToBytes(pkt.srcIp), ...dstMac, ...wsIpToBytes(pkt.dstIp));
  } else {
    bytes.push(0x08, 0x00);
    const l4Upper = String(pkt.l4Proto || '').toUpperCase();
    ipProto = proto === 'ICMP' ? 1
      : (l4Upper === 'UDP' || proto === 'DNS' || proto === 'DHCP' || proto === 'UDP') ? 17 : 6;
    l4Proto = ipProto === 1 ? 'ICMP' : (ipProto === 17 ? 'UDP' : 'TCP');

    if (ipProto === 1) {
      const infoStr = pkt.info || '';
      if (/time-to-live exceeded|ttl expired/i.test(infoStr)) { icmpType = 11; icmpCode = 0; }
      else if (/unreachable/i.test(infoStr)) { icmpType = 3; icmpCode = 1; }
      else if (/reply/i.test(infoStr)) { icmpType = 0; icmpCode = 0; }
      else { icmpType = 8; icmpCode = 0; }
      l4HdrLen = 8;
      l4 = [icmpType, icmpCode, 0x00, 0x00, 0x00, icmpId, 0x00, icmpSeq, ...payloadBytes];
      icmpCsum = wsChecksum16(l4, 0, l4.length);
      l4[2] = (icmpCsum >>> 8) & 0xff;
      l4[3] = icmpCsum & 0xff;
    } else if (ipProto === 17) {
      sp = (+pkt.srcPort || 51234) & 0xffff;
      dp = (+pkt.dstPort || (proto === 'DNS' ? 53 : proto === 'DHCP' ? 67 : 5000)) & 0xffff;
      l4HdrLen = 8;
      udpLen = (8 + payloadBytes.length) & 0xffff;
      l4 = [(sp >>> 8) & 0xff, sp & 0xff, (dp >>> 8) & 0xff, dp & 0xff, (udpLen >>> 8) & 0xff, udpLen & 0xff, 0x00, 0x00, ...payloadBytes];
    } else {
      sp = (+pkt.srcPort || 49152) & 0xffff;
      dp = (+pkt.dstPort || (proto === 'HTTP' ? 80 : 443)) & 0xffff;
      l4HdrLen = 20;
      tcpFlags = 0x18; // PSH, ACK
      if (/\[SYN\]/i.test(pkt.info || '')) tcpFlags = 0x02;
      else if (/\[SYN, ACK\]/i.test(pkt.info || '')) tcpFlags = 0x12;
      else if (/\[RST/i.test(pkt.info || '')) tcpFlags = 0x14;
      else if (/\[ACK\]/i.test(pkt.info || '')) tcpFlags = 0x10;
      l4 = [
        (sp >>> 8) & 0xff, sp & 0xff, (dp >>> 8) & 0xff, dp & 0xff,
        0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
        0x50, tcpFlags, 0xfa, 0xf0, 0x00, 0x00, 0x00, 0x00,
        ...payloadBytes,
      ];
    }

    totLen = 20 + l4.length;
    const id = (pkt.no || 1) & 0xffff;
    const ipHdr = [
      0x45, 0x00, (totLen >>> 8) & 0xff, totLen & 0xff,
      (id >>> 8) & 0xff, id & 0xff, 0x40, 0x00,
      ttl, ipProto, 0x00, 0x00,
      ...wsIpToBytes(pkt.srcIp), ...wsIpToBytes(pkt.dstIp),
    ];
    ipCsum = wsChecksum16(ipHdr, 0, 20);
    ipHdr[10] = (ipCsum >>> 8) & 0xff;
    ipHdr[11] = ipCsum & 0xff;
    bytes.push(...ipHdr, ...l4);
  }

  const raw = new Uint8Array(bytes);
  const sections = [];

  sections.push({
    id: 'frame',
    title: `Frame ${pkt.no || 1}: ${raw.length} bytes on wire (${pkt.iface || 'Ethernet0'})`,
    open: false,
    start: 0,
    end: raw.length,
    fields: [
      { id: 'f_iface', label: 'Interface', value: `${pkt.iface || 'Ethernet0'}${pkt.device ? ' · Node: ' + pkt.device : ''}`, start: 0, end: raw.length },
      { id: 'f_time', label: 'Arrival Time', value: `${typeof fmtDT === 'function' ? fmtDT(pkt.ts || Date.now(), 'xp') : new Date(pkt.ts || Date.now()).toISOString()}${relSec != null ? ` (+${relSec}s)` : ''}`, start: 0, end: raw.length },
      { id: 'f_len', label: 'Frame Length', value: `${pkt.len || raw.length} bytes (${raw.length} synthesized)`, start: 0, end: raw.length },
    ],
  });

  sections.push({
    id: 'eth',
    title: `Ethernet II, Src: ${srcMacStr}, Dst: ${dstMacStr}`,
    open: true,
    start: 0,
    end: 14,
    fields: [
      { id: 'eth_dst', label: 'Destination', value: dstMacStr, start: 0, end: 6 },
      { id: 'eth_src', label: 'Source', value: srcMacStr, start: 6, end: 12 },
      { id: 'eth_type', label: 'Type', value: vlan ? '802.1Q Virtual LAN (0x8100)' : (proto === 'ARP' ? 'ARP (0x0806)' : 'IPv4 (0x0800)'), start: 12, end: 14 },
    ],
  });

  if (vlan) {
    sections.push({
      id: 'vlan',
      title: `802.1Q Virtual LAN, PRI: 0, DEI: 0, ID: ${vlan}`,
      open: true,
      start: 14,
      end: 18,
      fields: [
        { id: 'vlan_tci', label: 'TCI / VLAN ID', value: `${vlan} (0x${vlan.toString(16).padStart(4, '0')})`, start: 14, end: 16 },
        { id: 'vlan_type', label: 'Encapsulated Type', value: proto === 'ARP' ? 'ARP (0x0806)' : 'IPv4 (0x0800)', start: 16, end: 18 },
      ],
    });
  }

  if (proto === 'ARP') {
    sections.push({
      id: 'arp',
      title: `Address Resolution Protocol (${isArpReply ? 'reply' : (isArpGratuitous ? 'request/gratuitous' : 'request')})`,
      open: true,
      start: l3Off,
      end: l3Off + 28,
      fields: [
        { id: 'arp_hw', label: 'Hardware type', value: 'Ethernet (1)', start: l3Off, end: l3Off + 2 },
        { id: 'arp_pr', label: 'Protocol type', value: 'IPv4 (0x0800)', start: l3Off + 2, end: l3Off + 4 },
        { id: 'arp_sz', label: 'Hardware / Protocol size', value: '6 / 4', start: l3Off + 4, end: l3Off + 6 },
        { id: 'arp_op', label: 'Opcode', value: isArpReply ? 'reply (2)' : 'request (1)', start: l3Off + 6, end: l3Off + 8 },
        { id: 'arp_smac', label: 'Sender MAC address', value: srcMacStr, start: l3Off + 8, end: l3Off + 14 },
        { id: 'arp_sip', label: 'Sender IP address', value: pkt.srcIp || '0.0.0.0', start: l3Off + 14, end: l3Off + 18 },
        { id: 'arp_tmac', label: 'Target MAC address', value: dstMacStr, start: l3Off + 18, end: l3Off + 24 },
        { id: 'arp_tip', label: 'Target IP address', value: pkt.dstIp || '0.0.0.0', start: l3Off + 24, end: l3Off + 28 },
      ],
    });
  } else {
    const idHex = '0x' + ((pkt.no || 1) & 0xffff).toString(16).padStart(4, '0');
    const csumHex = '0x' + ipCsum.toString(16).padStart(4, '0');
    sections.push({
      id: 'ipv4',
      title: `Internet Protocol Version 4, Src: ${pkt.srcIp || '0.0.0.0'}, Dst: ${pkt.dstIp || '0.0.0.0'}`,
      open: true,
      start: l3Off,
      end: l3Off + 20,
      fields: [
        { id: 'ip_ver', label: 'Version & Header Length', value: 'Version: 4, Header Length: 20 bytes (0x45)', start: l3Off, end: l3Off + 1 },
        { id: 'ip_dscp', label: 'Differentiated Services Field', value: '0x00 (DSCP: CS0, ECN: Not-ECT)', start: l3Off + 1, end: l3Off + 2 },
        { id: 'ip_len', label: 'Total Length', value: `${totLen}`, start: l3Off + 2, end: l3Off + 4 },
        { id: 'ip_id', label: 'Identification', value: `${idHex} (${(pkt.no || 1) & 0xffff})`, start: l3Off + 4, end: l3Off + 6 },
        { id: 'ip_flg', label: 'Flags / Fragment Offset', value: "0x4000, Don't fragment", start: l3Off + 6, end: l3Off + 8 },
        { id: 'ip_ttl', label: 'Time to Live', value: `${ttl}`, start: l3Off + 8, end: l3Off + 9 },
        { id: 'ip_pro', label: 'Protocol', value: `${l4Proto} (${ipProto})`, start: l3Off + 9, end: l3Off + 10 },
        { id: 'ip_sum', label: 'Header Checksum', value: `${csumHex} [valid]`, start: l3Off + 10, end: l3Off + 12 },
        { id: 'ip_src', label: 'Source Address', value: pkt.srcIp || '0.0.0.0', start: l3Off + 12, end: l3Off + 16 },
        { id: 'ip_dst', label: 'Destination Address', value: pkt.dstIp || '0.0.0.0', start: l3Off + 16, end: l3Off + 20 },
      ],
    });

    if (ipProto === 1) {
      const icmpHex = '0x' + icmpCsum.toString(16).padStart(4, '0');
      const icmpLbl = icmpType === 0 ? 'Echo (ping) reply' : (icmpType === 11 ? 'Time-to-live exceeded' : (icmpType === 3 ? 'Destination unreachable' : 'Echo (ping) request'));
      sections.push({
        id: 'l4',
        title: `Internet Control Message Protocol (${icmpLbl})`,
        open: true,
        start: l4Off,
        end: l4Off + 8,
        fields: [
          { id: 'icmp_t', label: 'Type', value: `${icmpType} (${icmpLbl})`, start: l4Off, end: l4Off + 1 },
          { id: 'icmp_c', label: 'Code', value: `${icmpCode}`, start: l4Off + 1, end: l4Off + 2 },
          { id: 'icmp_s', label: 'Checksum', value: `${icmpHex} [correct]`, start: l4Off + 2, end: l4Off + 4 },
          { id: 'icmp_id', label: 'Identifier (BE)', value: `${icmpId} (0x0001)`, start: l4Off + 4, end: l4Off + 6 },
          { id: 'icmp_sq', label: 'Sequence Number (BE)', value: `${icmpSeq} (0x${icmpSeq.toString(16).padStart(2, '0')})`, start: l4Off + 6, end: l4Off + 8 },
          ...(pkt.dropped ? [{ id: 'icmp_drop', label: 'Transit Status', value: 'Dropped in transit', start: l4Off, end: l4Off + 8 }] : []),
        ],
      });
    } else if (ipProto === 17) {
      sections.push({
        id: 'l4',
        title: `User Datagram Protocol, Src Port: ${sp}, Dst Port: ${dp}`,
        open: true,
        start: l4Off,
        end: l4Off + 8,
        fields: [
          { id: 'udp_sp', label: 'Source Port', value: `${sp}`, start: l4Off, end: l4Off + 2 },
          { id: 'udp_dp', label: 'Destination Port', value: `${dp}`, start: l4Off + 2, end: l4Off + 4 },
          { id: 'udp_ln', label: 'Length', value: `${udpLen}`, start: l4Off + 4, end: l4Off + 6 },
          { id: 'udp_cs', label: 'Checksum', value: '0x0000 [synthesized]', start: l4Off + 6, end: l4Off + 8 },
        ],
      });
    } else {
      const fNames = [];
      if (tcpFlags & 0x10) fNames.push('ACK');
      if (tcpFlags & 0x08) fNames.push('PSH');
      if (tcpFlags & 0x04) fNames.push('RST');
      if (tcpFlags & 0x02) fNames.push('SYN');
      sections.push({
        id: 'l4',
        title: `Transmission Control Protocol, Src Port: ${sp}, Dst Port: ${dp}`,
        open: true,
        start: l4Off,
        end: l4Off + 20,
        fields: [
          { id: 'tcp_sp', label: 'Source Port', value: `${sp}`, start: l4Off, end: l4Off + 2 },
          { id: 'tcp_dp', label: 'Destination Port', value: `${dp}`, start: l4Off + 2, end: l4Off + 4 },
          { id: 'tcp_seq', label: 'Sequence Number (raw)', value: '1', start: l4Off + 4, end: l4Off + 8 },
          { id: 'tcp_ack', label: 'Acknowledgment Number (raw)', value: '1', start: l4Off + 8, end: l4Off + 12 },
          { id: 'tcp_hl', label: 'Header Length', value: '20 bytes (5)', start: l4Off + 12, end: l4Off + 13 },
          { id: 'tcp_fl', label: 'Flags', value: `0x${tcpFlags.toString(16).padStart(2, '0')} (${pkt.flags || fNames.join(', ')})`, start: l4Off + 13, end: l4Off + 14 },
          { id: 'tcp_win', label: 'Window', value: '64240', start: l4Off + 14, end: l4Off + 16 },
          { id: 'tcp_cs', label: 'Checksum', value: '0x0000 [synthesized]', start: l4Off + 16, end: l4Off + 18 },
          { id: 'tcp_up', label: 'Urgent Pointer', value: '0', start: l4Off + 18, end: l4Off + 20 },
        ],
      });
    }

    const payloadOff = l4Off + l4HdrLen;
    if (raw.length > payloadOff || !['ICMP', 'TCP', 'UDP'].includes(proto)) {
      const pStart = Math.min(payloadOff, raw.length);
      const pEnd = raw.length;
      sections.push({
        id: 'app',
        title: `${proto} Application Data (${Math.max(0, pEnd - pStart)} bytes)`,
        open: true,
        start: pStart,
        end: pEnd,
        fields: [
          { id: 'app_data', label: 'Payload', value: pkt.payload || pkt.info || '(empty)', start: pStart, end: pEnd },
        ],
      });
    }
  }

  return { bytes: raw, sections };
}

// Backwards-compatible wrapper used by wsBuildPcapBytes & tests
function wsBuildPacketBytes(pkt) {
  return wsDissectPacket(pkt).bytes;
}

// Standard libpcap v2.4 little-endian binary (opens directly in desktop Wireshark)
function wsBuildPcapBytes(pkts) {
  const frames = pkts.map(p => ({ p, bytes: wsBuildPacketBytes(p) }));
  const totalBytes = 24 + frames.reduce((s, f) => s + 16 + f.bytes.length, 0);
  const buf = new ArrayBuffer(totalBytes);
  const dv = new DataView(buf);
  const out = new Uint8Array(buf);

  // Global Header (24 bytes)
  dv.setUint32(0, 0xa1b2c3d4, true); // magic_number
  dv.setUint16(4, 2, true);          // version_major
  dv.setUint16(6, 4, true);          // version_minor
  dv.setInt32(8, 0, true);           // thiszone
  dv.setUint32(12, 0, true);         // sigfigs
  dv.setUint32(16, 65535, true);     // snaplen
  dv.setUint32(20, 1, true);         // LINKTYPE_ETHERNET

  let off = 24;
  for (const { p, bytes } of frames) {
    const ts = p.ts || Date.now();
    const sec = Math.floor(ts / 1000) >>> 0;
    const usec = ((ts % 1000) * 1000) >>> 0;
    dv.setUint32(off, sec, true);
    dv.setUint32(off + 4, usec, true);
    dv.setUint32(off + 8, bytes.length, true);
    dv.setUint32(off + 12, Math.max(bytes.length, p.len || bytes.length), true);
    out.set(bytes, off + 16);
    off += 16 + bytes.length;
  }
  return out;
}

function wsBytesToBase64(bytes) {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunk)));
  }
  return btoa(bin);
}

function wsBase64ToBytes(dataUrlOrB64) {
  const idx = String(dataUrlOrB64 || '').indexOf(',');
  const b64 = idx >= 0 ? String(dataUrlOrB64).slice(idx + 1) : String(dataUrlOrB64 || '');
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function wsParsePcapBytes(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input || 0);
  if (bytes.length < 24) throw new Error('Invalid .pcap file (too short)');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const mLe = dv.getUint32(0, true);
  let le = true;
  if (mLe === 0xa1b2c3d4 || mLe === 0xa1b23c4d) le = true;
  else if (mLe === 0xd4c3b2a1 || mLe === 0x4d3cb2a1) le = false;
  else throw new Error('Unsupported or invalid .pcap magic header');

  const fmtMac = off => Array.from(bytes.subarray(off, off + 6)).map(x => x.toString(16).padStart(2, '0')).join(':');
  const fmtIp = off => `${bytes[off]}.${bytes[off + 1]}.${bytes[off + 2]}.${bytes[off + 3]}`;
  const rd16 = off => dv.getUint16(off, false);
  const dec = new TextDecoder('utf-8', { fatal: false });
  const portProto = (pA, pB, l4) => {
    const ps = [pA, pB];
    if (ps.includes(80) || ps.includes(8080)) return 'HTTP';
    if (ps.includes(443)) return 'HTTPS';
    if (ps.includes(53)) return 'DNS';
    if (ps.includes(67) || ps.includes(68)) return 'DHCP';
    if (ps.includes(23)) return 'TELNET';
    if (ps.includes(22)) return 'SSH';
    if (ps.includes(445)) return 'SMB';
    if (ps.includes(3389)) return 'RDP';
    if (ps.includes(21)) return 'FTP';
    if (ps.includes(25)) return 'SMTP';
    return l4;
  };

  const pkts = [];
  let off = 24;
  let no = 0;
  while (off + 16 <= bytes.length) {
    const tsSec = dv.getUint32(off, le);
    const tsUsec = dv.getUint32(off + 4, le);
    const inclLen = dv.getUint32(off + 8, le);
    const origLen = dv.getUint32(off + 12, le);
    off += 16;
    if (!inclLen || off + inclLen > bytes.length) break;
    const frame = bytes.subarray(off, off + inclLen);
    off += inclLen;
    no++;

    const pkt = {
      no,
      ts: tsSec * 1000 + Math.floor(tsUsec / 1000),
      iface: 'Imported',
      len: origLen || inclLen,
      srcMac: inclLen >= 12 ? fmtMac(0) : '00:00:00:00:00:00',
      dstMac: inclLen >= 6 ? fmtMac(0) : 'ff:ff:ff:ff:ff:ff',
      srcIp: '-',
      dstIp: '-',
      proto: 'ETH',
      info: `Ethernet frame (${origLen || inclLen} bytes)`,
      payload: '',
    };
    if (inclLen >= 14) {
      pkt.dstMac = `${bytes[off - inclLen].toString(16).padStart(2, '0')}:${bytes[off - inclLen + 1].toString(16).padStart(2, '0')}:${bytes[off - inclLen + 2].toString(16).padStart(2, '0')}:${bytes[off - inclLen + 3].toString(16).padStart(2, '0')}:${bytes[off - inclLen + 4].toString(16).padStart(2, '0')}:${bytes[off - inclLen + 5].toString(16).padStart(2, '0')}`;
      pkt.srcMac = Array.from(frame.subarray(6, 12)).map(x => x.toString(16).padStart(2, '0')).join(':');
      let et = (frame[12] << 8) | frame[13];
      let l3 = 14;
      if (et === 0x8100 && inclLen >= 18) {
        pkt.vlan = ((frame[14] << 8) | frame[15]) & 0x0fff;
        et = (frame[16] << 8) | frame[17];
        l3 = 18;
      }
      const fIp = o => `${frame[o]}.${frame[o + 1]}.${frame[o + 2]}.${frame[o + 3]}`;
      if (et === 0x0806 && l3 + 28 <= frame.length) {
        pkt.proto = 'ARP';
        const op = (frame[l3 + 6] << 8) | frame[l3 + 7];
        pkt.srcIp = fIp(l3 + 14);
        pkt.dstIp = fIp(l3 + 24);
        pkt.info = op === 2 ? `${pkt.srcIp} is at ${pkt.srcMac}` : `Who has ${pkt.dstIp}? Tell ${pkt.srcIp}`;
      } else if (et === 0x0800 && l3 + 20 <= frame.length) {
        const ihl = (frame[l3] & 0x0f) * 4;
        const ipProto = frame[l3 + 9];
        pkt.ttl = frame[l3 + 8];
        pkt.srcIp = fIp(l3 + 12);
        pkt.dstIp = fIp(l3 + 16);
        const l4 = l3 + Math.max(20, ihl);
        if (ipProto === 1 && l4 + 8 <= frame.length) {
          pkt.proto = 'ICMP';
          pkt.l4Proto = 'ICMP';
          const tp = frame[l4];
          const txt = dec.decode(frame.subarray(l4 + 8)).replace(/[^\x20-\x7e]/g, '').trim();
          pkt.payload = txt;
          pkt.info = tp === 0 ? 'Echo (ping) reply' : tp === 8 ? 'Echo (ping) request' : tp === 11 ? 'Time-to-live exceeded' : (txt || `ICMP type ${tp}`);
        } else if (ipProto === 17 && l4 + 8 <= frame.length) {
          pkt.l4Proto = 'UDP';
          pkt.srcPort = (frame[l4] << 8) | frame[l4 + 1];
          pkt.dstPort = (frame[l4 + 2] << 8) | frame[l4 + 3];
          pkt.proto = portProto(pkt.srcPort, pkt.dstPort, 'UDP');
          const pay = dec.decode(frame.subarray(l4 + 8)).replace(/[^\x20-\x7e]/g, '').trim();
          pkt.payload = pay;
          pkt.info = pay || `${pkt.srcPort} -> ${pkt.dstPort} Len=${Math.max(0, frame.length - l4 - 8)}`;
        } else if (ipProto === 6 && l4 + 20 <= frame.length) {
          pkt.l4Proto = 'TCP';
          pkt.srcPort = (frame[l4] << 8) | frame[l4 + 1];
          pkt.dstPort = (frame[l4 + 2] << 8) | frame[l4 + 3];
          const doff = Math.max(20, ((frame[l4 + 12] >>> 4) & 0x0f) * 4);
          const fl = frame[l4 + 13];
          const fNames = [];
          if (fl & 0x02) fNames.push('SYN');
          if (fl & 0x01) fNames.push('FIN');
          if (fl & 0x04) fNames.push('RST');
          if (fl & 0x08) fNames.push('PSH');
          if (fl & 0x10) fNames.push('ACK');
          pkt.proto = portProto(pkt.srcPort, pkt.dstPort, 'TCP');
          const pay = dec.decode(frame.subarray(l4 + doff)).replace(/[^\x20-\x7e]/g, '').trim();
          pkt.payload = pay;
          pkt.info = pay || `${pkt.srcPort} -> ${pkt.dstPort} [${fNames.join(', ') || 'DATA'}]`;
        } else {
          pkt.proto = 'IPv4';
          pkt.info = `IPv4 proto ${ipProto}`;
        }
      }
    }
    pkts.push(pkt);
  }
  return pkts;
}

function wsPacketL4Family(p) {
  const pr = String(p.proto || '').toUpperCase();
  if (pr === 'ARP') return 'ARP';
  if (pr === 'ICMP') return 'ICMP';
  const l4 = String(p.l4Proto || '').toUpperCase();
  if (l4 === 'UDP' || pr === 'UDP' || pr === 'DNS' || pr === 'DHCP') return 'UDP';
  if (l4 === 'TCP' || pr === 'TCP' || ['HTTP', 'HTTPS', 'TELNET', 'SSH', 'SMB', 'RDP', 'FTP', 'SMTP'].includes(pr)) return 'TCP';
  return 'IPv4';
}

function wsComputeProtocolHierarchy(pkts) {
  const list = Array.isArray(pkts) ? pkts : [];
  const totalPkts = list.length;
  const totalBytes = list.reduce((s, p) => s + (p.len || 64), 0);
  const mkNode = (depth, name, filter) => ({ depth, name, packets: 0, bytes: 0, pctPackets: 0, pctBytes: 0, filter });
  const frameN = mkNode(0, 'Frame', '');
  const ethN = mkNode(1, 'Ethernet II', '');
  const arpN = mkNode(2, 'ARP', 'arp');
  const ipN = mkNode(2, 'Internet Protocol Version 4', 'ip');
  const icmpN = mkNode(3, 'ICMP', 'icmp');
  const tcpN = mkNode(3, 'TCP', 'tcp');
  const udpN = mkNode(3, 'UDP', 'udp');
  const tcpApps = new Map();
  const udpApps = new Map();

  const add = (nd, sz) => { nd.packets++; nd.bytes += sz; };
  for (const p of list) {
    const sz = p.len || 64;
    const pr = String(p.proto || 'TCP').toUpperCase();
    const fam = wsPacketL4Family(p);
    add(frameN, sz);
    add(ethN, sz);
    if (fam === 'ARP') { add(arpN, sz); continue; }
    add(ipN, sz);
    if (fam === 'ICMP') { add(icmpN, sz); continue; }
    if (fam === 'TCP') {
      add(tcpN, sz);
      if (pr !== 'TCP') {
        if (!tcpApps.has(pr)) tcpApps.set(pr, mkNode(4, pr, lc(pr)));
        add(tcpApps.get(pr), sz);
      }
    } else if (fam === 'UDP') {
      add(udpN, sz);
      if (pr !== 'UDP') {
        if (!udpApps.has(pr)) udpApps.set(pr, mkNode(4, pr, lc(pr)));
        add(udpApps.get(pr), sz);
      }
    }
  }

  const out = [frameN, ethN];
  if (arpN.packets) out.push(arpN);
  if (ipN.packets) {
    out.push(ipN);
    if (icmpN.packets) out.push(icmpN);
    if (tcpN.packets) {
      out.push(tcpN);
      for (const n of [...tcpApps.values()].sort((a, b) => b.packets - a.packets)) out.push(n);
    }
    if (udpN.packets) {
      out.push(udpN);
      for (const n of [...udpApps.values()].sort((a, b) => b.packets - a.packets)) out.push(n);
    }
  }
  for (const n of out) {
    n.pctPackets = totalPkts ? +((n.packets * 100) / totalPkts).toFixed(1) : 0;
    n.pctBytes = totalBytes ? +((n.bytes * 100) / totalBytes).toFixed(1) : 0;
  }
  return out;
}

function wsComputeConversations(pkts) {
  const list = Array.isArray(pkts) ? pkts : [];
  const t0 = list.length ? (list[0].ts || 0) : 0;
  const ethM = new Map(), ipM = new Map(), tcpM = new Map(), udpM = new Map();

  function record(map, k, dirAB, p, spec) {
    let rec = map.get(k);
    if (!rec) {
      rec = {
        addrA: spec.aAddr, portA: spec.aPort || '', addrB: spec.bAddr, portB: spec.bPort || '',
        packets: 0, bytes: 0, pktsAB: 0, bytesAB: 0, pktsBA: 0, bytesBA: 0,
        firstTs: p.ts || t0, lastTs: p.ts || t0, relStart: 0, duration: 0,
        filter: spec.filter, seedPkt: p,
      };
      map.set(k, rec);
    }
    const sz = p.len || 64;
    rec.packets++;
    rec.bytes += sz;
    if (dirAB) { rec.pktsAB++; rec.bytesAB += sz; }
    else { rec.pktsBA++; rec.bytesBA += sz; }
    const ts = p.ts || rec.lastTs;
    if (ts < rec.firstTs) rec.firstTs = ts;
    if (ts > rec.lastTs) rec.lastTs = ts;
  }

  for (const p of list) {
    const sm = lc(p.srcMac || ''), dm = lc(p.dstMac || '');
    if (sm && dm) {
      const ab = sm <= dm;
      const a = ab ? sm : dm, b = ab ? dm : sm;
      record(ethM, `${a}|${b}`, ab, p, { aAddr: a, bAddr: b, filter: '' });
    }
    const si = p.srcIp || '', di = p.dstIp || '';
    if (si && di && si !== '-' && di !== '-') {
      const abIp = si <= di;
      const aIp = abIp ? si : di, bIp = abIp ? di : si;
      record(ipM, `${aIp}|${bIp}`, abIp, p, {
        aAddr: aIp, bAddr: bIp,
        filter: `(ip.src == ${aIp} && ip.dst == ${bIp}) || (ip.src == ${bIp} && ip.dst == ${aIp})`,
      });
      const fam = wsPacketL4Family(p);
      if ((fam === 'TCP' || fam === 'UDP') && p.srcPort != null && p.dstPort != null) {
        const epA = `${si}:${p.srcPort}`, epB = `${di}:${p.dstPort}`;
        const abL4 = epA <= epB;
        const aAddr = abL4 ? si : di, bAddr = abL4 ? di : si;
        const aPort = abL4 ? +p.srcPort : +p.dstPort, bPort = abL4 ? +p.dstPort : +p.srcPort;
        const l4k = lc(fam);
        record(fam === 'TCP' ? tcpM : udpM, `${aAddr}:${aPort}|${bAddr}:${bPort}`, abL4, p, {
          aAddr, aPort, bAddr, bPort,
          filter: `${l4k} && ((ip.src == ${aAddr} && ${l4k}.port == ${aPort} && ip.dst == ${bAddr} && ${l4k}.port == ${bPort}) || (ip.src == ${bAddr} && ${l4k}.port == ${bPort} && ip.dst == ${aAddr} && ${l4k}.port == ${aPort}))`,
        });
      }
    }
  }

  const finalize = map => [...map.values()].map(r => {
    r.relStart = +((r.firstTs - t0) / 1000).toFixed(3);
    r.duration = +((r.lastTs - r.firstTs) / 1000).toFixed(3);
    return r;
  }).sort((a, b) => b.packets - a.packets);

  return { eth: finalize(ethM), ipv4: finalize(ipM), tcp: finalize(tcpM), udp: finalize(udpM) };
}

function wsComputeEndpoints(pkts) {
  const list = Array.isArray(pkts) ? pkts : [];
  const ethM = new Map(), ipM = new Map(), tcpM = new Map(), udpM = new Map();

  function touchEp(map, key, addr, port, isTx, sz, filter) {
    let r = map.get(key);
    if (!r) { r = { address: addr, port: port || '', packets: 0, bytes: 0, txPkts: 0, txBytes: 0, rxPkts: 0, rxBytes: 0, filter }; map.set(key, r); }
    r.packets++;
    r.bytes += sz;
    if (isTx) { r.txPkts++; r.txBytes += sz; }
    else { r.rxPkts++; r.rxBytes += sz; }
  }

  for (const p of list) {
    const sz = p.len || 64;
    if (p.srcMac) touchEp(ethM, lc(p.srcMac), lc(p.srcMac), '', true, sz, '');
    if (p.dstMac && lc(p.dstMac) !== lc(p.srcMac)) touchEp(ethM, lc(p.dstMac), lc(p.dstMac), '', false, sz, '');
    if (p.srcIp && p.srcIp !== '-') touchEp(ipM, p.srcIp, p.srcIp, '', true, sz, `ip.addr == ${p.srcIp}`);
    if (p.dstIp && p.dstIp !== '-' && p.dstIp !== p.srcIp) touchEp(ipM, p.dstIp, p.dstIp, '', false, sz, `ip.addr == ${p.dstIp}`);
    const fam = wsPacketL4Family(p);
    if ((fam === 'TCP' || fam === 'UDP') && p.srcPort != null && p.dstPort != null) {
      const m = fam === 'TCP' ? tcpM : udpM;
      const pf = lc(fam);
      if (p.srcIp) touchEp(m, `${p.srcIp}:${p.srcPort}`, p.srcIp, +p.srcPort, true, sz, `${pf} && ip.addr == ${p.srcIp} && ${pf}.port == ${p.srcPort}`);
      if (p.dstIp) touchEp(m, `${p.dstIp}:${p.dstPort}`, p.dstIp, +p.dstPort, false, sz, `${pf} && ip.addr == ${p.dstIp} && ${pf}.port == ${p.dstPort}`);
    }
  }
  const fin = m => [...m.values()].sort((a, b) => b.packets - a.packets);
  return { eth: fin(ethM), ipv4: fin(ipM), tcp: fin(tcpM), udp: fin(udpM) };
}

function wsComputeIoSeries(pkts, bucketSec = 1) {
  const list = Array.isArray(pkts) ? pkts : [];
  if (!list.length) return { bucketSec, buckets: [], maxPkts: 0, maxBytes: 0 };
  const t0 = list[0].ts || 0;
  // long captures get a wider interval (like Wireshark's Interval setting), so quiet times stay visible as gaps
  const span = Math.max(...list.map(p => p.ts || t0)) - t0;
  bucketSec = [1, 2, 5, 10, 30, 60, 120, 300, 600, 1800, 3600, 7200, 21600, 43200, 86400].find(b => b >= bucketSec && span / 1000 / b < 100) || 604800;
  const map = new Map();
  let maxIdx = 0;
  for (const p of list) {
    const sec = Math.max(0, Math.floor(((p.ts || t0) - t0) / (bucketSec * 1000)) * bucketSec);
    if (sec > maxIdx) maxIdx = sec;
    let b = map.get(sec);
    if (!b) { b = { sec, totalPkts: 0, totalBytes: 0, byProto: {} }; map.set(sec, b); }
    const sz = p.len || 64;
    const pr = String(p.proto || 'OTHER').toUpperCase();
    b.totalPkts++;
    b.totalBytes += sz;
    b.byProto[pr] = (b.byProto[pr] || 0) + 1;
  }
  const buckets = [];
  for (let s = 0; s <= maxIdx; s += bucketSec) buckets.push(map.get(s) || { sec: s, totalPkts: 0, totalBytes: 0, byProto: {} });
  const maxPkts = Math.max(1, ...buckets.map(b => b.totalPkts));
  const maxBytes = Math.max(1, ...buckets.map(b => b.totalBytes));
  return { bucketSec, buckets, maxPkts, maxBytes };
}

function openWsProtocolHierarchy(parentWin, procPid, getSourcePkts, onApplyFilter) {
  const sw = openWin({ title: 'Protocol Hierarchy Statistics - Wireshark', icon: 'wireshark', app: 'ws-stats', parent: parentWin, w: 680, h: 420, minW: 500, minH: 300 });
  let limitFilter = false;
  let selFilter = '';
  const chk = h('input', { type: 'checkbox' });
  const body = h('div', { class: 'ws-stat-wrap' });
  const bApply = h('button', { class: 'btn primary', type: 'button', disabled: true, onclick: () => { if (selFilter && onApplyFilter) onApplyFilter(selFilter); } }, 'Apply as Filter');
  const bClose = h('button', { class: 'btn', type: 'button', onclick: () => sw.close() }, 'Close');

  function draw() {
    const rows = wsComputeProtocolHierarchy(getSourcePkts(limitFilter));
    const tb = h('tbody');
    for (const r of rows) {
      const tr = h('tr', {
        class: selFilter && r.filter === selFilter ? 'sel' : '',
        onclick: () => { selFilter = r.filter || ''; bApply.disabled = !selFilter; draw(); },
      },
      h('td', null, h('span', { style: { paddingLeft: (r.depth * 16) + 'px' } }, r.name)),
      h('td', { class: 'r' }, r.pctPackets.toFixed(1) + '%'),
      h('td', { class: 'r' }, String(r.packets)),
      h('td', { class: 'r' }, r.pctBytes.toFixed(1) + '%'),
      h('td', { class: 'r' }, fmtNum(r.bytes)));
      tb.appendChild(tr);
    }
    clear(body);
    body.appendChild(h('table', { class: 'ws-stat-tbl' },
      h('thead', null, h('tr', null, h('th', null, 'Protocol'), h('th', { class: 'r' }, 'Percent Packets'), h('th', { class: 'r' }, 'Packets'), h('th', { class: 'r' }, 'Percent Bytes'), h('th', { class: 'r' }, 'Bytes'))),
      tb));
  }
  chk.addEventListener('change', () => { limitFilter = !!chk.checked; draw(); });
  sw.body.appendChild(h('div', { class: 'ws-stat-dlg' },
    h('div', { class: 'ws-stat-bar' }, h('label', { class: 'ck' }, chk, 'Limit to display filter')),
    body,
    h('div', { class: 'ws-stat-foot' }, bApply, bClose)));
  draw();
  return sw;
}

function openWsConversations(parentWin, procPid, user, getSourcePkts, onApplyFilter) {
  const sw = openWin({ title: 'Conversations - Wireshark', icon: 'wireshark', app: 'ws-stats', parent: parentWin, w: 820, h: 480, minW: 560, minH: 320 });
  let tab = 'tcp';
  let limitFilter = false;
  let selRow = null;
  const chk = h('input', { type: 'checkbox' });
  const tabsBar = h('div', { class: 'ws-stat-tabs' });
  const body = h('div', { class: 'ws-stat-wrap' });
  const bApply = h('button', { class: 'btn primary', type: 'button', disabled: true, onclick: () => { if (selRow && selRow.filter && onApplyFilter) onApplyFilter(selRow.filter); } }, 'Apply as Filter');
  const bFollow = h('button', { class: 'btn', type: 'button', disabled: true, onclick: () => { if (selRow && selRow.seedPkt) openFollowStream(parentWin, procPid, user, getSourcePkts(false), selRow.seedPkt, tab === 'udp' ? 'udp' : 'tcp', onApplyFilter); } }, 'Follow Stream');
  const bClose = h('button', { class: 'btn', type: 'button', onclick: () => sw.close() }, 'Close');

  function draw() {
    const data = wsComputeConversations(getSourcePkts(limitFilter));
    clear(tabsBar);
    for (const [k, lbl] of [['eth', 'Ethernet'], ['ipv4', 'IPv4'], ['tcp', 'TCP'], ['udp', 'UDP']]) {
      tabsBar.appendChild(h('button', {
        class: 'ws-stat-tab' + (tab === k ? ' on' : ''), type: 'button',
        onclick: () => { tab = k; selRow = null; draw(); },
      }, `${lbl} · ${data[k].length}`));
    }
    const list = data[tab] || [];
    const hasPorts = tab === 'tcp' || tab === 'udp';
    const tb = h('tbody');
    for (const r of list) {
      const tr = h('tr', {
        class: selRow === r ? 'sel' : '',
        onclick: () => { selRow = r; draw(); },
      },
      h('td', null, r.addrA),
      hasPorts ? h('td', { class: 'r' }, String(r.portA)) : null,
      h('td', null, r.addrB),
      hasPorts ? h('td', { class: 'r' }, String(r.portB)) : null,
      h('td', { class: 'r' }, String(r.packets)),
      h('td', { class: 'r' }, fmtNum(r.bytes)),
      h('td', { class: 'r' }, String(r.pktsAB)),
      h('td', { class: 'r' }, String(r.pktsBA)),
      h('td', { class: 'r' }, r.relStart.toFixed(3)),
      h('td', { class: 'r' }, r.duration.toFixed(3)));
      tb.appendChild(tr);
    }
    clear(body);
    body.appendChild(h('table', { class: 'ws-stat-tbl' },
      h('thead', null, h('tr', null,
        h('th', null, 'Address A'), hasPorts ? h('th', { class: 'r' }, 'Port A') : null,
        h('th', null, 'Address B'), hasPorts ? h('th', { class: 'r' }, 'Port B') : null,
        h('th', { class: 'r' }, 'Packets'), h('th', { class: 'r' }, 'Bytes'),
        h('th', { class: 'r' }, 'Pkts A→B'), h('th', { class: 'r' }, 'Pkts B→A'),
        h('th', { class: 'r' }, 'Rel Start'), h('th', { class: 'r' }, 'Duration'))),
      tb));
    bApply.disabled = !(selRow && selRow.filter);
    bFollow.disabled = !(selRow && hasPorts && selRow.seedPkt);
  }
  chk.addEventListener('change', () => { limitFilter = !!chk.checked; selRow = null; draw(); });
  sw.body.appendChild(h('div', { class: 'ws-stat-dlg' },
    tabsBar,
    h('div', { class: 'ws-stat-bar' }, h('label', { class: 'ck' }, chk, 'Limit to display filter')),
    body,
    h('div', { class: 'ws-stat-foot' }, bFollow, bApply, bClose)));
  draw();
  return sw;
}

function openWsEndpoints(parentWin, getSourcePkts, onApplyFilter) {
  const sw = openWin({ title: 'Endpoints - Wireshark', icon: 'wireshark', app: 'ws-stats', parent: parentWin, w: 760, h: 460, minW: 540, minH: 300 });
  let tab = 'ipv4';
  let limitFilter = false;
  let selRow = null;
  const chk = h('input', { type: 'checkbox' });
  const tabsBar = h('div', { class: 'ws-stat-tabs' });
  const body = h('div', { class: 'ws-stat-wrap' });
  const bApply = h('button', { class: 'btn primary', type: 'button', disabled: true, onclick: () => { if (selRow && selRow.filter && onApplyFilter) onApplyFilter(selRow.filter); } }, 'Apply as Filter');
  const bClose = h('button', { class: 'btn', type: 'button', onclick: () => sw.close() }, 'Close');

  function draw() {
    const data = wsComputeEndpoints(getSourcePkts(limitFilter));
    clear(tabsBar);
    for (const [k, lbl] of [['eth', 'Ethernet'], ['ipv4', 'IPv4'], ['tcp', 'TCP'], ['udp', 'UDP']]) {
      tabsBar.appendChild(h('button', {
        class: 'ws-stat-tab' + (tab === k ? ' on' : ''), type: 'button',
        onclick: () => { tab = k; selRow = null; draw(); },
      }, `${lbl} · ${data[k].length}`));
    }
    const list = data[tab] || [];
    const hasPort = tab === 'tcp' || tab === 'udp';
    const tb = h('tbody');
    for (const r of list) {
      tb.appendChild(h('tr', { class: selRow === r ? 'sel' : '', onclick: () => { selRow = r; draw(); } },
        h('td', null, r.address),
        hasPort ? h('td', { class: 'r' }, String(r.port)) : null,
        h('td', { class: 'r' }, String(r.packets)),
        h('td', { class: 'r' }, fmtNum(r.bytes)),
        h('td', { class: 'r' }, String(r.txPkts)),
        h('td', { class: 'r' }, fmtNum(r.txBytes)),
        h('td', { class: 'r' }, String(r.rxPkts)),
        h('td', { class: 'r' }, fmtNum(r.rxBytes))));
    }
    clear(body);
    body.appendChild(h('table', { class: 'ws-stat-tbl' },
      h('thead', null, h('tr', null,
        h('th', null, 'Address'), hasPort ? h('th', { class: 'r' }, 'Port') : null,
        h('th', { class: 'r' }, 'Packets'), h('th', { class: 'r' }, 'Bytes'),
        h('th', { class: 'r' }, 'Tx Pkts'), h('th', { class: 'r' }, 'Tx Bytes'),
        h('th', { class: 'r' }, 'Rx Pkts'), h('th', { class: 'r' }, 'Rx Bytes'))),
      tb));
    bApply.disabled = !(selRow && selRow.filter);
  }
  chk.addEventListener('change', () => { limitFilter = !!chk.checked; selRow = null; draw(); });
  sw.body.appendChild(h('div', { class: 'ws-stat-dlg' },
    tabsBar,
    h('div', { class: 'ws-stat-bar' }, h('label', { class: 'ck' }, chk, 'Limit to display filter')),
    body,
    h('div', { class: 'ws-stat-foot' }, bApply, bClose)));
  draw();
  return sw;
}

const ivText = s => s < 60 ? `${s} s` : s < 3600 ? `${s / 60} min` : s < 86400 ? `${s / 3600} h` : `${s / 86400} d`;
function openWsIoGraph(parentWin, getSourcePkts) {
  const sw = openWin({ title: 'I/O Graphs - Wireshark', icon: 'wireshark', app: 'ws-stats', parent: parentWin, w: 740, h: 420, minW: 520, minH: 300 });
  let limitFilter = false;
  let metric = 'pkts';
  const chk = h('input', { type: 'checkbox' });
  const metSel = h('select', { class: 'ws-sel' }, h('option', { value: 'pkts' }, 'Packets / interval'), h('option', { value: 'bytes' }, 'Bytes / interval'));
  const chartBox = h('div', { class: 'ws-io-box' });
  const summaryEl = h('div', { class: 'small muted' });

  function draw() {
    const pkts = getSourcePkts(limitFilter);
    const io = wsComputeIoSeries(pkts, 1);
    const W = 660, H = 220, padL = 44, padB = 26, padT = 14, padR = 14;
    const cw = W - padL - padR, ch = H - padT - padB;
    const maxV = metric === 'bytes' ? io.maxBytes : io.maxPkts;
    const n = Math.max(1, io.buckets.length);
    const barW = Math.max(4, Math.min(28, (cw / n) - 2));
    const bars = io.buckets.map((b, i) => {
      const v = metric === 'bytes' ? b.totalBytes : b.totalPkts;
      const bh = maxV ? (v / maxV) * ch : 0;
      const x = padL + (i * (cw / n)) + 1;
      const y = padT + (ch - bh);
      return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(1, bh).toFixed(1)}" rx="2" fill="#0284c7"><title>${b.sec}s: ${b.totalPkts} pkts, ${b.totalBytes} bytes</title></rect>`;
    }).join('');
    const svg = `<svg class="ws-io-svg" viewBox="0 0 ${W} ${H}"><line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + ch}" stroke="#94a3b8" stroke-width="1"/><line x1="${padL}" y1="${padT + ch}" x2="${W - padR}" y2="${padT + ch}" stroke="#94a3b8" stroke-width="1"/><text x="${padL - 6}" y="${padT + 8}" font-size="10" fill="#64748b" text-anchor="end">${maxV}</text><text x="${padL - 6}" y="${padT + ch}" font-size="10" fill="#64748b" text-anchor="end">0</text><text x="${padL}" y="${H - 6}" font-size="10" fill="#64748b">0s</text><text x="${W - padR}" y="${H - 6}" font-size="10" fill="#64748b" text-anchor="end">${io.buckets.length ? io.buckets[io.buckets.length - 1].sec + 's' : '0s'}</text>${bars}</svg>`;
    clear(chartBox);
    chartBox.innerHTML = svg;
    summaryEl.textContent = `Packets: ${pkts.length}  ·  Buckets: ${io.buckets.length} (${ivText(io.bucketSec)} interval)  ·  Peak: ${maxV} ${metric === 'bytes' ? 'bytes' : 'packets'} per interval`;
  }
  chk.addEventListener('change', () => { limitFilter = !!chk.checked; draw(); });
  metSel.addEventListener('change', () => { metric = metSel.value; draw(); });
  sw.body.appendChild(h('div', { class: 'ws-stat-dlg' },
    h('div', { class: 'ws-stat-bar' }, metSel, h('label', { class: 'ck' }, chk, 'Limit to display filter'), summaryEl),
    chartBox,
    h('div', { class: 'ws-stat-foot' }, h('button', { class: 'btn', type: 'button', onclick: () => sw.close() }, 'Close'))));
  draw();
  return sw;
}

function wsFormatHexDump(bytes) {
  const lines = [];
  for (let i = 0; i < bytes.length; i += 16) {
    const slice = bytes.subarray(i, i + 16);
    const hexParts = [];
    let ascii = '';
    for (let j = 0; j < 16; j++) {
      if (j < slice.length) {
        hexParts.push(slice[j].toString(16).padStart(2, '0'));
        ascii += (slice[j] >= 32 && slice[j] <= 126) ? String.fromCharCode(slice[j]) : '.';
      } else {
        hexParts.push('  ');
        ascii += ' ';
      }
      if (j === 7) hexParts.push('');
    }
    lines.push(`${i.toString(16).padStart(4, '0')}   ${hexParts.join(' ')}   ${ascii}`);
  }
  return lines.join('\n');
}

const WS_FILTER_KEYS = new Set(['ip.addr', 'ip.src', 'ip.dst', 'port', 'tcp.port', 'udp.port', 'vlan', 'iface', 'proto', 'device']);

function wsFilterValidate(rawExpr) {
  let expr = String(rawExpr || '').trim();
  if (!expr) return true;
  const neg = expr.match(/^!\s*\((.+)\)$/);
  if (neg) expr = neg[1].trim();
  if (!expr) return false;
  const orParts = expr.split(/\s*(?:\|\||\bor\b)\s*/i);
  for (const orPart of orParts) {
    if (!orPart.trim()) return false;
    const andParts = orPart.split(/\s*(?:&&|\band\b)\s*/i);
    for (const rawTerm of andParts) {
      const term = rawTerm.trim();
      if (!term) return false;
      const eq = term.match(/^([a-z0-9._-]+)\s*(==|!=)\s*(.*)$/i);
      if (eq) {
        if (!WS_FILTER_KEYS.has(lc(eq[1]))) return false;
        if (!eq[3] || !eq[3].replace(/^["']|["']$/g, '').trim()) return false;
      } else if (/[=!]/.test(term)) {
        return false;
      }
    }
  }
  return true;
}

function wsEvalTerm(pkt, term) {
  const m = term.match(/^([a-z0-9._-]+)\s*(==|!=)\s*(.+)$/i);
  if (!m) {
    const q = lc(term);
    const hay = `${pkt.proto} ${pkt.l4Proto || ''} ${pkt.srcIp} ${pkt.dstIp} ${pkt.info} ${pkt.device || ''} ${pkt.iface || ''} ${pkt.srcPort || ''} ${pkt.dstPort || ''}`.toLowerCase();
    return hay.includes(q);
  }
  const k = lc(m[1]), op = m[2], v = lc(m[3].replace(/^["']|["']$/g, '').trim());
  let ok = false;
  if (k === 'ip.addr') ok = lc(pkt.srcIp) === v || lc(pkt.dstIp) === v;
  else if (k === 'ip.src') ok = lc(pkt.srcIp) === v;
  else if (k === 'ip.dst') ok = lc(pkt.dstIp) === v;
  else if (k === 'port') ok = String(pkt.srcPort || '') === v || String(pkt.dstPort || '') === v;
  else if (k === 'tcp.port') ok = (lc(pkt.l4Proto) === 'tcp' || ['tcp', 'http', 'telnet', 'sshv2', 'tlsv1.3', 'smb2'].includes(lc(pkt.proto))) && (String(pkt.srcPort) === v || String(pkt.dstPort) === v);
  else if (k === 'udp.port') ok = (lc(pkt.l4Proto) === 'udp' || lc(pkt.proto) === 'udp' || lc(pkt.proto) === 'dns' || lc(pkt.proto) === 'dhcp') && (String(pkt.srcPort) === v || String(pkt.dstPort) === v);
  else if (k === 'vlan') ok = String(pkt.vlan || 0) === v;
  else if (k === 'iface') ok = lc(pkt.iface || 'Ethernet0').includes(v);
  else if (k === 'proto') ok = lc(pkt.proto) === v;
  else if (k === 'device') ok = lc(pkt.device || '').includes(v);
  return op === '!=' ? !ok : ok;
}

function wsFilterMatch(pkt, rawExpr) {
  let expr = String(rawExpr || '').trim();
  if (!expr) return true;
  if (!wsFilterValidate(expr)) return true; // avoid blanking table mid-typing incomplete expression
  let negate = false;
  const neg = expr.match(/^!\s*\((.+)\)$/);
  if (neg) { negate = true; expr = neg[1].trim(); }
  const orClauses = expr.split(/\s*(?:\|\||\bor\b)\s*/i).map(s => s.trim()).filter(Boolean);
  const res = orClauses.some(clause => {
    const terms = clause.split(/\s*(?:&&|\band\b)\s*/i).map(t => t.trim()).filter(Boolean);
    return terms.every(t => wsEvalTerm(pkt, t));
  });
  return negate ? !res : res;
}

function wsPacketL4(pkt) {
  const l4 = lc(pkt.l4Proto || '');
  if (l4 === 'tcp' || l4 === 'udp' || l4 === 'icmp' || l4 === 'arp') return l4.toUpperCase();
  const pr = lc(pkt.proto || '');
  if (pr === 'arp') return 'ARP';
  if (pr === 'icmp') return 'ICMP';
  if (pr === 'dns' || pr === 'dhcp' || pr === 'udp') return 'UDP';
  return 'TCP';
}

function wsStreamFilterExpr(seedPkt, mode) {
  const sp = +seedPkt.srcPort || 0, dp = +seedPkt.dstPort || 0;
  if (mode === 'udp' && (lc(seedPkt.proto) === 'dhcp' || ((sp === 67 || sp === 68) && (dp === 67 || dp === 68)))) {
    return 'udp.port == 67 && udp.port == 68';
  }
  const l4k = mode === 'udp' ? 'udp.port' : 'tcp.port';
  const parts = [];
  if (seedPkt.srcIp) parts.push(`ip.addr == ${seedPkt.srcIp}`);
  if (seedPkt.dstIp && seedPkt.dstIp !== seedPkt.srcIp) parts.push(`ip.addr == ${seedPkt.dstIp}`);
  if (seedPkt.srcPort) parts.push(`${l4k} == ${seedPkt.srcPort}`);
  if (seedPkt.dstPort && seedPkt.dstPort !== seedPkt.srcPort) parts.push(`${l4k} == ${seedPkt.dstPort}`);
  return parts.join(' && ');
}

function wsCollectStream(allPkts, seedPkt, mode) {
  if (!seedPkt) return [];
  const wantL4 = mode === 'udp' ? 'UDP' : 'TCP';
  const aIp = seedPkt.srcIp, aPort = +seedPkt.srcPort || 0;
  const bIp = seedPkt.dstIp, bPort = +seedPkt.dstPort || 0;
  const seedIface = lc(seedPkt.iface || 'Ethernet0');
  const isDhcp = mode === 'udp' && (lc(seedPkt.proto) === 'dhcp' || ((aPort === 67 || aPort === 68) && (bPort === 67 || bPort === 68)));

  let rawList;
  if (isDhcp) {
    const dhcpAll = allPkts.filter(p => {
      if (wsPacketL4(p) !== 'UDP') return false;
      if (lc(p.iface || 'Ethernet0') !== seedIface) return false;
      const sp = +p.srcPort || 0, dp = +p.dstPort || 0;
      return lc(p.proto) === 'dhcp' || ((sp === 67 || sp === 68) && (dp === 67 || dp === 68));
    });
    const xidMatch = (`${seedPkt.info || ''} ${seedPkt.payload || ''}`).match(/0x[0-9a-f]{6,8}/i);
    if (xidMatch) {
      const xid = xidMatch[0].toLowerCase();
      const byXid = dhcpAll.filter(p => (`${p.info || ''} ${p.payload || ''}`).toLowerCase().includes(xid));
      rawList = byXid.length ? byXid : dhcpAll;
    } else {
      rawList = dhcpAll;
    }
  } else {
    rawList = allPkts.filter(p => {
      if (wsPacketL4(p) !== wantL4) return false;
      if (lc(p.iface || 'Ethernet0') !== seedIface) return false;
      const sp = +p.srcPort || 0, dp = +p.dstPort || 0;
      const fwd = p.srcIp === aIp && sp === aPort && p.dstIp === bIp && dp === bPort;
      const rev = p.srcIp === bIp && sp === bPort && p.dstIp === aIp && dp === aPort;
      return fwd || rev;
    });
  }
  if (!rawList.length) return [];

  const cIp = rawList[0].srcIp, cPort = +rawList[0].srcPort || 0;
  const chunks = [];
  for (const p of rawList) {
    const dir = isDhcp
      ? ((+p.srcPort || 0) === 68 ? 'c2s' : 's2c')
      : ((p.srcIp === cIp && (+p.srcPort || 0) === cPort) ? 'c2s' : 's2c');
    if (mode === 'http' && !p.payload && lc(p.proto) !== 'http') continue;
    if ((mode === 'tcp' || mode === 'udp') && !p.payload && /^(?:\d+\s*->\s*\d+\s*\[(SYN|ACK|SYN, ACK)\])/i.test(p.info || '')) continue;
    chunks.push({
      pkt: p,
      dir,
      text: p.payload || p.info || '',
      bytes: wsBuildPacketBytes(p),
    });
  }
  return chunks;
}

function wsCopyText(txt, title, msg) {
  if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(txt).catch(() => {});
  }
  toast({ app: 'Wireshark', icon: 'wireshark', title: title || 'Copied', text: msg || 'Copied to clipboard' });
}

function openFollowStream(parentWin, procPid, user, allPkts, seedPkt, mode, onApplyFilter) {
  const modeLbl = String(mode || 'tcp').toUpperCase();
  const expr = wsStreamFilterExpr(seedPkt, mode);
  if (onApplyFilter && expr) onApplyFilter(expr);

  const chunks = wsCollectStream(allPkts, seedPkt, mode);
  const wTitle = `Follow ${modeLbl} Stream — ${seedPkt.srcIp}:${seedPkt.srcPort || 0} ↔ ${seedPkt.dstIp}:${seedPkt.dstPort || 0}`;
  const sw = openWin({
    title: wTitle,
    icon: 'wireshark',
    app: 'wireshark',
    proc: procPid,
    w: 700, h: 490, minW: 480, minH: 320,
  });

  const viewSel = h('select', { class: 'ws-sel', title: 'Show data as' },
    h('option', { value: 'ascii' }, 'ASCII'),
    h('option', { value: 'hexdump' }, 'Hex Dump'),
    h('option', { value: 'raw' }, 'Raw Hex'));
  const dirSel = h('select', { class: 'ws-sel', title: 'Stream direction' },
    h('option', { value: 'both' }, 'Entire conversation'),
    h('option', { value: 'c2s' }, 'Client → Server'),
    h('option', { value: 's2c' }, 'Server → Client'));
  const findInp = h('input', { class: 'ws-stream-find', placeholder: 'Find in stream (e.g. password, admin)...' });
  const hitLbl = h('span', { class: 'small muted' }, '');
  const bar = h('div', { class: 'ws-stream-bar' },
    h('span', { class: 'small muted' }, 'Show:'), viewSel,
    h('span', { class: 'small muted' }, 'Filter:'), dirSel,
    findInp, hitLbl);

  const bodyEl = h('div', { class: 'ws-stream-body' });

  const formatChunkText = ch => {
    const m = viewSel.value || 'ascii';
    if (m === 'hexdump') return wsFormatHexDump(ch.bytes);
    if (m === 'raw') return Array.from(ch.bytes).map(b => b.toString(16).padStart(2, '0')).join('');
    return ch.text;
  };

  function getVisible() {
    const d = dirSel.value || 'both';
    return chunks.filter(ch => d === 'both' || ch.dir === d);
  }

  function renderHighlightedText(container, text, query) {
    if (!query) { container.appendChild(document.createTextNode(text)); return 0; }
    const low = text.toLowerCase(), q = query.toLowerCase();
    let idx = 0, pos = 0, count = 0;
    while ((pos = low.indexOf(q, idx)) !== -1) {
      if (pos > idx) container.appendChild(document.createTextNode(text.slice(idx, pos)));
      container.appendChild(h('mark', { class: 'ws-stream-mark' }, text.slice(pos, pos + q.length)));
      idx = pos + q.length;
      count++;
    }
    if (idx < text.length) container.appendChild(document.createTextNode(text.slice(idx)));
    return count;
  }

  function renderStream() {
    clear(bodyEl);
    const vis = getVisible();
    const q = findInp.value.trim();
    let totalHits = 0;
    if (!vis.length) {
      bodyEl.appendChild(h('div', { class: 'muted', style: { padding: '16px' } }, 'No application payload data in this stream.'));
      hitLbl.textContent = '';
      return;
    }
    for (const ch of vis) {
      const p = ch.pkt;
      const meta = `#${p.no} · ${p.srcIp}:${p.srcPort || 0} → ${p.dstIp}:${p.dstPort || 0} (${p.proto})`;
      const txtEl = h('div');
      totalHits += renderHighlightedText(txtEl, formatChunkText(ch), q);
      bodyEl.appendChild(h('div', { class: 'ws-stream-chunk ' + (ch.dir === 'c2s' ? 'ws-stream-c2s' : 'ws-stream-s2c') },
        h('div', { class: 'ws-stream-meta' }, meta),
        txtEl));
    }
    hitLbl.textContent = q ? `${totalHits} match${totalHits === 1 ? '' : 'es'}` : `${vis.length} packet${vis.length === 1 ? '' : 's'}`;
  }

  const getPlainExport = () => getVisible().map(ch => {
    const p = ch.pkt;
    return `=== #${p.no} ${p.srcIp}:${p.srcPort || 0} -> ${p.dstIp}:${p.dstPort || 0} (${p.proto}) ===\n${formatChunkText(ch)}`;
  }).join('\n\n');

  const bCopy = h('button', { class: 'ws-tbtn', onclick: () => wsCopyText(getPlainExport(), `${modeLbl} Stream Copied`, `${getVisible().length} segment(s)`) }, 'Copy');
  const bSave = h('button', {
    class: 'ws-tbtn',
    onclick: async () => {
      const dir = 'C:\\Users\\' + (user || MASTER) + '\\Documents\\Captures';
      ensureDirs(dir);
      const nm = await promptBox({ title: 'Save Stream', label: 'File name (.txt):', value: `stream-${mode}-${Math.floor(Date.now() / 1000)}.txt`, parent: sw });
      if (!nm) return;
      const file = joinPath(dir, /\.(txt|log)$/i.test(nm) ? nm : nm + '.txt');
      try {
        fsWrite(file, getPlainExport(), makeToken(user || MASTER, true));
        toast({ app: 'Wireshark', icon: 'wireshark', title: 'Stream Saved', text: file });
      } catch (e) { errBox(e.message, sw); }
    },
  }, 'Save As...');
  const bFilterOut = h('button', {
    class: 'ws-tbtn',
    disabled: !expr || !onApplyFilter,
    onclick: () => { if (onApplyFilter && expr) onApplyFilter(`!(${expr})`); },
  }, 'Filter Out This Stream');
  const bClose = h('button', { class: 'ws-tbtn', style: { marginLeft: 'auto' }, onclick: () => sw.close() }, 'Close');

  viewSel.onchange = renderStream;
  dirSel.onchange = renderStream;
  findInp.oninput = renderStream;

  sw.body.appendChild(h('div', { class: 'ws-stream-app' },
    bar, bodyEl, h('div', { class: 'ws-stream-foot' }, bCopy, bSave, bFilterOut, bClose)));
  renderStream();
  return sw;
}

function wsRowClass(p) {
  if (p.dropped) return 'p-drop';
  const pr = lc(p.proto);
  if (pr === 'icmp') return 'p-icmp';
  if (pr === 'dns') return 'p-dns';
  if (pr === 'http' || pr === 'https') return 'p-http';
  if (pr === 'dhcp') return 'p-dhcp';
  if (pr === 'arp') return 'p-arp';
  if (pr === 'telnet') return 'p-telnet';
  if (pr === 'smb2' || pr === 'smb') return 'p-smb';
  return 'p-tcp';
}

function openWireshark(c) {
  let packets = [];
  let offlineMode = false;
  let sourceTitle = 'Live Capture';

  const pm = pktState();
  if (c && c.opts && Array.isArray(c.opts.packets)) {
    packets = c.opts.packets.map(x => Object.assign({}, x));
    offlineMode = true;
    sourceTitle = c.opts.title || 'Packet Tracer Snapshot';
  } else if (c && c.args) {
    const p = String(c.args).replace(/^"(.*)"$/, '$1').trim();
    const n = p ? getNode(normPath(p)) : null;
    if (n) {
      offlineMode = true;
      sourceTitle = baseName(p);
      if (Array.isArray(n.pktData)) {
        packets = clone(n.pktData);
      } else if (n.pcapBytes instanceof Uint8Array) {
        try { packets = wsParsePcapBytes(n.pcapBytes); } catch (e) {}
      } else if (n.binData && /^data:/i.test(n.binData)) {
        try { packets = wsParsePcapBytes(wsBase64ToBytes(n.binData)); } catch (e) {}
      } else if (n.text) {
        try {
          const parsed = JSON.parse(n.text);
          if (Array.isArray(parsed)) packets = parsed;
          else if (parsed && Array.isArray(parsed.packets)) packets = parsed.packets;
        } catch (e) {}
      }
    }
  }

  if (!offlineMode) {
    if (!pm.running && !pm.pkts.length) {
      pm.running = true;
      pm.startedAt = Date.now();
    }
    packets = pm.pkts;
  }

  const win = openWin({
    title: `${sourceTitle} - Wireshark`,
    icon: 'wireshark',
    app: 'wireshark',
    proc: c && c.pid,
    w: 980, h: 610, minW: 660, minH: 420,
  });

  const ui = {
    ifaceFilter: 'all',
    filterExpr: '',
    selNo: packets.length ? packets[packets.length - 1].no : null,
    autoScroll: true,
    selRange: null, // { start, end, layerStart, layerEnd, secId, fieldId, label }
    openMap: {},    // sectionId -> boolean
    renderedNo: null,
  };

  let curDissect = null;
  const byteRefs = new Map();  // byteIdx -> { hb, ha }
  const fieldRefs = new Map(); // fieldId -> { el, det, field, sec }
  const secRefs = new Map();   // secId -> { det, sec }

  const bToggle = h('button', { class: 'ws-tbtn' });
  const bClear = h('button', { class: 'ws-tbtn', title: 'Clear captured packets' }, 'Clear');
  const bFollow = h('button', { class: 'ws-tbtn on', title: 'Auto-scroll to newest packets' }, '↓ Follow');
  const ifaceSel = h('select', { class: 'ws-sel', title: 'Capture Interface Filter' },
    h('option', { value: 'all' }, 'All Interfaces'),
    h('option', { value: 'Ethernet0' }, 'Ethernet0 (WINLAB-PC)'),
    h('option', { value: 'Packet Tracer' }, 'Packet Tracer'));
  const bSaveLog = h('button', { class: 'ws-tbtn', title: 'Save capture log to Documents\\Captures' }, 'Save Log');
  const bSavePcapLab = h('button', { class: 'ws-tbtn', title: 'Save standard .pcap file into Lab Documents\\Captures' }, 'Save .pcap');
  const bImportPcap = h('button', { class: 'ws-tbtn', title: 'Import .pcap file from your computer' }, 'Import .pcap');
  const bExportPcap = h('button', { class: 'ws-tbtn', title: 'Download binary .pcap file' }, 'Export .pcap');
  const bExportCsv = h('button', { class: 'ws-tbtn', title: 'Download .csv log file' }, 'Export .csv');
  const bStats = h('button', { class: 'ws-tbtn', title: 'Packet statistics & I/O graph' }, 'Statistics ▾');
  const pcapFileInp = h('input', { type: 'file', accept: '.pcap,.cap', style: { display: 'none' } });
  const toolbar = h('div', { class: 'ws-toolbar' }, bToggle, bClear, bFollow, h('div', { class: 'ws-tsep' }), ifaceSel, bStats, bSaveLog, bSavePcapLab, bImportPcap, bExportPcap, bExportCsv, pcapFileInp);

  const filterInp = h('input', {
    class: 'ws-filter-inp',
    placeholder: 'Display filter: icmp, dns, ip.addr == 10.11.11.2, tcp.port != 443, vlan == 10',
  });
  const filterClr = h('button', { class: 'ws-filter-clr hidden', title: 'Clear filter', type: 'button' }, '×');
  const filterWrap = h('div', { class: 'ws-filter-wrap' }, filterInp, filterClr);
  const qPills = h('div', { class: 'ws-qpills' });
  const filterBar = h('div', { class: 'ws-filterbar' }, filterWrap, qPills);

  const tbody = h('tbody');
  const listWrap = h('div', { class: 'ws-list-wrap', tabindex: 0 },
    h('table', { class: 'ws-tbl' },
      h('colgroup', null,
        h('col', { style: { width: '52px' } }),
        h('col', { style: { width: '74px' } }),
        h('col', { style: { width: '72px' } }),
        h('col', { style: { width: '160px' } }),
        h('col', { style: { width: '132px' } }),
        h('col', { style: { width: '72px' } }),
        h('col', { style: { width: '54px' } }),
        h('col', null)),
      h('thead', null, h('tr', null,
        h('th', { class: 'num' }, 'No.'), h('th', { class: 'num' }, 'Time'), h('th', null, 'Iface'),
        h('th', null, 'Source'), h('th', null, 'Destination'), h('th', null, 'Protocol'),
        h('th', { class: 'num' }, 'Len'), h('th', null, 'Info'))),
      tbody));

  const splitH = h('div', { class: 'ws-split-h', title: 'Drag to resize top/bottom panes (double-click to reset)' });
  const splitV = h('div', { class: 'ws-split-v', title: 'Drag to resize details/bytes panes (double-click to reset)' });

  const bExpandAll = h('button', { class: 'ws-mini-btn', type: 'button', title: 'Expand all layers' }, 'Expand');
  const bCollapseAll = h('button', { class: 'ws-mini-btn', type: 'button', title: 'Collapse all layers' }, 'Collapse');
  const treeEl = h('div', { class: 'ws-tree' });
  const treePane = h('div', { class: 'ws-tree-pane' },
    h('div', { class: 'ws-pane-hdr' },
      h('span', null, 'Packet Details'),
      h('div', { class: 'ws-pane-acts' }, bExpandAll, bCollapseAll)),
    treeEl);

  const rangePill = h('span', { class: 'ws-range-pill' }, 'No selection');
  const bCopyHex = h('button', { class: 'ws-mini-btn', type: 'button', title: 'Copy hex dump to clipboard' }, 'Copy Hex');
  const hexEl = h('div', { class: 'ws-hex' });
  const hexPane = h('div', { class: 'ws-hex-pane' },
    h('div', { class: 'ws-pane-hdr' },
      h('span', null, 'Packet Bytes'),
      h('div', { class: 'ws-pane-acts' }, rangePill, bCopyHex)),
    hexEl);

  const bottom = h('div', { class: 'ws-bottom' }, treePane, splitV, hexPane);
  const panes = h('div', { class: 'ws-panes' }, listWrap, splitH, bottom);
  const statusEl = h('div', { class: 'ws-status' });

  win.body.appendChild(h('div', { class: 'ws-app' }, toolbar, filterBar, panes, statusEl));

  const t0 = packets.length ? (packets[0].ts || Date.now()) : (pm.startedAt || Date.now());

  // Shared draggable splitter binder with cleanup on win close
  let activeDragClean = null;
  function bindSplit(barEl, onDrag, onReset) {
    barEl.addEventListener('mousedown', e => {
      e.preventDefault();
      const startX = e.clientX, startY = e.clientY;
      const startBotH = bottom.getBoundingClientRect().height || parseInt(bottom.style.height, 10) || 245;
      const startHexW = hexPane.getBoundingClientRect().width || parseInt(hexPane.style.width, 10) || 380;
      barEl.classList.add('drag');
      const move = ev => onDrag(ev.clientX - startX, ev.clientY - startY, startBotH, startHexW);
      const up = () => {
        barEl.classList.remove('drag');
        window.removeEventListener('mousemove', move);
        window.removeEventListener('mouseup', up);
        activeDragClean = null;
      };
      activeDragClean = up;
      window.addEventListener('mousemove', move);
      window.addEventListener('mouseup', up);
    });
    barEl.addEventListener('dblclick', () => onReset());
  }
  win.subs.push(() => { if (activeDragClean) activeDragClean(); });

  bindSplit(splitH, (_dx, dy, startBotH) => {
    const panesH = panes.getBoundingClientRect().height || 500;
    const nextH = clamp(Math.round(startBotH - dy), 110, Math.max(120, panesH - 95));
    bottom.style.height = nextH + 'px';
  }, () => { bottom.style.height = '245px'; });

  bindSplit(splitV, (dx, _dy, _sH, startHexW) => {
    const botW = bottom.getBoundingClientRect().width || 800;
    const nextW = clamp(Math.round(startHexW - dx), 210, Math.max(220, botW - 190));
    hexPane.style.width = nextW + 'px';
  }, () => { hexPane.style.width = '44%'; });

  function getFiltered() {
    return packets.filter(p => {
      if (ui.ifaceFilter !== 'all' && lc(p.iface || 'Ethernet0') !== lc(ui.ifaceFilter)) return false;
      return wsFilterMatch(p, ui.filterExpr);
    });
  }

  function updateControls() {
    if (offlineMode) {
      bToggle.className = 'ws-tbtn';
      bToggle.textContent = '▶ Live Capture';
      bToggle.title = 'Switch to live packet capture across all interfaces';
    } else if (pm.running) {
      bToggle.className = 'ws-tbtn stop';
      bToggle.textContent = '■ Stop';
      bToggle.title = 'Stop live capture';
    } else {
      bToggle.className = 'ws-tbtn on';
      bToggle.textContent = '▶ Start';
      bToggle.title = 'Start live capture';
    }
    bFollow.classList.toggle('on', ui.autoScroll);
    const expr = ui.filterExpr.trim();
    const valid = wsFilterValidate(expr);
    filterInp.classList.toggle('ok', !!expr && valid);
    filterInp.classList.toggle('bad', !!expr && !valid);
    filterClr.classList.toggle('hidden', !ui.filterExpr);
    renderPills();
  }

  function renderPills() {
    clear(qPills);
    for (const [lbl, val] of [['All', ''], ['ICMP', 'icmp'], ['DNS', 'dns'], ['HTTP', 'http'], ['DHCP', 'dhcp'], ['TCP', 'tcp'], ['ARP', 'arp']]) {
      qPills.appendChild(h('button', {
        class: 'ws-qpill' + (lc(ui.filterExpr.trim()) === val ? ' on' : ''),
        onclick: () => { ui.filterExpr = val; filterInp.value = val; renderAll(); },
      }, lbl));
    }
  }

  function applyHighlight(sel, scrollTarget) {
    ui.selRange = sel;
    for (const { hb, ha } of byteRefs.values()) {
      hb.classList.remove('hi', 'hi-layer');
      ha.classList.remove('hi', 'hi-layer');
    }
    for (const { el } of fieldRefs.values()) el.classList.remove('sel');
    for (const { det } of secRefs.values()) det.classList.remove('sel-sec');

    if (!sel || !curDissect) {
      rangePill.textContent = curDissect ? `${curDissect.bytes.length} B total` : 'No selection';
      return;
    }

    const ls = sel.layerStart != null ? sel.layerStart : sel.start;
    const le = sel.layerEnd != null ? sel.layerEnd : sel.end;
    for (let i = ls; i < le; i++) {
      const ref = byteRefs.get(i);
      if (ref) { ref.hb.classList.add('hi-layer'); ref.ha.classList.add('hi-layer'); }
    }
    for (let i = sel.start; i < sel.end; i++) {
      const ref = byteRefs.get(i);
      if (ref) { ref.hb.classList.add('hi'); ref.ha.classList.add('hi'); }
    }

    if (sel.secId && secRefs.has(sel.secId)) {
      const sRef = secRefs.get(sel.secId);
      sRef.det.classList.add('sel-sec');
    }
    if (sel.fieldId && fieldRefs.has(sel.fieldId)) {
      const fRef = fieldRefs.get(sel.fieldId);
      fRef.det.open = true;
      ui.openMap[sel.secId] = true;
      fRef.el.classList.add('sel');
      if (scrollTarget === 'tree' && fRef.el.scrollIntoView) fRef.el.scrollIntoView({ block: 'nearest' });
    }
    if (scrollTarget === 'hex' && sel.end > sel.start) {
      const first = byteRefs.get(sel.start);
      if (first && first.hb.scrollIntoView) first.hb.scrollIntoView({ block: 'nearest' });
    }

    const cnt = Math.max(0, sel.end - sel.start);
    const rng = cnt > 0 ? (cnt === 1 ? `Byte ${sel.start}` : `Bytes ${sel.start}–${sel.end - 1}`) : 'Empty';
    rangePill.textContent = `${rng} (${cnt} B)${sel.label ? ' · ' + sel.label : ''}`;
  }

  function selectByteIndex(byteIdx) {
    if (!curDissect) return;
    let bestField = null, bestSec = null, bestSpan = Infinity;
    for (const sec of curDissect.sections) {
      if (sec.id === 'frame') continue;
      for (const f of sec.fields) {
        if (byteIdx >= f.start && byteIdx < f.end) {
          const span = f.end - f.start;
          if (span <= bestSpan) { bestSpan = span; bestField = f; bestSec = sec; }
        }
      }
    }
    if (bestField && bestSec) {
      applyHighlight({
        start: bestField.start, end: bestField.end,
        layerStart: bestSec.start, layerEnd: bestSec.end,
        secId: bestSec.id, fieldId: bestField.id, label: bestField.label,
      }, 'tree');
    } else {
      applyHighlight({
        start: byteIdx, end: byteIdx + 1,
        layerStart: 0, layerEnd: curDissect.bytes.length,
        secId: 'frame', fieldId: null, label: `Byte 0x${byteIdx.toString(16)}`,
      }, 'tree');
    }
  }

  function renderDetails(pkt, forceRedraw) {
    if (!pkt) {
      curDissect = null;
      ui.renderedNo = null;
      byteRefs.clear(); fieldRefs.clear(); secRefs.clear();
      clear(treeEl); clear(hexEl);
      treeEl.appendChild(h('div', { class: 'muted', style: { padding: '12px' } }, 'Select a packet above to inspect its headers and raw bytes.'));
      rangePill.textContent = 'No selection';
      return;
    }
    if (!forceRedraw && ui.renderedNo === pkt.no && curDissect) return;
    ui.renderedNo = pkt.no;

    const relSec = (((pkt.ts || Date.now()) - t0) / 1000).toFixed(3);
    curDissect = wsDissectPacket(pkt, relSec);
    byteRefs.clear(); fieldRefs.clear(); secRefs.clear();
    clear(treeEl); clear(hexEl);

    for (const sec of curDissect.sections) {
      const isOpen = (sec.id in ui.openMap) ? ui.openMap[sec.id] : sec.open;
      const sum = h('summary', {
        onclick: () => {
          applyHighlight({
            start: sec.start, end: sec.end,
            layerStart: sec.start, layerEnd: sec.end,
            secId: sec.id, fieldId: null, label: sec.id.toUpperCase(),
          }, 'hex');
        },
      }, h('span', null, sec.title), h('span', { class: 'ws-sec-len' }, `${Math.max(0, sec.end - sec.start)} B`));

      const det = h('details', isOpen ? { open: '' } : null, sum);
      det.addEventListener('toggle', () => { ui.openMap[sec.id] = !!det.open; });

      const box = h('div', { class: 'ws-tree-rows' });
      for (const f of sec.fields) {
        const fEl = h('div', {
          class: 'ws-field',
          onclick: ev => {
            ev.stopPropagation();
            applyHighlight({
              start: f.start, end: f.end,
              layerStart: sec.start, layerEnd: sec.end,
              secId: sec.id, fieldId: f.id, label: f.label,
            }, 'hex');
          },
        },
        h('span', { class: 'ws-f-main' }, h('span', { class: 'ws-f-lbl' }, f.label + ': '), f.value),
        h('span', { class: 'ws-f-off' }, wsFmtRange(f.start, f.end)));
        box.appendChild(fEl);
        fieldRefs.set(f.id, { el: fEl, det, field: f, sec });
      }
      det.appendChild(box);
      treeEl.appendChild(det);
      secRefs.set(sec.id, { det, sec });
    }

    // Build interactive byte-linked hex + ASCII dump
    const raw = curDissect.bytes;
    for (let i = 0; i < raw.length; i += 16) {
      const bytesBox = h('span', { class: 'ws-hex-bytes' });
      const asciiBox = h('span', { class: 'ws-hex-ascii' });
      for (let j = 0; j < 16; j++) {
        const idx = i + j;
        if (idx < raw.length) {
          const b = raw[idx];
          const ch = (b >= 32 && b <= 126) ? String.fromCharCode(b) : '.';
          const hb = h('span', {
            class: 'ws-hb' + (j === 7 ? ' mid' : ''),
            'data-byte': String(idx),
            onclick: () => selectByteIndex(idx),
          }, b.toString(16).padStart(2, '0'));
          const ha = h('span', {
            class: 'ws-ha',
            'data-byte': String(idx),
            onclick: () => selectByteIndex(idx),
          }, ch);
          bytesBox.appendChild(hb);
          asciiBox.appendChild(ha);
          byteRefs.set(idx, { hb, ha });
        } else {
          bytesBox.appendChild(h('span', { class: 'ws-hb pad' + (j === 7 ? ' mid' : '') }, '00'));
        }
      }
      hexEl.appendChild(h('div', { class: 'ws-hex-row' },
        h('span', { class: 'ws-hex-off' }, i.toString(16).padStart(4, '0')),
        bytesBox,
        asciiBox));
    }

    // Re-apply matching field/section selection across packets when switching rows cleanly
    if (ui.selRange && ui.selRange.fieldId && fieldRefs.has(ui.selRange.fieldId)) {
      const { sec, field } = fieldRefs.get(ui.selRange.fieldId);
      applyHighlight({
        start: field.start, end: field.end,
        layerStart: sec.start, layerEnd: sec.end,
        secId: sec.id, fieldId: field.id, label: field.label,
      }, null);
    } else {
      applyHighlight(null, null);
    }
  }

  function renderTable(forceDetails) {
    clear(tbody);
    const list = getFiltered();
    let selPkt = list.find(p => p.no === ui.selNo) || null;
    if (!selPkt && list.length) { selPkt = list[list.length - 1]; ui.selNo = selPkt.no; }

    if (!list.length) {
      tbody.appendChild(h('tr', null, h('td', { colspan: 8, class: 'ws-empty' },
        packets.length ? 'No captured packets match the current display/interface filter.' : 'No packets captured yet. Start a ping/curl in CMD or send a PDU in Packet Tracer.')));
    } else {
      for (const p of list) {
        const rel = (((p.ts || Date.now()) - t0) / 1000).toFixed(3);
        const srcCol = p.device ? `${p.srcIp} (${p.device})` : p.srcIp;
        const tr = h('tr', {
          class: `ws-row ${wsRowClass(p)}${selPkt && selPkt.no === p.no ? ' sel' : ''}`,
          onclick: () => {
            ui.selNo = p.no;
            for (const rEl of $$('.ws-row', tbody)) rEl.classList.toggle('sel', rEl.__no === p.no);
            renderDetails(p, true);
          },
          oncontextmenu: e => {
            e.preventDefault();
            e.stopPropagation();
            ui.selNo = p.no;
            for (const rEl of $$('.ws-row', tbody)) rEl.classList.toggle('sel', rEl.__no === p.no);
            renderDetails(p, true);
            const setFilter = expr => { ui.filterExpr = expr; filterInp.value = expr; renderAll(); };
            const l4Kind = wsPacketL4(p);
            const isHttp = l4Kind === 'TCP' && (lc(p.proto) === 'http' || +p.srcPort === 80 || +p.dstPort === 80 || +p.srcPort === 8080 || +p.dstPort === 8080);
            const follow = mode => openFollowStream(win, c && c.pid, (c && c.user) || MASTER, packets, p, mode, setFilter);
            const convExpr = (p.srcIp && p.dstIp && p.srcIp !== p.dstIp)
              ? `ip.addr == ${p.srcIp} && ip.addr == ${p.dstIp}`
              : `ip.addr == ${p.srcIp || p.dstIp}`;
            contextMenu(e.clientX, e.clientY, [
              {
                label: 'Follow',
                sub: [
                  { label: 'TCP Stream', disabled: l4Kind !== 'TCP', action: () => follow('tcp') },
                  { label: 'UDP Stream', disabled: l4Kind !== 'UDP', action: () => follow('udp') },
                  { label: 'HTTP Stream', disabled: !isHttp, action: () => follow('http') },
                ],
              },
              { sep: true },
              {
                label: 'Apply as Filter',
                sub: [
                  { label: `Selected Protocol (proto == ${p.proto})`, action: () => setFilter(`proto == ${p.proto}`) },
                  { label: `Source IP (ip.src == ${p.srcIp})`, action: () => setFilter(`ip.src == ${p.srcIp}`) },
                  { label: `Destination IP (ip.dst == ${p.dstIp})`, action: () => setFilter(`ip.dst == ${p.dstIp}`) },
                  { label: `Conversation (${convExpr})`, action: () => setFilter(convExpr) },
                  { sep: true },
                  { label: `Exclude Protocol (proto != ${p.proto})`, action: () => setFilter(`proto != ${p.proto}`) },
                ],
              },
              { sep: true },
              {
                label: 'Copy',
                sub: [
                  { label: 'Packet Summary', action: () => wsCopyText(`#${p.no} ${p.srcIp} -> ${p.dstIp} ${p.proto}: ${p.info}`, 'Copied', 'Packet summary copied') },
                  { label: 'Payload (ASCII)', disabled: !p.payload, action: () => wsCopyText(p.payload || '', 'Copied', 'Payload ASCII copied') },
                  { label: 'Hex Dump', action: () => wsCopyText(wsFormatHexDump(wsBuildPacketBytes(p)), 'Copied', 'Hex dump copied') },
                ],
              },
              { sep: true },
              { label: 'Clear Display Filter', disabled: !ui.filterExpr, action: () => setFilter('') },
            ]);
          },
        },
        h('td', { class: 'num' }, String(p.no)),
        h('td', { class: 'num' }, rel),
        h('td', null, p.iface === 'Packet Tracer' ? 'PT-Lab' : (p.iface || 'Eth0')),
        h('td', { title: srcCol }, srcCol),
        h('td', { title: p.dstIp }, p.dstIp),
        h('td', null, p.proto),
        h('td', { class: 'num' }, String(p.len || 64)),
        h('td', { class: 'ws-col-info', title: p.info }, p.info));
        tr.__no = p.no;
        tbody.appendChild(tr);
      }
    }

    renderDetails(selPkt, forceDetails);
    if (ui.autoScroll) listWrap.scrollTop = listWrap.scrollHeight;

    const protoCounts = {};
    for (const p of packets) protoCounts[p.proto] = (protoCounts[p.proto] || 0) + 1;
    const summary = Object.entries(protoCounts).map(([k, v]) => `${k}:${v}`).join(' · ');
    clear(statusEl);
    statusEl.append(
      h('span', null, `${offlineMode ? 'Offline Log' : (pm.running ? 'Capturing' : 'Stopped')} · Packets: ${packets.length} · Displayed: ${list.length}`),
      h('span', null, summary || 'Run ping/curl in CMD or send a PDU in Packet Tracer'));
  }

  function renderAll() {
    updateControls();
    renderTable(false);
  }

  listWrap.addEventListener('keydown', e => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    const list = getFiltered();
    if (!list.length) return;
    e.preventDefault();
    const curIdx = list.findIndex(p => p.no === ui.selNo);
    const nextIdx = e.key === 'ArrowDown'
      ? Math.min(list.length - 1, curIdx < 0 ? 0 : curIdx + 1)
      : Math.max(0, curIdx < 0 ? list.length - 1 : curIdx - 1);
    const next = list[nextIdx];
    if (!next || next.no === ui.selNo) return;
    ui.selNo = next.no;
    for (const rEl of $$('.ws-row', tbody)) {
      const on = rEl.__no === next.no;
      rEl.classList.toggle('sel', on);
      if (on && rEl.scrollIntoView) rEl.scrollIntoView({ block: 'nearest' });
    }
    renderDetails(next, true);
  });

  bToggle.onclick = () => {
    if (offlineMode) {
      offlineMode = false;
      sourceTitle = 'Live Capture';
      win.setTitle('Live Capture - Wireshark');
      packets = pm.pkts;
      pm.running = true;
      pm.startedAt = pm.startedAt || Date.now();
    } else {
      pm.running = !pm.running;
      if (pm.running && !pm.startedAt) pm.startedAt = Date.now();
    }
    renderAll();
  };

  bClear.onclick = () => {
    if (offlineMode) packets = [];
    else { pm.pkts = []; pm.seq = 0; packets = pm.pkts; }
    ui.selNo = null;
    ui.renderedNo = null;
    ui.selRange = null;
    renderAll();
  };

  bFollow.onclick = () => {
    ui.autoScroll = !ui.autoScroll;
    bFollow.classList.toggle('on', ui.autoScroll);
    if (ui.autoScroll) listWrap.scrollTop = listWrap.scrollHeight;
  };

  bExpandAll.onclick = () => {
    for (const [id, { det }] of secRefs) { det.open = true; ui.openMap[id] = true; }
  };
  bCollapseAll.onclick = () => {
    for (const [id, { det }] of secRefs) { det.open = false; ui.openMap[id] = false; }
  };

  bCopyHex.onclick = () => {
    if (!curDissect) return infoBox('Select a packet first.', win, 'Wireshark');
    const txt = wsFormatHexDump(curDissect.bytes);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).catch(() => {});
    }
    toast({ app: 'Wireshark', icon: 'wireshark', title: 'Copied', text: `Hex dump copied (${curDissect.bytes.length} bytes)` });
  };

  ifaceSel.onchange = () => { ui.ifaceFilter = ifaceSel.value; renderTable(false); };
  filterInp.oninput = () => { ui.filterExpr = filterInp.value; updateControls(); renderTable(false); };
  filterClr.onclick = () => { ui.filterExpr = ''; filterInp.value = ''; renderAll(); filterInp.focus(); };

  bSaveLog.onclick = async () => {
    const dir = 'C:\\Users\\' + ((c && c.user) || MASTER) + '\\Documents\\Captures';
    ensureDirs(dir);
    const nm = await promptBox({ title: 'Save Capture Log', label: 'File name (.pktlog):', value: 'capture-' + Math.floor(Date.now() / 1000) + '.pktlog', parent: win });
    if (!nm) return;
    const file = joinPath(dir, /\.(pktlog|json)$/i.test(nm) ? nm : nm + '.pktlog');
    const data = getFiltered();
    try {
      fsWrite(file, JSON.stringify({ format: 'windows-lab-pktlog', savedAt: Date.now(), count: data.length, packets: data }, null, 2), makeToken((c && c.user) || MASTER, true));
      const nd = getNode(file);
      if (nd) nd.pktData = clone(data);
      toast({ app: 'Wireshark', icon: 'wireshark', title: 'Log Saved', text: `${file} (${data.length} packets)` });
    } catch (e) { errBox(e.message, win); }
  };

  bExportPcap.onclick = () => {
    const data = getFiltered();
    if (!data.length) return infoBox('No packets to export.', win, 'Wireshark');
    const bytes = wsBuildPcapBytes(data);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.tcpdump.pcap' }));
    a.download = `capture-${data.length}pkts.pcap`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  };

  bSavePcapLab.onclick = async () => {
    const data = getFiltered();
    if (!data.length) return infoBox('No packets to save.', win, 'Wireshark');
    const dir = 'C:\\Users\\' + ((c && c.user) || MASTER) + '\\Documents\\Captures';
    ensureDirs(dir);
    const nm = await promptBox({ title: 'Save Binary .pcap Capture', label: 'File name (.pcap):', value: 'capture-' + Math.floor(Date.now() / 1000) + '.pcap', parent: win });
    if (!nm) return;
    const file = joinPath(dir, /\.pcap$/i.test(nm) ? nm : nm + '.pcap');
    const bytes = wsBuildPcapBytes(data);
    try {
      const tok = makeToken((c && c.user) || MASTER, true);
      fsWrite(file, '', tok);
      const nd = getNode(file);
      if (nd) {
        nd.s = bytes.length;
        nd.binData = 'data:application/vnd.tcpdump.pcap;base64,' + wsBytesToBase64(bytes);
        nd.pcapBytes = bytes;
        fsChanged();
      }
      toast({ app: 'Wireshark', icon: 'wireshark', title: '.pcap Saved', text: `${file} (${bytes.length} bytes)` });
    } catch (e) { errBox(e.message, win); }
  };

  bImportPcap.onclick = () => { pcapFileInp.value = ''; pcapFileInp.click(); };
  pcapFileInp.addEventListener('change', () => {
    const f = pcapFileInp.files && pcapFileInp.files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = wsParsePcapBytes(new Uint8Array(reader.result));
        openWireshark({ pid: c && c.pid, user: (c && c.user) || MASTER, opts: { packets: parsed, title: f.name } });
      } catch (e) {
        errBox('Failed to parse .pcap file: ' + (e.message || e), win, 'Wireshark');
      }
    };
    reader.readAsArrayBuffer(f);
  });

  const statPkts = limit => (limit ? getFiltered() : packets);
  const setFilter = expr => { ui.filterExpr = expr; filterInp.value = expr; renderAll(); };
  bStats.onclick = e => {
    e.stopPropagation();
    const r = bStats.getBoundingClientRect();
    contextMenu(r.left, r.bottom + 2, [
      { label: 'Protocol Hierarchy', action: () => openWsProtocolHierarchy(win, c && c.pid, statPkts, setFilter) },
      { label: 'Conversations', action: () => openWsConversations(win, c && c.pid, (c && c.user) || MASTER, statPkts, setFilter) },
      { label: 'Endpoints', action: () => openWsEndpoints(win, statPkts, setFilter) },
      { sep: 1 },
      { label: 'I/O Graphs', action: () => openWsIoGraph(win, statPkts) },
    ]);
  };

  bExportCsv.onclick = () => {
    const data = getFiltered();
    if (!data.length) return infoBox('No packets to export.', win, 'Wireshark');
    const csvCell = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const lines = ['No,Time,Interface,Device,Source,Destination,Protocol,VLAN,SrcPort,DstPort,Length,Info'];
    for (const p of data) {
      const rel = (((p.ts || Date.now()) - t0) / 1000).toFixed(3);
      lines.push([p.no, rel, p.iface || 'Ethernet0', p.device || '', p.srcIp, p.dstIp, p.proto, p.vlan || '', p.srcPort || '', p.dstPort || '', p.len || 64, p.info].map(csvCell).join(','));
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = `capture-${data.length}pkts.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  };

  win.subs.push(bus.on('pkt', p => {
    if (win.closed || offlineMode) return;
    packets = pm.pkts;
    if (ui.selNo == null) ui.selNo = p.no;
    renderTable(false);
  }));

  renderAll();
  return win;
}
