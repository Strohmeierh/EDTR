// Tests für die Kurzzeile unter der Briefing-Ampel der EDTR-Seite (perf/perf-ui.js: renderParts). Sie zeigt Muster,
// Piste und die Rollstrecke für Start und Landung; die Farbe der Zahl folgt dem schlimmsten Fall der Karte (rot:
// Rollstrecke länger als verfügbar, amber: nur die Strecke über 15 m). Bei amber steht die Strecke über 15 m dabei,
// ebenfalls amber («Landung 239 m, über 15 m 589 m», wie VERSION 10 des zweiten Dashboard-Repos); beim P2008 an EDTR ist
// das für die Landung der Normalfall (LDA 405 m, Befund B1). Fehlt die Landung im AFM: «Landung –». Keine
// Vorbehaltszeilen; Zahlen nur, wenn die Karte Pistenblöcke zeigt. Eine Rechnung (core.compute höchstens einmal), zwei
// Darstellungen. Den Browserteil prüft tests/perf-ui.test.js, die Lage der Box in index.html tests/seite.test.js.
// Sollwerte aus der Handrechnung (tests/perf-edtr-daten.test.js, Fall A und B), nicht aus dem Rechenkern.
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
const P2008 = readJson('perf/aircraft/p2008.json');
const AF = readJson('perf/airfields/edtr.json');
const LIST = ui.parseIndex(readJson('perf/aircraft/index.json')).list;
const clone = (o) => JSON.parse(JSON.stringify(o));

// 01.12.2026, 11:00 Uhr in Herten (MEZ)
const NOW = Date.UTC(2026, 11, 1, 10, 0);
const MIN = 60000;
const SR_RED = 'Rollstrecke länger als verfügbar';
const SR_AMBER = 'länger als verfügbar';
const SR_AMBER_LDG = 'Gesamtstrecke ab 15\u00a0m Höhe länger als verfügbar';

// Referenzfall: QNH 1013,25 (Druckhöhe 925 ft), 15 °C, 240° / 10 kt (Piste 24 mit 9 kt), kein Regen
function wxMoe(over) {
  return Object.assign({
    src: 'moe', srcLabel: 'MeteoSchweiz Möhlin (10 km)', time: NOW - 5 * MIN, ageMin: 5, stale: false,
    windKt: 10, windDir: 240, gustKt: 16, tempC: 15, dewC: 8, humPct: 63, qnhHpa: 1013.25, qfeHpa: 980.1, rainMmH: 0, rain1hMm: 0
  }, over);
}
// afmTag: false ausdrücklich, damit diese Tests nicht von der ausgelieferten Stellung TEASER_AFM_TAG abhängen
function ctxOf(wx, over) {
  return Object.assign({ dataState: 'ready', list: LIST, aircraft: P2008, airfield: AF, wx, nowMs: NOW, detailsOpen: false, afmTag: false }, over);
}
const parts = (wx, over) => ui.renderParts(ctxOf(wx, over));
function text(html) {
  return html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ');
}
const visible = (html) => html.replace(/<span class="perf-sr">[^<]*<\/span>/g, '');
// Text wie gelesen: das Komma hinter der Rollstrecke (amber) steht im HTML direkt hinter </b>
const plain = (html) => text(html).replace(/ ,/g, ',').trim();
// Elemente des Flex-Behälters als [Klasse, sichtbarer Text, HTML]; ausserhalb der Elemente steht nichts
function items(teaser) {
  const out = [];
  let depth = 0, start = 0, m;
  const re = /<(\/?)span\b[^>]*>/g;
  while ((m = re.exec(teaser))) {
    if (!m[1]) {
      if (depth === 0) start = m.index;
      depth++;
    } else if (--depth === 0) {
      const html = teaser.slice(start, re.lastIndex);
      out.push([/^<span class="([^"]+)"/.exec(html)[1], plain(visible(html)), html]);
    }
  }
  assert.equal(depth, 0, 'span nicht geschlossen: ' + teaser);
  assert.equal(out.map((x) => x[2]).join(''), teaser, 'Text ausserhalb der Elemente: ' + teaser);
  return out;
}
const pairs = (teaser) => items(teaser).map((x) => [x[0], x[1]]);
// Lesbare Form mit Farbmarken: [amber]/[red] vor der Zahl, [nov] vor «kein Wert»; ohne Hinweiswörter
function marked(teaser) {
  return items(visible(teaser)).map(([cls, , html]) => cls + ': ' +
    plain(html.replace(/<b class="perf-(amber|red)">/g, '[$1]').replace(/<span class="perf-nov">/g, '[nov]')));
}
const HEAD = 'perf-t-head: ';
const roll = (s, l) => 'perf-t-row: Rollstrecke: Start ' + s + ' · Landung ' + l;
function airfield(len) {
  const af = clone(AF);
  af.runways.forEach((r) => { r.takeoffAvailable.value = len; r.landingAvailable.value = len; });
  return af;
}
function block(html, id) {
  const start = html.indexOf('<section class="perf-block" aria-label="Piste ' + id + '">');
  return start < 0 ? null : html.slice(start, html.indexOf('</section>', start) + 10);
}

