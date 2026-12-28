// Tests für den Rechenweg der Dichtehöhe (index.html). Wunsch vom 28.12.2026: In der Kachel "Dichtehöhe" öffnet ein
// Knopf "?" ein Fenster, das Schritt für Schritt zeigt, wie die Zahl aus den aktuellen Messwerten entsteht.
// Kachel und Fenster nutzen dieselbe Rechnung (daRechnung): exakt nach ICAO-Standardatmosphäre für trockene Luft, die
// Druckhöhe ist dieselbe wie im Streckenrechner (perf/perf.js). Die frühere Faustformel steht im Fenster nur noch zum
// Vergleich. Aufbau wie in LSZK-Webcams; anders sind hier Platzhöhe, Schwellen, Tausenderpunkt und die Herkunft der Werte
// (Wetterstation am Platz mit QNH aus dem Platzdruck oder aus Möhlin, MeteoSchweiz Möhlin, Basel/Binningen).
// Der Test schneidet den Code aus index.html (wie seite.test.js) und stellt für Fenster und Kachel ein kleines DOM.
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
const perf = require(path.join(ROOT, 'perf', 'perf.js'));
const json = (...p) => JSON.parse(fs.readFileSync(path.join(ROOT, 'perf', ...p), 'utf8'));
const TSD = cut('    function aiThousands(n) {', '    // Höhenbänder aus DABS/dipul');
const FEST = cut('    var EDTR_ELEV_FT = ', '\n') + '\n' + cut('    var WX_STATIONS = {', '    var wx = null;');
const REIN = cut('    /* ── Dichtehöhe: Rechnung und Hilfe-Fenster', '    // Fenster zur Dichtehöhe: daStand setzt renderAll');
const FENSTER = cut('    // Fenster zur Dichtehöhe: daStand setzt renderAll', '    function renderAll(');
const KACHEL = cut('      // Dichtehöhe für die Platzhöhe aus Temperatur und QNH', '      // Wolkenbasis-Schätzung');
const QNHGANZ = cut('      var qnhGanz = ', '      var qnhVal = ');   // ganze hPa wie in der Kachel QNH
const VERDRAHTUNG = cut('    // Rechenweg Dichtehöhe: Fenster schliessen per Hintergrund', '    renderAiButton();\n    loadAi();');

// Die reinen Funktionen brauchen ausser aiThousands, der Platzhöhe und den Stationsnamen nichts von der Seite
const P = new Function(TSD + FEST + REIN + '\nreturn { daRechnung: daRechnung, daFaust: daFaust, daFarbe: daFarbe, daZahl: daZahl, daQnh: daQnh,' +
  ' daHilfeHtml: daHilfeHtml, aiThousands: aiThousands, elev: EDTR_ELEV_FT };')();
