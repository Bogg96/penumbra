// Windows Electron integration check. Stop at torrentAdd. Never open a peer connection.
const { app, BrowserWindow, ipcMain } = require('electron')
const { torrentSearch } = require('./torrent-search')
const assert = require('node:assert/strict')
const path = require('node:path')
const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
const timeout = setTimeout(() => { console.error('Test timed out'); app.exit(1) }, 100000)
async function check () {
  const ui = new BrowserWindow({ show: false, webPreferences: { preload: path.join(__dirname, 'preload.cjs'), backgroundThrottling: false } })
  let added, selected, matches
  ipcMain.handle('api', async (_, ch, ...args) => {
    if (ch === 'torrentSearch') {
      try {
        matches = await torrentSearch(...args)
        console.log('Search:', args[0], matches.length, 'rows via', matches[0]?.via)
        return { ok: matches }
      } catch (e) { console.error(e.message); return { err: e.message } }
    }
    if (ch === 'torrentAdd') added = args[0]
    return new Promise(() => {})
  })
  await ui.loadFile(path.join(__dirname, 'ui', 'index.html'))
  const js = code => ui.webContents.executeJavaScript(code)
  await js(`document.querySelector('#home').innerHTML = '<div id="bar"></div><div id="body"></div>'
    view.kind = 'torrents'; renderView(); document.querySelector('#bar .main').click()
    document.querySelector('[aria-label="Search mode"]').value = '1337x'
    document.querySelector('.releaseQuery input').value = 'Gran Torino 2009'
    document.querySelector('.releaseQuery button').click()`)
  for (let i=0; i<500; i++) {
    await delay(120)
    if (!await js("document.querySelector('#modal [role=status]').textContent.includes('Searching')")) break
  }
  console.log(await js("document.querySelector('#modal [role=status]').textContent"))
  assert(matches?.length > 0)
  assert(matches.every(r => r.source === '1337x' && /^[a-f0-9]{40}$/.test(r.hash)))
  assert(matches.some(r => r.seeds > 0 && r.size > 0 && /gran[. _-]+torino/i.test(r.name)))
  selected = await js("document.querySelector('.releases button').dataset.release")
  await js("document.querySelector('.releases button').click()")
  await delay(250)
  const u = new URL(added)
  assert(u.protocol === 'magnet:' && u.searchParams.get('xt') === 'urn:btih:' + selected)
  assert(matches.some(r => r.hash === selected && r.name === u.searchParams.get('dn')))
  console.log('PASS: selected 1337x result reached torrentAdd with matching magnet')
  const tests = [['YTS', 'Night of the Living Dead 1968'], ['Knaben', 'Big Buck Bunny'], ['Torrents-CSV', 'Big Buck Bunny']]
  const checks = await Promise.allSettled(tests.map(async ([source, query]) => {
    const rows = await torrentSearch(source, query)
    console.log(source, rows.length, 'results')
    assert(rows.some(r => r.source === source && r.size > 0 && /^[a-f0-9]{40}$/.test(r.hash)))
  }))
  for (const result of checks) if (result.status === 'rejected') throw result.reason
  clearTimeout(timeout)
}
app.whenReady().then(check).then(() => app.exit(0), e => { console.error(e); app.exit(1) })
