const endpoints = [
  'https://api.knaben.org/v2/search?q=Gran%20Torino%202009&o=seeders&t=1337x&s=50',
  'https://api.knaben.org/v2/search?q=Big%20Buck%20Bunny&o=seeders&s=50',
  'https://movies-api.accel.li/api/v2/list_movies.json?query_term=Night%20of%20the%20Living%20Dead',
  'https://torrents-csv.com/service/search?size=50&q=Big%20Buck%20Bunny'
]
async function check(url,index) {
  try {
    const r=await fetch(url,{signal:AbortSignal.timeout(16000),redirect:'manual'})
    console.log(index,r.status,r.headers.get('content-type'))
    if(!r.ok)return
    const o=await r.json()
    const rows = o.hits || o.torrents || o.data?.movies || o.response?.docs || o
    const a=rows[0]||{}
    console.log(index, Object.keys(o).slice(0,8),rows.length,Object.keys(a).join(','),a.category_id,a.category,a.tracker,a.seeders,a.torrents?.length, typeof a.hash, a.hash?.length, a.infohash?.length, a.bytes, a.peers, a.title?.toLowerCase().includes("torino"))
    if(o.hits)console.log(index, new Set(rows.map(r=>r.tracker)), new Set(rows.map(r=>r.category_id?.join?.(','))))
  } catch(e) {console.log(index,e.name,e.message.slice(0,100))}
}
Promise.all(endpoints.map(check))