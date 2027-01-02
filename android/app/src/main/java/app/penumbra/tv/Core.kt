package app.penumbra.tv

import android.util.Base64
import com.dokar.quickjs.QuickJs
import com.dokar.quickjs.binding.asyncFunction
import com.dokar.quickjs.binding.function
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.nio.ByteBuffer
import java.nio.charset.Charset
import java.nio.charset.CodingErrorAction

data class Label(val title: String, val sub: String, val tags: List<String>, val season: Int?, val episode: Int?)
data class Subtitle(val json: JSONObject) { val lang = json.optString("langName"); val code = json.optString("lang"); val release = json.optString("release").ifBlank { json.optString("file") }.lines().first(); val score = json.optInt("score"); val source = json.optString("sourceName") }
data class Found(val confident: Boolean, val title: String, val query: JSONObject, val subs: List<Subtitle>, val errors: List<String>)

/** Runs the film-name and subtitle code that the Windows version uses (assets/core.js, built from windows/). */
object Core {
  private var js: QuickJs? = null; private val lock = Mutex(); private var result = ""
  private val cache = HashMap<String, Label>()

  private fun b64(s: String) = Base64.decode(s, Base64.NO_WRAP)
  private suspend fun call(fn: String, vararg a: Any?): Any? = withContext(Dispatchers.Default) { lock.withLock {
    val q = js ?: QuickJs.create(Dispatchers.Default).also { k ->
      k.function("host_text") { x -> text(b64(x[0] as String), x[1] as String, x[2] as Boolean) }
      k.function("host_write") { x -> val f = File(x[0] as String); f.parentFile?.mkdirs(); f.writeText(x[1] as String); true }
      k.function("host_done") { x -> result = x[1] as String; true }
      k.asyncFunction("host_fetch") { x -> withContext(Dispatchers.IO) { fetch(x[0] as String, JSONObject(x[1] as String), (x[2] as Number).toInt(), x.getOrNull(3) as? String ?: "") } }
      k.asyncFunction("host_wait") { x -> kotlinx.coroutines.delay((x[0] as Number).toLong()); true }
      k.evaluate<Any?>(App.me.assets.open("core.js").reader().readText() + "\n;null"); js = k
    }
    result = ""; q.evaluate<Any?>("globalThis.penumbra('1', ${JSONObject.quote(fn)}, ${JSONObject.quote(JSONArray(a.toList()).toString())}).then(() => null)")
    val r = JSONObject(result.ifEmpty { "{\"err\":\"no answer\"}" }); if (r.has("err")) throw Exception(r.getString("err")); r.opt("ok")
  } }

  private fun text(b: ByteArray, enc: String, strict: Boolean): String? = try {
    val d = Charset.forName(enc).newDecoder(); val a = if (strict) CodingErrorAction.REPORT else CodingErrorAction.REPLACE; d.onMalformedInput(a).onUnmappableCharacter(a).decode(ByteBuffer.wrap(b)).toString()
  } catch (_: Exception) { null }

  private fun fetch(u: String, h: JSONObject, ms: Int, body: String): String = try {
    val c = URL(u).openConnection() as HttpURLConnection; c.connectTimeout = ms; c.readTimeout = ms; c.setRequestProperty("User-Agent", "Penumbra/1.0"); for (k in h.keys()) c.setRequestProperty(k, h.getString(k))
    if (body.isNotEmpty()) { c.requestMethod = "POST"; c.doOutput = true; c.outputStream.use { it.write(body.toByteArray()) } }
    val s = c.responseCode; val d = (if (s < 400) c.inputStream else c.errorStream)?.use { it.readBytes() } ?: ByteArray(0); JSONObject().put("status", s).put("body", Base64.encodeToString(d, Base64.NO_WRAP)).toString()
  } catch (e: Exception) { JSONObject().put("error", e.message ?: e.javaClass.simpleName).toString() }

  suspend fun labels(names: List<String>): List<Label> {
    val need = names.filter { it !in cache }.distinct()
    if (need.isNotEmpty()) { try { val r = call("labels", JSONArray(need)) as JSONArray; need.forEachIndexed { i, n -> val x = r.getJSONObject(i); val t = x.getJSONArray("tags"); cache[n] = Label(x.getString("title"), x.getString("sub"), List(t.length()) { j -> t.getString(j) }, if (x.isNull("season")) null else x.getInt("season"), if (x.isNull("episode")) null else x.getInt("episode")) } } catch (e: Exception) { android.util.Log.w(TAG, "names", e) } }
    return names.map { cache[it] ?: Label(it, "", emptyList(), null, null) }
  }
  suspend fun mergeLists(local:JSONObject,source:JSONObject) = call("mergeLists",local,source) as JSONObject
  suspend fun torrents(source:String, query:String, pick:JSONObject) = call("episodeSearch",source,query,pick) as JSONArray
  suspend fun episodeFiles(files:JSONArray,pick:JSONObject) = call("episodeFiles",files,pick) as JSONObject
  suspend fun discover(o: JSONObject): JSONObject = call("discover", o) as JSONObject
  suspend fun full(i: JSONObject): JSONObject = call("full", i) as JSONObject
  suspend fun genres(): JSONObject = call("genres") as JSONObject
  /** What a finished video was: the title, and whether the whole series is done. Null when in doubt. */
  suspend fun finished(file: String, anime: Boolean, minutes: Double): JSONObject? = call("finished", JSONObject().put("file", file).put("anime", anime).put("minutes", minutes)) as? JSONObject
  /** Is this anime, which tracks fit, and which parts are named as opening or ending. */
  suspend fun look(o: JSONObject): JSONObject = call("look", o) as JSONObject
  suspend fun langs(): Map<String, String> { val o = call("langs") as JSONObject; return o.keys().asSequence().associateWith { o.getString(it) } }
  suspend fun search(file: String, folder: String?, langs: List<String>, fps: Double?, over: JSONObject? = null): Found {
    val o = JSONObject().put("langs", JSONArray(langs)).put("keys", JSONObject().put("subdl",Settings.s("key_subdl")).put("subsro",Settings.s("key_subsro"))).put("sources", JSONObject().apply { for(key in listOf("opensubtitles","gestdown","yify","subdl","subsro")) put(key,Settings.b(key)) }); if (folder != null) o.put("folder", folder); if (fps != null && fps > 0) o.put("fps", fps); if (over != null) o.put("override", over)
    val r = call("search", file, o) as JSONObject; val s = r.getJSONArray("subs"); val e = r.getJSONArray("errors")
    return Found(r.optBoolean("confident"), r.optJSONObject("match")?.optString("title") ?: "", r.getJSONObject("query").put("file", file), List(s.length()) { Subtitle(s.getJSONObject(it)) }, List(e.length()) { e.getJSONObject(it).let { x -> x.getString("source") + ": " + x.getString("error") } })
  }
  suspend fun download(s: Subtitle, query: JSONObject, dest: String): String = (call("download", s.json, query, dest) as JSONObject).getString("file")
}
