// Download ownership survives restarts and clearing watch history. Never scan a
// downloads directory for candidates or ask WebTorrent to destroy a whole store.
import fs from 'node:fs'
import path from 'node:path'

const identity = s => [s.dev, s.ino, s.birthtimeNs].join(':')
const samePath = (a, b) => path.relative(a, b) === ''
const validHash = hash => /^[0-9a-f]{40}$/i.test(hash)
function location (root, name) {
  if (!name || path.isAbsolute(name) || name.includes(':') || name.split(/[\\/]/).some(p => !p || p === '.' || p === '..')) return
  const file = path.resolve(root, name)
  const rel = path.relative(root, file)
  if (!rel || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) return
  return file
}
function inspect (root, entry) {
  const file = location(root, entry.name)
  if (!file) return
  try {
    const s = fs.lstatSync(file, { bigint: true })
    if (!s.isFile() || s.nlink !== 1n || !s.ino || identity(s) !== entry.id || s.size > entry.length) return
    if (!samePath(fs.realpathSync.native(file), file)) return // also rejects redirected parent folders
    return { file, size: Number(s.size) }
  } catch (e) { if (e.code !== 'ENOENT') throw e }
}
function removeOwned (root, entry, item) {
  const disk = inspect(root, entry)
  if (!disk) return
  fs.unlinkSync(disk.file)
  if (!item.layout) return
  // Only prune empty folders created when opening a managed download.
  let dir = path.dirname(disk.file)
  while (dir !== root && item.dirs?.includes(path.relative(root, dir))) {
    try { fs.rmdirSync(dir) } catch { break }
    dir = path.dirname(dir)
  }
}
function create (root, f, item) {
  const file = location(root, f.path)
  if (!file) return
  const parent = path.dirname(file)
  const made = fs.mkdirSync(parent, { recursive: true })
  if (made && item.layout) {
    const dirs = item.dirs ??= []
    for (let d = parent; !samePath(d, root); d = path.dirname(d)) {
      dirs.push(path.relative(root, d))
      if (samePath(d, made)) break
    }
  }
  if (!samePath(fs.realpathSync.native(parent), parent)) return
  let fd
  try {
    fd = fs.openSync(file, 'wx')
    const s = fs.fstatSync(fd, { bigint: true })
    if (s.ino) return { name: f.path, id: identity(s), length: f.length }
  } catch (e) { if (e.code !== 'EEXIST') throw e } finally { if (fd != null) fs.closeSync(fd) }
}

export function quotaBytes (gb) {
  return Number.isSafeInteger(gb) && gb > 0 && gb <= 1000000 ? gb * 1024 ** 3 : 0
}

export class TorrentStorage {
  constructor (filename) { this.filename = filename }
  read () {
    try { return JSON.parse(fs.readFileSync(this.filename, 'utf8')) } catch (e) {
      if (e.code === 'ENOENT') return []
      throw e
    }
  }
  save (items) {
    fs.mkdirSync(path.dirname(this.filename), { recursive: true })
    fs.writeFileSync(this.filename + '.tmp', JSON.stringify(items))
    fs.renameSync(this.filename + '.tmp', this.filename)
  }
  record (t) {
    const root = fs.realpathSync.native(t.path)
    const item = this.read().find(x => x.hash === t.infoHash && samePath(x.root, root))
    if (item) item.owned = new Set(item.files.filter(f => inspect(root, f)).map(f => f.name))
    return item
  }
  release (t, erase = false) {
    const root = fs.realpathSync.native(t.path)
    const items = this.read()
    if (erase) {
      const item = items.find(x => x.hash === t.infoHash && samePath(x.root, root))
      for (const entry of item?.files || []) removeOwned(root, entry, item)
    }
    this.save(items.filter(x => x.hash !== t.infoHash || !samePath(x.root, root)))
  }

  // Called only for a new selection, never on a timer, setting change or metadata lookup.
  // Records stay in first-download order even when an older film is watched again.
  async start ({ torrent, files, limit, ahead, active, close, warn }) {
    const root = fs.realpathSync.native(torrent.path)
    const hash = torrent.infoHash
    if (!validHash(hash)) throw Error('Invalid torrent identity')
    const items = this.read()
    const here = items.filter(x => samePath(x.root, root))
    let used = 0
    const sizes = new Map()
    const live = active.filter(t => t.ready && !t.destroyed && samePath(fs.realpathSync.native(t.path), root))
    for (const item of here) {
      let size = 0
      item.files = item.files.filter(entry => {
        const disk = inspect(root, entry)
        if (!disk) return false
        // Reserve unfinished selections while they can still grow.
        size += live.some(t => t.infoHash === item.hash) && entry.selected ? entry.length : disk.size
        return true
      })
      sizes.set(item, size)
      used += size
    }
    let current = here.find(x => x.hash === hash)
    if (!current) { current = { root, hash, files: [] }; items.push(current) }
    if (torrent.layout) current.layout = torrent.layout
    const selected = new Set(files.map(f => f.path))
    const extra = files.reduce((total, f) => total + (current.files.some(x => x.name === f.path && x.selected) ? 0 : f.length), 0)
    // Speculative prefetch must never evict a film or exceed the budget.
    if (ahead && limit && used + extra > limit) return false

    // A selected piece may also write the edge of a neighbouring file.
    for (const f of torrent.files) {
      const chosen = selected.has(f.path)
      if (!chosen && !files.some(x => x._startPiece <= f._endPiece && x._endPiece >= f._startPiece)) continue
      let entry = current.files.find(x => x.name === f.path)
      if (!entry) {
        entry = create(root, f, current)
        if (!entry && torrent.layout) throw Error('Torrent destination changed. Reopen the torrent to choose a free filename.')
        if (!entry) continue // pre-existing file, never claim it
        current.files.push(entry)
      }
      if (chosen && !entry.selected) {
        used += f.length - inspect(root, entry).size
        entry.selected = true
      }
    }
    const remaining = () => items.filter(x => x.files.length)
    this.save(remaining())
    if (!limit || ahead || !current.files.length) return true
    for (const item of here) {
      if (used <= limit) break
      if (item === current || !sizes.get(item) || !validHash(item.hash)) continue
      // Never delete files shared with another open torrent.
      if (live.some(t => t.infoHash !== item.hash && t.files.some(f => item.files.some(e => samePath(f.path, e.name))))) continue
      try {
        await close(item.hash, root)
        item.files = item.files.filter(entry => {
          try {
            removeOwned(root, entry, item)
            return false
          } catch { return true }
        })
        used -= sizes.get(item)
        for (const entry of item.files) used += inspect(root, entry)?.size || 0
        if (item.files.length) { warn(); break }
      } catch { warn(); break }
    }
    this.save(remaining())
    return true
  }
}
