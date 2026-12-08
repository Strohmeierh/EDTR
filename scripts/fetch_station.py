#!/usr/bin/env python3
"""Weather station at the airfield EDTR (Ecowitt station of the LSG Suedwest) for the EDTR dashboard.

Reads the public share of the station on ecowitt.net (the club page embeds it as
https://www.ecowitt.net/home/share?authorize=CQRWVB) and writes data/station.json, read by the dashboard (wind,
temperature and pressure at the airfield; MeteoSchweiz Moehlin is the fallback) and by the AI briefing:

    {"schema_version": 1, "name": "Herten-Rheinfelden EDTR", "source": "ecowitt.net share",
     "samples": [{"t_utc": "2026-12-01T22:08:21+00:00", "age_s": 64, "wind_kt": 1.0, "dir_deg": 25,
                  "dir10_deg": 37, "gust_kt": 1.9, "temp_c": 5.0, "dew_c": 2.0, "hum_pct": 81,
                  "qfe_hpa": 996.6, "qnh_rel_hpa": 1030.5}],
     "utc_offset": "3600", "problem": null}

- Fetch: one pair of requests per run, both every time (stateless), no retry, 10 s timeout, no cookies:
  POST index/get_device_list (authorize) for the device_id, then POST index/home (authorize, device_id). The second
  request is made only if the first one delivered a device_id. The final address of each answer must still be
  https://www.ecowitt.net; the body is read as JSON whatever its Content-Type (the API sends text/html).
- Checks, the first failure in this order sets problem.code: http (transfer failed, other host) -> format (no JSON,
  an HTML page, unexpected shape, not exactly one device) -> errcode (not "0") -> no_device (empty device list) ->
  time -> unit -> value.
- Time of the report: t = fetch time - timespan (seconds since the last report of the station, a number 0...900).
  Cross-check per group (wind, temperature and pressure carry their own labels): the labels of the fields used must
  be equal, exactly "Today H:MM" and within 2 min (modulo 24 h) of t in Europe/Berlin local time. The offset comes
  from the EU rule (summer time from the last Sunday in March to the last Sunday in October, each 01:00 UTC), so the
  runner needs no tz database; the UTC_offset of the answer is only logged and stored. "Yesterday ...", a date or any
  other form: the group is not used.
- Units are checked, never converted (the values come in the display units of the owner; the field names are
  Ecowitt's imperial names): temperature and dew point degrees C, wind and gust knots, direction degrees, humidity %,
  pressure hPa. Values only as plain decimal text within fixed ranges; directions 0...360, 360 -> 0.
- A sample is made only with a usable wind speed (time, unit and value checked); every other field may be null.
- Writing: a new sample only for a new report (more than 45 s from the newest stored one; a report older than that
  is the problem time). Newest first, at most 40 samples, at most 185 min before the newest one. No fetch timestamp:
  the file is written (atomically: temp file + replace) only when its content changes, problem.since_utc stays as
  long as the code stays. On a failure the stored samples remain; an unreadable existing file is rebuilt.
- The file holds no text from the answer except the checked station name (few harmless characters, at most 60) and
  utc_offset (digits and sign); the log shows short fixed diagnostics only, never text from the answer.
- Exit code 0, also after every failure above (the dashboard then uses Moehlin); 1 only after an unexpected error.

Standard library only (runs on the plain runner Python). http_post and utcnow are module functions, so that tests
can replace network and clock (tests/station/smoke.html, in Pyodide).
"""
import json
import math
import os
import re
import sys
import tempfile
import traceback
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "station.json"
HOST = "www.ecowitt.net"
URL_LIST = "https://www.ecowitt.net/index/get_device_list"
URL_HOME = "https://www.ecowitt.net/index/home"
# share code of the station: public, the club page (lsg-suedwest.de, Webcam) embeds the share link with it
AUTHORIZE = "CQRWVB"
UA = "EDTR-Webcams-Dashboard/1.0 (+https://edtr.strowa.ch/)"
SOURCE = "ecowitt.net share"
TIMEOUT = 10                        # s per request
MAX_BYTES = 1000000                 # a longer answer is not the API
CHAIN = ("http", "format", "errcode", "no_device", "time", "unit", "value")  # order of problem.code
MAX_TIMESPAN = 900                  # s: an older report is not used
LABEL_TOLERANCE = 120               # s: label vs. time of the report
SAME_REPORT = timedelta(seconds=45)
MAX_SAMPLES = 40
MAX_SPAN = timedelta(minutes=185)   # oldest sample vs. the newest one (3 h for the history curve on the page, Paket 2)
MAX_FUTURE = timedelta(seconds=60)  # stored times later than now + MAX_FUTURE are not plausible
DEG_C = ("\u2103", "\u00b0C")  # as delivered: U+2103; also accepted: degree sign + C
DEG = ("\u00ba", "\u00b0")  # as delivered: U+00BA (ordinal indicator); also accepted: degree sign
# per group the fields used: (field, allowed units, ((output key, key in the field, low, high, kind), ...))
GROUPS = (
    ("wind", (
        ("windspeedmph", ("knots",), (("wind_kt", "value", 0, 100, "float"),)),
        ("winddir", DEG, (("dir_deg", "value", 0, 360, "dir"), ("dir10_deg", "avg10m", 0, 360, "dir"))),
        ("windgustmph", ("knots",), (("gust_kt", "value", 0, 150, "float"),)),
    )),
    ("temp", (
        ("tempf", DEG_C, (("temp_c", "value", -40, 50, "float"),)),
        ("drew_temp", DEG_C, (("dew_c", "value", -60, 50, "float"),)),
        ("humidity", ("%",), (("hum_pct", "value", 1, 100, "int"),)),
    )),
    ("pressure", (
        ("baromabsin", ("hPa",), (("qfe_hpa", "value", 870, 1050, "float"),)),
        ("baromrelin", ("hPa",), (("qnh_rel_hpa", "value", 900, 1100, "float"),)),
    )),
)
# output key: (low, high, kind)
RULES = {spec[0]: spec[2:] for _, fields in GROUPS for _, _, specs in fields for spec in specs}
SAMPLE_KEYS = ("t_utc", "age_s", "wind_kt", "dir_deg", "dir10_deg", "gust_kt", "temp_c", "dew_c", "hum_pct",
               "qfe_hpa", "qnh_rel_hpa")
