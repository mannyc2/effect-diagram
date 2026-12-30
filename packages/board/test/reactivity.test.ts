/**
 * What a board tells a host's `Reactivity`: each part of it that a write changed, once, by the key a query on
 * `{ board: ["model"] }` listens to, and nothing of a write that changes nothing or a change refused. A listener is the
 * test's own on each part, so a key that reaches another part's listener shows; the calls are counted at the service, so
 * a change of two parts told in two calls shows too.
 */
import * as Board from "@effect-diagram/board/Board"
import type * as Problem from "@effect-diagram/doc/Problem"
import * as Look from "@effect-diagram/scene/Look"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Queue from "effect/Queue"
import * as Reactivity from "effect/reactivity/Reactivity"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { accent, kanban, move, named, RENAME, rename, retitle, run } from "./changes.ts"
import type { Kanban } from "./kanban.ts"

const PARTS = ["model", "look", "camera", "history"] as const

/** A `Reactivity` that counts its calls, and the parts whose listeners ran since last asked, in `PARTS`' order. */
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

/** A board under a live theme told to `heard`; `after` is what a step made it tell, once settled. */
const listening = (options: Board.Options<Kanban> = {}) =>
  Effect.gen(function*() {
    const { service, taken } = yield* heard
    const theme = Context.get(yield* Layer.build(Look.layerTheme(Look.standard)), Look.ThemeService)
    const s = yield* kanban(options).pipe(
      Effect.provideService(Reactivity.Reactivity, service),
      Effect.provideService(Look.ThemeService, theme)
    )
    const after = <A, E>(step: Effect.Effect<A, E>) =>
      Effect.andThen(Effect.andThen(Effect.exit(step), s.settle), taken)
    /** The change made, and waited for till the state shows it. */
    const shown = (change: Effect.Effect<unknown>, holds: (s: Board.State<Kanban>) => boolean) =>
      Effect.andThen(change, Stream.runHead(Stream.filter(SubscriptionRef.changes(s.board.state), holds)))
    const turn = (look: Look.Look) => shown(SubscriptionRef.set(theme.current, look), (st) => st.look === look)
    return { ...s, after, shown, turn }
  })

describe("a board under a Reactivity", () => {
  it.effect("tells each part a change moved, in one call, and no other part's listener", () =>
    run(Effect.gen(function*() {
      const { after, board } = yield* listening()
      expect(yield* after(Effect.void)).toEqual(NOTHING)
      expect(yield* after(board.edit(retitle("a")))).toEqual(told("model", "history"))
      expect(yield* after(board.restyle(accent("#aa0000")))).toEqual(told("look", "history"))
      expect(yield* after(board.undo)).toEqual(told("look", "history"))
      expect(yield* after(board.undo)).toEqual(told("model", "history"))
      expect(yield* after(board.redo)).toEqual(told("model", "history"))
    })))

  it.effect("tells a camera's move alone, and a host's new look with no history", () =>
    run(Effect.gen(function*() {
      const { after, board, shown, turn } = yield* listening()
      const camera = yield* SubscriptionRef.get(board.camera)
      const zoomed = shown(SubscriptionRef.set(board.camera, { ...camera, zoom: 2 }), (s) => s.camera.zoom === 2)
      expect(yield* after(zoomed)).toEqual(told("camera"))
      expect(yield* after(turn(Look.merge(Look.standard, { light: { accent: "#aa0000" } })))).toEqual(told("look"))
    })))

  it.effect("tells nothing of a write that changes nothing, nor of a change refused", () =>
    run(Effect.gen(function*() {
      const { after, board, turn } = yield* listening({
        accept: (c) => Effect.succeed(Board.acceptWhen(c.patch[0]?.path !== RENAME, "no renames"))
      })
      yield* board.edit(retitle("a"))
      expect(yield* after(board.select(["cards/docs"]))).toMatchObject({ ran: ["model", "history"] })
      const camera = yield* SubscriptionRef.get(board.camera)
      const quiet: ReadonlyArray<readonly [string, Effect.Effect<unknown, Problem.DiagramError>]> = [
        ["the same model", board.update((model) => model)],
        ["the look written over with its equal, by the host's theme", turn({ ...Look.standard })],
        ["the camera set to its equal", SubscriptionRef.set(board.camera, { ...camera })],
        ["a selection", board.select([])],
        ["a change the page refuses", board.edit(rename("Doing"))],
        ["a patch that does not apply", board.edit([{ op: "replace", path: "/cards/nobody/column", value: "done" }])],
        ["a base that is not reached", board.edit(move("done"), { base: 9 })],
        ["a redo of nothing", board.redo],
        ["a mark", board.mark("here")],
        ["a bail to where it stands", board.bailToMark("here")]
      ]
      for (const [name, step] of quiet) expect([name, yield* after(step)]).toEqual([name, NOTHING])
    })))

  it.effect("tells the history alone of a squash, and the model alone of a change that keeps no step", () =>
    run(Effect.gen(function*() {
      const { after, board } = yield* listening()
      yield* board.mark("start")
      yield* board.edit(retitle("a"))
      yield* board.edit(move("done"))
      yield* after(Effect.void)
      expect(yield* after(board.squashToMark("start"))).toEqual(told("history"))
      expect(yield* after(board.batch(board.edit(retitle("b")), { history: "ignore" }))).toEqual(told("model"))
    })))

  it.effect("runs a query and a stream on the model again with the model landed, and not for the camera", () =>
    run(
      Effect.gen(function*() {
        const { board, state } = yield* kanban()
        const title = Effect.map(state, (s) => named(s.model).title)
        const reads = yield* Reactivity.query(title, { board: ["model"] })
        const streamed = yield* Stream.toQueue(Reactivity.stream(title, ["board:model"]), { capacity: "unbounded" })
        expect([yield* Queue.take(reads), yield* Queue.take(streamed)]).toEqual(["Write the docs", "Write the docs"])
        const camera = yield* SubscriptionRef.get(board.camera)
        yield* SubscriptionRef.set(board.camera, { ...camera, zoom: 3 })
        yield* Stream.runHead(Stream.filter(SubscriptionRef.changes(board.state), (s) => s.camera.zoom === 3))
        yield* board.edit(retitle("written"))
        // The next each reads is the new title: the camera's move ran neither.
        expect([yield* Queue.take(reads), yield* Queue.take(streamed)]).toEqual(["written", "written"])
      }).pipe(Effect.provide(Reactivity.layer))
    ))

  it.effect("is the same board without one", () =>
    run(Effect.gen(function*() {
      const ends = (s: Effect.Success<ReturnType<typeof kanban>>) =>
        Effect.gen(function*() {
          yield* s.board.edit(retitle("a"))
          yield* Effect.exit(s.board.edit(move("done"), { base: 9 }))
          yield* s.board.edit(move("done"))
          yield* s.board.undo
          return { state: yield* s.state, told: yield* s.events }
        })
      const { service } = yield* heard
      const under = yield* kanban({ replica: "r" }).pipe(Effect.provideService(Reactivity.Reactivity, service))
      expect(yield* ends(under)).toEqual(yield* ends(yield* kanban({ replica: "r" })))
    })))
})
