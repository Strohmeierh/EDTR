// Tests der ausgelieferten Ablesung für den Tecnam P2008JC (D-ENNX, Supplement S9: Propeller MTV-34, MTOW 650 kg) an
// EDTR: Druckhöhe, Temperatur und beim Start das Gewicht linear zwischen den AFM-Tabellenwerten, unter dem kleinsten
// Tabellenwert dieser, darüber kein Wert. Übernommen aus dem zweiten Dashboard-Repo (dort die P2008-Fälle), Platz und
// Handrechnungen auf EDTR umgestellt (01.12.2026). Gerechnet wird mit den Daten, wie sie ausgeliefert werden, und gegen
// eine vom Kern unabhängige Nachrechnung mit exakten Brüchen verglichen (tests/helpers/p2008-hand.js).
// Aufruf im Repo-Root: node --test
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const core = require(path.join(ROOT, 'perf', 'perf.js'));
const ui = require(path.join(ROOT, 'perf', 'perf-ui.js'));
const H = require('./helpers/p2008-hand.js');
const { Q } = require('./helpers/bruch.js');
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const P2008 = readJson('perf/aircraft/p2008.json');
const AF = readJson('perf/airfields/edtr.json');
const LIST = ui.parseIndex(readJson('perf/aircraft/index.json')).list;
const ISA = readJson('tests/fixtures/p2008_isa.json');
const clone = (o) => JSON.parse(JSON.stringify(o));

function fp(cells, o, cols) {
  let s = 0, w = 0;
  cells.forEach((row, i) => row.forEach((c, j) => { s += c[o]; w += c[o] * (i * cols + j + 1); }));
  return [s, w];
}
function close(a, b, tol, msg) { assert.ok(Math.abs(a - b) <= tol, (msg || '') + ' ' + a + ' ≠ ' + b); }
// Gleitkommawert des Kerns gegen den exakten Bruch
function closeQ(x, q, msg) { close(x, q.num(), 1e-9 * Math.max(1, Math.abs(q.num())), msg); }
// Aufgerundete Meter: exakt aus dem Bruch; liegt der Bruch knapp (unter 1e-6) über einer ganzen Zahl, darf der Kern
// (Aufrunden mit 1e-9 Spielraum gegen Gleitkommareste) die ganze Zahl nennen
function sameCeil(m, q, msg) {
  const exact = q.ceil(), below = q.floor();
  if (exact !== below && q.sub(below).cmp(Q.frac(1, 1000000)) < 0) assert.ok(m === exact || m === below, msg + ' ' + m + ' / ' + q);
  else assert.equal(m, exact, msg);
}

function wx(tempC, qnhHpa, windDirTrue, windKt, runwayWet, massKg) {
  const o = { tempC, qnhHpa, windDirTrue, windKt, runwayWet: runwayWet === true };
  if (massKg !== undefined) o.massKg = massKg;
  return o;
}
function run(ac, input, af) {
  const r = core.compute(ac, af || AF, input);
  assert.equal(r.ok, true, 'Rechnung ok erwartet: ' + JSON.stringify(r.error));
  return r;
}
const rwy = (res, id) => res.runways.find((r) => r.id === id);
const meters = (p) => [p.m.groundRoll, p.m.overObstacle];
function field(elevFt) {
  return Object.assign(clone(AF), { elevation: { value: elevFt, unit: 'ft' } });
}
function startTables(ac) {
  return [{ kg: ac.mass.kg, table: ac.charts.takeoff.table }]
    .concat((ac.charts.takeoff.lowerWeights || []).map((e) => ({ kg: e.mass.kg, table: e.table })));
}

/* ── Daten Tecnam P2008JC ────────────────────────────────────── */

test('P2008 Daten: alle Tabellenwerte wörtlich (4 × 88), Fingerabdrücke', () => {
  assert.deepEqual(P2008.charts.takeoff.table.cells, H.TO650);
  assert.deepEqual(P2008.charts.takeoff.lowerWeights.map((e) => e.table.cells), [H.TO600, H.TO550]);
  assert.deepEqual(P2008.charts.landing.table.cells, H.LA650);
  // Fingerabdrücke wie in der Vorlage (Summe und gewichtete Summe je Ausgabe): eine vertauschte Zelle fiele auf
  assert.deepEqual([fp(H.TO650, 0, 4), fp(H.TO650, 1, 4)], [[15129, 397938], [25865, 677046]]);
  assert.deepEqual([fp(H.TO600, 0, 4), fp(H.TO600, 1, 4)], [[12488, 328445], [21490, 562504]]);
  assert.deepEqual([fp(H.TO550, 0, 4), fp(H.TO550, 1, 4)], [[10136, 266572], [17572, 459905]]);
  assert.deepEqual([fp(H.LA650, 0, 4), fp(H.LA650, 1, 4)], [[9139, 220265], [18336, 427208]]);
  assert.deepEqual(P2008.charts.takeoff.table.axes.map((a) => a.values), [H.PA_FT, H.TEMP_C]);
});

