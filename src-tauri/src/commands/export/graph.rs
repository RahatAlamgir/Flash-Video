//! Turns the timeline into an FFmpeg "filter graph": a recipe that scales every
//! clip, places it at its time, stacks tracks on top of each other and mixes the audio.
//!
//! Input numbering: input `i` is the i-th clip of the sorted list (lowest track first,
//! then by start time). Each clip is its own `-ss/-t/-i` input, so FFmpeg jumps straight
//! to the used part of a long file instead of decoding it from the beginning.

use super::keyframes;
use super::overlay_graph;
use super::request::{ExportClip, ExportOverlay, ExportRequest, Keyframe};

/// One thing drawn on the timeline: a video clip or a text/image overlay.
#[derive(Debug, Clone, Copy)]
pub enum Item<'a> {
    Video(&'a ExportClip),
    Overlay(&'a ExportOverlay),
}

impl Item<'_> {
    fn track(&self) -> u32 {
        match self {
            Item::Video(c) => c.track,
            Item::Overlay(o) => o.track,
        }
    }

    fn start(&self) -> f64 {
        match self {
            Item::Video(c) => c.start,
            Item::Overlay(o) => o.start,
        }
    }
}

/// What we know about one clip's sound.
#[derive(Debug, Clone, Copy)]
pub struct ClipAudio {
    /// Does the source file have sound at all?
    pub present: bool,
    /// Background noise level to remove, in dB (only used when noise removal is on).
    pub noise_floor_db: f64,
}

pub struct Graph {
    pub filter: String,
    /// Name of the final video stream inside the graph.
    pub video_label: &'static str,
    /// Name of the final audio stream, if any clip has sound.
    pub audio_label: Option<&'static str>,
}

/// Everything in drawing order: lowest track first, so higher tracks end up on top.
pub fn sorted_items(request: &ExportRequest) -> Vec<Item<'_>> {
    let mut items: Vec<Item> = request
        .clips
        .iter()
        .map(Item::Video)
        .chain(request.overlays.iter().map(Item::Overlay))
        .collect();
    items.sort_by(|a, b| {
        a.track()
            .cmp(&b.track())
            .then(a.start().partial_cmp(&b.start()).unwrap_or(std::cmp::Ordering::Equal))
    });
    items
}

