import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const STUDIO_DIR = 'D:/VigilModelEngine/apps/web-studio';
const OUT_DIR = 'D:/VigilModelEngine/screenshots';
const PORT = 5190;
fs.mkdirSync(OUT_DIR, { recursive: true });

const apiProc = spawn('python', ['D:/VigilModelEngine/services/engine-api/server.py'], {
  cwd: 'D:/VigilModelEngine',
  stdio: ['ignore', 'pipe', 'pipe'],
});

const viteProc = spawn(
  process.execPath,
  ['D:/VigilModelEngine/node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'],
  {
    cwd: STUDIO_DIR,
    stdio: ['ignore', 'pipe', 'pipe'],
  },
);
viteProc.stderr.on('data', (d) => process.stderr.write(`[vite] ${d}`));
apiProc.stderr.on('data', (d) => process.stderr.write(`[api] ${d}`));

async function waitForServer(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

const errors = [];
try {
  await waitForServer('http://127.0.0.1:8787/api/health');
  await waitForServer(`http://127.0.0.1:${PORT}`);

  const browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'],
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console.error: ${m.text()}`);
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));

  await page.goto(`http://127.0.0.1:${PORT}`, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__vigilViewport?.loaded === true, { timeout: 30000 });
  await page.waitForTimeout(1200);

  const stats = await page.evaluate(() => ({ ...window.__vigilViewport }));
  console.log('VIGIL_VIEWPORT_STATS:', JSON.stringify(stats));
  if (!stats.loaded || stats.boneCount < 500) {
    throw new Error(`Unexpected stats: ${JSON.stringify(stats)}`);
  }

  // 1. Generate tab + TripoSG Worker + 4-view upload slots
  await page.screenshot({ path: path.join(OUT_DIR, '01_tripo_generate.png') });
  console.log('SAVED: 01_tripo_generate.png');

  // 2. Segment tab + Part-ID color-coded semantic parts
  await page.getByRole('button', { name: 'Phân vùng', exact: true }).first().click();
  await page.waitForTimeout(300);
  await page.getByRole('switch', { name: /Xem màu phân vùng/ }).click();
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(OUT_DIR, '02_tripo_segment_partid.png') });
  console.log('SAVED: 02_tripo_segment_partid.png');

  // 3. Retopo tab + Wireframe inspection
  await page.getByRole('button', { name: 'Retopo', exact: true }).first().click();
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: 'Lưới', exact: true }).first().click();
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(OUT_DIR, '03_tripo_retopo_wire.png') });
  console.log('SAVED: 03_tripo_retopo_wire.png');

  // 4. Texture tab + Albedo inspection + Delight & Magic Brush UI
  await page.getByRole('button', { name: 'Chất liệu', exact: true }).first().click();
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: 'Albedo', exact: true }).first().click();
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(OUT_DIR, '04_tripo_texture_albedo.png') });
  console.log('SAVED: 04_tripo_texture_albedo.png');

  // 5. Auto-Rig tab + Weight Heatmap active + Skeleton ON
  await page.getByRole('button', { name: 'Auto-Rig', exact: true }).first().click();
  await page.waitForTimeout(300);
  await page.getByRole('switch', { name: /Xem Weight Heatmap/ }).click();
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(OUT_DIR, '05_tripo_autorig_heatmap.png') });
  console.log('SAVED: 05_tripo_autorig_heatmap.png');

  // 6. Animate & QA tab + PBR + Front camera + Split Wipe Compare
  await page.getByRole('button', { name: 'PBR', exact: true }).first().click();
  const skelBtn = page.locator('button[title*="xương"], button[title*="Skeleton"]').first();
  await skelBtn.click();
  await page.getByRole('button', { name: 'Hoạt ảnh & QA', exact: true }).first().click();
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: 'Chia đôi', exact: true }).first().click();
  await page.getByRole('button', { name: 'Front', exact: true }).first().click();
  await page.waitForTimeout(1100);
  await page.screenshot({ path: path.join(OUT_DIR, '06_tripo_animate_compare.png') });
  console.log('SAVED: 06_tripo_animate_compare.png');

  await browser.close();
  if (errors.length) {
    console.error('BROWSER_ERRORS:', errors);
    process.exitCode = 1;
  } else {
    console.log('VIGIL_STUDIO_QA_ZERO_ERRORS');
  }
} finally {
  if (viteProc.pid) {
    spawn('taskkill', ['/PID', String(viteProc.pid), '/T', '/F'], { stdio: 'ignore' });
  }
  if (apiProc.pid) {
    spawn('taskkill', ['/PID', String(apiProc.pid), '/T', '/F'], { stdio: 'ignore' });
  }
}
