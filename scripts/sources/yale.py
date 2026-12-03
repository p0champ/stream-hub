"""Collects every Open Yale Courses course: lectures, YouTube video, audio file, overview and transcript.

Writes data/raw/yale.json (catalogue) and data/raw/yale-transcripts/<course>/<n>.json.
Run: python3 scripts/sources/yale.py
"""
import concurrent.futures as cf
import html
import json
import os
import re
import ssl
import struct
import sys
import time
import urllib.request

BASE = "https://oyc.yale.edu"
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, "data", "raw")

_ctx = ssl.create_default_context()
for ca in ("/root/.ccr/ca-bundle.crt",):
    if os.path.exists(ca):
        _ctx.load_verify_locations(ca)


def get(url, headers=None, tries=4):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (personal study app)", **(headers or {})})
            with urllib.request.urlopen(req, context=_ctx, timeout=60) as r:
                return r.read()
        except Exception as e:  # noqa: BLE001
            if i == tries - 1:
                raise
            time.sleep(2 * (i + 1))


def text(fragment):
    fragment = re.sub(r"<br\s*/?>", "\n", fragment)
    fragment = re.sub(r"<[^>]+>", "", fragment)
    return re.sub(r"[ \t\r\f\v]+", " ", html.unescape(fragment)).strip()


def hms(s):
    h, m, sec = (int(x) for x in s.split(":"))
    return h * 3600 + m * 60 + sec


# --- MP3 duration from the first frame header + file size (Yale's files are constant bitrate) ---
BITRATES = {1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],  # MPEG1 layer III
            2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]}  # MPEG2/2.5 layer III


