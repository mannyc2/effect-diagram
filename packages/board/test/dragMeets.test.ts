/**
 * Somebody else's change that lands under a drag in hand. Where it touches the part held, or what the drag shows, the drag
 * ends; where it touches what the drag's places were listed from, they are listed again; else the drag goes on, with the
 * places the change leaves alone. Each decision is worked out by hand from what the change writes, and read twice: as the
 * board's wide event `board/conflict` says it, and as what the release then lands.
 *
 * Three columns, 204 px apart: Todo holds a, b and e, Doing c, Done d (`two-boards.ts`). The card b is held.
 */
import * as Board from "@effect-diagram/board/Board"
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as DragTarget from "@effect-diagram/core/DragTarget"
import * as Observe from "@effect-diagram/doc/Observe"
import type * as Patch from "@effect-diagram/doc/Patch"
import type * as Problem from "@effect-diagram/doc/Problem"
import * as Drag from "@effect-diagram/drag/Drag"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Data from "effect/Data"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import {
  accent,
  edits,
  gate,
  holding,
  isDragging,
  isRefused,
  kanban,
  named,
  rename,
  retitle,
  run,
  within
} from "./changes.ts"
import { isText } from "./fixtures.ts"
import { handOn } from "./hand.ts"
import { Kanban } from "./kanban.ts"
import { Talk } from "./talk.ts"
import { initial } from "./two-boards.ts"

const { $is: interactionIs } = /*#__PURE__*/ Data.taggedEnum<Board.Interaction>()
const isIdle = /*#__PURE__*/ interactionIs("Idle")
const isHover = /*#__PURE__*/ interactionIs("Hover")
const isWide = /*#__PURE__*/ Data.taggedEnum<Observe.Event>().$is("WideEvent")

/** `diagram`'s board with a hand on it, and what it said of each change met: its decision, why, and how many places it kept. */
const heard = <M, E>(diagram: Diagram.Diagram<M, E>, model: M, options?: Board.Options<M>) =>
  Effect.gen(function*() {
    const recorder = yield* Observe.make({ mask: Observe.WIDE, capacity: 1000 })
    const hand = yield* handOn(diagram, model, options).pipe(Observe.withSink(recorder))
    const said = Effect.sync(() =>
      Array.flatMap(recorder.snapshot(), ({ event }) =>
        isWide(event) && event.unit === "board/conflict" ? [event.fields] : [])
    )
    return { ...hand, said }
  })

const choiceOf = <M>(s: Board.State<M>) =>
  isDragging(s.interaction) ? Option.getOrUndefined(s.interaction.preview.choice) : undefined

/** A place of the card b's drag, and how far from its middle the hand goes to it. */
const HOME = { x: 6, y: 0 }
const DONE = { x: 408, y: 0 }

const column = (card: string, value: string): Patch.Patch => [{ op: "replace", path: `/cards/${card}/column`, value }]
const called = (card: string, value: string): Patch.Patch => [{ op: "replace", path: `/cards/${card}/name`, value }]
const F = { id: "f", name: "Fix the rest", column: "doing" }

