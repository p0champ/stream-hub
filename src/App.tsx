import { useEffect } from 'react'
import { NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { Icon } from './components/Icon'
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
  useCatalog() // start loading straight away
  const fullScreen = /^\/(course\/[^/]+\/\d+|quiz\/)/.test(loc.pathname)

  useEffect(() => {
    // New page, top of the page (lecture pages keep their own position for the player).
    if (!loc.state || !(loc.state as any).keepScroll) window.scrollTo(0, 0)
  }, [loc.pathname])

  return (
    <PlayerProvider>
      <div className={`app ${fullScreen ? 'no-tabs' : ''}`}>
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