const GRUEN = '#10b981', GELB = '#f59e0b', ROT = '#ef4444';
const text = (h) => h.replace(/<sup>/g, '^').replace(/<\/sup>/g, '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/ +/g, ' ').trim();   // <sup>x</sup> wird ^x
// Stand wie aus renderAll, ohne Angaben: Quelle Möhlin
const stand = (tempC, qnh, extra) => Object.assign(P.daRechnung(P.elev, tempC, qnh),
  { qnhGanz: Math.floor(qnh), quelle: 'moe', qnhSrc: 'moe', qnhCheck: null, qnhDiff: null, qfePlatz: null, zeitTemp: '14:20&nbsp;Uhr', zeitQnh: '14:30&nbsp;Uhr' }, extra);
// ICAO-Grundgrössen für die unabhängige Referenz, nicht die gerundeten Exponenten der Seite
const T0 = 288.15, L = 0.0065, R = 287.05287, N = 9.80665 / (R * L), K = T0 / L / 0.3048;
function referenz(elev, tempC, qnh) {                              // Dichte aus p / (R × T), Standarddichte 1,225 kg/m³
  const pa = Math.ceil(elev + K * (1 - Math.pow(qnh / 1013.25, 1 / N)) - 1e-9);
  const p = 1013.25 * Math.pow((T0 - L * pa * 0.3048) / T0, N);
  const sigma = p * 100 / (R * (tempC + 273.15)) / 1.225;
  return { pa, p, sigma, da: K * (1 - Math.pow(sigma, 1 / (N - 1))) };
}
const qnhAusQfe = (qfe) => 1013.25 * Math.pow(Math.pow(qfe / 1013.25, 1 / N) + L * 282 / T0, N);

/* ── Rechnung ── */
test('daRechnung: unabhängig gerechnete Sollwerte (Platz 925 ft)', () => {
  assert.equal(P.elev, 925);
  [ // tempC, QNH, Druckhöhe, Luftdruck, Dichteverhältnis, Dichtehöhe, Farbe
    [10, 1023.1, 658, 989.39, 0.99369, 216, GRUEN],
    [10, 1023.0, 660, 989.32, 0.99362, 219, GRUEN],
    [4.6, 1029.5, 485, 995.62, 1.01939, -658, GRUEN],              // Winterabend, negative Dichtehöhe
    [27, 1013.25, 925, 979.84, 0.92836, 2518, GELB],               // Sommertag
    [33, 1008, 1069, 974.71, 0.90541, 3356, GELB],                 // heisser Sommertag
    [37, 1000, 1289, 966.93, 0.88660, 4056, ROT],                  // sehr heiss und tiefer Druck
    [-12, 1040, 203, 1005.84, 1.09532, -3145, GRUEN],              // sehr kalt und hoher Druck
    [-5, 1050, -64, 1015.60, 1.07707, -2560, GRUEN]                // Druckhöhe unter Meereshöhe
  ].forEach(([t, q, pa, p, sigma, da, farbe]) => {
    const r = P.daRechnung(925, t, q), was = t + ' °C, ' + q + ' hPa';
    assert.deepEqual(Object.keys(r), ['elevFt', 'tempC', 'qnh', 'pressAlt', 'druck', 'sigma', 'densAlt']);
    assert.deepEqual([r.elevFt, r.tempC, r.qnh, r.pressAlt, r.druck.toFixed(2), r.sigma.toFixed(5), r.densAlt],
      [925, t, q, pa, p.toFixed(2), sigma.toFixed(5), da], was);
    assert.equal(P.daFarbe(r.densAlt), farbe, was);
  });
});

test('daRechnung: bei ISA-Temperatur in der Druckhöhe ist die Dichtehöhe gleich der Druckhöhe', () => {
  const null0 = P.daRechnung(0, 15, 1013.25);
  assert.ok(null0.pressAlt === 0 && null0.densAlt === 0, 'Meereshöhe');
  for (let q = 9600; q <= 10500; q += 7) {
    const pa = P.daRechnung(925, 0, q / 10).pressAlt;
    assert.equal(P.daRechnung(925, 15 - 0.0065 * 0.3048 * pa, q / 10).densAlt, pa, 'QNH ' + q / 10);
  }
});

const raster = (f) => { let n = 0; for (let t = -200; t <= 380; t += 5) for (let q = 9850; q <= 10400; q += 5) { f(t / 10, q / 10); n++; } return n; };
test('daRechnung: Raster gegen die unabhängige Referenz (Dichte aus p / (R × T), Standarddichte 1,225 kg/m³)', () => {
  const n = raster((t, q) => {
    const r = P.daRechnung(925, t, q), x = referenz(925, t, q), was = t + ' °C, ' + q + ' hPa: ';
    if (r.pressAlt !== x.pa) assert.fail(was + 'Druckhöhe ' + r.pressAlt + ' statt ' + x.pa);
    if (Math.abs(r.druck - x.p) > 1e-4 || Math.abs(r.sigma - x.sigma) > 1e-6) assert.fail(was + 'Luftdruck oder Dichte');
    if (Math.abs(r.densAlt - x.da) > 0.51) assert.fail(was + r.densAlt + ' statt ' + x.da);
  });
  assert.equal(n, 117 * 111);
});

test('Druckhöhe der Kachel = Druckhöhe des Streckenrechners (perf/perf.js), gleiche Platzhöhe', () => {
  const af = json('airfields', 'edtr.json'), ac = json('aircraft', 'p2008.json');
  assert.equal(af.elevation.value, P.elev);
  const pruefe = (q) => {
    const soll = Math.ceil(perf.pressureAltitudeFt(P.elev, q) - perf.EPS), ist = P.daRechnung(P.elev, 9, q).pressAlt;
    if (ist !== soll) assert.fail('QNH ' + q + ': ' + ist + ' statt ' + soll);
  };
  for (let q = 90000; q <= 110000; q += 1) pruefe(q / 100);        // ganzer zulässiger Bereich in Schritten von 0,01 hPa
  for (let p = 8700; p <= 10500; p += 1) pruefe(qnhAusQfe(p / 10));   // und jeder QNH, der aus dem Platzdruck entstehen kann
  [985, 1000.4, 1013.2, 1013.25, 1023, 1023.1, qnhAusQfe(990), 1040].forEach((q) => {   // und das Feld im Ergebnis der ganzen Rechnung
    const res = perf.compute(ac, af, { tempC: 9, qnhHpa: q, windDirTrue: 60, windKt: 3, runwayWet: false });
    assert.equal(res.pressureAltitudeTableFt, P.daRechnung(P.elev, 9, q).pressAlt, 'QNH ' + q);
  });
});

test('Umstellung von der Faustformel auf die exakte Rechnung: Grösse der Änderung begrenzt', () => {
  // Bis 28.12.2026 rechnete die Kachel mit 28 ft je hPa und 118,8 ft je °C. Diese Zahlen gelten nur um die Standard-
  // atmosphäre auf Meereshöhe: je weiter Temperatur und Druck davon weg sind, desto grösser der Fehler. Die Änderung ist
  // gewollt (gleich wie der Streckenrechner), darf aber nicht aus dem Rahmen fallen. Grösster Wert 304 ft bei −20 °C und 1018,5 hPa.
  let max = 0, wo = null;
  raster((t, q) => {
    const pa = 925 + (1013.25 - q) * 28, frueher = Math.round(pa + 118.8 * (t - (15 - (pa / 1000 * 2))));
    const d = frueher - P.daRechnung(925, t, q).densAlt;
    if (Math.abs(d) > Math.abs(max)) { max = d; wo = [t, q]; }
  });
  assert.deepEqual([max, wo], [304, [-20, 1018.5]]);
});

test('daFaust: Handrechnung mit 1013, 28 ft je hPa, 2 °C je 1000 ft und 120 ft je °C', () => {
  const f = P.daFaust(925, 10, 1023);                              // 925 − 280 = 645; 15 − 1,29 = 13,71; 645 − 120 × 3,71 = 199,8
  assert.deepEqual([f.pressAlt, f.isaTemp.toFixed(3), f.densAlt], [645, '13.710', 200]);
  assert.deepEqual(P.daFaust(0, 15, 1013), { pressAlt: 0, isaTemp: 15, densAlt: 0 });
});

test('daFarbe: grün bis 2.500 ft, gelb darüber, rot über 3.500 ft', () => {
  assert.deepEqual([-500, 2500, 2501, 3500, 3501].map(P.daFarbe), [GRUEN, GRUEN, GELB, GELB, ROT]);
});

test('daZahl: Tausenderpunkt nur in ganzen Zahlen, Dezimalkomma, echtes Minus, nie "−0"', () => {
  assert.deepEqual([[1533.6, 0], [-1958, 0], [-12, 0], [0, 0], [-0.4, 0], [145442.16, 0]].map((x) => P.daZahl(x[0], x[1])), ['1.534', '−1.958', '−12', '0', '0', '145.442']);
  assert.deepEqual([[1021.3, 1], [-8.5328, 1], [15, 1], [-0.04, 1], [-0.06, 1], [0.9673906, 5]].map((x) => P.daZahl(x[0], x[1])), ['1021,3', '−8,5', '15,0', '0,0', '−0,1', '0,96739']);
});

test('daQnh: Zehntel von MeteoSchweiz, Hundertstel aus dem Platzdruck; die ganzen hPa sind immer die der Kachel', () => {
  assert.equal(P.daQnh({ qnhSrc: 'moe', qnh: 1029.5 }), '1029,5');
  assert.equal(P.daQnh({ qnhSrc: 'bas', qnh: 1029.4 }), '1029,4');
  assert.equal(P.daQnh({ qnhSrc: 'platz', qnh: qnhAusQfe(996.6) }), '1030,48');
  assert.equal(P.daQnh({ qnhSrc: 'platz', qnh: qnhAusQfe(997.1) }), '1030,99', '1030,996 nicht als 1031,00 neben 1030 in der Kachel');
  for (let p = 8700; p <= 10500; p += 1) {
    const q = qnhAusQfe(p / 10);
    assert.equal(P.daQnh({ qnhSrc: 'platz', qnh: q }).split(',')[0], String(Math.floor(q)), 'Platzdruck ' + p / 10);
  }
});

/* ── Inhalt des Fensters ── */
test('daHilfeHtml: Ausgangswerte und vier Schritte mit eingesetzten Zahlen, Ergebnis wie in der Kachel', () => {
  const s = stand(10, 1023.1), h = P.daHilfeHtml(s), t = text(h);
  ['Platzhöhe 925 ft', 'QNH MeteoSchweiz Möhlin, 14:30 Uhr, in der Kachel auf ganze hPa abgerundet 1023,1 hPa',
   'Temperatur MeteoSchweiz Möhlin, 14:20 Uhr 10,0 °C',
   '1. Druckhöhe Druckhöhe = Platzhöhe + 145.442 ft × (1 − (QNH / 1013,25 hPa)^0,190263)',
   '925 ft + 145.442 ft × (1 − (1023,1 / 1013,25)^0,190263) = 658 ft Aufgerundet wie im Streckenrechner',
   '2. Luftdruck in der Druckhöhe Luftdruck = 1013,25 hPa × (1 − Druckhöhe / 145.442 ft)^5,25588',
   '1013,25 × (1 − 658 ft / 145.442 ft)^5,25588 = 989,39 hPa Nach Standardatmosphäre. Das ist der Luftdruck am Platz (QFE).',
   '3. Dichteverhältnis Dichteverhältnis = (Luftdruck in der Druckhöhe / 1013,25 hPa) × (288,15 K / (Temperatur + 273,15))',
   '(989,39 / 1013,25) × (288,15 / (10,0 + 273,15)) = 0,99369 Luftdichte am Platz im Verhältnis zur Standarddichte auf Meereshöhe',
   '4. Dichtehöhe Dichtehöhe = 145.442 ft × (1 − Dichteverhältnis^0,234969)',
   '145.442 ft × (1 − 0,99369^0,234969) = 216 ft Grün bis 2.500 ft, gelb über 2.500 ft, rot über 3.500 ft'
  ].forEach((x) => assert.ok(t.includes(x), 'fehlt: ' + x + '\n' + t));
  assert.ok(h.includes('<b style="color:' + GRUEN + ';">' + P.aiThousands(s.densAlt) + '&nbsp;ft</b>'), h);
});

test('daHilfeHtml: Herkunft von QNH und Temperatur je Station, mit den Begriffen der Kacheln', () => {
  const q = qnhAusQfe(996.6), zeilen = (s) => { const t = text(P.daHilfeHtml(s)); return t.slice(t.indexOf('QNH '), t.indexOf(' Rechnung 1.')); };
  const platz = { quelle: 'platz', qnhSrc: 'platz', qnhCheck: 'ok', qnhDiff: 0.98, qfePlatz: 996.6 }, SCHLUSS = ', in der Kachel auf ganze hPa abgerundet ';
  assert.equal(zeilen(stand(5, q, platz)),
    'QNH Platzstation, 14:30 Uhr, gerechnet aus 996,6 hPa am Platz' + SCHLUSS + '1030,48 hPa Temperatur Platzstation, 14:20 Uhr 5,0 °C');
  assert.equal(zeilen(stand(5, q, Object.assign({}, platz, { qnhCheck: 'ungeprueft', qnhDiff: null }))),
    'QNH Platzstation, 14:30 Uhr, gerechnet aus 996,6 hPa am Platz, ohne Vergleichswert' + SCHLUSS + '1030,48 hPa Temperatur Platzstation, 14:20 Uhr 5,0 °C');
  assert.equal(zeilen(stand(5, 1029.5, { quelle: 'platz', qnhSrc: 'moe', qnhCheck: 'abweichung', qnhDiff: -2.43, qfePlatz: 993.2 })),
    'QNH MeteoSchweiz Möhlin, 14:30 Uhr, weil die Platzstation 2,4 hPa abweicht' + SCHLUSS + '1029,5 hPa Temperatur Platzstation, 14:20 Uhr 5,0 °C');
  assert.equal(zeilen(stand(5, 1029.5, { quelle: 'platz' })),
    'QNH MeteoSchweiz Möhlin, 14:30 Uhr' + SCHLUSS + '1029,5 hPa Temperatur Platzstation, 14:20 Uhr 5,0 °C');
  assert.equal(zeilen(stand(4.6, 1029.4, { quelle: 'bas', qnhSrc: 'bas' })),
    'QNH MeteoSchweiz Basel/Binningen, 14:30 Uhr' + SCHLUSS + '1029,4 hPa Temperatur MeteoSchweiz Basel/Binningen, 14:20 Uhr 4,6 °C');
  assert.equal(zeilen(stand(4.6, 1029.5, { zeitTemp: '', zeitQnh: '' })),
    'QNH MeteoSchweiz Möhlin' + SCHLUSS + '1029,5 hPa Temperatur MeteoSchweiz Möhlin 4,6 °C', 'ohne Uhrzeit bleibt die Herkunft');
});

const zahl = (x) => { const v = parseFloat(x.replace('−', '-').replace(/\./g, '').replace(',', '.')); assert.ok(isFinite(v), x); return v; };
// Rechnet die vier Schritte mit den angezeigten Zahlen nach und liefert die Abweichungen von Druckhöhe und Dichtehöhe in ft
function nachrechnen(s) {
  const t = text(P.daHilfeHtml(s));
  const lies = (re) => { const m = new RegExp(re.replace(/N/g, '(−?[0-9.,]+)')).exec(t); assert.ok(m, re + '\n' + t); return m.slice(1).map(zahl); };
  const [elev, k1, q, q0, e1, pa] = lies('N ft \\+ N ft × \\(1 − \\(N / N\\)\\^N\\) = N ft');
  const [p0, paIn, k2, e2, p] = lies('N × \\(1 − \\(?N ft\\)? / N ft\\)\\^N = N hPa');
  const [pIn, p1, t0, tIn, null0, sigma] = lies('\\(N / N\\) × \\(N / \\(N \\+ N\\)\\) = N ');
  const [k3, sIn, e3, da] = lies(' N ft × \\(1 − N\\^N\\) = N ft');
  assert.deepEqual([paIn, pIn, sIn, tIn, da], [pa, p, sigma, s.tempC, s.densAlt], 'Zwischenwerte unverändert übernommen');
  assert.ok(Math.abs(p0 * Math.pow(1 - paIn / k2, e2) - p) < 0.0051, 'Luftdruck');
  assert.ok(Math.abs(pIn / p1 * t0 / (tIn + null0) - sigma) < 0.000012, 'Dichteverhältnis');
  return { q, pa: Math.abs(Math.ceil(elev + k1 * (1 - Math.pow(q / q0, e1))) - pa), da: Math.abs(Math.round(k3 * (1 - Math.pow(sIn, e3))) - da) };
}
test('daHilfeHtml: Nachrechnen aus den angezeigten Zahlen trifft jeden Schritt, die Dichtehöhe auf ±1 ft', () => {
  let max = 0;
  raster((tempC, qnh) => {
    const x = nachrechnen(stand(tempC, qnh));
    assert.deepEqual([x.q, x.pa], [qnh, 0], tempC + ' °C, ' + qnh + ' hPa: Druckhöhe');
    max = Math.max(max, x.da);
  });
  assert.ok(max <= 1, 'Dichtehöhe: ' + max + ' ft Unterschied');
});

test('daHilfeHtml: Nachrechnen mit dem QNH aus dem Platzdruck (zwei Nachkommastellen) trifft auf ±1 ft', () => {
  for (let p = 9500; p <= 10200; p += 1) {
    const x = nachrechnen(stand(12.3, qnhAusQfe(p / 10), { quelle: 'platz', qnhSrc: 'platz', qnhCheck: 'ok', qfePlatz: p / 10 }));
    assert.ok(x.pa <= 1 && x.da <= 1, 'Platzdruck ' + p / 10 + ': ' + JSON.stringify(x));
  }
});

test('daHilfeHtml: Ergebnis in der Ampelfarbe der Kachel, nur dort eine Farbe', () => {
  [[10, 1023.1, GRUEN, '216'], [33, 1008, GELB, '3.356'], [37, 1000, ROT, '4.056']].forEach(([t, q, farbe, z]) => {
    const h = P.daHilfeHtml(stand(t, q));
    assert.ok(h.includes('<b style="color:' + farbe + ';">' + z + '&nbsp;ft</b>'), h);
    assert.equal(h.split('style="color:').length, 2, 'nur das Ergebnis ist gefärbt');
  });
});

test('daHilfeHtml: Faustformel zum Vergleich mit den Werten der Kacheln, Differenz mit Richtung', () => {
  const faust = (s) => { const t = text(P.daHilfeHtml(s)); return t.slice(t.indexOf('Faustformel zum Vergleich')); };
  const t = faust(stand(10, 1023.1));
  ['Druckhöhe ≈ Platzhöhe + (1013 − QNH) × 28 ft', '925 ft + (1013 − 1023) × 28 ft ≈ 645 ft',
   'ISA-Temperatur ≈ 15 °C − 2 °C × Druckhöhe / 1.000 ft', '15 − 2 × 645 ft / 1.000 ft ≈ 13,71 °C',
   'Dichtehöhe ≈ Druckhöhe + 120 ft × (Temperatur − ISA-Temperatur)', '645 ft + 120 ft × (10,0 − 13,71) ≈ 200 ft',
   'wie sie auch manche Online-Rechner zeigen',
   'Das sind 16 ft unter dem exakten Wert. Der Unterschied kommt vom QNH in ganzen hPa und von den gerundeten Faustzahlen (1013 hPa, 28 ft je hPa, 120 ft je °C). Die Kachel zeigt immer den exakten Wert.'
  ].forEach((x) => assert.ok(t.includes(x), 'fehlt: ' + x + '\n' + t));
  const heiss = faust(stand(33, 1008));
  assert.ok(heiss.includes('925 ft + (1013 − 1008) × 28 ft ≈ 1.065 ft') && heiss.includes('15 − 2 × 1.065 ft / 1.000 ft ≈ 12,87 °C') &&
    heiss.includes('≈ 3.481 ft Das sind 125 ft über dem exakten Wert.'), heiss);
  assert.ok(faust(stand(15, 1013.25, { elevFt: 0, pressAlt: 0, densAlt: 0 })).includes('≈ 0 ft Das ist hier gleich viel wie der exakte Wert. Die Kachel zeigt immer den exakten Wert.'));
});

test('daHilfeHtml: die Zeilen der Faustformel gehen mit den angezeigten Zahlen exakt auf', () => {
  const N = '\\(?(−?[0-9.,]+)', re = new RegExp([N + ' ft \\+ \\(1013 − ' + N + '\\) × 28 ft ≈ ' + N + ' ft', '15 − 2 × ' + N + ' ft\\)? / 1\\.000 ft ≈ ' + N + ' °C',
    N + ' ft \\+ 120 ft × \\(' + N + ' − ' + N + '\\)?\\) ≈ ' + N + ' ft'].join('.*?'));
  raster((tempC, qnh) => {
    const t = text(P.daHilfeHtml(stand(tempC, qnh))), m = re.exec(t.slice(t.indexOf('Faustformel zum Vergleich'))), was = tempC + ' °C, ' + qnh + ' hPa';
    assert.ok(m, was + '\n' + t);
    const [elev, q, pa, paIn, isa, paIn2, tIn, isaIn, da] = m.slice(1).map(zahl);
    assert.deepEqual([elev, q, paIn, paIn2, tIn, isaIn], [925, Math.floor(qnh), pa, pa, tempC, isa], was);
    assert.equal(elev + (1013 - q) * 28, pa, was);
    assert.ok(Math.abs(15 - 2 * pa / 1000 - isa) < 0.00501, was);
    assert.equal(Math.round(pa + 120 * (tIn - isa)) + 0, da, was);     // + 0: aus −0 wird 0
  });
});

test('daHilfeHtml: Schritt 1 verweist auf den Streckenrechner nur bei Stationen, mit denen er rechnet', () => {
  const UI = require(path.join(ROOT, 'perf', 'perf-ui.js'));
  const WX = { srcLabel: 'x', time: 1e12, ageMin: 1, stale: false, windKt: 3, windDir: 60, gustKt: null, windDir10: 60, windSamples: [{ time: 1e12, windKt: 3, windDir: 60 }],
    tempC: 10, dewC: 5, humPct: 70, qnhHpa: 1023, qfeHpa: 990, rainMmH: null, rain1hMm: null, rainSrc: null, qnhCheck: null, qnhTime: 1e12 };
  ['platz', 'moe', 'bas'].forEach((q) => {
    const a = UI.adaptEdtrWx(Object.assign({}, WX, { src: q, qnhSrc: q }), 1e12 + MIN);
    assert.deepEqual([a.ok, a.code], q === 'bas' ? [false, 'source-bas'] : [true, undefined], q);
    const t = text(P.daHilfeHtml(stand(10, 1023, { quelle: q, qnhSrc: q, qfePlatz: 990 })));
    assert.deepEqual([t.includes('ft Aufgerundet wie im Streckenrechner'), t.includes('ft Aufgerundet auf ganze ft')], [a.ok, !a.ok], q);
  });
});

test('daHilfeHtml: negative Werte mit echtem Minus und in Klammern, Einheiten hängen an der Zahl, Höhen immer mit ft', () => {
  const h = P.daHilfeHtml(stand(-5, 1050)), t = text(h);
  ['Temperatur MeteoSchweiz Möhlin, 14:20 Uhr −5,0 °C', '= −64 ft Aufgerundet', '1013,25 × (1 − (−64 ft) / 145.442 ft)^5,25588 = 1015,60 hPa',
   '(288,15 / (−5,0 + 273,15)) = 1,07707', '145.442 ft × (1 − 1,07707^0,234969) = −2.560 ft', '925 ft + (1013 − 1050) × 28 ft ≈ −111 ft',
   '15 − 2 × (−111 ft) / 1.000 ft ≈ 15,22 °C', '−111 ft + 120 ft × (−5,0 − 15,22) ≈ −2.537 ft', 'Das sind 23 ft über dem exakten Wert.'
  ].forEach((x) => assert.ok(t.includes(x), 'fehlt: ' + x + '\n' + t));
  assert.ok(!/-\d/.test(t), 'Bindestrich statt Minus: ' + t);
  assert.ok(!/\d (?:ft|hPa|°C|K|Uhr)\b/.test(h.replace(/<[^>]*>/g, '')) && !/\d °C/.test(h), 'normales Leerzeichen vor der Einheit: ' + h);
  // ein Punkt in einer Zahl trennt immer Tausender einer Höhe in ft, Dezimalstellen stehen nach einem Komma
  [h, P.daHilfeHtml(stand(33, 1008)), P.daHilfeHtml(stand(5, qnhAusQfe(996.6), { quelle: 'platz', qnhSrc: 'platz', qnhCheck: 'ok', qfePlatz: 996.6 }))].forEach((x) => {
    const punkte = text(x).match(/\d[\d.,]*\.\d[\d.,]*(?: \S+)?/g);
    assert.ok(punkte.length > 8 && punkte.every((z) => /^\d{1,3}\.\d{3} ft/.test(z)), punkte.join(' | '));
  });
});

test('daHilfeHtml: ohne Messwerte ein Hinweis und keine Zahlen; Elemente ausgeglichen', () => {
  assert.equal(text(P.daHilfeHtml(null)), 'Keine aktuellen Messwerte');
  [null, stand(3.4, 1021.3), stand(-12, 1040, { quelle: 'bas', qnhSrc: 'bas' })].forEach((s) => {
    const h = P.daHilfeHtml(s);
    ['div', 'span', 'b', 'sup'].forEach((x) => assert.equal((h.match(new RegExp('<' + x + '[ >]', 'g')) || []).length, h.split('</' + x + '>').length - 1, x + ': ' + h));
    assert.ok(!/undefined|NaN|null/.test(h), h);
  });
});

/* ── Kachel und Fenster mit kleinem DOM: der ganze Weg von den Dateien über wxZeigen und renderAll ── */
const MIN = 60000, T1920 = Date.UTC(2026, 11, 1, 19, 20), NOW = T1920 + 5 * MIN;   // jüngste Zeile der Testdaten, 20:20 Uhr am Platz
const FIX = path.join(__dirname, 'fixtures', 'seite');
const MOE_CSV = fs.readFileSync(path.join(FIX, 'ogd-smn_moe_t_now.csv'), 'utf8').replace(/\r\n/g, '\n');
const VQ_CSV = fs.readFileSync(path.join(FIX, 'VQHA80.csv'), 'utf8').replace(/\r\n/g, '\n');
const VQ_BAS = VQ_CSV.split('\n').filter((l) => !l.startsWith('MOE;')).join('\n');
// Meldungen der Platzstation, min Minuten vor t0
const platz = (t0, felder) => JSON.stringify({ schema_version: 1, problem: null, samples: [Object.assign({ t_utc: new Date(t0).toISOString(),
  wind_kt: 6, dir_deg: 70, dir10_deg: 65, gust_kt: 9, temp_c: 5, dew_c: 2, hum_pct: 81, qfe_hpa: 996.6 }, felder)] });
// Zellen der Stationsdatei leeren: { 'HH:MM' (UTC): [Spalten] }
function leer(zellen) {
  const zeilen = MOE_CSV.split('\n'), kopf = zeilen[0].split(';');
  return zeilen.map((l) => {
    const c = l.split(';'), weg = zellen[(c[1] || '').slice(-5)] || [];
    weg.forEach((n) => { assert.ok(kopf.includes(n) && c[kopf.indexOf(n)] !== '', n); c[kopf.indexOf(n)] = ''; });
    return c.join(';');
  }).join('\n');
}
const SEITE = cut('    var P1 = { ', '    /* ── Kamera-Refresh') + cut('    function renderSun() {', '    renderSun();') +
  cut('    function escHtml(s) {', '    /* ── KI-Briefing (data/ai_status.json') + cut('    var AI_SEEN_KEY = ', '    var ai = { data: undefined') +
  cut('    function aiHas(map, k)', '    function aiSlotHM(d, gen)') + cut('    /* ── Messwerte: Wetterstation am Platz', '    /* ── METAR und TAF Basel-Mulhouse');
class NowDate extends Date { constructor(...a) { if (a.length) super(...a); else super(NOW); } static now() { return NOW; } }
function seite() {
  const els = {}, tasten = [], warn = [], andere = { offen: false };   // andere: ein weiteres Fenster (Ampel, KI, Kamera) ist offen
  function el(id) {
    const cls = new Set(), lst = [];
    return { id, innerHTML: '', textContent: '', scrollTop: 0, fokus: [], style: {}, lst,
      classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c), contains: (c) => cls.has(c) },
      addEventListener: (ev, f) => { assert.equal(ev, 'click'); lst.push(f); }, focus(o) { this.fokus.push(o); },
      querySelector: (sel) => els[id + ' ' + sel] || null };
  }
  ['wx-content', 'sunrise-bar', 'da-modal', 'da-modal-content', 'da-modal-close', 'da-modal-close2', 'da-modal .brf-modal-backdrop', 'da-modal .brf-modal-body']
    .forEach((id) => { els[id] = el(id); });
  const document = { body: el('body'), getElementById: (id) => els[id] || null,
    querySelector: (sel) => { assert.equal(sel, '.brf-modal.open, .lightbox.open'); return andere.offen ? {} : els['da-modal'].classList.contains('open') ? els['da-modal'] : null; },
    addEventListener: (ev, f) => { assert.equal(ev, 'keydown'); tasten.push(f); } };
  const cons = { warn: (...a) => warn.push(a.join(' ')) }, window = { console: cons };
  const t = new Function('window', 'document', 'briefing', 'renderBriefing', 'console', 'loadMetarTaf', 'Date', SEITE + VERDRAHTUNG +
    '\nreturn { wxZeigen: wxZeigen, wxPlatzAbgelaufen: wxPlatzAbgelaufen, daModalOpen: daModalOpen, wx: function () { return wx; } };')(window, document, {}, () => {}, cons, () => {}, NowDate);
  const knopf = () => { if (els['wx-content'].innerHTML.includes(' id="da-hilfe"')) els['da-hilfe'] = el('da-hilfe'); else delete els['da-hilfe']; };
  const kachel = () => { const m = /<div class="wx-stat"><div class="wx-stat-label da-label">.*?<div class="wx-stat-sub"[^>]*>[^<]*<\/div><\/div>/.exec(els['wx-content'].innerHTML); return m ? m[0] : ''; };
  // Abruf mit den drei Dateien (Platzstation, Möhlin, alle Stationen), wie loadWetter ihn weitergibt; liefert die Kachel
  function zeige(st, moe, smn, now) {
    const q = (d) => ({ d: d || null, t: null, ok: true });
    t.wxZeigen({ moe: q(moe), smn: q(smn), station: q(st) }, now || NOW);
    knopf();
    return kachel();
  }
  return { els, document, window, zeige, kachel, warn, andere, t, offen: t.daModalOpen, knopf, auf: () => window.openDaModal(),
    inhalt: () => text(els['da-modal-content'].innerHTML), taste: (key) => tasten.forEach((f) => f({ key })) };
}

