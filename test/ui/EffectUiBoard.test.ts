// @vitest-environment happy-dom
/**
 * The Effect UI board, as Effect UI tests a component: a Story for each kind a page allows (a pin, steps, zoom and a
 * drag), each message checked against what the core's `update` gives for the event it carries; a Scene that reads the
 * view, its mount and its frames; a Play in which a page holds a list's state and a reader drags an item by the keys,
 * and the page keeps what the board drops; and that Play's log replayed through the board's `update`. What each
 * event does is the core's, so each test holds the board to the core rather than to rules of its own.
 */
import { Component, UiSchema } from "@effect/ui"
import { Html } from "@effect/ui/html"
import { HtmlPlay, HtmlScene, TestAnimationFrames } from "@effect/ui/html/testing"
import { Locator, Story, TestHost } from "@effect/ui/testing"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Layer, Option, Schema } from "effect"
import { Figure, Mark, Picture as PictureOps } from "effect-diagram"
import { Drag } from "effect-diagram/drag"
import { Board } from "effect-diagram/ui"
import { Flowchart, Pie } from "effect-diagram/types"
import * as ReorderableList from "../../examples/drag/reorderableList.ts"

const { BoardEvents, BoardMessage } = Board

const PETS = Pie.make({ title: "Pets", slices: [["Dogs", 3], ["Cats", 2], ["Fish", 1]] })

const SOLD = Flowchart.make({
  title: "Sold",
  nodes: { buyer: { label: "Buyer" }, site: { label: "Label site" }, label: { label: "Counterfeit label" }, carrier: { label: "Carrier" } },
  edges: [{ from: "buyer", to: "site", label: "pays" }, { from: "site", to: "label", label: "prints" }, { from: "label", to: "carrier" }],
  steps: [{ nodes: ["buyer", "site"], note: "Pays." }, { nodes: ["site", "label"], note: "Prints." }, { nodes: ["label", "carrier"], note: "Ships." }]
})

type List = ReorderableList.State

const START: List = { items: ["Apples", "Bananas", "Cherries", "Dates"] }
const LIST: Board.Draws<List> = { draw: ReorderableList.draw }
const DRAG = Drag.allow({ drag: ReorderableList.drag })
const APPLES = ReorderableList.itemId("Apples")

const key = (name: string, id?: string): Board.Event => ({ _tag: "Key", key: name, id: Option.fromUndefinedOr(id), shift: false })

/** The core's board after these events, from a new one, with the page keeping each drop: what each test holds the component to. */
const core = <S>(board: Board.Of<S>, events: ReadonlyArray<Board.Event>, id = "b") =>
  events.reduce(
    ({ model, state, asked }, event) => {
      const [next, requests] = Board.update(model, event, { ...board, state })
      const dropped = requests.find((request) => request._tag === "Dropped")
      return { model: next, state: dropped?._tag === "Dropped" ? dropped.state : state, asked: [...asked, ...requests] }
    },
    { model: Board.init({ id }), state: board.state, asked: [] as ReadonlyArray<Board.Request<S>> }
  )

const FRAMES = "@effect/ui/html/animationFrame"

/** The core's Model of a board's: all but the page's state as the board took it, and how many it has taken. */
const coreOf = ({ taken: _taken, takes: _takes, ...model }: Board.BoardModel): Board.Model => model

const received = (event: Board.Event) => BoardMessage.Received({ event })

