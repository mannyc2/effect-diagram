/**
 * Motion: an edit played, the same change with less motion, one diagram becoming another, a model drawn as it
 * streams in, a score played by a scroll or written as a video's frames, and a story scripted, audited and filmed.
 * Every example's code runs in test/code; the reel is a file under `motion/` and its entry point is
 * `examples/code/guide-motion.ts` (where entry points may provide layers); test/guidePrograms.test.ts runs both, the
 * reel's length, frames and audit worked by hand there.
 * test/guideGoal4.test.ts runs where a script places a clip, an audit in a vertical frame and the contrast guard.
 */
import type * as Page from "../src/Page.ts"
import { file, type Guide, note, page, section, shows, text } from "./guide.ts"

export const files = { reel: "guides/motion/reel.ts", main: "examples/code/guide-motion.ts" } as const

/** The page's later sections: a story scripted, audited and filmed, with the reel's code and its entry point. */
const reelSections = (read: (file: string) => string): ReadonlyArray<Page.Block> => [
  section("reel", "A story, scripted and filmed"),
  text(
    "reel-what",
    "Three modules make a video from a diagram that changes. `Story` holds one diagram at several moments. " +
      "`Motion.gen` scripts a timeline over their drawings. `Frames.stream` draws the timeline's frames, and " +
      "`Video.encode` hands them to an encoder."
  ),
  file("reel-code", files.reel, read),
  text(
    "reel-story",
    "**The story.** `Story.make(type, base)` starts one, and each `Story.step(id, change)` is a change to the " +
      "step before it: a function of that step's model, or a JSON Patch. `Story.scenario(id, change)` is a " +
      "variant of the base instead, and `Story.layer(id, model)` a fresh model that inherits nothing. " +
      "`Story.drawAll(story)` draws every entry in order and gives an array of drawings, each with its " +
      "`model`, its `scene` and its `prepared` visual; `Story.compile(story)` plays them all on one timeline " +
      "with no script at all. A function given to `step` says the model type it returns " +
      "(`(m: Flowchart): Flowchart =>`), so the object it builds is checked as a model."
  ),
  text(
    "reel-script",
    "**The script.** Inside `Motion.gen`, each `yield*` places a clip after the one before, as it runs an " +
      "Effect inside `Effect.gen` (a clip is iterable; a plain `yield` places it the same):\n\n" +
      "- `Motion.show(drawing)` shows a scene or a prepared visual. The first `show` has nothing to leave, so " +
      "it takes no time.\n" +
      "- `Motion.morph(from, to, { duration })` shows `from` for 200 ms, then moves to `to`. Its options are " +
      "a transition's: `duration`, `curve` or `spring`, `stagger` (the delay between marks that come in), " +
      "and how marks blend: `space` (`\"oklab\"` unless given, or `\"oklch-shorter\"` and " +
      "`\"oklch-longer\"` for the hue's way round), `match` (how marks pair) and `contrast: { min, policy }` " +
      "([below](/guides/motion#reel-contrast)).\n" +
      "- `Motion.camera({ focus, zoom, duration })` frames a part, several, or a box; " +
      "`Motion.camera(\"reset\", { duration })` frames the whole scene again.\n" +
      "- `Motion.circumscribe`, `passingFlash`, `spotlight` and `emphasis` mark a part; `reveal` and `hide` " +
      "bring parts in and out; `Motion.hold(duration)` waits.\n" +
      "- `Motion.along(part, path, { duration })` moves a part along a path at even speed: the names of points it " +
      "goes through, or an outline, as `Scene.polyline(points)` gives. A request on its way to a server is one.\n" +
      "- The cursor `m` gives a clip a place of its own: `m.withPrev(clip, offset)` starts it with the clip " +
      "before, `offset` after that one's start (0 unless given); `m.overlap(offset, clip)` before that one " +
      "ends, `m.label(name)` names a time and `m.at(name, offset, clip)` starts a clip from it.\n" +
      "- \"The clip before\" is always the one yielded just before, wherever it was placed. After a camera " +
      "at 0, `m.withPrev(flash, \"100 millis\")` starts at 100, and `m.withPrev(ring, \"300 millis\")` " +
      "after it counts from the flash: 400. A plain `yield*` follows the end of the clip before it, not " +
      "the latest end on the timeline: after a 600 ms camera and `m.withPrev` of a 300 ms clip, the next " +
      "clip starts at 300, while the camera still moves. To go on when both have ended, yield them as " +
      "one, `m.all([camera, clip])`, which ends with its last.\n\n" +
      "A duration is Effect's: `\"600 millis\"`, `\"2 seconds\"`, or a number of milliseconds. A part is " +
      "named as the type names it, `Flowchart.part(\"nodes\", \"api\")`, and a target may be one part, an " +
      "array of them, a `Visual.ref`, or a mark's id."
  ),
  text(
    "reel-length",
    "So this reel's length is arithmetic. The first show takes 0 ms. The camera runs to 600, and the " +
      "circumscribe, placed with it 200 ms after its start, from 200 to 600. The morph follows the " +
      "circumscribe's end: it shows its start for 200 and moves for 900, to 1,700. The camera's reset " +
      "ends at 2,200 and the hold at 2,800 ms. At 30 frames a second that is 2,800 × 30 / 1,000 = 84 frame " +
      "steps, so 85 frames: a film ends on its last moment. `timeline.durationMs` and " +
      "`Frames.times(timeline, 30)` say the same, and `Motion.windows(timeline)` lists where each clip was " +
      "placed."
  ),
  text(
    "reel-audit",
    "**The audit.** `Motion.audit(timeline, { fps, minText })` reads the timeline as it will be filmed and " +
      "lists findings, each a problem with the times it shows between: `small-text` where the camera draws " +
      "a label under `minText` px, and `outside-safe-area` where it pushes one out of the frame's safe box. " +
      "Here the closing camera fits a drawing 394.6 px wide across 1,920 px, 4.87 times, so a 14 px label " +
      "shows at 68 px: the audit is empty with `minText` 14, and with 80 it reports all seven labels, the five " +
      "of the first step for the whole film and `queue` and its edge from the frame the morph brings them " +
      "in. `film` fails with the findings before it draws a frame."
  ),
  note(
    "reel-note",
    "Move the camera until a label is too small or leaves the safe box, and the audit names the label and " +
      "the milliseconds it shows between. No one needs to watch the video to find it."
  ),
  text(
    "reel-audit-kinds",
    "The two kinds come together. `audit` takes `fps`, `minText` and `safeArea`, and no option asks for one " +
      "kind: keep one with `Array.filter(found, (f) => f.problem.code === \"small-text\")`. It also lists a " +
      "step that names a preset, a target or a narrated word nothing has (`unknown-preset`, " +
      "`dangling-ref`).\n\n" +
      "The safe box is the viewport's frame less its margins: all of `Viewport.landscape()`, and of " +
      "`Viewport.vertical()`, 1,080 × 1,920, the 1,080 × 1,280 below its top 220 px and above its bottom " +
      "420. A label wholly outside the frame is not checked; one partly in it is. A camera that zooms in " +
      "on a subject crops what is around it on purpose, so while it is on the subject (`focus` at a zoom " +
      "over 1, till the next camera or till it is home) only the subject's labels are checked against the " +
      "safe box; every label is still checked for its size. This reel's first drawing in " +
      "`Viewport.vertical()`, under `Motion.camera({ focus: api, zoom: 1.65, duration: \"600 millis\" })`, " +
      "pushes the labels of `web` and `mail`, the nodes either side of `api`, out by the frame's sides, and " +
      "the audit leaves them out. Framed at home, or by a box, every label is checked. `safeArea` says what " +
      "is meant instead: a `Scene.Box` in the frame's px that replaces the safe box."
  ),
  text(
    "reel-film",
    "**The film.** `Frames.stream(timeline, { fps })` is a stream of frames, each `{ index, timeMs, width, " +
      "height, data }` in raw RGBA, four bytes a pixel, drawn by the `Png.Rasterizer` in context. " +
      "`Video.encode(options)` hands the stream to the `Video.Encoder` in context and answers with a report " +
      "(`out`, `frames`, `bytes`, `durationMs`). The library bundles no encoder binary, and ships " +
      "`Video.layerFfmpeg`, `Video.layerFfmpegAt`, and `Video.layerFfmpegFirst` to spawn `ffmpeg` through Effect's " +
      "`ChildProcessSpawner` with no platform imports in the library (the command line provides the spawner and " +
      "`ffmpeg` path for `effect-diagram render reel.ts --to mp4`, see [The command line](/guides/cli#render)). A " +
      "program can also swap in its own `Video.Encoder` layer:\n\n" +
      "`Layer.succeed(Video.Encoder, Video.Encoder.of({ encode: (frames, options) => ... }))`\n\n" +
      "An encoder runs the stream once, in order, and runs each frame's `release` once it has written it. " +
      "`film` names neither the encoder nor the rasterizer; its entry point provides both. `Layers.render` " +
      "is the measure, the fonts, the solver and the fastest rasterizer the host has. It asks the host for " +
      "`FileSystem` and `Path` (`BunServices.layer` from `@effect/platform-bun`, or Node's), through which " +
      "the rasterizer reads its files. The entry point, with an encoder that keeps what it is handed, as " +
      "a test's does:"
  ),
  file("reel-run", files.main, read),
  text(
    "reel-moment",
    "**A moment.** `timeline.at(time)` is the scene at any time, and it is plain, so a test looks at a " +
      "moment without filming it. `Scene.ofPart(scene, \"nodes/queue\")` is the marks that draw a part: " +
      "none at 500 ms here, the box and its label at 2,700. `Scene.find(scene, id)` is one mark. A mark's " +
      "`fill` is a token of `scene.palette`, which holds its `light` and `dark` colours; " +
      "`Color.ratio(a, b)` from `effect-diagram/Color` is the WCAG contrast of two colours, an `Option`, " +
      "and `Color.over(fg, bg, alpha)` is a colour at an opacity over another, for a mark that is fading. " +
      "At 5 frames a second the film is 2,800 × 5 / 1,000 = 14 steps, so 15 frames, each 1,920 × 1,080 × 4 " +
      "bytes of RGBA."
  ),
  text(
    "reel-contrast",
    "**What the contrast guard holds.** The morph's `contrast: { min: 4.5, policy: \"hold\" }` guards a " +
      "text that both drawings have, while its colour or the fill under it blends from one to the other: " +
      "it stays at `min`:1 or more against that fill, or at its own lower end where an end is already " +
      "under `min`. `\"hold\"` takes its colour toward black or white just far enough, and " +
      "`\"crossfade\"` draws it once in each colour and fades between them. The guard does not hold a " +
      "text that comes in or goes out. Such a text fades by its opacity, through every contrast below its " +
      "final one: at 1,250 ms, halfway through this morph's move, `queue`'s label is at opacity 0.5, so " +
      "its `#1a2028` over the white box shows as `#8d9094`, 3.2:1 where at rest it is 16.4:1, with the " +
      "guard or without it."
  ),
  text(
    "reel-story-file",
    "**With no script.** A story is data too. `Story.toSpec(story)` gives it as JSON (`Story.SpecSchema`: " +
      "its `type`, its `base` and its `entries`, each a `Step`, a `Scenario` or a `Layer`), and the " +
      "command line films that file as `Story.compile` plays it, every entry in order with a label at " +
      "each: `effect-diagram render story.json --to mp4` ([The command line](/guides/cli#render)). An " +
      "agent does the same with its `animate` verb, which takes the entries after a diagram and answers " +
      "with the timeline's length, its labels and the audit's findings."
  )
]

