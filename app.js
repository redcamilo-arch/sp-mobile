'use strict';
/* =========================================================
   SP Mobile — spare parts tools for the phone
   vendor/ comes from the portal (sign-in, data); engine/ is the photo scan engine.
   The same app also runs as a pop-up inside the platform (popup.js): then it uses the platform's sign-in and data.
   To add a tool: one line in TOOLS and its screens in ROUTES.
   ========================================================= */
const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const svg = d => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICON = {
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  back: svg('<path d="M15 5l-7 7 7 7"/>'),
  cam: svg('<path d="M4 8h3l2-2.5h6L17 8h3v11H4z"/><circle cx="12" cy="13.2" r="3.6"/>'),
  pics: svg('<rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M4 16l5-5 4 4 2.5-2.5L20 17"/>'),
  opts: svg('<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.6"/><circle cx="8" cy="17" r="2.6"/>'),
  scan: svg('<path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4"/><path d="M12 7.5l3.9 2.25v4.5L12 16.5l-3.9-2.25v-4.5z"/>'),
};
const POPUP = !!window.SP_POPUP, host = () => window.parent.SPMobile;
const SCAN = { photos: [], results: [] };
let ME = null, SETTINGS = null, seq = 0;
const has = r => !!ME && (ME.rights || []).includes(r);
const api = async (p, o) => { try { return await window.LocalAPI.call(p, o); } catch (e) { if (e.status === 401) showLogin(); throw e; } };
function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 3000); }
const go = h => { if (POPUP) location.replace(h); else location.hash = h; };   // pop-up: the platform's Back button must not walk through our screens
const money = n => (+n).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ' + (SETTINGS?.currency || '');

const TOOLS = [
  { route: 'scan', right: 'tools.photosearch', icon: ICON.scan, name: 'Scan a part', text: 'Find a part from a photo' },
  { route: 'teach', right: 'admin.parts.edit', icon: ICON.pics, name: 'Search photos', text: 'Add your own photos to a part number, so the scan finds it' },
];
// screen → [function, right it needs]
const ROUTES = {
  '': [home], scan: [scanPhotos, 'tools.photosearch'], box: [scanBox, 'tools.photosearch'], results: [scanResults, 'tools.photosearch'],
  teach: [teachPage, 'admin.parts.edit'], check: [checkPage, 'admin.parts.edit'],
  part: [partPage], drawing: [drawingPage],
};