LABEL_RE = re.compile(r"Today ([0-9]{1,2}):([0-9]{2})")
NUMBER_RE = re.compile(r"-?[0-9]+(?:\.[0-9]+)?")
DEVICE_RE = re.compile(r"[A-Za-z0-9+/=_-]{1,128}")
NAME_RE = re.compile("[A-Za-z0-9 .,()/_\u00c4\u00d6\u00dc\u00e4\u00f6\u00fc\u00df-]{1,60}")
OFFSET_RE = re.compile(r"[+-]?[0-9]{1,5}")
KEEP = object()  # marker: this answer was not read, the stored value stays


class HostError(Exception):
    """The answer came from another address than https://www.ecowitt.net (after a redirect)."""


def http_post(url: str, fields: dict) -> str:
    """POST the fields form-encoded, return the answer as text. urlopen keeps no cookies; no retry."""
    req = urllib.request.Request(url, data=urllib.parse.urlencode(fields).encode("ascii"), method="POST", headers={
        "User-Agent": UA, "Accept": "application/json, text/plain, */*",
        "Content-Type": "application/x-www-form-urlencoded"})
    with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
        final = urllib.parse.urlsplit(getattr(r, "url", None) or "")
        if final.scheme != "https" or final.hostname != HOST:
            raise HostError()
        parts, size = [], 0
        while True:
            part = r.read(65536)
            if not part:
                break
            size += len(part)
            if size > MAX_BYTES:
                raise ValueError("answer longer than %d bytes" % MAX_BYTES)
            parts.append(part)
    return b"".join(parts).decode("utf-8-sig", "replace")


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).replace(microsecond=0).isoformat()


def parse_iso(value):
    """Aware UTC datetime in whole seconds from an ISO 8601 text (trailing Z or no zone = UTC); None otherwise."""
    if not isinstance(value, str):
        return None
    text = value.strip()
    if text.endswith(("Z", "z")):
        text = text[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(text)
        dt = dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc).replace(microsecond=0)
    except (ValueError, OverflowError):
        return None


def last_sunday(year: int, month: int) -> date:
    last = (date(year + 1, 1, 1) if month == 12 else date(year, month + 1, 1)) - timedelta(days=1)
    return last - timedelta(days=(last.weekday() + 1) % 7)


