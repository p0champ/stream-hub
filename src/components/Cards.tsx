import { Link } from 'react-router-dom'
import { Cover } from './Cover'
import { Icon } from './Icon'
import { courseHours, fmtDuration, lectureKey, ytThumb, type Course, type Lecture } from '../lib/catalog'
import { useStore } from '../lib/store'

export function CourseCard({ course, poster }: { course: Course; poster?: boolean }) {
  const done = useStore((s) => course.lectures.filter((l) => s.progress[lectureKey(course.id, l.n)]?.done).length)
  return (
    <Link to={`/course/${course.id}`} className={`card ${poster ? 'poster' : ''}`}>
      <div className="thumb">
        <Cover course={course} title={poster} size={poster ? 'poster' : 'card'} />
        {done > 0 && (
          <div className="progress">
            <i style={{ width: (done / course.lectures.length) * 100 + '%' }} />
          </div>
        )}
      </div>
      {!poster ? (
        <>
          <h4>{course.title}</h4>
          <div className="line2">{course.professor}</div>
          <div className="meta" style={{ marginTop: 3 }}>
            <Icon name="clock" size={13} /> {courseHours(course)}
          </div>
        </>
      ) : (
        <div className="line2" style={{ marginTop: 8 }}>
          {course.lectures.length} lectures · {courseHours(course)}
        </div>
      )}
    </Link>
  )
}

export function LectureCard({ course, lecture }: { course: Course; lecture: Lecture }) {
  const p = useStore((s) => s.progress[lectureKey(course.id, lecture.n)])
  const dur = p?.dur || lecture.seconds || 0
  const left = p && !p.done ? Math.max(0, dur - p.pos) : dur
  return (
    <Link to={`/course/${course.id}/${lecture.n}`} className="card">
      <div className="thumb">
        <Cover course={course} src={ytThumb(lecture.yt)} plain />
        {p && !p.done && dur > 0 && (
          <div className="progress">
            <i style={{ width: Math.min(100, (p.pos / dur) * 100) + '%' }} />
          </div>
        )}
      </div>
      <h4>{course.title}</h4>
      <div className="line2">
        {lecture.n}. {lecture.title}
      </div>
      <div className="meta" style={{ marginTop: 3 }}>
        {p && !p.done ? `${fmtDuration(left)} left` : fmtDuration(dur)}
      </div>
    </Link>
  )
}
