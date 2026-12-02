// Wind der Wetterstation am Platz im Rechner (perf/perf-ui.js VERSION 2, Plan Platzstation Abschnitt 2, Regel V4):
// – Fenster der Meldungen bis 12 min vor der jüngsten, mindestens 2 Meldungen, je Piste der kleinste Gegenwind aller
//   Meldungen (unter 1 kt zählt 0, ohne Richtung keine Gutschrift) und der kleinsten Stärke mit der 10-min-Richtung;
//   grösstes H ≥ 1 kt: nur diese Piste mit floor(H); sonst beide Pisten ohne Wind. Böen nie.
// – Texte je Quelle: «Gegenwind 6 kt (Platz)», «… reicht nur mit dem gemessenen Gegenwind», «Gegenwind vorsichtig
//   angerechnet: kleinster Wert aus 3 Meldungen der letzten 10 min, Böen nie.», «Erst eine Meldung …», «Kein
//   durchgehender Gegenwind …», Messwertzeile «(Momentanwert), Böe 12 kt», kein Zusatz in der Kurzzeile.
// – Altersgrenze 20 min, Schalter USE_REMOTE_WIND gilt nur für Möhlin, riesige Böe ändert nichts, Regen nur aus Möhlin.
// Sollwerte: H aus der eigenen Rechnung im Test (Komponenten mit cos, Minimum, nicht aus perf-ui.js abgeschrieben), die
// Strecken aus der unabhängigen Handrechnung tests/helpers/p2008-hand.js (exakte Brüche, eigene Abschrift der AFM-Tabellen).
// Sollfälle des Plans (35 °C, QNH 1000, 650 kg): 060°/8, 070°/7, 055°/9 kt -> Piste 06 mit 6 kt, Start 276/500 m;
// ein Abruf 200°/4 -> keine Gutschrift, beide Pisten 309/533 m.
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
const AF = readJson('perf/airfields/edtr.json');
const LIST = ui.parseIndex(readJson('perf/aircraft/index.json')).list;

// 01.12.2026, 11:00 Uhr in Herten (MEZ); jüngste Meldung 10:58 Uhr
const NOW = Date.UTC(2026, 11, 1, 10, 0);
const MIN = 60000;
const T0 = NOW - 2 * MIN;
const HOT = { tempC: 35, qnhHpa: 1000 };

