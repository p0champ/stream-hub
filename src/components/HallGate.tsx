import { useState, type FormEvent } from 'react';
import { HALL_COLORS, useHalls } from '../lib/store';
import { TREE_VARIANT } from '../lib/treeChoice';
import { PlusIcon } from './Icons';
import { TreeIcon } from './WorldTree';

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
export const DOOR_MS = 1450;

function Door({ side }: { side: 'left' | 'right' }) {
  return (
    <div className={`door door-${side}`} aria-hidden>
      <div className="door-face">
        <div className="door-panel top" />
        <div className="door-panel bottom" />
        <div className="door-emblem">
          <TreeIcon variant={TREE_VARIANT} size={640} mono />
        </div>
        <div className="door-spill" />
        <div className="door-shade" />
      </div>
      <div className="door-edge" />
    </div>
  );
}

/** Choose-a-Hall screen. Picking a Hall swings the doors open into that Hall's home screen. */
export function HallGate({ onChosen, onEntered }: { onChosen: () => void; onEntered: () => void }) {
  const { halls, choose, add } = useHalls();
  const [phase, setPhase] = useState<'choose' | 'opening'>('choose');
  const [chosen, setChosen] = useState<string>();
  const [adding, setAdding] = useState(halls.length === 0);
  const [name, setName] = useState('');
  const [color, setColor] = useState<string>(HALL_COLORS[halls.length % HALL_COLORS.length]);

  const enter = (id: string) => {
    if (phase === 'opening') return;
    setChosen(id);
    choose(id);
    setPhase('opening');
    onChosen();
    window.setTimeout(onEntered, reducedMotion() ? 400 : DOOR_MS);
  };

  const create = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    enter(add(name, color).id);
  };

  return (
    <div className={`gate ${phase}`} role="dialog" aria-modal="true" aria-label="Choose your Hall">
      <Door side="left" />
      <Door side="right" />
      <div className="gate-seam" aria-hidden />
      <div className="gate-light" aria-hidden />

      <div className="gate-content">
        <p className="gate-brand">Yggdrasil</p>
        <h1 className="gate-title">{adding && !halls.length ? 'Raise your Hall' : 'Choose your Hall'}</h1>

        {!adding && (
          <div className="halls">
            {halls.map((h) => (
              <button key={h.id} className={`hall${chosen === h.id ? ' chosen' : ''}`} style={{ ['--hall' as string]: h.color }} onClick={() => enter(h.id)}>
                <span className="hall-ring">{h.name.slice(0, 1).toUpperCase()}</span>
                <span className="hall-name">{h.name}</span>
              </button>
            ))}
            <button className="hall add" onClick={() => setAdding(true)}>
              <span className="hall-ring">
                <PlusIcon />
              </span>
              <span className="hall-name">New Hall</span>
            </button>
          </div>
        )}

        {adding && (
          <form className="hall-form" onSubmit={create}>
            <label className="sr-only" htmlFor="hall-name">
              Name of the Hall
            </label>
            <input
              id="hall-name"
              autoFocus
              maxLength={20}
              placeholder="Whose Hall is this?"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <div className="swatches" role="radiogroup" aria-label="Hall colour">
              {HALL_COLORS.map((c) => (
                <button
                  type="button"
                  key={c}
                  role="radio"
                  aria-checked={color === c}
                  aria-label={`Colour ${c}`}
                  className={`swatch${color === c ? ' on' : ''}`}
                  style={{ background: c }}
                  onClick={() => setColor(c)}
                />
              ))}
            </div>
            <div className="hall-form-actions">
              {halls.length > 0 && (
                <button type="button" className="ghost-btn" onClick={() => setAdding(false)}>
                  Back
                </button>
              )}
              <button type="submit" className="bifrost" disabled={!name.trim()}>
                Enter
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
