const { app, BrowserWindow, ipcMain } = require('electron')
const assert = require('node:assert/strict')
const path = require('node:path')
const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
setTimeout(() => { console.error('Test timed out'); app.exit(1) }, 80000)
async function check () {
  const ui = new BrowserWindow({ show: false, webPreferences: { preload: path.join(__dirname, 'preload.cjs'), backgroundThrottling: false } })
  let pack = true, played, calls = []
  ipcMain.handle('api', (_, ch, ...args) => {
    if (ch === 'discoverFull') return { ok: { guide: [1, 2, 3, 4, 5].map(episode => ({ season: 2, episode, title: 'Journey ' + episode })) } }
    if (ch === 'torrentSearch') {
      calls.push(args)
      const [source, q] = args
      const names = { 'Earth S02E03': ['Earth S02E03', 'Earth S01E03'], 'Earth S02': pack ? ['Earth Season 2 Complete'] : [],
        Earth: ['Earth S01-S04', 'Earth S03E02'], 'Earth S02E01': ['Earth S02E01'], 'Earth S02E02': ['Earth S02E02'],
        'Star 03': ['[Group] Star - 03 [1080p]'], Star: ['Star [01-12] Batch', 'Star - 05'] }
      return { ok: (names[q] || []).map((name, i) => ({ name, hash: Buffer.from(name).toString('hex').padEnd(40, '1').slice(0,40), source, seeds: 20, peers: 1, size: 9000 })) }
    }
    if (ch === 'torrentAdd') return { ok: { hash: 'test', name: 'Earth', files: ['S01/03.mkv', 'Season 2/03.mkv', 'S02E04.mp4'].map((path, i) => ({ path, i, video: true, length: 12345 })) } }
    if (ch === 'torrentPlay') { played = args; return { ok: true } }
    return new Promise(() => {})
  })
  await ui.loadFile(path.join(__dirname, 'ui', 'index.html'))
  const js = code => ui.webContents.executeJavaScript(code).catch(e => { console.error(code); throw e })
  async function wait (expr) {
    for (let i=0; i<80; i++) { if (await js(expr)) return; await delay(50) }
    throw Error(expr + ' failed, got ' + await js('$("#modal").innerText'))
  }
  await js("window.choose = (label,value) => {const e=document.querySelector('[aria-label=\"'+label+'\"]'); e.value=value; e.dispatchEvent(new Event('input')); e.dispatchEvent(new Event('change'))}; true")
  const open = "searchTorrents({kind:'series',genres:['Documentary'],title:'Earth',id:'tt1234567'});choose('Season','2')"
  const search = "$('.releaseQuery button').click()"
  await js(open)
  await wait("$('.episodeFields select').innerText.includes('Journey 3')")
  await js("choose('Episode','3');" + search)
  await wait("document.querySelectorAll('.releases .opt').length===3 && !$('#modal [role=status]').innerText.includes('Searching')")
  assert.equal(await js("$('.releases b').innerText"), 'Earth S02E03')
  assert.ok(calls.some(([s,q,id]) => s === '1337x' && q === 'Earth S02E03' && id === 'tt1234567'))
  assert.ok(!calls.some(([s]) => s === 'YTS'))
  await js("$('.releases .opt:last-child').click()")
  await wait("$('#modal').hidden")
  assert.equal(played[1], 1)
  console.log('PASS episode guide, exact episode, season and series packs, deduplication and correct playback index')
  await js(open)
  await wait("$('.episodeFields select').innerText.includes('Journey 3')")
  await js(search)
  await wait("$('.releases b')?.innerText==='Earth Season 2 Complete'")
  await js("$('.releases .opt').click()")
  await wait("$('#modal').innerText.includes('Show all videos')")
  assert.equal(await js("document.querySelectorAll('.releases .opt').length"), 2)
  pack = false; calls = []
  await js(open)
  await wait("$('.episodeFields select').innerText.includes('Journey 3')")
  await js(search)
  await wait("$('.releases').innerText.includes('Earth S02E03')")
  assert.equal(await js("$('.releases b').innerText"), 'Earth S01-S04')
  assert.ok(calls.some(([s,q]) => s === 'Knaben' && q === 'Earth S02E02'))
  await js("$('.foot .btn').click()")
  await wait("!$('#modal [role=status]').innerText.includes('Searching')")
  assert.ok(calls.some(([s,q]) => s === 'Knaben' && q === 'Earth S02E05'))
  console.log('PASS season selection and file filtering, series fallback and individual episode pages')
  await js("searchTorrents({kind:'anime',format:'TV',title:'Star',episodes:12}); choose('Episode','3');" + search)
  await wait("document.querySelectorAll('.releases .opt').length===2")
  assert.equal(await js("$('.links select').value"), 'Anime')
  await js("searchTorrents(); choose('Torrent title','Earth'); $('.episodeRow input').click(); choose('Season','2'); choose('Episode','other'); choose('Episode number','3');" + search)
  await wait("$('.releases b')?.innerText==='Earth S02E03'")
  console.log('PASS anime, batch and manual episode selection')
}
app.whenReady().then(check).then(() => app.exit(0), e => { console.error(e); app.exit(1) })
