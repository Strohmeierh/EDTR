// Paket 1 (08.12.2026), Seite EDTR: Kameras (Status vor Bild, Adresse mit t=lastChange, Statusausfall, Ladefehler,
// Erstladung, stehende Statusdatei), Lader mit letztem gutem Stand (Start aus dem Speicher, Fehlabruf, Schnittstelle des
// Rechners, eine Open-Meteo-Abfrage, METAR/TAF aus dem Speicher), Rückfall von der Platzstation und die Grenzen 20 und
// 45 min, Verbindungszeile, Minutentakt, Rückkehr in den Tab, Sonnenzeile mit «Flugtag bis», Schrift; dazu
// Mutationsproben. Nachbesserung (08.12.2026): keine «Jetzt»-Zeile mehr, wieder der Wind-Chip mit den Zusätzen (Platz),
// (Möhlin), (Basel), ohne veralteten Wert; Erstladung wartet höchstens 300 ms, kein Bild wird beim Start zweimal geladen.
// Vorbild: tests/paket1-seite.test.js der LSZK-Seite. Ohne Kamera im 5-Minuten-Raster (gibt es in EDTR nicht) und ohne
// Thermik und Betriebsschluss (nur LSZK).
// Kamerateil: Ausschnitt der Seite mit gestelltem DOM, Bildern, Zeitgebern und fetch. Übriges: das ganze Hauptskript
// mit gestelltem DOM (Rauchtest), gestellter Uhr, localStorage und Netz; für den Test hängt es eine Liste interner
// Funktionen an window.__t (nur im ausgewerteten Text, nicht in der Datei).
// Aufruf im Repo-Root: node --test
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const SRC = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').replace(/\r\n/g, '\n');
function cut(from, to, src) {
  src = src || SRC;
  const a = src.indexOf(from);
  if (a < 0 || src.indexOf(from, a + 1) >= 0) throw new Error('Anker in index.html fehlt oder ist nicht eindeutig: ' + from);
  const b = src.indexOf(to, a);
  if (b < 0) throw new Error('Endanker in index.html fehlt: ' + to);
  return src.slice(a, b);
}
// Vom Job geschriebene Dateien (data/*.json) liest der Test nie aus dem Repo, sondern eingefroren aus tests/fixtures/paket1/
// (Stand f7d2e95 vom 08.12.2026); sonst kippen die Erwartungen mit jedem Lauf des Bots
const fixture = (name) => fs.readFileSync(path.join(__dirname, 'fixtures', 'paket1', name), 'utf8');
const clone = (o) => JSON.parse(JSON.stringify(o));
const MIN = 60000;
const NOW = Date.parse('2026-12-08T13:40:00Z');                 // 14:40 in Herten; Fixtures der Datendateien vom selben Tag
const GRAU = '#64748b', GRUEN = '#10b981', GELB = '#f59e0b', ROT = '#ef4444';
const tick = async (n) => { for (let i = 0; i < (n || 8); i++) await new Promise((r) => setImmediate(r)); };
function mkStore(init) {
  const m = new Map(Object.entries(init || {}));
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
}
const eintrag = (t, d) => JSON.stringify({ v: 1, t, d });

/* ════════ Kameras ════════ */
const CAM_CODE = cut('    var P1 = { ', '    /* ── Sonnenzeile mit Restzeit');
const K1 = 'https://wsrv.nl/?url=roussis.ch/webcam/snapshot.jpg', K2 = 'https://wsrv.nl/?url=bussimmobilien.roundshot.com/cams/943/medium';
const ANZEIGE = '&w=900&h=506&fit=cover&output=webp&q=75';
function classes(init) {
  const s = new Set(init);
  return { add: (...c) => c.forEach((x) => s.add(x)), remove: (...c) => c.forEach((x) => s.delete(x)), contains: (c) => s.has(c), list: () => [...s].sort() };
}
function camEnv(o) {
  o = o || {};
  const clock = { now: o.now || NOW };
  class TickDate extends Date { constructor(...a) { if (a.length) super(...a); else super(clock.now); } static now() { return clock.now; } }
  function card(src) {
    const dot = { classList: classes(['status-dot']), title: '' };
    const header = { dot, ts: null };
    header.querySelector = (sel) => (sel === '.cam-timestamp' ? header.ts : (sel === '.status-dot' ? dot : null));
    header.insertBefore = (span) => { header.ts = span; };
    header.appendChild = (span) => { header.ts = span; };
    const container = { classList: classes(['media-container']) };
    const c = { querySelector: header.querySelector };
    const img = {
      tagName: 'IMG', attrs: { 'data-src': src }, dataset: {}, style: {},
      classList: classes(['live-cam']), src: 'data:image/gif;base64,R0lG',
      getAttribute(n) { return Object.prototype.hasOwnProperty.call(this.attrs, n) ? this.attrs[n] : null; },
      closest(sel) { return sel === '.cam-card' ? c : (sel === '.media-container' ? container : null); }
    };
    return { img, header, dot, container };
  }
  const cams = [card(K1), card(K2)];
  const created = [], pending = [], intervals = [], timers = [], listeners = {}, calls = [];
  class FakeImage { constructor() { this.srcs = []; created.push(this); } set src(v) { this.srcs.push(v); } get src() { return this.srcs[this.srcs.length - 1]; } }
  let ioCb = null;
  class IO { constructor(cb) { ioCb = cb; } observe() {} }
  const lastEl = { textContent: '–' };
  const document = {
    hidden: false, getElementById: (id) => (id === 'last-refresh' ? lastEl : null), createElement: () => ({ className: '', textContent: '', title: '' }),
    querySelectorAll: (sel) => (sel === '.cam-header' ? cams.map((c) => c.header) : (sel === 'img.live-cam' ? cams.map((c) => c.img) : [])),
    addEventListener: (ev, f) => { listeners[ev] = f; }
  };
  const store = o.store || mkStore();
  const env = {
    Image: FakeImage, Date: TickDate, IntersectionObserver: IO, document, localStorage: store,
    fetch: (url) => new Promise((res, rej) => pending.push({ url, res, rej })),
    setInterval: (f, ms) => intervals.push({ f, ms }),
    setTimeout: (f, ms) => { timers.push({ f, ms, an: clock.now + ms, aktiv: true }); return timers.length; },
    clearTimeout: (id) => { if (timers[id - 1]) timers[id - 1].aktiv = false; },
    ai: { loadedAt: clock.now }, wxLoadedAt: 0,
    loadAi: () => calls.push('loadAi'), loadWetter: () => calls.push('loadWetter'), loadOpenMeteo: () => calls.push('loadOpenMeteo'),
    renderBriefing: () => calls.push('renderBriefing'), renderSun: () => calls.push('renderSun'),
    wxPlatzAbgelaufen: () => calls.push('wxPlatzAbgelaufen')
  };
  new Function(...Object.keys(env), o.code || CAM_CODE).call({}, ...Object.values(env));
  const api = {
    clock, cams, created, pending, intervals, timers, listeners, lastEl, store, calls,
    img: (i) => cams[i].img, ts: (i) => (cams[i].header.ts ? cams[i].header.ts.textContent : null), dot: (i) => cams[i].dot,
    show: () => ioCb(cams.map((c) => ({ isIntersecting: true, target: c.img }))),
    hide: (i) => ioCb([{ isIntersecting: false, target: cams[i].img }]), zeig: (i) => ioCb([{ isIntersecting: true, target: cams[i].img }]),
    // Statusabfrage beantworten: Objekt = HTTP 200, null = HTTP 503 (status: die nächste; antwort: eine bestimmte)
    antwort: async (p, s) => {
      assert.ok(p && p.url.startsWith('data/cam-status.json?t='), 'erwartet Statusabfrage, nicht ' + (p && p.url));
      p.res(s === null ? { ok: false, status: 503, json: () => Promise.reject(new Error('503')) } : { ok: true, status: 200, json: () => Promise.resolve(clone(s)) });
      await tick();
    },
    status: (s) => api.antwort(pending.shift(), s),
    takt: async (s) => { intervals.find((x) => x.ms === 90000).f(); await api.status(s); },
    fire: async (ms) => { timers.forEach((t) => { if (t.aktiv && t.ms === ms) { t.aktiv = false; t.f(); } }); await tick(); },
    // Uhr um ms vorstellen; fällige Zeitgeber laufen nach ihrer Fälligkeit, die Uhr steht dabei auf ihrer Zeit
    laufe: async (ms) => {
      const bis = clock.now + ms;
      for (let t; (t = timers.filter((x) => x.aktiv && x.an <= bis).sort((a, b) => a.an - b.an)[0]);) {
        clock.now = Math.max(clock.now, t.an);
        t.aktiv = false;
        t.f();
        await tick();
      }
      clock.now = bis;
      await tick();
    }
  };
  return api;
}
const ST = (a, b) => ({ [K1]: { hash: 'a', lastChange: a, source: 'origin' }, [K2]: { hash: 'b', lastChange: b, source: 'origin' } });
const T1 = NOW - 12 * MIN, T2 = NOW - 3 * MIN;
const WARTE = 300;                                              // CAM_WARTE_MS der Seite; im Test fest (Mutationsprobe 2000 ms)

async function camStatusVorBild(code) {
  const e = camEnv({ code });
  e.show();
  await tick();
  assert.equal(e.created.length, 0, 'kein Bild vor dem Status');
  await e.status(ST(T1, T2));
  assert.equal(e.created.length, 2);
  assert.equal(e.created[0].src, K1 + ANZEIGE + '&t=' + T1, 'Adresse mit der Änderungszeit');
  assert.equal(e.created[1].src, K2 + ANZEIGE + '&t=' + T2);
  e.created.forEach((i) => i.onload());
  assert.deepEqual([e.img(0).src, e.img(0).dataset.loadedChange, e.ts(0), e.dot(0).classList.list()],
    [e.created[0].src, String(T1), 'vor 12 min', ['age-yellow', 'status-dot']]);
  assert.notEqual(e.lastEl.textContent, '–', 'Letzter Refresh gesetzt');
  assert.ok(e.store.m.has('edtr-p1-cam'), 'Status gespeichert');
  // unveränderter Status: kein neues Bild, nur das Alter
  e.clock.now += 2 * MIN;
  await e.takt(ST(T1, T2));
  assert.equal(e.created.length, 2, 'unverändert: kein neues Bild');
  assert.equal(e.ts(0), 'vor 14 min');
  return e;
}
test('Kameras: erst der Status, dann das Bild; Adresse endet auf &t=<lastChange>; unveränderter Status lädt nicht', () => camStatusVorBild());

async function camStatusFehler(code) {
  const e = await camStatusVorBild(code);
  e.lastEl.textContent = 'MARKE';
  for (let n = 1; n <= 2; n++) {
    e.clock.now += 90000;
    await e.takt(null);
    assert.equal(e.created.length, 2, n + '. Statusfehler: kein Bild lädt');
    assert.equal(e.lastEl.textContent, 'MARKE', 'Letzter Refresh bleibt');
    assert.equal(e.img(0).src, e.created[0].src, 'Bild bleibt');
  }
  assert.equal(e.ts(0), 'vor 17 min', 'Alter neu gerechnet');
  // dritter Fehlschlag in Folge: wieder zeitgesteuert mit frischer Adresse
  e.clock.now += 90000;
  await e.takt(null);
  assert.equal(e.created.length, 4, 'dritter Fehler lädt zeitgesteuert');
  assert.equal(e.created[2].src, K1 + ANZEIGE + '&t=' + e.clock.now);
  assert.equal(e.lastEl.textContent, 'MARKE');
  e.created.slice(2).forEach((i) => i.onload());
  // jeder weitere Fehlschlag lädt wieder mit der Uhrzeit, auch wenn das Rückfallbild schon da ist (Prüfung, Punkt 2)
  e.clock.now += 90000;
  await e.takt(null);
  assert.deepEqual(adressen(e).slice(4), [K1 + ANZEIGE + '&t=' + e.clock.now, K2 + ANZEIGE + '&t=' + e.clock.now], 'vierter Fehler lädt wieder');
  const S = e.clock.now;
  e.created.slice(4).forEach((i) => i.onload());
  // Status wieder da: Zähler zurück. Er ist nach dem Rückfallbild (Uhrzeit S) abgerufen: ein anderer Stand als der
  // angezeigte lädt einmal mit t=lastChange, auch wenn lastChange vor S liegt (Nachbesserung); der gleiche nicht
  e.clock.now += 90000;
  await e.takt(ST(T1 + 9 * MIN, T2));
  assert.equal(e.created.length, 7, 'anderer Stand lädt einmal, gleicher nicht');
  assert.equal(e.created[6].src, K1 + ANZEIGE + '&t=' + (T1 + 9 * MIN));
  e.created[6].onload();
  assert.deepEqual([e.img(0).dataset.loadedChange, e.ts(0)], [String(T1 + 9 * MIN), 'vor 12 min']);
  assert.notEqual(e.lastEl.textContent, 'MARKE');
  e.clock.now += 90000;
  await e.takt(ST(S + MIN, T2));
  assert.equal(e.created.length, 8, 'jüngerer Stand: lädt');
  assert.equal(e.created[7].src, K1 + ANZEIGE + '&t=' + (S + MIN));
}
test('Kameras: Statusausfall lädt kein Bild, «Letzter Refresh» bleibt, Alter neu; ab dem dritten Fehlschlag zeitgesteuert', () => camStatusFehler());

async function camLadefehler(code) {
  const e = await camStatusVorBild(code);
  const alt = e.created[0].src;
  e.clock.now += 90000;
  const T3 = e.clock.now - MIN;
  await e.takt(ST(T3, T2));
  assert.equal(e.created.length, 3);
  const f = e.created[2];
  assert.equal(f.src, K1 + ANZEIGE + '&t=' + T3);
  assert.ok(e.img(0).classList.contains('loaded'), 'angezeigtes Bild bleibt beim Nachladen');
  f.onerror();
  assert.deepEqual(f.srcs, [K1 + ANZEIGE + '&t=' + T3, K1 + ANZEIGE + '&t=' + e.clock.now], 'einmal sofort mit frischer Adresse nachgefasst');
  f.onerror();
  assert.equal(e.img(0).src, alt, 'altes Bild bleibt');
  assert.equal(e.img(0).dataset.loadError, '1');
  assert.deepEqual(e.dot(0).classList.list(), ['age-red', 'status-dot'], 'Punkt rot');
  assert.equal(e.dot(0).title, 'Bild konnte nicht geladen werden – angezeigt wird das Bild von 14:28');
  assert.equal(e.ts(0), 'vor 15 min', 'Alter des angezeigten Bildes (14:28), nicht des Status (14:42)');
  // nächster Takt: erneuter Versuch, Erfolg löscht den Fehler
  e.clock.now += 90000;
  await e.takt(ST(T3, T2));
  assert.equal(e.created.length, 4);
  e.created[3].onload();
  assert.deepEqual([e.img(0).dataset.loadError, e.dot(0).title, e.ts(0), e.img(0).dataset.loadedChange], ['', '', 'vor 2 min', String(T3)]);
  // ohne angezeigtes Bild: Ersatzbild wie bisher
  const n = camEnv({ code });
  n.show();
  await n.status(ST(T1, T2));
  n.created[0].onerror();
  n.created[0].onerror();
  assert.ok(n.img(0).src.startsWith('data:image/svg+xml'), 'Ersatzbild');
  assert.notEqual(n.img(0).dataset.loadError, '1');
}
test('Kameras: Ladefehler fasst einmal nach; altes Bild bleibt, Punkt rot mit Hinweis, Alter des angezeigten Bildes; ohne Bild Ersatzbild', () => camLadefehler());

test('Kameras ohne Statuseintrag wie bisher: Adresse mit der Uhrzeit, Alter unbekannt; Notschalter bildZeit', async () => {
  const e = camEnv();
  e.show();
  await e.status({});
  assert.equal(e.created[0].src, K1 + ANZEIGE + '&t=' + NOW);
  e.created[0].onload();
  assert.deepEqual([e.ts(0), e.dot(0).classList.list()], ['', ['age-unknown', 'status-dot']]);
  // P1.bildZeit = false: Adresse mit der Uhrzeit, Alter weiter aus dem Status
  const b = camEnv({ code: CAM_CODE.replace('speicher: true, bildZeit: true,', 'speicher: true, bildZeit: false,') });
  b.show();
  await b.status(ST(T1, T2));
  assert.equal(b.created[0].src, K1 + ANZEIGE + '&t=' + NOW);
  b.created[0].onload();
  assert.deepEqual([b.ts(0), b.img(0).dataset.loadedChange], ['vor 12 min', String(T1)]);
});

test('Kameras: Erstladung mit gespeichertem Status bis 15 min sofort, älter nach 300 ms mit dem gespeicherten, ohne Speicher mit der Uhrzeit', async () => {
  const T0 = NOW - 20 * MIN;                                   // Statusdatei lebt (jüngstes lastChange bis 30 min)
  const frisch = camEnv({ store: mkStore({ 'edtr-p1-cam': eintrag(NOW - 10 * MIN, ST(T0, T0)) }) });
  frisch.show();
  await tick();
  assert.equal(frisch.created.length, 2, 'sofort, vor der Antwort');
  assert.equal(frisch.created[0].src, K1 + ANZEIGE + '&t=' + T0);
  frisch.created[0].onload();
  assert.equal(frisch.ts(0), 'vor 20 min', 'Alter aus dem gespeicherten Status');
  const alt = camEnv({ store: mkStore({ 'edtr-p1-cam': eintrag(NOW - 20 * MIN, ST(T0, T0)) }) });
  alt.show();
  await alt.laufe(WARTE - 1);
  assert.equal(alt.created.length, 0, 'wartet auf den Status');
  await alt.laufe(1);
  assert.equal(alt.created.length, 2, 'nach 300 ms');
  assert.equal(alt.created[0].src, K1 + ANZEIGE + '&t=' + T0, 'mit dem gespeicherten Status jeden Alters');
  const ohne = camEnv();
  ohne.show();
  await ohne.laufe(WARTE);
  assert.equal(ohne.created[0].src, K1 + ANZEIGE + '&t=' + (NOW + WARTE), 'ohne Speicher wie bisher mit der Uhrzeit');
  // kommt der Status später doch noch (sein Abruf begann vor dem Bild): übernommen statt ein zweites Mal geladen
  // (Nachbesserung)
  await ohne.status(ST(T1, T2));
  assert.equal(ohne.created.length, 2);
});

