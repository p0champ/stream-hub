import { useSyncExternalStore } from 'react'

/** Everything personal: progress, saved courses, notes and grades.
 * Every record carries `at` (when it last changed), so two devices can merge by keeping the newer record.
 * Deletions are kept as `deleted: true` for the same reason. */
export type Progress = { pos: number; dur: number; done: boolean; at: number }
export type Note = { id: string; key: string; t: number; text: string; at: number; deleted?: boolean }
export type Saved = { on: boolean; at: number }
export type QuizResult = { score: number; total: number; answers: number[]; at: number }
export type Download = { key: string; bytes: number; at: number; kind: 'audio' | 'video' }

export type State = {
  progress: Record<string, Progress>
  saved: Record<string, Saved>
  notes: Record<string, Note>
  quiz: Record<string, QuizResult>
  downloads: Record<string, Download>
  mode: 'video' | 'audio'
  entered: boolean
  name: string
}

const KEY = 'dt.state.v1'
const empty: State = { progress: {}, saved: {}, notes: {}, quiz: {}, downloads: {}, mode: 'video', entered: false, name: 'Bastian' }

function read(): State {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return { ...empty, ...JSON.parse(raw) }
  } catch {
    /* private mode or corrupt: start fresh */
  }
  return { ...empty }
}

let state: State = read()
const listeners = new Set<() => void>()
const changeHooks = new Set<(s: State) => void>()
let saveTimer = 0

function persist() {
  clearTimeout(saveTimer)
  saveTimer = window.setTimeout(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(state))
    } catch {
      /* storage full: keep in memory */
    }
  }, 150)
}

export function getState() {
  return state
}

export function setState(fn: (s: State) => State, opts: { local?: boolean } = {}) {
  state = fn(state)
  persist()
  listeners.forEach((l) => l())
  if (!opts.local) changeHooks.forEach((h) => h(state))
}

/** For the sync layer: called after every change made on this device. */
export function onLocalChange(fn: (s: State) => void) {
  changeHooks.add(fn)
  return () => changeHooks.delete(fn)
}

export function useStore<T>(select: (s: State) => T): T {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => select(state),
  )
}

// ---------- actions ----------
const now = () => Date.now()

export function saveProgress(key: string, pos: number, dur: number) {
  if (!dur || !isFinite(dur)) return
  const prev = state.progress[key]
  const done = prev?.done || pos / dur >= 0.92
  setState((s) => ({ ...s, progress: { ...s.progress, [key]: { pos, dur, done, at: now() } } }))
}

export function markDone(key: string, done: boolean) {
  const prev = state.progress[key] || { pos: 0, dur: 0, done: false, at: 0 }
  setState((s) => ({ ...s, progress: { ...s.progress, [key]: { ...prev, done, pos: done ? prev.pos : 0, at: now() } } }))
}

export function toggleSaved(courseId: string) {
  const on = !state.saved[courseId]?.on
  setState((s) => ({ ...s, saved: { ...s.saved, [courseId]: { on, at: now() } } }))
  return on
}

export function addNote(key: string, t: number, text: string) {
  const id = Math.random().toString(36).slice(2) + now().toString(36)
  setState((s) => ({ ...s, notes: { ...s.notes, [id]: { id, key, t: Math.floor(t), text, at: now() } } }))
}

export function editNote(id: string, text: string) {
  const n = state.notes[id]
  if (!n) return
  setState((s) => ({ ...s, notes: { ...s.notes, [id]: { ...n, text, at: now() } } }))
}

export function deleteNote(id: string) {
  const n = state.notes[id]
  if (!n) return
  setState((s) => ({ ...s, notes: { ...s.notes, [id]: { ...n, text: '', deleted: true, at: now() } } }))
}

export function saveQuiz(quizId: string, score: number, total: number, answers: number[]) {
  const prev = state.quiz[quizId]
  // Keep the best attempt: a grade never goes down by retaking.
  if (prev && prev.score / prev.total > score / total) return
  setState((s) => ({ ...s, quiz: { ...s.quiz, [quizId]: { score, total, answers, at: now() } } }))
}

export function setMode(mode: 'video' | 'audio') {
  setState((s) => ({ ...s, mode }), { local: true })
}

export function enter() {
  setState((s) => ({ ...s, entered: true }), { local: true })
}

export function setDownload(key: string, d: Download | null) {
  setState(
    (s) => {
      const downloads = { ...s.downloads }
      if (d) downloads[key] = d
      else delete downloads[key]
      return { ...s, downloads }
    },
    { local: true },
  )
}

/** Merge another device's state: per record, the newer `at` wins. */
export function mergeRemote(remote: Partial<State>) {
  const pick = <T extends { at: number }>(a: Record<string, T>, b: Record<string, T> = {}) => {
    const out = { ...a }
    for (const [k, v] of Object.entries(b)) if (!out[k] || out[k].at < v.at) out[k] = v
    return out
  }
  setState(
    (s) => ({
      ...s,
      progress: pick(s.progress, remote.progress),
      saved: pick(s.saved, remote.saved),
      notes: pick(s.notes, remote.notes),
      quiz: pick(s.quiz, remote.quiz),
    }),
    { local: true },
  )
}

export const liveNotes = (s: State, key?: string) =>
  Object.values(s.notes)
    .filter((n) => !n.deleted && (!key || n.key === key))
    .sort((a, b) => (key ? a.t - b.t : b.at - a.at))
