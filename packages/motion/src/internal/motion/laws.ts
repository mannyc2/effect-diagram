/**
 * The library's laws for any actor, and its own, over states, facts and rooms drawn from its Schemas, each an
 * `Arbitrary.checkEffect`: a failure comes back shrunk, with its replay. Nothing here runs an Effect.
 */
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import { frameMillis } from "./frames.ts"
import * as Mixes from "./mix.ts"
import * as Moves from "./move.ts"
import type { Page } from "./pageTypes.ts"
import * as Scripts from "./script.ts"
import type { Actor, Move, Room } from "./scriptTypes.ts"

/** The library's laws: `mix` (a blend is a state, exact at both ends), `move` (a manner's move ends where it goes,
 * its keys are states, its lengths sane), `seek` (a line gives the same state however it is sought), `frames` (a
 * pinned moment is on its frame's time exactly) and `keys` (with no idle and no ride, the line at a key's time is the
 * key). */
export type Law = "mix" | "move" | "seek" | "frames" | "keys"

/** One law's result: whether it held, how often it was checked, and the shrunk counterexample if it didn't. */
export interface Outcome {
  readonly law: string
  readonly ok: boolean
  readonly checked: number
  readonly counterexample?: unknown
  readonly message?: string | undefined
}

/**
 * What the laws draw from and how long they run.
 * @stability unstable
 */
export interface LawsOptions<S, F, R> {
  readonly runs?: number | undefined
  readonly seed?: string | number | undefined
  /** The states drawn: the actor's Schema's unless given. */
  readonly states?: Arbitrary.Arbitrary<S> | undefined
  /** The facts drawn: the actor's Schema's unless given. */
  readonly facts?: Arbitrary.Arbitrary<F> | undefined
  /** The actor's own laws, over two states. */
  readonly own?: Readonly<Record<string, (from: S, to: S) => Effect.Effect<boolean, never, Page | R>>> | undefined
}

/** A property check's results, told apart by tag. */
const { $is: isCheckResult } = /*#__PURE__*/ Data.taggedEnum<Arbitrary.CheckResult<unknown, unknown>>()
const isPassed = /*#__PURE__*/ isCheckResult("Passed")
const isFalsified = /*#__PURE__*/ isCheckResult("Falsified")

const outcome = <A, E>(law: string, runs: number, result: Arbitrary.CheckResult<A, E>): Outcome =>
  isPassed(result)
    ? { law, ok: true, checked: result.runs }
    : isFalsified(result)
    ? {
      law,
      ok: false,
      checked: result.runs,
      counterexample: result.shrunkInput,
      message: Arbitrary.formatCheckFailure(result)
    }
    : { law, ok: false, checked: runs, message: Arbitrary.formatCheckFailure(result) }

const lengthsSane = <S, R>(move: Move<S, R>): boolean =>
  Array.every(move.keys, (k) => {
    const min = Duration.toMillis(k.length.min)
    const natural = Duration.toMillis(k.length.natural)
    const max = Duration.toMillis(k.length.max)
    return Number.isFinite(natural) && 0 <= min && min <= natural && natural <= max && k.freeze >= 0
  })

/** The library's laws and the actor's own, for an actor on the page in context. */
export const laws = <S, F, R>(actor: Actor<S, F, R>, options?: LawsOptions<S, F, R>) =>
  Effect.gen(function*() {
    const runs = options?.runs ?? 50
    const check = { runs, ...(options?.seed === undefined ? {} : { seed: options.seed }) }
    const states = options?.states ?? Arbitrary.schema(actor.state)
    const facts = options?.facts ?? Arbitrary.schema(actor.facts)
    const same = Schema.toEquivalence(actor.state)
    const mixer = Mixes.fromSchema(actor.state)
    const pairs = Arbitrary.all([
      states,
      states,
      Arbitrary.schema(Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 1 })))
    ])
    const mix = yield* Arbitrary.checkEffect(pairs, ([a, b, t]) =>
      mixer.is(mixer.mix(a, b, t)) && same(mixer.mix(a, b, 0), a) && same(mixer.mix(a, b, 1), b), check)
    const rooms = Arbitrary.schema(Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 4000 })))
    const move = yield* Arbitrary.checkEffect(
      Arbitrary.all([states, states, rooms]),
      ([from, to, ms]) => {
        const room: Room = { length: Duration.millis(ms), by: Option.none() }
        return Effect.map(Effect.result(actor.manner(from, to, room)), (made) =>
          Result.match(made, {
            onFailure: () =>
              true,
            onSuccess: (m) =>
              same(Moves.end(m), to) && Array.every(m.keys, (k) =>
                mixer.is(k.state)) &&
              lengthsSane(m)
          }))
      },
      check
    )
    const scripts = Arbitrary.all([states, Arbitrary.array(facts, { minLength: 1, maxLength: 4 })])
    const seek = yield* Arbitrary.checkEffect(scripts, ([first, told]) =>
      Effect.gen(function*() {
        const line = yield* Scripts.plan(Scripts.make(Array.map(told, Scripts.after)), actor, first)
        const end = Duration.toMillis(line.duration)
        const times = Array.map(Array.range(0, 6), (i) => (end * i) / 6)
        const forward = yield* Effect.forEach(times, (t) => line.at(t), { concurrency: 1 })
        const backward = yield* Effect.forEach(Array.reverse(times), (t) => line.at(t), { concurrency: 1 })
        return Array.every(forward, (s, i) => {
          const other = backward[times.length - 1 - i]
          return other !== undefined && same(s, other)
        })
      }), check)
    const timed = Arbitrary.all([states, Arbitrary.array(facts, { minLength: 1, maxLength: 4 })])
    const frames = yield* Arbitrary.checkEffect(timed, ([first, told]) =>
      Effect.gen(function*() {
        const entries = Array.map(told, (fact, i) => Scripts.at(400 + i * 733.3, fact))
        const line = yield* Scripts.plan(Scripts.make(entries), actor, first)
        return Array.every(
          line.moments,
          (m) => !m.pinned || Duration.equals(m.time, Duration.millis(frameMillis(line.rate, m.frame)))
        )
      }), check)
    // With idle or a ground that moves the actor while it holds, a key's time shows more than the key.
    const keys = actor.idle === undefined && (actor.ride === undefined || actor.ground === undefined)
      ? yield* Arbitrary.checkEffect(scripts, ([first, told]) =>
        Effect.gen(function*() {
          const line = yield* Scripts.plan(Scripts.make(Array.map(told, Scripts.after)), actor, first)
          const seen = yield* Effect.forEach(line.keys, (k) => line.at(k.time), { concurrency: 1 })
          return Array.every(line.keys, (k, i) => {
            const s = seen[i]
            return s !== undefined && (same(s, k.state) || Array.some(line.keys, (o) =>
              o !== k && Duration.equals(o.time, k.time)))
          })
        }), check)
      : undefined
    const own = yield* Effect.forEach(
      Record.toEntries(options?.own ?? {}),
      ([name, law]) =>
        Effect.map(
          Arbitrary.checkEffect(Arbitrary.all([states, states]), ([a, b]) => law(a, b), check),
          (r) => outcome(name, runs, r)
        ),
      { concurrency: 1 }
    )
    return [
      outcome("mix", runs, mix),
      outcome("move", runs, move),
      outcome("seek", runs, seek),
      outcome("frames", runs, frames),
      keys === undefined ? { law: "keys", ok: true, checked: 0 } : outcome("keys", runs, keys),
      ...own
    ]
  })
