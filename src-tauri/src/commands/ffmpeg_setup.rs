//! Getting FFmpeg onto a PC that doesn't have it. The interface asks the user first; then this
//! downloads the FFmpeg build into an `ffmpeg` folder next to the app, so it is removed together
//! with the app when it is uninstalled (see `installer-hooks.nsh`).
//!
//! Safety: the download is checked against the checksum its publisher posts next to it, and only
//! `ffmpeg.exe` and `ffprobe.exe` are taken out of the zip.

use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use serde::Serialize;
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter};

use super::export::ffmpeg::{app_ffmpeg_folder, find_ffmpeg, version_line};

/// "release essentials" build from gyan.dev: the same build `winget install Gyan.FFmpeg` uses (about 80 MB).
/// This address redirects to the newest version's file.
const ZIP_URL: &str = "https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip";
const HASH_URL: &str = "https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip.sha256";
/// The same files are also published on GitHub by the same person, which is usually much faster to download.
const GITHUB_DOWNLOADS: &str = "https://github.com/GyanD/codexffmpeg/releases/download";

static CANCEL: AtomicBool = AtomicBool::new(false);
static RUNNING: AtomicBool = AtomicBool::new(false);

/// What the interface shows while this runs. `stage` is "download", "verify" or "unpack".
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Progress {
    pub stage: &'static str,
    pub done: u64,
    pub total: u64,
}

fn agent() -> ureq::Agent {
    ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(20))
        .timeout_read(Duration::from_secs(40))
        .build()
}

/// The checksum file holds the hash first ("abc123...  file.zip" or just "abc123...").
pub fn parse_hash(text: &str) -> Option<String> {
    let hash = text.split_whitespace().next()?.to_ascii_lowercase();
    (hash.len() == 64 && hash.chars().all(|c| c.is_ascii_hexdigit())).then_some(hash)
}

/// Which file inside the zip is one we want, and what to call it. Only the two programs, nothing else.
pub fn wanted_name(entry: &str) -> Option<&'static str> {
    if entry.ends_with("/bin/ffmpeg.exe") {
        Some("ffmpeg.exe")
    } else if entry.ends_with("/bin/ffprobe.exe") {
        Some("ffprobe.exe")
    } else {
        None
    }
}

/// From a file name like "ffmpeg-9.0.2-essentials_build.zip", the version ("9.0.2").
pub fn version_of(file_name: &str) -> Option<&str> {
    let rest = file_name.strip_prefix("ffmpeg-")?;
    let version = rest.strip_suffix("-essentials_build.zip")?;
    (!version.is_empty() && version.chars().all(|c| c.is_ascii_digit() || c == '.')).then_some(version)
}

/// Where to try downloading from, best first: GitHub (when we can tell which version is newest), then gyan.dev itself.
fn download_urls() -> Vec<String> {
    let mut urls = Vec::new();
    // Ask gyan.dev which file "the newest" is, without following its redirect.
    let probe = ureq::AgentBuilder::new().redirects(0).timeout(Duration::from_secs(15)).build();
    if let Ok(response) = probe.get(ZIP_URL).call() {
        let file = response.header("Location").and_then(|l| l.rsplit('/').next()).map(str::to_owned);
        if let Some(file) = file {
            if let Some(version) = version_of(&file) {
                urls.push(format!("{GITHUB_DOWNLOADS}/{version}/{file}"));
            }
        }
    }
    urls.push(ZIP_URL.to_owned());
    urls
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn check_cancel() -> Result<(), String> {
    if CANCEL.load(Ordering::SeqCst) { Err("The download was cancelled.".into()) } else { Ok(()) }
}

/// Download `ZIP_URL` into `dest`, telling `report` how far it got. Returns the file's SHA-256.
fn download(url: &str, dest: &Path, report: &dyn Fn(Progress)) -> Result<String, String> {
    let agent = agent();
    let response = agent
        .get(url)
        .call()
        .map_err(|e| format!("Could not download FFmpeg. Check your internet connection. ({e})"))?;
    let total: u64 = response.header("Content-Length").and_then(|v| v.parse().ok()).unwrap_or(0);

    let mut reader = response.into_reader();
    let mut file = File::create(dest).map_err(|e| format!("Could not write to the app folder: {e}"))?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; 64 * 1024];
    let (mut done, mut last_report) = (0u64, Instant::now());

    loop {
        check_cancel()?;
        let n = reader.read(&mut buffer).map_err(|e| format!("The download was interrupted: {e}"))?;
        if n == 0 {
            break;
        }
        hasher.update(&buffer[..n]);
        file.write_all(&buffer[..n]).map_err(|e| format!("Could not write to the app folder: {e}"))?;
        done += n as u64;
        if last_report.elapsed() >= Duration::from_millis(150) {
            report(Progress { stage: "download", done, total });
            last_report = Instant::now();
        }
    }
    file.flush().map_err(|e| e.to_string())?;
    report(Progress { stage: "download", done, total: total.max(done) });
    Ok(hex(&hasher.finalize()))
}