/// `items` must be the result of `sorted_items`; `audio[i]` describes the sound of item i.
pub fn build(request: &ExportRequest, items: &[Item], audio: &[ClipAudio]) -> Graph {
    let (w, h, fps) = (request.width, request.height, request.fps);
    let total = request.total_duration();
    let mut parts: Vec<String> = Vec::new();

    // A black canvas the full length of the video.
    parts.push(format!(
        "color=c=black:s={w}x{h}:r={fps}:d={},format=yuv420p[base0]",
        num(total)
    ));

    for (i, item) in items.iter().enumerate() {
        match item {
            // A detached sound has no picture: just pass the canvas along.
            Item::Video(clip) if clip.audio_only => {
                let _ = clip;
                parts.push(format!("[base{i}]null[base{}]", i + 1));
            }
            // A video clip: change speed, fit into the frame at the chosen size, move to its time,
            // and lay it on top at the chosen position. The size is "fit the frame" x `zoom`.
            Item::Video(clip) => {
                // With keyframes the size changes every frame (`t` is the time since the clip began) and
                // the middle of the picture moves with the time in the whole video.
                let keyed = !clip.keyframes.is_empty();
                let zoom = if keyed {
                    format!("({}*{})", num(clip.zoom), keyframes::track(&Keyframe::scales(&clip.keyframes), "t", 0.0))
                } else {
                    num(clip.zoom)
                };
                let (centre_x, centre_y) = if keyed {
                    (
                        keyframes::track(&Keyframe::xs(&clip.keyframes), "t", clip.start),
                        keyframes::track(&Keyframe::ys(&clip.keyframes), "t", clip.start),
                    )
                } else {
                    (num(clip.pos_x * f64::from(w)), num(clip.pos_y * f64::from(h)))
                };
                let eval = if keyed { ":eval=frame" } else { "" };
                let fit = format!("min({w}/iw,{h}/ih)*{zoom}");
                // See-through videos need a transparency channel, so they go through rgba and back.
                let color = if clip.opacity < 0.999 {
                    format!("format=rgba,colorchannelmixer=aa={},format=yuva420p", num(clip.opacity))
                } else {
                    "format=yuv420p".to_owned()
                };
                // (A pixel-format step right after a per-frame scale makes FFmpeg stop resizing, so with
                // keyframes the format step goes before the scale.)
                let (before, after) = if keyed { (format!("{color},"), String::new()) } else { (String::new(), format!("{color},")) };
                parts.push(format!(
                    "[{i}:v]setpts=(PTS-STARTPTS)/{speed},fps={fps},{before}\
                     scale=w='max(2,round(iw*{fit}/2)*2)':h='max(2,round(ih*{fit}/2)*2)'{eval},\
                     setsar=1,{after}setpts=PTS+{start}/TB[v{i}]",
                    speed = num(clip.speed),
                    start = num(clip.start),
                ));
                parts.push(format!(
                    "[base{i}][v{i}]overlay=x='{cx}-w/2':y='{cy}-h/2':eof_action=pass:enable='between(t,{},{})'[base{}]",
                    num(clip.start),
                    num(clip.end()),
                    i + 1,
                    cx = centre_x,
                    cy = centre_y,
                ));
            }
            // Text or an image: size, fades and zoom, then placed (and slid) onto the frame.
            Item::Overlay(overlay) => {
                let (x, y) = overlay_graph::position(overlay, w, h);
                parts.push(format!("[{i}:v]{}[v{i}]", overlay_graph::stream_filters(overlay)));
                parts.push(format!(
                    "[base{i}][v{i}]overlay=x='{x}':y='{y}':eof_action=pass:enable='between(t,{},{})'[base{}]",
                    num(overlay.start),
                    num(overlay.end()),
                    i + 1
                ));
            }
        }
    }
    parts.push(format!("[base{}]format=yuv420p[vout]", items.len()));

    // Audio: change speed and volume, delay to the clip's start time, then mix everything.
    let mut audio_labels = Vec::new();
    for (i, item) in items.iter().enumerate() {
        let Item::Video(clip) = item else { continue };
        if clip.mute_audio {
            continue; // its sound was detached into another clip
        }
        let Some(info) = audio.get(i).filter(|a| a.present) else { continue };
        parts.push(format!("[{i}:a]{}[a{i}]", audio_filters(clip, info.noise_floor_db).join(",")));
        audio_labels.push(format!("[a{i}]"));
    }
    let audio_label = if audio_labels.is_empty() {
        None
    } else {
        // Mix everything onto a silent track as long as the whole video. Without it, FFmpeg mixes
        // clips that all start late into a track with scrambled timestamps (a broken file).
        parts.push(format!("anullsrc=r=48000:cl=stereo:d={}[silence]", num(total)));
        parts.push(format!(
            "[silence]{}amix=inputs={}:normalize=0:duration=first[aout]",
            audio_labels.concat(),
            audio_labels.len() + 1
        ));
        Some("[aout]")
    };

    Graph { filter: parts.join(";"), video_label: "[vout]", audio_label }
}

