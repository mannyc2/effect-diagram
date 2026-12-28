/**
 * A live line (DESIGN-3 §15, §16) on the `TestClock`: a told fact's `tell` completes on its moment's frame; a live line
 * told a script's facts, each before its move leaves, draws the film's frames (the law "live is film"); and a fact
 * taken back, its `tell` interrupted mid-move, is planned again from the frame drawn next, which is the film's own.
 */
import * as Problem from "@effect-diagram/doc/Problem"
import * as Host from "@effect-diagram/motion/Host"
import * as Mix from "@effect-diagram/motion/Mix"
import * as Move from "@effect-diagram/motion/Move"
import * as Page from "@effect-diagram/motion/Page"
import * as Script from "@effect-diagram/motion/Script"
import { expect, layer } from "@effect/vitest"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as HashMap from "effect/HashMap"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Ref from "effect/Ref"
import * as Schema from "effect/Schema"
import * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as TestClock from "effect/testing/TestClock"
import { blinking, dot, page, rest, State } from "./script-actor.ts"

const same = Schema.toEquivalence(State)
const frameTime = (i: number) => (i * 1000) / 60

/** Collects the frames drawn from now: the collector subscribed before the first is drawn. */
const collect = <S>(live: Script.Live<S, Script.Fact>, n: number) =>
  Effect.gen(function*() {
    const fiber = yield* Effect.forkChild(Stream.runCollect(Stream.take(live.frames, n)))
    yield* Effect.yieldNow
    return fiber
  })

/** A fact's own moment in a line: the one its time would pin (the test actor's `align`), else its move's last. */
const ownTime = (line: Script.Line<State>, k: number, fact: Script.Fact): number => {
  const mine = Array.filter(line.moments, (m) => m.fact === k)
  const name = dot.align === undefined ? Option.none<string>() : dot.align(fact)
  const own = Option.orElse(
    Option.flatMap(name, (n) => Array.findFirst(mine, (m) => m.name === n)),
    () => Array.last(mine)
  )
  return Option.match(own, { onNone: () => 0, onSome: (m) => Duration.toMillis(m.time) })
}

/** The codes of the Problems a live line finds, as they come. */
const problemsOf = <S>(live: Script.Live<S, Script.Fact>) =>
  Effect.gen(function*() {
    const seen = yield* Ref.make<ReadonlyArray<Problem.Problem>>([])
    yield* Effect.forkChild(Stream.runForEach(live.problems, (p) => Ref.update(seen, Array.append(p))))
    yield* Effect.yieldNow
    return seen
  })

// The press: a windup of 160 ms (80 at least), then the contact in 90 (60 at least): 250 ms, or 140 squeezed.
const press = Script.Pressed.make({ part: "copy" })

