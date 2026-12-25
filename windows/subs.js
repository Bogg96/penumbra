// Finds, ranks, downloads and cleans up subtitles from several sources.
const fs = require('fs'); const path = require('path'); const names = require('./names')
const { unzipSync } = require('fflate')
const UA = 'Penumbra/1.0'
const LANGS = { ro: ['Romanian', 'ron', 'rum'], en: ['English', 'eng'], hu: ['Hungarian', 'hun'], de: ['German', 'deu', 'ger'], fr: ['French', 'fra', 'fre'], es: ['Spanish', 'spa'], it: ['Italian', 'ita'], pt: ['Portuguese', 'por'], 'pt-br': ['Portuguese (Brazil)', 'pob'], nl: ['Dutch', 'nld', 'dut'], pl: ['Polish', 'pol'], cs: ['Czech', 'ces', 'cze'], sk: ['Slovak', 'slk', 'slo'], bg: ['Bulgarian', 'bul'], ru: ['Russian', 'rus'], uk: ['Ukrainian', 'ukr'], sr: ['Serbian', 'srp', 'scc'], hr: ['Croatian', 'hrv'], sl: ['Slovenian', 'slv'], el: ['Greek', 'ell', 'gre'], tr: ['Turkish', 'tur'], sv: ['Swedish', 'swe'], no: ['Norwegian', 'nor', 'nob'], da: ['Danish', 'dan'], fi: ['Finnish', 'fin'], et: ['Estonian', 'est'], lv: ['Latvian', 'lav'], lt: ['Lithuanian', 'lit'], ar: ['Arabic', 'ara'], he: ['Hebrew', 'heb'], fa: ['Persian', 'fas', 'per'], hi: ['Hindi', 'hin'], id: ['Indonesian', 'ind'], vi: ['Vietnamese', 'vie'], th: ['Thai', 'tha'], ko: ['Korean', 'kor'], ja: ['Japanese', 'jpn'], zh: ['Chinese', 'zho', 'chi', 'zht', 'zhe'] }
const TO2 = {}; for (const [k, v] of Object.entries(LANGS)) { TO2[k] = k; for (const x of v) TO2[x.toLowerCase()] = k }
Object.assign(TO2, { 'brazilian portuguese': 'pt-br', 'brazillian portuguese': 'pt-br', 'brazilian-portuguese': 'pt-br', 'brazillian-portuguese': 'pt-br', 'farsi/persian': 'fa', ger: 'de', ung: 'hu', gre: 'el' })
const lang2 = l => { l = String(l || '').toLowerCase(); return TO2[l] || TO2[l.replace(/_/g, '-')] || TO2[l.split('-')[0]] || l }
const langName = l => (LANGS[lang2(l)] || [l])[0]

async function get (url, o = {}) {
  const r = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(o.timeout || 15000), headers: { 'User-Agent': UA, ...(o.headers || {}) } })
  if (!r.ok) { const e = new Error('HTTP ' + r.status); e.status = r.status; throw e }
  return o.as === 'json' ? r.json() : o.as === 'buf' ? Buffer.from(await r.arrayBuffer()) : r.text()
}
const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim()
function similar (a, b) { // 0..1, by shared words
  const A = norm(a).split(' ').filter(Boolean); const B = new Set(norm(b).split(' ').filter(Boolean)); if (!A.length || !B.size) return 0
  const hit = A.filter(x => B.has(x)).length; return 2 * hit / (A.length + B.size)
}

// Which film or show is this? IMDb's own search box, no key needed.
async function identify (q) {
  const s = (q.title + (q.year ? ' ' + q.year : '')).trim()
  const look = async t => ((await get('https://v3.sg.media-imdb.com/suggestion/x/' + encodeURIComponent(t.toLowerCase()) + '.json', { as: 'json' })).d || []).filter(x => /^tt\d+/.test(x.id))
  let d = await look(s); if (!d.length && q.year) d = await look(q.title)
  const tv = q.episode != null
  return d.map(x => {
    const isTv = /tvSeries|tvMiniSeries/.test(x.qid); let sc = similar(q.title, x.l) * 10
    if (q.year && x.y) sc += x.y === q.year ? 4 : Math.abs(x.y - q.year) === 1 ? 2 : -3
    sc += tv === isTv ? 4 : -4; if (/short|video|musicVideo|podcast|videoGame/i.test(x.qid || 'video')) sc -= 4
    sc -= Math.log10((x.rank || 1e6)) * 0.4
    return { id: x.id, title: x.l, year: x.y, tv: isTv, score: sc, poster: x.i && x.i.imageUrl ? x.i.imageUrl.replace('._V1_.', '._V1_UX240.') : null }
  }).sort((a, b) => b.score - a.score)
}

