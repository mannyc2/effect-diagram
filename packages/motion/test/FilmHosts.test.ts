/**
 * A film on a host: what the host is asked, in which order and when on the `Clock`, what a film does when a host fails
 * or its reader stops, and what is sent of a part that is held. The host here writes down each thing it is asked with
 * the time it was asked at.
 */
import * as Film from "@effect-diagram/motion/Film"
import * as Host from "@effect-diagram/motion/Host"
import * as HostTesting from "@effect-diagram/motion/HostTesting"
import * as Page from "@effect-diagram/motion/Page"
import * as Script from "@effect-diagram/motion/Script"
import * as View from "@effect-diagram/motion/View"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Data from "effect/Data"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Rational from "effect/Rational"
import * as Result from "effect/Result"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as TestClock from "effect/testing/TestClock"
import { at10, page } from "./walker.ts"

const THREE = Rational.makeUnsafe(3n, 1n)
const TEN = Rational.makeUnsafe(10n, 1n)

const partOf = (fact: Script.ContactFact) => "part" in fact ? fact.part : fact.to

/**
 * A host that takes `takes` ms to show a frame, fails what `fails` names, and answers a capture with the frame's number.
 */
const hostOf = (options?: { readonly takes?: number; readonly fails?: string; readonly input?: boolean }) => {
  const calls: Array<string> = []
  const asked = (operation: Host.HostError["operation"], what: string = operation, takes = 0) =>
    Effect.gen(function*() {
      calls.push(`${yield* Clock.currentTimeMillis}: ${what}`)
      if (options?.fails === what) return yield* new Host.HostError({ operation, reason: "the page is gone" })
      yield* Effect.sleep(takes)
    })
  const layer = Layer.mergeAll(
    Layer.succeed(Host.Screen, Host.Screen.of({ show: (f) => asked("show", `show ${f.index}`, options?.takes) })),
    Layer.succeed(
      Host.PageClock,
      Host.PageClock.of({
        hold: asked("hold"),
        step: (to) => asked("step", `step ${Math.round(Duration.toMillis(to))}`),
        release: asked("release")
      })
    ),
    Layer.succeed(
      Host.Capture,
      Host.Capture.of({ capture: (f) => Effect.as(asked("capture", `capture ${f.index}`), Uint8Array.of(f.index)) })
    )
  )
  const input = Layer.succeed(
    Host.Input,
    Host.Input.of({
      perform: (c) => asked("perform", `press ${partOf(c.fact)}`),
      move: ({ x, y }) => asked("move", `move ${x} ${y}`)
    })
  )
  return { calls, layer: options?.input === false ? layer : Layer.merge(layer, input) }
}

const contact = (frame: number, fact: Script.ContactFact, options?: Partial<Script.Contact>): Script.Contact => ({
  fact,
  index: 0,
  time: Duration.zero,
  frame: Script.Frame.make(frame),
  force: 0,
  ...options
})
const press = (frame: number, part: string) => contact(frame, Script.Pressed.make({ part }))

/** An actor `ms` long that draws nothing. */
const actor = (ms: number, contacts: ReadonlyArray<Script.Contact> = [], options?: Partial<Film.Cast>): Film.Cast => ({
  name: "actor",
  duration: Duration.millis(ms),
  moments: [],
  contacts,
  spans: [],
  scene: () => Effect.succeed(Scene.empty(0, 0)),
  point: () => Effect.succeedNone,
  ...options
})
const film = (rate: Rational.Rational, ...cast: ReadonlyArray<Film.Cast>) =>
  Film.make({ cast, width: 400, height: 200, rate })

describe("a film performed", () => {
  it.effect("shows each frame when it is due, to the nearest whole ms from when it began, its contacts after it", () =>
    Effect.gen(function*() {
      const { calls, layer } = hostOf()
      yield* TestClock.adjust(50)
      const played = film(THREE, actor(1000, [press(2, "copy"), press(2, "play")]))
      const fiber = yield* Effect.forkChild(Film.perform(played).pipe(Effect.provide(layer)))
      yield* TestClock.adjust(333)
      expect(calls).toEqual(["50: show 0", "383: show 1"])
      yield* TestClock.adjust(667)
      expect(Array.drop(calls, 2)).toEqual(["717: show 2", "717: press copy", "717: press play", "1050: show 3"])
      yield* Fiber.join(fiber)
    }))

  it.effect("leaves out no frame on a slow host: one that is late is shown at once", () =>
    Effect.gen(function*() {
      const { calls, layer } = hostOf({ takes: 150 })
      const played = film(TEN, actor(500, [press(1, "copy")]))
      yield* Effect.forkChild(Film.perform(played).pipe(Effect.provide(layer)))
      yield* TestClock.adjust(2000)
      expect(calls).toEqual([
        "0: show 0",
        "150: show 1",
        "300: press copy",
        "300: show 2",
        "450: show 3",
        "600: show 4",
        "750: show 5"
      ])
    }))

  it.effect("performs nothing on a host that takes no input, and plays all the same", () =>
    Effect.gen(function*() {
      const { calls, layer } = hostOf({ input: false })
      const played = film(TEN, actor(100, [press(1, "copy")]))
      const fiber = yield* Effect.forkChild(Film.perform(played).pipe(Effect.provide(layer)))
      yield* TestClock.adjust(100)
      yield* Fiber.join(fiber)
      expect(calls).toEqual(["0: show 0", "100: show 1"])
    }))

  it.effect("ends where its host fails, with what the host says", () =>
    Effect.gen(function*() {
      for (const [fails, asked] of [["show 1", 2], ["press copy", 3]] as const) {
        const { calls, layer } = hostOf({ fails })
        const played = film(TEN, actor(300, [press(1, "copy")]))
        const fiber = yield* Effect.forkChild(Effect.flip(Film.perform(played).pipe(Effect.provide(layer))))
        yield* TestClock.adjust(1000)
        expect((yield* Fiber.join(fiber)).reason).toBe("the page is gone")
        const last = Option.map(Array.last(calls), (c) => String.split(c, ": ")[1])
        expect([calls.length, last]).toEqual([asked, Option.some(fails)])
      }
    }))
})

