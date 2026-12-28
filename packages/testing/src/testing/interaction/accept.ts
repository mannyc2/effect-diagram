/**
 * Suite 4 of spec 04 §4.2, the page's `accept`: an `accept` that needs a service of the page's and waits refuses a
 * change cleanly, and holds no lock while it waits; a hand's drop it holds shows in hand till it answers, whatever
 * lands meanwhile (`acceptEffectServicesLaw`). The camera half of the suite is `./camera.ts`.
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Board from "@effect-diagram/board/Board"
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as Option from "effect/Option"
import * as SubscriptionRef from "effect/SubscriptionRef"
import {
  answered,
  type BoardMaker,
  editsOf,
  gated,
  hands,
  overModelsDrawn,
  toldSince,
  Veto,
  vetoed
} from "../../internal/testing/interaction.ts"
import { broken, counted, type Tally } from "../../internal/testing/run.ts"
import { isDragging, isRefused } from "../../internal/testing/tags.ts"
import { type Edit, edits } from "../edits.ts"
import type { LawError, ModelOptions } from "../models.ts"
/** How a change ended, as a law says it. */
const ending = (exit: Exit.Exit<unknown, unknown>): string =>
  Exit.isSuccess(exit)
    ? "landed"
    : Cause.hasFails(exit.cause)
    ? "was refused"
    : Cause.hasDies(exit.cause)
    ? "died"
    : "was interrupted"

/**
 * The edit's case: on a board made for `model`, the first change waits in the page's `accept`, which reads a service; a
 * reader of the board ends meanwhile and finds nothing landed, and a second change commits; then the page refuses the
 * first, which ends refused (no defect), landing nothing: the version, the model and the events as the second left
 * them, but for the refusal told.
 */
const editRefused = <M, R>(
  make: BoardMaker<M, R>,
  tally: Tally,
  model: M,
  [first, second]: readonly [Edit<M>, Edit<M>]
) =>
  Effect.scoped(Effect.gen(function*() {
    const at = { model, first: first.patch, second: second.patch }
    const { gate, veto } = yield* gated
    const tested = yield* Effect.provideService(make(model, { accept: vetoed, animate: false }), Veto, veto)
    const state = SubscriptionRef.get(tested.board.state)
    const before = yield* state
    const told = (yield* tested.events).length
    const held = yield* Effect.forkScoped(tested.board.edit(first.patch))
    const reached = yield* answered(Effect.raceFirst(Deferred.await(gate.entered), Fiber.await(held)))
    if (Option.isNone(reached)) return yield* broken(at, "a change neither reached the page's accept nor ended")
    if (!(yield* Deferred.isDone(gate.entered))) {
      const exit = yield* Fiber.await(held)
      // A change the board refuses before it asks the page is not this law's case.
      if (Exit.isFailure(exit)) return
      return yield* broken(at, `a change landed at version ${exit.value} without asking the page's accept`)
    }
    tally.checked += 1
    const read = yield* answered(tested.board.snapshot)
    if (Option.isNone(read) || Exit.isFailure(read.value)) {
      return yield* broken(at, "while a change waited in the page's accept, a reader of the board did not end")
    }
    if (read.value.value.version !== before.version) {
      const now = read.value.value.version
      return yield* broken(at, `while a change waited in the page's accept, the board moved to version ${now}`)
    }
    const other = yield* answered(tested.board.edit(second.patch))
    const why = Option.match(other, {
      onNone: () => "did not commit: a lock is held across accept",
      onSome: (exit) => (Exit.isFailure(exit) ? ending(exit) : undefined)
    })
    if (why !== undefined) {
      return yield* broken(at, `while a change waited in the page's accept, a second change ${why}`)
    }
    yield* tested.settle
    const landed = yield* state
    if (landed.version !== before.version + 1) {
      const moved = `from ${before.version} to ${landed.version}`
      return yield* broken(
        at,
        `while a change waited in the page's accept, a second change moved the version ${moved}`
      )
    }
    yield* Deferred.succeed(gate.release, Board.rejected("the law's veto"))
    const ended = yield* answered(Fiber.join(held))
    if (Option.isNone(ended)) return yield* broken(at, "a change the page refused did not end")
    if (Exit.isSuccess(ended.value) || !Cause.hasFails(ended.value.cause)) {
      return yield* broken(at, `a change the page refused ${ending(ended.value)}`)
    }
    yield* tested.settle
    const after = yield* state
    const since = yield* toldSince(tested, told)
    const n = editsOf(since).length
    const refusals = Array.filter(since, isRefused).length
    if (after.version !== landed.version || !Equal.equals(after.model, landed.model)) {
      return yield* broken(
        at,
        `a change the page refused moved the board from version ${landed.version} to ${after.version}`
      )
    }
    if (n !== 1 || refusals !== 1) {
      return yield* broken(
        at,
        `the two changes told ${n} edits and ${refusals} refusals: the second's edit, the first's refusal`
      )
    }
  }))

/** The arrows the keys try in turn, a part in hand, for a place where its drop lands something. */
const ARROWS = ["ArrowDown", "ArrowRight", "ArrowUp", "ArrowLeft"] as const