const SOURCES = {
  opensubtitles: { name: 'OpenSubtitles', async find (q) {
    const p = q.episode != null ? `series/${q.imdb}:${q.season}:${q.episode}` : `movie/${q.imdb}`
    const j = await get(`https://opensubtitles-v3.strem.io/subtitles/${p}.json`, { as: 'json' })
    return (j.subtitles || []).map(x => ({ lang: lang2(x.lang), release: x.movieReleaseName || x.subtitleFileName || '', file: x.subtitleFileName || '', url: x.url, fps: x.fpsMilli ? x.fpsMilli / 1000 : null, group: x.g }))
  } },
  yify: { name: 'YIFY Subtitles', async find (q) {
    if (q.episode != null) return []
    const h = await get('https://yifysubtitles.ch/movie-imdb/' + q.imdb); return parseYify(h)
  } },
  gestdown: { name: 'Addic7ed', async find (q) {
    if (q.episode == null) return []
    const B = 'https://api.gestdown.info'
    const sh = ((await get(`${B}/shows/search/${encodeURIComponent(q.title)}`, { as: 'json' })).shows || []).map(x => ({ x, s: similar(q.title, x.name) })).sort((a, b) => b.s - a.s)[0]
    if (!sh || sh.s < 0.6) return []
    const out = await Promise.all(q.langs.filter(l => LANGS[l]).map(async l => {
      try { return ((await get(`${B}/subtitles/get/${sh.x.id}/${q.season}/${q.episode}/${encodeURIComponent(LANGS[l][0])}`, { as: 'json' })).matchingSubtitles || []).map(x => ({ lang: l, release: x.release || x.version || '', file: '', url: B + x.downloadUri, hi: x.hearingImpaired, note: x.completed === false ? 'unfinished' : '' })) } catch { return [] }
    })); return out.flat()
  } },
  subsro: { name: 'Subs.ro', key: true, async find (q, key) {
    const M = { ro: 'ro', en: 'en', it: 'ita', fr: 'fra', de: 'ger', hu: 'ung', el: 'gre', pt: 'por', es: 'spa' }
    const H = { 'X-Subs-Api-Key': key }
    const out = await Promise.all(q.langs.filter(l => M[l]).map(async l => ((await get(`https://api.subs.ro/v1.0/search/imdbid/${q.imdb}?language=${M[l]}`, { as: 'json', headers: H })).items || []).map(x => ({ lang: l, release: x.description || x.title || '', file: x.title, url: `https://api.subs.ro/v1.0/subtitle/${x.id}/download`, headers: H, bonus: l === 'ro' ? 6 : 0 }))))
    return out.flat()
  } },
  subdl: { name: 'SubDL', key: true, async find (q, key) {
    const u = new URL('https://api.subdl.com/api/v1/subtitles'); const s = { api_key: key, imdb_id: q.imdb, type: q.episode != null ? 'tv' : 'movie', languages: q.langs.map(l => l === 'pt-br' ? 'BR_PT' : l.toUpperCase()).join(','), subs_per_page: '30' }
    if (q.episode != null) { s.season_number = q.season; s.episode_number = q.episode }
    for (const k in s) u.searchParams.set(k, s[k])
    return ((await get(u, { as: 'json' })).subtitles || []).map(x => ({ lang: lang2(x.lang || x.language), release: x.release_name || x.name || '', file: x.name || '', url: 'https://dl.subdl.com' + x.url, hi: x.hi }))
  } }
}
function parseYify (h) {
  const out = []
  for (const row of h.split(/<tr\b/i).slice(1)) {
    const m = row.match(/href="(\/subtitles\/([^"]+))"[^>]*>([\s\S]*?)<\/a>/i); if (!m) continue
    const s = m[2].match(/^(.*)-yify-(\d+)$/); if (!s) continue
    const ln = (row.match(/sub-lang[^>]*>([^<]+)</i) || [])[1] || (s[1].match(/-\d{4}-(.+)$/) || [])[1] || ''
    const rel = m[3].replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/^\s*subtitle\s+/i, '').replace(/&amp;/g, '&').trim()
    out.push({ lang: lang2(ln.trim()), release: rel, file: '', url: `https://yifysubtitles.ch/subtitle/${m[2]}.zip`, page: 'https://yifysubtitles.ch' + m[1], hi: /hi-subtitle|hearing/i.test(row), votes: +(row.match(/label[^>]*>\s*(-?\d+)/) || [])[1] || 0 })
  }
  return out
}

