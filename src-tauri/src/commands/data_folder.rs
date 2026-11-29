//! Where the app keeps the files it makes (preview copies, cut-outs, AI models). They live in a `data` folder next
//! to the app, so uninstalling the app removes them too (see `installer-hooks.nsh`). If that folder can't be written
//! (a read-only install), the temp folder is used instead.

use std::path::PathBuf;

use super::export::ffmpeg::app_ffmpeg_folder;

/// The folder `data/<name>`, created if needed.
pub fn data_folder(name: &str) -> PathBuf {
    let own = app_ffmpeg_folder().and_then(|f| f.parent().map(|p| p.join("data").join(name)));
    if let Some(folder) = own {
        if std::fs::create_dir_all(&folder).is_ok() {
            return folder;
        }
    }
    let fallback = std::env::temp_dir().join(format!("flash-video-{name}"));
    let _ = std::fs::create_dir_all(&fallback);
    fallback
}
