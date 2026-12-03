// Checks the written quizzes (data/quiz-src/<course>.json) and publishes them to public/data/quiz/<course>.json,
// with each question's options shuffled (the same way every time) so the right answer isn't always in one place.
// Run: node scripts/check-quizzes.mjs [courseId ...]     (exit code 1 if anything is wrong)
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.dirname(path.dirname(new URL(import.meta.url).pathname))
const SRC = path.join(ROOT, 'data/quiz-src')
const OUT = path.join(ROOT, 'public/data/quiz')
const cat = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/catalog.json'), 'utf8'))
const only = process.argv.slice(2)
fs.mkdirSync(OUT, { recursive: true })

function rng(seed) {
  let a = 0
  for (const ch of seed) a = (Math.imul(a ^ ch.charCodeAt(0), 16777619) + 1) | 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

let failed = 0
const files = fs.existsSync(SRC) ? fs.readdirSync(SRC).filter((f) => f.endsWith('.json')) : []
for (const f of files) {
  const id = f.replace(/\.json$/, '')
  if (only.length && !only.includes(id)) continue
  const problems = []
  const course = cat.courses.find((c) => c.id === id)
  let data
  try {
    data = JSON.parse(fs.readFileSync(path.join(SRC, f), 'utf8'))
  } catch (e) {
    problems.push('not valid JSON: ' + e.message)
  }
  if (!course) problems.push('no such course in the catalogue')
  if (data && course) {
    const lectureNs = new Set(course.lectures.map((l) => l.n))
    const covered = new Set()
    const all = [...(data.quizzes || []), data.final].filter(Boolean)
    if (!Array.isArray(data.quizzes) || data.quizzes.length < 2) problems.push('needs at least 2 quizzes')
    if (!data.final || data.final.id !== 'final') problems.push('needs a final exam with id "final"')
    const ids = new Set()
    let longest = 0
    let total = 0
    // Two questions with the same right answer usually means one was overwritten by the other while editing.
    const keys = new Map()
    for (const q of all) {
      if (!q.id || ids.has(q.id)) problems.push(`quiz id missing or repeated: ${q.id}`)
      ids.add(q.id)
      if (!q.title) problems.push(`${q.id}: no title`)
      if (q.id !== 'final') for (const n of q.lectures || []) covered.add(n)
      const min = q.id === 'final' ? 12 : 4
      if (!Array.isArray(q.questions) || q.questions.length < min) problems.push(`${q.id}: needs at least ${min} questions`)
      const seen = new Set()
      for (const [k, qq] of (q.questions || []).entries()) {
        const where = `${q.id} question ${k + 1}`
        if (!qq.q || qq.q.length < 12) problems.push(`${where}: question text missing`)
        if (seen.has(qq.q)) problems.push(`${where}: repeated question`)
        const key = String(qq.options?.[qq.answer] ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
        if (key.length >= 12 && keys.has(key)) problems.push(`${where}: same right answer as ${keys.get(key)}; was it copied over by mistake?`)
        else if (key.length >= 12) keys.set(key, where)
        seen.add(qq.q)
        if (!Array.isArray(qq.options) || qq.options.length !== 4) problems.push(`${where}: needs exactly 4 options`)
        else {
          if (new Set(qq.options.map((o) => String(o).trim().toLowerCase())).size !== 4) problems.push(`${where}: options repeat`)
          if (qq.options.some((o) => /^(all|none|both) of the above/i.test(o))) problems.push(`${where}: no "all/none of the above"`)
          // The right answer mustn't give itself away by being the longest or most detailed option.
          const lens = qq.options.map((o) => String(o).length)
          const a = lens[qq.answer] ?? 0
          const others = lens.filter((_, i) => i !== qq.answer)
          total++
          if (others.every((x) => x < a)) longest++
          if (a > Math.max(...others) * 1.3 && a - Math.max(...others) > 12)
            problems.push(`${where}: the right answer is much longer than every other option (${a} vs at most ${Math.max(...others)} characters)`)
        }
        if (!Number.isInteger(qq.answer) || qq.answer < 0 || qq.answer > 3) problems.push(`${where}: answer must be 0-3`)
        if (!qq.explain || qq.explain.length < 15) problems.push(`${where}: explanation missing`)
        if (qq.lecture != null && !lectureNs.has(qq.lecture)) problems.push(`${where}: lecture ${qq.lecture} doesn't exist`)
        if (/\\\(|\\\[|\$[^$]+\$/.test(qq.q + qq.options?.join(' '))) problems.push(`${where}: LaTeX won't display; use plain text`)
      }
    }
    if (total && longest / total > 0.35)
      problems.push(`the right answer is the longest option in ${Math.round((100 * longest) / total)}% of questions (at most 35%): make wrong options as long and specific as the right one`)
    const missing = course.lectures.filter((l) => !covered.has(l.n)).map((l) => l.n)
    if (missing.length > Math.max(2, course.lectures.length * 0.15)) problems.push(`quizzes don't cover lectures ${missing.join(', ')}`)
  }
  if (problems.length) {
    failed++
    console.error(`✗ ${id}\n  ` + problems.slice(0, 80).join('\n  '))
    continue
  }
  // Publish with options shuffled.
  const rand = rng(id)
  // Typographer's quotes and apostrophes for display.
  const smart = (t) =>
    String(t)
      .replace(/(^|[\s(\[—–-])"/g, '$1\u201c')
      .replace(/"/g, '\u201d')
      .replace(/(^|[\s(\[—–-])'/g, '$1\u2018')
      .replace(/'/g, '\u2019')
  const shuffle = (qq) => {
    // Fisher–Yates: every order equally likely (sorting with a random comparator is not).
    const order = [0, 1, 2, 3]
    for (let k = 3; k > 0; k--) {
      const j = Math.floor(rand() * (k + 1))
      ;[order[k], order[j]] = [order[j], order[k]]
    }
    return { ...qq, q: smart(qq.q), explain: smart(qq.explain), options: order.map((i) => smart(qq.options[i])), answer: order.indexOf(qq.answer) }
  }
  const pub = {
    quizzes: data.quizzes.map((q) => ({ id: q.id, title: q.title, lectures: q.lectures, questions: q.questions.map(shuffle) })),
    final: { id: 'final', title: data.final.title || 'Final Exam', questions: data.final.questions.map(shuffle) },
  }
  fs.writeFileSync(path.join(OUT, `${id}.json`), JSON.stringify(pub))
  const n = pub.quizzes.reduce((a, q) => a + q.questions.length, 0) + pub.final.questions.length
  console.log(`✓ ${id}: ${pub.quizzes.length} quizzes + final, ${n} questions`)
}
process.exit(failed ? 1 : 0)
