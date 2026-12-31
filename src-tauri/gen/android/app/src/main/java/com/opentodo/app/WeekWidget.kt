package com.opentodo.app

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.icu.util.ChineseCalendar
import android.text.SpannableString
import android.text.style.StrikethroughSpan
import android.view.View
import android.widget.RemoteViews
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale

/**
 * Home-screen widget: the current week (weekday, day number, lunar date, a dot when the day has
 * open todos) and the todos of the selected day below it.
 *
 * The web side pushes a snapshot of the open todos that have a due date (`ReminderPlugin.widget`);
 * everything else is computed here at draw time, so the widget keeps showing the right week and
 * "today" without the app running. Tapping a day selects it, ‹ › move by a week.
 *
 * NOTE: like Reminders.kt this lives in the generated Android project (src-tauri/gen/android).
 */
class WeekWidget : AppWidgetProvider() {

  override fun onUpdate(ctx: Context, mgr: AppWidgetManager, ids: IntArray) {
    for (id in ids) render(ctx, mgr, id)
  }

  override fun onReceive(ctx: Context, intent: Intent) {
    super.onReceive(ctx, intent)
    val prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    // The widget receiver has to be exported, so any app could send it these actions. Only
    // our own PendingIntents carry the per-install secret; anything else is ignored.
    if (intent.action in CUSTOM_ACTIONS && intent.getStringExtra("k") != secret(ctx)) return
    when (intent.action) {
      ACTION_SELECT -> prefs.edit().putString(KEY_SEL, intent.getStringExtra("date")).apply()
      ACTION_SHIFT -> {
        val cal = parse(prefs.getString(KEY_SEL, null)) ?: today()
        cal.add(Calendar.DAY_OF_MONTH, 7 * intent.getIntExtra("delta", 0))
        prefs.edit().putString(KEY_SEL, fmt(cal)).apply()
      }
      ACTION_TODAY -> prefs.edit().remove(KEY_SEL).apply()
      ACTION_DONE -> addPending(ctx) { it.getJSONArray("done").put(intent.getIntExtra("n", -1)) }
      else -> return
    }
    refreshAll(ctx)
  }

  companion object {
    private const val PREFS = "todogh_widget"
    private const val KEY_DATA = "todos"
    private const val KEY_SEL = "selected"
    private const val ACTION_SELECT = "com.opentodo.app.WIDGET_SELECT"
    private const val ACTION_SHIFT = "com.opentodo.app.WIDGET_SHIFT"
    private const val ACTION_TODAY = "com.opentodo.app.WIDGET_TODAY"
    private const val ACTION_DONE = "com.opentodo.app.WIDGET_DONE"
    private const val KEY_PENDING = "pending"
    private val CUSTOM_ACTIONS = setOf(ACTION_SELECT, ACTION_SHIFT, ACTION_TODAY, ACTION_DONE)

    /** Random per-install value that proves a widget broadcast came from our own PendingIntent. */
    private fun secret(ctx: Context): String {
      val p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      return p.getString("secret", null) ?: java.util.UUID.randomUUID().toString().also { p.edit().putString("secret", it).apply() }
    }
    private const val KEY_OPACITY = "opacity"
    private const val KEY_LAYOUT = "layout"
    private const val KEY_LANG = "lang"
    private const val KEY_SHOW_DONE = "showDone"

    private val DAY_IDS = intArrayOf(
      R.id.d0, R.id.d1, R.id.d2, R.id.d3, R.id.d4, R.id.d5, R.id.d6,
    )
    private val WK = intArrayOf(R.id.wk0, R.id.wk1, R.id.wk2, R.id.wk3, R.id.wk4, R.id.wk5, R.id.wk6)
    private val NUM = intArrayOf(R.id.n0, R.id.n1, R.id.n2, R.id.n3, R.id.n4, R.id.n5, R.id.n6)
    private val LUN = intArrayOf(R.id.l0, R.id.l1, R.id.l2, R.id.l3, R.id.l4, R.id.l5, R.id.l6)
    private val DOT = intArrayOf(R.id.p0, R.id.p1, R.id.p2, R.id.p3, R.id.p4, R.id.p5, R.id.p6)
    private val ROWS = intArrayOf(R.id.r0, R.id.r1, R.id.r2, R.id.r3, R.id.r4, R.id.r5, R.id.r6, R.id.r7)
    private val CHECKS = intArrayOf(R.id.c0, R.id.c1, R.id.c2, R.id.c3, R.id.c4, R.id.c5, R.id.c6, R.id.c7)
    private val ITEMS = intArrayOf(R.id.t0, R.id.t1, R.id.t2, R.id.t3, R.id.t4, R.id.t5, R.id.t6, R.id.t7)
    private val WEEKDAYS = arrayOf("一", "二", "三", "四", "五", "六", "日")
    private val WEEKDAYS_EN = arrayOf("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")
    private val MONTHS_EN = arrayOf("January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December")
    private val LUNAR_DAYS = arrayOf(
      "初一", "初二", "初三", "初四", "初五", "初六", "初七", "初八", "初九", "初十",
      "十一", "十二", "十三", "十四", "十五", "十六", "十七", "十八", "十九", "二十",
      "廿一", "廿二", "廿三", "廿四", "廿五", "廿六", "廿七", "廿八", "廿九", "三十",
    )
    private val LUNAR_MONTHS = arrayOf(
      "正月", "二月", "三月", "四月", "五月", "六月", "七月", "八月", "九月", "十月", "冬月", "腊月",
    )

    private const val ACCENT = 0xFF5B8DEE.toInt()
    private const val MUTED = 0xFF9AA0A6.toInt()

    /** Stores the todos snapshot pushed by the web side and redraws every widget. */
    /** The UI language chosen in the app ("zh" or "en"), pushed along with the data. */
    fun isZh(ctx: Context): Boolean = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_LANG, "zh") != "en"

