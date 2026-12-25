// Writes latest.json, the small file both programs read to see whether there is a new version.
//   node tools/manifest.js <folder with the finished files>
const fs = require('fs'); const path = require('path'); const crypto = require('crypto'); const root = path.join(__dirname, '..'); const dir = process.argv[2]
const version = fs.readFileSync(path.join(root, 'VERSION'), 'utf8').trim(); const log = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8')
const part = log.split(/^## /m).find(x => x.startsWith(version)); if (!part) { console.error('CHANGELOG.md has nothing about ' + version); process.exit(1) }
const notes = part.split('\n').filter(l => /^- /.test(l)).map(l => l.slice(2).trim()); const o = { version, notes }
for (const [k, f] of [['windows', 'Penumbra-Setup.exe'], ['android', 'Penumbra-TV.apk']]) { const p = path.join(dir, f); if (fs.existsSync(p)) o[k] = { url: `https://github.com/Bogg96/penumbra/releases/download/v${version}/${f}`, size: fs.statSync(p).size, sha256: crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex') } }
fs.writeFileSync(path.join(dir, 'latest.json'), JSON.stringify(o, null, 1)); fs.writeFileSync(path.join(dir, 'notes.md'), notes.map(n => '- ' + n).join('\n') + '\n\n**Windows 10 or 11:** download `Penumbra-Setup.exe`.\n' + (o.android ? '**Android TV, Google TV or Fire TV:** download `Penumbra-TV.apk`. Samsung and LG TVs do not run Android apps; use "Play on TV" in the Windows version for those.\n' : '')); console.log(JSON.stringify(o, null, 1))
