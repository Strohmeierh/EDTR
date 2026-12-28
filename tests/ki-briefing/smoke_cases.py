# Rauchtest für scripts/ai_briefing.py (Repo EDTR, Etappe 2: KI-Briefing) in Pyodide, ohne Netz und ohne API-Aufruf.
# Läuft über smoke.html (Pyodide 0.25.1). Stand 01.12.2026.
# Gestellt werden: das Netz (requests.Session), der Claude-Client (anthropic), die Uhr (now_utc) und time.sleep.
# Fixtures (echte Antworten, wo vorhanden):
#   fixtures/dwd_*_04175_now.zip   DWD Rheinfelden, 01.12.2026 ~20:00 MEZ (byte-genau)
#   fixtures/dipul_temp.json        dipul-WFS vom 15.11.2026 (unverändert; einzelne gestellte Gebiete kommen im Test dazu)
#   fixtures/dabs_20261201.json     DABS-Speicher (geparste Liste) aus HST_01 data/dabs.json, 01.12.2026 Version 4
#   fixtures/stetten_heuberg.html   Schiesswarnungen Stetten a. k. M. vom 16.11.2026, nur der Abschnitt Heuberg
#   fixtures/xc_*.json              XContest Airspace API vom 16.11.2026, gekürzt auf die Einträge mit «132»;
#                                   xc_data_932.json seit 28.12.2026 mit "activations": [] bei ED-R 132 A und B, wie es die
#                                   echte Datendatei vom 28.12.2026 führt (ohne den Schlüssel: nicht aktivierungsgesteuert)
#   fixtures/open_meteo_hourly.json Open-Meteo-Stundenblock vom 01.12.2026 (für HST_01 abgerufen, hier als EDTR)
#   fixtures/claude_antwort.json    gestellte Antwort des Modells (Schema wie BRIEFING_SCHEMA)
#   ../fixtures/seite/*             MeteoSchweiz Möhlin und VQHA80 vom 01.12.2026, METAR/TAF-Datei
#   ../fixtures/heuberg/*           Schiesswarnungen Stetten a. k. M. vom 28.12.2026, Abschnitt Heuberg (mit zwei Tippfehlern)
#   ../metar-taf/fixtures/*         aviationweather.gov METAR/TAF LFSB vom 01.12.2026
# Vertrag Job <-> Seite: fall_e2e vergleicht den geschriebenen Datensatz mit tests/fixtures/ki/aus_skript.json (das
# rendert tests/ki-briefing.test.js). Weicht er ab, zeigt smoke.html den echten Inhalt zum Übernehmen an.
# Pyodide-Eigenheiten: tzdata fehlt in 0.25.1 (Zeitzonen aus pytz, vor dem Laden des Skripts); nach os.replace über
# eine bestehende Datei taucht diese nach einem unlink wieder auf, darum löscht das Testgerüst das Ziel vorher.
# Fälle: Konstanten, Schema und Prompt; Slots an den Grenzen (Sommer-/Winterzeit, Sonnenaufgang + 20 min, Umstellungstage);
# Ausgabe von --check; Schlüssel-Sperre (KI_KEY_SET gesetzt und nicht genau «true»: kein Versuch, Datei unverändert);
# Jahreslauf 2027 mit genau 3 Versuchen je Tag; Deckel 40 USD; Reserve vor dem Aufruf und Kosten je Ausgang; Lauf Ende zu
# Ende mit Vertrag (mit der Wetterstation am Platz); Meter-Kontrolle; Station Möhlin/Basel/keine; Wetterstation am Platz
# (data/station.json: Block, Windzeile aus den Meldungen gegen Handrechnung mit der Sperre wie auf der Seite, QNH-Prüfung
# gegen Möhlin, Frische, Fenster, Rückfall auf Möhlin auch im Lauf); DWD mit −999; Windzeile 06/24 gegen Handrechnung;
# DABS- und dipul-Gebiet; Open-Meteo-Speicher (CRC32); METAR/TAF mit Rückfall auf die Datei; DABS-Höhen in ft; Heuberg;
# Lauf als Skript; 27 Mutationsproben an den sicherheits- und kostenrelevanten Stellen.
# Stand 02.12.2026 (Platzstation und Schlüssel-Sperre; Nachprüfung: Sperre der Rückenwindpiste, Böe ohne durchgehenden
# Gegenwind, strengere Schlüssel-Sperre; Kamerabeschreibungen bei Tageslicht kalibriert, kein Vermerk «vorläufig» mehr,
# Platzkameras umbenannt).
# Stand 08.12.2026: DABS-Speicher Schema 2 (fall_dabs_speicher: dabs_outside an den Grenzen, «ausserhalb» und Filtertext,
# Vertrag mit dabs_hits, Fixture tests/fixtures/ki/dabs_speicher.json für die Seitentests; 5 Mutanten dazu; abends
# flugtag_bis_utc und Beginn zwischen Sonnenuntergang und +30 min, 2 Mutanten dazu).
# Stand 28.12.2026: ED-R 132 Heuberg (fall_heuberg: fehlender XContest-Eintrag mit und ohne Abdeckung, Kennung
# «aktivierungsgesteuert», echte Tabelle vom 28.12., Rückfall nach unklarer Tabelle nur mit Fenster; 4 Mutanten dazu). Die
# Einzelfälle stehen in tests/py/test_heuberg.py (wie in HST_01, läuft über node --test).
# Erwartet: «ALLE OK (150)».
import contextlib
import importlib.util
import io
import json
import os
import re
import runpy
import sys
import time
import traceback
import types
import zipfile
import zlib
import zoneinfo
from datetime import date, datetime, timedelta, timezone
from email.utils import format_datetime
from pathlib import Path
from types import SimpleNamespace as NS

import pytz

zoneinfo.reset_tzpath([os.path.join(os.path.dirname(pytz.__file__), "zoneinfo")])

REPO = Path("/repo")
SRC = REPO / "scripts" / "ai_briefing.py"
DATA = REPO / "data"
OUT = DATA / "ai_status.json"
FIX = Path("/fix")
UTC = timezone.utc
BERLIN = zoneinfo.ZoneInfo("Europe/Berlin")
R = []
EXTRA = {}
LOADED = []
SLEPT = []


def check(name, cond, info=""):
    R.append(("OK   " if cond else "FAIL ") + name + ("" if cond else " :: " + repr(info)[:900]))


_replace = os.replace


def safe_replace(src, dst):
    """os.replace für Pyodide 0.25.1: ein bestehendes Ziel zuerst löschen (sonst taucht es nach unlink wieder auf)."""
    if os.path.lexists(dst):
        os.unlink(dst)
    return _replace(src, dst)


os.replace = safe_replace
time.sleep = lambda s: SLEPT.append(s)


def ftxt(name):
    return (FIX / name).read_text(encoding="utf-8")


def fbin(name):
    return (FIX / name).read_bytes()


def utc(y, mo, d, h=0, mi=0, s=0):
    return datetime(y, mo, d, h, mi, s, tzinfo=UTC)


