import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BifrostButton, WatchButton } from '../components/Actions';
import { EyeIcon } from '../components/Icons';
import { Row } from '../components/Row';
import { bifrostTargets, type BifrostTarget } from '../lib/bifrost';
import { providerIdsFor, serviceById, type ServiceId } from '../lib/services';
import { itemKey, useRecent, useSettings, useWatchlist, type RecentItem } from '../lib/store';
import {
  availability,
  discoverAtLeast,
  exactLinks,
  img,
  interleave,
  limited,
  myServicesFor,
  leavingMyServices,
  newOnMyServices,
  oldClassics,
  type MediaType,
  type Sort,
  type Title,
} from '../lib/tmdb';
import { useAsync, useCatalogVersion } from '../lib/useAsync';
import { isTv } from '../lib/tv';
import { servicesOf } from '../lib/useServices';

type Filter = 'all' | MediaType;

const TV = isTv();

/**
 * Watch-list titles you can watch now, each with the line saying which of your services it's on. Saved titles not
 * streaming in your realms stay on the Heimdall's Watch page, listed apart; Home only offers what you can watch.
 */
const withWhere = async <T extends { type: MediaType; id: number }>(items: T[], mine: ServiceId[]) =>
  (await Promise.all(items.map(async (t) => ({ ...t, services: await servicesOf(t, mine).catch(() => []) })))).filter((t) => t.services.length > 0);

/**
 * "Continue your journey": the titles opened through Bifrost, checked again now. A title no longer streaming on
 * any of your services is left out; the others are labelled with where they actually are (the service used last
 * time first). A title that can't be confirmed just now stays, without claiming a service.
 */
async function stillStreaming(items: RecentItem[], mine: ServiceId[]) {
  const checked = await Promise.all(
    items.map((r) =>
      limited(async () => {
        try {
          const a = await availability(r.type, r.id, { year: r.year });
          const now = myServicesFor(a, mine);
          if (!now.length) {
            // Listed on one of your services but not confirmed yet (or not checkable right now): keep it, unlabelled.
            const waiting = a.unchecked.some((s) => mine.includes(s)) || a.hidden.some((h) => mine.includes(h.service) && h.why === 'unconfirmed');
            return waiting ? { ...r, services: [] } : null;
          }
          const last = now.find((s) => s.id === r.service);
          return { ...r, services: last ? [last, ...now.filter((s) => s !== last)] : now };
        } catch {
          return { ...r, services: [] };
        }
      }),
    ),
  );
  return checked.filter((x) => x !== null);
}

async function loadRow(filter: Filter, providers: number[], sort: Sort): Promise<Title[]> {
  if (filter !== 'all') return discoverAtLeast({ type: filter, providers, sort }, 16);
  const [movies, series] = await Promise.all([
    discoverAtLeast({ type: 'movie', providers, sort }, 10),
    discoverAtLeast({ type: 'tv', providers, sort }, 10),
  ]);
  return interleave(movies, series);
}

function Featured({ load, deps }: { load: () => Promise<Title[]>; deps: unknown[] }) {
  const [settings] = useSettings();
  const { data } = useAsync(load, deps);
  const version = useCatalogVersion();
  const [target, setTarget] = useState<BifrostTarget>();
  const t = data?.find((x) => x.backdrop && x.overview);

  useEffect(() => {
    if (!t) return;
    let live = true;
    // Show Bifrost as soon as availability is known; upgrade to an exact link when one arrives.
    availability(t.type, t.id, { year: t.year }).then((a) => {
      if (!live) return;
      setTarget(bifrostTargets(t.title, a, settings.services, {})[0]);
      exactLinks(t.type, t.id, t.title).then((links) => live && setTarget(bifrostTargets(t.title, a, settings.services, links)[0]));
    });
    return () => {
      live = false;
    };
  }, [t?.type, t?.id, t?.title, settings.services, settings.region, version]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!t) return <section className="hero hero-empty" />;
  const ref = { key: itemKey(t.type, t.id), id: t.id, type: t.type, title: t.title, poster: t.poster, year: t.year };
  return (
    <section className="hero">
      <div className="hero-art" style={{ backgroundImage: `url(${img(t.backdrop, 'w1280')})` }} aria-hidden />
      <div className="hero-inner">
        <p className="eyebrow">Featured{target ? ` · ${target.service.name}` : ''}</p>
        <h1>
          <Link to={`/title/${t.type}/${t.id}`} tabIndex={TV ? -1 : undefined}>
            {t.title}
          </Link>
        </h1>
        <p className="hero-overview">{t.overview}</p>
        <div className="hero-actions">
          {target && <BifrostButton target={target} title={ref} showService />}
          <WatchButton title={ref} />
        </div>
      </div>
    </section>
  );
}

