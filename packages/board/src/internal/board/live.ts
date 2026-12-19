/**
 * The live board's context, which every step of the session shares (`Live`): its type and options; its document and
 * the drawing of it, in `TxRef`s only a commit writes and only a transaction reads; what its actor keeps beside them
 * (`actor.ts`); the state a view reads, published from them; its streams. With it, the small steps every other part
 * takes: draw, publish the state, show a frame, tell an event, put a message in the mailbox, run a commit's transaction.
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
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import type * as FiberHandle from "effect/FiberHandle"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as PubSub from "effect/PubSub"
import * as Queue from "effect/Queue"
import * as Record from "effect/Record"
import * as Ref from "effect/Ref"
import type * as Scope from "effect/Scope"
import * as ScopedRef from "effect/ScopedRef"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as TxPubSub from "effect/TxPubSub"
import * as TxQueue from "effect/TxQueue"
import * as TxRef from "effect/TxRef"
import { hoveredPart, isDragging, isHover, isInteraction, matchInteraction } from "../stage/stageTypes.ts"
import type * as A11y from "./a11y.ts"
import { type Acting, type ActorState, amend, dragOf, drew, heldOf, letGo, restatus } from "./actor.ts"
import type {
  AcceptResult,
  Author,
  Binding,
  BoardDoc,
  Change,
  Event,
  History,
  Input,
  Interaction,
  Options,
  Size,
  State
} from "./boardTypes.ts"
import type * as Conflict from "./conflict.ts"
import type { Marks } from "./history.ts"
import type { Tally } from "./observed.ts"
import type { Outgoing } from "./persistence.ts"
import { changed, invalidated, type Reactive } from "./reactive.ts"
import { atHome, home, sceneAt } from "./space.ts"
import { labelOf, selected, unpinned } from "./words.ts"

export const IDLE: Interaction = { _tag: "Idle" }

const isIdle = /*#__PURE__*/ isInteraction("Idle")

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

/** The drawing of the committed document: its scene, the problems drawing it found, and the width it is drawn for. */
export interface Drawn {
  readonly scene: Scene.Scene
  readonly problems: ReadonlyArray<Problem.Problem>
  readonly width: number | undefined
}

/**
 * A landed change, each path a position in the document as its operation found it: what a rebase moves past
 * (`Patch.rebase`).
 */
export interface Landed {
  readonly version: number
  readonly target: "model" | "look"
  readonly ops: Patch.Patch
}

/** What a change read before it was made: the document, its drawing and the changes landed lately, as committed. */
export interface Base<M> {
  readonly doc: BoardDoc<M>
  readonly drawn: Drawn
  readonly landed: ReadonlyArray<Landed>
}

/** The document as committed now. */
export const docOf = <M, E>(live: Live<M, E>): Effect.Effect<BoardDoc<M>> => Effect.tx(TxRef.get(live.doc))

/** The committed drawing's scene now: what a change plays to, read again as it plays (`play.ts`). */
export const drawnScene = <M, E>(live: Live<M, E>): Effect.Effect<Scene.Scene> =>
  Effect.tx(Effect.map(TxRef.get(live.drawn), (drawn) => drawn.scene))

/** The document, its drawing and the changes landed lately, as committed now, read in one transaction. */
export const baseOf = <M, E>(live: Live<M, E>): Effect.Effect<Base<M>> =>
  Effect.tx(Effect.gen(function*() {
    return {
      doc: yield* TxRef.get(live.doc),
      drawn: yield* TxRef.get(live.drawn),
      landed: yield* TxRef.get(live.landed)
    }
  }))

/**
 * A change made ready outside any transaction (`commit.ts`): what it lands, and how; the drawing of what it lands; and
 * the history it leaves, worked out from the history its commit reads (none when that history moved so that the change
 * must be made again).
 */
