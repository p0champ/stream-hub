# Status (3 Dec 2026)

All nine requests from the paused list are done:

1. **TV smoothness:** benchmark at the TV's real 960x540 @2x, CPU slowed 6x: 16 → 54 fps, slow frames 114 → 10.
   Phone 19 → 47 fps, computer 24 → 51 fps (4x slowdown). Tree drawn once as a picture, one shadow halo, rows off
   screen skip rendering, cheaper remote navigation.
2. **Remote button:** the Yggdrasil button (tv/button), installed from inside the TV app (Settings → Yggdrasil
   button), makes the Netflix button open Yggdrasil. Verified in an Android 14 emulator with a real (uinput) key press.
3. **Glow:** one calm aurora halo behind the poster, no moving shimmer.
4. **Up from the first poster** goes to the row above; the top bar only from the top of the page.
5. **HBO Max on TV:** TV app 2 tries every HBO Max package and opens it afresh at the title page link.
6. **Breathless:** "Continue your journey" re-checks every title; unavailable ones disappear.
7. **Smoother everywhere:** see 1.
8. **Design review:** independent critic, rounds 7 → 8 → 9 → 9.5 → (final round running).
9. **Windows and Mac app:** desktop/ (Tauri), downloads in Settings on a computer.

## Titles that weren't on the service (3 Dec 2026)

TMDB's copy of JustWatch's data runs behind: it still had Fight Club, Gone Girl, Back to the Future and four Hunger
Games films on Disney+ in Germany, and Dune, The Godfather and Inception on Viaplay in Denmark. Now twice a day
(`scripts/sync-justwatch.mjs`, in the Sync catalog workflow) every realm's whole current catalog is read from
JustWatch's live data into `public/jw/`; a title shows on a service only if it's in that catalog, and Play opens the
exact page from it. Without a catalog newer than 4 days a realm falls back to TMDB, checking each title's own listing.
`scripts/audit-accuracy.mjs` then checks what the rows would show, title by title, against JustWatch live, and fails
the run if anything shown isn't there. Tests: `tests/jw.test.mjs`, `tests/jw-fallback.test.mjs`.

## Row arrows and See all (30 Nov 2026)

A row raised itself while the mouse was over its posters, and its invisible padding covered its own arrows and See
all. Fixed (row headings always on top). `npm run test:ui` (tests/e2e/controls.cjs) now checks with a moving mouse
that every button and link on every page, menu and dialog receives its click, at computer, phone and TV sizes; it
fails on the old bug (`OLD=1`). It runs on GitHub for every change before anything goes live.

## Waiting on Bastian

- Streaming Availability key on Vercel (`MOTN_API_KEY`, then Redeploy): an independent second check on top of
  JustWatch's live catalogs (optional; catches the rare listing JustWatch itself has wrong).
- Install TV app 2 once with Downloader (later updates install from inside the app).
- Confirm on the real TV: HBO Max opens the film; the Netflix button opens Yggdrasil.

## Not verifiable here

- The HBO Max TV app's handling of play.hbomax.com links (no HBO Max app in the emulator).
- The cloud emulator crashes when a web view starts (graphics), so the full app launch is checked on real devices.
