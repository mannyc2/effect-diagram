/**
 * A line's ends among a flowchart's groups (`DragTarget.moves`): a line's end goes to every part its reference names but
 * the one it is on, a group around its other end too, and every move offered draws its line, whichever engine lays the
 * drawing out: the layered one, which lays each group out by itself, or the manual one, which places the whole drawing
 * at once.
 *
 * Worked by hand on one model: groups G and H, H inside G; In in G, Deep in H, Out in neither; the line e from Out to
 * In and the line x from G to Out. The parts are nodes first, in the model's order (In, Deep, Out, then G, H).
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as DragTarget from "effect-diagram/DragTarget"
import * as Part from "effect-diagram/Part"
import * as Testing from "effect-diagram/testing/text"
import { Flowchart, type Model_ } from "effect-diagram/types/flowchart"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"

type Model = Model_

const LAYERED: Model = {
  nodes: [{ id: "n", label: "In", group: "g" }, { id: "k", label: "Deep", group: "h" }, { id: "m", label: "Out" }],
  edges: [{ id: "e", from: "m", to: "n" }, { id: "x", from: "g", to: "m" }],
  groups: [{ id: "g", label: "G" }, { id: "h", label: "H", parent: "g" }]
}
const MANUAL: Model = { ...LAYERED, layout: { engine: "manual" } }

const from = (key: string) => `end:from:${key}`
const to = (key: string) => `end:to:${key}`

/** The answers, by hand: each line's moves, on either drawing. */
const ANSWERS = [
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
] as const

const target = DragTarget.make(Flowchart)

describe("DragTarget.moves: a line's end goes to every part but its own", () => {
  it.effect.each([["layered", LAYERED], ["manual", MANUAL]] as const)(
    "two lines among nested groups, laid out by the %s engine: each move offered draws its line",
    ([, model]) =>
      Effect.gen(function*() {
        const { scene } = yield* Diagram.drawTotal(Flowchart, model)
        for (const [line, keys] of ANSWERS) {
          const choices = DragTarget.moves(Flowchart, model, scene, { collection: "edges", id: line })
          expect(Array.map(choices, (c) => c.key)).toEqual(keys)
          for (const choice of choices) {
            const shown = yield* target.render(Option.getOrThrow(target.apply(model, choice)), scene)
            expect(Array.some(shown.marks, (m) => m.part === Part.key({ collection: "edges", id: line }))).toBe(true)
          }
        }
      }).pipe(Effect.provide(Testing.fixedText()))
  )
})
