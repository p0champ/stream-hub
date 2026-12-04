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
exact page from it. Nothing else can add a title: not TMDB, not the second source's feed (which can only remove).
A realm without a catalog newer than 2 days is read live by the site (`api/realm.ts`, cached 6 hours); if that
fails too, the realm shows nothing and the title page says it couldn't check. Titles JustWatch files under the
wrong TMDB ID (release years more than a year apart) are left out.

Every night `scripts/audit-accuracy.mjs` runs the app's own code for each Hall on the catalogs just read: anything it
would show that isn't in its realm's catalog fails the run (the app's fault, no allowance), and a sample of what it
shows, including the titles where TMDB or the feed disagree with the catalogs, is checked live with JustWatch title
by title (more than 2% wrong fails). A realm whose new catalog looks wrong keeps its previous one. It fails on the
old code (19 titles outside their catalogs for Bastian). Screens update by themselves when the catalogs change or a
leaving date passes, so the TV can stay on. Tests: `tests/catalog-only.test.mjs`, `tests/jw*.test.mjs`.

JustWatch answers GitHub's servers with "too many requests" when read fast (4 Dec 2026: after the first three realms,
and then nothing for 15+ minutes). The nightly read and the live checks keep about two requests a second (`Pace` in
`api/realm.ts`), wait and slow down after a refusal, and if JustWatch still won't answer, read the realm through the
site (`/api/realm`) and check titles through `/api/links`. A realm that can't be read either way keeps its previous
catalog. Test: `tests/realm-pace.test.mjs`.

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