export interface Prepared<M> {
  readonly base: Base<M>
  readonly target: "model" | "look"
  readonly patch: Patch.Patch
  readonly by: Author
  readonly model: M
  readonly look: Look.Look
  readonly drawn: Drawn
  /** The patch as positions (`positions`), for a later patch made against an older version. */
  readonly ops: Patch.Patch
  readonly history: (history: History) => Option.Option<History>
  /**
   * A pull's (`commit.ts`'s `Pull`, `EventLog.sync`): what other replicas' edits leave, already in the host's event log,
   * so its commit offers the store no entry.
   */
  readonly pulled?: boolean | undefined
  /**
   * What the change went through, while a sink takes its events (`observed.ts`): its commit's transaction counts each
   * of its runs past the first there. None with no sink.
   */
  readonly tally?: Tally | undefined
}

/**
 * How a commit came out: landed, the document it left and whether the part under the mouse went with the scene; the
 * document moved past the version the change was made on; or the change must be made again on the document now (its
 * look, its drawing or its history moved, its version did not).
 */
export type Outcome<M> =
  | { readonly _tag: "Landed"; readonly doc: BoardDoc<M>; readonly hoverGone: boolean }
  | { readonly _tag: "Moved"; readonly version: number }
  | { readonly _tag: "Retry" }

/** Commits a prepared change (`commit.ts`'s `commit`): the seam where `test/board/` plants a split commit. */
export type Commit = <M, E>(live: Live<M, E>, prepared: Prepared<M>) => Effect.Effect<Outcome<M>>

/** Every event told and frame shown, oldest first (`Board.makeRecorded`): a commit's event is logged in its transaction. */
export interface Log {
  readonly events: TxQueue.TxQueue<Event>
  readonly told: Array<Event>
  readonly frames: Array<Scene.Scene>
}

/** What the board's mailbox reads in order: an input, or a drag in hand to rebase onto the document now. */
export type Message = Input | { readonly _tag: "Rebase" }

/** The mailbox's message to rebase the drag in hand. */
export const REBASE: Message = { _tag: "Rebase" }

