/**
 * A part carried and let go: what the page is asked, what lands, what the board says it is doing on the way, and what a page
 * makes of its own drags. The card Write the docs is held by its middle, (128, 104), and goes to the column Done, 204 px on.
 */
import * as Board from "@effect-diagram/board/Board"
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as DragTarget from "@effect-diagram/core/DragTarget"
import * as Patch from "@effect-diagram/doc/Patch"
import * as Drag from "@effect-diagram/drag/Drag"
import * as Camera from "@effect-diagram/scene/Camera"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { isDragging, isEdited, kanban, move, named, retitle, run, START } from "./changes.ts"
import { handOn } from "./hand.ts"
import { Kanban } from "./kanban.ts"
import { Talk } from "./talk.ts"

/** A drag as a page writes it down, and the card held and its drop as it reads them back. */
const encodeText = /*#__PURE__*/ Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))
const decodeWritten = /*#__PURE__*/ Schema.decodeEffect(Schema.fromJsonString(Schema.Struct({
  part: Schema.String,
  preview: Schema.Struct({ choice: Schema.Struct({ value: Schema.Struct({ patch: Patch.Patch }) }) })
})))

const DOCS = { x: 128, y: 104 }
const DONE = { x: 332, y: 104 }

const isHovered = /*#__PURE__*/ Data.taggedEnum<Board.Event>().$is("Hovered")
const isHover = /*#__PURE__*/ Data.taggedEnum<Board.Interaction>().$is("Hover")
const shownIn = <M>(s: Board.State<M>) =>
  isDragging(s.interaction) ? Option.getOrUndefined(s.interaction.preview.choice) : undefined
/** What the board is doing, in a word or two. */
const doing = <M>({ interaction: i }: Board.State<M>) =>
  isDragging(i) ? `Dragging ${i.part} ${i.preview.pointerSeq}` : isHover(i) ? `Hover ${i.part}` : i._tag

