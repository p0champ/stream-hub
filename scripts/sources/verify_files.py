"""Checks every downloadable file (Yale MP3s, MIT MP4s on archive.org) exists, so Listen and Download never
point at a dead link. Writes data/raw/files.json ({url: {"ok": bool, "bytes": n, "url": final_url}}).
Yale links with a doubled slash are tried with the slash fixed.
Run: python3 scripts/sources/verify_files.py
"""
import concurrent.futures as cf
import json
import os
import re
import sys
import urllib.error
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from yale import _ctx, get, mp3_seconds  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RAW = os.path.join(ROOT, "data", "raw")
OUT = os.path.join(RAW, "files.json")


def head(url):
    req = urllib.request.Request(url, method="HEAD", headers={"User-Agent": "Mozilla/5.0"})
    try:
        with urllib.request.urlopen(req, context=_ctx, timeout=60) as r:
            return r.status, int(r.headers.get("Content-Length") or 0)
    except urllib.error.HTTPError as e:
        return e.code, 0
    except Exception:  # noqa: BLE001
        return 0, 0


def check_yale(url):
    candidates = [url]
    fixed = re.sub(r"(?<!:)//+", "/", url)
    if fixed != url:
        candidates.append(fixed)
    for u in candidates:
        status, size = head(u)
        if status == 200 and size > 100_000:
            return url, {"ok": True, "bytes": size, "url": u, "seconds": mp3_seconds(u)}
    return url, {"ok": False, "bytes": 0, "url": url}


_items = {}


def archive_files(item):
    if item not in _items:
        data = json.loads(get(f"https://archive.org/metadata/{item}"))
        _items[item] = {f["name"]: int(f.get("size") or 0) for f in data.get("files", [])}
    return _items[item]


def check_archive(url):
    m = re.match(r"https?://(?:www\.)?archive\.org/download/([^/]+)/(.+)$", url)
    if not m:
        return url, {"ok": False, "bytes": 0, "url": url}
    item, name = m.group(1), urllib.request.unquote(m.group(2))
    try:
        files = archive_files(item)
    except Exception:  # noqa: BLE001
        return url, {"ok": None, "bytes": 0, "url": url}
    if name in files:
        return url, {"ok": True, "bytes": files[name], "url": f"https://archive.org/download/{item}/{m.group(2)}"}
    return url, {"ok": False, "bytes": 0, "url": url}


def main():
    known = json.load(open(OUT)) if os.path.exists(OUT) else {}
    yale, archive = set(), set()
    for c in json.load(open(os.path.join(RAW, "yale.json"))):
        for l in c["lectures"]:
            if l.get("audio"):
                yale.add(l["audio"])
    for c in json.load(open(os.path.join(RAW, "mit.json"))):
        for l in c["lectures"]:
            if l.get("video"):
                archive.add(l["video"])
    todo_y = [u for u in yale if not known.get(u, {}).get("ok")]
    todo_a = [u for u in archive if not known.get(u, {}).get("ok")]
    with cf.ThreadPoolExecutor(6) as pool:
        for u, r in pool.map(check_yale, todo_y):
            known[u] = r
    for u in todo_a:  # item metadata is cached, so sequential is quick
        known[u] = check_archive(u)[1]
    json.dump(known, open(OUT, "w"), indent=0)
    bad = [u for u in yale | archive if not known[u]["ok"]]
    print(f"{len(yale)} audio + {len(archive)} video files, {len(bad)} missing", file=sys.stderr)
    for u in sorted(bad):
        print("  missing:", u, file=sys.stderr)


if __name__ == "__main__":
    main()