interface Case {
  readonly says: string
  /** Where the hand has gone as the change lands. */
  readonly at: Scene.Point
  readonly patch: Patch.Patch
  readonly decision: "deleted" | "conflict" | "Regenerate" | "Rebase"
}
const cases: ReadonlyArray<Case> = [
  { says: "the card held is taken away", at: HOME, patch: [{ op: "remove", path: "/cards/b" }], decision: "deleted" },
  { says: "the card held is renamed, its move shown", at: DONE, patch: called("b", "Bee"), decision: "conflict" },
  { says: "the card held is moved the same way", at: DONE, patch: column("b", "done"), decision: "conflict" },
  { says: "the card held is renamed, nothing shown", at: HOME, patch: called("b", "Bee"), decision: "Regenerate" },
  {
    says: "a card is added, a move to another column shown",
    at: DONE,
    patch: [{ op: "add", path: "/cards/-", value: F }],
    decision: "Regenerate"
  },
  {
    says: "a card is taken away, nothing shown",
    at: HOME,
    patch: [{ op: "remove", path: "/cards/c" }],
    decision: "Regenerate"
  },
  {
    says: "the cards are written over in another order, nothing shown",
    at: HOME,
    patch: [{ op: "replace", path: "/cards", value: Array.reverse(initial.cards) }],
    decision: "Regenerate"
  },
  {
    says: "the cards are written over in another order, a move shown",
    at: DONE,
    patch: [{ op: "replace", path: "/cards", value: Array.reverse(initial.cards) }],
    decision: "conflict"
  },
  {
    says: "a column is added",
    at: DONE,
    patch: [{ op: "add", path: "/columns/-", value: { id: "later", name: "Later" } }],
    decision: "Regenerate"
  },
  { says: "a column is renamed", at: DONE, patch: rename("Backlog"), decision: "Rebase" },
  { says: "another card is renamed", at: DONE, patch: called("c", "Sea"), decision: "Rebase" },
  { says: "another card is moved, nothing shown", at: HOME, patch: column("c", "done"), decision: "Rebase" }
]

describe("a change that lands as the card b is held", () => {
  for (const { at, decision, patch, says } of cases) {
    const ends = decision === "deleted" || decision === "conflict"
    it.effect(`${ends ? "ends the drag" : "leaves the drag in hand"} where ${says}`, () =>
      run(Effect.gen(function*() {
        const s = yield* heard(Kanban, initial, { width: 900 })
        const from = yield* s.at("cards/b")
        const to = { x: from.x + at.x, y: from.y + at.y }
        yield* s.carry(from, to)
        const choice = choiceOf(yield* s.state)
        expect(choice?.gesture).toBe(at === HOME ? undefined : "into")
        expect(yield* s.board.edit(patch, { by: "agent:ada" })).toBe(1)
        yield* s.settle
        const [met, ...more] = yield* s.said
        expect(more).toEqual([])
        // A card gone from the drawing ends its drag with nothing to decide.
        if (decision === "deleted") expect(met).toBeUndefined()
        else {
          expect(met).toMatchObject({ part: "cards/b", edits: 1, deleted: false })
          expect(met).toMatchObject(ends ? { decision: "Abort", reason: decision } : { decision })
        }
        // A change that touches no place at all leaves every one.
        if (decision === "Rebase") expect(met?.["kept"]).toBe(met?.["choices"])
        const held = yield* s.state
        expect(held.interaction._tag).toBe(ends ? "Idle" : "Dragging")
        yield* s.up(to)
        const lands = !ends && at !== HOME
        expect(edits(yield* s.events)).toEqual(lands ? ["1 agent:ada", "2 user"] : ["1 agent:ada"])
        const { model } = yield* s.state
        const b = Option.getOrUndefined(Array.findFirst(model.cards, (c) => c.id === "b"))
        if (lands) expect(b?.column).toBe("done")
        else expect(model).toEqual(held.model)
      })))
  }

  it.effect("the card held is taken away: the mouse, let go, hovers the next card it comes to", () =>
    run(Effect.gen(function*() {
      const s = yield* heard(Kanban, initial, { width: 900 })
      const from = yield* s.at("cards/b")
      const to = { x: from.x + DONE.x, y: from.y }
      yield* s.carry(from, to)
      yield* s.board.edit([{ op: "remove", path: "/cards/b" }])
      yield* s.settle
      yield* s.up(to)
      yield* s.move(yield* s.at("cards/c"))
      const { interaction } = yield* s.state
      expect(isHover(interaction) ? interaction.part : interaction._tag).toBe("cards/c")
    })))

  it.effect("the places listed again are of the new document: the card goes into the column just added", () =>
    run(Effect.gen(function*() {
      const s = yield* heard(Kanban, initial, { width: 900 })
      const from = yield* s.at("cards/b")
      yield* s.carry(from, { x: from.x + DONE.x, y: from.y })
      yield* s.board.edit([{ op: "add", path: "/columns/-", value: { id: "later", name: "Later" } }])
      yield* s.settle
      const later = { x: from.x + 612, y: from.y }
      yield* s.move(later)
      expect(choiceOf(yield* s.state)?.label).toBe("Move Review the spec into Later")
      yield* s.up(later)
      expect((yield* s.state).model.cards[1]?.column).toBe("later")
    })))
})

