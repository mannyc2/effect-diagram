/**
 * `viewAdapterProxyLaw` (spec 04 §4.2 item 6, PAT-19): a view reads its board, or its stage, only through its adapter's
 * members (`Board.ViewAdapter`, `Stage.ViewAdapter`), so over a proxy that forwards those members, or over a spread
 * copy, it behaves as it does over the adapter itself: the test host shows the same content after each event, and the
 * board is given the same inputs. A board's reading of itself kept in a `WeakMap` keyed by the value it handed out would
 * miss a copy or a proxy. A memo that keeps state per adapter splits the same way, once a second view is mounted over a
 * new wrapper of the same board. The law loads no Effect UI: the run it is given mounts the view and drives it.
 */
import type * as Board from "@effect-diagram/board/Board"
import type * as Stage from "@effect-diagram/board/Stage"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as String from "effect/String"
import { failed } from "../../internal/testing/run.ts"
import type { LawError } from "../models.ts"

const LAW = "viewAdapterProxy"

/**
 * How a run gives its view the adapter of its board or stage: the law passes the adapter as it is, a proxy that
 * forwards its members, or a spread copy. Each call makes a new proxy or copy, so a run that mounts a second view over
 * the same board gives it a wrapper of its own.
 */
export type Over = <A extends Stage.ViewAdapter>(adapter: A) => A

/** What a view did in a run: what the law compares between the ways the view was given its adapter. */
export interface Run {
  /** What the test host showed after each event (a view's mount is one), in order. */
  readonly content: ReadonlyArray<string>
  /** What the view gave the board, in order: each input it dispatched and each resize. */
  readonly given: ReadonlyArray<unknown>
}

/** Every member of `Board.ViewAdapter`, a stage's among them, as its type requires: what the law's proxy forwards. */
const MEMBERS: { readonly [K in keyof Board.ViewAdapter<unknown>]-?: true } = {
  state: true,
  frames: true,
  onScreen: true,
  dispatch: true,
  resize: true,
  snapshot: true,
  moves: true,
  tied: true,
  shown: true,
  changes: true,
  forms: true,
  camera: true,
  wheelBehavior: true
}
const NAMES: ReadonlyArray<string> = /*#__PURE__*/ Record.keys(MEMBERS)

const asItIs: Over = (adapter) => adapter
const spread: Over = (adapter) => ({ ...adapter })

/**
 * A proxy of each adapter given that forwards the adapter's members, and answers `undefined` for any other field, as a
 * wrapper that forwards only what `Board.ViewAdapter` declares does. It counts the members read through it, and keeps
 * the names of the other fields asked for. Asking whether it has a field (`in`, as `BoardView.make` tells a board from
 * an adapter) reads nothing, and a symbol is no field: both go to the adapter.
 */
const forwarding = () => {
  const strays: Array<string> = []
  let read = 0
  const over: Over = (adapter) =>
    new Proxy(adapter, {
      get: (target, key) => {
        if (Predicate.isString(key) && !Array.contains(NAMES, key)) {
          strays.push(key)
          return undefined
        }
        if (Predicate.isString(key)) read++
        return Reflect.get(target, key)
      }
    })
  return { over, read: () => read, strays: () => Array.dedupe(strays) }
}

/** The first index where two lists part, the shorter one's end among them. */
const partAt = <A>(itself: ReadonlyArray<A>, held: ReadonlyArray<A>): Option.Option<number> => {
  for (let at = 0; at < Number.max(itself.length, held.length); at++) {
    if (at >= itself.length || at >= held.length || !Equal.equals(itself[at], held[at])) return Option.some(at)
  }
  return Option.none()
}

/** Two contents about the first character where they differ, 30 either side: what a counterexample shows of a page. */
const near = (itself: string, held: string) => {
  let char = 0
  while (char < itself.length && itself[char] === held[char]) char++
  const from = Number.max(0, char - 30)
  return { char, itself: String.slice(itself, from, char + 30), held: String.slice(held, from, char + 30) }
}

/** Where one run parts from another, and what each had there. */
interface Parting {
  readonly at: string
  readonly itself: unknown
  readonly held: unknown
}

/** Where one run first parts from another, if it does: at an input given the board, else at a content. */
const partingOf = (itself: Run, held: Run): Option.Option<Parting> =>
  Option.orElse(
    Option.map(partAt(itself.given, held.given), (at): Parting => ({
      at: `input ${at}`,
      itself: itself.given[at],
      held: held.given[at]
    })),
    () =>
      Option.map(partAt(itself.content, held.content), (at): Parting => ({
        at: `the content after event ${at}`,
        ...near(itself.content[at] ?? "", held.content[at] ?? "")
      }))
  )

/**
 * A view over a forwarding proxy of its adapter, or over a spread copy, behaves as it does over the adapter itself.
 * `run` makes a board or a stage afresh, mounts the view under test over `over` of its adapter, drives the same events
 * through it, and answers what the test host showed after each and what the view gave the board. The law runs it twice
 * over the adapter itself, then over a proxy, then over a copy, and fails at the first of: the two runs over the
 * adapter part (nothing could be compared); the run showed nothing or gave the board nothing; the view read nothing
 * through the proxy (the run did not give it `over(adapter)`); the view asked the proxy for a field that
 * `Board.ViewAdapter` does not declare; the proxy's run, then the copy's, parts from the adapter's, at an input given
 * the board before the content after an event.
 */
export const viewAdapterProxyLaw = <E, R>(
  run: (over: Over) => Effect.Effect<Run, E, R>
): Effect.Effect<void, E | LawError, R> =>
  Effect.gen(function*() {
    const itself = yield* run(asItIs)
    const again = partingOf(itself, yield* run(asItIs))
    if (Option.isSome(again)) {
      return yield* failed(
        LAW,
        again.value,
        `two runs over the adapter itself part at ${again.value.at}: no run compares`
      )
    }
    if (itself.content.length === 0 || itself.given.length === 0) {
      return yield* failed(LAW, itself, "the run showed no content or gave the board nothing: the law checked nothing")
    }
    const proxy = forwarding()
    const proxied = yield* run(proxy.over)
    if (proxy.read() === 0) {
      return yield* failed(
        LAW,
        proxied,
        "the view read nothing through the proxy: a run gives its view `over(adapter)`"
      )
    }
    const strays = proxy.strays()
    if (strays.length > 0) {
      return yield* failed(
        LAW,
        strays,
        `the view read ${Array.join(strays, ", ")}, which Board.ViewAdapter does not declare`
      )
    }
    const byProxy = partingOf(itself, proxied)
    if (Option.isSome(byProxy)) {
      return yield* failed(
        LAW,
        byProxy.value,
        `over a forwarding proxy, the view parts from its run over the adapter at ${byProxy.value.at}`
      )
    }
    const byCopy = partingOf(itself, yield* run(spread))
    if (Option.isSome(byCopy)) {
      return yield* failed(
        LAW,
        byCopy.value,
        `over a spread copy, the view parts from its run over the adapter at ${byCopy.value.at}`
      )
    }
    return
  })
