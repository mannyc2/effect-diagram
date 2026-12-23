/**
 * The board's session (`Board.make`): a live context the steps share, its document in one `TxRef` that only a commit
 * writes (`commit.ts`), a mailbox read in order, and the drag the board holds. `makeRecorded` (`Board.makeRecorded`)
 * also gives what a harness needs and no page does: a way to wait until the board is idle (every input handled, the
 * drag's renders landed, no transition between frames), and a log of every event and frame.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Observe from "@effect-diagram/doc/Observe"
import * as Drag from "@effect-diagram/drag/Drag"
import * as Layout from "@effect-diagram/layout/Layout"
import * as Preferences from "@effect-diagram/motion/Preferences"
import * as Svg from "@effect-diagram/render/Svg"
import type * as Camera from "@effect-diagram/scene/Camera"
import * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Solver from "@effect-diagram/scene/Solver"
import * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as FiberHandle from "effect/FiberHandle"
import * as Inspectable from "effect/Inspectable"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Pipeable from "effect/Pipeable"
import * as PubSub from "effect/PubSub"
import * as Queue from "effect/Queue"
import * as Random from "effect/Random"
import * as Ref from "effect/Ref"
import type * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as TxPubSub from "effect/TxPubSub"
import * as TxQueue from "effect/TxQueue"
import * as TxRef from "effect/TxRef"
import * as Hand from "../stage/hand.ts"
import * as A11y from "./a11y.ts"
import { type ActorState, IDLING, settled } from "./actor.ts"
import {
  type AcceptResult,
  type Board,
  type BoardDoc,
  type Change,
  type Event,
  type Input,
  type Options,
  type Recorded,
  type Size,
  type Snapshot,
  type State,
  TypeId,
  type ViewAdapter
} from "./boardTypes.ts"
import * as Commits from "./commit.ts"
import * as Conflict from "./conflict.ts"
import * as Histories from "./history.ts"
import * as Hlc from "./hlc.ts"
import { hostOf, stepped } from "./input.ts"
import { reform, retheme } from "./land.ts"
import {
  abortDrag,
  type Base,
  baseOf,
  type Commit,
  type Drawn,
  formed,
  handling,
  IDLE,
  LIVE,
  type Live,
  type Log,
  MAILBOX,
  type Message,
  movable,
  offered,
  rehover,
  say,
  set
} from "./live.ts"
import { Origin, type Outgoing, Persistence } from "./persistence.ts"
import { reactiveOf } from "./reactive.ts"
import { dragCamera, home } from "./space.ts"
import { percentOf, zoomed } from "./words.ts"

/** The events a slow reader of `events`, or the entries a slow store, may fall behind by before commits wait for it. */
const CAPACITY = 256

/** How the board forks a fiber it runs for its life: in its scope, so the scope's close ends it. */
export type Fork = <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<Fiber.Fiber<A, E>, never, Scope.Scope | R>

const forkScoped: Fork = (effect) => Effect.forkScoped(effect)

/**
 * Seams for planted mutants (`test/board/`, `test/interaction/`), each the board's own when absent: how a change
 * commits, how a mark names the history, how far a reader of `events` may fall behind, how a drag in hand meets a
 * change landed under it, how a drag reads the board's camera, how many rounds the bindings react in, and how the
 * board forks the fibers it runs for its life. A film's board (`cast.ts`) is made by three more: the drawing it stands
 * at, in place of a fresh one, how long its frames are, and whether its reader asks for less motion.
 */
export interface Seams {
  readonly commit?: Commit | undefined
  readonly marks?: Histories.Marks | undefined
  readonly capacity?: number | undefined
  readonly decide?: Conflict.Rule | undefined
  readonly camera?: ((camera: Camera.Camera, scene: Scene.Scene) => Camera.Camera) | undefined
  readonly rounds?: number | undefined
  readonly fork?: Fork | undefined
  readonly first?: Pick<Drawn, "scene" | "problems"> | undefined
  readonly frame?: number | undefined
  readonly reduced?: (() => boolean) | undefined
}

/** What `make` makes: the board and its live context. */
export interface Made<M, E> {
  readonly board: Board<M>
  readonly live: Live<M, E>
}

