// Cessna 172S (D-ELSH), perf/aircraft/c172s.json, Stand 05.12.2026 (Plan Cessna 172S, Abschnitte 3 und 5):
// 1. Tabellen Zelle für Zelle gegen die Abschrift der deutschen Ausgabe (tests/fixtures/c172s_de.json, wie gedruckt);
//    anders nur genau die vier Druckfehler aus afmDeviations, dort der Wert des englischen Originals
//    (tests/fixtures/c172s_en.json, ft) × 0,305, auf ganze m aufgerundet (so rechnet die deutsche Ausgabe).
// 2. Alle 360 Werte gegen das englische Original: genau ft × 0,305 aufgerundet, ausser genau den vier zu langen, die
//    wie gedruckt bleiben (Befund des Prüfers vom 05.12.2026: 352 der 360 gedruckten Zellen sind genau ceil(ft × 0,305),
//    die übrigen 8 sind die Druckfehler; mit 0,3048 stimmen nur 237).
// 3. Mit den gedruckten Werten lehnt der Kern die Daten ab (Landetabelle nicht monoton).
// 4. Struktur wörtlich (Gewichte, Achsen, Ablesung, Korrekturen, Abweichungen, Kennzeichen).
// 5. Handrechnungen A–K mit exakten Brüchen (tests/helpers/bruch.js; eigene Ablesung aus den Abschriften, ohne
//    perf/perf.js; Druckhöhe und Gegenwind aus tests/helpers/p2008-hand.js), Rechnung im Kommentar.
// 6. Durchlauf an EDTR: nie NaN, monoton in Temperatur, QNH und Gewicht; Landung ohne Wind über 15 m immer länger als die
//    LDA (405 m), Rollstrecke nie; über 40 °C und über 8.000 ft Druckhöhe kein Wert.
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
const clone = (o) => JSON.parse(JSON.stringify(o));

const AC = readJson('perf/aircraft/c172s.json');
const AF = readJson('perf/airfields/edtr.json');
const INDEX = readJson('perf/aircraft/index.json');
const DE = readJson('tests/fixtures/c172s_de.json');
const EN = readJson('tests/fixtures/c172s_en.json');

const PA = [0, 1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000];
const TC = [0, 10, 20, 30, 40];
const OUT = ['groundRoll', 'overObstacle'];

// Die vier Tabellen: Phase, Gewicht, Schlüssel der Abschriften, Zellen der Datei
const TABLES = [
  { ph: 'takeoff', kg: 1158, key: 'start_1158', cells: AC.charts.takeoff.table.cells },
  { ph: 'takeoff', kg: 1090, key: 'start_1090', cells: AC.charts.takeoff.lowerWeights[0].table.cells },
  { ph: 'takeoff', kg: 999, key: 'start_999', cells: AC.charts.takeoff.lowerWeights[1].table.cells },
  { ph: 'landing', kg: 1158, key: 'landung_1158', cells: AC.charts.landing.table.cells }
];

// Druckfehler der deutschen Ausgabe (Entscheid des Benutzers «vorsichtig korrigieren»): zu kurz gedruckt, ersetzt durch das
// Original. [Phase, kg, Druckhöhe ft, °C, Ausgabe, gedruckt m, Original ft]
const FIX = [
  ['takeoff', 999, 0, 20, 'overObstacle', 348, 1205],
  ['landing', 1158, 5000, 20, 'groundRoll', 206, 705],
  ['landing', 1158, 6000, 20, 'groundRoll', 216, 730],
  ['landing', 1158, 7000, 20, 'groundRoll', 223, 760]
];
// Länger gedruckt als das Original × 0,305 (bleiben wie gedruckt, zur sicheren Seite): [Phase, kg, ft, °C, Ausgabe,
// Überschuss in 1/1000 m]
const LONG = [
  ['takeoff', 1158, 5000, 0, 'groundRoll', 20725],     // 434 m gegen 1355 ft × 0,305 = 413,275 m: +20,725 m
  ['takeoff', 1158, 6000, 40, 'groundRoll', 1950],     // 615 m gegen 2010 ft × 0,305 = 613,05 m: +1,95 m (aufgerundet 614)
  ['landing', 1158, 4000, 30, 'overObstacle', 10825],  // 479 m gegen 1535 ft × 0,305 = 468,175 m: +10,825 m
  ['landing', 1158, 5000, 20, 'overObstacle', 10825]   // 479 m gegen 1535 ft × 0,305 = 468,175 m: +10,825 m
];
// ft × 0,305, auf ganze m aufgerundet, wie die deutsche Ausgabe (exakt: ft · 305 / 1000)
const upM = (ft) => Q.frac(ft * 305, 1000).ceil();
// dasselbe ganzzahlig
const upMInt = (ft) => Math.floor((ft * 305 + 999) / 1000);
const at = (list, ph, kg, pa, t, out) => list.find((x) => x[0] === ph && x[1] === kg && x[2] === pa && x[3] === t && x[4] === out);

/* ── 1. Daten gegen die Abschrift ───────────────────────────── */

