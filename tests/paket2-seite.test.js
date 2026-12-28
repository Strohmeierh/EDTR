// Paket 2 (08.12.2026), Seite EDTR: Zeitstrahl «Prognose nächste 6 h» und Verlauf, beide im Wetter-Panel.
// Einbindung (HTML, Aufrufe), Daten aus dem einen Open-Meteo-Abruf (15 Felder), Start aus dem Speicher, Minutentakt, Bänder
// DABS (gleich aiDabsAmpel des KI-Fensters) und ED-R 132 (seit 08.12.2026 abends wie EDSF: Marke aus aiHeuberg mit dem
// höheren lvl von A und B, Fenster aus ai_status.json heuberg), kein Thermik-Band (Motorflug), Tipp-Verhalten, Fehler in
// einem Band oder im Zeitstrahl lassen die Ampel stehen, Verlauf aus der Quelle der Anzeige
// (Platzstation, im Rückfall Möhlin mit eigenem Titel, bei Basel oder ohne Quelle keine Karte), Notschalter P2.an. Das ganze
// Hauptskript läuft mit gestelltem DOM, gestellter Uhr, localStorage und Netz (Aufbau wie tests/paket2-seite.test.js der
// EDSF-Seite und tests/paket1-seite.test.js, Export interner Funktionen über window.__t nur im ausgewerteten Text). Die Daten
// sind eingefroren (tests/fixtures/paket2/: echte Open-Meteo-Antwort, dabs.json und ai_status.json vom 08.12.2026, erzeugte
// Platzstation mit 37 Meldungen in 3 h und erzeugte Stationsdatei von Möhlin; Kameras, METAR und die Platzstation mit
// 6 Meldungen aus tests/fixtures/paket1/), nie data/*.json. Die Tests setzen keine «Jetzt»-Zeile voraus.
// Nachtrag 09.12.2026 (Plan «Zeile Tag»): Zeile «Tag» mit Flächen und Textfeldern statt Strichen (Zeiten wie die Sonnenzeile),
// «jetzt» als Zeile über «Tag» und als Strich in jeder Spur; die Legende nennt weiter immer Sonnenuntergang und Ende (Entscheid
// Hubert 09.12.2026).
// Aufruf im Repo-Root: node --test
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const SRC = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').replace(/\r\n/g, '\n');
function cut(from, to) {
  const a = SRC.indexOf(from);
  if (a < 0 || SRC.indexOf(from, a + 1) >= 0) throw new Error('Anker in index.html fehlt oder ist nicht eindeutig: ' + from);
  const b = SRC.indexOf(to, a);
  if (b < 0) throw new Error('Endanker in index.html fehlt: ' + to);
  return SRC.slice(a, b);
}
const datei = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const clone = (o) => JSON.parse(JSON.stringify(o));
const MIN = 60000, ROT = '#ef4444', GRUEN = '#10b981';
const NOW = Date.parse('2026-12-08T13:40:00Z');                 // 14:40 in Herten
const tick = async (n) => { for (let i = 0; i < (n || 30); i++) await new Promise((r) => setImmediate(r)); };
function mkStore(init) {
  const m = new Map(Object.entries(init || {}));
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
}
const eintrag = (t, d) => JSON.stringify({ v: 1, t, d });

/* ── Daten: eingefroren ── */
const FIX = (p) => datei('tests/fixtures/' + p);
const OM = JSON.parse(FIX('paket2/open_meteo_48h.json'));
const AI = JSON.parse(FIX('paket2/ai_status.json'));
const DABS = JSON.parse(FIX('paket2/dabs.json'));
const CAM = JSON.parse(FIX('paket1/cam-status.json'));
const METAR = JSON.parse(FIX('paket1/metar_taf.json'));
// Platzstation wie scripts/fetch_station.py sie seit Paket 2 schreibt: 37 Meldungen von 10:35:20 bis 13:35:32 UTC, eine ohne
// Böe, eine ohne Temperatur; jüngste 9,2 kt, Böe 10,5 kt, 2,8 °C, Taupunkt -0,8 °C
const ST_3H = FIX('paket2/station_3h.json');
const ST_OBJ = JSON.parse(ST_3H);
// Stand des Repos vom 08.12.2026 (vor Paket 2): 6 Meldungen in 25 min, jüngste 13:34:47 UTC
const ST_LIVE = FIX('paket1/station.json');
// Stationsdatei Möhlin: Zehnminutenwerte 09:00 bis 13:20 UTC; 11:20 ohne Böe, 11:30 ohne Temperatur, 11:40 ohne Wind
const MOE_3H = FIX('paket2/moe_3h.csv');
const stationText = (samples) => JSON.stringify(Object.assign({}, ST_OBJ, { samples }), null, 1) + '\n';
const iso = (ms) => new Date(ms).toISOString().replace('.000Z', '+00:00');
const verschoben = (ms) => stationText(ST_OBJ.samples.map((s) => Object.assign({}, s, { t_utc: iso(Date.parse(s.t_utc) + ms) })));
const moeBis = (hhmm) => MOE_3H.split('\n').filter((z, i) => i === 0 || (z && z.slice(15, 20) <= hhmm)).join('\n') + '\n';
// VQHA80 («YYYYMMDDHHMM»): Möhlin 20 km/h aus 212°, Böe 30 km/h, 5,2 °C, Taupunkt 1,0 °C; Basel 15 km/h aus 250°
const zz = (n) => String(n).padStart(2, '0');
function vqCsv(tMs, ohneMoe) {
  const d = new Date(tMs), s = d.getUTCFullYear() + zz(d.getUTCMonth() + 1) + zz(d.getUTCDate()) + zz(d.getUTCHours()) + zz(d.getUTCMinutes());
  return 'Station/Location;Date;tre200s0;ure200s0;tde200s0;fu3010z0;fu3010z1;dkl010z0;pp0qnhs0;prestas0;rre150z0\n' +
    'KLO;' + s + ';6.0;70;1.0;10.0;15.0;250;1033.0;960.0;0.0\n' + (ohneMoe ? '' : 'MOE;' + s + ';5.2;75;1.0;20.0;30.0;212;1035.4;995.1;0.0\n') +
    'BAS;' + s + ';4.0;70;0.5;15.0;25.0;250;1034.0;980.0;0.0\n';
}
const VQ = vqCsv(Date.parse('2026-12-08T13:30:00Z'));
const MOE_URL = 'https://data.geo.admin.ch/ch.meteoschweiz.ogd-smn/moe/ogd-smn_moe_t_now.csv';
const SMN_URL = 'https://data.geo.admin.ch/ch.meteoschweiz.messwerte-aktuell/VQHA80.csv';
const OM_FELDER = ['wind_speed_10m', 'wind_direction_10m', 'wind_gusts_10m', 'precipitation_probability', 'precipitation', 'cloud_cover', 'cape', 'weather_code',
  'visibility', 'cloud_cover_low', 'freezing_level_height', 'wind_speed_850hPa', 'wind_direction_850hPa', 'wind_speed_700hPa', 'wind_direction_700hPa'];
function netzVon(over) {
  over = over || {};
  const liste = [[MOE_URL, 'moe', MOE_3H], [SMN_URL, 'smn', VQ], ['data/station.json?t=', 'station', ST_3H], ['https://api.open-meteo.com/', 'om', OM],
    ['data/cam-status.json?t=', 'cam', CAM], ['data/ai_status.json?t=', 'ai', AI], ['data/dabs.json?t=', 'dabs', DABS], ['data/metar_taf.json?t=', 'metar', METAR]];
  return (url) => {
    for (const [vor, name, wert] of liste) if (url.startsWith(vor)) return Object.prototype.hasOwnProperty.call(over, name) ? over[name] : wert;
    return null;
  };
}
function spaeter() { let ja; const p = new Promise((r) => { ja = r; }); return { p, ja }; }

/* ── Hauptskript mit gestelltem DOM ── */
const MAIN_RAW = cut('  (function () {\n    /* ── Dropdown Menü', '\n  // ===== OGN Fluganalyse');
const ENDE = MAIN_RAW.lastIndexOf('  })();');
const EXPORT = '    window.__t = { renderBriefing: renderBriefing, briefing: function () { return briefing; }, ai: function () { return ai; },' +
  ' wx: function () { return wx; }, loadAi: loadAi, loadWetter: loadWetter, aiDabs: aiDabs, aiDabsAmpel: aiDabsAmpel, aiHwMarke: aiHwMarke,' +
  ' aiHeuberg: aiHeuberg, AI_GREY: AI_GREY, AI_ZIEL: AI_ZIEL, p2Morgen: p2Morgen, p2Tag: p2Tag };\n';
const MAIN = MAIN_RAW.slice(0, ENDE) + EXPORT + MAIN_RAW.slice(ENDE);
const ZIEL_TOP = { 'ai-ziel-dabs': 640, 'ai-ziel-hb': 900 };   // Lage der Abschnitte im KI-Fenster (Rumpf oben bei 100)

function seite(o) {
  o = o || {};
  const ids = {}, klassen = {};
  for (const m of SRC.slice(0, SRC.indexOf('<script>')).matchAll(/<([a-z0-9]+)\b([^>]*?)\bid="([^"]+)"([^>]*)>/g)) {
    ids[m[3]] = m[1];
    const c = /\bclass="([^"]*)"/.exec(m[2] + ' ' + m[4]);
    klassen[m[3]] = c ? c[1] : '';
  }
  const els = {}, log = [];
  function mkEl(id, tag, cls) {
    const attrs = {}, set = new Set(String(cls || '').split(/\s+/).filter(Boolean)), lst = {};
    let html = '';
    const el = {
      id, nodeType: 1, tagName: String(tag || 'div').toUpperCase(), textContent: '', title: '', dataset: {}, style: { setProperty() {} },
      scrollTop: 0, top: 0, parentNode: null, listeners: lst, schreib: 0,       // schreib: Zahl der Schreibvorgänge auf innerHTML
      get className() { return [...set].join(' '); },
      set className(v) { set.clear(); String(v).split(/\s+/).filter(Boolean).forEach((x) => set.add(x)); },
      get innerHTML() { return html; }, set innerHTML(v) { html = String(v); el.schreib++; },
      classList: {
        add: (...c) => c.forEach((x) => set.add(x)), remove: (...c) => c.forEach((x) => set.delete(x)), contains: (c) => set.has(c),
        toggle: (c, f) => { const on = f === undefined ? !set.has(c) : !!f; if (on) set.add(c); else set.delete(c); return on; }
      },
      setAttribute: (n, v) => { attrs[n] = String(v); }, getAttribute: (n) => (n in attrs ? attrs[n] : null), removeAttribute: (n) => { delete attrs[n]; },
      addEventListener: (ev, f) => { (lst[ev] = lst[ev] || []).push(f); },
      appendChild() {}, focus() {}, closest: () => null, scrollIntoView: () => { log.push('scrollIntoView ' + id); },
      getBoundingClientRect: () => ({ top: el.top }),
      querySelector: (sel) => (id === 'ai-modal' && sel === '.brf-modal-body' ? rumpf : mkEl(null)), querySelectorAll: () => []
    };
    return el;
  }
  const rumpf = mkEl(null, 'div', 'brf-modal-body');            // Rumpf des KI-Fensters (ohne id)
  rumpf.top = 100;
  function getElementById(id) {
    if (Object.prototype.hasOwnProperty.call(ids, id)) {
      if (!els[id]) {
        els[id] = mkEl(id, ids[id], klassen[id]);
        if (id === 'ai-modal-content') els[id].parentNode = rumpf;
      }
      return els[id];
    }
    const inhalt = els['ai-modal-content'];                       // Abschnitte im KI-Fenster, nur wenn gezeichnet
    if (inhalt && inhalt.innerHTML.includes(' id="' + id + '"')) {
      const z = mkEl(id, 'div', 'ai-sub-head');
      z.parentNode = inhalt;
      z.top = ZIEL_TOP[id] || 0;
      return z;
    }
    return null;
  }
  const listeners = {};
  const document = {
    hidden: false, readyState: 'complete', head: mkEl(null), body: mkEl(null), documentElement: mkEl(null), getElementById,
    querySelectorAll: () => [], querySelector: () => null, getElementsByClassName: () => [],
    addEventListener: (ev, f) => { listeners[ev] = f; }, createElement: () => mkEl(null)
  };
  const clock = { now: o.now || NOW };
  class FakeDate extends Date { constructor(...a) { if (a.length) super(...a); else super(clock.now); } static now() { return clock.now; } }
  const fetched = [], errors = [], intervals = [], netz = { f: o.netz || netzVon() };
  const console = { warn: (...a) => errors.push('warn ' + a.join(' ')), error: (...a) => errors.push('error ' + a.join(' ')), log() {} };
  const fetch = (url) => {
    fetched.push(url);
    const antwort = (v) => {
      if (v === 'haengt') return new Promise(() => {});
      if (v === null || v === undefined) return Promise.reject(new Error('kein Netz: ' + url));
      if (v.__status) return Promise.resolve({ ok: false, status: v.__status, json: () => Promise.reject(new Error('kein JSON')), text: () => Promise.resolve('') });
      const txt = typeof v === 'string' ? v : JSON.stringify(v);   // Messdateien als Text, die übrigen als JSON
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(JSON.parse(txt)), text: () => Promise.resolve(txt) });
    };
    const v = netz.f(url);
    return v instanceof Promise ? v.then(antwort) : antwort(v);
  };
  const window = { console, matchMedia: () => ({ matches: false }), open() {}, addEventListener() {} };
  const store = o.store || mkStore();
  const env = {
    window, document, fetch, console, Date: FakeDate, localStorage: store,
    setInterval: (f, ms) => { intervals.push({ f, ms }); return intervals.length; }, setTimeout: () => 0, clearTimeout() {},
    IntersectionObserver: class { observe() {} }, requestAnimationFrame: () => 0, Image: class {}, Blob: class {}, URL: { createObjectURL: () => 'blob:x' }
  };
  new Function(...Object.keys(env), 'with (window) {\n' + (o.main || MAIN) + '\n}')(...Object.values(env));
  return { window, document, els, el: getElementById, rumpf, fetched, errors, store, clock, intervals, listeners, log, netz, t: window.__t,
    zeit: () => getElementById('p2-zeit'), bar: () => getElementById('briefing-bar').innerHTML,
    takt: (ms) => intervals.find((x) => x.ms === (ms || 60000)).f() };
}

