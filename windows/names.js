// Turns "2001.A.Space.Odyssey.1968.2160p.WEB-DL.DV.HDR.H.265-GRP.mkv" into something readable.
const path = require('path')
const VIDEO = new Set('mkv mp4 m4v avi mov wmv flv webm ts m2ts mts mpg mpeg m2v vob ogv ogm 3gp 3g2 divx xvid asf rm rmvb f4v mxf hevc h264 h265 264 265 ivf y4m dv nut wtv dvr-ms amv iso bdmv ifo av1 vp9 mk3d bik gif'.split(' '))
const AUDIO = new Set('mp3 flac m4a aac ogg opus wav wma ac3 eac3 dts thd mka ape alac'.split(' '))
const SUBS = new Set('srt ass ssa sub vtt idx sup smi txt'.split(' '))
const ext = p => path.extname(p).slice(1).toLowerCase()
const isVideo = p => VIDEO.has(ext(p))
const isMedia = p => isVideo(p) || AUDIO.has(ext(p))
const isSub = p => SUBS.has(ext(p))

const STOP = /\b(2160p|1440p|1080[pi]|720p|576p|480p|4k|uhd|bluray|blu-ray|bdrip|brrip|bdremux|remux|web-?dl|web-?rip|web|hdtv|dvdrip|dvd|hdrip|hddvd|x26[45]|h\.?\s?26[45]|hevc|avc|av1|xvid|divx|10bit|hdr10?\+?|hdr|dv|dovi|sdr|proper|repack|extended|remastered|unrated|directors?\.cut|theatrical|imax|multi|dual[ .-]?audio|complete|internal|limited|dts|ddp?5?|aac|ac3|truehd|atmos|flac|criterion|hybrid|amzn|nf|dsnp|hmax|atvp|ma)\b/i

function parse (file) {
  const base = path.basename(String(file)).replace(/\.[a-z0-9-]{2,6}$/i, m => (isMedia('x' + m) || isSub('x' + m)) ? '' : m)
  const r = { raw: base, title: '', year: null, season: null, episode: null, tags: [], res: null, source: null, group: null, anime: false }
  let s = base
  const am = s.match(/^\[([^\]]+)\]\s*(.+?)\s+-\s+(\d{1,4})(?:v\d)?\b(.*)$/)
  if (am) { r.anime = true; r.group = am[1]; r.title = am[2]; r.season = 1; r.episode = +am[3]; const sm = r.title.match(/\s+S(\d+)$/i); if (sm) { r.season = +sm[1]; r.title = r.title.replace(sm[0], '') } }
  const sp = s.replace(/[._]/g, ' ')
  const t = sp.toLowerCase()
  r.res = /\b(2160p|4k|uhd)\b/.test(t) ? '4K' : (t.match(/\b(1440p|1080[pi]|720p|576p|480p)\b/) || [])[1] || null
  r.source = /remux/.test(t) ? 'Remux' : /blu-?ray|bdrip|brrip|bdremux/.test(t) ? 'BluRay' : /web-?dl|web-?rip|\bweb\b(?=.*26[45])/.test(t) ? 'WEB' : /hdtv/.test(t) ? 'HDTV' : /hd-?dvd/.test(t) ? 'HD-DVD' : /dvd/.test(t) ? 'DVD' : null
  if (r.res) r.tags.push(r.res)
  if (/\b(dv|dovi|dolby vision)\b/.test(t)) r.tags.push('Dolby Vision')
  if (/\bhdr10\+|hdr10plus/.test(t)) r.tags.push('HDR10+'); else if (/\bhdr(10)?\b/.test(t)) r.tags.push('HDR')
  if (/\batmos\b/.test(t)) r.tags.push('Atmos')
  if (/\bimax\b/.test(t)) r.tags.push('IMAX')
  if (r.source) r.tags.push(r.source)
  if (!r.anime) {
    const g = base.match(/-([A-Za-z0-9]{2,16})(?:\[[^\]]*\])?$/); if (g) r.group = g[1]
    const ep = sp.match(/\bS(\d{1,2})\s?E(\d{1,3})\b/i) || sp.match(/\b(\d{1,2})x(\d{2,3})\b/) || sp.match(/\bSeason (\d{1,2}).{0,12}?Episode (\d{1,3})\b/i)
    let cut = sp.length
    if (ep) { r.season = +ep[1]; r.episode = +ep[2]; cut = Math.min(cut, ep.index) }
    // The year is the last 19xx/20xx before the technical tags, but never the first word (2001: A Space Odyssey).
    const stop = sp.search(STOP); const zone = stop > 0 ? sp.slice(0, stop) : sp
    const ys = [...zone.matchAll(/[\s([](19\d\d|20\d\d)(?=[\s)\]]|$)/g)]
    if (ys.length) { const y = ys[ys.length - 1]; r.year = +y[1]; cut = Math.min(cut, y.index) } else if (stop > 0) cut = Math.min(cut, stop)
    r.title = sp.slice(0, cut)
  }
  r.title = r.title.replace(/[._]/g, ' ').replace(/^\s*(www\s\S+\s\w+\s*-\s*)/i, '').replace(/^\s*\[[^\]]*\]\s*/, '').replace(/[\s([\-]+$/, '').replace(/\s+/g, ' ').trim()
  if (!r.title) r.title = sp.trim()
  return r
}

function label (file) {
  const p = parse(file)
  let sub = ''
  if (p.episode != null) sub = p.anime ? `Episode ${p.episode}` : `Season ${p.season}, episode ${p.episode}`
  else if (p.year) sub = String(p.year)
  return { title: p.title, sub, tags: p.tags, parsed: p }
}
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
module.exports = { parse, label, isVideo, isMedia, isSub, ext, VIDEO, collator }
