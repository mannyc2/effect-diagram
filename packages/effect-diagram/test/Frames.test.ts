/**
 * Frames: a timeline drawn frame by frame through one session, what every frame needs set up once, a frame that
 * repeats the one before not drawn again, and layers (top-level groups with effects or pictures) drawn once and pasted.
 */
import { describe, expect, it, layer } from "@effect/vitest"
import * as Frames from "effect-diagram/Frames"
import * as Geometry from "effect-diagram/Geometry"
import * as Png from "effect-diagram/Png"
import * as Scene from "effect-diagram/Scene"
import * as Svg from "effect-diagram/Svg"
import * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as Layers from "../../render/src/internal/render/layers.ts"
import { isPng, rasterizer, sizeOf } from "./host.ts"
import { isImage, isRect } from "./tags.ts"

const SHADOW: Scene.EffectDef = { _tag: "Shadow", dx: 0, dy: 4, blur: 6, color: "#000", opacity: 0.5 }
const PASTES = "effect-diagram:pastes"

interface Card {
  /** How far the camera has moved left, in px. */
  readonly pan?: number
  /** The card group's own settings, over a shadow on the group. */
  readonly card?: Partial<Scene.Group>
  /** The shadow on the paper instead of the group: the group then leaves its map and fade to the paste. */
  readonly loose?: boolean
  /** A mark in no group drawn between the card's two. */
  readonly split?: boolean
  /** The photo's blend. */
  readonly blend?: Scene.BlendMode
}

/** A 200 by 120 canvas: a backdrop, and a card (paper and a photo) that casts a shadow. */
const card = (o: Card = {}): Scene.Scene => {
  const paper: Scene.Mark = {
    _tag: "Rect",
    id: "paper",
    role: "node",
    group: "card",
    x: 40,
    y: 30,
    width: 80,
    height: 60,
    radius: 6,
    paint: { fill: "#fff", stroke: "#333", strokeWidth: 2, ...(o.loose === true && { effect: "shadow" }) }
  }
  const photo: Scene.Mark = {
    _tag: "Rect",
    id: "photo",
    role: "node",
    group: "card",
    x: 48,
    y: 38,
    width: 64,
    height: 36,
    paint: { fill: "#4a7", ...(o.blend !== undefined && { blend: o.blend }) }
  }
  const back: Scene.Mark = {
    _tag: "Rect",
    id: "back",
    role: "node",
    x: -400,
    y: 0,
    width: 1000,
    height: 120,
    paint: { fill: "#f4f1ea" }
  }
  return {
    ...Scene.empty(200, 120),
    type: "test",
    title: "t",
    marks: o.split === true ? [paper, back, photo] : [back, paper, photo],
    groups: [{ id: "card", ...(o.loose !== true && { effect: "shadow" }), ...o.card }],
    defs: { effects: { shadow: SHADOW } },
    ...(o.pan !== undefined && { camera: [1, 0, 0, 1, -o.pan, 0] })
  }
}

const write = (s: Scene.Scene) =>
  Svg.write(s, { colorMode: "literal", font: "none", background: "transparent", idPrefix: "f-" })

/** Each frame's plan, as `Frames` plans them: each read in order, then planned with the frames beside it. */
const planned = (frames: ReadonlyArray<Scene.Scene>, reuse: Layers.Reuse = "moving") => {
  const p = Layers.planner({ scale: 1, reuse, key: write })
  const read = Array.map(frames, (s) => p.read(s))
  return Array.map(frames, (s, i) => p.plan(s, read[i] ?? [], read[i - 1], read[i + 1]))
}

const pastesIn = (s: Scene.Scene) => Array.filter(s.marks, (m) => m.group === PASTES)
const hrefOf = (m: Scene.Mark | undefined) => (isImage(m) ? m.href : undefined)

