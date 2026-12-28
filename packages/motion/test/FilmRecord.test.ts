/**
 * `Film.record`'s order on a fake host (DESIGN-3 §15): for each frame, the frame shown, the contacts due on it
 * performed, then the page's time stepped to the frame's and the page captured. A page answers a press over the step,
 * so what it does with it is on the press's own frame. The order is the library's, so this holds for every host.
 *
 * The rules are the film's: a frame's time, the frame a time is first shown on and the one showing it once it has
 * come, and the input due on a frame (`Film.inputsOn`), which `record` and `perform` send exactly; a film runs through
 * every contact's frame, one at a line's very end too.
 */
import { expect, layer } from "@effect/vitest"
import * as Film from "@effect-diagram/motion/Film"
import * as HostTesting from "@effect-diagram/motion/HostTesting"
import * as Page from "@effect-diagram/motion/Page"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Script from "@effect-diagram/motion/Script"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Rational from "effect/Rational"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as TestClock from "effect/testing/TestClock"
import { dot, page, rest } from "./script-actor.ts"

const decodeContact = Schema.decodeUnknownEffect(Script.Contact)

const { $is: callIs, $match: matchCall } = /*#__PURE__*/ Data.taggedEnum<HostTesting.Call>()
const isPressed = /*#__PURE__*/ Data.taggedEnum<Script.ContactFact>().$is("Pressed")
/** A call that sends the page input: a move or a contact. */
const isInput = /*#__PURE__*/ Predicate.or(callIs("Move"), callIs("Perform"))

/** A call as a word and its frame or time: "show 3", "perform copy", "step 100", "capture 3". */
const said: (call: HostTesting.Call) => string = /*#__PURE__*/ matchCall({
  Hold: () => "hold",
  Release: () => "release",
  Show: (call) => `show ${call.frame}`,
  Capture: (call) => `capture ${call.frame}`,
  Step: (call) => `step ${Math.round(call.time)}`,
  Perform: (call) => `perform ${"part" in call.contact.fact ? call.contact.fact.part : call.contact.fact._tag}`,
  Move: () => "move"
})

layer(Page.layerOf(page))("Film.record", (it) => {
  it.effect("shows a frame, performs the contacts due on it, then steps the page's time to the frame's and captures", () =>
    Effect.gen(function*() {
      const line = yield* Script.plan(
        Script.make([
          Script.at(500, Script.Arrived.make({ on: "command" })),
          Script.at(1000, Script.Pressed.make({ part: "copy" }))
        ]),
        dot,
        { ...rest, x: 300, y: 200 }
      )
      expect(line.problems).toEqual([])
      const film = Film.make({ cast: [Film.cast(line, "dot")], width: 1280, height: 720 })
      const press = Option.getOrThrow(Array.findFirst(film.cues, (c) => isPressed(c.fact)))
      expect(press.frame).toBe(30)

      const host = yield* HostTesting.recorder()
      yield* Film.record(film).pipe(Stream.runDrain, Effect.provide(host.layer))
      const calls = Array.map(yield* host.calls, said)

      // The page's time is held first and let go last; every frame in between is shown, then stepped, then captured.
      const n = Film.length(film)
      expect([calls[0], calls[calls.length - 1]]).toEqual(["hold", "release"])
      const frames = Array.filter(calls, (c) => c !== "hold" && c !== "release" && !String.startsWith("perform")(c))
      expect(frames).toEqual(
        Array.flatMap(
          Array.range(0, n - 1),
          (i) => [`show ${i}`, `step ${Math.round((i * 1000) / 30)}`, `capture ${i}`]
        )
      )
      // The press goes after its frame is shown and before the page's time reaches it: the page answers it over the
      // step, on the press's own frame.
      const at = calls.indexOf("show 30")
      expect(calls.slice(at, at + 4)).toEqual(["show 30", "perform copy", "step 1000", "capture 30"])
    }).pipe(Effect.provideService(Script.FrameRate, Rational.makeUnsafe(30n, 1n))))

  it.effect("lasts until its last contact is due: a press on a line's very end, between two frames, is performed", () =>
    Effect.gen(function*() {
      // A line that ends on a press at 1010 ms: due on frame 31 (1033 ms), after frame 30, the one showing its end.
      const press = yield* Effect.orDie(decodeContact({
        fact: { _tag: "Pressed", part: "copy" },
        index: 0,
        time: 1010,
        frame: 31,
        force: 1
      }))
      const line: Film.Cast = {
        name: "dot",
        rate: Rational.makeUnsafe(30n, 1n),
        duration: Duration.millis(1010),
        moments: [],
        contacts: [press],
        spans: [],
        scene: () => Effect.succeed(Scene.empty(0, 0)),
        point: () => Effect.succeedNone
      }
      const film = Film.make({ cast: [line], width: 1280, height: 720 })
      expect(Film.length(film)).toBe(32)
      const host = yield* HostTesting.recorder()
      yield* Film.record(film).pipe(Stream.runDrain, Effect.provide(host.layer))
      const calls = Array.map(yield* host.calls, said)
      const at = calls.indexOf("show 31")
      expect(calls.slice(at, at + 5)).toEqual(["show 31", "perform copy", "step 1033", "capture 31", "release"])
    }))
})

