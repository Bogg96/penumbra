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
  override fun onCreate() { super.onCreate(); me = this; Settings.load(this); History.load(this); Seen.load(this); Ui.load(this) }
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
    "matchRate" to true, "hwdec" to true, "passthrough" to false, "night" to false, "fill" to false, "resume" to true, "autoNext" to true, "updates" to true, "keepTorrents" to false, "upload" to 500, "enhance" to "off", "denoise" to false, "gamut-mapping-mode" to "perceptual", "seek" to 5, "bold" to false, "overrideAss" to false, "subFont" to "sans-serif", "audioLang" to "", "volume" to 100, "deband" to false, "scale" to "ewa_lanczossharp", "dscale" to "mitchell", "tone-mapping" to "spline", "deinterlace" to "auto", "tapPause" to false, "opensubtitles" to true, "gestdown" to true, "yify" to false, "subdl" to true, "subsro" to true, "key_subdl" to "", "key_subsro" to "",
    // Anime has its own picture settings: `look` says which ones are in use, the other set waits in lookFilm or lookAnime. `shows` is what was corrected by hand.
    "skip" to "button", "tick" to true, "animeAuto" to true, "animeSound" to "ja", "look" to "film", "lookFilm" to "", "lookAnime" to "", "shows" to "{}")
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

/** Films, series and anime that were seen, or are not wanted. The same format as list.json in the Windows version. */
object Seen {
  private lateinit var file: File; private var items = LinkedHashMap<String, JSONObject>(); private var no = LinkedHashMap<String, String>(); private var imported = false
  fun load(c: Context) { file = File(c.filesDir, "list.json"); try { val o = JSONObject(file.readText()); o.getJSONObject("items").let { m -> for (k in m.keys()) items[k] = m.getJSONObject(k) }; o.getJSONObject("no").let { m -> for (k in m.keys()) no[k] = m.getString(k) }; imported = o.optBoolean("imported") } catch (_: Exception) { } }
  private fun save() = write(file, JSONObject().put("items", JSONObject(items as Map<*, *>)).put("no", JSONObject(no as Map<*, *>)).put("imported", imported).toString())
  fun all(): List<JSONObject> = items.values.sortedByDescending { it.optLong("when") }
  fun portable() = JSONObject().put("format","penumbra-lists").put("version",1)
    .put("items",JSONObject(items as Map<*,*>)).put("no",JSONObject(no as Map<*,*>)).toString()

  suspend fun restore(raw:String) {
    val source=JSONObject(raw)
    val before=portable()
    val merged=Core.mergeLists(JSONObject(before),source)
    check(before==portable()) { "Lists changed during import. Please try again." }
    val m=merged.getJSONObject("items")
    val n=merged.getJSONObject("no")
    val nextItems=LinkedHashMap<String,JSONObject>()
    val nextNo=LinkedHashMap<String,String>()
    for(k in m.keys()) nextItems[k]=m.getJSONObject(k)
    for(k in n.keys()) nextNo[k]=n.getString(k)
    val temp=File(file.path+".import")
    temp.writeText(merged.put("imported",imported).toString())
    check(temp.renameTo(file)) { "Could not save lists" }
    items=nextItems
    no=nextNo
  }
  fun hidden(): List<String> = no.keys.toList()
  fun state(id: String): String = items[id]?.optString("state") ?: if (id in no) "no" else ""
  private fun put(i: JSONObject, state: String, season: Any? = null, episode: Any? = null, at: Long = System.currentTimeMillis(), by: String = "hand"): Boolean {
    val id = i.getString("id"); val old = items[id]; if (state == "started" && old?.optString("state") == "seen") return false; no.remove(id); val o = JSONObject(); for (k in listOf("id", "kind", "title", "year", "rating", "genres", "people", "poster", "link")) o.put(k, i.opt(k))
    items[id] = o.put("state", state).put("when", at).put("season", season ?: old?.opt("season")).put("episode", episode ?: old?.opt("episode")).put("by", by); return true
  }
  /** `state` is seen, started, no (not for me) or empty (off the list). */
  suspend fun mark(i: JSONObject, state: String) {
    val id = i.getString("id"); when (state) { "no" -> { items.remove(id); no[id] = i.optString("title") }; "" -> { items.remove(id); no.remove(id) }; else -> { put(i, state); if ((i.optJSONArray("genres")?.length() ?: 0) == 0 || (i.optJSONArray("people")?.length() ?: 0) == 0) try { val f = Core.full(i); if (state(id) == state) put(f, state) } catch (e: Exception) { Log.w(TAG, "seen", e) } } }; save()
  }
  fun showAgain() { no.clear(); save() }
  /** Ticks a video that was watched to the end, if it can be recognised without doubt. Gives its title when it is new on the list. */
  suspend fun finished(name: String, anime: Boolean, minutes: Double, at: Long = System.currentTimeMillis()): String? {
    if (!Settings.b("tick")) return null; val r = try { Core.finished(name, anime, minutes) } catch (e: Exception) { Log.w(TAG, "tick", e); null } ?: return null; val i = r.getJSONObject("item"); val id = i.getString("id"); if (id in no) return null; val had = state(id); val st = r.getString("state")
    if (!put(i, st, r.opt("season")?.takeIf { it != JSONObject.NULL }, r.opt("episode")?.takeIf { it != JSONObject.NULL }, at, "player")) return null; save(); Log.i(TAG, "ticked: ${i.optString("title")} $st"); return if (st == "seen" && had != "seen") i.optString("title") else null
  }
  /** Once: what was finished before this list existed. */
  suspend fun import(done: () -> Unit) {
    if (imported) return; imported = true; val l = History.recent().filter { it.seen && it.key.startsWith("/") }.take(100); for (w in l.sortedBy { it.time }) { finished(File(w.key).name, false, w.dur / 60, w.time); kotlinx.coroutines.delay(700) }; save(); if (l.isNotEmpty()) done()
  }
}

/** What the player should open. */
data class PlayItem(val key: String, val url: String, val name: String, val title: String, val sub: String, val folder: String? = null, val torrent: Opened? = null, val fileIndex: Int = -1)
object Now { var item: PlayItem? = null }
