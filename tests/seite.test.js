// Tests für index.html (EDTR-Seite, Etappe 1, Stand 01.12.2026):
// – Schnittstelle window.EDTR_WX für den Start-/Landestreckenrechner: MeteoSchweiz Möhlin (MOE), Rückfall
//   Basel/Binningen (BAS), leer; time/ageMin/stale gelten für den ältesten der Werte Wind, Temperatur, QNH
// – Anzeige der Messwerte (Entfernung zur Station ausgewiesen), Dichtehöhe für 925 ft, Wolkenbasis in ft, Ampel
// – Pistendiagramm 06/24 mit 062° rechtweisend, Seitenwind-Farben in kt
// – METAR/TAF-Karte Basel-Mulhouse (LFSB): Altersstufen, Rückfall ohne dekodierte Felder, TAF-Umbruch, XSS
// – Seite: verbotene Reste, genau ein echtes </body> ausserhalb des OGN-Blobs, ?v= gleich VERSION, GoatCounter,
//   Kameras (eindeutige Titel, gültige data-src, Grossansicht ohne Ausschnitt), Links-Menü, Kopfknopf «Briefing» sichtbar
//   (seit Etappe 2)
// – Rauchtest: das Hauptskript läuft in einem nachgebauten DOM ohne Fehler; data/ai_status.json fehlt, ist leer ({})
//   oder enthält ein Briefing: nie ein Fehler, der Knopf zeigt den passenden Zustand
// Das KI-Fenster selbst (alle Zustände, XSS, Höhen in ft) prüft tests/ki-briefing.test.js.
// Die Funktionen stehen in index.html: Der Test schneidet sie heraus und ruft sie mit gestellter Uhr auf.
// Testdaten in tests/fixtures/seite/: Auszüge der MeteoSchweiz-Dateien vom 01.12.2026 (Quelle: MeteoSchweiz,
// Open Government Data) und METAR/TAF LFSB von aviationweather.gov vom selben Abend.
// Aufruf im Repo-Root: node --test
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const SRC = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const FIX = path.join(__dirname, 'fixtures', 'seite');
const MOE_CSV = fs.readFileSync(path.join(FIX, 'ogd-smn_moe_t_now.csv'), 'utf8');
const VQ_CSV = fs.readFileSync(path.join(FIX, 'VQHA80.csv'), 'utf8');
const METAR_TAF = JSON.parse(fs.readFileSync(path.join(FIX, 'metar_taf.json'), 'utf8'));

function cut(from, to) {
  const a = SRC.indexOf(from);
  if (a < 0 || SRC.indexOf(from, a + 1) >= 0) throw new Error('Anker in index.html fehlt oder ist nicht eindeutig: ' + from);
  const b = SRC.indexOf(to, a);
  if (b < 0) throw new Error('Endanker in index.html fehlt: ' + to);
  return SRC.slice(a, b);
}
const clone = (o) => JSON.parse(JSON.stringify(o));

const MIN = 60000;
const T1920 = Date.UTC(2026, 11, 1, 19, 20);      // jüngste Zeile der Testdaten (20:20 Uhr in Herten)
const NOW = T1920 + 5 * MIN;

/* ── Code aus index.html ── */
const AI_BASE = cut('    function escHtml(s) {', '    /* ── KI-Briefing (data/ai_status.json') +
  cut('    var AI_SEEN_KEY = ', '    var ai = { data: undefined') +
  cut('    function aiHas(map, k)', '    function aiSlotHM(d, gen)');
const WX_BLOCK = cut('    /* ── Messwerte: Wetterstation am Platz', '    /* ── METAR und TAF Basel-Mulhouse');
const BRF_BLOCK = cut('    // Gemeinsame Datenbasis für Chips UND Detail-Modal', '    function renderBriefing() {');
const METAR_BLOCK = cut('    /* ── METAR und TAF Basel-Mulhouse', '    /* ── Open-Meteo: Prognose');
const AGE_FN = cut('    function formatRelativeAge(ms) {', '    function applyAgeUI(');
// seit Paket 1 (08.12.2026): P1 mit dem Paket-1-Kern (Pistenrechnung p1Rwy, Sonnenzeile p1Sonne) und renderSun; die Uhr
// steht auf NOW (der Punkt der Ampel rechnet das Alter mit der Uhr von jetzt)
const P1_KERN = cut('    var P1 = { ', '    /* ── Kamera-Refresh');
const SUN_FN = cut('    function renderSun() {', '    renderSun();');
class NowDate extends Date { constructor(...a) { if (a.length) super(...a); else super(NOW); } static now() { return NOW; } }

const WX_MAKE = new Function('window', 'document', 'briefing', 'renderBriefing', 'console', 'loadMetarTaf', 'Date',
  P1_KERN + SUN_FN + AI_BASE + WX_BLOCK + BRF_BLOCK +
  '\nreturn { smnRows: smnRows, smnWx: smnWx, wxEmpty: wxEmpty, pickWx: pickWx, wxPublic: wxPublic, wxApply: wxApply,' +
  ' renderAll: renderAll, buildRunwayDiagram: buildRunwayDiagram, brfData: brfData, WX_STATIONS: WX_STATIONS,' +
  ' STALE: WX_STALE_MIN, MAX_AGE: SMN_MAX_AGE_MIN, LATE: SMN_LATE_MIN,' +
  ' platzWx: platzWx, platzObj: platzObj, platzHinweis: platzHinweis, qnhFromQfe: qnhFromQfe,' +
  ' PLATZ: [PLATZ_FRESH_MIN, PLATZ_WINDOW_MIN, PLATZ_LATE_MIN, PLATZ_FUTURE_MIN, QNH_CHECK_HPA], STATION_URL: STATION_URL };');

// Seite nachgebaut: window mit optionalem EdtrPerf, document nur mit #sunrise-bar
function page(perf) {
  const calls = [], warns = [];
  const win = {};
  if (perf !== false) {
    win.EdtrPerf = { update: (wx) => { calls.push({ wx, current: win.EDTR_WX }); if (perf === 'throw') throw new Error('kaputt'); } };
  }
  const cons = { warn: (...a) => warns.push(a.join(' ')) };
  win.console = cons;
  const sun = { innerHTML: '', textContent: '' };
  const doc = { getElementById: (id) => (id === 'sunrise-bar' ? sun : null) };
  const brf = {};
  const fns = WX_MAKE(win, doc, brf, () => {}, cons, () => {}, NowDate);
  return { win, calls, warns, fns, brf, sun };
}
const W = page(false).fns;

// Feldliste der Schnittstelle; seit der Platzstation (02.12.2026) mit windDir10, windSamples, rainSrc, qnhSrc, qnhCheck,
// seit der Nachprüfung (Befund N3) mit qnhTime (Messzeit des QNH in ms)
const EMPTY = {
  src: null, srcLabel: null, time: null, ageMin: null, stale: true, windKt: null, windDir: null, gustKt: null,
  windDir10: null, windSamples: null,
  tempC: null, dewC: null, humPct: null, qnhHpa: null, qfeHpa: null, rainMmH: null, rain1hMm: null,
  rainSrc: null, qnhSrc: null, qnhCheck: null, qnhTime: null
};
const NUM_FIELDS = ['ageMin', 'windKt', 'windDir', 'gustKt', 'windDir10', 'tempC', 'dewC', 'humPct', 'qnhHpa', 'qfeHpa', 'rainMmH', 'rain1hMm',
  'qnhTime'];
function numOrNull(wx, what) {
  NUM_FIELDS.concat(['time']).forEach((k) => {
    assert.ok(wx[k] === null || (typeof wx[k] === 'number' && Number.isFinite(wx[k])), what + ': ' + k + ' = ' + wx[k]);
  });
  assert.deepEqual(Object.keys(wx).sort(), Object.keys(EMPTY).sort(), what + ': Feldnamen');
}
// EDTR_WX aus zwei Dateitexten, wie loadWetter es mit den abgerufenen Dateien macht
function wxFrom(moeTxt, smnTxt, now) {
  const p = page(false);
  p.fns.wxApply({ innerHTML: '' }, moeTxt, smnTxt, now);
  return p.win.EDTR_WX;
}
// Zellen einer Zeile ersetzen: Spalten nach Kopfzeile, nur Zeilen der Station und Zeit (Stationsdatei oder VQHA80)
function edit(csv, station, zeit, werte) {
  const lines = csv.replace(/\r\n/g, '\n').split('\n');
  const head = lines[0].split(';');
  return lines.map((l, i) => {
    if (i === 0) return l;
    const c = l.split(';');
    if (c[0] !== station || (zeit && c[1] !== zeit)) return l;
    Object.keys(werte).forEach((k) => { const j = head.indexOf(k); if (j < 0) throw new Error('Spalte ' + k); c[j] = werte[k]; });
    return c.join(';');
  }).join('\n');
}
const ohneZeilen = (csv, re) => csv.split('\n').filter((l) => !re.test(l)).join('\n');

test('EDTR_WX Möhlin: Stationsdatei und VQHA80 zusammen; Felder, Einheiten, Messzeit, QNH-Tendenz und Stundenregen', () => {
  const wx = wxFrom(MOE_CSV, VQ_CSV, NOW);
  assert.deepEqual(wx, {
    src: 'moe', srcLabel: 'MeteoSchweiz Möhlin (10 km)', time: T1920, ageMin: 5, stale: false,
    windKt: 6.1 / 1.852, windDir: 137, gustKt: 9 / 1.852, tempC: 4.6, dewC: 2.6, humPct: 86.7,
    qnhHpa: 1029.5, qfeHpa: 988.3, rainMmH: 0, rain1hMm: 0,
    windDir10: null, windSamples: null, rainSrc: 'moe', qnhSrc: 'moe', qnhCheck: null, qnhTime: T1920
  });
  numOrNull(wx, 'moe');
  assert.deepEqual([W.STALE, W.MAX_AGE, W.LATE], [45, 60, 30]);
  // nur eine der beiden Dateien genügt
  assert.equal(wxFrom(MOE_CSV, '', NOW).src, 'moe');
  const nurVq = wxFrom('', VQ_CSV, NOW);
  assert.deepEqual([nurVq.src, nurVq.time, nurVq.windKt, nurVq.qnhHpa, nurVq.rain1hMm], ['moe', T1920, 6.1 / 1.852, 1029.5, null],
    'nur VQHA80: ein Zehnminutenwert, also keine Stundensumme');
  // Zeilenenden CRLF (so liefert MeteoSchweiz die Stationsdatei) und BOM ändern nichts
  assert.deepEqual(wxFrom('﻿' + MOE_CSV.replace(/\n/g, '\r\n'), VQ_CSV.replace(/\n/g, '\r\n'), NOW), wx);
  // QNH-Tendenz aus dem Wert genau 3 h vorher (16:20: 1028,5 hPa -> +1,0 hPa, steigt)
  const p = page(false);
  p.fns.wxApply({ innerHTML: '' }, MOE_CSV, VQ_CSV, NOW);
  const el = { innerHTML: '' };
  p.fns.renderAll(el, p.fns.smnWx(p.fns.smnRows(MOE_CSV, 'MOE'), NOW, 'moe'));
  assert.ok(el.innerHTML.includes('steigt ↑') && el.innerHTML.includes('+1,0&nbsp;hPa in 3&nbsp;h'), el.innerHTML);
  // Regen: Summe der sechs Zehnminutenwerte bis zur jüngsten Regenzeile
  let moe = MOE_CSV;
  ['18:30', '18:40', '18:50', '19:00', '19:10', '19:20'].forEach((z, i) => { moe = edit(moe, 'MOE', '01.12.2026 ' + z, { rre150z0: String([0.1, 0, 0.3, 0.2, 0, 0.4][i]) }); });
  const r = wxFrom(moe, ohneZeilen(VQ_CSV, /^MOE;/), NOW);
  assert.deepEqual([r.rainMmH, r.rain1hMm], [0.4 * 6, 1]);
  // fehlt einer der sechs Werte, gibt es keine Stundensumme (sie wäre zu klein)
  const r2 = wxFrom(edit(moe, 'MOE', '01.12.2026 18:40', { rre150z0: '' }), ohneZeilen(VQ_CSV, /^MOE;/), NOW);
  assert.deepEqual([r2.rainMmH, r2.rain1hMm], [0.4 * 6, null]);
});

test('EDTR_WX: time, ageMin und stale gelten für den ältesten der Werte Wind, Temperatur und QNH', () => {
  // Temperatur nur bis 18:30, Wind und QNH bis 19:20: die Schnittstelle nennt 18:30
  let moe = MOE_CSV;
  ['18:40', '18:50', '19:00', '19:10', '19:20'].forEach((z) => { moe = edit(moe, 'MOE', '01.12.2026 ' + z, { tre200s0: '', tde200s0: '', ure200s0: '' }); });
  const vq = edit(VQ_CSV, 'MOE', null, { tre200s0: '-', tde200s0: '-', ure200s0: '-' });
  const t1830 = T1920 - 50 * MIN;
  const at = (ageMin) => wxFrom(moe, vq, t1830 + ageMin * MIN);
  const a = at(30);
  assert.deepEqual([a.src, a.time, a.ageMin, a.stale, a.windKt, a.tempC], ['moe', t1830, 30, false, 6.1 / 1.852, 4.6]);
  assert.deepEqual([at(44.99).stale, at(45).stale, at(55).stale], [false, true, true], 'stale ab 45 min, auch wenn der Wind frisch ist');
  // Anzeige: Kopfzeile mit der jüngsten Messung (Wind), Schnittstelle mit der ältesten
  const p = page(false);
  const el = { innerHTML: '' };
  p.fns.wxApply(el, moe, vq, t1830 + 55 * MIN);
  assert.equal(p.win.EDTR_WX.time, t1830);
  assert.ok(el.innerHTML.includes('<span class="wx-date"> 01.12.2026, 20:20</span>'), 'Kopfzeile in Lokalzeit: ' + el.innerHTML.slice(0, 400));
  // QNH älter als der Wind: ebenso
  let moe2 = MOE_CSV;
  ['19:00', '19:10', '19:20'].forEach((z) => { moe2 = edit(moe2, 'MOE', '01.12.2026 ' + z, { pp0qnhs0: '' }); });
  const q = wxFrom(moe2, edit(VQ_CSV, 'MOE', null, { pp0qnhs0: '-' }), NOW);
  assert.deepEqual([q.time, q.ageMin, q.qnhHpa], [T1920 - 30 * MIN, 35, 1029.4]);
  // Zeilen älter als 60 min zählen nicht: um 20:21 UTC ist nichts mehr übrig (Basel ebenso)
  assert.deepEqual(wxFrom(MOE_CSV, VQ_CSV, T1920 + 61 * MIN), EMPTY);
  const grenze = wxFrom(MOE_CSV, VQ_CSV, T1920 + 60 * MIN);
  assert.deepEqual([grenze.src, grenze.ageMin, grenze.stale], ['moe', 60, true]);
});

test('EDTR_WX Rückfall Basel/Binningen: nur aus VQHA80, ohne Tendenz und Stundenregen; der Rechner bekommt src «bas»', () => {
  const bas = wxFrom('', ohneZeilen(VQ_CSV, /^MOE;/), NOW);
  assert.deepEqual(bas, {
    src: 'bas', srcLabel: 'MeteoSchweiz Basel/Binningen (Ersatz)', time: T1920, ageMin: 5, stale: false,
    windKt: 1.4 / 1.852, windDir: 237, gustKt: 2.5 / 1.852, tempC: 4.6, dewC: 2.8, humPct: 87.9,
    qnhHpa: 1029.4, qfeHpa: 991.3, rainMmH: 0, rain1hMm: null,
    windDir10: null, windSamples: null, rainSrc: 'bas', qnhSrc: 'bas', qnhCheck: null, qnhTime: T1920
  });
  numOrNull(bas, 'bas');
  // Möhlin ohne Wind (Mast ausgefallen): Basel mit Wind; ohne Wind auch dort bleibt Möhlin
  let moe = MOE_CSV;
  moe = moe.split('\n').map((l) => (l.startsWith('MOE;') ? edit('h\n' + l, 'MOE', null, {}) && l : l)).join('\n');
  const head = moe.split('\n')[0].split(';');
  const blank = (txt) => txt.split('\n').map((l, i) => {
    if (i === 0 || !l.startsWith('MOE;')) return l;
    const c = l.split(';'); ['fu3010z0', 'fu3010z1', 'dkl010z0'].forEach((k) => { c[head.indexOf(k)] = ''; }); return c.join(';');
  }).join('\n');
  const vqOhneWind = edit(VQ_CSV, 'MOE', null, { fu3010z0: '-', fu3010z1: '-', dkl010z0: '-' });
  assert.equal(wxFrom(blank(MOE_CSV), vqOhneWind, NOW).src, 'bas');
  const beideOhne = wxFrom(blank(MOE_CSV), edit(vqOhneWind, 'BAS', null, { fu3010z0: '-' }), NOW);
  assert.deepEqual([beideOhne.src, beideOhne.windKt, beideOhne.tempC, beideOhne.stale], ['moe', null, 4.6, false]);
  // Anzeige im Rückfall: gelbe Kopfzeile mit Entfernung und Lage, keine Tendenz
  const p = page(false);
  const el = { innerHTML: '' };
  p.fns.wxApply(el, '', ohneZeilen(VQ_CSV, /^MOE;/), NOW);
  assert.ok(el.innerHTML.includes('Ersatzquelle MeteoSchweiz Basel/Binningen, 12,5&nbsp;km westlich, Anhöhe:</a>'), el.innerHTML);
  assert.ok(el.innerHTML.includes('⚠ Möhlin nicht verfügbar'));
  assert.ok(el.innerHTML.includes('Station Basel/Binningen (1.037&nbsp;ft, Anhöhe), 12,5&nbsp;km westlich von EDTR'), '316 m = 1.037 ft');
  assert.ok(!el.innerHTML.includes('in 3&nbsp;h') && !el.innerHTML.includes('steigt'), 'keine QNH-Tendenz');
  assert.ok(el.innerHTML.includes('Wind gemessen in Basel/Binningen – am Platz kann er abweichen.'));
});

test('EDTR_WX leer: beide Dateien fehlen oder sind unlesbar – alle Werte null, stale; nie 0 als Platzhalter', () => {
  ['', '<html>Fehler</html>', 'station_abbr;reference_timestamp\nMOE;01.12.2026 19:20', null, undefined, 42].forEach((x) => {
    assert.deepEqual(wxFrom(x, x, NOW), EMPTY, String(x));
  });
  // unbrauchbare Zellen («-», leer, Text, ausserhalb des Bereichs) sind null, gemessen 0 bleibt 0
  const vq = edit(ohneZeilen(VQ_CSV, /^BAS;/), 'MOE', null, { tre200s0: 'x', pp0qnhs0: '1200.00', fu3010z0: '0.00', fu3010z1: '0', dkl010z0: '0', rre150z0: '-' });
  const z = wxFrom('', vq, NOW);
  assert.deepEqual([z.src, z.windKt, z.gustKt, z.windDir, z.tempC, z.qnhHpa, z.rainMmH], ['moe', 0, 0, null, null, null, null]);
  numOrNull(z, 'Grenzwerte');
  assert.deepEqual(W.wxPublic(W.wxEmpty(null)), EMPTY);
  // leere Anzeige: rote Kopfzeile, kein Diagramm, keine Zahl
  const el = { innerHTML: '' };
  page(false).fns.wxApply(el, '', '', NOW);
  assert.ok(el.innerHTML.includes('<strong>Messwerte</strong> · keine aktuellen Daten'), el.innerHTML);
  assert.ok(el.innerHTML.includes('Keine aktuellen<br>Winddaten') && !/\d&nbsp;(kt|hPa|°C)/.test(el.innerHTML), el.innerHTML);
});

