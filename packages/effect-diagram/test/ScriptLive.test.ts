/**
 * A live line (DESIGN-3 §15, §16) on the `TestClock`: a told fact's `tell` completes on its moment's frame; a live line
 * told a script's facts, each before its move leaves, draws the film's frames (the law "live is film"); and a fact
 * taken back, its `tell` interrupted mid-move, is planned again from the frame drawn next, which is the film's own.
 */
import { expect, layer } from "@effect/vitest"
import * as Script from "effect-diagram/Script"
import * as Stage from "effect-diagram/Stage"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Option from "effect/Option"
import * as Ref from "effect/Ref"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as TestClock from "effect/testing/TestClock"
import { blinking, dot, rest, stage, State } from "./script-actor.ts"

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

layer(Stage.layerOf(stage))("Script.live", (it) => {
  it.effect("a tell completes on its contact's frame, with the film's moment", () =>
    Effect.scoped(Effect.gen(function*() {
      const [arrive, press] = [
        Script.Arrived.make({ on: "headline" }),
        Script.Pressed.make({ part: "copy", id: "call-1" })
      ]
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
      const [there, elsewhere] = [Script.Arrived.make({ on: "play" }), Script.Arrived.make({ on: "headline" })]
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
      const kept = Math.ceil((half * 60) / 1000) + 1
      const want = yield* Effect.forEach(Array.range(0, kept), (i) => film.at(frameTime(i)), { concurrency: 1 })
      expect(Array.every(want, (w, i) => {
        const f = frames[i]
        return f !== undefined && same(f, w)
      })).toBe(true)
      const end = yield* SubscriptionRef.get(live.current)
      expect([end.x, end.y]).toEqual([300, 200])
    })))
})
