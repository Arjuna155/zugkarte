// Suche oben links: Züge, die gerade fahren («IC 1», «S 11», «727», «IC1 Genf»), Bahnhöfe und Haltestellen (aus den eigenen
// Daten) und Orte, Berge, Seen (Suchdienst von swisstopo, api3.geo.admin.ch, ohne Schlüssel; erst ab 3 Zeichen und mit
// kurzer Pause beim Tippen). Texte von aussen werden immer als Text eingesetzt, nie als HTML.
import { B } from "../kern/basis.js";
import { zh, fmtDelay } from "../kern/zeit.js";
import { services, aktivZwischen } from "../kern/fahrplan.js";
import { trainPos } from "../kern/wege.js";
import { rtFor, delayNow } from "../kern/echtzeit.js";
import { S, KLASSEN } from "../zustand.js";
import { $, norm } from "../util.js";

const eng = s => norm(s).replace(/[\s.\-–]+/g, "");
// Züge unterwegs, deren Linie oder Zugnummer passt; weitere Wörter grenzen das Ziel ein
export function zuegeFinden(q, max = 6) {
  const m = q.trim().match(/^([a-zäöü]{0,4})\s*(\d{0,5})\s*(?:nach\s+)?(.*)$/i); if (!m || (!m[2] && !/^(ic|ir|ec|ice|tgv|re|s|r|rjx?|nj|pe|gex|bex)$/i.test(m[1]))) return [];
  const linie = eng(m[1] + m[2]), nr = m[1] ? "" : m[2], ziel = norm(m[3].trim()), aus = [], da = new Set();
  for (const sv of services(S.simMs)) for (const tr of aktivZwischen(sv.runs, sv.t, sv.t)) {
    if (sv.t < tr.t0 || sv.t > tr.t1 || !tr.label || (tr.cls === "bus" && !m[2])) continue; const l = eng(tr.label), nurZahl = l.replace(/^[a-z]+/, "");
    const rang = l === linie ? 0 : nr && tr.zn === nr ? 0 : nr && nurZahl === nr ? 1 : l.startsWith(linie) && !/\d$/.test(linie) ? 2 : nr && nr.length > 2 && String(tr.zn || "").startsWith(nr) ? 3 : -1;
    if (rang < 0 || (ziel && !norm(tr.to).includes(ziel)) || da.has(tr.id + "|" + sv.o)) continue; da.add(tr.id + "|" + sv.o); aus.push({ tr, o: sv.o, rang });
  }
  return aus.sort((a, b) => a.rang - b.rang || KLASSEN.indexOf(a.tr.cls) - KLASSEN.indexOf(b.tr.cls) || a.tr.label.localeCompare(b.tr.label, "de", { numeric: true }) || a.tr.to.localeCompare(b.tr.to)).slice(0, max);
}
export function wo(tr, o) {
  const rt = rtFor(tr, o); if (rt && rt.canc) return "fällt heute aus"; const p = trainPos(tr, zh(S.simMs).t + o, rt); if (!p) return "";
  const dl = delayNow(rt, p); return (p.moving ? "nächster Halt " + B.SN[tr.st[p.next].i] : "hält in " + B.SN[tr.st[p.stop].i]) + (dl >= 60 ? " · " + fmtDelay(dl).replace("′", " Min.") : "");
}
let NAMEN = [], nAnz = 0;
function halte(v, max = 6) {
  const anz = Object.keys(B.STX).length; if (!NAMEN.length || anz !== nAnz) { nAnz = anz; NAMEN = [...Object.keys(B.ST).map(n => [n, norm(n), 0]), ...Object.keys(B.STX).map(n => [n, norm(n), 1])]; }
  const w = v.split(/[\s,]+/).filter(Boolean);
  return NAMEN.filter(([, m]) => w.every(x => m.includes(x))).sort((a, b) => (a[1] === v ? 0 : 1) - (b[1] === v ? 0 : 1) || (a[1].startsWith(v) ? 0 : 1) - (b[1].startsWith(v) ? 0 : 1) || a[2] - b[2] || (a[2] ? 0 : B.tier(a[0]) - B.tier(b[0])) || a[0].length - b[0].length).slice(0, max).map(x => x[0]);
}
// swisstopo: Gemeinden, Orte, Gipfel, Seen, Pässe … (Gebäude und Seilbahnen weglassen)
const ART = [[/gipfel|huegel|hügel|grat|berg/i, 13.4, "Berg"], [/see|weiher/i, 13, "See"], [/pass/i, 13.6, "Pass"], [/gletscher/i, 13, "Gletscher"], [/insel/i, 14.5, "Insel"], [/tal$/i, 12.5, "Tal"], [/^ort|quartier|stadt|siedlung/i, 15.2, "Ort"], [/flur|lokal|gebiet|wald/i, 14.5, "Gebiet"]];
export async function orteFinden(q, signal, max = 5) {
  const r = await fetch("https://api3.geo.admin.ch/rest/services/api/SearchServer?sr=4326&type=locations&limit=30&lang=de&origins=zipcode,gg25,gazetteer&searchText=" + encodeURIComponent(q), { signal }); if (!r.ok) return [];
  const aus = [], da = new Set();
  for (const { attrs: a } of (await r.json()).results || []) {
    const t = document.createElement("template"); t.innerHTML = a.label || ""; const i = t.content.querySelector("i"), art = i ? i.textContent.trim() : "", b = t.content.querySelector("b"); let name = (b || t.content).textContent.trim().replace(/\|.*$/, ""), zusatz = "", z = 14.4;
    if (a.origin === "gg25") { zusatz = "Gemeinde"; name = name.replace(/\s*\(([A-Z]{2})\)$/, (m, k) => { zusatz = "Gemeinde · " + k; return ""; }); }
    else if (a.origin === "zipcode") { zusatz = "Postleitzahl"; name = name.replace(/ - /, " "); }
    else { if (/gebaeude|gebäude|bahn|areal|haltestelle|parkplatz|turm|strasse/i.test(art)) continue; const k = ART.find(([re]) => re.test(art)); const g = (t.content.textContent.match(/\(([A-Z]{2})\)/) || [])[1]; zusatz = (k ? k[2] : art) + (g ? " · " + g : ""); if (k) z = k[1]; }
    const key = norm(name) + (a.origin === "gg25" || /^Ort/.test(zusatz) ? "|ort" : "|" + zusatz); if (!isFinite(a.lon) || da.has(key)) continue; da.add(key);
    aus.push({ name, zusatz, ll: [a.lon, a.lat], z, rang: norm(name) === norm(q.trim()) ? 0 : norm(name).startsWith(norm(q.trim())) ? 1 : 2 });
  }
  return aus.sort((a, b) => a.rang - b.rang).slice(0, max);
}
const SYM = { halt: '<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="4" y="2.5" width="10" height="10" rx="2.5"/><path d="M4 8h10M6 15.5l1.5-3M12 15.5l-1.5-3"/></svg>', ort: '<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M9 16s5-4.6 5-8.6A5 5 0 0 0 4 7.400C4 11.400 9 16 9 16z"/><circle cx="9" cy="7.400" r="1.700"/></svg>' };
// ziel: {zug(tr, o), halt(name), ort({ll, z, name})}
export function sucheStarten(ziel, offen) {
  const q = $("q"), sg = $("sugg"), weg = $("qWeg"); let L = [], hi = 0, warte = 0, ab = null, orte = [], fuer = "", laedt = false;
  const zu = () => { sg.hidden = true; q.setAttribute("aria-expanded", "false"); offen(false); };
  const waehle = x => { q.value = ""; weg.hidden = true; zu(); q.blur(); L = []; if (x.tr) ziel.zug(x.tr, x.o); else if (x.halt) ziel.halt(x.halt); else ziel.ort(x.ort); };
  const zeichne = () => {
    const v = q.value.trim(); sg.replaceChildren(); L = []; if (!v) { zu(); return; }
    const Z = zuegeFinden(v), H = halte(norm(v)), O = fuer === v ? orte : [], gruppe = (titel, G) => { if (!G.length) return; const p = document.createElement("p"); p.textContent = titel; sg.append(p);
      for (const x of G) { const b = document.createElement("button"), i = L.length; b.type = "button"; b.tabIndex = -1; b.dataset.i = i; const t = document.createElement("span"), n = document.createElement("b"), k = document.createElement("small"); t.className = "t";
        if (x.tr) { const d = document.createElement("span"); d.className = "badge " + x.tr.cls; d.textContent = x.tr.label; b.append(d); n.textContent = "→ " + x.tr.to; k.textContent = wo(x.tr, x.o); }
        else { b.insertAdjacentHTML("beforeend", x.halt ? SYM.halt : SYM.ort); n.textContent = x.halt ? x.halt.replace(/ \((Bus|Tram)\)'*$/, "") : x.ort.name; k.textContent = x.halt ? "" : x.ort.zusatz; }
        n.style.display = "block"; t.append(n); if (k.textContent) t.append(k); b.append(t); b.onmousedown = e => e.preventDefault(); b.onclick = () => waehle(x); b.onmousemove = () => { if (hi !== i) { hi = i; marke(); } }; sg.append(b); L.push(x); } };
    const zz = () => gruppe("Züge unterwegs", Z), hh = () => gruppe("Bahnhöfe und Haltestellen", H.map(halt => ({ halt })));
    if (Z.length && /\d/.test(v)) { zz(); hh(); } else { hh(); zz(); } gruppe("Orte", O.map(ort => ({ ort })));
    if (!L.length) { const p = document.createElement("p"); p.className = "leer"; p.textContent = laedt ? "Suche …" : "Nichts gefunden. Versuche es mit einem Bahnhof, einer Linie wie «IC 1» oder einem Ort."; sg.append(p); }
    hi = Math.min(hi, Math.max(0, L.length - 1)); marke(); sg.hidden = false; q.setAttribute("aria-expanded", "true"); offen(true);
  };
  const marke = () => sg.querySelectorAll("button").forEach((b, i) => { b.classList.toggle("on", i === hi); });
  const rollen = () => { const b = sg.querySelector("button.on"); if (b) b.scrollIntoView({ block: "nearest" }); };
  q.addEventListener("input", () => {
    const v = q.value.trim(); weg.hidden = !q.value; hi = 0; clearTimeout(warte); if (ab) ab.abort(); ab = null; laedt = v.length > 2 && /[a-zäöüéèà]{3}|^\d{4}$/i.test(v);
    if (laedt) warte = setTimeout(async () => { const A = ab = new AbortController(); try { const r = await orteFinden(v, A.signal); if (q.value.trim() !== v) return; orte = r; fuer = v; } catch (e) { if (e.name === "AbortError") return; } laedt = false; if (document.activeElement === q || !sg.hidden) zeichne(); }, 260);
    zeichne();
  });
  q.addEventListener("focus", () => { if (q.value.trim()) zeichne(); });
  q.addEventListener("keydown", e => {
    if (e.key === "Escape") { if (sg.hidden) q.blur(); else zu(); return; } if (sg.hidden || !L.length) return;
    if (e.key === "ArrowDown") { hi = Math.min(L.length - 1, hi + 1); marke(); rollen(); e.preventDefault(); } else if (e.key === "ArrowUp") { hi = Math.max(0, hi - 1); marke(); rollen(); e.preventDefault(); } else if (e.key === "Enter" && L[hi]) { waehle(L[hi]); e.preventDefault(); }
  });
  q.addEventListener("blur", () => setTimeout(() => { if (document.activeElement !== q) zu(); }, 120));
  weg.onmousedown = e => e.preventDefault(); weg.onclick = () => { q.value = ""; weg.hidden = true; zu(); q.focus(); };
}
