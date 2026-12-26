'use strict'
// Black bars: decides from measurements of the picture when the film really changed its shape.
// A real bar is evenly black, ends in a sharp line, is equally big on both sides and stays in the same place for a whole
// film. A dark scene has faint detail in the black, soft ends, and an edge that moves about. Only the first may change the crop.
const SHAPES = [1.33, 1.37, 1.43, 1.5, 1.56, 1.6, 1.66, 1.78, 1.85, 1.9, 2, 2.1, 2.2, 2.28, 2.35, 2.39, 2.42, 2.55, 2.66, 2.76]
const SIDES = ['t', 'b', 'l', 'r']; const NONE = { t: 0, b: 0, l: 0, r: 0 }

// Three measurements: where lines stop being black, where they are clearly not black, and the outermost single point that
// is not black. `depth` is the number of bits of a pixel, `full` a film that uses 0 for black, not 16. A black 4K frame takes
// long to measure, so each is taken about 8 times a second and never two on the same frame; `every` turns that off.
function filters (names, { depth = 8, full = false, fps = 24 } = {}, every) {
  const k = full ? 0 : 16; const max = 2 ** depth - 1; const lim = v => (v * 2 ** (depth - 8) / max).toFixed(5); const n = Math.max(3, Math.round(fps / 8)); const on = i => every ? '' : `:enable='eq(mod(n,${n}),${i})'`
  return [`@${names[0]}:lavfi=[cropdetect=limit=${lim(k + 2.5)}:round=2:skip=0:reset=1${on(0)},bbox=min_val=${(k + 9) * 2 ** (depth - 8)}${on(1)}]`, `@${names[1]}:lavfi=[cropdetect=limit=${lim(k + 12)}:round=2:skip=0:reset=1${on(2)}]`]
}
const depthOf = f => /^nv/.test(f || '') ? 8 : +(/p0?(10|12|14|16)/.exec(f || '')?.[1] || 8)
function side (m, key, W, H) {
  if (!m) return null; const g = k => +m[`lavfi.${key}.${k}`]; const [x1, x2, y1, y2] = [g('x1'), g('x2'), g('y1'), g('y2')]
  return x2 > x1 && y2 > y1 ? { t: y1, b: H - 1 - y2, l: x1, r: W - 1 - x2 } : null
}
// The two answers of the engine -> one measurement, or null when the whole frame is black.
const read = (a, b, W, H) => { const lo = side(a, 'cropdetect', W, H); return lo && { lo, hi: side(b, 'cropdetect', W, H), pk: side(a, 'bbox', W, H) || lo } }

