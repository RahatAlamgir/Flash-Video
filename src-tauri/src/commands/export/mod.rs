//! Exporting the timeline to a video file with FFmpeg.
//!
//!  - `request.rs`  what the interface sends
//!  - `graph.rs`    turns the timeline into an FFmpeg filter graph (has unit tests)
//!  - `overlay_graph.rs`  text/image overlays and their animations (must match the preview)
//!  - `ffmpeg.rs`   finds FFmpeg and asks it simple questions
//!  - `encoders.rs` CPU and graphics-card encoders (detects which work)
//!  - `runner.rs`   runs FFmpeg, reports progress, handles cancel

mod animation;
mod chain;
mod encoders;
pub mod ffmpeg;
mod graph;
mod keyframes;
mod look;
mod overlay_graph;
mod picture;
mod request;
pub mod runner;

use tauri::{AppHandle, State};

pub use runner::ExportState;

/// Does the file have a sound track? `false` when it has none or FFprobe can't be found.
pub fn has_sound(path: &str) -> bool {
    ffmpeg::find_ffprobe().is_some_and(|ffprobe| ffmpeg::has_audio(&ffprobe, path))
}

/// Which graphics-card encoders work on this PC. Tries each once (about a second), then remembers.
#[tauri::command]
pub async fn detect_encoders() -> Result<Vec<encoders::EncoderInfo>, String> {
    tauri::async_runtime::spawn_blocking(|| encoders::detect().clone())
        .await
        .map_err(|e| e.to_string())
}

/// Says which FFmpeg will be used, or why none was found.
#[tauri::command]
pub fn ffmpeg_status() -> Result<String, String> {
    let path = ffmpeg::find_ffmpeg().ok_or("FFmpeg was not found. Install it with: winget install Gyan.FFmpeg")?;
    Ok(ffmpeg::version_line(&path).unwrap_or_else(|| "FFmpeg".into()))
}

#[tauri::command]
pub fn start_export(app: AppHandle, request: request::ExportRequest) -> Result<(), String> {
    runner::start(app, request)
}

#[tauri::command]
pub fn cancel_export(state: State<'_, ExportState>) {
    runner::cancel(&state);
}

#[cfg(test)]
mod end_to_end {
    use super::request::{ExportClip, ExportOverlay, ExportRequest, Keyframe};

    /// `FLASH_TEST_LOOK={"rotation":30,"crop":{"left":0.2}}` = the first clip's look (see look.rs), as JSON.
    fn look_from_env(source_dims: (u32, u32)) -> super::look::Look {
        let mut look: super::look::Look = match std::env::var("FLASH_TEST_LOOK") {
            Ok(text) if !text.is_empty() => serde_json::from_str(&text).expect("FLASH_TEST_LOOK should be JSON"),
            _ => Default::default(),
        };
        if look.src_width == 0 {
            (look.src_width, look.src_height) = source_dims;
        }
        look
    }

    /// `FLASH_TEST_MATTE=path	o\mask.mkv` (+ `FLASH_TEST_MATTE_FROM=10`) = an AI cut-out mask for the first clip.
    fn matte_from_env() -> Option<super::request::Matte> {
        let path = std::env::var("FLASH_TEST_MATTE").ok().filter(|p| !p.is_empty())?;
        let from = std::env::var("FLASH_TEST_MATTE_FROM").ok().and_then(|v| v.parse().ok()).unwrap_or(0.0);
        Some(super::request::Matte { path, from })
    }

    /// `FLASH_TEST_KEYS=0:0.2:0.5:1,3:0.8:0.5:1` = keyframes as time:x:y:scale (x and y as fractions of the frame);
    /// more can follow: :rotation:opacity:volume:cropLeft:cropTop:cropRight:cropBottom:shadowStrength:glowStrength:sharpen:brightness:contrast:saturation.
    fn keys_from_env(width: f64, height: f64) -> Vec<Keyframe> {
        let text = std::env::var("FLASH_TEST_KEYS").unwrap_or_default();
        text.split(',')
            .filter(|part| !part.is_empty())
            .map(|part| {
                let n: Vec<f64> = part.split(':').map(|v| v.parse().expect("number")).collect();
                let more = |i: usize, default: f64| n.get(i).copied().unwrap_or(default);
                Keyframe {
                    t: n[0],
                    x: n[1] * width,
                    y: n[2] * height,
                    scale: n[3],
                    rotation: more(4, 0.0),
                    opacity: more(5, 1.0),
                    volume: more(6, 1.0),
                    crop: super::look::Crop { left: more(7, 0.0), top: more(8, 0.0), right: more(9, 0.0), bottom: more(10, 0.0) },
                    shadow_opacity: more(11, 1.0),
                    glow_opacity: more(12, 1.0),
                    sharpen: more(13, 0.0),
                    brightness: more(14, 0.0),
                    contrast: more(15, 1.0),
                    saturation: more(16, 1.0),
                }
            })
            .collect()
    }
    use super::runner::build_command;