test('Anzeige Möhlin: Entfernung in Kopf-, Diagramm- und Quellenzeile; Rechner einmal informiert, Fehler dort stören nicht', () => {
  const p = page();
  const el = { innerHTML: '' };
  p.fns.wxApply(el, MOE_CSV, VQ_CSV, NOW);
  const h = el.innerHTML;
  assert.ok(h.includes('MeteoSchweiz Möhlin, 10&nbsp;km östlich des Platzes:</a></strong><span class="wx-date"> 01.12.2026, 20:20</span>'), h.slice(0, 600));
  assert.ok(h.includes('>Zehnminutenwerte</span>'));
  assert.ok(h.includes('<div class="rwy-note" ') && h.includes('>Wind gemessen in Möhlin – am Platz kann er abweichen.</div>'));
  assert.ok(h.includes('Quelle: <a href="https://www.meteoschweiz.admin.ch/') &&
    h.includes(' · Station Möhlin (1.125&nbsp;ft), 9,8&nbsp;km östlich von EDTR · Messwerte am Platz: <a href="https://www.lsg-suedwest.de/index.php/webcam"'), h);
  // Höhen nur in Fuss (Befund N1): keine Stationshöhe in m
  assert.ok(!/\d&nbsp;m\)/.test(h) && !/\(\d+&nbsp;m,/.test(h), 'Stationshöhe in m');
  assert.ok(h.includes('Wetterstation der LSG Südwest&nbsp;↗</a>'));
  assert.ok(h.includes('1029&nbsp;hPa'), 'QNH wie im METAR abgerundet');
  assert.ok(h.includes('>3&nbsp;kt</span>') && h.includes('aus 137°') && h.includes('Böenspitze (1&nbsp;s)'), 'Wind 3 kt aus 137°');
  // Richtung dreistellig (Befund N5): 62° als «aus 062°» in der Kachel und am Pfeil des Diagramms
  const el62 = { innerHTML: '' }, p62 = page(false);
  p62.fns.wxApply(el62, edit(MOE_CSV, 'MOE', '01.12.2026 19:20', { dkl010z0: '62' }), edit(VQ_CSV, 'MOE', null, { dkl010z0: '62.00' }), NOW);
  assert.equal(p62.win.EDTR_WX.windDir, 62, 'Testdaten umgestellt');
  assert.ok(el62.innerHTML.includes('aus 062°</span>') && el62.innerHTML.includes('">062°</text>'), el62.innerHTML.slice(0, 2000));
  assert.equal(p.calls.length, 1);
  assert.equal(p.calls[0].wx, p.win.EDTR_WX, 'übergeben wird window.EDTR_WX');
  assert.equal(p.sun.textContent.slice(0, 10), '☀ Aufgang ');
  // Ein Fehler im Rechner stört die Anzeige nicht (Warnung in der Konsole)
  const q = page('throw');
  const el2 = { innerHTML: '' };
  assert.doesNotThrow(() => q.fns.wxApply(el2, MOE_CSV, VQ_CSV, NOW));
  assert.ok(el2.innerHTML.includes('MeteoSchweiz Möhlin'));
  assert.deepEqual([q.calls.length, q.warns.length], [1, 1]);
  assert.ok(q.warns[0].startsWith('EdtrPerf.update:'));
  // Fehler in der Anzeige: Schnittstelle trotzdem gesetzt und gemeldet
  const r = page();
  const el3 = { set innerHTML(v) { if (/Möhlin/.test(v)) throw new Error('DOM kaputt'); this.v = v; }, get innerHTML() { return this.v; } };
  assert.doesNotThrow(() => r.fns.wxApply(el3, MOE_CSV, VQ_CSV, NOW));
  assert.deepEqual([r.calls.length, r.win.EDTR_WX.src], [1, 'moe']);
  assert.ok(el3.innerHTML.includes('Messwerte konnten nicht angezeigt werden.'));
  // ohne Rechner (Skript nicht geladen): nur die Schnittstelle
  const s = page(false);
  s.fns.wxApply({ innerHTML: '' }, MOE_CSV, VQ_CSV, NOW);
  assert.equal(s.win.EDTR_WX.src, 'moe');
  // Messung über 30 min alt: gelber Hinweis
  const t = page(false);
  const el4 = { innerHTML: '' };
  t.fns.wxApply(el4, MOE_CSV, VQ_CSV, T1920 + 31 * MIN);
  assert.ok(el4.innerHTML.includes('⚠ Messung über 30&nbsp;min alt'));
});

test('Dichtehöhe für 925 ft: grün bis 2.500 ft, gelb darüber, rot über 3.500 ft; Wolkenbasis in ft MSL und über Platz', () => {
  function show(o) {
    const w = Object.assign(W.wxEmpty('moe'), { zeit: new Date(T1920), alterMin: 5 }, o);
    const el = { innerHTML: '' };
    page(false).fns.renderAll(el, w);
    return el.innerHTML;
  }
  // zwischen Beschriftung und Zahl steht seit 28.12.2026 der Hilfe-Knopf "?" (Einzelheiten: tests/dichtehoehe.test.js)
  const da = (h) => { const m = /Dichtehöhe<button [^>]*>\?<\/button><\/div><div class="wx-stat-value" style="color:(#[0-9a-f]{6}); white-space: nowrap;">(-?[\d.]+)&nbsp;ft<\/div>/.exec(h); return m ? [m[1], m[2]] : null; };
  // Seit 28.12.2026 (Version 2) exakt nach ICAO-Standardatmosphäre statt mit der Faustformel 925 + 118,8 × (T − 13,15), damit
  // Kachel und Streckenrechner gleich rechnen. Sollwerte unabhängig aus Dichte = p / (R × T) gerechnet; die Schwellen sind
  // unverändert. QNH 1013,25: Druckhöhe = 925 ft (früher 2.452, 2.570, 3.402, 3.521 und bei 4,6 °C und 1029,5 hPa -654 ft)
  assert.deepEqual(da(show({ tempC: 26, qnh: 1013.25 })), ['#10b981', '2.406']);
  assert.deepEqual(da(show({ tempC: 27, qnh: 1013.25 })), ['#f59e0b', '2.518']);
  assert.deepEqual(da(show({ tempC: 35, qnh: 1013.25 })), ['#f59e0b', '3.399']);
  assert.deepEqual(da(show({ tempC: 36, qnh: 1013.25 })), ['#ef4444', '3.507']);
  assert.deepEqual(da(show({ tempC: 4.6, qnh: 1029.5 })), ['#10b981', '-658']);
  assert.ok(SRC.includes('var DA_GELB_FT = 2500, DA_ROT_FT = 3500;') &&
    SRC.includes("function daFarbe(densAlt) { return densAlt > DA_ROT_FT ? '#ef4444' : densAlt > DA_GELB_FT ? '#f59e0b' : '#10b981'; }"), 'Grenzen 2.500/3.500 ft');
  assert.equal(da(show({ tempC: 20 })), null, 'ohne QNH keine Dichtehöhe');
  // Wolkenbasis: Station Möhlin 343 m + Spread × 122 m; über Platz minus 282 m; je auf 100 ft
  const cb = (h) => /Wolkenbasis \(Schätzung\)<\/div><div class="wx-stat-value" style="white-space:nowrap;">([\d.]+)&nbsp;ft<\/div><div class="wx-stat-sub" style="white-space:nowrap;">MSL<br>≈&nbsp;([\d.]+)&nbsp;ft über Platz/.exec(h).slice(1);
  assert.deepEqual(cb(show({ tempC: 4.6, dewC: 2.6 })), ['1.900', '1.000']);     // 587 m -> 1.926 ft; 305 m -> 1.001 ft
  assert.deepEqual(cb(show({ tempC: 12, dewC: 2 })), ['5.100', '4.200']);        // 1.563 m -> 5.128 ft; 1.281 m -> 4.203 ft
  assert.deepEqual(cb(show({ tempC: 3, dewC: 3.2 })), ['1.100', '200'], 'Taupunkt über der Temperatur zählt als Spread 0');
  const bas = Object.assign(W.wxEmpty('bas'), { zeit: new Date(T1920), alterMin: 5, tempC: 4.6, dewC: 2.8 });
  const el = { innerHTML: '' };
  page(false).fns.renderAll(el, bas);
  assert.deepEqual(cb(el.innerHTML), ['1.800', '800'], 'Basel: 316 m + 1,8 × 122 m');
  assert.ok(!/\d&nbsp;m(?:&nbsp;| )?(?:MSL|über)/.test(show({ tempC: 4.6, dewC: 2.6, qnh: 1029.5 })), 'keine Höhe in m');
});

/* ── Pistendiagramm ── */
const GREEN = '#10b981', YELLOW = '#f59e0b', RED = '#ef4444';
function comps(svg) {
  const all = [...svg.matchAll(/fill="(#[0-9a-f]{6})">(\d+) km\/h \/ (\d+) kt/g)];
  assert.ok(all.length >= 2, svg);
  return { head: { kmh: +all[0][2], kt: +all[0][3] }, cross: { color: all[1][1], kmh: +all[1][2], kt: +all[1][3] } };
}
const pref = (svg) => /Bevorzugte Piste: <span style="color:var\(--text\);">([^<]*)<\/span>/.exec(svg)[1];
function label(svg, txt) {
  const m = new RegExp('<text x="([\\d.]+)" y="([\\d.]+)" text-anchor="middle" dominant-baseline="middle" font-size="12" font-weight="bold" fill="#e2e8f0" transform="rotate\\((-?\\d+),[^"]*\\)">' + txt + '</text>').exec(svg);
  return m ? { x: +m[1], y: +m[2], rot: +m[3] } : null;
}

