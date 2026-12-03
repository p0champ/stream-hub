import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Cover } from '../components/Cover'
import { Icon } from '../components/Icon'
import { DownloadButton } from '../components/DownloadButton'
import { audioSource, findCourse, fmtClock, fmtDuration, lectureKey, useCatalog, ytThumb, type Course, type Lecture } from '../lib/catalog'
import { addNote, deleteNote, editNote, liveNotes, markDone, setMode, useStore } from '../lib/store'
import { usePlayer, usePlayerClock } from '../player/Player'
import { isTV } from '../lib/tv'

type Transcript = { sections: { title: string; start: number; paras: { text: string; start?: number }[] }[] }

export default function LecturePage() {
  const { id, n } = useParams()
  const cat = useCatalog()
  const course = findCourse(cat, id)
  const lecture = course?.lectures.find((l) => l.n === Number(n))
  if (!cat) return <div className="lecture-top"><div className="video-slot" /></div>
  if (!course || !lecture) return <div className="empty">This lecture isn't in the catalogue.</div>
  return <LectureView key={`${course.id}/${lecture.n}`} course={course} lecture={lecture} />
}

function LectureView({ course, lecture }: { course: Course; lecture: Lecture }) {
  const player = usePlayer()
  const nav = useNavigate()
  const mode = useStore((s) => s.mode)
  const key = lectureKey(course.id, lecture.n)
  const prog = useStore((s) => s.progress[key])
  const hasDownload = useStore((s) => !!s.downloads[key])
  const [tab, setTab] = useState<'transcript' | 'notes' | 'lectures'>(lecture.transcript ? 'transcript' : 'notes')
  const canListen = !!audioSource(lecture) || hasDownload
  const effectiveMode = mode === 'audio' && canListen ? 'audio' : 'video'
  const isCurrent = player.current?.course.id === course.id && player.current?.lecture.n === lecture.n

  // Open this lecture in the player (resumes where you left off).
  useEffect(() => {
    if (!isCurrent || (player.current!.engine === 'audio') !== (effectiveMode === 'audio')) {
      player.open(course, lecture, { mode: effectiveMode })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [course.id, lecture.n, effectiveMode])

  const jump = (t: number) => {
    if (isCurrent) player.seek(t)
    else player.open(course, lecture, { mode: effectiveMode, start: t })
  }

  const idx = course.lectures.indexOf(lecture)
  const prev = course.lectures[idx - 1]
  const next = course.lectures[idx + 1]

  return (
    <main className="lecture-page">
      <div className="lecture-head">
        <button className="icon-btn" aria-label="Back" onClick={() => (history.length > 1 ? nav(-1) : nav(`/course/${course.id}`))}>
          <Icon name="left" size={22} />
        </button>
        <Link to={`/course/${course.id}`}>{course.title}</Link>
        <span style={{ width: 32 }} />
      </div>
      <div className="lecture-top">
        {effectiveMode === 'video' ? <VideoSlot /> : <ListenPanel course={course} lecture={lecture} />}
      </div>
      <div className="lecture-body">
      <div className="lecture-main">
      <div className="lecture-info">
        <h1>
          {lecture.n}. {lecture.title}
        </h1>
        <div className="meta">
          {course.professor} · Lecture {lecture.n} of {course.lectures.length}
          {lecture.seconds ? ` · ${fmtDuration(lecture.seconds)}` : ''}
        </div>
      </div>
      <div className="lecture-actions">
        <div className="mode-switch" role="group" aria-label="Watch or listen">
          <button className={effectiveMode === 'video' ? 'on' : ''} onClick={() => setMode('video')}>
            <Icon name="video" size={16} /> Watch
          </button>
          <button className={effectiveMode === 'audio' ? 'on' : ''} onClick={() => setMode('audio')} disabled={!canListen}>
            <Icon name="headphones" size={16} /> Listen
          </button>
        </div>
        <div className="round-actions">
          <button className="round" aria-label={prev ? `Lecture ${prev.n}` : 'No earlier lecture'} disabled={!prev} onClick={() => prev && nav(`/course/${course.id}/${prev.n}`, { replace: true })}>
            <Icon name="left" size={18} />
            <span className="lbl">Previous</span>
          </button>
          <button className={`round ${prog?.done ? 'on' : ''}`} aria-label={prog?.done ? 'Watched' : 'Mark as watched'} aria-pressed={!!prog?.done} onClick={() => markDone(key, !prog?.done)}>
            <Icon name="check" size={18} stroke={2.2} />
            <span className="lbl">{prog?.done ? 'Watched' : 'Mark watched'}</span>
          </button>
          <button className="round" aria-label={next ? `Lecture ${next.n}` : 'No later lecture'} disabled={!next} onClick={() => next && nav(`/course/${course.id}/${next.n}`, { replace: true })}>
            <span className="lbl">Next</span>
            <Icon name="right" size={18} />
          </button>
          <DownloadButton course={course} lecture={lecture} />
        </div>
      </div>
      <div className="tabs" role="tablist" style={{ top: 0 }}>
        {(lecture.transcript ? (['transcript', 'notes', 'lectures'] as const) : (['notes', 'lectures'] as const)).map((k) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
            {k === 'transcript' ? 'Transcript' : k === 'notes' ? 'Notes' : 'Lectures'}
          </button>
        ))}
      </div>
      {tab === 'transcript' && <TranscriptView course={course} lecture={lecture} isCurrent={isCurrent} onJump={jump} />}
      {tab === 'notes' && <Notes noteKey={key} isCurrent={isCurrent} onJump={jump} />}
      {tab === 'lectures' && <OtherLectures course={course} current={lecture.n} />}
      </div>
      {isTV && <UpNext course={course} current={lecture.n} />}
      </div>
    </main>
  )
}

function VideoSlot() {
  const player = usePlayer()
  const ref = useRef<HTMLDivElement>(null)
  const focusRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    player.setSlot(ref.current)
    return () => player.setSlot(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  // On the TV, the video itself takes the remote: OK plays/pauses, left/right skip 10 seconds.
  useEffect(() => {
    if (!isTV) return
    focusRef.current?.focus({ preventScroll: true })
    window.__dtKeys = (e) => {
      if (document.activeElement !== focusRef.current) return false
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'MediaPlayPause') player.toggle()
      else if (e.key === 'ArrowLeft' || e.key === 'MediaRewind') player.skip(-10)
      else if (e.key === 'ArrowRight' || e.key === 'MediaFastForward') player.skip(10)
      else return false
      return true
    }
    return () => {
      window.__dtKeys = undefined
    }
  }, [player])
  return (
    <div className="video-slot" ref={ref}>
      {isTV && (
        <button ref={focusRef} className="tv-video-focus" aria-label="Play or pause" data-tv-down=".lecture-main .mode-switch button.on, .lecture-main button">
          <span>OK play / pause · ◀ ▶ 10 seconds · ▼ more</span>
        </button>
      )}
    </div>
  )
}

function ListenPanel({ course, lecture }: { course: Course; lecture: Lecture }) {
  const player = usePlayer()
  const clock = usePlayerClock()
  const isCurrent = player.current?.course.id === course.id && player.current?.lecture.n === lecture.n
  const time = isCurrent ? clock.time : 0
  const dur = (isCurrent && clock.duration) || lecture.seconds || 0
  return (
    <div className="audio-slot">
      <Cover course={course} src={ytThumb(lecture.yt, 'hq')} size="hero" />
      <div className="shade" style={{ position: 'absolute', inset: 0, background: 'linear-gradient(180deg, rgba(0,0,0,0.2), rgba(0,0,0,0.75))' }} />
      <div className="listen">
        <input
          className="scrub"
          type="range"
          min={0}
          max={Math.max(1, Math.floor(dur))}
          value={Math.floor(time)}
          onChange={(e) => player.seek(Number(e.target.value))}
          aria-label="Position"
        />
        <div className="times">
          <span>{fmtClock(time)}</span>
          <span>-{fmtClock(Math.max(0, dur - time))}</span>
        </div>
        <div className="ctrl">
          <button className="glass-btn" aria-label="Back 10 seconds" onClick={() => player.skip(-10)}>
            <Icon name="back10" size={22} />
          </button>
          <button className="play-big" style={{ width: 60, height: 60 }} aria-label={clock.playing && isCurrent ? 'Pause' : 'Play'} onClick={() => player.toggle()}>
            <Icon name={clock.playing && isCurrent ? 'pause' : 'play'} size={26} />
          </button>
          <button className="glass-btn" aria-label="Forward 10 seconds" onClick={() => player.skip(10)}>
            <Icon name="fwd10" size={22} />
          </button>
        </div>
      </div>
    </div>
  )
}

function TranscriptView({ course, lecture, isCurrent, onJump }: { course: Course; lecture: Lecture; isCurrent: boolean; onJump: (t: number) => void }) {
  const [t, setT] = useState<Transcript | null>(null)
  const [failed, setFailed] = useState(false)
  const clock = usePlayerClock()
  useEffect(() => {
    let live = true
    fetch(`/data/t/${course.id}/${lecture.n}.json`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => live && setT(d), () => live && setFailed(true))
    return () => {
      live = false
    }
  }, [course.id, lecture.n])
  const now = isCurrent ? clock.time : -1
  // The paragraph being spoken: by its own timestamp (MIT), else by section (Yale).
  const activeSection = useMemo(() => {
    if (!t || now < 0) return -1
    let k = -1
    t.sections.forEach((s, i) => {
      if (s.start <= now) k = i
    })
    return k
  }, [t, now])
  if (failed) return <div className="empty">The transcript couldn't be loaded. Check your connection.</div>
  if (!t) return <div className="empty">Loading transcript…</div>
  return (
    <div className="transcript">
      {t.sections.map((s, i) => (
        <section key={i}>
          {s.title && (
            <div className="chap">
              <button onClick={() => onJump(s.start)}>
                <span className="stamp">{fmtClock(s.start)}</span>
                <b style={{ color: i === activeSection ? 'var(--ink)' : undefined }}>{s.title}</b>
              </button>
            </div>
          )}
          {s.paras.map((p, j) => {
            const nextStart = s.paras[j + 1]?.start ?? t.sections[i + 1]?.start ?? Infinity
            const active = p.start != null && now >= p.start && now < nextStart
            return (
              <p key={j} className={p.start != null && now >= 0 && !active && now < p.start ? '' : ''} style={active ? { color: 'var(--ink)', fontWeight: 500 } : undefined}>
                {p.start != null && (
                  <button className="stamp" onClick={() => onJump(p.start!)}>
                    {fmtClock(p.start)}
                  </button>
                )}
                {p.text}
              </p>
            )
          })}
        </section>
      ))}
      <p className="muted small" style={{ marginTop: 24 }}>
        Transcript from {course.institution === 'Yale' ? 'Open Yale Courses' : 'MIT OpenCourseWare'}.
      </p>
    </div>
  )
}

function Notes({ noteKey, isCurrent, onJump }: { noteKey: string; isCurrent: boolean; onJump: (t: number) => void }) {
  const notes = useStore((s) => liveNotes(s, noteKey))
  const clock = usePlayerClock()
  const [text, setText] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const at = isCurrent ? clock.time : 0
  const save = () => {
    if (!text.trim()) return
    addNote(noteKey, at, text.trim())
    setText('')
  }
  return (
    <div className="notes">
      <div className="note-compose">
        <textarea
          rows={1}
          placeholder={`Add a note at ${fmtClock(at)}`}
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            e.target.style.height = 'auto'
            e.target.style.height = e.target.scrollHeight + 'px'
          }}
        />
        <button className="pill on" onClick={save} disabled={!text.trim()} style={{ opacity: text.trim() ? 1 : 0.4 }}>
          Save
        </button>
      </div>
      <p className="muted small" style={{ margin: '8px 2px 0' }}>
        Private to you. Tap a time to jump back to that moment.
      </p>
      {notes.map((n) => (
        <div className="note" key={n.id}>
          <button className="stamp" onClick={() => onJump(n.t)}>
            {fmtClock(n.t)}
          </button>
          {editing === n.id ? (
            <>
              <textarea className="note-edit" value={draft} onChange={(e) => setDraft(e.target.value)} style={{ width: '100%', marginTop: 6, border: '1px solid var(--line)', borderRadius: 8, padding: 10, minHeight: 80 }} />
              <div className="row-actions">
                <button onClick={() => (editNote(n.id, draft.trim() || n.text), setEditing(null))}>Save</button>
                <button onClick={() => setEditing(null)}>Cancel</button>
              </div>
            </>
          ) : (
            <>
              <p>{n.text}</p>
              <div className="row-actions">
                <button onClick={() => (setEditing(n.id), setDraft(n.text))}>Edit</button>
                <button onClick={() => confirm('Delete this note?') && deleteNote(n.id)}>Delete</button>
              </div>
            </>
          )}
        </div>
      ))}
    </div>
  )
}

