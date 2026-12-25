// What Penumbra knows about series and anime: is this one, which tracks fit, and where the opening and ending are.
// Shared with the TV app, so everything here is plain calculation without files or processes.
const SIGNS = /\b(signs?|songs?|s\s?&\s?s|karaoke|typeset(ting)?|forced|lyrics)\b/i; const EXTRA = /\b(comment\w*|description|descriptive|sdh|\bcc\b|hearing)\b/i; const FULL = /\b(full|dialog(ue)?s?|complete|subtitles?)\b/i
const JA = new Set(['ja', 'jpn', 'jp', 'jap'])
const isJa = t => JA.has(String(t.lang || '').toLowerCase().split('-')[0]) || /\bjapanese\b|日本語/i.test(t.title || '')

// Adds up hints. A Japanese film with people in it has Japanese sound too, so one hint alone is not enough.
function isAnime ({ parsed, folder = '', tracks = [], duration = 0 }) {
  const audio = tracks.filter(t => t.type === 'audio' && !EXTRA.test(t.title || '')); const p = parsed || {}; let n = 0; const said = /(^|[\\/ _.\-[(])anim[eé]s?($|[\\/ _.\-\])])/i.test(folder); if (said) n += 3
  if (p.anime) n += 2; else if (/^\[[^\]]+\]/.test(p.raw || '')) n += 1
  if (audio.some(isJa)) n += 2; else if (!said && audio.length && audio.every(t => t.lang && t.lang !== 'und')) n -= 2
  if (tracks.some(t => t.type === 'sub' && !t.external && /^(ass|ssa)$/i.test(t.codec || ''))) n += 1
  if (duration > 960 && duration < 1980) n += 1
  if (p.year && !p.anime && duration > 3600) n -= 1
  return n >= 3
}
function chooseAudio (tracks, want) { // want: a language of two letters
  const fits = t => want === 'ja' ? isJa(t) : t.two === want
  const l = tracks.filter(t => t.type === 'audio' && fits(t) && !EXTRA.test(t.title || '')); return l.find(t => t.selected) || l.find(t => t.default) || l[0] || null
}
// Many files carry two English tracks: everything that is said, and only the signs and songs (meant for the dubbed sound).
const lines = t => { const m = t.metadata || {}; const k = Object.keys(m).find(k => /^NUMBER_OF_FRAMES/i.test(k)); return k ? +m[k] || 0 : t.lines || 0 }
const signsOnly = (t, all) => { if (FULL.test(t.title || '') && !/signs?\s*(&|and|only)/i.test(t.title)) return false; if (t.forced || SIGNS.test(t.title || '')) return true; const a = lines(t); const best = Math.max(...all.map(lines)); return a > 0 && best > 0 && a < best * 0.35 }
function chooseSub (tracks, lang, audioLang) {
  const l = tracks.filter(t => t.type === 'sub' && t.two === lang); if (!l.length) return null
  const signs = l.filter(t => signsOnly(t, l)); const full = l.filter(t => !signs.includes(t))
  if (audioLang === lang && signs.length) return signs[0]
  const rank = t => (t.external ? 4 : 0) - (EXTRA.test(t.title || '') ? 2 : 0) + (/^(ass|ssa)$/i.test(t.codec || '') ? 1 : 0)
  return full.sort((a, b) => rank(b) - rank(a) || lines(b) - lines(a))[0] || null // only signs: better look for a full one elsewhere
}

