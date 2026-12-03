import { isTV } from '../lib/tv'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Cover } from '../components/Cover'
import { Icon } from '../components/Icon'
import { CourseCard } from '../components/Cards'
import { useStore } from '../lib/store'
import { courseHours, fmtDuration, SUBJECTS, subjectSlug, useCatalog, ytThumb } from '../lib/catalog'

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

export default function Search() {
  const cat = useCatalog()
  const [q, setQ] = useState('')
  const progress = useStore((s) => s.progress)
  // Courses he's opened lately, newest first.
  const recent = useMemo(() => {
    if (!cat) return []
    const last = new Map<string, number>()
    for (const [k, p] of Object.entries(progress)) {
      const id = k.slice(0, k.lastIndexOf('/'))
      last.set(id, Math.max(last.get(id) || 0, p.at))
    }
    return [...last.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => cat.courses.find((c) => c.id === id)).filter(Boolean).slice(0, 8) as typeof cat.courses
  }, [cat, progress])
  const results = useMemo(() => {
    const words = fold(q).split(/\s+/).filter(Boolean)
    if (!cat || !words.length) return null
    const hit = (s: string) => words.every((w) => fold(s).includes(w))
    const courses = cat.courses.filter((c) => hit(`${c.title} ${c.professor} ${c.subject} ${c.code} ${c.description}`))
    const lectures = cat.courses.flatMap((c) =>
      c.lectures.filter((l) => hit(`${l.title} ${l.overview}`)).map((l) => ({ c, l })),
    )
    // Title matches first.
    lectures.sort((a, b) => Number(hit(b.l.title)) - Number(hit(a.l.title)))
    return { courses, lectures: lectures.slice(0, 60) }
  }, [cat, q])

  return (
    <main>
      <div className="page-head">
        <h1>Search</h1>
      </div>
      <label className="search-box">
        <Icon name="search" size={18} />
        <input autoFocus type="search" placeholder={isTV ? 'Press OK to type: courses, lectures, professors' : 'Courses, lectures, professors'} value={q} onChange={(e) => setQ(e.target.value)} enterKeyHint="search" />
        {q && (
          <button aria-label="Clear" onClick={() => setQ('')}>
            <Icon name="x" size={16} />
          </button>
        )}
      </label>
      {!results && (
        <>
          {recent.length > 0 && (
            <section className="section" style={{ paddingTop: 18 }}>
              <h2 className="eyebrow" style={{ margin: '0 20px 12px' }}>Recently viewed</h2>
              <div className="row">
                {recent.map((c) => (
                  <CourseCard key={c.id} course={c} poster />
                ))}
              </div>
            </section>
          )}
          <section className="section" style={{ paddingTop: 18 }}>
            <h2 className="eyebrow" style={{ margin: '0 20px 12px' }}>Try</h2>
            <div className="chips">
              {['Dante', 'Black holes', 'Kagan', 'Game theory', 'Milton', 'Free will', 'Linear algebra', 'Rome'].map((t) => (
                <button key={t} className="chip" onClick={() => setQ(t)}>
                  {t}
                </button>
              ))}
            </div>
          </section>
          <section className="section" style={{ paddingTop: 22 }}>
            <h2 className="eyebrow" style={{ margin: '0 20px 12px' }}>Browse by subject</h2>
            <div className="chips">
              {SUBJECTS.filter((s) => cat?.courses.some((c) => c.subject === s.name)).map((s) => (
                <Link key={s.name} to={`/subjects/${subjectSlug(s.name)}`} className="chip subject" style={{ ['--sh' as string]: s.sh }}>
                  {s.name}
                </Link>
              ))}
            </div>
          </section>
        </>
      )}
      {results && !results.courses.length && !results.lectures.length && <div className="empty">Nothing found for “{q}”.</div>}
      {results && results.courses.length > 0 && (
        <section className="section" style={{ paddingTop: 14 }}>
          <h2 className="eyebrow" style={{ margin: '0 20px 6px' }}>Courses</h2>
          {results.courses.map((c) => (
            <Link key={c.id} to={`/course/${c.id}`} className="result">
              <div className="thumb">
                <Cover course={c} />
              </div>
              <div>
                <b>{c.title}</b>
                <span className="meta">
                  {c.professor} · {courseHours(c)}
                </span>
              </div>
            </Link>
          ))}
        </section>
      )}
      {results && results.lectures.length > 0 && (
        <section className="section" style={{ paddingTop: 14 }}>
          <h2 className="eyebrow" style={{ margin: '0 20px 6px' }}>Lectures</h2>
          {results.lectures.map(({ c, l }) => (
            <Link key={c.id + l.n} to={`/course/${c.id}/${l.n}`} className="result">
              <div className="thumb">
                <Cover course={c} src={ytThumb(l.yt)} plain />
              </div>
              <div>
                <b>{l.title}</b>
                <span className="meta">
                  {c.title} · {l.n} · {fmtDuration(l.seconds)}
                </span>
              </div>
            </Link>
          ))}
        </section>
      )}
    </main>
  )
}