describe("a film recorded", () => {
  const recorded = film(THREE, actor(700, [press(1, "copy")]))
  const whole = [
    "hold",
    ...["show 0", "step 0", "capture 0"],
    ...["show 1", "press copy", "step 333", "capture 1"],
    ...["show 2", "step 667", "capture 2"],
    "release"
  ]
  /** What a host is asked while a film is recorded on it, and how the recording ends. */
  const record = (options?: Parameters<typeof hostOf>[0], frames = Infinity) =>
    Effect.gen(function*() {
      const { calls, layer } = hostOf(options)
      const taken = Film.record(recorded).pipe(Stream.take(frames), Stream.runCollect, Effect.provide(layer))
      return { ended: yield* Effect.result(taken), asked: Array.map(calls, String.split(": ")) }
    })

  it.effect("is each frame with what the host captured of it, taken as fast as the host answers", () =>
    Effect.gen(function*() {
      const { asked, ended } = yield* record()
      const frames = Array.map(Result.getOrThrow(ended), ({ frame, image }) => [
        frame.index,
        Math.round(Duration.toMillis(frame.time)),
        ...image
      ])
      expect(frames).toEqual([[0, 0, 0], [1, 333, 1], [2, 667, 2]])
      // No time goes by on the `Clock`: only the page's own is stepped.
      expect(asked).toEqual(Array.map(whole, (what) => ["0", what]))
    }))

  it.effect("lets the page's time go when its reader stops early", () =>
    Effect.gen(function*() {
      const { asked, ended } = yield* record(undefined, 2)
      expect(Result.getOrThrow(ended).length).toBe(2)
      expect(Array.map(asked, ([, what]) => what)).toEqual([...Array.take(whole, 8), "release"])
    }))

  const failing: ReadonlyArray<readonly [fails: string, asked: ReadonlyArray<string>]> = [
    ["hold", ["hold"]],
    ["show 1", [...Array.take(whole, 5), "release"]],
    ["press copy", [...Array.take(whole, 6), "release"]],
    ["step 333", [...Array.take(whole, 7), "release"]],
    ["capture 1", [...Array.take(whole, 8), "release"]]
  ]
  for (const [fails, expected] of failing) {
    it.effect(`fails with its host at "${fails}", and lets go of the page's time where it holds it`, () =>
      Effect.gen(function*() {
        const { asked, ended } = yield* record({ fails })
        const [operation] = fails === "press copy" ? ["perform"] : String.split(fails, " ")
        expect(Result.isFailure(ended) ? ended.failure.message : "").toBe(
          `the host's ${operation} failed: the page is gone`
        )
        expect(Array.map(asked, ([, what]) => what)).toEqual(expected)
      }))
  }

  it.effect("is whole though the page's time can't be let go", () =>
    Effect.gen(function*() {
      const { ended } = yield* record({ fails: "release" })
      expect(Result.getOrThrow(ended).length).toBe(3)
    }))
})

