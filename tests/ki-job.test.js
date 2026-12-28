// Tests für scripts/ai_briefing.py ohne Python (EDTR, Etappe 2, Stand 01.12.2026). Ausgeführt wird das Skript im
// Pyodide-Rauchtest tests/ki-briefing/smoke.html; hier wird der Quelltext geprüft:
// – Byte-Gleichheit mit der Vorlage: Die Blöcke, die wörtlich aus HST_01 scripts/ai_briefing.py (EDSF, HEAD vom
//   01.12.2026, LF-Blob) stammen, haben dieselben SHA-256-Fingerabdrücke wie dort. Gelesen wird die Vorlage nicht;
//   die Fingerabdrücke wurden einmal aus ihr berechnet. Abgegrenzt wird je Block über eine eindeutige Startmarke und
//   seine letzte Zeile. DABS_AREA/DABS_FILTER_TEXT und EDR_AREA/EDR_FILTER_TEXT (neues Gebiet) liegen zwischen den
//   Blöcken und gehören zu keinem.
// – Gebiete, Kameras (Titel, Bildquelle, Ausschnitt, Regionen), Aufzählungen und Datensatzfelder passen zur Seite.
// – Kamerabeschreibungen (Stand 02.12.2026, Kalibrierung bei Tageslicht): kein Vermerk «vorläufig» mehr, je eine Zeile
//   «Taugt für» und «Eigenheiten: »; die acht kalibrierten Texte wörtlich wie tests/fixtures/ki/kamera-texte.json.
// – Datei: LF, UTF-8 ohne BOM, ohne Tabulator; beim Import (--check) nur die Standardbibliothek; keine Thermik ausser
//   in den wörtlichen Blöcken; keine Höhe in m im Prompt.
// Aufruf im Repo-Root: node --test
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const PY_BUF = fs.readFileSync(path.join(ROOT, 'scripts', 'ai_briefing.py'));
const PY = PY_BUF.toString('utf8');
const HTML = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const sha = (s) => crypto.createHash('sha256').update(Buffer.from(s, 'utf8')).digest('hex');

// [Name, Startmarke (eindeutig), letzte Zeile (inklusive), SHA-256 in HST_01]
const BLOECKE = [
  ['kostenbuch', '# ── Cost bookkeeping (record["stats"])', '        book(record, now, cost - reserved)\n',
    '494c4812a4ece3a59c0751e3fea18bda14c9c10a364abf325e05820a4eb24c98'],
  ['faelligkeit', '# ── What is due? (stdlib only - also used by --check)', '    return next((start for lab, start in slots if lab == label), None)\n',
    'f5603d944c12b2fdcba5ef4e7ce3c40ee8cd88552bec6cc0fc4aea33984c031e'],
  ['kameras', '# ── Inputs for the briefing', '    return fetch_image(session, wsrv_url(origin, cam["wsrv"], int(now.timestamp()))), age, key\n',
    '1eace2cc42a36f457dfa41962a5bdc9e524fbc6ceb903e9028fda78107cb3c83'],
  ['dabs_kopf', '# ── DABS (Daily Airspace Bulletin Switzerland, skybriefing.com)',
    'DABS_AFTER_SUNSET_MIN = 30   # entries are relevant until this long after sunset (VFR day)\n',
    '6da59b23fb2d9d114893bcbcb4120fc67e1920b8db5ec9bde372598c8c493683'],
  ['dabs_parser_speicher', 'DABS_COLS = (60, 130, 200, 270, 350, 430)', '    return 0 if status in ("kept", "stored") else 1\n',
    // seit 08.12.2026 mit dabs_outside() und Speicher Schema 2 (in HST_01 und LSZK-Webcams wortgleich), abends mit flugtag_bis_utc
    'aa966832d5bb41f1c8599d71e7555f05d8e719ec176f2be0f67eac970b82ad41'],
  ['dabs_ausgabe', 'DABS_WT = (', "    return f'für {DABS_WT[day.weekday()]} {day:%d.%m.} (Version {dabs[\"version\"]}, {aus})'\n",
    'cbf0712d143e1057cf7ec84bc691c667011cd1b7fbea58442ca2e6356a300445'],
  ['dipul_kopf', '# ── Temporäre ED-R (dipul, DFS)', 'EDR_MAX_LOWER_FT = 15000\n',
    'd60dd9ed5ad1566031d46440903444a402a54bc451a8c5ff7ea51190c3bfda19'],
  ['dipul_filter', 'EDR_LEGAL_RE = re.compile(',
    '    return (f"{head}, Zeiten in Lokalzeit:\\n" + "\\n".join(rows) + (f"\\n- und {more} weitere" if more > 0 else ""))\n',
    'ef4a1ae74921106ee9ae9ea43e09cecf0247eaa6bcd7887498c1bc4ba9598dd0'],
  ['heuberg', '# ── ED-R 132 Heuberg (user, 16.11.', '    return hb\n',
    // seit 28.12.2026 mit toleranter Schiesswarnungs-Tabelle und Lesart «kein Eintrag» bei XContest (in HST_01 wortgleich)
    '17667b5a27f5eefc2f87b5bbe4a4c6f0457ed074caf1613ae4fd2558d1e74cec'],
  ['claude_aufruf', 'def safe_text(',
    "    print(f'briefing FAILED: {record[\"error\"]} (month {record[\"stats\"][\"cost_month_usd\"]} USD)', file=sys.stderr)\n    return False\n",
    '520c665e46521f28f6412dd861aa9f415bcb3fc5d720352c7eaa04c7db4e567f'],
  ['ablauf', 'def close_attempt(', '    sys.exit(main(sys.argv[1:]))\n',
    'afe3e5b8a8e40112bda35d317c07f9475a1c4c1e1f3b79977140ba4992b0f0b9']
];