test('C172S Daten gegen die Abschrift: jede Zelle wie gedruckt, ausser genau den vier Druckfehlern (dort das Original, aufgerundet)', () => {
  assert.deepEqual([DE.achsen.druckhoehe_ft, DE.achsen.temperatur_c, EN.achsen.druckhoehe_ft, EN.achsen.temperatur_c], [PA, TC, PA, TC]);
  const devs = AC.afmDeviations;
  const seen = new Set();
  let same = 0;
  TABLES.forEach((tb) => {
    const de = DE[tb.key].zellen, en = EN[tb.key].zellen;
    assert.equal(tb.cells.length, PA.length, tb.key);
    PA.forEach((pa, i) => {
      assert.equal(tb.cells[i].length, TC.length, tb.key + ' ' + pa);
      TC.forEach((t, j) => OUT.forEach((out, o) => {
        const where = tb.key + ' ' + pa + ' ft / ' + t + ' °C ' + out;
        const data = tb.cells[i][j][o], printed = de[i][j][o], ft = en[i][j][o];
        const dv = devs.filter((d) => d.phase === tb.ph && d.massKg === tb.kg && d.pressureAltitudeFt === pa && d.temperatureC === t && d.output === out);
        const fx = at(FIX, tb.ph, tb.kg, pa, t, out);
        assert.equal(dv.length, fx ? 1 : 0, where + ': Eintrag in afmDeviations');
        if (!fx) {
          assert.equal(data, printed, where);
          same++;
          return;
        }
        const d = dv[0];
        seen.add(devs.indexOf(d));
        assert.deepEqual([d.printed, d.originalFt, d.unit], [fx[5], fx[6], 'm'], where);
        assert.equal(printed, d.printed, where + ': Abschrift wie gedruckt');
        assert.equal(ft, d.originalFt, where + ': Original');
        assert.equal(d.used, upM(d.originalFt), where + ': gerechnet = Original × 0,305, aufgerundet');
        assert.equal(d.used, upMInt(d.originalFt), where);
        assert.equal(d.used, Math.ceil(d.originalFt * 305 / 1000), where);
        assert.equal(data, d.used, where + ': Datei = used');
        assert.ok(d.used > d.printed, where + ': nur zu kurze Werte ersetzt');
      }));
    });
  });
  assert.equal(same, 360 - 4);
  assert.deepEqual([...seen].sort(), [0, 1, 2, 3], 'jeder Eintrag trifft genau eine Zelle');
  assert.equal(devs.length, 4);
  // die Seitenangaben der Abschrift passen zu den Fundstellen der Daten
  assert.deepEqual([DE.start_1158.seite, DE.start_1090.seite, DE.start_999.seite, DE.landung_1158.seite],
    [AC.charts.takeoff.ref.page, AC.charts.takeoff.lowerWeights[0].ref.page, AC.charts.takeoff.lowerWeights[1].ref.page, AC.charts.landing.ref.page]);
  devs.forEach((d) => assert.equal(d.page, d.phase === 'landing' ? '5-23' : DE['start_' + d.massKg].seite, 'Seite'));
});

/* ── 2. Daten gegen das englische Original ──────────────────── */

test('C172S Daten gegen das englische Original: alle 360 Werte genau ft × 0,305 aufgerundet, ausser genau den vier zu langen', () => {
  let n = 0, long = 0;
  TABLES.forEach((tb) => {
    const en = EN[tb.key].zellen;
    PA.forEach((pa, i) => TC.forEach((t, j) => OUT.forEach((out, o) => {
      const v = tb.cells[i][j][o], ft = en[i][j][o];
      // ganzzahlig: Abstand in 1/1000 m zu ft × 0,305
      const diff = v * 1000 - ft * 305;
      const lg = at(LONG, tb.ph, tb.kg, pa, t, out);
      if (lg) {
        assert.equal(diff, lg[5], tb.key + ' ' + pa + '/' + t + ' ' + out + ': Überschuss');
        assert.ok(v > upMInt(ft), 'länger als aufgerundet');
        long++;
      } else {
        assert.ok(diff >= 0 && diff < 1000, tb.key + ' ' + pa + ' ft / ' + t + ' °C ' + out + ': ' + v + ' m gegen ' + ft + ' ft');
        assert.equal(v, upMInt(ft), tb.key + ' ' + pa + ' ft / ' + t + ' °C ' + out + ': genau ft × 0,305 aufgerundet');
      }
      n++;
    })));
  });
  assert.deepEqual([n, long], [360, 4]);
  // die Pfund der Tabellen im Original passen zu den umgerechneten der Daten (höchstens 3 lb Rundung des AFM)
  assert.deepEqual([EN.start_1158.lb, EN.start_1090.lb, EN.start_999.lb, EN.landung_1158.lb], [2550, 2400, 2200, 2550]);
  assert.ok(Math.abs(AC.mass.lb - EN.start_1158.lb) <= 3 && Math.abs(AC.charts.takeoff.lowerWeights[0].mass.lb - EN.start_1090.lb) <= 3 &&
    Math.abs(AC.charts.takeoff.lowerWeights[1].mass.lb - EN.start_999.lb) <= 3);
});

/* ── 3. Mutation: wie gedruckt ──────────────────────────────── */

test('C172S wie gedruckt (vier Druckfehler zurück): der Kern lehnt die Daten ab, «charts.landing.table.cells nicht monoton»', () => {
  const printed = clone(AC);
  FIX.forEach(([ph, kg, pa, t, out, pr]) => {
    const tb = ph === 'landing' ? printed.charts.landing.table : (kg === 1158 ? printed.charts.takeoff.table : printed.charts.takeoff.lowerWeights.find((e) => e.mass.kg === kg).table);
    tb.cells[PA.indexOf(pa)][TC.indexOf(t)][OUT.indexOf(out)] = pr;
  });
  const v = core.validateAircraft(printed);
  assert.equal(v.ok, false);
  assert.ok(v.errors.includes('charts.landing.table.cells nicht monoton'), v.errors.join(' | '));
  // nur der Start-Druckfehler (348 m) wäre monoton, aber zu kurz: die Daten rechnen mit 368 m
  const startOnly = clone(AC);
  startOnly.charts.takeoff.lowerWeights[1].table.cells[0][2][1] = 348;
  assert.deepEqual(core.validateAircraft(startOnly), { ok: true, errors: [] });
  assert.deepEqual(core.validateAircraft(AC), { ok: true, errors: [] });
});

/* ── 4. Struktur ────────────────────────────────────────────── */