/** A layer of one content drawn through `map`, as `wayOf` reads it, and a sprite of that content drawn at `map`. */
const layerAt = (map: Scene.Matrix): Layers.Layer => ({
  id: "card",
  content: Scene.empty(10, 10),
  key: "card",
  map,
  box: { x: 0, y: 0, width: 10, height: 10 },
  opacity: 1,
  blend: undefined,
  first: 0,
  count: 1
})
const spriteAt = (map: Scene.Matrix) => ({
  address: "sprite",
  key: "card",
  map,
  rect: { x: 0, y: 0, width: 10, height: 10 },
  last: 0
})
const moved = (x: number, y = 0): Scene.Matrix => [1, 0, 0, 1, x, y]
const scaled = (by: number): Scene.Matrix => [by, 0, 0, by, 0, 0]
/** A square leaned over by half its height: it is stretched to 1.28 times its size one way, and pressed to 0.78 the other. */
const leaned = (by: number): Scene.Matrix => [by, 0, by / 2, by, 0, 0]

describe("Frames' layers: the way each is pasted", () => {
  type Case = [
    what: string,
    way: string,
    at: Scene.Matrix,
    sprites: ReadonlyArray<Scene.Matrix>,
    before: Scene.Matrix | undefined,
    after: Scene.Matrix | undefined,
    reuse?: Layers.Reuse
  ]
  const CASES: ReadonlyArray<Case> = [
    ["alone, it is not drawn for one frame", "frame", moved(0), [], undefined, undefined],
    ["it rests with the frame before", "drawn", moved(0), [], moved(0), undefined],
    ["it rests with the frame after", "drawn", moved(0), [], undefined, moved(0)],
    ["it moves on in the next frame", "drawn", moved(0), [], undefined, scaled(0.9)],
    ["it was elsewhere, and is gone next", "frame", moved(0), [], scaled(0.9), undefined],
    ["exact, it moves on by whole pixels", "drawn", moved(0), [], undefined, moved(3), "exact"],
    ["exact, it moves on by half a pixel", "frame", moved(0), [], undefined, moved(0.5), "exact"],
    ["a sprite some whole pixels off", "moved 7,-2", moved(7, -2), [moved(0)], undefined, undefined],
    ["the same, where it rests, and exact", "moved 7,0", moved(7), [moved(0)], moved(7), moved(7), "exact"],
    ["a sprite half a pixel off", "mapped 1", moved(0.5), [moved(0)], undefined, undefined],
    ["the same, where it rests", "drawn", moved(0.5), [moved(0)], moved(0.5), undefined],
    ["the same, exact", "frame", moved(0.5), [moved(0)], undefined, undefined, "exact"],
    ["one scaled up by a hair", "mapped 1.05", scaled(1.05), [scaled(1)], undefined, undefined],
    ["one scaled up by more", "frame", scaled(1.06), [scaled(1)], undefined, undefined],
    ["one scaled down to 60%", "mapped 0.6", scaled(0.6), [scaled(1)], undefined, undefined],
    ["one scaled down by more", "drawn", scaled(0.59), [scaled(1)], undefined, scaled(0.5)],
    [
      "the nearest in scale of three",
      "mapped 0.9",
      scaled(0.72),
      [scaled(1), scaled(0.8), scaled(0.6)],
      undefined,
      undefined
    ],
    ["leaned, 62% where it is pressed", "mapped 0.8", leaned(0.8), [scaled(1)], undefined, undefined],
    ["leaned, 59% where it is pressed", "frame", leaned(0.75), [scaled(1)], undefined, undefined],
    ["a sprite pressed flat has no way back", "frame", moved(0), [[1, 0, 0, 0, 0, 0]], undefined, undefined]
  ]
  it.each(CASES)("%s: %s", (_, expected, at, sprites, before, after, reuse = "moving") => {
    const way = Layers.wayOf(
      layerAt(at),
      Array.map(sprites, spriteAt),
      before && layerAt(before),
      after && layerAt(after),
      reuse
    )
    const said = way === undefined
      ? "frame"
      : way.way === "drawn"
      ? "drawn"
      : way.way === "moved"
      ? `moved ${way.by.x},${way.by.y}`
      : `mapped ${Number.round(way.by[0], 3)}`
    expect(said).toBe(expected)
  })

  it("draws a layer in each frame that would take more than four 4K frames' pixels as a sprite", () => {
    /** The card at rest over two frames, its 90 by 70 or so units drawn at `scale` device pixels each. */
    const drawn = (scale: number) => {
      const p = Layers.planner({ scale, reuse: "moving", key: write })
      const now = p.read(card())
      return p.plan(card(), now, undefined, now)
    }
    expect(drawn(1).fresh).toHaveLength(1)
    const { fresh, scene } = drawn(100)
    expect(fresh).toEqual([])
    expect(scene.marks).toEqual(card().marks)
  })

  it("leaves a scene as it is where its camera is on whole pixels, and moves it there otherwise", () => {
    const at = (x: number): Scene.Scene => ({ ...card(), camera: [1, 0, 0, 1, x, 0] })
    const whole = at(-3.5)
    // Half a unit is a whole pixel at two pixels a unit, and none at one.
    expect(Layers.snapped(whole, 2)).toBe(whole)
    expect(Layers.snapped(whole, 1).camera).toEqual([1, 0, 0, 1, -3, 0])
  })
})