function block(text, start, last, name) {
  const a = text.indexOf(start);
  assert.ok(a >= 0 && text.indexOf(start, a + 1) < 0, name + ': Startmarke fehlt oder ist nicht eindeutig');
  const b = text.indexOf(last, a);
  assert.ok(b >= 0, name + ': letzte Zeile fehlt');
  return { a, b: b + last.length, text: text.slice(a, b + last.length) };
}
const fingerprints = (text) => BLOECKE.map(([n, s, l]) => [n, sha(block(text, s, l, n).text)]);

test('wörtliche Blöcke aus HST_01 (DABS-Parser und -Speicher, dipul, Heuberg, Kosten, Fälligkeit, Claude-Aufruf): SHA-256 gleich', () => {
  assert.deepEqual(fingerprints(PY), BLOECKE.map(([n, , , h]) => [n, h]));
  // Reihenfolge wie in der Vorlage, ohne Überlappung
  const pos = BLOECKE.map(([n, s, l]) => block(PY, s, l, n));
  pos.slice(1).forEach((p, i) => assert.ok(p.a >= pos[i].b, BLOECKE[i + 1][0] + ' nach ' + BLOECKE[i][0]));
  // der DABS-Parser liest seinen Speicher in derselben Fassung (DABS_PARSER = 2) wie EDSF und LSZK
  assert.ok(block(PY, BLOECKE[4][1], BLOECKE[4][2], 'dabs').text.includes('\nDABS_PARSER = 2 '));
});