describe("a Story of each kind a page allows, each message the core's event", () => {
  it.effect("a pin: a press pins a slice and tells the page, and Escape lets it go", () =>
    Effect.gen(function*() {
      const board: Board.Of<Pie.Model> = { type: Pie.type, state: PETS, allow: [Board.pin] }
      const s = yield* Story.make(Board.Board, { id: "b", ...board })
      s.send(received({ _tag: "Pressed", id: "slice:Cats" })).emitted(BoardEvents.ChangedPin({ pinned: Option.some("slice:Cats") }))
      assert.deepStrictEqual(coreOf(s.model), core(board, [{ _tag: "Pressed", id: "slice:Cats" }]).model)
      s.send(received(key("Escape"))).emitted(BoardEvents.ChangedPin({ pinned: Option.none() }))
      assert.deepStrictEqual(s.model.pinned, Option.none())
      assert.deepStrictEqual(s.subscriptions, [])
    }))

  it.effect("a figure's board, made once by `create`: its props are the id and the state, and it pins as the board does", () =>
    Effect.gen(function*() {
      const Pets = Board.create(Figure.make(Pie), { allow: [Board.pin], name: "Pets" })
      const s = yield* Story.make(Pets, { id: "pets", state: PETS })
      s.send(received({ _tag: "Pressed", id: "slice:Dogs" })).emitted(BoardEvents.ChangedPin({ pinned: Option.some("slice:Dogs") }))
      assert.deepStrictEqual(s.model.pinned, Option.some("slice:Dogs"))
    }))

  it.effect("steps: a step picked lights its parts, the board tells the page, and none picked lights them all again", () =>
    Effect.gen(function*() {
      const board: Board.Of<Flowchart.Model> = { type: Flowchart.type, state: SOLD, allow: [Board.pin, Board.steps] }
      const s = yield* Story.make(Board.Board, { id: "b", ...board })
      s.send(received({ _tag: "PickedStep", step: Option.some(1) })).emitted(BoardEvents.ChangedStep({ step: Option.some(1) }))
      const picked = core(board, [{ _tag: "PickedStep", step: Option.some(1) }])
      assert.deepStrictEqual(coreOf(s.model), picked.model)
      assert.deepStrictEqual(Board.shown(s.model, board), Board.shown(picked.model, board))
      // A step lights and fades, and moves nothing, so the board asks for no frame.
      assert.deepStrictEqual(s.subscriptions, [])
      s.send(received({ _tag: "PickedStep", step: Option.none() })).emitted(BoardEvents.ChangedStep({ step: Option.none() }))
      assert.deepStrictEqual(s.model.step, Option.none())
    }))

  it.effect("zoom: + zooms about the middle, a wheel about the pointer, and 0 goes back, telling the page nothing", () =>
    Effect.gen(function*() {
      const board: Board.Of<Pie.Model> = { type: Pie.type, state: PETS, allow: [Board.zoom] }
      const s = yield* Story.make(Board.Board, { id: "b", ...board })
      s.send(received(key("+")))
      assert.strictEqual(s.model.zoom.scale, 1.25)
      s.send(received({ _tag: "Wheeled", by: 2, at: { x: 0, y: 0 } }))
      const events: ReadonlyArray<Board.Event> = [key("+"), { _tag: "Wheeled", by: 2, at: { x: 0, y: 0 } }]
      assert.deepStrictEqual(s.model.zoom, core(board, events).model.zoom)
      s.send(received(key("0")))
      assert.deepStrictEqual(s.model.zoom, Board.UNZOOMED)
    }))

  it.effect("a drag: the keys pick up an item, walk it down two places and drop it, the board asks the page to keep the list, and the drop plays", () =>
    Effect.gen(function*() {
      const board: Board.Of<List> = { type: LIST, state: START, allow: [DRAG] }
      const s = yield* Story.make(Board.Board, { id: "b", ...board })
      const events = [key(" ", APPLES), key("ArrowDown", APPLES), key("ArrowDown", APPLES), key("Enter", APPLES)]
      for (const event of events.slice(0, 3)) s.send(received(event))
      s.send(received(events[3]!))
      const dropped = core(board, events)
      assert.deepStrictEqual(dropped.state.items, ["Bananas", "Cherries", "Apples", "Dates"])
      s.emitted(BoardEvents.Dropped({ state: dropped.state }))
      assert.deepStrictEqual(coreOf(s.model), dropped.model)
      // The keys' drop gives the focus back to the item once its motion ends.
      s.props({ id: "b", ...board, state: dropped.state })
      const ticket = s.model.play.tickets
      for (const now of [16, 232]) s.subscription(FRAMES, received({ _tag: "Frame", ticket, now, isReduced: false }))
      s.expectExact(Board.FocusBoardMark).resolve(Board.FocusBoardMark, Component.noop)
      assert.isTrue(Option.isNone(s.model.play.playing))
    }))
})

