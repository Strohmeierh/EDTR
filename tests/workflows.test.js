// Regeln für die GitHub-Workflows (.github/workflows/*.yml), Stand 01.12.2026 (Plan EDTR, Abschnitt 7 und 10).
// Eine ungültige Workflow-Datei bringt beim Auslösen HTTP 422, und cron-job.org schaltet den Auslöser dann ab. Geprüft:
// – einziger Auslöser workflow_dispatch (ausgelöst über cron-job.org), kein schedule/cron
// – keine Zeile als Plain Scalar mit «: » oder « #» und keine run-Zeile, die mit einem Anführungszeichen oder einem
//   anderen YAML-Sonderzeichen beginnt: solche Befehle als Block-Scalar (run: |)
// – kein Tabulator, nur LF
// – actions/checkout mit ref: ${{ github.ref }} (Stand beim Start des Jobs, nicht beim Auslösen)
// – jeder Commit über scripts/commit_and_push.sh (Push-Wiederholung), nie git commit/push direkt
// – Secrets nur im env eines Schritts; der Wert von ANTHROPIC_API_KEY nur im Claude-Schritt. Einzige Ausnahme
//   (Schlüssel-Sperre, 02.12.2026): im Schritt mit «ai_briefing.py --check» genau die env-Zeile
//   «KI_KEY_SET: ${{ secrets.ANTHROPIC_API_KEY != '' }}» (nur der Wahrheitswert, ob das Secret hinterlegt ist); sie
//   muss dort stehen, jede andere Form oder Stelle schlägt an
// – «push first, pay second» (Etappe 2, KI-Briefing): Reserve-Schritt, dann Commit/Push von data/ai_status.json, erst
//   danach der Claude-Schritt; dieser hängt an steps.ai_reserve.outcome == 'success' ohne always()/failure()/cancelled(),
//   und der Commit davor hat kein continue-on-error (ein gescheiterter Push hält den bezahlten Aufruf auf)
// – Platzstation (02.12.2026): Schritt mit scripts/fetch_station.py, continue-on-error und timeout-minutes 1 oder 2,
//   vor dem ersten Commit; data/station.json nur in diesem ersten Commit (nicht im Commit «AI briefing»)
// – eigene Concurrency-Gruppe (cam-status, metar-taf), nie «pages», Läufe warten (cancel-in-progress: false)
// – die im Commit-Schritt genannten Dateien schreibt ein Skript, das der Workflow aufruft; aufgerufene Skripte gibt es
// Ohne YAML-Bibliothek: ein kleiner Leser für die Teilmenge, die diese Workflows brauchen (Zuordnungen, Listen,
// Block-Scalars, Kommentare), heuristisch. Die Mutationsproben unten zeigen im Speicher, dass jede Regel anschlägt.
// Etappe 2 (Stand 01.12.2026): update-cam-status.yml ist die volle Fassung der LSZK-Datei (DABS, Prognose, Check,
// Reserve, Commit, Claude, zweiter Commit); geändert sind die Kommentare zu Prognose und Slots und, seit 02.12.2026,
// genau drei benannte Stellen der Befehle: Schritt «Platzstation abrufen», data/station.json im ersten Commit und die
// Schlüssel-Sperre im Check-Schritt (Test «Etappe 2» rechnet sie heraus und vergleicht den Rest per SHA-256).
// Aufruf im Repo-Root: node --test tests/workflows.test.js (oder node --test)
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const WF_DIR = path.join(ROOT, '.github', 'workflows');

/* ── Leser für die YAML-Teilmenge der Workflows ── */

// Zerlegt den Text in Zeilen-Token: Einzug, Listenstrich, Schlüssel, Wert; Block-Scalars (| oder >) samt Inhalt.
function tokenize(src) {
  const tokens = [];
  let block = null;
  src.split('\n').forEach((raw, idx) => {
    const n = idx + 1;
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;   // CR meldet checkWorkflow selbst
    const body = line.replace(/^ +/, '');
    const indent = line.length - body.length;
    if (body.trim() === '') {
      if (block) block.lines.push('');
      return;
    }
    if (block) {
      if (indent > block.indent) {   // Inhalt des Block-Scalars (auch Zeilen mit # sind hier Shell, nicht YAML)
        block.lines.push(body);
        block.token.end = n;
        return;
      }
      block = null;
    }
    if (body.startsWith('#')) return;   // YAML-Kommentar
    let rest = body;
    let dash = false;
    let keyIndent = indent;
    const dm = /^-(?: +|$)/.exec(rest);
    if (dm) {
      dash = true;
      rest = rest.slice(dm[0].length);
      keyIndent = indent + dm[0].length;
    }
    const tok = { n, end: n, indent, keyIndent, dash, key: null, value: rest, block: null };
    const km = /^(?:"([^"]*)"|'([^']*)'|([A-Za-z0-9_][A-Za-z0-9_.\/-]*)) *:(?= |$) */.exec(rest);
    if (km) {
      tok.key = km[1] !== undefined ? km[1] : km[2] !== undefined ? km[2] : km[3];
      tok.value = rest.slice(km[0].length);
      if (/^[|>][0-9+-]* *(?:#.*)?$/.test(tok.value)) {
        tok.block = [];
        block = { indent: keyIndent, lines: tok.block, token: tok };
      }
    }
    tokens.push(tok);
  });
  return tokens;
}

