// @vitest-environment happy-dom
/**
 * What a page does to its Effect UI board through its props, since a parent can't send an Effect UI child a message: a
 * change of the state played with `transition`, as `Board.play` plays it, or drawn at once without one, as
 * `Board.still` stops what plays; the step the page gives, as `Board.toStep` sets it; and a walk through the steps,
 * each held for `hold`, as `Board.next` walks. Each Story holds the board to the core's functions for the same change
 * and delivers the Subscription each change declares; the Play runs a page that walks a board on the test host, its
 * frames fired and its clock moved by hand, and a reader who stops the walk with a press. The pin the page gives, as
 * `Board.toPin` sets it, is held to the same, and a Play swaps a board out and back, as a page's radio does, to show
 * the pin the page kept on the board drawn anew.
 */
import { Component, Subscription, UiSchema } from "@effect/ui"
import { Html } from "@effect/ui/html"
import { HtmlLocator, HtmlPlay, TestAnimationFrames } from "@effect/ui/html/testing"
import { Locator, Story, TestHost } from "@effect/ui/testing"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Layer, Option, Schema } from "effect"
import { TestClock } from "effect/testing"
import type { Motion } from "effect-diagram"
import { Drag } from "effect-diagram/drag"
import { Board } from "effect-diagram/ui"
import { Flowchart } from "effect-diagram/types"
import * as ReorderableList from "../../examples/drag/reorderableList.ts"

const { BoardEvents, BoardMessage } = Board

const FRAMES = "@effect/ui/html/animationFrame"
const STATE = (takes: number) => Subscription.keyOf("BoardState", takes)
const STEP = (step: number | null) => Subscription.keyOf("BoardStep", step)
const PIN = (pin: string | null) => Subscription.keyOf("BoardPin", pin)

/** The core's Model of a board's: all but the page's state as the board took it, and how many it has taken. */
const coreOf = ({ taken: _taken, takes: _takes, ...model }: Board.BoardModel): Board.Model => model

const isList = (value: unknown): value is ReorderableList.State => typeof value === "object" && value !== null && "items" in value

const BEFORE = Flowchart.make({
  title: "Orders",
  nodes: { order: { label: "Order placed" }, pack: { label: "Pack the box" }, ship: { label: "Hand to the carrier" } },
  edges: [{ from: "order", to: "pack" }, { from: "pack", to: "ship" }]
})

const AFTER = Flowchart.make({
  title: "Orders",
  nodes: { order: { label: "Order placed" }, paid: { label: "Paid?" }, pack: { label: "Pack the box" }, ship: { label: "Hand to the carrier" } },
  edges: [{ from: "order", to: "paid" }, { from: "paid", to: "pack" }, { from: "pack", to: "ship" }]
})

const SOLD = Flowchart.make({
  title: "Sold",
  nodes: { buyer: { label: "Buyer" }, site: { label: "Label site" }, label: { label: "Counterfeit label" }, carrier: { label: "Carrier" } },
  edges: [{ from: "buyer", to: "site", label: "pays" }, { from: "site", to: "label", label: "prints" }, { from: "label", to: "carrier" }],
  steps: [{ nodes: ["buyer", "site"], note: "Pays." }, { nodes: ["site", "label"], note: "Prints." }, { nodes: ["label", "carrier"], note: "Ships." }]
})

const SLOW: Motion.Transition = { duration: 900, easing: "cubic-out" }
const QUICK: Motion.Transition = { duration: 300, easing: "cubic-out" }

const ORDERS = { id: "b", type: Flowchart.type, allow: [Board.pin] }

/** Frames from 16 ms, a 16 ms frame apart, until the board plays nothing or `until` is past. */
const framesUntil = (s: { readonly model: Board.BoardModel; subscription: (key: string, message: Board.BoardMessage) => unknown }, until: number) => {
  for (let now = 16; now <= until && Option.isSome(s.model.play.playing); now += 16) {
    const playing = Option.getOrThrow(s.model.play.playing)
    s.subscription(FRAMES, BoardMessage.Received({ event: { _tag: "Frame", ticket: playing.ticket, now, isReduced: false } }))
  }
}

