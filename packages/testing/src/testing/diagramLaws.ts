/**
 * The diagram laws (spec 05 §3, laws 1, 2 and 4), held by every type:
 *
 * - `diagramBuilderImmutableLaw`: a diagram is a frozen struct beside its Schema; building from it (`make` on its
 *   Schema, `moving`) gives a new diagram and changes neither it nor the Schema, which stays a plain Schema.
 * - `diagramUsesPublicVisualLaw`: a model drawn as a public `Visual` (`Diagram.toVisual`) compiles with
 *   `Visual.compile` to the scene `Diagram.draw` draws, and the drawing holds its model, prepared visual and form.
 * - `visualFoldRoundTripLaw`: that visual written as JSON (its own `toJSON`) and read back compiles to an equal
 *   scene; a layout of one's own comes back only by its registered `(key, version)`, never as code in the JSON.
 * - `drawSeparatesDefectLaw`: a drawing that throws makes `Diagram.draw` die, a draw past its units fails with a
 *   typed `DrawError`, and `drawTotal` turns either into a scene that says so.
 * - `smallEditSmallMoveLaw`: adding or removing one node moves the others by a normalized mean displacement of at
 *   most the kit's `k` (bench/budgets.json `kits.k`), drawn from the last drawing; and a model drawn again from its
 *   own drawing doesn't move.
 *
 * The fold reads the node kinds a diagram's visual holds today: scene leaves (`Visual.fromScene`, each run of a
 * drawing's marks for one part), the canvas they sit on, the backdrop under it (the drawing emptied of marks), nothing
 * (`Visual.empty`), and a layout of one's own by its registered key, each with the names bound to it and the point it
 * is placed at; any other kind is refused by name, never dropped.
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Patch from "@effect-diagram/doc/Patch"
import * as Layout from "@effect-diagram/layout/Layout"
import * as Script from "@effect-diagram/motion/Script"
import * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Solver from "@effect-diagram/scene/Solver"
import * as Visual from "@effect-diagram/scene/Visual"
import * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Exit from "effect/Exit"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import type { LawResult } from "./law.ts"

/** The first of `checks` that does not hold, as a failed law, else the law holding. */
const first = (law: string, checks: ReadonlyArray<readonly [string, boolean]>): LawResult =>
  Option.match(Array.findFirst(checks, ([, ok]) => !ok), {
    onNone: () => ({ law, ok: true }),
    onSome: ([message]) => ({ law, ok: false, message })
  })

const readScene = /*#__PURE__*/ Schema.decodeUnknownResult(Scene.Schema)
const Json = /*#__PURE__*/ Schema.fromJsonString(Schema.Unknown)
const readJson = /*#__PURE__*/ Schema.decodeUnknownResult(Json)
const writeJson = /*#__PURE__*/ Schema.encodeUnknownResult(Json)

/** A value as its JSON says it, so a field left undefined and one left out compare the same. */
const canonical = (u: unknown): Option.Option<unknown> =>
  Result.getSuccess(Result.flatMap(writeJson(u), (text) => readJson(text)))

/** Two scenes equal, or equal as their JSON says them. */
const sameScene = (a: Scene.Scene, b: Scene.Scene): boolean =>
  Equal.equals(a, b) || Option.match(Option.all([canonical(a), canonical(b)]), {
    onNone: () => false,
    onSome: ([x, y]) => Equal.equals(x, y)
  })

/** What a draw is given around it: the look, its measure and the plain engines, as `Diagram.draw` reads them. */
const envOf = /*#__PURE__*/ Effect.gen(function*() {
  const look = yield* Look.Current
  const metrics = yield* Text.TextMetrics
  const measure = yield* Effect.orElseSucceed(metrics.prepare([look.metrics.font]), () => Text.measureBuiltin)
  const engines = Array.filter(
    Record.values((yield* Layout.Engines).engines),
    (e): e is Layout.Engine => "run" in e
  )
  return { look, measure, engines }
})

// ── 1. Immutable builder ────────────────────────────────────────────────────

/**
 * A diagram is a frozen struct, no Schema itself, beside its Schema; building from it never changes it or the Schema:
 * `Diagram.make` on its Schema keeps the Schema as given, `Diagram.moving` gives a new diagram with its motion and
 * leaves the type as it was, a write to a member is refused, and the Schema holds none of the diagram's members.
 * Plain.
 */
