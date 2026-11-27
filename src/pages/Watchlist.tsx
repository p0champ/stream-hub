import { Link } from 'react-router-dom';
import { PosterCard } from '../components/PosterCard';
import { useSettings, useWatchlist, type WatchItem } from '../lib/store';
import { availability, myServicesFor } from '../lib/tmdb';
import { useAsync } from '../lib/useAsync';

function WatchCard({ item }: { item: WatchItem }) {
  const [settings] = useSettings();
  const { data } = useAsync(() => availability(item.type, item.id), [item.key]);
  const services = data ? myServicesFor(data, settings.services) : undefined;
  return (
    <div className="watch-card">
      <PosterCard t={item} services={services} />
      {data && services?.length === 0 && <span className="elsewhere-note">Not in your realms</span>}
    </div>
  );
}

export function Watchlist() {
  const { items } = useWatchlist();
  return (
    <div className="page">
      <h1 className="page-title">Heimdall’s Watch</h1>
      {items.length === 0 ? (
        <div className="empty">
          <p>Heimdall is watching over nothing yet.</p>
          <p className="muted">
            Press <strong>+ Heimdall’s Watch</strong> on any film or series to keep it here. <Link to="/">Explore</Link>
          </p>
        </div>
      ) : (
        <>
          <p className="muted small">Kept for this Hall on this device. Badges show which realms have each title now.</p>
          <div className="grid">
            {items.map((i) => (
              <WatchCard key={i.key} item={i} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