/** A live board's parts, shared by the steps below. */
export interface Live<M, E> extends Acting<M> {
  readonly diagram: Diagram.Diagram<M, E>
  readonly options: Omit<Options<M>, "accept">
  /** The drags (`Options.target`, else the diagram's own). */
  readonly target: Diagram.DragTarget<M>
  /** The page's veto, given the services it was made with (`Options.accept`). */
  readonly accept: ((change: Change<M>) => Effect.Effect<AcceptResult>) | undefined
  readonly bindings: ReadonlyArray<Binding<M>>
  /** The most rounds the bindings react in after one edit (`commit.ts`'s `ROUNDS`, or a test's mutant). */
  readonly rounds: number
  readonly scope: Scope.Scope
  /**
   * The services the board draws with, picked by name from those it was made with (`board.ts`'s `DRAWS_WITH`), over the
   * ones of the fiber that draws.
   */
  readonly services: Context.Context<Text.TextMetrics>
  /**
   * The inputs and the rebases, read in order by one fiber. Bounded: an input waits for room (`offered`), and what the
   * board itself puts there does not (`post`), as its reader would wait on itself.
   */
  readonly mailbox: Queue.Queue<Message>
  /** The camera a page moves (`Board.camera`); the state shows it. */
  readonly camera: SubscriptionRef.SubscriptionRef<Camera.Camera>
  /** The scope of the drag in hand, its session in it: a new drag's replaces it, a drag's end closes it. */
  readonly drag: ScopedRef.ScopedRef<Option.Option<Drag.Session<M, Diagram.Choice>>>
  /** The document: one commit writes it whole (`commit.ts`). */
  readonly doc: TxRef.TxRef<BoardDoc<M>>
  /** The document's drawing, written with it. */
  readonly drawn: TxRef.TxRef<Drawn>
  /** The changes landed lately, as many as the history keeps, for a patch made against an older version. */
  readonly landed: TxRef.TxRef<ReadonlyArray<Landed>>
  /** Every event, told in the transaction a commit lands in: what `Board.events` reads. */
  readonly bus: TxPubSub.TxPubSub<Event>
  /** Each commit's entry for the host's `Persistence`, offered in its transaction; none without one. */
  readonly outbox: TxQueue.TxQueue<Outgoing> | undefined
  readonly log: Log | undefined
  /** The state, published from the document and its drawing (`publish`). */
  readonly ref: SubscriptionRef.SubscriptionRef<State<M>>
  /** The host's `Reactivity`, where it gives one: told what each published write changed (`reactive.ts`). */
  readonly reactive: Reactive | undefined
  /**
   * What the board says aloud (`say`): the page's `A11y.Announcer`, where it gives one, else the board's own, which
   * writes `heard`.
   */
  readonly voice: A11y.Announcer["Service"]
  /**
   * What the board's own voice said last (`A11y.layerRef` over it), where the page gave no announcer: its view's live
   * region shows it, each new one coming on `ViewAdapter.changes`. None where the page's announcer speaks.
   */
  readonly heard: SubscriptionRef.SubscriptionRef<A11y.Announcement | undefined> | undefined
  readonly frames: PubSub.PubSub<Scene.Scene>
  /** The pictures a film shows over the board (`Board.host`); the one shown last is `ActorState.shown`. */
  readonly shows: PubSub.PubSub<Scene.Scene>
  readonly playing: FiberHandle.FiberHandle<void, never>
  /** The undo steps kept (`Options.history`). */
  readonly cap: number
  /** The model and look the board was made with: where a replica's event log replays from (`EventLog.sync`). */
  readonly made: Pick<BoardDoc<M>, "model" | "look">
  readonly marks: Marks
  readonly commit: Commit
  /** How a drag in hand meets changes landed under it (`Conflict.decide`, or a test's mutant). */
  readonly decide: Conflict.Rule
  /** How a drag reads the board's camera (`space.ts`'s `dragCamera`, or a test's mutant). */
  readonly dragCamera: (camera: Camera.Camera, scene: Scene.Scene) => Camera.Camera
  /** Whether the reader asks for less motion (`Preferences`), as they ask now. */
  readonly reduced: () => boolean
  /**
   * The cameras the board moved itself to in a write that publishes them (`write`): to frame the drawing it follows
   * (`framing`), which re-hovers nothing, or an input's move, re-hovered in the same step (`rehover`). The camera's
   * follower (`board.ts`) passes over each once, taking it out, as the state shows it already, however many come
   * before it wakes; the page's or a minimap's move re-hovers there, though it sets a camera the board made before.
   */
  readonly own: WeakSet<Camera.Camera>
  /** Which parts move, in each scene asked about: a pure memo, as a part moves or not in a scene whatever asked before. */
  readonly moves: WeakMap<Scene.Scene, Map<string, boolean>>
}

/**
 * Draws every form of the document as committed, while the board is drawn at no width (`ViewAdapter.forms`, which a
 * view's render reads, plainly): again only when the document's model or look moved, and kept only while the document
 * still holds what they were drawn from and the board still has no width. A board drawn at a width keeps none.
 */
export const formed = <M, E>(live: Live<M, E>): Effect.Effect<void> =>
  Effect.gen(function*() {
    const { doc, drawn } = yield* baseOf(live)
    if (drawn.width !== undefined) return yield* amend(live, { forms: undefined })
    const was = (yield* Ref.get(live.actor)).forms
    if (was !== undefined && was.model === doc.model && was.look === doc.look) return
    const all = yield* Effect.provideContext(
      Diagram.responsive(live.diagram, doc.model, { look: doc.look, min: 320, max: 1440 }),
      live.services
    )
    const now = yield* baseOf(live)
    const moved = now.doc.model !== doc.model || now.doc.look !== doc.look
    if (now.drawn.width !== undefined || moved) return yield* formed(live)
    const forms = Array.map(all, (d) => ({ from: d.from, scene: d.drawn.scene }))
    yield* amend(live, { forms: { model: doc.model, look: doc.look, forms } })
  })

