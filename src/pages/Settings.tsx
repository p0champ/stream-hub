import { ServicePicker } from '../components/ServicePicker';
import { useSettings, watchlistStore, type Language } from '../lib/store';

export function Settings() {
  const [settings, update] = useSettings();
  return (
    <div className="page narrow">
      <h1 className="page-title">Settings</h1>

      <section className="settings-section">
        <h2>Your services</h2>
        <p className="muted small">Stream Hub only shows what these include in Germany.</p>
        <ServicePicker value={settings.services} onChange={(services) => services.length && update({ services })} />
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
            <button key={lang} className={settings.language === lang ? 'on' : ''} onClick={() => update({ language: lang })}>
              {label}
            </button>
          ))}
        </div>
      </section>

      <section className="settings-section">
        <h2>Watchlist</h2>
        <button
          className="btn danger"
          onClick={() => confirm('Remove everything from your watchlist?') && watchlistStore.set([])}
        >
          Clear watchlist
        </button>
      </section>

      <p className="attribution">
        Movie data and streaming availability from TMDB and JustWatch. This product uses the TMDB API but is not
        endorsed or certified by TMDB.
      </p>
    </div>
  );
}
