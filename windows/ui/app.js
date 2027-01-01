'use strict'
const $ = s => document.querySelector(s); const B = document.body
const ico = (n, c = '') => `<svg class="i ${c}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n] || ''}</svg>`
const el = (tag, a = {}, ...kids) => { const e = document.createElement(tag); for (const k in a) { const v = a[k]; if (v == null || v === false) continue; if (k === 'html') e.innerHTML = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'class') e.className = v; else if (k in e && k !== 'list' && typeof v !== 'string') e[k] = v; else e.setAttribute(k, v === true ? '' : v) } for (const c of kids.flat(9)) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(c)); return e }
const I = n => { const t = document.createElement('template'); t.innerHTML = ico(n); return t.content.firstChild }
const call = async (ch, ...a) => { const r = await api.call(ch, ...a); if (r && r.err) { toast(r.err, 'warn'); throw new Error(r.err) } return r.ok }
const quiet = p => p.catch(() => {})
const mpv = (...a) => api.call('cmd', ...a); const prop = (k, v) => api.call('prop', k, v) // a refused command here only means nothing is playing
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)); const debounce = (f, t) => { let i; return (...a) => { clearTimeout(i); i = setTimeout(() => f(...a), t) } }
const hms = t => { if (t == null || !isFinite(t)) return '0:00'; t = Math.max(0, Math.floor(t)); const h = Math.floor(t / 3600); const m = Math.floor(t / 60) % 60; return (h ? h + ':' + String(m).padStart(2, 0) : m) + ':' + String(t % 60).padStart(2, 0) }
const left = h => h && h.dur ? Math.max(1, Math.round((h.dur - h.pos) / 60)) : 0
const mins = m => m >= 60 ? `${Math.floor(m / 60)} h ${m % 60 ? m % 60 + ' min' : ''}`.trim() : m + ' min'
const size = b => b > 1e9 ? (b / 1073741824).toFixed(1) + ' GB' : b > 1e6 ? Math.round(b / 1048576) + ' MB' : Math.round(b / 1024) + ' KB'
const speed = b => b > 1e6 ? (b / 1048576).toFixed(1) + ' MB/s' : Math.round(b / 1024) + ' KB/s'

let S; let P = {}; let W = {}; let playing = null; let picinfo = {}; let display = {}; let full = false; let mini = false; let langs = {}
let found = null; let subsBusy = false; let sync = null; let tors = []; let view = { kind: 'recent' }; let tab = null; let next = null; let nextT

// ---------- small building blocks ----------
function toast (text, kind) { const box = $('#toasts'); const same = [...box.children].find(t => t.dataset.k === (kind === 'osd' ? 'osd' : text)); if (same) same.remove(); while (box.children.length > 2) box.firstChild.remove(); const t = el('div', { class: 'toast ' + (kind || ''), 'data-k': kind === 'osd' ? 'osd' : text }, text); box.append(t); wake(); setTimeout(() => t.remove(), kind === 'warn' ? 6500 : kind === 'osd' ? 1300 : 3200) }
const osd = t => toast(t, 'osd')
const getp = p => p.split('.').reduce((o, k) => o[k], S)
function setp (p, v) { const k = p.split('.'); let o = S; for (const x of k.slice(0, -1)) o = o[x]; o[k.at(-1)] = v; quiet(call('set', p, v)); live(p) }
const watchers = new Set(); const live = p => { for (const w of watchers) w(p) }
const toggle = (path, label, hint, gold) => { const s = el('button', { class: 'sw' + (gold ? ' gold' : ''), role: 'switch', 'aria-checked': String(!!getp(path)), 'aria-label': label, onclick: () => { setp(path, !getp(path)); s.setAttribute('aria-checked', String(!!getp(path))) } }); s.sync = () => s.setAttribute('aria-checked', String(!!getp(path))); s.dataset.path = path; return el('div', { class: 'f' }, el('div', { class: 'l' }, label), s, hint && el('p', {}, hint)) }
function slider (o) { // {label, min, max, step, get, set, fmt, def, mid, hint}
  const v = el('span', { class: 'v num' }); const r = el('input', { type: 'range', min: String(o.min), max: String(o.max), step: String(o.step), 'aria-label': o.label })
  const show = () => { const x = +r.value; r.style.setProperty('--p', (x - o.min) / (o.max - o.min) * 100 + '%'); v.textContent = o.fmt ? o.fmt(x) : String(x); v.classList.toggle('set', o.def != null && Math.abs(x - o.def) > 1e-6) }
  if (o.mid) r.classList.add('mid'); r.sync = () => { r.value = o.get(); show() }; r.sync(); r.addEventListener('input', () => { show(); o.set(+r.value) }); r.addEventListener('dblclick', () => { if (o.def != null) { r.value = o.def; show(); o.set(o.def) } }); r.addEventListener('keydown', e => e.stopPropagation())
  return el('div', { class: 'f' }, el('div', { class: 'l' }, o.label), v, r, o.hint && el('p', {}, o.hint))
}
const sslider = (path, label, min, max, step, o = {}) => { const w = debounce(v => setp(path, v), 25); const f = slider({ label, min, max, step, get: () => getp(path), set: w, ...o }); f.querySelector('input').dataset.path = path; return f }
const select = (path, label, opts, hint, onset) => { const s = el('select', { 'aria-label': label, onchange: () => { const raw = opts.find(o => String(o[0]) === s.value)[0]; path ? setp(path, raw) : 0; onset && onset(raw) } }, opts.map(([v, t]) => el('option', { value: String(v) }, t))); if (path) { s.value = String(getp(path)); s.sync = () => { s.value = String(getp(path)) }; s.dataset.path = path } return el('div', { class: 'f' }, el('div', { class: 'l' }, label), s, hint && el('p', {}, hint)) }
const seg = (opts, cur, set) => { const d = el('div', { class: 'seg', role: 'group' }); d.append(...opts.map(([v, t, tip]) => el('button', { class: v === cur ? 'on' : '', title: tip, onclick: e => { d.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.currentTarget)); set(v) } }, t))); return d }
const segf = (path, label, opts, hint) => el('div', { class: 'f col' }, el('div', { class: 'l' }, label), seg(opts, getp(path), v => setp(path, v)), hint && el('p', {}, hint))
const sec = (t, ...k) => { let btn = null; if (Array.isArray(t)) [t, btn] = t; return el('section', { class: 'sec' }, t && el('h3', {}, t, btn), ...k) }
const btn = (t, f, c = '', i) => el('button', { class: 'btn ' + c, onclick: f }, i && I(i), t)
const ib = (i, title, f, c = '') => el('button', { class: 'ib ' + c, title, 'aria-label': title, onclick: f }, I(i))
function modal (...k) { const m = $('#modal'); m.replaceChildren(el('div', { class: 'box', role: 'dialog', 'aria-modal': 'true' }, ...k)); m.hidden = false; m.onclick = e => { if (e.target === m) closeModal() }; m.querySelector('input,button.main,button')?.focus(); wake() }
function closeModal () { $('#modal').hidden = true; $('#modal').replaceChildren(); tpend = null }

// ---------- AI and picture choices ----------
const ENH = [['off', 'Off', 'The film as it is'], ['film', 'Films: FSRCNNX', 'AI upscaling plus edge sharpening. Your old Ctrl+8.'], ['artcnn', 'Clean: ArtCNN', 'Newer AI upscaler, very natural. The picture stops for a few seconds the first time.'], ['artcnnds', 'Old or noisy video: ArtCNN denoise', 'Upscales, removes compression noise and sharpens. Also needs a moment the first time.'], ['rtx', 'NVIDIA RTX Super Resolution', 'The graphics driver\'s own AI upscaler'], ['animeA', 'Anime4K A', 'Most 1080p anime. Restores blurred lines'], ['animeB', 'Anime4K B', 'Softer restore, for less blurry sources'], ['animeC', 'Anime4K C', 'For clean but low resolution or noisy anime'], ['animeAA', 'Anime4K A+A', 'Stronger A'], ['animeBB', 'Anime4K B+B', 'Stronger B'], ['animeCA', 'Anime4K C+A', 'C, then restore']]
const ENHN = Object.fromEntries(ENH)
const LOOKS = { reference: ['Reference', { vibrance: 0, saturation: 0, contrast: 0, brightness: 0, gamma: 0, blackLevel: 0, sharpness: 0, contrastRecovery: 0, exposure: 1, boostHdrToo: false }], mine: ['My mpv look', { vibrance: 0.5, saturation: 0, contrast: 0, brightness: 0, gamma: 0, blackLevel: 0, sharpness: 0, contrastRecovery: 0.3, exposure: 1, boostHdrToo: true }], vivid: ['Vivid', { vibrance: 0.9, saturation: 0, contrast: 0, brightness: 0, gamma: 0, blackLevel: 0.008, sharpness: 0.5, contrastRecovery: 0.45, exposure: 1, boostHdrToo: true }], crisp: ['Crisp', { vibrance: 0.4, saturation: 0, contrast: 0, brightness: 0, gamma: 0, blackLevel: 0, sharpness: 1, contrastRecovery: 0.3, exposure: 1, boostHdrToo: true }] }
const lookOn = v => Object.entries(v).every(([k, x]) => S.picture[k] === x)
const setLook = v => { for (const k in v) S.picture[k] = v[k]; quiet(call('setMany', 'picture', v)); renderPanel() }
const HDRSRC = () => ['pq', 'hlg'].includes(P['video-params']?.gamma)
function hdrText () {
  if (!playing) return ''; if (!S.picture.hdr) return HDRSRC() ? 'off, shown as SDR' : 'off'
  if (display.on === false) return display.supported ? 'Windows HDR is off' : 'screen is SDR'
  if (HDRSRC()) return (P['video-params']?.gamma === 'hlg' ? 'HLG film' : 'HDR film') + (S.picture.boostHdrToo ? ', boosted' : ''); return picinfo.rtxHdr ? 'RTX HDR' : S.picture.sdrBoost ? 'boosted from SDR' : 'SDR film'
}
function toggleHdr () { setp('picture.hdr', !S.picture.hdr); osd('HDR ' + (S.picture.hdr ? 'on' : 'off')); paintHdr(); renderPanel(['picture']) }
// The anime switch: on is the Ctrl+1 mode, off goes back to whatever was used before.
const animeOn = () => /^anime/.test(S.picture.enhance); let beforeAnime = 'off'
// With separate looks, switching Anime4K on or off says whether this series is anime, and Penumbra remembers that.
const animeLook = () => S.anime.auto && S.anime.look === 'anime'
async function toggleAnime () { if (S.anime.auto && playing && !(animeLook() && !animeOn())) { const on = !animeLook(); if (!on || !animeOn()) await quiet(call('animeSet', on)); else enh('off'); return }
  if (animeOn()) enh(beforeAnime); else { beforeAnime = S.picture.enhance; enh('animeA'); toast('Getting it ready. The first time can take a few seconds.') } }
function paintAnime () { const a = $('#anime'); if (!a) return; const on = animeOn(); a.classList.toggle('on', on); a.setAttribute('aria-checked', String(on)); a.querySelector('.sw').setAttribute('aria-checked', String(on)); a.querySelector('.t2').textContent = on ? 'mode ' + ENHN[S.picture.enhance].replace('Anime4K ', '') : 'off' }
function paintHdr () { paintAnime(); const h = $('#hdr'); if (!h) return; const on = S.picture.hdr && display.on !== false; h.classList.toggle('on', on); h.setAttribute('aria-checked', on); h.querySelector('.t2').textContent = hdrText(); h.querySelector('.sw').setAttribute('aria-checked', String(S.picture.hdr)) }

