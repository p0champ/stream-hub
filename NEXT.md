# Paused work (28 Nov 2026), to pick up when usage resets

## Bastian's open requests, in his words (summarised)

1. **TV lag:** "It's a bit laggy on the TV. It needs to be the smoothest thing ever, as smooth as Apple TV."
2. **Own remote button:** the Chromecast remote has a YouTube and a Netflix button. Make one of them open Yggdrasil.
3. **Hover glow too much now:** "exaggerated and distracting". Wants a smooth, clean rainbow glow *behind* the poster:
   clearly visible (pronounced) but calm, not busy. Still never pride-flag-like (no striped ROYGBIV); Bifrost/aurora feel.

4. **Up jumps to the logo:** on the TV, on the leftmost poster, pressing Up goes to the Yggdrasil logo in the top
   bar instead of the row above. He usually just wants to go up a row.
   Likely cause: the top bar is fixed, so once the row above has scrolled off-screen, the logo is nearer than that row
   in `tv.ts` `move()`. Fix idea: on Up, prefer anything in `main` above the current element (scroll it into view);
   only reach the top bar when nothing in the page is above (i.e. at the top of the page).

5. **HBO Max never opens the film on the TV**, not once; Prime and others do. Things to check:
   - Do HBO titles have an exact link at all? Before the key is on Vercel, HBO links come only from Wikidata (~40%
     coverage). Without one, the TV app gets a search URL and just opens HBO Max's home screen.
   - Does the HBO Max TV app accept `https://play.hbomax.com/movie/<id>` / `/video/watch/<id>`? Maybe it only takes
     `play.max.com`, or the installed package is `com.wbd.hbomax` rather than `com.wbd.stream` (research agent's
     finding). This would need a TV app (APK) update: try both packages and both hosts, plus `START_PLAYBACK`.
   - Ideally confirm on his TV which package and hosts are installed (`pm get-app-links`), without making him do work.
6. **Breathless still shows, and other old films that aren't available anywhere.** He told us it's not on HBO Max.
   Check where:
   - "Continue your journey" lists recently opened titles with no availability check. He opened Breathless via
     Bifrost, so it's there labelled HBO Max.
   - Watchlist.
   - Old Classics / Browse classics: still on JustWatch's word until the second check runs (key not on Vercel yet),
     so other wrong HBO Max classics can still appear.
   Fix: run every row (including Continue your journey) through the same checks, and drop titles not on any of his
   services. Getting the key on Vercel is what makes the rest accurate.

7. **Smoother everywhere:** not just the TV. The phone (iPhone, browser and home-screen app) and the computer need
   to feel smoother too. Measure each the same way as the TV: a scrolling/hover benchmark in Playwright at phone
   size (iPhone 13 emulation, CPU slowed ~4×) and desktop size. Fix whatever drops frames. Likely shared causes:
   layer churn, the WorldTree glow, the animated halo, the full-screen background layers, large DOM (~7,800 nodes
   on Home).

9. **A real computer app** for Bastian's Windows PC and Brenda's Mac (do this before item 8).
   Today the site can be "installed" from Chrome/Edge or Safari (Add to Dock), but he wants a proper app.
   Options to weigh: a small native wrapper (Tauri: tiny downloads, .msi/.exe for Windows and .dmg for Mac) around
   the live site, like the TV app is, so updates arrive without reinstalling. Or polish the installable web app.
   Decide which, then make install as simple as possible for both of them: exact steps per computer, and ask which
   macOS and Windows versions they run before giving a plan. Bifrost on a computer: open the service's own desktop
   app where one exists (Netflix and Apple TV on Windows; Apple TV on Mac), else the website. Mac downloads need
   signing/notarising or clear "open anyway" steps.

8. **Last, after everything else: a design review loop until 10/10.** Spawn an independent critic agent that goes
   through the whole app (phone, computer and TV sizes; every page: Hall gate, Home, title page, Realms/Browse,
   Search, Watchlist, Odin's Eye, Settings) from screenshots. It judges whether it looks clean and professional, as if
   a high-quality engineering and design team made it, and scores it 1–10 with a concrete list of fixes.
   Do everything on the list, send it back for a new score, and repeat until it gives 10/10.
   Give the critic screenshots and the running app, not my opinion. Keep the brand intact: Yggdrasil, Norse, aurora,
   night sky, calm glow (see item 3).

## 1. TV lag: measured so far

Benchmark: `tvperf.cjs` in the session scratchpad (TV mode, 1080p, CPU slowed 6×, arrow keys along and down rows).

- Now: ~17 fps while moving (idle is a steady 60). Main thread ~100% busy during moves.
- Switching off the world tree's nearest-glow: 27 fps. Switching off the poster halo and rim: 23 fps.
- Trace: `Layerize` / `PaintArtifactCompositor::Update` ≈ 4.6 s of 10 s. Too many composited layers being rebuilt
  on every focus change. ~20,000 forced style/layout calls (from `tv.ts` `move()` measuring every focusable,
  and the WorldTree glow measuring on `focusin`). 7,800 DOM nodes on Home.

Plan:
- TV: turn off the WorldTree nearest-glow (or make it instant, no transition).
- Fix the animated `background-position` halo and the rotating rim: on TV use a static glow, fading in with opacity only.
- Reduce layer churn: no `:has()` z-index swap on rows (use `:focus-within`); keep one promoted layer per card, not
  layers created and destroyed per focus.
- `move()`: only measure candidates near the focused element (same row, neighbouring rows), not the whole page.
- Consider rendering fewer off-screen rows/cards on TV.
- Re-measure after each step. Target: steady 60 fps while moving.

## 2. Remote button

Needs research first (he's on Chromecast with Google TV, menus in Danish). Likely route: the "Button Mapper" app
(accessibility service) remaps the YouTube/Netflix button to launch an app. Verify it works on this remote and
Google TV version, then give exact numbered steps. Don't guess Danish menu names.

## 3. Glow

Current version (commit c831d65): brighter halo plus a shimmer running round the edge. He finds it too busy.
Next: drop the running edge shimmer. Keep one soft, clearly visible aurora halo behind the poster (teal → ice blue →
violet, maybe a pearl highlight), fading in smoothly with very slow or no movement. Also helps TV smoothness (see 1).

## Still waiting on Bastian

- Streaming Availability key on Vercel (`MOTN_API_KEY`, then Redeploy). Steps were given in chat.
  A scheduled check of the first real nightly run fires 29 Nov 2026, 04:30 UTC.

## Smaller leftovers

- TV app (needs a new APK, so only if needed): HBO Max may be the `com.wbd.hbomax` package on some Google TVs, so try
  it as a fallback. Also add the `android.intent.extra.START_PLAYBACK` extra, and `resolveActivity` before
  `startActivity`.
- Review of the Hall-pictures commit (5173acb) found small issues: the initial sits off-centre in the top-bar avatar,
  "Use the initial instead" shows when it already does, no debounce in picture search, and no message for an
  unreadable photo.