test('Pistendiagramm 06/24: Achse 062° rechtweisend, Beschriftung, Gegen- und Seitenwind, bevorzugte Piste', () => {
  const D = W.buildRunwayDiagram;
  // Wind genau aus 062°: alles Gegenwind auf 06
  let c = comps(D(62, 20, 0));
  assert.deepEqual([c.head.kmh, c.cross.kmh, c.cross.color], [20, 0, GREEN]);
  assert.equal(pref(D(62, 20, 0)), '06');
  // aus 242°: Gegenwind auf 24
  c = comps(D(242, 20, 0));
  assert.deepEqual([c.head.kmh, c.cross.kmh], [20, 0]);
  assert.equal(pref(D(242, 20, 0)), '24');
  // quer (152° und 332°): alles Seitenwind
  assert.deepEqual(comps(D(152, 20, 0)).cross, { color: RED, kmh: 20, kt: 11 });
  assert.deepEqual(comps(D(332, 9, 0)).cross, { color: GREEN, kmh: 9, kt: 5 });
  // Nordwind 10 kt (18,52 km/h): 28° zur Achse von 06 weg -> Gegenwind 9 km/h auf 06, Seitenwind 16 km/h (9 kt, gelb)
  c = comps(D(0, 18.52, 0));
  assert.deepEqual([c.head.kmh, c.head.kt, c.cross.kmh, c.cross.kt, c.cross.color], [9, 5, 16, 9, YELLOW]);
  assert.equal(pref(D(0, 18.52, 0)), '06');
  assert.equal(pref(D(200, 18.52, 0)), '24');
  assert.equal(pref(D(200, 2.7, 0)), 'Windstill', 'unter 2 kt (gerundet)');
  assert.equal(pref(D(200, 2.8, 0)), '24');
  // Farbschwellen in kt nach dem angezeigten, gerundeten Wert: grün bis 5 kt, gelb bis 10 kt, sonst rot
  [[10, 5, GREEN], [11, 6, YELLOW], [19, 10, YELLOW], [20, 11, RED]].forEach(([kmh, kt, col]) => {
    assert.deepEqual(comps(D(152, kmh, 0)).cross, { color: col, kmh: kmh, kt: kt }, kmh + ' km/h');
  });
  // Beschriftung: 06 am Südwestende, 24 am Nordostende, gedreht um 62° − 90°
  const svg = D(62, 20, 0), l06 = label(svg, '06'), l24 = label(svg, '24');
  assert.ok(l06 && l24, svg);
  assert.ok(l06.x < 90 && l06.y > 108 && l24.x > 90 && l24.y < 108, JSON.stringify([l06, l24]));
  assert.ok(Math.abs(Math.atan2(l24.x - l06.x, -(l24.y - l06.y)) * 180 / Math.PI - 62) < 0.5, 'Achse 062°');
  assert.deepEqual([l06.rot, l24.rot], [-28, -28]);
  assert.ok(!/>11<\/text>|>29<\/text>/.test(svg), 'keine Beschriftung 11/29');
  // Windrichtung am Pfeil dreistellig (Befund N5): «062°», «005°», «242°», «360°»
  [[62, '062'], [5, '005'], [242, '242'], [360, '360']].forEach(([d, s]) => {
    assert.ok(D(d, 20, 0).includes('">' + s + '°</text>'), s);
  });
  assert.ok(!/">62°<\/text>/.test(D(62, 20, 0)));
  // Hinweis unter dem Diagramm: maskiert, auf die Diagrammbreite begrenzt
  const n = D(62, 20, 0, 'Wind <b>gemessen</b>');
  assert.ok(n.includes('<div class="rwy-note" style="max-width:180px; ') && n.includes('>Wind &lt;b&gt;gemessen&lt;/b&gt;</div>'), n);
  assert.ok(!D(62, 20, 0).includes('rwy-note'));
  // Radar: Achse und Mittelpunkt
  assert.ok(SRC.includes('var EDTR_LAT = 47.5600;') && SRC.includes('var EDTR_LON = 7.7483;') && SRC.includes('var RWY_DEG  = 62;'));
  assert.ok(SRC.includes('      var RWY = 62;\n'));
});

/* ── Ampel ── */
test('Ampel: «Böen 12 kt (Möhlin)», Detail «gemessen in Möhlin, 10 km östlich»; Ersatz und alte Messung nie grün', () => {
  function chips(w) {
    const p = page(false);
    p.brf.wx = Object.assign(W.wxEmpty(w.quelle === undefined ? 'moe' : w.quelle), { zeit: new Date(T1920), alterMin: 5 }, w);
    return p.fns.brfData();
  }
  let d = chips({ windKt: 7.2, gustKt: 12.3 });
  assert.deepEqual([d.length, d[0].chip, d[0].color, d[0].title], [1, 'Böen 12 kt (Möhlin)', GREEN, 'Wind / Böen']);
  assert.ok(d[0].value.startsWith('12 kt Böenspitze (1&nbsp;s) · Messung 20:20 Uhr · gemessen in Möhlin, 10&nbsp;km östlich'), d[0].value);
  assert.ok(d[0].text.includes('10&nbsp;km östlich des Platzes') && d[0].text.includes('Am Platz kann der Wind'));
  assert.equal(chips({ windKt: 7, gustKt: 15 })[0].color, YELLOW);
  assert.equal(chips({ windKt: 7, gustKt: 25 })[0].color, RED);
  // seit Paket 1 (08.12.2026) zählt das Alter der Messzeit mit der Uhr von jetzt (Minutentakt), nicht alterMin vom Laden
  assert.equal(chips({ windKt: 4, gustKt: 6, zeit: new Date(NOW - 31 * MIN), alterMin: 31 })[0].color, '#64748b', 'über 30 min alt: nie grün');
  assert.equal(chips({ windKt: 4, gustKt: 6, zeit: new Date(NOW - 30 * MIN), alterMin: 5 })[0].color, GREEN, 'genau 30 min: noch grün');
  assert.equal(chips({ windKt: 4, gustKt: 6, zeit: new Date(NOW - 31 * MIN), alterMin: 5 })[0].color, '#64748b', 'alterMin vom Laden zählt nicht');
  d = chips({ quelle: 'bas', windKt: 0.8, gustKt: 1.3 });
  assert.deepEqual([d[0].chip, d[0].color], ['Böen 1 kt (Basel)', '#64748b']);
  assert.ok(d[0].value.includes('gemessen in Basel/Binningen, 12,5&nbsp;km westlich (Ersatz)'));
  assert.deepEqual([chips({ windKt: 8.4 })[0].chip], ['Wind 8 kt (Möhlin)'], 'ohne Böe zählt das Mittel');
  d = chips({ quelle: null });
  assert.deepEqual([d[0].chip, d[0].color], ['Wind: keine Daten', '#64748b']);
  d = chips({ windKt: 3, gustKt: 5, rain10: 0.3, rainZeit: new Date(T1920) });
  assert.deepEqual(d.map((x) => x.chip), ['Böen 5 kt (Möhlin)', 'Regen in Möhlin']);
  assert.ok(d[1].value.startsWith('0,3 mm in 10&nbsp;min (bis 20:20 Uhr) · gemessen in Möhlin'));
  // vor dem ersten Laden: kein Wind-Chip
  const p = page(false);
  assert.deepEqual(p.fns.brfData(), []);
  // keine Thermik, kein Föhn
  assert.ok(!/Thermik|Föhn|thermik/.test(BRF_BLOCK));
});

/* ── Wetterstation am Platz (seit 02.12.2026, Plan Platzstation Abschnitte 3, 4, 5) ──
   Vertragsfixture: tests/station/fixtures/expected_station.json ist die Datei, die scripts/fetch_station.py aus den echten
   Antworten schreibt (Pyodide-Rauchtest tests/station/); die Seite liest dieselbe Datei. Für die Fälle mit Möhlin werden
   ihre Meldungen auf die Zeit der MeteoSchweiz-Testdaten verschoben (jüngste Meldung 19:23 UTC = 20:23 Uhr). */
const ST_TXT = fs.readFileSync(path.join(__dirname, 'station', 'fixtures', 'expected_station.json'), 'utf8');
const ST = JSON.parse(ST_TXT);
const T_ST = Date.parse(ST.samples[0].t_utc);          // 01.12.2026 22:08:21 UTC = 23:08 Uhr
const T_P = NOW - 2 * MIN;                             // jüngste Meldung der verschobenen Fälle: 19:23 UTC
const isoZ = (ms) => new Date(ms).toISOString().replace('.000Z', '+00:00');
// Stationsdatei: Meldungen [{ min: Minuten vor t0, …Felder }] auf Grundlage der Vertragsmeldung, problem optional
function stationTxt(t0, list, problem) {
  const samples = (list || [{}]).map((s) => {
    const o = Object.assign({}, ST.samples[0], s);
    delete o.min;
    o.t_utc = isoZ(t0 - (s.min || 0) * MIN);
    return o;
  });
  return JSON.stringify(Object.assign({}, ST, { samples, problem: problem === undefined ? null : problem }), null, 1);
}
// drei Meldungen im Fenster (070°/6, 055°/5, 080°/7 kt; Böen 9, 8, 11 kt) und eine ältere mit Böe 20 kt ausserhalb
const ST_LIST = [{ min: 0, wind_kt: 6, dir_deg: 70, dir10_deg: 65, gust_kt: 9 }, { min: 5, wind_kt: 5, dir_deg: 55, gust_kt: 8 },
  { min: 10, wind_kt: 7, dir_deg: 80, gust_kt: 11 }, { min: 15, wind_kt: 3, dir_deg: 200, gust_kt: 20 }];
function platzPage(stTxt, moeTxt, smnTxt, now, perf) {
  const p = page(perf === undefined ? false : perf);
  const el = { innerHTML: '' };
  p.fns.wxApply(el, moeTxt === undefined ? MOE_CSV : moeTxt, smnTxt === undefined ? VQ_CSV : smnTxt, now || NOW, stTxt);
  return { p, el, h: el.innerHTML, wx: p.win.EDTR_WX };
}
const QNH_996 = 1013.25 * Math.pow(Math.pow(996.6 / 1013.25, 0.190263) + 0.0065 * 282 / 288.15, 1 / 0.190263);   // eigene Rechnung
const NOTE = (txt) => '<div class="wx-platz-note">' + txt + '</div>';

test('Platzstation: Vertragsdatei des Jobs gelesen; platzWx prüft Schema und Werte (falsches Schema, leer, Zukunft, Text statt Zahl)', () => {
  const NOW_ST = T_ST + 64000;
  assert.deepEqual(W.PLATZ, [20, 12, 12, 5, 2]);
  assert.equal(W.STATION_URL, 'data/station.json');
  assert.deepEqual(W.platzWx(ST_TXT, NOW_ST), { samples: [{ t: T_ST, windKt: 1, windDir: 25, windDir10: 37, gustKt: 1.9, tempC: 5,
    dewC: 2, humPct: 81, qfe: 996.6 }], problem: false, ageMin: 64 / 60 });
  // unlesbar: kein JSON, falsches Schema, falsche Form
  ['', '{kaputt', '<html>Fehler</html>', '[]', 'null', '42', JSON.stringify(Object.assign({}, ST, { schema_version: 2 })),
    JSON.stringify(Object.assign({}, ST, { schema_version: '1' })), JSON.stringify(Object.assign({}, ST, { samples: {} })),
    JSON.stringify(Object.assign({}, ST, { problem: { code: 'boom', since_utc: '2026-12-01T22:00:00+00:00' } })),
    JSON.stringify(Object.assign({}, ST, { problem: 'http' }))].forEach((t) => assert.equal(W.platzWx(t, NOW_ST), null, t.slice(0, 60)));
  [null, undefined, 42].forEach((t) => assert.equal(W.platzWx(t, NOW_ST), null, String(t)));
  // leer (so lag die Startdatei im Repo, bevor der Job sie zum ersten Mal schrieb; Kopie als Fixture, weil der Job
  // data/station.json laufend überschreibt): keine Meldung, kein Problem
  const start = fs.readFileSync(path.join(__dirname, 'fixtures', 'seite', 'station_start.json'), 'utf8');
  assert.deepEqual(W.platzWx(start, NOW_ST), { samples: [], problem: false, ageMin: null });
  assert.ok(!start.includes('\r') && start.charCodeAt(0) === 0x7b, 'Startdatei mit LF, ohne BOM');
  // Problem des Abrufs: nur als Wahrheitswert übernommen
  assert.equal(W.platzWx(JSON.stringify(Object.assign({}, ST, { problem: { code: 'http', since_utc: '2026-12-01T22:00:00+00:00' } })), NOW_ST).problem, true);
  // Zeit in der Zukunft: mehr als 5 min macht die Datei unbrauchbar
  assert.equal(W.platzWx(ST_TXT, T_ST - 6 * MIN), null);
  assert.equal(W.platzWx(ST_TXT, T_ST - 4 * MIN).ageMin, -4);
  // eine unbrauchbare Meldung macht die ganze Datei unbrauchbar (keine Lücke im Fenster)
  const one = (over) => stationTxt(T_ST, [{}, Object.assign({ min: 5 }, over)]);
  [{ wind_kt: '1.0' }, { wind_kt: null }, { wind_kt: -1 }, { wind_kt: 100.5 }, { dir_deg: 361 }, { dir_deg: '25' },
    { temp_c: 51 }, { qfe_hpa: 1051 }, { hum_pct: 0 }, { gust_kt: 'NaN' }, { qfe_hpa: [996.6] }].forEach((o) => assert.equal(W.platzWx(one(o), NOW_ST), null, JSON.stringify(o)));
  const bad = JSON.parse(ST_TXT);
  bad.samples[0].t_utc = '2026-12-01 22:08:21';
  assert.equal(W.platzWx(JSON.stringify(bad), NOW_ST), null, 'Zeit ohne Zone');
  // fehlende Werte ausser Wind sind erlaubt, Richtung 360 ist Nord (0)
  const ok = W.platzWx(stationTxt(T_ST, [{ temp_c: null, dew_c: null, qfe_hpa: null, gust_kt: null, dir_deg: 360, dir10_deg: null }]), NOW_ST);
  assert.deepEqual(ok.samples[0], { t: T_ST, windKt: 1, windDir: 0, windDir10: null, gustKt: null, tempC: null, dewC: null, humPct: 81, qfe: null });
  // jüngste zuerst, auch wenn die Datei anders sortiert ist
  const rev = W.platzWx(stationTxt(T_ST, [{ min: 10 }, { min: 0 }, { min: 5 }]), NOW_ST);
  assert.deepEqual(rev.samples.map((s) => (T_ST - s.t) / MIN), [0, 5, 10]);
});

test('EDTR_WX Platzstation: Momentanwert, höchste Böe des Fensters (12 min), 10-min-Richtung, Meldungen; QNH aus dem Platzdruck, Regen aus Möhlin', () => {
  const { wx } = platzPage(stationTxt(T_P, ST_LIST));
  assert.ok(Math.abs(QNH_996 - 1030.48) < 0.005 && Math.abs(W.qnhFromQfe(996.6) - QNH_996) < 1e-9, String(QNH_996));
  assert.deepEqual(wx, {
    src: 'platz', srcLabel: 'Wetterstation am Platz', time: T_P, ageMin: 2, stale: false,
    windKt: 6, windDir: 70, gustKt: 11, windDir10: 65,
    windSamples: [{ time: T_P, windKt: 6, windDir: 70 }, { time: T_P - 5 * MIN, windKt: 5, windDir: 55 }, { time: T_P - 10 * MIN, windKt: 7, windDir: 80 }],
    tempC: 5, dewC: 2, humPct: 81, qnhHpa: W.qnhFromQfe(996.6), qfeHpa: 996.6, rainMmH: 0, rain1hMm: 0,
    rainSrc: 'moe', qnhSrc: 'platz', qnhCheck: 'ok', qnhTime: T_P
  });
  numOrNull(wx, 'platz');
  // Alter: 19 min Platz, 20 min noch Platz, 21 min Rückfall auf Möhlin
  assert.deepEqual(['src', 'stale'].map((k) => platzPage(stationTxt(NOW - 19 * MIN, ST_LIST)).wx[k]), ['platz', false]);
  assert.deepEqual(['src', 'stale', 'ageMin'].map((k) => platzPage(stationTxt(NOW - 20 * MIN, ST_LIST)).wx[k]), ['platz', false, 20]);
  const alt = platzPage(stationTxt(NOW - 21 * MIN, ST_LIST)).wx;
  assert.deepEqual([alt.src, alt.windKt, alt.windSamples, alt.windDir10, alt.qnhSrc, alt.rainSrc], ['moe', 6.1 / 1.852, null, null, 'moe', 'moe']);
  // die Schnittstelle selbst: stale für die Platzstation über 20 min (Möhlin ab 45 min)
  const pub = (min) => W.wxPublic(Object.assign(W.wxEmpty('platz'), { zeit: new Date(NOW - min * MIN), alterMin: min, windKt: 3, tempC: 5 }));
  assert.deepEqual([pub(20).stale, pub(20.5).stale, pub(25).stale], [false, true, true]);
  // ohne Möhlin: QNH ungeprüft, kein Regen (nie aus Basel)
  const ohneMoe = platzPage(stationTxt(T_P, ST_LIST), '', VQ_CSV.split('\n').filter((l) => !l.startsWith('MOE;')).join('\n')).wx;
  assert.deepEqual([ohneMoe.src, ohneMoe.qnhSrc, ohneMoe.qnhCheck, ohneMoe.rainSrc, ohneMoe.rainMmH, ohneMoe.rain1hMm], ['platz', 'platz', 'ungeprueft', null, null, null]);
  // Regen in Möhlin: Rate und Stundensumme von dort, Quelle «moe»
  let moe = MOE_CSV;
  ['18:30', '18:40', '18:50', '19:00', '19:10', '19:20'].forEach((z, i) => { moe = edit(moe, 'MOE', '01.12.2026 ' + z, { rre150z0: String([0.1, 0, 0.3, 0.2, 0, 0.4][i]) }); });
  const nass = platzPage(stationTxt(T_P, ST_LIST), moe, ohneZeilen(VQ_CSV, /^MOE;/)).wx;
  assert.deepEqual([nass.src, nass.rainMmH, nass.rain1hMm, nass.rainSrc], ['platz', 0.4 * 6, 1, 'moe']);
  // jüngste Meldung ohne Temperatur: zählt nicht (Möhlin)
  assert.equal(platzPage(stationTxt(T_P, [{ temp_c: null }])).wx.src, 'moe');
});

test('QNH: 996,6 hPa am Platz -> 1030,48; Abweichung bis 2,0 hPa Platz, darüber Möhlin mit Hinweis; ohne Möhlin ungeprüft; ohne Platzdruck Möhlin', () => {
  const pl = (qfe) => W.platzWx(stationTxt(T_P, [{ qfe_hpa: qfe }]), NOW);
  const moe = (qnh, alter) => Object.assign(W.wxEmpty('moe'), { qnh, qfe: 988.3, qnhAlterMin: alter === undefined ? 5 : alter, windKt: 3 });
  // 1030,48 − 1028,58 = 1,90 -> Platz; 1030,48 − 1028,38 = 2,10 -> Möhlin
  let o = W.platzObj(pl(996.6), moe(1028.58));
  assert.deepEqual([o.qnhSrc, o.qnhCheck, o.qnh, o.qfe], ['platz', 'ok', QNH_996, 996.6]);
  o = W.platzObj(pl(996.6), moe(1028.38));
  assert.deepEqual([o.qnhSrc, o.qnhCheck, o.qnh, o.qfe], ['moe', 'abweichung', 1028.38, 988.3]);
  assert.ok(Math.abs(o.qnhDiff - 2.1027) < 1e-3);
  o = W.platzObj(pl(996.6), moe(1032.58));
  assert.deepEqual([o.qnhSrc, o.qnhCheck], ['moe', 'abweichung'], 'Betrag der Abweichung (Platz tiefer)');
  o = W.platzObj(pl(996.6), moe(1032.38));
  assert.deepEqual([o.qnhSrc, o.qnhCheck], ['platz', 'ok']);
  // Möhlin älter als 45 min: kein Vergleichswert
  o = W.platzObj(pl(996.6), moe(1020, 46));
  assert.deepEqual([o.qnhSrc, o.qnhCheck, o.qnh], ['platz', 'ungeprueft', QNH_996]);
  o = W.platzObj(pl(996.6), null);
  assert.deepEqual([o.qnhSrc, o.qnhCheck], ['platz', 'ungeprueft']);
  // ohne Platzdruck: Möhlin (ungeprüft heisst hier: kein Prüffall); ohne beides kein QNH (Rechner: «Messwert fehlt»)
  o = W.platzObj(pl(null), moe(1029.5));
  assert.deepEqual([o.qnhSrc, o.qnhCheck, o.qnh], ['moe', null, 1029.5]);
  o = W.platzObj(pl(null), null);
  assert.deepEqual([o.qnhSrc, o.qnhCheck, o.qnh, W.wxPublic(o).qnhHpa], [null, null, null, null]);
  // Anzeige der QNH-Kachel: ganze hPa, Herkunft, Tendenz aus Möhlin beschriftet
  const tile = (stTxt, moeTxt, smnTxt) => /QNH<\/div><div class="wx-stat-value">([^<]*)<\/div><div class="wx-stat-sub"[^>]*>(.*?)<\/div><\/div>/.exec(platzPage(stTxt, moeTxt, smnTxt).h).slice(1);
  assert.deepEqual(tile(stationTxt(T_P, ST_LIST)), ['1030&nbsp;hPa', '<span style="white-space: nowrap;">Platzstation</span> <span style="white-space: nowrap;">(996,6&nbsp;hPa am Platz)</span>' +
    '<br><span style="white-space: nowrap;">Möhlin: steigt ↑</span><br><span style="white-space: nowrap;">+1,0&nbsp;hPa in 3&nbsp;h</span>']);
  // 998,0 hPa -> 1031,92, Möhlin 1029,5: 2,4 hPa daneben -> QNH aus Möhlin
  assert.deepEqual(tile(stationTxt(T_P, [{ qfe_hpa: 998 }])), ['1029&nbsp;hPa', '<span style="white-space: nowrap;">QNH aus Möhlin –</span> <span style="white-space: nowrap;">Platzstation weicht</span> ' +
    '<span style="white-space: nowrap;">2,4&nbsp;hPa ab</span><br><span style="white-space: nowrap;">Möhlin: steigt ↑</span><br><span style="white-space: nowrap;">+1,0&nbsp;hPa in 3&nbsp;h</span>']);
  assert.deepEqual(tile(stationTxt(T_P, ST_LIST), '', ohneZeilen(VQ_CSV, /^MOE;/)), ['1030&nbsp;hPa',
    '<span style="white-space: nowrap;">Platzstation</span> <span style="white-space: nowrap;">(996,6&nbsp;hPa am Platz)</span><br><span style="white-space: nowrap;">ohne Vergleichswert</span>']);
  assert.deepEqual(tile(stationTxt(T_P, [{ qfe_hpa: null }]))[1].split('<br>')[0], '<span style="white-space: nowrap;">QNH aus Möhlin</span>');
});

test('QNH-Messzeit qnhTime (Befund N3): Platz-QNH = jüngste Meldung, QNH aus Möhlin = dessen Zeile; der Rechner rechnet damit nur bis 45 min', () => {
  // Platz-QNH (geprüft oder ohne Vergleich): Zeit der jüngsten Meldung
  assert.equal(platzPage(stationTxt(T_P, ST_LIST)).wx.qnhTime, T_P);
  const ohneMoe = platzPage(stationTxt(T_P, ST_LIST), '', ohneZeilen(VQ_CSV, /^MOE;/)).wx;
  assert.deepEqual([ohneMoe.qnhSrc, ohneMoe.qnhCheck, ohneMoe.qnhTime], ['platz', 'ungeprueft', T_P]);
  // 998,0 hPa am Platz (2,4 hPa neben Möhlin) bzw. ohne Platzdruck: QNH aus Möhlin mit der Zeit seiner Zeile (19:20 UTC)
  const dev = platzPage(stationTxt(T_P, [{ qfe_hpa: 998 }])).wx;
  assert.deepEqual([dev.qnhSrc, dev.qnhCheck, dev.qnhHpa, dev.qnhTime], ['moe', 'abweichung', 1029.5, T1920]);
  const noQfe = platzPage(stationTxt(T_P, [{ qfe_hpa: null }])).wx;
  assert.deepEqual([noQfe.qnhSrc, noQfe.qnhTime], ['moe', T1920]);
  // ohne jeden QNH: null; Möhlin als Quelle: Zeit der QNH-Zeile, auch wenn sie älter ist als der Wind
  const keiner = platzPage(stationTxt(T_P, [{ qfe_hpa: null }]), '', ohneZeilen(VQ_CSV, /^MOE;/)).wx;
  assert.deepEqual([keiner.src, keiner.qnhHpa, keiner.qnhSrc, keiner.qnhTime], ['platz', null, null, null]);
  let moe2 = MOE_CSV;
  ['19:00', '19:10', '19:20'].forEach((z) => { moe2 = edit(moe2, 'MOE', '01.12.2026 ' + z, { pp0qnhs0: '' }); });
  assert.equal(wxFrom(moe2, edit(VQ_CSV, 'MOE', null, { pp0qnhs0: '-' }), NOW).qnhTime, T1920 - 30 * MIN);
  // Ende zu Ende mit dem Rechner (perf/perf-ui.js): QNH aus Möhlin (Zeile 19:20 UTC) beim Laden 44 min alt, Meldung am
  // Platz 1 min alt; der Rechner rechnet bis 45 min und danach nicht mehr, obwohl die Meldung am Platz frisch ist
  const UI = require(path.join(ROOT, 'perf', 'perf-ui.js'));
  const rd = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
  const ctx = { dataState: 'ready', list: UI.parseIndex(rd('perf/aircraft/index.json')).list, aircraft: rd('perf/aircraft/p2008.json'),
    airfield: rd('perf/airfields/edtr.json') };
  const load = T1920 + 44 * MIN;
  const wx = platzPage(stationTxt(load - MIN, [{ qfe_hpa: 998 }]), MOE_CSV, VQ_CSV, load).wx;
  assert.deepEqual([wx.src, wx.qnhSrc, wx.qnhTime, wx.stale], ['platz', 'moe', T1920, false]);
  const card = (now) => UI.renderParts(Object.assign({ wx, nowMs: now }, ctx));
  const a = card(load);
  assert.equal(a.kind, 'result');
  assert.ok(a.body.includes('QNH 1029,5&nbsp;hPa (Möhlin) · Wind'), a.body.slice(0, 700));
  assert.equal(card(T1920 + 45 * MIN).kind, 'result');
  const c = card(T1920 + 45 * MIN + 1000);
  assert.equal(c.kind, 'no-wx');
  assert.ok(c.body.includes('Messwert fehlt (QNH) – keine Berechnung.'), c.body.slice(0, 700));
  // Platz-QNH ohne Möhlin: Zusatz «(ohne Vergleichswert)» in der Messwertzeile des Rechners
  const solo = platzPage(stationTxt(T_P, ST_LIST), '', ohneZeilen(VQ_CSV, /^MOE;/)).wx;
  assert.ok(UI.renderParts(Object.assign({ wx: solo, nowMs: NOW }, ctx)).body.includes('&nbsp;hPa (ohne Vergleichswert) · Wind'));
});

test('Anzeige Platzstation: Kopfzeile, Wind-, Böen-, QNH- und Regenkachel, Wolkenbasis ab 282 m, Diagramm, Quellenzeile; kein «10-min-Mittel»; 320 px', () => {
  let moe = MOE_CSV;
  moe = edit(moe, 'MOE', '01.12.2026 19:20', { rre150z0: '0.3' });
  const { h, p } = platzPage(stationTxt(T_P, ST_LIST), moe, ohneZeilen(VQ_CSV, /^MOE;/), NOW, true);
  assert.ok(h.startsWith('<div class="wx-subheader"><span class="wx-subheader-text"><strong><a href="https://www.lsg-suedwest.de/index.php/webcam" target="_blank" rel="noopener">' +
    'Wetterstation am Platz (LSG Südwest):</a></strong><span class="wx-date"> 01.12.2026, 20:23</span></span><span style="color:var(--text-muted);">' +
    '<span style="white-space:nowrap;">Momentanwerte</span> · <span style="white-space:nowrap;">Abruf alle 5&nbsp;min</span></span></div><div class="wx-layout">'), h.slice(0, 700));
  // Wind-Kachel: Momentanwert, Richtung, 10-min-Richtung
  assert.ok(h.includes('<div class="wx-stat-label">Wind</div><div class="wx-stat-value"><span style="color:var(--accent); white-space: nowrap;">6&nbsp;kt</span></div>' +
    '<div class="wx-stat-sub" style="margin-top: 6px;"><span style="white-space: nowrap;">aus 070°</span><br><span style="white-space: nowrap;">Momentanwert</span>' +
    '<br><span style="white-space: nowrap;">10-min-Richtung 065°</span></div>'), h);
  // Böen-Kachel: höchste der drei Meldungen im Fenster (11 kt, nicht 20 kt ausserhalb)
  assert.ok(h.includes('<div class="wx-stat-label">Böe</div><div class="wx-stat-value" style="color:var(--accent); white-space: nowrap;">11&nbsp;kt</div>' +
    '<div class="wx-stat-sub" style="margin-top: 4px;"><span style="white-space: nowrap;">höchste von 3</span> <span style="white-space: nowrap;">Abrufen (10&nbsp;min)</span></div>'), h);
  const one = platzPage(stationTxt(T_P, [{ gust_kt: 9 }])).h;
  assert.ok(one.includes('<span style="white-space: nowrap;">aus 1 Abruf (10&nbsp;min)</span>'), 'eine Meldung');
  // Regen aus Möhlin, Wolkenbasis 282 m + 3,0 × 122 m = 648 m = 2.126 ft -> 2.100 ft MSL, 366 m = 1.201 ft über Platz
  assert.ok(h.includes('<div class="wx-stat-label">Regen Möhlin (10&nbsp;min)</div>') && h.includes('0,3&nbsp;mm'), 'Regenkachel');
  assert.ok(h.includes('>2.100&nbsp;ft</div><div class="wx-stat-sub" style="white-space:nowrap;">MSL<br>≈&nbsp;1.200&nbsp;ft über Platz</div>'), 'Wolkenbasis');
  // Diagramm: Pfeil aus dem Momentanwert (070°, 6 kt), Böe quer aus der höchsten Böe, Hinweis ohne «Mittel»
  assert.ok(h.includes('">070°</text>') && h.includes('>6 kt</text>') && h.includes('Böen quer:'), 'Diagramm');
  assert.ok(h.includes('<div class="rwy-note" style="max-width:180px; margin:6px auto 0; font-size:0.72rem; line-height:1.35; color:var(--text-muted); text-align:center;">' +
    'Wind am Platz, Momentanwert 20:23 Uhr · 10-min-Richtung 065°</div>'), h);
  assert.ok(h.endsWith('<div class="wx-updated">Quelle: <a href="https://www.lsg-suedwest.de/index.php/webcam" target="_blank" rel="noopener" style="color:var(--accent);text-decoration:none;">' +
    'Wetterstation der LSG Südwest am Platz&nbsp;↗</a> (über die öffentliche Freigabe bei ecowitt.net, Abruf alle 5&nbsp;min) · Regen und QNH-Vergleich: ' +
    '<a href="' + 'https://www.meteoschweiz.admin.ch/service-und-publikationen/applikationen/messwerte-und-messnetze.html#param=messnetz-automatisch&amp;station=' +
    'MOE" target="_blank" rel="noopener" style="color:var(--accent);text-decoration:none;">MeteoSchweiz</a>, Station Möhlin (1.125&nbsp;ft), 9,8&nbsp;km östlich</div>'), h.slice(-700));
  // keine Reste der Möhlin-Texte bei Quelle Platz
  ['10-min-Mittel', 'Böenspitze', 'Zehnminutenwerte', 'am Platz kann er abweichen', 'wx-platz-note'].forEach((x) => assert.ok(!h.includes(x), x));
  assert.equal(p.calls.length, 1, 'Rechner einmal informiert');
  // 320 px: kein Teil ohne Umbruch länger als 25 Zeichen (Texte der Platzstation sind in kurze Teile zerlegt)
  const nowrap = (html) => [...html.matchAll(/<span style="white-space: ?nowrap;">([^<]*)<\/span>/g)].map((m) => m[1].replace(/&nbsp;/g, ' '));
  [h, platzPage(stationTxt(T_P, [{ qfe_hpa: 998 }])).h, platzPage(stationTxt(NOW - 14 * MIN, ST_LIST)).h].forEach((x) => {
    const parts = nowrap(x);
    assert.ok(parts.length > 8 && parts.every((t) => t.length <= 25), parts.join(' | '));
  });
  // ab 12 min: gelber Rand und «⚠ letzte Meldung vor 14 min»
  const spaet = platzPage(stationTxt(NOW - 14 * MIN, ST_LIST)).h;
  assert.ok(spaet.startsWith('<div class="wx-subheader" style="border-color:#f59e0b;">') && spaet.includes('<span style="color:#f59e0b;font-weight:600;">' +
    '<span style="white-space:nowrap;">⚠ letzte Meldung</span> <span style="white-space:nowrap;">vor 14&nbsp;min</span></span></div>'), spaet.slice(0, 600));
  assert.ok(!platzPage(stationTxt(NOW - 11 * MIN, ST_LIST)).h.includes('⚠ letzte Meldung'), 'unter 12 min ohne Hinweis');
});

test('Ampel Platzstation: «Böen 11 kt (Platz)», Detail zu den Abrufen, ab 12 min nie grün; Regen-Chip aus Möhlin; Fussnote', () => {
  function chips(stTxt, moeTxt) {
    const p = page(false);
    // mit eigener Stationsdatei von Möhlin ohne die Möhlin-Zeile aus VQHA80 (sonst zählt deren jüngerer Regenwert)
    p.fns.wxApply({ innerHTML: '' }, moeTxt || MOE_CSV, moeTxt ? ohneZeilen(VQ_CSV, /^MOE;/) : VQ_CSV, NOW, stTxt);
    return p.fns.brfData();
  }
  let d = chips(stationTxt(T_P, ST_LIST));
  assert.deepEqual([d[0].chip, d[0].color, d[0].title], ['Böen 11 kt (Platz)', GREEN, 'Wind / Böen']);
  assert.equal(d[0].value, '11 kt höchste Böe · Meldung 20:23 Uhr · gemessen am Platz');
  assert.ok(d[0].text.startsWith('Höchster Böenwert der letzten Abrufe der Wetterstation der LSG Südwest am Platz. Abgerufen wird alle 5&nbsp;Minuten; ' +
    'eine Böe zwischen zwei Abrufen kann fehlen. Ist die letzte Meldung 12&nbsp;Minuten oder älter, zeigt die Ampel nie Grün.'), d[0].text);
  assert.ok(d[0].text.endsWith('Quelle: Wetterstation der LSG Südwest (über ecowitt.net).'));
  assert.ok(!/10-min-Mittel|Böenspitze/.test(d[0].value + d[0].text));
  assert.deepEqual([chips(stationTxt(NOW - 11 * MIN, ST_LIST))[0].color, chips(stationTxt(NOW - 12 * MIN, ST_LIST))[0].color], [GREEN, '#64748b']);
  assert.ok(chips(stationTxt(NOW - 12 * MIN, ST_LIST))[0].value.includes('Meldung 20:13 Uhr (vor 12&nbsp;min)'));
  assert.deepEqual([chips(stationTxt(T_P, [{ gust_kt: 16 }]))[0].color, chips(stationTxt(T_P, [{ gust_kt: 25 }]))[0].color], [YELLOW, RED]);
  d = chips(stationTxt(T_P, [{ wind_kt: 3, gust_kt: null }]));
  assert.deepEqual([d[0].chip, d[0].value], ['Wind 3 kt (Platz)', '3 kt Momentanwert · Meldung 20:23 Uhr · gemessen am Platz']);
  // Regen-Chip: Station aus rainSrc (Möhlin), nicht aus der Hauptquelle
  d = chips(stationTxt(T_P, ST_LIST), edit(MOE_CSV, 'MOE', '01.12.2026 19:20', { rre150z0: '0.3' }));
  assert.deepEqual(d.map((x) => x.chip), ['Böen 11 kt (Platz)', 'Regen in Möhlin']);
  assert.ok(d[1].value.startsWith('0,3 mm in 10&nbsp;min (bis 20:20 Uhr) · gemessen in Möhlin, 10&nbsp;km östlich') && d[1].text.includes('MeteoSchweiz-Station Möhlin'));
  // Fussnote und kein Platz-Text ohne Platzstation
  assert.ok(SRC.includes('<strong>Quellen &amp; Genauigkeit:</strong> Böen stammen von der Wetterstation der LSG Südwest am Platz (Momentanwerte im 5-Minuten-Raster), ' +
    'ersatzweise von MeteoSchweiz Möhlin, 10&nbsp;km östlich; der Niederschlag immer aus Möhlin.'));
  assert.equal(chips(stationTxt(NOW - 25 * MIN, ST_LIST))[0].chip, 'Böen 5 kt (Möhlin)', 'Rückfall: Ampel wie bisher');
});

test('Rückfall auf Möhlin: Kopfzeile wörtlich wie bisher, darunter die Zeile zur Platzstation (nur feste Texte); Basel; ohne Station', () => {
  const nurMoe = platzPage(undefined).h;                       // vier Argumente: Anzeige wie vor der Platzstation
  assert.ok(!nurMoe.includes('wx-platz-note'));
  const fall = (stTxt, moeTxt, smnTxt) => platzPage(stTxt, moeTxt, smnTxt).h;
  const ALT = 'Platzstation ohne aktuelle Meldung (letzte: 20:04 Uhr) – Ersatz Möhlin. Der Abruf läuft von 05:00 bis 22:00 Uhr.';
  let h = fall(stationTxt(NOW - 21 * MIN, ST_LIST));
  assert.ok(h.includes(NOTE(ALT)), h.slice(0, 900));
  assert.equal(h.replace(NOTE(ALT), ''), nurMoe, 'Möhlin-Anzeige sonst unverändert');
  // die jüngste Meldung vom Vorabend: «gestern»; nie eine Meldung (Startdatei): ohne Klammer
  const gestern = Date.UTC(2026, 10, 30, 20, 55);
  assert.ok(fall(stationTxt(gestern, ST_LIST)).includes(NOTE('Platzstation ohne aktuelle Meldung (letzte: gestern 21:55 Uhr) – Ersatz Möhlin. Der Abruf läuft von 05:00 bis 22:00 Uhr.')));
  const start = fs.readFileSync(path.join(__dirname, 'fixtures', 'seite', 'station_start.json'), 'utf8');
  assert.ok(fall(start).includes(NOTE('Platzstation ohne aktuelle Meldung – Ersatz Möhlin. Der Abruf läuft von 05:00 bis 22:00 Uhr.')));
  // Problem des Abrufs, unlesbare Datei, Abruf gescheitert (''), jüngste Meldung ohne Temperatur: «nicht lesbar»
  const LESBAR = NOTE('Platzstation zurzeit nicht lesbar – Ersatz Möhlin.');
  [stationTxt(NOW - 25 * MIN, ST_LIST, { code: 'http', since_utc: isoZ(NOW - 20 * MIN) }), '', '{kaputt', 'null',
    stationTxt(T_P, [{ temp_c: null }]), stationTxt(T_P, ST_LIST, { code: '<b>x</b>', since_utc: isoZ(NOW) })].forEach((t) => {
    const x = fall(t);
    assert.ok(x.includes(LESBAR) && x.replace(LESBAR, '') === nurMoe, t.slice(0, 80));
  });
  // Problem gesetzt, aber eine frische Meldung: Platzstation gilt
  assert.equal(platzPage(stationTxt(T_P, ST_LIST, { code: 'unit', since_utc: isoZ(NOW - 3 * MIN) })).wx.src, 'platz');
  // Basel als Ersatz; gar keine Quelle
  const vqOhne = ohneZeilen(VQ_CSV, /^MOE;/);
  assert.ok(fall(stationTxt(NOW - 21 * MIN, ST_LIST), '', vqOhne).includes(NOTE('Platzstation ohne aktuelle Meldung (letzte: 20:04 Uhr) – Ersatz Basel/Binningen. Der Abruf läuft von 05:00 bis 22:00 Uhr.')));
  h = fall('', '', '');
  assert.ok(h.includes(NOTE('Platzstation zurzeit nicht lesbar.')) && h.includes('<strong>Messwerte</strong> · keine aktuellen Daten'), h.slice(0, 600));
  // nie Zeichenketten aus der Datei: Name, Quelle und fremde Felder mit HTML erscheinen nirgends
  const fremd = JSON.parse(stationTxt(T_P, ST_LIST));
  Object.assign(fremd, { name: '<script>alert(1)</script>', source: '<img src=x onerror=alert(2)>', utc_offset: '<b>' });
  fremd.samples[0].extra = '<svg onload=alert(3)>';
  const xh = platzPage(JSON.stringify(fremd), MOE_CSV, VQ_CSV, NOW, true);
  assert.equal(xh.wx.src, 'platz');
  ['<script', '<img', '<svg onload', 'alert(', 'onerror'].forEach((bad) => assert.ok(!xh.h.includes(bad), bad));
  assert.ok(!JSON.stringify(xh.wx).includes('<'), 'nichts davon in der Schnittstelle');
  // die Platzstation erscheint auch im Rückfall nur als fester Link, nicht mit Werten
  assert.ok(!fall(stationTxt(NOW - 21 * MIN, ST_LIST)).includes('Momentanwert'));
});

test('pickWx: Platz vor Möhlin vor Basel; Platz ohne Wind oder Temperatur oder zu alt zählt nicht', () => {
  const pl = (min, over) => W.platzWx(stationTxt(NOW - min * MIN, [Object.assign({}, over)]), NOW);
  const moe = W.smnWx(W.smnRows(MOE_CSV, 'MOE'), NOW, 'moe');
  const bas = W.smnWx(W.smnRows(VQ_CSV, 'BAS'), NOW, 'bas');
  assert.deepEqual([W.pickWx(pl(2), moe, bas).quelle, W.pickWx(pl(2), null, null).quelle, W.pickWx(pl(21), moe, bas).quelle,
    W.pickWx(pl(21), null, bas).quelle, W.pickWx(null, moe, bas).quelle, W.pickWx(undefined, null, null).quelle,
    W.pickWx(pl(2, { temp_c: null }), moe, bas).quelle, W.pickWx(W.platzWx(stationTxt(NOW, []), NOW), null, bas).quelle],
  ['platz', 'platz', 'moe', 'bas', 'moe', null, 'moe', 'bas']);
  // ohne Möhlin-Wind, aber mit Möhlin-Temperatur: Basel mit Wind wie bisher
  const moeOhneWind = Object.assign(W.wxEmpty('moe'), { tempC: 4.6 });
  assert.equal(W.pickWx(null, moeOhneWind, bas).quelle, 'bas');
  // platzHinweis: undefined -> keine Zeile; null -> nicht lesbar; alt -> letzte Meldung
  assert.equal(W.platzHinweis(undefined, NOW), null);
  assert.deepEqual(W.platzHinweis(null, NOW), { fehler: true, letzte: null });
  assert.deepEqual(W.platzHinweis(pl(21), NOW), { fehler: false, letzte: '20:04' });
});

test('Seitentakt: Messwerte alle 5 min (eigenes Intervall), Stationsdatei mit ?t= und no-store; Rauchtest mit der Platzstation', async () => {
  assert.ok(SRC.includes("    setInterval(function () { if (!document.hidden) loadWetter(); }, 300000);"));
  const zehn = /setInterval\(function\(\) \{\n      if\(document\.hidden\) return;\n([\s\S]*?)\}, 600000\);/.exec(SRC);
  assert.ok(zehn && !zehn[1].includes('loadWetter') && zehn[1].includes('loadOpenMeteo();') && zehn[1].includes('loadAi();'), zehn && zehn[1]);
  // seit Paket 1 (08.12.2026) über p1Quelle (letzter guter Stand) und mit dem Zeitlimit der eigenen Dateien (P1.ms, 15 s);
  // gültig ist nur ein JSON-Objekt (Verhalten in tests/paket1-seite.test.js)
  assert.ok(SRC.includes("var pSt = p1Quelle('station', fetchText(STATION_URL + '?t=' + Date.now(), P1.ms), stationGueltig);"));
  assert.ok(SRC.includes("fetch(url, { cache: 'no-store' })"));
  const rejections = [];
  const onRej = (e) => rejections.push(e);
  process.on('unhandledRejection', onRej);
  try {
    const s = smoke({ station: stationTxt(T_P, ST_LIST) });
    await settle();
    assert.deepEqual(s.errors, []);
    assert.equal(s.window.EDTR_WX.src, 'platz');
    assert.deepEqual(s.perfCalls, [s.window.EDTR_WX]);
    assert.ok(s.fetched.some((u) => /^data\/station\.json\?t=\d+$/.test(u)), s.fetched.join('\n'));
    assert.ok(s.els['wx-content'].innerHTML.includes('Wetterstation am Platz (LSG Südwest):'));
    // Nachbesserung Paket 1 (08.12.2026): wieder der Wind-Chip mit Zusatz wie vor Paket 1, keine «Jetzt»-Zeile
    assert.ok(s.els['briefing-bar'].innerHTML.includes('Böen 11 kt (Platz)'), s.els['briefing-bar'].innerHTML);
    assert.equal(jetztText(s.els['briefing-bar'].innerHTML), '', 'keine «Jetzt»-Zeile');
    // Datei fehlt (HTTP 404): Möhlin mit «nicht lesbar»
    const n = smoke({ station: null });
    await settle();
    assert.deepEqual([n.errors, n.window.EDTR_WX.src], [[], 'moe']);
    assert.ok(n.els['wx-content'].innerHTML.includes(NOTE('Platzstation zurzeit nicht lesbar – Ersatz Möhlin.')));
    assert.equal(rejections.length, 0, rejections.map(String).join('\n'));
  } finally {
    process.removeListener('unhandledRejection', onRej);
  }
});

/* ── METAR und TAF ── */
const MT_MAKE = new Function(AI_BASE + AGE_FN + METAR_BLOCK +
  '\nreturn { metarTafHtml: metarTafHtml, tafLines: tafLines, isoUtcMs: isoUtcMs, parsRawMetar: parsRawMetar,' +
  ' metarFlightCat: metarFlightCat, metarCeilUnknown: metarCeilUnknown, LFSB_LAGE: LFSB_LAGE };');
const MT = MT_MAKE();
const OBS = Date.parse(METAR_TAF.metar.obs_utc);          // 01.12.2026 19:30 UTC = 20:30 Uhr in Herten
const ISSUE = Date.parse(METAR_TAF.taf.issue_utc);        // 19:45 UTC
// Kopfzeilen der Karte: Attribute, HTML und reiner Text (Zeitangaben stehen in kurzen, einzeln nicht umbrechenden Teilen)
const head = (html) => [...html.matchAll(/<div class="wx-subheader"([^>]*)>(.*?)<\/div>/g)]
  .map((m) => ({ attr: m[1], text: m[2], plain: m[2].replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ') }));
const tafSpans = (html) => [...html.matchAll(/<span class="taf-line">(.*?)<\/span>/g)].map((m) => m[1]);

test('METAR/TAF: frisch – Kopf in Lokalzeit, Kacheln Flugregeln/Sicht/Wolken in ft über LFSB, Rohtext, TAF mit Umbruch', () => {
  const html = MT.metarTafHtml(METAR_TAF, OBS + 20 * MIN);
  const h = head(html);
  assert.equal(h.length, 2, html);
  assert.equal(h[0].attr, '');
  assert.equal(h[0].plain, 'METAR LFSB: 01.12.2026, 20:30 (Lokalzeit)vor 20 min');
  assert.ok(h[0].text.includes('>METAR LFSB:</a></strong> <span style="white-space:nowrap;">01.12.2026, 20:30</span> <span style="white-space:nowrap;">(Lokalzeit)</span></span>'), h[0].text);
  assert.ok(h[0].text.includes('>vor 20 min</span>'), h[0].text);
  assert.ok(html.includes('Flugregeln</div><div class="wx-stat-value" style="white-space: nowrap; color:#38bdf8;">MVFR</div>'), html);
  assert.ok(html.includes('Sicht</div><div class="wx-stat-value" style="white-space: nowrap;">7.000&nbsp;m</div>'), 'Sicht genau aus dem Rohtext');
  assert.ok(html.includes('>Bedeckt bei 2.400&nbsp;ft über LFSB</span>'), html);
  assert.ok(html.includes('<div class="metar-raw">METAR LFSB 011930Z AUTO 25002KT 7000 OVC024 04/04 Q1029 TEMPO 4000 BR BKN012</div>'));
  assert.equal(h[1].plain, 'TAF LFSB: ausgegeben 01.12. 20:45 · gültig bis 02.12. 19:00 (Lokalzeit)');
  // bei 320 px kein seitliches Hinauslaufen: kein Teil ohne Umbruch länger als 25 Zeichen, nichts in .wx-date
  const teile = [...html.matchAll(/<span style="white-space:nowrap;">([^<]*)<\/span>/g)].map((m) => m[1]);
  assert.ok(teile.length >= 5 && teile.every((t) => t.length <= 25), teile.join(' | '));
  assert.ok(!html.includes('wx-date'));
  assert.deepEqual(tafSpans(html), ['TAF AMD LFSB 011945Z 0119/0218 24003KT 7000 FEW010 BKN020', 'TEMPO 0121/0206 3000 BR FEW003 BKN010',
    'PROB30 TEMPO 0200/0203 0800 FG']);
  assert.ok(html.endsWith('<div class="wx-updated">Zeiten im Rohtext in UTC · Quelle: aviationweather.gov</div>'), html.slice(-200));
  assert.equal(MT.LFSB_LAGE, 'rund 17 km west-nordwestlich', '16,8 km, Kurs 282° (amtlicher ARP)');
  assert.equal((SRC.match(/rund 17 km/g) || []).length, 1, 'Entfernung nur an einer Stelle');
  assert.ok(SRC.includes('<span>METAR und TAF Basel-Mulhouse (LFSB)<span id="metar-lage"></span></span>'));
});

test('METAR-Alter: unter 90 min normal, ab 90 min gelb, ab 180 min nur Rohtext mit Warnung; unbekannte Zeit wie zu alt', () => {
  const at = (min, d) => MT.metarTafHtml(d || METAR_TAF, OBS + min * MIN);
  const metarHead = (html) => head(html)[0];
  let h = metarHead(at(89.9));
  assert.ok(h.attr === '' && !h.text.includes('⚠'), h.text);
  [90, 179.9].forEach((m) => {
    const html = at(m);
    const x = metarHead(html);
    assert.equal(x.attr, ' style="border-color:#f59e0b;"', String(m));
    assert.ok(x.text.includes('color:#f59e0b;font-weight:600;">⚠ METAR über 90&nbsp;min alt</span>'), x.text);
    assert.ok(html.includes('>Flugregeln<') && html.includes('<div class="metar-raw">METAR LFSB'), 'Kacheln noch da');
  });
  [180, 600].forEach((m) => {
    const html = at(m);
    const x = metarHead(html);
    assert.equal(x.attr, ' style="border-color:#f87171;"');
    assert.ok(x.text.includes('⚠ METAR über 180&nbsp;min alt'), x.text);
    assert.ok(!html.includes('Flugregeln') && !html.includes('Sicht<') && !html.includes('über LFSB'), 'keine Kacheln');
    assert.ok(html.includes('<div class="metar-raw">METAR LFSB 011930Z'), 'Rohtext bleibt');
  });
  // Zeit nur aus obs_utc (nie aus dem Rohtext geraten): fehlt sie, ist sie ohne Zone oder unlesbar, nur Rohtext mit Warnung
  [undefined, '2026-12-01T19:30:00', 'gestern', 1796153400].forEach((v) => {
    const o = clone(METAR_TAF);
    if (v === undefined) delete o.metar.obs_utc; else o.metar.obs_utc = v;
    const h = at(20, o);
    assert.ok(metarHead(h).text.includes('⚠ Beobachtungszeit unbekannt') && !h.includes('Flugregeln') && h.includes('<div class="metar-raw">METAR LFSB 011930Z'), String(v));
    assert.equal(metarHead(h).attr, ' style="border-color:#f87171;"');
  });
  let html = MT.metarTafHtml(METAR_TAF, OBS - 20 * MIN);
  assert.ok(metarHead(html).text.includes('⚠ Beobachtungszeit unplausibel') && !html.includes('Flugregeln'));
  assert.ok(!metarHead(MT.metarTafHtml(METAR_TAF, OBS - 10 * MIN)).text.includes('⚠'), 'bis 15 min Vorlauf der Uhr gilt noch');
});

test('METAR im Rückfall (tgftp): ohne dekodierte Felder liest parsRawMetar den Rohtext; CAVOK, NSC, CB, AUTO «///»', () => {
  const rueck = (raw) => ({ schema_version: 1, icao: 'LFSB', metar: { rawOb: raw, obs_utc: METAR_TAF.metar.obs_utc, source: 'tgftp.nws.noaa.gov' } });
  let html = MT.metarTafHtml(rueck('LFSB 011930Z AUTO 25002KT 7000 OVC024 04/04 Q1029 TEMPO 4000 BR BKN012'), OBS + 5 * MIN);
  assert.ok(html.includes('style="white-space: nowrap; color:#38bdf8;">MVFR<'), 'MVFR aus Sicht 7.000 m und Untergrenze 2.400 ft');
  assert.ok(html.includes('>7.000&nbsp;m<') && html.includes('>Bedeckt bei 2.400&nbsp;ft über LFSB<'));
  assert.ok(!html.includes('BKN012') || !html.includes('Stark bewölkt bei 1.200'), 'TEMPO-Wolken sind keine Beobachtung');
  assert.ok(html.includes('Quelle: tgftp.nws.noaa.gov') && html.includes('>TAF LFSB</a></strong></span><span style="white-space:nowrap;color:#f87171;font-weight:600;">nicht verfügbar</span>'), html);
  html = MT.metarTafHtml(rueck('LFSB 011930Z 24008KT CAVOK 12/03 Q1021 NOSIG'), OBS + 5 * MIN);
  assert.ok(html.includes('>VFR<') && html.includes('≥&nbsp;10&nbsp;km (CAVOK)') && html.includes('>CAVOK</span>'), html);
  html = MT.metarTafHtml(rueck('LFSB 011930Z 24008KT 9999 NSC 12/03 Q1021'), OBS + 5 * MIN);
  assert.ok(html.includes('>≥&nbsp;10&nbsp;km<') && html.includes('>Keine sig. Wolken</span>') && html.includes('>VFR<'), html);
  html = MT.metarTafHtml(rueck('LFSB 011930Z 27015G28KT 3000 TSRA FEW008 BKN012CB SCT030TCU BKN045/// 18/16 Q1008'), OBS + 5 * MIN);
  assert.ok(html.includes('>Leicht bewölkt bei 800&nbsp;ft über LFSB<') && html.includes('>Stark bewölkt bei 1.200&nbsp;ft über LFSB<') &&
    html.includes('>Aufgelockert bei 3.000&nbsp;ft über LFSB<') && html.includes('>Stark bewölkt bei 4.500&nbsp;ft über LFSB<'), html);
  assert.ok(html.includes('color:#ef4444;">IFR<'), 'Untergrenze 1.200 ft und 3.000 m: IFR');
  html = MT.metarTafHtml(rueck('LFSB 011930Z 00000KT 0150 FG VV001 02/02 Q1030'), OBS + 5 * MIN);
  assert.ok(html.includes('>LIFR<') && html.includes('>150&nbsp;m<') && html.includes('>Vertikalsicht bei 100&nbsp;ft über LFSB<'), html);
  // Sicht nicht gemeldet: nie «≥ 10 km» geraten
  html = MT.metarTafHtml(rueck('LFSB 011930Z AUTO 25002KT //// OVC024 04/04 Q1029'), OBS + 5 * MIN);
  assert.ok(html.includes('>nicht gemeldet<') && html.includes('>–<') && !html.includes('10&nbsp;km'), html);
  // dekodierte Felder: Sicht als Statute Miles nur ohne Sichtgruppe im Rohtext; «6+» heisst ≥ 10 km
  const dek = clone(METAR_TAF);
  dek.metar.rawOb = 'METAR LFSB 011930Z AUTO 25002KT OVC024 04/04 Q1029';
  dek.metar.visib = '6+';
  assert.ok(MT.metarTafHtml(dek, OBS).includes('>≥&nbsp;10&nbsp;km<'));
  dek.metar.visib = 1.86;
  assert.ok(MT.metarTafHtml(dek, OBS).includes('>3.000&nbsp;m<'));
  dek.metar.visib = '3';
  assert.ok(MT.metarTafHtml(dek, OBS).includes('>4.800&nbsp;m<'), 'Statute Miles auch als Text');
  // parsRawMetar: Rohtext mit «METAR » (API) und ohne (Rückfall tgftp) ergibt dieselben Werte
  const mitTyp = MT.parsRawMetar({ rawOb: 'METAR LFSB 011930Z VRB03G15KT 9999 FEW040 M02/M05 Q1031 TEMPO BKN010' });
  const ohneTyp = MT.parsRawMetar({ rawOb: 'LFSB 011930Z VRB03G15KT 9999 FEW040 M02/M05 Q1031 TEMPO BKN010' });
  assert.deepEqual(ohneTyp, { rawOb: 'LFSB 011930Z VRB03G15KT 9999 FEW040 M02/M05 Q1031 TEMPO BKN010', wdir: 0, wspd: 3, wgst: 15,
    temp: -2, dewp: -5, altim: 1031, clouds: [{ cover: 'FEW', base: 4000 }] });
  delete mitTyp.rawOb;
  delete ohneTyp.rawOb;
  assert.deepEqual(mitTyp, ohneTyp);
  // und dieselben Kacheln (nur der Rohtext unterscheidet sich)
  const kacheln = (raw) => MT.metarTafHtml(rueck(raw), OBS + 5 * MIN).split('<div class="metar-raw">')[0];
  ['LFSB 011930Z AUTO 25002KT 7000 OVC024 04/04 Q1029 TEMPO 4000 BR BKN012', 'LFSB 011930Z 24008KT CAVOK 12/03 Q1021 NOSIG',
    'LFSB 011930Z 00000KT 0150 FG VV001 02/02 Q1030'].forEach((raw) => {
    assert.equal(kacheln('METAR ' + raw), kacheln(raw), raw);
    assert.ok(kacheln(raw).includes('>Flugregeln<'), raw);
  });
});

test('Flugregeln: Grenzen LIFR/IFR/MVFR/VFR in Untergrenze und Sicht (Statute Miles auf 0,1 gerundet)', () => {
  const cat = (groups) => MT.metarFlightCat('LFSB 020350Z AUTO 24005KT ' + groups + ' 02/01 Q1030');
  // Untergrenze (tiefste BKN/OVC/VV-Schicht) bei guter Sicht: unter 500 ft LIFR, unter 1.000 ft IFR, bis 3.000 ft MVFR
  [['BKN004', 'LIFR'], ['BKN005', 'IFR'], ['OVC009', 'IFR'], ['BKN010', 'MVFR'], ['OVC030', 'MVFR'], ['BKN031', 'VFR'],
    ['VV004', 'LIFR'], ['VV005', 'IFR'], ['FEW004 SCT008', 'VFR'], ['SCT008 BKN025', 'MVFR'], ['BKN040 OVC007', 'IFR']].forEach(([g, c]) => {
    assert.equal(cat('9999 ' + g), c, g);
  });
  // Sicht ohne Untergrenze: 1.500 m = 0,9 SM LIFR, 1.600 m = 1,0 SM IFR, 4.700 m = 2,9 SM IFR, 4.800 m = 3,0 SM MVFR,
  // 8.000 m = 5,0 SM MVFR, 8.200 m = 5,1 SM VFR
  [['1500', 'LIFR'], ['1600', 'IFR'], ['4700', 'IFR'], ['4800', 'MVFR'], ['8000', 'MVFR'], ['8200', 'VFR'], ['9999', 'VFR']].forEach(([v, c]) => {
    assert.equal(cat(v + ' NSC'), c, v + ' m');
  });
  assert.equal(cat('CAVOK'), 'VFR');
  assert.equal(cat('//// OVC024'), '–', 'Sicht nicht gemeldet');
});

test('Flugregeln bei unbekannter Untergrenze (OVC///, //////, BKN///CB, VV///): nie VFR/MVFR, sondern «–»; IFR/LIFR bleiben; Wolken-Kachel «nicht gemeldet»', () => {
  const raw = (groups) => 'LFSB 020350Z AUTO 00000KT ' + groups + ' 02/02 Q1030';
  // Beispiel aus der Prüfung (vorher «VFR» grün)
  assert.equal(MT.metarFlightCat('LFSB 020350Z AUTO 00000KT 9999 OVC/// 02/02 Q1030'), '–');
  ['9999 OVC///', '9999 BKN///', '9999 //////', '9999 //////CB', '9999 BKN///CB', '9999 BKN///TCU', '9999 OVC///CB', '9999 VV///',
    '9999 ///015', '6000 OVC///', '9999 BKN040 OVC///', '9999 FEW020 //////'].forEach((g) => {
    assert.equal(MT.metarCeilUnknown(raw(g)), true, g);
    assert.equal(MT.metarFlightCat(raw(g)), '–', g);
  });
  // schlechtere Stufe aus Sicht oder bekannter Schicht bleibt
  [['3000 BR OVC///', 'IFR'], ['1200 FG VV///', 'LIFR'], ['9999 BKN008 OVC///', 'IFR'], ['9999 OVC003 //////', 'LIFR']].forEach(([g, c]) => {
    assert.equal(MT.metarFlightCat(raw(g)), c, g);
  });
  // keine Untergrenze unbekannt: Höhe gemeldet (Wolkenart unbekannt «BKN012///»), FEW/SCT ohne Höhe, nur im Trend/RMK
  [['9999 BKN012///', 'MVFR'], ['9999 FEW///', 'VFR'], ['9999 SCT///', 'VFR'], ['9999 FEW040 TEMPO OVC///', 'VFR'],
    ['9999 FEW040 RMK OVC///', 'VFR'], ['9999 FEW040 BECMG //////', 'VFR'], ['//// NCD', '–']].forEach(([g, c]) => {
    assert.equal(MT.metarCeilUnknown(raw(g)), false, g);
    assert.equal(MT.metarFlightCat(raw(g)), c, g);
  });
  // Rückfall (ohne dekodierte Felder): Kachel «–» grau statt «VFR» grün, Wolken-Kachel mit «nicht gemeldet»
  const rueck = (r) => MT.metarTafHtml({ schema_version: 1, icao: 'LFSB', metar: { rawOb: r, obs_utc: METAR_TAF.metar.obs_utc, source: 'tgftp.nws.noaa.gov' } }, OBS + 5 * MIN);
  const flug = (h) => /Flugregeln<\/div><div class="wx-stat-value" style="white-space: nowrap; color:(#[0-9a-f]{6});">([^<]*)<\/div>/.exec(h).slice(1);
  const wolken = (h) => { const m = /Wolken<\/div><div class="wx-stat-sub"[^>]*>(.*?)<\/div><\/div>/.exec(h); return m ? [...m[1].matchAll(/<span[^>]*>([^<]*)<\/span>/g)].map((x) => x[1]) : null; };
  let h = rueck('LFSB 020350Z AUTO 00000KT 9999 OVC/// 02/02 Q1030');
  assert.deepEqual(flug(h), ['#64748b', '–']);
  assert.deepEqual(wolken(h), ['Bedeckt, Untergrenze nicht gemeldet']);
  h = rueck('LFSB 020350Z AUTO 00000KT 9999 FEW020 ////// ///015 BKN///CB 02/02 Q1030');
  assert.deepEqual(flug(h), ['#64748b', '–']);
  assert.deepEqual(wolken(h), ['Leicht bewölkt bei 2.000&nbsp;ft über LFSB', 'Bewölkung und Untergrenze nicht gemeldet',
    'Bewölkung (Menge nicht gemeldet) bei 1.500&nbsp;ft über LFSB', 'Stark bewölkt, Untergrenze nicht gemeldet']);
  h = rueck('LFSB 020350Z AUTO 00000KT 0150 FG VV/// 02/02 Q1030');
  assert.deepEqual(flug(h), ['#ef4444', 'LIFR']);
  assert.deepEqual(wolken(h), ['Vertikalsicht nicht gemeldet']);
  assert.deepEqual(MT.parsRawMetar({ rawOb: 'LFSB 020350Z AUTO 00000KT 9999 BKN///CB OVC/// VV/// ////// 02/02 Q1030 TEMPO BKN005' }).clouds,
    [{ cover: 'BKN', base: null }, { cover: 'OVC', base: null }, { cover: 'VV', base: null }, { cover: '///', base: null }]);
  // mit dekodierten Feldern der API: fltCat VFR/MVFR gilt bei unbekannter Untergrenze im Rohtext nicht, IFR/LIFR schon;
  // die Wolken-Kachel folgt dann dem Rohtext statt den dekodierten Schichten
  const api = (rawOb, fltCat, clouds) => {
    const d = clone(METAR_TAF);
    Object.assign(d.metar, { rawOb, fltCat, clouds });
    return MT.metarTafHtml(d, OBS + 5 * MIN);
  };
  h = api('METAR LFSB 011930Z AUTO 25002KT 9999 BKN012 OVC/// 04/04 Q1029', 'VFR', [{ cover: 'BKN', base: 1200 }]);
  assert.deepEqual(flug(h), ['#64748b', '–']);
  assert.deepEqual(wolken(h), ['Stark bewölkt bei 1.200&nbsp;ft über LFSB', 'Bedeckt, Untergrenze nicht gemeldet']);
  assert.deepEqual(flug(api('METAR LFSB 011930Z AUTO 25002KT 9999 //////CB 04/04 Q1029', 'MVFR', [])), ['#64748b', '–']);
  assert.deepEqual(flug(api('METAR LFSB 011930Z AUTO 25002KT 2000 BR OVC/// 04/04 Q1029', 'IFR', [])), ['#ef4444', 'IFR']);
  assert.deepEqual(flug(api('METAR LFSB 011930Z AUTO 25002KT 9999 OVC024 04/04 Q1029 TEMPO OVC///', 'MVFR', [{ cover: 'OVC', base: 2400 }])),
    ['#38bdf8', 'MVFR'], 'nur im Trend: keine Vorsicht');
  // API-Schicht ohne Höhe (base null) auch ohne «///» im Rohtext: «nicht gemeldet»; Angaben ohne Untergrenze ohne Zusatz
  assert.deepEqual(wolken(api('METAR LFSB 011930Z 25002KT 9999 FEW030 04/04 Q1029', 'VFR', [{ cover: 'FEW', base: null }, { cover: 'NSC', base: null }])),
    ['Leicht bewölkt, Untergrenze nicht gemeldet', 'Keine sig. Wolken']);
});

test('TAF: abgelaufen rot und ausgeblendet, Ausgabe über 8 h gelb; im Rückfall ohne Gültigkeit nur die 8-h-Regel', () => {
  const tafHead = (html) => head(html)[1];
  // Ausgabe 19:45 UTC: genau 8 h danach noch ohne Hinweis, danach gelb
  let x = tafHead(MT.metarTafHtml(METAR_TAF, ISSUE + 480 * MIN));
  assert.ok(x.attr === '' && !x.text.includes('⚠'), x.text);
  x = tafHead(MT.metarTafHtml(METAR_TAF, ISSUE + 481 * MIN));
  assert.equal(x.attr, ' style="border-color:#f59e0b;"');
  assert.ok(x.text.includes('⚠ Ausgabe über 8&nbsp;h alt'), x.text);
  // gültig bis 02.12. 18:00 UTC: ab da abgelaufen, rot, ohne Rohtext
  const to = Date.parse(METAR_TAF.taf.valid_to_utc);
  assert.equal(tafSpans(MT.metarTafHtml(METAR_TAF, to - MIN)).length, 3);
  const exp = MT.metarTafHtml(METAR_TAF, to);
  x = tafHead(exp);
  assert.equal(x.attr, ' style="border-color:#f87171;"');
  assert.equal(x.plain, 'TAF LFSB: gültig bis 02.12. 19:00 (Lokalzeit)abgelaufen');
  assert.ok(x.text.includes('font-weight:600;">abgelaufen</span>'), x.text);
  assert.deepEqual(tafSpans(exp), []);
  assert.ok(!exp.includes('24003KT'), 'abgelaufener TAF ausgeblendet');
  // Rückfall ohne valid_from_utc/valid_to_utc: kein «gültig bis», kein Ablauf aus dem Rohtext geraten, nur die 8-h-Regel
  const t = clone(METAR_TAF);
  delete t.taf.valid_to_utc;
  delete t.taf.valid_from_utc;
  t.taf.source = 'tgftp.nws.noaa.gov';
  x = tafHead(MT.metarTafHtml(t, ISSUE + MIN));
  assert.ok(x.attr === '' && x.plain === 'TAF LFSB: ausgegeben 01.12. 20:45 (Lokalzeit)', x.plain);
  assert.equal(tafSpans(MT.metarTafHtml(t, ISSUE + MIN)).length, 3);
  x = tafHead(MT.metarTafHtml(t, ISSUE + 481 * MIN));
  assert.ok(x.text.includes('⚠ Ausgabe über 8&nbsp;h alt') && !x.text.includes('abgelaufen'), x.text);
  assert.equal(tafSpans(MT.metarTafHtml(t, to + 60 * MIN)).length, 3, 'nach dem Ende laut Rohtext noch sichtbar (nur gelb)');
  // … ein TAF gilt aber höchstens 30 h: danach in jedem Fall abgelaufen und ausgeblendet
  assert.equal(tafSpans(MT.metarTafHtml(t, ISSUE + 1800 * MIN)).length, 3);
  const alt30 = MT.metarTafHtml(t, ISSUE + 1801 * MIN);
  x = tafHead(alt30);
  assert.ok(x.attr === ' style="border-color:#f87171;"' && x.plain === 'TAF LFSB: ausgegeben 01.12. 20:45 (Lokalzeit)abgelaufen', x.plain);
  assert.deepEqual(tafSpans(alt30), []);
  // ohne issue_utc, aber mit valid_to: angezeigt, Ausgabe «–», gelb; ohne beides: Alter unbekannt, ausgeblendet
  const ni = clone(METAR_TAF);
  delete ni.taf.issue_utc;
  x = tafHead(MT.metarTafHtml(ni, ISSUE));
  assert.equal(x.plain, 'TAF LFSB: ausgegeben – · gültig bis 02.12. 19:00 (Lokalzeit)⚠ Ausgabezeit unbekannt');
  delete ni.taf.valid_to_utc;
  const weder = MT.metarTafHtml(ni, ISSUE);
  assert.ok(tafHead(weder).text.includes('⚠ Ausgabezeit unbekannt'));
  assert.deepEqual(tafSpans(weder), []);
  // Zeiten nur mit Zone (ohne Zone wäre es Ortszeit des Browsers)
  assert.equal(MT.isoUtcMs('2026-12-01T19:30:00Z'), OBS);
  assert.equal(MT.isoUtcMs('2026-12-01T20:30:00+01:00'), OBS);
  [null, 42, '', '2026-12-01', '2026-12-01T19:30:00', 'gestern', '2026-12-01T19:30:00+0000'].forEach((v) => assert.equal(MT.isoUtcMs(v), null, String(v)));
});

test('TAF-Umbruch: neue Zeile vor BECMG, TEMPO, FMddhhmm und PROBnn; «PROB30 TEMPO» bleibt zusammen', () => {
  assert.deepEqual(MT.tafLines('TAF LFSB 011700Z 0118/0218 31004KT 6000 OVC018 TEMPO 0118/0203 4000 BR BKN012 PROB30 TEMPO 0123/0203 0500 FG VV///'),
    ['TAF LFSB 011700Z 0118/0218 31004KT 6000 OVC018', 'TEMPO 0118/0203 4000 BR BKN012', 'PROB30 TEMPO 0123/0203 0500 FG VV///']);
  assert.deepEqual(MT.tafLines('TAF LFSB 011700Z 0118/0218 31004KT 9999 FEW030\n      BECMG 0206/0208 24010KT FM021200 25015G25KT 8000 -RA BKN020 PROB40 0214/0216 3000 RA PROB30\n TEMPO 0216/0218 TSRA'),
    ['TAF LFSB 011700Z 0118/0218 31004KT 9999 FEW030', 'BECMG 0206/0208 24010KT', 'FM021200 25015G25KT 8000 -RA BKN020',
      'PROB40 0214/0216 3000 RA', 'PROB30 TEMPO 0216/0218 TSRA']);
  assert.deepEqual(MT.tafLines('  '), []);
  assert.deepEqual(MT.tafLines('TEMPO X'), ['TEMPO X']);
  assert.deepEqual(MT.tafLines('A FM1200 TEMPOX PROB3 B'), ['A FM1200 TEMPOX PROB3 B'], 'nur ganze Gruppen');
  assert.ok(SRC.includes('.taf-line { display: block; padding-left: 1.5em; text-indent: -1.5em; }'));
  assert.ok(/\.metar-raw \{[^}]*white-space: pre-wrap;[^}]*overflow-wrap: anywhere;/.test(SRC) && /\.metar-raw \{[^}]*font-size: 0\.8rem;/.test(SRC));
});

test('METAR/TAF: alles aus der Datei maskiert (Rohtexte, Quelle, Bewölkung); Flugregeln nur aus der festen Liste', () => {
  const x = clone(METAR_TAF);
  x.metar.rawOb = 'METAR LFSB 011930Z <img src=x onerror=alert(1)> 7000 OVC024';
  x.metar.source = '<script>alert(2)</script>';
  x.metar.fltCat = '<b onmouseover=alert(3)>VFR</b>';
  x.metar.clouds = [{ cover: '<svg onload=alert(4)>', base: 1200 }, { cover: 'OVC', base: '<i>' }, null, 'x'];
  x.taf.rawTAF = 'TAF LFSB 011945Z 0119/0218 <script>alert(5)</script> TEMPO "\'&';
  x.taf.source = 'a" onclick="alert(6)';
  const html = MT.metarTafHtml(x, OBS + 5 * MIN);
  ['<img', '<script', '<svg', '<b onmouseover', '<i>', 'onclick="alert'].forEach((bad) => assert.ok(!html.includes(bad), bad + ' in ' + html));
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;') && html.includes('&lt;script&gt;alert(5)&lt;/script&gt;'));
  assert.ok(html.includes('<span class="taf-line">TEMPO &quot;&#39;&amp;</span>'), html);
  assert.ok(html.includes('&lt;svg onload=alert(4)&gt; bei 1.200&nbsp;ft über LFSB') && html.includes('>Bedeckt, Untergrenze nicht gemeldet</span>'),
    'Untergrenze kein Zahlwert: ohne Höhe, «nicht gemeldet»');
  assert.ok(html.includes('color:#38bdf8;">MVFR<'), 'Flugregeln aus dem Rohtext statt aus dem ungültigen fltCat');
  assert.ok(html.includes('Quelle: &lt;script&gt;alert(2)&lt;/script&gt;, a&quot; onclick=&quot;alert(6)'));
  // kaputte oder fehlende Datei
  [null, undefined, 'x', 42, []].forEach((d) => {
    const h = MT.metarTafHtml(d, OBS);
    assert.ok(h.startsWith('<div class="wx-error">METAR und TAF Basel sind zurzeit nicht verfügbar.</div>'), String(d));
  });
  const leer = MT.metarTafHtml({ schema_version: 1 }, OBS);
  assert.ok(leer.includes('>METAR LFSB</a></strong></span><span style="white-space:nowrap;color:#f87171;font-weight:600;">nicht verfügbar</span>') &&
    leer.includes('>TAF LFSB</a>'), leer);
  assert.ok(leer.endsWith('<div class="wx-updated">Zeiten im Rohtext in UTC</div>'));
});

/* ── KI-Fenster: ohne Thermik, Höhen in ft (ausführlich in tests/ki-briefing.test.js) ── */
test('KI-Fenster: Himmel-Höhen aus den ft-Feldern (Plan Abschnitt 6), DABS-Grenzen mit amtlichem ft-Wert, keine Thermik', () => {
  const KI_NOW = Date.UTC(2026, 11, 1, 10, 30);          // 11:30 Uhr in Herten
  class KiDate extends Date { constructor(...a) { if (a.length) super(...a); else super(KI_NOW); } static now() { return KI_NOW; } }
  const KI = new Function('Date', 'storeGet', 'document',
    cut('    function escHtml(s) {', '    /* ── KI-Briefing (data/ai_status.json') + cut('    var AI_SEEN_KEY = ', '    function renderAiModal() {') +
    '\nreturn { set: function (d) { ai.data = d; }, html: aiModalHtml, aiDabsLevel: aiDabsLevel, aiFeet: aiFeet, AI_ELEV_FT: AI_ELEV_FT };')(KiDate, () => null, {});
  const NB = ' ';
  assert.equal(KI.AI_ELEV_FT, 925);
  assert.equal(KI.aiFeet(3480), '3.500' + NB + 'ft MSL');
  assert.deepEqual([KI.aiFeet(null), KI.aiFeet('3500'), KI.aiFeet(NaN)], [null, null, null]);
  assert.equal(KI.aiDabsLevel('1350m / 4500ft'), '4.500' + NB + 'ft MSL');
  assert.equal(KI.aiDabsLevel('1500m'), '≈' + NB + '4.920' + NB + 'ft MSL');
  assert.deepEqual(['FL130', 'GND', '5000FT AMSL', '', undefined].map(KI.aiDabsLevel), ['FL130', 'GND', '5.000FT AMSL', '', '']);
  KI.set({
    ok: true, generated_at_utc: '2026-12-01T10:02:00+00:00', slot: '11:00', slot_planned_utc: '2026-12-01T10:00:00+00:00',
    briefing: { lage: 'gut', headline: 'Gute Sicht', text: 'Basis um 3500 ft MSL.' },
    himmel: { bedeckung_achtel: 3, wolkenbasis_ft: 3480, basis_quelle: 'metar', sicht: 'gut', sicht_km: 30, nebel: 'hochnebel',
      nebel_obergrenze_ft: 2600, schneegrenze_ft: 5000, niederschlag: 'kein', wolkenbasis_m: 1060,
      regionen: [{ region: 'hochrhein', zustand: 'klar' }, { region: 'jura_mittelland', zustand: 'Gipfel frei' }, { region: 'hotzenwald', zustand: 'alt' }] },
    thermik: { tag: '2026-12-01', kurz: 'gut', stufe: 'gut', regionen: [] },
    dabs: { ok: true, datum: '2026-12-01', version: 2, stand_utc: '2026-12-01T07:45:00+00:00', eintraege_total: 3,
      treffer: [{ gebiet: 'LS-R7', zeit: '14:00–16:00', unten: '1350m / 4500ft', oben: 'FL130', text: 'Schiessen' }] }
  });
  const h = KI.html();
  assert.ok(h.includes('<dt>Wolkenbasis</dt><dd>3.500' + NB + 'ft MSL (≈ 2.600' + NB + 'ft über Platz) <span class="ai-muted">· METAR</span></dd>'), h);
  assert.ok(h.includes('<dt>Nebel</dt><dd>Hochnebel bis 2.600' + NB + 'ft MSL</dd>') && h.includes('<dt>Schneegrenze</dt><dd>≈ 5.000' + NB + 'ft MSL</dd>'), h);
  assert.ok(h.includes('<b>Hochrhein</b> klar') && h.includes('<b>Jura und Mittelland</b> Gipfel frei') && !h.includes('alt</div>'), 'nur bekannte Regionen');
  assert.ok(h.includes('<div class="ai-hb-zusatz">14:00–16:00 LT · 4.500' + NB + 'ft MSL bis FL130</div>'), h);   // DABS-Kasten (08.12.2026)
  assert.ok(!/Thermik|thermik/.test(h) && !/\d m MSL|m über Platz/.test(h), h);
  assert.ok(h.includes('<span>Flugwetter: gut</span>'));
});

/* ── Kamera-Statusteil ohne Halle ── */
// seit Paket 1 (08.12.2026) endet der Kamerateil vor der Sonnenzeile (renderSun); er braucht P1 und den Paket-1-Kern
const CAM_BLOCK = cut('    /* ── Kamera-Refresh', '    /* ── Sonnenzeile mit Restzeit');
function classes(init) {
  const s = new Set(init);
  return { add: (...c) => c.forEach((x) => s.add(x)), remove: (...c) => c.forEach((x) => s.delete(x)), contains: (c) => s.has(c), list: () => [...s].sort() };
}
test('Kameras im Ablauf: Status über data-src, Ausschnitt (data-crop) nur in der Anzeigeadresse, Nachladen nur nach Bildwechsel', async () => {
  const clock = { now: NOW };
  class TickDate extends Date { constructor(...a) { if (a.length) super(...a); else super(clock.now); } static now() { return clock.now; } }
  function card(attrs) {
    const header = { dot: { classList: classes(['status-dot']) }, ts: null };
    header.querySelector = (sel) => (sel === '.cam-timestamp' ? header.ts : (sel === '.status-dot' ? header.dot : null));
    header.insertBefore = (span) => { header.ts = span; };
    header.appendChild = (span) => { header.ts = span; };
    const container = { classList: classes(['media-container']) };
    const c = { querySelector: header.querySelector };
    const img = {
      tagName: 'IMG', attrs: Object.assign({}, attrs), dataset: {}, style: {}, classList: classes(['live-cam']), src: 'data:',
      getAttribute(n) { return Object.prototype.hasOwnProperty.call(this.attrs, n) ? this.attrs[n] : null; },
      closest(sel) { return sel === '.cam-card' ? c : (sel === '.media-container' ? container : null); }
    };
    if (attrs['data-crop']) img.dataset.crop = attrs['data-crop'];
    return { img, header };
  }
  const KEY = 'https://wsrv.nl/?url=bussimmobilien.roundshot.com/cams/943/medium';
  const pan = card({ 'data-src': KEY, 'data-crop': 'cx=0&cy=0&cw=800&ch=450&precrop' });
  const created = [], pending = [], intervals = [];
  let status = {}, ioCb = null;
  class FakeImage { constructor() { created.push(this); } }
  class IO { constructor(cb) { ioCb = cb; } observe() {} }
  const document = {
    hidden: false, getElementById: () => null, createElement: () => ({ className: '', textContent: '', title: '' }),
    querySelectorAll: (sel) => (sel === '.cam-header' ? [pan.header] : (sel === 'img.live-cam' ? [pan.img] : [])),
    addEventListener: () => {}
  };
  const fetchFn = (url) => {
    assert.ok(url.startsWith('data/cam-status.json?t='), url);
    return new Promise((res) => pending.push(() => res({ ok: true, json: () => clone(status) })));
  };
  const env = { Image: FakeImage, Date: TickDate, fetch: fetchFn, IntersectionObserver: IO, document, setInterval: (f) => intervals.push(f),
    ai: { loadedAt: clock.now }, loadAi: () => {}, wxLoadedAt: 0, loadWetter: () => {},
    setTimeout: () => 0, clearTimeout: () => {}, localStorage: { getItem: () => null, setItem() {}, removeItem() {} } };
  new Function(...Object.keys(env), P1_KERN + CAM_BLOCK).call({}, ...Object.values(env));
  const flush = async () => { while (pending.length) { pending.shift()(); await new Promise((r) => setImmediate(r)); } };
  status = { [KEY]: { hash: 'a', lastChange: clock.now - 12 * MIN, source: 'origin' } };
  await flush();
  assert.deepEqual([pan.header.ts.textContent, pan.header.dot.classList.list()], ['vor 12 min', ['age-yellow', 'status-dot']]);
  ioCb([{ isIntersecting: true, target: pan.img }]);
  await flush();                                              // seit Paket 1 lädt das Bild nach dem Status (camReady)
  assert.equal(created.length, 1);
  assert.ok(created[0].src.startsWith(KEY + '&cx=0&cy=0&cw=800&ch=450&precrop&w=900&h=506&fit=cover&output=webp&q=75&t='), created[0].src);
  created[0].onload();
  clock.now += 2 * MIN;
  intervals.forEach((f) => f()); await flush();
  assert.equal(created.length, 1, 'ohne Bildwechsel nicht neu laden');
  status = { [KEY]: { hash: 'b', lastChange: clock.now - MIN, source: 'origin' } };
  intervals.forEach((f) => f()); await flush();
  // seit Paket 1 (08.12.2026): Adresse mit t=lastChange; bis das neue Bild da ist, gilt das Alter des angezeigten Bildes
  assert.deepEqual([created.length, pan.header.ts.textContent], [2, 'vor 14 min']);
  assert.ok(created[1].src.endsWith('&q=75&t=' + (clock.now - MIN)), created[1].src);
  created[1].onload();
  assert.equal(pan.header.ts.textContent, 'vor 1 min');
  assert.ok(!/data-status-key|Halle|halle/.test(CAM_BLOCK), 'keine Reste der Flugzeughalle');
});

test('Grossansicht (Lightbox): lädt data-src ohne Ausschnitt, also das ganze Bild – auch bei der Windsack-Kamera mit data-crop', () => {
  const LB = cut('    /* ── Lightbox (Grossansicht mit Auto-Refresh)', '    // Lightbox nur auf Laptop/Desktop');
  // seit Paket 1 (08.12.2026) steht vor dem Panel-Zustand der Start aus dem Speicher
  const KLICK = cut('    /* ── Kamera-Klick: Laptop → Lightbox, Mobil → Bild direkt', '    /* ── Paket 1: letzter guter Stand aus dem Speicher');
  const k = camCards().find((c) => c.title === 'EDTR – Windsack, Blick nach Süden');
  assert.deepEqual([k.src, k.crop], ['https://wsrv.nl/?url=roussis.ch/webcam/snapshot.jpg', 'cx=0&amp;cy=0&amp;cw=1280&amp;ch=720&amp;precrop']);
  const attrs = { 'data-src': k.src, 'data-crop': k.crop.replace(/&amp;/g, '&') };
  const handlers = [], images = [];
  const el = () => ({ textContent: '', style: {}, classList: classes([]), addEventListener: () => {}, removeAttribute() { delete this.src; } });
  const ids = { lightbox: el(), 'lightbox-img': el(), 'lightbox-title': el(), 'lightbox-age': el(), 'lightbox-orig': el() };
  const a = { textContent: k.title, getAttribute: (n) => (n === 'href' ? k.href : null), addEventListener: (t, f) => handlers.push(f) };
  const img = { style: {}, dataset: { crop: attrs['data-crop'] }, addEventListener: () => {},
    getAttribute: (n) => (Object.prototype.hasOwnProperty.call(attrs, n) ? attrs[n] : null) };
  const card = { querySelector: (s) => ({ '.cam-header a': a, 'img.live-cam': img, '.cam-timestamp': { textContent: 'vor 3 min' } }[s] || null) };
  const document = { getElementById: (id) => ids[id] || null, querySelectorAll: (s) => (s === '.cam-card' ? [card] : []),
    addEventListener: () => {}, body: { style: {} }, hidden: false };
  class FakeImage { constructor() { images.push(this); } }
  const env = { document, Image: FakeImage, setInterval: () => 1, clearInterval: () => {}, isMobile: () => false,
    window: { open: () => assert.fail('Mobil-Zweig') }, bust: (u, ts) => u + (u.includes('?') ? '&' : '?') + 't=' + ts };
  new Function(...Object.keys(env), LB + KLICK).call({}, ...Object.values(env));
  assert.equal(handlers.length, 1);
  handlers[0]({ preventDefault: () => {}, target: img });
  assert.ok(ids.lightbox.classList.contains('open'));
  assert.deepEqual([ids['lightbox-title'].textContent, ids['lightbox-age'].textContent, ids['lightbox-orig'].href],
    ['EDTR – Windsack, Blick nach Süden', 'vor 3 min', 'https://www.lsg-suedwest.de/index.php/webcam']);
  assert.equal(images.length, 1);
  assert.ok(/^https:\/\/wsrv\.nl\/\?url=roussis\.ch\/webcam\/snapshot\.jpg&t=\d+$/.test(images[0].src), images[0].src);
});

/* ── Seite als Ganzes ── */
// Der OGN-Blob (Fluganalyse) ist eine eigene HTML-Seite in einem Template-String und enthält ein zweites </body>
const BLOB_A = SRC.indexOf('      return `<!DOCTYPE html>');
const BLOB_B = SRC.indexOf('</body></html>`;', BLOB_A);
const OHNE_BLOB = SRC.slice(0, BLOB_A) + SRC.slice(BLOB_B + '</body></html>`;'.length);

test('genau ein echtes </body> ausserhalb des OGN-Blobs; GoatCounter mit Präfix /EDTR direkt davor', () => {
  assert.ok(BLOB_A > 0 && BLOB_B > BLOB_A, 'OGN-Blob nicht gefunden');
  assert.equal(SRC.indexOf('      return `<!DOCTYPE html>', BLOB_A + 1), -1);
  assert.equal((SRC.slice(BLOB_A, BLOB_B + 20).match(/<\/body>/g) || []).length, 1, 'ein </body> im Blob');
  assert.equal((OHNE_BLOB.match(/<\/body>/g) || []).length, 1, 'ein echtes </body>');
  assert.equal((OHNE_BLOB.match(/<body>/g) || []).length, 1);
  assert.ok(SRC.trimEnd().endsWith(
    "  <script>window.goatcounter = { path: function (p) { return p.indexOf('/EDTR') === 0 ? p : '/EDTR' + p; } };</script>\n" +
    '  <script data-goatcounter="https://strohmeierh.goatcounter.com/count"\n' +
    '          async src="//gc.zgo.at/count.js"></script>\n\n</body>\n</html>'), SRC.slice(-500));
  assert.ok(SRC.lastIndexOf('<script data-goatcounter') > BLOB_B, 'GoatCounter nach dem Blob, vor dem echten </body>');
  const win = {};
  new Function('window', /<script>(window\.goatcounter = [^<]*)<\/script>/.exec(SRC)[1])(win);
  assert.deepEqual(['/', '/index.html', '/EDTR/', '/EDTR'].map(win.goatcounter.path), ['/EDTR/', '/EDTR/index.html', '/EDTR/', '/EDTR']);
  assert.ok(!SRC.includes('HST_01'));
});

test('Fluganalyse EDTR an Position 1 des Links-Menüs; Menü laut Plan; Höhen im Blob in ft', () => {
  const menu = /<div class="dropdown-content" id="tools-menu">([\s\S]*?)<\/div>/.exec(SRC)[1];
  const links = [...menu.matchAll(/<a href="([^"]*)"([^>]*)>([^<]*)<\/a>/g)].map((m) => [m[1], m[3]]);
  assert.deepEqual(links, [
    ['#', '🧭 Fluganalyse EDTR'],
    ['https://glideandseek.com/?viewport=47.5600,7.7483,12', '🛰 Glide and Seek'],
    ['https://www.skybriefing.com/de/dabs', '🗺 DABS (Schweiz)'],
    ['https://notaminfo.com/germanymap', '✈ NOTAM Info (Deutschland)'],
    ['https://notaminfo.com/switzerlandmap', '✈ NOTAM Info (Schweiz)'],
    ['https://www.lsg-suedwest.de/', '🏠 LSG Südwest'],
    ['https://www.lsg-suedwest.de/index.php/webcam', '📷 Webcam und Wetter am Platz'],
    ['https://www.lsg-suedwest.de/index.php/flugplatz', '📋 Flugplatz und Piloteninfos'],
    ['https://vereinsflieger.de/', '☁ Vereinsflieger']
  ]);
  assert.ok(menu.includes('<a href="#" data-flights-icao="EDTR" target="_blank" rel="noopener">'));
  assert.ok(!/weglide/i.test(SRC));
  [...menu.matchAll(/<a [^>]*>/g)].forEach((m) => assert.ok(m[0].includes('target="_blank" rel="noopener"'), m[0]));
  // Blob: Höhen in ft (Platzhöhe, max. AGL und MSL kommen von OGN in m), kein ${ ausser den beiden Platzhaltern
  const blob = SRC.slice(BLOB_A, BLOB_B);
  assert.ok(blob.includes('function ft(m){var n=Number(m);return isFinite(n)?Math.round(n/0.3048).toLocaleString("de-DE")+" ft":"–"}'));
  assert.ok(blob.includes('(af.elevation?" · "+ft(af.elevation):"")') && blob.includes('var agl=f.max_height?ft(f.max_height):"–";') &&
    blob.includes('var msl=f.max_alt?ft(f.max_alt):"–";'));
  assert.ok(!/\+" m"/.test(blob), 'keine Höhe in m im Blob');
  assert.deepEqual([...new Set(blob.match(/\$\{[^}]*\}/g))].sort(), ['${icaoJs}', '${icao}']);
  const ft = new Function('return ' + /function ft\(m\)\{[^\n]*\}/.exec(blob)[0])();
  assert.deepEqual([ft(282), ft(1250), ft('x')], ['925 ft', '4.101 ft', '–']);
  // Anzahl Flüge (Befund N2): «0 Flüge», «1 Flug», «2 Flüge»; mit Filter «1 von 2 Flügen»
  const cm = /var countStr=(filterText\?[^;\n]*);/.exec(blob);
  assert.ok(cm, 'countStr im Blob');
  const count = new Function('filterText', 'shown', 'total', 'return ' + cm[1]);
  assert.deepEqual([count('', 0, 0), count('', 1, 1), count('', 2, 2), count('x', 1, 2)],
    ['0 Flüge', '1 Flug', '2 Flüge', '<span class="count">1</span> von 2 Flügen']);
  assert.ok(!/Fluge\b/.test(blob) && !blob.includes("' Flug'+(total===1?'':'e')"));
});

test('Kopf: Titel «EDTR Dashboard», Icons icon-edtr.png, drei Knöpfe, «Briefing» sichtbar und lädt data/ai_status.json', () => {
  assert.ok(SRC.includes('<title>EDTR Dashboard</title>') && /<h1>[\s\S]*?\n\s*EDTR Dashboard\n\s*<\/h1>/.test(SRC));
  assert.ok(!/Huberts/.test(SRC));
  assert.equal((SRC.match(/href="icon-edtr\.png"/g) || []).length, 4);
  assert.ok(!/icon-ed(?!tr)|icon-lszk/.test(SRC));
  const links = /<div class="header-links">([\s\S]*?)\n    <\/div>\n    <div class="sunrise-bar"/.exec(SRC)[1];
  const knoepfe = [...links.matchAll(/<button class="top-btn[^"]*"[^>]*>/g)].map((m) => m[0]);
  assert.equal(knoepfe.length, 3, knoepfe.join('\n'));
  assert.ok(knoepfe[0].includes('id="wx-toggle"') && links.includes('Wetter EDTR'));
  assert.ok(knoepfe[1].includes('id="ai-toggle"') && !/\bhidden\b/.test(knoepfe[1]), knoepfe[1]);
  assert.ok(knoepfe[2].includes('onclick="toggleMenu(event)"'));
  assert.ok(SRC.includes('    .top-btn[hidden] { display: none; }'), 'Stylesheet-Regel bleibt (falls der Knopf wieder ausgeblendet wird)');
  // Etappe 2: der Abruf hängt an nichts mehr (kein aiEnabled), die Datei liegt von Anfang an im Repo
  // seit Paket 1 (08.12.2026) über den Paket-1-Kern (Zeitlimit, letzter guter Stand)
  assert.ok(SRC.includes("    function loadAi() {\n      var seq = ++aiSeq;\n      var pAi = p1Quelle('ai', p1Json('data/ai_status.json?t='") && !SRC.includes('aiEnabled'));
  // anfangs «{}», danach schreibt der Job den Datensatz: immer ein JSON-Objekt
  const rec = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'ai_status.json'), 'utf8'));
  assert.ok(rec && typeof rec === 'object' && !Array.isArray(rec), 'data/ai_status.json ist kein JSON-Objekt');
});