class Bars {
  constructor (W, H, par = 1) {
    this.W = W; this.H = H; this.par = par || 1; this.soft = Math.max(4, Math.round(H / 270)); this.near = Math.max(3, Math.round(H / 360))
    this.shapes = []; this.now = NONE; this.grain = false // grain or noise in the bars themselves: single points say nothing
     this.reset(); this.wait = 0; this.wide = NONE // what is black in the whole film
  }
  reset () { this.try = null; this.out = null; this.last = null }
  // The bars of this frame if they look like real ones, otherwise null. `clean`: no lit point inside the bars.
  bars (m) {
    if (!m || !m.hi) return null; const { lo, hi, pk } = m; const e = {}; let clean = true
    for (const s of SIDES) {
      if (lo[s] <= this.soft) { e[s] = 0; if (hi[s] > this.soft * 3 + this.H * 0.02) return null; continue }
      if (hi[s] - lo[s] > this.soft) return null; e[s] = lo[s]; if (pk[s] < lo[s] - this.soft * 2) clean = false
    }
    if (Math.abs(e.t - e.b) > this.soft * 2 || Math.abs(e.l - e.r) > this.soft * 2) return null
    const w = this.W - e.l - e.r; const h = this.H - e.t - e.b; if (w < this.W * 0.4 || h < this.H * 0.4) return null
    if (SIDES.some(s => e[s]) && !SHAPES.some(x => Math.abs(w * this.par / h / x - 1) < 0.015)) return null
    return { ...e, clean }
  }
  same (a, b) { return SIDES.every(s => Math.abs(a[s] - b[s]) <= this.near) }
  known (e) { return this.same(e, NONE) ? NONE : this.shapes.find(x => this.same(x, e)) }
  learn (e) { if (this.known(e)) return; const { t, b, l, r } = e; this.shapes.push({ t, b, l, r }) }
  // Something of the picture lies outside these bars.
  beyond (m, e) { return SIDES.some(s => m.lo[s] < e[s] - this.near) ? 2 : !this.grain && SIDES.some(s => m.pk[s] < e[s] - this.soft * 2) ? 1 : 0 }
  // One measurement of the running film; `t` in seconds. Returns the bars to cut off.
  feed (t, m) {
    const step = this.last == null ? 0 : t - this.last; if (step < 0 || step > 1.5) this.reset(); this.last = t; if (!m) { this.out = null; return this.now }
    const e = this.bars(m); const k = e && this.known(e)
    // Picture is being cut off: open up at once. Single bright points could be noise, so those must stay for a moment.
    const out = this.beyond(m, this.now)
    if (out) {
      this.out ||= { t, n: 0, lines: 0 }; this.out.n++; if (out === 2) this.out.lines++
      if (this.out.lines >= 2 || (this.out.n >= 4 && t - this.out.t >= 0.5)) {
        const fits = k && !this.beyond(m, k) ? k : this.shapes.filter(x => !this.beyond(m, x)).sort((a, b) => (b.t + b.b + b.l + b.r) - (a.t + a.b + a.l + a.r))[0] || NONE
        // One bar still stands exactly where it was: a subtitle or logo in the other bar, not a new shape. Close again later each time, so it does not go back and forth.
        const still = !k && m.hi && SIDES.some(s => this.now[s] && Math.abs(m.lo[s] - this.now[s]) <= this.near && m.hi[s] - m.lo[s] <= this.soft)
        this.wait = still ? Math.min(60, Math.max(3, this.wait * 2)) : 0; this.now = fits; this.out = null; this.try = null; return this.now
      }
    } else this.out = null
    if (k && this.same(k, this.now) && k === NONE) this.wait = 0
    // Closing in: only on real bars, and only after they stayed. Shapes seen before in this film need less proof.
    if (this.try) {
      const c = this.try; if (this.beyond(m, c.e) === 2) this.try = null
      else { if (this.beyond(m, c.e) === 1) c.lit = t; if (e && this.same(e, c.e)) { c.n++; c.held += Math.min(step, 0.5) } }
    }
    if (e && !this.same(e, this.now) && SIDES.every(s => e[s] >= this.now[s] - this.near) && !(this.try && this.same(e, this.try.e))) this.try = { e, t, n: 1, held: 0, lit: null }
    const c = this.try; if (!c) return this.now
    const old = this.known(c.e); const need = Math.max(this.wait, c.lit != null ? 8 : old ? 0.15 : 2)
    if (c.n >= (old ? 2 : 6) && c.held >= need) { if (c.lit != null) this.grain = true; this.learn(c.e); this.now = this.known(c.e); this.try = null }
    return this.now
  }
  // Moments from all over the film, taken before it plays. Shapes that turn up twice in exactly the same place are real.
  survey (list) {
    const got = list.map(m => ({ m, e: this.bars(m) })); const real = got.filter(g => g.e && SIDES.some(s => g.e[s])); const groups = []
    for (const g of real) { const f = groups.find(x => this.same(x[0], g.e)); f ? f.push(g.e) : groups.push([g.e]) }
    const sure = groups.filter(g => g.length >= (list.length > 4 ? 2 : 1)).sort((a, b) => b.length - a.length).map(g => g.sort((a, b) => a.t + a.l - b.t - b.l)[0]); sure.forEach(e => this.learn(e)); const all = sure.length ? real.filter(g => this.known(g.e)) : []; this.grain = all.length > 0 && all.filter(g => !g.e.clean).length > all.length * 0.6
    if (!sure.length) return { bars: NONE, varied: false }
    const wide = sure.reduce((a, b) => a.t + a.b + a.l + a.r <= b.t + b.b + b.l + b.r ? a : b); const over = got.some(g => g.m && this.beyond(g.m, wide) === 2)
    this.wide = over ? NONE : wide; return { bars: this.wide, varied: over || sure.length > 1 }
  }
  // One line more than measured, because the last line is often half black.
  rect (e) { if (this.same(e, NONE)) return ''; const [t, b, l, r] = SIDES.map(s => e[s] && e[s] + 1); return `${this.W - l - r}x${this.H - t - b}+${l}+${t}` }
}
module.exports = { Bars, filters, read, depthOf, NONE }