test('P2008 Daten: Plausibilität – monoton, Landung überall 209 m Luftstrecke, leichtere Tabelle nie länger, ISA-Spalte', () => {
  const tabs = [H.TO650, H.TO600, H.TO550, H.LA650];
  tabs.forEach((c, t) => c.forEach((row, i) => row.forEach((cell, j) => {
    [0, 1].forEach((o) => {
      if (i > 0) assert.ok(cell[o] > c[i - 1][j][o], 'Höhe ' + t + ' ' + i + '/' + j);
      if (j > 0) assert.ok(cell[o] > row[j - 1][o], 'Temperatur ' + t + ' ' + i + '/' + j);
    });
    assert.ok(cell[1] > cell[0]);
  })));
  // Landung: Strecke über 15 m minus Rollstrecke ist in jeder Zelle 209 m, nur bei 8.000 ft / −25 °C druckt das AFM
  // 200/410 m (210 m, Rundung; am Seitenbild bestätigt). Eine verlesene Zahl fiele so auf.
  H.LA650.forEach((row, i) => row.forEach((c, j) => assert.equal(c[1] - c[0], i === 8 && j === 0 ? 210 : 209, i + '/' + j)));
  // Start: 600 kg nie länger als 650 kg, 550 kg nie länger als 600 kg (Zelle für Zelle)
  [[H.TO600, H.TO650], [H.TO550, H.TO600]].forEach(([lo, hi]) => lo.forEach((row, i) => row.forEach((c, j) => {
    assert.ok(c[0] < hi[i][j][0] && c[1] < hi[i][j][1], i + '/' + j);
  })));
  // Spalte ISA (am Seitenbild abgelesen) gegen die Interpolation zwischen den Spalten bei ISA-Temperatur:
  // Start −0,5 bis +2,5 m, Landung ±0,5 m; so fiele eine verschobene Spalte oder Zeile auf
  const named = { takeoff650: P2008.charts.takeoff.table, takeoff600: P2008.charts.takeoff.lowerWeights[0].table,
    takeoff550: P2008.charts.takeoff.lowerWeights[1].table, landing650: P2008.charts.landing.table };
  assert.equal(ISA.rows.length, 11);
  ISA.rows.forEach((row, i) => {
    assert.equal(row.pressureAltitudeFt, i * 1000);
    close(row.isaTempC, 15 - 1.98 * i, 1e-9, 'ISA-Temperatur');
    Object.keys(named).forEach((k) => {
      const v = core.lookupTable(named[k], { pressureAltitude: row.pressureAltitudeFt, temperature: row.isaTempC }).values;
      [v.groundRoll - row[k][0], v.overObstacle - row[k][1]].forEach((d) => {
        if (k.startsWith('takeoff')) assert.ok(d >= -0.5 && d <= 2.5, k + ' ' + row.pressureAltitudeFt + ' ft: ' + d);
        else assert.ok(Math.abs(d) <= 0.5, k + ' ' + row.pressureAltitudeFt + ' ft: ' + d);
      });
    });
  });
});

test('P2008 Daten: Gewichte, Quellen, Bedingungen und Korrekturen wie im AFM; Kennzeichen D-ENNX', () => {
  assert.deepEqual(core.validateAircraft(P2008), { ok: true, errors: [] });
  assert.deepEqual([P2008.id, P2008.label, P2008.schema], ['p2008', 'Tecnam P2008JC', 2]);
  assert.deepEqual(LIST, [{ id: 'p2008', label: 'Tecnam P2008JC', file: 'p2008.json', registrations: ['D-ENNX'] },
    { id: 'c172s', label: 'Cessna 172S', file: 'c172s.json', registrations: ['D-ELSH'] }]);
  // Section 2, Ziffer 14 (S. MT2-12): MTOW = MLW = 650 kg (1433 lb); Starttabellen 650, 600, 550 kg (das AFM nennt dort nur kg)
  assert.deepEqual(P2008.mass, { kg: 650, lb: 1433 });
  assert.deepEqual(P2008.charts.takeoff.lowerWeights.map((e) => [e.mass.kg, e.mass.lb, e.ref.page, e.title]),
    [[600, 1323, 'MT5-8', 'Take-Off Performance, Weight = 600 kg'], [550, 1213, 'MT5-9', 'Take-Off Performance, Weight = 550 kg']]);
  P2008.charts.takeoff.lowerWeights.forEach((e) => assert.ok(Math.abs(e.mass.lb * core.LB_KG - e.mass.kg) < 0.5, 'lb gerundet aus kg'));
  assert.deepEqual([P2008.charts.takeoff.ref, P2008.charts.landing.ref],
    [{ figure: 'Section 5, Ziffer 7', page: 'MT5-7' }, { figure: 'Section 5, Ziffer 11', page: 'MT5-14' }]);
  assert.equal(P2008.charts.takeoff.massRead, 'linear');
  // Die Tabellen gelten für Gras: keine Belagsregel, Hartbelag (−10 % der Rollstrecke) wird nicht gerechnet
  ['takeoff', 'landing'].forEach((ph) => {
    const ch = P2008.charts[ph];
    assert.deepEqual(ch.base, { surface: 'grass', surfaceCondition: 'dry' });
    assert.equal(ch.source, 'afm');
    assert.equal(ch.corrections.filter((c) => c.kind === 'surface').length, 0);
  });
  // Regeln wie die Handrechnung: −5 m bzw. −4 m je kt, Faktor 1,10 bzw. 1,67
  assert.deepEqual(P2008.charts.takeoff.corrections.map((c) => c.amount || c.factor), [-H.WIND_M_PER_KT.takeoff, H.FACTOR.takeoff.num()]);
  assert.deepEqual(P2008.charts.landing.corrections.map((c) => c.amount || c.factor), [-H.WIND_M_PER_KT.landing, H.FACTOR.landing.num()]);
  assert.ok(!/tailwind/.test(fs.readFileSync(path.join(ROOT, 'perf/aircraft/p2008.json'), 'utf8')), 'keine Rückenwind-Regel');
  assert.equal(P2008.wetNoteDe, undefined, 'das P2008-AFM sagt nichts zu Regen oder nassem Gras');
  const src = P2008.sources.afm;
  assert.deepEqual([src.labelDe, src.number, src.approval], ['AFM', 'Doc. No. 2008/100', 'EASA Type Certificate A.583']);
  ['Ed. 2 – Rev. 1', '12 March 2018', 'Supplement S9', 'MTV-34', '650 kg'].forEach((s) => assert.ok(src.issue.includes(s), s));
  ['D-ENNX', 'LSG Südwest', 'Supplement S9'].forEach((s) => assert.ok(src.applicabilityDe.includes(s), s));
  ['Rotax 912 S2', 'MTV-34-1-A/170-202'].forEach((s) => assert.ok(P2008.variantDe.includes(s), s));
  ['50 KIAS', '61 KIAS', 'Graspiste'].forEach((s) => assert.ok(P2008.charts.takeoff.conditionsDe.includes(s), s));
  ['54 KIAS', 'Leerlauf', 'Graspiste'].forEach((s) => assert.ok(P2008.charts.landing.conditionsDe.includes(s), s));
});