/// All the sound processing for one clip, in the order it should happen:
/// clean the source (rumble, noise, loudness) -> change speed -> volume -> fades -> mix format -> delay.
fn audio_filters(clip: &ExportClip, noise_floor_db: f64) -> Vec<String> {
    let mut filters = vec!["asetpts=PTS-STARTPTS".to_owned()];

    if clip.low_cut {
        filters.push("highpass=f=80".into());
    }
    // How many decibels of noise to remove: light, medium, strong.
    let noise_reduction = match clip.denoise {
        1 => Some(8),
        2 => Some(14),
        3 => Some(22),
        _ => None,
    };
    if let Some(db) = noise_reduction {
        // `nf` is the noise level to remove. `rf=-80` lets the noise be pushed all the way down,
        // and `tn=0` keeps the filter from re-guessing the noise level (it guesses wrong).
        filters.push(format!("afftdn=nr={db}:nf={}:rf=-80:tn=0", num(noise_floor_db)));
    }
    if clip.normalize {
        filters.push("loudnorm=I=-16:TP=-1.5:LRA=11".into());
    }

    filters.extend(atempo_filters(clip.speed));
    filters.push(format!("volume={}", num(clip.volume)));

    // Fades live on the clip's own timeline; keep them inside the clip and apart from each other.
    let duration = clip.duration();
    let fade_in = clip.fade_in.min(duration);
    let fade_out = clip.fade_out.min(duration - fade_in);
    if fade_in > 0.0 {
        filters.push(format!("afade=t=in:st=0:d={}", num(fade_in)));
    }
    if fade_out > 0.0 {
        filters.push(format!("afade=t=out:st={}:d={}", num(duration - fade_out), num(fade_out)));
    }

    filters.push("aresample=48000".into());
    filters.push("aformat=sample_fmts=fltp:channel_layouts=stereo".into());
    let delay_ms = (clip.start * 1000.0).round() as i64;
    if delay_ms > 0 {
        filters.push(format!("adelay={delay_ms}:all=1"));
    }
    filters
}

/// FFmpeg's `atempo` only accepts 0.5 to 2, so bigger changes are chained.
/// Returns no filters for normal speed.
fn atempo_filters(speed: f64) -> Vec<String> {
    if (speed - 1.0).abs() < 1e-6 {
        return Vec::new();
    }
    let mut remaining = speed;
    let mut steps = Vec::new();
    while remaining > 2.0 {
        steps.push(2.0);
        remaining /= 2.0;
    }
    while remaining < 0.5 {
        steps.push(0.5);
        remaining /= 0.5;
    }
    steps.push(remaining);
    steps.iter().map(|s| format!("atempo={}", num(*s))).collect()
}

