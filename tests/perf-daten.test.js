// Daten wörtlich (Stand 01.12.2026, Cessna 172S seit 05.12.2026): Platz EDTR, Flugzeugliste und Tecnam P2008JC (D-ENNX).
// Die Cessna 172S (D-ELSH) prüft Zelle für Zelle tests/perf-c172s.test.js; hier ihre Texte (texte.json). Geprüft werden die Zahlen
// gegen unabhängige Angaben (Platz: DFS-Flugplatzkarte und Sichtflugkarte vom 13 NOV 2025 laut Faktenblatt; Muster:
// Supplement S9 des AFM), die Texte Zeichen für Zeichen gegen tests/fixtures/texte.json und der Inhalt von p2008.json
// gegen die Vorlage im zweiten Dashboard-Repo (einzige Änderung sources.afm.applicabilityDe, Plan Abschnitt 5).
// Die Tabellenwerte Zelle für Zelle prüft tests/perf-interpolation.test.js (Abschrift in tests/helpers/p2008-hand.js),
// die Spalte ISA tests/fixtures/p2008_isa.json. Wer eine Datendatei ändert, muss die Abschriften bewusst nachführen.
// Aufruf im Repo-Root: node --test
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = path.join(__dirname, '..');
const core = require(path.join(ROOT, 'perf', 'perf.js'));
function readJson(rel) {
  const buf = fs.readFileSync(path.join(ROOT, rel));
  return { buf, data: JSON.parse(buf.toString('utf8')) };
}
const TEXTE = readJson('tests/fixtures/texte.json').data;
const INDEX = readJson('perf/aircraft/index.json').data;
const AF = readJson('perf/airfields/edtr.json').data;
const AC = readJson('perf/aircraft/p2008.json').data;

const FILES = ['perf/aircraft/index.json', 'perf/aircraft/p2008.json', 'perf/aircraft/c172s.json', 'perf/airfields/edtr.json',
  'tests/fixtures/texte.json', 'tests/fixtures/p2008_isa.json', 'tests/fixtures/c172s_de.json', 'tests/fixtures/c172s_en.json'];

test('Daten: JSON ohne BOM und nur mit LF, alle Dateien vorhanden', () => {
  FILES.forEach((rel) => {
    const { buf } = readJson(rel);
    assert.ok(!(buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf), rel + ' hat ein BOM');
    assert.ok(!buf.includes(13), rel + ' enthält CR');
    assert.equal(buf[buf.length - 1], 10, rel + ': LF am Schluss');
  });
  // nur die erwarteten Datendateien (zwei Muster, ein Platz)
  assert.deepEqual(fs.readdirSync(path.join(ROOT, 'perf', 'aircraft')).sort(), ['c172s.json', 'index.json', 'p2008.json']);
  assert.deepEqual(fs.readdirSync(path.join(ROOT, 'perf', 'airfields')).sort(), ['edtr.json']);
});

test('Daten wörtlich: Platz EDTR – 925 ft, Pisten 06/24 rechtweisend 062°/242° (missweisend 058°/238°, VAR 4° E), Gras, TORA 510/575 m, LDA je 405 m', () => {
  // DFS-Flugplatzkarte EDTR (13 NOV 2025): ELEV 925 ft, RWY 06 (058 MAG) / 24 (238 MAG), 730 × 30 m Gras, 2000 kg MPW,
  // TORA 06 510 m, TORA 24 575 m, LDA 06 405 m, LDA 24 405 m; Sichtflugkarte: VAR 4° E
  const elevFt = 925, varE = 4;
  const rwys = [['06', 58, 510, 405], ['24', 238, 575, 405]];
  assert.deepEqual(core.validateAirfield(AF), { ok: true, errors: [] });
  assert.deepEqual([AF.schema, AF.icao, AF.elevation], [2, 'EDTR', { value: elevFt, unit: 'ft' }]);
  assert.deepEqual(AF.runways, rwys.map(([id, mag, tora, lda]) => ({
    id, bearingTrue: mag + varE, bearingMag: mag, surface: 'grass',
    takeoffAvailable: { value: tora, unit: 'm' }, landingAvailable: { value: lda, unit: 'm' }
  })));
  // Plausibilität: Gegenrichtungen, verfügbare Längen nicht länger als die Piste (730 m)
  assert.equal(AF.runways[1].bearingTrue - AF.runways[0].bearingTrue, 180);
  AF.runways.forEach((r) => assert.ok(r.takeoffAvailable.value <= 730 && r.landingAvailable.value <= r.takeoffAvailable.value, r.id));
  assert.deepEqual(Object.keys(AF).sort(), ['arp', 'dimensions', 'elevation', 'icao', 'name', 'remarks', 'runways', 'schema', 'source', 'strength', 'variation']);
  // die Warnung zur Winde steht in den Platzdaten (Plan Abschnitt 5)
  assert.ok(AF.remarks.some((r) => r.includes('Warnblinkleuchte der Winde')));
});

