// Oberfläche (seit 27.12.2026 ohne Seitenleiste): schwebende Karten links – Suche (suche.js), Menü und Auswahl (Zug, Bahnhof,
// Haltestelle, Strecke) – und rechts Uhr mit Echtzeit-Anzeige. Die Auswahl wird zweimal pro Sekunde nachgeführt; neu
// geschrieben wird nur, was sich geändert hat (sonst gehen Rollen, Fokus und Klicks verloren).
import { B } from "../kern/basis.js";
import { zh, clock, clockSec, fmtDelay, DAYNAME, dayType } from "../kern/zeit.js";
import { services, tagRuns, aktivZwischen, istDatiert, fpBrauche } from "../kern/fahrplan.js";
import { trainPos } from "../kern/wege.js";
import { RT, rtFor, delayNow } from "../kern/echtzeit.js";
import { foWunsch } from "../kern/formation.js";
import { S, KLASSEN, TNAME, DNAME, TYPES } from "../zustand.js";
import { K, markSt, kartenAuswahl, fit, flug } from "../karte/karte.js";
import { $, X, Y, wgs, an, istHandy } from "../util.js";
import { FOLGE, folgen, folgenAus } from "../karte/folgen.js";
import { sucheStarten } from "./suche.js";

// ---- Fahrzeugarten im Menü ----
function zugLegende() {
  const box = $("tlegend"), vsp = S.colMode === "vsp"; box.replaceChildren();
  for (const c of vsp ? ["d0", "d1", "d2", "dn"] : KLASSEN) {
    const b = document.createElement("button"); b.innerHTML = `<i class="dot ${c}"></i><b>${vsp ? DNAME[c] : TNAME[c]}</b><span class="n">${vsp ? S.zaehlerD[c] : S.zaehler[c]}</span>${vsp ? "" : '<i class="schalter"></i>'}`;
    if (vsp) b.disabled = true; else { b.setAttribute("aria-pressed", S.onTr[c]); b.onclick = () => { S.onTr[c] = !S.onTr[c]; b.setAttribute("aria-pressed", S.onTr[c]); }; } box.append(b); }
}
function farbModus(m) { S.colMode = m; try { localStorage.setItem("zkFarbe", m); } catch (e) { } document.querySelectorAll("#colmode button").forEach(b => b.setAttribute("aria-pressed", b.dataset.v === m)); zugLegende(); }

// ---- Menü und Auswahl: immer nur eine Karte sichtbar ----
let suchtGerade = false;
const blaetter = () => { const m = $("menueKnopf").getAttribute("aria-expanded") === "true"; $("menue").hidden = !m || suchtGerade; $("detail").hidden = m || suchtGerade || !$("detail").firstChild; };
function menue(auf) { $("menueKnopf").setAttribute("aria-expanded", auf); blaetter(); }
function blatt(html) { const d = $("detail"); d.innerHTML = `<button class="zu" id="detailZu" aria-label="Schliessen">×</button>` + html; d.scrollTop = 0; $("detailZu").onclick = auswahlWeg; menue(false); teile = {}; }
let teile = {};   // zuletzt geschriebener Inhalt je Teil
function setzeTeil(id, html) { if (teile[id] === html) return false; const e = $(id); if (!e) return false; teile[id] = html; e.innerHTML = html; return true; }

