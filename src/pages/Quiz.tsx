import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Icon } from '../components/Icon'
import { findCourse, useCatalog, type Course } from '../lib/catalog'
import { saveQuiz, useStore } from '../lib/store'

export type Question = { q: string; options: string[]; answer: number; explain: string; lecture?: number }
export type Quiz = { id: string; title: string; lectures?: number[]; questions: Question[] }
export type CourseQuizzes = { quizzes: Quiz[]; final: Quiz }

const cache = new Map<string, CourseQuizzes | null>()
export function useQuizzes(courseId: string) {
  const [q, set] = useState<CourseQuizzes | null | undefined>(cache.get(courseId))
  useEffect(() => {
    if (cache.has(courseId)) return set(cache.get(courseId))
    let live = true
    fetch(`/data/quiz/${courseId}.json`)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((d) => {
        cache.set(courseId, d)
        if (live) set(d)
      })
    return () => {
      live = false
    }
  }, [courseId])
  return q
}

export const quizKey = (courseId: string, quizId: string) => `${courseId}/${quizId}`
export const PASS = 0.7

export function letter(p: number) {
  if (p >= 0.93) return 'A'
  if (p >= 0.9) return 'A−'
  if (p >= 0.87) return 'B+'
  if (p >= 0.83) return 'B'
  if (p >= 0.8) return 'B−'
  if (p >= 0.77) return 'C+'
  if (p >= 0.73) return 'C'
  if (p >= 0.7) return 'C−'
  if (p >= 0.6) return 'D'
  return 'F'
}

export function QuizList({ course }: { course: Course }) {
  const data = useQuizzes(course.id)
  const results = useStore((s) => s.quiz)
  if (data === undefined) return <div className="empty">Loading…</div>
  if (!data)
    return (
      <div className="empty">
        <div className="display">Quizzes are on their way</div>
        This course's quizzes and final exam haven't been written yet. They'll appear here automatically.
      </div>
    )
  const taken = data.quizzes.filter((q) => results[quizKey(course.id, q.id)]).length
  const final = results[quizKey(course.id, data.final.id)]
  return (
    <>
      <div className="exam-card">
        <h3>{data.final.title}</h3>
        {final ? (
          <p>
            Your best score: <b>{Math.round((final.score / final.total) * 100)}%</b> ({letter(final.score / final.total)}).
            {final.score / final.total >= PASS ? ' You passed and earned the certificate.' : ` ${Math.round(PASS * 100)}% passes.`}
          </p>
        ) : (
          <p>
            {data.final.questions.length} questions covering the whole course. {Math.round(PASS * 100)}% passes and earns your certificate.
          </p>
        )}
        <p className="muted small" style={{ margin: '0 0 14px' }}>
          <b style={{ color: 'var(--text)' }}>{taken}</b> of {data.quizzes.length} quizzes taken
        </p>
        <Link to={`/quiz/${course.id}/${data.final.id}`} className="solid-btn dark">
          {final ? 'Retake Final Exam' : 'Take Final Exam'}
        </Link>
      </div>
      {data.quizzes.map((q, i) => {
        const r = results[quizKey(course.id, q.id)]
        return (
          <div className="quiz-item" key={q.id}>
            <div className="head">
              <div>
                <b>Quiz {i + 1}:</b> {q.title}
                <div className="muted small" style={{ marginTop: 4 }}>
                  {q.questions.length} questions
                  {q.lectures?.length ? ` · Lectures ${q.lectures[0]}–${q.lectures[q.lectures.length - 1]}` : ''}
                </div>
              </div>
              <span className="score">{r ? Math.round((r.score / r.total) * 100) + '%' : '—'}</span>
            </div>
            <Link to={`/quiz/${course.id}/${q.id}`} className="outline-btn dark take">
              {r ? 'Retake Quiz' : 'Take Quiz'}
            </Link>
          </div>
        )
      })}
    </>
  )
}

