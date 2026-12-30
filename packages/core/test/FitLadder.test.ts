/** How `Fit.run` finds the drawing for a room: what the room is, the attempts and their order, what each is drawn with, and
 * what is said of the one kept. Every width and size here is given by the test, so each answer is worked out by hand. */
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as Fit from "@effect-diagram/core/Fit"
import * as Problem from "@effect-diagram/doc/Problem"
import type * as Layout from "@effect-diagram/layout/Layout"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Visual from "@effect-diagram/scene/Visual"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { asking, forms, widths, words } from "./attempts.ts"
import { measure } from "./fixtures.ts"

/** The three forms' drawing fitted to a room, its words `size` px. */
const fit = (width: number | undefined, size: number, authored: Layout.Settings = {}) =>
  Fit.run(asking(widths, size).draw, forms, {}, authored, { width })
const tried = ({ fit }: Scene.Scene) => Array.map(fit.tried, (t) => t.form)
const said = ({ fit }: Scene.Scene) => Array.map(fit.problems, (p) => `${p.code} ${p.at}: ${p.message}`)
/** One form that is never drawn tighter. */
const loose: ReadonlyArray<Fit.Form<unknown>> = [{ name: "only", tight: false }]

describe("the room", () => {
  const rooms: ReadonlyArray<readonly [string, number | undefined, number | undefined, string]> = [
    ["is none where no width is given", undefined, undefined, "wide"],
    ["is none where the width is not a number", NaN, undefined, "wide"],
    ["is none where the width has no end", Infinity, undefined, "wide"],
    ["is nothing where the width is under nothing", -40, 0, "rail"]
  ]
  for (const [name, width, given, form] of rooms) {
    it.effect(name, () => Effect.map(fit(width, 12), (s) => expect(s.fit).toMatchObject({ given, form })))
  }

  const edges: ReadonlyArray<readonly [string, room: number, drawn: number, fits: boolean]> = [
    ["holds a drawing half a pixel wider", 899.5, 900, true],
    ["does not hold one wider than that", 899.375, 900, false],
    ["of nothing holds a drawing of no width", 0, 0, true],
    ["of nothing does not hold the least of drawings", 0, 0.25, false]
  ]
  for (const [name, width, drawn, fits] of edges) {
    it.effect(name, () =>
      Effect.gen(function*() {
        const { fit } = yield* Fit.run(asking(() => drawn).draw, loose, {}, {}, { width })
        expect([fit.scale, fit.needed, Array.contains(Array.map(fit.problems, (p) => p.code), "scrolls")])
          .toEqual([1, drawn, !fits])
      }))
  }
})

describe("the text floor", () => {
  // Words of 16 px in a drawing 800 wide, and no form left to try: it is drawn as small as its words may be, and scrolls.
  const floors: ReadonlyArray<readonly [string, number | undefined, floor: number, needs: number]> = [
    ["is 12 px where none is given", undefined, 12, 600],
    ["is the one given", 13, 13, 650],
    ["is never under 11", 5, 11, 550],
    ["is 12 where it is not a number", NaN, 12, 600],
    ["is 12 where it has no end", Infinity, 12, 600],
    ["over the words' own size makes them no larger", 20, 16, 800]
  ]
  for (const [name, minText, smallestText, needs] of floors) {
    it.effect(name, () =>
      Effect.gen(function*() {
        const { fit } = yield* Fit.run(asking(() => 800, 16).draw, loose, {}, {}, { width: 100, minText })
        expect(fit).toMatchObject({ scale: smallestText / 16, smallestText, needed: 800 })
        expect(fit.problems[0]?.expected).toEqual({ room: 100, needs, overflow: needs - 100 })
      }))
  }

  it.effect("may be reached, and not passed, by scaling", () =>
    Effect.gen(function*() {
      const at = (width: number) => Fit.run(asking(() => 800, 16).draw, loose, {}, {}, { width })
      expect((yield* at(600)).fit).toMatchObject({ scale: 0.75, smallestText: 12, problems: [] })
      expect((yield* at(599)).fit).toMatchObject({
        scale: 0.75,
        problems: [{ code: "scrolls" }, { code: "text-floor" }]
      })
    }))

  it.effect("is held by the smallest words that say something", () =>
    Effect.gen(function*() {
      const drawn = words(800, 20, 14, 17, 9)
      const quiet = {
        ...drawn,
        marks: Array.map(drawn.marks, (m) => (m.id === "word-3" ? { ...m, lines: ["", ""] } : m))
      }
      const { fit } = yield* Fit.run(() => Effect.succeed(quiet), loose, {}, {}, { width: 720 })
      expect(fit).toMatchObject({ scale: 0.9, smallestText: 14 * 0.9, tried: [{ needed: 800, smallestText: 14 }] })
    }))

  it.effect("is not spoken of where a drawing has no words, which is never scaled to nothing", () =>
    Effect.gen(function*() {
      const drawn = yield* Fit.run(asking(() => 800, 0).draw, loose, {}, {}, { width: 0 })
      expect(drawn.fit).toMatchObject({ scale: 1, smallestText: 0 })
      expect(said(drawn)).toEqual(["scrolls : needs 800 px more than its 0; it scrolls"])
    }))
})

