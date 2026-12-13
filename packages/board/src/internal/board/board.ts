/**
 * The board's session (`Board.make`): a live context the steps share, a mailbox read in order, and the drag the
 * board holds. `makeRecorded` (`Board.makeRecorded`) also gives what a harness needs and no page does: a way to wait
 * until the board is idle (every input handled, the drag's renders landed, no transition between frames), and a log
 * of every event and frame.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Svg from "@effect-diagram/render/Svg"
import * as Camera from "@effect-diagram/scene/Camera"
import * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as FiberHandle from "effect/FiberHandle"
import * as Inspectable from "effect/Inspectable"
import * as Latch from "effect/Latch"
import * as Option from "effect/Option"
import { pipeArguments } from "effect/Pipeable"
import * as Predicate from "effect/Predicate"
import * as PubSub from "effect/PubSub"
import * as Queue from "effect/Queue"
import * as Random from "effect/Random"
import * as Result from "effect/Result"
import type * as Scope from "effect/Scope"
import * as Semaphore from "effect/Semaphore"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as TxPubSub from "effect/TxPubSub"
import * as TxRef from "effect/TxRef"
import * as Hlc from "../../Hlc.ts"
import {
  type Author,
  type Board,
  type Event,
  type Input,
  type Interaction,
  type Options,
  type Recorded,
  type Size,
  type State,
  TypeId,
  type ViewAdapter
} from "./boardTypes.ts"
import { handle, movable } from "./input.ts"
import { abortDrag, land, landLocked, retheme } from "./land.ts"
import {
  type Commit,
  type Doc,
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
import { Persistence } from "./persistence.ts"
import { play } from "./play.ts"

export { pressedAt } from "./input.ts"

/** What a view reads of a board (`Board.viewAdapter`). */
export type Viewed = ViewAdapter

/** Whether a value is a board `make` made, by its view adapter: what a view takes. */
const isViewed = (u: unknown): u is { readonly viewAdapter: ViewAdapter } =>
  Predicate.hasProperty(u, "viewAdapter") && Predicate.isObject(u.viewAdapter)

/** The view's reading of a board: its `viewAdapter`, none for anything else. */
export const viewOf = (board: unknown): Viewed | undefined => (isViewed(board) ? board.viewAdapter : undefined)

/** What a board shows of itself when logged or inspected: its version, clock time and selection. */
const json = <M>(board: Board<M>) => {
  const s = SubscriptionRef.getUnsafe(board.state)
  return { _id: "Board", version: s.version, hlc: s.hlc, selection: s.selection }
}

/** The commits a board keeps for a slow reader before it drops the oldest. */
const COMMITS = 256

/** Undo or redo: the last step of `from`, landed backwards, under the board's lock. */
const back = <M, E>(live: Live<M, E>, from: Array<Step>, record: "undo" | "redo") =>
  Effect.ignore(withLock(
    live,
    Effect.suspend(() => {
      const last = from[from.length - 1]
      return last === undefined
        ? Effect.void
        : Effect.asVoid(landLocked(live, last.target, last.undo, "undo", record, undefined, undefined, from))
    })
  ))

/** A new width, re-formed: a newer size interrupts the stale layout, one re-form at a time, the latest wins. */
const reform = <M, E>(live: Live<M, E>, width: number, measured?: Readonly<Record<string, Size>>) =>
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
      if (hoverGone) yield* tell(live, { _tag: "Hovered", part: Option.none() })
      yield* tell(live, { _tag: "Drawn", version: s.version, provisional: false })
    })
  ))

/** A board for a model, and whether it is idle; it lives as long as the scope. */
export const make = <M, E, R = never>(
  diagram: Diagram.Diagram<M, E>,
  model: M,
  options: Options<M, R>,
  log?: Log
): Effect.Effect<
  { readonly board: Board<M>; readonly idle: () => boolean; readonly settled: Latch.Latch },
  never,
  Scope.Scope | Text.TextMetrics | R