test('Kachel: Zahl in Ampelfarbe mit Unterzeile, Knopf "?" neben der Beschriftung, ohne Messwerte weder Kachel noch Knopf', () => {
  const s = seite(), T = NOW - 2 * MIN;
  const soll = (farbe, z) => '<div class="wx-stat"><div class="wx-stat-label da-label">Dichtehöhe' +
    '<button type="button" class="da-hilfe" id="da-hilfe" onclick="openDaModal()" aria-label="Rechenweg Dichtehöhe anzeigen" aria-haspopup="dialog" title="Rechenweg anzeigen">?</button></div>' +
    '<div class="wx-stat-value" style="color:' + farbe + '; white-space: nowrap;">' + z + '&nbsp;ft</div><div class="wx-stat-sub" style="white-space: nowrap;">Platz 925&nbsp;ft</div></div>';
  // negative Dichtehöhe: die Kachel behält den Bindestrich wie bisher, das echte Minus steht nur im Fenster
  assert.equal(s.zeige(platz(T), MOE_CSV, VQ_CSV), soll(GRUEN, '-642'));
  assert.equal(s.zeige(null, MOE_CSV, VQ_CSV), soll(GRUEN, '-658'));
  assert.equal(s.zeige(platz(T, { temp_c: -12, qfe_hpa: 1005.84 }), '', ''), soll(GRUEN, '-3.145'));
  assert.equal(s.zeige(platz(T, { temp_c: 33, qfe_hpa: 974.7 }), '', ''), soll(GELB, '3.358'));
  assert.equal(s.zeige(platz(T, { temp_c: 37, qfe_hpa: 966.9 }), '', ''), soll(ROT, '4.057'));
  assert.equal(s.zeige(platz(T, { qfe_hpa: null }), '', ''), '', 'ohne QNH');
  assert.equal(s.zeige('', '', ''), '', 'ohne Quelle');
  assert.ok(!s.els['wx-content'].innerHTML.includes('da-hilfe'));
  assert.deepEqual(s.warn, []);
});