describe("the attempts", () => {
  // In a room of 1 nothing fits, and words at the floor cannot be scaled: every attempt is made.
  const both = (...names: ReadonlyArray<string>) => Array.flatMap(names, (n) => [n, `${n} (tight)`])
  const orders: ReadonlyArray<readonly [string, Layout.Settings, ReadonlyArray<string>]> = [
    ["take each form as it is and then tighter, in the type's order", {}, both("wide", "tall", "rail")],
    ["begin with the author's forms, in the author's order", { forms: ["rail", "tall"] }, both("rail", "tall", "wide")],
    ["pass over a form the type does not have", { forms: ["round", "tall"] }, both("tall", "wide", "rail")],
    ["are not made tighter where the author spaced the parts", { spacing: { node: 40 } }, ["wide", "tall", "rail"]],
    ["end with the forms that turn the author's direction", { direction: "TB" }, [
      ...both("wide", "tall", "rail"),
      "wide (turned)",
      "wide (tight) (turned)"
    ]],
    ["turn each form no tighter where the author spaced the parts", { direction: "TB", spacing: {} }, [
      "wide",
      "tall",
      "rail",
      "wide (turned)"
    ]],
    ["are of the drawing as written alone, never turned, where the author asks that", {
      forms: ["tall", "as-written"],
      direction: "TB"
    }, both("as-written")]
  ]
  for (const [name, authored, expected] of orders) {
    it.effect(name, () => Effect.map(fit(1, 12, authored), (s) => expect(tried(s)).toEqual(expected)))
  }

  it.effect("say each form the author names that the type does not have, and what there is", () =>
    Effect.gen(function*() {
      const drawn = yield* fit(1000, 12, { forms: ["round", "tall"] })
      expect(drawn.fit.form).toBe("tall")
      expect(said(drawn)).toEqual(["unhonored /layout/forms/0: no form here is named round: there is wide, tall, rail"])
      expect(said(yield* fit(1000, 12, { forms: ["tall", "rail"] }))).toEqual([])
    }))

  it.effect("are of the drawing as it is where a type has no forms", () =>
    Effect.gen(function*() {
      const { asked, draw } = asking(widths)
      const drawn = yield* Fit.run(draw, [], {}, { direction: "TB" }, { width: 450 })
      expect(drawn.fit).toMatchObject({ form: "as-is", needed: 400, problems: [] })
      expect(tried(drawn)).toEqual(both("as-is"))
      expect(Array.map(asked, (a) => a.settings.direction)).toEqual(["TB", "TB"])
    }))

  const spaced: ReadonlyArray<readonly [string, Layout.Settings["spacing"], Layout.Settings["spacing"]]> = [
    ["is 16 between parts and 24 between ranks where the form says none", undefined, { node: 16, rank: 24 }],
    ["is the same where the form is wider spaced", { node: 40, rank: 50 }, { node: 16, rank: 24 }],
    ["keeps what is tighter between the form's parts", { node: 10, rank: 50 }, { node: 10, rank: 24 }],
    ["keeps what is tighter between the form's ranks", { node: 40, rank: 20 }, { node: 16, rank: 20 }],
    ["is given where the form says but one of the two", { rank: 20 }, { node: 16, rank: 20 }],
    ["is not tried where the form is as tight", { node: 16, rank: 24 }, undefined],
    ["is not tried where the form is tighter", { node: 10, rank: 20 }, undefined]
  ]
  for (const [name, spacing, tighter] of spaced) {
    it.effect(`the tighter spacing ${name}`, () =>
      Effect.gen(function*() {
        const { asked, draw } = asking(() => 900)
        yield* Fit.run(draw, [{ name: "own", settings: () => ({ spacing }) }], {}, {}, { width: 1 })
        expect(Array.map(asked, (a) => a.settings.spacing)).toEqual(
          tighter === undefined ? [spacing] : [spacing, tighter]
        )
      }))
  }
})

