// Map file indexes to disk destinations. Never change the torrent's own paths,
// which identify files in web seeds, the streaming server and the episode picker.
import fs from 'node:fs'
import path from 'node:path'
import names from './names.js'
import episodes from './ui/episodes.js'

const key = s => path.normalize(s).toLowerCase()
const number = n => Number.isInteger(n) && n > 0 && n <= 9999 ? n : null
const clean = s => String(s).normalize('NFC').replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '')
function component (s, max) {
  let name = clean(s).replace(/^[. ]+/, '').slice(0, max).toWellFormed().replace(/[. ]+$/, '') || 'Untitled'
  if (/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\s*\.|$)/i.test(name)) name = '_' + name
  return name
}
const base = s => s.split(/[\\/]/).at(-1)
const stem = s => s.replace(/\.[^.]+$/, '')
function fromRelease (s) {
  return names.parse(base(s)).title.replace(/\s+[-–]\s+\d{1,4}(?:v\d)?(?:\s+.*)?$/i, '').replace(/\s*\b(?:s(?:easons?)?\s*\d{1,4}(?:e\d+)?|(?:full |complete )?series pack|batch|(?:episode|ep)\s*\d+)\b.*$/i, '').trim()
}

function coordinates (file, hint, single, root) {
  const parts = file.path.split(/[\\/]/).reverse()
  if (hint.movie) return {}
  const parsed = names.parse(file.name)
  const anime = !!hint.anime || parsed.anime
  let season = parsed.anime && !/\bs\d+\b/i.test(file.name) ? null : parsed.season
  let episode = parsed.episode
  for (const [i, part] of parts.entries()) {
    const numeric = i === 0 && (hint.series || parts.length > 1 || anime || /\s[-–]\s\d{1,3}\b/.test(part))
    const tag = episodes.parse(part, anime, numeric)
    if (tag.seasons.length === 1 && tag.seasons[0][0] === tag.seasons[0][1]) season ??= tag.seasons[0][0]
    // A folder describing an episode range is a pack, not a single file.
    if (!i || (tag.first === tag.last && !tag.extra.length)) episode ||= tag.first
    if (season != null && episode) break
  }
  if (single) episode ||= number(hint.episode)
  if (season == null && (episode || hint.series)) {
    const pack = episodes.parse(root, anime)
    if (pack.seasons.length === 1 && pack.seasons[0][0] === pack.seasons[0][1]) season = pack.seasons[0][0]
    season ??= number(hint.season) || (episode ? 1 : null)
  }
  return { season, episode }
}

export function destinations (torrent, hint = {}) {
  const videos = torrent.files.filter(f => names.isVideo(f.name) && !/\bsample\b/i.test(f.name))
  const first = videos[0]
  const root = torrent.name
  const release = fromRelease(root)
  const video = first && fromRelease(first.name)
  const inferred = first && episodes.parse(first.name, false).seasons.length && video ? video : release || video || root
  const display = typeof hint.title === 'string' && hint.title.trim() || inferred
  const show = component(hint.series ? episodes.baseTitle(display) : display, 80)
  const dirs = new Map()
  function folder (file) {
    const { season, episode } = coordinates(file, hint, videos.length === 1, root)
    return path.join(show, ...(season != null ? ['Season ' + season] : []), ...(episode ? ['Episode ' + episode] : []))
  }
  for (const video of videos) dirs.set(video, folder(video))
  return torrent.files.map(file => {
    let dir = dirs.get(file)
    if (names.isSub(file.name)) {
      const fileKey = key(stem(file.path))
      const video = videos.length === 1 ? first : videos.find(v => {
        const videoKey = key(stem(v.path))
        return fileKey === videoKey || fileKey.startsWith(videoKey + '.')
      })
      dir = video ? dirs.get(video) : folder(file)
    }
    dir ||= show
    const name = base(file.name)
    const ext = clean(path.extname(name)).slice(0, 12)
    return path.join(dir, component(ext ? stem(name) : name, 125) + ext)
  })
}

// Check each parent independently, before the store gets a chance to create it.
export function checkPath (root, relative) {
  const parts = relative.split(/[\\/]/)
  if (parts.some(s => !s || s === '.' || s === '..' || /[<>:"|?*\x00-\x1f]|[. ]$/.test(s))) throw Error('Invalid torrent destination')
  let dir = root
  for (const part of parts.slice(0, -1)) {
    dir = path.join(dir, part)
    try {
      const stat = fs.lstatSync(dir)
      if (!stat.isDirectory() || stat.isSymbolicLink() || path.relative(dir, fs.realpathSync.native(dir))) throw Error('Unsafe torrent folder')
    } catch (e) { if (e.code === 'ENOENT') return false; throw e }
  }
  try {
    const s = fs.lstatSync(path.join(root, relative))
    return s.isFile() && s.nlink === 1 ? 'file' : 'occupied'
  } catch (e) { if (e.code !== 'ENOENT') throw e; return false }
}

export function choosePaths (torrent, hint, saved, active = [], owned = new Set()) {
  const root = fs.realpathSync.native(torrent.path)
  const used = new Set()
  for (const other of active) {
    if (other === torrent || other.destroyed || path.relative(other.path, torrent.path)) continue
    for (const f of other.diskFiles || other.files) used.add(key(f.path))
  }
  const proposed = destinations(torrent, hint)
  const prior = saved?.length === proposed.length ? saved : null
  return proposed.map((name, i) => {
    const target = prior?.[i] || name
    const ext = path.extname(target)
    const prefix = ext ? target.slice(0, -ext.length) : target
    let result = target
    for (let attempt = 0; ; attempt++) {
      const exists = checkPath(root, result)
      if (!used.has(key(result)) && (!exists || (exists === 'file' && result === prior?.[i] && owned.has(result)))) break
      if (attempt > 1000) throw Error('Too many files with the same name')
      result = prefix + ' [' + torrent.infoHash.slice(0, 8) + '-' + (i + 1) + (attempt ? '-' + attempt : '') + ']' + ext
    }
    used.add(key(result))
    return result
  })
}