async function camSperre(code) {
  const e = await camStatusVorBild(code);
  e.clock.now += 90000;
  await e.takt(ST(NOW, T2));
  assert.equal(e.created.length, 3);
  e.clock.now += 30000;
  await e.takt(ST(NOW, T2));
  assert.equal(e.created.length, 3, 'derselbe Stand: unter 60 s kein zweiter Versuch');
  e.clock.now += 5000;
  await e.takt(ST(NOW + MIN, T2));
  assert.equal(e.created.length, 4, 'neuerer Stand: sofort ein neuer Versuch, auch unter 60 s');
  assert.equal(e.created[3].src, K1 + ANZEIGE + '&t=' + (NOW + MIN));
  e.created[2].onload();                                      // überholte Antwort
  assert.equal(e.img(0).src, e.created[0].src, 'überholte Antwort ohne Wirkung');
  e.created[3].onload();
  assert.equal(e.img(0).dataset.loadedChange, String(NOW + MIN));
  e.created[2].onerror();                                     // überholter Fehlschlag
  e.created[2].onerror();
  assert.deepEqual([e.img(0).dataset.loadError, e.img(0).src], ['', e.created[3].src], 'überholter Fehlschlag ohne Wirkung');
  return e;
}
async function camRueckkehr(code) {
  const e = await camSperre(code);
  // Rückkehr: Kameras, Prognose, Ampel und Sonnenzeile; das Briefing erst nach 10 min
  e.calls.length = 0;
  e.listeners.visibilitychange();
  assert.ok(e.pending.some((p) => p.url.startsWith('data/cam-status.json?t=')));
  assert.deepEqual(e.calls, ['loadOpenMeteo', 'wxPlatzAbgelaufen', 'renderBriefing', 'renderSun']);
  e.clock.now = NOW + 10 * MIN + 1;                           // ai.loadedAt = NOW
  e.calls.length = 0;
  e.listeners.visibilitychange();
  assert.deepEqual(e.calls, ['loadAi', 'loadOpenMeteo', 'wxPlatzAbgelaufen', 'renderBriefing', 'renderSun']);
}
test('Kameras: Laufnummer gegen überholte Antworten; Sperre 60 s nur für denselben Stand; Rückkehr in den Tab, Briefing nach 10 min', () => camRueckkehr());

test('Kameras: gespeicherter Status A lädt noch, Status B mit neuerem Stand kommt: sofort ein neuer Versuch', async () => {
  const T0 = NOW - 5 * MIN;
  const e = camEnv({ store: mkStore({ 'edtr-p1-cam': eintrag(NOW - 2 * MIN, ST(T0, T0)) }) });
  e.show();
  await tick();
  assert.equal(e.created.length, 2, 'sofort mit dem gespeicherten Status');
  await e.status(ST(T0 + 3 * MIN, T0));
  assert.equal(e.created.length, 3, 'neuer Stand für K1: nicht bis zum nächsten Takt warten');
  assert.equal(e.created[2].src, K1 + ANZEIGE + '&t=' + (T0 + 3 * MIN));
  e.created[0].onload();
  assert.equal(e.img(0).dataset.p1Bild, undefined, 'überholt');
  e.created[2].onload();
  assert.equal(e.img(0).dataset.loadedChange, String(T0 + 3 * MIN));
  // K2 lädt noch mit demselben Stand: der Takt startet keinen zweiten Versuch
  e.clock.now += 30000;
  await e.takt(ST(T0 + 3 * MIN, T0));
  assert.equal(e.created.length, 3);
});

async function camUeberholt(code) {
  const e = await camStatusVorBild(code);
  e.clock.now += 90000;
  e.intervals.find((x) => x.ms === 90000).f();                 // Takt: Abruf A
  e.clock.now += 5000;
  e.listeners.visibilitychange();                              // Rückkehr: Abruf B
  const [a, b] = [e.pending.shift(), e.pending.shift()];
  await e.antwort(b, ST(T1 + 10 * MIN, T2));
  assert.equal(e.created.length, 3);
  e.created[2].onload();
  await e.antwort(a, ST(T1, T2));                              // die ältere Antwort zuletzt
  assert.equal(e.created.length, 3, 'kein Bild mit dem älteren Stand');
  assert.equal(e.img(0).dataset.loadedChange, String(T1 + 10 * MIN));
  assert.equal(JSON.parse(e.store.m.get('edtr-p1-cam')).d[K1].lastChange, T1 + 10 * MIN, 'Speicher hält den neueren Status');
  e.clock.now += 90000;
  await e.takt(ST(T1 + 10 * MIN, T2));
  assert.equal(e.created.length, 3, 'camStatus nicht zurückgefallen: nichts nachzuladen');
  assert.equal(e.ts(0), 'vor 7 min');
}
test('Kameras: Takt und Rückkehr überlappen, die ältere Antwort kommt zuletzt: Status und Speicher fallen nicht zurück', () => camUeberholt());

async function camRueckfall(code) {
  const e = camEnv({ code });
  e.show();
  await e.status(null);                                        // Erstabruf scheitert
  assert.equal(e.lastEl.textContent, '–', '«Letzter Refresh» bleibt beim gescheiterten Erstabruf');
  assert.equal(e.created.length, 2, 'gescheiterter Erstabruf: Bilder sofort mit der Uhrzeit');
  e.created.forEach((i) => i.onload());
  // dreimal kurz nacheinander in den Tab zurück, alles scheitert: kein Rückfall nach Sekunden
  for (let n = 0; n < 3; n++) {
    e.clock.now += 5000;
    e.listeners.visibilitychange();
    await e.status(null);
  }
  assert.equal(e.created.length, 2, 'vier Fehlschläge in 15 s: kein Rückfall');
  // zwei Takte nach dem ersten Fehlschlag: Rückfall mit frischer Adresse
  e.clock.now = NOW + 2 * 90000;
  await e.takt(null);
  assert.equal(e.created.length, 4, 'nach zwei Takten');
  assert.equal(e.created[2].src, K1 + ANZEIGE + '&t=' + e.clock.now);
  e.created.slice(2).forEach((i) => i.onload());
  // Erfolg setzt den Zähler zurück: danach erst wieder drei Fehlschläge über zwei Takte. Der Status ist nach dem
  // zeitgesteuerten Bild abgerufen: seine Stände laden, auch wenn sie älter sind als das Bild (Nachbesserung)
  e.clock.now += 90000;
  await e.takt(ST(T1, T2));
  assert.equal(e.created.length, 6);
  e.created.slice(4).forEach((i) => i.onload());
  assert.notEqual(e.lastEl.textContent, '–');
  for (let n = 1; n <= 2; n++) {
    e.clock.now += 90000;
    await e.takt(null);
    assert.equal(e.created.length, 6, n + '. Fehlschlag nach einem Erfolg: kein Rückfall');
  }
  e.clock.now += 90000;
  await e.takt(null);
  assert.equal(e.created.length, 8, 'dritter Fehlschlag, zwei Takte nach dem ersten: Rückfall');
}
test('Kameras: Rückfall erst nach drei Fehlschlägen über 1,5 Takte (Rückkehr zählt, löst ihn nicht nach Sekunden aus); Erfolg setzt zurück', () => camRueckfall());

// Nachbesserung Punkt 1: Grenze 1,5 Takte (REFRESH_MS = 90 s)
async function camGrenze15(code) {
  async function start() {
    const e = camEnv({ code });
    e.show();
    await e.status(ST(T1, T2));
    e.created.forEach((i) => i.onload());
    return e;
  }
  async function fehl(e, ms) { e.clock.now = ms; await e.takt(null); }
  const t0 = NOW + 90000;
  // (a) t0, t0 + 90 s, t0 + 180 s - 10 s: der dritte kommt etwas zu früh und zählt trotzdem
  const a = await start();
  await fehl(a, t0);
  await fehl(a, t0 + 90000);
  assert.equal(a.created.length, 2, 'zwei Fehlschläge: kein Rückfall');
  await fehl(a, t0 + 170000);
  assert.equal(a.created.length, 4, 'dritter Fehlschlag 170 s nach dem ersten: Rückfall');
  assert.equal(a.created[2].src, K1 + ANZEIGE + '&t=' + (t0 + 170000));
  // (b) drei Fehlschläge innerhalb von 60 s: kein Rückfall
  const b = await start();
  await fehl(b, t0);
  await fehl(b, t0 + 30000);
  await fehl(b, t0 + 60000);
  assert.equal(b.created.length, 2, 'drei Fehlschläge in 60 s: kein Rückfall');
  // (c) zwei Fehlschläge über drei Takte: kein Rückfall
  const c = await start();
  await fehl(c, t0);
  await fehl(c, t0 + 270000);
  assert.equal(c.created.length, 2, 'zwei Fehlschläge über drei Takte: kein Rückfall');
  // (d) drei Fehlschläge über 90 s (Takt, Rückkehr in den Tab nach 30 s, nächster Takt): unter 1,5 Takten, kein Rückfall
  const d = await start();
  await fehl(d, t0);
  d.clock.now = t0 + 30000;
  d.listeners.visibilitychange();
  await d.status(null);
  await fehl(d, t0 + 90000);
  assert.equal(d.created.length, 2, 'drei Fehlschläge über 90 s: kein Rückfall');
}
test('Kameras: Rückfallgrenze 1,5 Takte: dritter Fehlschlag knapp vor zwei Takten zählt; drei in 60 s oder zwei über drei Takte nicht', () => camGrenze15());

// N04: Der Statusabruf beim Start hängt; ein späterer Abruf liefert den neueren Stand B; die Antwort A des Startabrufs
// kommt danach und ändert nichts. B ist nach den Bildern mit der Uhrzeit vom Start abgerufen und lädt deshalb
// (Nachbesserung)
async function camStartUeberholt(code) {
  const TB = NOW + MIN, A = ST(T1 - 10 * MIN, T2 - 10 * MIN), B = ST(TB, TB);
  const e = camEnv({ code });
  e.show();
  const startAbruf = e.pending.shift();
  assert.ok(startAbruf.url.startsWith('data/cam-status.json?t='));
  await e.laufe(WARTE);                                       // nach 300 ms ohne Status: mit der Uhrzeit
  assert.equal(e.created.length, 2);
  e.created.forEach((i) => i.onload());
  e.clock.now += 90000;
  await e.takt(B);
  assert.equal(e.created.length, 4, 'Stand B lädt');
  assert.equal(e.created[2].src, K1 + ANZEIGE + '&t=' + TB);
  e.created.slice(2).forEach((i) => i.onload());
  await e.antwort(startAbruf, A);                             // Antwort A des Startabrufs zuletzt
  assert.equal(e.created.length, 4, 'kein Bild mit dem Stand A');
  assert.deepEqual([e.img(0).src, e.img(0).dataset.loadedChange], [K1 + ANZEIGE + '&t=' + TB, String(TB)]);
  e.clock.now += 90000;
  await e.takt(B);
  assert.equal(e.created.length, 4, 'B gilt weiter: nichts nachzuladen');
  assert.equal(e.ts(0), 'vor 2 min');
}
test('Kameras: Statusabruf beim Start hängt, ein späterer liefert Stand B; die Startantwort A danach ändert nichts (N04)', () => camStartUeberholt());

// N07: Ladevorgang hängt (weder onload noch onerror), gleicher Stand: innerhalb von 60 s kein neues Bild, danach ein Versuch
async function camHaengt(code) {
  const e = camEnv({ code });
  e.show();
  await e.status(ST(T1, T2));
  assert.equal(e.created.length, 2);
  e.clock.now = NOW + 59999;
  await e.takt(ST(T1, T2));
  assert.equal(e.created.length, 2, 'gleicher Stand unter 60 s: kein neues Bild');
  e.clock.now = NOW + 60000;
  await e.takt(ST(T1, T2));
  assert.equal(e.created.length, 4, 'gleicher Stand nach 60 s: neuer Versuch');
  assert.equal(e.created[2].src, K1 + ANZEIGE + '&t=' + T1);
  e.created[2].onload();
  assert.equal(e.img(0).dataset.loadedChange, String(T1));
}
test('Kameras: Ladevorgang hängt mit gleichem Stand: unter 60 s kein neues Bild, danach ein neuer Versuch (N07)', () => camHaengt());

// K15: Bild lädt, die Karte verlässt den sichtbaren Bereich, der Status wechselt, dann kommt das Bild: es trägt den Stand
// seiner Anfrage (nicht den Status zum Zeitpunkt von onload); wieder sichtbar lädt der Takt den neuen Stand nach
async function camOnloadNachWechsel(code) {
  const e = camEnv({ code });
  e.show();
  await e.status(ST(T1, T2));
  assert.equal(e.created.length, 2);
  e.created[1].onload();
  e.hide(0);
  e.clock.now += 90000;
  const T3 = e.clock.now - MIN;
  await e.takt(ST(T3, T2));
  assert.equal(e.created.length, 2, 'Karte 0 nicht sichtbar: kein neuer Versuch');
  e.created[0].onload();
  assert.deepEqual([e.img(0).dataset.loadedChange, e.ts(0)], [String(T1), 'vor 13 min'], 'Stand und Alter des geladenen Bildes (14:28)');
  e.zeig(0);
  await tick();
  e.clock.now += 90000;
  await e.takt(ST(T3, T2));
  assert.equal(e.created.length, 3, 'wieder sichtbar: der neue Stand lädt');
  assert.equal(e.created[2].src, K1 + ANZEIGE + '&t=' + T3);
}
test('Kameras: Status wechselt, während ein Bild unsichtbar lädt: das Bild trägt den Stand seiner Anfrage, danach Nachladen (K15)', () => camOnloadNachWechsel());

// K18: eine Statusdatei als Liste ist kein gültiger Status
async function camStatusListe(code) {
  const e = camEnv({ code });
  e.show();
  await e.status(ST(T1, T2));
  e.created.forEach((i) => i.onload());
  e.lastEl.textContent = 'MARKE';
  e.clock.now += 90000;
  await e.takt([]);
  assert.deepEqual([e.created.length, e.lastEl.textContent, e.ts(0)], [2, 'MARKE', 'vor 13 min'], 'Liste wie ein Statusfehler');
  assert.equal(JSON.parse(e.store.m.get('edtr-p1-cam')).d[K1].lastChange, T1, 'Speicher unberührt');
  e.clock.now += 90000;
  await e.takt(ST(T1, T2));
  assert.equal(e.created.length, 2, 'Status bleibt der alte: nichts nachzuladen');
}
test('Kameras: Statusdatei als Liste gilt als Fehlschlag (kein «Letzter Refresh», Speicher und Status bleiben) (K18)', () => camStatusListe());

async function camStehend(code) {
  const alt = NOW - 180 * MIN;
  const e = camEnv({ code });
  e.show();
  await e.status(ST(alt, alt - MIN));
  assert.equal(e.created[0].src, K1 + ANZEIGE + '&t=' + NOW, 'Statusdatei steht: Adresse mit der Uhrzeit');
  e.created.forEach((i) => i.onload());
  assert.deepEqual([e.ts(0), e.dot(0).classList.list()], ['vor 3 h', ['age-red', 'status-dot']], 'Alter bleibt ehrlich');
  e.clock.now += 90000;
  await e.takt(ST(alt, alt - MIN));
  assert.equal(e.created.length, 2, 'kein zusätzliches Laden im Takt');
  // Grenze: jüngstes lastChange genau 30 min alt -> lebt (eine lebende Kamera genügt); 1 ms älter -> steht
  const g = camEnv({ code });
  g.show();
  await g.status(ST(NOW - 30 * MIN, NOW - 90 * MIN));
  assert.deepEqual([g.created[0].src, g.created[1].src], [K1 + ANZEIGE + '&t=' + (NOW - 30 * MIN), K2 + ANZEIGE + '&t=' + (NOW - 90 * MIN)]);
  const h = camEnv({ code });
  h.show();
  await h.status(ST(NOW - 30 * MIN - 1, NOW - 90 * MIN));
  assert.deepEqual([h.created[0].src, h.created[1].src], [K1 + ANZEIGE + '&t=' + NOW, K2 + ANZEIGE + '&t=' + NOW]);
  h.created[0].onload();
  assert.equal(h.ts(0), 'vor 30 min');
  // Erstladung aus dem Speicher mit stehendem Status: ebenfalls mit der Uhrzeit
  const s = camEnv({ code, store: mkStore({ 'edtr-p1-cam': eintrag(NOW - 5 * MIN, ST(alt, alt)) }) });
  s.show();
  await tick();
  assert.equal(s.created[0].src, K1 + ANZEIGE + '&t=' + NOW);
  s.created[0].onload();
  assert.equal(s.ts(0), 'vor 3 h');
}
test('Kameras: stehende Statusdatei (jüngstes lastChange über 30 min): Adresse mit der Uhrzeit, Alter ehrlich, kein Nachladen im Takt', () => camStehend());

/* ── Nachbesserung Paket 1: Erstladung höchstens 300 ms nach dem Start, kein Bild wird zweimal geladen ── */
const adressen = (e) => e.created.map((i) => i.srcs.join(' + '));
// Kaltstart ohne Speicher, der Status kommt erst nach 1 s und das Bild lädt noch: jedes Bild genau einmal angefordert,
// nach 300 ms mit der Uhrzeit; nach dem Laden gilt der Stand des Status (übernommen); der Takt lädt nichts nach
async function camKaltStatusSpaet(code) {
  const e = camEnv({ code });
  e.show();
  await e.laufe(WARTE - 1);
  assert.equal(e.created.length, 0, 'vor 300 ms noch kein Bild');
  await e.laufe(1);
  assert.deepEqual(adressen(e), [K1 + ANZEIGE + '&t=' + (NOW + WARTE), K2 + ANZEIGE + '&t=' + (NOW + WARTE)], 'nach 300 ms mit der Uhrzeit');
  await e.laufe(1000 - WARTE);
  await e.status(ST(T1, T2));                                   // Status nach 1 s, beide Stände älter als der Abruf
  assert.equal(e.created.length, 2, 'kein zweiter Abruf');
  e.created.forEach((i) => i.onload());
  assert.deepEqual(adressen(e), [K1 + ANZEIGE + '&t=' + (NOW + WARTE), K2 + ANZEIGE + '&t=' + (NOW + WARTE)], 'je Bild genau eine Adresse');
  assert.deepEqual([e.img(0).dataset.loadedChange, e.img(1).dataset.loadedChange, e.ts(0)], [String(T1), String(T2), 'vor 12 min']);
  e.clock.now += 90000;
  await e.takt(ST(T1, T2));
  assert.equal(e.created.length, 2, 'Takt: nichts nachzuladen');
}
test('Kameras (Nachbesserung): Kaltstart, Status nach 1 s während des Ladens: Abruf nach 300 ms, je Bild genau einer, danach Stand des Status', () => camKaltStatusSpaet());

