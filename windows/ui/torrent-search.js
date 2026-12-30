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
function episodePicker (item, reset) {
  const suggested = Episodes.seasonOf(item?.title || '')
  const number = (label, max) => el('input', { type: 'number', min: 1, max, 'aria-label': label, oninput: reset })
  const season = number('Season', 999)
  const seasons = el('datalist', { id: 'release-seasons' })
  season.setAttribute('list', seasons.id)
  season.value = item?.season || suggested
  const episode = el('select', { 'aria-label': 'Episode', onchange: () => {
    custom.hidden = episode.value !== 'other'
    if (!custom.hidden) custom.focus()
    reset()
  } })
  const custom = number('Episode number', 9999)
  custom.placeholder = 'Number'
  const toggle = el('input', { type: 'checkbox', checked: Episodes.episodic(item), onchange: () => { fields.hidden = !toggle.checked; reset() } })
  const fields = el('div', { class: 'episodeFields', hidden: !toggle.checked },
    el('label', {}, 'Season', season), seasons, el('label', {}, 'Episode', episode), custom)
  const row = el('div', { class: 'episodeRow' }, el('label', {}, toggle, 'Series'), fields)
  let guide = item?.guide || []
  let numbers = []
  function populate (preserve = false) {
    const prev = preserve && episode.value
    const entries = new Map(guide.filter(x => x.season === +season.value).map(x => [x.episode, x.title]))
    if (item?.kind === 'anime' && +season.value === suggested) {
      for (let n = 1; n <= Math.min(item.episodes || 0, 9999); n++) entries.set(n, '')
    }
    numbers = [...entries.keys()]
    episode.replaceChildren(el('option', { value: '0' }, 'Whole season'),
      ...numbers.map(n => el('option', { value: String(n) }, n + (entries.get(n) ? ' · ' + entries.get(n) : ''))),
      el('option', { value: 'other' }, 'Enter number…'))
    if (prev) episode.value = prev
    custom.hidden = episode.value !== 'other'
    seasons.replaceChildren(...[...new Set(guide.map(x => x.season))].map(n => el('option', { value: String(n) })))
  }
  season.addEventListener('input', () => populate())
  populate()
  if (item?.kind === 'series' && !item.guide) {
    api.call('discoverFull', item).then(r => {
      if (!row.isConnected || !r?.ok?.guide) return
      guide = item.guide = r.ok.guide
      populate(true)
    }).catch(() => {})
  }
  function read (anime, original) {
    if (!toggle.checked) return null
    const input = custom.hidden ? episode : custom
    if (!season.value || !season.validity.valid || !input.value || !input.validity.valid) return false
    return { season: +season.value, episode: +input.value, anime: anime || item?.kind === 'anime',
      alt: original && item?.alt, numbers: original ? numbers : [], count: original ? numbers.at(-1) : null }
  }
  return { row, read, toggle }
}

