const { app, BrowserWindow, ipcMain } = require('electron')
const assert = require('node:assert/strict')
const path = require('node:path')
const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
setTimeout(() => { console.error('Test timed out'); app.exit(1) }, 80000)
async function check () {
  const ui = new BrowserWindow({ show: false, webPreferences: { preload: path.join(__dirname, 'preload.cjs'), backgroundThrottling: false } })
  let pack = true, played, calls = []
  let logged = false, privateCalls = 0, opened, layout
  ipcMain.handle('api', (_, ch, ...args) => {
    if (ch === 'fileListConnected') return { ok: logged }
    if (ch === 'connectFileList') { logged = args[1] === 'fixture'; return logged ? { ok: true } : { err: 'Login failed' } }
    if (ch === 'fileListSearch') { privateCalls++; return { ok: [{ name: 'Pack', fileListId: '51', source: 'FileList', seeds: 20 }] } }
    if (ch === 'external') { opened = args[0]; return { ok:true } }
    if (ch === 'disconnectFileList') { logged = false; return { ok:true } }
    if (ch === 'numberedGuide') return { ok: [{ season: 4, episode: 9, title: "Franklin's Kite" }] }
    if (ch === 'discoverFull' && args[0].title === 'MythBusters') return { ok: { guide: [{ season: 2006, episode: 5, title: "Franklin's Kite" }] } }
    if (ch === 'discoverFull' && args[0].title === 'Game of Thrones') return { ok: { guide: Array.from({length:8},(_,i) => ({season:i+1, episode: 6, title:'Story'})) } }
    if (ch === 'discoverFull') return { ok: { guide: [1, 2, 3, 4, 5].map(episode => ({ season: 2, episode, title: 'Journey ' + episode })) } }
    if (ch === 'torrentSearch') {
      calls.push(args)
      const [source, q] = args
      const names = { 'MythBusters S04': ['MythBusters S04 Complete'], 'Game of Thrones S08E06': ['Game of Thrones S08E06'], 'Game of Thrones Complete': ['Game of Thrones S01-S08'], 'Earth S02E03': ['Earth S02E03', 'Earth S01E03'], 'Earth S02': pack ? ['Earth Season 2 Complete'] : [],
        Earth: ['Earth S01-S04', 'Earth S03E02'], 'Earth S02E01': ['Earth S02E01'], 'Earth S02E02': ['Earth S02E02'],
        'Star 03': ['[Group] Star - 03 [1080p]'], Star: ['Star [01-12] Batch', 'Star - 05'] }
      return { ok: (names[q] || []).map((name, i) => ({ name, hash: Buffer.from(name).toString('hex').padEnd(40, '1').slice(0,40), source, seeds: 20, peers: 1, size: 9000 })) }
    }
    if (ch === 'torrentAdd') layout = args[1]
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
  await js("searchTorrents({kind:'film',title:'Film',year:2009,id:'tt1234567'})")
  await wait("$('#modal [role=status]').innerText.includes('No results')")
  assert.ok(calls.some(([s,q]) => s === 'YTS' && q === 'Film 2009'))
  calls = []
  const open = "searchTorrents({kind:'series',genres:['Documentary'],title:'Earth',id:'tt1234567'})"
  const search = "$('.releaseQuery button').click()"
  await js(open)
  await wait("$('.episodeFields select').innerText.includes('Season 2')")
  await js("choose('Season','2')")
  await wait("$('.episodeFields label:last-of-type select').innerText.includes('Journey 3')")
  await js("choose('Episode','3');" + search)
  await wait("document.querySelectorAll('.releases .opt').length===3 && !$('#modal [role=status]').innerText.includes('Searching')")
  assert.equal(await js("$('.releases b').innerText"), 'Earth S02E03')
  assert.ok(calls.some(([s,q,id]) => s === '1337x' && q === 'Earth S02E03' && id === 'tt1234567'))
  assert.ok(!calls.some(([s]) => s === 'YTS'))
  await js("$('.releases .opt:last-child').click()")
  await wait("$('#modal').hidden")
  assert.equal(played[1], 1)
  assert.deepEqual([layout.title,layout.series,layout.season,layout.episode],['Earth',true,2,3])
  console.log('PASS selected show, season and episode reach the torrent worker request')
  console.log('PASS episode guide, exact episode, season and series packs, deduplication and correct playback index')
  await js(open)
  await wait("$('.episodeFields select').innerText.includes('Season 2')")
  await js("choose('Season','2')")
  await wait("$('.episodeFields label:last-of-type select').innerText.includes('Journey 3')")
  await js(search)
  await wait("$('.releases b')?.innerText==='Earth Season 2 Complete'")
  await js("$('.releases .opt').click()")
  await wait("$('#modal').innerText.includes('Show all videos')")
  assert.equal(await js("document.querySelectorAll('.releases .opt').length"), 2)
  pack = false; calls = []
  await js(open)
  await wait("$('.episodeFields select').innerText.includes('Season 2')")
  await js("choose('Season','2')")
  await wait("$('.episodeFields label:last-of-type select').innerText.includes('Journey 3')")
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
  await js("searchTorrents(); choose('Torrent title','Earth'); choose('Season','other'); choose('Season number','2'); choose('Episode','other'); choose('Episode number','3');" + search)
  await wait("$('.releases b')?.innerText==='Earth S02E03'")
  console.log('PASS anime, batch and manual episode selection')
  await js("searchTorrents({kind:'series',title:'Game of Thrones',id:'tt0944947'})")
  await wait("$('.episodeFields select').innerText.includes('Season 8')")
  assert.equal(await js("$('.episodeFields select').options.length"), 10)
  assert.equal(await js("$('.episodeRow input[type=checkbox]')===null"),true)
  await js(search)
  await wait("$('.releases b')?.innerText==='Game of Thrones S01-S08'")
  await js("choose('Season','8');choose('Episode','6');"+search)
  await wait("$('.releases b')?.innerText==='Game of Thrones S08E06'")
  await js("searchTorrents({kind:'series',title:'MythBusters',id:'tt0383126'})")
  await wait("$('.episodeFields select').innerText.includes('Season 4')")
  await js("choose('Season','2006');choose('Episode','5');"+search)
  await wait("$('.releases b')?.innerText==='MythBusters S04 Complete'")
  assert.ok(calls.some(([s,q]) => q==='MythBusters S2006E05'))
  assert.ok(calls.some(([s,q]) => q==='MythBusters S04E09'))
  console.log('PASS all eight seasons, Entire show, year and alternate episode queries')
  calls = []
  await js("searchTorrents(); choose('Search mode','FileList (beta)');choose('Torrent title','Pack')")
  await wait("!!$('.fileListAccount input')")
  await js(search)
  assert.equal(privateCalls,0)
  await js("choose('FileList username','test');choose('FileList API passkey','invalid');$('.fileListAccount button').click()")
  await wait("$('#modal [role=status]').innerText.includes('Login failed')")
  assert.equal(privateCalls,0)
  await js("choose('FileList API passkey','fixture');$('.fileListAccount button').click()")
  await wait("$('.releases b')?.innerText==='Pack'")
  await js("$('.releases button').click()")
  await delay(150)
  assert.equal(opened,'https://filelist.io/details.php?id=51')
  assert.equal(privateCalls,1)
  await js("$('.fileListAccount button').click()")
  await wait("!!$('.fileListAccount input') && !$('.releases button')")
  assert.equal(logged,false)
  assert.equal(calls.length,0)
  console.log('PASS simulated FileList sign in, denial, private-only search, details and sign out')
}
app.whenReady().then(check).then(() => app.exit(0), e => { console.error(e); app.exit(1) })
