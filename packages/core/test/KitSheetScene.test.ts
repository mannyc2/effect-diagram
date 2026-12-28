/**
 * The scene a `kit/Sheet` makes: how wide it is, where the title stands and the drawing under it, and what may reach
 * into the margin. A margin is 40 on a wide page and 10 on a narrow one; a title's character is 10 wide, its line 28.
 */
import type * as Sheet from "@effect-diagram/core/kit/Sheet"
import * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { type Asks, boxOf, items, look, sheet, wordsOf } from "./sheets.ts"

const IN_TURN = { concurrency: 1 } as const
const fill = { fill: "surface" }
type Done = Parameters<Sheet.Sheet["done"]>[0]

/** The scene of a drawing with this title. */
const scene = (title: string | undefined, draw: (s: Sheet.Sheet) => void, o?: Done, asks?: Asks) => {
  const s = sheet(title === undefined ? {} : { title }, asks)
  draw(s)
  return s.done(o)
}
/** A part's box, 200 by 100 at the origin unless told. */
const part = (box: Sheet.Box = [0, 0, 200, 100], paint: Scene.Paint = fill) => (s: Sheet.Sheet) =>
  s.rect("items/a", "", box, paint)
const at = (m: Scene.Rect) => [m.x, m.y]

describe("the room of a sheet", () => {
  const wide = Look.merge(look, { metrics: { maxWidth: { toy: 700 } } })
  const cases: ReadonlyArray<readonly [string, Asks, number]> = [
    ["the width without the margins", { width: 1000 }, 1000 - 2 * 40],
    ["the width without the narrow margins under 600", { width: 599 }, 599 - 2 * 10],
    ["half a wide margin at each side for a compact type", { width: 599, compact: true }, 599 - 2 * 20],
    ["the most a look gives the type", { width: 1000, look: wide }, 700 - 2 * 40],
    ["the most a look gives the type in no width", { width: undefined, look: wide }, 700 - 2 * 40],
    ["the width where that is under the most", { width: 650, look: wide }, 650 - 2 * 40],
    ["endless in no width", { width: undefined }, Infinity]
  ]
  for (const [name, asks, expected] of cases) {
    it(`is ${name}`, () => {
      expect(sheet({}, asks).room).toBe(expected)
    })
  }
})

describe("the title of a sheet", () => {
  it.effect("stands in the corner of the margins, the drawing three of the grid under it", () =>
    Effect.gen(function*() {
      const made = yield* scene("Title", part())
      const title = wordsOf(made, undefined, "title")
      // Its letters are 20 high in a line of 28, so the baseline is 24 down.
      expect([title.x, title.y, title.anchor]).toEqual([40, 40 + 24, "start"])
      expect(at(boxOf(made, "items/a"))).toEqual([40, 40 + 28 + 12])
    }))

  it.effect("leaves another room when told", () =>
    Effect.gen(function*() {
      const made = yield* scene("Title", part(), { gap: 30 })
      expect(boxOf(made, "items/a").y).toBe(40 + 28 + 30)
    }))

  it.effect("takes no room, nor a mark, when there is none", () =>
    Effect.gen(function*() {
      for (const none of [undefined, ""]) {
        const made = yield* scene(none, part(), { gap: 30 })
        expect(at(boxOf(made, "items/a"))).toEqual([40, 40])
        expect(made.marks).toHaveLength(1)
      }
    }))

  it.effect("wraps in the room, and widens a scene narrower than it", () =>
    Effect.gen(function*() {
      // 280 of room for 23 characters of 10.
      const one = yield* scene("a title of twenty three", part(), {}, { width: 300 })
      expect([one.width, wordsOf(one, undefined, "title").lines.length]).toEqual([230 + 2 * 10, 1])
      const two = yield* scene("a title of thirty two characters", part(), {}, { width: 300 })
      expect(wordsOf(two, undefined, "title").lines).toHaveLength(2)
      expect(boxOf(two, "items/a").y).toBe(10 + 2 * 28 + 12)
    }))

  it.effect("moves by an author's Nudge, and nothing with it", () =>
    Effect.gen(function*() {
      const rules = [{ _tag: "Nudge", targets: ["title"], dx: 1, dy: 2 }] as const
      const [plain, moved] = yield* Effect.all([scene("Title", part()), scene("Title", part(), {}, { rules })], IN_TURN)
      const [a, b] = Array.map([plain, moved], (made) => wordsOf(made, undefined, "title"))
      expect([(b?.x ?? 0) - (a?.x ?? 0), (b?.y ?? 0) - (a?.y ?? 0)]).toEqual([14, 28])
      expect(at(boxOf(moved, "items/a"))).toEqual(at(boxOf(plain, "items/a")))
      expect([moved.width, moved.height, moved.layout]).toEqual([plain.width, plain.height, []])
    }))

  it("says how wide it is, and what it takes of the drawing with the margins", () => {
    const titled = sheet({ title: "Title" })
    const untitled = sheet()
    expect([titled.titled, titled.frame]).toEqual([50, [2 * 40, 40 + 28 + 12 + 40]])
    expect([untitled.titled, untitled.frame]).toEqual([0, [2 * 40, 2 * 40]])
  })
})

