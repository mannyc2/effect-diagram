/**
 * Suite 5 of the interaction laws (`InteractionLaws`, spec 04 §4.2): an announcer says at most one thing a key every
 * 250 ms, the latest of a burst said when its window ends (`announceRateLaw`), passing on `A11y.make` and rejecting an
 * announcer with no window and one whose window every key shares; and a part carried by the keys goes where a pointer
 * could carry it and lands what a pointer's drop there lands (`keyboardDragLaw`), passing on the board for kanbans whose
 * cards have ids, for the kanbans `arbitrary` draws, for flowcharts of nodes in groups and of nodes alone, for free
 * flowcharts of nodes alone (each move a pin, in the frame the `Pin` rule reads), for the flowcharts `arbitrary` draws
 * and for free flowcharts with lines, a line taken by its body or either end; and rejecting a board whose Enter commits
 * the first move offered instead of the one shown, one whose pointer, let go, lands nothing (so on nodes in groups and
 * alone a pointer is carried and compared; a free node's moves lie closer than a pointer tells apart, so there the keys
 * alone are), and one whose keys reach a line's end `from` alone.
 */
import { describe, expect, it } from "@effect/vitest"
import * as A11y from "effect-diagram/A11y"
import * as Board from "effect-diagram/Board"
import * as Diagram from "effect-diagram/Diagram"
import * as Part from "effect-diagram/Part"
import * as Testing from "effect-diagram/testing"
import type * as Text from "effect-diagram/Text"
import { Flowchart } from "effect-diagram/types/flowchart"
import { Kanban } from "effect-diagram/types/kanban"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as String from "effect/String"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { free } from "../drag-models.ts"

const { InteractionLaws } = Testing

/** Broken: an announcer that says everything at once, with no window. */
const noWindow: Testing.InteractionLaws.AnnouncerMaker = (say) =>
  Effect.succeed(A11y.Announcer.of({
    announce: (message, options) =>
      Effect.flatMap(
        Clock.currentTimeMillis,
        (at) => say({ message, level: options?.level ?? "polite", key: options?.key ?? "board", at })
      )
  }))

const APART = "\u0001"

/** Broken: one window every key shares, each announcement said under its own key. */
const oneWindow: Testing.InteractionLaws.AnnouncerMaker = (say) =>
  Effect.map(
    A11y.make((a) => {
      const [key, message = ""] = String.split(a.message, APART)
      return say({ ...a, key, message })
    }),
    (shared) =>
      A11y.Announcer.of({
        announce: (message, options) =>
          shared.announce(`${options?.key ?? "board"}${APART}${message}`, { level: options?.level })
      })
  )

/** The board for a diagram, as `Board.makeRecorded` makes it. */
const boardFor = <M, E>(diagram: Diagram.Diagram<M, E>): Testing.InteractionLaws.BoardMaker<M, Text.TextMetrics> =>
(
  model,
  options
) => Board.makeRecorded(diagram)(model, options)

/** Broken: a board whose Enter, with a part held, puts it back and lands the first move offered for it. */
const firstOnEnter =
  <M, E>(diagram: Diagram.Diagram<M, E>): Testing.InteractionLaws.BoardMaker<M, Text.TextMetrics> =>
  (
    model,
    options
  ) =>
    Effect.map(Board.makeRecorded(diagram)(model, options), (made) => ({
      ...made,
      board: {
        ...made.board,
        input: (input: Board.Input) =>
          Effect.gen(function*() {
            const s = yield* SubscriptionRef.get(made.board.state)
            const held = s.interaction
            if (input._tag !== "Key" || input.key !== "Enter" || held._tag !== "Dragging") {
              return yield* made.board.input(input)
            }
            const offered = Option.flatMap(
              Part.fromKey(held.part),
              (ref) => Array.head(Diagram.moves(diagram, s.model, s.scene, ref))
            )
            yield* made.board.input({ _tag: "Key", key: "Escape" })
            yield* made.settle
            if (Option.isSome(offered)) yield* Effect.ignore(made.board.edit(offered.value.patch))
          })
      }
    }))

/** Broken: a board whose pointer, let go with a part held, lands nothing: the drag is cancelled, not dropped. */
const dropless = <M, E>(diagram: Diagram.Diagram<M, E>): Testing.InteractionLaws.BoardMaker<M, Text.TextMetrics> =>
(
  model,
  options
) =>
  Effect.map(Board.makeRecorded(diagram)(model, options), (made) => ({
    ...made,
    board: {
      ...made.board,
      input: (input: Board.Input) => made.board.input(input._tag === "Up" ? { ...input, _tag: "Cancel" } : input)
    }
  }))

