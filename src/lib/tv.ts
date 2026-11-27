// TV mode: running inside the Yggdrasil Google TV app (or with ?tv=1 for testing).
// Adds arrow-key (D-pad) navigation, Back handling, and hands Bifrost links to the native app.

interface TvBridge {
  open: (json: string) => void;
}

declare global {
  interface Window {
    YggdrasilTV?: TvBridge;
    __yggBack?: () => boolean;
  }
}

export function isTv(): boolean {
  try {
    if (new URLSearchParams(location.search).get('tv') === '1') sessionStorage.setItem('ygg.tv', '1');
    return !!window.YggdrasilTV || /YggdrasilTV/.test(navigator.userAgent) || sessionStorage.getItem('ygg.tv') === '1';
  } catch {
    return !!window.YggdrasilTV;
  }
}

/** Ask the TV app to open a title in the streaming service's own TV app. */
export function tvOpen(url: string, service: string): boolean {
  if (!window.YggdrasilTV) return false;
  window.YggdrasilTV.open(JSON.stringify({ url, service }));
  return true;
}

const FOCUSABLE = 'a[href], button:not([disabled]), input, select, [tabindex]:not([tabindex="-1"])';

function visible(el: Element) {
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  const s = getComputedStyle(el);
  return s.visibility !== 'hidden' && s.display !== 'none' && !el.closest('[aria-hidden="true"], .bottom-nav');
}

/** Candidates inside an open dialog if there is one, otherwise the whole page. */
function candidates(): HTMLElement[] {
  const scope = document.querySelector('dialog[open]') ?? document.querySelector('.gate') ?? document.body;
  return [...scope.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(visible);
}

/** Spatial navigation: the nearest focusable element in the pressed direction. */
function move(dir: 'left' | 'right' | 'up' | 'down') {
  const all = candidates();
  const current = document.activeElement as HTMLElement | null;
  if (!current || current === document.body || !all.includes(current)) {
    all[0]?.focus();
    return;
  }
  const c = current.getBoundingClientRect();
  const cx = c.left + c.width / 2;
  const cy = c.top + c.height / 2;
  let best: HTMLElement | null = null;
  let bestScore = Infinity;
  for (const el of all) {
    if (el === current || current.contains(el) || el.contains(current)) continue;
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const dx = x - cx;
    const dy = y - cy;
    const ok =
      dir === 'left' ? r.right <= c.left + 4 : dir === 'right' ? r.left >= c.right - 4 : dir === 'up' ? r.bottom <= c.top + 4 : r.top >= c.bottom - 4;
    if (!ok) continue;
    // Prefer elements straight ahead; penalise sideways distance.
    const along = dir === 'left' || dir === 'right' ? Math.abs(dx) : Math.abs(dy);
    const across = dir === 'left' || dir === 'right' ? Math.abs(dy) : Math.abs(dx);
    const score = along + across * 2.2;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }
  if (best) {
    best.focus({ preventScroll: true });
    best.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' });
  }
}

/** Back on the remote: close what's open, else go back a page. Returns false when there's nothing to go back to. */
function back(): boolean {
  const dialog = document.querySelector<HTMLDialogElement>('dialog[open]');
  if (dialog) {
    dialog.close();
    return true;
  }
  const menu = document.querySelector('.dd-menu, .hall-popover');
  if (menu) {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    return true;
  }
  if (location.pathname !== '/' || history.length > 1) {
    if (location.pathname === '/') return false;
    history.back();
    return true;
  }
  return false;
}

export function startTvMode() {
  document.documentElement.classList.add('tv');
  window.__yggBack = back;
  document.addEventListener(
    'keydown',
    (e) => {
      const typing = (e.target as HTMLElement)?.tagName === 'INPUT';
      const map: Record<string, 'left' | 'right' | 'up' | 'down'> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
      const dir = map[e.key];
      if (dir && !(typing && (dir === 'left' || dir === 'right'))) {
        e.preventDefault();
        move(dir);
      }
    },
    true,
  );
  // Put focus somewhere sensible whenever the page changes and nothing is focused.
  // Focus chosen automatically on the navigation is provisional: once the page's content loads, it moves there.
  let provisional: Element | null = null;
  const settle = () => {
    const active = document.activeElement;
    if (active && active !== document.body && active !== provisional) return;
    // In priority order: a Hall to choose, the Bifrost button, the first poster, then the navigation.
    for (const sel of ['dialog[open] .bifrost', '.gate .hall', 'main .bifrost', 'main .card', '.top-nav a']) {
      const el = document.querySelector<HTMLElement>(sel);
      if (el && visible(el)) {
        if (el === active) return;
        el.focus({ preventScroll: true });
        if (!sel.includes('.gate')) el.scrollIntoView({ block: 'nearest' });
        provisional = sel === '.top-nav a' ? el : null;
        return;
      }
    }
  };
  new MutationObserver(() => requestAnimationFrame(settle)).observe(document.body, { childList: true, subtree: true });
  settle();
}
