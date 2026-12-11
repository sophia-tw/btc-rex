/// All market and chain data is fetched from the web view through the HTTP
/// plugin (so cross-origin APIs such as Yahoo Finance work). The Rust side only
/// hosts the window; there is no server and nothing is stored except the
/// web view's own localStorage (window settings).
///
/// On macOS the app lives in the notch (see notch.rs); elsewhere it is an
/// ordinary window.
#[cfg(target_os = "macos")]
mod notch;

/// Notch geometry and whether it is open; null outside macOS.
#[tauri::command]
fn notch_state(app: tauri::AppHandle) -> serde_json::Value {
    #[cfg(target_os = "macos")]
    {
        use tauri::Manager;
        if let Some(s) = app.try_state::<notch::Shared>() {
            if let Ok(st) = s.lock() {
                return serde_json::to_value(notch::snapshot(&st)).unwrap_or_default();
            }
        }
    }
    let _ = app;
    serde_json::Value::Null
}

/// Keep the notch open even when the cursor leaves it.
#[tauri::command]
fn notch_set_pinned(app: tauri::AppHandle, pinned: bool) {
    #[cfg(target_os = "macos")]
    {
        use tauri::Manager;
        if let Some(s) = app.try_state::<notch::Shared>() {
            if let Ok(mut st) = s.lock() {
                st.pinned = pinned;
            }
        }
    }
    let _ = (app, pinned);
}

/// The notch app has no Dock icon or menu, so it needs its own way out.
#[tauri::command]
fn quit(app: tauri::AppHandle) {
    app.exit(0);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_http::init())
        .invoke_handler(tauri::generate_handler![notch_state, notch_set_pinned, quit])
        .setup(|app| {
            #[cfg(target_os = "macos")]
            {
                notch::setup(app)?;
            }
            #[cfg(not(target_os = "macos"))]
            {
                use tauri::{WebviewUrl, WebviewWindowBuilder};
                WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                    .title("BTC Rex")
                    .inner_size(640.0, 410.0)
                    .min_inner_size(400.0, 260.0)
                    .build()?;
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running BTC Rex");
}
