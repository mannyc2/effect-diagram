/**
 * Transitions (`Transition`): their ends, time and curves; that a frame is the blend at its share; which marks meet;
 * what fades because no blend makes it; the names two scenes share; and the reduced form.
 */
import * as Curve from "@effect-diagram/morph/Curve"
import * as Morph from "@effect-diagram/morph/Morph"
import * as Transition from "@effect-diagram/morph/Transition"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Visual from "@effect-diagram/scene/Visual"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import { pipe } from "effect/Function"
import * as Inspectable from "effect/Inspectable"
import * as Record from "effect/Record"
import * as String from "effect/String"
import {
  ellipse,
  fixedMeasure,
  groupOf,
  icon,
  image,
  isRect,
  isText,
  isValidScene,
  markOf,
  path,
  poly,
  rect,
  resolveRgb,
  rotationMatrix,
  scene,
  swatchOf,
  text,
  wcagContrast
} from "./fixtures.ts"

const linear = { duration: 100, curve: "linear" } as const

describe("Transition: brand, traits, timing, curves, and endpoints", () => {
  const small = scene([rect("r", { x: 0, width: 20, height: 20 })], { width: 100, height: 80 })
  const large = scene([rect("r", { x: 100, width: 60, height: 40 })], { width: 200, height: 160 })
  const xAt = (tr: Transition.Transition, ms: number): number => {
    const r = markOf(tr.sample(ms), "r")
    return r !== undefined && isRect(r) ? r.x : -1
  }

  it("knows a transition from anything else", () => {
    expect(Transition.isTransition(Transition.between(small, large, linear))).toBe(true)
    expect(Transition.isTransition(null)).toBe(false)
    expect(Transition.isTransition({ [Transition.TypeId]: "wrong" })).toBe(false)
  })

  it("makes the reduced form of a transition that somebody else built", () => {
    // Such an object has none of the fields `between` keeps for itself.
    const own: Transition.Transition = Object.assign(
      Object.create(Object.getPrototypeOf(Transition.between(small, large, linear))) as Transition.Transition,
      {
        [Transition.TypeId]: Transition.TypeId,
        from: small,
        to: large,
        duration: Duration.millis(100),
        durationMs: 100,
        sample: (ms: number) => (ms < 50 ? small : large),
        at: (d: Duration.Duration) => (Duration.toMillis(d) < 50 ? small : large)
      }
    )
    const reduced = Transition.reduced(own, { fade: 50 })
    expect(reduced.durationMs).toBe(100)
    expect(reduced.sample(25).marks).toHaveLength(2)
  })

  it("gives the scenes it was made from at both ends and past them", () => {
    const tr = Transition.between(small, large, { duration: 400, curve: "linear" })
    expect(tr.from).toBe(small)
    expect(tr.to).toBe(large)
    for (const ms of [-10, 0]) expect(tr.sample(ms), `${ms} ms`).toBe(small)
    for (const ms of [400, 999]) expect(tr.sample(ms), `${ms} ms`).toBe(large)
    expect(xAt(tr, 1)).toBeCloseTo(0.25, 9)
    expect(Transition.between(small, large, { duration: 0 }).sample(0)).toBe(large)
  })

  it("takes its length as a Duration or in milliseconds, and refuses a negative one and NaN", () => {
    const tr = Transition.between(small, large, { duration: Duration.millis(400), curve: "linear" })
    expect(tr.durationMs).toBe(400)
    expect(Duration.toMillis(tr.duration)).toBe(400)
    expect(tr.at(Duration.millis(200))).toEqual(tr.sample(200))
    expect(Transition.between(small, large).durationMs).toBe(200)
    for (const duration of [-1, globalThis.Number.NaN]) {
      expect(() => Transition.between(small, large, { duration }), `${duration}`).toThrow()
    }
  })

  it("prints as its length, and pipes", () => {
    const tr = Transition.between(small, large, { duration: 400 })
    expect(tr.toJSON()).toEqual({ _id: "Transition", durationMs: 400 })
    expect(tr.toString()).toContain("400")
    expect(tr[Inspectable.NodeInspectSymbol]()).toEqual({ _id: "Transition", durationMs: 400 })
    expect(tr.pipe((t) => t.durationMs)).toBe(400)
  })

  it("runs on a curve of one's own", () => {
    const tr = Transition.between(small, large, { duration: 200, curve: Curve.custom((x) => x * x) })
    expect(xAt(tr, 100)).toBeCloseTo(25, 9)
  })

  it("lets a curve carry a mark past its end, but not the canvas", () => {
    const tr = Transition.between(small, large, { duration: 200, curve: Curve.custom(() => 1.5) })
    expect(xAt(tr, 100)).toBeCloseTo(150, 9)
    expect([tr.sample(100).width, tr.sample(100).height]).toEqual([200, 160])
  })

  it("follows the spring when it is given a curve as well", () => {
    const spring = { frequency: 2, damping: 0.5 }
    const tr = Transition.between(small, large, { duration: 400, curve: "linear", spring })
    expect(xAt(tr, 100)).toBeCloseTo(100 * Curve.spring(spring).sample(0.25, 400), 9)
  })

  it.effect("accepts PreparedVisual inputs directly in Transition.between()", () =>
    Effect.gen(function*() {
      const a = yield* Visual.prepare(Visual.rect({ width: 40, height: 20, fill: "#112233" }), {
        measure: fixedMeasure
      })
      const b = yield* Visual.prepare(Visual.rect({ width: 80, height: 60, fill: "#334455" }), {
        measure: fixedMeasure
      })
      const tr = Transition.between(a, b, linear)
      expect(tr.sample(0)).toBe(a.scene)
      expect(tr.sample(100)).toBe(b.scene)
      // Half way from a box 40 wide to one of 80.
      expect(Scene.bounds(tr.sample(50).marks).width).toBeCloseTo(60, 9)
    }))
})

