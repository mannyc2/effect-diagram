/**
 * Golden program 2 (spec 08 §2): a scripted, animated diagram filmed to a reel, under `Layers.render` on Node with a
 * fake `Video.Encoder` that keeps what it is handed. The program is the spec's text, adapted where the text slips
 * against the real API (FINISH "Spec 08 text fixes"): `Motion.gen` takes `yield` (a Clip is not iterable),
 * `Story.drawAll`'s array is read with its ends checked, the step's change says it returns the model (else its
 * spread widens `M`), and `runReel` provides its two layers merged in one `Effect.provide` (the lint's
 * multiple-effect-provide). The host gives `Layers.render` its `FileSystem` and `Path`.
 *
 * Every expected number is worked by hand from the program and motion's placing rules, never read from a run first.
 */
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import { describe, expect, it } from "@effect/vitest"
import * as Frames from "effect-diagram/Frames"
import * as Layers from "effect-diagram/Layers"
import * as Look from "effect-diagram/Look"
import * as Motion from "effect-diagram/Motion"
import type * as Scene from "effect-diagram/Scene"
import * as Story from "effect-diagram/Story"
import * as Flowchart from "effect-diagram/types/flowchart"
import * as Video from "effect-diagram/Video"
import * as Viewport from "effect-diagram/Viewport"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Record from "effect/Record"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import { isRect, isText } from "../tags.ts"

// ── The program, as spec 08 writes it ─────────────────────────────────────────

const baseModel: Flowchart.Flowchart = {
  layout: { direction: "LR" },
  nodes: [
    { id: "client", label: "Client" },
    { id: "api", label: "API" },
    { id: "db", label: "Postgres" }
  ],
  edges: [
    { id: "e1", from: "client", to: "api", label: "HTTPS" },
    { id: "e2", from: "api", to: "db", label: "Query" }
  ]
}

// D2-style Story: `step` inherits the previous step cleanly
const scalingStory = Story.make(Flowchart.Flowchart, baseModel).pipe(
  Story.step("add-cache", (m: Flowchart.Flowchart): Flowchart.Flowchart => ({
    ...m,
    nodes: [...m.nodes, { id: "cache", label: "Redis" }],
    edges: [...m.edges, { id: "e3", from: "api", to: "cache", label: "Hit" }]
  }))
)

/** The spec's timeline, apart so the tests can read it as the program does. */
const reelTimeline = Effect.gen(function*() {
  const [before, after] = yield* Story.drawAll(scalingStory)
  if (before === undefined || after === undefined) return yield* Effect.die("the story drew fewer than two steps")
  const apiRef = Flowchart.Flowchart.part("nodes", "api")
  const hotEdge = Flowchart.Flowchart.part("edges", "e2")

  return Motion.gen(function*(m) {
    yield Motion.show(before.prepared, { duration: "700 millis" })
    yield m.label("bottleneck")
    yield Motion.camera({ focus: apiRef, zoom: 1.65, mode: "van-wijk-nuij", duration: "600 millis" })
    yield m.withPrev(Motion.passingFlash(hotEdge, { duration: "600 millis" }))
    yield m.at("bottleneck", "300 millis", Motion.circumscribe(apiRef, { duration: "500 millis" }))
    yield Motion.morph(before.prepared, after.prepared, {
      duration: "900 millis",
      space: "oklab",
      contrast: { min: 4.5, policy: "hold" }
    })
    yield Motion.camera("reset", { duration: "500 millis" })
    yield Motion.hold("600 millis")
  }).pipe(
    Motion.inViewport(Viewport.vertical({ width: 1080, height: 1920 }))
  )
})

const renderReel = Effect.gen(function*() {
  const timeline = yield* reelTimeline

  const findings = Motion.audit(timeline, { fps: 30, minText: 14 })
  if (findings.length > 0) return yield* Effect.fail(findings)

  // Single-pass stream + ping-pong Transferable pool -> swappable Video.Encoder service
  return yield* Frames.stream(timeline, { fps: 30, reuse: "exact" }).pipe(
    Video.encode({ format: "mp4", fps: 30, width: 1080, height: 1920, out: "scaling.mp4" })
  )
})

