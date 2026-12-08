# Rauchtest für scripts/fetch_station.py (Repo EDTR) in Pyodide, ohne Netz: http_post und utcnow werden ersetzt, für den
# Lauf als Skript (__main__) und die Host-Prüfung stattdessen urllib.request.urlopen. Läuft über smoke.html. Stand 02.12.2026.
# Uhr je Fixture (fixtures/):
# - eco_list.json + eco_home.json: echte Antworten der Ecowitt-Freigabe, abgerufen am 01.12.2026 um 22:09:25Z (Uhr T1;
#   timespan 64 -> Meldung 22:08:21Z = «Today 23:08» MEZ). expected_station.json ist die Datei, die das Skript daraus bei
#   der Uhr T1 ohne bestehende Datei schreiben muss (von Hand und mit einem Node-Nachbau hergeleitet; dieselbe Datei
#   lesen die Seitentests als Vertragsfixture).
# - eco_home2.json: dieselbe Meldung, abgerufen um 22:09:37Z (Uhr T2; timespan 77 -> 22:08:20Z).
# - abgewandelt, keine echten Antworten: eco_list_errcode.json (errcode "-1"), eco_list_leer.json (leere Liste),
#   html_error.html (HTML-Fehlerseite). Alle weiteren Abwandlungen baut der Test aus den echten Antworten, mit eigener Uhr.
# Fälle: Testgerüst; echte Antworten (byte-gleich; gleiche Meldung zweimal ohne Schreiben); andere Einheit je Gruppe;
# errcode; leere und falsche Geräteliste (kein zweiter Abruf); HTML-Seite, leerer Body; Netzfehler; «Today 23:59» um 00:01;
# «Yesterday», Label 1 h daneben, Toleranz 2 min; timespan 5000/901/negativ/Text; fehlende Gruppen und Felder; Wert «--»,
# Wertebereiche, Prüfkette; 45-s-Dublettenschutz, ältere Meldung; 41 Meldungen -> 40, 5-min-Takt über 3 h, 185-min-Fenster
# (seit Paket 2, 08.12.2026; vorher 7 -> 6 und 35 min); problem setzen,
# halten, löschen; kaputte bestehende Datei; Sommerzeit 28.03. und 31.10.2027; Host-Prüfung; Lauf als __main__ (POST,
# User-Agent, Body, Exit 0); unerwartete Ausnahme (Exit 1); Stationsname, utc_offset; keine fremden Texte in Datei und Log;
# 5 Mutationsproben (Plan Abschnitt 7, 02.12.2026): Label-Prüfung, timespan-Grenze, Einheitenprüfung, errcode-Prüfung und
# Dublettenschutz je einzeln weg, jede muss einen Fall rot machen.
# Erwartet: «ALLE OK (200)».
import contextlib
import importlib.util
import io
import json
import os
import runpy
import tempfile
import traceback
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace as NS

SRC = Path("/repo/scripts/fetch_station.py")
OUT = Path("/repo/data/station.json")
FIX = Path("/fix")
spec = importlib.util.spec_from_file_location("fetch_station", SRC)
M = importlib.util.module_from_spec(spec)
spec.loader.exec_module(M)
REAL_POST = M.http_post

LIST = (FIX / "eco_list.json").read_text(encoding="utf-8")
HOME = (FIX / "eco_home.json").read_text(encoding="utf-8")
HOME2 = (FIX / "eco_home2.json").read_text(encoding="utf-8")
LIST_ERR = (FIX / "eco_list_errcode.json").read_text(encoding="utf-8")
LIST_LEER = (FIX / "eco_list_leer.json").read_text(encoding="utf-8")
HTML = (FIX / "html_error.html").read_text(encoding="utf-8")
EXPECTED = (FIX / "expected_station.json").read_bytes()
EXP = json.loads(EXPECTED)
S0 = EXP["samples"][0]
UTC = timezone.utc
T1 = datetime(2026, 12, 1, 22, 9, 25, tzinfo=UTC)   # Abruf von eco_home.json
T2 = datetime(2026, 12, 1, 22, 9, 37, tzinfo=UTC)   # Abruf von eco_home2.json
TS0 = datetime(2026, 12, 1, 22, 8, 21, tzinfo=UTC)  # Meldezeit in eco_home.json (T1 - 64 s)
URL_L = "https://www.ecowitt.net/index/get_device_list"
URL_H = "https://www.ecowitt.net/index/home"
UA = "EDTR-Webcams-Dashboard/1.0 (+https://edtr.strowa.ch/)"
DEV = "cEZqeUtMbklZQXg5YVdnNkRoMU9kUT09"
NAME = "Herten-Rheinfelden EDTR"
CALLS = [(URL_L, {"authorize": "CQRWVB"}), (URL_H, {"authorize": "CQRWVB", "device_id": DEV})]
DEGREE, FAHRENHEIT, NL = chr(0xB0), chr(0x2109), chr(10)   # Gradzeichen, Grad Fahrenheit, Zeilenende
USED = (("wind", ("windspeedmph", "winddir", "windgustmph")), ("temp", ("tempf", "drew_temp", "humidity")),
        ("pressure", ("baromabsin", "baromrelin")))
KEEP = object()
R = []
REPLACED = []
_replace = os.replace


def counting_replace(src, dst):
    """os.replace für die Fälle: zählt die Schreibvorgänge und löscht ein bestehendes Ziel vorher.

    Pyodide 0.25.1 (Emscripten-MEMFS) lässt beim Umbenennen auf eine bestehende Datei deren alten Knoten in der
    Namenstabelle stehen: Nach einem späteren unlink ist die alte Datei wieder da (is_file() wahr, alter Inhalt), und
    Fälle «ohne Datei» liefen mit einem Rest des vorigen Falls (gelöst im METAR-Test, 01.12.2026). Das Skript selbst
    nutzt weiter os.replace; nur hier im Testgerüst wird das Ziel zuerst gelöscht."""
    REPLACED.append(str(dst))
    if os.path.lexists(dst):
        os.unlink(dst)
    return _replace(src, dst)


os.replace = counting_replace


def check(name, cond, info=""):
    R.append(("OK   " if cond else "FAIL ") + name + ("" if cond else " :: " + repr(info)[:900]))


def utc(*a):
    return datetime(*a, tzinfo=UTC)


def station(samples, problem=None, name=NAME, offset="3600"):
    """Erwarteter Dateiinhalt als Objekt."""
    return {"schema_version": 1, "name": name, "source": "ecowitt.net share", "samples": samples,
            "utc_offset": offset, "problem": problem}


def sample(t, age, **over):
    """Erwarteter Eintrag: Werte der echten Antwort, Meldezeit t und Alter age, einzelne Felder über over."""
    s = dict(S0, t_utc=t.isoformat(), age_s=age)
    s.update(over)
    return s


def prob(code, since):
    return {"code": code, "since_utc": since.isoformat()}