// dasselbe, die Bilder sind aber schon da, wenn der Status kommt (angezeigtes Bild mit der Uhrzeit)
async function camKaltBildVorStatus(code) {
  const e = camEnv({ code });
  e.show();
  await e.laufe(WARTE);
  e.created.forEach((i) => i.onload());
  assert.deepEqual([e.img(0).dataset.loadedChange, e.ts(0), e.dot(0).classList.list()], ['', '', ['age-unknown', 'status-dot']], 'ohne Status: Alter unbekannt');
  await e.laufe(700);
  await e.status(ST(T1, T2));
  assert.equal(e.created.length, 2, 'kein zweiter Abruf');
  assert.deepEqual([e.img(0).dataset.loadedChange, e.ts(0), e.dot(0).classList.list()], [String(T1), 'vor 12 min', ['age-yellow', 'status-dot']]);
  assert.notEqual(e.lastEl.textContent, '–', 'Letzter Refresh gesetzt');
}
test('Kameras (Nachbesserung): Kaltstart, Bilder schon geladen, Status nach 1 s: kein zweiter Abruf, Alter aus dem Status', () => camKaltBildVorStatus());

// Kaltstart, der Status kommt nach 100 ms (vor Ablauf der Wartezeit): Adresse mit t=lastChange, je Bild ein Abruf
async function camKaltStatusFrueh(code) {
  const e = camEnv({ code });
  e.show();
  await e.laufe(100);
  assert.equal(e.created.length, 0);
  await e.status(ST(T1, T2));
  assert.deepEqual(adressen(e), [K1 + ANZEIGE + '&t=' + T1, K2 + ANZEIGE + '&t=' + T2]);
  await e.laufe(2000);                                          // Ablauf der Wartezeit ändert nichts
  assert.equal(e.created.length, 2);
  e.created.forEach((i) => i.onload());
  assert.equal(e.img(0).dataset.loadedChange, String(T1));
}
test('Kameras (Nachbesserung): Kaltstart, Status nach 100 ms: Adresse mit t=lastChange, je Bild ein Abruf', () => camKaltStatusFrueh());

// Prüfung der Nachbesserung, Punkt 1: Übernommen wird nur ein Status, dessen Abruf vor dem Bild (Uhrzeit S) begann;
// verglichen werden Zeiten der Geräteuhr, nie lastChange (Serveruhr) mit S.
// (c) Status vor S abgerufen, lastChange nach S (Geräteuhr geht 10 min nach): übernommen, kein zweiter Abruf; Grenze:
// Statusabruf und Bild in derselben Millisekunde (gespeicherter Status unter 15 min, Statusdatei steht) gilt als vorher
async function camKaltVorS(code) {
  const e = camEnv({ code });
  e.show();
  await e.laufe(WARTE);
  const S = NOW + WARTE;
  await e.laufe(700);
  await e.status(ST(S + 10 * MIN, S - MIN));                    // Startabruf (ab NOW, vor S)
  assert.equal(e.created.length, 2, 'kein zweiter Abruf');
  e.created.forEach((i) => i.onload());
  assert.deepEqual([e.img(0).dataset.loadedChange, e.img(1).dataset.loadedChange], [String(S + 10 * MIN), String(S - MIN)]);
  e.clock.now += 90000;
  await e.takt(ST(S + 10 * MIN, S - MIN));
  assert.equal(e.created.length, 2, 'danach nichts mehr');
  const alt = NOW - 180 * MIN;
  const g = camEnv({ code, store: mkStore({ 'edtr-p1-cam': eintrag(NOW - 5 * MIN, ST(alt, alt)) }) });
  g.show();
  await tick();
  assert.deepEqual(adressen(g), [K1 + ANZEIGE + '&t=' + NOW, K2 + ANZEIGE + '&t=' + NOW], 'sofort mit der Uhrzeit');
  await g.status(ST(alt + MIN, alt));                           // Abruf ab NOW, K1 mit anderem Stand
  assert.equal(g.created.length, 2, 'gleiche Millisekunde: übernommen');
  g.created[0].onload();
  assert.equal(g.img(0).dataset.loadedChange, String(alt + MIN));
}
test('Kameras (Prüfung Nachbesserung): Status vor dem Bild abgerufen: übernommen, auch mit lastChange nach S und in derselben Millisekunde', () => camKaltVorS());

// (a) Status nach S abgerufen, beide Stände mit lastChange vor S: nicht sicher im Bild (Last-Modified kann vor der
// Bereitstellung liegen), also einmal mit t=lastChange nachladen; danach nichts mehr
async function camNachSAbgerufen(code) {
  const e = camEnv({ code });
  e.show();
  e.pending.shift();                                            // Startabruf hängt
  await e.laufe(WARTE);
  const S = NOW + WARTE;
  e.created.forEach((i) => i.onload());
  e.clock.now += 90000;
  await e.takt(ST(S - MIN, S - 2 * MIN));
  assert.deepEqual(adressen(e).slice(2), [K1 + ANZEIGE + '&t=' + (S - MIN), K2 + ANZEIGE + '&t=' + (S - 2 * MIN)], 'einmal nachgeladen');
  e.created.slice(2).forEach((i) => i.onload());
  assert.deepEqual([e.img(0).dataset.loadedChange, e.img(1).dataset.loadedChange], [String(S - MIN), String(S - 2 * MIN)]);
  e.clock.now += 90000;
  await e.takt(ST(S - MIN, S - 2 * MIN));
  assert.equal(e.created.length, 4, 'danach nichts mehr');
}
test('Kameras (Prüfung Nachbesserung): Status nach dem Bild abgerufen, lastChange vor S: einmal nachgeladen', () => camNachSAbgerufen());

// (b) Geräteuhr 10 min vor: auch der Stand eines neuen Bildes liegt dann vor S (Serveruhr). Der nächste Takt lädt ihn
// trotzdem (vorher hing das Bild, bis lastChange S überholte)
async function camUhrVor(code) {
  const VOR = 10 * MIN;
  const e = camEnv({ code });
  e.show();
  await e.laufe(WARTE);
  await e.laufe(700);
  await e.status(ST(NOW - VOR - 3 * MIN, NOW - VOR - 4 * MIN));  // Startabruf vor S: übernommen
  assert.equal(e.created.length, 2);
  e.created.forEach((i) => i.onload());
  e.clock.now += 90000;
  const neu = e.clock.now - VOR - 30000;                        // Bildwechsel vor 30 s (Serveruhr), vor S
  assert.ok(neu < NOW + WARTE);
  await e.takt(ST(neu, NOW - VOR - 4 * MIN));
  assert.equal(e.created.length, 3, 'neuer Stand lädt im nächsten Takt');
  assert.equal(e.created[2].src, K1 + ANZEIGE + '&t=' + neu);
}
test('Kameras (Prüfung Nachbesserung): Geräteuhr 10 min vor: ein neuer Stand lädt im nächsten Takt, das Bild hängt nicht', () => camUhrVor());

// Rückkehr in den Tab 100 ms nach dem Start: ihr Abruf überholt den Startabruf und begann vor den Bildern (300 ms):
// übernommen, kein zweiter Abruf
async function camRueckkehrStart(code) {
  const e = camEnv({ code });
  e.show();
  const start = e.pending.shift();
  await e.laufe(100);
  e.listeners.visibilitychange();
  await e.laufe(WARTE - 100);
  assert.equal(e.created.length, 2, 'nach 300 ms mit der Uhrzeit');
  await e.laufe(700);
  await e.status(ST(T1, T2));                                   // Abruf der Rückkehr (ab 100 ms)
  assert.equal(e.created.length, 2, 'übernommen');
  await e.antwort(start, ST(T1, T2));                           // überholte Startantwort
  assert.equal(e.created.length, 2);
}
test('Kameras (Prüfung Nachbesserung): Rückkehr in den Tab kurz nach dem Start: ihr Status übernimmt, kein zweiter Abruf', () => camRueckkehrStart());

// Der Status wird abgerufen, während das Bild (Uhrzeit S) noch lädt; das Bild kommt vor der Antwort an. Massgebend ist S,
// nicht die Ankunft des Bildes: der Abruf begann nach S, ein anderer Stand lädt einmal nach
async function camAnkunft(code) {
  const e = camEnv({ code });
  e.show();
  e.pending.shift();                                            // Startabruf hängt
  await e.laufe(WARTE);                                         // Bilder mit der Uhrzeit S (300 ms)
  await e.laufe(700);
  e.listeners.visibilitychange();                               // Statusabruf ab 1 s
  await e.laufe(1000);
  e.created.forEach((i) => i.onload());                         // Bilder kommen nach 2 s an
  await e.laufe(1000);
  await e.status(ST(T1, T2));                                   // Antwort nach 3 s
  assert.deepEqual(adressen(e).slice(2), [K1 + ANZEIGE + '&t=' + T1, K2 + ANZEIGE + '&t=' + T2], 'einmal nachgeladen');
}
test('Kameras (Prüfung Nachbesserung): Status nach S abgerufen, Bild vor der Antwort da: massgebend ist S, nicht die Ankunft', () => camAnkunft());

// Start mit gespeichertem Status unter 15 min: sofort mit t=lastChange; gleicher Stand im frischen Status lädt nicht
// nochmals (geladen oder noch am Laden), ein anderer Stand genau einmal
async function camSpeicherFrisch(code) {
  const T0 = NOW - 8 * MIN;
  const e = camEnv({ code, store: mkStore({ 'edtr-p1-cam': eintrag(NOW - 5 * MIN, ST(T0, T0)) }) });
  e.show();
  await tick();
  assert.deepEqual(adressen(e), [K1 + ANZEIGE + '&t=' + T0, K2 + ANZEIGE + '&t=' + T0], 'sofort, ohne Wartezeit');
  e.created[0].onload();                                        // K1 ist da, K2 lädt noch
  await e.laufe(1000);
  await e.status(ST(T0, T0 + MIN));                             // K1 gleich, K2 neuer
  assert.equal(e.created.length, 3, 'nur K2 ein zweites Mal');
  assert.equal(e.created[2].src, K2 + ANZEIGE + '&t=' + (T0 + MIN));
  e.created[1].onload();                                        // überholt
  e.created[2].onload();
  assert.deepEqual([e.img(0).dataset.loadedChange, e.img(1).dataset.loadedChange], [String(T0), String(T0 + MIN)]);
  const f = camEnv({ code, store: mkStore({ 'edtr-p1-cam': eintrag(NOW - 5 * MIN, ST(T0, T0)) }) });
  f.show();
  await f.laufe(1000);
  await f.status(ST(T0, T0));                                   // gleicher Stand, beide laden noch
  assert.equal(f.created.length, 2, 'gleicher Stand: kein zweiter Abruf');
}
test('Kameras (Nachbesserung): Start mit gespeichertem Status unter 15 min: sofort mit t=lastChange; gleicher Stand lädt nicht nochmals, anderer einmal', () => camSpeicherFrisch());

// Statusabruf scheitert (HTTP 503 nach 100 ms) oder hängt: die Bilder laden trotzdem, spätestens nach 300 ms, mit der Uhrzeit
async function camStatusWeg(code) {
  const a = camEnv({ code });
  a.show();
  await a.laufe(100);
  await a.status(null);
  assert.deepEqual(adressen(a), [K1 + ANZEIGE + '&t=' + (NOW + 100), K2 + ANZEIGE + '&t=' + (NOW + 100)], '503: gleich danach');
  await a.laufe(1000);
  assert.equal(a.created.length, 2);
  const b = camEnv({ code });
  b.show();
  await b.laufe(WARTE);
  assert.deepEqual(adressen(b), [K1 + ANZEIGE + '&t=' + (NOW + WARTE), K2 + ANZEIGE + '&t=' + (NOW + WARTE)], 'hängt: nach 300 ms');
  b.created.forEach((i) => i.onload());
  await b.status(null);                                         // scheitert spät: nichts nachzuladen
  assert.deepEqual([b.created.length, b.lastEl.textContent], [2, '–']);
}
test('Kameras (Nachbesserung): Statusabruf scheitert oder hängt: Bilder spätestens nach 300 ms mit der Uhrzeit', () => camStatusWeg());

// Nachfassen mit frischer Adresse zählt als neuer Abruf mit der Uhrzeit S: ein Status, dessen Abruf vor S begann, lädt
// nicht nochmals (übernommen). Prüfung Punkt 3: die Sperre von 60 s gilt ab dem Nachfassen; scheitert der erste Versuch
// nach 50 s, löst ein Status 15 s nach dem Nachfassen keinen zweiten Abruf aus
async function camNachfassen(code) {
  const T0 = NOW - 8 * MIN;
  const e = camEnv({ code, store: mkStore({ 'edtr-p1-cam': eintrag(NOW - 5 * MIN, ST(T0, T0)) }) });
  e.show();
  await tick();
  const f = e.created[0];
  e.clock.now += 2000;
  f.onerror();                                                  // t=T0 scheitert: sofort mit frischer Adresse
  assert.equal(f.src, K1 + ANZEIGE + '&t=' + (NOW + 2000));
  await e.status(ST(T0 + MIN, T0));                             // Startabruf (vor dem Nachfassen): neuerer Stand
  assert.equal(e.created.length, 2, 'kein neuer Abruf');
  f.onload();
  assert.equal(e.img(0).dataset.loadedChange, String(T0 + MIN));
  const g = camEnv({ code, store: mkStore({ 'edtr-p1-cam': eintrag(NOW - 5 * MIN, ST(T0, T0)) }) });
  g.show();
  await tick();
  await g.status(ST(T0, T0));                                   // Startabruf: gleicher Stand, beide laden weiter
  g.created[1].onload();
  g.clock.now += 50000;
  g.created[0].onerror();                                       // erster Versuch scheitert nach 50 s
  g.clock.now += 15000;
  g.listeners.visibilitychange();                               // Rückkehr 15 s nach dem Nachfassen
  await g.status(ST(T0, T0));
  assert.equal(g.created.length, 2, 'kein zweiter Abruf 15 s nach dem Nachfassen');
}
test('Kameras (Nachbesserung): Nachfassen gilt als neuer Abruf mit der Uhrzeit (Übernahme; Sperre 60 s ab dem Nachfassen)', () => camNachfassen());

// Nach einem Ladefehler übernimmt der Status nichts: ein neuer Versuch mit t=lastChange löscht den roten Punkt
async function camFehlerNeuerVersuch(code) {
  const e = camEnv({ code });
  e.show();
  await e.status(null);                                         // Erstabruf scheitert: Bilder mit der Uhrzeit (NOW)
  e.created.forEach((i) => i.onload());
  e.clock.now += 90000;
  await e.takt(null);
  e.clock.now += 90000;
  await e.takt(null);                                           // dritter Fehlschlag nach zwei Takten: zeitgesteuert
  assert.equal(e.created.length, 4);
  e.created.slice(2).forEach((i) => { i.onerror(); i.onerror(); });   // scheitert samt Nachfassen: altes Bild, Punkt rot
  assert.deepEqual([e.img(0).dataset.loadError, e.dot(0).classList.list()], ['1', ['age-red', 'status-dot']]);
  e.clock.now += 90000;
  await e.takt(ST(T1, T2));                                     // Stände älter als das angezeigte Bild
  assert.equal(e.created.length, 6, 'neuer Versuch statt Übernahme');
  assert.equal(e.created[4].src, K1 + ANZEIGE + '&t=' + T1);
  e.created[4].onload();
  assert.deepEqual([e.img(0).dataset.loadError, e.dot(0).title, e.img(0).dataset.loadedChange], ['', '', String(T1)]);
}
test('Kameras (Nachbesserung): nach einem Ladefehler neuer Versuch mit t=lastChange statt Übernahme', () => camFehlerNeuerVersuch());

/* ════════ Hauptskript (Rauchtest mit Speicher) ════════ */
const MAIN_RAW = cut('  (function () {\n    /* ── Dropdown Menü', '\n  // ===== OGN Fluganalyse');
const ENDE = MAIN_RAW.lastIndexOf('  })();');
const EXPORT = '    window.__t = { renderAll: renderAll, renderBriefing: renderBriefing, briefing: function () { return briefing; }, wxEmpty: wxEmpty,' +
  ' renderSun: renderSun, openBrfModal: openBrfModal, loadWetter: loadWetter, loadOpenMeteo: loadOpenMeteo, loadAi: loadAi,' +
  ' ai: function () { return ai; }, loadMetarTaf: loadMetarTaf };\n';
