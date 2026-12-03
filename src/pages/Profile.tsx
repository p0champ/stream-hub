import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Crest } from '../components/Crest'
import { CourseCard } from '../components/Cards'
import { fmtClock, lectureKey, useCatalog, type Catalog } from '../lib/catalog'
import { liveNotes, useStore, type State } from '../lib/store'
import { letter, PASS } from './Quiz'

export default function Profile() {
  const cat = useCatalog()
  const s = useStore((x) => x)
  const [tab, setTab] = useState<'courses' | 'notes' | 'certificates'>('courses')
  if (!cat) return null
  const st = stats(cat, s)
  return (
    <main className="profile-page">
      <div className="profile-head">
        <div className="avatar">{s.name[0]}</div>
        <div>
          <div style={{ fontWeight: 600, fontSize: 18 }}>{s.name}</div>
          <div className="muted small">Student of Don't Try · {st.hours} hours of lectures</div>
        </div>
      </div>
      <div className="grade">
        <h3>Overall Grade</h3>
        <p>The average of every quiz and exam you've taken, across all courses.</p>
        <Ring value={st.grade} />
        {st.grade == null && <p className="muted small" style={{ margin: '-6px 0 18px' }}>No quizzes yet. Each course has them under Quizzes.</p>}
        <div className="stats">
          <div>
            <b>{st.completed.length}</b>
            <span>Completed</span>
          </div>
          <div>
            <b>{st.inProgress.length}</b>
            <span>In progress</span>
          </div>
          <div>
            <b>{st.lecturesDone}</b>
            <span>{st.lecturesDone === 1 ? 'Lecture watched' : 'Lectures watched'}</span>
          </div>
        </div>
      </div>
      <div className="tabs" role="tablist">
        {(['courses', 'notes', 'certificates'] as const).map((k) => (
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)} role="tab" aria-selected={tab === k}>
            {k === 'courses' ? 'My Courses' : k === 'notes' ? 'Notes' : 'Certificates'}
          </button>
        ))}
      </div>
      {tab === 'courses' &&
        (st.mine.length ? (
          <div className="course-grid" style={{ paddingTop: 20 }}>
            {st.mine.map((c) => (
              <CourseCard key={c.id} course={c} poster />
            ))}
          </div>
        ) : (
          <div className="empty">
            <div className="display">No courses yet</div>
            Courses you save or start appear here.
          </div>
        ))}
      {tab === 'notes' && <AllNotes cat={cat} s={s} />}
      {tab === 'certificates' &&
        (st.completed.length ? (
          st.completed.map(({ course, result }) => (
            <div className="cert" key={course.id}>
              <div style={{ color: 'var(--navy)', display: 'flex', justifyContent: 'center', ['--crest-bg' as string]: '#fbf6ec' }}>
                <Crest size={64} />
              </div>
              <div className="eyebrow muted" style={{ marginTop: 10 }}>Certificate of Completion</div>
              <div className="display">{course.title}</div>
              <div className="muted small">
                {course.professor} · {course.institution} · Grade {letter(result.score / result.total)}
              </div>
              <div className="muted small" style={{ marginTop: 6 }}>
                Awarded to {s.name}, {new Date(result.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}
              </div>
            </div>
          ))
        ) : (
          <div className="empty">
            <div className="display">No certificates yet</div>
            Pass a course's final exam with {Math.round(PASS * 100)}% or more to earn its certificate.
          </div>
        ))}
    </main>
  )
}

function stats(cat: Catalog, s: State) {
  const results = Object.values(s.quiz)
  const grade = results.length ? results.reduce((a, r) => a + r.score / r.total, 0) / results.length : null
  const completed = cat.courses
    .map((course) => ({ course, result: s.quiz[`${course.id}/final`] }))
    .filter((x) => x.result && x.result.score / x.result.total >= PASS)
  const doneIds = new Set(completed.map((x) => x.course.id))
  const touched = new Set(Object.keys(s.progress).map((k) => k.slice(0, k.lastIndexOf('/'))))
  const inProgress = cat.courses.filter((c) => touched.has(c.id) && !doneIds.has(c.id))
  const mine = cat.courses.filter((c) => s.saved[c.id]?.on || touched.has(c.id))
  let seconds = 0
  let lecturesDone = 0
  for (const c of cat.courses)
    for (const l of c.lectures) {
      const p = s.progress[lectureKey(c.id, l.n)]
      if (!p) continue
      if (p.done) lecturesDone++
      seconds += (p.done ? l.seconds || p.dur : p.pos) || 0
    }
  return { grade, completed, inProgress, mine, lecturesDone, hours: Math.round(seconds / 360) / 10 }
}

function Ring({ value }: { value: number | null }) {
  const r = 52
  const c = 2 * Math.PI * r
  const v = value ?? 0
  return (
    <svg width="132" height="132" viewBox="0 0 132 132" role="img" aria-label={value == null ? 'No grade yet' : `${Math.round(v * 100)} percent`}>
      <circle cx="66" cy="66" r={r} fill="none" stroke="var(--line)" strokeWidth="8" />
      {value != null && (
        <circle cx="66" cy="66" r={r} fill="none" stroke="var(--good)" strokeWidth="8" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - v)} transform="rotate(-90 66 66)" />
      )}
      <text x="66" y="74" textAnchor="middle" fontFamily="Montserrat, sans-serif" fontSize="26" fontWeight="600" fill="var(--text)">
        {value == null ? '—' : Math.round(v * 100) + '%'}
      </text>
    </svg>
  )
}

function AllNotes({ cat, s }: { cat: Catalog; s: State }) {
  const notes = liveNotes(s)
  if (!notes.length)
    return (
      <div className="empty">
        <div className="display">No notes yet</div>
        Notes you write on a lecture are kept here, each at its moment in the lecture.
      </div>
    )
  return (
    <div className="notes">
      {notes.map((n) => {
        const [id, num] = [n.key.slice(0, n.key.lastIndexOf('/')), Number(n.key.slice(n.key.lastIndexOf('/') + 1))]
        const c = cat.courses.find((x) => x.id === id)
        const l = c?.lectures.find((x) => x.n === num)
        return (
          <div className="note" key={n.id}>
            <Link to={`/course/${id}/${num}`} className="muted small" style={{ fontWeight: 600 }}>
              {c?.title} · {num}. {l?.title}
            </Link>
            <p>{n.text}</p>
            <span className="stamp">{fmtClock(n.t)}</span>
          </div>
        )
      })}
    </div>
  )
}
