'use strict';
{
/* ================= outils ================= */
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const norm = n => String(n || '').split('//')[0].normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[’'`]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const bucketOf = k => /[a-z]/.test(k[0]) ? k[0] : '0';   /* les cartes sont rangées en ligne par première lettre */
const sleep = ms => new Promise(r => setTimeout(r, ms));
const plural = (n, w) => n + ' ' + w + (n > 1 ? 's' : '');
const BASICS = new Set(['plains', 'island', 'swamp', 'mountain', 'forest', 'wastes'].flatMap(b => [b, 'snow covered ' + b]));
const RAR = { common: 'Commune', uncommon: 'Peu commune', rare: 'Rare', mythic: 'Mythique', other: 'Spéciale' };
const safeUrl = u => (typeof u === 'string' && u.startsWith('https://')) ? u : '';

/* ================= stockage ================= */
const KEY = 'mtg-collection-v1';
let state = { cards: {}, decks: {} }, owner = null;   /* owner : uid du compte dont ces données sont la copie, null = cartes saisies sans compte */
try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && s.cards) { state = { cards: s.cards || {}, decks: s.decks || {} }; owner = s.owner || null; } } catch (e) {}
function storeLocal() { try { localStorage.setItem(KEY, JSON.stringify({ ...state, owner })); } catch (e) { $('scanmsg').className = 'status err'; $('scanmsg').textContent = 'Stockage plein ou bloqué : exporte ta collection.'; } }
function save() { storeLocal(); renderStats(); cloud.push(); }
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

/* Versions (éditions) d'une carte : c.v = { "set:numéro": { set, num, sn, qty, foil } }.
   c.qty et c.foil restent les totaux ; ce qui n'est attribué à aucune version est « version inconnue ». */
const vkey = v => v.set + ':' + v.num;
const verImg = (set, num, size) => 'https://api.scryfall.com/cards/' + encodeURIComponent(set) + '/' + encodeURIComponent(num) + '?format=image&version=' + (size || 'normal');
const vlist = c => Object.entries(c.v || {}).map(([k, x]) => ({ k, ...x }));
const unknownQty = c => c.qty - vlist(c).reduce((s, x) => s + x.qty, 0);
function fixVersions(c) {
  let over = -unknownQty(c);
  for (const x of vlist(c).reverse()) {
    if (over <= 0) break; const t = Math.min(over, x.qty), e = c.v[x.k]; e.qty -= t; over -= t;
    if ((e.foil || 0) > e.qty) { c.foil = Math.max(0, (c.foil || 0) - (e.foil - e.qty)); e.foil = e.qty; if (!c.foil) delete c.foil; }
    if (!e.qty) delete c.v[x.k];
  }
  let fo = vlist(c).reduce((s, x) => s + (x.foil || 0), 0) - (c.foil || 0);
  for (const x of vlist(c)) { if (c.v[x.k].foil > c.v[x.k].qty) { fo -= c.v[x.k].foil - c.v[x.k].qty; c.v[x.k].foil = c.v[x.k].qty; } }
  for (const x of vlist(c).reverse()) { if (fo <= 0) break; const t = Math.min(fo, x.foil || 0); c.v[x.k].foil -= t; fo -= t; }
  for (const x of vlist(c)) if (!c.v[x.k].foil) delete c.v[x.k].foil;
  if (c.v && !Object.keys(c.v).length) delete c.v;
}
function addVersion(c, v, qty, foil) {
  c.v = c.v || {}; const k = vkey(v), e = c.v[k] || { set: v.set, num: v.num, sn: v.sn || '', qty: 0 };
  e.qty += qty; if (foil) e.foil = (e.foil || 0) + foil; c.v[k] = e;
}
function addCard(c, qty = 1, foil = 0) {
  const k = norm(c.name); if (!k || qty <= 0) return;
  const cur = state.cards[k], total = (cur ? cur.qty : 0) + qty, fo = Math.min(total, ((cur && cur.foil) || 0) + Math.max(0, foil || 0));
  const hadV = !!(cur && cur.v && Object.keys(cur.v).length);
  state.cards[k] = { name: c.name, qty: total, img: (c.set && !hadV ? c.img : '') || (cur && cur.img) || c.img || '', fr: c.fr || (cur && cur.fr) || '' };
  if (cur && cur.v) state.cards[k].v = JSON.parse(JSON.stringify(cur.v));
  if (c.set && c.num) addVersion(state.cards[k], c, qty, Math.max(0, foil || 0));
  if (fo > 0) state.cards[k].foil = fo;
  if (c.ci != null && c.rar != null) { state.cards[k].ci = c.ci; state.cards[k].rar = c.rar; } else if (cur && cur.ci != null) { state.cards[k].ci = cur.ci; state.cards[k].rar = cur.rar; }
}
function setQty(k, qty) { const c = state.cards[k]; if (!c) return; if (qty <= 0) delete state.cards[k]; else { c.qty = qty; if (c.foil > qty) c.foil = qty; fixVersions(c); } save(); renderColl(); }
/* Nombre d'exemplaires foil : chaque toucher en ajoute un, puis revient à zéro. */
function cycleFoil(c) { const f = ((c.foil || 0) + 1) % (c.qty + 1); if (f) c.foil = f; else delete c.foil; if (c.v) fixVersions(c); }
const foilBtn = (c, cls) => '<button class="fo' + (c.foil ? ' on' : '') + (cls ? ' ' + cls : '') + '" data-fo title="Toucher pour indiquer combien sont foil">✦' + (c.foil ? ' Foil' + (c.qty > 1 ? ' ' + c.foil + '/' + c.qty : '') : '') + '</button>';
function reserved(exclude) {
  const r = {};
  for (const id in state.decks) {
    const d = state.decks[id]; if (!d.built || id === exclude) continue;
    for (const l of d.lines || []) { const k = norm(l.n); if (BASICS.has(k)) continue; (r[k] = r[k] || { n: 0, decks: [] }).n += Number(l.q) || 1; if (!r[k].decks.includes(d.name)) r[k].decks.push(d.name); }
  }
  return r;
}

/* ================= Scryfall ================= */
const SF = 'https://api.scryfall.com';
let sfLast = 0;
async function sf(path, opts = {}) {
  const wait = sfLast + 110 - Date.now(); if (wait > 0) await sleep(wait); sfLast = Date.now();
  const r = await fetch(SF + path, { ...opts, headers: { Accept: 'application/json', ...(opts.body ? { 'Content-Type': 'application/json' } : {}) } });
  if (r.status === 404) return null;
  if (r.status === 429) { await sleep(1000); return sf(path, opts); }
  if (!r.ok) throw new Error('scryfall ' + r.status);
  return r.json();
}
function pick(card) {
  const face = card.image_uris ? card : (card.card_faces && card.card_faces[0]) || {};
  const iu = face.image_uris || {};
  const name = card.card_faces && card.layout !== 'split' ? card.card_faces[0].name : card.name;
  const printed = card.printed_name || (card.card_faces && card.card_faces[0].printed_name) || '';
  const ci = 'WUBRG'.split('').filter(c => (card.color_identity || []).includes(c)).join('');
  return { name, img: safeUrl(iu.normal || iu.small || ''), fr: printed && norm(printed) !== norm(name) ? printed : '', ci, rar: RAR[card.rarity] ? card.rarity : (card.rarity ? 'other' : ''),
    pv: { set: String(card.set || ''), num: String(card.collector_number || ''), sn: String(card.set_name || '') } };
}
/* Impression exacte à partir du code imprimé en bas de la carte (ex. DMU 285 FR). */
async function byCode(set, num, lang) {
  const base = '/cards/' + encodeURIComponent(set) + '/' + encodeURIComponent(num);
  let c = lang && lang !== 'en' ? await sf(base + '/' + encodeURIComponent(lang)) : null;
  if (!c || c.object !== 'card') c = await sf(base);
  return c && c.object === 'card' ? c : null;
}
/* Toutes les impressions d'une carte, de la plus récente à la plus ancienne. */
const printsCache = new Map();
async function prints(name) {
  if (printsCache.has(name)) return printsCache.get(name);
  const out = []; let path = '/cards/search?unique=prints&order=released&dir=desc&include_extras=true&q=' + encodeURIComponent('!"' + name.split(' // ')[0] + '"');
  for (let i = 0; i < 5 && path; i++) {
    const r = await sf(path); if (!r || !r.data) break;
    for (const c of r.data) { const p = pick(c), iu = (c.image_uris || (c.card_faces && c.card_faces[0].image_uris) || {});
      out.push({ set: p.pv.set, num: p.pv.num, sn: p.pv.sn, year: String(c.released_at || '').slice(0, 4), thumb: safeUrl(iu.small || ''), img: safeUrl(iu.normal || '') }); }
    path = r.has_more && typeof r.next_page === 'string' && r.next_page.startsWith(SF) ? r.next_page.slice(SF.length) : null;
  }
  printsCache.set(name, out); return out;
}
/* Retrouve une carte depuis un texte : nom anglais approché, puis nom imprimé (français ou autre langue). */
async function resolve(text) {
  const t = String(text).replace(/\s+/g, ' ').trim(); if (t.length < 2) return null;
  const c = await sf('/cards/named?fuzzy=' + encodeURIComponent(t));
  if (c && c.object === 'card') return pick(c);
  const q = encodeURIComponent(t + ' lang:any');
  const s = await sf('/cards/search?include_multilingual=true&unique=prints&q=' + q);
  if (s && s.data && s.data.length) {
    const exact = s.data.find(x => norm(x.printed_name) === norm(t)) || s.data[0];
    const p = pick(exact);
    if (p.img === '' || exact.lang !== 'en') { const en = await sf('/cards/named?exact=' + encodeURIComponent(p.name)); if (en) { const e = pick(en); e.fr = p.fr; return e; } }
    return p;
  }
  return null;
}
/* Résout une liste : lot de 75 noms exacts, puis une recherche par carte pour le reste. */
async function resolveMany(lines, onProgress) {
  const out = [], todo = [];
  for (let i = 0; i < lines.length; i += 75) {
    const chunk = lines.slice(i, i + 75);
    const ids = []; for (const l of chunk) { ids.push({ name: l.n.split(' // ')[0] }); if (l.set && l.num) ids.push({ set: l.set, collector_number: l.num }); }
    let data = [];
    for (let j = 0; j < ids.length; j += 75) { const rr = await sf('/cards/collection', { method: 'POST', body: JSON.stringify({ identifiers: ids.slice(j, j + 75) }) }); data = data.concat((rr && rr.data) || []); }
    const r = { data };
    const found = new Map(data.map(c => [norm(pick(c).name), c]));
    const byV = new Map(((r && r.data) || []).map(c => [String(c.set).toLowerCase() + ':' + String(c.collector_number).toLowerCase(), c]));
    for (const l of chunk) {
      const cv = l.set && l.num ? byV.get(l.set + ':' + l.num.toLowerCase()) : null;
      if (cv) { const p = pick(cv); out.push({ ...p, set: p.pv.set, num: p.pv.num, sn: p.pv.sn, qty: l.q, foil: l.f || 0, ok: true }); continue; }
      const c = found.get(l.k); if (c) out.push({ ...pick(c), qty: l.q, foil: l.f || 0, ok: true }); else todo.push(l);
    }
    onProgress && onProgress(out.length, lines.length);
  }
  for (const l of todo) {
    let c = null; try { c = await resolve(l.n); } catch (e) {}
    out.push(c ? { ...c, qty: l.q, foil: l.f || 0, ok: true, from: l.n } : { name: l.n, qty: l.q, foil: 0, ok: false });
    onProgress && onProgress(out.length, lines.length);
  }
  return out;
}