const MAIN = MAIN_RAW.slice(0, ENDE) + EXPORT + MAIN_RAW.slice(ENDE);
const MOE_URL = 'https://data.geo.admin.ch/ch.meteoschweiz.ogd-smn/moe/ogd-smn_moe_t_now.csv';
const SMN_URL = 'https://data.geo.admin.ch/ch.meteoschweiz.messwerte-aktuell/VQHA80.csv';
const p2 = (n) => String(n).padStart(2, '0');
// Stationsdatei MOE (seit 00:00 UTC, «DD.MM.YYYY HH:MM» UTC) und VQHA80 («YYYYMMDDHHMM»): Möhlin 20 km/h aus 212°, Böe 30 km/h,
// QNH 1035,4; Basel 15 km/h aus 250°, Böe 25 km/h, QNH 1034,0
const W = '5.2;75;1.0;20.0;30.0;212;1035.4;995.1;0.0';
const W_BAS = '4.0;70;0.5;15.0;25.0;250;1034.0;980.0;0.0';
function moeCsv(endMs, w) {
  const z = ['station_abbr;reference_timestamp;tre200s0;ure200s0;tde200s0;fu3010z0;fu3010z1;dkl010z0;pp0qnhs0;prestas0;rre150z0'];
  for (let t = Date.UTC(2026, 11, 8); t <= endMs; t += 10 * MIN) {
    const d = new Date(t);
    z.push('MOE;' + p2(d.getUTCDate()) + '.' + p2(d.getUTCMonth() + 1) + '.' + d.getUTCFullYear() + ' ' + p2(d.getUTCHours()) + ':' + p2(d.getUTCMinutes()) + ';' + (w || W));
  }
  return z.join('\n') + '\n';
}
function vqCsv(tMs, w, ohneMoe) {
  const d = new Date(tMs), s = d.getUTCFullYear() + p2(d.getUTCMonth() + 1) + p2(d.getUTCDate()) + p2(d.getUTCHours()) + p2(d.getUTCMinutes());
  return 'Station/Location;Date;tre200s0;ure200s0;tde200s0;fu3010z0;fu3010z1;dkl010z0;pp0qnhs0;prestas0;rre150z0\n' +
    'KLO;' + s + ';6.0;70;1.0;10.0;15.0;250;1033.0;960.0;0.0\n' + (ohneMoe ? '' : 'MOE;' + s + ';' + (w || W) + '\n') + 'BAS;' + s + ';' + W_BAS + '\n';
}
// Platzstation (data/station.json, Schema 1 wie die Fixture): jüngste Meldung t0 mit 8 kt aus 070°, Böe 12 kt, QFE 1001,1 hPa
// (QNH 1035,1 hPa, gegen Möhlin 1035,4 geprüft); eine Meldung 5 min davor mit Böe 10 kt
const ST_REPO = JSON.parse(fixture('station.json'));
const iso = (ms) => new Date(ms).toISOString().replace('.000Z', '+00:00');
function stationTxt(t0, over) {
  const s = (t, o) => Object.assign({ t_utc: iso(t), age_s: 60, wind_kt: 8, dir_deg: 70, dir10_deg: 65, gust_kt: 12, temp_c: 1.8, dew_c: -0.9,
    hum_pct: 82, qfe_hpa: 1001.1, qnh_rel_hpa: 1035.0 }, o);
  return JSON.stringify(Object.assign({}, ST_REPO, { samples: [s(t0, over), s(t0 - 5 * MIN, { gust_kt: 10 })], problem: null }), null, 1);
}
const ST_ZEIT = NOW - 5 * MIN, MOE_ZEIT = Date.parse('2026-12-08T13:30:00Z');
// Open-Meteo wie mit forecast_days=2 (die acht Felder des Trends), 48 h ab 08.12. 00:00 Ortszeit (die sieben Felder
// aus Paket 2 fehlen hier; der Zeitstrahl zeigt dafür «–», geprüft in tests/paket2-seite.test.js)
function omAntwort(wind) {
  const time = [];
  for (let i = 0; i < 48; i++) time.push('2026-12-' + (i < 24 ? '08' : '09') + 'T' + p2(i % 24) + ':00');
  const v = { wind_speed_10m: wind || 5, wind_direction_10m: 200, wind_gusts_10m: 9, precipitation_probability: 10, precipitation: 0, cloud_cover: 30,
    cape: 20, weather_code: 1 };
  const hourly = { time };
  Object.keys(v).forEach((k) => { hourly[k] = time.map(() => v[k]); });
  return { latitude: 47.56, longitude: 7.75, utc_offset_seconds: 3600, timezone: 'Europe/Berlin', elevation: 282, hourly_units: {}, hourly };
}
const OM_FELDER = ['wind_speed_10m', 'wind_direction_10m', 'wind_gusts_10m', 'precipitation_probability', 'precipitation', 'cloud_cover', 'cape', 'weather_code',
  // Paket 2 (08.12.2026): Zeitstrahl «Prognose nächste 6 h»
  'visibility', 'cloud_cover_low', 'freezing_level_height', 'wind_speed_850hPa', 'wind_direction_850hPa', 'wind_speed_700hPa',
  'wind_direction_700hPa'];
// Netz: eingefrorene Datendateien (tests/fixtures/paket1) vom 08.12.2026; Platzstation, Möhlin (bis 13:20 UTC) und VQHA80 (13:30 UTC) gestellt.
// o.station: Dateitext der Platzstation (Vorgabe: jüngste Meldung 5 min alt)
function netzOk(url, o) {
  o = o || {};
  if (url === MOE_URL) return moeCsv(Date.parse('2026-12-08T13:20:00Z'));
  if (url === SMN_URL) return vqCsv(MOE_ZEIT);
  if (url.startsWith('data/station.json?t=')) return o.station === undefined ? stationTxt(ST_ZEIT) : o.station;
  if (url.startsWith('https://api.open-meteo.com/')) return omAntwort();
  for (const [vor, p] of [['data/cam-status.json?t=', 'cam-status.json'], ['data/ai_status.json?t=', 'ai_status.json'],
    ['data/dabs.json?t=', 'dabs.json'], ['data/metar_taf.json?t=', 'metar_taf.json']]) {
    if (url.startsWith(vor)) return JSON.parse(fixture(p));
  }
  return null;
}
function smoke(o) {
  o = o || {};
  const ids = {};
  for (const m of SRC.slice(0, SRC.indexOf('<script>')).matchAll(/<([a-z0-9]+)\b([^>]*?)\bid="([^"]+)"([^>]*)>/g)) ids[m[3]] = m[1];
  const els = {};
  function elem(id) {
    const attrs = {}, cls = new Set();
    let html = '';
    return {
      id, tagName: ((ids[id]) || 'div').toUpperCase(), textContent: '', title: '', dataset: {}, style: { setProperty() {} },
      get innerHTML() { return html; }, set innerHTML(v) { html = String(v); },
      classList: {
        add: (...c) => c.forEach((x) => cls.add(x)), remove: (...c) => c.forEach((x) => cls.delete(x)), contains: (c) => cls.has(c),
        toggle: (c, f) => { const on = f === undefined ? !cls.has(c) : !!f; if (on) cls.add(c); else cls.delete(c); return on; }
      },
      setAttribute: (n, v) => { attrs[n] = String(v); }, getAttribute: (n) => (n in attrs ? attrs[n] : null), removeAttribute: (n) => { delete attrs[n]; },
      addEventListener() {}, appendChild() {}, focus() {}, scrollIntoView() {}, closest: () => null,
      querySelector: () => elem(null), querySelectorAll: () => []
    };
  }
  const listeners = {};
  const document = {
    hidden: false, readyState: 'complete', head: elem(null), body: elem(null), documentElement: elem(null),
    getElementById: (id) => (Object.prototype.hasOwnProperty.call(ids, id) ? (els[id] = els[id] || elem(id)) : null),
    querySelectorAll: () => [], querySelector: () => null, getElementsByClassName: () => [],
    addEventListener: (ev, f) => { listeners[ev] = f; }, createElement: () => elem(null)
  };
  const clock = { now: o.now || NOW };
  class FakeDate extends Date { constructor(...a) { if (a.length) super(...a); else super(clock.now); } static now() { return clock.now; } }
  const fetched = [], errors = [], intervals = [], limits = [], perfCalls = [];
  let letzteMs = null;                                         // Zeitgeber, den fetchText bzw. p1Abruf unmittelbar vor fetch stellt
  const console = { warn: (...a) => errors.push('warn ' + a.join(' ')), error: (...a) => errors.push('error ' + a.join(' ')), log() {} };
  const netz = o.netz || netzOk;
  const fetch = (url) => {
    fetched.push(url);
    limits.push([url, letzteMs]);
    letzteMs = null;
    const antwort = (v) => {
      if (v === 'haengt') return new Promise(() => {});
      if (v === null || v === undefined) return Promise.reject(new Error('kein Netz: ' + url));
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(typeof v === 'string' ? JSON.parse(v) : clone(v)),
        text: () => Promise.resolve(typeof v === 'string' ? v : JSON.stringify(v)) });
    };
    const v = netz(url);
    return v instanceof Promise ? v.then(antwort) : antwort(v);
  };
  const window = { console, matchMedia: () => ({ matches: false }), open() {}, addEventListener() {}, EdtrPerf: { update: (wx) => perfCalls.push(wx) } };
  const store = o.store || mkStore();
  const env = {
    window, document, fetch, console, Date: FakeDate, localStorage: store,
    setInterval: (f, ms) => { intervals.push({ f, ms }); return intervals.length; }, setTimeout: (f, ms) => { letzteMs = ms; return 0; }, clearTimeout() {},
    IntersectionObserver: class { observe() {} }, requestAnimationFrame: () => 0, Image: class {}, Blob: class {}, URL: { createObjectURL: () => 'blob:x' }
  };
  // im Browser sind Eigenschaften von window globale Namen (etwa toggleWx), hier über with (window)
  new Function(...Object.keys(env), 'with (window) {\n' + (o.main || MAIN) + '\n}')(...Object.values(env));
  return { window, document, els, fetched, limits, errors, store, clock, intervals, listeners, perfCalls, t: window.__t,
    bar: () => (els['briefing-bar'] ? els['briefing-bar'].innerHTML : ''), wx: () => els['wx-content'].innerHTML,
    metar: () => (els['metar-content'] ? els['metar-content'].innerHTML : '') };
}
const txt = (h) => h.replace(/<[^>]*>/g, '');
function jetzt(bar) {
  const m = /<div class="(brf-jetzt(?: brf-alt)?)"><span class="brf-dot" style="background:(#[0-9a-f]{6})"><\/span>(.*?)<\/div>/.exec(bar);
  return m ? { cls: m[1], dot: m[2], text: txt(m[3]), html: m[3] } : null;
}
const netzZeile = (bar) => { const m = /<div class="brf-netz">(.*?)<\/div>/.exec(bar); return m ? m[1] : ''; };
// Nachbesserung Paket 1: Wind wieder als Chip wie vor Paket 1 («Böen 12 kt (Platz)») statt in der «Jetzt»-Zeile
function windChip(bar) {
  const m = /<span class="brf-chip"><span class="brf-dot" style="background:(#[0-9a-f]{6})"><\/span>((?:Böen|Wind)\b[^<]*)<\/span>/.exec(bar);
  return m ? { dot: m[1], text: m[2] } : null;
}
const PLATZ = { dot: GRUEN, text: 'Böen 12 kt (Platz)' };       // höchste Böe der Platzstation, unter 12 min grün
const MOEHLIN = { dot: GELB, text: 'Böen 16 kt (Möhlin)' };    // Böe 30 km/h in Möhlin, gelb ab 15 kt
const ALLE = '(Messwerte, Prognose, Briefing, DABS, Kameras, METAR)';
const ALT_STATION = { station: stationTxt(NOW - 25 * MIN) };   // Platzstation ohne aktuelle Meldung: Rückfall Möhlin
// Die Karte «Trend nächste 12 h» entfiel am 09.12.2026. Die Prognose beobachten die Tests seither am Kopf des Zeitstrahls
// (#p2-zeit, Zeit des Abrufs) und an den Chips der Ampel aus demselben 12-h-Fenster (CAPE bzw. Gewitter, Regenwahrscheinlichkeit).
const zsKopf = (s) => { const m = /^<button type="button" class="p2-kopf" aria-expanded="(?:true|false)"><span>(.*?)<\/span>/.exec(s.els['p2-zeit'] ? s.els['p2-zeit'].innerHTML : ''); return m ? m[1] : null; };
const omChips = (s) => [...s.bar().matchAll(/<span class="brf-chip"><span[^>]*><\/span>((?:CAPE |Gewitter!|Regen \d)[^<]*)<\/span>/g)].map((m) => m[1]);
const OM_CHIPS = ['CAPE 20', 'Regen 10 %'];                     // aus omAntwort(): CAPE 20, Regenwahrscheinlichkeit 10 %

test('Rauchtest: Start ohne Speicher, alles geladen: Schnittstelle, Wind-Chip (Platz) statt «Jetzt»-Zeile, keine Verbindungszeile, ein Open-Meteo-Abruf, Speicher gefüllt', async () => {
  const rej = [], onRej = (e) => rej.push(e);
  process.on('unhandledRejection', onRej);
  try {
    const s = smoke({ store: mkStore({ 'edtr-wx-open': '1' }) });       // Panel offen: toggleWx ruft loadOpenMeteo ebenfalls
    assert.ok(s.wx().includes('Lade Wetterdaten…'), 'ohne Speicher wie bisher');
    await tick(20);
    assert.deepEqual(s.errors, []);
    assert.deepEqual(rej, []);
    const w = s.window.EDTR_WX;
    assert.deepEqual([w.src, w.time, w.ageMin, w.stale, w.windKt, w.windDir, Math.round(w.qnhHpa * 10) / 10], ['platz', ST_ZEIT, 5, false, 8, 70, 1035.1]);
    assert.deepEqual(s.perfCalls, [w], 'Rechner einmal informiert');
    assert.deepEqual(windChip(s.bar()), PLATZ, 'Wind-Chip mit Einheit und Zusatz');
    assert.equal(jetzt(s.bar()), null, 'keine «Jetzt»-Zeile');
    assert.equal(netzZeile(s.bar()), '', 'alles geglückt: keine Verbindungszeile');
    // Chips mit Wind-Chip wie vor Paket 1; Erklärfenster mit Wind-Eintrag
    const chips = [...s.bar().matchAll(/<span class="brf-chip"><span[^>]*><\/span>(.*?)<\/span>/g)].map((m) => txt(m[1]));
    assert.deepEqual(chips, ['CAPE 20', 'Böen 12 kt (Platz)', 'Regen 10 %']);
    s.t.openBrfModal();
    assert.ok(s.els['brf-modal-content'].innerHTML.includes('Wind / Böen') && s.els['brf-modal-content'].innerHTML.includes('gemessen am Platz'), 'Wind-Eintrag im Erklärfenster');
    // genau ein Open-Meteo-Abruf, 48 h, die acht Felder des Trends und seit Paket 2 die sieben des Zeitstrahls (kein Thermikteil)
    const om = s.fetched.filter((u) => u.startsWith('https://api.open-meteo.com/'));
    assert.equal(om.length, 1, om.join('\n'));
    assert.ok(om[0].includes('&forecast_days=2&wind_speed_unit=kn&timezone=Europe%2FBerlin') && !om[0].includes('forecast_hours'), om[0]);
    assert.deepEqual(/hourly=([^&]+)/.exec(om[0])[1].split(','), OM_FELDER);
    // Fenster der Ampel: eigene Tests «Ampel aus den 12 h des Zeitstrahls» und «Minutentakt»; frisch: «abgerufen», kein «Stand»
    assert.deepEqual([zsKopf(s), omChips(s)], ['<b>Prognose nächste 6 h</b> · Open-Meteo, abgerufen 14:40', OM_CHIPS], 'frisch ohne «Stand»');
    // METAR/TAF
    assert.ok(s.metar().includes('>METAR LFSB:</a>') && s.metar().includes('class="taf-line"'));
    // Speicher: je Quelle ein Eintrag, Messwerte gekürzt
    for (const k of ['cam', 'ai', 'dabs', 'moe', 'smn', 'station', 'metar', 'fc']) assert.ok(s.store.m.has('edtr-p1-' + k), k);
    assert.equal(JSON.parse(s.store.m.get('edtr-p1-moe')).d.split('\n').length, 25, 'Kopfzeile plus 24 Zeilen');
    assert.deepEqual(JSON.parse(s.store.m.get('edtr-p1-smn')).d.split('\n').map((z) => z.split(';')[0]), ['Station/Location', 'MOE', 'BAS']);
    assert.equal(JSON.parse(s.store.m.get('edtr-p1-station')).d, stationTxt(ST_ZEIT));
    assert.ok(/ · Flugtag bis \d\d:\d\d, noch \d h \d\d$/.test(s.els['sunrise-bar'].textContent), s.els['sunrise-bar'].textContent);
  } finally {
    process.removeListener('unhandledRejection', onRej);
  }
});

test('Start aus dem Speicher vor dem ersten Abruf; Fehlabruf behält den Stand mit «Keine Verbindung»; Messzeit bleibt die echte', async () => {
  const a = smoke();
  await tick(20);
  // Neustart 5 min später, Netz hängt: alles steht sofort aus dem Speicher da
  const b = smoke({ store: a.store, now: NOW + 5 * MIN, netz: () => 'haengt' });
  assert.ok(!b.wx().includes('Lade Wetterdaten'), 'kein «Lade Wetterdaten…»');
  assert.ok(b.wx().includes('Wetterstation am Platz (LSG Südwest):</a>'), 'Messwerte aus dem Speicher');
  assert.deepEqual([b.window.EDTR_WX.src, b.window.EDTR_WX.time, b.window.EDTR_WX.ageMin, b.window.EDTR_WX.stale], ['platz', ST_ZEIT, 10, false]);
  assert.deepEqual(windChip(b.bar()), PLATZ, 'Wind-Chip aus dem Speicher (10 min alt)');
  assert.equal(netzZeile(b.bar()), 'Gespeicherter Stand 14:40 – wird aktualisiert …');
  // Prognose aus dem Speicher: Zeitstrahl mit der Zeit des Abrufs (ein «Stand» stand nur in der Karte der 12 h, entfallen 09.12.2026)
  assert.deepEqual([zsKopf(b), omChips(b)], ['<b>Prognose nächste 6 h</b> · Open-Meteo, abgerufen 14:40', OM_CHIPS], 'Prognose aus dem Speicher');
  assert.ok(b.metar().includes('>METAR LFSB:</a>'), 'METAR/TAF aus dem Speicher');
  assert.ok(b.bar().includes('CAPE 20'), 'Prognose-Chips aus dem Speicher');
  // Neustart, Netz weg: Werte bleiben, Verbindungszeile nennt alle Gruppen
  const c = smoke({ store: a.store, now: NOW + 5 * MIN, netz: () => null });
  await tick(20);
  assert.deepEqual(c.errors, []);
  assert.deepEqual([c.window.EDTR_WX.src, c.window.EDTR_WX.time], ['platz', ST_ZEIT]);
  assert.deepEqual(windChip(c.bar()), PLATZ);
  assert.equal(netzZeile(c.bar()), '⚠ Keine Verbindung – Stand 14:40 ' + ALLE);
  assert.ok(c.wx().includes('Wetterstation am Platz (LSG Südwest):</a>'));
  assert.ok(c.metar().includes('>METAR LFSB:</a>'), 'METAR/TAF bleibt');
  assert.deepEqual([zsKopf(c), omChips(c)], ['<b>Prognose nächste 6 h</b> · Open-Meteo, abgerufen 14:40', OM_CHIPS], 'Prognose bleibt');
  // laufende Seite: ein Fehlabruf lässt die Anzeige stehen
  let aus = false;
  const d = smoke({ netz: (u) => (aus ? null : netzOk(u)) });
  await tick(20);
  aus = true;
  d.clock.now += 6 * MIN;
  await d.t.loadWetter();
  await tick(20);
  assert.ok(d.wx().includes('Wetterstation am Platz (LSG Südwest):</a>'), 'Messwerte bleiben');
  assert.deepEqual([d.window.EDTR_WX.src, d.window.EDTR_WX.time, d.window.EDTR_WX.ageMin], ['platz', ST_ZEIT, 11]);
  assert.deepEqual(windChip(d.bar()), PLATZ);
  assert.equal(netzZeile(d.bar()), '⚠ Keine Verbindung – Stand 14:40 (Messwerte, METAR)');
  assert.ok(d.metar().includes('>METAR LFSB:</a>'), 'METAR/TAF bleibt');
  aus = false;
  d.clock.now += MIN;
  await d.t.loadWetter();
  await tick(20);
  assert.equal(netzZeile(d.bar()), '', 'wieder da: Zeile weg');
});