/// A number written the way FFmpeg likes: no exponent, no needless zeros.
pub(super) fn num(value: f64) -> String {
    let text = format!("{value:.6}");
    text.trim_end_matches('0').trim_end_matches('.').to_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn clip(track: u32, start: f64, in_point: f64, out_point: f64, speed: f64) -> ExportClip {
        ExportClip {
            path: "a.mp4".into(),
            track,
            start,
            in_point,
            out_point,
            speed,
            volume: 1.0,
            denoise: 0,
            low_cut: false,
            normalize: false,
            fade_in: 0.0,
            fade_out: 0.0,
            pos_x: 0.5,
            pos_y: 0.5,
            zoom: 1.0,
            opacity: 1.0,
            keyframes: vec![],
            audio_only: false,
            mute_audio: false,
        }
    }

    fn sound() -> ClipAudio {
        ClipAudio { present: true, noise_floor_db: -45.0 }
    }

    fn request(clips: Vec<ExportClip>) -> ExportRequest {
        ExportRequest {
            output_path: "out.mp4".into(),
            format: "mp4".into(),
            width: 1280,
            height: 720,
            fps: 30,
            crf: 23,
            encoder: "cpu".into(),
            clips,
            overlays: Vec::new(),
        }
    }

    fn text_overlay(track: u32, start: f64, duration: f64) -> ExportOverlay {
        ExportOverlay {
            kind: "text".into(),
            track,
            start,
            duration,
            center_x: 640.0,
            center_y: 360.0,
            width_px: 300,
            height_px: 80,
            opacity: 1.0,
            anim_in: "fade".into(),
            anim_in_duration: 0.5,
            anim_out: "none".into(),
            anim_out_duration: 0.5,
            image_path: None,
            png_base64: Some("AAAA".into()),
            keyframes: vec![],
        }
    }

    #[test]
    fn numbers_are_trimmed() {
        assert_eq!(num(10.0), "10");
        assert_eq!(num(0.0), "0");
        assert_eq!(num(1.5), "1.5");
        assert_eq!(num(100.0), "100");
    }

    #[test]
    fn tempo_is_chained_for_big_changes() {
        assert!(atempo_filters(1.0).is_empty());
        assert_eq!(atempo_filters(2.0), ["atempo=2"]);
        assert_eq!(atempo_filters(4.0), ["atempo=2", "atempo=2"]);
        assert_eq!(atempo_filters(0.25), ["atempo=0.5", "atempo=0.5"]);
        assert_eq!(atempo_filters(0.75), ["atempo=0.75"]);
    }

    #[test]
    fn audio_effects_run_in_a_sensible_order() {
        let mut c = clip(0, 2.0, 0.0, 10.0, 2.0); // lasts 5s on the timeline
        c.low_cut = true;
        c.denoise = 3;
        c.normalize = true;
        c.fade_in = 1.0;
        c.fade_out = 2.0;
        let chain = audio_filters(&c, -50.0).join(",");
        assert!(chain.contains("afftdn=nr=22:nf=-50:rf=-80:tn=0"));

        let position = |needle: &str| chain.find(needle).unwrap_or_else(|| panic!("missing {needle} in {chain}"));
        assert!(position("highpass") < position("afftdn"));
        assert!(position("afftdn") < position("loudnorm"));
        assert!(position("loudnorm") < position("atempo"));
        assert!(position("atempo") < position("volume"));
        assert!(position("volume") < position("afade=t=in"));
        assert!(position("afade=t=in") < position("afade=t=out:st=3:d=2"));
        assert!(position("afade=t=out") < position("aresample"));
        assert!(position("aresample") < position("adelay=2000"));
    }

    #[test]
    fn fades_are_kept_inside_the_clip() {
        let mut c = clip(0, 0.0, 0.0, 4.0, 1.0);
        c.fade_in = 3.0;
        c.fade_out = 3.0; // only 1s is left for the fade out
        let chain = audio_filters(&c, -45.0).join(",");
        assert!(chain.contains("afade=t=in:st=0:d=3"));
        assert!(chain.contains("afade=t=out:st=3:d=1"));
    }

    #[test]
    fn plain_clips_get_no_effects() {
        let chain = audio_filters(&clip(0, 0.0, 0.0, 4.0, 1.0), -45.0).join(",");
        for effect in ["highpass", "afftdn", "loudnorm", "afade", "atempo", "adelay"] {
            assert!(!chain.contains(effect), "{effect} should not be in {chain}");
        }
    }

    #[test]
    fn higher_tracks_are_drawn_last() {
        let req = request(vec![clip(1, 0.0, 0.0, 5.0, 1.0), clip(0, 9.0, 0.0, 5.0, 1.0)]);
        let sorted = sorted_items(&req);
        assert_eq!(sorted[0].track(), 0);
        assert_eq!(sorted[1].track(), 1);
    }

    #[test]
    fn overlays_are_layered_with_the_clips_by_track() {
        let mut req = request(vec![clip(0, 0.0, 0.0, 5.0, 1.0), clip(2, 0.0, 0.0, 5.0, 1.0)]);
        req.overlays = vec![text_overlay(1, 1.0, 3.0)];
        let items = sorted_items(&req);
        let kinds: Vec<_> = items.iter().map(|i| matches!(i, Item::Overlay(_))).collect();
        assert_eq!(kinds, [false, true, false], "the text (track 1) sits between the two clips");

        let graph = build(&req, &items, &[sound(), sound(), sound()]);
        assert!(graph.filter.contains("[1:v]format=rgba,fade=t=in:st=0:d=0.5:alpha=1,setpts=PTS+1/TB,format=yuva420p[v1]"));
        assert!(graph.filter.contains("overlay=x='640-w/2':y='360-h/2':eof_action=pass:enable='between(t,1,4)'[base2]"));
        // Only the two video clips have sound (plus the silent track they are mixed onto).
        assert!(graph.filter.contains("amix=inputs=3"));
        assert!(graph.filter.contains("[0:a]") && graph.filter.contains("[2:a]") && !graph.filter.contains("[1:a]"));
    }

    #[test]
    fn a_video_clip_is_sized_and_placed_by_its_zoom_and_position() {
        let mut c = clip(0, 1.0, 0.0, 5.0, 1.0);
        c.zoom = 0.5;
        c.pos_x = 0.25;
        c.pos_y = 0.75;
        let req = request(vec![c]);
        let items = sorted_items(&req);
        let graph = build(&req, &items, &[sound()]);

        assert!(graph.filter.contains("min(1280/iw,720/ih)*0.5"), "{}", graph.filter);
        assert!(graph.filter.contains("overlay=x='320-w/2':y='540-h/2'"), "{}", graph.filter);
        assert!(!graph.filter.contains("pad="), "the picture is placed by the overlay, not padded");
    }

    #[test]
    fn keyframes_move_and_resize_a_video_over_time() {
        use super::super::request::Keyframe;
        let mut c = clip(0, 2.0, 0.0, 6.0, 1.0);
        c.keyframes = vec![
            Keyframe { t: 1.0, x: 320.0, y: 360.0, scale: 1.0 },
            Keyframe { t: 4.0, x: 960.0, y: 360.0, scale: 0.5 },
        ];
        let req = request(vec![c]);
        let graph = build(&req, &sorted_items(&req), &[sound()]);
        // size: re-worked every frame, from the time since the clip began (1s and 4s)
        assert!(graph.filter.contains(":eval=frame"), "{}", graph.filter);
        assert!(graph.filter.contains("clip((t-1)/3,0,1)"), "{}", graph.filter);
        // position: from the time in the whole video (clip starts at 2s, so 3s and 6s)
        assert!(graph.filter.contains("overlay=x='(320+(640)*(clip((t-3)/3,0,1)"), "{}", graph.filter);

        let still = request(vec![clip(0, 0.0, 0.0, 5.0, 1.0)]);
        let graph = build(&still, &sorted_items(&still), &[sound()]);
        assert!(!graph.filter.contains("eval=frame"), "a video without keyframes keeps its simple scale");
    }

    #[test]
    fn bad_keyframes_are_rejected() {
        use super::super::request::Keyframe;
        let key = |t: f64, scale: f64| Keyframe { t, x: 1.0, y: 1.0, scale };
        let with = |keys: Vec<Keyframe>| {
            let mut c = clip(0, 0.0, 0.0, 5.0, 1.0);
            c.keyframes = keys;
            request(vec![c]).validate().is_ok()
        };
        assert!(with(vec![key(0.0, 1.0), key(2.0, 1.0)]));
        assert!(!with(vec![key(2.0, 1.0), key(1.0, 1.0)]), "out of order");
        assert!(!with(vec![key(1.0, 1.0), key(1.0, 1.0)]), "same moment twice");
        assert!(!with(vec![key(0.0, 0.0)]), "no size");
        assert!(!with(vec![key(f64::NAN, 1.0)]));
    }

    #[test]
    fn a_see_through_video_gets_a_transparency_channel() {
        let mut c = clip(0, 0.0, 0.0, 5.0, 1.0);
        c.opacity = 0.4;
        let req = request(vec![c]);
        let graph = build(&req, &sorted_items(&req), &[sound()]);
        assert!(graph.filter.contains("colorchannelmixer=aa=0.4,format=yuva420p"), "{}", graph.filter);

        let solid = request(vec![clip(0, 0.0, 0.0, 5.0, 1.0)]);
        let graph = build(&solid, &sorted_items(&solid), &[sound()]);
        assert!(!graph.filter.contains("colorchannelmixer"), "solid videos need no extra step");
    }

    #[test]
    fn a_detached_sound_draws_nothing_and_a_muted_clip_plays_no_sound() {
        let mut sound_only = clip(0, 0.0, 0.0, 5.0, 1.0);
        sound_only.audio_only = true;
        let mut picture_only = clip(1, 0.0, 0.0, 5.0, 1.0);
        picture_only.mute_audio = true;
        let req = request(vec![sound_only, picture_only]);
        let items = sorted_items(&req);
        let graph = build(&req, &items, &[sound(), sound()]);

        assert!(graph.filter.contains("[base0]null[base1]"), "{}", graph.filter);
        assert!(graph.filter.contains("[0:a]") && !graph.filter.contains("[1:a]"), "{}", graph.filter);
        assert!(graph.filter.contains("[1:v]") && !graph.filter.contains("[0:v]"), "{}", graph.filter);
        assert!(graph.filter.contains("amix=inputs=2"), "one sound + the silent track");

        let mut both = clip(0, 0.0, 0.0, 5.0, 1.0);
        both.audio_only = true;
        both.mute_audio = true;
        assert!(request(vec![both]).validate().is_err());
    }

    #[test]
    fn an_overlay_can_extend_the_video() {
        let mut req = request(vec![clip(0, 0.0, 0.0, 5.0, 1.0)]);
        req.overlays = vec![text_overlay(1, 4.0, 6.0)];
        assert_eq!(req.total_duration(), 10.0);
        assert!(req.validate().is_ok());
    }

    #[test]
    fn bad_overlays_are_rejected() {
        let ok = |o: ExportOverlay| {
            let mut req = request(vec![]);
            req.overlays = vec![o];
            req.validate().is_ok()
        };
        assert!(ok(text_overlay(1, 0.0, 3.0)));
        assert!(!ok(ExportOverlay { png_base64: None, ..text_overlay(1, 0.0, 3.0) }));
        assert!(!ok(ExportOverlay { anim_in: "wobble".into(), ..text_overlay(1, 0.0, 3.0) }));
        assert!(!ok(ExportOverlay { opacity: 2.0, ..text_overlay(1, 0.0, 3.0) }));
        assert!(!ok(ExportOverlay { duration: 0.0, ..text_overlay(1, 0.0, 3.0) }));
        assert!(!ok(ExportOverlay { kind: "image".into(), ..text_overlay(1, 0.0, 3.0) }), "an image needs a file");
    }

    #[test]
    fn graph_places_clips_and_mixes_audio() {
        let req = request(vec![clip(0, 0.0, 0.0, 5.0, 1.0), clip(1, 8.0, 10.0, 13.0, 2.0)]);
        let sorted = sorted_items(&req);
        let graph = build(&req, &sorted, &[sound(), sound()]);

        // 5s clip + (3s at 2x = 1.5s) starting at 8s => 9.5s total.
        assert!(graph.filter.starts_with("color=c=black:s=1280x720:r=30:d=9.5"));
        assert!(graph.filter.contains("setpts=PTS+8/TB[v1]"));
        assert!(graph.filter.contains("enable='between(t,8,9.5)'"));
        assert!(graph.filter.contains("adelay=8000:all=1"));
        assert!(graph.filter.contains("atempo=2"));
        // two clips with sound + the silent track they are mixed onto
        assert!(graph.filter.contains("amix=inputs=3:normalize=0:duration=first"));
        assert!(graph.filter.contains("anullsrc=r=48000:cl=stereo:d=9.5[silence]"));
        assert_eq!(graph.audio_label, Some("[aout]"));
    }

    #[test]
    fn no_audio_means_no_audio_output() {
        let req = request(vec![clip(0, 0.0, 0.0, 5.0, 1.0)]);
        let sorted = sorted_items(&req);
        let graph = build(&req, &sorted, &[ClipAudio { present: false, noise_floor_db: -45.0 }]);
        assert_eq!(graph.audio_label, None);
        assert!(!graph.filter.contains("amix"));
    }

    #[test]
    fn bad_requests_are_rejected() {
        assert!(request(vec![]).validate().is_err());
        let mut odd = request(vec![clip(0, 0.0, 0.0, 5.0, 1.0)]);
        odd.width = 1281;
        assert!(odd.validate().is_err());
        assert!(request(vec![clip(0, 0.0, 5.0, 5.0, 1.0)]).validate().is_err());
        assert!(request(vec![clip(0, 0.0, 0.0, 5.0, 1.0)]).validate().is_ok());
    }
}
