// Paket 2 (08.12.2026), Seite EDTR: Zeitstrahl «Prognose nächste 6 h» unter der Ampel und Verlauf im Wetter-Panel.
// Einbindung (HTML, Aufrufe), Daten aus dem einen Open-Meteo-Abruf (15 Felder), Start aus dem Speicher, Minutentakt, nur das
// Band DABS (gleich aiDabsAmpel des KI-Fensters; kein Thermik-Band und kein ED-R-132-Band, obwohl ai_status.json heuberg
// enthält), Tipp-Verhalten, Fehler im Band oder im Zeitstrahl lassen die Ampel stehen, Verlauf aus der Quelle der Anzeige
// (Platzstation, im Rückfall Möhlin mit eigenem Titel, bei Basel oder ohne Quelle keine Karte), Notschalter P2.an. Das ganze
// Hauptskript läuft mit gestelltem DOM, gestellter Uhr, localStorage und Netz (Aufbau wie tests/paket2-seite.test.js der
// EDSF-Seite und tests/paket1-seite.test.js, Export interner Funktionen über window.__t nur im ausgewerteten Text). Die Daten
// sind eingefroren (tests/fixtures/paket2/: echte Open-Meteo-Antwort, dabs.json und ai_status.json vom 08.12.2026, erzeugte
// Platzstation mit 37 Meldungen in 3 h und erzeugte Stationsdatei von Möhlin; Kameras, METAR und die Platzstation mit
// 6 Meldungen aus tests/fixtures/paket1/), nie data/*.json. Die Tests setzen keine «Jetzt»-Zeile voraus.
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
  ' AI_GREY: AI_GREY, AI_ZIEL: AI_ZIEL };\n';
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
const BAND = new RegExp('(?:<button type="button" class="p2-l"(?: data-p2-ziel="([a-z]+)")?>(.*?)</button>|<div class="p2-l">(.*?)</div>)' +
  '<div class="p2-spur"(?: data-p2-ziel="([a-z]+)")?>((?:<div class="p2-balken(?: p2-th)?" style="left:[0-9.]+%;width:[0-9.]+%"></div>)*)' +
  '(?:<span class="p2-hin">([^<]*)</span>)?</div>', 'g');
