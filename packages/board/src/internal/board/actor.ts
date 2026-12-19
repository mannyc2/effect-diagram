/**
 * What the board's actor keeps between messages, apart from its document: one immutable record (`ActorState`) in one
 * `Ref`, so each step reads it whole and replaces it whole. The fiber that reads the mailbox owns it: it alone takes a
 * part in hand, moves it and steps the tools. Another fiber only replaces a field that is its own to say, each in one
 * step: a re-form lets the drag in hand go (`letGo`) and sets the sizes it measured, a commit asks a drag's rebase, the
 * playing change sets the scene on screen.
 *
 * Beside it, how busy the board is (`Status`), in a `TxRef`: a caller waits on it in a transaction (`idle`), woken by
 * the change it waits for and by nothing else, so settling never spins and takes no time on any clock.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Drag from "@effect-diagram/drag/Drag"
import type * as Camera from "@effect-diagram/scene/Camera"
import type * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Ref from "effect/Ref"
import * as TxRef from "effect/TxRef"
import type { Pointers } from "../stage/pointers.ts"
import type { Running } from "../stage/stageTypes.ts"
import type { Size } from "./boardTypes.ts"

/** Who started the held drag: a pointer by its id, or the keyboard (eliminates sentinel `pointer: -1`). */
type Source =
  | { readonly _tag: "Pointer"; readonly id: number }
  | { readonly _tag: "Keyboard" }

/** Whether a pointer holds the part, not the keys. */
export const isByPointer = /*#__PURE__*/ Data.taggedEnum<Source>().$is("Pointer")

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

/** What a drag in hand moves on as it goes: what it showed and said last, and what its actions apply to. */
export interface DragNow<M> {
  /** A character's, which plays its changes as its move; none for a plain type, or for less motion. */
  readonly mover: Mover<M> | undefined
  readonly preview: Drag.Preview<Diagram.Choice>
  /** The model its actions apply to: the press's, then each rebase's. */
  readonly origin: M
  /** The words the drag said last (`input.ts`'s `show`): a preview says only new ones. None before its first. */
  readonly said: string | undefined
}

/**
 * A drag in hand: its session (whose scope `Live.drag` holds), the part's name, and what moves on as it goes (`now`), in
 * a `Ref` of the drag's own: a change it began plays on to its newest preview after the board let it go.
 */
export interface Dragging<M> {
  readonly _tag: "Dragging"
  readonly session: Drag.Session<M, Diagram.Choice>
  /** The part's name, as the scene it began on gives it (`words.ts`'s `labelOf`). */
  readonly label: string
  readonly now: Ref.Ref<DragNow<M>>
}

/** Lifecycle of a held interaction: pressed within slop, or dragging. */
type DragPhase<M> = { readonly _tag: "Pressed" } | Dragging<M>

/** `DragPhase` over any model, for its guards. */
interface DragPhaseOf extends Data.TaggedEnum.WithGenerics<1> {
  readonly taggedEnum: DragPhase<this["A"]>
}

const { $is: isPhase } = /*#__PURE__*/ Data.taggedEnum<DragPhaseOf>()
/** Whether a hold is still pressed within the slop: its drag not yet begun. */
export const isPressed = /*#__PURE__*/ isPhase("Pressed")
const isDragging = /*#__PURE__*/ isPhase("Dragging")

