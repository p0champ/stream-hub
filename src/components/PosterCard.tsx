import { memo } from 'react';
import { Link } from 'react-router-dom';
import type { Service } from '../lib/services';
import { img, type MediaType } from '../lib/tmdb';
import { isTv } from '../lib/tv';

// On the TV, posters load straight away: watching for them to scroll into view costs smoothness there.
const LOADING = isTv() ? 'eager' : 'lazy';

export interface CardTitle {
  id: number;
  type: MediaType;
  title: string;
  poster: string | null;
  year: string;
  note?: string;
}

/** A poster. On hover or focus it lifts forward with a soft aurora halo behind it (CSS: .lift::before). */
export const PosterCard = memo(function PosterCard({ t, services, svcLine = false }: { t: CardTitle; services?: Service[]; svcLine?: boolean }) {
  const src = img(t.poster, 'w342');
  return (
    // The card hands its poster and name to the title page, so the page shows them at once while it loads.
    <Link to={`/title/${t.type}/${t.id}`} state={{ preview: { title: t.title, poster: t.poster, year: t.year } }} className="card">
      <div className="lift">
        <div className="poster">
          {src ? <img src={src} alt="" loading={LOADING} decoding="async" /> : <div className="poster-fallback">{t.title}</div>}
        </div>
      </div>
      <div className="card-title">{t.title}</div>
      <div className="card-meta">
        {t.note ?? (
          <>
            {t.year || '—'}
            {t.type === 'tv' ? ' · Series' : ''}
          </>
        )}
      </div>
      {services && services.length > 0 ? (
        <div className="card-svc" title={services.map((s) => s.name).join(', ')}>
          <span className="svc-dot" style={{ background: services[0].color }} />
          {services[0].name}
          {services.length > 1 && <span> +{services.length - 1}</span>}
        </div>
      ) : (
        svcLine && <div className="card-svc" aria-hidden />
      )}
    </Link>
  );
});

export function SkeletonCard() {
  return (
    <div className="card" aria-hidden>
      <div className="lift">
        <div className="poster skeleton" />
      </div>
      <div className="card-title skeleton-line" />
    </div>
  );
}