describe("what an attempt is drawn with", () => {
  const own: Fit.Form<unknown> = {
    name: "own",
    settings: () => ({ engine: "grid", direction: "RL", spacing: { node: 40, rank: 50 }, routes: "straight" })
  }

  it.effect("is the author's settings, and the form's where the author says nothing, each of those a change", () =>
    Effect.gen(function*() {
      const { asked, draw } = asking(() => 500)
      const authored: Layout.Settings = { engine: "grid", direction: "LR", edgeLabels: "notes" }
      const { fit } = yield* Fit.run(draw, [own], {}, authored, { width: 500 })
      expect(asked).toMatchObject([{
        width: 500,
        settings: { ...authored, spacing: { node: 40, rank: 50 }, routes: "straight", rules: [] }
      }])
      expect(fit.changes).toEqual([
        { op: "add", path: "/layout/spacing", value: { node: 40, rank: 50 } },
        { op: "add", path: "/layout/routes", value: "straight" }
      ])
    }))

  it.effect("has the tighter spacing in place of the form's, as one change", () =>
    Effect.gen(function*() {
      const { draw } = asking(({ spacing }) => (spacing?.node === 16 ? 400 : 500))
      const { fit } = yield* Fit.run(draw, [own], {}, { engine: "grid" }, { width: 400 })
      expect(fit.changes).toEqual([
        { op: "add", path: "/layout/direction", value: "RL" },
        { op: "add", path: "/layout/spacing", value: { node: 16, rank: 24 } },
        { op: "add", path: "/layout/routes", value: "straight" }
      ])
    }))

  it.effect("has the author's rules for its form, each where it was written, then the form's own, which is no change", () =>
    Effect.gen(function*() {
      const { asked, draw } = asking(() => 500)
      const near = { _tag: "Near", targets: ["a", "b"] } as const
      const pin = { _tag: "Pin", part: "a", x: 5 } as const
      const rules = [near, { ...pin, form: "other" }, { ...pin, form: "ruled" }]
      const rank = { _tag: "Rank", targets: ["c"], rank: "first" } as const
      const ruled: Fit.Form<unknown> = { name: "ruled", settings: () => ({ rules: [rank] }) }
      const { fit } = yield* Fit.run(draw, [ruled], {}, { rules }, {})
      expect(asked[0]?.settings.rules).toEqual([
        { ...near, pointer: "/layout/rules/0" },
        { ...pin, pointer: "/layout/rules/2" },
        rank
      ])
      expect(fit.changes).toEqual([])
    }))

  it.effect("is asked of the form with the model and the room, a room of nothing where there is none", () =>
    Effect.gen(function*() {
      const calls: Array<readonly [string, unknown, number]> = []
      const form: Fit.Form<unknown> = {
        name: "own",
        settings: (model, width) => (calls.push(["settings", model, width]), {}),
        restate: (model, width) => (calls.push(["restate", model, width]), [])
      }
      yield* Fit.run(asking(() => 5).draw, [form], { id: "m" }, {}, { width: 70 })
      yield* Fit.run(asking(() => 5).draw, [form], { id: "n" }, {}, {})
      expect(calls).toEqual([["settings", { id: "m" }, 70], ["restate", { id: "m" }, 70], ["settings", { id: "n" }, 0]])
    }))

  const model = {
    title: "Long",
    "a/b": 1,
    nodes: [{ id: "a" }, { id: "b", label: "B" }, { id: "1", label: "C" }],
    box: { side: { width: 3 } }
  }
  const [a, b, one] = model.nodes
  const restatements: ReadonlyArray<readonly [string, ReadonlyArray<object>, object]> = [
    ["a field replaced", [{ op: "replace", path: "/title", value: "Short" }], { title: "Short" }],
    ["a field added", [{ op: "add", path: "/subtitle", value: "S" }], { subtitle: "S" }],
    ["a field deep inside", [{ op: "replace", path: "/box/side/width", value: 9 }], { box: { side: { width: 9 } } }],
    ["a field whose name holds a slash", [{ op: "replace", path: "/a~1b", value: 2 }], { "a/b": 2 }],
    ["a field of a part, by the part's id", [{ op: "remove", path: "/nodes/b/label" }], {
      nodes: [a, { id: "b" }, one]
    }],
    ["a part replaced, by its id before its place", [{ op: "replace", path: "/nodes/1", value: { id: "x" } }], {
      nodes: [a, b, { id: "x" }]
    }],
    ["a part taken out, by its place where no part has that id", [{ op: "remove", path: "/nodes/2" }], {
      nodes: [a, b]
    }],
    ["a part put in before another", [{ op: "add", path: "/nodes/b", value: { id: "x" } }], {
      nodes: [a, { id: "x" }, b, one]
    }],
    ["a part put in at the end", [{ op: "add", path: "/nodes/-", value: { id: "x" } }], {
      nodes: [a, b, one, { id: "x" }]
    }],
    ["one change after another", [{ op: "remove", path: "/nodes/a" }, { op: "remove", path: "/nodes/0" }], {
      nodes: [one]
    }],
    ["nothing at a part there is not", [{ op: "remove", path: "/nodes/z" }, { op: "remove", path: "/nodes/01" }], {}],
    ["nothing in a part there is not", [{ op: "add", path: "/nodes/z/label", value: "Z" }], {}],
    ["nothing in what holds no fields", [{ op: "add", path: "/title/x", value: 1 }], {}]
  ]
  for (const [name, patch, changed] of restatements) {
    it.effect(`has the form's restatement of the model: ${name}`, () =>
      Effect.gen(function*() {
        const { asked, draw } = asking(() => 5)
        const restate = () => patch as ReturnType<NonNullable<Fit.Form<unknown>["restate"]>>
        yield* Fit.run(draw, [{ name: "own", restate }], model, {}, { width: 70 })
        expect(asked).toMatchObject([{ width: 70 }])
        expect(asked[0]?.model).toEqual({ ...model, ...changed })
      }))
  }

  it.effect("has the title left out by a restatement that removes it", () =>
    Effect.gen(function*() {
      const { asked, draw } = asking(() => 5)
      const form: Fit.Form<unknown> = { name: "own", restate: () => [{ op: "remove", path: "/title" }] }
      yield* Fit.run(draw, [form], { title: "Long", kept: 1 }, {}, { width: 70 })
      expect(asked[0]?.model).toEqual({ kept: 1 })
    }))
})