    /// Renders a real video. Run with:
    /// `FLASH_TEST_VIDEO=path\to\video.mp4 cargo test end_to_end -- --ignored --nocapture`
    /// Optional: `FLASH_TEST_ENCODER=cpu|nvenc|qsv|amf`, `FLASH_TEST_SECONDS=60` (length of the first clip),
    /// `FLASH_TEST_SIZE=1080|vertical` (default is 1280x720), `FLASH_TEST_AUDIO=denoise=3,lowcut=1,normalize=1,fadein=1,fadeout=1`,
    /// `FLASH_TEST_VIDEO_BOX=zoom=0.5,x=0.25,y=0.75`, `FLASH_TEST_DETACH=1`.
    #[test]
    #[ignore]
    fn exports_a_real_video() {
        let source = std::env::var("FLASH_TEST_VIDEO").expect("set FLASH_TEST_VIDEO");
        let encoder = std::env::var("FLASH_TEST_ENCODER").unwrap_or_else(|_| "cpu".into());
        let seconds: f64 = std::env::var("FLASH_TEST_SECONDS").ok().and_then(|s| s.parse().ok()).unwrap_or(5.0);
        let (width, height) = match std::env::var("FLASH_TEST_SIZE").as_deref() {
            Ok("1080") => (1920, 1080),
            Ok("vertical") => (720, 1280),
            _ => (1280, 720),
        };
        let out = std::env::temp_dir().join(format!("flash-video-test-export-{encoder}.mp4"));
        // Audio effects for the first clip, e.g. `denoise=3,lowcut=1,normalize=1,fadein=1,fadeout=1`.
        let audio = std::env::var("FLASH_TEST_AUDIO").unwrap_or_default();
        let setting = |name: &str| {
            audio
                .split(',')
                .find_map(|pair| pair.strip_prefix(name)?.strip_prefix('='))
                .and_then(|v| v.parse::<f64>().ok())
                .unwrap_or(0.0)
        };
        // Size and place the first clip's picture, e.g. `zoom=0.5,x=0.25,y=0.75`.
        let boxed = std::env::var("FLASH_TEST_VIDEO_BOX").unwrap_or_default();
        let box_setting = |name: &str, default: f64| {
            boxed
                .split(',')
                .find_map(|pair| pair.strip_prefix(name)?.strip_prefix('='))
                .and_then(|v| v.parse::<f64>().ok())
                .unwrap_or(default)
        };
        // Detach the first clip's sound into a separate sound-only clip that starts at 1s.
        let detach = std::env::var("FLASH_TEST_DETACH").as_deref() == Ok("1");
        // The source's own size (default 640x360, the size of the test pictures); set FLASH_TEST_DIMS=1280x720 for others.
        let source_dims: (u32, u32) = std::env::var("FLASH_TEST_DIMS")
            .ok()
            .and_then(|d| d.split_once('x').map(|(w, h)| (w.parse().unwrap_or(640), h.parse().unwrap_or(360))))
            .unwrap_or((640, 360));
        let clip = |track, start, in_point, out_point, speed| ExportClip {
            path: source.clone(),
            track,
            start,
            in_point,
            out_point,
            speed,
            volume: 1.0,
            denoise: if track == 0 { setting("denoise") as u32 } else { 0 },
            low_cut: track == 0 && setting("lowcut") > 0.0,
            normalize: track == 0 && setting("normalize") > 0.0,
            fade_in: if track == 0 { setting("fadein") } else { 0.0 },
            fade_out: if track == 0 { setting("fadeout") } else { 0.0 },
            pos_x: if track == 0 { box_setting("x", 0.5) } else { 0.5 },
            pos_y: if track == 0 { box_setting("y", 0.5) } else { 0.5 },
            zoom: if track == 0 { box_setting("zoom", 1.0) } else { 1.0 },
            keyframes: if track == 0 { keys_from_env(f64::from(width), f64::from(height)) } else { vec![] },
            opacity: if track == 0 { box_setting("opacity", 1.0) } else { 1.0 },
            look: if track == 0 { look_from_env(source_dims) } else { Default::default() },
            audio_only: false,
            mute_audio: detach && track == 0,
            matte: if track == 0 { matte_from_env() } else { None },
        };
        // Where the first clip starts in its file (default 10 s): `FLASH_TEST_IN=1`.
        let first_in: f64 = std::env::var("FLASH_TEST_IN").ok().and_then(|v| v.parse().ok()).unwrap_or(10.0);
        let mut clips = vec![
            clip(0, 0.0, first_in, first_in + seconds, 1.0),
            clip(1, seconds + 3.0, 100.0, 103.0, 2.0),
        ];
        if detach {
            // The same sound, now its own clip on track 3, moved 1 second later.
            let mut sound = clip(3, 1.0, 10.0, 10.0 + seconds, 1.0);
            sound.audio_only = true;
            sound.mute_audio = false;
            clips.push(sound);
        }
        // A sound file (MP3, WAV...) on its own track, starting at 0.5s: `FLASH_TEST_SOUND_FILE=path`.
        if let Ok(sound_path) = std::env::var("FLASH_TEST_SOUND_FILE") {
            let mut sound = clip(3, 0.5, 0.0, 2.0, 1.0);
            sound.path = sound_path;
            sound.audio_only = true;
            sound.mute_audio = false;
            clips.push(sound);
        }
        let request = ExportRequest {
            output_path: out.to_string_lossy().into_owned(),
            format: "mp4".into(),
            width,
            height,
            fps: 30,
            crf: 28,
            encoder,
            // By default: 5s at 0s, a gap, then 3s played at 2x (=1.5s) on track 2 at 8s + (seconds-5).
            clips,
            overlays: Vec::new(),
        };
        let (mut command, _temp) = build_command(&request).expect("build command");
        if std::env::var("FLASH_TEST_SHOW_COMMAND").is_ok() {
            println!("{command:?}");
        }
        let output = command.output().expect("run ffmpeg");
        assert!(output.status.success(), "ffmpeg failed: {}", String::from_utf8_lossy(&output.stderr));
        assert!(out.is_file());
        println!("wrote {}", out.display());
    }