test('Gebietskonstanten des neuen Gebiets liegen zwischen den Blöcken (DABS: nach dem Kopf, dipul: nach dem Kopf)', () => {
  const dk = block(PY, BLOECKE[3][1], BLOECKE[3][2], 'dabs_kopf');
  const dp = block(PY, BLOECKE[4][1], BLOECKE[4][2], 'dabs_parser');
  const between = PY.slice(dk.b, dp.a);
  assert.ok(/^# Swiss part of the flying area[\s\S]*\nDABS_AREA = \(\([\s\S]*\nDABS_FILTER_TEXT = \([\s\S]*\)\n$/.test(between), between);
  const ek = block(PY, BLOECKE[6][1], BLOECKE[6][2], 'dipul_kopf');
  const ef = block(PY, BLOECKE[7][1], BLOECKE[7][2], 'dipul_filter');
  const between2 = PY.slice(ek.b, ef.a);
  assert.ok(/^# German part of the flying area[\s\S]*\nEDR_AREA = \(\([\s\S]*\nEDR_FILTER_TEXT = \([\s\S]*\)\n$/.test(between2), between2);
});

// Tupel (lat, lon) aus dem Quelltext
function area(name) {
  const m = new RegExp('^' + name + ' = \\(([\\s\\S]*?)\\)\\n(?=\\S)', 'm').exec(PY);
  assert.ok(m, name);
  return [...m[1].matchAll(/\((-?\d+\.\d+), (-?\d+\.\d+)\)/g)].map((x) => [Number(x[1]), Number(x[2])]);
}
const pyString = (name) => {
  const m = new RegExp('^' + name + ' = \\(([\\s\\S]*?)\\)\\n', 'm').exec(PY);
  return [...m[1].matchAll(/"([^"]*)"/g)].map((x) => x[1]).join('');
};

test('Gebiete laut Vorgabe: DABS Basel–Schaffhausen–Konstanz–…–Porrentruy, dipul ab EDTR bis Offenburg–Rottweil–Sigmaringen und Bodensee', () => {
  assert.deepEqual(area('DABS_AREA'), [[47.56, 7.59], [47.70, 8.63], [47.66, 9.18], [47.57, 9.38], [47.42, 9.37], [47.23, 8.82],
    [47.17, 8.52], [47.05, 8.31], [46.95, 7.45], [46.99, 6.93], [47.10, 6.83], [47.32, 6.82], [47.42, 7.08]]);
  assert.deepEqual(area('EDR_AREA'), [[47.56, 7.748], [47.61, 7.66], [47.99, 7.85], [48.47, 7.94], [48.17, 8.63], [48.21, 9.02],
    [48.09, 9.22], [47.65, 9.48], [47.55, 9.69], [47.66, 9.17], [47.76, 8.84], [47.62, 8.21]]);
  assert.equal(pyString('DABS_FILTER_TEXT'), 'Nordschweiz, Jura, Mittelland bis Bern und Luzern, Zürich und Bodensee mit 10 km Marge, ' +
    'Untergrenze unter FL150, bis 30 min nach Sonnenuntergang');
  assert.ok(pyString('EDR_FILTER_TEXT').startsWith('Schwarzwald bis Offenburg, Baar, Heuberg und Bodensee (Lörrach–Offenburg–Rottweil–Albstadt–'));
  // Polygone ohne Selbstüberschneidung
  const cross = (p1, p2, p3, p4) => {
    const d = (a, b, c) => (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]);
    return ((d(p3, p4, p1) > 0) !== (d(p3, p4, p2) > 0)) && ((d(p1, p2, p3) > 0) !== (d(p1, p2, p4) > 0));
  };
  for (const A of [area('DABS_AREA'), area('EDR_AREA')]) {
    for (let i = 0; i < A.length; i++) for (let j = i + 2; j < A.length; j++) {
      if (i === 0 && j === A.length - 1) continue;
      assert.ok(!cross(A[i], A[(i + 1) % A.length], A[j], A[(j + 1) % A.length]), 'Kanten ' + i + '/' + j + ' kreuzen sich');
    }
  }
});

// CAMS aus dem Quelltext: Titel, Region, wsrv, origin
const CAMS_BODY = /^CAMS = \[\n([\s\S]*?)\n\]\n/m.exec(PY)[1];
function cams() {
  return [...CAMS_BODY.matchAll(/\{"title": "([^"]+)", "region": "([^"]+)", "wsrv": "([^"]+)",(\s*"origin": "([^"]+)",)?/g)]
    .map((m) => ({ title: m[1], region: m[2], wsrv: m[3], origin: m[5] || null }));
}
// Beschreibung (desc) einer Kamera: Quelltext zwischen «"desc": """\» + Zeilenende und «"""}». Ohne Backslash im Text ist
// das zugleich der Wert des Python-Strings.
function desc(title) {
  const start = '{"title": "' + title + '"', open = '"desc": """\\\n';
  const a = CAMS_BODY.indexOf(start);
  assert.ok(a >= 0 && CAMS_BODY.indexOf(start, a + 1) < 0, title + ': nicht genau einmal in CAMS');
  const s = CAMS_BODY.indexOf(open, a), e = CAMS_BODY.indexOf('"""}', s), next = CAMS_BODY.indexOf('{"title": ', a + 1);
  assert.ok(s > a && e > s && (next < 0 || e < next), title + ': Beschreibung nicht gefunden');
  const text = CAMS_BODY.slice(s + open.length, e);
  assert.ok(!text.includes('\\'), title + ': Backslash in der Beschreibung');
  return text;
}
// die acht am 02.12.2026 bei Tageslicht kalibrierten Beschreibungen, per Skript aus der Vorgabe des Kalibrier-Agenten
// erzeugt (Texte zwischen «<<<TEXT n» und «TEXT>>>», byteweise geprüft)
const KALIB = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'ki', 'kamera-texte.json'), 'utf8'));
// Karten der Seite: Titel -> { src, crop, iframe }
function cards() {
  const out = {};
  for (const chunk of HTML.split('<div class="cam-card">').slice(1)) {
    const c = chunk.split('</main>')[0];
    const t = /class="cam-header">\s*<a[^>]*>([^<]+)<\/a>/.exec(c);
    const img = /<img[^>]*\sdata-src="(https:\/\/wsrv\.nl\/\?url=[^"]+)"/.exec(c);
    const crop = /<img[^>]*\sdata-crop="([^"]+)"/.exec(c);
    if (t) out[t[1]] = { src: img && img[1], crop: crop && crop[1].replace(/&amp;/g, '&'), iframe: /<iframe /.test(c) };
  }
  return out;
}

