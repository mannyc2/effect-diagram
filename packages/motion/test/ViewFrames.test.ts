/**
 * What a view is, on a frame of 800 by 450: the one that fits a box, the part of the frame it shows, the map that shows
 * it, and whether a box is in it; and where a page comes to rest when it is scrolled to a part.
 */
import * as Page from "@effect-diagram/motion/Page"
import * as Script from "@effect-diagram/motion/Script"
import * as View from "@effect-diagram/motion/View"
import { describe, expect, it, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"

const frame = { width: 800, height: 450 }
const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height })

describe("the view that fits a box", () => {
  const eight = { max: 8 }
  const fits: ReadonlyArray<
    readonly [string, Page.Box, View.Framing | undefined, x: number, y: number, zoom: number]
  > = [
    ["has its middle in the middle, no nearer unless it may be", box(100, 20, 40, 10), undefined, 120, 25, 1],
    // 800 / 200 against 450 / 50, then 800 / 50 against 450 / 150.
    ["is as near as its width allows", box(100, 300, 200, 50), { zoom: eight }, 200, 325, 4],
    ["is as near as its height allows", box(100, 300, 50, 150), { zoom: eight }, 125, 375, 3],
    ["is as near as its height allows, however narrow", box(100, 300, 1, 150), { zoom: eight }, 100.5, 375, 3],
    ["is as near as its width allows, however low", box(100, 300, 200, 1), { zoom: eight }, 200, 300.5, 4],
    ["is no nearer than its most", box(100, 300, 200, 50), { zoom: { max: 2.5 } }, 200, 325, 2.5],
    ["is no farther than the frame unless it may be", box(0, 0, 1600, 300), { zoom: eight }, 800, 150, 1],
    ["is as far as it needs where it may be", box(0, 0, 1600, 300), { zoom: { min: 0.25, max: 1 } }, 800, 150, 0.5],
    ["is no farther than its least", box(0, 0, 1600, 300), { zoom: { min: 0.75 } }, 800, 150, 0.75],
    ["is at its least where its most is under it", box(0, 0, 10, 10), { zoom: { min: 3, max: 2 } }, 5, 5, 3],
    ["is as near as it may be to a point", box(70, 30, 0, 0), { zoom: eight }, 70, 30, 8],
    ["leaves room over it and under it", box(100, 300, 180, 130), { zoom: eight, padding: 10 }, 190, 365, 3],
    ["leaves room on both its sides", box(100, 300, 180, 30), { zoom: eight, padding: 10 }, 190, 315, 4],
    ["leaves none for less than none", box(100, 300, 200, 50), { zoom: eight, padding: -10 }, 200, 325, 4],
    ["takes a limit that is none as 1", box(100, 300, 200, 50), { zoom: { min: -2, max: NaN } }, 200, 325, 1],
    ["takes a limit of 0 as 1", box(100, 300, 200, 50), { zoom: { min: 0, max: 0 } }, 200, 325, 1],
    // Its middle (60, 50) shows at the focus's, (600, 270): 200 and 45 px off the frame's, at 4 px to one.
    [
      "fits it into the focus, its middle on that",
      box(10, 20, 100, 60),
      { zoom: eight, focus: box(400, 90, 400, 360) },
      10,
      38.75,
      4
    ]
  ]
  for (const [name, target, framing, x, y, zoom] of fits) {
    it(name, () => {
      expect(View.solve(target, frame, framing)).toEqual({ x, y, zoom })
    })
  }
})

describe("what a view shows of the frame", () => {
  const crops: ReadonlyArray<readonly [string, View.View, scroll: number, Page.Box]> = [
    ["what is round its middle", { x: 420, y: 235, zoom: 2 }, 0, box(220, 122.5, 400, 225)],
    ["nothing left of it or over it", { x: 150, y: 60, zoom: 2 }, 0, box(0, 0, 400, 225)],
    ["nothing right of it or under it", { x: 790, y: 440, zoom: 2 }, 0, box(400, 225, 400, 225)],
    ["what is where the page has scrolled to", { x: 420, y: 835, zoom: 2 }, 600, box(220, 122.5, 400, 225)],
    ["all of it, in the middle, from farther off", { x: 9, y: 7, zoom: 0.5 }, 0, box(-400, -225, 1600, 900)]
  ]
  for (const [name, view, scroll, crop] of crops) {
    it(`is ${name}`, () => {
      expect(View.crop(view, scroll, frame)).toEqual(crop)
      // The map takes the crop's corner to the screen's, and its size to the frame's.
      const [a, b, c, d, e, f] = View.matrix(view, scroll, frame)
      expect([b, c]).toEqual([0, 0])
      expect([a * crop.x + e, d * crop.y + f]).toEqual([0, 0])
      expect([a * crop.width, d * crop.height]).toEqual([800, 450])
    })
  }

  // At 2 px to one round (420, 885), the page 650 down: it shows 220 to 620 across and 772.5 to 997.5 down the page.
  const view = { x: 420, y: 885, zoom: 2 }
  const left = box(0, 0, 400, 450)
  const boxes: ReadonlyArray<readonly [string, shown: boolean, Page.Box, area?: Page.Box]> = [
    ["a box as large as what it shows", true, box(220, 772.5, 400, 225)],
    ["one a hair past its left side", true, box(219.8, 800, 10, 10)],
    ["one past its left side", false, box(219.7, 800, 10, 10)],
    ["one past its right side", false, box(610.3, 800, 10, 10)],
    ["one past its top", false, box(300, 772.2, 10, 10)],
    ["one past its foot", false, box(300, 987.8, 10, 10)],
    ["one in the left half of the screen", true, box(410, 800, 10, 20), left],
    ["one half in the left half of it", false, box(415, 800, 10, 20), left]
  ]
  for (const [name, shown, target, area] of boxes) {
    it(`${shown ? "has" : "has not"} whole ${name}`, () => {
      expect(View.shows(view, 650, frame, target, area)).toBe(shown)
    })
  }
})