export const runReel = (videoLayer: Video.EncoderLayer) =>
  renderReel.pipe(Effect.provide(Layer.merge(Layers.render, videoLayer)))

// ── The host's side: its platform, and an encoder that keeps what it is handed ─

const platform = Layer.merge(BunFileSystem.layer, Path.layer)

interface Kept {
  readonly index: number
  readonly timeMs: number
  readonly width: number
  readonly height: number
  readonly bytes: number
  /** A copy of the frame's pixels, for the frames the tests look at. */
  readonly data: Uint8Array | undefined
}

/** A fake encoder: it keeps every frame's place and size, a copy of the frames at `look`, and gives each back. */
const keeping = (kept: Array<Kept>, look: ReadonlyArray<number>): Video.EncoderLayer =>
  Layer.succeed(
    Video.Encoder,
    Video.Encoder.of({
      encode: (frames, options) =>
        Stream.runForEach(frames, (f) => {
          kept.push({
            index: f.index,
            timeMs: f.timeMs,
            width: f.width,
            height: f.height,
            bytes: f.data.length,
            data: look.includes(f.index) ? f.data.slice() : undefined
          })
          return f.release
        }).pipe(Effect.map(() => ({
          out: options.out,
          frames: kept.length,
          bytes: Array.reduce(kept, 0, (n, k) => n + k.bytes),
          durationMs: Video.durationOf(kept.length, options.fps)
        })))
    })
  )

// ── The reel worked by hand ───────────────────────────────────────────────────
//
// Motion places the clips by its own rules (packages/motion clip.ts `windowOf` and `resolve`):
// - the first `show` has no scene before it to leave, so it lasts no time, whatever its `duration`: [0, 0];
// - "bottleneck" is where that show ends: 0;
// - the camera follows the show: [0, 600]; the flash goes with it (`withPrev`): [0, 600];
// - the circumscribe is 300 after the label: [300, 800];
// - `Motion.morph(from, to)` is `from` shown for the default 200 ms, then `to` by the 900 ms transition, after the
//   previous clip's end (the circumscribe's, 800): [800, 1000], then [1000, 1900];
// - the reset camera follows it: [1900, 2400]; the hold: [2400, 3000].
// The reel is 3000 ms. At 30 fps a frame shows every 1000/30 ms from 0, and the end-frame rule (`Units.frameCount`)
// films the end itself: frames 0 to 3000 × 30 / 1000 = 90, 91 frames, the last at 3000 ms exactly. Encoded at 30 fps,
// 91 frames run 91 × 1000 / 30 ms.

const DURATION_MS = 3000
const FRAMES = 91
const WIDTH = 1080
const HEIGHT = 1920
/** Straight-alpha RGBA, four bytes a pixel. */
const FRAME_BYTES = WIDTH * HEIGHT * 4
/** `cache` is added by the morph's `to`, shown from 1000 ms: absent at 500 ms, drawn in the closing hold. */
const ABSENT_AT = 500
const DRAWN_AT = 2900
const frameAt = (ms: number): number => Math.round((ms * 30) / 1000)

// ── Contrast, worked out by the test (WCAG 2.x) ───────────────────────────────

type Rgb = readonly [number, number, number]

