/**
 * The box-native Parcel, with no mittens on and its top untaped, on a workbench where a part stands beside it: it
 * nudges the part with a corner, its flaps trail its jumps, and it keeps every law there too (DESIGN-3 §8, §21). Apart
 * from Motion.test.ts so vitest runs this file's laws beside that file's.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Page from "effect-diagram/Page"
import * as Script from "effect-diagram/Script"
import * as ScriptTesting from "effect-diagram/ScriptTesting"
import * as Testing from "effect-diagram/testing/text"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import { offstage } from "../src/State.ts"
import { at30, drawn, factsOn, LAWS, parcel } from "./moves.ts"
import { native, onBox, own } from "./parcel-laws.ts"

/**
 * A workbench: a floor, and a drawer standing on it beside where Parcel stands on the floor, the height of its
 * middle, so a top corner tipped toward it comes down on its lid. hero-v3's page has no such part: its copy icon sits
 * below the top of the box Parcel stands on, out of a corner's reach, so there only a mitten reaches it.
 */
const workbench: Page.Snapshot = {
  parts: HashMap.fromIterable([
    ["floor", { box: { x: 0, y: 600, width: 1200, height: 40 } }],
    ["drawer", { box: { x: 672, y: 510, width: 106, height: 90 } }]
  ]),
  surfaces: [
    { part: "floor", from: { x: 0, y: 600 }, to: { x: 1200, y: 600 } },
    { part: "drawer", from: { x: 672, y: 510 }, to: { x: 778, y: 510 } }
  ],
  view: { x: 0, y: 0, width: 1200, height: 700 }
}
const onBench = Layer.mergeAll(Testing.fixedText(), Page.layerOf(workbench))

/** In onto the floor, a look at the drawer, a corner over it and a nudge, up onto it, a stomp on it, and down. */
const bench = Script.make([
  Script.at(900, Script.Arrived.make({ on: "floor" })),
  Script.at(1500, Script.Posed.make({ name: "notice", toward: "drawer" })),
  Script.at(2400, Script.Hovered.make({ part: "drawer" })),
  Script.at(2800, Script.Pressed.make({ part: "drawer" })),
  Script.at(4400, Script.Arrived.make({ on: "drawer" })),
  Script.at(5400, Script.Pressed.make({ part: "drawer" })),
  Script.at(6800, Script.Arrived.make({ on: "floor" }))
])

/** Parcel as the box-native films have it, offstage. */
const box = native(offstage(0.85))

describe("the box-native Parcel", () => {
  it.effect("nudges a part beside it with a top corner, on the part at the contact", () =>
    Effect.gen(function*() {
      const line = yield* Script.plan(bench, parcel, box)
      expect(line.problems).toEqual([])
      expect(Array.map(line.contacts, (c) => [c.fact._tag, c.with ?? ""])).toEqual([
        ["Hovered", ""],
        ["Pressed", "corners.top.frontRight"],
        ["Pressed", "feet"]
      ])
      const drawer = { x: 672, y: 510, width: 106, height: 90 }
      const nudged = Option.flatMap(Array.get(line.contacts, 1), (c) => Option.fromNullishOr(c.point))
      expect(Option.map(nudged, (p) => onBox(drawer, p))).toEqual(Option.some(true))
      // The nudge's moments, and the stand it ends in: upright on its foot again.
      const nudge = Array.filter(line.keys, (k) => k.fact === 3)
      expect(Array.map(nudge, (k) => Option.getOrElse(k.name, () => ""))).toEqual([
        "tip",
        "over",
        "contact",
        "struck",
        "held",
        "upright"
      ])
      expect(Option.map(Array.last(nudge), (k) => k.state.numbers.body.tip)).toEqual(Option.some(0))
    }).pipe(at30, Effect.provide(onBench)), { timeout: 60_000 })

  it.effect(
    "trails its flaps on a hop: open as it lands, widest after, and shut again when it has settled",
    () =>
      Effect.gen(function*() {
        const line = yield* Script.plan(bench, parcel, box)
        const moment = (fact: number, name: string) =>
          Array.findFirst(line.moments, (m) => m.fact === fact && m.name === name).pipe(
            Option.map((m) => Duration.toMillis(m.time)),
            Option.getOrElse(() => 0)
          )
        const up = moment(4, "takeoff")
        const landed = moment(4, "land")
        const settled = moment(4, "settled")
        const flapsAt = (t: number) => Effect.map(line.at(t), (s) => s.numbers.flaps.left.open)
        const [leaving, landing, after, done] = yield* Effect.all(
          [flapsAt(up), flapsAt(landed), flapsAt(landed + 70), flapsAt(settled + 1)],
          { concurrency: 1 }
        )
        expect(leaving).toBe(0)
        expect(landing).toBeGreaterThan(10)
        expect(after).toBeGreaterThan(landing)
        expect(done).toBe(0)
      }).pipe(at30, Effect.provide(onBench)),
    { timeout: 60_000 }
  )

  it.effect("keeps the library's laws and Parcel's own on the workbench", () =>
    Effect.gen(function*() {
      const line = yield* Script.plan(bench, parcel, box)
      const states = drawn([box, ...line.states])
      const results = yield* ScriptTesting.laws(parcel, {
        runs: 25,
        seed: 7,
        facts: factsOn(["floor", "drawer"]),
        states,
        own
      })
      expect(Array.filter(results, (r) => !r.ok)).toEqual([])
      expect(Array.map(results, (r) => r.law)).toEqual(LAWS)
    }).pipe(at30, Effect.provide(onBench)), { timeout: 240_000 })
})
