'use strict'
// Search titles are hints. Only an unambiguous file match should start playback.
const Episodes = (() => {
  const pad = n => String(n).padStart(2, '0')
  const code = (season, episode) => season === 0 ? 'Entire show' : 'S' + pad(season) + (episode ? 'E' + pad(episode) : '')
  const episodic = i => i?.kind === 'series' || (i?.kind === 'anime' && i.format !== 'MOVIE' && !(i.episodes === 1 && i.format !== 'TV'))
  const seasonOf = title => Number(/\b(?:season\s*|s)(\d{1,2})\b/i.exec(title)?.[1] || /\b(\d{1,2})(?:st|nd|rd|th) season\b/i.exec(title)?.[1]) || 1
  const baseTitle = title => title.replace(/\s*(?:[-:]\s*)?(?:season\s*\d{1,2}|s\d{1,2}|\d{1,2}(?:st|nd|rd|th) season)$/i, '').trim() || title

  function parse (text, anime, file = false) {
    const s = text.replace(/_/g, ' ').replace(/\b\d{3,4}x\d{3,4}\b/gi, '')
    const explicit = /\b(?:s(?:eason)?[ .-]*(\d{1,4})[ .-]*e(?:p(?:isode)?)?[ .-]*|(\d{1,4})x)(\d{1,4})(?!\d)/i.exec(s)
    const seasons = []
    const seasonTags = /\bs(?:easons?)?[ .-]*(\d{1,4})(?!\d)(?:\s*(?:-|–|to|through)\s*(?:s(?:eason)?\s*)?(\d{1,4})(?!\d|p|\s*[-–]\s*\d))?/gi
    for (const m of s.matchAll(seasonTags)) seasons.push([+m[1], +(m[2] || m[1])])
    const ordinal = /\b(\d{1,2})(?:st|nd|rd|th) season\b/i.exec(s)
    if (ordinal) seasons.push([+ordinal[1], +ordinal[1]])
    if (explicit) {
      const n = +(explicit[1] || explicit[2])
      seasons.splice(0, seasons.length, [n, n])
    }
    // Mask season tags before looking for bare numbers in anime and numbered files.
    const rest = explicit ? s : s.replace(seasonTags, ' ')
    let ep = explicit || /\be(?:p(?:isodes?)?)?[ .-]*(\d{1,4})(?!\d)/i.exec(rest)
    if (!ep && (anime || file)) {
      ep = /(?:^|\s[-–]\s*|\[)(\d{1,4})(?:v\d)?(?=\s|\]|\.|-|$)/i.exec(rest)
      if (!ep && anime) ep = /\b(\d{1,4})(?=\s*[-–~]\s*\d{1,4}\b)/.exec(rest)
      if (!ep && anime) ep = /\s(\d{1,4})(?:v\d)?(?=\s+\[|$)/i.exec(rest)
      if (ep && +ep[1] >= 1900 && +ep[1] < 2100) ep = null
    }
    const first = ep ? +(explicit ? ep[3] : ep[1]) : 0
    const tail = ep ? rest.slice(ep.index + ep[0].length) : ''
    const end = /^\s*(?:[-–~]|to)\s*(?:s(\d{1,4})e|e(?:p)?)?(\d{1,4})(?!\d|p|i)/i.exec(tail)
    const stop = end && (!end[1] || +end[1] === seasons[0]?.[0]) ? +end[2] : 0
    const last = stop >= first && !(stop >= 1900 && stop < 2100) ? stop : first
    const extra = Array.from(tail.matchAll(/(?:s(\d{1,4})|(?<![a-z]))e(\d{1,4})(?!\d)/gi))
      .filter(m => !m[1] || +m[1] === seasons[0]?.[0]).map(m => +m[2])
    const batch = /\b(?:complete|collection|batch|all seasons|full series|box[ .-]?set)\b/i.test(s)
    return { seasons, first, last, extra, batch }
  }

  const words = s => s.toLowerCase().replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  const named = (name, title) => title && words(title).length >= 5 && !/^(?:episode|part) \d+$/i.test(words(title)) &&
    (' ' + words(name) + ' ').includes(' ' + words(title) + ' ')

  // Match a year to an ordinary season by unique episode title. The episode
  // numbers can differ too, and one calendar year may span several seasons.
  function selection (guide, season, episode) {
    const entries = guide.filter(x => x.season === season)
    const numbers = [...new Set(entries.map(x => x.episode))].sort((a, b) => a - b)
    const title = entries.find(x => x.episode === episode)?.title
    const calendar = season >= 1900 || guide.some(x => x.season >= 1900)
    const same = calendar && title && named(title, title) ? guide.filter(x => words(x.title) === words(title)) : []
    const alias = same.length === 2 && same.find(x => (x.season >= 1900) !== (season >= 1900))
    return { season, episode, numbers, count: numbers.at(-1), title, calendar, alias: alias || null }
  }

  function match (name, pick, file = false, indexedEpisode = 0) {
    const p = parse(name, pick.anime, file)
    if (!pick.season) {
      const multi = p.seasons.length > 1 || p.seasons.some(([a, b]) => a !== b)
      const full = !p.first && (multi || (!p.seasons.length && p.batch))
      if (full) {
        const covers = pick.seasons?.every(n => p.seasons.some(([a, b]) => n >= a && n <= b))
        return { tier: !multi || covers ? 0 : 1, number: 0, label: multi ? 'Multi-season pack' : 'Possible full series' }
      }
      const n = p.seasons[0]?.[0]
      if (!p.first && n) return { tier: 2, number: n, label: 'Season ' + n + ' pack' }
      if (p.first) return { tier: 3, number: p.first, label: n ? code(n, p.first) : 'Episode ' + p.first }
      return
    }
    if (pick.calendar && pick.episode && named(name, pick.title)) {
      return { tier: 0, number: pick.episode, label: pick.title, byTitle: true, numbered: true, explicit: true }
    }
    const hit = coverage(p, pick, indexedEpisode)
    if (hit || !pick.alias) return hit
    const other = coverage(p, pick.alias, indexedEpisode)
    return other && { ...other, label: other.label + ' · alternate numbering' }
  }

  function coverage (p, pick, indexedEpisode) {
    const { season, episode, count } = pick
    const { first, last, seasons, extra } = p
    if (seasons.length && !seasons.some(([a, b]) => season >= a && season <= b)) return
    if (first) {
      if (episode && !(first <= episode && episode <= last) && !extra.includes(episode)) return
      const range = last !== first || extra.length
      const whole = count && first === 1 && last >= count
      return { tier: episode ? (range ? 1 : 0) : whole ? 0 : 2, number: first,
        label: range ? 'Episodes ' + first + (last > first ? '–' + last : ', ' + extra.join(', ')) : 'Episode ' + first,
        numbered: true, explicit: !!seasons.length }
    }
    if (!seasons.length && !p.batch) {
      if (indexedEpisode && (!episode || episode === indexedEpisode)) return { tier: episode ? 0 : 2, number: indexedEpisode, label: 'Indexed for episode ' + indexedEpisode }
      return
    }
    const multi = !seasons.length || seasons.length > 1 || seasons[0][0] !== seasons[0][1]
    return { tier: multi ? (episode ? 2 : 1) : episode ? 1 : 0, number: 0,
      singleSeason: !multi, label: !seasons.length ? 'Possible full series' : multi ? 'Multi-season pack' : 'Season ' + season + ' pack' }
  }

  function files (videos, pick) {
    if (!pick.season) return { preferred: videos, play: null }
    const options = []
    for (const f of videos) {
      const parts = f.path.split(/[\\/]/)
      const name = parts.pop()
      const dir = parts.reverse().map(x => parse(x, false).seasons).find(a => a.length)
      const folder = dir?.length === 1 && dir[0][0] === dir[0][1] ? dir[0][0] : null
      const child = parse(name, pick.anime, true)
      const byTitle = pick.calendar && pick.episode && named(name, pick.title)
      if (!byTitle && folder != null && folder !== pick.season && folder !== pick.alias?.season && !child.seasons.length) continue
      const m = match(name, !byTitle && !child.seasons.length && folder === pick.alias?.season ? pick.alias : pick, true)
      if (m && folder === pick.season) m.explicit = true
      if (!m && !pick.episode && folder === pick.season && !child.seasons.length) {
        options.push({ f, m: { number: Infinity } })
      }
      if (m && (!pick.episode || m.numbered)) options.push({ f, m })
    }
    options.sort((a, b) => a.m.number - b.m.number || a.f.path.localeCompare(b.f.path, undefined, { numeric: true }))
    const titles = options.filter(o => o.m.byTitle)
    if (titles.length) return { preferred: titles.map(o => o.f), play: titles.length === 1 ? titles[0].f : null }
    const exact = options.filter(o => o.m.numbered && (o.m.explicit || pick.singleSeason || (pick.anime && pick.season === 1 && videos.length === 1)))
    return { preferred: options.map(o => o.f), play: !pick.calendar && pick.episode && options.length === 1 && exact.length === 1 ? exact[0].f : null }
  }

  function queries (source, title, pick) {
    if (!pick) return [title]
    const { season, episode, anime, alt } = pick
    const base = baseTitle(title)
    if (!season) return [...new Set([base + ' Complete', base, anime && alt && baseTitle(alt)].filter(Boolean))]
    const tagged = base + ' ' + code(season, episode)
    const seasonTerm = base + ' ' + code(season)
    let terms = [tagged, seasonTerm, base]
    if (source === '1337x' && !episode) terms = [base + ' ' + code(season, 1), seasonTerm, base]
    if (source === 'Nyaa' && anime) terms = [episode ? base + ' ' + pad(episode) : title, base, alt && baseTitle(alt)]
    if (pick.calendar) {
      const altCode = pick.alias && base + ' ' + code(pick.alias.season, pick.alias.episode)
      const altSeason = pick.alias && base + ' ' + code(pick.alias.season)
      const name = episode && pick.title && base + ' ' + words(pick.title)
      terms = [tagged, altCode, name, seasonTerm, altSeason, base + ' Complete', base]
    }
    return [...new Set(terms.filter(q => q && q.length <= 180))]
  }
  // Target gaps in the guide in small pages, even for shows with hundreds of episodes.
  function missing (numbers, rows, tried) {
    const found = new Set(rows.filter(r => r.seeds > 0).map(r => r.coverage.number))
    return numbers.filter(n => !found.has(n) && !tried.has(n)).slice(0, 3)
  }
  return { code, episodic, seasonOf, baseTitle, parse, selection, match, files, queries, missing }
})()
if (typeof module !== 'undefined') module.exports = Episodes
