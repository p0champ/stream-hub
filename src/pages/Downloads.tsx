import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Cover } from '../components/Cover'
import { Icon } from '../components/Icon'
import { fileSource, lectureKey, useCatalog, ytThumb } from '../lib/catalog'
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
  // Suggestions while nothing is downloaded: the next unwatched lecture of each course in progress (latest
  // first), then the ones after it, up to three, each with a download button.
  const nextUp = (() => {
    if (!cat) return []
    const byCourse = new Map<string, number>()
    for (const [k, p] of Object.entries(progress)) {
      const id = k.slice(0, k.lastIndexOf('/'))
      byCourse.set(id, Math.max(byCourse.get(id) || 0, p.at || 0))
    }
    const lists = [...byCourse.entries()]
      .sort((x, y) => y[1] - x[1])
      .map(([id]) => cat.courses.find((c) => c.id === id))
      .filter((c): c is NonNullable<typeof c> => !!c)
      .map((c) => c.lectures.filter((l) => fileSource(l) && !progress[lectureKey(c.id, l.n)]?.done).map((l) => ({ c, l })))
    const out: { c: (typeof lists)[0][0]['c']; l: (typeof lists)[0][0]['l'] }[] = []
    for (let round = 0; out.length < 3 && lists.some((x) => x[round]); round++) for (const x of lists) if (x[round] && out.length < 3) out.push(x[round])
    return out
  })()
  return (
    <main>
      <div className="page-head">
        <h1>Downloads</h1>
        {items.length > 0 && (
          <p className="muted" style={{ margin: '6px 0 0' }}>
            {`${items.length} lecture${items.length > 1 ? 's' : ''} on this device`}
            {space && space.quota > 0 && ` · ${fmtBytes(space.usage)} of ${fmtBytes(space.quota)} used`}
          </p>
        )}
      </div>
      {!items.length && (
        <div className="empty tall">
          <Icon name="cloud" size={48} />
          <div className="display" style={{ marginTop: 12 }}>Nothing downloaded yet</div>
          <p style={{ margin: '0 auto', maxWidth: 300 }}>Download a lecture to watch or listen without a connection. Nothing downloads unless you ask.</p>
          {nextUp.length > 0 && (
            <div className="next-up">
              <div className="muted small">Next for you</div>
              {nextUp.map(({ c, l }) => (
                <div className="next-item" key={lectureKey(c.id, l.n)}>
                  <Link to={`/course/${c.id}/${l.n}`}>
                    <b>{c.title}</b>
                    <span>
                      {l.n}. {l.title}
                    </span>
                  </Link>
                  <DownloadButton course={c} lecture={l} />
                </div>
              ))}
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
