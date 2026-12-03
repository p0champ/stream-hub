import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { bifrostTargets } from '../lib/bifrost';
import { visions, type Vision } from '../lib/odin';
import { itemKey, useSettings } from '../lib/store';
import { availability, exactLinks, img } from '../lib/tmdb';
import { BifrostButton, Thumbs, WatchButton } from './Actions';
import { CloseIcon, EyeIcon, RefreshIcon } from './Icons';
import type { BifrostTarget } from '../lib/bifrost';

function VisionCard({ v, onNext, onClose }: { v: Vision; onNext: () => void; onClose: () => void }) {
  const [settings] = useSettings();
  const [target, setTarget] = useState<BifrostTarget>();
  const t = v.title;
  const ref = { key: itemKey(t.type, t.id), id: t.id, type: t.type, title: t.title, poster: t.poster, year: t.year };
  useEffect(() => {
    let live = true;
    availability(t.type, t.id, { year: t.year }).then((a) => {
      if (!live) return;
      setTarget(bifrostTargets(t.title, a, settings.services, {})[0]);
      exactLinks(t.type, t.id, t.title).then((links) => live && setTarget(bifrostTargets(t.title, a, settings.services, links)[0]));
    });
    return () => {
      live = false;
    };
  }, [t.type, t.id, t.title, settings.services, settings.region]);

  // Focus starts on Bifrost (not on Close), so OK on a remote or Enter goes to the film.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (target) box.current?.querySelector<HTMLElement>('.bifrost')?.focus({ preventScroll: true });
  }, [!!target]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="vision" ref={box}>
      <div className="vision-top">
      <Link to={`/title/${t.type}/${t.id}`} className="vision-poster" onClick={onClose}>
        {t.poster && <img src={img(t.poster, 'w342')!} alt="" />}
      </Link>
      <div className="vision-body">
        <p className="vision-reason">{v.reason}</p>
        <h3 className="vision-title">{t.title}</h3>
        <p className="muted small">
          {[t.year, t.rating ? `★ ${t.rating.toFixed(1)}` : null, v.services.map((s) => s.name).join(', ')].filter(Boolean).join(' · ')}
        </p>
        {t.overview && <p className="vision-overview">{t.overview}</p>}
      </div>
      </div>
      <div className="vision-footer">
        <div className="vision-actions">
          {target && <BifrostButton target={target} title={ref} showService />}
          <WatchButton title={ref} />
        </div>
        <div className="vision-foot">
          <Thumbs title={ref} />
          <button className="ghost-btn small" onClick={onNext}>
            <RefreshIcon />
            Another vision
          </button>
        </div>
      </div>
    </div>
  );
}

export function OdinsEye({ placement = 'top' }: { placement?: 'top' | 'nav' }) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<Vision[]>();
  const [index, setIndex] = useState(0);
  const [error, setError] = useState<string>();
  const [settings] = useSettings();
  const dialog = useRef<HTMLDialogElement>(null);

  const show = () => {
    setOpen(true);
    setList(undefined);
    setIndex(0);
    setError(undefined);
    visions(settings.services).then(setList, (e: Error) => setError(e.message));
  };

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  // Other parts of the app can ask Odin's Eye to open (only the instance visible at this width answers).
  useEffect(() => {
    const onAsk = () => {
      const phone = window.matchMedia('(max-width: 820px)').matches;
      if (phone === (placement === 'nav')) show();
    };
    window.addEventListener('ygg:odin', onAsk);
    return () => window.removeEventListener('ygg:odin', onAsk);
  });

  const v = list?.[index];
  return (
    <>
      {placement === 'top' ? (
        <button className="odin-btn" onClick={show} aria-label="Odin’s Eye: recommend a film">
          <EyeIcon />
          <span className="odin-label">Odin’s Eye</span>
        </button>
      ) : (
        <button className="odin-nav" onClick={show} aria-label="Odin’s Eye: recommend a film">
          <span className="odin-nav-orb">
            <EyeIcon />
          </span>
          <span>Odin’s Eye</span>
        </button>
      )}
      {createPortal(
      <dialog
        ref={dialog}
        className="odin-dialog"
        onClose={() => setOpen(false)}
        onClick={(e) => e.target === dialog.current && setOpen(false)}
        aria-label="Odin’s Eye"
      >
        <div className="odin-panel">
          <header className="odin-head">
            <span className="cinzel-label">
              <EyeIcon /> Odin’s Eye
            </span>
            <button className="icon-btn" onClick={() => setOpen(false)} aria-label="Close">
              <CloseIcon />
            </button>
          </header>
          {error && <p className="error">{error}</p>}
          {!list && !error && (
            <div className="odin-seeing">
              <div className="odin-orb" />
              <p className="muted">Odin looks across your realms…</p>
            </div>
          )}
          {list && !v && <p className="muted">Odin sees nothing new right now. Rate a few titles to sharpen his sight.</p>}
          {v && (
            <VisionCard
              key={v.title.id}
              v={v}
              onNext={() => setIndex((i) => (i + 1) % list!.length)}
              onClose={() => setOpen(false)}
            />
          )}
        </div>
      </dialog>,
        document.body,
      )}
    </>
  );
}
