// What the shared code expects from a browser, provided by the app (host_* functions).
const b64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const unb64 = s => { const n = s.length; const pad = s.endsWith('==') ? 2 : s.endsWith('=') ? 1 : 0; const o = new Uint8Array(n / 4 * 3 - pad); let j = 0; for (let i = 0; i < n; i += 4) { const v = b64.indexOf(s[i]) << 18 | b64.indexOf(s[i + 1]) << 12 | (b64.indexOf(s[i + 2]) & 63) << 6 | (b64.indexOf(s[i + 3]) & 63); o[j++] = v >> 16; if (j < o.length) o[j++] = v >> 8 & 255; if (j < o.length) o[j++] = v & 255 } return o }
const enb64 = a => { let s = ''; for (let i = 0; i < a.length; i += 3) { const v = a[i] << 16 | (a[i + 1] || 0) << 8 | (a[i + 2] || 0); s += b64[v >> 18] + b64[v >> 12 & 63] + (i + 1 < a.length ? b64[v >> 6 & 63] : '=') + (i + 2 < a.length ? b64[v & 63] : '=') } return s }
class Bytes extends Uint8Array { toString (e) { if (e === 'latin1') return Array.from(this, c => String.fromCharCode(c)).join(''); return host_text(enb64(this), 'utf-8', false) } }
export const Buffer = { from (x) { const u = x instanceof Uint8Array ? x : new Uint8Array(x); const b = new Bytes(u.length); b.set(u); return b } }
export class TextDecoder { constructor (e = 'utf-8', o = {}) { this.e = e; this.f = !!o.fatal } decode (b) { const r = host_text(enb64(b || new Uint8Array(0)), this.e, this.f); if (r == null) throw new TypeError('not valid text'); return r } }
export const AbortSignal = { timeout: ms => ({ ms }) }
export class URL { constructor (u) { this.u = u; this.q = []; this.searchParams = { set: (k, v) => this.q.push(encodeURIComponent(k) + '=' + encodeURIComponent(v)) } } toString () { return this.u + (this.q.length ? '?' + this.q.join('&') : '') } }
export async function fetch (u, o = {}) {
  const r = JSON.parse(await host_fetch(String(u), JSON.stringify(o.headers || {}), (o.signal && o.signal.ms) || 15000, o.body || '')); if (r.error) throw new Error(r.error)
  return { ok: r.status >= 200 && r.status < 300, status: r.status, text: async () => host_text(r.body, 'utf-8', false), json: async () => JSON.parse(host_text(r.body, 'utf-8', false)), arrayBuffer: async () => unb64(r.body).buffer }
}
export const Intl = { Collator: class { compare (a, b) { return a < b ? -1 : a > b ? 1 : 0 } } }
export const setTimeout = (f, ms) => { host_wait(ms || 0).then(() => f()) }
