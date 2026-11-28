import { Link } from 'react-router-dom';
import type { Service } from '../lib/services';
import { img, type MediaType } from '../lib/tmdb';

export interface CardTitle {
  id: number;
  type: MediaType;
  title: string;
  poster: string | null;
  year: string;
  note?: string;
}

/** A poster. On hover or keyboard focus it lifts forward with an aurora glow behind it. */
export function PosterCard({ t, services }: { t: CardTitle; services?: Service[] }) {
  const src = img(t.poster, 'w342');
  return (
    <Link to={`/title/${t.type}/${t.id}`} className="card">
      <div className="lift">
        <div className="aurora-glow" aria-hidden />
        <div className="bifrost-rim" aria-hidden />
        <div className="poster">
          {src ? <img src={src} alt="" loading="lazy" /> : <div className="poster-fallback">{t.title}</div>}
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
