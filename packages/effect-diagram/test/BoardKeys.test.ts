/**
 * The board's keys (PLAN step notes, s1 RESULTS section 6, by today's numbers), each driven through `TestSession` as a
 * hand drives a view: with nothing held the arrows, Home and End walk the parts that move, building only the drags of
 * the parts walked over; with a part held an arrow goes to the next target its way (`Session.towards`), Escape puts it
 * back and Enter drops it. Moved out of `Board.test.ts`, which keeps the board's other kept features. Each test names
 * today's test it follows.
 */
import { describe, expect, it } from "@effect/vitest"
import type * as Board from "effect-diagram/Board"
import * as Diagram from "effect-diagram/Diagram"
import * as Testing from "effect-diagram/testing"
import type * as Text from "effect-diagram/Text"
import { Flowchart } from "effect-diagram/types/flowchart"
import type { Model_ as FlowModel } from "effect-diagram/types/flowchart"
import { Kanban } from "effect-diagram/types/kanban"
import type { Model_ as KanbanModel } from "effect-diagram/types/kanban"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import type * as Scope from "effect/Scope"
import * as String from "effect/String"
import { free } from "./drag-models.ts"

const { TestSession } = Testing
const board = Kanban.guide.example as KanbanModel
const scoped = <A, E>(f: Effect.Effect<A, E, Scope.Scope | Text.TextMetrics>) =>
  f.pipe(Effect.scoped, Effect.provide(Testing.fixedText()))
const columnOf = (m: KanbanModel, id: string) =>
  Option.getOrUndefined(Array.findFirst(m.cards, (c) => c.id === id))?.column
const dragOf = <M>(s: Board.State<M>) => (s.interaction._tag === "Dragging" ? s.interaction : undefined)
/** What a drop lands on now, while a part is held. */
const choiceOf = <M>(s: Board.State<M>) => Option.getOrUndefined(dragOf(s)?.preview.choice ?? Option.none())

describe("a board's keys, driven by TestSession", () => {
  // Feature 44 (today's BoardUpdate:122): the arrows, Home and End walk the parts in reading order; an end stops.
  it.effect("walks the parts that move with the arrows, Home and End, in order, and stops at an end", () =>
    scoped(Effect.gen(function*() {
      const s = yield* TestSession.make(Kanban)(board, { animate: false })
      const walked: Array<string | undefined> = []
      for (const key of ["ArrowDown", "ArrowDown", "End", "ArrowDown", "Home", "ArrowUp", "ArrowRight"] as const) {
        yield* s.key(key)
        walked.push((yield* s.state).selection[0])
      }
      expect(walked).toEqual([
        "columns/todo",
        "cards/docs",
        "cards/#1",
        "cards/#1",
        "columns/todo",
        "columns/todo",
        "cards/docs"
      ])
    })))

  // A key tests a part when the walk reaches it, once a drawing: a press builds the drags it passes, not every part's.
  it.effect("asks for the drags of the parts a key walks over, not of every part", () =>
    scoped(Effect.gen(function*() {
      const ids = ["a", "b", "c", "d"]
      const chain = {
        title: "Chain",
        nodes: Array.map(ids, (id) => ({ id, label: String.toUpperCase(id) })),
        edges: Array.map(ids.slice(1), (to, i) => ({ from: ids[i]!, to }))
      } as FlowModel
      const asked: Array<string> = []
      const drag: Diagram.Override<FlowModel> = (g, _, part) => {
        asked.push(`${part.collection}/${part.id}`)
        return g.all
      }
      const s = yield* TestSession.make(Flowchart)(chain, {
        animate: false,
        target: Diagram.dragTarget(Flowchart, { drag })
      })
      const press = (key: "ArrowUp" | "Home" | "End") =>
        Effect.gen(function*() {
          asked.length = 0
          yield* s.key(key)
          return [(yield* s.state).selection[0], [...asked]]
        })
      // A node of a layered chain has no move, so Home passes the nodes to the first line; End knows the last.
      expect(yield* press("ArrowUp")).toEqual(["edges/c->d", ["edges/c->d"]])
      expect(yield* press("ArrowUp")).toEqual(["edges/b->c", ["edges/b->c"]])
      expect(yield* press("Home")).toEqual(["edges/a->b", ["nodes/a", "nodes/b", "nodes/c", "nodes/d", "edges/a->b"]])
      expect(yield* press("End")).toEqual(["edges/c->d", []])
    })))

  // Feature 47 (today's Drag:144): with a part held, an arrow goes to the next target its way (`Session.towards`),
  // Escape puts it back and Enter drops it.
  it.effect("picks up with Space, goes to the next target in an arrow's direction, puts back with Escape, drops with Enter", () =>
    scoped(Effect.gen(function*() {
      const s = yield* TestSession.make(Kanban)(board, { animate: false })
      yield* s.board.select(["cards/docs"])
      yield* s.key("Space")
      yield* s.key("ArrowRight")
      expect(choiceOf(yield* s.state)?.key).toBe("into:column:columns/done")
      yield* s.key("Escape")
      const back = yield* s.state
      expect([dragOf(back), back.version, columnOf(back.model, "docs")]).toEqual([undefined, 0, "todo"])
      yield* s.key("Space")
      yield* s.key("ArrowRight")
      yield* s.key("Enter")
      const dropped = yield* s.state
      expect([dragOf(dropped), dropped.version, columnOf(dropped.model, "docs")]).toEqual([undefined, 1, "done"])
    })))

  // Feature 47's nudge: a part that moves freely (a pin, `Drag.vary` over its middle) is nudged a step of the pin's
  // numbers each arrow, 8, and five steps with Shift, from where the last left it: two steps right and five down are
  // 16 and 40 px at zoom 1, the manual engine drawing at scale 1. Fails until m2-drag's fix (M2): the engine nudges a
  // vary from its spec's first numbers (`nudgesOf` in packages/drag's internal/drag/view.ts calls `nudged(v.node, ...)`,
  // which reads `node.params`), not from where it stands, so the second arrow right finds no nudge that way and
  // Shift+Down lands at (+16, +96)... from the press, not (+16, +40).
  it.effect.fails("nudges a part that moves freely a step each arrow, five with Shift, from where the last left it", () =>
    scoped(Effect.gen(function*() {
      const f = yield* TestSession.make(Flowchart)(free(4) as FlowModel, { animate: false })
      yield* f.board.select(["nodes/n1"])
      yield* f.key("Space")
      const at = dragOf(yield* f.state)?.preview.pointer
      yield* f.key("ArrowRight")
      yield* f.key("ArrowRight")
      yield* f.key("ArrowDown", true)
      const to = dragOf(yield* f.state)?.preview.pointer
      expect(
        to === undefined || at === undefined ? undefined : [Number.round(to.x - at.x, 3), Number.round(to.y - at.y, 3)]
      ).toEqual([16, 40])
    })))
})