/* ── Ablesung linear ───────────────────────────────────────── */

// Pseudozufall mit festem Startwert (wiederholbar)
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
function allTables(ac) {
  const out = [['takeoff', ac.mass.kg, ac.charts.takeoff.table], ['landing', ac.mass.kg, ac.charts.landing.table]];
  (ac.charts.takeoff.lowerWeights || []).forEach((e) => out.push(['takeoff', e.mass.kg, e.table]));
  return out;
}

test('Ablesung linear: Tabellenpunkte genau, dazwischen bilinear (exakte Nachrechnung), Ecken geordnet, Klemmen und Obergrenze', () => {
  const rnd = rng(20261201);
  let n = 0;
  allTables(P2008).forEach(([ph, kg, t]) => {
    const pas = t.axes[0].values, ts = t.axes[1].values;
    const at = (pa, temp) => core.lookupTable(t, { pressureAltitude: pa, temperature: temp });
    // genau auf einem Tabellenpunkt: dieser Wert, keine Interpolation, eine Ecke
    pas.forEach((pa, i) => ts.forEach((temp, j) => {
      const lk = at(pa, temp);
      assert.equal(lk.interpolated, false);
      assert.deepEqual(lk.values, { groundRoll: t.cells[i][j][0], overObstacle: t.cells[i][j][1] });
      assert.deepEqual(lk.corners.map((c) => c.indices), [[i, j]]);
    }));
    // zufällig im Tabellenbereich: wie die exakte Nachrechnung, Ecken = Tabellenzellen in der Reihenfolge unten/oben
    for (let k = 0; k < 400; k++) {
      const pa = Math.round(pas[0] + rnd() * (pas[pas.length - 1] - pas[0])), temp = Math.round((ts[0] + rnd() * (ts[ts.length - 1] - ts[0])) * 10) / 10;
      const lk = at(pa, temp), ref = H.bilinear(t.cells, pa, temp);
      closeQ(lk.values.groundRoll, ref[0], ph + ' ' + kg + ' ' + pa + '/' + temp);
      closeQ(lk.values.overObstacle, ref[1], ph + ' ' + kg + ' ' + pa + '/' + temp);
      const nInterp = lk.axes.filter((a) => a.interpolated).length;
      assert.equal(lk.corners.length, Math.pow(2, nInterp));
      lk.corners.forEach((c) => {
        assert.deepEqual(c.axisValues, [pas[c.indices[0]], ts[c.indices[1]]]);
        assert.deepEqual(c.values, { groundRoll: t.cells[c.indices[0]][c.indices[1]][0], overObstacle: t.cells[c.indices[0]][c.indices[1]][1] });
      });
      for (let q = 1; q < lk.corners.length; q++) {
        const a = lk.corners[q - 1].indices, b = lk.corners[q].indices;
        assert.ok(a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]), 'Ecken geordnet');
      }
      n++;
    }
    // unter dem kleinsten Wert: der kleinste (kein Hochrechnen), über dem grössten: kein Wert
    assert.deepEqual(at(pas[0] - 500, ts[0] - 10).values, at(pas[0], ts[0]).values);
    assert.deepEqual(at(pas[0] - 500, ts[0] - 10).axes.map((a) => a.belowLowest), [true, true]);
    assert.deepEqual(at(pas[pas.length - 1] + 0.001, ts[0]).above.map((a) => a.quantity), ['pressureAltitude']);
    assert.deepEqual(at(pas[0], ts[ts.length - 1] + 0.01).above.map((a) => a.quantity), ['temperature']);
  });
  assert.equal(n, 1600);
});

