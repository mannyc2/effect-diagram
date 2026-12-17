/**
 * The live board's context, which every step of the session shares (`Live`): its type and options; its document and
 * the drawing of it, in `TxRef`s only a commit writes; the state a view reads, published from them; its streams, the
 * drag it holds and what it costs. With it, the small steps every other part takes: draw, publish the state, show a
 * frame, tell an event, run a commit's transaction.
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
import type * as Latch from "effect/Latch"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as PubSub from "effect/PubSub"
import * as Queue from "effect/Queue"
import * as Record from "effect/Record"
import type * as Scope from "effect/Scope"
import * as ScopedRef from "effect/ScopedRef"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as TxPubSub from "effect/TxPubSub"
import * as TxQueue from "effect/TxQueue"
import * as TxRef from "effect/TxRef"
import type { Pointers } from "../stage/pointers.ts"
import type { Running } from "../stage/stageTypes.ts"
import type * as A11y from "./a11y.ts"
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
import type { Entry } from "./persistence.ts"
import { atHome, home, sceneAt } from "./space.ts"
import { labelOf, selected, unpinned } from "./words.ts"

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

/** The document, its drawing and the changes landed lately, as committed now. */
export const baseOf = <M, E>(live: Live<M, E>): Base<M> => ({
  doc: live.doc.value,
  drawn: live.drawn.value,
  landed: live.landed.value
})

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

/** Who started the held drag: a pointer by its id, or the keyboard (eliminates sentinel `pointer: -1`). */
type Source =
  | { readonly _tag: "Pointer"; readonly id: number }
  | { readonly _tag: "Keyboard" }

/**
 * A character's drag as the board plays it (`move.ts`): a change of its state as its move (`Diagram.DragTarget.move`),
 * each state drawn as the drag draws its states, and the state a preview shows, made from the drag's start.
 */
export interface Mover<M> {
  readonly move: (from: M, to: M) => Effect.Effect<Diagram.Played<M>, never, Text.TextMetrics>
  readonly render: (model: M) => Effect.Effect<Scene.Scene, never, Text.TextMetrics>
  /** The state a preview shows (`Drag.Preview.shown`); undefined where the model refuses it. */
  readonly shownIn: (preview: Drag.Preview<Diagram.Choice>) => M | undefined
}

/**
 * A drag in hand: its session (whose scope `Live.drag` holds), what it showed last, the model its actions apply to
 * (the press's, then each rebase's), a character's mover, and its words: the part's name, and what it said last.
 */
export interface Dragging<M> {
  readonly _tag: "Dragging"
  readonly session: Drag.Session<M, Diagram.Choice>
  /** A character's, which plays its changes as its move; none for a plain type, or for less motion. */
  mover: Mover<M> | undefined
  preview: Drag.Preview<Diagram.Choice>
  origin: M
  /** The part's name, as the scene it began on gives it (`words.ts`'s `labelOf`). */
  readonly label: string
  /** The words the drag said last (`input.ts`'s `show`): a preview says only new ones. None before its first. */
  said: string | undefined
}

/** Lifecycle of a held interaction: pressed within slop, or dragging. */
type DragPhase<M> = { readonly _tag: "Pressed" } | Dragging<M>

export interface Held<M> {
  readonly part: string
  readonly source: Source
  /** The line's end the keys took it by (D7, Shift with Space or Enter); none for its body, or a pointer's press. */
  readonly end?: "from" | "to" | undefined
  /** The press's sample, in the view's px: where the drag starts. */
  readonly from: Drag.PointerSample
  /** The camera of the press, as a drag reads it (`space.ts`): a drag keeps it. */
  readonly camera: Camera.Camera
  readonly start: Scene.Scene
  /** The version the drag's actions are made against: the press's, then each rebase's. */
  baseVersion: number
  /** A rebase onto a newer version is waiting in the mailbox. */
  rebasing: boolean
  /** The newest sample's `seq` sent to the drag: a sample the board makes (a key) comes after it. */
  seq: number
  /** The part's drag for this press on `start`, built to test the press and handed to the session. */
  readonly spec: Drag.Spec<M, Diagram.Choice>
  /** The part was the selection before this press: with `pin`, a press that drags nothing lets it go. */
  readonly was: boolean
  phase: DragPhase<M>
}