test('Daten wörtlich: Flugzeugliste – Tecnam P2008JC (D-ENNX) und Cessna 172S (D-ELSH), Standard p2008', () => {
  assert.deepEqual(INDEX, {
    schema: 2, default: 'p2008',
    aircraft: [
      { id: 'p2008', label: 'Tecnam P2008JC', registrations: ['D-ENNX'], file: 'p2008.json' },
      { id: 'c172s', label: 'Cessna 172S', registrations: ['D-ELSH'], file: 'c172s.json' }
    ]
  });
});

test('Daten wörtlich: Tecnam P2008JC – Schema, Gewichte, Achsen, Ablesung und Korrekturen nach Supplement S9', () => {
  assert.deepEqual(core.validateAircraft(AC), { ok: true, errors: [] });
  assert.deepEqual([AC.schema, AC.id, AC.label, AC.mass, AC.massLanding], [2, 'p2008', 'Tecnam P2008JC', { kg: 650, lb: 1433 }, undefined]);
  const PA = [0, 1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000, 10000];
  const axes = [
    { quantity: 'pressureAltitude', unit: 'ft', values: PA, read: 'linear', below: 'lowest', above: 'none' },
    { quantity: 'temperature', unit: 'degC', values: [-25, 0, 25, 50], read: 'linear', below: 'lowest', above: 'none' }
  ];
  const outputs = [{ id: 'groundRoll', unit: 'm' }, { id: 'overObstacle', unit: 'm' }];
  const tables = [AC.charts.takeoff.table].concat(AC.charts.takeoff.lowerWeights.map((e) => e.table), [AC.charts.landing.table]);
  tables.forEach((t, i) => {
    assert.deepEqual([t.type, t.axes, t.outputs, t.obstacle], ['grid', axes, outputs, { value: 50, unit: 'ft' }], 'Tabelle ' + i);
  });
  assert.deepEqual(AC.charts.takeoff.lowerWeights.map((e) => [e.mass, e.ref]),
    [[{ kg: 600, lb: 1323 }, { figure: 'Section 5, Ziffer 7', page: 'MT5-8' }], [{ kg: 550, lb: 1213 }, { figure: 'Section 5, Ziffer 7', page: 'MT5-9' }]]);
  assert.deepEqual([AC.charts.takeoff.massRead, AC.charts.landing.massRead, AC.charts.landing.lowerWeights], ['linear', undefined, undefined]);
  assert.deepEqual(AC.charts.takeoff.corrections, [
    { kind: 'headwind', type: 'absolutePer', amount: -5, amountUnit: 'm', per: 1, unit: 'kt' },
    { kind: 'factor', when: 'always', factor: 1.1, minimum: false, labelDe: 'Faktor für Abweichungen im Betrieb', refDe: 'NOTE, MT5-7' }
  ]);
  assert.deepEqual(AC.charts.landing.corrections, [
    { kind: 'headwind', type: 'absolutePer', amount: -4, amountUnit: 'm', per: 1, unit: 'kt' },
    { kind: 'factor', when: 'always', factor: 1.67, minimum: false, labelDe: 'Faktor für Abweichungen im Betrieb', refDe: 'NOTE, MT5-14' }
  ]);
  ['takeoff', 'landing'].forEach((ph) => assert.deepEqual(AC.charts[ph].base, { surface: 'grass', surfaceCondition: 'dry' }, ph));
  // keine Nässeregel und keine Rückenwindregel (das AFM nennt für nasses Gras nichts, Rückenwind wird nicht gerechnet)
  assert.equal(AC.wetNoteDe, undefined);
  ['takeoff', 'landing'].forEach((ph) => assert.ok(!AC.charts[ph].corrections.some((c) => c.when === 'wet' || c.kind === 'surface'), ph));
});

