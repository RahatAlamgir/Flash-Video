mod commands;

/// Everything the app stores (the web view's profile: settings, caches) goes in a `data` folder inside the
/// app's own folder, so nothing is left in AppData and uninstalling the app takes it all away. If that folder
/// can't be written to (e.g. the app sits in a read-only place), Windows' usual AppData location is used instead.
fn keep_app_data_in_the_app_folder() {
    let Some(folder) = std::env::current_exe().ok().and_then(|exe| exe.parent().map(|dir| dir.join("data"))) else {
        return;
    };
    let writable = std::fs::create_dir_all(&folder).is_ok() && {
        let probe = folder.join(".write-test");
        let ok = std::fs::write(&probe, b"x").is_ok();
        let _ = std::fs::remove_file(&probe);
        ok
    };
    if writable {
        // SAFETY: called first thing in `run`, before the app starts any other threads.
        unsafe { std::env::set_var("WEBVIEW2_USER_DATA_FOLDER", folder.join("webview")) };
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // The installer runs the app once in this mode to fetch FFmpeg (no window opens).
    if std::env::args().nth(1).as_deref() == Some("--install-ffmpeg") {
        std::process::exit(commands::ffmpeg_setup::install_for_installer());
    }
    keep_app_data_in_the_app_folder();
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(commands::export::ExportState::default())
        .invoke_handler(tauri::generate_handler![
            commands::media::file_info,
            commands::media::media_probe,
            commands::preview::make_preview,
            commands::cutout::cutout_status,
            commands::cutout::cutout_download_size,
            commands::cutout::cutout_install,
            commands::cutout::cutout_install_cancel,
            commands::cutout::cutout_make,
            commands::cutout::cutout_image,
            commands::cutout::cutout_cancel,
            commands::export::ffmpeg_status,
            commands::ffmpeg_setup::ffmpeg_download,
            commands::ffmpeg_setup::ffmpeg_download_cancel,
            commands::export::detect_encoders,
            commands::export::start_export,
            commands::export::cancel_export,
            commands::system::reveal_in_folder,
            commands::visuals::video_filmstrip,
            commands::visuals::audio_waveform,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Flash Video");
}
