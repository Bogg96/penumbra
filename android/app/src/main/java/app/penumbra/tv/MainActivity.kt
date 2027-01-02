package app.penumbra.tv

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import android.net.ConnectivityManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.text.InputType
import android.util.Log
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.widget.EditText
import android.widget.ImageView
import android.widget.LinearLayout
import androidx.recyclerview.widget.GridLayoutManager
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.Inet4Address

class MainActivity : Activity() {
  private lateinit var rail: LinearLayout; private lateinit var head: LinearLayout; private lateinit var list: RecyclerView; private lateinit var empty: android.widget.TextView; private lateinit var wall: RecyclerView; private lateinit var filters: LinearLayout
  private var kind = "film"; private var sort = "tips"; private var genre = ""; private var query = ""; private var page = 0; private var more = false; private var busy = false; private var seenKind = ""; private var genres = JSONObject()
  private val posters = Posters({ details(it) }, { mark(it, if (Seen.state(it.getString("id")) == "seen") "" else "seen") }, { if (screen == "discover" && more && !busy) discover(true) })
  private val rows = Rows(); private var screen = "recent"; private var dir: File? = null; private var root: File? = null; private var job: Job? = null; private var phone: Http? = null
  private val onUpdate: () -> Unit = { drawRail() }

  private lateinit var drawer: View
  private var section = ""
  private fun columns() = (resources.configuration.screenWidthDp / 148).coerceIn(2,7)
  override fun onConfigurationChanged(c: android.content.res.Configuration) {
    super.onConfigurationChanged(c)
    (wall.layoutManager as GridLayoutManager).spanCount = columns()
  }
  override fun onCreate(b: Bundle?) {
    super.onCreate(b)
    list = RecyclerView(this).apply { layoutManager = LinearLayoutManager(context); adapter = rows; itemAnimator = null; clipToPadding = false; setPadding(0, dp(6), 0, dp(40)); descendantFocusability = ViewGroup.FOCUS_AFTER_DESCENDANTS }
    wall = RecyclerView(this).apply { layoutManager = GridLayoutManager(context, columns()); adapter = posters; itemAnimator = null; clipToPadding = false; setPadding(0, dp(4), 0, dp(40)); visibility = View.GONE; descendantFocusability = ViewGroup.FOCUS_AFTER_DESCENDANTS }; filters = col(this) { visibility = View.GONE; setPadding(dp(7), 0, 0, dp(10)) }
    empty = text("", 17f, Ui.DIM).apply { setPadding(dp(14), dp(20), dp(40), 0) }
    rail = col(this) { setBackgroundColor(Color.parseColor("#07090C")); setPadding(dp(18), dp(30), dp(14), dp(24)) }; head = row(this) { setPadding(dp(14), 0, 0, dp(8)) }
    val main = col(this) {
      setBackgroundColor(Color.BLACK)
      setPadding(dp(8),dp(4),dp(8),0)
      addView(row(context) {
        addView(pill("Menu") { drawer.visibility = View.VISIBLE })
        addView(head,lp(0,WRAP,1f))
        addView(pill("",android.R.drawable.ic_menu_search) { ask() }.apply {
          contentDescription="Find a title"
          searchButton=this
        },lp(dp(48),dp(48),r=dp(6)))
        addView(pill("",R.drawable.i_gear) { section=""; open("settings") }.apply { contentDescription="Settings" })
      },lp(FILL,dp(54)))
      addView(filters)
      addView(empty)
      addView(list,lp(FILL,0,1f))
      addView(wall,lp(FILL,0,1f))
    }
    drawer = android.widget.FrameLayout(this).apply {
      setBackgroundColor(0xAA000000.toInt())
      setOnClickListener { visibility=View.GONE }
      addView(android.widget.ScrollView(context).apply { isFillViewport=true; addView(rail) },
        android.widget.FrameLayout.LayoutParams(dp(274),FILL))
      visibility=View.GONE
    }
    setContentView(android.widget.FrameLayout(this).apply { addView(main); addView(drawer) })
    if (b == null && !Settings.b("keepTorrents")) Thread { App.torrents.wipe() }.start() // left over if the TV was switched off while watching
    App.updater.listeners += onUpdate; drawRail(); open("recent"); if (b == null) incoming(intent)
    if (Settings.b("updates")) App.scope.launch { try { App.updater.check() } catch (e: Exception) { Log.i(TAG, "update check: ${e.message}") } }
  }
  override fun onDestroy() { App.updater.listeners -= onUpdate; phone?.close(); super.onDestroy() }
  override fun onResume() { super.onResume(); if (screen == "recent" || screen == "dir") reload() }
  override fun onNewIntent(i: Intent) { super.onNewIntent(i); incoming(i) }

  private fun drawRail() {
    val had = rail.focusedChild?.tag; rail.removeAllViews(); rail.addView(text("Penumbra", 25f, Color.WHITE, Ui.wide), lp(WRAP, WRAP, l = dp(12), b = dp(22)))
    fun add(tag: String, name: String, icon: Int, f: () -> Unit) { val v = row(this) { this.tag = tag; isFocusable = true; isClickable = true; background = Ui.focusBg(context, if (screen == tag || (screen == "dir" && root?.path == tag)) Ui.RAISE else 0); setPadding(dp(12), 0, dp(10), 0); contentDescription = name; addView(icon(icon, 20)); addView(text(name, 16f, lines = 1).apply { setTextColor(Ui.ink(Ui.TEXT)); isDuplicateParentStateEnabled = true }, lp(0, WRAP, 1f, l = dp(12))); setOnClickListener { drawer.visibility=View.GONE; section=""; f() } }; rail.addView(v, lp(FILL, dp(44), b = dp(3))) }
    add("recent", "Continue watching", R.drawable.i_clock) { open("recent") }
    add("discover", "Discover", R.drawable.i_star) { open("discover") }; add("watched", "Watched", R.drawable.i_check) { open("watched") }
    for (p in Files.places(this)) add(p.path.path, p.name, p.icon) { withStorage { root = p.path; openDir(p.path) } }
    App.torrents.kept()?.let { k -> add(k.path, "Downloaded torrents", R.drawable.i_magnet) { root = k; openDir(k) } }
    add("torrentSearch", "Search torrents", R.drawable.i_magnet) { searchIndex() }
    add("link", "Link or torrent", R.drawable.i_link) { askLink() }
    rail.addView(View(this), lp(1, 0, 1f)); val u = App.updater; if (u.version != null) add("update", if (u.progress >= 0) "Downloading ${u.progress}%" else "Update to ${u.version}", R.drawable.i_down) { askUpdate() }
    add("settings", "Settings", R.drawable.i_gear) { open("settings") }
    if (had != null) rail.findViewWithTag<View>(had)?.requestFocus()
  }
  private fun title(t: String, sub: String = "") { head.removeAllViews(); head.addView(text(t, 19f, Color.WHITE, Ui.wide, 1)); if (resources.configuration.screenWidthDp >= 620 && sub.isNotEmpty()) head.addView(text(sub, 14.5f, Ui.DIM, lines = 1), lp(WRAP, WRAP, l = dp(14))) }
  private fun show(l: List<Item>, none: String, focus: Int = -1) { rows.set(l); empty.text = none; empty.visibility = if (l.isEmpty()) View.VISIBLE else View.GONE; if (focus >= 0 && l.isNotEmpty()) { list.scrollToPosition(focus); list.post { (list.findViewHolderForAdapterPosition(focus)?.itemView ?: list).requestFocus() } } }
  private fun open(s: String) { screen = s; dir = null; drawRail(); reload(0) }
  private fun openDir(d: File, from: File? = null) { screen = "dir"; dir = d; drawRail(); reload(0, from) }