/* ---------- sign in ---------- */
function showLogin() {
  ME = null; if (POPUP) { clearScan(); return host().close(); }   // the platform has its own sign-in
  $('#app').classList.add('hidden'); $('#login').classList.remove('hidden');
}
function clearScan() { SCAN.photos = []; SCAN.results = []; SCAN.done = SCAN.optsOpen = false; Object.assign(OPT, { machine: '', words: '' }); ScanEngine.reset(); }
async function refreshPhoto(p) { const r = await ScanEngine.analyse(p.src, p.box); p.f = r.f; p.preview = r.preview; }
async function boot() {
  try { const r = await api('/api/me'); if (ME && ME.id !== r.user.id) clearScan(); ME = r.user; SETTINGS = r.settings; } catch { return showLogin(); }
  $('#login').classList.add('hidden'); $('#app').classList.remove('hidden'); route();
}
async function signOut() {
  await api('/api/logout', { method: 'POST', body: {} }).catch(() => { });
  clearScan(); history.replaceState(null, '', '#/'); showLogin();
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
  if (POPUP) { if (back === '#/') back = ''; right = `<button type="button" id="close" aria-label="Close">${ICON.close}</button>`; }
  $('#bar').innerHTML = (back ? `<button type="button" id="back" aria-label="Back">${ICON.back}</button>` : '') + `<h1>${esc(title)}</h1>` + (!POPUP && /-test$/.test(window.SP_CONFIG.site) ? '<span class="badge-test">TEST</span>' : '') + right;
  if (back) $('#back').onclick = () => go(back);
  if (POPUP) $('#close').onclick = () => host().close();
  const v = $('#view'); v.className = cls; v.innerHTML = html; v.scrollTop = 0; v.onclick = null; $('#foot').innerHTML = foot;
  return v;
}
async function route() {
  if (!ME) return;
  const my = ++seq, [path, qs] = location.hash.replace(/^#\/?/, '').split('?'), [r, arg] = path.split('/').map(decodeURIComponent);
  const [fn, right] = ROUTES[r || (POPUP ? 'scan' : '')] || ROUTES['']; if (right && !has(right)) return POPUP ? host().close() : go('#/');
  try { await fn(arg, new URLSearchParams(qs), () => my === seq); }
  catch (e) { if (my === seq && ME) screen({ title: 'Error', back: '#/', html: `<p class="warn">${esc(e.message)}</p>` }); }
}
addEventListener('hashchange', route);

function home() {
  screen({
    title: 'SP Mobile', right: '<button type="button" id="out">Sign out</button>',
    html: `<div class="hello"><h2>Hello, ${esc(ME.name)}</h2><p class="muted">${esc(ME.roleName)}${ME.customerName ? ' · ' + esc(ME.customerName) : ''}</p></div>
      ${TOOLS.filter(t => has(t.right)).map(t => `<button type="button" class="tool" data-r="${t.route}"><span class="ic">${t.icon}</span><span><b>${t.name}</b><span class="muted">${t.text}</span></span></button>`).join('') || '<p class="warn">Your account type has no tools on the phone yet.</p>'}
      <p class="small muted ver">Version ${window.SP_CONFIG.version} · Scan engine ${ScanEngine.VERSION}</p>`,
  });
  $('#out').onclick = signOut;
  $$('.tool').forEach(b => b.onclick = () => go('#/' + b.dataset.r));
}

/* ---------- tool: scan a part ---------- */
const KIND = { cad: 'CAD', photo: 'Real photo', extra: 'Search photo' }, kindTag = k => KIND[k] ? `<span class="kind">${KIND[k]}</span>` : '';
const MAX = 5, PC = POPUP && matchMedia('(pointer: fine)').matches;   // on a computer there is no camera button, only files
// search options: colour is remembered on this device, machine and words only for this visit
const OPT = { color: 'auto', machine: '', words: '' }, COLORS = { auto: ['Auto', 'Photos are compared with and without colour, CAD pictures only by shape.'], off: ['Ignore', 'Only the shape counts. Use this when the part may have another colour than in the catalogue.'], on: ['Important', 'Colour counts a lot. Use this when the catalogue picture has the true colour.'] };
try { const c = localStorage.getItem('sp-mobile-color'); if (COLORS[c]) OPT.color = c; } catch { }
const plain = s => String(s || '').toLowerCase().replace(/(\d)\s*[x×]\s*(?=\d)/g, '$1x').replace(/,/g, '.');
const filtered = pics => { const w = plain(OPT.words).split(/\s+/).filter(Boolean); return pics.filter(p => (!OPT.machine || (p.machines || []).includes(OPT.machine)) && w.every(x => plain(p.partNo + ' ' + p.description).includes(x))); };
const partCount = pics => new Set(pics.map(p => p.partNo)).size;
function optionsHtml(pics, machines) {
  const on = [OPT.color !== 'auto' && 'Colour: ' + COLORS[OPT.color][0].toLowerCase(), OPT.machine && (machines.find(m => m.id === OPT.machine)?.name || ''), OPT.words && `“${OPT.words}”`].filter(Boolean);
  return `<details class="opts" ${SCAN.optsOpen ? 'open' : ''}><summary>${ICON.opts}<span>Search options<br><span class="small muted">${esc(on.join(' · ') || 'All parts, colour automatic')}</span></span></summary>
    <div class="f"><span class="lb" id="clb">Colour</span><div class="seg" role="radiogroup" aria-labelledby="clb">${Object.entries(COLORS).map(([k, [n]]) => `<label><input type="radio" name="color" value="${k}" ${k === OPT.color ? 'checked' : ''}><span>${n}</span></label>`).join('')}</div><p class="small muted">${COLORS[OPT.color][1]}</p></div>
    ${machines.length && pics.some(p => p.machines) ? `<label class="f"><span class="lb">Machine</span><select id="omach"><option value="">All machines</option>${machines.map(m => `<option value="${esc(m.id)}" ${m.id === OPT.machine ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></label>` : ''}
    <label class="f"><span class="lb">Words or size in the part name</span><input id="owords" type="search" value="${esc(OPT.words)}" placeholder="e.g. M8 or 25x2" autocomplete="off"></label>
    ${OPT.machine || OPT.words || OPT.color !== 'auto' ? '<button type="button" class="sec" id="oclear">Clear options</button>' : ''}
    <p class="small muted">${partCount(filtered(pics))} of ${partCount(pics)} parts with a picture are compared.</p></details>`;
}
function bindOptions(changed) {
  const d = $('.opts'); d.ontoggle = () => { SCAN.optsOpen = d.open; };
  d.onchange = e => {
    if (e.target.name === 'color') { OPT.color = e.target.value; try { localStorage.setItem('sp-mobile-color', OPT.color); } catch { } }
    else if (e.target.id === 'omach') OPT.machine = e.target.value; else if (e.target.id === 'owords') OPT.words = e.target.value.trim(); else return;
    changed();
  };
  const c = $('#oclear'); if (c) c.onclick = () => { Object.assign(OPT, { color: 'auto', machine: '', words: '' }); try { localStorage.removeItem('sp-mobile-color'); } catch { } changed(); };
}
// part for a learned photo: name and machines, or null when the number is not in the catalogue
const PARTS = new Map();
async function partInfo(pn) {
  if (!PARTS.has(pn)) {
    const p = await api('/api/parts/' + encodeURIComponent(pn)).catch(e => { if (e.status === 404) return null; throw e; });
    const ids = new Set((p?.whereUsed || []).map(w => w.assemblyId)), ms = p ? await api('/api/catalog') : [];
    PARTS.set(pn, p && { description: p.description || '', machines: ms.filter(m => m.overviewId && ids.has(m.overviewId) || (m.assemblyIds || []).some(a => ids.has(a))).map(m => m.id) });
  }
  return PARTS.get(pn);
}
async function allPictures() {
  const base = await api('/api/pictures'); let own = []; try { own = await Learn.pictures(partInfo); } catch (e) { console.warn(e); }
  return [...base, ...own];
}
const canTeach = () => has('admin.parts.edit');
async function teachScan(pn) {
  let n = 0; try { for (const p of SCAN.photos) if (await Learn.add(pn, p.src, p.box)) n++; toast(n ? `Learned: ${n} photo${n > 1 ? 's' : ''} saved for ${pn}` : 'These photos were already saved'); return true; } catch (e) { toast(e.message); return false; }
}
async function findParts(pics, progress) { SCAN.results = ScanEngine.rank(SCAN.photos, await ScanEngine.index(filtered(pics), progress), { color: OPT.color }); SCAN.done = true; }

async function scanPhotos(_, __, live) {
  const P = SCAN.photos, pics = await allPictures(), machines = await api('/api/catalog'), n = partCount(pics); if (!live()) return;
  const input = (cam, txt, cls) => `<label class="${cls}">${cam ? ICON.cam : ICON.pics}${txt}<input class="vh" type="file" accept="image/*" ${cam ? 'capture="environment"' : 'multiple'} data-add></label>`;
  const v = screen({
    title: 'Scan a part', back: '#/',
    html: `${n < 10 ? `<p class="warn">${n ? `Only ${n} part${n > 1 ? 's have' : ' has'} a picture` : 'No part has a picture'} in the catalogue. Parts without a picture cannot be found.</p>` : ''}
      <p>${P.length ? 'Grey areas are ignored. Tap a photo to mark the part with a box.' : `${PC ? 'Add' : 'Take'} 1–${MAX} photos of the same part, from different sides. A plain background works best.`}</p>
      ${P.length ? `<div class="photos">${P.map((p, i) => `<div class="ph"><button type="button" class="im" data-box="${i}" aria-label="Mark the part in photo ${i + 1}"><img src="${p.preview}" alt=""></button><button type="button" class="rm" data-rm="${i}" aria-label="Remove photo ${i + 1}"><span>✕</span></button><span class="tag ${p.box ? 'on' : ''}">${p.box ? 'Marked' : 'Mark part'}</span></div>`).join('')}</div>
        ${P.length < MAX ? `<div class="two">${PC ? input(false, 'Add photos', 'sec') : input(true, 'Camera', 'sec') + input(false, 'Gallery', 'sec')}</div>` : ''}`
      : `<div class="empty">${ICON.scan}<p>Put the part on the floor or a table and fill the picture with it.</p></div>`}
      ${optionsHtml(pics, machines)}
      <p class="note">Photos stay on this ${POPUP ? 'device' : 'phone'}.</p>`,
    foot: P.length ? '<button type="button" class="go" id="find">Find part</button>' : PC ? input(false, 'Add photos', 'go') : input(false, 'Gallery', 'sec') + input(true, 'Take photo', 'go'),
  });
  v.onclick = e => {
    const rm = e.target.closest('[data-rm]'), bx = e.target.closest('[data-box]');
    if (rm) { P.splice(+rm.dataset.rm, 1); SCAN.results = []; route(); } else if (bx) go('#/box/' + bx.dataset.box);
  };
  $$('[data-add]').forEach(i => i.onchange = async () => {
    const files = [...i.files], room = MAX - P.length; if (!files.length) return;
    $('#view').innerHTML = '<p class="load">Reading the photo…</p>'; $('#foot').innerHTML = '';
    for (const f of files.slice(0, room)) {
      try { const p = { src: await ScanEngine.loadPhoto(f, 1200), box: null }; await refreshPhoto(p); P.push(p); } catch (er) { toast(er.message); }
    }
    if (files.length > room) toast(`Only ${MAX} photos can be used`);
    SCAN.results = []; if (live()) route();
  });
  bindOptions(() => { SCAN.results = []; SCAN.done = false; route(); });
  const f = $('#find');
  if (f) f.onclick = async () => {
    f.disabled = true; f.textContent = 'Comparing…';
    try { await findParts(pics, k => f.textContent = `Reading part pictures… ${Math.round(k * 100)}%`); if (live()) go('#/results'); }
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
  const save = async x => { p.box = x; SCAN.results = []; await refreshPhoto(p); go('#/scan'); };
  $('#done').onclick = () => save(b); $('#nobox').onclick = () => save(null);
}

async function scanResults(_, __, live) {
  if (!SCAN.done || !SCAN.photos.length) return go('#/scan');
  const pics = await allPictures(), machines = await api('/api/catalog'); if (!live()) return;
  const [best, ...rest] = SCAN.results, pct = r => Math.round(r.score * 100) + '%';
  const v = screen({
    title: 'Results', back: '#/scan',
    html: `${!best ? '<p class="warn">No part fits these search options. Clear an option and try again.</p>' : best.score < 0.75 ? '<p class="warn">No clear match. The part may not have a picture in the catalogue yet. Try a photo on a plain background, or mark the part with a box.</p>' : '<p class="hint">Compare the picture with your part before you order.</p>'}
      ${optionsHtml(pics, machines)}
      ${!best ? '' : `<button type="button" class="best" data-pn="${esc(best.partNo)}"><img src="${esc(best.image)}" alt=""><span class="ln"><span class="pn">${esc(best.partNo)}</span><span class="pct">${pct(best)} alike</span></span><span>${esc(best.description)}</span>${kindTag(best.kind)}</button>${canTeach() ? `<div class="two"><button type="button" class="sec" id="yes">✓ This is the part</button><button type="button" class="sec" id="other">Another part</button></div>` : ''}
      ${rest.length ? `<p class="cap">Other possible parts</p><div class="list">${rest.map(r => `<button type="button" class="row" data-pn="${esc(r.partNo)}"><img src="${esc(r.image)}" alt=""><span class="tx"><b>${esc(r.partNo)}</b><br><span class="small muted">${esc(r.description)}</span>${kindTag(r.kind)}</span><span class="pct">${pct(r)}</span></button>`).join('')}</div>` : ''}`}`,
    foot: '<button type="button" class="sec" id="chg">Change photos</button><button type="button" class="go" id="new">New scan</button>',
  });
  v.onclick = e => { const b = e.target.closest('[data-pn]'); if (!b) return; if (POPUP) host().part(b.dataset.pn); else go('#/part/' + encodeURIComponent(b.dataset.pn)); };
  bindOptions(async () => { try { await findParts(pics, k => { $('.opts .muted').textContent = `Reading part pictures… ${Math.round(k * 100)}%`; }); } catch (er) { toast(er.message); } if (live()) route(); });
  if ($('#yes')) { $('#yes').onclick = async e => { e.target.disabled = true; if (!await teachScan(best.partNo)) e.target.disabled = false; }; $('#other').onclick = () => go('#/teach'); }
  $('#chg').onclick = () => go('#/scan');
  $('#new').onclick = () => { SCAN.photos = []; SCAN.results = []; go('#/scan'); };
}

/* ---------- tool: search photos (the scan learns from them) ---------- */
async function teachPage(pn, _, live) {
  const back = SCAN.done && SCAN.photos.length ? '#/results' : POPUP ? '#/scan' : '#/';
  if (pn) {
    const p = await partInfo(pn), mine = await Learn.of(pn); if (!live()) return; if (!p) { toast('Part number not found'); return go('#/teach'); }
    const input = (cam, txt, cls) => `<label class="${cls}">${cam ? ICON.cam : ICON.pics}${txt}<input class="vh" type="file" accept="image/*" ${cam ? 'capture="environment"' : 'multiple'} data-add></label>`;
    const v = screen({
      title: 'Search photos', back: '#/teach',
      html: `<p class="pn">${esc(pn)}</p><p>${esc(p.description)}</p><p class="hint" style="margin-top:12px">Best: 3 photos on a plain background – from the side, almost from above, and from the other side.</p>
        ${SCAN.photos.length ? `<button type="button" class="sec" id="scanned" style="width:100%">Add the ${SCAN.photos.length} photo${SCAN.photos.length > 1 ? 's' : ''} from the last scan</button>` : ''}
        <div class="photos">${mine.map((x, i) => `<div class="ph"><img src="${x.image}" alt="Search photo ${i + 1}"><button type="button" class="rm" data-rm="${x.id}" aria-label="Remove photo ${i + 1}"><span>✕</span></button></div>`).join('')}</div>
        <p class="note">${mine.length} of ${Learn.MAX_PER_PART} photos. Only used for the search and saved in this browser only.</p>`,
      foot: mine.length >= Learn.MAX_PER_PART ? '' : PC ? input(false, 'Add photos', 'go') : input(false, 'Gallery', 'sec') + input(true, 'Take photo', 'go'),
    });
    v.onclick = async e => { const b = e.target.closest('[data-rm]'); if (b && confirm('Remove this search photo?')) { await Learn.remove(b.dataset.rm).catch(x => toast(x.message)); route(); } };
    if ($('#scanned')) $('#scanned').onclick = async () => { await teachScan(pn); if (live()) route(); };
    $$('[data-add]').forEach(i => i.onchange = async () => {
      const files = [...i.files]; $('#foot').innerHTML = '<p class="load" style="padding:14px;flex:1">Saving…</p>'; let n = 0;
      for (const f of files) { try { if (await Learn.add(pn, await ScanEngine.loadPhoto(f, 1200))) n++; } catch (er) { toast(er.message); break; } }
      if (n) toast(`${n} photo${n > 1 ? 's' : ''} saved`); if (live()) route();
    });
    return;
  }
  const list = await Learn.all(), by = new Map(); for (const x of list) by.set(x.partNo, [...(by.get(x.partNo) || []), x]);
  const rows = []; for (const [n, xs] of by) rows.push([n, xs, (await partInfo(n))?.description ?? 'Not in the catalogue']); if (!live()) return;
  screen({
    title: 'Search photos', back,
    html: `<form id="tf"><label class="lb" for="tq">Part number</label><div class="two" style="margin-top:6px"><input id="tq" class="inp" inputmode="numeric" autocomplete="off" required placeholder="e.g. 1010010380"><button class="go" style="flex:none">Open</button></div></form>
      <p class="note">The scan also compares with these photos. They are saved in this browser only: use Export and Import to take them to another phone or computer.</p>
      ${rows.length ? `<p class="cap">${list.length} photo${list.length > 1 ? 's' : ''} of ${rows.length} part${rows.length > 1 ? 's' : ''}</p><div class="list">${rows.map(([n, xs, d]) => `<button type="button" class="row" data-t="${esc(n)}"><img src="${xs[0].image}" alt=""><span class="tx"><b>${esc(n)}</b><br><span class="small muted">${esc(d)}</span></span><span class="pct">${xs.length}</span></button>`).join('')}</div>
      <button type="button" class="sec" id="chk" style="width:100%;margin-top:14px">Check my search</button>` : ''}`,
    foot: `${list.length ? '<button type="button" class="sec" id="exp">Export</button>' : ''}<label class="sec">Import<input class="vh" type="file" accept=".json,application/json" id="imp"></label>`,
  });
  $('#tf').onsubmit = async e => { e.preventDefault(); const n = $('#tq').value.trim(); if (/^\w+$/.test(n) && await partInfo(n)) go('#/teach/' + encodeURIComponent(n)); else toast('Part number not found'); };
  $$('[data-t]').forEach(b => b.onclick = () => go('#/teach/' + encodeURIComponent(b.dataset.t)));
  if ($('#chk')) $('#chk').onclick = () => go('#/check');
  if ($('#exp')) $('#exp').onclick = async () => {
    const f = new File([await Learn.exportText()], `search-photos-${new Date().toISOString().slice(0, 10)}.json`, { type: 'application/json' });
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [f] })) return navigator.share({ files: [f] }).catch(() => { });
    const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  };
  $('#imp').onchange = async e => {
    const f = e.target.files[0]; if (!f) return; if (f.size > 2e8) return toast('The file is too big');
    toast('Importing…'); try { const r = await Learn.importText(await f.text(), partInfo); toast(`${r.added} photos added${r.skipped ? `, ${r.skipped} skipped` : ''}`); } catch (er) { toast(er.message); } if (live()) route();
  };
}
// every learned photo is searched as if it were new (it is left out of the comparison itself)
async function checkPage(_, __, live) {
  const v = screen({ title: 'Check my search', back: '#/teach', html: '<p class="load">Checking…</p>' });
  const idx = await ScanEngine.index(await allPictures()), counts = {}; for (const p of idx) counts[p.partNo] = (counts[p.partNo] || 0) + 1;
  const tests = idx.filter(p => p.kind === 'extra' && counts[p.partNo] > 1), res = { auto: [0, 0], off: [0, 0], on: [0, 0] }, bad = new Map();
  for (const [i, t] of tests.entries()) {
    const ph = await ScanEngine.analyse(t.image, null), rest = idx.filter(p => p !== t);
    for (const c in res) { const at = ScanEngine.rank([ph], rest, { color: c }).findIndex(r => r.partNo === t.partNo); if (at === 0) res[c][0]++; else if (c === OPT.color) bad.set(t.partNo, (bad.get(t.partNo) || 0) + 1); if (at >= 0 && at < 3) res[c][1]++; }
    if (!live()) return; if (i % 3 === 0) { v.innerHTML = `<p class="load">Checking… ${Math.round(i / tests.length * 100)}%</p>`; await new Promise(r => setTimeout(r)); }
  }
  if (!live()) return; if (!tests.length) { v.innerHTML = '<p class="warn">Add at least 2 photos of the same part first.</p>'; return; }
  const score = c => res[c][0] * 1000 + res[c][1], best = Object.keys(res).reduce((a, c) => score(c) > score(a) ? c : a, OPT.color);
  v.innerHTML = `<p>${tests.length} of your photos were searched again, each one as if it were new.</p><p class="cap">Correct part found</p><dl class="list"><dt>Colour</dt><dd>First · in first 3</dd>${Object.keys(res).map(c => `<dt>${COLORS[c][0]}${c === OPT.color ? ' (now)' : ''}</dt><dd>${res[c][0]} · ${res[c][1]} of ${tests.length}</dd>`).join('')}</dl>
    ${best !== OPT.color ? `<button type="button" class="go" id="use" style="width:100%;margin-top:14px">Use “${COLORS[best][0]}”</button>` : '<p class="hint" style="margin-top:12px">Your colour setting is already the best for these photos.</p>'}
    ${bad.size ? `<p class="cap">Needs more photos</p><div class="list">${[...bad.keys()].map(n => `<button type="button" class="row" data-t="${esc(n)}"><span class="tx"><b>${esc(n)}</b></span><span class="small muted">Add photos</span></button>`).join('')}</div>` : ''}`;
  $$('[data-t]').forEach(b => b.onclick = () => go('#/teach/' + encodeURIComponent(b.dataset.t)));
  if ($('#use')) $('#use').onclick = () => { OPT.color = best; try { localStorage.setItem('sp-mobile-color', best); } catch { } toast('Colour setting changed'); route(); };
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
    html: `${p.image && p.imageCad ? `<div class="pair">${[['photo', p.image], ['cad', p.imageCad]].map(([k, u]) => `<figure><img class="hero" src="${esc(u)}" alt=""><figcaption>${KIND[k]}</figcaption></figure>`).join('')}</div>` : p.image || p.imageCad ? `<img class="hero" src="${esc(p.image || p.imageCad)}" alt="">${p.image ? '' : kindTag('cad')}` : ''}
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

if (POPUP) addEventListener('keydown', e => { if (e.key === 'Escape') host().close(); });
else if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.warn);
