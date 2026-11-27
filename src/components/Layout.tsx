import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';

const NAV = [
  { to: '/', label: 'Home', icon: '⌂' },
  { to: '/browse', label: 'Browse', icon: '▦' },
  { to: '/watchlist', label: 'Watchlist', icon: '♡' },
  { to: '/settings', label: 'Settings', icon: '⚙' },
];

function SearchBox() {
  const location = useLocation();
  const navigate = useNavigate();
  const onSearch = location.pathname === '/search';
  const urlQuery = onSearch ? (new URLSearchParams(location.search).get('q') ?? '') : '';
  const [value, setValue] = useState(urlQuery);

  useEffect(() => {
    if (!onSearch) setValue('');
  }, [onSearch]);

  return (
    <form
      className="search-box"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        navigate(`/search?q=${encodeURIComponent(value)}`, { replace: onSearch });
      }}
    >
      <span className="search-icon" aria-hidden>
        ⌕
      </span>
      <input
        type="search"
        placeholder="Search all your services"
        aria-label="Search all your services"
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          navigate(`/search?q=${encodeURIComponent(e.target.value)}`, { replace: onSearch });
        }}
      />
    </form>
  );
}

export function Layout({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  return (
    <div className="app">
      <header className="topbar">
        <NavLink to="/" className="logo">
          Stream<span>Hub</span>
        </NavLink>
        <nav className="top-nav">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === '/'}>
              {n.label}
            </NavLink>
          ))}
        </nav>
        <SearchBox />
      </header>
      <main>{children}</main>
      <nav className="bottom-nav">
        {NAV.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.to === '/'}>
            <span className="nav-icon" aria-hidden>
              {n.icon}
            </span>
            {n.label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
