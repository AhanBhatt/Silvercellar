// SPDX-License-Identifier: GPL-3.0-only
// Serve build/site on localhost, then run node scripts/tokyo_comparison.cjs <input.jpg>
// with playwright-core and gifenc@1.0.3 available to Node.
const fs = require('node:fs');
const {chromium} = require('playwright-core');
const {GIFEncoder, quantize, nearestColorIndex} = require('gifenc');

async function develop(jpeg) {
  const {Renderer} = await import('./ui/client.js');
  const {catalog} = await import('./engine/profile.js');
  const library = await catalog();
  const blob = new Blob([Uint8Array.fromBase64(jpeg)], {type:'image/jpeg'});
  const renderer = new Renderer();
  const render = async key => {
    const stock = library.stocks.findIndex(s => s.key === key);
    return renderer.run(blob, {...library.defaults, stock, seed:417}, {}, key ? 'develop' : 'original');
  };
  // These are full prints of the same exposure, including the same grain seed.
  const original = await render(null), aura = await render('ember'), arc = await render('arc');
  renderer.close();
  const {width, height} = original;
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d', {willReadFrequently:true});
  function plate(photo, title, align) {
    if (photo.width !== width || photo.height !== height) throw Error('Inconsistent frame sizes');
    ctx.putImageData(new ImageData(photo.data, width, height), 0, 0);
    const read = () => new Uint8Array(ctx.getImageData(0, 0, width, height).data.buffer).toBase64();
    const clean = read();
    ctx.font = '600 25px "Segoe UI", sans-serif';
    const w = Math.ceil(ctx.measureText(title).width) + 36;
    const x = Math.round(25 + (width - w - 50) * align);
    ctx.beginPath();
    ctx.roundRect(x, 25, w, 49, 10);
    ctx.fillStyle = '#0e1013cc';
    ctx.fill();
    ctx.strokeStyle = '#ffffff45';
    ctx.stroke();
    ctx.fillStyle = '#f7f6f2';
    ctx.fillText(title, x + 18, 58);
    return {clean, named:read(), limit:w + 42};
  }
  return {width, height, original:plate(original, 'Original', .5),
    aura:plate(aura, 'Aura 640T', 0), arc:plate(arc, 'Arc 640T', 1)};
}

// Diffuse palette error once per photo. Reusing these indices on every frame
// preserves detail in the night sky without adding a moving noise pattern.
function indexPlate(photo, palette, w, h) {
  const clean = Buffer.from(photo.clean, 'base64'), named = Buffer.from(photo.named, 'base64');
  const plain = new Uint8Array(w*h), tagged = new Uint8Array(w*h);
  const pixel = [0, 0, 0], errors = new Float32Array(3*(w*h + w + 1));
  for (let i = 0; i < w*h; i++) {
    for (let c = 0; c < 3; c++) pixel[c] = clean[4*i+c] + errors[3*i+c];
    const id = nearestColorIndex(palette, pixel);
    plain[i] = id;
    for (let c = 0; c < 3; c++) {
      const err = Math.min(24, Math.max(-24, pixel[c]-palette[id][c])) / 16;
      const j = 3*i+c;
      if (i%w > 0) errors[j+3*w-3] += 3*err;
      errors[j+3*w] += 5*err;
      if (i%w < w-1) {
        errors[j+3] += 7*err;
        errors[j+3*w+3] += err;
      }
    }
    const off = 4*i;
    tagged[i] = clean.readUInt32LE(off) === named.readUInt32LE(off)
      ? id : nearestColorIndex(palette, named.subarray(off,off+3));
  }
  return {plain,tagged};
}

function animate({width:w, height:h, original, aura, arc}) {
  const gif = GIFEncoder(), size = w * h;
  const rgba = data => Buffer.from(data, 'base64');
  // Keep the same color table across the entire wipe to avoid flickering grain.
  const colors = quantize(Buffer.concat([rgba(aura.named), rgba(arc.named)]), 252);
  const dark = colors.length, light = dark + 1;
  colors.push([22,22,24], [248,246,240]);
  const empty = 255;
  const source = quantize(rgba(original.named), 255, {useSqrt:false});
  const {plain, tagged} = indexPlate(original, source, w, h);
  gif.writeFrame(tagged, w, h, {palette:source, delay:1900, dispose:1});
  const mask = {transparent:true, transparentIndex:empty, dispose:1};
  gif.writeFrame(plain.map((p,i) => p===tagged[i] ? empty : p), w, h, {...mask, delay:100});

  const A = indexPlate(aura, colors, w, h), B = indexPlate(arc, colors, w, h);
  const prev = new Uint8Array(size).fill(empty), delta = new Uint8Array(size);
  function wipe(x, delay, reveal = 1) {
    const a = reveal === 1 && x >= aura.limit ? A.tagged : A.plain;
    const b = reveal === 1 && w-x >= arc.limit ? B.tagged : B.plain;
    const edge = Math.round(w * (1-reveal) / 2);
    delta.fill(empty);
    for (let y = 0; y < h; y++) {
      for (let col = edge; col < w-edge; col++) {
        const i = y*w + col;
        const d = Math.abs(col + .5 - x);
        const value = x > 0 && x < w && d < 2 ? (d < 1 ? light : dark) : col < x ? a[i] : b[i];
        if (prev[i] !== value) delta[i] = prev[i] = value;
      }
    }
    gif.writeFrame(delta, w, h, {...mask, palette:colors, delay});
  }
  function move(steps, hold, draw) {
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      draw(t*t*(3-2*t), i === steps ? hold : 40);
    }
  }
  const mid = Math.round(w/2);
  move(19, 1450, (t, ms) => wipe(mid, ms, t));
  move(73, 1200, (t, ms) => wipe(Math.round(mid * (1-t)), ms));
  move(144, 1500, (t, ms) => wipe(Math.round(w * t), ms));
  gif.finish();
  fs.writeFileSync('docs/gallery/tokyo-after-dark.gif', gif.bytesView());
}

(async () => {
  const site = new URL(process.env.SITE || 'http://127.0.0.1:7142/');
  if (!['127.0.0.1','localhost'].includes(site.hostname)) throw Error('Use a local build');
  const browser = await chromium.launch({channel:process.env.BROWSER_CHANNEL || 'msedge'});
  try {
    const page = await browser.newPage();
    await page.route('**/*', route => new URL(route.request().url()).origin === site.origin
      ? route.continue() : route.abort());
    await page.goto(new URL('mark.svg', site).href);
    animate(await page.evaluate(develop, fs.readFileSync(process.argv[2], 'base64')));
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
