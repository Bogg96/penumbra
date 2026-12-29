'use strict'
function rankTorrents (rows, anime, order, minimum) {
  const unique = new Map()
  for (const r of rows) {
    if (r.seeds < minimum) continue
    const name = r.name
    const height = /2160p?|\b4k\b|\buhd\b/i.test(name) ? 2160 : /1080[pi]?/i.test(name) ? 1080 : /720p?/i.test(name) ? 720 : 0
    const poor = /\b(?:hdcam|camrip|cam|telesync|hdts|tsrip)\b/i.test(name)
    // Treat seeds as a rough availability signal. Larger releases need more headroom.
    const need = Math.max(height === 2160 ? 15 : height === 1080 ? 6 : 3, r.size > 25 * 1024 ** 3 ? 20 : 0)
    const healthy = r.seeds >= need && r.seeds * 4 >= r.peers
    const quality = poor ? -60 : height === 2160 ? 30 : height === 1080 ? 22 : height === 720 ? 12 : 0
    const bonus = /remux|blu[ .-]?ray|web[ .-]?dl/i.test(name) ? 3 : 0
    const score = (healthy ? 100 : r.seeds ? 45 : 0) + quality + bonus +
      (anime && r.source === 'Nyaa' ? 16 : 0) + Math.min(12, 2 * Math.log2(1 + r.seeds))
    const key = r.hash
    const old = unique.get(key)
    const best = !old || score > old.score ? { ...r, height, healthy, score } : old
    best.sources = [...new Set([...(old?.sources || []), r.source])].sort()
    unique.set(key, best)
  }
  return [...unique.values()].sort((a, b) => (order === 'Seeders' ? b.seeds - a.seeds : order === 'Size' ? a.size - b.size : 0) || b.score - a.score || b.seeds - a.seeds || a.name.localeCompare(b.name))
}
function searchTorrents (item, back) {
  const sources = ['Nyaa', '1337x', 'APIBay', 'Knaben', 'Torrents-CSV', 'YTS']
  let run = 0; let rows = []; let pending = 0; let failed = []
  const picker = (label, values, change) => el('select', { 'aria-label': label, onchange: change }, values.map(v => el('option', {}, v)))
  const mode = picker('Search mode', ['All sources', 'Anime', ...sources], search)
  if (item?.kind === 'anime') mode.value = 'Anime'
  const order = picker('Sort by', ['Best match', 'Seeders', 'Size'], draw)
  const minimum = picker('Minimum seeders', ['Any seeds', '5+ seeds', '10+ seeds', '25+ seeds', '50+ seeds'], draw)
  const query = el('input', { type: 'text', 'aria-label': 'Torrent title', placeholder: 'Title, year or episode', maxlength: 180,
    value: [item?.title, item?.kind === 'film' && item.year].filter(Boolean).join(' ').slice(0, 180),
    onkeydown: e => { if (e.key === 'Enter' && !e.isComposing) search() } })
  const initial = query.value.trim()
  const status = el('p', { role: 'status' })
  const list = el('div', { class: 'releases' })
  function draw () {
    const results = rankTorrents(rows, mode.value === 'Anime', order.value, parseInt(minimum.value) || 0)
    const state = pending ? 'Searching…' : results.length ? 'Select a release to stream.' : rows.length ? 'Lower the seed filter.' : failed.length ? 'No matches from available sources.' : 'No results. Try a shorter title.'
    status.textContent = [results.length ? String(results.length) + ' results' : '', state, failed.length ? 'Unavailable — ' + failed.join(', ') : ''].filter(Boolean).join(' · ')
    const focused = document.activeElement?.dataset.release
    list.replaceChildren(...results.map(r => {
      const label = r.sources.length > 1 ? r.sources.join(' + ') : r.via ? r.source + ' (' + r.via + ')' : r.source
      const info = [label, r.height && r.height + 'p', r.size && size(r.size), r.peers != null && r.peers + ' leechers', !r.healthy && 'May buffer'].filter(Boolean).join(' · ')
      return el('button', { class: 'opt', 'data-release': r.hash, onclick: () => openRelease(r) },
        I('play'), el('span', {}, el('b', {}, r.name), el('small', {}, info)), el('strong', { class: r.healthy ? 'ready' : 'dim' }, r.seeds + ' seeds'))
    }))
    if (focused) Array.from(list.children).find(b => b.dataset.release === focused)?.focus({ preventScroll: true })
  }
  function openRelease (r) {
    closeModal()
    addTorrent('magnet:?xt=urn:btih:' + r.hash + '&dn=' + encodeURIComponent(r.name.toWellFormed()))
  }
  function search () {
    const term = query.value.trim()
    const id = ++run
    rows = []; failed = []; list.replaceChildren(); list.scrollTop = 0
    if (!term) { status.textContent = 'Enter a title to search.'; query.focus(); return }
    const selected = sources.includes(mode.value) ? [mode.value] : sources
    pending = selected.length; draw()
    for (const source of selected) {
      const filmId = source === '1337x' && item?.kind === 'film' && term === initial ? item.id : null
      api.call('torrentSearch', source, term, filmId).catch(() => null).then(reply => {
        if (id !== run || !list.isConnected) return
        if (Array.isArray(reply?.ok)) rows.push(...reply.ok)
        else failed.push(reply?.err ? source + ' (' + reply.err + ')' : source)
        pending--; draw()
      })
    }
  }
  modal(el('h2', {}, 'Search torrents'), el('div', { class: 'releaseQuery' }, query, btn('Search', search, 'main', 'search')),
    el('div', { class: 'links' }, mode, order, minimum),
    el('p', { class: 'indexes' }, 'Search six sources. Anime favors Nyaa.si. 1337x uses Cinemeta, Torrentio and Knaben.'),
    status, list, el('div', { class: 'foot' }, back && btn('Back to title', back), btn('Close', closeModal)))
  $('#modal .box').classList.add('big')
  query.focus()
  if (item) search()
}
if (typeof module !== 'undefined') module.exports = { rankTorrents }