layer(Page.layerOf(page))("Script.live", (it) => {
  it.effect("a tell completes on its contact's frame, with the film's moment", () =>
    Effect.scoped(Effect.gen(function*() {
      const arrive = Script.Arrived.make({ on: "headline" })
      const press = Script.Pressed.make({ part: "copy", id: "call-1" })
      const film = yield* Script.plan(Script.make([Script.after(arrive), Script.after(press)]), dot, rest)
      const contact = Option.getOrThrow(Array.head(film.contacts))
      const live = yield* Script.live(dot, rest)
      yield* Effect.forkChild(live.tell(arrive))
      const pressed = yield* Effect.forkChild(
        Effect.zipWith(live.tell(press), Clock.currentTimeMillis, (moment, now) => ({ moment, now }))
      )
      yield* TestClock.adjust(Duration.toMillis(film.duration) + 100)
      const { moment, now } = yield* Fiber.join(pressed)
      expect(moment.name).toBe("contact")
      expect(moment.id).toBe("call-1")
      expect(moment.frame).toBe(contact.frame)
      expect(now).toBe(Math.round(frameTime(contact.frame)))
      expect(same(yield* SubscriptionRef.get(live.current), yield* film.at(film.duration))).toBe(true)
    })))

  it.effect("live is film: facts told before their moves leave draw the film's frames", () =>
    Effect.gen(function*() {
      const facts = Schema.Union([
        Schema.Struct({ _tag: Schema.tag("Arrived"), on: Schema.Literals(["headline", "copy", "command", "play"]) }),
        Schema.Struct({ _tag: Schema.tag("Pressed"), part: Schema.Literals(["copy", "play"]) }),
        Schema.Struct({ _tag: Schema.tag("Posed"), name: Schema.Literals(["rest", "happy", "wince"]) })
      ])
      const share = Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 1 }))
      const scripts = Arbitrary.all([
        Arbitrary.array(Arbitrary.schema(facts), { minLength: 1, maxLength: 5 }),
        Arbitrary.array(Arbitrary.schema(share), { minLength: 5, maxLength: 5 })
      ])
      const result = yield* Arbitrary.checkEffect(scripts, ([told, shares]) =>
        Effect.scoped(Effect.gen(function*() {
          const film = yield* Script.plan(Script.make(Array.map(told, Script.after)), blinking, rest)
          const n = Math.ceil((Duration.toMillis(film.duration) * 60) / 1000 - 1e-9) + 1
          const start = yield* Clock.currentTimeMillis
          const live = yield* Script.live(blinking, rest)
          const seen = yield* collect(live, n)
          // Fact k is told a share of the way from when fact k − 1 was to 50 ms before fact k − 1's own moment.
          let when = 0
          for (const [k, fact] of told.entries()) {
            const before = k === 0 ? 0 : ownTime(film, k - 1, Option.getOrThrow(Array.get(told, k - 1))) - 50
            when = Math.max(when, when + (before - when) * (shares[k] ?? 0))
            const now = (yield* Clock.currentTimeMillis) - start
            if (when > now) yield* TestClock.adjust(when - now)
            yield* Effect.forkChild(live.tell(fact))
          }
          yield* TestClock.adjust(Duration.toMillis(film.duration) + 200)
          const frames = yield* Fiber.join(seen)
          const want = yield* Effect.forEach(Array.range(0, n - 1), (i) => film.at(frameTime(i)), { concurrency: 1 })
          return frames.length === n && Array.every(frames, (s, i) => {
            const w = want[i]
            return w !== undefined && same(s, w)
          })
        })), { runs: 20, seed: 11 })
      expect(result._tag).toBe("Passed")
    }))

  it.effect("a fact taken back mid-move is planned again from the next frame, the film's own", () =>
    Effect.scoped(Effect.gen(function*() {
      const there = Script.Arrived.make({ on: "play" })
      const elsewhere = Script.Arrived.make({ on: "headline" })
      const film = yield* Script.plan(Script.make([Script.after(there)]), dot, rest)
      const live = yield* Script.live(dot, rest)
      const drawn = yield* Ref.make<ReadonlyArray<State>>([])
      yield* Effect.forkChild(Stream.runForEach(live.frames, (s) => Ref.update(drawn, Array.append(s))))
      yield* Effect.yieldNow
      const going = yield* Effect.forkChild(live.tell(there))
      const half = Duration.toMillis(film.duration) / 2
      yield* TestClock.adjust(half)
      yield* Fiber.interrupt(going)
      const landed = yield* Effect.forkChild(live.tell(elsewhere))
      yield* TestClock.adjust(4000)
      expect((yield* Fiber.join(landed)).name).toBe("touchdown")
      const frames = yield* Ref.get(drawn)
      const kept = Math.ceil((half * 60) / 1000)
      const want = yield* Effect.forEach(Array.range(0, kept), (i) => film.at(frameTime(i)), { concurrency: 1 })
      expect(Array.every(want, (w, i) => {
        const f = frames[i]
        return f !== undefined && same(f, w)
      })).toBe(true)
      const end = yield* SubscriptionRef.get(live.current)
      expect([end.x, end.y]).toEqual([300, 200])
    })))

  it.effect("a fact told and taken back within one frame is never played", () =>
    Effect.scoped(Effect.gen(function*() {
      const live = yield* Script.live(dot, rest)
      yield* TestClock.adjust(100)
      const going = yield* Effect.forkChild(live.tell(Script.Arrived.make({ on: "play" })))
      yield* Effect.yieldNow
      yield* TestClock.adjust(2)
      yield* Fiber.interrupt(going)
      yield* TestClock.adjust(5000)
      expect(yield* SubscriptionRef.get(live.current)).toEqual(rest)
    })))

  it.effect("a fact still waiting to be planned when its line closes is told so", () =>
    Effect.gen(function*() {
      const scope = yield* Scope.make()
      const live = yield* Scope.provide(Script.live(dot, rest), scope)
      yield* TestClock.adjust(100)
      const told = yield* Effect.forkChild(Effect.flip(live.tell(Script.Arrived.make({ on: "play" }))))
      yield* Effect.yieldNow
      yield* TestClock.adjust(2)
      yield* Scope.close(scope, Exit.void)
      yield* TestClock.adjust(1000)
      const answer = told.pollUnsafe()
      yield* Fiber.interrupt(told)
      expect(answer).toEqual(Exit.succeed(new Script.LiveError({ reason: "the line closed" })))
    }))

  it.effect("facts told together that can't happen each say why", () =>
    Effect.scoped(Effect.gen(function*() {
      const live = yield* Script.live(dot, rest)
      const told = yield* Effect.forEach(
        ["nowhere", "gone"],
        (on) => Effect.forkChild(Effect.flip(live.tell(Script.Arrived.make({ on })))),
        { concurrency: 1 }
      )
      yield* TestClock.adjust(1000)
      const why = yield* Effect.forEach(told, Fiber.join, { concurrency: 1 })
      expect(Array.map(why, (error) => error.message)).toEqual([
        "The page has no part \"nowhere\".",
        "The page has no part \"gone\"."
      ])
    })))

  it.effect("a line whose actor died says why to every fact, waiting, waiting for room, or told later", () =>
    Effect.scoped(Effect.gen(function*() {
      const live = yield* Script.live({ ...dot, manner: () => Effect.die("no such hop") }, rest)
      const tell = Effect.exit(Effect.flip(live.tell(Script.Arrived.make({ on: "play" }))))
      const told = yield* Effect.forEach(Array.range(1, 300), () => Effect.forkChild(tell), { concurrency: 1 })
      yield* TestClock.adjust(1000)
      const later = yield* Effect.forkChild(tell)
      yield* TestClock.adjust(1000)
      const answers = Array.map([...told, later], (fiber) => fiber.pollUnsafe())
      yield* Effect.forEach([...told, later], (fiber) => Effect.forkDetach(Fiber.interrupt(fiber)), { concurrency: 1 })
      const why = Array.map(
        answers,
        (a) => a !== undefined && Exit.isSuccess(a) && Exit.isSuccess(a.value) ? a.value.value.reason : "not answered"
      )
      expect(Array.filter(why, (reason) => !/no such hop/.test(reason))).toEqual([])
    })))
})