    /// Renders a picture overlay on a black 640x360 frame (no video needed). Run with:
    /// `FLASH_TEST_PNG=path\to\200x100.png cargo test overlay_export -- --ignored --nocapture`
    /// Optional: `FLASH_TEST_ANIM_IN=slide-left`, `FLASH_TEST_ANIM_OUT=zoom`, `FLASH_TEST_OPACITY=0.5`,
    /// `FLASH_TEST_KIND=image` (use the PNG as an image file instead of a text picture).
    #[test]
    #[ignore]
    fn overlay_export() {
        use base64::Engine;
        let png_path = std::env::var("FLASH_TEST_PNG").expect("set FLASH_TEST_PNG");
        let anim_in = std::env::var("FLASH_TEST_ANIM_IN").unwrap_or_else(|_| "none".into());
        let anim_out = std::env::var("FLASH_TEST_ANIM_OUT").unwrap_or_else(|_| "none".into());
        let opacity: f64 = std::env::var("FLASH_TEST_OPACITY").ok().and_then(|s| s.parse().ok()).unwrap_or(1.0);
        let as_image = std::env::var("FLASH_TEST_KIND").as_deref() == Ok("image");
        let bytes = std::fs::read(&png_path).expect("read png");
        let out = std::env::temp_dir().join("flash-video-test-overlay.mp4");

        let request = ExportRequest {
            output_path: out.to_string_lossy().into_owned(),
            format: "mp4".into(),
            width: 640,
            height: 360,
            fps: 30,
            crf: 18,
            encoder: "cpu".into(),
            clips: Vec::new(),
            // Appears at 1s for 3s (so the video lasts 4s). The picture is 200x100 and sits in the middle.
            overlays: vec![ExportOverlay {
                kind: if as_image { "image" } else { "text" }.into(),
                track: 1,
                start: 1.0,
                duration: 3.0,
                center_x: 320.0,
                center_y: 180.0,
                width_px: 200,
                height_px: 100,
                opacity,
                anim_in,
                anim_in_duration: 1.0,
                anim_out,
                anim_out_duration: 1.0,
                image_path: as_image.then(|| png_path.clone()),
                png_base64: (!as_image).then(|| base64::engine::general_purpose::STANDARD.encode(&bytes)),
                keyframes: keys_from_env(640.0, 360.0),
                look: look_from_env((200, 100)),
            }],
        };
        let (mut command, _temp) = build_command(&request).expect("build command");
        let output = command.output().expect("run ffmpeg");
        assert!(output.status.success(), "ffmpeg failed: {}", String::from_utf8_lossy(&output.stderr));
        println!("wrote {}", out.display());
    }
}