describe("a drag of a page's own places", () => {
  const place = (key: string, patch: Patch.Patch): Diagram.Choice => ({
    key,
    label: key,
    gesture: "custom",
    patch,
    layout: []
  })
  /** b into Done; or into Doing, Todo renamed with it. */
  const target = DragTarget.make(Kanban, {
    drag: () =>
      Drag.closest([
        Drag.fixed(place("stay", [])),
        Drag.fixed(place("done", column("b", "done"))),
        Drag.fixed(place("doing", [...column("b", "doing"), ...rename("Emptied")]))
      ])
  })

  it.effect("goes on without the place the change touches", () =>
    run(Effect.gen(function*() {
      const s = yield* heard(Kanban, initial, { target })
      const from = yield* s.at("cards/b")
      const doing = { x: from.x + 204, y: from.y }
      yield* s.carry(from, doing)
      expect(choiceOf(yield* s.state)?.key).toBe("doing")
      yield* s.move({ x: from.x + DONE.x, y: from.y })
      expect(choiceOf(yield* s.state)?.key).toBe("done")
      yield* s.board.edit(rename("Backlog"))
      yield* s.settle
      expect(yield* s.said).toMatchObject([{ decision: "Rebase", choices: 3, kept: 2, shownWrites: 1, shownReads: 1 }])
      yield* s.move(doing)
      expect((yield* s.state).interaction._tag).toBe("Dragging")
      expect(choiceOf(yield* s.state)?.key).not.toBe("doing")
    })))

  it.effect("ends where the change touches the second thing the place shown writes", () =>
    run(Effect.gen(function*() {
      const s = yield* heard(Kanban, initial, { target })
      const from = yield* s.at("cards/b")
      yield* s.carry(from, { x: from.x + 204, y: from.y })
      yield* s.board.edit(rename("Backlog"))
      yield* s.settle
      expect(yield* s.said).toMatchObject([{ decision: "Abort", reason: "conflict", shownWrites: 2 }])
      expect((yield* s.state).interaction._tag).toBe("Idle")
    })))
})

describe("parts known by their place, or by their ends", () => {
  it.effect("a card added among cards with no ids of their own rewrites them all: the drag that shows a move ends", () =>
    run(Effect.gen(function*() {
      // Parse the grammar has no id: it is the card in the second place, and who that is may change.
      const s = yield* heard(Kanban, Kanban.guide.example)
      const from = yield* s.at("cards/docs")
      yield* s.carry(from, { x: from.x + 204, y: from.y })
      yield* s.board.edit(called("1", "Parse it all"))
      yield* s.settle
      yield* s.board.edit([{ op: "add", path: "/cards/-", value: { name: "New", column: "done" } }])
      yield* s.settle
      expect(yield* s.said).toMatchObject([{ decision: "Rebase" }, {
        decision: "Abort",
        reason: "conflict",
        written: 1
      }])
    })))

  const LINE = { x: 100, y: 100 }
  it.effect("a line given another end is another line: held, it is gone", () =>
    run(Effect.gen(function*() {
      const s = yield* heard(Talk, Talk.guide.example)
      yield* s.carry(LINE, { x: LINE.x + 6, y: LINE.y }, 2)
      expect((yield* s.state).interaction._tag).toBe("Dragging")
      yield* s.board.edit([{ op: "replace", path: "/steps/a->b/from", value: "c" }])
      yield* s.settle
      expect((yield* s.state).interaction._tag).toBe("Idle")
      yield* s.up({ x: LINE.x + 6, y: LINE.y })
      expect((yield* s.state).version).toBe(1)
    })))

  const met: ReadonlyArray<readonly [string, Patch.Patch, string]> = [
    ["a line given another end lists a person's places again", [
      { op: "replace", path: "/steps/a->b/from", value: "c" }
    ], "Regenerate"],
    ["a line's words leave a person's places alone", [
      { op: "replace", path: "/steps/a->b/text", value: "uno" }
    ], "Rebase"],
    ["another person renamed leaves them alone", [
      { op: "replace", path: "/participants/b/label", value: "Bo" }
    ], "Rebase"],
    // A person is put somewhere among the others, so who they are is part of what that place reads.
    ["another person come ends the drag that shows a place among them", [
      { op: "add", path: "/participants/-", value: { id: "d", label: "D" } }
    ], "Abort"]
  ]
  for (const [says, patch, decision] of met) {
    it.effect(says, () =>
      run(Effect.gen(function*() {
        const s = yield* heard(Talk, Talk.guide.example)
        const from = yield* s.at("participants/a")
        yield* s.carry(from, { x: from.x + 230, y: from.y })
        expect(choiceOf(yield* s.state)?.label).toBe("Put A after C")
        yield* s.board.edit(patch)
        yield* s.settle
        expect(yield* s.said).toMatchObject([{ decision, part: "participants/a", deleted: false }])
        yield* s.up({ x: from.x + 230, y: from.y })
        expect(Array.map((yield* s.state).model.participants, (p) => p.id)).toEqual(
          decision === "Abort" ? ["a", "b", "c", "d"] : ["b", "c", "a"]
        )
      })))
  }
})

