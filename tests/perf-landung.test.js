// Landung klarer beschriftet (perf/perf-ui.js VERSION 5, 28.12.2026): "gesamt ab 15 m Höhe" statt «über 15 m» in Karte,
// Kurzzeile, Feststellung und Rechenweg, dazu im Rechenweg der Flug bis zum Aufsetzen. Das AFM misst die Rollstrecke der Landung immer
// gleich, die zweite Zahl enthält sie; das Raster rechnet das für alle Muster nach. Der Start bleibt, wie er war.
// Aufruf im Repo-Root: node --test
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const ui = require(path.join(ROOT, 'perf', 'perf-ui.js'));
const core = require(path.join(ROOT, 'perf', 'perf.js'));
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const LIST = ui.parseIndex(readJson('perf/aircraft/index.json')).list;
const AC = {};
LIST.forEach((a) => { AC[a.id] = readJson('perf/aircraft/' + a.id + '.json'); });
const AF = readJson('perf/airfields/edtr.json');
const NOW = Date.UTC(2026, 11, 28, 11, 0);
const wxOf = (over) => Object.assign({
  src: 'moe', srcLabel: 'MeteoSchweiz Möhlin (10 km)', time: NOW - 300000, ageMin: 5, stale: false,
  windKt: 10, windDir: 240, gustKt: 16, tempC: 15, dewC: 8, humPct: 63, qnhHpa: 1013.25, qfeHpa: 980.1, rainMmH: 0, rain1hMm: 0
}, over);
const ctxOf = (wx, over) => Object.assign({
  dataState: 'ready', list: LIST, aircraft: AC.p2008, airfield: AF, wx, nowMs: NOW, detailsOpen: false, afmTag: false
}, over);
// windstill, beide Pisten, Wind quer, 0 bis 45 kt Gegenwind (über 40 kt kein Wert)
const WINDS = [[null, 0], [242, 4], [62, 9], [230, 13.4], [152, 10], [242, 22], [242, 28], [242, 45]];
const MASSES = { p2008: ['', '577'], c172s: ['', '1100'] };
const GRID = [];
Object.keys(AC).forEach((id) => MASSES[id].forEach((mt) => [-8, 3.7, 15, 28.4].forEach((tempC) => [992.3, 1013.25, 1031].forEach((qnhHpa) =>
  WINDS.forEach(([windDir, windKt], i) => GRID.push([AC[id], wxOf({ tempC, qnhHpa, windDir, windKt, rain1hMm: i % 2 ? 0.6 : 0 }), mt]))))));