> =>
  Effect.gen(function*() {
    const scope = yield* Effect.scope
    const services = yield* Effect.context<Text.TextMetrics>()
    // The page's accept services, as the board was made with them: `accept` reads only `R` of them, so it is
    // provided once here, and the board keeps a check that needs nothing.
    const accepting = yield* Effect.context<R>()
    const check = options.accept
    const own: Options<M> = {
      ...options,
      accept: check === undefined ? undefined : (change) => Effect.provideContext(check(change), accepting)
    }
    const replica = options.replica ?? `r${(yield* Random.nextIntBetween(0, 2 ** 30)).toString(36)}`
    const persistence = yield* Effect.serviceOption(Persistence)
    const camera = yield* SubscriptionRef.make(Camera.identity)
    // A host's live theme, when it has one and the board is given no look, is the board's look now and after.
    const theme = options.look === undefined ? yield* Effect.serviceOption(Look.ThemeService) : Option.none()
    const look = options.look ?? (yield* Option.match(theme, {
      onNone: () => Effect.service(Look.Current),
      onSome: (live) => SubscriptionRef.get(live.current)
    }))
    const first = yield* Diagram.drawTotal(diagram, model, { look, width: options.width })
    const live: Live<M, E> = {
      _tag: "BoardHosted",
      diagram,
      options: own,
      doc: yield* TxRef.make<Doc>({ version: 0, hlc: Hlc.zero(replica) }),
      commits: yield* TxPubSub.sliding<Commit>(COMMITS),
      replica,
      camera,
      marks: new Map(),
      persistence,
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
        canRedo: false,
        hlc: Hlc.zero(replica),
        camera: Camera.identity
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
      moves: undefined,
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
    const idle = () =>
      live.pending === 0 && !live.busy &&
      (live.held?.phase._tag === "Dragging" ? live.held.phase.session.idle() : true)
    const now = () => SubscriptionRef.getUnsafe(live.ref)
    const shows = yield* PubSub.unbounded<Scene.Scene>()
    let shown: Scene.Scene | undefined
    yield* Effect.addFinalizer(() => PubSub.shutdown(shows))
    const viewAdapter: ViewAdapter = {
      state: now,
      onScreen: () => live.onScreen,
      changes: Stream.merge(
        Stream.merge(SubscriptionRef.changes(live.ref), Stream.fromPubSub(live.frames)),
        Stream.fromPubSub(shows)
      ),
      shown: () => shown,
      show: (picture) => Effect.suspend(() => (shown = picture, PubSub.publish(shows, picture))).pipe(Effect.asVoid),
      handled: Effect.andThen(Effect.yieldNow, live.settled.await),
      drawing: (f) => f(diagram, now().model, now().look, services),
      moves: (part) => movable(live, now(), part),
      pin: options.pin === true,
      cost: () => ({ ...live.cost }),
      hosted: live
    }
    const update = (f: (model: M) => M, o?: { readonly by?: Author | undefined }) =>
      Effect.flatMap(SubscriptionRef.get(live.ref), (s) => {
        const patch = diagram.differ.diff(s.model, f(s.model))
        return patch.length === 0
          ? Effect.succeed(s.version)
          : land(live, "model", patch, o?.by ?? "user", "do", undefined, s.version)
      })
    const board: Board<M> = {
      [TypeId]: TypeId,
      pipe() {
        // oxlint-disable-next-line prefer-rest-params -- Effect's pipeArguments reads the arguments object
        return pipeArguments(this, arguments)
      },
      toJSON() {
        return json(board)
      },
      toString() {
        return Inspectable.toStringUnknown(json(board))
      },
      [Inspectable.NodeInspectSymbol]() {
        return json(board)
      },
      state: live.ref,
      camera,
      frames: Stream.fromPubSub(live.frames),
      events: Stream.fromPubSub(live.events),
      edit: (patch, o) => land(live, "model", patch, o?.by ?? "user", "do", undefined, o?.base),
      update,
      modify: (optic, f, o) =>
        update(
          (m) => Result.match(optic.getResult(m), { onFailure: () => m, onSuccess: (a) => optic.replace(f(a), m) }),
          o
        ),
      restyle: (patch, o) => land(live, "look", patch, o?.by ?? "user", "do", undefined, o?.base),
      undo: back(live, live.done, "undo"),
      redo: back(live, live.undone, "redo"),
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
            : FiberHandle.run(resizing, reform(live, width, measured)).pipe(Effect.flatMap(Fiber.await), Effect.asVoid)
        ),
      snapshot: Effect.map(SubscriptionRef.get(live.ref), (s) => ({
        model: s.model,
        version: s.version,
        problems: s.problems,
        description: s.scene.description,
        svg: Svg.write(s.scene)
      })),
      viewAdapter
    }
    if (Option.isSome(theme)) {
      yield* Effect.forkScoped(
        Stream.runForEach(SubscriptionRef.changes(theme.value.current), (next) => retheme(live, next))
      )
    }
    return { board, idle, settled: live.settled }
  })

/** A board that keeps its log, and settles on its idle latch (`Board.makeRecorded`). */
export const makeRecorded = <M, E, R = never>(
  diagram: Diagram.Diagram<M, E>,
  model: M,
  options: Options<M, R>
): Effect.Effect<Recorded<M>, never, Scope.Scope | Text.TextMetrics | R> =>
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
