import { useLayoutEffect, useRef } from 'react';
import { bifrostHref, crossBifrost, type BifrostTarget } from '../lib/bifrost';
import { useRatings, useWatchlist, type TitleRef } from '../lib/store';
import { CheckIcon, PlayIcon, PlusIcon, ThumbDownIcon, ThumbUpIcon } from './Icons';

/** The Bifrost button: opens the title in its streaming service's own app. */
/** Keeps every Bifrost button's aurora on the same beat, wherever and whenever it appears. */
function useSharedAurora<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    // The drift is 10 s each way (a 20 s cycle) and runs on the button's ::before, which reads --drift-delay.
    if (ref.current) ref.current.style.setProperty('--drift-delay', `-${Math.round(performance.now() % 20000)}ms`);
  }, []);
  return ref;
}

export function BifrostButton({
  target,
  title,
  label,
  showService = false,
}: {
  target: BifrostTarget;
  title: TitleRef;
  label?: string;
  showService?: boolean;
}) {
  const { href, newTab } = bifrostHref(target);
  const ref = useSharedAurora<HTMLAnchorElement>();
  return (
    <a
      ref={ref}
      className="bifrost"
      href={href}
      target={newTab ? '_blank' : undefined}
      rel="noopener noreferrer"
      onClick={(e) => {
        // A real link tap is what lets the phone hand the link to the app; only take over when needed.
        if (crossBifrost(target, title, true)) e.preventDefault();
      }}
      aria-label={`Bifrost: open ${title.title} in ${target.service.name}`}
    >
      <PlayIcon />
      <span>{label ?? 'Bifrost'}</span>
      {showService && (
        <span className="bifrost-svc">
          <span className="bifrost-dot" style={{ background: target.service.color }} />
          {target.service.name}
        </span>
      )}
    </a>
  );
}

export function WatchButton({ title }: { title: TitleRef }) {
  const watch = useWatchlist();
  const on = watch.has(title.key);
  return (
    <button className={`ghost-btn watch-toggle${on ? ' on' : ''}`} onClick={() => watch.toggle(title)} aria-pressed={on} aria-label="Heimdall’s Watch">
      {on ? <CheckIcon /> : <PlusIcon />}
      <span>Heimdall’s Watch</span>
    </button>
  );
}

export function Thumbs({ title }: { title: TitleRef }) {
  const ratings = useRatings();
  const v = ratings.of(title.key);
  return (
    <div className="thumbs" role="group" aria-label="Rate this title">
      <button
        className={`icon-btn${v === 1 ? ' on up' : ''}`}
        aria-pressed={v === 1}
        aria-label="Thumbs up"
        onClick={() => ratings.rate(title, 1)}
      >
        <ThumbUpIcon filled={v === 1} />
      </button>
      <button
        className={`icon-btn${v === -1 ? ' on down' : ''}`}
        aria-pressed={v === -1}
        aria-label="Thumbs down"
        onClick={() => ratings.rate(title, -1)}
      >
        <ThumbDownIcon filled={v === -1} />
      </button>
    </div>
  );
}

/** A smaller link to the same title in another of the user's services. */
export function RealmLink({ target, title }: { target: BifrostTarget; title: TitleRef }) {
  const { href, newTab } = bifrostHref(target);
  return (
    <a
      className="realm-btn"
      style={{ ['--svc' as string]: target.service.color }}
      href={href}
      target={newTab ? '_blank' : undefined}
      rel="noopener noreferrer"
      onClick={(e) => {
        if (crossBifrost(target, title, true)) e.preventDefault();
      }}
    >
      {target.service.name}
    </a>
  );
}

/** A round play button for an episode, opening the series in its service. */
export function EpisodePlay({ target, title, episode }: { target: BifrostTarget; title: TitleRef; episode: string }) {
  const { href, newTab } = bifrostHref(target);
  return (
    <a
      className="ep-play"
      href={href}
      target={newTab ? '_blank' : undefined}
      rel="noopener noreferrer"
      aria-label={`Play ${episode} in ${target.service.name}`}
      onClick={(e) => {
        if (crossBifrost(target, title, true)) e.preventDefault();
      }}
    >
      <PlayIcon />
    </a>
  );
}
