// Wind der Wetterstation am Platz im Rechner (perf/perf-ui.js VERSION 2, Plan Platzstation Abschnitt 2, Regel V4, mit den
// Nachbesserungen der Prüfung vom 02.12.2026):
// – Fenster der Meldungen bis 12 min vor der jüngsten, mindestens 2 Meldungen, je Piste der kleinste Gegenwind aller
//   Meldungen (unter 1 kt zählt 0, ohne Richtung keine Gutschrift) und der kleinsten Stärke mit der 10-min-Richtung;
//   grösstes H ≥ 1 kt: nur diese Piste mit floor(H); sonst ohne Wind. Böen nie.
// – Sperre (Befund M1): Eine Meldung über 3 kt mit mindestens 1 kt Rückenwind sperrt die Piste, ebenso die grösste Stärke
//   des Fensters mit der 10-min-Richtung; über 3 kt ohne Richtung beide. Gesperrte Pisten erscheinen nicht (auch ohne
//   Gutschrift und bei nur einer Meldung); beide gesperrt: keine Berechnung («Wind über 3 kt aus wechselnden Richtungen:
//   keine Berechnung.», Kurzzeile «Wind dreht – keine Berechnung»; ohne Richtung «Windrichtung fehlt …»).
// – Jüngste Meldung 12 min oder älter: keine Gutschrift, Hinweis «Letzte Meldung der Platzstation vor 13 min: …» (N1);
//   Hinweis zur Gutschrift mit «Ausrichtung des Windmessers am Platz nicht überprüft.» (M2); QNH-Zusatz «(Möhlin)» bzw.
//   «(ohne Vergleichswert)» (N2); QNH ohne Messzeit qnhTime oder älter als 45 min: «Messwert fehlt (QNH)» (N3); eine
//   unbrauchbare Meldung macht die Liste unbrauchbar: «Messwert fehlt (Windmeldungen)» (N4).
// – Texte je Quelle: «Gegenwind 6 kt (Platz)», «… reicht nur mit dem gemessenen Gegenwind», Messwertzeile «(Momentanwert),
//   Böe 12 kt», kein Zusatz in der Kurzzeile; Altersgrenze 20 min, Schalter USE_REMOTE_WIND gilt nur für Möhlin, riesige
//   Böe ändert nichts, Regen nur aus Möhlin.
// Sollwerte: H und die Sperre aus der eigenen Rechnung im Test (Komponenten mit cos, nicht aus perf-ui.js abgeschrieben), die
// Strecken aus der unabhängigen Handrechnung tests/helpers/p2008-hand.js (exakte Brüche, eigene Abschrift der AFM-Tabellen).
// Sollfälle (35 °C, QNH 1000, 650 kg): 060°/8, 070°/7, 055°/9 kt -> Piste 06 mit 6 kt, Start 276/500 m (Piste 24 gesperrt);
// ein Abruf 200°/4 kt allein -> Piste 06 gesperrt, nur Piste 24 ohne Wind 309/533 m; derselbe Abruf zwischen 060°/8 und
// 055°/9 kt -> auch 24 gesperrt (8 und 9 kt Rückenwind), keine Berechnung (der Plan sah hier «beide Pisten 309/533 m» vor).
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

