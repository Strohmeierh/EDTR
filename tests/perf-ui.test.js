// Anzeigetests für den Start-/Landestreckenrechner EDTR (perf/perf-ui.js VERSION 1, Fork der Anzeige VERSION 11 aus dem
// Repo HST_01): Adapter für window.EDTR_WX (MeteoSchweiz Möhlin, Ersatzquelle Basel/Binningen ohne Rechnung), Schalter
// USE_REMOTE_WIND in beiden Stellungen (ausgeliefert true: Wind aus Möhlin angerechnet, Entscheid des Benutzers vom
// 01.12.2026), Nässe bei Regen in Möhlin in der letzten Stunde, Kartentexte, Rechenweg mit Tabellenausschnitt,
// Gewichtsfeld, Fehlertexte, Formate (deutsch) und der Browserteil boot() mit nachgebautem window/document.
// Sollwerte der Strecken aus der Handrechnung (tests/perf-edtr-daten.test.js, exakte Brüche), nicht aus dem Rechenkern.
// Aufruf im Repo-Root: node --test
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const ui = require(path.join(ROOT, 'perf', 'perf-ui.js'));
const core = require(path.join(ROOT, 'perf', 'perf.js'));
const H = require('./helpers/p2008-hand.js');
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const P2008 = readJson('perf/aircraft/p2008.json');
const C172S = readJson('perf/aircraft/c172s.json');
const AF = readJson('perf/airfields/edtr.json');
const INDEX_RAW = readJson('perf/aircraft/index.json');
const LIST = ui.parseIndex(INDEX_RAW).list;
const clone = (o) => JSON.parse(JSON.stringify(o));

// 01.12.2026, 11:00 Uhr in Herten (MEZ)
const NOW = Date.UTC(2026, 11, 1, 10, 0);
const MIN = 60000;

// Referenzfall: QNH 1013,25 (Druckhöhe = Platzhöhe 925 ft), 15 °C, 240° / 10 kt (Piste 24 mit 9 kt), kein Regen.
// Handrechnung: Start 205/393 m, Landung 239/589 m; ohne Wind (Schalter aus, windstill) Start 255/443 m, Landung 300/649 m.
function wxMoe(over) {
  return Object.assign({
    src: 'moe', srcLabel: 'MeteoSchweiz Möhlin (10 km)', time: NOW - 5 * MIN, ageMin: 5, stale: false,
    windKt: 10, windDir: 240, gustKt: 16, tempC: 15, dewC: 8, humPct: 63, qnhHpa: 1013.25, qfeHpa: 980.1,
    rainMmH: 0, rain1hMm: 0
  }, over);
}
function ctxOf(wx, over) {
  return Object.assign({ dataState: 'ready', list: LIST, aircraft: P2008, airfield: AF, wx, nowMs: NOW, detailsOpen: false, afmTag: false }, over);
}
const render = (wx, over) => ui.renderHtml(ctxOf(wx, over));
const parts = (wx, over) => ui.renderParts(ctxOf(wx, over));
// Sichtbarer Text: Tags weg, Entities auflösen, Leerraum zusammenfassen
function text(html) {
  return html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ');
}
function block(html, id) {
  const start = html.indexOf('<section class="perf-block" aria-label="Piste ' + id + '">');
  if (start < 0) return null;
  return html.slice(start, html.indexOf('</section>', start) + 10);
}
function details(html) {
  const a = html.indexOf('<details class="perf-details"');
  return a < 0 ? null : html.slice(a, html.indexOf('</details>', a) + 10);
}
function assertClean(html, label) {
  ['NaN', 'undefined', 'null', 'Infinity', '[object'].forEach((w) => assert.ok(!html.includes(w), (label || '') + ': enthält ' + w));
}
function assertNoResult(html, label) {
  ['perf-grid', 'perf-table', 'perf-block', 'perf-details', 'perf-meas', '&nbsp;m<'].forEach((w) => {
    assert.ok(!html.includes(w), (label || '') + ': Ergebnisblock (' + w + ')');
  });
  assert.ok(html.includes('class="perf-foot"'), (label || '') + ': Fusszeile fehlt');
}
const has = (html, s) => text(html).includes(s);
// Herkunft des Winds unter der Messwertzeile: mit angerechnetem Gegenwind in der Hinweisfarbe (perf-note, gelb), sonst
// (windstill, ohne Richtung, quer) gedämpft (perf-hint)
const REMOTE_TEXT = 'Wind gemessen in Möhlin, 10 km östlich – am Platz kann er abweichen.';
const REMOTE_NOTE = '<div class="perf-note">' + REMOTE_TEXT + '</div>';
const REMOTE_MUTED = '<div class="perf-hint">' + REMOTE_TEXT + '</div>';

/* Tabellenausschnitte des Rechenwegs im Kurzformat «Kopf ‖ Spalten ‖ Zeile: Zellen ‖ …»; [x] = blaue Linie, *a/b* =
   Schnittpunkt (fett), ~ = leere blaue Zelle, ~a/b = Tabellenwert auf der blauen Linie, a/b = übriger Tabellenwert (oben
   Rollstrecke, unten über 15 m). Streng: Kopf, Zeilen und Zellen müssen genau einer dieser Formen entsprechen. */
const AFM_TABLE = /<tr class="perf-steps-afm"><td colspan="3">((?:<table class="perf-afm">[\s\S]*?<\/table>)+)<\/td><\/tr>/g;
function afmGrids(html) {
  const out = [];
  for (const row of html.matchAll(AFM_TABLE)) {
    row[1].split('</table>').slice(0, -1).forEach((t) => {
      const m = /^<table class="perf-afm"><thead><tr><th class="perf-afm-cap" scope="col">([^<]*)<\/th>((?:<th scope="col"(?: class="perf-afm-in")?>[^<]*<\/th>)+)<\/tr><\/thead><tbody>((?:<tr>[\s\S]*?<\/tr>)+)<\/tbody>$/.exec(t);
      assert.ok(m, 'Ausschnitt: ' + t);
      const cols = [...m[2].matchAll(/<th scope="col"( class="perf-afm-in")?>([^<]*)<\/th>/g)].map((c) => (c[1] ? '[' + text(c[2]).trim() + ']' : text(c[2]).trim()));
      const rows = m[3].split('</tr>').slice(0, -1).map((r) => {
        const rm = /^<tr><th scope="row"( class="perf-afm-in")?>([^<]*)<\/th>((?:<td(?: class="perf-afm-(?:in|x)")?>[^<]*(?:<span class="perf-afm-2">[^<]*<\/span>)?<\/td>)+)$/.exec(r);
        assert.ok(rm, 'Zeile: ' + r);
        const cells = [...rm[3].matchAll(/<td( class="perf-afm-(in|x)")?>([^<]*)(?:<span class="perf-afm-2">([^<]*)<\/span>)?<\/td>/g)].map((c) => {
          if (c[3] === '' && c[4] === undefined) { assert.equal(c[2], 'in', 'leer nur auf der blauen Linie: ' + r); return '~'; }
          assert.ok(c[3] !== '' && c[4] !== undefined && c[4] !== '', 'Zelle: ' + r);
          const v = c[3] + '/' + c[4];
          return c[2] === 'x' ? '*' + v + '*' : (c[2] === 'in' ? '~' : '') + v;
        });
        assert.equal(cells.length, cols.length, 'Zellen je Zeile: ' + r);
        return (rm[1] ? '[' + text(rm[2]).trim() + ']' : text(rm[2]).trim()) + ': ' + cells.join(' | ');
      });
      out.push([text(m[1]).trim() + ' ‖ ' + cols.join(' | ')].concat(rows).join(' ‖ '));
    });
  }
  assert.equal((html.match(/<table class="perf-afm">/g) || []).length, out.length, 'Ausschnitte ausserhalb der Zeile perf-steps-afm');
  return out;
}
const AFM_LEGEND = 'AFM-Tabelle in m: oben Rollstrecke, unten über 15 m, blau die Eingabe oder der abgelesene Wert';
// Landung (VERSION 5): ihre Legende
const AFM_LEGEND_LDG = 'AFM-Tabelle in m: oben Rollstrecke, unten gesamt ab 15 m Höhe, blau die Eingabe oder der abgelesene Wert';
// Spaltentitel direkt über der ersten Wertzeile (VERSION 6), als Text und als HTML
const COLS_START = 'Rollstrecke über 15 m ', COLS_LDG = 'Rollstrecke gesamt ab 15 m Höhe ';
const colsHtml = (t) => '<tr class="perf-steps-cols"><td></td><th scope="col">Rollstrecke</th><th scope="col">' + t + '</th></tr>';
const GRID_START_650 = '0 °C | [15,0 °C] | 25 °C ‖ 0 ft: 187/328 | ~ | 231/401 ‖ [925 ft]: ~ | *231,345/402,14* | ~ ‖ 1.000 ft: 204/356 | ~ | 252/437';
const GRID_LANDING = ' ‖ 0 °C | [15,0 °C] | 25 °C ‖ 0 ft: 164/373 | ~ | 179/388 ‖ [925 ft]: ~ | *179,105/388,105* | ~ ‖ 1.000 ft: 170/379 | ~ | 186/395';

/* ── Adapter window.EDTR_WX ────────────────────────────────── */

test('adaptEdtrWx: gültige Werte von MeteoSchweiz Möhlin, Böe nur Anzeige, Regen als Stundensumme und Rate', () => {
  const a = ui.adaptEdtrWx(wxMoe({ rainMmH: 1.2, rain1hMm: 0.6 }), NOW);
  assert.equal(a.ok, true);
  assert.deepEqual(a.wx, { tempC: 15, qnhHpa: 1013.25, windDirTrue: 240, windKt: 10 });
  assert.deepEqual([a.gustKt, a.rainMmH, a.rain1hMm, a.srcLabel, a.ageMin], [16, 1.2, 0.6, 'MeteoSchweiz Möhlin (10 km)', 5]);
  [null, undefined, 'x', NaN, -1].forEach((g) => {
    const b = ui.adaptEdtrWx(wxMoe({ gustKt: g }), NOW);
    assert.equal(b.ok, true, 'Böe ' + g);
    assert.equal(b.gustKt, null);
  });
  [[null, null], [undefined, null], ['0.4', null], [-0.1, null], [0, 0], [2.5, 2.5], [NaN, null]].forEach(([v, exp]) => {
    assert.equal(ui.adaptEdtrWx(wxMoe({ rainMmH: v }), NOW).rainMmH, exp, 'Rate ' + v);
    assert.equal(ui.adaptEdtrWx(wxMoe({ rain1hMm: v }), NOW).rain1hMm, exp, 'Stunde ' + v);
  });
});

test('adaptEdtrWx: nur Möhlin (src «moe»), frisch und vollständig; Ersatzquelle Basel/Binningen rechnet nicht; Alter selbst gerechnet', () => {
  const code = (w) => ui.adaptEdtrWx(w, NOW).code;
  assert.equal(code(undefined), 'no-data');
  assert.equal(code('x'), 'no-data');
  ['edsf', 'pfa', 'speck', null, undefined, 'MOE', 'Moe', ''].forEach((src) => assert.equal(code(wxMoe({ src })), 'no-source', 'src ' + src));
  assert.equal(code(wxMoe({ src: 'bas' })), 'source-bas');
  assert.equal(code(wxMoe({ time: null })), 'no-time');
  assert.equal(code(wxMoe({ time: '2026-12-01' })), 'no-time');
  assert.equal(code(wxMoe({ stale: true })), 'stale');
  assert.equal(code(wxMoe({ time: NOW - 46 * MIN, ageMin: 0, stale: false })), 'stale');
  assert.equal(ui.adaptEdtrWx(wxMoe({ time: NOW - 45 * MIN, ageMin: 99 }), NOW).ok, true);
  assert.equal(ui.adaptEdtrWx(wxMoe({ time: NOW + 6 * MIN }), NOW).future, true);
  assert.equal(ui.adaptEdtrWx(wxMoe({ time: NOW + 4 * MIN }), NOW).ok, true);
  assert.deepEqual(ui.adaptEdtrWx(wxMoe({ qnhHpa: null, windKt: '8' }), NOW).fields, ['qnhHpa', 'windKt']);
  assert.deepEqual(ui.adaptEdtrWx(wxMoe({ tempC: '5,6' }), NOW).fields, ['tempC']);
  assert.deepEqual(ui.adaptEdtrWx(wxMoe({ windDir: '240' }), NOW).fields, ['windDir']);
  [[null, 8], [undefined, 2]].forEach(([dir, kt]) => {
    const w = wxMoe({ windKt: kt });
    if (dir === undefined) delete w.windDir; else w.windDir = dir;
    assert.equal(ui.adaptEdtrWx(w, NOW).wx.windDirTrue, null);
  });
  // Karte und Kurzzeile bei der Ersatzquelle: kein Wert, eigener Text
  const p = parts(wxMoe({ src: 'bas', srcLabel: 'MeteoSchweiz Basel/Binningen (Ersatz)' }));
  assert.equal(p.kind, 'no-wx');
  assert.ok(has(p.body, 'Nur Ersatzwerte aus Basel/Binningen – keine Berechnung.'), text(p.body));
  assertNoResult(p.body, 'Ersatzquelle');
});

/* ── Schalter USE_REMOTE_WIND ──────────────────────────────── */