  private lateinit var searchButton:View
  private fun reload(focus: Int = -1, from: File? = null) {
    searchButton.visibility=if(screen=="discover" || screen=="watched") View.VISIBLE else View.GONE
    job?.cancel(); val w = screen == "discover" || screen == "watched"; wall.visibility = if (w) View.VISIBLE else View.GONE; filters.visibility = wall.visibility; list.visibility = if (w) View.GONE else View.VISIBLE
    when (screen) {
      "discover" -> { drawFilters(); discover(false, focus >= 0); App.scope.launch { Seen.import { if (screen == "watched") reload() } } }
      "watched" -> { drawFilters(); val l = Seen.all().filter { seenKind.isEmpty() || it.optString("kind") == seenKind }.sortedBy { if (it.optString("state") == "started") 0 else 1 }; title("Watched", "${l.count { it.optString("state") == "seen" }} seen"); posters.set(l); empty.text = "What you finish in Penumbra is added by itself. You can also tick titles in Discover, or press Add something."; empty.visibility = if (l.isEmpty()) View.VISIBLE else View.GONE; if (focus >= 0 && l.isNotEmpty()) land(0) else if (focus >= 0) filters.post { filters.findViewWithTag<View>("find")?.requestFocus() }; App.scope.launch { Seen.import { if (screen == "watched") reload() } } }
      "recent" -> { title("Continue watching"); val l = History.recent(); show(l.map { w -> Item(w.title, listOf(w.sub, if (w.seen) "Watched" else if (w.dur > 0) "${((w.dur - w.pos) / 60).toInt()} min left" else "").filter { it.isNotEmpty() }.joinToString("  "), if (w.torrent != null) R.drawable.i_magnet else R.drawable.i_film, part = if (w.seen || w.dur <= 0) 0f else (w.pos / w.dur).toFloat(), hold = { forget(w) }) { again(w) } }, "Films you start appear here. Tap Menu to browse files, discover films or open a link.", focus) }
      "dir" -> { val d = dir ?: return; title(if (d == root) Files.places(this).firstOrNull { it.path == d }?.name ?: "Downloaded torrents" else d.name); job = App.scope.launch {
        val (dirs, files) = withContext(Dispatchers.IO) { Files.list(d) }; val names = Core.labels(files.map { it.name }); if (dir != d) return@launch
        val l = dirs.map { x -> Item(x.name, icon = R.drawable.i_folder) { openDir(x) } } + files.mapIndexed { i, x -> val n = names[i]; val h = History.get(x.path); Item(n.title, (listOf(n.sub) + n.tags + bytes(x.length()) + if (h?.seen == true) "Watched" else "").filter { it.isNotEmpty() }.joinToString("  "), R.drawable.i_film, part = if (h == null || h.seen || h.dur <= 0) 0f else (h.pos / h.dur).toFloat()) { play(x) } }
        show(l, "No videos in this folder.", if (from != null) dirs.indexOf(from).coerceAtLeast(0) else focus) } }
      "settings" -> { title(section.ifEmpty { "Settings" }); show(settings(), "", focus) }
    }
  }
  // ---------- discover and watched ----------
  private val KINDS = listOf("film" to "Films", "series" to "Series", "anime" to "Anime"); private val SORTS = listOf("tips" to "For you", "popular" to "Popular", "top" to "Best rated", "new" to "New")
  private fun land(i: Int) { wall.scrollToPosition(i); wall.post { wall.findViewHolderForAdapterPosition(i)?.itemView?.requestFocus() } }
  private fun drawFilters() {
    val had = filters.findFocus()?.tag; filters.removeAllViews(); if(screen=="discover" && query.isNotEmpty()) { filters.addView(pill("×   "+query) { query=""; reload() },lp(FILL,dp(46))); return }; var line = row(this); filters.addView(android.widget.HorizontalScrollView(this).apply { addView(line) }, lp(FILL, WRAP))
    fun add(tag: String, name: String, on: Boolean, gap: Boolean = false, f: () -> Unit) { val p = pill(name, main = on) { f() }; p.tag = tag; p.minimumHeight = dp(38); line.addView(p, lp(WRAP, WRAP, l = if (gap) dp(14) else 0, r = dp(6))) }
    if (screen == "watched") { for ((k, t) in listOf("" to "All") + KINDS) add("k$k", t, seenKind == k) { seenKind = k; reload() } }
    else { for ((k, t) in KINDS) add("k$k", t, kind == k) { kind = k; genre = ""; query = ""; reload() }; add("genre", genre.ifEmpty { "All genres" }, genre.isNotEmpty(), true) { askGenre() }
      line = row(this); filters.addView(android.widget.HorizontalScrollView(this).apply { addView(line) }, lp(FILL, WRAP, t = dp(6))); for ((k, t) in SORTS) add("s$k", t, sort == k && query.isEmpty()) { sort = k; query = ""; reload() } }
    if (had != null) filters.findViewWithTag<View>(had)?.requestFocus()
  }
  private fun askGenre() { App.scope.launch { if (genres.length() == 0) genres = Core.genres(); val g = listOf("") + genres.getJSONArray(kind).words(40); lateinit var s: Sheet; s = Sheet(this@MainActivity, "Genre").choices(g.map { x -> Item(x.ifEmpty { "All genres" }, value = if (x == genre) "Now" else null) { s.close(); genre = x; query = ""; reload() } }, g.indexOf(genre).coerceAtLeast(0)).show() } }
  private fun ask() {
    val e = EditText(this).apply { hint = "Title"; setText(if (screen == "discover") query else ""); setTextColor(Color.WHITE); setHintTextColor(Ui.DIM); textSize = 16f; background = Ui.round(Ui.RAISE, dp(6).toFloat()); setPadding(dp(14), dp(12), dp(14), dp(12)); maxLines = 1; inputType = InputType.TYPE_CLASS_TEXT; imeOptions = EditorInfo.IME_ACTION_SEARCH }
    val box=android.app.Dialog(this,R.style.Penumbra)
    fun submit() {
      val term=e.text.toString().trim()
      if(term.isBlank()) { e.error="Enter a title"; return }
      query=term
      genre=""
      box.dismiss()
      if(screen=="discover") reload() else open("discover")
    }
    e.setSingleLine()
    e.setSelection(e.text.length)
    e.setOnEditorActionListener { _,action,event ->
      if(action==EditorInfo.IME_ACTION_SEARCH || (event?.keyCode==KeyEvent.KEYCODE_ENTER && event.action==KeyEvent.ACTION_UP)) { submit(); true } else false
    }
    box.setContentView(row(this) {
      setPadding(dp(10),dp(8),dp(10),dp(8))
      addView(e,lp(0,dp(52),1f,r=dp(8)))
      addView(pill("Search",main=true) { submit() })
    })
    box.window?.setGravity(android.view.Gravity.TOP)
    box.window?.setSoftInputMode(android.view.WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE)
    box.show()
    box.window?.setLayout(FILL,WRAP)
    e.requestFocus()
  }
  private fun discover(next: Boolean, focus: Boolean = false) {
    if (next) page++ else { page = 0; more = false; posters.set(emptyList()); empty.text = "Looking for something good"; empty.visibility = View.VISIBLE; title("Discover") }; busy = true; val k = listOf(kind, sort, genre, query)
    job = App.scope.launch {
      val seen = Seen.all(); val r = try { Core.discover(JSONObject().put("kind", kind).put("sort", sort).put("genre", genre).put("q", query).put("page", page).put("seen", JSONArray(seen)).put("no", JSONArray(Seen.hidden()))) } catch (e: Exception) { if (e is kotlinx.coroutines.CancellationException) throw e; Log.w(TAG, "discover", e); null }
      busy = false; if (screen != "discover" || k != listOf(kind, sort, genre, query)) return@launch; if (r == null) { if (posters.l.isEmpty()) empty.text = "The film database could not be reached. Check the internet connection."; more = false; return@launch }
      val a = r.getJSONArray("items"); val l = List(a.length()) { a.getJSONObject(it).let { x -> x.put("state", Seen.state(x.getString("id"))) } }; more = r.getBoolean("more"); if (next) posters.add(l) else posters.set(l); empty.visibility = if (posters.l.isEmpty()) View.VISIBLE else View.GONE; if (posters.l.isEmpty()) empty.text = "Nothing found. Try another genre, or the English title."
      val n = seen.count { it.optString("kind") == kind }; title("Discover", if (query.isNotEmpty() || sort != "tips") "Long press to tick what you have seen" else if (n > 0) "Chosen from the $n you have seen. Long press to tick more" else "Long press to tick what you have seen, and the tips follow your taste"); if (focus && !next && l.isNotEmpty() && (rail.focusedChild?.tag ?: "discover") == "discover") land(0); Log.i(TAG, "discover: ${k.joinToString("/")} ${posters.l.size}, first ${posters.l.firstOrNull()?.optString("title")}")
    }
  }
  private fun mark(x: JSONObject, state: String) {
    val id = x.getString("id"); App.scope.launch { Seen.mark(x, state); x.put("state", state); toast(when (state) { "seen" -> "${x.optString("title")} is on your Watched list"; "no" -> "${x.optString("title")} will not come back"; else -> "${x.optString("title")} is off the list" })
      if ((screen == "discover" && query.isEmpty() && state.isNotEmpty()) || (screen == "watched" && state != "seen")) { val i = posters.remove(id); if (posters.l.isNotEmpty()) land(i.coerceIn(0, posters.l.size - 1)) else reload(0); if (screen == "discover" && more && !busy && posters.l.size < 12) discover(true) } else { val i = posters.l.indexOf(x); posters.notifyItemChanged(i); land(i) }; if (screen == "watched") title("Watched", "${posters.l.count { it.optString("state") == "seen" }} seen") }
  }
  private fun details(x: JSONObject) { App.scope.launch {
    val f = if (x.optString("about").isEmpty() || x.optString("kind")=="series") try { Core.full(x) } catch (_: Exception) { x } else x; val st = Seen.state(x.getString("id")); val s = Sheet(this@MainActivity, x.optString("title")); s.note((listOf(f.optString("years"), f.optString("length")) + f.optJSONArray("genres").words(3)).filter { it.isNotEmpty() && it != "null" }.joinToString(", "))
    val r = f.optDouble("rating", 0.0); if (r > 0) s.note("${String.format(java.util.Locale.ROOT, "%.1f", r)} of 10 on ${if (x.optString("kind") == "anime") "AniList" else "IMDb"}", Ui.TEXT); if (x.optString("why").isNotEmpty()) s.note(x.optString("why"), Ui.FLARE); s.note(f.optString("about").let { if (it.length > 520) it.take(520).substringBeforeLast(' ') + " ..." else it }.ifEmpty { "No description yet." }, Ui.TEXT)
    val p = f.optJSONArray("people").words(4); if (p.isNotEmpty()) s.note((if (x.optString("kind") == "anime") "Made by " else "With ") + p.joinToString(", ")); val w = f.optJSONArray("watch"); if (w != null && w.length() > 0) s.note("Official: " + List(minOf(5, w.length())) { w.getJSONObject(it).optString("name") }.distinct().joinToString(", "))
    s.buttons("Search torrents" to { searchIndex(x.optString("title"), f) }, (if (st == "seen") "Take off the list" else "I have seen it") to { mark(x, if (st == "seen") "" else "seen") }, *(if (st.isEmpty()) arrayOf<Pair<String, () -> Unit>>("Not for me" to { mark(x, "no") }) else emptyArray()), "Close" to {}).show()
  } }

