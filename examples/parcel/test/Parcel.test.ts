/**
 * Parcel as a diagram type: its rest state passes the type's own check and draws through the library's pipeline with
 * no problem; it draws the same twice; every mark names its part; its named points go where its place puts them,
 * and its mittens sit at its side points; and the box stands alone without them.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Camera from "effect-diagram/Camera"
import * as Diagram from "effect-diagram/Diagram"
import * as Part from "effect-diagram/Part"
import * as Scene from "effect-diagram/Scene"
import * as Svg from "effect-diagram/Svg"
import * as Testing from "effect-diagram/testing/text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Body from "../src/Body.ts"
import * as Drawing from "../src/Drawing.ts"
import * as Mitten from "../src/Mitten.ts"
import * as Parcel from "../src/Parcel.ts"

const rest = Parcel.Parcel.guide.example
const decodeNumbers = Schema.decodeUnknownEffect(Body.Numbers)

/** Every number of a record set to `value`, or with `sign` -1 to `-value` where its key's length is odd. */
const every = (at: unknown, value: number, sign: number, key = ""): unknown => {
  if (Predicate.isObject(at)) return Record.map(at, (inner, k) => every(inner, value, sign, k))
  if (typeof at !== "number") return at
  return sign < 0 && key.length % 2 === 1 ? -value : value
}

/** Parcel at rest, placed: feet at a point of the page, scaled and turned about them. */
const at = (place: Camera.Placement, mittens = true): Parcel.State => ({ ...rest, place, mittens })

/** The box of the marks a test picks, on the page: each mark through its group's map. */
const boxOf = (scene: Scene.Scene, keep: (mark: Scene.Mark) => boolean) => Scene.boundsOf(Scene.filter(scene, keep))

const middleOf = (
  box: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
) => ({
  x: box.x + box.width / 2,
  y: box.y + box.height / 2
})

const near = (a: Scene.Point, b: Scene.Point, within: number) =>
  expect(Math.hypot(a.x - b.x, a.y - b.y), `${a.x}, ${a.y} against ${b.x}, ${b.y}`).toBeLessThanOrEqual(within)