const SIXTY = Rational.makeUnsafe(60n, 1n)

/** A contact of a hand-made line on the copy icon, made with the hand, on the first frame at or after its time. */
const contact = (fact: Script.ContactFact, index: number, time: number): Script.Contact => ({
  fact,
  index,
  time: Duration.millis(time),
  frame: Film.indexOf(SIXTY, time),
  point: { x: 620, y: 420 },
  with: "hand",
  force: 0
})

/**
 * A line at 60 fps that grips the copy icon at 500 ms and carries it, its hand 10 px further right every 100 ms, until
 * it lets go at 2066.36 ms: its very end, between frames 123 and 124.
 */
const carry: Film.Cast = {
  name: "carry",
  rate: SIXTY,
  duration: Duration.millis(2066.36),
  moments: [],
  contacts: [
    contact(Script.Held.make({ part: "copy" }), 0, 500),
    contact(Script.Dropped.make({ part: "copy" }), 1, 2066.36)
  ],
  spans: [],
  scene: () => Effect.succeed(Scene.empty(1280, 720)),
  point: (t, name) => Effect.succeed(name === "hand" ? Option.some({ x: 600 + t / 10, y: 400 }) : Option.none())
}

/** The input a host was sent: its moves and contacts, in order. */
const inputs = (calls: ReadonlyArray<HostTesting.Call>) => Array.filter(calls, isInput)

