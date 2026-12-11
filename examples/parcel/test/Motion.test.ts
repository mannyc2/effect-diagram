/**
 * Parcel on a line (DESIGN-3 §8, §21): hero-v3's scene planned on effect.website as its host read it, every contact on
 * the frame the original film sent it on, and nothing reported; riding the page as it scrolls; Parcel's moves held to
 * the library's laws and its own (`parcel-laws.ts`), over the states the scene puts it in and facts about the page's
 * parts; and the box-native Parcel, with no mittens on and its top untaped, on a workbench where a part stands beside
 * it: it nudges the part with a corner, its flaps trail its jumps, and it keeps every law there too.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Script from "effect-diagram/Script"
import * as ScriptTesting from "effect-diagram/ScriptTesting"
import * as Stage from "effect-diagram/Stage"
import * as Testing from "effect-diagram/testing"
import * as View from "effect-diagram/View"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Rational from "effect/Rational"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as Hero from "../src/hero/HeroV3.ts"
import { Moving } from "../src/Motion.ts"
import * as Poses from "../src/Poses.ts"
import { offstage, type State } from "../src/State.ts"
import page from "./fixtures/hero-stage.json" with { type: "json" }
import { native, onBox, own } from "./parcel-laws.ts"

/** effect.website as hero-v3's host read it: its parts, the surfaces they make, and the frame. */
const snapshot: Stage.Snapshot = {
  parts: HashMap.fromIterable(Record.toEntries(page.parts)),
  surfaces: page.surfaces,
  view: page.view
}

const onPage = Layer.mergeAll(Testing.fixedText(), Stage.layerOf(snapshot))
const at30 = Effect.provideService(Script.FrameRate, Rational.makeUnsafe(30n, 1n))
const parcel = Diagram.actor(Moving)
const first = offstage(0.85, { mittens: true })

/** Parcel's own laws, by name, after the library's. */
const LAWS = ["mix", "move", "seek", "frames", "keys", ...Record.keys(own)]

describe("hero-v3's scene", () => {
  it.effect(
    "plans with nothing reported, each contact on the frame the original film sent it on",
    () =>
      Effect.gen(function*() {
        const line = yield* Script.plan(Hero.lead, parcel, first)
        expect(line.problems).toEqual([])
        // cues.json: the hover, the copy icon's click, the three tabs, the ▶ and the double click on the 42.
        expect(Array.map(line.contacts, (c) => c.frame)).toEqual([129, 136, 216, 242, 266, 408, 561])
        expect(Array.map(line.contacts, (c) => c.fact._tag)).toEqual([
          "Hovered",
          "Pressed",
          "Pressed",
          "Pressed",
          "Pressed",
          "Pressed",
          "Pressed"
        ])
      }).pipe(at30, Effect.provide(onPage)),
    { timeout: 60_000 }
  )

  it.effect(
    "rides the page: pressed as it speeds up, light as it slows, ringing once it stops, its contacts where they were",
    () =>
      Effect.gen(function*() {
        const scroll = yield* Script.plan(Hero.scrolls, View.scroller(Hero.scroller), View.top)
        const line = yield* Script.plan(Hero.lead, Script.riding(parcel, scroll), first)
        expect(line.problems).toEqual([])
        expect(Array.map(line.contacts, (c) => c.frame)).toEqual([129, 136, 216, 242, 266, 408, 561])
        const plain = yield* Script.plan(Hero.lead, parcel, first)
        // How much the ride squashes it: its act's squash over the one it has standing still.
        const braced = (frame: number) =>
          Effect.map(
            Effect.all([line.at((frame / 30) * 1000), plain.at((frame / 30) * 1000)], { concurrency: 1 }),
            ([ridden, still]) => ridden.act.squash / still.act.squash
          )
        // The page scrolls from frame 282 to 320: speeding up, then slowing, then still.
        expect(yield* braced(290)).toBeLessThan(0.95)
        expect(yield* braced(312)).toBeGreaterThan(1.05)
        const after = yield* Effect.forEach(Array.range(321, 340), braced, { concurrency: 1 })
        expect(Array.some(after, (s) => s < 1)).toBe(true)
        expect(Array.some(after, (s) => s > 1)).toBe(true)
        // Before the page moves the ride is nothing, and once it has long stopped next to nothing.
        expect(yield* braced(270)).toBe(1)
        expect(yield* braced(380)).toBeCloseTo(1, 3)
      }).pipe(at30, Effect.provide(onPage)),
    { timeout: 60_000 }
  )

  it.effect("taped, as hero-v3's Parcel is, never opens its flaps", () =>
    Effect.gen(function*() {
      const line = yield* Script.plan(Hero.lead, parcel, first)
      const frames = Array.range(0, Math.floor(Duration.toMillis(line.duration) / (1000 / 30)))
      const opens = yield* Effect.forEach(
        frames,
        (f) => Effect.map(line.at((f * 1000) / 30), (s) => s.numbers.flaps.left.open + s.numbers.flaps.right.open),
        { concurrency: 1 }
      )
      expect(Array.filter(opens, (open) => open !== 0)).toEqual([])
    }).pipe(at30, Effect.provide(onPage)), { timeout: 60_000 })
})