describe("a part that is held", () => {
  const held = (part: string) => Script.Held.make({ part })
  const dropped = (part: string) => Script.Dropped.make({ part })
  const grip = { x: 7, y: 9 }
  /** A holder whose hand is `t` px along and `down` px down at `t` ms, and that has no other point. */
  const hand = (name: string, down: number, ...contacts: ReadonlyArray<Script.Contact>) =>
    actor(500, contacts, {
      name,
      point: (t, point) => Effect.succeed(point === "hand" ? Option.some({ x: t, y: down }) : Option.none())
    })
  const moves = (...cast: ReadonlyArray<Film.Cast>) => {
    const f = film(TEN, ...cast)
    return Effect.map(
      Effect.forEach(Array.range(0, 5), (i) => Film.inputsOn(f, i), { concurrency: 1 }),
      Array.map(({ move }) => Option.getOrUndefined(move))
    )
  }

  it.effect("goes with its own holder's hand from the frame after its grip through its release's, then with the next's", () =>
    Effect.gen(function*() {
      const first = hand(
        "a",
        10,
        contact(0, held("cup"), { with: "hand" }),
        contact(2, dropped("cup"), { with: "hand" })
      )
      const second = hand("b", 20, contact(3, held("jug"), { with: "hand" }))
      expect(yield* moves(first, second)).toEqual([
        undefined,
        { x: 100, y: 10 },
        { x: 200, y: 10 },
        undefined,
        { x: 400, y: 20 },
        { x: 500, y: 20 }
      ])
    }))

  it.effect("stays where it was gripped where its holder names no point, or has none of the name, and else goes nowhere", () =>
    Effect.gen(function*() {
      const still = [undefined, undefined, undefined, undefined, grip, grip]
      expect(yield* moves(hand("a", 10, contact(3, held("cup"), { point: grip })))).toEqual(still)
      expect(yield* moves(hand("a", 10, contact(3, held("cup"), { point: grip, with: "foot" })))).toEqual(still)
      expect(yield* moves(hand("a", 10, contact(3, held("cup"), { with: "foot" })))).toEqual(
        Array.map(still, () => undefined)
      )
    }))

  it.effect("goes on where another part is pressed meanwhile", () =>
    Effect.gen(function*() {
      const seen = yield* moves(hand("a", 10, contact(1, held("cup"), { with: "hand" }), press(2, "copy")))
      expect(Array.drop(seen, 2)).toEqual([{ x: 200, y: 10 }, { x: 300, y: 10 }, { x: 400, y: 10 }, { x: 500, y: 10 }])
    }))
})

describe("what a host offers", () => {
  const input = Layer.succeed(Host.Input, Host.Input.of({ perform: () => Effect.void, move: () => Effect.void }))
  const pageClock = Layer.succeed(
    Host.PageClock,
    Host.PageClock.of({ hold: Effect.void, step: () => Effect.void, release: Effect.void })
  )
  const capture = Layer.succeed(Host.Capture, Host.Capture.of({ capture: () => Effect.succeed(new Uint8Array()) }))
  const changes = Layer.succeed(Host.Changes, Host.Changes.of({ next: () => Effect.succeed(Duration.zero) }))
  const nothing: Host.Offers = { input: false, pageClock: false, capture: false, changes: false }
  const layers: ReadonlyArray<readonly [string, Layer.Layer<never>, Partial<Host.Offers>]> = [
    ["nothing but its screen", Layer.empty, {}],
    ["input", Layer.effectDiscard(Effect.void).pipe(Layer.provideMerge(input)), { input: true }],
    ["a page clock", Layer.effectDiscard(Effect.void).pipe(Layer.provideMerge(pageClock)), { pageClock: true }],
    ["capture", Layer.effectDiscard(Effect.void).pipe(Layer.provideMerge(capture)), { capture: true }],
    ["changes", Layer.effectDiscard(Effect.void).pipe(Layer.provideMerge(changes)), { changes: true }]
  ]
  for (const [name, layer, offers] of layers) {
    it.effect(`is told: ${name}`, () =>
      Effect.gen(function*() {
        expect(yield* Host.offers.pipe(Effect.provide(layer))).toEqual({ ...nothing, ...offers })
      }))
  }
})

describe("a host that records", () => {
  const { $is: isCall } = Data.taggedEnum<HostTesting.Call>()
  const all = { input: true, pageClock: true, capture: true, changes: false }

  it.effect("tells each frame it is shown with its time and how far the page is scrolled", () =>
    Effect.gen(function*() {
      // The page goes down 220 px to `far` in the second before it is there.
      const scroll = yield* Script.plan(
        Script.make([Script.at(1000, Script.Scrolled.make({ to: "far" }))]),
        View.scroller({ pace: { base: 0, speed: 220, curve: "linear" } }),
        View.top
      )
      const f = Film.make({ cast: [], width: 400, height: 200, scroll, rate: Rational.makeUnsafe(4n, 1n) })
      const host = yield* HostTesting.recorder()
      yield* Film.record(f).pipe(Stream.runDrain, Effect.provide(host.layer))
      const shows = Array.filter(yield* host.calls, isCall("Show"))
      expect(Array.map(shows, (c) => [c.frame, c.time, Number.round(c.scroll, 1)])).toEqual([
        [0, 0, 0],
        [1, 250, 55],
        [2, 500, 110],
        [3, 750, 165],
        [4, 1000, 220]
      ])
    }).pipe(at10, Effect.provide(Page.layerOf(page))))

  it.effect("offers all but changes, and none of what it is told to leave out", () =>
    Effect.gen(function*() {
      const offers = (options?: HostTesting.FakeOptions) =>
        Effect.flatMap(HostTesting.recorder(options), (host) => Host.offers.pipe(Effect.provide(host.layer)))
      expect(yield* offers()).toEqual(all)
      expect(yield* offers({ input: false })).toEqual({ ...all, input: false })
      expect(yield* offers({ pageClock: false })).toEqual({ ...all, pageClock: false })
      expect(yield* offers({ capture: false })).toEqual({ ...all, capture: false })
    }))
})