def put(prev):
    """Bestehende Datei: None = keine, bytes/str/dict = dieser Inhalt, KEEP = die vom letzten Lauf."""
    if prev is KEEP:
        return
    if OUT.is_file():
        OUT.unlink()
    assert not OUT.exists(), "Testgerüst: %s nach dem Löschen noch da (siehe counting_replace)" % OUT
    if prev is not None:
        if isinstance(prev, dict):
            prev = json.dumps(prev, ensure_ascii=False, indent=1) + NL
        OUT.parent.mkdir(parents=True, exist_ok=True)
        OUT.write_bytes(prev if isinstance(prev, bytes) else prev.encode("utf-8"))


class Net:
    """Gestelltes Netz für http_post: URL -> Antworttext oder Ausnahme; nicht genannte Adressen sind tot."""

    def __init__(self, plan):
        self.plan, self.calls = plan, []

    def __call__(self, url, fields):
        self.calls.append((url, dict(fields)))
        v = self.plan.get(url, OSError("Netz tot"))
        if isinstance(v, BaseException):
            raise v
        return v


def run(home=HOME, lst=LIST, prev=None, now=T1):
    """Ein Lauf von main() mit gestelltem Netz und gestellter Uhr."""
    put(prev)
    net = Net({url: v for url, v in ((URL_L, lst), (URL_H, home)) if v is not None})
    M.http_post = net
    M.utcnow = lambda: now
    REPLACED.clear()
    o, e = io.StringIO(), io.StringIO()
    with contextlib.redirect_stdout(o), contextlib.redirect_stderr(e):
        try:
            rc = M.main()
        except BaseException as ex:  # noqa: BLE001
            rc = "EXC %s: %s | %s" % (type(ex).__name__, ex, traceback.format_exc()[-600:])
    raw = OUT.read_bytes() if OUT.is_file() else None
    try:
        js = json.loads(raw) if raw is not None else None
    except ValueError:
        js = "UNLESBAR"
    tmp = sorted(p.name for p in OUT.parent.iterdir() if p.name.endswith(".tmp")) if OUT.parent.is_dir() else []
    return NS(rc=rc, raw=raw, js=js, calls=net.calls, out=o.getvalue(), err=e.getvalue(), writes=len(REPLACED), tmp=tmp)


def home_with(*edits, base=None):
    """Abgewandelte Antwort von index/home (Grundlage: eco_home.json)."""
    d = json.loads(HOME if base is None else base)
    for edit in edits:
        edit(d)
    return json.dumps(d)


def list_with(edit):
    """Abgewandelte Geräteliste (Grundlage: eco_list.json)."""
    d = json.loads(LIST)
    edit(d)
    return json.dumps(d)


def ts(value):
    def edit(d):
        d["timespan"] = value
    return edit


def label(text, *groups):
    """Label aller verwendeten Felder der genannten Gruppen (ohne Angabe: aller drei Gruppen)."""
    def edit(d):
        for g, fields in USED:
            if not groups or g in groups:
                for f in fields:
                    d["data"][g]["data"][f]["time"] = text
    return edit


def setv(g, f, key, value):
    def edit(d):
        d["data"][g]["data"][f][key] = value
    return edit


def drop(*path):
    def edit(d):
        x = d
        for p in path[:-1]:
            x = x[p]
        del x[path[-1]]
    return edit


def top(key, value):
    def edit(d):
        d[key] = value
    return edit


def boom(*args, **kwargs):
    raise RuntimeError("GEHEIM aus der Antwort")


def fall_konstanten():
    check("Adressen, Freigabe-Code, User-Agent, Zeitlimit und Zieldatei wie vorgegeben",
          M.URL_LIST == URL_L and M.URL_HOME == URL_H and M.HOST == "www.ecowitt.net" and M.AUTHORIZE == "CQRWVB"
          and M.UA == UA and M.TIMEOUT == 10 and M.OUT == OUT,
          (M.URL_LIST, M.URL_HOME, M.HOST, M.AUTHORIZE, M.UA, M.TIMEOUT, M.OUT))


def fall_geruest():
    """Das Testgerüst selbst: Eine über os.replace ersetzte Datei ist nach put(None) wirklich weg (Pyodide 0.25.1)."""
    run(prev=b"{}")  # ersetzt eine bestehende Datei über os.replace
    gone = True
    try:
        put(None)
    except AssertionError:
        gone = False
    check("Testgerüst: nach os.replace über eine bestehende Datei löscht put(None) sie wirklich",
          gone and not OUT.exists() and not OUT.is_file(), (gone, OUT.exists()))


def fall_echt():
    r = run()
    check("echte Antworten, Uhr 22:09:25Z: Exit 0, Datei byte-gleich mit expected_station.json",
          r.rc == 0 and r.raw == EXPECTED, (r.rc, r.raw, r.out, r.err))
    check("echte Antworten: genau zwei POST, zuerst die Geräteliste, dann home mit device_id", r.calls == CALLS, r.calls)
    check("echte Antworten: über Temp-Datei und replace geschrieben, keine Temp-Datei übrig",
          r.writes == 1 and r.tmp == [], (r.writes, r.tmp))
    log = r.out + r.err
    check("Protokoll kurz und ohne Antwortinhalte (device_id, errmsg, Labels, Titel)",
          "written" in log and len(log) < 600 and all(x not in log for x in (DEV, "Operate", "Today", "Aussentemperatur")),
          log)
    r = run(home=HOME2, prev=KEEP, now=T2)
    check("gleiche Meldung zweimal (eco_home2.json um 22:09:37Z, 1 s früher hergeleitet): beide Abrufe, kein Schreiben",
          r.rc == 0 and r.raw == EXPECTED and r.writes == 0 and r.calls == CALLS and "unchanged" in r.out,
          (r.rc, r.writes, r.calls, r.out, r.err))
    r = run(home=HOME2, now=T2)
    check("eco_home2.json allein: Meldung 22:08:20Z, Alter 77 s",
          r.rc == 0 and r.js == station([sample(utc(2026, 12, 1, 22, 8, 20), 77)]), (r.rc, r.js, r.out))
    later = T1 + timedelta(minutes=5)
    r = run(prev=EXPECTED, now=later)
    check("dieselbe Antwort 5 min später (Label 23:08, hergeleitet 23:13 MEZ): kein neuer Eintrag, Problem time",
          r.rc == 0 and r.js == station([S0], prob("time", later)), (r.js, r.out))


