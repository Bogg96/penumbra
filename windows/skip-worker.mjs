// Finds the opening and ending of an episode by comparing its sound with the episodes next to it.
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import crypto from 'node:crypto'; import anime from './anime.js'
const post = m => process.parentPort ? process.parentPort.postMessage(m) : process.send?.(m)
function decode (o, file, start, len) {
  const f = path.join(os.tmpdir(), `penumbra-skip-${process.pid}-${Math.round(start)}-${crypto.randomBytes(3).toString('hex')}.wav`)
  const args = ['--no-config', '--load-scripts=no', '--ytdl=no', '--vid=no', '--sid=no', ...(o.lang ? ['--alang=' + o.lang] : []), '--ao=pcm', '--ao-pcm-file=' + f, '--audio-samplerate=' + anime.RATE, '--audio-format=s16', '--audio-channels=mono', '--gapless-audio=no', '--start=' + start, '--length=' + len, '--hr-seek=yes', '--really-quiet', ...(process.platform === 'win32' ? ['--priority=belownormal'] : []), '--', file]
  return new Promise(resolve => {
    const p = spawn(o.exe, args, { stdio: 'ignore', windowsHide: true, cwd: path.dirname(o.exe) }); const t = setTimeout(() => p.kill(), 120000); p.on('error', () => { clearTimeout(t); resolve(null) })
    p.on('exit', () => { clearTimeout(t); try { const b = fs.readFileSync(f); let at = 12; while (at + 8 < b.length && b.toString('latin1', at, at + 4) !== 'data') at += 8 + b.readUInt32LE(at + 4); const d = b.subarray(at + 8); const a = new Float32Array(d.length >> 1); for (let k = 0; k < a.length; k++) a[k] = d.readInt16LE(k * 2) / 32768; resolve(a) } catch { resolve(null) } finally { try { fs.unlinkSync(f) } catch {} } })
  })
}
const length = (o, file) => new Promise(resolve => { let s = ''; const p = spawn(o.exe, ['--no-config', '--load-scripts=no', '--ytdl=no', '--vo=null', '--ao=null', '--frames=1', '--no-audio', '--no-sub', '--term-playing-msg=DUR=${=duration}=', '--', file], { windowsHide: true, cwd: path.dirname(o.exe), stdio: ['ignore', 'pipe', 'ignore'] }); const t = setTimeout(() => p.kill(), 20000); p.stdout.on('data', d => { s += d }); p.on('error', () => resolve(0)); p.on('exit', () => { clearTimeout(t); resolve(parseFloat((s.match(/DUR=([\d.]+)=/) || [])[1]) || 0) }) })
const key = (o, file) => { const s = fs.statSync(file); return path.join(o.dir, crypto.createHash('sha1').update([file, s.size, Math.round(s.mtimeMs), o.lang].join('|')).digest('hex')) }
async function prints (o, file, duration) { // kept, because the next episode needs them again
  const k = key(o, file) + '.print'
  try { const b = fs.readFileSync(k); const h = new Float64Array(b.buffer.slice(b.byteOffset, b.byteOffset + 24)); const u = new Uint32Array(b.buffer.slice(b.byteOffset + 24, b.byteOffset + b.length)); fs.utimesSync(k, new Date(), new Date()); return { duration: h[0], tailAt: h[1], head: u.subarray(0, h[2]), tail: u.subarray(h[2]) } } catch {}
  const d = duration || await length(o, file); if (d < 240) return null; const s = anime.spans(d); const tailAt = d - s.tail
  const [a, b] = await Promise.all([decode(o, file, 0, s.head), decode(o, file, tailAt, s.tail)]); if (!a || !b || a.length < 60 * anime.RATE) return null
  const r = { duration: d, tailAt, head: anime.print(a), tail: anime.print(b) }
  try { fs.mkdirSync(o.dir, { recursive: true }); const out = Buffer.concat([Buffer.from(new Float64Array([d, tailAt, r.head.length]).buffer), Buffer.from(r.head.buffer), Buffer.from(r.tail.buffer)]); fs.writeFileSync(k + '.new', out); fs.renameSync(k + '.new', k) } catch {}
  return r
}
function tidy (dir) { try { const l = fs.readdirSync(dir).map(n => { const f = path.join(dir, n); return [f, fs.statSync(f).mtimeMs] }).sort((a, b) => b[1] - a[1]); for (const [f] of l.slice(400)) fs.unlinkSync(f) } catch {} }
export async function run (o) { // {exe, dir, file, duration, lang, others: [files]}
  const kept = key(o, o.file) + '.json'; try { const r = JSON.parse(fs.readFileSync(kept, 'utf8')); if (r.marks.length || r.with.length >= o.others.length) return r.marks } catch {}
  const me = await prints(o, o.file, o.duration); if (!me) return []; const marks = []; const used = []
  for (const f of o.others) { // one neighbour is normally enough; the others are asked when something is still missing
    const n = await prints(o, f); if (!n) continue; used.push(f)
    for (const m of anime.soundMarks(me, [n])) if (!marks.some(x => x.kind === m.kind)) { marks.push(m); post({ type: 'marks', marks }) }
    if (marks.length === 2) break
  }
  try { fs.writeFileSync(kept, JSON.stringify({ marks, with: used })) } catch {}; tidy(o.dir); return marks
}
const go = async m => { try { post({ type: 'done', marks: await run(m) }) } catch (e) { post({ type: 'error', error: e.message }) } }
process.parentPort ? process.parentPort.on('message', e => go(e.data)) : process.send && process.on('message', go)