// ---------- home ----------
function renderHome () {
  const place = (icon, name, on, f, extra) => el('button', { class: 'place' + (on ? ' on' : ''), onclick: f, title: name }, I(icon), el('span', {}, name), extra)
  const isDir = p => view.kind === 'dir' && view.path === p
  const free = d => el('small', { class: 'num' }, size(d.free) + ' free')
  const pl = W.places
  $('#home').replaceChildren(
    el('nav', { id: 'rail', 'aria-label': 'Places' }, el('h1', {}, 'Penumbra'),
      place('clock', 'Continue watching', view.kind === 'recent', () => go({ kind: 'recent' })),
      place('star', 'Discover', view.kind === 'discover', () => go({ kind: 'discover' })), place('check', 'Watched', view.kind === 'watched', () => go({ kind: 'watched' })),
      place('magnet', 'Torrents', view.kind === 'torrents', () => go({ kind: 'torrents' }), tors.length ? el('small', {}, String(tors.length)) : null),
      pl.pins.length ? el('div', { class: 'railh' }, 'Pinned') : null, pl.pins.map(p => place('pin', p.name, isDir(p.path), () => dir(p.path))),
      el('div', { class: 'railh' }, 'Folders'), pl.places.map(p => place({ Videos: 'video', Downloads: 'down', Desktop: 'desktop' }[p.name] || 'folder', p.name, isDir(p.path), () => dir(p.path))),
      el('div', { class: 'railh' }, 'Drives'), pl.drives.map(d => place('drive', d.name, isDir(d.path), () => dir(d.path), W.win ? free(d) : null)),
      el('div', { class: 'gap' }), updButton(), place('gear', 'Settings', false, () => openSettings())),
    el('div', { id: 'main' }, el('div', { id: 'bar' }), el('div', { id: 'body', tabindex: '-1' }), el('div', { id: 'now', class: 'nowbar', hidden: true, onclick: showPlayer })))
  renderView()
}
const go = v => { view = v; renderHome() }
const dir = async p => { view = { kind: 'dir', path: p, items: null, q: '' }; renderHome(); try { const r = await call('list', p); if (view.path !== p) return; Object.assign(view, r); setTimeout(() => { S.explorer.last = p; quiet(call('set', 'explorer.last', p)) }) } catch (e) { view.items = []; view.err = 'This folder cannot be opened.' } renderView() }
function crumbs (p) {
  const sep = p.includes('\\') ? '\\' : '/'; const parts = p.split(sep).filter(Boolean); const out = []; let acc = sep === '/' ? '/' : ''
  if (sep === '/') out.push(['/', '/'])
  parts.forEach((x, i) => { acc = sep === '\\' ? (i ? acc.replace(/\\$/, '') + '\\' + x : x + '\\') : (acc === '/' ? '/' : acc + '/') + x; out.push([x, acc]) })
  return out.slice(-4).flatMap(([t, a], i) => [i ? I('right') : null, el('button', { onclick: () => dir(a), title: a }, t)])
}
const SORT = { name: (a, b) => coll.compare(a.title, b.title) || (a.ep || 0) - (b.ep || 0) || coll.compare(a.name, b.name), date: (a, b) => b.mtime - a.mtime, size: (a, b) => (b.size || 0) - (a.size || 0) }; const coll = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
function renderView () {
  const bar = $('#bar'); const body = $('#body'); if (!bar) return
  const openers = [btn('Open file', () => quiet(call('pickFiles')), '', 'file'), btn('Link or torrent', askLink, '', 'link')]
  if (view.kind === 'dir') {
    const pinned = S.explorer.pins.includes(view.path)
    bar.replaceChildren(view.parent ? ib('up', 'Up one folder (Backspace)', () => dir(view.parent)) : null || '', el('div', { id: 'crumbs' }, crumbs(view.path)),
      el('div', { class: 'find' }, I('search'), el('input', { type: 'text', placeholder: 'Filter this folder', 'aria-label': 'Filter this folder', value: view.q || '', oninput: e => { view.q = e.target.value; items() } })),
      ib(pinned ? 'unpin' : 'pin', pinned ? 'Unpin this folder' : 'Pin this folder to the side', () => { const p = S.explorer.pins; setp('explorer.pins', pinned ? p.filter(x => x !== view.path) : [...p, view.path]); refreshPlaces() }),
      el('select', { 'aria-label': 'Sort by', onchange: e => { setp('explorer.sort', e.target.value); items() } }, [['name', 'By name'], ['date', 'Newest first'], ['size', 'Largest first']].map(([v, t]) => el('option', { value: v, selected: S.explorer.sort === v }, t))),
      ib(S.explorer.view === 'grid' ? 'list' : 'grid', S.explorer.view === 'grid' ? 'Show as list' : 'Show as pictures', () => { setp('explorer.view', S.explorer.view === 'grid' ? 'list' : 'grid'); renderView() }))
    const items = () => {
      if (!view.items) return body.replaceChildren(el('p', { class: 'dim' }, 'Reading the folder'))
      const q = (view.q || '').toLowerCase(); let l = view.items.filter(i => !q || (i.name + ' ' + i.title).toLowerCase().includes(q)); const s = SORT[S.explorer.sort] || SORT.name
      l = l.sort((a, b) => (S.explorer.sort === 'name' && !!b.dir - !!a.dir) || s(a, b)); const some = l.filter(i => !i.dir || i.count); const rest = l.filter(i => i.dir && !i.count)
      if (!l.length) return body.replaceChildren(el('div', { class: 'empty' }, el('h2', {}, view.err || (q ? 'Nothing matches "' + view.q + '"' : 'No videos here')), el('p', {}, view.err || q ? '' : 'Pick another folder on the left, or open a file directly.'), !q && openers))
      const grid = S.explorer.view === 'grid'; body.replaceChildren(some.length ? el('div', { class: grid ? 'grid' : 'rows' }, some.map(grid ? card : rowOf)) : '', rest.length ? el('h2', {}, some.length ? 'Other folders' : 'Folders') : '', rest.length ? el('div', { class: 'chips' }, rest.map(i => el('button', { class: 'chip', onclick: () => dir(i.path) }, I('folder'), i.name))) : ''); lazy(body)
    }
    view.render = items; items()
  } else if (view.kind === 'recent') {
    bar.replaceChildren(el('div', { id: 'crumbs' }, el('button', {}, 'Continue watching')), ...((W.recent || []).length ? openers : []))
    const l = W.recent || []; const going = l.filter(i => i.hist.pos > 30); const seen = l.filter(i => !(i.hist.pos > 30))
    body.replaceChildren(...(l.length ? [going.length ? el('div', { class: 'grid' }, going.map(card)) : '', seen.length ? el('h2', {}, going.length ? 'Earlier' : 'Watched earlier') : '', seen.length ? el('div', { class: 'grid' }, seen.map(card)) : ''] : [el('div', { class: 'empty' }, el('h2', {}, 'Nothing watched yet'), el('p', {}, 'Choose a folder on the left, drop a video on this window, or double-click one in Windows. Films you start will wait for you here.' + (W.importedFrom ? ` ${W.importedFrom} settings were taken over from your mpv.conf.` : '')), openers)])); lazy(body)
  } else if (view.kind === 'discover') renderDiscover(); else if (view.kind === 'watched') renderWatched(); else {
    bar.replaceChildren(el('div', { id: 'crumbs' }, el('button', {}, 'Torrents')), btn('Add link or file', askLink, '', 'plus'), btn('Search torrents', () => searchTorrents(), 'main', 'search')); renderTor()
  }
}
function pic (i, badge) { const h = i.hist; return el('div', { class: 'pic' }, I(i.torrent && !i.thumb ? 'magnet' : i.dir && !i.one ? 'folder' : 'film'), i.thumb && el('img', { 'data-t': i.thumb, alt: '' }), badge && el('span', { class: 'badge' }, badge), h && h.pos > 30 && h.dur ? el('span', { class: 'bar' }, el('i', { style: `width:${h.pos / h.dur * 100}%` })) : null) }
const start = i => i.torrent && i.key ? quiet(call('replay', i)) : i.dir ? (i.one ? quiet(call('open', i.one)) : dir(i.path)) : quiet(call('open', i.path))
const meta = i => { const h = i.hist; const a = []; if (i.sub) a.push(i.sub); if (h && h.pos > 30) a.push(mins(left(h)) + ' left'); if (i.dir && !i.one) a.push(i.count >= 40 ? '40+ videos' : i.count + (i.count === 1 ? ' video' : ' videos')); if (i.tags && i.tags.length) a.push(i.tags.slice(0, 3).join(', ')); if (!a.length && i.size) a.push(size(i.size)); return a.join(', ') }
const badge = i => i.hist && i.hist.seen && !(i.hist.pos > 30) ? [I('check'), 'Watched'] : null
const card = i => el('button', { class: 'card' + (i.dir && !i.one ? ' stack' : ''), onclick: () => start(i), oncontextmenu: e => fileMenu(e, i), title: i.name }, pic(i, badge(i)), el('div', { class: 'cap' }, el('b', {}, i.title), el('span', {}, meta(i))))
const rowOf = i => el('button', { class: 'row', onclick: () => start(i), oncontextmenu: e => fileMenu(e, i), title: i.name }, pic(i), el('div', { style: 'min-width:0' }, el('b', {}, i.title), el('small', {}, meta(i))), el('small', {}, badge(i) ? 'Watched' : ''), el('small', { class: 'num' }, i.size ? size(i.size) : ''))
function fileMenu (e, i) {
  e.preventDefault(); const p = i.one || i.path
  menu(e.clientX, e.clientY, [['Play', () => start(i.one ? i : { ...i })], i.hist && i.hist.pos > 30 && !i.torrent && ['Play from the beginning', () => quiet(call('open', p, { start: 0 }))], i.one && ['Open folder', () => dir(i.path)], !i.torrent && (!i.dir || i.one) && [i.hist && i.hist.seen ? 'Mark as not watched' : 'Mark as watched', async () => { await call('markSeen', p, !(i.hist && i.hist.seen)); refresh() }], i.key && ['Remove from this list', async () => { W.recent = await call('forget', i.key); renderView() }], '-', !(i.torrent && i.key) && ['Show in Windows Explorer', () => quiet(call('reveal', p))], view.kind === 'dir' && ['Move to Recycle Bin', () => confirmDel(i)]])
}
function confirmDel (i) { modal(el('h2', {}, 'Move to the Recycle Bin?'), el('p', {}, i.name), el('div', { class: 'foot' }, btn('Cancel', closeModal), btn('Move to Recycle Bin', async () => { closeModal(); await call('deleteFile', i.path); refresh() }, 'main'))) }
const refresh = async () => { W.recent = await call('recent'); if (view.kind === 'dir') { const q = view.q; const r = await call('list', view.path); Object.assign(view, r, { q }) } if (!$('#home').hidden) renderView() }
const refreshPlaces = async () => { W.places = await call('places'); renderHome() }
const io = new IntersectionObserver(l => { for (const e of l) if (e.isIntersecting) { io.unobserve(e.target); load(e.target) } }, { rootMargin: '200px' }); const lazy = r => r.querySelectorAll('img[data-t]').forEach(i => io.observe(i))
async function load (img) { const n = await quiet(call('thumb', img.dataset.t)); if (!n) return; img.classList.toggle('pq', n.includes('.pq.')); img.onload = () => img.classList.add('in'); img.src = 'thumb://t/' + n }
// ---------- discover and watched ----------
const KINDS = [['film', 'Films'], ['series', 'Series'], ['anime', 'Anime']]; const disc = { kind: 'film', sort: 'tips', genre: '', q: '', items: null, page: 0, more: false, run: 0 }; let genres = null; const seenF = { kind: '' }
const facts = i => [i.years || i.year, i.length, (i.genres || []).slice(0, 3).join(', ')].filter(Boolean).join(', ')
// One poster. The tick and the cross are always there, so a page can be gone through quickly.
function poster (i, gone) {
  const c = el('div', { class: 'poster' + (i.state ? ' ' + i.state : '') }); const img = el('img', { alt: '', loading: 'lazy', src: i.poster, onload: () => img.classList.add('in'), onerror: () => img.remove() })
  const tick = el('button', { class: 'tick', title: i.state === 'seen' ? 'Seen. Press to take it off the list' : 'I have seen it', 'aria-label': 'I have seen ' + i.title, 'aria-pressed': String(i.state === 'seen'), onclick: async () => { const to = i.state === 'seen' ? '' : 'seen'; await setMark(i, to, c, gone) } }, I('check'))
  c.append(el('button', { class: 'pbtn', onclick: () => details(i, c, gone), title: i.title }, el('div', { class: 'ppic' }, I('film'), i.poster && img, i.rating ? el('span', { class: 'rate num' }, i.rating.toFixed(1)) : null), el('b', {}, i.title), el('small', {}, i.state === 'started' && i.episode ? `Up to season ${i.season || 1}, episode ${i.episode}` : i.why || [i.years || i.year, (i.genres || [])[0]].filter(Boolean).join(', '))), tick)
  if (gone) c.append(el('button', { class: 'nope', title: 'Not for me', 'aria-label': i.title + ' is not for me', onclick: () => setMark(i, 'no', c, gone) }, I('x'))); return c
}
async function setMark (i, state, c, gone) {
  const old = i.state || ''; const at = (disc.items || []).findIndex(x => x.id === i.id); i.state = state; c.classList.toggle('seen', state === 'seen'); await call('mark', i, state); const undo = async () => { i.state = old; await call('mark', i, old); if (gone && at >= 0 && !disc.items.some(x => x.id === i.id)) disc.items.splice(at, 0, i); renderView() }
  if (gone && state) { c.classList.add('leaving'); setTimeout(() => { c.remove(); if (disc.items) disc.items = disc.items.filter(x => x.id !== i.id); fillUp() }, 380) } else if (!gone) renderView()
  toastDo({ seen: `${i.title} is on your Watched list`, no: `${i.title} will not come back`, '': `${i.title} is off the list` }[state] || 'Changed', 'Undo', undo)
}
function toastDo (text, label, f) { toast(text); const t = $('#toasts').lastChild; if (t) { t.style.pointerEvents = 'auto'; t.append(el('button', { class: 'undo', onclick: () => { t.remove(); quiet(f()) } }, label)) } }
async function details (i, c, gone) {
  const box = el('div', { class: 'details' }); const draw = i => box.replaceChildren(el('div', { class: 'ppic' }, I('film'), i.poster && el('img', { alt: '', src: i.poster, class: 'in' })), el('div', {}, el('h2', {}, i.title), el('p', { class: 'dim' }, facts(i)), i.rating ? el('p', {}, el('b', { class: 'num' }, i.rating.toFixed(1)), ` of 10 on ${i.kind === 'anime' ? 'AniList' : 'IMDb'}`) : null, i.why && el('p', { class: 'why' }, i.why), el('p', { class: 'about' }, i.about || 'No description yet.'), (i.people || []).length ? el('p', { class: 'dim' }, (i.kind === 'anime' ? 'Made by ' : 'With ') + i.people.slice(0, 5).join(', ')) : null,
    el('div', { class: 'links' }, btn('Search torrents', () => searchTorrents(i, () => details(i, c, gone)), 'main', 'magnet'), btn('Copy name', async () => { await call('copyText', i.title); toast(`Copied: ${i.title}`) }, '', 'copy'), i.trailer && btn('Trailer', () => quiet(call('external', i.trailer)), '', 'play'), i.watch && i.watch.length ? i.watch.slice(0, 5).map(w => btn(w.name, () => quiet(call('external', w.url)), '', 'link')) : btn('Where to watch', async () => { const cc = await call('country'); quiet(call('external', `https://www.justwatch.com/${/^[a-z]{2}$/.test(cc) ? cc : 'us'}/${cc === 'ro' ? 'cauta' : 'search'}?q=${encodeURIComponent(i.title)}`)) }, '', 'link'), btn(i.kind === 'anime' ? 'AniList' : 'IMDb', () => quiet(call('external', i.link)), 'quiet', 'info'))))
  const act = s => { closeModal(); quiet(setMark(i, s, c, gone)) }; modal(box, el('div', { class: 'foot' }, btn('Close', closeModal), i.state !== 'no' && gone && btn('Not for me', () => act('no')), i.state === 'started' && btn('Take off the list', () => act('')), btn(i.state === 'seen' ? 'Take off the list' : 'I have seen it', () => act(i.state === 'seen' ? '' : 'seen'), 'main', i.state === 'seen' ? 'x' : 'check'))); $('#modal .box').classList.add('big'); draw(i)
  if (!i.about) { const f = await quiet(call('discoverFull', i)); if (f && box.isConnected) { Object.assign(i, f); draw(i) } }
}
async function loadDisc (next) {
  const run = next ? disc.run : ++disc.run; if (!next) { disc.items = null; disc.page = 0; disc.more = false; disc.err = ''; renderView() } else disc.page++
  try { const r = disc.q ? { items: await call('discoverSearch', disc.kind, disc.q), more: false } : await call('discover', { kind: disc.kind, sort: disc.sort, genre: disc.genre, page: disc.page }); if (run !== disc.run) return; const have = new Set((next ? disc.items : []).map(i => i.id)); disc.items = [...(next ? disc.items : []), ...r.items.filter(i => !have.has(i.id))]; disc.more = r.more; disc.seen = r.seen } catch (e) { if (run !== disc.run) return; disc.items ||= []; disc.more = false; disc.err = 'The film database could not be reached. Check the internet connection.' }
  disc.busy = false; if (view.kind === 'discover') renderView()
}
const fillUp = () => { if (view.kind !== 'discover' || disc.q) return; if (disc.more && disc.items.length < 12 && !disc.busy) { disc.busy = true; loadDisc(true) } }
async function renderDiscover () {
  const bar = $('#bar'); const body = $('#body'); if (!genres) { genres = {}; genres = await quiet(call('genres')) || {} } if (!disc.items && !disc.run) return loadDisc(); const y = view.y || 0
  const pick = o => { Object.assign(disc, o); view.y = 0; loadDisc() }; const find = el('input', { type: 'text', placeholder: 'Find a title', 'aria-label': 'Find a title', value: disc.q, onkeydown: e => { e.stopPropagation(); if (e.key === 'Enter') pick({ q: e.target.value.trim() }); if (e.key === 'Escape') pick({ q: '' }) } })
  bar.replaceChildren(el('div', { id: 'crumbs' }, el('button', { onclick: () => pick({ q: '' }) }, 'Discover')), el('div', { class: 'find' }, I('search'), find), el('select', { 'aria-label': 'Genre', onchange: e => pick({ genre: e.target.value, q: '' }) }, el('option', { value: '' }, 'All genres'), (genres[disc.kind] || []).map(g => el('option', { value: g, selected: disc.genre === g }, g))))
  const top = el('div', { class: 'dtop' }, seg(KINDS, disc.kind, k => pick({ kind: k, genre: (genres[k] || []).includes(disc.genre) ? disc.genre : '' })), disc.q ? el('p', { class: 'dim' }, `Results for "${disc.q}"`) : seg([['tips', 'For you'], ['popular', 'Popular'], ['top', 'Best rated'], ['new', 'New']], disc.sort, k => pick({ sort: k })))
  const l = disc.items; const hint = l && !disc.q && disc.sort === 'tips' ? el('p', { class: 'dim dhint' }, disc.seen ? `Chosen from the ${disc.seen} you have seen. Tick more, and the tips get better.` : 'Tick what you have already seen. It moves to your Watched list, and the tips here start to follow your taste.') : null
  body.replaceChildren(top, hint || '', !l ? el('p', { class: 'dim' }, 'Looking for something good') : disc.err ? el('div', { class: 'empty' }, el('h2', {}, 'Nothing to show'), el('p', {}, disc.err), btn('Try again', () => loadDisc(), 'main', 'refresh')) : l.length ? el('div', { class: 'posters' }, l.map(i => poster(i, !disc.q))) : el('div', { class: 'empty' }, el('h2', {}, 'Nothing found'), el('p', {}, disc.q ? 'Try the original or the English title.' : 'You have seen everything here. Try another genre.')), l && disc.more ? el('div', { style: 'text-align:center;margin:1.6rem' }, btn('Show more', e => { e.currentTarget.disabled = true; loadDisc(true) })) : ''); body.scrollTop = y; body.onscroll = () => { if (view.kind === 'discover') view.y = body.scrollTop }; if (l) setTimeout(fillUp, 0)
}
async function renderWatched () {
  const bar = $('#bar'); const body = $('#body'); const y = view.y || 0; const r = await quiet(call('watched')); if (!r || view.kind !== 'watched') return; const all = r.items.filter(i => !seenF.kind || i.kind === seenF.kind); const q = (view.q || '').toLowerCase(); const l = all.filter(i => !q || i.title.toLowerCase().includes(q)); const now = l.filter(i => i.state === 'started'); const done = l.filter(i => i.state === 'seen')
  const n = k => r.items.filter(i => i.state === 'seen' && (!k || i.kind === k)).length; const find = el('input', { type: 'text', placeholder: 'Find in this list', 'aria-label': 'Find in this list', value: view.q || '', oninput: debounce(e => { view.q = e.target.value; view.at = true; renderView() }, 200), onkeydown: e => e.stopPropagation() })
  bar.replaceChildren(el('div', { id: 'crumbs' }, el('button', {}, 'Watched')), el('div', { class: 'find' }, I('search'), find), btn('Add something', addSeen, 'main', 'plus')); if (view.at) { view.at = false; find.focus(); find.setSelectionRange(99, 99) }
  body.replaceChildren(el('div', { class: 'dtop' }, seg([['', `All ${n('')}`], ...KINDS.map(([k, t]) => [k, `${t} ${n(k)}`])], seenF.kind, k => { seenF.kind = k; renderView() })), now.length ? el('h2', {}, 'Watching now') : '', now.length ? el('div', { class: 'posters' }, now.map(i => poster(i))) : '', now.length && done.length ? el('h2', {}, 'Finished') : '', done.length ? el('div', { class: 'posters' }, done.map(i => poster(i))) : '',
    l.length ? '' : el('div', { class: 'empty' }, el('h2', {}, q ? 'Nothing in the list matches' : 'Nothing here yet'), el('p', {}, q ? '' : 'What you finish in Penumbra is added by itself. You can also add what you saw elsewhere, or tick titles in Discover.'), !q && btn('Add something', addSeen, 'main', 'plus'), !q && btn('Open Discover', () => go({ kind: 'discover' }))), r.no ? el('p', { class: 'dim', style: 'margin-top:1.6rem' }, `${r.no} ${r.no === 1 ? 'title is' : 'titles are'} hidden as "Not for me". `, el('button', { style: 'color:var(--flare)', onclick: async () => { await call('showAgain'); disc.items = null; disc.run = 0; renderView() } }, 'Show them again')) : ''); body.scrollTop = y; body.onscroll = () => { if (view.kind === 'watched') view.y = body.scrollTop }
}
// Adding what was seen elsewhere: type, tick, type the next one.
function addSeen () {
  let kind = seenF.kind || 'film'; const res = el('div', { class: 'posters small' }); let run = 0; const look = debounce(async () => { const q = inp.value.trim(); const my = ++run; if (q.length < 2) return res.replaceChildren(); const l = await quiet(call('discoverSearch', kind, q)); if (my === run) res.replaceChildren(...(l && l.length ? l.map(i => poster(i)) : [el('p', { class: 'dim' }, 'Nothing found. Try the original or the English title.')])) }, 350)
  const inp = el('input', { type: 'text', placeholder: 'Type a title', 'aria-label': 'Title', oninput: look, onkeydown: e => { e.stopPropagation(); if (e.key === 'Escape') closeModal() } })
  modal(el('h2', {}, 'What have you seen?'), seg(KINDS, kind, k => { kind = k; look(); inp.focus() }), el('div', { style: 'margin:.8rem 0' }, inp), res, el('div', { class: 'foot' }, btn('Done', closeModal, 'main'))); $('#modal .box').classList.add('big'); inp.focus()
}
// ---------- play on TV ----------
let tvList = []; let casting = null
function askTv () {
  const box = el('div', { id: 'tvs' }); const line = el('p', { class: 'dim' }, 'Looking for TVs on your home network'); const draw = () => { if (!$('#tvs')) return; box.replaceChildren(...tvList.map(t => el('button', { class: 'opt', onclick: () => { closeModal(); quiet(call('castStart', t.id)) } }, I('tv'), el('b', {}, t.name), el('small', {}, t.model)))) }
  const look = async () => { line.textContent = 'Looking for TVs on your home network'; await quiet(call('castFind')); if ($('#tvs')) line.textContent = tvList.length ? 'The TV plays the film itself, with its own HDR. Anime4K and the colour settings do not apply there.' : 'No TV answered. Turn the TV on and connect it to the same network as this computer. If Windows asks about the network, allow Penumbra on private networks.' }
  modal(el('h2', {}, 'Play on TV'), line, box, el('div', { class: 'foot' }, btn('Look again', look, 'quiet', 'refresh'), btn('Cancel', closeModal))); askTv.draw = draw; quiet(call('castKnown')).then(l => { if (l) { tvList = l; draw() } }); look()
}
function paintCast () {
  const c = $('#cast'); c.hidden = !casting; if (!casting) { c.replaceChildren(); return } const s = casting; const bad = s.status === 'error'
  if (c.dataset.k !== s.tv + s.title + bad + (s.volume == null) || !c.firstChild) {
    c.dataset.k = s.tv + s.title + bad + (s.volume == null); const at = el('input', { type: 'range', min: '0', max: '1000', step: '1', 'aria-label': 'Position in the film', oninput: () => { at.drag = true; c.querySelector('.now').textContent = hms(at.value / 1000 * casting.dur) }, onchange: () => { at.drag = false; quiet(call('castSeek', at.value / 1000 * casting.dur)) } }); const jump = d => quiet(call('castSeek', clamp(casting.pos + d, 0, casting.dur || 1e6)))
    c.replaceChildren(el('div', { class: 'cbox' }, I('tv'), el('h2', {}, s.title), el('p', { class: 'where dim' }), el('p', { class: 'err note', hidden: true }), !bad && el('div', { class: 'crow' }, el('span', { class: 'now num' }), at, el('span', { class: 'end num dim' })),
      el('div', { class: 'crow mid' }, !bad && ib('back10', 'Back 30 seconds', () => jump(-30)), !bad && el('button', { class: 'ib big cpp', 'aria-label': 'Play or pause', onclick: () => quiet(call('castPause', casting.status === 'playing')) }), !bad && ib('fwd10', 'Forward 30 seconds', () => jump(30)), !bad && s.volume != null && [ib('minus', 'TV volume down', () => quiet(call('castVolume', casting.volume - 2))), el('span', { class: 'cvol num' }), ib('plus', 'TV volume up', () => quiet(call('castVolume', casting.volume + 2)))], btn(bad ? 'Close' : 'Stop and continue here', () => quiet(call('castStop')), bad ? 'main' : ''))))
  }
  c.querySelector('.where').textContent = bad ? s.tv : ({ starting: 'Starting on ', playing: 'Playing on ', paused: 'Paused on ' }[s.status] || 'On ') + s.tv; const e = c.querySelector('.err'); const t = s.error || s.note; e.hidden = !t; e.textContent = t || ''; if (bad) return
  const r = c.querySelector('input'); if (!r.drag) { r.value = s.dur ? s.pos / s.dur * 1000 : 0; c.querySelector('.now').textContent = hms(s.pos) } c.querySelector('.end').textContent = s.dur ? '−' + hms(s.dur - s.pos) : ''; c.querySelector('.cpp').replaceChildren(I(s.status === 'playing' ? 'pause' : 'play')); const v = c.querySelector('.cvol'); if (v) v.textContent = 'Volume ' + s.volume
}

