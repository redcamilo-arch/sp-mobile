'use strict';
/* =========================================================
   Learning from examples: photos that the user links to a part number. The scan compares a new photo with them too
   (nearest example wins), so every confirmed part makes the search better. No outside service.
   Kept in this browser only; Export / Import moves them to another device.
   ========================================================= */
const Learn = (() => {
  const MAX_PER_PART = 10, STORE = 'photos', DBNAME = 'sp-mobile-learn:' + window.SP_CONFIG.site, IMG = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/;
  let dbp = null, cache = null;
  const open = () => dbp ||= new Promise((ok, ko) => { const r = indexedDB.open(DBNAME, 1); r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' }); r.onsuccess = () => ok(r.result); r.onerror = () => { dbp = null; ko(new Error('This browser cannot store photos')); }; });
  async function tx(mode, fn) {
    const d = await open();
    return new Promise((ok, ko) => { const t = d.transaction(STORE, mode), r = fn(t.objectStore(STORE)); t.oncomplete = () => ok(r?.result); t.onerror = t.onabort = () => ko(new Error('The photo could not be saved (storage full?)')); });
  }
  const all = async () => cache ||= (await tx('readonly', s => s.getAll())).sort((a, b) => a.at - b.at);
  const of = async pn => (await all()).filter(x => x.partNo === pn);
  // small copy, only what is inside the box
  async function small(src, box) {
    const im = await new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ko(new Error('Picture could not be read')); i.src = src; });
    const b = box || [0, 0, 1, 1], w = (b[2] - b[0]) * im.naturalWidth, h = (b[3] - b[1]) * im.naturalHeight, k = Math.min(1, 400 / Math.max(w, h)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, b[0] * im.naturalWidth, b[1] * im.naturalHeight, w, h, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', .85);
  }
  async function idOf(pn, image) { const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pn + image)); return [...new Uint8Array(h)].slice(0, 12).map(b => b.toString(16).padStart(2, '0')).join(''); }
  async function put(pn, image) {
    const id = await idOf(pn, image), have = await of(pn); if (have.some(x => x.id === id)) return false;
    if (have.length >= MAX_PER_PART) throw new Error(`A part can have ${MAX_PER_PART} search photos. Remove one first.`);
    await tx('readwrite', s => s.put({ id, partNo: pn, image, at: Date.now() })); cache = null; navigator.storage?.persist?.().catch(() => { }); return true;
  }
  const add = async (pn, src, box) => put(pn, await small(src, box));
  const remove = async id => { await tx('readwrite', s => s.delete(id)); cache = null; };
  /** the learned photos as pictures for the scan engine; parts that are no longer in the catalogue are left out */
  async function pictures(part) {
    const out = []; for (const x of await all()) { const p = await part(x.partNo); if (p) out.push({ partNo: x.partNo, description: p.description, machines: p.machines, kind: 'extra', image: x.image, sig: x.id }); }
    return out;
  }
  const exportText = async () => JSON.stringify({ app: 'sp-mobile-search-photos', v: 1, items: (await all()).map(({ partNo, image }) => ({ partNo, image })) });
  /** only JPEG pictures of known parts are taken over; everything else in the file is ignored */
  async function importText(text, part) {
    let j; try { j = JSON.parse(text); } catch { j = null; }
    if (j?.app !== 'sp-mobile-search-photos' || !Array.isArray(j.items)) throw new Error('This is not a search photos file');
    let added = 0, skipped = 0;
    for (const x of j.items.slice(0, 20000)) {
      if (typeof x?.partNo !== 'string' || !/^\w{1,40}$/.test(x.partNo) || typeof x.image !== 'string' || x.image.length > 300000 || !IMG.test(x.image) || !await part(x.partNo)) { skipped++; continue; }
      try { await put(x.partNo, x.image) ? added++ : skipped++; } catch (e) { if (/storage/.test(e.message)) throw e; skipped++; }
    }
    return { added, skipped };
  }
  return { MAX_PER_PART, all, of, add, remove, pictures, exportText, importText };
})();
