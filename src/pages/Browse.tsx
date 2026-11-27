import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Dropdown } from '../components/Dropdown';
import { PosterCard, SkeletonCard } from '../components/PosterCard';
import { ServiceLogo } from '../components/ServiceLogo';
import { CheckIcon } from '../components/Icons';
import { SERVICES, providerIdsFor, type ServiceId } from '../lib/services';
import { useSettings } from '../lib/store';
import { CLASSICS, discover, genres, type MediaType, type Sort, type Title } from '../lib/tmdb';
import { useAsync } from '../lib/useAsync';

export function Browse() {
  const [settings] = useSettings();
  const [params, setParams] = useSearchParams();
  const type: MediaType = params.get('type') === 'tv' ? 'tv' : 'movie';
  const classic = params.get('era') === 'classic' && type === 'movie';
  const sort = (['popular', 'top', 'new'].includes(params.get('sort') ?? '') ? params.get('sort') : classic ? 'top' : 'popular') as Sort;
  const era = classic ? CLASSICS : {};
  const genre = params.get('genre') ? Number(params.get('genre')) : undefined;
  const fromUrl = (params.get('service') ?? '').split(',').filter((s): s is ServiceId => settings.services.includes(s as ServiceId));
  const selected = fromUrl.length ? fromUrl : settings.services;
  const providers = providerIdsFor(selected);

  const [items, setItems] = useState<Title[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const genreList = useAsync(() => genres(type), [type, settings.language]);

  const key = [type, sort, genre, providers.join(','), settings.language, classic].join('|');
  useEffect(() => {
    let live = true;
    setItems([]);
    setPage(1);
    setLoading(true);
    setError(undefined);
    discover({ type, providers, sort, genre, page: 1, ...era }).then(
      (r) => {
        if (!live) return;
        setItems(r.items);
        setTotalPages(r.totalPages);
        setLoading(false);
      },
      (e: Error) => live && (setError(e.message), setLoading(false)),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const loadMore = async () => {
    setLoading(true);
    try {
      const r = await discover({ type, providers, sort, genre, page: page + 1, ...era });
      setItems((prev) => {
        const seen = new Set(prev.map((t) => t.id));
        return [...prev, ...r.items.filter((t) => !seen.has(t.id))];
      });
      setPage(page + 1);
    } catch (e) {
      setError((e as Error).message);
    }
    setLoading(false);
  };

  const update = (patch: Record<string, string | undefined>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) v ? next.set(k, v) : next.delete(k);
    setParams(next, { replace: true });
  };

  // "All realms" by default; picking realms narrows to just those, and clearing them returns to all.
  const toggleService = (id: ServiceId) => {
    const next = fromUrl.includes(id) ? fromUrl.filter((s) => s !== id) : [...fromUrl, id];
    update({ service: next.length && next.length < settings.services.length ? next.join(',') : undefined });
  };

  return (
    <div className="page">
      <h1 className="page-title">Realms</h1>
      <div className="filter-bar" role="toolbar" aria-label="Filters">
        <div className="segmented">
          {(['movie', 'tv'] as MediaType[]).map((t) => (
            <button key={t} aria-pressed={type === t} className={type === t ? 'on' : ''} onClick={() => update({ type: t, genre: undefined })}>
              {t === 'movie' ? 'Films' : 'Series'}
            </button>
          ))}
        </div>
        <Dropdown
          label="Sort"
          value={sort}
          onChange={(v) => update({ sort: v })}
          options={[
            { value: 'popular' as Sort, label: 'Most popular' },
            { value: 'new' as Sort, label: 'Newest' },
            { value: 'top' as Sort, label: 'Top rated' },
          ]}
        />
        <Dropdown
          label="Genre"
          value={genre ?? 0}
          onChange={(v) => update({ genre: v ? String(v) : undefined })}
          options={[{ value: 0, label: 'All genres' }, ...(genreList.data ?? []).map((g) => ({ value: g.id, label: g.name }))]}
        />
        {classic && (
          <button className="chip on" aria-pressed onClick={() => update({ era: undefined })} aria-label="Old Classics: show all years">
            Old Classics ✕
          </button>
        )}
        <span className="filter-divider" aria-hidden />
        <button aria-pressed={!fromUrl.length} className={`realm-chip all${!fromUrl.length ? ' on' : ''}`} onClick={() => update({ service: undefined })}>
          {!fromUrl.length && <CheckIcon />}
          All realms
        </button>
        {SERVICES.filter((s) => settings.services.includes(s.id)).map((s) => {
          const on = fromUrl.includes(s.id);
          return (
            <button
              key={s.id}
              aria-pressed={on}
              className={`realm-chip${on ? ' on' : ''}`}
              style={{ ['--svc' as string]: s.color }}
              onClick={() => toggleService(s.id)}
            >
              <ServiceLogo service={s} />
              {s.name}
              {on && <CheckIcon />}
            </button>
          );
        })}
      </div>

      {error && <p className="error">{error}</p>}
      <div className="grid">
        {items.map((t) => (
          <PosterCard key={t.id} t={t} />
        ))}
        {loading && Array.from({ length: items.length ? 6 : 18 }, (_, i) => <SkeletonCard key={`s${i}`} />)}
      </div>
      {!loading && items.length === 0 && !error && <p className="muted center">Nothing matches these filters.</p>}
      {!loading && page < totalPages && (
        <div className="center">
          <button className="btn" onClick={loadMore}>
            Load more
          </button>
        </div>
      )}
    </div>
  );
}