  private fun forget(w: Watched) { Sheet(this, w.title).buttons("Remove from the list" to { History.remove(w.key); reload(0) }, "Cancel" to {}).show() }
  private fun again(w: Watched) { when { w.torrent != null -> torrent(w.torrent, w.key.substringAfterLast(':').toIntOrNull()); w.key.startsWith("/") -> withStorage { if (File(w.key).exists()) play(File(w.key)) else toast("This file is not there any more. Check your storage.") }; else -> playUrl(w.key) } }

  // ---------- opening things ----------
  fun play(f: File) { App.scope.launch { val n = Core.labels(listOf(f.name))[0]; start(PlayItem(f.path, f.path, f.name, n.title, n.sub, f.parentFile?.name)) } }
  private fun playUrl(u: String) { val name = Uri.decode(u.substringBefore('?').substringAfterLast('/')).ifBlank { u }; App.scope.launch { val n = Core.labels(listOf(name))[0]; start(PlayItem(u, u, name, n.title, n.sub)) } }
  private fun start(i: PlayItem) { Now.item = i; startActivity(Intent(this, PlayerActivity::class.java)) }

  private fun torrent(src: String, index: Int? = null,pick:JSONObject?=null) {
    var stop = false; val s = Sheet(this, "Opening torrent").note("Looking for people who share it"); s.buttons("Cancel" to { stop = true }); s.closed = { stop = true }; s.show()
    App.scope.launch {
      try {
        val o = withContext(Dispatchers.IO) { App.torrents.open(src) { stop } }; if (stop) return@launch; s.closed = null; s.close(); val names = Core.labels(o.files.map { it.name })
        val go = { f: TorrentFile -> val n = names[o.files.indexOf(f)]; App.scope.launch { try { val u = withContext(Dispatchers.IO) { App.torrents.stream(o, f, History.at("torrent:${o.hash}:${f.index}")) }; start(PlayItem("torrent:${o.hash}:${f.index}", u, f.name, n.title, n.sub, o.name, o, f.index)) } catch (e: Exception) { Sheet(this@MainActivity, "This film did not start").note(e.message ?: "").buttons("Close" to {}).show() } }; Unit }
        val matched=if(pick==null) null else Core.episodeFiles(JSONArray(o.files.map {
          JSONObject().put("path",it.path).put("index",it.index)
        }),pick)
        val preferred=matched?.optJSONArray("preferred")
        val ids=if(preferred==null) emptyList() else List(preferred.length()) { preferred.getJSONObject(it).getInt("index") }
        val wanted=index ?: matched?.optJSONObject("play")?.optInt("index")
        val known = o.files.firstOrNull { it.index == wanted }
        if (known != null) go(known) else if (o.files.size == 1 && pick==null) go(o.files[0]) else { lateinit var p: Sheet; p = Sheet(this@MainActivity, if(pick!=null && ids.isEmpty()) "No exact match · choose a video" else "Choose a video").choices(o.files.sortedBy { ids.indexOf(it.index).takeIf { i -> i>=0 } ?: Int.MAX_VALUE }.map { f -> val i=o.files.indexOf(f); Item(if(pick==null) names[i].title else f.name, listOf(if(f.index in ids) "Match" else "",if(pick==null) names[i].sub else f.path, bytes(f.size)).filter { it.isNotEmpty() }.joinToString("  "), R.drawable.i_film) { p.close(); go(f) } }).show() }
      } catch (e: Exception) { s.closed = null; s.close(); if (!stop) Sheet(this@MainActivity, "This torrent did not open").note(e.message ?: "").buttons("Close" to {}).show() }
    }
  }
  private fun openLink(t: String) { val s = t.trim(); when { s.startsWith("magnet:", true) -> torrent(s); Regex("^https?://.+\\.torrent($|\\?)", RegexOption.IGNORE_CASE).containsMatchIn(s) -> fetchTorrent(s); Regex("^https?://\\S+$", RegexOption.IGNORE_CASE).matches(s) -> playUrl(s); else -> toast("That is not a magnet link or a web address") } }
  private fun fetchTorrent(u: String) { App.scope.launch { try { val f = withContext(Dispatchers.IO) { val f = File(cacheDir, "in.torrent"); java.net.URL(u).openStream().use { i -> f.outputStream().use { i.copyTo(it) } }; f }; torrent(f.path) } catch (_: Exception) { toast("The torrent file could not be downloaded") } } }
  private fun incoming(i: Intent?) {
    val u = i?.data ?: return; if (i.action != Intent.ACTION_VIEW) return
    when (u.scheme) { "magnet" -> torrent(u.toString()); "http", "https" -> openLink(u.toString()); "file" -> u.path?.let { withStorage { play(File(it)) } }
      "content" -> if (i.type == "application/x-bittorrent" || u.path?.endsWith(".torrent") == true) App.scope.launch { try { val f = withContext(Dispatchers.IO) { val f = File(cacheDir, "in.torrent"); contentResolver.openInputStream(u)!!.use { s -> f.outputStream().use { s.copyTo(it) } }; f }; torrent(f.path) } catch (_: Exception) { toast("The torrent file could not be read") } }
        else try { val fd = contentResolver.openFileDescriptor(u, "r")!!.detachFd(); val n = u.lastPathSegment?.substringAfterLast('/') ?: "Video"; start(PlayItem(u.toString(), "fd://$fd", n, n, "")) } catch (_: Exception) { toast("This video could not be opened") } }
  }
  private fun warm() { App.scope.launch(Dispatchers.IO) { App.torrents.warm() } }
  private fun searchIndex(initial:String = "", media:JSONObject?=null) {
    val dialog = android.app.Dialog(this,R.style.Penumbra)
    val input = EditText(this).apply {
      setSingleLine()
      imeOptions=EditorInfo.IME_ACTION_SEARCH
      hint="Film, series or episode"
      setText(initial)
      textSize=16f
      setTextColor(Color.WHITE)
      setHintTextColor(Ui.DIM)
    }
    val sources=listOf("Nyaa","APIBay","1337x","Knaben","Torrents-CSV","YTS")
    val prefs=getSharedPreferences("search",MODE_PRIVATE)
    var source=prefs.getString("source",null)?.takeIf { it in sources } ?: "1337x"
    val resultList=android.widget.ListView(this).apply {
      dividerHeight=dp(8)
      isVerticalScrollBarEnabled=true
      clipToPadding=false
      setPadding(dp(12),dp(4),dp(12),dp(16))
    }
    val status=text("Choose a source and tap Search",14f,Ui.DIM)
    val sort=pill("Seeds ▾") {}
    val provider=pill("$source ▾") {}
    var order=0
    var pending:Job?=null
    var results=emptyList<JSONObject>()
    var shown=emptyList<JSONObject>()
    val adapter=object:android.widget.BaseAdapter() {
      override fun getCount()=shown.size
      override fun getItem(i:Int)=shown[i]
      override fun getItemId(i:Int)=i.toLong()
      override fun getView(i:Int,old:View?,parent:ViewGroup):View {
        val x=shown[i]
        val name=x.getString("name")
        val quality=Regex("(?i)(2160p|1080p|720p|480p|4K)").find(name)?.value?.uppercase()
        val info=listOfNotNull(x.optString("coverage").takeIf { it.isNotBlank() },quality,bytes(x.optLong("size")),if(x.optInt("seeds")==1) "1 seed" else x.optInt("seeds").toString()+" seeds").joinToString("   ·   ")
        return col(this@MainActivity) {
          background=Ui.round(Ui.RAISE,dp(12).toFloat())
          setPadding(dp(14),dp(12),dp(14),dp(14))
          addView(text(info,14f,Ui.FLARE,Ui.semi),lp(FILL,WRAP))
          addView(text(name.replace(Regex("(?<![0-9])[.](?![0-9])")," "),15f,Color.WHITE,lines=3),lp(FILL,WRAP,t=dp(6)))
        }
      }
    }
    resultList.adapter=adapter
    fun render() {
      shown=when(order) {
        1 -> results.sortedBy { it.optLong("size") }
        2 -> results.sortedByDescending { it.optLong("size") }
        else -> results.sortedWith(compareBy<JSONObject> { it.optInt("tier") }.thenByDescending { it.optInt("seeds") })
      }
      adapter.notifyDataSetChanged()
      resultList.setSelection(0)
    }
    fun clear() { pending?.cancel(); results=emptyList(); render() }
    var season=0
    var episode=0
    val isSeries=media?.optString("kind") in listOf("series","anime")
    val anime=media?.optString("kind")=="anime"
    val guide=media?.optJSONArray("guide") ?: JSONArray()
    val seasons=sortedMapOf<Int,MutableMap<Int,String>>()
    for(i in 0 until guide.length()) {
      val v=guide.getJSONObject(i)
      seasons.getOrPut(v.getInt("season")) { sortedMapOf() }[v.getInt("episode")]=v.optString("title")
    }
    if(anime) {
      val n=Regex("(?i)season\\s*(\\d+)").find(initial)?.groupValues?.get(1)?.toIntOrNull() ?: 1
      for(i in 1..(media?.optInt("episodes") ?: 0).coerceAtMost(5000)) seasons.getOrPut(n) { sortedMapOf() }[i]=""
    }
    val seasonButton=pill("Season ▾") {}
    val episodeButton=pill("Episode ▾") {}
    fun label(button:LinearLayout,value:String) {
      button.contentDescription=value
      (button.getChildAt(0) as android.widget.TextView).text=value
    }
    fun refreshPick() {
      clear()
      label(seasonButton,if(season==0) "Season ▾" else "Season $season ▾")
      label(episodeButton,when { season==0 -> "Episode ▾"; episode==0 -> "Whole season ▾"; else -> "Episode $episode ▾" })
      status.text=if(season==0) "Choose a source and tap Search" else if(episode==0) "Season $season · all episodes" else "Season $season · Episode $episode"
    }
    fun chooseNumber(isSeason:Boolean,chosen:(Int)->Unit) {
      val entries=if(isSeason) seasons.keys.toList() else seasons[season]?.keys?.toList().orEmpty()
      val title=if(isSeason) "Season" else "Episode"
      val ids=if(entries.isEmpty()) (1..if(isSeason) 15 else 30).toList() else entries
      val labels=listOf(if(isSeason) "Entire show" else "Whole season","Enter number…") + ids.map { n ->
        val name=if(isSeason) "" else seasons[season]?.get(n).orEmpty()
        "$title $n"+if(name.isBlank()) "" else " · $name"
      }
      android.app.AlertDialog.Builder(this).setTitle(title).setItems(labels.toTypedArray()) { _,i ->
        when(i) {
          0 -> chosen(0)
          1 -> {
            val field=EditText(this).apply { hint=title; inputType=InputType.TYPE_CLASS_NUMBER }
            val prompt=android.app.AlertDialog.Builder(this).setTitle(title).setView(field).setPositiveButton("Apply",null).show()
            prompt.getButton(-1).setOnClickListener {
              val n=field.text.toString().toIntOrNull() ?: 0
              if(n in 1..9999) { prompt.dismiss(); chosen(n) } else field.error="Enter 1 to 9999"
            }
          }
          else -> chosen(ids[i-2])
        }
      }.show()
    }
    seasonButton.setOnClickListener { chooseNumber(true) { season=it; episode=0; refreshPick() } }
    episodeButton.setOnClickListener {
      if(season==0) season=seasons.keys.firstOrNull() ?: 1
      refreshPick()
      chooseNumber(false) { episode=it; refreshPick() }
    }
    var selected:JSONObject?=null
    resultList.setOnItemClickListener { _,_,i,_ ->
      val x=shown[i]
      Sheet(this,"Open torrent").note(x.getString("name"),Color.WHITE)
        .note(bytes(x.optLong("size"))+" · "+x.optInt("seeds")+" seeds · "+source)
        .buttons("Play" to {
          dialog.dismiss()
          torrent("magnet:?xt=urn:btih:"+x.getString("hash")+"&dn="+Uri.encode(x.getString("name")),pick=selected)
        },"Back to results" to {}).show()
    }
    val orders=listOf("Seeds","Smallest","Largest")
    sort.setOnClickListener {
      android.widget.PopupMenu(this,sort).apply {
        orders.forEach { menu.add(it) }
        setOnMenuItemClickListener { item ->
          order=orders.indexOf(item.title.toString())
          sort.contentDescription=orders[order]+" ▾"
          (sort.getChildAt(0) as android.widget.TextView).text=orders[order]+" ▾"
          render(); true
        }
      }.show()
    }
    provider.setOnClickListener {
      android.widget.PopupMenu(this,provider).apply {
        sources.forEach { menu.add(it) }
        setOnMenuItemClickListener { item ->
          source=item.title.toString()
          provider.contentDescription=source+" ▾"
          prefs.edit().putString("source",source).apply()
          (provider.getChildAt(0) as android.widget.TextView).text=source+" ▾"
          clear(); status.text="Tap Search to use $source"; true
        }
      }.show()
    }
    fun runSearch() {
      val query=input.text.toString().trim()
      if(query.isEmpty()) { input.error="Enter a title"; return }
      getSystemService(android.view.inputmethod.InputMethodManager::class.java).hideSoftInputFromWindow(input.windowToken,0)
      input.clearFocus()
      clear()
      status.text="Searching $source…"
      if(source=="YTS" && (season>0 || isSeries)) { status.text="YTS only has films. Choose another source."; return }
      val request=JSONObject().put("season",season).put("episode",episode).put("guide",guide)
        .put("anime",anime).put("series",isSeries || season>0)
      if(query==initial) request.put("id",media?.optString("id"))
      selected=request.takeIf { season>0 }
      pending=App.scope.launch {
        try {
          val data=if(BuildConfig.DEBUG && query=="LayoutTest") org.json.JSONArray().apply {
            for(n in 1..25) put(JSONObject().put("name","Test.Feature.1994.2160p.BluRay.HEVC.10bit.HDR.Audio.Remastered.Extended.Edition.Part.$n").put("size",n*1000000000L).put("seeds",n))
          } else Core.torrents(source,query,request)
          if(!dialog.isShowing || isDestroyed) return@launch
          results=List(data.length()) { data.getJSONObject(it) }
          render()
          status.text=if(results.isEmpty()) "No results · try another source" else "${results.size} results · tap for details"
        } catch(e:kotlinx.coroutines.CancellationException) { throw e }
        catch(e:Exception) { status.text=e.message ?: "Search failed · try again" }
      }
    }
    input.setOnEditorActionListener { _,action,_ -> if(action==EditorInfo.IME_ACTION_SEARCH) { runSearch(); true } else false }
    val body=col(this) {
      setBackgroundColor(Color.parseColor("#080B10"))
      addView(row(context) {
        addView(pill("Close") { dialog.dismiss() })
        addView(text("Search torrents",19f,Color.WHITE,Ui.semi),lp(0,WRAP,1f,l=dp(14)))
      },lp(FILL,dp(52),l=dp(12)))
      addView(row(context) {
        addView(input,lp(0,FILL,1f,r=dp(8)))
        addView(pill("Search",main=true) { runSearch() })
      },lp(FILL,dp(52),l=dp(12),r=dp(12)))
      addView(row(context) {
        addView(provider,lp(0,dp(46),1f,r=dp(8)))
        addView(sort,lp(0,dp(46),1f))
      },lp(FILL,dp(54),l=dp(12),r=dp(12)))
      if(media==null || (isSeries && media.optString("format")!="MOVIE")) addView(row(context) {
        addView(seasonButton,lp(0,dp(46),1f,r=dp(8)))
        addView(episodeButton,lp(0,dp(46),1f))
      },lp(FILL,dp(50),l=dp(12),r=dp(12)))
      addView(status,lp(FILL,WRAP,l=dp(14),t=dp(4),b=dp(8),r=dp(12)))
      addView(resultList,lp(FILL,0,1f))
    }
    dialog.setContentView(body)
    dialog.window?.setSoftInputMode(android.view.WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE or android.view.WindowManager.LayoutParams.SOFT_INPUT_STATE_HIDDEN)
    dialog.setOnDismissListener { pending?.cancel() }
    dialog.show()
    dialog.window?.setLayout(FILL,FILL)
  }
  private fun askLink() {
    warm()
    val e = EditText(this).apply { hint = "magnet:?xt=…  or  https://…"; setTextColor(Color.WHITE); setHintTextColor(Ui.DIM); textSize = 16f; background = Ui.round(Ui.RAISE, dp(6).toFloat()); setPadding(dp(14), dp(12), dp(14), dp(12)); maxLines = 3; inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI; imeOptions = EditorInfo.IME_ACTION_GO }
    lateinit var s: Sheet; s = Sheet(this, "Open a link or torrent").view(e).buttons("Open" to { openLink(e.text.toString()) }, "Cancel" to {}); e.setOnEditorActionListener { _, id, _ -> if (id == EditorInfo.IME_ACTION_GO) { s.close(); openLink(e.text.toString()); true } else false }; s.show()
  }

