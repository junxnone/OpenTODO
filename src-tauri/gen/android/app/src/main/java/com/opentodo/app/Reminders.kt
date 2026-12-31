package com.opentodo.app

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import org.json.JSONObject

/**
 * Native reminders.
 *
 * Why not the notification plugin's scheduler: on some phones (ColorOS) it ends up as an inexact
 * alarm with a time window, which the system postpones by days once the app is in the background.
 * `AlarmManager.setAlarmClock` is the alarm type clock apps use: it is exact, it is not subject to
 * battery-saving deferral or alignment, and it needs no special permission.
 *
 * NOTE: this file lives in the generated Android project (src-tauri/gen/android). Re-running
 * `tauri android init` would overwrite the project, keep these files if that ever happens.
 */
object Reminders {
  const val CHANNEL_ID = "todogh_reminders"
  private const val ACTION = "com.opentodo.app.REMINDER"
  private const val PREFS = "todogh_reminders"
  private const val KEY = "items"

  data class Item(val id: Int, val at: Long, val title: String, val body: String)

  // ---- persistence (survives reboots; used to re-register alarms) ----------------------------

  fun load(ctx: Context): MutableMap<Int, Item> {
    val raw = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null) ?: return mutableMapOf()
    val out = mutableMapOf<Int, Item>()
    try {
      val json = JSONObject(raw)
      for (k in json.keys()) {
        val o = json.getJSONObject(k)
        val id = k.toInt()
        out[id] = Item(id, o.getLong("at"), o.optString("title"), o.optString("body"))
      }
    } catch (_: Exception) {
      // corrupt data: start clean rather than crash
    }
    return out
  }

  private fun save(ctx: Context, items: Map<Int, Item>) {
    val json = JSONObject()
    for ((id, it) in items) {
      json.put(
        id.toString(),
        JSONObject().put("at", it.at).put("title", it.title).put("body", it.body),
      )
    }
    ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, json.toString()).apply()
  }

  // ---- alarms --------------------------------------------------------------------------------

  /** One PendingIntent per reminder id; extras do not take part in matching, action/data/class do. */
  private fun intentFor(ctx: Context, id: Int) =
    Intent(ctx, ReminderReceiver::class.java).apply {
      action = ACTION
      data = Uri.parse("todogh://reminder/$id")
    }

  private fun operation(ctx: Context, item: Item): PendingIntent {
    val intent = intentFor(ctx, item.id).apply {
      putExtra("id", item.id)
      putExtra("title", item.title)
      putExtra("body", item.body)
    }
    return PendingIntent.getBroadcast(ctx, item.id, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  }

  /** Does the system still hold the alarm for this id? (A force-stop removes them all.) */
  private fun alarmExists(ctx: Context, id: Int): Boolean =
    PendingIntent.getBroadcast(ctx, id, intentFor(ctx, id), PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE) != null

  private fun register(ctx: Context, item: Item) {
    val am = ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    val show = ctx.packageManager.getLaunchIntentForPackage(ctx.packageName)?.let {
      PendingIntent.getActivity(ctx, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }
    am.setAlarmClock(AlarmManager.AlarmClockInfo(item.at, show), operation(ctx, item))
  }

  fun schedule(ctx: Context, items: List<Item>) {
    val stored = load(ctx)
    for (item in items) {
      stored[item.id] = item
      register(ctx, item)
    }
    save(ctx, stored)
  }

  fun cancel(ctx: Context, ids: List<Int>) {
    val am = ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    val stored = load(ctx)
    for (id in ids) {
      val pi = PendingIntent.getBroadcast(
        ctx, id, intentFor(ctx, id), PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE,
      )
      if (pi != null) {
        am.cancel(pi)
        pi.cancel()
      }
      stored.remove(id)
    }
    save(ctx, stored)
  }

  /** Ids whose alarm is really registered with the system and not yet due. */
  fun pending(ctx: Context): List<Int> {
    val now = System.currentTimeMillis()
    return load(ctx).values.filter { it.at > now && alarmExists(ctx, it.id) }.map { it.id }
  }

  /** After a reboot or an app update the system has dropped the alarms: register the future ones again. */
  fun restoreAll(ctx: Context) {
    val now = System.currentTimeMillis()
    val stored = load(ctx)
    val keep = stored.filterValues { it.at > now }
    keep.values.forEach { register(ctx, it) }
    if (keep.size != stored.size) save(ctx, keep)
  }

  /** The reminder fired: forget it (the notification itself is not ours to remove). */
  fun forget(ctx: Context, id: Int) {
    val stored = load(ctx)
    if (stored.remove(id) != null) save(ctx, stored)
  }

  // ---- notification --------------------------------------------------------------------------

  fun notify(ctx: Context, id: Int, title: String, body: String) {
    val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      nm.createNotificationChannel(NotificationChannel(CHANNEL_ID, WeekWidget.tr(ctx, "待办提醒", "Todo reminders"), NotificationManager.IMPORTANCE_HIGH))
    }
    val open = ctx.packageManager.getLaunchIntentForPackage(ctx.packageName)?.let {
      PendingIntent.getActivity(ctx, id, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }
    val n = NotificationCompat.Builder(ctx, CHANNEL_ID)
      .setSmallIcon(android.R.drawable.ic_popup_reminder)
      .setContentTitle(title)
      .setContentText(body)
      .setStyle(NotificationCompat.BigTextStyle().bigText(body))
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setCategory(NotificationCompat.CATEGORY_REMINDER)
      .setAutoCancel(true)
      .setContentIntent(open)
      .build()
    try {
      nm.notify(id, n)
    } catch (_: SecurityException) {
      // notification permission was revoked: nothing to show
    }
  }
}
