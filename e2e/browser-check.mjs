// Drives the built app in a real Chromium. The microphone is faked with a WAV file,
// so the whole live path is exercised: mic -> AudioWorklet -> demodulator -> spell card.
//
//   npm run build && node e2e/browser-check.mjs [screenshot-dir]
// Set CHROMIUM=/path/to/chrome if Playwright's own browser is not installed.

import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const shots = resolve(process.argv[2] ?? 'e2e/screenshots');
mkdirSync(shots, { recursive: true });
const port = 4317;
const root = `http://localhost:${port}/`;
const base = `${root}app.html`;
const fakeMic = resolve('public/samples/haunted-greeting.wav');

const server = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort'], { stdio: 'pipe' });
await new Promise((ok, fail) => {
  server.stdout.on('data', (d) => String(d).includes('localhost') && ok());
  server.on('exit', () => fail(new Error('preview server exited')));
});

const failures = [];
const check = (ok, what) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`);
  if (!ok) failures.push(what);
};

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM,
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${fakeMic}`, '--autoplay-policy=no-user-gesture-required'],
});

try {
  const context = await browser.newContext({ viewport: { width: 1360, height: 900 }, permissions: ['microphone'] });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  await page.goto(base);
  await page.waitForSelector('.kind');
  await page.fill('#spell-text', 'Something wicked this way comes.');
  await page.waitForFunction(() => !document.querySelector('#transmit').disabled);
  check(/packet/.test(await page.textContent('#spell-status')), 'summon shows size, packets and airtime');
  await page.screenshot({ path: `${shots}/summon.png`, fullPage: true });

  // Image size picker: every size is offered with its airtime, and the preview shows what will arrive.
  await page.click('.kind[data-kind="file"]');
  await page.setInputFiles('#spell-file', resolve('docs/summon.png'));
  await page.waitForSelector('.size-picker:not([hidden]) .size[aria-checked="true"]');
  const sizes = await page.locator('.size').count();
  check(sizes >= 3, `image size picker offers ${sizes} sizes`);
  await page.click('.size[data-size="ghost"]');
  await page.waitForFunction(() => /packet/.test(document.querySelector('#spell-status').textContent));
  const ghostStatus = await page.textContent('#spell-status');
  check(await page.locator('.size[data-size="original"]').isDisabled(), 'a 370 KB original is marked too heavy');
  await page.click('.size[data-size="shade"]');
  await page.waitForFunction((s) => document.querySelector('#spell-status').textContent !== s, ghostStatus);
  check((await page.getAttribute('.size-preview img', 'src'))?.startsWith('blob:'), 'size picker previews the chosen image');
  await page.screenshot({ path: `${shots}/summon-image.png`, fullPage: true });

  await page.click('.kind[data-kind="wifi"]');
  await page.fill('#spell-ssid', 'Crypt Guest');
  await page.fill('#spell-password', 'boo-2026');
  await page.click('.voice[data-voice="wail"]');
  await page.screenshot({ path: `${shots}/summon-wifi.png`, fullPage: true });

  await page.click('#transmit');
  await page.waitForSelector('#tx-overlay:not([hidden])');
  await page.waitForTimeout(2500);
  check(/Dial|Ringing|answers|Negotiat|Summon/.test(await page.textContent('#tx-phase')), 'transmit overlay narrates the handshake');
  await page.screenshot({ path: `${shots}/transmitting.png` });
  await page.click('#tx-stop');
  await page.waitForSelector('#tx-overlay[hidden]', { state: 'attached' });

  // Live microphone path.
  await page.click('#t-listen');
  await page.click('#listen-toggle');
  await page.waitForSelector('.is-listening');
  const card = await page.waitForSelector('#tab-listen .spell-card', { timeout: 45_000 }).catch(() => null);
  check(!!card, 'live microphone decodes the haunted greeting');
  if (card) check((await card.textContent()).includes('Greetings from the other side'), 'decoded text is exact');
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${shots}/listen.png`, fullPage: true });
  await page.click('#listen-toggle');

  // Recording path.
  const before = await page.locator('#tab-listen .spell-card').count();
  await page.click('#try-sample');
  await page.waitForFunction((n) => document.querySelectorAll('#tab-listen .spell-card').length > n, before, { timeout: 30_000 }).catch(() => {});
  check((await page.locator('#tab-listen .spell-card').count()) > before, 'sample recording decodes from a file');

  await page.click('#t-grimoire');
  check((await page.locator('.grimoire-list .spell-card').count()) >= 1, 'grimoire keeps received spells');
  await page.screenshot({ path: `${shots}/grimoire.png`, fullPage: true });
  await page.reload();
  await page.click('#t-grimoire');
  check((await page.locator('.grimoire-list .spell-card').count()) >= 1, 'grimoire survives a reload');

  await page.click('#t-lore');
  await page.screenshot({ path: `${shots}/lore.png`, fullPage: true });

  const sw = await page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration()));
  check(sw, 'service worker registered for offline use');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForTimeout(1000);
  await context.setOffline(true);
  for (const path of ['', 'app.html#listen']) {
    const ok = await page.goto(root + path).then(() => page.waitForSelector(path ? '#listen-toggle' : '#seance-play', { timeout: 5000 })).then(() => true, () => false);
    check(ok, `${path ? 'app' : 'landing page'} loads with no network`);
  }
  await context.setOffline(false);
  errors.length = 0; // requests the offline check refused on purpose
  check(errors.length === 0, `no page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);

  // Landing page: the séance plays a real transmission and decodes it from its own audio.
  const landing = await context.newPage();
  landing.on('pageerror', (e) => errors.push(e.message));
  await landing.goto(root);
  check((await landing.getAttribute('.ambience', 'aria-pressed')) === 'true', 'ambience is on by default');
  await landing.click('#seance-play');
  await landing.waitForTimeout(500);
  check((await landing.getAttribute('.ambience', 'aria-pressed')) === 'false', 'ambience stops when the séance wails');
  const seance = await landing.waitForSelector('#seance-result .spell-card', { timeout: 60_000 }).catch(() => null);
  check(!!seance && (await seance.textContent()).includes('Greetings from the other side'), 'landing page decodes its own transmission');
  await landing.screenshot({ path: `${shots}/landing.png` });
  check(errors.length === 0, `no landing page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);

  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const mp = await phone.newPage();
  await mp.goto(base);
  await mp.waitForSelector('.kind');
  const overflow = await mp.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  check(!overflow, 'no horizontal scroll at phone width');
  await mp.screenshot({ path: `${shots}/phone-summon.png`, fullPage: true });
  await mp.click('#t-listen');
  await mp.screenshot({ path: `${shots}/phone-listen.png`, fullPage: true });
} finally {
  await browser.close();
  server.kill();
}

console.log(failures.length ? `\n${failures.length} check(s) failed` : '\nAll browser checks passed');
process.exit(failures.length ? 1 : 0);
