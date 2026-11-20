//! Preview copies. The preview player can't play every format (MKV, AVI, HEVC, ...), so for those a smaller,
//! easy-to-play copy is made in the background with FFmpeg and used in the preview. The export always reads the
//! original file. Copies are kept in the app's `data/previews` folder and reused the next time.

use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant, UNIX_EPOCH};

use serde::Serialize;
use tauri::{AppHandle, Emitter};

use super::export::ffmpeg::{app_ffmpeg_folder, find_ffmpeg, hide_window};

/// How far a preview copy is: `progress` is 0 to 1.
#[derive(Serialize, Clone)]
struct PreviewProgress {
    path: String,
    progress: f64,
}

/// Where preview copies go: next to the app (so uninstalling removes them), or the temp folder if that can't be written.
fn previews_folder() -> PathBuf {
    let own = app_ffmpeg_folder().and_then(|f| f.parent().map(|p| p.join("data").join("previews")));
    if let Some(folder) = own {
        if std::fs::create_dir_all(&folder).is_ok() {
            return folder;
        }
    }
    let fallback = std::env::temp_dir().join("flash-video-previews");
    let _ = std::fs::create_dir_all(&fallback);
    fallback
}

/// The same file (same place, size and time) always gets the same name, so its copy is reused.
pub fn cache_name(path: &str, size: u64, modified_seconds: u64, sound_only: bool) -> String {
    let mut hasher = DefaultHasher::new();
    (path, size, modified_seconds, sound_only).hash(&mut hasher);
    format!("{:016x}.{}", hasher.finish(), if sound_only { "m4a" } else { "mp4" })
}

/// The FFmpeg arguments for the copy: 720p at most, H.264 + AAC (or just AAC for sound), quick to open and seek.
pub fn preview_args(input: &str, output: &str, sound_only: bool) -> Vec<String> {
    let mut args: Vec<String> = ["-y", "-v", "error", "-nostdin", "-i", input].iter().map(|s| (*s).to_owned()).collect();
    if sound_only {
        args.extend(["-vn", "-c:a", "aac", "-b:a", "160k"].map(str::to_owned));
    } else {
        args.extend(["-map", "0:v:0", "-map", "0:a:0?", "-vf", "scale=-2:min(720\\,ih)"].map(str::to_owned));
        args.extend(["-c:v", "libx264", "-preset", "veryfast", "-crf", "27", "-pix_fmt", "yuv420p"].map(str::to_owned));
        args.extend(["-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart"].map(str::to_owned));
    }
    args.extend(["-progress", "pipe:1", "-nostats", "-f", if sound_only { "ipod" } else { "mp4" }, output].map(str::to_owned));
    args
}

/// Seconds converted so far, from one line of FFmpeg's `-progress` output (it says "out_time_us=..." or "out_time_ms=...").
pub fn progress_seconds(line: &str) -> Option<f64> {
    let value = line.strip_prefix("out_time_us=").or_else(|| line.strip_prefix("out_time_ms="))?;
    value.trim().parse::<f64>().ok().map(|microseconds| microseconds / 1_000_000.0)
}

fn modified_seconds(path: &Path) -> u64 {
    std::fs::metadata(path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_secs())
}

/// `report` is told how far along it is (0 to 1).
fn make(path: &str, duration: f64, sound_only: bool, report: &dyn Fn(f64)) -> Result<String, String> {
    let source = Path::new(path);
    let size = std::fs::metadata(source).map_err(|e| format!("Cannot read {path}: {e}"))?.len();
    let output = previews_folder().join(cache_name(path, size, modified_seconds(source), sound_only));

    // Already made earlier?
    if std::fs::metadata(&output).map(|m| m.len() > 0).unwrap_or(false) {
        return Ok(output.to_string_lossy().into_owned());
    }

    let ffmpeg = find_ffmpeg().ok_or("FFmpeg was not found.")?;
    let part = output.with_extension(format!("{}.part", output.extension().and_then(|e| e.to_str()).unwrap_or("tmp")));
    let _ = std::fs::remove_file(&part);

    let mut command = Command::new(ffmpeg);
    command
        .args(preview_args(path, &part.to_string_lossy(), sound_only))
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    hide_window(&mut command);
    let mut child = command.spawn().map_err(|e| format!("Could not start FFmpeg: {e}"))?;

    let stdout = child.stdout.take().ok_or("Could not read FFmpeg's progress.")?;
    let mut last = Instant::now() - Duration::from_secs(1);
    for line in BufReader::new(stdout).lines().map_while(Result::ok) {
        if let Some(seconds) = progress_seconds(&line) {
            if last.elapsed() >= Duration::from_millis(400) && duration > 0.0 {
                last = Instant::now();
                report((seconds / duration).clamp(0.0, 1.0));
            }
        }
    }
    let finished = child.wait_with_output().map_err(|e| e.to_string())?;
    if !finished.status.success() {
        let _ = std::fs::remove_file(&part);
        let message = String::from_utf8_lossy(&finished.stderr).trim().to_owned();
        return Err(if message.is_empty() { "FFmpeg could not convert the file.".into() } else { message });
    }
    std::fs::rename(&part, &output).map_err(|e| format!("Could not save the preview copy: {e}"))?;
    Ok(output.to_string_lossy().into_owned())
}

