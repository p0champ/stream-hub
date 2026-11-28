import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useInstall } from '../lib/install';
import { useHalls } from '../lib/store';
import { isTv } from '../lib/tv';
import { TREE_VARIANT } from '../lib/treeChoice';
import { HallAvatar } from './HallAvatar';
import { BackIcon, HomeIcon, RealmsIcon, SearchIcon, WatchIcon } from './Icons';
import { OdinsEye } from './OdinsEye';
import { TreeIcon, WorldTree } from './WorldTree';

const TV = isTv();

const NAV = [
  { to: '/', label: 'Home', short: 'Home' },
  { to: '/watch', label: 'Heimdall’s Watch', short: 'Heimdall' },
  { to: '/realms', label: 'Realms', short: 'Realms' },
];

function HallMenu({ onChangeHall }: { onChangeHall: () => void }) {
  const { current } = useHalls();
  const { canInstall, install } = useInstall();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  if (!current) return null;
  return (
    <div className="hall-menu" ref={box}>
      <button className="hall-avatar-btn" aria-label={`Hall: ${current.name}. Open Hall menu`} aria-expanded={open} onClick={() => setOpen(!open)}>
        <HallAvatar hall={current} className="hall-avatar" />
      </button>
      {open && (
        <div className="hall-popover" role="menu">
          <p className="hall-popover-name">{current.name}’s Hall</p>
          <button
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onChangeHall();
            }}
          >
            Switch Hall
          </button>
          <Link role="menuitem" to="/settings" onClick={() => setOpen(false)}>
            Settings
          </Link>
          {canInstall && (
            <button
              role="menuitem"
              onClick={() => {
                setOpen(false);
                install();
              }}
            >
              Install Yggdrasil app
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function Layout({ children, onChangeHall, entering }: { children: ReactNode; onChangeHall: () => void; entering?: boolean }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  const goBack = () => (window.history.length > 1 ? navigate(-1) : navigate('/'));

  return (
    <div className={`app${entering ? ' entering' : ''}`}>
      <WorldTree variant={TREE_VARIANT} dim={pathname !== '/'} />
      <header className="topbar">
        {(pathname.startsWith('/title/') || pathname === '/settings') && (
          <button className="back-btn" onClick={goBack} aria-label="Back">
            <BackIcon />
          </button>
        )}
        <Link to="/" className="logo" aria-label="Yggdrasil home" tabIndex={TV ? -1 : undefined}>
          <TreeIcon variant={TREE_VARIANT} size={22} />
          <span className="wordmark">Yggdrasil</span>
        </Link>
        <nav className="top-nav" aria-label="Main">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === '/'}>
              {n.label}
            </NavLink>
          ))}
        </nav>
        <div className="top-actions">
          <span className="odin-top">
            <OdinsEye />
          </span>
          <Link to="/search" className="round-btn search-btn" aria-label="Search">
            <SearchIcon />
          </Link>
          <HallMenu onChangeHall={onChangeHall} />
        </div>
      </header>
      <main>{children}</main>
      <nav className="bottom-nav" aria-label="Main">
        <NavLink to="/" end>
          <HomeIcon />
          Home
        </NavLink>
        <NavLink to="/watch">
          <WatchIcon />
          Heimdall
        </NavLink>
        <OdinsEye placement="nav" />
        <NavLink to="/realms">
          <RealmsIcon />
          Realms
        </NavLink>
        <NavLink to="/search">
          <SearchIcon />
          Search
        </NavLink>
      </nav>
    </div>
  );
}
