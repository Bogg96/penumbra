// Portable data only. Never copy history, file paths, keys or player settings.
function mergeLists (local, source) {
  const fail = () => { throw Error('Invalid Penumbra list file') }
  const record = x => x && typeof x === 'object' && !Array.isArray(x)
  if (!record(source) || source.format !== 'penumbra-lists' || source.version !== 1 || !record(source.items) || !record(source.no)) fail()
  const items = { ...local.items }; const no = { ...local.no }
  const valid = id => /^(tt|al)[0-9]+$/.test(id)
  for (const [id, x] of Object.entries(source.items)) {
    if (!valid(id) || !record(x) || x.id !== id || !['film', 'series', 'anime'].includes(x.kind) ||
      !['seen', 'started'].includes(x.state) || typeof x.title !== 'string' || typeof x.when !== 'number') fail()
    const out = { id, title: x.title, state: x.state, kind: x.kind, when: x.when }
    for (const key of ['year', 'episodes', 'rating', 'season', 'episode', 'by', 'format']) {
      if (['number', 'string'].includes(typeof x[key])) out[key] = x[key]
    }
    for (const key of ['genres', 'people']) {
      if (x[key] != null && (!Array.isArray(x[key]) || x[key].some(t => typeof t !== 'string'))) fail()
      out[key] = x[key] || []
    }
    for (const key of ['link', 'poster']) {
      if (typeof x[key] === 'string' && /^https:\/\/[a-z0-9.-]+\//i.test(x[key])) out[key] = x[key]
    }
    delete no[id]
    if (!items[id] || items[id].when <= out.when) items[id] = out
  }
  for (const [id, title] of Object.entries(source.no)) {
    if (!valid(id) || typeof title !== 'string' || source.items[id]) fail()
    delete items[id]; no[id] = title
  }
  return { items, no }
}
module.exports = { mergeLists }
