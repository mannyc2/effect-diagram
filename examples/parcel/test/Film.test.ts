/**
 * hero-v3 as a film (DESIGN-3 §5, §21), planned offline on effect.website as its host read it: the page's scroll,
 * Parcel riding it and the camera on both; Parcel's contacts the film's only cues, each on its frame; the film as long
 * as the camera's last move; the camera within its zoom, shaking on the presses with force and on nothing else.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Film from "effect-diagram/Film"
import * as Page from "effect-diagram/Page"
import * as Script from "effect-diagram/Script"
import * as Testing from "effect-diagram/testing/text"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as Rational from "effect/Rational"
import * as Record from "effect/Record"
import * as HeroFilm from "../src/hero/Film.ts"
import * as Hero from "../src/hero/HeroV3.ts"
import page from "./fixtures/hero-page.json" with { type: "json" }

const snapshot: Page.Snapshot = {
  parts: HashMap.fromIterable(Record.toEntries(page.parts)),
  surfaces: page.surfaces,
  view: page.view
}
const onPage = Layer.mergeAll(Testing.fixedText(), Page.layerOf(snapshot))
const at30 = Effect.provideService(Script.FrameRate, Rational.makeUnsafe(30n, 1n))

describe("hero-v3's film", () => {
  it.effect(
    "plans offline with nothing reported: Parcel's contacts its only cues, as long as the camera's last move",
    () =>
      Effect.gen(function*() {
        const { scroll, parcel, camera } = yield* HeroFilm.lines.pipe(at30)
        expect([...scroll.problems, ...parcel.problems, ...camera.problems]).toEqual([])
        const film = yield* HeroFilm.film
        expect(Array.map(film.cues, (c) => [c.line, c.frame])).toEqual(
          Array.map([129, 136, 216, 242, 266, 408, 561], (f) => ["parcel", f])
        )
        // The camera eases out to its last view at 21.02 s, frame 631 the first at or after it: the film runs through
        // that frame, one past the reference's last (630, at 21.00 s).
        expect(Film.length(film)).toBe(632)
        expect(Duration.toMillis(film.duration)).toBe(Duration.toMillis(camera.duration))
      }).pipe(Effect.provide(onPage)),
    { timeout: 60_000 }
  )

  it.effect(
    "frames within its zoom, and shakes on the three presses with force, on their frames, and on nothing else",
    () =>
      Effect.gen(function*() {
        const { camera, parcel } = yield* HeroFilm.lines.pipe(at30)
        const views = yield* Effect.forEach(Array.range(0, 630), (f) => camera.at((f * 1000) / 30), {
          concurrency: 1
        })
        const within = { minimum: 1 - 1e-9, maximum: Hero.camera.zoom.max + 1e-9 }
        expect(Array.every(views, (v) => Number.between(v.zoom, within))).toBe(true)
        const forceful = Array.filter(parcel.contacts, (c) => c.force >= Hero.camera.shake.threshold)
        expect(Array.map(forceful, (c) => c.frame)).toEqual([216, 408, 561])
        // A shake moves the view between two frames that the plan alone holds still: the frame after each forceful
        // press moves, and a frame long after it (the ride, under the whole page's shot) is still.
        const still = (f: number) => {
          const a = views[f]
          const b = views[f + 1]
          return a !== undefined && b !== undefined && Math.hypot(a.x - b.x, a.y - b.y) < 1e-6
        }
        expect(still(300)).toBe(true)
        expect(Array.map(forceful, (c) => still(c.frame))).toEqual([false, false, false])
      }).pipe(Effect.provide(onPage)),
    { timeout: 60_000 }
  )
})
