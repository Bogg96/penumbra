package app.penumbra.tv

import android.app.Activity
import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.StateListDrawable
import android.text.TextUtils
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast

object Ui {
  val PANE = Color.parseColor("#11141A"); val RAISE = Color.parseColor("#1B2029"); val TEXT = Color.parseColor("#D3D8DF"); val DIM = Color.parseColor("#8D97A5"); val FLARE = Color.parseColor("#7CC4FF"); val INK = Color.parseColor("#04121F"); val GOLD = Color.parseColor("#E8B94C")
  lateinit var regular: Typeface; lateinit var semi: Typeface; lateinit var wide: Typeface
  fun load(c: Context) { regular = c.resources.getFont(R.font.archivo_regular); semi = c.resources.getFont(R.font.archivo_semibold); wide = c.resources.getFont(R.font.archivo_wide) }
  fun round(color: Int, r: Float) = GradientDrawable().apply { setColor(color); cornerRadius = r }
  /** Everything the remote can land on turns light blue while it is selected. */
  fun focusBg(c: Context, normal: Int = Color.TRANSPARENT, r: Int = 6) = StateListDrawable().apply { addState(intArrayOf(android.R.attr.state_focused), round(FLARE, c.dp(r).toFloat())); addState(intArrayOf(), round(normal, c.dp(r).toFloat())) }
  fun ink(normal: Int) = ColorStateList(arrayOf(intArrayOf(android.R.attr.state_focused), intArrayOf()), intArrayOf(INK, normal))
}
fun Context.dp(v: Int) = (v * resources.displayMetrics.density + .5f).toInt()
fun Context.text(s: CharSequence, size: Float = 16f, color: Int = Ui.TEXT, face: Typeface = Ui.regular, lines: Int = 0) = TextView(this).apply { text = s; textSize = size; setTextColor(color); typeface = face; includeFontPadding = false; setLineSpacing(0f, 1.18f); if (lines > 0) { maxLines = lines; ellipsize = TextUtils.TruncateAt.END } }
fun Context.icon(res: Int, size: Int = 22, tint: ColorStateList = Ui.ink(Ui.TEXT)) = ImageView(this).apply { setImageResource(res); imageTintList = tint; layoutParams = LinearLayout.LayoutParams(dp(size), dp(size)); isDuplicateParentStateEnabled = true }
fun col(c: Context, f: LinearLayout.() -> Unit = {}) = LinearLayout(c).apply { orientation = LinearLayout.VERTICAL; f() }
fun row(c: Context, f: LinearLayout.() -> Unit = {}) = LinearLayout(c).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; f() }
fun lp(w: Int, h: Int, weight: Float = 0f, l: Int = 0, t: Int = 0, r: Int = 0, b: Int = 0) = LinearLayout.LayoutParams(w, h, weight).apply { setMargins(l, t, r, b) }
const val FILL = ViewGroup.LayoutParams.MATCH_PARENT; const val WRAP = ViewGroup.LayoutParams.WRAP_CONTENT
fun Context.toast(s: String) = Toast.makeText(this, s, Toast.LENGTH_LONG).show()

/** One line in a list: icon, title, small text, and a value on the right. */
class RowView(c: Context) : LinearLayout(c) {
  private val ic = c.icon(R.drawable.i_film); private val a = c.text("", 16f, lines = 3); private val b = c.text("", 13.5f, Ui.DIM, lines = 3); private val v = c.text("", 14f, Ui.FLARE, lines = 3).apply { maxWidth=c.dp(118) }; private val bar = Bar(c); private val sw = Switch(c)
  init {
    orientation = HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; isFocusable = true; isClickable = true; background = Ui.focusBg(c); setPadding(c.dp(14), c.dp(10), c.dp(14), c.dp(10)); minimumHeight = c.dp(52)
    a.setTextColor(Ui.ink(Color.WHITE)); b.setTextColor(Ui.ink(Ui.DIM)); v.setTextColor(Ui.ink(Ui.FLARE)); for (x in listOf(a, b, v, sw)) x.isDuplicateParentStateEnabled = true
    addView(ic); addView(col(c) { isDuplicateParentStateEnabled = true; addView(a); addView(b, lp(FILL, WRAP, t = c.dp(3))); addView(bar, lp(FILL, c.dp(3), t = c.dp(7))) }, lp(0, WRAP, 1f, l = c.dp(14))); addView(v, lp(WRAP, WRAP, l = c.dp(14))); addView(sw, lp(c.dp(40), c.dp(22), l = c.dp(14)))
  }
  fun show(x: Item) {
    ic.visibility = if (x.icon == 0) GONE else VISIBLE; if (x.icon != 0) ic.setImageResource(x.icon); a.text = x.title; b.text = x.sub; b.visibility = if (x.sub.isEmpty()) GONE else VISIBLE; v.text = x.value ?: ""; v.visibility = if (x.value == null) GONE else VISIBLE
    bar.part = x.part; bar.visibility = if (x.part > 0) VISIBLE else GONE; sw.visibility = if (x.on == null) GONE else VISIBLE; sw.on = x.on == true; contentDescription = listOf(x.title, x.sub, x.value ?: "", x.on?.let { if (it) "on" else "off" } ?: "").filter { it.isNotEmpty() }.joinToString(", ")
    setOnClickListener { x.click?.invoke() }; if (x.hold != null) setOnLongClickListener { x.hold.invoke(); true } else { setOnLongClickListener(null); isLongClickable = false }
    alpha = if (x.idle) .55f else 1f
  }
}
class Item(val title: String, val sub: String = "", val icon: Int = 0, val value: String? = null, val on: Boolean? = null, val part: Float = 0f, val idle: Boolean = false, val head: Boolean = false, val hold: (() -> Unit)? = null, val step: ((Int) -> Unit)? = null, val click: (() -> Unit)? = null)