test('Rechner eingebunden: Box nach der Ampel, Karte für EDTR, Skripte ?v= gleich VERSION der perf-Dateien', () => {
  const bar = SRC.indexOf('<div id="briefing-bar"');
  const box = SRC.indexOf('<details class="perf-box" id="perf-box" style="display:none;">');
  const panel = SRC.indexOf('<div class="wx-panel" id="wx-panel">');
  assert.ok(bar > 0 && box > bar && panel > box, 'Reihenfolge Ampel, Box, Wetter-Panel');
  assert.ok(/<div id="briefing-bar"[^>]*><\/div>\n\n\s*<!-- Start-\/Landestrecke/.test(SRC), 'Box direkt nach der Ampel');
  ['id="perf-box"', 'id="perf-card"', 'id="perf-content"', 'id="perf-teaser-text"', 'id="perf-teaser"'].forEach((id) => {
    assert.equal(SRC.split(id).length - 1, 1, id + ' genau einmal');
  });
  assert.ok(SRC.includes('<div class="wx-card" id="perf-card" data-airfield="edtr">'));
  assert.ok(!/id="perf-card"[^>]*style=/.test(SRC), 'Karte ohne display:none (die Box steuert die Sichtbarkeit)');
  assert.ok(!/\.perf-box\s*\{[^}]*display\s*:\s*none/.test(SRC), 'keine Stylesheet-Regel display:none für die Box (perf-ui setzt den Inline-Stil)');
  const m1 = SRC.match(/<script defer src="perf\/perf\.js\?v=(\d+)"><\/script>/);
  const m2 = SRC.match(/<script defer src="perf\/perf-ui\.js\?v=(\d+)"><\/script>/);
  assert.ok(m1 && m2, 'Skript-Einbindung fehlt');
  assert.equal(m1[1], m2[1]);
  ['perf.js', 'perf-ui.js'].forEach((f, i) => {
    const p = path.join(ROOT, 'perf', f);
    const v = fs.existsSync(p) ? /\bvar VERSION = (\d+);/.exec(fs.readFileSync(p, 'utf8')) : null;
    assert.equal(Number([m1, m2][i][1]), v ? Number(v[1]) : 1, f + ': ?v= und VERSION');
  });
  const gc = SRC.indexOf('<!-- GoatCounter: cookielose Aufruf-Statistik (strohmeierh.goatcounter.com) -->');
  assert.ok(SRC.indexOf(m1[0]) < SRC.indexOf(m2[0]) && SRC.indexOf(m2[0]) < gc, 'erst Kern, dann Anzeige, dann GoatCounter');
  assert.ok(SRC.includes("        try { window.EdtrPerf.update(window.EDTR_WX); }\n        catch (e) {"));
  assert.ok(!/EdsfPerf|EDSF_WX|LszkPerf|LSZK_WX/.test(SRC));
});

