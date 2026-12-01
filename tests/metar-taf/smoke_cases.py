# Rauchtest für scripts/fetch_metar_taf.py (Repo EDTR) in Pyodide, ohne Netz: http_get und utcnow werden ersetzt,
# für den Lauf als Skript (__main__) stattdessen urllib.request.urlopen. Läuft über smoke.html. Stand 01.12.2026.
# Fixtures (fixtures/): echte Antworten vom 01.12.2026, 19:27 UTC – api_metar.json und api_taf.json (aviationweather.gov),
# tgftp_metar.txt und tgftp_taf.txt (tgftp.nws.noaa.gov, der TAF mehrzeilig) – sowie expected_api.json: die Datei, die
# das Skript aus den beiden API-Antworten schreiben muss (gleich dem Erstinhalt von data/metar_taf.json).
# Fälle: Testgerüst (eine ersetzte Datei ist nach dem Löschen wirklich weg, Pyodide 0.25.1); API ok; API leer/kaputt/tot
# -> tgftp; beide Quellen tot -> alter Eintrag bleibt, Exit 1; ältere Meldung verdrängt keine neuere; mehrzeiliger TAF;
# Monatswechsel im TAF-Zeitraum; Gültigkeit nicht bestimmbar; bestehender API-Eintrag gleicher Ausgabezeit bleibt;
# unlesbare bestehende Datei; dazu Zeiten in der Zukunft, dekodierte Felder, Lauf als Skript (User-Agent, Exit-Code).
# Erwartet: «ALLE OK (52)».
import contextlib
import importlib.util
import io
import json
import os
import runpy
import traceback
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace as NS

SRC = Path("/repo/scripts/fetch_metar_taf.py")
OUT = Path("/repo/data/metar_taf.json")
FIX = Path("/fix")
spec = importlib.util.spec_from_file_location("fetch_metar_taf", SRC)
M = importlib.util.module_from_spec(spec)
spec.loader.exec_module(M)

API_METAR = (FIX / "api_metar.json").read_text(encoding="utf-8")
API_TAF = (FIX / "api_taf.json").read_text(encoding="utf-8")
TG_METAR = (FIX / "tgftp_metar.txt").read_text(encoding="utf-8")
TG_TAF = (FIX / "tgftp_taf.txt").read_text(encoding="utf-8")
EXPECTED = (FIX / "expected_api.json").read_bytes()
EXP = json.loads(EXPECTED)
UTC = timezone.utc
NOW = datetime(2026, 12, 1, 19, 30, tzinfo=UTC)  # kurz nach dem Abruf der Fixtures
UA = "EDTR-Webcams-Dashboard/1.0 (+https://edtr.strowa.ch/)"
API = {M.API_METAR: API_METAR, M.API_TAF: API_TAF}
TG = {M.TGFTP_METAR: TG_METAR, M.TGFTP_TAF: TG_TAF}
API_EMPTY = {M.API_METAR: "[]", M.API_TAF: "[]"}
TG_METAR_ENTRY = {"rawOb": "LFSB 011900Z AUTO 25002KT 6000 OVC024 05/04 Q1029 TEMPO 4000 BR BKN012",
                  "obs_utc": "2026-12-01T19:00:00+00:00", "source": "tgftp.nws.noaa.gov"}
TG_TAF_ENTRY = dict(EXP["taf"], source="tgftp.nws.noaa.gov")
KEEP = object()
R = []
REPLACED = []
_replace = os.replace


def counting_replace(src, dst):
    """os.replace für die Fälle: zählt die Schreibvorgänge und löscht ein bestehendes Ziel vorher.

    Pyodide 0.25.1 (Emscripten-MEMFS) lässt beim Umbenennen auf eine bestehende Datei deren alten Knoten in der
    Namenstabelle stehen: Nach einem späteren unlink ist die alte Datei wieder da (is_file() wahr, alter Inhalt), und
    Fälle «ohne Datei» liefen mit einem Rest des vorigen Falls (Prüfung vom 01.12.2026). Das Skript selbst nutzt weiter
    os.replace; nur hier im Testgerüst wird das Ziel zuerst gelöscht."""
    REPLACED.append(str(dst))
    if os.path.lexists(dst):
        os.unlink(dst)
    return _replace(src, dst)