class Bar(c: Context) : View(c) { private val p = Paint(Paint.ANTI_ALIAS_FLAG); var part = 0f; set(v) { field = v; invalidate() }
  override fun onDraw(g: Canvas) { val r = height / 2f; p.color = 0x44FFFFFF; g.drawRoundRect(RectF(0f, 0f, width.toFloat(), height.toFloat()), r, r, p); p.color = Ui.FLARE; g.drawRoundRect(RectF(0f, 0f, width * part.coerceIn(0f, 1f), height.toFloat()), r, r, p) } }
class Switch(c: Context) : View(c) { private val p = Paint(Paint.ANTI_ALIAS_FLAG); var on = false; set(v) { field = v; invalidate() }
  override fun drawableStateChanged() { super.drawableStateChanged(); invalidate() }
  override fun onDraw(g: Canvas) { val h = height.toFloat(); val f = drawableState.contains(android.R.attr.state_focused); p.color = if (on) (if (f) 0xFF1D4F7E.toInt() else 0xFF2C6FB0.toInt()) else (if (f) 0x66041220 else 0xFF38414F.toInt()); g.drawRoundRect(RectF(0f, 0f, width.toFloat(), h), h / 2, h / 2, p); p.color = Color.WHITE; g.drawCircle(if (on) width - h / 2 else h / 2, h / 2, h * .36f, p) } }

fun Context.pill(s: String, icon: Int = 0, main: Boolean = false, f: () -> Unit) = LinearLayout(this).apply {
  gravity = Gravity.CENTER; isFocusable = true; isClickable = true; background = Ui.focusBg(this@pill, if (main) 0xFF24465F.toInt() else Ui.RAISE); setPadding(dp(16), 0, dp(16), 0); minimumHeight = dp(44)
  if (icon != 0) addView(icon(icon, 20)); if (s.isNotEmpty()) addView(text(s, 15.5f, face = Ui.semi, lines = 1).apply { setTextColor(Ui.ink(Color.WHITE)); isDuplicateParentStateEnabled = true }, lp(WRAP, WRAP, l = if (icon != 0) dp(9) else 0)); contentDescription = s; setOnClickListener { f() }
}

/** A dialog the remote can use: a title, some text, choices, and buttons. */
class Sheet(val a: Activity, title: String) {
  private val d = android.app.Dialog(a, R.style.Penumbra); val box = col(a) { minimumWidth=a.dp(300); background = Ui.round(Ui.PANE, a.dp(12).toFloat()); setPadding(a.dp(26), a.dp(24), a.dp(26), a.dp(22)) }; var closed: (() -> Unit)? = null
  init { box.addView(a.text(title, 22f, Color.WHITE, Ui.wide)) }
  fun note(s: String, color: Int = Ui.DIM): Sheet { box.addView(a.text(s, 15.5f, color), lp(FILL, WRAP, t = a.dp(10))); return this }
  fun view(v: View, w: Int = FILL, h: Int = WRAP): Sheet { box.addView(v, lp(w, h, t = a.dp(14))); return this }
  fun choices(l: List<Item>, sel: Int = 0): Sheet { val s = android.widget.ScrollView(a).apply { isVerticalScrollBarEnabled = false }; val c = col(a); l.forEachIndexed { i, x -> val r = RowView(a); r.show(x); if (i == sel) r.post { r.requestFocus() }; c.addView(r, lp(FILL, WRAP, b = a.dp(2))) }; box.addView(c, lp(FILL, WRAP, t = a.dp(14))); return this }
  fun buttons(vararg b: Pair<String, () -> Unit>): Sheet { val r = col(a); b.forEachIndexed { i, (t, f) -> val p = a.pill(t, main = i == 0) { close(); f() }; r.addView(p, lp(FILL, WRAP, b = a.dp(6))); if (i == 0) p.post { if (box.findFocus() == null) p.requestFocus() } }; box.addView(r, lp(FILL, WRAP, t = a.dp(20))); return this }
  fun show(): Sheet { val f = FrameLayout(a).apply { setBackgroundColor(0xB0000000.toInt()); addView(android.widget.ScrollView(a).apply { addView(box) },FrameLayout.LayoutParams(WRAP,WRAP,Gravity.CENTER).apply { setMargins(a.dp(8),a.dp(8),a.dp(8),a.dp(8)) }) }; d.setContentView(f); d.window?.setBackgroundDrawableResource(android.R.color.transparent); d.window?.setLayout(FILL, FILL); d.setOnDismissListener { closed?.invoke() }; if (!a.isFinishing) d.show(); return this }
  fun close() { try { d.dismiss() } catch (_: Exception) { } }
}