/**
 * Broken: a board whose keys reach a line's end `from` alone, as before M2: Shift with Space or Enter, a part held,
 * drops it, where it takes the line's other end.
 */
const fromOnly = <M, E>(diagram: Diagram.Diagram<M, E>): Testing.InteractionLaws.BoardMaker<M, Text.TextMetrics> =>
(
  model,
  options
) =>
  Effect.map(Board.makeRecorded(diagram)(model, options), (made) => ({
    ...made,
    board: {
      ...made.board,
      input: (input: Board.Input) =>
        Effect.flatMap(SubscriptionRef.get(made.board.state), (s) =>
          made.board.input(
            input._tag === "Key" && (input.key === "Space" || input.key === "Enter") &&
              s.interaction._tag === "Dragging"
              ? { _tag: "Key", key: input.key }
              : input
          ))
    }
  }))

const OK = (law: string) => ({ law, ok: true })

/** Kanbans whose cards all have ids: cards to reorder in a column, columns to carry them to, one column empty. */
const KANBANS = [
  {
    columns: [{ id: "todo", name: "Todo" }, { id: "doing", name: "Doing" }, { id: "done", name: "Done" }],
    cards: [
      { id: "write", name: "Write the docs", column: "todo" },
      { id: "test", name: "Test them", column: "todo" },
      { id: "ship", name: "Ship", column: "done" }
    ]
  },
  {
    columns: [{ id: "only", name: "Only" }],
    cards: [
      { id: "one", name: "One", column: "only" },
      { id: "two", name: "Two", column: "only" },
      { id: "three", name: "Three", column: "only" }
    ]
  }
]

/**
 * Layered flowcharts of nodes in groups, with no edge: nodes to carry into a group, out of one, or into one inside
 * another.
 */
const NODES = [
  {
    nodes: [{ id: "a", label: "Write", group: "g1" }, { id: "b", label: "Check", group: "g2" }, {
      id: "c",
      label: "Draw"
    }],
    edges: [],
    groups: [{ id: "g1", label: "One" }, { id: "g2", label: "Two" }]
  },
  {
    nodes: [
      { id: "a", label: "Plan", group: "outer" },
      { id: "b", label: "Build", group: "inner" },
      { id: "c", label: "Ship" },
      { id: "d", label: "Rest" }
    ],
    edges: [],
    groups: [{ id: "outer", label: "Outer" }, { id: "inner", label: "Inner", parent: "outer" }]
  }
]

/** Layered flowcharts of nodes alone, with no edge: one rank, each node to carry to another place in it. */
const ALONE = [
  {
    nodes: [{ id: "a", label: "Write" }, { id: "b", label: "Check" }, { id: "c", label: "Draw" }],
    edges: [],
    groups: []
  },
  {
    nodes: [{ id: "a", label: "Plan" }, { id: "b", label: "Build" }, { id: "c", label: "Ship" }, {
      id: "d",
      label: "Rest"
    }],
    edges: [],
    groups: []
  }
]

/** Free flowcharts (the manual engine's), branching, with lines. */
const FREE = Array.map([4, 5, 6, 7], free)

/** The same free flowcharts with no line: each node the arrows nudge, a pin a step each way. */
const FREE_NODES = Array.map(FREE, (model) => ({ ...model, edges: [] }))