layer(Page.layerOf(page))("Script.live, planned again and at rest", (it) => {
  it.effect("a body planned again mid-move goes on at the speed it had", () =>
    Effect.scoped(Effect.gen(function*() {
      const mixer = Mix.fromSchema(State)
      const join = Mix.spring(mixer, { frequency: 4, damping: 0.4 })
      const springy: Script.Actor<State> = {
        ...dot,
        manner: (from, to) => Effect.succeed(Move.make(from, [Move.key(to, { name: "touchdown", length: 600, join })]))
      }
      const live = yield* Script.live(springy, rest)
      const seen = yield* collect(live, 6)
      const going = yield* Effect.forkChild(live.tell(Script.Arrived.make({ on: "play" })))
      // Frame 3 is drawn at 50 ms and the new plan starts on frame 4, 700 px on the way to 925, at 216 px a frame.
      yield* TestClock.adjust(50)
      yield* Fiber.interrupt(going)
      yield* Effect.forkChild(live.tell(Script.Arrived.make({ on: "headline" })))
      yield* TestClock.adjust(1000)
      const xs = Array.map(yield* Fiber.join(seen), (s) => s.x)
      // Told to go back to 300 there, the spring lets it on 145 px first; from rest it would come back 35.
      expect(xs[4]).toBeGreaterThan(650)
      expect((xs[5] ?? 0) - (xs[4] ?? 0)).toBeGreaterThan(100)
    })))

  it.effect("the state is told only when it changes, though each frame is", () =>
    Effect.scoped(Effect.gen(function*() {
      const live = yield* Script.live(dot, rest)
      const frames = yield* Ref.make<ReadonlyArray<State>>([])
      const told = yield* Ref.make<ReadonlyArray<State>>([])
      yield* Effect.forkChild(Stream.runForEach(live.frames, (s) => Ref.update(frames, Array.append(s))))
      yield* Effect.forkChild(
        Stream.runForEach(SubscriptionRef.changes(live.current), (s) => Ref.update(told, Array.append(s)))
      )
      yield* Effect.yieldNow
      yield* Effect.forkChild(live.tell(press))
      yield* TestClock.adjust(2000)
      // The press holds its contact two frames, so one of its frames at least is the one before it again.
      const drawn = yield* Ref.get(frames)
      const changed = Array.dedupeAdjacentWith([rest, ...drawn], same)
      expect(changed.length).toBeLessThan(drawn.length)
      expect(yield* Ref.get(told)).toEqual(changed)
    })))

  it.effect("a fact taken back a frame before its moment is not landed", () =>
    Effect.scoped(Effect.gen(function*() {
      const live = yield* Script.live(dot, rest)
      const landed = yield* Ref.make<ReadonlyArray<string>>([])
      yield* Effect.forkChild(Stream.runForEach(live.moments, (m) => Ref.update(landed, Array.append(m.name))))
      const going = yield* Effect.forkChild(live.tell(Script.Arrived.make({ on: "play" })))
      // Its touchdown is at 480 ms, on frame 29 at 483: frame 28 is drawn at 467.
      yield* TestClock.adjust(470)
      yield* Fiber.interrupt(going)
      yield* TestClock.adjust(1000)
      expect(yield* Ref.get(landed)).toEqual(["takeoff"])
    })))

  it.effect("a fact taken back leaves the one after it to come, from the state before both", () =>
    Effect.scoped(Effect.gen(function*() {
      const live = yield* Script.live(dot, rest)
      const going = yield* Effect.forkChild(live.tell(press))
      const next = yield* Effect.forkChild(live.tell(press))
      // Mid-windup of the first, its contact at 250 ms.
      yield* TestClock.adjust(100)
      yield* Fiber.interrupt(going)
      yield* TestClock.adjust(2000)
      expect((yield* Fiber.join(next)).name).toBe("contact")
      expect((yield* SubscriptionRef.get(live.current)).presses).toBe(1)
    })))

  it.effect("a fact told after a rest starts on the frame due then: none of the rest's is drawn", () =>
    Effect.scoped(Effect.gen(function*() {
      const live = yield* Script.live(dot, rest)
      const drawn = yield* Ref.make(0)
      yield* Effect.forkChild(Stream.runForEach(live.frames, () => Ref.update(drawn, Number.increment)))
      yield* Effect.yieldNow
      // A hop takes 660 ms: frames 0 to 40 of its own.
      yield* Effect.forkChild(live.tell(Script.Arrived.make({ on: "play" })))
      yield* TestClock.adjust(2000)
      expect(yield* Ref.get(drawn)).toBe(41)
      yield* Effect.forkChild(live.tell(Script.Arrived.make({ on: "headline" })))
      yield* TestClock.adjust(2000)
      expect(yield* Ref.get(drawn)).toBe(82)
    })))
})

