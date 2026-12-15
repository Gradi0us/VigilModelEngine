import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const dist = fileURLToPath(new URL('../apps/web-studio/dist/', import.meta.url));
const server = createServer(async (req,res) => {
  const path = resolve(dist, '.' + new URL(req.url, 'http://localhost').pathname.replace(/\/$/, '/index.html'));
  const name = relative(dist, path);
  if (name.startsWith('..') || isAbsolute(name)) { res.writeHead(400).end(); return; }
  try {
    const body = await readFile(path);
    const types = {'.js':'text/javascript','.wasm':'application/wasm','.css':'text/css','.html':'text/html','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.ttf':'font/ttf'};
    res.writeHead(200,{'content-type': types[extname(path)] || 'application/octet-stream'}).end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
let browser;
try {
  browser = await chromium.launch({channel:'chrome',headless:true});
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('http://127.0.0.1:'+server.address().port+'/',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(() => document.documentElement.dataset.offlineShell === 'ready' && !!navigator.serviceWorker.controller, {timeout:60000});
  await context.setOffline(true);
  await page.reload({waitUntil:'domcontentloaded'});
  const check = await page.evaluate(async () => {
    const {measureStretch} = await import('/mesh-quality.js');
    const mesh = await fetch('/samples/xianxia_swordsman.glb').then(r => r.arrayBuffer());
    await document.fonts.load('16px "IBM Plex Sans"');
    return {header:new TextDecoder().decode(mesh.slice(0,4)), loaded:document.fonts.check('16px "IBM Plex Sans"'),
      stretch:await measureStretch(new Float32Array([0,0,0, 0,1,0]),new Float32Array([0,0,0, 0,3,0]),new Uint32Array([0,1]))};
  });
  assert.deepEqual(check,{header:'glTF',loaded:true,stretch:{maxStretch:3,overDouble:1,edgeCount:1}});
  console.log('PASS offline reload, sample GLB, bundled font and WASM mesh QA');
} finally {
  await browser?.close();
  server.closeAllConnections();
  server.close();
}
