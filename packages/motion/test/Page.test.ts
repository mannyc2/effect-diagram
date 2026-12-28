/** A page as a test or a film gives it: its parts, what can be stood on, the view, and that it never changes. */
import * as Page from "@effect-diagram/motion/Page"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"

const view: Page.Box = { x: 0, y: 120, width: 800, height: 450 }
const save: Page.Box = { x: 30, y: 140, width: 90, height: 24 }
const code: Page.Shape = {
  box: { x: 200, y: 300, width: 160, height: 50 },
  words: [{ text: "let", box: { x: 205, y: 310, width: 30, height: 12 } }],
  label: "The code"
}
const page = Page.snapshotOf({ save, code }, view)

describe("Page.snapshotOf", () => {
  it("has each part given by its box alone, or with all that is known of it", () => {
    expect(HashMap.size(page.parts)).toBe(2)
    expect(HashMap.get(page.parts, "save")).toEqual(Option.some({ box: save }))
    expect(HashMap.get(page.parts, "code")).toEqual(Option.some(code))
    expect(page.view).toEqual(view)
  })

  it("can be stood on along the top of each part, from its left to its right", () => {
    const tops = Array.sortWith(page.surfaces, ({ from }) => from.x, Number.Order)
    expect(tops).toEqual([
      { part: "save", from: { x: 30, y: 140 }, to: { x: 120, y: 140 } },
      { part: "code", from: { x: 200, y: 300 }, to: { x: 360, y: 300 } }
    ])
    expect(Page.tops(page.parts)).toEqual(page.surfaces)
  })

  it("of no parts is a page with nothing on it", () => {
    const { parts, surfaces } = Page.snapshotOf({}, view)
    expect([HashMap.size(parts), surfaces]).toEqual([0, []])
  })

  it.effect("is a page's reading: it goes to JSON and back", () =>
    Effect.gen(function*() {
      const json = Schema.toCodecJson(Page.Snapshot)
      const written = yield* Schema.encodeEffect(json)(page)
      expect(yield* Schema.decodeEffect(json)(written)).toEqual(page)
    }))
})

describe("Page.layerOf", () => {
  it.effect("is that page whenever it is read, and has no change to tell after the first", () =>
    Effect.gen(function*() {
      const { changes, now } = yield* Page.Page
      expect([yield* now, yield* now]).toEqual([page, page])
      expect(yield* Stream.runCollect(changes)).toEqual([page])
    }).pipe(Effect.provide(Page.layerOf(page))))
})
