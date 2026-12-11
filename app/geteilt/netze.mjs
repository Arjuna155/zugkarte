// Allgemeines Kachelformat für fertige 3D-Netze vom Server (Dächer, Fenster, Schattenklötze …) – gemeinsam für
// Server (Schreiben) und Browser (Lesen). Little Endian, danach gzip:
//   [u32 Kopflänge][Kopf-JSON][Padding auf 4]
//   je Netz: Ecken x, y als Differenzen Int32 (cm, ab Kachelecke NW, lokale Meter), z als Differenzen Uint16 ((z − zb)/zs),
//            dann je Merkmal das Feld (Typ und Anzahl Werte je Ecke im Kopf), dann Dreiecksindizes als Differenzen Int32.
// Netze ohne Indizes (ni = 0) sind Listen von Instanzen (z. B. Fenster): «Ecke» = Lage der Instanz.

const TYPEN = { i8: Int8Array, u8: Uint8Array, i16: Int16Array, u16: Uint16Array, i32: Int32Array, f32: Float32Array };

// Netz zum Füllen: merkmale = [[name, typ, anzahl], …]
export class Netz {
  constructor(name, merkmale = []) { this.name = name; this.mk = merkmale; this.p = []; this.a = merkmale.map(() => []); this.i = []; this.nv = 0; }
  // Ecke anhängen: v(x, y, z, [Werte Merkmal 1], [Werte Merkmal 2], …) → Index
  v(x, y, z, ...werte) { this.p.push(x, y, z); for (let k = 0; k < this.mk.length; k++) { const w = werte[k]; if (this.mk[k][2] === 1) this.a[k].push(typeof w === "number" ? w : w[0]); else for (const q of w) this.a[k].push(q); } return this.nv++; }
  t(a, b, c) { this.i.push(a, b, c); }
}

export function netzeSchreiben(kopf, netze) {
  let zmin = Infinity, zmax = -Infinity;
  for (const n of netze) for (let k = 2; k < n.p.length; k += 3) { const z = n.p[k]; if (z < zmin) zmin = z; if (z > zmax) zmax = z; }
  if (!isFinite(zmin)) { zmin = 0; zmax = 0; }
  const zb = Math.floor(zmin * 100) / 100, zs = Math.max(.01, Math.ceil((zmax - zb) / 65000 * 100) / 100);
  const K = { ...kopf, zb, zs, netze: netze.map(n => ({ name: n.name, nv: n.nv, ni: n.i.length, mk: n.mk })) };
  const kj = new TextEncoder().encode(JSON.stringify(K)), teile = [], u32 = new Uint8Array(4); new DataView(u32.buffer).setUint32(0, kj.length, true);
  teile.push(u32, kj, new Uint8Array(((4 + kj.length + 3) & ~3) - 4 - kj.length));
  const pad = a => { const r = (4 - (a.byteLength % 4)) % 4; teile.push(new Uint8Array(a.buffer, a.byteOffset, a.byteLength)); if (r) teile.push(new Uint8Array(r)); };
  for (const n of netze) {
    const X = new Int32Array(n.nv), Y = new Int32Array(n.nv), Zc = new Uint16Array(n.nv);
    for (let i = 0; i < n.nv; i++) { X[i] = Math.round(n.p[i * 3] * 100); Y[i] = Math.round(n.p[i * 3 + 1] * 100); Zc[i] = Math.max(0, Math.min(65535, Math.round((n.p[i * 3 + 2] - zb) / zs))); }
    for (const A of [X, Y, Zc]) { for (let k = A.length - 1; k > 0; k--) A[k] = A[k] - A[k - 1]; pad(A); }
    n.mk.forEach(([, typ], k) => pad(new TYPEN[typ](n.a[k])));
    if (n.i.length) { const I = new Int32Array(n.i); for (let k = I.length - 1; k > 0; k--) I[k] = I[k] - I[k - 1]; pad(I); }
  }
  let len = 0; for (const t of teile) len += t.byteLength; const out = new Uint8Array(len); let o = 0; for (const t of teile) { out.set(t, o); o += t.byteLength; }
  return out;
}

// Lesen: {kopf, netze: {name: {pos Float32Array (x, y, z), mk: {name: TypedArray}, idx: Uint32Array|Uint16Array|null, nv}}}
export function netzeLesen(buf) {
  const dv = new DataView(buf), kl = dv.getUint32(0, true), K = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, kl)));
  let o = (4 + kl + 3) & ~3; const nimm = (Typ, n) => { const a = new Typ(buf.slice(o, o + n * Typ.BYTES_PER_ELEMENT)); o += (n * Typ.BYTES_PER_ELEMENT + 3) & ~3; return a; };
  const netze = {};
  for (const { name, nv, ni, mk } of K.netze) {
    const X = nimm(Int32Array, nv), Y = nimm(Int32Array, nv), Zc = nimm(Uint16Array, nv), pos = new Float32Array(nv * 3); let x = 0, y = 0, z = 0;
    for (let i = 0; i < nv; i++) { x += X[i]; y += Y[i]; z = (z + Zc[i]) & 65535; pos[i * 3] = x / 100; pos[i * 3 + 1] = y / 100; pos[i * 3 + 2] = K.zb + z * K.zs; }
    const M = {}; for (const [n, typ, k] of mk) M[n] = nimm(TYPEN[typ], nv * k);
    let idx = null; if (ni) { const I = nimm(Int32Array, ni); idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni); let s = 0; for (let i = 0; i < ni; i++) { s += I[i]; idx[i] = s; } }
    netze[name] = { pos, mk: M, idx, nv };
  }
  return { kopf: K, netze };
}
