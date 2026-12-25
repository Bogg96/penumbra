const basename = p => String(p).replace(/[\\/]+$/, '').split(/[\\/]/).pop() || ''
module.exports = { basename, extname: p => { const b = basename(p); const i = b.lastIndexOf('.'); return i > 0 ? b.slice(i) : '' }, dirname: p => String(p).replace(/[\\/][^\\/]*$/, '') }