/// Take `ffmpeg.exe` and `ffprobe.exe` out of the zip into `folder`.
pub fn unpack(zip_path: &Path, folder: &Path, report: &dyn Fn(Progress)) -> Result<(), String> {
    let mut archive =
        zip::ZipArchive::new(File::open(zip_path).map_err(|e| e.to_string())?).map_err(|e| format!("The download is not a valid zip: {e}"))?;
    let mut found = 0u64;
    for i in 0..archive.len() {
        check_cancel()?;
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        let Some(name) = wanted_name(&entry.name().replace('\\', "/")) else { continue };

        // Write beside the real name first, so a half-written file is never mistaken for FFmpeg.
        let part = folder.join(format!("{name}.part"));
        let mut out = File::create(&part).map_err(|e| format!("Could not write {name}: {e}"))?;
        std::io::copy(&mut entry, &mut out).map_err(|e| format!("Could not unpack {name}: {e}"))?;
        out.flush().map_err(|e| e.to_string())?;
        drop(out);
        let target = folder.join(name);
        let _ = fs::remove_file(&target);
        fs::rename(&part, &target).map_err(|e| format!("Could not save {name}: {e}"))?;
        found += 1;
        report(Progress { stage: "unpack", done: found, total: 2 });
    }
    if found < 2 {
        return Err("The download did not contain ffmpeg.exe and ffprobe.exe.".into());
    }
    Ok(())
}

/// The whole job, into `folder`: download, check, unpack, clean up.
pub fn install_to(folder: &Path, report: &dyn Fn(Progress)) -> Result<(), String> {
    fs::create_dir_all(folder).map_err(|e| format!("Could not create the FFmpeg folder ({}): {e}", folder.display()))?;

    let expected = agent()
        .get(HASH_URL)
        .call()
        .map_err(|e| format!("Could not reach the download site. Check your internet connection. ({e})"))?
        .into_string()
        .ok()
        .and_then(|text| parse_hash(&text))
        .ok_or("Could not read the download's checksum.")?;

    let zip_path = folder.join("download.zip.part");
    let result = (|| {
        // Try each address in turn; the first that downloads completely wins.
        let mut last_error = String::new();
        let mut actual = None;
        for url in download_urls() {
            match download(&url, &zip_path, report) {
                Ok(hash) => {
                    actual = Some(hash);
                    break;
                }
                Err(e) if CANCEL.load(Ordering::SeqCst) => return Err(e),
                Err(e) => last_error = e,
            }
        }
        let actual = actual.ok_or(last_error)?;
        report(Progress { stage: "verify", done: 0, total: 0 });
        if actual != expected {
            return Err("The downloaded file did not match its checksum, so it was thrown away.".to_owned());
        }
        unpack(&zip_path, folder, report)
    })();
    let _ = fs::remove_file(&zip_path); // never leave the big zip behind
    result
}

/// Used by the installer (`flash-video.exe --install-ffmpeg`, run at the end of the installation): make sure
/// this PC has FFmpeg, downloading it into the app's folder if not. Prints plain progress lines, which the
/// installer shows in its details list. Returns the exit code (0 = FFmpeg is there, 1 = it could not be downloaded).
pub fn install_for_installer() -> i32 {
    if let Some(path) = find_ffmpeg() {
        println!("FFmpeg is already on this PC ({}), nothing to download.", path.display());
        return 0;
    }
    let Some(folder) = app_ffmpeg_folder() else {
        println!("Could not find the app folder.");
        return 1;
    };
    println!("FFmpeg was not found on this PC. Downloading it (about 80 MB)...");

    let last_step = std::cell::Cell::new(u64::MAX);
    let report = |p: Progress| match p.stage {
        "download" if p.total > 0 => {
            // one line for every 10% so the installer's list doesn't fill up
            let step = p.done * 10 / p.total;
            if step != last_step.get() {
                last_step.set(step);
                println!("Downloading FFmpeg: {}% ({:.0} of {:.0} MB)", step * 10, p.done as f64 / 1e6, p.total as f64 / 1e6);
            }
        }
        "verify" => println!("Checking the download..."),
        _ => {}
    };
    match install_to(&folder, &report) {
        Ok(()) => {
            println!("FFmpeg is installed.");
            0
        }
        Err(error) => {
            println!("Could not download FFmpeg now: {error}");
            println!("Flash Video will offer to download it when it starts.");
            1
        }
    }
}

/// Download FFmpeg into the app's folder. Sends `ffmpeg-download` events with progress. Returns the version.
#[tauri::command]
pub async fn ffmpeg_download(app: AppHandle) -> Result<String, String> {
    if RUNNING.swap(true, Ordering::SeqCst) {
        return Err("FFmpeg is already being downloaded.".into());
    }
    CANCEL.store(false, Ordering::SeqCst);

    let result = tauri::async_runtime::spawn_blocking(move || {
        let folder = app_ffmpeg_folder().ok_or("Could not find the app folder.")?;
        install_to(&folder, &|p| {
            let _ = app.emit("ffmpeg-download", p);
        })?;
        let path = find_ffmpeg().ok_or("FFmpeg was downloaded but could not be started.")?;
        version_line(&path).ok_or_else(|| "FFmpeg was downloaded but could not be started.".to_owned())
    })
    .await
    .map_err(|e| e.to_string())
    .and_then(|inner| inner);

    RUNNING.store(false, Ordering::SeqCst);
    result
}