// Baut aus den Token einen Baum: { kind: 'map', entries: [{ key, value, line }] }, { kind: 'seq', items },
// { kind: 'scalar', style: 'plain' | 'double' | 'single', raw, text }, { kind: 'block', text }, { kind: 'null' };
// line/end = erste und letzte Zeile des Knotens. Was nicht in diese Formen passt, landet in errors.
function parseYaml(src) {
  const tokens = tokenize(src);
  const errors = [];
  let i = 0;

  function scalar(t) {
    const v = t.value;
    const base = { kind: 'scalar', raw: v, line: t.n, end: t.end };
    if (v.startsWith('"')) {
      const m = /^"((?:[^"\\]|\\.)*)" *(?:#.*)?$/.exec(v);
      if (!m) errors.push('Zeile ' + t.n + ': Anführungszeichen nicht sauber geschlossen');
      return Object.assign(base, { style: 'double', text: m ? m[1].replace(/\\(.)/g, '$1') : v });
    }
    if (v.startsWith("'")) {
      const m = /^'((?:[^']|'')*)' *(?:#.*)?$/.exec(v);
      if (!m) errors.push('Zeile ' + t.n + ': Anführungszeichen nicht sauber geschlossen');
      return Object.assign(base, { style: 'single', text: m ? m[1].replace(/''/g, "'") : v });
    }
    return Object.assign(base, { style: 'plain', text: v.replace(/ +#.*$/, '').trim() });
  }

  function node(indent) {
    return tokens[i].dash ? seq(indent) : map(indent, false);
  }

  function seq(indent) {
    const s = { kind: 'seq', items: [], line: tokens[i].n, end: tokens[i].end };
    while (i < tokens.length && tokens[i].dash && tokens[i].indent === indent) {
      const t = tokens[i];
      let item;
      if (t.key === null) {
        item = scalar(t);
        i++;
      } else {
        item = map(t.keyIndent, true);
      }
      s.items.push(item);
      s.end = Math.max(s.end, item.end);
    }
    return s;
  }

  function map(indent, firstIsDash) {
    const m = { kind: 'map', entries: [], line: tokens[i].n, end: tokens[i].end };
    let first = true;
    while (i < tokens.length) {
      const t = tokens[i];
      if (!(first && firstIsDash) && (t.dash || t.indent !== indent)) break;
      first = false;
      i++;
      if (t.key === null) {
        errors.push('Zeile ' + t.n + ': «' + t.value + '» ist kein «Schlüssel: Wert»');
        continue;
      }
      let value;
      if (t.block) value = { kind: 'block', text: t.block.join('\n'), line: t.n, end: t.end };
      else if (t.value !== '') value = scalar(t);
      else if (i < tokens.length && (tokens[i].indent > indent || (tokens[i].dash && tokens[i].indent === indent))) {
        value = node(tokens[i].indent);
      } else value = { kind: 'null', line: t.n, end: t.n };
      if (m.entries.some((e) => e.key === t.key)) errors.push('Zeile ' + t.n + ': Schlüssel «' + t.key + '» doppelt');
      m.entries.push({ key: t.key, value, line: t.n });
      m.end = Math.max(m.end, value.end);
    }
    return m;
  }

  let root = { kind: 'map', entries: [], line: 1, end: 1 };
  if (tokens.length) {
    if (tokens[0].indent !== 0 || tokens[0].dash) errors.push('Zeile ' + tokens[0].n + ': erste Zeile ist keine Zuordnung ohne Einzug');
    else root = map(0, false);
  }
  if (i < tokens.length) errors.push('Zeile ' + tokens[i].n + ': Einrückung passt nicht zur Struktur');
  return { root, errors };
}

const get = (m, key) => (m && m.kind === 'map' ? (m.entries.find((e) => e.key === key) || {}).value : undefined);
const textOf = (v) => (v && (v.kind === 'scalar' || v.kind === 'block') ? v.text : undefined);

// Alle Plain Scalars des Baums (für «: » und « #»)
function plainScalars(nodeIn, out = []) {
  if (!nodeIn) return out;
  if (nodeIn.kind === 'scalar' && nodeIn.style === 'plain') out.push(nodeIn);
  if (nodeIn.kind === 'map') nodeIn.entries.forEach((e) => plainScalars(e.value, out));
  if (nodeIn.kind === 'seq') nodeIn.items.forEach((x) => plainScalars(x, out));
  return out;
}

// Schritte aller Jobs mit dem, was die Regeln brauchen
function analyse(src) {
  const { root, errors } = parseYaml(src);
  const steps = [];
  const jobs = get(root, 'jobs');
  for (const job of jobs && jobs.kind === 'map' ? jobs.entries : []) {
    const list = get(job.value, 'steps');
    for (const s of list && list.kind === 'seq' ? list.items : []) {
      if (s.kind !== 'map') {
        errors.push('Zeile ' + s.line + ': Schritt ist keine Zuordnung');
        continue;
      }
      const run = get(s, 'run');
      const env = get(s, 'env');
      steps.push({
        job: job.key, line: s.line, end: s.end,
        name: textOf(get(s, 'name')) || '', uses: textOf(get(s, 'uses')) || '', with: get(s, 'with'),
        if: textOf(get(s, 'if')) || '', run, body: textOf(run) || '',
        coe: (textOf(get(s, 'continue-on-error')) || '').trim(),
        timeout: (textOf(get(s, 'timeout-minutes')) || '').trim(),
        envLines: env && env.kind === 'map' ? env.entries.map((e) => e.line) : []
      });
    }
  }
  return { root, errors, steps };
}

// Aufrufe von scripts/commit_and_push.sh: erste Angabe = Meldung, danach die Dateien
function commitCalls(body) {
  const calls = [];
  for (const m of body.matchAll(/\bbash\s+scripts\/commit_and_push\.sh\s+(.*)$/gm)) {
    let rest = m[1].trim();
    const q = /^("(?:[^"\\]|\\.)*"|'[^']*'|\S+)\s*/.exec(rest);
    rest = q ? rest.slice(q[0].length) : '';
    const files = [];
    for (const w of rest.split(/\s+/)) {
      if (!w || /^(?:#|&&|\|\||;|\||>)/.test(w)) break;
      files.push(w);
    }
    calls.push({ message: q ? q[1] : '', files });
  }
  return calls;
}

// Skripte, die ein run-Befehl aufruft (python/python3/bash [Optionen] <pfad>.py|.sh, Pfad relativ zum Repo-Root)
function invokedScripts(body) {
  return [...body.matchAll(/\b(?:python3?|bash)\s+(?:-\S+\s+)*((?:[\w.-]+\/)*[\w.-]+\.(?:py|sh))\b/g)].map((m) => m[1]);
}

const quoted = (s) => new RegExp('["\']' + s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '["\']');
// Heuristik «das Skript schreibt die Datei»: Pfad oder Dateiname (und Ordner) stehen als Zeichenkette im Skript
function mentionsFile(code, file) {
  if (quoted(file).test(code)) return true;
  const dir = path.posix.dirname(file);
  return quoted(path.posix.basename(file)).test(code) && (dir === '.' || quoted(dir).test(code));
}

const EXPECT = {
  // station: Schritt «Platzstation abrufen» (scripts/fetch_station.py) mit den Regeln oben
  'update-cam-status.yml': { group: 'cam-status', station: true,
    commits: ['data/cam-status.json', 'data/ai_status.json', 'data/dabs.json', 'data/open_meteo.json', 'data/station.json'] },
  // der Abruf endet mit Exit 1, wenn kein METAR kam; ein neuer TAF muss trotzdem committet werden
  'fetch-metar-taf.yml': { group: 'metar-taf', commits: ['data/metar_taf.json'], commitIfNotCancelled: true }
};
// Schlüssel-Sperre: die einzige erlaubte Nennung von ANTHROPIC_API_KEY ausserhalb des Claude-Schritts (nur der Vergleich,
// nie der Wert); genau diese Form, im env des Check-Schritts
const KEY_LOCK_RE = /^ *KI_KEY_SET: \$\{\{ secrets\.ANTHROPIC_API_KEY != '' \}\}$/;

const diskRepo = {
  read(rel) {
    try {
      return fs.readFileSync(path.join(ROOT, rel), 'utf8');
    } catch (e) {
      return null;
    }
  }
};

// Liefert die Liste der Verstösse (leer = in Ordnung)
function checkWorkflow(file, src, repo) {
  const p = [];
  if (src.includes('\r')) p.push('CR im Text: nur LF erlaubt');
  if (src.includes('\t')) p.push('Tabulator im Text');
  const { root, errors, steps } = analyse(src);
  p.push(...errors);
  const exp = EXPECT[file];

  if (!(textOf(get(root, 'name')) || '').trim()) p.push('kein Workflow-Name (die Workflow-Liste zeigt sonst den Pfad)');

  const on = get(root, 'on');
  let triggers = [];
  if (on && on.kind === 'map') triggers = on.entries.map((e) => e.key);
  else if (on && on.kind === 'scalar') triggers = on.text.replace(/^\[|\]$/g, '').split(',').map((s) => s.trim()).filter(Boolean);
  if (triggers.join(',') !== 'workflow_dispatch') p.push('Auslöser [' + triggers.join(', ') + '] statt nur workflow_dispatch');
  if (/^ *(?:- +)?(?:schedule|cron) *:/m.test(src)) p.push('schedule/cron im Workflow (ausgelöst wird über cron-job.org)');

  const jobs = get(root, 'jobs');
  const canWrite = (n) => textOf(get(get(n, 'permissions'), 'contents')) === 'write';
  if (!canWrite(root) && !(jobs && jobs.kind === 'map' && jobs.entries.length && jobs.entries.every((j) => canWrite(j.value)))) {
    p.push('permissions: contents: write fehlt (der Commit braucht Schreibrecht)');
  }

  const conc = get(root, 'concurrency');
  const group = (textOf(get(conc, 'group')) || '').trim();
  if (!group) p.push('keine eigene Concurrency-Gruppe');
  else if (/^pages$/i.test(group)) p.push('Concurrency-Gruppe «pages» (gehört zu GitHub Pages)');
  if (exp && group !== exp.group) p.push('Concurrency-Gruppe «' + group + '» statt «' + exp.group + '»');
  if (textOf(get(conc, 'cancel-in-progress')) !== 'false') p.push('cancel-in-progress muss false sein (Läufe warten, statt abzubrechen)');

  for (const s of plainScalars(root)) {
    if (/:(?: |$)/.test(s.raw) || / #/.test(s.raw)) {
      p.push('Zeile ' + s.line + ': Plain Scalar mit «: » oder « #» – in Anführungszeichen oder als Block-Scalar schreiben');
    }
  }

  if (!jobs || jobs.kind !== 'map' || !jobs.entries.length) p.push('keine Jobs');
  if (!steps.length) p.push('keine Schritte gefunden');
  const scripts = new Set();
  const commits = [];
  let checkouts = 0;
  for (const s of steps) {
    const label = 'Schritt «' + (s.name || s.uses || 'ohne Namen') + '» (Zeile ' + s.line + ')';
    if (/^actions\/checkout@/.test(s.uses)) {
      checkouts++;
      if (textOf(get(s.with, 'ref')) !== '${{ github.ref }}') p.push(label + ': checkout ohne ref: ${{ github.ref }}');
    }
    // python-version als Zeichenkette in Anführungszeichen: ohne liest YAML «3.10» als Zahl 3.1
    if (/^actions\/setup-python@/.test(s.uses)) {
      const pv = get(s.with, 'python-version');
      if (!pv || pv.kind !== 'scalar' || pv.style === 'plain' || !/^3\.\d+$/.test(pv.text)) {
        p.push(label + ': python-version nicht als Zeichenkette in Anführungszeichen (z. B. \'3.11\')');
      }
    }
    if (s.run && s.run.kind === 'scalar') {
      if (s.run.style !== 'plain') p.push(label + ': run in Anführungszeichen – als Block-Scalar (run: |) schreiben');
      else if (/^[[\]{}*&!%@`,|>?'"-]/.test(s.run.raw)) p.push(label + ': run beginnt mit einem YAML-Sonderzeichen – als Block-Scalar (run: |) schreiben');
    } else if (s.run && s.run.kind !== 'block') p.push(label + ': run ohne Befehl');
    if (/\bgit\b[^\n;&|]*\b(?:commit|push)\b/.test(s.body)) p.push(label + ': git commit/push direkt statt über scripts/commit_and_push.sh');
    invokedScripts(s.body).forEach((x) => scripts.add(x));
    commitCalls(s.body).forEach((c) => commits.push(Object.assign(c, { step: s, label })));
  }
  if (!checkouts) p.push('kein actions/checkout');

  const envLines = new Set(steps.flatMap((s) => s.envLines));
  const srcLines = src.split('\n');
  // Schlüssel-Sperre: im Check-Schritt darf ANTHROPIC_API_KEY nur in genau dieser env-Zeile stehen (Wahrheitswert)
  const isCheck = (s) => /\bai_briefing\.py\s+--check\b/.test(s.body);
  const isLockLine = (s, n) => !!s && isCheck(s) && s.envLines.includes(n) && KEY_LOCK_RE.test(srcLines[n - 1]);
  srcLines.forEach((l, idx) => {
    const n = idx + 1;
    if (/^\s*#/.test(l)) return;
    if (/\bsecrets\.\w/.test(l) && !envLines.has(n)) p.push('Zeile ' + n + ': Secret ausserhalb des env eines Schritts');
    if (l.includes('ANTHROPIC_API_KEY')) {
      const s = steps.find((x) => n >= x.line && n <= x.end);
      if (!s || (!/Claude/.test(s.name) && !isLockLine(s, n))) p.push('Zeile ' + n + ': ANTHROPIC_API_KEY ausserhalb des Claude-Schritts');
    }
  });

  // «push first, pay second»: erst den Versuch buchen und pushen, dann bezahlen
  const ci = steps.findIndex((s) => /Claude/.test(s.name));
  if (ci >= 0) {
    // ohne hinterlegten Schlüssel kein Versuch: der Check-Schritt bekommt den Wahrheitswert KI_KEY_SET
    const chk = steps.find(isCheck);
    if (!chk || !chk.envLines.some((n) => isLockLine(chk, n))) {
      p.push("Schlüssel-Sperre fehlt: Schritt mit ai_briefing.py --check ohne env «KI_KEY_SET: ${{ secrets.ANTHROPIC_API_KEY != '' }}»");
    }
    const ri = steps.findIndex((s) => /\bai_briefing\.py\s+--reserve\b/.test(s.body));
    const pushAi = steps.findIndex((s, i) => i > ri && commitCalls(s.body).some((c) => c.files.includes('data/ai_status.json')));
    if (ri < 0 || ri > ci) p.push('Claude-Schritt ohne Reserve-Schritt (--reserve) davor');
    else if (pushAi < 0 || pushAi > ci) p.push('push first, pay second: kein Commit/Push von data/ai_status.json zwischen Reserve- und Claude-Schritt');
    else if (steps[pushAi].coe === 'true') p.push('Commit vor dem Claude-Schritt mit continue-on-error: ein gescheiterter Push hielte den Aufruf nicht auf');
    if (!/\bsteps\.ai_reserve\.outcome == 'success'/.test(steps[ci].if)) p.push("Claude-Schritt nicht an steps.ai_reserve.outcome == 'success' gebunden");
    if (/\b(?:always|failure|cancelled)\(\)/.test(steps[ci].if)) p.push('Claude-Schritt mit always()/failure()/cancelled(): liefe auch nach einem gescheiterten Push');
  }

  if (!commits.length) p.push('kein Commit über scripts/commit_and_push.sh');
  const pyCode = [...scripts].filter((x) => x.endsWith('.py')).map((x) => repo.read(x)).filter((c) => c !== null);
  for (const c of commits) {
    if (!c.files.length) p.push(c.label + ': commit_and_push.sh ohne Dateien');
    for (const f of c.files) {
      if (!pyCode.some((code) => mentionsFile(code, f))) {
        p.push(c.label + ': ' + f + ' schreibt keines der aufgerufenen Skripte (' + ([...scripts].join(', ') || 'keine') + ')');
      }
    }
    if (exp && exp.commitIfNotCancelled && !/!\s*cancelled\(\)/.test(c.step.if)) {
      p.push(c.label + ': Commit-Schritt ohne if: ${{ !cancelled() }} (ein neuer TAF muss auch nach Exit 1 des Abrufs committet werden)');
    }
  }
  if (exp) exp.commits.filter((f) => !commits.some((c) => c.files.includes(f))).forEach((f) => p.push(f + ' fehlt im Commit-Schritt'));

  // Platzstation: darf den Kamera-Status nie stören (continue-on-error, kurzes Zeitlimit) und läuft vor dem ersten
  // Commit; data/station.json gehört nur in diesen ersten Commit
  if (exp && exp.station) {
    const si = steps.findIndex((s) => invokedScripts(s.body).includes('scripts/fetch_station.py'));
    if (si < 0) p.push('kein Schritt ruft scripts/fetch_station.py auf (Platzstation)');
    else {
      const st = steps[si];
      const lab = 'Schritt «' + (st.name || 'ohne Namen') + '» (Zeile ' + st.line + ')';
      if (st.coe !== 'true') p.push(lab + ': Platzstation ohne continue-on-error: true (darf den Kamera-Status nie stören)');
      if (!/^[12]$/.test(st.timeout)) p.push(lab + ': Platzstation ohne kurzes Zeitlimit (timeout-minutes 1 oder 2)');
      const first = commits.length ? steps.indexOf(commits[0].step) : -1;
      if (first >= 0 && first < si) p.push(lab + ': Platzstation erst nach dem ersten Commit');
    }
    const withStation = commits.filter((c) => c.files.includes('data/station.json'));
    if (withStation.length !== 1 || withStation[0] !== commits[0]) {
      p.push('data/station.json gehört genau in den ersten Commit (nicht in den Commit «AI briefing»)');
    }
  }
  for (const x of scripts) {
    const code = repo.read(x);
    if (code === null) p.push('Skript fehlt: ' + x);
    else if (code.includes('\r')) p.push(x + ': CR im Skript (läuft auf Linux)');
  }
  return p;
}

/* ── Die Workflows im Repo ── */

const FILES = fs.readdirSync(WF_DIR).filter((f) => /\.ya?ml$/.test(f)).sort();
const SRC = Object.fromEntries(FILES.map((f) => [f, fs.readFileSync(path.join(WF_DIR, f), 'utf8')]));

test('beide Workflows sind da (Kamera-Status, METAR/TAF)', () => {
  assert.ok(FILES.includes('update-cam-status.yml'), FILES.join(', '));
  assert.ok(FILES.includes('fetch-metar-taf.yml'), FILES.join(', '));
  for (const f of FILES) assert.ok(/^[a-z0-9-]+\.yml$/.test(f), 'Dateiname ' + f);
});

for (const f of FILES) {
  test(f + ': alle Regeln eingehalten', () => {
    assert.deepEqual(checkWorkflow(f, SRC[f], diskRepo), []);
  });
}

test('Leser erkennt die Struktur (Schritte, Skripte, Commit-Dateien) – die Prüfung läuft nicht ins Leere', () => {
  const cam = analyse(SRC['update-cam-status.yml']);
  assert.deepEqual(cam.errors, []);
  assert.deepEqual(cam.steps.map((s) => s.name || s.uses),
    ['actions/checkout@v5', 'actions/setup-python@v6', 'Install dependencies', 'Refresh cam status', 'DABS refresh (if due)',
      'Forecast refresh (if due)', 'AI briefing - due?', 'AI briefing - reserve attempt', 'Platzstation abrufen',
      'Commit status files if changed', 'AI briefing (Claude)', 'Commit AI briefing']);
  assert.equal(textOf(get(cam.steps[0].with, 'ref')), '${{ github.ref }}');
  assert.equal(cam.steps[9].run.kind, 'block');
  assert.deepEqual(commitCalls(cam.steps[9].body), [{ message: '"chore: update cam status [skip ci]"',
    files: ['data/cam-status.json', 'data/ai_status.json', 'data/dabs.json', 'data/open_meteo.json', 'data/station.json'] }]);
  assert.deepEqual(commitCalls(cam.steps[11].body), [{ message: '"chore: AI briefing [skip ci]"',
    files: ['data/ai_status.json', 'data/dabs.json', 'data/open_meteo.json'] }]);
  assert.deepEqual(cam.steps.flatMap((s) => invokedScripts(s.body)), ['scripts/update_cam_status.py', 'scripts/ai_briefing.py',
    'scripts/ai_briefing.py', 'scripts/ai_briefing.py', 'scripts/ai_briefing.py', 'scripts/fetch_station.py',
    'scripts/commit_and_push.sh', 'scripts/ai_briefing.py', 'scripts/commit_and_push.sh']);
  // DABS, Prognose, Check, Reserve und Platzstation dürfen den Kamera-Status nie stören; die beiden Commits und der
  // Status nicht weich
  assert.deepEqual(cam.steps.map((s) => s.coe), ['', '', '', '', 'true', 'true', 'true', 'true', 'true', '', 'true', '']);
  assert.deepEqual(cam.steps.map((s) => s.if), ['', '', '', '', '', '', '', "steps.ai_check.outputs.due == 'true'", '', '',
    "steps.ai_reserve.outcome == 'success'", "steps.ai_reserve.outcome == 'success'"]);
  // Zeitlimits: DABS und Prognose 2 min, Platzstation 1 min, Claude 15 min
  assert.deepEqual(cam.steps.map((s) => s.timeout), ['', '', '', '', '2', '2', '', '', '1', '', '15', '']);
  // Schlüssel-Sperre: env nur im Check-Schritt (Wahrheitswert) und im Claude-Schritt (Schlüssel)
  assert.deepEqual(cam.steps.map((s) => s.envLines.map((n) => SRC['update-cam-status.yml'].split('\n')[n - 1].trim())).filter((e) => e.length),
    [["KI_KEY_SET: ${{ secrets.ANTHROPIC_API_KEY != '' }}"], ['ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}']]);
  assert.equal(cam.steps[6].name, 'AI briefing - due?');
  assert.deepEqual(cam.steps[6].envLines.length, 1);

  const metar = analyse(SRC['fetch-metar-taf.yml']);
  assert.deepEqual(metar.errors, []);
  assert.deepEqual(metar.steps.map((s) => s.name), ['Repository auschecken', 'METAR und TAF Basel holen', 'Commit und Push']);
  assert.equal(metar.steps[2].if, '${{ !cancelled() }}');
  assert.deepEqual(commitCalls(metar.steps[2].body),
    [{ message: '"METAR/TAF LFSB $(date -u \'+%Y-%m-%d %H:%M\') UTC"', files: ['data/metar_taf.json'] }]);
  assert.deepEqual(metar.steps.flatMap((s) => invokedScripts(s.body)), ['scripts/fetch_metar_taf.py', 'scripts/commit_and_push.sh']);
  assert.equal(textOf(get(get(metar.root, 'concurrency'), 'group')), 'metar-taf');
});

test('Repo-Dateien: CNAME genau «edtr.strowa.ch», .gitattributes hält alles auf LF und PNG binär', () => {
  // GitHub Pages liest die eigene Domain aus CNAME: eine Zeile, LF am Schluss, sonst nichts
  assert.equal(fs.readFileSync(path.join(ROOT, 'CNAME'), 'utf8'), 'edtr.strowa.ch\n');
  const ga = fs.readFileSync(path.join(ROOT, '.gitattributes'), 'utf8');
  assert.ok(!ga.includes('\r'), '.gitattributes mit CR');
  const rules = ga.split('\n').filter((l) => l.trim() && !l.startsWith('#')).map((l) => l.trim().split(/\s+/));
  const attrs = (pat) => (rules.find((r) => r[0] === pat) || []).slice(1);
  assert.deepEqual(attrs('*'), ['text=auto', 'eol=lf']);
  ['*.sh', '*.py', '*.yml', '*.json', '*.js', '*.html', 'CNAME'].forEach((pat) => assert.deepEqual(attrs(pat), ['text', 'eol=lf'], pat));
  assert.deepEqual(attrs('*.png'), ['binary']);
  // keine Regel, die irgendwo CRLF verlangt
  assert.ok(!/eol=crlf/.test(ga));
});

test('scripts/fetch_metar_taf.py: ICAO LFSB, Adressen mit LFSB, Zieldatei data/metar_taf.json', () => {
  const py = fs.readFileSync(path.join(ROOT, 'scripts', 'fetch_metar_taf.py'), 'utf8');
  assert.equal((py.match(/^ICAO = "([A-Z]{4})"$/m) || [])[1], 'LFSB');
  ['API_METAR = "https://aviationweather.gov/api/data/metar?ids=LFSB&format=json"',
    'API_TAF = "https://aviationweather.gov/api/data/taf?ids=LFSB&format=json"',
    'TGFTP_METAR = "https://tgftp.nws.noaa.gov/data/observations/metar/stations/LFSB.TXT"',
    'TGFTP_TAF = "https://tgftp.nws.noaa.gov/data/forecasts/taf/stations/LFSB.TXT"',
    'OUT = ROOT / "data" / "metar_taf.json"'].forEach((s) => assert.ok(py.includes('\n' + s + '\n'), 'fehlt: ' + s));
  // keine andere Station im Skript
  assert.deepEqual([...new Set(py.match(/\b(?:LF|LS|ED)[A-Z]{2}\b/g))].sort(), ['EDTR', 'LFSB'], 'Stationen im Skript');
});

test('scripts/commit_and_push.sh ist byte-gleich mit der Vorlage (HST_01 und LSZK-Webcams, 01.12.2026)', () => {
  const buf = fs.readFileSync(path.join(ROOT, 'scripts', 'commit_and_push.sh'));
  assert.equal(crypto.createHash('sha256').update(buf).digest('hex'), '06152cb0bcda1798c6c5d179d4ab0cb459592b7c3f1a299d6bc3ebed5bc36f11');
});

/* ── Etappe 2: der Status-Workflow mit KI-Briefing (volle Fassung der LSZK-Datei) ──
   Grundlage ist die Datei im Repo; die Mutationen zeigen im Speicher, dass jede Regel anschlägt. */
const CAM_WF = SRC['update-cam-status.yml'];
const CLAUDE_ENV = '        env:\n          ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}\n';
const ohneSkript = { read: (rel) => (rel === 'scripts/ai_briefing.py' ? null : diskRepo.read(rel)) };

function mutate(src, from, to) {
  assert.ok(src.includes(from), 'Mutationsstelle fehlt: ' + JSON.stringify(from));
  const out = src.replace(from, to);
  assert.notEqual(out, src);
  return out;
}

function expectProblems(problems, patterns, label) {
  for (const re of patterns) {
    assert.ok(problems.some((x) => re.test(x)), label + ': erwartet ' + re + ', gemeldet: ' + JSON.stringify(problems));
  }
}

// Benannte Abweichungen der Befehle von der LSZK-Datei (seit 02.12.2026), je genau einmal im Workflow ohne Kommentare:
// Schritt «Platzstation abrufen» (samt Leerzeile danach), data/station.json am Ende des ersten Commits, Schlüssel-Sperre
// im Check-Schritt. Ohne diese drei Stellen sind die Befehle byte-gleich mit der LSZK-Datei.
const LSZK_SHA = '21c89d0a90ddf8bdc26b7fcabac0ad56389d4317756ddf082e3c1cb8c5f53530';
const ABWEICHUNGEN = [
  ['Schritt «Platzstation abrufen»',
    '      - name: Platzstation abrufen\n        continue-on-error: true\n        timeout-minutes: 1\n        run: python scripts/fetch_station.py\n\n'],
  ['data/station.json im ersten Commit', ' data/open_meteo.json data/station.json\n', ' data/open_meteo.json\n'],
  ['Schlüssel-Sperre im Check-Schritt', "        env:\n          KI_KEY_SET: ${{ secrets.ANTHROPIC_API_KEY != '' }}\n"]
];
const codeOf = (s) => s.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
// Befehle ohne die benannten Abweichungen; wirft, wenn eine fehlt oder nicht genau einmal vorkommt
function ohneAbweichungen(src) {
  let rest = codeOf(src);
  for (const [label, s, by] of ABWEICHUNGEN) {
    assert.equal(rest.split(s).length - 1, 1, label + ': nicht genau einmal');
    rest = rest.replace(s, by || '');
  }
  return rest;
}
const shaOf = (s) => crypto.createHash('sha256').update(s).digest('hex');

test('Etappe 2: volle Fassung mit Claude-Schritt; Secret nur dort; Befehle wie in der LSZK-Datei bis auf drei benannte Stellen', () => {
  const a = analyse(CAM_WF);
  assert.equal(a.steps.length, 12);
  assert.deepEqual(a.steps.filter((s) => s.envLines.length).map((s) => s.name), ['AI briefing - due?', 'AI briefing (Claude)']);
  assert.deepEqual(a.steps.flatMap((s) => commitCalls(s.body).map((c) => c.files.length)), [5, 3]);
  // ohne das Skript meldet die Prüfung, dass es fehlt
  expectProblems(checkWorkflow('update-cam-status.yml', CAM_WF, ohneSkript), [/Skript fehlt: scripts\/ai_briefing\.py/], 'ohne ai_briefing.py');
  // (data/station.json nennt auch ai_briefing.py, das die Datei liest: die Heuristik «ein Skript nennt die Datei» schlägt
  // darum hier nicht an, die Regel «Skript fehlt» schon)
  const ohneStation = { read: (rel) => (rel === 'scripts/fetch_station.py' ? null : diskRepo.read(rel)) };
  expectProblems(checkWorkflow('update-cam-status.yml', CAM_WF, ohneStation), [/Skript fehlt: scripts\/fetch_station\.py/], 'ohne fetch_station.py');
  // Kommentare: Prognose ohne Thermik, Slots 07:30/11:00/14:30
  const kommentare = CAM_WF.split('\n').filter((l) => /^\s*#/.test(l));
  assert.ok(kommentare.some((l) => l.includes('3x täglich: 07:30, frühestens Sonnenaufgang + 20 min, 11:00 und 14:30 Lokalzeit')));
  assert.ok(!/Thermik|thermik/.test(CAM_WF));
  // SHA-256 der Zeilen ohne Kommentar der LSZK-Datei (Repo LSZK-Webcams, HEAD vom 01.12.2026), nach dem Herausrechnen
  // der drei benannten Abweichungen
  assert.notEqual(shaOf(codeOf(CAM_WF)), LSZK_SHA, 'die Abweichungen stehen im Workflow');
  assert.equal(shaOf(ohneAbweichungen(CAM_WF)), LSZK_SHA, 'Befehle wie in der LSZK-Datei bis auf die benannten Abweichungen');
});

test('Mutationen Abweichungen von der LSZK-Datei: jede weitere Änderung der Befehle und jede fehlende Abweichung fällt auf', () => {
  const probes = [
    ['zusätzliche env-Zeile im Check-Schritt', "          KI_KEY_SET: ${{ secrets.ANTHROPIC_API_KEY != '' }}\n",
      "          KI_KEY_SET: ${{ secrets.ANTHROPIC_API_KEY != '' }}\n          X: y\n"],
    ['Zeitlimit der Platzstation 2 statt 1', '        timeout-minutes: 1\n', '        timeout-minutes: 2\n'],
    ['zweite Datei hinter data/station.json', ' data/station.json\n', ' data/station.json data/x.json\n'],
    ['Reserve-Schritt geändert', 'python scripts/ai_briefing.py --reserve', 'python3 scripts/ai_briefing.py --reserve']
  ];
  for (const [label, from, to] of probes) {
    const m = mutate(CAM_WF, from, to);
    let sha = null;
    try { sha = shaOf(ohneAbweichungen(m)); } catch (e) { sha = 'Abweichung nicht gefunden'; }
    assert.notEqual(sha, LSZK_SHA, label);
  }
  // eine Abweichung fehlt: das Herausrechnen scheitert
  assert.throws(() => ohneAbweichungen(mutate(CAM_WF, "        env:\n          KI_KEY_SET: ${{ secrets.ANTHROPIC_API_KEY != '' }}\n", '')));
  assert.throws(() => ohneAbweichungen(mutate(CAM_WF, ' data/station.json\n', '\n')));
});

test('Mutationen Secret: an falscher Stelle schlägt die Regel an', () => {
  const ohneStepEnv = mutate(CAM_WF, CLAUDE_ENV, '');
  const cases = [
    ['Secret auf Job-Ebene', mutate(ohneStepEnv, '    runs-on: ubuntu-latest\n',
      '    runs-on: ubuntu-latest\n    env:\n      ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}\n'),
    [/ANTHROPIC_API_KEY ausserhalb des Claude-Schritts/, /Secret ausserhalb des env eines Schritts/]],
    ['Secret auf Workflow-Ebene', mutate(ohneStepEnv, 'permissions:\n',
      'env:\n  ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}\n\npermissions:\n'),
    [/ANTHROPIC_API_KEY ausserhalb des Claude-Schritts/, /Secret ausserhalb des env eines Schritts/]],
    ['Secret im Schritt «AI briefing - due?»', mutate(ohneStepEnv, '        id: ai_check\n', '        id: ai_check\n' + CLAUDE_ENV),
      [/ANTHROPIC_API_KEY ausserhalb des Claude-Schritts/]],
    ['Secret direkt im run des Claude-Schritts', mutate(CAM_WF, '          python scripts/ai_briefing.py\n',
      '          python scripts/ai_briefing.py --key ${{ secrets.ANTHROPIC_API_KEY }}\n'),
    [/Secret ausserhalb des env eines Schritts/]],
    ['Claude-Schritt umbenannt', mutate(CAM_WF, '      - name: AI briefing (Claude)\n', '      - name: AI briefing\n'),
      [/ANTHROPIC_API_KEY ausserhalb des Claude-Schritts/]]
  ];
  for (const [label, src, patterns] of cases) expectProblems(checkWorkflow('update-cam-status.yml', src, diskRepo), patterns, label);
});

test('Mutationen «push first, pay second»: Reihenfolge, Bedingung und Commit davor', () => {
  const claude = CAM_WF.slice(CAM_WF.indexOf('      - name: AI briefing (Claude)\n'), CAM_WF.indexOf('      - name: Commit AI briefing\n'));
  const commit1 = CAM_WF.slice(CAM_WF.indexOf('      - name: Commit status files if changed\n'), CAM_WF.indexOf('      - name: AI briefing (Claude)\n'));
  assert.ok(claude.length > 100 && commit1.length > 50);
  const cases = [
    ['Claude-Schritt vor dem ersten Commit', mutate(CAM_WF, commit1 + claude, claude + commit1),
      [/push first, pay second: kein Commit\/Push von data\/ai_status\.json zwischen Reserve- und Claude-Schritt/]],
    ['erster Commit ohne data/ai_status.json', mutate(CAM_WF, 'data/cam-status.json data/ai_status.json data/dabs.json',
      'data/cam-status.json data/dabs.json'), [/push first, pay second/]],
    ['Commit davor mit continue-on-error', mutate(CAM_WF, '      - name: Commit status files if changed\n',
      '      - name: Commit status files if changed\n        continue-on-error: true\n'), [/Commit vor dem Claude-Schritt mit continue-on-error/]],
    ['Claude-Schritt mit always()', mutate(CAM_WF, "      - name: AI briefing (Claude)\n        if: steps.ai_reserve.outcome == 'success'\n",
      "      - name: AI briefing (Claude)\n        if: always() && steps.ai_reserve.outcome == 'success'\n"), [/always\(\)\/failure\(\)\/cancelled\(\)/]],
    ['Claude-Schritt mit !cancelled()', mutate(CAM_WF, "      - name: AI briefing (Claude)\n        if: steps.ai_reserve.outcome == 'success'\n",
      "      - name: AI briefing (Claude)\n        if: ${{ !cancelled() && steps.ai_reserve.outcome == 'success' }}\n"), [/always\(\)\/failure\(\)\/cancelled\(\)/]],
    ['Claude-Schritt ohne Bedingung', mutate(CAM_WF, "      - name: AI briefing (Claude)\n        if: steps.ai_reserve.outcome == 'success'\n",
      '      - name: AI briefing (Claude)\n'), [/nicht an steps\.ai_reserve\.outcome == 'success' gebunden/]],
    ['Claude-Schritt am Check statt an der Reserve', mutate(CAM_WF, "      - name: AI briefing (Claude)\n        if: steps.ai_reserve.outcome == 'success'\n",
      "      - name: AI briefing (Claude)\n        if: steps.ai_check.outputs.due == 'true'\n"), [/nicht an steps\.ai_reserve\.outcome == 'success' gebunden/]],
    ['Reserve-Schritt fehlt', mutate(CAM_WF, '        run: python scripts/ai_briefing.py --reserve\n', '        run: python scripts/ai_briefing.py --check\n'),
      [/Claude-Schritt ohne Reserve-Schritt/]]
  ];
  for (const [label, src, patterns] of cases) expectProblems(checkWorkflow('update-cam-status.yml', src, diskRepo), patterns, label);
});

test('Mutationen Status-Workflow: jede Regel schlägt an', () => {
  const cam = CAM_WF;
  const commitLine = '          bash scripts/commit_and_push.sh "chore: update cam status [skip ci]" data/cam-status.json data/ai_status.json data/dabs.json data/open_meteo.json data/station.json\n';
  const commitBlock = '        run: |\n' + commitLine;
  const cases = [
    ['schedule ergänzt', mutate(cam, 'on:\n  workflow_dispatch:\n', "on:\n  workflow_dispatch:\n  schedule:\n    - cron: '*/5 * * * *'\n"),
      [/Auslöser \[workflow_dispatch, schedule\]/, /schedule\/cron im Workflow/]],
    ['push als Auslöser', mutate(cam, 'on:\n  workflow_dispatch:\n', 'on:\n  workflow_dispatch:\n  push:\n'), [/Auslöser/]],
    ['Auslöser als Liste mit push', mutate(cam, 'on:\n  workflow_dispatch:\n', 'on: [workflow_dispatch, push]\n'), [/Auslöser/]],
    ['checkout ohne ref', mutate(cam, '        with:\n          ref: ${{ github.ref }}\n', ''), [/checkout ohne ref/]],
    ['Gruppe pages', mutate(cam, '  group: cam-status\n', '  group: "pages"\n'), [/«pages»/, /statt «cam-status»/]],
    ['cancel-in-progress true', mutate(cam, 'cancel-in-progress: false', 'cancel-in-progress: true'), [/cancel-in-progress/]],
    ['ohne Workflow-Name', mutate(cam, 'name: Update cam status\n', ''), [/kein Workflow-Name/]],
    ['ohne Schreibrecht', mutate(cam, 'permissions:\n  contents: write\n', ''), [/permissions/]],
    ['CRLF', cam.replace(/\n/g, '\r\n'), [/CR im Text/]],
    ['Tabulator', mutate(cam, '    runs-on: ubuntu-latest\n', '\truns-on: ubuntu-latest\n'), [/Tabulator/]],
    ['Commit als Plain Scalar mit «: »', mutate(cam, commitBlock, '        run: ' + commitLine.trimStart()), [/Plain Scalar mit «: »/]],
    ['run mit « #»', mutate(cam, '        run: python scripts/update_cam_status.py\n', '        run: python scripts/update_cam_status.py #neu\n'),
      [/Plain Scalar mit «: » oder « #»/]],
    ['run in Anführungszeichen', mutate(cam, '        run: python scripts/update_cam_status.py\n',
      '        run: "python scripts/update_cam_status.py"\n'), [/run in Anführungszeichen/]],
    ['git push direkt', mutate(cam, commitBlock,
      '        run: |\n          git add data/cam-status.json\n          git commit -m status\n          git push\n'),
    [/git commit\/push direkt/, /data\/cam-status\.json fehlt im Commit-Schritt/, /push first, pay second/]],
    ['falsche Datei im Commit', mutate(cam, ' data/cam-status.json data/ai_status.json', ' data/cam_status.json data/ai_status.json'),
      [/data\/cam_status\.json schreibt keines der aufgerufenen Skripte/, /data\/cam-status\.json fehlt im Commit-Schritt/]],
    ['Datei des Briefings vertippt', mutate(cam, 'data/open_meteo.json data/station.json\n', 'data/open-meteo.json data/station.json\n'),
      [/data\/open-meteo\.json schreibt keines der aufgerufenen Skripte/]],
    ['Skriptname falsch', mutate(cam, 'python scripts/update_cam_status.py', 'python scripts/update_cam_stat.py'),
      [/Skript fehlt: scripts\/update_cam_stat\.py/]],
    ['Einrückung verrutscht', mutate(cam, '        run: python scripts/update_cam_status.py\n', '         run: python scripts/update_cam_status.py\n'),
      [/Einrückung passt nicht zur Struktur/]],
    ['python-version ohne Anführungszeichen', mutate(cam, "python-version: '3.11'", 'python-version: 3.11'), [/python-version nicht als Zeichenkette/]],
    ['python-version 3.10 als Zahl', mutate(cam, "python-version: '3.11'", 'python-version: 3.10'), [/python-version nicht als Zeichenkette/]],
    ['python-version fehlt', mutate(cam, "        with:\n          python-version: '3.11'\n", ''), [/python-version nicht als Zeichenkette/]]
  ];
  for (const [label, src, patterns] of cases) expectProblems(checkWorkflow('update-cam-status.yml', src, diskRepo), patterns, label);
});

test('Mutationen Schlüssel-Sperre: nur der Vergleich im Check-Schritt ist erlaubt, nie der Wert; ohne Sperre schlägt die Regel an', () => {
  const LOCK_ENV = "        env:\n          KI_KEY_SET: ${{ secrets.ANTHROPIC_API_KEY != '' }}\n";
  const LOCK_LINE = "          KI_KEY_SET: ${{ secrets.ANTHROPIC_API_KEY != '' }}\n";
  const DABS_RUN = '        run: python scripts/ai_briefing.py --dabs\n';
  const RESERVE_RUN = '        run: python scripts/ai_briefing.py --reserve\n';
  const ohneSperre = mutate(CAM_WF, LOCK_ENV, '');
  const cases = [
    ['Sperre fehlt', ohneSperre, [/Schlüssel-Sperre fehlt/]],
    ['Wert statt Vergleich', mutate(CAM_WF, LOCK_LINE, '          KI_KEY_SET: ${{ secrets.ANTHROPIC_API_KEY }}\n'),
      [/ANTHROPIC_API_KEY ausserhalb des Claude-Schritts/, /Schlüssel-Sperre fehlt/]],
    ['Vergleich mit dem Wert verknüpft', mutate(CAM_WF, LOCK_LINE,
      "          KI_KEY_SET: ${{ secrets.ANTHROPIC_API_KEY != '' && secrets.ANTHROPIC_API_KEY }}\n"),
    [/ANTHROPIC_API_KEY ausserhalb des Claude-Schritts/, /Schlüssel-Sperre fehlt/]],
    ['anderer Vergleich', mutate(CAM_WF, LOCK_LINE, "          KI_KEY_SET: ${{ secrets.ANTHROPIC_API_KEY == 'sk' }}\n"),
      [/ANTHROPIC_API_KEY ausserhalb des Claude-Schritts/, /Schlüssel-Sperre fehlt/]],
    ['Vergleich unter anderem Namen', mutate(CAM_WF, LOCK_LINE, "          KEY: ${{ secrets.ANTHROPIC_API_KEY != '' }}\n"),
      [/ANTHROPIC_API_KEY ausserhalb des Claude-Schritts/, /Schlüssel-Sperre fehlt/]],
    ['Vergleich im DABS-Schritt', mutate(ohneSperre, DABS_RUN, LOCK_ENV + DABS_RUN),
      [/ANTHROPIC_API_KEY ausserhalb des Claude-Schritts/, /Schlüssel-Sperre fehlt/]],
    ['Vergleich im Reserve-Schritt', mutate(ohneSperre, RESERVE_RUN, LOCK_ENV + RESERVE_RUN),
      [/ANTHROPIC_API_KEY ausserhalb des Claude-Schritts/, /Schlüssel-Sperre fehlt/]],
    ['Vergleich im run des Check-Schritts', mutate(ohneSperre, '        run: python scripts/ai_briefing.py --check',
      "        run: KI_KEY_SET=${{ secrets.ANTHROPIC_API_KEY != '' }} python scripts/ai_briefing.py --check"),
    [/Secret ausserhalb des env eines Schritts/, /ANTHROPIC_API_KEY ausserhalb des Claude-Schritts/]],
    ['Sperre als Job-env', mutate(ohneSperre, '    runs-on: ubuntu-latest\n',
      "    runs-on: ubuntu-latest\n    env:\n      KI_KEY_SET: ${{ secrets.ANTHROPIC_API_KEY != '' }}\n"),
    [/Secret ausserhalb des env eines Schritts/, /ANTHROPIC_API_KEY ausserhalb des Claude-Schritts/, /Schlüssel-Sperre fehlt/]]
  ];
  for (const [label, src, patterns] of cases) expectProblems(checkWorkflow('update-cam-status.yml', src, diskRepo), patterns, label);
  // die Datei im Repo: keine Meldung; ausserhalb der Kommentare genau zwei Zeilen mit dem Namen (Sperre und Claude-Schritt)
  assert.deepEqual(checkWorkflow('update-cam-status.yml', CAM_WF, diskRepo), []);
  assert.deepEqual(CAM_WF.split('\n').filter((l) => !/^\s*#/.test(l) && l.includes('ANTHROPIC_API_KEY')).map((l) => l.trim()),
    ["KI_KEY_SET: ${{ secrets.ANTHROPIC_API_KEY != '' }}", 'ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}']);
});

test('Mutationen Platzstation: continue-on-error, Zeitlimit, vor dem ersten Commit, data/station.json nur dort', () => {
  const STEP = '      - name: Platzstation abrufen\n        continue-on-error: true\n        timeout-minutes: 1\n        run: python scripts/fetch_station.py\n\n';
  const COMMIT1 = CAM_WF.slice(CAM_WF.indexOf('      - name: Commit status files if changed\n'), CAM_WF.indexOf('      - name: AI briefing (Claude)\n'));
  const AI_COMMIT = '"chore: AI briefing [skip ci]" data/ai_status.json data/dabs.json data/open_meteo.json\n';
  const AI_COMMIT_ST = AI_COMMIT.replace('\n', ' data/station.json\n');
  assert.ok(COMMIT1.length > 50 && CAM_WF.includes(STEP) && CAM_WF.includes(AI_COMMIT));
  const cases = [
    ['ohne continue-on-error', mutate(CAM_WF, STEP, STEP.replace('        continue-on-error: true\n', '')),
      [/Platzstation ohne continue-on-error/]],
    ['continue-on-error false', mutate(CAM_WF, STEP, STEP.replace('continue-on-error: true', 'continue-on-error: false')),
      [/Platzstation ohne continue-on-error/]],
    ['ohne Zeitlimit', mutate(CAM_WF, STEP, STEP.replace('        timeout-minutes: 1\n', '')), [/Platzstation ohne kurzes Zeitlimit/]],
    ['Zeitlimit 30 min', mutate(CAM_WF, STEP, STEP.replace('timeout-minutes: 1', 'timeout-minutes: 30')), [/Platzstation ohne kurzes Zeitlimit/]],
    ['nach dem ersten Commit', mutate(CAM_WF, STEP + COMMIT1, COMMIT1 + STEP), [/Platzstation erst nach dem ersten Commit/]],
    ['Schritt fehlt', mutate(CAM_WF, STEP, ''), [/kein Schritt ruft scripts\/fetch_station\.py auf/]],
    ['data/station.json fehlt im ersten Commit', mutate(CAM_WF, ' data/station.json\n', '\n'),
      [/data\/station\.json fehlt im Commit-Schritt/, /data\/station\.json gehört genau in den ersten Commit/]],
    ['data/station.json auch im Commit «AI briefing»', mutate(CAM_WF, AI_COMMIT, AI_COMMIT_ST),
      [/data\/station\.json gehört genau in den ersten Commit/]],
    ['data/station.json nur im Commit «AI briefing»', mutate(mutate(CAM_WF, ' data/station.json\n', '\n'), AI_COMMIT, AI_COMMIT_ST),
      [/data\/station\.json gehört genau in den ersten Commit/]],
    ['Skriptname vertippt', mutate(CAM_WF, 'python scripts/fetch_station.py', 'python scripts/fetch_stations.py'),
      [/Skript fehlt: scripts\/fetch_stations\.py/, /kein Schritt ruft scripts\/fetch_station\.py auf/]]
  ];
  for (const [label, src, patterns] of cases) expectProblems(checkWorkflow('update-cam-status.yml', src, diskRepo), patterns, label);
});

test('Mutationen METAR/TAF-Workflow: Commit nach Exit 1, Gruppe, Datei', () => {
  const m = SRC['fetch-metar-taf.yml'];
  const cases = [
    ['Commit-Schritt ohne !cancelled()', mutate(m, '        if: ${{ !cancelled() }}\n', ''), [/ohne if: \$\{\{ !cancelled\(\) \}\}/]],
    ['Gruppe des Status-Jobs', mutate(m, '  group: metar-taf\n', '  group: cam-status\n'), [/«cam-status» statt «metar-taf»/]],
    ['Datei mit Bindestrich', mutate(m, 'data/metar_taf.json\n', 'data/metar-taf.json\n'),
      [/data\/metar-taf\.json schreibt keines der aufgerufenen Skripte/, /data\/metar_taf\.json fehlt im Commit-Schritt/]],
    ['Checkout-ref auf main fest', mutate(m, 'ref: ${{ github.ref }}', 'ref: main'), [/checkout ohne ref/]]
  ];
  for (const [label, src, patterns] of cases) expectProblems(checkWorkflow('fetch-metar-taf.yml', src, diskRepo), patterns, label);
});