test('C172S Struktur wörtlich: Schema 2, Gewichte 1.158/1.090/999 kg, Achsen, Ablesung, Korrekturen, Abweichungen, D-ELSH', () => {
  assert.deepEqual(core.validateAircraft(AC), { ok: true, errors: [] });
  assert.deepEqual([AC.schema, AC.id, AC.label, AC.mass, AC.massLanding], [2, 'c172s', 'Cessna 172S', { kg: 1158, lb: 2553 }, undefined]);
  assert.deepEqual(AC.charts.takeoff.lowerWeights.map((e) => [e.mass, e.ref]), [
    [{ kg: 1090, lb: 2403 }, { figure: 'Abb. 5-5 (2 Blatt von 3)', page: '5-15' }],
    [{ kg: 999, lb: 2202 }, { figure: 'Abb. 5-5 (3 Blatt von 3)', page: '5-16' }]
  ]);
  // kg und lb einer Tabelle höchstens 1 kg auseinander (Vorgabe des Kerns)
  [AC.mass].concat(AC.charts.takeoff.lowerWeights.map((e) => e.mass)).forEach((m) => assert.ok(Math.abs(m.lb * core.LB_KG - m.kg) <= 1, JSON.stringify(m)));
  assert.deepEqual([AC.charts.takeoff.ref, AC.charts.landing.ref],
    [{ figure: 'Abb. 5-5 (1 Blatt von 3)', page: '5-14' }, { figure: 'Abb. 5-11', page: '5-23' }]);
  const axes = [
    { quantity: 'pressureAltitude', unit: 'ft', values: PA, read: 'linear', below: 'lowest', above: 'none' },
    { quantity: 'temperature', unit: 'degC', values: TC, read: 'linear', below: 'lowest', above: 'none' }
  ];
  const outputs = [{ id: 'groundRoll', unit: 'm' }, { id: 'overObstacle', unit: 'm' }];
  [AC.charts.takeoff.table].concat(AC.charts.takeoff.lowerWeights.map((e) => e.table), [AC.charts.landing.table]).forEach((t, i) => {
    assert.deepEqual([t.type, t.axes, t.outputs, t.obstacle], ['grid', axes, outputs, { value: 50, unit: 'ft' }], 'Tabelle ' + i);
  });
  assert.deepEqual([AC.charts.takeoff.massRead, AC.charts.landing.massRead, AC.charts.landing.lowerWeights], ['linear', undefined, undefined]);
  assert.deepEqual([core.takeoffTables(AC).map((t) => t.kg), core.landingTables(AC).map((t) => t.kg)], [[1158, 1090, 999], [1158]]);
  [['takeoff', 15], ['landing', 45]].forEach(([ph, pct]) => {
    const ch = AC.charts[ph];
    assert.equal(ch.source, 'afm');
    assert.deepEqual(ch.base, { surface: 'paved', surfaceCondition: 'dry' }, ph);
    assert.deepEqual(ch.corrections, [
      { kind: 'headwind', type: 'percentPer', percent: -10, per: 9, unit: 'kt' },
      { kind: 'surface', type: 'addPercentOf', surface: 'grass', surfaceCondition: 'dry', percent: pct, of: 'groundRoll' }
    ], ph);
  });
  // keine Nässeregel (das AFM nennt für nasses Gras keinen Wert), kein Rückenwind
  assert.equal(AC.wetNoteDe, undefined);
  ['takeoff', 'landing'].forEach((ph) => assert.ok(!AC.charts[ph].corrections.some((c) => c.when === 'wet' || c.kind === 'factor'), ph));
  assert.deepEqual(AC.afmDeviations, [
    { phase: 'takeoff', massKg: 999, pressureAltitudeFt: 0, temperatureC: 20, output: 'overObstacle', printed: 348, used: 368, unit: 'm', page: '5-16', source: 'pohEn', originalFt: 1205 },
    { phase: 'landing', massKg: 1158, pressureAltitudeFt: 5000, temperatureC: 20, output: 'groundRoll', printed: 206, used: 216, unit: 'm', page: '5-23', source: 'pohEn', originalFt: 705 },
    { phase: 'landing', massKg: 1158, pressureAltitudeFt: 6000, temperatureC: 20, output: 'groundRoll', printed: 216, used: 223, unit: 'm', page: '5-23', source: 'pohEn', originalFt: 730 },
    { phase: 'landing', massKg: 1158, pressureAltitudeFt: 7000, temperatureC: 20, output: 'groundRoll', printed: 223, used: 232, unit: 'm', page: '5-23', source: 'pohEn', originalFt: 760 }
  ]);
  assert.deepEqual(Object.keys(AC.sources), ['afm', 'pohEn']);
  assert.deepEqual([AC.sources.afm.labelDe, AC.sources.pohEn.labelDe], ['AFM', 'englisches Original']);
  assert.equal(AC.sourceNoteDe, 'Handbuch der baugleichen D-EKSK (deutsche Ausgabe). Massgebend ist das Handbuch der D-ELSH.');
  // Liste: Kennzeichen D-ELSH, Standard bleibt der P2008
  assert.deepEqual(INDEX.aircraft.find((e) => e.id === 'c172s'), { id: 'c172s', label: 'Cessna 172S', registrations: ['D-ELSH'], file: 'c172s.json' });
  assert.equal(INDEX.default, 'p2008');
  // keine Dateipfade und kein ß in den Daten
  const raw = fs.readFileSync(path.join(ROOT, 'perf', 'aircraft', 'c172s.json'), 'utf8');
  ['.pdf', ':\\', ':/', 'Users', 'ß'].forEach((w) => assert.ok(!raw.includes(w), 'enthält ' + w));
});

/* ── 5. Handrechnungen ──────────────────────────────────────── */

// Abschrift wie gedruckt, die vier Druckfehler durch das Original ersetzt (unabhängig von c172s.json)
function handCells(key, ph, kg) {
  const c = clone(DE[key].zellen);
  FIX.forEach(([p, k, pa, t, out, , ft]) => {
    if (p === ph && k === kg) c[PA.indexOf(pa)][TC.indexOf(t)][OUT.indexOf(out)] = upM(ft);
  });
  return c;
}
const HT = { 1158: handCells('start_1158', 'takeoff', 1158), 1090: handCells('start_1090', 'takeoff', 1090), 999: handCells('start_999', 'takeoff', 999) };
const HL = handCells('landung_1158', 'landing', 1158);
const TO_KG = [1158, 1090, 999];
const GRASS = { takeoff: 15, landing: 45 };     // % der Rollstrecke (AFM-Anmerkungen S. 5-14 und 5-23)

