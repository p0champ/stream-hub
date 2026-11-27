import { ServicePicker } from '../components/ServicePicker';
import { useHalls, useSettings, useWatchlist, type Language } from '../lib/store';

export function Settings() {
  const [settings, update] = useSettings();
  const { halls, current, remove } = useHalls();
  const watch = useWatchlist();
  return (
    <div className="page narrow">
      <h1 className="page-title">Settings</h1>

      <section className="settings-section">
        <h2>Your realms</h2>
        <p className="muted small">The streaming services your household pays for. Yggdrasil only shows what they include in Germany.</p>
        <ServicePicker value={settings.services} onChange={(services) => services.length && update({ services })} />
      </section>

      <section className="settings-section">
        <h2>Halls</h2>
        <p className="muted small">Each Hall has its own Heimdall’s Watch, ratings and Odin’s Eye. Add new Halls from Switch Hall.</p>
        <ul className="hall-list">
          {halls.map((h) => (
            <li key={h.id}>
              <span className="hall-dot" style={{ background: h.color }} />
              {h.name}
              {h.id === current?.id ? <span className="muted small"> (current)</span> : null}
              {h.id !== current?.id && (
                <button className="text-btn danger" onClick={() => confirm(`Remove ${h.name}’s Hall and everything in it?`) && remove(h.id)}>
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className="settings-section">
        <h2>Titles and descriptions</h2>
        <div className="segmented">
          {(
            [
              ['en-US', 'English'],
              ['de-DE', 'Deutsch'],
            ] as [Language, string][]
          ).map(([lang, label]) => (
            <button key={lang} aria-pressed={settings.language === lang} className={settings.language === lang ? 'on' : ''} onClick={() => update({ language: lang })}>
              {label}
            </button>
          ))}
        </div>
      </section>

      <section className="settings-section">
        <h2>Heimdall’s Watch</h2>
        <button className="ghost-btn danger" onClick={() => confirm('Empty this Hall’s watch?') && watch.clear()}>
          Empty this Hall’s watch
        </button>
      </section>

      <p className="attribution">
        Film data and streaming availability from TMDB, JustWatch, Streaming Availability and Wikidata. This product uses the
        TMDB API but is not endorsed or certified by TMDB.
      </p>
    </div>
  );
}
