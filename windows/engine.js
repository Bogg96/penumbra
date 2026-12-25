// Runs mpv as a child process and talks to it over its JSON pipe.
const { spawn } = require('child_process'); const net = require('net'); const fs = require('fs'); const path = require('path')
const { EventEmitter } = require('events')
const WIN = process.platform === 'win32'
class Mpv extends EventEmitter {
  constructor (exe) { super(); this.exe = exe; this.id = 0; this.wait = new Map(); this.props = {}; this.queue = []; this.up = false; this.log = [] }
  start (args, tag = 'main') {
    this.pipe = WIN ? `\\\\.\\pipe\\penumbra-${process.pid}-${tag}-${Date.now()}` : `/tmp/penumbra-${process.pid}-${tag}-${Date.now()}`
    this.proc = spawn(this.exe, ['--input-ipc-server=' + this.pipe, ...args], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, cwd: path.dirname(this.exe) })
    const keep = d => { this.log.push(String(d)); if (this.log.length > 400) this.log.shift() }
    this.proc.stdout.on('data', keep); this.proc.stderr.on('data', keep)
    this.proc.on('error', e => { this.dead = true; this.emit('exit', e.message) })
    this.proc.on('exit', c => { this.dead = true; this.up = false; for (const w of this.wait.values()) w.no(new Error('engine closed')); this.wait.clear(); if (!WIN) fs.rm(this.pipe, () => {}); this.emit('exit', c) })
    this.connect(0); return this
  }
  connect (n) {
    if (this.dead) return
    const s = net.connect(this.pipe); let buf = ''
    s.setEncoding('utf8')
    s.on('connect', () => { this.sock = s; this.up = true; for (const q of this.queue.splice(0)) s.write(q); this.emit('up') })
    s.on('error', () => { if (!this.up && n < 400) setTimeout(() => this.connect(n + 1), 25) })
    s.on('close', () => { if (this.sock === s) this.up = false })
    s.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); if (l) { let m; try { m = JSON.parse(l) } catch { continue } this.msg(m) } } })
  }
  msg (m) {
    if (m.event === 'property-change') { this.props[m.name] = m.data; this.emit('prop', m.name, m.data); return }
    if (m.event) { this.emit('event', m); this.emit('ev:' + m.event, m); return }
    const w = this.wait.get(m.request_id); if (!w) return
    this.wait.delete(m.request_id); m.error === 'success' ? w.ok(m.data) : w.no(new Error(m.error + ': ' + w.what))
  }
  cmd (...a) {
    if (this.dead) return Promise.reject(new Error('engine closed'))
    const id = ++this.id; const line = JSON.stringify({ command: a, request_id: id }) + '\n'
    return new Promise((ok, no) => { this.wait.set(id, { ok, no, what: a.join(' ').slice(0, 160) }); this.up ? this.sock.write(line) : this.queue.push(line) })
  }
  set (k, v) { return this.cmd('set_property', k, v) }
  get (k) { return this.cmd('get_property', k) }
  observe (...ks) { for (const k of ks) this.cmd('observe_property', ++this.id, k).catch(() => {}) }
  quit () { if (this.dead) return; this.cmd('quit').catch(() => {}); const p = this.proc; setTimeout(() => { if (!this.dead) p.kill() }, 1500).unref?.() }
}
module.exports = { Mpv }
