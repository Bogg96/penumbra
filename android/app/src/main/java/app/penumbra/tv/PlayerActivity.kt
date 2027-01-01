package app.penumbra.tv

import android.app.Activity
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.util.Base64
import android.util.Log
import android.view.Gravity
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.Surface
import android.view.SurfaceHolder
import android.view.SurfaceView
import android.view.View
import android.view.WindowInsets
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import dev.jdtech.mpv.MPVLib
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.security.KeyStore
import java.security.cert.X509Certificate
import java.util.Locale

class Track(val id: Int, val type: String, val lang: String, val title: String, val codec: String, val external: Boolean, val selected: Boolean, val channels: String)

class PlayerActivity : Activity(), SurfaceHolder.Callback, MPVLib.EventObserver {
  private var mpv: MPVLib? = null
  private lateinit var item: PlayItem
  private lateinit var video: SurfaceView
  private lateinit var ctl: LinearLayout
  private lateinit var header: LinearLayout
  private lateinit var name: TextView
  private lateinit var info: TextView
  private lateinit var time: TextView
  private lateinit var remain: TextView
  private lateinit var bar: Bar
  private lateinit var buttons: LinearLayout
  private lateinit var side: ScrollView
  private lateinit var status: TextView
  private lateinit var subText: TextView
  private lateinit var nextBox: LinearLayout
  private lateinit var hint: TextView
  private var hintJob: Job? = null
  @Volatile private var pos = 0.0
  @Volatile private var dur = 0.0
  @Volatile private var fps = 0.0
  private var paused = false
  private var loaded = false
  private var gamma = ""
  private var tvOutput = false
  private var ended = false
  private var openPanel = ""
  private var found: Found? = null
  private var searching = false
  private var saved = 0L
  private var buffering = false
  private var animeMode = "fast"
  private var hideJob: Job? = null
  private var autoJob: Job? = null
  private var nextJob: Job? = null
  private var seekJob: Job? = null
  private var seekTo: Double? = null
  private var siblings: List<File> = emptyList()
  private var isAnime = false
  private var picked = false
  private var ticked = false
  private var episode = false
  private var marks = listOf<Mark>()
  private var skipped = HashSet<String>()
  private var last = -1.0
  private var here: Mark? = null
  private var undo: Pair<Mark, Long>? = null
  private var began = 0L
  private lateinit var skipBox: LinearLayout

