import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Row } from '../components/Row';
import { providerIdsFor, serviceById } from '../lib/services';
import { itemKey, useRecent, useSettings, useWatchlist } from '../lib/store';
import { discover, img, interleave, leavingMyServices, newOnMyServices, type MediaType, type Sort, type Title } from '../lib/tmdb';
import { useAsync } from '../lib/useAsync';

type Filter = 'all' | MediaType;

async function loadRow(filter: Filter, providers: number[], sort: Sort): Promise<Title[]> {
  if (filter !== 'all') return (await discover({ type: filter, providers, sort })).items;
  const [movies, series] = await Promise.all([
    discover({ type: 'movie', providers, sort }),
    discover({ type: 'tv', providers, sort }),
  ]);
  return interleave(movies.items, series.items);
}

function Featured({ load, deps }: { load: () => Promise<Title[]>; deps: unknown[] }) {
  const { data } = useAsync(load, deps);
  const watchlist = useWatchlist();
  const t = data?.find((x) => x.backdrop && x.overview);
  if (!t) return <div className="hero hero-empty" />;
  const key = itemKey(t.type, t.id);
  return (
    <section className="hero" style={{ backgroundImage: `url(${img(t.backdrop, 'w1280')})` }}>
      <div className="hero-inner">
        <p className="eyebrow">Popular on your services</p>
        <h1>{t.title}</h1>
        <p className="hero-overview">{t.overview}</p>
        <div className="hero-actions">
          <Link className="btn primary" to={`/title/${t.type}/${t.id}`}>
            Where to watch
          </Link>
          <button
            className="btn"
            onClick={() => watchlist.toggle({ key, id: t.id, type: t.type, title: t.title, poster: t.poster, year: t.year })}
          >
            {watchlist.has(key) ? '✓ On watchlist' : '+ Watchlist'}
          </button>
        </div>
      </div>
    </section>
  );
}

export function Home() {
  const [settings] = useSettings();
  const [filter, setFilter] = useState<Filter>('all');
  const providers = providerIdsFor(settings.services);
  const deps = [filter, providers.join(','), settings.language];
  const typeParam = filter === 'all' ? '' : `type=${filter}&`;
  const recent = useRecent();

  return (
    <div className="home">
      <Featured load={() => loadRow(filter, providers, 'popular')} deps={deps} />
      <div className="chips pad">
        {(['all', 'movie', 'tv'] as Filter[]).map((f) => (
          <button key={f} className={`chip${filter === f ? ' on' : ''}`} onClick={() => setFilter(f)}>
            {{ all: 'All', movie: 'Movies', tv: 'Series' }[f]}
          </button>
        ))}
      </div>
      {recent.length > 0 && (
        <Row
          title="Continue watching"
          load={async () => recent.map((r) => ({ ...r, services: [serviceById(r.service)] }))}
          deps={[recent]}
        />
      )}
      <Row
        title="New on your services"
        load={() => newOnMyServices(settings.services, filter === 'all' ? undefined : filter)}
        deps={[...deps, settings.services.join(',')]}
      />
      <Row
        title="Leaving soon"
        load={() => leavingMyServices(settings.services, filter === 'all' ? undefined : filter)}
        deps={[...deps, settings.services.join(',')]}
      />
      <Row
        title="Popular on your services"
        load={() => loadRow(filter, providers, 'popular')}
        deps={deps}
        seeAll={`/browse?${typeParam}`}
      />
      {settings.services.map((id) => {
        const s = serviceById(id);
        return (
          <Row
            key={id}
            title={`Popular on ${s.name}`}
            accent={s.color}
            load={() => loadRow(filter, s.providerIds, 'popular')}
            deps={[...deps, id]}
            seeAll={`/browse?${typeParam}service=${id}`}
          />
        );
      })}
      <Row
        title="New releases"
        load={() => loadRow(filter, providers, 'new')}
        deps={deps}
        seeAll={`/browse?${typeParam}sort=new`}
      />
      <Row
        title="Top rated"
        load={() => loadRow(filter, providers, 'top')}
        deps={deps}
        seeAll={`/browse?${typeParam}sort=top`}
      />
    </div>
  );
}
