//! Native reminders. All the work is done by the Kotlin plugin `ReminderPlugin` (Android): on mobile
//! Tauri forwards `plugin:reminders|<command>` calls that have no Rust handler to it. On other
//! platforms the commands simply fail and the web side ignores that.

use tauri::plugin::{Builder, TauriPlugin};
use tauri::Runtime;

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("reminders")
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            _api.register_android_plugin("com.opentodo.app", "ReminderPlugin")?;
            Ok(())
        })
        .build()
}
