package app.penumbra.tv

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.util.Log
import androidx.core.content.FileProvider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/** Looks for a newer version on GitHub, downloads it and hands it to Android's installer. */
class Updater(private val c: Context) {
  var version: String? = null; private set; var notes = listOf<String>(); private set; var size = 0L; private set
  var progress = -1; private set; var error: String? = null; private set; private var url = ""; private var sha = ""
  val listeners = ArrayList<() -> Unit>(); private fun tell() = listeners.toList().forEach { it() }

  private fun get(u: String): HttpURLConnection { val h = URL(u).openConnection() as HttpURLConnection; h.connectTimeout = 15000; h.readTimeout = 30000; h.useCaches = false; h.setRequestProperty("User-Agent", "Penumbra-TV"); if (h.responseCode != 200) throw Exception("GitHub answered ${h.responseCode}"); return h }

  suspend fun check(): Boolean {
    if (progress >= 0) return true
    val j = withContext(Dispatchers.IO) { JSONObject(get(FEED).inputStream.use { it.reader().readText() }) }; val a = j.optJSONObject("android") ?: return false
    if (!newer(j.getString("version"), BuildConfig.VERSION_NAME) || !a.getString("url").startsWith("https://github.com/Bogg96/penumbra/releases/download/")) { version = null; tell(); return false }
    url = a.getString("url"); sha = a.getString("sha256"); size = a.getLong("size"); val n = j.optJSONArray("notes"); notes = if (n == null) emptyList() else List(n.length()) { n.getString(it) }; version = j.getString("version"); tell(); return true
  }
  fun install(from: Activity) {
    if (version == null || progress >= 0) return; progress = 0; error = null; tell()
    App.scope.launch {
      try {
        val f = withContext(Dispatchers.IO) {
          val d = File(c.cacheDir, "update"); d.deleteRecursively(); d.mkdirs(); val f = File(d, "Penumbra-TV-$version.apk"); val md = MessageDigest.getInstance("SHA-256"); val h = get(url)
          h.inputStream.use { i -> f.outputStream().use { o -> val b = ByteArray(65536); var got = 0L; while (true) { val n = i.read(b); if (n < 0) break; o.write(b, 0, n); md.update(b, 0, n); got += n; val p = (got * 100 / maxOf(1, size)).toInt().coerceAtMost(99); if (p != progress) { progress = p; App.ui { tell() } } } } }
          if (md.digest().joinToString("") { "%02x".format(it) } != sha) throw Exception("The download was damaged. Try again."); f
        }
        progress = -1; tell()
        from.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(FileProvider.getUriForFile(c, "app.penumbra.tv.files", f), "application/vnd.android.package-archive").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK))
      } catch (e: Exception) { Log.w(TAG, "update", e); progress = -1; error = if (e.message?.contains("damaged") == true) e.message else "The download stopped. Check the connection and try again."; tell() }
    }
  }
  /** Android asks once whether Penumbra may install apps. */
  fun mayInstall() = c.packageManager.canRequestPackageInstalls()
  fun askPermission(a: Activity) { val i = Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES); try { a.startActivity(Intent(i).setData(Uri.parse("package:" + c.packageName))) } catch (_: Exception) { try { a.startActivity(i) } catch (_: Exception) { } } }
  companion object {
    const val FEED = "https://github.com/Bogg96/penumbra/releases/latest/download/latest.json"
    private fun parts(s: String): List<Int> = s.removePrefix("v").split(".").map { it.toIntOrNull() ?: 0 }
    fun newer(a: String, b: String): Boolean { val x = parts(a); val y = parts(b); for (i in 0..2) { val p = x.getOrElse(i) { 0 }; val q = y.getOrElse(i) { 0 }; if (p != q) return p > q }; return false }
  }
}
