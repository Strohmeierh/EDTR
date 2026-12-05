// Rechenkern (perf/perf.js VERSION 1) mit den EDTR-Daten (perf/aircraft/p2008.json, perf/airfields/edtr.json), Stand
// 01.12.2026: Je Fall stimmt der Kern mit der Handrechnung überein. Die Handrechnung steht im Kommentar (Zwischenwerte
// exakt) und wird mit exakten Brüchen nachgerechnet (tests/helpers/p2008-hand.js: eigene Abschrift der AFM-Tabellen,
// eigene Druckhöhenformel, ohne perf/perf.js). Dazu: Landung über 15 m an EDTR in jedem Wetter länger als die LDA
// (Befund B1 des Plans), Pistenwahl an 062°/242°, Durchläufe monoton und ohne NaN.
// Aufruf im Repo-Root: node --test
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const core = require(path.join(ROOT, 'perf', 'perf.js'));
const H = require('./helpers/p2008-hand.js');
const { Q } = require('./helpers/bruch.js');
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));

const AF = readJson('perf/airfields/edtr.json');
const AC = readJson('perf/aircraft/p2008.json');
const INDEX = readJson('perf/aircraft/index.json');

const q = (s) => Q.of(s);
function closeQ(x, exact, msg) { assert.ok(Math.abs(x - exact.num()) <= 1e-9 * Math.max(1, Math.abs(exact.num())), (msg || '') + ' ' + x + ' ≠ ' + exact); }
function rwy(r, id) { return r.runways.find((x) => x.id === id); }
function meters(p) { return p.ok ? [p.m.groundRoll, p.m.overObstacle] : p.reason; }
function wx(qnhHpa, tempC, windKt, windDirTrue, runwayWet, massKg) {
  const w = { tempC, qnhHpa, windDirTrue, windKt, runwayWet: runwayWet === true };
  if (massKg !== undefined) w.massKg = massKg;
  return w;
}
function run(input, af) {
  const r = core.compute(AC, af || AF, input);
  assert.equal(r.ok, true, JSON.stringify(r.error));
  return r;
}
// Kern gegen die exakte Nachrechnung: Tabellenwert, Endwert und Meter je gerechneter Piste und Phase
function sameAsHand(r, input) {
  const ref = H.run({ tempC: input.tempC, qnhHpa: input.qnhHpa, windKt: input.windKt, windDir: input.windDirTrue,
    massKg: input.massKg === undefined ? null : input.massKg, runwayWet: input.runwayWet });
  assert.equal(r.pressureAltitudeTableFt, ref.pa.table);
  ref.runways.forEach((x) => {
    const k = rwy(r, x.id);
    assert.equal(k.computed, x.computed, x.id);
    if (!x.computed) return;
    ['takeoff', 'landing'].forEach((ph) => {
      assert.equal(k[ph].ok, x[ph].ok, x.id + ' ' + ph);
      if (!x[ph].ok) return;
      closeQ(k[ph].table.groundRoll, x[ph].table[0], x.id + ' ' + ph);
      closeQ(k[ph].final.overObstacle, x[ph].final[1], x.id + ' ' + ph);
      assert.deepEqual(meters(k[ph]), x[ph].m, x.id + ' ' + ph);
    });
    assert.equal(k.takeoffLimit.state, x.limitState, x.id);
    if (x.limitState === 'limit') assert.equal(k.takeoffLimit.maxKg, x.limitKg, x.id);
  });
  return ref;
}

