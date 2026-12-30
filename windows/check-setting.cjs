const { app, BrowserWindow, ipcMain } = require('electron')
const { Store } = require('./settings')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
async function check () {
  const ui = new BrowserWindow({ show: false, webPreferences: { preload: path.join(__dirname, 'preload.cjs'), backgroundThrottling: false } })
  const tmp = fs.mkdtempSync(path.join(app.getPath('temp'), 'penumbra-settings-'))
  const store = new Store(tmp)
  ipcMain.handle('api', (_, ch, ...args) => {
    if (ch === 'set') { store.set(...args); return { ok: true } }
    return new Promise(() => {})
  })
  await ui.loadFile(path.join(__dirname, 'ui', 'index.html'))
  const js = code => ui.webContents.executeJavaScript(code)
  await js('S=' + JSON.stringify(store.s) + '; openSettings("torrent")')
  const field = 'document.querySelector("#torrent-max-gb")'
  assert.equal(await js(field + '.value'), '')
  for (const [value, expected] of [['100', 100], ['20', 20], ['-1', 20], ['', 0]]) {
    await js('(()=>{ const input = '+field+'; input.value="'+value+'"; input.dispatchEvent(new Event("change")) })()')
    await new Promise(resolve => setTimeout(resolve, 200))
    store.flush()
    assert.equal(new Store(tmp).s.torrent.maxGB, expected)
    await js('openSettings("torrent")')
    assert.equal(await js(field + '.value'), String(expected || ''))
  }
  console.log('PASS Windows settings UI, validation, persistence, no limit')
  fs.rmSync(tmp, { recursive: true, force: true })
}
app.whenReady().then(check).then(() => app.exit(0), e => { console.error(e); app.exit(1) })
