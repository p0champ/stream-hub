import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Dropdown } from '../components/Dropdown';
import { PosterCard, SkeletonCard } from '../components/PosterCard';
import { SERVICES, providerIdsFor, serviceById, type ServiceId } from '../lib/services';
import { useSettings } from '../lib/store';
import { CLASSICS, discover, genres, type MediaType, type Sort, type Title } from '../lib/tmdb';
import { useAsync } from '../lib/useAsync';
import { useServicesOf } from '../lib/useServices';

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

  const key = [type, sort, genre, providers.join(','), settings.language, settings.region, classic].join('|');

  /**
   * Pages of titles from `from` on. Titles the checks rule out are dropped, which can leave a page short or empty,
   * so it reads on (up to 5 pages) until there's a decent handful.
   */
  const fetchFrom = async (from: number) => {
    let found: Title[] = [];
    let last = from - 1;
    let total = 0;
    do {
      last++;
      const r = await discover({ type, providers, sort, genre, page: last, ...era });
      total = r.totalPages;
      found = [...found, ...r.items];
    } while (found.length < 10 && last < total && last - from < 4);
    return { found, last, total };
  };
  useEffect(() => {
    let live = true;
    setItems([]);
    setPage(1);
    setLoading(true);
    setError(undefined);
    fetchFrom(1).then(
      (r) => {
        if (!live) return;
        setItems(r.found);
        setPage(r.last);
        setTotalPages(r.total);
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
      const r = await fetchFrom(page + 1);
      setItems((prev) => {
        const seen = new Set(prev.map((t) => t.id));
        return [...prev, ...r.found.filter((t) => !seen.has(t.id))];
      });
      setPage(r.last);
    } catch (e) {
      setError((e as Error).message);
    }
    setLoading(false);
  };

  // More titles load by themselves as the end of the grid comes near (on the TV, as focus reaches the last rows).
  const end = useRef<HTMLDivElement>(null);
  const more = useRef(loadMore);
  more.current = loadMore;
  const canLoadMore = !loading && !error && page < totalPages;
  useEffect(() => {
    const el = end.current;
    if (!el || !canLoadMore) return;
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && more.current(), { rootMargin: '800px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [canLoadMore, items.length]);

  // With more than one realm shown, each poster says which one it's in.
  const labelled = selected.length > 1;
  const where = useServicesOf(labelled ? items : [], selected);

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
        <Dropdown
          label="Realms"
          value={'all' as ServiceId | 'all'}
          display={!fromUrl.length ? 'All realms' : fromUrl.length === 1 ? serviceById(fromUrl[0]).name : `${fromUrl.length} realms`}
          isSelected={(v) => (v === 'all' ? !fromUrl.length : fromUrl.includes(v))}
          onChange={(v) => (v === 'all' ? update({ service: undefined }) : toggleService(v))}
          options={[
            { value: 'all' as ServiceId | 'all', label: 'All realms' },
            ...SERVICES.filter((s) => settings.services.includes(s.id)).map((s) => ({ value: s.id as ServiceId | 'all', label: s.name, dot: s.color })),
          ]}
        />
      </div>

      {error && <p className="error">{error}</p>}
      <div className="grid">
        {items.map((t) => (
          <PosterCard key={t.id} t={t} services={where.get(`${t.type}:${t.id}`)} svcLine={labelled} />
        ))}
        {loading && Array.from({ length: items.length ? 6 : 18 }, (_, i) => <SkeletonCard key={`s${i}`} />)}
      </div>
      {!loading && items.length === 0 && !error && (
        <p className="muted center">{page < totalPages ? 'Nothing confirmed in the first pages yet.' : 'Nothing matches these filters.'}</p>
      )}
      <div ref={end} className="grid-end" aria-hidden />
    </div>
  );
}