describe("what is said of the drawing kept", () => {
  const cases: ReadonlyArray<readonly [string, width: number, size: number, Layout.Settings, ReadonlyArray<string>]> = [
    ["is nothing in the first form", 900, 12, {}, []],
    ["is nothing in the first form drawn tighter", 720, 12, {}, []],
    ["is its form in another", 500, 12, {}, ["form-changed /layout: drawn in the tall form to fit 500 px"]],
    ["is that it is tighter too in another", 400, 12, {}, [
      "form-changed /layout: drawn in the tall (tight) form to fit 400 px"
    ]],
    ["is how far it scrolls, and at what size its words are, where it does not fit", 100, 16, {}, [
      "form-changed /layout: drawn in the rail (tight) form to fit 100 px",
      "scrolls : needs 80 px more than its 100; it scrolls",
      "text-floor : text at the 12 px floor"
    ]],
    ["is each setting of the author's that a form wanted otherwise, but the direction", 100, 12, {
      direction: "TB",
      engine: "grid"
    }, [
      "form-changed /layout: drawn in the rail (tight) form to fit 100 px",
      "scrolls : needs 300 px more than its 100; it scrolls",
      "text-floor : text at the 12 px floor",
      "too-narrow /layout/engine: engine keeps the drawing from fitting"
    ]],
    ["is that its forms were kept from changing, where it is drawn as written", 100, 12, {
      forms: ["as-written"],
      engine: "grid"
    }, [
      "scrolls : needs 620 px more than its 100; it scrolls",
      "text-floor : text at the 12 px floor",
      "too-narrow /layout/forms: forms keeps the drawing from fitting"
    ]]
  ]
  for (const [name, width, size, authored, expected] of cases) {
    it.effect(name, () => Effect.map(fit(width, size, authored), (s) => expect(said(s)).toEqual(expected)))
  }

  it.effect("is that it is turned, though in the first form", () =>
    Effect.gen(function*() {
      const { draw } = asking(({ direction }) => (direction === "TB" ? 500 : 300))
      const drawn = yield* Fit.run(draw, forms.slice(0, 1), {}, { direction: "TB", spacing: {} }, { width: 350 })
      expect(said(drawn)).toEqual(["form-changed /layout: drawn in the wide (turned) form to fit 350 px"])
      expect(drawn.fit.problems[0]?.expected).toBe("wide")
      expect(drawn.fit.changes).toEqual([{ op: "replace", path: "/layout/direction", value: "LR" }])
    }))

  it.effect("ends with what the drawing said and changed itself", () =>
    Effect.gen(function*() {
      const own = Problem.make("omitted", "/nodes/a", "left out")
      const change = { op: "remove", path: "/nodes/a" } as const
      const drawn = words(300, 12)
      const draw = () => Effect.succeed({ ...drawn, fit: { ...drawn.fit, problems: [own], changes: [change] } })
      const { fit } = yield* Fit.run(draw, [{ ...loose[0], name: "only", settings: () => ({ engine: "x" }) }], {}, {}, {
        width: 200
      })
      expect(Array.map(fit.problems, (p) => p.code)).toEqual(["scrolls", "text-floor", "omitted"])
      expect(fit.changes).toEqual([{ op: "add", path: "/layout/engine", value: "x" }, change])
    }))
})

