import { bifrostHref, crossBifrost, type BifrostTarget } from '../lib/bifrost';
import { useRatings, useWatchlist, type TitleRef } from '../lib/store';
import { CheckIcon, PlayIcon, PlusIcon, ThumbDownIcon, ThumbUpIcon } from './Icons';

/** The Bifrost button: opens the title in its streaming service's own app. */
export function BifrostButton({ target, title, label }: { target: BifrostTarget; title: TitleRef; label?: string }) {
  const { href, newTab } = bifrostHref(target);
  return (
    <a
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
    </a>
  );
}

export function WatchButton({ title }: { title: TitleRef }) {
  const watch = useWatchlist();
  const on = watch.has(title.key);
  return (
    <button className={`ghost-btn${on ? ' on' : ''}`} onClick={() => watch.toggle(title)} aria-pressed={on}>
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