test('Kurzzeile mit Ergebnis: Kopf und Rollstrecke, Landung amber mit Strecke über 15 m (Referenzfall, Handrechnung)', () => {
  // Piste 24, 9 kt aus Möhlin angerechnet: Start 205/393 m (TORA 575), Landung 239/589 m (LDA 405: über 15 m zu lang)
  assert.deepEqual(marked(parts(wxMoe()).teaser), [HEAD + 'Tecnam P2008JC · Piste 24 · Wind Möhlin', roll('205 m', '[amber]239 m, gesamt [amber]589 m')]);
  // eingegebenes Gewicht im Kopf (nur wenn es vom Höchstgewicht abweicht); 620 kg: Start 179/348 m
  assert.deepEqual(marked(parts(wxMoe(), { massText: '620' }).teaser),
    [HEAD + 'Tecnam P2008JC · 620 kg · Piste 24 · Wind Möhlin', roll('179 m', '[amber]239 m, gesamt [amber]589 m')]);
  assert.equal(items(parts(wxMoe(), { massText: '650' }).teaser)[0][1], 'Tecnam P2008JC · Piste 24 · Wind Möhlin');
  // windstill und ohne Richtung: beide Pisten, Wort im Kopf (Start 255/443 m, Landung 300/649 m)
  assert.deepEqual(marked(parts(wxMoe({ windKt: 0.6 })).teaser), [HEAD + 'Tecnam P2008JC · windstill', roll('255 m', '[amber]300 m, gesamt [amber]649 m')]);
  assert.equal(items(parts(wxMoe({ windDir: null, windKt: 2 })).teaser)[0][1], 'Tecnam P2008JC · ohne Windrichtung');
  assert.equal(items(parts(wxMoe({ windDir: 152, windKt: 12 })).teaser)[0][1], 'Tecnam P2008JC · Wind quer');
  // Wind nicht angerechnet (Schalter USE_REMOTE_WIND false): beide Pisten ohne Wind, Wort im Kopf
  assert.deepEqual(marked(parts(wxMoe(), { remoteWind: false }).teaser),
    [HEAD + 'Tecnam P2008JC · Wind nicht angerechnet', roll('255 m', '[amber]300 m, gesamt [amber]649 m')]);
});