test('Ablesung linear: kein Sprung an den Tabellengrenzen, steigt mit Druckhöhe und Temperatur', () => {
  allTables(P2008).forEach(([ph, kg, t]) => {
    const v = (pa, temp) => core.lookupTable(t, { pressureAltitude: pa, temperature: temp }).values;
    t.axes[0].values.slice(1, -1).forEach((pa) => {
      const a = v(pa - 0.001, 15), b = v(pa, 15), c = v(pa + 0.001, 15);
      ['groundRoll', 'overObstacle'].forEach((o) => assert.ok(Math.abs(a[o] - b[o]) < 0.05 && Math.abs(c[o] - b[o]) < 0.05, ph + ' Sprung bei ' + pa + ' ft'));
    });
    t.axes[1].values.slice(1, -1).forEach((temp) => {
      const a = v(925, temp - 0.001), b = v(925, temp), c = v(925, temp + 0.001);
      ['groundRoll', 'overObstacle'].forEach((o) => assert.ok(Math.abs(a[o] - b[o]) < 0.05 && Math.abs(c[o] - b[o]) < 0.05, ph + ' Sprung bei ' + temp + ' °C'));
    });
    let prev = null;
    for (let pa = -200; pa <= t.axes[0].values[t.axes[0].values.length - 1]; pa += 37) {
      const cur = v(pa, 12.3);
      if (prev) assert.ok(cur.groundRoll >= prev.groundRoll && cur.overObstacle >= prev.overObstacle, ph + ' ' + kg + ' Höhe ' + pa);
      prev = cur;
    }
    prev = null;
    for (let temp = t.axes[1].values[0] - 5; temp <= t.axes[1].values[t.axes[1].values.length - 1]; temp += 0.7) {
      const cur = v(1200, temp);
      if (prev) assert.ok(cur.groundRoll >= prev.groundRoll && cur.overObstacle >= prev.overObstacle, ph + ' ' + kg + ' Temperatur ' + temp);
      prev = cur;
    }
  });
});

test('Ablesung linear: genau auf Tabellenpunkten keine Interpolation (Platz auf einer Tabellenzeile, QNH 1013,25)', () => {
  // Platzhöhe so, dass die Druckhöhe genau auf einer Tabellenzeile liegt, Temperatur auf einer Spalte, Gewicht auf einer
  // Tabelle: dann ist nichts zu interpolieren, und die Meter folgen direkt aus der Tabellenzelle
  [[0, -25], [1000, 0], [2000, 25], [3000, 50]].forEach(([elev, temp]) => {
    startTables(P2008).forEach((tb) => [[null, 0], [242, 6], [62, 17]].forEach(([dir, kt]) => [false, true].forEach((wet) => {
      const inp = wx(temp, 1013.25, dir, kt, wet, tb.kg === P2008.mass.kg ? undefined : tb.kg);
      const a = run(P2008, inp, field(elev));
      assert.equal(a.pressureAltitudeTableFt + 0, elev);          // auf 0 ft rechnet der Kern −0 (Math.ceil(−1e-9))
      a.runways.filter((r) => r.computed).forEach((r) => core.PHASES.forEach((ph) => {
        const p = r[ph];
        assert.equal(p.lookup.interpolated, false, tb.kg + ' ' + ph);
        const cells = ph === 'takeoff' ? tb.table.cells : P2008.charts.landing.table.cells;
        const cell = cells[elev / 1000][H.TEMP_C.indexOf(temp)];
        const ex = H.phase(ph, cell.map((x) => Q.of(x)), r.wind.kt);
        assert.deepEqual([p.ok, p.ok && meters(p)], [ex.ok, ex.ok && ex.m], tb.kg + ' ' + ph + ' ' + elev + ' ' + temp);
      }));
    })));
  });
});

/* ── Gewicht linear ────────────────────────────────────────── */

