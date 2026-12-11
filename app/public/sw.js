// Service Worker der ZugKarte: hält Programm, Kartenkacheln und eigene Daten auf dem Gerät, damit die Karte nach dem
// ersten Besuch ohne Wartezeit startet und bekannte Gegenden nicht nochmals geladen werden. Live-Daten (Verspätungen,
// Wetter, Verkehr, Baustellen, Zustand) gehen immer direkt ans Netz.
//  - statisch  (/js, /daten mit Prüfsumme; /lib): aus dem Speicher, sonst Netz (/lib nach einem Tag im Hintergrund erneuert)
//  - kacheln   (swisstopo, Mapterhorn): aus dem Speicher; älter als 30 Tage → trotzdem sofort, im Hintergrund erneuert
//  - stile     (style.json, tiles.json, Schriften, Sprites): aus dem Speicher, im Hintergrund erneuert
//  - zerlegt   (/api/ausstattung, /api/perrons, /api/busse/fahrten): Antworten je 10-km-Kachel gespeichert und wieder
//               zusammengesetzt – die Seite fragt immer andere Gruppen von Kacheln ab
//  - versioniert (/api/fahrplan, /api/busse, /api/bergbahnen, …): zuerst Netz (2,5 s), sonst Speicher (neue Fahrplanstände
//               sollen sofort gelten)
//  - Seite (/): zuerst Netz, sonst Speicher (offline)
const V = "zk-sw-1";
const C = { stat: "zk-stat-1", kach: "zk-kacheln-1", dat: "zk-daten-1", seite: "zk-seite-1", boden: "zk-boden-1", d3: "zk-3d-1" };   // zk-boden-1 schreibt die Seite (boden.js)
const TAG = 86400e3, KACHEL_ALTER = 30 * TAG, KACHEL_MAX = 80000;
const LIVE = /^\/api\/(verspaetungen|wetter|verkehr|baustellen|zustand|status|ping|feedback|formation|sperrungen)|\/status$/;
const ZERLEGT = { "/api/ausstattung": { max: 30, alter: 7 * TAG }, "/api/perrons": { max: 60, alter: 7 * TAG }, "/api/busse/fahrten": { max: 60, alter: 3 * 3600e3 } };
const VERSIONIERT = /^\/api\/(fahrplan|busse|bergbahnen|gleise|sektoren|bauwerke)$/;
const FREMD = /(^|\.)geo\.admin\.ch$|^tiles\.mapterhorn\.com$/;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil((async () => {
  const gueltig = new Set(Object.values(C));
  for (const k of await caches.keys()) if (!gueltig.has(k)) await caches.delete(k);
  await self.clients.claim();
})()));

// Antwort mit Speicherzeit versehen (Kopf x-zk-zeit), damit das Alter geprüft werden kann
async function mitZeit(r) { const h = new Headers(r.headers); h.set("x-zk-zeit", String(Date.now())); return new Response(await r.blob(), { status: r.status, statusText: r.statusText, headers: h }); }
const alter = r => Date.now() - (+r.headers.get("x-zk-zeit") || 0);

let neu = 0;
async function aufraeumen() {   // höchstens KACHEL_MAX Kacheln: die ältesten (zuerst gespeicherten) gehen
  const c = await caches.open(C.kach), k = await c.keys();
  if (k.length > KACHEL_MAX) for (const r of k.slice(0, k.length - KACHEL_MAX + 2000)) await c.delete(r);
}
async function speichern(name, req, r) {
  if (!r || !r.ok) return;
  const c = await caches.open(name); await c.put(req, await mitZeit(r));
  if (name === C.kach && ++neu % 500 === 0) aufraeumen();
}
async function holen(req) { return fetch(req); }

async function ausSpeicherSonstNetz(name, req, maxAlter, imHintergrund) {
  const c = await caches.open(name), t = await c.match(req, { ignoreVary: true });
  if (t) {
    if (maxAlter && alter(t) > maxAlter && imHintergrund) imHintergrund(holen(req.clone()).then(r => speichern(name, req, r.clone())).catch(() => { }));
    return t;
  }
  const r = await holen(req); speichern(name, req, r.clone()); return r;
}
async function netzZuerst(name, req, ms) {
  const c = await caches.open(name);
  try {
    const r = await Promise.race([holen(req), new Promise((_, nein) => setTimeout(() => nein(new Error("Zeit")), ms))]);
    if (r.ok) speichern(name, req, r.clone());
    return r;
  } catch (e) { const t = await c.match(req); if (t) return t; throw e; }
}

