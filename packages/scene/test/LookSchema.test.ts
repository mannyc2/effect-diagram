/**
 * What a look read from outside may set: each of its numbers up to both ends of its range, as the fields' docs give
 * them, and nothing past them, so no override can ask for text nobody can read or a line as wide as the page.
 */
import * as Look from "@effect-diagram/scene/Look"
import { describe, expect, it } from "@effect/vitest"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Schema from "effect/Schema"

const decode = Schema.decodeUnknownOption(Look.OverrideSchema)
const reads = (override: unknown): boolean => Option.isSome(decode(override))

type Range = readonly [name: string, at: (v: number) => object, least: number, most: number]

const METRICS: ReadonlyArray<Range> = [
  ["the font's size", (size) => ({ font: { size } }), 11, 48],
  ["the font's weight", (weight) => ({ font: { weight } }), 100, 900],
  ["the font's line height", (lineHeight) => ({ font: { lineHeight } }), 1, 2.5],
  ["the code font's size", (size) => ({ mono: { size } }), 11, 48],
  ["a text size", (size) => ({ type: { body: { size, line: 20, weight: 400 } } }), 11, 48],
  ["a text size's line", (line) => ({ type: { title: { size: 20, line, weight: 400 } } }), 11, 96],
  ["a text size's weight", (weight) => ({ type: { label: { size: 14, line: 20, weight } } }), 100, 900],
  ["the grid", (grid) => ({ space: { grid } }), 1, 16],
  ["a node's padding, first", (v) => ({ space: { nodePadding: [v, 1] } }), 0, 64],
  ["a node's padding, second", (v) => ({ space: { nodePadding: [1, v] } }), 0, 64],
  ["a group's padding", (groupPadding) => ({ space: { groupPadding } }), 0, 64],
  ["the wide margin", (wide) => ({ space: { margin: { wide, narrow: 1 } } }), 0, 64],
  ["the narrow margin", (narrow) => ({ space: { margin: { wide: 1, narrow } } }), 0, 64],
  ["the grid's stroke", (grid) => ({ stroke: { grid } }), 0.5, 8],
  ["a border's stroke", (border) => ({ stroke: { border } }), 0.5, 8],
  ["an edge's stroke", (edge) => ({ stroke: { edge } }), 0.5, 8],
  ["the stroke that stands out", (emphasis) => ({ stroke: { emphasis } }), 0.5, 8],
  ["a node's corners", (node) => ({ radius: { node } }), 0, 64],
  ["a group's corners", (group) => ({ radius: { group } }), 0, 64],
  ["a bar's corners", (bar) => ({ radius: { bar } }), 0, 64],
  ["an arrowhead's length", (lengthPerStroke) => ({ arrowhead: { lengthPerStroke } }), 1, 16],
  ["an arrowhead's half width", (halfWidthPerStroke) => ({ arrowhead: { halfWidthPerStroke } }), 0.5, 8],
  ["a label's width", (wrap) => ({ label: { wrap } }), 4, 80],
  ["the text floor", (minText) => ({ minText }), 11, 32],
  ["a type's greatest width", (gantt) => ({ maxWidth: { gantt } }), 320, 4096],
  ["the width drawn when none is given", (readingWidth) => ({ readingWidth }), 320, 4096]
]

const curve = (_tag: string, fields: object) => ({ motion: { easing: { _tag, ...fields } } })
const pose = (fields: object) => ({ motion: { reveal: { _tag: "Pose", ...fields } } })
const spring = (fields: object) => curve("Spring", { frequency: 1, damping: 1, ...fields })
const physics = (fields: object) => curve("SpringPhysics", { stiffness: 1, damping: 1, ...fields })

const OTHERS: ReadonlyArray<Range> = [
  ["a line end's size", (size) => ({ markers: { dot: { path: "M0 0L1 0.5", size } } }), 1, 16],
  ["a transition's length", (duration) => ({ motion: { duration } }), 0, 10_000],
  ["a Bezier's first x", (x) => curve("Bezier", { points: [x, 0, 1, 1] }), 0, 1],
  ["a Bezier's first y", (y) => curve("Bezier", { points: [0, y, 1, 1] }), -4, 4],
  ["a Bezier's second x", (x) => curve("Bezier", { points: [0, 0, x, 1] }), 0, 1],
  ["a Bezier's second y", (y) => curve("Bezier", { points: [0, 0, 1, y] }), -4, 4],
  ["a spring's frequency", (frequency) => spring({ frequency }), 0.05, 50],
  ["a spring's damping ratio", (damping) => spring({ damping }), 0, 4],
  ["a spring's speed", (velocity) => spring({ velocity }), -500, 500],
  ["a spring's stiffness", (stiffness) => physics({ stiffness }), 0.01, 100_000],
  ["a spring's damping", (damping) => physics({ damping }), 0, 10_000],
  ["a spring's mass", (mass) => physics({ mass }), 0.001, 1000],
  ["a spring's speed, by its physics", (velocity) => physics({ velocity }), -500, 500],
  ["how far across a pose starts", (x) => pose({ from: { x } }), -10_000, 10_000],
  ["how far down a pose starts", (y) => pose({ from: { y } }), -10_000, 10_000],
  ["a pose's scale", (scale) => pose({ from: { scale } }), -64, 64],
  ["a pose's scale across", (v) => pose({ from: { scale: [v, 1] } }), -64, 64],
  ["a pose's scale down", (v) => pose({ from: { scale: [1, v] } }), -64, 64],
  ["a pose's turn", (rotate) => pose({ from: { rotate } }), -3600, 3600],
  ["a pose's skew across", (v) => pose({ from: { skew: [v, 0] } }), -89, 89],
  ["a pose's skew down", (v) => pose({ from: { skew: [0, v] } }), -89, 89],
  ["a pose's origin as shares, across", (v) => pose({ from: { origin: [v, 0] } }), -4, 4],
  ["a pose's origin as shares, down", (v) => pose({ from: { origin: [0, v] } }), -4, 4],
  ["a pose's origin as a point, across", (x) => pose({ from: { origin: { x, y: 0 } } }), -10_000, 10_000],
  ["a pose's origin as a point, down", (y) => pose({ from: { origin: { x: 0, y } } }), -10_000, 10_000],
  ["a pose's opacity", (opacity) => pose({ opacity }), 0, 1],
  ["a pose's blur", (blur) => pose({ blur }), 0, 128],
  ["a pose's fade", (fade) => pose({ fade }), 0, 1]
]