os.replace = counting_replace


def check(name, cond, info=""):
    R.append(("OK   " if cond else "FAIL ") + name + ("" if cond else " :: " + repr(info)[:900]))


def t(y, mo, d, h, mi=0):
    return datetime(y, mo, d, h, mi, tzinfo=UTC)


def epoch(dt):
    return int(dt.timestamp())


def merged(*plans):
    d = {}
    for p in plans:
        d.update(p)
    return d


def tg_text(stamp, *lines):
    return stamp.strftime("%Y/%m/%d %H:%M") + "\n" + "\n".join(lines) + "\n"


def tg_metar_at(dt):
    """tgftp-METAR zur Zeit dt (für Fälle, in denen nur der TAF interessiert)."""
    return tg_text(dt, "LFSB %sZ AUTO 00000KT 9999 NCD 01/M01 Q1030" % dt.strftime("%d%H%M"))


class Net:
    """Gestelltes Netz: URL -> Antworttext oder Ausnahme; nicht genannte Adressen sind tot."""

    def __init__(self, plan):
        self.plan, self.calls = plan, []

    def __call__(self, url):
        self.calls.append(url)
        v = self.plan.get(url, OSError("Netz tot: " + url))
        if isinstance(v, BaseException):
            raise v
        return v


def put(prev):
    """Bestehende Datei: None = keine, bytes/str = dieser Inhalt, KEEP = die vom letzten Lauf."""
    if prev is KEEP:
        return
    if OUT.is_file():
        OUT.unlink()
    assert not OUT.exists(), "Testgerüst: %s nach dem Löschen noch da (siehe counting_replace)" % OUT
    if prev is not None:
        OUT.parent.mkdir(parents=True, exist_ok=True)
        OUT.write_bytes(prev if isinstance(prev, bytes) else prev.encode("utf-8"))


def run(plan, prev=None, now=NOW):
    """Ein Lauf von main() mit gestelltem Netz und gestellter Uhr."""
    put(prev)
    net = Net(plan)
    M.http_get = net
    M.utcnow = lambda: now
    REPLACED.clear()
    o, e = io.StringIO(), io.StringIO()
    with contextlib.redirect_stdout(o), contextlib.redirect_stderr(e):
        try:
            rc = M.main()
        except BaseException as ex:  # noqa: BLE001
            rc = "EXC %s: %s | %s" % (type(ex).__name__, ex, traceback.format_exc()[-500:])
    raw = OUT.read_bytes() if OUT.is_file() else None
    try:
        js = json.loads(raw) if raw is not None else None
    except ValueError:
        js = "UNLESBAR"
    tmp = sorted(p.name for p in OUT.parent.iterdir() if p.name.endswith(".tmp"))
    return NS(rc=rc, raw=raw, js=js, calls=net.calls, out=o.getvalue(), err=e.getvalue(), writes=len(REPLACED), tmp=tmp)


def part(r, key):
    return r.js.get(key) if isinstance(r.js, dict) else None


def fall_konstanten():
    check("Adressen, User-Agent und Zieldatei wie vorgegeben",
          M.API_METAR == "https://aviationweather.gov/api/data/metar?ids=LFSB&format=json"
          and M.API_TAF == "https://aviationweather.gov/api/data/taf?ids=LFSB&format=json"
          and M.TGFTP_METAR == "https://tgftp.nws.noaa.gov/data/observations/metar/stations/LFSB.TXT"
          and M.TGFTP_TAF == "https://tgftp.nws.noaa.gov/data/forecasts/taf/stations/LFSB.TXT"
          and M.UA == UA and M.OUT == OUT, (M.API_METAR, M.API_TAF, M.TGFTP_METAR, M.TGFTP_TAF, M.UA, M.OUT))


def fall_geruest():
    """Das Testgerüst selbst: Eine über os.replace ersetzte Datei ist nach put(None) wirklich weg (Pyodide 0.25.1)."""
    run(merged(API, TG), prev=b"{}")          # ersetzt eine bestehende Datei über os.replace
    gone = True
    try:
        put(None)
    except AssertionError:
        gone = False
    check("Testgerüst: nach os.replace über eine bestehende Datei löscht put(None) sie wirklich",
          gone and not OUT.exists() and not OUT.is_file(), (gone, OUT.exists()))


