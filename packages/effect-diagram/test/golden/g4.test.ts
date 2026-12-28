// @vitest-environment happy-dom
/**
 * Golden program 4 (spec 08 §2, FINISH.md's G4 row): a live board over a flowchart, its binding, a batch, its view in
 * Effect UI with three plugins, and its store an event log (`effect-diagram/Board/EventLog`), under happy-dom for
 * the view. The program is the spec's text; the test provides what it leaves to its host, an in-memory event log
 * (`EventLog.layerEventLog` over `EventJournal.layerMemory`) and the scope its board lives in, and mounts the view it
 * returns on Effect UI's test host.
 *
 * The input, worked by hand: web, api ("API") and db ("Postgres"), with e1 from web to api and e2 from api to db.
 * After the program's batch, api reads "Gateway v2" and nothing else moved; one undo gives back the input exactly.
 * Deleting db removes e2 with it, and one undo gives back both. With two boards made by the program, a batch on the
 * first leaves the second's model, version and history as they were. Its compact density draws the board tighter, in
 * area and in each side, than the same board in regular. Each assertion is also shown failing on a planted
 * variant of the program.
 *
 * Read against the real API, as M1 read G1 and G6, and listed in spec 08 §2: the program runs as written once its
 * `react` maps and filters with `effect/Array`, as the lint asks (spec 08's text now does). Its delete is the one thing
 * it leaves to the reader: a plain remove of db (`/nodes/2`), which the check alone refuses (e2 would name a node that
 * is gone, `dangling-ref`). The board mends such a refusal with its bindings (M5): `keepEdgesAttached` reacts to the
 * model the remove leaves, removing e2, and the two land as one patch, one undo step. `Patch.remove`, which removes the
 * edges that must name db in the same patch, lands the same model with no binding's help.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import * as BoardEventLog from "effect-diagram/Board/EventLog"
import * as BoardView from "effect-diagram/BoardView"
import * as DragTarget from "effect-diagram/DragTarget"
import * as Layers from "effect-diagram/Layers"
import * as Look from "effect-diagram/Look"
import * as Patch from "effect-diagram/Patch"
import * as Text from "effect-diagram/Text"
import * as Flowchart from "effect-diagram/types/flowchart"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as EventJournal from "effect/eventlog/EventJournal"
import * as EventLog from "effect/eventlog/EventLog"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import * as SubscriptionRef from "effect/SubscriptionRef"
import type { View } from "effect/ui"
import { Html } from "effect/ui/html"
import { TestAnimationFrames } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"

// ── The program, as spec 08 writes it ─────────────────────────────────────────

const keepEdgesAttached: Board.Binding<Flowchart.Flowchart> = {
  type: "edge-follows-node-delete",
  from: Flowchart.Flowchart.part("edges", "*"),
  to: Flowchart.Flowchart.part("nodes", "*"),
  react: (model, _changed) => {
    const validIds = new Set(Array.map(model.nodes, (n) => n.id))
    const dangling = Array.filter(model.edges, (e) => !validIds.has(e.from) || !validIds.has(e.to))
    if (dangling.length === 0) return Option.none()
    const next = { ...model, edges: Array.filter(model.edges, (e) => validIds.has(e.from) && validIds.has(e.to)) }
    return Option.some(Flowchart.Flowchart.differ.diff(model, next))
  }
}

export const makeInteractiveBoard = (initial: Flowchart.Flowchart) =>
  Effect.gen(function*() {
    const board = yield* Board.make(Flowchart.Flowchart, initial, {
      target: DragTarget.make(Flowchart.Flowchart),
      bindings: [keepEdgesAttached],
      camera: { zoomSteps: [0.25, 0.5, 1, 1.5, 2, 4], wheelBehavior: "zoom" }
    })

    // Typed update inside a squashed history transaction (`oneDragOneUndo` / batching, `S5`)
    yield* board.pipe(
      Board.batch(
        board.modify(Flowchart.Flowchart.at("nodes", "api"), (node) => ({ ...node, label: "Gateway v2" })),
        { history: "record" }
      )
    )

    // Tree-shakeable effect/ui view strictly over the public `board.viewAdapter`
    const view = BoardView.make(board, {
      plugins: [BoardView.plugins.minimap(), BoardView.plugins.snapGuides(), BoardView.plugins.zoomHud()]
    })

    return { board, view }
  }).pipe(
    Look.withOverride({ metrics: { density: "compact" } }),
    Effect.provide(Layer.mergeAll(Layers.browser, BoardEventLog.layer))
  )

// ── Its assertions ────────────────────────────────────────────────────────────

const input: Flowchart.Flowchart = {
  nodes: [{ id: "web", label: "Web" }, { id: "api", label: "API" }, { id: "db", label: "Postgres" }],
  edges: [{ id: "e1", from: "web", to: "api" }, { id: "e2", from: "api", to: "db" }]
}

/** The input with api's label "Gateway v2": what the program's batch leaves. */
const batched: Flowchart.Flowchart = {
  ...input,
  nodes: [{ id: "web", label: "Web" }, { id: "api", label: "Gateway v2" }, { id: "db", label: "Postgres" }]
}