/**
 * The services the board draws with, by name: the type's measure (`Text.TextMetrics`), and those a host may give that a
 * drawing or a drag reads where they are there. Picked from the board's, so its drawings read what it was made with and
 * keep nothing else of the host's alive.
 */
const DRAWS_WITH = [
  Text.TextMetrics,
  Look.Current,
  Layout.Engines,
  Solver.Solver,
  Kernel.Budget,
  Observe.Current,
  Drag.Feel,
  Drag.VarySolver
] as const

/**
 * The page's veto with the services it was made with. All of them (`Effect.context<R>()`), not a pick: `R` is the
 * page's own, known here as a type alone, so the board has no keys to pick it by.
 */
const closed = <M, R>(
  accept: (change: Change<M>) => Effect.Effect<AcceptResult, never, R>,
  services: Context.Context<R>
) =>
(change: Change<M>): Effect.Effect<AcceptResult> => Effect.provideContext(accept(change), services)

/** The look a board starts in: the page's, else the host's live theme's, else the one in context. */
const lookOf = (given: Look.Look | undefined, theme: Option.Option<Look.ThemeService["Service"]>) =>
  given === undefined
    ? Option.match(theme, {
      onNone: () => Effect.service(Look.Current),
      onSome: (live) => SubscriptionRef.get(live.current)
    })
    : Effect.succeed(given)

/**
 * The board's voice: the page's announcer, where it gives one (`A11y.Announcer`, read optionally); else the board's
 * own, `A11y.layerRef` over a ref of the board's (`heard`), whose words its view's live region shows. The waits of its
 * windows run in the board's scope.
 */
const voiceOf: Effect.Effect<
  { readonly voice: A11y.Announcer["Service"]; readonly heard: Live<unknown, unknown>["heard"] },
  never,
  Scope.Scope
> = /*#__PURE__*/ Effect.gen(function*() {
  const page = yield* Effect.serviceOption(A11y.Announcer)
  if (Option.isSome(page)) return { voice: page.value, heard: undefined }
  const heard = yield* SubscriptionRef.make<A11y.Announcement | undefined>(undefined)
  return { voice: Context.get(yield* Layer.build(A11y.layerRef(heard)), A11y.Announcer), heard }
})

/** A board's live context, its first drawing made and its document at version 0. */
const liveFor = <M, E, R>(
  diagram: Diagram.Diagram<M, E>,
  model: M,
  options: Options<M, R>,
  log: Log | undefined,
  seams: Seams
) =>
  Effect.gen(function*() {
    // A host's live theme, when it has one and the board is given no look, is the board's look now and after.
    const theme = options.look === undefined ? yield* Effect.serviceOption(Look.ThemeService) : Option.none()
    const look = yield* lookOf(options.look, theme)
    const first = seams.first ?? (yield* Diagram.drawTotal(diagram, model, { look, width: options.width }))
    const replica = options.replica ?? `r${(yield* Random.nextIntBetween(0, 2 ** 30)).toString(36)}`
    const doc: BoardDoc<M> = { model, look, version: 0, hlc: Hlc.zero(replica), history: Histories.empty }
    const drawn: Drawn = { scene: first.scene, problems: first.problems, width: options.width }
    const preferences = yield* Effect.serviceOption(Preferences.Preferences)
    const { voice, heard } = yield* voiceOf
    const accept = options.accept
    const camera = home(first.scene)
    const state: State<M> = {
      model,
      look,
      scene: first.scene,
      camera,
      interaction: IDLE,
      selection: [],
      problems: first.problems,
      version: 0,
      hlc: doc.hlc,
      canUndo: false,
      canRedo: false,
      width: options.width
    }
    const live: Live<M, E> = {
      ...(yield* Hand.make<M, Diagram.Choice>(options.tools)),
      diagram,
      options,
      target: options.target ?? Diagram.dragTarget(diagram),
      counts: (choice) => choice.patch.length > 0,
      accept: accept === undefined ? undefined : closed(accept, yield* Effect.context<R>()),
      bindings: options.bindings ?? [],
      rounds: seams.rounds ?? Commits.ROUNDS,
      scope: yield* Effect.scope,
      services: Context.pick(...DRAWS_WITH)(yield* Effect.context<Text.TextMetrics>()),
      mailbox: yield* Queue.bounded<Message>(MAILBOX),
      camera: yield* SubscriptionRef.make(camera),
      committed: yield* TxRef.make<Base<M>>({ doc, drawn, landed: [] }),
      bus: yield* TxPubSub.bounded<Event>(seams.capacity ?? CAPACITY),
      outbox: Option.isSome(yield* Effect.serviceOption(Persistence))
        ? yield* TxQueue.bounded<Outgoing>(CAPACITY)
        : undefined,
      log,
      ref: yield* SubscriptionRef.make(state),
      reactive: yield* reactiveOf(doc.history),
      voice,
      heard,
      frames: yield* PubSub.unbounded<Scene.Scene>(),
      shows: yield* PubSub.unbounded<Scene.Scene>(),
      playing: yield* FiberHandle.make<void, never>(),
      cap: Histories.capOf(options.history),
      made: { model, look },
      marks: seams.marks ?? Histories.byId,
      commit: seams.commit ?? Commits.commit,
      decide: seams.decide ?? Conflict.decide,
      dragCamera: seams.camera ?? dragCamera,
      frame: seams.frame ?? 16,
      reduced: seams.reduced ?? (() =>
        Option.match(preferences, {
          onNone: () => false,
          onSome: (p) => SubscriptionRef.getUnsafe(p.reducedMotion)
        })),
      own: new WeakSet(),
      moves: new WeakMap(),
      actor: yield* Ref.make<ActorState<M>>({
        rebasing: false,
        press: undefined,
        onScreen: first.scene,
        shown: undefined,
        drawnAs: undefined,
        sizes: {},
        forms: undefined,
        cost: { draws: 0, reached: 0 }
      }),
      status: yield* TxRef.make(IDLING)
    }
    return { live, theme }
  })

