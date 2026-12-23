/**
 * A board as one of a film's cast (DESIGN-3 §9 item 7, §11): drawn at a time as it shows then, the lines acting on
 * it gripping, carrying and dropping its parts. A board like it, made afresh as it stands on a clock the film steps,
 * is given the film's inputs through `Board.host`'s own input, and the scene it shows on each frame is kept: so the
 * film draws what recording it on the live board captures, as one runtime makes both. A frame's inputs reach the board
 * at the time of the frame before, as `Film.record` sends a page a frame's contacts before it steps the page's time to
 * the frame's, and each frame is read once every render has landed. The board's changes play on the film's own frames,
 * and past the film's end until they are over. The frames are worked out once, the first time one is asked for, so a
 * film gives the same frame for the same time in any order; a time between two is drawn as the frame showing it
 * (`Film.indexAt`).
 */
import * as Film from "@effect-diagram/motion/Film"
import * as Host from "@effect-diagram/motion/Host"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Context from "effect/Context"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Latch from "effect/Latch"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import type * as Rational from "effect/Rational"
import * as Reactivity from "effect/reactivity/Reactivity"
import * as Ref from "effect/Ref"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as A11y from "./a11y.ts"
import { amend, settled, statusOf } from "./actor.ts"
import { make } from "./board.ts"
import type { Board, PageOptions, State } from "./boardTypes.ts"
import { boardKey, input as inputOf } from "./host.ts"
import { type Live, liveOf } from "./live.ts"
import { Persistence } from "./persistence.ts"

/**
 * What a board among a film's cast is told besides how it names its parts: the rate its frames are worked out at,
 * when it is not the acting lines' own.
 * @stability unstable
 */
export interface CastOptions extends PageOptions {
  /** The rate the board's frames are worked out at; the acting lines' own unless said. */
  readonly rate?: Rational.Rational | undefined
}

/** A sleep due within this of a time, in ms, is due at it: frames' times and their sums differ by a rounding. */
const EPSILON = 1e-3

/** A clock a film steps, and its step to a time: each sleep due by then woken at its own, `settle` run after each. */
const steppedClock = () => {
  let now = 0
  let sleeps: ReadonlyArray<{ readonly at: number; readonly wake: Latch.Latch }> = []
  const nanos = () => BigInt(Math.round(now * 1e6))
  const clock: Clock.Clock = {
    currentTimeMillisUnsafe: () => now,
    currentTimeMillis: Effect.sync(() => now),
    currentTimeNanosUnsafe: nanos,
    currentTimeNanos: Effect.sync(nanos),
    monotonicTimeNanosUnsafe: nanos,
    monotonicTimeNanos: Effect.sync(nanos),
    sleep: (duration) =>
      Effect.suspend(() => {
        const wake = Latch.makeUnsafe()
        sleeps = [...sleeps, { at: now + Duration.toMillis(duration), wake }]
        return wake.await
      })
  }
  const step = (to: number, settle: Effect.Effect<void>): Effect.Effect<void> =>
    Effect.suspend(() => {
      const next = Array.reduce(sleeps, Infinity, (soonest, s) => Number.min(soonest, s.at))
      const last = next > to + EPSILON
      now = last ? to : Number.clamp(next, { minimum: now, maximum: to })
      if (last) return settle
      const due = Array.filter(sleeps, (s) => s.at <= next)
      sleeps = Array.filter(sleeps, (s) => s.at > next)
      for (const s of due) s.wake.openUnsafe()
      return Effect.andThen(settle, step(to, settle))
    })
  return { clock, step }
}

/** A film's board says nothing aloud. */
const mute = /*#__PURE__*/ A11y.Announcer.of({ announce: () => Effect.void })

/** What the film sends the board on each frame, by the parts it names: a contact on another board's is not its own. */
const inputsOf = <R>(film: Film.Film<R>, options: PageOptions | undefined) =>
  Effect.forEach(Array.range(0, Film.length(film) - 1), (i) =>
    Effect.map(Film.inputsOn(film, i), ({ cues, move }) => ({
      move,
      cues: Array.filter(
        cues,
        ({ fact }) => Predicate.hasProperty(fact, "part") && Option.isSome(boardKey(options, fact.part))
      )
    })), { concurrency: 1 })