// Schnittstelle der Seite für die Platzstation; samples: [[Minuten vor der jüngsten, kt, Richtung]], jüngste zuerst
function wxPlatz(samples, over) {
  const ws = samples.map(([m, kt, dir]) => ({ time: T0 - m * MIN, windKt: kt, windDir: dir }));
  return Object.assign({
    src: 'platz', srcLabel: 'Wetterstation am Platz', time: T0, ageMin: 2, stale: false,
    windKt: ws[0].windKt, windDir: ws[0].windDir, gustKt: 12, windDir10: 62, windSamples: ws,
    tempC: 35, dewC: 10, humPct: 21, qnhHpa: 1000, qfeHpa: 966.6, rainMmH: 0, rain1hMm: 0,
    rainSrc: 'moe', qnhSrc: 'platz', qnhCheck: 'ok'
  }, over);
}
function wxMoe(over) {
  return Object.assign({
    src: 'moe', srcLabel: 'MeteoSchweiz Möhlin (10 km)', time: NOW - 5 * MIN, ageMin: 5, stale: false,
    windKt: 5, windDir: 62, gustKt: 8, tempC: 35, dewC: 10, humPct: 21, qnhHpa: 1000, qfeHpa: 966.6, rainMmH: 0, rain1hMm: 0,
    windDir10: null, windSamples: null, rainSrc: 'moe', qnhSrc: 'moe', qnhCheck: null
  }, over);
}
function parts(wx, over) {
  return ui.renderParts(Object.assign({ dataState: 'ready', list: LIST, aircraft: P2008, airfield: AF, wx, nowMs: NOW, detailsOpen: false, afmTag: false }, over));
}
function text(html) {
  return html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ');
}
const has = (html, s) => text(html).includes(s);
function block(html, id) {
  const start = html.indexOf('<section class="perf-block" aria-label="Piste ' + id + '">');
  return start < 0 ? null : html.slice(start, html.indexOf('</section>', start) + 10);
}
function findings(blockHtml) {
  return [...blockHtml.matchAll(/<div class="perf-finding ([^"]+)">(.*?)<\/div>/g)].map((m) => [m[1], text(m[2]).trim()]);
}
// Kurzzeile: Kopf und Zeile als Text, Farbmarken [amber]/[red] vor der Zahl, ohne Hinweiswörter für Screenreader
function teaser(t) {
  const vis = t.replace(/<span class="perf-sr">[^<]*<\/span>/g, '').replace(/<b class="perf-(amber|red)">/g, '[$1]');
  const head = /<span class="perf-t-head">(.*?)<\/span>/.exec(vis);
  const row = /<span class="perf-t-row">(.*)<\/span>$/.exec(vis);
  return [text(head[1]).trim(), row ? text(row[1]).replace(/ ,/g, ',').trim() : null];
}
// Startstrecken [Rollstrecke, über 15 m] je gezeigter Piste aus der Karte
function starts(html) {
  return ['06', '24'].filter((id) => block(html, id)).map((id) => {
    const m = /Start (\d+) m (\d+) m/.exec(text(block(html, id)));
    return [id, +m[1], +m[2]];
  });
}
const R = (hand, id) => hand.runways.find((x) => x.id === id);
const comp = (kt, dir, brg) => kt * Math.cos((dir - brg) * Math.PI / 180);   // eigene Rechnung der Komponente
const calc = (w) => ui.calcWindPlatz(ui.adaptEdtrWx(w, NOW), AF);
const CREDIT = (n) => '<div class="perf-hint">Gegenwind vorsichtig angerechnet: kleinster Wert aus ' + n + ' Meldungen der letzten 10 min, Böen nie.</div>';
const FEW = 'Erst eine Meldung der Platzstation in den letzten 10 min: Wind nicht angerechnet, beide Pisten ohne Wind gerechnet. Mit Rückenwind länger.';
const NONE = 'Kein durchgehender Gegenwind in den letzten 10 min: beide Pisten ohne Wind gerechnet. Mit Rückenwind länger.';
const STEADY = [[0, 8, 60], [5, 7, 70], [10, 9, 55]];

