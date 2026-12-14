/**
 * The board's kept features (PLAN step notes, s1 RESULTS section 6, by today's numbers), each driven through
 * `TestSession` as a hand drives a view, with time on the TestClock. Each test names today's test it follows.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import * as Drag from "effect-diagram/DragV1"
import * as Motion from "effect-diagram/Motion"
import type * as Patch from "effect-diagram/Patch"
import * as Preferences from "effect-diagram/Preferences"
import type * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import type * as Text from "effect-diagram/Text"
import * as Transition from "effect-diagram/Transition"
import { Flowchart } from "effect-diagram/types/flowchart"
import type { Model_ as FlowModel } from "effect-diagram/types/flowchart"
import { Kanban } from "effect-diagram/types/kanban"
import type { Model_ as KanbanModel } from "effect-diagram/types/kanban"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Formatter from "effect/Formatter"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Scope from "effect/Scope"
import * as String from "effect/String"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as TestClock from "effect/testing/TestClock"
import { setFlagsFromString } from "node:v8"
import { runInNewContext } from "node:vm"
import { branching, free } from "./drag-models.ts"

const { TestSession } = Testing
const board = Kanban.guide.example as KanbanModel
const scoped = <A, E>(f: Effect.Effect<A, E, Scope.Scope | Text.TextMetrics>) =>
  f.pipe(Effect.scoped, Effect.provide(Testing.fixedText()))

const box = (scene: Scene.Scene, id: string) => {
  const m = Option.getOrUndefined(Array.findFirst(scene.marks, (x) => x.id === id))
  if (m === undefined || m._tag !== "Rect") throw new Error(`${id} is no box`)
  return { x: m.x, y: m.y, width: m.width, height: m.height }
}
const middle = (b: { x: number; y: number; width: number; height: number }) => ({
  x: b.x + b.width / 2,
  y: b.y + b.height / 2
})
/** Where the card `docs` drops into the column Done: that column's lane, at the card's height. */
const doneAt = (s: Testing.TestSession.TestSession<KanbanModel>) =>
  Effect.gen(function*() {
    const st = yield* s.state
    return { x: middle(box(st.scene, "columns/done/lane")).x, y: (yield* s.at("cards/docs")).y }
  })
const tags = (events: ReadonlyArray<Board.Event>) => Array.map(events, (e) => e._tag)
const columnOf = (m: KanbanModel, id: string) =>
  Option.getOrUndefined(Array.findFirst(m.cards, (c) => c.id === id))?.column
const dragOf = <M>(s: Board.State<M>) => (s.interaction._tag === "Dragging" ? s.interaction : undefined)
const hoverOf = <M>(s: Board.State<M>) => (s.interaction._tag === "Hover" ? s.interaction.part : undefined)

