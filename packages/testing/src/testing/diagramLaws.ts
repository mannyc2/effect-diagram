/**
 * The diagram laws (spec 05 §3, laws 1, 2 and 4), held by every type:
 *
 * - `diagramBuilderImmutableLaw`: a diagram is a frozen struct beside its Schema; building from it (`make` on its
 *   Schema, `moving`) gives a new diagram and changes neither it nor the Schema, which stays a plain Schema.
 * - `diagramUsesPublicVisualLaw`: a model drawn as a public `Visual` (`Diagram.toVisual`) compiles with
 *   `Visual.compile` to the scene `Diagram.draw` draws, reaches every part it draws by its key, and the drawing holds
 *   its model, prepared visual and form.
 * - `visualFoldRoundTripLaw`: that visual written as JSON (its own `toJSON`) and read back compiles to an equal
 *   scene, reaches the same parts at the same boxes, audits the same and writes the same JSON; a layout of one's own
 *   comes back only by its registered `(key, version)`, never as code in the JSON.
 * - `drawSeparatesDefectLaw`: a drawing that throws, as it starts or in a step of its run, makes `Diagram.draw` die,
 *   a draw past its units fails with a typed `DrawError` (the model must need more than one), and `drawTotal` turns
 *   either into a scene that says so.
 * - `smallEditSmallMoveLaw`: adding or removing one part (a node, else a chart's or a plan's item, else a group)
 *   moves the others by a normalized mean displacement of at most the kit's `k` (bench/budgets.json `kits.k`), drawn
 *   from the last drawing; a model drawn again from its own drawing doesn't move; and a model with no part to edit
 *   fails.
 *
 * Each law takes the thing it checks as an option (`toVisual`, `write`, `draw`), so a planted mutant shows it failing.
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

/** Two JSON texts that say the same, whatever the order of their keys. */
const sameJson = (a: string, b: string): boolean =>
  Option.match(Option.all([Result.getSuccess(readJson(a)), Result.getSuccess(readJson(b))]), {
    onNone: () => false,
    onSome: ([x, y]) => Equal.equals(x, y)
  })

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

/** What turns a model into its visual: `Diagram.toVisual`, unless a law is given another to show it failing. */
export type ToVisual = <M>(
  diagram: Diagram.Drawable<M>,
  model: M,
  env: Parameters<typeof Diagram.toVisual<M>>[2]
) => Visual.Visual<"sync">

const byDiagram: ToVisual = (diagram, model, env) => Diagram.toVisual(diagram, model, env)

/** Each part's first run of marks in drawing order (a later run of the same part is bound as `key#2`). */
const firstRuns = (scene: Scene.Scene): ReadonlyMap<string, ReadonlyArray<Scene.Mark>> => {
  const runs = new Map<string, Array<Scene.Mark>>()
  let open = ""
  let previous: string | undefined
  for (const m of scene.marks) {
    if (m.part !== undefined && m.part !== previous && !runs.has(m.part)) {
      runs.set(m.part, [])
      open = m.part
    }
    if (m.part !== undefined && m.part === open) runs.get(open)?.push(m)
    if (m.part !== open) open = ""
    previous = m.part
  }
  return runs
}

/** Whether two boxes share some area, edges within half a pixel counted. */
const meets = (a: Scene.Box, b: Scene.Box): boolean =>
  a.x <= b.x + b.width + 0.5 && b.x <= a.x + a.width + 0.5 && a.y <= b.y + b.height + 0.5 &&
  b.y <= a.y + a.height + 0.5

/**
 * The parts a drawing draws that its visual does not reach by key: each part's key, bound in the visual, has a box
 * in its preparation (`boxOf`) that meets its first run of marks. A visual that is one opaque leaf reaches none.
 */
const unreached = (scene: Scene.Scene, prepared: Visual.PreparedVisual): ReadonlyArray<string> =>
  Array.filterMap(Array.fromIterable(firstRuns(scene)), ([part, marks]) =>
    Option.match(prepared.boxOf(part), {
      onNone: () => Result.succeed(part),
      onSome: (box) => (meets(Scene.bounds(marks), box) ? Result.failVoid : Result.succeed(part))
    }))