/**
 * A pointer's press as the selection goes (`input.ts`): the selection it makes is shown at once and said once the press
 * lands (its release; a drag it begins says its own words), and where it ends before its drag begins (its cancel, or
 * Escape) the selection goes back to `before`, unsaid (PINCH_SELECTS).
 */
export interface Press {
  readonly pointer: number
  /** The selection before the press. */
  readonly before: ReadonlyArray<string>
}

/** What the board's mailbox reads in order: an input, or a drag in hand to rebase onto the document now. */
export type Message = Input | { readonly _tag: "Rebase" }

/** The mailbox's message to rebase the drag in hand. */
export const REBASE: Message = { _tag: "Rebase" }

/** A live board's parts, shared by the steps below. */
export interface Live<M, E> {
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
  readonly services: Context.Context<Text.TextMetrics>
  /** The inputs and the rebases, read in order by one fiber. */
  readonly mailbox: Queue.Queue<Message>
  /**
   * The page's tools as they stand (`Options.tools`): each started once, with the board, and stepped with every input
   * before the board handles it (`input.ts`'s `stepped`).
   */
  tools: ReadonlyArray<Running>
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
  readonly outbox: TxQueue.TxQueue<Entry> | undefined
  readonly log: Log | undefined
  /** The state, published from the document and its drawing (`publish`). */
  readonly ref: SubscriptionRef.SubscriptionRef<State<M>>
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
  /** The pictures a film shows over the board (`Board.host`), and the one shown last. */
  readonly shows: PubSub.PubSub<Scene.Scene>
  shown: Scene.Scene | undefined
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
  onScreen: Scene.Scene
  held?: Held<M> | undefined
  /**
   * The pointer's press whose selection is shown and not yet said (`Press`), till it lands or goes; none once anything
   * else sets the selection (`publish`), which is then no longer the press's to say or put back.
   */
  press?: Press | undefined
  /**
   * Whether the drag let go is ending (`input.ts`'s `end`: its drop through `accept` and landing, or its cancel), its
   * end not yet settled. While it is, the state shows the drag, whatever lands meanwhile (another change, while the
   * drop waits in `accept`): the change that shows it ended shows what it landed, the drop's own commit (`Dropping`)
   * or the end itself, so a drag is never shown ended before the board knows whether its drop landed.
   */
  ending: boolean
  /**
   * The pointers followed for the hover (`../stage/pointers.ts`, `input.ts`): those pressed, and the mouse's last point
   * in the view's px, where every camera change re-hovers (`rehover`).
   */
  readonly pointers: Pointers
  /**
   * The cameras the board moved itself to in a write that publishes them (`write`): to frame the drawing it follows
   * (`framing`), which re-hovers nothing, or an input's move, re-hovered in the same step (`rehover`). The camera's
   * follower (`board.ts`) passes over each once, taking it out, as the state shows it already, however many come
   * before it wakes; the page's or a minimap's move re-hovers there, though it sets a camera the board made before.
   */
  readonly own: WeakSet<Camera.Camera>
  sizes: Readonly<Record<string, Size>>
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
  /** Every form of the document as committed while the board has no width (`formed`); none once it has one. */
  forms: Forms<M> | undefined
}

/** A document's every form, each from the width it starts at: what a view given no width draws until it measures. */
export interface Forms<M> {
  readonly model: M
  readonly look: Look.Look
  readonly forms: ReadonlyArray<{ readonly from: number; readonly scene: Scene.Scene }>
}

/** The document and its drawing as committed now, read in one transaction. */
const standing = <M, E>(live: Live<M, E>) =>
  Effect.tx(Effect.all([TxRef.get(live.doc), TxRef.get(live.drawn)], { concurrency: 1 }))