def fall_einheit():
    for name, edits, samples in (
            ("Temperatur und Taupunkt in Fahrenheit",
             (setv("temp", "tempf", "unit", FAHRENHEIT), setv("temp", "drew_temp", "unit", FAHRENHEIT)),
             [sample(TS0, 64, temp_c=None, dew_c=None)]),
            ("Feuchte in g/m3", (setv("temp", "humidity", "unit", "g/m3"),), [sample(TS0, 64, hum_pct=None)]),
            ("Wind in m/s", (setv("wind", "windspeedmph", "unit", "m/s"),), []),
            ("Wind «kt» statt «knots»", (setv("wind", "windspeedmph", "unit", "kt"),), []),
            ("Wind-Einheit als Liste", (setv("wind", "windspeedmph", "unit", ["knots"]),), []),
            ("Wind ohne Einheit", (drop("data", "wind", "data", "windspeedmph", "unit"),), []),
            ("Böe in km/h", (setv("wind", "windgustmph", "unit", "km/h"),), [sample(TS0, 64, gust_kt=None)]),
            ("Richtung in rad", (setv("wind", "winddir", "unit", "rad"),),
             [sample(TS0, 64, dir_deg=None, dir10_deg=None)]),
            ("Druck in inHg",
             (setv("pressure", "baromabsin", "unit", "inHg"), setv("pressure", "baromrelin", "unit", "inHg")),
             [sample(TS0, 64, qfe_hpa=None, qnh_rel_hpa=None)])):
        r = run(home=home_with(*edits))
        check("andere Einheit (" + name + "): verworfen, nicht umgerechnet, Problem unit",
              r.rc == 0 and r.js == station(samples, prob("unit", T1)), (r.rc, r.js, r.out))
    for name, edits in (("Gradzeichen + C statt U+2103 bei Temperatur und Taupunkt",
                         (setv("temp", "tempf", "unit", DEGREE + "C"), setv("temp", "drew_temp", "unit", DEGREE + "C"))),
                        ("Gradzeichen statt U+00BA bei der Richtung", (setv("wind", "winddir", "unit", DEGREE),))):
        r = run(home=home_with(*edits))
        check("gleichwertige Einheit (" + name + "): angenommen, Datei wie expected_station.json",
              r.rc == 0 and r.raw == EXPECTED, (r.rc, r.js))


def fall_errcode():
    r = run(lst=LIST_ERR)
    check("Geräteliste mit errcode -1: Problem errcode, kein zweiter Abruf, keine Einträge",
          r.rc == 0 and r.js == station([], prob("errcode", T1), name=None, offset=None) and r.calls == CALLS[:1],
          (r.js, r.calls))
    r = run(lst=LIST_ERR, prev=EXPECTED)
    check("Geräteliste mit errcode -1, bestehende Datei: Einträge, Name und utc_offset bleiben",
          r.rc == 0 and r.js == station([S0], prob("errcode", T1)), (r.js, r.out))
    r = run(home=home_with(top("errcode", "1")))
    check("home mit errcode 1: Problem errcode, kein Eintrag",
          r.rc == 0 and r.js == station([], prob("errcode", T1), offset=None) and r.calls == CALLS, (r.js, r.calls))
    for name, value, code in (("als Zahl 0", 0, None), ("«0 »", "0 ", "errcode"), ("false", False, "errcode"),
                              ("null", None, "errcode")):
        r = run(lst=list_with(lambda d: d.update(errcode=value)))
        want = EXP if code is None else station([], prob(code, T1), name=None, offset=None)
        check("Geräteliste mit errcode " + name + ": " + ("gilt als Erfolg" if code is None else "Problem errcode"),
              r.rc == 0 and r.js == want, (r.js, r.calls))
    r = run(lst=list_with(lambda d: d.pop("errcode")))
    check("Geräteliste ohne errcode: Problem format, kein zweiter Abruf",
          r.rc == 0 and r.js == station([], prob("format", T1), name=None, offset=None) and r.calls == CALLS[:1],
          (r.js, r.calls))
    r = run(home=home_with(drop("errcode")))
    check("home ohne errcode: Problem format", r.rc == 0 and r.js == station([], prob("format", T1), offset=None), r.js)


def fall_liste():
    r = run(lst=LIST_LEER)
    check("leere Geräteliste: Problem no_device, kein zweiter Abruf",
          r.rc == 0 and r.js == station([], prob("no_device", T1), name=None, offset=None) and r.calls == CALLS[:1],
          (r.js, r.calls))
    for name, edit in (("ohne list", lambda d: d.pop("list")),
                       ("list als Text", lambda d: d.update(list="x")),
                       ("Gerät als Text", lambda d: d.update(list=["x"])),
                       ("Gerät ohne device_id", lambda d: d["list"][0].pop("device_id")),
                       ("device_id mit Sonderzeichen", lambda d: d["list"][0].update(device_id="ab<c")),
                       ("device_id als Zahl", lambda d: d["list"][0].update(device_id=203934)),
                       ("mit zwei Geräten", lambda d: d["list"].append(dict(d["list"][0], device_id="ZWEI", name="Zwei")))):
        r = run(lst=list_with(edit))
        check("Geräteliste " + name + ": Problem format, kein zweiter Abruf",
              r.rc == 0 and r.js == station([], prob("format", T1), name=None, offset=None) and r.calls == CALLS[:1],
              (r.js, r.calls))


def fall_html():
    for name, list_text, home_text in (("HTML-Fehlerseite", HTML, HTML), ("leerer Body", "", ""),
                                       ("JSON-Liste", "[]", "[]"), ("null", "null", "null"),
                                       ("abgeschnittenes JSON", LIST[:100], HOME[:100])):
        r = run(lst=list_text)
        check("Geräteliste " + name + ": Problem format, kein zweiter Abruf",
              r.rc == 0 and r.js == station([], prob("format", T1), name=None, offset=None) and r.calls == CALLS[:1],
              (r.js, r.calls))
        r = run(home=home_text)
        check("home " + name + ": Problem format, kein Eintrag",
              r.rc == 0 and r.js == station([], prob("format", T1), offset=None) and r.calls == CALLS, (r.js, r.calls))


def fall_http():
    r = run(lst=OSError("Netz tot"), prev=EXPECTED)
    check("Geräteliste nicht erreichbar: Problem http, Einträge, Name und utc_offset bleiben, kein zweiter Abruf",
          r.rc == 0 and r.js == station([S0], prob("http", T1)) and r.calls == CALLS[:1], (r.js, r.calls))
    r = run(home=urllib.error.HTTPError(URL_H, 503, "Service Unavailable", {}, None))
    log = r.out + r.err
    check("home mit HTTP 503: Problem http, im Protokoll nur «HTTP 503» ohne Text der Antwort",
          r.rc == 0 and r.js == station([], prob("http", T1), offset=None) and "HTTP 503" in log
          and "Service" not in log, (r.js, log))


def fall_mitternacht():
    n = utc(2026, 12, 1, 23, 1, 0)  # 02.12.2026 00:01 MEZ
    r = run(home=home_with(ts(90), label("Today 23:59")), now=n)
    check("«Today 23:59» um 00:01 MEZ, timespan 90 s: Eintrag 22:59:30Z",
          r.rc == 0 and r.js == station([sample(utc(2026, 12, 1, 22, 59, 30), 90)]), (r.js, r.out))
    r = run(home=home_with(ts(20), label("Today 23:59")), now=n)
    check("«Today 23:59» gegen hergeleitet 00:00:40 MEZ (100 s über Mitternacht): gilt, modulo 24 h",
          r.rc == 0 and r.js == station([sample(utc(2026, 12, 1, 23, 0, 40), 20)]), (r.js, r.out))
    r = run(home=home_with(ts(20), label("Today 23:57")), now=n)
    check("«Today 23:57» gegen hergeleitet 00:00:40 MEZ (220 s): kein Eintrag, Problem time",
          r.rc == 0 and r.js == station([], prob("time", n)), (r.js, r.out))