  // ---------- send from phone ----------
  private fun address(): String? { val c = getSystemService(ConnectivityManager::class.java); return c.getLinkProperties(c.activeNetwork ?: return null)?.linkAddresses?.map { it.address }?.firstOrNull { it is Inet4Address && !it.isLoopbackAddress }?.hostAddress }
  private fun sendFromPhone() {
    val ip = address(); if (ip == null) { toast("Connect the TV to your home network first"); return }
    // The code in the address changes every time, so only someone who sees the TV can send something.
    val code = (1..4).map { "abcdefghjkmnpqrstuvwxyz23456789"[java.security.SecureRandom().nextInt(31)] }.joinToString(""); phone?.close(); var s: Sheet? = null
    val handler = { r: Request, o: java.io.OutputStream ->
      if (!r.path.substringBefore('?').trimEnd('/').equals("/$code", true)) Http.head(o, "404 Not Found", "Content-Length" to 0) else {
        var sent = false; if (r.method == "POST") { val v = Uri.parse("http://x/?" + String(r.body)).getQueryParameter("link")?.trim() ?: ""; if (v.isNotEmpty()) { sent = true; App.ui { s?.close(); openLink(v) } } }
        val h = PAGE.replace("{{note}}", if (sent) "<p class=ok>Sent. Look at the TV.</p>" else "").toByteArray(); Http.head(o, "200 OK", "Content-Type" to "text/html; charset=utf-8", "Content-Length" to h.size, "Cache-Control" to "no-store"); o.write(h) }
    }
    val srv = try { Http(null, 8377, handler) } catch (_: Exception) { Http(null, 0, handler) }; phone = srv; val url = "http://$ip:${srv.port}/$code"
    val m = QRCodeWriter().encode(url, BarcodeFormat.QR_CODE, 0, 0, mapOf(com.google.zxing.EncodeHintType.MARGIN to 2)); val bmp = Bitmap.createBitmap(m.width, m.height, Bitmap.Config.RGB_565); for (y in 0 until m.height) for (x in 0 until m.width) bmp.setPixel(x, y, if (m[x, y]) Color.BLACK else Color.WHITE)
    val q = ImageView(this).apply { setImageBitmap(Bitmap.createScaledBitmap(bmp, dp(200), dp(200), false)) }
    s = Sheet(this, "Send from phone").note("Scan this with a phone on the same Wi-Fi, then paste a magnet link or a video link there.").view(q, dp(200), dp(200)).note(url, Color.WHITE).buttons("Close" to {}); s.closed = { srv.close() }; s.show()
  }