export const diagramBuilderImmutableLaw = <M, E>(diagram: Diagram.Diagram<M, E>): LawResult => {
  const law = "diagramBuilderImmutable"
  const schema = diagram.schema
  const ast = schema.ast
  const before = Array.map(Reflect.ownKeys(diagram), (k) => [k, Reflect.get(diagram, k)] as const)
  const options = { name: diagram.name, drawing: diagram.drawing, guide: diagram.guide }
  const remade = Diagram.make(schema, options)
  const piped = schema.pipe(Diagram.make(options))
  const moved = Diagram.moving(diagram, { facts: Script.Fact })
  const written = Reflect.set(diagram, "name", `${diagram.name}-changed`)
  const example = diagram.guide.example
  return first(law, [
    ["the diagram is frozen", Object.isFrozen(diagram)],
    ["a write to a member is refused", !written && diagram.name === options.name],
    ["the diagram is no Schema (it holds one at .schema)", !Predicate.hasProperty(diagram, "ast")],
    ["make keeps the Schema it was given", remade.schema === schema && piped.schema === schema],
    ["make gives a new diagram", remade !== diagram && piped !== diagram && Diagram.isDiagram(remade)],
    ["moving gives a new diagram over the same Schema", moved !== diagram && moved.schema === schema],
    ["moving leaves the type without a motion", !Predicate.hasProperty(diagram, "motion")],
    ["the Schema is unchanged", schema.ast === ast && diagram.schema === schema],
    [
      "the Schema holds none of the diagram's members",
      !Predicate.hasProperty(schema, "catalog") && !Predicate.hasProperty(schema, "drawing")
    ],
    [
      "every member is as it was",
      Array.every(before, ([k, v]) => Object.is(Reflect.get(diagram, k), v)) &&
      Reflect.ownKeys(diagram).length === before.length
    ],
    ["the Schema still checks the guide example", Schema.is(schema)(example)],
    [
      "differ applies its own diff",
      Equal.equals(diagram.differ.patch(example, diagram.differ.diff(example, example)), example)
    ]
  ])
}

// ── 2. Public Visual ────────────────────────────────────────────────────────

/**
 * A model drawn as a public `Visual` compiles with `Visual.compile` to the scene `Diagram.draw` draws of it, in the
 * look, measure and engines around both; and the drawing holds the model, the scene as a prepared visual, and the
 * form it fitted.
 */
export const diagramUsesPublicVisualLaw = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  model: M
): Effect.Effect<LawResult, never, Text.TextMetrics> =>
  Effect.gen(function*() {
    const law = "diagramUsesPublicVisual"
    const drawn = yield* Effect.exit(Diagram.draw(diagram, model))
    if (Exit.isFailure(drawn)) return { law, ok: false, message: `the draw failed: ${Cause.pretty(drawn.cause)}` }
    const { form, prepared, scene } = drawn.value
    const visual = Diagram.toVisual(diagram, model, yield* envOf)
    const compiled = yield* Effect.exit(Visual.compile(visual))
    if (Exit.isFailure(compiled)) {
      return { law, ok: false, message: `the visual did not compile: ${Cause.pretty(compiled.cause)}` }
    }
    return first(law, [
      ["Visual.compile(Diagram.toVisual(d, m)) equals Diagram.draw(d, m).scene", Equal.equals(compiled.value, scene)],
      ["the drawing holds its model", drawn.value.model === model],
      [
        "the prepared visual is the scene",
        prepared[Visual.PreparedTypeId] === Visual.PreparedTypeId && prepared.scene === scene &&
        Visual.evaluate(prepared) === scene
      ],
      ["the prepared visual is the scene's size", prepared.size.width === scene.width],
      ["the form is the fitted one", form === scene.fit.form]
    ])
  })

// ── 3. Fold round trip ──────────────────────────────────────────────────────

/** A layout of one's own, as a fold reads it back: its solve, at the version it was written for. */
export interface Registered {
  readonly version: number
  readonly solve: (
    measured: ReadonlyMap<string, Solver.Size>,
    constraints: Visual.BoxConstraints
  ) => Visual.LayoutResult
}

/** The layouts of one's own a fold may read back, by key. */
export type Registry = ReadonlyMap<string, Registered>

/**
 * A visual as JSON, by its own `toJSON`: a closure is written as `"<function>"`, never as code. Empty where it
 * does not write (a cycle).
 */
