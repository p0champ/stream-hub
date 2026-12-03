import { isTV } from '../lib/tv'
import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Cover } from '../components/Cover'
import { Icon } from '../components/Icon'
import { DownloadButton } from '../components/DownloadButton'
import { courseHours, findCourse, fmtDuration, lectureKey, useCatalog, ytThumb, type Course } from '../lib/catalog'
import { toggleSaved, useStore } from '../lib/store'
import { QuizList } from './Quiz'

export default function CoursePage() {
  const { id } = useParams()
  const cat = useCatalog()
  const course = findCourse(cat, id)
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') || 'lectures'
  const nav = useNavigate()
  const saved = useStore((s) => !!s.saved[id!]?.on)
  const progress = useStore((s) => s.progress)
  if (!cat) return null
  if (!course) return <div className="empty">This course isn't in the catalogue.</div>

  const next = course.lectures.find((l) => !progress[lectureKey(course.id, l.n)]?.done) || course.lectures[0]
  const started = course.lectures.some((l) => progress[lectureKey(course.id, l.n)])
  const done = course.lectures.filter((l) => progress[lectureKey(course.id, l.n)]?.done).length

  return (
    <main className="course-page">
      <header className="course-head">
        <div className="art">
          <Cover course={course} size="hero" />
        </div>
        <button className="glass-btn back" aria-label="Back" onClick={() => (history.length > 1 ? nav(-1) : nav('/'))}>
          <Icon name="left" size={20} />
        </button>
        <div className="inner">
          <div className="prof">{course.professor}</div>
          <h1>{course.title}</h1>
          <div className="facts">
            {course.lectures.length} lectures · {courseHours(course)} · {course.institution}
            {done > 0 && ` · ${done} of ${course.lectures.length} done`}
          </div>
          <div className={`btn-row ${started && !isTV ? 'wide' : ''}`}>
            <Link className="solid-btn" to={`/course/${course.id}/${next.n}`}>
              <Icon name="play" size={18} />
              {started ? `Continue · Lecture ${next.n}` : 'Begin'}
            </Link>
            <button className="outline-btn" onClick={() => toggleSaved(course.id)} aria-pressed={saved} aria-label={saved ? 'Saved' : 'Save Course'} title={saved ? 'Saved' : 'Save Course'}>
              <Icon name={saved ? 'check' : 'plus'} size={20} stroke={2} />
              <span className="lbl">{saved ? 'Saved' : 'Save Course'}</span>
            </button>
          </div>
        </div>
      </header>
      <div className="tabs" role="tablist">
        {[
          ['lectures', 'Lectures'],
          ['overview', 'Overview'],
          ['quizzes', 'Quizzes'],
        ].map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setParams({ tab: k }, { replace: true })}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'lectures' && <Lectures course={course} />}
      {tab === 'overview' && <Overview course={course} />}
      {tab === 'quizzes' && (
        <div className="list">
          <QuizList course={course} />
        </div>
      )}
    </main>
  )
}

function Lectures({ course }: { course: Course }) {
  const progress = useStore((s) => s.progress)
  const [open, setOpen] = useState<Record<number, boolean>>({})
  return (
    <div className="list">
      {course.lectures.map((l) => {
        const p = progress[lectureKey(course.id, l.n)]
        const long = l.overview.length > 170
        return (
          <Link key={l.n} to={`/course/${course.id}/${l.n}`} className="lec" style={{ display: 'block' }}>
            <div className="top">
              <div className="thumb">
                <Cover course={course} src={ytThumb(l.yt)} plain />
                {p && !p.done && p.dur > 0 && (
                  <div className="progress" style={{ left: 6, right: 6, bottom: 6 }}>
                    <i style={{ width: Math.min(100, (p.pos / p.dur) * 100) + '%' }} />
                  </div>
                )}
              </div>
              <div>
                <h4>
                  {l.n}. {l.title}
                </h4>
                <span className="meta">
                  {p?.done ? (
                    <span className="done" style={{ display: 'inline-flex', gap: 5, alignItems: 'center' }}>
                      <Icon name="check" size={14} stroke={2.4} /> Watched{l.seconds ? ` · ${fmtDuration(l.seconds)}` : ''}
                    </span>
                  ) : (
                    <>
                      <Icon name="clock" size={13} /> {l.seconds ? fmtDuration(l.seconds) : 'Lecture'}
                    </>
                  )}
                </span>
              </div>
              <DownloadButton course={course} lecture={l} />
            </div>
            {l.overview && isTV ? (
              <p className="clamp">{l.overview}</p>
            ) : l.overview && (
              <p>
                {long && !open[l.n] ? l.overview.slice(0, 170).replace(/\s+\S*$/, '') + ' … ' : l.overview + ' '}
                {long && (
                  <button
                    onClick={(e) => {
                      e.preventDefault()
                      setOpen((o) => ({ ...o, [l.n]: !o[l.n] }))
                    }}
                  >
                    {open[l.n] ? 'Less' : 'Read More'}
                  </button>
                )}
              </p>
            )}
          </Link>
        )
      })}
    </div>
  )
}

function Overview({ course }: { course: Course }) {
  return (
    <div className="prose">
      <h3>About this course</h3>
      {course.description.split('\n\n').map((p, i) => (
        <p key={i}>{p}</p>
      ))}
      <div className="facts-grid">
        <div>
          <b>{course.lectures.length}</b>
          <span>Lectures</span>
        </div>
        <div>
          <b>{courseHours(course)}</b>
          <span>Of teaching</span>
        </div>
        <div>
          <b>{course.institution}</b>
          <span>{course.code}</span>
        </div>
        <div>
          <b>{course.term || '—'}</b>
          <span>Recorded</span>
        </div>
      </div>
      <h3>Your professor</h3>
      <p>
        <b>{course.professor}</b>
        {course.professorTitle && (
          <>
            <br />
            <span className="muted">{course.professorTitle}</span>
          </>
        )}
      </p>
      <p className="muted small" style={{ marginTop: 28 }}>
        From{' '}
        <a href={course.source} target="_blank" rel="noreferrer" style={{ textDecoration: 'underline' }}>
          {course.institution === 'Yale' ? 'Open Yale Courses' : 'MIT OpenCourseWare'}
        </a>
        , shared under {course.license}.
      </p>
    </div>
  )
}