test('Gewicht linear: auf einer Tabelle deren Wert, dazwischen linear, darunter die leichteste, stetig und steigend', () => {
  const tabs = startTables(P2008), lightest = 550;
  const inpAt = (kg) => wx(11.3, 1009.6, 242, 4, false, kg);
  const tv = (kg) => run(P2008, inpAt(kg)).lookups.takeoff.values;
  const pa = H.pressureAltitude(1009.6);
  assert.ok(pa.margin > 0.01, 'Druckhöhe nicht knapp an einer ganzen Zahl');
  for (let kg = 325; kg <= 650; kg += 1) {
    const r = run(P2008, inpAt(kg));
    assert.equal(r.pressureAltitudeTableFt, pa.table);
    const ref = H.takeoffTable(pa.table, 11.3, kg);
    closeQ(r.lookups.takeoff.values.groundRoll, ref[0], kg + ' kg');
    closeQ(r.lookups.takeoff.values.overObstacle, ref[1], kg + ' kg');
    // Angaben zur Tabellenwahl
    const on = tabs.some((t) => t.kg === kg), below = kg < lightest;
    assert.equal(r.mass.interpolated, !on && !below, kg);
    assert.equal(r.mass.read, 'linear');
    if (r.mass.interpolated) {
      const hi = tabs.filter((t) => t.kg > kg).pop(), lo = tabs.find((t) => t.kg < kg);
      assert.deepEqual([r.mass.tableKg, r.mass.lowerKg, r.lookups.takeoff.mass.kg], [hi.kg, lo.kg, kg]);
      close(r.lookups.takeoff.mass.weight, (kg - lo.kg) / (hi.kg - lo.kg), 1e-12);
      assert.ok(r.mass.lowerRef && r.mass.lowerRef.page && r.mass.lowerTitle, 'Quelle der leichteren Tabelle');
    } else {
      assert.deepEqual([r.mass.lowerKg, r.mass.lowerIndex, r.mass.lowerRef], [null, null, null]);
      assert.equal(r.lookups.takeoff.mass, undefined);
    }
    assert.equal(r.mass.belowLowest, below);
    // die Landung hängt nie am Gewicht (eine Landetabelle, 650 kg)
    assert.deepEqual(r.lookups.landing.values, run(P2008, inpAt(undefined)).lookups.landing.values);
    assert.equal(r.massLandingUsed.kg, 650);
  }
  // stetig an den Tabellengewichten und steigend im Gewicht
  tabs.slice(1).forEach((t) => {
    const a = run(P2008, inpAt(t.kg - 0.001)).lookups.takeoff.values, b = tv(t.kg), c = run(P2008, inpAt(t.kg + 0.001)).lookups.takeoff.values;
    ['groundRoll', 'overObstacle'].forEach((o) => assert.ok(Math.abs(a[o] - b[o]) < 0.01 && Math.abs(c[o] - b[o]) < 0.01, 'Sprung bei ' + t.kg + ' kg'));
  });
  let prev = null;
  for (let kg = lightest - 50; kg <= 650; kg += 3) {
    const cur = tv(kg);
    if (prev) assert.ok(cur.groundRoll >= prev.groundRoll && cur.overObstacle >= prev.overObstacle, kg + ' kg');
    prev = cur;
  }
  // unter der leichtesten Tabelle genau deren Werte, über dem Höchstgewicht kein Wert
  assert.deepEqual(tv(lightest - 40), tv(lightest));
  assert.equal(core.compute(P2008, AF, inpAt(651)).error.code, 'above-mass');
  // Wahl der Tabellen direkt (takeoffMassBracket): [schwerere Tabelle, leichtere, Zähler, Nenner]
  assert.deepEqual([null, 650, 640, 620, 600, 580, 550, 500].map((kg) => core.takeoffMassBracket(P2008, kg)).map((b) => [b.upper, b.lower, b.num, b.den]),
    [[0, null, null, null], [0, null, null, null], [0, 1, 40, 50], [0, 1, 20, 50], [1, null, null, null], [1, 2, 30, 50], [2, null, null, null], [2, null, null, null]]);
});

/* ── Rechnung gegen die unabhängige Nachrechnung ───────────── */

test('Rechnung gleich Nachrechnung (exakte Brüche): Wetter, Wind, Nässe und Gewichte – Tabellenwert, Strecken, Meter, Überschreitung, «möglich bis»', () => {
  // Raster mit Werten unter, auf und zwischen den Tabellenpunkten; Wind 152° und 332° liegt genau quer zu 062°/242°
  const temps = [-30, -25, -20.1, 0, 7.9, 12.5, 25, 29.9, 40, 45.5];
  const qnhs = [968.2, 1004.4, 1013.25, 1040];
  const dirs = [null, 62, 152, 230, 242, 332];
  const winds = [0, 0.6, 4, 8.7, 23, 39];
  const masses = [undefined, 649, 625, 600, 553, 325];
  let n = 0, values = 0;
  const states = {};
  qnhs.forEach((q) => {
    const pa = H.pressureAltitude(q);
    assert.ok(q === 1013.25 || pa.margin > 0.01, 'QNH ' + q + ': Druckhöhe knapp an einer ganzen Zahl');
  });
  temps.forEach((t) => qnhs.forEach((q) => dirs.forEach((d) => winds.forEach((w) => [false, true].forEach((wet) => masses.forEach((kg) => {
    const inp = wx(t, q, d, w, wet, kg);
    const r = core.compute(P2008, AF, inp);
    const ref = H.run({ tempC: t, qnhHpa: q, windKt: w, windDir: d, massKg: kg === undefined ? null : kg, runwayWet: wet });
    n++;
    const msg = JSON.stringify(inp);
    if (!r.ok) {
      assert.equal(r.error.code, 'above-range', msg);
      assert.ok(!H.takeoffTable(ref.pa.table, t, kg === undefined ? null : kg) || !H.bilinear(H.LA650, ref.pa.table, t), 'Nachrechnung hätte einen Wert ' + msg);
      return;
    }
    assert.equal(r.pressureAltitudeTableFt, ref.pa.table, msg);
    if (d === null && w > 3) { assert.equal(r.mode, 'no-direction', msg); return; }
    r.runways.forEach((rw, i) => {
      const x = ref.runways[i];
      assert.equal(rw.id, x.id);
      assert.equal(rw.computed, x.computed, 'gerechnet ' + rw.id + ' ' + msg);
      if (!rw.computed) return;
      assert.equal(rw.wind.kt, x.kt, rw.id + ' ' + msg);
      core.PHASES.forEach((ph) => {
        const p = rw[ph], e = x[ph];
        const m2 = rw.id + ' ' + ph + ' ' + msg;
        assert.equal(p.ok, e.ok, m2);
        if (!p.ok) { assert.equal(p.reason, e.reason, m2); return; }
        closeQ(p.table.groundRoll, e.table[0], m2 + ' Tabelle');
        closeQ(p.table.overObstacle, e.table[1], m2 + ' Tabelle');
        closeQ(p.final.groundRoll, e.final[0], m2);
        closeQ(p.final.overObstacle, e.final[1], m2);
        sameCeil(p.m.groundRoll, e.final[0], m2);
        sameCeil(p.m.overObstacle, e.final[1], m2);
        const avail = ph === 'takeoff' ? x.tora : x.lda;
        assert.deepEqual([p.exceeds.groundRoll, p.exceeds.overObstacle], [p.m.groundRoll > avail, p.m.overObstacle > avail], m2);
        assert.equal(p.wetFactorMissing, wet, m2 + ': nass ohne AFM-Wert');
        values++;
      });
      // «Start möglich bis …» wie die Nachrechnung (auf ganze kg)
      const L = rw.takeoffLimit;
      states[L.state] = (states[L.state] || 0) + 1;
      assert.equal(L.state, x.limitState, 'Zustand ' + rw.id + ' ' + msg);
      if (L.state === 'limit') assert.equal(L.maxKg, x.limitKg, 'möglich bis ' + rw.id + ' ' + msg);
      if (L.state === 'unknown') assert.equal(L.noValueFromKg, x.noValueFromKg, 'kein Wert ab ' + rw.id + ' ' + msg);
    });
  }))))));
  assert.ok(n === 17280 && values > 40000, n + ' Rechnungen, ' + values + ' Werte');
  // an EDTR vorkommende Zustände («none», «lowest» und «unknown» nur am Testplatz bzw. direkt, siehe unten)
  ['possible', 'limit', 'wet-unknown', 'no-value'].forEach((s) => assert.ok(states[s] > 0, 'Zustand ' + s + ': ' + JSON.stringify(states)));
});