test('EDTR-Daten: Muster und Platz (Schema 2) werden angenommen, Index passt; was die Handrechnungen voraussetzen', () => {
  assert.deepEqual(core.validateAirfield(AF), { ok: true, errors: [] });
  assert.deepEqual(core.validateAircraft(AC), { ok: true, errors: [] });
  assert.deepEqual([AF.schema, AC.schema], [2, 2]);
  assert.deepEqual(INDEX.aircraft.map((a) => [a.id, a.file]), [['p2008', 'p2008.json'], ['c172s', 'c172s.json']]);
  INDEX.aircraft.forEach((a) => assert.equal(readJson('perf/aircraft/' + a.file).id, a.id, a.file));
  assert.equal(INDEX.default, 'p2008');
  // Platz und Muster wie in der Handrechnung (Pisten, Längen, Gewichte, Regeln)
  assert.deepEqual([AF.elevation.value, AF.runways.map((r) => [r.id, r.bearingTrue, r.surface, r.takeoffAvailable.value, r.landingAvailable.value])],
    [H.ELEV_FT, H.RUNWAYS.map((r) => [r.id, r.bearingTrue, 'grass', r.tora, r.lda])]);
  assert.deepEqual([core.takeoffTables(AC).map((t) => t.kg), core.landingTables(AC).map((t) => t.kg)], [[650, 600, 550], [650]]);
  assert.deepEqual([AC.charts.takeoff.table.cells, AC.charts.takeoff.lowerWeights[0].table.cells, AC.charts.takeoff.lowerWeights[1].table.cells,
    AC.charts.landing.table.cells], [H.TO650, H.TO600, H.TO550, H.LA650]);
});

test('Fall A: QNH 1013,25 hPa, 15 °C, windstill – beide Pisten Start 255/443 m, Landung 300/649 m (über 15 m länger als 405 m)', () => {
  // Druckhöhe = Platzhöhe 925 ft (QNH 1013,25): 925/1000 = 37/40 zwischen 0 und 1.000 ft; 15 °C: 15/25 = 3/5 zwischen 0 und 25 °C.
  // Start 650 kg (MT5-7): 0 ft 187/328 (0 °C), 231/401 (25 °C) → 187 + 3/5 · 44 = 213,4 | 328 + 3/5 · 73 = 371,8
  //                       1.000 ft 204/356, 252/437 → 204 + 3/5 · 48 = 232,8 | 356 + 3/5 · 81 = 404,6
  //   925 ft: 213,4 + 37/40 · 19,4 = 231,345 | 371,8 + 37/40 · 32,8 = 402,14; × 1,10 = 254,4795 | 442,354 → 255 / 443 m
  // Landung (MT5-14): 0 ft 164/373, 179/388 → 173 | 382; 1.000 ft 170/379, 186/395 → 179,6 | 388,6
  //   925 ft: 173 + 37/40 · 6,6 = 179,105 | 382 + 37/40 · 6,6 = 388,105; × 1,67 = 299,10535 | 648,13535 → 300 / 649 m
  const t1 = q('213.4').add(Q.frac(37, 40).mul(q('19.4'))), o1 = q('371.8').add(Q.frac(37, 40).mul(q('32.8')));
  assert.deepEqual([t1.dec(), o1.dec(), t1.mul(q('1.1')).dec(), o1.mul(q('1.1')).dec()], ['231.345', '402.14', '254.4795', '442.354']);
  const l1 = q(173).add(Q.frac(37, 40).mul(q('6.6'))), l2 = q(382).add(Q.frac(37, 40).mul(q('6.6')));
  assert.deepEqual([l1.mul(q('1.67')).dec(), l2.mul(q('1.67')).dec()], ['299.10535', '648.13535']);
  const inp = wx(1013.25, 15, 0, null);
  const r = run(inp);
  assert.deepEqual([r.mode, r.pressureAltitudeTableFt, r.pressureAltitudeTableM, r.computedCount], ['calm', 925, 282, 2]);
  ['06', '24'].forEach((id) => {
    const p = rwy(r, id);
    closeQ(p.takeoff.table.groundRoll, t1);
    closeQ(p.takeoff.final.overObstacle, o1.mul(q('1.1')));
    closeQ(p.landing.final.groundRoll, l1.mul(q('1.67')));
    assert.deepEqual([meters(p.takeoff), meters(p.landing), p.takeoffLimit.state], [[255, 443], [300, 649], 'possible'], id);
    assert.deepEqual([p.landing.exceeds.groundRoll, p.landing.exceeds.overObstacle], [false, true], id + ': Landung amber');
  });
  sameAsHand(r, inp);
});