const SRC_FAMILY = { Remux: 'disc', BluRay: 'disc', 'HD-DVD': 'disc', DVD: 'dvd', WEB: 'web', HDTV: 'tv' }
// 0 to 100: how likely the timing and content fit this file.
function rank (sub, q) {
  const me = q.parsed; const lines = String(sub.release).split(/\n+/).concat(sub.file || []).filter(Boolean); let best = -99
  for (const l of lines.length ? lines : ['']) {
    const p = names.parse(l + '.srt'); let s = 40
    const t = similar(q.title, p.title); if (p.title && l.length > 6) s += t > 0.75 ? 8 : t > 0.45 ? 0 : -30
    if (p.year && q.year) s += p.year === q.year ? 4 : -25
    if (q.episode != null && p.episode != null) s += p.episode === q.episode && p.season === q.season ? 6 : -60
    if (q.episode == null && p.episode != null && !p.anime) s -= 40
    if (me.group && p.group && norm(me.group) === norm(p.group)) s += 22
    if (me.source && p.source) s += me.source === p.source ? 14 : SRC_FAMILY[me.source] === SRC_FAMILY[p.source] ? 11 : -6
    if (me.res && me.res === p.res) s += 4
    if (/\b(cd ?[1-9]|disc ?[1-9]|part ?[1-9] ?of)\b/i.test(l.replace(/[._]/g, ' '))) s -= 40
    if (/\bforced|forzados|\bsdh commentary|commentary\b/i.test(l)) s -= 25
    best = Math.max(best, s)
  }
  if (sub.fps && q.fps) best += Math.abs(sub.fps - q.fps) < 0.05 ? 9 : -12
  if (sub.group === '1') best += 5; else if (sub.group && +sub.group > 20) best -= 6
  if (sub.hi) best -= 3; if (sub.note) best -= 10
  best += (sub.bonus || 0) + Math.max(-4, Math.min(4, sub.votes || 0))
  return Math.max(0, Math.min(100, Math.round(best)))
}

async function search (file, o) { // o: {langs, keys, sources, fps, override, folder}
  let p = names.parse(file)
  if (!o.override && ((!p.year && p.episode == null) || p.title.length < 3) && o.folder) { const f = names.parse(o.folder); if (f.year || f.episode != null) p = { ...p, title: f.title, year: f.year } }
  if (o.override) p = { ...p, title: o.override.title ?? p.title, year: o.override.year ?? null, season: o.override.season ?? null, episode: o.override.episode ?? null }
  const q = { title: p.title, year: p.year, season: p.season ?? (p.episode != null ? 1 : null), episode: p.episode, langs: o.langs.map(lang2), fps: o.fps, parsed: p }
  const matches = o.override?.imdb ? [{ id: o.override.imdb, title: q.title, year: q.year }] : await identify(q)
  const errors = []; if (!matches.length) return { query: q, matches: [], match: null, subs: [], errors: [{ source: 'IMDb', error: 'No film or show found with this name' }] }
  const m = matches[0]; q.imdb = m.id; const confident = similar(q.title, m.title) >= 0.6 && (!q.year || !m.year || Math.abs(q.year - m.year) <= 1) || (p.anime && m.tv && norm(q.title).split(' ').some(w => w.length > 4 && norm(m.title).split(' ').includes(w))); if (!o.override?.imdb) { q.title = m.title; q.year = q.episode == null ? (m.year || q.year) : null }
  const used = Object.entries(SOURCES).filter(([k, s]) => o.sources[k] !== false && (!s.key || o.keys[k]))
  const all = (await Promise.all(used.map(async ([k, s]) => {
    try { return (await s.find(q, o.keys[k])).map(x => ({ ...x, source: k, sourceName: s.name })) } catch (e) { errors.push({ source: s.name, error: e.status === 401 || e.status === 403 ? 'The key was not accepted' : e.status === 429 ? 'Daily limit reached' : e.status === 404 ? 'Nothing for this title' : 'Not reachable (' + (e.cause?.code || e.message) + ')' }); return [] }
  }))).flat()
  const seen = new Set()
  const subs = all.filter(x => q.langs.includes(x.lang) && !seen.has(x.url) && seen.add(x.url)).map(x => ({ ...x, langName: langName(x.lang), score: rank(x, q) }))
    .sort((a, b) => q.langs.indexOf(a.lang) - q.langs.indexOf(b.lang) || b.score - a.score)
  return { confident, query: { title: q.title, year: q.year, season: q.season, episode: q.episode, imdb: q.imdb }, match: m, matches: matches.slice(0, 8), subs, errors }
}