// Kamerakarten: Abschnitt, Titel, Link, Bildquelle
function camCards() {
  const out = [];
  const sec = [...SRC.matchAll(/<h2 class="section-title">([^<]*)<\/h2>/g)];
  sec.forEach((s, i) => {
    const part = SRC.slice(s.index, i + 1 < sec.length ? sec[i + 1].index : SRC.indexOf('  </main>'));
    part.split('<div class="cam-card">').slice(1).forEach((c) => {
      const a = /<a href="([^"]*)" target="_blank" rel="noopener">([^<]*)<\/a>/.exec(c);
      const img = /<img class="live-cam" ([^>]*)>/.exec(c);
      const ifr = /<iframe data-src="([^"]*)"[^>]*><\/iframe>/.exec(c);
      const attr = (n) => { const m = img && new RegExp('\\b' + n + '="([^"]*)"').exec(img[1]); return m ? m[1] : null; };
      out.push({ sec: s[1], href: a && a[1], title: a && a[2], src: img ? attr('data-src') : null, crop: attr('data-crop'), alt: attr('alt'),
        iframe: ifr && ifr[1], html: c });
    });
  });
  return out;
}
test('Kameras: 31 Karten in vier Abschnitten, eindeutige Titel und Bildquellen, data-src gültig und ohne Ausschnitt', () => {
  const cams = camCards();
  const per = {};
  cams.forEach((c) => { per[c.sec] = (per[c.sec] || 0) + 1; });
  assert.deepEqual(per, { 'EDTR – Flugplatz': 2, 'Umgebung': 9, 'Weitere Flugplätze': 9, 'Fluggebiete': 11 });
  assert.deepEqual(cams.filter((c) => c.sec === 'Weitere Flugplätze').map((c) => c.title), ['Flugplatz Schupfart LSZI', 'Hütten EDSF – Start Piste 11',
    'Flugplatz Dittingen LSPD', 'Flugplatz Bremgarten EDTG', 'Freiburg – beim Flugplatz EDTF', 'Reiselfingen – Blick nach Norden',
    'Reiselfingen – Blick nach Osten', 'Flughafen Grenchen LSZG', 'Flugplatz Colmar LFGA']);
  // Reiselfingen (06.12.2026): zwei Panoramen 7680×2160 der Segelfluggruppe, die Karte zeigt die linke Bildhälfte
  [['Reiselfingen – Blick nach Norden', 'https://wsrv.nl/?url=sfg-reiselfingen.de/webcam/snapshot.jpg', 'Flugplatz Reiselfingen, Blick nach Norden über das Flugfeld'],
    ['Reiselfingen – Blick nach Osten', 'https://wsrv.nl/?url=sfg-reiselfingen.de/webcam/snapshot1.jpg', 'Flugplatz Reiselfingen, Blick nach Osten mit Fahnenmast']
  ].forEach(([title, src, alt]) => {
    const c = cams.find((x) => x.title === title);
    assert.ok(c, title);
    assert.deepEqual([c.href, c.src, c.crop, c.alt], ['https://sfg-reiselfingen.de/webcams.html', src, 'cx=0&amp;cy=0&amp;cw=3840&amp;ch=2160&amp;precrop', alt], title);
  });
  const titles = cams.map((c) => c.title);
  assert.equal(new Set(titles).size, titles.length, 'Titel doppelt: ' + titles.join(', '));
  assert.deepEqual(titles.slice(0, 2), ['EDTR – Windsack, Blick nach Süden', 'EDTR – Blick nach Osten zur Piste']);
  assert.deepEqual(cams.slice(0, 2).map((c) => c.src), ['https://wsrv.nl/?url=roussis.ch/webcam/snapshot.jpg', 'https://wsrv.nl/?url=roussis.ch/webcam/snapshot2.jpg']);
  const umg = cams.filter((c) => c.sec === 'Umgebung').map((c) => c.title);
  assert.equal(umg.indexOf('Rickenbach – Hotzenwald'), umg.indexOf('Wehr') + 1, 'Rickenbach direkt nach Wehr');
  ['Schauinsland (Bergstation)', 'Weissenstein', 'Klippeneck – Panorama', 'Raichberg', 'Passwang'].forEach((t) => {
    assert.equal(cams.find((c) => c.title === t).sec, 'Fluggebiete', t);
  });
  const srcs = cams.filter((c) => c.src).map((c) => c.src);
  assert.equal(srcs.length, 30);
  assert.equal(new Set(srcs).size, 30, 'Bildquelle doppelt');
  cams.forEach((c) => {
    assert.ok(c.title && c.title.trim() === c.title, 'Titel');
    assert.ok(/^https?:\/\/[^\s"<>]+$/.test(c.href) && !/&(?!amp;)/.test(c.href), c.title + ': Link ' + c.href);
    if (c.iframe) {
      assert.equal(c.title, 'Schauinsland (Bergstation)');
      assert.equal(c.iframe, 'https://webtv.feratel.com/webtv/?design=v5&amp;cam=3212');
      assert.ok(c.html.includes('<span class="status-dot age-unknown" title="Live-Frame – keine Altersprüfung"></span>'));
      return;
    }
    // data-src: wsrv.nl mit genau einem Parameter url, ohne «&» (der Ausschnitt steht in data-crop) und ohne Leerzeichen
    assert.ok(/^https:\/\/wsrv\.nl\/\?url=[^&\s"<>]+$/.test(c.src), c.title + ': ' + c.src);
    const inner = decodeURIComponent(c.src.slice('https://wsrv.nl/?url='.length));
    assert.ok(/^(https:\/\/)?[a-z0-9.-]+\.[a-z]{2,}\/\S+$/i.test(inner), c.title + ': ' + inner);
    // Ausschnitt: Panoramen 800×450 aus dem oberen Rand; die Windsack-Kamera (1280×1024) zeigt auf der Karte den oberen
    // Bildteil 1280×720 mit Horizont und Sack (Kalibrierung vom 02.12.2026); die Reiselfinger Panoramen (7680×2160) zeigen
    // die linke Bildhälfte 3840×2160
    if (c.crop !== null) {
      assert.ok(/^cx=\d+&amp;cy=0&amp;cw=800&amp;ch=450&amp;precrop$/.test(c.crop) ||
        (c.title === 'EDTR – Windsack, Blick nach Süden' && c.crop === 'cx=0&amp;cy=0&amp;cw=1280&amp;ch=720&amp;precrop') ||
        (/^Reiselfingen – /.test(c.title) && c.crop === 'cx=0&amp;cy=0&amp;cw=3840&amp;ch=2160&amp;precrop'), c.title + ': ' + c.crop);
    }
    assert.ok(c.alt && c.alt.length > 2, c.title + ': alt');
    assert.ok(c.html.includes('src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" width="640" height="360"'), c.title);
    assert.ok(c.html.includes('<span class="status-dot"></span>'), c.title);
  });
  assert.deepEqual(cams.filter((c) => c.crop).map((c) => c.title), ['EDTR – Windsack, Blick nach Süden',
    'Pratteln – Blick zum Dinkelberg', 'Basel Bäumlihof – Dinkelberg', 'Flugplatz Schupfart LSZI', 'Reiselfingen – Blick nach Norden',
    'Reiselfingen – Blick nach Osten', 'Flughafen Grenchen LSZG', 'Passwang', 'Weissenstein']);
  // Titel passen bei 320 px auf eine Zeile (Befund N3: «Basel Bäumlihof – Dinkelberg/Hochrheintal», 41 Zeichen, war
  // abgeschnitten; die längsten übrigen, «Badenweiler – Schwarzwald-Westrand» und «Wegenstetten – FlueCam (Tafeljura)»,
  // haben 34 Zeichen)
  assert.ok(!titles.some((t) => /Hochrheintal/.test(t)), titles.join(', '));
  titles.forEach((t) => assert.ok(t.length <= 34, t + ' (' + t.length + ' Zeichen)'));
  // so liest scripts/update_cam_status.py die Adressen: das Muster SRC_PATTERN wird aus dem Skript gelesen, nicht nachgebaut
  const pySrc = fs.readFileSync(path.join(ROOT, 'scripts', 'update_cam_status.py'), 'utf8');
  const pm = /^SRC_PATTERN = re\.compile\(r'([^'\n]+)'\)$/m.exec(pySrc);
  assert.ok(pm, 'SRC_PATTERN in scripts/update_cam_status.py nicht gefunden');
  assert.ok(!/\(\?P<|\(\?[aiLmsux]|\\[AZ]/.test(pm[1]), 'Muster mit Python-eigener Syntax: ' + pm[1]);
  const py = [...SRC.matchAll(new RegExp(pm[1], 'g'))].map((m) => m[1]);
  assert.deepEqual(py, srcs);
  // Reiselfingen: Bilder von rund 2 MB, darum fragt der Statusjob dort nur die Kopfzeilen ab (HEAD, Zeit aus Last-Modified).
  // Den Ablauf prüft der Pyodide-Test tools\cam-status\kopfzeile_test.html (lokal, nicht im Repo).
  assert.ok(/^HEAD_ONLY_HOSTS = \{"sfg-reiselfingen\.de"\}\r?$/m.test(pySrc), 'HEAD_ONLY_HOSTS');
  assert.ok(/^        h, lm_ms = fetch_status\(origin\)\r?$/m.test(pySrc) && !/= fetch_meta\(/.test(pySrc), 'main ruft fetch_status');
  assert.ok(!/data-locksrc|data-status-key/.test(SRC), 'keine Sperr- oder Statusschlüssel-Attribute');
  // Freiburg: der Stellplatz liefert das Bild seit November 2026 unter /uploads/webcam/ (die alte Adresse /images/ steht seit 02.11.2026)
  assert.equal(cams.find((c) => c.title === 'Freiburg – beim Flugplatz EDTF').src, 'https://wsrv.nl/?url=stellplatz-freiburg.de/uploads/webcam/webcam.jpg');
  // Colmar braucht https:// in der inneren Adresse (Kamerabericht)
  assert.ok(srcs.includes('https://wsrv.nl/?url=https%3A%2F%2Fwww.colmar.aeroport.fr%2Fwp-content%2Fuploads%2F2025%2F07%2FImg_Cam.jpg'));
});

test('keine Reste: Thermik, Halle, gauge-data, EDSF, Hotzenwald, HST_01, LSZK, FGZO, Speck nur in begründeten Kamerazeilen', () => {
  const re = /Thermik|thermik|halle|gauge-data|EDSF|Edsf|edsf-|Hotzenwald|HST_01|lgh-platz|LSZK|Lszk|FGZO|Speck/;
  const erlaubt = [
    /^\s*<a href="http:\/\/www\.lgh-platz\.de\/cam\/cam61\.jpg" target="_blank" rel="noopener">Hütten EDSF – Start Piste 11<\/a>$/,
    /^\s*<img class="live-cam" data-src="https:\/\/wsrv\.nl\/\?url=www\.lgh-platz\.de\/cam\/cam61\.jpg" [^>]*alt="Flugplatz Hütten, Start Piste 11">$/,
    /^\s*<a href="https:\/\/www\.ziis\.de\/cam\/current_WE\.jpg" target="_blank" rel="noopener">Rickenbach – Hotzenwald<\/a>$/,
    /^\s*<img class="live-cam" data-src="https:\/\/wsrv\.nl\/\?url=www\.ziis\.de\/cam\/current_WE\.jpg" [^>]*alt="Rickenbach im Hotzenwald">$/,
    // «Schweizerhalle» ist der Industriestandort bei Pratteln, keine Halle der Vorlage
    /^\s*<img class="live-cam" data-src="https:\/\/wsrv\.nl\/\?url=bussimmobilien\.roundshot\.com\/cams\/943\/medium" [^>]*alt="Pratteln, Blick nach Nordosten über Schweizerhalle zum Dinkelberg und Richtung Herten">$/
  ];
  // seit Paket 2 (08.12.2026): Kern und Stil des Zeitstrahls sind in allen drei Dashboards wortgleich (SHA in
  // tests/paket2-kern.test.js) und nennen das Thermikband der anderen Plätze; sie zählen hier nicht als Reste
  const zeilen = SRC.split('\n');
  const block = (a, b) => { const i = zeilen.indexOf(a), j = zeilen.indexOf(b); assert.ok(i > 0 && j > i, a); return [i, j]; };
  const geteilt = [block('    /* ── Paket-2-Stil (in allen drei Dashboards wortgleich, Test mit SHA-256) ── */', '    /* ── Ende Paket-2-Stil ── */'),
    block('    // ── Paket-2-Kern (in allen drei Dashboards wortgleich, Test mit SHA-256) ──', '    // ── Ende Paket-2-Kern ──')];
  const treffer = zeilen.map((l, i) => [i + 1, l]).filter(([n, l]) => re.test(l) && !geteilt.some(([a, b]) => n - 1 >= a && n - 1 <= b));
  treffer.forEach(([n, l]) => assert.ok(erlaubt.some((r) => r.test(l)), 'Zeile ' + n + ': ' + l.trim()));
  assert.equal(treffer.length, 5);
  // weitere Reste der Vorlagen
  ['Hütten-Hotzenwald', 'Wetterstation EDSF', 'cloudbasevalue', 'thermik-card', 'loadThermik', 'AI_TH_STUFE', 'aiMeter', 'AI_ELEV_M',
    'lock-overlay', 'Flugzeughalle', 'Europe/Zurich', 'Pfäffikon', 'LSMD', '47.633', '7.941', 'p11', 'p29', '@@'].forEach((x) => {
    assert.ok(!SRC.includes(x), x);
  });
  // Höhen in Fuss: keine Höhenangabe in m auf der Seite (Strecken, Sicht, Regen bleiben metrisch)
  assert.ok(!/\d(?:&nbsp;|\s)?m(?:&nbsp;|\s)MSL|m MSL'|' m über/.test(OHNE_BLOB), 'Höhe in m');
  assert.ok(SRC.includes('EDTR – Flugplatz Herten-Rheinfelden · 925 ft MSL'));
  // Lokalzeit Herten, Koordinaten EDTR überall
  // seit Paket 1 (08.12.2026) schreibt nur noch renderSun die Sonnenzeile (vorher auch renderAll): zwei Aufrufe; seit
  // Paket 2 (08.12.2026) der dritte in p2Tag (Tagesgrenzen im Zeitstrahl)
  assert.deepEqual([...SRC.matchAll(/calcSunTimes\(([^)]*)\)/g)].map((m) => m[1]).filter((a) => a !== 'lat, lon'),
    ['47.5600, 7.7483', '47.5600, 7.7483', '47.5600, 7.7483']);
  assert.ok(SRC.includes("    var P1 = { site: 'edtr', tz: 'Europe/Berlin', rwy: { deg: 62, lo: '06', hi: '24' }, ms: 15000,"), 'Speicher edtr-p1-…');
  assert.ok(SRC.includes("'?latitude=47.5600&longitude=7.7483' +") && SRC.includes('&timezone=Europe%2FBerlin'));
  // localStorage-Schlüssel nur edtr-…
  const keys = [...SRC.matchAll(/store(?:Get|Set)\('([^']+)'/g)].map((m) => m[1]).concat([/AI_SEEN_KEY = '([^']+)'/.exec(SRC)[1]]);
  assert.ok(keys.length >= 6 && keys.every((k) => k.startsWith('edtr-')), keys.join(', '));
  // Texte: Schweizer Rechtschreibung (ß nur in Zeichenklassen regulärer Ausdrücke)
  assert.ok(!/ß/.test(SRC.replace(/\[[^\]\n]*\]/g, '')), 'ß im Text');
});

test('index.html: nur LF, ohne BOM, Inline-Skripte syntaktisch gültig', () => {
  const buf = fs.readFileSync(path.join(ROOT, 'index.html'));
  assert.notEqual(buf[0], 0xef, 'BOM');
  assert.equal(buf.indexOf(13), -1, 'CR in der Datei');
  const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g;
  let m, n = 0;
  while ((m = re.exec(SRC))) { n++; assert.doesNotThrow(() => new Function(m[1]), 'Skript ' + n); }
  assert.equal(n, 2);
});

/* ── Rauchtest: Hauptskript in einem nachgebauten DOM ──
   Jede id der Seite bekommt ein einfaches Element; querySelectorAll liefert nichts (Kameras und Menü sind oben geprüft).
   fetch liefert die Testdaten (data/ai_status.json: opts.ai, ohne Angabe HTTP 404). Geprüft: kein Fehler, Schnittstelle
   und Anzeige gesetzt, Zustand des Knopfs «Briefing». */
const MAIN_SCRIPT = /<script>\n  \(function \(\) \{([\s\S]*?)<\/script>\n\n  <!-- Start-\/Landestreckenrechner/.exec(SRC);
function smoke(opts) {
  opts = opts || {};
  const ids = {};
  for (const m of SRC.slice(0, SRC.indexOf('<script>')).matchAll(/<([a-z0-9]+)\b([^>]*?)\bid="([^"]+)"([^>]*)>/g)) {
    ids[m[3]] = { tag: m[1], hidden: /(?:^|\s)hidden(?:\s|$)/.test(m[4]) };
  }
  const els = {};
  function elem(id) {
    const attrs = {}, cls = new Set();
    let html = '';
    const e = {
      id, tagName: ((ids[id] && ids[id].tag) || 'div').toUpperCase(), hidden: !!(ids[id] && ids[id].hidden),
      textContent: '', title: '', dataset: {}, style: { setProperty() {} },
      get innerHTML() { return html; }, set innerHTML(v) { html = String(v); },
      classList: {
        add: (...c) => c.forEach((x) => cls.add(x)), remove: (...c) => c.forEach((x) => cls.delete(x)), contains: (c) => cls.has(c),
        toggle: (c, f) => { const on = f === undefined ? !cls.has(c) : !!f; if (on) cls.add(c); else cls.delete(c); return on; }
      },
      setAttribute: (n, v) => { attrs[n] = String(v); }, getAttribute: (n) => (n in attrs ? attrs[n] : null), removeAttribute: (n) => { delete attrs[n]; },
      addEventListener() {}, appendChild() {}, focus() {}, scrollIntoView() {}, closest: () => null,
      querySelector: () => elem(null), querySelectorAll: () => []
    };
    return e;
  }
  const document = {
    hidden: false, readyState: 'complete', head: elem(null), body: elem(null), documentElement: elem(null),
    getElementById: (id) => (Object.prototype.hasOwnProperty.call(ids, id) ? (els[id] = els[id] || elem(id)) : null),
    querySelectorAll: () => [], querySelector: () => null, getElementsByClassName: () => [], addEventListener() {},
    createElement: () => elem(null)
  };
  const fetched = [], errors = [];
  const console = { warn: (...a) => errors.push('warn ' + a.join(' ')), error: (...a) => errors.push('error ' + a.join(' ')), log() {} };
  const resp = (body, ok) => Promise.resolve({ ok: ok !== false, status: ok === false ? 404 : 200,
    json: () => Promise.resolve(typeof body === 'string' ? JSON.parse(body) : clone(body)), text: () => Promise.resolve(String(body)) });
  const fetch = (url) => {
    fetched.push(url);
    if (url === 'https://data.geo.admin.ch/ch.meteoschweiz.ogd-smn/moe/ogd-smn_moe_t_now.csv') return opts.moe === null ? Promise.reject(new Error('aus')) : resp(opts.moe || MOE_CSV);
    if (url === 'https://data.geo.admin.ch/ch.meteoschweiz.messwerte-aktuell/VQHA80.csv') return opts.vq === null ? Promise.reject(new Error('aus')) : resp(opts.vq || VQ_CSV);
    if (url.startsWith('data/metar_taf.json?t=')) return opts.metar === null ? resp('', false) : resp(opts.metar || METAR_TAF);
    if (url.startsWith('data/cam-status.json?t=')) return resp({});
    if (url.startsWith('data/ai_status.json?t=')) return opts.ai === undefined ? resp('', false) : resp(opts.ai);
    // Platzstation (seit 02.12.2026): ohne opts.station wie bisher kein Netz, null = HTTP 404, sonst der Dateitext
    if (url.startsWith('data/station.json?t=') && opts.station !== undefined) return opts.station === null ? resp('', false) : resp(opts.station);
    return Promise.reject(new Error('kein Netz: ' + url));
  };
  const perfCalls = [];
  const window = { console, matchMedia: () => ({ matches: false }), open() {}, addEventListener() {},
    EdtrPerf: { update: (wx) => perfCalls.push(wx) } };
  class FakeDate extends Date { constructor(...a) { if (a.length) super(...a); else super(NOW); } static now() { return NOW; } }
  const env = {
    window, document, fetch, console, Date: FakeDate, setInterval: () => 0, setTimeout: () => 0, clearTimeout() {},
    // seit Paket 1 (08.12.2026) wahlweise mit Speicher (opts.store: getItem/setItem/removeItem)
    IntersectionObserver: class { observe() {} }, localStorage: opts.store || { getItem: () => null, setItem() {}, removeItem() {} },
    requestAnimationFrame: () => 0, Image: class {}, Blob: class {}, URL: { createObjectURL: () => 'blob:x' }
  };
  new Function(...Object.keys(env), '(function () {' + MAIN_SCRIPT[1])(...Object.values(env));
  return { window, document, els, fetched, errors, perfCalls };
}
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); };
// Text der «Jetzt»-Zeile (Paket 1) aus der Ampelleiste, ohne Tags (seit der Nachbesserung leer); Speicher für den
// Rauchtest mit localStorage
function jetztText(h) { const m = /<div class="brf-jetzt[^"]*">(.*?)<\/div>/.exec(h); return m ? m[1].replace(/<[^>]*>/g, '') : ''; }
function mapStore() {
  const m = new Map();
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
}

test('Rauchtest: Hauptskript läuft ohne Fehler, setzt EDTR_WX, Ampel, METAR/TAF; data/ai_status.json fehlt, leer, kaputt oder voll', async () => {
  assert.ok(MAIN_SCRIPT, 'Hauptskript nicht gefunden');
  const rejections = [];
  const onRej = (e) => rejections.push(e);
  process.on('unhandledRejection', onRej);
  try {
    const s = smoke();
    await settle();
    assert.deepEqual(s.errors, []);
    assert.equal(s.window.EDTR_WX.src, 'moe');
    assert.deepEqual(s.perfCalls, [s.window.EDTR_WX], 'Rechner genau einmal informiert');
    assert.ok(s.els['wx-content'].innerHTML.includes('MeteoSchweiz Möhlin, 10&nbsp;km östlich des Platzes:'));
    assert.ok(s.els['metar-content'].innerHTML.includes('>METAR LFSB:</a>') && s.els['metar-content'].innerHTML.includes('class="taf-line"'));
    assert.equal(s.els['metar-lage'].textContent, ' · rund 17 km west-nordwestlich');
    // Nachbesserung Paket 1 (08.12.2026): wieder der Wind-Chip mit Zusatz wie vor Paket 1, keine «Jetzt»-Zeile; Sonnenzeile
    // mit «Flugtag bis»
    assert.ok(s.els['briefing-bar'].innerHTML.includes('brf-chip"><span class="brf-dot" style="background:#10b981"></span>Böen 5 kt (Möhlin)</span>'),
      s.els['briefing-bar'].innerHTML);
    assert.equal(jetztText(s.els['briefing-bar'].innerHTML), '', 'keine «Jetzt»-Zeile');
    assert.ok(s.els['sunrise-bar'].textContent.startsWith('☀ Aufgang '));
    assert.ok(/ · Flugtag bis \d\d:\d\d, beendet$/.test(s.els['sunrise-bar'].textContent), s.els['sunrise-bar'].textContent);
    // Etappe 2: das Briefing wird geladen; fehlt die Datei (404), bleibt es still im Zustand «noch keines vorhanden»
    assert.ok(s.fetched.some((u) => u.startsWith('data/ai_status.json?t=')), 'KI-Briefing wird geladen');
    assert.equal(s.els['ai-toggle'].title, 'Briefing, noch keines vorhanden');
    assert.ok(s.fetched.includes('https://data.geo.admin.ch/ch.meteoschweiz.ogd-smn/moe/ogd-smn_moe_t_now.csv'), 'ohne ?t= (CDN-Cache)');
    assert.ok(s.fetched.some((u) => u.startsWith('https://api.open-meteo.com/v1/forecast?latitude=47.5600&longitude=7.7483&')));
    assert.ok(!s.fetched.some((u) => /gauge-data|thermik|temperature_850hPa/.test(u)), s.fetched.join('\n'));
    // Rückfall: Möhlin nicht erreichbar, VQHA80 ohne Möhlin
    const b = smoke({ moe: null, vq: ohneZeilen(VQ_CSV, /^MOE;/) });
    await settle();
    assert.deepEqual([b.errors, b.window.EDTR_WX.src], [[], 'bas']);
    assert.ok(b.els['briefing-bar'].innerHTML.includes('Böen 1 kt (Basel)'), b.els['briefing-bar'].innerHTML);
    // alles aus: keine Fehler, leere Schnittstelle, METAR-Karte mit Hinweis
    const n = smoke({ moe: null, vq: null, metar: null });
    await settle();
    assert.deepEqual(n.errors, []);
    assert.deepEqual(n.window.EDTR_WX, EMPTY);
    assert.deepEqual(n.perfCalls, [EMPTY]);
    assert.ok(n.els['metar-content'].innerHTML.includes('METAR und TAF Basel sind zurzeit nicht verfügbar.'));
    // leere Datei aus dem Repo ({}), kaputte Datei, JSON-Liste: kein Fehler, «noch keines vorhanden»
    for (const ai of [{}, 'kaputt{', [1, 2], null]) {
      const k = smoke({ ai });
      await settle();
      assert.deepEqual(k.errors, [], JSON.stringify(ai));
      assert.equal(k.els['ai-toggle'].title, 'Briefing, noch keines vorhanden', JSON.stringify(ai));
    }
    // ein Briefing von vor 5 min: Knopf mit Lage und Uhrzeit
    const g = new Date(NOW - 5 * MIN).toISOString();
    const v = smoke({ ai: { ok: true, generated_at_utc: g, attempted_at_utc: g, briefing: { lage: 'gut', headline: 'x', text: 'y' } } });
    await settle();
    assert.deepEqual(v.errors, []);
    assert.ok(/^Briefing, Flugwetter gut, Stand \d{2}:\d{2}$/.test(v.els['ai-toggle'].title), v.els['ai-toggle'].title);
    // Paket 1: mit Speicher. Der erste Start füllt ihn; der zweite ohne Netz zeigt den Stand schon vor dem ersten Abruf
    // und danach ohne Fehler, mit «Keine Verbindung»
    const store = mapStore();
    const m1 = smoke({ store, station: stationTxt(T_P, ST_LIST) });
    await settle();
    assert.deepEqual(m1.errors, []);
    for (const k of ['cam', 'moe', 'smn', 'station', 'metar']) assert.ok(store.m.has('edtr-p1-' + k), k);
    const m2 = smoke({ store, moe: null, vq: null, metar: null, station: null });
    assert.equal(m2.window.EDTR_WX.src, 'platz', 'vor dem ersten Abruf aus dem Speicher');
    await settle();
    assert.deepEqual(m2.errors, []);
    assert.deepEqual([m2.window.EDTR_WX.src, m2.window.EDTR_WX.time], ['platz', T_P]);
    assert.ok(m2.els['wx-content'].innerHTML.includes('Wetterstation am Platz (LSG Südwest):'));
    assert.ok(m2.els['metar-content'].innerHTML.includes('>METAR LFSB:</a>'), 'METAR/TAF aus dem Speicher');
    assert.ok(m2.els['briefing-bar'].innerHTML.includes('<div class="brf-netz">⚠ Keine Verbindung – Stand '), m2.els['briefing-bar'].innerHTML);
    assert.equal(rejections.length, 0, rejections.map(String).join('\n'));
  } finally {
    process.removeListener('unhandledRejection', onRej);
  }
});

// Fenster «Ampel erklärt» und «KI-Briefing» (05.12.2026): Die Karte ist eine Flex-Spalte, die Titelzeile mit dem × bleibt
// stehen, nur .brf-modal-body scrollt; am Ende des Inhalts steht zusätzlich ein Knopf «Schliessen». Die Knöpfe liegen
// ausserhalb von #brf-modal-content und #ai-modal-content, weil openBrfModal und renderAiModal deren innerHTML neu setzen.
test('Detail-Fenster: Titelzeile fest, eigener Scrollbereich, Knopf «Schliessen» ausserhalb des neu gesetzten Inhalts', () => {
  const H = SRC.replace(/\r\n/g, '\n');
  const rule = (sel) => {
    const parts = H.split('\n    ' + sel + ' {');
    assert.equal(parts.length, 2, 'CSS-Regel fehlt oder ist doppelt: ' + sel);
    return parts[1].slice(0, parts[1].indexOf('}'));
  };
  const cardCss = rule('.brf-modal-card');
  assert.ok(!/overflow-y/.test(cardCss) && !/padding/.test(cardCss), cardCss);
  assert.ok(cardCss.includes('max-height: 86vh;') && cardCss.includes('display: flex; flex-direction: column; overflow: hidden;'), cardCss);
  const h3Css = rule('.brf-modal-card h3');
  assert.ok(h3Css.includes('flex: none;') && h3Css.includes('padding: 12px 20px 10px;') && !/sticky/.test(h3Css), h3Css);
  assert.ok(h3Css.includes('border-bottom: 1px solid var(--card-border);'), h3Css);
  const bodyCss = rule('.brf-modal-body');
  assert.ok(bodyCss.includes('flex: 1 1 auto; min-height: 0; overflow-y: auto;'), bodyCss);
  assert.ok(bodyCss.includes('overscroll-behavior: contain;') && bodyCss.includes('padding: 6px 20px 18px;'), bodyCss);
  assert.ok(H.includes('\n    .brf-modal-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; margin-top: 14px; }\n'));
  assert.ok(H.includes('\n    #ai-modal .brf-modal-card { max-width: 640px; }\n'));

  [['brf-modal', 'closeBrfModal'], ['ai-modal', 'closeAiModal'], ['da-modal', 'closeDaModal']].forEach(([id, fn]) => {
    const a = H.indexOf('<div class="brf-modal" id="' + id + '"');
    assert.ok(a >= 0 && H.indexOf('<div class="brf-modal" id="' + id + '"', a + 1) < 0, id);
    const blk = H.slice(a, H.indexOf('\n  </div>\n', a));
    const pos = (s) => {
      const i = blk.indexOf(s);
      assert.ok(i >= 0 && blk.indexOf(s, i + 1) < 0, id + ': fehlt oder doppelt: ' + s);
      return i;
    };
    const order = [
      '<button class="lightbox-close" id="' + id + '-close" type="button" aria-label="Schliessen">×</button>',
      '</h3>\n      <div class="brf-modal-body">\n',
      // leer und sofort geschlossen: der Knopf «Schliessen» kann nicht darin liegen
      '        <div id="' + id + '-content"></div>\n',
      '        <div class="brf-note">',
      '        <div class="brf-modal-actions">\n',
      '          <button class="top-btn" id="' + id + '-close2" type="button">Schliessen</button>\n        </div>\n      </div>\n    </div>'
    ].map(pos);
    assert.deepEqual(order.slice().sort((x, y) => x - y), order, id + ': Reihenfolge');
    assert.ok(blk.endsWith('</button>\n        </div>\n      </div>\n    </div>'), id + ': nach der Knopfzeile nichts mehr');
    assert.ok(!/style="text-align:center/.test(blk), id);
    // verdrahtet: × und «Schliessen» rufen dieselbe Funktion
    [id + '-close', id + '-close2'].forEach((b) => {
      assert.equal(H.split("      document.getElementById('" + b + "').addEventListener('click', " + fn + ');\n').length, 2, b);
    });
  });
  const brfBlk = H.slice(H.indexOf('<div class="brf-modal" id="brf-modal"'), H.indexOf('<div class="brf-modal" id="ai-modal"'));
  assert.ok(brfBlk.includes('        <div class="brf-modal-actions">\n          <button class="top-btn" id="brf-modal-wx" type="button">Alle Wetterdetails öffnen</button>\n' +
    '          <button class="top-btn" id="brf-modal-close2" type="button">Schliessen</button>\n'));

  // beim Öffnen oben beginnen; beim Nachladen (renderAiModal) nicht springen
  const fnSrc = (from, to) => { const i = H.indexOf(from); assert.ok(i >= 0, from); const j = H.indexOf(to, i); assert.ok(j > i, to); return H.slice(i, j); };
  const top = "      m.classList.add('open');\n      var sb = m.querySelector('.brf-modal-body'); if (sb) sb.scrollTop = 0;\n      document.body.style.overflow = 'hidden';\n";
  assert.equal(fnSrc('    function openBrfModal() {', '    function closeBrfModal() {').split(top).length, 2, 'openBrfModal');
  assert.equal(fnSrc('    function openAiModal() {', '    function closeAiModal() {').split(top).length, 2, 'openAiModal');
  assert.ok(!/scrollTop/.test(fnSrc('    function renderAiModal() {', '    function aiModalOpen() {')), 'renderAiModal');
  assert.equal(fnSrc('    function openDaModal() {', '    function closeDaModal() {').split(top).length, 2, 'openDaModal');   // Rechenweg Dichtehöhe, seit 28.12.2026
  assert.ok(!/scrollTop/.test(fnSrc('    function renderDaModal() {', '    function daModalOpen() {')), 'renderDaModal');
  assert.equal(H.split('scrollTop = 0').length, 4, 'scrollTop nur in den drei Öffnen-Funktionen');
});
