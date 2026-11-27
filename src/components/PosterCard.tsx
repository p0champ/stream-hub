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

export function PosterCard({ t, services }: { t: CardTitle; services?: Service[] }) {
  const src = img(t.poster, 'w342');
  return (
    <Link to={`/title/${t.type}/${t.id}`} className="card">
      <div className="poster">
        {src ? <img src={src} alt="" loading="lazy" /> : <div className="poster-fallback">{t.title}</div>}
        {services && services.length > 0 && (
          <div className="card-badges">
            {services.map((s) => (
              <span key={s.id} className="mini-badge" style={{ background: s.color }} title={s.name}>
                {s.short}
              </span>
            ))}
          </div>
        )}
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
      <div className="poster skeleton" />
      <div className="card-title skeleton-line" />
    </div>
  );
}