test('Fenster: öffnet mit den Werten der Kachel, folgt neuen Messwerten, zeigt nach einem Ausfall keine alten Zahlen', () => {
  const s = seite(), rumpf = s.els['da-modal .brf-modal-body'];
  s.zeige(platz(NOW - 2 * MIN), MOE_CSV, VQ_CSV);
  assert.equal(s.inhalt(), '', 'geschlossen wird nichts gezeichnet');
  rumpf.scrollTop = 80;
  s.auf();
  assert.ok(s.offen());
  assert.deepEqual([rumpf.scrollTop, s.document.body.style.overflow], [0, 'hidden']);
  assert.deepEqual(s.els['da-modal-close'].fokus, [{ preventScroll: true }], 'Fokus auf dem × des Fensters');
  ['QNH Platzstation, 20:23 Uhr, gerechnet aus 996,6 hPa am Platz, in der Kachel auf ganze hPa abgerundet 1030,48 hPa', 'Temperatur Platzstation, 20:23 Uhr 5,0 °C',
   '= 458 ft Aufgerundet', '= −642 ft Grün bis', '(1013 − 1030) × 28 ft ≈ 449 ft'].forEach((x) => assert.ok(s.inhalt().includes(x), 'fehlt: ' + x + '\n' + s.inhalt()));
  assert.ok(s.els['wx-content'].innerHTML.includes('1030&nbsp;hPa') && s.els['wx-content'].innerHTML.includes('(996,6&nbsp;hPa am Platz)'), 'dieselben Zahlen in der Kachel QNH');
  rumpf.scrollTop = 40;
  s.zeige(platz(NOW, { temp_c: 33, qfe_hpa: 974.7 }), '', '');
  assert.ok(s.inhalt().includes('= 3.358 ft') && !s.inhalt().includes('642 ft') && !s.inhalt().includes('20:23 Uhr') && s.inhalt().includes('ohne Vergleichswert'), s.inhalt());
  assert.equal(s.els['da-modal-close'].fokus.length, 1, 'beim Nachführen bleibt der Fokus, wo er ist');
  assert.equal(rumpf.scrollTop, 40, 'beim Nachführen nicht springen');
  s.zeige('', '', '');
  assert.equal(s.inhalt(), 'Keine aktuellen Messwerte');
  s.taste('Escape');                                               // ohne Knopf (keine Kachel) ohne Fehler schliessen
  assert.ok(!s.offen());
  assert.deepEqual(s.warn, []);
});

