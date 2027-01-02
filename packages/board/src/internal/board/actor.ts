/**
 * What the board's actor keeps between messages, apart from its document: one immutable record (`ActorState`) in one
 * `Ref`, so each step reads it whole and replaces it whole, and beside it what its hand holds (`../stage/hand.ts`). The
 * fiber that reads the mailbox owns both: it alone takes a part in hand, moves it and steps the tools. Another fiber
 * only replaces a field that is its own to say, each in one step: a re-form lets the drag in hand go and sets the sizes
 * it measured, a commit asks a drag's rebase, the playing change sets the scene on screen.
 *
 * Beside it, how busy the board is (`Status`), in a `TxRef`: a caller waits on it in a transaction (`idle`), woken by
 * the change it waits for and by nothing else, so settling never spins and takes no time on any clock.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Drag from "@effect-diagram/drag/Drag"
import type * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Effect from "effect/Effect"
import * as Ref from "effect/Ref"
import * as TxRef from "effect/TxRef"
import * as Hand from "../stage/hand.ts"
import type { Size, State } from "./boardTypes.ts"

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
 * A pointer's press as the selection goes (`input.ts`): the selection it makes is shown at once and said once the press
 * lands (its release; a drag it begins says its own words), and where it ends before its drag begins (its cancel, or
 * Escape) the selection goes back to `before`, unsaid (PINCH_SELECTS).
 */
export interface Press {
  readonly pointer: number
  /** The selection before the press, and whether it was picked. */
  readonly before: Pick<State<unknown>, "selection" | "picked">
}

/** A document's every form, each from the width it starts at: what a view given no width draws until it measures. */
export interface Forms<M> {
  readonly model: M
  readonly look: Look.Look
  readonly forms: ReadonlyArray<{ readonly from: number; readonly scene: Scene.Scene }>
}

/** What the board keeps between messages, apart from its document. */
export interface ActorState<M> {
  /** A rebase of the drag in hand onto a newer version is waiting in the mailbox. */
  readonly rebasing: boolean
  /**
   * The pointer's press whose selection is shown and not yet said (`Press`), till it lands or goes; none once anything
   * else sets the selection (`publish`), which is then no longer the press's to say or put back.
   */
  readonly press: Press | undefined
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
  /** The preview the drag in hand showed last, once shown whole (`input.ts`'s `show`). */
  readonly shown: Drag.Preview<Diagram.Choice> | undefined
}

/** The board's actor: its state, its hand and its status. */
export interface Acting<M> extends Hand.Holding<M, Diagram.Choice> {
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

export const statusOf = <M>(live: Acting<M>): Effect.Effect<Status> => Effect.tx(TxRef.get(live.status))

/** The status replaced, in one transaction: who waits on it is woken where it changed. */
export const restatus = <M>(live: Acting<M>, f: (status: Status) => Status): Effect.Effect<void> =>
  Effect.tx(TxRef.update(live.status, f))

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
    const d = (yield* Hand.heldOf(live))?.drag
    if (d === undefined) return isIdle(yield* statusOf(live))
    yield* d.session.awaitSettled
    const latest = yield* d.session.latest
    const s = yield* statusOf(live)
    return isIdle(s) && ((yield* Hand.heldOf(live))?.drag !== d || s.shown === latest)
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
