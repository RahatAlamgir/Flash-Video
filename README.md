# Flash Video

A fast desktop video editor for Windows, built with **Rust + Tauri**.

Layout: media library (left), preview player (center), properties (right), timeline (bottom).

## Current features (v0.1)

- Import videos, sounds and pictures (**+** in the media panel, or drag files onto the window). Videos: MP4, MOV, MKV, AVI,
  WebM, WMV, FLV, MPG, TS, 3GP and more. Sounds: MP3, WAV, M4A, AAC, OGG, OPUS, FLAC, WMA (they become green sound clips).
  Pictures: PNG, JPG, WEBP, BMP, GIF.
- **Formats the preview can't play** (MKV, AVI, HEVC, WMA...) get a smaller copy made in the background (a card in the
  media panel says "Preparing preview 40%"); the picture appears when it is ready. The export always uses the original file.
  Copies are kept in the app's `data/previews` folder and reused next time.
- Preview player with play / pause, jump to start / end
- Multi-track timeline (add / remove tracks; higher tracks play on top, audio mixes)
- Clips sit freely: leave gaps, drag to any time or track. Split and delete never move other clips
- Drag media onto a track, drag clip edges to trim. **Scroll the mouse wheel over the timeline to zoom** (around the mouse,
  gently: about 5% per notch); Shift + wheel scrolls sideways, Alt + wheel scrolls up and down.
- **Canvas zoom** (the preview): scroll the wheel over the preview, or use the - / + buttons at its top right, to zoom
  25% to 800%; click the label ("Fit" or a percentage) to fit the canvas to the window. Move around when zoomed in with
  Ctrl + drag, the middle mouse button, dragging the dark background, or Shift / Alt + wheel. This only changes the view,
  not the project, and editing works the same at any zoom.
- **Undo / redo**: Ctrl+Z goes back, Ctrl+Y (or Ctrl+Shift+Z) goes forward, up to 20 steps. A whole drag, slider move
  or burst of typing is one step. Imported media stays in the library; deleting media can be undone.
- The red playhead moves only when you click or drag the ruler (or drag the red handle). Clicking clips or empty space never moves it
- Clips (and trimmed edges) stick to neighbouring clip edges and to the red playhead when close; hold Alt to drag without sticking
- Properties: speed, volume, opacity, audio tools, source details (trim clips by dragging their edges on the timeline;
  position and size are changed with the mouse in the preview). Text and pictures show only their own settings, opacity and animation.
- **Export** to MP4 or MKV (H.264 + AAC): all tracks, gaps, trims, speed and volume are rendered with FFmpeg.
  Choose size (match source / 1080p / 720p / 480p), frame rate, quality and encoder. Progress bar and Cancel included.
- **Text and pictures** (toolbar: Text, Picture): they are clips on their own tracks. Click one in the preview to select it,
  drag to move (clicks onto the frame's centre lines and borders; hold Alt to turn that off), drag a corner to resize (text size / picture size),
  drag a side to stretch (text: where lines wrap). Edit the text, font, size, colour, outline and background box in Properties.
  Animations for entering and leaving: fade, slide (4 directions), zoom, pop. Pictures: PNG, JPG, WEBP, BMP, GIF.
  The export draws them with the same code and formulas as the preview.
- **Timeline pictures**: video clips show a film strip of small frames (always at their natural shape, never stretched),
  detached sounds show a waveform, and pictures show their picture tiled along the clip. The film strip and waveform are
  made by FFmpeg in the background right after import (a few seconds for a long video); clips stay a flat colour until then.
  Only the part of a clip near the screen is drawn, so very long clips and high zoom stay fast.
- **Shapes** (toolbar: Shape): rectangle, rounded rectangle, ellipse, triangle, diamond, hexagon, star, heart, plus and
  arrows (right, left, up, down), chosen from a picture grid in Properties, with a fill colour.
  They move and resize like pictures and take the same animations and opacity. The **border is off by default**; turning
  it on shows its colour, thickness and its own opacity. The shape's *Fill opacity* and *Border opacity* sliders are separate, and Appearance > Opacity fades the whole shape. Shapes are drawn by `overlay/shapeRenderer.ts` and sent to the export as
  pictures, the same way text is.
- **Shadow and glow** (text and shapes; Properties > Shadow and glow, both off by default): a shadow with colour, strength,
  blur, distance and direction, and a glow with colour, strength and size. Drawn by `overlay/effects.ts` around the
  object's own picture, so the export looks the same as the preview. (Pictures and videos don't have them yet.)