def berlin_offset(t: datetime) -> int:
    """UTC offset of Europe/Berlin in seconds at t. EU rule: summer time (+2 h) from the last Sunday in March to the
    last Sunday in October, each 01:00 UTC, otherwise +1 h; own rule, so the runner needs no tz database."""
    t = t.astimezone(timezone.utc)
    start, end = (datetime(d.year, d.month, d.day, 1, tzinfo=timezone.utc)
                  for d in (last_sunday(t.year, 3), last_sunday(t.year, 10)))
    return 7200 if start <= t < end else 3600


def label_ok(label, t: datetime) -> bool:
    """True if label is exactly "Today H:MM" and lies within LABEL_TOLERANCE of t in Berlin local time, modulo 24 h
    (a report from 23:59 fetched after midnight still fits)."""
    m = LABEL_RE.fullmatch(label) if isinstance(label, str) else None
    if m is None:
        return False
    hour, minute = int(m.group(1)), int(m.group(2))
    if hour > 23 or minute > 59:
        return False
    local = t.astimezone(timezone.utc) + timedelta(seconds=berlin_offset(t))
    diff = (hour * 3600 + minute * 60 - (local.hour * 3600 + local.minute * 60 + local.second)) % 86400
    return min(diff, 86400 - diff) <= LABEL_TOLERANCE


def number(text):
    """Value of a plain decimal text such as "-3.5"; None for anything else ("--", exponents, numbers, spaces)."""
    if not isinstance(text, str) or len(text) > 12 or NUMBER_RE.fullmatch(text) is None:
        return None
    x = float(text)
    return x if math.isfinite(x) else None


def convert(x: float, low, high, kind: str):
    """Checked value in its output type (float, int, direction 0...359); None outside low...high."""
    if not low <= x <= high:
        return None
    if kind == "float":
        return x + 0.0  # turns -0.0 into 0.0
    v = int(math.floor(x + 0.5))
    return v % 360 if kind == "dir" else v


def report_time(timespan, now: datetime):
    """(t, age in s) with t = now - timespan for a number 0...MAX_TIMESPAN; None for anything else (also text)."""
    if isinstance(timespan, bool) or not isinstance(timespan, (int, float)) or not 0 <= timespan <= MAX_TIMESPAN:
        return None
    age = int(math.floor(timespan + 0.5))
    return now - timedelta(seconds=age), age


def read_group(gname: str, fields, group, t, fails: list) -> dict:
    """Output values of one group, None where not usable; failures are added to fails as (code, where)."""
    out = {spec[0]: None for _, _, specs in fields for spec in specs}
    data = group.get("data") if isinstance(group, dict) else None
    if not isinstance(data, dict):
        fails.append(("format", gname))
        return out
    present = []
    for fname, units, specs in fields:
        if isinstance(data.get(fname), dict):
            present.append((fname, data[fname], units, specs))
        else:
            fails.append(("format", gname + "." + fname))
    if t is None or not present:
        return out
    labels = [f.get("time") for _, f, _, _ in present]
    if any(label != labels[0] for label in labels) or not label_ok(labels[0], t):
        fails.append(("time", gname))
        return out
    for fname, f, units, specs in present:
        if f.get("unit") not in units:
            fails.append(("unit", gname + "." + fname))
            continue
        for key, src, low, high, kind in specs:
            x = number(f.get(src))
            out[key] = None if x is None else convert(x, low, high, kind)
            if out[key] is None:
                fails.append(("value", gname + "." + fname))
    return out


def checked_name(value):
    """The station name if it is short and harmless (letters, digits, space and . , ( ) / _ -); None otherwise."""
    if isinstance(value, str) and value == value.strip() and NAME_RE.fullmatch(value):
        return value
    return None


def checked_offset(value):
    """utc_offset as text of digits with an optional sign (seconds, at most 14 h); None otherwise."""
    if type(value) is int and -50400 <= value <= 50400:
        return str(value)
    if isinstance(value, str) and OFFSET_RE.fullmatch(value) and abs(int(value)) <= 50400:
        return value
    return None


