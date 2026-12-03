// Turns the collected sources (data/raw/*.json) into the app's catalogue:
//   public/data/catalog.json              every course and lecture (no transcripts)
//   public/data/t/<course>/<n>.json       one transcript per lecture, loaded when the lecture opens
// Run: npm run catalog
import fs from 'node:fs'
import path from 'node:path'

/** MIT's own course images are illustrations with text baked in; a still of the lecturer matches the rest of the
 * catalogue. Lecture number and still size checked by hand (older videos have no large still). */
const MIT_ART = {
  'mit-6-034': [1, 'maxresdefault'], 'mit-7-012': [1, 'hqdefault'], 'mit-6-0001': [3, 'maxresdefault'], 'mit-18-06': [1, 'sddefault'],
  'mit-18-01': [1, 'hqdefault'], 'mit-18-650': [1, 'maxresdefault'], 'mit-9-13': [3, 'maxresdefault'],
}
function mitArt(id, lectures) {
  const [n, size] = MIT_ART[id] || []
  const yt = lectures.find((l) => l.n === n)?.yt
  return yt ? `https://i.ytimg.com/vi/${yt}/${size}.jpg` : undefined
}

/** Typographer's quotes and apostrophes for titles. */
const smart = (t) =>
  String(t)
    .replace(/(^|[\s(\[—–-])"/g, '$1\u201c')
    .replace(/"/g, '\u201d')
    .replace(/(^|[\s(\[—–-])'/g, '$1\u2018')
    .replace(/'/g, '\u2019')

const ROOT = path.dirname(path.dirname(new URL(import.meta.url).pathname))
const RAW = path.join(ROOT, 'data', 'raw')
const OUT = path.join(ROOT, 'public', 'data')

const YALE_SUBJECT = {
  'african-american-studies': 'History',
  'american-studies': 'Literature',
  astronomy: 'Science',
  'biomedical-engineering': 'Science',
  chemistry: 'Science',
  classics: 'History',
  death: 'Philosophy',
  'ecology-and-evolutionary-biology': 'Science',
  economics: 'Economics',
  english: 'Literature',
  'environmental-studies': 'Politics & Society',
  'geology-and-geophysics': 'Science',
  'history-of-art': 'Art & Film',
  history: 'History',
  'introduction-psychology': 'Psychology',
  'italian-language-and-literature': 'Literature',
  'molecular-cellular-and-developmental-biology': 'Science',
  philosophy: 'Philosophy',
  physics: 'Science',
  'political-science': 'Politics & Society',
  psychology: 'Psychology',
  'religious-studies': 'Religion',
  sociology: 'Politics & Society',
  'spanish-and-portuguese': 'Literature',
}

const MIT_SUBJECT = {
  'mit-21l-011': 'Art & Film',
  'mit-9-13': 'Psychology',
  'mit-6-034': 'Computer Science',
  'mit-6-0001': 'Computer Science',
  'mit-18-01': 'Mathematics',
  'mit-18-06': 'Mathematics',
  'mit-18-650': 'Mathematics',
  'mit-7-012': 'Science',
}

// Facts the source pages leave out or garble, checked by hand.
const FIXES = {
  'mit-6-034': { professor: 'Patrick Winston' },
  'mit-7-012': { professor: 'Eric Lander, Robert Weinberg & others' },
  'mit-6-0001': { professor: 'Ana Bell, Eric Grimson & John Guttag' },
}

// Lectures whose Yale page embeds the previous lecture's video; the right videos, from the YaleCourses channel.
const VIDEO_FIXES = {
  'astr-160/11': '9Gz-MyUGF7k',
  'astr-160/13': 'hMgBUcP6RBc',
  'chem-125a/4': 'c2WdE2wDhfc',
  'chem-125a/8': 'G2wlx-Ojb6Y',
  'chem-125a/13': '_d6pUM5j8AI',
}

// Yale gives "Name + chair title" in one string; the names, checked by hand.
const YALE_NAMES = ["Amy Hungerford", "Ben Polak", "Charles Bailyn", "Christine Hayes", "Dale B. Martin", "David W. Blight", "Diana E. E. Kleiner", "Donald Kagan", "Douglas W. Rae", "Frank Snowden", "Giuseppe Mazzotta", "Iván Szelényi", "J. Michael McBride", "Joanne Freeman", "John Geanakoplos", "John Merriman", "John Rogers", "John Wargo", "Jonathan Holloway", "Keith E. Wrightson", "Kelly D. Brownell", "Langdon Hammer", "Paul Bloom", "Paul Freedman", "Paul H. Fry", "Ramamurti Shankar", "Robert J. Shiller", "Robert Wyman", "Roberto González Echevarría", "Ronald B. Smith", "Shelly Kagan", "Stephen C. Stearns", "Steven B. Smith", "Tamar Gendler", "W. Mark Saltzman", "Wai Chee Dimock"]

function yaleProfessor(raw) {
  const name = YALE_NAMES.find((n) => raw.startsWith(n))
  if (!name) throw new Error(`Unknown Yale professor: ${raw} (add the name to YALE_NAMES)`)
  return { name, title: raw.slice(name.length).trim() }
}

function clean(s) {
  return (s || '')
    .split('\n')
    .filter((l) => !/^(Instructor|Instructor\/speaker|See the Video Index|Speaker)/i.test(l.trim()))
    .join('\n')
    .replace(/^Description:\s*/i, '')
    .trim()
}

function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(data))
}

const courses = []
const seenYoutube = new Set()
const readRaw = (f, fallback) => (fs.existsSync(path.join(RAW, f)) ? JSON.parse(fs.readFileSync(path.join(RAW, f), 'utf8')) : fallback)
// Checked downloads (scripts/sources/verify_files.py) and lengths filled in later (fill_durations.py).
const FILES = readRaw('files.json', {})
const DURATIONS = readRaw('durations.json', {})
const fileOk = (url) => (url && FILES[url]?.ok ? FILES[url] : null)

// --- Yale ---
const yale = readRaw('yale.json')
const SKIP = new Set(['econ-252-08']) // the 2011 recording of the same course is kept
for (const c of yale) {
  if (SKIP.has(c.id)) continue
  const subject = YALE_SUBJECT[c.dept]
  if (!subject) throw new Error(`No subject for Yale department ${c.dept}`)
  const prof = yaleProfessor(c.professorRaw || '')
  const lectures = c.lectures
    .filter((l) => l.youtube || l.audio)
    .map((l) => ({
      n: l.n,
      title: smart(l.title.replace(/^Lecture \d+\s*[-:]\s*/, '')),
      overview: clean(l.overview),
      yt: VIDEO_FIXES[`${c.id}/${l.n}`] || l.youtube || undefined,
      audio: fileOk(l.audio)?.url,
      seconds: l.seconds || fileOk(l.audio)?.seconds || DURATIONS[`${c.id}/${l.n}`] || undefined,
      chapters: (l.chapters || []).filter((ch) => ch.title && ch.start != null),
    }))
  for (const l of lectures) {
    const src = path.join(RAW, 'yale-transcripts', c.id, `${l.n}.json`)
    if (fs.existsSync(src)) {
      const t = JSON.parse(fs.readFileSync(src, 'utf8'))
      writeJson(path.join(OUT, 't', c.id, `${l.n}.json`), {
        sections: t.chapters.map((ch) => ({ title: smart(ch.title), start: ch.start, paras: ch.paras.map((p) => ({ text: p })) })),
      })
      l.transcript = true
    }
  }
  courses.push({
    id: c.id,
    title: c.title,
    subject,
    professor: FIXES[c.id]?.professor || prof.name,
    professorTitle: prof.title,
    institution: 'Yale',
    code: c.number.replace('-', ' '),
    term: c.recorded || '',
    description: c.description,
    image: c.image || undefined,
    source: `https://oyc.yale.edu${c.slug}`,
    license: 'CC BY-NC-SA 3.0',
    lectures,
  })
}

// --- MIT ---
const mit = readRaw('mit.json')
for (const c of mit) {
  const subject = MIT_SUBJECT[c.id]
  if (!subject) throw new Error(`No subject for MIT course ${c.id}`)
  const lectures = c.lectures.map((l) => ({
    n: l.n,
    num: Number((l.fullTitle.match(/^(?:Lecture|Lec|Session|Class)?\s*(\d+)/i) || [])[1]) || undefined,
    title: smart(l.title),
    overview: clean(l.overview),
    yt: l.youtube || undefined,
    video: fileOk(l.video)?.url,
    seconds: l.seconds || DURATIONS[`${c.id}/${l.n}`] || undefined,
  }))
  for (const l of lectures) {
    const src = path.join(RAW, 'mit-transcripts', c.id, `${l.n}.json`)
    if (fs.existsSync(src)) {
      const t = JSON.parse(fs.readFileSync(src, 'utf8'))
      if (t.paras.length) {
        writeJson(path.join(OUT, 't', c.id, `${l.n}.json`), {
          sections: [{ title: '', start: 0, paras: t.paras.map((p) => ({ start: p.start, text: p.text })) }],
        })
        l.transcript = true
      }
    }
  }
  const profs = c.professors.map((p) => p.replace(/^(Prof\.|Dr\.)\s*/, ''))
  courses.push({
    id: c.id,
    title: c.title,
    subject,
    professor: FIXES[c.id]?.professor || profs.join(' & '),
    professorTitle: '',
    institution: 'MIT',
    code: c.slug.split('-').slice(0, 2).join('.').toUpperCase(),
    term: c.term,
    description: c.description,
    image: mitArt(c.id, lectures) || c.image || undefined,
    source: `https://ocw.mit.edu/courses/${c.slug}/`,
    license: 'CC BY-NC-SA 4.0',
    lectures,
  })
}

// --- Checks: every lecture must be playable, play its own video, and no video may appear twice ---
const problems = []
const ytTitles = fs.existsSync(path.join(RAW, 'yt-titles.json')) ? JSON.parse(fs.readFileSync(path.join(RAW, 'yt-titles.json'), 'utf8')) : {}
const numberIn = (t) => {
  const m = t.match(/^\s*(?:Lecture\s*|Lec\s*|Session\s*|Class\s*)?(\d+)[a-z]?\s*[.:\-–|]/i) || t.match(/\b(\d{1,2})\s*$/)
  return m ? Number(m[1]) : undefined
}
for (const c of courses) {
  if (!c.lectures.length) problems.push(`${c.id}: no lectures`)
  if (!c.professor) problems.push(`${c.id}: no professor`)
  for (const l of c.lectures) {
    if (!l.yt && !l.audio && !l.video) problems.push(`${c.id}/${l.n}: nothing to play`)
    if (l.yt) {
      const yt = ytTitles[l.yt]
      if (yt === undefined) problems.push(`${c.id}/${l.n}: video ${l.yt} not checked yet (run scripts/sources/verify_youtube.py)`)
      if (yt === null) problems.push(`${c.id}/${l.n}: video ${l.yt} is no longer on YouTube`)
      const theirs = yt ? numberIn(yt) : undefined
      const ours = l.num ?? l.n
      if (theirs !== undefined && theirs !== ours) problems.push(`${c.id}/${l.n}: video ${l.yt} is "${yt}", not lecture ${ours}`)
      if (seenYoutube.has(l.yt)) problems.push(`${c.id}/${l.n}: video ${l.yt} appears twice`)
      seenYoutube.add(l.yt)
    }
  }
  for (const l of c.lectures) delete l.num
  c.seconds = c.lectures.reduce((s, l) => s + (l.seconds || 0), 0)
}
if (problems.length) {
  console.error(problems.join('\n'))
  process.exit(1)
}

courses.sort((a, b) => a.title.localeCompare(b.title))
writeJson(path.join(OUT, 'catalog.json'), { version: Date.now(), courses })
const lectures = courses.reduce((s, c) => s + c.lectures.length, 0)
const hours = Math.round(courses.reduce((s, c) => s + c.seconds, 0) / 3600)
console.log(`${courses.length} courses, ${lectures} lectures, ${hours} hours`)
