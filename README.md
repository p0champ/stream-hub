# Stream Hub

One app for all your streaming services (Netflix, Prime Video, Disney+, HBO Max, Apple TV) in Germany.
Browse and search everything you subscribe to in one place, then tap a title to open it in the right service.

Stream Hub doesn't play video itself. It shows where a title is streaming and sends you to that service.

## Features

- **Home:** popular titles across your services, a row per service, new releases, top rated
- **Search:** one search box checks every service and shows which ones have the title
- **Browse:** filter by service, movies or series, genre, and sort order
- **Title page:** "Open in Netflix" (and so on) buttons, other places it streams, trailer, cast
- **Watchlist:** saved on the device, with live badges for where each title streams
- **Installable** on your phone's home screen (PWA)

## How the links work

TMDB (with streaming data from JustWatch) says *which* service has a title.
The exact link into each service comes free from Wikidata (`api/links.ts`):

- **▶ Play in …** goes straight to the title in that service.
- **⌕ Find in …** is used when no exact link is known, and opens the service's search for the title.
- **Direct links (TMDB)** opens TMDB's watch page, which also links to the title on each service.

## Two data sources, checked against each other

1. **TMDB** (streaming data from JustWatch): the full catalog, asked live.
2. **Streaming Availability API** (free plan): a GitHub Action (`.github/workflows/sync-catalog.yml`) runs
   `scripts/sync-catalog.mjs` every night. It reads the changes feed (titles added, removed and leaving) into
   `public/catalog.json`, and walks each service's whole German catalog, a few pages a night within the free quota,
   into `public/verified.json`, with exact links.

What the app may claim (`src/lib/verify.ts`, tested in `tests/verify.test.mjs`):

- Once a service's whole catalog has been walked, a title only shows on that service if the second source has it.
  JustWatch alone is not enough (it listed Breathless and The Graduate on HBO Max in Germany, where they aren't).
- Before that, JustWatch's listing shows, marked "Not yet confirmed by the second check".
- **Not on HBO Max?** on a title page: the household's own word beats every source. It hides the title there on
  every device (synced as `reports:household`) and can be undone (title page or Settings → Second check).
- Settings → Second check shows how far each service's check has got.

Repository secrets the Action needs (Settings → Secrets and variables → Actions):
`MOTN_API_KEY` (Streaming Availability key) and `TMDB_TOKEN` (for posters).

## Run locally

```bash
npm install
TMDB_TOKEN=your_tmdb_read_access_token npm run dev
```

The token is your TMDB **API Read Access Token** (themoviedb.org → Settings → API).
It stays on the server: the browser only talks to `/api/tmdb`.

## Deploy (Vercel, free)

1. Import this repo at https://vercel.com/new (framework: Vite, detected automatically).
2. Add an environment variable `TMDB_TOKEN` with your TMDB API Read Access Token.
3. Deploy. Open the URL on your phone and use "Add to Home Screen".

## Structure

- `api/tmdb.ts`: server proxy to TMDB (a Vercel function in production, Vite middleware in dev)
- `api/links.ts`: exact per-service links from Wikidata
- `scripts/sync-catalog.mjs`: nightly sync of the second source into `public/catalog.json`
- `src/lib/services.ts`: the services, their TMDB provider IDs and link builders
- `src/lib/tmdb.ts`: data fetching
- `src/lib/store.ts`: settings and watchlist (localStorage)
- `src/pages/`: Home, Browse, Search, Title, Watchlist, Settings, Onboarding

## On a computer

Open the site in Chrome or Edge and use the install icon in the address bar (or Settings → Yggdrasil as an app).
On a Mac with Safari: File → Add to Dock.

## Google TV app (Chromecast with Google TV)

`tv/` is a small Android TV app (Java, no extra libraries). It shows the live web app in TV mode
(`?tv=1`: arrow-key navigation, Back handling, TV sizing) and opens titles in the streaming services'
own TV apps (Netflix, Prime Video, Disney+, HBO Max, Apple TV), falling back to opening the app.

Build: `cd tv && gradle assembleRelease` (needs the Android SDK; `local.properties` points at it).
The signed APK is published as `public/yggdrasil-tv.apk`, so it downloads from `/yggdrasil-tv.apk`.

Install on the Chromecast:
1. Settings → System → About → select "Android TV OS build" 7 times (developer mode).
2. Install **Downloader** (by AFTVnews) from the Play Store.
3. Settings → Apps → Security & restrictions → Unknown sources → allow Downloader.
4. In Downloader, enter `yggdrasil-gray.vercel.app/yggdrasil-tv.apk` and install.

The keystore in `tv/` is only for personal sideloading, so later versions install over earlier ones.

This product uses the TMDB API but is not endorsed or certified by TMDB.