const lerp = (a, b, w) => Q.of(a).add(Q.of(b).sub(a).mul(w));
// Bilinear in Druckhöhe (Zeilen) und Temperatur (Spalten); unter dem kleinsten Wert dieser, darüber null
function bilinear(cells, paFt, tempC) {
  const p = H.axisPos(PA, paFt), t = H.axisPos(TC, tempC);
  if (!p || !t) return null;
  return [0, 1].map((o) => lerp(lerp(cells[p.i][t.i][o], cells[p.i][t.j][o], t.w), lerp(cells[p.j][t.i][o], cells[p.j][t.j][o], t.w), p.w));
}
// Starttabelle für ein Gewicht: auf einer Tabelle deren Wert, dazwischen linear, unter 999 kg die Tabelle 999 kg
function takeoffTable(paFt, tempC, massKg) {
  const kg = massKg === null ? 1158 : massKg;
  if (kg > 1158) throw new Error('über dem Höchstgewicht');
  if (kg <= 999) return bilinear(HT[999], paFt, tempC);
  for (let k = 0; k < 2; k++) {
    const hiKg = TO_KG[k], loKg = TO_KG[k + 1];
    if (kg === hiKg) return bilinear(HT[hiKg], paFt, tempC);
    if (kg > loKg) {
      const hi = bilinear(HT[hiKg], paFt, tempC), lo = bilinear(HT[loKg], paFt, tempC);
      if (!hi || !lo) return null;
      const w = Q.frac(kg - loKg, hiKg - loKg);
      return [0, 1].map((o) => lerp(lo[o], hi[o], w));
    }
  }
  return null;
}
// Phase ab dem Tabellenwert: Gegenwind −10 % je 9 kt (abgerundet auf ganze %), Gras + p % der Rollstrecke aus der Tabelle
// (vor dem Wind, wie der Kern), aufgerundet
function phase(ph, tab, kt, grass) {
  if (!tab) return { ok: false, reason: 'above-range' };
  if (kt > 40) return { ok: false, reason: 'headwind-limit' };
  const pct = Math.floor(10 * kt / 9);
  const afterWind = tab.map((x) => x.mul(100 - pct).div(100));
  const inc = grass ? tab[0].mul(GRASS[ph]).div(100) : Q.of(0);
  const final = afterWind.map((x) => x.add(inc));
  return { ok: true, table: tab, pct, afterWind, inc, final, m: final.map((x) => x.ceil()) };
}
// Ganze Rechnung je Piste wie der Rechner (limitState wie tests/helpers/p2008-hand.js, leichteste Tabelle 999 kg)
function handRun(input, af) {
  af = af || AF;
  const pa = H.pressureAltitude(input.qnhHpa, af.elevation.value);
  const t = Q.of(input.tempC);
  const massKg = input.massKg === undefined ? null : input.massKg;
  const out = { pa, runways: [] };
  af.runways.forEach((rw) => {
    const w = H.headwind(input.windKt, input.windDir === undefined ? null : input.windDir, rw.bearingTrue);
    const grass = rw.surface === 'grass';
    const tora = rw.takeoffAvailable.value;
    const r = { id: rw.id, computed: w.computed, kt: w.kt };
    if (w.computed) {
      r.takeoff = phase('takeoff', takeoffTable(pa.table, t, massKg), w.kt, grass);
      r.landing = phase('landing', bilinear(HL, pa.table, t), w.kt, grass);
      const possible = (p) => p.ok && p.m[0] <= tora && p.m[1] <= tora;
      r.possible = possible(r.takeoff);
      r.limitKg = null;
      const m = massKg === null ? 1158 : massKg;
      if (!r.takeoff.ok) r.limitState = 'no-value';
      else if (r.possible) r.limitState = 'possible';
      else if (!(m > 999)) r.limitState = 'lowest';
      else {
        r.limitState = 'none';
        for (let kg = Math.ceil(m) - 1; kg >= 999; kg--) {
          if (possible(phase('takeoff', takeoffTable(pa.table, t, kg), w.kt, grass))) {
            if (input.runwayWet === true) r.limitState = 'wet-unknown';
            else { r.limitState = 'limit'; r.limitKg = kg; }
            break;
          }
        }
      }
    }
    out.runways.push(r);
  });
  return out;
}

function closeQ(x, exact, msg) { assert.ok(Math.abs(x - exact.num()) <= 1e-9 * Math.max(1, Math.abs(exact.num())), (msg || '') + ' ' + x + ' ≠ ' + exact); }
const rwy = (r, id) => r.runways.find((x) => x.id === id);
// Kern rechnen und mit der Handrechnung vergleichen (Tabellenwert, Endwert, Meter, «möglich bis»); Ergebnis: beide
function both(input, af) {
  const inp = { tempC: input.tempC, qnhHpa: input.qnhHpa, windKt: input.windKt || 0, windDirTrue: input.windDir === undefined ? null : input.windDir,
    runwayWet: input.runwayWet === true };
  if (input.massKg !== undefined) inp.massKg = input.massKg;
  const r = core.compute(AC, af || AF, inp);
  assert.equal(r.ok, true, JSON.stringify(r.error));
  const h = handRun(Object.assign({ windKt: 0 }, input), af);
  assert.equal(r.pressureAltitudeTableFt + 0, h.pa.table + 0, 'Druckhöhe');   // + 0: −0 auf 0 ft gleich 0
  h.runways.forEach((x) => {
    const k = rwy(r, x.id);
    assert.equal(k.computed, x.computed, x.id);
    if (!x.computed) return;
    ['takeoff', 'landing'].forEach((ph) => {
      assert.equal(k[ph].ok, x[ph].ok, x.id + ' ' + ph);
      if (!x[ph].ok) return;
      OUT.forEach((o, n) => {
        closeQ(k[ph].table[o], x[ph].table[n], x.id + ' ' + ph + ' Tabelle');
        closeQ(k[ph].final[o], x[ph].final[n], x.id + ' ' + ph + ' Endwert');
      });
      assert.deepEqual([k[ph].m.groundRoll, k[ph].m.overObstacle], x[ph].m, x.id + ' ' + ph);
    });
    assert.equal(k.takeoffLimit.state, x.limitState, x.id + ' möglich');
    if (x.limitState === 'limit') assert.equal(k.takeoffLimit.maxKg, x.limitKg, x.id + ' möglich bis');
  });
  return { r, h };
}
const dec = (arr) => arr.map((x) => x.dec());
// Testplatz: EDTR mit anderer Höhe und Hartbelag (die Tabellen gelten für Asphalt: kein Zuschlag)
function paved(elevFt) {
  const af = clone(AF);
  af.elevation.value = elevFt;
  af.runways.forEach((r) => { r.surface = 'paved'; });
  assert.deepEqual(core.validateAirfield(af), { ok: true, errors: [] });
  return af;
}

