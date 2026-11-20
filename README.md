# Flash Video

A fast desktop video editor for Windows, built with **Rust + Tauri**.

Layout: media library (left), preview player (center), properties (right), timeline (bottom).

## Current features (v0.1)

- Import MP4 videos and pictures (**+** in the media panel, or drag files onto the window)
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
- **Shapes** (toolbar: Shape): rectangle, rounded rectangle, ellipse, triangle and star, drawn with a fill colour.
  They move and resize like pictures and take the same animations and opacity. The **border is off by default**; turning
  it on shows its colour, thickness and its own opacity. A shape's Opacity slider is its fill only, so the fill and the
  border opacities never change each other. Shapes are drawn
  by `overlay/shapeRenderer.ts` and sent to the export as pictures, the same way text is.
- **Keyframes (motion)**: make any video, text, picture or shape move. Put the object where you want it, press
  **Add keyframe here** in Properties > Motion (or the **K** key), move the playhead, and drag the object somewhere
  else in the preview: that sets a second keyframe, and when played the object glides from one place to the other
  (easing out and into each stop). Dragging a corner at a keyframe moment changes the size there too. A white diamond
  on the clip marks each keyframe; Properties lists them (click one to jump to it, x removes it). Splitting a clip
  keeps its motion, trimming the front keeps the moments. The export uses the same formulas (`overlay/motion.ts` and
  `export/keyframes.rs`). While a clip has keyframes, Fit/Fill canvas are off and only corners resize.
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

Needs Rust, Node.js, the Visual Studio C++ Build Tools and FFmpeg (`winget install Gyan.FFmpeg`).
The app finds FFmpeg on the PATH or in the winget folder.

```powershell
npm install
npm run tauri dev
```

Build an installer: `npm run tauri build`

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
    keyframes.ts        Add / change / remove keyframes (moving objects over time)
    canvasEditor.ts     Set / reset the canvas size
    overlayDrag.ts      Moving and resizing text and pictures in the preview
    exporter.ts         Sends the timeline to the Rust export command, listens for progress
    (state/audio.ts)    Default audio settings and the preview's fade volume
  components/           One file per screen area
    toolbar.ts          Top bar: Canvas dropdown, Text, Export (import is in Media, split / delete in Timeline)
    mediaPanel.ts  preview.ts  properties.ts  timeline.ts
    contextMenus.ts     What each right-click menu offers
    previewZoom.ts      Zoom and pan of the canvas view in the preview (wheel, buttons, Ctrl-drag)
    clipVisuals.ts      Draws the film strip / waveform on timeline clips (only what is near the screen)
    audioSection.ts     The Audio block inside Properties
    motionSection.ts    The Motion (keyframes) block inside Properties
    overlaySection.ts   The Text / Position / Animation blocks inside Properties
    canvasMenu.ts       The Canvas dropdown in the top bar (presets, width / height)
    canvasHandles.ts    Canvas size label and the drag handles on the preview
    collapsible.ts      Minimize / expand for every Properties block
    overlayLayer.ts     Draws text and pictures over the video, selection box and handles
  overlay/              Text and picture rules shared by the preview and the export
    animation.ts          Animation formulas (must match overlay_graph.rs)
    textRenderer.ts       Draws text into a picture (preview and export both use it)
    motion.ts             Where a keyframed object is at a moment (must match export/keyframes.rs)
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
    media.rs            File info for imported files (size, has sound)
    system.rs           Show a file in File Explorer
    visuals.rs          Film strip and sound waveform for the timeline (FFmpeg, has tests)
    export/             Export with FFmpeg
      request.rs          What the interface sends, plus validation
      graph.rs            Timeline -> FFmpeg filter graph (unit tests)
      ffmpeg.rs           Finds FFmpeg / FFprobe
      encoders.rs         CPU and GPU encoders: detects which work, builds their options
      keyframes.rs        Keyframe motion as FFmpeg expressions (must match overlay/motion.ts)
      overlay_graph.rs    Text/picture overlays and their animations (must match animation.ts)
      runner.rs           Runs FFmpeg, progress events, cancel
  tauri.conf.json       Window, security and bundle settings
  capabilities/         What the interface is allowed to do
```

## Notes for future work

- Tauri's native file-drop is on, so HTML5 drag and drop *inside* the page does not work on Windows.
  All in-app dragging uses pointer events instead (see `services/timelineDrag.ts`).
- App icon source is `assets/app-icon.png`: drawn to match the Flash Editor app icon (same rounded square, blue-violet
  colours and soft shadow) with a play triangle instead of the lightning bolt. The small logo in the top bar
  (`ui/icons.ts`) is a flat version of it. Regenerate all sizes with `npx tauri icon assets/app-icon.png`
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
- Each clip becomes its own FFmpeg input (`-ss/-t/-i`), so very large timelines make a very long command line.
- Later tools (audio cleanup, background removal, enhancement, fps control, animations) will build on the same FFmpeg setup.
