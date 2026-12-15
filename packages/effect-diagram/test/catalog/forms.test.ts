/**
 * A line's ends on a drawing the fit may draw in another form (`Diagram.moves`). The fit draws the first of a type's
 * forms that fits the room, so a move's drawing may come out in a form other than the one the drag started on, and
 * which one is known only once the move is laid out: the catalog cannot know it. A flowchart's forms are wide, tall and
 * narrow, laid out by the layered engine, which draws no line between a group and a part inside it, and rail, laid out
 * by the rail engine, which does. So a line's end goes to no group around its other end wherever a form the fit may
 * pick is layered, whatever form the drawing pressed is in; where the author names the engine, every form lays out
 * with it.
 *
 * Worked by hand on one model, laid out left to right: groups G and H, H inside G; S in G, P and Q in H, X in none;
 * the line x->p from X to P, 15 ranks long, and s->q from S to Q, 9. The layered forms need more than 560 px for it,
 * so at 560 the fit draws the rail form. A move of s->q's from end onto H makes a line the layered layout lays out
 * nowhere, which frees the 9 ranks, and that move's drawing comes out in the wide form with no line. Each end goes to
 * every part but the one it is on, nodes first in the model's order (S, P, Q, X), then H and G, except:
 *
 * - s->q's from end (on S, Q at the other end): not to H or G, which hold Q.
 * - s->q's to end (on Q, S at the other end): not to G, which holds S. H does not.
 * - x->p's from end (on X, P at the other end): not to H or G, which hold P.
 * - x->p's to end (on P, X at the other end): to both groups, as neither holds X.
 *
 * The same lists at 816 px, where the fit draws the wide form. Where the author names the rail engine, every form lays
 * out with it, and each end goes to every part. Every move offered draws its line.
 *
 * Each list is checked on `Diagram.moves`, and shown failing on a catalog that judges by the engine that drew the
 * scene alone, as the author naming it would (on the rail drawing it offers five moves whose drawing comes out layered,
 * with no line), and on one that judges every drawing as the layered engine's (it leaves out what the author's rail
 * engine draws).
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Part from "effect-diagram/Part"
import type * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import { Flowchart, type Model_ } from "effect-diagram/types/flowchart"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as String from "effect/String"
import { rejects } from "../stage/kit.ts"

type Model = Model_

const node = (id: string, group?: string) => ({
  id,
  label: String.toUpperCase(id),
  ...(group === undefined ? {} : { group })
})

const MODEL: Model = {
  layout: { direction: "LR" },
  nodes: [node("s", "g"), node("p", "h"), node("q", "h"), node("x")],
  edges: [{ from: "x", to: "p", length: 15 }, { from: "s", to: "q", length: 9 }],
  groups: [{ id: "h", parent: "g" }, { id: "g" }]
}
const RAIL: Model = { ...MODEL, layout: { direction: "LR", engine: "rail" } }

/** Each drawing: its name, the model and the room the fit draws it in. */
const DRAWINGS = [["fitted at 560 px", MODEL, 560], ["fitted at 816 px", MODEL, 816], ["rail", RAIL, 560]] as const
const LINES = ["s->q", "x->p"] as const

/** The moves offered for a line on a drawing. */
type Moves = (model: Model, scene: Scene.Scene, line: string) => ReadonlyArray<Diagram.Choice>

const real: Moves = (model, scene, line) => Diagram.moves(Flowchart, model, scene, { collection: "edges", id: line })
/**
 * Broken: judged by the engine that drew the scene alone, as where the author names it every form lays out with it
 * (both models are laid out left to right, and name no engine but the rail one).
 */
const sceneOnly: Moves = (model, scene, line) =>
  real({ ...model, layout: { direction: "LR", engine: scene.engine } }, scene, line)
/** Broken: every drawing judged as the layered engine's. */
const layeredOnly: Moves = (model, scene, line) =>
  real({ ...model, layout: { direction: "LR", engine: "layered" } }, scene, line)

