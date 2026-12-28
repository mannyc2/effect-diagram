/**
 * What a board tells a host's `Reactivity` (`internal/board/reactive.ts`): each part of it a write changed, once, by
 * the key a query on `{ board: ["model"] }` listens to, and nothing of a write that changes nothing or a change refused.
 * A listener is the test's own on each record, so a key that reaches another part's listener shows; the calls are
 * counted at the service, so a change of two parts told in two calls shows too. Without the service the board is the
 * same.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import * as Look from "effect-diagram/Look"
import type * as Problem from "effect-diagram/Problem"
import * as Testing from "effect-diagram/testing/text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Queue from "effect/Queue"
import * as Reactivity from "effect/reactivity/Reactivity"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { settled } from "../../../board/src/internal/board/actor.ts"
import { retheme } from "../../../board/src/internal/board/land.ts"
import { type Made, made, move, named, rename, retitle } from "./kit.ts"

const PARTS = ["model", "look", "camera", "history"] as const

const DARK = { light: { accent: "#aa0000" } } as const

/** A `Reactivity` that counts its calls, and the records' listeners that ran since last asked, in `PARTS`' order. */
const heard = Effect.gen(function*() {
  const inner = yield* Reactivity.make
  const ran: Array<string> = []
  const calls: Array<unknown> = []
  for (const part of PARTS) inner.registerUnsafe({ board: [part] }, () => ran.push(part))
  const service = Reactivity.Reactivity.of({
    ...inner,
    invalidate: (keys) => Effect.andThen(Effect.sync(() => calls.push(keys)), inner.invalidate(keys))
  })
  const taken = Effect.sync(() => ({
    calls: calls.splice(0).length,
    ran: Array.filter(PARTS, (p) => ran.includes(p)),
    each: ran.splice(0).length
  }))
  return { service, taken }
})

const NOTHING = { calls: 0, ran: [], each: 0 }
const told = (...parts: ReadonlyArray<typeof PARTS[number]>) => ({ calls: 1, ran: parts, each: parts.length })

/** A board told to `heard`, with what `step` made it tell once settled. */
const listening = (options: Parameters<typeof made>[0] = {}) =>
  Effect.gen(function*() {
    const { service, taken } = yield* heard
    const m = yield* made(options).pipe(Effect.provideService(Reactivity.Reactivity, service))
    const after = <A, E>(step: Effect.Effect<A, E>) =>
      Effect.andThen(Effect.andThen(Effect.exit(step), settled(m.live)), taken)
    return { m, after }
  })