describe("what a form needs, asked before it is drawn", () => {
  /** The forms, each saying it needs `width` with words of `size` px, and who was asked, with what, in turn. */
  const needing = (width: number, size: number) => {
    const asks: Array<string> = []
    const list = Array.map(forms, (f): Fit.Form<unknown> => ({
      ...f,
      restate: () => [{ op: "add", path: "/form", value: f.name }],
      needs: (model, { settings, width: room }) => {
        asks.push(`${JSON.stringify(model)} in ${room}${settings.spacing ? ", tighter" : ""}`)
        return { width, smallestText: size, prepared: `${f.name}'s` }
      }
    }))
    return { asks, list }
  }
  const context = (settings: Layout.Settings, width: number | undefined, previous?: Visual.PreparedVisual) =>
    ({ settings, width, previous }) as Diagram.DrawAttempt

  it.effect("is asked of each attempt but the last, with the model as restated, and handed to its drawing", () =>
    Effect.gen(function*() {
      const { asks, list } = needing(10, 12)
      const { asked, draw } = asking(widths)
      yield* Fit.run(draw, list, {}, {}, { width: 100, context })
      expect(asks).toEqual([
        "{\"form\":\"wide\"} in 100",
        "{\"form\":\"wide\"} in 100, tighter",
        "{\"form\":\"tall\"} in 100",
        "{\"form\":\"tall\"} in 100, tighter",
        "{\"form\":\"rail\"} in 100"
      ])
      expect(Array.map(asked, (a) => a.prepared)).toEqual(["wide's", "wide's", "tall's", "tall's", "rail's", undefined])
    }))

  it.effect("is not asked of the last attempt before the turned ones, nor of those", () =>
    Effect.gen(function*() {
      const { asks, list } = needing(10, 12)
      const { asked, draw } = asking(widths)
      yield* Fit.run(draw, list.slice(0, 2), {}, { direction: "LR", spacing: {} }, { width: 100, context })
      expect(asks).toEqual(["{\"form\":\"wide\"} in 100, tighter"])
      expect(Array.map(asked, (a) => a.settings.direction)).toEqual(["LR", "LR", "TB"])
    }))

  it.effect("is not asked where there is no room to fit", () =>
    Effect.gen(function*() {
      const { asks, list } = needing(10, 12)
      yield* Fit.run(asking(widths).draw, list, {}, {}, { context })
      expect(asks).toEqual([])
    }))

  // One form never drawn tighter, then one that fits: the first is drawn unless its need says it cannot be kept.
  const needs: ReadonlyArray<readonly [string, room: number, width: number, size: number, drawn: boolean]> = [
    ["of half a pixel more than the room is drawn", 700, 700.5, 12, true],
    ["of more than that, with words at the floor, is passed by", 700, 700.75, 12, false],
    ["of more, with words that may be scaled to the floor, is drawn", 600, 800, 16, true],
    ["of more than scaling to the floor gives is passed by", 599, 800, 16, false],
    ["of any width with no words is drawn", 1, 800, 0, true],
    ["of any width is passed by in a room of nothing", 0, 800, 0, false]
  ]
  for (const [name, room, width, smallestText, drawn] of needs) {
    it.effect(`one ${name}`, () =>
      Effect.gen(function*() {
        const { asked, draw } = asking(({ engine }) => (engine === "first" ? 5000 : 0))
        const first: Fit.Form<unknown> = {
          name: "first",
          tight: false,
          settings: () => ({ engine: "first" }),
          needs: () => ({ width, smallestText })
        }
        const { fit } = yield* Fit.run(draw, [first, { name: "second" }], {}, {}, { width: room, context })
        expect(Array.map(asked, (a) => a.settings.engine)).toEqual(drawn ? ["first", undefined] : [undefined])
        expect(fit.tried[0]).toEqual(
          drawn ? { form: "first", needed: 5000, smallestText: 12 } : { form: "first", needed: width, smallestText }
        )
      }))
  }

  it.effect("passes an attempt by that could be scaled, where the same form is still to be drawn tighter", () =>
    Effect.gen(function*() {
      const { asked, draw } = asking(widths, 16)
      const list: ReadonlyArray<Fit.Form<unknown>> = [{ name: "own", needs: () => ({ width: 800, smallestText: 16 }) }]
      yield* Fit.run(draw, [...list, ...forms], {}, {}, { width: 720, context })
      expect(Array.map(asked, (a) => a.settings.spacing)).toEqual([{ node: 16, rank: 24 }])
    }))
})

describe("an attempt drawn from the last drawing", () => {
  /** What each attempt in 650 px was given to start from, where the last drawing was fitted to `width`. */
  const from = (width: number, own: Partial<Scene.Fit> = {}) =>
    Effect.gen(function*() {
      const last = yield* fit(width, 14)
      const kept = { ...last, fit: { ...last.fit, ...own } }
      const previous = yield* Visual.prepare(Visual.fromScene(kept), { measure })
      const { asked, draw } = asking(widths, 14)
      yield* Fit.run(draw, forms, {}, {}, { width: 650, previous })
      return Array.map(asked, (a) => a.previous === previous)
    })

  it.effect("is the one that drew it: the form as it is, or drawn tighter", () =>
    Effect.gen(function*() {
      expect(yield* from(900)).toEqual([true, false])
      expect(yield* from(720)).toEqual([false, true])
      expect(yield* from(500)).toEqual([false, false])
    }))

  it.effect("is found though the drawing changed something of its own after", () =>
    Effect.gen(function*() {
      const { fit: { changes } } = yield* fit(900, 14)
      const own = { op: "remove", path: "/nodes/a" } as const
      expect(yield* from(900, { changes: [...changes, own] })).toEqual([true, false])
    }))
})
