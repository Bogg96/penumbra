// node tools/bars-test.js: checks when "Follow every scene" may change the picture. No video needed.
const { Bars, filters, depthOf } = require('../windows/bars.js'); let bad = 0
const ok = (name, v) => { console.log((v ? 'ok    ' : 'WRONG ') + name); if (!v) bad++ }
const side = (t, b, l = 0, r = 0) => ({ t, b, l, r }); const m = (lo, hi = lo, pk = lo) => ({ lo, hi, pk })
const scope = m(side(138, 138), side(139, 139)); const full = m(side(0, 0)); const rnd = (a, b) => a + Math.floor(Math.random() * (b - a))
const film = () => { const b = new Bars(1920, 1080); let t = 0; b.run = (sec, f) => { const seen = new Set(); for (const e = t + sec; t < e; t += 0.1) seen.add(b.rect(b.feed(t, typeof f === 'function' ? f() : f))); return [...seen] }; return b }
const S = '1920x802+0+139'
{ const b = film(); ok('a new film: real bars go after about two seconds', !b.run(1.5, scope).includes(S) && b.run(2, scope).includes(S)); ok('a bright taller scene opens within 0.2 s', b.run(0.2, full) && b.run(0.1, full).join() === ''); ok('known bars go again within half a second', b.run(0.5, scope).at(-1) === S) }
{ const b = film(); b.run(4, scope); ok('a night scene inside the bars changes nothing', b.run(20, () => m(side(rnd(138, 400), rnd(138, 400), rnd(0, 300), rnd(0, 300)), side(420, 420, 400, 400))).join() === S); ok('a black screen changes nothing', b.run(5, null).join() === S) }
{ const b = film(); b.learn(side(138, 138)); ok('a night scene over the whole picture is never cut', b.run(60, () => { const x = rnd(60, 220); return m(side(x, rnd(60, 220)), side(x + rnd(30, 200), 300), side(rnd(0, 60), rnd(0, 60))) }).join() === '') }
{ const b = film(); ok('a dark doorway is not a film shape', b.run(30, m(side(150, 96, 300, 420))).join() === '') }
{ const b = film(); b.run(4, scope); const line = m(side(138, 50), side(139, 52)); let n = 0; let last = S; for (let i = 0; i < 30; i++) for (const f of [line, scope]) for (const r of b.run(2, f)) if (r !== last) { n++; last = r } ok('subtitles in the bars do not make it go back and forth', n <= 3) }
{ const b = film(); const r = b.survey([scope, scope, full, m(side(300, 250), side(400, 400)), scope, null]); ok('two shapes are found before the film plays', r.varied && r.bars.t === 0 && b.shapes.length === 1); const c = film(); const q = c.survey([scope, scope, null, scope, m(side(200, 180), side(300, 300))]); ok('one shape is found before the film plays', !q.varied && c.rect(q.bars) === S) }
ok('bits per pixel', depthOf('nv12') === 8 && depthOf('p010') === 10 && depthOf('yuv420p10le') === 10 && depthOf('yuv420p') === 8); ok('never two measurements on one frame', new Set(filters(['a', 'b']).join().match(/\),\d\)/g)).size === 3)
process.exit(bad ? 1 : 0)
