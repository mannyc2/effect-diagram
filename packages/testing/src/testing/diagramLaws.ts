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
 * The fold the round trip reads back (`fold`, `unfold`) is `./visualFold.ts`.
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Layout from "@effect-diagram/layout/Layout"
import type * as Solver from "@effect-diagram/layout/Solver"
import * as Script from "@effect-diagram/motion/Script"
import * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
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
import { checklist, failed } from "../internal/testing/run.ts"
import type { LawError } from "./models.ts"
import { fold, type Registered, type Registry, unfold } from "./visualFold.ts"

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
  const { font, mono } = look.metrics
  const measure = yield* Effect.catch(metrics.prepare([font, mono]), () => metrics.prepare([font])).pipe(
    Effect.orElseSucceed(() => Text.measureBuiltin)
  )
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
export const diagramBuilderImmutableLaw = <M, E>(diagram: Diagram.Diagram<M, E>): Effect.Effect<void, LawError> =>
  Effect.suspend(() => {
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
    return checklist(law, [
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
  })

// ── 2. Public Visual ────────────────────────────────────────────────────────

/** What turns a model into its visual: `Diagram.toVisual`, unless a law is given another to show it failing. */
export type ToVisual = <M>(
  diagram: Diagram.Drawable<M>,
  model: M,
  env: Parameters<typeof Diagram.toVisual<M>>[2]
) => Effect.Effect<Visual.Visual, Solver.LayoutError>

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
): Effect.Effect<void, LawError, Text.TextMetrics> =>
  Effect.gen(function*() {
    const law = "diagramUsesPublicVisual"
    const drawn = yield* Effect.exit(Diagram.draw(diagram, model))
    if (Exit.isFailure(drawn)) return yield* failed(law, undefined, `the draw failed: ${Cause.pretty(drawn.cause)}`)
    const { form, prepared, scene } = drawn.value
    const env = yield* envOf
    const compiled = yield* Effect.exit(
      Effect.flatMap((options?.toVisual ?? byDiagram)(diagram, model, env), (visual) => Visual.prepare(visual))
    )
    if (Exit.isFailure(compiled)) {
      return yield* failed(law, undefined, `the visual did not compile: ${Cause.pretty(compiled.cause)}`)
    }
    const missed = unreached(scene, compiled.value)
    return yield* checklist(law, [
      [
        "Visual.compile(Diagram.toVisual(d, m)) equals Diagram.draw(d, m).scene",
        Equal.equals(Visual.evaluate(compiled.value), scene)
      ],
      [
        "the visual reaches every part by its key, at its marks",
        missed.length === 0,
        `not ${Array.join(missed, ", ")}`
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

export { fold, type Registered, type Registry, unfold } from "./visualFold.ts"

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
): Effect.Effect<void, LawError, Text.TextMetrics> =>
  Effect.gen(function*() {
    const law = "visualFoldRoundTrip"
    const write = options?.write ?? fold
    const made = yield* Effect.exit(Diagram.toVisual(diagram, model, yield* envOf))
    if (Exit.isFailure(made)) {
      return yield* failed(law, undefined, `the model did not draw: ${Cause.pretty(made.cause)}`)
    }
    const visual = made.value
    const framed = Visual.customLayout({
      key: FRAME,
      version: frame.version,
      children: [{ id: "diagram", visual }],
      solve: (measured) => ({
        size: measured.get("diagram") ?? { width: 0, height: 0 },
        positions: new Map([["diagram", { x: 0, y: 0 }]])
      })
    })
    const registry: Registry = new Map([[FRAME, frame]])
    const back = unfold(write(visual), registry)
    const backFramed = unfold(write(framed), registry)
    if (Result.isFailure(back)) return yield* failed(law, undefined, `the visual did not read back: ${back.failure}`)
    if (Result.isFailure(backFramed)) {
      return yield* failed(law, undefined, `the framed visual did not read back: ${backFramed.failure}`)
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
      return yield* failed(law, undefined, `a visual did not compile: ${Cause.pretty(prepared.cause)}`)
    }
    const [direct, read, framedScene, readFramed] = prepared.value
    const scene = Visual.evaluate(direct)
    const unregistered = unfold(write(framed), new Map())
    const otherVersion = unfold(write(framed), new Map([[FRAME, { ...frame, version: 2 }]]))
    return yield* checklist(law, [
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
): Effect.Effect<void, LawError, Text.TextMetrics> =>
  Effect.gen(function*() {
    const law = "drawSeparatesDefect"
    const draw = options?.draw ?? drawByDiagram
    const throwing = (when: "start" | "step"): Diagram.Drawable<M> => ({
      name: diagram.name,
      forms: diagram.forms,
      engines: diagram.engines,
      drawing: () => {
        if (when === "start") throw new Error("a drawing that throws")
        return Kernel.cooperative<number, Scene.Scene>({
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
    return yield* checklist(law, [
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

export { addPart, displacement, nodeEdits, type SmallEdit, smallEditSmallMoveLaw } from "./smallEditLaw.ts"