test('Fall B: 240° / 10 kt, 15 °C, QNH 1013,25 – Piste 24 mit 9 kt Gegenwind: Start 205/393 m, Landung 239/589 m; Piste 06 Rückenwind', () => {
  // Piste 24 (242°): 10 × cos(240° − 242°) = 9,994 → 9 kt; Piste 06 (062°): cos(178°) < 0 → Rückenwind, nicht gerechnet.
  // Start: (231,345 − 5 · 9) × 1,10 = 186,345 × 1,10 = 204,9795 | (402,14 − 45) × 1,10 = 392,854 → 205 / 393 m
  // Landung: (179,105 − 4 · 9) × 1,67 = 143,105 × 1,67 = 238,98535 | 352,105 × 1,67 = 588,01535 → 239 / 589 m
  const inp = wx(1013.25, 15, 10, 240);
  const r = run(inp);
  const p = rwy(r, '24');
  assert.deepEqual([rwy(r, '06').computed, rwy(r, '06').reason, p.wind.kt, r.computedCount], [false, 'tailwind', 9, 1]);
  closeQ(p.takeoff.final.groundRoll, q('186.345').mul(q('1.1')));
  closeQ(p.landing.final.overObstacle, q('352.105').mul(q('1.67')));
  assert.deepEqual([meters(p.takeoff), meters(p.landing)], [[205, 393], [239, 589]]);
  assert.deepEqual([p.takeoff.wind.reduction, p.landing.wind.reduction], [45, 36]);
  sameAsHand(r, inp);
});

test('Fall C: 35 °C, QNH 1000 hPa, windstill – Start 06 bei MTOW nicht möglich (533 > 510 m), möglich bis 637 kg; Piste 24 möglich', () => {
  // Druckhöhe 925 + 363,79 = 1.288,79 ft → 1.289 ft (289/1000 zwischen 1.000 und 2.000 ft); 35 °C: 10/25 = 2/5 zwischen 25
  // und 50 °C.
  // 650 kg: 1.000 ft 252/437 (25 °C), 306/526 (50 °C) → 252 + 2/5 · 54 = 273,6 | 437 + 2/5 · 89 = 472,6
  //         2.000 ft 275/475, 334/572 → 275 + 2/5 · 59 = 298,6 | 475 + 2/5 · 97 = 513,8
  //         1.289 ft: 273,6 + 0,289 · 25 = 280,825 | 472,6 + 0,289 · 41,2 = 484,5068; × 1,10 = 308,9075 | 532,95748
  //         → 309 / 533 m: über 15 m länger als TORA 06 (510 m), kürzer als TORA 24 (575 m)
  // 600 kg: 1.000 ft 208/363, 252/437 → 225,6 | 392,6; 2.000 ft 227/395, 275/476 → 246,2 | 427,4
  //         1.289 ft: 225,6 + 0,289 · 20,6 = 231,5534 | 392,6 + 0,289 · 34,8 = 402,6572
  // Gewicht kg zwischen 600 und 650: über 15 m = 1,10 · (402,6572 + (kg − 600)/50 · 81,8496) ≤ 510
  //   ⇔ kg − 600 ≤ (510/1,1 − 402,6572) · 50/81,8496 = 37,25… → 637 kg:
  //   637 kg: 1,10 · (402,6572 + 37 · 1,636992) = 1,10 · 463,225904 = 509,5484944 → 510 m (gerade noch möglich)
  //   638 kg: 1,10 · (402,6572 + 38 · 1,636992) = 1,10 · 464,862896 = 511,3491856 → 512 m (nicht möglich)
  // Landung: 1.000 ft 186/395, 201/410 → 192 | 401; 2.000 ft 192/401, 209/418 → 198,8 | 407,8
  //          1.289 ft: 193,9652 | 402,9652; × 1,67 = 323,921884 | 672,951884 → 324 / 673 m
  const w = Q.frac(2, 5), p289 = q('0.289');
  const ob650 = q(472.6).add(p289.mul(q('41.2'))), ob600 = q('392.6').add(p289.mul(q('34.8')));
  assert.deepEqual([q(437).add(w.mul(89)).dec(), ob650.dec(), ob600.dec()], ['472.6', '484.5068', '402.6572']);
  const obAt = (kg) => ob600.add(Q.of(kg - 600).div(50).mul(ob650.sub(ob600))).mul(q('1.1'));
  assert.deepEqual([obAt(650).dec(), obAt(637).dec(), obAt(638).dec()], ['532.95748', '509.5484944', '511.3491856']);
  assert.deepEqual([obAt(637).ceil(), obAt(638).ceil()], [510, 512]);
  const inp = wx(1000, 35, 0, null);
  const r = run(inp);
  assert.deepEqual([r.mode, r.pressureAltitudeTableFt, r.computedCount], ['calm', 1289, 2]);
  const p06 = rwy(r, '06'), p24 = rwy(r, '24');
  closeQ(p06.takeoff.final.groundRoll, q('280.825').mul(q('1.1')));
  closeQ(p06.takeoff.final.overObstacle, obAt(650));
  assert.deepEqual([meters(p06.takeoff), p06.takeoff.exceeds.groundRoll, p06.takeoff.exceeds.overObstacle], [[309, 533], false, true]);
  assert.deepEqual([p06.takeoffLimit.state, p06.takeoffLimit.maxKg, p06.takeoffLimit.maxPossibleKg], ['limit', 637, 637]);
  assert.deepEqual([meters(p24.takeoff), p24.takeoff.exceeds.overObstacle, p24.takeoffLimit.state], [[309, 533], false, 'possible']);
  closeQ(p06.landing.final.overObstacle, q('402.9652').mul(q('1.67')));
  assert.deepEqual([meters(p06.landing), meters(p24.landing)], [[324, 673], [324, 673]]);
  // mit 637 kg möglich, mit 638 kg nicht (Rechnung des Kerns mit diesen Gewichten). Rollstrecke: 600 kg 231,5534 m,
  // 650 kg 280,825 m; 637 kg: (231,5534 + 37/50 · 49,2716) · 1,10 = 294,8158224 → 295 m; 638 kg: 295,8997976 → 296 m
  const grAt = (kg) => q('231.5534').add(Q.of(kg - 600).div(50).mul(q('49.2716'))).mul(q('1.1'));
  assert.deepEqual([grAt(637).dec(), grAt(638).dec()], ['294.8158224', '295.8997976']);
  const at = (kg) => rwy(run(wx(1000, 35, 0, null, false, kg)), '06').takeoff;
  assert.deepEqual([meters(at(637)), at(637).exceeds.overObstacle, meters(at(638)), at(638).exceeds.overObstacle], [[295, 510], false, [296, 512], true]);
  closeQ(at(637).final.groundRoll, grAt(637));
  closeQ(at(637).final.overObstacle, obAt(637));
  closeQ(at(638).final.overObstacle, obAt(638));
  sameAsHand(r, inp);
  // nass: keine Aussage «möglich bis» (das AFM nennt für nasses Gras keinen Wert)
  const wet = rwy(run(wx(1000, 35, 0, null, true)), '06');
  assert.deepEqual([meters(wet.takeoff), wet.takeoffLimit.state, wet.takeoffLimit.maxKg], [[309, 533], 'wet-unknown', null]);
});