// ---------- updates ----------
let upd = { status: 'none' }
const updText = () => upd.status === 'downloading' ? `Downloading ${upd.size ? Math.min(99, Math.floor((upd.got || 0) / upd.size * 100)) : 0}%` : upd.status === 'installing' ? 'Installing' : 'Update to ' + upd.version
function updButton () { const b = btn(updText(), askUpdate, 'main upd', 'down'); b.hidden = upd.status === 'none'; return b }
function paintUpdate () { document.querySelectorAll('.upd').forEach(b => b.replaceWith(updButton())); if (askUpdate.draw && !$('#modal').hidden) askUpdate.draw() }
function askUpdate () {
  const busy = () => upd.status !== 'available'; const draw = () => { const d = $('#modal .updbox'); if (!d) { askUpdate.draw = null; return } if (d.dataset.s === upd.status + upd.error && busy()) { d.querySelector('.bar i').style.width = (upd.size ? (upd.got || 0) / upd.size * 100 : 0) + '%'; d.querySelector('p').textContent = updText(); return } d.dataset.s = upd.status + upd.error; d.replaceChildren(...body()) }
  const body = () => busy() ? [el('p', {}, updText()), el('div', { class: 'bar' }, el('i', { style: `width:${upd.size ? (upd.got || 0) / upd.size * 100 : 0}%` })), el('p', { class: 'dim' }, 'When the download is done, a small window shows the update. Penumbra opens again by itself. Your settings and history stay.'), el('div', { class: 'foot' }, btn('Hide', closeModal))]
    : [upd.error && el('p', { class: 'note bad' }, upd.error), upd.notes?.length ? el('ul', { class: 'notes' }, upd.notes.map(n => el('li', {}, n))) : el('p', {}, 'A new version is ready.'), el('p', { class: 'dim' }, `${size(upd.size || 0)} to download. Penumbra restarts when it is done.`), el('div', { class: 'foot' }, btn('Later', closeModal), btn('Update now', () => quiet(call('updateInstall')), 'main'))].filter(Boolean)
  modal(el('h2', {}, 'Penumbra ' + (upd.version || '')), el('div', { class: 'updbox', 'data-s': upd.status + upd.error }, ...body())); askUpdate.draw = draw
}
function askLink () {
  const go = () => { const v = i.value.trim(); if (!v) return; closeModal(); /^magnet:|\.torrent($|\?)/i.test(v) ? addTorrent(v) : quiet(call('openUrl', v)) }
  const i = el('input', { type: 'text', placeholder: 'magnet:?xt=…  or  https://…', 'aria-label': 'Link', onkeydown: e => { e.stopPropagation(); if (e.key === 'Enter') go(); if (e.key === 'Escape') closeModal() } })
  modal(el('h2', {}, 'Open a link or torrent'), el('p', {}, 'Paste a magnet link, a .torrent address or a direct video link. Torrents start playing while they download. You can also drop a .torrent file on the window.'), i, el('div', { class: 'foot' }, btn('Cancel', closeModal), btn('Open', go, 'main'))); quiet(call('torrentWarm')); quiet(call('clipboard')).then(t => { if (/^magnet:\?|^https?:\/\/\S+$/i.test((t || '').trim())) { i.value = t.trim(); i.select() } })
}
let tpend = null
async function addTorrent (src, pick, layout) {
  tpend = src; const line = el('p', {}, 'Looking for people who share it'); modal(el('h2', {}, 'Opening torrent'), line, el('div', { class: 'spin', style: 'margin:1rem auto' }), el('div', { class: 'foot' }, btn('Cancel', closeModal))); addTorrent.line = line
  let i; try { i = await call('torrentAdd', src, layout) } catch { if (tpend === src) closeModal(); return } if (tpend !== src) return
  const v = i.files.filter(f => f.video); if (!pick && v.length === 1) { closeModal(); return playTor(i, v[0]) }
  if (!v.length) { modal(el('h2', {}, i.name), el('p', {}, 'There is no video in this torrent.'), el('div', { class: 'foot' }, btn('Close', async () => { closeModal(); await call('torrentRemove', i.hash, true) }, 'main'))); return }
  v.sort((a, b) => coll.compare(a.path, b.path))
  const { preferred, play } = pick ? Episodes.files(v, pick) : { preferred: v }
  if (play) { closeModal(); return playTor(i, play) }
  const choice = pick && Episodes.code(pick.season, pick.episode)
  const show = files => {
    const hint = !pick ? files.length + ' videos.' : !preferred.length ? 'Could not verify ' + choice + '. Check the filenames.' :
      files === v ? 'Choose a video for ' + choice + '.' : 'Likely matches for ' + choice + '.'
    modal(el('h2', {}, i.name), el('p', {}, hint + ' Only the video you choose is downloaded.'),
      el('div', { class: 'releases' }, files.map(f => el('button', { class: 'opt', onclick: () => { closeModal(); playTor(i, f) } },
        I('play'), el('b', {}, pick ? f.path : f.name), el('small', {}, size(f.length))))),
      el('div', { class: 'foot' }, files.length < v.length && btn('Show all videos', () => show(v)), btn('Cancel', closeModal)))
  }
  show(preferred.length ? preferred : v)
}
const playTor = (i, f) => quiet(call('torrentPlay', i.hash, f.i, null, i.src))
function renderTor () {
  if (view.kind !== 'torrents' || !$('#body')) return
  $('#body').replaceChildren(...(tors.length ? tors.map(t => el('div', { class: 'tor' }, el('div', {}, el('b', {}, t.file || t.name), el('div', { class: 'dim num' }, t.done ? `Complete, ${size(t.length)}` + (t.up > 1000 ? `, sharing at ${speed(t.up)}` : '') : `${(t.progress * 100).toFixed(1)}% of ${size(t.length)}, ${speed(t.down)}, ${t.peers} ${t.peers === 1 ? 'person' : 'people'} connected` + (t.eta ? `, ${mins(Math.max(1, Math.round(t.eta / 60)))} to go` : ''))), el('div', { class: 'acts' }, t.i != null ? ib('play', 'Play', () => quiet(call('torrentPlay', t.hash, t.i))) : null, ib('folderopen', 'Open download folder', () => quiet(call('openPath', t.folder || W.torDir))), ib('trash', 'Remove', () => modal(el('h2', {}, 'Remove this torrent?'), el('p', {}, t.name), el('div', { class: 'foot' }, btn('Cancel', closeModal), btn('Remove and delete files', () => { closeModal(); quiet(call('torrentRemove', t.hash, true)) }), btn('Remove, keep files', () => { closeModal(); quiet(call('torrentRemove', t.hash, false)) }, 'main'))))), el('div', { class: 'prog' }, el('i', { style: `width:${t.progress * 100}%` })))) : [el('div', { class: 'empty' }, el('h2', {}, 'No torrents open'), el('p', {}, `Search for a title or add a magnet link or a .torrent file and it plays within seconds, while the rest downloads. Files are saved in ${W.torDir}.`), btn('Add link or file', askLink, 'main', 'plus'))]))
}

