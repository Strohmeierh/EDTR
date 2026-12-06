#!/usr/bin/env python3
"""Fetch cam images, compute SHA-1 hashes, update data/cam-status.json.

Schema:
    {
        "<wsrv.nl URL>": {
            "hash": "<sha1>",
            "lastChange": <ms_epoch>,
            "source": "origin" | "bot"
        }
    }

Preferred timestamp source is the origin server's HTTP Last-Modified header
(exact file mtime). When that's unavailable, we fall back to the bot's run
time -- which is imprecise because GitHub Actions cron drifts heavily.

Headers only (since 06.12.2026): for the hosts in HEAD_ONLY_HOSTS the job asks
only for the HTTP headers (HEAD) and takes the image time from Last-Modified,
instead of downloading a large image in every run. Their "hash" is then
"lm:<lastChange>" instead of a SHA-1.
"""
import email.utils
import hashlib
import json
import re
import sys
import time
from datetime import timezone
from pathlib import Path
from urllib.parse import unquote, urlparse

import requests

ROOT = Path(__file__).resolve().parent.parent
# Scan every HTML file in the repo root. The SRC_PATTERN below only picks up
# wsrv.nl cam URLs, so unrelated HTML files (404 page etc.) are ignored.
HTML_FILES = sorted(ROOT.glob("*.html"))
STATUS_FILE = ROOT / "data" / "cam-status.json"

# Only cams that route through wsrv.nl participate; cams embedded another way
# (e.g. a feratel iframe) get no entry. The key is the data-src value as written
# in the HTML; the page looks it up via getAttribute('data-src'), so data-src
# must not contain HTML entities such as &amp;.
SRC_PATTERN = re.compile(r'data-src="(https://wsrv\.nl/\?url=[^"]+)"')

TIMEOUT = 20
USER_AGENT = "Mozilla/5.0 (compatible; CamStatusBot/1.0)"

# Hosts with large images whose server reports the image time in Last-Modified:
# headers only (HEAD) instead of a download in every run. Reiselfingen: two
# panoramas of about 2 MB each, a new image about every minute. If the HEAD
# request fails or brings no usable Last-Modified, the image is downloaded as
# for every other camera.
HEAD_ONLY_HOSTS = {"sfg-reiselfingen.de"}


def collect_cam_urls():
    urls = set()
    for html_path in HTML_FILES:
        text = html_path.read_text(encoding="utf-8")
        urls.update(SRC_PATTERN.findall(text))
    return sorted(urls)


def origin_url(wsrv_url):
    prefix = "https://wsrv.nl/?url="
    if not wsrv_url.startswith(prefix):
        return wsrv_url
    raw = unquote(wsrv_url[len(prefix):])
    if not raw.startswith(("http://", "https://")):
        raw = "http://" + raw
    return raw


def fetch_meta(url):
    """Return (sha1_hex, last_modified_ms_or_None) or (None, None) on error."""
    try:
        r = requests.get(
            url,
            timeout=TIMEOUT,
            headers={"User-Agent": USER_AGENT, "Cache-Control": "no-cache"},
            allow_redirects=True,
        )
        r.raise_for_status()
        if not r.content:
            return None, None
        h = hashlib.sha1(r.content).hexdigest()
        return h, last_modified_ms(r.headers.get("Last-Modified"))
    except Exception as e:
        print(f"[warn] {url}: {e}", file=sys.stderr)
        return None, None


def last_modified_ms(value):
    """Value of a Last-Modified header as ms since the epoch, or None."""
    if not value:
        return None
    try:
        dt = email.utils.parsedate_to_datetime(value)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return int(dt.timestamp() * 1000)
    except (TypeError, ValueError, OverflowError):
        return None


def fetch_head(url):
    """Headers only: return ("lm:<ms>", ms) from Last-Modified, or (None, None)
    if the request fails, the file is empty or the header is missing."""
    try:
        r = requests.head(
            url,
            timeout=TIMEOUT,
            headers={"User-Agent": USER_AGENT, "Cache-Control": "no-cache"},
            allow_redirects=True,
        )
        r.raise_for_status()
    except Exception as e:
        print(f"[warn] HEAD {url}: {e}", file=sys.stderr)
        return None, None
    if r.headers.get("Content-Length") == "0":
        return None, None
    lm_ms = last_modified_ms(r.headers.get("Last-Modified"))
    if lm_ms is None:
        return None, None
    return f"lm:{lm_ms}", lm_ms


def fetch_status(url):
    """fetch_meta, but headers only for HEAD_ONLY_HOSTS. Without a usable HEAD
    answer the image is downloaded."""
    if (urlparse(url).hostname or "") in HEAD_ONLY_HOSTS:
        h, lm_ms = fetch_head(url)
        if h is not None:
            return h, lm_ms
    return fetch_meta(url)


def load_status():
    if STATUS_FILE.exists():
        try:
            return json.loads(STATUS_FILE.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            print("[warn] cam-status.json malformed, starting fresh",
                  file=sys.stderr)
    return {}


def save_status(data):
    STATUS_FILE.parent.mkdir(parents=True, exist_ok=True)
    STATUS_FILE.write_text(
        json.dumps(data, indent=2, sort_keys=True, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )


def main():
    now_ms = int(time.time() * 1000)
    status = load_status()
    cam_urls = collect_cam_urls()
    print(f"Checking {len(cam_urls)} cams")

    new_status = {}
    changed = 0

    for wsrv_url in cam_urls:
        origin = origin_url(wsrv_url)
        h, lm_ms = fetch_status(origin)
        prev = status.get(wsrv_url, {})

        if h is None:
            # Transient error: keep previous entry so we don't lose history.
            if prev:
                new_status[wsrv_url] = prev
            continue

        if prev.get("hash") == h:
            # Same image bytes. Refine lastChange if origin now reports a
            # better (Last-Modified) timestamp than what we stored.
            if lm_ms and prev.get("lastChange") != lm_ms:
                new_status[wsrv_url] = {
                    "hash": h, "lastChange": lm_ms, "source": "origin",
                }
            else:
                new_status[wsrv_url] = prev
        else:
            # Image changed. Prefer origin's Last-Modified; fall back to "now".
            last_change = lm_ms if lm_ms else now_ms
            source = "origin" if lm_ms else "bot"
            new_status[wsrv_url] = {
                "hash": h, "lastChange": last_change, "source": source,
            }
            changed += 1
            print(f"[update/{source}] {wsrv_url}")

        if h is not None and lm_ms is None:
            print(f"[no-last-modified] {origin}", file=sys.stderr)

    save_status(new_status)
    print(f"Done. {changed} entry/entries updated.")


if __name__ == "__main__":
    main()