async function rueckfallPlatz(main) {
  const m = smoke({ main });
  await tick(20);
  const takt = m.intervals.find((x) => x.ms === 60000);
  assert.ok(takt, 'Minutentakt');
  const auf = (ms) => { m.clock.now = ms; takt.f(); return windChip(m.bar()); };
  assert.deepEqual(auf(ST_ZEIT + 20 * MIN), { dot: GRAU, text: PLATZ.text }, 'genau 20 min: Platz gilt noch, ab 12 min nie grün (Uhr von jetzt)');
  const n = m.fetched.length, perf = m.perfCalls.length;
  // ohne Minutentakt (etwa Zeichnen nach einem anderen Abruf): kein Chip mit dem Wert der Platzstation über 20 min
  m.clock.now = ST_ZEIT + 20 * MIN + 1;
  m.t.renderBriefing();
  assert.equal(windChip(m.bar()), null, 'über 20 min gilt die Platzstation nicht');
  m.t.openBrfModal();
  assert.ok(m.els['brf-modal-content'].innerHTML.includes('gemessen am Platz'), 'der Eintrag bleibt im Erklärfenster');
  assert.deepEqual(auf(ST_ZEIT + 20 * MIN + 1), MOEHLIN, 'über 20 min: der Minutentakt fällt ohne Netz auf Möhlin zurück');
  assert.equal(m.fetched.length, n, 'kein Netzabruf');
  assert.equal(m.window.EDTR_WX.src, 'moe');
  assert.equal(m.perfCalls.length, perf + 1, 'Rechner informiert');
  assert.ok(m.wx().includes('Platzstation ohne aktuelle Meldung (letzte: 14:35 Uhr) – Ersatz Möhlin.'), m.wx().slice(0, 900));
  // nächster Abruf: dieselbe (alte) Stationsdatei -> weiter Möhlin mit Zusatz
  await m.t.loadWetter();
  await tick(20);
  assert.equal(m.window.EDTR_WX.src, 'moe');
  assert.deepEqual(windChip(m.bar()), MOEHLIN);
}
test('Rückfall: Platzstation bis 20 min mit «(Platz)», darüber fällt der Minutentakt ohne Netz auf «(Möhlin)» zurück', () => rueckfallPlatz());

// Nachbesserung Punkt 3: Platzstation läuft zwischen zwei Abrufen über 20 min
async function platzImTakt(main) {
  // (a) Station beim Abruf 18 min alt, Möhlin frisch; 3 min später im Minutentakt: Möhlin, ohne Netz
  const a = smoke({ main, netz: (u) => netzOk(u, { station: stationTxt(NOW - 18 * MIN) }) });
  await tick(20);
  assert.equal(a.window.EDTR_WX.src, 'platz');
  const takt = a.intervals.find((x) => x.ms === 60000);
  const n = a.fetched.length, geladen = a.window.EDTR_WX.time;
  a.clock.now = NOW + 3 * MIN;
  takt.f();
  await tick(20);
  assert.equal(a.fetched.length, n, 'kein Netzabruf');
  assert.deepEqual([a.window.EDTR_WX.src, a.window.EDTR_WX.time], ['moe', MOE_ZEIT]);
  assert.deepEqual(windChip(a.bar()), MOEHLIN);
  assert.ok(a.wx().includes('MeteoSchweiz Möhlin') && a.wx().includes('Ersatz Möhlin'), 'Wetterfeld zeigt Möhlin');
  assert.notEqual(geladen, a.window.EDTR_WX.time);
  // (d) Rückkehr in den Tab: die Neuauswertung rückt den Abrufzeitpunkt nicht vor -> nach 5 min seit dem Abruf neu laden
  a.clock.now = NOW + 5 * MIN + 1000;
  a.listeners.visibilitychange();
  await tick(20);
  assert.equal(a.fetched.filter((u) => u.startsWith('data/station.json')).length, 2, 'Rückkehr lädt die Messwerte neu');
  // (b) Station frisch: der Takt wertet nicht neu aus (Rechner nicht erneut informiert)
  const b = smoke({ main });
  await tick(20);
  const tb = b.intervals.find((x) => x.ms === 60000), perf = b.perfCalls.length;
  b.clock.now = NOW + 2 * MIN;
  tb.f();
  assert.deepEqual([b.window.EDTR_WX.src, b.perfCalls.length], ['platz', perf], 'frische Platzstation: keine Neuauswertung');
  // (c) ohne Möhlin und Basel: grauer Chip «Wind: keine Daten», einmal neu ausgewertet, danach nicht mehr
  const c = smoke({ main, netz: (u) => (u === MOE_URL || u === SMN_URL ? null : netzOk(u, { station: stationTxt(NOW - 18 * MIN) })) });
  await tick(20);
  assert.equal(c.window.EDTR_WX.src, 'platz');
  const tc = c.intervals.find((x) => x.ms === 60000), pc = c.perfCalls.length;
  c.clock.now = NOW + 3 * MIN;
  tc.f();
  assert.deepEqual([c.window.EDTR_WX.src, c.perfCalls.length], [null, pc + 1]);
  assert.deepEqual(windChip(c.bar()), { dot: GRAU, text: 'Wind: keine Daten' });
  c.clock.now += MIN;
  tc.f();
  tc.f();
  assert.equal(c.perfCalls.length, pc + 1, 'keine Wiederholung');
}
test('Platzstation läuft zwischen zwei Abrufen über 20 min: Minutentakt wertet ohne Netz neu aus (Möhlin), nur einmal; Rückkehr lädt nach 5 min', () => platzImTakt());

// Rückkehr in den Tab unter 5 min nach dem Abruf (kein neuer Abruf): abgelaufene Platzstation sofort auf Möhlin
async function platzRueckkehr(main) {
  const s = smoke({ main, netz: (u) => netzOk(u, { station: stationTxt(NOW - 18 * MIN) }) });
  await tick(20);
  assert.equal(s.window.EDTR_WX.src, 'platz');
  const n = s.fetched.filter((u) => u.startsWith('data/station.json')).length;
  s.clock.now = NOW + 3 * MIN;
  s.listeners.visibilitychange();
  assert.deepEqual(windChip(s.bar()), MOEHLIN, 'sofort «(Möhlin)»');
  assert.equal(s.window.EDTR_WX.src, 'moe');
  await tick(20);
  assert.equal(s.fetched.filter((u) => u.startsWith('data/station.json')).length, n, 'kein neuer Abruf der Messwerte');
}
test('Rückkehr in den Tab unter 5 min nach dem Abruf: abgelaufene Platzstation sofort auf «(Möhlin)», ohne Abruf', () => platzRueckkehr());

// Antwort der Platzstation, die kein JSON-Objekt ist (Anmeldeseite im Gäste-WLAN, leere Datei): wie ein Fehlschlag
async function stationUngueltig(main) {
  const a = smoke({ main });
  await tick(20);
  const gespeichert = a.store.m.get('edtr-p1-station');
  for (const antwort of ['<!DOCTYPE html><html><body>Bitte anmelden</body></html>', '', '[1,2]', 'null']) {
    const store = mkStore(Object.fromEntries(a.store.m));
    const b = smoke({ main, store, now: NOW + 5 * MIN, netz: (u) => (u.startsWith('data/station.json') ? antwort : (u === MOE_URL || u === SMN_URL ? null : netzOk(u))) });
    await tick(20);
    assert.equal(b.store.m.get('edtr-p1-station'), gespeichert, JSON.stringify(antwort) + ': Speicher unberührt');
    assert.deepEqual([b.window.EDTR_WX.src, b.window.EDTR_WX.time], ['platz', ST_ZEIT], JSON.stringify(antwort) + ': Platzstation aus dem Speicher');
    assert.deepEqual(windChip(b.bar()), PLATZ);
    assert.equal(netzZeile(b.bar()), '⚠ Keine Verbindung – Stand 14:40 (Messwerte)', JSON.stringify(antwort) + ': alle drei Quellen gescheitert');
    // die Platzstation aus dem Speicher gilt weiter bis 20 min, danach fällt der Minutentakt auf Möhlin aus dem Speicher
    const takt = b.intervals.find((x) => x.ms === 60000);
    b.clock.now = ST_ZEIT + 20 * MIN;
    takt.f();
    assert.equal(b.window.EDTR_WX.src, 'platz');
    b.clock.now = ST_ZEIT + 20 * MIN + 1;
    takt.f();
    assert.equal(b.window.EDTR_WX.src, 'moe');
    assert.deepEqual(windChip(b.bar()), MOEHLIN);
  }
}
test('Platzstation antwortet mit einer Anmeldeseite, leer, Liste oder null: Speicher unberührt, gespeicherter Stand gilt bis 20 min, «(Messwerte)»', () => stationUngueltig());

// G07 (Nachbesserung): der Wind-Chip nennt nur den Wind; sein Alter kommt aus der Windmessung, nicht aus dem ältesten
// Wert (Möhlin: Wind 10 min, QNH 50 min alt). Die «Jetzt»-Zeile mit dem QNH nahm den ältesten Wert.
const OHNE_QNH = '5.2;75;1.0;20.0;30.0;212;-;-;0.0';
function moeOhneQnh() {
  const voll = moeCsv(Date.parse('2026-12-08T12:50:00Z')).trimEnd().split('\n');
  const rest = moeCsv(Date.parse('2026-12-08T13:20:00Z'), OHNE_QNH).trimEnd().split('\n').slice(voll.length);
  return voll.concat(rest).join('\n') + '\n';
}
async function aeltesterWert(main) {
  const s = smoke({ main, netz: (u) => (u === MOE_URL ? moeOhneQnh() : u === SMN_URL ? vqCsv(MOE_ZEIT, OHNE_QNH) : netzOk(u, ALT_STATION)) });
  await tick(20);
  assert.deepEqual([s.window.EDTR_WX.src, s.window.EDTR_WX.windDir], ['moe', 212]);
  assert.deepEqual(windChip(s.bar()), MOEHLIN, 'Wind 10 min alt: Chip, auch wenn das QNH 50 min alt ist');
}
test('Wind-Chip: Alter aus der Windmessung (Wind 10 min, QNH 50 min alt → Chip «Böen 16 kt (Möhlin)») (G07)', () => aeltesterWert());

// V02: scheitert nur die Platzstation, gelten die Messwerte nicht als gescheitert
async function nurStationWeg(main) {
  const s = smoke({ main, netz: (u) => (u.startsWith('data/station.json') ? null : netzOk(u)) });
  await tick(20);
  assert.equal(s.window.EDTR_WX.src, 'moe');
  assert.equal(netzZeile(s.bar()), '', 'keine Verbindungszeile');
}
test('Nur die Platzstation scheitert: keine Verbindungszeile (Möhlin und Basel tragen die Messwerte) (V02)', () => nurStationWeg());

// V03: die Verbindungszeile folgt jedem Abruf sofort (P1.nachAbruf), nicht erst dem Minutentakt
async function netzZeileSofort(main) {
  let camWeg = false;
  const s = smoke({ main, netz: (u) => (camWeg && u.startsWith('data/cam-status.json') ? null : netzOk(u)) });
  await tick(20);
  assert.equal(netzZeile(s.bar()), '');
  camWeg = true;
  s.clock.now += 90000;
  s.intervals.find((x) => x.ms === 90000).f();
  await tick(20);
  assert.equal(netzZeile(s.bar()), '⚠ Keine Verbindung – Stand 14:40 (Kameras)', 'sofort nach dem Abruf, ohne Minutentakt');
}
test('Verbindungszeile sofort nach einem gescheiterten Abruf, ohne auf den Minutentakt zu warten (V03)', () => netzZeileSofort());

// L15: ein gescheiterter Prognose-Abruf sperrt 60 s, nicht 15 min
async function prognoseSperre(main) {
  let omWeg = true;
  const s = smoke({ main, netz: (u) => (omWeg && u.startsWith('https://api.open-meteo.com/') ? null : netzOk(u)) });
  await tick(20);
  const om = () => s.fetched.filter((u) => u.startsWith('https://api.open-meteo.com/')).length;
  assert.equal(om(), 1);
  assert.deepEqual([zsKopf(s), omChips(s)], ['<b>Prognose: keine aktuellen Daten</b>', []], 'erster Abruf gescheitert, kein Speicher');
  omWeg = false;
  s.clock.now = NOW + 59999;
  await s.t.loadOpenMeteo();
  assert.equal(om(), 1, 'unter 60 s: kein neuer Versuch');
  s.clock.now = NOW + 60000;
  await s.t.loadOpenMeteo();
  await tick(20);
  assert.equal(om(), 2, 'nach 60 s: neuer Versuch');
  assert.deepEqual([zsKopf(s), omChips(s)], ['<b>Prognose nächste 6 h</b> · Open-Meteo, abgerufen 14:41', OM_CHIPS], 'Prognose da');
  s.clock.now = NOW + 5 * MIN;
  await s.t.loadOpenMeteo();
  assert.equal(om(), 2, 'nach Erfolg: 15 min Sperre');
}
test('Prognose: ein gescheiterter Abruf sperrt 60 s, ein geglückter 15 min (L15)', () => prognoseSperre());

// Ampel aus den 12 Stunden des Zeitstrahls (seit 09.12.2026, omAmpel): 12 Stempel ab der ersten Spalte der Ansicht «nächste 6 h»,
// vor Minute 30 ab der laufenden Stunde, ab Minute 30 ab der nächsten; gesucht über den Versatz der Antwort (p2Key). Um 14:20
// zählen 14:00 bis 01:00, um 14:40 15:00 bis 02:00, die Stunde knapp davor und knapp danach nie. In jedem Fall trägt ein
// einziger Stempel das Maximum (bis 09.12.2026 prüfte der Test die beiden Ränder nicht einzeln, Befund S3 der Prüfung).
function omMit(f) {
  const d = omAntwort();
  f(d.hourly, (hhmm, tag) => d.hourly.time.indexOf('2026-12-' + (tag || '08') + 'T' + hhmm));
  return d;
}
const VOR_30 = NOW - 20 * MIN;                                   // 14:20 (NOW ist 14:40)
// [jetzt, Uhrzeit, erster Stempel, letzter Stempel, knapp davor, knapp danach]
const FENSTER = [[VOR_30, '14:20', ['14:00'], ['01:00', '09'], ['13:00'], ['02:00', '09']],
  [NOW, '14:40', ['15:00'], ['02:00', '09'], ['14:00'], ['03:00', '09']]];
const spitze = (wo, cape, regen) => (h, i) => { h.cape[i(...wo)] = cape; h.precipitation_probability[i(...wo)] = regen; };
const gewitter = (wo, code) => (h, i) => { h.weather_code[i(...wo)] = code; };
// Antwort vom Samstag 24.10.2026 (MESZ, Versatz 7200, Stempel ab 24.10. 00:00), Werte wie omAntwort
function omOktober(f) {
  const d = omAntwort();
  d.utc_offset_seconds = 7200;
  d.hourly.time = d.hourly.time.map((t, k) => new Date(Date.UTC(2026, 9, 24, k)).toISOString().slice(0, 16));
  f(d.hourly, (stempel) => d.hourly.time.indexOf(stempel));
  return d;
}
async function ampelFenster(main) {
  const mit = async (now, d) => {
    const s = smoke({ main, now, netz: (u) => (u.startsWith('https://api.open-meteo.com/') ? d : netzOk(u)) });
    await tick(20);
    return omChips(s);
  };
  for (const [now, uhr, erster, letzter, davor, danach] of FENSTER) {
    assert.deepEqual(await mit(now, omMit(spitze(erster, 900, 70))), ['CAPE 900', 'Regen 70 %'], uhr + ': allein der erste Stempel ' + erster[0]);
    assert.deepEqual(await mit(now, omMit(spitze(letzter, 800, 60))), ['CAPE 800', 'Regen 60 %'], uhr + ': allein der letzte Stempel ' + letzter[0]);
    assert.deepEqual(await mit(now, omMit(gewitter(erster, 95))), ['Gewitter!', 'Regen 10 %'], uhr + ': Gewitter allein am ersten Stempel');
    assert.deepEqual(await mit(now, omMit(gewitter(letzter, 99))), ['Gewitter!', 'Regen 10 %'], uhr + ': Gewitter allein am letzten Stempel');
    for (const aussen of [davor, danach]) {                      // je eine Spitze knapp ausserhalb, vorne und hinten
      assert.deepEqual(await mit(now, omMit(spitze(aussen, 2000, 90))), OM_CHIPS, uhr + ': ' + aussen[0] + ' zählt nicht');
      assert.deepEqual(await mit(now, omMit(gewitter(aussen, 96))), OM_CHIPS, uhr + ': Gewitter um ' + aussen[0] + ' zählt nicht');
    }
  }
  // Umstellungsnacht 25.10.2026, 02:40 MESZ (00:40 UTC), Antwort vom Samstag (Versatz 7200): die erste Spalte (01:00 UTC,
  // 02:00 MEZ) hat in der Antwort den Stempel «03:00»; die «02:00» der Antwort (00:00 UTC) liegt davor und zählt nicht
  const NACHT = Date.UTC(2026, 9, 25, 0, 40);
  const okt = (stempel) => (h, i) => { h.cape[i(stempel)] = 900; h.precipitation_probability[i(stempel)] = 70; };
  assert.deepEqual(await mit(NACHT, omOktober(okt('2026-10-25T03:00'))), ['CAPE 900', 'Regen 70 %'], 'Umstellung: «03:00» der Antwort zählt');
  assert.deepEqual(await mit(NACHT, omOktober(okt('2026-10-25T02:00'))), OM_CHIPS, 'Umstellung: «02:00» der Antwort zählt nicht');
}
test('Ampel aus den 12 h des Zeitstrahls: um 14:20 14:00 bis 01:00, um 14:40 15:00 bis 02:00; je allein der erste und der letzte ' +
  'Stempel zählt, die Stunde knapp davor und danach nicht (CAPE, Regen, Gewitter); Umstellungsnacht über den Versatz der Antwort',
  () => ampelFenster());
