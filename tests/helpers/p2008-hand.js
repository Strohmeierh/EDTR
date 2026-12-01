// Unabhängige Handrechnung für den Tecnam P2008JC (D-ENNX) an EDTR, mit exakten Brüchen (kein eigener Test; node --test
// sucht nur *.test.js). Gelesen werden weder perf/perf.js noch die Datendateien:
// – Tabellen: Abschrift aus Supplement S9 «MTV-34 Propeller for aircraft with MTOW Increment at 650 kg», Section 5
//   (MT5-7 Start 650 kg, MT5-8 Start 600 kg, MT5-9 Start 550 kg, MT5-14 Landung 650 kg), Werte in m, je Zelle
//   [Rollstrecke, Strecke über 15 m]; Zeilen Druckhöhe S.L. bis 10.000 ft, Spalten −25, 0, 25, 50 °C (die Spalte ISA steht
//   in tests/fixtures/p2008_isa.json). Am Seitenbild abgelesen am 20.11.2026 (gleich der Textebene des PDF); für D-ENNX
//   gilt laut Benutzer vom 01.12.2026 dasselbe Supplement S9.
// – Regeln laut AFM-Text: Gegenwind −5 m (Start) bzw. −4 m (Landung) je kt auf beide Strecken, Rückenwind nicht
//   gerechnet; NOTE: Faktor 1,10 (Start) bzw. 1,67 (Landung) auf die Strecken; die Tabellen gelten für Gras.
// – Ablesung (Vorgabe des Rechners): Druckhöhe, Temperatur und Startgewicht linear zwischen den Tabellenwerten, unter
//   dem kleinsten Tabellenwert dieser, darüber kein Wert; die Landung immer mit 650 kg. Druckhöhe aus der
//   Standardatmosphäre (eigene Konstanten), auf ganze ft aufgerundet; Gegenwindkomponente des Mittelwinds auf ganze kt
//   abgerundet, Mittelwind unter 1 kt windstill, ohne Richtung bis 3 kt beide Pisten ohne Wind; über 40 kt Gegenwind
//   oder eine Windgutschrift über der Hälfte einer Strecke: kein Wert; Meter aufgerundet.
// – Platz EDTR laut DFS-Karten vom 13 NOV 2025 (Faktenblatt): 925 ft, Piste 06 rechtweisend 062°, TORA 510 m, LDA 405 m;
//   Piste 24 rechtweisend 242°, TORA 575 m, LDA 405 m; beide Gras.
'use strict';
const { Q } = require('./bruch.js');

const ELEV_FT = 925;
const RUNWAYS = [
  { id: '06', bearingTrue: 62, tora: 510, lda: 405 },
  { id: '24', bearingTrue: 242, tora: 575, lda: 405 }
];
const PA_FT = [0, 1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000, 10000];
const TEMP_C = [-25, 0, 25, 50];

// MT5-7, Start 650 kg
const TO650 = [
  [[149, 262], [187, 328], [231, 401], [280, 484]],
  [[162, 285], [204, 356], [252, 437], [306, 526]],
  [[177, 311], [223, 388], [275, 475], [334, 572]],
  [[193, 338], [244, 422], [301, 517], [365, 623]],
  [[211, 368], [266, 460], [328, 564], [398, 679]],
  [[231, 402], [291, 502], [359, 614], [436, 740]],
  [[253, 438], [319, 547], [393, 670], [477, 808]],
  [[277, 478], [349, 597], [430, 732], [522, 882]],
  [[304, 522], [382, 652], [472, 799], [572, 963]],
  [[333, 571], [419, 713], [517, 874], [627, 1053]],
  [[365, 624], [460, 780], [567, 956], [688, 1152]]
];
// MT5-8, Start 600 kg
const TO600 = [
  [[123, 218], [155, 272], [191, 333], [231, 402]],
  [[134, 237], [169, 296], [208, 363], [252, 437]],
  [[146, 258], [184, 322], [227, 395], [275, 476]],
  [[160, 281], [201, 351], [248, 430], [301, 518]],
  [[174, 306], [220, 382], [271, 468], [329, 564]],
  [[191, 334], [240, 417], [296, 510], [360, 615]],
  [[209, 364], [263, 455], [324, 557], [394, 671]],
  [[229, 397], [288, 496], [355, 608], [431, 732]],
  [[251, 434], [315, 542], [389, 664], [472, 800]],
  [[275, 474], [346, 592], [427, 726], [518, 875]],
  [[301, 519], [379, 648], [468, 794], [568, 957]]
];
// MT5-9, Start 550 kg
const TO550 = [
  [[100, 178], [125, 223], [155, 273], [188, 329]],
  [[109, 194], [137, 242], [169, 297], [205, 357]],
  [[119, 211], [149, 263], [184, 323], [224, 389]],
  [[130, 230], [163, 287], [201, 351], [244, 423]],
  [[142, 250], [178, 313], [220, 383], [267, 461]],
  [[155, 273], [195, 341], [241, 417], [292, 503]],
  [[169, 298], [213, 372], [263, 455], [319, 549]],
  [[186, 325], [234, 406], [288, 497], [350, 599]],
  [[203, 355], [256, 443], [316, 543], [383, 654]],
  [[223, 388], [281, 484], [346, 593], [420, 715]],
  [[245, 424], [308, 530], [380, 649], [461, 782]]
];
// MT5-14, Landung 650 kg
const LA650 = [
  [[149, 358], [164, 373], [179, 388], [194, 403]],
  [[154, 363], [170, 379], [186, 395], [201, 410]],
  [[160, 369], [176, 385], [192, 401], [209, 418]],
  [[166, 375], [183, 392], [200, 409], [216, 425]],
  [[172, 381], [190, 399], [207, 416], [225, 434]],
  [[179, 388], [197, 406], [215, 424], [233, 442]],
  [[186, 395], [205, 414], [223, 432], [242, 451]],
  [[193, 402], [212, 421], [232, 441], [251, 460]],
  [[200, 410], [221, 430], [241, 450], [261, 470]],
  [[208, 417], [229, 438], [250, 459], [271, 480]],
  [[217, 426], [238, 447], [260, 469], [282, 491]]
];
const TAKEOFF = [{ kg: 650, cells: TO650 }, { kg: 600, cells: TO600 }, { kg: 550, cells: TO550 }];
const WIND_M_PER_KT = { takeoff: 5, landing: 4 };
const FACTOR = { takeoff: Q.frac(110, 100), landing: Q.frac(167, 100) };

