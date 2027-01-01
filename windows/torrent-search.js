// Public indexes are untrusted. Only return plain metadata, never a supplied URL or magnet.
const hashOK = h => typeof h === 'string' && /^[a-f0-9]{40}$/i.test(h) && !/^0+$/.test(h)
const number = v => Math.max(0, parseInt(String(v).replaceAll(',', ''), 10) || 0)
function bytes (s) {
  const m = /([\d.,]+)\s*([KMGT])i?B/i.exec(s)
  return m ? Math.round(Number(m[1].replaceAll(',', '')) * 1024 ** ('KMGT'.indexOf(m[2].toUpperCase()) + 1)) : 0
}
function plain (s) {
  const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
  return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]*>/g, '').replace(/&(amp|lt|gt|quot|apos|nbsp|#\d+|#x[\da-f]+);/gi, (_, k) => {
    const n = Number(k.slice(1).replace(/^x/i, '0x'))
    return entities[k] || (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '')
  }).trim()
}
function bay (body) {
  const list = JSON.parse(body)
  if (!Array.isArray(list)) throw Error()
  return list.filter(r => r && /^2\d\d$/.test(r.category)).map(r => ({
    name: r.name, hash: r.info_hash, seeds: r.seeders, peers: r.leechers, size: number(r.size)
  }))
}
function nyaa (body) {
  if (!/<channel>/i.test(body)) throw Error()
  return Array.from(body.matchAll(/<item>([\s\S]*?)<\/item>/gi), ([, item]) => {
    const tag = k => plain(new RegExp('<' + k + '>([\\s\\S]*?)</' + k + '>', 'i').exec(item)?.[1] || '')
    return { name: tag('title'), hash: tag('nyaa:infoHash'), seeds: tag('nyaa:seeders'), peers: tag('nyaa:leechers'), size: bytes(tag('nyaa:size')) }
  })
}
function csv (body) {
  const data = JSON.parse(body)
  const rows = Array.isArray(data) ? data : data.torrents
  // No categories here. Exclude obvious non-video downloads.
  return rows.filter(r => typeof r?.name === 'string' && !/\.(?:exe|msi|iso|apk|dmg|zip|rar|mp3|flac|pdf|epub)$/i.test(r.name))
    .map(r => ({ name: r.name, hash: r.infohash, seeds: r.seeders, peers: r.leechers, size: number(r.size_bytes) }))
}
function yts (body, year) {
  const { status, data } = JSON.parse(body)
  if (status !== 'ok' || !data) throw Error()
  if (data.movie_count === 0) return []
  return data.movies.filter(m => m?.title && (!year || String(m.year) === year)).flatMap(m =>
    (m.torrents || []).filter(Boolean).map(t => ({
      name: [m.title, m.year, t.quality, t.type, t.video_codec, m.language].filter(Boolean).join(' '),
      hash: t.hash, seeds: t.seeds, peers: t.peers, size: number(t.size_bytes) || bytes(t.size)
    })))
}
class IndexError extends Error {}
async function read (url, headers, showLookup = false) {
  const signal = AbortSignal.timeout(15000)
  try {
    const r = await fetch(url, { signal, headers, redirect: 'manual', credentials: 'omit' })
    // TVmaze's IMDb lookup redirects to its canonical show record.
    if (showLookup && !headers && [301, 302, 307, 308].includes(r.status)) {
      await r.body?.cancel()
      const next = new URL(r.headers.get('location') || '', url)
      if (next.origin !== 'https://api.tvmaze.com' || !/^\/shows\/\d+$/.test(next.pathname)) throw new IndexError('Unexpected guide redirect')
      return read(next.origin + next.pathname)
    }
    if (!r.ok) {
      await r.body?.cancel()
      const why = { 403: 'Access denied', 429: 'Rate limited', 451: 'Unavailable in this region' }
      throw new IndexError(why[r.status] || 'HTTP ' + r.status)
    }
    // Android QuickJS exposes a buffered response instead of a ReadableStream.
    if (!r.body && typeof r.arrayBuffer === 'function') {
      if ((await r.arrayBuffer()).byteLength > 2 ** 21) throw new IndexError('Response too large')
      return await r.text()
    }
    const chunks = []; let length = 0
    for await (const chunk of r.body) {
      length += chunk.length
      if (length > 2 ** 21) throw new IndexError('Response too large')
      chunks.push(chunk)
    }
    return Buffer.concat(chunks).toString()
  } catch (e) {
    if (e instanceof IndexError) throw e
    throw new IndexError(signal.aborted ? 'Timed out' : 'Connection failed')
  }
}

