// Browser check: every button and link a person can see must actually receive their click.
//
// Why: in Nov 2026 the row arrows and "See all" stopped working on computers. A row of posters raised itself
// (z-index) while the pointer was over it, and its invisible padding then covered its own heading. A quick test
// that jumped the mouse straight onto the arrow never saw it; a real mouse comes up from the posters.
//
// So this check moves the mouse the way a person does: it rests on a poster, glides to the control, and asks the
// browser which element is under the pointer there. It also clicks the arrows (the row must scroll) and See all
// (the page must change), at computer and laptop sizes, and checks the phone and TV layouts for covered controls.
//
// Run: npm run build && npm run test:ui     (starts its own server on dist/, uses the live site's movie data)
const { chromium, devices } = require('playwright');
const { spawn } = require('node:child_process');
const path = require('node:path');

const PORT = 4300;
const BASE = `http://localhost:${PORT}`;
let failures = 0;
const check = (ok, msg) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`);
  if (!ok) failures++;
};

/** The element the browser would give a click at this point: the control itself, or something inside it. */
async function receives(page, control) {
  const box = await control.boundingBox();
  if (!box) return { ok: false, what: 'not on screen' };
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  return control.evaluate(
    (el, [px, py]) => {
      const hit = document.elementFromPoint(px, py);
      return { ok: !!hit && (hit === el || el.contains(hit)), what: hit ? `${hit.tagName.toLowerCase()}.${String(hit.className).split(' ')[0]}` : 'nothing' };
    },
    [x, y],
  );
}

/** Rest on a point, then glide to the control in small steps, like a hand on a mouse. */
async function glide(page, from, control) {
  const box = await control.boundingBox();
  await page.mouse.move(from.x, from.y);
  await page.waitForTimeout(350);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 24 });
  await page.waitForTimeout(250);
}

const centre = (b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });

async function enter(page, url) {
  await page.goto(BASE + url);
  const hall = page.locator('.gate').getByText('Bastian', { exact: true });
  if (await hall.waitFor({ timeout: 15000 }).then(() => true).catch(() => false)) {
    await hall.click();
    await page.locator('.gate').waitFor({ state: 'detached' });
  }
}

/** Every row on Home: arrows and See all receive the pointer coming from its posters and from the row above. */
async function homeRows(browser, viewport) {
  const ctx = await browser.newContext({ viewport });
  await ctx.addInitScript(() => localStorage.setItem('ygg.migrated.halls', 'true'));
  const page = await ctx.newPage();
  await enter(page, '/');
  await page.locator('section.row .card img').nth(10).waitFor({ timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(2500);
  const rows = page.locator('section.row');
  const n = await rows.count();
  check(n >= 5, `${viewport.width}px: Home has its rows (${n})`);
  let controls = 0;
  for (let i = 0; i < n; i++) {
    const row = rows.nth(i);
    const name = ((await row.locator('h2').textContent()) ?? '').trim();
    await row.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(700);
    const posters = row.locator('.card');
    if (!(await posters.count())) continue;
    const own = await posters.nth(Math.min(4, (await posters.count()) - 1)).boundingBox();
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
          await glide(page, from, control);
          const r = await receives(page, control);
          check(r.ok, `${viewport.width}px: ${label} gets the click coming from ${where}${r.ok ? '' : ` (covered by ${r.what})`}`);
        }
      }
    }
    // The arrow really scrolls the row.
    const right = row.locator('.row-head button.arrow[aria-label="Scroll right"]:not([disabled])');
    if (await right.count()) {
      const scroller = row.locator('.row-scroll');
      const before = await scroller.evaluate((e) => e.scrollLeft);
      await glide(page, centre(own), right);
      await page.mouse.down();
      await page.mouse.up();
      await page.waitForTimeout(900);
      const after = await scroller.evaluate((e) => e.scrollLeft);
      check(after > before, `${viewport.width}px: ${name} · the › arrow scrolls the row (${before} → ${after})`);
    }
  }
  check(controls > 0, `${viewport.width}px: row controls found and checked (${controls})`);
  // See all leads somewhere.
  const seeRow = page.locator('section.row', { has: page.locator('.row-head a.see-all') }).first();
  const seeAll = seeRow.locator('.row-head a.see-all');
  if (await seeAll.count()) {
    await seeAll.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(500);
    const from = await seeRow.locator('.card').first().boundingBox();
    await glide(page, centre(from), seeAll);
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForURL(/\/realms/, { timeout: 5000 }).catch(() => {});
    check(/\/realms/.test(page.url()), `${viewport.width}px: See all opens Realms (${page.url().replace(BASE, '')})`);
  }
  await ctx.close();
}

/** The top bar and a page's own controls receive the pointer, coming from content below them. */
async function pageControls(browser, viewport, url, selectors) {
  const ctx = await browser.newContext({ viewport });
  await ctx.addInitScript(() => localStorage.setItem('ygg.migrated.halls', 'true'));
  const page = await ctx.newPage();
  await enter(page, url);
  await page.waitForTimeout(5000);
  const from = await page.locator('main .card, main img').first().boundingBox().catch(() => null);
  for (const sel of selectors) {
    const list = page.locator(sel);
    for (let k = 0; k < Math.min(await list.count(), 8); k++) {
      const control = list.nth(k);
      if (!(await control.isVisible())) continue;
      const box = await control.boundingBox();
      if (!box || box.y < 0 || box.y > viewport.height) continue;
      if (from && from.y > 0 && from.y < viewport.height) await glide(page, centre(from), control);
      const r = await receives(page, control);
      const label = (await control.getAttribute('aria-label')) ?? (await control.textContent())?.trim().slice(0, 30);
      check(r.ok, `${viewport.width}px ${url}: ${label} gets the click${r.ok ? '' : ` (covered by ${r.what})`}`);
    }
  }
  await ctx.close();
}

/** Without a mouse (phone, TV): nothing static covers a visible control. */
async function coveredAnywhere(browser, opts, url, label) {
  const ctx = await browser.newContext(opts);
  await ctx.addInitScript(() => localStorage.setItem('ygg.migrated.halls', 'true'));
  const page = await ctx.newPage();
  await enter(page, url);
  await page.waitForTimeout(6000);
  const covered = await page.evaluate(() => {
    const out = [];
    for (const el of document.querySelectorAll('a[href], button')) {
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4 || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.pointerEvents === 'none' || el.closest('[aria-hidden="true"]')) continue;
      const x = Math.min(Math.max(r.left + r.width / 2, 1), innerWidth - 1);
      const y = Math.min(Math.max(r.top + r.height / 2, 1), innerHeight - 1);
      const hit = document.elementFromPoint(x, y);
      // Content scrolled under the fixed top bar or tab bar isn't covered by mistake: scrolling brings it out.
      if (hit && hit.closest('.topbar, .bottom-nav') && !el.closest('.topbar, .bottom-nav')) continue;
      if (hit && hit !== el && !el.contains(hit) && !hit.contains(el)) out.push(`${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 24)} ← ${hit.tagName.toLowerCase()}.${String(hit.className).split(' ')[0]}`);
    }
    return out;
  });
  check(covered.length === 0, `${label} ${url}: no visible control is covered${covered.length ? ` (${covered.slice(0, 5).join('; ')})` : ''}`);
  await ctx.close();
}

(async () => {
  const server = spawn(process.execPath, [path.join(__dirname, 'serve.mjs'), String(PORT)], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 1200));
  const browser = await chromium.launch();
  try {
    await homeRows(browser, { width: 1440, height: 900 });
    await homeRows(browser, { width: 1024, height: 700 });
    await pageControls(browser, { width: 1440, height: 900 }, '/', ['.top-nav a', '.top-actions button', '.top-actions a', '.hero-actions > *']);
    await pageControls(browser, { width: 1440, height: 900 }, '/realms', ['.filter-bar button', '.top-nav a']);
    await pageControls(browser, { width: 1440, height: 900 }, '/title/movie/62', ['.watch a', '.watch button', '.back-btn']);
    await coveredAnywhere(browser, { ...devices['iPhone 13'] }, '/', 'phone');
    await coveredAnywhere(browser, { ...devices['iPhone 13'] }, '/title/movie/62', 'phone');
    await coveredAnywhere(browser, { viewport: { width: 960, height: 540 }, deviceScaleFactor: 2 }, '/?tv=1', 'TV');
  } finally {
    await browser.close();
    server.kill();
  }
  console.log(failures ? `${failures} check(s) failed` : 'All controls receive their clicks');
  process.exit(failures ? 1 : 0);
})();