const TOTAL = 'gesamt ab<br>15&nbsp;m Höhe';
const COLS = '<tr class="perf-steps-cols"><td></td><th scope="col">Rollstrecke</th><th scope="col">' + TOTAL + '</th></tr>';
const COLS_START = '<tr class="perf-steps-cols"><td></td><th scope="col">Rollstrecke</th><th scope="col">über 15&nbsp;m</th></tr>';
const AIR = /<tr class="perf-steps-air"><th scope="row">davon Flug ab 15&nbsp;m Höhe bis zum Aufsetzen<\/th><td><\/td><td>([\d'.]+)&nbsp;m<\/td><\/tr><tr><td class="perf-steps-note" colspan="3">([^<]*)<\/td><\/tr>/g;
const count = (s, x) => s.split(x).length - 1;
const int = (s) => Number(s.replace(/['.]/g, ''));
function text(html) {
  return html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;|\u00a0/g, ' ').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
}
// Anzeige und dazu die Rechnung, die sie gezeigt hat (der erste Aufruf des Kerns; weitere sind Vergleiche)
function show(wx, over) {
  const orig = core.compute;
  let res = null;
  core.compute = function (ac, af, input) { const r = orig(ac, af, input); if (!res) res = r; return r; };
  let p;
  try { p = ui.renderParts(ctxOf(wx, over)); } finally { core.compute = orig; }
  return { kind: p.kind, body: p.body, teaser: p.teaser, res };
}
function rowOf(body, id, ph) {
  const a = body.indexOf('aria-label="Piste ' + id + '"');
  const b = body.slice(a, body.indexOf('</section>', a));
  const m = new RegExp('<tr><th scope="row"[^>]*>' + ph + '\\b.*?</tr>').exec(b);
  assert.ok(a > 0 && m, 'Zeile ' + ph + ' Piste ' + id);
  return { row: m[0], block: b };
}
// Blöcke einer Phase im Rechenweg
const calcBlocks = (body, ph) => body.split('<tbody><tr class="perf-steps-ph">').slice(1)
  .filter((x) => x.startsWith('<th colspan="3" scope="rowgroup">' + ph)).map((x) => x.slice(0, x.search(/<\/tbody>(?:$|<\/table>(?!<\/td>|<table class="perf-afm"))/)));
// Anteil, mit dem die Regeln des AFM den Flug (gesamt − Rollstrecke) ändern, nur aus den Flugzeugdaten: ein Abzug in m und
// ein Zuschlag aus der Rollstrecke wirken auf beide Strecken gleich und lassen ihn, wie er ist. Dazu die Namen der Schritte.
function share(chart, p, tempC, paFt) {
  let f = 1;
  const by = [], cs = chart.corrections, kt = p.wind.kt;
  const alt = cs.find((c) => c.kind === 'altitudeRule'), tmp = cs.find((c) => c.kind === 'temperatureRule');
  if (alt) {
    const pa = Math.max(0, paFt), a = 1 + alt.percentPer1000ft * pa / 100000;
    const t = 1 + tmp.percentPer10C * Math.max(0, tempC - (15 - 0.00198 * pa)) / 1000;
    f *= a * t;
    if (a * t > 1) by.push('die Faustregel');
  }
  const hw = cs.find((c) => c.kind === 'headwind');
  let w = 1;
  if (hw && kt > 0 && hw.type === 'percentPer') w = 1 - Math.floor(-hw.percent * kt / hw.per + 1e-9) / 100;
  if (hw && kt > 0 && hw.type === 'factorTable') {
    const i = hw.points.findIndex((x) => x[0] >= kt);
    if (i < 0) w = hw.points[hw.points.length - 1][1];
    else { const [x0, y0] = hw.points[i - 1], [x1, y1] = hw.points[i]; w = Math.ceil((y0 + (kt - x0) * (y1 - y0) / (x1 - x0)) * 1000 - 1e-9) / 1000; }
  }
  if (w !== 1) by.push('den Gegenwind');
  f *= w;
  const s = p.surface && cs.find((c) => c.kind === 'surface' && c.surface === p.surface.surface);
  if (s && s.type === 'percentOfEach') { f *= 1 + s.percent / 100; by.push('den Zuschlag für Gras'); }
  cs.filter((c) => c.kind === 'factor' && c.when === 'always').forEach((c) => { f *= c.factor; by.push('den Faktor'); });
  if (by.length && p.unit === 'ft') by.push('die Umrechnung in Meter');
  return { f: f * (p.unit === 'ft' ? 0.3048 : 1), by };
}
const list = (a) => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' und ' + a[a.length - 1]);

test('Raster über alle Muster: Flug + Rollstrecke = gesamt, gleiche Rollstrecke in beiden Werten nachgerechnet, Beschriftung je Phase', () => {
  const seen = {};
  GRID.forEach(([ac, wx, massText]) => {
    const s = show(wx, { aircraft: ac, massText, detailsOpen: true });
    if (s.kind !== 'result') return;
    const label = [ac.id, massText, wx.tempC, wx.qnhHpa, wx.windDir, wx.windKt].join(' ');
    const n = seen[ac.id] = seen[ac.id] || { ok: 0, none: 0, noTable: 0, amber: 0 };
    const rws = s.res.runways.filter((r) => r.computed);
    const land = calcBlocks(s.body, 'Landung'), start = calcBlocks(s.body, 'Start');
    assert.ok(land.length === rws.length || land.length === 1, label);
    assert.ok(start.length >= land.length, label);          // die Maule hat mehrere Starttabellen je Piste
    // Start: nichts von der neuen Beschriftung
    start.forEach((x) => assert.ok(!x.includes('gesamt') && !x.includes(COLS) && !x.includes('perf-steps-air') && !x.includes('Rollstrecke ist in beiden'), label));
    rws.forEach((rw, i) => {
      const p = rw.landing, calc = land[land.length === 1 ? 0 : i], chart = ac.charts.landing;
      const st = rowOf(s.body, rw.id, 'Start'), ld = rowOf(s.body, rw.id, 'Landung');
      assert.ok(!st.row.includes('perf-td-sub') && !st.row.includes('gesamt'), label);
      assert.equal(count(ld.row, '<span class="perf-td-sub">' + TOTAL + '</span>'), p.ok ? 1 : 0, label + ': Zusatz nur mit Zahl');
      assert.equal(count(ld.block, 'Landung: Gesamtstrecke ab 15&nbsp;m Höhe länger als '), p.ok && p.exceeds.overObstacle && !p.exceeds.groundRoll ? 1 : 0, label);
      assert.ok(!/Landung: (Strecke )?über 15/.test(ld.block), label);
      if (!p.lookup) {
        n.noTable++;
        assert.ok(!calc.includes('perf-steps-cols') && !calc.includes('perf-steps-air') && !calc.includes('gesamt'), label + ': ohne Tabelle nichts');
        return;
      }
      assert.ok(count(calc, COLS) >= 1 && !calc.includes(COLS_START), label + ': Spaltentitel der Landung');
      if (p.lookup.point) assert.ok(!calc.includes('AFM-Tabelle in '), label);
      else assert.equal(count(calc, 'AFM-Tabelle in ' + p.unit + ': oben Rollstrecke, unten gesamt ab 15&nbsp;m Höhe, blau die Eingabe'), 1, label + ': Legende');
      assert.ok(!calc.includes('über 15'), label);
      const air = [...calc.matchAll(AIR)];
      if (!p.ok) {
        n.none++;
        assert.ok(air.length === 0 && !calc.includes('davon Flug') && !calc.includes('Die Rollstrecke ist'), label + ': kein Wert, kein Flug');
        return;
      }
      n.ok++;
      if (p.exceeds.overObstacle) n.amber++;
      // Summe mit den angezeigten Zahlen
      const fin = /aufgerundet<\/th><td>([\d'.]+)&nbsp;m<\/td><td>([\d'.]+)&nbsp;m<\/td><\/tr>/.exec(calc);
      assert.equal(air.length, 1, label);
      assert.equal(int(fin[1]) + int(air[0][1]), int(fin[2]), label + ': Flug + Rollstrecke = gesamt');
      assert.deepEqual([int(fin[1]), int(fin[2])], [p.m.groundRoll, p.m.overObstacle], label);
      // Dieselbe Rollstrecke: was nach allen Schritten neben ihr übrig bleibt, ist der Flug der Tabelle mal dem Anteil
      const tab = p.lookup.values.overObstacle - p.lookup.values.groundRoll;
      const x = share(chart, p, wx.tempC, s.res.pressureAltitudeTableFt === undefined ? s.res.pressureAltitudeFt : s.res.pressureAltitudeTableFt);
      assert.ok(Math.abs(p.meters.overObstacle - p.meters.groundRoll - tab * x.f) < 1e-6, label + ': ' + (p.meters.overObstacle - p.meters.groundRoll) + ' statt ' + tab * x.f);
      assert.ok(Math.abs(int(air[0][1]) - tab * x.f) < 1 + 1e-9, label + ': nur gerundet');
      const whole = Math.abs(tab - Math.round(tab)) < 1e-6;
      assert.equal(text(air[0][2]), 'Die Rollstrecke ist in beiden Werten dieselbe.' + (x.by.length ? (p.lookup.point ? ' Laut AFM' : ' Laut AFM-Tabelle') + ' sind es ' + (whole ? '' : 'rund ') +
        ui.fmtInt(Math.round(tab)) + ' ' + p.unit + ' Flug, danach geändert durch ' + list(x.by) + '.' : ''), label);
    });
    // Kurzzeile: «über 15 m» nur beim Start, "gesamt" nur bei der Landung
    const t = text(s.teaser), i = t.indexOf('Landung'), k = i < 0 ? t.length : i;   // ohne Landetabelle kein Wort «Landung»
    assert.ok((i > 0 || !rws[0].landing.lookup) && !/über 15/.test(t.slice(k)) && !/[Gg]esamt/.test(t.slice(0, k)), label + ': ' + t);
  });
  STATS(seen);
});

// Lage der Spaltentitel (VERSION 6): Zeilen eines Blocks als Folge, A = Ausschnitt, T = Titel, W = Zeile mit zwei Werten,
// E = Ergebnis, F = Flug, N = Text oder «kein Wert». Der Ausschnitt mit seiner eigenen Tabelle ist eine einzige Zeile.
function folge(block, cols, label) {
  const rows = block.replace(/<tr class="perf-steps-afm">.*?<\/table><\/td><\/tr>/g, '<tr class="A"></tr>').match(/<tr.*?<\/tr>/g);
  return rows.map((r) => {
    if (r === '<tr class="A"></tr>') return 'A';
    if (r.includes('perf-steps-cols')) { assert.equal(r, cols, label); return 'T'; }
    if (r.includes('perf-steps-res')) return 'E';
    if (r.includes('perf-steps-air')) return 'F';
    if (/^<tr[^>]*><th scope="row">[^<]*<\/th><td>[^<]+<\/td><td>[^<]+<\/td><\/tr>$/.test(r)) return 'W';
    assert.ok(/colspan="[23]"/.test(r), label + ': ' + r);
    return 'N';
  }).join('');
}

test('Rechenweg: Spaltentitel direkt über der ersten Wertzeile nach jedem Ausschnitt, bei Start und Landung, sonst nirgends', () => {
  const seen = {};
  GRID.forEach(([ac, wx, massText]) => {
    const s = show(wx, { aircraft: ac, massText, detailsOpen: true });
    if (s.kind !== 'result') return;
    const label = [ac.id, massText, wx.tempC, wx.qnhHpa, wx.windDir, wx.windKt].join(' ');
    assert.ok(!s.body.includes('<table class="perf-steps"><thead>'), label + ': kein Titel mehr über dem Kopf der Phase');
    [['Start', COLS_START], ['Landung', COLS]].forEach(([ph, cols]) => calcBlocks(s.body, ph).forEach((b) => {
      const z = folge(b, cols, label + ' ' + ph);
      seen[z] = (seen[z] || 0) + 1;
      if (!/[WE]/.test(z)) { assert.ok(!/[AT]/.test(z), label + ': ohne Werte kein Titel: ' + z); return; }
      // Titel genau dort, wo seit Beginn bzw. seit dem letzten Ausschnitt die erste Wertzeile kommt
      let titel = false;
      z.split('').forEach((c, i) => {
        if (c === 'A') titel = false;
        else if (c === 'T') { assert.ok(!titel && z[i + 1] === 'W', label + ' ' + ph + ': Titel ohne Wertzeile darunter: ' + z); titel = true; }
        else if (c !== 'N') assert.ok(titel, label + ' ' + ph + ': Wert ohne Titel: ' + z);
      });
    }));
  });
  assert.ok(Object.keys(seen).length >= 5, JSON.stringify(seen));
});

test('Gestaltung: Zahlen der Landung auf einer Linie, Zusatz klein, Spaltentitel dürfen umbrechen', () => {
  assert.ok(ui.CSS.includes('.perf-table tbody tr:last-child > * { vertical-align: baseline; }'));
  assert.ok(/\.perf-td-sub \{[^}]*display: block;[^}]*\}/.test(ui.CSS));
  assert.ok(/\.perf-steps \.perf-steps-cols th \{[^}]*white-space: normal/.test(ui.CSS));
});

function STATS(seen) {
  assert.deepEqual(Object.keys(seen).sort(), ['c172s', 'p2008']);
  ['c172s', 'p2008'].forEach((id) => assert.ok(seen[id].ok >= 60 && seen[id].none >= 10 && seen[id].noTable === 0 && seen[id].amber >= 60, id + ' ' + JSON.stringify(seen[id])));
}

test('Referenzfall P2008 Piste 24: Karte, Kurzzeile und Rechenweg der Landung wörtlich, Start unverändert', () => {
  const s = show(wxOf(), { detailsOpen: true });
  assert.equal(text(rowOf(s.body, '24', 'Start').row), 'Start 205 m 393 m 575 m');
  assert.equal(text(rowOf(s.body, '24', 'Landung').row), 'Landung 239 m 589 m gesamt ab 15 m Höhe 405 m');
  assert.ok(s.body.includes('<div class="perf-finding perf-amber">Landung: Gesamtstrecke ab 15&nbsp;m Höhe länger als verfügbar.</div>'));
  assert.ok(s.teaser.endsWith('<span class="perf-nw">gesamt <b class="perf-amber">589&nbsp;m</b><span class="perf-sr"> (Gesamtstrecke ab 15\u00a0m Höhe länger als verfügbar)</span></span></span></span>'), s.teaser);
  assert.ok(text(calcBlocks(s.body, 'Landung')[0]).endsWith('aufgerundet 239 m 589 m davon Flug ab 15 m Höhe bis zum Aufsetzen 350 m ' +
    'Die Rollstrecke ist in beiden Werten dieselbe. Laut AFM-Tabelle sind es 209 m Flug, danach geändert durch den Faktor.'));
});

test('Druckfehler im AFM: die Gesamtstrecke heisst bei der Landung wie in der Karte, beim Start weiter «über 15 m»', () => {
  const dev = (phase, output) => ({ phase, output, page: '5-1', pressureAltitudeFt: 1000, temperatureC: 0, massKg: 650, unit: 'm', printed: 111, used: 222 });
  const ac = JSON.parse(JSON.stringify(AC.p2008));
  ac.afmDeviations = [dev('takeoff', 'overObstacle'), dev('landing', 'overObstacle'), dev('landing', 'groundRoll')];
  const t = text(show(wxOf(), { aircraft: ac, detailsOpen: true }).body);
  const all = [...t.matchAll(/0 °C: (.*?) gedruckt 111 m \(Druckfehler\), gerechnet mit 222 m/g)].map((m) => m[1]);
  assert.deepEqual(all, ['über 15 m', 'gesamt ab 15 m Höhe', 'Rollstrecke']);
});
