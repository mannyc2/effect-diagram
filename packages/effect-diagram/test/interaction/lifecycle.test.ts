/**
 * Suite 6 of the interaction laws (`InteractionLaws`, spec 04 §4.2), `viewAdapterProxyLaw`'s suite beside it
 * (`viewAdapterProxy.test.ts`): a press during a stage's film hands off without a jump, and the drag then owns the
 * screen (`stagePlayToInteractHandoffLaw`), passing on the slider's stage, and rejecting a stage that cuts the film to
 * its last frame before the press's drag starts, one whose film plays on past the press, one that plays a film begun
 * with the drag in hand over it, and one that shows such a film's first frame; and a board's scope closed with a drag,
 * a change in `accept`, its persistence and an announcement under way leaves no fiber running
 * (`boardScopeZeroLeakLaw`), passing on the board for a kanban and a flowchart, and rejecting a board that forks the
 * fibers it runs for its life detached from its scope. Beside them, the stage's `play` as the handoff leaves it, a film
 * the stage runs for its caller: interrupting the caller ends the film on the frame it showed, and closing the stage's
 * scope ends it too, its `play` completing; each rejecting a film played where that never reaches it.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import type * as Diagram from "effect-diagram/Diagram"
import * as Motion from "effect-diagram/Motion"
import type * as Stage from "effect-diagram/Stage"
import * as Testing from "effect-diagram/testing"
import type * as Text from "effect-diagram/Text"
import { Flowchart } from "effect-diagram/types/flowchart"
import { Kanban } from "effect-diagram/types/kanban"
import * as Clock from "effect/Clock"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as Option from "effect/Option"
import * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as TestClock from "effect/testing/TestClock"
import * as Boards from "../../../board/src/internal/board/board.ts"
import type { ByTag } from "../../../board/src/internal/stage/stageTypes.ts"
import { within } from "../board/kit.ts"
import { sceneAt, type Slider } from "../drag/slider.ts"
import { rejects, stageOf } from "../stage/kit.ts"

/** Whether an input presses a pointer. */
const isDown = /*#__PURE__*/ Data.taggedEnum<ByTag<Stage.Input>>().$is("Down")

/** Whether the stage's pointer drags a part. */
const isDragging = /*#__PURE__*/ Data.taggedEnum<Stage.Interaction<Slider>>().$is("Dragging")

const { InteractionLaws } = Testing

type Maker<M> = Testing.InteractionLaws.BoardMaker<M, Text.TextMetrics>

/** The board for a diagram, as `Board.makeRecorded` makes it. */
const boardFor = <M, E>(diagram: Diagram.Diagram<M, E>): Maker<M> => (model, options) =>
  Board.makeRecorded(diagram)(model, options)

/** Broken: a board that forks the fibers it runs for its life detached, outside its scope (its `fork` seam). */
const detached = <M, E>(diagram: Diagram.Diagram<M, E>): Maker<M> => (model, options) =>
  Boards.makeRecorded(diagram, model, options, { fork: (effect) => Effect.forkDetach(effect) })

/** The slider's stage (`../stage/kit.ts`): a 10 × 10 knob centred at (50, 50) on a 300 × 100 track. */
const slider = stageOf()

/**
 * Broken: a stage that, pressed during a film, cuts the film to its last frame first: the press waits the film out on
 * the clock, so its drag starts from where the film ends (here the stage's drawing), not from the scene on screen.
 */
const fromLastFrame = Effect.map(stageOf(), (stage): Stage.Stage<Slider> => {
  let ends = 0
  const cut = Effect.flatMap(
    Clock.currentTimeMillis,
    (now) => (now < ends ? TestClock.adjust(ends - now) : Effect.void)
  )
  return {
    ...stage,
    play: (clip) =>
      Effect.andThen(
        Effect.map(Clock.currentTimeMillis, (now) => (ends = now + clip.durationMs + 50)),
        stage.play(clip)
      ),
    input: (input) => (isDown(input) ? Effect.andThen(cut, stage.input(input)) : stage.input(input))
  }
})