test('Fall D: 0 °C, QNH 1030 hPa, windstill – auch die kürzeste Landung ist über 15 m länger als 405 m (279/628 m)', () => {
  // Druckhöhe 925 − 454,42 = 470,58 ft → 471 ft (471/1000); 0 °C genau auf der Spalte 0 °C.
  // Start 650 kg: 0 ft 187/328, 1.000 ft 204/356 → 187 + 0,471 · 17 = 195,007 | 328 + 0,471 · 28 = 341,188;
  //   × 1,10 = 214,5077 | 375,3068 → 215 / 376 m
  // Landung: 0 ft 164/373, 1.000 ft 170/379 → 166,826 | 375,826; × 1,67 = 278,59942 | 627,62942 → 279 / 628 m
  const inp = wx(1030, 0, 0, null);
  const r = run(inp);
  assert.equal(r.pressureAltitudeTableFt, 471);
  const p = rwy(r, '06');
  assert.equal(p.takeoff.lookup.axes[1].interpolated, false, 'Spalte 0 °C direkt');
  closeQ(p.takeoff.final.overObstacle, q('341.188').mul(q('1.1')));
  closeQ(p.landing.final.overObstacle, q('375.826').mul(q('1.67')));
  assert.deepEqual([meters(p.takeoff), meters(p.landing)], [[215, 376], [279, 628]]);
  assert.deepEqual([p.landing.exceeds.groundRoll, p.landing.exceeds.overObstacle], [false, true]);
  sameAsHand(r, inp);
});