def fall_api_ok():
    r = run(merged(API, TG))
    check("API ok: Exit 0, Datei byte-gleich mit expected_api.json", r.rc == 0 and r.raw == EXPECTED, (r.rc, r.raw, r.err))
    check("API ok: nur die zwei API-Abrufe, kein tgftp", r.calls == [M.API_METAR, M.API_TAF], r.calls)
    check("API ok: über Temp-Datei und replace geschrieben, keine Temp-Datei übrig", r.writes == 1 and r.tmp == [], (r.writes, r.tmp))
    r2 = run(merged(API, TG), prev=KEEP)
    check("API ok: zweiter Lauf ohne neue Meldung schreibt nicht", r2.rc == 0 and r2.raw == EXPECTED and r2.writes == 0
          and "unchanged" in r2.out, (r2.writes, r2.out, r2.err))
    taf3 = json.loads(API_TAF)
    for k in ("validTimeFrom", "validTimeTo"):
        taf3[0].pop(k)
    r = run(merged({M.API_METAR: API_METAR, M.API_TAF: json.dumps(taf3)}, TG))
    check("API-TAF ohne validTimeFrom/validTimeTo: Zeitraum aus der Gruppe 0118/0218", r.rc == 0 and r.raw == EXPECTED, (r.rc, r.js))


def fall_api_leer():
    for name, answer in (("leere Liste", "[]"), ("leerer Body (HTTP 204)", ""), ("HTML statt JSON", "<html>503</html>"),
                         ("JSON-Objekt statt Liste", '{"error": "x"}'), ("Abruffehler", OSError("HTTP Error 503"))):
        r = run(merged({M.API_METAR: answer, M.API_TAF: answer}, TG))
        check("API " + name + " -> tgftp: Rohtexte unverändert, keine dekodierten Felder, Zeiten aus dem Text",
              r.rc == 0 and part(r, "metar") == TG_METAR_ENTRY and part(r, "taf") == TG_TAF_ENTRY
              and r.calls == [M.API_METAR, M.TGFTP_METAR, M.API_TAF, M.TGFTP_TAF], (r.rc, r.js, r.calls, r.err))
    r = run(merged({M.API_METAR: "[]", M.API_TAF: API_TAF}, TG))
    check("nur der API-METAR fehlt: METAR aus tgftp, TAF aus der API",
          r.rc == 0 and part(r, "metar") == TG_METAR_ENTRY and part(r, "taf") == EXP["taf"]
          and r.calls == [M.API_METAR, M.TGFTP_METAR, M.API_TAF], (r.js, r.calls))


def fall_alles_tot():
    r = run({}, prev=EXPECTED)
    check("beide Quellen tot: Exit 1, Datei unverändert und nicht neu geschrieben",
          r.rc == 1 and r.raw == EXPECTED and r.writes == 0, (r.rc, r.writes, r.err))
    check("beide Quellen tot: alle vier Adressen versucht, Meldung im Fehlerkanal",
          r.calls == [M.API_METAR, M.TGFTP_METAR, M.API_TAF, M.TGFTP_TAF] and "no METAR from either source" in r.err, (r.calls, r.err))
    r = run({})
    check("beide Quellen tot, keine Datei: Exit 1, keine Datei angelegt", r.rc == 1 and r.raw is None, (r.rc, r.raw, r.out))
    taf2 = json.loads(API_TAF)
    taf2[0].update(issueTime="2026-12-01T20:00:00.000Z", validTimeFrom=epoch(t(2026, 12, 1, 20)),
                   rawTAF="TAF AMD LFSB 012000Z 0120/0218 31004KT 6000 OVC018")
    r = run({M.API_TAF: json.dumps(taf2)}, prev=EXPECTED, now=t(2026, 12, 1, 20, 30))
    check("METAR aus beiden Quellen tot, neuer TAF: Exit 1, alter METAR bleibt, neuer TAF wird geschrieben",
          r.rc == 1 and part(r, "metar") == EXP["metar"] and r.writes == 1
          and part(r, "taf") == {"rawTAF": "TAF AMD LFSB 012000Z 0120/0218 31004KT 6000 OVC018",
                                 "issue_utc": "2026-12-01T20:00:00+00:00", "valid_from_utc": "2026-12-01T20:00:00+00:00",
                                 "valid_to_utc": "2026-12-02T18:00:00+00:00", "source": "aviationweather.gov"}, (r.rc, r.js, r.err))
    r = run({M.API_METAR: API_METAR}, prev=EXPECTED)
    check("TAF aus beiden Quellen tot: Exit 0, alter TAF bleibt", r.rc == 0 and r.raw == EXPECTED and r.writes == 0, (r.rc, r.err))