export const fold = (visual: Visual.Visual): string => Result.getOrElse(writeJson(visual), () => "")

const isRecord = (u: unknown): u is Readonly<Record<string, unknown>> => Predicate.isObject(u) && !Array.isArray(u)

const isPoint = (u: unknown): u is Scene.Point =>
  isRecord(u) && typeof u["x"] === "number" && typeof u["y"] === "number" && Record.size(u) === 2

/** A node read back with the fields every kind may carry: the names bound to it and where it is placed. */
const node = (u: unknown, registry: Registry): Result.Result<Visual.Visual, string> =>
  Result.flatMap(kind(u, registry), (visual) => {
    if (!isRecord(u)) return Result.succeed(visual)
    const [names, at] = [u["names"], u["at"]]
    if (at !== undefined && !isPoint(at)) return Result.fail("a node is placed at an anchor, which does not fold")
    const bound = Array.isArray(names)
      ? Array.reduce(Array.filter(names, Predicate.isString), visual, (v, name) => Visual.bind(v, Visual.ref(name)))
      : visual
    return Result.succeed(at === undefined ? bound : Visual.place(bound, at))
  })

const kids = (u: unknown, registry: Registry): Result.Result<ReadonlyArray<Visual.Visual>, string> => {
  if (!Array.isArray(u)) return Result.fail("a container has no children")
  return Result.all(Array.map(u, (k) => node(k, registry)))
}

/** A sync node as a backdrop takes it: a canvas of scene leaves, each with its names and place, or a backdrop. */
const syncNode = (u: unknown): Result.Result<Visual.Visual<"sync">, string> => {
  if (!isRecord(u)) return Result.fail("a node is no object")
  const [names, at] = [u["names"], u["at"]]
  if (at !== undefined && !isPoint(at)) return Result.fail("a node is placed at an anchor, which does not fold")
  const common = (v: Visual.Visual<"sync">): Visual.Visual<"sync"> => {
    const bound = Array.isArray(names)
      ? Array.reduce(Array.filter(names, Predicate.isString), v, (w, name) => Visual.bind(w, Visual.ref(name)))
      : v
    return at === undefined ? bound : Visual.place(bound, at)
  }
  if (u["_tag"] === "FromScene") {
    return Result.mapBoth(readScene(u["scene"]), {
      onFailure: (e) => `a scene leaf's scene does not read: ${e.message}`,
      onSuccess: (scene) => common(Visual.fromScene(scene))
    })
  }
  if (u["_tag"] === "Canvas") {
    const options = isRecord(u["options"]) ? u["options"] : {}
    const solver = options["solver"]
    const children = u["children"]
    if (!Array.isArray(children)) return Result.fail("a canvas has no children")
    return Result.map(
      Result.all(Array.map(children, syncNode)),
      (kids) => common(Visual.canvas(kids, Predicate.isString(solver) ? { solver } : undefined))
    )
  }
  // A drawing given as a visual (C1) is a backdrop over the type's own, itself a backdrop.
  if (u["_tag"] === "Backdrop") return Result.map(backdropOf(u), common)
  const tag = u["_tag"]
  return Result.fail(`a ${Predicate.isString(tag) ? tag : "nameless"} backdrop does not fold yet`)
}

/** A canvas read back: its children, its fixed size and the solver that filled it. */
const canvasOf = (u: Readonly<Record<string, unknown>>, registry: Registry): Result.Result<Visual.Visual, string> => {
  const options = isRecord(u["options"]) ? u["options"] : {}
  const [width, height, solver] = [options["width"], options["height"], options["solver"]]
  return Result.map(kids(u["children"], registry), (children) =>
    Visual.canvas(children, {
      ...(typeof width === "number" ? { width } : {}),
      ...(typeof height === "number" ? { height } : {}),
      ...(typeof solver === "string" ? { solver } : {})
    }))
}

/** A backdrop read back, over the one host a diagram's visual has: a scene leaf. */
const backdropOf = (u: Readonly<Record<string, unknown>>): Result.Result<Visual.Visual<"sync">, string> => {
  const host = u["child"]
  if (!isRecord(host) || host["_tag"] !== "FromScene" || host["id"] !== undefined) {
    return Result.fail("a backdrop over other than a scene leaf does not fold yet")
  }
  return Result.flatMap(syncNode(u["backdrop"]), (back) =>
    Result.mapBoth(readScene(host["scene"]), {
      onFailure: (e) => `a backdrop's host scene does not read: ${e.message}`,
      onSuccess: (scene) => Visual.withBackdrop(Visual.fromScene(scene), back)
    }))
}

