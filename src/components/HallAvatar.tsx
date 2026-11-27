import { hallAvatar, type Hall } from '../lib/store';
import { img } from '../lib/tmdb';

/** A Hall's picture (or its initial) inside its coloured ring. */
export function HallAvatar({ hall, className }: { hall: Hall; className: string }) {
  const a = hallAvatar(hall);
  const src = a ? (a.startsWith('data:') ? a : img(a, 'w342')) : null;
  return (
    <span className={`${className}${src ? ' has-photo' : ''}`} style={{ ['--hall' as string]: hall.color }}>
      {src ? <img src={src} alt="" /> : hall.name.slice(0, 1).toUpperCase()}
    </span>
  );
}
