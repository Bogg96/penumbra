package app.penumbra.tv

import android.util.Log
import java.io.BufferedOutputStream
import java.io.InputStream
import java.io.OutputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import kotlin.concurrent.thread

class Request(val method: String, val path: String, val headers: Map<String, String>, val body: ByteArray)

/** A very small web server: one for the torrent being watched (this device only), one for "send from phone". */
class Http(addr: InetAddress?, port: Int, private val handle: (Request, OutputStream) -> Unit) {
  private val ss = ServerSocket(port, 16, addr); val port get() = ss.localPort
  init { thread(isDaemon = true, name = "http") { while (!ss.isClosed) { val s = try { ss.accept() } catch (_: Exception) { break }; thread(isDaemon = true, name = "http-c") { serve(s) } } } }
  private fun line(i: InputStream): String? { val b = StringBuilder(); while (true) { val c = i.read(); if (c < 0) return if (b.isEmpty()) null else b.toString(); if (c == 10) return b.toString().trimEnd('\r'); if (b.length > 8000) return null; b.append(c.toChar()) } }
  private fun serve(s: Socket) { try { s.use {
    s.soTimeout = 20000; s.tcpNoDelay = true; val i = s.getInputStream().buffered(); val f = line(i)?.split(" ") ?: return; if (f.size < 2) return
    val h = HashMap<String, String>(); while (true) { val l = line(i) ?: return; if (l.isEmpty()) break; if (h.size > 60) return; h[l.substringBefore(':').lowercase()] = l.substringAfter(':').trim() }
    val n = h["content-length"]?.toIntOrNull() ?: 0; if (n < 0 || n > 4_000_000) return; val body = ByteArray(n); var got = 0; while (got < n) { val r = i.read(body, got, n - got); if (r < 0) return; got += r }
    val o = BufferedOutputStream(s.getOutputStream(), 65536); handle(Request(f[0], f[1], h, body), o); o.flush()
  } } catch (_: java.io.IOException) { } catch (e: Exception) { Log.w(TAG, "http", e) } }
  fun close() = try { ss.close() } catch (_: Exception) { }
  companion object { fun head(o: OutputStream, status: String, vararg h: Pair<String, Any>) { o.write(("HTTP/1.1 $status\r\n" + h.joinToString("") { "${it.first}: ${it.second}\r\n" } + "Connection: close\r\n\r\n").toByteArray()) } }
}