def fall_aeltere():
    newer = json.loads(EXPECTED)
    newer["metar"] = {"rawOb": "METAR LFSB 011930Z AUTO 26003KT 5000 BR OVC020 05/04 Q1029",
                      "obs_utc": "2026-12-01T19:30:00+00:00", "source": "aviationweather.gov", "temp": 5, "dewp": 4}
    newer["taf"] = {"rawTAF": "TAF AMD LFSB 011930Z 0120/0218 31004KT 5000 BR OVC015",
                    "issue_utc": "2026-12-01T19:30:00+00:00", "source": "tgftp.nws.noaa.gov"}
    prev = (json.dumps(newer, ensure_ascii=False, indent=1) + "\n").encode("utf-8")
    later = t(2026, 12, 1, 19, 45)
    r = run(merged(API, TG), prev=prev, now=later)
    check("ältere API-Meldungen verdrängen die neueren Einträge nicht", r.rc == 0 and r.raw == prev and r.writes == 0, (r.rc, r.js, r.out))
    r = run(merged(API_EMPTY, TG), prev=prev, now=later)
    check("ältere tgftp-Meldungen verdrängen sie ebenso wenig", r.rc == 0 and r.raw == prev and r.writes == 0, (r.rc, r.js, r.out))
    r = run(merged(API_EMPTY, TG), prev=EXPECTED)
    check("gleiche Meldung aus tgftp ersetzt den API-Eintrag nicht (dekodierte Felder bleiben)",
          r.rc == 0 and r.raw == EXPECTED and r.writes == 0, (r.js, r.out))
    older = json.loads(EXPECTED)
    older["metar"].update(rawOb="METAR LFSB 011830Z AUTO 25002KT 6000 OVC024 05/04 Q1029", obs_utc="2026-12-01T18:30:00+00:00")
    older["taf"] = {"rawTAF": "TAF LFSB 011100Z 0112/0212 30005KT 9999 BKN030",
                    "issue_utc": "2026-12-01T11:00:00+00:00", "source": "aviationweather.gov"}
    r = run(merged(API, TG), prev=json.dumps(older))
    check("neuere Meldungen ersetzen ältere Einträge", r.rc == 0 and r.raw == EXPECTED, (r.rc, r.js, r.out))
    r = run(merged(API_EMPTY, TG), prev=json.dumps(older))
    check("neuere tgftp-Meldung ersetzt einen älteren API-Eintrag",
          r.rc == 0 and part(r, "metar") == TG_METAR_ENTRY and part(r, "taf") == TG_TAF_ENTRY, (r.rc, r.js))
    m0 = json.loads(API_METAR)[0]
    old_obs = dict(m0, obsTime=m0["obsTime"] - 1800, rawOb="METAR LFSB 011830Z AUTO 25002KT 6000 OVC024 05/04 Q1029")
    foreign = dict(m0, icaoId="LSZH", obsTime=m0["obsTime"] + 1200, rawOb="METAR LSZH 011920Z 24005KT 9999 FEW030 06/02 Q1028")
    r = run(merged({M.API_METAR: json.dumps([old_obs, m0, foreign]), M.API_TAF: API_TAF}, TG))
    check("mehrere API-METAR: der neueste von LFSB zählt, eine fremde Station nicht", r.rc == 0 and r.raw == EXPECTED, (r.rc, r.js))


