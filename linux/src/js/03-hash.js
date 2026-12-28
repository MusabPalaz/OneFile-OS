// ---------- real hashes (SHA256 / SHA1 / MD5) of file contents ----------
// Pure JS so it works on file:// pages without crypto.subtle.
const rotr = (x, n) => (x >>> n) | (x << (32 - n));
const rotl = (x, n) => (x << n) | (x >>> (32 - n));
const hexOf = words => words.map(w => (w >>> 0).toString(16).padStart(8, '0')).join('');
function padBlocks(bytes, littleEndian) {
  const l = bytes.length, bl = ((l + 9 + 63) >> 6) << 6;
  const m = new Uint8Array(bl); m.set(bytes); m[l] = 0x80;
  const lo = (l * 8) >>> 0, hi = Math.floor(l / 0x20000000) >>> 0;
  const dv = new DataView(m.buffer);
  if (littleEndian) { dv.setUint32(bl - 8, lo, true); dv.setUint32(bl - 4, hi, true); } else { dv.setUint32(bl - 8, hi); dv.setUint32(bl - 4, lo); }
  return dv;
}
const PRIMES = (() => { const p = []; for (let n = 2; p.length < 64; n++) if (p.every(q => n % q)) p.push(n); return p; })();
const frac32 = x => ((x - Math.floor(x)) * 0x100000000) >>> 0;
const SHA256_K = PRIMES.map(p => frac32(Math.cbrt(p)));
const SHA256_H = PRIMES.slice(0, 8).map(p => frac32(Math.sqrt(p)));
function sha256(bytes) {
  const dv = padBlocks(bytes), H = SHA256_H.slice(), w = new Uint32Array(64);
  for (let i = 0; i < dv.byteLength; i += 64) {
    for (let t = 0; t < 16; t++) w[t] = dv.getUint32(i + t * 4);
    for (let t = 16; t < 64; t++) {
      const a = w[t - 15], b = w[t - 2];
      w[t] = (w[t - 16] + (rotr(a, 7) ^ rotr(a, 18) ^ (a >>> 3)) + w[t - 7] + (rotr(b, 17) ^ rotr(b, 19) ^ (b >>> 10))) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let t = 0; t < 64; t++) {
      const t1 = (h + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + SHA256_K[t] + w[t]) >>> 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    [a, b, c, d, e, f, g, h].forEach((x, k) => { H[k] = (H[k] + x) >>> 0; });
  }
  return hexOf(H);
}
function sha1(bytes) {
  const dv = padBlocks(bytes), H = [0x67452301, 0xEFCDAB89, 0x98BADCFE, 0x10325476, 0xC3D2E1F0], w = new Uint32Array(80);
  for (let i = 0; i < dv.byteLength; i += 64) {
    for (let t = 0; t < 16; t++) w[t] = dv.getUint32(i + t * 4);
    for (let t = 16; t < 80; t++) w[t] = rotl(w[t - 3] ^ w[t - 8] ^ w[t - 14] ^ w[t - 16], 1) >>> 0;
    let [a, b, c, d, e] = H;
    for (let t = 0; t < 80; t++) {
      const f = t < 20 ? (b & c) | (~b & d) : t < 40 ? b ^ c ^ d : t < 60 ? (b & c) | (b & d) | (c & d) : b ^ c ^ d;
      const k = t < 20 ? 0x5A827999 : t < 40 ? 0x6ED9EBA1 : t < 60 ? 0x8F1BBCDC : 0xCA62C1D6;
      const tmp = (rotl(a, 5) + f + e + k + w[t]) >>> 0;
      e = d; d = c; c = rotl(b, 30) >>> 0; b = a; a = tmp;
    }
    [a, b, c, d, e].forEach((x, k) => { H[k] = (H[k] + x) >>> 0; });
  }
  return hexOf(H);
}
const MD5_K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0);
const MD5_S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
function md5(bytes) {
  const dv = padBlocks(bytes, true), H = [0x67452301, 0xEFCDAB89, 0x98BADCFE, 0x10325476], m = new Uint32Array(16);
  for (let i = 0; i < dv.byteLength; i += 64) {
    for (let t = 0; t < 16; t++) m[t] = dv.getUint32(i + t * 4, true);
    let [a, b, c, d] = H;
    for (let t = 0; t < 64; t++) {
      const r = t >> 4;
      const f = r === 0 ? (b & c) | (~b & d) : r === 1 ? (d & b) | (~d & c) : r === 2 ? b ^ c ^ d : c ^ (b | ~d);
      const g = r === 0 ? t : r === 1 ? (5 * t + 1) % 16 : r === 2 ? (3 * t + 5) % 16 : (7 * t) % 16;
      const tmp = d; d = c; c = b;
      b = (b + rotl((a + f + MD5_K[t] + m[g]) >>> 0, MD5_S[r * 4 + (t % 4)])) >>> 0;
      a = tmp;
    }
    [a, b, c, d].forEach((x, k) => { H[k] = (H[k] + x) >>> 0; });
  }
  return H.map(w => [0, 8, 16, 24].map(s => ((w >>> s) & 255).toString(16).padStart(2, '0')).join('')).join('');
}
const HASHERS = { SHA256: sha256, SHA1: sha1, MD5: md5 };
function fileBytes(n) {
  if (n.text != null) return new TextEncoder().encode(n.text);
  return new TextEncoder().encode('ELF64|' + n.n + '|' + (n.s || 0));
}
function hashFile(path, tok, alg = 'SHA256') {
  const n = getNode(path);
  if (!n) throw fsErr('ENOENT', path);
  fsRead(path, tok);
  return HASHERS[alg](fileBytes(n));
}
function shadowHash(pw) {
  if (!pw) return '!';
  const d = sha256(new TextEncoder().encode('linuxlab$' + pw));
  return '$6$rounds=5000$linuxlab$' + d;
}
function b64enc(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}
function b64dec(b64) {
  const bin = atob(String(b64).replace(/\s+/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}
