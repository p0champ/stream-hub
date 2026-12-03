import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Cover } from '../components/Cover'
import { Icon } from '../components/Icon'
import { lectureKey, useCatalog, ytThumb } from '../lib/catalog'
import { DownloadButton } from '../components/DownloadButton'
import { fmtBytes, removeDownload } from '../lib/downloads'
import { useStore } from '../lib/store'

export default function Downloads() {
  const cat = useCatalog()
  const downloads = useStore((s) => s.downloads)
  const [space, setSpace] = useState<{ usage: number; quota: number } | null>(null)
  useEffect(() => {
    navigator.storage?.estimate?.().then((e) => setSpace({ usage: e.usage || 0, quota: e.quota || 0 }))
  }, [downloads])
  const items = Object.values(downloads).sort((a, b) => b.at - a.at)
  // The lecture he'd most likely want offline next: the one he's in the middle of, or the one after it.
  const progress = useStore((s) => s.progress)
  const nextUp = (() => {
    if (!cat) return null
    const last = Object.entries(progress).sort((a, b) => b[1].at - a[1].at)[0]
    if (!last) return null
    const id = last[0].slice(0, last[0].lastIndexOf('/'))
    const c = cat.courses.find((x) => x.id === id)
    if (!c) return null
    const i = c.lectures.findIndex((l) => lectureKey(c.id, l.n) === last[0])
    const l = last[1].done ? c.lectures[i + 1] : c.lectures[i]
    return l ? { c, l } : null
  })()
  return (
    <main>
      <div className="page-head">
        <h1>Downloads</h1>
        <p className="muted" style={{ margin: '6px 0 0' }}>
          {items.length ? `${items.length} lecture${items.length > 1 ? 's' : ''} on this device` : 'Lectures you download play without a connection.'}
          {space && space.quota > 0 && items.length > 0 && ` · ${fmtBytes(space.usage)} of ${fmtBytes(space.quota)} used`}
        </p>
      </div>
      {!items.length && (
        <div className="empty tall">
          <Icon name="cloud" size={48} />
          <div className="display" style={{ marginTop: 12 }}>Nothing downloaded yet</div>
          <p style={{ margin: '0 auto', maxWidth: 300 }}>Download a lecture to watch or listen without a connection. Nothing downloads unless you ask.</p>
          {nextUp && (
            <div className="next-up">
              <div className="muted small">Next for you</div>
              <Link to={`/course/${nextUp.c.id}/${nextUp.l.n}`}>
                <b>{nextUp.c.title}</b>
                <span>
                  {nextUp.l.n}. {nextUp.l.title}
                </span>
              </Link>
              <DownloadButton course={nextUp.c} lecture={nextUp.l} label />
            </div>
          )}
        </div>
      )}
      {cat &&
        items.map((d) => {
          const [id, num] = [d.key.slice(0, d.key.lastIndexOf('/')), Number(d.key.slice(d.key.lastIndexOf('/') + 1))]
          const c = cat.courses.find((x) => x.id === id)
          const l = c?.lectures.find((x) => x.n === num)
          if (!c || !l) return null
          return (
            <div key={d.key} className="result" style={{ gridTemplateColumns: '96px 1fr 36px' }}>
              <Link to={`/course/${id}/${num}`} className="thumb">
                <Cover course={c} src={ytThumb(l.yt)} plain />
              </Link>
              <Link to={`/course/${id}/${num}`}>
                <b>
                  {num}. {l.title}
                </b>
                <span className="meta">
                  {c.title} · {d.kind === 'audio' ? 'Audio' : 'Video'} · {fmtBytes(d.bytes)}
                </span>
              </Link>
              <button className="icon-btn" aria-label="Remove download" onClick={() => confirm(`Remove “${l.title}” from this device?`) && removeDownload(d.key)}>
                <Icon name="trash" size={20} />
              </button>
            </div>
          )
        })}
    </main>
  )
}
