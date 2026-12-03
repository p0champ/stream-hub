import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { audioSource, courseArt, lectureKey, type Course, type Lecture } from '../lib/catalog'
import { getState, saveProgress, setMode } from '../lib/store'
import { localFileUrl } from '../lib/downloads'
import { pullWithin, pushSoon } from '../lib/sync'
import { Icon } from '../components/Icon'
import { Cover } from '../components/Cover'

type Engine = 'yt' | 'audio' | 'file'
type Current = { course: Course; lecture: Lecture; engine: Engine; src?: string }

type Api = {
  current: Current | null
  open: (course: Course, lecture: Lecture, opts?: { mode?: 'video' | 'audio'; start?: number; autoplay?: boolean }) => void
  play: () => void
  pause: () => void
  toggle: () => void
  seek: (t: number) => void
  skip: (d: number) => void
  close: () => void
  setSlot: (el: HTMLElement | null) => void
}

const Ctx = createContext<Api | null>(null)
export const usePlayer = () => useContext(Ctx)!

// ---- Playback clock, kept outside React state so only the widgets that show it re-render ----
type Clock = { time: number; duration: number; playing: boolean }
let clock: Clock = { time: 0, duration: 0, playing: false }
const clockListeners = new Set<() => void>()
function setClock(c: Partial<Clock>) {
  const next = { ...clock, ...c }
  if (next.time === clock.time && next.duration === clock.duration && next.playing === clock.playing) return
  const changed = next.playing !== clock.playing
  clock = next
  clockListeners.forEach((l) => l())
  // The TV app keeps the screen awake only while something plays.
  if (changed) (window as { DontTryTV?: { keepAwake(on: boolean): void } }).DontTryTV?.keepAwake(next.playing)
}
export function usePlayerClock(): Clock {
  return useSyncExternalStore(
    (l) => {
      clockListeners.add(l)
      return () => clockListeners.delete(l)
    },
    () => clock,
  )
}

// ---- YouTube IFrame API ----
declare global {
  interface Window {
    YT?: any
    onYouTubeIframeAPIReady?: () => void
  }
}
let ytReady: Promise<any> | null = null
function loadYT(): Promise<any> {
  if (window.YT?.Player) return Promise.resolve(window.YT)
  if (!ytReady) {
    ytReady = new Promise((resolve) => {
      const prev = window.onYouTubeIframeAPIReady
      window.onYouTubeIframeAPIReady = () => {
        prev?.()
        resolve(window.YT)
      }
      const s = document.createElement('script')
      s.src = 'https://www.youtube.com/iframe_api'
      document.head.appendChild(s)
    })
  }
  return ytReady
}

