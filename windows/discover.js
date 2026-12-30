// Films, series and anime worth watching, and the list of what was already seen. Shared with the TV app.
// Films and series come from Cinemeta (with IMDb ratings), anime from AniList. Neither needs an account or a key.
const CINE = 'https://v3-cinemeta.strem.io'; const ANI = 'https://graphql.anilist.co'; const { similar } = require('./subs')
const kept = new Map(); const HOUR = 36e5
async function get (url, body) {
  const k = url + (body || ''); const c = kept.get(k); if (c && Date.now() - c.at < 3 * HOUR) return c.v
  let r; for (let n = 0; ; n++) { r = await fetch(url, { signal: AbortSignal.timeout(20000), headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { method: 'POST', body } : {}) }); if (r.status !== 429 || n > 1) break; await new Promise(ok => setTimeout(ok, 2500 * (n + 1))) }
  if (!r.ok) throw new Error('The film database answered ' + r.status); const v = await r.json(); kept.set(k, { v, at: Date.now() }); if (kept.size > 200) kept.delete(kept.keys().next().value); return v
}
const TYPE = { film: 'movie', series: 'series' }; const plain = s => String(s || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&#0?39;|&rsquo;/g, "'").replace(/&amp;/g, '&').replace(/\n{2,}/g, '\n').trim()
function cine (m, kind) {
  const info = String(m.releaseInfo || m.year || ''); const y = /\d{4}/.exec(info); const l = x => Array.isArray(x) ? x.filter(Boolean) : []; const yt = (m.trailerStreams || [])[0]
  return { id: m.imdb_id || m.id, kind, title: m.name, year: y ? +y[0] : null, years: info, rating: +m.imdbRating || 0, genres: l(m.genres || m.genre), about: plain(m.description), poster: m.poster || '', people: [...l(m.director), ...l(m.cast)].slice(0, 8), out: m.released ? Date.parse(m.released) : null, country: m.country || '', length: m.runtime || '', trailer: yt ? 'https://www.youtube.com/watch?v=' + yt.ytId : '', link: 'https://www.imdb.com/title/' + (m.imdb_id || m.id) }
}
const japanese = i => /japan/i.test(i.country) && i.genres.includes('Animation') // these belong to anime
const FIELDS = 'id title{romaji english} seasonYear startDate{year} averageScore popularity genres description(asHtml:false) coverImage{large} episodes format status siteUrl duration trailer{id site} studios(isMain:true){nodes{name}} externalLinks{site url type}'
function ani (m) {
  const t = m.title || {}; const y = m.seasonYear || (m.startDate && m.startDate.year) || null
  return { id: 'al' + m.id, kind: 'anime', title: t.english || t.romaji, alt: t.romaji || '', year: y, years: String(y || ''), rating: (m.averageScore || 0) / 10, genres: m.genres || [], about: plain(m.description), poster: (m.coverImage || {}).large || '', people: ((m.studios || {}).nodes || []).map(s => s.name).slice(0, 2), out: null, episodes: m.episodes || null, format: m.format || '', ended: m.status === 'FINISHED', length: m.format === 'MOVIE' ? (m.duration ? m.duration + ' min' : 'Film') : m.episodes ? m.episodes + ' episodes' : '', trailer: m.trailer && m.trailer.site === 'youtube' ? 'https://www.youtube.com/watch?v=' + m.trailer.id : '', link: m.siteUrl, watch: (m.externalLinks || []).filter(l => l.type === 'STREAMING').map(l => ({ name: l.site, url: l.url })) }
}
const gql = async q => (await get(ANI, JSON.stringify({ query: q }))).data
const page = async (kind, extra, p, list = 'top') => { const a = [extra, p ? 'skip=' + p * 50 : ''].filter(Boolean).join('&'); const r = await get(`${CINE}/catalog/${TYPE[kind]}/${list}${a ? '/' + a : ''}.json`); return (r.metas || []).map(m => cine(m, kind)) }
const pages = async (kind, extra, n) => (await Promise.all(Array.from({ length: n }, (_, i) => page(kind, extra, i).catch(e => { if (i === 0) throw e; return [] })))).flat()
const once = l => { const s = new Set(); return l.filter(i => i && i.id && !s.has(i.id) && s.add(i.id)) }
const ready = l => once(l).filter(i => i.title && !japanese(i) && !(i.out && i.out > Date.now()) && !(i.year && i.year > new Date().getFullYear()))
const GENRES = { film: ['Action', 'Adventure', 'Animation', 'Biography', 'Comedy', 'Crime', 'Documentary', 'Drama', 'Family', 'Fantasy', 'History', 'Horror', 'Mystery', 'Romance', 'Sci-Fi', 'Sport', 'Thriller', 'War', 'Western'], series: ['Action', 'Adventure', 'Animation', 'Biography', 'Comedy', 'Crime', 'Documentary', 'Drama', 'Family', 'Fantasy', 'History', 'Horror', 'Mystery', 'Reality-TV', 'Romance', 'Sci-Fi', 'Sport', 'Thriller', 'War', 'Western'], anime: ['Action', 'Adventure', 'Comedy', 'Drama', 'Fantasy', 'Horror', 'Mecha', 'Music', 'Mystery', 'Psychological', 'Romance', 'Sci-Fi', 'Slice of Life', 'Sports', 'Supernatural', 'Thriller'] }

// sort: popular, top or new
async function browse ({ kind, sort = 'popular', genre = '', page: p = 0 }) {
  if (kind === 'anime') {
    const d = new Date(); const season = ['WINTER', 'SPRING', 'SUMMER', 'FALL'][Math.floor(d.getMonth() / 3)]; const g = genre && GENRES.anime.includes(genre) ? `,genre:"${genre}"` : ''
    const how = sort === 'new' ? `sort:POPULARITY_DESC,season:${season},seasonYear:${d.getFullYear()}` : sort === 'top' ? 'sort:SCORE_DESC,popularity_greater:20000' : 'sort:TRENDING_DESC,popularity_greater:5000'
    const r = await gql(`{Page(page:${p + 1},perPage:40){pageInfo{hasNextPage} media(type:ANIME,isAdult:false,format_in:[TV,TV_SHORT,MOVIE,ONA],status_not:NOT_YET_RELEASED,${how}${g}){${FIELDS}}}}`); return { items: r.Page.media.map(ani), more: r.Page.pageInfo.hasNextPage }
  }
  const g = genre && GENRES[kind].includes(genre) ? 'genre=' + encodeURIComponent(genre) : ''
  if (sort === 'top') { const l = ready(await pages(kind, g, 7)).filter(i => i.rating >= 7).sort((a, b) => b.rating - a.rating); return { items: l.slice(p * 40, p * 40 + 40), more: l.length > p * 40 + 40 } }
  if (sort === 'new') { const y = new Date().getFullYear(); const l = await page(kind, 'genre=' + y, p, 'year'); const m = l.length < 40 || p ? [] : await page(kind, 'genre=' + (y - 1), 0, 'year').catch(() => []); return { items: ready([...l, ...m]).filter(i => i.rating && (!genre || i.genres.includes(genre))), more: l.length >= 40 } }
  const l = await page(kind, g, p); return { items: ready(l), more: l.length >= 40 }
}
async function search (kind, q) {
  if (!q.trim()) return []; if (kind === 'anime') return (await gql(`{Page(perPage:20){media(type:ANIME,isAdult:false,search:${JSON.stringify(q)}){${FIELDS}}}}`)).Page.media.map(ani)
  const r = await get(`${CINE}/catalog/${TYPE[kind]}/top/search=${encodeURIComponent(q)}.json`); return once((r.metas || []).map(m => cine(m, kind)))
}
// Search results are short; this asks for everything, and for a series also which episode is the last one.
async function full (i) {
  if (i.kind === 'anime') return i.format && i.genres?.length ? i : ani((await gql(`{Media(id:${+i.id.slice(2)}){${FIELDS}}}`)).Media)
  const m = (await get(`${CINE}/meta/${TYPE[i.kind]}/${i.id}.json`)).meta; if (!m) return i; const r = cine(m, i.kind)
  if (i.kind === 'series') {
    r.guide = (m.videos || []).filter(x => x.season > 0 && (!x.released || Date.parse(x.released) < Date.now()))
      .map(x => ({ season: +x.season, episode: +(x.episode || x.number), title: String(x.name || x.title || '') }))
      .filter(x => Number.isInteger(x.season) && Number.isInteger(x.episode) && x.episode > 0)
      .sort((a, b) => a.season - b.season || a.episode - b.episode)
    const v = r.guide.at(-1)
    if (v) r.last = { season: v.season, episode: v.episode }
  }
  r.ended = /\d{4}\s*[-–]\s*\d{4}/.test(r.years) || /^\d{4}$/.test(r.years); return r
}

// ---------- tips ----------
// seen: what was watched, newest first. Tips look for the same kinds of story and the same people, and for good ratings.
async function tips ({ kind, seen = [], skip = [], genre = '' }) {
  const no = new Set([...seen.map(i => i.id), ...skip]); const mine = seen.filter(i => i.kind === kind).slice(0, 60); const fresh = l => once(l).filter(i => !no.has(i.id) && (!genre || i.genres.includes(genre)))
  const like = new Map(); mine.forEach((i, n) => { const w = Math.pow(0.5, n / 15); for (const g of i.genres || []) like.set(g, (like.get(g) || 0) + w) }); const fav = [...like].sort((a, b) => b[1] - a[1]).map(x => x[0])
  let pool; const said = new Map(); const votes = new Map()
  if (kind === 'anime') {
    const near = mine.slice(0, 12); const [a, b, r] = await Promise.all([browse({ kind, genre }), browse({ kind, sort: 'top', genre }), near.length ? gql('{' + near.map((i, n) => `a${n}:Media(id:${+i.id.slice(2)}){recommendations(sort:RATING_DESC,perPage:10){nodes{rating mediaRecommendation{type isAdult ${FIELDS}}}}}`).join(' ') + '}').catch(() => ({})) : {}])
    const rec = []; near.forEach((i, n) => { for (const x of ((r['a' + n] || {}).recommendations || {}).nodes || []) { const m = x.mediaRecommendation; if (!m || m.type !== 'ANIME' || m.isAdult || m.status === 'NOT_YET_RELEASED') continue; const j = ani(m); rec.push(j); const v = Math.log2(1 + Math.max(0, x.rating)) * Math.pow(0.5, n / 8); const o = votes.get(j.id) || { v: 0, top: 0 }; o.v += v; if (v > o.top) { o.top = v; said.set(j.id, 'Because you watched ' + i.title) } votes.set(j.id, o) } }); pool = fresh([...rec, ...a.items, ...b.items])
  } else { const g = x => x ? 'genre=' + encodeURIComponent(x) : ''; pool = fresh(ready((await Promise.all(genre ? [pages(kind, g(genre), 5)] : [pages(kind, '', 4), ...fav.filter(x => GENRES[kind].includes(x)).slice(0, 3).map(x => pages(kind, g(x), 2).catch(() => []))])).flat())).filter(i => i.rating) }
  const df = new Map(); for (const i of pool) for (const g of i.genres) df.set(g, (df.get(g) || 0) + 1); const idf = g => Math.log(1 + pool.length / (df.get(g) || 1)); const norm = Math.sqrt([...like].reduce((s, [g, w]) => s + (w * idf(g)) ** 2, 0)) || 1; const top = Math.max(1, ...[...votes.values()].map(o => o.v))
  const out = pool.map((i, n) => {
    const own = Math.sqrt(i.genres.reduce((s, g) => s + idf(g) ** 2, 0)) || 1; const taste = i.genres.reduce((s, g) => s + (like.get(g) || 0) * idf(g) * idf(g), 0) / norm / own; let best = 0; let why = said.get(i.id) || ''; let who = 0
    if (kind !== 'anime') for (const s of mine) { const both = (s.people || []).filter(p => i.people.includes(p)); const g = i.genres.filter(x => (s.genres || []).includes(x)).length / new Set([...i.genres, ...(s.genres || [])]).size; const v = g + both.length * 0.5; who = Math.max(who, Math.min(1, both.length / 2)); if (v > best && v >= 0.6) { best = v; why = both.length ? `With ${both[0]}, as in ${s.title}` : 'Because you watched ' + s.title } }
    const score = (mine.length ? 0.4 * taste + 0.2 * who : 0) + 0.45 * Math.max(0, (i.rating - 5) / 4.5) + 0.15 * (1 - n / pool.length) + 0.5 * ((votes.get(i.id) || {}).v || 0) / top; return { ...i, score, why }
  }).sort((a, b) => b.score - a.score)
  // The same reason not more than three times, so that one film does not fill the page.
  const used = new Map(); const first = []; const later = []; for (const i of out) { const n = used.get(i.why) || 0; if (i.why && n >= 3) later.push(i); else { used.set(i.why, n + 1); first.push(i) } } return [...first, ...later].slice(0, 120)
}

// ---------- the list ----------
// Finds what a finished video was. Better nothing than a wrong tick, so the name has to fit well.
async function identify (o) { return await match(o) || (o.anime ? match({ ...o, anime: false }) : null) } // a film can also lie in the anime folder
async function match ({ title, year, season, episode, anime, minutes }) {
  if (!title || title.length < 2) return null; const kind = anime ? 'anime' : episode != null ? 'series' : 'film'; if (kind === 'film' && !year && minutes < 60) return null
  const fit = i => Math.max(similar(title, i.title || ''), similar(title, i.alt || '')); const need = kind === 'film' && !year ? 0.97 : 0.85
  let l = await search(kind, title + (kind === 'anime' && season > 1 ? ' season ' + season : '')); if (kind === 'anime' && season > 1 && !l.length) l = await search(kind, title)
  const c = l.map((i, n) => ({ i, s: fit(i) - n * 0.004 })).filter(x => (kind === 'anime' && season > 1 ? x.s > 0.6 : x.s >= need) && (kind !== 'film' || !year || !x.i.year || Math.abs(x.i.year - year) <= 1)).sort((a, b) => b.s - a.s)[0]; return c ? full(c.i) : null
}
// A series counts as seen after its last episode; before that it is something you are watching.
const stage = (i, season, episode) => i.kind === 'film' || episode == null ? 'seen' : i.kind === 'anime' ? (i.format === 'MOVIE' || (i.episodes && episode >= i.episodes) ? 'seen' : 'started') : i.ended && i.last && (season > i.last.season || (season === i.last.season && episode >= i.last.episode)) ? 'seen' : 'started'
const small = i => ({ id: i.id, kind: i.kind, title: i.title, year: i.year, rating: i.rating, genres: i.genres, people: i.people, poster: i.poster, link: i.link, format: i.format, episodes: i.episodes, alt: i.alt })
module.exports = { browse, search, full, tips, identify, stage, small, GENRES }
