/**
 * Parcel's numbers: the parcel cast's build and rest, read from and written to the kit's own form (the hero-v3 track's
 * flat records of dotted keys, in radians), the build held to the kit's ranges and a pose's numbers to none, the
 * angles blending the short way round and the numbers a pose adds to adding.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Mix from "effect-diagram/Mix"
import * as Pose from "effect-diagram/Pose"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as SchemaAST from "effect/SchemaAST"
import * as Body from "../src/Body.ts"
import build from "./fixtures/build.json" with { type: "json" }
import frame from "./fixtures/hero-v3-127.json" with { type: "json" }
import rest from "./fixtures/rest.json" with { type: "json" }

const decodeBuild = Schema.decodeUnknownEffect(Body.KitBuild)
const encodeBuild = Schema.encodeEffect(Body.KitBuild)
const decodeNumbers = Schema.decodeUnknownEffect(Body.KitNumbers)
const encodeNumbers = Schema.encodeEffect(Body.KitNumbers)
const isNumbers = Schema.is(Body.Numbers)
const isBuild = Schema.is(Body.Build)

/** A path of keys as the kit wrote it: `hands.left.turn`. */
const dotted = (path: ReadonlyArray<PropertyKey>): string =>
  Array.join(Array.map(path, (key) => (typeof key === "symbol" ? (key.description ?? "") : `${key}`)), ".")

/** A record with a value set at a path, as the numbers nest. */
const setAt = (at: unknown, path: ReadonlyArray<PropertyKey>, value: number): unknown => {
  const [head, ...tail] = path
  if (head === undefined || !Predicate.isObject(at)) return value
  return { ...at, [head]: setAt(Reflect.get(at, head), tail, value) }
}

/** Each number's description, by its dotted key, from a struct's AST. */
const descriptions = (ast: SchemaAST.AST, key: string): ReadonlyArray<readonly [string, string]> =>
  SchemaAST.isObjects(ast)
    ? Array.flatMap(
      ast.propertySignatures,
      (p) => descriptions(p.type, key === "" ? dotted([p.name]) : `${key}.${dotted([p.name])}`)
    )
    : [[key, SchemaAST.resolveDescription(ast) ?? ""]]

/** The numbers' keys that blend as angles, the short way round. */
const ANGLES = [
  "body.lean",
  "body.turn",
  "body.nod",
  "body.spin",
  "flaps.left.open",
  "flaps.right.open",
  "hands.left.turn",
  "hands.right.turn"
]

describe("Body", () => {
  it.effect("reads the hero-v3 track's build as the parcel cast's, and writes it back", () =>
    Effect.gen(function*() {
      expect(yield* decodeBuild(build)).toEqual(Body.build)
      const written = yield* encodeBuild(Body.build)
      for (const [key, value] of Record.toEntries(build)) {
        if (typeof value === "number") expect(written[key], key).toBeCloseTo(value, 12)
        else expect(written[key], key).toBe(value)
      }
    }))

  it.effect("reads a frame's numbers from the kit's radians as degrees, and writes them back", () =>
    Effect.gen(function*() {
      const numbers = yield* decodeNumbers(frame.pose)
      expect(numbers.body.turn).toBeCloseTo(Body.degrees(frame.pose["body.turn"]), 12)
      expect(numbers.hands.right.turn).toBeCloseTo(Body.degrees(frame.pose["hands.right.turn"]), 12)
      expect(numbers.body.squash).toBe(frame.pose["body.squash"])
      const written = yield* encodeNumbers(numbers)
      expect(Record.keys(written).sort()).toEqual(Record.keys(frame.pose).sort())
      for (const [key, value] of Record.toEntries(frame.pose)) expect(written[key], key).toBeCloseTo(value, 12)
    }))

  it.effect("takes a pose's number past the kit's range, refuses a missing one, and holds the build to its ranges", () =>
    Effect.gen(function*() {
      // A pound squashes it to 0.62, past the kit's 0.7, as its spring rings.
      expect((yield* decodeNumbers({ ...frame.pose, "body.squash": 0.62 })).body.squash).toBe(0.62)
      const missing = Record.remove(frame.pose, "mouth.teeth")
      expect(yield* Effect.flip(decodeNumbers(missing))).toBeDefined()
      const wide = yield* Effect.flip(decodeBuild({ ...build, "body.w": 2 }))
      expect(String(wide)).toContain("body")
    }))

  it("checks no number of a pose against a range, and says the kit's range in each one's description", () => {
    const paths = Mix.fromSchema(Body.Numbers).paths
    expect(paths.length).toBe(51)
    for (const path of paths) {
      for (const value of [-1e300, -0.5, 1.26, 1e300]) {
        expect(isNumbers(setAt(Body.rest, path, value)), `${dotted(path)} at ${value}`).toBe(true)
      }
    }
    const said = descriptions(Body.Numbers.ast, "")
    expect(said.length).toBe(51)
    for (const [key, description] of said) expect(description, key).toMatch(/The kit kept it from -?[\d.]+°? to/)
  })

  it("rests at numbers its own Schema takes", () => {
    expect(isNumbers(Body.rest)).toBe(true)
    expect(isBuild(Body.build)).toBe(true)
  })

  it.effect("rests at the parcel cast's pose, as the kit made it", () =>
    Effect.gen(function*() {
      expect(yield* decodeNumbers(rest)).toEqual(Body.rest)
    }))

  it("blends its angles the short way round, and every other number straight", () => {
    const mixer = Mix.fromSchema(Body.Numbers)
    const angles = Array.filter(
      Array.map(mixer.paths, (path, i) => [dotted(path), mixer.blends[i]] as const),
      ([, blend]) => blend === "angle"
    )
    expect(Array.map(angles, ([key]) => key).sort()).toEqual([...ANGLES].sort())
    // A hand turned 170° blends to one turned -170° through 180°, not through 0°.
    const turned = (turn: number) => ({
      ...Body.rest,
      hands: { ...Body.rest.hands, right: { ...Body.rest.hands.right, turn } }
    })
    expect(Math.abs(mixer.mix(turned(170), turned(-170), 0.5).hands.right.turn)).toBeCloseTo(180, 9)
    // The box's tip is in degrees but blends straight across, through upright.
    const tipped = (tip: number) => ({ ...Body.rest, body: { ...Body.rest.body, tip } })
    expect(mixer.mix(tipped(-90), tipped(90), 0.5).body.tip).toBeCloseTo(0, 9)
  })

  it("adds a pose's lean, nod and hands' place and turn to the rest, and sets every other number", () => {
    const body = Pose.reducer(Body.Numbers.fields.body)
    const leaned = Pose.resolve(body, Body.rest.body, [
      Pose.make(Body.rest.body, { lean: 5, squash: 0.9 }),
      Pose.make(Body.rest.body, { lean: 3, nod: 2, squash: 1.1 })
    ])
    expect([leaned.lean, leaned.nod, leaned.squash]).toEqual([8, 2, 1.1])
    const hand = Pose.reducer(Body.Numbers.fields.hands.fields.left)
    const raised = Pose.resolve(hand, Body.rest.hands.left, [
      Pose.make(Body.rest.hands.left, { y: 0.5, turn: 10, curl: 0.8 }),
      Pose.make(Body.rest.hands.left, { y: 0.25, curl: 0.1 })
    ])
    expect([raised.y, raised.turn, raised.curl]).toEqual([0.5, Body.rest.hands.left.turn + 10, 0.1])
  })
})