const kind = (u: unknown, registry: Registry): Result.Result<Visual.Visual, string> => {
  if (!isRecord(u)) return Result.fail("a node is no object")
  const tag = u["_tag"]
  if (tag === "Empty") return Result.succeed(Visual.empty)
  if (tag === "Canvas") return canvasOf(u, registry)
  if (tag === "Backdrop") return backdropOf(u)
  if (tag === "FromScene") {
    const id = u["id"]
    return Result.mapBoth(readScene(u["scene"]), {
      onFailure: (e) => `a scene leaf's scene does not read: ${e.message}`,
      onSuccess: (scene) => Visual.fromScene(scene, typeof id === "string" ? { id } : undefined)
    })
  }
  if (tag === "Custom") {
    const [key, version, kids] = [u["key"], u["version"], u["children"]]
    if (typeof key !== "string" || typeof version !== "number") return Result.fail("a layout of one's own has no key")
    const found = registry.get(key)
    if (found === undefined) return Result.fail(`no layout is registered as ${key}`)
    if (found.version !== version) return Result.fail(`${key} is registered at ${found.version}, not ${version}`)
    if (!Array.isArray(kids)) return Result.fail(`${key} has no children`)
    const children: Array<{ readonly id: string; readonly visual: Visual.Visual }> = []
    for (const kid of kids) {
      if (!isRecord(kid) || typeof kid["id"] !== "string") return Result.fail(`a child of ${key} has no id`)
      const visual = node(kid["visual"], registry)
      if (Result.isFailure(visual)) return visual
      children.push({ id: kid["id"], visual: visual.success })
    }
    return Result.succeed(Visual.customLayout({ key, version, mode: "sync", children, solve: found.solve }))
  }
  return Result.fail(`a ${typeof tag === "string" ? tag : "nameless"} node does not fold yet`)
}

/** A visual read back from its JSON (`fold`), each layout of one's own by its registered key and version. */
export const unfold = (text: string, registry: Registry): Result.Result<Visual.Visual, string> =>
  Result.flatMap(Result.mapError(readJson(text), (e) => e.message), (u) => node(u, registry))

/** The layout the law registers: its one child where it is, at its size. */
const FRAME = "effect-diagram/testing/frame"
const frame: Registered = {
  version: 1,
  solve: (measured) => ({
    size: measured.get("diagram") ?? { width: 0, height: 0 },
    positions: new Map([["diagram", { x: 0, y: 0 }]])
  })
}

/**
 * A model drawn as a visual (`Diagram.toVisual`), written as JSON (`fold`) and read back (`unfold`), compiles to an
 * equal scene; inside a layout of one's own it does so only with that layout registered at its version, and the
 * fold of a visual with an unregistered or other version of it is refused.
 */
export const visualFoldRoundTripLaw = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  model: M
): Effect.Effect<LawResult, never, Text.TextMetrics> =>
  Effect.gen(function*() {
    const law = "visualFoldRoundTrip"
    const visual = Diagram.toVisual(diagram, model, yield* envOf)
    const framed = Visual.customLayout({
      key: FRAME,
      version: frame.version,
      mode: "sync",
      children: [{ id: "diagram", visual }],
      solve: (measured) => ({
        size: measured.get("diagram") ?? { width: 0, height: 0 },
        positions: new Map([["diagram", { x: 0, y: 0 }]])
      })
    })
    const registry: Registry = new Map([[FRAME, frame]])
    const back = unfold(fold(visual), registry)
    const backFramed = unfold(fold(framed), registry)
    if (Result.isFailure(back)) return { law, ok: false, message: `the visual did not read back: ${back.failure}` }
    if (Result.isFailure(backFramed)) {
      return { law, ok: false, message: `the framed visual did not read back: ${backFramed.failure}` }
    }
    const compiled = yield* Effect.exit(
      Effect.all([
        Visual.compile(visual),
        Visual.compile(back.success),
        Visual.compile(framed),
        Visual.compile(backFramed.success)
      ], { concurrency: 1 })
    )
    if (Exit.isFailure(compiled)) {
      return { law, ok: false, message: `a visual did not compile: ${Cause.pretty(compiled.cause)}` }
    }
    const [direct, read, framedScene, readFramed] = compiled.value
    const unregistered = unfold(fold(framed), new Map())
    const otherVersion = unfold(fold(framed), new Map([[FRAME, { ...frame, version: 2 }]]))
    return first(law, [
      ["a visual read back compiles to the same scene", sameScene(direct, read)],
      ["a framed visual read back compiles to the same scene", sameScene(framedScene, readFramed)],
      ["the JSON holds no code", !String.includes("=>")(fold(framed))],
      ["a layout of one's own does not read back unregistered", Result.isFailure(unregistered)],
      ["a layout of one's own does not read back at another version", Result.isFailure(otherVersion)]
    ])
  })