test('Kameras: 17 laut Vorgabe; jede als Karte mit data-src (Schauinsland: iframe, Standbild über origin); Ausschnitte; Regionen', () => {
  const C = cams(), K = cards();
  assert.deepEqual(C.map((c) => c.title), ['EDTR – Windsack, Blick nach Süden', 'EDTR – Blick nach Osten zur Piste', 'Rheinfelden – Alte Rheinbrücke',
    'Pratteln – Blick zum Dinkelberg', 'Basel Bäumlihof – Dinkelberg', 'Endenburg – Wiesental/Dinkelberg', 'Flugplatz Schupfart LSZI',
    'Hütten EDSF – Start Piste 11', 'Belchen', 'Feldberg Seebuck', 'Schauinsland (Bergstation)', 'Badenweiler – Schwarzwald-Westrand', 'Passwang',
    'Weissenstein', 'Flughafen Grenchen LSZG', 'Klippeneck – Panorama', 'Raichberg']);
  assert.deepEqual(Object.fromEntries(['platz', 'hochrhein', 'suedschwarzwald', 'jura_mittelland', 'baar_alb'].map((r) => [r, C.filter((c) => c.region === r).length])),
    { platz: 2, hochrhein: 5, suedschwarzwald: 5, jura_mittelland: 3, baar_alb: 2 });
  // Ausschnitte: die drei auf dem Ausschnitt der Seite kalibrierten Panoramen bekommen genau diesen (data-crop); die aus
  // EDSF übernommenen den breiteren Ausschnitt ihrer Beschreibung; die Windsack-Kamera zeigt auf der Seite nur den oberen
  // Bildteil, die KI bekommt wie bei der zweiten Platzkamera das ganze Bild (darauf beziehen sich die Prozentangaben)
  const WIE_SEITE = ['Pratteln – Blick zum Dinkelberg', 'Basel Bäumlihof – Dinkelberg', 'Flughafen Grenchen LSZG'];
  const BREITER = ['Flugplatz Schupfart LSZI', 'Passwang', 'Weissenstein'];
  const NUR_SEITE = ['EDTR – Windsack, Blick nach Süden'];
  for (const c of C) {
    const k = K[c.title];
    assert.ok(k, 'keine Karte «' + c.title + '» in index.html');
    if (c.origin) {
      assert.ok(k.iframe && !k.src && c.origin === 'wtvpict.feratel.com/picture/35/3212.jpeg', c.title);
    } else {
      assert.ok(k.src && !k.iframe, c.title + ': data-src fehlt');
    }
    if (WIE_SEITE.includes(c.title)) assert.equal(c.wsrv, k.crop, c.title);
    else if (BREITER.includes(c.title)) assert.ok(k.crop && /^cx=\d+&cy=0&cw=\d+&ch=450&precrop/.test(c.wsrv) && c.wsrv !== k.crop, c.title + ': ' + c.wsrv);
    else {
      assert.ok(/^w=\d+&h=\d+&fit=inside$/.test(c.wsrv), c.title + ': ' + c.wsrv);
      assert.equal(!!k.crop, NUR_SEITE.includes(c.title), c.title + ': Ausschnitt auf der Seite');
    }
  }
  assert.equal(K['EDTR – Windsack, Blick nach Süden'].crop, 'cx=0&cy=0&cw=1280&ch=720&precrop');
  assert.deepEqual(C.filter((c) => c.region === 'platz').map((c) => [c.wsrv, K[c.title].src]), [
    ['w=1024&h=1024&fit=inside', 'https://wsrv.nl/?url=roussis.ch/webcam/snapshot.jpg'],
    ['w=1024&h=1024&fit=inside', 'https://wsrv.nl/?url=roussis.ch/webcam/snapshot2.jpg']]);
  // so liest resolve_cams die Karten (Muster aus dem wörtlichen Block)
  assert.ok(PY.includes(`m_src = re.search(r'<img[^>]*\\sdata-src="(https://wsrv\\.nl/\\?url=[^"]+)"', chunk)`));
});