layer(Page.layerOf(page))("A film's input and frame rules", (it) => {
  it.effect("a release between two frames at a line's very end is sent on its frame: the film runs through it", () =>
    Effect.gen(function*() {
      expect(Array.map(carry.contacts, (c) => c.frame)).toEqual([30, 124])
      const film = Film.make({ cast: [carry], width: 1280, height: 720 })
      expect([Film.indexAt(SIXTY, 2066.36), Film.length(film)]).toEqual([123, 125])
      const host = yield* HostTesting.recorder()
      yield* Film.record(film).pipe(Stream.runDrain, Effect.provide(host.layer))
      const calls = Array.map(yield* host.calls, said)
      const at = calls.indexOf("show 124")
      expect(calls.slice(at, at + 5)).toEqual(["show 124", "move", "perform copy", "step 2067", "capture 124"])
    }))

  it.effect("sends on each frame what Film.inputsOn gives: the held part where its holder's hand is, then the contacts", () =>
    Effect.gen(function*() {
      const film = Film.make({ cast: [carry], width: 1280, height: 720 })
      const n = Film.length(film)
      const due = yield* Effect.forEach(Array.range(0, n - 1), (i) => Film.inputsOn(film, i), { concurrency: 1 })
      // Nothing is carried before the grip or on its own frame; from the next frame through the release's, the part
      // goes where the hand is then, before the frame's contacts.
      const carried = Array.flatMap(due, (d, i) => Option.match(d.move, { onNone: () => [], onSome: () => [i] }))
      expect([carried[0], carried[carried.length - 1], carried.length]).toEqual([31, 124, 94])
      expect(Option.flatMap(Option.fromNullishOr(due[31]), (d) => d.move)).toEqual(
        Option.some({ x: 600 + Duration.toMillis(Film.timeOf(SIXTY, 31)) / 10, y: 400 })
      )
      expect(Array.flatMap(due, (d, i) => Array.map(d.cues, (c) => [i, c.fact._tag]))).toEqual([
        [30, "Held"],
        [124, "Dropped"]
      ])
      // `record` and `perform` send exactly that, frame by frame.
      const sent = Array.flatMap(due, (d): Array<HostTesting.Call> => [
        ...Option.toArray(Option.map(d.move, (point): HostTesting.Call => ({ _tag: "Move", point }))),
        ...Array.map(d.cues, (cue): HostTesting.Call => ({ _tag: "Perform", contact: cue }))
      ])
      const recorded = yield* HostTesting.recorder()
      yield* Film.record(film).pipe(Stream.runDrain, Effect.provide(recorded.layer))
      expect(inputs(yield* recorded.calls)).toEqual(sent)
      const performed = yield* HostTesting.recorder()
      const fiber = yield* Effect.forkChild(Film.perform(film).pipe(Effect.provide(performed.layer)))
      yield* TestClock.adjust(Film.timeOf(SIXTY, n))
      yield* Fiber.join(fiber)
      expect(inputs(yield* performed.calls)).toEqual(sent)
    }))

  it.effect("gives a frame's time, the frame first showing a time, and the frame showing it once it has come", () =>
    Effect.gen(function*() {
      // Each from the rate's integers, to the nanosecond: frame 9000 at 30000/1001 is at 300.3 s exactly, and frame 1
      // at 33 366 667 ns, rounded once.
      const ntsc = Rational.makeUnsafe(30000n, 1001n)
      const late = Film.timeOf(ntsc, 9000)
      expect([Duration.equals(late, Duration.millis(300300)), Duration.toMillis(late)]).toEqual([true, 300300])
      expect(Duration.equals(Film.timeOf(ntsc, 1), Duration.nanos(33_366_667n))).toBe(true)
      expect([Film.indexOf(SIXTY, 500), Film.indexOf(SIXTY, 2066.36), Film.indexAt(SIXTY, 2066.36)]).toEqual([
        30,
        124,
        123
      ])
      // On a frame's own time, both rules give that frame.
      const t = Film.timeOf(SIXTY, 31)
      expect([Film.indexOf(SIXTY, t), Film.indexAt(SIXTY, t)]).toEqual([31, 31])
      // A planned line's contacts are on the frames the first rule gives, and a seek draws the frame the second gives.
      const line = yield* Script.plan(
        Script.make([Script.at(1010, Script.Pressed.make({ part: "copy" }))]),
        dot,
        { ...rest, x: 620, y: 400 }
      )
      const rate = Rational.makeUnsafe(30n, 1n)
      expect(Array.map(line.contacts, (c) => c.frame)).toEqual(
        Array.map(line.contacts, (c) => Film.indexOf(rate, c.time))
      )
      const film = Film.make({ cast: [Film.cast(line, "dot")], width: 1280, height: 720 })
      for (const time of [0, 10, 1000, 1010, 1033.4]) {
        expect((yield* Film.frame(film, time)).index).toBe(Film.indexAt(rate, time))
      }
    }).pipe(Effect.provideService(Script.FrameRate, Rational.makeUnsafe(30n, 1n))))
})
