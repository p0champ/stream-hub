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
export function PosterCard({ t, services }: { t: CardTitle; services?: Service[] }) {
  const src = img(t.poster, 'w342');
  return (
    <Link to={`/title/${t.type}/${t.id}`} className="card">
      <div className="lift">
        <div className="poster">
          {src ? <img src={src} alt="" loading={LOADING} decoding="async" /> : <div className="poster-fallback">{t.title}</div>}
          {services && services.length > 0 && (
            <div className="card-badges" title={services.map((s) => s.name).join(', ')}>
              <span className="mini-badge" style={{ ['--dot' as string]: services[0].color }}>
                {services[0].name}
              </span>
              {services.length > 1 && <span className="mini-badge more">+{services.length - 1}</span>}
            </div>
          )}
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
    </Link>
  );
}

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