/**
 * Where a board keeps its live context for the board's own functions that replay or host it (`Board.cast`, `host`,
 * `landed`): a field of the board's own, which a copy, a spread or a forwarding proxy of the board keeps. A view reads
 * a board only through its `viewAdapter`.
 */
export const LIVE: unique symbol = /*#__PURE__*/ Symbol("effect-diagram/board/Live")

const isLive = (u: unknown): u is Live<unknown, unknown> =>
  Predicate.hasProperty(u, "doc") && Predicate.hasProperty(u, "diagram") && Predicate.hasProperty(u, "ref")

/** The live context behind a board, or a defect: only `Board.make` makes a board. */
export const liveOf = (board: object): Live<unknown, unknown> =>
  Option.getOrThrowWith(
    Option.liftPredicate(Predicate.hasProperty(board, LIVE) ? board[LIVE] : undefined, isLive),
    () => new Error("a board's live context is made by Board.make")
  )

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
) => Effect.tap(drawOf(live, model, look, width, last, near), () => drew(live))

/** A drawing as `draw` makes it, not counted among the board's draws: what a film of the board lands a drop with. */
export const drawOf = <M, E>(
  live: Live<M, E>,
  model: M,
  look: Look.Look,
  width?: number,
  last?: Scene.Scene,
  near = false
) =>
  Effect.flatMap(Ref.get(live.actor), ({ sizes }) =>
    Diagram.drawTotal(live.diagram, model, {
      look,
      width,
      previous: near ? last : undefined,
      layout: last && sized(last, sizes)
    })).pipe(Effect.provideContext(live.services))

/** Ends the held drag, if any, without playing a transition: its scope closed, its session with it. */
export const abortDrag = <M, E>(live: Live<M, E>): Effect.Effect<void> =>
  Effect.flatMap(
    letGo(live),
    (h) => (dragOf(h) === undefined ? Effect.void : ScopedRef.set(live.drag, Effect.succeedNone))
  )

/** The middle of a part's main mark: where the keys pick the part up, and a press tests whether it moves. */
export const middle = (scene: Scene.Scene, part: string): Scene.Point | undefined => {
  const m = Drag.mainMarks(scene).get(part)
  if (m === undefined) return undefined
  const b = Scene.bounds([m])
  return { x: b.x + 0.5 * b.width, y: b.y + 0.5 * b.height }
}

/**
 * The part's drag for a press at `at` (a scene point) and how many actions it reaches; undefined where none of them
 * changes the model (as `Diagram.moves` leaves out `stay`).
 */
export const pressed = <M, E>(
  live: Live<M, E>,
  s: State<M>,
  part: string,
  at: Scene.Point
): { readonly spec: Drag.Spec<M, Diagram.Choice>; readonly reached: number } | undefined => {
  const spec = live.target.specAt(s.model, s.scene, part, at)
  const reached = Drag.reach(spec, live.target)
  return Array.some(reached, (choice) => choice.patch.length > 0) ? { spec, reached: reached.length } : undefined
}

/** Whether a part moves, pressed at its centre; kept for the scene, so a walk tests each part once while drawn. */
export const movable = <M, E>(live: Live<M, E>, s: State<M>, part: string): boolean => {
  const known = live.moves.get(s.scene) ?? new Map<string, boolean>()
  live.moves.set(s.scene, known)
  const was = known.get(part)
  if (was !== undefined) return was
  const moves = pressed(live, s, part, middle(s.scene, part) ?? { x: 0, y: 0 }) !== undefined
  known.set(part, moves)
  return moves
}

/** Says `words` aloud under `key` (`drag`, `selection` or `zoom`, each throttled on its own); none says nothing. */
export const say = <M, E>(live: Live<M, E>, words: string, key: string): Effect.Effect<void> =>
  words === "" ? Effect.void : live.voice.announce(words, { key })