// ---------- player ----------
let drag = null; let hoverT = null; let idleT; let lastMove = 0
function buildPlayer () {
  const sk = (n, i) => { const b = ib(i, `${n < 0 ? 'Back' : 'Forward'} 10 seconds`, () => seek(n), 'sk'); b.append(el('em', {}, '10')); return b }
  $('#player').replaceChildren(
    el('div', { id: 'top' }, ib('left', 'Back to files (Backspace)', showHome), el('div', { id: 'title' }, el('b', { class: 'wide' }), el('span')), el('div', { id: 'quick' }, el('button', { id: 'hdr', class: 'q', role: 'switch', title: 'HDR on or off (Ctrl+H)', onclick: toggleHdr }, el('span', { class: 't' }, 'HDR'), el('span', { class: 't2 dim' }), el('span', { class: 'sw gold' })), el('button', { id: 'anime', class: 'q', role: 'switch', title: 'Sharpen anime with Anime4K (Ctrl+1)', onclick: toggleAnime }, el('span', { class: 't' }, 'Anime4K'), el('span', { class: 't2 dim' }), el('span', { class: 'sw' }))), ib('mini', 'Small window that stays on top (M)', () => quiet(call('mini')))),
    el('div', { id: 'center' }), el('div', { id: 'nextup', hidden: true }),
    el('div', { id: 'ctl' },
      el('div', { id: 'seek', role: 'slider', tabindex: '-1', 'aria-label': 'Position in the film' }, el('div', { class: 'track' }, el('canvas', { width: 400, height: 1 }), el('div', { class: 'buf' }), el('div', { class: 'ab', hidden: true }), el('div', { class: 'fill' }), el('div', { class: 'chs' })), el('div', { class: 'flare' }), el('div', { id: 'tip', hidden: true })),
      el('div', { id: 'btns' }, el('button', { id: 'pp', class: 'ib big', 'aria-label': 'Play or pause', title: 'Play or pause (Space)', onclick: () => mpv('cycle', 'pause') }), ib('prev', 'Previous video (Page Up)', () => quiet(call('step', -1)), 'opt2'), ib('next', 'Next video (Page Down)', () => quiet(call('step', 1)), 'opt2'), sk(-10, 'back10'), sk(10, 'fwd10'),
        el('div', { id: 'vol' }, el('button', { id: 'mute', class: 'ib', title: 'Mute (M is the small window, use Ctrl+M or click)', 'aria-label': 'Mute', onclick: () => mpv('cycle', 'mute') }), el('input', { type: 'range', min: '0', max: '100', step: '1', 'aria-label': 'Volume', oninput: e => { prop('mute', false); prop('volume', +e.target.value) }, onkeydown: e => e.stopPropagation() })),
        el('div', { id: 'time', class: 'num' }), el('span', { class: 'sp' }), el('button', { id: 'spd', class: 'tx opt2', title: 'Playback speed', onclick: e => speedMenu(e) }), el('button', { id: 'chb', class: 'tx opt2', hidden: true, onclick: e => chapterMenu(e) }, 'Chapters'),
        [['subs', 'subs', 'Subtitles (S)'], ['audio', 'audio', 'Sound (A)'], ['picture', 'picture', 'Picture, HDR and sharpening (P)'], ['queue', 'queue', 'Videos in this folder (L)'], ['tools', 'more', 'More tools (T)']].map(([t, i, n]) => { const b = ib(i, n, () => panel(t)); b.dataset.tab = t; return b }), ib('cast', 'Play on TV', askTv), ib('full', 'Full screen (F or double-click)', () => quiet(call('fullscreen')), 'fs'))))
  const sk2 = $('#seek'); const at = e => { const r = sk2.getBoundingClientRect(); return clamp((e.clientX - r.left) / r.width, 0, 1) }
  sk2.addEventListener('pointerdown', e => { if (e.button || !P.duration) return; sk2.setPointerCapture(e.pointerId); drag = at(e); sk2.classList.add('drag'); tip(e); paintTime(); mpv('seek', drag * P.duration, 'absolute+keyframes') })
  sk2.addEventListener('pointermove', e => { tip(e); if (drag == null) return; drag = at(e); paintTime(); dragSeek(drag * P.duration) })
  const up = e => { if (drag == null) return; const t = drag * P.duration; P['time-pos'] = t; drag = null; sk2.classList.remove('drag'); mpv('seek', t, 'absolute+exact') }; sk2.addEventListener('pointerup', up); sk2.addEventListener('pointercancel', up)
  sk2.addEventListener('pointerleave', () => { $('#tip').hidden = true; hoverT = null })
  function tip (e) { if (!P.duration) return; const p = at(e); const t = p * P.duration; const tp = $('#tip'); tp.hidden = false; const r = sk2.getBoundingClientRect(); const half = playing?.kind === 'file' ? 8.6 * rem() : 40; tp.style.left = clamp(e.clientX - r.left, Math.min(half, r.width / 2), Math.max(r.width - half, r.width / 2)) + 'px'; const ch = chapterAt(t); let img = tp.querySelector('img'); if (!tp.firstChild) tp.append(el('img', { alt: '', hidden: true }), el('div', { class: 'num' })); img = tp.querySelector('img'); tp.querySelector('div').textContent = hms(t) + (ch ? '  ' + ch : ''); hoverT = t; thumbAt(t) }
}
const rem = () => parseFloat(getComputedStyle(document.documentElement).fontSize)
const dragSeek = (() => { let t = 0; let w; return v => { clearTimeout(w); const n = Date.now(); if (n - t > 160) { t = n; mpv('seek', v, 'absolute+keyframes') } else w = setTimeout(() => mpv('seek', v, 'absolute+keyframes'), 160) } })()
const thumbAt = (() => { let w; return t => { clearTimeout(w); if (playing?.kind !== 'file') return; w = setTimeout(async () => { const r = await quiet(call('seekThumb', t)); const i = $('#tip img'); if (r && i && hoverT != null) { i.src = r.src; i.classList.toggle('pq', !!r.pq); i.hidden = false } }, 45) } })()
const chapterAt = t => { const l = (P['chapter-list'] || []).filter(c => c.time <= t + 0.05); const c = l.at(-1); return c && c.title && !/^chapter \d+$/i.test(c.title) ? c.title : '' }
const seek = (s, exact = 'exact') => { mpv('seek', s, 'relative+' + exact); osd((s > 0 ? 'Forward ' : 'Back ') + Math.abs(s) + ' s') }
let remain = true
function paintTime () {
  const s = $('#seek'); if (!s) return; const d = P.duration || 0; const t = drag != null ? drag * d : P['time-pos'] || 0; const p = d ? clamp(t / d, 0, 1) * 100 : 0
  s.querySelector('.fill').style.width = p + '%'; s.querySelector('.flare').style.left = p + '%'; s.setAttribute('aria-valuetext', hms(t))
  const c = P['demuxer-cache-time']; s.querySelector('.buf').style.width = d && c && playing?.kind !== 'torrent' ? clamp(c / d, 0, 1) * 100 + '%' : '0'
  const T = $('#time'); if (!T.firstChild) T.append(el('b', { style: 'font-weight:560' }), el('button', { class: 'dim', title: 'Switch between total and remaining time', onclick: () => { remain = !remain; paintTime() } })); T.firstChild.textContent = hms(t); T.lastChild.textContent = d ? (remain ? '−' + hms((d - t) / (P.speed || 1)) : '/ ' + hms(d)) : ''
  paintSkip(t, d)
}
// The Skip button: at the start of an opening or ending, and again whenever the buttons are showing.
let marks = []; let undo = null
// It has its own layer, so it can show while the other buttons are hidden, also in full screen.
let quietly = false
function skipButton (text, f) { const sk = $('#skip'); if (!text) { if (!sk.hidden) { sk.hidden = true; parkSoon() } return } if (sk.textContent !== text) sk.textContent = text; sk.onclick = f; if (sk.hidden) { sk.hidden = false; if (full && B.classList.contains('idle')) { quietly = true; quiet(call('unpark')).then(() => setTimeout(() => { quietly = false }, 300)) } } }
function paintSkip (t, d) {
  if (!inPlayer() || playing.loading) return skipButton();  if (undo && (Date.now() > undo.till || t < undo.a - 3)) undo = null; const u = undo
  if (u && !tab) return skipButton('Watch the ' + u.kind, () => { undo = null; mpv('seek', u.a, 'absolute+exact') })
  const i = marks.findIndex(m => t >= m.a - 0.1 && t < m.b - 3); const m = marks[i]; const last = m && d - m.b < 1
  if (m && !tab && (!last || S.general.autoNext) && (t - m.a < 15 || !B.classList.contains('idle'))) skipButton('Skip ' + m.kind, () => quiet(call('skipMark', i))); else skipButton()
}
function paint () {
  if (!$('#pp')) return
  const pp = $('#pp'); const ic = P.pause ? 'play' : 'pause'; if (pp.dataset.i !== ic) { pp.dataset.i = ic; pp.innerHTML = ico(ic) }
  const v = Math.round(P.volume ?? 100); const mi = P.mute || !v ? 'mute' : v < 45 ? 'vollow' : 'vol'; const mu = $('#mute'); if (mu.dataset.i !== mi) { mu.dataset.i = mi; mu.innerHTML = ico(mi); mu.title = 'Mute (Ctrl+M)' } const r = $('#vol input'); if (document.activeElement !== r || !r.matches(':active')) r.value = Math.min(100, v); r.style.setProperty('--p', Math.min(100, P.mute ? 0 : v) + '%')
  $('#spd').textContent = (P.speed || 1) === 1 ? 'Speed' : +(P.speed).toFixed(2) + '×'; $('#spd').classList.toggle('on', (P.speed || 1) !== 1)
  const cl = P['chapter-list'] || []; $('#chb').hidden = cl.length < 2
  const sub = (P['track-list'] || []).some(t => t.type === 'sub' && t.selected); $('[data-tab=subs]').classList.toggle('on', sub); $('[data-tab=picture]').classList.toggle('on', S.picture.enhance !== 'off' || S.picture.sharpness > 0)
  const f = $('.fs'); if (f.dataset.i !== String(full)) { f.dataset.i = full; f.innerHTML = ico(full ? 'unfull' : 'full') }
  const c = $('#center'); const busy = playing && !playing.error && (playing.loading || P['paused-for-cache']); const t = playing?.kind === 'torrent' ? tors.find(x => x.i != null) : null
  if (playing?.error) { if (c.dataset.s !== 'e' + playing.error) { c.dataset.s = 'e' + playing.error; c.replaceChildren(el('div', { class: 'busy', style: 'pointer-events:auto;max-width:34rem;text-align:center' }, el('b', { class: 'wide' }, 'This file did not play'), el('span', {}, playing.error), btn('Back to files', showHome, 'main'))) } } else if (busy) { if (c.dataset.s !== 'b') { c.dataset.s = 'b'; c.replaceChildren(el('div', { class: 'busy' }, el('div', { class: 'spin' }), el('div', { class: 'num' }))) } c.querySelector('.num').textContent = playing.kind === 'file' ? 'Opening' : `${P['paused-for-cache'] ? 'Buffering' + (P['cache-buffering-state'] ? ' ' + P['cache-buffering-state'] + '%' : '') : 'Starting'}${t ? `, ${speed(t.down)} from ${t.peers} ${t.peers === 1 ? 'person' : 'people'}` : ''}` } else if (c.dataset.s) { c.dataset.s = ''; c.replaceChildren() }
  const n = $('#now'); if (n) { n.hidden = !playing; if (playing) n.replaceChildren(I(P.pause ? 'play' : 'pause'), el('span', {}, 'Back to ', el('b', {}, playing.title)), el('span', { class: 'dim num' }, hms(P['time-pos']) + ' / ' + hms(P.duration))) }
  paintHdr(); paintTime()
}
function paintTitle () { if (!playing) return; $('#title b').textContent = playing.title; $('#title span').textContent = [playing.sub, ...(playing.tags || [])].filter(Boolean).join(', ') }
function paintChapters () { const d = P.duration; const b = $('#seek .chs'); if (!b) return; b.replaceChildren(...(d ? (P['chapter-list'] || []).filter(c => c.time > 1).map(c => el('div', { class: 'ch', style: `left:${c.time / d * 100}%` })) : [])) }
function paintAB () { const e = $('#seek .ab'); const a = P['ab-loop-a']; const b = P['ab-loop-b']; const d = P.duration; const A = typeof a === 'number'; e.hidden = !A || !d; if (A && d) { const z = typeof b === 'number' ? b : a + d * 0.002; e.style.left = Math.min(a, z) / d * 100 + '%'; e.style.width = Math.abs(z - a) / d * 100 + '%' } }
function paintMap (t) { const c = $('#seek canvas'); if (!c) return; const g = c.getContext('2d'); g.clearRect(0, 0, 400, 1); if (playing?.kind === 'torrent' && t) t.map.forEach((v, i) => { if (v) { g.fillStyle = `rgba(255,255,255,${0.12 + v * 0.22})`; g.fillRect(i * 2, 0, 2, 1) } }) }
function showPlayer () { $('#home').hidden = true; $('#player').hidden = false; paint(); wake() }
function showHome () { panel(null); if (full) quiet(call('fullscreen', false)); mpv('set', 'pause', 'yes'); $('#player').hidden = true; $('#home').hidden = false; refresh(); quiet(call('places')).then(p => { if (p) W.places = p }); if (!$('#rail')) renderHome(); paint(); wake() }
const inPlayer = () => $('#home').hidden && !!playing

// ---------- idle ----------
const canIdle = () => inPlayer() && !P.pause && !tab && $('#menu').hidden && $('#modal').hidden && $('#settings').hidden && drag == null && !playing?.loading && !playing?.error && !P['paused-for-cache'] && $('#nextup').hidden
function wake () { B.classList.remove('idle'); $('#player').classList.remove('idle'); lift(true); clearTimeout(idleT); idleT = setTimeout(sleep, 3000) }
// The mouse pointer goes after 3 seconds without moving, wherever it rests, also while paused; menus and settings keep it.
let pointT; function pointer () { B.classList.remove('nopointer'); clearTimeout(pointT); pointT = setTimeout(() => { if (inPlayer() && !tab && drag == null && $('#menu').hidden && $('#modal').hidden && $('#settings').hidden) B.classList.add('nopointer'); else pointer() }, 3000) }
function sleep () { if (!canIdle()) { if (inPlayer()) idleT = setTimeout(sleep, 1000); return } B.classList.add('idle'); $('#player').classList.add('idle'); lift(false); parkSoon() }
// Move subtitles above the buttons while the buttons are showing.
let lifted = null; function lift (on) { if (!S || !inPlayer()) return; const want = on && S.subs.pos > 86 ? Math.round(100 - ($('#btns').getBoundingClientRect().height + $('#seek').getBoundingClientRect().height + 26) / innerHeight * 100) : S.subs.pos; if (want !== lifted) { lifted = want; prop('sub-pos', want) } }
const parkSoon = () => { clearTimeout(parkSoon.t); parkSoon.t = setTimeout(() => { if (B.classList.contains('idle') && full && !$('#toasts').children.length && $('#skip').hidden) api.send('park'); else if (B.classList.contains('idle') && full) parkSoon() }, 450) }

// ---------- menus ----------
function menu (x, y, items) { const m = $('#menu'); m.replaceChildren(...items.filter(Boolean).map(i => i === '-' ? el('hr') : el('button', { onclick: () => { closeMenu(); i[1]() } }, el('span', {}, i[0]), i[2] && el('kbd', {}, i[2])))); m.hidden = false; const r = m.getBoundingClientRect(); m.style.left = clamp(x, 6, innerWidth - r.width - 6) + 'px'; m.style.top = clamp(y, 6, innerHeight - r.height - 6) + 'px'; wake() }
const closeMenu = () => { $('#menu').hidden = true }
const under = e => { const r = e.currentTarget.getBoundingClientRect(); return [r.left, r.top - 8] }
function speedMenu (e) { const [x, y] = under(e); menu(x, y - 340, [0.5, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 3].map(v => [v + '×', () => { prop('speed', v) }, (P.speed || 1) === v ? 'now' : ''])) }
function chapterMenu (e) { const [x, y] = under(e); menu(x, y - 420, (P['chapter-list'] || []).map((c, i) => [c.title || 'Chapter ' + (i + 1), () => prop('chapter', i), hms(c.time)])) }
function ctxMenu (e) { menu(e.clientX, e.clientY, [[P.pause ? 'Play' : 'Pause', () => mpv('cycle', 'pause'), 'Space'], [full ? 'Leave full screen' : 'Full screen', () => quiet(call('fullscreen')), 'F'], ['HDR ' + (S.picture.hdr ? 'off' : 'on'), toggleHdr, 'Ctrl+H'], '-', ['Picture and HDR', () => panel('picture'), 'P'], ['Subtitles', () => panel('subs'), 'S'], ['Sound', () => panel('audio'), 'A'], ['Videos in this folder', () => panel('queue'), 'L'], ['Tools and information', () => panel('tools'), 'T'], '-', ['Take a picture of this frame', () => quiet(call('screenshot')), 'Ctrl+S'], ['Open file', () => quiet(call('pickFiles')), 'Ctrl+O'], playing?.kind !== 'url' && ['Show in Windows Explorer', () => quiet(call('reveal', playing.disk || playing.path))], ['Settings', () => openSettings(), 'Ctrl+,'], ['Stop', () => quiet(call('stop'))]]) }