test('Farben nach dem schlimmsten Fall der Karte: rot (Rollstrecke), amber mit Strecke über 15 m, Hinweiswort hinter der zu langen Zahl', () => {
  // 250 m verfügbar: Start 205/393 und Landung 239/589 → beide amber, je mit der Strecke über 15 m
  const H24 = HEAD + 'Tecnam P2008JC · Piste 24 · Wind Möhlin';
  let p = parts(wxMoe(), { airfield: airfield(250) });
  assert.deepEqual(marked(p.teaser), [H24, roll('[amber]205 m, über 15 m [amber]393 m', '[amber]239 m, gesamt [amber]589 m')]);
  assert.ok(p.teaser.includes('<span class="perf-t-ph"><span class="perf-nw">Start <b class="perf-amber">205&nbsp;m</b>,</span> ' +
    '<span class="perf-nw">über 15&nbsp;m <b class="perf-amber">393&nbsp;m</b><span class="perf-sr"> (' + SR_AMBER + ')</span></span></span>'), p.teaser);
  assert.ok(p.body.includes('<span class="perf-amber">393&nbsp;m</span>') && p.body.includes('<span class="perf-amber">589&nbsp;m</span>'), 'Karte amber');
  // 220 m: Start amber (205 ≤ 220, 393 > 220), Landung rot (239 > 220) ohne Strecke über 15 m
  p = parts(wxMoe(), { airfield: airfield(220) });
  assert.deepEqual(marked(p.teaser), [H24, roll('[amber]205 m, über 15 m [amber]393 m', '[red]239 m')]);
  assert.ok(p.teaser.includes('<span class="perf-nw">Landung <b class="perf-red">239&nbsp;m</b><span class="perf-sr"> (' + SR_RED + ')</span></span>'), p.teaser);
  assert.ok(p.body.includes('<span class="perf-red">239&nbsp;m</span>') && p.body.includes('Landung: Rollstrecke länger als verfügbar.'));
  // 200 m: beide rot
  p = parts(wxMoe(), { airfield: airfield(200) });
  assert.deepEqual(marked(p.teaser), [H24, roll('[red]205 m', '[red]239 m')]);
  // genug Platz: keine Farbe, kein Hinweiswort, kein «über 15 m»
  p = parts(wxMoe(), { airfield: airfield(700) });
  assert.ok(!p.teaser.includes('perf-red') && !p.teaser.includes('perf-amber') && !p.teaser.includes('perf-sr') && !p.teaser.includes('über 15'), p.teaser);
});

test('Mehrere Pisten mit Gegenwind: «bis» für die Rollstrecke, Strecke über 15 m nur von den Pisten, die überschreiten', () => {
  // Testplatz mit einer dritten Piste 33 (330°, TORA 398 m, LDA 300 m). Wind 300° / 10 kt: Piste 24 cos 58° → 5 kt,
  // Piste 33 cos 30° → 8 kt, Piste 06 Rückenwind.
  //   Start 24: (231,345 − 25) · 1,10 = 226,98 → 227 | (402,14 − 25) · 1,10 = 414,85 → 415 (≤ 575)
  //   Start 33: (231,345 − 40) · 1,10 = 210,48 → 211 | (402,14 − 40) · 1,10 = 398,35 → 399 (> 398)
  //   Landung 24: (179,105 − 20) · 1,67 = 265,7 → 266 | (388,105 − 20) · 1,67 = 614,7 → 615 (> 405)
  //   Landung 33: (179,105 − 32) · 1,67 = 245,67 → 246 | (388,105 − 32) · 1,67 = 594,7 → 595 (> 300)
  // Start: grösste Rollstrecke 227 m, amber nur wegen Piste 33 → über 15 m 399 m (nicht die längeren 415 m der Piste 24)
  const af = clone(AF);
  af.runways.push({ id: '33', bearingTrue: 330, surface: 'grass', takeoffAvailable: { value: 398, unit: 'm' }, landingAvailable: { value: 300, unit: 'm' } });
  const p = parts(wxMoe({ windDir: 300 }), { airfield: af });
  assert.deepEqual(marked(p.teaser), [HEAD + 'Tecnam P2008JC · Wind Möhlin', roll('bis [amber]227 m, über 15 m [amber]399 m', 'bis [amber]266 m, gesamt [amber]615 m')]);
  assert.ok(!/über 15&nbsp;m bis/.test(p.teaser), 'kein «bis» bei der Strecke über 15 m');
  assert.ok(text(block(p.body, '24')).includes('Start 227 m 415 m 575 m Landung 266 m 615 m gesamt ab 15 m Höhe 405 m'), text(p.body));
  assert.ok(text(block(p.body, '33')).includes('Start 211 m 399 m 398 m Landung 246 m 595 m gesamt ab 15 m Höhe 300 m'), text(p.body));
  assert.equal(block(p.body, '06'), null, 'Rückenwindpiste nicht gezeigt');
});

