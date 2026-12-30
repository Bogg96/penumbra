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
    const key = r.fileListId ? 'fl-' + r.fileListId : r.hash
    const old = unique.get(key)
    const best = !old || score > old.score ? { ...r, height, healthy, score } : old
    best.sources = [...new Set([...(old?.sources || []), r.source])].sort()
    unique.set(key, best)
  }
  return [...unique.values()].sort((a, b) => (order === 'Seeders' ? b.seeds - a.seeds : order === 'Size' ? a.size - b.size : 0) || b.score - a.score || b.seeds - a.seeds || a.name.localeCompare(b.name))
}
function episodePicker (item, query, reset) {
  const episodic = Episodes.episodic(item)
  const suggested = Episodes.seasonOf(item?.title || '')
  const number = label => el('input', { type: 'number', min: 1, max: 9999, 'aria-label': label, oninput: reset, hidden: true, placeholder: 'Number' })
  const manual = number('Season number')
  const custom = number('Episode number')
  const option = (n, label) => el('option', { value: String(n) }, label)
  const season = el('select', { 'aria-label': 'Season', onchange: () => { populate(); reset(); if (!manual.hidden) manual.focus() } })
  const episode = el('select', { 'aria-label': 'Episode', onchange: () => {
    custom.hidden = episode.value !== 'other'
    if (!custom.hidden) custom.focus()
    reset()
  } })
  const episodes = el('label', {}, 'Episode', episode)
  const note = el('small', { class: 'dim', 'aria-live': 'polite' })
  const lookup = btn('Load seasons', load, 'quiet')
  lookup.hidden = !!item
  const row = el('div', { class: 'episodeRow', hidden: !!item && !episodic },
    el('div', { class: 'episodeFields' }, el('label', {}, 'Season', season), manual, episodes, custom, lookup), note)
  let guide = []
  let catalog = item
  let request = 0; let aliases
  let seasons = []
  const active = () => !row.hidden && season.value !== 'any'
  const value = () => season.value === 'other' ? +manual.value : +season.value
  function populate (preserve = false) {
    const prev = preserve && episode.value
    manual.hidden = season.value !== 'other'
    episodes.hidden = !active() || season.value === '0'
    const entries = new Map(guide.filter(x => x.episode > 0 && x.season === value()).map(x => [x.episode, x.title]))
    episode.replaceChildren(option(0, 'Whole season'),
      ...[...entries].sort((a, b) => a[0] - b[0]).map(([n, title]) => option(n, n + (title ? ' · ' + title : ''))),
      option('other', 'Enter number…'))
    if (prev === 'other' || entries.has(+prev)) episode.value = prev
    custom.hidden = episodes.hidden || episode.value !== 'other'
  }
  function menu (selected) {
    seasons = [...new Set(guide.map(x => x.season))].sort((a, b) => a - b)
    const values = seasons.map(n => option(n, n >= 1900 ? 'Year ' + n : 'Season ' + n))
    season.replaceChildren(...(item ? [] : [option('any', 'Any title')]), option(0, 'Entire show'),
      ...values, option('other', 'Enter season…'))
    season.value = String(selected)
    if (!season.value) season.value = '0'
    populate(true)
  }
  manual.addEventListener('input', () => populate())
  if (episodic && item.kind === 'anime') {
    for (let n = 1; n <= Math.min(item.episodes || 0, 9999); n++) guide.push({ season: suggested, episode: n, title: '' })
    if (!guide.length) guide.push({ season: suggested, episode: 0, title: '' })
  }
  menu(episodic ? (item.kind === 'anime' ? suggested : 0) : 'any')
  async function load () {
    const id = ++request
    const current = () => id === request && row.isConnected
    const term = query.value.trim()
    if (!term) { note.textContent = 'Enter a show title first.'; return }
    note.textContent = 'Loading seasons…'
    lookup.disabled = true
    try {
      let show = item
      if (!show) {
        const matches = (await api.call('discoverSearch', 'series', term))?.ok || []
        if (!current()) return
        const exact = matches.filter(x => x.title.toLowerCase() === term.toLowerCase())
        if (exact.length !== 1) { note.textContent = 'Choose a specific series in Discover or enter a season manually.'; return }
        show = exact[0]
      }
      const data = show.guide || (await api.call('discoverFull', show))?.ok?.guide
      if (!current() || !data?.length) return
      catalog = show
      guide = data
      show.guide = data
      menu(season.value === 'any' ? '0' : season.value)
      if (!item) reset()
      note.textContent = ''
      if (data.some(x => x.season >= 1900)) {
        note.textContent = 'Checking alternate season numbering…'
        aliases = api.call('numberedGuide', show.id).catch(() => null)
        const numbered = (await aliases)?.ok
        if (!current()) return
        if (numbered?.length) {
          guide = [...numbered, ...data]
          menu(season.value)
        }
        note.textContent = 'Episode numbering varies by release. Check the episode title in the pack.'
      }
    } catch { /* The manual fields work even when the guide is offline. */ }
    finally {
      if (current()) {
        lookup.disabled = false
        if (!guide.length && note.textContent === 'Loading seasons…') note.textContent = 'No guide available. Choose Entire show or enter a season manually.'
      }
    }
  }
  if (item?.kind === 'series') queueMicrotask(load)
  if (!item) query.addEventListener('input', () => {
    request++; catalog = null; aliases = null; lookup.disabled = false; note.textContent = ''
    if (guide.length) { guide = []; menu('any'); reset() }
  })
  function read (anime, original) {
    if (!active()) return null
    if ((!manual.hidden && (!manual.value || !manual.validity.valid)) ||
      (!custom.hidden && (!custom.value || !custom.validity.valid))) return false
    const n = episodes.hidden ? 0 : +(custom.hidden ? episode.value : custom.value)
    return { ...Episodes.selection(original ? guide.filter(x => x.episode > 0) : [], value(), n), seasons, anime: anime || item?.kind === 'anime',
      alt: original && item?.alt, catalogId: original && catalog?.kind === 'series' ? catalog.id : null }
  }
  return { row, read, active, ready: () => value() >= 1900 && aliases }
}
function searchTorrents (item, back) {
  const sources = ['Nyaa', '1337x', 'APIBay', 'Knaben', 'Torrents-CSV', 'YTS']
  let run = 0; let rows = []; let pending = 0; let failed = []; let pick; let started = false
  const picker = (label, values, change) => el('select', { 'aria-label': label, onchange: change }, values.map(v => el('option', { value: v }, v)))
  const mode = picker('Search mode', ['All public sources', 'Anime', ...sources, 'FileList (beta)'], changeMode)
  if (item?.kind === 'anime') mode.value = 'Anime'
  const order = picker('Sort by', ['Best match', 'Seeders', 'Size'], draw)
  const minimum = picker('Minimum seeders', ['Any seeds', '5+ seeds', '10+ seeds', '25+ seeds', '50+ seeds'], draw)
  const query = el('input', { type: 'text', 'aria-label': 'Torrent title', placeholder: 'Title, year or episode', maxlength: 180,
    value: [item?.title, item?.kind === 'film' && item.year].filter(Boolean).join(' ').slice(0, 180), oninput: reset })
  const initial = query.value.trim()
  const status = el('p', { role: 'status' })
  const list = el('div', { class: 'releases' })
  const more = btn('Find more episodes', () => more.search())
  const series = episodePicker(item, query, reset)
  const help = el('p', { class: 'indexes' })
  const privateMode = () => mode.value === 'FileList (beta)'
  const account = el('div', { class: 'fileListAccount', hidden: true })
  let loggedIn = false
  let loginRun = 0
  async function changeMode () {
    const id = ++loginRun
    const auto = started && account.hidden && !privateMode()
    account.replaceChildren()
    account.hidden = !privateMode()
    reset()
    if (!privateMode()) { if (auto) search(); return }
    loggedIn = false
    const reply = await api.call('fileListConnected').catch(() => null)
    if (loginRun !== id || !account.isConnected) return
    loggedIn = !!reply?.ok
    drawAccount()
  }
  function drawAccount () {
    if (loggedIn) {
      account.replaceChildren(el('span', {}, 'FileList connected for this session'), btn('Sign out', async () => {
        loggedIn = false; reset()
        account.replaceChildren()
        await api.call('disconnectFileList')
        if (privateMode() && account.isConnected) drawAccount()
      }))
      return
    }
    const username = el('input', { type: 'text', 'aria-label': 'FileList username', placeholder: 'Username', autocomplete: 'off', maxlength: 128 })
    const key = el('input', { type: 'password', 'aria-label': 'FileList API passkey', placeholder: 'API passkey', autocomplete: 'off', maxlength: 256 })
    const login = btn('Connect', async () => {
      if (!username.value.trim() || !key.value.trim()) { status.textContent = 'Enter your FileList username and API passkey.'; return }
      const id = ++loginRun
      login.disabled = true
      status.textContent = 'Checking FileList account…'
      const request = api.call('connectFileList', username.value.trim(), key.value.trim())
      key.value = ''
      const reply = await request.catch(() => null)
      if (!account.isConnected || id !== loginRun) return
      login.disabled = false
      if (!reply?.ok) { status.textContent = reply?.err || 'Could not connect to FileList.'; key.focus(); return }
      loggedIn = true
      drawAccount()
      reset()
      if (query.value.trim()) search()
      else query.focus()
    }, 'main')
    account.replaceChildren(el('small', {}, 'Use the API passkey from your FileList profile. Never enter your site password. Credentials stay in memory until sign-out or exit.'),
      username, key, login)
    username.focus()
  }
  account.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.tagName === 'INPUT') {
      e.preventDefault(); e.stopPropagation()
      account.querySelector('button')?.click()
    }
  })
  function reset () {
    run++; rows = []; pending = 0; started = false; list.replaceChildren(); more.hidden = true
    status.textContent = ''
    mode.querySelector('option[value="YTS"]').disabled = series.active()
    if (series.active() && mode.value === 'YTS') mode.value = 'All public sources'
    help.textContent = privateMode() ? 'Search FileList only. Results open on FileList in your browser. You may need to sign in there too.' : series.active()
      ? 'Choose Entire show, a whole season or an episode. Pack matches are estimated from titles.'
      : 'Search six sources. Anime favors Nyaa.si. 1337x uses Cinemeta, Torrentio and Knaben.'
  }
  function draw () {
    if (!started) return
    const results = rankTorrents(rows, mode.value === 'Anime', order.value, parseInt(minimum.value) || 0)
    if (pick) results.sort((a, b) =>
      (order.value === 'Best match' ? Number(!!b.seeds) - Number(!!a.seeds) : 0) ||
      a.coverage.tier - b.coverage.tier ||
      (a.coverage.tier === 2 && !pick.episode ? a.coverage.number - b.coverage.number : 0))
    const state = pending ? 'Searching…' : results.length ? (privateMode() ? 'Select a result to open on FileList.' : 'Select a release to stream.') : rows.length ? 'Lower the seed filter.' : failed.length ? 'No matches from available sources.' : 'No results. Try a shorter title.'
    status.textContent = [pick && Episodes.code(pick.season, pick.episode), results.length ? String(results.length) + ' results' : '', state, failed.length ? 'Unavailable — ' + failed.join(', ') : ''].filter(Boolean).join(' · ')
    const focused = document.activeElement?.dataset.release
    list.replaceChildren(...results.map(r => {
      const label = r.sources.length > 1 ? r.sources.join(' + ') : r.via ? r.source + ' (' + r.via + ')' : r.source
      const info = [label, r.height && r.height + 'p', r.size && size(r.size), r.peers != null && r.peers + ' leechers', !r.healthy && 'May buffer'].filter(Boolean).join(' · ')
      return el('button', { class: 'opt', 'data-release': r.fileListId ? 'fl-' + r.fileListId : r.hash, onclick: () => openRelease(r) },
        I(r.fileListId ? 'link' : 'play'), el('span', {}, r.coverage && el('small', { class: 'coverage' }, r.coverage.label), el('b', {}, r.name), el('small', {}, info)), el('strong', { class: r.healthy ? 'ready' : 'dim' }, r.seeds + ' seeds'))
    }))
    if (focused) Array.from(list.children).find(b => b.dataset.release === focused)?.focus({ preventScroll: true })
  }
  function openRelease (r) {
    if (r.source === 'FileList') {
      if (loggedIn && privateMode() && /^[1-9][0-9]{0,14}$/.test(r.fileListId)) quiet(call('external', 'https://filelist.io/details.php?id=' + r.fileListId))
      return
    }
    closeModal()
    const target = pick && { ...pick, singleSeason: r.coverage.singleSeason }
    const layout = pick
      ? { series: true, title: query.value.trim(), season: pick.season, episode: pick.episode, anime: pick.anime }
      : item && query.value.trim() === initial ? { title: item.title, movie: true } : {}
    addTorrent('magnet:?xt=urn:btih:' + r.hash + '&dn=' + encodeURIComponent(r.name.toWellFormed()), target, layout)
  }
  async function search () {
    reset()
    const term = query.value.trim()
    const id = run
    const active = () => id === run && list.isConnected
    if (!term) { status.textContent = 'Enter a title to search.'; query.focus(); return }
    const guide = series.ready()
    if (guide) {
      status.textContent = 'Checking alternate episode numbers…'
      await guide
      if (!active()) return
      status.textContent = ''
    }
    pick = series.read(mode.value === 'Anime' || mode.value === 'Nyaa', !item || term === initial)
    if (pick === false) { status.textContent = 'Enter a whole number from 1 to 9999 or choose an option from the menu.'; return }
    if (privateMode() && !loggedIn) { status.textContent = 'Connect to FileList first.'; return }
    started = true; failed = []; list.scrollTop = 0
    if (privateMode()) {
      // One title lookup also covers season packs. No public queries or magnets.
      pending = 1; draw()
      const reply = await api.call('fileListSearch', term).catch(() => null)
      if (!active()) return
      pending = 0
      if (!Array.isArray(reply?.ok)) { status.textContent = reply?.err || 'Could not reach FileList.'; return }
      rows = pick ? reply.ok.map(r => ({ ...r, coverage: Episodes.match(r.name, pick) })).filter(r => r.coverage) : reply.ok
      draw()
      return
    }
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
          const catalogId = source === '1337x' ? (pick ? pick.catalogId : term === initial && item?.kind === 'film' ? item.id : null) : null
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
    if (!active() || !pick?.season || pick.episode) return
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
    series.row, el('div', { class: 'links' }, mode, order, minimum), help, account, status, list,
    el('div', { class: 'foot' }, more, back && btn('Back to title', back), btn('Close', closeModal)))
  const box = $('#modal .box')
  box.classList.add('big')
  box.addEventListener('keydown', e => { if (e.target.tagName === 'INPUT' && e.key === 'Enter' && !e.isComposing) { e.preventDefault(); search() } })
  reset(); query.focus()
  if (item && !series.active()) search()
}
if (typeof module !== 'undefined') module.exports = { rankTorrents }
