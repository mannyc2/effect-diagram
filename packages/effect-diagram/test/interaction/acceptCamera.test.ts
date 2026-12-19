/**
 * Suite 4 of the interaction laws (`InteractionLaws`, spec 04 §4.2): an `accept` that needs a service and waits refuses
 * cleanly and holds no lock while it waits, a hand's drop it holds shown in hand till it answers
 * (`acceptEffectServicesLaw`), passing on the board for a kanban and a flowchart, and rejecting `v2/p4-board`'s commit
 * (one lock every change took as it asked `accept`), a board that lands what the page refuses, and one that shows a
 * drag ended at any change that lands while its drop waits (round 5's); and a camera's zoom is anchored, stepped and
 * bounded as its options say, its pinned marks staying put on screen (`unifiedCameraLaw`), passing on a stage, and on
 * a board and a stage given the same options, their cameras agreeing, and rejecting a zoom about the view's origin, a
 * stage that drops the options it is given, a view that takes its camera into its pinned marks too, two stages that
 * show no point alike, a camera that gives Command with the wheel the pinch's rate, and one that pans Command's wheel
 * where a wheel pans.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import type * as Diagram from "effect-diagram/Diagram"
import * as Scene from "effect-diagram/Scene"
import * as Stage from "effect-diagram/Stage"
import * as Testing from "effect-diagram/testing"
import type * as Text from "effect-diagram/Text"
import { Flowchart } from "effect-diagram/types/flowchart"
import { Kanban } from "effect-diagram/types/kanban"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Semaphore from "effect/Semaphore"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { amend } from "../../../board/src/internal/board/actor.ts"
import * as Boards from "../../../board/src/internal/board/board.ts"
import * as Commits from "../../../board/src/internal/board/commit.ts"
import type { Commit } from "../../../board/src/internal/board/live.ts"
import { sceneAt, slider, stops } from "../drag/slider.ts"
import { rewriting } from "../stage/kit.ts"

/** Whether the page refused a change. */
const isRejected = /*#__PURE__*/ Data.taggedEnum<Board.AcceptResult>().$is("Reject")

/** The inputs' guards. */
const { $is: isInput } = /*#__PURE__*/ Data.taggedEnum<Stage.Input>()
const isWheel = /*#__PURE__*/ isInput("Wheel")
const isPinch = /*#__PURE__*/ isInput("Pinch")

const { InteractionLaws } = Testing

type Maker<M> = Testing.InteractionLaws.BoardMaker<M, Text.TextMetrics>
type Hosts<R = never> = Testing.InteractionLaws.CameraHosts<R>

/** The board for a diagram, as `Board.makeRecorded` makes it. */
const boardFor = <M, E>(diagram: Diagram.Diagram<M, E>): Maker<M> => (model, options) =>
  Board.makeRecorded(diagram)(model, options)

/**
 * Broken: `v2/p4-board`'s commit, which asked the page's `accept` inside it: one lock every change takes as it asks
 * `accept`, let go once the change commits (the `commit` seam) or the page refuses it. (An `accept` asked inside the
 * `Effect.tx` alone would hold no lock: Effect 4's transactions are optimistic, and a conflict runs the body again.)
 */
const lockedAccept = <M, E>(diagram: Diagram.Diagram<M, E>): Maker<M> => (model, options) =>
  Effect.gen(function*() {
    const lock = yield* Semaphore.make(1)
    const page = options.accept
    const accept = page === undefined ? undefined : (change: Board.Change<M>) =>
      Effect.andThen(
        lock.take(1),
        Effect.tap(page(change), (answer) => (isRejected(answer) ? lock.release(1) : Effect.void))
      )
    const commit: Commit = (live, p) => Effect.ensuring(Commits.commit(live, p), lock.release(1))
    return yield* Boards.makeRecorded(diagram, model, { ...options, accept }, { commit })
  })

/**
 * Broken: a board that shows a drag ended at any change that lands while its drop waits in `accept`, as round 5's read
 * the drop's end from the version: each commit settles the drag's end before it publishes.
 */
const endedByAnyChange = <M, E>(diagram: Diagram.Diagram<M, E>): Maker<M> => (model, options) => {
  const commit: Commit = (live, p) => Effect.andThen(amend(live, { ending: false }), Commits.commit(live, p))
  return Boards.makeRecorded(diagram, model, options, { commit })
}

/** Broken: a board that asks the page's `accept` and lands the change whatever the page answers. */
const deaf = <M, E>(diagram: Diagram.Diagram<M, E>): Maker<M> => (model, options) => {
  const page = options.accept
  return Board.makeRecorded(diagram)(model, {
    ...options,
    accept: page === undefined ? undefined : (change) => Effect.as(page(change), Board.accepted)
  })
}

