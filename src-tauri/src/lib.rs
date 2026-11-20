mod commands;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(commands::export::ExportState::default())
        .invoke_handler(tauri::generate_handler![
            commands::media::file_info,
            commands::export::ffmpeg_status,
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
