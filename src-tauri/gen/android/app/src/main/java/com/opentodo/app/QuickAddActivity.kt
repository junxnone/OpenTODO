package com.opentodo.app

import android.app.Activity
import android.os.Bundle
import android.view.Gravity
import android.view.WindowManager
import android.view.inputmethod.EditorInfo
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView

/**
 * Small dialog opened by the widget's "+": type a title, tap add. The todo is kept in the
 * widget's pending list for the selected day and is created on GitHub the next time the app
 * is opened (see WeekWidget.addCreate and the web side's `takeWidgetActions`).
 */
class QuickAddActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    setFinishOnTouchOutside(true)
    window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_VISIBLE or WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)

    val pad = (16 * resources.displayMetrics.density).toInt()
    val input = EditText(this).apply {
      hint = WeekWidget.tr(applicationContext, "添加待办… 如:写报告 !p1", "Add a todo… e.g. write report !p1")
      isSingleLine = true
      imeOptions = EditorInfo.IME_ACTION_DONE
      requestFocus()
    }
    fun submit() {
      val text = input.text.toString().trim()
      if (text.isNotEmpty()) WeekWidget.addCreate(applicationContext, text)
      finish()
    }
    input.setOnEditorActionListener { _, _, _ ->
      submit()
      true
    }

    val buttons = LinearLayout(this).apply {
      gravity = Gravity.END
      addView(Button(context).apply { text = WeekWidget.tr(applicationContext, "取消", "Cancel"); setOnClickListener { finish() } })
      addView(Button(context).apply { text = WeekWidget.tr(applicationContext, "添加", "Add"); setOnClickListener { submit() } })
    }
    val title = TextView(this).apply {
      text = WeekWidget.tr(applicationContext, "新建待办", "New todo") + " · ${WeekWidget.selectedDay(applicationContext)}"
      textSize = 16f
    }
    setContentView(
      LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(pad, pad, pad, pad)
        addView(title)
        addView(input)
        addView(buttons)
      },
    )
  }
}
