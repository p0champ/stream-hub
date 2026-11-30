// Browser check: every button and link a person can see must actually receive their click.
//
// Why: in Nov 2026 the row arrows and "See all" stopped working on computers. A row of posters raised itself
// (z-index) while the pointer was over it, and its invisible padding then covered its own heading. A quick test
// that jumped the mouse straight onto the arrow never saw it; a real mouse comes up from the posters.
// An independent review then added sweeps of every page, the dropdown menus, dialogs, phone and TV.
//
// What it does, at computer, laptop, phone and TV sizes:
// - Home rows: rests the mouse on posters (its own row, the row above), glides to every arrow and See all, asks the
//   browser what's under the pointer, clicks the arrows (the row must scroll) and See all (its page must open).
// - Every page, scrolled top to bottom, with the mouse resting on posters and row padding (things that rise on
//   hover): every control in view must get the pointer at three points, with no exemption for pointer-events:none.
// - Every dropdown, opened high and low on the screen: all options on screen and clickable.
// - Odin's Eye, the Hall menu and the picture picker; phone and TV (no hover) top to bottom.
// Movie data is replayed from tests/e2e/api-cache.json.gz (RECORD=1 refreshes it), so a slow live site can't make
// it skip anything; a page that doesn't load counts as a failure, not a pass.
//
// Run: npm run build && npm run test:ui
// To prove it catches the Nov 2026 bug: OLD=1 npm run test:ui (puts back the old CSS; it must fail).
const { chromium, devices } = require('playwright');
const { spawn } = require('node:child_process');
const net = require('node:net');
const path = require('node:path');

