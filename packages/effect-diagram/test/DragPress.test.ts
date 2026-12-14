/**
 * A press from outside the drag group, through `effect-diagram/Drag` alone: what a board and an agent call (each
 * part's main mark, the spec a press drags, every state a part reaches, the transitions a spec asks for) and the
 * session's keys and rest.
 */
import { expect, layer } from "@effect/vitest"
import * as Draw from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/DragV1"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import { Flowchart } from "effect-diagram/types/flowchart"
import type { Model_ as Model } from "effect-diagram/types/flowchart"
import { Kanban } from "effect-diagram/types/kanban"
import type { Model_ as KanbanModel } from "effect-diagram/types/kanban"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as String from "effect/String"
import { branching } from "./drag-models.ts"

const centre = (scene: Scene.Scene, part: string): Scene.Point => {
  const mark = Drag.mainMarks(scene).get(part)
  expect(mark).toBeDefined()
  const b = Scene.bounds(mark === undefined ? [] : [mark])
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
}
const keys = <M>(spec: Drag.Spec<M>) => Array.map(Drag.reach(spec), (c) => c.key)
const moveDone: Drag.Choice = {
  key: "to:done",
  gesture: "into",
  label: "Done",
  patch: [{ op: "replace", path: "/cards/docs/column", value: "done" }],
  layout: []
}
const stay: Drag.Choice = { key: "stay", gesture: "custom", label: "Stay", patch: [], layout: [] }
const docs = { collection: "cards", id: "docs" }

