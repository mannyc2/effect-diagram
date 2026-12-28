/**
 * What `Visual.prepare` and `Visual.compile` go by when not told: the host's fonts and the look in effect. What a
 * preparation takes over from the one before it (`previous`), which never shows in the drawing. How a layout of one's own
 * places its children, and fails. And when a scene brought in stays the scene it is.
 */
import * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Visual from "@effect-diagram/scene/Visual"
import * as Text from "@effect-diagram/text/Text"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Inspectable from "effect/Inspectable"
import * as Option from "effect/Option"
import { half, measure } from "./fixtures.ts"
import { box, look, prepare } from "./visuals.ts"

const a = Visual.ref("a")

describe("the fonts words are measured in", () => {
  const face: Text.Font = { family: "own", size: 11, weight: 300, lineHeight: 2 }
  const words = Visual.text("w", { font: face })
  const solve = () => ({ size: { width: 0, height: 0 }, positions: new Map([["x", { x: 0, y: 0 }]]) })
  const places: ReadonlyArray<readonly [string, Visual.Visual]> = [
    ["alone", words],
    ["in a row", Visual.row([words])],
    ["in a column", Visual.column([words])],
    ["in a grid", Visual.grid([words], { columns: 1 })],
    ["in a stack", Visual.zStack([words])],
    ["on a canvas", Visual.canvas([words])],
    ["with room around", Visual.pad(words, 1)],
    ["behind a visual", Visual.withBackdrop(Visual.empty, words)],
    ["before a backdrop", Visual.withBackdrop(words, Visual.empty)],
    ["laid over", Visual.withOverlay(Visual.empty, [words])],
    ["under an overlay", Visual.withOverlay(words, [Visual.empty])],
    ["beside another", Visual.beside(Visual.empty, words, { direction: { x: 1, y: 0 } })],
    ["with another beside", Visual.beside(words, Visual.empty, { direction: { x: 1, y: 0 } })],
    ["under a prefix", Visual.qualify(words, "p")],
    ["sealed", Visual.localize(words)],
    [
      "in a layout of one's own",
      Visual.customLayout({ key: "k", version: 1, children: [{ id: "x", visual: words }], solve })
    ],
    ["on a line", Visual.withOverlay(box("a", 1, 1), [Visual.connect(a.left, a.right, { label: words })])],
    ["in a note", Visual.withOverlay(box("a", 1, 1), [Visual.callout(a.left, words)])],
    ["on a frame", Visual.withRelations(box("a", 1, 1), [Visual.surround([a], { label: words })])]
  ]
  for (const [name, visual] of places) {
    it.effect(`are asked of the host once: words ${name}`, () =>
      Effect.gen(function*() {
        const asked: Array<ReadonlyArray<Text.Font>> = []
        const metrics = Text.TextMetrics.of({
          prepare: (fonts) => Effect.sync(() => (asked.push(fonts), measure))
        })
        yield* Visual.compile(visual, { look }).pipe(Effect.provideService(Text.TextMetrics, metrics))
        expect(asked.length).toBe(1)
        expect(asked[0]).toContainEqual(face)
      }))
  }

  it.effect("are the look's for body text and labels when the visual has no words", () =>
    Effect.gen(function*() {
      const asked: Array<Text.Font> = []
      const metrics = Text.TextMetrics.of({ prepare: (fonts) => Effect.sync(() => (asked.push(...fonts), measure)) })
      yield* Visual.compile(Visual.empty, { look }).pipe(Effect.provideService(Text.TextMetrics, metrics))
      expect(Array.map(asked, (f) => [f.family, f.size, f.weight])).toEqual([["half", 16, 400], ["half", 16, 500]])
    }))

  it.effect("measure as the host says, and by the widths built in where it can't", () =>
    Effect.gen(function*() {
      const v = Visual.text("iiii")
      const given = Text.TextMetrics.of({ prepare: () => Effect.succeed(measure) })
      const failing = Text.TextMetrics.of({
        prepare: () => Effect.fail(new Text.FontError({ family: "half", reason: "none here" }))
      })
      const width = (metrics: typeof given) =>
        Visual.prepare(v, { look }).pipe(
          Effect.map((p) => p.size.width),
          Effect.provideService(Text.TextMetrics, metrics)
        )
      const builtin = yield* Visual.prepare(v, { look, measure: Text.measureBuiltin })
      expect(yield* width(given)).toBe(32)
      expect(yield* width(failing)).toBe(builtin.size.width)
      expect(builtin.size.width).not.toBe(32)
    }))

  it.effect("aren't asked for when a measure is told", () =>
    Effect.gen(function*() {
      const metrics = Text.TextMetrics.of({ prepare: () => Effect.die("asked") })
      const v = Visual.text("aa")
      const { compiled, prepared } = yield* Effect.gen(function*() {
        const compiled = yield* Visual.compile(v, { look, measure })
        return { compiled, prepared: yield* Visual.prepare(v, { look, measure }) }
      }).pipe(Effect.provideService(Text.TextMetrics, metrics))
      expect([compiled.width, prepared.size.width]).toEqual([16, 16])
    }))
})

