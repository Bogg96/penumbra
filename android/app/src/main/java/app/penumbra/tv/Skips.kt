package app.penumbra.tv

import android.content.Context
import android.media.MediaMetadataRetriever
import android.util.Log
import dev.jdtech.mpv.MPVLib
import org.json.JSONArray
import org.json.JSONObject
import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.File
import java.io.RandomAccessFile
import java.security.MessageDigest
import java.util.Locale
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sin

/** An opening or ending, in seconds. */
class Mark(val kind: String, val a: Double, val b: Double, val named: Boolean)

/** Finds the opening and ending of an episode by comparing its sound with the episodes next to it. Same method as windows/anime.js. */
object Skips {
  private const val RATE = 8000; private const val HOP = 512; private const val WIN = 4096; private const val STEP = HOP / RATE.toDouble()
  private class Prints(val dur: Double, val tailAt: Double, val head: IntArray, val tail: IntArray)

  /** For every 64 ms one number of 32 bits that says how the energy moves between 33 pitch bands. */
  fun print(pcm: ShortArray): IntArray {
    val n = max(0, (pcm.size - WIN) / HOP + 1); val out = IntArray(n); val re = FloatArray(WIN); val im = FloatArray(WIN)
    val hann = FloatArray(WIN) { (0.5 - 0.5 * cos(2 * PI * it / WIN)).toFloat() }; val c = FloatArray(WIN / 2) { cos(2 * PI * it / WIN).toFloat() }; val s = FloatArray(WIN / 2) { -sin(2 * PI * it / WIN).toFloat() }
    val edge = IntArray(34) { (300 * (2000 / 300.0).pow(it / 33.0) * WIN / RATE).roundToInt() }; val rev = IntArray(WIN); for (i in 0 until WIN) rev[i] = (rev[i shr 1] shr 1) or ((i and 1) shl 11)
    var prev: FloatArray? = null
    for (f in 0 until n) {
      var loud = 0f; val at = f * HOP; for (i in 0 until WIN) { val x = pcm[at + i] / 32768f; loud += x * x; re[rev[i]] = x * hann[i]; im[i] = 0f }
      var sz = 2; while (sz <= WIN) { val h = sz shr 1; val w = WIN / sz; var i = 0; while (i < WIN) { var k = 0; for (j in 0 until h) { val a = i + j; val b = a + h; val x = re[b] * c[k] - im[b] * s[k]; val y = re[b] * s[k] + im[b] * c[k]; re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y; k += w }; i += sz }; sz = sz shl 1 }
      val e = FloatArray(33); for (b in 0 until 33) { var t = 0f; for (k in edge[b] until max(edge[b + 1], edge[b] + 1)) t += re[k] * re[k] + im[k] * im[k]; e[b] = t }
      var v = 0; prev?.let { p -> for (b in 0 until 32) if (e[b] - e[b + 1] - p[b] + p[b + 1] > 0) v = v or (1 shl b) }
      out[f] = if (loud / WIN < 2.5e-7f) 0 else if (v == 0) 1 else v; prev = e
    }
    return out
  }
  private fun off(a: Int, b: Int) = if (a != 0 && b != 0) Integer.bitCount(a xor b) else 16
  /** The longest stretch that two episodes share: start in A and length, in seconds. */
  fun shared(A: IntArray, B: IntArray, least: Double = 15.0, most: Double = 240.0): Pair<Double, Double>? {
    val k4 = 4; val w16 = 16; val na = A.size; val nb = B.size; var bd = 0; var ba = 0; var bn = 0; val ring = IntArray(w16)
    for (d in -(na - w16 * k4)..(nb - w16 * k4)) {
      val a0 = max(0, -d); val a1 = min(na, nb - d); ring.fill(0); var sum = 0; var i = 0; var from = -1; var last = -1; var a = a0
      while (a < a1) {
        val x = off(A[a], B[a + d]); val r = i % w16; sum += x - ring[r]; ring[r] = x
        if (i >= w16 - 1) { if (sum < w16 * 10.2) { if (from < 0) from = a - (w16 - 1) * k4; last = a + k4 } else if (from >= 0 && a - last > 3.2 / STEP) { if (last - from > bn) { bd = d; ba = from; bn = last - from }; from = -1 } }
        a += k4; i++
      }
      if (from >= 0 && last - from > bn) { bd = d; ba = from; bn = last - from }
    }
    if (bn * STEP < least * 0.7) return null
    val lo = max(0, -bd); val hi = min(na, nb - bd)
    fun ok(c: Int): Boolean { var t = 0; var n = 0; for (k in c - 8 until c + 8) if (k in lo until hi) { t += off(A[k], B[k + bd]); n++ }; return n > 8 && t.toDouble() / n < 11.2 }
    var a = ba + 8; var b = ba + bn - 8; var gap = 0; var k = a; while (k >= lo && gap < 20) { if (ok(k)) { a = k; gap = 0 } else gap++; k-- }; gap = 0; k = b; while (k < hi && gap < 20) { if (ok(k)) { b = k; gap = 0 } else gap++; k++ }
    while (a < b && !ok(a)) a++; while (b > a && !ok(b)) b--
    val len = (b - a) * STEP + 0.3; if (len < least || len > most) return null; return (a * STEP + if (a <= lo + 10) 0.0 else 0.25) to len
  }