test('Zwei gerechnete Pisten: rot, sobald auf einer die Rollstrecke zu lang ist; «kein Wert», sobald einer der Wert fehlt', () => {
  // windstill, beide Pisten Start 255/443 m. TORA 06 = 250 m: Rollstrecke 255 m zu lang (rot), auf 24 (575 m) passt alles
  const af = clone(AF);
  af.runways[0].takeoffAvailable.value = 250;
  let p = parts(wxMoe({ windKt: 0.6 }), { airfield: af });
  assert.deepEqual(marked(p.teaser), [HEAD + 'Tecnam P2008JC · windstill', roll('[red]255 m', '[amber]300 m, gesamt [amber]649 m')]);
  assert.ok(block(p.body, '06').includes('<span class="perf-red">255&nbsp;m</span>') && block(p.body, '24').includes('<td>255&nbsp;m</td>'), p.body);
  // Testplatz mit Piste 33 (330°), Wind 330°/25 kt: auf 33 über 50 % Windgutschrift (Start 125 m > 115,67 m, Landung
  // 100 m > 89,55 m) – kein Wert; auf 24 (cos 88° · 25 = 0,87 kt) gerechnet ohne Wind; 06 Rückenwind
  const af3 = clone(AF);
  af3.runways.push({ id: '33', bearingTrue: 330, surface: 'grass', takeoffAvailable: { value: 600, unit: 'm' }, landingAvailable: { value: 600, unit: 'm' } });
  p = parts(wxMoe({ windDir: 330, windKt: 25 }), { airfield: af3 });
  assert.ok(text(block(p.body, '24')).includes('Start 255 m 443 m 575 m'), text(p.body));
  assert.ok(text(block(p.body, '33')).includes('Start: Windkorrektur über 50 % – kein Wert.'), text(p.body));
  assert.equal(block(p.body, '06'), null);
  assert.deepEqual(marked(p.teaser), [HEAD + 'Tecnam P2008JC', 'perf-t-row: Rollstrecke: Start [nov]kein Wert · Landung [nov]kein Wert']);
});

test('«Landung –» (Landung fehlt im AFM, Testmuster Schema 3): title und Screenreader erklären, Start weiter mit Strecke über 15 m', () => {
  const ac = clone(P2008);
  ac.schema = 3;
  ac.charts.landing = { absent: true, reasonDe: 'Das AFM nennt keine Landestrecke.' };
  assert.deepEqual(core.validateAircraft(ac), { ok: true, errors: [] });
  let it = items(parts(wxMoe(), { aircraft: ac }).teaser);
  assert.ok(it[1][2].includes('<span class="perf-nw" title="Das AFM nennt keine Landestrecke">Landung –<span class="perf-sr"> (Das AFM nennt keine Landestrecke)</span></span>'), it[1][2]);
  assert.ok(!it[1][2].includes('perf-nov') && !it[1][2].includes('kein Wert'));
  // kurzer Testplatz: Start amber mit Strecke über 15 m, Landung bleibt «–» (nie rot, nie amber)
  it = items(parts(wxMoe(), { aircraft: ac, airfield: airfield(250) }).teaser);
  assert.equal(it[1][1], 'Rollstrecke: Start 205 m, über 15 m 393 m · Landung –');
  const land = it[1][2].slice(it[1][2].lastIndexOf(' · '));
  assert.ok(land.startsWith(' · <span class="perf-nw" title=') && !/perf-(red|amber)/.test(land), land);
  // Ein Wert, der fehlt, heisst weiter «kein Wert» (Gegenwind über 40 kt)
  it = items(parts(wxMoe({ windDir: 242, windKt: 45 })).teaser);
  assert.equal(it[1][1], 'Rollstrecke: Start kein Wert · Landung kein Wert');
});