// ---------- side panel ----------
const TABS = { picture: 'Picture', subs: 'Subtitles', audio: 'Sound', queue: 'Videos', tools: 'Tools' }
function panel (t) { if (t === tab) t = null; tab = t; const p = $('#panel'); p.hidden = !t; B.classList.toggle('haspanel', !!t); if (t) { p.replaceChildren(el('div', { id: 'ptabs' }, Object.entries(TABS).map(([k, n]) => el('button', { class: 't' + (k === t ? ' on' : ''), onclick: () => { if (k !== tab) panel(k) } }, n)), el('span', { style: 'flex:1' }), ib('x', 'Close (Esc)', () => panel(null))), el('div', { id: 'pbody' })); renderPanel(); if (t === 'subs') loadLines() } wake() }
function renderPanel (only) { if (!tab || (only && !only.includes(tab))) return; const b = $('#pbody'); if (!b) return; const y = b.scrollTop; watchers.clear(); b.replaceChildren(...[PANELS[tab]()].flat(9).filter(Boolean)); b.scrollTop = y }
const pct = v => Math.round(v * 100) + '%'; const sgn = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v)
// Each boost belongs to one kind of film, so the panel says which one the current film uses.
const sdrMode = () => S.picture.rtxHdr ? 'rtx' : S.picture.sdrBoost ? 'boost' : 'off'
function setSdrMode (m) { const v = { sdrBoost: m !== 'off', rtxHdr: m === 'rtx' }; Object.assign(S.picture, v); quiet(call('setMany', 'picture', v)); boostChanged(false, { off: 'Boost off', boost: 'Boost on', rtx: 'RTX HDR on' }[m]) }
function hdrBoostSwitch () { const s = el('button', { class: 'sw', role: 'switch', 'aria-checked': String(S.picture.boostHdrToo), 'aria-label': 'Boost HDR films', onclick: () => { setp('picture.boostHdrToo', !S.picture.boostHdrToo); boostChanged(true, S.picture.boostHdrToo ? 'HDR boost on' : 'HDR boost off') } }); return s }
function boostChanged (forHdr, text) { if (playing && S.picture.hdr && HDRSRC() === forHdr) osd(text); paintHdr(); redrawHdr() }
const redrawHdr = () => setTimeout(() => { renderPanel(['picture']); if (!$('#settings').hidden) { const y = $('#sbody').scrollTop; openSettings.draw('screen'); $('#sbody').scrollTop = y } }, 0)
function boostRow (label, forHdr, control, hint) {
  const live = !!P['video-params']?.gamma; const used = S.picture.hdr && display.on !== false && (!live || HDRSRC() === forHdr); const wide = control.classList.contains('seg')
  return el('div', { class: 'f boost' + (wide ? ' col' : '') + (used ? '' : ' idle') }, el('div', { class: 'l' }, label, live && S.picture.hdr && display.on !== false && el('span', { class: 'tag' + (used ? ' on' : '') }, used ? 'this film' : 'not this film')), control, el('p', {}, hint))
}
const hdrMain = f => { f.querySelector('.sw').addEventListener('click', () => { paintHdr(); redrawHdr() }); return f }
function hdrControls () {
  const p = S.picture; const off = display.on === false && display.supported
  return [
    hdrMain(toggle('picture.hdr', 'HDR', HDRSRC() ? 'This film is HDR. Off shows it as a normal SDR picture.' : 'Off shows everything as a normal SDR picture.', true)),
    off && el('div', { class: 'note' }, 'HDR is switched off in Windows for this screen. ', el('button', { style: 'color:var(--flare);text-decoration:underline', onclick: () => quiet(call('windowsHdr', true)) }, 'Turn it on')),
    display.on && display.bits === 8 && el('p', { class: 'dim', style: 'font-size:.9rem;padding:.2rem 0' }, `Windows sends this screen 8-bit colour at ${display.hz} Hz. A slightly lower refresh rate often allows 10-bit, which makes HDR gradients smoother.`),
    !p.hdr && el('p', { class: 'dim', style: 'font-size:.9rem;padding:.2rem 0' }, 'The boosts below are paused while HDR is off.'),
    boostRow('Normal films in HDR', false, seg([['off', 'Off'], ['boost', 'Boost'], ['rtx', 'RTX HDR']], sdrMode(), setSdrMode), { off: 'Normal films keep their usual brightness.', boost: 'Stretches bright areas up to the peak of your screen, like inverse tone mapping in your mpv.', rtx: picinfo.noRtx ? 'RTX HDR did not start for this film, so the Boost is used instead.' : 'The NVIDIA driver does the boost with AI, in place of the normal one.' }[sdrMode()]),
    boostRow('Boost HDR films', true, hdrBoostSwitch(), p.boostHdrToo ? 'Dark scenes and highlights are shown brighter than they were made.' : 'HDR films are shown at the brightness they were made for.'),
    sslider('picture.peak', 'Screen peak brightness', 200, 2000, 10, { fmt: v => v + ' nits', hint: display.max ? `Windows reports ${display.max} nits for this screen. Use 1000 for HDR Peak 1000 mode, about 450 for True Black 400.` : 'Use 1000 for HDR Peak 1000 mode, about 450 for True Black 400.' }),
    sslider('picture.contrastRecovery', 'Highlight and shadow detail', 0, 1, 0.05, { fmt: pct, def: 0.3 })
  ]
}
const PANELS = {
  picture () {
    const p = S.picture; const vp = P['video-params'] || {}; const o = [innerWidth * devicePixelRatio, innerHeight * devicePixelRatio]; const big = vp.w && vp.w >= o[0] * 0.8; const upOnly = p.enhance !== 'off' && big
    const cmp = el('button', { title: 'Hold to see the film without your changes' }, 'Hold to compare'); const hold = on => quiet(call('compare', on)); cmp.onpointerdown = () => hold(true); cmp.onpointerup = cmp.onpointerleave = cmp.onpointercancel = () => hold(false)
    return [
      sec('HDR', hdrControls().filter(Boolean)),
      sec(['Look', cmp], el('div', { class: 'chips', style: 'margin:.2rem 0 .5rem' }, Object.values(LOOKS).map(([n, v]) => el('button', { class: 'chip' + (lookOn(v) ? ' on' : ''), onclick: () => setLook(v) }, n)), S.picture.saved && el('button', { class: 'chip' + (lookOn(S.picture.saved) ? ' on' : ''), onclick: () => setLook(S.picture.saved) }, 'Saved'), el('button', { class: 'chip', title: 'Remember the current sliders', onclick: () => { const v = {}; for (const k in LOOKS.mine[1]) v[k] = p[k]; S.picture.saved = v; quiet(call('set', 'picture.saved', v)); renderPanel(); toast('Look saved') } }, I('star'), 'Save this look')),
        S.anime.auto && playing && el('p', { class: 'dim', style: 'font-size:.9rem;margin:0 0 .3rem' }, animeLook() ? 'Anime has its own look, and this is it. Films and other series keep theirs.' : 'This look is for films and series. Anime has its own.'), sslider('picture.vibrance', 'Vibrancy', 0, 2, 0.05, { fmt: pct, def: 0.5, hint: 'Lifts dull colours and leaves strong ones alone.' }), sslider('picture.saturation', 'Saturation', -100, 100, 1, { fmt: sgn, def: 0, mid: true }), sslider('picture.contrast', 'Contrast', -50, 50, 1, { fmt: sgn, def: 0, mid: true }), sslider('picture.brightness', 'Brightness', -50, 50, 1, { fmt: sgn, def: 0, mid: true }), sslider('picture.gamma', 'Midtones', -50, 50, 1, { fmt: sgn, def: 0, mid: true }), sslider('picture.blackLevel', 'Deeper blacks', 0, 0.06, 0.002, { fmt: v => v ? Math.round(v / 0.06 * 100) + '%' : 'Off', def: 0 })),
      sec('Sharpening and AI', sslider('picture.sharpness', 'Sharpness', 0, 2, 0.05, { fmt: v => v ? pct(v) : 'Off', def: 0, hint: 'Works on every video, 4K included.' }),
        el('div', { class: 'f col' }, el('div', { class: 'l' }, 'AI enhancement')), ENH.map(([k, n, d]) => el('button', { class: 'opt' + (p.enhance === k ? ' on' : ''), onclick: () => { if (k !== 'off' && k !== 'rtx') toast('Getting it ready. The first time can take a few seconds.'); enh(k) } }, I('check'), el('span', {}, el('b', {}, n), el('small', {}, d)))),
        upOnly && el('div', { class: 'note' }, `This film (${vp.w}×${vp.h}) already has as many pixels as your screen, so AI upscalers have little or nothing to add. Use the Sharpness slider for it.`),
        toggle('picture.denoise', 'Remove noise and grain', 'Heavy on the graphics card with 4K.'), toggle('picture.deband', 'Smooth out colour banding', 'Helps skies and gradients in compressed video.')),
      sec('Frame', segf('frame.crop', 'Black bars', [['off', 'Keep'], ['smart', 'Remove'], ['follow', 'Follow every scene']], 'Remove checks the film once. If it switches shape, as IMAX films do, it follows the changes.'), toggle('frame.fillWide', 'Fill the ultrawide screen', 'Trims a sliver from the sides so wide films cover the whole screen.'),
        slider({ label: 'Zoom', min: -0.5, max: 1, step: 0.01, def: 0, mid: false, fmt: v => Math.round(Math.pow(2, v) * 100) + '%', get: () => P['video-zoom'] || 0, set: v => prop('video-zoom', v) }),
        select(null, 'Shape', [['no', 'Automatic'], ['16:9', '16:9'], ['4:3', '4:3'], ['2.35:1', '2.35:1'], ['2.39:1', '2.39:1'], ['21:9', '21:9'], ['1:1', '1:1']], null, v => prop('video-aspect-override', v)), el('div', { class: 'f' }, el('div', { class: 'l' }, 'Turn the picture'), btn('90°', () => prop('video-rotate', ((P['video-rotate'] || 0) + 90) % 360))),
        toggle('frame.smooth', 'Even out motion', 'Matches the film to your screen\'s refresh rate, so slow pans judder less. Adds no fake frames.'), select('frame.deinterlace', 'Deinterlacing', [['auto', 'Automatic'], ['yes', 'On'], ['no', 'Off']]))
    ]
  },
  subs () {
    const tr = (P['track-list'] || []).filter(t => t.type === 'sub'); const cur = tr.find(t => t.selected && t['main-selection'] !== 1); const d = P['sub-delay'] || 0; const sp = P['sub-speed'] || 1
    const name = t => [t.lang ? (langs[l2(t.lang)] || t.lang) : 'Unknown language', t.title && t.title !== t.lang ? t.title : null]
    const tb = (t, f) => btn(t, f); const mv = x => { prop('sub-delay', +(d + x).toFixed(2)) }
    const q = found?.query || {}; const inp = (k, ph, v, w) => el('input', { type: 'text', placeholder: ph, 'aria-label': ph, value: v ?? '', 'data-q': k, onkeydown: e => { e.stopPropagation(); if (e.key === 'Enter') find() } })
    const find = () => { const g = k => $(`[data-q=${k}]`)?.value.trim(); const o = { title: g('title'), year: +g('year') || null, season: +g('season') || null, episode: +g('episode') || null }; if (!o.title) return; quiet(call('findSubs', o)) }
    const res = found ? found.subs : []; const by = [...new Set(res.map(r => r.lang))]
    return [
      sec('Shown now', el('button', { class: 'opt' + (cur ? '' : ' on'), onclick: () => prop('sid', 'no') }, I('check'), el('b', {}, 'Off')), tr.map(t => el('button', { class: 'opt' + (t === cur ? ' on' : ''), onclick: () => prop('sid', t.id) }, I('check'), el('span', {}, el('b', {}, name(t)[0]), el('small', {}, [name(t)[1], t.external ? 'separate file' : 'inside the film', t.forced ? 'forced' : ''].filter(Boolean).join(', '))))),
        tr.length > 1 && select(null, 'Second subtitle, at the top', [['no', 'None'], ...tr.filter(t => t !== cur).map(t => [String(t.id), name(t)[0]])], null, v => prop('secondary-sid', v)), el('div', { style: 'margin-top:.5rem' }, btn('Open subtitle file', () => quiet(call('pickSub')), '', 'folderopen'))),
      cur && sec(['Timing', (d || sp !== 1) && el('button', { onclick: () => { prop('sub-delay', 0); prop('sub-speed', 1); sync = null } }, 'Reset')],
        btn(sync?.state === 'busy' ? 'Listening to the film' : 'Sync to the speech automatically', () => { if (sync?.state !== 'busy') api.call('syncSub') }, 'main', 'wand'),
        sync && el('div', { class: 'note ' + ({ done: 'good', error: 'bad', unsure: 'bad' }[sync.state] || '') }, sync.text, sync.state === 'busy' && el('div', { class: 'prog' }, el('i', { style: `width:${(sync.value || 0) * 100}%` }))),
        el('div', { class: 'step', style: 'margin-top:.7rem' }, tb('−1', () => mv(-1)), tb('−0.1', () => mv(-0.1)), el('output', { class: 'num' }, d === 0 ? 'On time' : `${Math.abs(d).toFixed(Math.abs(d * 10 % 1) > 0.01 ? 2 : 1)} s ${d > 0 ? 'later' : 'earlier'}`), tb('+0.1', () => mv(0.1)), tb('+1', () => mv(1))),
        el('div', { class: 'f' }, el('p', {}, 'Lines come too early: press +. Too late: press −. Or use Z and X while watching.')),
        slider({ label: 'Speed, if they drift apart over time', min: 0.94, max: 1.06, step: 0.0005, def: 1, mid: true, fmt: v => (v * 100).toFixed(2) + '%', get: () => sp, set: v => prop('sub-speed', v) }),
        lines && lines.length ? [el('div', { class: 'f col' }, el('div', { class: 'l' }, 'Or click the line you are hearing right now')), el('div', { class: 'lines', id: 'lines' }, lines.map((l, i) => el('button', { 'data-i': i, onclick: () => { const t = P['time-pos'] || 0; prop('sub-delay', +(t - 0.25 - l.a * sp).toFixed(2)); osd('Subtitle moved to this moment') } }, el('span', { class: 'dim num' }, hms(l.a * sp + d)), el('span', {}, l.text.replace(/<[^>]+>/g, '').replace(/\n/g, ' ')))))] : null,
        cur.external && (d || sp !== 1) ? el('div', { style: 'margin-top:.6rem' }, btn('Save this timing into the file', () => quiet(call('saveSubTiming')))) : null),
      sec('Find online', el('div', { class: 'three' }, inp('title', 'Film or show', q.title || playing?.title), q.episode != null || /episode/i.test(playing?.sub || '') ? [inp('season', 'Season', q.season ?? (playing?.sub || '').match(/season (\d+)/i)?.[1]), inp('episode', 'Episode', q.episode ?? (playing?.sub || '').match(/episode (\d+)/i)?.[1])] : [inp('year', 'Year', q.year || (/^\d{4}$/.test(playing?.sub || '') ? playing.sub : '')), el('span')]),
        el('div', { style: 'display:flex;gap:.5rem;margin:.55rem 0' }, btn(subsBusy ? 'Searching' : 'Search all sources', find, 'main', 'search'), btn('Languages', () => openSettings('subs'))),
        found && found.matches?.length > 1 && select(null, 'Matched to', found.matches.map(m => [m.id, `${m.title}${m.year ? ' (' + m.year + ')' : ''}`]), null, v => { const m = found.matches.find(x => x.id === v); quiet(call('findSubs', { title: m.title, year: m.year, season: q.season, episode: q.episode, imdb: m.id })) }),
        by.map(l => [el('div', { class: 'f col', style: 'padding-top:.7rem' }, el('b', { class: 'wide', style: 'color:#fff' }, langs[l] || l)), res.filter(r => r.lang === l).slice(0, more[l] || 6).map(r => el('div', { class: 'res' }, el('span', { class: 's num ' + (r.score > 65 ? '' : r.score > 40 ? 'mid' : 'low'), title: 'How well it fits this file' }, r.score + '%'), el('div', {}, el('b', { title: r.release }, (r.release || r.file || 'Untitled').split('\n')[0]), el('small', {}, [r.sourceName, r.fps && r.fps.toFixed(2).replace(/\.00$/, '') + ' fps', r.hi && 'hearing impaired', r.note].filter(Boolean).join(', '))), ib(r.page ? 'link' : 'down', r.page ? 'Open the download page' : 'Download and use', e => { const b = e.currentTarget; b.disabled = true; quiet(call('getSub', r, q)).then(() => { if (!r.page) renderPanel(); else b.disabled = false }) }))), res.filter(r => r.lang === l).length > (more[l] || 6) ? btn('Show more', () => { more[l] = (more[l] || 6) + 15; renderPanel() }, 'quiet') : null]),
        found && !res.length && !subsBusy ? el('div', { class: 'note' }, found.match ? `Nothing found for ${found.match.title} in your languages.` : 'No film or show with this name was found. Try a simpler title.') : null,
        found && found.errors.filter(e => e.error !== 'Nothing for this title').map(e => el('p', { class: 'dim', style: 'font-size:.9rem' }, `${e.source}: ${e.error}`))),
      sec('Appearance', subLook())
    ]
  },
  audio () {
    const tr = (P['track-list'] || []).filter(t => t.type === 'audio'); const d = P['audio-delay'] || 0; const mv = x => prop('audio-delay', +(d + x).toFixed(3))
    return [
      sec('Language', tr.map(t => el('button', { class: 'opt' + (t.selected ? ' on' : ''), onclick: () => prop('aid', t.id) }, I('check'), el('span', {}, el('b', {}, t.lang ? langs[l2(t.lang)] || t.lang : t.title || 'Track ' + t.id), el('small', {}, [t.lang && t.title, (t.codec || '').toUpperCase().replace('EAC3', 'Dolby Digital Plus').replace(/^AC3$/, 'Dolby Digital'), { 1: 'mono', 2: 'stereo', 6: '5.1', 8: '7.1' }[t['demux-channel-count']]].filter(Boolean).join(', ')))))),
      sec('Loudness', slider({ label: 'Volume', min: 0, max: 200, step: 1, def: 100, fmt: v => v + '%', get: () => P.volume ?? 100, set: v => prop('volume', v), hint: 'Above 100% makes quiet films louder.' }), sslider('audio.dialogue', 'Voices', 0, 12, 1, { fmt: v => v ? '+' + v + ' dB' : 'Normal', def: 0, hint: 'Lifts speech above music and effects. Works with surround sound on headphones or stereo speakers.' }), toggle('audio.night', 'Night mode', 'Keeps explosions down and whispers up.')),
      sec(['Timing', d !== 0 && el('button', { onclick: () => prop('audio-delay', 0) }, 'Reset')], el('div', { class: 'step' }, btn('−0.05', () => mv(-0.05)), el('output', { class: 'num' }, d ? `${Math.abs(d).toFixed(2)} s ${d > 0 ? 'later' : 'earlier'}` : 'On time'), btn('+0.05', () => mv(0.05)))),
      sec('Output', deviceSelect(), toggle('audio.passthrough', 'Send Dolby and DTS untouched', 'For an AV receiver or soundbar. Leave off for headphones.'), toggle('audio.exclusive', 'Exclusive access', 'Skips the Windows mixer. Other programs go silent, and system-wide equalizers such as Equalizer APO are bypassed.'))
    ]
  },
  queue () { const b = el('div', {}, el('p', { class: 'dim' }, 'Reading the folder')); quiet(call('queue')).then(l => { b.replaceChildren(...(l || []).map(i => el('button', { class: 'opt' + (i.on ? ' on' : ''), onclick: () => quiet(call('jump', i.path)) }, I('check'), el('span', {}, el('b', {}, i.title), el('small', {}, meta(i))), el('small', {}, i.hist?.seen ? 'Watched' : '')))); b.querySelector('.on')?.scrollIntoView({ block: 'center' }) }); return [toggle('general.autoNext', 'Play the next one automatically'), b] },
  tools () {
    const a = P['ab-loop-a']; const b = P['ab-loop-b']; const num = x => typeof x === 'number'
    const jump = el('input', { type: 'text', placeholder: '1:23:45 or 83', 'aria-label': 'Go to time', onkeydown: e => { e.stopPropagation(); if (e.key === 'Enter') { const p = e.target.value.split(':').map(Number); if (p.every(isFinite) && p.length) { mpv('seek', p.length === 1 ? p[0] * 60 : p.reduce((s, x) => s * 60 + x, 0), 'absolute+exact') } } } })
    const kv = el('dl', { class: 'kv' }); info(kv)
    return [
      sec('Playback', slider({ label: 'Speed', min: 0.25, max: 3, step: 0.05, def: 1, fmt: v => v.toFixed(2) + '×', get: () => P.speed || 1, set: v => prop('speed', v) }), el('div', { class: 'f' }, el('div', { class: 'l' }, 'Go to time'), el('div', { style: 'width:10rem' }, jump)), el('div', { class: 'f' }, el('div', { class: 'l' }, 'Frame by frame'), el('div', { style: 'display:flex;gap:.4rem' }, btn('Back', () => mpv('frame-back-step')), btn('Forward', () => mpv('frame-step')))),
        el('div', { class: 'f' }, el('div', { class: 'l' }, 'Repeat a section'), el('div', { style: 'display:flex;gap:.4rem' }, btn(num(a) ? 'Start ' + hms(a) : 'Set start', () => prop('ab-loop-a', P['time-pos'])), btn(num(b) ? 'End ' + hms(b) : 'Set end', () => prop('ab-loop-b', P['time-pos'])), num(a) && ib('x', 'Stop repeating', () => { prop('ab-loop-a', 'no'); prop('ab-loop-b', 'no') }))), el('div', { class: 'f' }, el('div', { class: 'l' }, 'Repeat this video'), el('button', { class: 'sw', role: 'switch', 'aria-label': 'Repeat this video', 'aria-checked': String(!!P['loop-file'] && P['loop-file'] !== 'no'), onclick: e => { const on = !(P['loop-file'] && P['loop-file'] !== 'no'); prop('loop-file', on ? 'inf' : 'no'); e.currentTarget.setAttribute('aria-checked', String(on)) } }))),
      sec('Handy', el('div', { class: 'f' }, el('div', { class: 'l' }, 'Picture of this frame'), el('div', { style: 'display:flex;gap:.4rem' }, btn('With subtitles', () => quiet(call('screenshot'))), btn('Without', () => quiet(call('screenshot', true))))), select(null, 'Sleep timer', [[0, sleepAt ? `Off (${Math.max(1, Math.round((sleepAt - Date.now()) / 60000))} min left)` : 'Off'], [15, '15 minutes'], [30, '30 minutes'], [45, '45 minutes'], [60, '1 hour'], [90, '1 h 30 min'], [-1, 'At the end of this video']], null, setSleep), toggle('general.onTop', 'Keep the window on top')),
      sec('About this film', kv)
    ]
  }
}
const more = {}; const l2 = l => { l = (l || '').toLowerCase(); return MAP[l] || MAP[l.split('-')[0]] || l }; let MAP = {}
let sleepAt = 0; let sleepT; let sleepEnd = false
function setSleep (m) { clearTimeout(sleepT); sleepAt = 0; sleepEnd = m === -1; if (m > 0) { sleepAt = Date.now() + m * 60000; sleepT = setTimeout(() => { mpv('set', 'pause', 'yes'); sleepAt = 0; toast('Paused by the sleep timer') }, m * 60000) } toast(m > 0 ? `Pauses in ${m} minutes` : m ? 'Stops after this video' : 'Sleep timer off') }
const subLook = () => [sslider('subs.size', 'Size', 20, 90, 1, { def: 45 }), sslider('subs.pos', 'Height on screen', 50, 110, 1, {  fmt: v => v >= 100 ? 'Bottom' + (v > 100 ? ', lower' : '') : 100 - v + '% up', def: 100 }), el('div', { class: 'f' }, el('div', { class: 'l' }, 'Colour'), (() => { const d = el('div', { class: 'sws' }); d.append(...['#FFFFFF', '#DDDDDD', '#AAAAAA', '#FFE066', '#9FD8FF'].map(c => el('button', { style: `background:${c}`, class: S.subs.color.toUpperCase() === c ? 'on' : '', 'aria-label': c, onclick: e => { setp('subs.color', c); d.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.currentTarget)) } }))); return d })()), segf('subs.style', 'Background', [['outline', 'Outline'], ['box', 'Dark box']]), select('subs.font', 'Font', [['', 'Standard'], ['Segoe UI', 'Segoe UI'], ['Arial', 'Arial'], ['Verdana', 'Verdana'], ['Trebuchet MS', 'Trebuchet MS'], ['Calibri', 'Calibri'], ['Georgia', 'Georgia'], ['Tahoma', 'Tahoma']]), toggle('subs.bold', 'Bold'), sslider('subs.hdrBrightness', 'Brightness in HDR', 80, 600, 10, { fmt: v => v + ' nits', def: 200, hint: 'Lower it if subtitles glare in dark scenes.' }), toggle('subs.overrideAss', 'Use my style for anime subtitles too', 'Replaces the fonts and colours they come with.')]
function deviceSelect () { const f = select(null, 'Play through', [['auto', 'Windows default']], null, v => setp('audio.device', v)); const s = f.querySelector('select'); quiet(call('audioDevices')).then(l => { s.replaceChildren(...(l || []).filter(d => /^(auto$|wasapi|pulse|alsa|pipewire)/.test(d.name)).map(d => el('option', { value: d.name, selected: d.name === S.audio.device }, d.name === 'auto' ? 'Windows default' : d.description))); s.onchange = () => setp('audio.device', s.value) }); return f }
let lines = null
async function loadLines () { lines = await quiet(call('subLines')); renderPanel(['subs']); setTimeout(() => markLine(true), 30) }
function markLine (scroll) { const box = $('#lines'); if (!box || !lines) return; const t = ((P['time-pos'] || 0) - (P['sub-delay'] || 0)) / (P['sub-speed'] || 1); const i = Math.max(0, lines.findLastIndex(l => l.a <= t)); const old = box.querySelector('.now'); const n = box.children[i]; if (old === n) return; old?.classList.remove('now'); n?.classList.add('now'); if (n && (scroll || !box.matches(':hover'))) box.scrollTop = n.offsetTop - box.offsetTop - 90 }
async function info (kv) {
  const i = await quiet(call('info')); if (!i || !kv) return; const v = i.vp || {}; const t = i.tp || {}; const G = { pq: 'HDR (PQ)', hlg: 'HDR (HLG)', 'bt.1886': 'SDR', srgb: 'SDR' }; const mb = b => b ? (b / 1e6).toFixed(1) + ' Mbit/s' : null; const n = x => x != null && isFinite(x) ? Math.round(x) : null
  const dv = /dolby/i.test(v.colormatrix || ''); const rows = [['File', i.path], ['Size', i.size ? size(i.size) : null], ['Video', [(i.vcodec || '').split(' ')[0].toUpperCase(), v.w && `${v.w}×${v.h}`, i.fps && (+i.fps).toFixed(3).replace(/\.?0+$/, '') + ' fps', mb(i.vbit)].filter(Boolean).join(', ')], ['Colour', [dv ? 'Dolby Vision' : G[v.gamma] || v.gamma, v.primaries, n(v['max-luma']) && v.gamma === 'pq' ? 'graded for ' + n(v['max-luma']) + ' nits' : null].filter(Boolean).join(', ')], ['Sent to screen', [G[t.gamma] || t.gamma, t.primaries, n(t['max-luma']) ? 'up to ' + n(t['max-luma']) + ' nits' : null].filter(Boolean).join(', ')], ['Windows screen', i.display && i.display.w ? `${i.display.w}×${i.display.h}, ${i.display.hz} Hz, ${i.display.on ? 'HDR on' : 'HDR off'}${i.display.bits ? ', ' + i.display.bits + ' bit' : ''}` : null], ['Decoding', i.hw && i.hw !== 'no' ? 'Graphics card (' + i.hw + ')' : 'Processor'], ['Enhancement', [i.applied.vsr && 'RTX Super Resolution', i.applied.rtxHdr && 'RTX HDR', S.picture.enhance !== 'off' && S.picture.enhance !== 'rtx' && ENHN[S.picture.enhance], S.picture.sharpness > 0 && 'Sharpness ' + pct(S.picture.sharpness)].filter(Boolean).join(', ') || 'None'], ['Black bars', i.crop ? 'Removed, showing ' + i.crop.split('+')[0] + (i.varied ? ', following shape changes' : '') : 'None found'], ['Sound', [(i.acodec || '').toUpperCase(), i.ap && i.ap['hr-channels'], i.ap && i.ap.samplerate && i.ap.samplerate / 1000 + ' kHz', mb(i.abit)].filter(Boolean).join(', ')], ['Dropped frames', String((i.drop || 0) + (i.ddrop || 0))]]
  kv.replaceChildren(...rows.filter(r => r[1]).flatMap(r => [el('dt', {}, r[0]), el('dd', { class: 'num' }, r[1])])); clearTimeout(info.t); info.t = setTimeout(() => { if (kv.isConnected) info(kv) }, 2000)
}

