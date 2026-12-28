/** What `Diagram.draw` gives a type's drawing to draw with, what it makes of what the drawing gives, and what it says when
 * there is none. The types here are one drawing each, so all else in a picture is the draw's. */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Layout from "@effect-diagram/layout/Layout"
import * as Solver from "@effect-diagram/layout/Solver"
import * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Visual from "@effect-diagram/scene/Visual"
import * as Text from "@effect-diagram/text/Text"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { words } from "./attempts.ts"
import { box, type Loose, sceneOf, still, typed, watched, word } from "./drawables.ts"
import { measure, measured } from "./fixtures.ts"

const toJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))
const fromJson = Schema.decodeEffect(Schema.fromJsonString(Schema.Unknown))
/** What a reader of its JSON gets of a value. */
const asJson = (value: unknown) => Effect.flatMap(toJson(value), fromJson)

/** The standard look with some of its measures changed. */
const lookWith = (metrics: Look.Override["metrics"]) => Look.merge(Look.standard, { metrics })
/** A look, or a model's own, whose lines are `px` wide. */
const edge = (px: number) => ({ metrics: { stroke: { edge: px } } })

describe("what a drawing is given", () => {
  it.effect("is the look given, else the one around the draw; the model's own over it, and what that says of its type last", () =>
    Effect.gen(function*() {
      const { attempts, type } = watched()
      const look = Look.merge(Look.standard, edge(6))
      yield* Diagram.draw(type, {})
      yield* Effect.gen(function*() {
        yield* Diagram.draw(type, {})
        yield* Diagram.draw(type, {}, { look })
        yield* Diagram.draw(type, { look: { ...edge(7), types: { other: edge(9) } } }, { look })
        yield* Diagram.draw(type, { look: { ...edge(7), types: { toy: edge(8), other: edge(9) } } }, { look })
      }).pipe(Effect.provideService(Look.Current, Look.merge(Look.standard, edge(5))))
      expect(Array.map(attempts, (a) => a.look.metrics.stroke.edge))
        .toEqual([Look.standard.metrics.stroke.edge, 5, 6, 7, 8])
    }).pipe(Effect.provide(measured)))

  it.effect("is the model's layout settings, those of the draw over them", () =>
    Effect.gen(function*() {
      const { attempts, type } = watched()
      yield* Diagram.draw(type, { layout: { direction: "TB", routes: "straight" } }, { layout: { direction: "RL" } })
      yield* Diagram.draw(type, { layout: "wide" }, { layout: { direction: "BT" } })
      expect(Array.map(attempts, (a) => [a.settings.direction, a.settings.routes]))
        .toEqual([["RL", "straight"], ["BT", undefined]])
    }).pipe(Effect.provide(measured)))

  const rooms: ReadonlyArray<readonly [string, number | undefined, Readonly<Record<string, number>>, number]> = [
    ["the one given", 900, {}, 900],
    ["the look's reading width where none is given", undefined, {}, 700],
    ["no wider than the look has its type", 900, { toy: 400, other: 300 }, 400],
    ["as given where the look holds another type alone", 900, { other: 300 }, 900],
    ["no wider than the look has its type where none is given", undefined, { toy: 400 }, 400],
    ["the one given where the look has its type wider", 300, { toy: 400 }, 300]
  ]
  for (const [name, width, maxWidth, expected] of rooms) {
    it.effect(`is a room: ${name}`, () =>
      Effect.gen(function*() {
        const { attempts, type } = watched()
        const { scene } = yield* Diagram.draw(type, {}, { width, look: lookWith({ readingWidth: 700, maxWidth }) })
        expect([attempts[0]?.width, scene.fit.given]).toEqual([expected, expected])
      }).pipe(Effect.provide(measured)))
  }

  it.effect("is every engine the draw offers, the type's own first", () =>
    Effect.gen(function*() {
      const engine = (name: string) => Layout.engine({ ...Layout.grid, name })
      const { attempts, type } = watched({ engines: [engine("mine"), engine("too")] })
      yield* Effect.provide(Diagram.draw(type, {}), Layout.register([engine("theirs")]))
      expect(Array.map(attempts[0]?.engines ?? [], (e) => e.name)).toEqual(["mine", "too", "theirs"])
    }).pipe(Effect.provide(measured)))

  it.effect("is the last drawing, given as its scene or as a prepared visual", () =>
    Effect.gen(function*() {
      const { attempts, type } = watched()
      const last = yield* Diagram.draw(type, {})
      yield* Diagram.draw(type, {}, { previous: last.scene })
      yield* Diagram.draw(type, {}, { previous: last.prepared })
      expect(Array.map(attempts, (a) => a.previous?.scene)).toEqual([undefined, last.scene, last.scene])
      expect(attempts[2]?.previous).toBe(last.prepared)
    }).pipe(Effect.provide(measured)))

  it.effect("is a measure of the faces it is drawn in: the model's own where its look names them, its type's over those", () =>
    Effect.gen(function*() {
      const { attempts, type } = watched()
      const asked: Array<ReadonlyArray<string>> = []
      const service = Text.TextMetrics.of({
        prepare: (fonts) =>
          Effect.sync(() => {
            asked.push(Array.map(fonts, (f) => f.family))
            return measure
          })
      })
      const { font, mono } = Look.standard.metrics
      const metrics = { font: { ...font, family: "Own" }, mono: { ...mono, family: "Other" } }
      const types = { toy: { metrics: { mono: { ...mono, family: "Own Mono" } } } }
      yield* Effect.provideService(Diagram.draw(type, { look: { metrics, types } }), Text.TextMetrics, service)
      expect(asked).toEqual([["Own", "Own Mono"]])
      expect(attempts[0]?.measure).toBe(measure)
    }))

  it.effect("is the style its look's rules give a part, by a field the type works out for them, over the type's own", () =>
    Effect.gen(function*() {
      const { attempts, type } = watched({
        derive: (model) => ({ ...model, nodes: [{ id: "a", depth: 1 }, { id: "b", depth: 2 }] }),
        styles: () => [["nodes/a", { stroke: "edge", fill: "subtle" }], ["nodes/b", { stroke: "edge" }]]
      })
      const rules = [Look.rule({ collection: "nodes", where: { depth: { is: 2 } } }, { stroke: "accent" })]
      yield* Diagram.draw(type, { nodes: [{ id: "a" }, { id: "b" }], look: { rules } })
      const style = attempts[0]?.style
      expect([style?.("nodes/a", "node"), style?.("nodes/b", "node")])
        .toMatchObject([{ stroke: "edge", fill: "subtle" }, { stroke: "accent" }])
    }).pipe(Effect.provide(measured)))
})

