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
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as Layers from "../../render/src/internal/render/layers.ts"
import { rasterizer } from "./host.ts"

const SHADOW: Scene.EffectDef = { _tag: "Shadow", dx: 0, dy: 4, blur: 6, color: "#000", opacity: 0.5 }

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

describe("Frames' layers", () => {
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

layer(Layer.merge(rasterizer, Text.layerFontsBuiltin))("Frames", (it) => {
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