- **Turn and crop** (Properties > Appearance / Crop): every video, text, picture and shape can be turned (drag the round
  handle above it in the preview, Shift clicks onto 15 degree steps, or type the angle). Videos and pictures can be cropped
  from each side (the cut is not drawn; the picture keeps its size and centre).
- **Transitions** (video clips; Properties > Transitions, the same enter / exit animations as text): fade, slide (4 ways),
  zoom and pop. For a crossfade, put the next video on a track above so it overlaps the end of the first, and give it a Fade enter.
- **Enhance** (videos; Properties > Enhance): noise removal, sharpening, brightness, contrast, colour, an "Auto enhance"
  button, and smooth slow motion (makes in-between frames when a clip is slowed down; slower to export). Colour shows in the
  preview, the rest in the export. Export frame rate: 24 to 120, or "Same as the first video".
- **Shadow and glow also work on pictures and videos** (not only text and shapes). Pictures are drawn on a canvas for it,
  videos get it from FFmpeg in the export and from CSS in the preview.
- **Properties stay short.** The optional blocks (Keyframes, Appearance, Remove background, Crop, Enhance, Shadow and glow,
  Transitions / Animation) are not shown by default. Right-click the clip, on the canvas or in the timeline, and choose
  *Add property*; *Remove property* hides one again and puts its settings back to normal. A block that is already in use
  is always shown (`components/blocks.ts`).
- **AI cut-out** (Properties > Remove background > AI cut-out; videos and pictures): choose **Person** or **Product**, press
  *Cut out the background*, and an AI model removes the background with no green screen needed. *Person* uses Robust Video
  Matting (soft hair edges, steady between frames; best for people in video). *Product* uses U²-Net (finds the main object of a
  picture; best for products and still pictures, a little rough on fast video). A video is cut out once, for the part of the
  clip you have when you press the button (with a progress bar); the preview then plays a see-through copy and the export lays
  the saved mask over the original file, so the exported quality is the original's. If the clip is lengthened afterwards the
  cut-out is not used until you press *Cut out again*. A picture becomes a new PNG with a transparent background.
  Nothing comes with Flash Video: the first time, it asks and downloads ONNX Runtime with DirectML (about 26 MB, from PyPI) and the model
  (about 15 MB for Person, 5 MB for Product) into `data/ai` next to the app (checksum-checked; uninstalling removes them).
  Everything runs on this PC, on the graphics card (any DirectX 12 GPU, via DirectML) when there is one, otherwise on the CPU. The very first cut-out after installing is slower while the GPU prepares itself. The cut-out files are kept in `data/cutouts`. Code: `src-tauri/src/commands/cutout/`,
  `src/services/cutout.ts`, `src/components/cutoutSection.ts` and `cutoutSetup.ts`.
