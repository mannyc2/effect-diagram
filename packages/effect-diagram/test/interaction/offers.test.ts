/**
 * Suite 5's `offeredMovesApplyLaw` (`InteractionLaws`, spec 04 §4.2): every move `Diagram.moves` offers, what the
 * keyboard and an agent are offered, is one the model takes. It holds on every built-in type that offers a move, over
 * its guide example and the models `arbitrary` draws; on the four that offer none (info and venn drag nothing, a radar
 * and a single-series xychart move a value alone, a vary with no step to list) it says it checked nothing. It fails
 * on what offers every move a part's drags reach, refused or not (a sequence's block put away from the steps it holds,
 * a step put into a message), and on what offers a line's end onto a node the model lacks.
 *
 * It fails too on what offers a part that is no line nothing where its drags reach moves the model takes: pressed by
 * its body, the guide example's else (`#3`) reaches two, put before Authorise (`order:0`) and after the note
 * (`order:2`), so what offers it none drops them silently, as the catalog did an else with an id of its own. And it
 * draws each model in the look it is given: every scene it offers moves on is drawn in `contrast` when asked.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as Look from "effect-diagram/Look"
import * as Part from "effect-diagram/Part"
import * as Testing from "effect-diagram/testing"
import * as Types from "effect-diagram/Types"
import { Flowchart, type Model_ as FlowModel } from "effect-diagram/types/flowchart"
import { type Model_ as SequenceModel, Sequence } from "effect-diagram/types/sequence"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"

const { InteractionLaws } = Testing

/** The types that offer no move: the law checks nothing on them. */
const NONE: ReadonlyArray<string> = ["info", "radar", "venn", "xychart"]

/** Broken: every move a part's drags reach that edits something, the model's refusals among them. */
const everyReached = <M, E>(diagram: Diagram.Diagram<M, E>): Testing.InteractionLaws.Moves<M> => {
  const target = Diagram.dragTarget(diagram)
  return (model, scene, part) =>
    Array.filter(Drag.actionsOf(target, model, scene, Part.key(part)), (c) => c.patch.length > 0)
}

/** Broken: a line's `to` end offered onto `nowhere`, a node no model has, beside the moves offered. */
const toNowhere: Testing.InteractionLaws.Moves<FlowModel> = (model, scene, part) => [
  ...Diagram.moves(Flowchart, model, scene, part),
  ...(part.collection === "edges"
    ? [{
      key: "end:to:nodes/nowhere",
      gesture: "end" as const,
      label: "Connect it to nowhere",
      patch: [{ op: "replace" as const, path: Part.pointer(["edges", part.id, "to"]), value: "nowhere" }],
      layout: []
    }]
    : [])
]

/** Broken: the guide example's else offered nothing, every other part what `Diagram.moves` offers it. */
const dropsElse: Testing.InteractionLaws.Moves<SequenceModel> = (model, scene, part) =>
  Part.key(part) === "steps/#3" ? [] : Diagram.moves(Sequence, model, scene, part)

/** `Diagram.moves`, the look of each scene it is asked on kept in `looks`. */
const lookingAt = (looks: Array<string>): Testing.InteractionLaws.Moves<FlowModel> => (model, scene, part) => {
  looks.push(scene.look)
  return Diagram.moves(Flowchart, model, scene, part)
}

const OK = { law: "offeredMovesApplyLaw", ok: true }

describe("InteractionLaws, suite 5: every move offered is one the model takes", () => {
  for (const folder of Types.folders) {
    const diagram: Diagram.Any = Types.byFolder[folder].mermaid.diagram
    if (NONE.includes(folder)) {
      it.effect(`offeredMovesApplyLaw checks nothing on ${folder}, which offers no move`, () =>
        Effect.gen(function*() {
          const result = yield* InteractionLaws.offeredMovesApplyLaw(diagram, { runs: 8 })
          expect([result.ok, result.message]).toEqual([
            false,
            "checked nothing: no model drew a part that is offered a move"
          ])
        }).pipe(Effect.provide(Testing.fixedText())))
    } else {
      it.effect(`offeredMovesApplyLaw holds on ${folder}`, () =>
        Effect.gen(function*() {
          expect(yield* InteractionLaws.offeredMovesApplyLaw(diagram, { runs: 8 })).toEqual(OK)
        }).pipe(Effect.provide(Testing.fixedText())))
    }
  }

  it.effect("offeredMovesApplyLaw fails on what offers the model's refusals: every move reached, or a dangling end", () =>
    Effect.gen(function*() {
      const refused = expect.stringMatching(/^\S+ is offered \S+, which the model refuses \(.+\)$/)
      const reached = yield* InteractionLaws.offeredMovesApplyLaw<SequenceModel, unknown>(Sequence, {
        moves: everyReached(Sequence),
        runs: 0
      })
      expect([reached.ok, reached.message]).toEqual([false, refused])
      const nowhere = yield* InteractionLaws.offeredMovesApplyLaw(Flowchart, { moves: toNowhere, runs: 0 })
      expect([nowhere.ok, nowhere.message]).toEqual([
        false,
        expect.stringMatching(/^edges\/\S+ is offered end:to:nodes\/nowhere, which the model refuses \(.*dangling-ref/)
      ])
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("offeredMovesApplyLaw fails on what offers a part that is no line nothing, where its drags reach moves", () =>
    Effect.gen(function*() {
      const dropped = yield* InteractionLaws.offeredMovesApplyLaw<SequenceModel, unknown>(Sequence, {
        moves: dropsElse,
        runs: 0
      })
      expect([dropped.ok, dropped.message]).toEqual([
        false,
        "steps/#3 is offered no move, though pressed by its body its drags reach order:0, order:2, which the model takes"
      ])
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("offeredMovesApplyLaw draws each model in the look it is given", () =>
    Effect.gen(function*() {
      const looks: Array<string> = []
      const result = yield* InteractionLaws.offeredMovesApplyLaw(Flowchart, {
        look: Look.contrast,
        moves: lookingAt(looks),
        runs: 0
      })
      expect([result.ok, Array.dedupe(looks)]).toEqual([true, ["contrast"]])
    }).pipe(Effect.provide(Testing.fixedText())))
})
