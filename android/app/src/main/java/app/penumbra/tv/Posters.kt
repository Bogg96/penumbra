package app.penumbra.tv

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.util.LruCache
import android.view.Gravity
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import androidx.recyclerview.widget.RecyclerView
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/** Loads posters, and keeps them in memory and on the box. */
object Pictures {
  private val mem = object : LruCache<String, Bitmap>(48 shl 20) { override fun sizeOf(k: String, v: Bitmap) = v.byteCount }; private val pool = Executors.newFixedThreadPool(4)
  fun into(v: ImageView, url: String) {
    v.tag = url; val b = mem.get(url); v.setImageBitmap(b); if (b != null || !url.startsWith("https://")) return
    val f = File(File(v.context.cacheDir, "posters").apply { mkdirs() }, "%08x%08x".format(url.hashCode(), url.reversed().hashCode()))
    pool.execute { try {
      if (v.tag != url) return@execute; if (!f.exists()) { val c = URL(url).openConnection() as HttpURLConnection; c.connectTimeout = 10000; c.readTimeout = 15000; c.setRequestProperty("User-Agent", "Penumbra-TV"); val n = File(f.path + ".new"); c.inputStream.use { i -> n.outputStream().use { i.copyTo(it) } }; n.renameTo(f) }
      val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }; BitmapFactory.decodeFile(f.path, o); var s = 1; while (o.outWidth / (s * 2) >= 240) s *= 2; val p = BitmapFactory.decodeFile(f.path, BitmapFactory.Options().apply { inSampleSize = s; inPreferredConfig = Bitmap.Config.RGB_565 }) ?: run { f.delete(); return@execute }
      mem.put(url, p); App.ui { if (v.tag == url) v.setImageBitmap(p) }
    } catch (_: Exception) { } }
  }
  fun tidy(c: Context) { File(c.cacheDir, "posters").listFiles()?.sortedByDescending { it.lastModified() }?.drop(600)?.forEach { it.delete() } }
}

private class PosterView(c: Context) : LinearLayout(c) {
  val pic = ImageView(c).apply { scaleType = ImageView.ScaleType.CENTER_CROP; background = Ui.round(Color.parseColor("#12161C"), c.dp(6).toFloat()); clipToOutline = true }; val a = c.text("", 14.5f, face = Ui.semi, lines = 1); val b = c.text("", 12.5f, Ui.DIM, lines = 2)
  val rate = c.text("", 13f, Color.WHITE, Ui.semi).apply { setPadding(c.dp(6), c.dp(3), c.dp(6), c.dp(3)); background = Ui.round(0xD8040A0E.toInt(), c.dp(4).toFloat()) }; val tick = c.icon(R.drawable.i_check, 18, android.content.res.ColorStateList.valueOf(Ui.INK)).apply { setPadding(c.dp(4), c.dp(4), c.dp(4), c.dp(4)); background = Ui.round(Ui.FLARE, c.dp(20).toFloat()) }
  init {
    orientation = VERTICAL; isFocusable = true; isClickable = true; background = Ui.focusBg(c, r = 9); setPadding(c.dp(7), c.dp(7), c.dp(7), c.dp(8)); a.setTextColor(Ui.ink(Color.WHITE)); b.setTextColor(Ui.ink(Ui.DIM)); a.isDuplicateParentStateEnabled = true; b.isDuplicateParentStateEnabled = true; b.minLines = 2
    addView(FrameLayout(c).apply { addView(pic, FrameLayout.LayoutParams(FILL, FILL)); addView(rate, FrameLayout.LayoutParams(WRAP, WRAP, Gravity.BOTTOM or Gravity.START).apply { setMargins(c.dp(6), 0, 0, c.dp(6)) }); addView(tick, FrameLayout.LayoutParams(c.dp(28), c.dp(28), Gravity.TOP or Gravity.END).apply { setMargins(0, c.dp(6), c.dp(6), 0) }) }, lp(FILL, 0)); addView(a, lp(FILL, WRAP, t = c.dp(8))); addView(b, lp(FILL, WRAP, t = c.dp(3)))
  }
  override fun onMeasure(w: Int, h: Int) { getChildAt(0).layoutParams.height = (MeasureSpec.getSize(w) - paddingLeft - paddingRight) * 3 / 2; super.onMeasure(w, h) }
}
fun JSONArray?.words(n: Int = 9): List<String> = if (this == null) emptyList() else List(minOf(n, length())) { optString(it) }

/** A wall of posters. */
class Posters(val open: (JSONObject) -> Unit, val hold: (JSONObject) -> Unit, val end: () -> Unit) : RecyclerView.Adapter<RecyclerView.ViewHolder>() {
  val l = ArrayList<JSONObject>()
  fun set(x: List<JSONObject>) { l.clear(); l += x; notifyDataSetChanged() }
  fun add(x: List<JSONObject>) { val has = l.map { it.optString("id") }.toHashSet(); val n = x.filter { it.optString("id") !in has }; val at = l.size; l += n; notifyItemRangeInserted(at, n.size) }
  fun remove(id: String): Int { val i = l.indexOfFirst { it.optString("id") == id }; if (i >= 0) { l.removeAt(i); notifyItemRemoved(i) }; return i }
  override fun getItemCount() = l.size
  override fun onCreateViewHolder(p: ViewGroup, t: Int): RecyclerView.ViewHolder = object : RecyclerView.ViewHolder(PosterView(p.context).apply { layoutParams = RecyclerView.LayoutParams(FILL, WRAP) }) {}
  override fun onBindViewHolder(h: RecyclerView.ViewHolder, p: Int) {
    val x = l[p]; val v = h.itemView as PosterView; v.a.text = x.optString("title"); val st = x.optString("state"); val year = if (x.isNull("year")) "" else x.optString("year")
    v.b.text = if (st == "started" && !x.isNull("episode")) "Up to season ${x.optInt("season", 1)}, episode ${x.optInt("episode")}" else x.optString("why").ifEmpty { (listOf(year) + x.optJSONArray("genres").words(1)).filter { it.isNotEmpty() }.joinToString(", ") }
    val r = x.optDouble("rating", 0.0); v.rate.text = String.format(java.util.Locale.ROOT, "%.1f", r); v.rate.visibility = if (r > 0) android.view.View.VISIBLE else android.view.View.GONE; v.tick.visibility = if (st == "seen") android.view.View.VISIBLE else android.view.View.GONE; Pictures.into(v.pic, x.optString("poster"))
    v.contentDescription = v.a.text.toString() + ", " + v.b.text; v.setOnClickListener { open(x) }; v.setOnLongClickListener { hold(x); true }; if (p >= l.size - 8) v.post { end() }
  }
}
