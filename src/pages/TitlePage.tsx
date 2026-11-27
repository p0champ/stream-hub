import { useParams } from 'react-router-dom';
import { img, details, myServicesFor, otherStreaming, type MediaType } from '../lib/tmdb';
import { itemKey, useSettings, useWatchlist } from '../lib/store';
import { useAsync } from '../lib/useAsync';

function runtimeLabel(min: number | null) {
  if (!min) return null;
  const h = Math.floor(min / 60);
  return h ? `${h} h ${min % 60} min` : `${min} min`;
}

export function TitlePage() {
  const params = useParams();
  const type: MediaType = params.type === 'tv' ? 'tv' : 'movie';
  const id = Number(params.id);
  const [settings] = useSettings();
  const watchlist = useWatchlist();
  const { data: d, error, loading } = useAsync(() => details(type, id), [type, id, settings.language]);

  if (error) return <p className="error page">{error.message}</p>;
  if (loading && !d) return <div className="title-hero skeleton" />;
  if (!d) return null;

  const mine = myServicesFor(d.availability, settings.services);
  const others = otherStreaming(d.availability, settings.services);
  const key = itemKey(type, id);
  const saved = watchlist.has(key);
  const meta = [
    d.year,
    type === 'tv' ? (d.seasons ? `${d.seasons} season${d.seasons > 1 ? 's' : ''}` : 'Series') : runtimeLabel(d.runtime),
    d.rating ? `★ ${d.rating.toFixed(1)}` : null,
  ].filter(Boolean);

  return (
    <article className="title-page">
      <div className="title-hero" style={d.backdrop ? { backgroundImage: `url(${img(d.backdrop, 'w1280')})` } : undefined} />
      <div className="title-body">
        <div className="title-poster">
          {d.poster ? <img src={img(d.poster, 'w342')!} alt="" /> : <div className="poster-fallback">{d.title}</div>}
        </div>
        <div className="title-info">
          <h1>{d.title}</h1>
          <p className="title-meta">{meta.join(' · ')}</p>
          {d.genres.length > 0 && <p className="title-genres">{d.genres.join(', ')}</p>}

          <section className="watch">
            {mine.length > 0 ? (
              <>
                <h2>Watch on your services</h2>
                <div className="watch-buttons">
                  {mine.map((s) => (
                    <a
                      key={s.id}
                      className="watch-btn"
                      style={{ background: s.color }}
                      href={s.searchUrl(d.title)}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      ▶ Open in {s.name}
                    </a>
                  ))}
                </div>
                <p className="hint">Opens {mine.length > 1 ? 'that service’s' : `${mine[0].name}’s`} search for this title.</p>
              </>
            ) : (
              <>
                <h2>Not on your services</h2>
                <p className="muted">
                  {others.length
                    ? 'It’s streaming somewhere else in Germany:'
                    : d.availability.rentOrBuy.length
                      ? 'Only available to rent or buy in Germany.'
                      : 'Not available to stream in Germany right now.'}
                </p>
              </>
            )}
            {others.length > 0 && (
              <div className="providers">
                {mine.length > 0 && <span className="muted small">Also on </span>}
                {others.slice(0, 8).map((p) => (
                  <span key={p.id} className="provider" title={p.name}>
                    {p.logo && <img src={img(p.logo, 'w92')!} alt="" />}
                    {p.name}
                  </span>
                ))}
              </div>
            )}
            <div className="title-actions">
              <button
                className={`btn${saved ? ' on' : ''}`}
                onClick={() => watchlist.toggle({ key, id, type, title: d.title, poster: d.poster, year: d.year })}
              >
                {saved ? '✓ On watchlist' : '+ Watchlist'}
              </button>
              {d.trailer && (
                <a className="btn" href={d.trailer} target="_blank" rel="noopener noreferrer">
                  Trailer
                </a>
              )}
              {d.availability.link && (
                <a className="btn ghost" href={d.availability.link} target="_blank" rel="noopener noreferrer">
                  Direct links (TMDB) ↗
                </a>
              )}
            </div>
          </section>

          {d.tagline && <p className="tagline">“{d.tagline}”</p>}
          {d.overview && <p className="overview">{d.overview}</p>}
        </div>
      </div>

      {d.cast.length > 0 && (
        <section className="row">
          <div className="row-head">
            <h2>Cast</h2>
          </div>
          <div className="row-scroll cast">
            {d.cast.map((c) => (
              <div key={c.name + c.character} className="person">
                <div className="person-photo">{c.photo && <img src={img(c.photo, 'w185')!} alt="" loading="lazy" />}</div>
                <div className="card-title">{c.name}</div>
                <div className="card-meta">{c.character}</div>
              </div>
            ))}
          </div>
        </section>
      )}
      <p className="attribution pad">
        Streaming data from JustWatch via TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.
      </p>
    </article>
  );
}