/// Make (or find) the preview copy of a file. Returns the copy's path; sends `preview-progress` events meanwhile.
#[tauri::command]
pub async fn make_preview(app: AppHandle, path: String, duration: f64, sound_only: bool) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let tell = |progress: f64| {
            let _ = app.emit("preview-progress", PreviewProgress { path: path.clone(), progress });
        };
        make(&path, duration, sound_only, &tell)
    })
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_same_file_gets_the_same_name_and_a_changed_file_a_new_one() {
        let a = cache_name("C:/v/a.mkv", 100, 5, false);
        assert_eq!(a, cache_name("C:/v/a.mkv", 100, 5, false));
        assert_ne!(a, cache_name("C:/v/a.mkv", 101, 5, false), "size changed");
        assert_ne!(a, cache_name("C:/v/a.mkv", 100, 6, false), "edited later");
        assert!(a.ends_with(".mp4") && cache_name("C:/s.wma", 1, 1, true).ends_with(".m4a"));
    }

    #[test]
    fn video_copies_are_small_h264_and_sound_copies_are_aac() {
        let video = preview_args("in.mkv", "out.mp4.part", false).join(" ");
        assert!(video.contains("scale=-2:min(720\\,ih)") && video.contains("libx264") && video.contains("-map 0:a:0?"), "{video}");
        assert!(video.ends_with("-progress pipe:1 -nostats -f mp4 out.mp4.part"), "{video}");
        let sound = preview_args("in.wma", "out.m4a.part", true).join(" ");
        assert!(sound.contains("-vn -c:a aac") && sound.contains("-f ipod"), "{sound}");
    }

    #[test]
    fn progress_lines_are_read() {
        assert_eq!(progress_seconds("out_time_us=2500000"), Some(2.5));
        assert_eq!(progress_seconds("out_time_ms=1000000"), Some(1.0));
        assert_eq!(progress_seconds("frame=12"), None);
        assert_eq!(progress_seconds("out_time_us=N/A"), None);
    }

    /// Real conversion. Needs FFmpeg and a file in any format:
    /// `FLASH_TEST_FILE=path-to-clip.mkv cargo test real_preview -- --ignored --nocapture` (add FLASH_TEST_SOUND=1 for a sound file).
    #[test]
    #[ignore]
    fn real_preview_is_made_and_reused() {
        let file = std::env::var("FLASH_TEST_FILE").expect("set FLASH_TEST_FILE");
        let sound_only = std::env::var("FLASH_TEST_SOUND").is_ok();
        let seconds: f64 = std::env::var("FLASH_TEST_DURATION").ok().and_then(|d| d.parse().ok()).unwrap_or(5.0);
        let last = std::cell::Cell::new(0.0);
        let first = make(&file, seconds, sound_only, &|p| last.set(p)).expect("preview");
        println!("made {first} (last progress {:.2})", last.get());
        assert!(std::fs::metadata(&first).unwrap().len() > 0);
        let again = make(&file, seconds, sound_only, &|_| {}).expect("preview again");
        assert_eq!(first, again, "the second time the copy is reused");
    }

    #[test]
    fn modified_time_of_a_missing_file_is_zero() {
        assert_eq!(modified_seconds(Path::new("Z:/does/not/exist")), 0);
    }
}