test('Schalter USE_REMOTE_WIND ausgeliefert true: Wind aus Möhlin angerechnet, nur die Gegenwindpiste, Hinweis unter der Messwertzeile', () => {
  // Entscheid des Benutzers vom 01.12.2026 (Rückfrage R1): angerechnet wie an den anderen Plätzen
  assert.equal(ui.USE_REMOTE_WIND, true);
  const spy = [];
  const orig = core.compute;
  let p, q;
  try {
    core.compute = (ac, af, inp) => { spy.push([inp.windKt, inp.windDirTrue]); return orig(ac, af, inp); };
    // ohne Angabe im Kontext gilt die ausgelieferte Stellung
    p = ui.renderParts({ dataState: 'ready', list: LIST, aircraft: P2008, airfield: AF, wx: wxMoe(), nowMs: NOW });
    q = parts(wxMoe(), { remoteWind: true });
  } finally {
    core.compute = orig;
  }
  // je renderParts zwei Rechnungen: mit dem Wind aus Möhlin und (Kippfall-Prüfung) ohne Wind
  assert.deepEqual(spy, [[10, 240], [0, null], [10, 240], [0, null]], 'der Kern bekommt den Wind aus Möhlin');
  assert.equal(p.body, q.body);
  assert.equal(p.teaser, q.teaser);
  assert.equal(block(p.body, '06'), null, 'Rückenwindpiste nicht gezeigt');
  assert.ok(has(block(p.body, '24'), 'Piste 24 · Gegenwind 9 kt (Möhlin) Rollstrecke über 15 m verfügbar Start 205 m 393 m 575 m Landung 239 m 589 m gesamt ab 15 m Höhe 405 m'), text(p.body));
  // woher der Wind stammt: Messwertzeile mit der Station, darunter immer der Hinweis (nicht nur im Rechenweg), angerechnet
  // in der Hinweisfarbe
  const meas = /<div class="perf-meas">(.*?)<\/div>/.exec(p.body);
  assert.equal(text(meas[1]).trim(), 'MeteoSchweiz Möhlin (10 km) 10:55 (vor 5 min): 15,0 °C · QNH 1013,3 hPa · Wind 240°/10,0 kt, Böen 16 kt · Druckhöhe 925 ft');
  assert.ok(p.body.includes('<div class="perf-meas">' + meas[1] + '</div>' + REMOTE_NOTE), 'Hinweis direkt unter der Messwertzeile');
  assert.ok(p.body.indexOf(REMOTE_NOTE) < p.body.indexOf('<details'), 'ausserhalb des Rechenwegs');
  assert.ok(!p.body.includes(REMOTE_MUTED), 'nicht gedämpft');
  assert.ok(!has(p.body, 'nicht angerechnet') && !has(p.teaser, 'angerechnet'), 'kein «nicht angerechnet»');
  // auch windstill, ohne Richtung und bei Wind quer: Hinweis zur Messung in Möhlin, gedämpft (kein Wind angerechnet)
  [wxMoe({ windKt: 0.6 }), wxMoe({ windDir: null, windKt: 2 }), wxMoe({ windDir: 152, windKt: 12 })].forEach((w) => {
    const b = parts(w).body;
    assert.ok(b.includes(REMOTE_MUTED) && !b.includes(REMOTE_NOTE), JSON.stringify(w));
  });
  // ohne Ergebnis kein Hinweis
  [wxMoe({ stale: true }), wxMoe({ windDir: null, windKt: 6 })].forEach((w) => assert.ok(!has(parts(w).body, REMOTE_TEXT), JSON.stringify(w)));
});

test('Schalter USE_REMOTE_WIND false: Kern ohne Wind, beide Pisten, Messwertzeile «(nicht angerechnet)», Hinweis, Kurzzeile und Rechenweg', () => {
  const spy = [];
  const orig = core.compute;
  let p;
  try {
    core.compute = (ac, af, inp) => { spy.push([inp.windKt, inp.windDirTrue]); return orig(ac, af, inp); };
    p = parts(wxMoe(), { remoteWind: false, detailsOpen: true });
  } finally {
    core.compute = orig;
  }
  assert.deepEqual(spy, [[0, null]], 'der Kern bekommt keinen Wind');
  assert.equal(p.kind, 'result');
  // beide Pisten ohne Windkorrektur (Handrechnung Fall A): Start 255/443, Landung 300/649
  assert.ok(has(block(p.body, '06'), 'Piste 06 · ohne Windkorrektur Rollstrecke über 15 m verfügbar Start 255 m 443 m 510 m Landung 300 m 649 m gesamt ab 15 m Höhe 405 m'), text(p.body));
  assert.ok(has(block(p.body, '24'), 'Piste 24 · ohne Windkorrektur Rollstrecke über 15 m verfügbar Start 255 m 443 m 575 m Landung 300 m 649 m gesamt ab 15 m Höhe 405 m'), text(p.body));
  const meas = /<div class="perf-meas">(.*?)<\/div>/.exec(p.body);
  assert.equal(text(meas[1]).trim(), 'MeteoSchweiz Möhlin (10 km) 10:55 (vor 5 min): 15,0 °C · QNH 1013,3 hPa · Wind 240°/10,0 kt, Böen 16 kt (nicht angerechnet) · Druckhöhe 925 ft');
  assert.ok(p.body.includes('<div class="perf-hint">Wind nur in Möhlin gemessen (10 km): nicht angerechnet, beide Pisten ohne Wind gerechnet. Mit Rückenwind länger.</div>'), p.body);
  assert.ok(!has(p.body, REMOTE_TEXT) && !has(p.body, 'Windstill'), 'kein Hinweis «gemessen in Möhlin» und nicht «windstill»');
  assert.ok(!has(p.body, '(Möhlin)') && !has(p.body, 'Möhlin-Gegenwind') && !has(p.teaser, 'Möhlin'), 'keine Herkunft «Möhlin» am Gegenwind');
  assert.ok(has(details(p.body), 'Pisten 06 und 24 · Wind nicht angerechnet'), text(details(p.body)));
  assert.ok(!has(details(p.body), 'Gegenwind'), 'keine Gegenwindzeile im Rechenweg');
  assert.equal(text(p.teaser).replace(/ ,/g, ',').trim(), 'Tecnam P2008JC · Wind nicht angerechnet Rollstrecke: Start 255 m · Landung 300 m, gesamt 649 m (Gesamtstrecke ab 15 m Höhe länger als verfügbar)');
  // starker Wind, auch von hinten oder ohne Richtung: weiter beide Pisten ohne Wind (kein «über 40 kt», keine Gegenwindpiste)
  [wxMoe({ windDir: 62, windKt: 45 }), wxMoe({ windDir: null, windKt: 8 }), wxMoe({ windKt: 0 })].forEach((w) => {
    const x = parts(w, { remoteWind: false });
    assert.equal(x.kind, 'result', JSON.stringify(w));
    assert.ok(has(block(x.body, '06'), 'Start 255 m 443 m 510 m') && has(block(x.body, '24'), 'Start 255 m 443 m 575 m'), JSON.stringify(w));
    assert.ok(has(x.teaser, 'Wind nicht angerechnet'), x.teaser);
  });
  // an einem heissen Tag: «möglich bis» bleibt (Fall C der Handrechnung: 06 mit 650 kg nicht, bis 637 kg)
  const hot = parts(wxMoe({ tempC: 35, qnhHpa: 1000 }), { remoteWind: false });
  assert.ok(block(hot.body, '06').includes('<div class="perf-finding perf-amber">Start mit 650&nbsp;kg nicht möglich, bis 637&nbsp;kg möglich.</div>'), block(hot.body, '06'));
  assert.ok(!block(hot.body, '24').includes('nicht möglich'));
  // gleiche Zahlen wie die Stellung true bei Windstille (dort rechnet der Kern ebenfalls ohne Wind)
  const calm = parts(wxMoe({ windKt: 0.6 }), { remoteWind: true });
  assert.equal(block(calm.body, '06').replace('Gegenwind', ''), block(p.body, '06').replace('Gegenwind', ''));
});

/* ── Nässe: Regen in Möhlin in der letzten Stunde ──────────── */

test('Nässe: nass bei Regen in Möhlin (Stundensumme oder Rate > 0); ohne Regenwert unbekannt und trocken gerechnet', () => {
  const st = (h, r) => ui.wetState(ui.rainState({ rain1hMm: h, rainMmH: r }));
  const pick = (w) => [w.wet, w.byRain, w.unknown];
  assert.deepEqual(pick(st(0, 0)), [false, false, false], 'kein Regen');
  assert.deepEqual(pick(st(0.1, 0)), [true, true, false], 'Regen in der letzten Stunde, zurzeit keiner');
  assert.deepEqual(pick(st(0, 0.6)), [true, true, false], 'Rate > 0');
  assert.deepEqual(pick(st(null, 0.6)), [true, true, false], 'Rate > 0 ohne Stundensumme');
  assert.deepEqual(pick(st(null, 0)), [false, false, false], 'Rate 0 ohne Stundensumme');
  assert.deepEqual(pick(st(0, null)), [false, false, false], 'Stundensumme 0 ohne Rate');
  [[null, null], [undefined, undefined], [-0.1, NaN], ['0.4', '1']].forEach(([h, r]) => assert.deepEqual(pick(st(h, r)), [false, false, true], 'unbekannt ' + h + '/' + r));
  assert.deepEqual(ui.rainState(null), { rain: false, known: false, basis: null, mm: null, mmH: null });
  assert.deepEqual(ui.rainState({ rain1hMm: 0.4, rainMmH: 0 }), { rain: true, known: true, basis: 'hour', mm: 0.4, mmH: 0 });
  assert.deepEqual(ui.rainState({ rain1hMm: null, rainMmH: 1.2 }), { rain: true, known: true, basis: 'rate', mm: null, mmH: 1.2 });
  // Karte: Rechnung mit runwayWet wie die Nässe (je zwei Rechnungen: mit Wind und ohne Wind für die Kippfall-Prüfung,
  // beide mit derselben Nässe)
  const spy = [];
  const orig = core.compute;
  try {
    core.compute = (ac, af, inp) => { spy.push(inp.runwayWet); return orig(ac, af, inp); };
    [[0, 0], [0.3, 0], [0, 1.2], [null, null], [null, 0]].forEach(([h, r]) => render(wxMoe({ rain1hMm: h, rainMmH: r })));
  } finally {
    core.compute = orig;
  }
  assert.deepEqual(spy, [false, false, true, true, true, true, false, false, false, false]);
});

test('Pistenzustand-Texte: trocken gedämpft, nass im gelben Kasten mit der Folge, Regenwert fehlt in der Hinweisfarbe; Zahlen gleich', () => {
  const RESERVE = 'Tau, Nässe nach Regen und Schauer am Platz erkennt die Karte nicht (Regenmessung in Möhlin, 10 km).';
  // trocken (Stundensumme 0): eine gedämpfte Zeile mit Vorbehalt
  let html = render(wxMoe(), { detailsOpen: true });
  let cond = /<div class="perf-cond">([^<]*)<\/div>/.exec(html);
  assert.equal(text(cond[1]), 'Trocken gerechnet (Möhlin: kein Regen in der letzten Stunde). ' + RESERVE);
  assert.ok(!html.includes('perf-warn') && !has(html, 'Regenwert fehlt'));
  assert.ok(has(html, '15,0 °C · trocken'));
  // trocken nur aus der Rate (Stundensumme fehlt)
  html = render(wxMoe({ rain1hMm: null, rainMmH: 0 }));
  cond = /<div class="perf-cond">([^<]*)<\/div>/.exec(html);
  assert.equal(text(cond[1]), 'Trocken gerechnet (Möhlin: zurzeit kein Regen, Stundensumme fehlt). ' + RESERVE);
  // nass aus der Stundensumme: das AFM nennt für nasses Gras keinen Wert (Start und Landung)
  html = render(wxMoe({ rain1hMm: 0.6, rainMmH: 0 }), { detailsOpen: true });
  let warn = /<div class="perf-cond perf-warn" role="note"><div>(.*?)<\/div><\/div>/.exec(html);
  assert.equal(text(warn[1]), 'Nass (Möhlin: 0,6 mm Regen in der letzten Stunde): kein AFM-Wert für nasses Gras – Strecken können deutlich länger sein.');
  assert.ok(!html.includes('<div class="perf-cond">'), 'bei Nässe keine gedämpfte Zeile');
  assert.ok(has(html, '15,0 °C · nass') && has(html, 'nass: kein AFM-Wert, ohne Zuschlag'));
  assert.ok(has(block(html, '24'), 'Start 205 m 393 m 575 m Landung 239 m 589 m gesamt ab 15 m Höhe 405 m'), 'Zahlen unverändert');
  // nass aus der Rate (Stundensumme fehlt)
  html = render(wxMoe({ rain1hMm: null, rainMmH: 1.2 }));
  warn = /<div class="perf-cond perf-warn" role="note"><div>(.*?)<\/div><\/div>/.exec(html);
  assert.equal(text(warn[1]), 'Nass (Möhlin: Regen 1,2 mm/h): kein AFM-Wert für nasses Gras – Strecken können deutlich länger sein.');
  // Regenwert fehlt: Hinweis in der Hinweisfarbe, trocken gerechnet, Vorbehalt bleibt
  html = render(wxMoe({ rain1hMm: null, rainMmH: null }), { detailsOpen: true });
  assert.ok(html.includes('<div class="perf-note">Regenwert fehlt: trocken gerechnet, Pistenzustand unbekannt.</div>' +
    '<div class="perf-cond">' + RESERVE + '</div>'), html);
  assert.ok(has(html, '15,0 °C · trocken'));
  assert.ok(has(block(html, '24'), 'Start 205 m 393 m 575 m'));
  // nass und heiss: kein «möglich bis» (das AFM nennt für nasses Gras keinen Wert)
  html = render(wxMoe({ tempC: 35, qnhHpa: 1000, windKt: 0.5, rain1hMm: 0.2 }));
  assert.ok(block(html, '06').includes('<div class="perf-finding perf-amber">Start mit 650&nbsp;kg nicht möglich. Ob mit weniger Gewicht möglich, ist nass offen: kein AFM-Wert.</div>'), block(html, '06'));
  // keine Texte anderer Plätze
  ['FGZO', 'Speck', 'Pfäffikon', 'Station EDSF'].forEach((w) => {
    [render(wxMoe(), { detailsOpen: true }), render(wxMoe({ rain1hMm: 1 }), { detailsOpen: true }), render(wxMoe({ rain1hMm: null, rainMmH: null }))].forEach((h) => {
      assert.ok(!h.includes(w), 'enthält ' + w);
    });
  });
});

/* ── Referenzfall ──────────────────────────────────────────── */

