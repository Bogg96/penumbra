package app.penumbra.tv

import android.util.Log
import org.libtorrent4j.Priority
import org.libtorrent4j.SessionManager
import org.libtorrent4j.SessionParams
import org.libtorrent4j.SettingsPack
import org.libtorrent4j.Sha1Hash
import org.libtorrent4j.TorrentFlags
import org.libtorrent4j.TorrentHandle
import org.libtorrent4j.TorrentInfo
import java.io.File
import java.io.OutputStream
import java.io.RandomAccessFile
import java.net.InetAddress

class TorrentFile(val index: Int, val name: String, val path: String, val size: Long, val offset: Long)
/** A torrent whose file list is known. */
class Opened(var handle: TorrentHandle, val hash: String, val name: String, val files: List<TorrentFile>, val source: String, val pieceLength: Int, val pieces: Int, val total: Long, var dir: File)
class TorrentState(val speed: Int, val peers: Int)

/** Films go to the TV's own storage. `usb` lists drives to use when a film does not fit there. */
class Torrents(private val dir: File, private val usb: () -> List<File>) {
  private var sm: SessionManager? = null; private var server: Http? = null; private var cur: Opened? = null; private var file: TorrentFile? = null; @Volatile private var generation = 0

  private fun session(): SessionManager = sm ?: SessionManager().also {
    val s = SettingsPack(); s.uploadRateLimit(Settings.i("upload") * 1024); s.connectionsLimit(120); s.activeDhtLimit(60)
    it.start(SessionParams(s)); it.startDht(); sm = it
  }

  /** Blocks until the file list arrives. `src` is a magnet link or a .torrent file. */
  @Synchronized fun open(src: String, stop: () -> Boolean): Opened {
    cur?.let { if (it.source == src && it.handle.isValid) return it }; close(); val s = session(); dir.mkdirs()
    val hash: Sha1Hash
    if (src.startsWith("magnet:", true)) {
      val hex = Regex("urn:btih:([0-9a-fA-F]{40}|[A-Za-z2-7]{32})").find(src)?.groupValues?.get(1) ?: throw Exception("This magnet link has no torrent in it")
      hash = Sha1Hash.parseHex(if (hex.length == 40) hex.lowercase() else base32(hex)); s.download(src, dir, TorrentFlags.SEQUENTIAL_DOWNLOAD)
    } else { val ti = TorrentInfo(File(src)); hash = ti.infoHash(); s.download(ti, dir, null, null, null, TorrentFlags.SEQUENTIAL_DOWNLOAD) }
    val until = System.currentTimeMillis() + 90000; var h: TorrentHandle? = null
    while (true) { h = h ?: s.find(hash); if (h != null && h.isValid && h.torrentFile() != null) break; if (stop()) { h?.let { s.remove(it) }; throw Exception("Cancelled") }; if (System.currentTimeMillis() > until) { h?.let { s.remove(it) }; throw Exception("Nobody is sharing this torrent right now") }; Thread.sleep(200) }
    val ti = h!!.torrentFile(); val fs = ti.files(); val all = (0 until fs.numFiles()).map { TorrentFile(it, fs.fileName(it), fs.filePath(it), fs.fileSize(it), fs.fileOffset(it)) }
    h.prioritizeFiles(Array(all.size) { Priority.IGNORE }); h.unsetFlags(TorrentFlags.AUTO_MANAGED); h.resume()
    val vids = all.filter { Files.isVideo(it.name) && !(it.name.contains("sample", true) && it.size < 300_000_000) }.sortedWith(compareBy(Files.natural) { it.path })
    if (vids.isEmpty()) { s.remove(h); throw Exception("There is no video in this torrent") }
    return Opened(h, hash.toHex(), ti.name(), vids, src, ti.pieceLength(), ti.numPieces(), fs.totalSize(), dir).also { cur = it }
  }
  private fun base32(s: String): String { var bits = 0L; var n = 0; val o = StringBuilder(); for (c in s.uppercase()) { bits = (bits shl 5) or (if (c in 'A'..'Z') c - 'A' else c - '2' + 26).toLong(); n += 5; while (n >= 4) { o.append(Character.forDigit(((bits shr (n - 4)) and 15).toInt(), 16)); n -= 4 }; bits = bits and 15 }; return o.toString() }

