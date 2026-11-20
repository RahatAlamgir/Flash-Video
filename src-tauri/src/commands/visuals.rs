//! Pictures for the timeline, made with FFmpeg after a file is imported:
//!  - a "filmstrip": one JPEG with a row of small frames from the video
//!  - a "waveform": how loud the sound is, many times per second
//! The interface draws them on the clips. They take a few seconds, so they run in the background.

use std::process::{Command, Stdio};

use base64::Engine;
use base64::engine::general_purpose::STANDARD as BASE64;
use serde::Serialize;

use super::export::ffmpeg::{find_ffmpeg, hide_window};

/// Height of each small frame in the filmstrip, in pixels.
const FRAME_HEIGHT: u32 = 72;
const MAX_FRAME_WIDTH: u32 = 200;
/// Keep the whole strip narrower than this (browsers and graphics cards have limits).
const MAX_STRIP_WIDTH: u32 = 16_000;
const MAX_FRAMES: u32 = 110;
/// Never take frames closer together than this many seconds.
const MIN_STEP_SECONDS: f64 = 0.5;

/// The sound is read at this sample rate to measure loudness (it doesn't need to be high).
const WAVE_SAMPLE_RATE: u32 = 4000;
/// How many loudness readings are made per second of sound.
pub const PEAKS_PER_SECOND: u32 = 50;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Filmstrip {
    /// The JPEG: `count` frames side by side.
    pub jpeg_base64: String,
    pub count: u32,
    /// Seconds of video between one frame and the next (frame k shows time k * step).
    pub step: f64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Waveform {
    /// One byte per reading, 0 (silent) to 255 (as loud as it gets).
    pub peaks_base64: String,
    pub per_second: u32,
}

/// How the filmstrip is laid out: (width of one frame, number of frames, seconds between frames).
pub fn filmstrip_layout(duration: f64, video_width: u32, video_height: u32) -> (u32, u32, f64) {
    let aspect = f64::from(video_width.max(1)) / f64::from(video_height.max(1));
    let frame_width = (((f64::from(FRAME_HEIGHT) * aspect) / 2.0).round() as u32 * 2).clamp(16, MAX_FRAME_WIDTH);
    let max_frames = (MAX_STRIP_WIDTH / frame_width).clamp(1, MAX_FRAMES);
    let step = (duration / f64::from(max_frames)).max(MIN_STEP_SECONDS);
    let count = ((duration / step).ceil() as u32).clamp(1, max_frames);
    (frame_width, count, step)
}

/// Loudness readings from raw 16-bit mono sound: the loudest sample in each group of `samples_per_reading`.
pub fn peaks_from_pcm(pcm: &[u8], samples_per_reading: usize) -> Vec<u8> {
    pcm.chunks_exact(2)
        .map(|b| i16::from_le_bytes([b[0], b[1]]).unsigned_abs())
        .collect::<Vec<u16>>()
        .chunks(samples_per_reading.max(1))
        .map(|group| {
            let peak = group.iter().copied().max().unwrap_or(0);
            // 32768 is the loudest a 16-bit sample can be
            ((u32::from(peak) * 255) / 32768).min(255) as u8
        })
        .collect()
}

fn run_ffmpeg(args: &[String]) -> Result<Vec<u8>, String> {
    let ffmpeg = find_ffmpeg().ok_or("FFmpeg was not found.")?;
    let mut command = Command::new(ffmpeg);
    command.args(args).stdin(Stdio::null()).stderr(Stdio::piped());
    hide_window(&mut command);
    let output = command.output().map_err(|e| format!("Could not start FFmpeg: {e}"))?;
    if !output.status.success() || output.stdout.is_empty() {
        return Err(String::from_utf8_lossy(&output.stderr).trim().to_owned());
    }
    Ok(output.stdout)
}

fn build_filmstrip(path: &str, duration: f64, width: u32, height: u32) -> Result<Filmstrip, String> {
    if !duration.is_finite() || duration <= 0.0 {
        return Err("The video has no length.".into());
    }
    let (frame_width, count, step) = filmstrip_layout(duration, width, height);
    // Take a frame every `step` seconds, fit each into the same size box, and put them in one row.
    let filter = format!(
        "fps={fps:.8},scale={frame_width}:{FRAME_HEIGHT}:force_original_aspect_ratio=decrease,\
         pad={frame_width}:{FRAME_HEIGHT}:(ow-iw)/2:(oh-ih)/2,tile={count}x1",
        fps = 1.0 / step
    );
    let args: Vec<String> = [
        "-v", "error", "-an", "-sn", "-i", path, "-vf", &filter, "-frames:v", "1", "-f", "image2pipe", "-c:v", "mjpeg",
        "-q:v", "6", "-",
    ]
    .iter()
    .map(|s| (*s).to_owned())
    .collect();

    let jpeg = run_ffmpeg(&args)?;
    Ok(Filmstrip { jpeg_base64: BASE64.encode(jpeg), count, step })
}

fn build_waveform(path: &str) -> Result<Waveform, String> {
    let args: Vec<String> = [
        "-v", "error", "-i", path, "-vn", "-ac", "1", "-ar", &WAVE_SAMPLE_RATE.to_string(), "-f", "s16le", "-",
    ]
    .iter()
    .map(|s| (*s).to_owned())
    .collect();

    let pcm = run_ffmpeg(&args)?;
    let peaks = peaks_from_pcm(&pcm, (WAVE_SAMPLE_RATE / PEAKS_PER_SECOND) as usize);
    Ok(Waveform { peaks_base64: BASE64.encode(peaks), per_second: PEAKS_PER_SECOND })
}

/// A row of small frames from a video, for the timeline.
#[tauri::command]
pub async fn video_filmstrip(path: String, duration: f64, width: u32, height: u32) -> Result<Filmstrip, String> {
    tauri::async_runtime::spawn_blocking(move || build_filmstrip(&path, duration, width, height))
        .await
        .map_err(|e| e.to_string())?
}

/// How loud a file's sound is over time, for the timeline.
#[tauri::command]
pub async fn audio_waveform(path: String) -> Result<Waveform, String> {
    tauri::async_runtime::spawn_blocking(move || build_waveform(&path))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_landscape_video_gets_wide_frames_and_a_reasonable_count() {
        let (w, count, step) = filmstrip_layout(223.0, 1280, 720);
        assert_eq!(w, 128);
        assert_eq!(count, 110);
        assert!((step - 223.0 / 110.0).abs() < 1e-9);
    }

    #[test]
    fn short_videos_take_frames_no_closer_than_the_minimum() {
        let (_, count, step) = filmstrip_layout(10.0, 1280, 720);
        assert_eq!(step, MIN_STEP_SECONDS);
        assert_eq!(count, 20);
    }

    #[test]
    fn the_strip_never_gets_too_wide() {
        for (w, h) in [(1280, 720), (1080, 1920), (3440, 1440), (100, 1000), (5000, 100)] {
            let (frame_width, count, _) = filmstrip_layout(3600.0, w, h);
            assert!(frame_width * count <= MAX_STRIP_WIDTH, "{w}x{h}: {} wide", frame_width * count);
            assert!(frame_width % 2 == 0 && count >= 1);
        }
    }

    #[test]
    fn peaks_are_the_loudest_sample_of_each_group() {
        // samples: 0, 16384, -32768, 100 (two readings of two samples each)
        let pcm: Vec<u8> = [0i16, 16384, -32768, 100].iter().flat_map(|s| s.to_le_bytes()).collect();
        assert_eq!(peaks_from_pcm(&pcm, 2), [127, 255]);
    }

    /// The interface (src/services/mediaVisuals.ts) reads these exact names.
    #[test]
    fn results_are_sent_with_the_names_the_interface_expects() {
        let strip = serde_json::to_value(Filmstrip { jpeg_base64: "AA".into(), count: 3, step: 0.5 }).unwrap();
        assert_eq!(strip["jpegBase64"], "AA");
        assert_eq!(strip["count"], 3);
        assert_eq!(strip["step"], 0.5);

        let wave = serde_json::to_value(Waveform { peaks_base64: "AA".into(), per_second: 50 }).unwrap();
        assert_eq!(wave["peaksBase64"], "AA");
        assert_eq!(wave["perSecond"], 50);
    }

    #[test]
    fn silence_and_odd_input_are_handled() {
        assert_eq!(peaks_from_pcm(&[0, 0, 0, 0], 2), [0]);
        assert!(peaks_from_pcm(&[], 80).is_empty());
        assert_eq!(peaks_from_pcm(&[1], 80).len(), 0, "half a sample is ignored");
    }

    /// Real FFmpeg run. Needs a file: `FLASH_TEST_VIDEO=path\to\video.mp4 cargo test real_file -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn real_file_filmstrip_and_waveform() {
        let path = std::env::var("FLASH_TEST_VIDEO").expect("set FLASH_TEST_VIDEO");
        let duration: f64 = std::env::var("FLASH_TEST_DURATION").ok().and_then(|d| d.parse().ok()).unwrap_or(30.0);

        let started = std::time::Instant::now();
        let strip = build_filmstrip(&path, duration, 1280, 720).expect("filmstrip");
        println!("filmstrip: {} frames, step {:.2}s, {} KB base64, took {:?}", strip.count, strip.step, strip.jpeg_base64.len() / 1024, started.elapsed());

        let started = std::time::Instant::now();
        let wave = build_waveform(&path).expect("waveform");
        let peaks = BASE64.decode(&wave.peaks_base64).unwrap();
        let loudest = peaks.iter().max().copied().unwrap_or(0);
        println!("waveform: {} readings ({:.1}s), loudest {}, took {:?}", peaks.len(), peaks.len() as f64 / 50.0, loudest, started.elapsed());
    }
}
