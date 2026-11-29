//! Commands about media files on disk: basic facts, and what the preview player can play.

use std::path::Path;
use std::process::{Command, Stdio};

use serde::Serialize;
use serde_json::Value;

use super::export::ffmpeg::{find_ffprobe, hide_window};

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

/// Everything the interface needs to know about a video or sound file, read with FFprobe.
#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MediaProbe {
    /// "video" or "audio"
    pub kind: String,
    pub duration: f64,
    pub width: u32,
    pub height: u32,
    /// Frames per second (0 for sound files).
    pub fps: f64,
    pub has_audio: bool,
    pub size: u64,
    /// Can the preview player play the file as it is? If not, a smaller copy is made for the preview.
    pub direct_play: bool,
}

/// Codecs the preview player (Chromium inside the app window) can play, in the containers it can open.
pub fn can_play_directly(extension: &str, video_codec: Option<&str>, audio_codec: Option<&str>) -> bool {
    let extension = extension.to_ascii_lowercase();
    let sound_ok = |codec: &str| matches!(codec, "aac" | "mp3" | "opus" | "vorbis" | "flac") || codec.starts_with("pcm_");
    match video_codec {
        Some(video) => {
            matches!(extension.as_str(), "mp4" | "m4v" | "mov" | "webm")
                && matches!(video, "h264" | "vp8" | "vp9" | "av1")
                && audio_codec.is_none_or(sound_ok)
        }
        None => {
            matches!(extension.as_str(), "mp3" | "wav" | "m4a" | "aac" | "ogg" | "oga" | "opus" | "flac")
                && audio_codec.is_some_and(sound_ok)
        }
    }
}

/// "30000/1001" -> 29.97
fn parse_rate(text: &str) -> f64 {
    match text.split_once('/') {
        Some((a, b)) => {
            let (a, b) = (a.parse::<f64>().unwrap_or(0.0), b.parse::<f64>().unwrap_or(0.0));
            if b > 0.0 { a / b } else { 0.0 }
        }
        None => text.parse().unwrap_or(0.0),
    }
}

/// Turn FFprobe's JSON (`-show_format -show_streams`) into a `MediaProbe`.
pub fn parse_probe(json: &Value, extension: &str, size: u64) -> Result<MediaProbe, String> {
    let streams = json["streams"].as_array().cloned().unwrap_or_default();
    // A "video" stream that is only cover art (in an MP3, for example) is not a video.
    let video = streams
        .iter()
        .find(|s| s["codec_type"] == "video" && s["disposition"]["attached_pic"].as_i64().unwrap_or(0) == 0);
    let audio = streams.iter().find(|s| s["codec_type"] == "audio");
    if video.is_none() && audio.is_none() {
        return Err("The file has no video or sound that can be read.".into());
    }

    let duration = json["format"]["duration"]
        .as_str()
        .and_then(|d| d.parse::<f64>().ok())
        .or_else(|| video.and_then(|v| v["duration"].as_str()).and_then(|d| d.parse().ok()))
        .filter(|d| d.is_finite() && *d > 0.0)
        .ok_or("The file has no length.")?;

    let video_codec = video.and_then(|v| v["codec_name"].as_str());
    let audio_codec = audio.and_then(|a| a["codec_name"].as_str());
    Ok(MediaProbe {
        kind: if video.is_some() { "video" } else { "audio" }.into(),
        duration,
        width: video.and_then(|v| v["width"].as_u64()).unwrap_or(0) as u32,
        height: video.and_then(|v| v["height"].as_u64()).unwrap_or(0) as u32,
        fps: video
            .and_then(|v| v["avg_frame_rate"].as_str().or(v["r_frame_rate"].as_str()))
            .map(parse_rate)
            .unwrap_or(0.0),
        has_audio: audio.is_some(),
        size,
        direct_play: can_play_directly(extension, video_codec, audio_codec),
    })
}

pub fn probe_file(path: &str) -> Result<MediaProbe, String> {
    let meta = std::fs::metadata(path).map_err(|e| format!("Cannot read {path}: {e}"))?;
    if !meta.is_file() {
        return Err(format!("{path} is not a file"));
    }
    let ffprobe = find_ffprobe().ok_or("FFprobe was not found.")?;
    let mut command = Command::new(ffprobe);
    command
        .args(["-v", "error", "-print_format", "json", "-show_format", "-show_streams", "--", path])
        .stdin(Stdio::null());
    hide_window(&mut command);
    let output = command.output().map_err(|e| format!("Could not start FFprobe: {e}"))?;
    if !output.status.success() {
        let message = String::from_utf8_lossy(&output.stderr).trim().to_owned();
        return Err(if message.is_empty() { "The file could not be read.".into() } else { message });
    }
    let json: Value = serde_json::from_slice(&output.stdout).map_err(|e| format!("Unreadable FFprobe answer: {e}"))?;
    let extension = Path::new(path).extension().and_then(|e| e.to_str()).unwrap_or("");
    parse_probe(&json, extension, meta.len())
}