  /** A second, silent engine writes a part of the sound to a file, as fast as it can. */
  private fun decode(c: Context, f: File, lang: String, start: Double, len: Double): ShortArray? {
    val wav = File(c.cacheDir, "sound-${start.toInt()}.wav"); wav.delete(); val m = MPVLib.create(c.applicationContext) ?: return null; val end = CountDownLatch(1)
    val o = object : MPVLib.EventObserver {
      override fun eventProperty(p: String) {}; override fun eventProperty(p: String, v: Long) {}; override fun eventProperty(p: String, v: Double) {}; override fun eventProperty(p: String, v: Boolean) {}; override fun eventProperty(p: String, v: String) {}; override fun event(id: Int) {}
      override fun eventEndFile(reason: Int, error: Int) { end.countDown() }
    }
    try {
      val n = { x: Double -> String.format(Locale.ROOT, "%.2f", x) }
      for ((k, v) in listOf("config" to "no", "load-scripts" to "no", "vid" to "no", "sid" to "no", "vo" to "null", "ao" to "pcm", "ao-pcm-file" to wav.path, "audio-samplerate" to "$RATE", "audio-format" to "s16", "audio-channels" to "mono", "gapless-audio" to "no", "idle" to "yes", "keep-open" to "no", "hr-seek" to "yes", "start" to n(start), "length" to n(len))) m.setOptionString(k, v)
      if (lang.isNotEmpty()) m.setOptionString("alang", lang); m.init(); m.addObserver(o); m.command(arrayOf("loadfile", f.path)); if (!end.await(150, TimeUnit.SECONDS)) return null
    } finally { m.removeObserver(o); m.destroy() }
    return try { RandomAccessFile(wav, "r").use { r -> val b = ByteArray((r.length() - 44).coerceIn(0, 40_000_000).toInt()); r.seek(44); r.readFully(b); ShortArray(b.size / 2) { ((b[it * 2].toInt() and 255) or (b[it * 2 + 1].toInt() shl 8)).toShort() } } } catch (e: Exception) { Log.w(TAG, "sound", e); null } finally { wav.delete() }
  }
  private fun dir(c: Context) = File(c.cacheDir, "sounds").apply { mkdirs() }
  private fun key(f: File, lang: String) = MessageDigest.getInstance("SHA-1").digest("${f.path}|${f.length()}|${f.lastModified()}|$lang".toByteArray()).joinToString("") { "%02x".format(it) }
  private fun prints(c: Context, f: File, lang: String, known: Double): Prints? {
    val k = File(dir(c), key(f, lang) + ".print")
    try { DataInputStream(k.inputStream().buffered()).use { i -> val d = i.readDouble(); val t = i.readDouble(); val a = IntArray(i.readInt()) { i.readInt() }; val b = IntArray(i.readInt()) { i.readInt() }; k.setLastModified(System.currentTimeMillis()); return Prints(d, t, a, b) } } catch (_: Exception) { }
    val d = if (known > 0) known else try { MediaMetadataRetriever().let { r -> try { r.setDataSource(f.path); (r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0) / 1000.0 } finally { r.release() } } } catch (_: Exception) { 0.0 }; if (d < 240) return null
    val head = min(d * .38, 600.0); val tail = min(d * .28, 420.0); val at = d - tail; val a = decode(c, f, lang, 0.0, head) ?: return null; if (a.size < 60 * RATE) return null; val h = print(a); val b = decode(c, f, lang, at, tail) ?: return null; val p = Prints(d, at, h, print(b))
    try { val n = File(k.path + ".new"); DataOutputStream(n.outputStream().buffered()).use { o -> o.writeDouble(d); o.writeDouble(at); for (l in listOf(p.head, p.tail)) { o.writeInt(l.size); for (x in l) o.writeInt(x) } }; n.renameTo(k); dir(c).listFiles()?.sortedByDescending { it.lastModified() }?.drop(300)?.forEach { it.delete() } } catch (e: Exception) { Log.w(TAG, "sound", e) }
    return p
  }
  /** Takes some seconds, so not for the screen's own thread. `more` gets what is known so far. */
  @Synchronized fun find(c: Context, f: File, dur: Double, lang: String, near: List<File>, go: () -> Boolean, more: (List<Mark>) -> Unit) {
    val began = System.currentTimeMillis(); val kept = File(dir(c), key(f, lang) + ".json")
    try { val j = JSONObject(kept.readText()); val l = j.getJSONArray("marks").let { a -> List(a.length()) { i -> a.getJSONArray(i).let { Mark(it.getString(0), it.getDouble(1), it.getDouble(2), false) } } }; if (l.isNotEmpty() || j.getInt("with") >= near.size) { more(l); return } } catch (_: Exception) { }
    if (!go()) return; val me = prints(c, f, lang, dur) ?: return; val out = ArrayList<Mark>(); var used = 0
    for (n in near) {
      if (!go()) return; val o = prints(c, n, lang, 0.0) ?: continue; used++
      for ((kind, at, x) in listOf(Triple("opening", 0.0, me.head to o.head), Triple("ending", me.tailAt, me.tail to o.tail))) if (out.none { it.kind == kind }) shared(x.first, x.second)?.let { (s, l) -> val a = at + s; out += Mark(kind, if (a < 1) 0.0 else a, min(me.dur, a + l - .5), false) }
      more(out.toList()); if (out.size == 2) break
    }
    Log.i(TAG, "openings: ${out.joinToString { "${it.kind} ${it.a.roundToInt()}-${it.b.roundToInt()}" }.ifEmpty { "none" }} after ${System.currentTimeMillis() - began} ms, compared with $used")
    try { val a = JSONArray(); for (m in out) a.put(JSONArray().put(m.kind).put(m.a).put(m.b)); kept.writeText(JSONObject().put("marks", a).put("with", used).toString()) } catch (e: Exception) { Log.w(TAG, "sound", e) }
  }
  fun forget(c: Context) { dir(c).deleteRecursively() }
}
