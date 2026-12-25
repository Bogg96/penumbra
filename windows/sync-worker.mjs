// Lines subtitles up with the speech in the film.
// 1. mpv decodes short stretches of the soundtrack. 2. Silero VAD marks where people talk.
// 3. The subtitle times are slid (and stretched, for 25 vs 23.976 fps versions) until they fit the speech best.
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url'
import * as ort from 'onnxruntime-web/wasm'
const here = path.dirname(fileURLToPath(import.meta.url)); const STEP = 512 / 16000
const post = m => process.parentPort ? process.parentPort.postMessage(m) : process.send ? process.send(m) : null
let session
async function vad (chunks) { // Float32Array[] at 16 kHz, returns speech probability per 32 ms for each
  if (!session) {
    ort.env.wasm.numThreads = Math.max(1, Math.min(4, os.cpus().length >> 1)); ort.env.logLevel = 'error'
    session = await ort.InferenceSession.create(new Uint8Array(fs.readFileSync(path.join(here, 'vendor', 'silero_vad.onnx'))), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' })
  }
  const N = chunks.length; const steps = Math.max(...chunks.map(c => Math.floor(c.length / 512))); const out = chunks.map(c => new Float32Array(Math.floor(c.length / 512)))
  let state = new ort.Tensor('float32', new Float32Array(2 * N * 128), [2, N, 128]); const sr = new ort.Tensor('int64', BigInt64Array.from([16000n]), [])
  for (let t = 0; t < steps; t++) {
    const x = new Float32Array(N * 576)
    for (let i = 0; i < N; i++) { const c = chunks[i]; const e = Math.min(c.length, (t + 1) * 512); const s = t * 512 - 64; if (t * 512 < c.length) for (let k = Math.max(0, s); k < e; k++) x[i * 576 + k - s] = c[k] }
    const r = await session.run({ input: new ort.Tensor('float32', x, [N, 576]), state, sr }); state = r.stateN
    const p = r.output.data; for (let i = 0; i < N; i++) if (t < out[i].length) out[i][t] = p[i]
    if (t % 200 === 0) post({ type: 'progress', value: 0.35 + 0.5 * t / steps, text: 'Listening for speech' })
  }
  return out
}
function decodeAudio (o, start, len, i) {
  const f = path.join(os.tmpdir(), `penumbra-sync-${process.pid}-${i}.wav`)
  const af = o.center ? ['--af=lavfi=[pan=mono|c0=FC]'] : []
  const args = ['--no-config', '--load-scripts=no', '--ytdl=no', '--vid=no', '--sid=no', '--aid=' + (o.aid || 'auto'), '--ao=pcm', '--ao-pcm-file=' + f, '--audio-samplerate=16000', '--audio-format=s16', '--audio-channels=mono', '--gapless-audio=no', '--start=' + start, '--length=' + len, '--hr-seek=yes', '--really-quiet', ...af, '--', o.file]
  return new Promise((resolve, reject) => {
    const p = spawn(o.exe, args, { stdio: 'ignore', windowsHide: true, cwd: path.dirname(o.exe) }); const t = setTimeout(() => p.kill(), 180000)
    p.on('error', reject)
    p.on('exit', () => {
      clearTimeout(t)
      try {
        const b = fs.readFileSync(f); fs.unlinkSync(f); let at = 12; while (at + 8 < b.length && b.toString('latin1', at, at + 4) !== 'data') at += 8 + b.readUInt32LE(at + 4)
        const d = b.subarray(at + 8); const a = new Float32Array(d.length >> 1); for (let k = 0; k < a.length; k++) a[k] = d.readInt16LE(k * 2) / 32768; resolve(a)
      } catch { resolve(new Float32Array(0)) }
    })
  })
}
const F = 25 / (24000 / 1001); const RATIOS = [[1, ''], [F, '25 to 23.976 fps'], [1 / F, '23.976 to 25 fps'], [1001 / 1000, '24 to 23.976 fps'], [1000 / 1001, '23.976 to 24 fps'], [25 / 24, '25 to 24 fps'], [24 / 25, '24 to 25 fps']]
export function align (windows, events, maxShift = 120) { // windows: [{start, prob}]
  events = events.filter(e => e.b - e.a < 12 && !/^[\s♪#*([].*[\])♪#*\s]$/s.test(e.text || 'x'))
  if (events.length < 8) throw new Error('This subtitle has too few lines to compare')
  let mean = 0; let n = 0; for (const w of windows) for (const p of w.prob) { mean += p; n++ } mean /= n
  if (mean < 0.01) throw new Error('No speech found in the parts of the film that were checked')
  const score = (ratio, shift, coarse, only) => { // agreement between speech and visible lines, -1..1
    let s = 0; let on = 0; let c = 0; let vv = 0
    for (const w of only ? [only] : windows) {
      const N = w.cum.length - 1; const t0 = w.start; const dur = N * STEP
      const lo = (t0 - shift) / ratio - 12; let i = lower(events, lo)
      for (; i < events.length; i++) {
        const a = events[i].a * ratio + shift - t0; const b = events[i].b * ratio + shift - t0; if (a > dur) break; if (b <= 0) continue
        const ia = Math.max(0, Math.round(a / STEP)); const ib = Math.min(N, Math.round(b / STEP)); if (ib > ia) { s += w.cum[ib] - w.cum[ia]; on += ib - ia }
      }
      c += N; vv += w.var
    }
    const pOn = on / c; if (pOn < 0.02 || pOn > 0.98) return -1
    return s / c / Math.sqrt(pOn * (1 - pOn) * vv / c)
  }
  for (const w of windows) { w.cum = new Float64Array(w.prob.length + 1); w.var = 0; for (let i = 0; i < w.prob.length; i++) { const d = w.prob[i] - mean; w.cum[i + 1] = w.cum[i] + d; w.var += d * d } }
  const all = []
  for (const [r, name] of RATIOS) for (let s = -maxShift; s <= maxShift; s += 0.1) all.push([score(r, s, true), r, s, name])
  all.sort((a, b) => b[0] - a[0]); let [sc, r, s, name] = all[0]
  // Prefer no stretching unless it is clearly better.
  const plain = all.find(x => x[1] === 1); if (r !== 1 && plain[0] > sc * 0.93) [sc, r, s, name] = plain
  for (let d = -0.15; d <= 0.15; d += 0.01) { const v = score(r, s + d); if (v > sc) { sc = v; name = name; s = s + d; d = -0.15 } }
  // Fine step: people notice when a line starts, so line up the starts with the moments speech begins.
  const diffs = []
  for (const w of windows) {
    let quiet = 99
    for (let i = 0; i < w.prob.length; i++) {
      if (w.prob[i] > 0.5) { if (quiet * STEP > 0.7) { const t = w.start + i * STEP; const k = lower(events, (t - s - 0.9) / r); let best = null; for (let j = k; j < events.length && events[j].a * r + s < t + 0.9; j++) { const d = t - (events[j].a * r + s); if ((j === 0 || events[j].a - events[j - 1].b > 0.25) && (best === null || Math.abs(d) < Math.abs(best))) best = d } if (best !== null) diffs.push(best) } quiet = 0 } else quiet++
    }
  }
  if (diffs.length >= 8) { diffs.sort((a, b) => a - b); s += Math.max(-0.5, Math.min(0.5, diffs[diffs.length >> 1])) }
  const rest = all.filter(x => Math.abs(x[2] - s) > 3 || x[1] !== r && Math.abs(x[2] - s) > 3).slice(0, 400); const second = rest.length ? rest[0][0] : 0
  const now = score(1, 0)
  // Does every part of the film agree? If not, this is another cut (or has adverts in it).
  const local = windows.map(w => { let b = [-9, 0]; for (let d = -4; d <= 4; d += 0.1) { const v = score(r, s + d, false, w); if (v > b[0]) b = [v, d] } return { at: w.start, off: b[1], v: b[0] } }).filter(x => x.v > 0.25)
  const uneven = local.filter(x => Math.abs(x.off) > 1.2).length > local.length * 0.34 && local.length >= 3
  return { scale: r, delay: Math.round(s * 100) / 100, score: sc, before: now, margin: sc - second, name, uneven, sure: sc > 0.22 && sc - second > 0.04 }
}
function lower (ev, t) { let a = 0; let b = ev.length; while (a < b) { const m = (a + b) >> 1; ev[m].a < t ? a = m + 1 : b = m } return a }
export async function run (o) {
  if (o.windows) return { ...align(o.windows, o.events, o.maxShift || 120), windows: null }
  const D = o.duration; const first = events => events.length ? events[0].a : 0
  let spans
  if (o.limit) spans = [[0, Math.min(o.limit, D)]] // only the beginning is downloaded so far
  else if (D < 1500) spans = [[0, D]]
  else { const len = 150; const n = 8; const a = D * 0.05; const b = D * 0.9 - len; spans = Array.from({ length: n }, (_, i) => [a + (b - a) * i / (n - 1), len]) }
  if (spans.length === 1 && spans[0][1] > 300) { const [s0, l] = spans[0]; const k = Math.min(8, Math.ceil(l / 150)); spans = Array.from({ length: k }, (_, i) => [s0 + i * l / k, l / k]) }
  const audio = new Array(spans.length); let done = 0; let next = 0
  await Promise.all([0, 1, 2].map(async () => { while (next < spans.length) { const i = next++; audio[i] = await decodeAudio(o, spans[i][0], spans[i][1], i); post({ type: 'progress', value: 0.35 * ++done / spans.length, text: 'Reading the soundtrack' }) } }))
  const ok = spans.map((s, i) => ({ start: s[0], a: audio[i] })).filter(x => x.a.length > 16000 * 5); if (!ok.length) throw new Error('The soundtrack could not be read')
  const prob = await vad(ok.map(x => x.a)); post({ type: 'progress', value: 0.9, text: 'Matching the lines' })
  const windows = ok.map((x, i) => ({ start: x.start, prob: prob[i] }))
  let r; try { r = align(windows, o.events, o.maxShift || 120) } catch (e) { r = { error: e.message } }
  return { ...r, windows: windows.map(w => ({ start: w.start, prob: w.prob })) }
}
process.parentPort?.on('message', async e => { try { post({ type: 'done', result: await run(e.data) }) } catch (err) { post({ type: 'error', error: err.message }) } })