// Minutentakt: das Fenster rückt ab Minute 30 ohne neuen Abruf mit dem Zeitstrahl weiter (omAmpel im Minutentakt)
async function ampelTakt(main) {
  const d = omMit(spitze(['14:00'], 900, 70));
  const s = smoke({ main, now: VOR_30, netz: (u) => (u.startsWith('https://api.open-meteo.com/') ? d : netzOk(u)) });
  await tick(20);
  const takt = s.intervals.find((x) => x.ms === 60000), n = s.fetched.length;
  assert.deepEqual(omChips(s), ['CAPE 900', 'Regen 70 %'], '14:20: 14:00 zählt');
  s.clock.now = VOR_30 + 9 * MIN;
  takt.f();
  assert.deepEqual(omChips(s), ['CAPE 900', 'Regen 70 %'], '14:29: 14:00 zählt noch');
  s.clock.now = VOR_30 + 10 * MIN;
  takt.f();
  assert.deepEqual(omChips(s), OM_CHIPS, '14:30: Fenster ab 15:00');
  assert.equal(s.fetched.length, n, 'ohne neuen Abruf');
}
test('Minutentakt: das 12-h-Fenster der Ampel rückt ab Minute 30 ohne neuen Abruf mit dem Zeitstrahl weiter', () => ampelTakt());

// Nachtrag A: Windstille ohne Richtungswert mit Böe: keine Böe gegen eine erfundene Richtung im Diagramm und in briefing.rwy
async function boeOhneRichtung(main) {
  const s = smoke({ main, netz: () => 'haengt' });
  const el = s.els['wx-content'];
  for (const quelle of ['platz', 'moe', 'bas']) {
    for (const boe of [8, 20]) {
      const w = s.t.wxEmpty(quelle);
      Object.assign(w, { windKt: 1.2, windDir: null, gustKt: boe, qnh: 1020.6, zeit: new Date(NOW - 5 * MIN), zeitAelteste: new Date(NOW - 5 * MIN), alterMin: 5, alterMaxMin: 5 });
      s.t.renderAll(el, w);
      const label = quelle + '/' + boe;
      assert.ok(el.innerHTML.includes('Bevorzugte Piste: <span style="color:var(--text);">Windstill</span>'), label + ': Diagramm «Windstill»');
      assert.ok(!el.innerHTML.includes('Böen quer'), label + ': keine Zeile «Böen quer»');
      const rw = s.t.briefing().rwy;
      assert.deepEqual([rw.hasGust, rw.gAbsX], [false, 0], label + ': p1Rwy ohne Böe');
      const kurz = { platz: 'Platz', moe: 'Möhlin', bas: 'Basel' }[quelle];
      assert.deepEqual(windChip(s.bar()), { dot: boe >= 15 ? GELB : (quelle === 'bas' ? GRAU : GRUEN), text: 'Böen ' + boe + ' kt (' + kurz + ')' },
        label + ': der Chip nennt die Böe weiter');
    }
  }
  // mit Richtungswert bleibt die Böe im Diagramm
  const w = s.t.wxEmpty('moe');
  Object.assign(w, { windKt: 1.2, windDir: 150, gustKt: 20, qnh: 1020.6, zeit: new Date(NOW - 5 * MIN), zeitAelteste: new Date(NOW - 5 * MIN), alterMin: 5, alterMaxMin: 5 });
  s.t.renderAll(el, w);
  assert.ok(el.innerHTML.includes('Böen quer'), 'mit Richtung: Böen quer');
}
// Nachtrag B: Regen-Chip aus der Messung nur, solange die Regenmessung (Möhlin, rainZeit) jünger als 45 min ist
const W_REGEN = '5.2;75;1.0;20.0;30.0;212;1035.4;995.1;0.4';
async function regenAlter(main) {
  const t0 = MOE_ZEIT + 44 * MIN;
  const s = smoke({ main, now: t0, netz: (u) => (u === MOE_URL ? moeCsv(Date.parse('2026-12-08T13:20:00Z'), W_REGEN) : u === SMN_URL ? vqCsv(MOE_ZEIT, W_REGEN)
    : netzOk(u, { station: stationTxt(t0 - 2 * MIN) })) });
  await tick(20);
  assert.equal(s.window.EDTR_WX.src, 'platz', 'Hauptquelle frisch (Platz)');
  assert.ok(chipsVon(s.bar()).includes('Regen in Möhlin'), '44 min: Regen-Chip aus der Messung: ' + chipsVon(s.bar()).join(' | '));
  const n = s.fetched.length;
  s.clock.now = MOE_ZEIT + 50 * MIN;
  s.intervals.find((x) => x.ms === 60000).f();
  const chips = chipsVon(s.bar());
  assert.equal(s.fetched.length, n, 'ohne Netz');
  assert.ok(!chips.includes('Regen in Möhlin') && chips.includes('Regen 10 %'), '50 min: zurück auf die Regenwahrscheinlichkeit: ' + chips.join(' | '));
}
test('Regen-Chip aus der Messung bei 44 min; bei 50 min im Minutentakt (ohne Netz) Regenwahrscheinlichkeit statt Messung', () => regenAlter());

test('Pistendiagramm: Windstille ohne Richtungswert mit Böe 8 und 20 kt (Platz, Möhlin, Basel): keine «Böen quer», p1Rwy ohne Böe', () => boeOhneRichtung());

async function grenzenMoehlin(main) {
  const m = smoke({ main, netz: (u) => netzOk(u, ALT_STATION) });
  await tick(20);
  assert.equal(m.window.EDTR_WX.src, 'moe');
  const takt = m.intervals.find((x) => x.ms === 60000);
  const auf = (ms) => { m.clock.now = ms; takt.f(); return windChip(m.bar()); };
  assert.deepEqual(auf(MOE_ZEIT + 45 * MIN - 1), MOEHLIN, 'knapp unter 45 min: Chip');
  assert.equal(auf(MOE_ZEIT + 45 * MIN), null, 'genau 45 min: veraltet, kein Chip mit altem Wert');
  assert.equal(auf(MOE_ZEIT + 60 * MIN + 1), null, 'über 60 min: kein Chip');
  assert.ok(chipsVon(m.bar()).includes('Regen 10 %'), 'die übrigen Chips bleiben');
  m.t.openBrfModal();
  assert.ok(m.els['brf-modal-content'].innerHTML.includes('gemessen in Möhlin'), 'der Eintrag bleibt im Erklärfenster');
}
test('Möhlin: Wind-Chip unter 45 min; ab 45 min kein Chip mit altem Wert, der Eintrag bleibt im Erklärfenster', () => grenzenMoehlin());

test('Basel als Ersatz: Chip mit Zusatz «(Basel)», Punkt nie grün; die Schnittstelle meldet «bas»', async () => {
  const s = smoke({ netz: (u) => (u === MOE_URL ? null : u === SMN_URL ? vqCsv(MOE_ZEIT, null, true) : netzOk(u, ALT_STATION)) });
  await tick(20);
  assert.equal(s.window.EDTR_WX.src, 'bas');
  assert.deepEqual(windChip(s.bar()), { dot: GRAU, text: 'Böen 13 kt (Basel)' });
});

async function veraltetSpeicher(main) {
  const a = smoke({ main, netz: (u) => netzOk(u, ALT_STATION) });
  await tick(20);
  // Neustart nach 40 min (Messung 50 min alt), Netz weg: Schnittstelle stale, kein Wind-Chip mit altem Wert
  const b = smoke({ main, store: a.store, now: NOW + 40 * MIN, netz: () => null });
  await tick(20);
  assert.deepEqual([b.window.EDTR_WX.src, b.window.EDTR_WX.time, b.window.EDTR_WX.ageMin, b.window.EDTR_WX.stale], ['moe', MOE_ZEIT, 50, true]);
  assert.deepEqual([windChip(b.bar()), jetzt(b.bar())], [null, null], 'veraltet: weder Chip noch «Jetzt»-Zeile');
  // Platzstation aus dem Speicher: 15 min alt gilt, 21 min alt fällt auf Möhlin aus dem Speicher zurück
  const p = smoke({ main });
  await tick(20);
  const q = smoke({ main, store: p.store, now: NOW + 10 * MIN, netz: () => null });
  await tick(20);
  assert.deepEqual([q.window.EDTR_WX.src, q.window.EDTR_WX.time, q.window.EDTR_WX.stale], ['platz', ST_ZEIT, false]);
  assert.deepEqual(windChip(q.bar()), { dot: GRAU, text: PLATZ.text }, 'Platzstation 15 min alt: Chip, nicht mehr grün');
  const r = smoke({ main, store: p.store, now: ST_ZEIT + 21 * MIN, netz: () => null });
  await tick(20);
  assert.deepEqual([r.window.EDTR_WX.src, r.window.EDTR_WX.time, r.window.EDTR_WX.stale], ['moe', MOE_ZEIT, false]);
  assert.deepEqual(windChip(r.bar()), MOEHLIN);
}
test('Speicher veraltet: Schnittstelle des Rechners wird stale mit der echten Messzeit, kein Wind-Chip; Platzstation aus dem Speicher bis 20 min', () => veraltetSpeicher());

test('nach Ablauf von keep (120 min) kein Stand mehr; Minutentakt zeichnet ohne Netz', async () => {
  const a = smoke();
  await tick(20);
  const e = smoke({ store: a.store, now: NOW + 125 * MIN, netz: () => 'haengt' });
  assert.ok(e.wx().includes('Lade Wetterdaten…'));
  for (const k of ['moe', 'smn', 'station']) assert.equal(e.store.m.has('edtr-p1-' + k), false, k + ': abgelaufener Eintrag gelöscht');
  const m = smoke();
  await tick(20);
  const takt = m.intervals.find((x) => x.ms === 60000);
  m.clock.now += 6 * MIN;
  const n = m.fetched.length;
  takt.f();
  assert.deepEqual(windChip(m.bar()), PLATZ);
  assert.equal(m.fetched.length, n, 'Minutentakt ohne Netz');
});

async function metarSpeicher(main) {
  const a = smoke({ main });
  await tick(20);
  // 200 min später, Netz hängt: METAR aus dem Speicher, mit der Uhr von jetzt über 180 min alt (nur Rohtext mit Warnung)
  const b = smoke({ main, store: a.store, now: NOW + 200 * MIN, netz: () => 'haengt' });
  assert.ok(b.metar().includes('⚠ METAR über 180&nbsp;min alt') && b.metar().includes('class="metar-raw"'), b.metar().slice(0, 400));
  assert.ok(b.metar().includes('TAF LFSB:'), 'TAF aus dem Speicher');
  // Fehlabruf (kein Netz): der zurückgegebene Stand wird ebenfalls mit der Uhr von jetzt ausgewertet
  const f = smoke({ main, store: a.store, now: NOW + 200 * MIN, netz: () => null });
  await tick(20);
  assert.ok(f.metar().includes('⚠ METAR über 180&nbsp;min alt') && f.metar().includes('class="metar-raw"'), f.metar().slice(0, 400));
  // nach 24 h (keep 1440 min) kein Stand mehr
  const c = smoke({ main, store: a.store, now: NOW + 1441 * MIN, netz: () => 'haengt' });
  assert.ok(!c.metar().includes('METAR LFSB'), 'kein Stand nach 24 h');
}
test('METAR/TAF aus dem Speicher: Altersregeln mit der Uhr von jetzt (über 180 min nur Rohtext); nach 24 h nicht mehr', () => metarSpeicher());

test('Rückkehr in den Tab: Kameras, Messwerte nach 5 min, Prognose mit eigener Sperre; Laufnummer der Messwerte', async () => {
  const s = smoke();
  await tick(20);
  const zaehle = (p) => s.fetched.filter((u) => u.startsWith(p)).length;
  s.clock.now += 6 * MIN;
  s.listeners.visibilitychange();
  await tick(20);
  assert.deepEqual([zaehle('data/cam-status.json'), zaehle('data/station.json'), zaehle('https://api.open-meteo.com/')], [2, 2, 1]);
  s.clock.now += 10 * MIN;
  s.listeners.visibilitychange();
  await tick(20);
  assert.deepEqual([zaehle('data/station.json'), zaehle('https://api.open-meteo.com/')], [3, 2], 'nach 16 min auch die Prognose');
  // zwei Abrufe überlappen: die ältere Antwort überschreibt die neuere nicht
  let n = 0, freigeben;
  const gehalten = new Promise((r) => { freigeben = r; });
  const t = smoke({ netz: (u) => (u.startsWith('data/station.json') && n++ === 0
    ? gehalten.then(() => stationTxt(ST_ZEIT, { dir_deg: 200 })) : netzOk(u)) });
  await tick(20);
  assert.equal(t.window.EDTR_WX, undefined, 'erster Abruf hängt noch');
  t.clock.now += MIN;
  await t.t.loadWetter();
  await tick(20);
  assert.deepEqual([t.window.EDTR_WX.windDir, t.window.EDTR_WX.time], [70, ST_ZEIT]);
  freigeben();
  await tick(20);
  assert.deepEqual([t.window.EDTR_WX.windDir, t.window.EDTR_WX.time], [70, ST_ZEIT], 'überholte Antwort ohne Wirkung');
  assert.deepEqual(windChip(t.bar()), PLATZ);
});

/* ── Briefing, DABS, METAR und Prognose (Speicher, Fehlabruf, Laufnummern, Chips), Zeitlimits ── */
const AI_REPO = JSON.parse(fixture('ai_status.json')), DABS_REPO = JSON.parse(fixture('dabs.json'));
const chipsVon = (bar) => [...bar.matchAll(/<span class="brf-chip">.*?<\/span>(.*?)<\/span>/g)].map((m) => txt(m[1]));
async function briefingSpeicher(main) {
  const a = smoke({ main });
  await tick(20);
  assert.deepEqual([a.t.ai().data, a.t.ai().dabs], [AI_REPO, DABS_REPO]);
  // Start aus dem Speicher, Netz hängt: Briefing und DABS stehen sofort da
  const b = smoke({ main, store: a.store, now: NOW + 5 * MIN, netz: () => 'haengt' });
  assert.deepEqual([b.t.ai().data, b.t.ai().dabs], [AI_REPO, DABS_REPO], 'Briefing und DABS aus dem Speicher');
  // Fehlabruf ohne Speicher (Eintrag abgelaufen oder gesperrt): der angezeigte Stand bleibt
  let aus = false;
  const c = smoke({ main, netz: (u) => (aus ? null : netzOk(u)) });
  await tick(20);
  c.store.m.delete('edtr-p1-ai');
  c.store.m.delete('edtr-p1-dabs');
  aus = true;
  c.clock.now += 11 * MIN;
  await c.t.loadAi();
  await tick(20);
  assert.deepEqual([c.t.ai().data, c.t.ai().dabs], [AI_REPO, DABS_REPO], 'Fehlabruf verwirft den Stand nicht');
}
test('Briefing und DABS: Start aus dem Speicher; ein Fehlabruf ohne Speicher verwirft den angezeigten Stand nicht', () => briefingSpeicher());

async function laufnummern(main) {
  // je Quelle hält das Netz die erste Antwort zurück; sie kommt erst nach der zweiten und darf nichts ändern
  const frei = {}, n = {};
  const metarAlt = Object.assign(clone(JSON.parse(fixture('metar_taf.json'))), { metar: null });
  const alt = { ai: Object.assign(clone(AI_REPO), { generated_utc: '2026-12-08T05:00:00Z', alt: true }), dabs: Object.assign(clone(DABS_REPO), { alt: true }) };
  const halten = (key, url, wert) => {
    n[key] = (n[key] || 0) + 1;
    return n[key] === 1 ? new Promise((r) => { frei[key] = () => r(wert); }) : netzOk(url);
  };
  const s = smoke({ main, netz: (u) => (u.startsWith('data/ai_status.json') ? halten('ai', u, alt.ai)
    : u.startsWith('data/dabs.json') ? halten('dabs', u, alt.dabs)
      : u.startsWith('data/metar_taf.json') ? halten('metar', u, metarAlt)
        : u.startsWith('https://api.open-meteo.com/') ? halten('fc', u, omAntwort(30)) : netzOk(u)) });
  await tick(20);
  s.clock.now += 61000;
  await s.t.loadAi();
  await s.t.loadOpenMeteo();
  await s.t.loadMetarTaf();
  await tick(20);
  assert.deepEqual([s.t.ai().data, s.t.ai().dabs], [AI_REPO, DABS_REPO]);
  const om = s.els['p2-zeit'].innerHTML, mt = s.metar();       // Zeitstrahl mit dem Wind der neueren Antwort (5 kt; die ältere hat 30 kt)
  assert.ok(om.includes('<b>Prognose nächste 6 h</b> · Open-Meteo, abgerufen ') && om.includes('>200/5</div>') && !om.includes('>200/30<') &&
    mt.includes('>METAR LFSB:</a>'));
  frei.ai(); frei.dabs(); frei.fc(); frei.metar();
  await tick(20);
  assert.deepEqual([s.t.ai().data, s.t.ai().dabs], [AI_REPO, DABS_REPO], 'ältere Antworten ohne Wirkung');
  assert.equal(s.els['p2-zeit'].innerHTML, om, 'Prognose bleibt beim neueren Stand');
  assert.equal(s.metar(), mt, 'METAR/TAF bleibt beim neueren Stand');
  assert.deepEqual([JSON.parse(s.store.m.get('edtr-p1-ai')).d, JSON.parse(s.store.m.get('edtr-p1-fc')).d.hourly.wind_speed_10m[0]], [AI_REPO, 5]);
}
test('Laufnummern Briefing, DABS, METAR/TAF und Prognose: eine ältere Antwort, die zuletzt kommt, ändert weder Anzeige noch Speicher', () => laufnummern());

