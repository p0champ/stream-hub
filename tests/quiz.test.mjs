// The published quizzes can't be gamed: the right answer is spread evenly over A–D and is not usually the longest.
import { test } from 'node:test'
import assert from 'node:assert'
import fs from 'node:fs'

const dir = new URL('../public/data/quiz/', import.meta.url)
const all = fs.readdirSync(dir).flatMap((f) => {
  const d = JSON.parse(fs.readFileSync(new URL(f, dir), 'utf8'))
  return [...d.quizzes.flatMap((q) => q.questions), ...d.final.questions]
})

test('every question has four options and a valid answer', () => {
  for (const q of all) {
    assert.strictEqual(q.options.length, 4)
    assert.ok(q.answer >= 0 && q.answer <= 3)
  }
})

test('the right answer is spread evenly over the four positions', () => {
  const pos = [0, 0, 0, 0]
  for (const q of all) pos[q.answer]++
  for (const n of pos) assert.ok(n / all.length > 0.2 && n / all.length < 0.3, `positions ${pos}`)
})

test('the right answer is not usually the longest option', () => {
  const longest = all.filter((q) => q.options.every((o, i) => i === q.answer || o.length < q.options[q.answer].length)).length
  assert.ok(longest / all.length <= 0.35, `${Math.round((100 * longest) / all.length)}% longest`)
})
