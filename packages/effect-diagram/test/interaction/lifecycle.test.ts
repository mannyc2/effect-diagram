/**
 * Suite 6 of the interaction laws (`InteractionLaws`, spec 04 §4.2), `viewAdapterProxyLaw`'s suite beside it
 * (`viewAdapterProxy.test.ts`): a press during a stage's film hands off without a jump
 * (`stagePlayToInteractHandoffLaw`), passing on the slider's stage, and rejecting a stage that cuts the film to its last
 * frame before the press's drag starts and one whose film plays on past the press; and a board's scope closed with a
 * drag, a change in `accept`, its persistence and an announcement under way leaves no fiber running
 * (`boardScopeZeroLeakLaw`), passing on the board for a kanban and a flowchart, and rejecting a board that forks the
 * fibers it runs for its life detached from its scope.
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
import * as Effect from "effect/Effect"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as TestClock from "effect/testing/TestClock"
import * as Boards from "../../../board/src/internal/board/board.ts"
import type { Slider } from "../drag/slider.ts"
import { stageOf } from "../stage/kit.ts"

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
    input: (input) => (input._tag === "Down" ? Effect.andThen(cut, stage.input(input)) : stage.input(input))
  }
})

/** Broken: a stage whose film plays on past a press: its `play` shows the film's frames itself, until the film ends. */
const playingOn = Effect.map(stageOf(), (stage): Stage.Stage<Slider> => ({
  ...stage,
  play: (clip) =>
    Effect.scoped(Effect.gen(function*() {
      const player = yield* Motion.player(clip)
      yield* Effect.forkScoped(Stream.runForEach(player.frames, (scene) => SubscriptionRef.set(stage.scene, scene)))
      yield* player.awaitSettled
    }))
}))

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
      // Detached, two of the board's own fibers never end: the one that keeps each commit in the store, waiting on an
      // outbox the close never shuts, and the one that follows the camera's changes, which never end.
      const leaked = yield* InteractionLaws.boardScopeZeroLeakLaw(Kanban, detached(Kanban))
      expect([leaked.ok, leaked.message]).toEqual([
        false,
        expect.stringMatching(/^2 of \d+ fibers were left running once the board's scope closed$/)
      ])
    }).pipe(Effect.provide(Testing.fixedText())))
})