describe("Frames' layers", () => {
  it("reads a top-level group drawn in one run that holds effects or pictures as a layer", () => {
    const p = Layers.planner({ scale: 1, reuse: "moving", key: write })
    const [one, ...more] = p.read(card())
    expect(more).toEqual([])
    expect([one?.id, one?.first, one?.count, one?.opacity]).toEqual(["card", 1, 2, 1])
    // Neither effects nor pictures: nothing that costs to draw again.
    expect(p.read({ ...card(), groups: [{ id: "card" }] })).toEqual([])
    // A picture pays for itself, where it covers most of the group.
    const pictured = card({ loose: true })
    const marks = Array.map(pictured.marks, (m): Scene.Mark =>
      m.id === "photo" && isRect(m)
        ? { ...m, _tag: "Image", x: 40, y: 30, width: 80, height: 60, href: "https://example.invalid/p.png" }
        : { ...m, paint: { ...m.paint, effect: undefined } })
    expect(Array.map(p.read({ ...pictured, marks }), (l) => l.id)).toEqual(["card"])
  })

  it("forgets a layer no frame has read for a while, so a stream whose group ids come and go keeps none (L5)", () => {
    let measured = 0
    // A layer's key is its content, written once each time it is measured.
    const key = (s: Scene.Scene) => {
      measured++
      return write(s)
    }
    const p = Layers.planner({ scale: 1, reuse: "moving", key })
    /** One frame, as `Frames` takes it: read, then planned. */
    const frame = (s: Scene.Scene) => p.plan(s, p.read(s), undefined, undefined)
    const shown = card()
    frame(shown)
    frame(shown)
    expect(measured).toBe(1)
    for (let i = 0; i < 8; i++) frame({ ...shown, groups: [] })
    frame(shown)
    // Gone for longer than a sprite is kept: its measure went with it, so it is measured afresh.
    expect(measured).toBe(2)
  })

  it("leaves out a group drawn in two runs, and one whose blends fall outside its effects", () => {
    const p = Layers.planner({ scale: 1, reuse: "moving", key: write })
    expect(p.read(card({ split: true }))).toEqual([])
    // The group's shadow takes what it holds first: a blend inside it mixes there.
    expect(p.read(card({ blend: "multiply" }))).toHaveLength(1)
    // Without it, the photo mixes with the backdrop, which a sprite doesn't hold.
    expect(p.read(card({ loose: true, blend: "multiply" }))).toEqual([])
  })

  it("leaves out a group with a blend in a group inside it, unless one of the two has effects", () => {
    const p = Layers.planner({ scale: 1, reuse: "moving", key: write })
    const shown = card({ loose: true, blend: "multiply" })
    const nested = (effect: string | undefined): Scene.Scene => ({
      ...shown,
      marks: Array.map(shown.marks, (m) => (m.id === "photo" ? { ...m, group: "inner" } : m)),
      groups: [...(shown.groups ?? []), { id: "inner", parent: "card", ...(effect !== undefined && { effect }) }]
    })
    expect(p.read(nested(undefined))).toEqual([])
    expect(p.read(nested("shadow"))).toHaveLength(1)
  })

  it("leaves out a group whose effects cover little of it", () => {
    const p = Layers.planner({ scale: 1, reuse: "moving", key: write })
    const sparse = card({ loose: true })
    const sheet: Scene.Mark = {
      _tag: "Rect",
      id: "sheet",
      role: "node",
      group: "card",
      x: -500,
      y: -500,
      width: 1200,
      height: 1200,
      paint: { fill: "#eee" }
    }
    expect(p.read({ ...sparse, marks: [...sparse.marks, sheet] })).toEqual([])
  })

  it("pastes a layer the camera pans over by whole pixels in place, from one sprite drawn once", () => {
    const plans = planned(Array.map([0, 1, 2, 3], (pan) => card({ pan })))
    const fresh = Array.flatMap(plans, (p) => p.fresh)
    expect(fresh).toHaveLength(1)
    const pastes = Array.map(plans, (p) => pastesIn(p.scene))
    expect(Array.map(pastes, (m) => m.length)).toEqual([1, 1, 1, 1])
    expect(Array.map(pastes, (m) => hrefOf(m[0]))).toEqual(
      globalThis.Array.from({ length: 4 }, () => fresh[0]?.address)
    )
    expect(Array.map(pastes, (m) => m[0]?.transform)).toEqual([undefined, undefined, undefined, undefined])
    const xs = Array.map(pastes, (m) => (isImage(m[0]) ? m[0].x : NaN))
    expect(Array.map(xs, (x) => x - (xs[0] ?? 0))).toEqual([0, -1, -2, -3])
    // The card's marks are gone from each frame: its paste draws them.
    expect(Array.map(plans, (p) => Array.map(p.scene.marks, (m) => m.id))).toEqual(
      globalThis.Array.from({ length: 4 }, () => ["back", `${PASTES}:card`])
    )
  })

  it("leaves a layer off the canvas, or faded out, undrawn", () => {
    const [off] = planned([card({ pan: 500 })])
    expect(Array.map(off?.scene.marks ?? [], (m) => m.id)).toEqual(["back"])
    expect(off?.fresh).toEqual([])
    const [faded] = planned([card({ loose: true, card: { opacity: 0 } })])
    expect(Array.map(faded?.scene.marks ?? [], (m) => m.id)).toEqual(["back"])
    expect(faded?.fresh).toEqual([])
  })

  it("pastes a moving layer scaled from its nearest sprite, and draws it exactly where it rests", () => {
    const frames = Array.map([1, 1, 0.95, 0.9, 0.85], (scale) => card({ loose: true, card: { pose: { scale } } }))
    const moving = planned(frames)
    expect(Array.flatMap(moving, (p) => p.fresh)).toHaveLength(1)
    expect(Array.map(moving, (p) => pastesIn(p.scene)[0]?.transform === undefined)).toEqual([
      true,
      true,
      false,
      false,
      false
    ])
    // Only where the pixels are the same: the moving frames draw the card themselves.
    const exact = planned(frames, "exact")
    expect(Array.map(exact, (p) => pastesIn(p.scene).length)).toEqual([1, 1, 0, 0, 0])
    expect(Array.map(exact[3]?.scene.marks ?? [], (m) => m.id)).toEqual(["back", "paper", "photo"])
  })

  it("drops a sprite three frames after its last paste", () => {
    const gone: Scene.Scene = { ...card(), marks: Array.filter(card().marks, (m) => m.group === undefined) }
    const plans = planned([card(), card({ pan: 1 }), gone, gone, gone, gone, gone])
    const address = plans[0]?.fresh[0]?.address
    expect(Array.map(plans, (p) => p.dropped)).toEqual([[], [], [], [], [], [address], []])
  })
})

