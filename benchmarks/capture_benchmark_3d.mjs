import { chromium } from '../node_modules/playwright-core/index.mjs';
import fs from 'node:fs';
import path from 'node:path';

const OUT_DIR = path.resolve(process.argv[2] || 'D:/VigilModelEngine/screenshots/benchmark_v4');
const SPEC_PATH = path.resolve(process.argv[3] || path.join(OUT_DIR, '_models_to_capture.json'));
const STUDIO_URL = process.env.VIGIL_STUDIO_URL || 'http://127.0.0.1:5190';

const items = JSON.parse(fs.readFileSync(SPEC_PATH, 'utf-8'));
const tmpDir = path.join(OUT_DIR, '_tmp_3d');
fs.mkdirSync(tmpDir, { recursive: true });

const results = [];
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'],
});

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const pageErrors = [];
  page.on('console', (m) => { if (m.type() === 'error') pageErrors.push(m.text()); });
  page.on('pageerror', (e) => pageErrors.push(e.message));

  await page.goto(STUDIO_URL, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__vigilViewport?.loaded === true, { timeout: 30000 });
  const canvas = page.locator('canvas').first();

  for (const item of items) {
    const startErrs = pageErrors.length;
    const card = page.locator('[role="button"]', { hasText: item.modelName }).first();
    await card.scrollIntoViewIfNeeded().catch(() => {});
    await card.waitFor({ state: 'visible', timeout: 20000 });
    await card.click();
    await page.waitForFunction(
      (expectedTris) => window.__vigilViewport?.loaded === true && (!expectedTris || window.__vigilViewport?.triangles === expectedTris),
      item.triangles || 0,
      { timeout: 35000 },
    );
    await page.waitForTimeout(900);

    // Pause animation when playing so Front/Back/3Q angles are aligned cleanly
    const pauseBtn = page.locator('button[title="Tạm dừng"], button[title="Pause"]').first();
    if (await pauseBtn.count()) {
      await pauseBtn.click().catch(() => {});
      await page.waitForTimeout(200);
    }

    await page.getByRole('button', { name: /^(Trước|Front)$/i }).first().click();
    await page.waitForTimeout(750);
    await canvas.screenshot({ path: path.join(tmpDir, `${item.id}_front.png`) });

    await page.getByRole('button', { name: /^(Sau|Back)$/i }).first().click();
    await page.waitForTimeout(750);
    await canvas.screenshot({ path: path.join(tmpDir, `${item.id}_back.png`) });

    await page.getByRole('button', { name: /^3\/4$/ }).first().click();
    await page.waitForTimeout(750);
    await canvas.screenshot({ path: path.join(tmpDir, `${item.id}_3q.png`) });

    const newErrors = pageErrors.slice(startErrs);
    results.push({ id: item.id, glErrors: newErrors });
    console.log(`CAPTURED_3D: ${item.id} (errors=${newErrors.length})`);
  }
} finally {
  await browser.close();
}

fs.writeFileSync(path.join(OUT_DIR, '_playwright_results.json'), JSON.stringify(results, null, 2), 'utf-8');
