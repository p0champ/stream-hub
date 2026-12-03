import { useState } from 'react';
import { Link } from 'react-router-dom';
import { WatchIcon } from '../components/Icons';
import { PosterCard, SkeletonCard } from '../components/PosterCard';
import { Row } from '../components/Row';
import { visions } from '../lib/odin';
import type { Service } from '../lib/services';
import { useHalls, useSettings, useWatchlist } from '../lib/store';
import { availability, myServicesFor } from '../lib/tmdb';
import { useAsync } from '../lib/useAsync';

type Order = 'recent' | 'az';

export function Watchlist() {
  const { items } = useWatchlist();
  const { current } = useHalls();
  const [settings] = useSettings();
  const [order, setOrder] = useState<Order>('recent');
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const where = useAsync(
    async () => {
      const pairs = await Promise.all(
        items.map(async (i) => [i.key, await availability(i.type, i.id, { live: true, year: i.year }).then((a) => myServicesFor(a, settings.services)).catch(() => [])] as const),
      );
      return new Map<string, Service[]>(pairs);
    },
    [items.map((i) => i.key).join(','), settings.services.join(','), settings.region],
  );

  if (items.length === 0)
    return (
      <div className="page">
        <div className="empty-state">
          <span className="empty-orb" aria-hidden>
            <WatchIcon />
          </span>
          <h1 className="page-title">Heimdall’s Watch</h1>
          <p>Nothing on watch yet.</p>
          <p className="muted">
            Heimdall sees all nine realms. Press <strong>+ Heimdall’s Watch</strong> on any film or series and he’ll keep it here for{' '}
            {current?.name ?? 'you'}, with word of where it’s streaming.
          </p>
          <Link className="ghost-btn" to="/">
            Explore your realms
          </Link>
        </div>
      </div>
    );

  let shown = [...items];
  if (order === 'az') shown.sort((a, b) => a.title.localeCompare(b.title));
  if (onlyAvailable && where.data) shown = shown.filter((i) => (where.data!.get(i.key) ?? []).length > 0);
  const availableCount = where.data ? items.filter((i) => (where.data!.get(i.key) ?? []).length > 0).length : null;
  // Streaming in your realms now, and the rest (kept on watch, listed apart and dimmed).
  const streamingNow = where.data ? shown.filter((i) => (where.data!.get(i.key) ?? []).length > 0) : [];
  const elsewhere = where.data && !onlyAvailable ? shown.filter((i) => (where.data!.get(i.key) ?? []).length === 0) : [];

  return (
    <div className="page">
      <h1 className="page-title">Heimdall’s Watch</h1>
      <p className="lede">
        {items.length} kept for {current?.name ?? 'you'}
        {availableCount !== null && ` · ${availableCount === items.length ? 'all' : availableCount} streaming now`}
      </p>
      <div className="filter-bar" role="toolbar" aria-label="Sort and filter">
        <div className="segmented">
          {(
            [
              ['recent', 'Recently added'],
              ['az', 'A–Z'],
            ] as [Order, string][]
          ).map(([o, label]) => (
            <button key={o} aria-pressed={order === o} className={order === o ? 'on' : ''} onClick={() => setOrder(o)}>
              {label}
            </button>
          ))}
        </div>
        <button aria-pressed={onlyAvailable} className={`chip${onlyAvailable ? ' on' : ''}`} onClick={() => setOnlyAvailable(!onlyAvailable)}>
          Available now
        </button>
      </div>
      <div className="grid watch-grid">
        {streamingNow.map((i) => (
          <div key={i.key} className="watch-card">
            <PosterCard t={i} services={where.data?.get(i.key)} svcLine />
          </div>
        ))}
        {where.loading && !where.data && shown.length > 0 && shown.slice(0, 6).map((i) => <SkeletonCard key={i.key} />)}
      </div>
      {elsewhere.length > 0 && (
        <>
          <h2 className="section-title">Not in your realms right now</h2>
          <p className="muted small">Kept on watch: Yggdrasil will show them above as soon as one of your services has them.</p>
          <div className="grid watch-grid away">
            {elsewhere.map((i) => (
              <div key={i.key} className="watch-card">
                <PosterCard t={i} />
              </div>
            ))}
          </div>
        </>
      )}
      {onlyAvailable && shown.length === 0 && <p className="muted center">None of these are streaming in your realms right now.</p>}
      <div className="watch-suggest">
        <Row
          title="Odin’s Eye suggests"
          load={async () => (await visions(settings.services)).slice(0, 12).map((v) => ({ ...v.title, services: v.services }))}
          deps={[items.length, settings.services.join(','), settings.region]}
        />
      </div>
    </div>
  );
}