test('Kurzzeile ohne Ergebnis: keine Zahlen, Text je Zustand, Kopf mit Muster sobald geladen (auch Ersatzquelle Basel)', () => {
  const T = 'Start- und Landestrecke', TP = T + ' · Tecnam P2008JC';
  const cases = [
    [parts(wxMoe(), { dataState: 'loading', aircraft: null }), 'perf-t-load', T, ui.TEXT.loading],
    [parts(wxMoe(), { dataState: 'error', aircraft: null }), 'perf-t-state', T, 'Daten nicht verfügbar – keine Berechnung'],
    [parts(undefined), 'perf-t-state', TP, 'Keine aktuellen Messwerte – keine Berechnung'],
    [parts(wxMoe({ src: null })), 'perf-t-state', TP, 'Keine aktuellen Messwerte – keine Berechnung'],
    [parts(wxMoe({ src: 'bas', srcLabel: 'MeteoSchweiz Basel/Binningen (Ersatz)' })), 'perf-t-state', TP, 'Nur Ersatzwerte aus Basel – keine Berechnung'],
    [parts(wxMoe({ stale: true })), 'perf-t-state', TP, 'Messwerte veraltet – keine Berechnung'],
    [parts(wxMoe({ time: NOW + 10 * MIN })), 'perf-t-state', TP, 'Messzeit unplausibel – keine Berechnung'],
    [parts(wxMoe({ qnhHpa: null })), 'perf-t-state', TP, 'Messwert fehlt – keine Berechnung'],
    [parts(wxMoe(), { massText: '62.0' }), 'perf-t-state', TP, 'Gewicht ungültig – keine Berechnung'],
    [parts(wxMoe({ qnhHpa: 850 })), 'perf-t-state', TP, 'Messwert unplausibel – keine Berechnung'],
    [parts(wxMoe({ tempC: 50.5 })), 'perf-t-state', TP, 'Über dem Tabellenbereich des AFM – kein Wert'],
    [parts(wxMoe({ windDir: null, windKt: 6 })), 'perf-t-state', TP, 'Windrichtung fehlt – keine Berechnung']
  ];
  cases.forEach(([p, cls, head, state]) => {
    assert.deepEqual(pairs(p.teaser), [['perf-t-head', head], [cls, state]], state);
    assert.ok(!/\d&nbsp;m/.test(p.teaser) && !p.teaser.includes('perf-t-row'), state + ': Zahlen');
    assert.ok(!p.body.includes('perf-grid'), state + ': Karte mit Pistenblöcken');
  });
  // ohne Windrichtung bei 6 kt und Wind nicht angerechnet: der Wind zählt nicht, also Zahlen
  assert.equal(parts(wxMoe({ windDir: null, windKt: 6 }), { remoteWind: false }).kind, 'result');
  // Rechenfehler (Version ungleich)
  const v = core.VERSION;
  try {
    core.VERSION = v + 1;
    assert.deepEqual(pairs(parts(wxMoe()).teaser), [['perf-t-head', T], ['perf-t-state', 'Rechenfehler – keine Berechnung']]);
  } finally {
    core.VERSION = v;
  }
});

test('Eine Rechnung für Karte und Kurzzeile: core.compute einmal, mit angerechnetem Gegenwind dazu einmal ohne Wind, sonst nie; Zahlen der Kurzzeile stehen in der Karte', () => {
  const orig = core.compute;
  let calls = [];
  try {
    core.compute = function (ac, af, inp) { calls.push(inp); return orig.apply(this, arguments); };
    // Gegenwind angerechnet nur mit Wind aus Möhlin (Schalter true) auf einer gezeigten Piste mit mindestens 1 kt
    [[wxMoe(), true], [wxMoe({ windKt: 0.6 }), false], [wxMoe({ rain1hMm: 1 }), true], [wxMoe({ windDir: 152, windKt: 12 }), false],
      [wxMoe({ windDir: null, windKt: 2 }), false], [wxMoe({ windDir: 242, windKt: 45 }), false]].forEach(([wx, credited]) => [true, false].forEach((remoteWind) => {
      calls = [];
      const p = parts(wx, { remoteWind, massText: '620' });
      const second = credited && remoteWind;
      assert.equal(calls.length, second ? 2 : 1, JSON.stringify([wx, remoteWind]));
      if (second) {
        // zweite Rechnung: gleiche Eingaben, nur ohne Wind (windKt 0, ohne Richtung)
        assert.deepEqual(calls[1], Object.assign({}, calls[0], { windKt: 0, windDirTrue: null }));
        assert.equal(calls[1].massKg, 620);
      }
      const nums = [...p.teaser.matchAll(/<b[^>]*>([\d.]+)&nbsp;m<\/b>/g)].map((m) => m[1]);
      // 45 kt auf Piste 24 angerechnet: über 40 kt kein Wert, also nichts angerechnet und keine zweite Rechnung
      if (wx.windKt === 45 && remoteWind) { assert.equal(nums.length, 0); return; }
      assert.ok(nums.length >= 2);
      nums.forEach((x) => assert.ok(p.body.includes('<td>' + x + '&nbsp;m</td>') || p.body.includes('">' + x + '&nbsp;m</span></td>'), x));
    }));
    calls = [];
    parts(wxMoe({ stale: true }));
    parts(wxMoe({ src: 'bas' }));
    parts(wxMoe(), { dataState: 'loading', aircraft: null });
    parts(wxMoe(), { massText: 'x' });
    assert.equal(calls.length, 0, 'ohne Messwerte, mit der Ersatzquelle, beim Laden oder mit ungültigem Gewicht keine Rechnung');
  } finally {
    core.compute = orig;
  }
});