describe("transition: a change of the page's state", () => {
  it.effect("plays from the picture the board showed to the new one, as Board.play plays it, and draws the new one once it ends", () =>
    Effect.gen(function*() {
      const s = yield* Story.make(Board.Board, { ...ORDERS, state: BEFORE, transition: SLOW })
      // A fresh mount draws the state at once: nothing plays, and the board has taken the page's state.
      assert.deepStrictEqual(s.subscriptions, [])
      assert.strictEqual(s.model.taken, BEFORE)
      s.props({ ...ORDERS, state: AFTER, transition: SLOW })
      assert.deepStrictEqual(s.subscriptions, [STATE(0)])
      s.subscription(STATE(0), BoardMessage.ChangedPageState())
      const start = Board.init({ id: "b" })
      const [played, asked] = Board.play(start, Board.lit(start, { ...ORDERS, state: BEFORE }), Board.lit(start, { ...ORDERS, state: AFTER }), { transition: SLOW })
      assert.deepStrictEqual(coreOf(s.model), played)
      assert.deepStrictEqual(asked, [{ _tag: "Frame", ticket: 1 }])
      assert.strictEqual(s.model.taken, AFTER)
      // The board took the state, so its Subscription ends, and the change plays on the screen's frames.
      assert.deepStrictEqual(s.subscriptions, [FRAMES])
      framesUntil(s, 2000)
      assert.isTrue(Option.isNone(s.model.play.playing))
      assert.deepStrictEqual(Board.shown(s.model, { ...ORDERS, state: AFTER }), Board.lit(s.model, { ...ORDERS, state: AFTER }))
      assert.deepStrictEqual(s.subscriptions, [])
    }))

  it.effect("without one, a change is drawn at once and stops what was playing, as Board.still stops it", () =>
    Effect.gen(function*() {
      const s = yield* Story.make(Board.Board, { ...ORDERS, state: BEFORE, transition: SLOW })
      s.props({ ...ORDERS, state: AFTER, transition: SLOW }).subscription(STATE(0), BoardMessage.ChangedPageState())
      assert.isTrue(Option.isSome(s.model.play.playing))
      // A slider sets the state at once: the page gives no transition, and the change under way stops.
      s.props({ ...ORDERS, state: BEFORE })
      assert.deepStrictEqual(s.subscriptions, [FRAMES, STATE(1)])
      s.subscription(STATE(1), BoardMessage.ChangedPageState())
      assert.isTrue(Option.isNone(s.model.play.playing))
      assert.strictEqual(s.model.taken, BEFORE)
      assert.deepStrictEqual(s.subscriptions, [])
      // Changing the transition alone plays nothing: it's read when a change of the state comes.
      s.props({ ...ORDERS, state: BEFORE, transition: QUICK })
      assert.deepStrictEqual(s.subscriptions, [])
    }))

  it.effect("a state the same in every field as the one the board drew, such as the page's copy of a drop, is no change: the drop's motion goes on", () =>
    Effect.gen(function*() {
      const start: ReorderableList.State = { items: ["Apples", "Bananas", "Cherries", "Dates"] }
      const list = { id: "list", type: { draw: ReorderableList.draw }, allow: [Drag.allow({ drag: ReorderableList.drag })], transition: SLOW }
      const s = yield* Story.make(Board.Board, { ...list, state: start })
      const apples = ReorderableList.itemId("Apples")
      for (const key of [" ", "ArrowDown", "Enter"]) s.send(BoardMessage.Received({ event: { _tag: "Key", key, id: Option.some(apples), shift: false } }))
      const [dropped] = s.current.emitted
      assert.strictEqual(dropped?._tag, "Dropped")
      if (dropped?._tag !== "Dropped" || !isList(dropped.state)) return
      s.emitted(dropped)
      // The board draws what it dropped, so the page that keeps the very state changes nothing.
      assert.strictEqual(s.model.taken, dropped.state)
      const playing = s.model.play.playing
      assert.isTrue(Option.isSome(playing))
      s.props({ ...list, state: dropped.state })
      assert.deepStrictEqual(s.subscriptions, [FRAMES])
      // A copy of it is heard, and taken as it is.
      const copy: ReorderableList.State = { items: [...dropped.state.items] }
      s.props({ ...list, state: copy })
      assert.deepStrictEqual(s.subscriptions, [FRAMES, STATE(1)])
      s.subscription(STATE(1), BoardMessage.ChangedPageState())
      assert.deepStrictEqual(s.model.play.playing, playing)
      assert.strictEqual(s.model.taken, copy)
      assert.deepStrictEqual(s.subscriptions, [FRAMES])
      framesUntil(s, 2000)
      s.expectExact(Board.FocusBoardMark).resolve(Board.FocusBoardMark, Component.noop)
    }))
})