async function prognoseWeg(main) {
  let aus = false;
  const frisch = { station: stationTxt(NOW - MIN) };            // Platzstation 1 min alt: gilt 16 min später noch (bis 20 min)
  const s = smoke({ main, netz: (u) => (aus ? null : netzOk(u, frisch)) });
  await tick(20);
  let chips = chipsVon(s.bar());
  assert.deepEqual(chips, ['CAPE 20', PLATZ.text, 'Regen 10 %']);
  s.store.m.delete('edtr-p1-fc');                              // ohne gespeicherten Stand
  aus = true;
  s.clock.now += 16 * MIN;
  await s.t.loadOpenMeteo();
  await tick(20);
  chips = chipsVon(s.bar());
  assert.deepEqual(chips, [PLATZ.text], 'Prognose weg: ihre Chips auch');
  assert.equal(zsKopf(s), '<b>Prognose: keine aktuellen Daten</b>');
  assert.deepEqual(windChip(s.bar()), { dot: GRAU, text: PLATZ.text }, 'der Wind-Chip bleibt (17 min alt: grau)');
}
test('Prognose fällt ohne Speicher weg: die Chips der Prognose (CAPE, Regen) verschwinden, der Zeitstrahl sagt «keine aktuellen ' +
  'Daten», der Wind-Chip bleibt', () => prognoseWeg());

function zeitlimits(main) {
  const s = smoke({ main, netz: () => 'haengt' });
  const ms = (vor) => s.limits.filter(([u]) => u.startsWith(vor)).map(([, m]) => m);
  assert.deepEqual([ms(MOE_URL), ms(SMN_URL)], [[8000], [8000]], 'MeteoSchweiz 8 s');
  for (const vor of ['data/cam-status.json', 'data/ai_status.json', 'data/dabs.json', 'data/station.json', 'data/metar_taf.json',
    'https://api.open-meteo.com/']) {
    assert.deepEqual(ms(vor), [15000], vor + ': 15 s');
  }
}
test('Zeitlimits in der Seite: MeteoSchweiz 8 s, eigene Dateien (auch die Platzstation) und Open-Meteo 15 s', () => zeitlimits());

async function minutentakt(main) {
  const m = smoke({ main });
  await tick(20);
  const takt = m.intervals.find((x) => x.ms === 60000);
  const sonne = () => m.els['sunrise-bar'].textContent;
  const r = / · Flugtag bis (\d\d):(\d\d), noch (\d) h (\d\d)$/.exec(sonne());
  assert.ok(r, sonne());
  m.clock.now = NOW + 6 * MIN;
  takt.f();
  const rest = (+r[3]) * 60 + (+r[4]) - 6;
  assert.ok(sonne().endsWith(', noch ' + Math.floor(rest / 60) + ' h ' + p2(rest % 60)), 'Minutentakt zeichnet die Sonnenzeile: ' + sonne());
}
test('Minutentakt: Sonnenzeile mit Restzeit neu', () => minutentakt());

async function punktAlter(main) {
  const m = smoke({ main });
  await tick(20);
  const takt = m.intervals.find((x) => x.ms === 60000);
  assert.deepEqual(windChip(m.bar()), PLATZ);
  m.clock.now = ST_ZEIT + 12 * MIN - 1;
  takt.f();
  assert.deepEqual(windChip(m.bar()), PLATZ, 'unter 12 min: grün');
  m.clock.now = ST_ZEIT + 12 * MIN;
  takt.f();
  assert.deepEqual(windChip(m.bar()), { dot: GRAU, text: PLATZ.text }, 'ab 12 min: nie grün, auch ohne neuen Abruf');
}
test('Punkt des Wind-Chips: Platzstation ab 12 min nicht mehr grün (Alter mit der Uhr von jetzt)', () => punktAlter());

async function startAlt(main) {
  const a = smoke({ main, netz: (u) => netzOk(u, ALT_STATION) });
  await tick(20);
  // Messung 60 min alt: daraus entsteht noch eine Anzeige
  const b = smoke({ main, store: a.store, now: MOE_ZEIT + 60 * MIN, netz: () => 'haengt' });
  assert.ok(b.wx().includes('MeteoSchweiz Möhlin, 10&nbsp;km östlich des Platzes:</a>'), 'genau 60 min: aus dem Speicher');
  // 61 bis 120 min: der Speicher gilt noch (keep), liefert aber keine Werte mehr: Start wie ohne Speicher
  for (const min of [61, 90, 119]) {
    const c = smoke({ main, store: a.store, now: MOE_ZEIT + min * MIN, netz: () => 'haengt' });
    assert.ok(c.store.m.has('edtr-p1-moe'), min + ' min: Eintrag noch da');
    assert.ok(c.wx().includes('Lade Wetterdaten…') && !c.wx().includes('keine aktuellen Daten'), min + ' min: ' + c.wx().slice(0, 120));
    assert.deepEqual([windChip(c.bar()), jetzt(c.bar())], [null, null], min + ' min: kein Wind-Chip bis zur Antwort');
    assert.equal(c.window.EDTR_WX, undefined);
  }
}
test('Start mit 60 bis 120 min altem Messwert-Speicher: ohne Werte wie ohne Speicher (kein «keine aktuellen Daten» bis zur Antwort)', () => startAlt());

// Nachbesserung Paket 1: Wind-Chip wie vor Paket 1 (Böe, sonst Mittelwind; ab 15 kt gelb, ab 25 kt rot) mit Zusatz, keine
// «Jetzt»-Zeile; Möhlin über 30 min und Basel nie grün, Platz ab 12 min nie grün; ohne Chip ab 45 min (Möhlin) bzw. über
// 20 min (Platz), der Eintrag bleibt im Erklärfenster; ist sonst nichts da, ist die Leiste leer und verborgen; ohne Wind
// der graue Chip «Wind: keine Daten»
function chipRaster(main) {
  const s = smoke({ main, netz: () => 'haengt' });
  const el = s.els['wx-content'];
  const zeig = (quelle, o) => {
    s.clock.now = NOW;
    const w = s.t.wxEmpty(quelle);
    Object.assign(w, { windDir: 200, qnh: 1020.6, zeit: new Date(NOW - 15 * MIN), zeitAelteste: new Date(NOW - 15 * MIN), alterMin: 15, alterMaxMin: 15 }, o);
    s.t.renderAll(el, w);
    return windChip(s.bar());
  };
  const neu = (ms) => { s.clock.now = ms; s.t.renderBriefing(); return windChip(s.bar()); };
  for (const kt of [0.4, 1.4, 3, 8, 8.5, 12.3, 18, 24.4, 27, 40]) {
    for (const gust of [null, kt + 6]) {
      const v = Math.round(gust === null ? kt : gust), label = kt + '/' + gust;
      assert.deepEqual(zeig('moe', { windKt: kt, gustKt: gust }),
        { dot: v >= 25 ? ROT : (v >= 15 ? GELB : GRUEN), text: (gust === null ? 'Wind ' : 'Böen ') + v + ' kt (Möhlin)' }, label);
      assert.equal(jetzt(s.bar()), null, label + ': keine «Jetzt»-Zeile');
    }
  }
  // ohne Richtung ab 2 kt: kein Diagramm, der Chip nennt den Wind
  assert.deepEqual(zeig('moe', { windKt: 6, windDir: null, gustKt: null }), { dot: GRUEN, text: 'Wind 6 kt (Möhlin)' });
  assert.ok(el.innerHTML.includes('Keine aktuellen<br>Winddaten'));
  // Möhlin: über 30 min (Uhr von jetzt) nie grün; ab 45 min kein Chip, der Eintrag bleibt im Erklärfenster
  const B8M = 'Böen 8 kt (Möhlin)';
  assert.deepEqual(zeig('moe', { windKt: 5, gustKt: 8 }), { dot: GRUEN, text: B8M });
  assert.deepEqual(neu(NOW + 15 * MIN), { dot: GRUEN, text: B8M }, 'Möhlin genau 30 min: noch grün');
  assert.deepEqual(neu(NOW + 15 * MIN + 1), { dot: GRAU, text: B8M }, 'Möhlin über 30 min: nie grün, auch ohne neuen Abruf');
  assert.deepEqual(neu(NOW + 30 * MIN - 1), { dot: GRAU, text: B8M }, 'Möhlin knapp unter 45 min: noch');
  assert.equal(neu(NOW + 30 * MIN), null, 'Möhlin genau 45 min: kein Chip mit altem Wert');
  assert.deepEqual([s.bar(), s.els['briefing-bar'].style.display], ['', 'none'], 'sonst nichts da: Leiste leer und verborgen');
  s.t.openBrfModal();
  assert.ok(s.els['brf-modal-content'].innerHTML.includes('gemessen in Möhlin'), 'Eintrag bleibt im Erklärfenster');
  // Platzstation: Zusatz «(Platz)», ab 12 min nie grün, über 20 min kein Chip
  const B7P = 'Böen 7 kt (Platz)', P3 = { zeit: new Date(NOW - 3 * MIN), zeitAelteste: new Date(NOW - 3 * MIN), alterMin: 3, alterMaxMin: 3 };
  assert.deepEqual(zeig('platz', Object.assign({ windKt: 4, windDir: 300, gustKt: 7 }, P3)), { dot: GRUEN, text: B7P });
  assert.deepEqual(neu(NOW + 9 * MIN - 1), { dot: GRUEN, text: B7P }, 'Platz knapp unter 12 min: grün');
  assert.deepEqual(neu(NOW + 9 * MIN), { dot: GRAU, text: B7P }, 'Platz ab 12 min: nie grün');
  assert.deepEqual(neu(NOW + 17 * MIN), { dot: GRAU, text: B7P }, 'Platz genau 20 min: noch');
  assert.equal(neu(NOW + 17 * MIN + 1), null, 'Platz über 20 min: kein Chip');
  // Basel als Ersatz: nie grün
  assert.deepEqual(zeig('bas', { windKt: 4, gustKt: 7 }), { dot: GRAU, text: 'Böen 7 kt (Basel)' });
  assert.deepEqual(zeig('bas', { windKt: 12, gustKt: 18 }), { dot: GELB, text: 'Böen 18 kt (Basel)' });
  // keine Station mit Wind: grauer Chip wie vor Paket 1
  s.clock.now = NOW;
  s.t.renderAll(el, s.t.wxEmpty(null));
  assert.deepEqual(windChip(s.bar()), { dot: GRAU, text: 'Wind: keine Daten' });
  assert.equal(s.els['briefing-bar'].style.display, 'block');
}
test('Wind-Chip (Nachbesserung): Wert, Farbe und Zusatz wie vor Paket 1 (Möhlin, Platz, Basel); veraltet ohne Chip; ohne Wind grau', () => chipRaster());

test('Sonnenzeile: «Flugtag bis» = Untergang + 30 min; vor Sonnenaufgang ohne Restzeit, nach dem Ende «beendet»', () => {
  const s = smoke({ netz: () => 'haengt' });
  const bar = () => s.els['sunrise-bar'].textContent;
  const hm = (t) => { const m = /(\d\d):(\d\d)/.exec(t); return (+m[1]) * 60 + (+m[2]); };
  const m = /^☀ Aufgang (\d\d:\d\d) {2}· {2}Untergang (\d\d:\d\d) \(Lokal\) · Flugtag bis (\d\d:\d\d), noch (\d) h (\d\d)$/.exec(bar());
  assert.ok(m, bar());
  assert.equal(hm(m[3]), hm(m[2]) + 30, 'Untergang + 30 min');
  assert.equal((+m[4]) * 60 + (+m[5]), hm(m[3]) - (14 * 60 + 40), 'Restzeit ab 14:40');
  s.clock.now = Date.parse('2026-12-08T05:30:00Z');             // 06:30, vor Sonnenaufgang
  s.t.renderSun();
  assert.ok(bar().endsWith(' (Lokal) · Flugtag bis ' + m[3]), bar());
  s.clock.now = Date.parse('2026-12-08T16:40:00Z');             // 17:40, nach dem Ende
  s.t.renderSun();
  assert.ok(bar().endsWith(' · Flugtag bis ' + m[3] + ', beendet'), bar());
});

