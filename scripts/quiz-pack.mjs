// Builds a compact study pack per course for writing its quizzes: each lecture's title, overview, chapter titles
// and evenly spaced passages from its transcript (with timestamps where known).
// Run: node scripts/quiz-pack.mjs <outdir> [courseId ...]
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.dirname(path.dirname(new URL(import.meta.url).pathname))
const out = process.argv[2]
const only = new Set(process.argv.slice(3))
const cat = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/catalog.json'), 'utf8'))
fs.mkdirSync(out, { recursive: true })

const PER_LECTURE = 4200 // characters of transcript per lecture

for (const c of cat.courses) {
  if (only.size && !only.has(c.id)) continue
  let txt = `COURSE ${c.id}: ${c.title} — ${c.professor} (${c.institution} ${c.code}, ${c.term})\n${c.description}\n`
  for (const l of c.lectures) {
    txt += `\n=== LECTURE ${l.n}: ${l.title} ===\n`
    if (l.overview) txt += `Overview: ${l.overview}\n`
    if (l.chapters?.length) txt += `Chapters: ${l.chapters.map((ch) => ch.title).join(' | ')}\n`
    const f = path.join(ROOT, 'public/data/t', c.id, `${l.n}.json`)
    if (!fs.existsSync(f)) continue
    const t = JSON.parse(fs.readFileSync(f, 'utf8'))
    const paras = t.sections.flatMap((s) => s.paras.map((p) => p.text))
    const total = paras.reduce((a, p) => a + p.length, 0)
    // Take passages spread through the whole lecture until the budget is used.
    const step = Math.max(1, Math.floor(paras.length / Math.max(1, Math.round(PER_LECTURE / 700))))
    let used = 0
    const picked = []
    for (let i = 0; i < paras.length && used < PER_LECTURE; i += step) {
      const p = paras[i].slice(0, 900)
      picked.push(p)
      used += p.length
    }
    txt += `Transcript excerpts (${Math.round(total / 1000)}k chars in full):\n- ${picked.join('\n- ')}\n`
  }
  fs.writeFileSync(path.join(out, `${c.id}.txt`), txt)
}
console.log('packs in', out)
