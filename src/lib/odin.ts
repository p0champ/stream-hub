import { getRatings, getRecent, getWatchlist, itemKey, type TitleRef } from './store';
import type { ServiceId } from './services';
import { discover, genres, onMyServices, recommendationsFor, type Title } from './tmdb';
import { providerIdsFor } from './services';

// Odin's Eye: one film recommendation for the current Hall.
// Signals, strongest first: thumbs up/down (±3), titles crossed via Bifrost (1.5), Heimdall's Watch (1).

export interface Vision {
  title: Title;
  services: import('./services').Service[];
  reason: string;
}

interface Seed {
  ref: TitleRef;
  weight: number;
}

function seeds(): Seed[] {
  const byKey = new Map<string, Seed>();
  const add = (ref: TitleRef, w: number) => {
    const s = byKey.get(ref.key);
    if (s) s.weight += w;
    else byKey.set(ref.key, { ref, weight: w });
  };
  for (const r of Object.values(getRatings())) add(r, r.value * 3);
  for (const r of getRecent()) add(r, 1.5);
  for (const w of getWatchlist()) add(w, 1);
  return [...byKey.values()];
}

/** Everything Odin's Eye should not suggest again: already rated, crossed or saved. */
function known(): Set<string> {
  return new Set([...Object.keys(getRatings()), ...getRecent().map((r) => r.key), ...getWatchlist().map((w) => w.key)]);
}

/**
 * Ranked film candidates on the user's services. Positive seeds lend their weight to the films TMDB
 * recommends for them, negative seeds subtract it, and genres the Hall likes add a smaller boost.
 */
export async function visions(mine: ServiceId[]): Promise<Vision[]> {
  const all = seeds();
  const positive = all.filter((s) => s.weight > 0).sort((a, b) => b.weight - a.weight).slice(0, 8);
  const negative = all.filter((s) => s.weight < 0).slice(0, 6);
  const skip = known();

  const scores = new Map<string, { title: Title; score: number; because: Seed; best: number }>();
  const genreScore = new Map<number, number>();

  const lists = await Promise.all(
    [...positive, ...negative].map(async (s) => ({ seed: s, recs: await recommendationsFor(s.ref.type, s.ref.id).catch(() => []) })),
  );
  for (const { seed, recs } of lists) {
    recs.forEach((t, rank) => {
      // Earlier recommendations are closer matches.
      const w = seed.weight * (1 - rank / 40);
      for (const g of t.genreIds) genreScore.set(g, (genreScore.get(g) ?? 0) + w * 0.15);
      if (t.type !== 'movie') return;
      const key = itemKey(t.type, t.id);
      if (skip.has(key)) return;
      const entry = scores.get(key) ?? { title: t, score: 0, because: seed, best: 0 };
      entry.score += w;
      if (w > entry.best) Object.assign(entry, { best: w, because: seed });
      scores.set(key, entry);
    });
  }

  let ranked = [...scores.values()]
    .map((e) => ({ ...e, score: e.score + e.title.genreIds.reduce((sum, g) => sum + (genreScore.get(g) ?? 0), 0) }))
    .filter((e) => e.score > 0)
    .sort((a, b) => b.score - a.score);

  // Nothing to go on yet: start from acclaimed films on the user's services, in their favourite genres if known.
  if (ranked.length < 5) {
    const favourite = [...genreScore.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    const movieGenres = await genres('movie').catch(() => []);
    const genre = movieGenres.some((g) => g.id === favourite) ? favourite : undefined;
    const top = await discover({ type: 'movie', providers: providerIdsFor(mine), sort: 'top', genre });
    ranked = ranked.concat(
      top.items
        .filter((t) => !skip.has(itemKey('movie', t.id)))
        .sort(() => Math.random() - 0.5)
        .map((t) => ({ title: t, score: 0, best: 0, because: { ref: { key: '', id: 0, type: 'movie', title: '', poster: null, year: '' }, weight: 0 } })),
    );
  }

  const available = await onMyServices(
    ranked.slice(0, 24).map((r) => r.title),
    mine,
  );
  return available.map((t) => {
    const e = ranked.find((r) => r.title.id === t.id)!;
    return {
      title: t,
      services: t.services,
      reason: e.because.ref.title
        ? `Because you ${e.because.weight >= 3 ? 'liked' : e.because.weight > 1 ? 'watched' : 'saved'} ${e.because.ref.title}`
        : 'Acclaimed, and waiting in your realms',
    };
  });
}