describe("the size of a scene", () => {
  it.effect("is the drawing's and the margins', wherever it was drawn", () =>
    Effect.gen(function*() {
      for (const corner of [[0, 0], [-300, 70], [90, -20]] as const) {
        const made = yield* scene("Title", part([...corner, 200, 100]))
        expect([made.width, made.height]).toEqual([200 + 2 * 40, 100 + 40 + 28 + 12 + 40])
        expect(at(boxOf(made, "items/a"))).toEqual([40, 80])
      }
    }))

  it.effect("is a whole number of pixels, rounded up", () =>
    Effect.gen(function*() {
      const made = yield* scene(undefined, part([0, 0, 200.2, 100.6]))
      expect([made.width, made.height]).toEqual([281, 181])
      // Not for a fault of the sums.
      const whole = yield* scene(undefined, part([0, 0, 200 + 1e-9, 100 + 1e-9]))
      expect([whole.width, whole.height]).toEqual([280, 180])
    }))

  it.effect("stays the width given where the drawing is over it by half a pixel at most", () =>
    Effect.gen(function*() {
      // 300 wide has margins of 10, so 280 of room.
      const widths = yield* Effect.forEach([279.4, 280, 280.4, 280.6], (w) =>
        Effect.map(scene(undefined, part([0, 0, w, 50]), {}, { width: 300 }), (made) => made.width), IN_TURN)
      expect(widths).toEqual([300, 300, 300, 301])
    }))

  it.effect("is the margins' alone where nothing is drawn", () =>
    Effect.gen(function*() {
      const made = yield* scene(undefined, () => {})
      expect([made.width, made.height, made.marks]).toEqual([80, 80, []])
    }))

  it("past says how far the drawing reaches over the room", () => {
    const s = sheet({}, { width: 300 })
    part([0, 0, 200, 10])(s)
    s.rect("items/b", "", [190, 0, 100, 10], fill)
    expect(s.past()).toBe(290 - 280)
  })
})

describe("what may reach into the margin", () => {
  // A press target has no paint, and a halo is a box behind words: neither makes the scene wider until it is over the
  // margin of 40.
  it.effect("is what nobody sees, as far as the margin goes", () =>
    Effect.gen(function*() {
      const made = yield* scene(undefined, (s) => {
        part()(s)
        s.press("items/b", [-30, 20, 260, 30])
      })
      expect([made.width, at(boxOf(made, "items/a"))]).toEqual([280, [40, 40]])
    }))

  it.effect("moves the drawing once it is past the margin", () =>
    Effect.gen(function*() {
      const made = yield* scene(undefined, (s) => {
        part()(s)
        s.press("items/b", [-50, 20, 100, 30])
        s.press("items/c", [150, 20, 95, 30])
      })
      // 10 past at the left, and 5 at the right: both end at the scene's edge.
      expect([made.width, boxOf(made, "items/a").x]).toEqual([280 + 10 + 5, 50])
      expect([boxOf(made, "items/b").x, boxOf(made, "items/c").x + 95]).toEqual([0, made.width])
    }))

  it.effect("is above and below too, the title's gap above", () =>
    Effect.gen(function*() {
      const made = yield* scene(undefined, (s) => {
        part()(s)
        s.press("items/b", [20, -15, 30, 30])
        s.press("items/c", [20, 100, 30, 47])
      }, { gap: 12 })
      // 3 over the gap of 12 above, and 7 over the margin below.
      expect([made.height, boxOf(made, "items/a").y]).toEqual([180 + 3 + 7, 43])
    }))

  it.effect("is a halo's box, not a box that is painted", () =>
    Effect.gen(function*() {
      const words = (halo: boolean) => (s: Sheet.Sheet) =>
        s.text("items/a", "", s.words("abc", "body"), [0, 0], { halo })
      const [bare, haloed] = yield* Effect.all([scene(undefined, words(false)), scene(undefined, words(true))], IN_TURN)
      expect([haloed.width, haloed.height]).toEqual([bare.width, bare.height])
      const lined = yield* scene(undefined, part([0, 0, 200, 100], { stroke: "border" }))
      expect(lined.width).toBe(280)
    }))

  it.effect("is what reaches past a plot, which stays where the margins put it", () =>
    Effect.gen(function*() {
      const draw = (reach: number) => (s: Sheet.Sheet) => {
        part()(s)
        s.rect("items/b", "", [-reach, 20, 200 + 2 * reach, 20], fill)
      }
      const plot: Sheet.Box = [0, 0, 200, 100]
      const [kept, over] = yield* Effect.all([
        scene(undefined, draw(30), { plot }),
        scene(undefined, draw(45), { plot })
      ], IN_TURN)
      expect([kept.width, boxOf(kept, "items/a").x]).toEqual([280, 40])
      expect([over.width, boxOf(over, "items/a").x]).toEqual([290, 45])
      // With no plot, all that is painted counts.
      expect((yield* scene(undefined, draw(30))).width).toBe(260 + 80)
    }))

  it.effect("keeps a plot's room though nothing fills it", () =>
    Effect.gen(function*() {
      const made = yield* scene(undefined, part([50, 30, 10, 10]), { plot: [0, 0, 200, 100] })
      expect([made.width, made.height, at(boxOf(made, "items/a"))]).toEqual([280, 180, [90, 70]])
    }))

  it.effect("keeps the width a drawing has at least from the origin on, its height its own", () =>
    Effect.gen(function*() {
      const made = yield* scene(undefined, part([-20, 30, 100, 10]), { least: 200 })
      expect([made.width, made.height, at(boxOf(made, "items/a"))]).toEqual([280, 90, [20, 40]])
    }))
})