test('Fall A: Flugplanungsbeispiel des Handbuchs (S. 5-4/5-8) – Hartbelag 2.000 ft, 30 °C, 1.158 kg: 392/668 m, mit 12 kt 342/582 m', () => {
  // A1 windstill: Zelle 2.000 ft / 30 °C – Start 392 | 668 (S. 5-14), Landung 199 | 444 (S. 5-23), wie im Handbuch
  let { h } = both({ qnhHpa: 1013.25, tempC: 30 }, paved(2000));
  assert.equal(h.pa.table, 2000);
  assert.deepEqual([rwy(h, '06').takeoff.m, rwy(h, '06').landing.m], [[392, 668], [199, 444]]);
  // A2 12 kt Gegenwind (aus 062° auf Piste 06): 10 % · 12/9 = 13,33 % → abgerundet 13 % (zur längeren Strecke)
  //   Start 392 · 0,87 = 341,04 | 668 · 0,87 = 581,16 → 342 / 582 m. Das Handbuch rechnet 392 − 51 = 341 m; der Rechner
  //   rundet immer auf ganze m auf (341,04 → 342).
  //   Landung 199 · 0,87 = 173,13 | 444 · 0,87 = 386,28 → 174 / 387 m
  ({ h } = both({ qnhHpa: 1013.25, tempC: 30, windKt: 12, windDir: 62 }, paved(2000)));
  const s = rwy(h, '06');
  assert.equal(rwy(h, '24').computed, false, 'Rückenwindpiste');
  assert.equal(s.takeoff.pct, 13);
  assert.deepEqual([dec(s.takeoff.final), s.takeoff.m, dec(s.landing.final), s.landing.m],
    [['341.04', '581.16'], [342, 582], ['173.13', '386.28'], [174, 387]]);
  assert.equal(DE.handbuchbeispiele[0].rolle, 392);
  assert.equal(DE.handbuchbeispiele[0].hindernis, 668);
  assert.deepEqual([DE.handbuchbeispiele[1].rolle, DE.handbuchbeispiele[1].hindernis], [199, 444]);
});

test('Fall B: Leistungsdaten (Hartbelag 0 ft, 15 °C) – Start 294/499 m, Landung 176/408 m', () => {
  // 15 °C zwischen 10 und 20 °C (1/2): Start 0 ft (283 + 304)/2 = 293,5 | (481 + 516)/2 = 498,5 → 294 / 499 m
  //   Landung (173 + 179)/2 = 176 | (403 + 412)/2 = 407,5 → 176 / 408 m. Leistungsdaten S. iv nennen 293/497 und
  //   175/407 m (Standardtag, eigene Rundung des Handbuchs); der Rechner rundet auf.
  const { h } = both({ qnhHpa: 1013.25, tempC: 15 }, paved(0));
  const s = rwy(h, '24');
  assert.deepEqual([dec(s.takeoff.table), s.takeoff.m, dec(s.landing.table), s.landing.m], [['293.5', '498.5'], [294, 499], ['176', '407.5'], [176, 408]]);
});

test('Fall C: EDTR, QNH 1013 (932 ft), 15 °C, windstill, 1.158 kg – Start 367/590 m (nicht möglich, bis 1.088 bzw. 1.145 kg), Landung 264/499 m', () => {
  // Druckhöhe 925 ft + 6,83 ft = 931,83 → 932 ft (932/1000 zwischen 0 und 1.000 ft); 15 °C: 1/2 zwischen 10 und 20 °C.
  // Start 1.158 kg: 0 ft 293,5 | 498,5; 1.000 ft (309 + 333)/2 = 321 | (525 + 565)/2 = 545
  //   932 ft: 293,5 + 0,932 · 27,5 = 319,13 | 498,5 + 0,932 · 46,5 = 541,838
  //   Gras +15 % der Rollstrecke: 0,15 · 319,13 = 47,8695 → 366,9995 | 589,7075 → 367 / 590 m
  // Landung: 0 ft 176 | 407,5; 1.000 ft (179 + 185)/2 = 182 | (412 + 423)/2 = 417,5
  //   932 ft: 176 + 0,932 · 6 = 181,592 | 407,5 + 0,932 · 10 = 416,82
  //   Gras +45 %: 0,45 · 181,592 = 81,7164 → 263,3084 | 498,5364 → 264 / 499 m
  const { r, h } = both({ qnhHpa: 1013, tempC: 15 });
  assert.equal(h.pa.table, 932);
  ['06', '24'].forEach((id) => {
    const s = rwy(h, id);
    assert.deepEqual([dec(s.takeoff.table), dec(s.takeoff.inc ? [s.takeoff.inc] : []), dec(s.takeoff.final), s.takeoff.m],
      [['319.13', '541.838'], ['47.8695'], ['366.9995', '589.7075'], [367, 590]], id);
    assert.deepEqual([dec(s.landing.table), s.landing.inc.dec(), dec(s.landing.final), s.landing.m],
      [['181.592', '416.82'], '81.7164', ['263.3084', '498.5364'], [264, 499]], id);
    // verglichen mit TORA (510 / 575 m) und LDA (405 m): über 15 m zu lang, Rollstrecke nicht
    const k = rwy(r, id);
    assert.deepEqual([k.takeoff.exceeds, k.landing.exceeds], [{ groundRoll: false, overObstacle: true }, { groundRoll: false, overObstacle: true }], id);
  });
  // C′ möglich bis: Piste 06 (TORA 510 m) bis 1.088 kg, Piste 24 (TORA 575 m) bis 1.145 kg
  assert.deepEqual([rwy(h, '06').limitKg, rwy(h, '24').limitKg], [1088, 1145]);
  assert.deepEqual([rwy(r, '06').takeoffLimit.maxKg, rwy(r, '24').takeoffLimit.maxKg], [1088, 1145]);
  // Grenzgewichte über 15 m: 1.088 kg ≈ 509,63 (510) und 1.089 kg ≈ 510,63 (511); 1.145 kg ≈ 574,78 (575) und
  // 1.146 kg ≈ 575,93 (576)
  const over = (kg) => phase('takeoff', takeoffTable(932, Q.of(15), kg), 0, true).final[1];
  assert.deepEqual([1088, 1089, 1145, 1146].map((kg) => [Math.round(over(kg).num() * 100) / 100, over(kg).ceil()]),
    [[509.63, 510], [510.63, 511], [574.78, 575], [575.93, 576]]);
});