const PORT = 4300;
const BASE = process.env.BASE || `http://localhost:${PORT}`;
let failures = 0;
const check = (ok, msg) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`);
  if (!ok) failures++;
};
const centre = (b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });

// A watch list and history, so every row and page that depends on them is drawn (Continue your journey,
// Heimdall's Watch row with See all, the Heimdall's Watch page).
const SEED = (() => {
  const t = [[62, 'movie'], [603, 'movie'], [550, 'movie'], [680, 'movie'], [13, 'movie'], [155, 'movie'], [1399, 'tv'], [1396, 'tv']];
  const items = t.map(([id, type], i) => ({ key: `${type}:${id}`, id, type, title: `${type} ${id}`, poster: null, year: '', addedAt: 1e12 - i }));
  return { 'ygg.migrated.halls': true, 'ygg.current': 'bastian', 'ygg.watch': { bastian: items }, 'ygg.recent': { bastian: items.slice(0, 4).map((i) => ({ ...i, service: 'netflix' })) } };
})();

async function open(browser, opts, url) {
  const ctx = await browser.newContext(opts);
  await ctx.addInitScript(([seed, old]) => {
    for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, JSON.stringify(v));
    if (old) document.addEventListener('DOMContentLoaded', () => document.head.append(Object.assign(document.createElement('style'), { textContent: '.row-head{z-index:2!important}' })));
  }, [SEED, !!process.env.OLD]);
  const page = await ctx.newPage();
  await page.goto(BASE + url);
  await page.locator('.gate').getByText('Bastian', { exact: true }).click({ timeout: 20000 });
  await page.locator('.gate').waitFor({ state: 'detached' });
  await page.locator('main .card img').nth(6).waitFor({ timeout: 40000 }).catch(() => {});
  await page.waitForTimeout(2500);
  return { ctx, page };
}

/**
 * Every visible control in view that does NOT get the pointer at its centre and two inner points. It doesn't
 * skip pointer-events:none controls or let an ancestor count as "the control", and it tests an inline link on
 * its first line box, cut by every scrolling box around it.
 */
const blockedControls = (page, scope = '') =>
  page.evaluate((scope) => {
    const name = (n) => `${n.tagName.toLowerCase()}${typeof n.className === 'string' && n.className ? '.' + n.className.trim().split(/\s+/)[0] : ''}`;
    const out = [];
    const sel = 'a[href], button, select, input, summary, [role="button"], [role="option"], [role="menuitem"]';
    for (const el of document.querySelectorAll(scope ? sel.split(', ').map((s) => `${scope} ${s}`).join(', ') : sel)) {
      if (el.disabled || el.closest('[aria-hidden="true"], [inert]')) continue;
      // Hidden on purpose (an ancestor faded out, e.g. the TV top bar while browsing, or a row not drawn yet).
      if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true })) continue;
      const cs = getComputedStyle(el);
      const b = el.getClientRects()[0];
      if (!b) continue;
      const r = { left: b.left, top: b.top, right: b.right, bottom: b.bottom };
      for (let p = el.parentElement; p; p = p.parentElement) {
        const pc = getComputedStyle(p);
        if (pc.overflowX === 'visible' && pc.overflowY === 'visible') continue;
        const q = p.getBoundingClientRect();
        r.left = Math.max(r.left, q.left); r.top = Math.max(r.top, q.top); r.right = Math.min(r.right, q.right); r.bottom = Math.min(r.bottom, q.bottom);
      }
      r.width = r.right - r.left; r.height = r.bottom - r.top;
      if (r.width < 4 || r.height < 4 || r.top < 0 || r.bottom > innerHeight || r.left < 0 || r.right > innerWidth) continue;
      for (const [fx, fy] of [[0.5, 0.5], [0.3, 0.3], [0.7, 0.7]]) {
        const hit = document.elementFromPoint(r.left + r.width * fx, r.top + r.height * fy);
        if (!hit || el.contains(hit)) continue;
        // Page content scrolled under the top bar or the phone tab bar is hidden by design; scrolling brings it out.
        if (!el.closest('.topbar, .bottom-nav') && hit.closest('.topbar, .bottom-nav') && !hit.closest('.hall-popover')) continue;
        out.push(`${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 28)} (${name(el)}) ← ${name(hit)}${cs.pointerEvents === 'none' ? ' [pointer-events:none]' : ''}`);
        break;
      }
    }
    return out;
  }, scope);

/** The element the browser would give a click at the control's centre: the control itself, or something inside it. */
async function receives(control) {
  const box = await control.boundingBox();
  if (!box) return { ok: false, what: 'not on screen' };
  return control.evaluate(
    (el, [px, py]) => {
      const hit = document.elementFromPoint(px, py);
      return { ok: !!hit && el.contains(hit), what: hit ? `${hit.tagName.toLowerCase()}.${String(hit.className).split(' ')[0]}` : 'nothing' };
    },
    [box.x + box.width / 2, box.y + box.height / 2],
  );
}

/** Rest on a point, then glide to the control in small steps, like a hand on a mouse. */
async function glide(page, from, control) {
  const box = await control.boundingBox();
  if (!box) return false;
  await page.mouse.move(from.x, from.y);
  await page.waitForTimeout(350);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 24 });
  await page.waitForTimeout(250);
  return true;
}

/** Every row on Home: arrows and See all get the pointer coming from its posters and from the row above; they work. */
async function homeRows(browser, viewport) {
  const { ctx, page } = await open(browser, { viewport }, '/');
  const rows = page.locator('section.row');
  const n = await rows.count();
  check(n >= 8, `${viewport.width}px: Home has its rows (${n})`);
  let controls = 0;
  for (let i = 0; i < n; i++) {
    const row = rows.nth(i);
    const name = ((await row.locator('h2').textContent()) ?? '').trim();
    await row.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(700);
    const posters = row.locator('.card');
    const count = await posters.count();
    if (!count) {
      check(false, `${viewport.width}px: ${name} has posters`);
      continue;
    }
    const own = await posters.nth(Math.min(4, count - 1)).boundingBox();
    const above = i > 0 ? await rows.nth(i - 1).locator('.card').first().boundingBox().catch(() => null) : null;
    for (const sel of ['button.arrow:not([disabled])', 'a.see-all']) {
      const list = row.locator(`.row-head ${sel}`);
      for (let k = 0; k < (await list.count()); k++) {
        const control = list.nth(k);
        if (!(await control.isVisible())) continue;
        controls++;
        const label = `${name} · ${(await control.getAttribute('aria-label')) ?? (await control.textContent())?.trim()}`;
        for (const [from, where] of [[own && centre(own), 'its posters'], [above && centre(above), 'the row above']]) {
          if (!from || from.y < 0 || from.y > viewport.height) continue;
          if (!(await glide(page, from, control))) continue;
          const r = await receives(control);
          check(r.ok, `${viewport.width}px: ${label} gets the click coming from ${where}${r.ok ? '' : ` (covered by ${r.what})`}`);
        }
      }
    }
    const right = row.locator('.row-head button.arrow[aria-label="Scroll right"]:not([disabled])');
    if (await right.count()) {
      const scroller = row.locator('.row-scroll');
      const before = await scroller.evaluate((e) => e.scrollLeft);
      if (await glide(page, centre(own), right)) {
        await page.mouse.down();
        await page.mouse.up();
        await page.waitForTimeout(900);
        const after = await scroller.evaluate((e) => e.scrollLeft);
        check(after > before, `${viewport.width}px: ${name} · the › arrow scrolls the row (${before} → ${after})`);
      }
    }
  }
  check(controls >= 10, `${viewport.width}px: row controls found and checked (${controls})`);
  const seeRow = page.locator('section.row', { has: page.locator('.row-head a.see-all') }).first();
  const seeAll = seeRow.locator('.row-head a.see-all');
  if (await seeAll.count()) {
    await seeAll.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(500);
    const from = await seeRow.locator('.card').first().boundingBox();
    if (from && (await glide(page, centre(from), seeAll))) {
      await page.mouse.down();
      await page.mouse.up();
      await page.waitForURL(/\/(realms|watch)/, { timeout: 5000 }).catch(() => {});
      check(/\/(realms|watch)/.test(page.url()), `${viewport.width}px: See all opens its page (${page.url().replace(BASE, '')})`);
    }
  }
  await ctx.close();
}

/** Scroll through the whole page; at each stop, rest the mouse on posters and row padding (things that rise on
 *  hover) and require every control in view to still get the pointer. Any finding is confirmed by gliding there. */
async function hoverSweep(browser, viewport, url) {
  const { ctx, page } = await open(browser, { viewport }, url);
  const found = new Map();
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y < height; y += Math.round(viewport.height * 0.75)) {
    await page.evaluate((y) => scrollTo(0, y), y);
    await page.mouse.move(viewport.width / 2, 4);
    await page.waitForTimeout(400);
    for (const f of await blockedControls(page)) found.has(f) || found.set(f, 'idle');
    const spots = await page.evaluate(() => {
      const out = [];
      const ok = (r) => r.top > 70 && r.bottom < innerHeight - 4 && r.left >= 0 && r.right <= innerWidth;
      const cards = [...document.querySelectorAll('main .card, main .ghost-tile')].filter((c) => ok(c.getBoundingClientRect()));
      cards.filter((_, i) => i % 3 === 0).forEach((c) => {
        const r = c.getBoundingClientRect();
        out.push([r.left + r.width / 2, r.top + r.height / 2], [r.left + r.width / 2, r.bottom - 4]);
      });
      for (const s of document.querySelectorAll('main .row-scroll')) {
        const r = s.getBoundingClientRect();
        for (const yy of [r.top + 6, r.bottom - 6]) if (yy > 70 && yy < innerHeight - 4) out.push([r.right - 50, yy]);
      }
      return out;
    });
    for (const [x, yy] of spots) {
      await page.mouse.move(x, yy, { steps: 6 });
      await page.waitForTimeout(100);
      for (const f of await blockedControls(page)) found.has(f) || found.set(f, { x, y: yy, scroll: y });
    }
  }
  // Confirm each with a real glide (hover follows the pointer, so a cover that drops away on the way is no bug).
  for (const [f, from] of found) {
    if (from === 'idle') {
      check(false, `${viewport.width}px ${url}: ${f}`);
      continue;
    }
    await page.evaluate((y) => scrollTo(0, y), from.scroll);
    const label = f.split(' (')[0];
    const ctl = page.locator('a[href], button, [role="button"]').filter({ hasText: label }).first();
    const aria = page.locator(`[aria-label="${label.replace(/"/g, '\\"')}"]`).first();
    const target = (await aria.count()) ? aria : ctl;
    const b = await target.boundingBox().catch(() => null);
    if (!b) continue;
    await page.mouse.move(from.x, from.y);
    await page.waitForTimeout(300);
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 24 });
    await page.waitForTimeout(250);
    const ok = await target.evaluate((el, [x, y]) => el.contains(document.elementFromPoint(x, y)), [b.x + b.width / 2, b.y + b.height / 2]);
    check(ok, `${viewport.width}px ${url}: ${f} (mouse coming from ${Math.round(from.x)},${Math.round(from.y)})`);
  }
  if (!found.size) check(true, `${viewport.width}px ${url}: every control in view gets the pointer, whatever is hovered`);
  await ctx.close();
}