// ---------- opening and ending ----------
const NAMES = [['recap', /\b(recap|previously|last time)\b/i], ['preview', /\b(preview|next (time|episode))\b/i], ['ending', /\b(ending|end(ing)? credits|credits|outro|closing|ed ?\d*|ncED)\b/i], ['opening', /\b(opening|intro(duction)?|op ?\d*|title sequence|main titles?|ncOP|theme)\b/i]]
function chapterMarks (chapters, duration) {
  const c = (chapters || []).filter(x => isFinite(x.time)); const out = []; if (!duration || c.length < 2) return out
  const end = i => c[i + 1] ? c[i + 1].time : duration
  c.forEach((x, i) => { const t = x.title || ''; const len = end(i) - x.time; const k = NAMES.find(([, r]) => r.test(t)); if (k && len >= 5 && len < (k[0] === 'ending' ? 900 : 300) && !(k[0] === 'opening' && x.time > duration * 0.6)) out.push({ kind: k[0], a: x.time, b: end(i), by: 'chapters' }) })
  // "Chapter 2" says nothing, but one of exactly a minute and a half is nearly always the opening or the ending.
  if (!out.length && duration < 3900) c.forEach((x, i) => { const len = end(i) - x.time; if (Math.abs(len - 90) > 1.6) return; if (x.time < duration * 0.4 && !out.some(o => o.kind === 'opening')) out.push({ kind: 'opening', a: x.time, b: end(i), by: 'chapters' }); else if (x.time > duration * 0.6) out.push({ kind: 'ending', a: x.time, b: end(i), by: 'chapters' }) })
  return out
}
// Sound prints: for every 64 ms one number of 32 bits that says how the energy moves between 33 pitch bands.
// The same music gives nearly the same numbers in every episode, also after another compression.
const RATE = 8000; const HOP = 512; const WIN = 4096; const STEP = HOP / RATE; const spans = d => ({ head: Math.min(d * 0.38, 600), tail: Math.min(d * 0.28, 420) })
function print (pcm) { // samples at 8000 per second, one channel
  const n = Math.max(0, Math.floor((pcm.length - WIN) / HOP) + 1); const out = new Uint32Array(n); const re = new Float64Array(WIN); const im = new Float64Array(WIN)
  const hann = Float64Array.from({ length: WIN }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / WIN)); const cos = Float64Array.from({ length: WIN / 2 }, (_, i) => Math.cos(2 * Math.PI * i / WIN)); const sin = Float64Array.from({ length: WIN / 2 }, (_, i) => -Math.sin(2 * Math.PI * i / WIN))
  const edge = Array.from({ length: 34 }, (_, i) => Math.round(300 * Math.pow(2000 / 300, i / 33) * WIN / RATE)); const rev = new Uint16Array(WIN); for (let i = 0; i < WIN; i++) rev[i] = rev[i >> 1] >> 1 | (i & 1) << 11
  let prev = null
  for (let f = 0; f < n; f++) {
    let loud = 0; for (let i = 0; i < WIN; i++) { const x = pcm[f * HOP + i]; loud += x * x; re[rev[i]] = x * hann[i]; im[i] = 0 }
    for (let s = 2; s <= WIN; s <<= 1) { const h = s >> 1; const w = WIN / s; for (let i = 0; i < WIN; i += s) for (let j = 0, k = 0; j < h; j++, k += w) { const a = i + j; const b = a + h; const x = re[b] * cos[k] - im[b] * sin[k]; const y = re[b] * sin[k] + im[b] * cos[k]; re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y } }
    const e = new Float64Array(33); for (let b = 0; b < 33; b++) { let s = 0; for (let k = edge[b]; k < Math.max(edge[b + 1], edge[b] + 1); k++) s += re[k] * re[k] + im[k] * im[k]; e[b] = s }
    let v = 0; if (prev) for (let b = 0; b < 32; b++) if (e[b] - e[b + 1] - prev[b] + prev[b + 1] > 0) v |= 1 << b
    out[f] = loud / WIN < 2.5e-7 ? 0 : v >>> 0 || 1; prev = e // 0 means silence, which matches nothing
  }
  return out
}
const bits = v => { v -= v >>> 1 & 0x55555555; v = (v & 0x33333333) + (v >>> 2 & 0x33333333); return (v + (v >>> 4) & 0x0f0f0f0f) * 0x01010101 >>> 24 }
const off = (a, b) => a && b ? bits(a ^ b) : 16
// The longest stretch that two episodes share: [start in A, start in B, length], in seconds.
function shared (A, B, min = 15, max = 240) {
  const K = 4; const W = 16; let best = null; const na = A.length; const nb = B.length // first every 4th print, in windows of 4 seconds
  for (let d = -(na - W * K); d <= nb - W * K; d++) {
    const a0 = Math.max(0, -d); const a1 = Math.min(na, nb - d); const ring = new Uint8Array(W); let sum = 0; let i = 0; let from = -1; let last = -1
    const close = () => { if (from >= 0 && (!best || last - from > best.n)) best = { d, a: from, n: last - from }; from = -1 }
    for (let a = a0; a < a1; a += K, i++) { const x = off(A[a], B[a + d]); sum += x - ring[i % W]; ring[i % W] = x; if (i < W - 1) continue; if (sum < W * 10.2) { if (from < 0) from = a - (W - 1) * K; last = a + K } else if (from >= 0 && a - last > 3.2 / STEP) close() }
    close()
  }
  if (!best || best.n * STEP < min * 0.7) return null
  // Then the exact edges, print by print, in windows of one second.
  const { d } = best; const lo = Math.max(0, -d); const hi = Math.min(na, nb - d); const w = 16; const ok = c => { let s = 0; let n = 0; for (let k = c - (w >> 1); k < c + (w >> 1); k++) if (k >= lo && k < hi) { s += off(A[k], B[k + d]); n++ } return n > w / 2 && s / n < 11.2 }
  let a = best.a + (w >> 1); let b = best.a + best.n - (w >> 1); for (let gap = 0, k = a; k >= lo && gap < 20; k--) if (ok(k)) { a = k; gap = 0 } else gap++; for (let gap = 0, k = b; k < hi && gap < 20; k++) if (ok(k)) { b = k; gap = 0 } else gap++
  while (a < b && !ok(a)) a++; while (b > a && !ok(b)) b--
  const len = (b - a) * STEP + 0.3; if (len < min || len > max) return null
  return [a * STEP + (a <= lo + 10 ? 0 : 0.25), (a + d) * STEP, len]
}
// one: {head, tail, tailAt, duration} prints of the episode that plays; others: the same of its neighbours
function soundMarks (one, others) {
  const out = []; for (const [k, part] of [['opening', 'head'], ['ending', 'tail']]) for (const o of others) { const s = shared(one[part], o[part]); if (!s) continue; const at = part === 'tail' ? one.tailAt : 0; const a = at + s[0]; out.push({ kind: k, a: a < 1 ? 0 : a, b: Math.min(one.duration, at + s[0] + s[2] - 0.5), by: 'sound' }); break }
  return out
}
// Which other episodes are worth comparing with: the same series and season, nearest first.
function neighbours (names, i, parse) { const me = parse(names[i]); const same = p => p.episode != null && p.episode !== me.episode && p.season === me.season && p.title.toLowerCase() === me.title.toLowerCase(); return [1, -1, 2, -2, 3].map(d => i + d).filter(k => names[k] && same(parse(names[k]))).slice(0, 3) }
module.exports = { isAnime, chooseAudio, chooseSub, chapterMarks, print, shared, soundMarks, neighbours, spans, isJa, RATE, STEP }