/** The rasterizer's sessions, each drawing it does noted: its SVG. */
const noted = (seen: Array<string>, rasterized: Array<string>) =>
  Layer.effect(
    Png.Rasterizer,
    Effect.gen(function*() {
      const r = yield* Png.Rasterizer
      const open = r.session
      return Png.Rasterizer.of({
        rasterize: (svg, options) => Effect.suspend(() => (rasterized.push(svg), r.rasterize(svg, options))),
        ...(open !== undefined && {
          session: (options) =>
            Effect.map(open(options), (s) => ({
              ...s,
              render: (svg, images) => Effect.suspend(() => (seen.push(svg), s.render(svg, images)))
            }))
        })
      })
    })
  )

/** The rasterizer without sessions. */
const sessionless = Layer.effect(
  Png.Rasterizer,
  Effect.gen(function*() {
    const r = yield* Png.Rasterizer
    return Png.Rasterizer.of({ rasterize: r.rasterize })
  })
)

/** A picture drawn by the program's rasterizer. */
const drawnPng = (svg: string) =>
  Effect.gen(function*() {
    const r = yield* Png.Rasterizer
    return yield* r.rasterize(svg, { scale: 1 })
  })

/** A timeline over `scene` at each time, `durationMs` ms long. */
const over = (durationMs: number, scene: (time: number) => Scene.Scene): Frames.Seekable => ({
  durationMs,
  sample: scene
})

