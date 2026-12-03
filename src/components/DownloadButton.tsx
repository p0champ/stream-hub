import { useEffect, useState } from 'react'
import { Icon } from './Icon'
import { fileSource, lectureKey, type Course, type Lecture } from '../lib/catalog'
import { cancelDownload, download, jobProgress, onJobs, removeDownload } from '../lib/downloads'
import { useStore } from '../lib/store'
import { isTV } from '../lib/tv'

export function useJob(key: string) {
  const [p, set] = useState(jobProgress(key))
  useEffect(() => onJobs(() => set(jobProgress(key))), [key])
  return p
}

/** Tap to keep a lecture on this device. MIT lectures download as video; Yale lectures as audio (their
 * videos live on YouTube, which needs the PC helper). */
export function DownloadButton({ course, lecture, label }: { course: Course; lecture: Lecture; label?: boolean }) {
  const key = lectureKey(course.id, lecture.n)
  const have = useStore((s) => s.downloads[key])
  const job = useJob(key)
  const [error, setError] = useState(false)
  const src = fileSource(lecture)
  if (isTV) return null // nothing to download on a TV
  // No file to download: keep the column so rows line up.
  if (!src) return label ? null : <span className="icon-btn" aria-hidden="true" />
  const kind = lecture.video ? 'video' : 'audio'
  const run = async () => {
    setError(false)
    try {
      await download(key, src, kind)
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError(true)
    }
  }
  const onClick = (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (job !== undefined) cancelDownload(key)
    else if (have) {
      if (confirm(`Remove “${lecture.title}” from this device?`)) removeDownload(key)
    } else run()
  }
  const text = job !== undefined ? `${Math.round(job * 100)}%` : have ? 'Downloaded' : error ? 'Try again' : 'Download'
  return (
    <button
      className={label ? `pill ${have ? 'on' : ''}` : `icon-btn ${have ? 'on' : ''}`}
      onClick={onClick}
      aria-label={have ? 'Remove download' : job !== undefined ? 'Cancel download' : 'Download'}
      title={text}
    >
      {job !== undefined ? <Ring p={job} /> : have ? <Icon name={label ? 'check' : 'download'} size={label ? 16 : 20} stroke={2.2} /> : <Icon name="cloud" size={label ? 17 : 24} />}
      {label && <span>{text}</span>}
    </button>
  )
}

function Ring({ p }: { p: number }) {
  const r = 9
  const c = 2 * Math.PI * r
  return (
    <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
      <circle cx="11" cy="11" r={r} fill="none" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2" />
      <circle cx="11" cy="11" r={r} fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray={c} strokeDashoffset={c * (1 - p)} transform="rotate(-90 11 11)" strokeLinecap="round" />
      <rect x="8" y="8" width="6" height="6" rx="1" fill="currentColor" />
    </svg>
  )
}