export function auswahlWeg() { S.sel = S.selSt = S.selHalt = S.selLn = null; vonHalt = null; markSt(null); kartenAuswahl(); $("detail").replaceChildren(); teile = {}; blaetter(); }
let vonHalt = null;   // Zug wurde auf der Abfahrtstafel dieses Bahnhofs angetippt → «zurück»
const gleis = g => g && /^\d/.test(g) ? "Gl. " + g.replace(/(\d)([A-Z]+)$/, "$1 $2") : "";
const haltName = n => n.replace(/ \((Bus|Tram)\)'*$/, "");

// ---- Bahnhof und Haltestelle: Abfahrten zuerst ----
function halt(n, zoom) {
  S.sel = S.selLn = S.selSt = null; S.selHalt = n; markSt(null); const s = B.STX[n], art = { bus: "Bushaltestelle", b: "Bergbahn" }[s.a] || "Haltestelle";
  blatt(`<div class="kopf"><p class="art">${art}</p><h2>${haltName(n)}</h2></div><ul class="deps" id="deps"></ul>`); kartenAuswahl(); abfahrten(n); if (zoom) flug(wgs(X(s), Y(s)), 16);
}
export function bahnhof(n, zoom) {
  if (!B.ST[n]) { if (B.STX[n]) halt(n, zoom); return; }
  S.selHalt = S.sel = S.selLn = null; S.selSt = n; markSt(n);
  const s = B.ST[n], o = B.byStation[n], lines = [...o.lines].sort((a, b) => "fvrvsm".indexOf(B.LINES[a].type) - "fvrvsm".indexOf(B.LINES[b].type));
  blatt(`<div class="kopf"><p class="art">Bahnhof</p><h2>${n}</h2></div><ul class="deps" id="deps"></ul>
    <details class="mehr"><summary>Strecken und Nachbarbahnhöfe <span>${lines.length + o.nb.size}</span></summary>
    <div class="chips">${lines.map(i => `<button class="chip" data-l="${i}"><i class="${B.LINES[i].type}"></i>${B.LINES[i].name}</button>`).join("")}</div><div class="chips">${[...o.nb].sort().map(b => `<button class="chip" data-s="${b}">${b}</button>`).join("")}</div></details>`);
  verweise(); kartenAuswahl(); abfahrten(n); if (zoom) flug(wgs(X(s), Y(s)), 15.6);
}
function verweise() { $("detail").querySelectorAll("[data-s]").forEach(b => b.onclick = () => bahnhof(b.dataset.s, true)); $("detail").querySelectorAll("[data-l]").forEach(b => b.onclick = () => strecke(+b.dataset.l)); }
export function strecke(i) {
  S.sel = S.selSt = S.selHalt = null; S.selLn = i; markSt(null); const L = B.LINES[i], km = L.km.reduce((a, b) => a + b, 0);
  blatt(`<div class="kopf"><p class="art">${TYPES[L.type].short} · ${L.stops.length} Bahnhöfe · ca. ${Math.round(km)} km</p><h2>${L.name}</h2></div>
    <ol class="stops" style="--c:var(--${L.type})">${L.stops.map((s, j) => `<li><button data-s="${s}">${s}</button>${j ? `<span class="km">+${L.km[j - 1].toFixed(1)} km</span>` : ""}</li>`).join("")}</ol>`);
  verweise(); kartenAuswahl(); const xs = L.stops.map(s => X(B.ST[s])), ys = L.stops.map(s => Y(B.ST[s])); fit([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]);
}
// Abfahrten der nächsten 45 Minuten (auch über Mitternacht); eine Zeile antippen → dieser Zug
let depListe = [];
function abfahrten(n) {
  if (!$("deps")) return; const i = B.SIDX[n], out = [], z = zh(S.simMs), svs = [...services(S.simMs), { runs: tagRuns(zh(S.simMs + 86400000)), o: -1440, t: z.t - 1440 }];
  for (const sv of svs) for (const tr of aktivZwischen(sv.runs, sv.t, sv.t + 45)) {
    if (tr.t1 < sv.t || tr.t0 > sv.t + 45) continue; const rt = rtFor(tr, sv.o);
    tr.st.forEach((St, j) => { if (St.i !== i || j === tr.st.length - 1) return; const dm = St.d - sv.t, dl = rt ? rt.dd[j] : 0; if (dm + dl / 60 < -0.5 || dm > 45) return; out.push({ dm, tr, o: sv.o, dl, gl: (rt && rt.G && rt.G[j]) || St.gl, cx: rt && (rt.canc || rt.sc[j]) }); });
  }
  out.sort((a, b) => a.dm - b.dm); const u = new Set(); for (let j = out.length - 1; j >= 0; j--) { const key = out[j].tr.label + "|" + Math.round(out[j].dm) + "|" + out[j].tr.to; if (u.has(key)) out.splice(j, 1); else u.add(key); }
  depListe = out.slice(0, 14); const bahn = !!B.ST[n];
  const neu = setzeTeil("deps", depListe.length ? depListe.map((o, j) => `<li><button data-j="${j}"><time class="${o.cx ? "cx" : ""}">${clock(S.simMs + o.dm * 60000)}</time><span class="badge ${o.tr.cls}">${o.tr.label}</span><span class="to">${o.tr.to}${o.cx ? '<span class="cxl">fällt aus</span>' : o.dl >= 60 ? `<span class="late">${Math.round(o.dl / 60)} Min. später</span>` : ""}</span><span class="gl">${bahn ? gleis(o.gl) : ""}</span></button></li>`).join("") : `<li class="leer">Keine Abfahrten in den nächsten 45 Minuten</li>`);
  if (neu) $("deps").querySelectorAll("button").forEach(b => b.onclick = () => { const d = depListe[+b.dataset.j]; if (d) { zug(d.tr, d.o, true); vonHalt = n; zurueckZeigen(); } });
}
function zurueckZeigen() { const b = $("zurueck"); if (!b) return; b.hidden = !vonHalt; if (vonHalt) { b.textContent = "‹ " + haltName(vonHalt); b.onclick = () => { const n = vonHalt; vonHalt = null; folgenAus(); bahnhof(n, true); }; } }

// ---- Zug: Linie, Lage, nächster Halt, Halte als Linie mit dem Zug an seiner Stelle ----
const KAMERA = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="10" cy="10" r="3"/><circle cx="10" cy="10" r="6.500"/><path d="M10 1.500v3M10 15.500v3M1.500 10h3M15.500 10h3"/></svg>';
const PFEIL = '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 2v8M3 7l3 3 3-3"/></svg>';
let alle = false;   // frühere Halte zeigen
export function zug(tr, o, folge) {
  const neu = !S.sel || S.sel.tr !== tr || S.sel.o !== o || !$("trip"); if (neu) foWunsch(tr, o);
  S.sel = { tr, o }; S.selSt = S.selHalt = S.selLn = null; const rt = rtFor(tr, o), t = zh(S.simMs).t + o, p = rt && rt.canc ? null : trainPos(tr, t, rt);
  if (neu) {
    alle = false; vonHalt = null; markSt(null); kartenAuswahl();
    blatt(`<div class="kopf"><button class="zurueck" id="zurueck" hidden></button><p class="art">${TNAME[tr.cls].replace(/ \(.*/, "")}${tr.zn && /^(fv|rv|s)$/.test(tr.cls) ? " · Zug " + tr.zn : ""}</p><div class="linie"><span class="badge ${tr.cls}">${tr.label}</span><span class="lage" id="lage"></span></div><h2 style="margin-top:9px">${tr.to}</h2></div>
      <div class="naechst" id="naechst"></div><button class="folgen" id="folgen"></button><button class="frueher" id="frueher" hidden></button><ol class="trip" id="trip" style="--c:var(--${{ fv: "tfv", rv: "trv", s: "ts", tr: "ttr", sch: "tsch", bb: "tbb", bus: "tbus" }[tr.cls]})"></ol>`);
    $("folgen").onclick = () => { if (FOLGE.an) folgenAus(); else folgen(tr, o); zug(tr, o); }; $("frueher").onclick = () => { alle = !alle; zug(tr, o); };
  }
  if (folge && p) folgen(tr, o);
  const at = tm => clock(S.simMs + (tm - t) * 60000), dl = delayNow(rt, p), lage = $("lage"), aus = rt && rt.canc;
  lage.className = "lage " + (aus ? "aus" : !rt ? "" : dl >= 60 ? "spaet" : "ok"); lage.textContent = aus ? "fällt heute aus" : !rt ? "nur Fahrplan" : dl >= 60 ? Math.round(dl / 60) + " Min. verspätet" : "pünktlich";
  // nächster Halt
  const min = m => m < 1 ? "gleich" : "in " + Math.floor(m) + " Min."; let h = "";
  const vor = !p && !aus && t < tr.t0;
  if (p && p.moving) { const j = p.next, St = tr.st[j], d = rt ? rt.da[j] / 60 : 0; h = `<small>Nächster Halt</small><b>${haltName(B.SN[St.i])}</b><span>${min(St.a + d - t)}</span><em>Ankunft ${at(St.a + d)}${glText(tr, rt, j)}</em>`; }
  else if (p) { const j = p.stop, St = tr.st[j], d = rt ? rt.dd[j] / 60 : 0, end = j === tr.st.length - 1; h = `<small>${end ? "Endstation" : "Hält in"}</small><b>${haltName(B.SN[St.i])}</b><span>${end ? "" : min(St.d + d - t)}</span><em>${end ? "Angekommen" : "Abfahrt " + at(St.d + d)}${glText(tr, rt, j)}</em>`; }
  else if (vor) { const St = tr.st[0]; h = `<small>Noch nicht unterwegs</small><b>${haltName(B.SN[St.i])}</b><span>${min(St.d - t)}</span><em>Abfahrt ${at(St.d)}${glText(tr, rt, 0)}</em>`; }
  else h = `<small>${aus ? "Dieser Zug fährt heute nicht" : "Fahrt beendet"}</small><b>${haltName(tr.to)}</b>`;
  setzeTeil("naechst", h);
  const fb = $("folgen"); fb.hidden = !p; fb.classList.toggle("an", FOLGE.an); fb.setAttribute("aria-pressed", FOLGE.an); setzeTeil("folgen", KAMERA + (FOLGE.an ? "Nicht mehr folgen" : "Kamera folgen"));
  // Halte
  const hier = p ? (p.moving ? p.next - 1 : p.stop) : vor ? 0 : aus ? -1 : tr.st.length, ab = alle || hier < 3 ? 0 : hier - 1, fr = $("frueher"); fr.hidden = hier < 3; fr.textContent = alle ? "Frühere Halte ausblenden" : hier - 1 + " frühere Halte anzeigen";
  setzeTeil("trip", tr.st.slice(ab).map((St, k) => { const j = k + ab, tm = j === 0 ? St.d : St.a, d = rt ? (j === 0 ? rt.dd[j] : rt.da[j]) : 0, cx = rt && (rt.canc || rt.sc[j]), cls = (j < hier || (j === hier && p && p.moving) ? "done" : "") + (p && j === hier ? " hier" : "") + (p && (p.moving ? p.next : p.stop) === j ? " next" : "");
    return `<li class="${cls}"><time class="${cx ? "cx" : ""}">${at(tm)}</time><b>${haltName(B.SN[St.i])}${cx ? '<span class="cxl">fällt aus</span>' : d >= 60 ? `<span class="late">${fmtDelay(d).replace("′", " Min.")} · ${at(tm + d / 60)}</span>` : ""}</b><span class="gl">${gleisJetzt(tr, rt, j)}</span>${p && j === hier ? `<i class="jetzt">${PFEIL}</i>` : ""}</li>`; }).join(""));
  $("trip").style.setProperty("--f", p && p.moving ? Math.max(0, Math.min(1, p.f)).toFixed(3) : 0);
}
const gleisJetzt = (tr, rt, j) => /^(fv|rv|s)$/.test(tr.cls) ? gleis((rt && rt.G && rt.G[j]) || tr.st[j].gl) : "";
const glText = (tr, rt, j) => { const g = gleisJetzt(tr, rt, j); return g ? " · " + g.replace("Gl.", "Gleis") : ""; };

// ---- Echtzeit-Anzeige ----
function echtzeitAnzeige() {
  const el = $("rt"), setze = (state, msg, kurz) => { el.dataset.state = state; el.title = msg; $("rtTxt").textContent = kurz || msg; $("rtNote").textContent = state === "on" ? "" : msg; };
  if (RT.on) { const age = (Date.now() - RT.at) / 60000, hh = clock(RT.at); if (age > 5) setze("stale", `Echtzeit veraltet (Stand ${hh})`, "Stand " + hh); else setze("on", `Echtzeit, Stand ${hh}`, "Echtzeit"); if (RT.fehler) $("rtNote").textContent = RT.fehler; }
  else if (RT.fehler) setze("err", RT.fehler, "Nur Fahrplan"); else setze("wait", "Echtzeitdaten werden geholt …", "Lädt …");
}
export function seiteStarten() {
  farbModus(S.colMode); document.querySelectorAll("#colmode button").forEach(b => b.onclick = () => farbModus(b.dataset.v));
  $("menueKnopf").onclick = () => menue($("menueKnopf").getAttribute("aria-expanded") !== "true"); $("menueZu").onclick = () => { menue(false); $("menueKnopf").focus(); };
  sucheStarten({ zug: (tr, o) => zug(tr, o, true), halt: n => bahnhof(n, true), ort: x => { auswahlWeg(); menue(false); folgenAus(); flug(x.ll, x.z); } }, auf => { suchtGerade = auf; blaetter(); });
  addEventListener("keydown", e => { if (e.key === "/" && !/^(INPUT|TEXTAREA)$/.test((document.activeElement || {}).tagName || "") && !document.querySelector("dialog[open]")) { e.preventDefault(); $("q").focus(); } });
  an("bahnhof", n => bahnhof(n)); an("strecke", i => strecke(i)); an("zug", (tr, o) => zug(tr, o)); an("leer", () => { auswahlWeg(); if (istHandy()) menue(false); }); an("folgen", () => { if (S.sel) zug(S.sel.tr, S.sel.o); });
  an("echtzeit", echtzeitAnzeige); echtzeitAnzeige(); setInterval(echtzeitAnzeige, 15000);
}
// zweimal pro Sekunde: Zähler, Fahrplan-Hinweis, offene Auswahl nachführen
export function seiteTakt() {
  const z = S.zaehler, zz = zh(S.simMs); fpBrauche(S.simMs);
  if (!$("menue").hidden) {
    $("live").textContent = `${z.fv + z.rv + z.s + z.tr + z.sch} unterwegs` + (RT.on ? ` · ${S.spaet} verspätet · ${S.ausfall} fallen aus` : "");
    document.querySelectorAll("#tlegend .n").forEach((n, j) => n.textContent = S.colMode === "vsp" ? S.zaehlerD[["d0", "d1", "d2", "dn"][j]] : z[KLASSEN[j]]);
    $("daytype").textContent = istDatiert(zz.date) ? `Fahrplan vom ${+zz.date.slice(8)}.${+zz.date.slice(5, 7)}.${zz.date.slice(0, 4)}` : tagRuns(zz) ? `Ersatzfahrplan ${DAYNAME[dayType(zz.wd)]}` : "Fahrplan wird geladen …";
  }
  $("menuePunkt").hidden = $("sperrInfo").hidden;
  if (S.sel) zug(S.sel.tr, S.sel.o); else if ((S.selSt || S.selHalt) && $("deps")) abfahrten(S.selSt || S.selHalt);
}
export const uhr = () => { $("clk").textContent = clockSec(S.simMs); };
