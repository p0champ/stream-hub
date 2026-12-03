import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { SearchIcon } from '../components/Icons';
import { PosterCard, SkeletonCard } from '../components/PosterCard';
import { Row } from '../components/Row';
import { SERVICES, countryName, providerIdsFor, type Service } from '../lib/services';
import { useSettings, type Settings } from '../lib/store';
import { availability, discoverAtLeast, interleave, myServicesFor, otherStreaming, search, type Provider, type Title } from '../lib/tmdb';
import { useAsync } from '../lib/useAsync';

interface Result {
  title: Title;
  mine: Service[];
  others: Provider[];
  rentable: boolean;
  /** Your realms that couldn't be checked just now (so "not in your realms" may be untrue there). */
  unchecked: Service[];
}

async function searchEverywhere(query: string, mine: Settings['services']): Promise<Result[]> {
  const titles = (await search(query)).slice(0, 40);
  return Promise.all(
    // The top few results are checked live if the nightly check hasn't confirmed them yet.
    titles.map(async (title, i) => {
      const a = await availability(title.type, title.id, { live: i < 6, year: title.year }).catch(() => null);
      return {
        title,
        mine: a ? myServicesFor(a, mine) : [],
        others: a ? otherStreaming(a, mine) : [],
        rentable: !!a && a.rentOrBuy.length > 0,
        unchecked: SERVICES.filter((s) => mine.includes(s.id) && (!a || a.unchecked.includes(s.id))),
      };
    }),
  );
}

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

export function Search() {
  const [settings] = useSettings();
  const [params, setParams] = useSearchParams();
  const raw = params.get('q') ?? '';
  const query = useDebounced(raw.trim(), 300);
  const box = (
    <form className="search-field" role="search" onSubmit={(e) => e.preventDefault()}>
      <SearchIcon />
      <input
        type="search"
        autoFocus
        placeholder="Search every realm"
        aria-label="Search every realm"
        value={raw}
        onChange={(e) => setParams(e.target.value ? { q: e.target.value } : {}, { replace: true })}
      />
    </form>
  );
  const { data, loading, error } = useAsync(
    () => (query.length < 2 ? Promise.resolve([]) : searchEverywhere(query, settings.services)),
    [query, settings.services.join(','), settings.language],
  );

  if (query.length < 2)
    return (
      <div className="page">
        <h1 className="page-title">Search</h1>
        {box}
        <p className="muted">One search across all your realms.</p>
        <div className="search-suggest">
          <Row
            title="Popular in your realms"
            load={async () => {
              const providers = providerIdsFor(settings.services);
              const [m, t] = await Promise.all([
                discoverAtLeast({ type: 'movie', providers, sort: 'popular' }, 10),
                discoverAtLeast({ type: 'tv', providers, sort: 'popular' }, 10),
              ]);
              return interleave(m, t);
            }}
            deps={[settings.services.join(','), settings.language]}
          />
        </div>
      </div>
    );

  const onMine = data?.filter((r) => r.mine.length) ?? [];
  const elsewhere = data?.filter((r) => !r.mine.length) ?? [];

  return (
    <div className="page">
      <h1 className="page-title">Search</h1>
      {box}
      {error && <p className="error">{error.message}</p>}
      {loading && !data ? (
        <div className="grid">
          {Array.from({ length: 12 }, (_, i) => (
            <SkeletonCard key={i} />
          ))}
        </div>
      ) : (
        <>
          {data && data.length === 0 ? null : <h2 className="section-title">In your realms</h2>}
          {onMine.length ? (
            <div className="grid">
              {onMine.map((r) => (
                <PosterCard key={`${r.title.type}:${r.title.id}`} t={r.title} services={r.mine} />
              ))}
            </div>
          ) : (
            <p className="muted">
              {data && data.length === 0
                ? `Nothing found for “${query}”.`
                : data?.some((r) => r.unchecked.length)
                  ? 'Couldn’t check all your realms just now. Try again in a minute.'
                  : `None of the matches are streaming in your realms in ${countryName(settings.region)} right now.`}
            </p>
          )}
          {elsewhere.length > 0 && (
            <>
              <h2 className="section-title">Not in your realms</h2>
              <ul className="elsewhere">
                {elsewhere.map((r) => (
                  <li key={`${r.title.type}:${r.title.id}`}>
                    <PosterCard t={r.title} />
                    <span className="elsewhere-note">
                      {r.unchecked.length
                        ? `Couldn’t check ${r.unchecked.map((s) => s.name).join(' or ')} just now`
                        : r.others.length
                        ? `On ${r.others.slice(0, 2).map((p) => p.name).join(', ')}`
                        : r.rentable
                          ? 'Rent or buy only'
                          : `Not streaming in ${countryName(settings.region)}`}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
      {!loading && onMine.length === 0 && (
      <section className="check-apps">
        <h2 className="section-title">Search inside your apps</h2>
        <p className="muted small">Just added titles can take up to a day to show up here. One tap searches the real app.</p>
        <div className="watch-buttons">
          {SERVICES.filter((s) => settings.services.includes(s.id)).map((s) => (
            <a key={s.id} className="ghost-btn search-in" href={s.searchUrl(query)} target="_blank" rel="noopener noreferrer">
              <span className="svc-dot" style={{ background: s.color }} />
              Search {s.name}
            </a>
          ))}
        </div>
      </section>
      )}
    </div>
  );
}