/* ── Zerlegen des Zeitstrahls (wie im Kerntest) ── */
// Strich «jetzt» (seit 09.12.2026): letztes Kind jeder Spur, nur in der Ansicht nächste 6 h
const NOW_RE = '<div class="p2-now" style="left:([0-9.]+)%"></div>';
const BAND = new RegExp('(?:<button type="button" class="p2-l"(?: data-p2-ziel="([a-z]+)")?>(.*?)</button>|<div class="p2-l">(.*?)</div>)' +
  '<div class="p2-spur"(?: data-p2-ziel="([a-z]+)")?>((?:<div class="p2-balken(?: p2-th)?" style="left:[0-9.]+%;width:[0-9.]+%"></div>)*)' +
  '(?:<span class="p2-hin">([^<]*)</span>)?(?:' + NOW_RE + ')?</div>', 'g');
// Zeile «Tag»: Zeile .p2-jz (leer oder «jetzt HH:MM»), dann Beschriftung und Spur p2-tag (role und aria-label nur mit
// Sonnenzeiten) mit Flächen, Textfeldern und als letztem Kind dem Strich «jetzt»
const FL_RE = /<div class="p2-fl p2-(hell|daemm|nfl)" style="left:([0-9.]+)%;width:([0-9.]+)%"><\/div>/g;
const TX_RE = new RegExp('<div class="p2-tx p2-(t[tn])( p2-re)?" style="left:([0-9.]+)%;width:([0-9.]+)%"><span class="p2-ft p2-lang"><span>([^<]*)</span>' +
  '</span><span class="p2-ft p2-kurz"><span>([^<]*)</span></span></div>', 'g');
const TAG = new RegExp('<div class="p2-jz">(?:<span class="p2-jm" style="left:([0-9.]+)%">jetzt ([0-9]{2}:[0-9]{2})</span>)?</div>' +
  '<div class="p2-l">Tag</div><div class="p2-spur p2-tag"(?: role="img" aria-label="([^"]*)")?>((?:' + FL_RE.source + ')*(?:' +
  TX_RE.source + ')*(?:' + NOW_RE + ')?)</div>');
