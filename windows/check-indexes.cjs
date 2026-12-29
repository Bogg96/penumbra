const endpoints = [
  'https://api.knaben.org/v2/search?q=Gran%20Torino&o=seeders&s=100&dead',
  'https://api.knaben.org/v2/search?q=Night%20of%20the%20Living%20Dead&o=seeders&t=1337x&s=50&dead',
  'https://torrentio.strem.fun/providers=1337x/stream/movie/tt1205489.json',
  'https://torrents-csv.com/service/search?size=50&q=Big%20Buck%20Bunny',
  'https://v3-cinemeta.strem.io/catalog/movie/top/search=Gran%20Torino.json'
]
async function check(url,index) {
  try {
    const r=await fetch(url,{signal:AbortSignal.timeout(18000),redirect:'manual'})
    console.log(index,r.status,r.headers.get('content-type'))
    if(!r.ok)return
    const o=await r.json()
    const rows = o.hits || o.torrents || o.streams || o.metas
    const a=rows[0]||{}
    console.log(index,rows.length,Object.keys(a).join(','),a.categoryId,a.trackerId,a.infoHash?.length, a.seeders, a.title?.toLowerCase().includes("torino"))
    if(o.hits)console.log(index, new Set(rows.map(r=>r.tracker)), new Set(rows.map(r=>r.trackerId)))
    if(o.streams)console.log(index,rows.filter(r=>r.title?.includes("1337x")).length,a.title?.split('\n').at(-1).slice(-70))
    if(o.torrents)console.log(index,a.name)
    if(o.metas)console.log(index,a.id,a.releaseInfo)
  } catch(e) {console.log(index,e.name,e.message.slice(0,100))}
}
Promise.all(endpoints.map(check))