// ── 4. Defects ──────────────────────────────────────────────────────────────

const isDrawError = /*#__PURE__*/ Schema.is(Diagram.DrawError)

/** Whether a draw's exit is a typed `DrawError` past the budget, with no defect. */
const overBudget = (exit: Exit.Exit<unknown, unknown>): boolean =>
  Exit.isFailure(exit) && !Cause.hasDies(exit.cause) && Option.match(Option.fromUndefinedOr(Cause.squash(exit.cause)), {
    onNone: () => false,
    onSome: (e) => isDrawError(e) && e.reason === "BudgetExceeded"
  })

/**
 * A drawing that throws makes `Diagram.draw` die, never fail, and `drawTotal` draws an empty scene that says
 * `omitted`; the type's own drawing succeeds; and a draw past `Kernel.Budget`'s units, where the model needs more than
 * one, fails with a typed `DrawError` (`BudgetExceeded`), never a defect, where `drawTotal` says `too-large`.
 */
export const drawSeparatesDefectLaw = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  model: M
): Effect.Effect<LawResult, never, Text.TextMetrics> =>
  Effect.gen(function*() {
    const law = "drawSeparatesDefect"
    const throwing: Diagram.Drawable<M> = {
      name: diagram.name,
      forms: diagram.forms,
      engines: diagram.engines,
      drawing: () => {
        throw new Error("a drawing that throws")
      }
    }
    const died = yield* Effect.exit(Diagram.draw(throwing, model))
    const total = yield* Diagram.drawTotal(throwing, model)
    const own = yield* Effect.exit(Diagram.draw(diagram, model))
    const tight = Kernel.limits({ maxUnits: 1 })
    const over = yield* Effect.exit(Effect.provideService(Diagram.draw(diagram, model), Kernel.Budget, tight))
    const overTotal = yield* Effect.provideService(Diagram.drawTotal(diagram, model), Kernel.Budget, tight)
    return first(law, [
      ["a drawing that throws dies", Exit.isFailure(died) && Cause.hasDies(died.cause) && !Cause.hasFails(died.cause)],
      ["drawTotal says a throw is omitted", Array.some(total.problems, (p) => p.code === "omitted")],
      ["the type's own drawing draws", Exit.isSuccess(own)],
      ["past the budget a draw fails with a typed DrawError, or draws", Exit.isSuccess(over) || overBudget(over)],
      [
        "past the budget drawTotal says too-large",
        Exit.isSuccess(over) || Array.some(overTotal.problems, (p) => p.code === "too-large")
      ]
    ])
  })

// ── 5. Small edits ──────────────────────────────────────────────────────────

/**
 * A model with one node part added or removed, the part's key named: input to draw as an author's edit is, salvaged
 * (`Diagram.drawUnknown`).
 */
export interface Edit {
  readonly name: "added" | "removed"
  readonly part: string
  readonly model: unknown
}

/**
 * The one-node edits of a model, by its diagram's catalog: the last element of the first top-level node collection
 * with two or more removed (with every edge whose ends name it), and a copy of it added under a fresh id. None when
 * the model has no such collection (a tree written nested).
 */