const STEPPED = { id: "b", type: Flowchart.type, state: SOLD, allow: [Board.pin, Board.steps] }

describe("step: the step the page gives", () => {
  it.effect("a fresh mount starts at it, drawn at once; a change moves the board there, played with the transition, telling the page nothing", () =>
    Effect.gen(function*() {
      const s = yield* Story.make(Board.Board, { ...STEPPED, step: Option.some(0), transition: QUICK })
      assert.deepStrictEqual(s.model.step, Option.some(0))
      assert.deepStrictEqual(s.subscriptions, [STEP(0)])
      // The mount's own delivery finds the board there already.
      s.subscription(STEP(0), BoardMessage.ChangedPageStep())
      assert.isTrue(Option.isNone(s.model.play.playing))
      s.props({ ...STEPPED, step: Option.some(1), transition: QUICK })
      assert.deepStrictEqual(s.subscriptions, [STEP(1)])
      s.subscription(STEP(1), BoardMessage.ChangedPageStep())
      const start = Board.init({ id: "b", step: 0 })
      const moved = Board.toStep(start, Option.some(1))
      const [played] = Board.play(moved, Board.lit(start, STEPPED), Board.lit(moved, STEPPED), { transition: QUICK })
      assert.deepStrictEqual(coreOf(s.model), played)
      assert.deepStrictEqual(s.current.emitted, [])
      // The same step again does nothing: its Subscription is the one running.
      s.props({ ...STEPPED, step: Option.some(1), transition: QUICK })
      assert.deepStrictEqual(s.subscriptions, [FRAMES, STEP(1)])
    }))

  it.effect("without a transition, a change is drawn at once; a reader's own pick moves the board and tells the page", () =>
    Effect.gen(function*() {
      const s = yield* Story.make(Board.Board, { ...STEPPED, step: Option.none() })
      s.props({ ...STEPPED, step: Option.some(2) }).subscription(STEP(2), BoardMessage.ChangedPageStep())
      assert.deepStrictEqual(coreOf(s.model), Board.toStep(Board.init({ id: "b" }), Option.some(2)))
      s.send(BoardMessage.Received({ event: { _tag: "PickedStep", step: Option.some(0) } })).emitted(BoardEvents.ChangedStep({ step: Option.some(0) }))
      assert.deepStrictEqual(s.model.step, Option.some(0))
    }))
})