def fall_label():
    for text in ("Yesterday 23:08", "Today 22:08", "Today 00:08", "2026-12-01 23:08", "01.12. 23:08", "Today 23:08:21",
                 "today 23:08", "Today  23:08", " Today 23:08", "Today 23:08 ", "Today 23:08" + NL, "Today 24:08",
                 "Today 23:60", "", None):
        r = run(home=home_with(label(text)))
        check("Label %r in allen Gruppen: kein Eintrag, Problem time" % (text,),
              r.rc == 0 and r.js == station([], prob("time", T1)), (r.js, r.out))
    r = run(home=home_with(label("Yesterday 23:08", "temp")))
    check("nur die Temperatur-Gruppe mit «Yesterday»: Eintrag ohne Temperatur, Taupunkt und Feuchte, Problem time",
          r.rc == 0 and r.js == station([sample(TS0, 64, temp_c=None, dew_c=None, hum_pct=None)], prob("time", T1)),
          r.js)
    r = run(home=home_with(label("Today 22:08", "pressure")))
    check("nur die Druck-Gruppe 1 h daneben: Eintrag ohne Druck, Problem time",
          r.rc == 0 and r.js == station([sample(TS0, 64, qfe_hpa=None, qnh_rel_hpa=None)], prob("time", T1)), r.js)
    r = run(home=home_with(setv("wind", "windgustmph", "time", "Today 23:07")))
    check("Böe mit anderem Label als Stärke und Richtung: ganze Wind-Gruppe verworfen, kein Eintrag",
          r.rc == 0 and r.js == station([], prob("time", T1)), r.js)
    for name, now, ok in (("+120 s", utc(2026, 12, 1, 22, 11, 4), True), ("+121 s", utc(2026, 12, 1, 22, 11, 5), False),
                          ("-120 s", utc(2026, 12, 1, 22, 7, 4), True), ("-121 s", utc(2026, 12, 1, 22, 7, 3), False)):
        r = run(now=now)
        want = station([sample(now - timedelta(seconds=64), 64)]) if ok else station([], prob("time", now))
        check("Label 23:08, hergeleitete Zeit " + name + " daneben: " + ("Eintrag" if ok else "kein Eintrag, Problem time"),
              r.rc == 0 and r.js == want, (r.js, r.out))


def fall_timespan():
    # zu jedem Wert das Label, das ohne die timespan-Regel passen würde: so prüft der Fall nur diese Regel
    for value, text in ((5000, "Today 21:46"), (901, "Today 22:54"), (-5, "Today 23:09"), (-0.5, "Today 23:09"),
                        ("64", "Today 23:08"), ("abc", "Today 23:08"), (None, "Today 23:08"), (True, "Today 23:09"),
                        (float("nan"), "Today 23:08"), ([64], "Today 23:08")):
        r = run(home=home_with(ts(value), label(text)))
        check("timespan %r: kein Eintrag, Problem time" % (value,),
              r.rc == 0 and r.js == station([], prob("time", T1)), (r.js, r.out))
    r = run(home=home_with(drop("timespan")))
    check("timespan fehlt: kein Eintrag, Problem time", r.rc == 0 and r.js == station([], prob("time", T1)), r.js)
    r = run(home=home_with(ts(64.0)))
    check("timespan 64.0: wie 64, Datei wie expected_station.json", r.rc == 0 and r.raw == EXPECTED, (r.js, r.out))
    r = run(home=home_with(ts(900), label("Today 22:54")))
    check("timespan 900 (Grenze): Eintrag 21:54:25Z, Alter 900 s",
          r.rc == 0 and r.js == station([sample(utc(2026, 12, 1, 21, 54, 25), 900)]), (r.js, r.out))
    r = run(home=home_with(ts(0), label("Today 23:09")))
    check("timespan 0: Eintrag 22:09:25Z, Alter 0 s", r.rc == 0 and r.js == station([sample(T1, 0)]), (r.js, r.out))


def fall_gruppe():
    for name, edits, samples, code in (
            ("Gruppe wind fehlt", (drop("data", "wind"),), [], "format"),
            ("Gruppe wind ohne data", (drop("data", "wind", "data"),), [], "format"),
            ("Gruppe wind als Text", (lambda d: d["data"].update(wind="x"),), [], "format"),
            ("Feld windspeedmph fehlt", (drop("data", "wind", "data", "windspeedmph"),), [], "format"),
            ("Feld windgustmph fehlt", (drop("data", "wind", "data", "windgustmph"),),
             [sample(TS0, 64, gust_kt=None)], "format"),
            ("Gruppe temp fehlt", (drop("data", "temp"),),
             [sample(TS0, 64, temp_c=None, dew_c=None, hum_pct=None)], "format"),
            ("Gruppe pressure fehlt", (drop("data", "pressure"),),
             [sample(TS0, 64, qfe_hpa=None, qnh_rel_hpa=None)], "format"),
            ("10-min-Richtung fehlt", (drop("data", "wind", "data", "winddir", "avg10m"),),
             [sample(TS0, 64, dir10_deg=None)], "value")):
        r = run(home=home_with(*edits))
        check(name + ": " + ("Eintrag ohne diese Werte" if samples else "kein Eintrag") + ", Problem " + code,
              r.rc == 0 and r.js == station(samples, prob(code, T1)), (r.js, r.out))
    r = run(home=home_with(top("data", [])))
    check("data als Liste: kein Eintrag, Problem format",
          r.rc == 0 and r.js == station([], prob("format", T1), offset=None), r.js)


def value_case(g, f, key, value, out_key, want):
    """Ein Lauf mit einem geänderten Wert: (passt, Info); want None = Wert verworfen (Problem value)."""
    r = run(home=home_with(setv(g, f, key, value)))
    if want is not None:
        exp = station([sample(TS0, 64, **{out_key: want})])
    elif out_key == "wind_kt":
        exp = station([], prob("value", T1))
    else:
        exp = station([sample(TS0, 64, **{out_key: None})], prob("value", T1))
    return r.rc == 0 and r.js == exp, (value, r.js)