/** How alike two frames are: their peak signal over their mean squared difference, in dB (Infinity when equal). */
const psnr = (a: Uint8Array, b: Uint8Array): number => {
  let se = 0
  for (const [i, v] of a.entries()) se += (v - (b[i] ?? 0)) ** 2
  return se === 0 ? Infinity : 10 * Math.log10((255 * 255 * a.length) / se)
}

const apart = (a: Uint8Array, b: Uint8Array): number => {
  let most = 0
  for (const [i, v] of a.entries()) most = Math.max(most, Math.abs(v - (b[i] ?? 0)))
  return most
}

const collect = (timeline: Frames.Seekable, options?: Frames.Options) =>
  Stream.runCollect(Frames.stream(timeline, options))
/** A stream's failure that is a PNG's. */
const isPngError = /*#__PURE__*/ Data.taggedEnum<Png.PngError | Text.FontError>().$is("PngError")

/** A rasterizer whose session draws nothing, two frames at once: `given` notes whether each was handed a buffer. */
const drawsNothing = (given: Array<boolean>) =>
  Layer.succeed(
    Png.Rasterizer,
    Png.Rasterizer.of({
      rasterize: () => Effect.succeed(new Uint8Array(4)),
      session: () =>
        Effect.succeed({
          concurrency: 2,
          render: (_svg, _images, target) =>
            Effect.sync(() => {
              given.push(target !== undefined)
              return { data: target ?? new Uint8Array(4), width: 1, height: 1, filled: target !== undefined }
            })
        })
    })
  )

layer(Text.layerFontsBuiltin)("Frames: what a film keeps", (it) => {
  it.effect("reads each scene once, and once more those past the first 1,024, which it does not keep", () =>
    Effect.gen(function*() {
      const still = Scene.empty(10, 10)
      const read = { count: 0 }
      const film = over(1099, () => {
        read.count++
        return still
      })
      expect(yield* collect(film, { fps: 1000 })).toHaveLength(1100)
      // All 1,100 for what the frames need together, and the last 76 again to be drawn.
      expect(read.count).toBe(1176)
    }).pipe(Effect.provide(drawsNothing([]))))

  it.effect("draws raw frames into the buffers of those let go, and PNG frames into none", () =>
    Effect.gen(function*() {
      const film = over(500, (t) => card({ pan: t }))
      const reused = (options: Frames.Options, release: boolean) =>
        Effect.gen(function*() {
          const given: Array<boolean> = []
          const frames = Stream.tap(Frames.stream(film, options), (f) => (release ? f.release : Effect.void))
          yield* Stream.runDrain(frames).pipe(Effect.provide(drawsNothing(given)))
          expect(given.length).toBeGreaterThanOrEqual(16)
          return Array.some(given, (g) => g)
        })
      expect(yield* reused({ format: "rgba" }, true)).toBe(true)
      expect(yield* reused({ format: "rgba" }, false)).toBe(false)
      expect(yield* reused({ format: "png" }, true)).toBe(false)
    }))

  it("knows what can be filmed: a length in ms, and the scene at each", () => {
    const sample = () => card()
    const asked = [{ durationMs: 5, sample }, { sample }, { durationMs: 5 }, { durationMs: "5", sample }, null, 5]
    expect(Array.map(asked, Frames.isSeekable)).toEqual([true, false, false, false, false, false])
  })
})

