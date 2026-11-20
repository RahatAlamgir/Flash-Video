//! FFmpeg filters for text and image overlays, including their entrance and exit animations.
//!
//! IMPORTANT: the animation formulas here must match `src/overlay/animation.ts` in the
//! interface, so the exported video moves exactly like the preview.
//!
//! An animation has two halves, "in" (when the overlay appears) and "out" (when it leaves).
//! Each half has a progress `p` that goes 0 -> 1 during "in" and 1 -> 0 during "out",
//! where p = 1 means "fully shown". Kinds:
//!   fade        opacity follows p
//!   slide-*     opacity follows p, and it travels in from (or out to) that side
//!   zoom        opacity follows p, size grows from 50% to 100%
//!   pop         opacity follows p, size overshoots slightly then settles
//!
//! Opacity uses FFmpeg's `fade` (a straight line in time); movement and size use
//! the same easing as the preview.

use super::graph::num;
use super::keyframes;
use super::request::{ExportOverlay, Keyframe};

/// How far a slide travels, as a fraction of the frame.
const SLIDE_DISTANCE: f64 = 0.25;

/// What one half of an animation does, written as FFmpeg expressions.
struct Phase {
    dx: String,
    dy: String,
    scale: String,
}

impl Phase {
    fn none() -> Self {
        Phase { dx: "0".into(), dy: "0".into(), scale: "1".into() }
    }
}

/// Ease-out: fast at first, slow at the end. `p` is an FFmpeg expression.
fn ease(p: &str) -> String {
    format!("(1-pow(1-({p}),3))")
}

/// Movement and size for animation `kind` at progress `p` (an FFmpeg expression).
fn phase(kind: &str, p: &str, frame_w: f64, frame_h: f64) -> Phase {
    let away = |distance: f64, sign: &str| format!("({sign}(1-{})*{})", ease(p), num(distance));
    match kind {
        "slide-left" => Phase { dx: away(SLIDE_DISTANCE * frame_w, "-"), ..Phase::none() },
        "slide-right" => Phase { dx: away(SLIDE_DISTANCE * frame_w, ""), ..Phase::none() },
        "slide-up" => Phase { dy: away(SLIDE_DISTANCE * frame_h, "-"), ..Phase::none() },
        "slide-down" => Phase { dy: away(SLIDE_DISTANCE * frame_h, ""), ..Phase::none() },
        "zoom" => Phase { scale: format!("(0.5+0.5*{})", ease(p)), ..Phase::none() },
        "pop" => Phase {
            scale: format!("(1+2.70158*pow(({p})-1,3)+1.70158*pow(({p})-1,2))"),
            ..Phase::none()
        },
        _ => Phase::none(),
    }
}

fn is_on(kind: &str, duration: f64) -> bool {
    kind != "none" && duration > 0.0
}

/// Progress of the "in" half at `time`, for an overlay that starts at `start`.
fn progress_in(time: &str, start: &str, duration: f64) -> String {
    format!("clip(({time}-{start})/{},0,1)", num(duration))
}

/// Progress of the "out" half at `time`, for an overlay that ends at `end`.
fn progress_out(time: &str, end: &str, duration: f64) -> String {
    format!("clip(({end}-{time})/{},0,1)", num(duration))
}

/// Everything that happens to the picture before it is laid on the video: size, fades,
/// opacity, zoom/pop, and shifting to its start time. Goes between `[k:v]` and the output label.
pub fn stream_filters(o: &ExportOverlay) -> String {
    let mut filters = vec!["format=rgba".to_owned()];
    if o.kind == "image" {
        filters.push(format!("scale={}:{}", o.width_px, o.height_px));
    }

    let in_on = is_on(&o.anim_in, o.anim_in_duration);
    let out_on = is_on(&o.anim_out, o.anim_out_duration);
    if in_on {
        filters.push(format!("fade=t=in:st=0:d={}:alpha=1", num(o.anim_in_duration)));
    }
    if out_on {
        let start = (o.duration - o.anim_out_duration).max(0.0);
        filters.push(format!("fade=t=out:st={}:d={}:alpha=1", num(start), num(o.anim_out_duration)));
    }
    if o.opacity < 0.999 {
        filters.push(format!("colorchannelmixer=aa={}", num(o.opacity)));
    }

    // Zoom and pop change the size every frame. Here time `t` starts at 0 for the overlay.
    let mut scales = Vec::new();
    if in_on {
        let p = progress_in("t", "0", o.anim_in_duration);
        scales.push(phase(&o.anim_in, &p, 1.0, 1.0).scale);
    }
    if out_on {
        let p = progress_out("t", &num(o.duration), o.anim_out_duration);
        scales.push(phase(&o.anim_out, &p, 1.0, 1.0).scale);
    }
    // Keyframes can change the size too (time starts at 0 for the overlay here).
    if !o.keyframes.is_empty() {
        scales.push(keyframes::track(&Keyframe::scales(&o.keyframes), "t", 0.0));
    }
    scales.retain(|s| s != "1");
    if !scales.is_empty() {
        let factor = scales.join("*");
        filters.push(format!("scale=w='max(2,iw*({factor}))':h='max(2,ih*({factor}))':eval=frame"));
    }

    filters.push(format!("setpts=PTS+{}/TB", num(o.start)));
    filters.push("format=yuva420p".into());
    filters.join(",")
}