/** `batched` with db gone, and e2, which named it. */
const withoutDb: Flowchart.Flowchart = {
  nodes: [{ id: "web", label: "Web" }, { id: "api", label: "Gateway v2" }],
  edges: [{ id: "e1", from: "web", to: "api" }]
}

/** The host the program leaves to the test: an in-memory event log, and Effect UI's test host for the view. */
const host = Layer.mergeAll(
  EventLog.layerEventLog.pipe(
    Layer.provide(EventJournal.layerMemory),
    Layer.provide(
      Layer.succeed(
        EventLog.Identity,
        EventLog.Identity.of({ publicKey: "g4", privateKey: Redacted.make(new Uint8Array(32)) })
      )
    )
  ),
  TestHost.layer(),
  TestAnimationFrames.layer,
  Text.layerBuiltin
)

const modelOf = (board: Board.Board<Flowchart.Flowchart>) =>
  Effect.map(SubscriptionRef.get(board.state), (s) => s.model)

/** A page with nothing in it but a view. */
const page = (view: (h: Html.H<never>) => View.Content<never>) =>
  Html.component({ name: "Page", model: Schema.Null, message: Schema.Never }).make({
    init: () => null,
    update: ($) => $.model,
    view
  })

/** A check that must fail: on a planted variant of the program, its assertions. */
const rejects = <A, E, R>(check: Effect.Effect<A, E, R>) =>
  Effect.map(Effect.exit(check), (exit) => expect(Exit.isFailure(exit)).toBe(true))

/** The batch's check: api reads "Gateway v2" and nothing else moved; one undo gives back `start` exactly. */
const batchThenUndo = (board: Board.Board<Flowchart.Flowchart>, start: Flowchart.Flowchart) =>
  Effect.gen(function*() {
    expect(yield* modelOf(board)).toEqual(batched)
    yield* board.undo
    expect(yield* modelOf(board)).toEqual(start)
  })