/**
 * The host's store keeps every commit, in commit order: a fiber of the board's appends each entry its commits offer
 * (one begun is appended whole), and the board's close appends what is left. An entry leaves the outbox once the store
 * has it, so an empty outbox says the store holds every commit made (an event log's sync waits for it as it ends). A
 * commit that finds the outbox full waits for the store. The close shuts the outbox once it finds it empty, so a commit
 * that waited then has its entry kept too, and one made after the close waits for no store.
 */
const keep = <M, E>(live: Live<M, E>, fork: Fork) =>
  Effect.gen(function*() {
    const store = yield* Effect.serviceOption(Persistence)
    const outbox = live.outbox
    if (Option.isNone(store) || outbox === undefined) return
    const append = ({ entry, origin }: Outgoing) =>
      origin === undefined
        ? store.value.append(entry)
        : Effect.provideService(store.value.append(entry), Origin, origin)
    const left = Effect.tx(
      Effect.tap(TxQueue.clear(outbox), (rest) => (rest.length === 0 ? TxQueue.shutdown(outbox) : Effect.void))
    )
    const emptied: Effect.Effect<void> = Effect.flatMap(left, (rest) =>
      rest.length === 0
        ? Effect.void
        : Effect.andThen(Effect.forEach(rest, append, { concurrency: 1, discard: true }), emptied))
    yield* Effect.addFinalizer(() => emptied)
    yield* fork(
      Effect.forever(Effect.uninterruptibleMask((restore) =>
        Effect.andThen(Effect.flatMap(restore(TxQueue.peek(outbox)), append), TxQueue.take(outbox))
      ))
    )
  })

/** Every event told from when it is read: the bus's own queue for the reader, ended when the board closes. */
const eventsOf = (bus: TxPubSub.TxPubSub<Event>): Stream.Stream<Event> =>
  Stream.unwrap(Effect.map(TxPubSub.subscribe(bus), (queue) => Stream.fromEffectRepeat(TxQueue.take(queue)))).pipe(
    Stream.catchCause((cause) => (Cause.hasInterruptsOnly(cause) ? Stream.empty : Stream.failCause(cause)))
  )

/** Every form of the document the board stands at, while it has no width: drawn where the document changes (`formed`). */
const formsOf = <M, E>(live: Live<M, E>): ViewAdapter<M>["forms"] => () => Ref.getUnsafe(live.actor).forms?.forms ?? []