describe("a change a drag can't be taken past", () => {
  it.effect("a new look, or a change past those the board keeps, ends it", () =>
    run(Effect.gen(function*() {
      const ended = (
        options: Board.Options<Kanban>,
        change: (board: Board.Board<Kanban>) => Effect.Effect<number, Problem.DiagramError>
      ) =>
        Effect.gen(function*() {
          const s = yield* heard(Kanban, initial, options)
          const from = yield* s.at("cards/b")
          const to = { x: from.x + DONE.x, y: from.y }
          yield* s.carry(from, to)
          yield* change(s.board)
          yield* s.settle
          const { interaction } = yield* s.state
          yield* s.up(to)
          return [interaction._tag, (yield* s.state).version, (yield* s.said).length]
        })
      expect(yield* ended({}, (board) => board.restyle(accent("#aa0000")))).toEqual(["Idle", 1, 0])
      expect(yield* ended({ history: 0 }, (board) => board.edit(rename("Backlog")))).toEqual(["Idle", 1, 0])
      // The same change, kept, leaves it in hand.
      expect(yield* ended({}, (board) => board.edit(rename("Backlog")))).toEqual(["Dragging", 2, 1])
    })))
})

describe("a change as a drag begins", () => {
  /** A clock that holds the first read of its time in `held` once `armed`; every other read passes. */
  const gated = (base: Clock.Clock, hold: Effect.Effect<void>, armed: { on: boolean }): Clock.Clock => ({
    currentTimeMillisUnsafe: () => base.currentTimeMillisUnsafe(),
    currentTimeMillis: Effect.suspend(() => {
      if (!armed.on) return base.currentTimeMillis
      armed.on = false
      return Effect.andThen(hold, base.currentTimeMillis)
    }),
    currentTimeNanosUnsafe: () => base.currentTimeNanosUnsafe(),
    currentTimeNanos: base.currentTimeNanos,
    monotonicTimeNanosUnsafe: () => base.monotonicTimeNanosUnsafe(),
    monotonicTimeNanos: base.monotonicTimeNanos,
    sleep: (duration) => base.sleep(duration)
  })
  /** The words drawn for the column Todo. */
  const todoIn = (scene: Scene.Scene) =>
    Array.flatMap(Scene.ofPart(scene, "columns/todo"), (m) => (isText(m) ? m.lines : []))

  it.effect("landed while it starts, shows in it once it has", () =>
    run(Effect.gen(function*() {
      const held = yield* gate
      const armed = { on: false }
      // A drag reads the clock once as it starts: a change can land there.
      const base = yield* Clock.clockWith(Effect.succeed)
      const hold = Effect.andThen(Deferred.succeed(held.entered, undefined), Deferred.await(held.release))
      const s = yield* kanban().pipe(Effect.provideService(Clock.Clock, gated(base, hold, armed)))
      const from = yield* s.at("cards/docs")
      yield* s.down(from)
      armed.on = true
      const sample = Drag.sample(Board.toScreen(yield* s.state, { x: from.x + 24, y: from.y + 24 }), 9, 0)
      yield* s.board.input({ _tag: "Move", sample, pointer: 1 })
      expect(yield* within(Deferred.await(held.entered))).toBe(true)
      expect((yield* s.state).interaction._tag).toBe("Idle")
      yield* s.board.edit(rename("Backlog"))
      yield* Deferred.succeed(held.release, undefined)
      yield* s.settle
      yield* s.after(1000)
      const { interaction } = yield* s.state
      expect(isDragging(interaction) ? todoIn(interaction.preview.scene) : interaction._tag).toEqual(["Backlog"])
    })))

  it.effect("landed while the part is only pressed, is what the drag starts on: there is nothing to decide", () =>
    run(Effect.gen(function*() {
      const s = yield* heard(Kanban, Kanban.guide.example)
      const from = yield* s.at("cards/docs")
      yield* s.down(from)
      yield* s.board.edit(retitle("Write it all"))
      yield* s.settle
      const to = { x: from.x + 204, y: from.y }
      yield* s.move(to)
      expect([choiceOf(yield* s.state)?.label, yield* s.said]).toEqual(["Move Write it all into Done", []])
      yield* s.up(to)
      expect(named((yield* s.state).model)).toEqual({ todo: "Todo", column: "done", title: "Write it all" })
    })))
})

