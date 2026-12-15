/**
 * Suite 6 of spec 04 §4.2: what a stage and a board leave behind when one thing gives way to another. A stage playing
 * a film hands off to a press without a jump: the press's drag starts from the scene on screen, and the film's play
 * ends (`stagePlayToInteractHandoffLaw`). A board's scope closed with everything under way (a drag in hand, a change
 * waiting in the page's `accept`, its persistence running, an announcement pending) leaves no fiber it started running
 * (`boardScopeZeroLeakLaw`), counted by `FiberDiagnostics` as `MotionLaws.playerLifecycleAndZeroLeak` counts a
 * player's. The suite's third law, `viewAdapterProxyLaw`, is in `viewAdapterProxy.ts`.
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as A11y from "@effect-diagram/board/A11y"
import * as Board from "@effect-diagram/board/Board"
import type * as Stage from "@effect-diagram/board/Stage"
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as Drag from "@effect-diagram/drag/Drag"
import * as Motion from "@effect-diagram/motion/Motion"
import * as Camera from "@effect-diagram/scene/Camera"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Clock from "effect/Clock"
import * as Context from "effect/Context"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as FiberDiagnostics from "effect/FiberDiagnostics"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as TestClock from "effect/testing/TestClock"
import { int } from "../../internal/testing/attached.ts"
import {
  answered,
  type BoardMaker,
  counted,
  gated,
  hands,
  overModelsDrawn,
  pick,
  pressOn,
  type Tally,
  Veto,
  vetoed
} from "../../internal/testing/interaction.ts"
import { broken, check } from "../../internal/testing/run.ts"
import { type Edit, edits } from "../edits.ts"
import type { LawResult } from "../law.ts"
import type { LawOptions } from "../models.ts"

/** A stage a law plays a film on and presses: made afresh for each case, in the scope the law gives it. */
export type StageMaker<S, A, R = never> = Effect.Effect<Stage.Stage<S, A>, never, Scope.Scope | R>

/**
 * A case of the handoff: the part pressed (the `part`-th of those a press can hit, counted round them), how far the
 * film takes the stage's drawing away (`dx` and `dy`, in % of the part's size), and when in the film the press comes
 * (`at`, in % of its length).
 */
const Handoff = /*#__PURE__*/ Schema.Struct({
  part: /*#__PURE__*/ int(0, 255),
  dx: /*#__PURE__*/ int(-150, 150),
  dy: /*#__PURE__*/ int(-150, 150),
  at: /*#__PURE__*/ int(3, 97)
})
type Handoff = typeof Handoff.Type

/** The first case: the first part, taken 40% and 30% of its size away, pressed while the film holds it there. */
const HELD_AWAY: Handoff = { part: 0, dx: 40, dy: 30, at: 25 }

/** How long the film holds the drawing away before it eases back (200 ms, a `Show`'s), in ms. */
const HOLD = 100

/** A move under half a px is no jump: what a frame's rounding leaves. */
const STILL = 0.5

/** The stage's camera is read over no viewport (`Stage.camera`). */
const NO_VIEWPORT = { width: 0, height: 0 }

const r = (v: number): number => Number.round(v, 2)

/** How far a box moved: the farther of its two corners. */
const shift = (a: Scene.Box, b: Scene.Box): number =>
  Math.max(
    Math.hypot(a.x - b.x, a.y - b.y),
    Math.hypot(a.x + a.width - (b.x + b.width), a.y + a.height - (b.y + b.height))
  )

/** None moved: where `farthest` starts. */
const NONE_MOVED: readonly [string, number] = ["", 0]

/** The mark of `from` that moved the most on screen in `to` (by id; one `to` draws no more is passed over), and how far. */
const farthest = (from: Scene.Scene, to: Scene.Scene): readonly [string, number] => {
  const ids = new Set(Array.map(to.marks, (m) => m.id))
  return Array.reduce(from.marks, NONE_MOVED, (worst, m) => {
    if (!ids.has(m.id)) return worst
    const d = shift(Scene.boundsOf(from, [m.id]), Scene.boundsOf(to, [m.id]))
    return d > worst[1] ? [m.id, d] : worst
  })
}