function zerlege(html) {
  const k = /^<button type="button" class="p2-kopf" aria-expanded="(true|false)"><span>(.*?)<\/span><span class="p2-auf">(.*?)<\/span><\/button><div class="p2-raster( p2-alt)?">/.exec(html);
  assert.ok(k, 'Kopf: ' + html.slice(0, 300));
  const r = { offen: k[1] === 'true', kopf: k[2], auf: k[3], alt: !!k[4], labels: [], zeilen: {}, tag: null, jetzt: null, aria: null, now: null,
    flaechen: [], felder: [], baender: [], weiter: null, leg: [] };
  for (const m of html.matchAll(/<div class="p2-l">([^<]*)<\/div>((?:<div class="p2-z[^"]*"(?: style="color:#[0-9a-f]{6}")?>[^<]*<\/div>){6})/g)) {
    r.labels.push(m[1]);
    r.zeilen[m[1]] = [...m[2].matchAll(/<div class="p2-z([^"]*)"(?: style="color:(#[0-9a-f]{6})")?>([^<]*)<\/div>/g)]
      .map((c) => ({ cls: c[1].trim(), farbe: c[2] || null, text: c[3] }));
  }
  assert.equal(html.split('<div class="p2-jz">').length - 1, 1, 'Zeile «jetzt» genau einmal');
  const tag = TAG.exec(html);
  assert.ok(tag, 'Zeile «Tag» fehlt');
  Object.assign(r, { tag: tag[4], jetzt: tag[1] === undefined ? null : { l: tag[1], hm: tag[2] }, aria: tag[3] === undefined ? null : tag[3],
    now: tag[14] === undefined ? null : tag[14],
    flaechen: [...tag[4].matchAll(FL_RE)].map((m) => ({ art: m[1], l: m[2], w: m[3] })),
    felder: [...tag[4].matchAll(TX_RE)].map((m) => ({ cls: m[1], re: !!m[2], l: m[3], w: m[4], lang: m[5], kurz: m[6] })) });
  for (const m of html.slice(tag.index + tag[0].length).matchAll(BAND)) {
    const label = m[2] !== undefined ? m[2] : m[3];
    r.baender.push({ titel: label.replace(/<[^>]*>/g, ''), label, ziel: m[1] || null, spurZiel: m[4] || null,
      balken: [...m[5].matchAll(/<div class="p2-balken( p2-th)?" style="left:([0-9.]+)%;width:([0-9.]+)%"><\/div>/g)]
        .map((b) => ({ th: !!b[1], l: b[2], w: b[3] })),
      hin: m[6] === undefined ? null : m[6], now: m[7] === undefined ? null : m[7] });
  }
  const w = [...html.matchAll(/<button type="button" class="p2-weiter" data-p2-ab="([^"]*)">([^<]*)<\/button>/g)];
  assert.equal(w.length, 1, 'genau ein Umschalter der Ansicht');
  r.weiter = { ab: w[0][1], text: w[0][2] };
  r.leg = [...html.matchAll(/<div class="p2-leg">(.*?)<\/div>/g)].map((m) => m[1]);
  return r;
}
// Legende seit 09.12.2026 kurz, mit Link zu Open-Meteo, ohne Zahlen und Höhen (Wortlaut im Kerntest); ohne Thermik-Band (Motorflug)
// nie mit dem Satz zum blauen Balken
const LINK_OM = '<a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a>';
const LEG = 'Prognose von ' + LINK_OM + ' für den Platz, keine Messung. Gelber Balken: Luftraum aktiv gemeldet, antippen für ' +
  'Einzelheiten. Ersetzt keine Flugplanung.';
const strahl = (s) => zerlege(s.zeit().innerHTML);
const band = (s, titel) => strahl(s).baender.find((b) => b.titel === titel);
const texte = (z, l) => z.zeilen[l].map((c) => c.text);
function achse(now) { const t0 = Math.floor((now + 1800000) / 3600000) * 3600000; return { a: t0 - 1800000, b: t0 + 19800000 }; }
const lage = (t, now) => { const A = achse(now); return ((t - A.a) / (A.b - A.a) * 100).toFixed(1); };
// Breite zwischen zwei auf 0,1 % gerundeten Kanten (wie die Flächen und Textfelder der Zeile «Tag»)
const breite = (von, bis) => ((Math.round(bis * 10) - Math.round(von * 10)) / 10).toFixed(1);
const linien = (s) => [...s.el('p2-verlauf').innerHTML.matchAll(/<polyline class="(p2-vl-[wbs])" points="([^"]*)"\/>/g)].map((m) => [m[1], m[2].split(' ').length]);
const zuletzt = (s) => { const m = /<div class="p2-vl-text">(zuletzt [^<]*)<\/div>/.exec(s.el('p2-verlauf').innerHTML); return m ? m[1] : null; };
const TITEL_PLATZ = 'Verlauf am Platz – letzte 3 h', TITEL_MOE = 'Verlauf Möhlin (Ersatz) – letzte 3 h';
// Marken fest erwartet (Markup von aiHwMarke wie im KI-Fenster, wie im Seitentest von EDSF), nicht mit derselben Formel wie
// der Code gerechnet: gelbes Dreieck gefüllt = jetzt aktiv, leer = heute noch; sonst Punkt grün (klar nicht aktiv) oder grau
const HW_VOLL = '<svg class="ai-hw" viewBox="0 0 12 11" aria-hidden="true"><path d="M6 1.2 L11 10 H1 Z" fill="#f59e0b" stroke="#f59e0b" ' +
  'stroke-width="1.5" stroke-linejoin="round"/></svg>';
const HW_LEER = HW_VOLL.replace('fill="#f59e0b"', 'fill="none"');
const PUNKT_GRAU = '<span class="brf-dot" style="background:#64748b"></span>', PUNKT_GRUEN = '<span class="brf-dot" style="background:' + GRUEN + '"></span>';

/* ════════ Einbindung ════════ */
test('Einbindung: #p2-zeit nur im Wetter-Panel (Wunsch 08.12.2026), nach der Karte Verlauf (nach METAR), als letztes Element im ' +
  'Wetter-Panel (die Karte mit den 12 h von Open-Meteo entfiel am 09.12.2026); Startbildschirm wie vor Paket 2; kein Knopf im Kopf', () => {
  assert.equal(SRC.split('id="p2-zeit"').length - 1, 1);
  const perf = SRC.indexOf('<details class="perf-box"'), wxp = SRC.indexOf('<div class="wx-panel" id="wx-panel">');
  const box = SRC.indexOf('<div id="p2-zeit"'), vlk = SRC.indexOf('<div class="wx-card" id="p2-verlauf-card"');
  assert.ok(perf > 0 && wxp > perf && vlk > wxp && box > vlk, 'Reihenfolge Rechner, Wetter-Panel, Verlauf, Zeitstrahl');
  assert.ok(SRC.includes('  </details>\n\n  <div class="wx-panel" id="wx-panel">'), 'zwischen Rechner und Wetter-Panel nichts mehr');
  assert.ok(SRC.includes('    <div class="wx-card" id="p2-verlauf-card" style="display:none;">\n' +
    '      <div class="wx-card-title" id="p2-verlauf-titel">Verlauf am Platz – letzte 3 h</div>\n      <div id="p2-verlauf"></div>\n' +
    '    </div>\n\n    <!-- Paket 2: Zeitstrahl «Prognose nächste 6 h» (Open-Meteo, Tagesgrenzen, DABS, ED-R 132), nur hier im Wetter-Panel\n' +
    '         (Wunsch 08.12.2026); Antippen klappt auf, ein Band springt zu den Einzelheiten im KI-Fenster, der Knopf unter dem\n' +
    '         Raster schaltet auf die Stunden 6 bis 12. Die Karte mit den 12 h von Open-Meteo entfiel am 09.12.2026; der\n' +
    '         Zeitstrahl ist jetzt das letzte Element im Wetter-Panel. Gezeichnet von p2Zeigen (aus renderBriefing). -->\n' +
    '    <div id="p2-zeit" style="display:none;"></div>\n  </div>\n\n  <main>'), 'danach schliesst das Wetter-Panel');
  let tiefe = 0;                           // #p2-zeit liegt im Element #wx-panel (gleiche Tiefe wie die Karten)
  for (const m of SRC.slice(wxp, box).matchAll(/<(\/?)div\b/g)) tiefe += m[1] ? -1 : 1;
  assert.equal(tiefe, 1, '#p2-zeit direkt im Wetter-Panel');
  const panel = SRC.indexOf('id="wx-panel"'), metar = SRC.indexOf('id="metar-card"'), vl = SRC.indexOf('id="p2-verlauf-card"');
  assert.ok(panel > 0 && metar > panel && vl > metar, 'Verlauf im Wetter-Panel nach METAR/TAF (und direkt vor dem Zeitstrahl, siehe oben)');
  const kopf = SRC.slice(SRC.indexOf('<header'), SRC.indexOf('</header>'));
  assert.ok(kopf.length > 0 && !/p2|Prognose nächste/.test(kopf), 'kein neuer Knopf im Seitenkopf');
});

test('Einbindung im Skript: p2Zeigen nach if (!bar) return; in renderBriefing, p2Fc in omZeigen, Haken in loadAi, Verlauf in wxZeigen; ' +
  'P2 in ft; kein eigener Abruf, Speicher oder Gruppe für den Verlauf; Feldliste; Bänder DABS und ED-R 132 je mit eigenem try/catch, ' +
  'kein Thermik-Band, Tipp-Ziele dabs und hb; Kommentar der Platzstation gleich dem Job', () => {
  assert.ok(SRC.includes("      var bar = document.getElementById('briefing-bar');\n      if (!bar) return;\n" +
    '      try { p2Zeigen(Date.now()); } catch (e) {}   // Paket 2: Zeitstrahl im Wetter-Panel; ein Fehler dort lässt die Ampel stehen\n'));
  assert.ok(SRC.includes('    function omZeigen(r, now) {\n      p2Fc = r;'));
  assert.ok(SRC.includes('          if (aiModalOpen()) renderAiModal();\n          try { p2Zeigen(Date.now()); } catch (e) {}'));
  assert.ok(SRC.includes("      wxApply(document.getElementById('wx-content'), r.moe.d || '', r.smn.d || '', now, r.station.d || '');\n" +
    '      // Paket 2: Verlauf aus der Quelle der Anzeige (alle Wege: Abruf, Speicher, Rückfall im Minutentakt)\n' +
    '      try { p2VerlaufZeigen(p2VerlaufPunkte(r, wx.quelle, now), now, P2_VL_TITEL[wx.quelle]); } catch (e) {}\n    }\n'));
  assert.equal(SRC.split("\n    var P2 = { an: true, hoehe: 'ft', frisch: 60, verlauf: 180, luecke: 25 };\n").length - 1, 1, 'P2 für EDTR');
  assert.ok(SRC.includes('keep: { cam: 1440, ai: 1440, dabs: 1440, moe: 120, smn: 120, station: 120, metar: 1440, fc: 180 } };') &&
    !/keep\.verlauf|'verlauf'/.test(SRC), 'kein eigener Speicher für den Verlauf');
  assert.equal(SRC.split("p1Quelle('").length - 1, 8, 'kein neuer Abruf (cam, ai, dabs, moe, smn, station, metar, fc)');
  assert.ok(SRC.includes("    var P1_GRUPPEN = [['Messwerte', ['moe', 'smn', 'station']], ['Prognose', ['fc']], ['Briefing', ['ai']], ['DABS', ['dabs']],\n" +
    "                      ['Kameras', ['cam']], ['METAR', ['metar']]];"), 'Gruppen der Verbindungszeile wie bisher');
  assert.ok(SRC.includes("    var p2Box = document.getElementById('p2-zeit');") && SRC.includes("    if (p2Box) p2Box.addEventListener('click', p2Klick);"));
  assert.equal(SRC.split('p2Zeigen(Date.now())').length - 1, 3, 'renderBriefing, loadAi und Tipp');
  // Ansicht 6 bis 12 h (09.12.2026): Zustand nur in der Seite, nicht gespeichert; p2Zeigen gibt ihn dem Kern mit
  assert.ok(SRC.includes('    var p2Ab = 0;'));
  assert.ok(SRC.includes('baender: p2Baender(now, p2Morgen(now, tag.sun)), offen: p2Offen,\n                              ab: p2Ab }, now);'));
  assert.ok(!/store(Set|Get)\([^)]*(p2Ab|-p2-ab)/.test(SRC), 'Ansicht nicht gespeichert');
  assert.ok(SRC.includes("      '&hourly=wind_speed_10m,wind_direction_10m,wind_gusts_10m,precipitation_probability,precipitation,cloud_cover,cape,weather_code' +\n" +
    "      ',visibility,cloud_cover_low,freezing_level_height,wind_speed_850hPa,wind_direction_850hPa,wind_speed_700hPa,wind_direction_700hPa' +\n" +
    "      '&forecast_days=2&wind_speed_unit=kn&timezone=Europe%2FBerlin';"));
  // Bänder der Seite: DABS, dann ED-R 132 (seit 08.12.2026 abends wie EDSF), jedes in einem eigenen try/catch; kein
  // Thermik-Band (Motorflug); Tipp-Ziele nur dabs und hb (KI-Fenster); Tagesende wie renderSun
  const p2b = cut('    function p2Baender(now, morgen) {', '\n    function p2Zeigen(now) {');
  assert.equal(SRC.split("titel: 'DABS'").length - 1, 1);
  assert.equal(SRC.split("titel: 'ED-R 132'").length - 1, 2, 'ED-R 132 ohne und mit Auszug von heute');
  assert.ok(p2b.indexOf("titel: 'DABS'") > 0 && p2b.indexOf("titel: 'DABS'") < p2b.indexOf("titel: 'ED-R 132'"), 'Reihenfolge DABS, ED-R 132');
  assert.deepEqual([p2b.split('\n      try {').length - 1, p2b.split('\n      } catch (e) {}\n').length - 1], [2, 2], 'je Band ein try/catch');
  assert.ok(!/titel: 'Thermik'|art: 'th'|briefing\.thermik|ziel: 'wx'|ziel === 'wx'/.test(SRC), 'kein Thermik-Band und kein Ziel «wx»');
  assert.ok(SRC.includes("      if (ziel === 'dabs' || ziel === 'hb') { p2Sprung(AI_ZIEL[ziel]); return; }"), 'Tipp: DABS und ED-R 132 ins KI-Fenster');
  assert.ok(SRC.includes("      return { sun: s, ende: unter === null ? null : { wort: 'Flugtag bis', min: unter + 30 } };"));
  // Kommentar zur Platzstation wie der Job seit Paket 2 (scripts/fetch_station.py, Etappe E3)
  assert.ok(SRC.includes('höchstens 40 in 185 min (seit\n       Paket 2; vorher 6 in 35 min)') && !SRC.includes('höchstens 6 in 35 min;'));
  const py = datei('scripts/fetch_station.py');
  assert.ok(/^MAX_SAMPLES = 40\r?$/m.test(py) && /^MAX_SPAN = timedelta\(minutes=185\)/m.test(py), 'Job: 40 Meldungen in 185 min');
});

test('Karte «Trend nächste 12 h» entfernt (09.12.2026): kein #om-card und #om-content, keine Regel .om-*, kein renderOpenMeteo; ' +
  'omAmpelWerte füllt die Ampel aus den 12 h des Zeitstrahls (omAmpel, auch im Minutentakt); der Link zu Open-Meteo steht nur ' +
  'noch in der Legende', () => {
  assert.ok(!/om-card|om-content|renderOpenMeteo|\.om-[a-z]|om-table|om-arrow|Trend nächste 12 h|12-h-Trend/.test(SRC), 'keine Reste der Karte');
  assert.ok(SRC.includes('    function omZeigen(r, now) {\n      p2Fc = r;                            // Paket 2: Zeitstrahl (gezeichnet mit renderBriefing unten)\n' +
    '      omAmpel(now);\n      renderBriefing();\n    }\n'));
  assert.ok(SRC.includes('    function omAmpel(now) {\n      var d = p2Fc ? p2Fc.d : null, om = p1Stunden(d, p2Key(d, p2Achse(now, 0).t0), 12);\n' +
    '      if (om) omAmpelWerte(om);\n      else {\n        delete briefing.capeMax; delete briefing.hasTs; delete briefing.rainProb;\n      }\n    }\n'));
  assert.ok(SRC.includes('      if (document.hidden) return;\n      omAmpel(Date.now());\n      wxPlatzAbgelaufen(Date.now());\n      renderBriefing();\n' +
    '      renderSun();\n    }, 60000);'), 'Minutentakt');
  assert.equal(SRC.split('omAmpel(').length - 1, 3, 'Funktion, omZeigen und Minutentakt');
  assert.equal(SRC.split('    function omAmpelWerte(d) {\n').length - 1, 1);
  assert.equal(SRC.split('https://open-meteo.com/').length - 1, 1, 'Link zu Open-Meteo nur in der Legende (Kern)');
  assert.ok(SRC.indexOf('https://open-meteo.com/') > SRC.indexOf('// ── Paket-2-Kern') && SRC.indexOf('https://open-meteo.com/') < SRC.indexOf('// ── Ende Paket-2-Kern'));
});

/* ════════ Rauchtest ════════ */
test('Rauchtest: ein Open-Meteo-Abruf mit 15 Feldern; Zeitstrahl mit den Werten der Antwort, Tag nach der Sonnenzeile, Bänder DABS und ' +
  'ED-R 132 (kein Thermik-Band); Verlauf aus der Platzstation', async () => {
  const rej = [], onRej = (e) => rej.push(e);
  process.on('unhandledRejection', onRej);
  try {
    const s = seite();
    await tick();
    assert.deepEqual([s.errors, rej], [[], []]);
    const om = s.fetched.filter((u) => u.startsWith('https://api.open-meteo.com/'));
    assert.equal(om.length, 1, om.join('\n'));
    assert.deepEqual(/hourly=([^&]+)/.exec(om[0])[1].split(','), OM_FELDER);
    assert.ok(om[0].includes('?latitude=47.5600&longitude=7.7483&') && om[0].includes('&forecast_days=2&wind_speed_unit=kn&timezone=Europe%2FBerlin'), om[0]);
    assert.equal(s.zeit().style.display, 'block');
    const z = strahl(s);
    assert.deepEqual([z.kopf, z.offen, z.alt], ['<b>Prognose nächste 6 h</b> · Open-Meteo, abgerufen 14:40', false, false]);
    assert.deepEqual(z.labels, ['Zeit', 'Wind kt', 'Böen kt', 'Seitenw.', 'Regen %', 'Regen mm', 'Sicht km', 'Tief %']);
    assert.deepEqual(texte(z, 'Zeit'), ['15', '16', '17', '18', '19', '20']);
    // Werte aus der Antwort (Stunden 15 bis 20), unabhängig nachgerechnet
    const i0 = OM.hourly.time.indexOf('2026-12-08T15:00'), h = (k) => OM.hourly[k].slice(i0, i0 + 6);
    assert.deepEqual(texte(z, 'Böen kt'), h('wind_gusts_10m').map((g) => String(Math.round(g))));
    assert.deepEqual(texte(z, 'Sicht km'), h('visibility').map((v) => (v >= 20000 ? '&gt;20' : (v < 5000 ? (Math.floor(v / 100) / 10).toFixed(1).replace('.', ',')
      : String(Math.floor(v / 1000))))));
    assert.deepEqual(texte(z, 'Tief %'), h('cloud_cover_low').map((v) => String(Math.round(v))));
    assert.deepEqual(texte(z, 'Regen %'), h('precipitation_probability').map((v) => String(Math.round(v))));
    // Tag (seit 09.12.2026 Flächen und Textfelder): Grenzen bei Sonnenuntergang und «Flugtag bis» wie die Sonnenzeile, das Feld
    // des Sonnenuntergangs vom Strich «jetzt» bis zur Grenze, das des Endes bis zum Ende der Achse
    const sonne = /Untergang (\d\d):(\d\d) \(Lokal\) · Flugtag bis (\d\d):(\d\d)/.exec(s.el('sunrise-bar').textContent);
    assert.ok(sonne, s.el('sunrise-bar').textContent);
    const lt = (hh, mm) => Date.UTC(2026, 11, 8, +hh - 1, +mm);
    const pu = lage(lt(sonne[1], sonne[2]), NOW), pe = lage(lt(sonne[3], sonne[4]), NOW), hu = sonne[1] + ':' + sonne[2], he = sonne[3] + ':' + sonne[4];
    assert.deepEqual(z.flaechen, [{ art: 'hell', l: '0.0', w: pu }, { art: 'daemm', l: pu, w: breite(pu, pe) }, { art: 'nfl', l: pe, w: breite(pe, 100) }]);
    assert.deepEqual(z.felder, [{ cls: 'tt', re: true, l: '2.8', w: breite(2.8, pu), lang: 'Sonnenuntergang ' + hu, kurz: 'SU ' + hu },
      { cls: 'tn', re: false, l: pe, w: breite(pe, 100), lang: 'Flugtag bis ' + he, kurz: 'bis ' + he }]);
    assert.deepEqual([z.jetzt, z.now, z.aria], [{ l: '2.8', hm: '14:40' }, '2.8', 'Tag, Sonnenuntergang ' + hu + ', Flugtag bis ' + he]);
    assert.deepEqual(z.baender.map((b) => b.now), ['2.8', '2.8'], 'Strich «jetzt» in jeder Bandspur');
    // Bänder: DABS und ED-R 132 in dieser Reihenfolge (wie EDSF, ohne Thermik); keine Thermik gerechnet; nie Rot
    assert.ok(s.t.ai().data.heuberg, 'Briefing mit heuberg');
    assert.equal(s.t.briefing().thermik, undefined, 'EDTR rechnet keine Thermik');
    assert.deepEqual(z.baender.map((b) => [b.titel, b.ziel, b.spurZiel]), [['DABS', 'dabs', 'dabs'], ['ED-R 132', 'hb', 'hb']]);
    const dabs = z.baender[0], hb = z.baender[1];
    assert.deepEqual([dabs.balken, dabs.hin], [[], 'in den nächsten 6 h nichts aktiv'], 'DABS des Tages: alles ausserhalb oder ohne Kartengebiet');
    assert.ok(dabs.label.startsWith('<span class="brf-dot" style="background:' + s.t.AI_GREY + '"></span>'));
    assert.deepEqual([hb.balken, hb.hin, hb.label], [[{ th: false, l: '0.0', w: '100.0' }], null, HW_VOLL + 'ED-R 132'],
      'ED-R 132: A (XContest) bis 11.12., B bis 16:15 Ortszeit, jetzt aktiv: gefülltes gelbes Dreieck');
    const ohneRot = s.zeit().innerHTML.replace(/<div class="p2-l">(Böen kt|Seitenw\.)<\/div>(?:<div class="p2-z[^"]*"(?: style="color:#[0-9a-f]{6}")?>[^<]*<\/div>){6}/g, '');
    assert.ok(!ohneRot.includes(ROT), 'Rot nur in Zellen von Böen und Seitenwind');
    // Verlauf: 37 Meldungen der Platzstation (eine ohne Böe, eine ohne Temperatur), Skala aus den Werten
    assert.equal(s.t.wx().quelle, 'platz');
    assert.equal(s.el('p2-verlauf-card').style.display, '');
    assert.equal(s.el('p2-verlauf-titel').textContent, TITEL_PLATZ);
    assert.deepEqual(linien(s), [['p2-vl-b', 36], ['p2-vl-w', 37], ['p2-vl-s', 36]]);
    assert.equal(zuletzt(s), 'zuletzt 14:35: Wind 9 kt, Böen 11 kt, Spread 3,6 K');
    const oben = Math.ceil(Math.max(10, ...ST_OBJ.samples.map((x) => Math.max(x.wind_kt, x.gust_kt || 0))) / 5) * 5;
    assert.ok(s.el('p2-verlauf').innerHTML.includes('>' + oben + ' kt</text>'), 'Skala bis ' + oben + ' kt');
    // kein eigener Abruf und kein eigener Speicher für den Verlauf; keine Verbindungszeile
    assert.ok(!s.fetched.some((u) => /verlauf/.test(u)) && ![...s.store.m.keys()].some((k) => /verlauf/.test(k)));
    assert.ok(!s.bar().includes('brf-netz'), 'keine Verbindungszeile');
  } finally {
    process.removeListener('unhandledRejection', onRej);
  }
});

test('Zeitstrahl erscheint nach omZeigen: vorher «keine aktuellen Daten», nach der Antwort die Werte; Notschalter P2.an aus', async () => {
  const om = spaeter();
  const s = seite({ netz: netzVon({ om: om.p }) });
  await tick();
  assert.equal(strahl(s).kopf, '<b>Prognose: keine aktuellen Daten</b>');
  om.ja(OM);
  await tick();
  assert.equal(strahl(s).kopf, '<b>Prognose nächste 6 h</b> · Open-Meteo, abgerufen 14:40');
  // P2.an false: nichts gezeichnet, Karte Verlauf aus; Ampel und Abruf wie bisher
  const aus = seite({ main: MAIN.replace("    var P2 = { an: true, hoehe: 'ft',", "    var P2 = { an: false, hoehe: 'ft',") });
  await tick();
  assert.deepEqual([aus.zeit().innerHTML, aus.zeit().style.display, aus.el('p2-verlauf-card').style.display], ['', 'none', 'none']);
  assert.ok(aus.bar().length > 0, 'Ampel gezeichnet');
  assert.equal(aus.fetched.filter((u) => u.startsWith('https://api.open-meteo.com/')).length, 1);
});

test('Start aus dem Speicher: Zeitstrahl sofort mit der gespeicherten Prognose (Zeit des Abrufs), aufgeklappt wie zuletzt, Nullgradgrenze in ft; ' +
  'Verlauf aus der gespeicherten Platzstation', () => {
  const store = mkStore({ 'edtr-p1-fc': eintrag(NOW - 20 * MIN, OM), 'edtr-p2-offen': '1', 'edtr-p1-station': eintrag(NOW - 4 * MIN, ST_3H) });
  const s = seite({ store, netz: () => 'haengt' });
  const z = strahl(s);
  assert.deepEqual([z.kopf, z.offen, z.auf], ['<b>Prognose nächste 6 h</b> · Open-Meteo, abgerufen 14:20', true, 'Weniger ▴']);
  assert.deepEqual(z.labels.slice(-4), ['Piste', '850 hPa', '700 hPa', '0 °C ft'], 'EDTR: Nullgradgrenze in ft');
  const i0 = OM.hourly.time.indexOf('2026-12-08T15:00');
  assert.deepEqual(texte(z, '0 °C ft'), OM.hourly.freezing_level_height.slice(i0, i0 + 6)
    .map((m) => String(Math.round(m * 3.28084 / 100) * 100).replace(/\B(?=(\d{3})+(?!\d))/g, '.')));
  assert.deepEqual(texte(z, '850 hPa'), OM.hourly.wind_speed_850hPa.slice(i0, i0 + 6)
    .map((kt, i) => String(Math.round(OM.hourly.wind_direction_850hPa[i0 + i])).padStart(3, '0') + '/' + Math.round(kt)));
  // Legende: Sonnenuntergang und «Flugtag bis» wie die Sonnenzeile, immer (Entscheid Hubert 09.12.2026), auch wenn beide seit
  // 09.12.2026 als Textfelder im Band stehen; kurz mit Link, ohne Höhen; ohne Thermik-Band kein blauer Balken
  const sonne = /Untergang (\d\d:\d\d) \(Lokal\) · Flugtag bis (\d\d:\d\d)/.exec(s.el('sunrise-bar').textContent);
  assert.ok(sonne, s.el('sunrise-bar').textContent);
  assert.deepEqual(z.felder.map((f) => f.lang), ['Sonnenuntergang ' + sonne[1], 'Flugtag bis ' + sonne[2]]);
  assert.deepEqual(z.leg.length, 2);
  assert.equal(z.leg[0], 'Sonnenuntergang ' + sonne[1] + ' · Flugtag bis ' + sonne[2]);
  assert.equal(z.leg[1], LEG);
  assert.ok(!/\d/.test(z.leg[1]), 'keine Zahl in der Legende, also auch keine Höhe');
  assert.deepEqual(z.baender, [], 'ohne Briefing und DABS (Abruf hängt) kein Band');
  // Verlauf aus dem Speicher der Platzstation
  assert.equal(s.el('p2-verlauf-card').style.display, '');
  assert.equal(s.el('p2-verlauf-titel').textContent, TITEL_PLATZ);
  assert.equal(zuletzt(s), 'zuletzt 14:35: Wind 9 kt, Böen 11 kt, Spread 3,6 K');
});

test('Minutentakt: Spalten rücken weiter, ab 60 min grau («veraltet»), nach 180 min keine Wetterzeilen; ohne neuen Abruf', async () => {
  const s = seite();
  await tick();
  s.netz.f = () => 'haengt';
  s.clock.now = NOW + 50 * MIN;
  s.takt();
  let z = strahl(s);
  assert.deepEqual([texte(z, 'Zeit'), z.alt, z.kopf], [['16', '17', '18', '19', '20', '21'], false, '<b>Prognose nächste 6 h</b> · Open-Meteo, abgerufen 14:40']);
  s.clock.now = NOW + 60 * MIN;
  s.takt();
  z = strahl(s);
  assert.deepEqual([z.alt, z.kopf], [true, '<b>Prognose nächste 6 h</b> · Open-Meteo, veraltet, Stand 14:40']);
  assert.ok(Object.values(z.zeilen).every((c) => c.every((x) => x.farbe === null)), 'grau ohne Ampelfarben');
  s.clock.now = NOW + 181 * MIN;
  s.takt();
  z = strahl(s);
  assert.deepEqual([z.kopf, z.labels], ['<b>Prognose: keine aktuellen Daten</b>', ['Zeit']]);
  assert.deepEqual(z.baender.map((b) => b.titel), ['DABS', 'ED-R 132'], 'die Bänder bleiben');
  assert.equal(s.fetched.filter((u) => u.startsWith('https://api.open-meteo.com/')).length, 1);
});

test('Zeitstrahl schreibt nur bei geändertem Text: neue Minute ein Schreibvorgang, gleiche Uhr (renderBriefing, Minutentakt) keiner', async () => {
  const s = seite();
  await tick();
  const z = s.zeit();
  s.netz.f = () => 'haengt';
  const vorher = z.schreib;
  assert.ok(vorher >= 1, 'beim Start gezeichnet');
  s.clock.now = NOW + MIN;
  s.t.renderBriefing();
  assert.equal(z.schreib, vorher + 1, 'neue Minute: Strich «jetzt» rückt, ein Schreibvorgang');
  s.t.renderBriefing();
  s.takt();
  assert.equal(z.schreib, vorher + 1, 'gleiche Uhr: kein Schreiben (Fokus im Zeitstrahl bleibt)');
  s.clock.now = NOW + 2 * MIN;
  s.takt();
  s.takt();
  assert.equal(z.schreib, vorher + 2);
});

/* ════════ Band DABS ════════ */
const dabsMit = (f) => { const d = clone(DABS); f(d.eintraege, d); return d; };
const LSR9 = (e) => e.find((x) => x.gebiet === 'LSR9');
const V_DABS = {
  wieGeholt: DABS,
  innen: dabsMit((e) => { LSR9(e).ausserhalb = null; }),                          // 07:00–16:30 UTC im Fluggebiet
  unlesbar: dabsMit((e) => { LSR9(e).ausserhalb = null; LSR9(e).fenster = []; }),
  nachFlugtag: dabsMit((e) => {                                                   // zweites Fenster nach flugtag_bis_utc (16:08 UTC)
    LSR9(e).ausserhalb = null;
    LSR9(e).fenster = [['2026-12-08T07:00:00+00:00', '2026-12-08T09:00:00+00:00'], ['2026-12-08T17:00:00+00:00', '2026-12-08T18:00:00+00:00']];
  })
};
test('DABS-Band gleich aiDabsAmpel: Marke wie im KI-Fenster, Balken über «jetzt» genau bei lvl 2 (alle 10 min von 04:00 bis 18:50 UTC, vier Fassungen)', async () => {
  const s = seite();
  await tick();
  assert.equal(DABS.flugtag_bis_utc, '2026-12-08T16:08:03+00:00', 'Fixture EDTR');
  const zeiten = [];
  for (let t = Date.parse('2026-12-08T04:00:00Z'); t <= Date.parse('2026-12-08T18:50:00Z'); t += 10 * MIN) zeiten.push(t);
  zeiten.push(Date.parse('2026-12-08T06:59:00Z'), Date.parse('2026-12-08T16:29:00Z'));
  const gesehen = {};
  for (const [name, d] of Object.entries(V_DABS)) {
    s.t.ai().dabs = clone(d);
    for (const now of zeiten) {
      s.clock.now = now;
      s.t.renderBriefing();
      const amp = s.t.aiDabsAmpel(s.t.aiDabs(s.t.ai().data, new Date(now))), b = band(s, 'DABS'), pos = +lage(now, now);
      const wo = name + ' ' + new Date(now).toISOString().slice(11, 16) + ' UTC (' + amp.txt + ')';
      assert.ok(b, wo + ': Band fehlt');
      assert.ok(b.label.startsWith(s.t.aiHwMarke(amp.lvl, amp.c)), wo + ': Marke');
      const ueber = b.balken.some((x) => +x.l - 0.05 <= pos && pos < +x.l + +x.w);
      assert.equal(ueber, amp.lvl === 2, wo + ': Balken über jetzt');
      assert.ok(!b.label.includes(ROT), wo + ': nie Rot');
      assert.deepEqual(strahl(s).baender.map((x) => x.titel), ['DABS', 'ED-R 132'], wo + ': Reihenfolge DABS, ED-R 132');
      gesehen[name + amp.lvl] = true;
    }
  }
  assert.deepEqual(Object.keys(gesehen).sort(), ['innen0', 'innen1', 'innen2', 'nachFlugtag0', 'nachFlugtag1', 'nachFlugtag2', 'unlesbar1', 'wieGeholt0'],
    'jede Fassung mit den erwarteten Stufen');
  // Hinweise: «Zeit nicht lesbar» auch neben Balken; nach dem Flugtag: Balken im dunklen Teil, Marke ohne Dreieck
  s.t.ai().dabs = clone(V_DABS.unlesbar); s.clock.now = NOW; s.t.renderBriefing();
  assert.deepEqual([band(s, 'DABS').balken, band(s, 'DABS').hin], [[], 'Zeit nicht lesbar']);
  s.t.ai().dabs = dabsMit((e) => { LSR9(e).ausserhalb = null; e.push(Object.assign(clone(LSR9(e)), { notam: 'W9/26', fenster: [['x', 'y']] })); });
  s.t.renderBriefing();
  assert.deepEqual([band(s, 'DABS').balken, band(s, 'DABS').hin], [[{ th: false, l: '0.0', w: '50.0' }], 'Zeit nicht lesbar']);
  s.t.ai().dabs = clone(V_DABS.nachFlugtag); s.clock.now = Date.parse('2026-12-08T13:00:00Z'); s.t.renderBriefing();
  assert.deepEqual([band(s, 'DABS').balken, band(s, 'DABS').hin], [[{ th: false, l: '75.0', w: '16.7' }], null], '18:00–19:00 Ortszeit');
  assert.ok(band(s, 'DABS').label.startsWith('<span class="brf-dot" style="background:' + s.t.AI_GREY + '"></span>'), 'beendet · wieder ab 18:00');
  const dunkel = /<div class="p2-fl p2-nfl" style="left:([0-9.]+)%;width:([0-9.]+)%"><\/div>/.exec(strahl(s).tag);
  assert.ok(dunkel && +dunkel[1] < 75 && +dunkel[1] + +dunkel[2] > 91.6, 'Balken im dunklen Teil (Nacht): ' + strahl(s).tag);
});

test('DABS-Hinweise: Speicher leer, nur Briefing, Auszug von gestern, unlesbar; solange beides lädt kein Band', async () => {
  const s = seite();
  await tick();
  const mit = (dabs, data) => { s.t.ai().dabs = dabs; if (data !== undefined) s.t.ai().data = data; s.t.renderBriefing(); return band(s, 'DABS'); };
  let b = mit(Object.assign(clone(DABS), { leer: true, eintraege: [] }));
  assert.deepEqual([b.balken, b.hin], [[], 'keine Einträge']);
  assert.ok(b.label.startsWith('<span class="brf-dot" style="background:' + GRUEN + '"></span>'), 'DABS leer: grüner Punkt');
  b = mit(null);
  assert.deepEqual([b.balken, b.hin], [[], 'Zeiten im Briefing']);
  const gestern = clone(AI);
  gestern.dabs.datum = '2026-12-07';
  b = mit(null, gestern);
  assert.equal(b.hin, 'kein Auszug von heute');
  const kaputt = clone(AI);
  kaputt.dabs.ok = false;
  b = mit(null, kaputt);
  assert.equal(b.hin, 'nicht auswertbar');
  b = mit(Object.assign(clone(DABS), { datum: '2026-12-07' }), clone(AI));
  assert.equal(b.hin, 'Zeiten im Briefing', 'Speicher von gestern: Rückfall auf das Briefing');
  const ohneDabs = clone(AI);
  delete ohneDabs.dabs;
  assert.equal(mit(null, ohneDabs), undefined, 'weder Speicher noch DABS-Feld: kein Band (wie im KI-Fenster)');
  // lädt: weder Briefing noch DABS da
  const l = seite({ netz: netzVon({ ai: 'haengt', dabs: 'haengt' }) });
  await tick();
  assert.deepEqual(strahl(l).baender, []);
});

/* ════════ Band ED-R 132 (seit 08.12.2026 abends, wie EDSF) ════════ */
// Heuberg-Teile im Format des Jobs (scripts/ai_briefing.py, heuberg_block): A aus der Tabelle der Gemeinde (heute mit von/bis
// oder kein_schiessen), ersatzweise wie B aus XContest (fenster_utc, so in der Fixture); B aus XContest mit fenster_utc oder im
// Altformat ohne fenster_utc (Record vom 16.11.: nur die Texte in heute). Fixture: A bis 11.12., B 06:45–16:15 Ortszeit.
const hbMit = (a, b, abg) => {
  const d = clone(AI);
  if (a !== undefined) d.heuberg.a = a;
  if (b !== undefined) d.heuberg.b = b;
  if (abg) d.heuberg.abgerufen_utc = abg;
  return d;
};
const HB_A_URL = 'https://www.stetten-akm.de/gemeinde/stetten-und-bundeswehr/aktuelle-schiesswarnungen';
const A_HEUTE = (x) => ({ ok: true, quelle: HB_A_URL, heute: Object.assign({ datum: '2026-12-08', unsicher: false }, x), folgetage: [] });
const A_OHNE = { ok: true, quelle: HB_A_URL, heute: null, folgetage: [] };                       // für heute keine Meldung
const B_NICHTS = { ok: true, quelle: 'https://airspace.xcontest.org/', heute: [], naechstes: null, fenster_utc: [] };
const B_JETZT = Object.assign({}, B_NICHTS, { fenster_utc: [['2026-12-08T13:00:00+00:00', '2026-12-08T15:00:00+00:00']] });   // 14–16 Uhr
const B_ALT = (heute) => ({ ok: true, quelle: 'https://airspace.xcontest.org/', heute, naechstes: '' });      // Altformat
test('ED-R-132-Band wie in EDSF: Fixture, A ohne fenster_utc (von–bis, bis 24:00, nicht aktiv, unsicher, von gestern, vorbei), ' +
  'B jetzt und später, B im Altformat, Auszug von gestern, unlesbar; Marke fest erwartet; Start aus dem Speicher', async () => {
  const s = seite();
  await tick();
  const mit = (data) => { s.t.ai().data = data; s.t.renderBriefing(); return band(s, 'ED-R 132'); };
  const so = (b, balken, hin, marke, wo) => {
    assert.ok(b, wo + ': Band fehlt');
    assert.deepEqual([b.balken, b.hin, b.label, b.ziel, b.spurZiel], [balken, hin, marke + 'ED-R 132', 'hb', 'hb'], wo);
    assert.deepEqual(strahl(s).baender.map((x) => x.titel), ['DABS', 'ED-R 132'], wo + ': Reihenfolge');
  };
  const B = (l, w) => [{ th: false, l, w }];
  so(mit(clone(AI)), B('0.0', '100.0'), null, HW_VOLL, 'Fixture: A (XContest) und B jetzt aktiv');
  // A aus der Gemeinde ohne fenster_utc: heute 15:00–16:00 Ortszeit; B ohne Fenster: leeres Dreieck (heute noch)
  so(mit(hbMit(A_HEUTE({ von: '15:00', bis: '16:00' }), B_NICHTS)), B('8.3', '16.7'), null, HW_LEER, 'A 15:00–16:00');
  // bis 24:00: Balken bis Mitternacht (in der Achse bis 20:30)
  so(mit(hbMit(A_HEUTE({ von: '20:00', bis: '24:00' }), B_NICHTS)), B('91.7', '8.3'), null, HW_LEER, 'A 20:00–24:00');
  // beide klar nicht aktiv: grüner Punkt mit Hinweis (auch «seit 10:00 nicht mehr aktiv»); A unsicher: grau
  so(mit(hbMit(A_HEUTE({ kein_schiessen: true }), B_NICHTS)), [], 'nicht aktiv gemeldet', PUNKT_GRUEN, 'A kein Schiessen');
  so(mit(hbMit(A_HEUTE({ von: '09:00', bis: '10:00' }), B_NICHTS)), [], 'nicht aktiv gemeldet', PUNKT_GRUEN, 'A vorbei');
  so(mit(hbMit(A_HEUTE({ kein_schiessen: true, unsicher: true }), B_NICHTS)), [], 'in den nächsten 6 h nichts gemeldet', PUNKT_GRAU,
    'A kein Schiessen, Angabe unsicher');
  // A mit Meldung von gestern (für heute keine Meldung), B ohne Fenster: grauer Punkt
  so(mit(hbMit(A_HEUTE({ datum: '2026-12-07', von: '15:00', bis: '16:00' }), B_NICHTS)), [], 'in den nächsten 6 h nichts gemeldet', PUNKT_GRAU,
    'A von gestern');
  // B jetzt aktiv (14–16 Uhr): gefülltes Dreieck, auch wenn A nichts, erst später oder «nicht aktiv» meldet; B später: leer
  so(mit(hbMit(A_OHNE, B_JETZT)), B('0.0', '25.0'), null, HW_VOLL, 'B jetzt');
  so(mit(hbMit(A_HEUTE({ von: '16:00', bis: '18:00' }), B_JETZT)), B('0.0', '58.3'), null, HW_VOLL, 'B bis 16, A ab 16: ein Balken');
  so(mit(hbMit(A_HEUTE({ kein_schiessen: true }), B_JETZT)), B('0.0', '25.0'), null, HW_VOLL, 'A nicht aktiv, B jetzt');
  so(mit(hbMit(A_OHNE, Object.assign({}, B_NICHTS, { fenster_utc: [['2026-12-08T16:00:00+00:00', '2026-12-08T17:00:00+00:00']] }))),
    B('41.7', '16.7'), null, HW_LEER, 'B 17–18 Uhr');
  // B im Altformat: «von–bis» von heute (auch bis 24:00); vorbei grau (Altformat ohne «klar nicht aktiv»); ein mehrtägiger Text:
  // Marke aus aiHbB («aktiv gemeldet: …», gefüllt), aber kein Balken und «nicht auswertbar»
  so(mit(hbMit(A_OHNE, B_ALT(['15:00–16:00']))), B('8.3', '16.7'), null, HW_LEER, 'B alt 15–16');
  so(mit(hbMit(A_OHNE, B_ALT(['13:00–15:00']))), B('0.0', '8.3'), null, HW_VOLL, 'B alt 13–15 (jetzt)');
  so(mit(hbMit(A_OHNE, B_ALT(['20:00–24:00']))), B('91.7', '8.3'), null, HW_LEER, 'B alt bis 24:00');
  so(mit(hbMit(A_OHNE, B_ALT(['06:45–09:00']))), [], 'in den nächsten 6 h nichts gemeldet', PUNKT_GRAU, 'B alt vorbei');
  so(mit(hbMit(A_OHNE, B_ALT(['08.12. 01:00 bis 11.12. 01:00']))), [], 'nicht auswertbar', HW_VOLL, 'B alt mehrtägig');
  // Auszug von gestern, ohne heuberg oder Zeit des Abrufs unlesbar: grauer Punkt, «kein Auszug von heute» (wie im KI-Fenster)
  so(mit(hbMit(undefined, undefined, '2026-12-07T13:30:23+00:00')), [], 'kein Auszug von heute', PUNKT_GRAU, 'Auszug von gestern');
  so(mit(hbMit(undefined, undefined, 'heute')), [], 'kein Auszug von heute', PUNKT_GRAU, 'abgerufen_utc unlesbar');
  const ohneHb = clone(AI);
  delete ohneHb.heuberg;
  so(mit(ohneHb), [], 'kein Auszug von heute', PUNKT_GRAU, 'ohne heuberg');
  // B unlesbar: Hinweis «nicht auswertbar» auch neben dem Balken von A (A jetzt aktiv: gefülltes Dreieck)
  so(mit(hbMit(undefined, { ok: true, heute: [], fenster_utc: [['x', 'y']] })), B('0.0', '100.0'), 'nicht auswertbar', HW_VOLL, 'B unlesbar');
  // B mit einem Fenster der Länge 0: ebenfalls nicht auswertbar
  so(mit(hbMit(undefined, Object.assign({}, B_NICHTS, { fenster_utc: [['2026-12-08T15:00:00+00:00', '2026-12-08T15:00:00+00:00']] }))),
    B('0.0', '100.0'), 'nicht auswertbar', HW_VOLL, 'B Fenster der Länge 0');
  // A nicht auswertbar (ok false oder Zeit unlesbar): B bleibt (bis 16:15 Ortszeit, jetzt aktiv), Marke aus B
  so(mit(hbMit({ ok: false, fehler: 'x' })), B('0.0', '29.2'), 'nicht auswertbar', HW_VOLL, 'A ok false');
  so(mit(hbMit({ ok: false, fehler: 'x' }, B_NICHTS)), [], 'nicht auswertbar', PUNKT_GRAU, 'A ok false, B ohne Fenster');
  so(mit(hbMit(A_HEUTE({ von: '15', bis: '16:00' }), B_NICHTS)), [], 'nicht auswertbar', PUNKT_GRAU, 'A Zeit unlesbar');
  // ohne Briefing kein Band (das DABS-Band aus dem Speicher bleibt)
  assert.equal(mit(null), undefined);
  assert.deepEqual(strahl(s).baender.map((x) => x.titel), ['DABS']);
  // Start aus dem Speicher (Briefing von vor 20 min, Netz hängt): das Band steht sofort da
  const sp = seite({ store: mkStore({ 'edtr-p1-ai': eintrag(NOW - 20 * MIN, AI) }), netz: () => 'haengt' });
  assert.deepEqual(strahl(sp).baender.map((x) => [x.titel, x.label]), [['DABS', PUNKT_GRAU + 'DABS'], ['ED-R 132', HW_VOLL + 'ED-R 132']]);
});

const V_HB = {
  wieGeholt: AI,                                                         // A (XContest) den ganzen Tag, B 06:45–16:15
  bWieGeholt: hbMit(A_OHNE),                                             // nur B der Fixture (bis 15:15 UTC)
  aGemeinde: hbMit(A_HEUTE({ von: '15:00', bis: '16:00' }), B_NICHTS),
  aBis24: hbMit(A_HEUTE({ von: '20:00', bis: '24:00' }), B_NICHTS),
  bXcontest: hbMit(A_OHNE, B_JETZT),
  bAlt: hbMit(A_OHNE, B_ALT(['15:00–16:00'])),
  aNichtBJetzt: hbMit(A_HEUTE({ kein_schiessen: true }), B_JETZT)
};
test('ED-R-132-Band gleich aiHeuberg: Marke mit dem höheren lvl von A und B, grün nur wenn beide klar nicht aktiv, nie Rot; Balken über ' +
  '«jetzt» genau bei lvl 2 (alle 10 min von 05:00 bis 23:50 Ortszeit, sieben Fassungen); nach Mitternacht «kein Auszug von heute»', async () => {
  const s = seite();
  await tick();
  const zeiten = [];
  for (let t = Date.parse('2026-12-08T04:00:00Z'); t <= Date.parse('2026-12-08T22:50:00Z'); t += 10 * MIN) zeiten.push(t);
  for (const hm of ['12:59', '13:59', '14:59', '15:14', '15:15', '18:59']) zeiten.push(Date.parse('2026-12-08T' + hm + ':00Z'));
  const gesehen = {};
  for (const [name, d] of Object.entries(V_HB)) {
    s.t.ai().data = clone(d);
    for (const now of zeiten) {
      s.clock.now = now;
      s.t.renderBriefing();
      const hb = s.t.aiHeuberg(s.t.ai().data, new Date(now)), b = band(s, 'ED-R 132'), pos = +lage(now, now);
      const lvl = Math.max(hb.a.lvl, hb.b.lvl), gruen = hb.a.nichtAktiv === true && hb.b.nichtAktiv === true;
      const wo = name + ' ' + new Date(now).toISOString().slice(11, 16) + ' UTC (A: ' + hb.a.txt + '; B: ' + hb.b.txt + ')';
      assert.ok(b, wo + ': Band fehlt');
      assert.equal(b.label, (lvl === 2 ? HW_VOLL : (lvl === 1 ? HW_LEER : (gruen ? PUNKT_GRUEN : PUNKT_GRAU))) + 'ED-R 132', wo + ': Marke');
      const ueber = b.balken.some((x) => +x.l - 0.05 <= pos && pos < +x.l + +x.w);
      assert.equal(ueber, lvl === 2, wo + ': Balken über jetzt');
      assert.ok(!b.label.includes(ROT), wo + ': nie Rot');
      gesehen[name + lvl + (lvl === 0 ? (gruen ? 'grün' : 'grau') : '')] = true;
    }
  }
  assert.deepEqual(Object.keys(gesehen).sort(), ['aBis241', 'aBis242', 'aGemeinde0grün', 'aGemeinde1', 'aGemeinde2', 'aNichtBJetzt0grün',
    'aNichtBJetzt1', 'aNichtBJetzt2', 'bAlt0grau', 'bAlt1', 'bAlt2', 'bWieGeholt0grau', 'bWieGeholt1', 'bWieGeholt2', 'bXcontest0grau',
    'bXcontest1', 'bXcontest2', 'wieGeholt2'],
  'jede Fassung mit den erwarteten Stufen');
  // 00:00 Ortszeit: der Auszug (abgerufen 08.12.) ist von gestern
  s.t.ai().data = clone(AI);
  s.clock.now = Date.parse('2026-12-08T23:00:00Z');
  s.t.renderBriefing();
  const b = band(s, 'ED-R 132');
  assert.deepEqual([b.balken, b.hin, b.label], [[], 'kein Auszug von heute', PUNKT_GRAU + 'ED-R 132']);
});

test('Kein Thermik-Band (Motorflug): auch mit gesetztem briefing.thermik (Fenster oder null) nur DABS und ED-R 132 mit ihren Zielen; ' +
  'Legende ohne blauen Balken', async () => {
  const s = seite({ store: mkStore({ 'edtr-p2-offen': '1' }) });
  await tick();
  const ohneThermik = (wo) => {
    const z = strahl(s);
    assert.deepEqual(z.baender.map((b) => [b.titel, b.ziel, b.spurZiel]), [['DABS', 'dabs', 'dabs'], ['ED-R 132', 'hb', 'hb']], wo);
    assert.deepEqual([...s.zeit().innerHTML.matchAll(/data-p2-ziel="([a-z]+)"/g)].map((m) => m[1]), ['dabs', 'dabs', 'hb', 'hb'],
      wo + ': Ziele nur DABS und ED-R 132');
    assert.ok(!s.zeit().innerHTML.includes('p2-th'), wo + ': kein blauer Balken');
    assert.equal(z.leg[1], LEG, wo + ': Legende ohne den Satz zum blauen Balken');
  };
  ohneThermik('Fixture');
  s.t.briefing().thermik = { von: '15:00', bis: '17:00', dauer: 3 };
  s.t.renderBriefing();
  ohneThermik('mit briefing.thermik');
  s.t.briefing().thermik = null;                                    // in EDSF: Band «heute keine erwartet»
  s.t.renderBriefing();
  ohneThermik('mit briefing.thermik null');
  s.t.ai().data = hbMit(A_OHNE, B_JETZT);                           // ED-R 132 B jetzt aktiv
  s.t.renderBriefing();
  ohneThermik('mit ED-R 132 B jetzt aktiv');
});

test('Tipp: Kopf und Zeile «Tag» klappen auf und zu (gemerkt in edtr-p2-offen), DABS und ED-R 132 öffnen das KI-Fenster beim Abschnitt; ' +
  'das Ziel «wx» (Thermik in EDSF) wirkt wie ein Tipp ohne Ziel', async () => {
  const s = seite();
  await tick();
  const box = s.zeit();
  assert.equal((box.listeners.click || []).length, 1, 'ein delegierter Hörer');
  const klick = (target) => box.listeners.click[0]({ target });
  const kind = (ziel, parent) => ({ nodeType: 1, getAttribute: (n) => (n === 'data-p2-ziel' ? ziel : null), parentNode: parent || box });
  klick({ nodeType: 3, parentNode: kind(null) });                 // Text im Kopf
  let z = strahl(s);
  assert.deepEqual([z.offen, z.auf, s.store.m.get('edtr-p2-offen')], [true, 'Weniger ▴', '1']);
  assert.deepEqual(z.labels.slice(-4), ['Piste', '850 hPa', '700 hPa', '0 °C ft']);
  assert.equal(z.leg.length, 2);
  klick(kind(null));                                              // Zeile «Tag» (ohne Ziel)
  z = strahl(s);
  assert.deepEqual([z.offen, s.store.m.has('edtr-p2-offen'), z.leg.length], [false, false, 0]);
  // DABS: KI-Fenster offen, Abschnitt nach oben (Rumpf oben bei 100, Abschnitt bei 640)
  klick({ nodeType: 3, parentNode: kind('dabs') });
  assert.ok(s.el('ai-modal').classList.contains('open'));
  assert.ok(s.el('ai-modal-content').innerHTML.includes(' id="ai-ziel-dabs"'));
  assert.equal(s.rumpf.scrollTop, 540);
  assert.equal(strahl(s).offen, false, 'das Band klappt nicht auf');
  // ED-R 132 (seit 08.12.2026 abends wie EDSF): Abschnitt AI_ZIEL.hb im KI-Fenster (bei 900), Text im Knopf der Beschriftung
  klick({ nodeType: 3, parentNode: kind('hb') });
  assert.equal(s.t.AI_ZIEL.hb, 'ai-ziel-hb');
  assert.ok(s.el('ai-modal-content').innerHTML.includes(' id="ai-ziel-hb"'));
  assert.equal(s.rumpf.scrollTop, 800, 'ED-R 132 (Abschnitt bei 900)');
  klick(kind('hb'));                                              // Spur des Bands
  assert.deepEqual([s.rumpf.scrollTop, strahl(s).offen], [800, false], 'Bänder klappen nicht auf');
  // Thermik gibt es hier nicht: das Ziel «wx» wirkt wie ein Tipp ohne Ziel (klappt auf, kein Wetter-Panel, kein Rollen)
  klick(kind('wx'));
  assert.deepEqual([strahl(s).offen, s.el('wx-panel').classList.contains('open'), s.rumpf.scrollTop, s.log], [true, false, 800, []]);
  klick(kind('wx'));
  assert.equal(strahl(s).offen, false);
  // fehlt der Abschnitt im KI-Fenster, bleibt es oben
  s.el('ai-modal-content').innerHTML = '';
  const ohne = s.t.ai().data;
  s.t.ai().data = null;
  s.t.ai().dabs = null;
  klick(kind('dabs'));
  assert.equal(s.rumpf.scrollTop, 0);
  s.rumpf.scrollTop = 300;
  klick(kind('hb'));
  assert.deepEqual([s.rumpf.scrollTop, s.el('ai-modal').classList.contains('open'), strahl(s).offen], [0, true, false], 'ED-R 132 ohne Abschnitt');
  s.t.ai().data = ohne;
});

test('Tipp auf die Zeile «jetzt» (09.12.2026): klappt auf und zu wie die Zeile «Tag» (gemerkt); der Strich in einer Bandspur ' +
  'springt wie die Spur', async () => {
  const s = seite();
  await tick();
  const box = s.zeit(), klick = (target) => box.listeners.click[0]({ target });
  const el = (cls, attrs, parentNode) => ({ nodeType: 1, tagName: 'DIV', className: cls,
    getAttribute: (n) => (n === 'class' ? cls : (attrs[n] === undefined ? null : attrs[n])), parentNode });
  let z = strahl(s);
  assert.deepEqual([z.offen, z.jetzt], [false, { l: '2.8', hm: '14:40' }]);
  const jz = el('p2-jz', {}, box);
  klick({ nodeType: 3, parentNode: el('p2-jm', {}, jz) });        // Text «jetzt 14:40»
  z = strahl(s);
  assert.deepEqual([z.offen, s.store.m.get('edtr-p2-offen')], [true, '1'], 'auf');
  klick(jz);                                                      // leere Stelle der Zeile
  assert.deepEqual([strahl(s).offen, s.store.m.has('edtr-p2-offen')], [false, false], 'zu');
  klick(el('p2-now', {}, el('p2-spur p2-tag', { role: 'img' }, box)));  // Strich in der Zeile «Tag»
  assert.equal(strahl(s).offen, true, 'Strich in «Tag»: klappt wie die Zeile');
  klick(el('p2-now', {}, el('p2-spur', { 'data-p2-ziel': 'hb' }, box)));
  assert.ok(s.el('ai-modal').classList.contains('open'), 'Strich in der Spur von ED-R 132: KI-Fenster wie die Spur');
  assert.equal(strahl(s).offen, true, 'Bänder klappen nicht');
});

/* ════════ Link in der Legende und Ansicht «6 bis 12 h» (09.12.2026) ════════ */
// Attrappen für ev.target: Element mit Tag und Attributen, Textknoten darin
const knoten = (tagName, attrs, parentNode) => ({ nodeType: 1, tagName, getAttribute: (n) => (n in attrs ? attrs[n] : null), parentNode });
const text = (parentNode) => ({ nodeType: 3, parentNode });
const LT = (h, m, d) => Date.UTC(2026, 11, 8 + (d || 0), h - 1, m || 0);   // Ortszeit (MEZ) am 08.12.2026, d Tage später
test('Tipp auf den Link in der Legende (Open-Meteo): nur der Browser öffnet ihn; der Zeitstrahl klappt nicht, speichert nichts, ' +
  'zeichnet nicht neu und springt nicht; fett gesetzter Text im Kopf klappt weiter', async () => {
  const s = seite({ store: mkStore({ 'edtr-p2-offen': '1' }) });
  await tick();
  const box = s.zeit(), klick = (target) => box.listeners.click[0]({ target });
  assert.ok(box.innerHTML.includes('<div class="p2-leg">' + LEG + '</div>'), 'Link in der aufgeklappten Legende');
  const leg = knoten('DIV', { class: 'p2-leg' }, box);
  const vorher = [box.innerHTML, box.schreib, [...s.store.m.entries()]];
  for (const tag of ['A', 'a']) {
    const a = knoten(tag, { href: 'https://open-meteo.com/', target: '_blank' }, leg);
    klick(a);
    klick(text(a));
  }
  // ein Link in einem Element mit Ziel oder Umschalter: der Link geht vor
  klick(knoten('A', {}, knoten('BUTTON', { 'data-p2-ab': '6' }, box)));
  klick(knoten('A', {}, knoten('DIV', { 'data-p2-ziel': 'hb' }, box)));
  assert.deepEqual([box.innerHTML, box.schreib, [...s.store.m.entries()]], vorher, 'nichts geändert, nichts gespeichert, nicht neu gezeichnet');
  assert.deepEqual([s.el('ai-modal').classList.contains('open'), s.el('wx-panel').classList.contains('open'), s.rumpf.scrollTop],
    [false, false, 0], 'kein Sprung');
  // Gegenprobe: <b> im Kopf ist kein Link, der Tipp klappt zu
  klick(text(knoten('B', {}, knoten('SPAN', {}, knoten('BUTTON', { class: 'p2-kopf' }, box)))));
  assert.deepEqual([strahl(s).offen, s.store.m.has('edtr-p2-offen')], [false, false]);
  assert.deepEqual(s.errors, []);
});

test('Umschalter «6 bis 12 h ▸» und «◂ nächste 6 h»: zeichnet neu, klappt nicht, speichert nichts; nur «6» ergibt 6; die Ansicht ' +
  'bleibt beim Minutentakt und beim Klappen; nach dem Neuladen wieder die nächsten 6 h', async () => {
  const store = mkStore();
  const s = seite({ store });
  await tick();
  const box = s.zeit(), klick = (target) => box.listeners.click[0]({ target });
  const knopf = (ab) => knoten('BUTTON', { class: 'p2-weiter', 'data-p2-ab': ab }, box);
  let z = strahl(s);
  assert.deepEqual([z.kopf, z.weiter, z.offen], ['<b>Prognose nächste 6 h</b> · Open-Meteo, abgerufen 14:40', { ab: '6', text: '6 bis 12 h ▸' }, false]);
  const gespeichert = [...store.m.entries()], schreib = box.schreib;
  klick(text(knopf('6')));                                       // Text im Knopf
  z = strahl(s);
  assert.deepEqual([z.kopf, texte(z, 'Zeit'), z.weiter, z.offen], ['<b>Prognose in 6 bis 12 h</b> · Open-Meteo, abgerufen 14:40',
    ['21', '22', '23', '00', '01', '02'], { ab: '0', text: '◂ nächste 6 h' }, false]);
  // Werte der Antwort für 21 bis 02 Uhr (über Mitternacht), unabhängig nachgerechnet
  const i0 = OM.hourly.time.indexOf('2026-12-08T21:00');
  assert.deepEqual(texte(z, 'Böen kt'), OM.hourly.wind_gusts_10m.slice(i0, i0 + 6).map((g) => String(Math.round(g))));
  assert.ok(!z.zeilen.Zeit[0].cls.includes('p2-jetzt') && !z.tag.includes('p2-now'), 'kein «jetzt» in der Ansicht 6 bis 12 h');
  assert.deepEqual([z.jetzt, z.baender.filter((b) => b.now !== null)], [null, []], 'Zeile «jetzt» leer, kein Strich in den Bändern');
  assert.equal(box.schreib, schreib + 1, 'einmal neu gezeichnet');
  assert.deepEqual([...store.m.entries()], gespeichert, 'nichts gespeichert');
  klick(knopf('6'));
  assert.equal(box.schreib, schreib + 1, 'noch einmal 6: gleicher Text, kein Schreiben');
  s.netz.f = () => 'haengt';
  s.clock.now = NOW + MIN;
  s.takt();
  assert.equal(strahl(s).kopf, '<b>Prognose in 6 bis 12 h</b> · Open-Meteo, abgerufen 14:40', 'Minutentakt behält die Ansicht');
  klick(knoten('SPAN', {}, knoten('BUTTON', { class: 'p2-kopf' }, box)));
  z = strahl(s);
  assert.deepEqual([z.offen, z.kopf.startsWith('<b>Prognose in 6 bis 12 h</b>'), store.m.get('edtr-p2-offen')], [true, true, '1'],
    'Klappen behält die Ansicht');
  assert.ok(s.zeit().innerHTML.includes('◂ nächste 6 h</button><div class="p2-leg">'), 'aufgeklappt: Umschalter vor der Legende');
  klick(knopf('0'));
  z = strahl(s);
  assert.deepEqual([z.kopf, texte(z, 'Zeit')[0], z.weiter.ab, z.offen], ['<b>Prognose nächste 6 h</b> · Open-Meteo, abgerufen 14:40', '15', '6', true]);
  for (const ab of ['12', '', 'x', '06', ' 6', '6.0']) {
    klick(knopf('6'));
    klick(knopf(ab));
    assert.ok(strahl(s).kopf.startsWith('<b>Prognose nächste 6 h</b>'), JSON.stringify(ab) + ' ergibt 0');
  }
  klick(knopf('6'));
  assert.deepEqual([...store.m.keys()].filter((k) => !gespeichert.some(([g]) => g === k)), ['edtr-p2-offen'],
    'seit dem ersten Umschalten kam nur «offen» dazu, kein Schlüssel für die Ansicht');
  const neu = seite({ store, netz: () => 'haengt' });
  z = strahl(neu);
  assert.deepEqual([z.kopf, z.weiter.ab, z.offen], ['<b>Prognose nächste 6 h</b> · Open-Meteo, abgerufen 14:40', '6', true], 'neu geladen');
  assert.deepEqual([s.errors, neu.errors], [[], []]);
});

test('Ansicht «6 bis 12 h» fällt beim nächsten Zeichnen nach mehr als 10 min ohne Umschalten zurück (nach 9 und 10 min bleibt sie, ' +
  'nach 10 min und 1 ms und nach 11 min nicht); erneutes Umschalten startet die Frist neu, Klappen nicht; nichts gespeichert', async () => {
  const store = mkStore();
  const s = seite({ store });
  await tick();
  s.netz.f = () => 'haengt';
  const box = s.zeit(), umschalten = (ab) => box.listeners.click[0]({ target: knoten('BUTTON', { 'data-p2-ab': ab }, box) });
  const ansicht = () => (strahl(s).weiter.ab === '0' ? 6 : 0);    // in der Ansicht 6 bis 12 h führt der Umschalter zurück
  const nach = (t) => { s.clock.now = t; s.takt(); return ansicht(); };
  const gespeichert = [...store.m.entries()];
  assert.match(SRC, /\n    var P2_ZURUECK_MIN = 10;\n/, 'Konstante 10 min');
  umschalten('6');
  assert.equal(ansicht(), 6);
  assert.deepEqual([nach(NOW + 9 * MIN), nach(NOW + 10 * MIN), nach(NOW + 11 * MIN)], [6, 6, 0], 'Minutentakt nach 9, 10 und 11 min');
  assert.deepEqual([strahl(s).kopf, texte(strahl(s), 'Zeit')[0]], ['<b>Prognose nächste 6 h</b> · Open-Meteo, abgerufen 14:40', '15']);
  // Grenze: 10 min und 1 ms; auch renderBriefing zeichnet (nicht nur der Minutentakt)
  s.clock.now = NOW + 20 * MIN; umschalten('6');
  s.clock.now = NOW + 30 * MIN; s.t.renderBriefing();
  assert.equal(ansicht(), 6, 'genau 10 min');
  s.clock.now = NOW + 30 * MIN + 1; s.t.renderBriefing();
  assert.equal(ansicht(), 0, '10 min und 1 ms');
  // erneutes Umschalten (zurück und wieder auf 6 bis 12 h nach 8 min) startet die Frist neu
  s.clock.now = NOW + 40 * MIN; umschalten('6');
  s.clock.now = NOW + 48 * MIN; umschalten('0'); umschalten('6');
  assert.deepEqual([nach(NOW + 57 * MIN), nach(NOW + 58 * MIN), nach(NOW + 59 * MIN)], [6, 6, 0], 'Frist ab dem zweiten Umschalten');
  // Klappen (Mehr/Weniger) startet die Frist nicht neu
  s.clock.now = NOW + 60 * MIN; umschalten('6');
  s.clock.now = NOW + 68 * MIN;
  box.listeners.click[0]({ target: knoten('SPAN', {}, knoten('BUTTON', { class: 'p2-kopf' }, box)) });
  assert.deepEqual([ansicht(), strahl(s).offen], [6, true]);
  assert.equal(nach(NOW + 71 * MIN), 0, 'Klappen zählt nicht als Umschalten');
  assert.deepEqual([...store.m.keys()].filter((k) => !gespeichert.some(([g]) => g === k)), ['edtr-p2-offen'], 'nur «offen» gespeichert');
  assert.deepEqual(s.errors, []);
});

// Nachbesserung 09.12.2026 (Befund S2): der Regen-Chip zeigt das Maximum der Zeile «Regen %» über beide Ansichten, vor und ab
// Minute 30 und nach dem Minutentakt ohne neuen Abruf. Spitzen knapp ausserhalb und am Rand: 13:00 97 %, 14:00 91 %, 02:00 93 %,
// 03:00 99 %, sonst höchstens 50 %
const regenChip = (s) => { const m = /<span class="brf-chip"><span[^>]*><\/span>Regen (\d+) %<\/span>/.exec(s.bar()); return m ? +m[1] : null; };
test('Regen-Chip gleich dem höchsten Wert der Zeile «Regen %» über beide Ansichten: um 14:20 (14:00 bis 01:00), um 14:40 (15:00 ' +
  'bis 02:00) und um 14:30 nach dem Minutentakt ohne neuen Abruf', async () => {
  const om = clone(OM), t = om.hourly.time, p = om.hourly.precipitation_probability;
  p.forEach((v, k) => { p[k] = Math.min(v, 50); });
  [['2026-12-08T13:00', 97], ['2026-12-08T14:00', 91], ['2026-12-09T02:00', 93], ['2026-12-09T03:00', 99]].forEach(([x, v]) => { p[t.indexOf(x)] = v; });
  const pruefe = (s, soll, wo) => {
    const box = s.zeit(), umschalten = (ab) => box.listeners.click[0]({ target: knoten('BUTTON', { 'data-p2-ab': ab }, box) });
    const werte = [];
    for (const ab of ['0', '6']) { umschalten(ab); werte.push(...texte(strahl(s), 'Regen %').map(Number)); }
    umschalten('0');
    assert.equal(werte.filter((w) => Number.isFinite(w)).length, 12, wo + ': 12 Werte');
    assert.deepEqual([Math.max(...werte), regenChip(s)], [soll, soll], wo);
  };
  for (const [now, soll, wo] of [[NOW - 20 * MIN, 91, '14:20'], [NOW, 93, '14:40']]) {
    const s = seite({ now, netz: netzVon({ om }) });
    await tick();
    pruefe(s, soll, wo);
    assert.deepEqual(s.errors, []);
  }
  const s = seite({ now: NOW - 20 * MIN, netz: netzVon({ om }) });
  await tick();
  s.netz.f = () => 'haengt';
  const n = s.fetched.length;
  s.clock.now = NOW - 10 * MIN;
  s.takt();
  pruefe(s, 93, '14:30 nach dem Minutentakt');
  assert.equal(s.fetched.length, n, 'ohne neuen Abruf');
});

test('Hinweise je Ansicht: DABS «in 6 bis 12 h nichts aktiv», ED-R 132 «in 6 bis 12 h nichts gemeldet», Balken folgen der Achse; ' +
  'Störungshinweise in beiden Ansichten gleich; kein Thermik-Band', async () => {
  const s = seite();
  await tick();
  const box = s.zeit(), umschalten = (ab) => box.listeners.click[0]({ target: knoten('BUTTON', { 'data-p2-ab': ab }, box) });
  const neu = () => s.t.renderBriefing();
  assert.equal(band(s, 'DABS').hin, 'in den nächsten 6 h nichts aktiv', 'Fixture: alles ausserhalb');
  s.t.ai().dabs = clone(V_DABS.innen); neu();
  assert.deepEqual([band(s, 'DABS').balken, band(s, 'DABS').hin], [[{ th: false, l: '0.0', w: '50.0' }], null], 'LSR9 bis 17:30');
  umschalten('6');
  assert.deepEqual([band(s, 'DABS').balken, band(s, 'DABS').hin], [[], 'in 6 bis 12 h nichts aktiv']);
  const hb = (data) => { s.t.ai().data = data; neu(); const b = band(s, 'ED-R 132'); return [b.balken, b.hin]; };
  const B = (l, w) => [{ th: false, l, w }];
  assert.deepEqual(hb(clone(AI)), [B('0.0', '100.0'), null], 'Fixture: A bis 11.12., auch in den Stunden 6 bis 12');
  assert.deepEqual(hb(hbMit(A_HEUTE({ datum: '2026-12-07', von: '15:00', bis: '16:00' }), B_NICHTS)), [[], 'in 6 bis 12 h nichts gemeldet']);
  assert.deepEqual(hb(hbMit(A_HEUTE({ von: '15:00', bis: '16:00' }), B_NICHTS)), [[], 'in 6 bis 12 h nichts gemeldet'], 'heute vor der Achse');
  assert.deepEqual(hb(hbMit(A_HEUTE({ von: '20:00', bis: '24:00' }), B_NICHTS)), [B('0.0', '58.3'), null], '20:30 bis Mitternacht');
  assert.deepEqual(hb(hbMit(A_HEUTE({ kein_schiessen: true }), B_NICHTS)), [[], 'nicht aktiv gemeldet']);
  assert.deepEqual(hb(hbMit(undefined, undefined, '2026-12-07T13:30:23+00:00')), [[], 'kein Auszug von heute']);
  assert.deepEqual(hb(hbMit({ ok: false, fehler: 'x' }, B_NICHTS)), [[], 'nicht auswertbar']);
  umschalten('0');
  assert.deepEqual(hb(hbMit(A_HEUTE({ datum: '2026-12-07', von: '15:00', bis: '16:00' }), B_NICHTS)), [[], 'in den nächsten 6 h nichts gemeldet']);
  assert.deepEqual(hb(hbMit(A_HEUTE({ von: '15:00', bis: '16:00' }), B_NICHTS)), [B('8.3', '16.7'), null]);
  assert.deepEqual(hb(hbMit(A_HEUTE({ kein_schiessen: true }), B_NICHTS)), [[], 'nicht aktiv gemeldet']);
  s.t.ai().data = clone(AI);
  for (const ab of ['6', '0']) {
    umschalten(ab);
    s.t.ai().dabs = clone(V_DABS.unlesbar); neu();
    assert.equal(band(s, 'DABS').hin, 'Zeit nicht lesbar', ab);
    s.t.ai().dabs = Object.assign(clone(DABS), { leer: true, eintraege: [] }); neu();
    assert.equal(band(s, 'DABS').hin, 'keine Einträge', ab);
    s.t.ai().dabs = null; neu();
    assert.equal(band(s, 'DABS').hin, 'Zeiten im Briefing', ab);
    s.t.ai().dabs = clone(DABS);
    s.t.briefing().thermik = { von: '15:00', bis: '17:00', dauer: 3 }; neu();
    assert.deepEqual(strahl(s).baender.map((x) => x.titel), ['DABS', 'ED-R 132'], ab + ': kein Thermik-Band');
    delete s.t.briefing().thermik;
  }
  assert.deepEqual(s.errors, []);
});

test('Regel «morgen»: reicht die Achse über den Sonnenaufgang von morgen, sagen DABS und ED-R 132 «morgen noch nicht bekannt» (auch ' +
  'neben Balken); Störungshinweise gehen vor; Grenzen knapp vor und nach dem Aufgang', async () => {
  const s = seite();
  await tick();
  // die Ansicht fällt nach 10 min ohne Umschalten zurück (09.12.2026): hin() schaltet nach dem Stellen der Uhr wieder um
  let ansicht = '0';
  const box = s.zeit(), umschalten = (ab) => { ansicht = ab; box.listeners.click[0]({ target: knoten('BUTTON', { 'data-p2-ab': ab }, box) }); };
  const sonne = (rise) => ({ rise, set: '16:36' });
  umschalten('6');
  assert.deepEqual(['07:31', '07:30', '07:29'].map((r) => s.t.p2Morgen(LT(20, 0), sonne(r))), [false, false, true],
    'Achsenende 07:30 genau auf dem Aufgang zählt noch nicht');
  assert.deepEqual([s.t.p2Morgen(LT(20, 0), null), s.t.p2Morgen(LT(20, 0), { rise: '--:--', set: '--:--' })], [false, false], 'ohne Aufgang nie');
  umschalten('0');
  assert.equal(s.t.p2Morgen(LT(20, 0), sonne('07:29')), false, 'nächste 6 h um 20:00: Achse bis 01:30');
  umschalten('6');
  const auf = s.t.p2Tag(LT(20, 0)).sun.rise;
  assert.ok(auf > '07:30' && auf < '08:30', 'Aufgang ' + auf);
  s.t.ai().dabs = clone(V_DABS.innen);
  s.t.ai().data = hbMit(A_HEUTE({ datum: '2026-12-07', von: '15:00', bis: '16:00' }), B_NICHTS);
  const hin = (t) => { s.clock.now = t; umschalten(ansicht); s.t.renderBriefing(); return ['DABS', 'ED-R 132'].map((x) => band(s, x).hin); };
  const MORGEN = ['morgen noch nicht bekannt', 'morgen noch nicht bekannt'];
  assert.deepEqual(hin(LT(20, 29)), ['in 6 bis 12 h nichts aktiv', 'in 6 bis 12 h nichts gemeldet'], '20:29: Achse bis 07:30');
  assert.deepEqual(hin(LT(20, 30)), MORGEN, '20:30: Achse bis 08:30');
  assert.deepEqual(hin(LT(23, 59)), MORGEN);
  assert.deepEqual(strahl(s).baender.map((x) => x.titel), ['DABS', 'ED-R 132'], 'kein Thermik-Band');
  // ED-R 132: auch «nicht aktiv gemeldet» gilt nur für heute; mit Balken (Fixture: A bis 11.12.) steht der Hinweis daneben
  s.t.ai().data = hbMit(A_HEUTE({ kein_schiessen: true }), B_NICHTS);
  assert.equal(hin(LT(20, 30))[1], 'morgen noch nicht bekannt');
  s.t.ai().data = clone(AI);
  hin(LT(20, 30));
  assert.deepEqual([band(s, 'ED-R 132').balken, band(s, 'ED-R 132').hin], [[{ th: false, l: '0.0', w: '100.0' }], 'morgen noch nicht bekannt']);
  // DABS ebenso neben einem Balken: ein Fenster von heute, das bis morgen 03:00 reicht (Achse 02:30 bis 08:30)
  s.t.ai().dabs = dabsMit((e) => { LSR9(e).ausserhalb = null; LSR9(e).fenster = [['2026-12-08T22:00:00+00:00', '2026-12-09T02:00:00+00:00']]; });
  hin(LT(20, 30));
  assert.deepEqual([band(s, 'DABS').balken, band(s, 'DABS').hin], [[{ th: false, l: '0.0', w: '8.3' }], 'morgen noch nicht bekannt'],
    'DABS: Hinweis auch neben dem Balken');
  s.t.ai().dabs = clone(V_DABS.innen);
  s.t.ai().data = hbMit(undefined, undefined, '2026-12-07T13:30:23+00:00');
  assert.equal(hin(LT(20, 30))[1], 'kein Auszug von heute', 'Vorrang');
  s.t.ai().data = hbMit({ ok: false, fehler: 'x' }, B_NICHTS);
  assert.equal(hin(LT(20, 30))[1], 'nicht auswertbar', 'Vorrang');
  // DABS: Vorrang der Störungshinweise; «keine Einträge» weicht dem Hinweis auf morgen
  const mit = (dabs, data) => { s.t.ai().dabs = dabs; s.t.ai().data = data; return hin(LT(20, 30))[0]; };
  const gestern = clone(AI); gestern.dabs.datum = '2026-12-07';
  const kaputt = clone(AI); kaputt.dabs.ok = false;
  assert.equal(mit(clone(V_DABS.unlesbar), clone(AI)), 'Zeit nicht lesbar');
  assert.equal(mit(null, clone(AI)), 'Zeiten im Briefing');
  assert.equal(mit(null, gestern), 'kein Auszug von heute');
  assert.equal(mit(null, kaputt), 'nicht auswertbar');
  assert.equal(mit(Object.assign(clone(DABS), { leer: true, eintraege: [] }), clone(AI)), 'morgen noch nicht bekannt');
  s.t.ai().dabs = clone(DABS);
  umschalten('0');
  s.t.ai().data = hbMit(A_HEUTE({ datum: '2026-12-07', von: '15:00', bis: '16:00' }), B_NICHTS);
  assert.deepEqual(hin(LT(20, 30)), ['in den nächsten 6 h nichts aktiv', 'in den nächsten 6 h nichts gemeldet'], 'nächste 6 h um 20:30: nichts von morgen');
  assert.deepEqual(s.errors, []);
});

test('Regel «morgen» in der Ansicht nächste 6 h: am 08.12. den ganzen Tag nie; vor Mitternacht an keinem Tag des Jahres ' +
  '(frühester Aufgang in Herten nach 05:30)', async () => {
  const s = seite();
  await tick();
  for (let t = LT(0, 0); t < LT(0, 0, 1); t += 10 * MIN) {
    s.clock.now = t;
    s.t.renderBriefing();
    const wo = new Date(t).toISOString();
    assert.equal(s.t.p2Morgen(t, s.t.p2Tag(t).sun), false, wo);
    assert.ok(['DABS', 'ED-R 132'].every((x) => band(s, x).hin !== 'morgen noch nicht bekannt'), wo);
  }
  // jeden Tag des Jahres um 21:45 UTC (Sommer 23:45, Winter 22:45 Ortszeit) mit dem Sonnenaufgang der Seite
  const tage = [];
  for (let d = 0; d < 365; d++) {
    const t = Date.UTC(2026, 0, 1 + d, 21, 45);
    s.clock.now = t;
    if (s.t.p2Morgen(t, s.t.p2Tag(t).sun)) tage.push(new Date(t).toISOString().slice(5, 10));
  }
  assert.deepEqual(tage, []);
});

test('Robust: ein kaputter Heuberg-Teil in ai.data lässt nur das ED-R-132-Band weg, kaputtes ai.dabs nur das DABS-Band; ein Fehler beim ' +
  'Schreiben des Zeitstrahls lässt die Ampel stehen', async () => {
  // Heuberg-Teil wirft beim Lesen (ganzer Teil, B, fenster_utc von A): DABS-Band und Ampel bleiben unverändert
  const wirft = (o, k) => Object.defineProperty(o, k, { get() { throw new Error('kaputt'); }, configurable: true });
  for (const [wo, brich] of [['heuberg', (d) => wirft(d, 'heuberg')], ['heuberg.b', (d) => wirft(d.heuberg, 'b')],
    ['heuberg.a.fenster_utc', (d) => wirft(d.heuberg.a, 'fenster_utc')]]) {
    const h = seite();
    await tick();
    const bar = h.bar(), dabs = band(h, 'DABS');
    assert.deepEqual(strahl(h).baender.map((b) => b.titel), ['DABS', 'ED-R 132'], wo + ': vorher beide Bänder');
    brich(h.t.ai().data);
    h.zeit().innerHTML = '';
    h.els['briefing-bar'].innerHTML = '';
    h.t.renderBriefing();
    assert.equal(h.bar(), bar, wo + ': Ampel unverändert gezeichnet');
    const z = strahl(h);
    assert.deepEqual([z.baender.map((b) => b.titel), z.kopf], [['DABS'], '<b>Prognose nächste 6 h</b> · Open-Meteo, abgerufen 14:40'],
      wo + ': nur das ED-R-132-Band fehlt');
    assert.deepEqual(band(h, 'DABS'), dabs, wo + ': DABS-Band unverändert');
    assert.deepEqual(h.errors, [], wo);
  }
  const s = seite();
  await tick();
  const vorher = s.bar();
  assert.ok(vorher.length > 0);
  const hbVorher = band(s, 'ED-R 132');
  Object.defineProperty(s.t.ai(), 'dabs', { get() { throw new Error('kaputt'); }, configurable: true });
  s.zeit().innerHTML = '';
  s.els['briefing-bar'].innerHTML = '';
  s.t.renderBriefing();
  assert.equal(s.bar(), vorher, 'Ampel unverändert gezeichnet');
  const z = strahl(s);
  assert.deepEqual([z.baender.map((b) => b.titel), z.kopf], [['ED-R 132'], '<b>Prognose nächste 6 h</b> · Open-Meteo, abgerufen 14:40'],
    'Zeitstrahl ohne das DABS-Band');
  assert.deepEqual(band(s, 'ED-R 132'), hbVorher, 'ED-R-132-Band unverändert');
  // Zeitstrahl wirft beim Schreiben: Ampel trotzdem
  Object.defineProperty(s.zeit(), 'innerHTML', { get() { return ''; }, set() { throw new Error('DOM'); }, configurable: true });
  s.els['briefing-bar'].innerHTML = '';
  s.clock.now += MIN;
  s.t.renderBriefing();
  assert.ok(s.bar().length > 0, 'Ampel gezeichnet');
  assert.deepEqual(s.errors, []);
});

test('loadAi zeichnet die Bänder mit den neuen Daten (DABS aus dem Speicher, nicht aus dem Briefing; ED-R 132 aus dem Briefing)', async () => {
  const ai = spaeter(), dabs = spaeter();
  const s = seite({ netz: netzVon({ ai: ai.p, dabs: dabs.p }) });
  await tick();
  assert.deepEqual(strahl(s).baender, []);
  ai.ja(hbMit(A_OHNE, B_JETZT));
  dabs.ja(V_DABS.innen);
  await tick();
  const b = band(s, 'DABS');
  assert.deepEqual([b.balken, b.hin], [[{ th: false, l: '0.0', w: '50.0' }], null], 'LSR9 bis 17:30 Ortszeit aus dem Speicher');
  assert.deepEqual(strahl(s).baender.map((x) => x.titel), ['DABS', 'ED-R 132']);
  const hb = band(s, 'ED-R 132');
  assert.deepEqual([hb.balken, hb.hin, hb.label], [[{ th: false, l: '0.0', w: '25.0' }], null, HW_VOLL + 'ED-R 132'], 'B 14–16 Uhr aus dem Briefing');
});

/* ════════ Verlauf ════════ */
test('Verlauf im Rückfall: Platzstation veraltet oder ausgefallen → Möhlin (Stationsdatei und VQHA80) mit Titel «(Ersatz)», in km/h gemessen, in kt gezeigt', async () => {
  for (const [wo, station] of [['Platzstation 24 min alt', verschoben(-20 * MIN)], ['Platzstation ausgefallen', null]]) {
    const s = seite({ netz: netzVon({ station }) });
    await tick();
    assert.equal(s.t.wx().quelle, 'moe', wo);
    assert.equal(s.el('p2-verlauf-card').style.display, '', wo);
    assert.equal(s.el('p2-verlauf-titel').textContent, TITEL_MOE, wo);
    // 10:40 bis 13:20 aus der Stationsdatei (11:40 ohne Wind fehlt, 11:20 ohne Böe, 11:30 ohne Temperatur) und 13:30 aus VQHA80;
    // die Lücke im Spread (11:20 bis 11:50, 30 min) trennt die Linie
    assert.deepEqual(linien(s), [['p2-vl-b', 16], ['p2-vl-w', 17], ['p2-vl-s', 5], ['p2-vl-s', 11]], wo);
    assert.equal(zuletzt(s), 'zuletzt 14:30: Wind 11 kt, Böen 16 kt, Spread 4,2 K', wo + ': 20 und 30 km/h, 5,2 und 1,0 °C');
    assert.ok(s.el('p2-verlauf').innerHTML.includes('>20 kt</text>'), wo + ': Skala in kt (höchste Böe 16 kt)');
  }
});

test('Verlauf folgt der Quelle der Anzeige: Minutentakt fällt von der Platzstation auf Möhlin zurück, der nächste Abruf wieder auf den Platz', async () => {
  const s = seite();
  await tick();
  assert.equal(s.el('p2-verlauf-titel').textContent, TITEL_PLATZ);
  s.netz.f = () => 'haengt';
  s.clock.now = NOW + 15 * MIN;                                   // jüngste Meldung 13:35:32 UTC, jetzt 19,5 min alt
  s.takt();
  assert.deepEqual([s.t.wx().quelle, s.el('p2-verlauf-titel').textContent], ['platz', TITEL_PLATZ], 'bis 20 min die Platzstation');
  s.clock.now = NOW + 16 * MIN;                                   // 20,5 min alt
  s.takt();
  assert.deepEqual([s.t.wx().quelle, s.el('p2-verlauf-titel').textContent], ['moe', TITEL_MOE]);
  assert.equal(zuletzt(s), 'zuletzt 14:30: Wind 11 kt, Böen 16 kt, Spread 4,2 K');
  s.netz.f = netzVon({ station: verschoben(20 * MIN) });          // neue Datei, jüngste Meldung 13:55:32 UTC
  await s.t.loadWetter();
  await tick();
  assert.deepEqual([s.t.wx().quelle, s.el('p2-verlauf-titel').textContent], ['platz', TITEL_PLATZ]);
  assert.equal(zuletzt(s), 'zuletzt 14:55: Wind 9 kt, Böen 11 kt, Spread 3,6 K');
});

test('Verlauf: Basel (Ersatz auf einer Anhöhe) und ohne Quelle keine Karte; auch nicht mit veralteten Zeilen von Möhlin', async () => {
  // Möhlin: Stationsdatei nur bis 12:30 UTC (70 min alt), VQHA80 ohne Möhlin; Platzstation ausgefallen: Anzeige aus Basel
  let s = seite({ netz: netzVon({ moe: moeBis('12:30'), smn: vqCsv(Date.parse('2026-12-08T13:30:00Z'), true), station: null }) });
  await tick();
  assert.equal(s.t.wx().quelle, 'bas');
  assert.deepEqual([s.el('p2-verlauf-card').style.display, s.el('p2-verlauf').innerHTML], ['none', '']);
  // keine Quelle
  s = seite({ netz: netzVon({ moe: null, smn: null, station: null }) });
  await tick();
  assert.equal(s.t.wx().quelle, null);
  assert.deepEqual([s.el('p2-verlauf-card').style.display, s.el('p2-verlauf').innerHTML], ['none', '']);
  assert.deepEqual(s.errors, []);
});

test('Verlauf mit der Datei von heute (vor Paket 2: 6 Meldungen in 25 min) als kurze Kurve; mit 2 Meldungen nur der Satz', async () => {
  let s = seite({ netz: netzVon({ station: ST_LIVE }) });
  await tick();
  assert.equal(s.t.wx().quelle, 'platz');
  assert.equal(s.el('p2-verlauf-card').style.display, '');
  assert.deepEqual(linien(s), [['p2-vl-b', 6], ['p2-vl-w', 6], ['p2-vl-s', 6]]);
  assert.equal(zuletzt(s), 'zuletzt 14:34: Wind 1 kt, Böen 2 kt, Spread 2,7 K');
  s = seite({ netz: netzVon({ station: stationText(ST_OBJ.samples.slice(0, 2)) }) });
  await tick();
  assert.equal(s.t.wx().quelle, 'platz');
  assert.equal(s.el('p2-verlauf-card').style.display, '');
  assert.equal(s.el('p2-verlauf').innerHTML, '<div class="p2-vl-text">Verlauf: noch zu wenige Messwerte</div>');
});

test('KI-Fenster schliessen: Fokus zurück auf den Knopf im Kopf, ohne die Seite zu rollen (Zeitstrahl im Wetter-Panel)', () => {
  ['closeAiModal', 'closeDaModal'].forEach((name) => {            // closeDaModal: Rechenweg Dichtehöhe (28.12.2026), Knopf in der Kachel
    const i = SRC.indexOf('    function ' + name + '() {'), j = SRC.indexOf('\n    }\n', i);
    assert.ok(i >= 0 && j > i, name);
    const f = SRC.slice(i, j);
    assert.equal(f.split("      if (b) b.focus({ preventScroll: true });").length, 2, f);
    assert.ok(!/\.focus\(\)/.test(f), 'kein focus() ohne preventScroll: ' + f);
  });
  assert.equal(SRC.split('      if (x) x.focus({ preventScroll: true });').length, 2, 'openDaModal: Fokus auf das ×');
  assert.equal(SRC.split('.focus({ preventScroll: true })').length, 4, 'nur in closeAiModal, openDaModal und closeDaModal');
});
