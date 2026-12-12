// Temporary (not for merge): screenshots of the client-ready screens, printed into the job log
// as base64 JPEG so they can be read where CI artifacts can't be downloaded.
import { chromium } from 'playwright';
import sharp from 'sharp';
import { execFile } from 'node:child_process';
import { startStack } from './stack.mjs';
import { seedStudio, ORGS, PEOPLE, PASSWORD } from './seed.mjs';
import { FOLDER_ID, EDITOR_VISUAL_ID, LINEUP_VISUAL_ID } from './screens.mjs';

const stack = await startStack({ adminUrl: process.env.TEST_DATABASE_URL, log: (m) => console.log(m) });
const browser = await chromium.launch();
const backfill = () => new Promise((resolve, reject) => execFile(process.execPath, ['scripts/backfill-library.mjs', '--env', 'preview', '--staff', PEOPLE.staff.id], { env: { ...stack.env, NODE_OPTIONS: '' }, encoding: 'utf8', timeout: 600_000, maxBuffer: 1 << 26 }, (e, out, err) => (e ? reject(new Error(err || e.message)) : resolve(out.trim().split('\n').pop()))));

async function signedIn(person, org, extra = {}) {
  const ctx = await browser.newContext({ baseURL: stack.origin, ...extra });
  const p = PEOPLE[person];
  const r = await ctx.request.post('/api/auth/password', { data: { email: p.email, password: PASSWORD }, headers: { origin: stack.origin } });
  if (!r.ok()) throw new Error('sign-in ' + person + ' ' + r.status());
  if (org) await ctx.request.get('/?org=' + ORGS[org].id, { maxRedirects: 5 });
  await ctx.route('**/*', (route) => {
    const u = new URL(route.request().url());
    if (/^(localhost|127\.0\.0\.1)$/.test(u.hostname) || u.protocol === 'data:' || u.protocol === 'blob:') return route.continue();
    return route.abort('blockedbyclient');
  });
  return ctx;
}

let n = 0;
async function shot(page, name) {
  await page.waitForTimeout(900);
  const png = await page.screenshot();
  const jpg = await sharp(png).resize({ width: 1440, withoutEnlargement: true }).jpeg({ quality: 70 }).toBuffer();
  const b64 = jpg.toString('base64');
  const parts = b64.match(/.{1,6000}/g);
  parts.forEach((p, i) => console.log(`SHOT ${name} ${i + 1}/${parts.length} ${p}`));
  console.log(`SHOT-DONE ${name} ${jpg.length}`);
  n++;
}
const step = async (label, fn) => { try { await fn(); } catch (e) { console.log(`STEP-FAILED ${label}: ${String(e?.message || e).split('\n')[0].slice(0, 300)}`); } };

const refPng = await sharp({ create: { width: 1200, height: 800, channels: 3, background: { r: 40, g: 60, b: 90 } } })
  .composite([{ input: Buffer.from('<svg width="1200" height="800"><defs><linearGradient id="g"><stop offset="0" stop-color="#e8a05c"/><stop offset="1" stop-color="#3a5f8f"/></linearGradient></defs><rect width="1200" height="800" fill="url(#g)"/><circle cx="820" cy="300" r="140" fill="#f4e3c1"/></svg>') }]).png().toBuffer();

const box = async (page, label) => { const b = await page.locator('dialog.kv-compare-dialog').boundingBox(); console.log(`BOX ${label} ${b ? [b.x, b.y, b.width, b.height].map(Math.round).join(',') : 'none'}`); };
try {
  const ent = await signedIn('enterprise', 'enterprise');
  await seedStudio({ s3: stack.s3, adminUrl: stack.adminUrl, request: { enterprise: ent.request } });
  console.log(await backfill());
  for (const [w, h, mobile] of [[1440, 900, false], [1024, 768, false], [390, 844, true]]) {
    const tag = String(w);
    const ctx = await signedIn('owner', 'growth', mobile ? { viewport: { width: w, height: h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: w, height: h } });
    await ctx.route('**/api/status', async (route) => { const r = await route.fetch(); const j = await r.json(); j.generation = true; await route.fulfill({ response: r, json: j }); });
    // A reference in another shape (3:2) than the result (16:9), the case that showed the result round it.
    await ctx.route('**/api/assets/look-mood', (route) => route.fulfill({ body: refPng, contentType: 'image/png' }));
    await ctx.route('**/api/visuals', async (route) => { const r = await route.fetch(); const j = await r.json(); const ready = (j.visuals || []).filter((v) => v.status === 'ready'); ready.forEach((v, i) => { v.moodId = 'look-mood'; if (ready.length > 1) v.sourceId = ready[(i + 1) % ready.length].id; }); await route.fulfill({ response: r, json: j }); });
    const page = await ctx.newPage();
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
    await step('compare', async () => {
      await page.goto('/key-visual'); await page.waitForTimeout(2500);
      await page.getByRole('button', { name: 'Result', exact: true }).click(); await page.waitForTimeout(1200);
      await page.locator('.kv-version:has(img)').first().click(); await page.waitForTimeout(1800);
      await page.getByRole('button', { name: /^Compare with/ }).first().click({ timeout: 4000 }); await page.waitForTimeout(1500);
      await box(page, `side-${tag}`); await shot(page, `compare-side-${tag}`);
      await page.getByRole('button', { name: 'Slider', exact: true }).click(); await page.waitForTimeout(1500);
      await box(page, `wipe-${tag}`); await shot(page, `compare-wipe-${tag}`);
      const f = await page.locator('.kv-compare-wipe').boundingBox();
      const imgs = await page.locator('.kv-compare-wipe > img').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round).join(','); }));
      console.log(`WIPE frame ${f && [f.x, f.y, f.width, f.height].map(Math.round).join(',')} imgs ${imgs.join(' | ')}`);
      if (f) { await page.mouse.move(f.x + f.width / 2, f.y + f.height / 2); await page.mouse.down(); await page.mouse.move(f.x + f.width * 0.25, f.y + f.height / 2, { steps: 6 }); await page.mouse.up(); }
      console.log('HANDLE ' + await page.locator('.kv-compare-handle').getAttribute('aria-valuenow'));
      await page.locator('.kv-compare-handle').focus(); await page.keyboard.press('ArrowRight'); console.log('HANDLE-KEY ' + await page.locator('.kv-compare-handle').getAttribute('aria-valuenow'));
      await shot(page, `compare-wipe-dragged-${tag}`);
      const sel = page.locator('.kv-compare-bar select');
      if (await sel.count()) { await sel.selectOption('car'); await page.waitForTimeout(1500); await box(page, `wipe-car-${tag}`); await page.getByRole('button', { name: 'Side by side', exact: true }).click(); await page.waitForTimeout(1000); await box(page, `side-car-${tag}`); await shot(page, `compare-side-car-${tag}`); }
      console.log('RANGE-INPUTS ' + await page.locator('dialog input[type=range]').count());
      await page.keyboard.press('Escape');
    });
    for (const [name, path] of [['library', '/library'], ['projects', '/projects'], ['folder', `/projects/${FOLDER_ID}`]]) {
      await step(name, async () => { await page.goto(path); await page.waitForTimeout(2500); await shot(page, `${name}-${tag}`); });
    }
    await ctx.close();
  }
  console.log(`LOOK-DONE ${n} shots`);
} catch (e) {
  console.error(e); console.error(stack.output.slice(-40).join('\n')); process.exitCode = 1;
} finally {
  await browser.close(); await stack.stop();
}