export function PlayerProvider({ children }: { children: React.ReactNode }) {
  const [current, setCurrent] = useState<Current | null>(null)
  const [slot, setSlotState] = useState<HTMLElement | null>(null)
  const ytHost = useRef<HTMLDivElement>(null)
  const yt = useRef<any>(null)
  const videoEl = useRef<HTMLVideoElement>(null)
  const audioEl = useRef<HTMLAudioElement>(null)
  // The element for the current engine: <audio> for listening (iOS keeps it playing with the screen locked),
  // <video> for downloaded or direct video files.
  const media = useMemo(
    () => ({
      get current(): HTMLMediaElement | null {
        return currentRef.current?.engine === 'audio' ? audioEl.current : videoEl.current
      },
    }),
    [],
  )
  const currentRef = useRef<Current | null>(null)
  currentRef.current = current
  const pendingStart = useRef(0)
  const wantPlay = useRef(false)

  const engineTime = useCallback((): [number, number] => {
    if (!current) return [0, 0]
    if (current.engine === 'yt') {
      const p = yt.current
      if (!p?.getCurrentTime) return [0, 0]
      return [p.getCurrentTime() || 0, p.getDuration() || 0]
    }
    const m = media.current
    return m ? [m.currentTime || 0, isFinite(m.duration) ? m.duration : 0] : [0, 0]
  }, [current])

  // Save position every few seconds and keep the clock ticking.
  useEffect(() => {
    if (!current) return
    const key = lectureKey(current.course.id, current.lecture.n)
    let last = 0
    const id = window.setInterval(() => {
      const [t, d] = engineTime()
      const playing =
        current.engine === 'yt' ? yt.current?.getPlayerState?.() === 1 : !!media.current && !media.current.paused
      if (clock.playing && !playing && t > 5) {
        // Paused: save the exact spot and send it, so another device resumes right here.
        saveProgress(key, t, d || current.lecture.seconds || 0)
        pushSoon()
      }
      setClock({ time: t, duration: d || current.lecture.seconds || 0, playing })
      if (playing && t > 5 && Date.now() - last > 4000) {
        last = Date.now()
        saveProgress(key, t, d || current.lecture.seconds || 0)
      }
    }, 500)
    const save = () => {
      const [t, d] = engineTime()
      if (t > 5) saveProgress(key, t, d || current.lecture.seconds || 0)
    }
    window.addEventListener('pagehide', save)
    document.addEventListener('visibilitychange', save)
    return () => {
      save()
      clearInterval(id)
      window.removeEventListener('pagehide', save)
      document.removeEventListener('visibilitychange', save)
    }
  }, [current, engineTime])

  // Start the chosen engine whenever the lecture changes.
  useEffect(() => {
    if (!current) return
    const start = pendingStart.current
    if (current.engine === 'yt') {
      audioEl.current?.pause()
      videoEl.current?.pause()
      let cancelled = false
      loadYT().then((YT) => {
        if (cancelled || !ytHost.current) return
        const vars = { playsinline: 1, rel: 0, modestbranding: 1, iv_load_policy: 3, start: Math.floor(start) }
        if (yt.current?.loadVideoById) {
          if (wantPlay.current) yt.current.loadVideoById({ videoId: current.lecture.yt, startSeconds: start })
          else yt.current.cueVideoById({ videoId: current.lecture.yt, startSeconds: start })
        } else {
          const el = document.createElement('div')
          ytHost.current.replaceChildren(el)
          yt.current = new YT.Player(el, {
            videoId: current.lecture.yt,
            playerVars: { ...vars, autoplay: wantPlay.current ? 1 : 0 },
            events: {
              onReady: (e: any) => {
                if (wantPlay.current) e.target.playVideo()
              },
            },
          })
        }
      })
      return () => {
        cancelled = true
      }
    }
    // audio or file
    if (yt.current?.pauseVideo) yt.current.pauseVideo()
    ;(current.engine === 'audio' ? videoEl : audioEl).current?.pause()
    const m = media.current
    if (!m || !current.src) return
    if (m.src !== current.src) {
      m.src = current.src
      m.load()
    }
    const onMeta = () => {
      if (start && Math.abs(m.currentTime - start) > 2) m.currentTime = start
    }
    m.addEventListener('loadedmetadata', onMeta, { once: true })
    if (wantPlay.current) m.play().catch(() => {})
    // Lock-screen controls and artwork.
    if ('mediaSession' in navigator) {
      const art = courseArt(current.course)
      navigator.mediaSession.metadata = new MediaMetadata({
        title: current.lecture.title,
        artist: current.course.professor,
        album: current.course.title,
        artwork: art ? [{ src: art, sizes: '640x360' }] : [],
      })
      navigator.mediaSession.setActionHandler('play', () => m.play())
      navigator.mediaSession.setActionHandler('pause', () => m.pause())
      navigator.mediaSession.setActionHandler('seekbackward', () => (m.currentTime -= 10))
      navigator.mediaSession.setActionHandler('seekforward', () => (m.currentTime += 10))
    }
    return () => m.removeEventListener('loadedmetadata', onMeta)
  }, [current])

  const open: Api['open'] = useCallback(async (course, lecture, opts = {}) => {
    const key = lectureKey(course.id, lecture.n)
    if (opts.start == null) await pullWithin(1500) // the latest position from your other devices
    const prog = getState().progress[key]
    let start = opts.start ?? (prog && !prog.done && prog.pos < prog.dur - 20 ? prog.pos : 0)
    const mode = opts.mode || getState().mode
    const local = await localFileUrl(key)
    let engine: Engine
    let src: string | undefined
    if (mode === 'audio' && (local || audioSource(lecture))) {
      engine = 'audio'
      src = local?.url || audioSource(lecture)
    } else if (local?.kind === 'video') {
      engine = 'file'
      src = local.url
    } else if (lecture.yt && navigator.onLine !== false) {
      engine = 'yt'
    } else if (local) {
      engine = 'audio'
      src = local.url
    } else if (lecture.video) {
      engine = 'file'
      src = lecture.video
    } else {
      engine = 'audio'
      src = lecture.audio
    }
    pendingStart.current = start
    wantPlay.current = opts.autoplay !== false
    setClock({ time: start, duration: lecture.seconds || 0, playing: false })
    setCurrent((cur) => {
      if (cur && cur.course.id === course.id && cur.lecture.n === lecture.n && cur.engine === engine) {
        if (opts.start != null) {
          // Same lecture: just jump.
          if (engine === 'yt') yt.current?.seekTo?.(start, true)
          else if (media.current) media.current.currentTime = start
        }
        return cur
      }
      return { course, lecture, engine, src }
    })
  }, [])

  const api: Api = useMemo(
    () => ({
      current,
      open,
      play: () => {
        if (!current) return
        if (current.engine === 'yt') yt.current?.playVideo?.()
        else media.current?.play().catch(() => {})
      },
      pause: () => {
        if (!current) return
        if (current.engine === 'yt') yt.current?.pauseVideo?.()
        else media.current?.pause()
      },
      toggle: () => {
        if (!current) return
        if (current.engine === 'yt') {
          const p = yt.current
          if (p?.getPlayerState?.() === 1) p.pauseVideo()
          else p?.playVideo?.()
        } else {
          const m = media.current
          if (!m) return
          if (m.paused) m.play().catch(() => {})
          else m.pause()
        }
      },
      seek: (t: number) => {
        if (!current) return
        if (current.engine === 'yt') {
          yt.current?.seekTo?.(t, true)
          yt.current?.playVideo?.()
        } else if (media.current) {
          media.current.currentTime = t
          media.current.play().catch(() => {})
        }
        setClock({ time: t })
      },
      skip: (d: number) => {
        const [t] = engineTime()
        api.seek(Math.max(0, t + d))
      },
      close: () => {
        const [t, d] = engineTime()
        if (current && t > 5) saveProgress(lectureKey(current.course.id, current.lecture.n), t, d)
        pushSoon()
        yt.current?.stopVideo?.()
        audioEl.current?.pause()
        videoEl.current?.pause()
        setCurrent(null)
        setClock({ time: 0, duration: 0, playing: false })
      },
      setSlot: (el) => setSlotState(el),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [current, open, engineTime],
  )
  // The remote's media keys (play/pause, rewind, fast-forward), passed in by the TV app.
  useEffect(() => {
    ;(window as { __dtMedia?: (a: string) => void }).__dtMedia = (a) => {
      if (a === 'toggle') api.toggle()
      else if (a === 'play') api.play()
      else if (a === 'pause') api.pause()
      else if (a === 'back') api.skip(-10)
      else if (a === 'forward') api.skip(10)
    }
  }, [api])

  return (
    <Ctx.Provider value={api}>
      {children}
      <Host current={current} slot={slot} ytHost={ytHost} videoEl={videoEl} api={api} />
      <audio ref={audioEl} preload="metadata" />
    </Ctx.Provider>
  )
}

/** The one video surface. It follows the lecture page's slot while that is on screen, and floats as a
 * mini player everywhere else, so playback never restarts when you scroll or move around the app. */
function Host({
  current,
  slot,
  ytHost,
  videoEl,
  api,
}: {
  current: Current | null
  slot: HTMLElement | null
  ytHost: React.RefObject<HTMLDivElement>
  videoEl: React.RefObject<HTMLVideoElement>
  api: Api
}) {
  const box = useRef<HTMLDivElement>(null)
  const [layout, setLayout] = useState<'inline' | 'mini' | 'hidden'>('hidden')
  const nav = useNavigate()
  const loc = useLocation()
  const clockNow = usePlayerClock()
  const visual = current && current.engine !== 'audio'
  const lifted = /^\/(course\/[^/]+\/\d+|quiz)/.test(loc.pathname)

  useEffect(() => {
    if (!visual) {
      setLayout('hidden')
      return
    }
    let raf = 0
    const tick = () => {
      const el = box.current
      if (el) {
        const r = slot?.isConnected ? slot.getBoundingClientRect() : null
        const onScreen = r && r.bottom > 80 && r.width > 0
        if (onScreen && r) {
          el.style.top = r.top + 'px'
          el.style.left = r.left + 'px'
          el.style.width = r.width + 'px'
          el.style.height = r.height + 'px'
          setLayout('inline')
        } else {
          el.style.top = el.style.left = el.style.width = el.style.height = ''
          setLayout('mini')
        }
      }
      raf = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(raf)
  }, [slot, visual])

  const pct = clockNow.duration ? (clockNow.time / clockNow.duration) * 100 : 0
  const onLecturePage = current && loc.pathname === `/course/${current.course.id}/${current.lecture.n}`

  return (
    <>
      <div ref={box} className={`player-host ${visual ? layout : 'hidden'} ${lifted ? 'lifted' : ''}`}>
        <div ref={ytHost} style={{ width: '100%', height: '100%', display: current?.engine === 'yt' ? 'block' : 'none' }} />
        <video
          ref={videoEl}
          playsInline
          preload="metadata"
          style={{ display: current?.engine === 'file' ? 'block' : 'none' }}
          controls={layout === 'inline'}
        />
        {current && layout === 'mini' && (
          <div className="mini-ui" onClick={() => nav(`/course/${current.course.id}/${current.lecture.n}`)}>
            <button className="glass-btn x" aria-label="Close player" onClick={(e) => (e.stopPropagation(), api.close())}>
              <Icon name="x" size={18} />
            </button>
            <div className="ctrl">
              <button className="glass-btn" aria-label="Back 10 seconds" onClick={(e) => (e.stopPropagation(), api.skip(-10))}>
                <Icon name="back10" size={20} />
              </button>
              <button className="play-big" aria-label={clockNow.playing ? 'Pause' : 'Play'} onClick={(e) => (e.stopPropagation(), api.toggle())}>
                <Icon name={clockNow.playing ? 'pause' : 'play'} size={22} />
              </button>
              <button className="glass-btn" aria-label="Forward 10 seconds" onClick={(e) => (e.stopPropagation(), api.skip(10))}>
                <Icon name="fwd10" size={20} />
              </button>
            </div>
            <div className="bar">
              <i style={{ width: pct + '%' }} />
            </div>
          </div>
        )}
      </div>
      {current && current.engine === 'audio' && !onLecturePage && (
        <div
          className="audio-bar"
          style={lifted ? { bottom: 'calc(var(--safe-b) + 14px)' } : undefined}
          onClick={() => nav(`/course/${current.course.id}/${current.lecture.n}`)}
        >
          <div className="thumb">
            <Cover course={current.course} />
          </div>
          <div className="txt">
            <b>{current.lecture.title}</b>
            <span>{current.course.title}</span>
          </div>
          <button className="icon-btn" style={{ color: '#fff' }} aria-label="Pause or play" onClick={(e) => (e.stopPropagation(), api.toggle())}>
            <Icon name={clockNow.playing ? 'pause' : 'play'} size={22} />
          </button>
          <button className="icon-btn" style={{ color: '#fff' }} aria-label="Close" onClick={(e) => (e.stopPropagation(), api.close())}>
            <Icon name="x" size={18} />
          </button>
          <div className="bar">
            <i style={{ width: pct + '%' }} />
          </div>
        </div>
      )}
    </>
  )
}

export function preferMode(mode: 'video' | 'audio') {
  setMode(mode)
}
