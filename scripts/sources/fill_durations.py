"""Fills in lecture lengths the sources left out: from the audio file when there is one, else from the
YouTube page. Writes data/raw/durations.json ({"course/n": seconds}).
Run: python3 scripts/sources/fill_durations.py
"""
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from yale import get, mp3_seconds  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, "data", "raw", "durations.json")


def main():
    known = json.load(open(OUT)) if os.path.exists(OUT) else {}
    cat = json.load(open(os.path.join(ROOT, "public", "data", "catalog.json")))
    for c in cat["courses"]:
        for l in c["lectures"]:
            key = f"{c['id']}/{l['n']}"
            if l.get("seconds") or known.get(key):
                continue
            secs = mp3_seconds(l["audio"]) if l.get("audio") else None
            if not secs and l.get("yt"):
                page = get(f"https://www.youtube.com/watch?v={l['yt']}").decode("utf-8", "replace")
                m = re.search(r'"lengthSeconds":"(\d+)"', page)
                secs = int(m.group(1)) if m else None
            known[key] = secs
            print(key, secs, file=sys.stderr)
    json.dump(known, open(OUT, "w"), indent=0)


if __name__ == "__main__":
    main()
