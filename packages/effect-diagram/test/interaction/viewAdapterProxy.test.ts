/**
 * `viewAdapterProxyLaw` (spec 04 §4.2 item 6, PAT-19) over the board's view (`BoardView.make`) with its plugins: the
 * kanban board, its box measured, a card carried from the keys and dragged by the pointer, the camera moved by the
 * wheel, a pinch, the keys, the zoom HUD's button and a press on the minimap, then a second view mounted over the same
 * board. Over a forwarding proxy of the adapter, or a spread copy, the view must show and send what it does over the
 * adapter itself. Planted mutants, each a slip a view could make, must fail it.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import * as BoardView from "effect-diagram/BoardView"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import * as Text from "effect-diagram/Text"
import { Kanban } from "effect-diagram/types/kanban"
import type { Model_ as KanbanModel } from "effect-diagram/types/kanban"
import * as TestBoard from "effect-diagram/ui/testing"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as String from "effect/String"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as TestClock from "effect/testing/TestClock"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { TestAnimationFrames } from "effect/ui/html/testing"
import type { Play } from "effect/ui/testing"
import { Locator, TestHost } from "effect/ui/testing"
import type { ByTag } from "../../../board/src/internal/stage/stageTypes.ts"

/** Whether a test host's node is text. */
const isTextNode = /*#__PURE__*/ Data.taggedEnum<TestHost.TestNode>().$is("Text")

const { InteractionLaws } = Testing

const kanban = Kanban.guide.example as KanbanModel
type Adapter = Board.ViewAdapter<KanbanModel>
type Driven = TestBoard.TestBoard<KanbanModel>

/** A view of the board, as a page makes one over the adapter it is given, and what its board does when made. */
interface Viewing {
  readonly view: (adapter: Adapter) => <Msg>(h: Html.H<Msg>) => View.Content<Msg>
  readonly made?: (adapter: Adapter) => void
}

// The copy finds no clipboard on the test host, so it never asks for its PNG.
const plugins = [
  BoardView.plugins.zoomHud<KanbanModel>(),
  BoardView.plugins.minimap<KanbanModel>(),
  BoardView.plugins.snapGuides<KanbanModel>(),
  BoardView.plugins.copy<KanbanModel>(() => Effect.succeed(new Uint8Array()))
]
const real: Viewing = { view: (adapter) => BoardView.make(adapter, { label: "Releases", plugins }) }

/** What a view gives the board: an input it dispatched, or a resize. */
type Given = Board.Input | { readonly _tag: "Resized"; readonly width: number; readonly sizes: unknown }

/** The board's adapter, with what a view gives the board kept in `given`. */
const recording = (adapter: Adapter, given: Array<Given>): Adapter => ({
  ...adapter,
  dispatch: (input) => Effect.andThen(Effect.sync(() => void given.push(input)), adapter.dispatch(input)),
  resize: (width, sizes) =>
    Effect.andThen(
      Effect.sync(() => void given.push({ _tag: "Resized", width, sizes })),
      adapter.resize(width, sizes)
    )
})

const byName = Order.mapInput(String.Order, ([name]: readonly [string, string]) => name)

/** What the test host shows: each element with its attributes in name order, and the text. */
const markup = (node: TestHost.TestNode): string => {
  if (isTextNode(node)) return node.text
  const attrs = Array.map(Array.sort(Record.toEntries(node.attrs), byName), ([name, value]) => ` ${name}="${value}"`)
  return `<${node.tag}${Array.join(attrs, "")}>${Array.join(Array.map(node.children, markup), "")}</${node.tag}>`
}

const middleOf = (t: Driven, part: string) =>
  Effect.map(SubscriptionRef.get(t.board.state), (s) => {
    const b = Scene.bounds(Scene.ofPart(s.scene, part))
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
  })

const frames = (t: Driven, n: number) =>
  Effect.gen(function*() {
    for (let i = 0; i < n; i++) yield* t.frame()
  })

/** An event of a run, after which the run keeps what the test host shows. */
type Step = (event: Effect.Effect<void, Play.StepError>) => Effect.Effect<void, Play.StepError>

