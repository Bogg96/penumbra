const names = require('../../windows/names'); const subs = require('../../windows/subs'); const anime = require('../../windows/anime'); const films = require('../../windows/discover')
const two = t => { if (t.lang && t.lang !== 'und') return subs.lang2(t.lang); const w = (t.title || '').toLowerCase(); return Object.keys(subs.LANGS).find(k => w.includes(subs.LANGS[k][0].toLowerCase())) || '' }
const F = {
  labels: l => l.map(n => { const r = names.label(n); return { title: r.title, sub: r.sub, tags: r.tags, year: r.parsed.year, season: r.parsed.season, episode: r.parsed.episode } }),
  // Everything the player wants to know about a video when it starts. o: {file, folder, tracks, duration, chapters, known, sound, langs, files}
  look: o => {
    const parsed = names.parse(o.file); for (const t of o.tracks) t.two = two(t); const is = o.known && o.known.anime != null ? o.known.anime : anime.isAnime({ parsed, folder: o.folder || '', tracks: o.tracks, duration: o.duration })
    const want = is && ((o.known && o.known.sound) || o.sound); const a = want ? anime.chooseAudio(o.tracks, want) : null; const heard = (a || o.tracks.find(t => t.type === 'audio' && t.selected) || {}).two
    let s = null; if (is) for (const l of o.langs) { s = anime.chooseSub(o.tracks, l, heard); if (s) break }
    const i = o.files.indexOf(o.file); return { anime: !!is, aid: a ? a.id : 0, sid: s ? s.id : 0, episode: parsed.episode != null, marks: anime.chapterMarks(o.chapters, o.duration), near: i < 0 || parsed.episode == null ? [] : anime.neighbours(o.files, i, names.parse).map(k => o.files[k]) }
  },
  discover: async o => { const no = new Set(o.no); const l = o.q ? { items: await films.search(o.kind, o.q), more: false } : o.sort === 'tips' ? { items: await films.tips({ kind: o.kind, genre: o.genre, seen: o.seen, skip: o.no }), more: false } : await films.browse(o); const has = new Set(o.seen.map(i => i.id)); return { more: !!l.more, items: o.q ? l.items : l.items.filter(i => !has.has(i.id) && !no.has(i.id)) } },
  full: i => films.full(i), small: i => films.small(i), genres: () => films.GENRES,
  finished: async o => { const p = names.parse(o.file); const i = await films.identify({ title: p.title, year: p.year, season: p.season, episode: p.episode, anime: o.anime || p.anime, minutes: o.minutes }); return i ? { item: films.small(i), state: films.stage(i, p.season, p.episode), season: p.season, episode: p.episode } : null },
  mergeLists: require('../../windows/lists').mergeLists,
  torrentSearch: require("../../windows/torrent-search").torrentSearch,
  langs: () => Object.fromEntries(Object.entries(subs.LANGS).map(([k, v]) => [k, v[0]])),
  search: (file, o) => subs.search(file, o),
  download: async (sub, q, dest) => ({ file: await subs.download(sub, { ...q, parsed: names.parse(q.file || '') }, dest) }),
  retime: (text, scale, delay) => subs.retime(text, scale, delay)
}
globalThis.penumbra = async (id, fn, args) => { let r; try { r = { ok: await F[fn](...JSON.parse(args)) } } catch (e) { r = { err: String((e && e.message) || e) } } host_done(id, JSON.stringify(r)) }
