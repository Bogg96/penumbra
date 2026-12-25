const names = require('../../windows/names'); const subs = require('../../windows/subs')
const F = {
  labels: l => l.map(n => { const r = names.label(n); return { title: r.title, sub: r.sub, tags: r.tags, year: r.parsed.year, season: r.parsed.season, episode: r.parsed.episode } }),
  langs: () => Object.fromEntries(Object.entries(subs.LANGS).map(([k, v]) => [k, v[0]])),
  search: (file, o) => subs.search(file, o),
  download: async (sub, q, dest) => ({ file: await subs.download(sub, { ...q, parsed: names.parse(q.file || '') }, dest) }),
  retime: (text, scale, delay) => subs.retime(text, scale, delay)
}
globalThis.penumbra = async (id, fn, args) => { let r; try { r = { ok: await F[fn](...JSON.parse(args)) } } catch (e) { r = { err: String((e && e.message) || e) } } host_done(id, JSON.stringify(r)) }