test('Schalter «Richtwert AFM»: ausgeliefert aus; eingeschaltet nach dem Kopf, nur mit Zahl', () => {
  assert.equal(ui.TEASER_AFM_TAG, false);
  const on = (wx) => pairs(ui.renderParts(Object.assign(ctxOf(wx || wxMoe()), { afmTag: true })).teaser);
  assert.deepEqual(on().map((x) => x[0]), ['perf-t-head', 'perf-t-tag', 'perf-t-row']);
  assert.equal(on()[1][1], 'Richtwert AFM');
  // zweimal «kein Wert»: ohne «Richtwert AFM»
  assert.deepEqual(on(wxMoe({ windDir: 242, windKt: 45 })).map((x) => x[0]), ['perf-t-head', 'perf-t-row']);
  // ohne Angabe im Kontext gilt die ausgelieferte Stellung
  const p = ui.renderParts({ dataState: 'ready', list: LIST, aircraft: P2008, airfield: AF, wx: wxMoe(), nowMs: NOW });
  assert.equal(p.teaser.includes('perf-t-tag'), ui.TEASER_AFM_TAG);
});

test('Hinweiswörter für Screenreader: hinter der zu langen Zahl, passend zur Farbe, «über 15 m» nur beim Start', () => {
  let p = parts(wxMoe(), { airfield: airfield(220) });
  assert.equal(plain(visible(p.teaser)), 'Tecnam P2008JC · Piste 24 · Wind Möhlin Rollstrecke: Start 205 m, über 15 m 393 m · Landung 239 m');
  assert.equal(plain(p.teaser), 'Tecnam P2008JC · Piste 24 · Wind Möhlin Rollstrecke: Start 205 m, über 15 m 393 m (' + SR_AMBER + ') · Landung 239 m (' + SR_RED + ')');
  p = parts(wxMoe());
  assert.equal(plain(p.teaser), 'Tecnam P2008JC · Piste 24 · Wind Möhlin Rollstrecke: Start 205 m · Landung 239 m, gesamt 589 m (' + SR_AMBER_LDG.replace('\u00a0', ' ') + ')');
  assert.ok(!plain(p.teaser).includes('über 15'), 'nur beim Start');
  assert.equal(ui.TEASER.srAmber, '(' + SR_AMBER + ')');
  assert.equal(ui.TEASER.srAmberLanding, '(' + SR_AMBER_LDG + ')');
  assert.equal(ui.TEASER.srRed, '(' + SR_RED + ')');
});

test('Maskierung: Marke in Name und Pistenkennung erscheint nie roh in der Kurzzeile', () => {
  const ac = clone(P2008);
  ac.label = '<img src=x onerror=alert(1)>';
  const af = clone(AF);
  af.runways[1].id = '24"><b>';
  const p = parts(wxMoe(), { aircraft: ac, airfield: af });
  assert.ok(!p.teaser.includes('<img') && !p.teaser.includes('"><b>'), p.teaser);
  assert.ok(p.teaser.includes('&lt;img src=x onerror=alert(1)&gt;') && p.teaser.includes('24&quot;&gt;&lt;b&gt;'), p.teaser);
  items(p.teaser);
});

test('CSS der Kurzzeile: gleiche Aussenmasse wie die Ampel (1600 px), kein Dreieck, Umbruch statt Überlauf, Phase amber als Ganzes', () => {
  const css = ui.CSS;
  ['.perf-box { max-width: 1600px; margin: 0 auto 16px; }', '.perf-teaser::-webkit-details-marker { display: none; }',
    '.perf-t-body > span { min-width: 0; }', '.perf-sr { position: absolute; width: 1px; height: 1px;',
    '.perf-t-ph { display: inline-block; }', '.perf-amber { color: #f59e0b; font-weight: 700; }', '.perf-red { color: #ef4444; font-weight: 700; }'
  ].forEach((s) => assert.ok(css.includes(s), s));
});