// Knaben provides both a multi-tracker catalog and a tracker-specific keyword search.
async function knaben (term, only1337x = false) {
  const filter = only1337x ? '&t=1337x' : ''
  const { hits } = JSON.parse(await read('https://api.knaben.org/v2/search?q=' + term + '&o=seeders&s=100' + filter))
  return hits.filter(r => r && (!only1337x || r.trackerId === '1337x') &&
    Array.isArray(r.categoryId) && r.categoryId.some(c => [2, 3, 6].includes(Math.floor(c / 1000000))))
    .map(r => ({ name: r.title, hash: r.hash, seeds: r.seeders, peers: r.peers, size: number(r.bytes),
      via: only1337x ? 'Knaben' : typeof r.tracker === 'string' ? r.tracker.slice(0, 40) : '' }))
}

// A film's festival and local release years can differ. Always prefer an exact year.
function titleQuery (q) {
  const m = /^(.+?)\s+\(?(19\d\d|20\d\d)\)?$/.exec(q)
  return m ? { title: m[1].trim(), year: m[2] } : { title: q }
}
const normalize = s => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

async function catalog1337x (q, catalogId) {
  const episode = /^(.+?)[ ._-]+s(\d{1,4})e(\d{1,4})$/i.exec(q)
  const kind = episode ? 'series' : 'movie'
  const { title, year } = titleQuery(episode ? episode[1] : q)
  let id = typeof catalogId === 'string' && /^tt\d{6,10}$/.test(catalogId) && catalogId
  if (!id) {
    const { metas } = JSON.parse(await read('https://v3-cinemeta.strem.io/catalog/' + kind + '/top/search=' + encodeURIComponent(title) + '.json'))
    const matches = metas.filter(m => typeof m?.name === 'string' && normalize(m.name) === normalize(title) && /^tt\d{6,10}$/.test(m.id))
    const gap = m => year ? Math.abs(parseInt(m.releaseInfo || m.year, 10) - Number(year)) : 0
    const match = matches.find(m => gap(m) === 0) || matches.find(m => gap(m) === 1)
    if (!match) return []
    id = match.id
  }
  if (episode) id += ':' + Number(episode[2]) + ':' + Number(episode[3])
  const { streams } = JSON.parse(await read('https://torrentio.strem.fun/providers=1337x/stream/' + kind + '/' + id + '.json'))
  const rows = []
  for (const stream of streams) {
    if (typeof stream?.title !== 'string' || !hashOK(stream.infoHash)) continue
    const lines = stream.title.trim().split(/\r?\n/)
    const info = lines.at(-1)
    if (lines.length < 2 || !/⚙️?\s*1337x\s*$/i.test(info)) continue
    rows.push({ name: lines[0], hash: stream.infoHash, seeds: /👤\s*([\d,]+)/.exec(info)?.[1],
      size: bytes(info), via: 'Torrentio', indexedEpisode: episode ? +episode[3] : undefined })
  }
  return rows
}

async function search1337x (q, catalogId) {
  // 1337x's HTML can be a verification page. Use attributed public metadata only.
  let failure
  try {
    const rows = await catalog1337x(q, catalogId)
    if (rows.length) return rows
  } catch (e) { failure = e }
  const rows = await knaben(encodeURIComponent(q), true)
  if (!rows.length && failure) throw failure
  return rows
}