describe("the look a visual is drawn in", () => {
  const wide = Look.merge(look, { metrics: { stroke: { border: 9 } } })
  const borderOf = (scene: Scene.Scene) => Array.map(scene.marks, (m) => m.paint?.strokeWidth)
  const metrics = Text.TextMetrics.of({ prepare: () => Effect.succeed(measure) })
  const ways: ReadonlyArray<
    readonly [string, (o: Visual.CompileOptions) => Effect.Effect<Scene.Scene, Visual.LayoutError>]
  > = [
    ["compile", (o) => Visual.compile(box("a", 1, 1), { ...o, measure })],
    ["prepare", (o) => Effect.map(Visual.prepare(box("a", 1, 1), { ...o, measure }), (p) => p.scene)],
    [
      "compile with the host's fonts",
      (o) => Visual.compile(box("a", 1, 1), o).pipe(Effect.provideService(Text.TextMetrics, metrics))
    ],
    [
      "prepare with the host's fonts",
      (o) =>
        Effect.map(Visual.prepare(box("a", 1, 1), o), (p) => p.scene).pipe(
          Effect.provideService(Text.TextMetrics, metrics)
        )
    ]
  ]
  for (const [name, way] of ways) {
    it.effect(`is the one in effect for ${name}, unless it is told one`, () =>
      Effect.gen(function*() {
        expect(borderOf(yield* way({}))).toEqual([9])
        expect(borderOf(yield* way({ look }))).toEqual([2])
      }).pipe(Effect.provideService(Look.Current, wide)))
  }
})

describe("a layout of one's own, prepared again", () => {
  /** A layout that puts its one child at the corner and says when it runs. */
  const counted = () => {
    const ran = { times: 0 }
    const layout = (version = 1, child = box("a", 10, 20)) =>
      Visual.customLayout({
        key: "counted",
        version,
        children: [{ id: "a", visual: child }],
        // A new closure each time, as a render makes one: the key and the version stand for it.
        solve: (sizes) => {
          ran.times++
          return { size: sizes.get("a") ?? { width: 0, height: 0 }, positions: new Map([["a", { x: 0, y: 0 }]]) }
        }
      })
    return { ran, layout }
  }
  const given: Visual.CompileOptions & { readonly measure: Text.Measure } = { measure, look }

  type Case = readonly [
    name: string,
    next: (layout: (version?: number, child?: Visual.Visual) => Visual.Visual) => Visual.Visual,
    options: Partial<typeof given>,
    times: number
  ]
  const cases: ReadonlyArray<Case> = [
    ["isn't solved again for the same visual", (layout) => layout(), {}, 1],
    [
      "isn't solved again where it stands elsewhere",
      (layout) => Visual.pad(Visual.row([box("z", 5, 5), layout()]), 3),
      {},
      1
    ],
    ["is solved again under another version", (layout) => layout(2), {}, 2],
    ["is solved again for another child", (layout) => layout(1, box("a", 11, 20)), {}, 2],
    ["is solved again in another width", (layout) => layout(), { width: 300 }, 2],
    ["is solved again in another height", (layout) => layout(), { height: 300 }, 2],
    ["is solved again in another look", (layout) => layout(), { look: Look.standard }, 2],
    ["is solved again under another measure", (layout) => layout(), { measure: Text.measureBuiltin }, 2]
  ]
  for (const [name, next, options, times] of cases) {
    it.effect(name, () =>
      Effect.gen(function*() {
        const { layout, ran } = counted()
        const previous = yield* Visual.prepare(layout(), given)
        yield* Visual.prepare(next(layout), { ...given, ...options, previous })
        expect(ran.times).toBe(times)
      }))
  }

  it.effect("isn't solved again however many preparations on", () =>
    Effect.gen(function*() {
      const { layout, ran } = counted()
      const one = yield* Visual.prepare(layout(), given)
      const two = yield* Visual.prepare(layout(), { ...given, previous: Option.some(one) })
      const three = yield* Visual.prepare(layout(), { ...given, previous: two })
      expect(ran.times).toBe(1)
      expect(three.scene).toEqual(one.scene)
    }))

  it.effect("is solved with none before it, or with one that isn't prepare's", () =>
    Effect.gen(function*() {
      const { layout, ran } = counted()
      const one = yield* Visual.prepare(layout(), given)
      yield* Visual.prepare(layout(), { ...given, previous: Option.none() })
      expect(ran.times).toBe(2)
      yield* Visual.prepare(layout(), {
        ...given,
        previous: { ...one, [Visual.PreparedTypeId]: Visual.PreparedTypeId }
      })
      expect(ran.times).toBe(2)
    }))

  it.effect("standing twice in one visual is solved once", () =>
    Effect.gen(function*() {
      const { layout, ran } = counted()
      yield* Visual.prepare(Visual.row([layout(), layout()]), given)
      expect(ran.times).toBe(1)
    }))
})

