/**
 * The live board as the hand works it (`../stage/hand.ts`), one message of its mailbox at a time: a press selects the
 * part it holds, a drag's previews go to the state's `interaction`, a drop lands the choice's patch as one change, and
 * a press ended before its drag begins leaves the selection as it was (`unpress`). A change that lands under a drag in
 * hand rebases it, in turn with the inputs.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as Observe from "@effect-diagram/doc/Observe"
import * as Drag from "@effect-diagram/drag/Drag"
import type * as Transition from "@effect-diagram/morph/Transition"
import * as Look from "@effect-diagram/scene/Look"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Option from "effect/Option"
import * as Ref from "effect/Ref"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as Hand from "../stage/hand.ts"
import type { ByTag } from "../stage/stageTypes.ts"
import { amend, drew, restatus, statusOf } from "./actor.ts"
import { change } from "./commit.ts"
import * as Conflict from "./conflict.ts"
import { baseOf, emit, IDLE, type Live, type Message, rehover, say, saySelection, set, tell, within } from "./live.ts"
import { follow, home, landing, moverOf } from "./move.ts"
import { play } from "./play.ts"
import { centred, dragCamera, PLATE, SLOP } from "./space.ts"

type Choice = Diagram.Choice
type Dragging<M> = Hand.Dragging<M, Choice>
type Host<M> = Hand.Host<M, Choice>
type Motion = Transition.TransitionOptions | undefined

const isRebase = /*#__PURE__*/ Data.taggedEnum<ByTag<Message>>().$is("Rebase")

/** A drag whose renders are drawn in the board's look and services, and count among its draws (`TestBoard`). */
const start = <M, E>(live: Live<M, E>): Host<M>["start"] => (options) =>
  Effect.gen(function*() {
    const { look } = yield* SubscriptionRef.get(live.ref)
    const render: Diagram.DragTarget<M>["render"] = (model, from) =>
      Effect.tap(live.target.render(model, from), () => drew(live))
    return yield* Drag.start({ ...live.target, render }, options)
      .pipe(Effect.provideService(Look.Current, look), Effect.provideContext(live.services))
  })

/** How a drag's states play now: a character's as its move, from what its actions apply to; none for a plain type. */
const moverFor = <M, E>(live: Live<M, E>, d: Dragging<M>) =>
  Effect.map(Ref.get(d.now), ({ origin, shown }) => ({
    mover: moverOf(live, live.target, origin.state, origin.scene),
    shown
  }))

/**
 * A preview shown: the state's interaction, its selection a pick no more (`State.picked`), and on screen a change of
 * state plays from the scene there, the part held at the pointer throughout; a character's plays as its move
 * (`move.ts`). The drag in hand owns the screen: a change still playing as it begins ends there, its own playing on
 * from the scene on screen to its first preview.
 */
const show = <M, E>(live: Live<M, E>): Host<M>["show"] => (h, d, preview, before, saying) =>
  Effect.gen(function*() {
    yield* set(live, { interaction: { _tag: "Dragging", part: h.part, preview }, picked: false })
    yield* saying
    const motion = Drag.transitions(yield* d.session.spec).branch
    const latest = Effect.map(Ref.get(d.now), (now) => now.shown.scene)
    const plain = play(live, latest, { duration: 120, ...motion }, h.part)
    const { mover } = yield* moverFor(live, d)
    const { play: playing } = yield* statusOf(live)
    // While a change plays, its next frame shows the part at the pointer.
    if (mover !== undefined) yield* follow(live, mover, before ?? preview, preview, before === undefined, latest, plain)
    else if (before === undefined ? playing !== undefined : before.matchId !== preview.matchId) yield* plain
    else if (playing === undefined) yield* emit(live, preview.scene)
  }).pipe(Effect.ensuring(restatus(live, (s) => ({ ...s, shown: preview }))))

/** A drop's choice landed as one change (through `accept`), made against the version its actions are made on. */
const drop = <M, E>(live: Live<M, E>): Host<M>["land"] => (h, d, choice, motion) =>
  Effect.gen(function*() {
    const { mover, shown } = yield* moverFor(live, d)
    const plays = mover === undefined ? motion : landing(live, mover, shown, motion)
    const patch = () => Option.some(choice.patch)
    const drops = change(live, { _tag: "Do", target: "model", patch, base: h.baseVersion, by: "user", motion: plays })
    return Exit.isSuccess(yield* Effect.exit(within(live, "drop", drops)))
  })

/** Plays back from what a drag showed to the board's state: a character's way home, else a plain change. */
const back = <M, E>(live: Live<M, E>) => (d: Dragging<M>, motion: Motion) =>
  Effect.flatMap(moverFor(live, d), ({ mover, shown }) =>
    mover === undefined
      ? play(live, Effect.map(SubscriptionRef.get(live.ref), (s) => s.scene), motion)
      : home(live, mover, shown, motion))

/** Whether a selection is one part, `part`. */
const only = (selection: ReadonlyArray<string>, part: string | undefined): boolean =>
  part !== undefined && selection.length === 1 && selection[0] === part

/**
 * A press's selection, shown at once and said once the press lands (`unpress`, `ActorState.press`): the part it holds;
 * where the page pins, one that does not move, let go by the next press; else none.
 */