test('Fall E (Befund B2): 30 °C, QNH 1005 hPa, windstill – Start 06 mit 650 kg 294/507 m knapp möglich, mit 550 kg 197/345 m', () => {
  // Druckhöhe 925 + 226,06 = 1.151,06 ft → 1.152 ft (152/1000); 30 °C: 5/25 = 1/5 zwischen 25 und 50 °C.
  // 650 kg: 1.000 ft 252/437, 306/526 → 262,8 | 454,8; 2.000 ft 275/475, 334/572 → 286,8 | 494,4
  //   1.152 ft: 262,8 + 0,152 · 24 = 266,448 | 454,8 + 0,152 · 39,6 = 460,8192; × 1,10 = 293,0928 | 506,90112 → 294 / 507 m
  // 550 kg: 1.000 ft 169/297, 205/357 → 176,2 | 309; 2.000 ft 184/323, 224/389 → 192 | 336,2
  //   1.152 ft: 176,2 + 0,152 · 15,8 = 178,6016 | 309 + 0,152 · 27,2 = 313,1344; × 1,10 = 196,46176 | 344,44784 → 197 / 345 m
  const inp = wx(1005, 30, 0, null);
  let r = run(inp);
  assert.equal(r.pressureAltitudeTableFt, 1152);
  let p = rwy(r, '06');
  closeQ(p.takeoff.final.groundRoll, q('266.448').mul(q('1.1')));
  closeQ(p.takeoff.final.overObstacle, q('460.8192').mul(q('1.1')));
  assert.deepEqual([meters(p.takeoff), p.takeoff.exceeds.overObstacle, p.takeoffLimit.state], [[294, 507], false, 'possible']);
  sameAsHand(r, inp);
  r = run(Object.assign({}, inp, { massKg: 550 }));
  p = rwy(r, '06');
  closeQ(p.takeoff.final.overObstacle, q('313.1344').mul(q('1.1')));
  assert.deepEqual(meters(p.takeoff), [197, 345]);
  sameAsHand(r, Object.assign({}, inp, { massKg: 550 }));
});

test('Befund B1: Landung über 15 m an EDTR in jedem Wetter länger als die LDA 405 m (bis 15 kt Gegenwind), Rollstrecke immer kürzer', () => {
  let n = 0, minOver = Infinity, maxRoll = 0;
  for (let t = -30; t <= 46; t += 2) {
    for (let qnh = 960; qnh <= 1050; qnh += 5) {
      [[0, null], [5, 242], [10, 242], [15, 242], [15, 62], [2, null]].forEach(([kt, dir]) => {
        const r = core.compute(AC, AF, wx(qnh, t, kt, dir));
        if (!r.ok) { assert.equal(r.error.code, 'above-range', t + '/' + qnh); return; }
        r.runways.filter((x) => x.computed).forEach((x) => {
          const l = x.landing;
          assert.ok(l.ok, 'Landung ohne Wert ' + t + '/' + qnh + '/' + kt);
          assert.ok(l.m.overObstacle > 405 && l.exceeds.overObstacle, 'über 15 m ' + l.m.overObstacle + ' bei ' + t + '/' + qnh + '/' + kt);
          assert.ok(l.m.groundRoll <= 405 && !l.exceeds.groundRoll, 'Rollstrecke ' + l.m.groundRoll);
          minOver = Math.min(minOver, l.m.overObstacle);
          maxRoll = Math.max(maxRoll, l.m.groundRoll);
          n++;
        });
      });
    }
  }
  // kürzeste Landung über 15 m mit 15 kt Gegenwind: (358 − 60) · 1,67 = 497,66 → 498 m (−30 °C, QNH 1050: unter der Tabelle)
  assert.deepEqual([minOver, n > 5000], [498, true]);
  assert.ok(maxRoll < 405, maxRoll);
});

