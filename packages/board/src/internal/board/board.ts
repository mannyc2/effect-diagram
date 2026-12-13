/**
 * The board's session (`Board.make`): a live context the steps share, a mailbox read in order, and the drag the
 * board holds. `makeRecorded` (`Board.makeRecorded`) also gives what a harness needs and no page does: a way to wait
 * until the board is idle (every input handled, the drag's renders landed, no transition between frames), and a log
 * of every event and frame.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Svg from "@effect-diagram/render/Svg"
import * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import type * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as FiberHandle from "effect/FiberHandle"
import * as Latch from "effect/Latch"
import * as PubSub from "effect/PubSub"
import * as Queue from "effect/Queue"
import type * as Scope from "effect/Scope"
import * as Semaphore from "effect/Semaphore"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import type { Board, Event, Input, Interaction, Options, Recorded, Size, State } from "./boardTypes.ts"
import { handle, movable } from "./input.ts"
import { abortDrag, land, landLocked } from "./land.ts"
import {
  draw,
  emit,
  IDLE,
  type Live,
  type Log,
  presentParts,
  set,
  type Step,
  syncLatch,
  tell,
  withLock
} from "./live.ts"
import { play } from "./play.ts"

export { pressedAt } from "./input.ts"

/** What a view reads that `Board` does not declare: the scene on screen, the type and its model, what moves. */
export interface Viewed {
  readonly state: () => State<unknown>
  readonly onScreen: () => Scene.Scene
  /** Every change of state, every frame, and every picture a film shows over the board. */
  readonly changes: Stream.Stream<unknown>
  /** The picture a film shows over the board, on its host's screen (`Board.host`): none until one is shown. */
  readonly shown: () => Scene.Scene | undefined
  /** Shows a film's picture over the board. */
  readonly show: (picture: Scene.Scene) => Effect.Effect<void>
  /** Waits until every input offered so far is handled. */
  readonly handled: Effect.Effect<void>
  /** Calls `f` with the board's live context: what a film of the board replays its drags with (`Board.cast`). */
  readonly hosting: <A>(f: <M, E>(live: Live<M, E>) => A) => A
  /** Calls `f` with the board's type, model and look and the text metrics it measures with (every form, no width). */
  readonly drawing: <A>(
    f: <M, E>(
      diagram: Diagram.Diagram<M, E>,
      model: M,
      look: Look.Look,
      services: Context.Context<Text.TextMetrics>
    ) => A
  ) => A
  readonly moves: (part: string) => boolean
  /** Whether a press pins any part (`Options.pin`). */
  readonly pin: boolean
  readonly cost: () => { readonly draws: number; readonly reached: number }
}
const viewed = /*#__PURE__*/ new WeakMap<object, Viewed>()
/** The view's reading of a board `make` made. */
export const viewOf = (board: object): Viewed | undefined => viewed.get(board)

/** A board for a model, and whether it is idle; it lives as long as the scope. */
export const make = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  model: M,
  options: Options<M>,
  log?: Log
): Effect.Effect<
  { readonly board: Board<M>; readonly idle: () => boolean; readonly settled: Latch.Latch },
  never,
  Scope.Scope | Text.TextMetrics
