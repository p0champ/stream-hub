import { useState } from 'react'
import { courseArt, subjectOf, type Course } from '../lib/catalog'

/** A course's artwork: its picture in the subject's two colours (duotone), with a few colour blocks laid
 * over it, so every course looks like part of one designed collection whatever the source photo. */
export function Cover({
  course,
  src,
  title,
  size = 'card',
  blocks = false,
  plain = false,
}: {
  course: Course
  src?: string
  title?: boolean
  size?: 'card' | 'poster' | 'hero' | 'tile'
  blocks?: boolean
  /** A lecture frame in its own colours (course art is duotone). */
  plain?: boolean
}) {
  const s = subjectOf(course.subject)
  const [failed, setFailed] = useState(false)
  const img = !failed ? src || courseArt(course) : undefined
  const seed = hash(course.id)
  const style = { '--sh': s.sh, '--hl': s.hl, '--hl2': s.hl } as React.CSSProperties
  return (
    <div className={`cover ${plain && img ? 'plain' : ''}`} style={style}>
      {img && <img src={img} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} />}
      {!(plain && img) && <div className="tone" />}
      {blocks && !plain && <Blocks seed={seed} color={s.hl} size={size} />}
      {!plain && <div className="grain" />}
      {title && <div className="scrim" />}
      {title && (
        <div className="title" style={{ fontSize: size === 'poster' ? 21 : size === 'hero' ? 40 : 19 }}>
          <small>{course.professor.split(/,| & /)[0]}</small>
          {course.title}
        </div>
      )}
    </div>
  )
}

function Blocks({ seed, color, size }: { seed: number; color: string; size: string }) {
  // Two or three soft rectangles in the subject colour, placed by the course id so each course keeps its own.
  const r = rng(seed)
  const n = size === 'hero' ? 3 : 2
  const blocks = Array.from({ length: n }, (_, i) => {
    const w = 18 + r() * 26
    const h = 14 + r() * 30
    const right = i % 2 === 0
    return {
      top: (r() * 55).toFixed(1) + '%',
      [right ? 'right' : 'left']: (r() * 8).toFixed(1) + '%',
      width: w.toFixed(1) + '%',
      height: h.toFixed(1) + '%',
      opacity: 0.22 + r() * 0.25,
    }
  })
  return (
    <>
      {blocks.map((b, i) => (
        <div key={i} className="block" style={{ ...b, background: color, mixBlendMode: i % 2 ? 'screen' : 'multiply' }} />
      ))}
    </>
  )
}

function hash(s: string) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}
function rng(seed: number) {
  let a = seed || 1
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