/**
 * Draws every form of the document as committed, while the board is drawn at no width (`ViewAdapter.forms`, which a
 * view's render reads, plainly): again only when the document's model or look moved, and kept only while the document
 * still holds what they were drawn from and the board still has no width. A board drawn at a width keeps none.
 */
export const formed = <M, E>(live: Live<M, E>): Effect.Effect<void> =>
  Effect.gen(function*() {
    const [doc, drawn] = yield* standing(live)
    if (drawn.width !== undefined) {
      live.forms = undefined
      return
    }
    const was = live.forms
    if (was !== undefined && was.model === doc.model && was.look === doc.look) return
    const all = yield* Effect.provideContext(
      Diagram.responsive(live.diagram, doc.model, { look: doc.look, min: 320, max: 1440 }),
      live.services
    )
    const [now, still] = yield* standing(live)
    if (still.width !== undefined || now.model !== doc.model || now.look !== doc.look) return yield* formed(live)
    live.forms = {
      model: doc.model,
      look: doc.look,
      forms: Array.map(all, (d) => ({ from: d.from, scene: d.drawn.scene }))
    }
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

export const syncLatch = <M, E>(live: Live<M, E>) => {
  if (live.pending === 0 && !live.busy) live.settled.openUnsafe()
  else live.settled.closeUnsafe()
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

/** Ends the held drag, if any, without playing a transition: its scope closed, its session with it. */
export const abortDrag = <M, E>(live: Live<M, E>): Effect.Effect<void> =>
  Effect.suspend(() => {
    const h = live.held
    if (h === undefined) return Effect.void
    live.held = undefined
    return h.phase._tag === "Dragging" ? ScopedRef.set(live.drag, Effect.succeedNone) : Effect.void
  })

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
  const known = live.moves?.scene === s.scene ? live.moves.known : new Map<string, boolean>()
  live.moves = { scene: s.scene, known }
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
  if (part === was || before.interaction._tag === "Dragging" || now.interaction._tag === "Dragging") {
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
const project = <M, E>(live: Live<M, E>, s: State<M>): State<M> => {
  const doc = live.doc.value
  const drawn = live.drawn.value
  const present = s.scene === drawn.scene ? undefined : presentParts(drawn.scene)
  const kept = (part: string) => present === undefined || present.has(part)
  const i = s.interaction
  const gone = (i._tag === "Dragging" && live.held === undefined && !live.ending) ||
    (i._tag === "Hover" && !kept(i.part))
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
    camera: SubscriptionRef.getUnsafe(live.camera),
    selection: present === undefined ? s.selection : Array.filter(s.selection, kept),
    interaction: gone ? IDLE : i
  }
}

/**
 * A drag in hand made against a version a change has since landed on goes to the mailbox to be rebased onto the
 * document now (`input.ts`), in order with the inputs, once.
 */
export const due = <M, E>(live: Live<M, E>): void => {
  const h = live.held
  if (h === undefined || h.phase._tag !== "Dragging" || h.rebasing || h.baseVersion === live.doc.value.version) return
  h.rebasing = true
  live.pending += 1
  syncLatch(live)
  Queue.offerUnsafe(live.mailbox, REBASE)
}

/**
 * A camera that frames the scene on screen as drawn follows the drawing to the scene it is published with, the camera
 * it moves to kept as the board's own (`Live.own`); any other camera is left as it is, unpublished.
 */
const framing = <M, E>(live: Live<M, E>): Effect.Effect<void> =>
  Effect.suspend(() => {
    const [shown, next] = [SubscriptionRef.getUnsafe(live.ref).scene, live.drawn.value.scene]
    if (shown === next) return Effect.void
    return SubscriptionRef.updateSome(live.camera, (c) => {
      if (!atHome(c, shown)) return Option.none()
      const framed = home(next)
      live.own.add(framed)
      return Option.some(framed)
    })
  })

/** The part a state hovers, or none. */
const hovered = <M>(
  s: State<M>
): string | undefined => (s.interaction._tag === "Hover" ? s.interaction.part : undefined)

/**
 * The hover under the mouse's last point (`Pointers.mouse`), read through a state's own camera: the part there, or
 * none. The state's own interaction where the mouse has no point (none has moved, or it left the box) or a part is in
 * hand: pressed, dragged, or let go and not yet ended.
 */
const underMouse = <M, E>(live: Live<M, E>, s: State<M>): Interaction => {
  const mouse = live.pointers.mouse
  if (mouse === undefined || live.held !== undefined || s.interaction._tag === "Dragging") return s.interaction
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
 * the hover read in the same step, under the state's lock. The state before, the state asked, and the state now.
 */
const write = <M, E>(live: Live<M, E>, ask: Ask<M>) =>
  Effect.gen(function*() {
    const { camera, next, quiet = false } = ask
    if (next?.selection !== undefined && !quiet) live.press = undefined
    due(live)
    yield* framing(live)
    const moved = camera === undefined ? Effect.void : (live.own.add(camera), SubscriptionRef.set(live.camera, camera))
    const [before, asked, now] = yield* SubscriptionRef.modifyEffect(live.ref, (s) =>
      Effect.map(moved, () => {
        const asked = next === undefined ? s : { ...s, ...next }
        const projected = project(live, asked)
        const now = ask.rehover === true ? { ...projected, interaction: underMouse(live, projected) } : projected
        return [[s, asked, now] as const, now] as const
      }))
    if (!quiet) yield* told(live, before, now)
    return [before, asked, now] as const
  })

/**
 * Publishes the state from the committed document and its drawing, with `next`'s changes to the view's own: it and
 * `rehover` are the only ways the state is written, so it never holds a model the document does not. A drag in hand
 * made against an older version is sent to be rebased, and a change of the selection is said (`told`), but a press's
 * own (`quiet`), which is said once the press lands (`saySelection`). A selection set otherwise ends the press's hold
 * on it (`Live.press`). Says whether the part under the mouse went with the scene.
 */
export const publish = <M, E>(
  live: Live<M, E>,
  next?: Partial<Viewing<M>>,
  quiet = false
): Effect.Effect<boolean> =>
  Effect.map(
    write(live, { next, quiet }),
    ([, asked, now]) => asked.interaction._tag === "Hover" && now.interaction._tag !== "Hover"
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
  Effect.suspend(() => (live.onScreen = scene, live.log?.frames.push(scene), PubSub.publish(live.frames, scene)))

/** An event in the log, in the transaction it is told in. */
export const logged = <M, E>(live: Live<M, E>, event: Event): Effect.Effect<void> =>
  live.log === undefined ? Effect.void : Effect.asVoid(TxQueue.offer(live.log.events, event))

/** Tells an event on the bus, and logs it, in one transaction. */
export const tell = <M, E>(live: Live<M, E>, event: Event): Effect.Effect<void> =>
  Effect.tx(Effect.andThen(TxPubSub.publish(live.bus, event), logged(live, event)))

/**
 * The boards whose drag's drop the fiber lands (`input.ts`'s `decided`): a commit there that moves the document's
 * version is the drop's own, and settles the drag's end as landed (`Live.ending`). The fiber's own, so another's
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
          if (drops) live.ending = false
          told.hoverGone = yield* publish(live)
        })),
      ({ value }) => ({ value, hoverGone: told.hoverGone })
    )
  })

/** Shows a film's picture over the board (`Board.host`'s screen). */
export const show = <M, E>(live: Live<M, E>, picture: Scene.Scene): Effect.Effect<void> =>
  Effect.suspend(() => (live.shown = picture, Effect.asVoid(PubSub.publish(live.shows, picture))))

/** Waits until every input offered so far is handled. */
export const handled = <M, E>(live: Live<M, E>): Effect.Effect<void> =>
  Effect.andThen(Effect.yieldNow, live.settled.await)
