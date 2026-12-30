const fs = require('fs'); const path = require('path')
const DEFAULTS = {
  picture: {
    hdr: true, sdrBoost: true, boostHdrToo: true, toneMapBy: 'player', peak: 1000, gamut: 'dci-p3', oled: true,
    autoWindowsHdr: true, toneMapping: 'spline', gamutMode: 'perceptual', contrastRecovery: 0.3, exposure: 1,
    vibrance: 0.5, saturation: 0, contrast: 0, brightness: 0, gamma: 0, blackLevel: 0, sharpness: 0,
    enhance: 'off', denoise: false, deband: false, rtxHdr: false, saved: null,
    scale: 'ewa_lanczossharp', dscale: 'mitchell'
  },
  frame: { crop: 'smart', fillWide: true, deinterlace: 'auto', smooth: false },
  decode: { hwdec: true },
  audio: { device: 'auto', passthrough: false, exclusive: false, night: false, dialogue: 0, volume: 100, langs: '' },
  subs: { langs: ['ro', 'en'], autoDownload: true, autoSync: true, saveBeside: true, size: 45, color: '#DDDDDD', pos: 100, font: '', bold: false, style: 'outline', overrideAss: false, hdrBrightness: 200, keys: { subsro: '', subdl: '' }, sources: { opensubtitles: true, yify: true, gestdown: true, subsro: true, subdl: true } },
  torrent: { dir: '', maxGB: 0, keep: true, upKBps: 500, stopAfter: true },
  general: { resume: true, autoNext: true, startFullscreen: false, seekStep: 5, skip: 'button', tick: true, singleClickPause: true, onTop: false, checkUpdates: true, screenshotDir: '', extra: '' },
  explorer: { pins: [], last: '', view: 'grid', sort: 'name', hideEmpty: false },
  // Anime has its own picture settings. `shows` remembers, per series, what was corrected by hand.
  anime: { auto: true, sound: 'ja', look: 'film', film: null, anime: null, shows: null },
  window: null, imported: false
}
const merge = (d, s) => {
  if (Array.isArray(d) || d === null || typeof d !== 'object') return s === undefined ? d : s
  const o = {}; for (const k of Object.keys(d)) o[k] = s && typeof s === 'object' && k in s ? merge(d[k], s[k]) : structuredClone(d[k]); return o
}
class Store {
  constructor (dir) {
    this.dir = dir; fs.mkdirSync(dir, { recursive: true })
    this.file = path.join(dir, 'settings.json'); this.hfile = path.join(dir, 'history.json')
    this.s = merge(DEFAULTS, this.read(this.file)); this.h = this.read(this.hfile) || {}
  }
  read (f) { for (const x of [f, f + '.bak']) { try { return JSON.parse(fs.readFileSync(x, 'utf8')) } catch {} } return undefined }
  write (f, o) { try { const t = f + '.tmp'; fs.writeFileSync(t, JSON.stringify(o, null, 1)); try { fs.copyFileSync(f, f + '.bak') } catch {} fs.renameSync(t, f) } catch (e) { console.error('save failed', e.message) } }
  save () { clearTimeout(this.t); this.t = setTimeout(() => this.write(this.file, this.s), 300) }
  saveHistory () {
    clearTimeout(this.ht); this.ht = setTimeout(() => {
      const ks = Object.keys(this.h); if (ks.length > 1500) { ks.sort((a, b) => this.h[b].when - this.h[a].when).slice(1500).forEach(k => delete this.h[k]) }
      this.write(this.hfile, this.h)
    }, 300)
  }
  flush () { clearTimeout(this.t); clearTimeout(this.ht); this.write(this.file, this.s); this.write(this.hfile, this.h) }
  set (p, v) { const ks = p.split('.'); let o = this.s; for (const k of ks.slice(0, -1)) o = o[k]; o[ks.at(-1)] = v; this.save() }
  reset (section) { this.s[section] = structuredClone(DEFAULTS[section]); this.save() }
}
// Reads the parts of an existing mpv.conf that have a matching control here.
function importMpv (conf, s) {
  let txt; try { txt = fs.readFileSync(conf, 'utf8') } catch { return null }
  const o = {}; const done = []
  for (let l of txt.split(/\r?\n/)) {
    l = l.trim(); if (!l || l[0] === '#') continue; if (l[0] === '[') break
    const m = l.match(/^([\w-]+)(?:\s*=\s*(.*))?$/); if (!m) continue
    let v = (m[2] ?? 'yes').trim(); const q = v.match(/^(['"])(.*?)\1/); v = q ? q[2] : v.replace(/\s+#.*$/, '').trim(); o[m[1]] = v
  }
  const P = s.picture; const num = v => Number.isFinite(+v)
  const put = (k, f) => { if (k in o && f(o[k]) !== false) done.push(k) }
  put('target-peak', v => { P.peak = num(v) ? +v : 0 }); put('target-gamut', v => { P.gamut = v || 'auto' })
  put('target-contrast', v => { P.oled = v === 'inf' }); put('target-colorspace-hint', v => { P.hdr = v !== 'no' })
  put('inverse-tone-mapping', v => { P.sdrBoost = P.boostHdrToo = v !== 'no' }); put('tone-mapping', v => { P.toneMapping = v })
  put('gamut-mapping-mode', v => { P.gamutMode = v }); put('hdr-contrast-recovery', v => num(v) && (P.contrastRecovery = +v, true))
  for (const k of ['saturation', 'contrast', 'brightness', 'gamma']) put(k, v => num(v) && (P[k] = +v, true))
  put('deband', v => { P.deband = v !== 'no' }); put('scale', v => { P.scale = v }); put('dscale', v => { P.dscale = v })
  const vm = (o['glsl-shader-opts'] || '').match(/vibrance=([\d.]+)/); if (vm) { P.vibrance = +vm[1]; done.push('vibrance') }
  put('sub-font-size', v => num(v) && (s.subs.size = +v, true)); put('sub-color', v => /^#[0-9a-f]{6}$/i.test(v) && (s.subs.color = v, true))
  put('sub-pos', v => num(v) && (s.subs.pos = +v, true)); put('sub-font', v => { s.subs.font = v })
  return done
}
module.exports = { Store, DEFAULTS, importMpv }