describe("Transition: engine parity with Morph.between, token blending, and frame independence", () => {
  const palette = { surface: { light: "#ffffff", dark: "#101010" }, ink: { light: "#000000", dark: "#eeeeee" } }
  const parityCases: ReadonlyArray<readonly [string, Scene.Mark, Scene.Mark]> = [
    [
      "moved, rounded, repainted rect",
      rect("card", {
        x: 0,
        y: 0,
        width: 200,
        height: 100,
        radius: 2,
        paint: { fill: "surface", stroke: "#ff0000", strokeWidth: 1 }
      }),
      rect("card", {
        x: 50,
        y: 0,
        width: 90,
        height: 100,
        radius: 9,
        paint: { fill: "#336699", stroke: "#0000ff", strokeWidth: 4 }
      })
    ],
    [
      "half-turn rect",
      rect("card", { transform: [1, 0, 0, 1, 0, 0] }),
      rect("card", { transform: [-1, 0, 0, -1, 80, 20] })
    ],
    [
      "ellipse into triangle",
      ellipse("shape", { cx: 120, cy: 50, rx: 30, ry: 20 }),
      poly("shape", [[10, 40], [60, 40], [30, 5]])
    ],
    [
      "recoloured and resized text",
      text("label", ["Ready"], { x: 100, y: 55, widths: [30], paint: { fill: "ink" } }),
      text("label", ["Ready"], {
        x: 60,
        y: 55,
        widths: [60],
        font: { family: "sans-serif", size: 24 },
        paint: { fill: "surface" }
      })
    ],
    [
      "moved and faded icon",
      icon("i", "star", { x: 0, y: 0, size: 10, paint: { opacity: 0.4 } }),
      icon("i", "star", { x: 40, y: 8, size: 30 })
    ]
  ]
  for (const [name, a, b] of parityCases) {
    it(`draws ${name} identically to Morph.between()`, () => {
      const from = scene([a], { palette })
      const to = scene([b], { palette })
      const tr = Transition.between(from, to, linear)
      const opaque = (s: Scene.Scene) => Array.map(s.marks, (m) => ({ ...m, paint: { opacity: 1, ...m.paint } }))
      for (const t of [0.5, 0.6, 0.85, 0.99]) {
        expect(opaque(tr.sample(t * 100))).toEqual(opaque(Morph.between(from, to, t)))
        expect(tr.sample(t * 100).palette).toEqual(Morph.between(from, to, t).palette)
      }
    })
  }

  it("draws word-changing text in the same box, colour, and opacity as Morph.between()", () => {
    const from = scene([text("label", ["Ready"], { x: 100, y: 55, widths: [30], paint: { fill: "#000000" } })])
    const to = scene([text("label", ["Done", "now"], { x: 100, y: 55, widths: [40, 20], paint: { fill: "#ffffff" } })])
    const drawn = (s: Scene.Scene) => Array.map(s.marks, (m) => [isText(m) ? m.lines : [], m.paint, Scene.bounds([m])])
    const tr = Transition.between(from, to, linear)
    for (const t of [0.2, 0.5, 0.7]) expect(drawn(tr.sample(t * 100))).toEqual(drawn(Morph.between(from, to, t)))
    expect(Array.map(tr.sample(50).marks, (m) => m.id)).toEqual(["label~1", "label"])
  })

  const tokens = {
    surface: { light: "#ffffff", dark: "#000000" },
    ink: { light: "#000000" },
    paper: { light: "#ffffff" }
  }

  it("blends a token with a written colour in one mark, light and dark apart, in the reduced form too", () => {
    const from = scene([rect("card", { paint: { fill: "surface" } })], { palette: tokens })
    const to = scene([rect("card", { paint: { fill: "#000000" } })])
    const tr = Transition.between(from, to, linear)
    for (const frame of [tr.sample(50), Transition.reduced(tr).sample(50)]) {
      expect(Array.map(frame.marks, (m) => m.id)).toEqual(["card"])
      expect(swatchOf(frame, markOf(frame, "card")?.paint?.fill)).toEqual({ light: "#636363", dark: "#000000" })
    }
    expect(tr.sample(0).marks).toEqual(from.marks)
    expect(tr.sample(100).marks).toEqual(to.marks)
  })

  it("blends a stroke as it does a fill, and one token with another", () => {
    const card = (fill: string, stroke: string) =>
      scene([rect("card", { paint: { fill, stroke } })], { palette: tokens })
    const mid = Transition.between(card("#000000", "ink"), card("surface", "paper"), linear).sample(50)
    const paint = markOf(mid, "card")?.paint
    expect(swatchOf(mid, paint?.fill)).toEqual({ light: "#636363", dark: "#000000" })
    expect(swatchOf(mid, paint?.stroke)).toEqual({ light: "#636363", dark: "#636363" })
  })

  it("keeps a text readable on its way from a token to a written colour", () => {
    const labelled = (fill: string) =>
      scene([
        rect("card", { x: 0, y: 0, width: 200, height: 100, paint: { fill: "#777777" } }),
        text("label", ["Ready"], { x: 100, y: 55, paint: { fill } })
      ], { palette: { ink: tokens.ink } })
    const mid = Transition.between(labelled("ink"), labelled("#ffffff"), {
      ...linear,
      contrast: { min: 4.5, policy: "hold" }
    }).sample(50)
    expect(markOf(mid, "label")?.paint?.fill).toBe("#070707")
  })

  const before = scene([
    rect("card", { x: 0, y: 0, width: 200, height: 100, paint: { fill: "#ffffff" } }),
    text("stays", ["hi"], { x: 10, y: 30, paint: { fill: "#222222" } }),
    text("leaves", ["hi"], { x: 10, y: 30, paint: { fill: "ink" } })
  ], { palette })
  const after = scene([
    rect("card", { x: 0, y: 0, width: 200, height: 100, paint: { fill: "#222222" } }),
    text("stays", ["hi"], { x: 10, y: 30, paint: { fill: "#ffffff" }, transform: [0, 1, -1, 0, 0, 0] }),
    text("enters", ["hi"], { x: 10, y: 30, paint: { fill: "#777777" } })
  ], { palette })

  for (const policy of ["hold", "crossfade"] as const) {
    it(`gives the same frames in any order when texts are kept readable by ${policy}`, () => {
      const made = () =>
        Transition.between(before, after, { duration: 100, stagger: 10, contrast: { min: 4.5, policy } })
      const shared = made()
      const first = shared.sample(50)
      const order = [90, 10, 50, 49, 50]
      expect(Array.map(order, (ms) => shared.sample(ms))).toStrictEqual(Array.map(order, (ms) => made().sample(ms)))
      expect(first).toStrictEqual(made().sample(50))
    })
  }

  it("draws the reduced form the same before and after the full one was drawn", () => {
    const full = Transition.between(before, after, linear)
    const times = [10, 50, 90]
    const first = Array.map(times, (ms) => Transition.reduced(full).sample(ms))
    Array.forEach(times, (ms) => full.sample(ms))
    expect(Array.map(times, (ms) => Transition.reduced(full).sample(ms))).toStrictEqual(first)
  })
})

