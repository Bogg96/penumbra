// The host app saves the finished subtitle; everything else stays in memory.
module.exports = { mkdirSync () {}, writeFileSync (f, t) { host_write(String(f), String(t)) } }