const from = (key: string) => `end:from:${key}`
const to = (key: string) => `end:to:${key}`

/** Where a form the fit may pick is layered: no end onto a group around the other end. */
const FITTED = [
  ["s->q", [
    from("nodes/p"),
    from("nodes/q"),
    from("nodes/x"),
    to("nodes/s"),
    to("nodes/p"),
    to("nodes/x"),
    to("groups/h")
  ]],
  ["x->p", [
    from("nodes/s"),
    from("nodes/p"),
    from("nodes/q"),
    to("nodes/s"),
    to("nodes/q"),
    to("nodes/x"),
    to("groups/h"),
    to("groups/g")
  ]]
]

/** The answers, by hand: each drawing's engine and form, and each line's moves there. */
const ANSWERS = [
  ["fitted at 560 px", "rail", "rail", FITTED],
  ["fitted at 816 px", "layered", "wide", FITTED],
  ["rail", "rail", "wide", [
    ["s->q", [
      from("nodes/p"),
      from("nodes/q"),
      from("nodes/x"),
      from("groups/h"),
      from("groups/g"),
      to("nodes/s"),
      to("nodes/p"),
      to("nodes/x"),
      to("groups/h"),
      to("groups/g")
    ]],
    ["x->p", [
      from("nodes/s"),
      from("nodes/p"),
      from("nodes/q"),
      from("groups/h"),
      from("groups/g"),
      to("nodes/s"),
      to("nodes/q"),
      to("nodes/x"),
      to("groups/h"),
      to("groups/g")
    ]]
  ]]
]

const target = Diagram.dragTarget(Flowchart)
/** Where a move's held line is looked for: its key once the move is drawn, which reads no grab. */
const BODY = { _tag: "Body", u: 0.5, v: 0.5 } as const

/** Each drawing's engine and form and each line's moves there, and whether each move's drawing shows its line. */
const offered = (moves: Moves) =>
  Effect.forEach(DRAWINGS, ([name, model, width]) =>
    Effect.gen(function*() {
      const { scene } = yield* Diagram.drawTotal(Flowchart, model, { width })
      const lines = yield* Effect.forEach(LINES, (line) =>
        Effect.gen(function*() {
          const [choices, key] = [moves(model, scene, line), Part.key({ collection: "edges", id: line })]
          const drawn = yield* Effect.forEach(choices, (choice) =>
            Effect.gen(function*() {
              const shown = yield* target.render(Option.getOrThrow(target.apply(model, choice)), scene)
              const held = target.heldAfter?.(key, choice, BODY, model) ?? key
              return Array.some(shown.marks, (m) => m.part === held)
            }), { concurrency: 1 })
          return [[line, Array.map(choices, (c) => c.key)], drawn] as const
        }), { concurrency: 1 })
      const keys = Array.map(lines, ([listed]) => listed)
      return [[name, scene.engine, scene.fit.form, keys], Array.flatMap(lines, ([, drawn]) => drawn)] as const
    }), { concurrency: 1 })

/** The lists offered are the answers, and every move offered draws its line. */
const holds = (moves: Moves) =>
  Effect.map(offered(moves), (got) => {
    expect(Array.map(got, ([listed]) => listed)).toEqual(ANSWERS)
    expect(Array.every(Array.flatMap(got, ([, drawn]) => drawn), (d) => d)).toBe(true)
  })

describe("Diagram.moves: no end onto a group around the other where a form the fit may pick is layered", () => {
  it.effect("two lines among nested groups: drawn rail at 560 px, wide at 816, and rail as the author asks", () =>
    Effect.gen(function*() {
      yield* holds(real)
      yield* rejects(holds(sceneOnly))
      yield* rejects(holds(layeredOnly))
      // Judged by the scene's engine alone, the rail drawing offers moves whose drawing shows no line.
      const misread = yield* offered(sceneOnly)
      expect(Array.every(Array.flatMap(misread, ([, drawn]) => drawn), (d) => d)).toBe(false)
    }).pipe(Effect.provide(Testing.fixedText())))
})
