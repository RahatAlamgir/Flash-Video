//! AI background removal ("cut-out"). Two models: one for people in video (Robust Video Matting), one for products
//! and objects (U²-Net). Nothing is bundled: `engine` downloads ONNX Runtime and the model on first use into the app's
//! `data/ai` folder; `job` runs the model over a clip and saves a mask the preview and the export use.

pub mod engine;
mod frames;
mod image_job;
pub mod job;
mod matter;
mod person;
mod product;
mod runtime;

use std::sync::atomic::{AtomicBool, Ordering};

use serde::Serialize;
use tauri::{AppHandle, Emitter};

use engine::{Status, Target};

static INSTALLING: AtomicBool = AtomicBool::new(false);
static CANCEL_INSTALL: AtomicBool = AtomicBool::new(false);
static CUTTING: AtomicBool = AtomicBool::new(false);
static CANCEL_CUT: AtomicBool = AtomicBool::new(false);

/// What is downloaded already.
#[tauri::command]
pub fn cutout_status() -> Status {
    engine::status()
}

/// How many megabytes would have to be downloaded before this target can be used (0 = nothing).
#[tauri::command]
pub fn cutout_download_size(target: Target) -> u64 {
    engine::download_size_mb(target)
}

/// Download what the target needs. Sends `cutout-install` events with progress.
#[tauri::command]
pub async fn cutout_install(app: AppHandle, target: Target) -> Result<(), String> {
    if INSTALLING.swap(true, Ordering::SeqCst) {
        return Err("The AI files are already being downloaded.".into());
    }
    CANCEL_INSTALL.store(false, Ordering::SeqCst);
    let result = tauri::async_runtime::spawn_blocking(move || {
        engine::install(target, &CANCEL_INSTALL, &|p| {
            let _ = app.emit("cutout-install", p);
        })
    })
    .await
    .map_err(|e| e.to_string())
    .and_then(|inner| inner);
    INSTALLING.store(false, Ordering::SeqCst);
    result
}

#[tauri::command]
pub fn cutout_install_cancel() {
    CANCEL_INSTALL.store(true, Ordering::SeqCst);
}

#[derive(Serialize, Clone)]
struct JobProgress {
    id: String,
    #[serde(flatten)]
    progress: job::Progress,
}

/// Cut the background out of part of a clip. Sends `cutout-progress` events; returns where the files are.
#[tauri::command]
pub async fn cutout_make(app: AppHandle, request: job::Request) -> Result<job::Done, String> {
    if CUTTING.swap(true, Ordering::SeqCst) {
        return Err("Another cut-out is already running.".into());
    }
    CANCEL_CUT.store(false, Ordering::SeqCst);
    let result = tauri::async_runtime::spawn_blocking(move || {
        let id = request.id.clone();
        job::run(&request, &CANCEL_CUT, &|progress| {
            let _ = app.emit("cutout-progress", JobProgress { id: id.clone(), progress });
        })
    })
    .await
    .map_err(|e| e.to_string())
    .and_then(|inner| inner);
    CUTTING.store(false, Ordering::SeqCst);
    result
}

/// Cut the background out of a picture: returns the new PNG (the picture with a transparent background).
#[tauri::command]
pub async fn cutout_image(request: image_job::ImageRequest) -> Result<image_job::ImageDone, String> {
    if CUTTING.swap(true, Ordering::SeqCst) {
        return Err("Another cut-out is already running.".into());
    }
    CANCEL_CUT.store(false, Ordering::SeqCst);
    let result = tauri::async_runtime::spawn_blocking(move || image_job::run(&request, &CANCEL_CUT))
        .await
        .map_err(|e| e.to_string())
        .and_then(|inner| inner);
    CUTTING.store(false, Ordering::SeqCst);
    result
}

#[tauri::command]
pub fn cutout_cancel() {
    CANCEL_CUT.store(true, Ordering::SeqCst);
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Instant;

    /// Real run (downloads about 37 MB, needs FFmpeg on the PATH and a video):
    /// `FLASH_TEST_VIDEO=clip.mp4 FLASH_TEST_TARGET=person cargo test real_cutout -- --ignored --nocapture`
    /// Optional: FLASH_TEST_FROM, FLASH_TEST_SECONDS.
    #[test]
    #[ignore]
    fn real_cutout_downloads_and_cuts_out_a_clip() {
        let target = if std::env::var("FLASH_TEST_TARGET").as_deref() == Ok("product") { Target::Product } else { Target::Person };
        let started = Instant::now();
        engine::install(target, &AtomicBool::new(false), &|_| {}).expect("install");
        println!("installed in {:?}: {:?}", started.elapsed(), engine::status());

        let from: f64 = std::env::var("FLASH_TEST_FROM").ok().and_then(|v| v.parse().ok()).unwrap_or(0.0);
        let seconds: f64 = std::env::var("FLASH_TEST_SECONDS").ok().and_then(|v| v.parse().ok()).unwrap_or(3.0);
        let request = job::Request {
            id: format!("test-{}", if target == Target::Person { "person" } else { "product" }),
            path: std::env::var("FLASH_TEST_VIDEO").expect("set FLASH_TEST_VIDEO"),
            from,
            to: from + seconds,
            target,
        };
        let started = Instant::now();
        let done = job::run(&request, &AtomicBool::new(false), &|p| println!("{} {:.1}/{:.1}", p.stage, p.done, p.total)).expect("cut out");
        println!("cut out in {:?}: {done:?}", started.elapsed());
        assert!(std::path::Path::new(&done.mask_path).is_file() && std::path::Path::new(&done.preview_path).is_file());
    }

    /// Real run on a picture: `FLASH_TEST_IMAGE=photo.jpg FLASH_TEST_TARGET=product cargo test real_picture -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn real_picture_cutout_makes_a_transparent_png() {
        let target = if std::env::var("FLASH_TEST_TARGET").as_deref() == Ok("person") { Target::Person } else { Target::Product };
        engine::install(target, &AtomicBool::new(false), &|_| {}).expect("install");
        let request = image_job::ImageRequest { id: "test-picture".into(), path: std::env::var("FLASH_TEST_IMAGE").expect("set FLASH_TEST_IMAGE"), target };
        let started = Instant::now();
        let done = image_job::run(&request, &AtomicBool::new(false)).expect("cut out");
        println!("cut out in {:?}: {}", started.elapsed(), done.path);
    }
}