describe("what is made of what a drawing gives", () => {
  const own = { ...Scene.empty(9, 9), type: "mine", title: "Drawn", description: "As drawn." }
  const bare = Scene.empty(9, 9)
  const describes = { describe: (model: Loose) => `Words for ${globalThis.String(model["title"])}.` }
  const names: ReadonlyArray<readonly [string, Scene.Scene, typeof describes | {}, Loose, ReadonlyArray<string>]> = [
    ["its own type, title and words", own, describes, { title: "Model", description: "As told." }, [
      "mine",
      "Drawn",
      "As drawn."
    ]],
    ["else the type's name and the model's title and words", bare, describes, {
      title: "Model",
      description: "As told."
    }, [
      "toy",
      "Model",
      "As told."
    ]],
    ["else the words its type has for the model", bare, describes, { title: "Model" }, [
      "toy",
      "Model",
      "Words for Model."
    ]],
    ["else none", { ...bare, type: "" }, {}, {}, ["toy", "", ""]],
    ["none where the model's are blank, or no text", bare, {}, { title: " ", description: 5 }, ["toy", "", ""]]
  ]
  for (const [name, scene, says, model, expected] of names) {
    it.effect(`is a scene with ${name}`, () =>
      Effect.gen(function*() {
        const drawn = yield* Diagram.draw(still(scene, says), model)
        expect([drawn.scene.type, drawn.scene.title, drawn.scene.description]).toEqual(expected)
        expect(drawn.model).toBe(model)
      }).pipe(Effect.provide(measured)))
  }

  it.effect("is every problem on the way: the lint's, the layout's, the fit's, the look's, then those of the words and marks", () =>
    Effect.gen(function*() {
      // Two words at one place, one in a pale grey on white, and a box at no place, 800 wide in all.
      const pale = word("nodes/a", { paint: { fill: "#999999" } })
      const lost = box("nodes/c", { x: NaN })
      const layout = [Problem.make("unhonored", "/layout/rules/0", "not placed")]
      const type = still({ ...sceneOf(pale, word("nodes/b"), lost), width: 800, layout }, {
        lint: [() => [Problem.make("omitted", "/first", "one")], () => [Problem.make("omitted", "/second", "two")]],
        describe: () => {
          throw new Error("no words")
        }
      })
      const nodes = [{ id: "a" }, { id: "b" }, { id: "c" }]
      const rules = [Look.rule({ collection: "nodes" }, { shape: "pill" })]
      const { problems } = yield* Diagram.draw(type, { nodes, look: { rules } }, { width: 100 })
      expect(Array.map(problems, (p) => `${p.code} ${p.at}`)).toEqual([
        "omitted /first",
        "omitted /second",
        "unhonored /layout/rules/0",
        "scrolls ",
        "text-floor ",
        "unhonored /look/rules/0/set/shape",
        "omitted ",
        "omitted /nodes/c",
        "overlap /nodes/b",
        "low-contrast /nodes/a"
      ])
      expect(problems[6]?.message).toBe("the toy `describe` threw: no words")
    }).pipe(Effect.provide(measured)))

  it.effect("says once of a part that its words do not read, where its drawing said so", () =>
    Effect.gen(function*() {
      const pale = { paint: { fill: "#999999" } }
      const scene = sceneOf(word("nodes/a", pale), word("nodes/b", { ...pale, y: 40 }))
      const layout = [Problem.make("low-contrast", "/nodes/a", "said by the drawing")]
      const { problems } = yield* Diagram.draw(still({ ...scene, layout }), {})
      expect(Array.map(problems, (p) => [p.at, p.message === "said by the drawing"]))
        .toEqual([["/nodes/a", true], ["/nodes/b", false]])
    }).pipe(Effect.provide(measured)))

  it.effect("is painted in the look by its rules, but for what the type draws itself in the form drawn", () =>
    Effect.gen(function*() {
      const model = { nodes: [{ id: "a" }], look: { rules: [Look.rule({ collection: "nodes" }, { fill: "accent" })] } }
      const scene = sceneOf(box("nodes/a", { paint: { fill: "subtle" } }))
      const fillOf = (own: Partial<Diagram.Drawable<Loose>>) =>
        Effect.map(Diagram.draw(still(scene, own), model), (d) => d.scene.marks[0]?.paint?.fill)
      expect(yield* fillOf({})).toBe("accent")
      expect(yield* fillOf({ draws: ["fill"] })).toBe("subtle")
      expect(yield* fillOf({ draws: (s) => (s.fit.form === "only" ? ["fill"] : []) })).toBe("subtle")
      expect(yield* fillOf({ draws: (s) => (s.fit.form === "only" ? [] : ["fill"]) })).toBe("accent")
    }).pipe(Effect.provide(measured)))

  it.effect("is the visual a drawing gives, laid out, and prepared so that a next draw goes on from it", () =>
    Effect.gen(function*() {
      const visual = Visual.rect({ width: 70, height: 30 })
      const { prepared, scene } = yield* Diagram.draw(typed<Loose>(() => Effect.succeed(visual)), {})
      expect([scene.width, scene.height, scene.marks.length]).toEqual([70, 30, 1])
      expect([prepared.scene, prepared.size]).toEqual([scene, { width: 70, height: 30 }])
    }).pipe(Effect.provide(measured)))
})