describe("Parcel", () => {
  it("passes its own check at rest, and so does its mitten", () => {
    expect(Result.isSuccess(Diagram.check(Parcel.Parcel, rest))).toBe(true)
    expect(Diagram.problems(Parcel.Parcel, rest)).toEqual([])
    expect(Result.isSuccess(Diagram.check(Mitten.Mitten, Mitten.Mitten.guide.example))).toBe(true)
    expect(Diagram.problems(Mitten.Mitten, Mitten.Mitten.guide.example)).toEqual([])
  })

  it("takes a pose's numbers past the kit's ranges, and refuses a build or a place past its own", () => {
    const pounded = { ...rest, numbers: { ...rest.numbers, body: { ...rest.numbers.body, squash: 0.62, lean: -40 } } }
    expect(Result.isSuccess(Diagram.check(Parcel.Parcel, pounded))).toBe(true)
    const wide = { ...rest, build: { ...rest.build, body: { ...rest.build.body, w: 2 } } }
    expect(Result.isFailure(Diagram.check(Parcel.Parcel, wide))).toBe(true)
    expect(Result.isFailure(Diagram.check(Parcel.Parcel, { ...rest, place: { ...rest.place, scale: 0 } }))).toBe(true)
  })

  it("draws a pose's numbers past the kit's ranges as far as they have a picture", () => {
    const posed = (numbers: Body.Numbers) => Parcel.draw({ ...rest, numbers })
    const body = (squash: number) => posed({ ...rest.numbers, body: { ...rest.numbers.body, squash } })
    const boxed = (scene: Scene.Scene) => boxOf(scene, (mark) => mark.part === "body" || /^box\//.test(mark.part ?? ""))
    // A pound's squash of 0.62 draws the box lower and wider than the kit's least, 0.7.
    const kit = boxed(body(0.7))
    const pound = boxed(body(0.62))
    expect(pound.height).toBeLessThan(kit.height)
    expect(pound.width).toBeGreaterThan(kit.width)
    // An eye, the mouth or a flap rung past shut is drawn shut.
    const n = rest.numbers
    const eye = (open: number) => posed({ ...n, eyes: { ...n.eyes, left: { open } } })
    expect(eye(-0.2)).toEqual(eye(0))
    const mouth = (open: number) => posed({ ...n, mouth: { ...n.mouth, open } })
    expect(mouth(-0.1)).toEqual(mouth(0))
    const flap = (open: number) => posed({ ...n, flaps: { ...n.flaps, left: { open } } })
    expect(flap(-8)).toEqual(flap(0))
    // A mitten shrunk past nothing is gone, and its points stay.
    const shrunk = posed({ ...n, hands: { ...n.hands, left: { ...n.hands.left, scale: -0.1 } } })
    expect(Array.filter(shrunk.marks, (mark) => (mark.parts ?? []).includes("hands.left"))).toEqual([])
    expect(Record.keys(shrunk.points)).toContain("hands.left/center")
  })

  it.effect("draws any finite numbers, each at its farthest, to finite marks", () =>
    Effect.gen(function*() {
      for (const value of [Number.MAX_VALUE, 1e6, 1e-300, Number.MIN_VALUE, 0, -1e-300, -1e6, -Number.MAX_VALUE]) {
        for (
          const numbers of [
            yield* decodeNumbers(every(Body.rest, value, 1)),
            yield* decodeNumbers(every(Body.rest, value, -1))
          ]
        ) {
          for (const mittens of [true, false]) {
            const scene = Parcel.draw({ ...rest, numbers, mittens })
            const written = Svg.write(scene)
            expect(written, `${value}`).not.toMatch(/NaN|Infinity/)
            for (const mark of scene.marks) expect(mark.paint?.opacity ?? 1, mark.id).toBeGreaterThanOrEqual(0)
            for (const p of Record.values(scene.points)) expect(Number.isFinite(p.x + p.y), `${value}`).toBe(true)
          }
          const mitten = Mitten.draw(Mitten.fromHand(Body.build, "right", numbers.hands.right))
          expect(Svg.write(mitten), `${value}`).not.toMatch(/NaN|Infinity/)
        }
      }
    }))

  it.effect("draws at rest through the library's pipeline with no problem", () =>
    Effect.gen(function*() {
      const drawn = yield* Diagram.draw(Parcel.Parcel, rest)
      expect(drawn.problems).toEqual([])
      expect(drawn.scene.marks.length).toBeGreaterThan(30)
    }).pipe(Effect.provide(Testing.fixedText())))

  it("draws the same scene twice", () => {
    const placed = at({ x: 312.5, y: 480, scale: 0.85, rotate: 30 })
    expect(Parcel.draw(placed)).toEqual(Parcel.draw(placed))
    expect(Svg.write(Parcel.draw(placed))).toBe(Svg.write(Parcel.draw(placed)))
  })

  it("tags every mark with its part: the box's, its face's and its mittens', each a part a drag can press", () => {
    const scene = Parcel.draw(rest)
    expect(Array.filter(scene.marks, (mark) => mark.part === undefined || mark.part === "")).toEqual([])
    // A mark a pointer can press is tagged with a `collection/id` key, which a drag presses (DESIGN-3 §10).
    const pressed = Array.filter(scene.marks, (mark) => mark.role !== "decoration")
    expect(Array.filter(pressed, (mark) => Option.isNone(Part.fromKey(mark.part ?? "")))).toEqual([])
    const parts = new Set(Array.flatMap(scene.marks, (mark) => [mark.part ?? "", ...(mark.parts ?? [])]))
    for (const part of ["body", "box/front", "box/right", "box/top", "flaps/left", "flaps/right", "postage"]) {
      expect(parts.has(part), part).toBe(true)
    }
    for (const part of ["face", "eyes/left", "eyes/right", "brows/left", "brows/right", "face/mouth"]) {
      expect(parts.has(part), part).toBe(true)
    }
    for (const part of ["mitten", "hands/left", "hands/right"]) {
      expect(parts.has(part), part).toBe(true)
    }
    // The face's marks are the face's as well as their own.
    const faces = Array.filter(scene.marks, (mark) => /^(eyes|brows|face)\//.test(mark.part ?? ""))
    expect(Array.every(faces, (mark) => (mark.parts ?? []).includes("face"))).toBe(true)
  })

  it("stands its feet at its place, and turns and scales its named points about them", () => {
    const home = Parcel.draw(at({ x: 0, y: 0, scale: 1, rotate: 0 })).points
    const placed = Parcel.draw(at({ x: 300, y: 200, scale: 0.5, rotate: 90 })).points
    near(placed["feet"] ?? { x: NaN, y: NaN }, { x: 300, y: 200 }, 1e-9)
    // Turned 90° clockwise and halved about the feet: (x, y) from the feet goes to (-y, x) / 2.
    for (const [name, p] of Record.toEntries(home)) {
      near(placed[name] ?? { x: NaN, y: NaN }, { x: 300 - p.y / 2, y: 200 + p.x / 2 }, 1e-6)
    }
  })

  it("names the points a holder and a script need", () => {
    const points = Record.keys(Parcel.draw(rest).points)
    for (
      const name of ["feet", "base", "middle", "top", "eyes", "hands.left", "hands.right", "corners.top.frontLeft"]
    ) {
      expect(points, name).toContain(name)
    }
    expect(points).toContain("hands.right/tip")
  })

  it("wears a mitten at each side point, its palm's middle on the point", () => {
    for (const rotate of [0, 30, -135]) {
      const scene = Parcel.draw(at({ x: 640, y: 420, scale: 0.85, rotate }))
      for (const side of ["left", "right"] as const) {
        const point = scene.points[`hands.${side}`] ?? { x: NaN, y: NaN }
        near(scene.points[`hands.${side}/center`] ?? { x: NaN, y: NaN }, point, 1e-6)
        near(middleOf(boxOf(scene, (mark) => mark.id === `hands.${side}/palm`)), point, 0.05)
      }
    }
  })

  it("draws the box alone without its mittens, the same box it draws with them", () => {
    const place = { x: 640, y: 420, scale: 0.85, rotate: 12 }
    const bare = Parcel.draw(at(place, false))
    const worn = Parcel.draw(at(place, true))
    const isMitten = (mark: Scene.Mark) => (mark.parts ?? []).includes("mitten")
    expect(Array.filter(bare.marks, isMitten)).toEqual([])
    expect(Array.filter(worn.marks, (mark) => !isMitten(mark))).toEqual(bare.marks)
    expect(bare).toEqual(Drawing.draw({ build: Body.build, numbers: Body.rest, place, look: "house" }))
  })

  it("casts a shadow on a surface only when it has one, fainter the higher it is over it", () => {
    const shadowOf = (scene: Scene.Scene) => Array.filter(scene.marks, (mark) => mark.part === "shadow")
    expect(shadowOf(Parcel.draw(rest))).toEqual([])
    const low = shadowOf(Parcel.draw({ ...rest, shadow: { surface: rest.place.y } }))
    const high = shadowOf(Parcel.draw({ ...rest, shadow: { surface: rest.place.y + 120 } }))
    expect([low.length, high.length]).toEqual([1, 1])
    expect(high[0]?.paint?.opacity ?? 1).toBeLessThan(low[0]?.paint?.opacity ?? 0)
  })

  /**
   * An eye shows its pupil and its glint by its openness. The pupil showed over 0.08 to 0.2 alone, the glint over 0.2
   * to 0.4, each 1 over its band's width as fast as the openness moves (8.3 and 5 times), so dragging an eye toward a
   * wink, a 1.39 px step moving the openness 0.12, faded the glint 0.6 at once, and behind it the pupil a third.
   * Graded in and out at its band's edges each moves one for one with the openness, half shown at its band's middle
   * as before (the pupil at 0.14, the glint at 0.3), a quadratic over the last 0.2 at each end taking it to none 0.6
   * under its middle and all 0.6 over, so nothing kinks: over 0 to 1.15 by 0.01 the steepest step of either is 0.01.
   * The pupil shows 0.36 shut (0), 0.4 at a wink's 0.04, 0.56 at 0.2, 0.86 at 0.5, 0.5 + 0.5 - 0.14² / 0.4 = 0.951
   * at 0.6, and all from 0.74; the glint 0.24 at 0.04, 0.45 at 0.25, 0.55 at 0.35, 1 - 0.1² / 0.4 = 0.975 at 0.8 (eyes
   * crossed), and all from 0.9, at rest (1) and wide (1.15) as before.
   */
  it(
    "grades an eye's pupil and glint with its openness: never faster than the openness, half shown at each band's middle as before, whole at rest",
    () => {
      const shown = (id: "pupil" | "glint", open: number) => {
        const n = rest.numbers
        const scene = Parcel.draw({ ...rest, numbers: { ...n, eyes: { ...n.eyes, right: { open } } } })
        const mark = Array.findFirst(scene.marks, (m) => m.id === `eye.right.${id}`)
        return Option.match(mark, { onNone: () => 0, onSome: (m) => m.paint?.opacity ?? 1 })
      }
      for (const id of ["pupil", "glint"] as const) {
        const shares = Array.makeBy(116, (i) => shown(id, i / 100))
        const steps = Array.map(Array.zip(shares, Array.drop(shares, 1)), ([a, b]) => Math.abs(b - a))
        expect(Array.reduce(steps, 0, (most, s) => Math.max(most, s)), id).toBeCloseTo(0.01, 9)
      }
      const want = {
        pupil: [[0, 0.36], [0.04, 0.4], [0.14, 0.5], [0.2, 0.56], [0.5, 0.86], [0.6, 0.951], [0.74, 1], [1, 1]],
        glint: [[0.04, 0.24], [0.25, 0.45], [0.3, 0.5], [0.35, 0.55], [0.8, 0.975], [0.9, 1], [1, 1], [1.15, 1]]
      } as const
      for (const id of ["pupil", "glint"] as const) {
        for (const [open, share] of want[id]) expect(shown(id, open), `${id} ${open}`).toBeCloseTo(share, 9)
      }
    }
  )

  it("says what it is doing", () => {
    expect(Diagram.describe(Parcel.Parcel, rest)).toContain("Its eyes are open")
    expect(Diagram.describe(Parcel.Parcel, { ...rest, mittens: false })).toContain("It wears no mittens.")
  })
})
