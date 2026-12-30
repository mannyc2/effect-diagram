/**
 * What a board says aloud of what it does: a part selected or pinned, picked up by its body or by an end, the place its
 * drag shows, its drop, and a zoom. Said through the page's announcer (here a test's recorder), or, where the page gives
 * none, by the board's own, which its view hears of. Time is the TestClock's, from 0; words are written `words@ms`.
 *
 * On the talk of A, B and C (`talk.ts`) the first line, one, runs from A to B.
 */
import * as A11y from "@effect-diagram/board/A11y"
import type * as Board from "@effect-diagram/board/Board"
import * as DragTarget from "@effect-diagram/core/DragTarget"
import type * as Text from "@effect-diagram/text/Text"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Predicate from "effect/Predicate"
import type * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { measured } from "./fixtures.ts"
import { handOn } from "./hand.ts"
import { Talk } from "./talk.ts"

const ONE = "steps/a->b"
const { participants } = Talk.guide.example
/** Two lines from A to a person with no name and one back, no line with words of its own. */
const wordless: Talk = {
  participants: [{ id: "a", label: "A" }, { id: "b", label: "" }],
  steps: [{ from: "a", to: "b", text: "" }, { from: "a", to: "b", text: "" }, { from: "b", to: "a", text: "" }]
}

/**
 * The talk with its second line run from B back to A. A line's places are along the axis its lines' middles spread
 * further on: here down (100, 100 and 150 across; 100, 140 and 180 down), where the talk's own are across (100, 200 and
 * 150). So one, held at its middle (100, 100), has both its places straight below: before three, and after it.
 */
const down: Talk = {
  participants,
  steps: [{ from: "a", to: "b", text: "one" }, { from: "b", to: "a", text: "two" }, {
    from: "c",
    to: "a",
    text: "three"
  }]
}

/** What the board said, each as `words@ms`. */
const said = Effect.flatMap(A11y.AnnouncementLog, (log) => log.said).pipe(
  Effect.map((all) => Array.map(all, (a) => `${a.message}@${a.at}`))
)
/** The same without its times, once every window has ended. */
const words = (s: { readonly after: (ms: number) => Effect.Effect<void> }) =>
  Effect.gen(function*() {
    yield* s.after(1_000)
    return Array.map(yield* (yield* A11y.AnnouncementLog).said, (a) => a.message)
  })

/** A board at rest: what follows its camera, and says each zoom, runs by then. */
const session = (options?: Board.Options<Talk>, model: Talk = Talk.guide.example) =>
  Effect.tap(handOn(Talk, model, options), (s) => s.settle)

type Needs = A11y.AnnouncementLog | A11y.Announcer | Text.TextMetrics | Scope.Scope
const run = <A, E>(f: Effect.Effect<A, E, Needs>) =>
  f.pipe(Effect.scoped, Effect.provide(Layer.merge(measured, A11y.layerRecorder)))

describe("a board says of its selection", () => {
  it.effect("the part, and how Space takes it where it moves; nothing of the same part again, nor of none", () =>
    run(Effect.gen(function*() {
      const s = yield* session()
      for (const selection of [[ONE], [ONE], [], ["participants/c"]]) {
        yield* s.board.select(selection)
        yield* s.after(250)
      }
      expect(yield* said).toEqual(["one selected. Space picks it up.@0", "C selected. Space picks it up.@750"])
    })))

  it.effect("the part alone where it doesn't move", () =>
    run(Effect.gen(function*() {
      const s = yield* session({ target: DragTarget.make(Talk, { drag: (generated) => generated.stay }) })
      yield* s.board.select([ONE])
      expect(yield* said).toEqual(["one selected.@0"])
    })))

  it.effect("a pin set and let go, where presses pin", () =>
    run(Effect.gen(function*() {
      const s = yield* session({ pin: true })
      for (const selection of [[ONE], ["participants/c"], []]) {
        yield* s.board.select(selection)
        yield* s.after(250)
      }
      expect(yield* said).toEqual(["one, pinned.@0", "C, pinned.@250", "C, unpinned.@500"])
    })))
})