describe("Transition: pairing, splits, stagger, cross-fade fallbacks, clash renaming, and reduced()", () => {
  const three = scene([rect("e1"), rect("e2"), rect("e3")])

  it("lets marks come in one after another", () => {
    const tr = Transition.between(scene([]), three, { duration: 300, curve: "linear", stagger: 50 })
    const frame = tr.sample(40)
    expect(markOf(frame, "e1")?.paint?.opacity).toBeGreaterThan(0)
    expect(markOf(frame, "e2")?.paint?.opacity).toBe(0)
    expect(markOf(frame, "e3")?.paint?.opacity).toBe(0)
  })

  it("shortens a stagger that would run past the end", () => {
    const tr = Transition.between(scene([]), three, { duration: 300, curve: "linear", stagger: 500 })
    expect(markOf(tr.sample(250), "e3")?.paint?.opacity).toBeCloseTo(0.5, 6)
    // One that ends in time is kept: the third mark starts at 280 ms.
    const kept = Transition.between(scene([]), three, { duration: 300, curve: "linear", stagger: 140 })
    expect(markOf(kept.sample(270), "e3")?.paint?.opacity).toBe(0)
    expect(markOf(kept.sample(290), "e3")?.paint?.opacity).toBeCloseTo(0.5, 6)
  })

  it("pairs 1-to-many splits and many-to-1 merges by explicit split specs", () => {
    const trSplit = Transition.between(
      scene([rect("whole", { x: 0, width: 100 }), rect("m1", { x: 0 }), rect("m2", { x: 80 })]),
      scene([rect("p1", { x: 10, width: 40 }), rect("p2", { x: 60, width: 40 }), rect("merged", { x: 40 })]),
      { ...linear, splits: [{ whole: "whole", pieces: ["p1", "p2"] }, { whole: "merged", pieces: ["m1", "m2"] }] }
    )
    const midSplit = trSplit.sample(50)
    const p1 = markOf(midSplit, "p1")
    const p2 = markOf(midSplit, "p2")
    expect(p1 !== undefined && isRect(p1) ? p1.x : -1).toBeCloseTo(5, 9)
    expect(p2 !== undefined && isRect(p2) ? p2.x : -1).toBeCloseTo(30, 9)
    expect(markOf(midSplit, "merged")).toBeDefined()
    expect(markOf(midSplit, "merged~1")).toBeDefined()
  })

  it("draws a whole that is one of its own pieces once for each piece, as it splits and as it merges back", () => {
    const half = (id: string) => rect(id, { paint: { opacity: 0.5 } })
    const one = scene([half("a")])
    const two = scene([half("a"), half("b")])
    const splits = [{ whole: "a", pieces: ["a", "b"] }]
    const drawn = (from: Scene.Scene, to: Scene.Scene) =>
      Array.map(
        Transition.between(from, to, { ...linear, splits }).sample(50).marks,
        (m) => [m.id, m.paint?.opacity]
      )
    expect(drawn(one, two)).toEqual([["a", 0.5], ["b", 0.5]])
    expect(drawn(two, one)).toEqual([["a", 0.5], ["a~1", 0.5]])
  })

  it("prefers matching identical text words when pairing by key", () => {
    const kMid = Transition.between(
      scene([text("t1", ["Stay"], { key: "k", x: 0 }), text("t2", ["Swap"], { key: "k", x: 100 })]),
      scene([text("u1", ["Swap"], { key: "k", x: 120 }), text("u2", ["Stay"], { key: "k", x: 20 })]),
      { ...linear, match: "key" }
    ).sample(50)
    const u2 = markOf(kMid, "u2")
    expect(u2 && isText(u2) && u2.lines[0] === "Stay" && Math.abs(u2.x - 10) < 1e-6).toBe(true)
  })

  it("does not pair texts without a key by their words", () => {
    const mid = Transition.between(scene([text("t1", ["Stay"])]), scene([text("u1", ["Stay"])]), {
      ...linear,
      match: "key"
    }).sample(50)
    expect(Array.map(mid.marks, (m) => [m.id, m.paint?.opacity])).toEqual([["t1", 0.5], ["u1", 0.5]])
  })

  it("pairs by 2D bounding-box center under match: near and ignores incompatible kinds", () => {
    const nearMid = Transition.between(
      scene([rect("a", { x: 0, y: 0, width: 20, height: 100 }), rect("b", { x: 0, y: 120, width: 20, height: 20 })]),
      scene([
        rect("top", { x: 0, y: 30, width: 20, height: 10 }),
        rect("bot", { x: 0, y: 90, width: 20, height: 10 }),
        text("z", ["No"], { x: 0, y: 0 })
      ]),
      { ...linear, match: "near" }
    ).sample(25)
    const mTop = markOf(nearMid, "top")
    const mBot = markOf(nearMid, "bot")
    expect(mTop !== undefined && isRect(mTop) ? mTop.y : -1).toBeCloseTo(7.5, 9)
    expect(mBot !== undefined && isRect(mBot) ? mBot.y : -1).toBeCloseTo(112.5, 9)
    expect(markOf(nearMid, "z")?.paint?.opacity).toBeCloseTo(0.25, 9)
  })

  it("pairs marks via a custom match key function", () => {
    const fnMid = Transition.between(
      scene([rect("f1", { row: 1, x: 0 })]),
      scene([rect("f2", { row: 1, x: 100 })]),
      { ...linear, match: (m) => (m.row === undefined ? undefined : `row:${m.row}`) }
    ).sample(50)
    expect(isRect(fnMid.marks[0]!) ? fnMid.marks[0].x : -1).toBeCloseTo(50, 9)
  })
})