/// Read a video or sound file's length, size, frame rate and whether the preview can play it directly.
#[tauri::command]
pub async fn media_probe(path: String) -> Result<MediaProbe, String> {
    tauri::async_runtime::spawn_blocking(move || probe_file(&path)).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mp4_with_common_codecs_plays_directly_but_mkv_and_hevc_do_not() {
        assert!(can_play_directly("mp4", Some("h264"), Some("aac")));
        assert!(can_play_directly("MOV", Some("h264"), None));
        assert!(can_play_directly("webm", Some("vp9"), Some("opus")));
        assert!(!can_play_directly("mkv", Some("h264"), Some("aac")), "mkv is not opened by the player");
        assert!(!can_play_directly("mp4", Some("hevc"), Some("aac")), "hevc needs a copy");
        assert!(!can_play_directly("mp4", Some("h264"), Some("ac3")), "ac3 sound needs a copy");
        assert!(!can_play_directly("avi", Some("mpeg4"), Some("mp3")));
    }

    #[test]
    fn sound_files_play_directly_when_the_player_knows_them() {
        assert!(can_play_directly("mp3", None, Some("mp3")));
        assert!(can_play_directly("wav", None, Some("pcm_s16le")));
        assert!(can_play_directly("m4a", None, Some("aac")));
        assert!(!can_play_directly("wma", None, Some("wmav2")));
        assert!(!can_play_directly("mp3", None, None));
    }

    #[test]
    fn frame_rates_are_read() {
        assert!((parse_rate("30000/1001") - 29.97).abs() < 0.01);
        assert_eq!(parse_rate("25/1"), 25.0);
        assert_eq!(parse_rate("0/0"), 0.0);
        assert_eq!(parse_rate("24"), 24.0);
    }

    #[test]
    fn a_video_with_sound_is_read_from_ffprobes_answer() {
        let json: Value = serde_json::from_str(
            r#"{"streams":[
                {"codec_type":"video","codec_name":"h264","width":1920,"height":1080,"avg_frame_rate":"30000/1001","disposition":{"attached_pic":0}},
                {"codec_type":"audio","codec_name":"aac"}],
               "format":{"duration":"12.5"}}"#,
        )
        .unwrap();
        let probe = parse_probe(&json, "mp4", 1000).unwrap();
        assert_eq!((probe.kind.as_str(), probe.width, probe.height, probe.has_audio, probe.direct_play), ("video", 1920, 1080, true, true));
        assert_eq!(probe.duration, 12.5);
        assert!((probe.fps - 29.97).abs() < 0.01);
    }

    #[test]
    fn cover_art_in_a_sound_file_does_not_make_it_a_video() {
        let json: Value = serde_json::from_str(
            r#"{"streams":[
                {"codec_type":"audio","codec_name":"mp3"},
                {"codec_type":"video","codec_name":"mjpeg","width":500,"height":500,"disposition":{"attached_pic":1}}],
               "format":{"duration":"200.1"}}"#,
        )
        .unwrap();
        let probe = parse_probe(&json, "mp3", 5).unwrap();
        assert_eq!((probe.kind.as_str(), probe.width, probe.direct_play), ("audio", 0, true));
    }

    #[test]
    fn files_without_streams_or_length_are_refused() {
        let none: Value = serde_json::from_str(r#"{"streams":[],"format":{"duration":"3"}}"#).unwrap();
        assert!(parse_probe(&none, "mp4", 1).is_err());
        let zero: Value = serde_json::from_str(r#"{"streams":[{"codec_type":"audio","codec_name":"mp3"}],"format":{}}"#).unwrap();
        assert!(parse_probe(&zero, "mp3", 1).is_err());
    }

    /// The names the interface reads (src/services/mediaImport.ts).
    #[test]
    fn the_probe_is_sent_with_the_names_the_interface_expects() {
        let probe = MediaProbe { kind: "video".into(), duration: 1.0, width: 2, height: 3, fps: 4.0, has_audio: true, size: 5, direct_play: false };
        let value = serde_json::to_value(probe).unwrap();
        for name in ["kind", "duration", "width", "height", "fps", "hasAudio", "size", "directPlay"] {
            assert!(value.get(name).is_some(), "missing {name}");
        }
    }
}