// Stand der Daten hat gewechselt: die Kacheln aus dem Speicher nochmals holen (sonst passen sie nicht zum neuen Kopf)
async function zerlegtNeu(url, regel, c, schluessel, liste, k, kopf, ks) {
  for (let i = 0; i < liste.length; i += regel.max) {
    const teilK = liste.slice(i, i + regel.max), u = new URL(url); u.searchParams.set("k", teilK.join(","));
    const r = await fetch(u.toString()); if (!r.ok) return Response.error(); const { k: teil } = await r.json();
    for (const x of teilK) { const v = teil && x in teil ? teil[x] : null; k[x] = v; await c.put(schluessel(x), await mitZeit(new Response(JSON.stringify(v), { headers: { "Content-Type": "application/json" } }))); }
  }
  return zusammen(kopf, k, ks);
}
// ---- Abfragen über mehrere 10-km-Kacheln (k=a,b,c) in Einzelkacheln zerlegen ----
async function zerlegt(url, regel) {
  const c = await caches.open(C.dat), rest = new URLSearchParams(url.search); rest.delete("k");
  const basis = url.pathname + "?" + rest.toString(), ks = (url.searchParams.get("k") || "").split(",").filter(Boolean);
  const schluessel = k => new Request(self.location.origin + basis + "&k=" + encodeURIComponent(k)), kopfS = new Request(self.location.origin + basis + "&kopf=1");
  const k = {}, fehlt = [];
  for (const x of ks) { const t = await c.match(schluessel(x)); if (t && alter(t) < regel.alter) k[x] = await t.json(); else fehlt.push(x); }
  let kopf = null; { const t = await c.match(kopfS); if (t && alter(t) < regel.alter) kopf = await t.json(); }
  if (fehlt.length || !kopf) {
    const holeAuch = fehlt.length ? fehlt : ks.slice(0, 1), alterKopf = kopf ? JSON.stringify(kopf) : null;
    try {
      for (let i = 0; i < holeAuch.length; i += regel.max) {
        const teilK = holeAuch.slice(i, i + regel.max), u = new URL(url); u.searchParams.set("k", teilK.join(","));
        const r = await fetch(u.toString()); if (!r.ok) throw new Error("HTTP " + r.status);
        const { k: teil, ...rest } = await r.json(); kopf = rest;
        await c.put(kopfS, await mitZeit(new Response(JSON.stringify(rest), { headers: { "Content-Type": "application/json" } })));
        for (const x of teilK) {   // auch leere Kacheln merken (sonst wird jedes Mal gefragt)
          const v = teil && x in teil ? teil[x] : null; k[x] = v;
          await c.put(schluessel(x), await mitZeit(new Response(JSON.stringify(v), { headers: { "Content-Type": "application/json" } })));
        }
      }
      const ausSpeicher = ks.filter(x => !holeAuch.includes(x));
      if (alterKopf !== null && JSON.stringify(kopf) !== alterKopf && ausSpeicher.length) return zerlegtNeu(url, regel, c, schluessel, ausSpeicher, k, kopf, ks);
    } catch (e) {   // kein Netz: was im Speicher liegt, auch wenn alt
      for (const x of ks) if (!(x in k)) { const t = await c.match(schluessel(x)); if (t) k[x] = await t.json(); }
      if (!kopf) { const t = await c.match(kopfS); if (t) kopf = await t.json(); }
      if (!kopf) return Response.error();
    }
  }
  return zusammen(kopf, k, ks);
}
function zusammen(kopf, k, ks) {
  const aus = { ...(kopf || {}), k: {} }; for (const x of ks) if (k[x] != null) aus.k[x] = k[x];
  return new Response(JSON.stringify(aus), { headers: { "Content-Type": "application/json; charset=utf-8", "x-zk-sw": "zerlegt" } });
}

self.addEventListener("fetch", e => {
  const req = e.request; if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin) {
    const p = url.pathname;
    if (/^\/(js|daten)\/.*\.[0-9a-f]{10}\./.test(p)) return e.respondWith(ausSpeicherSonstNetz(C.stat, req));   // mit Prüfsumme: ändert nie
    if (p.startsWith("/lib/")) return e.respondWith(ausSpeicherSonstNetz(C.stat, req, TAG, x => e.waitUntil(x)));
    if (p.startsWith("/api/")) {
      if (LIVE.test(p)) return;
      // fertige 3D-Kacheln des Servers (Fassung steht in der Adresse ?v=): aus dem Speicher, nach 7 Tagen im Hintergrund neu
      if (/^\/api\/3d\/([a-z]+\/\d+\/\d+\/\d+|autobahn)$/.test(p)) return e.respondWith(ausSpeicherSonstNetz(C.d3, req, 7 * TAG, x => e.waitUntil(x)));
      if (ZERLEGT[p] && url.searchParams.get("k")) return e.respondWith(zerlegt(url, ZERLEGT[p]));
      if (VERSIONIERT.test(p)) return e.respondWith(netzZuerst(C.dat, req, 2500));
      return;
    }
    if (p === "/" || p === "/v2") return e.respondWith(netzZuerst(C.seite, req, 4000));
    return;
  }
  if (FREMD.test(url.hostname)) {
    const stil = /\.json($|\?)|\.pbf$|sprite|fonts|glyphs/.test(url.pathname) && !/\/\d+\/\d+\/\d+\.pbf$/.test(url.pathname);
    return e.respondWith(ausSpeicherSonstNetz(stil ? C.dat : C.kach, req, stil ? TAG : KACHEL_ALTER, x => e.waitUntil(x)));
  }
});

// Nachricht von der Seite: wie viel liegt im Speicher?
self.addEventListener("message", e => {
  if (e.data && e.data.frage === "stand") e.waitUntil((async () => {
    const n = {}; for (const [a, b] of Object.entries(C)) n[a] = (await (await caches.open(b)).keys()).length;
    e.source && e.source.postMessage({ antwort: "stand", n, version: V });
  })());
});