test('Punkt 9 und Aufbau: Systemschrift; CSS der neuen Zeilen; P1 für EDTR; fetchText bleibt; Open-Meteo mit forecast_days=2', () => {
  assert.ok(SRC.includes("      --font:        system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;\n"));
  for (const css of ['    .brf-jetzt { ', '    .brf-jetzt.brf-alt { ', '    .brf-teil { white-space: nowrap; }', '    .brf-netz { ']) assert.ok(SRC.includes(css), css);
  assert.ok(!/forecast_hours/.test(SRC) && SRC.includes("'&forecast_days=2&wind_speed_unit=kn&timezone=Europe%2FBerlin';"));
  assert.ok(SRC.includes('    function fetchText(url, ms) {'), 'fetchText bleibt');
  assert.ok(!/\bfetch\(/.test(cut('    function loadWetter() {', '    // Anzeige der Messwerte aus')), 'Messwerte nur über fetchText und den Kern');
  assert.ok(!/\bfetch\(/.test(cut('    function loadMetarTaf() {', '    function metarZeigen(')), 'METAR/TAF über den Kern');
  assert.ok(SRC.includes("    var P1 = { site: 'edtr', tz: 'Europe/Berlin', rwy: { deg: 62, lo: '06', hi: '24' }, ms: 15000,"));
  assert.ok(SRC.includes("    function wxApply(el, moeTxt, smnTxt, now, stationTxt) {"), 'wxApply behält seine Signatur');
});

/* ── Mutationsproben am Hauptskript ── */
function mainMutiert(from, to) {
  assert.equal(MAIN.split(from).length - 1, 1, 'Mutationsstelle nicht eindeutig: ' + from);
  return MAIN.replace(from, to);
}
test('Mutationsproben Hauptskript: Speicher, Fehlabruf, Laufnummern, Chips, Zeitlimits, Grenzen 20/45, Wind-Chip, Punkt, Start', async () => {
  const cases = [
    ['Start: Briefing und DABS nicht aus dem Speicher', mainMutiert('      if (g && aiObj(g.d)) ai.data = g.d;\n', ''), briefingSpeicher],
    ['Start: METAR/TAF nicht aus dem Speicher', mainMutiert('      if (g && aiObj(g.d)) metarZeigen(g.d, now);\n', ''), metarSpeicher],
    ['METAR/TAF aus dem Speicher mit der Uhr des Speicherns', mainMutiert('if (g && aiObj(g.d)) metarZeigen(g.d, now);', 'if (g && aiObj(g.d)) metarZeigen(g.d, g.t);'), metarSpeicher],
    ['Fehlabruf Briefing verwirft den Stand', mainMutiert('if (r.d) ai.data = r.d; else if (ai.data === undefined) ai.data = null;', 'ai.data = r.d;'), briefingSpeicher],
    ['Fehlabruf DABS verwirft den Stand', mainMutiert('if (r.d) ai.dabs = r.d; else if (ai.dabs === undefined) ai.dabs = null;', 'ai.dabs = r.d;'), briefingSpeicher],
    ['ohne Laufnummer Briefing', mainMutiert('if (seq === aiSeq) {', 'if (true) {'), laufnummern],
    ['ohne Laufnummer DABS', mainMutiert('if (seq !== dabsSeq) return; ', ''), laufnummern],
    ['ohne Laufnummer Prognose', mainMutiert('        if (seq !== omSeq) return;\n', ''), laufnummern],
    ['ohne Laufnummer METAR/TAF', mainMutiert('if (seq === metarSeq) metarZeigen', 'if (true) metarZeigen'), laufnummern],
    ['Prognose weg: Chips bleiben', mainMutiert('delete briefing.capeMax; delete briefing.hasTs; delete briefing.rainProb;', ''), prognoseWeg],
    ['Ampel: 13 h statt 12 h', mainMutiert('p2Key(d, p2Achse(now, 0).t0), 12)', 'p2Key(d, p2Achse(now, 0).t0), 13)'), ampelFenster],
    ['Ampel: ab der Stunde davor', mainMutiert('p2Achse(now, 0).t0), 12)', 'p2Achse(now, 0).t0 - 3600000), 12)'), ampelFenster],
    ['Ampel: ganze Antwort statt 12 h', mainMutiert('if (om) omAmpelWerte(om);', 'if (om) omAmpelWerte(d);'), ampelFenster],
    // Nachbesserung 09.12.2026 (Befunde S1 bis S3 der Prüfung): Anfang des Fensters, Versatz der Antwort, Minutentakt
    ['Ampel: ab der nächsten Stunde mit 11 Stempeln', mainMutiert('p2Achse(now, 0).t0), 12)', 'p2Achse(now, 0).t0 + 3600000), 11)'), ampelFenster],
    ['Ampel: erste Stunde übersprungen', mainMutiert('for (var j = 0; j < h.time.length; j++) {', 'for (var j = 1; j < h.time.length; j++) {'), ampelFenster],
    ['Ampel: Gewitter nicht in der ersten Stunde', mainMutiert('if (wc !== null && wc >= 95) hasTs = true;', 'if (wc !== null && wc >= 95 && j > 0) hasTs = true;'), ampelFenster],
    ['Ampel: ab der laufenden Stunde (bis 09.12.2026)', mainMutiert('p2Key(d, p2Achse(now, 0).t0)', 'p1Stunde(now)'), ampelFenster],
    ['Ampel: Ortszeit statt Versatz der Antwort', mainMutiert('p2Key(d, p2Achse(now, 0).t0)', 'p1Stunde(p2Achse(now, 0).t0)'), ampelFenster],
    ['Ampel: Minutentakt ohne neues Fenster', mainMutiert('      omAmpel(Date.now());\n', ''), ampelTakt],
    ['MeteoSchweiz mit 15 s', mainMutiert('fetchText(MOE_URL, WX_TIMEOUT_MS)', 'fetchText(MOE_URL, P1.ms)'), zeitlimits],
    ['Platzstation mit 8 s', mainMutiert("fetchText(STATION_URL + '?t=' + Date.now(), P1.ms)", "fetchText(STATION_URL + '?t=' + Date.now(), WX_TIMEOUT_MS)"), zeitlimits],
    ['Minutentakt ohne Sonnenzeile', mainMutiert('      renderBriefing();\n      renderSun();\n    }, 60000);', '      renderBriefing();\n    }, 60000);'), minutentakt],
    ['Chip veraltet erst über 45 min', mainMutiert('wAlter >= WX_STALE_MIN,', 'wAlter > WX_STALE_MIN,'), grenzenMoehlin],
    ['Chip ohne Altersgrenze (Möhlin)', mainMutiert('nurDetail: wAlter === null || wAlter >= WX_STALE_MIN,', 'nurDetail: false,'), veraltetSpeicher],
    ['Chip der Platzstation über 20 min', mainMutiert('nurDetail: wAlter === null || wAlter > PLATZ_FRESH_MIN,', 'nurDetail: false,'), rueckfallPlatz],
    ['Chip der Platzstation schon ab 20 min weg', mainMutiert('wAlter > PLATZ_FRESH_MIN,', 'wAlter >= PLATZ_FRESH_MIN,'), rueckfallPlatz],
    ['ohne Neuauswertung im Minutentakt', mainMutiert('      wxPlatzAbgelaufen(Date.now());\n      renderBriefing();', '      renderBriefing();'), platzImTakt],
    ['ohne Neuauswertung im Minutentakt (Rückfall)', mainMutiert('      wxPlatzAbgelaufen(Date.now());\n      renderBriefing();', '      renderBriefing();'), rueckfallPlatz],
    ['Neuauswertung rückt wxLoadedAt vor', mainMutiert('      wxZeigen(wxRoh, now);\n      wxLoadedAt = geladen;', '      wxZeigen(wxRoh, now);'), platzImTakt],
    ['Neuauswertung auch bei frischer Platzstation', mainMutiert('      if ((now - wx.zeit.getTime()) / 60000 <= PLATZ_FRESH_MIN) return;\n', ''), platzImTakt],
    ['Rückkehr ohne Neuauswertung der Platzstation', mainMutiert('      wxPlatzAbgelaufen(Date.now());   // abgelaufene Platzstation', '      // abgelaufene Platzstation'), platzRueckkehr],
    ['Station: jeder nicht leere Text gilt (alt)', mainMutiert('P1.ms), stationGueltig);', "P1.ms), function (t) { return typeof t === 'string' && t !== ''; });"), stationUngueltig],
    ['Station: leere Datei gilt als Erfolg (L06)', mainMutiert('P1.ms), stationGueltig);', 'P1.ms), function (t) { return true; });'), stationUngueltig],
    ['Station: Liste gilt', mainMutiert("return !!o && typeof o === 'object' && !Array.isArray(o); } catch", "return !!o && typeof o === 'object'; } catch"), stationUngueltig],
    ['Fehlabruf METAR/TAF mit der Speicherzeit (L13)', mainMutiert('if (seq === metarSeq) metarZeigen(r.d, Date.now());', 'if (seq === metarSeq) metarZeigen(r.d, r.ok ? Date.now() : (r.t || Date.now()));'), metarSpeicher],
    ['Chip-Alter aus dem ältesten Wert (G07)', mainMutiert('var wAlter = (bw.zeit && isFinite(bw.zeit.getTime())) ? (Date.now() - bw.zeit.getTime()) / 60000 : bw.alterMin;',
      'var wAlter = (bw.zeitAelteste && isFinite(bw.zeitAelteste.getTime())) ? (Date.now() - bw.zeitAelteste.getTime()) / 60000 : bw.alterMin;'), aeltesterWert],
    ['Messwerte nur aus der Station (V02)', mainMutiert("['Messwerte', ['moe', 'smn', 'station']]", "['Messwerte', ['station']]"), nurStationWeg],
    ['ohne P1.nachAbruf (V03)', mainMutiert('    P1.nachAbruf = function () { renderBriefing(); };', '    P1.nachAbruf = null;'), netzZeileSofort],
    ['Prognose: Fehlschlag sperrt 15 min (L15)', mainMutiert('        if (r.ok) omLastLoad = r.t;\n', '        omLastLoad = Date.now();\n'), prognoseSperre],
    ['Böe ohne Richtung im Diagramm', mainMutiert('var rwyBoeKmh = (wdir !== null && wgstKt !== null ? wgstKt : 0) * 1.852;', 'var rwyBoeKmh = (wgstKt !== null ? wgstKt : 0) * 1.852;'), boeOhneRichtung],
    ['Regen-Chip ohne Altersbedingung', mainMutiert('var bRain = (bw && rst && rFrisch) ? bw.rain10 : null;', 'var bRain = (bw && rst) ? bw.rain10 : null;'), regenAlter],
    ['Zusatz fehlt (Platz)', mainMutiert("chip:  (pIsGust ? 'Böen ' : 'Wind ') + pg + ' kt (' + bst.kurz + ')',", "chip:  (pIsGust ? 'Böen ' : 'Wind ') + pg + ' kt',"), rueckfallPlatz],
    ['Zusatz fehlt (Möhlin)', mainMutiert("chip:  (gIsGust ? 'Böen ' : 'Wind ') + g + ' kt (' + bst.kurz + ')',", "chip:  (gIsGust ? 'Böen ' : 'Wind ') + g + ' kt',"), grenzenMoehlin],
    ['Punkt mit dem Alter vom Ladezeitpunkt', mainMutiert('var pLate = wAlter !== null && wAlter >= PLATZ_LATE_MIN;', 'var pLate = bw.alterMin !== null && bw.alterMin >= PLATZ_LATE_MIN;'), punktAlter],
    ['Möhlin-Punkt mit dem Alter vom Ladezeitpunkt', mainMutiert('var gLate = wAlter !== null && wAlter > SMN_LATE_MIN;', 'var gLate = bw.alterMin !== null && bw.alterMin > SMN_LATE_MIN;'), chipRaster],
    ['Basel als Ersatz grün', mainMutiert('((bw.ersatz || gLate) ? N : G)', '(gLate ? N : G)'), chipRaster],
    // Nachbesserung Paket 1: Wind-Chip statt «Jetzt»-Zeile, leere Leiste ohne alten Chip
    ['Wind-Chip nur im Erklärfenster (wie Paket 1, Platz)', mainMutiert('nurDetail: wAlter === null || wAlter > PLATZ_FRESH_MIN,', 'nurDetail: true,'), punktAlter],
    ['Wind-Chip nur im Erklärfenster (wie Paket 1, Möhlin)', mainMutiert('nurDetail: wAlter === null || wAlter >= WX_STALE_MIN,', 'nurDetail: true,'), grenzenMoehlin],
    ['«Wind: keine Daten» nur im Erklärfenster', mainMutiert("            color: N, chip: 'Wind: keine Daten',", "            nurDetail: true, color: N, chip: 'Wind: keine Daten',"), chipRaster],
    ['«Jetzt»-Zeile wieder in der Leiste', mainMutiert('      data.forEach(function (d) { if (!d.nurDetail) html += brfChip(d.color, d.chip); });',
      '      html += p1Jetzt(null, now);\n      data.forEach(function (d) { if (!d.nurDetail) html += brfChip(d.color, d.chip); });'), chipRaster],
    ['leere Leiste behält den alten Chip', mainMutiert("if (!html) { bar.innerHTML = ''; bar.style.display = 'none'; return; }", 'if (!html) return;'), chipRaster],
    ['Start zeichnet jeden gespeicherten Messwert', mainMutiert("      var mess = !!wxMess(r.moe.d || '', r.smn.d || '', now, r.station.d || '').quelle;\n", '      var mess = !!(r.moe.d || r.smn.d || r.station.d);\n'), startAlt],
    ['Messwerte ohne Laufnummer', mainMutiert('        if (seq !== wxSeq) return;         // überholt\n', ''), async (code) => {
      let n = 0, freigeben;
      const gehalten = new Promise((r) => { freigeben = r; });
      const t = smoke({ main: code, netz: (u) => (u.startsWith('data/station.json') && n++ === 0 ? gehalten.then(() => stationTxt(ST_ZEIT, { dir_deg: 200 })) : netzOk(u)) });
      await tick(20);
      t.clock.now += MIN;
      await t.t.loadWetter();
      freigeben();
      await tick(20);
      assert.equal(t.window.EDTR_WX.windDir, 70);
    }]
  ];
  for (const [label, code, check] of cases) {
    let caught = false;
    try { await check(code); } catch (err) { caught = true; }
    assert.ok(caught, 'Mutante nicht erkannt: ' + label);
  }
});

/* ── Mutationsproben der Kameras: jede Änderung muss ein Test bemerken ── */
function camMutiert(from, to) {
  assert.equal(CAM_CODE.split(from).length - 1, 1, 'Mutationsstelle nicht eindeutig: ' + from);
  return CAM_CODE.replace(from, to);
}
test('Mutationsproben Kameras: t=lastChange, Statusfehler, Ersatzbild, Alter, Rückfall, Laufnummern, Sperre, stehende Statusdatei, Wartezeit, Übernahme', async () => {
  const cases = [
    ['t=lastChange zurück auf Date.now()', camMutiert('? e.lastChange : now);', '? now : now);'), camStatusVorBild],
    ['Statusfehler liefert {}', camMutiert("return p1Quelle('cam', p1Json('data/cam-status.json?t=' + Date.now(), P1.ms), camObjekt);",
      "return fetch('data/cam-status.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : {}; })" +
      ".catch(function () { return {}; }).then(function (d) { return { d: d, t: Date.now(), ok: true }; });"), camStatusFehler],
    ['onerror setzt immer das Ersatzbild', camMutiert("if (img.dataset.p1Bild === '1') {\n          img.dataset.loadError = '1';", "if (false) {\n          img.dataset.loadError = '1';"), camLadefehler],
    ['Alter aus dem Status statt aus dem angezeigten Bild', camMutiert('var lc = shown || (entry && entry.lastChange) || 0;', 'var lc = (entry && entry.lastChange) || 0;'), camLadefehler],
    ['zeitgesteuert schon nach dem ersten Fehler', camMutiert('return camFehler >= 3 && Date.now() - camFehlerSeit >= 1.5 * REFRESH_MS;', 'return camFehler >= 1;'), camStatusFehler],
    ['Rückfall ohne die zwei Takte', camMutiert('return camFehler >= 3 && Date.now() - camFehlerSeit >= 1.5 * REFRESH_MS;', 'return camFehler >= 3;'), camRueckfall],
    ['Rückfall ohne Zeitbedingung (Grenze)', camMutiert('return camFehler >= 3 && Date.now() - camFehlerSeit >= 1.5 * REFRESH_MS;', 'return camFehler >= 3;'), camGrenze15],
    ['Rückfall erst nach 2 Takten', camMutiert('camFehlerSeit >= 1.5 * REFRESH_MS;', 'camFehlerSeit >= 2 * REFRESH_MS;'), camGrenze15],
    ['Rückfall erst nach 20 Takten', camMutiert('camFehlerSeit >= 1.5 * REFRESH_MS;', 'camFehlerSeit >= 20 * REFRESH_MS;'), camGrenze15],
    ['camReady ohne Laufnummer (N04)', camMutiert('        if (seq !== camSeq) { resolve(); return; }   // überholt\n', ''), camStartUeberholt],
    ['Rückfall schon nach 1 Takt', camMutiert('camFehlerSeit >= 1.5 * REFRESH_MS;', 'camFehlerSeit >= 1 * REFRESH_MS;'), camGrenze15],
    ['loadedChange aus dem Status bei onload (K15)', camMutiert('        img.dataset.loadedChange = img.p1LaeuftStand;',
      "        var e2 = camStatus[statusKey(img)];\n        img.dataset.loadedChange = (e2 && e2.lastChange) ? String(e2.lastChange) : '';"), camOnloadNachWechsel],
    ['Status als Liste gilt (K18)', camMutiert("function camObjekt(d) { return !!d && typeof d === 'object' && !Array.isArray(d); }",
      "function camObjekt(d) { return !!d && typeof d === 'object'; }"), camStatusListe],
    ['Sperre gleicher Stand unbegrenzt (N07)', camMutiert('if (img.p1Laeuft && now - img.p1Laeuft < 60000 && img.p1LaeuftStand === stand) return;',
      'if (img.p1Laeuft && img.p1LaeuftStand === stand) return;'), camHaengt],
    ['Fehlerzähler wird nie zurückgesetzt', camMutiert('if (r.ok) { camStatus = r.d; camStatusAb = ab; camFehler = 0; camFehlerSeit = 0; }', 'if (r.ok) { camStatus = r.d; camStatusAb = ab; }'), camRueckfall],
    ['gescheiterter Erstabruf setzt «Letzter Refresh»', camMutiert('        if (r.ok && lastEl) lastEl.textContent = nowStr();\n      });\n    });',
      '        if (lastEl) lastEl.textContent = nowStr();\n      });\n    });'), camRueckfall],
    ['kein Nachfassen', camMutiert('if (!nachgefasst) {', 'if (false) {'), camLadefehler],
    ['onerror ohne Prüfung der Laufnummer', camMutiert('        if (img.p1Nr !== nr) return;\n        if (!nachgefasst)', '        if (!nachgefasst)'), camSperre],
    ['Sperre 60 s auch bei neuerem Stand', camMutiert(' && img.p1LaeuftStand === stand) return;', ') return;'), camSperre],
    ['Rückkehr lädt das Briefing nie', camMutiert('      if (Date.now() - ai.loadedAt > 600000) loadAi();\n', ''), camRueckkehr],
    ['ohne Laufnummer des Kamerastatus', camMutiert('        if (seq !== camSeq) return;        // überholt\n', ''), camUeberholt],
    ['stehende Statusdatei nicht erkannt', camMutiert(' && camLebt(now)) ? e.lastChange', ') ? e.lastChange'), camStehend],
    ['Grenze 30 min verschoben', camMutiert('now - neu <= CAM_LEBT_MIN * 60000', 'now - neu < CAM_LEBT_MIN * 60000'), camStehend],
    ['Bild verschwindet beim Nachladen', camMutiert("      img.p1LaeuftStand = stand;\n\n      var container = img.closest('.media-container');\n      if (img.dataset.p1Bild !== '1') {",
      "      img.p1LaeuftStand = stand;\n\n      var container = img.closest('.media-container');\n      if (true) {"), camLadefehler],
    // Nachbesserung Paket 1: Wartezeit, Übernahme statt zweitem Laden; nach der Prüfung: Regel camStatusAb <= S (statt
    // lastChange <= S), Rückfall lädt jeden Takt, Sperre ab dem Nachfassen
    ['Wartezeit zurück auf 2000 ms', camMutiert('var CAM_WARTE_MS = 300;', 'var CAM_WARTE_MS = 2000;'), camKaltStatusSpaet],
    ['Wartezeit zurück auf 2000 ms (Status hängt)', camMutiert('var CAM_WARTE_MS = 300;', 'var CAM_WARTE_MS = 2000;'), camStatusWeg],
    ['Übernahme entfernt (laufender Abruf)', camMutiert('      if ((ts === undefined || ts === null) && camSchonDa(img, e, now)) return;\n', ''), camKaltStatusSpaet],
    ['Übernahme entfernt (angezeigtes Bild)', camMutiert('      if ((ts === undefined || ts === null) && camSchonDa(img, e, now)) return;\n', ''), camKaltBildVorStatus],
    ['Übernahme auch mit erzwungener Zeit (Rückfall)', camMutiert('      if ((ts === undefined || ts === null) && camSchonDa(img, e, now)) return;', '      if (camSchonDa(img, e, now)) return;'), camStatusFehler],
    ['Bedingung camStatusAb <= S umgekehrt', camMutiert('camStatusAb > s) return false;', 'camStatusAb <= s) return false;'), camKaltStatusSpaet],
    ['Regel wieder auf lastChange <= S (a: Status nach S)', camMutiert('camStatusAb > s) return false;', 'e.lastChange > s) return false;'), camNachSAbgerufen],
    ['Regel wieder auf lastChange <= S (b: Uhr vor)', camMutiert('camStatusAb > s) return false;', 'e.lastChange > s) return false;'), camUhrVor],
    ['Regel wieder auf lastChange <= S (c: Uhr nach)', camMutiert('camStatusAb > s) return false;', 'e.lastChange > s) return false;'), camKaltVorS],
    ['Regel wieder auf lastChange <= S (Rückfall)', camMutiert('camStatusAb > s) return false;', 'e.lastChange > s) return false;'), camStatusFehler],
    ['Bedingung camStatusAb < S statt <= S', camMutiert('camStatusAb > s) return false;', 'camStatusAb >= s) return false;'), camKaltVorS],
    ['Startabruf: Zeit der Antwort statt des Abrufs', camMutiert('        if (seq !== camSeq) { resolve(); return; }   // überholt\n        camStatusNeu(r, ab);',
      '        if (seq !== camSeq) { resolve(); return; }   // überholt\n        camStatusNeu(r, Date.now());'), camKaltStatusSpaet],
    ['Takt: Zeit der Antwort statt des Abrufs', camMutiert('        if (seq !== camSeq) return;        // überholt\n        camStatusNeu(r, ab);',
      '        if (seq !== camSeq) return;        // überholt\n        camStatusNeu(r, Date.now());'), camRueckkehrStart],
    ['Takt: ohne Zeit des Abrufs', camMutiert('        if (seq !== camSeq) return;        // überholt\n        camStatusNeu(r, ab);',
      '        if (seq !== camSeq) return;        // überholt\n        camStatusNeu(r, 0);'), camNachSAbgerufen],
    ['Übernahme nur beim laufenden Abruf', camMutiert("((img.dataset.p1Bild === '1' && img.dataset.loadError !== '1') ? img.p1BildS : 0)", '0'), camKaltBildVorStatus],
    ['S des angezeigten Bildes = Ankunftszeit', camMutiert('        img.p1BildS = img.p1LaeuftS;', '        img.p1BildS = Date.now();'), camAnkunft],
    ['onload ohne übernommenen Stand', camMutiert('        img.dataset.loadedChange = img.p1LaeuftStand;', '        img.dataset.loadedChange = stand;'), camKaltStatusSpaet],
    ['Nachfassen ohne Uhrzeit', camMutiert('img.p1Laeuft = img.p1LaeuftS = Date.now(); fresh.src = adresse(img.p1LaeuftS);', 'img.p1Laeuft = Date.now(); fresh.src = adresse(Date.now());'), camNachfassen],
    ['Nachfassen ohne neue Sperrzeit', camMutiert('img.p1Laeuft = img.p1LaeuftS = Date.now();', 'img.p1LaeuftS = Date.now();'), camNachfassen]
  ];
  for (const [label, code, check] of cases) {
    let caught = false;
    try { await check(code); } catch (err) { caught = true; }
    assert.ok(caught, 'Mutante nicht erkannt: ' + label);
  }
});
