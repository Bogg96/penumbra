// Looks for a newer Penumbra on GitHub, downloads its setup file and runs it.
const fs = require('fs'); const path = require('path'); const os = require('os'); const crypto = require('crypto'); const { spawn } = require('child_process')
const FEED = process.env.PENUMBRA_FEED || 'https://github.com/Bogg96/penumbra/releases/latest/download/latest.json'
const num = v => String(v || '').replace(/^v/, '').split('.').map(x => parseInt(x, 10) || 0)
const newer = (a, b) => { const x = num(a); const y = num(b); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false }
class Updater {
  constructor ({ version, fetch, onState, log }) { this.version = version; this.fetch = fetch; this.onState = onState; this.log = log || (() => {}); this.state = { status: 'none' } }
  set (s) { this.state = { ...this.state, ...s }; this.onState(this.state) }
  // Clears away the setup file after an update.
  tidy () { setTimeout(() => fs.rm(path.join(os.tmpdir(), 'penumbra-update'), { recursive: true, force: true }, () => {}), 15000).unref() }
  async check () {
    if (['downloading', 'installing'].includes(this.state.status)) return this.state
    const r = await this.fetch(FEED, { cache: 'no-store', signal: AbortSignal.timeout(15000) }); if (r.status === 404) return this.state
    if (!r.ok) throw new Error('GitHub answered ' + r.status)
    const j = await r.json(); const f = j.windows
    if (!f || !/^https:\/\/github\.com\/Bogg96\/penumbra\/releases\/download\//.test(f.url) && !process.env.PENUMBRA_FEED) return this.state
    if (!/^[0-9a-f]{64}$/.test(f.sha256 || '') || !newer(j.version, this.version)) { this.set({ status: 'none', version: null }); return this.state }
    this.file = f; this.set({ status: 'available', version: String(j.version), notes: Array.isArray(j.notes) ? j.notes.slice(0, 20).map(String) : [], size: f.size, error: null }); return this.state
  }
  // Downloads next to the temp files, checks the fingerprint, then hands over to the setup program.
  async install () {
    if (this.state.status !== 'available') return; const f = this.file; const dir = path.join(os.tmpdir(), 'penumbra-update'); const out = path.join(dir, `Penumbra-Setup-${num(this.state.version).join('.')}.exe`)
    this.set({ status: 'downloading', got: 0, error: null })
    try {
      fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true })
      const r = await this.fetch(f.url); if (!r.ok) throw new Error('GitHub answered ' + r.status)
      const h = crypto.createHash('sha256'); const w = fs.createWriteStream(out); let got = 0; let shown = 0; const fail = new Promise((_, no) => w.once('error', no)); fail.catch(() => {})
      const rd = r.body.getReader(); let last = Date.now(); const stall = setInterval(() => { if (Date.now() - last > 45000) rd.cancel('stalled').catch(() => {}) }, 5000)
      try { while (true) { const { done, value } = await rd.read(); if (done) break; last = Date.now(); h.update(value); got += value.length; if (!w.write(value)) await Promise.race([new Promise(ok => w.once('drain', ok)), fail]); if (last - shown > 250) { shown = last; this.set({ got }) } } } finally { clearInterval(stall) }
      await Promise.race([new Promise(ok => w.end(ok)), fail])
      if (h.digest('hex') !== f.sha256) throw new Error('The download was damaged')
      this.set({ status: 'installing', got }); const run = spawn(out, ['/RUN'], { detached: true, stdio: 'ignore' }); let gone = null; run.once('error', e => { gone = e }); run.once('exit', c => { gone = gone || new Error('setup ended ' + c) }); run.unref()
      // The setup window shows the progress. Penumbra stays until that window is there, so the screen is never empty.
      const seen = path.join(dir, 'window'); for (let i = 0; i < 200 && !fs.existsSync(seen); i++) { if (gone) throw gone; await new Promise(ok => setTimeout(ok, 100)) }
      return true
    } catch (e) { this.log('update', e.message); fs.rmSync(dir, { recursive: true, force: true }); this.set({ status: 'available', error: /damaged/.test(e.message) ? 'The download was damaged. Try again.' : this.state.status === 'installing' ? 'The update could not start. Try again.' : 'The download stopped. Check your connection and try again.' }); return false }
  }
}
module.exports = { Updater, newer }