describe("a drawn diagram as a prepared visual", () => {
  it.effect("finds a mark, a part or a group by its id, and tells its size", () =>
    Effect.gen(function*() {
      // Two boxes of one part, 10 to 40 and 60 to 110 across, the second in a group.
      const scene = sceneOf(
        box("nodes/a", { id: "one" }),
        box("nodes/a", { id: "two", x: 60, y: 10, width: 50, height: 70, group: "g" })
      )
      const { prepared } = yield* Diagram.draw(still({ ...scene, groups: [{ id: "g" }] }), {})
      const at = (ref: string) => Option.getOrUndefined(prepared.boxOf(ref))
      expect(at("one")).toEqual({ x: 10, y: 40, width: 30, height: 20 })
      expect(at("nodes/a")).toEqual({ x: 10, y: 10, width: 100, height: 70 })
      expect(at("g")).toEqual({ x: 60, y: 10, width: 50, height: 70 })
      expect(at("nowhere")).toBeUndefined()
      expect(Option.getOrUndefined(prepared.boxOf(Visual.ref("two")))).toEqual({ x: 60, y: 10, width: 50, height: 70 })
      expect(prepared.size).toEqual({ width: 200, height: 100 })
      expect(yield* asJson(prepared))
        .toEqual({ _id: "PreparedVisual", type: "toy", size: { width: 200, height: 100 } })
    }).pipe(Effect.provide(measured)))
})