const press = <M, E>(live: Live<M, E>): Host<M>["press"] => (pointer, part, reached) =>
  Effect.gen(function*() {
    const { picked, selection } = yield* SubscriptionRef.get(live.ref)
    yield* Ref.update(live.actor, (a) => ({
      ...a,
      press: { pointer, before: { selection, picked } },
      cost: { ...a.cost, reached: reached ?? a.cost.reached }
    }))
    const takes = reached !== undefined || (live.options.pin === true && !only(selection, part))
    yield* set(live, { selection: part !== undefined && takes ? [part] : [] }, true)
  })

/**
 * A pointer's press that began no drag, ended. One that lands (its release, or Space or Enter) says the selection it
 * made, from the one before it; where the page pins, its release lets go the part it held, pinned before. One that goes
 * (its cancel, or Escape) puts the selection back as it was before it, unsaid: so a pinch's first finger, whose press
 * the second's cancels, and a touch the page takes for a scroll leave it alone (PINCH_SELECTS). Nothing where the press
 * no longer holds the selection (`ActorState.press`).
 */
const unpress = <M, E>(live: Live<M, E>): Host<M>["unpress"] => (pointer, how) =>
  Effect.gen(function*() {
    const press = yield* Ref.modify(
      live.actor,
      (a) => a.press?.pointer === pointer ? [a.press, { ...a, press: undefined }] : [undefined, a]
    )
    if (press === undefined) return
    const { before } = press
    if (how === "goes") return yield* set(live, before, true)
    const { selection } = yield* SubscriptionRef.get(live.ref)
    const again = how === "lifts" && live.options.pin === true && before.picked && only(before.selection, selection[0])
    if (again) yield* set(live, { selection: [] }, true)
    yield* saySelection(live, before)
  })

/** The board as the hand works it. */
export const hostOf = <M, E>(live: Live<M, E>): Host<M> => ({
  hand: live.hand,
  drag: live.drag,
  target: live.target,
  counts: live.counts,
  cameraOptions: live.options.camera,
  slop: SLOP,
  plate: PLATE,
  now: Effect.map(SubscriptionRef.get(live.ref), ({ camera, interaction, model, scene, selection, version }) => ({
    state: model,
    scene,
    drawn: scene,
    version,
    camera: dragCamera(camera, scene),
    interaction,
    on: selection[0]
  })),
  moves: live.moves,
  say: (words, key) => say(live, words, key),
  hover: (part) =>
    Effect.andThen(
      set(live, { interaction: part === undefined ? IDLE : { _tag: "Hover", part } }),
      tell(live, { _tag: "Hovered", part: Option.fromUndefinedOr(part) })
    ),
  walk: (part) => set(live, { selection: part === undefined ? [] : [part] }),
  // The camera read with its point at the view's `(0, 0)` and centred again, then shown with the hover under it.
  look: ({ scene }, move) =>
    Effect.gen(function*() {
      const at = dragCamera(yield* SubscriptionRef.get(live.camera), scene)
      const next = move(at)
      if (next !== at) yield* rehover(live, centred(next, scene))
    }),
  press: press(live),
  unpress: unpress(live),
  // A press that begins its drag lands there, its selection unsaid: the drag says its own words.
  begins: amend(live, { press: undefined }),
  start: start(live),
  show: show(live),
  // The selection goes with a part whose key its drop changed, unsaid: the drag says its own words.
  over: (switching, left) =>
    switching ? Effect.void : left === undefined || left.part === left.was
      ? set(live, { interaction: IDLE })
      : Effect.flatMap(SubscriptionRef.get(live.ref), ({ selection }) =>
        set(live, {
          interaction: IDLE,
          selection: Array.dedupe(Array.map(selection, (part) => (part === left.was ? left.part : part))),
          picked: false
        }, true)),
  land: drop(live),
  back: back(live)
})

/**
 * A rebase the mailbox reads: the drag in hand, made against an older version, goes on from the document now as
 * `Conflict.decide` says. A new look, or changes the board no longer keeps, end it: its renders draw in its press's
 * look. The sink in effect, read once for the rebase, is told of the decision (`board/conflict`).
 */
const rebase = <M, E>(live: Live<M, E>, host: Host<M>) =>
  Effect.gen(function*() {
    // Before the document is read: a change that lands after asks a rebase of its own.
    yield* amend(live, { rebasing: false })
    const h = yield* Hand.heldOf(live)
    if (h?.drag === undefined) return
    const { doc, drawn, landed } = yield* baseOf(live)
    const edits = Array.filter(landed, (l) => l.version > h.baseVersion)
    const kept = edits.length >= doc.version - h.baseVersion && Array.every(edits, (l) => l.target === "model")
    const { origin } = yield* Ref.get(h.drag.now)
    const decide = Conflict.decider(
      { diagram: live.diagram, part: h.part, origin: origin.state, edits, after: doc.model },
      live.decide,
      yield* Observe.bound(Observe.WIDE)
    )
    const now = { state: doc.model, scene: drawn.scene, version: doc.version }
    yield* Hand.rebase(host, now, kept ? decide : undefined)
  })

/**
 * One message, in order: an input, or a rebase of the drag in hand. A defect in it (the page's tools and drags may
 * throw) ends that message alone, logged with its cause, since no caller waits on an input (`Board.input` answers once
 * it is offered). An interrupt is the board's scope closing, and goes on.
 */
export const stepped = <M, E>(live: Live<M, E>, host: Host<M>, message: Message): Effect.Effect<void> =>
  Effect.catchCauseIf(
    isRebase(message) ? rebase(live, host) : Hand.handle(host, message),
    Cause.hasDies,
    (cause) => Effect.logError("A board's input died as it was handled: the board goes on with the next", cause)
  )
