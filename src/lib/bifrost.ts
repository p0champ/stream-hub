import { SERVICES, type Service, type ServiceId } from './services';
import { markOpened, type TitleRef } from './store';
import { tvOpen } from './tv';
import type { Availability } from './tmdb';

// Bifrost: the bridge from Yggdrasil into a streaming service's own app.

export interface BifrostTarget {
  service: Service;
  url: string;
  /** True when the link goes straight to the title, false when it opens the service's search. */
  exact: boolean;
  /** The title's own page in the service, when known (some TV apps open that reliably, but not play links). */
  page?: string;
}

/** app.primevideo.com isn't confirmed as an iOS app link; www.primevideo.com/detail/<id> is. */
function normalise(url: string | undefined): string | undefined {
  if (!url) return url;
  try {
    const u = new URL(url);
    const gti = u.hostname === 'app.primevideo.com' ? u.searchParams.get('gti') : null;
    return gti ? `https://www.primevideo.com/detail/${gti}${u.searchParams.get('action') === 'play' ? '?autoplay=1' : ''}` : url;
  } catch {
    return url;
  }
}

/** Where Bifrost can take the user, best first: last service used, then exact links. */
export function bifrostTargets(
  title: string,
  a: Availability,
  mine: ServiceId[],
  wikidata: Partial<Record<ServiceId, string>>,
  lastService?: ServiceId,
): BifrostTarget[] {
  return SERVICES.filter((s) => mine.includes(s.id) && a.streaming.some((p) => s.providerIds.includes(p.id)))
    .map((service) => {
      const c = a.services[service.id];
      // Disney+ "play" links reuse the title's page ID and can start a different film, so Disney+ always
      // opens the title page. Other services' play links carry their own, matching IDs.
      const play = service.id === 'disney' ? undefined : c?.play;
      const page = normalise(c?.link ?? wikidata[service.id]);
      const exact = normalise(play ?? undefined) ?? page;
      return { service, url: exact ?? service.searchUrl(title), exact: !!exact, page };
    })
    .sort(
      (x, y) =>
        Number(y.service.id === lastService) - Number(x.service.id === lastService) || Number(y.exact) - Number(x.exact),
    );
}

/* ---------- Opening the service's own app ----------
   Laptop: the website in a new tab.
   Android (phone, later TV): an intent:// link that opens the app, with the website as Chrome's fallback.
   iPhone in Safari: a plain same-tab tap on the service's https link, which iOS hands to the app.
   iPhone home-screen app: links can open in an in-app browser instead, so use the app's own link where one
   is known (iOS asks "Open in …?"), falling back to the website if the app didn't open. */

type Platform = 'desktop' | 'android' | 'ios' | 'ios-standalone' | 'tv';

export function platform(): Platform {
  if (window.YggdrasilTV) return 'tv';
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  if (ios) {
    const standalone = (navigator as Navigator & { standalone?: boolean }).standalone || matchMedia('(display-mode: standalone)').matches;
    return standalone ? 'ios-standalone' : 'ios';
  }
  return /Android/.test(ua) ? 'android' : 'desktop';
}

function androidIntent(webUrl: string, pkg: string): string {
  const u = new URL(webUrl);
  return `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=https;package=${pkg};S.browser_fallback_url=${encodeURIComponent(webUrl)};end`;
}

/** What the Bifrost link points at on this device, and whether it opens in a new tab. */
export function bifrostHref(target: BifrostTarget): { href: string; newTab: boolean } {
  switch (platform()) {
    case 'android':
      return target.service.androidPackage
        ? { href: androidIntent(target.url, target.service.androidPackage), newTab: false }
        : { href: target.url, newTab: false };
    case 'ios':
    case 'ios-standalone':
    case 'tv':
      return { href: target.url, newTab: false };
    default:
      return { href: target.url, newTab: true };
  }
}

/**
 * Netflix's Google TV app opens the title itself (and starts it) only when the link carries source=30;
 * without it, it just opens or resumes whatever was last watched (Home Assistant's tested TV docs, 2026).
 */
export function tvUrl(target: BifrostTarget): string {
  if (target.service.id === 'hbomax') return hboTvUrl(target);
  if (target.service.id !== 'netflix' || !target.exact) return target.url;
  try {
    const u = new URL(target.url);
    if (/^\/(title|watch)\//.test(u.pathname)) u.searchParams.set('source', '30');
    return u.toString();
  } catch {
    return target.url;
  }
}

/**
 * HBO Max's TV app opens a title from its page link, https://play.hbomax.com/movie/<id> or /show/<id>; its
 * web player's /video/watch/ links and other hosts (play.max.com, www.hbomax.com) are less certain there.
 */
export function hboTvUrl(target: BifrostTarget): string {
  const pick = target.page ?? target.url;
  try {
    const u = new URL(pick);
    if (/(^|\.)(hbomax|max)\.com$/.test(u.hostname) && /^\/(movie|show|mini-series)\/[0-9a-f-]{36}/.test(u.pathname)) {
      return `https://play.hbomax.com${u.pathname}`;
    }
  } catch {
    // fall through
  }
  return target.url;
}

/** Called from the user's tap. Returns true when it handled navigation itself. */
export function crossBifrost(target: BifrostTarget, title: TitleRef, fromLink = false): boolean {
  markOpened(title, target.service.id);
  const where = platform();
  // On the TV, the Yggdrasil TV app opens the service's own TV app.
  if (where === 'tv' && tvOpen(tvUrl(target), target.service.id)) return true;
  if (where === 'ios-standalone') {
    const app = target.service.iosAppUrl?.(new URL(target.url));
    if (app) {
      // If the app opens, the page goes to the background; if not, show the website after a moment.
      const fallback = window.setTimeout(() => {
        if (document.visibilityState === 'visible') location.href = target.url;
      }, 1600);
      document.addEventListener('visibilitychange', () => window.clearTimeout(fallback), { once: true });
      location.href = app;
      return true;
    }
  }
  if (fromLink) return false; // let the link's own navigation happen (keeps the user's tap intact)
  const { href, newTab } = bifrostHref(target);
  if (newTab) window.open(href, '_blank', 'noopener,noreferrer');
  else location.href = href;
  return true;
}
