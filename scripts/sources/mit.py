"""Collects chosen MIT OpenCourseWare courses that have full lecture videos: YouTube video, downloadable MP4
(archive.org), captions (as transcript) and the course description.

Writes data/raw/mit.json and data/raw/mit-transcripts/<course>/<n>.json.
Run: python3 scripts/sources/mit.py
"""
import concurrent.futures as cf
import html
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from yale import get, text  # noqa: E402

BASE = "https://ocw.mit.edu"
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, "data", "raw")

COURSES = [
    "21l-011-the-film-experience-fall-2013",
    "9-13-the-human-brain-spring-2019",
    "6-034-artificial-intelligence-fall-2010",
    "18-01-single-variable-calculus-fall-2006",
    "18-06-linear-algebra-spring-2010",
    "7-012-introduction-to-biology-fall-2004",
    "6-0001-introduction-to-computer-science-and-programming-in-python-fall-2016",
    "14-01sc-principles-of-microeconomics-fall-2011",
    "18-650-statistics-for-applications-fall-2016",
    "24-118-paradox-and-infinity-spring-2019",
    "8-01sc-classical-mechanics-fall-2016",
    "15-401-finance-theory-i-fall-2008",
    "21h-001-how-to-stage-a-revolution-fall-2013",
    "17-40-american-foreign-policy-past-present-and-future-fall-2017",
    "5-111sc-principles-of-chemical-science-fall-2014",
    "14-73-the-challenges-of-world-poverty-spring-2011",
]


def vtt_to_chapters(vtt):
    """Captions → paragraphs of roughly a minute each, every paragraph starting at its timestamp."""
    cues = []
    for block in re.split(r"\n\s*\n", vtt.replace("\r", "")):
        m = re.search(r"(\d{2}):(\d{2}):(\d{2})[.,]\d{3}\s+-->\s+(\d{2}):(\d{2}):(\d{2})", block)
        if not m:
            continue
        start = int(m.group(1)) * 3600 + int(m.group(2)) * 60 + int(m.group(3))
        end = int(m.group(4)) * 3600 + int(m.group(5)) * 60 + int(m.group(6))
        lines = block.split("\n")
        at = next(i for i, line in enumerate(lines) if "-->" in line)
        body = " ".join(line.strip() for line in lines[at + 1:] if line.strip())
        body = html.unescape(re.sub(r"<[^>]+>", "", body))
        if body:
            cues.append((start, end, body))
    paras, cur, cur_start = [], [], None
    for start, _end, body in cues:
        if cur_start is None:
            cur_start = start
        cur.append(body)
        if start - cur_start >= 60 and body.rstrip().endswith((".", "?", "!")):
            paras.append({"start": cur_start, "text": " ".join(cur)})
            cur, cur_start = [], None
    if cur:
        paras.append({"start": cur_start, "text": " ".join(cur)})
    duration = cues[-1][1] if cues else None
    return paras, duration


def course(slug):
    h = get(f"{BASE}/courses/{slug}/").decode("utf-8", "replace")
    title = html.unescape(re.search(r"<title>(.*?)</title>", h, re.S).group(1)).split(" | ")[0].strip()
    dept = html.unescape(re.search(r"<title>(.*?)</title>", h, re.S).group(1)).split(" | ")[1].strip()
    desc = html.unescape(re.search(r'og:description" content="([^"]*)', h).group(1)).strip()
    img = re.search(r'og:image" content="([^"]*)', h)
    profs = []
    for p in re.findall(r'href="/search/\?q=([^"]+)"', h):
        name = html.unescape(p).replace("+", " ")
        if name not in profs and (name.startswith("Prof") or name.startswith("Dr")):
            profs.append(name)
    galleries = sorted(set(re.findall(rf"/courses/{re.escape(slug)}/video_galleries/([^\"/]+)", h)))
    lecture_galleries = [g for g in galleries if "lecture" in g] or galleries
    resources = []
    for g in lecture_galleries[:1]:
        gh = get(f"{BASE}/courses/{slug}/video_galleries/{g}/").decode("utf-8", "replace")
        for r in re.findall(rf'href="(/courses/{re.escape(slug)}/resources/[^"]+)"', gh):
            if r not in resources:
                resources.append(r)
    return {"slug": slug, "dept": dept, "title": title, "description": desc, "image": img.group(1) if img else None,
            "professors": profs, "resources": resources, "term": " ".join(slug.rsplit("-", 2)[-2:]).title()}


def lecture(arg):
    n, path = arg
    h = get(BASE + path).decode("utf-8", "replace")
    title = html.unescape(re.search(r"<title>(.*?)</title>", h, re.S).group(1)).split(" | ")[0].strip()
    yt = re.search(r"youtube\.com/embed/([A-Za-z0-9_-]{11})", h)
    mp4 = re.search(r'(https?://(?:www\.)?archive\.org/download/[^"\s]+\.mp4)', h)
    vtt = re.search(r'href="(/courses/[^"]+\.vtt)"', h) or re.search(r'"(/courses/[^"]+\.vtt)"', h)
    desc = re.search(r'<div class="video-page-description[^"]*">(.*?)</div>', h, re.S) or \
        re.search(r'<div class="description[^"]*">(.*?)</div>', h, re.S)
    paras, duration = ([], None)
    if vtt:
        try:
            paras, duration = vtt_to_chapters(get(BASE + vtt.group(1)).decode("utf-8", "replace"))
        except Exception:  # noqa: BLE001
            pass
    # Titles look like "Lecture 1: The geometry of linear equations" or "1. Introduction".
    clean = re.sub(r"^(Lecture|Session|Class)\s*\d+[A-Za-z]?\s*[:.\-–]\s*", "", title)
    clean = re.sub(r"^\d+\.\s*", "", clean)
    return {"n": n, "title": clean[:1].upper() + clean[1:], "fullTitle": title,
            "overview": text(desc.group(1)) if desc else "",
            "youtube": yt.group(1) if yt else None,
            "video": mp4.group(1).replace("http://", "https://") if mp4 else None,
            "seconds": duration, "paras": paras}


def main():
    os.makedirs(os.path.join(OUT, "mit-transcripts"), exist_ok=True)
    out = []
    for slug in COURSES:
        try:
            c = course(slug)
        except Exception as e:  # noqa: BLE001
            print(f"skip {slug}: {e}", file=sys.stderr)
            continue
        if not c["resources"]:
            print(f"skip {slug}: no lecture videos", file=sys.stderr)
            continue
        with cf.ThreadPoolExecutor(4) as pool:
            lecs = list(pool.map(lecture, list(enumerate(c.pop("resources"), 1))))
        lecs = [l for l in lecs if l["youtube"] or l["video"]]
        for i, l in enumerate(lecs, 1):
            l["n"] = i
        cid = "mit-" + slug.split("-")[0] + "-" + slug.split("-")[1]
        tdir = os.path.join(OUT, "mit-transcripts", cid)
        os.makedirs(tdir, exist_ok=True)
        for l in lecs:
            with open(os.path.join(tdir, f"{l['n']}.json"), "w") as f:
                json.dump({"paras": l.pop("paras")}, f, ensure_ascii=False)
        c["id"] = cid
        c["lectures"] = lecs
        out.append(c)
        print(f"{cid}: {c['title']} — {len(lecs)} lectures, {sum(1 for l in lecs if l['video'])} mp4, "
              f"{sum(1 for l in lecs if l['seconds'])} with captions", file=sys.stderr)
    with open(os.path.join(OUT, "mit.json"), "w") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
