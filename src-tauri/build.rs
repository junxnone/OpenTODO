fn main() {
    // `reminders` is a plugin that ships inside this app (Kotlin side: gen/android/.../ReminderPlugin.kt).
    // Its commands need permissions like any other plugin's.
    tauri_build::try_build(
        tauri_build::Attributes::new().plugin(
            "reminders",
            tauri_build::InlinedPlugin::new()
                .commands(&["schedule", "cancel", "pending", "widget", "widgetActions"])
                .default_permission(tauri_build::DefaultPermissionRule::AllowAllCommands),
        ),
    )
    .expect("failed to run tauri-build");
}
