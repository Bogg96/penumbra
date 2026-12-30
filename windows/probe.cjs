const { torrentSearch } = require('./torrent-search')
async function run () {
const title='MythBusters',id='tt0383126'
const meta=(await (await fetch('https://v3-cinemeta.strem.io/meta/series/'+id+'.json')).json()).meta
const m=await (await fetch('https://api.tvmaze.com/lookup/shows?imdb='+id)).json()
const tv=await (await fetch('https://api.tvmaze.com/shows/'+m.id+'/episodes')).json()
for(const x of [meta.videos.filter(e=>e.season===2006),tv.filter(e=>e.season===4)]) console.log(x.slice(0,12).map(e=>[e.number,e.name]))
for (const k of ['2006:5','4:5','4:9','3:9']) {
try{const u='https://torrentio.strem.fun/providers=1337x/stream/series/'+id+':'+k+'.json'
const {streams}=await (await fetch(u)).json()
console.log(k,streams.length,streams.slice(0,2).map(s=>s.title.split('👤')[0].slice(0,160)))}catch(e){console.log(e.message)}
}
for(const [s,q] of [['Knaben','MythBusters S04E09'],['Knaben','MythBusters Complete'],['Knaben','MythBusters S04'],['Torrents-CSV','MythBusters'],['Knaben','MythBusters']]){
try{let r=await torrentSearch(s,q,null,true);console.log(s,q,r.length,r.filter(x=>/complete|season|S04|Franklin|2006/i.test(x.name)).slice(0,8).map(x=>x.name.slice(0,100)))}catch(e){console.log(e.message)}
}
}run()