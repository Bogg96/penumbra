package app.penumbra.tv

import android.util.Log
import org.libtorrent4j.AnnounceEntry
import org.libtorrent4j.Entry
import org.libtorrent4j.PeerInfo
import org.libtorrent4j.Priority
import org.libtorrent4j.SessionManager
import org.libtorrent4j.SessionParams
import org.libtorrent4j.SettingsPack
import org.libtorrent4j.Sha1Hash
import org.libtorrent4j.TcpEndpoint
import org.libtorrent4j.TorrentFlags
import org.libtorrent4j.TorrentHandle
import org.libtorrent4j.TorrentInfo
import org.libtorrent4j.swig.ip_filter
import org.libtorrent4j.swig.libtorrent
import org.libtorrent4j.swig.peer_info_vector
import org.libtorrent4j.swig.settings_pack
import org.libtorrent4j.swig.torrent_handle
import java.io.File
import java.io.OutputStream
import java.io.RandomAccessFile
import java.net.InetAddress

class TorrentFile(val index: Int, val name: String, val path: String, val size: Long, val offset: Long)
/** A torrent whose file list is known. */
class Opened(var handle: TorrentHandle, val hash: String, val name: String, val files: List<TorrentFile>, val source: String, val pieceLength: Int, val pieces: Int, val total: Long, var dir: File)
class TorrentState(val speed: Int, val peers: Int)

/** Films go to the TV's own storage. `usb` lists drives to use when a film does not fit there. */
class Torrents(private val dir: File, private val memory: File, private val usb: () -> List<File>) {
  private var sm: SessionManager? = null; private var server: Http? = null; private var cur: Opened? = null; private var file: TorrentFile? = null; @Volatile private var generation = 0

  private fun session(): SessionManager = sm ?: SessionManager().also {
    val s = SettingsPack(); s.uploadRateLimit(Settings.i("upload") * 1024); s.connectionsLimit(120); s.activeDhtLimit(60)
    // Ask every tracker at once, and meet many people quickly at the start: waiting for one slow answer is what makes a film start late.
    s.setBoolean(settings_pack.bool_types.announce_to_all_trackers.swigValue(), true); s.setBoolean(settings_pack.bool_types.announce_to_all_tiers.swigValue(), true); s.setBoolean(settings_pack.bool_types.smooth_connects.swigValue(), false)
    s.setInteger(settings_pack.int_types.connection_speed.swigValue(), 80); s.setInteger(settings_pack.int_types.torrent_connect_boost.swigValue(), 80); s.setInteger(settings_pack.int_types.peer_connect_timeout.swigValue(), 7)
    // By default the first four pieces are picked at random, and people who do not answer uTP are tried on TCP only after 3 seconds.
    s.setInteger(settings_pack.int_types.initial_picker_threshold.swigValue(), 0); s.setInteger(settings_pack.int_types.utp_connect_timeout.swigValue(), 1000)
    // Someone who keeps a block for 2 seconds without sending it is passed over. The default is 20.
    s.setInteger(settings_pack.int_types.piece_timeout.swigValue(), 2); s.setInteger(settings_pack.int_types.request_timeout.swigValue(), 4)
    // The people met last time are the way in, instead of a few well-known doors.
    val p = try { SessionParams(File(memory, "session").readBytes()).also { x -> x.settings = s } } catch (_: Exception) { SessionParams(s) }
    it.start(p); it.startDht(); sm = it
  }
  /** Joins the network before a link is entered, so that it is ready when one is. */
  @Synchronized fun warm() { try { session() } catch (e: Exception) { Log.w(TAG, "torrent", e) } }
  private fun remember() = try { sm?.saveState()?.let { memory.mkdirs(); File(memory, "session").writeBytes(it) } } catch (e: Exception) { Log.w(TAG, "torrent", e) }
  fun forget() { memory.listFiles { f -> f.name != "session" }?.forEach { it.delete() } }