test('Pistenwahl an EDTR: 2–5° hinter quer ist Rückenwind (keine Rechnung), genau quer (152°/332°) beide Pisten ohne Wind', () => {
  // Quer zu 062°/242° sind 152° und 332°. 154°…157° und 330°…327° kommen schräg von hinten auf Piste 06, 150°…147° und
  // 334°…337° auf Piste 24: diese Piste wird nicht gerechnet, die Gegenpiste mit ihrem (kleinen) Gegenwind.
  const cases = [];
  [2, 3, 4, 5].forEach((k) => {
    cases.push([152 + k, '06', '24', k], [332 - k, '06', '24', k], [152 - k, '24', '06', k], [332 + k, '24', '06', k]);
  });
  cases.forEach(([dir, tail, head, k]) => {
    const r = run(wx(1013, 15, 20, dir));
    const t = rwy(r, tail), h = rwy(r, head);
    assert.deepEqual([t.computed, t.reason, t.wind.kind, t.takeoff, t.landing], [false, 'tailwind', 'tailwind', null, null], dir + '°');
    assert.ok(Math.abs(t.wind.componentKt - 20 * Math.sin(k * Math.PI / 180)) < 1e-6, dir + '° Rückenwind');
    assert.deepEqual([h.computed, h.wind.kt, h.takeoff.ok, h.landing.ok], [true, Math.floor(20 * Math.sin(k * Math.PI / 180) + 1e-9), true, true], dir + '°');
    assert.equal(r.computedCount, 1, dir + '°');
  });
  [152, 332].forEach((dir) => {
    const r = run(wx(1013, 15, 20, dir));
    assert.deepEqual(r.runways.map((x) => [x.id, x.computed, x.wind.along, x.wind.kt]), [['06', true, 0, 0], ['24', true, 0, 0]], dir + '°');
  });
  // Wind genau auf der Pistenachse: voller Gegenwind auf 24 bzw. 06
  assert.equal(rwy(run(wx(1013, 15, 12.6, 242)), '24').wind.kt, 12);
  assert.equal(rwy(run(wx(1013, 15, 12.6, 62)), '06').wind.kt, 12);
});

test('Windstill-Grenze 1 kt: 0,99 kt windstill (beide Pisten ohne Wind), 1,5 kt aus 242° auf Piste 24 mit 1 kt Gegenwind', () => {
  // 0,99 kt: windstill, beide Pisten 255/443 m wie Fall A
  let inp = wx(1013.25, 15, 0.99, 242);
  let r = run(inp);
  assert.deepEqual([r.mode, r.computedCount, core.CALM_BELOW_KT], ['calm', 2, 1]);
  assert.deepEqual(meters(rwy(r, '06').takeoff), [255, 443]);
  sameAsHand(r, inp);
  // 1,5 kt aus 242°: Richtung zählt, 06 Rückenwind, 24 mit 1 kt: (231,345 − 5) · 1,10 = 248,9795 → 249 |
  // (402,14 − 5) · 1,10 = 436,854 → 437; Landung (179,105 − 4) · 1,67 = 292,42535 → 293 | (388,105 − 4) · 1,67 = 641,45535 → 642
  inp = wx(1013.25, 15, 1.5, 242);
  r = run(inp);
  assert.deepEqual([r.mode, r.computedCount, rwy(r, '06').computed, rwy(r, '24').wind.kt], ['dir', 1, false, 1]);
  assert.deepEqual([q('231.345').sub(5).mul(q('1.1')).dec(), q('388.105').sub(4).mul(q('1.67')).dec()], ['248.9795', '641.45535']);
  assert.deepEqual([meters(rwy(r, '24').takeoff), meters(rwy(r, '24').landing)], [[249, 437], [293, 642]]);
  sameAsHand(r, inp);
  // genau 1 kt ohne Richtung: nicht windstill, aber bis 3 kt ohne Richtung beide Pisten ohne Wind
  assert.equal(run(wx(1013.25, 15, 1, null)).mode, 'nodir');
});

