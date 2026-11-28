// TV mode: running inside the Yggdrasil Google TV app (or with ?tv=1 for testing).
// Adds arrow-key (D-pad) navigation, Back handling, and hands Bifrost links to the native app.

interface TvBridge {
  open: (json: string) => void;
  /** TV app 2 and later. */
  version?: () => number;
  buttonState?: () => 'off' | 'installed' | 'on';
  setUpButton?: () => void;
  checkForUpdates?: () => void;
}

declare global {
  interface Window {
    YggdrasilTV?: TvBridge;
    __yggBack?: () => boolean;
    /** Set by the Windows and Mac app. */
    __YGG_DESKTOP?: boolean;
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
  if (el.closest('[aria-hidden="true"], .bottom-nav')) return false;
  return typeof el.checkVisibility === 'function' ? el.checkVisibility({ visibilityProperty: true }) : true;
}

/**
 * Candidates inside an open dialog if there is one, otherwise the whole page. Rows of posters far off screen are
 * left out without measuring their posters (they skip rendering until they come near, see .row-scroll).
 */
function candidates(from?: Element | null): HTMLElement[] {
  const scope = document.querySelector('dialog[open]') ?? document.querySelector('.gate') ?? document.body;
  const near = new Map<Element, boolean>();
  const margin = innerHeight * 1.5;
  // Measured from the focused element (which may be far from the top while a held key outruns the scrolling).
  const at = from?.getBoundingClientRect() ?? new DOMRect(0, 0, innerWidth, innerHeight);
  const home = from?.closest('.row-scroll');
  const inReach = (el: Element) => {
    if (el === from) return true;
    const row = el.closest('.row-scroll');
    if (!row || row === home) return true;
    let ok = near.get(row);
    if (ok === undefined) {
      const r = row.getBoundingClientRect();
      ok = r.bottom > at.top - margin && r.top < at.bottom + margin;
      near.set(row, ok);
    }
    return ok;
  };
  return [...scope.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => inReach(el) && (el === from || visible(el)));
}

type Dir = 'left' | 'right' | 'up' | 'down';

interface Box {
  el: HTMLElement;
  r: DOMRect;
}

/** The best element in the pressed direction among these boxes, or null. */
function nearest(dir: Dir, c: DOMRect, boxes: Box[]): HTMLElement | null {
  const cx = c.left + c.width / 2;
  const cy = c.top + c.height / 2;
  let best: HTMLElement | null = null;
  let bestScore = Infinity;
  for (const { el, r } of boxes) {
    const ok =
      dir === 'left' ? r.right <= c.left + 4 : dir === 'right' ? r.left >= c.right - 4 : dir === 'up' ? r.bottom <= c.top + 4 : r.top >= c.bottom - 4;
    if (!ok) continue;
    const dx = r.left + r.width / 2 - cx;
    const dy = r.top + r.height / 2 - cy;
    // Prefer elements straight ahead; penalise sideways distance.
    const along = dir === 'left' || dir === 'right' ? Math.abs(dx) : Math.abs(dy);
    const across = dir === 'left' || dir === 'right' ? Math.abs(dy) : Math.abs(dx);
    const score = along + across * 2.2;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }
  return best;
}

/**
 * Spatial navigation: the nearest focusable element in the pressed direction.
 * Up and down move between rows of the page first: the top bar is reached only from the top of the page, so Up on
 * the first poster of a row goes to the row above even when that row has scrolled out of sight. Within the next
 * row, the poster that is on screen is preferred over ones scrolled off to the side.
 */
function move(dir: Dir, held = false) {
  const current = document.activeElement as HTMLElement | null;
  const all = candidates(current);
  const behavior: ScrollBehavior = held ? 'auto' : 'smooth';
  if (!current || current === document.body || !all.includes(current)) {
    all[0]?.focus();
    return;
  }
  // Along a row of posters, the next poster is simply the next one in the row: no need to measure the page.
  // At either end of the row, Left/Right do nothing (like Apple TV), instead of jumping to another row.
  if ((dir === 'left' || dir === 'right') && current.matches('.row-scroll > *')) {
    const next = (dir === 'right' ? current.nextElementSibling : current.previousElementSibling) as HTMLElement | null;
    if (next?.matches(FOCUSABLE)) {
      next.focus({ preventScroll: true });
      next.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior });
    }
    return;
  }
  const c = current.getBoundingClientRect();
  const boxes: Box[] = [];
  for (const el of all) {
    if (el === current || current.contains(el) || el.contains(current)) continue;
    boxes.push({ el, r: el.getBoundingClientRect() });
  }
  let best: HTMLElement | null = null;
  const inBar = !!current.closest('.topbar');
  if ((dir === 'up' || dir === 'down') && !inBar) {
    const page = boxes.filter((b) => !b.el.closest('.topbar'));
    const onScreen = page.filter((b) => b.r.right > 0 && b.r.left < innerWidth);
    best = nearest(dir, c, onScreen) ?? nearest(dir, c, page);
  }
  if (!best && dir === 'up' && !inBar) {
    // Leaving the page for the top bar: go to the current page's tab, not whatever happens to be nearest.
    best = document.querySelector<HTMLElement>('.top-nav a.active') ?? document.querySelector<HTMLElement>('.top-nav a');
  }
  best ??= nearest(dir, c, boxes);
  if (best) {
    best.focus({ preventScroll: true });
    reveal(best, dir === 'up' || dir === 'down', behavior);
  }
}

/**
 * Scrolls the focused element into view. Moving between rows brings the whole row (with its heading) to the top;
 * the featured title at the top of Home brings back the top of the page.
 */
function reveal(el: HTMLElement, vertical: boolean, behavior: ScrollBehavior) {
  if (el.closest('.topbar')) return;
  if (vertical && el.closest('.hero')) {
    window.scrollTo({ top: 0, behavior });
    return;
  }
  const row = vertical ? el.closest('section.row') : null;
  if (vertical && !row && el.getBoundingClientRect().top + window.scrollY < innerHeight * 0.75) {
    // Near the top of the page (a page title, filters, the first row of a grid): show the page from its top.
    window.scrollTo({ top: 0, behavior });
    return;
  }
  el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior });
  row?.scrollIntoView({ block: 'start', behavior });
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
        // A held key repeats quickly: scroll instantly then, so the page keeps up with the focus.
        move(dir, e.repeat);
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
    for (const sel of ['dialog[open] .bifrost', '.gate .hall', 'main .bifrost', 'main .card', 'main button, main a[href], main input', '.top-nav a.active', '.top-nav a']) {
      const el = document.querySelector<HTMLElement>(sel);
      if (el && visible(el)) {
        if (el === active) return;
        el.focus({ preventScroll: true });
        if (!sel.includes('.gate')) el.scrollIntoView({ block: 'nearest' });
        provisional = sel.startsWith('.top-nav') ? el : null;
        return;
      }
    }
  };
  new MutationObserver(() => requestAnimationFrame(settle)).observe(document.body, { childList: true, subtree: true });
  settle();
  // The top bar floats over the page and slides away while you browse further down; it comes back at the top of
  // the page or when focus goes up into it.
  const bar = () => {
    const away = !document.activeElement?.closest('.topbar') && window.scrollY > 40;
    document.documentElement.classList.toggle('bar-away', away);
  };
  document.addEventListener('focusin', bar);
  window.addEventListener('scroll', bar, { passive: true });
}
