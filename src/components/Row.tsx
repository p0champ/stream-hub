import { useRef, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { Service } from '../lib/services';
import { isTv } from '../lib/tv';
import { useAsync } from '../lib/useAsync';
import { PosterCard, SkeletonCard, type CardTitle } from './PosterCard';

export type RowItem = CardTitle & { services?: Service[] };

interface RowProps {
  title: string;
  accent?: string;
  load: () => Promise<RowItem[]>;
  deps: unknown[];
  seeAll?: string;
  /** Something to end the row with (e.g. an invitation when the row is short). */
  tail?: ReactNode;
}

// On the TV, "See all" is a tile at the end of the row rather than a link beside the heading, so Up and Down only
// ever move between rows of posters.
const TV = isTv();

export function Row({ title, accent, load, deps, seeAll, tail }: RowProps) {
  const { data, error, loading } = useAsync(load, deps);
  const scroller = useRef<HTMLDivElement>(null);
  if (!loading && !error && data && data.length === 0) return null;

  const scroll = (dir: 1 | -1) => {
    const el = scroller.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: 'smooth' });
  };

  return (
    <section className="row">
      <div className="row-head">
        <h2>
          {accent && <span className="accent-bar" style={{ background: accent }} />}
          {title}
        </h2>
        <div className="row-actions">
          {seeAll && !TV && (
            <Link to={seeAll} className="see-all">
              See all
            </Link>
          )}
          <button className="arrow" onClick={() => scroll(-1)} aria-label="Scroll left">
            ‹
          </button>
          <button className="arrow" onClick={() => scroll(1)} aria-label="Scroll right">
            ›
          </button>
        </div>
      </div>
      {error ? (
        <p className="muted pad">Couldn’t load this row. {error.message}</p>
      ) : (
        <div className="row-scroll" ref={scroller}>
          {loading && !data
            ? Array.from({ length: 8 }, (_, i) => <SkeletonCard key={i} />)
            : data!.map((t) => <PosterCard key={`${t.type}:${t.id}`} t={t} services={t.services} />)}
          {!loading && tail}
          {!loading && TV && seeAll && (
            <Link to={seeAll} className="ghost-tile see-all-tile">
              <span className="ghost-tile-title">See all</span>
              <span className="ghost-tile-sub">{title}</span>
            </Link>
          )}
        </div>
      )}
    </section>
  );
}