test('Fenster: Rückfall im Minutentakt (Platzstation über 20 min alt) auf Möhlin; ein Fehler beim Zeichnen lässt keine alten Zahlen stehen', () => {
  const s = seite();
  s.zeige(platz(NOW - 2 * MIN), MOE_CSV, VQ_CSV);
  s.auf();
  s.t.wxPlatzAbgelaufen(NOW + 18 * MIN);
  assert.ok(s.inhalt().includes('Temperatur Platzstation'), 'mit 20 min gilt sie noch');
  s.t.wxPlatzAbgelaufen(NOW + 19 * MIN);
  s.knopf();
  assert.ok(s.inhalt().includes('Temperatur MeteoSchweiz Möhlin, 20:20 Uhr 4,6 °C') && s.inhalt().includes('= −658 ft') && !s.inhalt().includes('Platzstation'), s.inhalt());
  const c = s.els['wx-content'];
  let html = '';
  Object.defineProperty(c, 'innerHTML', { get: () => html, set: (v) => { if (/Dichteh/.test(v)) throw new Error('DOM kaputt'); html = v; } });
  s.zeige(platz(NOW), MOE_CSV, VQ_CSV);
  assert.ok(html.includes('Messwerte konnten nicht angezeigt werden.') && s.warn.length === 1, html);
  assert.equal(s.inhalt(), 'Keine aktuellen Messwerte');
});

