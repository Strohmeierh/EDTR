// Tests für das KI-Fenster in index.html (EDTR, Etappe 2, Stand 01.12.2026):
// – Zustände: kein Briefing (Datei fehlt, leer, lädt), läuft/reserviert, ok, veraltet, fehlgeschlagen
// – Statuskasten «Flugwetter» mit den zwei Zeilen ED-R 132 A/B in rot/gelb/grün/grau
// – ED-R 132 A/B im Luftraum (06.12.2026): je Teil ein eigener Statuskasten mit Ampelfarbe, Hinterlegung und Zusatzzeile
// – Luftraum: DABS leer/Treffer/beendet, dipul mit/ohne Treffer, Höhen in ft (dipul in m: ≈ ft und Original in Klammern)
// – Höhen in ft mit deutscher Schreibweise («2.500 ft MSL»), keine Höhe in m MSL; XSS-Proben in allen Textfeldern
// – Vertrag Job <-> Seite: tests/fixtures/ki/aus_skript.json schreibt scripts/ai_briefing.py im Pyodide-Rauchtest
//   (tests/ki-briefing/smoke.html, Fall fall_e2e); die Seite muss ihn vollständig darstellen
// – Mutationsproben: Änderungen an Maskierung, Regionen-Zuordnung und ft-Umrechnung bemerkt ein Test
// Der Test schneidet den KI-Block aus index.html und rechnet mit gestellter Uhr, gestelltem DOM und fetch.
// Fixtures in tests/fixtures/ki/. Aufruf im Repo-Root: node --test
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const SRC = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const FIX = path.join(__dirname, 'fixtures', 'ki');
const load = (n) => JSON.parse(fs.readFileSync(path.join(FIX, n), 'utf8'));
const clone = (o) => JSON.parse(JSON.stringify(o));
function cut(src, from, to) {
  const a = src.indexOf(from);
  if (a < 0 || src.indexOf(from, a + 1) >= 0) throw new Error('Anker in index.html fehlt oder ist nicht eindeutig: ' + from);
  const b = src.indexOf(to, a);
  if (b < 0) throw new Error('Endanker in index.html fehlt: ' + to);
  return src.slice(a, b);
}
// seit Paket 1 (08.12.2026) mit P1 und dem Paket-1-Kern (loadAi und loadDabs laden über p1Quelle)
const KI = cut(SRC, '    var P1 = { ', '    /* ── Kamera-Refresh') +
  cut(SRC, '    function escHtml(s) {', '    /* ── Messwerte: Wetterstation am Platz') +
  cut(SRC, '    function calcSunTimes(lat, lon) {', '    /* ── METAR und TAF Basel-Mulhouse (LFSB)');
const NB = ' ';
const MIN = 60000;
const T = (s) => Date.parse(s);
const NOW_OK = T('2026-12-02T10:20:00Z');   // Mi 02.12.2026, 11:20 Lokalzeit (EDTR)
const RED = '#ef4444', YELLOW = '#f59e0b', GREEN = '#10b981', GREY = '#64748b';

// Gestelltes DOM: nur die Elemente des Kopfknopfs und des Fensters
function fakeDoc() {
  const els = {};
  const mk = (id) => {
    const cls = new Set(), attrs = {};
    return {
      id, hidden: id === 'ai-new', textContent: '', title: '', innerHTML: '', style: {},
      get className() { return [...cls].join(' '); },
      set className(v) { cls.clear(); String(v).split(/\s+/).filter(Boolean).forEach((c) => cls.add(c)); },
      classList: { add: (...c) => c.forEach((x) => cls.add(x)), remove: (...c) => c.forEach((x) => cls.delete(x)), contains: (c) => cls.has(c) },
      setAttribute: (n, v) => { attrs[n] = String(v); }, getAttribute: (n) => (n in attrs ? attrs[n] : null), focus() {},
      querySelector: () => null
    };
  };
  return { els, body: { style: {} }, getElementById: (id) => (els[id] = els[id] || mk(id)) };
}

function makeEnv(code, nowMs, opts) {
  opts = opts || {};
  class FakeDate extends Date {
    constructor(...a) { if (a.length) super(...a); else super(nowMs); }
    static now() { return nowMs; }
  }
  const doc = fakeDoc(), store = {}, fetched = [];
  const api = new Function('Date', 'storeGet', 'storeSet', 'document', 'window', 'fetch', code +
    '\nreturn { set: function (d) { ai.data = d; }, html: aiModalHtml, meta: aiMetaText, button: renderAiButton, state: aiState,' +
    ' load: loadAi, modal: renderAiModal, open: openAiModal, aiFeet: aiFeet, aiDabsLevel: aiDabsLevel, aiEdrLevel: aiEdrLevel,' +
    ' aiDe: aiDe, aiHeuberg: aiHeuberg, aiHbColor: aiHbColor, AI_MAPS: AI_MAPS, AI_LAGE: AI_LAGE, ai: ai };')(
    FakeDate, (k) => (k in store ? store[k] : null), (k, v) => { store[k] = v; }, doc, {},
    (u, o) => { fetched.push(u); return opts.fetch ? opts.fetch(u, o) : Promise.reject(new Error('kein Netz')); });
  return Object.assign(api, { doc, store, fetched });
}
const env = (nowMs, opts) => makeEnv(KI, nowMs, opts);
function render(d, nowMs) {
  const e = env(nowMs);
  e.set(d);
  return e.html();
}
function button(d, nowMs) {
  const e = env(nowMs);
  e.set(d);
  e.button();
  const b = e.doc.els;
  return { title: b['ai-toggle'].title, time: b['ai-time'].textContent, dot: b['ai-dot'].style.background,
    cls: b['ai-dot'].className, neu: !b['ai-new'].hidden, warn: b['ai-warn'].textContent, aria: b['ai-toggle'].getAttribute('aria-label') };
}
const has = (h, s) => assert.ok(h.includes(s), 'fehlt: ' + JSON.stringify(s) + '\nin: ' + h);
const hasNot = (h, s) => assert.ok(!h.includes(s), 'unerwartet: ' + JSON.stringify(s) + '\nin: ' + h);
const OK = load('ok.json');
const dot = (c) => '<span class="brf-dot" style="background:' + c + '"></span>';
// Lufträume als Hinweis, nicht als Ampel (seit 08.12.2026 abends, DABS und ED-R 132): gelbes Dreieck gefüllt = jetzt aktiv,
// leer = heute noch aktiv, gelber Rand; sonst der runde Punkt (grün oder grau), nie Rot
const AKTIV = 'Dreieck gefüllt', SPAETER = 'Dreieck leer';
const TRI = (voll) => '<svg class="ai-hw" viewBox="0 0 12 11" aria-hidden="true"><path d="M6 1.2 L11 10 H1 Z" fill="' + (voll ? YELLOW : 'none') +
  '" stroke="' + YELLOW + '" stroke-width="1.5" stroke-linejoin="round"/></svg>';