describe("pin: the mark the page gives", () => {
  it.effect("a fresh mount starts with it pinned; a change moves the pin there, as Board.toPin does, telling the page nothing; the same pin again does nothing", () =>
    Effect.gen(function*() {
      const s = yield* Story.make(Board.Board, { ...ORDERS, state: BEFORE, pin: Option.some("node:pack") })
      assert.deepStrictEqual(coreOf(s.model), Board.init({ id: "b", pinned: "node:pack" }))
      assert.deepStrictEqual(s.subscriptions, [PIN("node:pack")])
      // The mount's own delivery finds the pin there already.
      s.subscription(PIN("node:pack"), BoardMessage.ChangedPagePin())
      assert.deepStrictEqual(coreOf(s.model), Board.init({ id: "b", pinned: "node:pack" }))
      s.props({ ...ORDERS, state: BEFORE, pin: Option.some("node:ship") })
      assert.deepStrictEqual(s.subscriptions, [PIN("node:ship")])
      s.subscription(PIN("node:ship"), BoardMessage.ChangedPagePin())
      assert.deepStrictEqual(coreOf(s.model), Board.toPin(Board.init({ id: "b", pinned: "node:pack" }), Option.some("node:ship")))
      assert.deepStrictEqual(s.current.emitted, [])
      s.props({ ...ORDERS, state: BEFORE, pin: Option.none() }).subscription(PIN(null), BoardMessage.ChangedPagePin())
      assert.deepStrictEqual(s.model.pinned, Option.none())
      assert.deepStrictEqual(s.current.emitted, [])
      // The same pin again does nothing: its Subscription is the one running.
      s.props({ ...ORDERS, state: BEFORE, pin: Option.none() })
      assert.deepStrictEqual(s.subscriptions, [PIN(null)])
    }))

  it.effect("a reader's press pins as before and tells the page; given back, it changes nothing; a page that doesn't give it back leaves the board at the press", () =>
    Effect.gen(function*() {
      const s = yield* Story.make(Board.Board, { ...ORDERS, state: BEFORE, pin: Option.none() })
      s.subscription(PIN(null), BoardMessage.ChangedPagePin())
      s.send(BoardMessage.Received({ event: { _tag: "Pressed", id: "node:order" } })).emitted(BoardEvents.ChangedPin({ pinned: Option.some("node:order") }))
      const pressed = s.model
      assert.deepStrictEqual(pressed.pinned, Option.some("node:order"))
      s.props({ ...ORDERS, state: BEFORE, pin: Option.some("node:order") }).subscription(PIN("node:order"), BoardMessage.ChangedPagePin())
      assert.deepStrictEqual(s.model, pressed)
      s.send(BoardMessage.Received({ event: { _tag: "Pressed", id: "node:pack" } })).emitted(BoardEvents.ChangedPin({ pinned: Option.some("node:pack") }))
      assert.deepStrictEqual(s.model.pinned, Option.some("node:pack"))
      assert.deepStrictEqual(s.subscriptions, [PIN("node:order")])
    }))
})

// A page that shows its board, or something else in its place, as a radio does, and keeps the pin the board tells it
// and gives it back, or doesn't. The board it shows again is drawn anew, with its pin when the page gives it.
const CasesMessage = UiSchema.TaggedEnum({
  ClickedSwap: {},
  ChangedPinCases: { pinned: Schema.Option(Schema.String) }
})

const casesOf = (isKept: boolean) => Html.component({ name: "Cases", model: Schema.Struct({ isShown: Schema.Boolean, pin: Schema.Option(Schema.String) }), message: CasesMessage }).make({
  init: () => ({ isShown: true, pin: Option.none<string>() }),
  update: {
    ClickedSwap: ($) => $.evolve({ isShown: (isShown) => !isShown }),
    ChangedPinCases: ($, { pinned }) => $.evolve({ pin: () => pinned })
  },
  view: (h, model) =>
    h.main(
      h.button.on("click", CasesMessage.ClickedSwap()).children("Swap"),
      model.isShown
        ? Board.Board(h, {
          key: "cases",
          props: { ...ORDERS, id: "cases", state: BEFORE, ...(isKept ? { pin: model.pin } : {}) },
          onEmit: (event) => (event._tag === "ChangedPin" ? CasesMessage.ChangedPinCases({ pinned: event.pinned }) : undefined)
        })
        : h.p.children("The releases")
    )
})