def fall_wert():
    r = run(home=home_with(setv("wind", "windspeedmph", "value", "--")))
    check("Wind «--»: kein Eintrag, Problem value", r.rc == 0 and r.js == station([], prob("value", T1)), r.js)
    r = run(home=home_with(setv("temp", "humidity", "value", "--")))
    check("Feuchte «--»: Eintrag ohne Feuchte, Problem value",
          r.rc == 0 and r.js == station([sample(TS0, 64, hum_pct=None)], prob("value", T1)), r.js)
    for name, g, f, key, out_key, cases in (
            ("Temperatur", "temp", "tempf", "value", "temp_c",
             (("50.0", 50.0), ("50.1", None), ("-40.0", -40.0), ("-40.1", None))),
            ("Taupunkt", "temp", "drew_temp", "value", "dew_c",
             (("50.0", 50.0), ("50.1", None), ("-60.0", -60.0), ("-60.1", None))),
            ("Feuchte", "temp", "humidity", "value", "hum_pct",
             (("1", 1), ("0.4", None), ("100", 100), ("100.1", None), ("80.5", 81))),
            ("Wind", "wind", "windspeedmph", "value", "wind_kt",
             (("0", 0.0), ("100.0", 100.0), ("100.1", None), ("-0.1", None))),
            ("Böe", "wind", "windgustmph", "value", "gust_kt",
             (("0.0", 0.0), ("150.0", 150.0), ("150.1", None), ("-1", None))),
            ("Richtung", "wind", "winddir", "value", "dir_deg",
             (("0", 0), ("360", 0), ("359.4", 359), ("359.6", 0), ("360.1", None), ("-1", None), ("--", None))),
            ("10-min-Richtung", "wind", "winddir", "avg10m", "dir10_deg", (("360", 0), ("361", None), ("--", None))),
            ("QFE (baromabsin)", "pressure", "baromabsin", "value", "qfe_hpa",
             (("870.0", 870.0), ("869.9", None), ("1050.0", 1050.0), ("1050.1", None))),
            ("QNH relativ (baromrelin)", "pressure", "baromrelin", "value", "qnh_rel_hpa",
             (("900.0", 900.0), ("899.9", None), ("1100.0", 1100.0), ("1100.1", None)))):
        bad = [info for ok, info in (value_case(g, f, key, text, out_key, want) for text, want in cases) if not ok]
        check("Wertebereich " + name + ": " + ", ".join(
            "%s %s" % (text, "verworfen" if want is None else "-> %s" % want) for text, want in cases), not bad, bad)
    texts = ("5.0" + NL, " 5.0", "5.0 ", "5,0", "1e1", "+5", "5.", ".5", chr(0x665), "", "5.0.1", "0000000000005", "-",
             "NaN", "Infinity")
    bad = [info for ok, info in (value_case("temp", "tempf", "value", x, "temp_c", None) for x in texts) if not ok]
    check("Temperatur nur als schlichte Dezimalzahl: %d andere Schreibweisen verworfen" % len(texts), not bad, bad)
    bad = [info for ok, info in (value_case("temp", "tempf", "value", x, "temp_c", None) for x in (5.0, 5, None, ["5.0"]))
           if not ok]
    check("Temperatur als JSON-Zahl, null oder Liste statt Text: verworfen", not bad, bad)
    r = run(home=home_with(setv("temp", "tempf", "value", "--"), setv("pressure", "baromabsin", "unit", "inHg")))
    check("Prüfkette: Einheit (Druck) kommt vor Wert (Temperatur) -> problem.code unit",
          r.rc == 0 and r.js == station([sample(TS0, 64, temp_c=None, qfe_hpa=None)], prob("unit", T1)), r.js)
    r = run(home=home_with(setv("pressure", "baromabsin", "unit", "inHg"), label("Today 22:08", "temp"),
                           drop("data", "pressure", "data", "baromrelin")))
    check("Prüfkette: format (Feld fehlt) kommt vor time (Label) und unit -> problem.code format",
          r.rc == 0 and r.js == station([sample(TS0, 64, temp_c=None, dew_c=None, hum_pct=None, qfe_hpa=None,
                                                qnh_rel_hpa=None)], prob("format", T1)), r.js)


def fall_doppelt():
    r = run(home=home_with(label("Today 23:09")), prev=EXPECTED, now=utc(2026, 12, 1, 22, 10, 10))
    check("Meldung 45 s nach der gespeicherten (22:09:06Z): dieselbe Meldung, kein Schreiben",
          r.rc == 0 and r.raw == EXPECTED and r.writes == 0, (r.js, r.out))
    r = run(home=home_with(label("Today 23:09")), prev=EXPECTED, now=utc(2026, 12, 1, 22, 10, 11))
    check("Meldung 46 s nach der gespeicherten (22:09:07Z): neuer Eintrag vorne",
          r.rc == 0 and r.js == station([sample(utc(2026, 12, 1, 22, 9, 7), 64), S0]), (r.js, r.out))
    newer = station([sample(utc(2026, 12, 1, 22, 10, 0), 60)])
    r = run(prev=newer)
    check("Meldung 99 s älter als die jüngste gespeicherte: kein Eintrag, Problem time, Einträge bleiben",
          r.rc == 0 and r.js == station(newer["samples"], prob("time", T1)), (r.js, r.out))
    same = station([sample(utc(2026, 12, 1, 22, 9, 6), 64)])
    r = run(prev=same)
    check("Meldung 45 s älter als die jüngste gespeicherte: dieselbe Meldung, kein Problem, kein Schreiben",
          r.rc == 0 and r.js == same and r.writes == 0, (r.js, r.out))


def fall_historie():
    # Seit Paket 2 (08.12.2026) hält die Datei 3 h für die Verlaufskurve der Seite: höchstens 40 Meldungen, höchstens
    # 185 min vor der jüngsten (vorher 6 Meldungen in 35 min).
    now = utc(2026, 12, 1, 22, 14, 25)  # Meldung 22:13:21Z = «Today 23:13»
    new = sample(utc(2026, 12, 1, 22, 13, 21), 64)
    forty = [sample(TS0 - timedelta(minutes=4 * k), 64) for k in range(40)]  # 22:08:21Z bis 19:32:21Z, alle 4 min
    r = run(home=home_with(label("Today 23:13")), prev=station(forty), now=now)
    check("41 Meldungen innert 3 h: auf die 40 jüngsten gekürzt, jüngste zuerst",
          r.rc == 0 and r.js == station([new] + forty[:39]), (r.js, r.out))
    takt = [sample(TS0 - timedelta(minutes=5 * k), 64) for k in range(40)]  # 22:08:21Z bis 18:53:21Z, alle 5 min
    r = run(home=home_with(label("Today 23:13")), prev=station(takt), now=now)
    check("5-min-Takt über mehr als 3 h: das 185-min-Fenster greift vor der Anzahl (neue plus 37 gespeicherte)",
          r.rc == 0 and r.js == station([new] + takt[:37]), (r.js, r.out))
    old = [S0, sample(utc(2026, 12, 1, 19, 8, 21), 64), sample(utc(2026, 12, 1, 19, 7, 20), 64)]
    r = run(home=home_with(label("Today 23:13")), prev=station(old), now=now)
    check("185-min-Fenster: 185:00 vor der jüngsten Meldung bleibt, 186:01 fällt heraus",
          r.rc == 0 and r.js == station([new] + old[:2]), (r.js, r.out))
    old = [S0, sample(utc(2026, 12, 1, 19, 8, 20), 64)]
    r = run(home=home_with(label("Today 23:13")), prev=station(old), now=now)
    check("185-min-Fenster: 185:01 vor der jüngsten Meldung fällt heraus",
          r.rc == 0 and r.js == station([new, S0]), (r.js, r.out))


