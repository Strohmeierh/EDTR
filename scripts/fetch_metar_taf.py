#!/usr/bin/env python3
"""Latest METAR and TAF of Basel-Mulhouse (LFSB) for the EDTR dashboard.

Writes data/metar_taf.json, read by the dashboard (METAR/TAF card) and later by the AI briefing:

    {"schema_version": 1, "icao": "LFSB",
     "metar": {"rawOb": "METAR LFSB 011900Z AUTO 25002KT 6000 OVC024 05/04 Q1029 TEMPO 4000 BR BKN012",
               "obs_utc": "2026-12-01T19:00:00+00:00", "source": "aviationweather.gov",
               "temp": 5, "dewp": 4, "wdir": 250, "wspd": 2, "visib": 3.73, "altim": 1029,
               "cover": "OVC", "clouds": [{"cover": "OVC", "base": 2400}], "fltCat": "MVFR"},
     "taf": {"rawTAF": "TAF LFSB 011700Z 0118/0218 31004KT 6000 OVC018 TEMPO 0118/0203 4000 BR BKN012 ...",
             "issue_utc": "2026-12-01T17:00:00+00:00", "valid_from_utc": "2026-12-01T18:00:00+00:00",
             "valid_to_utc": "2026-12-02T18:00:00+00:00", "source": "aviationweather.gov"}}

Sources: 1. the aviationweather.gov data API (JSON), 2. the NOAA text files on tgftp.nws.noaa.gov
(line 1 'YYYY/MM/DD HH:MM' UTC, then the report; a TAF spans several lines). METAR and TAF are
fetched independently; per part, source 2 is asked only if source 1 delivered nothing usable.

- Raw texts are stored as received (a tgftp METAR has no leading "METAR"); the TAF is joined to one
  line with single spaces. The decoded METAR fields (DECODED) come only from the API: a fallback
  entry has none (the page then parses the raw text).
- Times are ISO 8601 with +00:00. valid_from_utc/valid_to_utc come from the API (validTimeFrom,
  validTimeTo); in the fallback they are computed from the DDHH/DDHH group of the TAF (also across a
  month end) or left out if that is not certain.
- An older report never replaces a newer one (obs_utc, issue_utc); at the same time an API entry is
  not replaced by the tgftp copy of the same report. A part that could not be fetched keeps its
  previous entry. Times more than MAX_FUTURE ahead of the clock are rejected (such an entry would
  block every later report).
- The file carries no fetch timestamp: it is written (atomically: temp file + replace) only when its
  content changes. An unreadable existing file is rebuilt from what was fetched.
- Exit code 1 only if neither source delivered a METAR. The file then keeps its METAR; a new TAF is
  still written (the commit step of the workflow runs with if: !cancelled()).

Standard library only (runs on the plain runner Python). http_get and utcnow are module functions,
so that tests can replace network and clock (tests/metar-taf/smoke.html, in Pyodide).
"""
import json
import math
import os
import re
import sys
import tempfile
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "metar_taf.json"
ICAO = "LFSB"
API_METAR = "https://aviationweather.gov/api/data/metar?ids=LFSB&format=json"
API_TAF = "https://aviationweather.gov/api/data/taf?ids=LFSB&format=json"
TGFTP_METAR = "https://tgftp.nws.noaa.gov/data/observations/metar/stations/LFSB.TXT"
TGFTP_TAF = "https://tgftp.nws.noaa.gov/data/forecasts/taf/stations/LFSB.TXT"
SRC_API = "aviationweather.gov"
SRC_TGFTP = "tgftp.nws.noaa.gov"
UA = "EDTR-Webcams-Dashboard/1.0 (+https://edtr.strowa.ch/)"
# decoded METAR fields taken over from the API as delivered (wdir may be "VRB", visib "6+");
# a field the API leaves out or sets to null is left out here as well
DECODED = ("temp", "dewp", "wdir", "wspd", "wgst", "visib", "altim", "wxString", "cover", "clouds", "fltCat")
MAX_FUTURE = timedelta(hours=1)      # report times later than now + MAX_FUTURE are not plausible
MAX_STAMP_GAP = timedelta(hours=24)  # tgftp: report time vs. file time in line 1
MAX_START_GAP = timedelta(hours=24)  # TAF: start of validity vs. issue time
MAX_TAF_SPAN = timedelta(hours=30)   # TAF: longest validity
STATION_RE = re.compile(r"\b%s\b" % ICAO)
TIME_RE = re.compile(r"\b%s\s+(\d{2})(\d{2})(\d{2})Z(?=\s|$)" % ICAO)
VALID_RE = re.compile(r"\b%s\s+\d{6}Z\s+(\d{2})(\d{2})/(\d{2})(\d{2})(?=\s|$)" % ICAO)


def http_get(url: str) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return r.read().decode("utf-8", "replace")


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).replace(microsecond=0).isoformat()