/**
 * A model drawn as a public `Visual` compiles with `Visual.compile` to the scene `Diagram.draw` draws of it, in the
 * look, measure and engines around both; every part the drawing draws is reached in the visual by its key, at a box
 * meeting its marks (so a visual that only repeats the scene as one leaf fails); and the drawing holds the model, the scene as
 * a prepared visual, and the form it fitted. `toVisual` is the one checked, `Diagram.toVisual` unless given.
 */
export const diagramUsesPublicVisualLaw = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  model: M,
  options?: { readonly toVisual?: ToVisual | undefined }
): Effect.Effect<LawResult, never, Text.TextMetrics> =>
  Effect.gen(function*() {
    const law = "diagramUsesPublicVisual"
    const drawn = yield* Effect.exit(Diagram.draw(diagram, model))
    if (Exit.isFailure(drawn)) return { law, ok: false, message: `the draw failed: ${Cause.pretty(drawn.cause)}` }
    const { form, prepared, scene } = drawn.value
    const env = yield* envOf
    const visual = (options?.toVisual ?? byDiagram)(diagram, model, env)
    const compiled = yield* Effect.exit(Visual.prepare(visual))
    if (Exit.isFailure(compiled)) {
      return { law, ok: false, message: `the visual did not compile: ${Cause.pretty(compiled.cause)}` }
    }
    const missed = unreached(scene, compiled.value)
    return first(law, [
      [
        "Visual.compile(Diagram.toVisual(d, m)) equals Diagram.draw(d, m).scene",
        Equal.equals(Visual.evaluate(compiled.value), scene)
      ],
      [
        `the visual reaches every part by its key, at its marks; not ${Array.join(missed, ", ")}`,
        missed.length === 0
      ],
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
    const names = u["names"]
    const at = u["at"]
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
  const names = u["names"]
  const at = u["at"]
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
  const width = options["width"]
  const height = options["height"]
  const solver = options["solver"]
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
    const key = u["key"]
    const version = u["version"]
    const kids = u["children"]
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

/** The keys a visual's preparation reaches, each with its box, in the order the drawing draws its parts. */
const reached = (scene: Scene.Scene, prepared: Visual.PreparedVisual): string =>
  Array.join(
    Array.map(
      Array.fromIterable(firstRuns(scene).keys()),
      (part) =>
        Option.match(prepared.boxOf(part), {
          onNone: () => `${part}:none`,
          onSome: (b) => `${part}:${b.x},${b.y},${b.width},${b.height}`
        })
    ),
    ";"
  )

/**
 * A model drawn as a visual (`Diagram.toVisual`), written as JSON (`write`, `fold` unless given) and read back
 * (`unfold`), compiles to an equal scene, reaches every part by the same key at the same box (names and places are
 * read back, not only marks), keeps its audit (the solver a canvas names), and writes the same JSON again; inside a
 * layout of one's own it does so only with that layout registered at its version, and the fold of a visual with an
 * unregistered or other version of it is refused.
 */
export const visualFoldRoundTripLaw = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  model: M,
  options?: { readonly write?: ((visual: Visual.Visual) => string) | undefined }
): Effect.Effect<LawResult, never, Text.TextMetrics> =>
  Effect.gen(function*() {
    const law = "visualFoldRoundTrip"
    const write = options?.write ?? fold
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
    const back = unfold(write(visual), registry)
    const backFramed = unfold(write(framed), registry)
    if (Result.isFailure(back)) return { law, ok: false, message: `the visual did not read back: ${back.failure}` }
    if (Result.isFailure(backFramed)) {
      return { law, ok: false, message: `the framed visual did not read back: ${backFramed.failure}` }
    }
    const prepared = yield* Effect.exit(
      Effect.all([
        Visual.prepare(visual),
        Visual.prepare(back.success),
        Visual.compile(framed),
        Visual.compile(backFramed.success)
      ], { concurrency: 1 })
    )
    if (Exit.isFailure(prepared)) {
      return { law, ok: false, message: `a visual did not compile: ${Cause.pretty(prepared.cause)}` }
    }
    const [direct, read, framedScene, readFramed] = prepared.value
    const scene = Visual.evaluate(direct)
    const unregistered = unfold(write(framed), new Map())
    const otherVersion = unfold(write(framed), new Map([[FRAME, { ...frame, version: 2 }]]))
    return first(law, [
      ["a visual read back compiles to the same scene", sameScene(scene, Visual.evaluate(read))],
      [
        "a visual read back reaches every part by its key at the same box",
        reached(scene, direct) === reached(scene, read)
      ],
      [
        "a visual read back audits the same (a canvas keeps its solver)",
        Equal.equals(Visual.audit(visual), Visual.audit(back.success))
      ],
      ["a visual read back writes the same JSON", sameJson(fold(back.success), fold(visual))],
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

/** What draws a model: `Diagram.draw`, unless a law is given another to show it failing. */
export type Draw = <M>(
  diagram: Diagram.Drawable<M>,
  model: M
) => Effect.Effect<Diagram.Drawn<M>, Diagram.DrawError | Solver.LayoutError, Text.TextMetrics>

const drawByDiagram: Draw = (diagram, model) => Diagram.draw(diagram, model)

/** Whether a draw's exit died, with no typed failure beside the defect. */
const diedOnly = (exit: Exit.Exit<unknown, unknown>): boolean =>
  Exit.isFailure(exit) && Cause.hasDies(exit.cause) && !Cause.hasFails(exit.cause)

/**
 * A drawing that throws makes the draw die, never fail, whether it throws as it starts or in a step of the run it
 * gives (as a layout would, past its first slice), and `drawTotal` draws an empty scene that says `omitted`; the type's
 * own drawing succeeds; and a draw past `Kernel.Budget`'s units fails with a typed `DrawError` (`BudgetExceeded`),
 * never a defect, where `drawTotal` says `too-large`. The model must need more than one unit, so the budget is shown:
 * one drawn within it fails the law. `draw` is the one checked, `Diagram.draw` unless given.
 */
export const drawSeparatesDefectLaw = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  model: M,
  options?: { readonly draw?: Draw | undefined }
): Effect.Effect<LawResult, never, Text.TextMetrics> =>
  Effect.gen(function*() {
    const law = "drawSeparatesDefect"
    const draw = options?.draw ?? drawByDiagram
    const throwing = (when: "start" | "step"): Diagram.Drawable<M> => ({
      name: diagram.name,
      forms: diagram.forms,
      engines: diagram.engines,
      drawing: () => {
        if (when === "start") throw new Error("a drawing that throws")
        return Kernel.make<number, Scene.Scene>({
          init: () => 0,
          step: () => {
            throw new Error("a drawing whose run throws")
          }
        })
      }
    })
    const died = yield* Effect.exit(draw(throwing("start"), model))
    const diedLater = yield* Effect.exit(draw(throwing("step"), model))
    const total = yield* Diagram.drawTotal(throwing("start"), model)
    const totalLater = yield* Diagram.drawTotal(throwing("step"), model)
    const own = yield* Effect.exit(draw(diagram, model))
    const tight = Kernel.limits({ maxUnits: 1 })
    const over = yield* Effect.exit(Effect.provideService(draw(diagram, model), Kernel.Budget, tight))
    const overTotal = yield* Effect.provideService(Diagram.drawTotal(diagram, model), Kernel.Budget, tight)
    return first(law, [
      ["a drawing that throws dies", diedOnly(died)],
      ["a drawing whose run throws in a step dies", diedOnly(diedLater)],
      [
        "drawTotal says a throw is omitted",
        Array.every([total, totalLater], (t) => Array.some(t.problems, (p) => p.code === "omitted"))
      ],
      ["the type's own drawing draws", Exit.isSuccess(own)],
      ["the model needs more than one unit, so the budget is shown", Exit.isFailure(over)],
      ["past the budget a draw fails with a typed DrawError (BudgetExceeded), not a defect", overBudget(over)],
      ["past the budget drawTotal says too-large", Array.some(overTotal.problems, (p) => p.code === "too-large")]
    ])
  })

// ── 5. Small edits ──────────────────────────────────────────────────────────

export { addPart, displacement, type Edit, nodeEdits, smallEditSmallMoveLaw } from "./smallEditLaw.ts"