#[tauri::command]
pub fn ffmpeg_download_cancel() {
    CANCEL.store(true, Ordering::SeqCst);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn checksum_files_are_read_with_or_without_a_file_name() {
        let hash = "a".repeat(64);
        assert_eq!(parse_hash(&format!("{hash}  ffmpeg.zip\n")), Some(hash.clone()));
        assert_eq!(parse_hash(&hash.to_uppercase()), Some(hash));
        assert_eq!(parse_hash("<html>not found</html>"), None);
        assert_eq!(parse_hash("abc123"), None);
        assert_eq!(parse_hash(""), None);
    }

    #[test]
    fn the_version_is_read_from_the_file_name() {
        assert_eq!(version_of("ffmpeg-9.0.2-essentials_build.zip"), Some("9.0.2"));
        assert_eq!(version_of("ffmpeg-8.1-essentials_build.zip"), Some("8.1"));
        assert_eq!(version_of("ffmpeg-git-full.7z"), None);
        assert_eq!(version_of("evil.zip"), None);
        assert_eq!(version_of("ffmpeg--essentials_build.zip"), None);
    }

    #[test]
    fn only_the_two_programs_are_taken_from_the_zip() {
        assert_eq!(wanted_name("ffmpeg-8.0-essentials_build/bin/ffmpeg.exe"), Some("ffmpeg.exe"));
        assert_eq!(wanted_name("ffmpeg-8.0-essentials_build/bin/ffprobe.exe"), Some("ffprobe.exe"));
        assert_eq!(wanted_name("ffmpeg-8.0-essentials_build/bin/ffplay.exe"), None);
        assert_eq!(wanted_name("ffmpeg-8.0-essentials_build/doc/ffmpeg.exe"), None);
        assert_eq!(wanted_name("../../evil/bin/ffmpeg.exe.bat"), None);
    }

    #[test]
    fn unpacking_puts_the_programs_in_the_folder_and_nothing_else() {
        let dir = std::env::temp_dir().join(format!("flash-video-unpack-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();

        let zip_path = dir.join("test.zip");
        {
            let mut writer = zip::ZipWriter::new(File::create(&zip_path).unwrap());
            let options = zip::write::SimpleFileOptions::default();
            for (name, body) in [
                ("build/bin/ffmpeg.exe", "A"),
                ("build/bin/ffprobe.exe", "B"),
                ("build/bin/ffplay.exe", "C"),
                ("build/README.txt", "D"),
            ] {
                writer.start_file(name, options).unwrap();
                writer.write_all(body.as_bytes()).unwrap();
            }
            writer.finish().unwrap();
        }

        let out = dir.join("out");
        fs::create_dir_all(&out).unwrap();
        unpack(&zip_path, &out, &|_| {}).unwrap();
        let mut names: Vec<String> = fs::read_dir(&out).unwrap().flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect();
        names.sort();
        assert_eq!(names, ["ffmpeg.exe", "ffprobe.exe"]);
        assert_eq!(fs::read_to_string(out.join("ffmpeg.exe")).unwrap(), "A");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_zip_without_both_programs_is_refused() {
        let dir = std::env::temp_dir().join(format!("flash-video-unpack-test2-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let zip_path = dir.join("test.zip");
        {
            let mut writer = zip::ZipWriter::new(File::create(&zip_path).unwrap());
            writer.start_file("build/bin/ffmpeg.exe", zip::write::SimpleFileOptions::default()).unwrap();
            writer.write_all(b"A").unwrap();
            writer.finish().unwrap();
        }
        assert!(unpack(&zip_path, &dir, &|_| {}).is_err());
        let _ = fs::remove_dir_all(&dir);
    }

    /// Real download (about 80 MB, needs internet): `cargo test real_download -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn real_download_installs_working_programs() {
        let dir = std::env::temp_dir().join("flash-video-real-download-test");
        let _ = fs::remove_dir_all(&dir);
        let started = Instant::now();
        let last = std::sync::Mutex::new(None);
        install_to(&dir, &|p| *last.lock().unwrap() = Some(p)).expect("download should work");
        println!("took {:?}, last progress {:?}", started.elapsed(), last.lock().unwrap());

        for name in ["ffmpeg.exe", "ffprobe.exe"] {
            let exe = dir.join(name);
            assert!(exe.is_file(), "{name} missing");
            let version = version_line(&exe).expect("runs");
            println!("{name}: {version}");
        }
        assert!(!dir.join("download.zip.part").exists(), "the big zip must be removed");
        println!("folder at {}", dir.display());
    }
}