/** The page's parts a fact may name: surfaces to stand on, a part beside one, and words. */
const PARTS = ["headline", "command", "copy", "tab:Schedule", "tab:Error Handling", "play", "line", "42"] as const

/** Facts about a stage's parts and Parcel's own poses, by any of its ways. */
const factsOn = (parts: Array.NonEmptyReadonlyArray<string>) =>
  Arbitrary.schema(Schema.Union([
    Schema.Struct({ _tag: Schema.tag("Arrived"), on: Schema.Literals(parts) }),
    Schema.Struct({ _tag: Schema.tag("Posed"), name: Schema.Literals(Poses.names) }),
    Schema.Struct({ _tag: Schema.tag("Hovered"), part: Schema.Literals(parts) }),
    Schema.Struct({
      _tag: Schema.tag("Pressed"),
      part: Schema.Literals(parts),
      by: Schema.optionalKey(Schema.Literals(["hop", "flip", "walk", "stomp", "pound"]))
    })
  ]))

/** States drawn from a pool. */
const drawn = (pool: Array.NonEmptyReadonlyArray<State>) =>
  Arbitrary.map(
    Arbitrary.schema(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: pool.length - 1 }))),
    (i) => pool[i] ?? Array.headNonEmpty(pool)
  )

describe("Parcel's moves", () => {
  it.effect(
    "keep the library's laws and Parcel's own over the states the scene puts it in",
    () =>
      Effect.gen(function*() {
        const line = yield* Script.plan(Hero.lead, parcel, first)
        const states = drawn([first, ...line.states])
        const results = yield* ScriptTesting.laws(parcel, { runs: 25, seed: 7, facts: factsOn(PARTS), states, own })
        expect(Array.filter(results, (r) => !r.ok)).toEqual([])
        expect(Array.map(results, (r) => r.law)).toEqual(LAWS)
      }).pipe(at30, Effect.provide(onPage)),
    { timeout: 240_000 }
  )
})

/**
 * A workbench: a floor, and a drawer standing on it beside where Parcel stands on the floor, the height of its
 * middle, so a top corner tipped toward it comes down on its lid. hero-v3's page has no such part: its copy icon sits
 * below the top of the box Parcel stands on, out of a corner's reach, so there only a mitten reaches it.
 */
const workbench: Stage.Snapshot = {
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
const onBench = Layer.mergeAll(Testing.fixedText(), Stage.layerOf(workbench))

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
        const [up, landed, settled] = [moment(4, "takeoff"), moment(4, "land"), moment(4, "settled")]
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
