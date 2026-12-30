const { torrentSearch } = require('./torrent-search')
async function run () {
 for (const [title,id] of [['Game of Thrones','tt0944947'],['MythBusters','tt0383126']]) {
   const meta = (await (await fetch('https://v3-cinemeta.strem.io/meta/series/'+id+'.json')).json()).meta
   const list = meta.videos
   console.log(title,'season ranges', [...new Set(list.map(e=>e.season))].join(','), 'example keys',Object.keys(list[0]).join(','))
   if (title==='Game of Thrones') continue
   console.log('Franklin', JSON.stringify(list.find(e=>/franklin/i.test(e.title||e.name))).slice(0,600))
   try {
    const m=await (await fetch('https://api.tvmaze.com/lookup/shows?imdb='+id)).json()
    const tv=await (await fetch('https://api.tvmaze.com/shows/'+m.id+'/episodes')).json()
    console.log('TV', [...new Set(tv.map(e=>e.season))].join(','),tv.filter(e=>/franklin/i.test(e.name)).map(e=>[e.name,e.season,e.number,e.airdate]))
   }catch(e){console.log(e.message)}
   for (const q of ['MythBusters','MythBusters Franklin','MythBusters S2006E05','MythBusters S04E05']) {
     try { const r=await torrentSearch('Knaben',q,null,true);console.log(q,r.length,r.slice(0,5).map(x=>x.name.slice(0,90))) }catch(e){console.log(e.message)}
   }
 }
}
run()