/// The `x` and `y` expressions for the `overlay` filter: the centre position plus any slide offset.
/// (In the overlay filter, `t` is the time in the whole video and `w`/`h` are the overlay's size.)
pub fn position(o: &ExportOverlay, frame_w: u32, frame_h: u32) -> (String, String) {
    let (fw, fh) = (f64::from(frame_w), f64::from(frame_h));
    // With keyframes the centre is an expression of the time in the whole video.
    let (centre_x, centre_y) = if o.keyframes.is_empty() {
        (num(o.center_x), num(o.center_y))
    } else {
        (
            keyframes::track(&Keyframe::xs(&o.keyframes), "t", o.start),
            keyframes::track(&Keyframe::ys(&o.keyframes), "t", o.start),
        )
    };
    let mut x = format!("{centre_x}-w/2");
    let mut y = format!("{centre_y}-h/2");

    let mut add = |phase: Phase| {
        if phase.dx != "0" {
            x.push_str(&format!("+{}", phase.dx));
        }
        if phase.dy != "0" {
            y.push_str(&format!("+{}", phase.dy));
        }
    };
    if is_on(&o.anim_in, o.anim_in_duration) {
        let p = progress_in("t", &num(o.start), o.anim_in_duration);
        add(phase(&o.anim_in, &p, fw, fh));
    }
    if is_on(&o.anim_out, o.anim_out_duration) {
        let p = progress_out("t", &num(o.end()), o.anim_out_duration);
        add(phase(&o.anim_out, &p, fw, fh));
    }
    (x, y)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn overlay(anim_in: &str, anim_out: &str) -> ExportOverlay {
        ExportOverlay {
            kind: "text".into(),
            track: 1,
            start: 2.0,
            duration: 4.0,
            center_x: 640.0,
            center_y: 360.0,
            width_px: 300,
            height_px: 80,
            opacity: 1.0,
            anim_in: anim_in.into(),
            anim_in_duration: 0.5,
            anim_out: anim_out.into(),
            anim_out_duration: 1.0,
            image_path: None,
            png_base64: Some(String::new()),
            keyframes: vec![],
        }
    }

    #[test]
    fn a_still_overlay_has_no_animation_filters() {
        let o = overlay("none", "none");
        let chain = stream_filters(&o);
        assert_eq!(chain, "format=rgba,setpts=PTS+2/TB,format=yuva420p");
        assert_eq!(position(&o, 1280, 720), ("640-w/2".to_owned(), "360-h/2".to_owned()));
    }

    #[test]
    fn fades_use_the_fade_filter_on_the_alpha_channel() {
        let chain = stream_filters(&overlay("fade", "fade"));
        assert!(chain.contains("fade=t=in:st=0:d=0.5:alpha=1"));
        assert!(chain.contains("fade=t=out:st=3:d=1:alpha=1"));
        assert!(!chain.contains("scale="), "a fade must not change the size");
    }

    #[test]
    fn opacity_is_applied_and_images_are_resized() {
        let mut o = overlay("none", "none");
        o.kind = "image".into();
        o.opacity = 0.5;
        let chain = stream_filters(&o);
        assert!(chain.contains("scale=300:80"));
        assert!(chain.contains("colorchannelmixer=aa=0.5"));
    }

    #[test]
    fn slides_move_the_position_and_zoom_changes_the_size() {
        let (x, y) = position(&overlay("slide-left", "slide-down"), 1280, 720);
        assert!(x.starts_with("640-w/2+(-(1-"), "x was {x}");
        assert!(x.contains("clip((t-2)/0.5,0,1)"));
        assert_eq!(y, format!("360-h/2+((1-(1-pow(1-(clip((6-t)/1,0,1)),3)))*180)"));

        let chain = stream_filters(&overlay("zoom", "pop"));
        assert!(chain.contains("eval=frame"));
        assert!(chain.contains("clip((t-0)/0.5,0,1)"));
        assert!(chain.contains("clip((4-t)/1,0,1)"));
    }

    #[test]
    fn keyframes_move_and_resize_an_overlay() {
        let mut o = overlay("none", "none");
        o.keyframes = vec![
            Keyframe { t: 0.0, x: 100.0, y: 100.0, scale: 1.0 },
            Keyframe { t: 2.0, x: 500.0, y: 300.0, scale: 2.0 },
        ];
        let (x, y) = position(&o, 1280, 720);
        // the overlay starts at 2s in the video, so its keyframes are at 2s and 4s there
        assert!(x.starts_with("(100+(400)*(clip((t-2)/2,0,1)"), "{x}");
        assert!(x.ends_with("-w/2"), "{x}");
        assert!(y.starts_with("(100+(200)*"), "{y}");
        // its size changes every frame, with the time since it started
        let chain = stream_filters(&o);
        assert!(chain.contains("eval=frame") && chain.contains("(1+(1)*"), "{chain}");
    }

    #[test]
    fn zero_length_animations_are_ignored() {
        let mut o = overlay("slide-left", "zoom");
        o.anim_in_duration = 0.0;
        o.anim_out_duration = 0.0;
        assert_eq!(stream_filters(&o), "format=rgba,setpts=PTS+2/TB,format=yuva420p");
        assert_eq!(position(&o, 1280, 720).0, "640-w/2");
    }
}
