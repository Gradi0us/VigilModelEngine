import { chromium } from '../node_modules/playwright-core/index.mjs';
import path from 'node:path';

const URL = 'http://127.0.0.1:5199/';
const SAMPLE = path.resolve('benchmarks/samples/01_xianxia_studio_front.jpg');
const OUT = path.resolve('screenshots');

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'],
});

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto(URL, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__vigilViewport?.loaded === true, undefined, { timeout: 30000 });
  const topText = await page.locator('header').first().innerText();
  console.log('HEADER_STATUS:', topText.replace(/\s+/g, ' ').trim());

  // 1. Upload Front image inside LeftAssetPanel
  const fileInput = page.locator('aside input[type="file"]').first();
  await fileInput.setInputFiles(SAMPLE);
  await page.waitForTimeout(800);

  // 2. Click V6.5 Multi-View button and wait until both Back & Left slots show generated images
  const mvBtn = page.getByRole('button', { name: /Sinh góc Sau & Trái|Generate Back & Left/i }).first();
  await mvBtn.waitFor({ state: 'visible', timeout: 10000 });
  await mvBtn.click();
  await page.waitForFunction(() => {
    const gridImgs = document.querySelectorAll('aside .grid img');
    return gridImgs.length >= 2;
  }, undefined, { timeout: 150000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, 'v65_verify_studio_refs.png') });
  console.log('MULTIVIEW_SLOTS_POPULATED: true');

  // 3. Click Generate on Vigil V6.5 Offline and wait until a newly built V6.5 model activates in library
  const genBtn = page.locator('button', { hasText: /Tạo mô hình|Generate/i }).last();
  await genBtn.click();
  await page.waitForFunction(() => {
    const ulText = document.querySelector('aside ul')?.innerText || '';
    const v = window.__vigilViewport;
    return /Vigil V6\.5/.test(ulText) && v?.loaded === true && v?.triangles > 100000;
  }, undefined, { timeout: 180000 });
  await page.waitForTimeout(1200);
  console.log('NEW_MODEL_LOADED:', JSON.stringify(await page.evaluate(() => window.__vigilViewport)));

  const pauseBtn = page.locator('button[title="Tạm dừng"], button[title="Pause"]').first();
  if (await pauseBtn.count()) await pauseBtn.click().catch(() => {});

  const canvas = page.locator('canvas').first();
  await page.getByRole('button', { name: 'L', exact: true }).first().click();
  await page.waitForTimeout(1600);
  await canvas.screenshot({ path: path.join(OUT, 'v65_verify_studio_side.png') });

  await page.getByRole('button', { name: /^(Sau|Back)$/i }).first().click();
  await page.waitForTimeout(1600);
  await canvas.screenshot({ path: path.join(OUT, 'v65_verify_studio_back.png') });

  console.log('GL_ERRORS:', errors.length, errors);
} finally {
  await browser.close();
}