/**
 * What a change of the selection says once it is published, as the board's view said it till M2: the part now selected
 * (pinned where presses pin, and how Space takes it where it moves), or a pin let go. A change that begins or ends a
 * drag says nothing of the selection: the drag says its own words. Whether the part moves asks the page's drags, which
 * may throw: the words go unsaid and the defect is logged, the state published all the same.
 */
const told = <M, E>(live: Live<M, E>, before: State<M>, now: State<M>): Effect.Effect<void> => {
  const [was, part] = [before.selection[0], now.selection[0]]
  const pin = live.options.pin === true
  if (part === was || isDragging(before.interaction) || isDragging(now.interaction)) {
    return Effect.void
  }
  if (part === undefined) {
    return pin && was !== undefined ? say(live, unpinned(labelOf(before.scene, was)), "selection") : Effect.void
  }
  return Effect.catchDefect(
    Effect.suspend(() =>
      say(live, selected(labelOf(now.scene, part), pin, !pin && movable(live, now, part)), "selection")
    ),
    (defect) => Effect.logError("A board's words for its selection died: they go unsaid", defect)
  )
}

/** What the state holds of the view's own, beside the document, its drawing and the camera. */
type Viewing<M> = Pick<State<M>, "selection" | "interaction">

/**
 * The state as a view reads it: the document and its drawing as committed, and the camera, over the view's own (`s`'s
 * selection and interaction). A part the scene no longer draws is let go: unselected, no longer hovered; a drag no
 * longer held shows as idle once its end is settled: its drop's own commit, or the end itself (`ending`).
 */
const project = <M>(
  { doc, drawn }: Base<M>,
  camera: Camera.Camera,
  actor: ActorState<M>,
  s: State<M>
): State<M> => {
  const present = s.scene === drawn.scene ? undefined : presentParts(drawn.scene)
  const kept = (part: string) => present === undefined || present.has(part)
  const i = s.interaction
  const gone = (isDragging(i) && actor.held === undefined && !actor.ending) || (isHover(i) && !kept(i.part))
  return {
    ...s,
    model: doc.model,
    look: doc.look,
    version: doc.version,
    hlc: doc.hlc,
    canUndo: doc.history.done.length > 0,
    canRedo: doc.history.undone.length > 0,
    scene: drawn.scene,
    problems: drawn.problems,
    width: drawn.width,
    camera,
    selection: present === undefined ? s.selection : Array.filter(s.selection, kept),
    interaction: gone ? IDLE : i
  }
}

const sameInteraction = (a: Interaction, b: Interaction): boolean =>
  a === b || matchInteraction(a, {
    Idle: () => isIdle(b),
    Hover: (hover) => isHover(b) && hover.part === b.part,
    Dragging: (drag) => isDragging(b) && drag.part === b.part && drag.preview === b.preview
  })

const sameParts = /*#__PURE__*/ Array.makeEquivalence<string>((a, b) => a === b)

/** Whether a state says what another does: a write that changes nothing tells no reader. */
const same = <M>(a: State<M>, b: State<M>): boolean =>
  a.model === b.model && a.look === b.look && a.version === b.version && a.hlc === b.hlc &&
  a.canUndo === b.canUndo && a.canRedo === b.canRedo && a.scene === b.scene && a.problems === b.problems &&
  a.width === b.width && a.camera === b.camera && sameParts(a.selection, b.selection) &&
  sameInteraction(a.interaction, b.interaction)

/** The messages the mailbox holds before an input waits for room. */
export const MAILBOX = 256

const unpend = <M, E>(live: Live<M, E>) => restatus(live, (s) => ({ ...s, pending: s.pending - 1 }))

/**
 * The boards whose message the fiber handles (`handling`): the mailbox's reader, and every fiber it starts. An input
 * sent from there (the page's `accept` of a drop, say) does not wait for room, which only that reader makes.
 */
class Handling extends /*#__PURE__*/ Context.Reference<ReadonlyArray<object>>(
  "~effect-diagram/board/Handling",
  { defaultValue: () => [] }
) {}