describe("a change as a drop waits in accept", () => {
  /** docs dropped on Done, the page's answer waiting in `held`. */
  const waiting = Effect.gen(function*() {
    const held = yield* gate
    const s = yield* kanban({ accept: holding({ "/cards/docs/column": held }) })
    const from = yield* s.at("cards/docs")
    const to = { x: from.x + 204, y: from.y }
    yield* s.carry(from, to)
    const states = yield* Effect.forkChild(
      Stream.runCollect(Stream.takeUntil(SubscriptionRef.changes(s.board.state), (st) => st.selection.length === 0)),
      { startImmediately: true }
    )
    const sample = Drag.sample(Board.toScreen(yield* s.state, to), 99, 0)
    yield* s.board.input({ _tag: "Up", sample, pointer: 1 })
    yield* Deferred.await(held.entered)
    return { ...s, held, states }
  })

  it.effect("the drag shows until its drop lands, and is over in the very state that has it", () =>
    run(Effect.gen(function*() {
      const s = yield* waiting
      expect((yield* s.state).interaction._tag).toBe("Dragging")
      yield* Deferred.succeed(s.held.release, undefined)
      yield* s.settle
      yield* s.board.select([])
      const seen = yield* Fiber.join(s.states)
      const landed = Array.filter(seen, (st) => st.version === 1)
      expect(landed.length).toBeGreaterThan(0)
      expect(Array.filter(landed, (st) => !isIdle(st.interaction))).toEqual([])
      expect(Array.filter(seen, (st) => st.version === 0 && !isDragging(st.interaction))).toEqual([])
    })))

  it.effect("another's change lands under it, the drag still shown; the drop, made before it, is refused", () =>
    run(Effect.gen(function*() {
      const s = yield* waiting
      expect(yield* s.board.edit(rename("Backlog"))).toBe(1)
      expect((yield* s.state).interaction._tag).toBe("Dragging")
      yield* Deferred.succeed(s.held.release, undefined)
      yield* s.settle
      const after = yield* s.state
      expect([after.interaction._tag, after.version, named(after.model).column]).toEqual(["Idle", 1, "todo"])
      const why = Array.flatMap(yield* s.events, (e) => (isRefused(e) ? Array.map(e.problems, (p) => p.message) : []))
      expect(why).toEqual(["made against version 0; version 1 landed while it was checked"])
    })))
})