test('Sollfall 060°/8, 070°/7, 055°/9 kt (35 °C, QNH 1000, 650 kg): Piste 06 mit 6 kt, Start 276/500 m; Texte für die Platzstation', () => {
  // eigene Rechnung: Komponenten auf 062° 7,995 / 6,932 / 8,933 kt, 10-min-Richtung 062° mit der kleinsten Stärke 7 kt
  const hs = STEADY.map(([, kt, d]) => comp(kt, d, 62)).concat([7 * Math.cos(0)]);
  const hMin = Math.min(...hs);
  assert.ok(Math.abs(hMin - 6.9319) < 1e-4, String(hMin));
  const c = calc(wxPlatz(STEADY));
  assert.deepEqual([c.kind, c.runway, c.windDirTrue, c.n], ['credit', '06', 62, 3]);
  assert.ok(Math.abs(c.windKt - hMin) < 1e-9, c.windKt + ' / ' + hMin);
  // Handrechnung mit dem Gegenwind floor(H) = 6 kt
  const hand = R(H.run(Object.assign({ windKt: hMin, windDir: 62 }, HOT)), '06');
  assert.deepEqual([hand.kt, hand.takeoff.m, hand.landing.m, hand.possible], [6, [276, 500], [284, 633], true]);
  const p = parts(wxPlatz(STEADY));
  assert.equal(p.kind, 'result');
  assert.deepEqual(starts(p.body), [['06', 276, 500]], 'nur die Gegenwindpiste');
  const b = block(p.body, '06');
  assert.ok(has(b, 'Piste 06 · Gegenwind 6 kt (Platz) Rollstrecke über 15 m verfügbar Start 276 m 500 m 510 m Landung 284 m 633 m 405 m'), text(b));
  // ohne Wind 533 m über 15 m > 510 m (Handrechnung unten): Kippfall bleibt auch mit dem Wind der Platzstation
  assert.deepEqual(findings(b), [
    ['perf-amber', 'Start reicht nur mit dem gemessenen Gegenwind: ohne Wind 533 m über 15 m (verfügbar 510 m) und nur bis 637 kg möglich.'],
    ['perf-amber', 'Landung: über 15 m länger als verfügbar.']
  ]);
  // Hinweis gedämpft mit der Zahl der Meldungen; keine Möhlin-Texte
  assert.ok(p.body.includes(CREDIT(3)), p.body.slice(0, 900));
  assert.ok(!has(p.body, 'Möhlin-Gegenwind') && !has(p.body, '(Möhlin)') && !has(p.body, 'Wind gemessen in Möhlin'), text(p.body));
  // Messwertzeile: Momentanwert der jüngsten Meldung, Böe (Einzahl), kein 10-min-Mittel
  assert.ok(p.body.includes('<div class="perf-meas">Wetterstation am Platz 10:58 (vor 2 min): 35,0&nbsp;°C · QNH 1000,0&nbsp;hPa · Wind 060°/8,0&nbsp;kt (Momentanwert), Böe 12&nbsp;kt · Druckhöhe 1.289&nbsp;ft</div>'), p.body.slice(0, 900));
  assert.ok(!/10-min-Mittel|Böen 12/.test(p.body));
  // Kurzzeile ohne Zusatz zur Herkunft
  assert.deepEqual(teaser(p.teaser), ['Tecnam P2008JC · Piste 06', 'Rollstrecke: Start [amber]276 m, nur mit Gegenwind · Landung [amber]284 m, über 15 m [amber]633 m']);
  const n = R(H.run(Object.assign({ windKt: 0, windDir: null }, HOT)), '06');
  assert.deepEqual([n.takeoff.m, n.possible, n.limitKg], [[309, 533], false, 637]);
  // Texte als Konstanten
  assert.deepEqual([ui.TEXT.platzSrc, ui.TEXT.platzOnlyWind, ui.TEXT.platzOnlyWindNoValue, ui.TEXT.platzFew, ui.TEXT.platzNone],
    ['Platz', 'reicht nur mit dem gemessenen Gegenwind', 'nur mit dem gemessenen Gegenwind gerechnet: ohne Wind kein Wert', FEW, NONE]);
  assert.deepEqual([ui.VERSION, core.VERSION, ui.PLATZ_STALE_MIN, ui.PLATZ_WINDOW_MIN, ui.PLATZ_MIN_SAMPLES], [2, 2, 20, 12, 2]);
});

test('Rückenwind in einem einzigen Abruf (200°/4 kt) löscht die Gutschrift: beide Pisten ohne Wind, 309/533 m', () => {
  const s = [[0, 8, 60], [5, 4, 200], [10, 9, 55]];
  // eigene Rechnung: auf 062° ist der Abruf 200°/4 Rückenwind (−2,97 kt), auf 242° sind es die beiden anderen
  assert.ok(comp(4, 200, 62) < -2.9 && comp(8, 60, 242) < -7.9);
  const c = calc(wxPlatz(s));
  assert.deepEqual([c.kind, c.windKt, c.windDirTrue, c.runway], ['none', 0, null, null]);
  const n = H.run(Object.assign({ windKt: 0, windDir: null }, HOT));
  assert.deepEqual([R(n, '06').takeoff.m, R(n, '24').takeoff.m], [[309, 533], [309, 533]]);
  const p = parts(wxPlatz(s));
  assert.deepEqual(starts(p.body), [['06', 309, 533], ['24', 309, 533]]);
  assert.ok(has(block(p.body, '06'), 'Piste 06 · ohne Windkorrektur') && has(block(p.body, '24'), 'Piste 24 · ohne Windkorrektur'));
  assert.ok(p.body.includes('<div class="perf-hint">' + NONE + '</div>'), text(p.body));
  assert.ok(!p.body.includes('vorsichtig angerechnet'));
  assert.equal(teaser(p.teaser)[0], 'Tecnam P2008JC · Wind nicht angerechnet');
  // eine riesige Böe ändert nichts (Böen zählen nie)
  assert.equal(parts(wxPlatz(s, { gustKt: 60 })).body.replace('Böe 60', 'Böe 12'), p.body);
});