/* ================= listes texte ================= */
function csvCells(line) { const o = []; let cur = '', q = false; for (const ch of line) { if (ch === '"') { q = !q; continue; } if (ch === ',' && !q) { o.push(cur); cur = ''; continue; } cur += ch; } o.push(cur); return o.map(s => s.trim()); }
/* Retire d'une ligne d'export tout ce qui n'est pas le nom : édition (PLST), numéro (#INV-285, 1082★), finition (*F*, *E*), étiquettes [Ramp] ^Tag^ #tag. */
function cleanName(n) {
  n = String(n)
    .replace(/\s+\[[^\]]*\]/g, '')
    .replace(/\s+\^[^^]*\^/g, '')
    .replace(/\s+\*[A-Za-z]+\*/g, '')
    .replace(/\s+#\S*/g, '')
    .trim();
  for (let i = 0; i < 2; i++) n = n.replace(/\s+\([A-Za-z0-9]{2,6}\)(\s+[^\s(]+)?\s*$/, '').trim();
  return n.trim();
}
/* byVersion : garde séparées les éditions d'une même carte (import en collection). Sinon tout est regroupé par nom (decks). */
function parseList(txt, byVersion) {
  const lines = String(txt).split(/\r?\n/), map = new Map();
  const head = csvCells(lines[0] || '').map(s => s.toLowerCase());
  const ci = head.findIndex(h => ['count', 'quantity', 'qty'].includes(h)), ni = head.findIndex(h => h === 'name' || h === 'card name'), fi = head.findIndex(h => ['foil', 'finish', 'printing'].includes(h));
  const si = head.findIndex(h => ['edition', 'set', 'set code', 'edition code'].includes(h)), nni = head.findIndex(h => ['collector number', 'collector_number', 'number', 'card number'].includes(h));
  const csv = ci >= 0 && ni >= 0;
  for (let i = csv ? 1 : 0; i < lines.length; i++) {
    let l = lines[i].trim(), q = 1, n = l, fo = false, set = '', num = ''; if (!l || /^(\/\/|#)/.test(l)) continue;
    if (csv) { const c = csvCells(l); q = parseInt(c[ci], 10) || 1; n = c[ni] || ''; fo = fi >= 0 && /^(foil|etched|true|yes|oui|1)$/i.test(c[fi] || ''); set = si >= 0 ? (c[si] || '') : ''; num = nni >= 0 ? (c[nni] || '') : ''; }
    else {
      if (/^(commander|commandant|deck|main|mainboard|sideboard|maybeboard|companion|creatures?|lands?|instants?|sorcer(y|ies)|artifacts?|enchantments?|planeswalkers?|battles?|tokens?|other)\s*:?\s*(\(\d+\))?$/i.test(l)) continue;
      const m = l.match(/^(\d+)\s*x?\s+(.+)$/i); if (m) { q = +m[1]; n = m[2]; }
      fo = /\*(F|E)\*|\(\s*foil\s*\)/i.test(n);
      n = n.replace(/\s+\(\s*foil\s*\)/i, '');
      const sm = n.match(/\s\(([A-Za-z0-9]{2,6})\)\s*#?([A-Za-z0-9][\w\-★†]*)?/); if (sm) { set = sm[1]; num = sm[2] || ''; }
      n = cleanName(n);
    }
    set = String(set).trim().toLowerCase(); num = String(num).trim(); if (!/\d/.test(num)) num = ''; if (!num) set = '';
    const k = norm(n); if (!k) continue;
    const key = byVersion && set ? k + '|' + set + ':' + num.toLowerCase() : k;
    const e = map.get(key); if (e) { e.q += q; e.f += fo ? q : 0; } else map.set(key, { q, n: n.trim(), k, f: fo ? q : 0, set: byVersion ? set : '', num: byVersion ? num : '' });
  }
  return [...map.values()];
}

/* ================= rendu ================= */
function renderStats() {
  let t = 0, u = 0; for (const k in state.cards) { t += state.cards[k].qty; u++; }
  $('s-total').textContent = t; $('s-uniq').textContent = u;
  $('s-decks').textContent = Object.values(state.decks).filter(d => d.built).length;
}
function renderColl() {
  const q = norm($('q').value), res = reserved(null);
  const keys = Object.keys(state.cards).sort((a, b) => state.cards[a].name.localeCompare(state.cards[b].name));
  const shown = keys.filter(k => {
    const c = state.cards[k];
    if (q && !k.includes(q) && !norm(c.fr).includes(q)) return false;
    if (filt.avail !== 'all') { const free = c.qty - (res[k] ? res[k].n : 0) > 0; if ((filt.avail === 'free') !== free) return false; }
    if (filt.colors.size) { if (c.ci == null || c.ci === '?') return false; if (![...c.ci].every(x => filt.colors.has(x))) return false; if (filt.colors.has('C') && filt.colors.size === 1 && c.ci) return false; }
    if (filt.rar.size && !filt.rar.has(c.rar)) return false;
    if (filt.foil && !c.foil) return false;
    return true;
  });
  const anyFilter = filt.avail !== 'all' || filt.colors.size || filt.rar.size || filt.foil;
  if (!keys.length) { $('cmeta').textContent = ''; $('clist').innerHTML = '<li class="empty"><b>Ta collection est vide</b>Scanne une carte ou colle une liste depuis l’onglet Scanner.</li>'; return; }
  const s = shown.length > 1 ? 's' : '';
  $('cmeta').textContent = shown.length + ' carte' + s + (q || anyFilter ? ' trouvée' + s : ' différente' + s) + (shown.length > 300 ? ', 300 affichées : affine ta recherche.' : '');
  $('clist').innerHTML = shown.slice(0, 300).map(k => {
    const c = state.cards[k], r = res[k];
    return '<li class="item" data-k="' + esc(k) + '">' + (c.img ? '<img class="th" loading="lazy" src="' + esc(c.img) + '" alt="">' : '<span class="th"></span>') +
      '<span class="nm">' + esc(c.name) + '</span><span class="step"><button data-d="-1" aria-label="Retirer un exemplaire">−</button><b>' + c.qty + '</b><button data-d="1" aria-label="Ajouter un exemplaire">+</button></span>' +
      '<span class="sub">' + foilBtn(c) + ' ' + verChips(c) + manaDots(c.ci) + (RAR[c.rar] ? '<span class="rar r-' + esc(c.rar) + '">' + RAR[c.rar] + '</span> ' : '') + (c.fr ? esc(c.fr) + ' ' : '') + (r ? r.decks.map(d => '<span class="chip">' + esc(d) + '</span>').join('') + (r.n >= c.qty ? 'toutes prises' : '') : '') + '</span></li>';
  }).join('') || '<li class="empty">Aucune carte ne correspond.</li>';
}
const verChips = c => {
  const vs = vlist(c), unk = unknownQty(c);
  return vs.map(x => '<button type="button" class="cn vb on" data-img="' + esc(verImg(x.set, x.num)) + '" title="' + esc(x.sn) + '">' + esc(verLabel(x)) + (x.foil ? ' ✦' : '') + (x.qty > 1 ? ' ×' + x.qty : '') + '</button>').join(' ') +
    (vs.length && unk > 0 ? ' <span class="vb">? ×' + unk + '</span>' : '') + ' <button class="vb" data-vers>' + (vs.length ? 'Éditions…' : 'Édition ?') + '</button> ';
};
const manaDots = ci => ci == null || ci === '?' ? '' : '<span class="dots">' + (ci ? [...ci] : ['C']).map(x => '<i class="m' + x + '"></i>').join('') + '</span>';
const filt = { avail: 'all', colors: new Set(), rar: new Set(), foil: false };
/* Complète couleurs et rareté des cartes ajoutées avant ces filtres, par lots de 75 sur Scryfall. */
let backfilling = false;
async function backfill() {
  if (backfilling || !navigator.onLine) return;
  const todo = Object.keys(state.cards).filter(k => state.cards[k].ci == null);
  if (!todo.length) return;
  backfilling = true;
  try {
    for (let i = 0; i < todo.length; i += 75) {
      const chunk = todo.slice(i, i + 75);
      const r = await sf('/cards/collection', { method: 'POST', body: JSON.stringify({ identifiers: chunk.map(k => ({ name: state.cards[k].name })) }) });
      const got = new Map(((r && r.data) || []).map(c => { const p = pick(c); return [norm(p.name), p]; }));
      for (const k of chunk) { const c = state.cards[k]; if (!c) continue; const p = got.get(k); c.ci = p ? p.ci : '?'; c.rar = p ? p.rar : ''; }
    }
    save(); if (!$('v-coll').hidden) renderColl();
  } catch (e) {} finally { backfilling = false; }
}
/* Lot en cours : cartes scannées ou collées en attente d'ajout, gardé même si l'appli se ferme. */
let review = [];
try { const l = JSON.parse(localStorage.getItem('mtg-lot')); if (Array.isArray(l)) review = l.filter(r => r && r.name && r.qty > 0); } catch (e) {}
const lotKey = r => norm(r.name) + '|' + (r.set ? r.set + ':' + r.num : '');
const verLabel = v => (v.set || '').toUpperCase() + ' ' + v.num;
function addToLot(c, foil) {
  const k = lotKey(c), e = review.find(r => r.ok && lotKey(r) === k);
  if (e) { e.qty++; if (foil) e.foil = (e.foil || 0) + 1; }
  else review.unshift({ name: c.name, img: c.img || '', fr: c.fr || '', ci: c.ci, rar: c.rar, set: c.set || '', num: c.num || '', sn: c.sn || '', qty: 1, foil: foil ? 1 : 0, ok: true });
  renderReview();
  try { navigator.vibrate && navigator.vibrate(25); } catch (err) {}
}
function renderReview() {
  try { localStorage.setItem('mtg-lot', JSON.stringify(review)); } catch (e) {}
  const tot = review.filter(r => r.ok).reduce((s, r) => s + r.qty, 0);
  $('lot-count').hidden = !tot; $('lot-count').textContent = 'Lot : ' + plural(tot, 'carte') + ' ↓';
  $('rev-title').textContent = 'Lot à ajouter (' + tot + ')';
  $('b-cancel').dataset.c = ''; $('b-cancel').textContent = 'Vider le lot';
  $('review').hidden = !review.length;
  $('revlist').innerHTML = review.map((r, i) => '<li class="item" data-i="' + i + '">' + (r.img ? '<img class="th" loading="lazy" src="' + esc(r.img) + '" alt="">' : '<span class="th"></span>') +
    '<span class="nm">' + esc(r.name) + '</span><span class="step"><button data-d="-1" aria-label="Moins">−</button><b>' + r.qty + '</b><button data-d="1" aria-label="Plus">+</button></span>' +
    '<span class="sub">' + (r.ok ? '<button class="vb' + (r.set ? ' on' : '') + '" data-ver title="' + esc(r.sn || 'Choisir l’édition') + '">' + (r.set ? esc(verLabel(r)) : 'Édition ?') + '</button> ' + foilBtn({ qty: r.qty, foil: r.foil || 0 }) + ' ' : '') + (r.ok ? (r.from && norm(r.from) !== norm(r.name) ? 'depuis « ' + esc(r.from) + ' » · ' : '') + (state.cards[norm(r.name)] ? 'déjà ' + state.cards[norm(r.name)].qty + ' en collection' : 'nouvelle') : '<span class="flag">introuvable sur Scryfall, ne sera pas ajoutée</span>') + '</span></li>').join('');
  const n = review.filter(r => r.ok).reduce((s, r) => s + r.qty, 0);
  $('b-add').textContent = 'Ajouter ' + plural(n, 'carte'); $('b-add').disabled = !n;
}
function renderDecks() {
  const ids = Object.keys(state.decks).sort((a, b) => String(state.decks[a].name).localeCompare(String(state.decks[b].name)));
  $('dl').innerHTML = ids.map(id => {
    const d = state.decks[id], n = (d.lines || []).reduce((s, l) => s + (Number(l.q) || 1), 0);
    return '<li class="item" data-id="' + esc(id) + '"><span></span><span class="nm">' + esc(d.name) + ' <small class="hint">' + n + ' cartes</small></span>' +
      '<span class="step"><label class="check"><input type="checkbox" data-a="built"' + (d.built ? ' checked' : '') + '> construit</label></span>' +
      '<span class="sub row"><button class="btn" data-a="open">Ouvrir</button><button class="btn danger" data-a="del">Supprimer</button></span></li>';
  }).join('') || '<li class="empty">Aucun deck enregistré pour l’instant.</li>';
}

/* ================= comparaison ================= */
let curDeck = null;
function compare() {
  const lines = parseList($('dlist').value), box = $('result');
  box.hidden = false;
  if (!lines.length) { box.innerHTML = '<p class="empty">Colle d’abord une decklist, une carte par ligne.</p>'; return; }
  const res = reserved(curDeck), g = { miss: [], used: [], ok: [], basic: [] }; let need = 0, have = 0;
  for (const l of lines) {
    if (BASICS.has(l.k)) { g.basic.push(l); continue; }
    const own = state.cards[l.k] ? state.cards[l.k].qty : 0, r = res[l.k], free = Math.max(0, own - (r ? r.n : 0)); need += l.q;
    if (free >= l.q) { have += l.q; g.ok.push(l); }
    else if (own >= l.q) { have += l.q; g.used.push({ ...l, decks: r.decks }); }
    else { have += own; g.miss.push({ ...l, m: l.q - own, own }); }
  }
  const missN = g.miss.reduce((s, l) => s + l.m, 0), usedN = g.used.reduce((s, l) => s + l.q, 0), okN = need - missN - usedN;
  const pct = v => need ? (v / need * 100).toFixed(2) + '%' : '0';
  const li = (l, x) => '<li><span class="q">' + (l.m || l.q) + '</span> ' + esc(l.n) + (x ? ' <small>' + x + '</small>' : '') + '</li>';
  const grp = (c, t, a, f) => a.length ? '<div class="grp ' + c + '"><h3>' + t + '</h3><ul class="lines">' + a.map(f).join('') + '</ul></div>' : '';
  box.innerHTML = '<div class="verdict"><b>' + have + ' / ' + need + '</b><span>' + (missN ? plural(missN, 'carte') + ' à trouver' : 'Tu as tout !') + (usedN ? ', ' + usedN + ' déjà dans un autre deck' : '') + '</span></div>' +
    '<div class="bar" aria-hidden="true"><i style="width:' + pct(okN) + ';background:var(--ok)"></i><i style="width:' + pct(usedN) + ';background:var(--used)"></i><i style="width:' + pct(missN) + ';background:var(--miss)"></i></div>' +
    '<div class="row">' + (missN ? '<button class="btn main" id="b-friends">Chercher chez mes amis</button><button class="btn" id="b-copymiss">Copier les manquantes</button>' : '') + '<button class="btn' + (missN ? '' : ' main') + '" id="b-save">' + (curDeck ? 'Mettre à jour le deck' : 'Enregistrer ce deck') + '</button></div>' +
    '<p class="status" id="cmpmsg" role="status"></p><div id="fcheck"></div>' +
    grp('miss', 'Manquantes', g.miss, l => { const fh = friendsHave(l.k); return li(l, [l.own ? 'tu en as ' + l.own : '', fh.length ? 'chez ' + fh.map(x => esc(x.name) + ' (' + x.n + ')').join(', ') : ''].filter(Boolean).join(' · ')); }) +
    grp('used', 'Possédées mais prises par un deck construit', g.used, l => li(l, 'dans ' + esc(l.decks.join(', ')))) +
    grp('ok', 'Possédées et libres', g.ok, l => li(l)) +
    grp('basic', 'Terrains de base (ignorés)', g.basic, l => li(l));
  if ($('b-friends')) { $('b-friends').onclick = () => { fcheckOpen = true; renderFriendCheck(g.miss); $('fcheck').scrollIntoView({ behavior: 'smooth', block: 'start' }); }; if (fcheckOpen) renderFriendCheck(g.miss); }
  if ($('b-copymiss')) $('b-copymiss').onclick = () => copy(g.miss.map(l => l.m + ' ' + l.n).join('\n'), 'cmpmsg', 'Liste des manquantes copiée.');
  $('b-save').onclick = () => {
    const id = curDeck || ('d' + Date.now().toString(36));
    state.decks[id] = { name: $('dname').value.trim() || 'Deck sans nom', lines: lines.map(l => ({ q: l.q, n: l.n })), built: state.decks[id] ? !!state.decks[id].built : false, updated: Date.now() };
    curDeck = id; save(); renderDecks(); $('cmpmsg').textContent = 'Deck enregistré.';
  };
}
/* Pour chaque carte manquante, qui peut la prêter : on sollicite d'abord l'ami qui couvre le plus de cartes. */
let fcheckOpen = false;
function renderFriendCheck(miss) {
  const box = $('fcheck'); if (!box) return;
  const F = cloud.friends, ids = Object.keys(F);
  const head = '<div class="fcheck"><div class="row between"><h3>Chez mes amis</h3><button class="btn" id="fc-close">Masquer</button></div>';
  const done = h => { box.innerHTML = head + h + '</div>'; $('fc-close').onclick = () => { fcheckOpen = false; box.innerHTML = ''; }; };
  if (!cloud.user) return done('<p class="hint">Connecte-toi dans l’onglet Compte pour voir les cartes de tes amis.</p>');
  if (!ids.length) return done('<p class="hint">Tu n’as pas encore d’amis. Ajoute-les avec leur code dans l’onglet Compte.</p>');
  const score = {}; for (const fid of ids) score[fid] = miss.reduce((s, l) => s + Math.min(l.m, (F[fid].cards[l.k] || {}).n || 0), 0);
  const order = ids.slice().sort((a, b) => score[b] - score[a] || F[a].name.localeCompare(F[b].name));
  const per = {}, nowhere = []; let found = 0, total = 0;
  for (const l of miss) {
    let left = l.m; total += l.m;
    for (const fid of order) { if (left <= 0) break; const n = (F[fid].cards[l.k] || {}).n || 0; if (!n) continue; const t = Math.min(left, n); (per[fid] = per[fid] || []).push({ q: t, n: l.n, has: n }); left -= t; found += t; }
    if (left > 0) nowhere.push({ q: left, n: l.n });
  }
  const pending = ids.filter(fid => F[fid].err).length;
  const groups = order.filter(fid => per[fid]).map(fid => '<div class="fgrp"><div class="row between"><b>' + esc(F[fid].name) + ' <small class="hint">' + plural(per[fid].reduce((s, x) => s + x.q, 0), 'carte') + '</small></b><button class="btn" data-copy="' + esc(fid) + '">Copier la demande</button></div>' +
    '<ul class="lines">' + per[fid].map(x => '<li><span class="q">' + x.q + '</span> ' + esc(x.n) + (x.has > x.q ? ' <small>(en a ' + x.has + ')</small>' : '') + '</li>').join('') + '</ul></div>').join('');
  done('<p class="fsum"><b>' + found + ' / ' + total + '</b> cartes manquantes trouvables chez ' + plural(ids.length, 'ami') + (pending ? ' <small class="hint">(' + pending + ' pas encore accessible' + (pending > 1 ? 's' : '') + ')</small>' : '') + '</p>' +
    (groups || '<p class="hint">Aucun de tes amis n’a ces cartes de libre.</p>') +
    (nowhere.length && found ? '<div class="fgrp"><b>Introuvables chez tes amis</b><ul class="lines">' + nowhere.map(x => '<li><span class="q">' + x.q + '</span> ' + esc(x.n) + '</li>').join('') + '</ul></div>' : '') +
    (Object.keys(per).length > 1 ? '<div class="row" style="margin-top:10px"><button class="btn" id="fc-all">Copier toutes les demandes</button></div>' : ''));
  const txt = fid => 'Salut ' + F[fid].name + ', tu pourrais me prêter ou m’échanger :\n' + per[fid].map(x => x.q + ' ' + x.n).join('\n');
  box.querySelectorAll('[data-copy]').forEach(b => b.onclick = () => copy(txt(b.dataset.copy), 'cmpmsg', 'Demande pour ' + F[b.dataset.copy].name + ' copiée.'));
  if ($('fc-all')) $('fc-all').onclick = () => copy(order.filter(fid => per[fid]).map(fid => F[fid].name + ' :\n' + per[fid].map(x => x.q + ' ' + x.n).join('\n')).join('\n\n'), 'cmpmsg', 'Toutes les demandes copiées.');
}
async function copy(txt, msgId, ok) {
  try { await navigator.clipboard.writeText(txt); $(msgId).textContent = ok; }
  catch (e) { $(msgId).textContent = 'Copie impossible : sélectionne le texte à la main.'; }
}

/* ================= scanner ================= */
let stream = null, worker = null, workerLoading = null, current = null, session = [];
async function getWorker() {
  if (worker) return worker;
  if (!workerLoading) workerLoading = (async () => {
    if (!window.Tesseract) await new Promise((ok, ko) => { const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js'; s.onload = ok; s.onerror = ko; document.head.appendChild(s); });
    const w = await Tesseract.createWorker(['eng', 'fra']);
    await w.setParameters({ tessedit_pageseg_mode: '7' });
    worker = w; return w;
  })().catch(e => { workerLoading = null; throw e; });
  return workerLoading;
}
async function openCam() {
  const msg = $('scanmsg'); msg.className = 'status';
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { msg.className = 'status err'; msg.textContent = 'Caméra indisponible ici : utilise « Prendre une photo ».'; return; }
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
    const v = $('video'); v.srcObject = stream; await v.play();
    $('cam-off').hidden = true; $('band').hidden = false; $('cam-bar').hidden = false;
    const track = stream.getVideoTracks()[0], caps = track.getCapabilities ? track.getCapabilities() : {};
    $('b-torch').hidden = !caps.torch;
    msg.textContent = 'Préparation de la lecture…'; getWorker().then(() => { if (msg.textContent.startsWith('Préparation')) msg.textContent = 'Prêt. Place toute la carte dans le cadre.'; }).catch(() => { msg.className = 'status err'; msg.textContent = 'Le module de lecture n’a pas pu se charger (connexion ?).'; });
  } catch (e) { msg.className = 'status err'; msg.textContent = 'Accès à la caméra refusé. Autorise-la dans les réglages du navigateur, ou utilise « Prendre une photo ».'; }
}
function closeCam() { if (stream) stream.getTracks().forEach(t => t.stop()); stream = null; $('video').srcObject = null; $('cam-off').hidden = false; $('band').hidden = true; $('cam-bar').hidden = true; }
/* Zones de la carte (fractions du cadre) : le nom en haut, le code d'édition en bas à gauche. */
const ZONE_NAME = [.06, .035, .74, .075], ZONE_CODE = [.03, .885, .47, .095];
/* Découpe dans l'image vidéo une zone du cadre (la vidéo est affichée en object-fit: cover). */
function grabZone(z, minH) {
  const v = $('video'), box = $('cam').getBoundingClientRect(), fr = $('band').getBoundingClientRect();
  const vw = v.videoWidth, vh = v.videoHeight, sc = Math.max(box.width / vw, box.height / vh);
  const ox = (box.width - vw * sc) / 2, oy = (box.height - vh * sc) / 2;
  const L = fr.left + z[0] * fr.width, T = fr.top + z[1] * fr.height;
  return toCanvas(v, (L - box.left - ox) / sc, (T - box.top - oy) / sc, z[2] * fr.width / sc, z[3] * fr.height / sc, minH);
}
function toCanvas(src, sx, sy, sw, sh, minH) {
  const scale = Math.min(4, Math.max(1, (minH || 90) / sh)), cv = document.createElement('canvas');
  cv.width = Math.round(sw * scale); cv.height = Math.round(sh * scale);
  const x = cv.getContext('2d', { willReadFrequently: true }); x.filter = 'grayscale(1) contrast(1.6)';
  x.drawImage(src, sx, sy, sw, sh, 0, 0, cv.width, cv.height); return cv;
}
function cleanOcr(t) {
  const lines = String(t).split('\n').map(l => l.replace(/[^A-Za-zÀ-ÿ0-9',\-’ ]/g, ' ').replace(/\s+/g, ' ').trim()).filter(l => l.length >= 3);
  lines.sort((a, b) => b.replace(/[^A-Za-zÀ-ÿ]/g, '').length - a.replace(/[^A-Za-zÀ-ÿ]/g, '').length);
  return (lines[0] || '').replace(/^[^A-Za-zÀ-ÿ]+|[^A-Za-zÀ-ÿ]+$/g, '');
}
/* Code imprimé en bas à gauche depuis 2014 : « 0285 R » puis « DMU • EN » (ou « 123/274 R / M15 • EN »). */
const LANG = { EN: 'en', FR: 'fr', DE: 'de', IT: 'it', ES: 'es', SP: 'es', PT: 'pt', JA: 'ja', JP: 'ja', RU: 'ru', KO: 'ko', CS: 'zhs', CT: 'zht', ZHS: 'zhs', ZHT: 'zht', PH: 'ph' };
function parseCode(t) {
  let s = String(t).toUpperCase().replace(/[•·*°–—]/g, ' • ').replace(/\s+/g, ' ');
  /* confusions fréquentes de la lecture : O→0, I/L→1 dans les numéros */
  s = s.replace(/\b[0-9OQDIL]{3,4}(?=\s?[CURMSTPB]\b|\s?\/)/g, x => x.replace(/[OQD]/g, '0').replace(/[IL]/g, '1'));
  const m = s.match(/\b([A-Z0-9]{3,5})\s?[•\-.]?\s?(ZHS|ZHT|EN|FR|DE|IT|ES|SP|PT|JA|JP|RU|KO|CS|CT|PH)\b/);
  const n = s.match(/\b0*(\d{1,4})\s?\/\s?\d{1,4}\b/) || s.match(/\b0*(\d{1,4})\s?[CURMLSTPB]\b/) || s.match(/\b0*(\d{1,4})\b/);
  if (!m || !n || /^\d+$/.test(m[1])) return null;
  return { set: m[1].toLowerCase(), num: String(+n[1]), lang: LANG[m[2]] || 'en' };
}
const CODE_WL = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ/•*. ';
async function readCanvas(cv, codeCv) {
  const msg = $('scanmsg'); msg.className = 'status'; msg.textContent = 'Lecture…'; $('band').classList.add('busy'); $('b-read').disabled = true;
  try {
    const w = await getWorker(); const { data } = await w.recognize(cv); const txt = cleanOcr(data.text);
    let code = null;
    if (codeCv) {
      await w.setParameters({ tessedit_pageseg_mode: '6', tessedit_char_whitelist: CODE_WL });
      try { code = parseCode((await w.recognize(codeCv)).data.text); } catch (e) {} finally { await w.setParameters({ tessedit_pageseg_mode: '7', tessedit_char_whitelist: '' }); }
    }
    if (!txt && !code) { msg.textContent = 'Rien lu. Rapproche la carte, évite les reflets.'; return; }
    msg.textContent = 'Recherche sur Scryfall…';
    let c = txt ? await resolve(txt) : null, ver = null;
    if (code) {
      const pc = await byCode(code.set, code.num, code.lang).catch(() => null);
      if (pc) { const p = pick(pc); if (!c || norm(p.name) === norm(c.name)) { ver = { set: p.pv.set, num: p.pv.num, sn: p.pv.sn, img: p.img }; c = { ...p, fr: (c && c.fr) || p.fr }; } }
    }
    if (!c) { msg.className = 'status err'; msg.textContent = 'Pas de carte trouvée pour « ' + txt + ' ». Réessaie ou cherche-la à la main.'; $('m-name').value = txt; return; }
    if ($('auto-lot').checked) {
      addToLot(ver ? { ...c, ...ver } : c, false);
      msg.textContent = '✓ ' + c.name + (ver ? ' (' + verLabel(ver) + ')' : ', édition à préciser dans le lot') + '. Carte suivante !';
      $('band').classList.add('ok'); setTimeout(() => $('band').classList.remove('ok'), 700);
    } else { showFound(c, ver); msg.textContent = ''; }
  } catch (e) { msg.className = 'status err'; msg.textContent = navigator.onLine ? 'La lecture a échoué, réessaie.' : 'Pas de connexion : la recherche Scryfall a besoin d’internet.'; }
  finally { $('band').classList.remove('busy'); $('b-read').disabled = false; }
}
async function readPhoto(file) {
  const msg = $('scanmsg'); msg.className = 'status'; msg.textContent = 'Lecture de la photo…';
  try {
    const bmp = await createImageBitmap(file);
    /* Sur une photo de carte entière, le nom est dans le haut : on lit la bande du haut. */
    const portrait = bmp.height > bmp.width;
    const Z = (z, h) => toCanvas(bmp, bmp.width * z[0], bmp.height * z[1], bmp.width * z[2], bmp.height * z[3], h);
    if (portrait) await readCanvas(Z(ZONE_NAME, 90), Z(ZONE_CODE, 130));
    else await readCanvas(toCanvas(bmp, 0, bmp.height * .35, bmp.width, bmp.height * .3));
  } catch (e) { msg.className = 'status err'; msg.textContent = 'Cette photo n’a pas pu être lue.'; }
}
let currentVer = null;
function renderFoundVer() {
  const v = currentVer;
  $('f-ver').innerHTML = v ? '<span class="vb on">' + esc(verLabel(v)) + '</span> ' + esc(v.sn) : '<span class="vb">Édition ?</span> non lue sur la carte';
  $('f-pick').textContent = v ? 'Changer' : 'Choisir l’édition';
  const img = (v && v.img) || (current && current.img) || ''; $('f-img').src = img; $('f-img').hidden = !img;
}
function showFound(c, ver) {
  current = c; currentVer = ver || null; $('found').hidden = false; $('f-name').textContent = c.name; renderFoundVer();
  const own = state.cards[norm(c.name)];
  $('f-sub').textContent = [c.fr ? 'Version : ' + c.fr : '', own ? 'Tu en as déjà ' + own.qty : 'Pas encore dans ta collection'].filter(Boolean).join(' · ');
  $('found').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
function renderSession() {
  $('session').hidden = !session.length;
  const counts = new Map(); session.forEach(c => { const key = c.name + (c.foil ? '\u0000f' : ''); counts.set(key, (counts.get(key) || 0) + 1); });
  $('sess').innerHTML = [...counts].reverse().map(([n, q]) => '<li><span class="q">' + q + '</span> ' + esc(n.split('\u0000')[0]) + (n.endsWith('\u0000f') ? ' <span class="fo on mini">✦ Foil</span>' : '') + '</li>').join('');
}

/* ================= compte et synchro (Firebase) ================= */
const FB = 'https://www.gstatic.com/firebasejs/10.12.2/';
const cloud = (() => {
  const cfg = window.FIREBASE_CONFIG;
  let fa = null, ff = null, auth = null, fs = null, user = null, unsubs = [];
  let synced = { b: {}, d: {}, s: null }, dirty = { b: new Set(), d: new Set() }, timer = null, loaded = { c: false, d: false }, guest = null, pending = false;
  let prof = null, requests = {}, friends = {}, fUnsubs = {};   /* amis : fid -> { name, cards, decks, err } */
  const bucketsOf = cards => { const o = {}; for (const k in cards) (o[bucketOf(k)] = o[bucketOf(k)] || {})[k] = cards[k]; return o; };
  const J = v => JSON.stringify(v);
  const status = t => { const s = $('a-sync'); if (s) s.textContent = t; };

  async function init() {
    if (!cfg || !cfg.apiKey) { renderAccount(); return; }
    try {
      [fa, , ff] = await Promise.all([import(FB + 'firebase-app.js'), Promise.resolve(), import(FB + 'firebase-firestore.js')]);
      const A = await import(FB + 'firebase-auth.js'); cloud.A = A;
      const app = fa.initializeApp(cfg);
      auth = A.getAuth(app); auth.languageCode = 'fr';
      try { fs = ff.initializeFirestore(app, { localCache: ff.persistentLocalCache({ tabManager: ff.persistentMultipleTabManager() }) }); }
      catch (e) { fs = ff.getFirestore(app); }
      if (A.isSignInWithEmailLink(auth, location.href)) {
        const email = localStorage.getItem('mtg-email') || $('a-email').value;
        if (email) { try { await A.signInWithEmailLink(auth, email, location.href); } catch (e) { msg('Ce lien a expiré ou a déjà servi. Demande-en un nouveau.', true); } }
        else msg('Tape ton e-mail puis colle le lien reçu pour te connecter.');
        history.replaceState(null, '', location.pathname);
      }
      A.onAuthStateChanged(auth, u => { user = u; u ? start(u) : stop(); renderAccount(); });
    } catch (e) { msg('Connexion au compte impossible (réseau ?). L’appli marche quand même sur cet appareil.', true); renderAccount(); }
  }
  function start(u) {
    stop(true);
    if (owner && owner !== u.uid) { state = { cards: {}, decks: {} }; }
    guest = (!owner && (Object.keys(state.cards).length || Object.keys(state.decks).length)) ? J(state) : null;
    if (guest) { state = { cards: {}, decks: {} }; }
    owner = u.uid; loaded = { c: false, d: false }; synced = { b: {}, d: {} };
    const base = ['users', u.uid];
    unsubs.push(ff.onSnapshot(ff.collection(fs, ...base, 'coll'), { includeMetadataChanges: true }, snap => {
      const cards = {}; for (const b in bucketsOf(state.cards)) if (dirty.b.has(b)) Object.assign(cards, bucketsOf(state.cards)[b]);
      snap.docs.forEach(d => { const v = d.data() || {}; synced.b[d.id] = J(v.cards || {}); if (!dirty.b.has(d.id)) Object.assign(cards, v.cards || {}); });
      for (const b of Object.keys(synced.b)) if (!snap.docs.find(d => d.id === b)) delete synced.b[b];
      state.cards = cards; loaded.c = true; pending = snap.metadata.hasPendingWrites; after();
    }, err));
    unsubs.push(ff.onSnapshot(ff.collection(fs, ...base, 'decks'), { includeMetadataChanges: true }, snap => {
      const decks = {}; for (const id of dirty.d) if (state.decks[id]) decks[id] = state.decks[id];
      synced.d = {}; snap.docs.forEach(d => { const v = d.data(); synced.d[d.id] = J(v); if (!dirty.d.has(d.id)) decks[d.id] = v; });
      state.decks = decks; loaded.d = true; pending = pending || snap.metadata.hasPendingWrites; after();
    }, err));
    unsubs.push(ff.onSnapshot(ff.collection(fs, ...base, 'shared'), snap => { synced.s = {}; snap.docs.forEach(d => { synced.s[d.id] = J((d.data() || {}).cards || {}); }); push(); }, () => {}));
    unsubs.push(ff.onSnapshot(ff.collection(fs, ...base, 'requests'), snap => { requests = {}; snap.docs.forEach(d => { requests[d.id] = d.data() || {}; }); renderFriends(); }, () => {}));
    unsubs.push(ff.onSnapshot(ff.collection(fs, ...base, 'friends'), snap => {
      const ids = new Set(snap.docs.map(d => d.id));
      for (const fid of Object.keys(friends)) if (!ids.has(fid)) { (fUnsubs[fid] || []).forEach(x => x()); delete fUnsubs[fid]; delete friends[fid]; }
      snap.docs.forEach(d => { if (!friends[d.id]) watchFriend(d.id, (d.data() || {}).name || 'Ami'); });
      renderFriends();
    }, () => {}));
    ensureProfile(u).catch(() => {});
  }
  /* Profil public : pseudo + code ami unique. */
  async function ensureProfile(u) {
    const ref = ff.doc(fs, 'profiles', u.uid), snap = await ff.getDoc(ref);
    if (snap.exists() && snap.data().code) { prof = snap.data(); renderFriends(); return; }
    const name = (u.email || 'joueur').split('@')[0].slice(0, 24), A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    for (let i = 0; i < 6; i++) {
      const code = Array.from(crypto.getRandomValues(new Uint8Array(6)), x => A[x % A.length]).join('');
      try { await ff.setDoc(ff.doc(fs, 'codes', code), { uid: u.uid }); prof = { name, code }; await ff.setDoc(ref, prof); renderFriends(); return; } catch (e) {}
    }
  }
  function watchFriend(fid, name) {
    const f = friends[fid] = { name, cards: {}, decks: {}, err: false };
    fUnsubs[fid] = [
      ff.onSnapshot(ff.collection(fs, 'users', fid, 'shared'), snap => { const c = {}; snap.docs.forEach(d => Object.assign(c, (d.data() || {}).cards || {})); f.cards = c; f.err = false; friendsChanged(); }, () => { f.err = true; friendsChanged(); }),
      ff.onSnapshot(ff.collection(fs, 'users', fid, 'decks'), snap => { const dk = {}; snap.docs.forEach(d => { dk[d.id] = d.data(); }); f.decks = dk; friendsChanged(); }, () => {}),
    ];
    ff.getDoc(ff.doc(fs, 'profiles', fid)).then(p => { if (p.exists() && p.data().name) { f.name = p.data().name; friendsChanged(); } }).catch(() => {});
  }
  let fcTimer = null;
  function friendsChanged() { clearTimeout(fcTimer); fcTimer = setTimeout(() => { renderFriends(); if (!$('v-deck').hidden && !$('result').hidden && lastCmpShown()) compare(); }, 150); }
  function after() {
    if (!loaded.c || !loaded.d) return;
    if (guest) {
      const g = JSON.parse(guest);
      if (!Object.keys(state.cards).length && !Object.keys(state.decks).length) { state = g; guest = null; push(true); }
    }
    storeLocal(); renderStats(); renderAccount(); backfill();
    if (!$('v-coll').hidden) renderColl(); if (!$('v-deck').hidden) renderDecks();
    status(!navigator.onLine ? 'Hors ligne : les changements partiront au retour du réseau.' : pending ? 'Enregistrement…' : 'Synchronisé');
  }
  function err(e) { msg('La synchronisation a échoué (' + (e && e.code || 'erreur') + '). Vérifie les règles Firestore.', true); }
  function stop(keep) {
    unsubs.forEach(u => u()); unsubs = []; clearTimeout(timer); dirty = { b: new Set(), d: new Set() };
    for (const fid in fUnsubs) fUnsubs[fid].forEach(x => x()); fUnsubs = {}; friends = {}; requests = {}; prof = null; synced.s = null;
    if (!keep) user = null; renderFriends();
  }
  /* Écrit dans Firestore les seaux de cartes et les decks qui ont changé. */
  function push(now) {
    if (!user || !fs || guest || !loaded.c || !loaded.d) return;
    const bk = bucketsOf(state.cards);
    for (const b of new Set([...Object.keys(bk), ...Object.keys(synced.b)])) if (J(bk[b] || {}) !== (synced.b[b] || '{}')) dirty.b.add(b);
    for (const id of new Set([...Object.keys(state.decks), ...Object.keys(synced.d)])) if (J(state.decks[id] || null) !== (synced.d[id] || 'null')) dirty.d.add(id);
    const sh = sharedBuckets(), dirtyS = [];
    if (synced.s) for (const b of new Set([...Object.keys(sh), ...Object.keys(synced.s)])) if (J(sh[b] || {}) !== (synced.s[b] || '{}')) dirtyS.push(b);
    if (dirtyS.length) { const base = ['users', user.uid]; for (const b of dirtyS) { const ref = ff.doc(fs, ...base, 'shared', b); synced.s[b] = J(sh[b] || {}); (sh[b] ? ff.setDoc(ref, { cards: sh[b] }) : ff.deleteDoc(ref)).catch(() => {}); if (!sh[b]) delete synced.s[b]; } }
    if (!dirty.b.size && !dirty.d.size) return;
    status('Enregistrement…'); clearTimeout(timer);
    timer = setTimeout(() => {
      const base = ['users', user.uid], bk2 = bucketsOf(state.cards);
      for (const b of dirty.b) { const ref = ff.doc(fs, ...base, 'coll', b); (bk2[b] ? ff.setDoc(ref, { cards: bk2[b] }) : ff.deleteDoc(ref)).catch(err); }
      for (const id of dirty.d) { const ref = ff.doc(fs, ...base, 'decks', id); (state.decks[id] ? ff.setDoc(ref, state.decks[id]) : ff.deleteDoc(ref)).catch(err); }
      dirty = { b: new Set(), d: new Set() };
    }, now ? 0 : 500);
  }
  /* Ce que voient les amis : seulement les exemplaires libres (non pris par un deck construit). */
  function sharedBuckets() {
    const res = reserved(null), out = {};
    for (const k in state.cards) { const c = state.cards[k], n = c.qty - (res[k] ? res[k].n : 0); if (n > 0) (out[bucketOf(k)] = out[bucketOf(k)] || {})[k] = { name: c.name, n, img: c.img || '', ci: c.ci == null ? '?' : c.ci, rar: c.rar || '', f: Math.min(c.foil || 0, n) }; }
    return out;
  }
  /* ---- amis : actions ---- */
  async function addFriend(raw) {
    const code = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, ''), m = t => fmsg(t);
    if (!user) return; if (code.length !== 6) return m('Un code ami fait 6 caractères.');
    if (prof && code === prof.code) return m('C’est ton propre code !');
    try {
      const c = await ff.getDoc(ff.doc(fs, 'codes', code)); if (!c.exists()) return m('Aucun joueur avec ce code.');
      const fid = c.data().uid; if (friends[fid]) return m('Vous êtes déjà amis.');
      if (requests[fid]) return accept(fid);
      await ff.setDoc(ff.doc(fs, 'users', fid, 'requests', user.uid), { name: prof ? prof.name : (user.email || '').split('@')[0], at: Date.now() });
      $('fr-code').value = ''; m('Demande envoyée. Ton ami doit l’accepter dans son onglet Compte.');
    } catch (e) { m('Impossible d’envoyer la demande (' + (e.code || 'erreur') + '). As-tu publié les nouvelles règles Firestore ?'); }
  }
  async function accept(fid) {
    const r = requests[fid] || {}, b = ff.writeBatch(fs);
    b.set(ff.doc(fs, 'users', user.uid, 'friends', fid), { name: r.name || 'Ami', at: Date.now() });
    b.set(ff.doc(fs, 'users', fid, 'friends', user.uid), { name: prof ? prof.name : 'Ami', at: Date.now() });
    b.delete(ff.doc(fs, 'users', user.uid, 'requests', fid));
    try { await b.commit(); fmsg('Vous êtes maintenant amis.'); } catch (e) { fmsg('L’acceptation a échoué (' + (e.code || 'erreur') + ').'); }
  }
  async function decline(fid) { try { await ff.deleteDoc(ff.doc(fs, 'users', user.uid, 'requests', fid)); } catch (e) {} }
  async function removeFriend(fid) {
    const b = ff.writeBatch(fs); b.delete(ff.doc(fs, 'users', user.uid, 'friends', fid)); b.delete(ff.doc(fs, 'users', fid, 'friends', user.uid));
    try { await b.commit(); } catch (e) { fmsg('La suppression a échoué.'); }
  }
  async function setName(n) {
    n = String(n || '').trim().slice(0, 24); if (!n || !prof || !user) return;
    prof = { ...prof, name: n }; try { await ff.setDoc(ff.doc(fs, 'profiles', user.uid), prof); fmsg('Pseudo enregistré.'); } catch (e) { fmsg('Enregistrement du pseudo impossible.'); }
  }
  function fmsg(t) { const m = $('fr-msg'); if (m) m.textContent = t; }
  function mergeGuest(keep) {
    const g = JSON.parse(guest || '{}'); guest = null;
    if (keep) {
      for (const k in g.cards || {}) { const c = g.cards[k], cur = state.cards[k]; state.cards[k] = { ...c, qty: (cur ? cur.qty : 0) + c.qty }; const fo = ((cur && cur.foil) || 0) + (c.foil || 0); if (fo) state.cards[k].foil = fo; }
      for (const id in g.decks || {}) if (!state.decks[id]) state.decks[id] = g.decks[id];
    }
    storeLocal(); renderStats(); renderAccount(); push(true);
  }
  function msg(t, bad) { const m = $('a-msg'); if (m) { m.className = 'status' + (bad ? ' err' : ''); m.textContent = t; } }

  function renderAccount() {
    const on = !!user, conf = !!(cfg && cfg.apiKey);
    $('a-off').hidden = !conf || on || !auth; $('a-on').hidden = !on; $('a-noconf').hidden = conf;
    $('a-tab').textContent = on ? 'Compte ✓' : 'Compte';
    if (on) {
      $('a-who').textContent = user.email || 'Connecté';
      $('a-merge').hidden = !guest;
      if (guest) { const g = JSON.parse(guest), n = Object.values(g.cards || {}).reduce((s, c) => s + c.qty, 0); $('a-merge-txt').textContent = 'Cet appareil avait ' + plural(n, 'carte') + (n > 1 ? ' saisies' : ' saisie') + ' sans compte. Les ajouter à ton compte ?'; }
    }
  }
  /* Actions des boutons de l'onglet Compte */
  const settings = () => ({ url: location.origin + location.pathname, handleCodeInApp: true });
  async function sendLink() {
    const email = $('a-email').value.trim(); if (!/.+@.+\..+/.test(email)) return msg('Tape une adresse e-mail valide.', true);
    try { await cloud.A.sendSignInLinkToEmail(auth, email, settings()); localStorage.setItem('mtg-email', email); $('a-paste').hidden = false;
      msg('Lien envoyé à ' + email + '. Ouvre-le sur cet appareil (regarde aussi les spams).'); }
    catch (e) { msg(e.code === 'auth/quota-exceeded' ? 'Trop de liens envoyés aujourd’hui : utilise le mot de passe ci-dessous.' : 'Envoi impossible (' + e.code + ').', true); }
  }
  async function useLink() {
    const email = $('a-email').value.trim() || localStorage.getItem('mtg-email'), link = $('a-link').value.trim();
    if (!email) return msg('Tape d’abord ton e-mail.', true);
    if (!cloud.A.isSignInWithEmailLink(auth, link)) return msg('Ce n’est pas un lien de connexion valide.', true);
    try { await cloud.A.signInWithEmailLink(auth, email, link); $('a-link').value = ''; msg(''); } catch (e) { msg('Ce lien a expiré ou a déjà servi.', true); }
  }
  async function password(kind) {
    const email = $('a-email').value.trim(), pw = $('a-pw').value, A = cloud.A;
    if (!/.+@.+\..+/.test(email)) return msg('Tape ton e-mail au-dessus.', true);
    try {
      if (kind === 'reset') { await A.sendPasswordResetEmail(auth, email); return msg('E-mail de réinitialisation envoyé.'); }
      if (pw.length < 6) return msg('Le mot de passe doit faire au moins 6 caractères.', true);
      if (kind === 'new') await A.createUserWithEmailAndPassword(auth, email, pw); else await A.signInWithEmailAndPassword(auth, email, pw);
      $('a-pw').value = ''; msg('');
    } catch (e) {
      msg({ 'auth/invalid-credential': 'E-mail ou mot de passe incorrect.', 'auth/wrong-password': 'Mot de passe incorrect.', 'auth/email-already-in-use': 'Ce compte existe déjà : connecte-toi.', 'auth/operation-not-allowed': 'La connexion par mot de passe n’est pas activée dans Firebase.' }[e.code] || 'Erreur (' + e.code + ').', true);
    }
  }
  async function logout() {
    await cloud.A.signOut(auth); stop(); owner = null; state = { cards: {}, decks: {} }; storeLocal(); renderStats(); renderColl(); renderDecks(); msg('Déconnecté. Ta collection reste dans ton compte.');
  }
  window.addEventListener('online', () => user && status('Synchronisé'));
  window.addEventListener('offline', () => user && status('Hors ligne : les changements partiront au retour du réseau.'));
  return { init, push, sendLink, useLink, password, logout, mergeGuest, addFriend, accept, decline, removeFriend, setName,
    get user() { return user; }, get prof() { return prof; }, get friends() { return friends; }, get requests() { return requests; } };
})();

/* ================= éditions : fenêtre de choix ================= */
let pickCb = null, versKey = null;
async function openPicker(name, cb, selected) {
  pickCb = cb; versKey = null; const d = $('picker');
  $('pk-title').textContent = 'Édition de ' + name; $('pk-vers').hidden = true; $('pk-grid').innerHTML = ''; $('pk-msg').textContent = 'Chargement des éditions…';
  $('pk-none').hidden = false; if (!d.open) d.showModal();
  try {
    const list = await prints(name); if (pickCb !== cb) return;
    $('pk-msg').textContent = list.length ? plural(list.length, 'édition') + '. Touche celle qui correspond à ta carte.' : 'Aucune édition trouvée.';
    $('pk-grid').innerHTML = list.map((p, i) => '<button class="pk' + (vkey(p) === selected ? ' sel' : '') + '" data-i="' + i + '">' + (p.thumb ? '<img loading="lazy" src="' + esc(p.thumb) + '" alt="">' : '<span class="noimg"></span>') +
      '<b>' + esc(verLabel(p)) + '</b><small>' + esc(p.sn) + (p.year ? ' · ' + esc(p.year) : '') + '</small></button>').join('');
    $('pk-grid').onclick = e => { const b = e.target.closest('.pk'); if (!b) return; const p = list[+b.dataset.i]; closePicker(); cb({ set: p.set, num: p.num, sn: p.sn, img: p.img }); };
  } catch (e) { $('pk-msg').textContent = 'Impossible de charger les éditions (connexion ?).'; }
}
function closePicker() { pickCb = null; const d = $('picker'); if (d.open) d.close(); }
/* Éditions d'une carte de la collection : répartir les exemplaires entre les éditions. */
function openVersions(k) {
  const c = state.cards[k]; if (!c) return; versKey = k; pickCb = null;
  const d = $('picker'); $('pk-title').textContent = c.name; $('pk-vers').hidden = false; $('pk-grid').innerHTML = ''; $('pk-none').hidden = true;
  $('pk-msg').textContent = ''; renderVersions(); if (!d.open) d.showModal();
}
function renderVersions() {
  const c = state.cards[versKey]; if (!c) { closePicker(); return; }
  const vs = vlist(c), unk = unknownQty(c);
  $('pk-vlist').innerHTML = vs.map(x => '<li class="item" data-v="' + esc(x.k) + '"><img class="th" loading="lazy" src="' + esc(verImg(x.set, x.num, 'small')) + '" alt="">' +
      '<span class="nm">' + esc(verLabel(x)) + (x.foil ? ' <span class="fo on mini">✦ ' + x.foil + '</span>' : '') + '</span><span class="step"><button data-vd="-1" aria-label="Retirer de cette édition">−</button><b>' + x.qty + '</b><button data-vd="1" aria-label="Ajouter à cette édition">+</button></span>' +
      '<span class="sub">' + esc(x.sn) + '</span></li>').join('') +
    '<li class="item"><span class="th"></span><span class="nm">Édition inconnue</span><span class="step"><b>' + unk + '</b></span><span class="sub">' + (unk ? 'Exemplaires dont l’édition n’est pas précisée' : 'Tous les exemplaires ont leur édition') + '</span></li>';
  $('pk-add').textContent = unk ? '+ Préciser l’édition d’un exemplaire' : '+ Ajouter un exemplaire d’une autre édition';
}
$('pk-vlist').onclick = e => {
  const b = e.target.closest('[data-vd]'); if (!b) return; const c = state.cards[versKey], vk = b.closest('.item').dataset.v; if (!c || !c.v || !c.v[vk]) return;
  if (+b.dataset.vd < 0) { c.v[vk].qty--; if (!c.v[vk].qty) delete c.v[vk]; fixVersions(c); }
  else { if (unknownQty(c) <= 0) c.qty++; c.v[vk].qty++; }
  save(); renderVersions(); renderColl();
};
$('pk-add').onclick = () => {
  const k = versKey, c = state.cards[k]; if (!c) return;
  openPicker(c.name, v => { const cc = state.cards[k]; if (!cc || !v) return; const first = !vlist(cc).length; if (unknownQty(cc) <= 0) cc.qty++; addVersion(cc, v, 1, 0); if (first && v.img) cc.img = v.img; save(); renderColl(); openVersions(k); });
};
$('pk-none').onclick = () => { const cb = pickCb; closePicker(); if (cb) cb(null); };
$('pk-close').onclick = closePicker;
$('picker').addEventListener('click', e => { if (e.target === $('picker')) closePicker(); });

/* ================= amis : affichage ================= */
let viewFriend = null, fvMissingOnly = false;
/* Nom de carte avec aperçu de l'image au survol (ou au toucher sur téléphone). */
const imgOk = u => typeof u === 'string' && /^https:\/\/(cards\.scryfall\.io\/|api\.scryfall\.com\/cards\/)/.test(u);
const cardName = (n, img) => imgOk(img) ? '<button type="button" class="cn" data-img="' + esc(img) + '">' + esc(n) + '</button>' : esc(n);
(() => {
  let lastPtr = 0, lastType = '', shownAt = 0;
  const pv = document.createElement('img'); pv.className = 'preview'; pv.alt = ''; pv.hidden = true; document.body.appendChild(pv);
  let cur = null;
  const place = (x, y) => { const w = 244, h = 340, m = 12; let L = x + 18, T = y - h / 2;
    if (L + w > innerWidth - m) L = x - w - 18; if (L < m) L = Math.max(m, (innerWidth - w) / 2);
    T = Math.min(Math.max(m, T), innerHeight - h - m); pv.style.left = L + 'px'; pv.style.top = T + 'px'; };
  const show = (el, x, y) => { shownAt = Date.now(); cur = el; pv.src = el.dataset.img; pv.hidden = false; place(x, y); };
  const hide = () => { cur = null; pv.hidden = true; };
  document.addEventListener('pointerover', e => { if (e.pointerType !== 'mouse') return; const el = e.target.closest('.cn[data-img]'); if (el) show(el, e.clientX, e.clientY); });
  document.addEventListener('pointermove', e => { if (cur && e.pointerType === 'mouse') place(e.clientX, e.clientY); });
  document.addEventListener('pointerout', e => { if (e.pointerType === 'mouse' && cur && !cur.contains(e.relatedTarget)) hide(); });
  /* Le type de pointeur de l'événement click n'est pas fiable sur iPhone : on retient celui du dernier appui. */
  document.addEventListener('click', e => {
    const el = e.target.closest('.cn[data-img]');
    if (!el) { if (cur) hide(); return; }
    if (lastType === 'mouse') return;
    if (cur === el) hide(); else { const r = el.getBoundingClientRect(); show(el, r.left, r.top + r.height / 2); }
  });
  document.addEventListener('pointerdown', e => { lastPtr = Date.now(); lastType = e.pointerType || 'touch'; }, true);
  document.addEventListener('touchstart', () => { lastPtr = Date.now(); lastType = 'touch'; }, { capture: true, passive: true });
  document.addEventListener('focusin', e => { const el = e.target.closest && e.target.closest('.cn[data-img]'); if (el && !cur && Date.now() - lastPtr > 600) { const r = el.getBoundingClientRect(); show(el, r.right, r.top + r.height / 2); } });
  document.addEventListener('focusout', e => { if (e.target.closest && e.target.closest('.cn[data-img]')) hide(); });
  addEventListener('scroll', () => { if (cur && Date.now() - shownAt > 400) hide(); }, { passive: true });
})();
function friendsHave(k) { const out = []; const F = cloud.friends; for (const fid in F) { const c = F[fid].cards[k]; if (c && c.n > 0) out.push({ fid, name: F[fid].name, n: c.n }); } return out; }
function lastCmpShown() { return !!$('dlist').value.trim(); }
function renderFriends() {
  const box = $('a-friends'); if (!box) return;
  const on = !!cloud.user; box.hidden = !on; if (!on) return;
  const p = cloud.prof, F = cloud.friends, Rq = cloud.requests;
  $('fr-code-me').textContent = p ? p.code : '…';
  if (p && document.activeElement !== $('fr-name')) $('fr-name').value = p.name;
  const rq = Object.keys(Rq);
  $('fr-req').hidden = !rq.length;
  $('fr-reqlist').innerHTML = rq.map(fid => '<li class="item" data-f="' + esc(fid) + '"><span></span><span class="nm">' + esc(Rq[fid].name || 'Quelqu’un') + ' veut t’ajouter</span><span class="sub row"><button class="btn main" data-a="acc">Accepter</button><button class="btn" data-a="dec">Refuser</button></span></li>').join('');
  const ids = Object.keys(F).sort((a, b) => F[a].name.localeCompare(F[b].name));
  $('fr-list').innerHTML = ids.map(fid => { const f = F[fid], n = Object.values(f.cards).reduce((s, c) => s + c.n, 0), d = Object.keys(f.decks).length;
    return '<li class="item" data-f="' + esc(fid) + '"><span></span><span class="nm">' + esc(f.name) + '</span><span class="sub">' + (f.err ? 'Pas encore accessible' : n + ' carte' + (n > 1 ? 's libres' : ' libre') + ' · ' + d + ' deck' + (d > 1 ? 's' : '')) + '</span>' +
      '<span class="step" style="grid-row:1 / span 2"><button class="btn" data-a="see" style="width:auto;height:auto">Voir</button></span></li>'; }).join('') || '<li class="empty">Pas encore d’amis. Partage ton code !</li>';
  $('fr-search-box').hidden = !ids.length;
  renderWho(); renderFriendView();
}
function renderWho() {
  const q = norm($('fr-q').value), out = $('fr-who'); if (!q) { out.innerHTML = ''; return; }
  const F = cloud.friends, hits = [];
  for (const fid in F) for (const k in F[fid].cards) if (k.includes(q)) hits.push({ k, name: F[fid].cards[k].name, who: F[fid].name, n: F[fid].cards[k].n, img: F[fid].cards[k].img });
  hits.sort((a, b) => a.name.localeCompare(b.name) || a.who.localeCompare(b.who));
  out.innerHTML = hits.slice(0, 60).map(h => '<li><span class="q">' + h.n + '</span> ' + cardName(h.name, h.img) + ' <small>chez ' + esc(h.who) + (state.cards[h.k] ? ' · tu en as ' + state.cards[h.k].qty : '') + '</small></li>').join('') || '<li class="hint">Aucun ami n’a cette carte de libre.</li>';
}
function renderFriendView() {
  const box = $('fr-view'), f = viewFriend && cloud.friends[viewFriend];
  box.hidden = !f; if (!f) return;
  $('fv-name').textContent = f.name;
  const q = norm($('fv-q').value), keys = Object.keys(f.cards).filter(k => !q || k.includes(q)).sort((a, b) => f.cards[a].name.localeCompare(f.cards[b].name));
  const shownK = fvMissingOnly ? keys.filter(k => !state.cards[k]) : keys;
  $('fv-meta').textContent = shownK.length + ' carte' + (shownK.length > 1 ? 's' : '') + (shownK.length > 200 ? ', 200 affichées : affine ta recherche' : '');
  $('fv-cards').innerHTML = shownK.slice(0, 200).map(k => { const c = f.cards[k], own = state.cards[k];
    return '<li class="own-' + (own ? 'y' : 'n') + '"><span class="ow" title="' + (own ? 'Tu l’as (' + own.qty + ')' : 'Tu ne l’as pas') + '" aria-label="' + (own ? 'Tu l’as' : 'Tu ne l’as pas') + '"></span><span class="q">' + c.n + '</span> ' + cardName(c.name, c.img) + (c.f ? ' <span class="fo on mini">✦ ' + (c.f < c.n ? c.f + ' ' : '') + 'Foil</span>' : '') + '</li>'; }).join('') || '<li class="hint">' + (fvMissingOnly ? 'Tu as déjà toutes ses cartes libres.' : 'Aucune carte.') + '</li>';
  const dk = Object.keys(f.decks).sort((a, b) => String(f.decks[a].name).localeCompare(String(f.decks[b].name)));
  $('fv-decks').innerHTML = dk.map(id => { const d = f.decks[id], n = (d.lines || []).reduce((s, l) => s + (Number(l.q) || 1), 0);
    return '<li class="item" data-d="' + esc(id) + '"><span></span><span class="nm">' + esc(d.name) + ' <small class="hint">' + n + ' cartes' + (d.built ? ' · construit' : '') + '</small></span><span class="step" style="grid-row:1 / span 2"><button class="btn" data-a="cmp" style="width:auto;height:auto">Comparer</button></span></li>'; }).join('') || '<li class="hint">Aucun deck.</li>';
}

/* ================= événements ================= */
function show(v) {
  for (const t of document.querySelectorAll('.tabbar button')) t.setAttribute('aria-selected', String(t.dataset.v === v));
  for (const s of ['scan', 'coll', 'deck', 'acct']) $('v-' + s).hidden = s !== v;
  if (v !== 'scan') closeCam();
  if (v === 'coll') renderColl(); if (v === 'deck') renderDecks();
  window.scrollTo({ top: 0 });
}
document.querySelector('.tabbar').onclick = e => { const b = e.target.closest('button'); if (b) show(b.dataset.v); };
$('b-cam').onclick = openCam; $('b-camoff').onclick = closeCam;
$('b-read').onclick = () => {
    if (stream) readCanvas(grabZone(ZONE_NAME, 90), grabZone(ZONE_CODE, 130));
};
let torch = false;
$('b-torch').onclick = async () => { try { torch = !torch; await stream.getVideoTracks()[0].applyConstraints({ advanced: [{ torch }] }); } catch (e) {} };
$('photo').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) readPhoto(f); };
$('f-add').onclick = () => {
  if (!current) return; addToLot(currentVer ? { ...current, ...currentVer, img: currentVer.img || current.img } : current, $('f-foil').checked); $('f-foil').checked = false; $('found').hidden = true;
  $('scanmsg').className = 'status'; $('scanmsg').textContent = '✓ ' + current.name + (currentVer ? ' (' + verLabel(currentVer) + ')' : '') + ' ajoutée au lot.'; current = null; currentVer = null;
  if (stream) $('cam').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
};
$('f-pick').onclick = () => { if (current) openPicker(current.name, v => { currentVer = v; renderFoundVer(); }, currentVer ? vkey(currentVer) : ''); };
$('lot-count').onclick = () => $('review').scrollIntoView({ behavior: 'smooth', block: 'start' });
try { $('auto-lot').checked = localStorage.getItem('mtg-auto-lot') === '1'; } catch (e) {}
$('auto-lot').onchange = () => { try { localStorage.setItem('mtg-auto-lot', $('auto-lot').checked ? '1' : '0'); } catch (e) {} };
$('f-no').onclick = () => { $('found').hidden = true; current = null; $('m-name').focus(); };
$('b-undo').onclick = () => { const c = session.pop(); if (!c) return; const k = norm(c.name), cur = state.cards[k]; if (cur) { if (c.foil && cur.foil) { cur.foil--; if (!cur.foil) delete cur.foil; } setQty(k, cur.qty - 1); } save(); renderSession(); };

let acTimer = null, acCtl = null;
$('m-name').oninput = () => {
  clearTimeout(acTimer); const v = $('m-name').value.trim(); if (v.length < 2) return;
  acTimer = setTimeout(async () => {
    try { acCtl && acCtl.abort(); acCtl = new AbortController();
      const r = await fetch(SF + '/cards/autocomplete?q=' + encodeURIComponent(v), { signal: acCtl.signal, headers: { Accept: 'application/json' } }); const j = await r.json();
      $('ac').innerHTML = (j.data || []).slice(0, 12).map(n => '<option value="' + esc(n) + '">').join(''); } catch (e) {}
  }, 250);
};
$('b-find').onclick = async () => {
  const v = $('m-name').value.trim(), m = $('mmsg'); if (!v) return; m.className = 'status'; m.textContent = 'Recherche…';
  try { const c = await resolve(v); if (c) { showFound(c, null); m.textContent = ''; $('m-name').value = ''; } else { m.className = 'status err'; m.textContent = 'Aucune carte trouvée pour « ' + v + ' ».'; } }
  catch (e) { m.className = 'status err'; m.textContent = 'Recherche impossible (connexion ?).'; }
};
$('m-name').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('b-find').click(); } };

$('b-mlist').onclick = async () => {
  const l = parseList($('m-list').value, true), m = $('listmsg'); m.className = 'status';
  if (!l.length) { m.textContent = 'Aucune carte reconnue dans ce texte.'; return; }
  $('b-mlist').disabled = true;
  try { const r = await resolveMany(l, (d, t) => { m.textContent = 'Recherche sur Scryfall… ' + d + ' / ' + t; });
    for (const x of r) { const e = x.ok && review.find(y => y.ok && lotKey(y) === lotKey(x)); if (e) { e.qty += x.qty; e.foil = (e.foil || 0) + (x.foil || 0); } else review.push(x); } $('m-list').value = ''; const bad = r.filter(x => !x.ok).length;
    m.textContent = plural(r.length - bad, 'carte') + ' retrouvée' + (r.length - bad > 1 ? 's' : '') + (bad ? ', ' + bad + ' introuvable' + (bad > 1 ? 's' : '') : '') + '.';
    renderReview(); $('review').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  catch (e) { m.className = 'status err'; m.textContent = 'Recherche impossible (connexion ?).'; }
  finally { $('b-mlist').disabled = false; }
};
$('revlist').onclick = e => {
  const b = e.target.closest('button'); if (!b) return; const r = review[+b.closest('.item').dataset.i]; if (!r) return;
  if (b.dataset.fo != null) { const o = { qty: r.qty, foil: r.foil || 0 }; cycleFoil(o); r.foil = o.foil || 0; }
  else if (b.dataset.ver != null) { openPicker(r.name, v => {
      Object.assign(r, v ? { set: v.set, num: v.num, sn: v.sn, img: v.img || r.img } : { set: '', num: '', sn: '' });
      const twin = review.find(y => y !== r && y.ok && lotKey(y) === lotKey(r)); if (twin) { twin.qty += r.qty; twin.foil = (twin.foil || 0) + (r.foil || 0); review.splice(review.indexOf(r), 1); }
      renderReview(); }, r.set ? vkey(r) : ''); return; }
  else if (b.dataset.d) { r.qty += +b.dataset.d; if (r.foil > r.qty) r.foil = r.qty; if (r.qty <= 0) review.splice(review.indexOf(r), 1); }
  renderReview();
};
$('b-add').onclick = () => {
  let n = 0; for (const r of review) if (r.ok) { addCard(r, r.qty, r.foil || 0); n += r.qty; }
  review = []; save(); renderReview();
  const t = plural(n, 'carte') + ' ajoutée' + (n > 1 ? 's' : '') + ' à ta collection.'; $('listmsg').textContent = ''; $('scanmsg').className = 'status'; $('scanmsg').textContent = '✓ ' + t;
  window.scrollTo({ top: 0, behavior: 'smooth' });
};
$('b-cancel').onclick = () => { const b = $('b-cancel'); if (b.dataset.c !== '1') { b.dataset.c = '1'; b.textContent = 'Confirmer : tout vider ?'; return; } review = []; renderReview(); };

$('q').oninput = renderColl;
$('filters').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.av) filt.avail = b.dataset.av;
  else if (b.dataset.col) { const x = b.dataset.col; filt.colors.has(x) ? filt.colors.delete(x) : filt.colors.add(x); }
  else if (b.dataset.rar) { const x = b.dataset.rar; filt.rar.has(x) ? filt.rar.delete(x) : filt.rar.add(x); }
  else if (b.dataset.foil != null) filt.foil = !filt.foil;
  else if (b.dataset.reset != null) { filt.avail = 'all'; filt.colors.clear(); filt.rar.clear(); filt.foil = false; }
  for (const x of $('filters').querySelectorAll('button')) x.setAttribute('aria-pressed', String(x.dataset.av ? filt.avail === x.dataset.av : x.dataset.col ? filt.colors.has(x.dataset.col) : x.dataset.rar ? filt.rar.has(x.dataset.rar) : x.dataset.foil != null ? filt.foil : false));
  renderColl();
};
$('clist').onclick = e => {
  const b = e.target.closest('button'); if (!b) return; const k = b.closest('.item').dataset.k, c = state.cards[k]; if (!c) return;
  if (b.dataset.fo != null) { cycleFoil(c); save(); renderColl(); } else if (b.dataset.vers != null) openVersions(k); else if (b.dataset.d) setQty(k, c.qty + (+b.dataset.d));
};
$('b-export').onclick = () => {
  const d = new Date(), stamp = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify({ app: 'mtg-collection', version: 1, ...state }, null, 1)], { type: 'application/json' }));
  a.download = 'collection-magic-' + stamp + '.json'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  $('bkmsg').textContent = 'Fichier de sauvegarde téléchargé.';
};
let pendingRestore = null;
$('restore').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return; const m = $('bkmsg');
  try { const j = JSON.parse(await f.text()); if (!j || typeof j.cards !== 'object') throw 0; pendingRestore = j;
    m.className = 'status'; m.innerHTML = 'Ce fichier contient ' + Object.keys(j.cards).length + ' cartes différentes et remplacera ta collection actuelle. <button class="btn danger" id="b-restore-ok">Remplacer</button>';
    $('b-restore-ok').onclick = () => { state = { cards: pendingRestore.cards || {}, decks: pendingRestore.decks || {} }; pendingRestore = null; save(); renderColl(); m.textContent = 'Collection restaurée.'; };
  } catch (err) { m.className = 'status err'; m.textContent = 'Ce fichier n’est pas une sauvegarde de collection.'; }
};
$('b-copy').onclick = () => copy(listText(), 'bkmsg', 'Liste copiée (éditions et foils compris).');
function listText() {
  const out = [];
  for (const c of Object.values(state.cards).sort((a, b) => a.name.localeCompare(b.name))) {
    let foilLeft = c.foil || 0;
    for (const x of vlist(c)) { const f = x.foil || 0, tag = ' (' + x.set.toUpperCase() + ') ' + x.num; foilLeft -= f;
      if (x.qty - f > 0) out.push((x.qty - f) + ' ' + c.name + tag); if (f) out.push(f + ' ' + c.name + tag + ' *F*'); }
    const unk = unknownQty(c), uf = Math.max(0, Math.min(unk, foilLeft));
    if (unk - uf > 0) out.push((unk - uf) + ' ' + c.name); if (uf) out.push(uf + ' ' + c.name + ' *F*');
  }
  return out.join('\n');
}