const SWAP = HtmlLocator.role("button", { name: "Swap" })
const PACK = Locator.attr("data-mark", "node:pack")

describe("pin: a board drawn anew", () => {
  it.layer(TestHost.layer(), { buildPerTest: true })("on the test host", (it) => {
    it.effect("a page that keeps the pin and gives it back has it on the board when the board comes back", () =>
      Effect.gen(function*() {
        const play = yield* HtmlPlay.make(casesOf(true), {})
        yield* play.click(PACK)
        assert.deepStrictEqual(play.root.model()?.pin, Option.some("node:pack"))
        yield* play.expect(PACK).toHaveAttribute("aria-pressed", "true")
        yield* play.click(SWAP)
        yield* play.expect(PACK).toBeAbsent()
        yield* play.click(SWAP)
        yield* play.expect(PACK).toHaveAttribute("aria-pressed", "true")
      }))

    it.effect("without the prop, the pin is the board's alone, so the board that comes back has none", () =>
      Effect.gen(function*() {
        const play = yield* HtmlPlay.make(casesOf(false), {})
        yield* play.click(PACK)
        assert.deepStrictEqual(play.root.model()?.pin, Option.some("node:pack"))
        yield* play.expect(PACK).toHaveAttribute("aria-pressed", "true")
        yield* play.click(SWAP)
        yield* play.click(SWAP)
        yield* play.expect(PACK).toHaveAttribute("aria-pressed", "false")
      }))
  })
})

// A page that walks a flowchart's steps: Walk moves its board to the next step, the board holds each but the last and
// tells the page when the hold is over, and the page answers with the next. It keeps the step a reader picks, and
// writes down what its board told it. Given a hold for the last step, it hears that step's change end, and walks on
// no further.
const WalkMessage = UiSchema.TaggedEnum({
  ClickedWalk: {},
  HeldOverWalk: {},
  ChangedStepWalk: { step: Schema.Option(Schema.Int) },
  ChangedPinWalk: {}
})

const COUNT = 3
const isLast = (step: Option.Option<number>): boolean => Option.getOrElse(step, () => -1) === COUNT - 1
const nextOf = (step: Option.Option<number>): Option.Option<number> => Option.some(Option.match(step, { onNone: () => 0, onSome: (at) => (at + 1 < COUNT ? at + 1 : 0) }))

const walkOf = (lastHold: number | undefined) => Html.component({ name: "Walk", model: Schema.Struct({ step: Schema.Option(Schema.Int), told: Schema.Array(Schema.String) }), message: WalkMessage }).make({
  init: () => ({ step: Option.none<number>(), told: [] }),
  update: {
    ClickedWalk: ($) => $.evolve({ step: nextOf }),
    HeldOverWalk: ($) => isLast($.model.step) ? $.evolve({ told: (told) => [...told, "Ended"] }) : $.evolve({ step: nextOf, told: (told) => [...told, "HeldOver"] }),
    ChangedStepWalk: ($, { step }) => $.evolve({ step, told: (told) => [...told, "ChangedStep"] }),
    ChangedPinWalk: ($) => $.evolve({ told: (told) => [...told, "ChangedPin"] })
  },
  view: (h, model) =>
    h.main(
      h.button.on("click", WalkMessage.ClickedWalk()).children("Walk"),
      Board.Board(h, {
        key: "walk",
        props: { ...STEPPED, id: "walk", step: model.step, transition: QUICK, hold: isLast(model.step) ? lastHold : 1600 },
        onEmit: (event) =>
          event._tag === "HeldOver"
            ? WalkMessage.HeldOverWalk()
            : event._tag === "ChangedStep"
            ? WalkMessage.ChangedStepWalk({ step: event.step })
            : event._tag === "ChangedPin"
            ? WalkMessage.ChangedPinWalk()
            : undefined
      })
    )
})