test('schwach drehender Wind (025°/2, 300°/1,5, 110°/2,5 kt): keine Piste mit durchgehendem Gegenwind', () => {
  const s = [[0, 2, 25], [5, 1.5, 300], [10, 2.5, 110]];
  assert.ok(comp(1.5, 300, 62) < 0 && comp(2, 25, 242) < 0, 'auf beiden Pisten ein Abruf mit Rückenwind');
  const c = calc(wxPlatz(s, { windDir10: 37 }));
  assert.deepEqual([c.kind, c.windKt, c.n], ['none', 0, 3]);
  const p = parts(wxPlatz(s, { windDir10: 37 }));
  assert.deepEqual(starts(p.body), [['06', 309, 533], ['24', 309, 533]]);
  assert.ok(p.body.includes(NONE));
});

test('nur eine Meldung im Fenster: keine Gutschrift, Hinweis «Erst eine Meldung …»; Fenster 12 min (0 und −10 min ja, 0 und −15 min nein)', () => {
  let p = parts(wxPlatz([[0, 8, 60]]));
  assert.deepEqual([calc(wxPlatz([[0, 8, 60]])).kind, calc(wxPlatz([[0, 8, 60]])).n], ['few', 1]);
  assert.deepEqual(starts(p.body), [['06', 309, 533], ['24', 309, 533]]);
  assert.ok(p.body.includes('<div class="perf-hint">' + FEW + '</div>'), text(p.body));
  assert.equal(teaser(p.teaser)[0], 'Tecnam P2008JC · Wind nicht angerechnet');
  // Abrufe 0 und −10 min: Gutschrift (min(8·cos 2°, 6·cos 18°, 6·cos 0°) = 5,71 -> 5 kt)
  const two = [[0, 8, 60], [10, 6, 80]];
  const h2 = Math.min(comp(8, 60, 62), comp(6, 80, 62), 6);
  const c2 = calc(wxPlatz(two));
  assert.deepEqual([c2.kind, c2.runway, c2.n], ['credit', '06', 2]);
  assert.ok(Math.abs(c2.windKt - h2) < 1e-9 && Math.floor(h2) === 5);
  assert.ok(has(block(parts(wxPlatz(two)).body, '06'), 'Piste 06 · Gegenwind 5 kt (Platz)'));
  assert.ok(parts(wxPlatz(two)).body.includes(CREDIT(2)));
  // Abrufe 0 und −15 min: der ältere liegt ausserhalb, nur eine Meldung
  assert.deepEqual([calc(wxPlatz([[0, 8, 60], [15, 6, 80]])).kind, calc(wxPlatz([[0, 8, 60], [15, 6, 80]])).n], ['few', 1]);
  // Grenze genau 12 min: zählt; 12 min 1 s nicht
  assert.equal(calc(wxPlatz([[0, 8, 60], [12, 6, 80]])).kind, 'credit');
  assert.equal(calc(wxPlatz([[0, 8, 60], [12 + 1 / 60, 6, 80]])).kind, 'few');
  // die Reihenfolge der Liste spielt keine Rolle (der Adapter sortiert, jüngste zuerst)
  assert.deepEqual(calc(wxPlatz([[10, 6, 80], [0, 8, 60]], { windKt: 8, windDir: 60 })), c2);
});