layer(Testing.TestTextMetrics.layer())("Drag, a press from outside", (it) => {
  it.effect("mainMarks: every part once, in the scene's order, kept per scene", () =>
    Effect.gen(function*() {
      const model = branching(6) as Model
      const { scene } = yield* Draw.draw(Flowchart, model)
      const marks = Drag.mainMarks(scene)
      const parts = [...new Set(Array.flatMap(scene.marks, (m) => (m.part === undefined ? [] : [m.part])))]
      expect([...marks.keys()]).toEqual(parts)
      expect([...marks.keys()]).toEqual([
        ...Array.map(model.edges, (e) => `edges/${e.from}->${e.to}`),
        ...Array.map(model.nodes, (n) => `nodes/${n.id}`)
      ])
      // A node's main mark is the mark named as the part.
      expect(marks.get("nodes/n2")?.id).toBe("nodes/n2")
      expect(marks.get("nodes/n2")?.role).toBe("node")
      expect(Drag.mainMarks(scene)).toBe(marks)
      // A mark nothing places reads as it is: the scene's own.
      expect(Array.some(scene.marks, (m) => m === marks.get("nodes/n2"))).toBe(true)
    }))

  it.effect("a part drawn in a group with a map is grabbed under the pointer, in the scene's space, as hit sees it", () =>
    Effect.gen(function*() {
      const model = branching(6) as Model
      const { scene: plain } = yield* Draw.draw(Flowchart, model)
      // The same marks in a group that halves them and moves them over: drawn where the group puts them.
      const scene = Scene.group(
        { ...plain, marks: [] },
        { id: "moved", transform: [0.5, 0, 0, 0.5, 120, 60] },
        plain.marks
      )
      const own = Scene.bounds(Array.fromNullishOr(Drag.mainMarks(plain).get("nodes/n2")))
      const drawn = { x: 0.5 * own.x + 120, y: 0.5 * own.y + 60, width: 0.5 * own.width, height: 0.5 * own.height }
      const at = { x: drawn.x + 0.25 * drawn.width, y: drawn.y + 0.75 * drawn.height }
      expect(Option.getOrUndefined(Scene.hit(scene, at))?.part).toBe("nodes/n2")
      // Its main mark is where it is drawn, and a press there grabs the point under the pointer: the start, drawn,
      // has it there.
      const main = Scene.bounds(Array.fromNullishOr(Drag.mainMarks(scene).get("nodes/n2")))
      Array.forEach(["x", "y", "width", "height"] as const, (k) => expect(main[k]).toBeCloseTo(drawn[k], 9))
      const n2 = { collection: "nodes", id: "n2" }
      const grabbed = yield* Drag.targetOf(Draw.dragTargetV1(Flowchart))(model, scene, n2, at, stay)
      expect(grabbed.x).toBeCloseTo(at.x, 9)
      expect(grabbed.y).toBeCloseTo(at.y, 9)
    }))

  it.effect("specAt: a part pressed at its centre drags what generate offers there", () =>
    Effect.gen(function*() {
      const model = branching(6) as Model
      const { scene } = yield* Draw.draw(Flowchart, model)
      const node = { collection: "nodes", id: "n2" }
      const spec = Drag.specAt(Draw.dragTargetV1(Flowchart))(model, scene, node, centre(scene, "nodes/n2"))
      expect(keys(spec).length).toBeGreaterThan(0)
      expect(keys(spec)).toEqual(keys(Drag.generate(Draw.dragTargetV1(Flowchart))(model, scene, node).all))
    }))

  it.effect("specAt grabs a line by its nearer end; moves offers both ends, each state once", () =>
    Effect.gen(function*() {
      const model = branching(6) as Model
      const { scene } = yield* Draw.draw(Flowchart, model)
      const edge = { collection: "edges", id: "n0->n1" }
      // n0 is the line's `from` end, n1 its `to` end.
      const fromEnd = keys(Drag.specAt(Draw.dragTargetV1(Flowchart))(model, scene, edge, centre(scene, "nodes/n0")))
      const toEnd = keys(Drag.specAt(Draw.dragTargetV1(Flowchart))(model, scene, edge, centre(scene, "nodes/n1")))
      expect(fromEnd.length).toBeGreaterThan(0)
      expect(toEnd.length).toBeGreaterThan(0)
      expect(Array.every(fromEnd, (k) => String.startsWith(k, "end:from:"))).toBe(true)
      expect(Array.every(toEnd, (k) => String.startsWith(k, "end:to:"))).toBe(true)
      expect(Array.map(Drag.moves(Draw.dragTargetV1(Flowchart))(model, scene, edge), (c) => c.key)).toEqual([
        ...new Set([...fromEnd, ...toEnd])
      ])
      // A part that is not a line: the states of a press at its centre.
      const node = { collection: "nodes", id: "n2" }
      expect(Array.map(Drag.moves(Draw.dragTargetV1(Flowchart))(model, scene, node), (c) => c.key)).toEqual(
        keys(Drag.specAt(Draw.dragTargetV1(Flowchart))(model, scene, node, centre(scene, "nodes/n2")))
      )
    }))

  it.effect("specAt and moves put a page's drags over the type's", () =>
    Effect.gen(function*() {
      const kb = Kanban.guide.example as KanbanModel
      const { scene } = yield* Draw.draw(Kanban, kb)
      const at = centre(scene, "cards/docs")
      expect(keys(Drag.specAt(Draw.dragTargetV1(Kanban))(kb, scene, docs, at))).toEqual(["into:column:columns/done"])
      const page: Drag.Override<KanbanModel> = (generated) => Drag.closest([generated.all, Drag.fixed(moveDone)])
      expect(keys(Drag.specAt(Draw.dragTargetV1(Kanban))(kb, scene, docs, at, { drag: page }))).toEqual([
        "into:column:columns/done",
        "to:done"
      ])
      expect(Array.map(Drag.moves(Draw.dragTargetV1(Kanban))(kb, scene, docs, { drag: page }), (c) => c.key)).toEqual([
        "into:column:columns/done",
        "to:done"
      ])
    }))

  it.effect("a type's and a page's drags are told where the part was pressed, and may pick by it", () =>
    Effect.scoped(Effect.gen(function*() {
      const kb = Kanban.guide.example as KanbanModel
      const { scene } = yield* Draw.draw(Kanban, kb)
      const card = Scene.bounds(Array.fromNullishOr(Drag.mainMarks(scene).get("cards/docs")))
      const presses: Array<Drag.Press> = []
      // The card's left half takes it one way, its right half the other.
      const page: Drag.Override<KanbanModel> = (_generated, _model, _part, press) => {
        presses.push(press)
        return Drag.fixed({ ...moveDone, key: press.at.x < card.x + card.width / 2 ? "left" : "right" })
      }
      const left = { x: card.x + card.width / 4, y: card.y + card.height / 2 }
      const right = { x: card.x + (card.width * 3) / 4, y: card.y + card.height / 2 }
      expect(keys(Drag.specAt(Draw.dragTargetV1(Kanban))(kb, scene, docs, left, { drag: page }))).toEqual(["left"])
      expect(keys(Drag.specAt(Draw.dragTargetV1(Kanban))(kb, scene, docs, right, { drag: page }))).toEqual(["right"])
      expect(presses[0]?.at).toEqual(left)
      const grab = presses[0]?.grab
      expect(grab?._tag === "Body" ? [grab.u, grab.v] : []).toEqual([expect.closeTo(0.25), expect.closeTo(0.5)])
      // A part no pointer pressed, as an agent's moves list it, is pressed at its main mark's centre.
      expect(Array.map(Drag.moves(Draw.dragTargetV1(Kanban))(kb, scene, docs, { drag: page }), (c) => c.key)).toEqual([
        "right"
      ])
      expect(presses[2]?.at).toEqual(centre(scene, "cards/docs"))
      // A drag started there runs the spec of that press.
      const session = yield* Drag.start(Draw.dragTargetV1(Kanban))(kb, scene, docs, left, { drag: page })
      expect(keys(session.spec)).toEqual(["left"])
    })))

  it("transitions: the first of each a spec names, outermost first", () => {
    expect(Drag.transitions(Drag.fixed(stay))).toEqual({})
    const both = Drag.fixed(stay).pipe(
      Drag.withDropTransition({ duration: 80 }),
      Drag.withBranchTransition({ duration: 120, curve: "linear" })
    )
    expect(Drag.transitions(both)).toEqual({ drop: { duration: 80 }, branch: { duration: 120, curve: "linear" } })
    const outer = Drag.fixed(stay).pipe(
      Drag.withDropTransition({ duration: 50 }),
      Drag.withDropTransition({ duration: 200 })
    )
    expect(Drag.transitions(outer)).toEqual({ drop: { duration: 200 } })
    // Inside a combinator, too.
    expect(Drag.transitions(Drag.closest([Drag.fixed(stay).pipe(Drag.withBranchTransition({ duration: 90 }))])))
      .toEqual({ branch: { duration: 90 } })
  })

  it.effect("start runs specAt's spec for the press, or the spec it is given", () =>
    Effect.scoped(Effect.gen(function*() {
      const kb = Kanban.guide.example as KanbanModel
      const { scene } = yield* Draw.draw(Kanban, kb)
      const at = centre(scene, "cards/docs")
      const target = Draw.dragTargetV1(Kanban)
      const own = yield* Drag.start(target)(kb, scene, docs, at)
      expect(keys(own.spec)).toEqual(keys(Drag.specAt(Draw.dragTargetV1(Kanban))(kb, scene, docs, at)))
      const spec = Drag.fixed<KanbanModel>(moveDone, { guess: centre(scene, "columns/done") })
      const given = yield* Drag.start(target)(kb, scene, docs, at, { spec })
      expect(keys(given.spec)).toEqual(["to:done"])
      yield* given.move(centre(scene, "columns/done"))
      expect((yield* given.drop)?.key).toBe("to:done")
    })))

  it.effect("Session.towards picks the target that way; Session.idle once the renders rest", () =>
    Effect.scoped(Effect.gen(function*() {
      const kb = Kanban.guide.example as KanbanModel
      const { scene } = yield* Draw.draw(Kanban, kb)
      const at = centre(scene, "cards/docs")
      const session = yield* Drag.start(Draw.dragTargetV1(Kanban))(kb, scene, docs, at)
      // The renders wait behind the press.
      expect(session.idle()).toBe(false)
      for (let i = 0; i < 4000 && !session.idle(); i++) yield* Effect.yieldNow
      expect(session.idle()).toBe(true)
      // The done column lies to the right; nothing lies to the left.
      expect(session.towards(at, { x: -1, y: 0 })).toBeUndefined()
      const right = session.towards(at, { x: 1, y: 0 })
      expect(right).toBeDefined()
      if (right === undefined) return
      expect(right.x).toBeGreaterThan(at.x)
      expect((yield* session.move(right)).choice?.key).toBe("into:column:columns/done")
      expect((yield* session.drop)?.key).toBe("into:column:columns/done")
    })))
})
