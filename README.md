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
- `src/lib/services.ts`: the services, their TMDB provider IDs and link builders
- `src/lib/tmdb.ts`: data fetching
- `src/lib/store.ts`: settings and watchlist (localStorage)
- `src/pages/`: Home, Browse, Search, Title, Watchlist, Settings, Onboarding

## Next

- Google TV app for Chromecast with Google TV, using the same `/api/tmdb` backend

This product uses the TMDB API but is not endorsed or certified by TMDB.