async function torrentSearch (source, query, catalogId, series = false) {
  const q = typeof query === 'string' && query.trim()
  if (!q || q.length > 180) throw Error('Enter a title of up to 180 characters.')
  const term = encodeURIComponent(typeof q.toWellFormed === 'function' ? q.toWellFormed() : q)
  let rows
  try {
    switch (source) {
      case 'Nyaa': rows = nyaa(await read('https://nyaa.si/?page=rss&c=1_0&f=0&s=seeders&o=desc&q=' + term)); break
      case 'APIBay': rows = bay(await read('https://apibay.org/q.php?cat=200&q=' + term)); break
      case '1337x':
        rows = series && !/\bs\d{1,4}e\d{1,4}$/i.test(q) ? await knaben(term, true) : await search1337x(q, catalogId)
        break
      case 'Knaben': rows = await knaben(term); break
      case 'Torrents-CSV': rows = csv(await read('https://torrents-csv.com/service/search?size=100&q=' + term)); break
      case 'YTS': {
        const { title, year } = titleQuery(q)
        rows = yts(await read('https://movies-api.accel.li/api/v2/list_movies.json?limit=50&query_term=' + encodeURIComponent(title)), year)
        break
      }
      default: throw new IndexError('Unknown source')
    }
  } catch (e) { throw e instanceof IndexError ? e : Error('Index unavailable (unexpected response)') }
  return rows.filter(r => typeof r.name === 'string' && r.name.trim() && hashOK(r.hash)).slice(0, 100)
    .map(r => ({ ...r, source, name: r.name.trim().slice(0, 400), hash: r.hash.toLowerCase(), seeds: number(r.seeds), peers: r.peers == null ? null : number(r.peers) }))
}
// Only requested when the user opens a year-based episode guide.
async function numberedGuide (id) {
  if (!/^tt\d{6,10}$/.test(id)) return []
  const base = 'https://api.tvmaze.com/'
  const show = JSON.parse(await read(base + 'lookup/shows?imdb=' + id, undefined, true))
  if (!Number.isSafeInteger(show.id)) return []
  const episodes = JSON.parse(await read(base + 'shows/' + show.id + '/episodes'))
  return episodes.filter(e => Number.isInteger(e.season) && e.season > 0 && e.season < 1900 &&
    Number.isInteger(e.number) && e.number > 0 && (!e.airstamp || Date.parse(e.airstamp) <= Date.now()))
    .map(e => ({ season: e.season, episode: e.number, title: String(e.name || '').slice(0, 250) }))
}
// FileList uses an account-specific passkey. Keep it in the main process only
// for this session. Never send a download link to the public torrent engine.
let session
let connection = 0
const requests = []
const connected = () => !!session
function disconnectFileList () {
  connection++
  session = null
  return true
}
async function requestFileList (auth, params) {
  const now = Date.now()
  while (requests.length && requests[0] <= now - 3600000) requests.shift()
  if (requests.length >= 145) throw new IndexError('FileList hourly request limit reached. Try later.')
  requests.push(now)
  try {
    const data = await read('https://filelist.io/api.php?' + new URLSearchParams(params), { Authorization: auth })
    const rows = JSON.parse(data)
    if (!Array.isArray(rows)) throw new IndexError('FileList rejected the request. Check the username and API passkey.')
    return rows
  } catch (e) {
    // Network errors and the server's JSON body may contain sensitive details.
    if (e instanceof IndexError) {
      if (['HTTP 401', 'Access denied'].includes(e.message)) throw new IndexError('FileList denied access. Check the username and API passkey.')
      throw e
    }
    throw new IndexError('Unexpected FileList response.')
  }
}
async function connectFileList (username, key) {
  disconnectFileList()
  const id = connection
  if (typeof username !== 'string' || typeof key !== 'string' ||
      !/^[^\s:\x00-\x1f]{1,128}$/.test(username) || !/^[^\s\x00-\x1f]{1,256}$/.test(key)) throw new IndexError('Enter your FileList username and API passkey.')
  const auth = 'Basic ' + Buffer.from(username + ':' + key).toString('base64')
  const rows = await requestFileList(auth, { action: 'latest-torrents', limit: '1' })
  if (!rows.some(r => r?.name && (r.id || r.download_link))) throw new IndexError('FileList could not verify this account.')
  if (connection !== id) return false
  session = { auth }
  return true
}
async function fileListSearch (query) {
  if (!session) throw new IndexError('Connect to FileList first.')
  if (typeof query !== 'string' || !query.trim() || query.length > 180) throw new IndexError('Enter a title of up to 180 characters.')
  const current = session
  const rows = await requestFileList(current.auth, { action: 'search-torrents', type: 'name', query: query.trim() })
  if (current !== session) return []
  const results = []
  for (const r of rows) {
    const id = String(r?.id || /[?&]id=(\d+)(?:&|$)/.exec(r?.download_link)?.[1] || '')
    if (!/^[1-9]\d{0,14}$/.test(id) || typeof r.name !== 'string' || !r.name.trim()) continue
    results.push({ source: 'FileList', fileListId: id, name: r.name.trim().slice(0, 400),
      seeds: number(r.seeders), peers: number(r.leechers), size: number(r.size) })
    if (results.length >= 100) break
  }
  return results
}
module.exports = { torrentSearch, numberedGuide, connectFileList, disconnectFileList, fileListConnected: connected, fileListSearch }