describe("Golden program 4", () => {
  it.effect("after the batch api reads Gateway v2, and one undo gives back the input exactly", () =>
    Effect.gen(function*() {
      const { board, view } = yield* makeInteractiveBoard(input)
      const root = yield* TestHost.mount(page(view), {})
      yield* TestHost.settle
      expect(root.text()).toContain("Gateway v2")
      yield* batchThenUndo(board, input)
      // Planted: a batch that also renames web, which one undo still takes back whole, but which moved more.
      const also = yield* makeInteractiveBoard(input)
      yield* also.board.modify(Flowchart.Flowchart.at("nodes", "web"), (node) => ({ ...node, label: "Edge" }))
      yield* rejects(batchThenUndo(also.board, input))
    }).pipe(Effect.scoped, Effect.provide(host)))

  it.effect("deleting db removes e2, and one undo gives back both", () =>
    Effect.gen(function*() {
      const { board } = yield* makeInteractiveBoard(input)
      // A plain remove of db: the binding removes e2, which would name a node that is gone, in the same commit.
      yield* board.edit([{ op: "remove", path: "/nodes/2" }])
      expect(yield* modelOf(board)).toEqual(withoutDb)
      expect((yield* SubscriptionRef.get(board.state)).version).toBe(2)
      yield* board.undo
      expect(yield* modelOf(board)).toEqual(batched)
      yield* board.edit(Patch.remove(Flowchart.Flowchart)(yield* modelOf(board), { collection: "nodes", id: "db" }))
      expect(yield* modelOf(board)).toEqual(withoutDb)
      yield* board.undo
      expect(yield* modelOf(board)).toEqual(batched)
      // With no binding, the plain remove is refused: e2 would name a node that is gone.
      const bare = yield* Board.make(Flowchart.Flowchart, batched)
      const refused = yield* Effect.exit(bare.edit([{ op: "remove", path: "/nodes/2" }]))
      expect(Exit.isFailure(refused)).toBe(true)
      expect(yield* modelOf(bare)).toEqual(batched)
      // Planted: db's delete as two steps (e2, then db), which one undo gives back only half of.
      yield* board.edit([{ op: "remove", path: "/edges/1" }])
      yield* board.edit([{ op: "remove", path: "/nodes/2" }])
      yield* board.undo
      yield* rejects(Effect.map(modelOf(board), (model) => expect(model).toEqual(batched)))
    }).pipe(Effect.scoped, Effect.provide(host)))

  it.effect("draws in the compact density it asks for, tighter than the same board in regular", () =>
    Effect.gen(function*() {
      const { board } = yield* makeInteractiveBoard(input)
      const compact = (yield* SubscriptionRef.get(board.state)).scene
      const regular = yield* Board.make(Flowchart.Flowchart, batched).pipe(
        Look.withOverride({ metrics: { density: "regular" } })
      )
      const loose = (yield* SubscriptionRef.get(regular.state)).scene
      const tighter = (a: typeof compact, b: typeof compact) =>
        Effect.sync(() => {
          expect(a.width * a.height).toBeLessThan(b.width * b.height)
          expect([a.width <= b.width, a.height <= b.height]).toEqual([true, true])
        })
      yield* tighter(compact, loose)
      // Planted: the program's board against itself, which is no tighter.
      yield* rejects(tighter(compact, compact))
    }).pipe(Effect.scoped, Effect.provide(host)))

  it.effect("a batch on one of two boards leaves the other's model, version and history as they were", () =>
    Effect.gen(function*() {
      const first = yield* makeInteractiveBoard(input)
      const second = yield* makeInteractiveBoard(input)
      const before = yield* SubscriptionRef.get(second.board.state)
      yield* first.board.pipe(
        Board.batch(
          first.board.modify(Flowchart.Flowchart.at("nodes", "db"), (node) => ({ ...node, label: "Aurora" })),
          { history: "record" }
        )
      )
      const after = yield* SubscriptionRef.get(second.board.state)
      expect([after.model, after.version, after.canUndo, after.canRedo]).toEqual([
        before.model,
        before.version,
        before.canUndo,
        before.canRedo
      ])
      expect(after.model).toEqual(batched)
      expect((yield* modelOf(first.board)).nodes[2]?.label).toBe("Aurora")
      // Planted: the batch run on the second board too, which the check must catch.
      yield* second.board.pipe(
        Board.batch(
          second.board.modify(Flowchart.Flowchart.at("nodes", "db"), (node) => ({ ...node, label: "Aurora" })),
          { history: "record" }
        )
      )
      const moved = yield* SubscriptionRef.get(second.board.state)
      yield* rejects(Effect.sync(() => expect(moved.version).toBe(before.version)))
    }).pipe(Effect.scoped, Effect.provide(host)))
})