/**
 * The first view's events: its box measured; the keys carry the first part that moves, the Todo column, to after Done,
 * the snap guides drawn while it is held; a press selects the docs card and the pointer drags it into Done; Control
 * with C runs the copy; the wheel and a pinch zoom about the card, then the + key and the HUD's - button; a press on
 * the minimap where the camera looked at first, and 0, leave the camera as it was.
 */
const first = (t: Driven, step: Step) =>
  Effect.gen(function*() {
    yield* step(t.resize(640))
    const looked = t.camera()
    yield* step(t.focus)
    for (const key of ["ArrowRight", "Space", "ArrowRight", "Space"] as const) yield* step(t.key(key))
    yield* step(frames(t, 15))
    const card = yield* middleOf(t, "cards/docs")
    yield* step(t.press(card))
    const done = yield* middleOf(t, "columns/done")
    yield* step(t.drag(card, { x: done.x, y: card.y }, 4))
    yield* step(frames(t, 15))
    yield* step(t.key("Escape"))
    yield* step(t.copy)
    yield* step(t.wheel(card, -120))
    yield* step(t.pinch(card, 1.5))
    yield* step(t.zoomKey("+"))
    yield* step(t.click(Locator.attr("data-ed-zoom", "-")))
    yield* step(t.answer("TrackMinimap", { x: looked.x, y: looked.y }))
    yield* step(t.zoomKey("0"))
  })

/** The second view's events, over the board as the first left it: the docs card pressed, and dragged back into Todo. */
const second = (t: Driven, step: Step) =>
  Effect.gen(function*() {
    const card = yield* middleOf(t, "cards/docs")
    yield* step(t.press(card))
    const todo = yield* middleOf(t, "columns/todo")
    yield* step(t.drag(card, { x: todo.x, y: card.y }, 4))
    yield* step(frames(t, 15))
    yield* step(t.key("Escape"))
  })

/**
 * The law's run for a view: the kanban board made afresh on a fresh clock and test host (the test host built on that
 * clock), a view mounted over `over` of its adapter for the first view's events, then another over a new `over` of it
 * for the second's. A fresh clock makes every run's times the same.
 */
const runOf = (viewing: Viewing) => (over: Testing.InteractionLaws.Over) =>
  Effect.gen(function*() {
    const recorded = yield* Board.makeRecorded(Kanban)(kanban, { replica: "law" })
    const given: Array<Given> = []
    const adapter = recording(recorded.board.viewAdapter, given)
    viewing.made?.(adapter)
    const content: Array<string> = []
    const mounted = (events: (t: Driven, step: Step) => Effect.Effect<void, Play.StepError>) =>
      Effect.scoped(Effect.gen(function*() {
        const t = yield* TestBoard.mount(recorded, viewing.view(over(adapter)))
        const seen = Effect.sync(() => void content.push(markup(t.page.container)))
        yield* seen
        yield* events(t, (event) => Effect.andThen(event, seen))
      }))
    yield* mounted(first)
    yield* mounted(second)
    return { content, given }
  }).pipe(
    Effect.scoped,
    Effect.provide(
      Layer.mergeAll(TestHost.layer(), TestAnimationFrames.layer).pipe(Layer.provideMerge(TestClock.layer()))
    )
  )

const law = (viewing: Viewing) =>
  InteractionLaws.viewAdapterProxyLaw(runOf(viewing)).pipe(Effect.provide(Text.layerBuiltin))

/** A pointer's input in words: its sample by its count and time. */
const pointerOf = (g: Extract<Board.Input, { readonly sample: unknown }>): string =>
  `${g._tag} ${g.sample.seq} at ${g.sample.t} ms`

/** What a run gave the board, in words: a resize's width, a key, a pointer's sample by its count and time. */
const inputOf: (g: Given) => string = /*#__PURE__*/ Data.taggedEnum<ByTag<Given>>().$match({
  Resized: (g) => `resized to ${g.width}`,
  Key: (g) => g.key,
  Down: pointerOf,
  Move: pointerOf,
  Up: pointerOf,
  Cancel: pointerOf,
  Wheel: (g) => g._tag,
  Pinch: (g) => g._tag
})