/** A drawing with a legend pinned to the viewport's top left: a group that takes none of the camera. */
const withLegend = (scene: Scene.Scene): Scene.Scene =>
  Scene.group(scene, { id: "legend", space: "viewport" }, [
    { _tag: "Rect", id: "key", role: "decoration", x: 8, y: 8, width: 48, height: 16 }
  ])

/** A stage that shows `scene` with a legend pinned (the slider, whatever its value), given the camera options. */
const showing = (scene: Scene.Scene, camera: Stage.CameraOptions) =>
  Stage.make({
    state: { value: 50 },
    target: slider({ spec: () => stops(), render: () => Effect.succeed(withLegend(scene)) }),
    camera
  })

/** The slider's stage, its 300 × 100 drawing with a legend pinned. */
const stage: Hosts = (camera) => Effect.map(showing(sceneAt(50), camera), (s) => Array.of(InteractionLaws.stageHost(s)))

/** A board for the kanban guide, and a stage that shows its scene with a legend pinned, given the same options. */
const stageAndBoard: Hosts<Text.TextMetrics> = (camera) =>
  Effect.gen(function*() {
    const tested = yield* Board.makeRecorded(Kanban)(Kanban.guide.example, { camera, animate: false })
    const shown = yield* showing((yield* SubscriptionRef.get(tested.board.state)).scene, camera)
    return [InteractionLaws.stageHost(shown), InteractionLaws.boardHost(tested)] as const
  })

/** Broken: a stage whose wheels and pinches zoom about the view's origin, not about their point. */
const aboutOrigin: Hosts = (camera) =>
  Effect.map(
    showing(sceneAt(50), camera),
    (s) =>
      Array.of(InteractionLaws.stageHost(rewriting(s, (input) =>
        isWheel(input) || isPinch(input) ? [{ ...input, at: { x: 0, y: 0 } }] : [input])))
  )

/** Broken: a stage made without the camera options it is given: the default steps and bounds, a wheel that zooms. */
const optionless: Hosts = () => Effect.map(showing(sceneAt(50), {}), (s) => Array.of(InteractionLaws.stageHost(s)))

/** Broken: a view that takes its camera into the groups pinned to the viewport too, which then move with it. */
const unpinned: Hosts = (camera) =>
  Effect.map(showing(sceneAt(50), camera), (s) => {
    const host = InteractionLaws.stageHost(s)
    const zoomed = (scene: Scene.Scene): Scene.Scene => ({
      ...scene,
      groups: Array.map(scene.groups ?? [], (g) => (g.space === "viewport" ? { ...g, transform: scene.camera } : g))
    })
    return Array.of({ ...host, shown: Effect.map(host.shown, zoomed) })
  })

/**
 * Broken: two stages that disagree: the second's camera starts zoomed in about the view's origin, so each moves as its
 * inputs say, but they never show a point alike.
 */
const disagreeing: Hosts = (camera) =>
  Effect.gen(function*() {
    const one = yield* showing(sceneAt(50), camera)
    const two = yield* showing(sceneAt(50), camera)
    yield* two.input({ _tag: "Pinch", at: { x: 0, y: 0 }, scale: 2 })
    return [InteractionLaws.stageHost(one), InteractionLaws.stageHost(two, "second stage")] as const
  })

/** Broken: a camera that gives Command with the wheel the pinch's rate, as Control's: `meta` read as `ctrl`. */
const commandAsControl: Hosts = (camera) =>
  Effect.map(
    showing(sceneAt(50), camera),
    (s) =>
      Array.of(InteractionLaws.stageHost(rewriting(s, (input) =>
        isWheel(input) && input.meta === true ? [{ ...input, ctrl: true }] : [input])))
  )

/** Broken: a camera deaf to Command, which reads its wheel as a plain one: under "pan", it pans. */
const commandUnheard: Hosts = (camera) =>
  Effect.map(
    showing(sceneAt(50), camera),
    (s) =>
      Array.of(InteractionLaws.stageHost(rewriting(s, (input) =>
        isWheel(input)
          ? [{ _tag: "Wheel", at: input.at, deltaX: input.deltaX, deltaY: input.deltaY, ctrl: input.ctrl }]
          : [input])))
  )

const OK = (law: string) => ({ law, ok: true })