/** Phone and TV (no hover): scroll the whole page; every control in view gets the pointer. */
async function touchSweep(browser, opts, url, label) {
  const { ctx, page } = await open(browser, opts, url);
  const found = new Set();
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  const vh = await page.evaluate(() => innerHeight);
  for (let y = 0; y < height; y += Math.round(vh * 0.6)) {
    await page.evaluate((y) => scrollTo(0, y), y);
    await page.waitForTimeout(300);
    for (const f of await blockedControls(page)) found.add(f);
  }
  check(found.size === 0, `${label} ${url}: no visible control is covered, top to bottom${found.size ? ` (${[...found].slice(0, 4).join('; ')})` : ''}`);
  await ctx.close();
}

/** Every dropdown, opened near the top and near the bottom of the screen: all its options on screen and clickable. */
async function menus(browser, viewport, url) {
  const { ctx, page } = await open(browser, { viewport }, url);
  await page.locator('.dd-btn').first().waitFor({ timeout: 30000 }).catch(() => {});
  const n = await page.locator('.dd-btn').count();
  check(n > 0, `${viewport.width}px ${url}: dropdowns found (${n})`);
  for (let i = 0; i < n; i++) {
    for (const at of [0.2, 0.85]) {
      const btn = page.locator('.dd-btn').nth(i);
      await btn.evaluate((el, at) => scrollBy(0, el.getBoundingClientRect().top - innerHeight * at), at);
      await page.waitForTimeout(300);
      const b = await btn.boundingBox();
      if (!b || b.y < 70 || b.y + b.height > viewport.height) continue; // page too short to put it there
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 });
      await page.mouse.down();
      await page.mouse.up();
      await page.waitForTimeout(400);
      const bad = await page.evaluate(() => {
        const m = document.querySelector('.dd-menu');
        if (!m) return ['menu did not open'];
        const out = [];
        for (const o of m.querySelectorAll('[role="option"]')) {
          o.scrollIntoView({ block: 'nearest' }); // the menu's own scroll; the page's would close it
          const r = o.getBoundingClientRect();
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          if (r.top < 0 || r.bottom > innerHeight) out.push(`"${o.textContent.trim()}" off screen (y ${Math.round(r.top)})`);
          else if (!o.contains(hit)) out.push(`"${o.textContent.trim()}" covered by ${hit?.className}`);
        }
        return out;
      });
      const label = await btn.getAttribute('aria-label');
      check(bad.length === 0, `${viewport.width}px ${url}: ${label} opened at ${Math.round(b.y)}px: every option on screen and clickable${bad.length ? ` (${bad.length}: ${bad.slice(0, 2).join('; ')})` : ''}`);
      await page.keyboard.press('Escape');
    }
  }
  await ctx.close();
}