def fall_zukunft():
    m0 = json.loads(API_METAR)[0]
    fut = dict(m0, obsTime=epoch(NOW + timedelta(hours=3)), rawOb="METAR LFSB 012230Z AUTO 25002KT 9999 OVC024 05/04 Q1029")
    r = run(merged({M.API_METAR: json.dumps([fut]), M.API_TAF: API_TAF}, TG))
    check("API-METAR mit Zeit in der Zukunft wird verworfen -> tgftp", r.rc == 0 and part(r, "metar") == TG_METAR_ENTRY, (r.js, r.err))
    bad = json.loads(EXPECTED)
    bad["metar"]["obs_utc"] = "2027-01-01T00:00:00+00:00"
    r = run(merged(API, TG), prev=json.dumps(bad))
    check("gespeicherter Eintrag mit Zeit in der Zukunft blockiert keine Meldung", r.rc == 0 and r.raw == EXPECTED, (r.rc, r.js))


def fall_dekodiert():
    m0 = json.loads(API_METAR)[0]
    m = dict(m0, obsTime=m0["obsTime"] + 1800, rawOb="METAR LFSB 011930Z VRB03G15KT 9999 -RA FEW040 06/03 Q1028",
             wdir="VRB", wspd=3, wgst=15, visib="6+", altim=1028, wxString="-RA", cover="FEW",
             clouds=[{"cover": "FEW", "base": 4000}], fltCat="VFR", temp=6, dewp=3)
    r = run(merged({M.API_METAR: json.dumps([m]), M.API_TAF: API_TAF}, TG))
    got = part(r, "metar") or {}
    check("dekodierte Felder wie geliefert (VRB, 6+, Böe, Wetter), keine weiteren API-Felder, feste Reihenfolge",
          list(got) == ["rawOb", "obs_utc", "source", "temp", "dewp", "wdir", "wspd", "wgst", "visib", "altim",
                        "wxString", "cover", "clouds", "fltCat"]
          and got["wdir"] == "VRB" and got["visib"] == "6+" and got["wgst"] == 15
          and got["obs_utc"] == "2026-12-01T19:30:00+00:00", got)
    m2 = dict(m, wgst=None, wxString=None, temp=float("nan"))
    r = run(merged({M.API_METAR: json.dumps([m2]), M.API_TAF: API_TAF}, TG))
    got = part(r, "metar") or {}
    check("null und NaN aus der API werden weggelassen, die Datei bleibt gültiges JSON",
          r.rc == 0 and got.get("rawOb") == m["rawOb"] and "wgst" not in got and "wxString" not in got and "temp" not in got
          and r.raw is not None and b"NaN" not in r.raw, (r.rc, got, r.raw))


def fall_mehrzeilig():
    r = run(merged(API_EMPTY, TG))
    raw = (part(r, "taf") or {}).get("rawTAF", "")
    check("mehrzeiliger TAF (echte tgftp-Datei): eine Zeile, einfache Leerzeichen, gleich dem API-Rohtext",
          raw == EXP["taf"]["rawTAF"] and "\n" not in raw and "  " not in raw, (raw, TG_TAF))
    text = "2026/12/01 18:40\r\nTAF\r\n      AMD LFSB 011830Z 0118/0218 VRB02KT 9999 SCT030   \r\n      BECMG 0120/0122 4000 BR\r\n\r\n"
    r = run(merged(API_EMPTY, {M.TGFTP_METAR: TG_METAR, M.TGFTP_TAF: text}))
    check("mehrzeiliger TAF mit CRLF, «TAF» allein auf der Zeile, AMD: zusammengefügt, gültig 01.12. 18 bis 02.12. 18 UTC",
          part(r, "taf") == {"rawTAF": "TAF AMD LFSB 011830Z 0118/0218 VRB02KT 9999 SCT030 BECMG 0120/0122 4000 BR",
                             "issue_utc": "2026-12-01T18:30:00+00:00", "valid_from_utc": "2026-12-01T18:00:00+00:00",
                             "valid_to_utc": "2026-12-02T18:00:00+00:00", "source": "tgftp.nws.noaa.gov"}, (r.js, r.err))


def taf_case(stamp, body):
    """Nur tgftp (API leer), METAR und TAF passend zur Dateizeit stamp, Uhr 10 min später."""
    return run(merged(API_EMPTY, {M.TGFTP_METAR: tg_metar_at(stamp), M.TGFTP_TAF: tg_text(stamp, body)}),
               now=stamp + timedelta(minutes=10))