test('Daten: p2008.json ist die Vorlage, einzige Änderung sources.afm.applicabilityDe (Fingerabdruck)', () => {
  // Fingerabdruck: SHA-256 von JSON.stringify der Vorlage perf/aircraft/p2008.json im zweiten Dashboard-Repo (Git-Stand
  // vom 01.12.2026), gerechnet am 01.12.2026. Setzt man den alten Text der Anwendbarkeit wieder ein, muss die Datei
  // genau die Vorlage ergeben: Keine Tabellenzahl, kein Gewicht und kein anderer Text darf sich geändert haben.
  const OLD = 'Handbuch der baugleichen HB-KMG, HB-KMH und HB-KMX. Die vorliegende Kopie nennt weder Seriennummer noch Kennzeichen, ' +
    'und die Liste der Supplemente (S. 9-3) ist nicht angekreuzt. Am 20.11.2026 bestätigt: Alle drei haben das Supplement S9 (Propeller MTV-34, MTOW 650 kg).';
  const copy = JSON.parse(JSON.stringify(AC));
  assert.equal(copy.sources.afm.applicabilityDe, 'Handbuch der D-ENNX (LSG Südwest). Am 01.12.2026 bestätigt: Supplement S9 (Propeller MTV-34, MTOW 650 kg).');
  copy.sources.afm.applicabilityDe = OLD;
  const sha = crypto.createHash('sha256').update(JSON.stringify(copy)).digest('hex');
  assert.equal(sha, 'c50a6336a6ebe9ff2afb6a3d539d4be7df5676db1e5c0749927a81973eb8464f');
});

// Zeichenketten einer Datei mit Pfad, z. B. «charts.takeoff.notesDe[0]»
function strings(o, p, out) {
  if (typeof o === 'string') out[p] = o;
  else if (Array.isArray(o)) o.forEach((v, i) => strings(v, p + '[' + i + ']', out));
  else if (o && typeof o === 'object') Object.keys(o).forEach((k) => strings(o[k], p ? p + '.' + k : k, out));
  return out;
}

test('Daten: alle Texte der Flugzeug-, Listen- und Platzdateien wörtlich (Abschrift tests/fixtures/texte.json)', () => {
  // Wer eine Datei ändert, muss die Abschrift bewusst nachführen; ein neues Muster der Auswahl braucht ebenfalls eine.
  const files = INDEX.aircraft.map((e) => 'perf/aircraft/' + e.file).concat(['perf/aircraft/index.json', 'perf/airfields/edtr.json']);
  assert.deepEqual(Object.keys(TEXTE).sort(), files.slice().sort(), 'Abschrift je Datei');
  files.forEach((f) => assert.deepEqual(strings(readJson(f).data, '', {}), TEXTE[f], f));
  // Anwendbarkeit: D-ENNX mit Supplement S9; keine Schweizer Kennzeichen und keine Namen der anderen Plätze in den Daten
  const ap = TEXTE['perf/aircraft/p2008.json']['sources.afm.applicabilityDe'];
  ['D-ENNX', 'LSG Südwest', 'Supplement S9', 'MTV-34', '650 kg', '01.12.2026'].forEach((s) => assert.ok(ap.includes(s), s));
  files.forEach((f) => {
    const raw = fs.readFileSync(path.join(ROOT, f), 'utf8');
    ['HB-', 'LSZK', 'Speck', 'EDSF', 'Hotzenwald', 'FGZO', 'Dübendorf', 'Fehraltorf'].forEach((w) => assert.ok(!raw.includes(w), f + ' enthält ' + w));
  });
});