describe("a visual prepared after another", () => {
  const b = Visual.ref("b")
  const words = (text: string) => Visual.text(text).pipe(Visual.bind(a))
  const pair = (text: string) => Visual.canvas([words(text), box("b", 20, 10)], { width: 200, height: 50 })
  const related = (...relations: ReadonlyArray<Visual.Relation>) =>
    pair("some words").pipe(Visual.withRelations(relations))
  const spaced = (spacing: number) => related(Visual.distribute("horizontal", [b, a], { spacing }))
  const lined = pair("some words").pipe(Visual.withOverlay([Visual.connect(b.right, a.left, { id: "e" })]))

  const edits: ReadonlyArray<readonly [string, Visual.Visual, Visual.Visual]> = [
    ["the same", pair("some words"), pair("some words")],
    ["with other words", pair("some words"), pair("others")],
    // What a relation moved in the first is where it was laid, in the second.
    ["with its relations gone", related(Visual.align("left", [b, a]), Visual.align("top", [a, b])), related()],
    ["with a relation", related(), spaced(7)],
    ["with its relation given another number", spaced(7), spaced(9)],
    ["under another prefix", lined.pipe(Visual.qualify("p")), lined.pipe(Visual.qualify("q"))],
    ["sealed", lined, lined.pipe(Visual.localize)],
    ["placed elsewhere", Visual.canvas([lined]), Visual.canvas([lined.pipe(Visual.place({ x: 9, y: 8 }))])],
    ["held in a pose", lined, lined.pipe(Visual.withPose({ rotate: 5 }))]
  ]
  for (const [name, before, after] of edits) {
    it.effect(`is drawn as if it were the first: ${name}`, () =>
      Effect.gen(function*() {
        const previous = yield* prepare(before)
        const next = yield* Visual.prepare(after, { measure, look, previous })
        const afresh = yield* prepare(after)
        expect(next.scene).toEqual(afresh.scene)
        expect(next.size).toEqual(afresh.size)
      }))
  }

  it.effect("wraps its words anew in another width", () =>
    Effect.gen(function*() {
      const v = Visual.text("aa bb")
      const previous = yield* prepare(v, { width: 40 })
      const next = yield* Visual.prepare(v, { measure, look, previous, width: 39 })
      expect([previous.size, next.size]).toEqual([{ width: 40, height: 16 }, { width: 16, height: 32 }])
    }))

  it.effect("measures its words anew under another measure", () =>
    Effect.gen(function*() {
      const v = Visual.text("aa")
      const previous = yield* prepare(v)
      // Each character as wide as the font is high: twice as wide.
      const wide = Text.fromTables(new Map([["half", { ...half, advance: () => 2 }]]))
      const next = yield* Visual.prepare(v, { measure: wide, look, previous })
      expect([previous.size.width, next.size.width]).toEqual([16, 32])
    }))
})