def parse_iso(value):
    """Aware datetime from an ISO 8601 text (trailing Z or no zone = UTC); None if not readable."""
    if not isinstance(value, str):
        return None
    text = value.strip()
    if text.endswith(("Z", "z")):
        text = text[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(text)
    except ValueError:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def from_epoch(value):
    """Aware UTC datetime from epoch seconds (int or float, not bool); None otherwise."""
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    try:
        return datetime.fromtimestamp(value, timezone.utc)
    except (OverflowError, OSError, ValueError):
        return None


def plain_json(value) -> bool:
    """True for JSON values without NaN/Infinity (json.loads accepts them, browsers do not)."""
    if isinstance(value, float):
        return math.isfinite(value)
    if value is None or isinstance(value, (str, int)):
        return True
    if isinstance(value, list):
        return all(plain_json(v) for v in value)
    if isinstance(value, dict):
        return all(isinstance(k, str) and plain_json(v) for k, v in value.items())
    return False


def json_list(text: str) -> list:
    """Parsed API answer; an empty body (HTTP 204) counts as an empty list."""
    data = json.loads(text) if text.strip() else []
    return data if isinstance(data, list) else []


def near(anchor: datetime, day: int, hour: int, minute: int = 0):
    """The UTC time with this day of month, hour and minute that lies closest to anchor, searched in
    the anchor's month and the months before and after (hour 24 = 00:00 of the next day); None if
    the day exists in none of them."""
    best = None
    for step in (-1, 0, 1):
        month0 = anchor.month - 1 + step
        year, month = anchor.year + month0 // 12, month0 % 12 + 1
        try:
            t = datetime(year, month, day, tzinfo=timezone.utc) + timedelta(hours=hour, minutes=minute)
        except ValueError:
            continue
        if best is None or abs(t - anchor) < abs(best - anchor):
            best = t
    return best


def report_time(text: str, anchor: datetime):
    """Time of the DDHHMMZ group after the station, resolved near anchor (file time of tgftp); None if
    the group is missing or invalid or the time lies more than MAX_STAMP_GAP away from anchor."""
    m = TIME_RE.search(text)
    if not m:
        return None
    day, hour, minute = (int(g) for g in m.groups())
    if not (1 <= day <= 31 and hour <= 23 and minute <= 59):
        return None
    t = near(anchor, day, hour, minute)
    return t if t is not None and abs(t - anchor) <= MAX_STAMP_GAP else None


def valid_period(raw: str, issue: datetime):
    """(start, end) from the DDHH/DDHH group after the issue time, resolved around the issue time (also
    across a month or year end; hour 24 = 00:00 of the next day); None if that is not certain."""
    m = VALID_RE.search(raw)
    if not m:
        return None
    d1, h1, d2, h2 = (int(g) for g in m.groups())
    if not (1 <= d1 <= 31 and 1 <= d2 <= 31 and h1 <= 24 and h2 <= 24):
        return None
    start = near(issue, d1, h1)
    if start is None or abs(start - issue) > MAX_START_GAP:
        return None
    end = near(start + MAX_TAF_SPAN / 2, d2, h2)
    if end is None or not timedelta(0) < end - start <= MAX_TAF_SPAN:
        return None
    return start, end


def metar_from_api(now: datetime):
    """Newest usable LFSB METAR of the API, with the decoded fields; None if there is none."""
    best = None
    for m in json_list(http_get(API_METAR)):
        if not isinstance(m, dict) or m.get("icaoId") != ICAO:
            continue
        raw, t = m.get("rawOb"), from_epoch(m.get("obsTime")) or parse_iso(m.get("obsTime"))
        if not isinstance(raw, str) or not STATION_RE.search(raw) or t is None or t > now + MAX_FUTURE:
            continue
        if best is None or t > best[0]:
            entry = {"rawOb": raw.strip(), "obs_utc": iso(t), "source": SRC_API}
            entry.update((k, m[k]) for k in DECODED if m.get(k) is not None and plain_json(m[k]))
            best = (t, entry)
    return best[1] if best else None


def tgftp_report(url: str):
    """(file time from line 1, report lines joined with single spaces) of a NOAA text file; None if the
    file does not look like one."""
    lines = [ln.strip() for ln in http_get(url).splitlines() if ln.strip()]
    if len(lines) < 2:
        return None
    try:
        stamp = datetime.strptime(lines[0], "%Y/%m/%d %H:%M").replace(tzinfo=timezone.utc)
    except ValueError:
        return None
    return stamp, " ".join(lines[1:])


def metar_from_tgftp(now: datetime):
    """Fallback: the METAR of tgftp, raw text only; None if not usable."""
    got = tgftp_report(TGFTP_METAR)
    if got is None:
        return None
    stamp, raw = got
    t = report_time(raw, stamp)
    if t is None or t > now + MAX_FUTURE:
        return None
    return {"rawOb": raw, "obs_utc": iso(t), "source": SRC_TGFTP}


def taf_entry(raw: str, issue: datetime, valid, source: str) -> dict:
    entry = {"rawTAF": raw, "issue_utc": iso(issue)}
    if valid:
        entry["valid_from_utc"], entry["valid_to_utc"] = iso(valid[0]), iso(valid[1])
    entry["source"] = source
    return entry


def taf_from_api(now: datetime):
    """Newest usable LFSB TAF of the API; None if there is none."""
    best = None
    for f in json_list(http_get(API_TAF)):
        if not isinstance(f, dict) or f.get("icaoId") != ICAO:
            continue
        raw, issue = f.get("rawTAF"), parse_iso(f.get("issueTime")) or from_epoch(f.get("issueTime"))
        if not isinstance(raw, str) or not STATION_RE.search(raw) or issue is None or issue > now + MAX_FUTURE:
            continue
        raw = " ".join(raw.split())
        start, end = from_epoch(f.get("validTimeFrom")), from_epoch(f.get("validTimeTo"))
        valid = (start, end) if start is not None and end is not None and start < end else valid_period(raw, issue)
        if best is None or issue > best[0]:
            best = (issue, taf_entry(raw, issue, valid, SRC_API))
    return best[1] if best else None


def taf_from_tgftp(now: datetime):
    """Fallback: the TAF of tgftp (several lines, joined), validity from its DDHH/DDHH group."""
    got = tgftp_report(TGFTP_TAF)
    if got is None:
        return None
    stamp, text = got
    raw = " ".join(text.split())
    issue = report_time(raw, stamp)
    if issue is None or issue > now + MAX_FUTURE:
        return None
    return taf_entry(raw, issue, valid_period(raw, issue), SRC_TGFTP)


def usable(entry, raw_key: str, time_key: str, now: datetime) -> bool:
    """A previous entry is kept only if it is complete and plausible."""
    if not isinstance(entry, dict) or not isinstance(entry.get("source"), str) or not plain_json(entry):
        return False
    raw, t = entry.get(raw_key), parse_iso(entry.get(time_key))
    return isinstance(raw, str) and STATION_RE.search(raw) is not None and t is not None and t <= now + MAX_FUTURE


def choose(new, old, time_key: str):
    """The entry to keep: never an older report; at the same time the API entry stays."""
    if new is None or old is None:
        return new or old
    t_new, t_old = parse_iso(new[time_key]), parse_iso(old[time_key])
    if t_new != t_old:
        return new if t_new > t_old else old
    return old if old.get("source") == SRC_API and new["source"] != SRC_API else new


def fetch(part: str, sources, now: datetime):
    """One part (METAR or TAF): source 1, then source 2 only if source 1 had nothing usable."""
    for name, func in sources:
        try:
            entry = func(now)
        except Exception as e:  # noqa: BLE001 - any failure here just means: try the next source
            print(f"{part} {name} failed: {type(e).__name__}: {e}", file=sys.stderr)
            continue
        if entry is not None:
            return entry
        print(f"{part} {name}: no usable report", file=sys.stderr)
    return None


def load_prev() -> dict:
    """Content of the existing file; {} if it is missing or unreadable (it is then rebuilt)."""
    try:
        data = json.loads(OUT.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {}
    except (OSError, ValueError) as e:
        print(f"{OUT.name} unreadable ({type(e).__name__}), rebuilding it", file=sys.stderr)
        return {}
    if not isinstance(data, dict):
        print(f"{OUT.name} is not a JSON object, rebuilding it", file=sys.stderr)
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
    now = utcnow()
    prev = load_prev()
    old_metar = prev.get("metar") if usable(prev.get("metar"), "rawOb", "obs_utc", now) else None
    old_taf = prev.get("taf") if usable(prev.get("taf"), "rawTAF", "issue_utc", now) else None
    new_metar = fetch("METAR", ((SRC_API, metar_from_api), (SRC_TGFTP, metar_from_tgftp)), now)
    new_taf = fetch("TAF", ((SRC_API, taf_from_api), (SRC_TGFTP, taf_from_tgftp)), now)

    out = {"schema_version": 1, "icao": ICAO,
           "metar": choose(new_metar, old_metar, "obs_utc"),
           "taf": choose(new_taf, old_taf, "issue_utc")}
    for part, new, key in (("metar", new_metar, "obs_utc"), ("taf", new_taf, "issue_utc")):
        kept = out[part]
        if kept is None:
            print(f"{part.upper()}: none")
        elif kept is new:
            print(f"{part.upper()}: {kept[key]} from {kept['source']}")
        else:
            why = "nothing fetched" if new is None else f"fetched {new[key]} from {new['source']} is not newer"
            print(f"{part.upper()}: keeping {kept.get(key)} ({why})")

    if out["metar"] is None and out["taf"] is None:
        print("nothing to write, file left as it is")
    elif write_if_changed(json.dumps(out, ensure_ascii=False, indent=1, allow_nan=False) + "\n"):
        print(f"written: {OUT.name}")
    else:
        print("unchanged")
    if new_metar is None:
        print("no METAR from either source", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
