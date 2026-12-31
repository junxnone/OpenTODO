package com.opentodo.app

import android.app.Activity
import android.os.Bundle
import android.widget.LinearLayout
import android.widget.SeekBar
import android.widget.Switch
import android.widget.TextView

/** Widget settings (opened from the gear on the widget): background opacity, finished todos. */
class WidgetSettingsActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    setFinishOnTouchOutside(true)
    val pad = (16 * resources.displayMetrics.density).toInt()

    val label = TextView(this).apply { textSize = 15f }
    val bar = SeekBar(this).apply {
      max = 80 // 20% .. 100%
      progress = WeekWidget.opacity(applicationContext) - 20
    }
    fun showPercent(p: Int) {
      label.text = WeekWidget.tr(applicationContext, "不透明度 $p%", "Opacity $p%")
    }
    showPercent(WeekWidget.opacity(applicationContext))
    bar.setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
      override fun onProgressChanged(s: SeekBar, progress: Int, fromUser: Boolean) {
        showPercent(progress + 20)
        if (fromUser) WeekWidget.setOpacity(applicationContext, progress + 20)
      }

      override fun onStartTrackingTouch(s: SeekBar) {}
      override fun onStopTrackingTouch(s: SeekBar) {}
    })

    val done = Switch(this).apply {
      text = WeekWidget.tr(applicationContext, "显示已完成", "Show finished")
      textSize = 15f
      isChecked = WeekWidget.showDone(applicationContext)
      setOnCheckedChangeListener { _, on -> WeekWidget.setShowDone(applicationContext, on) }
    }

    val layoutSwitch = Switch(this).apply {
      text = WeekWidget.tr(applicationContext, "导航栏在上方(待办从上往下排)", "Navigation on top (todos listed top-down)")
      textSize = 15f
      isChecked = WeekWidget.navOnTop(applicationContext)
      setOnCheckedChangeListener { _, on -> WeekWidget.setNavOnTop(applicationContext, on) }
    }

    setContentView(
      LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(pad, pad, pad, pad)
        addView(TextView(context).apply { text = WeekWidget.tr(applicationContext, "插件设置", "Widget settings"); textSize = 17f })
        addView(label)
        addView(bar)
        addView(done)
        addView(layoutSwitch)
      },
    )
  }
}