test('Fall D: 1.050 kg, sonst wie C – Start 292/472 m auf beiden Pisten möglich, Landung 264/499 m', () => {
  // 1.090 kg, 932 ft / 15 °C: 0 ft (244 + 263)/2 = 253,5 | (418 + 449)/2 = 433,5; 1.000 ft (267 + 287)/2 = 277 | 473
  //   → 253,5 + 0,932 · 23,5 = 275,402 | 433,5 + 0,932 · 39,5 = 470,314
  // 999 kg: 0 ft (200 + 216)/2 = 208 | (345 + 368)/2 = 356,5 (368: korrigierte Zelle); 1.000 ft 227,5 | 389
  //   → 208 + 0,932 · 19,5 = 226,174 | 356,5 + 0,932 · 32,5 = 386,79
  // 1.050 kg: 51/91 zwischen 999 und 1.090 kg → ≈253,76332 | ≈433,60015; Gras +≈38,064498 → ≈291,828 | ≈471,665 → 292 / 472
  const { r, h } = both({ qnhHpa: 1013, tempC: 15, massKg: 1050 });
  const t1090 = bilinear(HT[1090], 932, Q.of(15)), t999 = bilinear(HT[999], 932, Q.of(15));
  assert.deepEqual([dec(t1090), dec(t999)], [['275.402', '470.314'], ['226.174', '386.79']]);
  const s = rwy(h, '06');
  const r5 = (x, n) => Math.round(x.num() * 10 ** n) / 10 ** n;
  assert.deepEqual([r5(s.takeoff.table[0], 5), r5(s.takeoff.table[1], 5), r5(s.takeoff.inc, 6), r5(s.takeoff.final[0], 3), r5(s.takeoff.final[1], 3)],
    [253.76332, 433.60015, 38.064498, 291.828, 471.665]);
  assert.ok(s.takeoff.table[0].eq(Q.of('226.174').add(Q.of('275.402').sub('226.174').mul(Q.frac(51, 91)))));
  ['06', '24'].forEach((id) => {
    assert.deepEqual([rwy(h, id).takeoff.m, rwy(h, id).landing.m, rwy(h, id).limitState], [[292, 472], [264, 499], 'possible'], id);
    assert.equal(rwy(r, id).takeoffLimit.state, 'possible', id);
    assert.deepEqual(rwy(r, id).takeoff.exceeds, { groundRoll: false, overObstacle: false }, id);
  });
});

test('Fall E: 950 kg (unter 999 kg) – gleich 999 kg: Start 261/421 m, Tabelle 999 kg', () => {
  // 999 kg (Fall D): 226,174 | 386,79; Gras +0,15 · 226,174 = 33,9261 → 260,1001 | 420,7161 → 261 / 421 m
  const { r, h } = both({ qnhHpa: 1013, tempC: 15, massKg: 950 });
  assert.deepEqual([dec(rwy(h, '24').takeoff.final), rwy(h, '24').takeoff.m], [['260.1001', '420.7161'], [261, 421]]);
  assert.deepEqual([r.mass.belowLowest, r.mass.tableKg, r.mass.interpolated], [true, 999, false]);
});

test('Fall F: QNH 1013,25 (925 ft), 15 °C, 240°/10 kt, 1.158 kg – nur Piste 24 (9 kt): Start 335/536 m, Landung 246/457 m', () => {
  // Piste 24 (242°): 10 · cos 2° = 9,99 kt → 9 kt → −10 %. 925 ft: Start 293,5 + 0,925 · 27,5 = 318,9375 | 498,5 + 0,925 ·
  // 46,5 = 541,5125; × 0,9 = 287,04375 | 487,36125; Gras +0,15 · 318,9375 = 47,840625 (aus der Rollstrecke ohne Wind)
  //   → 334,884375 | 535,201875 → 335 / 536 m (möglich, TORA 575 m)
  // Landung 176 + 0,925 · 6 = 181,55 | 407,5 + 0,925 · 10 = 416,75; × 0,9 = 163,395 | 375,075; +0,45 · 181,55 = 81,6975
  //   → 245,0925 | 456,7725 → 246 / 457 m
  const { r, h } = both({ qnhHpa: 1013.25, tempC: 15, windKt: 10, windDir: 240 });
  assert.equal(rwy(h, '06').computed, false, 'Piste 06 nicht gerechnet');
  const s = rwy(h, '24');
  assert.deepEqual([s.kt, dec(s.takeoff.table), dec(s.takeoff.afterWind), s.takeoff.inc.dec(), dec(s.takeoff.final), s.takeoff.m],
    [9, ['318.9375', '541.5125'], ['287.04375', '487.36125'], '47.840625', ['334.884375', '535.201875'], [335, 536]]);
  assert.deepEqual([dec(s.landing.table), dec(s.landing.afterWind), s.landing.inc.dec(), dec(s.landing.final), s.landing.m],
    [['181.55', '416.75'], ['163.395', '375.075'], '81.6975', ['245.0925', '456.7725'], [246, 457]]);
  assert.equal(rwy(r, '24').takeoffLimit.state, 'possible');
  // F′ Kippfall ohne Wind: 318,9375 · 1,15 = 366,778125 | 541,5125 + 47,840625 = 589,353125 → 367 / 590 m, nur bis 1.145 kg
  const calm = both({ qnhHpa: 1013.25, tempC: 15 }).h;
  assert.deepEqual([dec(rwy(calm, '24').takeoff.final), rwy(calm, '24').takeoff.m, rwy(calm, '24').limitKg],
    [['366.778125', '589.353125'], [367, 590], 1145]);
  // F″ 1.050 kg mit Wind: ≈253,6111 | ≈433,3452; × 0,9 ≈228,25 | ≈390,0107; Gras +≈38,0417 → 267 / 429 m
  const f2 = rwy(both({ qnhHpa: 1013.25, tempC: 15, windKt: 10, windDir: 240, massKg: 1050 }).h, '24');
  const r4 = (x) => Math.round(x.num() * 1e4) / 1e4;
  assert.deepEqual([r4(f2.takeoff.table[0]), r4(f2.takeoff.table[1]), r4(f2.takeoff.afterWind[0]), r4(f2.takeoff.afterWind[1]), r4(f2.takeoff.inc), f2.takeoff.m],
    [253.6111, 433.3452, 228.25, 390.0107, 38.0417, [267, 429]]);
});

