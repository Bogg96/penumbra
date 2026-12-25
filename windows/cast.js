// "Play on TV": finds smart TVs on the home network (DLNA / UPnP) and lets them play a film from this computer.
// The TV does the playing. This side answers its requests for the file and sends play, pause and seek.
const dgram = require('dgram'); const http = require('http'); const os = require('os'); const fs = require('fs'); const path = require('path'); const crypto = require('crypto'); const EventEmitter = require('events')
const AVT = 'urn:schemas-upnp-org:service:AVTransport:1'; const RC = 'urn:schemas-upnp-org:service:RenderingControl:1'
const MIME = { mkv: 'video/x-matroska', mk3d: 'video/x-matroska', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', avi: 'video/x-msvideo', divx: 'video/x-msvideo', ts: 'video/mp2t', m2ts: 'video/vnd.dlna.mpeg-tts', mts: 'video/vnd.dlna.mpeg-tts', mpg: 'video/mpeg', mpeg: 'video/mpeg', vob: 'video/mpeg', webm: 'video/webm', wmv: 'video/x-ms-wmv', flv: 'video/x-flv', '3gp': 'video/3gpp' }
const FLAGS = 'DLNA.ORG_OP=01;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=01700000000000000000000000000000'
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const unesc = s => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
const tag = (x, t) => { const m = x.match(new RegExp(`<(?:[\\w-]+:)?${t}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?${t}>`, 'i')); return m ? unesc(m[1].trim()) : '' }
const clock = t => { t = Math.max(0, Math.floor(t)); return [Math.floor(t / 3600), Math.floor(t / 60) % 60, t % 60].map(n => String(n).padStart(2, '0')).join(':') }
const secs = s => { const m = /^(\d+):(\d\d):(\d\d)/.exec(s || ''); return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : null }
const addresses = () => Object.values(os.networkInterfaces()).flat().filter(a => a.family === 'IPv4' && (!a.internal || process.env.PENUMBRA_CAST_TEST)).map(a => a.address)

async function describe (loc) {
  const r = await fetch(loc, { signal: AbortSignal.timeout(4000) }); const x = await r.text(); const base = tag(x, 'URLBase') || loc
  const svc = t => { for (const m of x.matchAll(/<service>([\s\S]*?)<\/service>/gi)) if (tag(m[1], 'serviceType').startsWith(t.slice(0, -2))) return { type: tag(m[1], 'serviceType'), url: new URL(tag(m[1], 'controlURL'), base).href } }
  const av = svc(AVT); if (!av) return null
  return { id: tag(x, 'UDN') || loc, name: tag(x, 'friendlyName') || new URL(loc).hostname, maker: tag(x, 'manufacturer'), model: tag(x, 'modelName'), host: new URL(loc).hostname, av, rc: svc(RC) }
}
// Calls `found` for every TV that answers. Runs for a few seconds.
function discover (found, ms = 6000) {
  const seen = new Set(); const socks = []
  for (const a of addresses()) {
    const s = dgram.createSocket({ type: 'udp4', reuseAddr: true }); socks.push(s); s.on('error', () => {})
    s.on('message', m => { const loc = (/^location:\s*(\S+)/im.exec(m.toString()) || [])[1]; if (!loc || seen.has(loc) || !/^http:/i.test(loc)) return; seen.add(loc); describe(loc).then(d => { if (d && !seen.has(d.id)) { seen.add(d.id); found(d) } }).catch(() => {}) })
    s.bind(0, a, () => { try { s.setMulticastInterface(a); s.setMulticastTTL(2) } catch {} const ask = () => { for (const st of [AVT, 'urn:schemas-upnp-org:device:MediaRenderer:1']) { const b = Buffer.from(`M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: "ssdp:discover"\r\nMX: 2\r\nST: ${st}\r\n\r\n`); try { s.send(b, 1900, process.env.PENUMBRA_CAST_TEST || '239.255.255.250', () => {}) } catch {} } }; ask(); setTimeout(ask, 900); setTimeout(ask, 2500) })
  }
  return new Promise(ok => setTimeout(() => { for (const s of socks) try { s.close() } catch {} ok() }, ms))
}

class Cast extends EventEmitter {
  constructor (log) { super(); this.log = log || (() => {}); this.token = crypto.randomBytes(8).toString('hex'); this.state = null }
  async soap (svc, action, args = {}) {
    const body = `<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:${action} xmlns:u="${svc.type}"><InstanceID>0</InstanceID>${Object.entries(args).map(([k, v]) => `<${k}>${esc(v)}</${k}>`).join('')}</u:${action}></s:Body></s:Envelope>`
    const r = await fetch(svc.url, { method: 'POST', headers: { 'Content-Type': 'text/xml; charset="utf-8"', SOAPACTION: `"${svc.type}#${action}"` }, body, signal: AbortSignal.timeout(8000) }); const t = await r.text()
    if (!r.ok) { const e = new Error(tag(t, 'errorDescription') || 'HTTP ' + r.status); e.code = tag(t, 'errorCode'); throw e } return t
  }
  // ---------- the file, as the TV asks for it ----------
  async listen () {
    if (this.server) return
    this.server = http.createServer((q, s) => this.serve(q, s).catch(e => { this.log('tv request', e.message); if (!s.headersSent) s.writeHead(500); s.end() })); this.server.keepAliveTimeout = 30000
    for (const p of [8376, 0]) { try { await new Promise((ok, no) => { this.server.once('error', no); this.server.listen(p, '0.0.0.0', () => { this.server.off('error', no); ok() }) }); break } catch (e) { if (!p) throw e } }
    this.port = this.server.address().port
  }
  async serve (q, s) {
    const p = decodeURIComponent(new URL(q.url, 'http://x').pathname).split('/'); const m = this.media
    if (p[1] !== this.token || !m || (m.host && !process.env.PENUMBRA_CAST_TEST && q.socket.remoteAddress.replace('::ffff:', '') !== m.host)) { s.writeHead(404); return s.end() }
    if (p[2].startsWith('sub')) { if (!m.srt) { s.writeHead(404); return s.end() } const b = Buffer.from('\ufeff' + m.srt); s.writeHead(200, { 'Content-Type': 'text/srt; charset=utf-8', 'Content-Length': b.length }); return s.end(q.method === 'HEAD' ? '' : b) }
    m.asked = true
    const H = { 'Content-Type': m.mime, 'Accept-Ranges': 'bytes', 'transferMode.dlna.org': 'Streaming', 'contentFeatures.dlna.org': FLAGS }; if (m.srt && (q.headers['getcaptioninfo.sec'] || /samsung/i.test(m.maker))) H['CaptionInfo.sec'] = this.base + '/sub.srt'
    const r = /^bytes=(\d*)-(\d*)$/.exec(q.headers.range || ''); let a = 0; let b = m.size - 1; if (r) { if (!r[1] && r[2]) a = Math.max(0, m.size - +r[2]); else { a = +r[1]; if (r[2]) b = Math.min(b, +r[2]) } }
    if (a >= m.size) { s.writeHead(416, { 'Content-Range': 'bytes */' + m.size }); return s.end() }
    H['Content-Length'] = b - a + 1; if (r) H['Content-Range'] = `bytes ${a}-${b}/${m.size}`; s.writeHead(r ? 206 : 200, H); if (q.method === 'HEAD') return s.end()
    if (m.url) { const u = http.get(m.url, { headers: { Range: `bytes=${a}-${b}` } }, x => { x.pipe(s); x.on('error', () => s.destroy()) }); u.on('error', () => s.destroy()); s.on('close', () => u.destroy()) } else { const f = fs.createReadStream(m.file, { start: a, end: b, highWaterMark: 1 << 20 }); f.on('error', () => s.destroy()); s.on('close', () => f.destroy()); f.pipe(s) }
  }
  // ---------- playing ----------
  // o: { file or url, size, name, title, srt, at, dur }
  async start (tv, o) {
    await this.stop(true); await this.listen(); const mine = addresses().find(a => a.split('.').slice(0, 3).join('.') === tv.host.split('.').slice(0, 3).join('.')) || await localFor(tv.host)
    const ext = path.extname(o.name).slice(1).toLowerCase(); let mime = MIME[ext] || 'video/mp4'; if (/samsung/i.test(tv.maker) && mime === 'video/x-matroska') mime = 'video/x-mkv'
    this.base = `http://${mine}:${this.port}/${this.token}`; this.media = { ...o, mime, host: tv.host, maker: tv.maker, asked: false }; this.tv = tv; const url = `${this.base}/video.${ext || 'mp4'}`; const sub = this.base + '/sub.srt'
    const didl = `<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/" xmlns:sec="http://www.sec.co.kr/" xmlns:pv="http://www.pv.com/pvns/"><item id="0" parentID="-1" restricted="1"><dc:title>${esc(o.title)}</dc:title><upnp:class>object.item.videoItem.movie</upnp:class><res protocolInfo="http-get:*:${mime}:${FLAGS}" size="${o.size}"${o.dur ? ` duration="${clock(o.dur)}.000"` : ''}${o.srt ? ` pv:subtitleFileUri="${sub}" pv:subtitleFileType="SRT"` : ''}>${esc(url)}</res>${o.srt ? `<res protocolInfo="http-get:*:text/srt:*">${sub}</res><sec:CaptionInfo sec:type="srt">${sub}</sec:CaptionInfo><sec:CaptionInfoEx sec:type="srt">${sub}</sec:CaptionInfoEx>` : ''}</item></DIDL-Lite>`
    this.set({ status: 'starting', tv: tv.name, title: o.title, pos: o.at || 0, dur: o.dur || 0, volume: null, error: null })
    try {
      await this.soap(tv.av, 'Stop').catch(() => {}); await this.soap(tv.av, 'SetAVTransportURI', { CurrentURI: url, CurrentURIMetaData: didl }); await this.soap(tv.av, 'Play', { Speed: 1 })
      if (tv.rc) this.soap(tv.rc, 'GetVolume', { Channel: 'Master' }).then(t => { const v = parseInt(tag(t, 'CurrentVolume'), 10); if (v >= 0) this.set({ volume: v }) }).catch(() => {})
    } catch (e) { this.log('tv start', e.code || '', e.message); this.fail(/^(716|714)$/.test(e.code) ? 'The TV says it cannot play this kind of file.' : 'The TV did not accept the film. Turn it on, and allow Penumbra if the TV asks.'); return }
    this.begun = Date.now(); this.played = false; this.want = o.at > 20 ? o.at : 0; clearInterval(this.timer); this.timer = setInterval(() => this.poll().catch(() => {}), 1000)
  }
  set (s) { this.state = this.state || s.status ? { ...this.state, ...s } : null; this.emit('state', this.state) }
  fail (error) { clearInterval(this.timer); this.set({ status: 'error', error }) }
  async poll () {
    if (this.busy || !this.tv) return; this.busy = true; const tv = this.tv
    try {
      const st = tag(await this.soap(tv.av, 'GetTransportInfo'), 'CurrentTransportState'); const p = await this.soap(tv.av, 'GetPositionInfo'); if (this.tv !== tv || !this.state) return; this.lost = 0
      const pos = secs(tag(p, 'RelTime')); const dur = secs(tag(p, 'TrackDuration')); const ch = { dur: dur || this.state.dur }
      if (st === 'PLAYING') {
        if (this.want && (pos != null)) { const t = this.want; this.want = 0; this.hold = Date.now() + 4000; await this.seek(t) }
        this.played = true; ch.status = 'playing'
      } else if (st === 'PAUSED_PLAYBACK') ch.status = 'paused'
      else if (/STOPPED|NO_MEDIA/.test(st) && this.played) { const end = ch.dur && this.state.pos > ch.dur - Math.max(45, ch.dur * 0.02); this.close(end ? 'end' : 'stopped'); return }
      if (!this.played && Date.now() - this.begun > 20000) return this.fail(this.media.asked ? 'The TV opened the film but could not play it. It may not know this video or sound format.' : 'The TV cannot reach this computer. If Windows asked about the network, allow Penumbra on private networks. Both must be on the same home network.')
      if (pos != null && Date.now() > (this.hold || 0)) ch.pos = pos; if (Date.now() < (this.calm || 0)) delete ch.status; this.set(ch)
    } catch (e) { if (++this.lost > 8) this.close('lost') } finally { this.busy = false }
  }
  async pause (on) { if (!this.tv) return; this.calm = Date.now() + 2000; await this.soap(this.tv.av, on ? 'Pause' : 'Play', on ? {} : { Speed: 1 }); this.set({ status: on ? 'paused' : 'playing' }) }
  async seek (t) { if (!this.tv) return; this.hold = Date.now() + 2500; this.set({ pos: t }); await this.soap(this.tv.av, 'Seek', { Unit: 'REL_TIME', Target: clock(t) }).catch(e => this.log('tv seek', e.message)) }
  async volume (v) { if (!this.tv?.rc) return; v = Math.max(0, Math.min(100, Math.round(v))); this.set({ volume: v }); await this.soap(this.tv.rc, 'SetVolume', { Channel: 'Master', DesiredVolume: v }) }
  close (why) { clearInterval(this.timer); const s = this.state; this.tv = null; this.media = null; this.state = null; this.lost = 0; this.emit('state', null); if (s) this.emit('done', why, s) }
  async stop (quiet) { clearInterval(this.timer); const tv = this.tv; if (tv) await this.soap(tv.av, 'Stop').catch(() => {}); if (this.state && !quiet) this.close('stopped'); else { this.tv = null; this.media = null } }
}
const localFor = host => new Promise((ok, no) => { const s = dgram.createSocket('udp4'); s.on('error', no); s.connect(1900, host, () => { const a = s.address().address; s.close(); ok(a) }) })
module.exports = { Cast, discover, clock, secs }
