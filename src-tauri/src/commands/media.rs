//! Commands about media files on disk.

use serde::Serialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileInfo {
    pub size: u64,
    /// Does the file have a sound track? (Needs FFprobe; `false` if it can't be asked.)
    pub has_audio: bool,
}

/// Returns basic facts about a file the user imported.
#[tauri::command]
pub fn file_info(path: String) -> Result<FileInfo, String> {
    let meta = std::fs::metadata(&path).map_err(|e| format!("Cannot read {path}: {e}"))?;
    if !meta.is_file() {
        return Err(format!("{path} is not a file"));
    }
    Ok(FileInfo { size: meta.len(), has_audio: super::export::has_sound(&path) })
}