// ---------- settings ----------
const CATS = { general: 'General', screen: 'Screen and HDR', subs: 'Subtitles', audio: 'Sound', torrent: 'Torrents', keys: 'Shortcuts', advanced: 'Advanced' }
function openSettings (c = 'general') { closeMenu(); const s = $('#settings'); s.hidden = false; const draw = k => { s.replaceChildren(el('nav', {}, el('h1', {}, 'Settings'), Object.entries(CATS).map(([i, n]) => el('button', { class: 'place' + (i === k ? ' on' : ''), onclick: () => draw(i) }, el('span', {}, n))), el('div', { style: 'height:1rem' }), el('button', { class: 'place', onclick: closeSettings }, I('left'), el('span', {}, 'Close settings'))), el('div', { id: 'sbody' }, el('div', {}, PAGES[k](draw)))) }; openSettings.draw = draw; draw(c); wake() }
const closeSettings = () => { $('#settings').hidden = true; renderPanel(); paint(); wake() }
const folderRow = (label, path, def, hint) => { const v = el('p', {}, getp(path) || def); return el('div', { class: 'f' }, el('div', { class: 'l' }, label), btn('Change', async () => { const p = await call('pickFolder', label); if (p) { setp(path, p); v.textContent = p; if (path === 'torrent.dir') W.torDir = p } }), v, hint && el('p', {}, hint)) }
const keyRow = (label, path, hint, url) => el('div', { class: 'f' }, el('div', { class: 'l' }, label), btn('Get a free key', () => quiet(call('external', url)), 'quiet'), el('input', { type: 'text', style: 'grid-column:1/-1', placeholder: 'Paste your key here', 'aria-label': label + ' key', value: getp(path), onchange: e => { setp(path, e.target.value.trim()); toast('Key saved') }, onkeydown: e => e.stopPropagation() }), el('p', {}, hint))
function torrentSizeLimit () {
  const key = 'torrent.maxGB'
  const field = el('input', { id: 'torrent-max-gb', type: 'number', min: '0', max: '1000000', step: '1', placeholder: 'No limit',
    style: 'width:9rem', 'aria-label': 'Torrent storage limit in GB', value: getp(key) || '',
    onkeydown: e => { if (e.key === 'Enter') field.blur() },
    onchange: () => {
      if (!field.validity.valid) { field.value = getp(key) || ''; toast('Enter a whole number from 0 to 1,000,000 GB.', 'warn'); return }
      const gb = Number(field.value)
      setp(key, gb); field.value = gb || ''
    } })
  return el('div', { class: 'f' }, el('label', { class: 'l', for: 'torrent-max-gb' }, 'Torrent storage limit (GB)'), field,
    el('p', {}, 'Leave blank or enter 0 for no limit. Starting a download permanently deletes the oldest Penumbra torrents in this folder as needed. A larger torrent stays until you start another one.'),
    el('p', {}, 'Files from older versions and files you explicitly keep are excluded.'))
}
const PAGES = {
  general: d => [
    sec('Opening videos', el('div', { class: 'f' }, el('div', { class: 'l' }, 'Play videos with Penumbra on double-click'), btn('Choose in Windows', () => quiet(call('defaultApps')), 'main'), el('p', {}, 'Windows only lets you change this yourself. Press the button, then Set default at the top of the page that opens. The .mkv, .mp4 and other video types switch together.')), toggle('general.startFullscreen', 'Start in full screen'), toggle('general.resume', 'Continue where I stopped'), toggle('general.autoNext', 'Play the next episode automatically')),
    sec('Updates', el('div', { class: 'f' }, el('div', { class: 'l' }, 'Version ' + W.version), btn(upd.status === 'none' ? 'Check now' : updText(), async e => { if (upd.status !== 'none') return askUpdate(); const b = e.currentTarget; b.textContent = 'Checking'; try { const r = await call('updateCheck'); if (r.status === 'available') { upd = r; paintUpdate(); askUpdate() } else toast('You have the newest version') } catch { } b.textContent = upd.status === 'none' ? 'Check now' : updText() })), toggle('general.checkUpdates', 'Look for a new version when Penumbra starts')),
    sec('Watching', toggle('general.singleClickPause', 'Click the picture to pause'), select('general.seekStep', 'Arrow keys jump', [[3, '3 seconds'], [5, '5 seconds'], [10, '10 seconds'], [15, '15 seconds']]), folderRow('Frame pictures go to', 'general.screenshotDir', 'Pictures\\Penumbra')),
    sec('Series and anime', select('general.skip', 'Openings and endings', [['button', 'Show a Skip button'], ['auto', 'Skip them by themselves'], ['off', 'Leave them alone']], 'Found by their name in the file, or by comparing the sound with the other episodes in the folder.'), toggle('anime.auto', 'Give anime its own look', 'Penumbra recognises anime and turns Anime4K on for it. Films keep their own settings.'), select('anime.sound', 'Sound for anime', [['ja', 'Japanese, with full subtitles'], ['', 'As the file or the Sound page says']])),
    sec('Watched list', toggle('general.tick', 'Tick what I finish', 'Films and series you finish here go on your Watched list. To recognise them, their name is looked up on Cinemeta or AniList.'),
      el('p', {}, 'Transfer Watched and Not for me. Import keeps other titles and the latest viewing progress. The file decides conflicts between the two lists.'),
      btn('Export lists', async () => { const result = await call('exportLists'); if (result) toast(result) }),
      btn('Import lists', async () => { const result = await call('importLists'); if (result) toast(result) })),
    sec('History', el('div', { class: 'f' }, el('div', { class: 'l' }, 'Forget everything I watched'), btn('Clear history', () => modal(el('h2', {}, 'Clear the watch history?'), el('p', {}, 'Saved positions and watched marks are removed. Your videos are not touched.'), el('div', { class: 'foot' }, btn('Cancel', closeModal), btn('Clear history', async () => { closeModal(); await call('clearHistory'); refresh(); toast('History cleared') }, 'main'))))))],
  screen: d => [
    sec('HDR', hdrControls().filter(Boolean), toggle('picture.autoWindowsHdr', 'Switch Windows HDR on for HDR films', 'And off again afterwards. If Windows HDR is already on, nothing changes.'), segf('picture.toneMapBy', 'Fit HDR to the screen in', [['player', 'The player'], ['monitor', 'The monitor']], 'The player knows the peak brightness you set above and keeps more detail. The monitor option passes the film through untouched.'), toggle('picture.oled', 'This is an OLED screen', 'Keeps black completely black.'), select('picture.gamut', 'Screen colour range', [['dci-p3', 'DCI-P3 (QD-OLED and most HDR screens)'], ['bt.2020', 'BT.2020'], ['auto', 'Let the player decide']])),
    sec('Fine tuning', select('picture.toneMapping', 'Highlight curve', [['spline', 'Spline (balanced)'], ['bt.2390', 'BT.2390 (neutral)'], ['st2094-40', 'ST 2094-40 (punchy)'], ['bt.2446a', 'BT.2446a (flat)'], ['clip', 'Clip (no roll-off)'], ['auto', 'Automatic']]), select('picture.gamutMode', 'Colours the screen cannot show', [['perceptual', 'Compress gently'], ['relative', 'Keep accurate, clip the rest'], ['clip', 'Clip'], ['darken', 'Darken'], ['desaturate', 'Desaturate'], ['auto', 'Automatic']]), sslider('picture.exposure', 'HDR exposure', 0.5, 2, 0.05, { fmt: v => v.toFixed(2) + '×', def: 1 }), select('picture.scale', 'Enlarging', [['ewa_lanczossharp', 'Best'], ['ewa_lanczos4sharpest', 'Sharpest'], ['spline36', 'Balanced'], ['bilinear', 'Fastest']]), select('picture.dscale', 'Shrinking (4K on this screen)', [['mitchell', 'Mitchell (natural)'], ['catmull_rom', 'Catmull-Rom (crisper)'], ['ewa_robidoux', 'Robidoux (soft)'], ['lanczos', 'Lanczos (sharpest)']])),
    sec('Start again', el('div', { class: 'f' }, el('div', { class: 'l' }, 'Take the picture settings from mpv.conf again'), btn('Import', async () => { const r = await call('importMpv'); if (!r.found) return toast('No mpv.conf was found', 'warn'); S = r.settings; toast(`${r.count} settings imported`); d('screen') })), el('div', { class: 'f' }, el('div', { class: 'l' }, 'Standard picture settings'), btn('Reset', async () => { S = await call('resetSection', 'picture'); toast('Picture settings reset'); d('screen') })))],
  subs: d => {
    const chosen = S.subs.langs; const box = el('div', { class: 'chips' }); const put = l => { setp('subs.langs', l); d('subs') }
    box.append(...chosen.map((l, i) => el('button', { class: 'chip on', title: 'Remove', onclick: () => put(chosen.filter(x => x !== l)) }, `${i + 1}. ${langs[l]}`, I('x'))), el('select', { 'aria-label': 'Add a language', style: 'height:2.1rem', onchange: e => put([...chosen, e.target.value]) }, el('option', { value: '' }, 'Add a language'), Object.entries(langs).filter(([k]) => !chosen.includes(k)).sort((a, b) => a[1].localeCompare(b[1])).map(([k, n]) => el('option', { value: k }, n))))
    return [
      sec('My languages', el('div', { class: 'f col' }, box, el('p', {}, 'The first one is tried first. If the film has none of them, they are looked up online.')), toggle('subs.autoDownload', 'Find missing subtitles automatically'), toggle('subs.autoSync', 'Sync downloaded subtitles to the speech', 'Takes about 10 to 30 seconds in the background.'), toggle('subs.saveBeside', 'Save them next to the film', 'Off keeps them in the player\'s own folder.')),
      sec('Where to look', Object.entries(W.sources).filter(([, s]) => !s.key).map(([k, s]) => toggle('subs.sources.' + k, s.name, { opensubtitles: 'The largest collection. No account needed.', yify: 'Films. Opens its download page, then you drop the file on the player.', gestdown: 'TV shows. No account needed.' }[k])), keyRow('Subs.ro', 'subs.keys.subsro', 'The best source for Romanian. Make a free account on subs.ro and copy the API key from your profile.', 'https://subs.ro/api'), keyRow('SubDL', 'subs.keys.subdl', 'Good for new releases.', 'https://subdl.com/api-doc')),
      sec('Appearance', subLook())]
  },
  audio: d => [sec('Output', deviceSelect(), toggle('audio.passthrough', 'Send Dolby and DTS untouched', 'For an AV receiver or soundbar. Leave off for headphones.'), toggle('audio.exclusive', 'Exclusive access', 'Skips the Windows mixer. System-wide equalizers such as Equalizer APO are bypassed.')), sec('Listening', sslider('audio.dialogue', 'Voices', 0, 12, 1, { fmt: v => v ? '+' + v + ' dB' : 'Normal', def: 0 }), toggle('audio.night', 'Night mode', 'Keeps explosions down and whispers up.'), select('audio.langs', 'Preferred spoken language', [['', 'As the film decides'], ['eng,en', 'English'], ['jpn,ja', 'Japanese'], ['ron,rum,ro', 'Romanian'], ['fra,fre,fr', 'French'], ['deu,ger,de', 'German'], ['spa,es', 'Spanish'], ['ita,it', 'Italian']], 'Used the next time the player starts.'))],
  torrent: d => [sec('Torrents', folderRow('Downloads go to', 'torrent.dir', W.torDir), torrentSizeLimit(), select('torrent.upKBps', 'Upload limit', [[0, 'No limit'], [50, '50 KB/s'], [200, '200 KB/s'], [500, '500 KB/s'], [2000, '2 MB/s'], [5000, '5 MB/s']], 'Sharing back while you watch usually makes downloads faster.'), toggle('torrent.stopAfter', 'Stop sharing when I stop watching', 'Finished torrents are closed. Their files still count toward the storage limit.')), el('p', { class: 'dim', style: 'max-width:62ch' }, 'Other people in a torrent can see your internet address, as with any torrent program.')],
  keys: () => [sec('Shortcuts', el('p', { class: 'dim', style: 'margin-bottom:.6rem' }, 'You never need these; everything has a button. They work with any keyboard language.'), el('div', { class: 'keys' }, KEYS.filter(k => k[2]).map(k => el('div', {}, el('span', {}, k[2]), el('kbd', {}, k[1]))), [['Scroll wheel', 'Volume'], ['Double-click', 'Full screen'], ['Right-click', 'Menu'], ['Drag the picture', 'Move the window']].map(([k, t]) => el('div', {}, el('span', {}, t), el('kbd', {}, k)))))],
  advanced: () => [sec('Engine', toggle('decode.hwdec', 'Decode on the graphics card', 'Turn off only if a video shows glitches.'), el('div', { class: 'f col' }, el('div', { class: 'l' }, 'Extra mpv options'), el('textarea', { spellcheck: 'false', placeholder: 'One per line, as in mpv.conf', 'aria-label': 'Extra mpv options', onkeydown: e => e.stopPropagation(), onchange: e => { setp('general.extra', e.target.value); toast('Used the next time the player starts') } }, S.general.extra), el('p', {}, 'Playback runs on mpv, so any mpv option works here. They apply the next time the player starts.')), el('div', { class: 'f' }, el('div', { class: 'l' }, 'Something not working?'), btn('Save a report', () => quiet(call('logs'))), el('p', {}, 'Saves a text file with technical details and shows it to you. Nothing is sent anywhere.'))), sec('About', el('p', { class: 'dim', style: 'max-width:62ch' }, `Penumbra ${W.version}. Playback by mpv (${(P['mpv-version'] || '').replace('mpv ', '')}), FFmpeg and libplacebo. AI upscaling by Anime4K, ArtCNN and FSRCNNX. Speech detection by Silero VAD. Torrents by WebTorrent. Licences are in the program folder.`))]
}