export default function QuizPage() {
  const { id, quiz: quizId } = useParams()
  const cat = useCatalog()
  const course = findCourse(cat, id)
  const data = useQuizzes(id!)
  const nav = useNavigate()
  const [i, setI] = useState(0)
  const [picks, setPicks] = useState<number[]>([])
  const [finished, setFinished] = useState(false)
  if (!course || data === undefined) return null
  const quiz = data && (quizId === data.final.id ? data.final : data.quizzes.find((q) => q.id === quizId))
  if (!quiz) return <div className="empty">This quiz doesn't exist.</div>
  const q = quiz.questions[i]
  const picked = picks[i]
  const answered = picked !== undefined
  const score = picks.filter((p, k) => p === quiz.questions[k].answer).length
  const close = () => nav(`/course/${course.id}?tab=quizzes`, { replace: true })

  if (finished) {
    const p = score / quiz.questions.length
    const missed = quiz.questions.map((qq, k) => ({ qq, k })).filter(({ qq, k }) => picks[k] !== qq.answer)
    return (
      <main className="quiz-page">
        <div className="question" style={{ textAlign: 'center', paddingTop: 'calc(var(--safe-t) + 48px)' }}>
          <div className="eyebrow muted">{quiz.title}</div>
          <div className="display" style={{ fontSize: 72, margin: '18px 0 4px' }}>{letter(p)}</div>
          <p style={{ fontSize: 17 }}>
            {score} of {quiz.questions.length} correct · {Math.round(p * 100)}%
          </p>
          <p className="muted">
            {quiz.id === data!.final.id
              ? p >= PASS
                ? 'You passed the final exam. Your certificate is in your profile.'
                : `You need ${Math.round(PASS * 100)}% to pass. Review the lectures below and try again.`
              : p >= PASS
                ? 'Well done.'
                : 'Worth reviewing the lectures below.'}
          </p>
        </div>
        {missed.length > 0 && (
          <div style={{ padding: '0 20px 20px' }}>
            <h2 className="eyebrow">To review</h2>
            {missed.map(({ qq, k }) => (
              <div key={k} className="note">
                <b style={{ fontWeight: 600 }}>{qq.q}</b>
                <p className="muted">Answer: {qq.options[qq.answer]}</p>
                {qq.lecture && (
                  <Link className="stamp" to={`/course/${course.id}/${qq.lecture}`}>
                    Lecture {qq.lecture}: {course.lectures.find((l) => l.n === qq.lecture)?.title}
                  </Link>
                )}
              </div>
            ))}
          </div>
        )}
        <div style={{ padding: '0 20px 40px', display: 'grid', gap: 10 }}>
          <button className="solid-btn dark" onClick={close}>Done</button>
          <button
            className="outline-btn dark"
            onClick={() => {
              setPicks([])
              setI(0)
              setFinished(false)
            }}
          >
            Try again
          </button>
        </div>
      </main>
    )
  }

  return (
    <main className="quiz-page">
      <div className="quiz-bar" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 'calc(var(--safe-t) + 10px) 12px 0' }}>
        <button className="icon-btn" aria-label="Close quiz" onClick={close}>
          <Icon name="x" />
        </button>
        <div style={{ flex: 1, height: 4, background: 'var(--line)', borderRadius: 2 }}>
          <div style={{ width: `${((i + (answered ? 1 : 0)) / quiz.questions.length) * 100}%`, height: '100%', background: 'var(--ink)', borderRadius: 2, transition: 'width .3s' }} />
        </div>
        <span className="meta" style={{ minWidth: 44, textAlign: 'right' }}>
          {i + 1}/{quiz.questions.length}
        </span>
      </div>
      <div className="question">
        <div className="eyebrow muted">{quiz.title}</div>
        <h2>{q.q}</h2>
        {q.options.map((o, k) => {
          let cls = 'option'
          if (answered) {
            if (k === q.answer) cls += ' right'
            else if (k === picked) cls += ' wrong'
          }
          return (
            <button
              key={k}
              className={cls}
              disabled={answered}
              onClick={() => {
                setPicks((p) => Object.assign([...p], { [i]: k }))
                // Bring the explanation into view above the Next button.
                setTimeout(() => document.querySelector('.explain')?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 60)
              }}
            >
              {answered && k === q.answer && <Icon name="check" size={16} stroke={2.4} />}
              {answered && k === picked && k !== q.answer && <Icon name="x" size={16} stroke={2.4} />}
              {o}
            </button>
          )
        })}
        {answered && (
          <>
            <div className="explain">
              <b>{picked === q.answer ? 'Correct. ' : 'Not quite. '}</b>
              {q.explain}
              {q.lecture && (
                <>
                  {' '}
                  <span className="muted">(Lecture {q.lecture})</span>
                </>
              )}
            </div>
            <div className="quiz-next">
            <button
              className="solid-btn dark"
              onClick={() => {
                if (i + 1 < quiz.questions.length) setI(i + 1)
                else {
                  saveQuiz(quizKey(course.id, quiz.id), score, quiz.questions.length, picks)
                  setFinished(true)
                }
              }}
            >
              {i + 1 < quiz.questions.length ? 'Next question' : 'See my grade'}
            </button>
            </div>
          </>
        )}
      </div>
    </main>
  )
}