describe("a board, driven by TestSession", () => {
  // Feature 1 (today's BoardUpdate:110): with nothing allowed no mark is a control.
  it.effect("holds no control when the page's drags allow nothing: a press, a drag and the keys change nothing", () =>
    scoped(Effect.gen(function*() {
      const still = yield* TestSession.make(Kanban)(board, { drag: (g) => g.stay, animate: false })
      const card = yield* still.at("cards/docs")
      yield* still.press(card)
      yield* still.key("ArrowDown")
      yield* still.drag(card, yield* doneAt(still))
      const s = yield* still.state
      // The pointer only hovers.
      const told = Array.filter(tags(yield* still.events), (t) => t !== "Hovered")
      expect([s.selection, dragOf(s), s.version, told]).toEqual([[], undefined, 0, []])
      // The same board with the type's drags: the press selects the card.
      const live = yield* TestSession.make(Kanban)(board, { animate: false })
      yield* live.press(card)
      expect((yield* live.state).selection).toEqual(["cards/docs"])
    })))

  // Feature 5 (today's BoardDrag:74 and :84): asked once at a release; nothing asked when the drop is the start.
  it.effect("asks the page once to keep a drop, lands it for undo, and asks nothing when the drop is the start", () =>
    scoped(Effect.gen(function*() {
      const asked: Array<{ readonly patch: Patch.Patch; readonly by: string }> = []
      const s = yield* TestSession.make(Kanban)(board, {
        animate: false,
        accept: (change) => Effect.sync(() => asked.push(change)).pipe(Effect.as(Board.accepted))
      })
      const card = yield* s.at("cards/docs")
      yield* s.drag(card, { x: card.x, y: card.y + 30 }, { release: false })
      yield* s.release(card)
      expect([asked.length, tags(yield* s.events)]).toEqual([0, []])
      yield* s.drag(card, yield* doneAt(s), { release: false })
      const choice = dragOf(yield* s.state)?.frame.choice
      expect(choice?.label).toBe("Move Write the docs into Done")
      yield* s.release(yield* doneAt(s))
      expect(asked).toEqual([{ target: "model", patch: choice?.patch, by: "user", next: (yield* s.state).model }])
      const after = yield* s.state
      expect([columnOf(after.model, "docs"), after.version, after.canUndo]).toEqual(["done", 1, true])
      expect(Array.filter(yield* s.events, (e) => e._tag === "Edited")).toEqual([
        { _tag: "Edited", version: 1, hlc: expect.anything(), patch: choice?.patch, by: "user" }
      ])
      yield* s.board.undo
      expect(columnOf((yield* s.state).model, "docs")).toBe("todo")
    })))

  // Feature 7 (today's DragClosest:192): a drag never shows a failing state; the page's veto refuses at the drop.
  it.effect("never shows a state the check refuses, and a refused drop puts the part back", () =>
    scoped(Effect.gen(function*() {
      const bad: Drag.Choice = {
        key: "nowhere",
        label: "Move Write the docs into a column that is not there",
        gesture: "into",
        patch: [{ op: "replace", path: "/cards/docs/column", value: "nowhere" }],
        layout: []
      }
      const s = yield* TestSession.make(Kanban)(board, {
        animate: false,
        drag: (g) => Drag.closest([g.all, Drag.fixed<KanbanModel>(bad)]),
        accept: () => Effect.succeed(Board.rejected("no column is named nowhere"))
      })
      const card = yield* s.at("cards/docs")
      const st0 = yield* s.state
      // Over the whole board, row by row: no frame shows the state the check refuses.
      const shown = new Set<string | undefined>()
      yield* s.move(card)
      yield* s.board.input({ _tag: "Down", at: card, pointer: 1 })
      for (let y = 0; y <= st0.scene.height; y += 12) {
        for (let x = 0; x <= st0.scene.width; x += 12) {
          yield* s.move({ x, y })
          shown.add(dragOf(yield* s.state)?.frame.choice?.key)
        }
      }
      expect([...shown]).not.toContain("nowhere")
      expect([...shown]).toContain("into:column:columns/done")
      yield* s.move(yield* doneAt(s))
      yield* s.release(yield* doneAt(s))
      const after = yield* s.state
      const told = Array.filter(tags(yield* s.events), (t) => t !== "Hovered")
      expect([after.version, columnOf(after.model, "docs"), told]).toEqual([0, "todo", ["Refused"]])
      expect((yield* s.frames).at(-1)).toEqual(st0.scene)
    })))

  // Feature 8 (today's BoardDrag:135): the drag as data a page can write down and read back, dropping the same.
  it.effect("keeps a drag in progress as plain data that survives JSON, and a board drops the same from it", () =>
    scoped(Effect.gen(function*() {
      const s = yield* TestSession.make(Kanban)(board, { animate: false })
      yield* s.drag(yield* s.at("cards/docs"), yield* doneAt(s), { release: false })
      const drag = dragOf(yield* s.state)
      // The drag written as JSON text and read back.
      const json = Schema.fromJsonString(Schema.Unknown)
      const read: unknown = yield* Schema.decodeEffect(json)(yield* Schema.encodeEffect(json)(drag))
      expect(read).toEqual(drag)
      const again = yield* TestSession.make(Kanban)(board, { animate: false })
      yield* again.board.edit(drag?.frame.choice?.patch ?? [])
      yield* s.release(yield* doneAt(s))
      expect((yield* again.state).model).toEqual((yield* s.state).model)
    })))

  // Feature 9 (today's BoardKept:43): what the board draws equals a fresh drawing, in any order.
  it.effect("draws each room and each set of measured sizes as a fresh board does, in any order", () =>
    scoped(Effect.gen(function*() {
      const model = branching(9) as FlowModel
      const sizes = { "nodes/n3": { width: 260, height: 90 } }
      const rooms: ReadonlyArray<readonly [number, typeof sizes | undefined]> = [
        [1400, undefined],
        [900, undefined],
        [360, undefined],
        [1400, sizes]
      ]
      const fresh = new Map<string, Scene.Scene>()
      for (const [width, measured] of rooms) {
        const f = yield* TestSession.make(Flowchart)(model, { animate: false, width })
        if (measured !== undefined) yield* f.resize(width, measured)
        fresh.set(`${width} ${measured !== undefined}`, (yield* f.state).scene)
      }
      const s = yield* TestSession.make(Flowchart)(model, { animate: false })
      for (const i of [3, 0, 2, 1, 0, 3, 2]) {
        const [width, measured] = rooms[i] ?? [1400, undefined]
        yield* s.resize(width, measured ?? {})
        expect((yield* s.state).scene, `${width} ${measured !== undefined}`).toEqual(
          fresh.get(`${width} ${measured !== undefined}`)
        )
      }
      expect(fresh.get("1400 true")).not.toEqual(fresh.get("1400 false"))
    })))

  // Feature 11 (today's DragMemory:34): what a drag reached and the board moved on from is let go.
  it.effect("lets go of each model a drop moved on from", () =>
    scoped(Effect.gen(function*() {
      const s = yield* TestSession.make(Kanban)(board).pipe(Effect.provide(Preferences.layerStatic(true)))
      const dropped: Array<WeakRef<object>> = []
      for (let i = 0; i < 6; i++) {
        const st = yield* s.state
        const to = i % 2 === 0 ? yield* doneAt(s) : {
          x: middle(box(st.scene, "columns/todo/lane")).x,
          y: (yield* s.at("cards/docs")).y
        }
        yield* s.drag(yield* s.at("cards/docs"), to)
        const now = (yield* s.state).model
        expect(now).not.toBe(st.model)
        dropped.push(new WeakRef(now))
      }
      const still = yield* TestClock.withLive(held(dropped.slice(0, 4)))
      expect(still).toEqual([false, false, false, false])
      expect(dropped.at(-1)?.deref()).toBe((yield* s.state).model)
    })))

  // Features 12 and 13 (today's BoardUpdate:335 and :320): a change plays for 200 ms, stepped by the clock only.
  it.effect("plays a change from the scene on screen for 200 ms, a frame each 16 ms of the clock, ending on the new", () =>
    scoped(Effect.gen(function*() {
      const s = yield* TestSession.make(Kanban)(board)
      const from = (yield* s.state).scene
      yield* s.board.edit([{ op: "replace", path: "/cards/docs/column", value: "done" }])
      const to = (yield* s.state).scene
      const plan = Transition.between(from, to, { duration: 200 })
      // Nothing moves until the clock does.
      yield* s.settle
      expect(yield* s.frames).toEqual([plan.at(0)])
      yield* s.frame(100)
      expect((yield* s.frames).length).toBe(7)
      expect((yield* s.frames).at(-1)).toEqual(plan.at(96))
      yield* s.frame(100)
      expect((yield* s.frames).at(-1)).not.toEqual(to)
      yield* s.frame(16)
      expect([(yield* s.frames).length, (yield* s.frames).at(-1)]).toEqual([14, to])
      yield* s.frame(500)
      expect((yield* s.frames).length).toBe(14)
    })))

  // Feature 51 (today's BoardUpdate:353): a reader who asks for less motion sees no part travel, the change's
  // reduced form (`Motion.reduced`: a cut, or a cross-fade where the card was and where it lands).
  it.effect("shows a reader who asks for less motion the change's reduced form, nothing travelling", () =>
    scoped(Effect.gen(function*() {
      const s = yield* TestSession.make(Kanban)(board).pipe(Effect.provide(Preferences.layerStatic(true)))
      const from = (yield* s.state).scene
      yield* s.board.edit([{ op: "replace", path: "/cards/docs/column", value: "done" }])
      const to = (yield* s.state).scene
      const plan = Motion.reduced(Transition.between(from, to, { duration: 200 }))
      yield* s.frame(208)
      expect(yield* s.frames).toEqual([...globalThis.Array.from({ length: 13 }, (_, i) => plan.at(i * 16)), to])
      // The card is only ever where it was (fading out) or where it lands (fading in).
      const at = new Set(Array.map([from, to], (scene) => Formatter.format(box(scene, "cards/docs/box"))))
      const seen = Array.flatMap(
        yield* s.frames,
        (f) =>
          Array.flatMap(
            f.marks,
            (m) =>
              (m.id === "cards/docs/box" || m.id === "cards/docs/box~from") && m._tag === "Rect"
                ? [Formatter.format({ x: m.x, y: m.y, width: m.width, height: m.height })]
                : []
          )
      )
      expect(seen.length).toBeGreaterThan(13)
      expect(Array.filter(seen, (b) => !at.has(b))).toEqual([])
    })))

  // Features 16, 41 and 42 (today's BoardDrag:111, :124 and :148): the drag's motion.
  it.effect("plays a change of branch frame by frame with the part held at the pointer, the drop to its place, and a cancel home", () =>
    scoped(Effect.gen(function*() {
      const s = yield* TestSession.make(Kanban)(board)
      const start = (yield* s.state).scene
      const card = yield* s.at("cards/docs")
      yield* s.drag(card, yield* doneAt(s), { release: false })
      // The branch changed on the way: the board plays from the scene on screen to the new state's, for 120 ms.
      const target = dragOf(yield* s.state)?.frame.scene
      const before = (yield* s.frames).length
      yield* s.frame(48)
      const mid = (yield* s.frames).slice(before)
      expect(mid.length).toBe(3)
      for (const f of mid) {
        expect(f).not.toEqual(target)
        expect(Array.filter(f.marks, (m) => m.part === "cards/docs")).toEqual(
          target === undefined ? undefined : Array.filter(target.marks, (m) => m.part === "cards/docs")
        )
      }
      yield* s.frame(100)
      expect((yield* s.frames).at(-1)).toEqual(target)
      // The drop travels from where it was let go to its place over 200 ms.
      yield* s.release(yield* doneAt(s))
      const landed = (yield* s.state).scene
      yield* s.frame(100)
      expect((yield* s.frames).at(-1)).not.toEqual(landed)
      yield* s.frame(116)
      expect((yield* s.frames).at(-1)).toEqual(landed)
      // A cancel puts the part back, travelling home, and lands nothing.
      const home = landed
      yield* s.drag(yield* s.at("cards/docs"), { x: 20, y: 20 }, { release: false })
      yield* s.frame(200)
      yield* s.cancel
      yield* s.frame(100)
      expect((yield* s.frames).at(-1)).not.toEqual(home)
      yield* s.frame(116)
      expect((yield* s.frames).at(-1)).toEqual(home)
      expect([(yield* s.state).version, Array.filter(tags(yield* s.events), (t) => t === "Edited").length]).toEqual([
        1,
        1
      ])
      expect(start).not.toEqual(home)
    })))

  // Feature 17 (today's BoardUpdate:178): the part under a mouse, told once per change.
  it.effect("follows the part under a mouse that holds nothing, and tells the page once per change", () =>
    scoped(Effect.gen(function*() {
      const s = yield* TestSession.make(Kanban)(board, { animate: false })
      const card = yield* s.at("cards/docs")
      yield* s.move(card)
      yield* s.move({ x: card.x + 1, y: card.y })
      expect(hoverOf(yield* s.state)).toBe("cards/docs")
      yield* s.move({ x: -50, y: -50 })
      yield* s.move({ x: -60, y: -50 })
      expect(hoverOf(yield* s.state)).toBe(undefined)
      expect(yield* s.events).toEqual([
        { _tag: "Hovered", part: Option.some("cards/docs") },
        { _tag: "Hovered", part: Option.none() }
      ])
    })))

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

  // The declaration's `base` (Board.ts `edit`): a patch made against an older version lands past the edits since.
  it.effect("lands an edit made against an older version past the edits since, and refuses one they removed", () =>
    scoped(Effect.gen(function*() {
      const model = {
        title: "Three",
        nodes: Array.map(["a", "b", "c"], (id) => ({ id, label: String.toUpperCase(id) })),
        edges: [{ from: "a", to: "b" }, { from: "b", to: "c" }]
      } as FlowModel
      const s = yield* TestSession.make(Flowchart)(model, { animate: false })
      // Three writers read version 0: one adds a node in front, one renames the third by position, one by id.
      expect(yield* s.board.edit([{ op: "add", path: "/nodes/0", value: { id: "z", label: "Z" } }], { base: 0 })).toBe(
        1
      )
      expect(yield* s.board.edit([{ op: "replace", path: "/nodes/2/label", value: "C2" }], { base: 0 })).toBe(2)
      expect(yield* s.board.edit([{ op: "replace", path: "/nodes/a/label", value: "A2" }], { base: 0 })).toBe(3)
      expect(Array.map((yield* s.state).model.nodes, (n) => `${n.id} ${n.label}`)).toEqual([
        "z Z",
        "a A2",
        "b B",
        "c C2"
      ])
      const edited = Array.flatMap(yield* s.events, (e) => (e._tag === "Edited" ? [e.patch[0]?.path] : []))
      expect(edited).toEqual(["/nodes/0", "/nodes/3/label", "/nodes/a/label"])
      // A line removed since version 3 cannot be relabelled by its old position; a version not reached is refused.
      expect(yield* s.board.edit([{ op: "remove", path: "/edges/1" }], { base: 3 })).toBe(4)
      yield* Effect.flip(s.board.edit([{ op: "replace", path: "/edges/1/label", value: "x" }], { base: 3 }))
      yield* Effect.flip(s.board.edit([{ op: "replace", path: "/title", value: "x" }], { base: 9 }))
      const refused = Array.flatMap(
        yield* s.events,
        (e) => (e._tag === "Refused" ? Array.map(e.problems, (p) => p.at) : [])
      )
      expect(refused).toEqual(["/edges/1/label", ""])
      expect((yield* s.state).version).toBe(4)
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
      const drag: Drag.Override<FlowModel> = (g, _, part) => {
        asked.push(`${part.collection}/${part.id}`)
        return g.all
      }
      const s = yield* TestSession.make(Flowchart)(chain, { animate: false, drag })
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

  // Feature 47 (today's Drag:144): with a part held, an arrow goes to the next target its way, or nudges 8 px (40).
  it.effect("picks up with Space, goes to the next target in an arrow's direction, and drops with Enter", () =>
    scoped(Effect.gen(function*() {
      const s = yield* TestSession.make(Kanban)(board, { animate: false })
      yield* s.board.select(["cards/docs"])
      yield* s.key("Space")
      yield* s.key("ArrowRight")
      expect(dragOf(yield* s.state)?.frame.choice?.key).toBe("into:column:columns/done")
      yield* s.key("Enter")
      expect(columnOf((yield* s.state).model, "docs")).toBe("done")
      // A part that moves freely is nudged: 8 px, and 40 with Shift.
      const f = yield* TestSession.make(Flowchart)(free(4) as FlowModel, { animate: false })
      yield* f.board.select(["nodes/n1"])
      yield* f.key("Space")
      const at = dragOf(yield* f.state)?.frame.pointer
      yield* f.key("ArrowRight")
      yield* f.key("ArrowDown", true)
      const to = dragOf(yield* f.state)?.frame.pointer
      expect(to === undefined || at === undefined ? undefined : { x: to.x - at.x, y: to.y - at.y }).toEqual({
        x: 8,
        y: 40
      })
      yield* f.key("Escape")
      expect([dragOf(yield* f.state), (yield* f.state).version]).toEqual([undefined, 0])
    })))

  // Feature 67 (today's BoardUpdate:450): each card at least as big as the page measured it.
  it.effect("draws each card at least as big as the page measured it", () =>
    scoped(Effect.gen(function*() {
      const s = yield* TestSession.make(Flowchart)(branching(5) as FlowModel, { animate: false })
      const before = box((yield* s.state).scene, "nodes/n2")
      yield* s.resize(900, { "nodes/n2": { height: before.height + 40, width: 10 } })
      const after = box((yield* s.state).scene, "nodes/n2")
      expect(after.height).toBeGreaterThanOrEqual(before.height + 40)
      expect(after.width).toBe(before.width)
    })))

  it.effect("prunes deleted selection & hover, passes next.look to accept, keeps undo on veto, guards re-entrancy & base", () =>
    scoped(Effect.gen(function*() {
      const seenChanges: Array<Board.Change<KanbanModel>> = []
      let allow = true
      let handle: Board.Board<KanbanModel> | undefined
      let reenter: Exit.Exit<number, unknown> | undefined
      const s = yield* TestSession.make(Kanban)(board, {
        animate: false,
        accept: (change) =>
          Effect.gen(function*() {
            seenChanges.push(change)
            if (handle !== undefined && reenter === undefined && change.target === "model") {
              reenter = yield* Effect.exit(handle.edit([{ op: "replace", path: "/title", value: "nested" }]))
            }
            return Board.acceptWhen(allow, "the test says no")
          })
      })
      handle = s.board
      const card = yield* s.at("cards/docs")
      yield* s.press(card)
      yield* s.move(card)
      expect((yield* s.state).selection).toEqual(["cards/docs"])
      expect(hoverOf(yield* s.state)).toBe("cards/docs")
      // Deleting the selected/hovered part clears both selection and hover (no 20%-opacity ghost board).
      yield* s.board.edit([{ op: "remove", path: "/cards/docs" }])
      expect((yield* s.state).selection).toEqual([])
      expect((yield* s.state).interaction).toEqual({ _tag: "Idle" })
      // Re-entrant edit inside accept failed cleanly instead of deadlocking.
      expect(reenter !== undefined && Exit.isFailure(reenter)).toBe(true)

      // Vetoed undo preserves the done stack and `canUndo`.
      allow = false
      yield* s.board.undo
      expect((yield* s.state).canUndo).toBe(true)
      allow = true

      // restyle() passes next.look (not stale model) to accept.
      yield* s.board.restyle([{ op: "replace", path: "/light/accent", value: "#1d4ed8" }])
      const lookChange = Option.getOrUndefined(Array.findFirst(seenChanges, (c) => c.target === "look"))
      expect(lookChange?.target === "look" ? lookChange.next.light.accent : undefined).toBe("#1d4ed8")

      // Invalid base versions (NaN, negative) are refused.
      yield* Effect.flip(s.board.edit([{ op: "replace", path: "/title", value: "x" }], { base: Number.NaN }))
      yield* Effect.flip(s.board.edit([{ op: "replace", path: "/title", value: "x" }], { base: -1 }))

      // Shift+Tab walks backward through movable parts.
      yield* s.key("Tab")
      const first = (yield* s.state).selection[0]
      yield* s.key("Tab")
      const second = (yield* s.state).selection[0]
      expect(second).not.toBe(first)
      yield* s.key("Tab", true)
      expect((yield* s.state).selection[0]).toBe(first)
    })))

  it.effect("repaints a defs edit in the look the model is drawn in, and redraws a palette edit", () =>
    scoped(Effect.gen(function*() {
      const own: KanbanModel = { ...board, look: { light: { text: "#7a1fa2" } } }
      const s = yield* TestSession.make(Kanban)(own, { animate: false })
      const text = (scene: Scene.Scene) => scene.palette["text"]?.light
      expect(text((yield* s.state).scene)).toBe("#7a1fa2")
      // Only paint: the scene is repainted, and keeps the model's own colours.
      const before = (yield* s.state).scene
      yield* s.board.restyle([{
        op: "add",
        path: "/defs/effects/glow",
        value: { _tag: "Glow", blur: 2, color: "danger" }
      }])
      const painted = (yield* s.state).scene
      expect(painted.marks).toBe(before.marks)
      expect(text(painted)).toBe("#7a1fa2")
      // A new canvas is drawn again: a type reads it as it draws.
      yield* s.board.restyle([{ op: "replace", path: "/light/canvas", value: "#000000" }])
      const redrawn = (yield* s.state).scene
      expect(redrawn.marks).not.toBe(painted.marks)
      expect(redrawn.palette["canvas"]?.light).toBe("#000000")
    })))

  it.effect("closing the board scope closes active drag child scopes cleanly", () =>
    Effect.gen(function*() {
      const childScope = yield* Scope.make()
      let drawsAfterClose = 0
      let closed = false
      const tracked: typeof Flowchart = Object.assign(Object.create(Object.getPrototypeOf(Flowchart)), Flowchart, {
        drawing: (m: FlowModel, cx: Parameters<typeof Flowchart.drawing>[1]) => {
          if (closed) drawsAfterClose++
          return Flowchart.drawing(m, cx)
        }
      })
      const s = yield* TestSession.make(tracked)(branching(12) as FlowModel, { animate: false })
        .pipe(Scope.provide(childScope))
      const at = yield* s.at("nodes/n2")
      yield* s.board.input({ _tag: "Down", at, pointer: 1 })
      yield* s.board.input({ _tag: "Move", at: { x: at.x + 20, y: at.y }, pointer: 1 })
      yield* Effect.yieldNow
      closed = true
      yield* Scope.close(childScope, Exit.void)
      for (let i = 0; i < 40; i++) yield* Effect.yieldNow
      expect(drawsAfterClose).toBe(0)
    }).pipe(Effect.provide(Testing.fixedText())))
})

describe("Board.makeRecorded", () => {
  it.effect("logs every event told and frame shown, and settles once every input is handled", () =>
    scoped(Effect.gen(function*() {
      const recorded = yield* Board.makeRecorded(Kanban)(board, { animate: false })
      yield* recorded.settle
      expect(yield* recorded.events).toEqual([])
      expect(yield* recorded.frames).toEqual([])
      yield* recorded.board.edit([{ op: "replace", path: "/cards/docs/name", value: "Write the guide" }])
      expect(tags(yield* recorded.events)).toEqual(["Edited", "Drawn"])
      const state = yield* SubscriptionRef.get(recorded.board.state)
      expect(yield* recorded.frames).toEqual([state.scene])
      // An input waits in the mailbox: its event is in the log once the board settles.
      yield* recorded.board.input({ _tag: "Move", at: middle(box(state.scene, "cards/docs/box")), pointer: 1 })
      yield* recorded.settle
      expect((yield* recorded.events).at(-1)).toEqual({ _tag: "Hovered", part: Option.some("cards/docs") })
    })))
})

/**
 * Which of these something still holds, as Node's collector finds once the flag is set: run after a turn of the
 * event loop, and again after a longer wait while any is still there, up to twenty times (today's DragMemory test).
 * The waits are the clock's: the test runs this on the live one (`TestClock.withLive`), for the collector needs them.
 */
const held = (refs: ReadonlyArray<WeakRef<object>>): Effect.Effect<ReadonlyArray<boolean>> =>
  Effect.gen(function*() {
    setFlagsFromString("--expose-gc")
    const collect: unknown = runInNewContext("gc")
    if (typeof collect !== "function") return yield* Effect.die(new Error("Node gave no collector"))
    let still = Array.map(refs, () => true)
    for (let pass = 0; pass < 20 && still.includes(true); pass++) {
      yield* Effect.sleep(pass)
      collect()
      still = Array.map(refs, (each) => each.deref() !== undefined)
    }
    return still
  })