describe("a drawing there is none of", () => {
  const unplaced = new Solver.LayoutError({ reason: "Unresolved", node: "a", dimensions: ["x"], owners: [] })
  const past = Kernel.cooperative<null, Scene.Scene>({ init: () => null, step: (_, units) => ({ units }) })
  const limits = { ...Kernel.limits(), maxUnits: 40 }
  const none: ReadonlyArray<readonly [string, Diagram.Drawing<Loose>, Problem.Code, string]> = [
    ["an engine could not place", () => Effect.fail(unplaced), "omitted", `threw: ${unplaced.message}`],
    [
      "threw an error",
      () =>
        Effect.sync(() => {
          throw new Error("boom")
        }),
      "omitted",
      "threw: boom"
    ],
    [
      "threw as it was asked for",
      () => {
        throw new Error("early")
      },
      "omitted",
      "threw: early"
    ],
    ["threw what is no error", () => Effect.die("words alone"), "omitted", "threw: words alone"],
    ["ran past its units", () => past, "too-large", "ran past its units of work: 40"]
  ]
  for (const [name, drawing, code, why] of none) {
    it.effect(`is an empty scene that says why where it ${name}, under drawTotal`, () =>
      Effect.gen(function*() {
        const model = { title: "Kept" }
        const { form, problems, scene, ...drawn } = yield* Diagram.drawTotal(typed(drawing), model, { width: 300 })
        expect(problems).toEqual([{ code, severity: "error", at: "", message: `the toy drawing ${why}` }])
        expect(scene).toMatchObject({ type: "toy", width: 300, height: 0, marks: [] })
        expect(drawn.model).toBe(model)
        expect(form).toBe("as-is")
      }).pipe(Effect.provideService(Kernel.Budget, limits), Effect.provide(measured)))
  }

  it.effect("is of no width where none was asked for", () =>
    Effect.gen(function*() {
      const { scene } = yield* Diagram.drawTotal(typed(() => Effect.die("no")), {})
      expect([scene.width, scene.height]).toEqual([0, 0])
    }).pipe(Effect.provide(measured)))

  it.effect("fails a draw with the engine's own error, or with one that says what it was allowed", () =>
    Effect.gen(function*() {
      expect(yield* Effect.flip(Diagram.draw(typed(() => Effect.fail(unplaced)), {}))).toBe(unplaced)
      const over = yield* Effect.flip(Diagram.draw(typed(() => past), {}))
      expect(over).toMatchObject({ _tag: "DrawError", reason: "BudgetExceeded", diagram: "toy", detail: "40" })
      expect(over.message).toBe("toy: its layout ran past the units of work it was allowed: 40")
      expect(over).toMatchObject({ cause: { reason: { _tag: "TooLarge", limit: "units", max: 40, actual: 40 } } })
      expect(new Diagram.DrawError({ reason: "LayoutFailed", diagram: "toy" }).message).toBe("toy: its layout failed")
    }).pipe(Effect.provideService(Kernel.Budget, limits), Effect.provide(measured)))

  it.effect("is none at all of a draw that is interrupted, drawTotal's too", () =>
    Effect.gen(function*() {
      const fiber = yield* Effect.forkChild(Diagram.drawTotal(typed(() => Effect.never), {}), {
        startImmediately: true
      })
      yield* Fiber.interrupt(fiber)
      expect(Exit.hasInterrupts(yield* Fiber.await(fiber))).toBe(true)
    }).pipe(Effect.provide(measured)))
})

describe("the units of work a draw may spend", () => {
  /** Whether a drawing of 3 marks in two forms, the first too wide, is drawn within `maxUnits`. */
  const within = (maxUnits: number, width: number) => {
    const scene = { ...words(500, 12, 12, 12), marks: Array.map([10, 60, 110], (x) => box(`nodes/${x}`, { x })) }
    const type = still(scene, { forms: [{ name: "one", tight: false }, { name: "two", tight: false }] })
    return Effect.exit(Diagram.draw(type, {}, { width })).pipe(
      Effect.map(Exit.isSuccess),
      Effect.provideService(Kernel.Budget, { ...Kernel.limits(), maxUnits })
    )
  }
  it.effect("are one for each mark of each drawing tried, and one more for the drawing", () =>
    Effect.gen(function*() {
      expect([yield* within(3, 500), yield* within(4, 500)]).toEqual([false, true])
    }).pipe(Effect.provide(measured)))
})

describe("the two orders of a draw's arguments", () => {
  it.effect("draw the same, with options and without", () =>
    Effect.gen(function*() {
      const type = still(words(300, 14))
      const model: Loose = { title: "Same" }
      const each = (options?: Diagram.DrawOptions) =>
        Effect.gen(function*() {
          const { scene } = yield* Diagram.draw(type, model, options)
          expect((yield* Diagram.draw(model, options)(type)).scene).toEqual(scene)
          expect((yield* Diagram.drawTotal(type, model, options)).scene).toEqual(scene)
          expect((yield* Diagram.drawTotal(model, options)(type)).scene).toEqual(scene)
          return [scene.title, scene.fit.given]
        })
      expect(yield* each()).toEqual(["Same", Look.standard.metrics.readingWidth])
      expect(yield* each({ width: 250 })).toEqual(["Same", 250])
    }).pipe(Effect.provide(measured)))
})