/** What an agent sees when it looks: the document and its drawing as committed. */
const snapshotOf = <M, E>(live: Live<M, E>): Effect.Effect<Snapshot<M>> =>
  Effect.map(baseOf(live), ({ doc, drawn }) => ({
    model: doc.model,
    version: doc.version,
    problems: drawn.problems,
    description: drawn.scene.description,
    svg: Svg.write(drawn.scene)
  }))

/**
 * What a view reads of the board (`Board.viewAdapter`). Its `changes` carry, beside the state's, the frames and a
 * film's pictures, each new announcement of the board's own voice (`Live.heard`), which the view's live region shows:
 * none where the page's announcer speaks, and none said before they are read.
 */
const adapterOf = <M, E>(
  live: Live<M, E>,
  dispatch: (input: Input) => Effect.Effect<void>,
  resize: ViewAdapter<M>["resize"]
): ViewAdapter<M> => {
  const frames = Stream.fromPubSub(live.frames)
  const heard = live.heard === undefined ? [] : [Stream.drop(SubscriptionRef.changes(live.heard), 1)]
  const changes: ReadonlyArray<Stream.Stream<unknown>> = [
    SubscriptionRef.changes(live.ref),
    frames,
    Stream.fromPubSub(live.shows),
    ...heard
  ]
  return {
    state: live.ref,
    frames,
    onScreen: () => Ref.getUnsafe(live.actor).onScreen,
    dispatch,
    resize,
    snapshot: snapshotOf(live),
    moves: (part) => movable(live, SubscriptionRef.getUnsafe(live.ref), part),
    pin: live.options.pin === true,
    shown: () => Option.fromUndefinedOr(Ref.getUnsafe(live.actor).shown),
    changes: Stream.mergeAll(changes, { concurrency: changes.length }),
    forms: formsOf(live),
    camera: live.camera,
    wheelBehavior: live.options.camera?.wheelBehavior
  }
}

/**
 * The camera followed: each change the page or a minimap makes publishes the state, the hover read again under the
 * mouse's last point (`rehover`); one the board made itself (`Live.own`: framing the drawing, an input's move), its
 * state published already, is passed over once. A zoom not yet said is said in whole percent, as the board's view
 * said it till M2.
 */
const followed = <M, E>(live: Live<M, E>): Effect.Effect<void> =>
  Effect.suspend(() => {
    let said = percentOf(SubscriptionRef.getUnsafe(live.camera).zoom)
    return Stream.runForEach(SubscriptionRef.changes(live.camera), (camera) =>
      Effect.andThen(
        live.own.delete(camera) ? Effect.void : rehover(live),
        Effect.suspend(() => {
          const zoom = percentOf(camera.zoom)
          if (zoom === said) return Effect.void
          said = zoom
          return say(live, zoomed(zoom), "zoom")
        })
      ))
  })

/** What every board inherits: `pipe`. */
class Piped extends /*#__PURE__*/ Pipeable.Class {}

/** The board's handle: its fields reach the live context, so a copy or a wrapper that forwards them is a board too. */
const boardOf = <M, E>(
  live: Live<M, E>,
  input: (event: Input) => Effect.Effect<void>,
  resize: (width: number, sizes?: Readonly<Record<string, Size>>) => Effect.Effect<void>,
  camera: SubscriptionRef.SubscriptionRef<Camera.Camera>
): Board<M> => {
  const edit = (target: "model" | "look"): Board<M>["edit"] => (patch, o) =>
    Commits.change(live, { _tag: "Do", target, patch: () => Option.some(patch), base: o?.base, by: o?.by ?? "user" })
  const update: Board<M>["update"] = (f, o) =>
    Commits.change(live, {
      _tag: "Do",
      target: "model",
      patch: (doc) =>
        Option.liftPredicate(live.diagram.differ.diff(doc.model, f(doc.model)), Array.isReadonlyArrayNonEmpty),
      base: undefined,
      by: o?.by ?? "user"
    })
  // The state as published, as no transaction runs here: its `hlc` is the last write's, which another replica's time
  // heard since (`Commits.hear`) moves only at the next.
  const json = () => {
    const { hlc, selection, version } = SubscriptionRef.getUnsafe(live.ref)
    return { _id: "Board", version, hlc, selection }
  }
  const own: Omit<Board<M>, "pipe"> = {
    [TypeId]: TypeId,
    state: live.ref,
    camera,
    events: eventsOf(live.bus),
    frames: Stream.fromPubSub(live.frames),
    viewAdapter: adapterOf(live, input, resize),
    edit: edit("model"),
    update,
    modify: (optic, f, o) => update(optic.modify(f), o),
    restyle: edit("look"),
    input,
    select: (selection) => set(live, { selection }),
    resize,
    undo: Effect.ignore(Commits.change(live, { _tag: "Undo" })),
    redo: Effect.ignore(Commits.change(live, { _tag: "Redo" })),
    snapshot: snapshotOf(live),
    batch: (effect, options) => Commits.batch(live, effect, options),
    mark: (name) => Commits.mark(live, name),
    squashToMark: (name) => Commits.squashToMark(live, name),
    bailToMark: (name) => Commits.bailToMark(live, name),
    toJSON: json,
    toString: () => Inspectable.toStringUnknown(json()),
    [Inspectable.NodeInspectSymbol]: json
  }
  return Object.assign(new Piped(), own, { [LIVE]: live })
}

