package app.penumbra.tv

import android.app.Application
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.Log
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

const val TAG = "Penumbra"

class App : Application() {
  override fun onCreate() { super.onCreate(); me = this; Settings.load(this); History.load(this); Ui.load(this) }
  companion object {
    lateinit var me: App; private set
    val main = Handler(Looper.getMainLooper())
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    val torrents by lazy { Torrents(File(me.filesDir, "Torrents"), File(me.filesDir, "known")) { me.getExternalFilesDirs(null).filterNotNull().drop(1).map { File(it, "Torrents") } } }
    val updater by lazy { Updater(me) }
    fun ui(f: () -> Unit) { if (Looper.myLooper() == Looper.getMainLooper()) f() else main.post(f) }
  }
}

/** All settings, saved as soon as one changes. */
object Settings {
  private val DEF = mapOf<String, Any>(
    "hdr" to "tv", "sdrLook" to false, "anime" to "off", "vibrance" to 0.0, "sharpness" to 0.0, "saturation" to 0, "contrast" to 0, "brightness" to 0, "gamma" to 0, "black" to 0.0,
    "subLangs" to "ro,en", "subAuto" to true, "subSize" to 45, "subPos" to 100, "subColor" to "#DDDDDD", "subBox" to false,
    "matchRate" to true, "hwdec" to true, "passthrough" to false, "night" to false, "fill" to false, "resume" to true, "autoNext" to true, "updates" to true, "keepTorrents" to false, "upload" to 500, "seek" to 10,
    // Anime has its own picture settings: `look` says which ones are in use, the other set waits in lookFilm or lookAnime. `shows` is what was corrected by hand.
    "skip" to "button", "animeAuto" to true, "animeSound" to "ja", "look" to "film", "lookFilm" to "", "lookAnime" to "", "shows" to "{}")
  private lateinit var file: File; private var o = JSONObject()
  fun load(c: Context) { file = File(c.filesDir, "settings.json"); o = try { JSONObject(file.readText()) } catch (_: Exception) { JSONObject() } }
  operator fun set(k: String, v: Any) { o.put(k, v); write(file, o.toString()) }
  fun all(m: Map<String, Any>) { for ((k, v) in m) o.put(k, v); write(file, o.toString()) }
  fun s(k: String): String = o.optString(k, DEF[k].toString())
  fun b(k: String): Boolean = o.optBoolean(k, DEF[k] as Boolean)
  fun i(k: String): Int = o.optInt(k, (DEF[k] as Number).toInt())
  fun d(k: String): Double = o.optDouble(k, (DEF[k] as Number).toDouble())
  private val LOOK = listOf("anime", "vibrance", "sharpness", "saturation", "contrast", "brightness", "gamma", "black")
  /** Puts the picture settings for "anime" or "film" in place. True when they changed. */
  fun look(to: String): Boolean {
    val from = s("look"); if (from == to) return false; val now = JSONObject(); for (k in LOOK) now.put(k, o.opt(k) ?: DEF[k]); val had = s(if (to == "anime") "lookAnime" else "lookFilm")
    val next = if (had.isNotEmpty()) JSONObject(had) else JSONObject(now.toString()).also { val on = now.getString("anime") != "off"; it.put("anime", if (to == "anime") (if (on) now.getString("anime") else "fast") else "off") }
    if (to == "anime" && s("lookFilm").isEmpty()) now.put("anime", "off")
    all(mapOf((if (from == "anime") "lookAnime" else "lookFilm") to now.toString(), "look" to to) + LOOK.associateWith { next.opt(it) ?: DEF[it]!! }); return true
  }
  fun show(title: String): JSONObject? = try { JSONObject(s("shows")).optJSONObject(title.lowercase()) } catch (_: Exception) { null }
  fun show(title: String, k: String, v: Any) { val a = try { JSONObject(s("shows")) } catch (_: Exception) { JSONObject() }; a.put(title.lowercase(), (a.optJSONObject(title.lowercase()) ?: JSONObject()).put(k, v)); set("shows", a.toString()) }
  fun langs() = s("subLangs").split(",").filter { it.isNotBlank() }
}

fun write(f: File, text: String) { try { val t = File(f.path + ".tmp"); t.writeText(text); if (!t.renameTo(f)) { f.delete(); t.renameTo(f) } } catch (e: Exception) { Log.w(TAG, "save failed", e) } }

/** One thing that was watched. `key` is the file path, the link, or "torrent:<hash>:<file number>". */
data class Watched(val key: String, val title: String, val sub: String, val pos: Double, val dur: Double, val time: Long, val seen: Boolean, val torrent: String? = null)

object History {
  private lateinit var file: File; private val m = LinkedHashMap<String, Watched>()
  fun load(c: Context) {
    file = File(c.filesDir, "history.json")
    try { val a = JSONArray(file.readText()); for (i in 0 until a.length()) { val x = a.getJSONObject(i); val w = Watched(x.getString("k"), x.getString("t"), x.optString("s"), x.optDouble("p", 0.0), x.optDouble("d", 0.0), x.optLong("w"), x.optBoolean("n"), x.optString("m").ifEmpty { null }); m[w.key] = w } } catch (_: Exception) {}
  }
  fun get(k: String) = m[k]
  /** Where this will continue, from 0 to 1. */
  fun at(k: String): Double = m[k]?.takeIf { Settings.b("resume") && !it.seen && it.pos > 20 && it.dur > 0 }?.let { it.pos / it.dur } ?: 0.0
  fun put(w: Watched) { m[w.key] = w; save() }
  fun remove(k: String) { m.remove(k); save() }
  fun clear() { m.clear(); save() }
  fun recent() = m.values.sortedByDescending { it.time }
  private fun save() { val a = JSONArray(); for (w in recent().take(400)) a.put(JSONObject().put("k", w.key).put("t", w.title).put("s", w.sub).put("p", w.pos).put("d", w.dur).put("w", w.time).put("n", w.seen).put("m", w.torrent ?: "")); write(file, a.toString()) }
}

/** What the player should open. */
data class PlayItem(val key: String, val url: String, val name: String, val title: String, val sub: String, val folder: String? = null, val torrent: Opened? = null, val fileIndex: Int = -1)
object Now { var item: PlayItem? = null }
