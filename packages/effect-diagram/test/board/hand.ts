/**
 * A hand on the kanban guide's board, 640 px wide, for the tests of a page's code run in the board's turn (its tools,
 * its drags): each input sent through `rewrite` (a test's mutant; as given, unchanged), then the board settled within
 * `TURNS` turns of the scheduler, the clock never moving, so a board that stops answering fails the test, not hangs it.
 * Every entry logged in a run is kept (`run`): the board's own fibers log under the run's logger.
 *
 * Worked by hand: Todo holds Write the docs, the card docs at (32, 76), 192 by 56; Done is 200 px wide from x 232. The
 * card is pressed at its middle, (128, 104); `carry` moves it in 8 steps to Done's middle across at the card's height,
 * (332, 104), and lets go, which lands it in Done, one change, at version 1, the card selected as it was pressed.
 */
import { expect } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import * as Drag from "effect-diagram/Drag"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing/text"
import type * as Text from "effect-diagram/Text"
import { Kanban } from "effect-diagram/types/kanban"
import type { Model_ as KanbanModel } from "effect-diagram/types/kanban"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import * as Logger from "effect/Logger"
import * as Option from "effect/Option"
import type * as Scope from "effect/Scope"
import * as SubscriptionRef from "effect/SubscriptionRef"

export type Model = KanbanModel

export const kanban = Kanban.guide.example as Model

/** The defects a cause carries. */
const defectsOf = (cause: Cause.Cause<unknown>): ReadonlyArray<unknown> =>
  Array.flatMap(cause.reasons, (r) => (Cause.isDieReason(r) ? [r.defect] : []))

/** An entry logged: its level and the defects its cause carries. */
export interface Logged {
  readonly level: string
  readonly defects: ReadonlyArray<unknown>
}

/** A run on the kanban board's text, and every entry logged in it. */
export const run = <A, E>(f: Effect.Effect<A, E, Scope.Scope | Text.TextMetrics>) =>
  Effect.gen(function*() {
    const logged: Array<Logged> = []
    const keep = Logger.layer([
      Logger.make((o) => void logged.push({ level: o.logLevel, defects: defectsOf(o.cause) }))
    ])
    const out = yield* f.pipe(Effect.scoped, Effect.provide(Layer.mergeAll(Testing.TestTextMetrics.layer(), keep)))
    return [out, logged] as const
  })

/** The most turns of the scheduler a board may take to settle after an input. */
export const TURNS = 50_000

/** `settle`, or a defect where the board has not settled within `TURNS` turns. */
const answering = (settle: Effect.Effect<void>) =>
  Effect.flatMap(
    Effect.raceFirst(
      Effect.as(settle, true),
      Effect.as(
        Effect.gen(function*() {
          for (let i = 0; i < TURNS; i++) yield* Effect.yieldNow
        }),
        false
      )
    ),
    (settled) => (settled ? Effect.void : Effect.die(new Error("the board stopped answering")))
  )

const middle = (b: Scene.Box): Scene.Point => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })

/**
 * The kanban board, 640 px wide, with `options`, and a hand on it. `press` presses the card docs at its middle and
 * lets go there; `carry` carries it into Done and lets go; `key` presses a key; `standing` is what the board shows: its
 * version, the card's column and the selection.
 */
export const handOn = (
  options: Board.Options<Model>,
  rewrite = (i: Board.Input): ReadonlyArray<Board.Input> => [i]
) =>
  Effect.gen(function*() {
    const { board, settle } = yield* Board.makeRecorded(Kanban)(kanban, { width: 640, ...options })
    let seq = 0
    const send = (input: Board.Input) =>
      Effect.andThen(Effect.forEach(rewrite(input), board.input, { concurrency: 1, discard: true }), answering(settle))
    const pointer = (tag: "Down" | "Move" | "Up", at: Scene.Point) =>
      Effect.gen(function*() {
        const s = yield* SubscriptionRef.get(board.state)
        const sample = Drag.sample(Board.toScreen(s, at), ++seq, yield* Clock.currentTimeMillis)
        yield* send({ _tag: tag, sample, pointer: 1 })
      })
    const { scene } = yield* SubscriptionRef.get(board.state)
    const from = middle(Scene.bounds(Scene.ofPart(scene, "cards/docs")))
    const to = { x: middle(Scene.bounds(Scene.ofPart(scene, "columns/done"))).x, y: from.y }
    const carry = Effect.gen(function*() {
      yield* pointer("Down", from)
      for (let i = 1; i <= 8; i++) {
        yield* pointer("Move", { x: from.x + ((to.x - from.x) * i) / 8, y: from.y + ((to.y - from.y) * i) / 8 })
      }
      yield* pointer("Up", to)
    })
    const standing = Effect.map(SubscriptionRef.get(board.state), (s) => ({
      version: s.version,
      column: Option.getOrUndefined(Array.findFirst(s.model.cards, (c) => c.id === "docs"))?.column,
      selection: s.selection
    }))
    return {
      carried: [from, to] as const,
      press: Effect.andThen(pointer("Down", from), pointer("Up", from)),
      carry,
      key: (key: "Escape" | "Home") => send({ _tag: "Key", key }),
      standing
    }
  })

/** A hand on the board, as `handOn` gives it. */
export type Hand = Effect.Success<ReturnType<typeof handOn>>

/** A check run on a mutant: it must fail. */
export const rejects = <A, E, R>(check: Effect.Effect<A, E, R>) =>
  Effect.map(Effect.exit(check), (exit) => expect(Exit.isFailure(exit)).toBe(true))
