'use strict'
// Search titles are hints. Only an unambiguous file match should start playback.
const Episodes = (() => {
  const pad = n => String(n).padStart(2, '0')
  const code = (season, episode) => 'S' + pad(season) + (episode ? 'E' + pad(episode) : '')
  const episodic = i => i?.kind === 'series' || (i?.kind === 'anime' && i.format !== 'MOVIE' && !(i.episodes === 1 && i.format !== 'TV'))
  const seasonOf = title => Number(/\b(?:season\s*|s)(\d{1,2})\b/i.exec(title)?.[1] || /\b(\d{1,2})(?:st|nd|rd|th) season\b/i.exec(title)?.[1]) || 1
  const baseTitle = title => title.replace(/\s*(?:[-:]\s*)?(?:season\s*\d{1,2}|s\d{1,2}|\d{1,2}(?:st|nd|rd|th) season)$/i, '').trim() || title

  function parse (text, anime, file = false) {
    const s = text.replace(/_/g, ' ').replace(/\b\d{3,4}x\d{3,4}\b/gi, '')
    const explicit = /\b(?:s(?:eason)?[ .-]*(\d{1,3})[ .-]*e(?:p(?:isode)?)?[ .-]*|(\d{1,2})x)(\d{1,4})(?!\d)/i.exec(s)
    const seasons = []
    const seasonTags = /\bs(?:easons?)?[ .-]*(\d{1,3})(?!\d)(?:\s*(?:-|–|to|through)\s*(?:s(?:eason)?\s*)?(\d{1,3})(?!\d|p|\s*[-–]\s*\d))?/gi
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
    const end = /^\s*(?:[-–~]|to)\s*(?:s(\d{1,3})e|e(?:p)?)?(\d{1,4})(?!\d|p|i)/i.exec(tail)
    const stop = end && (!end[1] || +end[1] === seasons[0]?.[0]) ? +end[2] : 0
    const last = stop >= first && !(stop >= 1900 && stop < 2100) ? stop : first
    const extra = Array.from(tail.matchAll(/(?:s(\d{1,3})|(?<![a-z]))e(\d{1,4})(?!\d)/gi))
      .filter(m => !m[1] || +m[1] === seasons[0]?.[0]).map(m => +m[2])
    const batch = /\b(?:complete|collection|batch|all seasons|full series|box[ .-]?set)\b/i.test(s)
    return { seasons, first, last, extra, batch }
  }

  function match (name, pick, file = false, indexedEpisode = 0) {
    const { season, episode, anime, count } = pick
    const p = parse(name, anime, file)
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
    const options = []
    for (const f of videos) {
      const parts = f.path.split(/[\\/]/)
      const name = parts.pop()
      const dir = parts.reverse().map(x => parse(x, false).seasons).find(a => a.length)
      const folder = dir?.length === 1 && dir[0][0] === dir[0][1] ? dir[0][0] : null
      const child = parse(name, pick.anime, true)
      if (folder != null && folder !== pick.season && !child.seasons.length) continue
      const m = match(name, pick, true)
      if (m && folder === pick.season) m.explicit = true
      if (!m && !pick.episode && folder === pick.season && !child.seasons.length) {
        options.push({ f, m: { number: Infinity } })
      }
      if (m && (!pick.episode || m.numbered)) options.push({ f, m })
    }
    options.sort((a, b) => a.m.number - b.m.number || a.f.path.localeCompare(b.f.path, undefined, { numeric: true }))
    const exact = options.filter(o => o.m.numbered && (o.m.explicit || pick.singleSeason || (pick.anime && pick.season === 1 && videos.length === 1)))
    return { preferred: options.map(o => o.f), play: pick.episode && options.length === 1 && exact.length === 1 ? exact[0].f : null }
  }

  function queries (source, title, pick) {
    if (!pick) return [title]
    const { season, episode, anime, alt } = pick
    const base = baseTitle(title)
    const tagged = base + ' ' + code(season, episode)
    const seasonTerm = base + ' ' + code(season)
    let terms = [tagged, seasonTerm, base]
    if (source === '1337x' && !episode) terms = [base + ' ' + code(season, 1), seasonTerm, base]
    if (source === 'Nyaa' && anime) terms = [episode ? base + ' ' + pad(episode) : title, base, alt && baseTitle(alt)]
    return [...new Set(terms.filter(Boolean))]
  }
  // Target gaps in the guide in small pages, even for shows with hundreds of episodes.
  function missing (numbers, rows, tried) {
    const found = new Set(rows.filter(r => r.seeds > 0).map(r => r.coverage.number))
    return numbers.filter(n => !found.has(n) && !tried.has(n)).slice(0, 3)
  }
  return { code, episodic, seasonOf, match, files, queries, missing }
})()
if (typeof module !== 'undefined') module.exports = Episodes