const holds = (at: (v: number) => object, least: number, most: number) => {
  for (const v of [least, most]) expect(reads(at(v)), `${v}`).toBe(true)
  for (const v of [least - 0.0001, most + 0.0001, NaN]) expect(reads(at(v)), `${v}`).toBe(false)
}

describe("an override's metrics", () => {
  for (const [name, at, least, most] of METRICS) {
    it(`takes ${name} from ${least} to ${most}`, () => {
      holds((v) => ({ metrics: at(v) }), least, most)
    })
  }

  it("takes a label's lines as a whole number from 1 to 20", () => {
    const lines = (maxLines: number) => reads({ metrics: { label: { maxLines } } })
    for (const v of [1, 2, 20]) expect(lines(v), `${v}`).toBe(true)
    for (const v of [0, 1.5, 21]) expect(lines(v), `${v}`).toBe(false)
  })

  it("takes a density and a curve by the names they have, and no other", () => {
    for (const density of ["compact", "regular", "airy"]) expect(reads({ metrics: { density } }), density).toBe(true)
    for (const line of ["curved", "orthogonal", "straight"]) {
      expect(reads({ metrics: { curve: line } }), line).toBe(true)
    }
    expect(reads({ metrics: { density: "tight" } })).toBe(false)
    expect(reads({ metrics: { curve: "wavy" } })).toBe(false)
  })
})

describe("an override's line ends and motion", () => {
  for (const [name, at, least, most] of OTHERS) {
    it(`takes ${name} from ${least} to ${most}`, () => {
      holds(at, least, most)
    })
  }

  it("takes steps as a whole number from 1 to 1000", () => {
    const steps = (count: number) => reads(curve("Steps", { count }))
    for (const v of [1, 2, 1000]) expect(steps(v), `${v}`).toBe(true)
    for (const v of [0, 1.5, 1001]) expect(steps(v), `${v}`).toBe(false)
    expect(reads(curve("Steps", { count: 2, jump: "both" }))).toBe(true)
    expect(reads(curve("Steps", { count: 2, jump: "never" }))).toBe(false)
  })
})

describe("an override's rules", () => {
  const set = (style: object) => reads({ rules: [{ when: { role: "node" }, set: style }] })

  it("set text in a weight of 400, 500, 600 or 700", () => {
    for (const weight of [400, 500, 600, 700]) expect(set({ weight }), `${weight}`).toBe(true)
    for (const weight of [401, 499, 601, 701, 300, "bold"]) expect(set({ weight }), `${weight}`).toBe(false)
  })

  it("set a stroke by its token or in px, however wide, but not by a number that is none", () => {
    for (const strokeWidth of ["edge", 0, 2, 1e6]) expect(set({ strokeWidth }), `${strokeWidth}`).toBe(true)
    for (const strokeWidth of ["thick", NaN, Infinity]) expect(set({ strokeWidth }), `${strokeWidth}`).toBe(false)
  })
})

describe("what is made up from the schemas", () => {
  const drawn = { count: 400, size: 8, seed: 1 }

  /** Every number some of these set, all of them within the ends given. */
  const within = (vs: ReadonlyArray<number | string | undefined>, minimum: number, maximum: number) => {
    const numbers = Array.filter(vs, Predicate.isNumber)
    expect(numbers.length).toBeGreaterThan(20)
    expect(Array.filter(numbers, (v) => !Number.between(v, { minimum, maximum }))).toEqual([])
  }

  it.effect("sets strokes to 8 px, dashes to 16 and opacity from 0 to 1, though a rule may set any number", () =>
    Effect.gen(function*() {
      const styles = yield* Arbitrary.sampleEffect(Arbitrary.schema(Look.StyleSchema), drawn)
      within(Array.map(styles, (s) => s.strokeWidth), 0, 8)
      within(Array.flatMap(styles, (s) => s.dash ?? []), 0, 16)
      within(Array.map(styles, (s) => s.opacity), 0, 1)
    }))

  it.effect("keeps text at 12 px or more and its floor at 12 or less, so none falls under a floor", () =>
    Effect.gen(function*() {
      const overrides = yield* Arbitrary.sampleEffect(Arbitrary.schema(Look.OverrideSchema), drawn)
      within(Array.map(overrides, ({ metrics }) => metrics?.minText), 11, 12)
      const sizes = ({ metrics }: Look.Override) => [
        metrics?.font?.size,
        metrics?.mono?.size,
        ...Array.map(["caption", "body", "label", "heading", "title"] as const, (step) => metrics?.type?.[step]?.size)
      ]
      within(Array.flatMap(overrides, sizes), 12, 48)
    }))
})
