import { isTV } from '../lib/tv'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Cover } from '../components/Cover'
import { Crest } from '../components/Crest'
import { Icon } from '../components/Icon'
import { CourseCard, LectureCard } from '../components/Cards'
import { SUBJECTS, subjectOf, courseHours, lectureKey, subjectSlug, useCatalog, type Catalog, type Course } from '../lib/catalog'
import { useStore, type State } from '../lib/store'

const FEATURED = ['phil-176', 'psyc-110', 'ital-310', 'mit-21l-011', 'plsc-114', 'rlst-145', 'econ-159']

export default function Home() {
  const cat = useCatalog()
  const progress = useStore((s) => s.progress)
  const saved = useStore((s) => s.saved)
  if (!cat) return <div className="hero" />
  const featured = FEATURED.map((id) => cat.courses.find((c) => c.id === id)).filter(Boolean) as Course[]
  const continuing = inProgress(cat, progress)
  const mine = cat.courses.filter((c) => saved[c.id]?.on)
  return (
    <main>
      <Hero courses={featured} progress={progress} />
      {continuing.length > 0 && (
        <section className="section">
          <div className="section-head">
            <h2 className="eyebrow" style={{ margin: 0 }}>Continue Watching</h2>
          </div>
          <div className="row">
            {continuing.map(({ course, n }) => (
              <LectureCard key={course.id + n} course={course} lecture={course.lectures.find((l) => l.n === n)!} />
            ))}
          </div>
        </section>
      )}
      {mine.length > 0 && <Row title="My Courses" courses={mine} />}
      <Row title="New Releases" courses={newReleases(cat)} wide />
      {SUBJECTS.map((s) => {
        const list = cat.courses.filter((c) => c.subject === s.name)
        if (!list.length) return null
        return <Row key={s.name} title={s.name} courses={list} more={`/subjects/${subjectSlug(s.name)}`} />
      })}
      <footer className="muted small" style={{ padding: '36px 20px 28px', textAlign: 'center' }}>
        Lectures from Open Yale Courses and MIT OpenCourseWare, shared under Creative Commons licences.
      </footer>
    </main>
  )
}

function Row({ title, courses, more, wide }: { title: string; courses: Course[]; more?: string; wide?: boolean }) {
  return (
    <section className="section">
      <div className="section-head">
        <h2 className="eyebrow" style={{ margin: 0 }}>{title}</h2>
        {more && <Link to={more}>See all</Link>}
      </div>
      <div className="row">
        {courses.map((c) => (
          <CourseCard key={c.id} course={c} poster={!wide} />
        ))}
      </div>
    </section>
  )
}

function inProgress(cat: Catalog, progress: State['progress']) {
  const out: { course: Course; n: number; at: number }[] = []
  const seen = new Set<string>()
  for (const [key, p] of Object.entries(progress).sort((a, b) => b[1].at - a[1].at)) {
    const [id, n] = [key.slice(0, key.lastIndexOf('/')), Number(key.slice(key.lastIndexOf('/') + 1))]
    if (seen.has(id)) continue
    const course = cat.courses.find((c) => c.id === id)
    if (!course) continue
    seen.add(id)
    // Unfinished lecture: continue it. Finished: offer the next one in the course.
    if (!p.done) out.push({ course, n, at: p.at })
    else {
      const next = course.lectures.find((l) => l.n > n && !progress[lectureKey(id, l.n)]?.done)
      if (next) out.push({ course, n: next.n, at: p.at })
    }
  }
  return out.slice(0, 12)
}

/** The most recent additions to the catalogue; until later batches arrive, a varied pick across subjects. */
function newReleases(cat: Catalog) {
  const picks = ['mit-9-13', 'engl-310', 'hist-210', 'phil-181', 'mit-6-034', 'econ-251', 'rlst-152', 'hsar-252', 'span-300']
  return picks.map((id) => cat.courses.find((c) => c.id === id)).filter(Boolean) as Course[]
}

function Hero({ courses, progress }: { courses: Course[]; progress: State['progress'] }) {
  const [i, setI] = useState(0)
  const nav = useNavigate()
  const paused = useRef(false)
  const touch = useRef<{ x: number; y: number } | null>(null)
  useEffect(() => {
    const id = setInterval(() => {
      if (!paused.current && document.visibilityState === 'visible') setI((v) => (v + 1) % courses.length)
    }, 7000)
    return () => clearInterval(id)
  }, [courses.length])
  const started = useMemo(() => new Set(Object.keys(progress).map((k) => k.slice(0, k.lastIndexOf('/')))), [progress])
  return (
    <section
      className="hero"
      aria-roledescription="carousel"
      onTouchStart={(e) => {
        touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }
        paused.current = true
      }}
      onTouchEnd={(e) => {
        const t = touch.current
        if (!t) return
        const dx = e.changedTouches[0].clientX - t.x
        const dy = e.changedTouches[0].clientY - t.y
        if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) setI((v) => (v + (dx < 0 ? 1 : courses.length - 1)) % courses.length)
        touch.current = null
        setTimeout(() => (paused.current = false), 8000)
      }}
    >
      <div className="hero-track" style={{ transform: `translateX(-${i * 100}%)` }}>
        {courses.map((c) => (
          <div className="hero-slide" key={c.id} style={{ ['--slide-bg' as string]: mix(subjectOf(c.subject).sh) }} onClick={() => nav(`/course/${c.id}`)} role="link" aria-label={c.title}>
            <div className="art">
              <Cover course={c} size="hero" />
            </div>
            <div className="shade" />
            <div className="hero-copy">
              <div className="prof">{c.professor}</div>
              <h2>{c.title}</h2>
              <div className="sub">
                {c.lectures.length} lectures · {courseHours(c)} · {c.institution}
                {started.has(c.id) ? ' · In progress' : ''}
              </div>
            </div>
          </div>
        ))}
      </div>
      <div className="brandmark" aria-hidden="true">
        <Crest size={30} motto={false} />
        <span>DON'T TRY</span>
      </div>
      <Link to="/search" className="round-btn right" aria-label="Search">
        <Icon name="search" size={19} stroke={2} />
      </Link>
      {isTV && (
        <button
          className="hero-open"
          data-tv-lr="1"
          onClick={() => nav(`/course/${courses[i].id}`)}
          onFocus={() => (paused.current = true)}
          onBlur={() => (paused.current = false)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') setI((v) => (v + 1) % courses.length)
            if (e.key === 'ArrowLeft') setI((v) => (v + courses.length - 1) % courses.length)
          }}
        >
          View course
        </button>
      )}
      {isTV && <div className="hero-hint">◀ ▶ More courses</div>}
      <div className="hero-dots">
        {courses.map((c, k) => (
          <button key={c.id} tabIndex={isTV ? -1 : undefined} className={k === i ? 'on' : ''} aria-label={`Show ${c.title}`} onClick={() => setI(k)} />
        ))}
      </div>
    </section>
  )
}

/** The subject's shadow colour, deepened a little so white type always reads on it. */
function mix(hex: string) {
  const n = parseInt(hex.slice(1), 16)
  const f = (v: number) => Math.round(v * 0.72)
  return `rgb(${f(n >> 16)}, ${f((n >> 8) & 255)}, ${f(n & 255)})`
}