    fun tr(ctx: Context, zh: String, en: String): String = if (isZh(ctx)) zh else en

    /** true = "classic": navigation row on top, todos below it from the top down. */
    fun navOnTop(ctx: Context): Boolean = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_LAYOUT, "bottom") == "top"

    fun setNavOnTop(ctx: Context, on: Boolean) {
      ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY_LAYOUT, if (on) "top" else "bottom").apply()
      refreshAll(ctx)
    }

    fun setData(ctx: Context, json: String, lang: String) {
      ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY_DATA, json).putString(KEY_LANG, lang).apply()
      refreshAll(ctx)
    }

    fun refreshAll(ctx: Context) {
      val mgr = AppWidgetManager.getInstance(ctx)
      for (id in mgr.getAppWidgetIds(ComponentName(ctx, WeekWidget::class.java))) render(ctx, mgr, id)
    }

    // ---- dates (java.time needs API 26; this app supports 24) --------------------------------

    private fun fmt(c: Calendar) = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(c.time)

    private fun parse(s: String?): Calendar? {
      if (s == null) return null
      return try {
        val f = SimpleDateFormat("yyyy-MM-dd", Locale.US)
        f.isLenient = false
        Calendar.getInstance().apply { time = f.parse(s)!! }
      } catch (_: Exception) {
        null
      }
    }

    private fun today(): Calendar = Calendar.getInstance().apply {
      set(Calendar.HOUR_OF_DAY, 12)
      set(Calendar.MINUTE, 0)
      set(Calendar.SECOND, 0)
    }

    private fun lunarLabel(ctx: Context, c: Calendar): String {
      if (!isZh(ctx)) return ""
      return try {
        val cc = ChineseCalendar(c.time)
        val day = cc.get(ChineseCalendar.DAY_OF_MONTH)
        if (day == 1) {
          (if (cc.get(ChineseCalendar.IS_LEAP_MONTH) == 1) "闰" else "") + LUNAR_MONTHS[cc.get(ChineseCalendar.MONTH)]
        } else {
          LUNAR_DAYS[day - 1]
        }
      } catch (_: Exception) {
        ""
      }
    }

    data class Todo(val number: Int, val due: String, val title: String, val priority: Int, val pending: Boolean = false, val done: Boolean = false)

    // ---- widget settings -------------------------------------------------------------------------
    fun opacity(ctx: Context): Int = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getInt(KEY_OPACITY, 95)

    fun setOpacity(ctx: Context, percent: Int) {
      ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putInt(KEY_OPACITY, percent.coerceIn(20, 100)).apply()
      refreshAll(ctx)
    }

    fun showDone(ctx: Context): Boolean = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(KEY_SHOW_DONE, false)

    fun setShowDone(ctx: Context, on: Boolean) {
      ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean(KEY_SHOW_DONE, on).apply()
      refreshAll(ctx)
    }

    // ---- actions taken on the widget while the app is closed -----------------------------------
    // {"done": [issue numbers ticked off], "create": [{"t": title, "d": due day}]}. The web side
    // takes them (and clears them) next time the app is open, and applies them through its normal
    // sync queue.

    private fun readPending(ctx: Context): JSONObject {
      val raw = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_PENDING, null)
      return try {
        JSONObject(raw ?: "{}").also {
          if (!it.has("done")) it.put("done", JSONArray())
          if (!it.has("create")) it.put("create", JSONArray())
        }
      } catch (_: Exception) {
        JSONObject().put("done", JSONArray()).put("create", JSONArray())
      }
    }

    /** The todo whose edit page should open when the app comes up (tapped on the widget). */
    fun setOpen(ctx: Context, number: Int) = addPending(ctx) { it.put("open", number) }

    fun addPending(ctx: Context, change: (JSONObject) -> Unit) {
      val p = readPending(ctx)
      change(p)
      ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY_PENDING, p.toString()).apply()
      refreshAll(ctx)
    }

    /** Adds a todo typed on the widget for the day currently selected there. */
    fun addCreate(ctx: Context, title: String) {
      val day = fmt(parse(ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_SEL, null)) ?: today())
      addPending(ctx) { it.getJSONArray("create").put(JSONObject().put("t", title).put("d", day)) }
    }

    /** Returns the pending actions as JSON and clears them. */
    fun takePending(ctx: Context): String {
      val raw = readPending(ctx).toString()
      ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(KEY_PENDING).apply()
      return raw
    }

    fun selectedDay(ctx: Context): String =
      fmt(parse(ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_SEL, null)) ?: today())

    private fun loadTodos(ctx: Context): List<Todo> {
      val raw = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_DATA, null) ?: return emptyList()
      return try {
        val arr = JSONArray(raw)
        (0 until arr.length()).map {
          val o = arr.getJSONObject(it)
          Todo(o.optInt("n", -1), o.getString("d"), o.getString("t"), o.optInt("p", -1), false, o.optInt("x", 0) == 1)
        }
      } catch (_: Exception) {
        emptyList()
      }
    }

    private fun broadcast(ctx: Context, action: String, key: String, extraStr: String?, extraInt: Int?): PendingIntent {
      val i = Intent(ctx, WeekWidget::class.java).setAction(action).putExtra("k", secret(ctx))
      if (extraStr != null) i.putExtra(key, extraStr)
      if (extraInt != null) i.putExtra(key, extraInt)
      val code = (action + key + (extraStr ?: extraInt.toString())).hashCode()
      return PendingIntent.getBroadcast(ctx, code, i, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    /** Opens the app on one todo's edit page. */
    private fun openTodo(ctx: Context, number: Int): PendingIntent {
      val launch = (ctx.packageManager.getLaunchIntentForPackage(ctx.packageName) ?: Intent(Intent.ACTION_MAIN).setPackage(ctx.packageName))
        .putExtra("todogh_open", number)
        .setData(android.net.Uri.parse("todogh://todo/$number")) // distinct per todo, so the PendingIntents don't merge
      return PendingIntent.getActivity(ctx, 100 + number, launch, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    private fun openApp(ctx: Context): PendingIntent {
      val launch = ctx.packageManager.getLaunchIntentForPackage(ctx.packageName)
        ?: Intent(Intent.ACTION_MAIN).setPackage(ctx.packageName)
      return PendingIntent.getActivity(ctx, 1, launch, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    fun render(ctx: Context, mgr: AppWidgetManager, widgetId: Int) {
      val prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      val now = today()
      val todayKey = fmt(now)
      val selected = parse(prefs.getString(KEY_SEL, null)) ?: now
      val selKey = fmt(selected)

      // Monday of the selected week.
      val monday = (selected.clone() as Calendar)
      monday.add(Calendar.DAY_OF_MONTH, -((monday.get(Calendar.DAY_OF_WEEK) + 5) % 7))

      val todos = loadTodos(ctx)
      val byDay = todos.groupBy { it.due }

      val top = navOnTop(ctx)
      val zh = isZh(ctx)
      val v = RemoteViews(ctx.packageName, if (top) R.layout.widget_week_top else R.layout.widget_week)
      v.setInt(R.id.bg, "setImageAlpha", opacity(ctx) * 255 / 100)
      v.setTextViewText(
        R.id.title,
        if (zh) "${selected.get(Calendar.YEAR)}年${selected.get(Calendar.MONTH) + 1}月" else "${MONTHS_EN[selected.get(Calendar.MONTH)]} ${selected.get(Calendar.YEAR)}",
      )
      v.setTextViewText(R.id.today, tr(ctx, "今天", "Today"))

      for (i in 0..6) {
        val d = (monday.clone() as Calendar)
        d.add(Calendar.DAY_OF_MONTH, i)
        val key = fmt(d)
        val isSel = key == selKey
        val isToday = key == todayKey
        v.setTextViewText(WK[i], if (zh) WEEKDAYS[i] else WEEKDAYS_EN[i])
        v.setTextViewText(NUM[i], d.get(Calendar.DAY_OF_MONTH).toString())
        v.setTextViewText(LUN[i], lunarLabel(ctx, d))
        v.setInt(NUM[i], "setBackgroundResource", if (isSel) R.drawable.widget_sel else R.drawable.widget_none)
        v.setTextColor(NUM[i], if (isSel) Color.WHITE else if (isToday) ACCENT else Color.WHITE)
        v.setViewVisibility(DOT[i], if ((byDay[key]?.size ?: 0) > 0) View.VISIBLE else View.INVISIBLE)
        v.setOnClickPendingIntent(DAY_IDS[i], broadcast(ctx, ACTION_SELECT, "date", key, null))
      }

      val pending = readPending(ctx)
      val doneNow = (0 until pending.getJSONArray("done").length()).map { pending.getJSONArray("done").getInt(it) }.toSet()
      val typed = pending.getJSONArray("create").let { arr ->
        (0 until arr.length()).map { arr.getJSONObject(it) }.filter { it.getString("d") == selKey }.map { Todo(-1, selKey, it.getString("t"), -1, true) }
      }
      val all = (byDay[selKey] ?: emptyList()).filter { it.number !in doneNow }
      val openOnes = all.filter { !it.done }.sortedBy { if (it.priority < 0) 9 else it.priority }
      val finished = if (showDone(ctx)) all.filter { it.done } else emptyList()
      val dayTodos = openOnes + typed + finished
      // Bottom layout: the list is stacked from the bottom up, the first todo right above the week strip.
      val rows = if (top) ROWS else ROWS.reversedArray()
      val checks = if (top) CHECKS else CHECKS.reversedArray()
      val items = if (top) ITEMS else ITEMS.reversedArray()
      val shown = minOf(dayTodos.size, ITEMS.size - 1)
      val open = openApp(ctx)
      for (i in ITEMS.indices) {
        when {
          i < shown -> {
            val t = dayTodos[i]
            val text = (if (t.priority in 0..3) "P${t.priority} " else "") + t.title + (if (t.pending) tr(ctx, "(待同步)", " (pending)") else "")
            if (t.done) {
              v.setTextViewText(items[i], SpannableString(text).apply { setSpan(StrikethroughSpan(), 0, text.length, 0) })
              v.setTextColor(items[i], MUTED)
              v.setTextViewText(checks[i], "✓"); v.setInt(checks[i], "setBackgroundResource", R.drawable.widget_check_on)
              v.setOnClickPendingIntent(checks[i], if (t.number > 0) openTodo(ctx, t.number) else open)
            } else {
              v.setTextViewText(items[i], text)
              v.setTextColor(items[i], Color.parseColor("#E8EAED"))
              v.setTextViewText(checks[i], ""); v.setInt(checks[i], "setBackgroundResource", R.drawable.widget_check_off)
              // Ticking works on todos that exist on GitHub; one typed here is still waiting.
              if (t.number > 0) v.setOnClickPendingIntent(checks[i], broadcast(ctx, ACTION_DONE, "n", null, t.number))
            }
            v.setOnClickPendingIntent(items[i], if (t.number > 0) openTodo(ctx, t.number) else open)
            v.setViewVisibility(rows[i], View.VISIBLE)
          }
          i == shown && dayTodos.size > shown -> {
            v.setTextViewText(items[i], tr(ctx, "…还有 ${dayTodos.size - shown} 项", "…${dayTodos.size - shown} more"))
            v.setTextColor(items[i], MUTED)
            v.setTextViewText(checks[i], ""); v.setInt(checks[i], "setBackgroundResource", 0)
            v.setOnClickPendingIntent(items[i], open)
            v.setViewVisibility(rows[i], View.VISIBLE)
          }
          else -> v.setViewVisibility(rows[i], View.GONE)
        }
      }

      v.setOnClickPendingIntent(R.id.prev, broadcast(ctx, ACTION_SHIFT, "delta", null, -1))
      v.setOnClickPendingIntent(R.id.next, broadcast(ctx, ACTION_SHIFT, "delta", null, 1))
      v.setOnClickPendingIntent(R.id.today, broadcast(ctx, ACTION_TODAY, "x", "x", null))
      v.setOnClickPendingIntent(
        R.id.add,
        PendingIntent.getActivity(ctx, 2, Intent(ctx, QuickAddActivity::class.java), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE),
      )
      v.setOnClickPendingIntent(R.id.title, open)
      v.setOnClickPendingIntent(
        R.id.settings,
        PendingIntent.getActivity(ctx, 3, Intent(ctx, WidgetSettingsActivity::class.java), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE),
      )
      mgr.updateAppWidget(widgetId, v)
    }
  }
}