def fall_monatswechsel():
    for name, stamp, body, (issue, vf, vt) in (
            ("Ausgabe 30.11., gültig ab 01.12.", t(2026, 11, 30, 23, 20), "TAF LFSB 302300Z 0100/0206 24005KT 9999 BKN030",
             ("2026-11-30T23:00:00+00:00", "2026-12-01T00:00:00+00:00", "2026-12-02T06:00:00+00:00")),
            ("Datei schon im Dezember, Ausgabe noch im November", t(2026, 12, 1, 0, 10),
             "TAF LFSB 302300Z 0100/0206 24005KT 9999 BKN030",
             ("2026-11-30T23:00:00+00:00", "2026-12-01T00:00:00+00:00", "2026-12-02T06:00:00+00:00")),
            ("Stunde 24 am Monatsende", t(2026, 11, 30, 17, 20), "TAF LFSB 301700Z 3018/0124 24005KT 9999 BKN030",
             ("2026-11-30T17:00:00+00:00", "2026-11-30T18:00:00+00:00", "2026-12-02T00:00:00+00:00")),
            ("Jahreswechsel", t(2026, 12, 31, 17, 20), "TAF LFSB 311700Z 3118/0124 24005KT 9999 BKN030",
             ("2026-12-31T17:00:00+00:00", "2026-12-31T18:00:00+00:00", "2027-01-02T00:00:00+00:00")),
            ("Februar mit 28 Tagen", t(2027, 2, 28, 17, 20), "TAF LFSB 281700Z 2818/0124 24005KT 9999 BKN030",
             ("2027-02-28T17:00:00+00:00", "2027-02-28T18:00:00+00:00", "2027-03-02T00:00:00+00:00"))):
        r = taf_case(stamp, body)
        check("Monatswechsel (" + name + "): " + vf[:13] + " bis " + vt[:13],
              r.rc == 0 and part(r, "taf") == {"rawTAF": body, "issue_utc": issue, "valid_from_utc": vf,
                                               "valid_to_utc": vt, "source": "tgftp.nws.noaa.gov"}, (r.rc, part(r, "taf"), r.err))
    # Ohne bestehende Datei (taf_case löscht sie; put prüft, dass sie wirklich weg ist): Ausgabezeit 01.12. 17:00Z wie in
    # den Fixtures. Dass eine tgftp-Kopie gleicher Ausgabezeit einen bestehenden API-Eintrag nicht ersetzt, prüft der Fall
    # danach (mit expected_api.json als bestehender Datei).
    for name, stamp, body in (
            ("31. im November", t(2026, 11, 30, 17, 20), "TAF LFSB 301700Z 3118/0124 24005KT 9999 BKN030"),
            ("Zeitraum über 30 h", t(2026, 12, 1, 17, 20), "TAF LFSB 011700Z 0118/0306 24005KT 9999 BKN030"),
            ("Ende vor Beginn", t(2026, 12, 1, 17, 20), "TAF LFSB 011700Z 0118/0116 24005KT 9999 BKN030"),
            ("ohne Gültigkeitsgruppe (NIL)", t(2026, 12, 1, 17, 20), "TAF LFSB 011700Z NIL")):
        r = taf_case(stamp, body)
        taf = part(r, "taf") or {}
        check("Gültigkeit nicht sicher bestimmbar (" + name + "): weggelassen, der TAF selbst bleibt",
              r.rc == 0 and list(taf) == ["rawTAF", "issue_utc", "source"] and taf["rawTAF"] == body, (r.rc, taf, r.err))
    # Bestehender API-Eintrag gleicher Ausgabezeit (expected_api.json: TAF 01.12. 17:00Z mit Gültigkeit aus der API): die
    # tgftp-Kopie ohne sichere Gültigkeit ersetzt ihn nicht; Gültigkeit und Quelle bleiben, die Datei bleibt unverändert
    r = run(merged(API_EMPTY, {M.TGFTP_METAR: TG_METAR, M.TGFTP_TAF: tg_text(t(2026, 12, 1, 17, 20), "TAF LFSB 011700Z NIL")}),
            prev=EXPECTED)
    check("bestehender API-Eintrag gleicher Ausgabezeit bleibt (tgftp-TAF ohne Gültigkeit ersetzt ihn nicht)",
          r.rc == 0 and r.raw == EXPECTED and r.writes == 0 and part(r, "taf") == EXP["taf"], (r.rc, part(r, "taf"), r.err))