def fall_problem():
    ta, tb, tc, td = (utc(2026, 12, 1, 22, m) for m in (12, 17, 22, 27))
    r = run(lst=OSError("Netz tot"), prev=EXPECTED, now=ta)
    check("problem setzen: Abruf scheitert -> http seit 22:12Z, Eintrag, Name und utc_offset bleiben",
          r.rc == 0 and r.js == station([S0], prob("http", ta)) and r.writes == 1, (r.js, r.writes))
    r = run(lst=OSError("Netz tot"), prev=KEEP, now=tb)
    check("problem halten: gleicher Code 5 min später -> since bleibt, Datei nicht geschrieben",
          r.rc == 0 and r.js == station([S0], prob("http", ta)) and r.writes == 0, (r.js, r.writes))
    r = run(lst=HTML, prev=KEEP, now=tc)
    check("problem wechseln: anderer Code (format) -> neues since 22:22Z",
          r.rc == 0 and r.js == station([S0], prob("format", tc)) and r.writes == 1, (r.js, r.writes))
    r = run(home=home_with(label("Today 23:25")), prev=KEEP, now=td)
    check("problem löschen: Abruf wieder gut, neue Meldung 22:25:56Z -> problem null, zwei Einträge",
          r.rc == 0 and r.js == station([sample(utc(2026, 12, 1, 22, 25, 56), 64), S0]), (r.js, r.out))
    fahrenheit = home_with(setv("temp", "tempf", "unit", FAHRENHEIT))
    r = run(home=fahrenheit)
    check("Teilfehler: Eintrag ohne Temperatur, problem unit",
          r.rc == 0 and r.js == station([sample(TS0, 64, temp_c=None)], prob("unit", T1)), r.js)
    r = run(home=fahrenheit, prev=KEEP, now=T2)
    check("Teilfehler bleibt, gleiche Meldung: Datei nicht geschrieben",
          r.rc == 0 and r.js == station([sample(TS0, 64, temp_c=None)], prob("unit", T1)) and r.writes == 0,
          (r.js, r.writes))
    r = run(prev=KEEP, now=T2)
    check("Teilfehler behoben, gleiche Meldung: problem null, der gespeicherte Eintrag bleibt, wie er ist",
          r.rc == 0 and r.js == station([sample(TS0, 64, temp_c=None)]) and r.writes == 1, (r.js, r.writes))


def fall_kaputt():
    def exp_with(**over):
        d = json.loads(EXPECTED)
        d.update(over)
        return (json.dumps(d, ensure_ascii=False, indent=1) + NL).encode("utf-8")

    def exp_sample(**over):
        return station([dict(S0, **over)])

    conflict = NL.join(["<<<<<<< HEAD", "{}", "=======", "[]", ">>>>>>> x", ""]).encode("ascii")
    for name, content in (
            ("ungültiges UTF-8", bytes([0xFF, 0xFE, 0x00]) + b"kaputt"),
            ("Konfliktmarken", conflict),
            ("leer", b""),
            ("JSON-Liste", b"[1, 2]"),
            ("BOM vor gültigem Inhalt", bytes([0xEF, 0xBB, 0xBF]) + EXPECTED),
            ("schema_version 2", exp_with(schema_version=2)),
            ("schema_version als Text", exp_with(schema_version="1")),
            ("Felder mit falschen Typen",
             b'{"schema_version": 1, "samples": 5, "problem": "x", "name": 7, "utc_offset": [1]}'),
            ("Eintrag mit Wind als Text", exp_sample(wind_kt="x")),
            ("Eintrag ohne Wind", exp_sample(wind_kt=None)),
            ("Eintrag mit Richtung 360", exp_sample(dir_deg=360)),
            ("Eintrag mit NaN", EXPECTED.replace(b'"wind_kt": 1.0', b'"wind_kt": NaN')),
            ("Eintrag mit Zusatzfeld", exp_sample(extra=1)),
            ("Eintrag in der Zukunft", station([sample(utc(2027, 1, 1, 0, 0, 0), 64)])),
            ("Zeit mit Z statt +00:00", exp_sample(t_utc="2026-12-01T22:08:21Z")),
            ("unbekannter problem-Code", exp_with(problem={"code": "boom", "since_utc": "2026-12-01T22:00:00+00:00"}))):
        r = run(prev=content)
        check("bestehende Datei kaputt (" + name + "): kein Absturz, neu aufgebaut wie expected_station.json",
              r.rc == 0 and r.raw == EXPECTED, (r.rc, r.raw, r.err))
    older = sample(utc(2026, 12, 1, 22, 3, 21), 64)
    r = run(prev=station([dict(S0, wind_kt="x"), older]))
    check("gespeicherte Einträge: ein ungültiger fällt weg, ein gültiger bleibt",
          r.rc == 0 and r.js == station([S0, older]), r.js)
    oldest = sample(utc(2026, 12, 1, 21, 58, 21), 64)
    r = run(prev=station([oldest, older]))
    check("gespeicherte Einträge in falscher Reihenfolge: jüngste zuerst",
          r.rc == 0 and r.js == station([S0, older, oldest]), r.js)
    r = run(prev=station([older, sample(utc(2026, 12, 1, 22, 3, 0), 64)]))
    check("zwei gespeicherte Einträge innert 45 s: nur der jüngere bleibt", r.rc == 0 and r.js == station([S0, older]),
          r.js)
    r = run(lst=OSError("Netz tot"), prev=conflict)
    check("kaputte Datei und Abruf scheitert: neu aufgebaut ohne Einträge, Problem http",
          r.rc == 0 and r.js == station([], prob("http", T1), name=None, offset=None), (r.js, r.err))


def fall_sommerzeit():
    for name, now, span, good, bad in (
            ("28.03.2027 vor der Umstellung", utc(2027, 3, 28, 0, 59, 30), 30, "Today 01:59", "Today 02:59"),
            ("28.03.2027 nach der Umstellung", utc(2027, 3, 28, 1, 1, 0), 60, "Today 03:00", "Today 02:00"),
            ("28.03.2027, Meldung vor, Abruf nach der Umstellung", utc(2027, 3, 28, 1, 0, 30), 60, "Today 01:59",
             "Today 02:59"),
            ("31.10.2027 vor der Umstellung", utc(2027, 10, 31, 0, 59, 30), 30, "Today 02:59", "Today 01:59"),
            ("31.10.2027 nach der Umstellung", utc(2027, 10, 31, 1, 1, 0), 60, "Today 02:00", "Today 03:00")):
        t = now - timedelta(seconds=span)
        r = run(home=home_with(ts(span), label(good)), now=now)
        check("Sommerzeit " + name + ": «" + good + "» passt", r.rc == 0 and r.js == station([sample(t, span)]),
              (r.js, r.out))
        r = run(home=home_with(ts(span), label(bad)), now=now)
        check("Sommerzeit " + name + ": «" + bad + "» passt nicht (1 h daneben)",
              r.rc == 0 and r.js == station([], prob("time", now)), (r.js, r.out))
    points = ((utc(2026, 3, 29, 0, 59, 59), 3600), (utc(2026, 3, 29, 1), 7200), (utc(2026, 10, 25, 0, 59, 59), 7200),
              (utc(2026, 10, 25, 1), 3600), (utc(2026, 12, 1, 22, 8, 21), 3600), (utc(2026, 7, 1, 12), 7200),
              (utc(2027, 3, 28, 0, 59, 59), 3600), (utc(2027, 3, 28, 1), 7200), (utc(2027, 10, 31, 0, 59, 59), 7200),
              (utc(2027, 10, 31, 1), 3600), (utc(2028, 3, 26, 0, 59, 59), 3600), (utc(2028, 3, 26, 1), 7200))
    check("EU-Regel: Umstellung am letzten Sonntag im März und Oktober um 01:00 UTC (2026 bis 2028)",
          all(M.berlin_offset(p) == off for p, off in points), [(p.isoformat(), M.berlin_offset(p)) for p, _ in points])