export const nodeEdits = <M, E>(diagram: Diagram.Diagram<M, E>, model: M): ReadonlyArray<Edit> => {
  if (!isRecord(model)) return []
  const nodes = Array.findFirst(diagram.catalog.collections, (c) => {
    const list = model[c.key]
    return c.role === "node" && Array.isArray(list) && list.length >= 2 && Predicate.isString(c.id) && c.id !== ""
  })
  if (Option.isNone(nodes)) return []
  const { id, key } = nodes.value
  const list: ReadonlyArray<unknown> = Array.isArray(model[key]) ? model[key] : []
  const last = list[list.length - 1]
  if (!isRecord(last) || !Predicate.isString(last[id])) return []
  const gone = last[id]
  const fresh = `${gone}-added`
  const ends = Array.filter(diagram.collections, (k) => k.ends !== undefined && k.key !== key)
  const without: Record<string, unknown> = { ...model, [key]: Array.dropRight(list, 1) }
  for (const k of ends) {
    const edges = model[k.key]
    const [from, to] = k.ends ?? ["", ""]
    if (Array.isArray(edges)) {
      without[k.key] = Array.filter(edges, (e) => !isRecord(e) || (e[from] !== gone && e[to] !== gone))
    }
  }
  const copy = { ...last, [id]: fresh, ...(Predicate.isString(last["label"]) ? { label: `${last["label"]}+` } : {}) }
  return [
    { name: "removed", part: `${key}/${gone}`, model: without },
    { name: "added", part: `${key}/${fresh}`, model: { ...model, [key]: [...list, copy] } }
  ]
}

/** Each node part's centre in a scene, by key: the middle of the box round its node marks. */
const centres = (scene: Scene.Scene): ReadonlyMap<string, Scene.Point> => {
  const byPart = new Map<string, Array<Scene.Mark>>()
  for (const m of scene.marks) {
    if (m.role !== "node" || m.part === undefined) continue
    const marks = byPart.get(m.part) ?? []
    marks.push(m)
    byPart.set(m.part, marks)
  }
  const out = new Map<string, Scene.Point>()
  for (const [part, marks] of byPart) {
    const b = Scene.bounds(marks)
    out.set(part, { x: b.x + b.width / 2, y: b.y + b.height / 2 })
  }
  return out
}

/**
 * How far one edit moves the node parts it leaves alone: the mean distance their centres move, over the first
 * drawing's diagonal. The edited model is drawn from the first drawing (`previous`), as a story step is.
 */
export const displacement = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  model: M,
  edit: Edit,
  options?: { readonly layout?: Layout.Settings | undefined }
): Effect.Effect<number, never, Text.TextMetrics> =>
  Effect.gen(function*() {
    const layout = options?.layout
    const before = (yield* Diagram.drawTotal(diagram, model, { layout })).scene
    const after = (yield* Diagram.drawUnknown(diagram, edit.model, { layout, previous: before })).scene
    const [was, now] = [centres(before), centres(after)]
    const moved = Array.filterMap(Array.fromIterable(was), ([part, p]) => {
      const q = now.get(part)
      return part === edit.part || q === undefined ? Result.failVoid : Result.succeed(Math.hypot(q.x - p.x, q.y - p.y))
    })
    const diagonal = Math.hypot(before.width, before.height)
    return moved.length === 0 || diagonal === 0 ? 0 : Number.sumAll(moved) / moved.length / diagonal
  })

/**
 * Adding or removing one node moves the nodes left alone by a normalized mean displacement (`displacement`) of at
 * most `k`, the kit's bound; and the model drawn again from its own drawing doesn't move at all (`nearStill`'s
 * fixpoint). A model with no one-node edit (`nodeEdits` finds none) holds it trivially. `layout` draws every
 * drawing under a layout layer (a treemap's `engine: "ordered"`).
 */
export const smallEditSmallMoveLaw = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  model: M,
  k: number,
  options?: { readonly layout?: Layout.Settings | undefined }
): Effect.Effect<LawResult, never, Text.TextMetrics> =>
  Effect.gen(function*() {
    const law = "smallEditSmallMove"
    const layout = options?.layout
    const { scene } = yield* Diagram.drawTotal(diagram, model, { layout })
    const again = (yield* Diagram.drawTotal(diagram, model, { layout, previous: scene })).scene
    const checks: Array<readonly [string, boolean]> = [
      ["the model drawn again from its own drawing is the same drawing", Patch.same(again, scene)]
    ]
    for (const edit of nodeEdits(diagram, model)) {
      const d = yield* displacement(diagram, model, edit, options)
      checks.push([`with ${edit.part} ${edit.name}, the other nodes moved ${d.toFixed(3)} > k = ${k}`, d <= k])
    }
    return first(law, checks)
  })