describe("a card let go in another column", () => {
  it.effect("asks the page once, with the very patch it showed, and lands as one change and one step", () =>
    run(Effect.gen(function*() {
      const asked: Array<Board.Change<Kanban>> = []
      const s = yield* kanban({
        replica: "r1",
        accept: (change) => Effect.as(Effect.sync(() => asked.push(change)), Board.accepted)
      })
      yield* s.carry(DOCS, DONE)
      const choice = shownIn(yield* s.state)
      expect([choice?.label, choice?.patch, asked]).toEqual(["Move Write the docs into Done", move("done"), []])
      yield* s.up(DONE)
      const after = yield* s.state
      expect(named(after.model)).toEqual({ ...START, column: "done" })
      expect(asked).toEqual([{ target: "model", patch: move("done"), by: "user", next: after.model }])
      expect([after.version, after.canUndo, after.interaction]).toEqual([1, true, { _tag: "Idle" }])
      expect(yield* s.events).toEqual([
        {
          _tag: "Edited",
          version: 1,
          hlc: { wallMs: 0, logical: 1, replicaId: "r1" },
          patch: move("done"),
          by: "user"
        },
        { _tag: "Drawn", version: 1, provisional: false }
      ])
      yield* s.board.undo
      const back = yield* s.state
      expect([back.model, back.canUndo, back.canRedo]).toEqual([Kanban.guide.example, false, true])
    })))

  it.effect("back where it was asks nothing and lands nothing", () =>
    run(Effect.gen(function*() {
      const asked: Array<unknown> = []
      const s = yield* kanban({
        accept: (change) => Effect.as(Effect.sync(() => asked.push(change)), Board.accepted)
      })
      yield* s.carry(DOCS, DONE)
      yield* s.move(DOCS)
      yield* s.up(DOCS)
      expect([asked, yield* s.events, (yield* s.state).version, (yield* s.frames).at(-1)]).toEqual([
        [],
        [],
        0,
        (yield* s.state).scene
      ])
    })))

  it.effect("refused, stays where it was, the page's no told", () =>
    run(Effect.gen(function*() {
      const s = yield* kanban({ accept: () => Effect.succeed(Board.rejected("not here")) })
      const { model, scene } = yield* s.state
      yield* s.carry(DOCS, DONE)
      yield* s.up(DONE)
      const after = yield* s.state
      expect([after.model === model, after.version, after.canUndo, doing(after)]).toEqual([true, 0, false, "Idle"])
      expect((yield* s.frames).at(-1)).toBe(scene)
      expect(Array.map(yield* s.events, (e) => [e._tag, "patch" in e ? e.patch : []])).toEqual([[
        "Refused",
        move("done")
      ]])
    })))

  it.effect("on the way the board hovers it, drags it with the newest place of the hand, and is idle again", () =>
    run(Effect.gen(function*() {
      const s = yield* kanban()
      const seen: Array<string> = []
      const look = Effect.map(s.state, (st) => void seen.push(doing(st)))
      yield* look
      yield* s.move(DOCS)
      yield* look
      yield* s.carry(DOCS, DONE, 5)
      yield* look
      yield* s.up(DONE)
      yield* look
      // One move to hover, one press, five moves: the seventh sample is the newest.
      expect(seen).toEqual(["Idle", "Hover cards/docs", "Dragging cards/docs 7", "Idle"])
    })))

  it.effect("lands the same seen at twice its size", () =>
    run(Effect.gen(function*() {
      const s = yield* kanban()
      const { scene } = yield* s.state
      yield* SubscriptionRef.set(s.board.camera, Camera.make({ x: scene.width / 2, y: scene.height / 2, zoom: 2 }))
      yield* Stream.runHead(Stream.filter(SubscriptionRef.changes(s.board.state), (st) => st.camera.zoom === 2))
      // The middle stays, and every other point is twice as far from it.
      const mid = { x: scene.width / 2, y: scene.height / 2 }
      expect(Board.toScreen(yield* s.state, DONE)).toEqual({ x: 2 * DONE.x - mid.x, y: 2 * DONE.y - mid.y })
      yield* s.carry(DOCS, DONE)
      yield* s.up(DONE)
      expect(Array.flatMap(yield* s.events, (e) => (isEdited(e) ? e.patch : []))).toEqual(move("done"))
    })))

  it.effect("written down as JSON while it is held, lands on another board what this one's drop lands", () =>
    run(Effect.gen(function*() {
      const s = yield* kanban()
      yield* s.carry(DOCS, DONE)
      const text = yield* encodeText((yield* s.state).interaction)
      const { part, preview } = yield* decodeWritten(text)
      expect(part).toBe("cards/docs")
      const other = yield* kanban()
      yield* other.board.edit(preview.choice.value.patch)
      yield* s.up(DONE)
      expect((yield* other.state).model).toEqual((yield* s.state).model)
    })))
})

describe("the parts a hand can take", () => {
  it.effect("are walked by Tab, and back by Shift+Tab, which stops at the first", () =>
    run(Effect.gen(function*() {
      const s = yield* handOn(Talk, Talk.guide.example)
      const walked: Array<string> = []
      for (const shift of [false, false, false, true, true, true]) {
        yield* s.key("Tab", shift)
        walked.push(Array.join((yield* s.state).selection, " "))
      }
      // The people stand first in the drawing, from the left.
      expect(walked).toEqual(Array.map(["a", "b", "c", "b", "a", "a"], (id) => `participants/${id}`))
    })))
})