test('Referenzfall: Zahlen wie die Handrechnung, nur Piste 24, Unterzeile, Eingaben, Bedingungen, Faktorzeile und Pflichthinweis', () => {
  const html = render(wxMoe(), { detailsOpen: true });
  assertClean(html);
  assert.equal(block(html, '06'), null, 'Rückenwindpiste gezeigt');
  assert.ok(has(block(html, '24'), 'Start 205 m 393 m 575 m Landung 239 m 589 m gesamt ab 15 m Höhe 405 m'), text(block(html, '24')));
  assert.ok(block(html, '24').includes('<div class="perf-finding perf-amber">Landung: Gesamtstrecke ab 15&nbsp;m Höhe länger als verfügbar.</div>'));
  // zwei Muster: Auswahl mit Beschriftung, P2008 gewählt
  assert.ok(html.includes('<label class="perf-ac-label" for="perf-ac">Flugzeug wählen</label>'), 'Beschriftung der Auswahl');
  assert.ok(html.includes('<option value="p2008" selected>Tecnam P2008JC</option><option value="c172s">Cessna 172S</option></select>'), 'Auswahl');
  assert.ok(!html.includes('perf-ac-one'), 'kein Name ohne Auswahl');
  const m = /<div class="perf-ac-sub" id="perf-ac-sub">(.*?)<\/div>/.exec(html);
  assert.equal(text(m[1]).trim(), 'D-ENNX · max. 650 kg');
  assert.ok(html.endsWith('<div class="perf-foot">' + ui.TEXT.advice + '</div>'), 'Pflichthinweis am Schluss');
  assert.ok(has(html, 'Eingerechnet nach AFM: Faktor für Abweichungen im Betrieb – Start × 1,10 (NOTE, MT5-7), Landung × 1,67 (NOTE, MT5-14).'), text(html));
  // Druckhöhe nur in ft: die Tabellen des P2008 lesen sie in ft (Höhen in Fuss, Befund N1)
  assert.ok(has(html, 'Eingaben: 650 kg, Landung 650 kg · Druckhöhe 925 ft (QNH 1013,3, Platz 925 ft) · 15,0 °C · trocken'), text(html));
  assert.ok(!/Druckhöhe [\d.]+ ft = /.test(text(html)), 'keine Druckhöhe in m');
  assert.ok(has(html, 'AFM: Klappen T/O beim Start und LAND bei der Landung, Geschwindigkeiten nach AFM'));
  assert.ok(has(html, 'Piste 24 (242°) · Gegenwind 9,99 kt → 9 kt'), text(details(html)));
  assert.ok(!has(html, 'Gras +') && !has(html, 'Maximales Abfluggewicht') && !has(html, ' lb)'), 'kein Graszuschlag, keine Kopfzeile');
  // Piste 06 bei Wind aus 062° / 10 kt: 10 kt Gegenwind (Handrechnung: (231,345 − 50) · 1,10 = 199,4795; (402,14 − 50) · 1,10 =
  // 387,354; Landung (179,105 − 40) · 1,67 = 232,30535; (388,105 − 40) · 1,67 = 581,33535)
  const h06 = render(wxMoe({ windDir: 62 }), { detailsOpen: true });
  assert.equal(block(h06, '24'), null);
  assert.ok(has(block(h06, '06'), 'Piste 06 · Gegenwind 10 kt (Möhlin) Rollstrecke über 15 m verfügbar Start 200 m 388 m 510 m Landung 233 m 582 m gesamt ab 15 m Höhe 405 m'), text(h06));
  const ex = H.run({ tempC: 15, qnhHpa: 1013.25, windKt: 10, windDir: 62 }).runways[0];
  assert.deepEqual([ex.takeoff.m, ex.landing.m], [[200, 388], [233, 582]]);
  // Richtungen dreistellig (Befund N5): Messwertzeile «062°/10,0 kt», Rechenweg «Piste 06 (062°)»
  assert.ok(has(h06, 'Wind 062°/10,0 kt') && has(details(h06), 'Piste 06 (062°) · Gegenwind 10,00 kt → 10 kt'), text(h06));
  assert.ok(has(render(wxMoe({ windDir: 5, windKt: 2 })), 'Wind 005°/2,0 kt') && has(render(wxMoe({ windDir: 360, windKt: 0.5 })), 'Wind 360°/0,5 kt'));
});

test('Druckhöhe in m im Rechenweg nur, wenn eine Tabelle des Musters die Druckhöhe in m liest (Testmuster Schema 3)', () => {
  // P2008 mit Druckhöhenachse in m (Schema 3, E1): 0 … 3.048 m statt 0 … 10.000 ft, sonst gleich
  const ac = clone(P2008);
  ac.schema = 3;
  const mAxis = (t) => { t.axes[0].unit = 'm'; t.axes[0].values = [0, 305, 610, 914, 1219, 1524, 1829, 2134, 2438, 2743, 3048]; };
  mAxis(ac.charts.takeoff.table);
  ac.charts.takeoff.lowerWeights.forEach((e) => mAxis(e.table));
  mAxis(ac.charts.landing.table);
  assert.deepEqual(core.validateAircraft(ac), { ok: true, errors: [] });
  // 925 ft × 0,3048 = 281,94 → 282 m
  assert.ok(has(details(render(wxMoe(), { aircraft: ac, detailsOpen: true })), 'Druckhöhe 925 ft = 282 m (QNH 1013,3, Platz 925 ft)'));
  // nur die Landung in m: ebenfalls
  const land = clone(P2008);
  land.schema = 3;
  mAxis(land.charts.landing.table);
  assert.ok(has(details(render(wxMoe(), { aircraft: land, detailsOpen: true })), 'Druckhöhe 925 ft = 282 m'));
  // alle in ft (P2008): ohne m
  assert.ok(!has(details(render(wxMoe(), { detailsOpen: true })), '925 ft = '));
});

test('Rechenweg P2008: Ausschnitt wie im AFM, Gegenwind −5 m bzw. −4 m je kt, Faktor 1,10 bzw. 1,67, Lesehilfe', () => {
  const html = render(wxMoe(), { detailsOpen: true });
  const d = text(details(html));
  assert.deepEqual(afmGrids(details(html)), [' ‖ ' + GRID_START_650, GRID_LANDING]);
  [
    'Start · AFM S. MT5-7 · 650 kg ' + AFM_LEGEND,
    COLS_START + 'interpoliert 231,345 m 402,14 m',
    'Gegenwind 9 kt: −5 m je kt = −45 m 186,345 m 357,14 m',
    'Faktor für Abweichungen im Betrieb × 1,10 204,98 m 392,86 m',
    'aufgerundet 205 m 393 m',
    'Landung · AFM S. MT5-14 · max. 650 kg ' + AFM_LEGEND_LDG,
    COLS_LDG + 'interpoliert 179,105 m 388,105 m',
    'Gegenwind 9 kt: −4 m je kt = −36 m 143,105 m 352,105 m',
    'Faktor für Abweichungen im Betrieb × 1,67 238,99 m 588,02 m',
    'aufgerundet 239 m 589 m davon Flug ab 15 m Höhe bis zum Aufsetzen 350 m ' +
      'Die Rollstrecke ist in beiden Werten dieselbe. Laut AFM-Tabelle sind es 209 m Flug, danach geändert durch den Faktor.',
    'Linear interpoliert; unter der Tabelle gilt der kleinste Wert, darüber gibt es keinen. Immer zur längeren Strecke gerundet. ' +
      'Nicht berücksichtigt: Pistenneigung, Sicherheitszuschlag.'
  ].forEach((s) => assert.ok(d.includes(s), 'fehlt: ' + s + '\n' + d));
  assert.ok(!d.includes('Std =') && !d.includes('Faustregel') && !d.includes('Über 15 m je Tabelle'), d);
  assert.ok(d.trim().endsWith('Nicht berücksichtigt: Pistenneigung, Sicherheitszuschlag.'), 'Lesehilfe ohne Zusatz');
  // windstill: eine Tabelle für beide Pisten, ohne Gegenwindzeile
  const c = text(details(render(wxMoe({ windKt: 0.6 }), { detailsOpen: true })));
  assert.ok(c.includes('Pisten 06 und 24 · windstill') && !c.includes('Gegenwind'), c);
  assert.ok(c.includes('Faktor für Abweichungen im Betrieb × 1,10 254,48 m 442,36 m aufgerundet 255 m 443 m'), c);
  // heisser Tag: Zeile je Starttabelle unter dem Start (Grundlage von «möglich bis»)
  const hot = text(details(render(wxMoe({ tempC: 35, qnhHpa: 1000, windKt: 0.5 }), { detailsOpen: true })));
  assert.ok(hot.includes('Über 15 m je Tabelle: 650 kg 533 m · 600 kg 443 m · 550 kg 363 m'), hot);
});

/* ── Abweichungen vom AFM und Quelle im Rechenweg (VERSION 3) ─ */

// Stern hinter einer korrigierten Zahl im Ausschnitt; für afmGrids als «*» direkt hinter der Zahl («231/401*»)
const DEV_MARK = '<span class="perf-afm-dev">*</span>';
const devGrids = (html) => afmGrids(html.split(DEV_MARK).join('*'));
// Liste mit nur dem P2008 (wie bis VERSION 2 ausgeliefert): der Fingerabdruck hängt so nicht an der Flugzeugliste
const LIST_P2008 = ui.parseIndex({ schema: 2, default: 'p2008', aircraft: [{ id: 'p2008', label: 'Tecnam P2008JC', registrations: ['D-ENNX'], file: 'p2008.json' }] }).list;

// Die Texte der Landung von VERSION 5 und die Lage der Spaltentitel von VERSION 6 zurück auf den Stand davor. Der Fingerabdruck belegt so weiter, dass sich am HTML
// des P2008 sonst nichts geändert hat.
const vorLandung = (html) => html.split('<span class="perf-td-sub">gesamt ab<br>15&nbsp;m Höhe</span>').join('')
  .split('Landung: Gesamtstrecke ab 15&nbsp;m Höhe länger als verfügbar.').join('Landung: über 15 m länger als verfügbar.')
  .split('<span class="perf-nw">gesamt <b class="perf-amber">').join('<span class="perf-nw">über 15&nbsp;m <b class="perf-amber">')
  .split(' ' + ui.TEASER.srAmberLanding).join(' ' + ui.TEASER.srAmber)
  .replace(/<tr class="perf-steps-cols">.*?<\/tr>/g, '')
  .split('<table class="perf-steps">').join('<table class="perf-steps"><thead><tr><th></th><th scope="col">Rollstrecke</th><th scope="col">über 15 m</th></tr></thead>')
  .split(ui.TEXT.calcAfmLanding).join(ui.TEXT.calcAfm)
  .replace(/<tr class="perf-steps-air">.*?<\/tr><tr><td class="perf-steps-note"[^>]*>Die Rollstrecke ist[^<]*<\/td><\/tr>/g, '');

test('P2008 byte-gleich wie VERSION 2 (Landungstexte und Spaltentitel zurückgewandelt): Fingerabdruck über 144 Lagen; kein Stern, keine «Quelle:», kein «Druckfehler»', () => {
  // Fingerabdruck: SHA-256 der Teile sel, mass, body und teaser (getrennt durch \0, je Lage \1 am Schluss) für alle Lagen
  // unten, gerechnet am 05.12.2026 mit perf/perf-ui.js VERSION 2 (Stand 7508e1c) und der Liste LIST_P2008. Die Anzeige
  // VERSION 3 darf am HTML des P2008 nichts ändern (er hat weder afmDeviations noch sourceNoteDe).
  const crypto = require('node:crypto');
  const WX = [{}, { windKt: 0.6 }, { windDir: 62 }, { tempC: 35, qnhHpa: 1000, windKt: 0.5 }, { rain1hMm: 0.6 }, { rain1hMm: null, rainMmH: null },
    { tempC: -27 }, { qnhHpa: 1035 }, { windDir: 242, windKt: 25 }, { windDir: null, windKt: 2.5 }, { tempC: 50.5 }, { stale: true }];
  const MASS = [undefined, '620', '600', '577', '500', '62.0'];
  const h = crypto.createHash('sha256');
  let n = 0;
  WX.forEach((o) => MASS.forEach((mt) => [true, false].forEach((open) => {
    const p = parts(wxMoe(o), { list: LIST_P2008, detailsOpen: open, massText: mt });
    const all = [p.sel, p.mass, p.body, p.teaser].join('\u0000');
    ['perf-afm-dev', 'perf-steps-dev', 'Quelle:', 'Druckfehler'].forEach((w) => assert.ok(!all.includes(w), JSON.stringify(o) + ' ' + mt + ': ' + w));
    h.update(vorLandung(all) + '\u0001');
    n++;
  })));
  assert.equal(n, 144);
  assert.equal(h.digest('hex'), 'd580b0c8653529365dd1c558c58d090e61b97a18ac13a75e1ba80fd332e05d51');
  assert.deepEqual(ui.afmDeviations(P2008), []);
});

// P2008-Kopie mit künstlichen Abweichungen (Zahlen frei gewählt, nur für die Anzeige) und einer Quelle
function p2008Dev() {
  const ac = clone(P2008);
  ac.sourceNoteDe = 'Probe-Handbuch <D-EXXX> & Co.';
  ac.sources.probe = { labelDe: 'Probe <en>', title: 'Probe' };
  ac.afmDeviations = [
    // Start 650 kg, 0 ft / 25 °C, über 15 m (Zelle 231/401 im Referenzfall)
    { phase: 'takeoff', massKg: 650, pressureAltitudeFt: 0, temperatureC: 25, output: 'overObstacle', printed: 399, used: 401, unit: 'm', page: 'MT5-7', source: 'probe', originalFt: 1316 },
    // Landung 650 kg, 1.000 ft / 0 °C, Rollstrecke (Zelle 170/379), ohne Quelle: ohne Klammer
    { phase: 'landing', massKg: 650, pressureAltitudeFt: 1000, temperatureC: 0, output: 'groundRoll', printed: 107, used: 170, unit: 'm', page: 'MT5-14' },
    // Start 600 kg, 0 ft / 0 °C, Rollstrecke (Zelle 155/272): nur mit der 600-kg-Tabelle im Ausschnitt
    { phase: 'takeoff', massKg: 600, pressureAltitudeFt: 0, temperatureC: 0, output: 'groundRoll', printed: 515, used: 155, unit: 'm', page: 'MT5-8', source: 'probe', originalFt: 509 },
    // Start 650 kg, 5.000 ft / 25 °C: im Referenzfall nicht im Ausschnitt (zählt aber in der Lesehilfe)
    { phase: 'takeoff', massKg: 650, pressureAltitudeFt: 5000, temperatureC: 25, output: 'groundRoll', printed: 1, used: 2, unit: 'm', page: 'MT5-7' }
  ];
  return ac;
}
const DEV_START = '* Abweichung vom AFM S. MT5-7, 0 ft / 25 °C: über 15 m gedruckt 399 m (Druckfehler), gerechnet mit 401 m (Probe <en>: 1.316 ft).';
const DEV_LANDING = '* Abweichung vom AFM S. MT5-14, 1.000 ft / 0 °C: Rollstrecke gedruckt 107 m (Druckfehler), gerechnet mit 170 m.';
const DEV_600 = '* Abweichung vom AFM S. MT5-8, 0 ft / 0 °C: Rollstrecke gedruckt 515 m (Druckfehler), gerechnet mit 155 m (Probe <en>: 509 ft).';
const DEV_READING = '4 Druckfehler in den AFM-Tabellen sind korrigiert und mit * markiert.';
const devRow = (s) => '<tr class="perf-steps-dev"><td class="perf-steps-note" colspan="3">' + s + '</td></tr>';