describe("Transition: what cannot be blended", () => {
  it("fades what cannot be blended, each copy with only the keys it was given", () => {
    const cut: Scene.ClipShape = { _tag: "Rect", x: 0, y: 0, width: 5, height: 5 }
    const from = scene(
      [
        rect("a", { paint: { stroke: "accent", strokeWidth: 2, dash: [2, 2] } }),
        rect("b", { paint: { opacity: 0.5 } }),
        icon("ic", "star"),
        image("im", "one.png", { fit: "cover" }),
        path("deg", { contours: [{ points: [0, 0], closed: false }], fillRule: "nonzero" })
      ],
      { palette: { accent: { light: "#111111" } } }
    )
    const to = scene(
      [
        rect("a", { x: 5, paint: { stroke: "accent", strokeWidth: 3 } }),
        rect("b", { paint: { fill: "#ff0000" }, clip: cut }),
        icon("ic", "heart"),
        image("im", "two.png", { fit: "contain" }),
        path("deg", { contours: [{ points: [0, 0, 10, 0, 20, 0, 30, 0], closed: false }], fillRule: "nonzero" })
      ],
      { palette: { accent: { light: "#222222" } } }
    )
    const mid = Transition.between(from, to, linear).sample(50)
    const leaving = markOf(mid, "a~1")?.paint
    expect(resolveRgb(mid, leaving?.stroke)).toEqual(resolveRgb(from, "accent"))
    expect(leaving).toStrictEqual({
      stroke: leaving?.stroke,
      strokeWidth: 2,
      dash: [2, 2],
      opacity: expect.closeTo(0.5, 6)
    })
    expect(markOf(mid, "b~1")).not.toHaveProperty("clip")
    expect(markOf(mid, "b")?.clip).toEqual(cut)
    for (const id of ["ic", "im", "deg"]) expect(markOf(mid, `${id}~1`)?.paint?.opacity, id).toBeCloseTo(0.5, 9)
    expect(isValidScene(mid)).toBe(true)
  })

  it("brings in a fill that appears on the one mark", () => {
    const filled = (fill: string) => scene([rect("r", { paint: { fill } })])
    const mid = Transition.between(filled("none"), filled("#ff0000"), linear).sample(25)
    expect(Array.map(mid.marks, (m) => [m.id, m.paint])).toEqual([["r", { fill: "rgba(255, 0, 0, 0.25)" }]])
  })

  it("draws none of a fill that appears while its curve stands at 0 or runs under it", () => {
    const [none, red] = Array.map(["none", "#ff0000"], (fill) => scene([rect("r", { paint: { fill } })]))
    const fillAt = (curve: Curve.Curve, ms: number) =>
      markOf(Transition.between(none!, red!, { duration: 100, curve }).sample(ms), "r")?.paint?.fill
    // Four steps, each at its end: 0 up to 25 ms, then a quarter. The other curve starts downwards.
    expect(fillAt(Curve.steps(4), 10)).toBe("none")
    expect(fillAt(Curve.steps(4), 30)).toBe("rgba(255, 0, 0, 0.25)")
    expect(fillAt(Curve.bezier(0.36, 0, 0.66, -0.56), 40)).toBe("none")
  })

  it("takes a key written as undefined like one that is left out", () => {
    const blank = {
      transform: undefined,
      label: undefined,
      stroke: undefined,
      dash: undefined,
      effect: undefined,
      opacity: undefined,
      parent: undefined,
      radius: undefined
    }
    const pose = { x: 4 }
    const clip = { _tag: "Rect" as const, x: 0, y: 0, width: 5, height: 5 }
    const made = (x: number, keys: object, more: Partial<Scene.Rect>) =>
      scene([rect("c", { ...keys, ...more, group: "g", x, paint: { ...keys, fill: "#ff0000" } })], {
        groups: [{ ...keys, id: "g" }]
      })
    const undefinedIn = { pose: { ...pose, rotate: undefined }, clip: { ...clip, radius: undefined } } as object
    const loose = [made(0, blank, undefinedIn), made(40, {}, undefinedIn)] as const
    const strict = [made(0, {}, { pose, clip }), made(40, {}, { pose, clip })] as const
    expect(Transition.between(...loose, linear).sample(50).marks).toStrictEqual(
      Transition.between(...strict, linear).sample(50).marks
    )
    expect(Morph.between(...loose, 0.5).marks).toStrictEqual(Morph.between(...strict, 0.5).marks)
    // At an end the mark is the scene's own but for such keys, whichever of its fields holds one.
    for (const own of [{ ...undefinedIn, clip }, { ...undefinedIn, pose }]) {
      expect(Morph.between(made(40, {}, own), strict[0], 0).marks).toStrictEqual(
        Morph.between(strict[1], strict[0], 0).marks
      )
    }
  })

  it("takes a key that one scene alone writes as undefined like one left out, in frames that are scenes", () => {
    // A mark that moves, a text whose words change, a mark that leaves and one that enters, in a group.
    const made = (blank: object, x: number, words: string, only: string): Scene.Scene => {
      const own = { ...blank, group: "g" }
      return scene([
        rect("card", { ...own, x, paint: { ...blank, fill: "#ff0000" } }),
        text("label", [words], { ...own, paint: { ...blank, fill: "#000000" } }),
        rect(only, { ...own, paint: { ...blank, fill: "#00ff00" } })
      ], { groups: [{ ...blank, id: "g" }] })
    }
    const pairOf = (blank: object) => [made(blank, 0, "Ready", "gone"), made(blank, 40, "Done", "new")] as const
    const [a, b] = pairOf({
      transform: undefined,
      clip: undefined,
      pose: undefined,
      label: undefined,
      stroke: undefined,
      dash: undefined,
      effect: undefined,
      opacity: undefined,
      parent: undefined,
      radius: undefined
    })
    const [x, y] = pairOf({})
    for (const [from, to] of [[a, b], [a, y], [x, b]] as const) {
      for (const t of [0.2, 0.5, 0.8]) {
        const frames = [
          [Transition.between(from, to, linear).sample(t * 100), Transition.between(x, y, linear).sample(t * 100)],
          [Morph.between(from, to, t), Morph.between(x, y, t)]
        ] as const
        for (const [got, want] of frames) {
          expect(got.marks).toStrictEqual(want.marks)
          expect(got.groups).toStrictEqual(want.groups)
          expect(isValidScene(got)).toBe(true)
        }
      }
    }
  })

  it("moves a mark as one when both scenes cut it to equal shapes", () => {
    const cut = (x: number) => scene([rect("r", { x, clip: { _tag: "Rect", x: 0, y: 0, width: 50, height: 50 } })])
    const mid = Transition.between(cut(0), cut(100), linear).sample(50)
    expect(Array.map(mid.marks, (m) => [m.id, isRect(m) ? m.x : -1])).toEqual([["r", 50]])
  })
})

