import { test } from 'node:test'
import assert from 'node:assert/strict'
import { handleState, mergeDoc } from '../api/state.ts'

test('newer record wins, older never overwrites', () => {
  const a = { 'phil-176/1': { pos: 100, dur: 2700, done: false, at: 10 } }
  const b = { 'phil-176/1': { pos: 50, dur: 2700, done: false, at: 5 }, 'phil-176/2': { pos: 9, dur: 2700, done: false, at: 7 } }
  const m = mergeDoc(a, b)
  assert.equal(m['phil-176/1'].pos, 100)
  assert.equal(m['phil-176/2'].pos, 9)
})

test('a deleted note stays deleted on every device', () => {
  const phone = { n1: { id: 'n1', text: '', deleted: true, at: 20 } }
  const tv = { n1: { id: 'n1', text: 'old', at: 10 } }
  assert.equal(mergeDoc(tv, phone).n1.deleted, true)
  assert.equal(mergeDoc(phone, tv).n1.deleted, true)
})

test('phone pauses, TV resumes at the same spot (through the API)', async () => {
  const post = (doc) => handleState(new Request('http://x/api/state', { method: 'POST', body: JSON.stringify({ part: 'progress', doc }) }))
  await post({ 'psyc-110/3': { pos: 1234, dur: 3000, done: false, at: Date.now() } })
  await post({ 'psyc-110/3': { pos: 10, dur: 3000, done: false, at: Date.now() - 60000 } }) // a stale device
  const r = await handleState(new Request('http://x/api/state'))
  const { parts } = await r.json()
  assert.equal(parts.progress['psyc-110/3'].pos, 1234)
})

test('rejects unknown parts', async () => {
  const r = await handleState(new Request('http://x/api/state', { method: 'POST', body: JSON.stringify({ part: 'evil', doc: {} }) }))
  assert.equal(r.status, 400)
})
