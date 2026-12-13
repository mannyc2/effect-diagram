/**
 * The live board's context, which every step of the session shares (`Live`): its type and options, its state, its
 * streams, the drag it holds, its history and what it costs. With it, the small steps every other part takes: draw,
 * set the state, show a frame, tell an event, take the lock.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import type * as Patch from "@effect-diagram/doc/Patch"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Drag from "@effect-diagram/drag/Drag"
import type * as Layout from "@effect-diagram/layout/Layout"
import type * as Camera from "@effect-diagram/scene/Camera"
import type * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import type * as FiberHandle from "effect/FiberHandle"
import type * as Latch from "effect/Latch"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as PubSub from "effect/PubSub"
import * as Record from "effect/Record"
import type * as Scope from "effect/Scope"
import type * as Semaphore from "effect/Semaphore"
import * as SubscriptionRef from "effect/SubscriptionRef"
import type * as TxPubSub from "effect/TxPubSub"
import type * as TxRef from "effect/TxRef"
import type { Hlc } from "../../Hlc.ts"
import type { Author, Event, Hosted, Interaction, Options, Size, State } from "./boardTypes.ts"
import type { PersistenceService } from "./persistence.ts"

export const IDLE: Interaction = { _tag: "Idle" }

export const issue = (message: string, at = ""): Problem.Problem => Problem.make("wrong-value", at, message)
export const invalid = (message: string, at = "") =>
  new Problem.DiagramError({ reason: new Problem.Invalid({ problems: [issue(message, at)] }) })

export const presentParts = (scene: Scene.Scene): Set<string> => {
  const out = new Set<string>()
  for (const m of scene.marks) if (m.part !== undefined) out.add(m.part)
  return out
}

/** Measured sizes (in CSS px, converted to scene units by `fit.scale`) as `Size` rules with qualified part keys. */
const sized = (scene: Scene.Scene, sizes: Readonly<Record<string, Size>>): Layout.Settings | undefined => {
  const scale = scene.fit.scale > 0 && Number.isFinite(scene.fit.scale) ? scene.fit.scale : 1
  const rules: Array<Layout.Rule> = []
  for (const [key, size] of Record.toEntries(sizes)) {
    const m = Drag.mainMarks(scene).get(key)
    const b = m && Scene.bounds([m])
    if (b === undefined) continue
    const rawW = size.width === undefined ? undefined : size.width / scale
    const rawH = size.height === undefined ? undefined : size.height / scale
    const width = rawW !== undefined && Number.isFinite(rawW) && rawW > b.width ? rawW : undefined
    const height = rawH !== undefined && Number.isFinite(rawH) && rawH > b.height ? rawH : undefined
    if (width !== undefined || height !== undefined) {
      rules.push({
        _tag: "Size",
        targets: [key],
        ...(width !== undefined && { width }),
        ...(height !== undefined && { height })
      })
    }
  }
  return rules.length === 0 ? undefined : { rules }
}

export interface Step {
  readonly undo: Patch.Patch
  readonly target: "model" | "look"
}

/**
 * The board's document as its commits see it (`Live.doc`, a `TxRef`): the version and the clock time of the last
 * edit. A commit reads it, checks the version it built on is still the version (compare and set), and writes the next
 * in one transaction, publishing what it committed (`Commit`) in the same one.
 */
export interface Doc {
  readonly version: number
  readonly hlc: Hlc
}

/** One committed edit, as a sync or a log reads it (`Live.commits`). */
export interface Commit {
  readonly version: number
  readonly hlc: Hlc
  readonly target: "model" | "look"
  readonly patch: Patch.Patch
  readonly by: Author
}

/** Each run of steps on one target, from `from` on, as one step: the later's undo first, then the earlier's. */
export const mergeFrom = <M, E>(live: Live<M, E>, from: number): void => {
  const tail = live.done.splice(Math.max(0, from))
  const merged: Array<Step> = []
  for (const step of tail) {
    const last = merged[merged.length - 1]
    if (last !== undefined && last.target === step.target) {
      merged[merged.length - 1] = { target: step.target, undo: [...step.undo, ...last.undo] }
    } else merged.push(step)
  }
  live.done.push(...merged)
}

/** How a batch keeps its edits in the history (`Board.batch`): each its own step, one step, or none. */
export type History = "record" | "ignore" | "squash"

/** A batch running on a fiber: the board it is for and how it keeps history. */
export interface Batch {
  readonly live: object
  readonly history: History
}