/* Druckhöhe aus der Standardatmosphäre (ICAO/US 1976): h = T0/L · (1 − (p/p0)^(R·L/(g0·M))) in m, dann in ft.
   Eigene Konstanten, nicht die Zahlen des Kerns. ft: Gleitkommawert; table: auf ganze ft aufgerundet; margin: Abstand
   zur nächsten ganzen Zahl (die Tests verlangen genug Abstand, damit das Aufrunden eindeutig ist). */
function pressureAltitude(qnhHpa, elevFt) {
  const T0 = 288.15, L = 0.0065, R = 8.31432, G0 = 9.80665, M = 0.0289644, P0 = 1013.25;
  const hM = T0 / L * (1 - Math.pow(qnhHpa / P0, R * L / (G0 * M)));
  const ft = (elevFt === undefined ? ELEV_FT : elevFt) + hM / 0.3048;
  return { ft, table: Math.ceil(ft), margin: Math.abs(ft - Math.round(ft)) };
}

// Lage auf einer Achse: { i, j, w } mit Wert = a[i] + w · (a[j] − a[i]); unter dem kleinsten Wert dieser, darüber null
function axisPos(values, v) {
  v = Q.of(v);
  if (v.cmp(values[values.length - 1]) > 0) return null;
  if (v.cmp(values[0]) <= 0) return { i: 0, j: 0, w: Q.of(0) };
  for (let k = 1; k < values.length; k++) {
    if (v.cmp(values[k]) <= 0) return { i: k - 1, j: k, w: v.sub(values[k - 1]).div(values[k] - values[k - 1]) };
  }
  return null;
}
const lerp = (a, b, w) => Q.of(a).add(Q.of(b).sub(a).mul(w));

// Bilinear in Druckhöhe (Zeilen) und Temperatur (Spalten): [Rollstrecke, über 15 m] als Brüche, null über der Tabelle
function bilinear(cells, paFt, tempC) {
  const p = axisPos(PA_FT, paFt), t = axisPos(TEMP_C, tempC);
  if (!p || !t) return null;
  return [0, 1].map((o) => {
    const lo = lerp(cells[p.i][t.i][o], cells[p.i][t.j][o], t.w);
    const hi = lerp(cells[p.j][t.i][o], cells[p.j][t.j][o], t.w);
    return lerp(lo, hi, p.w);
  });
}

// Starttabelle für ein Gewicht: auf einer Tabelle deren Wert, dazwischen linear, unter 550 kg die Tabelle 550 kg
function takeoffTable(paFt, tempC, massKg) {
  const kg = Q.of(massKg === undefined || massKg === null ? 650 : massKg);
  if (kg.cmp(650) > 0) throw new Error('über dem Höchstgewicht');
  for (let k = 0; k < TAKEOFF.length; k++) {
    const t = TAKEOFF[k];
    if (kg.cmp(t.kg) === 0 || (k === TAKEOFF.length - 1 && kg.cmp(t.kg) < 0)) return bilinear(t.cells, paFt, tempC);
    const lighter = TAKEOFF[k + 1];
    if (lighter && kg.cmp(lighter.kg) > 0 && kg.cmp(t.kg) < 0) {
      const hi = bilinear(t.cells, paFt, tempC), lo = bilinear(lighter.cells, paFt, tempC);
      if (!hi || !lo) return null;
      const w = kg.sub(lighter.kg).div(t.kg - lighter.kg);
      return [0, 1].map((o) => lerp(lo[o], hi[o], w));
    }
  }
  return null;
}