/** A film played by a player of its own, its frames shown on the stage's screen as they come, until it ends. */
const filmed = (stage: Stage.Stage<Slider>, clip: Motion.Clip | Motion.Timeline) =>
  Effect.scoped(Effect.gen(function*() {
    const player = yield* Motion.player(clip)
    yield* Effect.forkScoped(Stream.runForEach(player.frames, (scene) => SubscriptionRef.set(stage.scene, scene)))
    yield* player.awaitSettled
  }))

/** Broken: a stage whose film plays on past a press: its `play` shows the film's frames itself, until the film ends. */
const playingOn = Effect.map(
  stageOf(),
  (stage): Stage.Stage<Slider> => ({ ...stage, play: (clip) => filmed(stage, clip) })
)

/** A stage whose `play`, begun with a drag in hand, is `withDrag`'s; else the stage's own. */
const playingWithDrag = (
  withDrag: (stage: Stage.Stage<Slider>, clip: Motion.Clip | Motion.Timeline) => Effect.Effect<void>
) =>
  Effect.map(stageOf(), (stage): Stage.Stage<Slider> => ({
    ...stage,
    play: (clip) =>
      Effect.flatMap(
        SubscriptionRef.get(stage.interaction),
        (now) => (isDragging(now) ? withDrag(stage, clip) : stage.play(clip))
      )
  }))

/** Broken: a stage that plays a film begun with a drag in hand over the drag, until the film ends. */
const overDrag = playingWithDrag(filmed)

/** Broken: a stage whose play, begun with a drag in hand, completes at once but shows the film's first frame over it. */
const firstFrame = playingWithDrag((stage, clip) =>
  Motion.isTimeline(clip)
    ? Effect.flatMap(
      Stream.runHead(Motion.frames(clip, { paced: false })),
      Option.match({ onNone: () => Effect.void, onSome: (scene) => SubscriptionRef.set(stage.scene, scene) })
    )
    : Effect.void
)

const OK = (law: string) => ({ law, ok: true })