const parts = { form: box(30, 1200, 60, 400), head: box(30, 10, 60, 30) }

layer(Page.layerOf(Page.snapshotOf(parts, box(0, 0, 800, 450))))("where a page comes to rest", (it) => {
  const scrolled = (options: View.ScrollerOptions | undefined, from: number, to: string) =>
    View.scroller(options).update(from, Script.Scrolled.make({ to }))

  // `form` is from 1200 to 1600 down the page, `head` from 10 to 40; the frame is 450 high.
  const rests: ReadonlyArray<
    readonly [string, View.ScrollerOptions | undefined, from: number, to: string, at: number]
  > = [
    ["with the part's top at its top, unless told", undefined, 0, "form", 1200],
    ["with room over the part", { margin: 20 }, 0, "form", 1180],
    ["with the part's middle in its middle, whatever the room", { align: "center", margin: 20 }, 0, "form", 1175],
    ["with the part's foot at its foot", { align: "end" }, 0, "form", 1150],
    ["with room under the part", { align: "end", margin: 20 }, 0, "form", 1170],
    ["with the part's foot at its foot, from over it", { align: "nearest" }, 0, "form", 1150],
    ["with room under the part, from over it", { align: "nearest", margin: 20 }, 0, "form", 1170],
    ["with the part's top at its top, from under it", { align: "nearest" }, 1400, "form", 1200],
    ["with room over the part, from under it", { align: "nearest", margin: 20 }, 1400, "form", 1180],
    ["where it is, with the part in view", { align: "nearest" }, 1175, "form", 1175],
    ["no farther than the page goes", { most: 1000 }, 0, "form", 1000],
    ["no higher than its top", { align: "end" }, 300, "head", 0]
  ]
  for (const [name, options, from, to, at] of rests) {
    it.effect(name, () =>
      Effect.gen(function*() {
        expect(yield* scrolled(options, from, to)).toBe(at)
      }))
  }

  it.effect("is not told by another fact, nor by a part the page hasn't", () =>
    Effect.gen(function*() {
      expect(yield* Effect.flip(scrolled({}, 0, "foot"))).toEqual(new Script.UnknownPart({ part: "foot" }))
      const pressed = View.scroller().update(0, Script.Pressed.make({ part: "form" }))
      expect(yield* Effect.flip(pressed)).toEqual(new Script.UnknownFact({ fact: "Pressed" }))
    }))

  const paces: ReadonlyArray<readonly [string, View.ScrollerOptions["pace"], from: number, to: number, ms: number]> = [
    ["400 ms and a second for every 1,500 px, unless told", undefined, 100, 1300, 1200],
    ["as long up as down", undefined, 1300, 100, 1200],
    ["its own base and speed", { base: 150, speed: 600 }, 100, 1300, 2150],
    ["its own base, for a speed that is none", { base: 150, speed: -1 }, 100, 1300, 950],
    ["no time to where it is", { base: 150 }, 100, 100, 0]
  ]
  for (const [name, pace, from, to, ms] of paces) {
    it.effect(`takes ${name}`, () =>
      Effect.gen(function*() {
        const move = yield* View.scroller({ pace }).manner(from, to, { length: Duration.infinity, by: Option.none() })
        const lengths = Array.map(move.keys, (k) => Duration.toMillis(k.length.natural))
        expect([lengths, Duration.toMillis(move.keys[0].length.min)]).toEqual([[ms], 0])
      }))
  }

  it.effect("is gone to along its curve, from the one end to the other exactly", () =>
    Effect.gen(function*() {
      const at = (pace: View.ScrollerOptions["pace"], share: number) =>
        Effect.gen(function*() {
          const { keys: [key] } = yield* View.scroller({ pace }).manner(100, 1300, {
            length: Duration.infinity,
            by: Option.none()
          })
          const join = Option.getOrThrow(key.join)
          return yield* join.at(100, 1300, { share, length: Duration.seconds(1), velocity: 0 })
        })
      expect(yield* at({ curve: "linear" }, 0.25)).toBeCloseTo(400, 6)
      expect(yield* at(undefined, 0.5)).toBeCloseTo(700, 3)
      expect(yield* at(undefined, 0.25)).toBeLessThan(330)
      expect([yield* at(undefined, 0), yield* at(undefined, 1)]).toEqual([100, 1300])
    }))
})
