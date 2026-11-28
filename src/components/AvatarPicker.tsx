import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { DEFAULT_HALLS, hallAvatar, useHalls, type Hall } from '../lib/store';
import { img, search, type Title } from '../lib/tmdb';
import { useAsync } from '../lib/useAsync';
import { CloseIcon, SearchIcon } from './Icons';

async function picturesFor(t: Title): Promise<string[]> {
  const res = await fetch(`/api/tmdb?path=/${t.type}/${t.id}/images&include_image_language=en,null`);
  const data = (await res.json()) as { posters?: { file_path: string }[]; backdrops?: { file_path: string }[] };
  return [...(data.posters ?? []).slice(0, 12), ...(data.backdrops ?? []).slice(0, 12)].map((p) => p.file_path);
}

/** Turns an uploaded photo into a small square picture that syncs quickly. */
function shrink(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const im = new Image();
      im.onload = () => {
        const size = 256;
        const s = Math.min(im.width, im.height);
        const c = document.createElement('canvas');
        c.width = size;
        c.height = size;
        c.getContext('2d')!.drawImage(im, (im.width - s) / 2, (im.height - s) / 2, s, s, 0, 0, size, size);
        resolve(c.toDataURL('image/jpeg', 0.82));
      };
      im.onerror = reject;
      im.src = reader.result as string;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

/** Choose a Hall's picture: from any film or series, or an uploaded photo. */
export function AvatarPicker({ hall, onClose }: { hall: Hall; onClose: () => void }) {
  const { setAvatar } = useHalls();
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<Title | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const results = useAsync(() => (query.trim().length > 1 ? search(query.trim()) : Promise.resolve([])), [query]);
  const pictures = useAsync(() => (picked ? picturesFor(picked) : Promise.resolve([])), [picked?.type, picked?.id]);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  const original = DEFAULT_HALLS.find((d) => d.id === hall.id)?.avatar ?? null;

  const choose = (avatar: string | null) => {
    setAvatar(hall.id, avatar);
    onClose();
  };

  return createPortal(
    <dialog ref={dialog} className="odin-dialog avatar-dialog" onClose={onClose} aria-label={`Picture for ${hall.name}`}>
      <div className="odin-panel">
        <header className="odin-head">
          <span className="cinzel-label">{hall.name}’s picture</span>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <CloseIcon />
          </button>
        </header>
        {!picked ? (
          <>
            <form className="search-field" role="search" onSubmit={(e) => e.preventDefault()}>
              <SearchIcon />
              <input autoFocus type="search" placeholder="A film or series you love" aria-label="Search films and series" value={query} onChange={(e) => setQuery(e.target.value)} />
            </form>
            <div className="avatar-results">
              {results.data?.slice(0, 12).map((t) => (
                <button key={`${t.type}:${t.id}`} className="avatar-title" onClick={() => setPicked(t)}>
                  {t.poster ? <img src={img(t.poster, 'w185')!} alt="" /> : <span className="poster-fallback">{t.title}</span>}
                  <span>{t.title}</span>
                </button>
              ))}
            </div>
            <div className="avatar-actions">
              <button className="ghost-btn" onClick={() => file.current?.click()}>
                Upload a photo
              </button>
              {original && hallAvatar(hall) !== original && (
                <button className="text-btn" onClick={() => choose(original)}>
                  Back to the original picture
                </button>
              )}
              {hall.avatar !== null && (
                <button className="text-btn" onClick={() => choose(null)}>
                  Use the initial instead
                </button>
              )}
              <input
                ref={file}
                type="file"
                accept="image/*"
                hidden
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (f) choose(await shrink(f));
                }}
              />
            </div>
          </>
        ) : (
          <>
            <button className="text-btn" onClick={() => setPicked(null)}>
              ‹ {picked.title}
            </button>
            <div className="avatar-grid">
              {pictures.loading && <p className="muted">Finding pictures…</p>}
              {pictures.data?.map((p) => (
                <button key={p} className="avatar-option" onClick={() => choose(p)} aria-label="Use this picture">
                  <img src={img(p, 'w342')!} alt="" loading="lazy" />
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </dialog>,
    document.body,
  );
}