/** A board for a model, and whether it is idle; it lives as long as the scope. */
export const make = <M, E, R>(
  diagram: Diagram.Diagram<M, E>,
  model: M,
  options: Options<M, R>,
  log?: Log,
  seams: Seams = {}
): Effect.Effect<Made<M, E>, never, Scope.Scope | Text.TextMetrics | R> =>
  Effect.gen(function*() {
    const { live, theme } = yield* liveFor(diagram, model, options, log, seams)
    yield* formed(live)
    const fork = seams.fork ?? forkScoped
    const mailbox = live.mailbox
    const host = hostOf(live)
    yield* Effect.addFinalizer(() =>
      Effect.all(
        [
          abortDrag(live),
          Queue.shutdown(mailbox),
          TxPubSub.shutdown(live.bus),
          PubSub.shutdown(live.frames),
          PubSub.shutdown(live.shows)
        ],
        { concurrency: 1, discard: true }
      )
    )
    yield* keep(live, fork)
    yield* fork(
      Effect.forever(Effect.flatMap(Queue.take(mailbox), (message) => handling(live, stepped(live, host, message))))
    )
    const input = (event: Input) => offered(live, event)
    // A newer size interrupts the stale layout: one re-form at a time, the latest wins. Inside the page's `accept`,
    // whose change waits on the drawing it read, a re-form is skipped.
    const resizing = yield* FiberHandle.make<void, never>()
    const resize = (width: number, measured?: Readonly<Record<string, Size>>) =>
      Effect.flatMap(Commits.accepting(live), (inside) =>
        inside
          ? Effect.void
          : FiberHandle.run(resizing, reform(live, width, measured)).pipe(Effect.flatMap(Fiber.await), Effect.asVoid))
    const camera = live.camera
    yield* fork(followed(live))
    if (Option.isSome(theme)) {
      yield* fork(Stream.runForEach(SubscriptionRef.changes(theme.value.current), (next) => retheme(live, next)))
    }
    return { board: boardOf(live, input, resize, camera), live }
  })

/** A board that keeps its log, and says when it is idle (`Board.makeRecorded`), its mutants at `seams`. */
export const makeRecorded = <M, E, R>(
  diagram: Diagram.Diagram<M, E>,
  model: M,
  options: Options<M, R>,
  seams: Seams = {}
): Effect.Effect<Recorded<M>, never, Scope.Scope | Text.TextMetrics | R> =>
  Effect.gen(function*() {
    const log: Log = { events: yield* TxQueue.unbounded<Event>(), told: [], frames: [] }
    const { board, live } = yield* make(diagram, model, options, log, seams)
    const events = Effect.flatMap(TxQueue.clear(log.events), (fresh) =>
      Effect.sync(() => {
        log.told.push(...fresh)
        return [...log.told]
      }))
    return {
      board,
      settle: settled(live),
      events,
      frames: Effect.sync(() => [...log.frames]),
      cost: () => Ref.getUnsafe(live.actor).cost
    }
  })
