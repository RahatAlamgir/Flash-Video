//! Small helpers that talk to Windows itself.

/// Opens File Explorer with the given file selected.
#[tauri::command]
pub fn reveal_in_folder(path: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;

        // Explorer wants `/select,"C:\path with spaces\file.mp4"` with its own quotes and
        // backslashes. A normal `.arg()` would wrap the whole thing in quotes and Explorer
        // would ignore the file and open the wrong folder. Its exit code is 1 even when it
        // works, so only a failure to start counts as an error.
        let windows_path = path.replace('/', "\\");
        std::process::Command::new("explorer.exe")
            .raw_arg(format!("/select,\"{windows_path}\""))
            .spawn()
            .map(|_| ())
            .map_err(|e| format!("Could not open File Explorer: {e}"))
    }
    #[cfg(not(windows))]
    {
        let _ = path;
        Err("Showing a file in a folder is only supported on Windows.".into())
    }
}