const pyList = (name) => {
  const m = new RegExp('^' + name + ' = \\[([^\\]]*)\\]', 'm').exec(PY);
  return [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
};
const schemaEnum = (field) => {
  const m = new RegExp('"' + field + '": \\{"type": "string",\\s*"enum": \\[([^\\]]*)\\]').exec(PY);
  return [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
};
function pageMaps() {
  const code = /    var AI_MAPS = \{[\s\S]*?\n    \};\n/.exec(HTML)[0];
  return new Function(code + 'return AI_MAPS;')();
}

test('Aufzählungen des Schemas = Anzeigen der Seite (Regionen, Basisquelle, Sicht, Nebel, Niederschlag, Probleme); Slots und Platzhöhe', () => {
  const M = pageMaps();
  assert.deepEqual(pyList('REGIONS'), Object.keys(M.region));
  assert.deepEqual(schemaEnum('basis_quelle'), Object.keys(M.basis_quelle));
  assert.deepEqual(schemaEnum('sicht'), Object.keys(M.sicht));
  assert.deepEqual(schemaEnum('nebel'), Object.keys(M.nebel));
  assert.deepEqual(schemaEnum('niederschlag'), Object.keys(M.niederschlag));
  assert.deepEqual(pyList('PROBLEMS'), ['keins'].concat(Object.keys(M.problem)));
  assert.ok(PY.includes('\nFIXED_SLOTS = ((7, 30), (11, 0), (14, 30))') && HTML.includes("var AI_SLOTS = ['07:30', '11:00', '14:30'], AI_SLOT_MIN_AFTER_SUNRISE = 20;")
    && PY.includes('\nSLOT_MIN_AFTER_SUNRISE = 20 '));
  assert.ok(PY.includes('\nELEV_FT = 925 ') && HTML.includes('AI_ELEV_FT = 925;'));
  assert.ok(PY.includes('\nLAT, LON = 47.5600, 7.7483\n') && PY.includes('TZ = ZoneInfo("Europe/Berlin")') && HTML.includes("AI_TZ = 'Europe/Berlin'"));
});

test('Datensatz: der Job schreibt die Felder, die die Seite liest (Höhen in ft), keine Thermik-Felder', () => {
  ['"wolkenbasis_ft": int_or_none(sky.get("wolkenbasis_ft"), 300, 30000)', '"nebel_obergrenze_ft": int_or_none(sky.get("nebel_obergrenze_ft"), 300, 15000)',
    '"schneegrenze_ft": int_or_none(sky.get("schneegrenze_ft"), 300, 15000)', 'record.pop("thermik", None)',
    '"station": station_src}', 'briefing={"headline": headline, "text": text, "lage": lage}'].forEach((s) => assert.ok(PY.includes(s), s));
  ['sky.wolkenbasis_ft', 'sky.nebel_obergrenze_ft', 'sky.schneegrenze_ft'].forEach((s) => assert.ok(HTML.includes(s), s));
  assert.ok(!/_m"\s*:|thermik_record|thermik_out|"thermik":/.test(PY));
  // Meter-Kontrolle: Warnung in stderr und korrekturen, ohne umzurechnen
  assert.ok(PY.includes('METER_RE = re.compile(r"\\d\\s*(?:m|Metern?)\\s*(?:A?MSL|über|unter|ü\\.\\s*M\\.)(?![A-Za-zÄÖÜäöüß])")'));
  assert.ok(PY.includes('        print(f"warning: {w}", file=sys.stderr)\n        corrections.append(w)\n'));
});

test('Datei: LF, UTF-8 ohne BOM, kein Tabulator; Import nur Standardbibliothek (requests/anthropic erst in Funktionen); keine Geheimnisse', () => {
  assert.notEqual(PY_BUF[0], 0xef, 'BOM');
  assert.equal(PY_BUF.indexOf(13), -1, 'CR');
  assert.equal(PY_BUF.indexOf(9), -1, 'Tabulator');
  const top = [...PY.matchAll(/^(?:import (\w+)|from ([\w.]+) import)/gm)].map((m) => (m[1] || m[2]).split('.')[0]);
  const STDLIB = ['base64', 'html', 'io', 'json', 'math', 'os', 're', 'sys', 'time', 'zipfile', 'zlib', 'datetime', 'pathlib', 'urllib', 'zoneinfo'];
  assert.deepEqual(top.filter((m) => !STDLIB.includes(m)), [], top.join(', '));
  assert.ok(/^ +import requests {2}# installed by the workflow$/m.test(PY) && /^ +import anthropic$/m.test(PY) && !/^import (?:requests|anthropic)/m.test(PY));
  assert.ok(!/sk-ant|ANTHROPIC_API_KEY\s*=|api_key\s*=/.test(PY), 'Schlüssel im Skript');
  assert.ok(PY.includes('\nUA = "EDTR-Webcams-Dashboard/1.0 (+https://edtr.strowa.ch/)"\n') && PY.includes('\nMONTHLY_BUDGET_USD = 40.0 '));
});

test('keine Thermik ausser in den wörtlichen Blöcken und der Aufräumzeile; Prompt ohne Höhe in m, Kamerabeschreibungen ohne Höhe in m MSL', () => {
  let rest = PY;
  for (const [n, s, l] of BLOECKE) rest = rest.replace(block(PY, s, l, n).text, '');
  const hits = rest.split('\n').filter((line) => /hermik/.test(line));
  assert.deepEqual(hits, ['    record.pop("thermik", None)   # EDTR has no thermal forecast: never keep such a field from elsewhere']);
  const prompt = /^SYSTEM_BRIEFING = """([\s\S]*?)"""/m.exec(PY)[1];
  assert.ok(!/\d\s?m\s?(?:MSL|über)/.test(prompt) && prompt.includes('ft MSL') && !/hermik/.test(prompt));
  // Höhen über Meer stehen in ft. Die neun aus EDSF übernommenen Beschreibungen kommen ganz ohne «m über» und «m)» aus;
  // die acht kalibrierten (wörtlich laut Vorgabe, siehe unten) nennen Strecken in m («ihr Ostende (650 m)») und bei den
  // Platzkameras die Höhe der Kamera «rund 4 m über Grund (~940 ft)»
  const kalib = new Set(KALIB.texte.map((t) => t.titel));
  for (const c of cams()) {
    const d = desc(c.title);
    assert.ok(!/\d\s?m\s?(?:A?MSL|ü\.\s?M\.)/.test(d), c.title);
    if (!kalib.has(c.title)) assert.ok(!/\d\s?m\s?(?:MSL|über|\))/.test(d), c.title + ': ' + (d.match(/.{30}\d\s?m\s?(?:MSL|über|\)).{5}/) || [''])[0]);
  }
});

// Wert einer Konstante auf Modulebene (ohne Kommentar); genau eine Zuweisung im ganzen Skript
function konst(name) {
  const all = [...PY.matchAll(new RegExp('^\\s*' + name + ' = ', 'gm'))];
  assert.equal(all.length, 1, name + ': nicht genau eine Zuweisung');
  return new RegExp('^' + name + ' = (.+?)(?:\\s+#.*)?$', 'm').exec(PY)[1].trim();
}
// Rumpf einer Funktion auf Modulebene (ohne Docstring-Zeilen)
function rumpf(sig) {
  const a = PY.indexOf('\ndef ' + sig);
  assert.ok(a >= 0 && PY.indexOf('\ndef ' + sig, a + 1) < 0, sig);
  const body = PY.slice(PY.indexOf('\n', a + 1) + 1, PY.indexOf('\n\n\n', a));
  return body.split('\n').filter((l) => !/^\s*"""/.test(l)).join('\n');
}

test('Konstanten wie die EDSF-Vorlage bzw. die Vorgaben, Schlüssel-Sperre im Wortlaut (K1/K2 der Prüfung vom 02.12.2026)', () => {
  // Werte der Vorlage HST_01 scripts/ai_briefing.py (01.12.2026, einmal abgelesen; gelesen wird die Vorlage nicht):
  // Modell, Aufwand, Tokenbudget, Versuche je Tag, Reserve, Ausweich-Beta, Preise; Monatsdeckel 40 USD laut Benutzer
  assert.deepEqual(['MODEL', 'BRIEFING_EFFORT', 'MAX_TOKENS', 'MAX_ATTEMPTS_PER_DAY', 'RESERVE_USD', 'FALLBACK_BETA', 'PRICE_OPUS_5_5',
    'MONTHLY_BUDGET_USD'].map(konst),
  ['"claude-opus-5-5"', '"medium"', '24000', '3', '0.40', '"server-side-fallback-2026-07-01"', '(4.0, 20.0, 5.0, 0.2)', '40.0']);
  // Sperre: greift, sobald KI_KEY_SET gesetzt und nicht genau "true" ist (auch leer); ohne Variable nie
  assert.equal(rumpf('key_missing() -> bool:'), '    value = os.environ.get("KI_KEY_SET")\n    return value is not None and value != "true"');
  assert.equal(rumpf('with_key_lock(due_fn):'), '    def due(prev: dict, now: datetime):\n        if key_missing():\n' +
    '            return False, KEY_LOCK_REASON, None\n        return due_fn(prev, now)\n    due.__doc__ = due_fn.__doc__\n    return due');
  assert.equal(konst('KEY_LOCK_REASON'), '"kein API-Schlüssel hinterlegt: kein Versuch"');
  // die Hülle liegt genau einmal auf Modulebene, nach der Fälligkeit und vor allen Aufrufen in main()
  const wrap = '\nbriefing_due = with_key_lock(briefing_due)\n';
  assert.equal(PY.split(wrap).length, 2);
  assert.ok(PY.indexOf('\ndef briefing_due(') < PY.indexOf(wrap) && PY.indexOf(wrap) < PY.indexOf('\ndef main('));
});

test('Kamerabeschreibungen: kein Vermerk «vorläufig» mehr; je eine Zeile «Taugt für» und als letzte «Eigenheiten: »; die acht bei Tageslicht kalibrierten wörtlich wie tests/fixtures/ki/kamera-texte.json', () => {
  // seit der Kalibrierung vom 02.12.2026 trägt keine Kamera mehr den Vermerk «Blickrichtung nicht bei Tageslicht bestätigt»:
  // weder Feld noch Konstante noch Prompt-Abschnitt
  assert.ok(!/vorlaeufig|VORLAEUFIG|Vorläufige Beschreibung|nicht bei Tageslicht/.test(PY), 'Vermerk «vorläufig» im Skript');
  const C = cams();
  assert.equal(C.length, 17);
  for (const c of C) {
    const lines = desc(c.title).split('\n');
    const taugt = lines.filter((l) => l.startsWith('Taugt für')), eig = lines.filter((l) => l.startsWith('Eigenheiten: '));
    assert.ok(taugt.length === 1 && eig.length === 1, c.title + ': ' + taugt.length + '× «Taugt für», ' + eig.length + '× «Eigenheiten: »');
    assert.ok(lines.length >= 3 && lines[lines.length - 2] === taugt[0] && lines[lines.length - 1] === eig[0], c.title + ': Reihenfolge');
  }
  // die acht kalibrierten Texte stehen Zeichen für Zeichen im Skript, mit «Taugt für: » (die neun aus EDSF schreiben teils
  // «Taugt für …» ohne Doppelpunkt, so aus der Vorlage übernommen)
  assert.deepEqual(KALIB.texte.map((t) => t.titel), ['EDTR – Windsack, Blick nach Süden', 'EDTR – Blick nach Osten zur Piste',
    'Rheinfelden – Alte Rheinbrücke', 'Pratteln – Blick zum Dinkelberg', 'Basel Bäumlihof – Dinkelberg', 'Endenburg – Wiesental/Dinkelberg',
    'Badenweiler – Schwarzwald-Westrand', 'Flughafen Grenchen LSZG']);
  for (const { titel, text } of KALIB.texte) {
    assert.equal(desc(titel), text, titel);
    assert.ok(/\nTaugt für: [^\n]+\nEigenheiten: [^\n]+$/.test(text), titel);
  }
  // Korrekturen gegenüber den vorläufigen Texten: Endenburg 17 km N, Rheinfelden Schwenkkamera 3 km OSO, Badenweiler ohne Rheinebene
  assert.ok(desc('Endenburg – Wiesental/Dinkelberg').includes(', 17 km N von EDTR.') && !PY.includes('13 km nördlich'));
  assert.ok(desc('Rheinfelden – Alte Rheinbrücke').includes('schwenkbare Kamera') && desc('Rheinfelden – Alte Rheinbrücke').includes('3 km OSO von EDTR')
    && !PY.includes('3,5 km östlich'));
  assert.ok(desc('Badenweiler – Schwarzwald-Westrand').includes('Rheinebene, Blauen und Hochschwarzwald sind nicht im Bild.'));
});

test('Prompt: Höhen mit Tausenderpunkt (K4 der Prüfung vom 02.12.2026)', () => {
  const prompt = /^SYSTEM_BRIEFING = """([\s\S]*?)"""/m.exec(PY)[1];
  assert.ok(prompt.includes('Eine Schicht 2.400 ft über Basel liegt rund 2.350 ft über dem Platz.'));
  assert.ok(!/[^\d.,]\d{4,} ?ft/.test(prompt), 'Höhe ab 1.000 ft ohne Tausenderpunkt im Prompt');
});

test('Mutationsproben: Änderung in einem wörtlichen Block wird bemerkt, das neue Gebiet ausserhalb der Blöcke nicht', () => {
  const probes = [
    ['DABS-Marge 10 -> 20 km', 'DABS_MARGIN_KM = 10.0', 'DABS_MARGIN_KM = 20.0', 'dabs_kopf'],
    ['DABS-Parserversion', 'DABS_PARSER = 2 ', 'DABS_PARSER = 3 ', 'dabs_parser_speicher'],
    ['«Luftraum frei»-Sicherheitsnetz', 'AIRSPACE_FREE_RE = re.compile(r"(?<!nicht\\s)\\bfrei', 'AIRSPACE_FREE_RE = re.compile(r"(?<!nicht\\s)\\bfreu', 'dabs_parser_speicher'],
    ['dipul-Marge', 'EDR_MARGIN_KM = 15.0', 'EDR_MARGIN_KM = 25.0', 'dipul_kopf'],
    ['dipul nur § 17', 'EDR_LEGAL_RE = re.compile(r"§\\s*17\\b")', 'EDR_LEGAL_RE = re.compile(r"§\\s*1\\d\\b")', 'dipul_filter'],
    ['Heuberg XContest-Alter', 'HB_XC_MAX_ALTER = timedelta(hours=48)', 'HB_XC_MAX_ALTER = timedelta(hours=96)', 'heuberg'],
    ['Reserve-Buchung', '    book(record, now, RESERVE_USD)\n', '', 'kostenbuch'],
    ['Deckelvergleich', 'float(st.get("cost_month_usd") or 0) >= MONTHLY_BUDGET_USD', 'float(st.get("cost_month_usd") or 0) > MONTHLY_BUDGET_USD', 'faelligkeit'],
    ['Cache-Buster', "origin = f\"{origin}{'&' if '?' in origin else '?'}v={bust}\"", 'pass', 'kameras'],
    ['Kosten bei Abbruch', '        settle(record, now, None)\n', '        settle(record, now, 0.0)\n', 'ablauf']
  ];
  const ref = Object.fromEntries(fingerprints(PY));
  for (const [label, from, to, name] of probes) {
    assert.equal(PY.split(from).length - 1, 1, label + ': Stelle nicht eindeutig');
    const fp = Object.fromEntries(fingerprints(PY.replace(from, to)));
    assert.deepEqual(Object.keys(fp).filter((k) => fp[k] !== ref[k]), [name], label);
  }
  // neues Gebiet: ändert keinen Fingerabdruck
  const moved = PY.replace('(47.05, 8.31), (46.95, 7.45)', '(47.05, 8.31), (46.90, 7.45)').replace('(48.21, 9.02)', '(48.25, 9.02)');
  assert.notEqual(moved, PY);
  assert.deepEqual(Object.fromEntries(fingerprints(moved)), ref);
});