test('Fenster: schliesst per ×, Knopf, Hintergrund und Escape, Fokus zurück auf den Knopf der Kachel', () => {
  const s = seite();
  s.zeige(platz(NOW), MOE_CSV, VQ_CSV);
  const klick = (id) => () => { assert.equal(s.els[id].lst.length, 1, id); s.els[id].lst[0](); };
  [klick('da-modal-close'), klick('da-modal-close2'), klick('da-modal .brf-modal-backdrop'), () => s.taste('Escape')].forEach((zu, i) => {
    s.auf();
    s.taste('Enter');
    assert.ok(s.offen(), 'andere Taste schliesst nicht');
    zu();
    assert.deepEqual([s.offen(), s.document.body.style.overflow], [false, '']);
    assert.deepEqual(s.els['da-hilfe'].fokus, new Array(i + 1).fill({ preventScroll: true }));
  });
  s.document.body.style.overflow = 'hidden';                       // geschlossen: Escape lässt die Sperre eines anderen Fensters stehen
  s.taste('Escape');
  assert.equal(s.document.body.style.overflow, 'hidden');
  s.auf();                                                         // und auch, wenn beide offen waren
  s.andere.offen = true;
  s.taste('Escape');
  assert.deepEqual([s.offen(), s.document.body.style.overflow], [false, 'hidden']);
});