const mark = (x) => (x === AKTIV ? TRI(true) : x === SPAETER ? TRI(false) : dot(x));
const rand = (x) => (x === AKTIV || x === SPAETER ? YELLOW : x);
const MARKE = '(<span class="brf-dot" style="background:#[0-9a-f]{6}"><\\/span>|<svg class="ai-hw" viewBox="0 0 12 11" aria-hidden="true"><path d="M6 1\\.2 L11 10 H1 Z" fill="(?:#f59e0b|none)" stroke="#f59e0b" stroke-width="1\\.5" stroke-linejoin="round"\\/><\\/svg>)';
const markeVon = (s) => (s === TRI(true) ? AKTIV : s === TRI(false) ? SPAETER : /background:(#[0-9a-f]{6})/.exec(s)[1]);
// ED-R 132 A/B im Luftraum (seit 06.12.2026): je ein Kasten, Zusatzklasse aus dem Zustand, Zusatzzeile nur bei Zusatz
const HB_KLASSE = { [AKTIV]: ' ai-hb-aktiv', [SPAETER]: ' ai-hb-spaeter' };
const hbKasten = (name, txt, farbe, zusatz) => '<div class="ai-status ai-hb' + (HB_KLASSE[farbe] || '') + '" style="border-left-color:' + rand(farbe) + '">' +
  '<div class="ai-st-row">' + mark(farbe) + '<span>' + name + ': ' + txt + '</span></div>' + (zusatz ? '<div class="ai-hb-zusatz">' + zusatz + '</div>' : '') + '</div>';
// Abschnittsköpfe mit fester id (Sprungziele der Statuszeilen, Wunsch 08.12. abends)
const HB_HEAD = '<div class="ai-sub-head" id="ai-ziel-hb">ED-R 132 Heuberg (A und B) – aktueller Status</div>';
const DABS_HEAD = '<div class="ai-sub-head" id="ai-ziel-dabs">DABS Schweiz (Nordschweiz, Jura und Mittelland)</div>';
// Statuszeile oben als Sprung (ganze Zeile <a>, Pfeil «↓» mit geschütztem Leerzeichen am Ende des Texts)
const PFEIL = '<span class="ai-st-pfeil" aria-hidden="true">' + NB + '↓</span>';
const sprung = (ziel, inhalt) => '<a class="ai-st-row ai-st-link ai-st-sprung" href="#' + ziel + '">' + inhalt.replace(/<\/span>$/, PFEIL + '</span>') + '</a>';
const HB_A = '<a class="ai-st-row ai-st-link ai-st-sprung" href="#ai-ziel-hb">';
const HB_KEIN = '<div class="ai-status ai-hb"><div class="ai-st-row">' + dot(GREY) + '<span>Kein Auszug von heute – bitte die Quellen unten öffnen.</span></div></div>';
// Briefing aufteilen: oberer Statuskasten (bis zum Fliesstext) und Luftraum-Abschnitt
const oben = (h) => h.slice(0, h.indexOf('<div class="ai-text">'));
const luftraum = (h) => { const i = h.indexOf('<div class="ai-sec">Luftraum – erste Richtung</div>'); return i < 0 ? '' : h.slice(i); };
// Luftraum ohne den DABS-Abschnitt (seit 08.12.2026 hat auch das DABS Kästen «ai-status ai-hb»)
const ohneDabs = (h) => h.split('<div class="ai-sub-head" id="ai-ziel-dabs">DABS Schweiz')[0];
// DABS-Ampelzeile im Statuskasten oben (seit 08.12.2026) im Rückfall «Stand Briefing»
const dabsOben = (farbe, txt, zus, ohneZiel) => {
  const inhalt = mark(farbe) + '<span>DABS: ' + txt + (zus ? ' <span class="ai-muted">·' + NB + zus + '</span>' : '') + '</span>';
  return ohneZiel ? '<div class="ai-st-row">' + inhalt + '</div>' : sprung('ai-ziel-dabs', inhalt);
};
const SCHED = 'Erstellt wird es dreimal täglich (07:30, aber frühestens 20 Minuten nach Sonnenaufgang, sowie 11:00 und 14:30).';

test('kein Briefing: Datei fehlt (null) oder leer ({}) – Text mit Zeitplan, Knopf grau ohne Zeit, Meta mit nächstem Briefing', () => {
  for (const d of [null, {}]) {
    assert.equal(render(d, NOW_OK), '<div class="ai-text">Noch kein KI-Briefing vorhanden. ' + SCHED + '</div>', JSON.stringify(d));
    const b = button(d, NOW_OK);
    assert.deepEqual([b.title, b.aria, b.time, b.dot, b.neu, b.warn], ['Briefing, noch keines vorhanden', 'Briefing, noch keines vorhanden', '', GREY, false, '']);
    const e = env(NOW_OK);
    e.set(d);
    assert.equal(e.meta(), 'nächstes Briefing ca. 14:30');
  }
  // vor dem ersten Abruf: «lädt»
  const e = env(NOW_OK);
  assert.equal(e.html(), '<div class="ai-text">Wird geladen…</div>');
  e.button();
  assert.equal(e.doc.els['ai-toggle'].title, 'Briefing, wird geladen');
  assert.ok(e.doc.els['ai-dot'].classList.contains('loading'));
});

test('Abruf von data/ai_status.json: 404, Netzfehler, kaputtes JSON -> «noch kein Briefing» ohne Ausnahme; ein geladener Stand bleibt', async () => {
  const resp = (ok, body) => () => Promise.resolve({ ok, status: ok ? 200 : 404, json: () => (typeof body === 'string' ? Promise.resolve().then(() => JSON.parse(body)) : Promise.resolve(body)) });
  for (const [label, f] of [['404', resp(false, '')], ['Netz', () => Promise.reject(new Error('offline'))], ['kaputt', resp(true, '{kaputt')],
    ['Liste', resp(true, [1, 2])]]) {
    const e = env(NOW_OK, { fetch: f });
    await e.load();
    assert.equal(e.ai.data, null, label);
    assert.ok(e.fetched[0].startsWith('data/ai_status.json?t='), e.fetched[0]);
    assert.equal(e.doc.els['ai-toggle'].title, 'Briefing, noch keines vorhanden', label);
  }
  // erst ein Briefing, dann ein Aussetzer: der Stand bleibt
  let n = 0;
  const e = env(NOW_OK, { fetch: () => (n++ ? Promise.reject(new Error('weg')) : resp(true, clone(OK))()) });
  await e.load();
  await e.load();
  assert.equal(e.ai.data.generated_at_utc, OK.generated_at_utc);
  assert.equal(e.doc.els['ai-toggle'].title, 'Briefing, Flugwetter mässig, Stand 11:02');
});

test('läuft/reserviert: ohne Briefing «wird gerade erstellt»; mit älterem Briefing Hinweis und Briefing; nach 10 min «fehlgeschlagen»', () => {
  const L = load('laeuft.json');
  const t1 = T('2026-12-02T10:02:40Z');
  assert.equal(render(L, t1), '<div class="ai-banner warn">Wird gerade aktualisiert…</div><div class="ai-text">Noch kein KI-Briefing vorhanden. ' + SCHED + '</div>');
  assert.equal(button(L, t1).title, 'Briefing, wird gerade erstellt');
  assert.equal(render(L, t1 + 25 * MIN), '<div class="ai-banner">Der letzte Versuch (11:00) ist fehlgeschlagen.</div><div class="ai-text">Noch kein KI-Briefing vorhanden. ' + SCHED + '</div>');
  // Morgen-Briefing vorhanden, 11:00-Versuch läuft
  const old = Object.assign(clone(OK), { ok: false, attempted_at_utc: '2026-12-02T10:00:40+00:00', error: L.error,
    generated_at_utc: '2026-12-02T07:22:10+00:00', slot_planned_utc: '2026-12-02T07:20:00+00:00' });
  const h = render(old, t1);
  assert.ok(h.startsWith('<div class="ai-banner warn">Wird gerade aktualisiert…</div><div class="ai-headline">'), h.slice(0, 200));
  const b = button(old, t1);
  assert.deepEqual([b.title, b.time, b.warn], ['Briefing, Flugwetter mässig, Stand 08:22, wird gerade aktualisiert', '08:20', '']);
  const f = render(old, t1 + 15 * MIN);
  has(f, '<div class="ai-banner">Letzte Aktualisierung um 11:00 fehlgeschlagen; angezeigt wird das Briefing von 08:20.' +
    '<details><summary>Technische Details</summary>Versuch läuft oder wurde abgebrochen (kein Ergebnis gespeichert)</details></div>');
  assert.equal(button(old, t1 + 15 * MIN).warn, '⚠');
});

test('ok: Headline, Statuskasten (Flugwetter + ED-R 132 A/B), Text, Himmel in ft, Regionen, Luftraum, Kameras; Knopf mit Slot-Zeit und «neu»', () => {
  const h = render(OK, NOW_OK);
  has(h, '<div class="ai-headline">' + dot(YELLOW) + '<span>Hochnebel um 3.000 ft MSL, darüber sonnig</span></div>');
  has(h, '<div class="ai-status" style="border-left-color:' + YELLOW + '"><div class="ai-st-row">' + dot(YELLOW) + '<span>Flugwetter: mässig</span></div>' +
    sprung('ai-ziel-hb', mark(AKTIV) + '<span>ED-R 132 A: aktiv bis 16:00</span>') +
    sprung('ai-ziel-hb', mark(AKTIV) + '<span>ED-R 132 B: aktiv bis 22:30 <span class="ai-muted">·&nbsp;Stand&nbsp;11:01</span></span>') +
    dabsOben(SPAETER, '2 Einträge im Fluggebiet heute gemeldet', 'Stand' + NB + 'Briefing') + '</div>');
  // Sprungziele (Wunsch 08.12. abends): je genau einmal, ED-R 132 A und B zeigen auf den Heuberg, DABS auf das DABS
  assert.equal(h.split(' id="ai-ziel-hb"').length - 1, 1);
  assert.equal(h.split(' id="ai-ziel-dabs"').length - 1, 1);
  assert.equal(h.split('href="#ai-ziel-hb"').length - 1, 2);
  assert.equal(h.split('href="#ai-ziel-dabs"').length - 1, 1);
  assert.equal(oben(h).split(PFEIL).length - 1, 3);
  hasNot(h, 'ai-st-extern');                                // kein Link nach aussen (nur LSZK)
  assert.ok(h.indexOf('href="#ai-ziel-hb"') < h.indexOf(' id="ai-ziel-hb"') && h.indexOf('href="#ai-ziel-dabs"') < h.indexOf(' id="ai-ziel-dabs"'));
  for (const s of ['#ef4444', '239, 68, 68']) hasNot(oben(h) + luftraum(h), s);   // Lufträume nie rot
  has(h, '<div class="ai-text">Wind (Möhlin) 080°/6 kt, Böen 11 kt; Piste 06: Gegenwind 6 kt, Seitenwind 1 kt von rechts.');
  has(h, '<div class="ai-sec">Himmel</div><dl class="ai-kv"><div><dt>Bedeckung</dt><dd>8/8</dd></div>' +
    '<div><dt>Wolkenbasis</dt><dd>2.500' + NB + 'ft MSL (≈ 1.600' + NB + 'ft über Platz) <span class="ai-muted">· kombiniert</span></dd></div>' +
    '<div><dt>Sicht</dt><dd>mässig (≈ 8 km)</dd></div><div><dt>Nebel</dt><dd>Hochnebel bis 3.000' + NB + 'ft MSL</dd></div>' +
    '<div><dt>Schneegrenze</dt><dd>≈ 4.200' + NB + 'ft MSL</dd></div><div><dt>Niederschlag</dt><dd>kein</dd></div></dl>');
  has(h, '<div class="ai-sec">Regionen</div><div class="ai-row"><b>Platz</b> Graspiste nass, Hochnebeldecke geschlossen.</div>' +
    '<div class="ai-row"><b>Hochrhein</b> Hochrheintal unter der Decke dunstig, Dinkelberg eingehüllt.</div>' +
    '<div class="ai-row"><b>Südschwarzwald</b> Belchen und Feldberg über der Decke sonnig, Kämme ab 3.300 ft MSL frei.</div>' +
    '<div class="ai-row"><b>Jura und Mittelland</b> Nebelmeer bis 3.000 ft MSL, Passwang und Weissenstein darüber.</div>' +
    '<div class="ai-row"><b>Baar und Alb</b> Klippeneck in Wolken.</div><div class="ai-sec">Luftraum – erste Richtung</div>');
  has(h, HB_HEAD + hbKasten('ED-R 132 A', 'aktiv bis 16:00', AKTIV) +
    hbKasten('ED-R 132 B', 'aktiv bis 22:30', AKTIV, 'nächste Aktivierung Do 03.12. 06:45–17:15') + '<div class="brf-src">Inoffiziell, Stand 11:01.');
  has(h, '<div class="ai-sub-head">Kurzfristige Flugbeschränkungsgebiete Deutschland (§ 17 LuftVO, gelten für alle Luftfahrzeuge)</div>' +
    '<div class="ai-row"><b>ED-R Messe Freiburg</b> 02.12. 09:00–18:00 · GND bis ≈' + NB + '2.500' + NB + 'ft AGL (762 m AGL)</div>' +
    '<div class="brf-src">Abgerufen 02.12. 11:01 · Schwarzwald bis Offenburg, Baar, Heuberg und Bodensee');
  // DABS ohne Speicher (Rückfall auf den Auszug des Briefings, seit 08.12.2026): je Treffer ein Kasten, «heute gemeldet» leeres Dreieck, beendet grau
  const kasten = (k, farbe, kopf, zus, text) => '<div class="ai-status ai-hb' + k + '" style="border-left-color:' + rand(farbe) + '"><div class="ai-st-row">' + mark(farbe) +
    '<span>' + kopf + '</span></div><div class="ai-hb-zusatz">' + zus + '</div><div class="ai-hb-zusatz">' + text + '</div></div>';
  has(h, DABS_HEAD + '<div class="ai-row"><b>Gültig für heute, Mi 02.12.</b> · Version 2, herausgegeben 08:45 LT</div>' +
    kasten(' ai-hb-spaeter', SPAETER, 'W3215/26: heute gemeldet', '09:00–19:00 LT · GND bis 7.600' + NB + 'ft MSL',
      'TEMPO R-AREA ERISWIL ESTABLISHED DUE TO HELIKITE WITH GROUND CABLE AND UNMANNED ACFT FLT.') +
    kasten(' ai-hb-spaeter', SPAETER, 'LSR39B · W3224/26: heute gemeldet', '14:00–16:00 LT · 9.000' + NB + 'ft MSL bis FL130', 'R-AREA LSR39B BRISEN ACT.') +
    kasten(' ai-dabs-done', GREY, 'LSD12 · W0319/26 · beendet', '08:00–10:30 LT · GND bis 9.850' + NB + 'ft MSL', 'D-AREA LSD12 SIHLTAL ACT.') +
    '<div class="brf-src">3 von 9 Einträgen im Fluggebiet (1 beendet) · Nordschweiz, Jura, Mittelland bis Bern und Luzern, Zürich und Bodensee mit 10 km Marge, ' +
    'Untergrenze unter FL150, bis 30 min nach Sonnenuntergang · Stand des Briefings, übrige Einträge nur im Original · neue Versionen um 09:00, 13:00 und 16:00 LT · LT = Lokalzeit · ');
  hasNot(h, 'ai-dabs-rest');                                // im Rückfall nie die übrigen Einträge
  has(h, '<details class="ai-cams"><summary class="ai-sec">Kameras (3)</summary><div class="ai-row"><b>EDTR – Windsack, Blick nach Süden</b> <span class="ai-muted">(Bild 2 min alt)</span>' +
    '<br>Graspiste nass, Decke tief, Sicht mässig. <span class="ai-muted">· nasse piste, tiefe wolken</span></div>');
  hasNot(h, 'Thermik');
  const b = button(OK, NOW_OK);
  assert.deepEqual([b.title, b.time, b.dot, b.neu, b.warn], ['Briefing, Flugwetter mässig, Stand 11:02', '11:00', YELLOW, true, '']);
  const e = env(NOW_OK);
  e.set(OK);
  assert.equal(e.meta(), '02.12. 11:00 · nächstes Briefing ca. 14:30');
  // Öffnen merkt sich das Briefing: «neu» verschwindet
  e.open();
  assert.equal(e.store['edtr-ai-seen'], OK.generated_at_utc);
  assert.equal(e.doc.els['ai-new'].hidden, true);
  // «schlecht» heisst «Nicht fliegbar», rot
  const s = Object.assign(clone(OK), { briefing: Object.assign({}, OK.briefing, { lage: 'schlecht' }) });
  has(render(s, NOW_OK), '<span>Flugwetter: Nicht fliegbar</span>');
  assert.equal(button(s, NOW_OK).dot, RED);
});

test('veraltet: nach 6 h Hinweis und grauer Punkt; am nächsten Tag «gestern», Luftraum-Auszüge vom Vortag nicht mehr angezeigt', () => {
  const late = T('2026-12-02T16:30:00Z');
  const h = render(OK, late);
  assert.ok(h.startsWith('<div class="ai-banner warn">Briefing von 11:00 – die Lage kann sich inzwischen geändert haben.</div>'), h.slice(0, 200));
  const b = button(OK, late);
  assert.deepEqual([b.title, b.time, b.dot, b.neu], ['Briefing, veraltet, Stand 11:02', '11:00', GREY, false]);
  assert.ok(b.cls.split(' ').includes('stale'), b.cls);
  const next = T('2026-12-03T08:00:00Z');
  const n = render(OK, next);
  assert.ok(n.startsWith('<div class="ai-banner warn">Briefing von gestern 11:00 – '), n.slice(0, 120));
  hasNot(n, 'ED-R 132 A:');                                 // keine Heuberg-Zeilen im Statuskasten
  has(n, HB_HEAD + HB_KEIN + '<div class="brf-src">Inoffiziell. Höhen');
  hasNot(n, 'ai-hb-');                                      // kein farbiger Kasten, keine Zusatzzeile
  has(n, 'Der Auszug ist nicht von heute und wird nicht mehr angezeigt.');
  has(oben(n), dabsOben(GREY, 'kein Auszug von heute') + '</div>');   // DABS-Zeile oben grau, ohne «Stand»
  hasNot(n, 'Kurzfristige Flugbeschränkungsgebiete');        // dipul nur am eigenen Tag
  assert.equal(button(OK, next).time, 'gestern 11:00');
});

test('fehlgeschlagen: Hinweis mit Zeit und maskierten technischen Details, Briefing von 11:00 bleibt, Knopf mit ⚠', () => {
  const F = load('fehlgeschlagen.json');
  const now = T('2026-12-02T13:45:00Z');
  const h = render(F, now);
  assert.ok(h.startsWith('<div class="ai-banner">Letzte Aktualisierung um 14:30 fehlgeschlagen; angezeigt wird das Briefing von 11:00.' +
    '<details><summary>Technische Details</summary>APIStatusError 529 overloaded_error: Overloaded &lt;b&gt;</details></div><div class="ai-headline">'), h.slice(0, 300));
  hasNot(h, 'Overloaded <b>');
  const b = button(F, now);
  assert.deepEqual([b.title, b.warn, b.time], ['Briefing, Flugwetter mässig, Stand 11:02, letzte Aktualisierung fehlgeschlagen', '⚠', '11:00']);
  // in den ersten 10 min nach dem Versuch gilt er als «läuft», nicht als fehlgeschlagen
  const r = render(F, T('2026-12-02T13:35:00Z'));
  assert.ok(r.startsWith('<div class="ai-banner warn">Wird gerade aktualisiert…</div>') && !r.includes('fehlgeschlagen'), r.slice(0, 200));
});

test('DABS im Rückfall (ohne Speicher): leer (grüne Zeile, Fusszeile ohne Zähler), Treffer, nur beendete, keine Treffer, leer trotz Einträgen, nicht auswertbar', () => {
  const withDabs = (x) => render(Object.assign(clone(OK), { dabs: Object.assign(clone(OK.dabs), x) }), NOW_OK);
  const leer = withDabs({ version: 1, stand_utc: '2026-12-01T15:31:00+00:00', eintraege_total: 0, leer: true, treffer: [] });
  has(leer, '<div class="ai-row"><b>Gültig für heute, Mi 02.12.</b> · Version 1, herausgegeben am Vortag (01.12. 16:31 LT)</div>' +
    '<div class="ai-status" style="border-left-color:' + GREEN + '"><div class="ai-st-row">' + dot(GREEN) +
    '<span>Keine Einträge im DABS – keine Einschränkung durch das DABS.</span></div></div>' +
    '<div class="brf-src">Stand des Briefings, übrige Einträge nur im Original · neue Versionen um 09:00, 13:00 und 16:00 LT · LT = Lokalzeit · <a href="https://www.skybriefing.com/o/dabs?today"');
  has(oben(leer), dabsOben(GREEN, 'keine Einträge – keine Einschränkung durch das DABS', 'Stand Briefing'));
  const done = withDabs({ treffer: OK.dabs.treffer.map((t) => Object.assign({}, t, { beendet: true })) });
  has(done, '<div class="ai-row">Keine weiteren DABS-Einträge im Fluggebiet bis 30 min nach Sonnenuntergang.</div>');
  has(done, '3 von 9 Einträgen im Fluggebiet (3 beendet)');
  has(oben(done), dabsOben(GREY, 'keine weiteren Einträge im Fluggebiet (3 beendet)', 'Stand Briefing'));
  assert.equal((done.match(/ai-dabs-done/g) || []).length, 3);
  const none = withDabs({ treffer: [] });
  has(none, '<div class="ai-status ai-hb"><div class="ai-st-row">' + dot(GREY) + '<span>Keine DABS-Einträge im Fluggebiet gefunden.</span></div></div>' +
    '<div class="brf-src">0 von 9 Einträgen im Fluggebiet · Nordschweiz, Jura');
  has(oben(none), dabsOben(GREY, 'kein Eintrag im Fluggebiet gefunden', 'Stand Briefing'));
  hasNot(withDabs({ treffer: [], leer: true, eintraege_total: 3 }), 'Keine Einträge im DABS');
  // Hinweis ohne Kartengebiet färbt die Ampel nicht
  const hw = withDabs({ treffer: [Object.assign({}, OK.dabs.treffer[0], { karte: false })] });
  has(oben(hw), dabsOben(GREY, 'kein Gebiet im Fluggebiet gemeldet · 1 Hinweis ohne Kartengebiet', 'Stand Briefing'));
  has(hw, '<div class="ai-status ai-hb" style="border-left-color:' + GREY + '">');
  has(hw, 'ACFT FLT. · nicht auf der DABS-Karte</div>');
  const bad = withDabs({ ok: false });
  has(bad, DABS_HEAD + '<div class="ai-status ai-hb"><div class="ai-st-row">' + dot(GREY) +
    '<span>DABS nicht auswertbar – bitte das Original öffnen.</span></div></div>');
  has(oben(bad), dabsOben(GREY, 'nicht auswertbar – bitte das Original öffnen') + '</div>');
  hasNot(bad, 'Gültig für');
  // Datensatz ohne DABS-Feld und ohne Speicher: weder Zeile noch Abschnitt
  const ohne = clone(OK);
  delete ohne.dabs;
  const o = render(ohne, NOW_OK);
  hasNot(o, '<span>DABS: ');
  hasNot(o, '>DABS Schweiz (');
  hasNot(o, 'ai-ziel-dabs');                                 // weder Ziel noch Sprung
});

test('Heuberg: Hinweis statt Ampel – Dreieck gefüllt (jetzt aktiv), leer (heute noch), grün (klar nicht aktiv), grau (unklar) für A und B – oben und im Luftraum', () => {
  // Rückgabe: Zeilen des oberen Statuskastens [Teil, Text, Marke] und die Zusatzzeilen der Detailkästen im Luftraum.
  // Oberer Kasten und Detailkästen werden je für sich zerlegt (seit 06.12. stehen beide mit «ED-R 132 A: …» im Fenster).
  const status = (a, b) => {
    const d = Object.assign(clone(OK), { heuberg: { abgerufen_utc: '2026-12-02T10:01:20+00:00', a, b } });
    const h = render(d, NOW_OK), o = oben(h), l = ohneDabs(luftraum(h));
    const rows = [...o.matchAll(new RegExp(HB_A + MARKE + '<span>ED-R 132 (A|B): (.*?)(?: <span class="ai-muted">|<span class="ai-st-pfeil" aria-hidden="true">' + NB + '↓<\\/span><\\/span><\\/a>)', 'g'))]
      .map((m) => [m[2], m[3], markeVon(m[1])]);
    assert.ok(!o.includes('ai-hb'), 'oberer Kasten unverändert: ' + o);
    assert.equal(o.split(HB_A).length - 1, 2, 'A und B springen zum Heuberg');
    const det = [...l.matchAll(new RegExp('<div class="ai-status ai-hb( ai-hb-aktiv| ai-hb-spaeter)?" style="border-left-color:(#[0-9a-f]{6})"><div class="ai-st-row">' + MARKE +
      '<span>ED-R 132 (A|B): (.*?)<\\/span><\\/div>(?:<div class="ai-hb-zusatz">(.*?)<\\/div>)?<\\/div>', 'g'))];
    assert.equal((l.match(/class="ai-status ai-hb/g) || []).length, 2, l);
    assert.equal(det.length, 2, l);
    // Detailkästen: gleicher Text und gleiche Marke wie oben; Rand gelb beim Dreieck, sonst wie der Punkt;
    // gefüllt -> ai-hb-aktiv, leer -> ai-hb-spaeter, sonst keine Klasse; nirgends Rot
    assert.deepEqual(det.map((m) => [m[4], m[5], markeVon(m[3])]), rows, 'Detail wie oben');
    for (const m of det) {
      assert.equal(m[2], rand(markeVon(m[3])), 'Rand zur Marke');
      assert.equal(m[1] || '', HB_KLASSE[markeVon(m[3])] || '', 'Zusatzklasse bei ' + markeVon(m[3]));
    }
    hasNot(o + l, RED);
    return { rows, zusatz: det.map((m) => (m[6] === undefined ? null : m[6])) };
  };
  const A = (heute, extra) => Object.assign({ ok: true, heute }, extra);
  const B = (fen) => ({ ok: true, fenster_utc: fen });
  const bOk = B([['2026-12-02T09:00:00Z', '2026-12-02T12:00:00Z']]);
  const today = (x) => Object.assign({ datum: '2026-12-02' }, x);
  const ohne = [null, null];
  assert.deepEqual(status(A(today({ von: '07:00', bis: '16:00', unsicher: false })), bOk),
    { rows: [['A', 'aktiv bis 16:00', AKTIV], ['B', 'aktiv bis 13:00', AKTIV]], zusatz: ohne });
  assert.deepEqual(status(A(today({ von: '13:00', bis: '16:00', unsicher: false })), B([['2026-12-02T12:00:00Z', '2026-12-02T14:00:00Z']])),
    { rows: [['A', 'aktiv ab 13:00 (bis 16:00)', SPAETER], ['B', 'aktiv ab 13:00 (bis 15:00)', SPAETER]], zusatz: ohne });
  assert.deepEqual(status(A(today({ kein_schiessen: true, unsicher: false })), B([['2026-12-03T08:00:00Z', '2026-12-03T10:00:00Z']])),
    { rows: [['A', 'nicht aktiv gemeldet', GREEN], ['B', 'nicht aktiv gemeldet', GREEN]], zusatz: [null, 'nächste Aktivierung Do 03.12. 09:00–11:00'] });
  assert.deepEqual(status(A(today({ von: '07:00', bis: '10:00', unsicher: false })), B([])),
    { rows: [['A', 'seit 10:00 nicht mehr aktiv gemeldet', GREEN], ['B', 'nicht aktiv gemeldet', GREEN]], zusatz: ohne });
  assert.deepEqual(status({ ok: false }, { ok: false }), { rows: [['A', 'nicht auswertbar', GREY], ['B', 'nicht auswertbar', GREY]], zusatz: ohne });
  assert.deepEqual(status(A({ datum: '2026-12-01', von: '07:00', bis: '16:00' }), B([['2026-12-02T12:00:00Z', '2026-12-02T11:00:00Z']])),
    { rows: [['A', 'für heute keine Meldung', GREY], ['B', 'nicht auswertbar', GREY]], zusatz: ohne });
  assert.deepEqual(status(A(today({ kein_schiessen: true, unsicher: true })), { ok: true, heute: [] }),
    { rows: [['A', 'nicht aktiv gemeldet (Angabe unsicher)', GREY], ['B', 'nicht aktiv gemeldet', GREY]], zusatz: ohne });   // Altformat B: grau
  // B im Altformat jetzt aktiv mit nächster Aktivierung als Text: gefülltes Dreieck, Zusatzzeile ohne führendes «· »
  assert.deepEqual(status(A(today({ von: '13:00', bis: '16:00', unsicher: false })), { ok: true, heute: ['07:00–16:00'], naechstes: 'Do 03.12. 07:00–16:00' }),
    { rows: [['A', 'aktiv ab 13:00 (bis 16:00)', SPAETER], ['B', 'aktiv bis 16:00', AKTIV]], zusatz: [null, 'nächste Aktivierung Do 03.12. 07:00–16:00'] });
  // A ersatzweise aus XContest: wie B, im Luftraum mit der Zusatzzeile «ersatzweise aus XContest»
  const d = Object.assign(clone(OK), { heuberg: { abgerufen_utc: '2026-12-02T10:01:20+00:00',
    a: { ok: true, fenster_utc: [['2026-12-02T09:00:00Z', '2026-12-02T15:00:00Z']], rueckfall: true, grund: 'keine Zeile für heute' }, b: bOk } });
  const h = render(d, NOW_OK);
  has(oben(h), HB_A + mark(AKTIV) + '<span>ED-R 132 A: aktiv bis 16:00' + PFEIL + '</span></a>');
  has(luftraum(h), hbKasten('ED-R 132 A', 'aktiv bis 16:00', AKTIV, 'ersatzweise aus XContest') + hbKasten('ED-R 132 B', 'aktiv bis 13:00', AKTIV));
  // mit nächster Aktivierung: beide Angaben in einer Zeile, mit « · » getrennt
  d.heuberg.a.fenster_utc.push(['2026-12-03T08:00:00Z', '2026-12-03T10:00:00Z']);
  has(luftraum(render(d, NOW_OK)), hbKasten('ED-R 132 A', 'aktiv bis 16:00', AKTIV, 'nächste Aktivierung Do 03.12. 09:00–11:00 · ersatzweise aus XContest'));
});

test('Heuberg im Luftraum (06.12.2026): CSS der Detailkästen in der Seite; kein Auszug von heute als grauer Kasten ohne Status', () => {
  assert.ok(/\n {4}\.ai-status\.ai-hb \{ margin: 6px 0 0; \}\r?\n/.test(SRC));
  // Hinweis statt Ampel (08.12.2026 abends): nur «jetzt aktiv» gelblich hinterlegt, «heute noch» ohne eigene Hinterlegung, nirgends Rot
  assert.ok(/\n {4}\.ai-status\.ai-hb-aktiv \{ background: rgba\(245, 158, 11, 0\.14\); \}/.test(SRC));
  assert.ok(!/\.ai-hb-spaeter \{/.test(SRC) && !SRC.includes('rgba(239, 68, 68, 0.16)'));
  // Dreieck so breit wie der Punkt (10 px, am Handy 8 px): Textanfang bündig mit der Zusatzzeile
  assert.ok(/\n {4}\.ai-hw \{ width: 12px; height: 11px; flex-shrink: 0; margin: 0 -1px; [^}]*\}/.test(SRC));
  assert.ok(/\n {4}@media \(max-width: 600px\) \{ \.ai-hw \{ width: 10px; height: 9px; \} \}/.test(SRC));
  assert.ok(/\n {4}\.ai-hb-zusatz \{ font-size: 0\.78rem; [^}]*color: var\(--text-muted\); [^}]*padding-left: 18px; \}/.test(SRC));
  assert.ok(/\n {4}@media \(max-width: 600px\) \{ \.ai-hb-zusatz \{ padding-left: 16px; \} \}/.test(SRC));
  // Einrückung bündig hinter dem Punkt: 10 px (am Handy 8 px) plus 8 px Abstand
  assert.ok(SRC.includes('.brf-dot { width: 10px; height: 10px;') && SRC.includes('      .brf-dot { width: 8px; height: 8px; }') &&
    SRC.includes('.ai-st-row { display: flex; gap: 8px;'));
  // kein Heuberg-Auszug im Datensatz oder Zeit unlesbar: grauer Kasten, nirgends «ED-R 132 A:», Quellenzeile ohne Stand
  for (const hb of [undefined, { abgerufen_utc: 'kaputt', a: OK.heuberg.a, b: OK.heuberg.b }]) {
    const d = clone(OK);
    if (hb) d.heuberg = hb; else delete d.heuberg;
    const h = render(d, NOW_OK);
    has(h, HB_HEAD + HB_KEIN + '<div class="brf-src">Inoffiziell. Höhen');
    hasNot(h, 'ED-R 132 A:');
    hasNot(h, 'ED-R 132 B:');
    hasNot(ohneDabs(h), 'ai-hb-');
  }
});

test('dipul: nur bei Treffern und nur am eigenen Tag; Höhen in ft (Meter als ≈ ft mit Original), unvollständige Angaben markiert', () => {
  const withEdr = (x) => render(Object.assign(clone(OK), { edr: Object.assign(clone(OK.edr), x) }), NOW_OK);
  hasNot(withEdr({ treffer: [] }), 'Kurzfristige Flugbeschränkungsgebiete');
  hasNot(withEdr({ ok: false }), 'Kurzfristige Flugbeschränkungsgebiete');
  hasNot(withEdr({ abgerufen_utc: '2026-12-01T10:00:00+00:00' }), 'Kurzfristige Flugbeschränkungsgebiete');
  const h = withEdr({ treffer: [{ name: 'A', zeit: '02.12. 09:00–18:00', unten: 'GND', oben: '2500 ft MSL', unsicher: false },
    { name: 'B', zeit: 'Zeit unlesbar', unten: '150 m AGL', oben: 'FL095', unsicher: true }] });
  has(h, '<b>A</b> 02.12. 09:00–18:00 · GND bis 2.500 ft MSL</div>');
  has(h, '<b>B</b> Zeit unlesbar · ≈' + NB + '490' + NB + 'ft AGL (150 m AGL) bis FL095 ⚠ <span class="ai-prob">Angaben unvollständig</span></div>');
});

test('Höhen in ft mit deutscher Schreibweise; in keinem Zustand eine Höhe in m MSL oder «m über»', () => {
  const e = env(NOW_OK);
  assert.equal(e.aiFeet(3480), '3.500' + NB + 'ft MSL');
  assert.equal(e.aiFeet(925), '900' + NB + 'ft MSL');
  assert.deepEqual([e.aiFeet(null), e.aiFeet('3500'), e.aiFeet(NaN), e.aiFeet(undefined)], [null, null, null, null]);
  assert.equal(e.aiDabsLevel('1350m / 4500ft'), '4.500' + NB + 'ft MSL');
  assert.equal(e.aiDabsLevel('1500m'), '≈' + NB + '4.920' + NB + 'ft MSL');
  assert.deepEqual(['FL130', 'GND', '5000FT AMSL', 'UNL', '', undefined].map(e.aiDabsLevel), ['FL130', 'GND', '5.000FT AMSL', 'UNL', '', '']);
  assert.equal(e.aiEdrLevel('762 m AGL'), '≈' + NB + '2.500' + NB + 'ft AGL (762 m AGL)');
  assert.deepEqual(['GND', 'FL095', '2500 ft MSL', '', null].map(e.aiEdrLevel), ['GND', 'FL095', '2.500 ft MSL', '', '']);
  // Modelltexte: «3500 ft» -> «3.500 ft», Schweizer Apostroph -> Punkt, «in Wolke» -> «in Wolken»; hPa, FL, Uhrzeiten bleiben
  assert.equal(e.aiDe("Basis 3500 ft MSL, Kämme 4'600 ft, 1013 hPa, FL130, 14:30, Belchen in Wolke."),
    'Basis 3.500 ft MSL, Kämme 4.600 ft, 1013 hPa, FL130, 14:30, Belchen in Wolken.');
  const states = [[OK, NOW_OK], [OK, T('2026-12-02T16:30:00Z')], [load('fehlgeschlagen.json'), T('2026-12-02T13:45:00Z')],
    [load('laeuft.json'), T('2026-12-02T10:02:00Z')], [load('aus_skript.json'), Date.parse(load('aus_skript.json').generated_at_utc) + 5 * MIN]];
  for (const [d, t] of states) {
    const h = render(d, t).split(NB).join(' ').replace(/&nbsp;/g, ' ');
    assert.ok(!/\d\s?m\s?(?:MSL|über|ü\.)/.test(h), 'Höhe in m: ' + (h.match(/.{40}\d\s?m\s?(?:MSL|über|ü\.).{10}/) || [''])[0]);
    assert.ok(!/hermik/.test(h));
  }
});

// Erlaubte Tags und Attribute im Fenster; alles andere wäre eingeschleust
function badTags(html) {
  const bad = [];
  for (const m of html.matchAll(/<\/?([a-zA-Z][a-zA-Z0-9]*)([^>]*)>/g)) {
    const tag = m[1].toLowerCase(), attrs = m[2];
    if (!['div', 'span', 'b', 'br', 'dl', 'dt', 'dd', 'details', 'summary', 'a', 'svg', 'path'].includes(tag) || /\bon\w+\s*=|javascript:/i.test(attrs)) bad.push(m[0]);
    if ((tag === 'svg' || tag === 'path') && m[0] !== '</svg>' && !TRI(true).includes(m[0]) && !TRI(false).includes(m[0])) bad.push(m[0]);   // nur das feste Dreieck
    if (tag === 'svg' || tag === 'path' || m[0] === '<span class="ai-st-pfeil" aria-hidden="true">') continue;   // fester Pfeil
    for (const a of attrs.matchAll(/\s([a-zA-Z-]+)=/g)) if (!['class', 'style', 'href', 'target', 'rel', 'id'].includes(a[1].toLowerCase())) bad.push(m[0]);
    for (const a of attrs.matchAll(/\sid="([^"]*)"/g)) if (!['ai-ziel-dabs', 'ai-ziel-hb'].includes(a[1])) bad.push(m[0]);   // ids nur fest
    for (const a of attrs.matchAll(/\shref="([^"]*)"/g)) if (a[1].startsWith('#') && !['#ai-ziel-dabs', '#ai-ziel-hb'].includes(a[1])) bad.push(m[0]);
  }
  return bad;
}
const XSS_MARKS = ['headline', 'text', 'sicht', 'nebel', 'niederschlag', 'region', 'titel', 'satz', 'tag', 'problem', 'gebiet', 'notam', 'zeit',
  'unten', 'dabstext', 'dabsfilter', 'edrname', 'edrzeit', 'edrunten', 'edroben', 'edrfilter', 'hbheute', 'hbnext'];
function xssCheck(h, marks) {
  assert.deepEqual(badTags(h), [], 'eingeschleuste Tags');
  assert.ok(!/<img|<script/i.test(h), 'roh: ' + (h.match(/.{30}<(?:img|script).{30}/i) || [''])[0]);
  const missing = marks.filter((m) => !h.includes('&#39;' + m + '&#39;'));
  assert.deepEqual(missing, [], 'nicht maskiert angezeigt');
}

test('XSS: alle Textfelder (Briefing, Himmel, Regionen, Kameras, DABS, dipul, Heuberg, Fehler) maskiert, nur feste Tags', () => {
  const X = load('xss.json');
  const h = render(X, NOW_OK);
  xssCheck(h, XSS_MARKS);
  has(h, '&quot;&gt;&lt;script&gt;alert(&#39;text&#39;)&lt;/script&gt; Basis 3.500 ft MSL');
  // Heuberg im Luftraum (Kästen seit 06.12.): Text und nächste Aktivierung maskiert, Farbe nur aus dem Zustand
  has(luftraum(h), hbKasten('ED-R 132 A', 'nicht auswertbar', GREY) +
    hbKasten('ED-R 132 B', 'aktiv gemeldet: &lt;img src=x onerror=alert(&#39;hbheute&#39;)&gt;', AKTIV,
      'nächste Aktivierung &quot;&gt;&lt;script&gt;alert(&#39;hbnext&#39;)&lt;/script&gt;'));
  // Fehlertext im Zustand «fehlgeschlagen»
  const f = render(Object.assign(clone(X), { ok: false, attempted_at_utc: '2026-12-02T09:40:00+00:00',
    error: "<img src=x onerror=alert('fehler')>" }), NOW_OK);
  xssCheck(f, XSS_MARKS.concat(['fehler']));
  // Kopfknopf: Titel und Zeit nur aus festen Texten und Uhrzeiten
  const b = button(X, NOW_OK);
  assert.ok(!/[<>"]/.test(b.title + b.time), b.title + ' ' + b.time);
});

test('Vertrag: der vom Skript erzeugte Datensatz (tests/fixtures/ki/aus_skript.json) wird vollständig dargestellt', () => {
  const R = load('aus_skript.json');
  const now = Date.parse(R.generated_at_utc) + 5 * MIN;
  const e = env(now);
  e.set(R);
  const h = e.html();
  assert.equal(e.state().kind, 'ok');
  const lage = e.AI_LAGE[R.briefing.lage];
  assert.ok(lage, 'Lage ' + R.briefing.lage);
  has(h, '<span>Flugwetter: ' + lage.label + '</span>');
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  has(h, esc(e.aiDe(R.briefing.headline)));
  has(h, esc(e.aiDe(R.briefing.text)));
  // Felder, die die Seite liest, schreibt der Job (Höhen in ft)
  ['wolkenbasis_ft', 'nebel_obergrenze_ft', 'schneegrenze_ft'].forEach((k) => assert.ok(k in R.himmel, k));
  assert.ok(!Object.keys(R.himmel).some((k) => /_m$/.test(k)) && !('thermik' in R), 'keine Meter- und Thermik-Felder');
  if (typeof R.himmel.wolkenbasis_ft === 'number') has(h, e.aiFeet(R.himmel.wolkenbasis_ft));
  // jede Region und jeder Aufzählungswert hat eine Anzeige
  for (const r of R.himmel.regionen) {
    assert.ok(Object.prototype.hasOwnProperty.call(e.AI_MAPS.region, r.region), 'Region ohne Anzeige: ' + r.region);
    has(h, '<b>' + e.AI_MAPS.region[r.region] + '</b> ' + esc(e.aiDe(r.zustand)));
  }
  for (const [k, map] of [['basis_quelle', 'basis_quelle'], ['sicht', 'sicht'], ['nebel', 'nebel'], ['niederschlag', 'niederschlag']]) {
    const v = R.himmel[k];
    if (v !== null) assert.ok(Object.prototype.hasOwnProperty.call(e.AI_MAPS[map], v), k + ' = ' + v);
  }
  has(h, '<summary class="ai-sec">Kameras (' + R.kameras.length + ')</summary>');
  for (const k of R.kameras) {
    has(h, '<b>' + esc(k.titel) + '</b>');
    assert.ok(k.problem === 'keins' || Object.prototype.hasOwnProperty.call(e.AI_MAPS.problem, k.problem), k.problem);
  }
  // Luftraum vom selben Tag: Heuberg-Zeilen, dipul-Treffer, DABS-Einträge
  has(h, '<span>ED-R 132 A: ');
  has(h, '<span>ED-R 132 B: ');
  for (const t of R.edr.treffer) has(h, '<b>' + esc(t.name) + '</b> ' + esc(t.zeit) + ' · ' + esc((e.aiEdrLevel(t.unten) || '?') + ' bis ' + (e.aiEdrLevel(t.oben) || '?')));
  for (const t of R.dabs.treffer) has(h, esc([t.gebiet, t.notam].filter(Boolean).join(' · ')));
  hasNot(h, 'nicht auswertbar');
  const b = button(R, now);
  assert.ok(b.title.startsWith('Briefing, Flugwetter ' + lage.label.toLowerCase() + ', Stand '), b.title);
});

test('Fuss des KI-Fensters: rote Zeile «Diese Information ersetzt keine Flugplanung.»; Kopfknopf sichtbar', () => {
  const note = /<div class="brf-modal" id="ai-modal"[\s\S]*?<div class="brf-note">([\s\S]*?)<\/div>/.exec(SRC)[1];
  assert.ok(/eigene Beobachtung\.\s*<span class="ai-pflicht">Diese Information ersetzt keine Flugplanung\.<\/span>\s*$/.test(note), note);
  assert.ok(/\.brf-note \.ai-pflicht \{[^}]*color: #f87171; font-weight: 700;/.test(SRC));
  assert.ok(/<button class="top-btn ai-btn" id="ai-toggle" type="button" onclick="openAiModal\(\)" aria-haspopup="dialog" title="Briefing">/.test(SRC));
});

/* ── Mutationsproben: jede Änderung muss ein Test bemerken ── */
function mutated(from, to) {
  assert.equal(KI.split(from).length - 1, 1, 'Mutationsstelle nicht eindeutig: ' + from);
  return KI.replace(from, to);
}
const fails = async (fn) => { try { await fn(); return false; } catch (e) { return true; } };

test('Mutationsproben: Maskierung, Regionen-Zuordnung, ft-Anzeige, dipul-Umrechnung, Zustand «läuft», Abruf ohne Datei', async () => {
  const X = load('xss.json');
  const R = load('aus_skript.json');
  const cases = [
    ['Headline ohne escHtml', mutated("escHtml(aiDe(b.headline || ''))", "aiDe(b.headline || '')"),
      (code) => { const e = makeEnv(code, NOW_OK); e.set(X); xssCheck(e.html(), XSS_MARKS); }],
    ['Regionen-Schlüssel «jura» statt «jura_mittelland»', mutated("jura_mittelland: 'Jura und Mittelland'", "jura: 'Jura und Mittelland'"),
      (code) => {
        const e = makeEnv(code, Date.parse(R.generated_at_utc) + 5 * MIN);
        e.set(R);
        const h = e.html();
        for (const r of R.himmel.regionen) has(h, '<b>' + e.AI_MAPS.region[r.region] + '</b>');
      }],
    ['Wolkenbasis wie Meter umgerechnet', mutated("return (typeof v === 'number' && isFinite(v)) ? aiThousands(Math.round(v / 100) * 100)",
      "return (typeof v === 'number' && isFinite(v)) ? aiThousands(aiFtRound(v))"),
      (code) => assert.equal(makeEnv(code, NOW_OK).aiFeet(3480), '3.500' + NB + 'ft MSL')],
    ['dipul-Meter nicht umgerechnet', mutated('      if (!q) return aiDeAlt(s);', '      return aiDeAlt(s);'),
      (code) => assert.equal(makeEnv(code, NOW_OK).aiEdrLevel('762 m AGL'), '≈' + NB + '2.500' + NB + 'ft AGL (762 m AGL)')],
    ['«läuft» schon nach 1 min vorbei', mutated('AI_RUNNING_MIN = 10', 'AI_RUNNING_MIN = 1'),
      (code) => {
        const e = makeEnv(code, T('2026-12-02T10:02:40Z'));
        e.set(load('laeuft.json'));
        e.button();
        assert.equal(e.doc.els['ai-toggle'].title, 'Briefing, wird gerade erstellt');
      }],
    ['ED-R 132 jetzt aktiv wieder rot', mutated('if (x.lvl === 2 || x.lvl === 1) return AI_HW;', "if (x.lvl === 2) return '#ef4444'; if (x.lvl === 1) return AI_HW;"),
      (code) => { const e = makeEnv(code, NOW_OK); e.set(OK); const h = e.html(); hasNot(oben(h) + luftraum(h), RED); }],
    ['ED-R 132 ohne Sprung', mutated("var zHb = aiHatZiel(lr, AI_ZIEL.hb) ? '#' + AI_ZIEL.hb : '';", "var zHb = '';"),
      (code) => { const e = makeEnv(code, NOW_OK); e.set(OK); assert.equal(oben(e.html()).split(HB_A).length - 1, 2); }],
    ['DABS ohne Sprung', mutated('aiDabsZeileOben(dm, aiHatZiel(lr, AI_ZIEL.dabs))', 'aiDabsZeileOben(dm, false)'),
      (code) => { const e = makeEnv(code, NOW_OK); e.set(OK); has(oben(e.html()), 'href="#ai-ziel-dabs"'); }],
    // seit Paket 1 (08.12.2026) fängt p1Quelle den Fehlschlag; die Seite setzt ohne Stand «keine Datei» (null)
    ['Abruf ohne Fehlerbehandlung', mutated('if (r.d) ai.data = r.d; else if (ai.data === undefined) ai.data = null;', 'ai.data = r.d || undefined;'),
      async (code) => {
        const e = makeEnv(code, NOW_OK, { fetch: () => Promise.reject(new Error('Netz weg')) });
        await e.load();
        assert.equal(e.ai.data, null);
      }]
  ];
  for (const [label, code, check] of cases) {
    assert.ok(await fails(() => check(code)), 'Mutante nicht erkannt: ' + label);
    assert.ok(!(await fails(() => check(KI))), 'Original fällt durch: ' + label);   // die Probe prüft wirklich etwas
  }
});