describe("a board says of a drag by the keys", () => {
  it.effect("how the part is held, the place shown and its drop, a word each 250 ms at most", () =>
    run(Effect.gen(function*() {
      const s = yield* session({}, down)
      yield* s.board.select([ONE])
      // In one burst, the selection and the hold are the first of their keys; of the rest the last alone is said.
      yield* s.key("Space")
      yield* s.key("ArrowDown")
      yield* s.key("Enter")
      yield* s.after(250)
      expect(yield* said).toEqual([
        "one selected. Space picks it up.@0",
        "Holding one. Arrow keys choose a place, Space drops, Escape cancels.@0",
        "one dropped.@250"
      ])
      expect(Array.map((yield* s.state).model.steps, (step) => step.text)).toEqual(["two", "one", "three"])
    })))

  it.effect("each place in the words of its move, and a part put back where nothing lands", () =>
    run(Effect.gen(function*() {
      const s = yield* session({}, down)
      yield* s.board.select([ONE])
      for (const key of ["Space", "ArrowDown", "ArrowDown", "Escape"] as const) {
        yield* s.after(250)
        yield* s.key(key)
      }
      expect(yield* said).toEqual([
        "one selected. Space picks it up.@0",
        "Holding one. Arrow keys choose a place, Space drops, Escape cancels.@250",
        "Put one before three@500",
        "Put one after three@750",
        "one put back.@1000"
      ])
    })))

  it.effect("whom a line held by its start would start from", () =>
    run(Effect.gen(function*() {
      const s = yield* session()
      yield* s.board.select([ONE])
      yield* s.after(250)
      yield* s.key("Space", true)
      yield* s.after(250)
      yield* s.key("ArrowRight")
      yield* s.after(250)
      yield* s.key("Enter")
      expect(Array.drop(yield* said, 2)).toEqual(["Connect one from B@500", "one dropped.@750"])
      expect((yield* s.state).model.steps[0]).toEqual({ from: "b", to: "b", text: "one" })
    })))

  it.effect("a line taken by its start, then by its end, and what its end reaches", () =>
    run(Effect.gen(function*() {
      const s = yield* session()
      yield* s.board.select([ONE])
      for (const [key, shift] of [["Space", true], ["Space", true], ["ArrowRight", false], ["Enter", false]] as const) {
        yield* s.after(250)
        yield* s.key(key, shift)
      }
      const drops = "Space drops, Escape cancels."
      expect(yield* said).toEqual([
        "one selected. Space picks it up.@0",
        `Holding one by its start. Arrow keys choose where it starts, Shift+Space takes its end, ${drops}@250`,
        // The start is let go for the end, and nothing is said of that.
        `Holding one by its end. Arrow keys choose where it ends, Shift+Space takes its start, ${drops}@500`,
        "Connect one to C@750",
        "one dropped.@1000"
      ])
      expect((yield* s.state).model.steps[0]).toEqual({ from: "a", to: "c", text: "one" })
    })))
})

describe("a board names a line with no words of its own", () => {
  it.effect("by the ends it joins, an end by its words or else its id, as a sentence begins", () =>
    run(Effect.gen(function*() {
      const s = yield* session({ pin: true }, wordless)
      yield* s.board.select([ONE])
      yield* s.board.select([])
      expect(yield* words(s)).toEqual(["The line from A to b, pinned.", "The line from A to b, unpinned."])
    })))

  it.effect("and in the middle of one", () =>
    run(Effect.gen(function*() {
      const s = yield* session({}, wordless)
      // The second of two lines that join the same people.
      yield* s.board.select([`${ONE}#2`])
      yield* s.after(250)
      yield* s.key("Space")
      expect(yield* words(s)).toEqual([
        "The line from A to b selected. Space picks it up.",
        "Holding the line from A to b. Arrow keys choose a place, Space drops, Escape cancels."
      ])
    })))
})

describe("a board says of its camera", () => {
  it.effect("each zoom in whole percent, the latest of a burst, apart from the words of the selection", () =>
    run(Effect.gen(function*() {
      const s = yield* session()
      yield* s.key("+")
      yield* s.key("+")
      yield* s.board.select([ONE])
      yield* s.after(250)
      yield* s.after(250)
      yield* s.key("0")
      expect(yield* said).toEqual([
        "Zoomed to 150%.@0",
        "one selected. Space picks it up.@0",
        "Zoomed to 200%.@250",
        "Zoomed to 100%.@500"
      ])
    })))

  it.effect("a zoom the page sets too, but none that rounds to the one said last, and no pan", () =>
    run(Effect.gen(function*() {
      const s = yield* session()
      for (const move of [{ zoom: 1.256 }, { zoom: 1.264 }, { x: 40, y: 30 }, { zoom: 0.5 }]) {
        yield* SubscriptionRef.update(s.board.camera, (camera) => ({ ...camera, ...move }))
        yield* s.after(250)
      }
      expect(yield* said).toEqual(["Zoomed to 126%.@0", "Zoomed to 50%.@750"])
    })))
})

describe("a board on a page that gives no announcer", () => {
  it.effect("tells its view each thing it says from then on, throttled the same", () =>
    Effect.gen(function*() {
      const s = yield* handOn(Talk, { participants, steps: [] })
      yield* s.board.select(["participants/a"])
      yield* s.after(250)
      const heard: Array<string> = []
      const isAnnouncement = (u: unknown): u is A11y.Announcement =>
        Predicate.hasProperty(u, "message") && Predicate.hasProperty(u, "level")
      yield* Effect.forkScoped(
        Stream.runForEach(s.board.viewAdapter.changes, (u) =>
          Effect.sync(() => isAnnouncement(u) ? void heard.push(`${u.message}@${u.at}`) : undefined)),
        { startImmediately: true }
      )
      yield* s.settle
      expect(heard).toEqual([])
      yield* s.board.select(["participants/b"])
      yield* s.board.select(["participants/c"])
      yield* s.after(250)
      expect(heard).toEqual(["B selected. Space picks it up.@250", "C selected. Space picks it up.@500"])
    }).pipe(Effect.scoped, Effect.provide(measured)))

  it.effect("tells its view nothing where the page speaks for it", () =>
    run(Effect.gen(function*() {
      const s = yield* session()
      const heard: Array<unknown> = []
      yield* Effect.forkScoped(
        Stream.runForEach(s.board.viewAdapter.changes, (u) => Effect.sync(() => void heard.push(u))),
        { startImmediately: true }
      )
      yield* s.board.select([ONE])
      yield* s.after(250)
      expect(heard.length).toBeGreaterThan(0)
      expect(Array.filter(heard, (u) => Predicate.hasProperty(u, "message"))).toEqual([])
      expect((yield* said).length).toBe(1)
    })))
})