describe("what a scene of a sheet holds", () => {
  it.effect("the title first, then what is under, the marks, and what is over them", () =>
    Effect.gen(function*() {
      const made = yield* scene("Title", (s) => {
        s.over.rect("items/c", "", [0, 0, 9, 9], fill)
        s.rect("items/b", "", [0, 0, 9, 9], fill)
        s.under.rect("items/a", "", [0, 0, 9, 9], fill)
      })
      expect(Array.map(made.marks, (m) => m.id)).toEqual(["title", "items/a", "items/b", "items/c"])
    }))

  it.effect("the points the drawing put, moved with it, and those it names", () =>
    Effect.gen(function*() {
      const s = sheet(items("a", "b"))
      const [x, y] = s.put("items/a", [30, 20])
      s.rect("items/a", "", [x, y, 10, 10], fill)
      const made = yield* s.done({ points: { eye: { x: 35, y: 25 }, "items/b": { x: 30, y: 20 } } })
      expect(made.points).toEqual({
        "items/a": { x: 40, y: 40 },
        eye: { x: 45, y: 45 },
        "items/b": { x: 40, y: 40 }
      })
    }))

  it.effect("the type, and the engine it is drawn by, the type's own first or the type", () =>
    Effect.gen(function*() {
      const [own, plain] = yield* Effect.all([
        scene(undefined, part(), {}, { engines: ["rows", "spiral"] }),
        scene(undefined, part())
      ], IN_TURN)
      expect([own.type, own.engine, plain.engine]).toEqual(["toy", "rows", "toy"])
    }))

  it.effect("what the drawing found, before what its colours did", () =>
    Effect.gen(function*() {
      const made = yield* scene(undefined, (s) => {
        s.tint("redd", "accent", "/items/a/color")
        s.say("omitted", "/items/b", "b is not drawn", { severity: "info" })
      })
      expect(Array.map(made.layout ?? [], (p) => [p.code, p.at])).toEqual([
        ["omitted", "/items/b"],
        ["wrong-value", "/items/a/color"]
      ])
      expect(made.layout?.[0]?.severity).toBe("info")
    }))

  it.effect("the colours it was drawn in, by name", () =>
    Effect.gen(function*() {
      const black = "#000000"
      const white = "#ffffff"
      // The accent is black by day and white by night, and the words of the look black: no one of them reads on both.
      const turned = Look.merge(look, {
        light: { accent: black, text: black, textOnAccent: black },
        dark: { accent: white, text: black, textOnAccent: black }
      })
      const s = sheet({}, { look: turned })
      const tint = s.tint("red", "accent", "/a")
      const ink = s.onFill("accent")
      const made = yield* s.done()
      expect(made.palette).toEqual({ [tint]: Look.tint(turned, "red").swatch, [ink]: { light: white, dark: black } })
    }))
})