/**
 * The scenes a board like `live`'s shows from `from` on, one for each of the film's frames, then those of what still
 * plays as the film ends. Its drops go through the page's `accept`, which runs on the caller's clock, as its drawings
 * do, so one that takes time holds the film's still; and they are kept by no store, told to no `Reactivity` and said
 * by no announcer of the host's, as the board itself is not changed.
 */
const filmed = <M, E, R>(live: Live<M, E>, from: State<M>, film: Film.Film<R>, options: PageOptions | undefined) =>
  Effect.gen(function*() {
    const inputs = yield* inputsOf(film, options)
    const { clock, step } = steppedClock()
    const outer = yield* Clock.Clock
    const { accept, target } = live
    const like = {
      ...live.options,
      look: from.look,
      width: from.width,
      accept: accept &&
        ((change: Parameters<typeof accept>[0]) => Effect.provideService(accept(change), Clock.Clock, outer)),
      target: {
        ...target,
        render: (model: M, scene: Scene.Scene) => Effect.provideService(target.render(model, scene), Clock.Clock, outer)
      }
    }
    const played = Effect.gen(function*() {
      const { board, live: own } = yield* make(live.diagram, from.model, like, undefined, {
        first: from,
        frame: Duration.toMillis(Film.timeOf(film.rate, 1)),
        reduced: live.reduced
      })
      yield* amend(own, { sizes: (yield* Ref.get(live.actor)).sizes })
      const input = Context.get(yield* Layer.build(inputOf(board, options)), Host.Input)
      const settle = Effect.andThen(Effect.yieldNow, settled(own))
      const sent = (work: Effect.Effect<void, Host.HostError>) => Effect.andThen(Effect.ignore(work), settle)
      const shown: Array<Scene.Scene> = []
      const shoot = (time: number) =>
        Effect.andThen(step(time, settle), Effect.map(Ref.get(own.actor), (a) => shown.push(a.onScreen)))
      for (const [i, { cues, move }] of inputs.entries()) {
        if (Option.isSome(move)) yield* sent(input.move(move.value))
        yield* Effect.forEach(cues, (cue) => sent(input.perform(cue)), { concurrency: 1, discard: true })
        yield* shoot(Duration.toMillis(Film.timeOf(film.rate, i)))
      }
      while ((yield* statusOf(own)).play !== undefined) {
        yield* shoot(Duration.toMillis(Film.timeOf(film.rate, shown.length)))
      }
      return shown
    })
    return yield* played.pipe(
      Effect.scoped,
      Effect.provideContext(live.services),
      Effect.provideService(Clock.Clock, clock),
      Effect.provideService(A11y.Announcer, mute),
      Effect.updateContext((host: Context.Context<never>) => Context.omit(Persistence, Reactivity.Reactivity)(host))
    )
  })

/** A board as one of a film's cast, answering the inputs of the lines acting on it. */
export const cast = <M, R>(
  board: Board<M>,
  acting: ReadonlyArray<Film.Cast<R>>,
  options?: CastOptions
): Effect.Effect<Film.Cast<R>> =>
  Effect.gen(function*() {
    const live = liveOf(board)
    const from = yield* SubscriptionRef.get(live.ref)
    const film = Film.make({ cast: acting, width: from.scene.width, height: from.scene.height, rate: options?.rate })
    const frames = yield* Effect.cached(filmed(live, from, film, options))
    const made: Film.Cast<R> = {
      name: options?.name ?? "board",
      rate: film.rate,
      duration: film.duration,
      moments: [],
      contacts: [],
      spans: [],
      scene: (time) =>
        Effect.map(frames, (all) => {
          const i = Number.clamp(Film.indexAt(film.rate, time), { minimum: 0, maximum: all.length - 1 })
          return all[i] ?? from.scene
        }),
      point: () => Effect.succeedNone
    }
    return made
  })
