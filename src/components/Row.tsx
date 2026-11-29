import { useEffect, useRef, useState, type ReactNode } from 'react';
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
  // The arrows show only when the row can scroll, and each dims at its end.
  const [ends, setEnds] = useState({ left: false, right: false });
  useEffect(() => {
    const el = scroller.current;
    // Only where the arrows show (a mouse): on touch screens and the TV this would just re-render rows.
    if (!el || TV || !matchMedia('(hover: hover)').matches) return;
    const measure = () => {
      const max = el.scrollWidth - el.clientWidth;
      setEnds((e) => {
        const next = { left: el.scrollLeft > 4, right: max - el.scrollLeft > 4 };
        return e.left === next.left && e.right === next.right ? e : next;
      });
    };
    measure();
    el.addEventListener('scroll', measure, { passive: true });
    // Rows far down the page aren't laid out until they come near (content-visibility), so they can't be measured
    // before then: measure again when one is drawn, and when the pointer reaches it.
    el.addEventListener('contentvisibilityautostatechange', measure);
    const section = el.closest('section');
    section?.addEventListener('pointerenter', measure);
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => {
      el.removeEventListener('scroll', measure);
      el.removeEventListener('contentvisibilityautostatechange', measure);
      section?.removeEventListener('pointerenter', measure);
      ro.disconnect();
    };
  }, [data, loading]);
  if (!loading && !error && data && data.length === 0) return null;
  const scrollable = ends.left || ends.right;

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
          {scrollable && (
            <>
              <button className="arrow" onClick={() => scroll(-1)} aria-label="Scroll left" disabled={!ends.left}>
                ‹
              </button>
              <button className="arrow" onClick={() => scroll(1)} aria-label="Scroll right" disabled={!ends.right}>
                ›
              </button>
            </>
          )}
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
