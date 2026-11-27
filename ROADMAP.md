# Stream Hub roadmap

Requirements from the owner, with what is and isn't possible. Most important first.

## 1. Play instantly (important)

**Wanted:** tapping Play in Stream Hub opens the streaming service and the video starts playing right away,
with nothing else to tap in that service.

**Status:** partly done, at no cost. Play buttons now link straight to the title when a free exact ID is known,
and otherwise say "Find in …" and open the service's search.

**Free ways to get exact links (brainstorm, Nov 2026):**

| Idea | Cost | Legal / safe | Status |
|---|---|---|---|
| **Wikidata** (open CC0 database) stores Netflix, Disney+, Apple TV, HBO Max and Prime Video IDs, looked up by TMDB ID | Free | Yes | **Built** (`api/links.ts`) |
| **Teach once:** when "Find" is used, share the service's page back to Stream Hub (Android share sheet or paste); it remembers the link | Free | Yes | Next |
| **Give back:** add missing IDs to Wikidata ourselves, which improves coverage for everyone | Free | Yes | Optional |
| **Google TV app:** send the title straight to the service app's own search (Android intent), so even "Find" is one step | Free | Yes | With the TV app |
| Scrape TMDB's watch page or JustWatch's unofficial API (both have exact links) | Free | Against their terms, can break any day | Not planned |
| Scrape the services' own websites and sitemaps | Free | Grey area, fragile | Not planned |

Wikidata coverage measured on the 40 most popular titles per service in Germany (Nov 2026):
Apple TV ~90%, Netflix ~80%, Disney+ ~75%, HBO Max ~40%, Prime Video ~20%.

**Next:**
- Verify on a real phone and laptop that each service's link starts playback (Netflix `/watch/` links should).
- Use each service's "play" deep link where one exists. On the Google TV app, send an Android intent
  straight to the service's app.
- Limits outside our control: a service may show its own "Who's watching?" profile screen first,
  and a service app may change or block its deep links.

## 2. Resume where I left off (important)

**Wanted:** after pausing halfway through a movie, coming back to it continues from that point and plays right away.

**How:** each service already saves your position in your own account. When Stream Hub opens the exact
title (see 1), the service resumes from where you stopped, and for series it goes to the next episode.
No service lets other apps read your playback position, so Stream Hub can't store or show progress itself.

**Plan:**
- A "Continue watching" row in Stream Hub with titles you recently opened (tracked by Stream Hub).
  Tapping one opens it in the service, which resumes playback.
- A way to remove a title from that row, plus a "Finished" button.

## 3. Full title page

**Wanted:** clicking a movie shows everything about it, like other streaming apps.

**Have:** poster, backdrop, year, runtime, rating, genres, tagline, overview, trailer, cast, where it streams.

**Add:**
- Director, writers, age rating (FSK), original title and language
- Series: season and episode list with descriptions
- "More like this" row
- Trailer playing inside the page
- Ratings from other sites (IMDb and similar), if a source allows it

## 4. Google TV app (Chromecast with Google TV)

Same features as the web app, designed for the remote. It uses the same `/api/tmdb` backend.
Install it on your own Chromecast without the Play Store.
