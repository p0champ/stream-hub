import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Row } from '../components/Row';
import { serviceById } from '../lib/services';
import { itemKey, markFinished, markOpened, useRecent, useSettings, useWatchlist } from '../lib/store';
import { details, exactLinks, img, myServicesFor, onMyServices, otherStreaming, season, type Detail, type MediaType } from '../lib/tmdb';
import { useAsync } from '../lib/useAsync';

function runtimeLabel(min: number | null) {
  if (!min) return null;
  const h = Math.floor(min / 60);
  return h ? `${h} h ${min % 60} min` : `${min} min`;
}

function TrailerModal({ videoKey, onClose }: { videoKey: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal" role="dialog" aria-label="Trailer" onClick={onClose}>
      <div className="modal-video" onClick={(e) => e.stopPropagation()}>
        <iframe
          src={`https://www.youtube-nocookie.com/embed/${videoKey}?autoplay=1&rel=0`}
          title="Trailer"
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
        />
      </div>
      <button className="modal-close" onClick={onClose} aria-label="Close trailer">
        ✕
      </button>
    </div>
  );
}

function Seasons({ d }: { d: Detail }) {
  const [current, setCurrent] = useState(d.seasons[0]?.number ?? 1);
  const episodes = useAsync(() => season(d.id, current), [d.id, current]);
  if (!d.seasons.length) return null;
  return (
    <section className="seasons pad">
      <div className="row-head flush">
        <h2>Episodes</h2>
        {d.seasons.length > 1 && (
          <select value={current} onChange={(e) => setCurrent(Number(e.target.value))} aria-label="Season">
            {d.seasons.map((s) => (
              <option key={s.number} value={s.number}>
                {s.name} ({s.episodes})
              </option>
            ))}
          </select>
        )}
      </div>
      {episodes.error && <p className="error">{episodes.error.message}</p>}
      <ol className="episodes">
        {episodes.loading && !episodes.data
          ? Array.from({ length: 4 }, (_, i) => <li key={i} className="episode skeleton" />)
          : episodes.data?.map((e) => (
              <li key={e.number} className="episode">
                <div className="episode-still">
                  {e.still ? <img src={img(e.still, 'w342')!} alt="" loading="lazy" /> : <span>{e.number}</span>}
                </div>
                <div className="episode-text">
                  <h3>
                    {e.number}. {e.name}
                  </h3>
                  <p className="card-meta">{[runtimeLabel(e.runtime), e.airDate.slice(0, 4)].filter(Boolean).join(' · ')}</p>
                  {e.overview && <p className="episode-overview">{e.overview}</p>}
                </div>
              </li>
            ))}
      </ol>
    </section>
  );
}

function Fact({ label, value }: { label: string; value: string | null | undefined }) {
  if (!value) return null;
  return (
    <div className="fact">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

export function TitlePage() {
  const params = useParams();
  const type: MediaType = params.type === 'tv' ? 'tv' : 'movie';
  const id = Number(params.id);
  const [settings] = useSettings();
  const watchlist = useWatchlist();
  const recent = useRecent();
  const [trailerOpen, setTrailerOpen] = useState(false);
  const { data: d, error, loading } = useAsync(() => details(type, id), [type, id, settings.language]);
  const links = useAsync(() => exactLinks(type, id), [type, id]).data ?? {};

  if (error) return <p className="error page">{error.message}</p>;
  if (loading && !d) return <div className="title-hero skeleton" />;
  if (!d) return null;

  const key = itemKey(type, id);
  const card = { key, id, type, title: d.title, poster: d.poster, year: d.year };
  const lastOpened = recent.find((r) => r.key === key);
  const mine = myServicesFor(d.availability, settings.services).sort((a, b) =>
    a.id === lastOpened?.service ? -1 : b.id === lastOpened?.service ? 1 : 0,
  );
  const others = otherStreaming(d.availability, settings.services);
  const saved = watchlist.has(key);
  const meta = [
    d.year,
    type === 'tv'
      ? d.seasons.length
        ? `${d.seasons.length} season${d.seasons.length > 1 ? 's' : ''}`
        : 'Series'
      : runtimeLabel(d.runtime),
    d.ageRating,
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
                <h2>{lastOpened ? 'Continue watching' : 'Watch on your services'}</h2>
                <div className="watch-buttons">
                  {mine.map((s) => {
                    const fromCatalog = d.availability.services[s.id];
                    const exact = fromCatalog?.play ?? fromCatalog?.link ?? links[s.id];
                    const resume = lastOpened?.service === s.id;
                    return (
                      <a
                        key={s.id}
                        className={`watch-btn${exact ? '' : ' search'}`}
                        style={{ background: s.color }}
                        href={exact ?? s.searchUrl(d.title)}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => markOpened(card, s.id)}
                      >
                        {exact ? `▶ ${resume ? 'Resume' : 'Play'} in ${s.name}` : `⌕ Find in ${s.name}`}
                      </a>
                    );
                  })}
                </div>
                {mine.map((s) => {
                  const expires = d.availability.services[s.id]?.expires;
                  return expires && expires * 1000 > Date.now() ? (
                    <p key={s.id} className="leaving">
                      Leaves {s.name} on{' '}
                      {new Date(expires * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}
                    </p>
                  ) : null;
                })}
                {mine.some((s) => !d.availability.services[s.id]?.link && !links[s.id]) && (
                  <p className="hint">“Find” opens the service’s search for this title. “Play” goes straight to it.</p>
                )}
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
              <button className={`btn${saved ? ' on' : ''}`} onClick={() => watchlist.toggle(card)}>
                {saved ? '✓ On watchlist' : '+ Watchlist'}
              </button>
              {d.trailerKey && (
                <button className="btn" onClick={() => setTrailerOpen(true)}>
                  Trailer
                </button>
              )}
              {lastOpened && (
                <button className="btn" onClick={() => markFinished(key)} title={`Last opened in ${serviceById(lastOpened.service).name}`}>
                  ✓ Finished
                </button>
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

          <dl className="facts">
            <Fact label={d.directorLabel} value={d.directors.join(', ')} />
            <Fact label="Written by" value={d.writers.join(', ')} />
            <Fact label="Starring" value={d.cast.slice(0, 4).map((c) => c.name).join(', ')} />
            <Fact label="Original title" value={d.originalTitle} />
            <Fact label="Age rating" value={d.ageRating} />
          </dl>
        </div>
      </div>

      {type === 'tv' && <Seasons d={d} />}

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

      <Row
        title="More like this on your services"
        load={() => onMyServices(d.recommendations.slice(0, 20), settings.services)}
        deps={[type, id, settings.services.join(','), settings.language]}
      />

      <p className="attribution pad">
        Streaming data from JustWatch via TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.
      </p>
      {trailerOpen && d.trailerKey && <TrailerModal videoKey={d.trailerKey} onClose={() => setTrailerOpen(false)} />}
    </article>
  );
}
