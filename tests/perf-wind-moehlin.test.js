// Wind aus Möhlin angerechnet (perf/perf-ui.js, Schalter USE_REMOTE_WIND = true; Befund M1 der Prüfung vom 01.12.2026):
// – Herkunft sichtbar: Pistenblock «Gegenwind 5 kt (Möhlin)», Kurzzeile «… · Piste 06 · Wind Möhlin», Hinweis «Wind
//   gemessen in Möhlin …» in der Hinweisfarbe (perf-note) – nur, wenn wirklich Gegenwind ≥ 1 kt angerechnet ist
// – Kippfall: Die Karte rechnet die gezeigte Piste ein zweites Mal ohne Wind. Reicht eine Phase nur mit dem Gegenwind,
//   steht im Pistenblock eine Zeile in amber und die Rollstrecke der Kurzzeile wird amber mit «nur mit Gegenwind»;
//   «möglich bis» nennt dann auch das Gewicht ohne Wind.
// Sollwerte aus der unabhängigen Handrechnung (tests/helpers/p2008-hand.js: eigene Abschrift der AFM-Tabellen, exakte
// Brüche), nicht aus dem Rechenkern. Fälle: Kipp, kein Kipp, Grenze 637/638 kg, Windstille, Schalter false, «möglich bis»
// mit Wind, Kipp mit «auch mit 550 kg nicht», nass, Kipp der Rollstrecke (Start und Landung), Rechnung ohne Wind scheitert.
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
const clone = (o) => JSON.parse(JSON.stringify(o));

// 01.12.2026, 11:00 Uhr in Herten (MEZ)
const NOW = Date.UTC(2026, 11, 1, 10, 0);
const MIN = 60000;