  var began = 0L
  @Volatile private var opened = 0; private var slow = ip_filter()
  private fun utp(on: Boolean) = try { sm?.applySettings(SettingsPack().setBoolean(settings_pack.bool_types.enable_outgoing_utp.swigValue(), on)) } catch (e: Exception) { Log.w(TAG, "torrent", e) }
  private fun endpoint(p: PeerInfo) = p.ip().substringAfter("://").let { TcpEndpoint(it.substringBeforeLast(':').trim('[', ']'), it.substringAfterLast(':').toInt()) }
  /** The player is waiting while some people send almost nothing. They are left out, and faster ones get their part. */
  private fun nudge(o: Opened) { try {
    val v = peer_info_vector(); o.handle.swig().get_peer_info(v); val all = v.toList(); val top = all.maxOfOrNull { it.payload_down_speed } ?: 0; val bad = all.filter { it.download_queue_length > 0 && it.payload_down_speed < minOf(60_000, top / 20) }
    if (bad.isNotEmpty() && all.count { it.payload_down_speed > top / 10 } >= 2) { for (p in bad) { val a = endpoint(PeerInfo(p)).swig().address(); slow.add_rule(a, a, 1) }; sm?.swig()?.set_ip_filter(slow) }
  } catch (e: Exception) { Log.w(TAG, "torrent", e) } }
  /** The people a torrent was loaded from, to greet them first the next time. */
  private fun friends(hash: String) = try { File(memory, "$hash.people").readLines().map { TcpEndpoint(it.substringBeforeLast(' '), it.substringAfterLast(' ').toInt()) } } catch (_: Exception) { null }
  private fun befriend(o: Opened) = try { val l = o.handle.peerInfo().filter { it.totalDownload() > 0 }.sortedByDescending { it.totalDownload() }.take(40).map { p -> endpoint(p).let { "${it.address()} ${it.port()}" } }; if (l.isNotEmpty()) { memory.mkdirs(); File(memory, "${o.hash}.people").writeText(l.joinToString("\n")) }; Unit } catch (e: Exception) { Log.w(TAG, "torrent", e); Unit }

  /** Blocks until the file list arrives. `src` is a magnet link or a .torrent file. */
  @Synchronized fun open(src: String, stop: () -> Boolean): Opened {
    began = System.currentTimeMillis()
    cur?.let { if (it.source == src && it.handle.isValid) return it }; close(); val s = session(); dir.mkdirs(); s.swig().set_ip_filter(ip_filter()); slow = ip_filter()
    // Ordinary connections first. Those who can only be reached the other way (uTP) are tried a little later.
    val round = ++opened; utp(false); Thread { Thread.sleep(8000); if (round == opened) utp(true) }.start()
    val hash: Sha1Hash; var trackers = listOf<String>()
    if (src.startsWith("magnet:", true)) {
      val hex = Regex("urn:btih:([0-9a-fA-F]{40}|[A-Za-z2-7]{32})").find(src)?.groupValues?.get(1) ?: throw Exception("This magnet link has no torrent in it")
      hash = Sha1Hash.parseHex(if (hex.length == 40) hex.lowercase() else base32(hex))
      // The file list of a torrent opened before is kept, so it does not have to be asked for again.
      val known = try { File(memory, hash.toHex() + ".torrent").takeIf { it.exists() }?.let { TorrentInfo(it) } } catch (_: Exception) { null }
      if (known == null) s.download(src, dir, TorrentFlags.SEQUENTIAL_DOWNLOAD) else {
        s.download(known, dir, null, null, friends(hash.toHex()), TorrentFlags.SEQUENTIAL_DOWNLOAD)
        trackers = Regex("[?&]tr=([^&]+)").findAll(src).map { java.net.URLDecoder.decode(it.groupValues[1], "UTF-8") }.toList()
      }
    } else { val ti = TorrentInfo(File(src)); hash = ti.infoHash(); s.download(ti, dir, null, null, null, TorrentFlags.SEQUENTIAL_DOWNLOAD) }
    val until = System.currentTimeMillis() + 90000; var h: TorrentHandle? = null
    while (true) { h = h ?: s.find(hash); if (h != null && h.isValid && h.torrentFile() != null) break; if (stop()) { h?.let { s.remove(it) }; throw Exception("Cancelled") }; if (System.currentTimeMillis() > until) { h?.let { s.remove(it) }; throw Exception("Nobody is sharing this torrent right now") }; Thread.sleep(200) }
    val ti = h!!.torrentFile(); for (t in trackers) h.addTracker(AnnounceEntry(t))
    if (src.startsWith("magnet:", true)) try { memory.mkdirs(); val f = File(memory, hash.toHex() + ".torrent"); if (!f.exists()) { f.writeBytes(Entry(libtorrent.write_torrent_file(h.swig().get_resume_data(torrent_handle.save_info_dict), libtorrent.getAllow_missing_piece_layer())).bencode()); memory.listFiles { x -> x.name.endsWith(".torrent") }?.sortedByDescending { it.lastModified() }?.drop(100)?.forEach { it.delete(); File(memory, it.name.replace(".torrent", ".people")).delete() } } } catch (e: Exception) { Log.w(TAG, "torrent", e) }
    Log.i(TAG, "torrent: file list after ${System.currentTimeMillis() - began} ms"); val fs = ti.files(); val all = (0 until fs.numFiles()).map { TorrentFile(it, fs.fileName(it), fs.filePath(it), fs.fileSize(it), fs.fileOffset(it)) }
    h.prioritizeFiles(Array(all.size) { Priority.IGNORE }); settle { h.filePriorities().all { it == Priority.IGNORE } }; h.unsetFlags(TorrentFlags.AUTO_MANAGED); h.resume()
    val vids = all.filter { Files.isVideo(it.name) && !(it.name.contains("sample", true) && it.size < 300_000_000) }.sortedWith(compareBy(Files.natural) { it.path })
    if (vids.isEmpty()) { s.remove(h); throw Exception("There is no video in this torrent") }
    return Opened(h, hash.toHex(), ti.name(), vids, src, ti.pieceLength(), ti.numPieces(), fs.totalSize(), dir).also { cur = it }
  }
  private fun base32(s: String): String { var bits = 0L; var n = 0; val o = StringBuilder(); for (c in s.uppercase()) { bits = (bits shl 5) or (if (c in 'A'..'Z') c - 'A' else c - '2' + 26).toLong(); n += 5; while (n >= 4) { o.append(Character.forDigit(((bits shr (n - 4)) and 15).toInt(), 16)); n -= 4 }; bits = bits and 15 }; return o.toString() }