describe("a layout of one's own, placing its children", () => {
  const solved = (layout: Partial<Visual.LayoutResult>, seen: Array<unknown> = []) =>
    Visual.customLayout({
      key: "own",
      version: 1,
      children: [{ id: "first", visual: box("a", 10, 20) }, { id: "second", visual: box("b", 20, 10) }],
      solve: (sizes, constraints) => {
        seen.push([...sizes], constraints)
        return {
          size: { width: 100, height: 40 },
          positions: new Map([["first", { x: 25, y: 3 }], ["second", { x: 0, y: 7 }]]),
          ...layout
        }
      }
    })

  it.effect("is told their sizes and the room there is, and is as large as it says", () =>
    Effect.gen(function*() {
      const seen: Array<unknown> = []
      const prepared = yield* prepare(Visual.pad(solved({}, seen), 10), { width: 300, height: 200 })
      expect(seen).toEqual([
        [["first", { width: 10, height: 20 }], ["second", { width: 20, height: 10 }]],
        { minW: 0, maxW: 280, minH: 0, maxH: 180 }
      ])
      expect(prepared.size).toEqual({ width: 120, height: 60 })
      expect(prepared.boxOf("a")).toEqual(Option.some({ x: 35, y: 13, width: 10, height: 20 }))
      expect(prepared.boxOf("b")).toEqual(Option.some({ x: 10, y: 17, width: 20, height: 10 }))
    }))

  it.effect("draws its own marks and its routes under them, a route as an edge", () =>
    Effect.gen(function*() {
      const extra: Scene.Mark = { _tag: "Rect", id: "ground", role: "decoration", x: 1, y: 2, width: 3, height: 4 }
      const routes = new Map([["r", [{ x: 0, y: 0 }, { x: 30, y: 0 }]]])
      const { scene } = yield* prepare(Visual.pad(solved({ extraMarks: [extra], routes }), 5))
      const [ground, route, ...boxes] = scene.marks
      expect(ground).toMatchObject({ role: "decoration", x: 6, y: 7 })
      expect(route).toMatchObject({ role: "edge", paint: { stroke: "edge", strokeWidth: 1 } })
      expect(route && Scene.bounds([route])).toMatchObject({ x: 5, y: 5, width: 30 })
      expect(Array.map(boxes, (m) => m.id)).toEqual(["a", "b"])
    }))
})

describe("a layout of one's own that fails", () => {
  const size = { width: 10, height: 10 }
  const failure = (solve: Visual.CustomLayoutOptions["solve"]) =>
    Effect.flip(
      prepare(Visual.customLayout({ key: "k", version: 1, children: [{ id: "a", visual: box("a", 10, 10) }], solve }))
    )
  const told = (e: Visual.LayoutError) => [e.reason, e.node, e.dimensions, e.owners]
  const nothing = () => Object.create({})

  // What a caller without types may give: `nothing` is an object of no type, so these pass for results.
  const others: ReadonlyArray<readonly [string, () => Visual.LayoutResult]> = [
    ["nothing", () => Reflect.get({}, "none")],
    ["null", () => Object.getPrototypeOf(Object.prototype)],
    ["an empty object", nothing],
    ["a size alone", () => Object.assign(nothing(), { size })],
    ["places alone", () => Object.assign(nothing(), { positions: new Map([["a", { x: 0, y: 0 }]]) })],
    ["places that are no map", () => Object.assign(nothing(), { size, positions: {} })]
  ]
  for (const [name, give] of others) {
    it.effect(`is told by its key when it gives ${name} for a result, at once or later`, () =>
      Effect.gen(function*() {
        const expected = ["SolverFailed", "k", [], ["customLayout(k)"]]
        expect(told(yield* failure(give))).toEqual(expected)
        expect(told(yield* failure(() => Effect.sync(give)))).toEqual(expected)
      }))
  }

  it.effect("keeps a failure of its own, thrown or given", () =>
    Effect.gen(function*() {
      const own = new Visual.LayoutError({ reason: "NotConverged", node: "k", dimensions: ["left"], owners: ["mine"] })
      expect(yield* failure(() => Effect.fail(own))).toEqual(own)
      expect(
        yield* failure(() => {
          throw own
        })
      ).toEqual(own)
    }))

  it.effect("is told which child it left out", () =>
    Effect.gen(function*() {
      const e = yield* failure(() => ({ size, positions: new Map() }))
      expect(told(e)).toEqual(["Unresolved", "a", ["left", "top"], ["customLayout(k)"]])
    }))
})