/** How a play ended, as the law says it. */
const ended = (exit: Exit.Exit<unknown, unknown>): string =>
  Exit.isSuccess(exit) ? "completed" : Cause.hasInterruptsOnly(exit.cause) ? "was interrupted" : "died"

/**
 * One case: on a stage made for it, a film takes the drawing away, holds it, and eases it back; a press on the part as
 * the film shows it picks the part up, its drag's first preview where the screen showed every mark (and so the screen
 * after it), the film's play completed at once, and the film showing nothing more once its time has passed; then the
 * film played again, with the drag in hand, shows nothing and completes at once.
 */
const handedOff = <S, A, R>(make: StageMaker<S, A, R>, tally: Tally) => (c: Handoff) =>
  Effect.scoped(Effect.gen(function*() {
    const stage = yield* make
    const drawn = yield* SubscriptionRef.get(stage.scene)
    const mains = Drag.mainMarks(drawn)
    const parts = Array.filter([...mains.keys()], (p) => Option.isSome(pressOn(drawn, p)))
    const part = Array.get(parts, c.part % Math.max(1, parts.length))
    const main = Option.flatMap(part, (p) => Option.fromUndefinedOr(mains.get(p)))
    if (Option.isNone(part) || Option.isNone(main)) return
    const size = Scene.bounds([main.value])
    const away = Scene.translate(drawn, { x: (size.width * c.dx) / 100, y: (size.height * c.dy) / 100 })
    const film = Motion.timeline([
      { _tag: "Show", scene: away },
      { _tag: "Hold", duration: HOLD },
      { _tag: "Show", scene: drawn }
    ])
    const t = Math.round((film.durationMs * c.at) / 100)
    const playing = yield* Effect.forkScoped(stage.play(film), { startImmediately: true })
    yield* TestClock.adjust(t)
    const shown = yield* SubscriptionRef.get(stage.scene)
    const at = pressOn(shown, part.value)
    // A part the film shows under another is no press's.
    if (Option.isNone(at)) return
    const into = `a press ${t} ms into the film`
    const view = Camera.project(yield* SubscriptionRef.get(stage.camera), NO_VIEWPORT, at.value)
    yield* stage.input({ _tag: "Down", sample: Drag.sample(view, 1, yield* Clock.currentTimeMillis), pointer: 1 })
    const held = yield* SubscriptionRef.get(stage.interaction)
    if (held._tag !== "Dragging" || held.part !== part.value) {
      const got = held._tag === "Dragging" ? held.part : "nothing"
      return yield* broken(c, `${into} on ${part.value}, where the film showed it, picked up ${got}`)
    }
    const [id, jump] = farthest(shown, held.preview.scene)
    if (jump > STILL) {
      return yield* broken(c, `${into} moved ${id} ${r(jump)} px: the drag did not start from the scene on screen`)
    }
    const [seen, jolt] = farthest(shown, yield* SubscriptionRef.get(stage.scene))
    if (jolt > STILL) return yield* broken(c, `${into} moved ${seen} ${r(jolt)} px on screen`)
    const play = yield* answered(Fiber.await(playing))
    if (Option.isNone(play)) return yield* broken(c, `${into} left the film playing: its play did not end`)
    if (Exit.isFailure(play.value)) {
      return yield* broken(c, `${into} ended the film, whose play ${ended(play.value)}, not completed`)
    }
    yield* owned(stage, film, c, into, part.value)
    if (farthest(drawn, shown)[1] > STILL) tally.checked += 1
  }))

/** Whether the stage shows its drag, once the clock has moved by `ms`: a drag in hand, its preview's scene on screen. */
const showsDrag = <S, A>(stage: Stage.Stage<S, A>, ms: number) =>
  Effect.gen(function*() {
    yield* TestClock.adjust(ms)
    yield* Effect.repeat(Effect.yieldNow, { times: 100 })
    const now = yield* SubscriptionRef.get(stage.interaction)
    return now._tag === "Dragging" && (yield* SubscriptionRef.get(stage.scene)) === now.preview.scene
  })

/**
 * The drag in hand owns the screen: once the film's time has passed the screen shows the drag, and a film played now
 * shows no frame, its play completing at once (no time passing).
 */
