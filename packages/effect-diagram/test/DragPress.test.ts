/**
 * A press from outside the drag group, through `effect-diagram/Drag` and the diagram's catalog alone: what a board and
 * an agent call (each part's main mark, where a press grabs a part, the spec a press drags, every choice a part's drags
 * reach, the transitions a spec asks for) and the session's spec, keyboard and rest.
 */
import { expect, layer } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as DragTarget from "effect-diagram/DragTarget"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing/text"
import { Flowchart } from "effect-diagram/types/flowchart"
import type { Model_ as Model } from "effect-diagram/types/flowchart"
import { Kanban } from "effect-diagram/types/kanban"
import type { Model_ as KanbanModel } from "effect-diagram/types/kanban"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as String from "effect/String"
import { branching } from "./drag-models.ts"

const isBody = /*#__PURE__*/ Data.taggedEnum<Drag.Grab>().$is("Body")

const centre = (scene: Scene.Scene, part: string): Scene.Point => {
  const mark = Drag.mainMarks(scene).get(part)
  expect(mark).toBeDefined()
  const b = Scene.bounds(mark === undefined ? [] : [mark])
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
}
/** The keys of every choice a spec reaches, in the keyboard's order. */
const keys = <M>(spec: Drag.Spec<M, Diagram.Choice>) => Array.map(Drag.reach(spec), (c) => c.key)
const keysOf = (choices: ReadonlyArray<Diagram.Choice>) => Array.map(choices, (c) => c.key)
/** What a drop on anything but the stay does: every key but the stay's. */
const edits = (ks: ReadonlyArray<string>) => Array.filter(ks, (k) => k !== "stay")
const moveDone: Diagram.Choice = {
  key: "to:done",
  gesture: "into",
  label: "Done",
  patch: [{ op: "replace", path: "/cards/docs/column", value: "done" }],
  layout: []
}
const stay: Diagram.Choice = { key: "stay", gesture: "custom", label: "Stay", patch: [], layout: [] }
const DOCS = "cards/docs"
const docs = { collection: "cards", id: "docs" }
const pressed = (at: Scene.Point) => Drag.sample(at, 0, 0)