test('Abweichungen vom AFM (P2008-Kopie): Stern an der Zelle, Zeile direkt nach dem Ausschnitt, Lesehilfe, Quelle; Zahlen gleich', () => {
  const ac = p2008Dev();
  assert.equal(ui.afmDeviations(ac).length, 4);
  const p = parts(wxMoe(), { aircraft: ac, detailsOpen: true });
  const ref = parts(wxMoe(), { detailsOpen: true });
  assertClean(p.body);
  // gerechnet wird mit den Zellen der Daten: Karte und Kurzzeile gleich wie ohne Abweichungen
  assert.equal(block(p.body, '24'), block(ref.body, '24'));
  assert.equal(p.teaser, ref.teaser);
  const d = details(p.body);
  assert.deepEqual(devGrids(d), [' ‖ ' + GRID_START_650.replace('231/401', '231/401*'), GRID_LANDING.replace('170/379', '170*/379')]);
  // die Zeile steht direkt nach der Zeile mit dem Ausschnitt; Text mit geschützten Leerzeichen, Etikett maskiert
  const start = '* Abweichung vom AFM S. MT5-7, 0&nbsp;ft / 25&nbsp;°C: über 15&nbsp;m gedruckt 399&nbsp;m (Druckfehler), gerechnet mit 401&nbsp;m (Probe &lt;en&gt;: 1.316&nbsp;ft).';
  assert.ok(d.includes('</table></td></tr>' + devRow(start) + colsHtml('über 15&nbsp;m') + '<tr><th scope="row">interpoliert</th>'), d);
  const land = '* Abweichung vom AFM S. MT5-14, 1.000&nbsp;ft / 0&nbsp;°C: Rollstrecke gedruckt 107&nbsp;m (Druckfehler), gerechnet mit 170&nbsp;m.';
  assert.ok(d.includes('</table></td></tr>' + devRow(land) + colsHtml('gesamt ab<br>15&nbsp;m Höhe') + '<tr><th scope="row">interpoliert</th>'), d);
  assert.equal((d.match(/perf-steps-dev/g) || []).length, 2, 'nur die Zellen im Ausschnitt');
  assert.ok(!has(d, 'MT5-8, 0 ft / 0 °C') && !has(d, '5.000 ft / 25 °C'), 'andere Tabelle bzw. Zelle ausserhalb des Ausschnitts');
  // Lesehilfe: der Satz am Schluss, mit der Zahl aller gültigen Einträge
  assert.ok(text(d).trim().endsWith('Nicht berücksichtigt: Pistenneigung, Sicherheitszuschlag. ' + DEV_READING), text(d));
  // Quelle direkt nach der Zeile «AFM:», maskiert
  assert.ok(d.includes('<p><span class="perf-calc-h">AFM:</span> ' + ui.escapeHtml(P2008.techniqueDe) + '</p>' +
    '<p><span class="perf-calc-h">Quelle:</span> Probe-Handbuch &lt;D-EXXX&gt; &amp; Co.</p>'), d);
  // ohne Wind (beide Pisten, eine Tabelle): dieselben Zeilen, einmal
  const calm = details(parts(wxMoe({ windKt: 0.6 }), { aircraft: ac, detailsOpen: true }).body);
  assert.ok(has(calm, 'Pisten 06 und 24 · windstill') && (calm.match(/perf-steps-dev/g) || []).length === 2, text(calm));
  // nicht in Kurzzeile und Karte ausserhalb des Rechenwegs
  const outside = p.body.replace(d, '');
  ['Druckfehler', 'Quelle:', 'perf-afm-dev', 'Abweichung vom AFM'].forEach((w) => assert.ok(!outside.includes(w) && !p.teaser.includes(w), w));
});

test('Abweichungen vom AFM: Gewichte – Tabelle je Ausschnitt (650 und 600 kg), unter der leichtesten; Schnittpunkt ohne Interpolation', () => {
  const ac = p2008Dev();
  // 620 kg: Ausschnitte 650 und 600 kg, je mit ihrer Zeile direkt danach
  const d = details(parts(wxMoe(), { aircraft: ac, detailsOpen: true, massText: '620' }).body);
  const g = devGrids(d);
  assert.deepEqual(g.slice(0, 2), [
    '650 kg ‖ ' + GRID_START_650.replace('231/401', '231/401*'),
    '600 kg ‖ 0 °C | [15,0 °C] | 25 °C ‖ 0 ft: 155*/272 | ~ | 191/333 ‖ [925 ft]: ~ | *191,215/334,13* | ~ ‖ 1.000 ft: 169/296 | ~ | 208/363'
  ]);
  const t = text(d);
  const i650 = t.indexOf(DEV_START), i600 = t.indexOf(DEV_600), iInt = t.indexOf('interpoliert für 620 kg');
  assert.ok(i650 > 0 && i600 > i650 && iInt > i600, t);
  assert.ok(t.indexOf('600 kg 0 °C') > i650 && t.indexOf('600 kg 0 °C') < i600, 'Zeile 650 kg vor dem Ausschnitt 600 kg');
  // 600 kg genau: nur die 600-kg-Tabelle
  const d600 = text(details(parts(wxMoe(), { aircraft: ac, detailsOpen: true, massText: '600' }).body));
  assert.ok(d600.includes(DEV_600) && !d600.includes(DEV_START), d600);
  // 500 kg: Tabelle 550 kg, keine Abweichung im Start
  const d500 = text(details(parts(wxMoe(), { aircraft: ac, detailsOpen: true, massText: '500' }).body));
  assert.ok(!d500.includes(DEV_600) && !d500.includes(DEV_START) && d500.includes(DEV_LANDING) && d500.includes(DEV_READING), d500);
  // Platz auf 0 ft, 25 °C, QNH 1013,25: Schnittpunkt ist die Zelle selbst (keine Interpolation) – Stern auch dort
  const af0 = clone(AF);
  af0.elevation.value = 0;
  assert.deepEqual(core.validateAirfield(af0), { ok: true, errors: [] });
  const x = details(parts(wxMoe({ tempC: 25, windKt: 0.6 }), { aircraft: ac, airfield: af0, detailsOpen: true }).body);
  assert.ok(x.includes('<td class="perf-afm-x">231<span class="perf-afm-2">401' + DEV_MARK + '</span></td>'), x);
  assert.equal((x.match(/perf-steps-dev/g) || []).length, 1, text(x));
});

test('Abweichungen vom AFM: fehlerhafte Einträge fallen weg, kein Feld oder keine Liste ergibt keine Abweichung, keine Ausnahme', () => {
  const good = { phase: 'takeoff', massKg: 650, pressureAltitudeFt: 0, temperatureC: 25, output: 'overObstacle', printed: 399, used: 401, unit: 'm', page: 'MT5-7' };
  const bad = [null, 'x', 5, [], {},
    Object.assign({}, good, { phase: 'taxi' }), Object.assign({}, good, { massKg: '650' }), Object.assign({}, good, { pressureAltitudeFt: null }),
    Object.assign({}, good, { temperatureC: NaN }), Object.assign({}, good, { output: 'total' }), Object.assign({}, good, { printed: 0 }),
    Object.assign({}, good, { used: -1 }), Object.assign({}, good, { unit: 'cm' }), Object.assign({}, good, { page: '' }),
    Object.assign({}, good, { page: 7 }), Object.assign({}, good, { source: 'gibtesnicht' }), Object.assign({}, good, { source: 3 }),
    Object.assign({}, good, { originalFt: 'x' }), Object.assign({}, good, { originalFt: 0 }), Object.assign({}, good, { used: Infinity })];
  bad.forEach((b, i) => {
    const ac = clone(P2008);
    ac.afmDeviations = [b];
    assert.deepEqual(ui.afmDeviations(ac), [], 'Eintrag ' + i);
  });
  // gültige bleiben, in ihrer Reihenfolge
  const mix = clone(P2008);
  mix.afmDeviations = [bad[5], good, null, Object.assign({}, good, { source: 'afm', originalFt: 1316 })];
  assert.deepEqual(ui.afmDeviations(mix), [good, Object.assign({}, good, { source: 'afm', originalFt: 1316 })]);
  [undefined, null, 'x', 5, {}, { 0: good, length: 1 }, bad].forEach((list, i) => {
    const ac = clone(P2008);
    ac.afmDeviations = list;
    let p;
    assert.doesNotThrow(() => { p = parts(wxMoe(), { aircraft: ac, detailsOpen: true }); }, 'Liste ' + i);
    assert.equal(p.kind, 'result', 'Liste ' + i);
    assert.deepEqual(ui.afmDeviations(ac), [], 'Liste ' + i);
    // ohne gültige Abweichung: HTML wie beim P2008
    assert.equal(p.body, parts(wxMoe(), { detailsOpen: true }).body, 'Liste ' + i);
  });
  // Quelle eines Eintrags ohne Etikett: ohne Klammer; leere sourceNoteDe: keine Zeile «Quelle:»
  const nolbl = clone(P2008);
  nolbl.sources.leer = { title: 'ohne Etikett' };
  nolbl.sourceNoteDe = '';
  nolbl.afmDeviations = [Object.assign({}, good, { source: 'leer', originalFt: 1316 })];
  const d = details(parts(wxMoe(), { aircraft: nolbl, detailsOpen: true }).body);
  assert.ok(has(d, 'gerechnet mit 401 m. ') && !has(d, '1.316 ft') && !d.includes('Quelle:'), text(d));
  assert.ok(text(d).trim().endsWith('1 Druckfehler in den AFM-Tabellen sind korrigiert und mit * markiert.'), text(d));
  [null, undefined, 'x', 5].forEach((ac) => assert.deepEqual(ui.afmDeviations(ac), []));
});

test('Abweichungen vom AFM: Seite mit Sonderzeichen maskiert; Druckhöhenachse in m ohne Stern und Zeile; CSS-Regeln vorhanden', () => {
  const good = { phase: 'takeoff', massKg: 650, pressureAltitudeFt: 0, temperatureC: 25, output: 'overObstacle', printed: 399, used: 401, unit: 'm' };
  // (a) page mit Sonderzeichen: in der Zeile maskiert
  const ac = clone(P2008);
  ac.afmDeviations = [Object.assign({ page: '5-16<b>&' }, good)];
  const d = details(parts(wxMoe(), { aircraft: ac, detailsOpen: true }).body);
  assert.ok(d.includes(devRow('* Abweichung vom AFM S. 5-16&lt;b&gt;&amp;, 0&nbsp;ft / 25&nbsp;°C: über 15&nbsp;m gedruckt 399&nbsp;m (Druckfehler), gerechnet mit 401&nbsp;m.')), d);
  assert.ok(!d.includes('<b>'), 'roh');
  // (b) Druckhöhenachse in m (Schema 3, E1): Zeile 0 m und Spalte 25 °C stünden im Ausschnitt, gehören aber nicht zu
  // «Druckhöhe in ft» – kein Stern, keine Zeile; der Satz der Lesehilfe bleibt
  const m = clone(P2008);
  m.schema = 3;
  const mAxis = (t) => { t.axes[0].unit = 'm'; t.axes[0].values = [0, 305, 610, 914, 1219, 1524, 1829, 2134, 2438, 2743, 3048]; };
  mAxis(m.charts.takeoff.table);
  m.charts.takeoff.lowerWeights.forEach((e) => mAxis(e.table));
  mAxis(m.charts.landing.table);
  m.afmDeviations = [Object.assign({ page: 'MT5-7' }, good)];
  assert.deepEqual(core.validateAircraft(m), { ok: true, errors: [] });
  const dm = details(parts(wxMoe(), { aircraft: m, detailsOpen: true }).body);
  assert.ok(dm.includes('<th scope="row">0&nbsp;m</th>') && dm.includes('<td>231<span class="perf-afm-2">401</span></td>'), 'Zelle 0 m / 25 °C im Ausschnitt, ohne Stern');
  assert.ok(!dm.includes('perf-afm-dev') && !dm.includes('perf-steps-dev'), 'kein Stern, keine Zeile');
  assert.ok(text(dm).trim().endsWith('1 Druckfehler in den AFM-Tabellen sind korrigiert und mit * markiert.'), text(dm));
  // dieselbe Abweichung mit Achse in ft: Stern und Zeile (Gegenprobe)
  const ft = clone(P2008);
  ft.afmDeviations = m.afmDeviations;
  const dft = details(parts(wxMoe(), { aircraft: ft, detailsOpen: true }).body);
  assert.ok(dft.includes('perf-afm-dev') && dft.includes('perf-steps-dev'), 'Gegenprobe');
  // (c) CSS: Stern und Zeile in der Hinweisfarbe
  const css = ui.CSS.split(/\n/);
  assert.ok(css.includes('.perf-afm-dev { color: #fcd34d; }'), 'Regel .perf-afm-dev');
  assert.ok(css.includes('.perf-steps tr.perf-steps-dev td.perf-steps-note { color: #fcd34d; }'), 'Regel .perf-steps-dev');
});

/* ── Gewicht ───────────────────────────────────────────────── */