test('ein Abruf unter 1 kt zählt 0: keine Gutschrift; H 0,99 kt keine, 1,0 kt eine Gutschrift von 1 kt', () => {
  // H = 0 genau (die Meldung 060°/0,6 kt zählt 0, nicht mit ihrer Komponente 0,6 kt)
  const flaute = calc(wxPlatz([[0, 8, 60], [5, 0.6, 60], [10, 9, 55]]));
  assert.deepEqual([flaute.kind, flaute.h, flaute.windKt], ['none', 0, 0]);
  assert.deepEqual([calc(wxPlatz([[0, 8, 60], [5, 0.6, null], [10, 9, 55]])).kind, calc(wxPlatz([[0, 8, 60], [5, 0.6, null], [10, 9, 55]])).h],
    ['none', 0], 'unter 1 kt ohne Richtung: zählt 0, keine Sperre wegen der fehlenden Richtung');
  // H = 1,98 · cos 60° = 0,99 kt (Abruf aus 122°) -> keine; 2,0 · cos 60° = 1,0 kt -> 1 kt auf Piste 06
  const low = calc(wxPlatz([[0, 3, 62], [5, 1.98, 122]]));
  assert.ok(low.kind === 'none' && Math.abs(low.h - 0.99) < 1e-9, JSON.stringify(low));
  const one = calc(wxPlatz([[0, 3, 62], [5, 2, 122]]));
  assert.ok(one.kind === 'credit' && Math.abs(one.windKt - 1) < 1e-9, JSON.stringify(one));
  const hand = R(H.run(Object.assign({ windKt: 1, windDir: 62 }, HOT)), '06');
  const p = parts(wxPlatz([[0, 3, 62], [5, 2, 122]]));
  assert.deepEqual(starts(p.body), [['06'].concat(hand.takeoff.m)]);
  assert.ok(has(block(p.body, '06'), 'Piste 06 · Gegenwind 1 kt (Platz)'), text(p.body));
  // alle Abrufe unter 1 kt: windstill (Kern), Hinweis wie bei Möhlin
  const calm = parts(wxPlatz([[0, 0.5, 60], [5, 0.4, 160], [10, 0.9, 255]]));
  assert.equal(calc(wxPlatz([[0, 0.5, 60], [5, 0.4, 160], [10, 0.9, 255]])).kind, 'calm');
  assert.ok(calm.body.includes('<div class="perf-hint">' + ui.TEXT.calm + '</div>') && teaser(calm.teaser)[0] === 'Tecnam P2008JC · windstill');
});

test('Piste 24 (250°/6, 230°/5, 260°/7 kt, 10-min-Richtung 245°): kleinster Wert 4,89 kt -> 4 kt, Start 287/511 m', () => {
  const s = [[0, 6, 250], [5, 5, 230], [10, 7, 260]];
  const h = Math.min(comp(6, 250, 242), comp(5, 230, 242), comp(7, 260, 242), comp(5, 245, 242));
  assert.ok(Math.abs(h - 4.8907) < 1e-4, String(h));
  const c = calc(wxPlatz(s, { windDir10: 245 }));
  assert.deepEqual([c.kind, c.runway, c.windDirTrue], ['credit', '24', 242]);
  const hand = R(H.run(Object.assign({ windKt: h, windDir: 242 }, HOT)), '24');
  assert.deepEqual([hand.kt, hand.takeoff.m], [4, [287, 511]]);
  const p = parts(wxPlatz(s, { windDir10: 245 }));
  assert.deepEqual(starts(p.body), [['24', 287, 511]]);
  assert.ok(has(block(p.body, '24'), 'Piste 24 · Gegenwind 4 kt (Platz)'));
  assert.deepEqual(teaser(p.teaser)[0], 'Tecnam P2008JC · Piste 24');
});