test('Herkunft und Messzeit je Wert: echte Dateien über pickWx bis ins Fenster', () => {
  const uhr = (d) => d.toISOString().slice(11, 16), KACHEL_TXT = ', in der Kachel auf ganze hPa abgerundet ';
  function pruefe(name, dateien, quelle, zeiten, zeilen) {
    const s = seite();
    s.zeige(...dateien);
    s.auf();
    const w = s.t.wx();
    assert.deepEqual([w.quelle, uhr(w.zeit), uhr(w.zeitTemp), uhr(w.qnhZeit)], [quelle].concat(zeiten), name);
    zeilen.forEach((x) => assert.ok(s.inhalt().includes(x), name + ', fehlt: ' + x + '\n' + s.inhalt()));
    assert.ok(!('zeitTemp' in s.window.EDTR_WX), 'Schnittstelle für den Streckenrechner unverändert');
    assert.deepEqual(s.warn, [], name);
    return s.inhalt();
  }
  const T = NOW - 2 * MIN;
  pruefe('Möhlin', ['', MOE_CSV, VQ_CSV], 'moe', ['19:20', '19:20', '19:20'],
    ['QNH MeteoSchweiz Möhlin, 20:20 Uhr' + KACHEL_TXT + '1029,5 hPa', 'Temperatur MeteoSchweiz Möhlin, 20:20 Uhr 4,6 °C']);
  // Temperatur und QNH aus verschieden alten Zeilen, beide älter als der Wind
  pruefe('ältere Zeilen', ['', leer({ '19:20': ['tre200s0', 'pp0qnhs0'], '19:10': ['tre200s0'] }), VQ_BAS], 'moe', ['19:20', '19:00', '19:10'],
    ['QNH MeteoSchweiz Möhlin, 20:10 Uhr' + KACHEL_TXT + '1029,4 hPa', 'Temperatur MeteoSchweiz Möhlin, 20:00 Uhr 4,6 °C']);
  // Werte neuer als die Windzeile (Wind fehlt in den letzten zwei Zeilen): die Zeit des Windes steht nirgends
  const neu = pruefe('Wind älter', ['', leer({ '19:20': ['fu3010z0'], '19:10': ['fu3010z0'] }), VQ_BAS.split('\n').filter((l) => !l.startsWith('BAS;')).join('\n')], 'moe', ['19:00', '19:20', '19:20'],
    ['QNH MeteoSchweiz Möhlin, 20:20 Uhr', 'Temperatur MeteoSchweiz Möhlin, 20:20 Uhr']);
  assert.ok(!neu.includes('20:00'), neu);
  pruefe('Basel', ['', '', VQ_BAS], 'bas', ['19:20', '19:20', '19:20'],
    ['QNH MeteoSchweiz Basel/Binningen, 20:20 Uhr' + KACHEL_TXT + '1029,4 hPa', 'Temperatur MeteoSchweiz Basel/Binningen, 20:20 Uhr 4,6 °C']);
  // Platzstation: QNH aus dem Platzdruck, mit und ohne Vergleich mit Möhlin
  pruefe('Platz', [platz(T), MOE_CSV, VQ_CSV], 'platz', ['19:23', '19:23', '19:23'],
    ['QNH Platzstation, 20:23 Uhr, gerechnet aus 996,6 hPa am Platz' + KACHEL_TXT + '1030,48 hPa', 'Temperatur Platzstation, 20:23 Uhr 5,0 °C']);
  pruefe('Platz ungeprüft', [platz(T), '', VQ_BAS], 'platz', ['19:23', '19:23', '19:23'],
    ['QNH Platzstation, 20:23 Uhr, gerechnet aus 996,6 hPa am Platz, ohne Vergleichswert' + KACHEL_TXT + '1030,48 hPa']);
  // 998,0 hPa am Platz ergäbe 1031,92 hPa, 2,5 hPa neben Möhlin: QNH von dort, mit der Zeit seiner Zeile; Temperatur vom Platz
  const ab = pruefe('Abweichung', [platz(T, { qfe_hpa: 998 }), leer({ '19:20': ['pp0qnhs0'] }), VQ_BAS], 'platz', ['19:23', '19:23', '19:10'],
    ['QNH MeteoSchweiz Möhlin, 20:10 Uhr, weil die Platzstation 2,5 hPa abweicht' + KACHEL_TXT + '1029,4 hPa', 'Temperatur Platzstation, 20:23 Uhr 5,0 °C', '= −606 ft']);
  assert.ok(!ab.includes('998'), 'der verworfene Platzdruck steht nicht im Fenster');
  pruefe('ohne Platzdruck', [platz(T, { qfe_hpa: null }), MOE_CSV, VQ_CSV], 'platz', ['19:23', '19:23', '19:20'],
    ['QNH MeteoSchweiz Möhlin, 20:20 Uhr' + KACHEL_TXT + '1029,5 hPa', 'Temperatur Platzstation, 20:23 Uhr 5,0 °C', '= −608 ft']);
});