/** Odin's Eye, the Hall menu and the picture picker: everything in them gets the pointer. */
async function overlays(browser, opts, label) {
  const { ctx, page } = await open(browser, opts, '/');
  await page.evaluate(() => dispatchEvent(new Event('ygg:odin')));
  await page.locator('dialog[open] .vision .watch-toggle').waitFor({ timeout: 40000 }).catch(() => {});
  const inDialog = await blockedControls(page, 'dialog[open]');
  check((await page.locator('dialog[open] .vision').count()) > 0 && inDialog.length === 0, `${label}: Odin's Eye buttons get the pointer${inDialog.length ? ` (${inDialog.join('; ')})` : ''}`);
  await page.keyboard.press('Escape');
  await page.locator('.hall-avatar-btn').click();
  const menu = await blockedControls(page, '.hall-popover');
  check(menu.length === 0, `${label}: Hall menu items get the pointer${menu.length ? ` (${menu.join('; ')})` : ''}`);
  await page.locator('.hall-popover').getByText('Settings').click();
  await page.getByText('Change picture').first().click();
  await page.locator('dialog[open] input[type="search"]').fill('star');
  await page.locator('dialog[open] .avatar-title').nth(3).waitFor({ timeout: 20000 }).catch(() => {});
  const pic = await blockedControls(page, 'dialog[open]');
  check((await page.locator('dialog[open] .avatar-title').count()) > 0 && pic.length === 0, `${label}: picture search buttons get the pointer${pic.length ? ` (${pic.join('; ')})` : ''}`);
  await ctx.close();
}

