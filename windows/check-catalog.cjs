const { torrentSearch, numberedGuide } = require('./torrent-search')
const E = require('./ui/episodes')
const assert = require('node:assert/strict')
require.cache[require.resolve('./subs')] = { loaded: true, exports: {} }
const { full } = require('./discover')
async function check () {
  const got = await full({kind:'series',id:'tt0944947'})
  assert.deepEqual([...new Set(got.guide.map(x=>x.season))], [1,2,3,4,5,6,7,8])
  console.log('PASS Game of Thrones seasons 1-8,',got.guide.length,'episodes')
  const myth = await full({kind:'series',id:'tt0383126'})
  const guide = [...myth.guide,...await numberedGuide(myth.id)]
  const selected = E.selection(guide,2006,5)
  assert.equal(selected.alias?.season,4)
  assert.equal(selected.alias?.episode,9)
  console.log('PASS live guide cross-reference', selected.title, E.code(selected.season,selected.episode), E.code(selected.alias.season,selected.alias.episode))
  for(const [item,pick] of [[myth,selected],[got,E.selection(got.guide,8,6)],[got,E.selection(got.guide,0,0)]]) {
    const found = new Set()
    for (const q of E.queries('Knaben',item.title,pick)) {
      const rows = await torrentSearch('Knaben',q,item.id,true)
      for (const row of rows) if(E.match(row.name,pick)) found.add(row.hash)
    }
    console.log(item.title, E.code(pick.season,pick.episode),found.size,'unique episode or pack matches')
    assert.ok(found.size)
  }
}
check().catch(e=>{ console.error(e);process.exit(1) })
