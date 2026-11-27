import { crossBifrost, type BifrostTarget } from '../lib/bifrost';
import { useRatings, useWatchlist, type TitleRef } from '../lib/store';
import { CheckIcon, PlayIcon, PlusIcon, ThumbDownIcon, ThumbUpIcon } from './Icons';

/** The Bifrost button: opens the title in its streaming service's own app. */
export function BifrostButton({ target, title, label }: { target: BifrostTarget; title: TitleRef; label?: string }) {
  return (
    <a
      className="bifrost"
      href={target.url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => {
        e.preventDefault();
        crossBifrost(target, title);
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