/** What a content shows a reader in words: the zoom HUD's level, whether snap guides are drawn, the live region. */
const shownIn = (content: string): string => {
  const first = (pattern: RegExp) =>
    Option.getOrElse(Option.flatMap(String.match(pattern)(content), (m) => Option.fromUndefinedOr(m[1])), () => "")
  const guides = String.includes("data-ed-guide")(content) ? ", guides" : ""
  return `${first(/data-ed-zoom-level[^>]*>([^<]*)</)}${guides}: ${first(/role="status"[^>]*>([^<]*)</)}`
}

describe("viewAdapterProxyLaw (spec 04 §4.2 item 6, PAT-19)", () => {
  it.effect("holds for the board's view and its plugins: over a proxy or a copy it shows and sends the same", () =>
    Effect.gen(function*() {
      const r = yield* law(real)
      expect(r, r.message).toEqual({ law: "viewAdapterProxy", ok: true })
    }))

  it.effect("runs what it compares: the keys carry a column, the pointer a card, five hands move the camera", () =>
    Effect.gen(function*() {
      const run = yield* runOf(real)((adapter) => adapter).pipe(Effect.provide(Text.layerBuiltin))
      // Each view numbers its pointer's samples from 1 (its Model's count); the first moves come after 15 frames of
      // 16 ms, the second view's after 15 more. The minimap's press sets the camera itself: no input.
      const pointer = (ms: number) => [
        `Down 1 at ${ms} ms`,
        `Up 2 at ${ms} ms`,
        `Down 3 at ${ms} ms`,
        ...Array.map([4, 5, 6, 7], (seq) => `Move ${seq} at ${ms} ms`),
        `Up 8 at ${ms} ms`
      ]
      const inputs = [
        "resized to 640",
        ...["ArrowRight", "Space", "ArrowRight", "Space"],
        ...pointer(240),
        ...["Escape", "Wheel", "Pinch", "+", "-", "0"],
        ...pointer(480),
        "Escape"
      ]
      expect(Array.map(run.given, inputOf)).toEqual(inputs)
      // The wheel's 120 px is 2^0.24 = 1.181; the pinch makes it 1.771; + steps to 2 and the HUD's - to 1.5; the
      // minimap's press keeps the zoom, and 0 sets it back to 1.
      //
      // The region says what the board says, each key once a window (`A11y.WINDOW_MS`, 250 ms), the latest of a burst
      // as its window ends. At 0 the keys select Todo and pick it up, each said at once (the selection's key and the
      // drag's); the place and the drop wait in the drag's window, then the pointer's drag at 240 ms replaces them, the
      // docs card its press selects unsaid, as a drag says its own words. At 250 the drag's window ends: the drop of
      // the docs card, which the region keeps. Escape lets the selection go, which says nothing where presses don't
      // pin. From 480 the wheel's zoom is said at once and the others wait past the first view's end. The second view
      // hears only what is said once it is mounted: at 480 the drag's window is open again (from 250 to 500), so its
      // drop waits, said at 500.
      expect(Array.map(run.content, shownIn)).toEqual([
        "100%: ",
        "100%: ",
        "100%: Arrow keys choose a part. Space picks it up.",
        "100%: Todo selected. Space picks it up.",
        "100%, guides: Holding Todo. Arrow keys choose a place, Space drops, Escape cancels.",
        "100%, guides: Holding Todo. Arrow keys choose a place, Space drops, Escape cancels.",
        "100%: Holding Todo. Arrow keys choose a place, Space drops, Escape cancels.",
        "100%: Holding Todo. Arrow keys choose a place, Space drops, Escape cancels.",
        "100%: Holding Todo. Arrow keys choose a place, Space drops, Escape cancels.",
        "100%: Holding Todo. Arrow keys choose a place, Space drops, Escape cancels.",
        "100%: Write the docs dropped.",
        "100%: Write the docs dropped.",
        "100%: Couldn't copy the picture: this page has no clipboard.",
        "118%: Zoomed to 118%.",
        "177%: Zoomed to 118%.",
        "200%: Zoomed to 118%.",
        "150%: Zoomed to 118%.",
        "150%: Zoomed to 118%.",
        "100%: Zoomed to 118%.",
        // The second view, over the board as the first left it.
        "100%: ",
        "100%: ",
        "100%: ",
        "100%: Write the docs dropped.",
        "100%: Write the docs dropped."
      ])
    }))

  it.effect("rejects a view that finds its board in a WeakMap keyed by the adapter it was given (v1's `viewed`)", () =>
    Effect.gen(function*() {
      // Planted: the board keeps its reading of itself in a WeakMap keyed by the adapter it hands out, and the view
      // sends through the reading it finds under the adapter it was given. A proxy or a copy finds none, so its inputs
      // go nowhere: input 0 is the box's resize, which goes as it should, and the first key, input 1, is lost.
      const viewed = new WeakMap<object, Adapter>()
      const r = yield* law({
        made: (adapter) => void viewed.set(adapter, adapter),
        view: (given) =>
          real.view({
            ...given,
            dispatch: (input) =>
              Option.match(Option.fromUndefinedOr(viewed.get(given)), {
                onNone: () => Effect.void,
                onSome: (board) => board.dispatch(input)
              })
          })
      })
      expect([r.ok, r.message]).toEqual([
        false,
        "over a forwarding proxy, the view parts from its run over the adapter at input 1"
      ])
    }))

  it.effect("rejects a view that keeps state per adapter in a WeakMap: a second view over a new wrapper starts over", () =>
    Effect.gen(function*() {
      // Planted (v1's pointer count, kept in the Commands it memoized per adapter): the view numbers the pointer's
      // samples from a count in its own WeakMap, keyed by the adapter it was given. A second view over the adapter
      // counts on from the first's 8; one over a new proxy counts from 1 again. Input 19 is the second view's first.
      const counts = new WeakMap<object, { n: number }>()
      const r = yield* law({
        view: (given) => {
          const count = counts.get(given) ?? { n: 0 }
          counts.set(given, count)
          return real.view({
            ...given,
            dispatch: (input) =>
              given.dispatch("sample" in input ? { ...input, sample: { ...input.sample, seq: ++count.n } } : input)
          })
        }
      })
      expect([r.ok, r.message]).toEqual([
        false,
        "over a forwarding proxy, the view parts from its run over the adapter at input 19"
      ])
    }))

  it.effect("rejects a view that reads a field Board.ViewAdapter does not declare, though it draws the same", () =>
    Effect.gen(function*() {
      // Planted: the view words its label from the board's `width`, an option of the board's that the adapter does not
      // declare. No adapter here has one, so the view draws and sends the same over each: only the proxy sees it ask.
      const r = yield* law({
        view: (given) => {
          const width: unknown = Reflect.get(given, "width")
          return BoardView.make(given, {
            label: Predicate.isNumber(width) ? `Releases, ${width} px` : "Releases",
            plugins
          })
        }
      })
      expect([r.ok, r.message]).toEqual([false, "the view read width, which Board.ViewAdapter does not declare"])
    }))

  it.effect("fails a run that checks nothing: one that gives its view the adapter, never `over(adapter)`", () =>
    Effect.gen(function*() {
      const r = yield* InteractionLaws.viewAdapterProxyLaw(() => runOf(real)((adapter) => adapter)).pipe(
        Effect.provide(Text.layerBuiltin)
      )
      expect([r.ok, r.message]).toEqual([
        false,
        "the view read nothing through the proxy: a run gives its view `over(adapter)`"
      ])
    }))

  it.effect("fails a run that differs each time it runs, which nothing can be compared with", () =>
    Effect.gen(function*() {
      // Planted: a run that counts the runs in a content after its last event, the 24th.
      let runs = 0
      const r = yield* InteractionLaws.viewAdapterProxyLaw((over) =>
        Effect.map(runOf(real)(over), (run) => ({ ...run, content: [...run.content, `run ${++runs}`] }))
      ).pipe(Effect.provide(Text.layerBuiltin))
      expect([r.ok, r.message]).toEqual([
        false,
        "two runs over the adapter itself part at the content after event 24: no run compares"
      ])
    }))
})