describe("a scene that stays the scene it is", () => {
  const scene: Scene.Scene = {
    ...Scene.empty(30, 20),
    type: "chart",
    engine: "own",
    marks: [{ _tag: "Rect", id: "m", role: "node", x: 5, y: 6, width: 10, height: 10 }]
  }
  const whole = Visual.fromScene(scene)
  const behind = (backdrop: Visual.Visual) => Visual.withBackdrop(whole, backdrop)

  it.effect("keeps its type and engine with a visual drawn behind it, that visual's marks first", () =>
    Effect.gen(function*() {
      const { scene: out } = yield* prepare(behind(box("back", 5, 5)))
      expect([out.type, out.engine, out.width, out.height]).toEqual(["chart", "own", 30, 20])
      expect(Array.map(out.marks, (m) => m.id)).toEqual(["back", "m"])
    }))

  type Live = readonly [string, Visual.EvaluateOptions]
  const lives: ReadonlyArray<Live> = [
    ["a live pose", { poses: new Map([["m", { x: 1 }]]) }],
    ["a live opacity", { opacities: new Map([["m", 0.5]]) }],
    ["a live paint", { paints: new Map([["m", { fill: "#f00" }]]) }],
    ["a camera", { camera: [1, 0, 0, 1, 5, 5] }]
  ]
  for (const [name, live] of lives) {
    it.effect(`is part of a new drawing under ${name}, alone and with a visual behind it`, () =>
      Effect.gen(function*() {
        const alone = Visual.evaluate(yield* prepare(whole), live)
        const pair = Visual.evaluate(yield* prepare(behind(box("back", 5, 5))), live)
        expect([alone.type, pair.type]).toEqual(["visual", "visual"])
      }))
  }

  const changes: ReadonlyArray<readonly [string, (v: Visual.Visual) => Visual.Visual]> = [
    ["an id", Visual.withId("x")],
    ["a prefix", Visual.qualify("p")],
    ["a pose", Visual.withPose({ x: 1 })],
    ["an opacity", Visual.withOpacity(0.5)]
  ]
  for (const [name, change] of changes) {
    it.effect(`is part of a new drawing given ${name}, alone, behind a visual, or the two given it`, () =>
      Effect.gen(function*() {
        const scenes = yield* Effect.forEach(
          [change(whole), Visual.withBackdrop(change(whole), Visual.empty), change(behind(Visual.empty))],
          (v) => prepare(v),
          { concurrency: 1 }
        )
        expect(Array.map(scenes, (p) => p.scene.type)).toEqual(["visual", "visual", "visual"])
      }))
  }

  it.effect("is part of a new drawing where the drawing isn't its size", () =>
    Effect.gen(function*() {
      const cut = yield* prepare(whole, { width: 29 })
      const wider = yield* prepare(behind(box("back", 31, 5)))
      const higher = yield* prepare(behind(box("back", 5, 21)))
      expect([cut.scene.type, wider.scene.type, higher.scene.type]).toEqual(["visual", "visual", "visual"])
      expect([wider.size, higher.size]).toEqual([{ width: 31, height: 20 }, { width: 30, height: 21 }])
    }))

  it.effect("made elsewhere, draws nothing live and is no layout to repaint", () =>
    Effect.gen(function*() {
      const own = yield* prepare(whole)
      // As a diagram's drawing gives itself: the public fields and the brand, nothing more.
      const theirs: Visual.PreparedVisual = {
        [Visual.PreparedTypeId]: Visual.PreparedTypeId,
        scene,
        size: own.size,
        boxOf: () => Option.none(),
        toJSON: () => null,
        toString: () => "",
        [Inspectable.NodeInspectSymbol]: () => null
      }
      expect(Visual.evaluate(theirs, { opacities: new Map([["m", 0.5]]) })).toBe(scene)
      expect(Visual.repaint(theirs, whole)).toEqual(Option.none())
    }))
})