/** A step that throws (a page that never loaded, a control that vanished) is a failure, never a silent skip. */
async function step(name, fn) {
  try {
    await fn();
  } catch (e) {
    check(false, `${name}: ${String(e.message).split('\n')[0]}`);
  }
}

const portOpen = () =>
  new Promise((res) => {
    const s = net.connect(PORT, '127.0.0.1', () => (s.end(), res(true)));
    s.on('error', () => res(false));
  });

(async () => {
  const server = process.env.BASE ? null : spawn(process.execPath, [path.join(__dirname, 'serve.mjs'), String(PORT)], { stdio: 'ignore', env: process.env });
  for (let i = 0; server && i < 50 && !(await portOpen()); i++) await new Promise((r) => setTimeout(r, 200));
  const browser = await chromium.launch();
  const PAGES = ['/', '/realms', '/watch', '/search?q=star', '/title/movie/62', '/title/tv/1399', '/settings'];
  try {
    for (const vp of [{ width: 1440, height: 900 }, { width: 1024, height: 700 }]) await step(`Home rows ${vp.width}px`, () => homeRows(browser, vp));
    for (const vp of [{ width: 1440, height: 900 }, { width: 1024, height: 700 }])
      for (const url of PAGES) await step(`hover sweep ${vp.width}px ${url}`, () => hoverSweep(browser, vp, url));
    for (const url of ['/realms', '/settings', '/title/tv/1399']) await step(`menus ${url}`, () => menus(browser, { width: 1280, height: 720 }, url));
    for (const url of PAGES) {
      await step(`phone ${url}`, () => touchSweep(browser, { ...devices['iPhone 13'] }, url, 'phone'));
      await step(`TV ${url}`, () => touchSweep(browser, { viewport: { width: 960, height: 540 }, deviceScaleFactor: 2 }, url + (url.includes('?') ? '&' : '?') + 'tv=1', 'TV'));
    }
    await step('overlays 1024x600', () => overlays(browser, { viewport: { width: 1024, height: 600 } }, '1024x600'));
    await step('overlays iPhone SE', () => overlays(browser, { ...devices['iPhone SE'] }, 'iPhone SE'));
  } finally {
    await browser.close();
    server?.kill();
  }
  console.log(failures ? `${failures} check(s) failed` : 'All controls receive their clicks');
  process.exit(failures ? 1 : 0);
})();