test('Interpolation ist nie kürzer als der Tabellenwert darunter und nie länger als der darüber (Start, Landung, Gewicht)', () => {
  const rnd = rng(7);
  for (let k = 0; k < 600; k++) {
    const t = -10 + rnd() * 40, q = 975 + rnd() * 60;
    const kg = Math.round(550 + rnd() * 100);
    const r = core.compute(P2008, AF, wx(t, q, null, 0, false, kg));
    if (!r.ok) continue;
    ['takeoff', 'landing'].forEach((ph) => {
      const lk = r.lookups[ph], tables = ph === 'takeoff' && lk.mass ? [lk.mass.upper, lk.mass.lower] : [lk];
      const cs = tables.map((x) => x.corners).flat().map((c) => c.values);
      ['groundRoll', 'overObstacle'].forEach((o) => {
        const lo = Math.min(...cs.map((c) => c[o])), hi = Math.max(...cs.map((c) => c[o]));
        assert.ok(lk.values[o] >= lo - 1e-9 && lk.values[o] <= hi + 1e-9, ph + ' ' + r.pressureAltitudeTableFt + ' ' + t);
      });
    });
  }
});

/* ── Von Hand nachgerechnet ────────────────────────────────── */

test('Von Hand: Tecnam P2008JC an EDTR mit 600 kg und 620 kg, 7,9 °C, QNH 1004,4, 230°/11,7 kt (Piste 24, 11 kt)', () => {
  // Druckhöhe 925 + 242,56 = 1.167,56 ft → 1.168 ft (Gewicht 168/1000 zwischen 1.000 und 2.000 ft); 7,9 °C zwischen 0 und
  // 25 °C: 7,9/25 = 0,316. Piste 24 (242°): 11,7 × cos(230° − 242°) = 11,44 → 11 kt; Piste 06 hat Rückenwind.
  let r = run(P2008, wx(7.9, 1004.4, 230, 11.7, false, 600));
  assert.equal(r.pressureAltitudeTableFt, 1168);
  assert.deepEqual([rwy(r, '06').computed, rwy(r, '06').reason, rwy(r, '24').wind.kt], [false, 'tailwind', 11]);
  let p = rwy(r, '24').takeoff;
  // 600 kg (MT5-8): 1.000 ft 169/296 (0 °C), 208/363 (25 °C) → 181,324 | 317,172; 2.000 ft 184/322, 227/395 → 197,588 | 345,068
  //   1.168 ft: 181,324 + 0,168 × 16,264 = 184,056352 | 317,172 + 0,168 × 27,896 = 321,858528
  assert.equal(p.lookup.mass, undefined, 'genau auf der Tabelle 600 kg');
  close(p.table.groundRoll, 184.056352, 1e-9);
  close(p.table.overObstacle, 321.858528, 1e-9);
  // −5 m je kt × 11 kt = −55 m (weniger als die Hälfte), Gras ohne Zuschlag, × 1,10: 141,9619872 | 293,5443808
  close(p.final.groundRoll, 141.9619872, 1e-9);
  close(p.final.overObstacle, 293.5443808, 1e-9);
  assert.deepEqual(meters(p), [142, 294]);
  assert.equal(p.surface, null, 'Tabelle gilt für Gras');
  // Landung (MT5-14, 650 kg): 1.000 ft 170/379, 186/395 → 175,056 | 384,056; 2.000 ft 176/385, 192/401 → 181,056 | 390,056
  //   1.168 ft: 176,064 | 385,064; −4 m × 11 kt = −44 m: 132,064 | 341,064; × 1,67: 220,54688 | 569,57688
  const la = rwy(r, '24').landing;
  close(la.final.groundRoll, 220.54688, 1e-9);
  close(la.final.overObstacle, 569.57688, 1e-9);
  assert.deepEqual(meters(la), [221, 570]);
  assert.deepEqual([la.exceeds.groundRoll, la.exceeds.overObstacle], [false, true], 'über 15 m länger als die LDA 405 m');
  // 620 kg: 650 kg (MT5-7) 1.000 ft 204/356, 252/437 → 219,168 | 381,596; 2.000 ft 223/388, 275/475 → 239,432 | 415,492
  //   1.168 ft: 222,572352 | 387,290528; 0,4 zwischen 600 und 650 kg: 199,462752 | 348,031328; −55 m, × 1,10:
  //   158,9090272 | 322,3344608 → 159 / 323 m
  r = run(P2008, wx(7.9, 1004.4, 230, 11.7, false, 620));
  p = rwy(r, '24').takeoff;
  close(p.lookup.mass.upper.values.groundRoll, 222.572352, 1e-9);
  close(p.lookup.mass.upper.values.overObstacle, 387.290528, 1e-9);
  close(p.table.groundRoll, 199.462752, 1e-9);
  close(p.table.overObstacle, 348.031328, 1e-9);
  close(p.final.groundRoll, 158.9090272, 1e-9);
  close(p.final.overObstacle, 322.3344608, 1e-9);
  assert.deepEqual(meters(p), [159, 323]);
  assert.deepEqual([r.mass.tableKg, r.mass.lowerKg, r.mass.interpolated], [650, 600, true]);
  // dieselben Zahlen aus der exakten Nachrechnung
  const ex = H.run({ tempC: 7.9, qnhHpa: 1004.4, windKt: 11.7, windDir: 230, massKg: 620 }).runways[1];
  assert.deepEqual([ex.takeoff.final.map(String), ex.landing.final.map(String)], [['158.9090272', '322.3344608'], ['220.54688', '569.57688']]);
});

