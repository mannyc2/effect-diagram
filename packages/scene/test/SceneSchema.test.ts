/**
 * What a scene read from outside may say: each number of its fills and effects up to both ends of its range, as the
 * fields' docs give them, and nothing past them; a pattern's path that is a path and no more; and a drawing's own
 * numbers as they are, for `lint` to report.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as String from "effect/String"

/** A scene as JSON holds one: no brand, and no width given. */
const bare = {
  type: "flowchart",
  width: 100,
  height: 50,
  marks: [],
  title: "",
  description: "",
  provisional: false,
  fit: { form: "wide", tried: [], needed: 100, scale: 1, smallestText: 12, changes: [], problems: [] },
  look: "standard",
  palette: {},
  engine: "none",
  layout: [],
  points: {}
}
const plate = { _tag: "Rect", id: "a", role: "node", x: 0, y: 0, width: 10, height: 10 }
const words = {
  _tag: "Text",
  id: "t",
  role: "label",
  x: 0,
  y: 10,
  lines: ["one", "two"],
  widths: [20, 18],
  font: { family: "Geist", size: 12 },
  anchor: "start"
}

const decode = Schema.decodeUnknownOption(Scene.Schema)
const encode = Schema.encodeEffect(Scene.Schema)
const reads = (more: object): boolean => Option.isSome(decode({ ...bare, ...more }))
const draws = (more: object): boolean => reads({ marks: [{ ...plate, ...more }] })

type Range = readonly [name: string, at: (v: number) => object, least: number, most: number]

const fill = (_tag: string, fields: object) => ({ fills: { f: { _tag, ...fields } } })
const effect = (_tag: string, fields: object) => ({ effects: { e: { _tag, ...fields } } })
const stops = [{ offset: 0, color: "red" }]
const linear = (stop: object) => fill("LinearGradient", { angle: 0, stops: [{ ...stops[0], ...stop }] })
const radial = (fields: object) => fill("RadialGradient", { stops, ...fields })
const pattern = (fields: object) => fill("Pattern", { kind: "dots", size: 8, color: "red", ...fields })
const cast = { dx: 0, dy: 0, blur: 0, color: "red" }
const shadow = (fields: object) => effect("Shadow", { ...cast, ...fields })
const sticker = (fields: object) => effect("Sticker", { width: 4, color: "white", ...fields })
const stuck = (fields: object) => sticker({ shadow: { ...cast, ...fields } })
const glow = (fields: object) => effect("Glow", { blur: 4, color: "red", ...fields })
const grain = (fields: object) => effect("Grain", { amount: 0.5, ...fields })

const RANGES: ReadonlyArray<Range> = [
  ["a gradient's angle", (angle) => fill("LinearGradient", { angle, stops }), -360, 360],
  ["a stop's place", (offset) => linear({ offset }), 0, 1],
  ["a stop's opacity", (opacity) => linear({ opacity }), 0, 1],
  ["a round gradient's middle, across", (cx) => radial({ cx }), -1, 2],
  ["a round gradient's middle, down", (cy) => radial({ cy }), -1, 2],
  ["a round gradient's radius", (r) => radial({ r }), 0, 2],
  ["a pattern's tile", (size) => pattern({ size }), 1, 256],
  ["a pattern's stroke", (strokeWidth) => pattern({ strokeWidth }), 0, 64],
  ["a pattern's angle", (angle) => pattern({ angle }), -360, 360],
  ["a pattern's opacity", (opacity) => pattern({ opacity }), 0, 1],
  ["how far across a shadow falls", (dx) => shadow({ dx }), -256, 256],
  ["how far down a shadow falls", (dy) => shadow({ dy }), -256, 256],
  ["a shadow's blur", (blur) => shadow({ blur }), 0, 128],
  ["a shadow's spread", (spread) => shadow({ spread }), 0, 64],
  ["a shadow's opacity", (opacity) => shadow({ opacity }), 0, 1],
  ["a sticker's outline", (width) => sticker({ width }), 0, 64],
  ["how far across a sticker's shadow falls", (dx) => stuck({ dx }), -256, 256],
  ["a sticker's shadow's blur", (blur) => stuck({ blur }), 0, 128],
  ["a glow's blur", (blur) => glow({ blur }), 0, 128],
  ["a glow's opacity", (opacity) => glow({ opacity }), 0, 1],
  ["a blur's radius", (radius) => effect("Blur", { radius }), 0, 128],
  ["how much grain there is", (amount) => grain({ amount }), 0, 1],
  ["a speck's size", (size) => grain({ size }), 0.25, 64]
]