test('Gewichtsfeld: «Zwischen 550, 600 und 650 kg interpoliert (darunter 550 kg).»; 620 kg zwischen, 500 kg unter den Tabellen', () => {
  let html = render(wxMoe());
  const hint = /<div class="perf-mass-hint" id="perf-mass-hint">(.*?)<\/div>/.exec(html);
  assert.equal(text(hint[1]), 'Zwischen 550, 600 und 650 kg interpoliert (darunter 550 kg).');
  assert.ok(html.includes('<input id="perf-mass-in"') && html.includes('<label class="perf-mass-label" for="perf-mass-in">Abfluggewicht in kg</label>'));
  // 620 kg (Handrechnung): 600 kg 925 ft/15 °C 191,215 | 334,13; dazu 650 kg 231,345 | 402,14; 0,4 dazwischen:
  // 207,267 | 361,334; −45 m, × 1,10: 178,4937 | 347,9674 → 179 / 348 m
  const p = parts(wxMoe(), { massText: '620', detailsOpen: true });
  assert.ok(has(block(p.body, '24'), 'Start 179 m 348 m 575 m Landung 239 m 589 m gesamt ab 15 m Höhe 405 m'), text(block(p.body, '24')));
  const d = text(details(p.body));
  assert.deepEqual(afmGrids(details(p.body)), [
    '650 kg ‖ ' + GRID_START_650,
    '600 kg ‖ 0 °C | [15,0 °C] | 25 °C ‖ 0 ft: 155/272 | ~ | 191/333 ‖ [925 ft]: ~ | *191,215/334,13* | ~ ‖ 1.000 ft: 169/296 | ~ | 208/363',
    GRID_LANDING
  ]);
  [
    'Eingaben: 620 kg, Landung 650 kg · Druckhöhe 925 ft',
    'Start · AFM S. MT5-7 und MT5-8 · 650 und 600 kg',
    'interpoliert für 620 kg 207,267 m 361,334 m',
    'Gegenwind 9 kt: −5 m je kt = −45 m 162,267 m 316,334 m',
    'Faktor für Abweichungen im Betrieb × 1,10 178,5 m 347,97 m',
    'aufgerundet 179 m 348 m',
    'Landung · AFM S. MT5-14 · max. 650 kg'
  ].forEach((s) => assert.ok(d.includes(s), 'fehlt: ' + s + '\n' + d));
  const ex = H.run({ tempC: 15, qnhHpa: 1013.25, windKt: 10, windDir: 240, massKg: 620 }).runways[1];
  assert.deepEqual([ex.takeoff.table.map(String), ex.takeoff.final.map(String), ex.takeoff.m], [['207.267', '361.334'], ['178.4937', '347.9674'], [179, 348]]);
  // 500 kg: unter der leichtesten Tabelle deren Werte (550 kg: 155,21 | 273,35; −45 m, × 1,10 → 122 / 252 m)
  const q = parts(wxMoe(), { massText: '500', detailsOpen: true });
  assert.ok(has(block(q.body, '24'), 'Start 122 m 252 m 575 m'), text(block(q.body, '24')));
  assert.ok(has(details(q.body), 'Eingaben: 500 kg (Tabelle 550 kg), Landung 650 kg'), text(details(q.body)));
  assert.ok(has(details(q.body), 'Start · AFM S. MT5-9 · 550 kg'));
  // genau eine Tabelle (600 kg)
  const r = parts(wxMoe(), { massText: '600', detailsOpen: true });
  assert.ok(has(details(r.body), 'Eingaben: 600 kg, Landung 650 kg') && has(details(r.body), 'Start · AFM S. MT5-8 · 600 kg'), text(details(r.body)));
  // ungültig: keine Zahlen
  const e = parts(wxMoe(), { massText: '62.0' });
  assert.equal(e.kind, 'mass-error');
  assertNoResult(e.body, 'Gewicht ungültig');
});

test('parseMass und massIncomplete (P2008): 325 bis 650 kg, Tausenderpunkt und Apostroph, Fehlertexte', () => {
  const kg = (t) => ui.parseMass(t, P2008).kg;
  [['650', 650], ['620', 620], [' 620 ', 620], ['325', 325], ["0'620", 620], ['0.620', 620]].forEach(([t, v]) => assert.equal(kg(t), v, t));
  ['62.0', '6.20', '620,0', '620kg', 'abc', '.620', '1..050'].forEach((t) => {
    assert.equal(ui.parseMass(t, P2008).error, 'Bitte ganze kg eingeben, z. B. 620.', t);
  });
  // Fehlertexte mit geschütztem Leerzeichen vor «kg» (kein Umbruch zwischen Zahl und Einheit)
  const err = (t) => ui.parseMass(t, P2008).error.replace(/ /g, ' ');
  assert.equal(err('651'), '651 kg: über dem Höchstgewicht von 650 kg – keine Berechnung.');
  assert.equal(err('1.050'), '1.050 kg: über dem Höchstgewicht von 650 kg – keine Berechnung.');
  assert.equal(err('324'), '324 kg: unplausibel tief (unter 325 kg) – keine Berechnung.');
  assert.ok(ui.parseMass('651', P2008).error.includes('651 kg'));
  assert.equal(ui.parseMass('', P2008).error, ui.TEXT.massEmpty);
  assert.equal(ui.TEXT.massEmpty, 'Bitte Gewicht in kg eingeben.');
  // Vorlage mit dem Beispiel je Muster (Höchstgewicht − 30 kg, VERSION 3): beim P2008 weiter wörtlich «z. B. 620.»
  assert.equal(ui.TEXT.massNotInt, 'Bitte ganze kg eingeben, z. B. {kg}.');
  // noch am Tippen: leer, Ziffern unter der Untergrenze, angefangener Tausenderpunkt
  ['', '6', '62', '324', '1.', "6'"].forEach((t) => assert.equal(ui.massIncomplete(t, P2008), true, t));
  ['325', '620', '651', 'x', '62,0', '1.050'].forEach((t) => assert.equal(ui.massIncomplete(t, P2008), false, t));
});

/* ── Fehler und Pistenwahl ─────────────────────────────────── */

test('Fehlertexte: Temperatur über 50 °C, unplausible Messwerte, Gegenwind über 40 kt, Windkorrektur über 50 %, Richtung fehlt', () => {
  let html = render(wxMoe({ tempC: 50.5 }));
  assert.ok(has(html, 'Temperatur 50,5 °C über dem AFM-Bereich (bis 50 °C) – kein Wert.'), text(html));
  assertNoResult(html, '50,5 °C');
  assert.ok(render(wxMoe({ tempC: 50 })).includes('perf-grid'), '50 °C rechnet noch');
  html = render(wxMoe({ qnhHpa: 850 }));
  assert.ok(has(html, 'Messwert unplausibel (QNH 850,0 hPa) – keine Berechnung.'), text(html));
  html = render(wxMoe({ windDir: 400 }));
  assert.ok(has(html, 'Messwert unplausibel (Windrichtung 400°) – keine Berechnung.'), text(html));
  // über 40 kt Gegenwind: kein Wert, kurzer Satz mit der Grenze des Rechners
  html = render(wxMoe({ windDir: 242, windKt: 45 }));
  assert.ok(has(block(html, '24'), 'Gegenwind 45 kt: über 40 kt – kein Wert.'), text(html));
  assert.ok(!has(block(html, '24'), 'AFM-Bereich') && !has(block(html, '24'), 'nicht angerechnet'), text(html));
  // 25 kt: Gutschrift 125 m bzw. 100 m über der Hälfte der Rollstrecke (231,345 bzw. 179,105 m) – kein Wert
  html = render(wxMoe({ windDir: 242, windKt: 25 }), { detailsOpen: true });
  assert.ok(has(block(html, '24'), 'Start: Windkorrektur über 50 % – kein Wert.') && has(block(html, '24'), 'Landung: Windkorrektur über 50 % – kein Wert.'), text(block(html, '24')));
  assert.ok(has(details(html), 'Gegenwind 25 kt: −5 m je kt = −125 m, über 50 % kein Wert'), text(details(html)));
  // 23 kt: Start mit Wert (115 ≤ 115,67), Landung ohne (92 > 89,55)
  html = render(wxMoe({ windDir: 242, windKt: 23 }));
  assert.ok(has(block(html, '24'), 'Landung: Windkorrektur über 50 % – kein Wert.') && !has(block(html, '24'), 'Start: Windkorrektur'), text(block(html, '24')));
  html = render(wxMoe({ windDir: null, windKt: 6 }));
  assert.ok(has(html, 'Windrichtung fehlt (über 3 kt) – keine Berechnung.'));
  assertNoResult(html, 'Richtung fehlt');
});

test('Pistenwahl (Wind angerechnet): windstill, ohne Richtung, quer – beide Pisten ohne Windkorrektur, eine Tabelle im Rechenweg', () => {
  let html = render(wxMoe({ windKt: 0.6 }), { detailsOpen: true });
  assert.ok(has(html, 'Windstill (unter 1 kt): beide Pisten ohne Wind gerechnet, mit Rückenwind länger.'));
  assert.ok(has(block(html, '06'), 'Piste 06 · ohne Windkorrektur Rollstrecke über 15 m verfügbar Start 255 m 443 m 510 m Landung 300 m 649 m gesamt ab 15 m Höhe 405 m'));
  assert.ok(has(block(html, '24'), 'Piste 24 · ohne Windkorrektur Rollstrecke über 15 m verfügbar Start 255 m 443 m 575 m Landung 300 m 649 m gesamt ab 15 m Höhe 405 m'));
  assert.ok(has(html, 'Pisten 06 und 24 · windstill'), 'eine Tabelle für beide Pisten');
  html = render(wxMoe({ windDir: null, windKt: 2.5 }), { detailsOpen: true });
  assert.ok(has(html, 'Ohne Windrichtung: beide Pisten ohne Wind gerechnet, mit Rückenwind länger.') && block(html, '06') && block(html, '24'));
  assert.ok(has(html, 'Pisten 06 und 24 · ohne Windrichtung') && has(html, 'Wind 2,5 kt ohne Richtung'));
  html = render(wxMoe({ windDir: 332, windKt: 12 }), { detailsOpen: true });
  assert.ok(has(html, 'Wind quer: beide Pisten ohne Wind gerechnet, mit Rückenwind länger.') && block(html, '06') && block(html, '24'));
  assert.ok(has(html, 'Pisten 06 und 24 · Wind quer'));
  // Möhlin-Hinweis bleibt, gedämpft (kein Gegenwind angerechnet), und kein «(Möhlin)» am Gegenwind
  assert.ok(html.includes(REMOTE_MUTED) && !html.includes(REMOTE_NOTE) && !has(html, '(Möhlin)'));
});

test('Zustände ohne Wert: Laden, Datenfehler, alte Messwerte, Messzeit in der Zukunft; Text, Unterzeile, Pflichthinweis', () => {
  let html = render(wxMoe(), { dataState: 'loading', aircraft: null, selectedId: 'p2008' });
  assert.ok(has(html, ui.TEXT.loading) && has(html, 'D-ENNX') && !has(html, 'max.'), text(html));
  assertNoResult(html, 'Laden');
  html = render(wxMoe(), { dataState: 'error', aircraft: null });
  assert.ok(has(html, 'Flugzeug- oder Platzdaten fehlen – keine Berechnung.'));
  assertNoResult(html, 'Datenfehler');
  // kaputte Daten (Tabelle nicht monoton) bzw. Platz ohne Pisten: Datenfehler statt Zahlen
  const bad = clone(P2008);
  bad.charts.takeoff.table.cells[1][1] = [150, 356];
  assert.ok(has(render(wxMoe(), { aircraft: bad }), ui.TEXT.dataError));
  const badAf = clone(AF);
  badAf.runways = [];
  assert.ok(has(render(wxMoe(), { airfield: badAf }), ui.TEXT.dataError));
  html = render(wxMoe({ time: NOW - 50 * MIN }));
  assert.ok(has(html, 'Messwerte veraltet (10:10, vor 50 min) – keine Berechnung.'), text(html));
  assert.ok(has(html, 'D-ENNX · max. 650 kg'));
  assertNoResult(html, 'veraltet');
  html = render(wxMoe({ time: NOW + 10 * MIN }));
  assert.ok(has(html, 'Messzeit in der Zukunft (11:10) – keine Berechnung.'), text(html));
  html = render(wxMoe({ windKt: null }));
  assert.ok(has(html, 'Messwert fehlt (Wind) – keine Berechnung.'), text(html));
  // am Vortag: Datum dabei
  html = render(wxMoe({ time: NOW - 20 * 60 * MIN, stale: true }));
  assert.ok(has(html, 'Messwerte veraltet (30.11., 15:00, vor 20 h) – keine Berechnung.'), text(html));
});

/* ── Formate, Version, Code ────────────────────────────────── */

test('Formate deutsch wie die Seite: Tausenderpunkt (eine Stelle: THOUSANDS_SEP), Dezimalkomma, echtes Minus', () => {
  assert.equal(ui.THOUSANDS_SEP, '.');
  assert.equal(ui.fmtInt(2885), '2.885');
  assert.equal(ui.fmtInt(1234567), '1.234.567');
  assert.equal(ui.fmtInt(-1500), '−1.500');
  assert.equal(ui.fmtInt(-0.4), '0');
  assert.equal(ui.fmtDec(1010, 1), '1.010,0');
  assert.equal(ui.fmtExact(1234.5), '1.234,5');
  assert.equal(ui.fmtExact(2 / 3), '≈0,67');
  assert.equal(ui.fmtExact(0.1 + 0.2), '0,3');
  assert.equal(ui.fmtUp2(204.9795), '204,98');
  assert.equal(ui.fmtWind(10), '10,0');
  assert.equal(ui.fmtKt2(9.9939), '9,99');
  // QNH ohne Tausendertrenner, Druckhöhe mit
  const t = text(render(wxMoe({ qnhHpa: 1000 }), { detailsOpen: true }));
  assert.ok(t.includes('QNH 1000,0 hPa') && t.includes('Druckhöhe 1.289 ft (QNH 1000,0, Platz 925 ft)'), t);
  // alle Tausendertrenner der Anzeige laufen über thousands(): im Code steht der Trenner nur in THOUSANDS_SEP
  const src = fs.readFileSync(path.join(ROOT, 'perf', 'perf-ui.js'), 'utf8');
  assert.equal((src.match(/var THOUSANDS_SEP = '\.';/g) || []).length, 1);
  assert.ok(src.includes("function thousands(digits) { return digits.replace(/\\B(?=(\\d{3})+(?!\\d))/g, THOUSANDS_SEP); }"));
});

// Achsenwert aus einer Beschriftung: «2.000 ft» → 2000, «−25 °C» → −25, «15,0 °C» → 15, «650 kg» → 650
function afmNum(label) {
  const s = label.replace(/^\[|\]$/g, '');
  const m = /^([+−]?)(\d{1,3}(?:\.\d{3})*(?:,\d+)?) (?:ft|m|°C|kt|kg)$/.exec(s);
  assert.ok(m, 'Beschriftung «' + label + '»');
  return (m[1] === '−' ? -1 : 1) * Number(m[2].replace(/\./g, '').replace(',', '.'));
}