export interface Held<M> {
  /** This hold's own, kept as its fields move on: whether it is still the one in hand (`amendHeld`). */
  readonly id: object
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
  readonly baseVersion: number
  /** A rebase onto a newer version is waiting in the mailbox. */
  readonly rebasing: boolean
  /** The newest sample's `seq` sent to the drag: a sample the board makes (a key) comes after it. */
  readonly seq: number
  /** The part's drag for this press on `start`, built to test the press and handed to the session. */
  readonly spec: Drag.Spec<M, Diagram.Choice>
  /** The part was the selection before this press: with `pin`, a press that drags nothing lets it go. */
  readonly was: boolean
  readonly phase: DragPhase<M>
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

/** A document's every form, each from the width it starts at: what a view given no width draws until it measures. */
export interface Forms<M> {
  readonly model: M
  readonly look: Look.Look
  readonly forms: ReadonlyArray<{ readonly from: number; readonly scene: Scene.Scene }>
}

/** What the board keeps between messages, apart from its document. */
export interface ActorState<M> {
  /**
   * The page's tools as they stand (`Options.tools`): each started once, with the board, and stepped with every input
   * before the board handles it (`input.ts`'s `stepped`).
   */
  readonly tools: ReadonlyArray<Running>
  readonly held: Held<M> | undefined
  /**
   * The pointer's press whose selection is shown and not yet said (`Press`), till it lands or goes; none once anything
   * else sets the selection (`publish`), which is then no longer the press's to say or put back.
   */
  readonly press: Press | undefined
  /**
   * Whether the drag let go is ending (`input.ts`'s `end`: its drop through `accept` and landing, or its cancel), its
   * end not yet settled. While it is, the state shows the drag, whatever lands meanwhile (another change, while the
   * drop waits in `accept`): the change that shows it ended shows what it landed, the drop's own commit (`Dropping`)
   * or the end itself, so a drag is never shown ended before the board knows whether its drop landed.
   */
  readonly ending: boolean
  /**
   * The pointers followed for the hover (`../stage/pointers.ts`, `input.ts`): those pressed, and the mouse's last point
   * in the view's px, where every camera change re-hovers (`rehover`).
   */
  readonly pointers: Pointers
  readonly onScreen: Scene.Scene
  /** The picture a film showed last over the board (`Board.host`). */
  readonly shown: Scene.Scene | undefined
  /** The state a character's move drew last, with its drawing: the state on screen while that drawing is. */
  readonly drawnAs: { readonly scene: Scene.Scene; readonly model: M } | undefined
  readonly sizes: Readonly<Record<string, Size>>
  /** Every form of the document as committed while the board has no width (`formed`); none once it has one. */
  readonly forms: Forms<M> | undefined
  /** What presses cost (`TestBoard`): the draws run, a drag's renders among them, and the states the last press reached. */
  readonly cost: { readonly draws: number; readonly reached: number }
}

/** How busy the board is: idle with nothing `pending` and not `busy`. */
export interface Status {
  /** Messages offered to the mailbox and not yet handled. */
  readonly pending: number
  /** The transition playing, if any. */
  readonly play: object | undefined
  /** Whether it is computing a frame (not waiting for the next). */
  readonly busy: boolean
  /** The preview the drag in hand showed last, once shown whole (`input.ts`'s `show`); none once it is let go. */
  readonly shown: Drag.Preview<Diagram.Choice> | undefined
}

/** The board's actor: its state and its status. */
export interface Acting<M> {
  readonly actor: Ref.Ref<ActorState<M>>
  readonly status: TxRef.TxRef<Status>
}

/** An idle board's status. */
export const IDLING: Status = { pending: 0, play: undefined, busy: false, shown: undefined }

/** Some fields of the actor's state replaced, in one step. */
export const amend = <M>(live: Acting<M>, fields: Partial<ActorState<M>>): Effect.Effect<void> =>
  Ref.update(live.actor, (a) => ({ ...a, ...fields }))

/** A draw counted. */
export const drew = <M>(live: Acting<M>): Effect.Effect<void> =>
  Ref.update(live.actor, (a) => ({ ...a, cost: { ...a.cost, draws: a.cost.draws + 1 } }))

/** The part in hand, or none. */
export const heldOf = <M>(live: Acting<M>): Effect.Effect<Held<M> | undefined> =>
  Effect.map(Ref.get(live.actor), (a) => a.held)

/** A hold's drag; none while it is pressed within the slop, or with nothing held. */
export const dragOf = <M>(h: Held<M> | undefined): Dragging<M> | undefined =>
  h !== undefined && isDragging(h.phase) ? h.phase : undefined

/** Some fields of a hold replaced, in one step, where it is still the one in hand; whether it is. */
export const amendHeld = <M>(live: Acting<M>, h: Held<M>, fields: Partial<Held<M>>): Effect.Effect<boolean> =>
  Ref.modify(live.actor, (a) => a.held?.id === h.id ? [true, { ...a, held: { ...a.held, ...fields } }] : [false, a])

export const statusOf = <M>(live: Acting<M>): Effect.Effect<Status> => Effect.tx(TxRef.get(live.status))

/** The status replaced, in one transaction: who waits on it is woken where it changed. */
export const restatus = <M>(live: Acting<M>, f: (status: Status) => Status): Effect.Effect<void> =>
  Effect.tx(TxRef.update(live.status, f))

/**
 * The part in hand let go, where one is, and a drag `ending` from the same step where asked; the hold, as it stood. The
 * status forgets the drag's preview, so a fiber that waits for the drag to settle looks again.
 */
export const letGo = <M>(live: Acting<M>, ending = false): Effect.Effect<Held<M> | undefined> =>
  Effect.tap(
    Ref.modify(live.actor, (a) => [a.held, {
      ...a,
      held: undefined,
      ending: a.ending || (ending && dragOf(a.held) !== undefined)
    }]),
    () => restatus(live, (s) => (s.shown === undefined ? s : { ...s, shown: undefined }))
  )

const isIdle = (s: Status): boolean => s.pending === 0 && !s.busy

/** Waits until every message offered is handled and no transition computes a frame; the status then. */
const idle = <M>(live: Acting<M>): Effect.Effect<Status> =>
  Effect.tx(Effect.filterOrElse(TxRef.get(live.status), isIdle, () => Effect.txRetry))

/** Waits until the status is another than `seen`. */
const moved = <M>(live: Acting<M>, seen: Status): Effect.Effect<void> =>
  Effect.tx(Effect.flatMap(TxRef.get(live.status), (s) => (s === seen ? Effect.txRetry : Effect.void)))

/** Waits until every input offered so far is handled. */
export const handled = <M>(live: Acting<M>): Effect.Effect<void> => Effect.andThen(Effect.yieldNow, idle(live))

/**
 * Whether the board is idle once the drag in hand, if any, has settled: every input handled, no transition computing
 * a frame, and the drag's newest preview shown.
 */
const quiet = <M>(live: Acting<M>): Effect.Effect<boolean> =>
  Effect.gen(function*() {
    const d = dragOf(yield* heldOf(live))
    if (d === undefined) return isIdle(yield* statusOf(live))
    yield* d.session.awaitSettled
    const latest = yield* d.session.latest
    const s = yield* statusOf(live)
    return isIdle(s) && (dragOf(yield* heldOf(live)) !== d || s.shown === latest)
  })

/**
 * Waits until the board is idle and stays so over a turn of the scheduler, in which a fiber just forked or woken (the
 * camera's follower, a drag's forwarder) runs to its next wait. A board found unquiet is looked at again only once its
 * status moves: what it waits for (an input handled, a frame drawn, the drag's newest preview shown, the drag let go)
 * each moves it.
 */
export const settled = <M>(live: Acting<M>): Effect.Effect<void> =>
  Effect.gen(function*() {
    let still = 0
    while (still < 2) {
      const seen = yield* idle(live)
      if (yield* quiet(live)) still += 1
      else {
        still = 0
        yield* moved(live, seen)
      }
      yield* Effect.yieldNow
    }
  })