  /** Downloads this file first and returns the address the player reads it from. `at` is where it will continue, from 0 to 1. */
  fun stream(o: Opened, f: TorrentFile, at: Double = 0.0): String {
    val have = File(o.dir, f.path).let { if (it.exists()) f.size else 0L }
    if (have == 0L && o.dir.usableSpace < f.size + (200L shl 20)) {
      val other = usb().onEach { it.mkdirs() }.filter { it.usableSpace > f.size + (200L shl 20) }.maxByOrNull { it.usableSpace } ?: throw Exception("This film needs ${bytes(f.size)}, and the TV has ${bytes(o.dir.usableSpace)} free. Plug in a USB drive with enough space.")
      val s = session(); val ti = o.handle.torrentFile(); s.remove(o.handle); var n = 0; while (s.find(ti.infoHash())?.isValid == true && n++ < 50) Thread.sleep(100)
      s.download(ti, other, null, null, null, TorrentFlags.SEQUENTIAL_DOWNLOAD); n = 0; while (n++ < 100) { val h = s.find(ti.infoHash()); if (h != null && h.isValid) { o.handle = h; break }; Thread.sleep(100) }
      o.handle.prioritizeFiles(Array(ti.files().numFiles()) { Priority.IGNORE }); o.handle.unsetFlags(TorrentFlags.AUTO_MANAGED); o.handle.resume(); o.dir = other
    }
    file = f; o.handle.clearPieceDeadlines(); for (x in o.files) o.handle.filePriority(x.index, if (x.index == f.index) Priority.DEFAULT else Priority.IGNORE)
    // The engine carries out the choice of file a moment later, and that would wipe the order set below.
    settle { o.handle.filePriority(f.index) == Priority.DEFAULT && o.handle.piecePriority((f.offset / o.pieceLength).toInt()) != Priority.IGNORE }
    // The index of an mkv or mp4 often sits at the very end, so the player needs the start, the end and the place to continue from.
    val last = ((f.offset + f.size - 1) / o.pieceLength).toInt(); val first = (f.offset / o.pieceLength).toInt(); val n = maxOf(1, ((2L shl 20) + o.pieceLength - 1).div(o.pieceLength).toInt()).coerceAtMost(32)
    want = ((first until first + n) + (last downTo last - n + 1) + if (at > 0.005 && at < 0.98) (first + ((last - first) * at).toInt()).let { c -> c - n..c + n } else IntRange.EMPTY).filter { it in first..last }.distinct()
    order(o, f, first)
    val srv = server ?: Http(InetAddress.getByName("127.0.0.1"), 0) { r, out -> serve(r, out) }.also { server = it }
    return "http://127.0.0.1:${srv.port}/${o.hash}/${f.index}/${java.net.URLEncoder.encode(f.name, "UTF-8").replace("+", "%20")}"
  }