/* Gegenwind einer Piste: { computed, kt, comp } – Mittelwind unter 1 kt windstill (kt 0), ohne Richtung bis 3 kt kt 0,
   darüber keine Rechnung; Rückenwind (Komponente < 0): Piste nicht gerechnet; genau quer: kt 0. */
function headwind(windKt, windDir, bearingTrue) {
  if (windKt < 1) return { computed: true, kt: 0, comp: null, mode: 'calm' };
  if (windDir === null) return windKt <= 3 ? { computed: true, kt: 0, comp: null, mode: 'nodir' } : { computed: false, kt: null, comp: null, mode: 'no-direction' };
  let along = Math.cos((windDir - bearingTrue) * Math.PI / 180);
  if (Math.abs(along) < 1e-9) along = 0;
  if (along < 0) return { computed: false, kt: null, comp: windKt * along, mode: 'dir' };
  const comp = windKt * along;
  return { computed: true, kt: Math.floor(comp + 1e-9), comp, mode: 'dir' };
}

// Eine Phase ab dem Tabellenwert: Gegenwind, Faktor, Meter; { ok, reason, table, final, m }
function phase(ph, tab, kt) {
  if (!tab) return { ok: false, reason: 'above-range' };
  if (kt > 40) return { ok: false, reason: 'headwind-limit', table: tab };
  const r = WIND_M_PER_KT[ph] * kt;
  if (Q.of(r).cmp(tab[0].div(2)) > 0 || Q.of(r).cmp(tab[1].div(2)) > 0) return { ok: false, reason: 'wind-credit-limit', table: tab };
  const afterWind = tab.map((x) => x.sub(r));
  const final = afterWind.map((x) => x.mul(FACTOR[ph]));
  return { ok: true, table: tab, afterWind, final, m: final.map((x) => x.ceil()) };
}

/* Ganze Rechnung wie der Rechner: input { tempC, qnhHpa, windKt, windDir (null = ohne Richtung), massKg (null = 650),
   runwayWet }. Ergebnis je Piste { id, computed, kt, takeoff, landing, possible, limitState, limitKg, noValueFromKg }.
   «Start möglich» heisst: Wert vorhanden, Rollstrecke und Strecke über 15 m ≤ TORA. limitState wie die Karte es
   braucht: 'possible'; 'no-value' (kein Wert mit dem Gewicht der Rechnung); 'lowest' (nicht möglich, Gewicht nicht
   über 550 kg); 'limit' mit limitKg = schwerstes ganzes Gewicht darunter (bis 550 kg), mit dem er möglich ist; nass
   'wet-unknown' statt 'limit' (das AFM nennt für nasses Gras keinen Wert, also keine Aussage «möglich bis»); 'unknown'
   (keines möglich, ab noValueFromKg abwärts kein Wert); 'none' (auch mit 550 kg nicht möglich). */
function run(input, runways) {
  const pa = pressureAltitude(input.qnhHpa);
  const t = Q.of(input.tempC);
  const massKg = input.massKg === undefined ? null : input.massKg;
  const out = { pa, runways: [] };
  (runways || RUNWAYS).forEach((rw) => {
    const w = headwind(input.windKt, input.windDir, rw.bearingTrue);
    const r = { id: rw.id, tora: rw.tora, lda: rw.lda, computed: w.computed, kt: w.kt, wind: w };
    if (w.computed) {
      r.takeoff = phase('takeoff', takeoffTable(pa.table, t, massKg), w.kt);
      r.landing = phase('landing', bilinear(LA650, pa.table, t), w.kt);
      const possible = (p) => p.ok && p.m[0] <= rw.tora && p.m[1] <= rw.tora;
      r.possible = possible(r.takeoff);
      r.limitKg = null;
      r.noValueFromKg = null;
      const m = massKg === null ? 650 : massKg;
      if (!r.takeoff.ok) r.limitState = 'no-value';
      else if (r.possible) r.limitState = 'possible';
      else if (!(m > 550)) r.limitState = 'lowest';
      else {
        r.limitState = null;
        for (let kg = Math.ceil(m) - 1; kg >= 550; kg--) {
          const p = phase('takeoff', takeoffTable(pa.table, t, kg), w.kt);
          if (!p.ok) { if (r.noValueFromKg === null) r.noValueFromKg = kg; continue; }
          if (possible(p)) {
            if (input.runwayWet === true) r.limitState = 'wet-unknown';
            else { r.limitState = 'limit'; r.limitKg = kg; }
            break;
          }
        }
        if (r.limitState === null) r.limitState = r.noValueFromKg !== null ? 'unknown' : 'none';
      }
    }
    out.runways.push(r);
  });
  return out;
}

module.exports = {
  ELEV_FT, RUNWAYS, PA_FT, TEMP_C, TO650, TO600, TO550, LA650, FACTOR, WIND_M_PER_KT,
  pressureAltitude, axisPos, bilinear, takeoffTable, headwind, phase, run
};