/* ── statische Prüfungen ── */
test('index.html: Fenster-Markup mit Fussnote, Nachführen in wxApply, Formel nur einmal', () => {
  const m = cut('  <div class="brf-modal" id="da-modal"', '\n  <footer>');
  assert.ok(m.startsWith('  <div class="brf-modal" id="da-modal" role="dialog" aria-modal="true" aria-label="Rechenweg Dichtehöhe">'), m);
  const note = text(m.slice(m.indexOf('<div class="brf-note">'), m.indexOf('<div class="brf-modal-actions">')));
  ['Exakte Rechnung nach ICAO-Standardatmosphäre für trockene Luft', 'E6B und den AFM-Tabellen', 'Feuchte Luft ist dünner', 'An Sommertagen liegt die wirkliche Dichtehöhe rund 150 bis 350 ft höher, an sehr schwülen Tagen bis 400 ft.',
   'gerundet angezeigt', 'Richtwert', 'ersetzt die Leistungsrechnung nach AFM nicht']
    .forEach((x) => assert.ok(note.includes(x), 'fehlt: ' + x + '\n' + note));
  const apply = cut('    function wxApply(', '\n    }\n');           // alle Wege: Abruf, Speicher, Rückfall im Minutentakt
  assert.ok(apply.indexOf('renderAll(el, wx);') > 0 && apply.endsWith('\n      }\n      if (daModalOpen()) renderDaModal();   // offenes Fenster zur Dichtehöhe mit den neuen Werten'),
    'erst die Kachel (auch nach einem Fehler), dann das Fenster: ' + apply);
  // 0.190263 steht dazu zweimal in qnhFromQfe (QNH aus dem Platzdruck)
  assert.deepEqual(['145442.16', '0.190263', '5.25588', '0.234969', '118.8'].map((x) => SRC.split(x).length - 1), [1, 3, 1, 1, 0], 'jede Konstante einmal, alte Formel weg');
  assert.ok(SRC.includes("      var qnhVal = qnhGanz !== null ? qnhGanz + '&nbsp;hPa' : '–';"), 'Kachel QNH und Faustformel mit demselben Wert');
  assert.equal(SRC.split('onclick="openDaModal()"').length - 1, 1);
});

test('Knopf: 18 px sichtbar, 32 px Trefffläche, ohne Einfluss auf die Höhe der Kachel', () => {
  const css = cut('    .da-hilfe {', '    .wx-updated {');
  assert.ok(css.includes('width: 18px; height: 18px; margin: -4px 0 -4px 6px; padding: 0;') && css.includes('border: 1px solid var(--accent)'), css);
  assert.ok(css.includes('-webkit-tap-highlight-color: transparent;'), css);
  assert.ok(css.includes(".da-hilfe::after { content: ''; position: absolute; top: -8px; right: -8px; bottom: -8px; left: -8px;"), css);
  assert.ok(SRC.includes('    .da-label { display: flex; align-items: center; }\n'));
});

test('Neuer Code: ES5 ohne Lookbehind, Pfeilfunktion, let/const, ?. und ??, kein ß', () => {
  [REIN, FENSTER, QNHGANZ, KACHEL, VERDRAHTUNG].forEach((c) => {
    assert.ok(!/\(\?<[=!]/.test(c) && !/=>|\b(?:let|const|class)\s+[A-Za-z_$]+\s*[={]|`|\.\.\./.test(c), c);
    assert.ok(!c.includes('?.') && !c.includes('??') && !c.includes('ß'), c);
  });
});