/** Whether the board shows a part in hand whose drop there lands something: a choice whose patch changes the model. */
const landsSomething = <M>(s: Board.State<M>): boolean =>
  isDragging(s.interaction) && Option.exists(s.interaction.preview.choice, (c) => c.patch.length > 0)

/**
 * The drop's case: on a board made for `model`, the keys walk to the first part that moves, pick it up, and carry it
 * to the first place an arrow shows where its drop lands something; Enter drops it there, and the drop waits in the
 * page's `accept`. A second change commits meanwhile, and the board still shows the part in hand: the drop's end is
 * not known till the page answers. Then the page refuses the drop, and the board shows it let go, landing nothing: the
 * version and the model as the second change left them.
 */
const dropRefused = <M, R>(make: BoardMaker<M, R>, tally: Tally, model: M, second: Edit<M>) =>
  Effect.scoped(Effect.gen(function*() {
    const at = { model, second: second.patch }
    const { gate, veto } = yield* gated
    const tested = yield* Effect.provideService(make(model, { accept: vetoed, animate: false }), Veto, veto)
    const hand = hands(tested)
    yield* hand.key("ArrowDown")
    yield* hand.key("Space")
    for (const arrow of ARROWS) {
      if (landsSomething(yield* hand.state) || !isDragging((yield* hand.state).interaction)) break
      yield* hand.key(arrow)
    }
    if (!landsSomething(yield* hand.state)) return
    yield* tested.board.input({ _tag: "Key", key: "Enter" })
    yield* answered(Effect.raceFirst(Deferred.await(gate.entered), tested.settle))
    // A drop the board refuses before it asks the page is not this case.
    if (!(yield* Deferred.isDone(gate.entered))) return
    tally.checked += 1
    const why = Option.match(yield* answered(tested.board.edit(second.patch)), {
      onNone: () => "did not commit",
      onSome: (exit) => (Exit.isFailure(exit) ? ending(exit) : undefined)
    })
    if (why !== undefined) return yield* broken(at, `while a drop waited in the page's accept, a second change ${why}`)
    const meanwhile = yield* hand.state
    if (!isDragging(meanwhile.interaction)) {
      return yield* broken(
        at,
        "while a drop waited in the page's accept, a second change landed and the board showed the part let go"
      )
    }
    yield* Deferred.succeed(gate.release, Board.rejected("the law's veto"))
    yield* tested.settle
    const after = yield* hand.state
    if (isDragging(after.interaction)) return yield* broken(at, "a drop the page refused still showed in hand")
    if (after.version !== meanwhile.version || !Equal.equals(after.model, meanwhile.model)) {
      const moved = `from version ${meanwhile.version} to ${after.version}`
      return yield* broken(at, `a drop the page refused moved the board ${moved}`)
    }
  }))

/** One case: the edit's, then the drop's, the second change the same in both. */
const refusedCleanly =
  <M, R>(make: BoardMaker<M, R>, tally: Tally) =>
  ([model, [firsts, seconds]]: readonly [M, readonly [ReadonlyArray<Edit<M>>, ReadonlyArray<Edit<M>>]]) =>
    Effect.gen(function*() {
      const heads = Array.getSomes([Array.head(firsts), Array.head(seconds)])
      if (!Array.isReadonlyArrayNonEmpty(heads)) return
      const first = Array.headNonEmpty(heads)
      const second = Array.lastNonEmpty(heads)
      yield* editRefused(make, tally, model, [first, second])
      yield* dropRefused(make, tally, model, second)
    })

/**
 * An `accept` that needs a service and waits refuses cleanly, holding no lock: on a board made for a model with an
 * `accept` that reads a service of the page's (provided where the board is made) and waits on the first change it is
 * asked, while that change waits a reader of the board ends and finds nothing landed, and a second change commits (one
 * version, one edit); then the page refuses the first, which fails with its refusal (no defect, no interrupt) and lands
 * nothing: the version and the model stay as the second left them, and the board tells its refusal and no edit of it.
 * The first change is a hand's drop too, on a board made afresh: the keys walk to the first part that moves, pick it
 * up and carry it where its drop lands something, and drop it; while the drop waits, the second change commits and the
 * board still shows the part in hand, its end not known till the page answers (M2: the board showed the drag ended at
 * the first change that landed, and its view said a drop refused there dropped); once refused, the part is let go and
 * nothing lands. The guide example and the models `arbitrary` draws (those given in their place), each with two edits
 * drawn for it (the first of each of two runs of `edits`; where one run drew none, the second change makes the first's
 * again).
 */
export const acceptEffectServicesLaw = <M, E, R>(
  diagram: Diagram.Diagram<M, E>,
  make: BoardMaker<M, R>,
  options?: ModelOptions
): Effect.Effect<void, LawError, R> =>
  counted("acceptEffectServicesLaw", "no change reached the page's accept", (tally) =>
    overModelsDrawn(
      "acceptEffectServicesLaw",
      diagram,
      (model) => Arbitrary.all([edits(diagram, model), edits(diagram, model)]),
      refusedCleanly(make, tally),
      { ...options, runs: options?.runs ?? 40 }
    ))