def describe(e: BaseException) -> str:
    """Short fixed description of a transfer failure (type, HTTP status); never text from the answer."""
    if isinstance(e, urllib.error.HTTPError):
        return "HTTP %s" % (e.code if isinstance(e.code, int) else "?")
    if isinstance(e, urllib.error.URLError):
        return "URLError/" + type(e.reason).__name__
    return type(e).__name__


def answer(url: str, fields: dict, what: str):
    """(JSON object, []) of one request, or (None, [(code, where)]) for the failures http, format and errcode."""
    try:
        text = http_post(url, fields)
    except Exception as e:  # noqa: BLE001 - every transfer failure is the problem http
        return None, [("http", what + ": " + describe(e))]
    try:
        obj = json.loads(text) if isinstance(text, str) else None
    except (ValueError, RecursionError):
        obj = None
    if not isinstance(obj, dict) or "errcode" not in obj:
        return None, [("format", what + ": no JSON object with errcode")]
    code = obj["errcode"]
    if not ((isinstance(code, str) and code == "0") or (type(code) is int and code == 0)):
        return None, [("errcode", what + ": errcode not 0")]
    return obj, []


class Fetched:
    """Outcome of one pair of requests; name and offset stay KEEP where that answer was not read."""

    def __init__(self):
        self.fails, self.name, self.offset, self.t, self.sample = [], KEEP, KEEP, None, None


def fetch(now: datetime) -> Fetched:
    """The pair of requests: device list, then (only with a device_id) the current values of that device."""
    got = Fetched()
    obj, got.fails = answer(URL_LIST, {"authorize": AUTHORIZE}, "list")
    if obj is None:
        return got
    devices = obj.get("list")
    if not isinstance(devices, list):
        got.fails = [("format", "list: no device list")]
        return got
    if not devices:
        got.fails = [("no_device", "list: empty")]
        return got
    dev = devices[0]
    dev_id = dev.get("device_id") if isinstance(dev, dict) else None
    if len(devices) != 1 or not isinstance(dev_id, str) or DEVICE_RE.fullmatch(dev_id) is None:
        got.fails = [("format", "list: not exactly one device with a usable device_id")]
        return got
    got.name = checked_name(dev.get("name"))
    print("list: one device, name %s" % (got.name or "not usable"))

    obj, got.fails = answer(URL_HOME, {"authorize": AUTHORIZE, "device_id": dev_id}, "home")
    if obj is None:
        return got
    data = obj.get("data")
    if not isinstance(data, dict):
        got.fails = [("format", "home: no data")]
        return got
    got.offset = checked_offset(obj.get("UTC_offset"))
    when = report_time(obj.get("timespan"), now)
    if when is None:
        got.fails.append(("time", "home: timespan"))
    values = {}
    for gname, fields in GROUPS:
        values.update(read_group(gname, fields, data.get(gname), when[0] if when else None, got.fails))
    print("home: timespan %s, UTC_offset %s" % (("%d s" % when[1]) if when else "not usable",
                                                got.offset or "not usable"))
    if when is not None and values["wind_kt"] is not None:
        got.t = when[0]
        got.sample = {"t_utc": iso(when[0]), "age_s": when[1]}
        got.sample.update((key, values[key]) for key in SAMPLE_KEYS[2:])
    return got


def stored_sample(s, now: datetime):
    """(t, sample) of a stored sample as this script writes it, in canonical form; None if anything is off."""
    if not isinstance(s, dict) or sorted(s) != sorted(SAMPLE_KEYS):
        return None
    t, age = parse_iso(s["t_utc"]), s["age_s"]
    if t is None or t > now + MAX_FUTURE or type(age) is not int or not 0 <= age <= MAX_TIMESPAN:
        return None
    out = {"t_utc": iso(t), "age_s": age}
    for key in SAMPLE_KEYS[2:]:
        low, high, kind = RULES[key]
        v = s[key]
        if v is None and key != "wind_kt":
            out[key] = None
        elif kind == "float" and type(v) in (int, float) and low <= v <= high:
            out[key] = float(v) + 0.0
        elif kind != "float" and type(v) is int and low <= v <= (359 if kind == "dir" else high):
            out[key] = v
        else:
            return None
    return t, out


