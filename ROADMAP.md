# Stream Hub roadmap

Requirements from the owner, with what is and isn't possible. Most important first.

## 1. Play instantly (important)

**Wanted:** tapping Play in Stream Hub opens the streaming service and the video starts playing right away,
with nothing else to tap in that service.

**Status:** not yet. Today the buttons open the service's *search* for the title (free TMDB data has no
direct title links).

**Plan:**
- Get each title's exact ID on each service. Options: a paid availability API (Watchmode or the
  Streaming Availability API), or building our own ID mapping.
- Use each service's "play" deep link where one exists. On the Google TV app, send an Android intent
  straight to the service's app.
- Expected result per service (to be verified on real devices):
  - Netflix: watch links start playback.
  - Disney+, HBO Max, Prime Video, Apple TV: some support play links, others only open the title page,
    which would then need one more tap.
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
