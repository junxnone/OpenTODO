package com.opentodo.app

import android.os.Bundle
import android.view.View
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  /** A todo tapped on the home-screen widget: remembered until the web side asks for it. */
  private fun rememberWidgetTarget(intent: android.content.Intent?) {
    val n = intent?.getIntExtra("todogh_open", -1) ?: -1
    if (n > 0) WeekWidget.setOpen(applicationContext, n)
  }

  override fun onNewIntent(intent: android.content.Intent) {
    super.onNewIntent(intent)
    rememberWidgetTarget(intent)
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    rememberWidgetTarget(intent)

    // Edge-to-edge mode: the system no longer shrinks the page when the keyboard opens, it
    // would pan the whole window instead, which pushes the todo list off-screen now that the
    // quick-add bar lives at the bottom. Give the keyboard's height back to the content as
    // bottom padding so the web page is resized and the bottom dock sits above the keyboard.
    //
    // NOTE: this file lives in the generated Android project (src-tauri/gen/android). Re-running
    // `tauri android init` would overwrite it, keep this change if that ever happens.
    val content = findViewById<View>(android.R.id.content)
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
      view.setPadding(0, 0, 0, ime.bottom)
      // Not consumed: the web view still receives the insets for env(safe-area-inset-*).
      insets
    }
  }
}