- **Remove background** (videos and pictures; Properties > Remove background, off by default): pick a colour (a green screen; the colour
  picker's eyedropper can take it from the picture), and everything close to it becomes see-through. *Range* is how far from the colour
  still counts, *Soft edge* blends the border. The export uses FFmpeg's `colorkey` and the preview uses the same formula
  (`overlay/chromaKey.ts`), so they match. A keyed video is shown on a canvas in the preview (the video plays hidden behind it).
  The colour and sliders are fixed (not part of the keyframes).
- **Keyframes** (Properties > Keyframes, at the top; also the **K** key): one keyframe holds everything about a clip at
  one moment: **position, size, turn, opacity, crop, volume, shadow and glow strength and (for videos) Enhance: sharpness, brightness, contrast, colour** (sounds just volume). Press *Add keyframe here*, move the
  playhead, then change anything: drag the object, drag a corner, turn it with the round handle, move the Opacity / Crop /
  Rotation sliders or the Volume slider. A keyframe is made at the playhead and, when played, everything glides from one
  keyframe to the next (easing out of one and into the next). A bright yellow diamond on a thin line in the middle of the clip marks
  each keyframe on the timeline; the list in Properties jumps to one (click) or removes it (x). While a clip has keyframes,
  its sliders show the value at the playhead. Splitting a clip keeps its keyframes on both halves (with new ones at the cut);
  trimming the front keeps their moments. The export uses the same formulas (`overlay/motion.ts` and `export/keyframes.rs`,
  `export/picture.rs`); values that do not change between keyframes use cheaper fixed steps. While a clip has keyframes,
  Fit / Fill canvas are off and only corners resize.
- **Canvas** (the picture size of the finished video): shown with a clear edge and a size label on the preview
  (click the label to open the menu). Resize it by dragging the handles outside its right edge, bottom edge or corner
  (Shift keeps the shape, sizes click onto 1080 / 1920... and Alt turns that off), or use the **Canvas dropdown in the
  top bar** with presets (landscape, vertical, square, portrait, classic, cinema) and exact width / height. By default it follows
  the first video. Text and pictures keep their relative place and proportions when the canvas changes.
  Export sizes are named by the short side (1080 = 1920x1080 landscape or 1080x1920 vertical).
- **Media library**: small thumbnails in a grid with a size slider, or a compact list (button in the panel header).
- **Resize and move videos**: click a video in the preview (that selects it; play with the Play button or Space), then drag it
  to move it (it clicks onto the canvas centre and borders like text and pictures) or drag a corner to resize it (right-click it for Align, Fit, Fill and Reset).
  Pictures keep their shape; parts outside the frame are cropped, like in the export.
- **Split audio**: right-click a video in the timeline > Split audio pulls its sound into its own green audio clip on
  another track. It starts in sync, then can be moved, trimmed, split, faded, cleaned up or deleted on its own. The video
  becomes silent (right-click it > "Use the video's own sound again" to undo).
- **Right-click menus** (the browser's own menu is switched off, except in text boxes):
  - on a video, text or picture on the canvas: Align (left / center / right / top / middle / bottom), Fit to canvas,
    Fill canvas, Reset, Duplicate, Delete
  - on a clip in the timeline: Split, Split audio, Duplicate, Delete
  - on empty timeline space: Add track, Remove top track
- **Opacity**: videos, pictures and text can be made see-through (Properties > Appearance). The video's sound block
  is hidden when its sound was split out, since there is nothing left to edit.
- **Properties panel**: a header says what is selected (kind, name, length), each block is a card, yes/no settings are
  switches, bold / italic / alignment are button groups, and shapes are picked from a grid. On the timeline, text clips are
  a see-through white bar with a pure white name.
- **Every Properties block can be minimized** (click its title); the choice is remembered. The Animation block of text,
  pictures and shapes starts minimized when no animation is set, and opens by itself when one is.
- **Audio tools** (per clip, in Properties > Audio): noise removal (light / medium / strong), low cut for rumble,
  loudness evening, fade in and fade out. Fades also play in the preview; the rest are applied on export.
  Noise removal listens to each clip first to find its background noise level.
- **GPU encoding**: the app tests NVIDIA (NVENC), Intel (Quick Sync) and AMD (AMF) encoders on startup and offers the ones
  that work. The GPU is used for encoding and decoding; scaling and layering still run on the CPU.

Shortcuts: `Space` play/pause, `S` split at playhead, `Delete` remove selected clip, `Home` / `End` jump,
`K` add / remove a keyframe at the playhead, `Ctrl+Z` undo, `Ctrl+Y` / `Ctrl+Shift+Z` redo.

## Run it

Needs Rust, Node.js and the Visual Studio C++ Build Tools. The app uses FFmpeg: it looks in its own `ffmpeg` folder
first, then on the PATH, then in the winget folder. If it finds none, it asks to download it (see below).

```powershell
npm install
npm run tauri dev
```

Build the installer: `npm run tauri build` (makes `src-tauri/target/release/bundle/nsis/Flash Video_<version>_x64-setup.exe`).
It installs for the current user only (no admin rights), into `%LOCALAPPDATA%\Flash Video`.

**FFmpeg on a PC that doesn't have it**: the installer checks (at the end of the installation it runs
`flash-video.exe --install-ffmpeg`). If the PC has no FFmpeg it downloads it, about 80 MB (the build winget uses, from its
official GitHub copy, with gyan.dev as the backup), checks it against the publisher's checksum, keeps only `ffmpeg.exe` and
`ffprobe.exe`, and puts them in an `ffmpeg` folder inside the install folder. The installer's "space required" and the size
Windows lists under Settings > Apps are the real total (about 217 MB). If the download fails, the install still finishes.
The app does the same check when it starts (and when Export is pressed) and offers the download again, in case FFmpeg was
removed later.
**Everything stays in the install folder**: besides `ffmpeg`, the app keeps its own saved data (settings, web view profile)
in a `data` folder there, so nothing is written to AppData. Uninstalling removes both folders (updating the app keeps them);
see `src-tauri/installer-hooks.nsh`. (Only the usual Windows entries sit outside: the Start Menu / desktop shortcuts and the
uninstall entry, which the uninstaller removes. Temporary files made during an export are in the temp folder and deleted afterwards.)
Code: `src-tauri/src/commands/ffmpeg_setup.rs`, `src-tauri/src/lib.rs` and `src/components/ffmpegSetup.ts`.
Test the download for real (needs internet): `cargo test real_download -- --ignored --nocapture`.

## Project structure

```
index.html              Page shell (loads src/main.ts)
src/                    Interface (TypeScript)
  main.ts               Starts everything
  types.ts              Shared data shapes (asset, clip, project state)
  state/
    store.ts            The one place project state lives
    timelineMath.ts     Clip timing, neighbours, where a dropped clip may land
    history.ts          Undo / redo (20 steps). Project state is never changed in place, so old states are just kept
  services/             Behaviour, no HTML
    editor.ts           Add / split / delete / trim clips (all edits go here)
    playback.ts         Timeline clock + one stacked <video> player per track
    mediaImport.ts      File picker and reading video info
    mediaVisuals.ts     Loads each video's film strip and waveform (for the timeline) in the background
    dragDrop.ts         Dropping files from Explorer
    keyboard.ts         Keyboard shortcuts
    timelineDrag.ts     Mouse dragging: media to timeline, reorder, trim, scrub
    overlayEditor.ts    Add / change text and picture clips
    videoEditor.ts      Video size/position, split audio (detach)
    arrange.ts          Align / fit / fill / reset objects on the canvas
    clipActions.ts      Delete and duplicate a clip
    keyframes.ts        Add / change / remove keyframes (everything about a clip over time)
    imageCache.ts       Loaded pictures (for shadows and glow around them)
    exportLook.ts       A clip's look (turn, crop, fades, clean-up, effects) in the form the export reads
    canvasEditor.ts     Set / reset the canvas size
    overlayDrag.ts      Moving and resizing text and pictures in the preview
    exporter.ts         Sends the timeline to the Rust export command, listens for progress
    (state/audio.ts)    Default audio settings and the preview's fade volume
  components/           One file per screen area
    toolbar.ts          Top bar: Canvas dropdown, Text, Shape, Export (import is in Media, split / delete in Timeline)
    mediaPanel.ts  preview.ts  properties.ts  timeline.ts
    contextMenus.ts     What each right-click menu offers
    previewZoom.ts      Zoom and pan of the canvas view in the preview (wheel, buttons, Ctrl-drag)
    clipVisuals.ts      Draws the film strip / waveform on timeline clips (only what is near the screen)
    ffmpegSetup.ts      The "FFmpeg is needed" window: asks, then downloads with a progress bar
    audioSection.ts     The Audio block inside Properties
    motionSection.ts    The Keyframes block of Properties
    blocks.ts           Which optional Properties blocks a clip shows, and the Add / Remove property menu entries
    overlaySection.ts   The Text / Position / Animation blocks inside Properties
    canvasMenu.ts       The Canvas dropdown in the top bar (presets, width / height)
    canvasHandles.ts    Canvas size label and the drag handles on the preview
    collapsible.ts      Minimize / expand for every Properties block
    overlayLayer.ts     Draws text and pictures over the video, selection box and handles
  overlay/              Text and picture rules shared by the preview and the export
    animation.ts          Animation formulas (must match overlay_graph.rs)
    textRenderer.ts       Draws text into a picture (preview and export both use it)
    motion.ts             Where a keyframed object is at a moment (must match export/keyframes.rs)
    effects.ts            Shadow and glow around a text / shape picture
    chromaKey.ts          Background removal: make one colour see-through (must match FFmpeg's colorkey)
    imageRenderer.ts      Draws a picture with its crop and effects
    geometry.ts           Turned / cropped boxes, and the CSS for crop, shadow, glow and colour in the preview
    sanitize.ts           Keeps rotation, crop, effects and clean-up values in range
    shapeRenderer.ts      Draws shapes (fill, optional border) into a picture, the same way
    defaults.ts  canvasPresets.ts
    frame.ts              The canvas: size, shape, standard sizes
    exportDialog.ts     The Export window (settings, progress, result)
  ui/                   Shared UI pieces (layout, icons, toast messages, the right-click menu widget)
  utils/                Small helpers (formatting, DOM, wheel-zoom speed)
  styles/               One CSS file per area
src-tauri/              Rust side
  src/lib.rs            App setup
  src/commands/         Commands the interface can call (one file or folder per area)
    media.rs            Reads a video / sound file with FFprobe (length, size, frame rate, can the preview play it?)
    cutout/             AI cut-out: engine.rs (downloads ONNX Runtime + models), runtime.rs (loads them), person.rs
                        (RVM) and product.rs (U²-Net), frames.rs (FFmpeg frame pipes), job.rs / image_job.rs (a clip / a picture)
    net.rs, data_folder.rs  Shared: checked downloads, and the app's data folders
    preview.rs          Makes the smaller preview copy of files the player can't play (has tests)
    system.rs           Show a file in File Explorer
    ffmpeg_setup.rs     Downloads FFmpeg into the app folder when the PC has none (checksum-checked, has tests)
    visuals.rs          Film strip and sound waveform for the timeline (FFmpeg, has tests)
    export/             Export with FFmpeg
      request.rs          What the interface sends, plus validation
      graph.rs            Timeline -> FFmpeg filter graph (unit tests)
      ffmpeg.rs           Finds FFmpeg / FFprobe
      encoders.rs         CPU and GPU encoders: detects which work, builds their options
      keyframes.rs        Keyframe motion as FFmpeg expressions (must match overlay/motion.ts)
      look.rs             A picture's look as the export reads it (turn, crop, fades, clean-up, shadow, glow)
      picture.rs          The shared picture steps: crop, turn, fades, opacity (and keys), shadow and glow
      animation.rs        Enter / exit animation formulas (must match overlay/animation.ts)
      chain.rs            Small helper for writing a filter graph stream by stream
      overlay_graph.rs    Text/picture overlays and their animations (must match animation.ts)
      runner.rs           Runs FFmpeg, progress events, cancel
  tauri.conf.json       Window, security and bundle settings
  capabilities/         What the interface is allowed to do
```

## Notes for future work

- Tauri's native file-drop is on, so HTML5 drag and drop *inside* the page does not work on Windows.
  All in-app dragging uses pointer events instead (see `services/timelineDrag.ts`).
- App icon source is `assets/app-icon.png`: drawn to match the Flash Editor app icon (same rounded square, blue-violet
  colours and soft shadow) with a play triangle instead of the lightning bolt. The top bar has no logo or name (the window's title bar already shows both). Regenerate all sizes with `npx tauri icon assets/app-icon.png`
  (then delete the `android` and `ios` folders it creates inside `src-tauri/icons`).
- **Design rule: no gradients anywhere in the interface** (flat colours only). Only the app icon file uses a
  blue-violet gradient, on purpose, to match Flash Editor.
- The preview uses the built-in WebView2 player, so for now only formats it can play (MP4/H.264) work.
  MKV and others will need preview copies made with FFmpeg.
- Export tests: `cargo test` (in `src-tauri`) checks the filter graph. To render a real file:
  `$env:FLASH_TEST_VIDEO="C:\path\video.mp4"; cargo test end_to_end -- --ignored --nocapture`
  (optional: `FLASH_TEST_ENCODER=cpu|nvenc|qsv|amf`, `FLASH_TEST_SECONDS=60`, `FLASH_TEST_SIZE=1080`,
  `FLASH_TEST_AUDIO=denoise=3,lowcut=1,normalize=1,fadein=1,fadeout=1`)
- **Keep the animation formulas in sync**: `src/overlay/animation.ts` and `overlay_graph.rs` describe the same motion.
  `cargo test overlay_export -- --ignored` (with `FLASH_TEST_PNG`, `FLASH_TEST_ANIM_IN/OUT`) renders them for checking.
- A test in `request.rs` holds a real request from the interface, so renamed fields on either side fail `cargo test`.
- Audio is mixed onto a silent track as long as the video. Without it, FFmpeg writes a broken file when every
  sound starts late (found while testing detached audio).
- FFmpeg quirk found while testing keyframes: a `format=` step straight after a per-frame `scale` (`eval=frame`) makes it stop
  resizing, so keyframed videos put their colour-format step before the scale.
- In the export, every picture step (crop, turn, fades, opacity keys, shadow) comes before the final per-frame `scale`.
  The same quirk as above applies to every `format=`-changing step, so `picture.rs` does them all first.
- Real-render test inputs (`cargo test exports_a_real_video -- --ignored`): `FLASH_TEST_KEYS=time:x:y:scale:rotation:opacity:volume:cropL:cropT:cropR:cropB,...`, `FLASH_TEST_LOOK` (a look as JSON, e.g.
  `{"rotation":30,"crop":{"left":0.2}}`), `FLASH_TEST_SOUND_FILE`, `FLASH_TEST_DIMS=1280x720`.
  `cargo test real_preview -- --ignored` (with `FLASH_TEST_FILE`) converts a file for the preview.
- Each clip becomes its own FFmpeg input (`-ss/-t/-i`), so very large timelines make a very long command line.
- Later tools (audio cleanup, background removal, enhancement, fps control, animations) will build on the same FFmpeg setup.