const rgbOf = (hex: string): Rgb => {
  const n = Number.parseInt(String.slice(1)(hex), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
const channel = (c: number): number => {
  const s = c / 255
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
}
const luminance = ([r, g, b]: Rgb): number => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
const contrastOf = (a: Rgb, b: Rgb): number => {
  const la = luminance(a)
  const lb = luminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}
/** `top` at `alpha` over `under`, as a rasterizer composites in sRGB. */
const over = (top: Rgb, alpha: number, under: Rgb): Rgb => [
  top[0] * alpha + under[0] * (1 - alpha),
  top[1] * alpha + under[1] * (1 - alpha),
  top[2] * alpha + under[2] * (1 - alpha)
]

const palette = new Map<string, unknown>(Record.toEntries(Look.standard.light))
const colorOf = (c: string): Rgb => {
  const token = palette.get(c)
  return rgbOf(typeof token === "string" ? token : c)
}

/** How much of a mark shows: its paint's opacity times every group's it sits in. */
const alphaOf = (scene: Scene.Scene, m: Scene.Mark): number => {
  let alpha = m.paint?.opacity ?? 1
  let group = m.group
  while (group !== undefined) {
    const id = group
    const g = Array.findFirst(scene.groups ?? [], (x) => x.id === id)
    if (Option.isNone(g)) break
    alpha *= g.value.opacity ?? 1
    group = g.value.parent
  }
  return alpha
}

const isBoxUnder = (m: Scene.Mark, x: number, y: number): m is Scene.Rect =>
  isRect(m) && m.paint?.fill !== undefined && m.paint.fill !== "none" && x >= m.x && x <= m.x + m.width &&
  y >= m.y && y <= m.y + m.height

/**
 * Each text's contrast against what is drawn under its anchor: the canvas, then every filled box under it before it
 * in drawing order at that box's opacity, then the text at its own; or, for a text `steady` names (one that fades in
 * or out), whole, at its steady state (spec 03 §5).
 */
const contrasts = (
  scene: Scene.Scene,
  steady: (id: string) => boolean = () => false
): ReadonlyArray<{ readonly id: string; readonly ratio: number }> =>
  Array.flatMap(scene.marks, (m, i) => {
    if (!isText(m) || m.paint?.fill === undefined) return []
    const under = Array.reduce(
      Array.filter(scene.marks.slice(0, i), (b) => isBoxUnder(b, m.x, m.y)),
      colorOf("canvas"),
      (acc, b) => over(colorOf(b.paint?.fill ?? "canvas"), alphaOf(scene, b), acc)
    )
    const ink = over(colorOf(m.paint.fill), steady(m.id) ? 1 : alphaOf(scene, m), under)
    return [{ id: m.id, ratio: contrastOf(ink, under) }]
  })

/** The darkest red in a frame within a text's box on the screen: its ink, or the white it sits on. */
const darkestIn = (frame: Uint8Array, scene: Scene.Scene, t: Scene.Text): number => {
  const [k, , , , tx, ty] = scene.camera ?? [1, 0, 0, 1, 0, 0]
  const width = t.widths?.[0] ?? 0
  const left = t.anchor === "middle" ? t.x - width / 2 : t.anchor === "end" ? t.x - width : t.x
  const size = t.font?.size ?? 14
  let darkest = 255
  for (let y = Math.floor(ty + k * (t.y - size)); y <= Math.ceil(ty + k * (t.y + size)); y++) {
    for (let x = Math.floor(tx + k * left); x <= Math.ceil(tx + k * (left + width)); x++) {
      darkest = Math.min(darkest, frame[(y * WIDTH + x) * 4] ?? 255)
    }
  }
  return darkest
}

// ── The tests ─────────────────────────────────────────────────────────────────

const run = <A, E>(self: Effect.Effect<A, E, Layer.Success<typeof Layers.render>>) =>
  self.pipe(Effect.provide(Layer.provide(Layers.render, platform)))

describe("golden program 2", () => {
  it.effect("is 3000 ms long, 91 frames at 30 fps, the end itself the last", () =>
    run(Effect.gen(function*() {
      const timeline = yield* reelTimeline
      expect(timeline.durationMs).toBe(DURATION_MS)
      const times = Frames.times(timeline, 30)
      expect(times).toHaveLength(FRAMES)
      expect(times[0]).toBe(0)
      expect(times[FRAMES - 2]).toBe((89 * 1000) / 30)
      expect(times[FRAMES - 1]).toBe(DURATION_MS)
    })))

  it.effect("films each frame through the encoder at 1080 × 1920 RGBA, `cache` absent at 0.5 s, drawn in the hold", () =>
    run(Effect.gen(function*() {
      const timeline = yield* reelTimeline
      const kept: Array<Kept> = []
      const report = yield* Frames.stream(timeline, { fps: 30, reuse: "exact" }).pipe(
        Video.encode({ format: "mp4", fps: 30, width: WIDTH, height: HEIGHT, out: "scaling.mp4" }),
        Effect.provide(keeping(kept, [frameAt(DRAWN_AT)]))
      )
      expect(report.frames).toBe(FRAMES)
      expect(Array.map(kept, (k) => k.index)).toEqual(Array.range(0, FRAMES - 1))
      for (const k of kept) expect([k.width, k.height, k.bytes]).toEqual([WIDTH, HEIGHT, FRAME_BYTES])

      // Absent: the scene filmed at 0.5 s holds no mark of `cache`.
      const early = timeline.sample(kept[frameAt(ABSENT_AT)]?.timeMs ?? Number.NaN)
      expect(Array.filter(early.marks, (m) => String.startsWith("nodes/cache")(m.id))).toEqual([])
      // Drawn: in the frame at 2.9 s, the box of `cache`'s label on the screen holds the label's dark ink.
      const late = kept[frameAt(DRAWN_AT)]
      const scene = timeline.sample(late?.timeMs ?? Number.NaN)
      const label = Array.findFirst(scene.marks, (m) => m.id === "nodes/cache#label")
      if (Option.isNone(label) || !isText(label.value) || late?.data === undefined) {
        return yield* Effect.die("no label of cache in the hold")
      }
      // The text colour is #1a2028 (red 26): its glyphs' cores come near it; a box with no ink stays near white.
      expect(darkestIn(late.data, scene, label.value)).toBeLessThan(80)
    })))

  // The morph's transition runs [1000, 1900]: every frame in it. The texts on both its ends keep their ink and their
  // backdrop: #1a2028 on #ffffff, 16.4:1. #1a2028 is (26, 32, 40): linear 0.01033, 0.01444, 0.02122, so
  // L = 0.2126 × 0.01033 + 0.7152 × 0.01444 + 0.0722 × 0.02122 = 0.01406, and white is 1: 1.05 / 0.06406.
  // A text the morph brings in fades in (spec 03 §5): it is read whole, at its steady state (`steady`).
  const below = (timeline: Motion.Timeline, keep: (id: string) => boolean, steady: (id: string) => boolean) => {
    const out: Array<{ readonly at: number; readonly id: string; readonly ratio: number }> = []
    for (let i = frameAt(1000); i <= frameAt(1900); i++) {
      const at = (i * 1000) / 30
      for (const c of contrasts(timeline.sample(at), steady)) if (keep(c.id) && c.ratio < 4.5) out.push({ at, ...c })
    }
    return out
  }
  /** The texts only the morph's `to` draws: they enter by it. */
  const entering = (id: string): boolean => id === "nodes/cache#label" || id === "edges/e3#label"
  const none = () => false

  it.effect("keeps the texts on both ends of the morph at 4.5:1 or more through it", () =>
    run(Effect.gen(function*() {
      const timeline = yield* reelTimeline
      // Read as drawn, at their opacity: no text on both ends is read at its steady state.
      expect(below(timeline, (id) => !entering(id), none)).toEqual([])
      const ends = contrasts(timeline.sample(1000))
      expect(Option.getOrUndefined(Array.findFirst(ends, (c) => c.id === "nodes/api#label"))?.ratio).toBeCloseTo(
        1.05 / 0.06406,
        1
      )
    })))

  it.effect("keeps the texts the morph brings in at 4.5:1 or more whole as they fade in, and as drawn once in", () =>
    run(Effect.gen(function*() {
      const timeline = yield* reelTimeline
      expect(below(timeline, entering, entering)).toEqual([])
      // Landed, at the morph's end (1900 ms), both are drawn whole: #1a2028 on white, 16.4:1, as drawn.
      const landed = Array.filter(contrasts(timeline.sample(1900)), (c) => entering(c.id))
      expect(Array.map(landed, (c) => c.id)).toEqual(["nodes/cache#label", "edges/e3#label"])
      for (const c of landed) expect(c.ratio).toBeCloseTo(1.05 / 0.06406, 1)
    })))

  // Its check is not off for a fading text: `cache`'s label in light grey, #c8c8c8 (200, linear 0.5776), reads
  // 1.05 / 0.6276 = 1.67:1 whole on white, in every frame it fades in through, and once landed as drawn.
  it.effect("still finds a text the morph brings in that is under 4.5:1 whole: light grey on white", () =>
    run(Effect.gen(function*() {
      const [before, after] = yield* Story.drawAll(scalingStory)
      if (before === undefined || after === undefined) return yield* Effect.die("the story drew fewer than two steps")
      const grey: Scene.Scene = {
        ...after.prepared.scene,
        marks: Array.map(
          after.prepared.scene.marks,
          (m) => m.id === "nodes/cache#label" ? { ...m, paint: { ...m.paint, fill: "#c8c8c8" } } : m
        )
      }
      // `before` shown from 0 to 1000 ms, then `grey` by the 900 ms morph: the same window as the reel's.
      const timeline = Motion.gen(function*() {
        yield Motion.show(before.prepared, { duration: "700 millis" })
        yield Motion.hold("1000 millis")
        yield Motion.show(grey, {
          transition: { duration: "900 millis", space: "oklab", contrast: { min: 4.5, policy: "hold" } }
        })
      }).pipe(Motion.inViewport(Viewport.vertical({ width: 1080, height: 1920 })))
      expect(timeline.durationMs).toBe(1900)
      const found = below(timeline, entering, entering)
      // Every frame after the first (which is `before` itself, the label not yet in): 1033 to 1900 ms, 27 frames.
      expect(Array.dedupe(Array.map(found, (f) => f.id))).toEqual(["nodes/cache#label"])
      expect(found).toHaveLength(27)
      for (const f of found) expect(f.ratio).toBeCloseTo(1.05 / 0.6276, 2)
      const landed = Array.filter(contrasts(timeline.sample(1900)), (c) => c.id === "nodes/cache#label")
      expect(Array.map(landed, (c) => c.ratio.toFixed(2))).toEqual(["1.67"])
    })))

  it.effect("reports no text under 14 px, and every label under 40 px in the closing hold", () =>
    run(Effect.gen(function*() {
      const timeline = yield* reelTimeline
      // In the closing hold the camera frames the whole 431.488 px wide drawing across 1080 px: × 2.503. A 14 px
      // label shows at about 35 px: over 14, under 40. The seven labels: four nodes' and three lines'.
      const small = (minText: number) =>
        Array.filter(Motion.audit(timeline, { fps: 30, minText }), (f) => f.problem.code === "small-text")
      expect(small(14)).toEqual([])
      const at40 = Array.filter(small(40), (f) => f.start <= 2400 && f.end >= 3000)
      expect(Array.sort(Array.map(at40, (f) => f.problem.at ?? ""), String.Order)).toEqual([
        "/edges/e1",
        "/edges/e2",
        "/edges/e3",
        "/nodes/api",
        "/nodes/cache",
        "/nodes/client",
        "/nodes/db"
      ])
    })))

  // The 1.65× zoom on `api` in a portrait frame crops the neighbours' labels at the frame's edge on purpose: while the
  // camera zooms in on a subject, the audit leaves text off it out of the safe-area check (spec 03 §5).
  it.effect("audits clean at a 14 px floor", () =>
    run(Effect.gen(function*() {
      expect(Motion.audit(yield* reelTimeline, { fps: 30, minText: 14 })).toEqual([])
    })))

  it.effect("runs end to end: audited, filmed and encoded", () =>
    Effect.gen(function*() {
      const kept: Array<Kept> = []
      const report = yield* Effect.provide(runReel(keeping(kept, [])), platform)
      expect([report.frames, report.out, report.durationMs]).toEqual([FRAMES, "scaling.mp4", (FRAMES * 1000) / 30])
    }))
})
