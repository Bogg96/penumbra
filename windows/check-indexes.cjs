// Validate public metadata formats on Windows. Do not fetch any video.
const q = 'Big%20Buck%20Bunny'
const endpoints = [
  'https://1337x.st/search/' + q + '/1/',
  'https://torrents-csv.com/service/search?size=50&q=' + q,
  'https://therarbg.to/get-posts/order:-se:keywords:' + q + ':paginate_by:50:format:json/',
  'https://movies-api.accel.li/api/v2/list_movies.json?query_term=' + q,
  'https://archive.org/advancedsearch.php?q=' + encodeURIComponent('title:"Big Buck Bunny" AND format:"Archive BitTorrent" AND mediatype:movies') + '&fl[]=identifier&fl[]=title&rows=10&output=json'
]
async function check(url) {
  const name = new URL(url).hostname
  try {
    const r = await fetch(url,{signal:AbortSignal.timeout(18000),redirect:'manual'})
    const s = await r.text()
    console.log(name,r.status,r.headers.get('content-type'),s.length,s.match(/<title>(.*?)<\/title>/i)?.[1]?.slice(0,90), 'detail links:',s.split('/torrent/').length-1)
    if (!r.ok) return
    if(name==='1337x.st') {
      console.log('Search structure:',s.match(/<tr[^>]*>[^]*?<\/tr>/gi)?.find(t=>t.includes('/torrent/'))?.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').slice(0,180))
    } else {
      const o=JSON.parse(s)
      const rows = o.torrents || o.results || o.data?.movies || o.response?.docs || o
      console.log(name,rows.length,Object.keys(rows[0]||{}).join(','),rows[0]?.c,rows[0]?.s,rows[0]?.torrents?.length)
    }
  } catch(e) {console.log(name,e.name,e.cause?.code)}
}
Promise.all(endpoints.map(check))
