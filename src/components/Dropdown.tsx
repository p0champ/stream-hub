import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckIcon, ChevronDownIcon } from './Icons';

interface Option<T> {
  value: T;
  label: string;
  /** A service's colour, shown as a dot before its name. */
  dot?: string;
}

/**
 * A small, styled menu in place of the native <select>. The menu floats above everything (portal).
 * With `isSelected` it lets several options be picked (the menu stays open); `display` is then the button's text.
 */
export function Dropdown<T extends string | number>({
  value,
  options,
  onChange,
  label,
  isSelected,
  display,
}: {
  value: T;
  options: Option<T>[];
  onChange: (v: T) => void;
  label: string;
  isSelected?: (v: T) => boolean;
  display?: string;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0, minWidth: 0 });
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLUListElement>(null);
  const current = options.find((o) => o.value === value) ?? options[0];
  const selected = (v: T) => (isSelected ? isSelected(v) : v === value);
  const text = display ?? current?.label;

  useEffect(() => {
    if (!open) return;
    const r = button.current!.getBoundingClientRect();
    setPos({ top: r.bottom + 6, left: Math.min(r.left, window.innerWidth - Math.max(r.width, 200) - 12), minWidth: r.width });
    const close = (e: Event) => {
      if (!menu.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        button.current?.focus();
      }
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('scroll', close, true);
    document.addEventListener('keydown', esc);
    requestAnimationFrame(() => menu.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus());
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('scroll', close, true);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  return (
    <>
      <button
        ref={button}
        className={`dd-btn${open ? ' open' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${label}: ${text}`}
        onClick={() => setOpen(!open)}
      >
        <span>{text}</span>
        <ChevronDownIcon />
      </button>
      {open &&
        createPortal(
          <ul
            ref={menu}
            className="dd-menu"
            role="listbox"
            aria-label={label}
            aria-multiselectable={isSelected ? true : undefined}
            style={{ top: pos.top, left: pos.left, minWidth: pos.minWidth }}
          >
            {options.map((o) => (
              <li key={String(o.value)}>
                <button
                  role="option"
                  aria-selected={selected(o.value)}
                  onClick={() => {
                    onChange(o.value);
                    if (isSelected) return;
                    setOpen(false);
                    button.current?.focus();
                  }}
                >
                  <span className="dd-label">
                    {o.dot && <span className="svc-dot" style={{ background: o.dot }} />}
                    {o.label}
                  </span>
                  {selected(o.value) && <CheckIcon />}
                </button>
              </li>
            ))}
          </ul>,
          document.body,
        )}
    </>
  );
}
