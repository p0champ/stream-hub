import { Link, useNavigate, useParams } from 'react-router-dom'
import { Cover } from '../components/Cover'
import { Icon } from '../components/Icon'
import { CourseCard } from '../components/Cards'
import { SUBJECTS, subjectSlug, useCatalog } from '../lib/catalog'

export default function Subjects() {
  const cat = useCatalog()
  if (!cat) return null
  return (
    <main>
      <div className="page-head">
        <h1>Subjects</h1>
        <p className="muted" style={{ margin: '6px 0 0' }}>
          {cat.courses.length} courses · {cat.courses.reduce((s, c) => s + c.lectures.length, 0)} lectures
        </p>
      </div>
      <div className="subject-grid">
        {SUBJECTS.map((s) => {
          const list = cat.courses.filter((c) => c.subject === s.name)
          if (!list.length) return null
          return (
            <Link key={s.name} to={`/subjects/${subjectSlug(s.name)}`} className="subject-tile">
              <Cover course={list[0]} />
              <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(180deg, rgba(0,0,0,0) 35%, rgba(0,0,0,0.7))' }} />
              <div className="label">
                <b>{s.name}</b>
                <span>{list.length} courses</span>
              </div>
            </Link>
          )
        })}
      </div>
    </main>
  )
}

export function SubjectPage() {
  const { slug } = useParams()
  const cat = useCatalog()
  const nav = useNavigate()
  const s = SUBJECTS.find((x) => subjectSlug(x.name) === slug)
  if (!cat) return null
  if (!s) return <div className="empty">No such subject.</div>
  const list = cat.courses.filter((c) => c.subject === s.name)
  return (
    <main>
      <div className="page-head" style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
        <button className="icon-btn" aria-label="Back" onClick={() => nav(-1)} style={{ marginTop: 4, marginLeft: -6 }}>
          <Icon name="left" />
        </button>
        <div>
          <h1>{s.name}</h1>
          <p className="muted" style={{ margin: '4px 0 0' }}>{s.blurb}</p>
        </div>
      </div>
      <div className="course-grid">
        {list.map((c) => (
          <CourseCard key={c.id} course={c} poster />
        ))}
      </div>
    </main>
  )
}