// Heisser Tag: 35 °C, QNH 1000 hPa (Druckhöhe 1.289 ft); Wind aus 062° (Piste 06 genau von vorn)
function wxMoe(over) {
  return Object.assign({
    src: 'moe', srcLabel: 'MeteoSchweiz Möhlin (10 km)', time: NOW - 5 * MIN, ageMin: 5, stale: false,
    windKt: 5, windDir: 62, gustKt: 8, tempC: 35, dewC: 10, humPct: 21, qnhHpa: 1000, qfeHpa: 966.6, rainMmH: 0, rain1hMm: 0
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
// Feststellungen eines Pistenblocks als [Klasse, Text]
function findings(blockHtml) {
  return [...blockHtml.matchAll(/<div class="perf-finding ([^"]+)">(.*?)<\/div>/g)].map((m) => [m[1], text(m[2]).trim()]);
}
// Kurzzeile: Kopf und Zeile als Text, mit Farbmarken [amber]/[red] vor der Zahl, ohne Hinweiswörter für Screenreader
function teaser(t) {
  const vis = t.replace(/<span class="perf-sr">[^<]*<\/span>/g, '').replace(/<b class="perf-(amber|red)">/g, '[$1]');
  const head = /<span class="perf-t-head">(.*?)<\/span>/.exec(vis);
  const row = /<span class="perf-t-row">(.*)<\/span>$/.exec(vis);
  return [text(head[1]).trim(), row ? text(row[1]).replace(/ ,/g, ',').trim() : null];
}
const NOTE = '<div class="perf-note">Wind gemessen in Möhlin, 10 km östlich – am Platz kann er abweichen.</div>';
const MUTED = '<div class="perf-hint">Wind gemessen in Möhlin, 10 km östlich – am Platz kann er abweichen.</div>';
const R06 = (r) => r.runways.find((x) => x.id === '06');
const HOT = { tempC: 35, qnhHpa: 1000 };

test('Kippfall: 35 °C, QNH 1000, 650 kg, Möhlin 062°/5 kt – Start 06 reicht nur mit dem Gegenwind (ohne Wind 533 m > 510 m, bis 637 kg)', () => {
  // Handrechnung: mit 5 kt Gegenwind (280,825 − 25) · 1,10 → 282 m | (484,5068 − 25) · 1,10 → 506 m ≤ 510 m (möglich);
  // ohne Wind 309 | 533 m > 510 m, möglich bis 637 kg (Fall C in tests/perf-edtr-daten.test.js)
  const w = R06(H.run(Object.assign({ windKt: 5, windDir: 62 }, HOT)));
  const n = R06(H.run(Object.assign({ windKt: 0, windDir: null }, HOT)));
  assert.deepEqual([w.kt, w.takeoff.m, w.possible, w.landing.m], [5, [282, 506], true, [291, 640]]);
  assert.deepEqual([n.takeoff.m, n.possible, n.limitState, n.limitKg, n.landing.m], [[309, 533], false, 'limit', 637, [324, 673]]);
  const p = parts(wxMoe());
  assert.equal(p.kind, 'result');
  const b = block(p.body, '06');
  assert.equal(block(p.body, '24'), null, 'Rückenwindpiste nicht gezeigt');
  assert.ok(has(b, 'Piste 06 · Gegenwind 5 kt (Möhlin) Rollstrecke über 15 m verfügbar Start 282 m 506 m 510 m Landung 291 m 640 m gesamt ab 15 m Höhe 405 m'), text(b));
  assert.deepEqual(findings(b), [
    ['perf-amber', 'Start reicht nur mit dem Möhlin-Gegenwind: ohne Wind 533 m über 15 m (verfügbar 510 m) und nur bis 637 kg möglich.'],
    ['perf-amber', 'Landung: Gesamtstrecke ab 15 m Höhe länger als verfügbar.']
  ]);
  assert.ok(b.includes('<div class="perf-finding perf-amber">Start reicht nur mit dem Möhlin-Gegenwind: ohne Wind 533&nbsp;m über 15&nbsp;m (verfügbar 510&nbsp;m) und nur bis 637&nbsp;kg möglich.</div>'), b);
  assert.ok(!has(b, 'nicht möglich'), 'mit Wind ist der Start möglich: keine Zeile «nicht möglich»');
  // die Strecken mit Wind bleiben ohne Farbe (sie passen); die Zeile darunter warnt
  assert.ok(b.includes('<td>506&nbsp;m</td>') && b.includes('<td>282&nbsp;m</td>'), b);
  // Kurzzeile: Herkunft im Kopf, Rollstrecke amber mit Grund
  assert.deepEqual(teaser(p.teaser), ['Tecnam P2008JC · Piste 06 · Wind Möhlin', 'Rollstrecke: Start [amber]282 m, nur mit Gegenwind · Landung [amber]291 m, gesamt [amber]640 m']);
  assert.ok(p.teaser.includes('<span class="perf-t-ph"><span class="perf-nw">Start <b class="perf-amber">282&nbsp;m</b>,</span> <span class="perf-nw">nur mit Gegenwind</span></span>'), p.teaser);
  // Hinweis zur Messung in der Hinweisfarbe
  assert.ok(p.body.includes(NOTE) && !p.body.includes(MUTED));
  // Texte als Konstanten
  assert.deepEqual([ui.TEXT.remoteSrc, ui.TEXT.onlyWind, ui.TEXT.onlyWindNoValue, ui.TEASER.remoteWind, ui.TEASER.onlyWind],
    ['Möhlin', 'reicht nur mit dem Möhlin-Gegenwind', 'nur mit dem Möhlin-Gegenwind gerechnet: ohne Wind kein Wert', 'Wind Möhlin', 'nur mit Gegenwind']);
});

test('Kippfall an der Grenze: 638 kg kippt (ohne Wind 512 m, bis 637 kg), 637 kg nicht (ohne Wind 510 m = verfügbar)', () => {
  const w638 = R06(H.run(Object.assign({ windKt: 5, windDir: 62, massKg: 638 }, HOT)));
  const n638 = R06(H.run(Object.assign({ windKt: 0, windDir: null, massKg: 638 }, HOT)));
  const n637 = R06(H.run(Object.assign({ windKt: 0, windDir: null, massKg: 637 }, HOT)));
  assert.deepEqual([w638.takeoff.m, w638.possible, n638.takeoff.m, n638.limitState, n638.limitKg, n637.takeoff.m, n637.possible],
    [[269, 484], true, [296, 512], 'limit', 637, [295, 510], true]);
  let p = parts(wxMoe(), { massText: '638' });
  assert.deepEqual(findings(block(p.body, '06'))[0],
    ['perf-amber', 'Start reicht nur mit dem Möhlin-Gegenwind: ohne Wind 512 m über 15 m (verfügbar 510 m) und nur bis 637 kg möglich.']);
  assert.deepEqual(teaser(p.teaser), ['Tecnam P2008JC · 638 kg · Piste 06 · Wind Möhlin', 'Rollstrecke: Start [amber]269 m, nur mit Gegenwind · Landung [amber]291 m, gesamt [amber]640 m']);
  p = parts(wxMoe(), { massText: '637' });
  assert.deepEqual(findings(block(p.body, '06')), [['perf-amber', 'Landung: Gesamtstrecke ab 15 m Höhe länger als verfügbar.']], 'kein Kippfall');
  assert.deepEqual(teaser(p.teaser), ['Tecnam P2008JC · 637 kg · Piste 06 · Wind Möhlin', 'Rollstrecke: Start 268 m · Landung [amber]291 m, gesamt [amber]640 m']);
  assert.ok(p.body.includes(NOTE), 'Herkunft weiter sichtbar');
});

test('Kippfall schon bei 1 kt angerechnetem Gegenwind (639 kg): Herkunft, Warnzeile und Hinweisfarbe erscheinen', () => {
  // Befund N1 der Nachprüfung: Die Schwelle «ab 1 kt angerechnet» war ohne Test (Mutation «ab 2 kt» überlebte).
  const w = R06(H.run(Object.assign({ windKt: 1, windDir: 62, massKg: 639 }, HOT)));
  const n = R06(H.run(Object.assign({ windKt: 0, windDir: null, massKg: 639 }, HOT)));
  assert.deepEqual([w.kt, w.possible, w.takeoff.m[0], n.possible, n.takeoff.m[1], n.limitKg], [1, true, 292, false, 514, 637]);
  const p = parts(wxMoe({ windKt: 1 }), { massText: '639' });
  const b = block(p.body, '06');
  assert.ok(has(b, 'Piste 06 · Gegenwind 1 kt (Möhlin)'), text(b));
  assert.deepEqual(findings(b)[0],
    ['perf-amber', 'Start reicht nur mit dem Möhlin-Gegenwind: ohne Wind 514 m über 15 m (verfügbar 510 m) und nur bis 637 kg möglich.']);
  const t = teaser(p.teaser);
  assert.equal(t[0], 'Tecnam P2008JC · 639 kg · Piste 06 · Wind Möhlin');
  assert.ok(t[1].startsWith('Rollstrecke: Start [amber]292 m, nur mit Gegenwind'), t[1]);
  assert.ok(p.body.includes(NOTE) && !p.body.includes(MUTED), 'Hinweis in der Hinweisfarbe');
});

test('Windrichtung dreistellig, Nord als 360 (nie 000)', () => {
  const p = parts(wxMoe({ windDir: 0, windKt: 5 }));
  assert.ok(!/Wind 000°/.test(text(p.body)), text(p.body).slice(0, 400));
  assert.ok(/Wind 062°\/5,0 kt/.test(text(parts(wxMoe()).body)));
});

test('Kein Kippfall (15 °C, QNH 1013,25, 062°/10 kt): Herkunft sichtbar, Start ohne Farbe, keine Zeile', () => {
  const w = R06(H.run({ tempC: 15, qnhHpa: 1013.25, windKt: 10, windDir: 62 }));
  const n = R06(H.run({ tempC: 15, qnhHpa: 1013.25, windKt: 0, windDir: null }));
  assert.deepEqual([w.takeoff.m, w.possible, n.takeoff.m, n.possible], [[200, 388], true, [255, 443], true]);
  const p = parts(wxMoe({ tempC: 15, qnhHpa: 1013.25, windKt: 10 }));
  const b = block(p.body, '06');
  assert.ok(has(b, 'Piste 06 · Gegenwind 10 kt (Möhlin)'), text(b));
  assert.deepEqual(findings(b), [['perf-amber', 'Landung: Gesamtstrecke ab 15 m Höhe länger als verfügbar.']]);
  assert.deepEqual(teaser(p.teaser), ['Tecnam P2008JC · Piste 06 · Wind Möhlin', 'Rollstrecke: Start 200 m · Landung [amber]233 m, gesamt [amber]582 m']);
  assert.ok(p.body.includes(NOTE));
  assert.ok(!has(p.body, 'Möhlin-Gegenwind') && !has(p.teaser, 'nur mit'));
});

test('Windstill (0,6 kt) am heissen Tag: nichts angerechnet – keine Herkunft am Gegenwind, Hinweis gedämpft, «bis 637 kg» wie bisher', () => {
  const p = parts(wxMoe({ windKt: 0.6 }));
  const b = block(p.body, '06');
  assert.ok(has(b, 'Piste 06 · ohne Windkorrektur') && !has(p.body, '(Möhlin)') && !has(p.body, 'Möhlin-Gegenwind'), text(b));
  assert.deepEqual(findings(b), [
    ['perf-amber', 'Start: über 15 m länger als verfügbar.'],
    ['perf-amber', 'Start mit 650 kg nicht möglich, bis 637 kg möglich.'],
    ['perf-amber', 'Landung: Gesamtstrecke ab 15 m Höhe länger als verfügbar.']
  ]);
  assert.deepEqual(teaser(p.teaser), ['Tecnam P2008JC · windstill', 'Rollstrecke: Start [amber]309 m, über 15 m [amber]533 m · Landung [amber]324 m, gesamt [amber]673 m']);
  assert.ok(p.body.includes(MUTED) && !p.body.includes(NOTE));
  // Gegenwindkomponente unter 1 kt (Wind aus 150°, 2° hinter quer zu 06: 8 · cos 88° = 0,28 kt): nichts angerechnet
  const q = parts(wxMoe({ windDir: 150, windKt: 8 }));
  assert.ok(has(block(q.body, '06'), 'Gegenwind unter 1 kt (nicht angerechnet)') && !has(q.teaser, 'Möhlin') && q.body.includes(MUTED), text(q.body));
});

test('Schalter USE_REMOTE_WIND false: keine Herkunft «Möhlin» am Gegenwind, keine zweite Rechnung, kein Kippfall', () => {
  const orig = core.compute;
  let n = 0;
  let p;
  try {
    core.compute = function () { n++; return orig.apply(this, arguments); };
    p = parts(wxMoe(), { remoteWind: false });
  } finally {
    core.compute = orig;
  }
  assert.equal(n, 1);
  assert.ok(!has(p.body, '(Möhlin)') && !has(p.body, 'Möhlin-Gegenwind') && !p.body.includes(NOTE) && !p.body.includes(MUTED), text(p.body));
  assert.deepEqual(teaser(p.teaser)[0], 'Tecnam P2008JC · Wind nicht angerechnet');
  // beide Pisten ohne Wind: 06 mit 650 kg nicht möglich, bis 637 kg (wie die Handrechnung ohne Wind)
  assert.deepEqual(findings(block(p.body, '06')).slice(0, 2), [
    ['perf-amber', 'Start: über 15 m länger als verfügbar.'],
    ['perf-amber', 'Start mit 650 kg nicht möglich, bis 637 kg möglich.']
  ]);
});

test('«möglich bis» mit Wind (062°/2 kt): «bis 643 kg möglich (ohne Wind bis 637 kg)»; ohne Wind auch 550 kg zu schwer: «(ohne Wind auch mit 550 kg nicht)»', () => {
  const w = R06(H.run(Object.assign({ windKt: 2, windDir: 62 }, HOT)));
  assert.deepEqual([w.takeoff.m, w.limitState, w.limitKg], [[298, 522], 'limit', 643]);
  let p = parts(wxMoe({ windKt: 2 }));
  assert.deepEqual(findings(block(p.body, '06')).slice(0, 2), [
    ['perf-amber', 'Start: über 15 m länger als verfügbar.'],
    ['perf-amber', 'Start mit 650 kg nicht möglich, bis 643 kg möglich (ohne Wind bis 637 kg).']
  ]);
  assert.deepEqual(teaser(p.teaser)[1], 'Rollstrecke: Start [amber]298 m, über 15 m [amber]522 m · Landung [amber]311 m, gesamt [amber]660 m');
  // Testplatz mit TORA 06 = 350 m: mit 5 kt möglich bis 559 kg, ohne Wind mit keinem Gewicht (550 kg: 363 m)
  const R350 = [{ id: '06', bearingTrue: 62, tora: 350, lda: 405 }, { id: '24', bearingTrue: 242, tora: 575, lda: 405 }];
  const af = clone(AF);
  af.runways[0].takeoffAvailable.value = 350;
  const w5 = R06(H.run(Object.assign({ windKt: 5, windDir: 62 }, HOT), R350));
  const n0 = R06(H.run(Object.assign({ windKt: 0, windDir: null }, HOT), R350));
  const n550 = R06(H.run(Object.assign({ windKt: 0, windDir: null, massKg: 550 }, HOT), R350));
  assert.deepEqual([w5.limitState, w5.limitKg, n0.limitState, n550.takeoff.m], ['limit', 559, 'none', [208, 363]]);
  p = parts(wxMoe(), { airfield: af });
  assert.deepEqual(findings(block(p.body, '06'))[1], ['perf-amber', 'Start mit 650 kg nicht möglich, bis 559 kg möglich (ohne Wind auch mit 550 kg nicht).']);
});

test('Kippfall mit «auch mit 550 kg nicht» (TORA 350 m, 555 kg) und nass («ob mit weniger Gewicht möglich, ist nass offen»)', () => {
  const R350 = [{ id: '06', bearingTrue: 62, tora: 350, lda: 405 }, { id: '24', bearingTrue: 242, tora: 575, lda: 405 }];
  const w = R06(H.run(Object.assign({ windKt: 5, windDir: 62, massKg: 555 }, HOT), R350));
  const n = R06(H.run(Object.assign({ windKt: 0, windDir: null, massKg: 555 }, HOT), R350));
  assert.deepEqual([w.takeoff.m, w.possible, n.takeoff.m, n.limitState], [[185, 343], true, [212, 371], 'none']);
  const af = clone(AF);
  af.runways[0].takeoffAvailable.value = 350;
  let p = parts(wxMoe(), { airfield: af, massText: '555' });
  assert.deepEqual(findings(block(p.body, '06'))[0],
    ['perf-amber', 'Start reicht nur mit dem Möhlin-Gegenwind: ohne Wind 371 m über 15 m (verfügbar 350 m), auch mit 550 kg nicht möglich.']);
  // nass (Regen in Möhlin): das AFM nennt für nasses Gras keinen Wert, also keine Aussage zum Gewicht ohne Wind
  const wet = R06(H.run(Object.assign({ windKt: 0, windDir: null, runwayWet: true }, HOT)));
  assert.equal(wet.limitState, 'wet-unknown');
  p = parts(wxMoe({ rain1hMm: 0.2 }));
  assert.deepEqual(findings(block(p.body, '06'))[0],
    ['perf-amber', 'Start reicht nur mit dem Möhlin-Gegenwind: ohne Wind 533 m über 15 m (verfügbar 510 m). Ob mit weniger Gewicht möglich, ist nass offen: kein AFM-Wert.']);
  assert.deepEqual(teaser(p.teaser)[1], 'Rollstrecke: Start [amber]282 m, nur mit Gegenwind · Landung [amber]291 m, gesamt [amber]640 m');
});

test('Kippfall der Landung (Testplatz LDA 06 = 650 m): «Landung reicht nur …», Kurzzeile «Landung 291 m, nur mit Gegenwind»; ohne «möglich bis»', () => {
  const R = (tora) => [{ id: '06', bearingTrue: 62, tora, lda: 650 }, { id: '24', bearingTrue: 242, tora: 575, lda: 405 }];
  const w = R06(H.run(Object.assign({ windKt: 5, windDir: 62 }, HOT), R(650)));
  const n = R06(H.run(Object.assign({ windKt: 0, windDir: null }, HOT), R(650)));
  // Landung mit Wind 291/640 m ≤ 650 m, ohne Wind 673 m > 650 m; Start mit und ohne Wind ≤ 650 m
  assert.deepEqual([w.landing.m, n.landing.m, w.possible, n.possible], [[291, 640], [324, 673], true, true]);
  const af = (tora) => { const a = clone(AF); a.runways[0].takeoffAvailable.value = tora; a.runways[0].landingAvailable.value = 650; return a; };
  let p = parts(wxMoe(), { airfield: af(650) });
  assert.deepEqual(findings(block(p.body, '06')), [
    ['perf-amber', 'Landung reicht nur mit dem Möhlin-Gegenwind: ohne Wind 673 m gesamt ab 15 m Höhe (verfügbar 650 m).']
  ]);
  assert.deepEqual(teaser(p.teaser)[1], 'Rollstrecke: Start 282 m · Landung [amber]291 m, nur mit Gegenwind');
  // TORA 510 m dazu: beide Phasen kippen; das Gewicht ohne Wind steht nur beim Start
  p = parts(wxMoe(), { airfield: af(510) });
  assert.deepEqual(findings(block(p.body, '06')), [
    ['perf-amber', 'Start reicht nur mit dem Möhlin-Gegenwind: ohne Wind 533 m über 15 m (verfügbar 510 m) und nur bis 637 kg möglich.'],
    ['perf-amber', 'Landung reicht nur mit dem Möhlin-Gegenwind: ohne Wind 673 m gesamt ab 15 m Höhe (verfügbar 650 m).']
  ]);
  assert.deepEqual(teaser(p.teaser)[1], 'Rollstrecke: Start [amber]282 m, nur mit Gegenwind · Landung [amber]291 m, nur mit Gegenwind');
});

test('Phase mit Wind ohne Wert (Windkorrektur über 50 %): kein Kippfall; Start mit Wind möglich und ohne Wind auch: keine Zeile', () => {
  // 15 °C, QNH 1013,25, 242°/23 kt: Start 24 (231,345 − 115) · 1,10 → 128 | 316 m; Landung 92 m > 89,55 m: kein Wert
  const p = parts(wxMoe({ tempC: 15, qnhHpa: 1013.25, windDir: 242, windKt: 23 }));
  const b = block(p.body, '24');
  assert.ok(has(b, 'Piste 24 · Gegenwind 23 kt (Möhlin) Rollstrecke über 15 m verfügbar Start 128 m 316 m 575 m Landung – – 405 m'), text(b));
  assert.deepEqual(findings(b), [['perf-nov', 'Landung: Windkorrektur über 50 % – kein Wert.']]);
  assert.deepEqual(teaser(p.teaser), ['Tecnam P2008JC · Piste 24 · Wind Möhlin', 'Rollstrecke: Start 128 m · Landung kein Wert']);
});

test('Kippfall mit dem leichtesten Gewicht (TORA 350 m, 550 kg): «Für weniger Gewicht hat das AFM keine Tabelle.»', () => {
  const R350 = [{ id: '06', bearingTrue: 62, tora: 350, lda: 405 }, { id: '24', bearingTrue: 242, tora: 575, lda: 405 }];
  const w = R06(H.run(Object.assign({ windKt: 5, windDir: 62, massKg: 550 }, HOT), R350));
  const n = R06(H.run(Object.assign({ windKt: 0, windDir: null, massKg: 550 }, HOT), R350));
  assert.deepEqual([w.takeoff.m, w.possible, n.takeoff.m, n.limitState], [[180, 335], true, [208, 363], 'lowest']);
  const af = clone(AF);
  af.runways[0].takeoffAvailable.value = 350;
  const p = parts(wxMoe(), { airfield: af, massText: '550' });
  assert.deepEqual(findings(block(p.body, '06'))[0],
    ['perf-amber', 'Start reicht nur mit dem Möhlin-Gegenwind: ohne Wind 363 m über 15 m (verfügbar 350 m). Für weniger Gewicht hat das AFM keine Tabelle.']);
});

test('Kippfall der Rollstrecke (Testplatz TORA und LDA 06 = 300 m): Zeile für Start und Landung, Kurzzeile bleibt amber wie mit Wind', () => {
  const R300 = [{ id: '06', bearingTrue: 62, tora: 300, lda: 300 }, { id: '24', bearingTrue: 242, tora: 575, lda: 405 }];
  const w = R06(H.run(Object.assign({ windKt: 5, windDir: 62 }, HOT), R300));
  const n = R06(H.run(Object.assign({ windKt: 0, windDir: null }, HOT), R300));
  // mit Wind passen die Rollstrecken (282 und 291 m ≤ 300 m), ohne Wind nicht (309 und 324 m)
  assert.deepEqual([w.takeoff.m, w.landing.m, w.limitState, n.takeoff.m, n.landing.m], [[282, 506], [291, 640], 'none', [309, 533], [324, 673]]);
  const af = clone(AF);
  af.runways[0].takeoffAvailable.value = 300;
  af.runways[0].landingAvailable.value = 300;
  const p = parts(wxMoe(), { airfield: af });
  assert.deepEqual(findings(block(p.body, '06')), [
    ['perf-amber', 'Start: über 15 m länger als verfügbar.'],
    ['perf-amber', 'Start auch mit 550 kg nicht möglich.'],
    ['perf-amber', 'Rollstrecke beim Start reicht nur mit dem Möhlin-Gegenwind: ohne Wind 309 m (verfügbar 300 m).'],
    ['perf-amber', 'Landung: Gesamtstrecke ab 15 m Höhe länger als verfügbar.'],
    ['perf-amber', 'Rollstrecke bei der Landung reicht nur mit dem Möhlin-Gegenwind: ohne Wind 324 m (verfügbar 300 m).']
  ]);
  assert.deepEqual(teaser(p.teaser)[1], 'Rollstrecke: Start [amber]282 m, über 15 m [amber]506 m · Landung [amber]291 m, gesamt [amber]640 m');
});

test('Rechnung ohne Wind scheitert: jede Phase mit Wert gilt als Kippfall «ohne Wind kein Wert» (lieber eine Warnung zu viel)', () => {
  const orig = core.compute;
  let p;
  try {
    core.compute = function (ac, af, inp) {
      if (inp.windKt === 0) return { ok: false, error: { code: 'internal', message: 'Probe' } };
      return orig.apply(this, arguments);
    };
    p = parts(wxMoe({ tempC: 15, qnhHpa: 1013.25, windKt: 10 }));
  } finally {
    core.compute = orig;
  }
  assert.deepEqual(findings(block(p.body, '06')), [
    ['perf-amber', 'Start nur mit dem Möhlin-Gegenwind gerechnet: ohne Wind kein Wert.'],
    ['perf-amber', 'Landung: Gesamtstrecke ab 15 m Höhe länger als verfügbar.'],
    ['perf-amber', 'Landung nur mit dem Möhlin-Gegenwind gerechnet: ohne Wind kein Wert.']
  ]);
  assert.deepEqual(teaser(p.teaser)[1], 'Rollstrecke: Start [amber]200 m, nur mit Gegenwind · Landung [amber]233 m, gesamt [amber]582 m');
  // «möglich bis» mit Wind: ohne Rechnung ohne Wind keine Aussage dazu
  try {
    core.compute = function (ac, af, inp) {
      if (inp.windKt === 0) return { ok: false, error: { code: 'internal', message: 'Probe' } };
      return orig.apply(this, arguments);
    };
    p = parts(wxMoe({ windKt: 2 }));
  } finally {
    core.compute = orig;
  }
  assert.deepEqual(findings(block(p.body, '06'))[1], ['perf-amber', 'Start mit 650 kg nicht möglich, bis 643 kg möglich (ohne Wind keine Aussage).']);
});

test('Kopf der Kurzzeile: «Piste 06 · Wind Möhlin» nie länger als der bisher längste Kopf «Wind nicht angerechnet» (iPhone 375 px)', () => {
  [undefined, '620'].forEach((massText) => {
    const on = teaser(parts(wxMoe(), { massText }).teaser)[0];
    const off = teaser(parts(wxMoe(), { massText, remoteWind: false }).teaser)[0];
    assert.ok(on.endsWith('Piste 06 · Wind Möhlin') && off.endsWith('Wind nicht angerechnet'), on + ' | ' + off);
    assert.ok(on.length <= off.length, on + ' (' + on.length + ') länger als ' + off + ' (' + off.length + ')');
  });
  // die Kurzzeile hat weiter genau zwei Elemente (Kopf und Zeile): «Wind Möhlin» steht im Kopf, nicht als eigenes Element
  const t = parts(wxMoe()).teaser;
  assert.equal((t.match(/<span class="perf-t-(?:head|row|tag)/g) || []).length, 2, t);
});