layer(Testing.TestTextMetrics.layer())("Drag, a press from outside", (it) => {
  it.effect("mainMarks: every part once, in the scene's order, kept per scene", () =>
    Effect.gen(function*() {
      const model = branching(6) as Model
      const { scene } = yield* Diagram.draw(Flowchart, model)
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
      const { scene: plain } = yield* Diagram.draw(Flowchart, model)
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
      // Its main mark is where it is drawn, and a press there grabs the point under the pointer: a quarter across the
      // node and three quarters down, which the scene draws at the pointer.
      const main = Scene.bounds(Array.fromNullishOr(Drag.mainMarks(scene).get("nodes/n2")))
      Array.forEach(["x", "y", "width", "height"] as const, (k) => expect(main[k]).toBeCloseTo(drawn[k], 9))
      const grab = Drag.grabOf(scene, "nodes/n2", at)
      expect(isBody(grab) ? [grab.u, grab.v] : []).toEqual([expect.closeTo(0.25, 9), expect.closeTo(0.75, 9)])
      const grabbed = Drag.grabPoint(scene, "nodes/n2", grab)
      expect(grabbed?.x).toBeCloseTo(at.x, 9)
      expect(grabbed?.y).toBeCloseTo(at.y, 9)
    }))

  it.effect(
    "targetOf reads a state that gives back the start where the drag reads it, in the scene it started on: a part " +
      "drawn in a group with a map, under the pointer",
    () =>
      Effect.gen(function*() {
        const model = branching(6) as Model
        const { scene: plain } = yield* Diagram.draw(Flowchart, model)
        const scene = Scene.group(
          { ...plain, marks: [] },
          { id: "moved", transform: [0.5, 0, 0, 0.5, 120, 60] },
          plain.marks
        )
        const own = Scene.bounds(Array.fromNullishOr(Drag.mainMarks(plain).get("nodes/n2")))
        const at = { x: 0.5 * (own.x + 0.25 * own.width) + 120, y: 0.5 * (own.y + 0.75 * own.height) + 60 }
        // The engine reads the stay as the start: drawn as the scene the drag started on, the grabbed point there.
        const grabbed = yield* Drag.targetOf(DragTarget.make(Flowchart), model, scene, "nodes/n2", at, stay)
        expect(grabbed.x).toBeCloseTo(at.x, 9)
        expect(grabbed.y).toBeCloseTo(at.y, 9)
      })
  )

  it.effect("specAt: a part pressed at its centre drags what generate offers there", () =>
    Effect.gen(function*() {
      const model = branching(6) as Model
      const { scene } = yield* Diagram.draw(Flowchart, model)
      const node = { collection: "nodes", id: "n2" }
      const spec = DragTarget.make(Flowchart).specAt(model, scene, "nodes/n2", centre(scene, "nodes/n2"))
      // The stay first, then the places n2 can go.
      expect(keys(spec)[0]).toBe("stay")
      expect(edits(keys(spec)).length).toBeGreaterThan(0)
      expect(keys(spec)).toEqual(keys(DragTarget.generate(Flowchart, model, scene, node).all))
    }))

  it.effect("specAt grabs a line by its nearer end; moves offers both ends' edits, each choice once", () =>
    Effect.gen(function*() {
      const model = branching(6) as Model
      const { scene } = yield* Diagram.draw(Flowchart, model)
      const target = DragTarget.make(Flowchart)
      const edge = { collection: "edges", id: "n0->n1" }
      // n0 is the line's `from` end, n1 its `to` end: a press nearer one drags that end, or puts the line back.
      const fromEnd = keys(target.specAt(model, scene, "edges/n0->n1", centre(scene, "nodes/n0")))
      const toEnd = keys(target.specAt(model, scene, "edges/n0->n1", centre(scene, "nodes/n1")))
      expect([fromEnd[0], toEnd[0]]).toEqual(["stay", "stay"])
      expect(edits(fromEnd).length).toBeGreaterThan(0)
      expect(edits(toEnd).length).toBeGreaterThan(0)
      expect(Array.every(edits(fromEnd), (k) => String.startsWith(k, "end:from:"))).toBe(true)
      expect(Array.every(edits(toEnd), (k) => String.startsWith(k, "end:to:"))).toBe(true)
      // An agent is offered what each end's drags edit, not the stay, which edits nothing.
      expect(keysOf(DragTarget.moves(Flowchart, model, scene, edge))).toEqual([
        ...new Set([...edits(fromEnd), ...edits(toEnd)])
      ])
      // A part that is not a line: what a press at its centre drags, but the stay.
      const node = { collection: "nodes", id: "n2" }
      expect(keysOf(DragTarget.moves(Flowchart, model, scene, node))).toEqual(
        edits(keys(target.specAt(model, scene, "nodes/n2", centre(scene, "nodes/n2"))))
      )
    }))

  it.effect("specAt and moves put a page's drags over the type's", () =>
    Effect.gen(function*() {
      const kb = Kanban.guide.example as KanbanModel
      const { scene } = yield* Diagram.draw(Kanban, kb)
      const at = centre(scene, DOCS)
      // The docs card is alone in Todo: it stays, or goes into Done.
      expect(keys(DragTarget.make(Kanban).specAt(kb, scene, DOCS, at))).toEqual([
        "stay",
        "into:column:columns/done"
      ])
      const page: Diagram.Override<KanbanModel> = (generated) =>
        Drag.closest([generated.all, Drag.fixed<KanbanModel, Diagram.Choice>(moveDone)])
      expect(keys(DragTarget.make(Kanban, { drag: page }).specAt(kb, scene, DOCS, at))).toEqual([
        "stay",
        "into:column:columns/done",
        "to:done"
      ])
      expect(keysOf(DragTarget.moves(Kanban, kb, scene, docs, { drag: page }))).toEqual([
        "into:column:columns/done",
        "to:done"
      ])
    }))

  it.effect("a type's and a page's drags are told where the part was pressed, and may pick by it", () =>
    Effect.scoped(Effect.gen(function*() {
      const kb = Kanban.guide.example as KanbanModel
      const { scene } = yield* Diagram.draw(Kanban, kb)
      const card = Scene.bounds(Array.fromNullishOr(Drag.mainMarks(scene).get(DOCS)))
      const presses: Array<Drag.Press> = []
      // The card's left half takes it one way, its right half the other.
      const page: Diagram.Override<KanbanModel> = (_generated, _model, _part, press) => {
        presses.push(press)
        const key = press.at.x < card.x + card.width / 2 ? "left" : "right"
        return Drag.fixed<KanbanModel, Diagram.Choice>({ ...moveDone, key })
      }
      const target = DragTarget.make(Kanban, { drag: page })
      const left = { x: card.x + card.width / 4, y: card.y + card.height / 2 }
      const right = { x: card.x + (card.width * 3) / 4, y: card.y + card.height / 2 }
      expect(keys(target.specAt(kb, scene, DOCS, left))).toEqual(["left"])
      expect(keys(target.specAt(kb, scene, DOCS, right))).toEqual(["right"])
      expect(presses[0]?.at).toEqual(left)
      const grab = presses[0]?.grab
      expect(isBody(grab) ? [grab.u, grab.v] : []).toEqual([expect.closeTo(0.25), expect.closeTo(0.5)])
      // A part no pointer pressed, as an agent's moves list it, is pressed at its main mark's centre.
      expect(keysOf(DragTarget.moves(Kanban, kb, scene, docs, { drag: page }))).toEqual(["right"])
      expect(presses[2]?.at).toEqual(centre(scene, DOCS))
      // A drag started there runs the spec of that press.
      const session = yield* Drag.start(target, { state: kb, scene, part: DOCS, pointer: pressed(left) })
      expect(keys(yield* session.spec)).toEqual(["left"])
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
      const { scene } = yield* Diagram.draw(Kanban, kb)
      const at = centre(scene, DOCS)
      const target = DragTarget.make(Kanban)
      const own = yield* Drag.start(target, { state: kb, scene, part: DOCS, pointer: pressed(at) })
      expect(keys(yield* own.spec)).toEqual(["stay", "into:column:columns/done"])
      // A spec of the caller's own: the card stays, or goes to Done by a choice the type has not got.
      const done = centre(scene, "columns/done")
      const spec = Drag.closest([
        DragTarget.generate(Kanban, kb, scene, docs).stay,
        Drag.fixed<KanbanModel, Diagram.Choice>(moveDone, { guess: done })
      ])
      const given = yield* Drag.start(target, { state: kb, scene, part: DOCS, pointer: pressed(at), spec })
      expect(keys(yield* given.spec)).toEqual(["stay", "to:done"])
      yield* given.move(Drag.sample(done, 1, 16))
      yield* given.awaitSettled
      expect(Option.map(yield* given.drop, (c) => c.key)).toEqual(Option.some("to:done"))
    })))

  it.effect("Session.towards picks the target that way, once the renders rest", () =>
    Effect.scoped(Effect.gen(function*() {
      const kb = Kanban.guide.example as KanbanModel
      const { scene } = yield* Diagram.draw(Kanban, kb)
      const at = centre(scene, DOCS)
      const session = yield* Drag.start(DragTarget.make(Kanban), {
        state: kb,
        scene,
        part: DOCS,
        pointer: pressed(at)
      })
      // Its two states, the stay and Done, wait behind the press: none drawn, the start not at rest till both land.
      const counts = (p: Drag.Preview<Diagram.Choice>) => [p.settled, p.drawn, p.states]
      expect(counts(yield* session.latest)).toEqual([false, 0, 2])
      yield* session.awaitSettled
      expect(counts(yield* session.latest)).toEqual([true, 2, 2])
      // The done column lies to the right; nothing lies to the left.
      expect(session.towards(at, { x: -1, y: 0 })).toEqual(Option.none())
      const right = session.towards(at, { x: 1, y: 0 })
      expect(Option.exists(right, (p) => p.x > at.x)).toBe(true)
      if (Option.isNone(right)) return
      yield* session.move(Drag.sample(right.value, 1, 16))
      yield* session.awaitSettled
      expect(Option.map((yield* session.latest).choice, (c) => c.key)).toEqual(Option.some("into:column:columns/done"))
      expect(Option.map(yield* session.drop, (c) => c.key)).toEqual(Option.some("into:column:columns/done"))
    })))
})