layer(Layer.merge(rasterizer, Text.layerFontsBuiltin))("Frames", (it) => {
  it("times each frame at i / fps, and the end last", () => {
    const still = () => card()
    expect(Frames.times(over(100, still), 30)).toEqual([0, 1000 / 30, 2000 / 30, 100])
    expect(Frames.times(over(0, still))).toEqual([0])
    expect(Frames.times(over(globalThis.Number.NaN, still))).toEqual([0])
    expect(Frames.times(over(1000, still), -5)).toHaveLength(31)
  })

  it.effect("draws a frame per time, and repeats one whose scene or SVG is the frame before's", () =>
    Effect.gen(function*() {
      const still = card()
      const frames = yield* collect(over(100, (t) => (t < 50 ? still : { ...still })))
      expect(Array.map(frames, (f) => [f.index, f.timeMs, f.repeat])).toEqual([
        [0, 0, false],
        [1, 1000 / 30, true],
        [2, 2000 / 30, true],
        [3, 100, true]
      ])
      expect(new Set(Array.map(frames, (f) => f.data)).size).toBe(1)
      expect(Array.map(frames, (f) => [f.width, f.height, f.data.length])).toEqual(
        globalThis.Array.from({ length: 4 }, () => [200, 120, 200 * 120 * 4])
      )
    }))

  it.effect("needs a session for raw frames, and draws PNG frames one by one without one", () =>
    Effect.gen(function*() {
      const timeline = over(50, (t) => card({ pan: t / 10 }))
      const err = yield* Effect.flip(collect(timeline).pipe(Effect.provide(sessionless)))
      expect(err._tag).toBe("PngError")
      expect(isPngError(err) && err.reason).toContain("opens no sessions")
      const pngs = yield* collect(timeline, { format: "png" }).pipe(Effect.provide(sessionless))
      expect(Array.map(pngs, (f) => [isPng(f.data), f.width, f.height])).toEqual(
        globalThis.Array.from({ length: 3 }, () => [true, 200, 120])
      )
      expect(sizeOf(pngs[1]?.data)).toEqual([200, 120])
      const bad = yield* Effect.flip(collect(timeline, { scale: 0 }))
      expect(isPngError(bad) && bad.reason).toContain("scale")
    }))

  it.effect("pastes layers the camera pans over pixel for pixel, each sprite drawn once", () =>
    Effect.gen(function*() {
      // The camera moves by fractions of a px; `"none"` is handed the camera `Frames` moves to whole ones.
      const pan = (t: number) => card({ pan: t * 0.037 })
      const seen: Array<string> = []
      const rasterized: Array<string> = []
      const exact = yield* collect(over(400, pan), { reuse: "exact" }).pipe(Effect.provide(noted(seen, rasterized)))
      const whole = yield* collect(over(400, (t) => Layers.snapped(pan(t), 1)), { reuse: "none" })
      expect(exact).toHaveLength(13)
      for (const [i, f] of exact.entries()) {
        expect(apart(f.data, whole[i]?.data ?? new Uint8Array())).toBeLessThanOrEqual(1)
      }
      // Each frame drawn, and the card's one sprite.
      const drawnFrames = Array.filter(exact, (f) => !f.repeat).length
      expect(seen).toHaveLength(drawnFrames + 1)
      expect(Array.filter(seen, (svg) => String.includes(svg, "https://effect-diagram.invalid/layer-"))).toHaveLength(
        drawnFrames
      )
    }))

  it.effect("pastes a moving layer close to drawing it, and draws it exactly where it rests", () =>
    Effect.gen(function*() {
      // The card shrinks to 80% over 300 ms, then rests.
      const shrink = (t: number) => card({ loose: true, card: { pose: { scale: 1 - Math.min(t, 300) / 1500 } } })
      const moving = yield* collect(over(500, shrink))
      const plain = yield* collect(over(500, shrink), { reuse: "none" })
      const db = Array.map(moving, (f, i) => psnr(f.data, plain[i]?.data ?? new Uint8Array()))
      expect(Number.ReducerMin.combineAll(db)).toBeGreaterThan(30)
      // At rest it is drawn as it is.
      for (const [i, f] of moving.entries()) {
        if (i >= moving.length - 4) expect(apart(f.data, plain[i]?.data ?? new Uint8Array())).toBeLessThanOrEqual(1)
      }
    }))

  it.effect("draws each picture once, scaled to the most a frame draws it at, and names it by address", () =>
    Effect.gen(function*() {
      const big = yield* drawnPng(
        `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" ` +
          `fill="#2a6"/><circle cx="400" cy="300" r="250" fill="#fc3"/></svg>`
      )
      const href = `data:image/png;base64,${Base64.encode(big)}`
      const photo: Scene.Mark = { _tag: "Image", id: "p", role: "node", x: 60, y: 30, width: 80, height: 60, href }
      const seen: Array<string> = []
      const rasterized: Array<string> = []
      const timeline = over(100, (t) => Scene.overlay(card({ pan: Math.round(t / 50) }), [photo]))
      const frames = yield* collect(timeline).pipe(Effect.provide(noted(seen, rasterized)))
      // Halved twice (to 400 by 300, then 200 by 150), then drawn at 100 by 75: 80 by 60 with a quarter to spare.
      const shrinks = Array.filter(seen, (svg) => !String.includes(svg, "ed-root"))
      expect(Array.map(shrinks, (svg) => /width="([\d.]+)" height="([\d.]+)"/.exec(svg)?.slice(1))).toEqual([
        ["400", "300"],
        ["200", "150"],
        ["100", "75"]
      ])
      // No frame carries the picture as text.
      expect(Array.some(seen, (svg) => String.includes(svg, "data:image/png"))).toBe(false)
      expect(Array.filter(seen, (svg) => String.includes(svg, `href="https://effect-diagram.invalid/0"`)).length)
        .toBeGreaterThan(3)
      // And it is drawn: the circle's yellow at the picture's middle.
      const f = frames[0]
      const at = (60 * 200 + 100) * 4
      expect([...(f?.data.subarray(at, at + 4) ?? [])]).toEqual([0xff, 0xcc, 0x33, 255])
    }))

  it.effect("draws each grain's tile once, which every frame repeats instead of computing noise", () =>
    Effect.gen(function*() {
      const grainy = (t: number): Scene.Scene => ({
        ...card({ pan: Math.round(t / 50) }),
        defs: {
          effects: { shadow: SHADOW, grain: { _tag: "Grain", amount: 0.4, size: 2, seed: 3, monochrome: true } }
        },
        groups: [{ id: "card", effect: ["shadow", "grain"] }]
      })
      const seen: Array<string> = []
      const rasterized: Array<string> = []
      const frames = yield* collect(over(100, grainy), { reuse: "none" }).pipe(Effect.provide(noted(seen, rasterized)))
      expect(frames).toHaveLength(4)
      expect(rasterized).toHaveLength(1)
      expect(rasterized[0]).toContain(`stitchTiles="stitch"`)
      expect(Array.every(seen, (svg) => String.includes(svg, "<feTile") && !String.includes(svg, "<feTurbulence")))
        .toBe(true)
    }))

  /** A sheet of paper with grain and a shadow, in a faded group, 450 by 350 around the canvas's origin. */
  const grainy = (size: Scene.Size, camera: Scene.Matrix): Scene.Scene => ({
    ...Scene.empty(size.width, size.height),
    camera,
    defs: { effects: { shadow: SHADOW, grain: { _tag: "Grain", amount: 0.9, seed: 7, color: "#000" } } },
    groups: [{ id: "all", opacity: 0.8 }, { id: "card", parent: "all", effect: ["shadow", "grain"] }],
    marks: [
      {
        _tag: "Rect",
        id: "paper",
        role: "node",
        group: "card",
        x: -150,
        y: -100,
        width: 450,
        height: 350,
        paint: { fill: "#fafaf5" }
      }
    ]
  })

  /** The red of a box of pixels in a scene's one frame, row by row. */
  const redsOf = (scene: Scene.Scene, scale: number, box: Scene.Box) =>
    Effect.map(
      collect(over(0, () => scene), { reuse: "none", scale }),
      ([frame]) =>
        Array.flatMap(Array.range(0, box.height - 1), (y) =>
          Array.map(
            Array.range(0, box.width - 1),
            (x) => frame?.data[4 * ((box.y + y) * frame.width + box.x + x)] ?? 0
          ))
    )

  it.effect.each([
    { name: "zoomed", turned: Geometry.similarity(0, 2), at: { x: 53, y: 33 }, scale: 1.5 },
    { name: "zoomed out, where two tiles meet", turned: Geometry.similarity(0, 0.85), at: { x: 84, y: 40 }, scale: 1 },
    // Its region is cut at a pixel's edge, which its numbers as written fall short of.
    { name: "cut at a pixel's edge", turned: Geometry.similarity(0, 3.1), at: { x: 84, y: 33 }, scale: 1 },
    {
      name: "turned and flipped",
      turned: Geometry.times(Geometry.similarity(33, 1.61), [-1, 0, 0, 1, 0, 0]),
      at: { x: 53, y: 33 },
      scale: 1
    }
  ])(
    "lays the same grain on what shows of a card as on all of it: $name",
    ({ at, scale, turned }) =>
      Effect.gen(function*() {
        const width = 80
        const height = 60
        const from = Geometry.apply(turned, at)
        /** What shows with that place in the middle, on a canvas with `more` canvases on each side. */
        const seen = (more: number) =>
          redsOf(
            grainy(
              { width: width * (2 * more + 1), height: height * (2 * more + 1) },
              Geometry.times(
                Geometry.translation(width * (more + 0.5) - from.x, height * (more + 0.5) - from.y),
                turned
              )
            ),
            scale,
            { x: width * more * scale, y: height * more * scale, width: width * scale, height: height * scale }
          )
        const part = yield* seen(0)
        const all = yield* seen(4)
        expect(new Set(part).size).toBeGreaterThan(20)
        // Fading rounds a level or two.
        expect(Array.filter(Array.zip(part, all), ([a, b]) => Math.abs(a - b) > 3)).toEqual([])
      })
  )

  it.effect("covers a card with as much grain however it is turned", () =>
    Effect.gen(function*() {
      const darkened = (degrees: number) =>
        Effect.map(
          redsOf(
            grainy(
              { width: 240, height: 240 },
              Geometry.times(Geometry.translation(120, 120), Geometry.similarity(degrees, 1))
            ),
            1,
            { x: 40, y: 40, width: 160, height: 160 }
          ),
          (reds) => 250 - Number.sumAll(reds) / reds.length
        )
      // Any turn at all smooths the tile a little, so what it is compared with is turned a little.
      const least = 0.9 * (yield* darkened(1))
      expect(least).toBeGreaterThan(10)
      for (const degrees of [20, 45, 90]) expect(yield* darkened(degrees)).toBeGreaterThan(least)
    }))
})