/** TV only: the next few lectures, in the column under the playing video. */
function UpNext({ course, current }: { course: Course; current: number }) {
  const progress = useStore((s) => s.progress)
  const next = course.lectures.filter((l) => l.n > current).slice(0, 4)
  if (!next.length) return <aside className="up-next" />
  return (
    <aside className="up-next">
      <h2 className="eyebrow">Up next</h2>
      {next.map((l) => (
        <Link key={l.n} to={`/course/${course.id}/${l.n}`} replace className="result">
          <div className="thumb">
            <Cover course={course} src={ytThumb(l.yt)} plain />
          </div>
          <div>
            <b>
              {l.n}. {l.title}
            </b>
            <span className="meta">
              {progress[lectureKey(course.id, l.n)]?.done ? '✓ Watched · ' : ''}
              {fmtDuration(l.seconds)}
            </span>
          </div>
        </Link>
      ))}
    </aside>
  )
}

function OtherLectures({ course, current }: { course: Course; current: number }) {
  const progress = useStore((s) => s.progress)
  return (
    <div>
      {course.lectures.map((l) => (
        <Link key={l.n} to={`/course/${course.id}/${l.n}`} replace className="result" style={l.n === current ? { background: 'var(--wash)' } : undefined}>
          <div className="thumb">
            <Cover course={course} src={ytThumb(l.yt)} plain />
          </div>
          <div>
            <b>
              {l.n}. {l.title}
            </b>
            <span className="meta">
              {progress[lectureKey(course.id, l.n)]?.done ? '✓ Watched · ' : ''}
              {fmtDuration(l.seconds)}
            </span>
          </div>
        </Link>
      ))}
    </div>
  )
}