  private var want = listOf<Int>()
  private fun settle(done: () -> Boolean) { var n = 0; while (n++ < 100 && !done()) Thread.sleep(20) }
  /** The piece the player waits for comes first, then the ones it will ask for soon, then what follows. */
  @Synchronized private fun order(o: Opened, f: TorrentFile, piece: Int) {
    val end = ((f.offset + f.size - 1) / o.pieceLength).toInt(); val h = o.handle; h.clearPieceDeadlines(); var t = 0
    for (i in (listOf(piece) + want).distinct()) if (!h.havePiece(i)) { h.setPieceDeadline(i, t); t += 150 }
    t += 1000; for (i in piece + 1..minOf(piece + ahead(o), end)) if (i !in want && !h.havePiece(i)) { h.setPieceDeadline(i, t); t += 250 }
  }
  private fun ahead(o: Opened) = maxOf(4, (24L shl 20).div(o.pieceLength).toInt()).coerceAtMost(40)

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
        if (piece != ahead) { ahead = piece; if (gen == generation) { if (!o.handle.havePiece(piece) && pos == a) order(o, f, piece) else { val end = minOf(piece + ahead(o), ((f.offset + f.size - 1) / o.pieceLength).toInt()); for (i in piece..end) if (!o.handle.havePiece(i)) o.handle.setPieceDeadline(i, (i - piece) * 250) } } }
        var waited = 0; while (!o.handle.havePiece(piece)) { if (cur !== o || file !== f) return; Thread.sleep(40); waited += 40; if (waited % 1000 == 0) o.handle.setPieceDeadline(piece, 0); if (waited >= 1200 && waited % 400 == 0 && gen == generation) nudge(o); if (waited % 5000 == 0) Log.i(TAG, "torrent: waiting for piece $piece of ${o.pieces}, priority ${o.handle.piecePriority(piece)}") }
        val end = minOf(b + 1, (piece + 1L) * o.pieceLength - f.offset); val x = raf ?: RandomAccessFile(disk, "r").also { raf = it }; x.seek(pos)
        while (pos < end) { val n = x.read(buf, 0, minOf(buf.size.toLong(), end - pos).toInt()); if (n <= 0) { Thread.sleep(50); x.seek(pos); continue }; out.write(buf, 0, n); pos += n }
      }
    } finally { raf?.close() }
  }
  fun state(): TorrentState? = try { cur?.takeIf { file != null }?.handle?.status()?.let { TorrentState(it.downloadPayloadRate(), it.numPeers()) } } catch (_: Exception) { null }

  /** Stops the current torrent. Unless kept, the downloaded part is deleted. */
  fun close() {
    val o = cur ?: return; cur = null; file = null; opened++; befriend(o); remember(); try { sm?.remove(o.handle) } catch (e: Exception) { Log.w(TAG, "torrent", e) }
    if (!Settings.b("keepTorrents")) Thread { Thread.sleep(800); wipe() }.start()
  }
  @Synchronized fun wipe() { if (cur == null) for (d in listOf(dir) + usb()) d.listFiles()?.forEach { it.deleteRecursively() } }
  /** Where kept films are, for the list on the left. */
  fun kept(): File? = dir.takeIf { Settings.b("keepTorrents") && !it.listFiles().isNullOrEmpty() }
}
