'use strict';
/* =========================================================
   SP Mobile — spare parts tools for the phone
   vendor/ comes from the portal (sign-in, data, photo scan engine).
   To add a tool: one line in TOOLS and its screens in ROUTES.
   ========================================================= */
const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const svg = d => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICON = {
  back: svg('<path d="M15 5l-7 7 7 7"/>'),
  cam: svg('<path d="M4 8h3l2-2.5h6L17 8h3v11H4z"/><circle cx="12" cy="13.2" r="3.6"/>'),
  pics: svg('<rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M4 16l5-5 4 4 2.5-2.5L20 17"/>'),
  scan: svg('<path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4"/><path d="M12 7.5l3.9 2.25v4.5L12 16.5l-3.9-2.25v-4.5z"/>'),
};
let ME = null, SETTINGS = null, seq = 0;
const has = r => !!ME && (ME.rights || []).includes(r);
const api = async (p, o) => { try { return await window.LocalAPI.call(p, o); } catch (e) { if (e.status === 401) showLogin(); throw e; } };
function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 3000); }
const go = h => { location.hash = h; };
const money = n => (+n).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ' + (SETTINGS?.currency || '');

const TOOLS = [
  { route: 'scan', right: 'tools.photosearch', icon: ICON.scan, name: 'Scan a part', text: 'Find a part from a photo' },
];
// screen → [function, right it needs]
const ROUTES = {
  '': [home], scan: [scanPhotos, 'tools.photosearch'], box: [scanBox, 'tools.photosearch'], results: [scanResults, 'tools.photosearch'],
  part: [partPage], drawing: [drawingPage],
};

/* ---------- sign in ---------- */
function showLogin() { ME = null; $('#app').classList.add('hidden'); $('#login').classList.remove('hidden'); }
async function boot() {
  try { const r = await api('/api/me'); ME = r.user; SETTINGS = r.settings; } catch { return showLogin(); }
  $('#login').classList.add('hidden'); $('#app').classList.remove('hidden'); route();
}
async function signOut() {
  await api('/api/logout', { method: 'POST', body: {} }).catch(() => { });
  Object.assign(SCAN, { photos: [], results: [], index: null }); history.replaceState(null, '', '#/'); showLogin();
}
$('#login-form').addEventListener('submit', e => e.preventDefault());
// "Show" button in the access password field (long to type on a phone)
new MutationObserver(() => {
  const i = $('#gate input[type=password]'); if (!i || i.closest('.pwrow')) return;
  const w = document.createElement('span'), b = document.createElement('button'); w.className = 'pwrow'; i.replaceWith(w); w.append(i, b);
  b.type = 'button'; b.textContent = 'Show';
  b.onclick = e => { e.preventDefault(); const s = i.type === 'password'; i.type = s ? 'text' : 'password'; b.textContent = s ? 'Hide' : 'Show'; };
}).observe(document.body, { childList: true });