def stored_samples(raw, now: datetime) -> list:
    """Valid stored samples as (t, sample), newest first, one per report (45 s); anything else is dropped."""
    found = [stored_sample(s, now) for s in raw] if isinstance(raw, list) else []
    good = sorted((c for c in found if c is not None), key=lambda c: c[0], reverse=True)
    out = []
    for c in good:
        if not out or out[-1][0] - c[0] > SAME_REPORT:
            out.append(c)
    if len(out) < len(found):
        print("stored samples dropped: %d" % (len(found) - len(out)))
    return out


def stored_problem(p, now: datetime):
    """The stored problem if it is one this script writes; None otherwise."""
    if isinstance(p, dict) and sorted(p) == ["code", "since_utc"] and p["code"] in CHAIN:
        since = parse_iso(p["since_utc"])
        if since is not None and since <= now + MAX_FUTURE:
            return {"code": p["code"], "since_utc": iso(since)}
    return None


def first(fails: list):
    """(code, where) of the failure that comes first in CHAIN; (None, "") without failures."""
    return min(fails, key=lambda f: CHAIN.index(f[0])) if fails else (None, "")


def load_prev() -> dict:
    """Content of the existing file; {} if it is missing, unreadable or of another schema (it is then rebuilt)."""
    try:
        data = json.loads(OUT.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {}
    except (OSError, ValueError, RecursionError) as e:
        print("%s unreadable (%s), rebuilding it" % (OUT.name, type(e).__name__), file=sys.stderr)
        return {}
    if not isinstance(data, dict) or type(data.get("schema_version")) is not int or data["schema_version"] != 1:
        print("%s is no station file of schema 1, rebuilding it" % OUT.name, file=sys.stderr)
        return {}
    return data


def write_if_changed(text: str) -> bool:
    """Write OUT atomically (temp file in the same folder, then replace) if its content differs."""
    data = text.encode("utf-8")
    try:
        if OUT.read_bytes() == data:
            return False
    except OSError:
        pass
    OUT.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=str(OUT.parent), prefix=OUT.name + ".", suffix=".tmp")
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(data)
        os.chmod(tmp, 0o644)
        os.replace(tmp, OUT)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise
    return True


def main() -> int:
    now = utcnow().replace(microsecond=0)
    prev = load_prev()
    samples = stored_samples(prev.get("samples"), now)
    problem = stored_problem(prev.get("problem"), now)
    name, offset = checked_name(prev.get("name")), checked_offset(prev.get("utc_offset"))

    got = fetch(now)
    name = name if got.name is KEEP else got.name
    offset = offset if got.offset is KEEP else got.offset
    fails = got.fails
    if got.sample is None:
        print("no usable report")
    else:
        newest = samples[0][0] if samples else None
        if newest is None or got.t - newest > SAME_REPORT:
            samples.insert(0, (got.t, got.sample))
            print("report %s: new sample" % got.sample["t_utc"])
        elif newest - got.t > SAME_REPORT:
            fails.append(("time", "report older than the newest sample"))
            print("report %s: older than the newest sample %s, not used" % (got.sample["t_utc"], iso(newest)))
        else:
            print("report %s: already stored" % got.sample["t_utc"])
    samples = [c for c in samples if samples[0][0] - c[0] <= MAX_SPAN][:MAX_SAMPLES]

    code, where = first(fails)
    if code is None:
        problem = None
        print("problem: none")
    else:
        if problem is None or problem["code"] != code:
            problem = {"code": code, "since_utc": iso(now)}
        print("problem: %s (%s), since %s" % (code, where, problem["since_utc"]))
    out = {"schema_version": 1, "name": name, "source": SOURCE, "samples": [s for _, s in samples],
           "utc_offset": offset, "problem": problem}
    if write_if_changed(json.dumps(out, ensure_ascii=False, indent=1, allow_nan=False) + "\n"):
        print("written: %s, samples: %d" % (OUT.name, len(samples)))
    else:
        print("unchanged, samples: %d" % len(samples))
    return 0


def guarded() -> int:
    """main() for the workflow: an unexpected error ends with exit code 1 and one short line (type and line in this
    script, no message: a message could quote the answer)."""
    try:
        return main()
    except Exception as e:  # noqa: BLE001 - see the docstring
        lines = [f.lineno for f in traceback.extract_tb(e.__traceback__) if f.filename == __file__]
        print("unexpected error: %s (line %s)" % (type(e).__name__, lines[-1] if lines else "?"), file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(guarded())
