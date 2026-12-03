"""Checks every lecture's YouTube video against YouTube's own title for it (oEmbed), so a lecture never plays
the wrong video. Writes data/raw/yt-titles.json ({videoId: title or null if unavailable}).
Run: python3 scripts/sources/verify_youtube.py
"""
import concurrent.futures as cf
import json
import os
import sys
import urllib.error

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from yale import get  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RAW = os.path.join(ROOT, "data", "raw")
CACHE = os.path.join(RAW, "yt-titles.json")


def title(vid):
    try:
        data = get(f"https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v={vid}&format=json", tries=3)
        return vid, json.loads(data)["title"]
    except urllib.error.HTTPError as e:
        if e.code in (400, 401, 403, 404):
            return vid, None  # removed, private or not embeddable
        raise
    except Exception:  # noqa: BLE001
        return vid, "?"


def main():
    known = json.load(open(CACHE)) if os.path.exists(CACHE) else {}
    ids = set()
    for f in ("yale.json", "mit.json", "extra.json"):
        p = os.path.join(RAW, f)
        if not os.path.exists(p):
            continue
        for c in json.load(open(p)):
            for lec in c["lectures"]:
                if lec.get("youtube"):
                    ids.add(lec["youtube"])
    # Replacement videos named in the catalogue builder are checked too.
    import re
    build = open(os.path.join(ROOT, "scripts", "build-catalog.mjs")).read()
    fixes = build[build.index("const VIDEO_FIXES"):build.index("}", build.index("const VIDEO_FIXES"))]
    ids.update(re.findall(r": '([A-Za-z0-9_-]{11})'", fixes))
    todo = [v for v in ids if v not in known or known[v] == "?"]
    with cf.ThreadPoolExecutor(6) as pool:
        for vid, t in pool.map(title, todo):
            known[vid] = t
    json.dump(known, open(CACHE, "w"), ensure_ascii=False, indent=0)
    print(f"{len(ids)} videos, {sum(1 for v in ids if known.get(v) is None)} unavailable, "
          f"{sum(1 for v in ids if known.get(v) == '?')} unchecked", file=sys.stderr)


if __name__ == "__main__":
    main()