const owned = <S, A>(stage: Stage.Stage<S, A>, film: Motion.Timeline, c: Handoff, into: string, part: string) =>
  Effect.gen(function*() {
    if (!(yield* showsDrag(stage, film.durationMs))) {
      return yield* broken(c, `once ${into} took over, the film went on showing over the drag`)
    }
    const other = `a film played with ${part} in hand`
    const again = yield* answered(Fiber.await(yield* Effect.forkScoped(stage.play(film), { startImmediately: true })))
    if (Option.isNone(again)) return yield* broken(c, `${other} played on: its play did not complete at once`)
    if (Exit.isFailure(again.value)) return yield* broken(c, `${other} ${ended(again.value)}, not completed`)
    if (!(yield* showsDrag(stage, film.durationMs))) return yield* broken(c, `${other} showed over the drag`)
  })

/**
 * `stagePlayToInteractHandoffLaw`: a stage playing a film hands off to a press without a jump. A film takes the stage's
 * drawing away (by the part's size times `dx` and `dy` %), holds it there 100 ms and eases it back in 200 ms; a press
 * on the part as the film shows it, `at` % into the film, picks the part up, and its drag's first preview shows every
 * mark where the screen did (within half a px), as does the screen; the film's play completes at once (no time
 * passing), and once the film's time has passed the screen still shows the drag. The drag owns the screen: the film
 * played again with the drag in hand shows no frame, its play completing at once. Each case is made in a scope of its
 * own by `make`. It runs on the caller's `TestClock` (`it.effect` provides one), which plays the film. A run in which
 * no press came while the film showed its part away checked nothing, and fails.
 */
export const stagePlayToInteractHandoffLaw = <S, A, R>(
  make: StageMaker<S, A, R>,
  options?: LawOptions
): Effect.Effect<LawResult, never, R> =>
  counted("no press came while the film showed its part away", (tally) =>
    check(
      "stagePlayToInteractHandoffLaw",
      Arbitrary.schema(Handoff),
      [HELD_AWAY],
      handedOff(make, tally),
      { ...options, runs: options?.runs ?? 30 }
    ))

/** What one case of the zero-leak law draws for its model: the change held in `accept`, the one that lands, a part. */
type Midway<M> = readonly [ReadonlyArray<Edit<M>>, ReadonlyArray<Edit<M>>, number]

/**
 * The region whose fibers the law counts: a board made for `model` in a scope of its own, with the library's memory
 * store for its persistence and an announcer of `A11y.make`; a change held in the page's `accept`, then another landed
 * and kept, a part pressed and moved past the slop, and two announcements under one key (the second pending); then
 * the scope closed. Says whether all four were under way as it closed.
 */
const midway = <M, R>(make: BoardMaker<M, R>, model: M, [held, landed, n]: Midway<M>) =>
  Effect.gen(function*() {
    const scope = yield* Scope.make()
    const said: Array<A11y.Announcement> = []
    const announcer = yield* Scope.provide(A11y.make((a) => Effect.sync(() => said.push(a))), scope)
    const store = yield* Scope.provide(Layer.build(Layer.fresh(Board.layerPersistenceMemory)), scope)
    const { gate, veto } = yield* gated
    const tested = yield* make(model, { accept: vetoed, animate: false }).pipe(
      Effect.provideService(Veto, veto),
      Effect.provideService(A11y.Announcer, A11y.Announcer.of(announcer)),
      Effect.provideContext(store),
      Scope.provide(scope)
    )
    const asked = yield* Effect.forEach(Array.take(held, 1), (e) => Effect.forkIn(tested.board.edit(e.patch), scope), {
      concurrency: 1
    })
    const ends = Effect.forEach(asked, Fiber.await, { concurrency: 1 })
    yield* answered(Effect.raceFirst(Deferred.await(gate.entered), ends))
    // The next change the page is asked would wait in its place, so one lands only once the first waits there.
    const entered = yield* Deferred.isDone(gate.entered)
    const kept = entered
      ? yield* Effect.forEach(Array.take(landed, 1), (e) => answered(tested.board.edit(e.patch)), { concurrency: 1 })
      : []
    const stored = Array.some(kept, (o) => Option.exists(o, Exit.isSuccess))
      ? yield* answered(Stream.runHead(Context.get(store, Board.Persistence).entries))
      : Option.none()
    yield* tested.settle
    const hand = hands(tested)
    const state = yield* hand.state
    const at = Option.flatMap(pick(tested, state.scene, n), (part) => pressOn(state.scene, part))
    if (Option.isSome(at)) {
      yield* hand.pointer("Down", at.value)
      yield* hand.pointer("Move", { x: at.value.x + 24, y: at.value.y + 24 })
    }
    yield* announcer.announce("picked up", { key: "law" })
    yield* announcer.announce("over a target", { key: "law" })
    const dragging = (yield* hand.state).interaction._tag === "Dragging"
    const waiting = entered && Array.some(asked, (f) => f.pollUnsafe() === undefined)
    const persisted = Option.exists(stored, (exit) => Exit.isSuccess(exit) && Option.isSome(exit.value))
    // The board says its own words too (a part pressed and carried): of the law's two, the second still waits.
    const pending = Array.filter(said, (a) => a.key === "law").length === 1
    yield* Scope.close(scope, Exit.void)
    return dragging && waiting && persisted && pending
  })