describe("InteractionLaws, suite 5: what a reader without a pointer meets", () => {
  it.effect("announceRateLaw holds on A11y.make, and fails on an announcer with no window or one window for all", () =>
    Effect.gen(function*() {
      expect(yield* InteractionLaws.announceRateLaw(A11y.make)).toEqual(OK("announceRateLaw"))
      const all = yield* InteractionLaws.announceRateLaw(noWindow)
      expect([all.ok, all.message]).toEqual([false, "key a said two things within a window"])
      const one = yield* InteractionLaws.announceRateLaw(oneWindow)
      expect([one.ok, one.message]).toEqual([false, expect.stringMatching(/^key [abc] said otherwise$/)])
    }))

  it.effect("keyboardDragLaw holds on kanbans whose cards have ids and on flowcharts of nodes in groups or alone", () =>
    Effect.gen(function*() {
      expect(yield* InteractionLaws.keyboardDragLaw(Kanban, boardFor(Kanban), { models: KANBANS })).toEqual(
        OK("keyboardDragLaw")
      )
      expect(yield* InteractionLaws.keyboardDragLaw(Flowchart, boardFor(Flowchart), { models: NODES })).toEqual(
        OK("keyboardDragLaw")
      )
      expect(yield* InteractionLaws.keyboardDragLaw(Flowchart, boardFor(Flowchart), { models: ALONE })).toEqual(
        OK("keyboardDragLaw")
      )
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("keyboardDragLaw holds on the kanbans arbitrary draws", () =>
    Effect.gen(function*() {
      expect(yield* InteractionLaws.keyboardDragLaw(Kanban, boardFor(Kanban))).toEqual(OK("keyboardDragLaw"))
    }).pipe(Effect.provide(Testing.fixedText())))

  // A line the keys pick up at its middle grabs its nearer end, and the engine reads that end where the press holds
  // it, as `Drag.targetOf` answers (drag-semantics 7): a pointer carried there lands what Enter lands.
  it.effect("keyboardDragLaw holds on the flowcharts arbitrary draws", () =>
    Effect.gen(function*() {
      expect(yield* InteractionLaws.keyboardDragLaw(Flowchart, boardFor(Flowchart))).toEqual(OK("keyboardDragLaw"))
    }).pipe(Effect.provide(Testing.fixedText())))

  // A free node's moves are pins a step (8 px) from where it stands, closer than a pointer tells apart (16 px): the
  // keys are compared with `Diagram.moves` and Enter, and no pointer is carried (a pointer's free move is the feel law
  // `follow`'s).
  it.effect("keyboardDragLaw holds on free flowcharts of nodes alone, whose nodes the arrows nudge", () =>
    Effect.gen(function*() {
      expect(yield* InteractionLaws.keyboardDragLaw(Flowchart, boardFor(Flowchart), { models: FREE_NODES })).toEqual(
        OK("keyboardDragLaw")
      )
    }).pipe(Effect.provide(Testing.fixedText())))

  // The grab offset above, on a free flowchart's lines, each pressed at its middle.
  it.effect("keyboardDragLaw holds on free flowcharts with lines", () =>
    Effect.gen(function*() {
      expect(yield* InteractionLaws.keyboardDragLaw(Flowchart, boardFor(Flowchart), { models: FREE })).toEqual(
        OK("keyboardDragLaw")
      )
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("keyboardDragLaw fails on a board whose Enter lands the first move offered, not the one shown", () =>
    Effect.gen(function*() {
      // Where the keys showed nothing, Enter lands nothing; where they showed a move, that move.
      const landed = expect.stringMatching(/^Enter landed 1 edits at version 1, not (the choice shown|nothing)$/)
      const cards = yield* InteractionLaws.keyboardDragLaw(Kanban, firstOnEnter(Kanban), { models: KANBANS })
      expect([cards.ok, cards.message]).toEqual([false, landed])
      const nodes = yield* InteractionLaws.keyboardDragLaw(Flowchart, firstOnEnter(Flowchart), { models: NODES })
      expect([nodes.ok, nodes.message]).toEqual([false, landed])
      const pins = yield* InteractionLaws.keyboardDragLaw(Flowchart, firstOnEnter(Flowchart), { models: FREE_NODES })
      expect([pins.ok, pins.message]).toEqual([false, landed])
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("keyboardDragLaw fails on a board whose keys reach a line's end from alone", () =>
    Effect.gen(function*() {
      // Shift+Space again drops the end from in hand, so the keys never hold the end to.
      const lines = yield* InteractionLaws.keyboardDragLaw(Flowchart, fromOnly(Flowchart), { models: FREE })
      expect([lines.ok, lines.message]).toEqual([
        false,
        expect.stringMatching(/^Shift\+Space, Shift\+Space did not pick \S+ up at its start \(Idle\)$/)
      ])
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("keyboardDragLaw fails on a board whose pointer lands nothing: a pointer compares on nodes alone or in groups", () =>
    Effect.gen(function*() {
      // A pointer carried to a move's place and let go lands nothing, where Enter there landed the move.
      const otherwise = expect.stringMatching(/^a pointer carried to \S+'s place landed otherwise than Enter there$/)
      const alone = yield* InteractionLaws.keyboardDragLaw(Flowchart, dropless(Flowchart), { models: ALONE })
      expect([alone.ok, alone.message]).toEqual([false, otherwise])
      const nodes = yield* InteractionLaws.keyboardDragLaw(Flowchart, dropless(Flowchart), { models: NODES })
      expect([nodes.ok, nodes.message]).toEqual([false, otherwise])
    }).pipe(Effect.provide(Testing.fixedText())))
})
