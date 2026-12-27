// ZugKarte – Einstieg: Grunddaten laden, Karte und Seitenleiste starten, Bildschleife
import { stadtStarten } from "./karte/stadt.js";
import { ladeBasis } from "./kern/basis.js";
import { bauwerkeLaden } from "./kern/bauwerke.js";
import { fpBrauche } from "./kern/fahrplan.js";
import { sperrLaden, SPERR } from "./kern/wege.js";
import { echtzeitStart } from "./kern/echtzeit.js";
import { zh } from "./kern/zeit.js";
import { S } from "./zustand.js";
import { K, karteStarten } from "./karte/karte.js";
import { fahrzeugeStarten, fahrzeugeBerechnen, FZ } from "./karte/fahrzeuge.js";
import { Z3, zuege3dSchalter } from "./karte/zuege3d.js";
import { welt3dStarten, W3 } from "./karte/welt3d.js";
import { gleiseStarten, GL } from "./karte/gleise.js";
import { wetterStarten, WE } from "./karte/wetter.js";
import { schneeStarten } from "./karte/schnee.js";
import { verkehrStarten, VK } from "./karte/verkehr.js";
import { baustellenStarten } from "./karte/baustellen.js";
import { strassenStarten, STR } from "./karte/strassen.js";
import { baeumeStarten, BA } from "./karte/baeume.js";
import { brunnenStarten } from "./karte/brunnen3d.js";
import { wasserStarten, WA } from "./karte/wasser3d.js";
import { haeuserStarten } from "./karte/haeuser.js";
import { daecherStarten, DA } from "./karte/daecher.js";
import { bahnhoefeStarten, BF } from "./karte/bahnhoefe3d.js";
import { schienenStarten } from "./karte/schienen3d.js";
import { busBrauche, BUS } from "./kern/busse.js";
import { tageszeitStarten, TZ } from "./karte/tageszeit.js";
import { folgeBild, folgenStarten, FOLGE } from "./karte/folgen.js";
import { lichterStarten } from "./karte/lichter.js";
import { seiteStarten, seiteTakt, uhr } from "./ui/seite.js";
import { an } from "./util.js";
import { feedbackStarten, ortAusAdresse } from "./ui/feedback.js";
import { quellenStarten } from "./ui/quellen.js";
import { strassen3dStarten } from "./karte/strassen3d.js";
import { fahrleitungStarten } from "./karte/fahrleitung.js";
import { schattenStarten } from "./karte/schatten.js";
import { vorratStarten } from "./kern/vorrat.js";

let takt = 0, sek = -1;
function bild(now) {
  const dt = Math.min(now - S.lastReal, 1000); S.lastReal = now;
  if (S.speed === 1) S.simMs = Date.now(); else S.simMs += dt * S.speed;   // immer Echtzeit (anhalten/raffen nur noch für Tests über __zk.S.speed)
  SPERR.heute = SPERR.teile.size > 0 && SPERR.datum === zh(S.simMs).date;
  const s = Math.floor(S.simMs / 1000); if (s !== sek) { sek = s; uhr(); }
  if (K.bereit && K.fz) { folgeBild(now); fahrzeugeBerechnen(now); }
  if (now - takt > 500) { takt = now; seiteTakt(); if (K.bereit) busBrauche(S.simMs, K.map); }
  requestAnimationFrame(bild);
}
(async () => {
  await ladeBasis();
  fpBrauche(S.simMs);
  seiteStarten(); karteStarten(); feedbackStarten(); if (window.ZK_LOCAL && window.ZK_LOCAL.mode === "server") quellenStarten();
  an("karte", () => ortAusAdresse(K.map));
  an("karte", () => { if (!K.ersatzStil) try { tageszeitStarten(); } catch (e) { console.error(e); } welt3dStarten(); strassen3dStarten(); if (!K.ersatzStil) stadtStarten(); fahrleitungStarten(); baeumeStarten(); brunnenStarten(); wasserStarten(); daecherStarten(); if (!K.ersatzStil) haeuserStarten(); bahnhoefeStarten(); schienenStarten(); wetterStarten(); if (!K.ersatzStil) schneeStarten(); verkehrStarten(); baustellenStarten(); gleiseStarten(); strassenStarten(K.map); zuege3dSchalter(); fahrzeugeStarten(); folgenStarten(); if (!K.ersatzStil) lichterStarten(); if (!K.ersatzStil) schattenStarten(); K.fz = true; if (window.ZK_LOCAL && window.ZK_LOCAL.mode === "server") vorratStarten(K.map).catch(e => console.warn(e)); });
  bauwerkeLaden(); echtzeitStart(); sperrLaden(); setInterval(sperrLaden, 30 * 60000);
  requestAnimationFrame(bild);
  // für Tests und Messungen
  window.__zk = { S, K, zh, FZ, Z3, W3, GL, WE, VK, BUS, STR, BA, WA, DA, BF, TZ, FOLGE };
})();
