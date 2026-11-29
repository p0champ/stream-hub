# Stream Hub

One app for all your streaming services (Netflix, Prime Video, Disney+, HBO Max, Apple TV, Canal+, Viaplay).

Each Hall (person) has its own realms and country (Settings → Country, and the realms list): Bastian in Germany
with Canal+, Brenda in Brazil, Peter in Denmark with Viaplay. A realm not offered in the Hall's country is read from
its home country's catalog (Canal+ from France, Viaplay from Denmark), and its links come from JustWatch's catalog
there. The second check (below) covers the German catalogs; other countries rely on JustWatch.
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

- **▶ Play in …** goes straight to the title in that service (exact German links from the second check, else Wikidata).
- **⌕ Find in …** is used when no exact link is known, and opens the service's search for the title.
- **Direct links (TMDB)** opens TMDB's watch page, which also links to the title on each service.

## Two data sources, checked against each other

1. **TMDB** (streaming data from JustWatch): the full catalog, asked live.
2. **Streaming Availability API** (free plan): a GitHub Action (`.github/workflows/sync-catalog.yml`) runs
   `scripts/sync-catalog.mjs` every night. It reads the changes feed (titles added, removed and leaving) into
   `public/catalog.json`, and walks each service's whole German catalog, a few pages a night within the free quota,
   into `public/verified.json`, with exact links.

What the app may claim (`src/lib/verify.ts`, tested in `tests/verify.test.mjs`), fully automatic:

- While the second check is running, a title only shows on a service if the second check found it there, with an
  exact German link, so Bifrost always goes straight to the title. JustWatch alone is never enough (it listed
  Breathless and The Graduate on HBO Max in Germany, where they weren't).
- Each week the sync first confirms what the rows show most (per service: most popular, best rated, Old Classics,
  newest), then carries on walking the whole catalogs. Search fills in as the walk completes.
- If there's no recent second-check data at all (never set up, or stopped for 7 days), the app falls back to
  JustWatch, minus listings known to be wrong.
- Settings → Second check shows how far each service's check has got.

**Set-up, once:** put the Streaming Availability key on Vercel as the environment variable `MOTN_API_KEY`
(Project → Settings → Environment Variables), then redeploy. Everything else is automatic:

- `api/verify.ts` uses it for the live check of a single title (cached 12 h, at most 40 fresh lookups a day).
- The nightly GitHub Action reaches the API through `api/motn.ts`, proving it is this repository's own workflow
  with a short-lived GitHub OIDC token, so no copy of the key is needed in GitHub. (A `MOTN_API_KEY` repository
  secret also works, and is used instead if present.)
- `TMDB_TOKEN` as a repository secret is optional: without it, posters come through the site's own TMDB proxy.
- Without any key the nightly run does nothing (no failure emails) and the app falls back to JustWatch.

Tests: `npm test` (rules, nightly walk, live check, OIDC check). They also run after each nightly sync.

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

## Windows and Mac app

`desktop/` is a small Tauri app: the live site in its own window (so it's always up to date), with links that
leave Yggdrasil opened in the browser or the service's app. `.github/workflows/build-desktop.yml` builds the
Windows installer and the Mac disk image (Apple Silicon and Intel) and saves them in `public/downloads/`;
Settings offers them on computers. They aren't signed with paid certificates, so Windows shows "Windows protected
your PC" (More info → Run anyway) and the Mac asks once in System Settings → Privacy & Security → Open Anyway.

## Google TV app (Chromecast with Google TV)

`tv/` is a small Android TV app (Java, no extra libraries). It shows the live web app in TV mode
(`?tv=1`: arrow-key navigation, Back handling, TV sizing) and opens titles in the streaming services'
own TV apps (Netflix, Prime Video, Disney+, HBO Max, Apple TV), falling back to opening the app.

Build: the workflow `.github/workflows/build-tv.yml` builds `tv/app` and `tv/button` on every change under
`tv/`, checks them in an Android 14 emulator (`tv/check-on-emulator.sh`) and saves the signed APKs as
`public/yggdrasil-tv.apk` and `public/yggdrasil-button.apk`. Locally: `cd tv && gradle assembleRelease` (needs the
Android SDK).

From version 2 the TV app:
- updates itself: on start it reads `public/tv-app.json` and, if `versionCode` is higher, offers the new APK
  (one confirmation; Android asks once to allow Yggdrasil to install apps). Raise `versionCode` in
  `tv/app/build.gradle.kts` and in `tv-app.json` together.
- opens HBO Max at the title: it tries each HBO Max package (`com.wbd.stream`, `com.wbd.hbomax`, `com.hbo.hbonow`)
  and starts it afresh at the title's page link (HBO Max ignores links while it's already open).
- offers the **Yggdrasil button** (Settings on the TV): a tiny separate app, `tv/button`, installed from inside
  Yggdrasil, whose accessibility service turns the remote's Netflix button (KEYCODE_BUTTON_4) into "open Yggdrasil".
  It is separate because Android 13+ blocks accessibility services in apps installed from a downloaded file;
  installed from inside Yggdrasil it can be switched on.

Install on the Chromecast:
1. Settings → System → About → select "Android TV OS build" 7 times (developer mode).
2. Install the **TV Bro** browser from the Play Store and allow it to install unknown apps.
3. In TV Bro, go to `yggdrasil-gray.vercel.app/yggdrasil-tv.apk` and install it.
   (From version 2, later versions install from inside Yggdrasil.)

The keystore in `tv/` is only for personal sideloading, so later versions install over earlier ones.

This product uses the TMDB API but is not endorsed or certified by TMDB.
