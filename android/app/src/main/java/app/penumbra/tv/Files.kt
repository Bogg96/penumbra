package app.penumbra.tv

import android.content.Context
import android.os.Build
import android.os.Environment
import android.os.storage.StorageManager
import java.io.File

data class Place(val name: String, val path: File, val icon: Int)

object Files {
  private val VIDEO = "mkv mp4 m4v avi mov wmv flv webm ts m2ts mts mpg mpeg m2v vob ogv ogm 3gp divx asf rm rmvb f4v mxf hevc mk3d".split(" ").toSet()
  fun isVideo(n: String) = n.substringAfterLast('.', "").lowercase() in VIDEO
  /** Internal storage plus every USB drive or card that is plugged in. */
  fun places(c: Context): List<Place> {
    val out = ArrayList<Place>(); val sm = c.getSystemService(StorageManager::class.java)
    for (v in sm.storageVolumes) {
      if (v.state != Environment.MEDIA_MOUNTED && v.state != Environment.MEDIA_MOUNTED_READ_ONLY) continue
      val dir = if (Build.VERSION.SDK_INT >= 30) v.directory else try { v.javaClass.getMethod("getPath").invoke(v)?.let { File(it as String) } } catch (_: Exception) { null }
      if (dir != null) out += Place(if (v.isPrimary) "This TV" else v.getDescription(c), dir, if (v.isPrimary) R.drawable.i_monitor else R.drawable.i_drive)
    }
    if (out.none { it.path == Environment.getExternalStorageDirectory() }) out.add(0, Place("This TV", Environment.getExternalStorageDirectory(), R.drawable.i_monitor))
    return out
  }
  private fun chunks(s: String) = Regex("\\d+|\\D+").findAll(s.lowercase()).map { it.value }.toList()
  /** "Episode 2" before "Episode 10". */
  val natural = Comparator<String> { a, b -> val x = chunks(a); val y = chunks(b); var r = 0; for (i in 0 until minOf(x.size, y.size)) { val p = x[i].toBigIntegerOrNull(); val q = y[i].toBigIntegerOrNull(); r = if (p != null && q != null) p.compareTo(q) else x[i].compareTo(y[i]); if (r != 0) break }; if (r != 0) r else x.size - y.size }
  fun list(d: File): Pair<List<File>, List<File>> { val l = (d.listFiles() ?: emptyArray()).filter { !it.name.startsWith(".") && it.name != "Android" }; return l.filter { it.isDirectory }.sortedWith(compareBy(natural) { it.name }) to l.filter { it.isFile && isVideo(it.name) }.sortedWith(compareBy(natural) { it.name }) }
}
fun bytes(n: Long) = when { n > 1L shl 30 -> String.format(java.util.Locale.ROOT, "%.1f GB", n / 1073741824.0); n > 1 shl 20 -> "${n shr 20} MB"; else -> "${n shr 10} KB" }
fun hms(t: Double): String { val s = maxOf(0, t.toInt()); return if (s >= 3600) String.format(java.util.Locale.ROOT, "%d:%02d:%02d", s / 3600, s / 60 % 60, s % 60) else String.format(java.util.Locale.ROOT, "%d:%02d", s / 60, s % 60) }