describe("a scene's fills and effects", () => {
  for (const [name, at, least, most] of RANGES) {
    it(`take ${name} from ${least} to ${most}`, () => {
      for (const v of [least, most]) expect(reads({ defs: at(v) }), `${v}`).toBe(true)
      for (const v of [least - 0.0001, most + 0.0001, NaN]) expect(reads({ defs: at(v) }), `${v}`).toBe(false)
    })
  }

  it("take grain's seed as a whole number from 0 to the largest of 31 bits", () => {
    for (const seed of [0, 7, 2 ** 31 - 1]) expect(reads({ defs: grain({ seed }) }), `${seed}`).toBe(true)
    for (const seed of [-1, 0.5, 2 ** 31]) expect(reads({ defs: grain({ seed }) }), `${seed}`).toBe(false)
  })

  it("take 1 to 16 stops", () => {
    const of = (n: number) => reads({ defs: radial({ stops: Array.take(Array.replicate(stops[0], 20), n) }) })
    expect(Array.map([0, 1, 2, 16, 17], of)).toEqual([false, true, true, true, false])
  })

  it("take a pattern's own path when it is commands and numbers, up to 4096 characters", () => {
    const drawn = (path: string) => reads({ defs: pattern({ kind: "custom", path }) })
    for (const path of ["", "M0 0L1,0.5 -1e+2 3z", "m0 0h4v4a1 1 0 0 1 2 2"]) expect(drawn(path), path).toBe(true)
    for (const path of ["M0 0\"/><script>", "url(#a)", "M0 0;", "<path/>", "M0 0B1 1"]) {
      expect(drawn(path), path).toBe(false)
    }
    expect(drawn(String.repeat(4096)("0"))).toBe(true)
    expect(drawn(String.repeat(4097)("0"))).toBe(false)
  })

  it("take the names they have, and no other", () => {
    for (const kind of ["dots", "grid", "hatch", "cross", "stripes", "custom"]) {
      expect(reads({ defs: pattern({ kind }) }), kind).toBe(true)
    }
    expect(reads({ defs: pattern({ kind: "waves" }) })).toBe(false)
    expect(reads({ defs: effect("Sparkle", {}) })).toBe(false)
    expect(reads({ defs: fill("ConicGradient", { angle: 0, stops }) })).toBe(false)
    for (const blend of ["normal", "multiply", "screen", "overlay", "soft-light"]) {
      expect(draws({ paint: { blend } }), blend).toBe(true)
      expect(reads({ groups: [{ id: "g", blend }] }), blend).toBe(true)
    }
    expect(draws({ paint: { blend: "darken" } })).toBe(false)
  })
})

describe("a scene's marks", () => {
  it("are of the kinds and the roles there are", () => {
    expect(draws({})).toBe(true)
    expect(draws({ _tag: "Star" })).toBe(false)
    expect(draws({ role: "axis" })).toBe(true)
    expect(draws({ role: "bar" })).toBe(false)
    expect(draws({ id: undefined })).toBe(false)
  })

  it("are words with a width for each line", () => {
    const said = (more: object) => reads({ marks: [{ ...words, ...more }] })
    expect(said({})).toBe(true)
    expect(said({ lines: [], widths: [] })).toBe(true)
    expect(said({ widths: [20] })).toBe(false)
    expect(said({ widths: [20, 18, 16] })).toBe(false)
  })

  it("keep a number that is none, for lint to report", () => {
    const odd = { marks: [{ ...plate, x: NaN, width: Infinity }], camera: [1, 0, 0, 1, NaN, 0] }
    const scene = Option.getOrThrow(decode({ ...bare, ...odd }))
    expect(scene.marks[0]).toEqual({ ...plate, x: NaN, width: Infinity })
    expect(scene.camera).toEqual([1, 0, 0, 1, NaN, 0])
  })
})

describe("a scene read from JSON", () => {
  it("is a scene, though JSON holds no brand, and nobody gave it a width where none is said", () => {
    const scene = Option.getOrThrow(decode(bare))
    expect(Scene.isScene(bare)).toBe(false)
    expect(Scene.isScene(scene)).toBe(true)
    expect(scene.fit).toEqual({ ...bare.fit, given: undefined })
  })

  it.effect("is written as it was: no brand, and no key for what is undefined", () =>
    Effect.gen(function*() {
      const given = { ...bare, fit: { ...bare.fit, given: 640 } }
      const scene = Option.getOrThrow(decode({ ...given, marks: [plate] }))
      const unsaid = {
        ...scene,
        camera: undefined,
        groups: undefined,
        marks: Array.map(scene.marks, (m) => ({ ...m, part: undefined, paint: undefined }))
      }
      expect(yield* encode(unsaid)).toStrictEqual({ ...given, marks: [plate] })
    }))
})