export function Home() {
  const [settings] = useSettings();
  const [filter, setFilter] = useState<Filter>('all');
  const providers = providerIdsFor(settings.services);
  const deps = [filter, providers.join(','), settings.language, settings.region];
  const typeParam = filter === 'all' ? '' : `type=${filter}&`;
  const recent = useRecent();
  const watch = useWatchlist();
  const only = <T extends { type: MediaType }>(xs: T[]) => (filter === 'all' ? xs : xs.filter((x) => x.type === filter));

  return (
    <div className="home">
      <Featured load={() => loadRow(filter, providers, 'popular')} deps={deps} />
      <div className="chips pad" role="group" aria-label="Show">
        {(['all', 'movie', 'tv'] as Filter[]).map((f) => (
          <button key={f} className={`chip${filter === f ? ' on' : ''}`} aria-pressed={filter === f} onClick={() => setFilter(f)}>
            {{ all: 'All', movie: 'Films', tv: 'Series' }[f]}
          </button>
        ))}
      </div>
      {recent.length > 0 && (
        <Row
          title="Continue your journey"
          load={() => stillStreaming(only(recent), settings.services)}
          deps={[recent, filter, settings.services.join(','), settings.region]}
        />
      )}
      {watch.items.length >= 6 && (
        <Row title="Heimdall’s Watch" load={() => withWhere(only(watch.items), settings.services)} deps={[watch.items, filter, settings.services.join(','), settings.region]} seeAll="/watch" />
      )}
      <Row
        title="New in your realms"
        load={() => newOnMyServices(settings.services, filter === 'all' ? undefined : filter)}
        deps={[...deps, settings.services.join(','), settings.region]}
      />
      {watch.items.length > 0 && watch.items.length < 6 && (
        <Row
          title="Heimdall’s Watch"
          load={() => withWhere(only(watch.items), settings.services)}
          deps={[watch.items, filter, settings.services.join(','), settings.region]}
          
          tail={
            <button className="ghost-tile" onClick={() => window.dispatchEvent(new Event('ygg:odin'))}>
              <span className="ghost-tile-orb">
                <EyeIcon />
              </span>
              <span className="ghost-tile-title">Ask Odin’s Eye</span>
              <span className="ghost-tile-sub">for something new to keep watch over</span>
            </button>
          }
        />
      )}
      <Row
        title="Popular in your realms"
        load={() => loadRow(filter, providers, 'popular')}
        deps={deps}
        seeAll={`/realms?${typeParam}`}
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
            seeAll={`/realms?${typeParam}service=${id}`}
          />
        );
      })}
      {filter !== 'tv' && (
        <Row
          title="Old classics"
          load={() => oldClassics(providers)}
          deps={[providers.join(','), settings.language, settings.region]}
          seeAll="/realms?type=movie&era=classic"
        />
      )}
      <Row
        title="Leaving soon"
        load={() => leavingMyServices(settings.services, filter === 'all' ? undefined : filter)}
        deps={[...deps, settings.services.join(','), settings.region]}
      />
      <Row title="New releases" load={() => loadRow(filter, providers, 'new')} deps={deps} seeAll={`/realms?${typeParam}sort=new`} />
      <Row title="Top rated" load={() => loadRow(filter, providers, 'top')} deps={deps} seeAll={`/realms?${typeParam}sort=top`} />
    </div>
  );
}