test('Tabellenausschnitt: jede Zelle gleich der AFM-Tabelle, Grenzen benachbart, Schnittpunkt nachgerechnet (viele Lagen, Gewichte)', () => {
  const WX = [{}, { tempC: -27 }, { tempC: 0 }, { tempC: 25 }, { tempC: 37.3 }, { qnhHpa: 1035 }, { qnhHpa: 985 }, { windKt: 0.5 },
    { windDir: 242, windKt: 18 }, { windDir: 62, windKt: 6.5 }, { qnhHpa: 959.1, tempC: 12.8 }];
  const fx = ui.fmtExact;
  let grids = 0, cells = 0, xs = 0;
  ['', '620', '600', '577', '500'].forEach((massText) => WX.forEach((over) => {
    const p = parts(wxMoe(over), { detailsOpen: true, massText });
    if (p.kind !== 'result') return;
    const label = JSON.stringify(over) + ' ' + massText;
    const h = details(p.body);
    // je Phase ihre Ausschnitte (geteilt am Kopf der Phase); Tabelle nach dem Gewicht im Kopf, sonst die Haupttabelle
    h.split('<tbody><tr class="perf-steps-ph">').slice(1).forEach((tb) => {
      const ph = /^<th colspan="3" scope="rowgroup">(Start|Landung)/.exec(tb);
      assert.ok(ph, label);
      const ch = P2008.charts[ph[1] === 'Start' ? 'takeoff' : 'landing'];
      const gs = afmGrids(tb);
      assert.ok(gs.length >= 1 && has(tb, ph[1] === 'Start' ? AFM_LEGEND : AFM_LEGEND_LDG), label + ' Legende');
      // eine Gewichtstabelle (unter der leichtesten, genau auf einer): ihr Gewicht steht nur im Kopf der Phase
      const src = /<span class="perf-steps-src">([^<]*)<\/span>/.exec(tb)[1];
      const one = /· ([\d.]+)&nbsp;kg$/.exec(src);
      const headKg = one ? afmNum(one[1] + ' kg') : undefined;
      gs.forEach((g) => {
        const pieces = g.split(' ‖ ');
        assert.ok(!pieces[0].startsWith('Gegenwind'), label + ': keine Gegenwind-Tabelle beim P2008');
        grids++;
        const capKg = pieces[0] ? afmNum(pieces[0]) : undefined;
        const kg = capKg !== undefined ? capKg : headKg;
        const lw = (ch.lowerWeights || []).find((w) => w.mass.kg === kg);
        const table = lw ? lw.table : ch.table;
        assert.equal(table.axes.length, 2, label);
        const cols = pieces[1].split(' | ');
        const rows = pieces.slice(2).map((r) => { const k = r.indexOf(': '); return { label: r.slice(0, k), cells: r.slice(k + 2).split(' | ') }; });
        // Linien: entweder ein Tabellenwert (blau) oder untere Grenze, Eingabe (blau), obere Grenze – benachbart
        const lineOk = (ls, ax) => {
          if (ls.length === 1) { assert.ok(/^\[/.test(ls[0]) && ax.values.includes(afmNum(ls[0])), label + ' ' + ls); return; }
          assert.equal(ls.length, 3, label);
          const lo = afmNum(ls[0]), hi = afmNum(ls[2]), x = afmNum(ls[1]);
          assert.ok(/^\[/.test(ls[1]) && !/^\[/.test(ls[0]) && !/^\[/.test(ls[2]), label + ' ' + ls);
          const j = ax.values.indexOf(lo);
          assert.ok(j >= 0 && ax.values[j + 1] === hi && x > lo && x < hi, label + ' benachbart ' + ls);
        };
        lineOk(rows.map((r) => r.label), table.axes[0]);
        lineOk(cols, table.axes[1]);
        const cellAt = (rv, cv) => table.cells[table.axes[0].values.indexOf(rv)][table.axes[1].values.indexOf(cv)];
        rows.forEach((r) => r.cells.forEach((c, ci) => {
          const rIn = /^\[/.test(r.label), cIn = /^\[/.test(cols[ci]);
          if (rIn && cIn) { assert.ok(/^\*[^*]+\*$/.test(c), label + ' Schnittpunkt ' + c); return; }
          if ((rows.length === 3 && rIn) || (cols.length === 3 && cIn)) { assert.equal(c, '~', label + ' leer auf der Eingabe'); return; }
          const v = cellAt(afmNum(r.label), afmNum(cols[ci]));
          assert.equal(c, (rIn || cIn ? '~' : '') + fx(v[0]) + '/' + fx(v[1]), label + ' Zelle ' + r.label + ' / ' + cols[ci]);
          cells++;
        }));
        // Schnittpunkt bei Interpolation in beiden Achsen aus den Grenzen und der Eingabe nachgerechnet (Spalten zuerst)
        if (rows.length === 3 && cols.length === 3) {
          const [r0, r1, r2] = rows.map((r) => r.label), [c0, c1, c2] = cols;
          const lerp = (a, b, x, x0, x1) => a + (x - x0) * (b - a) / (x1 - x0);
          const inRow = (rl, n) => lerp(cellAt(afmNum(rl), afmNum(c0))[n], cellAt(afmNum(rl), afmNum(c2))[n], afmNum(c1), afmNum(c0), afmNum(c2));
          const x = [0, 1].map((n) => lerp(inRow(r0, n), inRow(r2, n), afmNum(r1), afmNum(r0), afmNum(r2)));
          assert.equal(rows[1].cells[1], '*' + fx(x[0]) + '/' + fx(x[1]) + '*', label + ' Schnittpunkt nachgerechnet');
          xs++;
        }
      });
    });
  }));
  assert.ok(grids >= 100 && cells >= 300 && xs >= 60, [grids, cells, xs].join(' '));
});

test('Version: perf.js und perf-ui.js VERSION 6, Kern als PerfCore; ungleicher Kern ergibt «Rechenfehler»', () => {
  assert.equal(ui.VERSION, 6);
  assert.equal(core.VERSION, ui.VERSION);
  const src = fs.readFileSync(path.join(ROOT, 'perf', 'perf-ui.js'), 'utf8');
  assert.ok(src.includes("var core = isNode ? require('./perf.js') : (root && root.PerfCore);"));
  assert.ok(src.includes('VERSION gleich dem ?v= in index.html und in perf/perf.js halten.'));
  const v = core.VERSION;
  try {
    core.VERSION = v + 1;
    const h = render(wxMoe());
    assert.ok(has(h, 'Rechenfehler – keine Berechnung.'));
    assertNoResult(h, 'Version');
  } finally {
    core.VERSION = v;
  }
});

test('Browsercode ohne ?., ?? und Lookbehind, ohne BOM, nur LF; Namensräume EDTR; keine Reste anderer Plätze', () => {
  ['perf/perf.js', 'perf/perf-ui.js'].forEach((rel) => {
    const buf = fs.readFileSync(path.join(ROOT, rel));
    const src = buf.toString('utf8');
    assert.ok(!src.includes('?.'), rel + ': ?.');
    assert.ok(!src.includes('??'), rel + ': ??');
    assert.ok(!src.includes('(?<'), rel + ': Lookbehind');
    assert.ok(!(src.charCodeAt(0) === 0xfeff), rel + ': BOM');
    assert.ok(!buf.includes(13), rel + ': CR');
    // Namen anderer Plätze: im Kern nur der technische Alias LszkPerfCore
    const rest = src.replace(/LszkPerfCore/g, '');
    ['EDSF', 'Edsf', 'edsf', 'Hotzenwald', 'Hütten', 'LSZK', 'Lszk', 'lszk', 'Speck', 'FGZO', 'fgzo', 'Pfäffikon', 'Europe/Zurich', 'D-ESIA']
      .forEach((w) => assert.ok(!rest.includes(w), rel + ' enthält ' + w));
  });
  const src = fs.readFileSync(path.join(ROOT, 'perf', 'perf-ui.js'), 'utf8');
  assert.ok(!src.includes('LszkPerfCore'), 'die Anzeige nimmt nur window.PerfCore');
  [
    "var STORE_KEY = 'edtr-perf-aircraft';", "var OPEN_KEY = 'edtr-perf-open';", "var TZ = 'Europe/Berlin';",
    "if (w.src !== 'moe') return { ok: false, code: w.src === 'bas' ? 'source-bas' : 'no-source' };",
    'win.EdtrPerf = { update: update, version: VERSION, _tick: tick };', 'else if (win.EDTR_WX) update(win.EDTR_WX);',
    'var USE_REMOTE_WIND = true;'
  ].forEach((s) => assert.ok(src.includes(s), 'fehlt: ' + s));
});

test('CSS und HTML: nur Klassen und IDs mit Präfix perf-; Pflichthinweis rot und fett', () => {
  const selectors = ui.CSS.replace(/\{[^}]*\}/g, ' ').replace(/@media[^{]*\{/g, ' ');
  const names = selectors.match(/[.#][a-zA-Z][\w-]*/g) || [];
  assert.ok(names.length > 10);
  names.forEach((n) => assert.ok(n.slice(1).startsWith('perf-'), 'CSS ' + n));
  [[wxMoe({ rain1hMm: 1 }), '620', true], [wxMoe({ tempC: 35, qnhHpa: 1000, windKt: 0.5 }), undefined, false], [wxMoe(), '500', true]].forEach(([w, mt, rw]) => {
    const p = parts(w, { detailsOpen: true, massText: mt, remoteWind: rw });
    const html = p.sel + p.mass + p.body + p.teaser;
    (html.match(/class="[^"]*"/g) || []).forEach((c) => c.slice(7, -1).split(/\s+/).forEach((k) => assert.ok(k.startsWith('perf-'), 'Klasse ' + k)));
    (html.match(/ id="[^"]*"/g) || []).forEach((i) => assert.ok(i.slice(5, -1).startsWith('perf-'), 'ID ' + i));
    assert.ok(!/style=/.test(html), 'kein style im HTML');
  });
  const rule = /\.perf-foot \{([^}]*)\}/.exec(ui.CSS);
  assert.ok(rule && /color: #f87171;/.test(rule[1]) && /font-weight: 700;/.test(rule[1]), rule && rule[1]);
  assert.equal(ui.TEXT.advice, 'Die Werte sind nur ein Anhaltspunkt. Für die Flugvorbereitung in jedem Fall das AFM der Maschine heranziehen.');
});

test('Durchlauf: nie NaN, undefined, null oder Infinity im HTML, nie eine Ausnahme (beide Stellungen des Schalters)', () => {
  let n = 0;
  [true, false].forEach((remoteWind) => [null, 0, 62, 152, 242].forEach((dir) => [0, 0.6, 2, 8.7, 22, 45].forEach((kt) =>
    [-30, 0, 10.8, 25.1, 49.9].forEach((t) => [[0, 0, undefined], [0.4, null, '620'], [null, null, '500'], [null, 1.2, '650']].forEach(([h, r, mt]) => {
      const p = parts(wxMoe({ windDir: dir, windKt: kt, gustKt: kt ? kt * 1.5 : null, tempC: t, rain1hMm: h, rainMmH: r }),
        { detailsOpen: true, massText: mt, remoteWind });
      assertClean(p.sel + p.mass + p.body + p.teaser, [remoteWind, dir, kt, t, h, r, mt].join('/'));
      n++;
    })))));
  assert.equal(n, 1200);
});

/* ── Browserteil boot() mit nachgebautem window/document ───── */

// Nachgebautes Element: innerHTML mit Schreibzähler; <details class="perf-details"> und <select id="perf-ac"> werden zu
// Objekten (open bzw. value); jedes Schreiben mit <input id="perf-mass-in"> legt ein neues, leeres Feld an.
function fakeEl(env, id, style) {
  return {
    id, html: '', style: Object.assign({}, style), listeners: {}, children: [], details: null, select: null, input: null, err: null, open: false,
    get innerHTML() { return this.children.length ? this.children.map((c) => c.innerHTML).join('') : this.html; },
    set innerHTML(v) {
      this.html = String(v);
      env.writes++;
      env.writesBy[this.id] = (env.writesBy[this.id] || 0) + 1;
      this.details = this.html.includes('<details class="perf-details"') ? { open: this.html.includes('<details class="perf-details" open>') } : null;
      const s = /<select id="perf-ac"[^>]*>(.*?)<\/select>/.exec(this.html);
      this.select = null;
      if (s) {
        const opts = [...s[1].matchAll(/<option value="([^"]*)"( selected)?>/g)];
        const pick = opts.find((o) => o[2]) || opts[0];
        this.select = { id: 'perf-ac', value: pick ? pick[1] : '' };
      }
      this.input = /<input id="perf-mass-in"[^>]*>/.test(this.html) ? fakeInput(env) : null;
      this.err = this.html.includes('<div class="perf-mass-err" id="perf-mass-err" role="alert"></div>') ? { textContent: '' } : null;
    },
    querySelector(q) {
      if (q === 'details.perf-details') return this.details;
      if (q === 'select') return this.select;
      if (q === 'input') return this.input;
      if (q === '.perf-mass-err') return this.err;
      return null;
    },
    addEventListener(type, fn) { this.listeners[type] = fn; },
    appendChild(c) { this.children.push(c); if (c.id) env.nodes[c.id] = c; return c; },
    getAttribute: (n) => (n === 'data-airfield' ? 'edtr' : null)
  };
}
function fakeInput(env) {
  let value = '';
  return {
    id: 'perf-mass-in', attrs: {},
    get value() { return value; },
    set value(v) { value = String(v); env.valueWrites++; },
    typed(v) { value = String(v); },
    setSelectionRange() {},
    setAttribute(n, v) { this.attrs[n] = String(v); },
    getAttribute(n) { return Object.prototype.hasOwnProperty.call(this.attrs, n) ? this.attrs[n] : null; }
  };
}
function fakeBrowser(opts) {
  opts = opts || {};
  const env = {
    clock: NOW, fetchUrls: [], failPerf: !!opts.failPerf, intervals: [], timeouts: [], docListeners: {},
    writes: 0, writesBy: {}, nodes: {}, valueWrites: 0, store: Object.assign({}, opts.store),
    files: Object.assign({
      'perf/aircraft/index.json': INDEX_RAW, 'perf/airfields/edtr.json': AF, 'perf/aircraft/p2008.json': P2008,
      'perf/aircraft/c172s.json': C172S
    }, opts.files)
  };
  const card = fakeEl(env, 'perf-card');
  const content = fakeEl(env, 'perf-content');
  const box = opts.noBox ? null : fakeEl(env, 'perf-box', { display: 'none' });
  const teaser = opts.noBox ? null : fakeEl(env, 'perf-teaser-text');
  [card, content, box, teaser].forEach((el) => { if (el) env.nodes[el.id] = el; });
  const styles = [];
  const doc = {
    readyState: opts.readyState || 'interactive', hidden: false, activeElement: null,
    head: { appendChild: (el) => { styles.push(el); } },
    getElementById: (id) => {
      if (opts.noCard) return null;
      if (id === 'perf-style') return styles.find((s) => s.id === 'perf-style') || null;
      return env.nodes[id] || null;
    },
    createElement: (tag) => (tag === 'style' ? { tagName: 'STYLE', id: '', textContent: '' } : fakeEl(env, '')),
    addEventListener: (type, fn) => { env.docListeners[type] = fn; }
  };
  const fail = () => { throw new Error('SecurityError'); };
  const win = {
    document: doc,
    EDTR_WX: opts.initialWx,
    localStorage: opts.storeThrows ? { getItem: fail, setItem: fail, removeItem: fail } : {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(env.store, k) ? env.store[k] : null),
      setItem: (k, v) => { env.store[k] = String(v); },
      removeItem: (k) => { delete env.store[k]; }
    },
    setInterval: (fn, ms) => { env.intervals.push({ fn, ms }); return env.intervals.length; },
    setTimeout: (fn, ms) => { env.timeouts.push({ fn, ms }); return env.timeouts.length; },
    fetch: (url) => {
      env.fetchUrls.push(url);
      const p = url.split('?')[0];
      if (env.failPerf && p.startsWith('perf/')) return Promise.reject(new Error('offline'));
      const data = env.files[p];
      if (data === undefined) return Promise.resolve({ ok: false, status: 404, json: () => Promise.reject(new Error('404')) });
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(JSON.parse(JSON.stringify(data))) });
    }
  };
  Object.assign(env, { win, doc, card, content, box, teaser, styles });
  Object.defineProperty(env, 'sel', { get: () => env.nodes['perf-sel'] || null });
  Object.defineProperty(env, 'mass', { get: () => env.nodes['perf-mass'] || null });
  Object.defineProperty(env, 'body', { get: () => env.nodes['perf-body'] || null });
  return env;
}
async function settle() { for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r)); }
function startBrowser(t, opts) {
  const env = fakeBrowser(opts);
  t.mock.method(Date, 'now', () => env.clock);
  ui.boot(env.win);
  return env;
}
const shown = (env) => text(env.content.innerHTML);
const teaserText = (env) => text(env.teaser.innerHTML.replace(/<span class="perf-(?:t-tag|sr)">[^<]*<\/span>/g, '')).replace(/ ,/g, ',').trim();
function choose(env, id) {
  const s = env.sel.querySelector('select');
  s.value = id;
  env.sel.listeners.change({ target: s });
}
function evilWx() {
  const evil = {};
  Object.defineProperty(evil, 'tempC', { enumerable: true, get() { throw new Error('kaputt'); } });
  return evil;
}
const REF_TEASER = 'Tecnam P2008JC · Piste 24 · Wind Möhlin Rollstrecke: Start 205 m · Landung 239 m, gesamt 589 m';

test('boot: Box versteckt bis zum ersten update, dann sofort Zahlen; window.EdtrPerf; nur die drei Datendateien geladen', async (t) => {
  const env = startBrowser(t);
  await settle();
  assert.equal(env.box.style.display, 'none');
  assert.equal(env.content.innerHTML, '');
  assert.deepEqual(env.content.children.map((c) => c.id), ['perf-sel', 'perf-mass', 'perf-body']);
  assert.equal(env.styles.length, 1);
  assert.equal(env.styles[0].textContent, ui.CSS);
  assert.equal(env.win.EdtrPerf.version, ui.VERSION);
  assert.deepEqual([env.win.EdsfPerf, env.win.LszkPerf], [undefined, undefined]);
  assert.deepEqual(env.intervals.map((i) => i.ms), [60000]);
  env.win.EdtrPerf.update(wxMoe());
  assert.equal(env.box.style.display, 'block');
  await settle();
  assert.ok(shown(env).includes('Start 205 m 393 m 575 m'), shown(env));
  assert.ok(env.body.innerHTML.includes(REMOTE_NOTE), 'Hinweis in der Hinweisfarbe');
  assert.equal(teaserText(env), REF_TEASER);
  assert.deepEqual(env.timeouts, [], 'kein Warten auf einen Flugplatzstatus');
  assert.ok(!env.fetchUrls.some((u) => u.startsWith('data/')), env.fetchUrls.join(' '));
  assert.deepEqual(env.fetchUrls.map((u) => u.split('?')[0]).sort(), ['perf/aircraft/index.json', 'perf/aircraft/p2008.json', 'perf/airfields/edtr.json']);
  // Abruf ohne Cache (?t= und no-store)
  assert.ok(env.fetchUrls.every((u) => /\?t=\d+$/.test(u)), env.fetchUrls.join(' '));
});

test('boot: EDTR_WX beim Start einmal gelesen; ohne #perf-card nichts tun; ohne Box nur die Karte', async (t) => {
  let env = startBrowser(t, { initialWx: wxMoe() });
  await settle();
  assert.equal(env.box.style.display, 'block');
  assert.ok(teaserText(env).includes('Rollstrecke: Start 205 m'));
  env = fakeBrowser({ noCard: true });
  ui.boot(env.win);
  assert.doesNotThrow(() => env.win.EdtrPerf.update(wxMoe()));
  await settle();
  assert.equal(env.fetchUrls.length, 0);
  assert.equal(env.writes, 0);
  env = fakeBrowser({ noBox: true, initialWx: wxMoe() });
  ui.boot(env.win);
  await settle();
  assert.equal(env.card.style.display, 'block');
  assert.ok(shown(env).includes('Start 205 m 393 m 575 m'), shown(env));
});

test('boot: Altern über den Takt lässt die Zahlen verschwinden; kaputtes update ergibt Rechenfehler bis zum nächsten gültigen', async (t) => {
  const env = startBrowser(t);
  await settle();
  env.win.EdtrPerf.update(wxMoe({ time: NOW - 44 * MIN }));
  await settle();
  assert.ok(env.teaser.innerHTML.includes('perf-t-row'));
  env.clock = NOW + 2 * MIN;
  env.intervals[0].fn();
  assert.ok(!env.content.innerHTML.includes('perf-grid'));
  assert.equal(teaserText(env), 'Start- und Landestrecke · Tecnam P2008JC Messwerte veraltet – keine Berechnung');
  env.win.EdtrPerf.update(wxMoe({ time: env.clock - 5 * MIN }));
  await settle();
  assert.ok(teaserText(env).includes('Start 205 m'));
  assert.doesNotThrow(() => env.win.EdtrPerf.update(evilWx()));
  assert.ok(shown(env).includes('Rechenfehler – keine Berechnung.'));
  assert.equal(teaserText(env), 'Start- und Landestrecke Rechenfehler – keine Berechnung');
  env.win.EdtrPerf.update(wxMoe({ time: env.clock - 5 * MIN }));
  await settle();
  assert.ok(teaserText(env).includes('Start 205 m') && !shown(env).includes('Rechenfehler'));
  // leere Schnittstelle der Seite (Wetterdaten nicht ladbar): keine Zahlen
  env.win.EdtrPerf.update({ src: null, srcLabel: null, time: null, ageMin: null, stale: true, windKt: null, windDir: null, gustKt: null,
    tempC: null, dewC: null, humPct: null, qnhHpa: null, qfeHpa: null, rainMmH: null, rain1hMm: null });
  assert.equal(teaserText(env), 'Start- und Landestrecke · Tecnam P2008JC Keine aktuellen Messwerte – keine Berechnung');
  // Ersatzquelle der Seite: keine Zahlen
  env.win.EdtrPerf.update(wxMoe({ src: 'bas', time: env.clock - 5 * MIN }));
  assert.equal(teaserText(env), 'Start- und Landestrecke · Tecnam P2008JC Nur Ersatzwerte aus Basel – keine Berechnung');
});

test('boot: Platzstation mit QNH aus Möhlin – der Takt prüft dessen Messzeit qnhTime (Befund N3): über 45 min keine Zahlen mehr', async (t) => {
  const env = startBrowser(t);
  await settle();
  const t0 = NOW - 1 * MIN;
  env.win.EdtrPerf.update({ src: 'platz', srcLabel: 'Wetterstation am Platz', time: t0, ageMin: 1, stale: false,
    windKt: 8, windDir: 60, gustKt: 12, windDir10: 62,
    windSamples: [{ time: t0, windKt: 8, windDir: 60 }, { time: t0 - 5 * MIN, windKt: 7, windDir: 70 }],
    tempC: 5, dewC: 2, humPct: 81, qnhHpa: 1029.5, qfeHpa: 988.3, rainMmH: 0, rain1hMm: 0,
    rainSrc: 'moe', qnhSrc: 'moe', qnhCheck: 'abweichung', qnhTime: NOW - 44 * MIN });
  await settle();
  assert.ok(env.teaser.innerHTML.includes('perf-t-row') && shown(env).includes('QNH 1029,5 hPa (Möhlin) · Wind'), shown(env));
  env.clock = NOW + 2 * MIN;    // Meldung am Platz 3 min alt, QNH aus Möhlin 46 min
  env.intervals[0].fn();
  assert.ok(!env.content.innerHTML.includes('perf-grid'));
  assert.ok(shown(env).includes('Messwert fehlt (QNH) – keine Berechnung.'), shown(env));
  assert.equal(teaserText(env), 'Start- und Landestrecke · Tecnam P2008JC Messwert fehlt – keine Berechnung');
});

test('boot: Auf- und Zuklappen gemerkt (edtr-perf-open), Musterwahl gespeichert (edtr-perf-aircraft), privater Modus', async (t) => {
  // drittes Muster nur für diesen Test (Kopie des P2008 mit eigener Kennung; die ausgelieferte Liste prüft der Test zur C172S)
  const B = clone(P2008);
  B.id = 'p2008b';
  B.label = 'Tecnam P2008JC Probe';
  const files = {
    'perf/aircraft/index.json': { schema: 2, default: 'p2008', aircraft: INDEX_RAW.aircraft.concat([{ id: 'p2008b', label: 'Tecnam P2008JC Probe', registrations: ['D-EXXX'], file: 'p2008b.json' }]) },
    'perf/aircraft/p2008b.json': B
  };
  const env = startBrowser(t, { files });
  await settle();
  assert.equal(env.box.open, false, 'Standard zu');
  env.box.open = true;
  env.box.listeners.toggle();
  assert.equal(env.store['edtr-perf-open'], '1');
  env.box.open = false;
  env.box.listeners.toggle();
  assert.ok(!('edtr-perf-open' in env.store));
  env.win.EdtrPerf.update(wxMoe());
  await settle();
  assert.equal(teaserText(env), REF_TEASER);
  choose(env, 'p2008b');
  assert.equal(teaserText(env), 'Start- und Landestrecke Lade Flugzeug- und Platzdaten …');
  await settle();
  assert.equal(env.store['edtr-perf-aircraft'], 'p2008b');
  assert.equal(teaserText(env), REF_TEASER.replace('Tecnam P2008JC', 'Tecnam P2008JC Probe'));
  assert.ok(shown(env).includes('D-EXXX · max. 650 kg'), shown(env));
  // nächster Seitenaufruf: gespeichertes Muster und offene Box
  env.store['edtr-perf-open'] = '1';
  const next = fakeBrowser({ store: env.store, initialWx: wxMoe(), files });
  ui.boot(next.win);
  assert.equal(next.box.open, true);
  await settle();
  assert.ok(teaserText(next).startsWith('Tecnam P2008JC Probe'), teaserText(next));
  // gespeichertes Muster gibt es nicht mehr: Standard
  const gone = fakeBrowser({ store: { 'edtr-perf-aircraft': 'gibtesnicht' }, initialWx: wxMoe() });
  ui.boot(gone.win);
  await settle();
  assert.equal(teaserText(gone), REF_TEASER);
  // privater Modus: kein Fehler
  const priv = fakeBrowser({ storeThrows: true, initialWx: wxMoe() });
  assert.doesNotThrow(() => ui.boot(priv.win));
  await settle();
  assert.ok(teaserText(priv).includes('Start 205 m'));
});

test('boot: Gewichtsfeld beim P2008 – Höchstgewicht im Feld, Tippen rechnet nach 700 ms, ungültig ohne Zahlen', async (t) => {
  const env = startBrowser(t, { initialWx: wxMoe() });
  await settle();
  const el = env.mass.querySelector('input');
  assert.ok(el, 'Feld fehlt');
  assert.equal(el.value, '650', 'Höchstgewicht im Feld');
  el.typed('620');
  env.mass.listeners.input({ target: el });
  assert.ok(teaserText(env).includes('Start 205 m'), 'vor der Ruhezeit unverändert');
  const tm = env.timeouts[env.timeouts.length - 1];
  assert.equal(tm.ms, ui.MASS_DEBOUNCE_MS);
  tm.fn();
  assert.equal(teaserText(env), 'Tecnam P2008JC · 620 kg · Piste 24 · Wind Möhlin Rollstrecke: Start 179 m · Landung 239 m, gesamt 589 m');
  // ungültig: Fehlertext am Feld, keine Zahlen
  el.typed('62.0');
  env.mass.listeners.change({ target: el });
  assert.equal(env.mass.querySelector('.perf-mass-err').textContent, 'Bitte ganze kg eingeben, z. B. 620.');
  assert.equal(el.getAttribute('aria-invalid'), 'true');
  assert.equal(teaserText(env), 'Start- und Landestrecke · Tecnam P2008JC Gewicht ungültig – keine Berechnung');
  // über dem Höchstgewicht
  el.typed('700');
  env.mass.listeners.change({ target: el });
  assert.equal(env.mass.querySelector('.perf-mass-err').textContent.replace(/ /g, ' '), '700 kg: über dem Höchstgewicht von 650 kg – keine Berechnung.');
  // wieder gültig
  el.typed('600');
  env.mass.listeners.change({ target: el });
  assert.equal(env.mass.querySelector('.perf-mass-err').textContent, '');
  assert.equal(el.getAttribute('aria-invalid'), 'false');
  assert.ok(teaserText(env).startsWith('Tecnam P2008JC · 600 kg · Piste 24'), teaserText(env));
});

/* ── Cessna 172S (D-ELSH), zweites Muster (Plan Cessna 172S, Abschnitt 3) ─ */
// Sollwerte aus der Handrechnung in tests/perf-c172s.test.js (Fälle C, D, F, F′, F″)

const C172_START = ' ‖ 10 °C | [15,0 °C] | 20 °C ‖ 0 ft: 283/481 | ~ | 304/516 ‖ [925 ft]: ~ | *318,9375/541,5125* | ~ ‖ 1.000 ft: 309/525 | ~ | 333/565';
const C172_LANDING = ' ‖ 10 °C | [15,0 °C] | 20 °C ‖ 0 ft: 173/403 | ~ | 179/412 ‖ [925 ft]: ~ | *181,55/416,75* | ~ ‖ 1.000 ft: 179/412 | ~ | 185/423';
const C172_DEV_START = '* Abweichung vom AFM S. 5-16, 0 ft / 20 °C: über 15 m gedruckt 348 m (Druckfehler), gerechnet mit 368 m (englisches Original: 1.205 ft).';
const C172_DEV_LANDING = '* Abweichung vom AFM S. 5-23, 5.000 ft / 20 °C: Rollstrecke gedruckt 206 m (Druckfehler), gerechnet mit 216 m (englisches Original: 705 ft).';
const C172_READING = '4 Druckfehler in den AFM-Tabellen sind korrigiert und mit * markiert.';
const C172_QUELLE = 'Quelle: Handbuch der baugleichen D-EKSK (deutsche Ausgabe). Massgebend ist das Handbuch der D-ELSH.';

test('C172S Anzeige (Fall F): Zahlen wie die Handrechnung, Auswahl, Unterzeile, Gewichtshinweis, Rechenweg mit Quelle und Graszuschlag, keine Faktorzeile', () => {
  const html = render(wxMoe(), { aircraft: C172S, selectedId: 'c172s', detailsOpen: true });
  assertClean(html);
  assert.equal(block(html, '06'), null, 'Rückenwindpiste gezeigt');
  const b = block(html, '24');
  assert.ok(has(b, 'Piste 24 · Gegenwind 9 kt (Möhlin) Rollstrecke über 15 m verfügbar Start 335 m 536 m 575 m Landung 246 m 457 m gesamt ab 15 m Höhe 405 m'), text(b));
  // Kippfall (F′): ohne Wind 590 m über 15 m, nur bis 1.145 kg
  assert.ok(has(b, 'Start reicht nur mit dem Möhlin-Gegenwind: ohne Wind 590 m über 15 m (verfügbar 575 m) und nur bis 1.145 kg möglich.'), text(b));
  assert.ok(has(b, 'Landung: Gesamtstrecke ab 15 m Höhe länger als verfügbar.'), text(b));
  assert.ok(html.includes('<option value="p2008">Tecnam P2008JC</option><option value="c172s" selected>Cessna 172S</option>'), 'Auswahl');
  assert.equal(text(/<div class="perf-ac-sub" id="perf-ac-sub">(.*?)<\/div>/.exec(html)[1]).trim(), 'D-ELSH · max. 1.158 kg');
  assert.equal(text(/<div class="perf-mass-hint" id="perf-mass-hint">(.*?)<\/div>/.exec(html)[1]), 'Zwischen 999, 1.090 und 1.158 kg interpoliert (darunter 999 kg).');
  assert.ok(!has(html, 'Eingerechnet nach AFM'), 'keine Faktorzeile');
  const d = details(html), dt = text(d);
  assert.deepEqual(afmGrids(d), [C172_START, C172_LANDING]);
  [
    'Eingaben: 1.158 kg, Landung 1.158 kg · Druckhöhe 925 ft (QNH 1013,3, Platz 925 ft) · 15,0 °C · trocken',
    'AFM: Kurzstart mit Klappen 10° und Kurzlandung mit Klappen 30° (Kapitel 4), Geschwindigkeiten nach AFM ' + C172_QUELLE,
    'Piste 24 (242°) · Gegenwind 9,99 kt → 9 kt',
    'Start · AFM S. 5-14 · 1.158 kg ' + AFM_LEGEND,
    COLS_START + 'interpoliert 318,9375 m 541,5125 m',
    'Gegenwind 9 kt: −10 % je 9 kt = −10 % ≈287,04 m ≈487,36 m',
    'Gras +15 % der Rollstrecke (≈+47,84 m) 334,89 m 535,21 m',
    'aufgerundet 335 m 536 m',
    'Landung · AFM S. 5-23 · max. 1.158 kg ' + AFM_LEGEND_LDG,
    COLS_LDG + 'interpoliert 181,55 m 416,75 m',
    'Gegenwind 9 kt: −10 % je 9 kt = −10 % 163,395 m 375,075 m',
    'Gras +45 % der Rollstrecke (+81,6975 m) 245,1 m 456,78 m',
    'aufgerundet 246 m 457 m davon Flug ab 15 m Höhe bis zum Aufsetzen 211 m ' +
      'Die Rollstrecke ist in beiden Werten dieselbe. Laut AFM-Tabelle sind es rund 235 m Flug, danach geändert durch den Gegenwind.',
    'Nicht berücksichtigt: Pistenneigung, Sicherheitszuschlag. ' + C172_READING
  ].forEach((s) => assert.ok(dt.includes(s), 'fehlt: ' + s + '\n' + dt));
  // 1.158 kg: keine korrigierte Zelle im Ausschnitt, aber der Satz in der Lesehilfe
  assert.ok(!d.includes('perf-afm-dev') && !d.includes('perf-steps-dev'), 'kein Stern, keine Zeile');
  assert.ok(dt.trim().endsWith(C172_READING), dt);
  // nass: das AFM nennt für nasses Gras keinen Wert (Start und Landung), «möglich bis» offen
  const wet = render(wxMoe({ rain1hMm: 0.6 }), { aircraft: C172S });
  const warn = /<div class="perf-cond perf-warn" role="note"><div>(.*?)<\/div><\/div>/.exec(wet);
  assert.equal(text(warn[1]), 'Nass (Möhlin: 0,6 mm Regen in der letzten Stunde): kein AFM-Wert für nasses Gras – Strecken können deutlich länger sein.');
  assert.ok(has(block(wet, '24'), 'Ob mit weniger Gewicht möglich, ist nass offen: kein AFM-Wert.'), text(block(wet, '24')));
  // nicht in Kurzzeile und Karte ausserhalb des Rechenwegs
  const p = parts(wxMoe(), { aircraft: C172S, detailsOpen: true });
  ['Druckfehler', 'Quelle:', 'D-EKSK'].forEach((w) => assert.ok(!p.body.replace(details(p.body), '').includes(w) && !p.teaser.includes(w), w));
});

test('C172S Abweichungen vom AFM: 1.050 kg Stern an 368 und Zeile; 1.158 kg ohne; Landung auf 4.500 ft «216*»; kaputte Liste rechnet', () => {
  // 1.050 kg windstill (Fall D an 925 ft): Ausschnitt 999 kg mit der korrigierten Zelle 0 ft / 20 °C
  const d = details(parts(wxMoe({ windKt: 0.6 }), { aircraft: C172S, detailsOpen: true, massText: '1050' }).body);
  assert.deepEqual(devGrids(d).slice(0, 2), [
    '1.090 kg ‖ 10 °C | [15,0 °C] | 20 °C ‖ 0 ft: 244/418 | ~ | 263/449 ‖ [925 ft]: ~ | *275,2375/470,0375* | ~ ‖ 1.000 ft: 267/456 | ~ | 287/490',
    '999 kg ‖ 10 °C | [15,0 °C] | 20 °C ‖ 0 ft: 200/345 | ~ | 216/368* ‖ [925 ft]: ~ | *226,0375/386,5625* | ~ ‖ 1.000 ft: 220/376 | ~ | 235/402'
  ]);
  assert.ok(d.includes('216<span class="perf-afm-2">368' + DEV_MARK + '</span>'), 'Stern hinter 368, in der Zeile über 15 m');
  assert.equal(d.split('perf-steps-dev').length - 1, 1, 'eine Zeile (beide Pisten teilen die Tabelle)');
  const dt = text(d);
  assert.ok(dt.includes('235 402 ' + C172_DEV_START + ' ' + COLS_START + 'interpoliert für 1.050 kg ≈253,61 m ≈433,35 m'), dt);
  assert.ok(dt.includes('Gras +15 % der Rollstrecke (≈+38,04 m) 291,66 m 471,39 m aufgerundet 292 m 472 m'), dt);
  assert.ok(dt.trim().endsWith(C172_READING));
  // 1.158 kg windstill: weder Stern noch Zeile, aber der Satz
  const e = details(parts(wxMoe({ windKt: 0.6 }), { aircraft: C172S, detailsOpen: true }).body);
  assert.ok(!e.includes('perf-afm-dev') && !e.includes('perf-steps-dev') && text(e).includes(C172_READING), text(e));
  // Landung auf einer Platzkopie in 4.500 ft, 20 °C: Zeilen 4.000 und 5.000 ft, Spalte 20 °C; 216 mit Stern, 206 (4.000 ft,
  // so gedruckt und richtig) ohne
  const af = clone(AF);
  af.elevation.value = 4500;
  const l = parts(wxMoe({ windKt: 0.6, tempC: 20 }), { aircraft: C172S, airfield: af, detailsOpen: true });
  assert.equal(l.kind, 'result');
  const ld = details(l.body);
  const lg = devGrids(ld);
  assert.equal(lg[lg.length - 1], ' ‖ [20 °C] ‖ 4.000 ft: ~206/456 ‖ [4.500 ft]: *211/467,5* ‖ 5.000 ft: ~216*/479');
  assert.ok(ld.includes('<td class="perf-afm-in">216' + DEV_MARK + '<span class="perf-afm-2">479</span></td>'), ld);
  assert.ok(text(ld).includes(C172_DEV_LANDING + ' ' + COLS_LDG + 'interpoliert 211 m 467,5 m'), text(ld));
  assert.ok(!text(ld).includes(C172_DEV_START));
  // fehlerhafte afmDeviations: Karte rechnet wie ohne Abweichungen, keine Ausnahme
  [undefined, 'kaputt', { a: 1 }, [null, { phase: 'landing' }], C172S.afmDeviations.map((x) => Object.assign({}, x, { output: 'gesamt' }))].forEach((list, i) => {
    const ac = clone(C172S);
    ac.afmDeviations = list;
    let p;
    assert.doesNotThrow(() => { p = parts(wxMoe({ windKt: 0.6 }), { aircraft: ac, detailsOpen: true, massText: '1050' }); }, 'Liste ' + i);
    assert.equal(p.kind, 'result', 'Liste ' + i);
    assert.ok(!p.body.includes('perf-afm-dev') && !p.body.includes('Druckfehler'), 'Liste ' + i);
    assert.ok(has(block(p.body, '24'), 'Start 292 m 472 m 575 m'), 'Liste ' + i);
  });
});

test('C172S parseMass: 579 bis 1.158 kg, «1.050» gilt; Fehlertexte mit Beispiel «1.128»', () => {
  const kg = (t) => ui.parseMass(t, C172S).kg;
  [['1.050', 1050], ['1050', 1050], ['1158', 1158], ['579', 579], ["1'050", 1050]].forEach(([t, v]) => assert.equal(kg(t), v, t));
  const err = (t) => ui.parseMass(t, C172S).error.replace(/ /g, ' ');
  assert.equal(err('578'), '578 kg: unplausibel tief (unter 579 kg) – keine Berechnung.');
  assert.equal(err('1159'), '1.159 kg: über dem Höchstgewicht von 1.158 kg – keine Berechnung.');
  ['abc', '1.05', '1050,5', '10.50'].forEach((t) => assert.equal(err(t), 'Bitte ganze kg eingeben, z. B. 1.128.', t));
  assert.equal(ui.parseMass('62.0', P2008).error, 'Bitte ganze kg eingeben, z. B. 620.');
});

test('boot mit der ausgelieferten Liste: Start P2008, Wechsel auf C172S (Laden, Speicher, Kurzzeile, Feld 1.158, 1.050 kg), zurück, neuer Seitenaufruf', async (t) => {
  const env = startBrowser(t, { initialWx: wxMoe() });
  await settle();
  assert.equal(teaserText(env), REF_TEASER);
  assert.ok(!env.fetchUrls.some((u) => u.startsWith('perf/aircraft/c172s.json')), 'C172S noch nicht geladen');
  assert.equal(env.sel.querySelector('select').value, 'p2008');
  choose(env, 'c172s');
  assert.equal(teaserText(env), 'Start- und Landestrecke Lade Flugzeug- und Platzdaten …');
  await settle();
  assert.equal(env.store['edtr-perf-aircraft'], 'c172s');
  assert.equal(teaserText(env), 'Cessna 172S · Piste 24 · Wind Möhlin Rollstrecke: Start 335 m, nur mit Gegenwind · Landung 246 m, gesamt 457 m');
  assert.ok(shown(env).includes('D-ELSH · max. 1.158 kg'), shown(env));
  const el = env.mass.querySelector('input');
  assert.equal(el.value, '1158', 'Höchstgewicht im Feld');
  // 1.050 kg tippen: nach der Ruhezeit gerechnet (Fall F″)
  el.typed('1050');
  env.mass.listeners.input({ target: el });
  env.timeouts[env.timeouts.length - 1].fn();
  assert.ok(teaserText(env).startsWith('Cessna 172S · 1.050 kg · Piste 24'), teaserText(env));
  assert.ok(shown(env).includes('Start 267 m 429 m 575 m'), shown(env));
  // zurück zum P2008: Gewicht wieder sein Höchstgewicht, Zahlen wie zuvor
  choose(env, 'p2008');
  await settle();
  assert.equal(env.mass.querySelector('input').value, '650');
  assert.equal(teaserText(env), REF_TEASER);
  assert.equal(env.store['edtr-perf-aircraft'], 'p2008');
  // neuer Seitenaufruf mit gespeicherter C172S: beginnt mit ihr
  const next = fakeBrowser({ store: { 'edtr-perf-aircraft': 'c172s' }, initialWx: wxMoe() });
  ui.boot(next.win);
  await settle();
  assert.ok(teaserText(next).startsWith('Cessna 172S · Piste 24'), teaserText(next));
  assert.equal(next.mass.querySelector('input').value, '1158');
});
