'use strict';
/* =========================================================
   Photo scan engine: finds a part from one or more photos. Runs in the browser, nothing is sent anywhere.
   This is the ONLY place where the engine is developed; the phone app and the platform pop-up both use it.
   It knows nothing about screens, sign-in or where the pictures come from.

     ScanEngine.loadPhoto(file)           → picture (data URL) small enough to work with
     ScanEngine.analyse(src, box)         → { f, preview }   box = [x0,y0,x1,y1] in 0..1, or null
     ScanEngine.index(pictures, progress) → part pictures ready to compare; pictures = [{ partNo, description, image, sig, kind }]
                                            kind: 'cad' (from Inventor), 'photo' (real photo) or nothing (not known); a part may have several pictures
     ScanEngine.rank(photos, index, opt)  → the 12 best parts, each with score 0..1 and the picture that fits best (image, kind); photos = [{ f }]
                                            opt.color: 'auto' (default), 'off' (only the shape), 'on' (colour counts a lot, also against CAD)

   Every change that can alter a score: new VERSION, a line in CHANGELOG.md, and tests/ must pass.
   ========================================================= */
(() => {
const VERSION = '2.1.0';
const CACHE = new Map();   // picture → its features, kept for this visit
const SCAN_SIDE = 220, GRID = 16;

function scanLoadImage(src) {
  return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('Picture could not be read')); im.src = src; });
}
// image (optionally a box [x0,y0,x1,y1] in 0..1) → ImageData, longest side SCAN_SIDE
function scanPixels(im, box) {
  const W = im.naturalWidth, H = im.naturalHeight, b = box || [0, 0, 1, 1];
  const sx = b[0] * W, sy = b[1] * H, sw = Math.max(4, (b[2] - b[0]) * W), sh = Math.max(4, (b[3] - b[1]) * H);
  const k = SCAN_SIDE / Math.max(sw, sh), c = document.createElement('canvas');
  c.width = Math.max(8, Math.round(sw * k)); c.height = Math.max(8, Math.round(sh * k));
  const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(im, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return g.getImageData(0, 0, c.width, c.height);
}
// background removal → mask (1 = object)
function scanCutout(d) {
  const { width: W, height: H, data: px } = d, N = W * H, rgb = i => [px[i * 4], px[i * 4 + 1], px[i * 4 + 2]];
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  // border ring → up to 3 background colours (small k-means)
  const ring = []; const r = 3;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (x < r || y < r || x >= W - r || y >= H - r) ring.push(y * W + x);
  let cent = [rgb(ring[0]), rgb(ring[Math.floor(ring.length / 3)]), rgb(ring[Math.floor(2 * ring.length / 3)])];
  let lab = new Uint8Array(ring.length);
  for (let it = 0; it < 6; it++) {
    const sum = cent.map(() => [0, 0, 0, 0]);
    ring.forEach((p, k) => { const c = rgb(p); let best = 0, bd = 1e9; cent.forEach((m, j) => { const dd = dist(c, m); if (dd < bd) { bd = dd; best = j; } }); lab[k] = best; const s = sum[best]; s[0] += c[0]; s[1] += c[1]; s[2] += c[2]; s[3]++; });
    cent = cent.map((m, j) => sum[j][3] ? [sum[j][0] / sum[j][3], sum[j][1] / sum[j][3], sum[j][2] / sum[j][3]] : m);
  }
  const bg = cent.map((m, j) => { let n = 0, v = 0; ring.forEach((p, k) => { if (lab[k] === j) { n++; v += dist(rgb(p), m) ** 2; } }); return { m, n, thr: Math.min(70, Math.max(24, 20 + 2.4 * Math.sqrt(v / Math.max(1, n)))) }; })
    .filter(b => b.n >= ring.length * 0.08);
  const isBg = c => bg.some(b => dist(c, b.m) < b.thr);
  // flood fill from the border through background-coloured pixels (also follows soft gradients)
  const seen = new Uint8Array(N), q = new Int32Array(N); let qh = 0, qt = 0;
  for (const p of ring) if (isBg(rgb(p))) { seen[p] = 1; q[qt++] = p; }
  while (qh < qt) {
    const p = q[qh++], x = p % W, y = (p - x) / W, cp = rgb(p);
    for (const n of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, y > 0 ? p - W : -1, y < H - 1 ? p + W : -1]) {
      if (n < 0 || seen[n]) continue; const cn = rgb(n);
      if (isBg(cn) || dist(cn, cp) < 9) { seen[n] = 1; q[qt++] = n; }
    }
  }
  // holes inside the object that have the background colour (e.g. the hole in a bracket)
  const mask = new Uint8Array(N); for (let i = 0; i < N; i++) mask[i] = seen[i] ? 0 : 1;
  const vis = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    if (!mask[i] || vis[i] || !isBg(rgb(i))) continue;
    const comp = [i]; vis[i] = 1;
    for (let h = 0; h < comp.length; h++) { const p = comp[h], x = p % W, y = (p - x) / W;
      for (const n of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, y > 0 ? p - W : -1, y < H - 1 ? p + W : -1]) if (n >= 0 && !vis[n] && mask[n] && isBg(rgb(n))) { vis[n] = 1; comp.push(n); } }
    if (comp.length > N * 0.002) for (const p of comp) mask[p] = 0;
  }
  // keep the big object(s), drop specks
  const lbl = new Int32Array(N).fill(-1), sizes = [];
  for (let i = 0; i < N; i++) {
    if (!mask[i] || lbl[i] >= 0) continue; const id = sizes.length, st = [i]; lbl[i] = id; let n = 0;
    while (st.length) { const p = st.pop(); n++; const x = p % W, y = (p - x) / W;
      for (const m of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, y > 0 ? p - W : -1, y < H - 1 ? p + W : -1]) if (m >= 0 && mask[m] && lbl[m] < 0) { lbl[m] = id; st.push(m); } }
    sizes.push(n);
  }
  const big = Math.max(0, ...sizes);
  for (let i = 0; i < N; i++) if (mask[i] && sizes[lbl[i]] < Math.max(N * 0.004, big * 0.12)) mask[i] = 0;
  const fg = mask.reduce((s, v) => s + v, 0) / N;
  if (fg < 0.01 || fg > 0.985) mask.fill(1);           // nothing sensible found: use the whole (boxed) picture
  return mask;
}
function scanFeatures(d, mask) {
  const { width: W, height: H, data: px } = d;
  let x0 = W, y0 = H, x1 = -1, y1 = -1, area = 0, cx = 0, cy = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (mask[y * W + x]) { area++; cx += x; cy += y; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1; cx /= area; cy /= area;
  // silhouette grid (longest side → GRID cells, centred)
  const grid = new Float32Array(GRID * GRID), cnt = new Float32Array(GRID * GRID), s = GRID / Math.max(bw, bh), ox = (GRID - bw * s) / 2, oy = (GRID - bh * s) / 2;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const gx = Math.min(GRID - 1, Math.floor((x - x0) * s + ox)), gy = Math.min(GRID - 1, Math.floor((y - y0) * s + oy)), k = gy * GRID + gx; cnt[k]++; if (mask[y * W + x]) grid[k]++; }
  for (let k = 0; k < grid.length; k++) grid[k] = cnt[k] ? grid[k] / cnt[k] : 0;
  // radial profile (turning the part does not change it)
  const radial = new Float32Array(12); let rmax = 1;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (mask[y * W + x]) rmax = Math.max(rmax, Math.hypot(x - cx, y - cy));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (mask[y * W + x]) radial[Math.min(11, Math.floor(Math.hypot(x - cx, y - cy) / rmax * 12))]++;
  // colour histogram: 4 grey levels + 12 hues × 2 saturations
  const color = new Float32Array(28);
  // edge directions (12 bins over 180°), inside the object
  const edges = new Float32Array(12), gray = i => 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const i = y * W + x; if (!mask[i]) continue;
    const r = px[i * 4] / 255, g = px[i * 4 + 1] / 255, b = px[i * 4 + 2] / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), v = mx, sat = mx ? (mx - mn) / mx : 0;
    if (sat < 0.2 || v < 0.15) color[Math.min(3, Math.floor(v * 4))]++;
    else { let h = mx === r ? (g - b) / (mx - mn) : mx === g ? 2 + (b - r) / (mx - mn) : 4 + (r - g) / (mx - mn); h = ((h * 60) + 360) % 360; color[4 + Math.floor(h / 30) * 2 + (sat > 0.55 ? 1 : 0)]++; }
    if (x > 0 && y > 0 && x < W - 1 && y < H - 1) {
      const gx = gray(i + 1) - gray(i - 1), gy = gray(i + W) - gray(i - W), m = Math.hypot(gx, gy);
      if (m > 12) edges[Math.floor(((Math.atan2(gy, gx) + Math.PI) % Math.PI) / Math.PI * 12) % 12] += m;
    }
  }
  const norm = a => { const t = a.reduce((s, v) => s + v, 0) || 1; return Array.from(a, v => +(v / t).toFixed(4)); };
  return { grid: Array.from(grid, v => +v.toFixed(3)), radial: norm(radial), color: norm(color), edges: norm(edges), aspect: Math.min(bw, bh) / Math.max(bw, bh), fill: area / (bw * bh) };
}
// the ways a photo can lie: turned in 24 steps, and mirrored → silhouette grid, aspect and fill of each
const TURNS = 24;
function scanTurns(d, mask) {
  const W = d.width, pts = [], out = []; for (let i = 0; i < mask.length; i++) if (mask[i]) pts.push(i % W, Math.floor(i / W));
  const n = pts.length / 2, X = new Float32Array(n), Y = new Float32Array(n);
  for (let t = 0; t < TURNS; t++) {
    const a = t * 2 * Math.PI / TURNS, c = Math.cos(a), s = Math.sin(a); let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (let i = 0; i < n; i++) { const x = X[i] = pts[2 * i] * c - pts[2 * i + 1] * s, y = Y[i] = pts[2 * i] * s + pts[2 * i + 1] * c; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1, k = GRID / Math.max(bw, bh), ox = (GRID - bw * k) / 2, oy = (GRID - bh * k) / 2, g = new Float32Array(GRID * GRID);
    for (let i = 0; i < n; i++) g[Math.min(GRID - 1, Math.floor((Y[i] - y0 + .5) * k + oy)) * GRID + Math.min(GRID - 1, Math.floor((X[i] - x0 + .5) * k + ox))] += k * k;
    for (let i = 0; i < g.length; i++) g[i] = Math.min(1, g[i]);
    const v = { aspect: Math.min(bw, bh) / Math.max(bw, bh), fill: n / (bw * bh) };
    out.push({ ...v, grid: g }, { ...v, grid: g.map((_, i) => g[i - i % GRID + GRID - 1 - i % GRID]) });
  }
  return out;
}
const scanInter = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.min(a[i], b[i]); return s; };
// how much each thing counts. A CAD picture has its own colours, so colour says nothing there: only the shape counts
const WEIGHTS = { photo: { grid: .27, radial: .2, color: .25, edges: .13, aspect: .1, fill: .05 }, cad: { grid: .36, radial: .2667, color: 0, edges: .1733, aspect: .1333, fill: .0667 },
  color: { grid: .216, radial: .16, color: .4, edges: .104, aspect: .08, fill: .04 } };