  /** Downloads this file first and returns the address the player reads it from. */
  fun stream(o: Opened, f: TorrentFile): String {
    val have = File(o.dir, f.path).let { if (it.exists()) f.size else 0L }
    if (have == 0L && o.dir.usableSpace < f.size + (200L shl 20)) {
      val other = usb().onEach { it.mkdirs() }.filter { it.usableSpace > f.size + (200L shl 20) }.maxByOrNull { it.usableSpace } ?: throw Exception("This film needs ${bytes(f.size)}, and the TV has ${bytes(o.dir.usableSpace)} free. Plug in a USB drive with enough space.")
      val s = session(); val ti = o.handle.torrentFile(); s.remove(o.handle); var n = 0; while (s.find(ti.infoHash())?.isValid == true && n++ < 50) Thread.sleep(100)
      s.download(ti, other, null, null, null, TorrentFlags.SEQUENTIAL_DOWNLOAD); n = 0; while (n++ < 100) { val h = s.find(ti.infoHash()); if (h != null && h.isValid) { o.handle = h; break }; Thread.sleep(100) }
      o.handle.prioritizeFiles(Array(ti.files().numFiles()) { Priority.IGNORE }); o.handle.unsetFlags(TorrentFlags.AUTO_MANAGED); o.handle.resume(); o.dir = other
    }
    file = f; o.handle.clearPieceDeadlines(); for (x in o.files) o.handle.filePriority(x.index, if (x.index == f.index) Priority.DEFAULT else Priority.IGNORE)
    val last = ((f.offset + f.size - 1) / o.pieceLength).toInt(); val first = (f.offset / o.pieceLength).toInt()
    // The index of an mkv or mp4 often sits at the very end, so fetch both ends early.
    for (i in 0..5) if (first + i <= last) o.handle.setPieceDeadline(first + i, 200 * i); for (i in 0..1) if (last - i > first) o.handle.setPieceDeadline(last - i, 1500)
    val srv = server ?: Http(InetAddress.getByName("127.0.0.1"), 0) { r, out -> serve(r, out) }.also { server = it }
    return "http://127.0.0.1:${srv.port}/${o.hash}/${f.index}/${java.net.URLEncoder.encode(f.name, "UTF-8").replace("+", "%20")}"
  }

  private fun serve(r: Request, out: OutputStream) {
    val o = cur; val f = file; val p = r.path.trim('/').split('/')
    if (o == null || f == null || p.size < 2 || p[0] != o.hash || p[1] != f.index.toString()) { Http.head(out, "404 Not Found", "Content-Length" to 0); return }
    val m = Regex("bytes=(\\d*)-(\\d*)").find(r.headers["range"] ?: ""); var a = 0L; var b = f.size - 1
    if (m != null) { val (x, y) = m.destructured; if (x.isEmpty() && y.isNotEmpty()) a = maxOf(0, f.size - y.toLong()) else { a = x.toLongOrNull() ?: 0; if (y.isNotEmpty()) b = minOf(b, y.toLong()) } }
    if (a >= f.size) { Http.head(out, "416 Range Not Satisfiable", "Content-Range" to "bytes */${f.size}", "Content-Length" to 0); return }
    Http.head(out, if (m != null) "206 Partial Content" else "200 OK", "Content-Type" to "video/x-matroska", "Accept-Ranges" to "bytes", "Content-Length" to b - a + 1, "Content-Range" to "bytes $a-$b/${f.size}")
    if (r.method == "HEAD") return; out.flush()
    val gen = ++generation; val disk = File(o.dir, f.path); var raf: RandomAccessFile? = null; val buf = ByteArray(65536); var pos = a; var ahead = -1
    try {
      while (pos <= b) {
        val piece = ((f.offset + pos) / o.pieceLength).toInt()
        if (piece != ahead) { ahead = piece; if (gen == generation) { val n = maxOf(4, (24L shl 20).div(o.pieceLength).toInt()).coerceAtMost(40); val end = minOf(piece + n, ((f.offset + f.size - 1) / o.pieceLength).toInt()); for (i in piece..end) if (!o.handle.havePiece(i)) o.handle.setPieceDeadline(i, (i - piece) * 250) } }
        var waited = 0; while (!o.handle.havePiece(piece)) { if (cur !== o || file !== f) return; Thread.sleep(40); waited += 40; if (waited % 4000 == 0) o.handle.setPieceDeadline(piece, 0) }
        val end = minOf(b + 1, (piece + 1L) * o.pieceLength - f.offset); val x = raf ?: RandomAccessFile(disk, "r").also { raf = it }; x.seek(pos)
        while (pos < end) { val n = x.read(buf, 0, minOf(buf.size.toLong(), end - pos).toInt()); if (n <= 0) { Thread.sleep(50); x.seek(pos); continue }; out.write(buf, 0, n); pos += n }
      }
    } finally { raf?.close() }
  }
  fun state(): TorrentState? = try { cur?.takeIf { file != null }?.handle?.status()?.let { TorrentState(it.downloadPayloadRate(), it.numPeers()) } } catch (_: Exception) { null }

  /** Stops the current torrent. Unless kept, the downloaded part is deleted. */
  fun close() {
    val o = cur ?: return; cur = null; file = null; try { sm?.remove(o.handle) } catch (e: Exception) { Log.w(TAG, "torrent", e) }
    if (!Settings.b("keepTorrents")) Thread { Thread.sleep(800); wipe() }.start()
  }
  @Synchronized fun wipe() { if (cur == null) for (d in listOf(dir) + usb()) d.listFiles()?.forEach { it.deleteRecursively() } }
  /** Where kept films are, for the list on the left. */
  fun kept(): File? = dir.takeIf { Settings.b("keepTorrents") && !it.listFiles().isNullOrEmpty() }
}