/**
 * The batches the current fiber is inside, innermost last: what an edit reads to know how its history is kept. A
 * fiber's own, so a batch never groups another fiber's edits.
 */
export class Batching extends /*#__PURE__*/ Context.Reference<ReadonlyArray<Batch>>(
  "~effect-diagram/board/Batching",
  { defaultValue: () => [] }
) {}

/**
 * A landed change, each path a position in the document as its operation found it: what a rebase moves past
 * (`Patch.rebase`).
 */
type Landed = { readonly version: number; readonly target: "model" | "look"; readonly ops: Patch.Patch }

/** Who started the held drag: a pointer by its id, or the keyboard (eliminates sentinel `pointer: -1`). */
type Source =
  | { readonly _tag: "Pointer"; readonly id: number }
  | { readonly _tag: "Keyboard" }

/**
 * A character's drag as the board plays it (`move.ts`): a change of its state as its move (`Drag.Target.move`), each
 * state drawn as the drag draws its states, and the state a frame shows, made from the drag's start.
 */
export interface Mover<M> {
  readonly move: (from: M, to: M) => Effect.Effect<Drag.Played<M>, never, Text.TextMetrics>
  readonly render: (model: M) => Effect.Effect<Scene.Scene, never, Text.TextMetrics>
  /** The state a frame shows (`Drag.Frame.shown`); undefined where the model refuses it. */
  readonly shownIn: (frame: Drag.Frame) => M | undefined
}

/** Lifecycle of a held interaction: pressed within slop, or actively dragging with session + child scope + frame. */
type DragPhase<M> =
  | { readonly _tag: "Pressed" }
  | {
    readonly _tag: "Dragging"
    readonly session: Drag.Session<M>
    readonly scope: Scope.Closeable
    /** A character's, which plays its changes as its move; none for a plain type, or for less motion. */
    readonly mover: Mover<M> | undefined
    frame: Drag.Frame
  }

export interface Held<M> {
  readonly part: string
  readonly source: Source
  readonly from: Scene.Point
  readonly start: Scene.Scene
  readonly baseVersion: number
  /** The part's drag for this press on `start`, built to test the press and handed to the session. */
  readonly spec: Drag.Spec<M>
  /** The part was the selection before this press: with `pin`, a press that drags nothing lets it go. */
  readonly was: boolean
  phase: DragPhase<M>
}

/** A live board's parts, shared by the steps below: the board's `Hosted` context. */
export interface Live<M, E> extends Hosted {
  readonly diagram: Diagram.Diagram<M, E>
  /** The page's options; its `accept` already has the services it needs, provided where the board was made. */
  readonly options: Options<M>
  /** The document's version and clock (`Doc`), committed by compare and set in a transaction. */
  readonly doc: TxRef.TxRef<Doc>
  /** Every commit, published in its transaction; bounded, so a slow reader drops the oldest, never blocks a commit. */
  readonly commits: TxPubSub.TxPubSub<Commit>
  /** This replica's id on the clock (`Options.replica`). */
  readonly replica: string
  /** Where the view looks (`Board.camera`). */
  readonly camera: SubscriptionRef.SubscriptionRef<Camera.Camera>
  /** History marks by name: how many steps the history had when each was set (`Board.mark`). */
  readonly marks: Map<string, number>
  /** Where commits are kept, when the host provides `Board.Persistence`. */
  readonly persistence: Option.Option<PersistenceService>
  readonly scope: Scope.Scope
  readonly services: Context.Context<Text.TextMetrics>
  readonly ref: SubscriptionRef.SubscriptionRef<State<M>>
  readonly events: PubSub.PubSub<Event>
  readonly frames: PubSub.PubSub<Scene.Scene>
  readonly playing: FiberHandle.FiberHandle<void, never>
  readonly lock: Semaphore.Semaphore
  /** Fiber currently holding `lock`, used to fail fast instead of deadlocking on re-entrant edits inside `accept`. */
  lockOwner: object | undefined
  readonly done: Array<Step>
  readonly undone: Array<Step>
  readonly log: Log | undefined
  onScreen: Scene.Scene
  sceneProblems: ReadonlyArray<Problem.Problem>
  held?: Held<M> | undefined
  sizes: Readonly<Record<string, Size>>
  /** The changes landed lately, as many as the history keeps, for a patch made against an older version. */
  readonly landed: Array<Landed>
  /**
   * Which parts move in the scene last asked about, as far as the keys have walked: a pure memo (a part moves or not
   * in a scene whatever asked before), dropped when another scene is asked about.
   */
  moves: { readonly scene: Scene.Scene; readonly known: Map<string, boolean> } | undefined
  /** Inputs offered and not yet handled. */
  pending: number
  /** The transition playing, if any, and whether it is computing a frame (not waiting for the next). */
  play?: object | undefined
  busy: boolean
  /** The state a character's move drew last, with its drawing: the state on screen while that drawing is. */
  drawnAs?: { readonly scene: Scene.Scene; readonly model: M } | undefined
  /** Open when `pending === 0 && !busy`; awaited by `TestSession.settle` instead of busy-spinning. */
  readonly settled: Latch.Latch
  /** What presses cost (`TestBoard`): the draws run, a drag's renders among them, and the states the last press reached. */
  readonly cost: { draws: number; reached: number }
}