export const guide: Guide = {
  group: "Drawing",
  files,
  page: (read) =>
    page({
      id: "motion",
      title: "Motion",
      lede: "An edit plays as motion, one diagram becomes another, a model is drawn as it streams in, and a score " +
        "plays from the page's scroll or as the frames of a video.",
      blocks: [
        section("edit", "An edit plays"),
        text(
          "edit-what",
          "`Transition.between` takes two scenes of one width and pairs their marks by id, then by part, key and data " +
            "row. What stayed moves to its new place, what came fades in and what went fades out. The transition is " +
            "plain data: `at(t)` gives the scene at any time, so a test can stop it halfway and look. Here RFC 9111 " +
            "drops the check that RFC 7234 made of the request's own no-cache."
        ),
        shows("edit-plays", "motion-edit-plays"),
        section("reduced", "Less motion"),
        text(
          "reduced-what",
          "`Motion.reduced` keeps where everything ends and how long it takes, but nothing travels: movement and " +
            "large scaling become cross-fades, 150 ms by default, and changes of opacity and colour stay. A board " +
            "plays this form when the reader's system asks for reduced motion, and a page may force it either way."
        ),
        shows("less-motion", "motion-reduced"),
        section("morph", "One diagram becomes another"),
        text(
          "morph-lanes",
          "A flowchart and a swimlane read the same lines, so they name their parts alike: a step is `nodes/<id>` " +
            "and an arrow `edges/<from>-><to>` in both. `Transition.between` pairs them by part: every step moves to " +
            "its lane, every arrow bends to its new route, and only the lanes come in."
        ),
        shows("to-swimlane", "morph-flowchart-to-swimlane"),
        text(
          "morph-ceremonies",
          "A sequence's parties are `participants/<id>`, and its messages `steps/<from>-><to>`. As one WebAuthn " +
            "ceremony becomes the other, the parties hold their places, each message pairs with the one between the " +
            "same two parties and its words cross-fade, and the notes only one ceremony has fade out or in."
        ),
        shows("ceremonies", "morph-sequence-ceremonies"),
        text(
          "morph-charts",
          "Charts pair by key. A bar and a slice that carry the same key, here a folder's name, pair across types, " +
            "so every bar becomes its own slice. The donut is the pie with a ring, so its slices pair by part."
        ),
        shows("bars-pie-donut", "morph-bars-pie-donut"),
        section("streaming", "A model drawn as it streams in"),
        text(
          "streaming-what",
          "`Diagram.prefixes` reads a JSON answer as it arrives and draws each part once it is complete. Each new " +
            "drawing joins a timeline as a `Show` whose transition starts from the scene before it, so a part already " +
            "drawn glides to its new place when the layout makes room, instead of jumping. A live answer appends each " +
            "drawing to a `Motion.player` as a `Motion.show` clip as it lands; this one replays a recording, so no " +
            "model is called."
        ),
        shows("streaming-model", "motion-streaming-model"),
        section("score", "A score"),
        text(
          "score-what",
          "A score is a `Motion.timeline` over one drawing: step by step, the camera frames what matters and a part " +
            "grows in. A timeline takes only a time, so anything that gives times plays it. Here `Motion.play` takes " +
            "the share of the page scrolled, times the score's length, and RFC 9293's states play as the page " +
            "scrolls."
        ),
        shows("scroll-score", "motion-scroll-score"),
        text(
          "score-video",
          "`Motion.frames` gives every frame of a score at a frame rate, as fast as each is pulled, and each frame " +
            "is a scene that a PNG writer or a video's encoder takes. Here a git graph's commits and branches come " +
            "in turn on a 1920×1080 canvas and a 1080×1920 one, at 30 frames a second."
        ),
        shows("video", "motion-video-frames"),
        ...reelSections(read)
      ]
    })
}