/* ---------- frame ---------- */
function screen({ title, back, right = '', html = '', foot = '', cls = '' }) {
  $('#bar').innerHTML = (back ? `<button type="button" id="back" aria-label="Back">${ICON.back}</button>` : '') + `<h1>${esc(title)}</h1>` + (/-test$/.test(window.SP_CONFIG.site) ? '<span class="badge-test">TEST</span>' : '') + right;
  if (back) $('#back').onclick = () => go(back);
  const v = $('#view'); v.className = cls; v.innerHTML = html; v.scrollTop = 0; v.onclick = null; $('#foot').innerHTML = foot;
  return v;
}
async function route() {
  if (!ME) return;
  const my = ++seq, [path, qs] = location.hash.replace(/^#\/?/, '').split('?'), [r, arg] = path.split('/').map(decodeURIComponent);
  const [fn, right] = ROUTES[r] || ROUTES['']; if (right && !has(right)) return go('#/');
  try { await fn(arg, new URLSearchParams(qs), () => my === seq); }
  catch (e) { if (my === seq && ME) screen({ title: 'Error', back: '#/', html: `<p class="warn">${esc(e.message)}</p>` }); }
}
addEventListener('hashchange', route);

function home() {
  screen({
    title: 'SP Mobile', right: '<button type="button" id="out">Sign out</button>',
    html: `<div class="hello"><h2>Hello, ${esc(ME.name)}</h2><p class="muted">${esc(ME.roleName)}${ME.customerName ? ' · ' + esc(ME.customerName) : ''}</p></div>
      ${TOOLS.filter(t => has(t.right)).map(t => `<button type="button" class="tool" data-r="${t.route}"><span class="ic">${t.icon}</span><span><b>${t.name}</b><span class="muted">${t.text}</span></span></button>`).join('') || '<p class="warn">Your account type has no tools on the phone yet.</p>'}
      <p class="small muted ver">Version ${window.SP_CONFIG.version}</p>`,
  });
  $('#out').onclick = signOut;
  $$('.tool').forEach(b => b.onclick = () => go('#/' + b.dataset.r));
}

/* ---------- tool: scan a part ---------- */
const MAX = 5;
async function scanPhotos(_, __, live) {
  const P = SCAN.photos, n = (await api('/api/pictures')).length; if (!live()) return;
  const input = (cam, txt, cls) => `<label class="${cls}">${cam ? ICON.cam : ICON.pics}${txt}<input class="vh" type="file" accept="image/*" ${cam ? 'capture="environment"' : 'multiple'} data-add></label>`;
  const v = screen({
    title: 'Scan a part', back: '#/',
    html: `${n < 10 ? `<p class="warn">${n ? `Only ${n} part${n > 1 ? 's have' : ' has'} a picture` : 'No part has a picture'} in the catalogue. Parts without a picture cannot be found.</p>` : ''}
      <p>${P.length ? 'Grey areas are ignored. Tap a photo to mark the part with a box.' : `Take 1–${MAX} photos of the same part, from different sides. A plain background works best.`}</p>
      ${P.length ? `<div class="photos">${P.map((p, i) => `<div class="ph"><button type="button" class="im" data-box="${i}" aria-label="Mark the part in photo ${i + 1}"><img src="${p.preview}" alt=""></button><button type="button" class="rm" data-rm="${i}" aria-label="Remove photo ${i + 1}"><span>✕</span></button><span class="tag ${p.box ? 'on' : ''}">${p.box ? 'Marked' : 'Mark part'}</span></div>`).join('')}</div>
        ${P.length < MAX ? `<div class="two">${input(true, 'Camera', 'sec')}${input(false, 'Gallery', 'sec')}</div>` : ''}`
      : `<div class="empty">${ICON.scan}<p>Put the part on the floor or a table and fill the picture with it.</p></div>`}
      <p class="note">Photos stay on this phone. Compared with ${n} part picture${n === 1 ? '' : 's'}.</p>`,
    foot: P.length ? '<button type="button" class="go" id="find">Find part</button>' : input(false, 'Gallery', 'sec') + input(true, 'Take photo', 'go'),
  });
  v.onclick = e => {
    const rm = e.target.closest('[data-rm]'), bx = e.target.closest('[data-box]');
    if (rm) { P.splice(+rm.dataset.rm, 1); SCAN.results = []; route(); } else if (bx) go('#/box/' + bx.dataset.box);
  };
  $$('[data-add]').forEach(i => i.onchange = async () => {
    const files = [...i.files], room = MAX - P.length; if (!files.length) return;
    $('#view').innerHTML = '<p class="load">Reading the photo…</p>'; $('#foot').innerHTML = '';
    for (const f of files.slice(0, room)) {
      try { const p = { src: await fileToJpeg(f, 1200), box: null }; await scanRefresh(p); P.push(p); } catch (er) { toast(er.message); }
    }
    if (files.length > room) toast(`Only ${MAX} photos can be used`);
    SCAN.results = []; if (live()) route();
  });
  const f = $('#find');
  if (f) f.onclick = async () => {
    f.disabled = true; f.textContent = 'Comparing…';
    try { const idx = await scanIndex(k => f.textContent = `Reading part pictures… ${Math.round(k * 100)}%`); SCAN.results = scanRank(P, idx); if (live()) go('#/results'); }
    catch (er) { toast(er.message); f.disabled = false; f.textContent = 'Find part'; }
  };
}

function scanBox(i) {
  const p = SCAN.photos[+i]; if (!p) return go('#/scan');
  let b = p.box, start = null;
  screen({
    title: 'Mark the part', back: '#/scan',
    html: `<p>Drag a box around the part. Only what is inside is compared.</p><div class="boxwrap"><img src="${p.src}" alt="Your photo"><div id="scbox" hidden></div></div>`,
    foot: '<button type="button" class="sec" id="nobox">No box</button><button type="button" class="go" id="done">Done</button>',
  });
  const w = $('.boxwrap'), el = $('#scbox'), c = v => Math.min(1, Math.max(0, v));
  const pt = e => { const r = w.getBoundingClientRect(); return [c((e.clientX - r.left) / r.width), c((e.clientY - r.top) / r.height)]; };
  const mk = (s, q) => [Math.min(s[0], q[0]), Math.min(s[1], q[1]), Math.max(s[0], q[0]), Math.max(s[1], q[1])];
  const show = b => { el.hidden = !b; if (b) Object.assign(el.style, { left: b[0] * 100 + '%', top: b[1] * 100 + '%', width: (b[2] - b[0]) * 100 + '%', height: (b[3] - b[1]) * 100 + '%' }); };
  show(b);
  w.onpointerdown = e => { start = pt(e); w.setPointerCapture(e.pointerId); };
  w.onpointermove = e => { if (start) show(mk(start, pt(e))); };
  w.onpointerup = e => { if (!start) return; const n = mk(start, pt(e)); start = null; if (n[2] - n[0] > .04 && n[3] - n[1] > .04) b = n; show(b); };
  w.onpointercancel = () => { start = null; show(b); };
  const save = async x => { p.box = x; SCAN.results = []; await scanRefresh(p); go('#/scan'); };
  $('#done').onclick = () => save(b); $('#nobox').onclick = () => save(null);
}

function scanResults() {
  if (!SCAN.results.length) return go('#/scan');
  const [best, ...rest] = SCAN.results, pct = r => Math.round(r.score * 100) + '%';
  const v = screen({
    title: 'Results', back: '#/scan',
    html: `${best.score < 0.75 ? '<p class="warn">No clear match. The part may not have a picture in the catalogue yet. Try a photo on a plain background, or mark the part with a box.</p>' : '<p class="hint">Compare the picture with your part before you order.</p>'}
      <button type="button" class="best" data-pn="${esc(best.partNo)}"><img src="${esc(best.image)}" alt=""><span class="ln"><span class="pn">${esc(best.partNo)}</span><span class="pct">${pct(best)} alike</span></span><span>${esc(best.description)}</span></button>
      ${rest.length ? `<p class="cap">Other possible parts</p><div class="list">${rest.map(r => `<button type="button" class="row" data-pn="${esc(r.partNo)}"><img src="${esc(r.image)}" alt=""><span class="tx"><b>${esc(r.partNo)}</b><br><span class="small muted">${esc(r.description)}</span></span><span class="pct">${pct(r)}</span></button>`).join('')}</div>` : ''}`,
    foot: '<button type="button" class="sec" id="chg">Change photos</button><button type="button" class="go" id="new">New scan</button>',
  });
  v.onclick = e => { const b = e.target.closest('[data-pn]'); if (b) go('#/part/' + encodeURIComponent(b.dataset.pn)); };
  $('#chg').onclick = () => go('#/scan');
  $('#new').onclick = () => { SCAN.photos = []; SCAN.results = []; go('#/scan'); };
}

/* ---------- part and drawing (for every tool) ---------- */
async function partPage(pn, _, live) {
  const p = await api('/api/parts/' + encodeURIComponent(pn)); if (!live()) return;
  const price = p.yourPrice ?? p.listPrice;
  const rows = [price != null && [p.yourPrice != null ? 'Your price' : 'List price', money(price)],
    p.stock != null ? ['In stock', `${p.stock} ${p.unit || ''}`] : ['Availability', p.availability === 'in_stock' ? 'In stock' : `On order, ${p.leadDays} days`],
    p.location && ['Location', p.location]].filter(Boolean);
  const v = screen({
    title: 'Part', back: SCAN.results.length ? '#/results' : '#/',
    html: `${p.image ? `<img class="hero" src="${esc(p.image)}" alt="">` : ''}
      <div class="ptop"><div><div class="pn">${esc(p.partNo)}</div>${esc(p.description)}</div><button type="button" class="btn" id="copy">Copy number</button></div>
      <dl class="list">${rows.map(([a, b]) => `<dt>${a}</dt><dd>${esc(b)}</dd>`).join('')}</dl>
      <p class="cap">Where it is used</p>${p.whereUsed.length ? `<div class="list">${p.whereUsed.map(w => `<button type="button" class="row" data-a="${esc(w.assemblyId)}" data-p="${esc(w.pos[0])}"><span class="pos">${esc(w.pos[0])}</span><span class="tx">${esc(w.title)}<br><span class="small muted">${esc(w.number)}${w.rev ? ' · Rev ' + esc(w.rev) : ''}</span></span><span class="small muted">Drawing</span></button>`).join('')}</div>` : '<p class="muted">Not found in any drawing.</p>'}`,
  });
  $('#copy').onclick = () => navigator.clipboard.writeText(p.partNo).then(() => toast('Part number copied'), () => toast('Could not copy'));
  v.onclick = e => { const b = e.target.closest('[data-a]'); if (b) go(`#/drawing/${b.dataset.a}?pos=${b.dataset.p}&part=${encodeURIComponent(pn)}`); };
}

async function drawingPage(id, q, live) {
  const back = q.get('part') ? '#/part/' + encodeURIComponent(q.get('part')) : '#/';
  screen({ title: 'Drawing', back, html: '<p class="load">Loading the drawing…</p>' });
  const a = await api('/api/assemblies/' + encodeURIComponent(id)); if (!live()) return;
  const S = a.sheets, onSheet = (s, p) => (s?.hotspots || []).find(h => String(h.pos) === String(p));
  let pos = q.get('pos'), si = Math.max(0, S.findIndex(s => onSheet(s, pos))), z = 1;
  screen({
    title: a.title, back, cls: 'draw',
    html: `${S.length > 1 ? `<div class="tabs">${S.map((_, i) => `<button type="button">Sheet ${i + 1}</button>`).join('')}</div>` : ''}
      <div class="sheet"></div><div class="zoom"><div><button type="button" data-z="0.67" aria-label="Zoom out">−</button><button type="button" data-z="1.5" aria-label="Zoom in">+</button></div></div>
      <div class="lines">${a.items.map(i => `<button type="button" class="row" data-pos="${esc(i.pos)}" data-pn="${esc(i.partNo)}"><span class="pos">${esc(i.pos)}</span><span class="tx"><b>${esc(i.partNo)}</b><br><span class="small muted">${esc(i.part?.description || '')}</span></span><span class="small muted">${esc(i.qty)} pcs</span></button>`).join('')}</div>`,
  });
  const host = $('.sheet'), lines = $('.lines');
  const zoomTo = (n, cx = host.clientWidth / 2, cy = host.clientHeight / 2) => {
    const g = $('svg', host); if (!g) return; n = Math.min(8, Math.max(1, n));
    const k = n / z, x = (host.scrollLeft + cx) * k - cx, y = (host.scrollTop + cy) * k - cy; z = n; g.style.width = z * 100 + '%'; host.scrollTo(x, y);
  };
  const pick = (p, center) => {
    pos = String(p);
    $$('.hs', host).forEach(h => h.classList.toggle('on', h.dataset.pos === pos)); $$('.row', lines).forEach(r => r.classList.toggle('on', r.dataset.pos === pos));
    const r = $('.row.on', lines), h = onSheet(S[si], pos); if (r) lines.scrollTop = r.offsetTop - 60;
    if (h && center) { if (z < 2.5) zoomTo(2.5); const b = $('svg', host).getBoundingClientRect(); host.scrollTo(h.x * b.width - host.clientWidth / 2, h.y * b.height - host.clientHeight / 2); }
  };
  const draw = () => {
    const s = S[si]; if (!s) { host.innerHTML = '<p class="load">This assembly has no drawing.</p>'; return pick(pos); }
    const W = 1000, H = Math.round(W * s.h / s.w);
    host.innerHTML = `<svg viewBox="0 0 ${W} ${H}" style="width:${z * 100}%">${s.rotate === 90 ? `<image href="${esc(s.image)}" width="${H}" height="${W}" transform="translate(${W},0) rotate(90)"/>` : `<image href="${esc(s.image)}" width="${W}" height="${H}"/>`}${(s.hotspots || []).map(h => `<g class="hs" data-pos="${esc(h.pos)}" transform="translate(${h.x * W},${h.y * H})"><circle r="13"/></g>`).join('')}</svg>`;
    $$('.tabs button').forEach((b, i) => b.classList.toggle('on', i === si)); pick(pos, true);
  };
  host.onclick = e => { const h = e.target.closest('.hs'); if (h) pick(h.dataset.pos); };
  // first tap shows the part on the drawing, a second tap opens it
  lines.onclick = e => {
    const r = e.target.closest('.row'); if (!r) return;
    if (r.classList.contains('on')) return go('#/part/' + encodeURIComponent(r.dataset.pn));
    const k = S.findIndex(s => onSheet(s, r.dataset.pos));
    if (k >= 0 && !onSheet(S[si], r.dataset.pos)) { si = k; pos = r.dataset.pos; draw(); } else pick(r.dataset.pos, true);
  };
  $$('.tabs button').forEach((b, i) => b.onclick = () => { si = i; draw(); });
  $$('.zoom button').forEach(b => b.onclick = () => zoomTo(z * b.dataset.z));
  let pinch = null; const span = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  host.addEventListener('touchstart', e => { pinch = e.touches.length === 2 ? { d: span(e.touches), z } : null; }, { passive: true });
  host.addEventListener('touchmove', e => {
    if (!pinch || e.touches.length !== 2) return; e.preventDefault(); const r = host.getBoundingClientRect(), t = e.touches;
    zoomTo(pinch.z * span(t) / pinch.d, (t[0].clientX + t[1].clientX) / 2 - r.left, (t[0].clientY + t[1].clientY) / 2 - r.top);
  }, { passive: false });
  draw();
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.warn);