const CAD_OFFSET = .05;   // without colour the scores come out higher: this keeps CAD pictures and photos comparable in one list
function scanCompare(q, c, mode) {
  const w = WEIGHTS[mode]; let shape = 0;
  for (const v of q.turns) {
    let mn = 0, mx = 0; for (let i = 0; i < c.grid.length; i++) { const a = v.grid[i], b = c.grid[i]; if (a < b) { mn += a; mx += b; } else { mn += b; mx += a; } }
    shape = Math.max(shape, w.grid * (mx ? mn / mx : 0) + w.aspect * (1 - Math.abs(v.aspect - c.aspect)) + w.fill * (1 - Math.abs(v.fill - c.fill)));
  }
  let edges = 0; for (let sh = 0; sh < 12; sh++) { let s = 0; for (let i = 0; i < 12; i++) s += Math.min(q.edges[i], c.edges[(i + sh) % 12]); edges = Math.max(edges, s); }
  return (mode === 'cad' ? -CAD_OFFSET : 0) + shape + w.radial * scanInter(q.radial, c.radial) + w.color * scanInter(q.color, c.color) + w.edges * edges;
}
async function scanAnalyse(src, box) {
  const d = scanPixels(await scanLoadImage(src), box), mask = scanCutout(d), f = scanFeatures(d, mask);
  f.turns = scanTurns(d, mask);
  // preview: object in colour, background light grey
  const c = document.createElement('canvas'); c.width = d.width; c.height = d.height; const g = c.getContext('2d'), out = g.createImageData(d.width, d.height);
  for (let i = 0; i < mask.length; i++) { const o = i * 4; if (mask[i]) { out.data[o] = d.data[o]; out.data[o + 1] = d.data[o + 1]; out.data[o + 2] = d.data[o + 2]; } else { out.data[o] = 236; out.data[o + 1] = 240; out.data[o + 2] = 245; } out.data[o + 3] = 255; }
  g.putImageData(out, 0, 0);
  return { f, preview: c.toDataURL('image/jpeg', 0.85) };
}
// part pictures → features
async function scanIndex(pics, progress) {
  const idx = [];
  for (let k = 0; k < pics.length; k++) {
    const p = pics[k], key = p.partNo + '|' + p.sig; let f = CACHE.get(key);
    if (!f) {
      try { const d = scanPixels(await scanLoadImage(p.image)); f = scanFeatures(d, scanCutout(d)); CACHE.set(key, f); } catch { continue; }
      if (k % 4 === 0) { progress?.(k / pics.length); await new Promise(r => setTimeout(r)); }
    }
    idx.push({ ...p, f });
  }
  return idx;
}
function scanRank(photos, idx, { color = 'auto' } = {}) {
  const modes = p => color === 'off' ? ['cad'] : color === 'on' ? ['color'] : p.kind === 'cad' ? ['cad'] : ['photo', 'cad'];   // auto: a photo is also compared by shape only, the part may have another paint
  const best = new Map();   // one line per part: its picture that fits best
  for (const p of idx) {
    const s = photos.map(ph => Math.max(...modes(p).map(m => scanCompare(ph.f, p.f, m)))).sort((a, b) => b - a);
    const score = s.length > 1 ? 0.7 * s[0] + 0.3 * (s.reduce((t, v) => t + v, 0) / s.length) : s[0];
    if (!(best.get(p.partNo)?.score >= score)) best.set(p.partNo, { ...p, score });
  }
  return [...best.values()].sort((a, b) => b.score - a.score).slice(0, 12);
}

function fileToJpeg(file, max = 1400) {
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => { const im = new Image(); im.onload = () => {
      const k = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas');
      c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height);
      res(c.toDataURL('image/jpeg', 0.86)); }; im.onerror = () => rej(new Error('Not a picture')); im.src = fr.result; };
    fr.onerror = () => rej(new Error('Could not read the file')); fr.readAsDataURL(file);
  });
}

window.ScanEngine = { VERSION, loadPhoto: fileToJpeg, analyse: scanAnalyse, index: scanIndex, rank: scanRank, reset() { CACHE.clear(); } };
})();
