import { useEffect, useRef } from 'react'
import { NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { isTV, startTV } from './lib/tv'
import { Icon } from './components/Icon'
import { Crest } from './components/Crest'
import { PlayerProvider } from './player/Player'
import { useStore } from './lib/store'
import { useCatalog } from './lib/catalog'
import Home from './pages/Home'
import Search from './pages/Search'
import Subjects, { SubjectPage } from './pages/Subjects'
import CoursePage from './pages/Course'
import LecturePage from './pages/Lecture'
import Profile from './pages/Profile'
import Downloads from './pages/Downloads'
import QuizPage from './pages/Quiz'
import Welcome from './pages/Welcome'

export default function App() {
  const entered = useStore((s) => s.entered)
  const loc = useLocation()
  const nav = useNavigate()
  const depth = useRef(0)
  useCatalog() // start loading straight away

  // The remote's Back: step back inside the app; only from Home does the TV app close.
  const backRef = useRef<() => boolean>(() => false)
  backRef.current = () => {
    if (loc.pathname === '/' && !loc.search) return false
    if (depth.current > 0) nav(-1)
    else nav('/', { replace: true })
    return true
  }
  useEffect(() => startTV(() => backRef.current()), [])
  useEffect(() => {
    depth.current = (window.history.state?.idx as number) ?? 0
  }, [loc])
  const fullScreen = /^\/(course\/[^/]+\/\d+|quiz\/)/.test(loc.pathname)

  useEffect(() => {
    // New page, top of the page (lecture pages keep their own position for the player).
    if (!loc.state || !(loc.state as any).keepScroll) window.scrollTo(0, 0)
  }, [loc.pathname])

  return (
    <PlayerProvider>
      <div className={`app ${fullScreen ? 'no-tabs' : ''} ${isTV ? 'is-tv' : ''}`}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/search" element={<Search />} />
          <Route path="/subjects" element={<Subjects />} />
          <Route path="/subjects/:slug" element={<SubjectPage />} />
          <Route path="/course/:id" element={<CoursePage />} />
          <Route path="/course/:id/:n" element={<LecturePage />} />
          <Route path="/quiz/:id/:quiz" element={<QuizPage />} />
          <Route path="/downloads" element={<Downloads />} />
          <Route path="/profile" element={<Profile />} />
          <Route path="*" element={<Home />} />
        </Routes>
      </div>
      {!fullScreen && (
        <nav className="tabbar" aria-label="Main">
          {isTV && (
            <div className="tv-brand" aria-hidden="true">
              <Crest size={26} motto={false} />
              DON'T TRY
            </div>
          )}
          <NavLink to="/" end>
            <Icon name="home" />
            Home
          </NavLink>
          <NavLink to="/subjects">
            <Icon name="library" />
            Subjects
          </NavLink>
          <NavLink to="/search">
            <Icon name="search" />
            Search
          </NavLink>
          <NavLink to="/downloads">
            <Icon name="download" />
            Downloads
          </NavLink>
          <NavLink to="/profile">
            <Icon name="user" />
            Profile
          </NavLink>
        </nav>
      )}
      {!entered && <Welcome />}
    </PlayerProvider>
  )
}
