/**
 * Parcel on a line (DESIGN-3 §8, §21): hero-v3's scene planned on effect.website as its host read it, every contact on
 * the frame the original film sent it on, and nothing reported; riding the page as it scrolls; and Parcel's moves held
 * to the library's laws and its own (`parcel-laws.ts`), over the states the scene puts it in and facts about the page's
 * parts. The box-native Parcel on a workbench is Workbench.test.ts's.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Script from "effect-diagram/Script"
import * as ScriptTesting from "effect-diagram/ScriptTesting"
import * as Stage from "effect-diagram/Stage"
import * as Testing from "effect-diagram/testing"
import * as View from "effect-diagram/View"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as Layer from "effect/Layer"
import * as Record from "effect/Record"
import * as Hero from "../src/hero/HeroV3.ts"
import { offstage } from "../src/State.ts"
import page from "./fixtures/hero-stage.json" with { type: "json" }
import { at30, drawn, factsOn, LAWS, parcel } from "./moves.ts"
import { own } from "./parcel-laws.ts"

/** effect.website as hero-v3's host read it: its parts, the surfaces they make, and the frame. */
const snapshot: Stage.Snapshot = {
  parts: HashMap.fromIterable(Record.toEntries(page.parts)),
  surfaces: page.surfaces,
  view: page.view
}

const onPage = Layer.mergeAll(Testing.fixedText(), Stage.layerOf(snapshot))
const first = offstage(0.85, { mittens: true })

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