// ---------- keyboard ----------
const cyc = (path, l) => { const v = l[(l.indexOf(getp(path)) + 1) % l.length]; setp(path, v); renderPanel(); return v }
async function enh (k) { if (/^anime/.test(k) && S.anime.auto && playing && !animeLook()) await quiet(call('animeSet', true)); setp('picture.enhance', k); osd(ENHN[k]); renderPanel(); paint() }
const pstep = k => { const v = clamp((S.audio.volume ?? 100) + k, 0, 200); S.audio.volume = v; prop('mute', false); prop('volume', v); osd('Volume ' + v + '%') }
const KEYS = [ // [code, label, meaning, action]
  ['Space', 'Space', 'Play or pause', () => mpv('cycle', 'pause')], ['ArrowLeft', '←', 'Back', () => seek(-S.general.seekStep)], ['ArrowRight', '→', 'Forward', () => seek(S.general.seekStep)], ['S+ArrowLeft', 'Shift+←', 'Back 1 second', () => seek(-1)], ['S+ArrowRight', 'Shift+→', 'Forward 1 second', () => seek(1)], ['C+ArrowLeft', 'Ctrl+←', 'Back 1 minute', () => seek(-60)], ['C+ArrowRight', 'Ctrl+→', 'Forward 1 minute', () => seek(60)],
  ['ArrowUp', '↑', 'Volume up', () => pstep(5)], ['ArrowDown', '↓', 'Volume down', () => pstep(-5)], ['C+KeyM', 'Ctrl+M', 'Mute', () => mpv('cycle', 'mute')], ['Digit9', '9', '', () => pstep(-2)], ['Digit0', '0', '', () => pstep(2)], ['KeyF', 'F', 'Full screen', () => quiet(call('fullscreen'))], ['Enter', 'Enter', '', () => quiet(call('fullscreen'))],
  ['C+KeyH', 'Ctrl+H', 'HDR on or off', toggleHdr], ['KeyH', 'H', '', toggleHdr], ['KeyP', 'P', 'Picture panel', () => panel('picture')], ['KeyS', 'S', 'Subtitles panel', () => panel('subs')], ['KeyA', 'A', 'Sound panel', () => panel('audio')], ['KeyL', 'L', 'Videos in this folder', () => panel('queue')], ['KeyT', 'T', 'Tools panel', () => panel('tools')], ['KeyI', 'I', '', () => panel('tools')],
  ['KeyV', 'V', 'Subtitles on or off', () => { mpv('cycle', 'sub-visibility'); osd('Subtitles on or off') }], ['KeyJ', 'J', 'Next subtitle', () => mpv('cycle', 'sub')], ['KeyZ', 'Z', 'Subtitles earlier', () => { const v = +((P['sub-delay'] || 0) - 0.1).toFixed(2); P['sub-delay'] = v; prop('sub-delay', v); osd('Subtitles ' + sgn(v) + ' s') }], ['KeyX', 'X', 'Subtitles later', () => { const v = +((P['sub-delay'] || 0) + 0.1).toFixed(2); P['sub-delay'] = v; prop('sub-delay', v); osd('Subtitles ' + sgn(v) + ' s') }],
  ['KeyM', 'M', 'Small window on top', () => quiet(call('mini'))], ['PageDown', 'Page Down', 'Next video', () => quiet(call('step', 1))], ['PageUp', 'Page Up', 'Previous video', () => quiet(call('step', -1))], ['Period', '.', 'One frame forward', () => mpv('frame-step')], ['Comma', ',', 'One frame back', () => mpv('frame-back-step')], ['BracketRight', ']', 'Faster', () => { const v = +clamp((P.speed || 1) + 0.1, 0.25, 4).toFixed(2); prop('speed', v); osd('Speed ' + v + '×') }], ['BracketLeft', '[', 'Slower', () => { const v = +clamp((P.speed || 1) - 0.1, 0.25, 4).toFixed(2); prop('speed', v); osd('Speed ' + v + '×') }], ['C+KeyS', 'Ctrl+S', 'Picture of this frame', () => quiet(call('screenshot'))],
  ['C+KeyV', 'Ctrl+V', 'Vibrancy on or off', () => { const p = S.picture; if (p.vibrance) { S._v = p.vibrance; setp('picture.vibrance', 0) } else setp('picture.vibrance', S._v || 0.5); osd('Vibrancy ' + (p.vibrance ? pct(p.vibrance) : 'off')); renderPanel() }], ['C+KeyT', 'Ctrl+T', 'Next highlight curve', () => osd('Curve: ' + cyc('picture.toneMapping', ['spline', 'bt.2390', 'st2094-40']))], ['C+KeyB', 'Ctrl+B', 'Black bars: keep, remove, follow', () => osd('Black bars: ' + { off: 'keep', smart: 'remove', follow: 'follow every scene' }[cyc('frame.crop', ['off', 'smart', 'follow'])])],
  ['C+Digit1', 'Ctrl+1', 'Sharpen anime on or off', toggleAnime], ['C+Digit2', 'Ctrl+2 to 6', 'Other Anime4K modes', () => enh('animeB')], ['C+Digit3', '', '', () => enh('animeC')], ['C+Digit4', '', '', () => enh('animeAA')], ['C+Digit5', '', '', () => enh('animeBB')], ['C+Digit6', '', '', () => enh('animeCA')], ['C+Digit7', 'Ctrl+7', 'RTX Super Resolution', () => enh('rtx')], ['C+Digit8', 'Ctrl+8', 'FSRCNNX and sharpen', () => enh('film')], ['C+Digit9', 'Ctrl+9', 'Remove noise', () => { setp('picture.denoise', !S.picture.denoise); osd('Noise removal ' + (S.picture.denoise ? 'on' : 'off')); renderPanel() }], ['C+Digit0', 'Ctrl+0', 'AI enhancement off', () => enh('off')],
  ['KeyN', 'N', 'Skip the opening or ending', () => { const b = $('#skip'); if (!b.hidden) b.click() }],
  ['Backspace', 'Backspace', 'Back to files', showHome], ['KeyO', 'O', '', showHome]
]
const KM = Object.fromEntries(KEYS.map(k => [k[0], k[3]]))
document.addEventListener('keydown', e => {
  if (casting && $('#modal').hidden && $('#settings').hidden) { const go = d => quiet(call('castSeek', clamp(casting.pos + d, 0, casting.dur || 1e6))); if (casting.status !== 'error') { if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) quiet(call('castPause', casting.status === 'playing')) } if (e.code === 'ArrowLeft') go(-30); if (e.code === 'ArrowRight') go(30) } return }
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && e.target.type !== 'range'
  if (e.key === 'Escape') { if (!$('#menu').hidden) return closeMenu(); if (!$('#modal').hidden) return closeModal(); if (!$('#settings').hidden) return closeSettings(); if (tab) return panel(null); if (mini) return quiet(call('mini')); if (full) return quiet(call('fullscreen', false)); return }
  if (typing) return; const id = (e.ctrlKey ? 'C+' : '') + (e.shiftKey ? 'S+' : '') + e.code
  if (id === 'C+KeyO') { e.preventDefault(); return quiet(call('pickFiles')) } if (id === 'C+Comma') return openSettings(); if (id === 'F11' || (e.altKey && e.code === 'Enter')) { e.preventDefault(); return quiet(call('fullscreen')) } if (e.altKey) return
  if (!$('#modal').hidden || !$('#settings').hidden) return
  if (!inPlayer()) { if (id === 'C+KeyV') askLink(); else if (id === 'Backspace' && view.kind === 'dir' && view.parent) dir(view.parent); else if (id === 'F5') refresh(); else if (/^Arrow/.test(e.code)) nav(e); return }
  const a = KM[id]; if (a) { if ((id === 'Space' || id === 'Enter') && e.target.tagName === 'BUTTON' && e.target.matches(':focus-visible')) return; e.preventDefault(); a() }
})
function nav (e) { const l = [...document.querySelectorAll('#body .card,#body .row,#body .chip')]; if (!l.length) return; e.preventDefault(); const i = l.indexOf(document.activeElement); if (i < 0) return l[0].focus(); const r = l[i].getBoundingClientRect(); if (e.code === 'ArrowLeft') return l[i - 1]?.focus(); if (e.code === 'ArrowRight') return l[i + 1]?.focus(); const dn = e.code === 'ArrowDown'; const c = l.filter(x => { const q = x.getBoundingClientRect(); return dn ? q.top > r.top + 5 : q.top < r.top - 5 }).sort((a, b) => { const f = x => { const q = x.getBoundingClientRect(); return Math.abs(q.top - r.top) * 3 + Math.abs(q.left - r.left) }; return f(a) - f(b) })[0]; c?.focus(); c?.scrollIntoView({ block: 'nearest' }) }