  // ---------- setting up ----------
  override fun onConfigurationChanged(c: android.content.res.Configuration) {
    super.onConfigurationChanged(c)
    side.layoutParams=side.layoutParams.apply { width=minOf(dp(430),dp(c.screenWidthDp)) }
    nextBox.layoutParams=nextBox.layoutParams.apply { width=minOf(dp(380),dp(c.screenWidthDp-24)) }
  }
  override fun onCreate(b: Bundle?) {
    super.onCreate(b)
    item = Now.item ?: run { finish(); return }
    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    video = SurfaceView(this)
    subText = text("", 25f, Color.WHITE, Ui.semi).apply { gravity = Gravity.CENTER; setShadowLayer(6f, 0f, 1f, Color.BLACK) }
    status = text("", 17f, Color.WHITE).apply { gravity = Gravity.CENTER; setPadding(dp(18), dp(12), dp(18), dp(12)); background = Ui.round(0xC011141A.toInt(), dp(8).toFloat()); visibility = View.GONE }
    name = text("", 25f, Color.WHITE, Ui.wide, 1); info = text("", 15f, Ui.DIM, lines = 1); time = text("0:00", 15.5f, Color.WHITE); remain = text("", 15.5f, Ui.DIM); bar = Bar(this)
    header = col(this) { background = GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, intArrayOf(0xD0000000.toInt(), 0)); setPadding(dp(16),dp(12),dp(16),dp(24)); addView(name); addView(info, lp(FILL, WRAP, t = dp(5))) }
    buttons = row(this)
    bar.setOnTouchListener { v,e -> if(e.action == MotionEvent.ACTION_UP && dur>0) { val target=dur*(e.x/v.width).coerceIn(0f,1f); tell { it.command(arrayOf("seek",target.toString(),"absolute")) }; later() }; true }
    ctl = col(this) {
      background = GradientDrawable(GradientDrawable.Orientation.BOTTOM_TOP, intArrayOf(0xE8000000.toInt(), 0)); setPadding(dp(14), dp(36), dp(14), dp(18))
      addView(row(context) { addView(time); addView(FrameLayout(context).apply { addView(bar,FrameLayout.LayoutParams(FILL,dp(6),Gravity.CENTER)); setOnTouchListener { _,e -> bar.dispatchTouchEvent(e) } }, lp(0, dp(40), 1f, l = dp(12), r = dp(12))); addView(remain) }); addView(android.widget.HorizontalScrollView(context).apply { addView(buttons) }, lp(FILL, WRAP, t = dp(16)))
    }
    side = ScrollView(this).apply { setBackgroundColor(0xF411141A.toInt()); isVerticalScrollBarEnabled = false; visibility = View.GONE; setPadding(dp(16), dp(26), dp(16), dp(20)); clipToPadding = false }
    skipBox = row(this) { visibility = View.GONE }
    hint = text("", 15.5f, Color.WHITE).apply { setPadding(dp(16), dp(10), dp(16), dp(10)); background = Ui.round(0xE811141A.toInt(), dp(8).toFloat()); visibility = View.GONE }
    nextBox = col(this) { visibility = View.GONE; background = Ui.round(0xF011141A.toInt(), dp(10).toFloat()); setPadding(dp(20), dp(16), dp(20), dp(16)) }
    setContentView(FrameLayout(this).apply {
      setBackgroundColor(Color.BLACK); addView(video, FrameLayout.LayoutParams(FILL, FILL))
      addView(subText, FrameLayout.LayoutParams(FILL, WRAP, Gravity.BOTTOM).apply { setMargins(dp(90), 0, dp(90), dp(38)) })
      addView(header, FrameLayout.LayoutParams(FILL, WRAP, Gravity.TOP)); addView(ctl, FrameLayout.LayoutParams(FILL, WRAP, Gravity.BOTTOM)); addView(status, FrameLayout.LayoutParams(WRAP, WRAP, Gravity.CENTER)); addView(hint, FrameLayout.LayoutParams(WRAP, WRAP, Gravity.TOP or Gravity.CENTER_HORIZONTAL).apply { topMargin = dp(34) })
      addView(skipBox, FrameLayout.LayoutParams(WRAP, WRAP, Gravity.BOTTOM or Gravity.END).apply { setMargins(0, 0, dp(48), dp(56)) })
      addView(nextBox, FrameLayout.LayoutParams(minOf(dp(380),resources.displayMetrics.widthPixels-dp(24)), WRAP, Gravity.BOTTOM or Gravity.END).apply { setMargins(0,0,dp(12),dp(16)) }); addView(side, FrameLayout.LayoutParams(minOf(dp(430),resources.displayMetrics.widthPixels), FILL, Gravity.END))
    })
    if (Build.VERSION.SDK_INT >= 30) window.insetsController?.hide(WindowInsets.Type.systemBars())
    else { @Suppress("DEPRECATION") window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or View.SYSTEM_UI_FLAG_LAYOUT_STABLE }
    video.isFocusable=false
    fun controls() { if(openPanel.isNotEmpty()) closePanel() else if(ctl.visibility==View.VISIBLE) hide() else show() }
    video.setOnClickListener { controls() }
    val gestures=android.view.GestureDetector(this,object:android.view.GestureDetector.SimpleOnGestureListener() {
      override fun onDown(e:MotionEvent)=true
      override fun onSingleTapConfirmed(e:MotionEvent):Boolean {
        if(openPanel.isEmpty() && Settings.b("tapPause")) toggle() else video.performClick()
        return true
      }
      override fun onDoubleTap(e:MotionEvent):Boolean {
        when { openPanel.isNotEmpty()->closePanel(); e.x<video.width*.33f->seek(-1,0); e.x>video.width*.67f->seek(1,0); else->controls() }
        return true
      }
    })
    video.setOnTouchListener { _,e -> gestures.onTouchEvent(e); true }
    startEngine(); video.holder.addCallback(this); say("Opening"); drawTitle(); drawButtons(); show()
    App.scope.launch { while (!isDestroyed) { delay(1000); tick() } }
  }
  private fun opt(k: String, v: String) { val r = mpv!!.setOptionString(k, v); if (r < 0) Log.w(TAG, "option $k=$v: $r") }
  // The engine can be busy for seconds on a slow box, so everything that waits for it runs on this thread, in order.
  private val engine = java.util.concurrent.Executors.newSingleThreadExecutor()
  private fun tell(f: (MPVLib) -> Unit) { val m = mpv ?: return; engine.execute { try { f(m) } catch (e: Exception) { Log.w(TAG, "engine", e) } } }
  private fun set(k: String, v: String) = tell { it.setPropertyString(k, v) }
  private fun pause(on: Boolean) = tell { it.setPropertyBoolean("pause", on) }
  private fun decoder() = if (Settings.b("hwdec")) "mediacodec,mediacodec-copy" else "no"
  private fun startEngine() {
    val m = MPVLib.create(applicationContext) ?: run { Sheet(this, "The player could not start").buttons("Close" to { finish() }).show(); return }
    mpv = m; val d = prepare()
    opt("config", "yes"); opt("config-dir", d.path); opt("load-scripts", "no"); opt("osc", "no"); opt("input-default-bindings", "no"); opt("profile", "fast")
    opt("vo", "gpu-next"); opt("gpu-context", "android"); opt("opengl-es", "yes"); opt("hwdec", decoder()); opt("hwdec-codecs", "h264,hevc,mpeg4,mpeg2video,vp8,vp9,av1"); opt("ao", "audiotrack,opensles")
    opt("tls-verify", "yes"); opt("tls-ca-file", File(d, "ca.pem").path); opt("cache", "yes"); opt("demuxer-max-bytes", "96MiB"); opt("demuxer-max-back-bytes", "32MiB"); opt("network-timeout", "120")
    opt("force-window", "no"); opt("idle", "yes"); opt("keep-open", "yes"); opt("hr-seek", "yes"); opt("osd-level", "0")
    opt("sub-auto", "fuzzy"); opt("sub-file-paths", "Subs:subs:Subtitles:subtitles"); opt("slang", Settings.langs().joinToString(",")); opt("sub-ass-override", "scale"); opt("reset-on-next-file", "sub-delay,audio-delay,speed")
    if(Settings.s("audioLang").isNotBlank()) opt("alang",Settings.s("audioLang"))
    opt("volume",Settings.i("volume").toString())
    if (Settings.b("passthrough")) opt("audio-spdif", "ac3,eac3,dts-hd,truehd")
    m.requestLogMessages("warn"); m.addLogObserver(object : MPVLib.LogObserver { override fun logMessage(prefix: String, level: Int, text: String) { Log.i(TAG, "mpv $prefix: ${text.trim()}") } })
    m.init(); m.addObserver(this)
    for (p in listOf("time-pos", "duration", "container-fps")) m.observeProperty(p, MPVLib.MpvFormat.MPV_FORMAT_DOUBLE)
    for (p in listOf("pause", "paused-for-cache", "eof-reached")) m.observeProperty(p, MPVLib.MpvFormat.MPV_FORMAT_FLAG)
    for (p in listOf("track-list/count", "cache-buffering-state")) m.observeProperty(p, MPVLib.MpvFormat.MPV_FORMAT_INT64)
    for (p in listOf("video-params/gamma", "sub-text", "sid", "aid")) m.observeProperty(p, MPVLib.MpvFormat.MPV_FORMAT_STRING)
    applyPicture(); applySubs(); applySound()
  }
  /** Puts shaders, a subtitle font and the TV's certificates where the engine can read them. */
  private fun prepare(): File {
    val d = File(filesDir, "mpv"); val stamp = File(d, "v" + packageManager.getPackageInfo(packageName, 0).lastUpdateTime); if (stamp.exists()) return d
    d.deleteRecursively(); File(d, "shaders").mkdirs()
    for (f in assets.list("shaders")!!) assets.open("shaders/$f").use { i -> File(d, "shaders/$f").outputStream().use { i.copyTo(it) } }
    for (f in listOf("Roboto-Medium.ttf", "Roboto-Regular.ttf", "NotoSans-Regular.ttf", "DroidSans.ttf")) { val x = File("/system/fonts/$f"); if (x.canRead()) { x.copyTo(File(d, "subfont.ttf"), true); break } }
    val ks = KeyStore.getInstance("AndroidCAStore"); ks.load(null)
    File(d, "ca.pem").printWriter().use { w -> for (a in ks.aliases()) { val c = ks.getCertificate(a) as? X509Certificate ?: continue; w.println("-----BEGIN CERTIFICATE-----\n" + Base64.encodeToString(c.encoded, Base64.DEFAULT).trim() + "\n-----END CERTIFICATE-----") } }
    stamp.createNewFile(); return d
  }
  override fun surfaceCreated(h: SurfaceHolder) { val s = h.surface; val vo = if (tvOutput) "mediacodec_embed" else "gpu-next"; tell { if (s.isValid) { it.attachSurface(s); it.setOptionString("force-window", "yes"); it.setPropertyString("vo", vo) } }; if (!loaded) load() }
  override fun surfaceChanged(h: SurfaceHolder, f: Int, w: Int, x: Int) { set("android-surface-size", "${w}x$x") }
  override fun surfaceDestroyed(h: SurfaceHolder) { val done = java.util.concurrent.CountDownLatch(1); tell { it.setPropertyString("vo", "null"); it.setOptionString("force-window", "no"); it.detachSurface(); done.countDown() }; if (mpv != null) done.await(700, java.util.concurrent.TimeUnit.MILLISECONDS) }
  private fun load() {
    if (mpv == null) return; loaded = true; ended = false; gamma = ""; found = null; pos = 0.0; dur = 0.0; isAnime = false; episode = false; ticked = false; marks = emptyList(); skipped = HashSet(); last = -1.0; here = null; undo = null; skipBox.visibility = View.GONE; began = System.currentTimeMillis()
    // The engine keeps a chosen track number for the next video, where it can be another language.
    if (picked) { picked = false; set("aid", "auto"); set("sid", "auto") }
    val w = History.get(item.key); val at = if (Settings.b("resume") && w != null && !w.seen && w.pos > 20) w.pos - 2 else 0.0
    val url = item.url; tell { it.setOptionString("start", if (at > 0) String.format(Locale.ROOT, "%.2f", at) else "none"); it.command(arrayOf("loadfile", url)); it.setPropertyBoolean("pause", false) }
    siblings = if (item.key.startsWith("/")) File(item.key).parentFile?.let { Files.list(it).second } ?: emptyList() else emptyList()
  }
  override fun onStop() { save(); pause(true); super.onStop() }
  private val sender by lazy { TvSender(this) }
  override fun onDestroy() {
    sender.close()
    for (j in listOf(nextJob, autoJob, hideJob, seekJob)) j?.cancel(); val m = mpv; mpv = null
    val t = isFinishing && ::item.isInitialized && item.torrent != null; val me = this
    // Closing the engine can take a second on a slow box, so the screen does not wait for it.
    engine.execute { if (m != null) { m.removeObserver(me); m.destroy() }; if (t && !torrentAgain()) App.torrents.close() }; engine.shutdown(); super.onDestroy()
  }

  /** The same torrent may already be open again in a new player. */
  private fun torrentAgain() = Now.item !== item && Now.item?.torrent === item.torrent

  // ---------- news from the engine (these arrive on its own thread) ----------
  override fun event(id: Int) { App.ui { if (mpv != null) { if (id == MPVLib.MpvEvent.MPV_EVENT_FILE_LOADED) { onLoaded(); if (item.torrent != null) Log.i(TAG, "torrent: film opened after ${System.currentTimeMillis() - App.torrents.began} ms") }; if (id == MPVLib.MpvEvent.MPV_EVENT_PLAYBACK_RESTART) say("") } } }
  override fun eventEndFile(reason: Int, error: Int) { if (reason == MPVLib.MpvEndFileReason.MPV_END_FILE_REASON_ERROR) App.ui { if (mpv != null) { say(""); Sheet(this, "This video did not open").note("The file may be damaged, still incomplete, or not a video.").buttons("Close" to { finish() }).show() } } }
  override fun eventProperty(p: String) { if (p == "sub-text") App.ui { subText.text = "" } }
  override fun eventProperty(p: String, v: Long) { App.ui { if (mpv != null) { if (p == "track-list/count" && openPanel in listOf("subs", "sound")) drawPanel(); if (p == "cache-buffering-state" && buffering) say("Loading $v%") } } }
  override fun eventProperty(p: String, v: Double) { when (p) { "time-pos" -> pos = v; "duration" -> dur = v; "container-fps" -> { fps = v; App.ui { matchRate() } } } }
  override fun eventProperty(p: String, v: Boolean) { App.ui { if (mpv != null) when (p) {
    "pause" -> { paused = v; drawButtons(); if (v) window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) else { window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); later() } }
    "paused-for-cache" -> { buffering = v; say(if (v) "Loading" else "") }
    "eof-reached" -> if (v) onEnd()
  } } }
  override fun eventProperty(p: String, v: String) { App.ui { if (mpv != null) when (p) {
    "video-params/gamma" -> { gamma = v; chooseOutput(); drawButtons() }
    "sub-text" -> if (tvOutput) subText.text = v
    "sid", "aid" -> if (openPanel in listOf("subs", "sound")) drawPanel()
  } } }

  private fun onLoaded() { tell { it.setOptionString("start", "none") }; drawTitle(); drawButtons(); recognise(); if (Settings.b("subAuto")) autoSubs() }
  // ---------- series and anime ----------
  private fun recognise() { val me = item; tell { m ->
    val n = m.getPropertyInt("track-list/count") ?: 0; val t = JSONArray(); for (i in 0 until n) { val g = { k: String -> m.getPropertyString("track-list/$i/$k") ?: "" }; t.put(JSONObject().put("type", g("type")).put("id", g("id").toIntOrNull() ?: 0).put("lang", g("lang")).put("title", g("title")).put("codec", g("codec")).put("external", g("external") == "yes").put("selected", g("selected") == "yes").put("default", g("default") == "yes").put("forced", g("forced") == "yes").also { x -> m.getPropertyString("track-list/$i/metadata/by-key/NUMBER_OF_FRAMES")?.toIntOrNull()?.let { l -> x.put("lines", l) } }) }
    val c = m.getPropertyInt("chapter-list/count") ?: 0; val h = JSONArray(); for (i in 0 until c) h.put(JSONObject().put("time", m.getPropertyString("chapter-list/$i/time")?.toDoubleOrNull() ?: 0.0).put("title", m.getPropertyString("chapter-list/$i/title") ?: "")); val d = m.getPropertyDouble("duration") ?: 0.0
    App.ui { App.scope.launch { if (item === me) understand(me, t, h, d) } }
  } }
  private suspend fun understand(me: PlayItem, t: JSONArray, h: JSONArray, d: Double) {
    val r = try { Core.look(JSONObject().put("file", me.name).put("folder", if (me.key.startsWith("/")) File(me.key).parent ?: "" else me.folder ?: "").put("tracks", t).put("chapters", h).put("duration", d).put("known", Settings.show(me.title) ?: JSONObject.NULL).put("sound", Settings.s("animeSound")).put("langs", JSONArray(Settings.langs())).put("files", JSONArray(siblings.map { it.name }))) } catch (e: Exception) { Log.w(TAG, "look", e); return }
    if (item !== me || mpv == null) return; isAnime = r.getBoolean("anime"); episode = r.getBoolean("episode"); if (Settings.look(if (isAnime && Settings.b("animeAuto")) "anime" else "film")) { applyPicture(); drawButtons(); if (openPanel == "picture") drawPanel() }
    val a = r.getInt("aid"); val s = r.getInt("sid"); if (a > 0) { picked = true; set("aid", "$a") }; if (s > 0) { picked = true; set("sid", "$s") }; Log.i(TAG, "anime: $isAnime, sound $a, subtitle $s")
    val m = r.getJSONArray("marks"); marks = if (Settings.s("skip") == "off") emptyList() else List(m.length()) { m.getJSONObject(it).let { x -> Mark(x.getString("kind"), x.getDouble("a"), x.getDouble("b"), true) } }
    val near = r.getJSONArray("near").let { l -> List(l.length()) { i -> l.getString(i) } }.mapNotNull { n -> siblings.firstOrNull { it.name == n } }; if (Settings.s("skip") == "off" || near.isEmpty() || d < 300 || d > 5400 || marks.any { it.kind == "opening" }) return
    val lang = (0 until t.length()).map { t.getJSONObject(it) }.firstOrNull { it.getString("type") == "audio" && if (a > 0) it.getInt("id") == a else it.getBoolean("selected") }?.getString("lang") ?: ""; val named = marks
    // After the first seconds, so that the film itself starts without company.
    Thread { Thread.sleep(3000); try { Skips.find(applicationContext, File(me.key), d, lang, near, { item === me && mpv != null }) { l -> App.ui { if (item === me) marks = named + l.filter { x -> named.none { it.kind == x.kind } } } } } catch (e: Exception) { Log.w(TAG, "openings", e) } }.apply { priority = Thread.MIN_PRIORITY }.start()
  }
  private fun skip(m: Mark) { skipped += m.kind; val n = next(); if (m.kind == "ending" && dur - m.b < 12 && n != null) { ended = true; play(n.first) } else jump(minOf(m.b, dur - 1)); here = null; drawSkip() }
  private fun jump(t: Double) { pos = t; last = t; tell { it.command(arrayOf("seek", String.format(Locale.ROOT, "%.2f", t), "absolute")) } }
  private fun checkSkip() {
    val t = pos; val p = last; last = t; if (dur <= 0 || paused || ended) return; val now = marks.firstOrNull { t >= it.a - .1 && t < it.b - 3 && !(dur - it.b < 1 && !Settings.b("autoNext")) }
    if (Settings.s("skip") == "auto" && episode && now != null && now.kind in listOf("opening", "ending") && now.kind !in skipped) {
      // Only when the film runs into it by itself. Whoever goes back to an opening wants to see it.
      val ran = if (p < 0) t < 5 else p <= now.a + .6 && t - p < 2.5; val late = !now.named && t - now.a < 40 && System.currentTimeMillis() - began < 90000
      if (ran || late) { skip(now); undo = now to System.currentTimeMillis() + 8000; drawSkip(); return }; skipped += now.kind
    }
    if (undo?.let { System.currentTimeMillis() > it.second } == true) undo = null; val was = here; here = now; if (was?.kind != now?.kind && ctl.visibility == View.VISIBLE) drawButtons(); drawSkip()
  }
  /** The button in the corner. The OK key presses it while the other buttons are hidden. */
  private fun skipAction(): Pair<String, () -> Unit>? { val u = undo?.first; if (u != null) return "Watch the ${u.kind}" to { undo = null; jump(u.a); drawSkip() }; val h = here ?: return null; return if (pos - h.a < 15) "Skip ${h.kind}" to { skip(h) } else null }
  private fun drawSkip() {
    val x = if (openPanel.isEmpty() && ctl.visibility != View.VISIBLE && nextBox.visibility != View.VISIBLE) skipAction() else null; if (x == null) { skipBox.visibility = View.GONE; return }
    if (skipBox.visibility != View.VISIBLE) Log.i(TAG, "skip: offered ${x.first} at ${pos.toInt()} s")
    if (skipBox.tag != x.first) { skipBox.tag = x.first; skipBox.removeAllViews(); skipBox.addView(pill(x.first) { skipAction()?.second?.invoke() }.apply { isFocusable = false; background = Ui.round(Ui.FLARE, dp(6).toFloat()); (getChildAt(0) as TextView).setTextColor(Ui.INK) }) }; skipBox.visibility = View.VISIBLE
  }

  private fun onEnd() {
    if (ended || !loaded || dur <= 0) return; ended = true; save(true)
    val n = next(); if (n == null || !Settings.b("autoNext")) { finish(); return }
    nextJob = App.scope.launch {
      val l = Core.labels(listOf(n.second))[0]; val s = text("", 15f, Ui.DIM); val go = pill("Play now", R.drawable.i_play, true) { nextJob?.cancel(); play(n.first) }
      nextBox.removeAllViews(); nextBox.addView(text(listOf(l.title, l.sub.replaceFirstChar { it.lowercase() }).filter { it.isNotEmpty() }.joinToString(", "), 18f, Color.WHITE, Ui.semi, 2)); nextBox.addView(s, lp(WRAP, WRAP, t = dp(5)))
      nextBox.addView(row(this@PlayerActivity) { addView(go); addView(pill("Stop") { nextJob?.cancel(); finish() }, lp(WRAP, WRAP, l = dp(10))) }, lp(FILL, WRAP, t = dp(14)))
      if (openPanel.isNotEmpty()) closePanel(); hide(); nextBox.visibility = View.VISIBLE; go.requestFocus(); for (i in 8 downTo 1) { s.text = "Starts in $i"; delay(1000) }; play(n.first)
    }
  }
  /** The next (or previous) episode: how to open it, and its file name. */
  private fun next(step: Int = 1): Pair<suspend () -> PlayItem, String>? {
    val t = item.torrent
    if (t != null) {
      val f = t.files.getOrNull(t.files.indexOfFirst { it.index == item.fileIndex } + step) ?: return null
      val open: suspend () -> PlayItem = { val n = Core.labels(listOf(f.name))[0]; PlayItem("torrent:${t.hash}:${f.index}", withContext(Dispatchers.IO) { App.torrents.stream(t, f) }, f.name, n.title, n.sub, t.name, t, f.index) }
      return open to f.name
    }
    val i = siblings.indexOfFirst { it.path == item.key }; if (i < 0) return null; val f = siblings.getOrNull(i + step) ?: return null
    val open: suspend () -> PlayItem = { val n = Core.labels(listOf(f.name))[0]; PlayItem(f.path, f.path, f.name, n.title, n.sub, f.parentFile?.name) }
    return open to f.name
  }
  private fun play(f: suspend () -> PlayItem) { App.scope.launch {
    save(ended); nextBox.visibility = View.GONE
    try { item = f(); Now.item = item; if (tvOutput) { tvOutput = false; subText.text = ""; set("hwdec", decoder()); set("vo", "gpu-next") }; say("Opening"); drawTitle(); load(); show() } catch (e: Exception) { (this@PlayerActivity as android.content.Context).toast(e.message ?: "It did not start"); finish() }
  } }
  private fun save(done: Boolean = false) {
    if (!loaded || dur < 90 || pos <= 0) return; val seen = done || pos / dur > .95
    History.put(Watched(item.key, item.title, item.sub, if (seen) 0.0 else pos, dur, System.currentTimeMillis(), seen, item.torrent?.source)); saved = System.currentTimeMillis()
    if (seen && !ticked) { ticked = true; val n = item.name; val a = isAnime; val m = dur / 60; App.scope.launch { Seen.finished(n, a, m)?.let { if (!isDestroyed) toast("$it is on your Watched list") } } }
  }
  private fun toast(s: String) { hint.text = s; hint.visibility = View.VISIBLE; hintJob?.cancel(); hintJob = App.scope.launch { delay(3500); hint.visibility = View.GONE } }
  private fun say(s: String) { status.text = s; status.visibility = if (s.isEmpty()) View.GONE else View.VISIBLE }
  private suspend fun tick() {
    if (mpv == null) return; checkSkip(); if (System.currentTimeMillis() - saved > 10000 && !paused && !ended) save()
    val s = if (item.torrent != null && (ctl.visibility == View.VISIBLE || status.visibility == View.VISIBLE)) withContext(Dispatchers.IO) { App.torrents.state() } else null; val line = s?.let { "${bytes(it.speed.toLong())}/s from ${it.peers} people" }
    if (ctl.visibility == View.VISIBLE && seekTo == null) { time.text = hms(pos); remain.text = if (dur > 0) "−" + hms(dur - pos) else ""; bar.part = if (dur > 0) (pos / dur).toFloat() else 0f; if (line != null) info.text = listOf(item.sub, line).filter { it.isNotEmpty() }.joinToString("  ") }
    if (line != null && status.visibility == View.VISIBLE && pos == 0.0) say("Opening, $line")
  }

  // ---------- picture ----------
  private fun isHdr() = gamma == "pq" || gamma == "hlg"
  @Suppress("DEPRECATION") private fun tvHdr(): Boolean { val d = if (Build.VERSION.SDK_INT >= 30) display else windowManager.defaultDisplay; return d?.hdrCapabilities?.supportedHdrTypes?.isNotEmpty() == true }
  /** HDR films go straight from the video chip to the TV, because only that path carries real HDR on Android. */
  private fun chooseOutput() {
    if (mpv == null || gamma.isEmpty()) return; val want = isHdr() && Settings.s("hdr") == "tv" && tvHdr() && Settings.b("hwdec"); if (want == tvOutput) return
    tvOutput = want; Log.i(TAG, "output: " + if (want) "TV HDR" else "engine")
    if (want) { set("hwdec", "mediacodec"); set("vo", "mediacodec_embed") } else { subText.text = ""; set("hwdec", decoder()); set("vo", "gpu-next") }
  }
  private fun matchRate() {
    if (!Settings.b("matchRate") || fps < 10 || Build.VERSION.SDK_INT < 30) return; val s = video.holder.surface ?: return; if (!s.isValid) return
    try { if (Build.VERSION.SDK_INT >= 31) s.setFrameRate(fps.toFloat(), Surface.FRAME_RATE_COMPATIBILITY_FIXED_SOURCE, Surface.CHANGE_FRAME_RATE_ALWAYS) else s.setFrameRate(fps.toFloat(), Surface.FRAME_RATE_COMPATIBILITY_FIXED_SOURCE) } catch (e: Exception) { Log.w(TAG, "frame rate", e) }
  }
  private fun applyPicture() {
    for(key in listOf("tone-mapping","gamut-mapping-mode","scale","dscale","deinterlace")) set(key,Settings.s(key))
    set("deband",if(Settings.b("deband")) "yes" else "no")
    val a = "Anime4K_"; val ds = listOf(a + "AutoDownscalePre_x2", a + "AutoDownscalePre_x4"); val l = ArrayList<String>()
    if(Settings.b("denoise")) l+="nlmeans"
    when (Settings.s("anime")) {
      "off" -> when(Settings.s("enhance")) {
        "film" -> { l+="FSRCNNX_x2_8-0-4-1"; l+="adaptive-sharpen" }
        "artcnn" -> l+="ArtCNN_C4F16"
        "artcnnds" -> l+="ArtCNN_C4F16_DS"
      }
      "fast" -> { l += a + "Clamp_Highlights"; l += a + "Restore_CNN_S"; l += a + "Upscale_CNN_x2_S" }
      "good" -> { l += a + "Clamp_Highlights"; l += a + "Restore_CNN_M"; l += a + "Upscale_CNN_x2_M"; l += ds; l += a + "Upscale_CNN_x2_S" }
      "best" -> { l += a + "Clamp_Highlights"; l += a + "Restore_CNN_VL"; l += a + "Upscale_CNN_x2_VL"; l += ds; l += a + "Upscale_CNN_x2_M" }
    }
    if (Settings.d("vibrance") > 0) l += "vibrance"; if (Settings.d("sharpness") > 0) l += "sharpen"; if (Settings.d("black") > 0) l += "levels"
    set("glsl-shader-opts", "vibrance=${Settings.d("vibrance")},sharpness=${Settings.d("sharpness")},black_level=${Settings.d("black")}")
    set("glsl-shaders", l.joinToString(":") { File(filesDir, "mpv/shaders/$it.glsl").path })
    for (k in listOf("saturation", "contrast", "brightness", "gamma")) set(k, Settings.i(k).toString()); set("panscan", if (Settings.b("fill")) "1.0" else "0.0")
  }
  private fun applySubs() {
    set("sub-bold",if(Settings.b("bold")) "yes" else "no")
    set("sub-font",Settings.s("subFont"))
    set("sub-ass-override",if(Settings.b("overrideAss")) "force" else "scale")
    subText.setTypeface(android.graphics.Typeface.create(Settings.s("subFont"),if(Settings.b("bold")) 1 else 0))
    val box = Settings.b("subBox"); set("sub-font-size", Settings.i("subSize").toString()); set("sub-pos", Settings.i("subPos").toString()); set("sub-color", Settings.s("subColor")); set("sub-border-style", if (box) "background-box" else "outline-and-shadow"); set("sub-back-color", if (box) "#B0000000" else "#80000000")
    subText.textSize = Settings.i("subSize") * .55f; subText.translationY = -dp((100 - Settings.i("subPos")) * 5).toFloat(); try { subText.setTextColor(Color.parseColor(Settings.s("subColor"))) } catch (_: Exception) { }
  }
  private fun applySound() { set("af", if (Settings.b("night")) "lavfi=[dynaudnorm=f=300:g=21:p=0.85:m=6:s=12]" else "") }

  // ---------- subtitles ----------
  private fun tracks(type: String): List<Track> {
    val m = mpv ?: return emptyList(); val n = m.getPropertyInt("track-list/count") ?: 0
    return (0 until n).mapNotNull { i -> val g = { k: String -> m.getPropertyString("track-list/$i/$k") ?: "" }; if (g("type") != type) null else Track(g("id").toIntOrNull() ?: 0, type, g("lang"), g("title"), g("codec"), g("external") == "yes", g("selected") == "yes", g("demux-channel-count")) }
  }
  private val alias = mapOf("rum" to "ro", "ron" to "ro", "ger" to "de", "deu" to "de", "fre" to "fr", "fra" to "fr", "cze" to "cs", "ces" to "cs", "slo" to "sk", "slk" to "sk", "gre" to "el", "ell" to "el", "dut" to "nl", "nld" to "nl", "chi" to "zh", "zho" to "zh", "per" to "fa", "fas" to "fa", "pob" to "pt-br")
  private fun two(l: String): String { val x = l.lowercase().replace('_', '-'); alias[x]?.let { return it }; if (x == "pt-br") return x; val y = x.substringBefore('-'); if (y.length == 2) return y; return alias[y] ?: Locale.getISOLanguages().firstOrNull { c -> try { Locale(c).isO3Language == y } catch (_: Exception) { false } } ?: y }
  private fun langName(l: String) = if (l.isEmpty()) "Unknown language" else Locale(two(l).substringBefore('-')).getDisplayLanguage(Locale.ENGLISH).ifEmpty { l }
  private suspend fun search(): Found? {
    searching = true; if (openPanel == "subs") drawPanel()
    return try { Core.search(item.name, item.folder, Settings.langs(), fps.takeIf { it > 0 }).also { found = it } } catch (e: Exception) { Log.w(TAG, "subs", e); null } finally { searching = false; if (openPanel == "subs") drawPanel() }
  }
  private fun autoSubs() {
    autoJob?.cancel(); val first = Settings.langs().firstOrNull() ?: return; if (item.key.startsWith("http")) return; val me = item.key
    autoJob = App.scope.launch {
      delay(1500); if (mpv == null || item.key != me || dur < 600) return@launch; if (tracks("sub").any { two(it.lang) == first && !it.title.contains("forced", true) }) return@launch
      val f = search() ?: return@launch; if (item.key != me || !f.confident) return@launch; val s = f.subs.firstOrNull { it.code == first && it.score >= 45 } ?: return@launch
      if (add(s, f)) toast("${s.lang} subtitle found on ${s.source}")
    }
  }
  private suspend fun add(s: Subtitle, f: Found): Boolean = try {
    val file = Core.download(s, f.query, File(cacheDir, "subs/" + item.name.substringBeforeLast('.').take(100).replace('/', '_')).path); tell { it.command(arrayOf("sub-add", file, "select", s.source, s.code)) }; true
  } catch (e: Exception) { Log.w(TAG, "sub", e); toast("This subtitle did not download. Try another one."); false }

  // ---------- controls ----------
  private fun drawTitle() { name.text = item.title; info.text = item.sub }
  private fun drawButtons() {
    val had = buttons.focusedChild?.tag; buttons.removeAllViews()
    fun add(tag: String, s: String, i: Int, on: Boolean = false, f: () -> Unit) { val p = pill(s, i, on) { f(); later() }; p.tag = tag; if (s.isEmpty()) p.contentDescription = tag; buttons.addView(p, lp(WRAP, WRAP, r = dp(10))) }
    add("Play or pause", "", if (paused) R.drawable.i_play else R.drawable.i_pause) { toggle() }
    add("rotate","Rotate",0) {
      requestedOrientation=if(requestedOrientation==android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT || requestedOrientation==android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE) android.content.pm.ActivityInfo.SCREEN_ORIENTATION_FULL_USER else if(resources.configuration.orientation==android.content.res.Configuration.ORIENTATION_PORTRAIT)
        android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE else android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT
      toast(if(requestedOrientation==android.content.pm.ActivityInfo.SCREEN_ORIENTATION_FULL_USER) "Auto rotation" else "Orientation locked · tap Rotate again for auto")
    }
    add("cast", "Play on TV", R.drawable.i_link) { sender.choose(item.url,item.title,item.name) { pause(true) } }
    if (next(-1) != null) add("Previous", "", R.drawable.i_prev) { next(-1)?.let { play(it.first) } }; if (next() != null) add("Next", "", R.drawable.i_next) { next()?.let { play(it.first) } }
    here?.let { h -> add("skip", "Skip ${h.kind}", R.drawable.i_next, true) { skip(h); hide() } }
    add("subs", "Subtitles", R.drawable.i_subs) { panel("subs") }; add("sound", "Sound", R.drawable.i_audio) { panel("sound") }; add("picture", "Picture", R.drawable.i_picture) { panel("picture") }
    if (!tvOutput) add("anime", if (Settings.s("anime") == "off") "Anime4K off" else "Anime4K on", R.drawable.i_wand, Settings.s("anime") != "off") { anime() }
    if (had != null) buttons.findViewWithTag<View>(had)?.requestFocus()
  }
  private fun anime() {
    // With separate looks, switching Anime4K on or off says whether this series is anime, and Penumbra remembers that.
    val look = Settings.s("look") == "anime"; val on = Settings.s("anime") != "off"
    if (Settings.b("animeAuto") && !(look && !on)) { val yes = !look && !on; isAnime = yes; Settings.show(item.title, "anime", yes); if (!Settings.look(if (yes) "anime" else "film") && on) Settings["anime"] = "off"; if (yes && Settings.s("anime") == "off") Settings["anime"] = animeMode; applyPicture(); drawButtons(); toast(if (yes) "Anime look on for ${item.title}" else "Anime look off for ${item.title}"); return }
    val c = Settings.s("anime"); if (c != "off") { animeMode = c; Settings["anime"] = "off" } else Settings["anime"] = animeMode; applyPicture(); drawButtons()
  }
  private fun toggle() { if (!ended) pause(!paused) }
  /** Lifts subtitles above the buttons while those are visible. */
  private fun lift(up: Boolean) { val p = Settings.i("subPos"); set("sub-pos", (if (up) minOf(p, 76) else p).toString()); subText.translationY = -dp((100 - (if (up) minOf(p, 76) else p)) * 5).toFloat() }
  private fun show() { lift(true); ctl.visibility = View.VISIBLE; header.visibility = View.VISIBLE; skipBox.visibility = View.GONE; drawButtons(); App.scope.launch { tick() }; if (openPanel.isEmpty() && buttons.focusedChild == null) buttons.getChildAt(0)?.requestFocus(); later() }
  private fun hide() { if (openPanel.isNotEmpty()) return; if (ctl.visibility == View.VISIBLE) lift(false); ctl.visibility = View.GONE; header.visibility = View.GONE }
  private fun later() { hideJob?.cancel(); hideJob = App.scope.launch { delay(5000); if (!paused && openPanel.isEmpty() && status.visibility != View.VISIBLE) hide() } }
  private fun seek(dir: Int, repeat: Int) {
    if (dur <= 0) return; val step = Settings.i("seek") * when { repeat > 25 -> 12; repeat > 10 -> 6; repeat > 3 -> 2; else -> 1 }; val t = ((seekTo ?: pos) + dir * step).coerceIn(0.0, maxOf(0.0, dur - 3)); seekTo = t
    ctl.visibility = View.VISIBLE; header.visibility = View.VISIBLE; time.text = hms(t); remain.text = "−" + hms(dur - t); bar.part = (t / dur).toFloat(); later()
    seekJob?.cancel(); seekJob = App.scope.launch { delay(if (repeat > 0) 350 else 180); pos = t; tell { it.command(arrayOf("seek", String.format(Locale.ROOT, "%.2f", t), "absolute")) }; delay(500); seekTo = null }
  }

  // ---------- side panel ----------
  private fun panel(p: String) { openPanel = p; lift(false); ctl.visibility = View.GONE; header.visibility = View.GONE; side.visibility = View.VISIBLE; drawPanel(true) }
  private fun closePanel() { val p = openPanel; openPanel = ""; side.visibility = View.GONE; side.removeAllViews(); show(); buttons.findViewWithTag<View>(p)?.requestFocus() }
  private fun drawPanel(first: Boolean = false) {
    val old = side.getChildAt(0) as? LinearLayout; val at = old?.let { b -> (0 until b.childCount).firstOrNull { b.getChildAt(it).isFocused } }; val label = at?.let { (old.getChildAt(it).tag as? Item)?.title }; val y = side.scrollY
    val (t, l) = when (openPanel) { "subs" -> "Subtitles" to subItems(); "sound" -> "Sound" to soundItems(); "picture" -> "Picture" to pictureItems(); else -> return }
    val c = col(this); c.addView(text(t, 22f, Color.WHITE, Ui.wide), lp(WRAP, WRAP, l = dp(14), b = dp(10)))
    c.addView(pill("Done") { closePanel() })
    c.addView(text("Tap the left or right half of a row to decrease or increase its value.",13f,Ui.DIM))
    for (x in l) if (x.head) c.addView(text(x.title, 14.5f, Ui.DIM, Ui.semi), lp(WRAP, WRAP, l = dp(14), t = dp(16), b = dp(6))) else {
      val r = RowView(this); r.show(x); r.tag = x
      if(x.step!=null && !x.idle) {
        r.setOnTouchListener { view,event ->
          if(event.action==MotionEvent.ACTION_UP) {
            x.step.invoke(if(event.x<view.width/2f) -1 else 1)
            drawPanel()
          }
          true
        }
        r.setOnClickListener { x.step.invoke(1); drawPanel() }
      }
      if (x.step != null) r.setOnKeyListener { _, k, e -> val d = when (k) { KeyEvent.KEYCODE_DPAD_LEFT -> -1; KeyEvent.KEYCODE_DPAD_RIGHT -> 1; else -> 0 }; if (d != 0 && e.action == KeyEvent.ACTION_DOWN) { x.step.invoke(d); drawPanel() }; d != 0 }
      c.addView(r, lp(FILL, WRAP, b = dp(2)))
    }
    side.removeAllViews(); side.addView(c); val rows = (0 until c.childCount).map { c.getChildAt(it) }.filterIsInstance<RowView>()
    val f = (if (first || label == null) null else rows.firstOrNull { (it.tag as Item).title == label }) ?: at?.let { c.getChildAt(minOf(it, c.childCount - 1)) as? RowView } ?: rows.firstOrNull { !(it.tag as Item).idle } ?: rows.firstOrNull()
    side.scrollTo(0, if (first) 0 else y); f?.requestFocus()
  }
  /** Draws the panel again once the engine has done what was asked. */
  private fun redraw() = tell { App.ui { if (openPanel.isNotEmpty()) drawPanel() } }
  private fun adjust(k: String, title: String, sub: String, lo: Double, hi: Double, by: Double, show: (Double) -> String, apply: () -> Unit) = Item(title, sub, value = "‹  ${show(Settings.d(k))}  ›", step = { d -> val v = (Math.round((Settings.d(k) + d * by) / by) * by).coerceIn(lo, hi); Settings[k] = if (by >= 1) v.toInt() else Math.round(v * 1000) / 1000.0; apply() }) { }
  private fun flip(k: String, title: String, sub: String, apply: () -> Unit) = Item(title, sub, on = Settings.b(k)) { Settings[k] = !Settings.b(k); apply(); drawPanel() }
  private fun signed(v: Double) = (if (v > 0) "+" else "") + v.toInt()
  private fun pct(v: Double) = if (v <= 0) "Off" else "${Math.round(v * 100)}%"
  private fun pictureItems(): List<Item> {
    val l = ArrayList<Item>(); val p = { applyPicture() }; val hdr = tvHdr() && Settings.s("hdr") == "tv"
    l += Item("HDR films", when { !tvHdr() -> "This screen does not support native HDR, so HDR films are converted to a normal picture."; hdr -> "This display handles HDR directly. Anime4K and the colour controls rest during HDR films."; else -> "Converted to a normal picture, so Anime4K and all controls work." }, value = if (hdr) "Native HDR" else "Converted", idle = !tvHdr()) { if (tvHdr()) { Settings["hdr"] = if (hdr) "map" else "tv"; chooseOutput(); drawPanel(); drawButtons() } }
    fun rest(x: Item) { l += if (tvOutput) Item(x.title, "", x.icon, x.value, x.on, idle = true) { } else x }
    val modes = listOf("off" to "Off", "fast" to "Fast", "good" to "Good", "best" to "Best"); val m = modes.indexOfFirst { it.first == Settings.s("anime") }.coerceAtLeast(0)
    l += Item("Sharpening", head = true)
    rest(Item("Anime4K", "Sharpens anime. Higher quality needs a faster GPU. Go down a step if the picture stutters.", value = "‹  ${modes[m].second}  ›", step = { d -> val to = modes[(m + d).coerceIn(0, 3)].first; if (to != "off" && Settings.b("animeAuto") && Settings.s("look") == "film") { Settings.show(item.title, "anime", true); Settings.look("anime"); isAnime = true }; Settings["anime"] = to; applyPicture(); drawButtons() }) { })
    if (Settings.b("animeAuto") && !tvOutput) l += Item(if (Settings.s("look") == "anime") "These settings are for anime" else "These settings are for films and series", head = true)
    rest(adjust("sharpness", "Sharpness", "Works on every video.", 0.0, 2.0, .1, ::pct, p)); l += Item("Colour", head = true)
    rest(adjust("vibrance", "Vibrancy", "Lifts dull colours and leaves strong ones alone.", 0.0, 2.0, .1, ::pct, p)); rest(adjust("saturation", "Saturation", "", -100.0, 100.0, 5.0, ::signed, p)); rest(adjust("contrast", "Contrast", "", -50.0, 50.0, 2.0, ::signed, p)); rest(adjust("brightness", "Brightness", "", -50.0, 50.0, 2.0, ::signed, p)); rest(adjust("gamma", "Midtones", "", -50.0, 50.0, 2.0, ::signed, p))
    rest(adjust("black", "Deeper blacks", "", 0.0, .06, .005, { if (it <= 0) "Off" else "${Math.round(it / .06 * 100)}%" }, p)); rest(flip("fill", "Fill the screen", "Trims the edges so wide films have no black bars.", p))
    if (!tvOutput) l += Item("Reset the picture") { for (k in listOf("vibrance", "sharpness", "black")) Settings[k] = 0.0; for (k in listOf("saturation", "contrast", "brightness", "gamma")) Settings[k] = 0; Settings["anime"] = "off"; Settings["fill"] = false; applyPicture(); drawPanel(); drawButtons() }
    return l
  }
  private fun soundItems(): List<Item> {
    val l = ArrayList<Item>()
    for (t in tracks("audio")) l += Item(langName(t.lang), listOf(t.title, t.codec.uppercase(), if (t.channels.isEmpty()) "" else t.channels + " channels").filter { it.isNotEmpty() }.joinToString("  "), value = if (t.selected) "On" else null) { if (isAnime) Settings.show(item.title, "sound", two(t.lang)); set("aid", t.id.toString()); redraw() }
    val d = mpv?.getPropertyDouble("audio-delay") ?: 0.0; l += Item("Adjust", head = true)
    l += Item("Sound delay", "If lips and voices do not match.", value = "‹  ${Math.round(d * 1000)} ms  ›", step = { x -> mpv?.setPropertyDouble("audio-delay", Math.round((d + x * .05) * 100) / 100.0) }) { }
    l += flip("night", "Night mode", "Makes quiet voices louder and loud scenes softer.") { applySound() }
    val v = mpv?.getPropertyDouble("speed") ?: 1.0; l += Item("Speed", value = "‹  ${Math.round(v * 100)}%  ›", step = { x -> mpv?.setPropertyDouble("speed", (Math.round((v + x * .05) * 100) / 100.0).coerceIn(.5, 2.0)) }) { }
    return l
  }
  private fun subItems(): List<Item> {
    val l = ArrayList<Item>(); val ts = tracks("sub"); val pictures = listOf("hdmv_pgs_subtitle", "dvd_subtitle", "dvb_subtitle")
    l += Item("Off", value = if (ts.none { it.selected }) "On" else null) { set("sid", "no"); redraw() }
    for (t in ts) l += Item(langName(t.lang), listOf(t.title, if (t.external) "" else "In the film", if (tvOutput && t.codec in pictures) "Picture subtitle, not shown with the Native HDR" else "").filter { it.isNotEmpty() }.joinToString("  "), value = if (t.selected) "On" else null) { set("sid", t.id.toString()); redraw() }
    val d = mpv?.getPropertyDouble("sub-delay") ?: 0.0; l += Item("Timing and look", head = true)
    l += Item("Timing", "Right if the text comes too early, left if it comes too late.", value = "‹  ${if (d > 0) "+" else ""}${String.format(Locale.ROOT, "%.1f", d)} s  ›", step = { x -> mpv?.setPropertyDouble("sub-delay", Math.round((d + x * .1) * 10) / 10.0) }) { }
    l += adjust("subSize", "Size", "", 20.0, 90.0, 5.0, { it.toInt().toString() }, ::applySubs); l += adjust("subPos", "Height on screen", "", 50.0, 100.0, 5.0, { if (it >= 100) "Bottom" else "${(100 - it).toInt()}% up" }, ::applySubs); l += flip("subBox", "Dark box behind the text", "", ::applySubs)
    l += Item("Find on the internet", head = true); val f = found
    if (searching) l += Item("Searching", icon = R.drawable.i_refresh, idle = true) { }
    else if (f == null) l += Item("Search for subtitles", item.title, R.drawable.i_down) { App.scope.launch { if (search() == null) toast("The subtitle sites did not answer") } }
    else {
      if (f.subs.isEmpty()) l += Item("Nothing found", (listOf("For ${f.title.ifEmpty { item.title }}") + f.errors).joinToString("\n")) { App.scope.launch { search() } }
      for (k in Settings.langs()) for (s in f.subs.filter { it.code == k }.take(12)) l += Item("${s.lang}, ${s.score}%", s.release + "\n" + s.source, R.drawable.i_down) { App.scope.launch { if (add(s, f)) { toast("${s.lang} subtitle added"); redraw() } } }
    }
    return l
  }

  // ---------- the remote ----------
  override fun dispatchKeyEvent(e: KeyEvent): Boolean {
    val k = e.keyCode; val down = e.action == KeyEvent.ACTION_DOWN; val once = down && e.repeatCount == 0
    when (k) {
      KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.KEYCODE_SPACE -> { if (once) { toggle(); show() }; return true }
      KeyEvent.KEYCODE_MEDIA_PLAY -> { if (once) pause(false); return true }
      KeyEvent.KEYCODE_MEDIA_PAUSE -> { if (once) { pause(true); show() }; return true }
      KeyEvent.KEYCODE_MEDIA_STOP -> { if (once) finish(); return true }
      KeyEvent.KEYCODE_MEDIA_REWIND -> { if (down) seek(-1, e.repeatCount); return true }
      KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> { if (down) seek(1, e.repeatCount); return true }
      KeyEvent.KEYCODE_MEDIA_NEXT -> { if (once) next()?.let { play(it.first) }; return true }
      KeyEvent.KEYCODE_MEDIA_PREVIOUS -> { if (once) next(-1)?.let { play(it.first) }; return true }
      KeyEvent.KEYCODE_CAPTIONS -> { if (once) { if (openPanel == "subs") closePanel() else panel("subs") }; return true }
      KeyEvent.KEYCODE_MENU -> { if (once) { if (openPanel.isNotEmpty()) closePanel() else panel("picture") }; return true }
    }
    if (openPanel.isEmpty() && nextBox.visibility != View.VISIBLE) {
      val sideways = k == KeyEvent.KEYCODE_DPAD_LEFT || k == KeyEvent.KEYCODE_DPAD_RIGHT
      if (ctl.visibility != View.VISIBLE || (sideways && seekTo != null)) when (k) {
        KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_RIGHT -> { if (down) seek(if (k == KeyEvent.KEYCODE_DPAD_LEFT) -1 else 1, e.repeatCount); return true }
        KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER -> { if (once) { if (skipBox.visibility == View.VISIBLE) skipAction()?.second?.invoke() else { toggle(); show() } }; return true }
        KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_DOWN -> { if (down) show(); return true }
      }
      if (down) later()
    }
    return super.dispatchKeyEvent(e)
  }
  override fun onTouchEvent(e: MotionEvent): Boolean { if (e.action == MotionEvent.ACTION_DOWN && openPanel.isNotEmpty()) closePanel(); return super.onTouchEvent(e) }
  @Deprecated("Deprecated in Java") override fun onBackPressed() { when { nextBox.visibility == View.VISIBLE -> { nextJob?.cancel(); finish() }; openPanel.isNotEmpty() -> closePanel(); ctl.visibility == View.VISIBLE && !paused -> hide(); else -> { save(); finish() } } }
}
