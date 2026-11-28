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

## 4. Every title, always up to date (important)

**Wanted:** 100% of the movies and series I have access to are in Stream Hub, always current. Never find something
in the Prime app that Stream Hub didn't show.

**Honest limit:** no service publishes its full catalog, and logging into the services from Stream Hub to read them
is against their terms. So nobody can *guarantee* 100%, not even JustWatch, Google TV or Apple's TV app. The plan
is to get as close as possible, and make a miss cost one tap instead of a hunt through five apps.

**Where the data comes from:** JustWatch's catalog tracking (via TMDB), which most "where to watch" apps use.
Stream Hub doesn't keep its own copy: every screen asks live (cached for at most an hour), so it's as fresh as
JustWatch, which updates daily. Known gaps: brand-new additions can lag up to about a day, and the data
occasionally has mistakes.

Size of each service's catalog in Germany as tracked (Nov 2026, movies / series):
Netflix 5,767 / 3,349 · Prime Video 8,429 / 1,851 · Disney+ 2,965 / 1,201 · HBO Max 789 / 708 · Apple TV 124 / 226.

**Measured (27 Nov 2026):** of the 25 most recent Prime Video additions, TMDB/JustWatch was missing 5 a few days
later. The nightly second source had all of them.

**Ideas:**

| Idea | Status |
|---|---|
| Live data on every screen, nothing stored that can go stale | **Built** |
| "Double-check inside your apps" under every search: one tap searches each real app for the same words | **Built** |
| **Second source, synced every night, merged automatically** (Streaming Availability API, free plan): adds titles TMDB/JustWatch is late on, drops removed ones it still lists, adds exact play links and leaving dates. Powers "New on your services" and "Leaving soon" | **Built** (`scripts/sync-catalog.mjs`, GitHub Action) |
| **Never claim a title is on a service unless a second source confirms it**, fully automatic: nightly walk through each service's whole German catalog (`public/verified.json`); JustWatch-only listings are never shown while the check runs | **Built** (Nov 2026, after Breathless and The Graduate showed on HBO Max but weren't there) |
| Weekly priority check of what the rows show most (popular, best rated, Old Classics, newest per service) | **Built** |
| Look up any title live in the second source when it's opened (limited by the free plan's ~25 spare requests a day) | Later, if gaps remain |
| Google TV app: the "double-check" button sends the search straight into each service's app | With the TV app |
| Log into the services to read the real catalog | Not possible (against their terms) |

## 5. Google TV app (Chromecast with Google TV)

Same features as the web app, designed for the remote. It uses the same `/api/tmdb` backend.
Install it on your own Chromecast without the Play Store.