const Walk = walkOf(undefined)

const WALK = HtmlLocator.role("button", { name: "Walk" })

/** The step's change played to its end on the screen's frames: the first frame starts its time, the second ends it. */
const played = Effect.gen(function*() {
  yield* TestAnimationFrames.fire(16)
  yield* TestAnimationFrames.fire(QUICK.duration + 16)
  yield* TestHost.settle
})

describe("hold: a walk through the steps, as Board.next walks", () => {
  it.layer(Layer.mergeAll(TestHost.layer(), TestAnimationFrames.layer), { buildPerTest: true })("on the test host", (it) => {
    it.effect("each step but the last is held, the board tells the page, and the page answers with the next, to the last, where the walk stops", () =>
      Effect.gen(function*() {
        const play = yield* HtmlPlay.make(Walk, {})
        yield* play.click(WALK)
        assert.deepStrictEqual(play.root.model()?.step, Option.some(0))
        yield* played
        yield* TestClock.adjust(1599)
        yield* TestHost.settle
        assert.deepStrictEqual(play.root.model(), { step: Option.some(0), told: [] })
        yield* TestClock.adjust(1)
        yield* TestHost.settle
        assert.deepStrictEqual(play.root.model(), { step: Option.some(1), told: ["HeldOver"] })
        yield* played
        yield* TestClock.adjust(1600)
        yield* TestHost.settle
        assert.deepStrictEqual(play.root.model(), { step: Option.some(2), told: ["HeldOver", "HeldOver"] })
        // The last step is given no hold, so nothing tells the page to walk on.
        yield* played
        yield* TestClock.adjust(10_000)
        yield* TestHost.settle
        assert.deepStrictEqual(play.root.model(), { step: Option.some(2), told: ["HeldOver", "HeldOver"] })
        // Walk again starts over at the first step.
        yield* play.click(WALK)
        assert.deepStrictEqual(play.root.model()?.step, Option.some(0))
      }))

    it.effect("a reader's press during a hold lets go of it, as Board.stopped does: the page hears the pin, and no HeldOver comes", () =>
      Effect.gen(function*() {
        const play = yield* HtmlPlay.make(Walk, {})
        yield* play.click(WALK)
        yield* played
        yield* TestClock.adjust(800)
        yield* play.click(Locator.attr("data-mark", "node:carrier"))
        yield* TestClock.adjust(10_000)
        yield* TestHost.settle
        assert.deepStrictEqual(play.root.model(), { step: Option.some(0), told: ["ChangedPin"] })
      }))

    it.effect("a last step given a hold of 0 tells the page its change has ended, and the walk goes no further", () =>
      Effect.gen(function*() {
        const play = yield* HtmlPlay.make(walkOf(0), {})
        yield* play.click(WALK)
        yield* played
        yield* TestClock.adjust(1600)
        yield* TestHost.settle
        yield* played
        yield* TestClock.adjust(1600)
        yield* TestHost.settle
        assert.deepStrictEqual(play.root.model(), { step: Option.some(2), told: ["HeldOver", "HeldOver"] })
        // The last change still playing: nothing yet.
        yield* TestAnimationFrames.fire(16)
        yield* TestHost.settle
        assert.deepStrictEqual(play.root.model()?.told, ["HeldOver", "HeldOver"])
        yield* TestAnimationFrames.fire(QUICK.duration + 16)
        yield* TestHost.settle
        yield* TestClock.adjust(0)
        yield* TestHost.settle
        assert.deepStrictEqual(play.root.model(), { step: Option.some(2), told: ["HeldOver", "HeldOver", "Ended"] })
        yield* TestClock.adjust(10_000)
        yield* TestHost.settle
        assert.deepStrictEqual(play.root.model(), { step: Option.some(2), told: ["HeldOver", "HeldOver", "Ended"] })
      }))
  })
})
