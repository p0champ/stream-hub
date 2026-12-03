import { useEffect, useState } from 'react'

export type Chapter = { title: string; start: number }
export type Lecture = {
  n: number
  title: string
  overview: string
  yt?: string
  audio?: string
  video?: string
  seconds?: number
  chapters?: Chapter[]
  transcript?: boolean
}
export type Course = {
  id: string
  title: string
  subject: string
  professor: string
  professorTitle: string
  institution: 'Yale' | 'MIT'
  code: string
  term: string
  description: string
  image?: string
  source: string
  license: string
  seconds: number
  lectures: Lecture[]
}
export type Catalog = { version: number; courses: Course[] }

/** Duotone colours per subject: sh = shadows, hl = highlights. */
export const SUBJECTS: { name: string; sh: string; hl: string; blurb: string }[] = [
  { name: 'Philosophy', sh: '#14213a', hl: '#e9bf72', blurb: 'Mind, morality, death and meaning' },
  { name: 'Psychology', sh: '#3a1020', hl: '#f2875c', blurb: 'Why we think and act as we do' },
  { name: 'Literature', sh: '#10302a', hl: '#dcc79a', blurb: 'Poets, novelists and how to read them' },
  { name: 'History', sh: '#3a2010', hl: '#e3a453', blurb: 'From Greece to the modern world' },
  { name: 'Religion', sh: '#22183a', hl: '#c6a5e3', blurb: 'Scripture, faith and its history' },
  { name: 'Politics & Society', sh: '#0e283c', hl: '#7db6db', blurb: 'Power, justice and social theory' },
  { name: 'Economics', sh: '#173022', hl: '#9fd4a7', blurb: 'Markets, money and strategy' },
  { name: 'Art & Film', sh: '#2c0d0d', hl: '#ec6450', blurb: 'Architecture, cinema and the eye' },
  { name: 'Science', sh: '#0b2a32', hl: '#62c6ca', blurb: 'Life, matter and the universe' },
  { name: 'Mathematics', sh: '#17172d', hl: '#b4b3f2', blurb: 'Calculus, algebra and statistics' },
  { name: 'Computer Science', sh: '#0f241c', hl: '#7fe0b0', blurb: 'Programming and artificial intelligence' },
]
export const subjectOf = (name: string) => SUBJECTS.find((s) => s.name === name) || SUBJECTS[0]
export const subjectSlug = (name: string) => name.toLowerCase().replace(/&/g, 'and').replace(/[^a-z]+/g, '-')

let cache: Catalog | null = null
let pending: Promise<Catalog> | null = null

export function loadCatalog(): Promise<Catalog> {
  if (cache) return Promise.resolve(cache)
  if (!pending) {
    pending = fetch('/data/catalog.json')
      .then((r) => {
        if (!r.ok) throw new Error('catalog ' + r.status)
        return r.json()
      })
      .then((c: Catalog) => (cache = c))
      .catch((e) => {
        pending = null
        throw e
      })
  }
  return pending
}

export function useCatalog(): Catalog | null {
  const [c, set] = useState<Catalog | null>(cache)
  useEffect(() => {
    if (!c) loadCatalog().then(set, () => setTimeout(() => loadCatalog().then(set), 2000))
  }, [c])
  return c
}

export const findCourse = (cat: Catalog | null, id?: string) => cat?.courses.find((c) => c.id === id)
export const lectureKey = (courseId: string, n: number) => `${courseId}/${n}`

/** A frame from the lecture video (16:9, no letterbox). */
export const ytThumb = (id?: string, size: 'mq' | 'hq' | 'sd' | 'maxres' = 'mq') =>
  id ? `https://i.ytimg.com/vi/${id}/${size}default.jpg` : undefined

/** The best picture for a course: the institution's own image, else a frame from its first lecture. */
export function courseArt(c: Course): string | undefined {
  return c.image || ytThumb(c.lectures.find((l) => l.yt)?.yt, 'hq')
}

export function lectureArt(c: Course, l: Lecture): string | undefined {
  return ytThumb(l.yt) || courseArt(c)
}

export function fmtDuration(sec?: number): string {
  if (!sec) return ''
  const h = Math.floor(sec / 3600)
  const m = Math.round((sec % 3600) / 60)
  if (h && m === 60) return `${h + 1} hr`
  return h ? `${h} hr ${m} min` : `${m} min`
}

export function fmtClock(sec: number): string {
  sec = Math.max(0, Math.floor(sec))
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = sec % 60
  const mm = String(m).padStart(h ? 2 : 2, '0')
  return h ? `${h}:${mm}:${String(s).padStart(2, '0')}` : `${mm}:${String(s).padStart(2, '0')}`
}

export function courseHours(c: Course): string {
  const h = c.seconds / 3600
  return h >= 1 ? `${Math.round(h)} hours` : fmtDuration(c.seconds)
}

/** What can be played offline / as audio. */
export const audioSource = (l: Lecture) => l.audio || l.video
export const fileSource = (l: Lecture) => l.video || l.audio