layer(Page.layerOf(page))("Script.live, told against time, its host and its page", (it) => {
  it.effect("a fact told within more than its move takes lands as soon as it can, as one told without", () =>
    Effect.scoped(Effect.gen(function*() {
      const free = yield* Script.live(dot, rest)
      const due = yield* Script.live(dot, rest)
      const a = yield* Effect.forkChild(free.tell(press))
      const b = yield* Effect.forkChild(due.tell(press, { within: 1000 }))
      yield* TestClock.adjust(2000)
      const x = yield* Fiber.join(a)
      const y = yield* Fiber.join(b)
      expect(y.frame).toBe(x.frame)
      expect(Duration.toMillis(y.time)).toBeCloseTo(250, 6)
    })))

  it.effect("a fact told within less gives its keys and lands on the last frame by then", () =>
    Effect.scoped(Effect.gen(function*() {
      const live = yield* Script.live(dot, rest)
      const seen = yield* problemsOf(live)
      const pressed = yield* Effect.forkChild(live.tell(press, { within: 180 }))
      yield* TestClock.adjust(2000)
      const moment = yield* Fiber.join(pressed)
      expect(moment.name).toBe("contact")
      expect(moment.frame).toBe(10)
      expect(Duration.toMillis(moment.time)).toBeCloseTo(frameTime(10), 6)
      expect(yield* Ref.get(seen)).toEqual([])
    })))

  it.effect("a fact that can't make its deadline is script/late at the fact, and still lands", () =>
    Effect.scoped(Effect.gen(function*() {
      const live = yield* Script.live(dot, rest)
      const seen = yield* problemsOf(live)
      const pressed = yield* Effect.forkChild(live.tell(press, { within: 100 }))
      yield* TestClock.adjust(2000)
      const moment = yield* Fiber.join(pressed)
      expect(Duration.toMillis(moment.time)).toBeCloseTo(140, 6)
      const problems = yield* Ref.get(seen)
      expect(Array.map(problems, (p) => [p.code, p.at, p.expected])).toEqual([
        ["script/late", "/0", { late: 40, keys: ["windup", "contact"] }]
      ])
    })))

  it.effect("a contact its host fails to perform is script/input at its fact, and the line plays on", () =>
    Effect.scoped(Effect.gen(function*() {
      const refusing = Layer.succeed(
        Host.Input,
        Host.Input.of({
          perform: () => Effect.fail(new Host.HostError({ operation: "perform", reason: "the page refused it" })),
          move: () => Effect.void
        })
      )
      const live = yield* Effect.provide(Script.live(dot, rest), refusing)
      const seen = yield* problemsOf(live)
      yield* Effect.forkChild(live.tell(Script.Arrived.make({ on: "headline" })))
      const pressed = yield* Effect.forkChild(live.tell(press))
      yield* TestClock.adjust(4000)
      expect((yield* Fiber.join(pressed)).name).toBe("contact")
      expect(Array.map(yield* Ref.get(seen), (p) => [p.code, p.at, p.message])).toEqual([
        ["script/input", "/1", "The host's input failed: the page refused it."]
      ])
    })))

  it.effect("a fact told within a time is its manner's room: what a quicker move is chosen by", () =>
    Effect.scoped(Effect.gen(function*() {
      const rooms = yield* Ref.make<ReadonlyArray<number>>([])
      const seeing: Script.Actor<State> = {
        ...dot,
        manner: (from, to, room) =>
          Effect.andThen(Ref.update(rooms, Array.append(Duration.toMillis(room.length))), dot.manner(from, to, room))
      }
      const live = yield* Script.live(seeing, rest)
      yield* Effect.forkChild(live.tell(press, { within: 400 }))
      yield* TestClock.adjust(1000)
      yield* Effect.forkChild(live.tell(press))
      yield* TestClock.adjust(1000)
      expect(yield* Ref.get(rooms)).toEqual([400, Infinity])
    })))

  it.effect("a page that fails says so to every fact not drawn yet", () =>
    Effect.scoped(Effect.gen(function*() {
      const changes = Stream.fromEffect(
        Effect.delay(Effect.fail(new Page.PageError({ reason: "it went away" })), 100)
      )
      const failing = Page.Page.of({ now: Effect.succeed(page), changes })
      const live = yield* Script.live(dot, rest).pipe(Effect.provideService(Page.Page, failing))
      const pressed = yield* Effect.forkChild(Effect.flip(live.tell(press)))
      yield* TestClock.adjust(200)
      expect((yield* Fiber.join(pressed)).reason).toBe("the page failed: it went away")
    })))

  it.effect("a fact told on a part the page has only just gained is planned on the new reading", () =>
    Effect.scoped(Effect.gen(function*() {
      const ref = yield* SubscriptionRef.make(page)
      // A page whose change comes late, or not at all: what it reads now is what the told fact is planned on.
      const growing = Page.Page.of({ now: SubscriptionRef.get(ref), changes: Stream.never })
      const live = yield* Script.live(dot, rest).pipe(Effect.provideService(Page.Page, growing))
      const save = { x: 700, y: 300, width: 80, height: 30 }
      yield* SubscriptionRef.update(ref, (s) => ({ ...s, parts: HashMap.set(s.parts, "button:Save", { box: save }) }))
      const arrived = yield* Effect.forkChild(live.tell(Script.Arrived.make({ on: "button:Save" })))
      yield* TestClock.adjust(3000)
      expect((yield* Fiber.join(arrived)).name).toBe("touchdown")
      const end = yield* SubscriptionRef.get(live.current)
      expect([end.x, end.y]).toEqual([740, 300])
    })))
})