$('b-cmp').onclick = () => { fcheckOpen = false; compare(); };
$('dl').onclick = e => {
  const b = e.target.closest('[data-a]'); if (!b) return; const id = b.closest('.item').dataset.id, d = state.decks[id]; if (!d) return;
  if (b.dataset.a === 'built') { d.built = b.checked; save(); }
  else if (b.dataset.a === 'open') { curDeck = id; $('dname').value = d.name; $('dlist').value = (d.lines || []).map(l => l.q + ' ' + l.n).join('\n'); compare(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
  else if (b.dataset.a === 'del') { if (b.dataset.c !== '1') { b.dataset.c = '1'; b.textContent = 'Confirmer ?'; return; } delete state.decks[id]; if (curDeck === id) curDeck = null; save(); renderDecks(); }
};
$('dlist').oninput = () => { if (!$('dname').value.trim()) curDeck = null; };
$('dname').oninput = () => { if (curDeck && state.decks[curDeck] && $('dname').value.trim() !== state.decks[curDeck].name) curDeck = null; };

renderStats(); renderSession(); renderReview();
$('a-send').onclick = () => cloud.sendLink();
$('a-uselink').onclick = () => cloud.useLink();
$('a-login').onclick = () => cloud.password('login');
$('a-new').onclick = () => cloud.password('new');
$('a-reset').onclick = () => cloud.password('reset');
$('a-out').onclick = () => cloud.logout();
$('a-merge-yes').onclick = () => cloud.mergeGuest(true);
$('a-merge-no').onclick = () => cloud.mergeGuest(false);
$('a-email').value = localStorage.getItem('mtg-email') || '';
$('fr-add').onclick = () => cloud.addFriend($('fr-code').value);
$('fr-code').onkeydown = e => { if (e.key === 'Enter') $('fr-add').click(); };
$('fr-name-save').onclick = () => cloud.setName($('fr-name').value);
$('fr-copy').onclick = () => cloud.prof && copy(cloud.prof.code, 'fr-msg', 'Code copié : envoie-le à tes amis.');
$('fr-reqlist').onclick = e => { const b = e.target.closest('[data-a]'); if (!b) return; const fid = b.closest('.item').dataset.f; b.dataset.a === 'acc' ? cloud.accept(fid) : cloud.decline(fid); };
$('fr-list').onclick = e => { const b = e.target.closest('[data-a=see]'); if (!b) return; viewFriend = b.closest('.item').dataset.f; $('fv-q').value = ''; renderFriendView(); $('fr-view').scrollIntoView({ behavior: 'smooth', block: 'start' }); };
$('fr-q').oninput = renderWho; $('fv-q').oninput = renderFriendView;
$('fv-miss').onclick = () => { fvMissingOnly = !fvMissingOnly; $('fv-miss').setAttribute('aria-pressed', String(fvMissingOnly)); renderFriendView(); };
$('fv-close').onclick = () => { viewFriend = null; renderFriendView(); };
$('fv-remove').onclick = e => { const b = e.currentTarget; if (b.dataset.c !== '1') { b.dataset.c = '1'; b.textContent = 'Confirmer ?'; return; } b.dataset.c = ''; b.textContent = 'Retirer cet ami'; cloud.removeFriend(viewFriend); viewFriend = null; };
$('fv-decks').onclick = e => { const b = e.target.closest('[data-a=cmp]'); if (!b) return; const f = cloud.friends[viewFriend], d = f && f.decks[b.closest('.item').dataset.d]; if (!d) return;
  curDeck = null; $('dname').value = d.name + ' (de ' + f.name + ')'; $('dlist').value = (d.lines || []).map(l => l.q + ' ' + l.n).join('\n'); show('deck'); compare(); };
/* Rafraîchir : récupère la dernière version publiée puis recharge, sans quitter l'appli. */
$('a-refresh').onclick = async () => {
  const b = $('a-refresh'); b.disabled = true; b.textContent = 'Mise à jour…';
  try {
    const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration();
    if (reg) { await reg.update(); if (reg.waiting) reg.waiting.postMessage('skip'); }
  } catch (e) {}
  location.reload();
};
if (navigator.serviceWorker) navigator.serviceWorker.getRegistration().then(r => { const sw = r && (r.active || r.waiting); if (!sw) return; caches.keys().then(k => { const v = k.find(x => x.startsWith('shell-')); if (v) $('a-ver').textContent = 'Version ' + v.slice(6); }); }).catch(() => {});
cloud.init();
if (!(window.FIREBASE_CONFIG && window.FIREBASE_CONFIG.apiKey)) backfill();
window.addEventListener('online', backfill);
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
}
