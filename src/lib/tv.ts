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

// Elements taken out of the focus order (tabindex="-1") are left out here too.
const NOT_SKIPPED = ':not([tabindex="-1"])';
const FOCUSABLE = [`a[href]${NOT_SKIPPED}`, `button:not([disabled])${NOT_SKIPPED}`, `input${NOT_SKIPPED}`, `select${NOT_SKIPPED}`, `[tabindex]${NOT_SKIPPED}`].join(', ');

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

/**
 * The best element in the pressed direction among these boxes, or null. Up and Down first take the nearest band
 * of elements (the next line of the page), then the one closest across within it, so Up and Down retrace the same
 * path; Left and Right weigh distance ahead against distance sideways.
 */
function nearest(dir: Dir, c: DOMRect, boxes: Box[]): HTMLElement | null {
  const cx = c.left + c.width / 2;
  const cy = c.top + c.height / 2;
  const ahead = boxes.filter(({ r }) =>
    dir === 'left' ? r.right <= c.left + 4 : dir === 'right' ? r.left >= c.right - 4 : dir === 'up' ? r.bottom <= c.top + 4 : r.top >= c.bottom - 4,
  );
  if (dir === 'up' || dir === 'down') {
    const gap = ({ r }: Box) => (dir === 'down' ? r.top - c.bottom : c.top - r.bottom);
    const min = Math.min(...ahead.map(gap));
    const band = ahead.filter((b) => gap(b) <= min + 12);
    let pick: HTMLElement | null = null;
    let across = Infinity;
    for (const { el, r } of band) {
      // Horizontal distance: zero when they overlap, else the space between them.
      const d = Math.max(0, r.left - c.right, c.left - r.right) + Math.abs(r.left + r.width / 2 - cx) * 0.01;
      if (d < across) {
        across = d;
        pick = el;
      }
    }
    return pick;
  }
  let best: HTMLElement | null = null;
  let bestScore = Infinity;
  for (const { el, r } of ahead) {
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
  // A title's description (a focus stop on the TV so it can be read in full): to the top of the screen.
  if (el.matches('.title-about')) {
    el.scrollIntoView({ block: 'start', behavior });
    return;
  }
  // Grids (Realms, Heimdall's Watch, search results): the first row sits under the filters, with the page title
  // scrolled away; any later row comes to the top. Whole rows with their captions are always on screen.
  const item = vertical ? el.closest<HTMLElement>('.grid > *') : null;
  if (item) {
    const grid = item.parentElement!;
    const first = item.offsetTop === (grid.firstElementChild as HTMLElement).offsetTop;
    const above = first ? document.querySelector('main .filter-bar, main .search-field') : null;
    if (first && !above) window.scrollTo({ top: 0, behavior });
    else (above ?? item).scrollIntoView({ block: 'start', behavior });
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
    // Back to a page you left by opening a title: return to that very poster, like Apple TV.
    if (restore()) return;
    // In priority order: a Hall to choose, the Bifrost button, the first poster, then the navigation.
    for (const sel of [
      'dialog[open] .bifrost',
      '.gate .hall',
      'main .bifrost',
      'main .card',
      `main button${NOT_SKIPPED}, main a[href]${NOT_SKIPPED}, main input${NOT_SKIPPED}`,
      '.top-nav a.active',
      '.top-nav a',
    ]) {
      const el = document.querySelector<HTMLElement>(sel);
      if (el && visible(el)) {
        if (el === active) return;
        el.focus({ preventScroll: true });
        if (!sel.includes('.gate')) reveal(el, true, 'auto');
        provisional = sel.startsWith('.top-nav') ? el : null;
        return;
      }
    }
  };

  // Where focus was when a page was left by opening a title: the poster and its row, per history entry.
  type Place = { href: string; row: string | null; y: number; waiting?: boolean };
  const places = new Map<string, Place>();
  const entry = () => (history.state as { key?: string } | null)?.key ?? location.pathname + location.search;
  document.addEventListener(
    'click',
    (e) => {
      const card = (e.target as Element | null)?.closest?.('main a.card[href]');
      if (!card) return;
      const row = card.closest('section.row')?.querySelector('h2')?.textContent ?? null;
      places.set(entry(), { href: card.getAttribute('href')!, row, y: window.scrollY });
    },
    true,
  );
  /** Focuses the poster this page was left from, once it has loaded. True while that is being done. */
  const restore = (): boolean => {
    const key = entry();
    const place = places.get(key);
    if (!place) return false;
    const rows = [...document.querySelectorAll('main section.row')].filter((r) => r.querySelector('h2')?.textContent === place.row);
    const scopes: ParentNode[] = [...rows, document.querySelector('main') ?? document];
    const card = scopes.map((sc) => sc.querySelector<HTMLElement>(`a.card[href="${CSS.escape(place.href)}"]`)).find(Boolean);
    if (card) {
      places.delete(key);
      card.focus({ preventScroll: true });
      reveal(card, true, 'auto');
      provisional = null;
      // Rows above may still be loading and push it down: keep it in place until the page has settled
      // (unless the remote has moved on).
      for (const t of [250, 700, 1500]) window.setTimeout(() => document.activeElement === card && reveal(card, true, 'auto'), t);
      return true;
    }
    // Its row is still loading: wait for it, but not for ever; then the page where it was, and the usual focus.
    if (!place.waiting) {
      place.waiting = true;
      window.setTimeout(() => {
        if (places.get(key) !== place) return;
        places.delete(key);
        if (entry() !== key) return;
        window.scrollTo(0, place.y);
        settle();
      }, 4000);
    }
    return true;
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