class FakeResponse:
    """Antwort eines gestellten urlopen: Inhalt und Adresse nach allfälligen Umleitungen."""

    def __init__(self, data, url):
        self.buf, self.url = io.BytesIO(data), url

    def read(self, n=-1):
        return self.buf.read(n)

    def geturl(self):
        return self.url

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


@contextlib.contextmanager
def urlopen_fake(fake):
    orig = urllib.request.urlopen
    urllib.request.urlopen = fake
    try:
        yield
    finally:
        urllib.request.urlopen = orig


def fall_host():
    def post(final_url, data=b'{"errcode":"0"}'):
        """Das echte http_post des Skripts; die Antwort kommt von final_url."""
        with urlopen_fake(lambda req, timeout=None: FakeResponse(data, final_url)):
            try:
                return REAL_POST(URL_L, {"authorize": "CQRWVB"})
            except Exception as e:  # noqa: BLE001
                return "EXC " + type(e).__name__
    got = post(URL_L)
    check("Host-Prüfung: Antwort von https://www.ecowitt.net wird gelesen", got == '{"errcode":"0"}', got)
    for final in ("https://evil.example/index/get_device_list", "http://www.ecowitt.net/index/get_device_list",
                  "https://www.ecowitt.net.evil.example/index/get_device_list", "https://ecowitt.net/index/get_device_list",
                  ""):
        got = post(final)
        check("Host-Prüfung: Antwort nach Umleitung auf %r wird verworfen" % final, got == "EXC HostError", got)
    got = post("https://WWW.ECOWITT.NET:443/index/home")
    check("Host-Prüfung: Grossschreibung und Port 443 gelten als derselbe Host", got == '{"errcode":"0"}', got)
    got = post(URL_L, b"x" * (M.MAX_BYTES + 1))
    check("Antwort länger als 1 MB wird verworfen", got == "EXC ValueError", got)


def now_label(t):
    """«Today HH:MM» zu t (UTC) in Berliner Zeit, nach einer eigenen Fassung der EU-Regel (nicht der des Skripts)."""
    def switch(y, m):
        d = datetime(y + (m == 12), m % 12 + 1, 1, 1, tzinfo=UTC) - timedelta(days=1)
        while d.weekday() != 6:
            d -= timedelta(days=1)
        return d
    lt = t + timedelta(hours=2 if switch(t.year, 3) <= t < switch(t.year, 10) else 1)
    return "Today %02d:%02d" % (lt.hour, lt.minute)


def as_script(plan, prev=None, mkstemp_fails=False):
    """Lauf wie im Workflow (python scripts/fetch_station.py): echtes http_post über ein gestelltes urlopen, echte Uhr.
    plan: URL -> Antworttext, (Adresse nach Umleitung, Antworttext) oder Ausnahme."""
    put(prev)
    seen = []

    def fake_urlopen(req, timeout=None):
        seen.append(NS(method=req.get_method(), url=req.full_url, body=req.data, timeout=timeout,
                       ua=req.get_header("User-agent"), ctype=req.get_header("Content-type"),
                       cookie=req.has_header("Cookie")))
        v = plan.get(req.full_url, OSError("Netz tot"))
        if isinstance(v, BaseException):
            raise v
        final, text = v if isinstance(v, tuple) else (req.full_url, v)
        return FakeResponse(text.encode("utf-8"), final)

    orig_mkstemp = tempfile.mkstemp
    if mkstemp_fails:
        tempfile.mkstemp = boom
    o, e = io.StringIO(), io.StringIO()
    try:
        with urlopen_fake(fake_urlopen), contextlib.redirect_stdout(o), contextlib.redirect_stderr(e):
            try:
                runpy.run_path(str(SRC), run_name="__main__")
                code = "kein SystemExit"
            except SystemExit as ex:
                code = ex.code
            except BaseException as ex:  # noqa: BLE001
                code = "EXC %s: %s" % (type(ex).__name__, ex)
    finally:
        tempfile.mkstemp = orig_mkstemp
    raw = OUT.read_bytes() if OUT.is_file() else None
    try:
        js = json.loads(raw) if raw is not None else None
    except ValueError:
        js = "UNLESBAR"
    return NS(code=code, raw=raw, js=js, seen=seen, out=o.getvalue(), err=e.getvalue())


def fall_skript():
    now = datetime.now(UTC).replace(microsecond=0)
    t = now - timedelta(seconds=64)
    home = home_with(label(now_label(t)))
    r = as_script({URL_L: LIST, URL_H: home})
    s = r.js["samples"] if isinstance(r.js, dict) and isinstance(r.js.get("samples"), list) else []
    rest = {k: v for k, v in S0.items() if k != "t_utc"}
    check("als Skript (__main__), echte Uhr: Exit 0, ein Eintrag mit den Werten der echten Antwort, Zeit = Uhr - 64 s",
          r.code == 0 and len(s) == 1 and r.js["problem"] is None
          and {k: v for k, v in s[0].items() if k != "t_utc"} == rest
          and abs((datetime.fromisoformat(s[0]["t_utc"]) - t).total_seconds()) <= 5, (r.code, r.js, r.out, r.err))
    check("als Skript: zwei POST mit User-Agent, Formular-Body, Zeitlimit 10 s, ohne Cookie",
          [(x.method, x.url, x.body) for x in r.seen] == [("POST", URL_L, b"authorize=CQRWVB"),
                                                           ("POST", URL_H, ("authorize=CQRWVB&device_id=" + DEV).encode())]
          and all(x.ua == UA and x.ctype == "application/x-www-form-urlencoded" and x.timeout == 10 and not x.cookie
                  for x in r.seen), [vars(x) for x in r.seen])
    r = as_script({URL_L: ("https://evil.example/x", LIST), URL_H: home})
    check("als Skript, Geräteliste von einem anderen Host (Umleitung): Exit 0, Problem http, kein zweiter Abruf",
          r.code == 0 and isinstance(r.js, dict) and (r.js.get("problem") or {}).get("code") == "http"
          and len(r.seen) == 1, (r.code, r.js, r.err))
    r = as_script({URL_L: LIST, URL_H: home}, mkstemp_fails=True)
    log = r.out + r.err
    check("als Skript, unerwartete Ausnahme beim Schreiben: Exit 1, eine kurze Zeile ohne Meldungstext, keine Datei",
          r.code == 1 and "unexpected error: RuntimeError (line " in r.err and "GEHEIM" not in log and r.raw is None,
          (r.code, log))