describe("Transition: names, groups and the reduced form", () => {
  it("fades a mark that leaves where it was drawn: in front of what it covered, and under what covered it", () => {
    const marks = (...ids: ReadonlyArray<string>) => scene(Array.map(ids, (id) => rect(id)))
    const order = (from: Scene.Scene, to: Scene.Scene) => {
      const tr = Transition.between(from, to, linear)
      return Array.map(
        [tr, Transition.reduced(tr)],
        (way) => Array.map(way.sample(50).marks, (m) => (m.paint?.opacity === undefined ? m.id : `${m.id} fading`))
      )
    }
    const covered = ["ground", "card fading", "lid"]
    expect(order(marks("ground", "card", "lid"), marks("ground", "lid"))).toEqual([covered, covered])
    // Under all that stay when nothing that stays was under it, and over what now stands where it stood.
    const first = ["back fading", "ground", "card fading", "tag fading", "new fading", "lid"]
    expect(order(marks("back", "ground", "card", "tag", "lid"), marks("ground", "new", "lid"))).toEqual([first, first])
  })

  describe("when both scenes give one name to different things", () => {
    const gradient = (angle: number, first: string, last: string) => ({
      _tag: "LinearGradient" as const,
      angle,
      stops: [{ offset: 0, color: first }, { offset: 1, color: last }]
    })
    const shadow = (dx: number, dy: number, blur: number, color: string) => ({
      _tag: "Shadow" as const,
      dx,
      dy,
      blur,
      color
    })
    const from = scene(
      [
        rect("leave", { group: "child", paint: { fill: "grad", effect: ["glow"] } }),
        text("bare", ["Hello"]),
        rect("stay", { x: 0, group: "root" })
      ],
      {
        defs: {
          fills: { grad: gradient(0, "#000000", "#ffffff") },
          effects: { glow: shadow(0, 1, 2, "#000000") }
        },
        groups: [{ id: "root", transform: rotationMatrix(0, 0, 0), pose: { x: 5 } }, { id: "child", parent: "root" }],
        camera: rotationMatrix(0, 0, 0)
      }
    )
    const to = scene(
      [rect("stay", { x: 100, group: "root" }), rect("leave", { x: 50, role: "decoration" })],
      {
        palette: { text: { light: "#223344" } },
        defs: {
          fills: { grad: gradient(90, "#ff0000", "#0000ff") },
          effects: { glow: shadow(4, 4, 8, "#ff0000") }
        },
        groups: [{ id: "root", transform: rotationMatrix(0, 20, 0), pose: { x: 25 } }, { id: "child", parent: "root" }],
        camera: rotationMatrix(Math.PI / 2, 10, 20)
      }
    )
    const halfway = () => Transition.between(from, to, { ...linear, match: "part" }).sample(50)

    it("keeps the first scene's fills and effects under a name of their own", () => {
      const mid = halfway()
      expect(mid.defs?.fills?.["grad~from"]).toBeDefined()
      expect(mid.defs?.effects?.["glow~from"]).toBeDefined()
      expect(markOf(mid, "leave~1")?.paint?.effect).toEqual(["glow~from"])
      // A renamed fill is no colour, so the palette gets no entry for it.
      expect(Record.has(mid.palette, "grad~from")).toBe(false)
      expect(isValidScene(mid)).toBe(true)
    })

    it("moves a mark that leaves with the group it is in", () => {
      const mid = halfway()
      expect(Array.map(mid.groups ?? [], (g) => g.id)).toEqual(["root", "child"])
      expect(groupOf(mid, "root")?.pose).toEqual({ x: 15 })
      expect(groupOf(mid, "child")?.parent).toBe("root")
      expect(markOf(mid, "leave~1")?.group).toBe("child")
    })

    it("draws a leaving text without a fill in black when only the other scene names a text colour", () => {
      expect(markOf(halfway(), "bare")?.paint?.fill).toBe("#000000")
    })

    it("turns the camera without squeezing the drawing", () => {
      // Half way of a quarter turn and of the way to (10, 20). The mean of the two matrices is 0.71 times as big.
      const c = Math.SQRT1_2
      const { camera } = halfway()
      expect(camera).toBeDefined()
      for (const [i, want] of [c, c, -c, c, 5, 10].entries()) expect(camera?.[i], `entry ${i}`).toBeCloseTo(want, 9)
    })
  })

  it("keeps the effects of scenes that have no fills", () => {
    const glowing = (x: number) =>
      scene([rect("r", { x, paint: { fill: "#111111", effect: "glow" } })], {
        defs: { effects: { glow: { _tag: "Shadow", dx: 0, dy: 1, blur: 2, color: "#000000" } } }
      })
    expect(Transition.between(glowing(10), glowing(40), linear).sample(50).defs?.effects?.["glow"]).toBeDefined()
  })

  it("draws a group that is the same in both scenes once", () => {
    const grouped = (x: number) => scene([rect("r", { x, group: "g" })], { groups: [{ id: "g", pose: { x: 5 } }] })
    const mid = Transition.between(grouped(0), grouped(40), linear).sample(50)
    expect(mid.groups).toEqual([{ id: "g", pose: { x: 5 } }])
  })

  describe("in its reduced form", () => {
    const standing = (): ReadonlyArray<Scene.Mark> => [
      rect("r-same", { x: 0, y: 0, width: 20, height: 20, radius: 4 }),
      ellipse("e-same", { cx: 40, cy: 40, rx: 10, ry: 10 }),
      poly("p-same", [[0, 0], [10, 0], [10, 10]]),
      text("t-same", ["Still"], { x: 50, y: 50 }),
      icon("i-same", "dot", { x: 60, y: 60, size: 12 }),
      image("m-same", "pic.png", { x: 70, y: 70, width: 20, height: 20, focus: [0.5, 0.5] })
    ]
    const picture = (id: string, more?: Partial<Scene.Image>) =>
      image(id, "pic.png", { x: 10, y: 10, width: 20, height: 20, ...more })
    const unusable: Scene.Matrix = [globalThis.Number.NaN, 0, 0, 1, 0, 0]
    const from = scene(
      [
        ...standing(),
        picture("imgZero", { radius: 0 }),
        rect("moved", { x: 0 }),
        rect("turned", { pose: { rotate: 0 } }),
        rect("radDiff", { x: 0, radius: 0 }),
        picture("imgRad"),
        rect("nanTx", { transform: unusable })
      ],
      { groups: [{ id: "g", pose: { x: 0 } }] }
    )
    const to = scene(
      [
        ...standing(),
        picture("imgZero"),
        rect("moved", { x: 100 }),
        rect("turned", { pose: { rotate: 360 } }),
        rect("radDiff", { x: 0, radius: 8 }),
        picture("imgRad", { radius: 6 }),
        rect("nanTx", { transform: unusable })
      ],
      { groups: [{ id: "g", pose: { x: 80 } }] }
    )
    const full = Transition.between(from, to, { duration: 400 })
    const quarter = () => Transition.reduced(full, { fade: 100 }).sample(25)

    it("leaves a mark that is the same in both scenes as it is, whatever its kind", () => {
      const frame = quarter()
      for (const id of ["r-same", "e-same", "p-same", "t-same", "i-same", "m-same", "imgZero", "nanTx"]) {
        expect(markOf(frame, id)?.paint?.opacity ?? 1, id).toBe(1)
        expect(Array.filter(frame.marks, (m) => String.startsWith(m.id, id)), id).toHaveLength(1)
      }
    })

    it("fades a mark from its old place to its new one instead of moving it", () => {
      const frame = quarter()
      expect(markOf(frame, "moved")?.paint?.opacity).toBeCloseTo(0.25, 9)
      expect(markOf(frame, "moved~1")?.paint?.opacity).toBeCloseTo(0.75, 9)
      expect([markOf(frame, "turned~1")?.pose?.rotate, markOf(frame, "turned")?.pose?.rotate]).toEqual([0, 360])
      expect(groupOf(frame, "g")?.pose).toEqual({ x: 80 })
    })

    it("fades a mark whose corners changed", () => {
      const frame = quarter()
      for (const id of ["radDiff", "imgRad"]) expect(markOf(frame, `${id}~1`), id).toBeDefined()
    })

    it("fades a path that is filled by another rule", () => {
      const star = (fillRule: "nonzero" | "evenodd") =>
        scene([path("star", { contours: [{ points: [0, 0, 10, 0, 20, 0, 30, 30], closed: true }], fillRule })])
      const reduced = Transition.reduced(Transition.between(star("nonzero"), star("evenodd"), linear))
      expect(Array.map(reduced.sample(50).marks, (m) => m.id)).toEqual(["star~1", "star"])
    })

    it("lasts as long as the full one, and is at its end once the fade is over", () => {
      const reduced = pipe(full, Transition.reduced({ fade: 100 }))
      expect(reduced.durationMs).toBe(400)
      expect(reduced.sample(25)).toEqual(quarter())
      expect(reduced.sample(100)).toBe(to)
    })

    it("fades over 150 ms when it is told no time", () => {
      const reduced = Transition.reduced(full)
      expect(markOf(reduced.sample(75), "moved")?.paint?.opacity).toBeCloseTo(0.5, 9)
      expect(reduced.sample(149)).not.toBe(to)
      expect(reduced.sample(150)).toBe(to)
    })

    it("fades for no longer than the full one lasts", () => {
      const reduced = Transition.reduced(Transition.between(from, to, { duration: 60 }))
      expect(reduced.sample(30).marks.length).toBeGreaterThan(0)
      expect(reduced.sample(60)).toBe(to)
    })
  })

  it("keeps a text that comes in and one that goes readable while their card changes its colour", () => {
    const card = (fill: string, id: string, words: string, ink: string) =>
      scene([
        rect("card", { x: 0, y: 0, width: 200, height: 100, paint: { fill } }),
        text(id, [words], { x: 100, y: 50, paint: { fill: ink } })
      ])
    const mid = Transition.between(
      card("#000000", "exit", "Bye", "#ffffff"),
      card("#ffffff", "enter", "Hi", "#000000"),
      {
        ...linear,
        contrast: { min: 4.5, policy: "hold" }
      }
    ).sample(50)
    const under = resolveRgb(mid, markOf(mid, "card")?.paint?.fill)!
    for (const id of ["enter", "exit"]) {
      expect(wcagContrast(resolveRgb(mid, markOf(mid, id)?.paint?.fill)!, under, 1), id).toBeGreaterThanOrEqual(4.49)
    }
  })
})
