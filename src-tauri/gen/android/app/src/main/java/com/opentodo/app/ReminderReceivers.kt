package com.opentodo.app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** An alarm went off: show the reminder. */
class ReminderReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val id = intent.getIntExtra("id", -1)
    if (id < 0) return
    Reminders.notify(
      context,
      id,
      intent.getStringExtra("title") ?: WeekWidget.tr(context, "待办提醒", "Todo reminder"),
      intent.getStringExtra("body") ?: "",
    )
    Reminders.forget(context, id)
  }
}

/** Alarms are dropped when the phone restarts or the app is updated: put the future ones back. */
class ReminderBootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    when (intent.action) {
      Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED -> Reminders.restoreAll(context)
    }
  }
}