test('Fall G: korrigierte Zelle 999 kg, 0 ft / 20 °C – QNH 1050 (−64 ft → Zeile 0 ft), Start 249/401 m (gedruckt wäre 381 m), Landung 260/493 m', () => {
  // Druckhöhe 925 ft − 989,2 ft ≈ −64,23 → −64 ft: unter 0 ft gilt die Zeile 0 ft. 999 kg, 20 °C: 216 | 368 (gedruckt 348)
  //   Gras +0,15 · 216 = 32,4 → 248,4 | 400,4 → 249 / 401 m; mit dem gedruckten Wert 348 + 32,4 = 380,4 → 381 m
  // Landung 0 ft / 20 °C: 179 | 412; +0,45 · 179 = 80,55 → 259,55 | 492,55 → 260 / 493 m
  const { h } = both({ qnhHpa: 1050, tempC: 20, massKg: 999 });
  assert.equal(h.pa.table, -64);
  const s = rwy(h, '06');
  assert.deepEqual([dec(s.takeoff.table), dec(s.takeoff.final), s.takeoff.m, dec(s.landing.final), s.landing.m],
    [['216', '368'], ['248.4', '400.4'], [249, 401], ['259.55', '492.55'], [260, 493]]);
  assert.equal(Q.of(DE.start_999.zellen[0][2][1]).add(s.takeoff.inc).ceil(), 381);
});

test('Fall H: heiss – QNH 1000 (1.289 ft), 35 °C, 1.158 kg: Start 439/706 m (bis 1.008 bzw. 1.062 kg), Landung 286/531 m', () => {
  // 1.289 ft: 289/1000 zwischen 1.000 und 2.000 ft; 35 °C: 1/2 zwischen 30 und 40 °C.
  // Start: 1.000 ft (357 + 385)/2 = 371 | (607 + 652)/2 = 629,5; 2.000 ft (392 + 421)/2 = 406,5 | (668 + 719)/2 = 693,5
  //   → 371 + 0,289 · 35,5 = 381,2595 | 629,5 + 0,289 · 64 = 647,996; Gras +57,188925 → 438,448425 | 705,184925 → 439 / 706
  // Landung: 1.000 ft (191 + 199)/2 = 195 | (434 + 443)/2 = 438,5; 2.000 ft 202 | 449,5 → 197,023 | 441,679;
  //   +0,45 · 197,023 = 88,66035 → 285,68335 | 530,33935 → 286 / 531 m
  const { r, h } = both({ qnhHpa: 1000, tempC: 35 });
  assert.equal(h.pa.table, 1289);
  const s = rwy(h, '06');
  assert.deepEqual([dec(s.takeoff.table), s.takeoff.inc.dec(), dec(s.takeoff.final), s.takeoff.m],
    [['381.2595', '647.996'], '57.188925', ['438.448425', '705.184925'], [439, 706]]);
  assert.deepEqual([dec(s.landing.table), s.landing.inc.dec(), dec(s.landing.final), s.landing.m],
    [['197.023', '441.679'], '88.66035', ['285.68335', '530.33935'], [286, 531]]);
  assert.deepEqual([rwy(h, '06').limitKg, rwy(h, '24').limitKg, rwy(r, '06').takeoffLimit.maxKg, rwy(r, '24').takeoffLimit.maxKg], [1008, 1062, 1008, 1062]);
});

test('Fall I: korrigierte Landezellen – Hartbelag 5.000 / 6.000 / 7.000 ft, 20 °C: 216/479, 223/482, 232/496 m', () => {
  // Original 705, 730, 760 ft × 0,305 = 215,025 / 222,65 / 231,8 → 216 / 223 / 232 m (gedruckt 206 / 216 / 223 m); die
  // deutsche Ausgabe druckt 705 ft an drei anderen Stellen ebenfalls als 216 m (S. 5-16 MSL/20 °C, S. 5-23 6.000 ft/10 °C
  // und 7.000 ft/0 °C)
  [[5000, [216, 479]], [6000, [223, 482]], [7000, [232, 496]]].forEach(([elev, m]) => {
    const { h } = both({ qnhHpa: 1013.25, tempC: 20 }, paved(elev));
    assert.deepEqual([h.pa.table, rwy(h, '06').landing.m], [elev, m], elev + ' ft');
  });
});