/* ── «Start möglich bis» auf ganze kg ──────────────────────── */

function possible(p) { return p.ok && !p.exceeds.groundRoll && !p.exceeds.overObstacle; }

test('«Start möglich bis …» auf ganze kg: mit Y kg möglich, mit Y + 1 kg nicht; Zustände an EDTR und an einem kurzen Testplatz', () => {
  const seen = {};
  // Testplatz mit 380 m Startstrecke: dort ist der Start an heissen Tagen auch mit 550 kg nicht möglich («none»)
  const short = clone(AF);
  short.runways.forEach((r) => { r.takeoffAvailable.value = 380; });
  [AF, short].forEach((af) => {
    [5, 18, 27, 34, 41, 46].forEach((t) => [968, 990, 1013.25].forEach((q) => [null, 62, 242].forEach((d) => [0, 3, 9, 16].forEach((w) => [false, true].forEach((wet) => {
      [undefined, 643, 600].forEach((kg) => {
        const inp = wx(t, q, d, w, wet, kg);
        const r = core.compute(P2008, af, inp);
        if (!r.ok) return;
        r.runways.filter((rw) => rw.computed).forEach((rw) => {
          const L = rw.takeoffLimit, m = kg === undefined ? 650 : kg;
          seen[L.state] = (seen[L.state] || 0) + 1;
          const at = (x) => rwy(core.compute(P2008, af, Object.assign({}, inp, { massKg: x })), rw.id).takeoff;
          const msg = rw.id + ' ' + JSON.stringify(inp) + ' ' + JSON.stringify(L);
          assert.equal(L.state === 'possible', possible(rw.takeoff), msg);
          if (L.state === 'limit') {
            assert.ok(Number.isInteger(L.maxKg) && L.maxKg >= 550 && L.maxKg < m, msg);
            assert.ok(possible(at(L.maxKg)), msg + ': mit maxKg möglich');
            assert.ok(!possible(at(L.maxKg + 1)), msg + ': mit maxKg + 1 nicht möglich');
            assert.equal(rw.takeoff.wetFactorMissing, false, msg);
          }
          if (L.state === 'none') assert.ok(!possible(at(550)) && at(550).ok, msg);
          if (L.state === 'wet-unknown') assert.ok(wet && rw.takeoff.wetFactorMissing, msg);
          if (L.maxPossibleKg !== null) {
            assert.ok(possible(at(L.maxPossibleKg)), msg + ': maxPossibleKg möglich');
            if (L.maxPossibleKg < 650) assert.ok(!possible(at(L.maxPossibleKg + 1)), msg + ': maxPossibleKg + 1 nicht');
          }
        });
      });
    })))));
  });
  ['possible', 'limit', 'none', 'wet-unknown'].forEach((s) => assert.ok(seen[s] > 0, 'Zustand ' + s + ' kommt vor: ' + JSON.stringify(seen)));
});