describe("InteractionLaws, suite 6: a film handing off to a press, and a board's scope closing", () => {
  it.effect("stagePlayToInteractHandoffLaw holds on the slider's stage", () =>
    Effect.gen(function*() {
      expect(yield* InteractionLaws.stagePlayToInteractHandoffLaw(slider)).toEqual(OK("stagePlayToInteractHandoffLaw"))
    }))

  it.effect("stagePlayToInteractHandoffLaw fails on a drag started from the film's last frame, and a film played on", () =>
    Effect.gen(function*() {
      // The first case: 75 ms into the 300 ms film, it holds the knob 4 px right and 3 px down (40% and 30% of its
      // 10 px); its last frame is the stage's drawing, so a drag started there moves the knob hypot(4, 3) = 5 px.
      const last = yield* InteractionLaws.stagePlayToInteractHandoffLaw(fromLastFrame)
      expect([last.ok, last.message]).toEqual([
        false,
        "a press 75 ms into the film moved knob 5 px: the drag did not start from the scene on screen"
      ])
      const on = yield* InteractionLaws.stagePlayToInteractHandoffLaw(playingOn)
      expect([on.ok, on.message]).toEqual([
        false,
        "a press 75 ms into the film left the film playing: its play did not end"
      ])
    }))

  it.effect("stagePlayToInteractHandoffLaw fails on a film played over the drag in hand, and on one showing a frame", () =>
    Effect.gen(function*() {
      const over = yield* InteractionLaws.stagePlayToInteractHandoffLaw(overDrag)
      expect([over.ok, over.message]).toEqual([
        false,
        "a film played with knob in hand played on: its play did not complete at once"
      ])
      const first = yield* InteractionLaws.stagePlayToInteractHandoffLaw(firstFrame)
      expect([first.ok, first.message]).toEqual([false, "a film played with knob in hand showed over the drag"])
    }))

  it.effect("boardScopeZeroLeakLaw holds on the board for a kanban and a flowchart", () =>
    Effect.gen(function*() {
      expect(yield* InteractionLaws.boardScopeZeroLeakLaw(Kanban, boardFor(Kanban))).toEqual(
        OK("boardScopeZeroLeakLaw")
      )
      expect(yield* InteractionLaws.boardScopeZeroLeakLaw(Flowchart, boardFor(Flowchart))).toEqual(
        OK("boardScopeZeroLeakLaw")
      )
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("boardScopeZeroLeakLaw fails on a board that forks its fibers detached from its scope", () =>
    Effect.gen(function*() {
      // Detached, one of the board's own fibers never ends: the one that follows the camera's changes, which never end.
      // The one that keeps each commit in the store ends with the outbox, which the close shuts.
      const leaked = yield* InteractionLaws.boardScopeZeroLeakLaw(Kanban, detached(Kanban))
      expect([leaked.ok, leaked.message]).toEqual([
        false,
        expect.stringMatching(/^1 of \d+ fibers were left running once the board's scope closed$/)
      ])
    }).pipe(Effect.provide(Testing.fixedText())))
})

describe("Stage.play: a film ends with its caller, and with its stage", () => {
  /** A film that cuts the knob to 90 (`away`), holds it there 100 ms, and brings it back to 50 over 200 ms. */
  const away = sceneAt(90)
  const film = Motion.timeline([
    { _tag: "Show", scene: away },
    { _tag: "Hold", duration: 100 },
    { _tag: "Show", scene: sceneAt(50) }
  ])

  /** The film's caller interrupted 50 ms in, while it holds the knob away: the screen keeps that frame. */
  const interrupted = (stage: Stage.Stage<Slider>) =>
    Effect.gen(function*() {
      const playing = yield* Effect.forkChild(stage.play(film), { startImmediately: true })
      yield* TestClock.adjust(50)
      expect(yield* SubscriptionRef.get(stage.scene)).toBe(away)
      yield* Fiber.interrupt(playing)
      yield* TestClock.adjust(film.durationMs)
      expect(yield* SubscriptionRef.get(stage.scene)).toBe(away)
    })

  /** The stage's scope closed 50 ms into the film: its `play` completes then, with no time passing. */
  const closed = (made: Testing.InteractionLaws.StageMaker<Slider, Slider>) =>
    Effect.gen(function*() {
      const scope = yield* Scope.make()
      const stage = yield* Scope.provide(made, scope)
      const playing = yield* Effect.forkChild(stage.play(film), { startImmediately: true })
      yield* TestClock.adjust(50)
      expect(yield* SubscriptionRef.get(stage.scene)).toBe(away)
      yield* Scope.close(scope, Exit.void)
      expect(yield* within(Fiber.await(playing))).toBe(true)
      expect(Exit.isSuccess(yield* Fiber.await(playing))).toBe(true)
    })

  it.effect("a play whose caller is interrupted ends its film on the frame it showed", () =>
    Effect.gen(function*() {
      yield* interrupted(yield* slider)
      // Mutant: the film plays in a fiber of its own, started as the real one is, which its caller's interrupt never
      // reaches: it plays on to its end, the knob back home.
      const stage = yield* slider
      yield* rejects(interrupted({
        ...stage,
        play: (clip) => Effect.flatMap(Effect.forkDetach(stage.play(clip), { startImmediately: true }), Fiber.join)
      }))
    }))

  it.effect("a play completes once its stage's scope closes", () =>
    Effect.gen(function*() {
      yield* closed(slider)
      // Mutant: the film plays in its caller, which the stage's close never reaches (`playingOn`).
      yield* rejects(closed(playingOn))
    }))
})
