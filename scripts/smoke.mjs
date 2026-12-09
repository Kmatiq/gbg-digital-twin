// Headless smoke test of the built app: the page loads without errors, the
// overview shows all low-detail tiles, detail tiles load near Kungsportsplatsen
// and picking a building opens the info panel. Exits 1 on failure.
// Usage: node scripts/smoke.mjs [url] (default http://localhost:4173/)
import { chromium } from 'playwright';

const url = process.argv[2] || 'http://localhost:4173/';
const fails = [];
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails.push(msg); };

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|proxy|workers\.dev/i.test(m.text())) errors.push(m.text()); });
page.on('response', (r) => { if (r.status() >= 400 && r.url().startsWith(url)) errors.push(`${r.status()} ${r.url()}`); });

try {
  const t0 = Date.now();
  await page.goto(url + '?fullq');
  await page.waitForSelector('#loader.done', { state: 'attached', timeout: 180000 });
  check(true, `page loaded in ${((Date.now() - t0) / 1000).toFixed(1)} s`);

  const lo = await page.evaluate(() => window.__twin.sd.tiles.n ** 2);
  check(lo === 25, `scene has ${lo} tiles`);

  await page.click('.cams [data-cam=kp] >> nth=0');
  await page.waitForFunction(() => [...window.__twin.tiles.tiles.values()].filter((t) => t.ready).length >= 4, null, { timeout: 120000 });
  const ready = await page.evaluate(() => [...window.__twin.tiles.tiles.values()].filter((t) => t.ready).map((t) => t.k));
  check(ready.includes(12), `detail tiles loaded near Kungsportsplatsen: ${ready.join(', ')}`);

  await page.waitForTimeout(3000);
  await page.keyboard.press('Escape');
  await page.mouse.click(640, 220);
  await page.waitForTimeout(1500);
  const info = await page.$eval('#info', (e) => e.innerText.replace(/\s+/g, ' ').slice(0, 120)).catch(() => '');
  check(/BYGGNAD|GATOR|MARK/i.test(info), `picking opens info panel: "${info}"`);
  await page.screenshot({ path: 'smoke.png' });
} catch (e) {
  check(false, `exception: ${e.message}`);
}
check(errors.length === 0, `no page errors${errors.length ? ': ' + errors.slice(0, 5).join(' | ') : ''}`);
await browser.close();
console.log(fails.length ? `\n${fails.length} check(s) failed` : '\nall checks passed');
process.exit(fails.length ? 1 : 0);