test('10-min-Richtung drückt H (140°: 7 · cos 78° = 1,46 kt -> 1 kt statt 6 kt); fehlt sie oder eine Richtung ab 1 kt: keine Gutschrift', () => {
  const h = 7 * Math.cos((140 - 62) * Math.PI / 180);
  const c = calc(wxPlatz(STEADY, { windDir10: 140 }));
  assert.ok(c.kind === 'credit' && Math.abs(c.windKt - h) < 1e-9 && Math.floor(h) === 1, JSON.stringify(c));
  const hand = R(H.run(Object.assign({ windKt: h, windDir: 62 }, HOT)), '06');
  assert.deepEqual(starts(parts(wxPlatz(STEADY, { windDir10: 140 })).body), [['06'].concat(hand.takeoff.m)]);
  // ohne 10-min-Richtung: keine Gutschrift (lieber kein Wind als ein ungeprüfter)
  assert.equal(calc(wxPlatz(STEADY, { windDir10: null })).kind, 'none');
  assert.equal(calc(wxPlatz(STEADY, { windDir10: 'x' })).kind, 'none');
  // eine Meldung ab 1 kt ohne Richtung: keine Gutschrift
  assert.equal(calc(wxPlatz([[0, 8, 60], [5, 5, null], [10, 9, 55]])).kind, 'none');
  const p = parts(wxPlatz([[0, 8, 60], [5, 5, null], [10, 9, 55]]));
  assert.ok(p.body.includes(NONE) && starts(p.body).length === 2, text(p.body));
  // unbrauchbare Meldungsliste: keine Gutschrift (nie eine Lücke im Fenster)
  ['x', [], [{ time: T0, windKt: '8', windDir: 60 }], [{ time: T0, windKt: 8, windDir: 400 }], null].forEach((ws) => {
    assert.equal(calc(wxPlatz(STEADY, { windSamples: ws })).kind, 'none', JSON.stringify(ws));
  });
});

test('Altersgrenze der Platzstation 20 min (Möhlin weiter 45 min); Zukunft wie bisher', () => {
  const at = (min, over) => wxPlatz(STEADY, Object.assign({ time: NOW - min * MIN, ageMin: min }, over));
  assert.equal(ui.adaptEdtrWx(at(20), NOW).ok, true);
  assert.equal(ui.adaptEdtrWx(at(21), NOW).code, 'stale');
  assert.equal(parts(at(20)).kind, 'result');
  const p = parts(at(21));
  assert.equal(p.kind, 'no-wx');
  assert.ok(has(p.body, 'Messwerte veraltet (10:39, vor 21 min) – keine Berechnung.'), text(p.body));
  assert.equal(teaser(p.teaser)[0], 'Start- und Landestrecke · Tecnam P2008JC');
  assert.equal(ui.adaptEdtrWx(at(5, { stale: true }), NOW).code, 'stale');
  assert.equal(ui.adaptEdtrWx(at(-6), NOW).future, true);
  // Möhlin bleibt bei 45 min
  assert.equal(ui.adaptEdtrWx(wxMoe({ time: NOW - 44 * MIN }), NOW).ok, true);
  assert.equal(ui.adaptEdtrWx(wxMoe({ time: NOW - 46 * MIN }), NOW).code, 'stale');
  // fehlende Werte wie bisher
  assert.deepEqual(ui.adaptEdtrWx(wxPlatz(STEADY, { qnhHpa: null }), NOW).fields, ['qnhHpa']);
  assert.ok(has(parts(wxPlatz(STEADY, { qnhHpa: null })).body, 'Messwert fehlt (QNH) – keine Berechnung.'));
});

test('Kippfall mit dem Wind der Platzstation (062°/5, 5,5, 6 kt): «Start reicht nur mit dem gemessenen Gegenwind …» mit Handrechnung', () => {
  const s = [[0, 5, 62], [5, 5.5, 62], [10, 6, 62]];
  const w = R(H.run(Object.assign({ windKt: 5, windDir: 62 }, HOT)), '06');
  const n = R(H.run(Object.assign({ windKt: 0, windDir: null }, HOT)), '06');
  assert.deepEqual([w.takeoff.m, w.possible, n.takeoff.m, n.possible, n.limitKg], [[282, 506], true, [309, 533], false, 637]);
  const p = parts(wxPlatz(s));
  const b = block(p.body, '06');
  assert.ok(has(b, 'Piste 06 · Gegenwind 5 kt (Platz) Rollstrecke über 15 m verfügbar Start 282 m 506 m 510 m'), text(b));
  assert.deepEqual(findings(b), [
    ['perf-amber', 'Start reicht nur mit dem gemessenen Gegenwind: ohne Wind 533 m über 15 m (verfügbar 510 m) und nur bis 637 kg möglich.'],
    ['perf-amber', 'Landung: über 15 m länger als verfügbar.']
  ]);
  assert.deepEqual(teaser(p.teaser), ['Tecnam P2008JC · Piste 06', 'Rollstrecke: Start [amber]282 m, nur mit Gegenwind · Landung [amber]291 m, über 15 m [amber]640 m']);
  assert.ok(p.body.includes(CREDIT(3)));
  // Rechnung ohne Wind scheitert: «nur mit dem gemessenen Gegenwind gerechnet: ohne Wind kein Wert»
  const orig = core.compute;
  let q;
  try {
    core.compute = function (ac, af, inp) {
      if (inp.windKt === 0) return { ok: false, error: { code: 'internal', message: 'Probe' } };
      return orig.apply(this, arguments);
    };
    q = parts(wxPlatz(s));
  } finally {
    core.compute = orig;
  }
  assert.deepEqual(findings(block(q.body, '06'))[0], ['perf-amber', 'Start nur mit dem gemessenen Gegenwind gerechnet: ohne Wind kein Wert.']);
});