test('«Start möglich bis …» direkt (_takeoffLimitLinear): lowest, unknown mit Schwelle, wet-unknown, Suche nur bis zur leichtesten Tabelle', () => {
  const P = (ok, ex, wet) => (ok ? { ok: true, exceeds: { groundRoll: false, overObstacle: ex }, wetFactorMissing: !!wet } : { ok: false, exceeds: null, wetFactorMissing: false });
  const calls = [];
  // möglich ab 637 kg abwärts (länger als verfügbar darüber)
  let L = core._takeoffLimitLinear(P(true, true), 650, 650, 550, (kg) => { calls.push(kg); return P(true, kg > 637); });
  assert.deepEqual([L.state, L.maxKg, L.maxPossibleKg], ['limit', 637, 637]);
  assert.ok(Math.min(...calls) >= 550, 'nie unter der leichtesten Tabelle gesucht');
  // nicht über der leichtesten Tabelle: lowest
  L = core._takeoffLimitLinear(P(true, true), 550, 650, 550, () => P(true, true));
  assert.equal(L.state, 'lowest');
  // ab 590 kg abwärts kein Wert (Windgutschrift über die Hälfte), darüber zu lang: unknown mit Schwelle
  L = core._takeoffLimitLinear(P(true, true), 640, 650, 550, (kg) => (kg <= 590 ? P(false) : P(true, true)));
  assert.deepEqual([L.state, L.noValueFromKg, L.maxKg], ['unknown', 590, null]);
  // Grenze zu «lowest» genau: 1 kg über der leichtesten Tabelle wird gesucht (und dort gefunden), auf ihr nicht
  L = core._takeoffLimitLinear(P(true, true), 551, 650, 550, () => P(true, false));
  assert.deepEqual([L.state, L.maxKg], ['limit', 550]);
  L = core._takeoffLimitLinear(P(true, true), 550.5, 650, 550, () => P(true, false));
  assert.deepEqual([L.state, L.maxKg], ['limit', 550]);
  // nass ohne Nässewert des AFM: kein «möglich bis»
  L = core._takeoffLimitLinear(P(true, true, true), 640, 650, 550, (kg) => P(true, kg > 600, true));
  assert.deepEqual([L.state, L.maxKg, L.maxPossibleKg], ['wet-unknown', null, null]);
  // ohne Wert mit dem Gewicht der Rechnung: keine Aussage
  L = core._takeoffLimitLinear(P(false), 640, 650, 550, () => P(true, false));
  assert.equal(L.state, 'no-value');
  // auch mit der leichtesten Tabelle zu lang: none
  L = core._takeoffLimitLinear(P(true, true), 640, 650, 550, () => P(true, true));
  assert.deepEqual([L.state, L.lightestKg], ['none', 550]);
});

test('Durchlauf (linear): ganze Rechenkette steigt mit Temperatur, Druckhöhe und Gewicht; nass nie kürzer als trocken', () => {
  // Meter je Piste und Phase; nicht gerechnete Piste [0, 0], kein Wert [∞, ∞]
  function allM(res) {
    const out = [];
    ['06', '24'].forEach((id) => core.PHASES.forEach((ph) => {
      const r = res.ok ? rwy(res, id) : null;
      const p = r && r.computed ? r[ph] : null;
      out.push(p && p.ok ? meters(p) : (r && !r.computed ? [0, 0] : [Infinity, Infinity]));
    }));
    return out;
  }
  const notShorter = (cur, prev) => cur.every((pair, k) => pair[0] >= prev[k][0] && pair[1] >= prev[k][1]);
  let n = 0;
  [null, 242].forEach((d) => [0, 9].forEach((w) => [false, true].forEach((wet) => [undefined, 625].forEach((kg) => {
    for (const q of [990, 1013.25, 1035]) {
      let prev = null;
      for (let t = -35; t <= 52; t += 1.5) {
        const cur = allM(core.compute(P2008, AF, wx(t, q, d, w, wet, kg)));
        if (prev) assert.ok(notShorter(cur, prev), 'Temperatur ' + t + ' ' + JSON.stringify([q, d, w, wet, kg]));
        prev = cur;
        n++;
      }
    }
    for (const t of [-5, 12, 29]) {
      let prev = null;
      for (let q = 1060; q >= 950; q -= 1.5) {             // fallendes QNH = steigende Druckhöhe
        const cur = allM(core.compute(P2008, AF, wx(t, q, d, w, wet, kg)));
        if (prev) assert.ok(notShorter(cur, prev), 'QNH ' + q + ' ' + JSON.stringify([t, d, w, wet, kg]));
        prev = cur;
        n++;
      }
    }
    if (wet) {
      const a = allM(core.compute(P2008, AF, wx(15, 1018, d, w, false, kg))), b = allM(core.compute(P2008, AF, wx(15, 1018, d, w, true, kg)));
      assert.ok(notShorter(b, a), 'nass');
    }
  }))));
  // im Gewicht auf ganze kg (Wind bis 6 kt: die Windgutschrift bleibt unter der Hälfte)
  [62, 242].forEach((d) => [0, 6].forEach((w) => [false, true].forEach((wet) => {
    let prev = null;
    for (let kg = 325; kg <= 650; kg += 1) {
      const cur = allM(core.compute(P2008, AF, wx(15, 1005, d, w, wet, kg)));
      if (prev) assert.ok(notShorter(cur, prev), 'Gewicht ' + kg + ' ' + JSON.stringify([d, w, wet]));
      prev = cur;
      n++;
    }
  })));
  assert.ok(n > 7000, n + ' Rechnungen');
});
