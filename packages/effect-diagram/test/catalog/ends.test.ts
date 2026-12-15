/**
 * A line's ends among a flowchart's groups (`Diagram.moves`): a line's end goes to each part its reference names, but
 * not where the line would join a part to a group around it (a node or a group inside it, at any depth) on a drawing
 * whose engine lays groups out level by level, as the layered one does: there the layout draws no such line ("joins a
 * part to the group around it and is not drawn"), so the move would show nothing. An engine that places the whole
 * drawing at once, as the manual one does, draws such a line, and the end may go there. A loop is no such line: a line
 * from a part to itself is drawn, a group's too.
 *
 * Worked by hand on one model: groups G and H, H inside G; In in G, Deep in H, Out in neither; the line e from Out to
 * In and the line x from G to Out. Each end may go to every part but the one it is on, nodes first, in the model's
 * order (In, Deep, Out, then G, H). Laid out by the layered engine:
 *
 * - e's from end (on Out) goes to In (a loop on In), Deep and H, not G: G holds In, e's other end.
 * - e's to end (on In) goes to Deep, Out (a loop on Out), G and H: none of them holds Out, and Out holds none.
 * - x's from end (on G) goes to In, Deep, Out (a loop) and H: none holds Out.
 * - x's to end (on Out) goes to G alone (a loop on G): G holds In, H, and Deep inside H.
 *
 * Laid out by the manual engine, each end goes to every one of them, G for e's from end and In, Deep and H for x's to
 * end too. Every move offered draws its line. Each list is checked on `Diagram.moves`, and shown failing on a catalog
 * that reads every scene as the manual engine's (it offers the lines the layered layout draws not at all) and one that
 * reads every scene as the layered engine's (it leaves out the lines the manual engine draws).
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
import { rejects } from "../stage/kit.ts"

type Model = Model_

const LAYERED: Model = {
  nodes: [{ id: "n", label: "In", group: "g" }, { id: "k", label: "Deep", group: "h" }, { id: "m", label: "Out" }],
  edges: [{ id: "e", from: "m", to: "n" }, { id: "x", from: "g", to: "m" }],
  groups: [{ id: "g", label: "G" }, { id: "h", label: "H", parent: "g" }]
}
const MANUAL: Model = { ...LAYERED, layout: { engine: "manual" } }

const LINES = ["e", "x"] as const

/** The moves offered for a line, by the parts it is drawn among: each key, as `end:<end>:<collection>/<id>`. */
type Moves = (model: Model, scene: Scene.Scene, line: string) => ReadonlyArray<Diagram.Choice>

const real: Moves = (model, scene, line) => Diagram.moves(Flowchart, model, scene, { collection: "edges", id: line })
/**
 * Broken: every drawing read as the manual engine's (as where the author names it every form lays out with it, and the
 * scene's engine), so a line no level draws is offered on a layered drawing.
 */
const asManual: Moves = (model, scene, line) =>
  real({ ...model, layout: { engine: "manual" } }, { ...scene, engine: "manual" }, line)
/** Broken: every drawing read as the layered engine's, so a line the manual engine draws is left out. */
const asLayered: Moves = (model, scene, line) =>
  real({ ...model, layout: { engine: "layered" } }, { ...scene, engine: "layered" }, line)

const from = (key: string) => `end:from:${key}`
const to = (key: string) => `end:to:${key}`

/** The answers, by hand: each line's moves on each drawing. */
const ANSWERS = [
  ["layered", [
    ["e", [
      from("nodes/n"),
      from("nodes/k"),
      from("groups/h"),
      to("nodes/k"),
      to("nodes/m"),
      to("groups/g"),
      to("groups/h")
    ]],
    ["x", [from("nodes/n"), from("nodes/k"), from("nodes/m"), from("groups/h"), to("groups/g")]]
  ]],
  ["manual", [
    ["e", [
      from("nodes/n"),
      from("nodes/k"),
      from("groups/g"),
      from("groups/h"),
      to("nodes/k"),
      to("nodes/m"),
      to("groups/g"),
      to("groups/h")
    ]],
    ["x", [
      from("nodes/n"),
      from("nodes/k"),
      from("nodes/m"),
      from("groups/h"),
      to("nodes/n"),
      to("nodes/k"),
      to("groups/g"),
      to("groups/h")
    ]]
  ]]
]

const target = Diagram.dragTarget(Flowchart)

/** Each move offered for each line on each drawing: its key, and whether its drawing shows the line (marks under it). */
const offered = (moves: Moves) =>
  Effect.forEach([["layered", LAYERED], ["manual", MANUAL]] as const, ([name, model]) =>
    Effect.gen(function*() {
      const { scene } = yield* Diagram.drawTotal(Flowchart, model)
      const lines = yield* Effect.forEach(LINES, (line) =>
        Effect.gen(function*() {
          const choices = moves(model, scene, line)
          const drawn = yield* Effect.forEach(choices, (choice) =>
            Effect.gen(function*() {
              const next = Option.getOrThrow(target.apply(model, choice))
              const shown = yield* target.render(next, scene)
              return Array.some(shown.marks, (m) => m.part === Part.key({ collection: "edges", id: line }))
            }), { concurrency: 1 })
          return [[line, Array.map(choices, (c) => c.key)], drawn] as const
        }), { concurrency: 1 })
      return [[name, Array.map(lines, ([keys]) => keys)], Array.flatMap(lines, ([, drawn]) => drawn)] as const
    }), { concurrency: 1 })

/** The lists offered are the answers, and every move offered draws its line. */
const holds = (moves: Moves) =>
  Effect.map(offered(moves), (got) => {
    expect(Array.map(got, ([keys]) => keys)).toEqual(ANSWERS)
    expect(Array.every(Array.flatMap(got, ([, drawn]) => drawn), (d) => d)).toBe(true)
  })

describe("Diagram.moves: a line's end goes to no group around its other end where the layout draws no such line", () => {
  it.effect("two lines among nested groups, each end on a layered drawing and on a manual one, worked by hand", () =>
    Effect.gen(function*() {
      yield* holds(real)
      yield* rejects(holds(asManual))
      yield* rejects(holds(asLayered))
      // The manual reading offers on the layered drawing moves that draw no line.
      const misread = yield* offered(asManual)
      expect(Array.every(Array.flatMap(misread, ([, drawn]) => drawn), (d) => d)).toBe(false)
    }).pipe(Effect.provide(Testing.fixedText())))
})