test('Fall J und K: über 40 °C kein Wert (above-range, Temperatur, max 40); nass wie C, «möglich bis» offen (wet-unknown)', () => {
  const r = core.compute(AC, AF, { tempC: 41, qnhHpa: 1013, windKt: 0, windDirTrue: null, runwayWet: false });
  assert.equal(r.ok, false);
  assert.equal(r.error.code, 'above-range');
  assert.deepEqual(r.error.above.map((a) => [a.quantity, a.max]), [['temperature', 40]]);
  assert.ok(core.compute(AC, AF, { tempC: 40, qnhHpa: 1013, windKt: 0, windDirTrue: null, runwayWet: false }).ok, '40 °C rechnet');
  const { r: k } = both({ qnhHpa: 1013, tempC: 15, runwayWet: true });
  ['06', '24'].forEach((id) => {
    assert.deepEqual([rwy(k, id).takeoff.m.groundRoll, rwy(k, id).takeoff.m.overObstacle, rwy(k, id).landing.m.groundRoll, rwy(k, id).landing.m.overObstacle],
      [367, 590, 264, 499], id);
    assert.equal(rwy(k, id).takeoffLimit.state, 'wet-unknown', id);
  });
});

test('Fall L: unter 0 °C – EDTR, QNH 1013,25 (925 ft), −10 °C, windstill, 1.158 kg: gleich wie 0 °C, Start 328/528 m, Landung 251/480 m', () => {
  // unter der kleinsten Temperatur gilt die Spalte 0 °C. Start 1.158 kg: 0 ft 263 | 447, 1.000 ft 287 | 488
  //   925 ft: 263 + 0,925 · 24 = 285,2 | 447 + 0,925 · 41 = 484,925; Gras +0,15 · 285,2 = 42,78 → 327,98 | 527,705 → 328 / 528 m
  //   (Piste 06, TORA 510 m: nicht möglich; Piste 24, TORA 575 m: möglich)
  // Landung: 0 ft 167 | 394, 1.000 ft 173 | 403 → 167 + 0,925 · 6 = 172,55 | 394 + 0,925 · 9 = 402,325;
  //   Gras +0,45 · 172,55 = 77,6475 → 250,1975 | 479,9725 → 251 / 480 m
  const { r, h } = both({ qnhHpa: 1013.25, tempC: -10 });
  assert.equal(h.pa.table, 925);
  ['06', '24'].forEach((id) => {
    const s = rwy(h, id);
    assert.deepEqual([dec(s.takeoff.table), s.takeoff.inc.dec(), dec(s.takeoff.final), s.takeoff.m],
      [['285.2', '484.925'], '42.78', ['327.98', '527.705'], [328, 528]], id);
    assert.deepEqual([dec(s.landing.table), s.landing.inc.dec(), dec(s.landing.final), s.landing.m],
      [['172.55', '402.325'], '77.6475', ['250.1975', '479.9725'], [251, 480]], id);
  });
  assert.deepEqual([rwy(r, '06').takeoffLimit.state, rwy(r, '24').takeoffLimit.state], ['limit', 'possible']);
  // gleich wie 0 °C (Kern)
  const zero = core.compute(AC, AF, { tempC: 0, qnhHpa: 1013.25, windKt: 0, windDirTrue: null, runwayWet: false });
  ['06', '24'].forEach((id) => ['takeoff', 'landing'].forEach((ph) => assert.deepEqual(rwy(r, id)[ph].m, rwy(zero, id)[ph].m, id + ' ' + ph)));
});

/* ── 6. Durchlauf an EDTR ───────────────────────────────────── */

test('Durchlauf EDTR (C172S, windstill): nie NaN, monoton in Temperatur, QNH und Gewicht; Landung über 15 m immer > 405 m, Rollstrecke ≤ 405 m', () => {
  const TEMPS = [];
  for (let t = -30; t <= 40; t += 2.5) TEMPS.push(t);
  const QNHS = [];
  for (let q = 950; q <= 1050; q += 5) QNHS.push(q);
  const MASSES = [579, 700, 950, 999, 1000, 1050, 1089, 1090, 1091, 1120, 1157, 1158];
  const res = {};
  let n = 0;
  MASSES.forEach((kg) => QNHS.forEach((q) => TEMPS.forEach((t) => {
    const r = core.compute(AC, AF, { tempC: t, qnhHpa: q, windKt: 0, windDirTrue: null, runwayWet: false, massKg: kg });
    assert.equal(r.ok, true, [kg, q, t, JSON.stringify(r.error)].join(' '));
    const x = rwy(r, '24');
    const v = [x.takeoff.m.groundRoll, x.takeoff.m.overObstacle, x.landing.m.groundRoll, x.landing.m.overObstacle];
    v.forEach((y) => assert.ok(Number.isFinite(y) && y > 0, [kg, q, t].join(' ')));
    assert.deepEqual(rwy(r, '06').takeoff.m, x.takeoff.m, 'beide Pisten gleich gerechnet');
    assert.ok(x.landing.m.overObstacle > 405 && x.landing.m.groundRoll <= 405, [kg, q, t, v].join(' '));
    res[[kg, q, t]] = v;
    n++;
  })));
  assert.equal(n, MASSES.length * QNHS.length * TEMPS.length);
  const le = (a, b, msg) => a.forEach((x, i) => assert.ok(x <= b[i], msg + ': ' + a + ' > ' + b));
  MASSES.forEach((kg, mi) => QNHS.forEach((q, qi) => TEMPS.forEach((t, ti) => {
    const v = res[[kg, q, t]];
    if (ti > 0) le(res[[kg, q, TEMPS[ti - 1]]], v, 'Temperatur ' + [kg, q, t]);
    if (qi > 0) le(v, res[[kg, QNHS[qi - 1], t]], 'QNH ' + [kg, q, t]);
    if (mi > 0) le(res[[MASSES[mi - 1], q, t]], v, 'Gewicht ' + [kg, q, t]);
  })));
  // über 40 °C und über 8.000 ft Druckhöhe: kein Wert
  [40.1, 45].forEach((t) => {
    const r = core.compute(AC, AF, { tempC: t, qnhHpa: 1013, windKt: 0, windDirTrue: null, runwayWet: false });
    assert.equal(r.ok, false);
    assert.equal(r.error.code, 'above-range', String(t));
  });
  const high = core.compute(AC, paved(7900), { tempC: 0, qnhHpa: 1000, windKt: 0, windDirTrue: null, runwayWet: false });
  assert.equal(high.ok, false);
  assert.deepEqual([high.error.code, high.error.above.map((a) => a.quantity)], ['above-range', ['pressureAltitude']]);
});