def fall_unlesbar():
    for name, bad in (("ungültiges UTF-8", b"\xff\xfe\x00kaputt"),
                      ("Konfliktmarken", b"<<<<<<< HEAD\n{}\n=======\n[]\n>>>>>>> x\n"),
                      ("leer", b""), ("JSON-Liste", b"[1, 2]"), ("BOM vor gültigem Inhalt", b"\xef\xbb\xbf" + EXPECTED),
                      ("Einträge kaputt", b'{"metar": {"rawOb": 5}, "taf": "x"}'),
                      ("NaN im Eintrag", b'{"metar": {"rawOb": "METAR LFSB 011900Z", "obs_utc": "2026-12-01T19:00:00+00:00",'
                                         b' "source": "x", "temp": NaN}}')):
        r = run(merged(API, TG), prev=bad)
        check("unlesbare Datei (" + name + "): kein Absturz, neu aufgebaut wie expected_api.json",
              r.rc == 0 and r.raw == EXPECTED, (r.rc, r.raw, r.err))
    r = run(merged(API_EMPTY, TG), prev=b"kaputt")
    check("unlesbare Datei, nur tgftp erreichbar: neu aufgebaut aus tgftp",
          r.rc == 0 and part(r, "metar") == TG_METAR_ENTRY and part(r, "taf") == TG_TAF_ENTRY, (r.rc, r.js, r.err))
    r = run({}, prev=b"<<<<<<< HEAD\n")
    check("unlesbare Datei und beide Quellen tot: kein Absturz, Exit 1, Datei bleibt, wie sie ist",
          r.rc == 1 and r.raw == b"<<<<<<< HEAD\n" and r.writes == 0, (r.rc, r.raw, r.err))


class FakeResponse:
    def __init__(self, data):
        self.data = data

    def read(self):
        return self.data

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


def as_script(plan, prev=None):
    """Lauf wie im Workflow (python3 scripts/fetch_metar_taf.py): echtes http_get über ein gestelltes urlopen, echte Uhr."""
    put(prev)
    seen = []

    def fake_urlopen(req, timeout=None):
        seen.append((req.full_url, req.get_header("User-agent"), timeout))
        v = plan.get(req.full_url, OSError("Netz tot"))
        if isinstance(v, BaseException):
            raise v
        return FakeResponse(v.encode("utf-8"))

    orig = urllib.request.urlopen
    urllib.request.urlopen = fake_urlopen
    o, e = io.StringIO(), io.StringIO()
    try:
        with contextlib.redirect_stdout(o), contextlib.redirect_stderr(e):
            try:
                runpy.run_path(str(SRC), run_name="__main__")
                code = "kein SystemExit"
            except SystemExit as ex:
                code = ex.code
            except BaseException as ex:  # noqa: BLE001
                code = "EXC %s: %s" % (type(ex).__name__, ex)
    finally:
        urllib.request.urlopen = orig
    raw = OUT.read_bytes() if OUT.is_file() else None
    return NS(code=code, raw=raw, seen=seen, out=o.getvalue(), err=e.getvalue())


def fall_skript():
    r = as_script(merged(API, TG))
    check("als Skript: Exit 0, Datei wie expected_api.json", r.code == 0 and r.raw == EXPECTED, (r.code, r.out, r.err))
    check("als Skript: User-Agent " + UA + ", Zeitlimit 20 s",
          [s[0] for s in r.seen] == [M.API_METAR, M.API_TAF] and all(s[1] == UA and s[2] == 20 for s in r.seen), r.seen)
    r = as_script({}, prev=EXPECTED)
    check("als Skript, beide Quellen tot: Exit 1, Datei unverändert", r.code == 1 and r.raw == EXPECTED, (r.code, r.err))


for fall in (fall_konstanten, fall_geruest, fall_api_ok, fall_api_leer, fall_alles_tot, fall_aeltere, fall_zukunft,
             fall_dekodiert, fall_mehrzeilig, fall_monatswechsel, fall_unlesbar, fall_skript):
    try:
        fall()
    except Exception:  # noqa: BLE001
        R.append("FAIL " + fall.__name__ + " :: TEST-AUSNAHME " + traceback.format_exc()[-900:])
os.replace = _replace
json.dumps({"lines": R}, ensure_ascii=False)