describe("a Scene of the board", () => {
  it.effect("draws the core's elements, watches the board while it's on the page, and plays a press's change on the screen's frames", () =>
    Effect.gen(function*() {
      const board: Board.Of<Flowchart.Model> = { type: Flowchart.type, state: SOLD, allow: [Board.pin, Board.steps] }
      const s = yield* HtmlScene.make(Board.Board, { id: "sold", ...board })
      s.expectMount(Board.ObserveBoard())
        .expect(Locator.attr("id", "sold")).toExist()
        .click(Locator.attr("data-mark", "node:buyer"))
        .emitted(BoardEvents.ChangedPin({ pinned: Option.some("node:buyer") }))
        .expect(Locator.attr("aria-pressed", "true")).toExist()
    }))
})

// A page that keeps a list's state and draws it on a board a reader drags: it keeps each list the board drops.
const PageMessage = UiSchema.TaggedEnum({ DroppedList: { state: Schema.Unknown } })

const isList = (value: unknown): value is List => typeof value === "object" && value !== null && "items" in value

const Page = Html.component({ name: "Page", model: Schema.Struct({ list: Schema.Unknown }), message: PageMessage }).make({
  init: () => ({ list: START }),
  update: ($, { state }) => $.set({ list: state }),
  view: (h, model) =>
    h.main(
      Board.Board(h, {
        key: "list",
        props: { id: "list", type: LIST, state: isList(model.list) ? model.list : START, allow: [DRAG] },
        // A page names each of a child's events, or takes them all in one handler, as here.
        onEmit: (event) => (event._tag === "Dropped" ? PageMessage.DroppedList({ state: event.state }) : undefined)
      })
    )
})

const item = Locator.attr("data-mark", APPLES)

describe("a Play: a page and its board", () => {
  it.layer(Layer.mergeAll(TestHost.layer(), TestAnimationFrames.layer), { buildPerTest: true })("on the test host", (it) => {
    it.effect("a reader drags an item two places down by the keys, the page keeps the list the board drops, and the log replays to the same board", () =>
      Effect.gen(function*() {
        const play = yield* HtmlPlay.make(Page, {})
        yield* play.keydown(item, " ")
        yield* play.keydown(item, "ArrowDown")
        yield* play.keydown(item, "ArrowDown")
        yield* play.keydown(item, "Enter")
        assert.deepStrictEqual(play.root.model(), { list: { items: ["Bananas", "Cherries", "Apples", "Dates"] } })
        for (const delta of [16, 100, 116]) yield* TestAnimationFrames.fire(delta)
        yield* TestHost.settle

        // The log, replayed through the board's `update` with the props each message had: the same Model, events and
        // Commands at every message, and the same picture at the end as the core's for the same events.
        const log = play.root.log()
        const [path] = log.flatMap((entry) => (entry._tag === "Mounted" && entry.path.endsWith("Board[list]") ? [entry.path] : []))
        assert.isDefined(path)
        const replay = Story.fromLog(Board.Board, log, { path })
        assert.isUndefined(replay.divergence)
        assert.isAbove(replay.replayed, 6)
        const keys = [key(" ", APPLES), key("ArrowDown", APPLES), key("ArrowDown", APPLES), key("Enter", APPLES)]
        const dropped = core({ type: LIST, state: START, allow: [DRAG] }, keys, "list")
        const ticket = dropped.model.play.tickets
        const played = core({ type: LIST, state: START, allow: [DRAG] }, [...keys, ...[16, 116, 232].map((now): Board.Event => ({ _tag: "Frame", ticket, now, isReduced: false }))], "list")
        assert.deepStrictEqual(coreOf(replay.model), played.model)
        const drawn: Board.Of<List> = { type: LIST, state: played.state, allow: [DRAG] }
        assert.deepStrictEqual(Board.shown(replay.model, drawn), Board.shown(played.model, drawn))
        // The motion has ended where the list now draws the item.
        const middle = (picture: Mark.Picture) => Mark.middle(PictureOps.find(picture, APPLES)!)
        assert.deepStrictEqual(middle(Board.shown(replay.model, drawn)), middle(LIST.draw(played.state)))
      }))
  })
})