/** A message put in the mailbox, waiting for room: pending from before it waits till it is handled, or is not put. */
const queued = <M, E>(live: Live<M, E>, message: Message): Effect.Effect<void> =>
  Effect.uninterruptibleMask((restore) =>
    Effect.gen(function*() {
      yield* restatus(live, (s) => ({ ...s, pending: s.pending + 1 }))
      yield* Effect.onExit(
        restore(Queue.offer(live.mailbox, message)),
        (exit) => (Exit.isSuccess(exit) && exit.value ? Effect.void : unpend(live))
      )
    })
  )

/**
 * A message put in the mailbox without waiting: where the mailbox is full, a fiber of the board's waits for room in the
 * caller's place, behind every message that waits already.
 */
const post = <M, E>(live: Live<M, E>, message: Message): Effect.Effect<void> =>
  Effect.asVoid(Effect.forkIn(queued(live, message), live.scope, { startImmediately: true }))

/** A message put in the mailbox: waits for room, but where the fiber handles one of the board's (`Handling`). */
export const offered = <M, E>(live: Live<M, E>, message: Message): Effect.Effect<void> =>
  Effect.flatMap(Handling, (all) => (all.includes(live) ? post(live, message) : queued(live, message)))

/** A message the mailbox's fiber handles (`handle`), no longer pending whatever its exit. */
export const handling = <M, E>(live: Live<M, E>, handle: Effect.Effect<void>): Effect.Effect<void> =>
  Effect.gen(function*() {
    yield* Effect.provideService(handle, Handling, [...(yield* Handling), live])
  }).pipe(Effect.ensuring(unpend(live)))

/**
 * A drag in hand made against a version a change has since landed on goes to the mailbox to be rebased onto the
 * document now (`input.ts`), in order with the inputs, once.
 */
export const due = <M, E>(live: Live<M, E>): Effect.Effect<void> =>
  Effect.uninterruptible(Effect.gen(function*() {
    if (dragOf(yield* heldOf(live)) === undefined) return
    const { version } = yield* docOf(live)
    const asks = yield* Ref.modify(live.actor, (a) => {
      const h = a.held
      return h === undefined || dragOf(h) === undefined || h.rebasing || h.baseVersion === version
        ? [false, a]
        : [true, { ...a, held: { ...h, rebasing: true } }]
    })
    if (asks) yield* post(live, REBASE)
  }))

/**
 * A camera that frames the scene on screen as drawn follows the drawing to the scene it is published with, the camera
 * it moves to kept as the board's own (`Live.own`); any other camera is left as it is, unpublished.
 */
const framing = <M, E>(live: Live<M, E>): Effect.Effect<void> =>
  Effect.gen(function*() {
    const shown = (yield* SubscriptionRef.get(live.ref)).scene
    const next = yield* drawnScene(live)
    if (shown === next) return
    yield* SubscriptionRef.updateSome(live.camera, (c) => {
      if (!atHome(c, shown)) return Option.none()
      const framed = home(next)
      live.own.add(framed)
      return Option.some(framed)
    })
  })

/** The part a state hovers, or none. */
const hovered = <M>(
  s: State<M>
): string | undefined => hoveredPart(s.interaction)

/**
 * The hover under the mouse's last point (`Pointers.mouse`), read through a state's own camera: the part there, or
 * none. The state's own interaction where the mouse has no point (none has moved, or it left the box) or a part is in
 * hand: pressed, dragged, or let go and not yet ended.
 */
const underMouse = <M, E>(live: Live<M, E>, actor: ActorState<M>, s: State<M>): Interaction => {
  const mouse = actor.pointers.mouse
  if (mouse === undefined || actor.held !== undefined || isDragging(s.interaction)) return s.interaction
  const part = Option.getOrUndefined(Scene.hit(s.scene, sceneAt(live.dragCamera(s.camera, s.scene), mouse.at)))?.part
  return part === undefined ? IDLE : { _tag: "Hover", part }
}

/**
 * What a write of the state asks: `next`'s changes to the view's own, a press's own (`quiet`), the camera moved to
 * `camera`, and the hover read again under the mouse (`rehover`).
 */