def fall_ausnahme():
    def guarded_run(prev, now=T1, home=HOME, clock=None):
        """M.guarded() mit gestelltem Netz und einem Schreibfehler (tempfile.mkstemp wirft)."""
        put(prev)
        M.http_post = Net({URL_L: LIST, URL_H: home})
        M.utcnow = clock or (lambda: now)
        orig = tempfile.mkstemp
        tempfile.mkstemp = boom
        o, e = io.StringIO(), io.StringIO()
        try:
            with contextlib.redirect_stdout(o), contextlib.redirect_stderr(e):
                rc = M.guarded()
        finally:
            tempfile.mkstemp = orig
        return rc, o.getvalue() + e.getvalue(), (OUT.read_bytes() if OUT.is_file() else None)

    rc, log, raw = guarded_run(None)
    check("unerwartete Ausnahme beim Schreiben: guarded() gibt 1 zurück, Zeile mit Typ und Zeilennummer ohne Meldungstext",
          rc == 1 and "unexpected error: RuntimeError (line " in log and log.split("(line ")[-1][:1].isdigit()
          and "GEHEIM" not in log and raw is None, (rc, log, raw))
    rc, log, raw = guarded_run(EXPECTED, now=T1 + timedelta(minutes=5), home=home_with(label("Today 23:13")))
    check("unerwartete Ausnahme beim Schreiben einer neuen Meldung: bestehende Datei bleibt unverändert",
          rc == 1 and raw == EXPECTED, (rc, log, raw))
    rc, log, raw = guarded_run(EXPECTED, clock=lambda: 1 / 0)
    check("unerwartete Ausnahme an anderer Stelle (Uhr): Exit-Code 1, Datei unverändert",
          rc == 1 and "unexpected error: ZeroDivisionError" in log and raw == EXPECTED, (rc, log))


def fall_name():
    for name, value, want in (("mit Umlaut und Klammern", "Flugplatz Herten-Rheinfelden (Süd)",
                               "Flugplatz Herten-Rheinfelden (Süd)"),
                              ("60 Zeichen", "A" * 60, "A" * 60), ("61 Zeichen", "A" * 61, None),
                              ("mit HTML", "<b>EDTR</b>", None), ("mit Anführungszeichen", 'EDTR "Platz"', None),
                              ("leer", "", None), ("Leerzeichen am Anfang", " EDTR", None), ("als Zahl", 7, None),
                              ("fehlt", KEEP, None)):
        if value is KEEP:
            r = run(lst=list_with(lambda d: d["list"][0].pop("name")))
        else:
            r = run(lst=list_with(lambda d: d["list"][0].update(name=value)))
        check("Stationsname " + name + ": " + ("übernommen" if want else "null") + ", Eintrag wie expected_station.json",
              r.rc == 0 and r.js == dict(EXP, name=want), (r.js, r.out))


def fall_offset():
    for value, want in (("7200", "7200"), (3600, "3600"), ("+3600", "+3600"), ("-18000", "-18000"), ("abc", None),
                        ("99999", None), ("3600 ", None), (3600.0, None), (None, None), (True, None)):
        r = run(home=home_with(top("UTC_offset", value)))
        check("UTC_offset %r: utc_offset %r, Eintrag wie expected_station.json" % (value, want),
              r.rc == 0 and r.js == dict(EXP, utc_offset=want), (r.js, r.out))
    r = run(home=home_with(drop("UTC_offset")))
    check("UTC_offset fehlt: utc_offset null", r.rc == 0 and r.js == dict(EXP, utc_offset=None), r.js)


def fall_feindlich():
    x = "GEHEIM<script>"
    home = home_with(top("errmsg", x), top("version", x), lambda d: d["data"]["temp"].update(title=x),
                     setv("temp", "tempf", "unit", x), label(x, "pressure"), top("UTC_offset", x),
                     setv("wind", "winddir", "direction", x))
    r = run(lst=list_with(lambda d: d["list"][0].update(name=x, share_id=x)), home=home)
    log = r.out + r.err
    check("fremde Zeichenketten aus der Antwort: weder in der Datei noch im Protokoll",
          r.raw is not None and b"GEHEIM" not in r.raw and "GEHEIM" not in log, (r.raw, log))
    check("fremde Zeichenketten: Eintrag ohne Temperatur und Druck, Name und utc_offset null, Problem time",
          r.rc == 0 and r.js == station([sample(TS0, 64, temp_c=None, qfe_hpa=None, qnh_rel_hpa=None)], prob("time", T1),
                                        name=None, offset=None), r.js)


# ── Mutationsproben: je eine Prüfung des Skripts weg; mindestens einer der genannten Fälle muss rot werden ──
SRC_TEXT = SRC.read_text(encoding="utf-8")
MUTANTEN = [
    ("Label-Prüfung weg", " or not label_ok(labels[0], t):", ":", (fall_label, fall_mitternacht, fall_sommerzeit)),
    ("timespan-Grenze weg", "not 0 <= timespan <= MAX_TIMESPAN", "not 0 <= timespan", (fall_timespan,)),
    ("Einheitenprüfung weg", '        if f.get("unit") not in units:\n', "        if False:\n", (fall_einheit,)),
    ("errcode-Prüfung weg", 'if not ((isinstance(code, str) and code == "0") or (type(code) is int and code == 0)):',
     "if False:", (fall_errcode,)),
    ("Dublettenschutz weg", "if newest is None or got.t - newest > SAME_REPORT:", "if True:", (fall_echt, fall_doppelt)),
]


def mutante(name, old, new, falls):
    """Die Fälle falls mit einer Fassung des Skripts, in der old durch new ersetzt ist (Modul M getauscht)."""
    global M
    n = SRC_TEXT.count(old)
    if n != 1:
        check("Mutante «%s»: Stelle genau einmal im Skript" % name, False, n)
        return
    path = SRC.parent / "fetch_station_mutante.py"
    if path.exists():
        path.unlink()
    path.write_text(SRC_TEXT.replace(old, new), encoding="utf-8")
    saved_m, saved_r = M, R[:]
    R.clear()
    try:
        spec_m = importlib.util.spec_from_file_location("fetch_station_mutante_%d" % len(saved_r), path)
        mod = importlib.util.module_from_spec(spec_m)
        spec_m.loader.exec_module(mod)
        M = mod
        for f in falls:
            f()
    except Exception:  # noqa: BLE001
        R.append("FAIL Ausnahme " + traceback.format_exc()[-300:])
    got = R[:]
    R[:] = saved_r
    M = saved_m
    check("Mutante erkannt: " + name, any(x.startswith("FAIL") for x in got), got[-2:])


def fall_mutanten():
    for name, old, new, falls in MUTANTEN:
        mutante(name, old, new, falls)


for fall in (fall_konstanten, fall_geruest, fall_echt, fall_einheit, fall_errcode, fall_liste, fall_html, fall_http,
             fall_mitternacht, fall_label, fall_timespan, fall_gruppe, fall_wert, fall_doppelt, fall_historie, fall_problem,
             fall_kaputt, fall_sommerzeit, fall_host, fall_skript, fall_ausnahme, fall_name, fall_offset, fall_feindlich,
             fall_mutanten):
    try:
        fall()
    except Exception:  # noqa: BLE001
        R.append("FAIL " + fall.__name__ + " :: TEST-AUSNAHME " + traceback.format_exc()[-900:])
os.replace = _replace
json.dumps({"lines": R}, ensure_ascii=False)