const CP = { ro: 'windows-1250', hu: 'windows-1250', pl: 'windows-1250', cs: 'windows-1250', sk: 'windows-1250', hr: 'windows-1250', sl: 'windows-1250', sr: 'windows-1250', ru: 'windows-1251', bg: 'windows-1251', uk: 'windows-1251', el: 'windows-1253', tr: 'windows-1254', he: 'windows-1255', ar: 'windows-1256', fa: 'windows-1256', et: 'windows-1257', lv: 'windows-1257', lt: 'windows-1257', ja: 'shift_jis', ko: 'euc-kr', zh: 'gb18030', th: 'windows-874' }
function decode (buf, lang) {
  let t
  if (buf[0] === 0xff && buf[1] === 0xfe) t = new TextDecoder('utf-16le').decode(buf)
  else if (buf[0] === 0xfe && buf[1] === 0xff) t = new TextDecoder('utf-16be').decode(buf)
  else { try { t = new TextDecoder('utf-8', { fatal: true }).decode(buf) } catch { t = new TextDecoder(CP[lang] || 'windows-1252').decode(buf) } }
  t = t.replace(/^\ufeff/, '')
  if (lang === 'ro') {
    // Romanian text saved with the wrong code page shows "º" and "þ" instead of "ș" and "ț".
    if (/[ºþªÞ]/.test(t) && !/[șşțţ]/i.test(t)) t = t.replace(/º/g, 'ș').replace(/ª/g, 'Ș').replace(/þ/g, 'ț').replace(/Þ/g, 'Ț').replace(/ã/g, 'ă').replace(/Ã/g, 'Ă')
    t = t.replace(/ş/g, 'ș').replace(/Ş/g, 'Ș').replace(/ţ/g, 'ț').replace(/Ţ/g, 'Ț')
  }
  return t
}
async function unpack (buf, q) {
  let files = []
  if (buf[0] === 0x50 && buf[1] === 0x4b) files = Object.entries(unzipSync(buf, { filter: f => f.originalSize < 20e6 })).map(([n, d]) => ({ n, d: Buffer.from(d) }))
  else if (buf.subarray(0, 4).toString('latin1') === 'Rar!') {
    const { createExtractorFromData } = require('node-unrar-js'); const ex = await createExtractorFromData({ data: new Uint8Array(buf).buffer })
    files = [...ex.extract({ files: h => h.unpSize < 20e6 }).files].filter(f => f.extraction).map(f => ({ n: f.fileHeader.name, d: Buffer.from(f.extraction) }))
  } else return { n: 'sub.srt', d: buf }
  files = files.filter(f => /\.(srt|ass|ssa|sub|vtt|smi)$/i.test(f.n) && f.d.length > 40); if (!files.length) throw new Error('The archive has no subtitle file in it')
  const sc = f => { const p = names.parse(f.n); let s = q.parsed ? similar(path.basename(q.parsed.raw || ''), path.basename(f.n)) * 5 : 0; if (q.episode != null) s += p.episode === q.episode && (p.season == null || p.season === q.season) ? 20 : p.episode != null ? -20 : 0; if (/forced/i.test(f.n)) s -= 5; if (/\.srt$/i.test(f.n)) s += 1; return s }
  return files.sort((a, b) => sc(b) - sc(a))[0]
}
async function download (sub, q, dest) { // dest: path without extension
  return store(await get(sub.url, { as: 'buf', headers: sub.headers, timeout: 25000 }), sub, q, dest)
}
async function store (buf, sub, q, dest) {
  const f = await unpack(buf, q); const text = decode(f.d, sub.lang)
  let ext = /^\s*\[script info\]/i.test(text) ? '.ass' : /^\s*WEBVTT/.test(text) ? '.vtt' : /^\{\d+\}\{\d+\}/m.test(text.slice(0, 400)) ? '.sub' : '.srt'
  if (ext === '.srt' && !/\d+:\d\d:\d\d[,.]\d+\s*-->/.test(text)) throw new Error('The download was not a subtitle file')
  let out = text
  if (ext === '.sub') { out = toSrt(parseSub(text, q.fps)); ext = '.srt' }
  const file = dest + '.' + sub.lang + ext; fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, '\ufeff' + out); return file
}
const T = (h, m, s, f) => +h * 3600 + +m * 60 + +s + +('0.' + f)
function parseSub (text, fps = 23.976) { // [{a, b, text}] in seconds
  const ev = []
  if (/^\s*\[script info\]/i.test(text)) { for (const m of text.matchAll(/^Dialogue:\s*[^,]*,(\d+):(\d+):(\d+)\.(\d+),(\d+):(\d+):(\d+)\.(\d+),(?:[^,]*,){6}(.*)$/gm)) ev.push({ a: T(m[1], m[2], m[3], m[4]), b: T(m[5], m[6], m[7], m[8]), text: m[9].replace(/\{[^}]*\}/g, '').replace(/\\N/g, '\n') }) } else if (/^\{\d+\}\{\d+\}/m.test(text.slice(0, 400))) {
    const f1 = text.match(/^\{1\}\{1\}([\d.]+)/m); if (f1) fps = +f1[1] || fps
    for (const m of text.matchAll(/^\{(\d+)\}\{(\d+)\}(.*)$/gm)) if (+m[1] > 1) ev.push({ a: m[1] / fps, b: m[2] / fps, text: m[3].replace(/\{[^}]*\}/g, '').replace(/\|/g, '\n') })
  } else {
    const re = /(?:(\d+):)?(\d+):(\d+)[,.](\d+)\s*-->\s*(?:(\d+):)?(\d+):(\d+)[,.](\d+)[^\n]*\n([\s\S]*?)(?=\n\s*\n|\n\s*\d+\s*\n\s*(?:\d+:)?\d+:\d+[,.]\d+\s*-->|$)/g
    for (const m of text.replace(/\r/g, '').matchAll(re)) ev.push({ a: T(m[1] || 0, m[2], m[3], m[4]), b: T(m[5] || 0, m[6], m[7], m[8]), text: m[9].trim() })
  }
  return ev.filter(e => e.b > e.a).sort((x, y) => x.a - y.a)
}
const ts = t => { t = Math.max(0, Math.round(t * 1000)); const p = (n, l = 2) => String(n).padStart(l, '0'); return `${p(Math.floor(t / 3600000))}:${p(Math.floor(t / 60000) % 60)}:${p(Math.floor(t / 1000) % 60)},${p(t % 1000, 3)}` }
const toSrt = ev => ev.map((e, i) => `${i + 1}\r\n${ts(e.a)} --> ${ts(e.b)}\r\n${e.text.replace(/\n/g, '\r\n')}\r\n`).join('\r\n')
// Writes new times into an existing subtitle, keeping all styling.
function retime (text, scale, delay) {
  if (/^\s*\[script info\]/i.test(text)) { const f = t => { t = Math.max(0, Math.round(t * 100)); return `${Math.floor(t / 360000)}:${String(Math.floor(t / 6000) % 60).padStart(2, 0)}:${String(Math.floor(t / 100) % 60).padStart(2, 0)}.${String(t % 100).padStart(2, 0)}` }; return text.replace(/^(Dialogue:\s*[^,]*,)(\d+):(\d+):(\d+)\.(\d+),(\d+):(\d+):(\d+)\.(\d+)/gm, (_, h, ...m) => h + f(T(...m.slice(0, 4)) * scale + delay) + ',' + f(T(...m.slice(4, 8)) * scale + delay)) }
  return text.replace(/(?:(\d+):)?(\d\d):(\d\d)([,.])(\d{3})/g, (_, h, m, s, sep, ms) => ts(T(h || 0, m, s, ms) * scale + delay).replace(',', sep))
}
module.exports = { search, download, store, identify, rank, parseYify, decode, parseSub, toSrt, retime, unpack, LANGS, lang2, langName, SOURCES, similar }
