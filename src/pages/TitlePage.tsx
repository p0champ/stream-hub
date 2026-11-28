import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Row } from '../components/Row';
import { BifrostButton, EpisodePlay, RealmLink, Thumbs, WatchButton } from '../components/Actions';
import { Dropdown } from '../components/Dropdown';
import { bifrostTargets, type BifrostTarget } from '../lib/bifrost';
import { serviceById } from '../lib/services';
import { itemKey, markFinished, reportMissing, undoReport, useRecent, useReports, useSettings } from '../lib/store';
import { details, exactLinks, img, onMyServices, otherStreaming, season, type Detail, type MediaType } from '../lib/tmdb';
import { useAsync } from '../lib/useAsync';

function runtimeLabel(min: number | null) {
  if (!min) return null;
  if (min < 100) return `${min} min`;
  const m = min % 60;
  return m ? `${Math.floor(min / 60)}h ${m}m` : `${min / 60}h`;
}

const SHORT_GENRE: Record<string, string> = {
  'Science Fiction': 'Sci-Fi',
  'Sci-Fi & Fantasy': 'Sci-Fi',
  'Action & Adventure': 'Action',
  'War & Politics': 'War',
  Documentary: 'Docs',
  'TV Movie': 'TV film',
};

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

function Seasons({ d, target, card }: { d: Detail; target?: BifrostTarget; card: import('../lib/store').TitleRef }) {
  const [current, setCurrent] = useState(d.seasons[0]?.number ?? 1);
  const episodes = useAsync(() => season(d.id, current), [d.id, current]);
  if (!d.seasons.length) return null;
  return (
    <section className="seasons pad">
      <div className="row-head flush">
        <h2>Episodes</h2>
        {d.seasons.length > 1 && (
          <Dropdown
            label="Season"
            value={current}
            onChange={setCurrent}
            options={d.seasons.map((s) => ({ value: s.number, label: `${s.name} · ${s.episodes} episodes` }))}
          />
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
                  {target && <EpisodePlay target={target} title={card} episode={`episode ${e.number}, ${e.name}`} />}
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
  const recent = useRecent();
  const [trailerOpen, setTrailerOpen] = useState(false);
  const reports = useReports();
  const { data: d, error, loading } = useAsync(() => details(type, id), [type, id, settings.language, reports]);
  const links = useAsync(() => exactLinks(type, id), [type, id]).data ?? {};

  if (error) return <p className="error page">{error.message}</p>;
  if (loading && !d) return <div className="title-hero skeleton" />;
  if (!d) return null;

  const key = itemKey(type, id);
  const card = { key, id, type, title: d.title, poster: d.poster, year: d.year };
  const lastOpened = recent.find((r) => r.key === key);
  const targets = bifrostTargets(d.title, d.availability, settings.services, links, lastOpened?.service);
  const others = otherStreaming(d.availability, settings.services);
  const meta = [
    d.year,
    type === 'tv'
      ? d.seasons.length
        ? `${d.seasons.length} season${d.seasons.length > 1 ? 's' : ''}`
        : 'Series'
      : runtimeLabel(d.runtime),
    d.ageRating,
  ].filter(Boolean);
  const subMeta = [d.rating ? `★ ${d.rating.toFixed(1)}` : null, d.genres.slice(0, 2).map((g) => SHORT_GENRE[g] ?? g).join(', ')].filter(Boolean);

  const hiddenNotes = d.availability.hidden.map(({ service, why }) => {
    const name = serviceById(service).name;
    if (!settings.services.includes(service)) return null;
    if (why === 'reported')
      return (
        <p key={service} className="hint">
          You marked it as not on {name}, so Yggdrasil won’t show it there.{' '}
          <button className="text-btn inline" onClick={() => undoReport(key, service)}>
            Undo
          </button>
        </p>
      );
    if (why === 'not-in-catalog')
      return (
        <p key={service} className="hint">
          JustWatch lists {name}, but the full check of {name}’s German catalog didn’t find it, so it’s left out.
        </p>
      );
    return (
      <p key={service} className="hint">
        {name} removed it recently.
      </p>
    );
  });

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
          {subMeta.length > 0 && <p className="title-genres">{subMeta.join(' · ')}</p>}

          <section className="watch">
            {targets.length > 0 ? (
              <>
                <div className="watch-primary">
                  <BifrostButton target={targets[0]} title={card} label={lastOpened ? 'Resume' : 'Bifrost'} showService />
                  {(() => {
                    const leaves = d.availability.services[targets[0].service.id]?.expires;
                    const notes = [
                      !d.availability.confirmed.includes(targets[0].service.id) ? 'Not yet confirmed by the second check' : null,
                      !targets[0].exact ? `Opens ${targets[0].service.name}’s search for this title` : null,
                      leaves && leaves * 1000 > Date.now()
                        ? `Leaves ${targets[0].service.name} on ${new Date(leaves * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}`
                        : null,
                    ].filter(Boolean);
                    return notes.length ? <p className="hint">{notes.join(' · ')}</p> : null;
                  })()}
                  <div className="watch-secondary">
                    <WatchButton title={card} />
                    <Thumbs title={card} />
                  </div>
                </div>
                {targets.length > 1 && (
                  <div className="also-in">
                    <span className="muted small">Also streaming in</span>
                    {targets.slice(1).map((t) => (
                      <RealmLink key={t.service.id} target={t} title={card} />
                    ))}
                  </div>
                )}
              </>
            ) : (
              <>
                <h2>Not in your realms</h2>
                {hiddenNotes}
                <p className="muted">
                  {others.length
                    ? 'It’s streaming elsewhere in Germany:'
                    : d.availability.rentOrBuy.length
                      ? 'Only available to rent or buy in Germany.'
                      : 'Not available to stream in Germany right now.'}
                </p>
                {others.length > 0 && (
                  <div className="providers">
                    {others.slice(0, 6).map((p) => (
                      <span key={p.id} className="provider" title={p.name}>
                        {p.logo && <img src={img(p.logo, 'w92')!} alt="" />}
                        {p.name}
                      </span>
                    ))}
                  </div>
                )}
                <div className="watch-primary">
                  <WatchButton title={card} />
                  <Thumbs title={card} />
                </div>
              </>
            )}
            {targets.length > 0 && hiddenNotes}
            <div className="title-actions">
              {d.trailerKey && (
                <button className="text-btn" onClick={() => setTrailerOpen(true)}>
                  Watch trailer
                </button>
              )}
              {lastOpened && (
                <button className="text-btn" onClick={() => markFinished(key)} title={`Last opened in ${serviceById(lastOpened.service).name}`}>
                  Mark as finished
                </button>
              )}
              {targets.map((t) => (
                <button
                  key={t.service.id}
                  className="text-btn"
                  onClick={() => reportMissing(card, t.service.id)}
                  title={`Tell Yggdrasil it isn’t on ${t.service.name}: it disappears there on every device`}
                >
                  Not on {t.service.name}?
                </button>
              ))}
              {d.availability.link && (
                <a className="text-btn" href={d.availability.link} target="_blank" rel="noopener noreferrer">
                  All links (TMDB) ↗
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
          </dl>
        </div>
      </div>

      {type === 'tv' && <Seasons d={d} target={targets[0]} card={card} />}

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
        title="More like this in your realms"
        load={() => onMyServices(d.recommendations.slice(0, 20), settings.services)}
        deps={[type, id, settings.services.join(','), settings.language]}
      />

      <p className="attribution pad">
        Streaming data from JustWatch via TMDB, checked against Streaming Availability. This product uses the TMDB API but is not
        endorsed or certified by TMDB.
      </p>
      {trailerOpen && d.trailerKey && <TrailerModal videoKey={d.trailerKey} onClose={() => setTrailerOpen(false)} />}
    </article>
  );
}
