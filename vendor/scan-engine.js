'use strict';
/* Photo scan engine, copied from the portal by tools/sync-portal.js. Do not edit here. */
const SCAN = { index: null, sigs: '', photos: [], results: [], at: 0 };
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
// the 8 ways a photo can lie (4 turns × mirror) — the best one is compared
function scanGridVariants(g) {
  const at = (a, x, y) => a[y * GRID + x], out = [];
  let cur = g;
  for (let r = 0; r < 4; r++) {
    out.push(cur);
    out.push(Array.from({ length: GRID * GRID }, (_, k) => at(cur, GRID - 1 - (k % GRID), Math.floor(k / GRID))));
    cur = Array.from({ length: GRID * GRID }, (_, k) => { const x = k % GRID, y = Math.floor(k / GRID); return at(cur, y, GRID - 1 - x); });
  }
  return out;
}
const scanInter = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.min(a[i], b[i]); return s; };
function scanCompare(q, c) {
  let grid = 0; for (const v of q.gridVars) { let mn = 0, mx = 0; for (let i = 0; i < v.length; i++) { mn += Math.min(v[i], c.grid[i]); mx += Math.max(v[i], c.grid[i]); } grid = Math.max(grid, mx ? mn / mx : 0); }
  let edges = 0; for (let sh = 0; sh < 12; sh++) { let s = 0; for (let i = 0; i < 12; i++) s += Math.min(q.edges[i], c.edges[(i + sh) % 12]); edges = Math.max(edges, s); }
  const radial = scanInter(q.radial, c.radial), color = scanInter(q.color, c.color);
  return 0.27 * grid + 0.2 * radial + 0.25 * color + 0.13 * edges + 0.1 * (1 - Math.abs(q.aspect - c.aspect)) + 0.05 * (1 - Math.abs(q.fill - c.fill));
}
async function scanAnalyse(src, box) {
  const d = scanPixels(await scanLoadImage(src), box), mask = scanCutout(d), f = scanFeatures(d, mask);
  f.gridVars = scanGridVariants(f.grid);
  // preview: object in colour, background light grey
  const c = document.createElement('canvas'); c.width = d.width; c.height = d.height; const g = c.getContext('2d'), out = g.createImageData(d.width, d.height);
  for (let i = 0; i < mask.length; i++) { const o = i * 4; if (mask[i]) { out.data[o] = d.data[o]; out.data[o + 1] = d.data[o + 1]; out.data[o + 2] = d.data[o + 2]; } else { out.data[o] = 236; out.data[o + 1] = 240; out.data[o + 2] = 245; } out.data[o + 3] = 255; }
  g.putImageData(out, 0, 0);
  return { f, preview: c.toDataURL('image/jpeg', 0.85) };
}
// part pictures → features (kept for this visit; rebuilt when pictures change)
async function scanIndex(progress) {
  const pics = await api('/api/pictures'), sigs = pics.map(p => p.partNo + p.sig).join('|');
  if (SCAN.index && SCAN.sigs === sigs) return SCAN.index;
  const idx = [];
  for (let k = 0; k < pics.length; k++) {
    try { const d = scanPixels(await scanLoadImage(pics[k].image)); idx.push({ ...pics[k], f: scanFeatures(d, scanCutout(d)) }); } catch {}
    if (k % 4 === 0) { progress?.(k / pics.length); await new Promise(r => setTimeout(r)); }
  }
  SCAN.index = idx; SCAN.sigs = sigs; return idx;
}
function scanRank(photos, idx) {
  return idx.map(p => { const s = photos.map(ph => scanCompare(ph.f, p.f)).sort((a, b) => b - a);
      const score = s.length > 1 ? 0.7 * s[0] + 0.3 * (s.reduce((t, v) => t + v, 0) / s.length) : s[0];
      return { ...p, score }; })
    .sort((a, b) => b.score - a.score).slice(0, 12);
}

async function scanRefresh(p) { const r = await scanAnalyse(p.src, p.box); p.f = r.f; p.preview = r.preview; }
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