describe("a page's own drags", () => {
  it.effect("that allow nothing leave a card that can't be taken: a press selects nothing, a carry moves nothing", () =>
    run(Effect.gen(function*() {
      const s = yield* kanban({ target: DragTarget.make(Kanban, { drag: (g) => g.stay }) })
      yield* s.press(DOCS)
      yield* s.key("ArrowDown")
      yield* s.carry(DOCS, DONE)
      expect(doing(yield* s.state)).not.toContain("Dragging")
      yield* s.up(DONE)
      const after = yield* s.state
      expect([after.selection, after.version]).toEqual([[], 0])
      expect(Array.filter(yield* s.events, (e) => !isHovered(e))).toEqual([])
    })))

  it.effect("change what a drop lands: more than the place it showed", () =>
    run(Effect.gen(function*() {
      const target = DragTarget.make(Kanban, {
        drag: (g) => Drag.onDrop(g.all, (choice) => ({ ...choice, patch: [...choice.patch, ...retitle("Moved")] }))
      })
      const s = yield* kanban({ target })
      yield* s.carry(DOCS, DONE)
      yield* s.up(DONE)
      expect(named((yield* s.state).model)).toEqual({ todo: "Todo", column: "done", title: "Moved" })
      yield* s.board.undo
      expect(named((yield* s.state).model)).toEqual(START)
    })))

  it.effect("never show a place the type's check refuses", () =>
    run(Effect.gen(function*() {
      const nowhere: Diagram.Choice = {
        key: "nowhere",
        label: "Into a column that is not there",
        gesture: "into",
        patch: [{ op: "replace", path: "/cards/docs/column", value: "nowhere" }],
        layout: []
      }
      const target = DragTarget.make(Kanban, {
        drag: (g) => Drag.closest([g.all, Drag.fixed<Kanban, Diagram.Choice>(nowhere)])
      })
      const s = yield* kanban({ target })
      const { scene } = yield* s.state
      const shown = new Set<string | undefined>()
      yield* s.down(DOCS)
      for (let y = 0; y <= scene.height; y += 24) {
        for (let x = 0; x <= scene.width; x += 24) {
          yield* s.move({ x, y })
          shown.add(shownIn(yield* s.state)?.key)
        }
      }
      expect(shown).toEqual(new Set([undefined, "into:column:columns/done"]))
    })))
})

describe("a board that closes", () => {
  it.effect("ends the drag in hand: nothing is drawn after", () =>
    run(Effect.gen(function*() {
      const scope = yield* Scope.make()
      const drawn = { times: 0 }
      const counted: typeof Kanban = Object.assign(Object.create(Object.getPrototypeOf(Kanban)), Kanban, {
        drawing: (m: Kanban, attempt: Parameters<typeof Kanban.drawing>[1]) => {
          drawn.times += 1
          return Kanban.drawing(m, attempt)
        }
      })
      const s = yield* handOn(counted, Kanban.guide.example).pipe(Scope.provide(scope))
      yield* s.down(DOCS)
      const at = Board.toScreen(yield* s.state, DONE)
      yield* s.board.input({ _tag: "Move", sample: Drag.sample(at, 9, 0), pointer: 1 })
      yield* Effect.yieldNow
      yield* Scope.close(scope, Exit.void)
      const then = drawn.times
      yield* Effect.repeat(Effect.yieldNow, { times: 40 })
      expect([then > 0, drawn.times]).toEqual([true, then])
    })))
})

describe("a board that keeps a record", () => {
  it.effect("has every event told and frame shown, oldest first, and is settled once every input is handled", () =>
    run(Effect.gen(function*() {
      const s = yield* kanban()
      yield* s.settle
      expect([yield* s.events, yield* s.frames]).toEqual([[], []])
      yield* s.board.edit(retitle("a"))
      const { scene } = yield* s.state
      expect([Array.map(yield* s.events, (e) => e._tag), yield* s.frames]).toEqual([["Edited", "Drawn"], [scene]])
      yield* s.board.input({ _tag: "Move", sample: Drag.sample(DOCS, 1, 0), pointer: 1 })
      yield* s.settle
      expect((yield* s.events).at(-1)).toEqual({ _tag: "Hovered", part: Option.some("cards/docs") })
    })))
})