// ---------- mouse on the picture ----------
const st = $('#stage'); let down = null; let clickT; let moved = 0
st.addEventListener('pointerdown', e => { if (e.button === 0) { down = { x: e.screenX, y: e.screenY, go: false }; st.setPointerCapture(e.pointerId) } if (!$('#menu').hidden) { closeMenu(); down = null } })
st.addEventListener('pointermove', e => { if (!down) return; const dx = e.screenX - down.x; const dy = e.screenY - down.y; if (!down.go && Math.abs(dx) + Math.abs(dy) < 6) return; down.go = true; down.x = e.screenX; down.y = e.screenY; api.send('drag', [dx, dy]) })
st.addEventListener('pointerup', e => { const d = down; down = null; if (!d || d.go || e.button || !playing) return; if (tab) return panel(null); if (!S.general.singleClickPause) return; clearTimeout(clickT); clickT = setTimeout(() => mpv('cycle', 'pause'), 230) })
st.addEventListener('dblclick', () => { clearTimeout(clickT); quiet(call('fullscreen')) }); st.addEventListener('contextmenu', e => { e.preventDefault(); if (playing) ctxMenu(e) })
document.addEventListener('wheel', e => { if (!inPlayer() || e.target.closest('#panel,#settings,#menu,#modal')) return; pstep(e.deltaY < 0 ? 5 : -5) }, { passive: true })
document.addEventListener('mousemove', e => { if (Math.abs(e.movementX) + Math.abs(e.movementY) > 0) { if (Date.now() - lastMove > 80) { lastMove = Date.now(); wake(); pointer() } } }); pointer()
document.addEventListener('mousedown', e => { if (!$('#menu').hidden && !e.target.closest('#menu')) closeMenu(); if (e.button === 3 || e.button === 4) { if (inPlayer()) e.button === 3 ? showHome() : quiet(call('step', 1)); else if (e.button === 3 && view.parent) dir(view.parent) } })
let dragN = 0
document.addEventListener('dragenter', e => { e.preventDefault(); dragN++; $('#drop').hidden = false }); document.addEventListener('dragleave', () => { if (--dragN <= 0) { dragN = 0; $('#drop').hidden = true } }); document.addEventListener('dragover', e => e.preventDefault())
document.addEventListener('drop', e => { e.preventDefault(); dragN = 0; $('#drop').hidden = true; const f = [...e.dataTransfer.files].map(x => api.pathOf(x)).filter(Boolean); if (f.length) return quiet(call('open', f)); const t = (e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text')).trim().split('\n')[0]; if (/^magnet:/i.test(t)) addTorrent(t); else if (/^https?:/i.test(t)) quiet(call('openUrl', t)) })

// ---------- news from the player ----------
const repaint = (() => { let q = false; return () => { if (q) return; q = true; requestAnimationFrame(() => { q = false; paint() }) } })()
const PANEL_ON = { 'video-params': ['picture'], 'track-list': ['subs', 'audio'], 'sub-delay': ['subs'], 'sub-speed': [], 'audio-delay': ['audio'], sid: ['subs'], aid: ['audio'], 'ab-loop-a': ['tools'], 'ab-loop-b': ['tools'], 'video-params': ['picture'] }
const lazyPanel = debounce(k => renderPanel(k), 60)
const ON = {
  prop ([k, v]) { P[k] = v; if (k === 'time-pos') { paintTime(); if (tab === 'subs') markLine(); return } if (k === 'chapter-list' || k === 'duration') paintChapters(); if (/^ab-/.test(k)) paintAB(); if (PANEL_ON[k]?.length) lazyPanel(PANEL_ON[k]); if (k === 'track-list' && tab === 'subs') loadLines(); if (k === 'pause') wake(); if (k !== 'vf') repaint() },
  look (d) { S.picture = d.picture; S.anime = d.anime; renderPanel(['picture']); paint() }, marks (l) { marks = l; paintTime() }, skipped (m) { undo = { ...m, till: Date.now() + 7000 }; osd({ opening: 'Opening', ending: 'Ending' }[m.kind] + ' skipped') },
  list () { if (!$('#home').hidden && view.kind === 'watched' && $('#modal').hidden) renderView() },
  loading (d) { marks = []; undo = null; playing = { ...d, loading: true }; found = null; sync = null; lines = null; next = null; $('#nextup').hidden = true; $('#tip').hidden = true; hoverT = null; P['time-pos'] = 0; P.duration = 0; P['chapter-list'] = []; paintTitle(); paintMap(); showPlayer(); if (tab === 'queue') renderPanel(); $('#settings').hidden = true; closeModal() },
  loaded (d) { playing = { ...playing, ...d, loading: false, error: null }; paintTitle(); paint(); wake(); if (d.resumed) { toast('Continuing at ' + hms(d.resumed)) } },
  playerror (d) { if (!playing) playing = d; playing.loading = false; playing.error = d.why; paint(); wake() },
  stopped () { playing = null; panel(null); $('#player').hidden = true; $('#home').hidden = false; refresh(); paint() }, ended () { if (sleepEnd) sleepEnd = false; if (full && !tab) wake() },
  next (d) { if (sleepEnd) { sleepEnd = false; mpv('set', 'pause', 'yes'); quiet(call('cancelNext')); return } const n = $('#nextup'); let s = d.in; const draw = () => n.replaceChildren(el('span', { class: 'dim num' }, `Next in ${s} s`), el('b', { class: 'wide' }, d.title), el('span', { class: 'dim' }, d.sub), el('div', {}, btn('Play now', () => { clearInterval(nextT); n.hidden = true; quiet(call('step', 1)) }, 'main'), btn('Cancel', () => { clearInterval(nextT); n.hidden = true; quiet(call('cancelNext')) }))); draw(); n.hidden = false; wake(); clearInterval(nextT); nextT = setInterval(() => { if (--s <= 0) { clearInterval(nextT); n.hidden = true } else draw() }, 1000) },
  toast (d) { toast(d.text, d.kind) }, update (d) { upd = d; paintUpdate() }, cast (d) { casting = d; paintCast() }, tv (d) { tvList = [...tvList.filter(t => t.id !== d.id), d]; askTv.draw?.() }, fullscreen (v) { full = v; repaint(); wake() }, mini (v) { mini = v; B.classList.toggle('mini', v); if (v) panel(null) }, awake () { wake() }, unparked () { if (!quietly) { wake(); pointer() } }, picinfo (d) { const redo = d.noRtx !== picinfo.noRtx || d.srcHdr !== picinfo.srcHdr; picinfo = d; paintHdr(); repaint(); if (redo) lazyPanel(['picture']) }, display (d) { display = d; repaint(); lazyPanel(['picture']) }, crop () {},
  'subs-busy' (v) { subsBusy = v; lazyPanel(['subs']) }, 'subs-found' (d) { found = d; lazyPanel(['subs']) }, 'subs-none' (d) { toast(`No ${d.langs.join(' or ')} subtitles found online`, 'warn') },
  sync (d) { const was = sync?.state; sync = d; if (d.state !== 'busy' && d.state !== 'error' && was === 'busy') toast(d.text, d.state === 'done' ? '' : 'warn'); if (d.state === 'error') toast(d.text, 'warn'); if (d.state === 'busy' && was === 'busy') { const i = $('#pbody .note .prog i'); if (i) { i.style.width = d.value * 100 + '%'; return } } lazyPanel(['subs']) },
  torrents (l) { const n = tors.length; tors = l; if (playing?.kind === 'torrent') paintMap(l.find(t => t.i != null)); if (view.kind === 'torrents' && !$('#home').hidden) renderTor(); else if (n !== l.length && !$('#home').hidden) renderHome(); repaint() }, tpeers (d) { if (addTorrent.line && !d.ready) addTorrent.line.textContent = `Found ${d.n} ${d.n === 1 ? 'person' : 'people'}, fetching the file list` },
  'torrent-open' (s) { addTorrent(s) }, browse (p) { showHome(); dir(p) }, shot (f) { toast('Saved to ' + f) }, fatal (t) { modal(el('h2', {}, 'Playback is not working'), el('p', {}, t), el('div', { class: 'foot' }, btn('Save a report', () => quiet(call('logs'))), btn('Close', closeModal, 'main'))) }
}
api.on((t, d) => { try { ON[t]?.(d) } catch (e) { console.error(t, e) } })

// HDR frames are stored with HDR brightness values; this curve turns them into a normal picture for the small previews.
;(() => { const n = 64; const t = []; const c1 = 0.8359375; const c2 = 18.8515625; const c3 = 18.6875; for (let i = 0; i < n; i++) { const e = Math.pow(i / (n - 1), 1 / 78.84375); const L = 10000 * Math.pow(Math.max(e - c1, 0) / (c2 - c3 * e), 1 / 0.1593017578125) / 203; const m = L * (1 + L / 16) / (1 + L * 0.55); t.push(clamp(m <= 0.0031308 ? 12.92 * m : 1.055 * Math.pow(m, 1 / 2.4) - 0.055, 0, 1).toFixed(4)) } for (const c of 'rgb') $('#pq' + c).setAttribute('tableValues', t.join(' ')) })()

call('boot').then(b => {
  W = b; upd = b.update || upd; casting = b.cast || null; paintCast(); S = b.settings; langs = b.langs; P = { ...b.props, ...P }; display = b.display; full = b.fullscreen; for (const [k] of Object.entries(langs)) MAP[k] = k
  for (const [a, k] of [['ron', 'ro'], ['rum', 'ro'], ['eng', 'en'], ['hun', 'hu'], ['deu', 'de'], ['ger', 'de'], ['fra', 'fr'], ['fre', 'fr'], ['spa', 'es'], ['ita', 'it'], ['por', 'pt'], ['pob', 'pt-br'], ['nld', 'nl'], ['dut', 'nl'], ['pol', 'pl'], ['ces', 'cs'], ['cze', 'cs'], ['slk', 'sk'], ['bul', 'bg'], ['rus', 'ru'], ['ukr', 'uk'], ['srp', 'sr'], ['hrv', 'hr'], ['slv', 'sl'], ['ell', 'el'], ['gre', 'el'], ['tur', 'tr'], ['swe', 'sv'], ['nor', 'no'], ['nob', 'no'], ['dan', 'da'], ['fin', 'fi'], ['est', 'et'], ['lav', 'lv'], ['lit', 'lt'], ['ara', 'ar'], ['heb', 'he'], ['fas', 'fa'], ['per', 'fa'], ['hin', 'hi'], ['ind', 'id'], ['vie', 'vi'], ['tha', 'th'], ['kor', 'ko'], ['jpn', 'ja'], ['zho', 'zh'], ['chi', 'zh']]) MAP[a] = k
  buildPlayer(); if (!W.recent.length && S.explorer.last) view = { kind: 'recent' }; renderHome(); if (b.cur) { playing = { ...b.cur, loading: !b.cur.loaded }; paintTitle(); showPlayer(); paintChapters() } else paint(); api.send('ready')
})