def mp3_seconds(url):
    try:
        req = urllib.request.Request(url, headers={"Range": "bytes=0-65535", "User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, context=_ctx, timeout=60) as r:
            head = r.read()
            cr = r.headers.get("Content-Range", "")
        total = int(cr.split("/")[-1]) if "/" in cr else None
        if not total:
            return None
        pos = 0
        if head[:3] == b"ID3":
            size = head[6:10]
            pos = 10 + ((size[0] << 21) | (size[1] << 14) | (size[2] << 7) | size[3])
            if pos + 4 > len(head):
                return None
        while pos < len(head) - 4:
            if head[pos] == 0xFF and (head[pos + 1] & 0xE0) == 0xE0:
                b1, b2 = head[pos + 1], head[pos + 2]
                version = (b1 >> 3) & 3  # 3 = MPEG1
                idx = (b2 >> 4) & 15
                if 0 < idx < 15:
                    kbps = BITRATES[1 if version == 3 else 2][idx]
                    # A Xing/Info header means VBR: use its frame count when present.
                    frame = head[pos:pos + 200]
                    for tag in (b"Xing", b"Info"):
                        t = frame.find(tag)
                        if t != -1 and struct.unpack(">I", frame[t + 4:t + 8])[0] & 1:
                            frames = struct.unpack(">I", frame[t + 8:t + 12])[0]
                            sr_idx = (b2 >> 2) & 3
                            rates = {3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000]}
                            sr = rates.get(version, rates[2])[sr_idx]
                            spf = 1152 if version == 3 else 576
                            return round(frames * spf / sr)
                    return round((total - pos) * 8 / (kbps * 1000))
            pos += 1
    except Exception:  # noqa: BLE001
        return None
    return None


def course(slug):
    h = get(BASE + slug).decode("utf-8", "replace")
    title = text(re.search(r'<h1 class="page-title">(.*?)</h1>', h, re.S).group(1))
    num = re.search(r"field--name-field-course-number[^>]*>(.*?)</", h, re.S)
    prof = re.search(r'views-label-field-course-professor-last-name">Professor</span><div class="field-content">(.*?)</div>', h, re.S)
    about = re.search(r'views-field-body"><span[^>]*>[^<]*</span><div class="field-content">(.*?)</div>', h, re.S)
    if not about:
        about = re.search(r'field--name-body[^>]*>(.*?)</div>', h, re.S)
    desc = ""
    if about:
        paras = [text(p) for p in re.findall(r"<p>(.*?)</p>", about.group(1), re.S)]
        desc = "\n\n".join(p for p in paras if p and "Open Yale Courses" not in p and "click here" not in p)
    img = re.search(r'<img[^>]+src="(/sites/default/files/styles/course_detail/[^"]+)"', h)
    recorded = re.search(r"recorded for Open Yale Courses in ([A-Za-z]+ \d{4})", h)
    dept = slug.strip("/").split("/")[0]
    lec_paths = sorted(set(re.findall(r'href="(/[a-z-]+/[a-z0-9-]+/lecture-\d+)"', h)), key=lambda p: int(p.rsplit("-", 1)[1]))
    prof_text = text(prof.group(1)) if prof else ""
    return {
        "slug": slug,
        "dept": dept,
        "title": title,
        "number": text(num.group(1)) if num else slug.rsplit("/", 1)[1].upper(),
        "professorRaw": prof_text,
        "description": desc,
        "image": BASE + html.unescape(img.group(1)) if img else None,
        "recorded": recorded.group(1) if recorded else None,
        "lecturePaths": lec_paths,
    }


def lecture(path):
    h = get(BASE + path).decode("utf-8", "replace")
    t = re.search(r"<title>(.*?)</title>", h, re.S).group(1)
    t = html.unescape(t).replace(" | Open Yale Courses", "")
    parts = t.split(" - ", 2)
    title = parts[2] if len(parts) == 3 else t
    ov = re.search(r'session-full__body-label">\s*Overview\s*</h3>(.*?)</div>', h, re.S)
    overview = "\n\n".join(text(p) for p in re.findall(r"<p>(.*?)</p>", ov.group(1), re.S)) if ov else ""
    yt = re.search(r"youtube\.com/embed/([A-Za-z0-9_-]{11})", h)
    mp3 = re.search(r'href="([^"]+\.mp3)"', h)
    # Transcript: chapters (<h3>Title [hh:mm:ss]</h3>) followed by paragraphs.
    tr = re.search(r'<div id="inline_content">(.*?)<a href="#transcript-top">', h, re.S)
    chapters = []
    if tr:
        body = tr.group(1)
        pieces = re.split(r"<h3>(.*?)</h3>", body, flags=re.S)
        for i in range(1, len(pieces), 2):
            head = text(pieces[i])
            m = re.search(r"\[(\d{1,2}:\d{2}:\d{2})\]\s*$", head)
            start = hms(m.group(1)) if m else None
            name = re.sub(r"\s*\[\d{1,2}:\d{2}:\d{2}\]\s*$", "", head)
            name = re.sub(r"^Chapter \d+\.\s*", "", name)
            paras = [text(p) for p in re.findall(r"<p>(.*?)</p>", pieces[i + 1], re.S)]
            paras = [p for p in paras if p and p != "[end of transcript]"]
            chapters.append({"title": name, "start": start, "paras": paras})
        if not chapters:
            paras = [text(p) for p in re.findall(r"<p>(.*?)</p>", body, re.S)]
            chapters = [{"title": "", "start": 0, "paras": [p for p in paras if p and p != "[end of transcript]"]}]
    audio = None
    if mp3:
        audio = mp3.group(1) if mp3.group(1).startswith("http") else BASE + mp3.group(1)
    n = int(path.rsplit("-", 1)[1])
    return {
        "n": n,
        "title": title.strip(),
        "overview": overview,
        "youtube": yt.group(1) if yt else None,
        "audio": audio,
        "seconds": mp3_seconds(audio) if audio else None,
        "chapters": chapters,
    }


def main():
    os.makedirs(os.path.join(OUT, "yale-transcripts"), exist_ok=True)
    listing = get(BASE + "/courses").decode("utf-8", "replace")
    slugs = sorted(set(re.findall(r'href="(/[a-z-]+/[a-z]+-\d+[a-z0-9-]*)"', listing)))
    print(len(slugs), "courses", file=sys.stderr)
    courses = []
    with cf.ThreadPoolExecutor(4) as pool:
        for c in pool.map(course, slugs):
            courses.append(c)
    for c in courses:
        cid = c["number"].lower().replace(" ", "-")
        with cf.ThreadPoolExecutor(4) as pool:
            lecs = list(pool.map(lecture, c["lecturePaths"]))
        tdir = os.path.join(OUT, "yale-transcripts", cid)
        os.makedirs(tdir, exist_ok=True)
        for lec in lecs:
            with open(os.path.join(tdir, f"{lec['n']}.json"), "w") as f:
                json.dump({"chapters": lec["chapters"]}, f, ensure_ascii=False)
            lec["chapters"] = [{"title": ch["title"], "start": ch["start"]} for ch in lec["chapters"]]
            lec["transcriptWords"] = 0
        c["id"] = cid
        c["lectures"] = lecs
        del c["lecturePaths"]
        print(f"{cid}: {c['title']} — {len(lecs)} lectures, "
              f"{sum(1 for l in lecs if l['youtube'])} video, {sum(1 for l in lecs if l['audio'])} audio", file=sys.stderr)
    with open(os.path.join(OUT, "yale.json"), "w") as f:
        json.dump(courses, f, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