describe("InteractionLaws, suite 4: a page's accept, and the camera", () => {
  it.effect("acceptEffectServicesLaw holds on the board for a kanban and a flowchart", () =>
    Effect.gen(function*() {
      expect(yield* InteractionLaws.acceptEffectServicesLaw(Kanban, boardFor(Kanban))).toEqual(
        OK("acceptEffectServicesLaw")
      )
      expect(yield* InteractionLaws.acceptEffectServicesLaw(Flowchart, boardFor(Flowchart))).toEqual(
        OK("acceptEffectServicesLaw")
      )
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("acceptEffectServicesLaw fails on a board that asks accept under a lock, one deaf to a refusal, and one that shows a drop ended at any change", () =>
    Effect.gen(function*() {
      const locked = yield* InteractionLaws.acceptEffectServicesLaw(Kanban, lockedAccept(Kanban))
      expect([locked.ok, locked.message]).toEqual([
        false,
        "while a change waited in the page's accept, a second change did not commit: a lock is held across accept"
      ])
      const landed = yield* InteractionLaws.acceptEffectServicesLaw(Kanban, deaf(Kanban))
      expect([landed.ok, landed.message]).toEqual([false, "a change the page refused landed"])
      const early = yield* InteractionLaws.acceptEffectServicesLaw(Kanban, endedByAnyChange(Kanban))
      expect([early.ok, early.message]).toEqual([
        false,
        "while a drop waited in the page's accept, a second change landed and the board showed the part let go"
      ])
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("unifiedCameraLaw holds on a stage", () =>
    Effect.gen(function*() {
      expect(yield* InteractionLaws.unifiedCameraLaw(stage)).toEqual(OK("unifiedCameraLaw"))
    }))

  /**
   * Deaf to its options, a stage pans no wheel where the page asks one to pan: the law's case of Command's wheels, under
   * "pan", ends with a plain wheel of (30, 40) at the drawing's middle, (150, 50), which pans by (-30, -40). Zoomed by
   * it instead, by `2 ^ (-40 / 500)` = 0.94606 about (150, 50) (the wheels before it zoom alike either way), it takes
   * what showed at (0, 0) to (150 - 150 × 0.94606, 50 - 50 × 0.94606) = (8.09, 2.70).
   */
  it.effect("unifiedCameraLaw fails on a zoom about the origin, deaf options, pinned marks moved, and hosts apart", () =>
    Effect.gen(function*() {
      const origin = yield* InteractionLaws.unifiedCameraLaw(aboutOrigin)
      expect([origin.ok, origin.message]).toEqual([
        false,
        "the stage's wheel of (0, -500) at (99, 50) moved the scene point under it 110.91 px"
      ])
      const deafToOptions = yield* InteractionLaws.unifiedCameraLaw(optionless)
      expect([deafToOptions.ok, deafToOptions.message]).toEqual([
        false,
        "the stage's wheel of (30, 40) at (150, 50) moved what showed at (0, 0) to (8.09, 2.7), not (-30, -40)"
      ])
      const moved = yield* InteractionLaws.unifiedCameraLaw(unpinned)
      expect([moved.ok, moved.message]).toEqual([
        false,
        "the stage's wheel of (0, -500) at (99, 50) moved key, pinned to the viewport, 100.22 px on screen"
      ])
      const apart = yield* InteractionLaws.unifiedCameraLaw(disagreeing)
      expect([apart.ok, apart.message]).toEqual([
        false,
        "before any input, the second stage shows the scene point (300, 0) at (600, 0), the stage at (300, 0)"
      ])
    }))

  /**
   * The law's case of Command with the wheel, under "pan": its first wheel, Command with 4.78 px up (a trackpad's few)
   * at (99, 50), a third of the way across the slider's 300 × 100 drawing and half way down, zooms from 1 by
   * `2 ^ (4.78 / 500)` = 1.0066 about that point, as a plain wheel's zoom. Read as Control's, at the pinch's rate, it
   * zooms by `e ^ 0.0478` = 1.0490 instead, so the far corners, (201, ±50) from the point, land 207.13 × 0.0423 =
   * 8.76 px from where they belong. Read as a plain wheel, it pans 4.78 px instead, taking the scene point under it
   * along.
   */
  it.effect("unifiedCameraLaw fails on a camera that gives Command the pinch's rate, and one that pans a Command wheel under \"pan\"", () =>
    Effect.gen(function*() {
      const pinchRate = yield* InteractionLaws.unifiedCameraLaw(commandAsControl)
      expect([pinchRate.ok, pinchRate.message]).toEqual([
        false,
        "the stage's meta wheel of (0, -4.78) at (99, 50) zoomed from 1 to 1.05, not 1.01"
      ])
      const panned = yield* InteractionLaws.unifiedCameraLaw(commandUnheard)
      expect([panned.ok, panned.message]).toEqual([
        false,
        "the stage's meta wheel of (0, -4.78) at (99, 50) moved the scene point under it 4.78 px"
      ])
    }))

  it.effect("unifiedCameraLaw holds on a board given the stage's camera options, their cameras agreeing", () =>
    Effect.gen(function*() {
      expect(yield* InteractionLaws.unifiedCameraLaw(stageAndBoard)).toEqual(OK("unifiedCameraLaw"))
    }).pipe(Effect.provide(Testing.fixedText())))
})
