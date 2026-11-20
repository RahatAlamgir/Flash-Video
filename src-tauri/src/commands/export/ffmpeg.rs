//! Finding FFmpeg on this PC and asking it simple questions.

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

/// Windows flag that stops a black console window flashing up when we run a tool.
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Run `command` without showing a console window.
pub fn hide_window(command: &mut Command) -> &mut Command {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    command
}

pub fn find_ffmpeg() -> Option<PathBuf> {
    locate("ffmpeg")
}

pub fn find_ffprobe() -> Option<PathBuf> {
    locate("ffprobe")
}

/// The `ffmpeg` folder next to the app. FFmpeg is downloaded here when the PC has none, so uninstalling
/// the app takes it away too.
pub fn app_ffmpeg_folder() -> Option<PathBuf> {
    Some(std::env::current_exe().ok()?.parent()?.join("ffmpeg"))
}

/// Looks in the app's own folder first, then on the PATH, then in the folder where `winget install Gyan.FFmpeg` puts it.
fn locate(name: &str) -> Option<PathBuf> {
    let exe = format!("{name}.exe");
    if let Some(own) = app_ffmpeg_folder().map(|folder| folder.join(&exe)).filter(|path| path.is_file()) {
        return Some(own);
    }
    if runs_ok(Path::new(name)) {
        return Some(PathBuf::from(name));
    }
    let packages = PathBuf::from(std::env::var_os("LOCALAPPDATA")?)
        .join("Microsoft")
        .join("WinGet")
        .join("Packages");

    for package in std::fs::read_dir(packages).ok()?.flatten() {
        if !package.file_name().to_string_lossy().starts_with("Gyan.FFmpeg") {
            continue;
        }
        for build in std::fs::read_dir(package.path()).ok()?.flatten() {
            let candidate = build.path().join("bin").join(&exe);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    None
}

fn runs_ok(program: &Path) -> bool {
    let mut command = Command::new(program);
    command.arg("-version").stdout(Stdio::null()).stderr(Stdio::null());
    hide_window(&mut command);
    command.status().map(|s| s.success()).unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::parse_rms_trough;

    #[test]
    fn reads_the_misspelled_ffmpeg_label() {
        let report = "[Parsed_astats_0 @ 0000] Overall\n[Parsed_astats_0 @ 0000] RMS through dB: -34.733429\n";
        assert_eq!(parse_rms_trough(report), Some(-34.733429));
    }

    #[test]
    fn silence_and_missing_values_give_none() {
        assert_eq!(parse_rms_trough("RMS through dB: -inf"), None);
        assert_eq!(parse_rms_trough("nothing useful here"), None);
    }
}

/// First line of `ffmpeg -version`, e.g. "ffmpeg version 9.0 ...".
pub fn version_line(ffmpeg: &Path) -> Option<String> {
    let mut command = Command::new(ffmpeg);
    command.arg("-version");
    hide_window(&mut command);
    let output = command.output().ok()?;
    String::from_utf8_lossy(&output.stdout).lines().next().map(str::to_owned)
}

/// How loud the background noise of a clip is, in dB: the level of its quietest
/// 0.1 second. Used to tell the noise remover what to remove. `None` if it can't be measured
/// (for example the clip is pure digital silence).
pub fn measure_noise_level(ffmpeg: &Path, file: &str, in_point: f64, duration: f64) -> Option<f64> {
    let mut command = Command::new(ffmpeg);
    command
        .args(["-hide_banner", "-nostats", "-ss", &format!("{in_point:.6}"), "-t", &format!("{duration:.6}")])
        .args(["-i", file, "-vn", "-af", "astats=measure_perchannel=none:measure_overall=RMS_trough:length=0.1"])
        .args(["-f", "null", "-"])
        .stdin(Stdio::null());
    hide_window(&mut command);
    let output = command.output().ok()?;
    parse_rms_trough(&String::from_utf8_lossy(&output.stderr))
}

/// Finds the "RMS trough" value in astats' report. (FFmpeg misspells it "RMS through".)
fn parse_rms_trough(report: &str) -> Option<f64> {
    report
        .lines()
        .find(|line| line.contains("RMS through dB") || line.contains("RMS trough dB"))
        .and_then(|line| line.rsplit(':').next())
        .and_then(|value| value.trim().parse::<f64>().ok())
        .filter(|db| db.is_finite())
}

/// Does the file have at least one audio stream?
pub fn has_audio(ffprobe: &Path, file: &str) -> bool {
    let mut command = Command::new(ffprobe);
    command.args([
        "-v",
        "error",
        "-select_streams",
        "a",
        "-show_entries",
        "stream=index",
        "-of",
        "csv=p=0",
        file,
    ]);
    hide_window(&mut command);
    command
        .output()
        .map(|o| !String::from_utf8_lossy(&o.stdout).trim().is_empty())
        .unwrap_or(false)
}
