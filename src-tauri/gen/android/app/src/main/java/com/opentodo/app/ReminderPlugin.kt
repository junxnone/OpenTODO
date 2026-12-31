package com.opentodo.app

import android.app.Activity
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin

@InvokeArg
class ReminderArg {
  var id: Int = 0
  /** Trigger time, epoch milliseconds. */
  var at: Long = 0
  var title: String = ""
  var body: String = ""
}

@InvokeArg
class ScheduleArgs {
  var reminders: Array<ReminderArg> = arrayOf()
}

@InvokeArg
class CancelArgs {
  var ids: IntArray = intArrayOf()
}

@InvokeArg
class WidgetArgs {
  /** JSON array of {d: due date, t: title, p: priority} for the open todos that have a due date. */
  var data: String = "[]"
  /** UI language of the app ("zh" / "en"). */
  var lang: String = "zh"
}

/** The web side talks to this through `invoke("plugin:reminders|<command>")`. */
@TauriPlugin
class ReminderPlugin(private val activity: Activity) : Plugin(activity) {

  @Command
  fun schedule(invoke: Invoke) {
    val args = invoke.parseArgs(ScheduleArgs::class.java)
    Reminders.schedule(activity, args.reminders.map { Reminders.Item(it.id, it.at, it.title, it.body) })
    invoke.resolve()
  }

  @Command
  fun cancel(invoke: Invoke) {
    val args = invoke.parseArgs(CancelArgs::class.java)
    Reminders.cancel(activity, args.ids.toList())
    invoke.resolve()
  }

  /** Hands the home-screen widget the todos it should show (see WeekWidget.kt). */
  @Command
  fun widget(invoke: Invoke) {
    val args = invoke.parseArgs(WidgetArgs::class.java)
    WeekWidget.setData(activity, args.data, args.lang)
    invoke.resolve()
  }

  /** What was done on the widget while the app was closed; returned once, then cleared. */
  @Command
  fun widgetActions(invoke: Invoke) {
    val ret = JSObject()
    ret.put("data", WeekWidget.takePending(activity))
    invoke.resolve(ret)
  }

  @Command
  fun pending(invoke: Invoke) {
    val ret = JSObject()
    ret.put("ids", JSArray(Reminders.pending(activity)))
    invoke.resolve(ret)
  }
}