interface Ask<M> {
  readonly next?: Partial<Viewing<M>> | undefined
  readonly quiet?: boolean | undefined
  readonly camera?: Camera.Camera | undefined
  readonly rehover?: boolean | undefined
}

/**
 * Writes the state from the committed document and its drawing, as `publish` and `rehover` ask: the camera moved and
 * the hover read in the same step, under the state's lock. The state before, the state asked, and the state now: the one
 * before, published to no reader, where the write changes nothing (`same`). A host's `Reactivity` is told what changed
 * once it is published, and no interrupt parts the two.
 */
const write = <M, E>(live: Live<M, E>, ask: Ask<M>) =>
  Effect.gen(function*() {
    const { camera, next, quiet = false } = ask
    if (next?.selection !== undefined && !quiet) yield* amend(live, { press: undefined })
    yield* due(live)
    yield* framing(live)
    const moved = camera === undefined ? Effect.void : (live.own.add(camera), SubscriptionRef.set(live.camera, camera))
    const reactive = live.reactive
    const published = SubscriptionRef.modifySomeEffect(live.ref, (s) =>
      Effect.gen(function*() {
        yield* moved
        const base = yield* baseOf(live)
        const actor = yield* Ref.get(live.actor)
        const asked = next === undefined ? s : { ...s, ...next }
        const projected = project(base, yield* SubscriptionRef.get(live.camera), actor, asked)
        const now = ask.rehover === true
          ? { ...projected, interaction: underMouse(live, actor, projected) }
          : projected
        const keys = reactive === undefined ? [] : yield* changed(reactive, s, now, base.doc.history)
        return same(s, now)
          ? [[s, asked, s, keys] as const, Option.none<State<M>>()] as const
          : [[s, asked, now, keys] as const, Option.some(now)] as const
      }))
    const [before, asked, now] = yield* reactive === undefined
      ? published
      : Effect.uninterruptible(Effect.tap(published, ([, , , keys]) => invalidated(reactive, keys)))
    if (!quiet) yield* told(live, before, now)
    return [before, asked, now] as const
  })

/**
 * Publishes the state from the committed document and its drawing, with `next`'s changes to the view's own: it and
 * `rehover` are the only ways the state is written, so it never holds a model the document does not. A drag in hand
 * made against an older version is sent to be rebased, and a change of the selection is said (`told`), but a press's
 * own (`quiet`), which is said once the press lands (`saySelection`). A selection set otherwise ends the press's hold
 * on it (`ActorState.press`). Says whether the part under the mouse went with the scene.
 */
export const publish = <M, E>(
  live: Live<M, E>,
  next?: Partial<Viewing<M>>,
  quiet = false
): Effect.Effect<boolean> =>
  Effect.map(
    write(live, { next, quiet }),
    ([, asked, now]) => isHover(asked.interaction) && !isHover(now.interaction)
  )

/** Publishes the state with `next`'s changes to the view's own (selection, interaction); a press's own `quiet`. */
export const set = <M, E>(live: Live<M, E>, next: Partial<Viewing<M>>, quiet = false) =>
  Effect.asVoid(publish(live, next, quiet))

/**
 * The camera moved, and the hover read again under the mouse's last point (`Pointers.mouse`) through it: the part there,
 * or none, published with the camera moved to `camera` where given, in the same step, under the state's lock, so no
 * state shows the camera moved and the hover left behind (the camera's follower, `board.ts`, woken by the move, passes
 * over it: `Live.own`). The page is told (`Hovered`) where the part changed. With no mouse, or a part in hand,
 * the hover is left as it is: a touch never hovers.
 */
export const rehover = <M, E>(live: Live<M, E>, camera?: Camera.Camera): Effect.Effect<void> =>
  Effect.gen(function*() {
    const [before, , now] = yield* write(live, { camera, rehover: true })
    const part = hovered(now)
    if (part !== hovered(before)) yield* tell(live, { _tag: "Hovered", part: Option.fromUndefinedOr(part) })
  })