/** Whether a board's hosted context is its live context: every one `Board.make` gives is. */
const isLive = (hosted: Hosted): hosted is Live<unknown, unknown> =>
  Predicate.hasProperty(hosted, "ref") && Predicate.hasProperty(hosted, "diagram")

/** The live context behind a board's view adapter (`ViewAdapter.hosted`), or a defect: only `Board.make` makes one. */
export const liveOf = (hosted: Hosted): Live<unknown, unknown> =>
  Option.getOrThrowWith(
    Option.liftPredicate(hosted, isLive),
    () => new Error("a board's live context is made by Board.make")
  )

export const syncLatch = <M, E>(live: Live<M, E>) => {
  if (live.pending === 0 && !live.busy) live.settled.openUnsafe()
  else live.settled.closeUnsafe()
}

export const historyCap = <M>(options: Options<M>): number => {
  const raw = options.history ?? 100
  return Number.isFinite(raw) ? Math.max(0, Math.floor(raw)) : 100
}

/** Acquires `live.lock`, rejecting same-fiber re-entrancy (e.g. calling `edit`/`restyle` inside `accept`). */
export const withLock = <M, E, A, Err>(
  live: Live<M, E>,
  body: Effect.Effect<A, Err>
): Effect.Effect<A, Err | Problem.DiagramError> =>
  Effect.withFiber<A, Err | Problem.DiagramError>((fiber) => {
    if (live.lockOwner === fiber) {
      return Effect.fail(invalid("cannot edit or restyle re-entrantly inside accept"))
    }
    return live.lock.withPermit(
      Effect.acquireUseRelease(
        Effect.sync(() => {
          live.lockOwner = fiber
        }),
        () => body,
        () =>
          Effect.sync(() => {
            if (live.lockOwner === fiber) live.lockOwner = undefined
          })
      )
    )
  })

/** Every event and frame, oldest first, as they happen (for `TestSession`). */
export interface Log {
  readonly events: Array<Event>
  readonly frames: Array<Scene.Scene>
}

/**
 * A drawing, each card at least as big as the page measured it on the scene before (`last`). An edit (`near`)
 * starts from that scene, so it moves only what it must; a re-form draws as a fresh board does.
 */
export const draw = <M, E>(
  live: Live<M, E>,
  model: M,
  look: Look.Look,
  width?: number,
  last?: Scene.Scene,
  near = false
) => Effect.map(drawOf(live, model, look, width, last, near), (drawn) => (live.cost.draws++, drawn))

/** A drawing as `draw` makes it, not counted among the board's draws: what a film of the board lands a drop with. */
export const drawOf = <M, E>(
  live: Live<M, E>,
  model: M,
  look: Look.Look,
  width?: number,
  last?: Scene.Scene,
  near = false
) =>
  Diagram.drawTotal(live.diagram, model, {
    look,
    width,
    previous: near ? last : undefined,
    layout: last && sized(last, live.sizes)
  }).pipe(Effect.provideContext(live.services))

export const set = <M, E>(live: Live<M, E>, next: Partial<State<M>>) =>
  SubscriptionRef.update(live.ref, (s) => ({ ...s, ...next }))

export const emit = <M, E>(live: Live<M, E>, scene: Scene.Scene) =>
  Effect.suspend(() => (live.onScreen = scene, live.log?.frames.push(scene), PubSub.publish(live.frames, scene)))

export const tell = <M, E>(live: Live<M, E>, event: Event) =>
  Effect.suspend(() => (live.log?.events.push(event), PubSub.publish(live.events, event)))