test('Schalter USE_REMOTE_WIND false gilt nur für Möhlin: die Platzstation rechnet weiter nach Regel V4', () => {
  const on = parts(wxPlatz(STEADY));
  const off = parts(wxPlatz(STEADY), { remoteWind: false });
  assert.deepEqual([off.body, off.teaser], [on.body, on.teaser]);
  assert.deepEqual(starts(off.body), [['06', 276, 500]]);
  // Möhlin mit false wie bisher: ohne Wind, «(nicht angerechnet)»
  const moe = parts(wxMoe(), { remoteWind: false });
  assert.ok(has(moe.body, '(nicht angerechnet)') && teaser(moe.teaser)[0] === 'Tecnam P2008JC · Wind nicht angerechnet');
});

test('Regen nur aus Möhlin: rainSrc «moe» nass, sonst Regenwert unbekannt; Möhlin unverändert (windSamples dort ohne Wirkung)', () => {
  const wet = parts(wxPlatz(STEADY, { rain1hMm: 0.6 }));
  assert.ok(has(wet.body, 'Nass (Möhlin: 0,6 mm Regen in der letzten Stunde):'), text(wet.body));
  [null, 'bas', 'platz', undefined].forEach((src) => {
    const p = parts(wxPlatz(STEADY, { rain1hMm: 0.6, rainSrc: src }));
    assert.ok(has(p.body, 'Regenwert fehlt: trocken gerechnet, Pistenzustand unbekannt.') && !has(p.body, 'Nass'), String(src));
  });
  // Möhlin: wie bisher, auch wenn die Seite windSamples und windDir10 mitschickte
  const m = parts(wxMoe());
  const m2 = parts(wxMoe({ windSamples: [{ time: NOW - 5 * MIN, windKt: 30, windDir: 242 }], windDir10: 242 }));
  assert.deepEqual([m2.body, m2.teaser], [m.body, m.teaser]);
  assert.ok(has(block(m.body, '06'), 'Piste 06 · Gegenwind 5 kt (Möhlin)') && teaser(m.teaser)[0] === 'Tecnam P2008JC · Piste 06 · Wind Möhlin');
  assert.ok(has(m.body, 'Wind 062°/5,0 kt, Böen 8 kt') && !has(m.body, 'Momentanwert'));
});

test('Rechenweg: Platzstation ohne Gutschrift «Wind nicht angerechnet», mit Gutschrift die Komponente der Gegenwindpiste', () => {
  const p = parts(wxPlatz([[0, 8, 60], [5, 4, 200], [10, 9, 55]]), { detailsOpen: true });
  assert.ok(has(p.body, 'Pisten 06 und 24 · Wind nicht angerechnet') && !has(p.body, 'windstill'), text(p.body).slice(0, 1500));
  const q = parts(wxPlatz(STEADY), { detailsOpen: true });
  assert.ok(has(q.body, 'Piste 06 (062°) · Gegenwind 6,93 kt → 6 kt'), text(q.body).slice(0, 1500));
});