> =>
  Effect.gen(function*() {
    const scope = yield* Effect.scope
    const services = yield* Effect.context<Text.TextMetrics>()
    const look = options.look ?? (yield* Look.Current)
    const first = yield* Diagram.drawTotal(diagram, model, { look, width: options.width })
    const live: Live<M, E> = {
      diagram,
      options,
      scope,
      services,
      ref: yield* SubscriptionRef.make<State<M>>({
        model,
        look,
        width: options.width,
        version: 0,
        scene: first.scene,
        problems: first.problems,
        selection: [],
        interaction: IDLE,
        canUndo: false,
        canRedo: false
      }),
      events: yield* PubSub.unbounded<Event>(),
      frames: yield* PubSub.unbounded<Scene.Scene>(),
      playing: yield* FiberHandle.make<void, never>(),
      lock: yield* Semaphore.make(1),
      lockOwner: undefined,
      done: [],
      undone: [],
      onScreen: first.scene,
      sceneProblems: first.problems,
      log,
      sizes: {},
      landed: [],
      moves: new WeakMap(),
      cost: { draws: 0, reached: 0 },
      pending: 0,
      busy: false,
      settled: Latch.makeUnsafe(true)
    }
    const mailbox = yield* Queue.unbounded<Input>()
    yield* Effect.addFinalizer(() =>
      Effect.all(
        [abortDrag(live), Queue.shutdown(mailbox), PubSub.shutdown(live.events), PubSub.shutdown(live.frames)],
        { concurrency: 1, discard: true }
      )
    )
    const resizing = yield* FiberHandle.make<void, never>()
    const next = Effect.flatMap(
      Queue.take(mailbox),
      (input) =>
        Effect.ensuring(
          handle(live, input),
          Effect.sync(() => {
            live.pending -= 1
            syncLatch(live)
          })
        )
    )
    yield* Effect.forkScoped(Effect.forever(next))
    const back = (from: Array<Step>, record: "undo" | "redo") =>
      Effect.ignore(withLock(
        live,
        Effect.suspend(() => {
          const last = from[from.length - 1]
          return last === undefined
            ? Effect.void
            : Effect.asVoid(landLocked(live, last.target, last.undo, "undo", record, undefined, undefined, from))
        })
      ))
    // A newer size interrupts the stale layout: one re-form at a time, the latest wins.
    const reform = (width: number, measured?: Readonly<Record<string, Size>>) =>
      Effect.ignore(withLock(
        live,
        Effect.gen(function*() {
          yield* abortDrag(live)
          if (measured !== undefined) live.sizes = measured
          const s = yield* SubscriptionRef.get(live.ref)
          const drawn = yield* draw(live, s.model, s.look, width, s.scene)
          const present = presentParts(drawn.scene)
          const selection = Array.filter(s.selection, (id) => present.has(id))
          const hoverGone = s.interaction._tag === "Hover" && !present.has(s.interaction.part)
          const interaction: Interaction = s.interaction._tag === "Hover" && !hoverGone ? s.interaction : IDLE
          live.sceneProblems = drawn.problems
          yield* set(live, { width, scene: drawn.scene, problems: drawn.problems, selection, interaction })
          // The first width a view measures re-forms at once: its page showed that form already, by container queries.
          yield* s.width === undefined
            ? Effect.andThen(FiberHandle.clear(live.playing), emit(live, drawn.scene))
            : play(live, () => drawn.scene)
          if (hoverGone) yield* tell(live, { _tag: "Hovered", part: undefined })
          yield* tell(live, { _tag: "Drawn", version: s.version, provisional: false })
        })
      ))
    const board: Board<M> = {
      state: live.ref,
      frames: Stream.fromPubSub(live.frames),
      events: Stream.fromPubSub(live.events),
      edit: (patch, o) => land(live, "model", patch, o?.by ?? "user", "do", undefined, o?.base),
      restyle: (patch, o) => land(live, "look", patch, o?.by ?? "user", "do", undefined, o?.base),
      undo: back(live.done, "undo"),
      redo: back(live.undone, "redo"),
      select: (selection) => set(live, { selection }),
      input: (event) =>
        Effect.suspend(() => {
          live.pending += 1
          syncLatch(live)
          return Effect.asVoid(Queue.offer(mailbox, event))
        }),
      resize: (width, measured) =>
        Effect.withFiber((fiber) =>
          live.lockOwner === fiber
            ? Effect.void
            : FiberHandle.run(resizing, reform(width, measured)).pipe(Effect.flatMap(Fiber.await), Effect.asVoid)
        ),
      snapshot: Effect.map(SubscriptionRef.get(live.ref), (s) => ({
        model: s.model,
        version: s.version,
        problems: s.problems,
        description: s.scene.description,
        svg: Svg.write(s.scene)
      }))
    }
    const idle = () =>
      live.pending === 0 && !live.busy &&
      (live.held?.phase._tag === "Dragging" ? live.held.phase.session.idle() : true)
    const now = () => SubscriptionRef.getUnsafe(live.ref)
    const shows = yield* PubSub.unbounded<Scene.Scene>()
    let shown: Scene.Scene | undefined
    yield* Effect.addFinalizer(() => PubSub.shutdown(shows))
    viewed.set(board, {
      state: now,
      onScreen: () => live.onScreen,
      changes: Stream.merge(
        Stream.merge(SubscriptionRef.changes(live.ref), Stream.fromPubSub(live.frames)),
        Stream.fromPubSub(shows)
      ),
      shown: () => shown,
      show: (picture) => Effect.suspend(() => (shown = picture, PubSub.publish(shows, picture))).pipe(Effect.asVoid),
      handled: Effect.andThen(Effect.yieldNow, live.settled.await),
      hosting: (f) => f(live),
      drawing: (f) => f(diagram, now().model, now().look, services),
      moves: (part) => movable(live, now(), part),
      pin: options.pin === true,
      cost: () => ({ ...live.cost })
    })
    return { board, idle, settled: live.settled }
  })

/** A board that keeps its log, and settles on its idle latch (`Board.makeRecorded`). */
export const makeRecorded = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  model: M,
  options: Options<M>
): Effect.Effect<Recorded<M>, never, Scope.Scope | Text.TextMetrics> =>
  Effect.gen(function*() {
    const log: Log = { events: [], frames: [] }
    const { board, idle, settled } = yield* make(diagram, model, options, log)
    // Wait on the board's idle latch, then confirm twice after yielding so newly forked drag fibers suspend.
    const settle = Effect.gen(function*() {
      for (let quiet = 0, n = 0; quiet < 2; n++) {
        if (n > 100_000) return yield* Effect.die(new Error("the board did not settle"))
        yield* settled.await
        quiet = idle() ? quiet + 1 : 0
        yield* Effect.yieldNow
      }
    })
    return { board, settle, events: Effect.sync(() => log.events), frames: Effect.sync(() => log.frames) }
  })