def load(text=None):
    """Das Skript als Modul; mit text eine geänderte Fassung (Mutante) unter scripts/ai_briefing_mutante.py."""
    path = SRC
    if text is not None:
        path = REPO / "scripts" / "ai_briefing_mutante.py"
        if path.exists():
            path.unlink()
        path.write_text(text, encoding="utf-8")
    spec = importlib.util.spec_from_file_location("ai_briefing_%d" % len(LOADED), path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    LOADED.append(mod)
    return mod


AB = load()
SRC_TEXT = SRC.read_text(encoding="utf-8")
ANSWER = json.loads(ftxt("claude_antwort.json"))
MOE_CSV = ftxt("ogd-smn_moe_t_now.csv")
VQ_CSV = ftxt("VQHA80.csv")
API_METAR = ftxt("api_metar.json")
API_TAF = ftxt("api_taf.json")
HOURLY = json.loads(ftxt("open_meteo_hourly.json"))["hourly"]
JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 4000 + b"\xff\xd9"
ENV_RUN = {"GITHUB_RUN_ID": "4711", "GITHUB_RUN_ATTEMPT": "1", "ANTHROPIC_API_KEY": "dummy-kein-echter-schluessel"}
T_RES = utc(2026, 12, 1, 13, 31)      # 14:31 Lokalzeit: Slot 14:30 fällig
T_E2E = utc(2026, 12, 1, 19, 25)      # 5 min nach den jüngsten MeteoSchweiz-Werten der Fixtures


# ── gestelltes Netz (requests) ───────────────────────────────────────────────
class Resp:
    def __init__(self, status=200, body=b"", headers=None):
        self.status_code = status
        self.content = body if isinstance(body, bytes) else str(body).encode("utf-8")
        self.headers = dict(headers or {})

    def json(self):
        return json.loads(self.content.decode("utf-8"))

    def raise_for_status(self):
        if self.status_code >= 400:
            raise RuntimeError("HTTP %d" % self.status_code)


class Net:
    """route(method, url) -> Resp, Ausnahme oder None (= Netz tot); jeder Abruf wird protokolliert."""

    def __init__(self, route):
        self.route, self.calls = route, []

    def get(self, url, timeout=None, headers=None, **kw):
        return self._do("GET", url, headers)

    def head(self, url, timeout=None, allow_redirects=None, headers=None, **kw):
        return self._do("HEAD", url, headers)

    def _do(self, method, url, headers):
        self.calls.append((method, url, (headers or {}).get("User-Agent")))
        v = self.route(method, url)
        if v is None:
            raise OSError("Netz tot: " + url)
        if isinstance(v, BaseException):
            raise v
        return v


NET = {"current": Net(lambda m, u: None)}
requests_mod = types.ModuleType("requests")
requests_mod.Session = lambda: NET["current"]


# ── gestellter Claude-Client (anthropic) ─────────────────────────────────────
class BadRequestError(Exception):
    pass


class APIStatusError(Exception):
    def __init__(self, message, status_code=500, typ="api_error"):
        super().__init__(message)
        self.status_code, self.type = status_code, typ


class Claude:
    """Antwortet mit `answer` (dict, Text oder Ausnahme); hält die Anfrage fest und was beim Aufruf in
    data/ai_status.json stand (Reserve vor dem Aufruf)."""

    def __init__(self, answer, usage=(42000, 5000), stop="end_turn"):
        self.answer, self.usage, self.stop = answer, usage, stop
        self.requests, self.reserve_seen = [], None
        outer = self

        class Messages:
            def stream(self, **params):
                return outer.manager(params)

        self.beta = NS(messages=Messages())
        self.messages = Messages()

    def manager(self, params):
        outer = self

        class Manager:
            def __enter__(self):
                outer.requests.append(params)
                outer.reserve_seen = json.loads(OUT.read_text(encoding="utf-8")) if OUT.is_file() else None
                if isinstance(outer.answer, BaseException):
                    raise outer.answer
                text = outer.answer if isinstance(outer.answer, str) else json.dumps(outer.answer, ensure_ascii=False)
                usage = NS(input_tokens=outer.usage[0], output_tokens=outer.usage[1], cache_creation_input_tokens=0,
                           cache_read_input_tokens=0)
                msg = NS(model="claude-opus-5-5", usage=usage, stop_reason=outer.stop, stop_details=NS(category="test"),
                         content=[NS(type="text", text=text)])
                return NS(get_final_message=lambda: msg, request_id="req_rauchtest_e2e")

            def __exit__(self, *exc):
                return False

        return Manager()


CLAUDE = {"current": None}
anthropic_mod = types.ModuleType("anthropic")
anthropic_mod.BadRequestError = BadRequestError
anthropic_mod.APIStatusError = APIStatusError
anthropic_mod.Timeout = lambda *a, **k: NS(a=a, k=k)
anthropic_mod.Anthropic = lambda **kw: CLAUDE["current"]
sys.modules["requests"] = requests_mod
sys.modules["anthropic"] = anthropic_mod


# ── Testgerüst ───────────────────────────────────────────────────────────────
def reset_data(files=None):
    """data/ leeren (und prüfen, dass es leer ist), dann die Dateien anlegen: name -> bytes | str | Objekt (JSON)."""
    DATA.mkdir(parents=True, exist_ok=True)
    for p in list(DATA.iterdir()):
        if p.is_file():
            p.unlink()
    assert not any(p.is_file() for p in DATA.iterdir()), "Testgerüst: data/ nicht leer"
    for name, content in (files or {}).items():
        if isinstance(content, bytes):
            raw = content
        elif isinstance(content, str):
            raw = content.encode("utf-8")
        else:
            raw = (json.dumps(content, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
        (DATA / name).write_bytes(raw)


def run_main(mod, argv, now, env=None, net=None, claude=None):
    """Ein Aufruf von main(argv) mit gestellter Uhr, Umgebung, Netz und Client."""
    mod.now_utc = lambda: now
    mod._request_started = False
    NET["current"] = net or Net(lambda m, u: None)
    CLAUDE["current"] = claude
    keys = ("GITHUB_RUN_ID", "GITHUB_RUN_ATTEMPT", "ANTHROPIC_API_KEY", "KI_KEY_SET")
    saved = {k: os.environ.get(k) for k in keys}
    for k in keys:
        os.environ.pop(k, None)
    os.environ.update(env or {})
    o, e = io.StringIO(), io.StringIO()
    with contextlib.redirect_stdout(o), contextlib.redirect_stderr(e):
        try:
            rc = mod.main(list(argv))
        except BaseException as ex:  # noqa: BLE001
            rc = "EXC %s: %s | %s" % (type(ex).__name__, ex, traceback.format_exc()[-700:])
    for k, v in saved.items():
        if v is None:
            os.environ.pop(k, None)
        else:
            os.environ[k] = v
    rec = None
    if OUT.is_file():
        try:
            rec = json.loads(OUT.read_text(encoding="utf-8"))
        except ValueError:
            rec = "UNLESBAR"
    return NS(rc=rc, out=o.getvalue(), err=e.getvalue(), rec=rec)


def quiet(fn, *args):
    """fn(*args) mit umgeleitetem stdout/stderr -> (Ergebnis, stderr)."""
    o, e = io.StringIO(), io.StringIO()
    with contextlib.redirect_stdout(o), contextlib.redirect_stderr(e):
        res = fn(*args)
    return res, e.getvalue()


def attempt_for(errors):
    """attempt() wie in run_briefing."""
    def attempt(label, fn, *args, default=None):
        try:
            return fn(*args)
        except Exception as e:  # noqa: BLE001
            errors.append(AB.clip("%s: %s: %s" % (label, type(e).__name__, e), 160))
            return default
    return attempt


# ── Eingaben des Ende-zu-Ende-Falls ──────────────────────────────────────────
CAM_AGES = {   # data-src (Schlüssel in data/cam-status.json) -> Bildalter in min
    "https://wsrv.nl/?url=roussis.ch/webcam/snapshot.jpg": 3,
    "https://wsrv.nl/?url=roussis.ch/webcam/snapshot2.jpg": 3,
    "https://wsrv.nl/?url=www.mahrer.ch%2Fcam%2FAlte%2520Br%25C3%25BCcke.jpg": 8,
    "https://wsrv.nl/?url=bussimmobilien.roundshot.com/cams/943/medium": 400,   # eingefroren (Nachtpause)
    "https://wsrv.nl/?url=baeumlihof.roundshot.com/cams/568/medium": 12,
    "https://wsrv.nl/?url=webcam.endenburg.info/aktuell_image.php": 5,
    "https://wsrv.nl/?url=flugplatzschupfart.roundshot.com/cams/632/medium": 7,
    "https://wsrv.nl/?url=www.lgh-platz.de/cam/cam61.jpg": 4,
    "https://wsrv.nl/?url=belchen.it-wms.com/panorama1_raw.jpg": 22,
    "https://wsrv.nl/?url=www.feldberger-hof.de/static/webcam/fh-webcam.jpg": 9,
    "https://wsrv.nl/?url=www.wetterstation-badenweiler.de/cam.jpg": 2,            # Abruf liefert HTTP 404
    "https://wsrv.nl/?url=passwang.roundshot.com/cams/1961/medium": 6,
    "https://wsrv.nl/?url=hotelweissenstein.roundshot.com/cams/726/medium": 6,
    "https://wsrv.nl/?url=fliegen.roundshot.com/cams/21/medium": 4,
    "https://wsrv.nl/?url=cam.afu-server.de/Klippeneck-CAM1.jpg": 11,
    "https://wsrv.nl/?url=images-webcams.windy.com/38/1406140938/current/original/1406140938.jpg": 14,
}


def cam_status(now):
    return {k: {"hash": "x", "lastChange": int((now - timedelta(minutes=a)).timestamp() * 1000), "source": "origin"}
            for k, a in CAM_AGES.items()}


def zone(name, lat, lon, start, end, d=0.01):
    """Gestelltes §-17-Gebiet im Aufbau eines dipul-Features: Quadrat um lat/lon, GND bis 762 m AGL."""
    ring = [[lon - d, lat - d], [lon + d, lat - d], [lon + d, lat + d], [lon - d, lat + d], [lon - d, lat - d]]
    return {"type": "Feature", "geometry": {"type": "Polygon", "coordinates": [ring]}, "properties": {
        "legal_ref": "§ 17, Abs. 1 LuftVO", "start_time": start, "end_time": end, "name": name, "generated_name_de": name,
        "lower_limit_altitude": 0, "lower_limit_unit": "M", "lower_limit_alt_ref": "AGL",
        "upper_limit_altitude": 762, "upper_limit_unit": "M", "upper_limit_alt_ref": "AGL"}}


def dipul(*extra):
    d = json.loads(ftxt("dipul_temp.json"))
    d["features"] = d["features"] + list(extra)
    return json.dumps(d, ensure_ascii=False)


def xc_files(update):
    f = json.loads(ftxt("xc_files.json"))
    for x in f:
        if x.get("isocode") == "DE":
            x["activation_update"] = update
    return json.dumps(f)


FREIBURG = zone("Testgebiet Freiburg (gestellt)", 47.99, 7.85, "2026-12-01T08:00:00Z", "2026-12-01T20:00:00Z")


def route_for(mod, now, edr=None, xc_update="2026-12-01T06:04:06Z", extra=None):
    """Netz des Ende-zu-Ende-Falls; extra: url -> Antwort überschreibt die Tabelle."""
    table = {
        mod.MOE_URL: Resp(200, MOE_CSV), mod.SMN_URL: Resp(200, VQ_CSV),
        mod.DWD_URLS[0][1]: Resp(200, fbin("dwd_tu_04175_now.zip")), mod.DWD_URLS[1][1]: Resp(200, fbin("dwd_rr_04175_now.zip")),
        mod.METAR_URL: Resp(200, API_METAR), mod.TAF_URL: Resp(200, API_TAF),
        mod.EDR_URL: Resp(200, edr if edr is not None else dipul(FREIBURG)),
        mod.HB_A_URL: Resp(200, ftxt("stetten_heuberg.html")),
        mod.HB_XC_API + "/files": Resp(200, xc_files(xc_update)),
        mod.HB_XC_API + "/data/932": Resp(200, ftxt("xc_data_932.json")),
        mod.HB_XC_API + "/activations/932": Resp(200, ftxt("xc_activations_932.json")),
    }
    table.update(extra or {})

    def route(method, url):
        if method == "HEAD":
            if url == "https://wtvpict.feratel.com/picture/35/3212.jpeg":
                return Resp(200, b"", {"Last-Modified": format_datetime(now - timedelta(minutes=5), usegmt=True)})
            return None
        if url.startswith("https://wsrv.nl/?url="):
            if "wetterstation-badenweiler" in url:
                return Resp(404, b"not found")
            return Resp(200, JPEG, {"Content-Type": "image/jpeg"})
        return table.get(url)

    return route


# ── Wetterstation am Platz (data/station.json, Format von scripts/fetch_station.py) ─────────────────────────
def st_sample(t, wind, d, d10=None, gust=None, temp=4.8, dew=2.2, hum=83, qfe=996.6):
    """Eine Meldung wie im Vertrag tests/station/fixtures/expected_station.json (Felder und Typen)."""
    return {"t_utc": t.isoformat(), "age_s": 60, "wind_kt": wind, "dir_deg": d, "dir10_deg": d10, "gust_kt": gust,
            "temp_c": temp, "dew_c": dew, "hum_pct": hum, "qfe_hpa": qfe, "qnh_rel_hpa": 1030.4}


def st_file(samples, problem=None):
    return {"schema_version": 1, "name": "Herten-Rheinfelden EDTR", "source": "ecowitt.net share", "samples": samples,
            "utc_offset": "3600", "problem": problem}


def st_e2e(now, **over):
    """Platzstation zum Lauf um now: drei Meldungen im Fenster (vor 1 min 40 s, 6 min 40 s und 11 min 40 s) und eine
    ältere (16 min 50 s, 15 min 10 s vor der jüngsten) mit Rückenwind auf 06, die nicht mehr zählt. over: Felder der
    jüngsten Meldung."""
    newest = dict(st_sample(now - timedelta(seconds=100), 6.0, 70, 65, 9.0), **over)
    return st_file([newest,
                    st_sample(now - timedelta(seconds=400), 5.0, 55, 60, 8.0, temp=4.9, dew=2.3),
                    st_sample(now - timedelta(seconds=700), 7.0, 80, 62, 11.0, temp=4.9, dew=2.3),
                    st_sample(now - timedelta(seconds=1010), 3.0, 200, 210, 4.0)])


def e2e_files(mod, now):
    return {"ai_status.json": "{}\n", "cam-status.json": cam_status(now), "dabs.json": fbin("dabs_20261201.json"),
            "metar_taf.json": fbin("expected_api.json"), "station.json": st_e2e(now),
            "open_meteo.json": {"schema_version": 1, "quelle": mod.OM_QUELLE, "skript": mod.om_code(),
                                "prognose": {"abgerufen_utc": "2026-12-01T19:00:00+00:00", "hourly": HOURLY}}}


def e2e_run(mod, answer, env=None):
    """--reserve um 14:31 Lokalzeit, dann der Lauf um 20:25 Lokalzeit im selben Workflow-Lauf (gleiche Run-ID)."""
    reset_data(e2e_files(mod, T_E2E))
    r1 = run_main(mod, ["--reserve"], T_RES, env=ENV_RUN)
    claude = Claude(answer)
    net = Net(route_for(mod, T_E2E))
    r2 = run_main(mod, [], T_E2E, env=env or ENV_RUN, net=net, claude=claude)
    return r1, r2, claude, net


EXPECTED_TITLES = ["EDTR – Windsack, Blick nach Süden", "EDTR – Blick nach Osten zur Piste", "Rheinfelden – Alte Rheinbrücke",
                   "Pratteln – Blick zum Dinkelberg", "Basel Bäumlihof – Dinkelberg", "Endenburg – Wiesental/Dinkelberg",
                   "Flugplatz Schupfart LSZI", "Hütten EDSF – Start Piste 11", "Belchen", "Feldberg Seebuck",
                   "Schauinsland (Bergstation)", "Badenweiler – Schwarzwald-Westrand", "Passwang", "Weissenstein",
                   "Flughafen Grenchen LSZG", "Klippeneck – Panorama", "Raichberg"]
EXPECTED_REGIONS = ["platz", "platz", "hochrhein", "hochrhein", "hochrhein", "hochrhein", "hochrhein", "suedschwarzwald",
                    "suedschwarzwald", "suedschwarzwald", "suedschwarzwald", "suedschwarzwald", "jura_mittelland",
                    "jura_mittelland", "jura_mittelland", "baar_alb", "baar_alb"]
# die acht neuen Kameras, am 02.12.2026 bei Tageslicht kalibriert (Texte wörtlich wie tests/fixtures/ki/kamera-texte.json,
# das prüft tests/ki-job.test.js am Quelltext)
NEW_CAMS = {"EDTR – Windsack, Blick nach Süden", "EDTR – Blick nach Osten zur Piste", "Rheinfelden – Alte Rheinbrücke",
            "Pratteln – Blick zum Dinkelberg", "Basel Bäumlihof – Dinkelberg", "Endenburg – Wiesental/Dinkelberg",
            "Badenweiler – Schwarzwald-Westrand", "Flughafen Grenchen LSZG"}
# Block der Platzstation im Lauf um 20:25 (st_e2e): Meldungen 20:23 070°/6, 20:18 055°/5, 20:13 080°/7 kt (die ältere
# 200°/3 kt liegt 15 min 10 s vor der jüngsten, ausserhalb des 12-min-Fensters). Handrechnung der Windzeile auf 062°:
# Gegenwind 6·cos 8° = 5,94, 5·cos 7° = 4,96, 7·cos 18° = 6,66 -> mindestens 4 kt (abgerundet); Seitenwind 0,84 rechts,
# 0,61 links, 2,16 rechts -> bis 2 kt von rechts; höchste Böe 11 kt mit dem ungünstigsten Winkel 18°: 3,40 -> 3 kt.
# QNH aus 996,6 hPa am Platz (ICAO, 282 m) = 1030,48 hPa, Möhlin 1029,5 hPa (0,98 hPa Abstand: geprüft).
PLATZ_E2E = ("Wetterstation der LSG Südwest am Platz (925 ft MSL; Momentanwerte, Abruf alle 5 min), jüngste Meldung 20:23 "
             "Lokalzeit (vor 2 min); Meldungen der letzten 10 min: 20:23 070°/6 kt, 20:18 055°/5 kt, 20:13 080°/7 kt; "
             "Richtung im 10-min-Mittel 065°; höchste Böe 11 kt; Temperatur 4,8 °C; Taupunkt 2,2 °C (Spreizung 2,6 K); "
             "Feuchte 83 %; QNH 1030,5 hPa (aus dem Platzdruck, geprüft gegen Möhlin), Tendenz in Möhlin +1,0 hPa in 3 h; "
             "Niederschlag in Möhlin (9,8 km östlich) bis 20:20: letzte 10 min 0,0 mm, letzte 60 min 0,0 mm.\n"
             "Piste 06/24 (062°/242° rechtweisend), vom Programm aus den Meldungen am Platz gerechnet (verbindlich): "
             "Gegenwind mindestens 4 kt auf Piste 06 (kleinster von 3 Werten), Seitenwind bis 2 kt von rechts (grösster "
             "Wert), mit der höchsten Böe (11 kt) Seitenwind bis 3 kt.")
# Block von Möhlin (Rückfall), unverändert seit Etappe 2 (Handrechnung 137°/3 kt, Böe 5 kt)
MOE_E2E = ("Wetterstation MeteoSchweiz Möhlin (MOE, 1.125 ft MSL, 9,8 km östlich von EDTR im Rheintal; Wind auf 10-m-Mast, "
           "am Platz kann der Wind abweichen), Zehnminutenwerte, Messung 20:20 Lokalzeit (vor 5 min): Wind 10-min-Mittel "
           "137°/3 kt; Böenspitze (1 s) dieser 10 min 5 kt; Temperatur 4,6 °C; Taupunkt 2,6 °C (Spreizung 2,0 K); "
           "Feuchte 87 %; QNH 1029,5 hPa, Tendenz +1,0 hPa in 3 h; Niederschlag bis 20:20: letzte 10 min 0,0 mm, "
           "letzte 60 min 0,0 mm.\nPiste 06/24 (062°/242° rechtweisend), vom Programm aus dem Wind Möhlin gerechnet "
           "(verbindlich): auf Piste 06 Gegenwind 1 kt, Seitenwind 3 kt von rechts; mit der Böenspitze 5 kt Gegenwind "
           "1 kt, Seitenwind 5 kt von rechts.")
PISTE_PLATZ = "Piste 06/24 (062°/242° rechtweisend), vom Programm aus den Meldungen am Platz gerechnet (verbindlich): "


# ── Fälle ────────────────────────────────────────────────────────────────────
def fall_konstanten(M):
    check("Konstanten: Deckel 40 USD, Slots 07:30/11:00/14:30, SA + 20 min, 3 Versuche, Reserve 0,40, Opus 5.5",
          M.MONTHLY_BUDGET_USD == 40.0 and M.FIXED_SLOTS == ((7, 30), (11, 0), (14, 30)) and M.SLOT_MIN_AFTER_SUNRISE == 20
          and M.SUNRISE_OFFSET_MIN is None and M.MAX_ATTEMPTS_PER_DAY == 3 and M.RESERVE_USD == 0.40
          and M.MODEL == "claude-opus-5-5" and M.PRICE_OPUS_5_5 == (4.0, 20.0, 5.0, 0.2),
          (M.MONTHLY_BUDGET_USD, M.FIXED_SLOTS, M.SLOT_MIN_AFTER_SUNRISE, M.MODEL))
    check("Platz: Europe/Berlin, 47.56/7.7483, 925 ft, User-Agent EDTR, DABS-Parser 2",
          str(M.TZ) == "Europe/Berlin" and (M.LAT, M.LON) == (47.56, 7.7483) and M.ELEV_FT == 925
          and M.UA == "EDTR-Webcams-Dashboard/1.0 (+https://edtr.strowa.ch/)" and M.DABS_PARSER == 2,
          (str(M.TZ), M.LAT, M.LON, M.UA))
    check("METAR LFSB, LSZH, LSZG, LSZB in einem Abruf; TAF LFSB",
          [s[0] for s in M.METAR_STATIONS] == ["LFSB", "LSZH", "LSZG", "LSZB"]
          and M.METAR_URL == "https://aviationweather.gov/api/data/metar?ids=LFSB,LSZH,LSZG,LSZB&format=json"
          and M.TAF_URL == "https://aviationweather.gov/api/data/taf?ids=LFSB&format=json", M.METAR_URL)
    check("17 Kameras in fester Reihenfolge mit den vorgegebenen Regionen",
          M.CAM_TITLES == EXPECTED_TITLES and [c["region"] for c in M.CAMS] == EXPECTED_REGIONS and M.REGIONS == [
              "platz", "hochrhein", "suedschwarzwald", "jura_mittelland", "baar_alb"], M.CAM_TITLES)
    vermerk = [c["title"] for c in M.CAMS if "vorlaeufig" in c or "Vorläufige Beschreibung" in c["desc"]
               or "nicht bei Tageslicht" in c["desc"]]
    check("bei Tageslicht kalibriert: keine Kamera mehr mit dem Vermerk «vorläufig» (Feld, Beschreibung), keine Konstante "
          "VORLAEUFIG, kein Prompt-Abschnitt dazu",
          not vermerk and not hasattr(M, "VORLAEUFIG") and "Vorläufige Beschreibung" not in M.SYSTEM_BRIEFING
          and "nicht bei Tageslicht" not in M.SYSTEM_BRIEFING, vermerk)
    descs = "\n".join(c["desc"] for c in M.CAMS)
    alt = "\n".join(c["desc"] for c in M.CAMS if c["title"] not in NEW_CAMS)
    check("Kamerabeschreibungen: Höhen in ft, keine Höhe in m MSL (die aus EDSF ganz ohne «m über» und «m)»; die kalibrierten "
          "mit Strecken in m und «4 m über Grund»), kein Wort zur Thermik",
          not re.search(r"\d\s?m\s?(?:A?MSL|ü\.\s?M\.)", descs) and not re.search(r"\d\s?m\s?(?:MSL|über|\))", alt)
          and "hermik" not in descs and " ft" in descs,
          re.findall(r".{20}\d\s?m\s?(?:MSL|über|\)).{5}", alt))
    form = [c["title"] for c in M.CAMS
            if [l[:9] for l in c["desc"].split("\n")[-2:]] != ["Taugt für", "Eigenheit"]
            or sum(l.startswith("Taugt für") for l in c["desc"].split("\n")) != 1
            or sum(l.startswith("Eigenheiten: ") for l in c["desc"].split("\n")) != 1
            or (c["title"] in NEW_CAMS and "\nTaugt für: " not in c["desc"])]
    check("jede Beschreibung endet mit je einer Zeile «Taugt für» und «Eigenheiten: » (die acht kalibrierten mit «Taugt für: »); "
          "Prompt «2.400 ft über Basel»",
          not form and "Eine Schicht 2.400 ft über Basel liegt rund 2.350 ft über dem Platz." in M.SYSTEM_BRIEFING, form)
    schema = json.dumps(M.BRIEFING_SCHEMA, ensure_ascii=False)
    sky = M.BRIEFING_SCHEMA["properties"]["himmel"]["properties"]
    check("Schema: Himmel-Höhen als …_ft, keine Thermik, Briefing nur headline/text/lage",
          list(sky) == ["bedeckung_achtel", "wolkenbasis_ft", "basis_quelle", "sicht", "sicht_km", "nebel",
                        "nebel_obergrenze_ft", "schneegrenze_ft", "niederschlag", "regionen"]
          and list(M.BRIEFING_SCHEMA["properties"]["briefing"]["properties"]) == ["headline", "text", "lage"]
          and "hermik" not in schema and '_m"' not in schema, list(sky))
    bad = []

    def walk(o, path="$"):
        if isinstance(o, dict):
            if o.get("type") == "object" and o.get("additionalProperties") is not False:
                bad.append(path)
            for k, v in o.items():
                walk(v, path + "." + k)
        elif isinstance(o, list):
            for i, v in enumerate(o):
                walk(v, "%s[%d]" % (path, i))

    walk(M.BRIEFING_SCHEMA)
    check("Schema: jedes Objekt mit additionalProperties false (structured outputs)", not bad, bad)
    p = M.SYSTEM_BRIEFING
    want = ["925 ft MSL", "Motorflugpiloten der LSG Südwest", "Möhlin", "Piste 06/24", "TAF Basel-Mulhouse",
            "Schreibe nie eine Höhe in Metern", '"schlecht" heisst nicht fliegbar',
            "Sichtflug am Platz ist derzeit nicht möglich", "deutscher Schreibweise", "(ss statt ß)",
            "um 7:30 Uhr (frühestens 20 Minuten nach Sonnenaufgang), um 11 Uhr und um 14:30 Uhr",
            "Wetterstation der LSG Südwest am Platz mit Momentanwerten", "ist der Wind am Platz gemessen",
            "Nur wenn statt der Platzstation die Station Möhlin bei den Messwerten steht (Ersatz)",
            "Temperatur, Taupunkt und Spreizung am Platz nimmst du von der Wetterstation am Platz"]
    check("Prompt: Motorflug EDTR, ft, Möhlin mit Windzeile, TAF Basel, kein Abschnitt zu vorläufigen Kameras, ss, kein Wort "
          "zur Thermik",
          "hermik" not in p and "§" not in p.replace("§ 17", "") and p.count("ß") == 1 and all(w in p for w in want)
          and "Vermerk" not in p and "Tageslicht" not in p,
          [w for w in want if w not in p] + (["Thermik"] if "hermik" in p else []))


def slot_local(M, d):
    s, rise, sset = M.slots_for(d)
    return [(lab, t.astimezone(BERLIN).strftime("%H:%M")) for lab, t in s], rise, sset


def fall_slots(M):
    s, rise, _ = slot_local(M, date(2027, 6, 21))
    check("Sommer 21.06.2027: Slots 07:30, 11:00, 14:30 Lokalzeit (Aufgang 05:31)",
          s == [("07:30", "07:30"), ("11:00", "11:00"), ("14:30", "14:30")]
          and rise.astimezone(BERLIN).strftime("%H:%M") == "05:31", (s, rise))
    s, rise, _ = slot_local(M, date(2026, 12, 21))
    check("Winter 21.12.2026: erster Slot 08:35 (Aufgang 08:14 + 20 min, auf 5 min aufgerundet), dann 11:00, 14:30",
          s == [("07:30", "08:35"), ("11:00", "11:00"), ("14:30", "14:30")]
          and rise.astimezone(BERLIN).strftime("%H:%M") == "08:14", (s, rise))
    s, _, _ = slot_local(M, date(2026, 12, 1))
    check("01.12.2026: erster Slot 08:20 (Aufgang 07:55 + 20 min)", s[0] == ("07:30", "08:20") and len(s) == 3, s)
    utc_of = lambda d: [t.astimezone(UTC).strftime("%H:%M") for _, t in M.slots_for(d)[0]]   # noqa: E731
    check("Umstellung auf Sommerzeit: 27.03.2027 Slots 06:30/10:00/13:30 UTC, 28.03.2027 05:40/09:00/12:30 UTC",
          utc_of(date(2027, 3, 27)) == ["06:30", "10:00", "13:30"] and utc_of(date(2027, 3, 28)) == ["05:40", "09:00", "12:30"],
          (utc_of(date(2027, 3, 27)), utc_of(date(2027, 3, 28))))
    check("Umstellung auf Winterzeit: 24.10.2026 06:25/09:00/12:30 UTC (08:25 Sommerzeit), 25.10.2026 06:30/10:00/13:30 UTC",
          utc_of(date(2026, 10, 24)) == ["06:25", "09:00", "12:30"] and utc_of(date(2026, 10, 25)) == ["06:30", "10:00", "13:30"],
          (utc_of(date(2026, 10, 24)), utc_of(date(2026, 10, 25))))
    odd = []
    d = date(2027, 1, 1)
    while d.year == 2027:
        s, rise, _ = slot_local(M, d)
        early = rise + timedelta(minutes=20)
        first = datetime.strptime(d.isoformat() + " " + s[0][1], "%Y-%m-%d %H:%M").replace(tzinfo=BERLIN)
        if ([x[0] for x in s] != ["07:30", "11:00", "14:30"] or s[1][1] != "11:00" or s[2][1] != "14:30"
                or first < early or first - early >= timedelta(minutes=5) and s[0][1] != "07:30" or s[0][1] < "07:30"
                or int(s[0][1][3:]) % 5):
            odd.append((d.isoformat(), s))
        d += timedelta(days=1)
    check("ganzes Jahr 2027: drei Slots je Tag, erster = max(07:30, Aufgang + 20 min auf 5 min), dann 11:00 und 14:30",
          not odd, odd[:5])

    def due(now, prev=None):
        return M.briefing_due(prev or {}, now)[0]

    att = lambda t: {"attempted_at_utc": t.isoformat()}   # noqa: E731
    check("fällig ab Slotbeginn: 01.12.2026 07:19:59 UTC nein, 07:20:00 ja (Sonnenaufgang + 20 min)",
          not due(utc(2026, 12, 1, 7, 19, 59)) and due(utc(2026, 12, 1, 7, 20)), None)
    check("fällig ab Slotbeginn: 21.06.2027 05:29:59 UTC nein, 05:30:00 ja (07:30 Sommerzeit)",
          not due(utc(2027, 6, 21, 5, 29, 59)) and due(utc(2027, 6, 21, 5, 30)), None)
    check("fällig ab Slotbeginn an den Umstellungstagen: 28.03.2027 05:40, 25.10.2026 06:30, 24.10.2026 06:25 UTC",
          not due(utc(2027, 3, 28, 5, 39, 59)) and due(utc(2027, 3, 28, 5, 40)) and not due(utc(2026, 10, 25, 6, 29, 59))
          and due(utc(2026, 10, 25, 6, 30)) and not due(utc(2026, 10, 24, 6, 24, 59)) and due(utc(2026, 10, 24, 6, 25)), None)
    p = att(utc(2027, 3, 28, 5, 40))
    check("11:00-Slot am 28.03.2027 (09:00 UTC) nach dem Morgenversuch: 08:59:59 nein, 09:00:00 ja",
          not due(utc(2027, 3, 28, 8, 59, 59), p) and due(utc(2027, 3, 28, 9, 0), p), None)
    p = att(utc(2026, 12, 1, 10, 0, 30))
    check("14:30-Slot am 01.12.2026: 13:29:59 nein, 13:30 ja, 20 min später noch pünktlich, danach nachgeholt",
          not due(utc(2026, 12, 1, 13, 29, 59), p) and due(utc(2026, 12, 1, 13, 30), p) and due(utc(2026, 12, 1, 13, 50), p)
          and "made up late" in M.briefing_due(p, utc(2026, 12, 1, 13, 51))[1], None)
    check("versäumter Slot nach Sonnenuntergang (16:40) nicht nachgeholt; versuchter Slot nicht wiederholt",
          not due(utc(2026, 12, 1, 15, 45), p) and not due(utc(2026, 12, 1, 13, 40), att(utc(2026, 12, 1, 13, 30))), None)
    p = att(utc(2027, 6, 20, 12, 30))
    check("versäumter 07:30-Slot: um 07:59 UTC nachgeholt (11:00 noch 61 min weg), um 08:01 nicht mehr (59 min)",
          due(utc(2027, 6, 21, 7, 59), p) and not due(utc(2027, 6, 21, 8, 1), p), None)


def fall_check_ausgabe(M):
    reset_data({"ai_status.json": "{}\n"})
    r1 = run_main(M, ["--check"], utc(2026, 12, 1, 13, 30))
    r2 = run_main(M, ["--check"], utc(2026, 12, 1, 13, 29))
    check("--check schreibt genau «due=true» bzw. «due=false» (für $GITHUB_OUTPUT), Grund im Fehlerkanal, Exit 0",
          (r1.rc, r1.out, r2.rc, r2.out) == (0, "due=true\n", 0, "due=false\n") and "slot 14:30 due" in r1.err
          and OUT.read_bytes() == b"{}\n", (r1, r2))


def fall_jahreslauf(M):
    rec, per_day, wrong = {}, {}, []
    d = date(2027, 1, 1)
    while d.year == 2027:
        t = datetime(d.year, d.month, d.day, 5, 0, tzinfo=BERLIN).astimezone(UTC)
        end = datetime(d.year, d.month, d.day, 21, 55, tzinfo=BERLIN).astimezone(UTC)
        while t <= end:
            due, reason, slot = M.briefing_due(rec, t)
            if due:
                if M.slot_start(slot, t) != t:
                    wrong.append((t.isoformat(), slot, reason))
                M.reserve(rec, t, "jahr", slot)
                M.settle(rec, t, 0.30)
                per_day.setdefault(d, []).append(slot)
            t += timedelta(minutes=5)
        d += timedelta(days=1)
    bad = {k.isoformat(): v for k, v in per_day.items() if v != ["07:30", "11:00", "14:30"]}
    check("Jahreslauf 2027 im 5-min-Takt 05:00–21:55: an allen 365 Tagen genau 3 Versuche (07:30, 11:00, 14:30)",
          len(per_day) == 365 and not bad, (len(per_day), list(bad.items())[:3]))
    check("Jahreslauf: jeder Versuch genau zum Slotbeginn, Monatskosten unter dem Deckel",
          not wrong and rec["stats"]["cost_month_usd"] <= 40.0, (wrong[:3], rec.get("stats")))


def fall_deckel(M):
    now = utc(2026, 12, 2, 10, 0)

    def due_at(cost):
        return M.briefing_due({"stats": {"month": "2026-12", "cost_month_usd": cost, "date": "2026-12-02",
                                         "attempts_today": 0, "cost_today_usd": 0.0}}, now)

    a, b, c = due_at(39.99), due_at(40.0), due_at(40.01)
    check("Deckel 40 USD: bei 39,99 fällig, ab 40,00 nicht mehr («monthly budget reached»)",
          a[0] and not b[0] and not c[0] and "monthly budget reached" in b[1], (a, b, c))
    prev = {"stats": {"month": "2026-12", "cost_month_usd": 39.7, "date": "2026-12-02", "attempts_today": 1,
                      "cost_today_usd": 0.3}}
    M.reserve(prev, now, "k", "11:00")
    d = M.briefing_due(prev, utc(2026, 12, 2, 13, 30))
    check("Deckel: die Reserve (0,40 USD) über 40 hinaus sperrt den nächsten Slot",
          not d[0] and "budget" in d[1] and prev["stats"]["cost_month_usd"] == 40.1
          and prev["stats"]["budget_month_usd"] == 40.0, (d, prev["stats"]))
    check("Deckel: im neuen Monat wieder fällig", M.briefing_due(prev, utc(2027, 1, 4, 10, 0))[0], None)
    reset_data({"ai_status.json": {"stats": {"month": "2026-12", "cost_month_usd": 40.0, "attempts_month": 90,
                                             "date": "2026-12-02", "cost_today_usd": 0.0, "attempts_today": 0}}})
    claude = Claude(ANSWER)
    r1 = run_main(M, ["--check"], now)
    r2 = run_main(M, [], now, env={"ANTHROPIC_API_KEY": "dummy"}, claude=claude)
    check("Deckel erreicht: --check «due=false», ein Lauf ohne Reserve ruft Claude nicht auf und schreibt nichts",
          r1.out == "due=false\n" and "budget" in r1.err and r2.rc == 0 and "nothing due" in r2.out and not claude.requests
          and r2.rec["stats"]["cost_month_usd"] == 40.0 and "ok" not in r2.rec, (r1, r2.out, r2.rec))


def fall_reserve(M):
    reset_data({"ai_status.json": "{}\n"})
    r = run_main(M, ["--reserve"], T_RES, env=ENV_RUN)
    rec = r.rec if isinstance(r.rec, dict) else {}
    st = rec.get("stats") or {}
    check("--reserve: Exit 0, Versuch vor dem Aufruf gebucht und geschrieben (Slot 14:30, 0,40 USD, Run 4711.1)",
          r.rc == 0 and rec.get("slot") == "14:30" and rec.get("reserved_run") == "4711.1" and rec.get("ok") is False
          and st.get("reserved_usd") == 0.4 and st.get("cost_month_usd") == 0.4 and st.get("attempts_today") == 1
          and rec.get("attempted_at_utc") == "2026-12-01T13:31:00+00:00", (r.rc, rec, r.err))
    before = OUT.read_bytes()
    r2 = run_main(M, ["--reserve"], T_RES + timedelta(minutes=5), env=ENV_RUN)
    check("--reserve zum zweiten Mal im selben Slot: Exit 1, nichts gebucht", r2.rc == 1 and OUT.read_bytes() == before
          and "already attempted" in r2.err, (r2.rc, r2.err))
    reset_data({"ai_status.json": "{}\n"})
    r3 = run_main(M, ["--reserve"], utc(2026, 12, 1, 6, 0), env=ENV_RUN)
    check("--reserve ohne fälligen Slot: Exit 1, Datei unverändert", r3.rc == 1 and OUT.read_bytes() == b"{}\n", (r3.rc, r3.err))
    reset_data({"ai_status.json": b"{kaputt"})
    claude = Claude(ANSWER)
    r4 = run_main(M, ["--check"], T_RES)
    r5 = run_main(M, ["--reserve"], T_RES, env=ENV_RUN)
    r6 = run_main(M, [], T_RES, env=ENV_RUN, claude=claude)
    check("unlesbare Statusdatei: due=false, keine Reserve, kein Aufruf, Datei bleibt",
          r4.out == "due=false\n" and r5.rc == 1 and r6.rc == 1 and not claude.requests
          and OUT.read_bytes() == b"{kaputt", (r4.out, r5.rc, r6.rc))
    # von Hand gestartet (ohne Reserve-Schritt, ohne Run-ID): bucht und schreibt selbst, bevor Claude aufgerufen wird
    reset_data(e2e_files(M, T_RES))
    claude = Claude(ANSWER)
    r7 = run_main(M, [], T_RES, env={"ANTHROPIC_API_KEY": "dummy"}, net=Net(route_for(M, T_RES)), claude=claude)
    seen = claude.reserve_seen or {}
    check("Lauf ohne Reserve-Schritt: Reserve steht vor dem Aufruf in data/ai_status.json, danach ok",
          len(claude.requests) == 1 and (seen.get("stats") or {}).get("reserved_usd") == 0.4
          and seen.get("ok") is False and (seen.get("stats") or {}).get("attempts_today") == 1
          and isinstance(r7.rec, dict) and r7.rec.get("ok") is True and r7.rc == 0, (seen, r7.rc, r7.err[-400:]))
    # Kosten je Ausgang des Aufrufs
    outcomes = {}
    for label, claude, env in (
            ("400", Claude(APIStatusError("bad request", 400, "invalid_request_error")), ENV_RUN),
            ("529", Claude(APIStatusError("overloaded", 529, "overloaded_error")), ENV_RUN),
            ("refusal", Claude(ANSWER, stop="refusal"), ENV_RUN),
            ("ohne_schluessel", Claude(ANSWER), {"GITHUB_RUN_ID": "4711", "GITHUB_RUN_ATTEMPT": "1"})):
        reset_data(e2e_files(M, T_E2E))
        run_main(M, ["--reserve"], T_RES, env=ENV_RUN)
        r8 = run_main(M, [], T_E2E, env=env, net=Net(route_for(M, T_E2E)), claude=claude)
        rec8 = r8.rec if isinstance(r8.rec, dict) else {}
        outcomes[label] = (r8.rc, (rec8.get("stats") or {}).get("cost_month_usd"), rec8.get("ok"), rec8.get("error"),
                           len(claude.requests))
    o = outcomes
    check("Kosten: HTTP 400 nicht verrechnet (0), 529 Reserve bleibt (0,40), Ablehnung verrechnet (0,268), ohne Schlüssel 0",
          o["400"][:3] == (1, 0.0, False) and o["529"][:3] == (1, 0.4, False) and o["refusal"][:3] == (1, 0.268, False)
          and o["ohne_schluessel"][:3] == (1, 0.0, False) and o["ohne_schluessel"][4] == 0
          and "ANTHROPIC_API_KEY" in (o["ohne_schluessel"][3] or "") and "abgelehnt" in (o["refusal"][3] or ""), o)


def fall_e2e(M):
    r1, r2, claude, net = e2e_run(M, ANSWER)
    rec = r2.rec if isinstance(r2.rec, dict) else {}
    check("Ende zu Ende: --reserve um 14:31, Lauf um 20:25 mit gestellter Antwort: Exit 0, ok, ein Aufruf",
          r1.rc == 0 and r2.rc == 0 and rec.get("ok") is True and len(claude.requests) == 1, (r1.rc, r2.rc, r2.err[-600:]))
    seen = claude.reserve_seen or {}
    check("Ende zu Ende: beim Aufruf stand die Reserve des Laufs schon in data/ai_status.json (push first, pay second)",
          seen.get("reserved_run") == "4711.1" and (seen.get("stats") or {}).get("reserved_usd") == 0.4
          and seen.get("ok") is False, seen)
    try:
        exp = json.loads((REPO / "tests" / "fixtures" / "ki" / "aus_skript.json").read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        exp = {"FEHLT": str(e)}
    diff = sorted(k for k in set(exp) | set(rec) if exp.get(k) != rec.get(k))
    if diff:
        EXTRA["record"] = OUT.read_text(encoding="utf-8") if OUT.is_file() else ""
    check("Vertrag: Datensatz gleich tests/fixtures/ki/aus_skript.json (sonst den angezeigten Inhalt übernehmen)",
          not diff, [(k, rec.get(k)) for k in diff][:4])
    raw = json.dumps(rec, ensure_ascii=False)
    check("Datensatz ohne Thermik-Felder und ohne Höhen in m («m MSL»), Himmel-Höhen in …_ft",
          "hermik" not in raw and not re.search(r"m MSL", raw) and "wolkenbasis_ft" in rec.get("himmel", {})
          and not any(k.endswith("_m") for k in rec.get("himmel", {})) and list(rec.get("open_meteo", {})) == ["prognose"],
          re.findall(r".{30}m MSL", raw))
    p = claude.requests[0] if claude.requests else {}
    content = p.get("messages", [{}])[0].get("content", []) if p else []
    texts = "\n".join(c.get("text", "") for c in content if c.get("type") == "text")
    images = [c for c in content if c.get("type") == "image"]
    check("Anfrage: Opus 5.5, Prompt und Schema des Skripts, 15 Bilder, Ausweich-Beta",
          p.get("model") == "claude-opus-5-5" and p.get("system") == M.SYSTEM_BRIEFING and len(images) == 15
          and p.get("output_config", {}).get("format", {}).get("schema") == M.BRIEFING_SCHEMA
          and p.get("betas") == [M.FALLBACK_BETA], (p.get("model"), len(images)))
    check("Kontext: Wetterstation am Platz mit Windzeile aus den Meldungen (Handrechnung), Regen und QNH-Vergleich aus "
          "Möhlin; kein eigener Möhlin-Block und kein Vorbehalt «am Platz kann der Wind abweichen»",
          PLATZ_E2E in texts and MOE_E2E not in texts and "am Platz kann der Wind abweichen" not in texts
          and rec.get("inputs", {}).get("station") == "platz",
          texts[texts.find("Wetterstation"):texts.find("Wetterstation") + 900])
    want = ["DWD-Station Rheinfelden (Baden) (930 ft MSL, 1,8 km östlich, Platzhöhe", "Messung 19:20 Lokalzeit (vor 65 min)",
            "METAR Basel-Mulhouse LFSB (Platzhöhe 885 ft MSL", "TAF Basel-Mulhouse LFSB", "Lokalzeit = UTC + 1 h",
            "METAR Bern-Belp LSZB (Platzhöhe 1.674 ft MSL", "Testgebiet Freiburg (gestellt): 01.12. 09:00–21:00; GND bis 762 m AGL",
            "DABS Schweiz für Di 01.12. (Version 4, herausgegeben 15:45 LT): keine weiteren Einträge im Filter (Nordschweiz, Jura und Mittelland).",
            "Prognose Open-Meteo für EDTR (925 ft MSL), abgerufen vor 25 min um 20:00 Lokalzeit",
            "Wind ~5.000 ft MSL", "Regenwahrscheinlichkeit der nächsten 3 Stunden (Open-Meteo): höchstens 0 %."]
    check("Kontext: DWD, METAR (4), TAF, dipul, DABS, Prognose in ft, Regenwahrscheinlichkeit",
          all(w in texts for w in want), [w for w in want if w not in texts])
    shown = (rec.get("inputs") or {}).get("kameras") or []
    kalib = [c for c in M.CAMS if c["title"] in NEW_CAMS and c["title"] in shown]
    check("Kontext: kein Wort zur Thermik, keine Höhe in m MSL; die 6 gezeigten kalibrierten Kameras je einmal mit Titel, Region "
          "und Beschreibung, ohne Vermerk «Vorläufige Beschreibung»",
          "hermik" not in texts and not re.search(r"\d\s?m MSL", texts) and len(kalib) == 6
          and all(texts.count("%s (Region: %s)\n%s\nBildalter: " % (c["title"], c["region"], c["desc"])) == 1 for c in kalib)
          and "Vorläufige Beschreibung" not in texts and "nicht bei Tageslicht" not in texts, [c["title"] for c in kalib])
    gets = [c for c in net.calls if c[0] == "GET"]
    wsrv = [c[1] for c in gets if c[1].startswith("https://wsrv.nl/")]
    bust = "%3Fv%3D" + str(int(T_E2E.timestamp())) + "&"
    platz = [u for u in wsrv if u.startswith("https://wsrv.nl/?url=roussis.ch%2Fwebcam%2Fsnapshot")]
    check("Bilder: Cache-Buster in der Quelladresse, Ausschnitte (Schupfart wie EDSF, neue wie data-crop), beide Platzkameras "
          "als ganzes Bild (nie der Ausschnitt der Windsack-Karte), Schauinsland über origin, eingefrorenes Bild nicht abgerufen",
          len(wsrv) == 16 and all(bust in u for u in wsrv)
          and any("flugplatzschupfart" in u and "&cx=520&cy=0&cw=1380&ch=450&precrop&" in u for u in wsrv)
          and any("baeumlihof" in u and "&cx=500&cy=0&cw=800&ch=450&precrop&" in u for u in wsrv)
          and any("fliegen.roundshot.com" in u and "&cx=150&cy=0&cw=800&ch=450&precrop&" in u for u in wsrv)
          and len(platz) == 2 and all(u.endswith("&w=1024&h=1024&fit=inside&output=jpg&q=80") for u in platz)
          and not any("cw=1280" in u for u in wsrv)
          and any(u.startswith("https://wsrv.nl/?url=wtvpict.feratel.com%2Fpicture%2F35%2F3212.jpeg%3Fv%3D") for u in wsrv)
          and not any("bussimmobilien" in u for u in wsrv), wsrv[:3])
    check("alle Abrufe mit dem User-Agent EDTR", all(c[2] == M.UA for c in net.calls), [c for c in net.calls if c[2] != M.UA][:2])


METER_ANSWER = json.loads(json.dumps(ANSWER))
METER_ANSWER["briefing"]["text"] = "Wind (Möhlin) 137°/3 kt. Bedeckt, Basis 1.200 m MSL."
METER_ANSWER["himmel"]["regionen"][0]["zustand"] = "Untergrenze rund 300 m über Platz."


def fall_meter(M):
    hit = ["Basis 1.200 m MSL", "Basis 1200m MSL", "Höhen ab 1.400 m AMSL", "rund 300 m über Platz", "rund 30 m unter Platz",
           "Obergrenze 900 m ü. M.", "1.200 Meter über Meer"]
    miss = ["Basis 3.500 ft MSL", "Sicht 800 m", "Sicht 200 m. Nebel", "Sicht 5 km über dem Rhein", "2 mm über Nacht", "FL100",
            "1013 hPa", "200 m entfernt"]
    w_hit = [M.meter_warnings([("text", s)]) for s in hit]
    w_miss = [M.meter_warnings([("text", s)]) for s in miss]
    check("Meter-Kontrolle: «m MSL», «m AMSL», «m über/unter», «m ü. M.», «Meter über» erkannt; ft, Sicht in m, mm, km nicht",
          all(len(w) == 1 and w[0].startswith("Warnung: Höhe in Metern in text: «") for w in w_hit)
          and not any(w_miss), (w_hit, w_miss))
    r1, r2, claude, _ = e2e_run(M, METER_ANSWER)
    rec = r2.rec if isinstance(r2.rec, dict) else {}
    kor = rec.get("korrekturen") or []
    check("Meter-Kontrolle im Lauf: Warnung in korrekturen und im Fehlerkanal, Text bleibt unverändert (nicht umgerechnet)",
          r2.rc == 0 and rec.get("ok") is True and len([k for k in kor if k.startswith("Warnung: Höhe in Metern")]) == 2
          and "in text: «" in " ".join(kor) and "in regionen[platz]: «" in " ".join(kor)
          and "warning: Warnung: Höhe in Metern in text" in r2.err
          and rec.get("briefing", {}).get("text") == "Wind (Möhlin) 137°/3 kt. Bedeckt, Basis 1.200 m MSL.", (kor, r2.err[-300:]))


def fall_station(M):
    now = T_E2E
    rt = {M.MOE_URL: Resp(200, MOE_CSV), M.SMN_URL: Resp(200, VQ_CSV)}
    errors = []
    (txt, src), _ = quiet(M.station_inputs, Net(lambda m, u: rt.get(u)), now, errors)
    check("Station Möhlin: Quelle moe, Messung 20:20 (vor 5 min), Kopf mit Lage und Hinweis auf den Wind am Platz",
          src == "moe" and not errors and txt.startswith("Wetterstation MeteoSchweiz Möhlin (MOE, 1.125 ft MSL, 9,8 km östlich "
                                                          "von EDTR im Rheintal; Wind auf 10-m-Mast, am Platz kann der Wind abweichen)")
          and "Messung 20:20 Lokalzeit (vor 5 min)" in txt and "QNH 1029,5 hPa, Tendenz +1,0 hPa in 3 h" in txt, (src, errors, txt))
    vq_ohne_moe = "\n".join(l for l in VQ_CSV.splitlines() if not l.startswith("MOE;")) + "\n"
    rt2 = {M.MOE_URL: Resp(404, b""), M.SMN_URL: Resp(200, vq_ohne_moe)}
    errors = []
    (txt, src), _ = quiet(M.station_inputs, Net(lambda m, u: rt2.get(u)), now, errors)
    bas = ("Ersatzquelle MeteoSchweiz Basel/Binningen (BAS, 1.035 ft MSL, 12,5 km westlich von EDTR auf einer Anhöhe; Möhlin "
           "liefert derzeit keine aktuellen Werte, am Platz kann der Wind deutlich abweichen), Zehnminutenwerte, Messung 20:20 "
           "Lokalzeit (vor 5 min): Wind 10-min-Mittel 237°/1 kt; Böenspitze (1 s) dieser 10 min 1 kt; Temperatur 4,6 °C; "
           "Taupunkt 2,8 °C (Spreizung 1,8 K); Feuchte 88 %; QNH 1029,4 hPa; Niederschlag bis 20:20: letzte 10 min 0,0 mm.\n"
           "Piste 06/24 (062°/242° rechtweisend), vom Programm aus dem Wind Basel/Binningen gerechnet (verbindlich): auf "
           "Piste 24 Gegenwind 1 kt, kein Seitenwind.")
    check("Rückfall Basel/Binningen aus VQHA80: Quelle bas, ohne Tendenz und Stundenregen, Windzeile aus BAS, Grund in fehler",
          src == "bas" and txt == bas and errors == ["MeteoSchweiz MOE: ValueError: kein Windwert der letzten 60 min "
                                                     "(jüngste Zeile: keine)"], (src, errors, txt))
    errors = []
    (txt, src), _ = quiet(M.station_inputs, Net(lambda m, u: Resp(404, b"")), now, errors)
    check("keine Station (beide Dateien HTTP 404): Quelle None, Text «keine aktuellen Daten» mit Hinweis auf METAR, Grund in fehler",
          src is None and txt == M.STATION_NONE and "METAR Basel-Mulhouse" in txt and len(errors) == 1
          and errors[0].startswith("MeteoSchweiz: RuntimeError: ogd-smn_moe_t_now.csv"), (src, errors))
    errors = []
    (txt, src), _ = quiet(M.station_inputs, Net(lambda m, u: rt.get(u)), utc(2026, 12, 1, 21, 0), errors)
    check("Werte älter als 60 min: weder Möhlin noch Basel, Quelle None", src is None and len(errors) == 2, (src, errors))


def fall_platz(M):
    now = T_E2E
    rt = {M.MOE_URL: Resp(200, MOE_CSV), M.SMN_URL: Resp(200, VQ_CSV)}
    rows, _ = quiet(M.fetch_smn, Net(lambda m, u: rt.get(u)))
    check("Platzstation: Frische 20 min, Fenster 12 min, Zukunft 5 min, 282 m, QNH-Prüfung 2,0 hPa (Möhlin bis 45 min), "
          "Datei data/station.json, QNH 996,6 -> 1030,48 hPa",
          (M.PLATZ_FRESH_MIN, M.PLATZ_WINDOW_MIN, M.PLATZ_FUTURE_MIN, M.PLATZ_ELEV_M, M.QNH_CHECK_HPA,
           M.QNH_CHECK_MAX_AGE_MIN) == (20, 12, 5, 282, 2.0, 45) and M.STATION_FILE == DATA / "station.json"
          and abs(M.qnh_from_qfe(996.6) - 1030.4827) < 1e-3,
          (M.PLATZ_FRESH_MIN, M.PLATZ_WINDOW_MIN, M.QNH_CHECK_HPA, str(M.STATION_FILE), M.qnh_from_qfe(996.6)))
    txt = M.platz_text(st_e2e(now), rows, now)
    check("Platzstation: Block mit den Meldungen des Fensters, 10-min-Richtung, höchster Böe, QNH aus dem Platzdruck "
          "(geprüft gegen Möhlin), Regen aus Möhlin und der Windzeile gleich der Handrechnung", txt == PLATZ_E2E, txt)

    def rep(kt, d, g=None, d10=None):
        return {"t": now, "wind_kt": kt, "dir_deg": d, "dir10_deg": d10, "gust_kt": g, "temp_c": 5.0, "dew_c": 2.0,
                "hum_pct": 80, "qfe_hpa": 996.6}

    lagen = [   # Meldungen (jüngste zuerst) -> Teil nach dem Doppelpunkt (Handrechnung auf 062°/242°)
        ([rep(6, 250), rep(5, 230), rep(7, 260)],   # 242°: 5,94 / 4,89 / 6,66; quer 0,84 r, 1,04 l, 2,16 r
         "Gegenwind mindestens 4 kt auf Piste 24 (kleinster von 3 Werten), Seitenwind bis 2 kt von rechts (grösster Wert)."),
        ([rep(6, 80), rep(4, 230)],                 # 062°: +5,71 / −3,91; 080°/6 sperrt 24 (5,71), 230°/4 sperrt 06 (3,91)
         "Wind über 3 kt aus wechselnden Richtungen, keine Piste mit durchgehendem Gegenwind; Seitenwind bis 2 kt."),
        ([rep(6, 70, 9)], "Einzelwert, Gegenwind 5 kt auf Piste 06, Seitenwind 1 kt von rechts."),   # Böe quer 1,25 -> 1
        ([rep(0.5, 60), rep(0.8, 200)], "Wind unter 1 kt, keine Komponenten."),
        ([rep(6, 70), rep(5, None)], "Windrichtung nicht gemessen, keine Komponenten."),
        ([rep(10, 152), rep(9, 150)],               # 062°: 0,00 / 0,31
         "keine Piste mit durchgehendem Gegenwind von mindestens 1 kt; Seitenwind bis 10 kt."),
        ([rep(6, 70), rep(0.5, 70), rep(7, 80)],    # eine Meldung unter 1 kt zählt 0
         "keine Piste mit durchgehendem Gegenwind von mindestens 1 kt; Seitenwind bis 2 kt."),
        ([rep(8, 62, 20), rep(7, 64, 10)],          # 8,00 / 7,00 -> 6 (7·cos 2° = 6,996); Böe 20 · sin 2° = 0,70 -> 1
         "Gegenwind mindestens 6 kt auf Piste 06 (kleinster von 2 Werten), kein Seitenwind, mit der höchsten Böe (20 kt) "
         "Seitenwind bis 1 kt."),
        # Nachprüfung 02.12.2026 (K3): Böe ohne durchgehenden Gegenwind, aufgerundet. 127,5°/10 kt: auf 06 +4,15, quer 9,10;
        # 240°/2 kt: −2,00 (sperrt nicht, bis 3 kt); 127,5°/10 sperrt 24 (4,15). Böe 20 × sin 65,5° = 18,20 -> 19
        ([rep(10, 127.5, 20), rep(2, 240)],
         "Wind unstet, keine Piste mit durchgehendem Gegenwind; Seitenwind bis 9 kt, mit der höchsten Böe (20 kt) bis 19 kt."),
        # 062°/8 und 242°/8 kt: beide gesperrt (je 8 kt Rückenwind), quer 0
        ([rep(8, 62, 12), rep(8, 242)],
         "Wind über 3 kt aus wechselnden Richtungen, keine Piste mit durchgehendem Gegenwind; kein Seitenwind."),
        # Gegenwind in jeder Meldung auf 06, aber die 10-min-Richtung 242° mit der grössten Stärke 6 kt sperrt 06 (6 kt
        # Rückenwind) und die Meldungen sperren 24: keine Piste mit Gegenwind. Quer 6·sin 8° = 0,84 -> 1; Böe 9 × sin 8° =
        # 1,25 -> 2
        ([rep(6, 70, 9, 242), rep(5, 55)],
         "Wind über 3 kt aus wechselnden Richtungen, keine Piste mit durchgehendem Gegenwind; Seitenwind bis 1 kt, mit der "
         "höchsten Böe (9 kt) bis 2 kt."),
        # 062°/6 und 167°/4 kt: 167°/4 hat auf 06 1,04 kt Rückenwind (sperrt), 062°/6 sperrt 24; quer 4 · sin 105° = 3,86
        ([rep(6, 62), rep(4, 167)],
         "Wind über 3 kt aus wechselnden Richtungen, keine Piste mit durchgehendem Gegenwind; Seitenwind bis 4 kt."),
        ([rep(5, 152, 15)], "Einzelwert, kein Gegenwind von mindestens 1 kt; Seitenwind 5 kt, mit der höchsten Böe (15 kt) bis 15 kt."),
        ([rep(10, 152, 18), rep(9, 150)],
         "keine Piste mit durchgehendem Gegenwind von mindestens 1 kt; Seitenwind bis 10 kt, mit der höchsten Böe (18 kt) bis 18 kt."),
    ]
    bad = [(exp, M.platz_piste_text(w)) for w, exp in lagen if M.platz_piste_text(w) != PISTE_PLATZ + exp]
    check("Windzeile der Platzstation für 14 Lagen gleich der Handrechnung (Piste 24, Sperre beider Pisten, Einzelwert, "
          "Windstille, ohne Richtung, quer, eine Meldung unter 1 kt, Böe quer, Böe ohne durchgehenden Gegenwind aufgerundet, "
          "Sperre durch die 10-min-Richtung, Rückenwind knapp über 1 kt)", not bad, bad)
    sperren = [   # Meldungen -> gesperrte Pisten wie auf der Seite (perf/perf-ui.js; Belegfälle der Prüfung)
        ([rep(8, 250)], {"06"}), ([rep(3, 62), rep(8, 242)], {"06"}), ([rep(3, 62, None, 62), rep(8, 242)], {"06", "24"}),
        ([rep(22, 150, 31)], set()), ([rep(22, 150, 31, 160)], {"06"}), ([rep(3, 62), rep(3, 242)], set()),
        ([rep(8, 62), rep(8, 242)], {"06", "24"}), ([rep(3.1, 242)], {"06"}), ([rep(3, 242)], set()),
        ([rep(5, None)], {"06", "24"}), ([rep(3, None)], set()), ([rep(4, 62), rep(9, 62)], {"24"}),
        ([rep(4, 62, None, 163.5), rep(9, 62)], {"06", "24"}), ([rep(3, 62, None, 242), rep(2, 70)], set()),
    ]
    got = [(M.platz_locked(w), s) for w, s in sperren]
    check("Sperre wie auf der Seite: über 3 kt mit mindestens 1 kt Rückenwind, 10-min-Richtung mit der grössten Stärke, "
          "über 3 kt ohne Richtung beide; bis 3 kt und Böen nie (14 Lagen)", all(a == b for a, b in got), got)
    dev = M.platz_text(st_e2e(now, qfe_hpa=998.0), rows, now)
    ohne = M.platz_text(st_e2e(now), None, now)
    noqfe = M.platz_text(st_e2e(now, qfe_hpa=None), rows, now)
    later = now + timedelta(minutes=50)   # der jüngste QNH aus Möhlin (19:20 UTC) ist dann 55 min alt
    alt = M.platz_text(st_e2e(later), rows, later)
    check("QNH der Platzstation: 2,4 hPa neben Möhlin -> QNH aus Möhlin mit Abweichung; ohne MeteoSchweiz ungeprüft und "
          "ohne Regen; ohne Platzdruck Möhlin; Möhlin über 45 min alt -> ohne Vergleichswert",
          "; QNH 1029,5 hPa (Möhlin; der Platzdruck weicht 2,4 hPa ab), Tendenz in Möhlin +1,0 hPa in 3 h; " in dev
          and ("; QNH 1030,5 hPa (aus dem Platzdruck, ohne Vergleichswert); Niederschlag: kein aktueller Wert aus Möhlin "
               "(DWD-Station Rheinfelden nehmen).\n") in ohne
          and "; QNH 1029,5 hPa (Möhlin; die Platzstation meldet keinen Druck), Tendenz in Möhlin +1,0 hPa in 3 h; " in noqfe
          and "; QNH 1030,5 hPa (aus dem Platzdruck, ohne Vergleichswert); Niederschlag in Möhlin" in alt,
          (dev, ohne, noqfe, alt))

    def err(raw, at=now):
        try:
            M.platz_text(raw, rows, at)
            return "keine Ausnahme"
        except ValueError as e:
            return str(e)

    def shifted(sec):   # Datei wie st_e2e, die jüngste Meldung sec + 100 s alt
        return st_e2e(now - timedelta(seconds=sec))

    http = {"code": "http", "since_utc": "2026-12-01T19:00:00+00:00"}
    check("Frische: jüngste Meldung 20 min alt gilt, 21 min nicht (Grund mit Alter, mit Problem des Abrufs dazu der Code); "
          "ein Problem bei frischer Meldung ändert nichts",
          M.platz_text(shifted(1100), rows, now).startswith(M.PLATZ_LABEL + ", jüngste Meldung 20:05 Lokalzeit (vor 20 min);")
          and err(shifted(1160)) == "jüngste Meldung vor 21 min (älter als 20 min)"
          and err(dict(shifted(1160), problem=http)) == "jüngste Meldung vor 21 min (älter als 20 min), Abruf gestört (http)"
          and M.platz_text(dict(st_e2e(now), problem=http), rows, now) == PLATZ_E2E,
          (err(shifted(1100)), err(shifted(1160)), err(dict(shifted(1160), problem=http))))
    win = M.platz_window([{"t": now}, {"t": now - timedelta(minutes=12)}, {"t": now - timedelta(minutes=12, seconds=1)}])
    check("Fenster: eine Meldung 12 min vor der jüngsten zählt, 12 min 1 s nicht", len(win) == 2, len(win))
    soon = st_file([st_sample(now + timedelta(minutes=4), 6.0, 70, 65, 9.0)])
    wrong = [
        ({"schema_version": 2, "samples": []}, "data/station.json: kein Stationsdatensatz (Schema 1)"),
        ({"schema_version": True, "samples": []}, "data/station.json: kein Stationsdatensatz (Schema 1)"),
        ([], "data/station.json: kein Stationsdatensatz (Schema 1)"),
        ({"schema_version": 1, "samples": {}}, "data/station.json: keine Liste der Meldungen"),
        (st_file([], {"code": "<b>x</b>", "since_utc": "2026-12-01T19:00:00+00:00"}), "data/station.json: Problemangabe unbekannt"),
        (st_file([dict(st_sample(now, 6.0, 70), wind_kt="6.0")]), "data/station.json: Meldung mit unbrauchbarem Wert"),
        (st_file([dict(st_sample(now, 6.0, 70), wind_kt=None)]), "data/station.json: Meldung mit unbrauchbarem Wert"),
        (st_file([dict(st_sample(now, 6.0, 70), dir_deg=400)]), "data/station.json: Meldung mit unbrauchbarem Wert"),
        (st_file([dict(st_sample(now, 6.0, 70), t_utc="gestern")]), "data/station.json: Meldung ohne lesbare Zeit"),
        (st_file([st_sample(now + timedelta(minutes=6), 6.0, 70, 65, 9.0)]), "data/station.json: Meldung in der Zukunft"),
        (st_file([]), "keine Meldung"),
        (st_file([], {"code": "format", "since_utc": "2026-12-01T19:00:00+00:00"}), "keine Meldung, Abruf gestört (format)"),
        (st_e2e(now, temp_c=None), "jüngste Meldung ohne Temperatur"),
    ]
    bad = [(exp, err(raw)) for raw, exp in wrong if err(raw) != exp]
    check("Platzstation unbrauchbar: 13 Fälle mit festem Grund, nie Text aus der Datei (Schema, Liste, Problemangabe, "
          "Werte, Zeit, Zukunft, leer, ohne Temperatur); 4 min in der Zukunft gilt noch",
          not bad and "(vor 0 min)" in M.platz_text(soon, rows, now), bad)

    def block(files, route):
        reset_data(files)
        errors = []
        (text, src), _ = quiet(M.station_block, Net(route), now, errors)
        return text, src, errors

    t1, s1, e1 = block({"station.json": st_e2e(now)}, lambda m, u: rt.get(u))
    t2, s2, e2 = block({"station.json": shifted(1160)}, lambda m, u: rt.get(u))
    t3, s3, e3 = block({}, lambda m, u: rt.get(u))
    t4, s4, e4 = block({"station.json": b"{kaputt"}, lambda m, u: rt.get(u))
    vq_ohne_moe = "\n".join(l for l in VQ_CSV.splitlines() if not l.startswith("MOE;")) + "\n"
    rt2 = {M.MOE_URL: Resp(404, b""), M.SMN_URL: Resp(200, vq_ohne_moe)}
    t5, s5, e5 = block({"station.json": shifted(1160)}, lambda m, u: rt2.get(u))
    t6, s6, e6 = block({"station.json": st_e2e(now)}, lambda m, u: Resp(404, b""))
    t7, s7, e7 = block({"station.json": shifted(1160)}, lambda m, u: Resp(404, b""))
    check("Reihenfolge Platz -> Möhlin -> Basel: frisch «platz»; 21 min alt, fehlend oder kaputt «moe» mit dem Möhlin-Block "
          "wie bisher und dem Grund in fehler; ohne Möhlin «bas»; ohne MeteoSchweiz Platz ohne Vergleich, sonst keine",
          (s1, e1, t1) == ("platz", [], PLATZ_E2E)
          and (s2, t2, e2) == ("moe", MOE_E2E, ["Platzstation: ValueError: jüngste Meldung vor 21 min (älter als 20 min)"])
          and (s3, t3, e3) == ("moe", MOE_E2E, ["Platzstation: ValueError: data/station.json fehlt"])
          and (s4, e4) == ("moe", ["Platzstation: ValueError: data/station.json ist kein JSON"])
          and s5 == "bas" and e5[0] == "Platzstation: ValueError: jüngste Meldung vor 21 min (älter als 20 min)"
          and s6 == "platz" and "ohne Vergleichswert" in t6 and len(e6) == 1 and e6[0].startswith("MeteoSchweiz: RuntimeError")
          and (s7, t7) == (None, M.STATION_NONE) and len(e7) == 2,
          [(s1, e1), (s2, e2), (s3, e3), (s4, e4), (s5, e5), (s6, e6[:1]), (s7, e7)])


def fall_platz_lauf(M):
    files = e2e_files(M, T_E2E)
    files["station.json"] = st_e2e(T_E2E - timedelta(seconds=1160))   # jüngste Meldung 21 min alt
    reset_data(files)
    run_main(M, ["--reserve"], T_RES, env=ENV_RUN)
    claude = Claude(ANSWER)
    r = run_main(M, [], T_E2E, env=ENV_RUN, net=Net(route_for(M, T_E2E)), claude=claude)
    rec = r.rec if isinstance(r.rec, dict) else {}
    inp = rec.get("inputs") or {}
    p = claude.requests[0] if claude.requests else {}
    content = p.get("messages", [{}])[0].get("content", []) if p else []
    texts = "\n".join(c.get("text", "") for c in content if c.get("type") == "text")
    check("Lauf mit Platzstation ohne aktuelle Meldung (21 min): Möhlin-Block wie bisher (mit Vorbehalt), "
          "inputs.station «moe», Grund in inputs.fehler",
          r.rc == 0 and rec.get("ok") is True and inp.get("station") == "moe"
          and inp.get("fehler") == ["Platzstation: ValueError: jüngste Meldung vor 21 min (älter als 20 min)"]
          and MOE_E2E in texts and M.PLATZ_LABEL not in texts, (r.rc, inp, r.err[-300:]))


def fall_schluessel(M):
    reset_data({"ai_status.json": "{}\n"})
    r1 = run_main(M, ["--check"], utc(2026, 12, 1, 13, 30), env={"KI_KEY_SET": "false"})
    r2 = run_main(M, ["--check"], utc(2026, 12, 1, 13, 30), env={"KI_KEY_SET": "true"})
    check("Schlüssel-Sperre: KI_KEY_SET «false» -> «due=false», «kein API-Schlüssel hinterlegt: kein Versuch» im "
          "Fehlerkanal, Datei unverändert; «true» wie bisher (due=true)",
          (r1.rc, r1.out, r2.rc, r2.out) == (0, "due=false\n", 0, "due=true\n")
          and "briefing: kein API-Schlüssel hinterlegt: kein Versuch" in r1.err and OUT.read_bytes() == b"{}\n", (r1, r2))
    r3 = run_main(M, ["--reserve"], T_RES, env=dict(ENV_RUN, KI_KEY_SET="false"))
    r5 = run_main(M, ["--reserve"], T_RES, env=dict(ENV_RUN, KI_KEY_SET=""))
    claude = Claude(ANSWER)
    r4 = run_main(M, [], T_RES, env={"KI_KEY_SET": "false", "ANTHROPIC_API_KEY": "dummy"}, claude=claude)
    check("Schlüssel-Sperre: --reserve bucht nichts (Exit 1, auch bei leerem KI_KEY_SET), ein Lauf ohne Reserve-Schritt "
          "ruft Claude nicht auf («nothing due»), Datei unverändert",
          r3.rc == 1 and "kein API-Schlüssel hinterlegt" in r3.err and r5.rc == 1 and "kein API-Schlüssel hinterlegt" in r5.err
          and r4.rc == 0 and "nothing due (kein API-Schlüssel hinterlegt: kein Versuch)" in r4.out and not claude.requests
          and OUT.read_bytes() == b"{}\n", (r3.rc, r3.err, r5.rc, r4.rc, r4.out))
    outs = [run_main(M, ["--check"], utc(2026, 12, 1, 13, 30), env=({"KI_KEY_SET": v} if v is not None else {})).out
            for v in ("", "False", "0", "TRUE", "false ", " true", None, "true")]
    check("Schlüssel-Sperre, sobald KI_KEY_SET gesetzt und nicht genau «true» ist (leer, «False», «0», «TRUE», «false », "
          "« true»: due=false); ohne Variable und mit «true» wie bisher (due=true)",
          outs == ["due=false\n"] * 6 + ["due=true\n"] * 2, outs)
    reset_data()
    NET["current"] = Net(lambda m, u: Resp(200, json.dumps({"hourly": HOURLY})) if u == M.OM_URL else None)
    os.environ["KI_KEY_SET"] = "false"
    try:
        rc, _ = quiet(M.om_main, utc(2026, 12, 1, 13, 0))
    finally:
        os.environ.pop("KI_KEY_SET", None)
    check("Schlüssel-Sperre hält die Prognose nicht auf: --forecast holt und schreibt data/open_meteo.json",
          rc == 0 and (DATA / "open_meteo.json").exists(), rc)


def fall_dwd(M):
    now = T_E2E
    rt = {M.DWD_URLS[0][1]: Resp(200, fbin("dwd_tu_04175_now.zip")), M.DWD_URLS[1][1]: Resp(200, fbin("dwd_rr_04175_now.zip"))}
    errors = []
    txt, _ = quiet(M.dwd_block, Net(lambda m, u: rt.get(u)), now, errors)
    check("DWD Rheinfelden (echte ZIP): Messzeit, «1,8 km östlich, Platzhöhe», Werte und Regen der letzten Stunde",
          not errors and txt == M.DWD_LABEL + ", Zehnminutenwerte, Messung 19:20 Lokalzeit (vor 65 min): Temperatur 5,7 °C; "
          "Taupunkt 2,1 °C (Spreizung 3,6 K); Feuchte 78 %; Niederschlag bis 19:20: letzte 10 min 0,0 mm, letzte 60 min "
          "0,0 mm." and "1,8 km östlich, Platzhöhe" in M.DWD_LABEL, (errors, txt))
    def unzipped(fixture):
        zf = zipfile.ZipFile(io.BytesIO(fbin(fixture)))
        return zf.namelist()[0], zf.read(zf.namelist()[0]).decode("latin-1")

    def zipped(text, name="produkt_zehn_now_tu_20261201_20261201_04175.txt"):
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
            z.writestr(name, text.encode("latin-1"))
        return buf.getvalue()

    name, tu = unzipped("dwd_tu_04175_now.zip")
    rr_name, rr_text = unzipped("dwd_rr_04175_now.zip")

    last = "       4175;202612011820;    2;   -999;   5.7;   5.4;  77.6;   2.1;eor"
    tu_tt = tu.replace(last, "       4175;202612011820;    2;   -999;   -999;   5.4;  77.6;   2.1;eor")
    tu_td = tu.replace(last, "       4175;202612011820;    2;   -999;   5.7;   5.4;  -999;   -999;eor")
    rows_tt = M.dwd_rows(zipped(tu_tt))
    rows_td = M.dwd_rows(zipped(tu_td))
    rr = M.dwd_rows(fbin("dwd_rr_04175_now.zip"))
    t1 = M.dwd_text(rows_tt, rr, now)
    t2 = M.dwd_text(rows_td, rr, now)
    check("DWD −999: fehlende Temperatur -> vorige Messung (19:10), fehlender Taupunkt/Feuchte -> weggelassen",
          last in tu and "Messung 19:10 Lokalzeit (vor 75 min): Temperatur 5,9 °C; Taupunkt 1,9 °C (Spreizung 4,0 K); Feuchte 76 %" in t1
          and "Temperatur 5,7 °C; Niederschlag" in t2 and "Taupunkt" not in t2 and "Feuchte" not in t2, (t1, t2))
    all999 = re.sub(r"(;\s*)-?\d+\.\d+(?=;)", r"\1-999", tu)
    rr999 = re.sub(r"(;\s*)-?\d+\.\d+(?=;)", r"\1-999", rr_text)
    errors = []
    res = attempt_for(errors)("DWD Rheinfelden", M.dwd_text, M.dwd_rows(zipped(all999, name)),
                              M.dwd_rows(zipped(rr999, rr_name)), now)
    check("DWD nur −999: kein Text, Grund über attempt() in fehler", res is None and len(errors) == 1
          and errors[0].startswith("DWD Rheinfelden: ValueError: kein Wert der letzten 90 min"), (res, errors))
    errors = []
    res = attempt_for(errors)("DWD Rheinfelden", M.dwd_block, Net(lambda m, u: rt.get(u)), utc(2026, 12, 1, 21, 0), [])
    check("DWD älter als 90 min: nicht verwendet", res is None and "kein Wert der letzten 90 min" in errors[0], errors)
    rt3 = {M.DWD_URLS[0][1]: Resp(200, b"kein zip"), M.DWD_URLS[1][1]: Resp(200, fbin("dwd_rr_04175_now.zip"))}
    errors = []
    txt, _ = quiet(M.dwd_block, Net(lambda m, u: rt3.get(u)), now, errors)
    check("DWD: kaputte Temperatur-ZIP kostet nur deren Werte (Regen bleibt), Grund in fehler",
          "Temperatur" not in txt and "Niederschlag bis 19:20" in txt and len(errors) == 1
          and errors[0].startswith("DWD Rheinfelden (TU): BadZipFile"), (txt, errors))
    errors = []
    res = attempt_for(errors)("DWD Rheinfelden", M.dwd_block, Net(lambda m, u: Resp(404, b"")), now, errors)
    check("DWD: beide Dateien HTTP 404 -> kein Text, drei Gründe (TU, RR, kein Wert)", res is None and len(errors) == 3, errors)
    bad = io.BytesIO()
    with zipfile.ZipFile(bad, "w") as z:
        z.writestr("produkt_x.txt", "A;B\n1;2\n")
    try:
        M.dwd_rows(bad.getvalue())
        msg = "keine Ausnahme"
    except ValueError as e:
        msg = str(e)
    check("DWD: unbekanntes Format -> ValueError «Format unbekannt»", "Format unbekannt" in msg, msg)


WIND = [   # Richtung °, Mittel kt, Böe kt -> Teil nach dem Doppelpunkt (Handrechnung, Piste 062°/242° rechtweisend)
    (242, 10, 15, "auf Piste 24 Gegenwind 10 kt, kein Seitenwind; mit der Böenspitze 15 kt Gegenwind 15 kt, kein Seitenwind."),
    (62, 8, None, "auf Piste 06 Gegenwind 8 kt, kein Seitenwind."),
    (270, 12, 20, "auf Piste 24 Gegenwind 11 kt, Seitenwind 6 kt von rechts; mit der Böenspitze 20 kt Gegenwind 18 kt, "
                  "Seitenwind 9 kt von rechts."),           # 28° rechts: 12·cos28 = 10,6; 12·sin28 = 5,6; 20·… = 17,7 / 9,4
    (360, 8, None, "auf Piste 06 Gegenwind 4 kt, Seitenwind 7 kt von links."),   # −62°: 8·cos62 = 3,8; 8·sin62 = 7,1
    (200, 15, None, "auf Piste 24 Gegenwind 11 kt, Seitenwind 10 kt von links."),   # −42°: 11,1 / 10,0
    (152, 10, None, "Wind quer zur Piste, kein Gegenwind, Seitenwind 10 kt (auf Piste 06 von rechts, auf Piste 24 von links)."),
    (332, 10, 16, "Wind quer zur Piste, kein Gegenwind, Seitenwind 10 kt (auf Piste 24 von rechts, auf Piste 06 von links); "
                  "mit der Böenspitze 16 kt Seitenwind 16 kt."),
    (100, 6, 12, "auf Piste 06 Gegenwind 5 kt, Seitenwind 4 kt von rechts; mit der Böenspitze 12 kt Gegenwind 9 kt, "
                 "Seitenwind 7 kt von rechts."),          # 38°: 4,7 / 3,7; 9,5 / 7,4
    (20, 10, None, "auf Piste 06 Gegenwind 7 kt, Seitenwind 7 kt von links."),   # −42°: 7,4 / 6,7
    (250, 10, 10.3, "auf Piste 24 Gegenwind 10 kt, Seitenwind 1 kt von rechts."),   # Böe gerundet nicht über dem Mittel
    (137, 0.4, None, "Wind unter 1 kt, keine Komponenten."),
    (None, 5, None, "Windrichtung nicht gemessen, keine Komponenten."),
]


def fall_windzeile(M):
    head = "Piste 06/24 (062°/242° rechtweisend), vom Programm aus dem Wind Möhlin gerechnet (verbindlich): "
    bad = [(d, k, g, M.piste_text(d, k, g, "Möhlin")) for d, k, g, exp in WIND if M.piste_text(d, k, g, "Möhlin") != head + exp]
    check("Windzeile 06/24 für 12 Lagen gleich der Handrechnung (Gegenwind, Seitenwind links/rechts, Böenspitze)", not bad, bad)
    check("Windzeile: Seite rechts/links folgt der Piste (Wind 080° rechts auf 06, 044° links auf 06)",
          "von rechts" in M.piste_text(80, 10, None, "Möhlin") and "von links" in M.piste_text(44, 10, None, "Möhlin"), None)


DABS_INNEN = {"Bern": (46.948, 7.4474), "Luzern": (47.0502, 8.3093), "St. Gallen": (47.4245, 9.3767),
              "Zürich": (47.3769, 8.5417), "Delémont": (47.3649, 7.3445), "EDTR": (47.56, 7.7483)}
DABS_AUSSEN = {"Genf": (46.2044, 6.1432), "Stuttgart": (48.7758, 9.1829), "Chur": (46.8508, 9.532), "Lausanne": (46.5197, 6.6323)}
EDR_INNEN = {"Friedrichshafen": (47.6542, 9.4797), "Heuberg (Stetten a. k. M.)": (48.125, 9.075), "Freiburg": (47.999, 7.8421),
             "Lindau": (47.546, 9.6829), "Konstanz": (47.6633, 9.1753), "Klippeneck": (48.107, 8.754)}
EDR_AUSSEN = {"Stuttgart": (48.7758, 9.1829), "Genf": (46.2044, 6.1432), "Pforzheim": (48.8922, 8.6947), "Tübingen": (48.5216, 9.0576)}


def fall_gebiete(M):
    now = utc(2026, 12, 1, 11, 0)
    until = utc(2026, 12, 1, 16, 10)
    entries = []
    for name, (la, lo) in {**DABS_INNEN, **DABS_AUSSEN}.items():
        entries.append({"sec": 1, "notam": "W%04d/26" % len(entries), "gebiet": name, "fenster": [(now - timedelta(hours=1),
                        now + timedelta(hours=2))], "zeit_roh": "1000 - 1300", "unten": "GND", "oben": "FL100", "unten_ft": 0,
                        "mitte": (la, lo), "radius_km": 1.0, "text": "TEST", "unsicher": False})
    hits = {h["gebiet"] for h in M.dabs_hits({"eintraege": entries}, now, until)}
    check("DABS-Gebiet: Bern, Luzern, St. Gallen, Zürich, Delémont, EDTR innen; Genf, Stuttgart, Chur, Lausanne aussen",
          hits == set(DABS_INNEN), sorted(hits))

    def ring(la, lo, d=0.005):
        return [(la - d, lo - d), (la - d, lo + d), (la + d, lo + d), (la + d, lo - d)]

    inn = {n: M.edr_near([ring(*p)]) for n, p in EDR_INNEN.items()}
    aus = {n: M.edr_near([ring(*p)]) for n, p in EDR_AUSSEN.items()}
    check("dipul-Gebiet: Friedrichshafen, Heuberg, Freiburg, Lindau, Konstanz, Klippeneck innen; Stuttgart, Genf, Pforzheim, "
          "Tübingen aussen", all(inn.values()) and not any(aus.values()), (inn, aus))
    check("Filtertexte des neuen Gebiets",
          M.DABS_FILTER_TEXT == "Nordschweiz, Jura, Mittelland bis Bern und Luzern, Zürich und Bodensee mit 10 km Marge, "
                                "Untergrenze unter FL150, bis 30 min nach Sonnenuntergang"
          and M.EDR_FILTER_TEXT.startswith("Schwarzwald bis Offenburg, Baar, Heuberg und Bodensee (Lörrach–Offenburg–Rottweil–"),
          (M.DABS_FILTER_TEXT, M.EDR_FILTER_TEXT))
    doc = M.dabs_from_cache(json.loads(fbin("dabs_20261201.json")))
    sset = M.sun_times(date(2026, 12, 1))[1]
    real = M.dabs_hits(doc, now, sset + timedelta(minutes=30))
    check("echter DABS 01.12.2026 um 12:00 LT: im neuen Gebiet Eriswil (09:00–19:00 LT) und Brisen LSR39B (14:00–16:00 LT)",
          [(h["notam"], h["zeit"], h["beendet"]) for h in real] == [("W3215/26", "09:00–19:00 LT", False),
                                                                     ("W3224/26", "14:00–16:00 LT", False)],
          [(h["gebiet"], h["notam"], h["zeit"]) for h in real])
    errors = []
    edr = attempt_for(errors)("ED-R", M.edr_block, Net(lambda m, u: Resp(200, dipul()) if u == M.EDR_URL else None), now, sset)
    edr2 = attempt_for(errors)("ED-R", M.edr_block, Net(lambda m, u: Resp(200, dipul(FREIBURG, zone(
        "Testgebiet Stuttgart (gestellt)", 48.7758, 9.1829, "2026-12-01T08:00:00Z", "2026-12-01T20:00:00Z")))
        if u == M.EDR_URL else None), now, sset)
    check("echter dipul-Auszug (15.11.2026): keine Treffer im Gebiet; gestellt Freiburg ja, Stuttgart nein",
          not errors and edr["treffer"] == [] and edr["eintraege_total"] == 18 and [h["name"] for h in edr2["treffer"]] == [
              "Testgebiet Freiburg (gestellt)"] and edr2["treffer"][0]["oben"] == "762 m AGL", (errors, edr, edr2))


def fall_open_meteo(M):
    now = utc(2026, 12, 1, 13, 0)   # 14:00 Lokalzeit, 30 min vor dem 14:30-Slot
    check("Speicherbindung: om_code ist CRC32 der Skriptdatei",
          M.om_code() == "%08x" % zlib.crc32(Path(M.__file__).read_bytes()), M.om_code())
    check("Prognose-Abruf für EDTR (47.56/7.7483, 282 m = 925 ft), nur der Teil «prognose»",
          "latitude=47.56&longitude=7.7483&elevation=282&" in M.OM_URL and M.OM_PARTS == (("prognose", "Prognose Open-Meteo"),),
          M.OM_URL)
    reset_data()
    om = json.dumps({"hourly": HOURLY})
    NET["current"] = Net(lambda m, u: Resp(200, om) if u == M.OM_URL else None)
    rc, _ = quiet(M.om_main, now)
    st = json.loads((DATA / "open_meteo.json").read_text(encoding="utf-8"))
    check("--forecast im Vorlauf: Exit 0, Datei mit skript = CRC32 und nur «prognose»",
          rc == 0 and st["skript"] == M.om_code() and sorted(st) == ["prognose", "quelle", "schema_version", "skript"]
          and st["prognose"]["abgerufen_utc"] == "2026-12-01T13:00:00+00:00", sorted(st))
    reset_data({"open_meteo.json": dict(st, skript="00000000")})
    net = Net(lambda m, u: Resp(429, json.dumps({"reason": "Minutely API request limit exceeded"})) if u == M.OM_URL else None)
    errors = []
    (h, info), _ = quiet(M.om_inputs, net, now, errors)
    check("Speicher einer anderen Skriptfassung zählt nicht: eigener Abruf (2 Versuche), bei HTTP 429 keine Prognose",
          h is None and info["prognose"]["ok"] is False and len(net.calls) == 2 and errors == [
              "Prognose Open-Meteo: OpenMeteoError: HTTP 429 (Minutely API request limit exceeded)"], (errors, info))
    reset_data({"open_meteo.json": dict(st, thermik={"tag": "2026-12-01", "regionen": [1]})})
    net = Net(lambda m, u: None)
    (h, info), _ = quiet(M.om_inputs, net, now + timedelta(minutes=30), [])
    check("Speicher dieser Fassung (30 min alt) ohne Abruf: 12 Stunden ab 14:00, Zwischenspeicher",
          h is not None and not net.calls and info == {"prognose": {"ok": True, "abgerufen_utc": "2026-12-01T13:00:00+00:00",
                                                                     "alter_min": 30, "zwischenspeicher": True, "abruf_fehler": None}}
          and len(h["time"]) == 12 and h["time"][0] == "2026-12-01T14:00", info)
    NET["current"] = Net(lambda m, u: Resp(200, om) if u == M.OM_URL else None)
    quiet(M.om_main, utc(2026, 12, 1, 13, 25))   # 25 min alt -> neu geholt; ein alter Teil «thermik» fällt dabei weg
    st2 = json.loads((DATA / "open_meteo.json").read_text(encoding="utf-8"))
    check("neu geschriebener Speicher ohne fremde Teile (kein «thermik»)", sorted(st2) == ["prognose", "quelle", "schema_version",
                                                                                         "skript"], sorted(st2))
    txt = M.forecast_text(h, "")
    check("Prognosetabelle in ft: Kopf «925 ft MSL», Höhenwind ~5.000/~10.000 ft MSL, Nullgradgrenze 2740 m = 9.000 ft",
          "Prognose Open-Meteo für EDTR (925 ft MSL), nächste 12 Stunden" in txt and "Wind ~5.000 ft MSL" in txt
          and "Wind ~10.000 ft MSL" in txt and "| 9.000 |" in txt.splitlines()[2] and not re.search(r"\bm MSL", txt), txt[:400])
    reset_data()
    rc2, _ = quiet(M.om_main, utc(2026, 12, 1, 12, 0))
    check("--forecast ausserhalb des Vorlaufs: nichts geholt, keine Datei", rc2 == 0 and not (DATA / "open_meteo.json").exists(), rc2)


def fall_metar_taf(M):
    now = T_E2E
    api = json.loads(API_METAR)
    base = api[0]["obsTime"]
    other = [dict(api[0], icaoId="LSZH", obsTime=base + 1200, rawOb="METAR LSZH 011920Z 24005KT 9999 FEW030 06/02 Q1028"),
             dict(api[0], icaoId="LSZG", obsTime=base - 7200, rawOb="METAR LSZG 011700Z 00000KT 9999 BKN040 05/01 Q1029"),
             dict(api[0], icaoId="LSZB", obsTime=base + 1200, rawOb="METAR LSZB 011920Z VRB02KT 4000 BR OVC008 03/02 Q1029")]
    lines = M.metar_text(api + other, now, None).splitlines()   # LSZH, LSZG, LSZB gestellt
    check("METAR: LFSB, LSZH, LSZG, LSZB in fester Reihenfolge mit Platzhöhe in ft; zu alte Meldung «nicht verfügbar»",
          len(lines) == 4 and lines[0].startswith("METAR Basel-Mulhouse LFSB (Platzhöhe 885 ft MSL, 17 km westnordwestlich")
          and lines[0].endswith("Beobachtung vor 25 min: METAR LFSB 011900Z AUTO 25002KT 6000 OVC024 05/04 Q1029 TEMPO 4000 BR BKN012")
          and lines[1].startswith("METAR Zürich-Kloten LSZH (Platzhöhe 1.416 ft MSL") and "vor 5 min" in lines[1]
          and lines[2].endswith("nicht verfügbar (letzte Meldung 2 h 25 min alt).")
          and lines[3].startswith("METAR Bern-Belp LSZB (Platzhöhe 1.674 ft MSL"), lines)
    stored = json.loads(ftxt("metar_taf_seite.json"))   # LFSB 19:30Z, TAF AMD 19:45Z
    later = utc(2026, 12, 1, 19, 50)
    t1 = M.metar_text(None, later, stored).splitlines()
    t2 = M.metar_text(api, later, stored).splitlines()
    check("METAR-Abruf fehlgeschlagen oder älter: LFSB aus data/metar_taf.json (vor 20 min), die anderen «nicht verfügbar»",
          "vor 20 min: METAR LFSB 011930Z" in t1[0] and t1[1].endswith("nicht verfügbar.") and t2[0] == t1[0], (t1, t2))
    taf = M.taf_text(json.loads(API_TAF), now, None)
    check("TAF aus der API: Ausgabe und Gültigkeit in Lokalzeit, Rohtext in UTC, Lokalzeit = UTC + 1 h",
          taf == "TAF Basel-Mulhouse LFSB (Wolkenhöhen in ft über Basel-Mulhouse, 885 ft MSL), ausgegeben 01.12. 18:00 Lokalzeit, "
                 "gültig bis 02.12. 19:00 Lokalzeit; Zeiten im TAF in UTC (Lokalzeit = UTC + 1 h): TAF LFSB 011700Z 0118/0218 "
                 "31004KT 6000 OVC018 TEMPO 0118/0203 4000 BR BKN012 PROB30 TEMPO 0123/0203 0500 FG VV///", taf)
    taf2 = M.taf_text(None, later, stored)
    taf3 = M.taf_text(json.loads(API_TAF), later, stored)
    check("TAF-Abruf fehlgeschlagen oder älter: TAF aus data/metar_taf.json (AMD 19:45Z)",
          "ausgegeben 01.12. 20:45 Lokalzeit" in taf2 and "TAF AMD LFSB 011945Z" in taf2 and taf3 == taf2, (taf2, taf3))
    check("TAF abgelaufen oder ganz fehlend: «nicht verfügbar»",
          M.taf_text(json.loads(API_TAF), utc(2026, 12, 2, 18, 30), None).endswith("nicht verfügbar (letzter TAF abgelaufen).")
          and M.taf_text(None, now, None).endswith(": nicht verfügbar."), None)


def fall_dabs_text(M):
    cases = {"1350m / 4500ft": "4500 ft MSL", "2300m / 7600ft": "7600 ft MSL", "1500m": "≈ 4920 ft MSL", "FL130": "FL130",
             "GND": "GND", "5000FT AMSL": "5000FT AMSL", "3000 ft AGL": "3000 ft AGL", "3000 ft": "3000 ft MSL", "UNL": "UNL"}
    got = {k: M.dabs_level(k) for k in cases}
    check("dabs_level: amtlicher ft-Wert mit MSL, Meter allein als ≈ ft, FL/GND/AGL/UNL wie geliefert",
          got == cases and M.dabs_level(None) is None, got)
    d = {"ok": True, "datum": "2026-12-01", "version": 2, "stand_utc": "2026-12-01T07:45:00+00:00", "leer": False,
         "eintraege_total": 5, "treffer": [{"gebiet": "LSR39B", "notam": "W3224/26", "zeit": "14:00–16:00 LT",
                                            "unten": "2750m / 9000ft", "oben": "FL130", "text": "R-AREA LSR39B BRISEN ACT.",
                                            "karte": True, "unsicher": False, "beendet": False}]}
    t = M.dabs_text(d)
    check("DABS-Text fürs Modell: neues Gebiet, Höhe in ft («9000 ft MSL bis FL130»)",
          t.startswith("DABS Schweiz für Di 01.12. (Version 2, herausgegeben 08:45 LT): 1 vom Programm gefilterte Einträge in "
                       "Nordschweiz, Jura und Mittelland") and "- LSR39B (W3224/26): 14:00–16:00 LT; 9000 ft MSL bis FL130;" in t
          and M.dabs_text({"ok": False}) == "DABS Schweiz (Nordschweiz, Jura und Mittelland): nicht auswertbar.", t)


def dabs_eintrag(**over):
    e = {"sec": 1, "notam": "W1/26", "gebiet": "LSR1", "fenster": [], "zeit_roh": "", "unten": "GND", "oben": "FL130",
         "unten_ft": 0, "mitte": (47.0, 8.0), "radius_km": 15.0, "text": "T", "unsicher": False}
    e.update(over)
    return e


def fall_dabs_speicher(M):
    """DABS-Speicher Schema 2 (08.12.2026): dabs_outside() an den Grenzen, dabs_to_cache() mit «ausserhalb» und Filtertext,
    Vertrag mit dabs_hits(); schreibt die Fixture tests/fixtures/ki/dabs_speicher.json, die die Seitentests lesen."""
    until = utc(2026, 12, 8, 16, 30)
    s, h = timedelta(seconds=1), timedelta(hours=1)
    real = M.dabs_distance_km
    M.dabs_distance_km = lambda lat, lon: M.DABS_MARGIN_KM + 15.0   # Abstand minus Radius 15 km = Marge
    try:
        cases = [
            ("Beginn genau until", dabs_eintrag(fenster=[(until, until + h)]), "zeit"),
            ("Beginn 1 s vor until", dabs_eintrag(fenster=[(until - s, until + h)]), None),
            ("ein Fenster vor, eines nach until", dabs_eintrag(fenster=[(until - 3 * h, until - 2 * h), (until + s, until + h)]), None),
            ("Zeit leer", dabs_eintrag(fenster=[]), None),
            ("Zeit unlesbar", dabs_eintrag(fenster=[(until + s, until + h), None]), None),
            ("Untergrenze genau FL150", dabs_eintrag(unten_ft=15000), "hoehe"),
            ("Untergrenze 14999 ft", dabs_eintrag(unten_ft=14999), None),
            ("Untergrenze unlesbar", dabs_eintrag(unten_ft=None), None),
            ("Abstand minus Radius gleich Marge", dabs_eintrag(), None),
            ("Abstand minus Radius über der Marge", dabs_eintrag(radius_km=14.99), "ort"),
            ("Mitte unlesbar", dabs_eintrag(mitte=None, radius_km=1.0), None),
            ("Zeit vor Höhe vor Ort", dabs_eintrag(fenster=[(until, until + h)], unten_ft=20000, radius_km=1.0), "zeit"),
        ]
        bad = [(n, M.dabs_outside(e, until), w) for n, e, w in cases if M.dabs_outside(e, until) != w]
    finally:
        M.dabs_distance_km = real
    check("DABS-Speicher: dabs_outside() an den Grenzen (Beginn = until ist «zeit», FL150 «hoehe», Marge gleich ist innen, "
          "Unlesbares innen)", not bad, bad)
    src = json.loads(ftxt("dabs_20261201.json"))
    doc = M.dabs_from_cache(src)
    now = M.parse_iso(src["abgerufen_utc"])
    cache = M.dabs_to_cache(doc, now)
    text = json.dumps(cache, indent=2, ensure_ascii=False) + "\n"
    back = json.loads(text)
    check("DABS-Speicher: Schema 2 mit Filtertext, je Eintrag «ausserhalb» (None, ort, hoehe, zeit); sonst wie Schema 1",
          back["schema_version"] == 2 and back["filter"] == M.DABS_FILTER_TEXT
          and all(e["ausserhalb"] in (None, "ort", "hoehe", "zeit") for e in back["eintraege"])
          and [{k: v for k, v in e.items() if k != "ausserhalb"} for e in back["eintraege"]] == src["eintraege"]
          and {k: v for k, v in back.items() if k not in ("schema_version", "filter", "eintraege", "flugtag_bis_utc")}
          == {k: v for k, v in src.items() if k not in ("schema_version", "eintraege")},
          {k: back.get(k) for k in ("schema_version", "filter")})
    # M1 (08.12.2026 abends): Ende des Flugtags im Speicher = until, das dabs_block() aus run_briefing() bekommt
    # (sset = sun_times(Tag in TZ)[1], plus DABS_AFTER_SUNSET_MIN); die Seite zählt Fenster ab dort im Fluggebiet nicht
    sset = M.sun_times(now.astimezone(M.TZ).date())[1]
    check("DABS-Speicher: flugtag_bis_utc = until von dabs_block (Sonnenuntergang + 30 min, ISO-UTC)",
          back["flugtag_bis_utc"] == M.iso(sset.astimezone(timezone.utc) + timedelta(minutes=M.DABS_AFTER_SUNSET_MIN))
          and back["flugtag_bis_utc"].endswith("+00:00"), back.get("flugtag_bis_utc"))
    # N4: Beginn zwischen Sonnenuntergang und +30 min zählt (ausserhalb None), Beginn genau am Ende des Flugtags nicht;
    # «leer» nur ohne Einträge
    day = date(2026, 12, 8)
    su = M.sun_times(day)[1]
    t0 = utc(2026, 12, 8, 7, 0)
    nah = dict(mitte=(M.LAT, M.LON), radius_km=1.0, unten_ft=0)
    p = {"datum": day, "version": 1, "stand": t0, "leer": False, "eintraege": [
        dabs_eintrag(fenster=[(su + timedelta(minutes=10), su + timedelta(hours=2))], **nah),
        dabs_eintrag(fenster=[(su + timedelta(minutes=29, seconds=59), su + timedelta(hours=2))], **nah),
        dabs_eintrag(fenster=[(su + timedelta(minutes=M.DABS_AFTER_SUNSET_MIN), su + timedelta(hours=2))], **nah)]}
    c = M.dabs_to_cache(p, t0)
    lt = M.dabs_to_cache(dict(p, leer=True), t0)
    ll = M.dabs_to_cache(dict(p, leer=True, eintraege=[]), t0)
    check("DABS-Speicher (N4): Beginn zwischen Sonnenuntergang und +30 min «ausserhalb» None, ab +30 min «zeit»; "
          "«leer» nur ohne Einträge",
          [e["ausserhalb"] for e in c["eintraege"]] == [None, None, "zeit"]
          and c["flugtag_bis_utc"] == M.iso(su + timedelta(minutes=M.DABS_AFTER_SUNSET_MIN))
          and lt["leer"] is False and ll["leer"] is True and c["leer"] is False,
          ([e["ausserhalb"] for e in c["eintraege"]], lt["leer"], ll["leer"], c.get("flugtag_bis_utc")))
    d2 = M.dabs_from_cache(back)
    check("DABS-Speicher: Schema 2 und Schema 1 lesbar (dabs_from_cache, dabs_current)",
          d2 is not None and d2["eintraege"][0]["fenster"] == doc["eintraege"][0]["fenster"]
          and M.dabs_current(back, now) is True and M.dabs_current(src, now) is True)
    day_until = M.sun_times(doc["datum"])[1] + timedelta(minutes=M.DABS_AFTER_SUNSET_MIN)
    inside = sorted((M.clip(e["gebiet"], 40), M.clip(e["notam"], 20)) for e in back["eintraege"] if e["ausserhalb"] is None)
    wrong = []
    for hh in (6, 8, 10, 12, 14, 16):
        t = utc(2026, 12, 1, hh, 0)
        if t <= day_until:
            got = sorted((x["gebiet"], x["notam"]) for x in M.dabs_hits(d2, t, day_until))
            if got != inside:
                wrong.append((hh, got))
    check("DABS-Speicher: Vertrag mit dabs_hits() – Treffer = Einträge mit «ausserhalb» None, zu jeder Zeit bis until",
          not wrong and inside == [("", "W3215/26"), ("LSR39B", "W3224/26")], (inside, wrong[:2]))
    try:
        exp = (REPO / "tests" / "fixtures" / "ki" / "dabs_speicher.json").read_text(encoding="utf-8")
    except OSError as e:
        exp = "FEHLT: %s" % e
    if exp != text and M is AB:            # nur für das echte Skript anzeigen, nicht für die Mutanten
        EXTRA["dabs_speicher"] = text
    check("DABS-Speicher: gleich tests/fixtures/ki/dabs_speicher.json (sonst den angezeigten Inhalt übernehmen)", exp == text,
          exp[:200])


def fall_heuberg(M):
    now = utc(2026, 11, 17, 9, 0)   # Di 17.11.2026, 10:00 Lokalzeit
    net = Net(route_for(M, now, xc_update="2026-11-17T06:00:00Z"))
    errors = []
    hb = M.heuberg_block(net, now, None, attempt_for(errors), errors)
    a, b = hb.get("a", {}), hb.get("b", {})
    check("Heuberg A aus der Tabelle der Gemeinde (17.11.: 06:45–22:30), Folgetage, Tippfehler 2025 als unsicher",
          not errors and a.get("ok") is True and a.get("heute") == {"datum": "2026-11-17", "von": "06:45", "bis": "22:30",
                                                                    "unsicher": False} and "rueckfall" not in a
          and [t["datum"] for t in a.get("folgetage", [])] == ["2026-11-18", "2026-11-19", "2026-11-20", "2026-11-21", "2026-11-22"]
          and a["folgetage"][2]["unsicher"] is True and a["folgetage"][3] == {"datum": "2026-11-21", "kein_schiessen": True,
                                                                              "unsicher": False}, (errors, a))
    check("Heuberg B aus XContest: heute nichts, nächste Aktivierung 24.11. 17:00–22:30, Fenster und Cache der IDs",
          b.get("ok") is True and b.get("heute") == [] and b.get("naechstes") == "24.11. 17:00–22:30"
          and len(b.get("fenster_utc", [])) == 5 and b.get("cache") == {"oaid": 932, "oalast": "2026-11-13T20:02:36Z",
                                                                         "airid": 9809051, "airid_a": 9809050,
                                                                         "gesteuert": True, "gesteuert_a": True}, b)
    net2 = Net(route_for(M, now, xc_update="2026-11-17T06:00:00Z"))
    M.heuberg_block(net2, now, hb, attempt_for([]), [])
    check("Heuberg zweiter Lauf: IDs aus dem Cache, die grosse Datendatei wird nicht geholt",
          not any(u.endswith("/data/932") for _, u, _ in net2.calls) and any(u.endswith("/activations/932") for _, u, _ in net2.calls),
          net2.calls)
    now2 = utc(2026, 12, 1, 19, 25)
    net3 = Net(route_for(M, now2, extra={M.HB_A_URL: Resp(200, "<html>neues Layout</html>")}))
    errors = []
    hb3 = M.heuberg_block(net3, now2, None, attempt_for(errors), errors)
    check("Heuberg A: Tabelle unlesbar -> ersatzweise XContest mit Grund; Fehler in fehler",
          hb3["a"].get("rueckfall") is True and hb3["a"].get("fenster_utc") == [] and errors == [
              "Heuberg A (Schiesswarnung): ValueError: Format unbekannt: Abschnitt Truppenübungsplatz Heuberg fehlt"]
          and hb3["a"]["grund"] == errors[0], (errors, hb3["a"]))

    # Stand 28.12.2026: fehlender Eintrag, Abdeckung, Kennung, tolerante Tabelle; die Antworten sind aus den Fixtures gebaut
    def lauf(jetzt, tabelle=None, ohne=(), valid=None, data=None):
        """heuberg_block mit abgewandelten Antworten; ohne: airid ohne Eintrag, valid: Abdeckung der Aktivierungsdatei."""
        acts = json.loads(ftxt("xc_activations_932.json"))
        for airid in ohne:
            del acts["activations"][airid]
        acts["valid"] = valid or acts["valid"]
        extra = {M.HB_XC_API + "/activations/932": Resp(200, json.dumps(acts))}
        if tabelle is not None:
            extra[M.HB_A_URL] = Resp(200, tabelle)
        if data is not None:
            extra[M.HB_XC_API + "/data/932"] = Resp(200, json.dumps(data))
        errs = []
        return M.heuberg_block(Net(route_for(M, jetzt, xc_update=jetzt.isoformat(), extra=extra)), jetzt, None,
                               attempt_for(errs), errs)

    ab = "2026-11-16T08:03:47Z"
    b = lauf(now, ohne=["9809051"], valid=[[ab, "2026-11-18T08:03:47Z"]])["b"]
    check("Heuberg B ohne Eintrag, valid deckt bis Ende des Flugtags: ok, kein_eintrag, keine Fenster",
          b.get("ok") is True and b.get("kein_eintrag") is True and b.get("heute") == [] and b.get("fenster_utc") == []
          and b.get("naechstes") is None, b)
    b = lauf(now, ohne=["9809051"], valid=[[ab, "2026-11-17T12:00:00Z"]])["b"]
    check("Heuberg B ohne Eintrag, valid endet vor Ende des Flugtags: keine Aussage, Meldung ungekürzt mit dem Ende",
          b.get("ok") is False and "fenster_utc" not in b and b.get("fehler") ==
          "Heuberg B (XContest): ValueError: ED-R 132 B ohne Eintrag, Abdeckung der Aktivierungsdaten reicht nicht bis Ende "
          "des Flugtags (gültig bis 2026-11-17T12:00:00Z)", b)
    data = json.loads(ftxt("xc_data_932.json"))
    for x in data["airspaces"]:
        if x["persistentid"] == "5-EDR132B":
            del x["activations"]
    bs = [lauf(now, ohne=o, valid=[[ab, "2026-11-18T08:03:47Z"]], data=data)["b"] for o in (["9809051"], [])]
    check("Heuberg B laut Datendatei nicht aktivierungsgesteuert (Schlüssel activations fehlt): keine Aussage, auch mit Eintrag",
          all(b.get("ok") is False and "fenster_utc" not in b
              and "nicht als aktivierungsgesteuert bekannt" in b.get("fehler", "") for b in bs), bs)
    echt = ftxt("schiesswarnung_2026-12-28.html")
    a28, a26 = (lauf(utc(2026, 12, d, 9, 0), tabelle=echt)["a"] for d in (28, 26))
    check("Heuberg A, echte Tabelle vom 28.12.2026 mit Tippfehlern: am 28.12. «Kein Schiessen» ohne Vorbehalt, am 26.12. "
          "(Jahr «20262») unsicher",
          a28.get("heute") == {"datum": "2026-12-28", "kein_schiessen": True, "unsicher": False}
          and a26.get("heute") == {"datum": "2026-12-26", "kein_schiessen": True, "unsicher": True}
          and not any("zeilen_unlesbar" in x or "rueckfall" in x for x in (a28, a26)), (a28, a26))
    alt = "Dienstag, 17.11.2026</td><td>06:45 Uhr bis 22:30 Uhr"
    unklar = ftxt("stetten_heuberg.html").replace(alt, alt.replace(" Uhr bis", " bis"))
    grund = "Heuberg A (Schiesswarnung): HeubergUnklar: Format unbekannt: Angabe für heute unlesbar"
    a_ohne = lauf(now, tabelle=unklar, ohne=["9809050"], valid=[[ab, "2026-11-18T08:03:47Z"]])["a"]
    a_mit = lauf(now, tabelle=unklar)["a"]
    check("Heuberg A, Tabelle für heute unklar: ohne Fenster bei XContest bleibt der Tabellenfehler, mit Fenster heute Rückfall",
          a_ohne == {"ok": False, "quelle": M.HB_A_URL, "fehler": grund} and a_mit.get("ok") is True
          and a_mit.get("rueckfall") is True and a_mit.get("grund") == grund
          and a_mit.get("heute") == ["16.11. 01:00 bis 20.11. 01:00"], (a_ohne, a_mit))


def fall_skript(M):
    reset_data({"ai_status.json": "{}\n"})
    saved = {k: sys.modules.pop(k) for k in ("requests", "anthropic") if k in sys.modules}
    argv = sys.argv
    sys.argv = ["ai_briefing.py", "--check"]
    o, e = io.StringIO(), io.StringIO()
    try:
        with contextlib.redirect_stdout(o), contextlib.redirect_stderr(e):
            runpy.run_path(str(SRC), run_name="__main__")
        code = "kein SystemExit"
    except SystemExit as ex:
        code = ex.code
    except BaseException as ex:  # noqa: BLE001
        code = "EXC %s: %s" % (type(ex).__name__, ex)
    finally:
        sys.argv = argv
    loaded = [k for k in ("requests", "anthropic") if k in sys.modules]
    sys.modules.update(saved)
    check("als Skript «--check» (echte Uhr): Exit 0, genau eine Zeile due=true|false, ohne requests und anthropic",
          code == 0 and re.fullmatch(r"due=(?:true|false)\n", o.getvalue()) is not None and not loaded, (code, o.getvalue(), loaded))


# ── Mutationsproben: jede Änderung an einer sicherheits- oder kostenrelevanten Stelle muss ein Fall bemerken ──
def text_between(start, end):
    a = SRC_TEXT.index(start)
    return SRC_TEXT[a:SRC_TEXT.index(end, a) + len(end)]


EDSF_DABS_AREA = ("DABS_AREA = ((47.56, 7.59), (47.634, 7.941), (47.70, 8.63), (47.44, 8.23), (47.35, 7.90),\n"
                  "             (47.18, 7.42), (47.13, 7.06), (47.08, 6.80), (47.35, 6.95), (47.42, 7.08))")
EDSF_EDR_AREA = ("EDR_AREA = ((47.634, 7.941), (47.61, 7.66), (47.99, 7.85), (48.47, 7.94), (48.76, 8.24), (48.89, 8.70),\n"
                 "            (48.52, 9.06), (48.41, 9.49), (48.09, 9.22), (47.76, 8.84), (47.62, 8.21))")
MUTANTEN = [
    ("Deckel 400 statt 40 USD", "MONTHLY_BUDGET_USD = 40.0", "MONTHLY_BUDGET_USD = 400.0", fall_deckel),
    ("Deckel greift erst über 40 USD (> statt >=)", 'float(st.get("cost_month_usd") or 0) >= MONTHLY_BUDGET_USD',
     'float(st.get("cost_month_usd") or 0) > MONTHLY_BUDGET_USD', fall_deckel),
    ("Lauf ohne Reserve-Schritt schreibt die Reserve nicht vor dem Aufruf",
     "        reserve(record, now, key, slot)\n        write_json(record)\n\n    try:",
     "        reserve(record, now, key, slot)\n\n    try:", fall_reserve),
    ("--reserve bucht nichts", "        reserve(record, now, key, slot)\n        write_json(record)\n        print(",
     "        write_json(record)\n        print(", fall_reserve),
    ("Reserve bucht keine Kosten", "    book(record, now, RESERVE_USD)\n", "", fall_reserve),
    ("dritter Slot 14:35 statt 14:30", "FIXED_SLOTS = ((7, 30), (11, 0), (14, 30))", "FIXED_SLOTS = ((7, 30), (11, 0), (14, 35))",
     fall_slots),
    ("Sonnenaufgang + 0 statt + 20 min", "SLOT_MIN_AFTER_SUNRISE = 20  #", "SLOT_MIN_AFTER_SUNRISE = 0  #", fall_slots),
    ("Zeitzone Europe/London", 'TZ = ZoneInfo("Europe/Berlin")', 'TZ = ZoneInfo("Europe/London")', fall_slots),
    ("vier Versuche je Tag", "MAX_ATTEMPTS_PER_DAY = 3", "MAX_ATTEMPTS_PER_DAY = 4", fall_konstanten),
    ("Meter-Kontrolle erkennt «m» nicht mehr", 'METER_RE = re.compile(r"\\d\\s*(?:m|Metern?)',
     'METER_RE = re.compile(r"\\d\\s*(?:mm|Metern?)', fall_meter),
    ("Meter-Warnung nicht in korrekturen", "        print(f\"warning: {w}\", file=sys.stderr)\n        corrections.append(w)\n",
     "        print(f\"warning: {w}\", file=sys.stderr)\n", fall_meter),
    ("DABS-Gebiet wie EDSF", text_between("DABS_AREA = (", ", (47.42, 7.08))"), EDSF_DABS_AREA, fall_gebiete),
    ("dipul-Gebiet wie EDSF", text_between("EDR_AREA = (", ", (47.62, 8.21))"), EDSF_EDR_AREA, fall_gebiete),
    ("Windzeile Seitenwind-Seite vertauscht", 'side = "von rechts" if cw > 0 else "von links"',
     'side = "von links" if cw > 0 else "von rechts"', fall_windzeile),
    # Schlüssel-Sperre und Wetterstation am Platz (02.12.2026)
    ("Schlüssel-Sperre entfernt", "\nbriefing_due = with_key_lock(briefing_due)\n", "\n", fall_schluessel),
    ("Schlüssel-Sperre greift auch ohne Variable", 'return value is not None and value != "true"',
     'return value != "true"', fall_check_ausgabe),
    ("Schlüssel-Sperre nur bei genau «false» (alte Regel)", 'return value is not None and value != "true"',
     'return value == "false"', fall_schluessel),
    # Sperre der Rückenwindpiste und Böe ohne durchgehenden Gegenwind in der Windzeile (Nachprüfung 02.12.2026)
    ("Platz: Sperre erst über 4 kt", "PLATZ_LOCK_KT = 3.0 ", "PLATZ_LOCK_KT = 4.0 ", fall_platz),
    ("Platz: Sperre erst ab 2 kt Rückenwind", "PLATZ_LOCK_TAIL_KT = 1.0 ", "PLATZ_LOCK_TAIL_KT = 2.0 ", fall_platz),
    ("Platz: Sperre ohne die 10-min-Richtung", '    if window[0]["dir10_deg"] is not None:\n        cands.append(',
     '    if False:\n        cands.append(', fall_platz),
    ("Platz: beide Pisten gesperrt nicht erkannt", "    if len(locked) == len(RUNWAYS):\n", "    if False:\n", fall_platz),
    ("Platz: Böe ohne durchgehenden Gegenwind kaufmännisch statt aufgerundet", "z = _ceil_kt(g * ", "z = _half_up(g * ",
     fall_platz),
    ("Platz: Fenster 60 statt 12 min", "PLATZ_WINDOW_MIN = 12\n", "PLATZ_WINDOW_MIN = 60\n", fall_platz),
    ("Platz: Frische 45 statt 20 min", "PLATZ_FRESH_MIN = 20\n", "PLATZ_FRESH_MIN = 45\n", fall_platz),
    ("Platz: QNH-Prüfung 20 statt 2 hPa", "QNH_CHECK_HPA = 2.0\n", "QNH_CHECK_HPA = 20.0\n", fall_platz),
    ("Platz: Windzeile mit dem grössten statt dem kleinsten Gegenwind",
     "hmin = int(math.floor(min(h for h, _ in comps) + 1e-9))", "hmin = int(math.floor(max(h for h, _ in comps) + 1e-9))",
     fall_platz),
    ("Platz: Meldung in der Zukunft nicht verworfen", "        if t > now + timedelta(minutes=PLATZ_FUTURE_MIN):\n",
     "        if False:\n", fall_platz),
    # DABS-Speicher Schema 2 (08.12.2026)
    ("DABS-Speicher: Fensterbeginn genau until zählt als innen", "all(w[0] >= until for w in wins)",
     "all(w[0] > until for w in wins)", fall_dabs_speicher),
    ("DABS-Speicher: Untergrenze FL150 zählt als innen",
     'if e["unten_ft"] is not None and e["unten_ft"] >= DABS_MAX_LOWER_FT:\n        return "hoehe"',
     'if e["unten_ft"] is not None and e["unten_ft"] > DABS_MAX_LOWER_FT:\n        return "hoehe"', fall_dabs_speicher),
    ("DABS-Speicher: weiter Schema 1", '"schema_version": 2, "parser"', '"schema_version": 1, "parser"', fall_dabs_speicher),
    ("DABS-Speicher: ohne «ausserhalb»", ', "ausserhalb": dabs_outside(e, until)}', '}', fall_dabs_speicher),
    ("DABS: dabs_hits() ohne den Filter dabs_outside()", "        if dabs_outside(e, until):\n            continue\n", "",
     fall_dabs_speicher),
    # 08.12.2026 abends: Ende des Flugtags im Speicher (M1), «leer» nur ohne Einträge (N4)
    ("DABS-Speicher: flugtag_bis_utc ohne die 30 min", '"flugtag_bis_utc": iso(until)',
     '"flugtag_bis_utc": iso(until - timedelta(minutes=DABS_AFTER_SUNSET_MIN))', fall_dabs_speicher),
    ("DABS-Speicher: leer auch mit Einträgen", '"leer": parsed.get("leer") is True and not entries',
     '"leer": parsed.get("leer") is True', fall_dabs_speicher),
    # ED-R 132 Heuberg (28.12.2026): Wege zu einem falschen «nicht aktiv gemeldet»
    ("Heuberg: Abdeckung nur zum Zeitpunkt des Laufs statt bis Ende des Flugtags", "gueltig <= max(now, ende)", "gueltig <= now",
     fall_heuberg),
    ("Heuberg: jeder Luftraum gilt als aktivierungsgesteuert",
     'self.gesteuert[teil] = isinstance(hits[0].get("activations"), list)', "self.gesteuert[teil] = True", fall_heuberg),
    ("Heuberg: nach unklarer Tabelle gilt XContest auch ohne Fenster heute",
     'if res is not None and (not unklar or res["heute"]):', "if res is not None:", fall_heuberg),
    ("Heuberg: repariertes Jahr gilt als sicher", "return (nah[0], True, False)", "return (nah[0], False, False)", fall_heuberg),
]


def probe(name, old, new, fn):
    n = SRC_TEXT.count(old)
    if n != 1:
        check("Mutante «%s»: Stelle genau einmal im Skript" % name, False, n)
        return
    saved = R[:]
    R.clear()
    try:
        fn(load(SRC_TEXT.replace(old, new)))
    except Exception:  # noqa: BLE001
        R.append("FAIL Ausnahme " + traceback.format_exc()[-300:])
    got = R[:]
    R[:] = saved
    check("Mutante erkannt: " + name, any(x.startswith("FAIL") for x in got), got[-2:])


def fall_mutanten(M):
    for name, old, new, fn in MUTANTEN:
        probe(name, old, new, fn)


for fall in (fall_konstanten, fall_slots, fall_check_ausgabe, fall_schluessel, fall_jahreslauf, fall_deckel, fall_reserve,
             fall_e2e, fall_meter, fall_station, fall_platz, fall_platz_lauf, fall_dwd, fall_windzeile, fall_gebiete,
             fall_open_meteo, fall_metar_taf, fall_dabs_text, fall_dabs_speicher, fall_heuberg, fall_skript, fall_mutanten):
    try:
        fall(AB)
    except Exception:  # noqa: BLE001
        R.append("FAIL " + fall.__name__ + " :: TEST-AUSNAHME " + traceback.format_exc()[-900:])
os.replace = _replace
json.dumps({"lines": R, "extra": EXTRA}, ensure_ascii=False)