describe("a board under a Reactivity", () => {
  it.effect("tells each part a change moved, in one call, and no other part's listener", () =>
    Effect.gen(function*() {
      const { after, m } = yield* listening()
      expect(yield* after(Effect.void)).toEqual(NOTHING)
      expect(yield* after(m.board.edit(retitle("a")))).toEqual(told("model", "history"))
      const accent = [{ op: "replace", path: "/light/accent", value: "#aa0000" }] as const
      expect(yield* after(m.board.restyle(accent))).toEqual(told("look", "history"))
      expect(yield* after(m.board.undo)).toEqual(told("look", "history"))
      expect(yield* after(m.board.undo)).toEqual(told("model", "history"))
      expect(yield* after(m.board.redo)).toEqual(told("model", "history"))
    }).pipe(Effect.scoped, Effect.provide(Testing.fixedText())))

  it.effect("tells a camera's move alone, and a host's new look with no history", () =>
    Effect.gen(function*() {
      const { after, m } = yield* listening()
      const camera = yield* SubscriptionRef.get(m.board.camera)
      const follow = (zoom: number) =>
        Effect.andThen(
          SubscriptionRef.set(m.board.camera, { ...camera, zoom }),
          Stream.runHead(Stream.filter(SubscriptionRef.changes(m.board.state), (s) => s.camera.zoom === zoom))
        )
      expect(yield* after(follow(2))).toEqual(told("camera"))
      const look = Look.merge((yield* SubscriptionRef.get(m.board.state)).look, DARK)
      expect(yield* after(retheme(m.live, look))).toEqual(told("look"))
    }).pipe(Effect.scoped, Effect.provide(Testing.fixedText())))

  it.effect("tells nothing of a write that changes nothing, nor of a change refused", () =>
    Effect.gen(function*() {
      const { after, m } = yield* listening({
        accept: (c) => Effect.succeed(Board.acceptWhen(c.patch[0]?.path !== rename("x")[0]?.path, "no renames"))
      })
      yield* m.board.edit(retitle("a"))
      expect(yield* after(m.board.select(["cards/docs"]))).toMatchObject({ ran: ["model", "history"] })
      const { camera, look } = yield* SubscriptionRef.get(m.board.state)
      const quiet: ReadonlyArray<readonly [string, Effect.Effect<unknown, Problem.DiagramError>]> = [
        ["the same model", m.board.update((model) => model)],
        ["the look written over with its equal, by the host's theme", retheme(m.live, { ...look })],
        ["the camera set to its equal", SubscriptionRef.set(m.board.camera, { ...camera })],
        ["a selection", m.board.select([])],
        ["a change the page refuses", m.board.edit(rename("Doing"))],
        ["a patch that does not apply", m.board.edit([{ op: "replace", path: "/cards/nobody/column", value: "done" }])],
        ["a base that moved", m.board.edit(move("done"), { base: 9 })],
        ["a redo of nothing", m.board.redo],
        ["a mark", m.board.mark("here")],
        ["a bail to where it stands", m.board.bailToMark("here")]
      ]
      for (const [name, step] of quiet) expect([name, yield* after(step)]).toEqual([name, NOTHING])
    }).pipe(Effect.scoped, Effect.provide(Testing.fixedText())))

  it.effect("tells the history alone of a squash, whose model, look and version stand", () =>
    Effect.gen(function*() {
      const { after, m } = yield* listening()
      yield* m.board.mark("start")
      yield* m.board.edit(retitle("a"))
      yield* m.board.edit(move("done"))
      yield* after(Effect.void)
      expect(yield* after(m.board.squashToMark("start"))).toEqual(told("history"))
      // A change in a batch that keeps no history moves the model alone.
      const ignored = m.board.batch(m.board.edit(retitle("b")), { history: "ignore" })
      expect(yield* after(ignored)).toEqual(told("model"))
    }).pipe(Effect.scoped, Effect.provide(Testing.fixedText())))

  it.effect("runs a query and a stream on the model again with the model landed, and not for the camera", () =>
    Effect.gen(function*() {
      const m = yield* made()
      const title = Effect.map(SubscriptionRef.get(m.board.state), (s) => named(s.model).title)
      const reads = yield* Reactivity.query(title, { board: ["model"] })
      const streamed = yield* Stream.toQueue(Reactivity.stream(title, ["board:model"]), { capacity: "unbounded" })
      const first = yield* Queue.take(reads)
      expect(yield* Queue.take(streamed)).toBe(first)
      const { camera } = yield* SubscriptionRef.get(m.board.state)
      yield* SubscriptionRef.set(m.board.camera, { ...camera, zoom: 3 })
      yield* Stream.runHead(Stream.filter(SubscriptionRef.changes(m.board.state), (s) => s.camera.zoom === 3))
      yield* m.board.edit(retitle("written"))
      // The next each reads is the new title: the camera's move ran neither.
      expect(yield* Queue.take(reads)).toBe("written")
      expect(yield* Queue.take(streamed)).toBe("written")
    }).pipe(Effect.scoped, Effect.provide(Layer.merge(Reactivity.layer, Testing.fixedText()))))

  it.effect("is the same board without one", () =>
    Effect.gen(function*() {
      const ends = (m: Made) =>
        Effect.gen(function*() {
          yield* m.board.edit(retitle("a"))
          yield* Effect.exit(m.board.edit(move("done"), { base: 9 }))
          yield* m.board.edit(move("done"))
          yield* m.board.undo
          yield* settled(m.live)
          const { canRedo, canUndo, model, scene, version } = yield* SubscriptionRef.get(m.board.state)
          return { state: { canRedo, canUndo, model, scene, version }, told: yield* m.told }
        })
      const plain = yield* made({ replica: "r" })
      expect(plain.live.reactive).toBe(undefined)
      const { m } = yield* listening({ replica: "r" })
      expect(yield* ends(m)).toEqual(yield* ends(plain))
    }).pipe(Effect.scoped, Effect.provide(Testing.fixedText())))
})