  // ---------- storage permission ----------
  private var then: (() -> Unit)? = null
  private fun hasStorage() = if (Build.VERSION.SDK_INT >= 30) Environment.isExternalStorageManager() || (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.READ_MEDIA_VIDEO) == 0) || (Build.VERSION.SDK_INT < 33 && checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE) == 0) else checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE) == 0
  private fun withStorage(f: () -> Unit) {
    if (hasStorage()) { f(); return }; then = f
    if (Build.VERSION.SDK_INT >= 30) Sheet(this, "Let Penumbra see your files").note("Android opens a settings page. Turn on \"Allow access to manage all files\" there, then press Back. Penumbra uses it to show your videos and USB drives.").buttons("Open settings" to {
      val a = android.provider.Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION
      try { startActivityForResult(Intent(a, Uri.parse("package:$packageName")), 7) } catch (_: Exception) { try { startActivityForResult(Intent(android.provider.Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION), 7) } catch (_: Exception) { askOld() } }
    }, "Cancel" to {}).show() else askOld()
  }
  private fun askOld() = requestPermissions(if (Build.VERSION.SDK_INT >= 33) arrayOf(Manifest.permission.READ_MEDIA_VIDEO) else arrayOf(Manifest.permission.READ_EXTERNAL_STORAGE), 7)
  private fun transfer(export:Boolean) {
    val intent=Intent(if(export) Intent.ACTION_CREATE_DOCUMENT else Intent.ACTION_OPEN_DOCUMENT)
    intent.addCategory(Intent.CATEGORY_OPENABLE)
    intent.type=if(export) "application/json" else "*/*"
    if(export) intent.putExtra(Intent.EXTRA_TITLE,"Penumbra-lists.json")
    startActivityForResult(intent,if(export) 81 else 82)
  }
  override fun onActivityResult(q:Int,r:Int,d:Intent?) {
    super.onActivityResult(q,r,d)
    if(q==7) { granted(); return }
    if(r!=RESULT_OK || q !in 81..82) return
    val uri=d?.data ?: return
    App.scope.launch {
      try {
        if(q==81) {
          val raw=Seen.portable()
          withContext(Dispatchers.IO) { checkNotNull(contentResolver.openOutputStream(uri,"wt")).bufferedWriter().use { it.write(raw) } }
          toast("Exported Watched and Not for me")
        } else {
          val raw=withContext(Dispatchers.IO) {
            checkNotNull(contentResolver.openInputStream(uri)).use { input ->
              val out=java.io.ByteArrayOutputStream()
              val buf=ByteArray(16384)
              while(true) {
                val n=input.read(buf)
                if(n<0) break
                require(out.size()+n<=32*1024*1024)
                out.write(buf,0,n)
              }
              out.toString("UTF-8")
            }
          }
          Seen.restore(raw)
          toast("Merged · ${Seen.all().size} watched or started · ${Seen.hidden().size} not for me")
          if(!isDestroyed) reload()
        }
      } catch(e:Exception) { toast(if(q==81) "Could not export lists" else "Import failed. Check the Penumbra list file and try again.") }
    }
  }
  override fun onRequestPermissionsResult(q: Int, p: Array<out String>, r: IntArray) { if (q == 7) granted() }
  private fun granted() { if (hasStorage()) { then?.invoke(); then = null } else toast("Without this permission Penumbra cannot show your files") }

  // ---------- updates and settings ----------
  private fun askUpdate() {
    val u = App.updater; if (u.progress >= 0) return; if (!u.mayInstall()) { Sheet(this, "One permission first").note("Android asks once whether Penumbra may install its own updates. Turn it on for Penumbra on the page that opens, then press Back and choose Update again.").buttons("Open settings" to { u.askPermission(this) }, "Cancel" to {}).show(); return }
    val s = Sheet(this, "Penumbra ${u.version}"); u.error?.let { s.note(it, Color.parseColor("#FF8D7A")) }; if (u.notes.isEmpty()) s.note("A new version is ready.") else s.note(u.notes.joinToString("\n") { "•  $it" }, Ui.TEXT); s.note("${bytes(u.size)} to download. Android asks you to confirm, then Penumbra opens again."); s.buttons("Update now" to { u.install(this) }, "Later" to {}).show()
  }
  private fun flip(k: String, t: String, sub: String = "") = Item(t, sub, on = Settings.b(k)) { Settings[k] = !Settings.b(k); reload(); keep(t) }
  private fun keep(t: String) { list.post { rows.find(t)?.let { list.findViewHolderForAdapterPosition(it)?.itemView?.requestFocus() } } }
  private fun choice(k:String,t:String,values:List<String>,labels:List<String> = values):Item {
    val index=values.indexOf(Settings.s(k)).coerceAtLeast(0)
    return Item(t,value=labels[index]) { pick(t,labels,index) { Settings[k]=values[it] } }
  }
  private fun number(k:String,t:String,lo:Int,hi:Int,step:Int=1,factor:Int=1):Item {
    val current=Math.round(Settings.d(k)*factor).toInt()
    return Item(t,value=current.toString()) {
      val slider=android.widget.SeekBar(this).apply { max=(hi-lo)/step; progress=(current-lo)/step }
      val title=text("$t · $current",18f)
      slider.setOnSeekBarChangeListener(object:android.widget.SeekBar.OnSeekBarChangeListener {
        override fun onProgressChanged(b:android.widget.SeekBar,p:Int,user:Boolean) { title.text="$t · ${lo+p*step}" }
        override fun onStartTrackingTouch(b:android.widget.SeekBar) {}
        override fun onStopTrackingTouch(b:android.widget.SeekBar) {}
      })
      Sheet(this,t).view(title).view(slider).buttons("Apply" to {
        val n=lo+slider.progress*step
        if(factor==1) Settings[k]=n else Settings[k]=n.toDouble()/factor
        reload()
      },"Cancel" to {}).show()
    }
  }
  private fun keyInput(k:String,t:String):Item = Item(t,value=if(Settings.s(k).isBlank()) "Add" else "Saved") {
    val e=EditText(this).apply { inputType=InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD; setText(Settings.s(k)) }
    Sheet(this,t).view(e).buttons("Save" to { Settings[k]=e.text.toString().trim(); reload() },"Cancel" to {}).show()
  }
  private fun settings():List<Item> {
    val groups=listOf("General","Screen and HDR","Subtitles","Sound","Torrents","Shortcuts","Advanced")
    if(section.isEmpty()) return groups.map { t -> Item(t,value="›") { section=t; reload(0) } }
    return listOf(Item("All settings",value="‹") { section=""; reload(0) }) + when(section) {
      "General" -> listOf(
        flip("resume","Continue where I stopped"),flip("autoNext","Play the next episode automatically"),
        number("seek","Seek step (seconds)",1,60),flip("tapPause","Tap video to play or pause","Double tap the centre to show controls when enabled."),
        Item("Openings and endings", "Found by their name in the file, or by comparing the sound with the other episodes in the folder.", value = SKIP.first { it.first == Settings.s("skip") }.second) { pick("Openings and endings", SKIP.map { it.second }, SKIP.indexOfFirst { it.first == Settings.s("skip") }) { Settings["skip"] = SKIP[it].first } },
        flip("animeAuto", "Give anime its own look", "Penumbra recognises anime and turns Anime4K on for it. Films keep their own settings."),
        Item("Sound for anime", value = if (Settings.s("animeSound") == "ja") "Japanese, with full subtitles" else "As the file says") { pick("Sound for anime", listOf("Japanese, with full subtitles", "As the file says"), if (Settings.s("animeSound") == "ja") 0 else 1) { Settings["animeSound"] = if (it == 0) "ja" else "" } },
        Item("Watched list", head = true), flip("tick", "Tick what I finish", "Films and series you finish here go on your Watched list. To recognise them, their name is looked up on Cinemeta or AniList."),
        Item("Export lists","Save Watched, started titles and Not for me together.") { transfer(true) },
        Item("Import lists","Merge both lists. Newer viewing records win. The file decides conflicts with Not for me.") { transfer(false) },
        flip("updates", "Look for a new version at the start"), Item("Check for updates now", "You have version ${BuildConfig.VERSION_NAME}") { App.scope.launch { try { if (App.updater.check()) askUpdate() else toast("You have the newest version") } catch (_: Exception) { toast("GitHub could not be reached") } } },
        Item("Clear the watch history") { Sheet(this, "Clear the watch history?").note("Penumbra forgets what you watched and where you stopped.").buttons("Clear" to { History.clear(); App.torrents.forget(); Skips.forget(this); toast("Cleared") }, "Cancel" to {}).show() }
      )
      "Screen and HDR" -> listOf(
        choice("hdr","HDR playback",listOf("tv","map"),listOf("Native HDR","Tone map")),
        Item("Native HDR bypasses shaders and colour controls on compatible screens.",head=true),
        choice("tone-mapping","Tone mapping",listOf("spline","bt.2390","reinhard","mobius","hable","clip")),
        choice("gamut-mapping-mode","Gamut mapping",listOf("perceptual","relative","saturation","clip")),
        flip("matchRate","Match frame rate"),flip("fill","Fill screen"),
        choice("deinterlace","Deinterlace",listOf("auto","yes","no")),
        Item("Picture · "+Settings.s("look"),head=true),
        choice("enhance","Upscale filter",listOf("off","film","artcnn","artcnnds"),listOf("Off","FSRCNNX","ArtCNN","ArtCNN DS")),
        flip("denoise","Denoise","Uses the GPU. Turn off if playback stutters."),
        choice("anime","Anime4K",listOf("off","fast","good","best")),
        number("vibrance","Vibrance (%)",0,200,5,100),number("sharpness","Sharpness (%)",0,200,5,100),
        number("saturation","Saturation",-100,100),number("contrast","Contrast",-100,100),
        number("brightness","Brightness",-100,100),number("gamma","Gamma",-100,100),
        number("black","Black level (‰)",0,60,1,1000),flip("deband","Deband"),
        choice("scale","Upscaling",listOf("ewa_lanczossharp","ewa_lanczos","lanczos","spline36","bilinear")),
        choice("dscale","Downscaling",listOf("mitchell","lanczos","bilinear"))
      )
      "Subtitles" -> listOf(
        Item("Languages", "In order of preference", value = Settings.langs().joinToString(", ") { langNames[it] ?: it }) { chooseLangs() }, flip("subAuto", "Find subtitles by themselves", "Looks for your first language when the film has none."),
        number("subSize","Size",20,90),number("subPos","Position",50,100),
        choice("subColor","Colour",listOf("#DDDDDD","#FFFFFF","#FFFF00","#FFE0A0"),listOf("Light grey","White","Yellow","Cream")),
        choice("subFont","Font",listOf("sans-serif","serif","monospace")),
        flip("bold","Bold"),flip("subBox","Background box"),flip("overrideAss","Override ASS styling"),
        Item("Sources",head=true),flip("opensubtitles","OpenSubtitles"),flip("yify","YIFY"),flip("gestdown","Gestdown"),
        flip("subsro","Subs.ro"),keyInput("key_subsro","Subs.ro API key"),flip("subdl","SubDL"),keyInput("key_subdl","SubDL API key")
      )
      "Sound" -> listOf(number("volume","Player volume (%)",0,100),flip("night","Night mode"),
        flip("passthrough","Audio passthrough","For compatible external receivers"),
        choice("audioLang","Preferred audio",listOf("","ro","en","ja","fr","es","de","it","ko","zh"),listOf("Default","Romanian","English","Japanese","French","Spanish","German","Italian","Korean","Chinese")))
      "Torrents" -> listOf(flip("keepTorrents", "Keep downloaded files", "Off deletes the film when you stop watching, to save space."), Item("Upload limit", value = "${Settings.i("upload")} KB/s") { val o = listOf(50, 200, 500, 1000, 3000); pick("Upload limit", o.map { "$it KB/s" }, o.indexOf(Settings.i("upload"))) { Settings["upload"] = o[it]; toast("Used the next time Penumbra starts") } })
      "Shortcuts" -> listOf(Item("Double tap left or right","Seek by the interval in General"),Item("Double tap centre","Show or hide player controls"),Item("Long press a poster","Mark as watched or remove the mark"),Item("Back","Close the active panel or return to the last folder"))
      else -> listOf(flip("hwdec","Hardware decoding"),Item("About", "Playback by mpv and FFmpeg. Torrents by libtorrent. Anime4K by bloc97. Film details from Cinemeta and AniList. Free software under the GPL, source on github.com/Bogg96/penumbra"))
    }
  }
  private val SKIP = listOf("button" to "Show a Skip button", "auto" to "Skip them by themselves", "off" to "Leave them alone")
  private var langNames = mapOf("ro" to "Romanian", "en" to "English")
  private fun chooseLangs() { App.scope.launch { langNames = Core.langs(); fun draw() { lateinit var s: Sheet; val cur = Settings.langs(); val l = cur + langNames.keys.filter { it !in cur }; s = Sheet(this@MainActivity, "Subtitle languages").note("The first one you pick is tried first.").choices(l.map { k -> Item(langNames[k] ?: k, value = cur.indexOf(k).let { if (it >= 0) "${it + 1}" else null }) { val n = if (k in cur) cur - k else cur + k; if (n.isNotEmpty()) { Settings["subLangs"] = n.joinToString(","); s.closed = null; s.close(); draw() } } }); s.closed = { reload(); keep("Languages") }; s.show() }; draw() } }
  private fun pick(t: String, l: List<String>, cur: Int, f: (Int) -> Unit) { lateinit var s: Sheet; s = Sheet(this, t).choices(l.mapIndexed { i, x -> Item(x, value = if (i == cur) "Now" else null) { s.close(); f(i); reload(); keep(t) } }, cur.coerceAtLeast(0)).show() }

  @Deprecated("Deprecated in Java") override fun onBackPressed() { if(drawer.visibility==View.VISIBLE) { drawer.visibility=View.GONE; return }
    if(screen=="settings" && section!="") { section=""; reload(0); return }
    val d = dir; when { screen == "dir" && d != null && d != root && d.parentFile != null -> openDir(d.parentFile!!, d); screen != "recent" -> open("recent"); else -> @Suppress("DEPRECATION") super.onBackPressed() } }
  override fun onKeyDown(k: Int, e: KeyEvent): Boolean { if (k == KeyEvent.KEYCODE_DPAD_LEFT && (list.hasFocus() || (wall.focusedChild?.let { wall.getChildAdapterPosition(it) % 5 == 0 } == true) || filters.findFocus()?.let { (it.parent as ViewGroup).indexOfChild(it) == 0 } == true)) { val t = if (screen == "dir") root?.path else screen; (rail.findViewWithTag<View>(t) ?: rail.getChildAt(1)).requestFocus(); return true }; return super.onKeyDown(k, e) }

  inner class Rows : RecyclerView.Adapter<RecyclerView.ViewHolder>() {
    private var l = listOf<Item>(); fun set(x: List<Item>) { l = x; notifyDataSetChanged() }; fun find(t: String) = l.indexOfFirst { it.title == t }.takeIf { it >= 0 }
    override fun getItemCount() = l.size; override fun getItemViewType(p: Int) = if (l[p].head) 1 else 0
    override fun onCreateViewHolder(p: ViewGroup, t: Int): RecyclerView.ViewHolder { val v = if (t == 1) text("", 14.5f, Ui.DIM, Ui.semi).apply { setPadding(dp(14), dp(20), 0, dp(6)) } else RowView(this@MainActivity); v.layoutParams = RecyclerView.LayoutParams(FILL, WRAP).apply { bottomMargin = dp(2) }; return object : RecyclerView.ViewHolder(v) {} }
    override fun onBindViewHolder(h: RecyclerView.ViewHolder, p: Int) { val x = l[p]; if (x.head) (h.itemView as android.widget.TextView).text = x.title else (h.itemView as RowView).show(x) }
  }
  companion object { val PAGE = """<!doctype html><meta name=viewport content="width=device-width,initial-scale=1"><title>Send to Penumbra</title><style>body{background:#000;color:#d3d8df;font:17px/1.45 system-ui;margin:0;padding:28px 22px;max-width:560px}h1{color:#fff;font-size:25px;margin:0 0 6px}textarea{width:100%;height:150px;box-sizing:border-box;background:#1b2029;color:#fff;border:0;border-radius:8px;padding:14px;font:16px system-ui;margin:16px 0}button{background:#7cc4ff;color:#04121f;border:0;border-radius:8px;font:600 17px system-ui;padding:14px 22px;width:100%}.ok{color:#86d6a4}</style><h1>Send to Penumbra</h1>{{note}}<form method=post>Paste a magnet link or a video link.<textarea name=link autofocus placeholder="magnet:?xt=…"></textarea><button>Play on the TV</button></form>""" }
}