function searchTorrents (item, back) {
  const sources = ['Nyaa', '1337x', 'APIBay', 'Knaben', 'Torrents-CSV', 'YTS']
  let run = 0; let rows = []; let pending = 0; let failed = []; let pick; let started = false
  const picker = (label, values, change) => el('select', { 'aria-label': label, onchange: change }, values.map(v => el('option', {}, v)))
  const mode = picker('Search mode', ['All sources', 'Anime', ...sources], () => { if (started) search() })
  if (item?.kind === 'anime') mode.value = 'Anime'
  const order = picker('Sort by', ['Best match', 'Seeders', 'Size'], draw)
  const minimum = picker('Minimum seeders', ['Any seeds', '5+ seeds', '10+ seeds', '25+ seeds', '50+ seeds'], draw)
  const query = el('input', { type: 'text', 'aria-label': 'Torrent title', placeholder: 'Title, year or episode', maxlength: 180,
    value: [item?.title, item?.kind === 'film' && item.year].filter(Boolean).join(' ').slice(0, 180), oninput: reset })
  const initial = query.value.trim()
  const status = el('p', { role: 'status' })
  const list = el('div', { class: 'releases' })
  const more = btn('Find more episodes', () => more.search())
  const series = episodePicker(item, reset)
  const help = el('p', { class: 'indexes' })
  function reset () {
    run++; rows = []; pending = 0; started = false; list.replaceChildren(); more.hidden = true
    status.textContent = ''
    mode.lastElementChild.disabled = series.toggle.checked
    if (series.toggle.checked && mode.value === 'YTS') mode.value = 'All sources'
    help.textContent = series.toggle.checked
      ? 'Choose a whole season or one episode. Pack matches are estimated from titles. Check the files when opening.'
      : 'Search six sources. Anime favors Nyaa.si. 1337x uses Cinemeta, Torrentio and Knaben.'
  }
  function draw () {
    if (!started) return
    const results = rankTorrents(rows, mode.value === 'Anime', order.value, parseInt(minimum.value) || 0)
    if (pick) results.sort((a, b) =>
      (order.value === 'Best match' ? Number(!!b.seeds) - Number(!!a.seeds) : 0) ||
      a.coverage.tier - b.coverage.tier ||
      (a.coverage.tier === 2 && !pick.episode ? a.coverage.number - b.coverage.number : 0))
    const state = pending ? 'Searching…' : results.length ? 'Select a release to stream.' : rows.length ? 'Lower the seed filter.' : failed.length ? 'No matches from available sources.' : 'No results. Try a shorter title.'
    status.textContent = [pick && Episodes.code(pick.season, pick.episode), results.length ? String(results.length) + ' results' : '', state, failed.length ? 'Unavailable — ' + failed.join(', ') : ''].filter(Boolean).join(' · ')
    const focused = document.activeElement?.dataset.release
    list.replaceChildren(...results.map(r => {
      const label = r.sources.length > 1 ? r.sources.join(' + ') : r.via ? r.source + ' (' + r.via + ')' : r.source
      const info = [label, r.height && r.height + 'p', r.size && size(r.size), r.peers != null && r.peers + ' leechers', !r.healthy && 'May buffer'].filter(Boolean).join(' · ')
      return el('button', { class: 'opt', 'data-release': r.hash, onclick: () => openRelease(r) },
        I('play'), el('span', {}, r.coverage && el('small', { class: 'coverage' }, r.coverage.label), el('b', {}, r.name), el('small', {}, info)), el('strong', { class: r.healthy ? 'ready' : 'dim' }, r.seeds + ' seeds'))
    }))
    if (focused) Array.from(list.children).find(b => b.dataset.release === focused)?.focus({ preventScroll: true })
  }
  function openRelease (r) {
    closeModal()
    const target = pick && { ...pick, singleSeason: r.coverage.singleSeason }
    addTorrent('magnet:?xt=urn:btih:' + r.hash + '&dn=' + encodeURIComponent(r.name.toWellFormed()), target)
  }
  async function search () {
    reset()
    const term = query.value.trim()
    const id = run
    const active = () => id === run && list.isConnected
    if (!term) { status.textContent = 'Enter a title to search.'; query.focus(); return }
    pick = series.read(mode.value === 'Anime' || mode.value === 'Nyaa', term === initial)
    if (pick === false) { status.textContent = 'Enter a season from 1 to 999 and an episode from 1 to 9999, or choose Whole season.'; return }
    started = true; failed = []; list.scrollTop = 0
    const selected = sources.includes(mode.value) ? [mode.value] : sources.filter(s => !pick || s !== 'YTS')
    const unavailable = new Set()
    const sent = new Set()
    async function batch (terms) {
      more.hidden = true
      const enabled = selected.filter(s => !unavailable.has(s))
      pending = enabled.length; draw()
      await Promise.all(enabled.map(async source => {
        const queries = terms(source)
        for (const q of queries) {
          if (sent.has(source + ':' + q)) continue
          if (!active()) return
          sent.add(source + ':' + q)
          const catalogId = source === '1337x' && term === initial && item?.kind === (pick ? 'series' : 'film') ? item.id : null
          const reply = await api.call('torrentSearch', source, q, catalogId, !!pick).catch(() => null)
          if (!active()) return
          if (!Array.isArray(reply?.ok)) {
            unavailable.add(source)
            failed.push(reply?.err ? source + ' (' + reply.err + ')' : source)
            break
          }
          for (const r of reply.ok) {
            if (!pick) rows.push(r)
            else {
              const coverage = Episodes.match(r.name, pick, false, r.indexedEpisode)
              if (coverage) rows.push({ ...r, coverage })
            }
          }
          if (pick && reply.ok.length && q === queries[0]) draw()
        }
        pending--; draw()
      }))
    }
    await batch(source => Episodes.queries(source, term, pick))
    if (!active() || !pick || pick.episode) return
    const tried = new Set()
    const numbers = pick.numbers.length ? pick.numbers : [1, 2, 3]
    const gaps = () => Episodes.missing(numbers, rows, tried)
    more.search = async () => {
      const page = gaps()
      page.forEach(n => tried.add(n))
      await batch(source => page.map(episode => Episodes.queries(source, term, { ...pick, episode })[0]))
      if (active()) more.hidden = !gaps().length || unavailable.size === selected.length
    }
    const pack = rows.some(r => r.coverage.tier === 0 && r.seeds >= Math.max(1, parseInt(minimum.value) || 0))
    if (!pack && gaps().length && unavailable.size < selected.length) await more.search()
    else more.hidden = !gaps().length || unavailable.size === selected.length
  }
  modal(el('h2', {}, 'Search torrents'), el('div', { class: 'releaseQuery' }, query, btn('Search', search, 'main', 'search')),
    series.row, el('div', { class: 'links' }, mode, order, minimum), help, status, list,
    el('div', { class: 'foot' }, more, back && btn('Back to title', back), btn('Close', closeModal)))
  const box = $('#modal .box')
  box.classList.add('big')
  box.addEventListener('keydown', e => { if (e.target.tagName === 'INPUT' && e.key === 'Enter' && !e.isComposing) { e.preventDefault(); search() } })
  reset(); query.focus()
  if (item && !series.toggle.checked) search()
}
if (typeof module !== 'undefined') module.exports = { rankTorrents }