/**
 * One case: the region run under a `FiberDiagnostics` of its own, which once the region's scope has closed and its
 * fibers had their turns finds none of those started in it still running.
 */
const closedMidway = <M, R>(make: BoardMaker<M, R>, tally: Tally) => ([model, drawn]: readonly [M, Midway<M>]) =>
  Effect.gen(function*() {
    // @effect-diagnostics-next-line experimentalApiUsage:off -- spec 04 §4.2 counts leaked fibers with FiberDiagnostics
    const diagnostics = yield* FiberDiagnostics.make()
    // @effect-diagnostics-next-line experimentalApiUsage:off -- spec 04 §4.2 counts leaked fibers with FiberDiagnostics
    const underWay = yield* Effect.withSupervisor(midway(make, model, drawn), diagnostics)
    // @effect-diagnostics-next-line experimentalApiUsage:off -- spec 04 §4.2 counts leaked fibers with FiberDiagnostics
    yield* FiberDiagnostics.settle(diagnostics)
    // @effect-diagnostics-next-line experimentalApiUsage:off -- spec 04 §4.2 counts leaked fibers with FiberDiagnostics
    const left = yield* FiberDiagnostics.snapshot(diagnostics)
    // @effect-diagnostics-next-line experimentalApiUsage:off -- spec 04 §4.2 counts leaked fibers with FiberDiagnostics
    const { started } = yield* FiberDiagnostics.stats(diagnostics)
    if (started === 0) return yield* broken(model, "no fiber was seen: the diagnostics watched nothing")
    if (left.length > 0) {
      return yield* broken(model, `${left.length} of ${started} fibers were left running once the board's scope closed`)
    }
    if (underWay) tally.checked += 1
  })

/**
 * `boardScopeZeroLeakLaw`: a board's scope closed mid-drag and mid-commit, with its persistence running and an
 * announcement pending, leaves no fiber it started. For each model and the edits drawn for it, a board made by `make`
 * in a scope of the law's, given the library's memory store (`Board.layerPersistenceMemory`) and an announcer of
 * `A11y.make`, holds the first edit in the page's `accept`, lands and keeps another, has a part pressed and moved past
 * the slop, and has its announcer told two things under one key, the second waiting out the key's window; then the
 * scope closes, and `FiberDiagnostics`, installed over all of it, finds no fiber started there still running. A run in
 * which no case had all four under way as the scope closed checked nothing, and fails.
 */
export const boardScopeZeroLeakLaw = <M, E, R>(
  diagram: Diagram.Diagram<M, E>,
  make: BoardMaker<M, R>,
  options?: LawOptions
): Effect.Effect<LawResult, never, R> =>
  counted("no case closed the board's scope with a drag, an accept, a kept change and an announcement under way", (
    tally
  ) =>
    overModelsDrawn(
      "boardScopeZeroLeakLaw",
      diagram,
      (model) => Arbitrary.all([edits(diagram, model), edits(diagram, model), Arbitrary.schema(int(0, 255))]),
      closedMidway(make, tally),
      { ...options, runs: options?.runs ?? 20 }
    ))