/** Says a press's change of the selection as the press lands (`input.ts`): from `before`, the selection before it. */
export const saySelection = <M, E>(live: Live<M, E>, before: ReadonlyArray<string>): Effect.Effect<void> =>
  Effect.flatMap(SubscriptionRef.get(live.ref), (now) => told(live, { ...now, selection: before }, now))

export const emit = <M, E>(live: Live<M, E>, scene: Scene.Scene) =>
  Effect.andThen(
    amend(live, { onScreen: scene }),
    Effect.suspend(() => (live.log?.frames.push(scene), PubSub.publish(live.frames, scene)))
  )

/** An event in the log, in the transaction it is told in. */
export const logged = <M, E>(live: Live<M, E>, event: Event): Effect.Effect<void> =>
  live.log === undefined ? Effect.void : Effect.asVoid(TxQueue.offer(live.log.events, event))

/** Tells an event on the bus, and logs it, in one transaction. */
export const tell = <M, E>(live: Live<M, E>, event: Event): Effect.Effect<void> =>
  Effect.tx(Effect.andThen(TxPubSub.publish(live.bus, event), logged(live, event)))

/**
 * The boards whose drag's drop the fiber lands (`input.ts`'s `decided`): a commit there that moves the document's
 * version is the drop's own, and settles the drag's end as landed (`ActorState.ending`). The fiber's own, so another's
 * change landing while the drop waits in `accept` settles nothing.
 */
export class Dropping extends /*#__PURE__*/ Context.Reference<ReadonlyArray<object>>(
  "~effect-diagram/board/Dropping",
  { defaultValue: () => [] }
) {}

/** `effect` run as the fiber that lands `live`'s drop (`Dropping`). */
export const dropping = <M, E, A, Err, R>(
  live: Live<M, E>,
  effect: Effect.Effect<A, Err, R>
): Effect.Effect<A, Err, R> =>
  Effect.gen(function*() {
    return yield* Effect.provideService(effect, Dropping, [...(yield* Dropping), live])
  })

/** The transaction, and whether it moved the document's version: a change it landed. */
const moving = <M, E, A>(live: Live<M, E>, transaction: Effect.Effect<A>) => {
  const version = Effect.map(TxRef.get(live.doc), (doc) => doc.version)
  return Effect.tx(Effect.gen(function*() {
    const was = yield* version
    const value = yield* transaction
    return { value, moved: (yield* version) !== was }
  }))
}

/**
 * Runs a commit's transaction, then publishes the state from what it left, whatever its exit: an interrupt in the
 * transaction or just after it leaves the state agreeing with the document. A board with no width draws its forms
 * first (`formed`), so a view that reads the state reads the forms of its document. A change the fiber lands for the
 * drag's drop settles the drag's end first (`Dropping`), so the state shows the drag ended in the drop's own commit.
 * Says, beside the transaction's answer, whether the part under the mouse went with the scene.
 */
export const committing = <M, E, A>(
  live: Live<M, E>,
  transaction: Effect.Effect<A>
): Effect.Effect<{ readonly value: A; readonly hoverGone: boolean }> =>
  Effect.suspend(() => {
    const told = { hoverGone: false }
    return Effect.map(
      Effect.onExit(Effect.tap(moving(live, transaction), () => formed(live)), (exit) =>
        Effect.gen(function*() {
          const drops = Exit.isSuccess(exit) && exit.value.moved && (yield* Dropping).includes(live)
          if (drops) yield* amend(live, { ending: false })
          told.hoverGone = yield* publish(live)
        })),
      ({ value }) => ({ value, hoverGone: told.hoverGone })
    )
  })

/** Shows a film's picture over the board (`Board.host`'s screen). */
export const show = <M, E>(live: Live<M, E>, picture: Scene.Scene): Effect.Effect<void> =>
  Effect.andThen(amend(live, { shown: picture }), Effect.asVoid(PubSub.publish(live.shows, picture)))