// Schnittstelle der Seite für die Platzstation; samples: [[Minuten vor der jüngsten, kt, Richtung]], jüngste zuerst.
// QNH aus dem Platzdruck mit der Messzeit der jüngsten Meldung (qnhTime, seit Befund N3 Pflicht)
function wxPlatz(samples, over) {
  const ws = samples.map(([m, kt, dir]) => ({ time: T0 - m * MIN, windKt: kt, windDir: dir }));
  return Object.assign({
    src: 'platz', srcLabel: 'Wetterstation am Platz', time: T0, ageMin: 2, stale: false,
    windKt: ws[0].windKt, windDir: ws[0].windDir, gustKt: 12, windDir10: 62, windSamples: ws,
    tempC: 35, dewC: 10, humPct: 21, qnhHpa: 1000, qfeHpa: 966.6, rainMmH: 0, rain1hMm: 0,
    rainSrc: 'moe', qnhSrc: 'platz', qnhCheck: 'ok', qnhTime: T0
  }, over);
}
// dasselbe mit der jüngsten Meldung age min vor NOW (time, Meldungen und qnhTime verschoben)
function wxAged(age, samples, over) {
  const t = NOW - age * MIN;
  return wxPlatz(samples, Object.assign({ time: t, ageMin: age, qnhTime: t,
    windSamples: samples.map(([m, kt, dir]) => ({ time: t - m * MIN, windKt: kt, windDir: dir })) }, over));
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
const shownIds = (html) => starts(html).map((x) => x[0]);
const R = (hand, id) => hand.runways.find((x) => x.id === id);
const comp = (kt, dir, brg) => kt * Math.cos((dir - brg) * Math.PI / 180);   // eigene Rechnung der Komponente
const calc = (w) => ui.calcWindPlatz(ui.adaptEdtrWx(w, NOW), AF);
const RWYS = [['06', 62], ['24', 242]];
// eigene Rechnung der Sperre (Befund M1): Meldungen über 3 kt mit mindestens 1 kt Rückenwind, dazu die grösste Stärke mit
// der 10-min-Richtung (nur wenn diese Stärke über 3 kt liegt); über 3 kt ohne Richtung beide
function sperre(samples, dir10) {
  const strong = samples.filter(([, kt]) => kt > 3);
  if (!strong.length) return [];
  if (strong.some(([, , d]) => d === null)) return ['06', '24'];
  const cand = strong.map(([, kt, d]) => [kt, d]);
  if (dir10 !== null) cand.push([Math.max(...samples.map(([, kt]) => kt)), dir10]);
  return RWYS.filter(([, brg]) => cand.some(([kt, d]) => -comp(kt, d, brg) >= 1 - 1e-9)).map(([id]) => id);
}
// eigene Rechnung von H nach Regel V4 je Piste (ohne Fenster: alle Meldungen liegen in den Tests im Fenster)
function gutschriftH(samples, dir10) {
  const vmin = Math.min(...samples.map(([, kt]) => kt));
  const out = {};
  RWYS.forEach(([id, brg]) => {
    const c = samples.map(([, kt, d]) => (kt < 1 ? 0 : (d === null ? -Infinity : comp(kt, d, brg))));
    c.push(dir10 === null ? -Infinity : comp(vmin, dir10, brg));
    out[id] = Math.min(...c);
  });
  return out;
}
const CREDIT = (n) => '<div class="perf-hint">Gegenwind vorsichtig angerechnet: kleinster Wert aus ' + n +
  ' Meldungen der letzten 10 min, Böen nie. Ausrichtung des Windmessers am Platz nicht überprüft.</div>';
const FEW = 'Erst eine Meldung der Platzstation in den letzten 10 min: Wind nicht angerechnet, beide Pisten ohne Wind gerechnet. Mit Rückenwind länger.';
const FEW1 = 'Erst eine Meldung der Platzstation in den letzten 10 min: Wind nicht angerechnet, Piste ohne Wind gerechnet. Mit Rückenwind länger.';
const NONE = 'Kein durchgehender Gegenwind in den letzten 10 min: beide Pisten ohne Wind gerechnet. Mit Rückenwind länger.';
const NONE1 = 'Kein durchgehender Gegenwind in den letzten 10 min: Piste ohne Wind gerechnet. Mit Rückenwind länger.';
const VARIABLE = 'Wind über 3 kt aus wechselnden Richtungen: keine Berechnung.';
const OLD = (n) => 'Letzte Meldung der Platzstation vor ' + n + ' min: Wind nicht angerechnet.';
const hint = (s) => '<div class="perf-hint">' + s + '</div>';
const STEADY = [[0, 8, 60], [5, 7, 70], [10, 9, 55]];
// Handrechnung ohne Wind (beide Pisten gleiche Tabelle; 24 hat 575 m TORA)
const NOWIND = H.run(Object.assign({ windKt: 0, windDir: null }, HOT));

test('Sollfall 060°/8, 070°/7, 055°/9 kt (35 °C, QNH 1000, 650 kg): Piste 06 mit 6 kt, Start 276/500 m; Texte für die Platzstation', () => {
  // eigene Rechnung: Komponenten auf 062° 7,995 / 6,932 / 8,933 kt, 10-min-Richtung 062° mit der kleinsten Stärke 7 kt
  const hs = STEADY.map(([, kt, d]) => comp(kt, d, 62)).concat([7 * Math.cos(0)]);
  const hMin = Math.min(...hs);
  assert.ok(Math.abs(hMin - 6.9319) < 1e-4, String(hMin));
  const c = calc(wxPlatz(STEADY));
  assert.deepEqual([c.kind, c.runway, c.windDirTrue, c.n], ['credit', '06', 62, 3]);
  assert.ok(Math.abs(c.windKt - hMin) < 1e-9, c.windKt + ' / ' + hMin);
  // 24 ist durch die Meldungen gesperrt (Rückenwind 7 bis 9 kt), die Piste mit Gutschrift nie
  assert.deepEqual([c.blocked, c.blockReason, c.blockedAll], [sperre(STEADY, 62), 'tail', false]);
  assert.deepEqual(c.blocked, ['24']);
  // Handrechnung mit dem Gegenwind floor(H) = 6 kt
  const hand = R(H.run(Object.assign({ windKt: hMin, windDir: 62 }, HOT)), '06');
  assert.deepEqual([hand.kt, hand.takeoff.m, hand.landing.m, hand.possible], [6, [276, 500], [284, 633], true]);
  const p = parts(wxPlatz(STEADY));
  assert.equal(p.kind, 'result');
  assert.deepEqual(starts(p.body), [['06', 276, 500]], 'nur die Gegenwindpiste');
  const b = block(p.body, '06');
  assert.ok(has(b, 'Piste 06 · Gegenwind 6 kt (Platz) Rollstrecke über 15 m verfügbar Start 276 m 500 m 510 m Landung 284 m 633 m gesamt ab 15 m Höhe 405 m'), text(b));
  // ohne Wind 533 m über 15 m > 510 m (Handrechnung unten): Kippfall bleibt auch mit dem Wind der Platzstation
  assert.deepEqual(findings(b), [
    ['perf-amber', 'Start reicht nur mit dem gemessenen Gegenwind: ohne Wind 533 m über 15 m (verfügbar 510 m) und nur bis 637 kg möglich.'],
    ['perf-amber', 'Landung: Gesamtstrecke ab 15 m Höhe länger als verfügbar.']
  ]);
  // Hinweis gedämpft mit der Zahl der Meldungen; keine Möhlin-Texte
  assert.ok(p.body.includes(CREDIT(3)), p.body.slice(0, 900));
  assert.ok(!has(p.body, 'Möhlin-Gegenwind') && !has(p.body, '(Möhlin)') && !has(p.body, 'Wind gemessen in Möhlin'), text(p.body));
  // Messwertzeile: Momentanwert der jüngsten Meldung, Böe (Einzahl), kein 10-min-Mittel
  assert.ok(p.body.includes('<div class="perf-meas">Wetterstation am Platz 10:58 (vor 2 min): 35,0&nbsp;°C · QNH 1000,0&nbsp;hPa · Wind 060°/8,0&nbsp;kt (Momentanwert), Böe 12&nbsp;kt · Druckhöhe 1.289&nbsp;ft</div>'), p.body.slice(0, 900));
  assert.ok(!/10-min-Mittel|Böen 12/.test(p.body));
  // Kurzzeile ohne Zusatz zur Herkunft
  assert.deepEqual(teaser(p.teaser), ['Tecnam P2008JC · Piste 06', 'Rollstrecke: Start [amber]276 m, nur mit Gegenwind · Landung [amber]284 m, gesamt [amber]633 m']);
  const n = R(NOWIND, '06');
  assert.deepEqual([n.takeoff.m, n.possible, n.limitKg], [[309, 533], false, 637]);
  // Texte als Konstanten
  assert.deepEqual([ui.TEXT.platzSrc, ui.TEXT.platzOnlyWind, ui.TEXT.platzOnlyWindNoValue, ui.TEXT.platzFew, ui.TEXT.platzFewOne,
    ui.TEXT.platzNone, ui.TEXT.platzNoneOne, ui.TEXT.platzVariable, ui.TEASER.platzVariable, ui.TEXT.platzOld],
  ['Platz', 'reicht nur mit dem gemessenen Gegenwind', 'nur mit dem gemessenen Gegenwind gerechnet: ohne Wind kein Wert', FEW, FEW1,
    NONE, NONE1, VARIABLE, 'Wind dreht – keine Berechnung', 'Letzte Meldung der Platzstation {age}: Wind nicht angerechnet.']);
  assert.deepEqual([ui.VERSION, core.VERSION, ui.PLATZ_STALE_MIN, ui.PLATZ_WINDOW_MIN, ui.PLATZ_MIN_SAMPLES, ui.PLATZ_CREDIT_MAX_AGE_MIN,
    ui.PLATZ_LOCK_KT, ui.PLATZ_LOCK_TAIL_KT], [6, 6, 20, 12, 2, 12, 3, 1]);
});

test('Rückenwind in einer Meldung (200°/4 kt): allein sperrt sie 06, nur Piste 24 ohne Wind 309/533 m; zwischen 060°/8 und 055°/9 kt beide gesperrt', () => {
  // eigene Rechnung: 200°/4 kt hat auf 062° 2,97 kt Rückenwind, auf 242° 2,97 kt Gegenwind; 060°/8 auf 242° 8,00 kt Rückenwind
  assert.ok(-comp(4, 200, 62) > 2.97 && comp(4, 200, 242) > 2.97 && -comp(8, 60, 242) > 7.99 && -comp(9, 55, 242) > 8.9);
  const one = wxPlatz([[0, 4, 200]], { windDir10: 200 });
  const c1 = calc(one);
  assert.deepEqual([c1.kind, c1.windKt, c1.blocked, c1.blockedAll], ['few', 0, ['06'], false]);
  assert.deepEqual([R(NOWIND, '06').takeoff.m, R(NOWIND, '24').takeoff.m], [[309, 533], [309, 533]]);
  const p1 = parts(one);
  assert.deepEqual(starts(p1.body), [['24', 309, 533]]);
  assert.ok(has(block(p1.body, '24'), 'Piste 24 · ohne Windkorrektur Rollstrecke über 15 m verfügbar Start 309 m 533 m 575 m'), text(p1.body));
  assert.ok(p1.body.includes(hint(FEW1)) && !has(p1.body, 'Piste 06') && !has(p1.body, 'beide Pisten'), text(p1.body));
  assert.equal(teaser(p1.teaser)[0], 'Tecnam P2008JC · Wind nicht angerechnet · Piste 24');
  // eine riesige Böe ändert nichts (Böen zählen nie, auch nicht für die Sperre)
  assert.equal(parts(wxPlatz([[0, 4, 200]], { windDir10: 200, gustKt: 60 })).body.replace('Böe 60', 'Böe 12'), p1.body);
  // dieselbe Meldung zwischen 060°/8 und 055°/9 kt: 06 durch 200°/4 gesperrt, 24 durch 060°/8 und 055°/9
  const s = [[0, 8, 60], [5, 4, 200], [10, 9, 55]];
  const c = calc(wxPlatz(s));
  assert.deepEqual([c.kind, c.windKt, c.blocked, c.blockReason, c.blockedAll], ['none', 0, ['06', '24'], 'tail', true]);
  assert.deepEqual(c.blocked, sperre(s, 62));
  const p = parts(wxPlatz(s));
  assert.equal(p.kind, 'wind-variable');
  assert.ok(p.body.includes('<div class="perf-state" role="status">' + VARIABLE + '</div>') && !p.body.includes('perf-block'), text(p.body));
  assert.deepEqual(teaser(p.teaser), ['Start- und Landestrecke · Tecnam P2008JC', null]);
  assert.ok(p.teaser.endsWith('<span class="perf-t-state">Wind dreht – keine Berechnung</span>'), p.teaser);
});

test('schwach drehender Wind (025°/2, 300°/1,5, 110°/2,5 kt): keine Piste mit durchgehendem Gegenwind, bis 3 kt keine Sperre', () => {
  const s = [[0, 2, 25], [5, 1.5, 300], [10, 2.5, 110]];
  assert.ok(comp(1.5, 300, 62) < 0 && comp(2, 25, 242) < 0, 'auf beiden Pisten ein Abruf mit Rückenwind');
  const c = calc(wxPlatz(s, { windDir10: 37 }));
  assert.deepEqual([c.kind, c.windKt, c.n, c.blocked], ['none', 0, 3, []]);
  const p = parts(wxPlatz(s, { windDir10: 37 }));
  assert.deepEqual(starts(p.body), [['06', 309, 533], ['24', 309, 533]]);
  assert.ok(p.body.includes(hint(NONE)));
});

test('nur eine Meldung im Fenster: keine Gutschrift, Hinweis «Erst eine Meldung …» (mit einer Piste ohne «beide Pisten»); Fenster 12 min', () => {
  // 060°/8 kt allein: 8,00 kt Rückenwind auf 24 -> nur 06, ohne Wind
  const c0 = calc(wxPlatz([[0, 8, 60]]));
  assert.deepEqual([c0.kind, c0.n, c0.blocked], ['few', 1, ['24']]);
  let p = parts(wxPlatz([[0, 8, 60]]));
  assert.deepEqual(starts(p.body), [['06', 309, 533]]);
  assert.ok(p.body.includes(hint(FEW1)), text(p.body));
  assert.equal(teaser(p.teaser)[0], 'Tecnam P2008JC · Wind nicht angerechnet · Piste 06');
  // eine Meldung bis 3 kt sperrt nie: beide Pisten, Hinweis mit «beide Pisten»
  p = parts(wxPlatz([[0, 3, 200]], { windDir10: 200 }));
  assert.deepEqual([calc(wxPlatz([[0, 3, 200]], { windDir10: 200 })).blocked, starts(p.body)], [[], [['06', 309, 533], ['24', 309, 533]]]);
  assert.ok(p.body.includes(hint(FEW)), text(p.body));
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
  // eine Meldung ausserhalb des Fensters sperrt nicht (062°/8 und 15 min vorher 242°/8)
  assert.deepEqual(calc(wxPlatz([[0, 8, 62], [15, 8, 242]])).blocked, ['24']);
  // die Reihenfolge der Liste spielt keine Rolle (der Adapter sortiert, jüngste zuerst)
  assert.deepEqual(calc(wxPlatz([[10, 6, 80], [0, 8, 60]], { windKt: 8, windDir: 60 })), c2);
});

test('ein Abruf unter 1 kt zählt 0: keine Gutschrift; H 0,99 kt keine, 1,0 kt eine Gutschrift von 1 kt', () => {
  // H = 0 genau (die Meldung 060°/0,6 kt zählt 0, nicht mit ihrer Komponente 0,6 kt)
  const flaute = calc(wxPlatz([[0, 8, 60], [5, 0.6, 60], [10, 9, 55]]));
  assert.deepEqual([flaute.kind, flaute.h, flaute.windKt], ['none', 0, 0]);
  assert.deepEqual([calc(wxPlatz([[0, 8, 60], [5, 0.6, null], [10, 9, 55]])).kind, calc(wxPlatz([[0, 8, 60], [5, 0.6, null], [10, 9, 55]])).h],
    ['none', 0], 'unter 1 kt ohne Richtung: zählt 0, keine Sperre wegen der fehlenden Richtung');
  assert.deepEqual(calc(wxPlatz([[0, 8, 60], [5, 0.6, null], [10, 9, 55]])).blockReason, 'tail');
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
  assert.ok(calm.body.includes(hint(ui.TEXT.calm)) && teaser(calm.teaser)[0] === 'Tecnam P2008JC · windstill');
});

test('Piste 24 (250°/6, 230°/5, 260°/7 kt, 10-min-Richtung 245°): kleinster Wert 4,89 kt -> 4 kt, Start 287/511 m', () => {
  const s = [[0, 6, 250], [5, 5, 230], [10, 7, 260]];
  const h = Math.min(comp(6, 250, 242), comp(5, 230, 242), comp(7, 260, 242), comp(5, 245, 242));
  assert.ok(Math.abs(h - 4.8907) < 1e-4, String(h));
  const c = calc(wxPlatz(s, { windDir10: 245 }));
  assert.deepEqual([c.kind, c.runway, c.windDirTrue, c.blocked], ['credit', '24', 242, ['06']]);
  const hand = R(H.run(Object.assign({ windKt: h, windDir: 242 }, HOT)), '24');
  assert.deepEqual([hand.kt, hand.takeoff.m], [4, [287, 511]]);
  const p = parts(wxPlatz(s, { windDir10: 245 }));
  assert.deepEqual(starts(p.body), [['24', 287, 511]]);
  assert.ok(has(block(p.body, '24'), 'Piste 24 · Gegenwind 4 kt (Platz)'));
  assert.deepEqual(teaser(p.teaser)[0], 'Tecnam P2008JC · Piste 24');
});

test('10-min-Richtung drückt H (140°: 7 · cos 78° = 1,46 kt -> 1 kt statt 6 kt); fehlt sie oder eine Richtung über 3 kt: keine Gutschrift', () => {
  const h = 7 * Math.cos((140 - 62) * Math.PI / 180);
  const c = calc(wxPlatz(STEADY, { windDir10: 140 }));
  assert.ok(c.kind === 'credit' && Math.abs(c.windKt - h) < 1e-9 && Math.floor(h) === 1, JSON.stringify(c));
  const hand = R(H.run(Object.assign({ windKt: h, windDir: 62 }, HOT)), '06');
  assert.deepEqual(starts(parts(wxPlatz(STEADY, { windDir10: 140 })).body), [['06'].concat(hand.takeoff.m)]);
  // ohne 10-min-Richtung: keine Gutschrift (lieber kein Wind als ein ungeprüfter); 24 bleibt durch die Meldungen gesperrt
  const nd = calc(wxPlatz(STEADY, { windDir10: null }));
  assert.deepEqual([nd.kind, nd.blocked], ['none', ['24']]);
  assert.equal(calc(wxPlatz(STEADY, { windDir10: 'x' })).kind, 'none');
  const p0 = parts(wxPlatz(STEADY, { windDir10: null }));
  assert.deepEqual(starts(p0.body), [['06', 309, 533]]);
  assert.ok(p0.body.includes(hint(NONE1)), text(p0.body));
  // eine Meldung über 3 kt ohne Richtung: keine Gutschrift, beide Pisten gesperrt, keine Berechnung
  const nr = calc(wxPlatz([[0, 8, 60], [5, 5, null], [10, 9, 55]]));
  assert.deepEqual([nr.kind, nr.blocked, nr.blockReason, nr.blockedAll], ['none', ['06', '24'], 'nodir', true]);
  const p = parts(wxPlatz([[0, 8, 60], [5, 5, null], [10, 9, 55]]));
  assert.equal(p.kind, 'no-direction');
  assert.ok(has(p.body, 'Windrichtung fehlt (über 3 kt) – keine Berechnung.') && !p.body.includes('perf-block'), text(p.body));
  assert.ok(p.teaser.endsWith('<span class="perf-t-state">Windrichtung fehlt – keine Berechnung</span>'), p.teaser);
  // unbrauchbare Meldungsliste: keine Gutschrift und keine Berechnung (ohne Fenster keine Prüfung auf Rückenwind)
  ['x', [], [{ time: T0, windKt: '8', windDir: 60 }], [{ time: T0, windKt: 8, windDir: 400 }], null, undefined].forEach((ws) => {
    assert.equal(calc(wxPlatz(STEADY, { windSamples: ws })).kind, 'none', JSON.stringify(ws));
    const q = parts(wxPlatz(STEADY, { windSamples: ws }));
    assert.ok(q.kind === 'no-wx' && has(q.body, 'Messwert fehlt (Windmeldungen) – keine Berechnung.'), JSON.stringify(ws) + ' ' + q.kind);
  });
  // ohne Meldungen direkt gerechnet: alle Pisten gesperrt (der Adapter lässt das nie durch)
  const empty = ui.calcWindPlatz({ ok: true, samples: [] }, AF);
  assert.deepEqual([empty.kind, empty.blocked, empty.blockReason, empty.blockedAll], ['none', ['06', '24'], 'nodata', true]);
});

test('Befund N4: eine einzige unbrauchbare Meldung in einer sonst brauchbaren Liste macht die ganze Liste unbrauchbar', () => {
  const good = wxPlatz(STEADY).windSamples;
  assert.equal(parts(wxPlatz(STEADY)).kind, 'result');
  [{ time: T0 - 3 * MIN, windKt: 8, windDir: 400 }, { time: T0 - 3 * MIN, windKt: -1, windDir: 60 }, { time: 'x', windKt: 8, windDir: 60 },
    { time: T0 - 3 * MIN, windKt: 8, windDir: '60' }, { time: T0 - 3 * MIN, windKt: 8 }, null].forEach((bad) => {
    const w = wxPlatz(STEADY, { windSamples: good.concat([bad]) });
    assert.deepEqual(ui.adaptEdtrWx(w, NOW).fields, ['windSamples'], JSON.stringify(bad));
    const p = parts(w);
    assert.equal(p.kind, 'no-wx', JSON.stringify(bad));
    assert.ok(has(p.body, 'Messwert fehlt (Windmeldungen) – keine Berechnung.') && p.teaser.includes('Messwert fehlt – keine Berechnung'));
  });
});

test('Befund M1, Belegfälle der Prüfung: 250°/8; 242°/8 dann 062°/3; 150°/22 mit Böe 31; 062°/3 und 242°/3; 062°/8 und 242°/8; über 3 kt ohne Richtung', () => {
  const n24 = ['24'].concat(R(NOWIND, '24').takeoff.m);
  // 250°/8 kt allein (10-min-Richtung 250°): auf 06 7,92 kt Rückenwind -> gesperrt; 24 ohne Wind (nur eine Meldung)
  assert.ok(Math.abs(-comp(8, 250, 62) - 7.9221) < 1e-4);
  let w = wxPlatz([[0, 8, 250]], { windDir10: 250 });
  let p = parts(w);
  assert.deepEqual([calc(w).blocked, starts(p.body)], [['06'], [n24]]);
  assert.ok(p.body.includes(hint(FEW1)) && !has(p.body, 'Piste 06'), text(p.body));
  // 242°/8 kt, danach 062°/3 kt (jüngste), 10-min-Richtung 242°: 06 durch 242°/8 gesperrt; 062°/3 sperrt nicht (3 kt),
  // verhindert aber die Gutschrift auf 24 (3 kt Rückenwind) -> nur 24 ohne Wind
  w = wxPlatz([[0, 3, 62], [5, 8, 242]], { windDir10: 242 });
  const c = calc(w);
  assert.deepEqual([c.kind, c.blocked, c.blocked], ['none', ['06'], sperre([[0, 3, 62], [5, 8, 242]], 242)]);
  p = parts(w);
  assert.deepEqual(starts(p.body), [n24]);
  assert.ok(p.body.includes(hint(NONE1)), text(p.body));
  assert.equal(teaser(p.teaser)[0], 'Tecnam P2008JC · Wind nicht angerechnet · Piste 24');
  // dieselben Meldungen mit der 10-min-Richtung 062°: grösste Stärke 8 kt × cos 180° = 8 kt Rückenwind auf 24 -> beide
  assert.equal(parts(wxPlatz([[0, 3, 62], [5, 8, 242]], { windDir10: 62 })).kind, 'wind-variable');
  // 150°/22 kt, Böe 31 kt, allein: auf 24 nur 0,77 kt Rückenwind (unter 1 kt) -> nicht gesperrt, beide Pisten ohne Wind
  // (Böen zählen nie, auch nicht für die Sperre; die Böe allein ergäbe 1,08 kt)
  assert.ok(Math.abs(-comp(22, 150, 242) - 0.7678) < 1e-4 && -comp(31, 150, 242) > 1);
  w = wxPlatz([[0, 22, 150]], { windDir10: 150, gustKt: 31 });
  p = parts(w);
  assert.deepEqual([calc(w).blocked, shownIds(p.body)], [[], ['06', '24']]);
  assert.ok(p.body.includes(hint(FEW)) && has(p.body, 'Wind 150°/22,0 kt (Momentanwert), Böe 31 kt'), text(p.body));
  // mit der 10-min-Richtung 160°: 22 kt × cos 98° = −3,06 kt auf 06 -> 06 gesperrt
  w = wxPlatz([[0, 22, 150]], { windDir10: 160, gustKt: 31 });
  assert.deepEqual([calc(w).blocked, shownIds(parts(w).body)], [['06'], ['24']]);
  // 062°/3 und 242°/3 kt: bis 3 kt sperrt keine Meldung -> beide Pisten ohne Wind (kein durchgehender Gegenwind)
  w = wxPlatz([[0, 3, 62], [5, 3, 242]], { windDir10: 62 });
  p = parts(w);
  assert.deepEqual([calc(w).blocked, shownIds(p.body)], [[], ['06', '24']]);
  assert.ok(p.body.includes(hint(NONE)), text(p.body));
  // 062°/8 und 242°/8 kt: beide gesperrt -> keine Berechnung, klarer Satz in Karte und Kurzzeile, keine Zahl
  w = wxPlatz([[0, 8, 62], [5, 8, 242]], { windDir10: 62 });
  p = parts(w);
  assert.deepEqual([p.kind, calc(w).blocked, calc(w).blockReason], ['wind-variable', ['06', '24'], 'tail']);
  assert.ok(has(p.body, VARIABLE) && !p.body.includes('perf-block') && !p.body.includes('&nbsp;m<'), text(p.body));
  assert.ok(p.teaser.includes('Wind dreht – keine Berechnung') && !p.teaser.includes('perf-t-row'), p.teaser);
  // über 3 kt ohne Richtung (allein): beide gesperrt -> «Windrichtung fehlt»; bis 3 kt ohne Richtung: beide Pisten
  p = parts(wxPlatz([[0, 3.5, null]], { windDir10: null }));
  assert.ok(p.kind === 'no-direction' && has(p.body, 'Windrichtung fehlt (über 3 kt) – keine Berechnung.'), text(p.body));
  p = parts(wxPlatz([[0, 3, null]], { windDir10: null }));
  assert.deepEqual(shownIds(p.body), ['06', '24']);
});

test('Sperre: Schwellen 3 kt (erst darüber), 1 kt Rückenwind (genau 1 kt sperrt, 0,99 kt nicht), Kandidat der 10-min-Richtung mit der grössten Stärke', () => {
  const dirFor = (tail, kt, brg) => brg + Math.acos(-tail / kt) * 180 / Math.PI;   // Richtung mit genau diesem Rückenwind
  // Stärke: 3,0 kt Rückenwind (242° auf 06) sperrt nicht, 3,1 kt sperrt
  assert.deepEqual(calc(wxPlatz([[0, 3, 242]], { windDir10: 242 })).blocked, []);
  assert.deepEqual(calc(wxPlatz([[0, 3.1, 242]], { windDir10: 242 })).blocked, ['06']);
  assert.deepEqual(shownIds(parts(wxPlatz([[0, 3, 242]], { windDir10: 242 })).body), ['06', '24']);
  assert.deepEqual(shownIds(parts(wxPlatz([[0, 3.1, 242]], { windDir10: 242 })).body), ['24']);
  // Komponente bei 4 kt: 0,99 kt Rückenwind sperrt nicht, 1,00 kt sperrt (eigene Rechnung der Komponente)
  const d099 = dirFor(0.99, 4, 62), d100 = dirFor(1, 4, 62);
  assert.ok(Math.abs(-comp(4, d099, 62) - 0.99) < 1e-9 && Math.abs(-comp(4, d100, 62) - 1) < 1e-9, d099 + ' ' + d100);
  assert.deepEqual(calc(wxPlatz([[0, 4, d099]], { windDir10: d099 })).blocked, []);
  assert.deepEqual(calc(wxPlatz([[0, 4, d100]], { windDir10: d100 })).blocked, ['06']);
  // Kandidat der 10-min-Richtung mit der GRÖSSTEN Stärke: Meldungen 062°/4 und 062°/9 kt (24 gesperrt), 10-min-Richtung
  // 163,5°: 9 kt × cos 101,5° = −1,79 kt sperrt 06; mit der kleinsten Stärke (4 kt: −0,80 kt) bliebe 06 offen
  const s = [[0, 4, 62], [5, 9, 62]];
  assert.ok(-comp(9, 163.5, 62) > 1.7 && -comp(4, 163.5, 62) < 0.81);
  const cs = calc(wxPlatz(s, { windDir10: 163.5 }));
  assert.deepEqual([cs.kind, cs.blocked], ['none', ['06', '24']]);
  assert.equal(parts(wxPlatz(s, { windDir10: 163.5 })).kind, 'wind-variable');
  // ohne 10-min-Richtung entfällt nur dieser Kandidat: 06 ohne Wind (keine Gutschrift, weil die Richtung fehlt)
  assert.deepEqual(calc(wxPlatz(s, { windDir10: null })).blocked, ['24']);
  assert.deepEqual(shownIds(parts(wxPlatz(s, { windDir10: null })).body), ['06']);
  // grösste Stärke bis 3 kt: kein Kandidat (062°/3 und 070°/2 kt, 10-min-Richtung 242°: beide Pisten ohne Wind)
  const weak = wxPlatz([[0, 3, 62], [5, 2, 70]], { windDir10: 242 });
  assert.deepEqual([calc(weak).blocked, shownIds(parts(weak).body)], [[], ['06', '24']]);
  // STEADY (24 durch die Meldungen gesperrt) mit 10-min-Richtung 200°: 9 kt × cos 138° = −6,69 kt sperrt auch 06
  assert.ok(-comp(9, 200, 62) > 6.68);
  assert.equal(parts(wxPlatz(STEADY, { windDir10: 200 })).kind, 'wind-variable');
});

test('Eine Piste mit Gutschrift ist nie gesperrt (M1, Punkt 5): 4000 Zufallslagen, Sperre und H aus eigener Rechnung', () => {
  let seed = 20261202;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  let credits = 0, locked = 0, all = 0;
  for (let i = 0; i < 4000; i++) {
    const n = 1 + Math.floor(rnd() * 4);
    const base = rnd() * 360, spread = rnd() < 0.5 ? 50 : 360;
    const samples = [];
    for (let k = 0; k < n; k++) {
      const kt = Math.round(rnd() * 120) / 10;                                   // 0 bis 12 kt
      const dir = rnd() < 0.04 ? null : Math.round(((base + spread * (rnd() - 0.5)) % 360 + 360) % 360 * 10) / 10;
      samples.push([k * 3.5, kt, dir]);
    }
    const dir10 = rnd() < 0.08 ? null : Math.round(((base + spread * (rnd() - 0.5)) % 360 + 360) % 360 * 10) / 10;
    const c = calc(wxPlatz(samples, { windDir10: dir10 }));
    const own = sperre(samples, dir10);
    assert.deepEqual(c.blocked, own, JSON.stringify([samples, dir10]));
    // die Eigenschaft selbst: jede gesperrte Piste hat nach V4 ein H unter 1 kt (unabhängig von der Absicherung im Code)
    const hs = gutschriftH(samples, dir10);
    own.forEach((id) => assert.ok(hs[id] < 1, 'gesperrt mit H ≥ 1: ' + JSON.stringify([samples, dir10, id, hs[id]])));
    if (c.kind === 'credit') {
      credits++;
      assert.ok(own.indexOf(c.runway) < 0 && hs[c.runway] >= 1, JSON.stringify([samples, dir10]));
    }
    if (own.length) locked++;
    if (own.length === 2) all++;
  }
  assert.ok(credits > 400 && locked > 1500 && all > 300, [credits, locked, all].join(' / '));
});

test('Befund N1: Gutschrift nur, solange die jüngste Meldung jünger als 12 min ist (11,9 min ja, 12,0 min nein); Sperre bis 20 min', () => {
  const young = calc(wxAged(11.9, STEADY));
  assert.deepEqual([young.kind, young.runway], ['credit', '06']);
  assert.ok(Math.abs(young.ageMin - 11.9) < 1e-9);
  assert.ok(parts(wxAged(11.9, STEADY)).body.includes(CREDIT(3)));
  const old = calc(wxAged(12, STEADY));
  assert.deepEqual([old.kind, old.windKt, old.blocked, old.ageMin], ['old', 0, ['24'], 12]);
  const p = parts(wxAged(12, STEADY));
  assert.deepEqual(starts(p.body), [['06', 309, 533]]);
  assert.ok(p.body.includes(hint(OLD(12))) && !p.body.includes('vorsichtig angerechnet'), text(p.body));
  assert.equal(teaser(p.teaser)[0], 'Tecnam P2008JC · Wind nicht angerechnet · Piste 06');
  assert.ok(parts(wxAged(13.4, STEADY)).body.includes(hint(OLD(13))));
  // auch wenn time jünger angegeben ist als die jüngste Meldung der Liste, zählt das grössere Alter
  const mixed = wxAged(13, STEADY, { time: NOW - 2 * MIN, ageMin: 2 });
  assert.equal(calc(mixed).kind, 'old');
  // die Sperre gilt weiter: 062°/8 und 242°/8 kt, jüngste vor 15 min -> keine Berechnung; über 20 min veraltet
  assert.equal(parts(wxAged(15, [[0, 8, 62], [5, 8, 242]])).kind, 'wind-variable');
  assert.equal(parts(wxAged(20, STEADY)).kind, 'result');
  assert.equal(parts(wxAged(20.5, STEADY)).kind, 'no-wx');
  // Rechenweg ohne Gutschrift
  assert.ok(has(parts(wxAged(12, STEADY), { detailsOpen: true }).body, 'Piste 06 · Wind nicht angerechnet'));
});

test('Befund M2: Hinweis zur Gutschrift nennt die ungeprüfte Ausrichtung des Windmessers; umbrechbar (kein nowrap)', () => {
  assert.equal(ui.TEXT.platzCredit, 'Gegenwind vorsichtig angerechnet: kleinster Wert aus {n} Meldungen der letzten 10 min, Böen nie. ' +
    'Ausrichtung des Windmessers am Platz nicht überprüft.');
  assert.ok(parts(wxPlatz(STEADY)).body.includes(CREDIT(3)));
  assert.ok(!/\.perf-hint\s*\{[^}]*nowrap/.test(ui.CSS) && !/nowrap|perf-nw/.test(CREDIT(3)));
  // ohne Gutschrift kein solcher Hinweis
  assert.ok(!parts(wxPlatz([[0, 8, 60]])).body.includes('Ausrichtung des Windmessers'));
});

test('Befund N2: QNH-Zusatz in der Messwertzeile – «(Möhlin)» bei QNH aus Möhlin, «(ohne Vergleichswert)» beim ungeprüften Platz-QNH', () => {
  const meas = (over) => /<div class="perf-meas">(.*?)<\/div>/.exec(parts(wxPlatz(STEADY, over)).body)[1];
  assert.ok(meas({}).includes('QNH 1000,0&nbsp;hPa · Wind'), meas({}));
  assert.ok(meas({ qnhCheck: 'ungeprueft' }).includes('QNH 1000,0&nbsp;hPa (ohne Vergleichswert) · Wind'));
  assert.ok(meas({ qnhSrc: 'moe', qnhCheck: 'abweichung', qnhHpa: 1029.9 }).includes('QNH 1029,9&nbsp;hPa (Möhlin) · Wind'));
  assert.ok(meas({ qnhSrc: 'moe', qnhCheck: null }).includes('QNH 1000,0&nbsp;hPa (Möhlin) · Wind'), 'ohne Platzdruck');
  assert.ok(!/\.perf-meas\s*\{[^}]*nowrap/.test(ui.CSS), 'Messwertzeile umbrechbar');
  // Quelle Möhlin: wie bisher ohne Zusatz
  const m = parts(wxMoe({ qnhCheck: 'ungeprueft' })).body;
  assert.ok(m.includes('QNH 1000,0&nbsp;hPa · Wind'), m.slice(0, 600));
});

test('Befund N3: QNH mit Messzeit qnhTime höchstens 45 min alt (bei jedem Takt neu geprüft), sonst «Messwert fehlt (QNH)»', () => {
  const moeQ = (t) => wxPlatz(STEADY, { qnhSrc: 'moe', qnhCheck: 'abweichung', qnhTime: t });
  assert.equal(parts(moeQ(NOW - 45 * MIN)).kind, 'result');
  const p = parts(moeQ(NOW - 45 * MIN - 1000));
  assert.equal(p.kind, 'no-wx');
  assert.deepEqual(ui.adaptEdtrWx(moeQ(NOW - 46 * MIN), NOW).fields, ['qnhHpa']);
  assert.ok(has(p.body, 'Messwert fehlt (QNH) – keine Berechnung.') && p.teaser.includes('Messwert fehlt – keine Berechnung'), text(p.body));
  // derselbe Stand später gerechnet (wie beim Takt): um 11:00 noch, um 11:02 nicht mehr (Meldung am Platz erst 4 min alt)
  const w = moeQ(NOW - 44 * MIN);
  assert.equal(parts(w).kind, 'result');
  assert.equal(parts(w, { nowMs: NOW + 2 * MIN }).kind, 'no-wx');
  // ohne Messzeit, unbrauchbar oder mehr als 5 min in der Zukunft: fehlt; auch beim QNH aus dem Platzdruck (vorsichtig)
  [null, undefined, 'x', NaN, NOW + 6 * MIN].forEach((t) => assert.equal(parts(moeQ(t)).kind, 'no-wx', String(t)));
  assert.equal(parts(moeQ(NOW + 4 * MIN)).kind, 'result');
  assert.equal(parts(wxPlatz(STEADY, { qnhTime: undefined })).kind, 'no-wx');
  assert.equal(parts(wxPlatz(STEADY, { qnhTime: NOW - 46 * MIN })).kind, 'no-wx');
  // Möhlin als Quelle: unverändert, ohne qnhTime (dort ist time die Messzeit des ältesten Werts, auch des QNH)
  assert.equal(parts(wxMoe()).kind, 'result');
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
  const n = R(NOWIND, '06');
  assert.deepEqual([w.takeoff.m, w.possible, n.takeoff.m, n.possible, n.limitKg], [[282, 506], true, [309, 533], false, 637]);
  const p = parts(wxPlatz(s));
  const b = block(p.body, '06');
  assert.ok(has(b, 'Piste 06 · Gegenwind 5 kt (Platz) Rollstrecke über 15 m verfügbar Start 282 m 506 m 510 m'), text(b));
  assert.deepEqual(findings(b), [
    ['perf-amber', 'Start reicht nur mit dem gemessenen Gegenwind: ohne Wind 533 m über 15 m (verfügbar 510 m) und nur bis 637 kg möglich.'],
    ['perf-amber', 'Landung: Gesamtstrecke ab 15 m Höhe länger als verfügbar.']
  ]);
  assert.deepEqual(teaser(p.teaser), ['Tecnam P2008JC · Piste 06', 'Rollstrecke: Start [amber]282 m, nur mit Gegenwind · Landung [amber]291 m, gesamt [amber]640 m']);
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
  // Möhlin: wie bisher, auch wenn die Seite windSamples, windDir10 und qnhTime mitschickte
  const m = parts(wxMoe());
  const m2 = parts(wxMoe({ windSamples: [{ time: NOW - 5 * MIN, windKt: 30, windDir: 242 }], windDir10: 242, qnhTime: NOW - 5 * MIN }));
  assert.deepEqual([m2.body, m2.teaser], [m.body, m.teaser]);
  assert.ok(has(block(m.body, '06'), 'Piste 06 · Gegenwind 5 kt (Möhlin)') && teaser(m.teaser)[0] === 'Tecnam P2008JC · Piste 06 · Wind Möhlin');
  assert.ok(has(m.body, 'Wind 062°/5,0 kt, Böen 8 kt') && !has(m.body, 'Momentanwert'));
});

test('Rechenweg: Platzstation ohne Gutschrift «Wind nicht angerechnet» (beide Pisten oder die nicht gesperrte), mit Gutschrift die Komponente', () => {
  const p = parts(wxPlatz([[0, 2, 25], [5, 1.5, 300], [10, 2.5, 110]], { windDir10: 37 }), { detailsOpen: true });
  assert.ok(has(p.body, 'Pisten 06 und 24 · Wind nicht angerechnet') && !has(p.body, 'windstill'), text(p.body).slice(0, 1500));
  const one = parts(wxPlatz([[0, 8, 60]]), { detailsOpen: true });
  assert.ok(has(one.body, 'Piste 06 · Wind nicht angerechnet') && !has(one.body, 'Piste 24'), text(one.body).slice(0, 1500));
  const q = parts(wxPlatz(STEADY), { detailsOpen: true });
  assert.ok(has(q.body, 'Piste 06 (062°) · Gegenwind 6,93 kt → 6 kt'), text(q.body).slice(0, 1500));
});
