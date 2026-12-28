/**
 * A line that grows while it plays, seen by its host, its readers and its page. The walker goes to a part in even steps
 * and a second has ten frames, so where it is on each frame, and when it lands, is worked out by hand. What is told at
 * rest is planned a frame later, and shown from the frame that was due as it was told.
 */
import * as Host from "@effect-diagram/motion/Host"
import * as Page from "@effect-diagram/motion/Page"
import * as Script from "@effect-diagram/motion/Script"
import { expect, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Data from "effect/Data"
import * as Deferred from "effect/Deferred"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as HashMap from "effect/HashMap"
import * as Metric from "effect/Metric"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as TestClock from "effect/testing/TestClock"
import { rounded } from "./boxes.ts"
import { at10, page, start, type State, through, to, walker } from "./walker.ts"

type Live = Script.Live<State, Script.Fact>

const press = (part: string) => Script.Pressed.make({ part })

/** To a part in this long, its hand 5 px to its right. */
const steady = (length: number) =>
  walker(through([{ share: 1, length, point: "hand" }]), {
    points: ({ x, y }) => Effect.succeed(HashMap.make(["hand", { x: x + 5, y }]))
  })

const nameOf = Data.taggedEnum<Script.ContactFact>().$match({
  Hovered: () => "over",
  Pressed: ({ part }) => `press ${part}`,
  Held: ({ part }) => `hold ${part}`,
  Dropped: ({ part }) => `drop ${part}`,
  Typed: () => "type",
  Scrolled: () => "scroll"
})

const cornerOf = ({ x, y }: { readonly x: number; readonly y: number }) => [rounded(x), rounded(y)] as const

/** The time from now on: the tests of a block share its clock. */
const sinceNow = Effect.map(Clock.currentTimeMillis, (began) => Effect.map(Clock.currentTimeMillis, (ms) => ms - began))

/** A live line on a host that writes down each thing it is asked: when, what, and where the walker is drawn by then. */
const hosted = (actor: Script.Actor<State>, fails?: "move") =>
  Effect.gen(function*() {
    const asked: Array<readonly [ms: number, what: string, at: ReturnType<typeof cornerOf>]> = []
    const contacts: Array<Script.Contact> = []
    const drawn: { by?: Live } = {}
    const time = yield* sinceNow
    const answer = (what: string) =>
      Effect.map(time, (ms) => {
        asked.push([ms, what, cornerOf(drawn.by === undefined ? start : SubscriptionRef.getUnsafe(drawn.by.current))])
      })
    const host = Host.Input.of({
      perform: (contact) => {
        contacts.push(contact)
        return answer(nameOf(contact.fact))
      },
      move: (point) =>
        Effect.andThen(
          answer(`move ${rounded(point.x)} ${rounded(point.y)}`),
          fails === undefined ? Effect.void : new Host.HostError({ operation: "move", reason: "no hands" })
        )
    })
    const live = yield* Effect.provideService(Script.live(actor, start), Host.Input, host)
    drawn.by = live
    return { asked, contacts, live }
  })

const tell = (live: Live, fact: Script.Fact) => Effect.forkChild(live.tell(fact), { startImmediately: true })

/** Tells it all of these at once, in order. */
const tellAll = (live: Live, ...facts: ReadonlyArray<Script.Fact>) =>
  Effect.forEach(facts, (fact) => tell(live, fact), { concurrency: 1, discard: true })

layer(Page.layerOf(page))("a live line's host", (it) => {
  it.effect("is asked for a contact on its frame, with the walker drawn there, on the line's own time", () =>
    Effect.scoped(Effect.gen(function*() {
      const { asked, contacts, live } = yield* hosted(steady(300))
      yield* tellAll(live, press("near"))
      yield* TestClock.adjust(1000)
      yield* tellAll(live, to("far"), press("near"))
      yield* TestClock.adjust(1000)
      // Told at 1,000, it is on its way from frame 10: at `far` on 13, and back on 16.
      expect(asked).toEqual([[300, "press near", [100, 20]], [1600, "press near", [100, 20]]])
      expect(Array.map(contacts, (c) => [c.frame, Duration.toMillis(c.time), c.index])).toEqual([[3, 300, 0], [
        16,
        1600,
        1
      ]])
    })).pipe(at10))

  it.effect("is told where a held part is carried on each frame, from after its grip until it is let go", () =>
    Effect.scoped(Effect.gen(function*() {
      const { asked, live } = yield* hosted(steady(200))
      yield* tellAll(live, Script.Held.make({ part: "near" }), to("far"), Script.Dropped.make({ part: "near" }))
      yield* TestClock.adjust(1000)
      expect(asked).toEqual([
        [200, "hold near", [0, 0]],
        [300, "move 205 110", [200, 110]],
        [400, "move 405 220", [400, 220]],
        [500, "move 405 220", [400, 220]],
        [600, "move 405 220", [400, 220]],
        [600, "drop near", [400, 220]]
      ])
    })).pipe(at10))

  it.effect("goes on being asked where it can't carry a part, each a Problem at the grip", () =>
    Effect.scoped(Effect.gen(function*() {
      const { asked, live } = yield* hosted(steady(200), "move")
      const problems = yield* Effect.forkChild(Stream.runCollect(Stream.take(live.problems, 2)), {
        startImmediately: true
      })
      yield* tellAll(live, to("far"), Script.Held.make({ part: "far" }), Script.Dropped.make({ part: "far" }))
      yield* TestClock.adjust(1000)
      expect(Array.map(asked, ([, what]) => what)).toEqual(["hold far", "move 405 220", "move 405 220", "drop far"])
      const told = Array.map(yield* Fiber.join(problems), (p) => [p.code, p.at, p.message])
      expect(told).toEqual(Array.replicate(["script/input", "/1", "The host's input failed: no hands."], 2))
    })).pipe(at10))

  it.effect("is not asked again for what it has done when a later fact is taken back, on that very frame", () =>
    Effect.scoped(Effect.gen(function*() {
      const { asked, live } = yield* hosted(steady(300))
      yield* tell(live, press("near"))
      const second = yield* tell(live, press("far"))
      yield* TestClock.adjust(300)
      yield* Fiber.interrupt(second)
      yield* TestClock.adjust(1000)
      expect(asked).toEqual([[300, "press near", [100, 20]]])
      // It stays where the next frame has it: a third of the way on.
      expect(cornerOf(yield* SubscriptionRef.get(live.current))).toEqual([200, 86.667])
    })).pipe(at10))
})

layer(Page.layerOf(page))("a live line's readers", (it) => {
  /** The frames a reader has that takes the first and then stops until `behind` more are drawn: each is its own x. */
  const readBy = (behind: number) =>
    Effect.scoped(Effect.gen(function*() {
      const live = yield* Script.live(walker(through([{ share: 1, length: 10_000 }])), start)
      const resumed = yield* Deferred.make<void>()
      const seen: Array<number> = []
      yield* Effect.forkChild(
        Stream.runForEach(live.frames, ({ x }) => {
          seen.push(Math.round(x))
          return Deferred.await(resumed)
        }),
        { startImmediately: true }
      )
      yield* tellAll(live, to("near"))
      yield* TestClock.adjust(100 * behind)
      expect(seen).toEqual([0])
      yield* Deferred.succeed(resumed, undefined)
      yield* TestClock.adjust(0)
      return seen
    })).pipe(at10)

  it.effect("have each frame drawn, however slow, until they are more than 64 behind", () =>
    Effect.gen(function*() {
      expect(yield* readBy(64)).toEqual([0, ...Array.range(1, 64)])
      expect(yield* readBy(70)).toEqual([0, ...Array.range(7, 70)])
    }))

  it.effect("are told of each landing as it is drawn, on the line's own frames", () =>
    Effect.scoped(Effect.gen(function*() {
      const live = yield* Script.live(walker(through([{ share: 1, length: 300, name: "there" }])), start)
      const landings: Array<readonly [ms: number, name: string, frame: number]> = []
      const time = yield* sinceNow
      yield* Effect.forkChild(
        Stream.runForEach(
          Stream.filter(live.moments, ({ name }) => name === "there"),
          ({ frame, name }) => Effect.map(time, (ms) => landings.push([ms, name, frame]))
        ),
        { startImmediately: true }
      )
      yield* tellAll(live, to("near"))
      yield* TestClock.adjust(300)
      // Told as it lands, it leaves on the next frame; told at 1,300, on the one due then.
      yield* tellAll(live, to("far"))
      yield* TestClock.adjust(1000)
      yield* tellAll(live, to("near"))
      yield* TestClock.adjust(1000)
      expect(landings).toEqual([[300, "there", 3], [700, "there", 7], [1600, "there", 16]])
    })).pipe(at10))
})

layer(Page.layerOf(page))("a live line", (it) => {
  it.effect("goes on from all it was told before a rest", () =>
    Effect.scoped(Effect.gen(function*() {
      const live = yield* Script.live(steady(300), start)
      yield* tellAll(live, Script.Posed.make({ name: "lit" }))
      yield* TestClock.adjust(5000)
      yield* tellAll(live, to("near"))
      yield* TestClock.adjust(5000)
      yield* tellAll(live, to("far"))
      yield* TestClock.adjust(5000)
      expect(yield* SubscriptionRef.get(live.current)).toEqual({ x: 400, y: 220, lamp: 1 })
    })).pipe(at10))

  it.effect("goes to where a part has moved to meanwhile, and stays where it is once it is there", () =>
    Effect.scoped(Effect.gen(function*() {
      const moved = (x: number) =>
        Page.snapshotOf({ near: { x, y: 20, width: 40, height: 10 } }, { x: 0, y: 0, width: 800, height: 450 })
      const reading = yield* SubscriptionRef.make(moved(100))
      const reads = Page.Page.of({ now: SubscriptionRef.get(reading), changes: SubscriptionRef.changes(reading) })
      const live = yield* Effect.provideService(Script.live(steady(300), start), Page.Page, reads)
      const there = yield* tell(live, to("near"))
      yield* TestClock.adjust(200)
      yield* SubscriptionRef.set(reading, moved(700))
      yield* TestClock.adjust(1000)
      // Planned again from frame 3, it has its 300 ms from there.
      expect([(yield* Fiber.join(there)).frame, cornerOf(yield* SubscriptionRef.get(live.current))]).toEqual([
        6,
        [700, 20]
      ])
      yield* SubscriptionRef.set(reading, moved(50))
      yield* TestClock.adjust(1000)
      expect(cornerOf(yield* SubscriptionRef.get(live.current))).toEqual([700, 20])
    })).pipe(at10))

  it.effect("measures how long each fact told takes to be drawn", () =>
    Effect.scoped(Effect.gen(function*() {
      const before = yield* Metric.value(Script.tellTime)
      const live = yield* Script.live(steady(300), start)
      yield* tellAll(live, to("near"), to("far"))
      yield* TestClock.adjust(1000)
      const after = yield* Metric.value(Script.tellTime)
      expect([after.count - before.count, after.sum - before.sum]).toEqual([2, 300 + 600])
    })).pipe(at10))
})
