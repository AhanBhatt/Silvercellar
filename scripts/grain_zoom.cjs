// SPDX-License-Identifier: GPL-3.0-only
// With the local browser build running (docs/gallery.md), playwright-core and
// gifenc@1.0.3 on NODE_PATH, run node scripts/grain_zoom.cjs from the repo root.
const fs = require('node:fs');
const {chromium} = require('playwright-core');
const {GIFEncoder, quantize, applyPalette} = require('gifenc');

async function prepare(side) {
  const {Renderer} = await import('./ui/client.js');
  const {catalog} = await import('./engine/index.js');
  const {Strata, orbit, reach} = await import('./scope/strata.js');
  const film = await catalog();
  const stock = film.stocks.findIndex(s => s.key === 'ember');
  const recipe = {...film.defaults, stock, seed: 417};
  const photo = await (await fetch('./demos/night.jpg')).blob();
  const renderer = new Renderer();
  const {frameWidth, frameHeight, cell} = await renderer.run(photo, recipe, {maxSize: 400}, 'preview');
  // Hold the edge of the illuminated sign at the center for the whole shot.
  const x = .548 * frameWidth, y = .5 * frameHeight;
  const print = new OffscreenCanvas(side, side);
  const ctx = print.getContext('2d', {willReadFrequently: true});
  const volume = new OffscreenCanvas(side, side);
  const scope = new Strata(volume);
  const smooth = t => t * t * (3 - 2 * t);
  const clamp = t => Math.max(0, Math.min(1, t));
  let loaded = false;

  window.frameAt = async t => {
    const pitch = frameHeight / side / 960 ** smooth(t);
    // Same aperture transition as the browser's Auto view at 1x pixel density.
    const alpha = smooth(clamp((.135 - pitch / cell) / .08));
    if (alpha < 1) {
      const region = {x, y, pitch, width: side, height: side};
      const {data} = await renderer.run(photo, recipe, {region, viewport: true});
      ctx.putImageData(new ImageData(data, side, side), 0, 0);
    }
    if (alpha > 0) {
      // Subsequent views are narrower, so the first complete site set suffices.
      if (!loaded) {
        const radius = reach(side, side, pitch, cell) + 2 * cell;
        scope.setBatch(await renderer.run(photo, recipe, {x, y, radius, stride: 1}, 'sites'));
        loaded = true;
      }
      const turn = smooth(clamp((t - .7) / .3));
      const rotation = orbit(null, 32 * turn, -22 * turn);
      if (!scope.draw({width: side, height: side, pitch, cell, center: [x, y, 9], rotation}))
        throw new Error('Strata draw failed');
      ctx.globalAlpha = alpha;
      ctx.drawImage(volume, 0, 0);
    }
    const pixels = ctx.getImageData(0, 0, side, side);
    return new Uint8Array(pixels.data.buffer).toBase64();
  };
}

(async () => {
  const side = 360, steps = 144;
  const browser = await chromium.launch({channel: process.env.BROWSER_CHANNEL || 'msedge'});
  try {
    const page = await browser.newPage();
    await page.goto((process.env.SITE || 'http://127.0.0.1:7142/') + 'mark.svg');
    await page.evaluate(prepare, side);
    const gif = GIFEncoder();
    for (let i = 0; i <= steps; i++) {
      const data = await page.evaluate(t => window.frameAt(t), i / steps);
      const rgba = Buffer.from(data, 'base64');
      const palette = quantize(rgba, i === 0 || i === steps ? 192 : 64);
      const delay = i === 0 ? 900 : i === steps ? 1100 : 50;
      gif.writeFrame(applyPalette(rgba, palette), side, side, {palette, delay});
    }
    gif.finish();
    fs.writeFileSync('docs/gallery/grain-zoom.gif', gif.bytesView());
  } finally {
    await browser.close();
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