function zerlege(html) {
  const k = /^<button type="button" class="p2-kopf" aria-expanded="(true|false)"><span>(.*?)<\/span><span class="p2-auf">(.*?)<\/span><\/button><div class="p2-raster( p2-alt)?">/.exec(html);
  assert.ok(k, 'Kopf: ' + html.slice(0, 300));
  const r = { offen: k[1] === 'true', kopf: k[2], auf: k[3], alt: !!k[4], labels: [], zeilen: {}, tag: null, baender: [], leg: [] };
  for (const m of html.matchAll(/<div class="p2-l">([^<]*)<\/div>((?:<div class="p2-z[^"]*"(?: style="color:#[0-9a-f]{6}")?>[^<]*<\/div>){6})/g)) {
    r.labels.push(m[1]);
    r.zeilen[m[1]] = [...m[2].matchAll(/<div class="p2-z([^"]*)"(?: style="color:(#[0-9a-f]{6})")?>([^<]*)<\/div>/g)]
      .map((c) => ({ cls: c[1].trim(), farbe: c[2] || null, text: c[3] }));
  }
  const tag = /<div class="p2-l">Tag<\/div><div class="p2-spur">((?:<div class="p2-[a-z0-9 -]+" style="[^"]*"><\/div>)*)<\/div>/.exec(html);
  assert.ok(tag, 'Zeile «Tag» fehlt');
  r.tag = tag[1];
  for (const m of html.slice(tag.index + tag[0].length).matchAll(BAND)) {
    const label = m[2] !== undefined ? m[2] : m[3];
    r.baender.push({ titel: label.replace(/<[^>]*>/g, ''), label, ziel: m[1] || null, spurZiel: m[4] || null,
      balken: [...m[5].matchAll(/<div class="p2-balken( p2-th)?" style="left:([0-9.]+)%;width:([0-9.]+)%"><\/div>/g)]
        .map((b) => ({ th: !!b[1], l: b[2], w: b[3] })),
      hin: m[6] === undefined ? null : m[6] });
  }
  r.leg = [...html.matchAll(/<div class="p2-leg">([^<]*)<\/div>/g)].map((m) => m[1]);
  return r;
}
const strahl = (s) => zerlege(s.zeit().innerHTML);
const band = (s, titel) => strahl(s).baender.find((b) => b.titel === titel);
const texte = (z, l) => z.zeilen[l].map((c) => c.text);
function achse(now) { const t0 = Math.floor((now + 1800000) / 3600000) * 3600000; return { a: t0 - 1800000, b: t0 + 19800000 }; }
const lage = (t, now) => { const A = achse(now); return ((t - A.a) / (A.b - A.a) * 100).toFixed(1); };
const linien = (s) => [...s.el('p2-verlauf').innerHTML.matchAll(/<polyline class="(p2-vl-[wbs])" points="([^"]*)"\/>/g)].map((m) => [m[1], m[2].split(' ').length]);
const zuletzt = (s) => { const m = /<div class="p2-vl-text">(zuletzt [^<]*)<\/div>/.exec(s.el('p2-verlauf').innerHTML); return m ? m[1] : null; };
const TITEL_PLATZ = 'Verlauf am Platz – letzte 3 h', TITEL_MOE = 'Verlauf Möhlin (Ersatz) – letzte 3 h';

/* ════════ Einbindung ════════ */
test('Einbindung: #p2-zeit nach Ampel und Rechner (vor dem Wetter-Panel), Karte Verlauf nach METAR direkt vor #om-card, kein Knopf im Kopf', () => {
  assert.equal(SRC.split('id="p2-zeit"').length - 1, 1);
  const bar = SRC.indexOf('<div id="briefing-bar"'), perf = SRC.indexOf('<details class="perf-box"'), box = SRC.indexOf('<div id="p2-zeit"');
  assert.ok(bar > 0 && perf > bar && box > perf && SRC.indexOf('</details>', perf) < box, 'Reihenfolge Ampel, Rechner, Zeitstrahl');
  assert.ok(SRC.includes('  </details>\n\n  <!-- Paket 2: Zeitstrahl «Prognose nächste 6 h» (Open-Meteo, Tagesgrenzen, DABS); Antippen klappt auf, ' +
    'das DABS-Band\n       springt zu den Einzelheiten im KI-Fenster. Gezeichnet von p2Zeigen (aus renderBriefing). -->\n' +
    '  <div id="p2-zeit" style="display:none;"></div>\n\n  <div class="wx-panel" id="wx-panel">'));
  assert.ok(SRC.includes('    <div class="wx-card" id="p2-verlauf-card" style="display:none;">\n' +
    '      <div class="wx-card-title" id="p2-verlauf-titel">Verlauf am Platz – letzte 3 h</div>\n      <div id="p2-verlauf"></div>\n' +
    '    </div>\n\n    <div class="wx-card" id="om-card" style="display:none;">'));
  const panel = SRC.indexOf('id="wx-panel"'), metar = SRC.indexOf('id="metar-card"'), vl = SRC.indexOf('id="p2-verlauf-card"');
  assert.ok(panel > 0 && metar > panel && vl > metar, 'Verlauf im Wetter-Panel nach METAR/TAF (und direkt vor der Trendkarte, siehe oben)');
  const kopf = SRC.slice(SRC.indexOf('<header'), SRC.indexOf('</header>'));
  assert.ok(kopf.length > 0 && !/p2|Prognose nächste/.test(kopf), 'kein neuer Knopf im Seitenkopf');
});

test('Einbindung im Skript: p2Zeigen nach if (!bar) return; in renderBriefing, p2Fc in omZeigen, Haken in loadAi, Verlauf in wxZeigen; ' +
  'P2 in ft; kein eigener Abruf, Speicher oder Gruppe für den Verlauf; Feldliste; Kommentar der Platzstation gleich dem Job', () => {
  assert.ok(SRC.includes("      var bar = document.getElementById('briefing-bar');\n      if (!bar) return;\n" +
    '      try { p2Zeigen(Date.now()); } catch (e) {}   // Paket 2: Zeitstrahl unter der Ampel; ein Fehler dort lässt die Ampel stehen\n'));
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
  assert.ok(SRC.includes("      '&hourly=wind_speed_10m,wind_direction_10m,wind_gusts_10m,precipitation_probability,precipitation,cloud_cover,cape,weather_code' +\n" +
    "      ',visibility,cloud_cover_low,freezing_level_height,wind_speed_850hPa,wind_direction_850hPa,wind_speed_700hPa,wind_direction_700hPa' +\n" +
    "      '&forecast_days=2&wind_speed_unit=kn&timezone=Europe%2FBerlin';"));
  // Bänder der Seite: nur DABS (kein Thermik-, kein ED-R-132-Band), Tagesende wie renderSun
  assert.equal(SRC.split("titel: 'DABS'").length - 1, 1);
  assert.ok(!/titel: '(Thermik|ED-R 132)'/.test(SRC));
  assert.ok(SRC.includes("      return { sun: s, ende: unter === null ? null : { wort: 'Flugtag bis', min: unter + 30 } };"));
  // Kommentar zur Platzstation wie der Job seit Paket 2 (scripts/fetch_station.py, Etappe E3)
  assert.ok(SRC.includes('höchstens 40 in 185 min (seit\n       Paket 2; vorher 6 in 35 min)') && !SRC.includes('höchstens 6 in 35 min;'));
  const py = datei('scripts/fetch_station.py');
  assert.ok(/^MAX_SAMPLES = 40\r?$/m.test(py) && /^MAX_SPAN = timedelta\(minutes=185\)/m.test(py), 'Job: 40 Meldungen in 185 min');
});

/* ════════ Rauchtest ════════ */
test('Rauchtest: ein Open-Meteo-Abruf mit 15 Feldern; Zeitstrahl mit den Werten der Antwort, Tag nach der Sonnenzeile, nur das Band DABS; ' +
  'Verlauf aus der Platzstation', async () => {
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
    // Tag: Striche bei Sonnenuntergang und «Flugtag bis» wie die Sonnenzeile
    const sonne = /Untergang (\d\d):(\d\d) \(Lokal\) · Flugtag bis (\d\d):(\d\d)/.exec(s.el('sunrise-bar').textContent);
    assert.ok(sonne, s.el('sunrise-bar').textContent);
    const lt = (hh, mm) => Date.UTC(2026, 11, 8, +hh - 1, +mm);
    assert.ok(z.tag.includes('<div class="p2-strich" style="left:' + lage(lt(sonne[1], sonne[2]), NOW) + '%"></div>'), z.tag);
    assert.ok(z.tag.includes('<div class="p2-strich p2-ende" style="left:' + lage(lt(sonne[3], sonne[4]), NOW) + '%"></div>'), z.tag);
    assert.ok(z.tag.includes('<div class="p2-strich p2-now" style="left:2.8%"></div>'));
    // Bänder: nur DABS, obwohl das Briefing heuberg enthält; keine Thermik gerechnet; nie Rot
    assert.ok(s.t.ai().data.heuberg, 'Briefing mit heuberg');
    assert.equal(s.t.briefing().thermik, undefined, 'EDTR rechnet keine Thermik');
    assert.deepEqual(z.baender.map((b) => [b.titel, b.ziel]), [['DABS', 'dabs']]);
    const dabs = z.baender[0];
    assert.deepEqual([dabs.balken, dabs.hin], [[], 'in den nächsten 6 h nichts aktiv'], 'DABS des Tages: alles ausserhalb oder ohne Kartengebiet');
    assert.ok(dabs.label.startsWith('<span class="brf-dot" style="background:' + s.t.AI_GREY + '"></span>'));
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
  // Legende: Sonnenuntergang und «Flugtag bis» wie die Sonnenzeile; Höhen in ft; ohne Thermik-Band kein blauer Balken
  const sonne = /Untergang (\d\d:\d\d) \(Lokal\) · Flugtag bis (\d\d:\d\d)/.exec(s.el('sunrise-bar').textContent);
  assert.ok(sonne, s.el('sunrise-bar').textContent);
  assert.deepEqual(z.leg.length, 2);
  assert.equal(z.leg[0], 'Sonnenuntergang ' + sonne[1] + ' · Flugtag bis ' + sonne[2]);
  assert.ok(z.leg[1].startsWith('Prognose von Open-Meteo für den Platz, keine Messung; die Messwerte stehen im Wetter-Panel.'));
  assert.ok(z.leg[1].includes('850 hPa rund 5.000 ft, 700 hPa rund 10.000 ft; 0 °C = Nullgradgrenze in ft MSL.') && !z.leg[1].includes('Blauer Balken'), z.leg[1]);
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
  assert.deepEqual(z.baender.map((b) => b.titel), ['DABS'], 'das Band bleibt');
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
      assert.deepEqual(strahl(s).baender.map((x) => x.titel), ['DABS'], wo + ': einziges Band');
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
  const dunkel = /<div class="p2-dunkel" style="left:([0-9.]+)%;width:([0-9.]+)%"><\/div>/.exec(strahl(s).tag);
  assert.ok(dunkel && +dunkel[1] < 75 && +dunkel[1] + +dunkel[2] > 91.6, 'Balken im dunklen Teil: ' + strahl(s).tag);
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

test('Kein Thermik- und kein ED-R-132-Band: auch mit gesetztem briefing.thermik und mit ED-R 132 jetzt aktiv nur DABS; Legende ohne blauen Balken', async () => {
  const s = seite({ store: mkStore({ 'edtr-p2-offen': '1' }) });
  await tick();
  const nurDabs = (wo) => {
    const z = strahl(s);
    assert.deepEqual(z.baender.map((b) => [b.titel, b.ziel, b.spurZiel]), [['DABS', 'dabs', 'dabs']], wo);
    assert.deepEqual([...s.zeit().innerHTML.matchAll(/data-p2-ziel="([a-z]+)"/g)].map((m) => m[1]), ['dabs', 'dabs'], wo + ': nur das DABS-Band als Ziel');
    assert.ok(!s.zeit().innerHTML.includes('p2-th') && !z.leg[1].includes('Blauer Balken') && z.leg[1].includes('; blauer Strich: jetzt. '), wo + ': ' + z.leg[1]);
  };
  nurDabs('Fixture');
  s.t.briefing().thermik = { von: '15:00', bis: '17:00', dauer: 3 };
  s.t.renderBriefing();
  nurDabs('mit briefing.thermik');
  const hb = clone(AI);                                            // ED-R 132 B jetzt aktiv (14–16 Uhr), A laut Fixture bis 11.12.
  hb.heuberg.b = Object.assign({}, hb.heuberg.b, { fenster_utc: [['2026-12-08T13:00:00+00:00', '2026-12-08T15:00:00+00:00']] });
  s.t.ai().data = hb;
  s.t.renderBriefing();
  nurDabs('mit ED-R 132 aktiv');
});

test('Tipp: Kopf und Zeile «Tag» klappen auf und zu (gemerkt in edtr-p2-offen), das DABS-Band öffnet das KI-Fenster beim Abschnitt', async () => {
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
  // Ziele der anderen Plätze (ED-R 132, Thermik) gibt es hier nicht: ein solches Ziel wirkt wie ein Tipp ohne Ziel
  klick(kind('hb'));
  assert.deepEqual([strahl(s).offen, s.rumpf.scrollTop, s.log], [true, 540, []]);
  klick(kind('wx'));
  assert.deepEqual([strahl(s).offen, s.el('wx-panel').classList.contains('open'), s.log], [false, false, []]);
  // fehlt der Abschnitt im KI-Fenster, bleibt es oben
  s.el('ai-modal-content').innerHTML = '';
  const ohne = s.t.ai().data;
  s.t.ai().data = null;
  s.t.ai().dabs = null;
  klick(kind('dabs'));
  assert.equal(s.rumpf.scrollTop, 0);
  s.t.ai().data = ohne;
});

test('Robust: kaputtes ai.dabs lässt nur das DABS-Band weg; ein Fehler beim Schreiben des Zeitstrahls lässt die Ampel stehen', async () => {
  const s = seite();
  await tick();
  const vorher = s.bar();
  assert.ok(vorher.length > 0);
  Object.defineProperty(s.t.ai(), 'dabs', { get() { throw new Error('kaputt'); }, configurable: true });
  s.zeit().innerHTML = '';
  s.els['briefing-bar'].innerHTML = '';
  s.t.renderBriefing();
  assert.equal(s.bar(), vorher, 'Ampel unverändert gezeichnet');
  const z = strahl(s);
  assert.deepEqual([z.baender, z.kopf], [[], '<b>Prognose nächste 6 h</b> · Open-Meteo, abgerufen 14:40'], 'Zeitstrahl ohne das (einzige) Band');
  // Zeitstrahl wirft beim Schreiben: Ampel trotzdem
  Object.defineProperty(s.zeit(), 'innerHTML', { get() { return ''; }, set() { throw new Error('DOM'); }, configurable: true });
  s.els['briefing-bar'].innerHTML = '';
  s.clock.now += MIN;
  s.t.renderBriefing();
  assert.ok(s.bar().length > 0, 'Ampel gezeichnet');
  assert.deepEqual(s.errors, []);
});

test('loadAi zeichnet das Band mit den neuen Daten (DABS aus dem Speicher, nicht aus dem Briefing)', async () => {
  const ai = spaeter(), dabs = spaeter();
  const s = seite({ netz: netzVon({ ai: ai.p, dabs: dabs.p }) });
  await tick();
  assert.deepEqual(strahl(s).baender, []);
  ai.ja(AI);
  dabs.ja(V_DABS.innen);
  await tick();
  const b = band(s, 'DABS');
  assert.deepEqual([b.balken, b.hin], [[{ th: false, l: '0.0', w: '50.0' }], null], 'LSR9 bis 17:30 Ortszeit aus dem Speicher');
  assert.deepEqual(strahl(s).baender.map((x) => x.titel), ['DABS']);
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