test('EDTR-Durchlauf: monoton in Temperatur, QNH, Gegenwind, Nässe und Gewicht; nie NaN, nie eine Ausnahme', () => {
  const vals = (r) => {
    const out = [];
    r.runways.forEach((x) => ['takeoff', 'landing'].forEach((ph) => {
      const p = x[ph];
      out.push(p && p.ok ? [p.m.groundRoll, p.m.overObstacle] : null);
    }));
    return out;
  };
  // b gilt «länger oder gleich» a, wo beide einen Wert haben; ein Wert darf nur auf der längeren Seite fehlen
  const notShorter = (a, b, msg) => a.forEach((x, k) => {
    if (x && b[k]) assert.ok(b[k][0] >= x[0] && b[k][1] >= x[1], msg + ' ' + JSON.stringify([x, b[k]]));
    if (!x && b[k]) assert.fail(msg + ': kürzere Seite ohne Wert');
  });
  let n = 0;
  [undefined, 550, 600, 625, 649].forEach((kg) => {
    // Wind bis 10 kt: die Gutschrift (−5 m bzw. −4 m je kt) bleibt höchstens die Hälfte der kürzesten Rollstrecke
    // (550 kg unter der Tabelle: 100 m); mehr Wind prüft die Schleife über den Gegenwind unten
    [0, 5, 10].forEach((w) => [false, true].forEach((wet) => {
      let prev = null;
      for (let t = -30; t <= 52; t += 1.5) {
        const r = core.compute(AC, AF, wx(1013, t, w, 242, wet, kg));
        n++;
        assert.ok(!/NaN|Infinity/.test(JSON.stringify(r)), t + ' °C');
        if (!r.ok) { assert.ok(r.error.code === 'above-range', t + ' °C: ' + JSON.stringify(r.error)); prev = 'over'; continue; }
        assert.notEqual(prev, 'over', 'Wert nach «über der Tabelle»');
        if (prev) notShorter(prev, vals(r), 'Temperatur ' + t);
        prev = vals(r);
      }
      prev = null;
      for (let qnh = 1060; qnh >= 940; qnh -= 2.5) {
        const r = core.compute(AC, AF, wx(qnh, 12, w, 242, wet, kg));
        n++;
        if (!r.ok) { prev = 'over'; continue; }
        assert.notEqual(prev, 'over', 'Wert nach «über der Tabelle» (QNH)');
        if (prev) notShorter(prev, vals(r), 'QNH ' + qnh);
        prev = vals(r);
      }
      const dry = core.compute(AC, AF, wx(1013, 12, w, 242, false, kg)), wetR = core.compute(AC, AF, wx(1013, 12, w, 242, true, kg));
      if (dry.ok && wetR.ok) notShorter(vals(dry), vals(wetR), 'nass');
    }));
    // Piste 24 (Wind genau von vorn): mehr Gegenwind, nicht länger; geht die Gutschrift über die Hälfte einer Strecke,
    // gibt es keinen Wert mehr (auch nicht bei noch mehr Wind). Piste 06 wechselt bei 1 kt von windstill (gerechnet) zu
    // Rückenwind (nicht gerechnet) und bleibt darum aussen vor.
    const gone = { takeoff: false, landing: false };
    let prev = null;
    for (let w = 0; w <= 45; w += 0.5) {
      const r = core.compute(AC, AF, wx(1013, 12, w, 242, false, kg));
      n++;
      const x = rwy(r, '24');
      ['takeoff', 'landing'].forEach((ph) => {
        if (!x[ph].ok) {
          assert.ok(['wind-credit-limit', 'headwind-limit'].includes(x[ph].reason), ph + ' ' + w + ' kt: ' + x[ph].reason);
          gone[ph] = true;
        } else {
          assert.ok(!gone[ph], ph + ' ' + w + ' kt: wieder ein Wert nach «kein Wert»');
        }
      });
      const v = ['takeoff', 'landing'].map((ph) => (x[ph] && x[ph].ok ? [x[ph].m.groundRoll, x[ph].m.overObstacle] : null));
      if (prev) v.forEach((cur, k) => { if (cur && prev[k]) assert.ok(cur[0] <= prev[k][0] && cur[1] <= prev[k][1], 'Gegenwind ' + w); });
      prev = v;
    }
    assert.deepEqual(gone, { takeoff: true, landing: true }, 'bei 45 kt kein Wert');
  });
  // schwerer ist nie kürzer (Start; Landung immer 650 kg)
  let prev = null;
  for (let kg = 500; kg <= 650; kg += 5) {
    const v = vals(core.compute(AC, AF, wx(1013, 18, 4, 242, false, kg)));
    if (prev) notShorter(prev, v, kg + ' kg');
    prev = v;
  }
  assert.ok(n > 1500, n);
});
