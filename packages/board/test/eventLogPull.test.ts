/**
 * What a pull does to a board: other replicas' edits land as the sync's own change, one of the model and one of the look,
 * with nothing to undo; a drag in hand meets it as any change under it; a host's `Reactivity` hears of what it moved; and
 * the look is the page's own until the document says anything of it.
 */
import type * as Board from "@effect-diagram/board/Board"
import type * as Patch from "@effect-diagram/doc/Patch"
import * as Look from "@effect-diagram/scene/Look"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Reactivity from "effect/reactivity/Reactivity"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import type { Kanban } from "./kanban.ts"
import { at, boardOn, inMemory, nameIn, put, rename, restyled, stored, sync, until, wrote } from "./logs.ts"

const { $is: eventIs } = /*#__PURE__*/ Data.taggedEnum<Board.Event>()
const isEdited = /*#__PURE__*/ eventIs("Edited")
const isRestyled = /*#__PURE__*/ eventIs("Restyled")
const isDragging = /*#__PURE__*/ Data.taggedEnum<Board.Interaction>().$is("Dragging")

type On = Effect.Success<ReturnType<typeof boardOn>>
const accent = (color: string): Patch.Patch => [{ op: "replace", path: "/light/accent", value: color }]
const accentOf = (look: Look.Look) => look.light["accent"]

/** Waits till what the board shows `holds`, then till it is idle; says whether it came. */
const comes = (on: On, holds: (s: Board.State<Kanban>) => boolean) =>
  Effect.tap(until(Effect.map(on.state, holds)), () => on.settle)

describe("a pull", () => {
  it.effect("is one change of the model and one of the look, by the sync, with no step to undo", () =>
    Effect.gen(function*() {
      const a = yield* boardOn("a")
      yield* wrote(at("z", 0, 1), rename("c", "Sea"))
      yield* restyled(at("z", 0, 2), accent("#aa0000"))
      yield* wrote(at("z", 0, 3), put("c", "done"))
      yield* sync(a.board)
      const s = yield* a.state
      expect([s.version, s.canUndo, s.canRedo, nameIn(s.model, "c"), accentOf(s.look)]).toEqual([
        2,
        false,
        false,
        "Sea",
        "#aa0000"
      ])
      const told = Array.filter(yield* a.events, (e) => isEdited(e) || isRestyled(e))
      expect(Array.map(told, (e) => [e._tag, e.version, e.by, Array.map(e.patch, (op) => op.path)])).toEqual([
        ["Edited", 1, "agent:sync", ["/cards/c/name", "/cards/c/column"]],
        ["Restyled", 2, "agent:sync", ["/light"]]
      ])
      yield* a.board.undo
      expect((yield* a.state).version).toBe(2)
    }).pipe(Effect.scoped, Effect.provide(inMemory)))

  it.effect("of what the board shows already changes nothing", () =>
    Effect.gen(function*() {
      const a = yield* boardOn("a")
      yield* a.board.edit(rename("c", "Sea"))
      yield* stored(a, 1)
      yield* wrote(at("z", 9, 0), rename("c", "Sea"))
      const before = yield* a.state
      yield* sync(a.board)
      expect(yield* a.state).toBe(before)
    }).pipe(Effect.scoped, Effect.provide(inMemory)))

  it.effect("leaves the board's own undo to its own edit, moved past the others'", () =>
    Effect.gen(function*() {
      const a = yield* boardOn("a")
      yield* sync(a.board)
      yield* a.board.edit(rename("d", "Dee"))
      yield* wrote(at("z", 0, 5), rename("c", "Sea"))
      expect(yield* comes(a, (s) => nameIn(s.model, "c") === "Sea")).toBe(true)
      yield* a.board.undo
      yield* a.settle
      const s = yield* a.state
      expect([nameIn(s.model, "c"), nameIn(s.model, "d"), s.canUndo]).toEqual(["Sea", "Ship v1", false])
    }).pipe(Effect.scoped, Effect.provide(inMemory)))

  it.effect("moves the board's clock to the times it hears, but for one more than a minute ahead of the wall", () =>
    Effect.gen(function*() {
      const a = yield* boardOn("a")
      yield* sync(a.board)
      yield* wrote(at("z", 0, 60_001), rename("c", "far"))
      expect(yield* comes(a, (s) => nameIn(s.model, "c") === "far")).toBe(true)
      yield* a.board.edit(rename("d", "one"))
      expect((yield* a.state).hlc.wallMs).toBe(0)
      yield* wrote(at("z", 4, 30_000), rename("e", "near"))
      expect(yield* comes(a, (s) => nameIn(s.model, "e") === "near")).toBe(true)
      yield* a.board.edit(rename("d", "two"))
      const { wallMs, logical } = (yield* a.state).hlc
      expect([wallMs, logical > 4]).toEqual([30_000, true])
    }).pipe(Effect.scoped, Effect.provide(inMemory)))

  const drags: ReadonlyArray<readonly [string, Patch.Patch, (m: Kanban) => boolean, boolean]> = [
    ["leaves a drag in hand where it changes another card", rename("c", "Sea"), (m) => nameIn(m, "c") === "Sea", true],
    ["ends a drag in hand where it changes the card held", rename("b", "Bee"), (m) => nameIn(m, "b") === "Bee", false]
  ]
  for (const [says, patch, came, stays] of drags) {
    it.effect(says, () =>
      Effect.gen(function*() {
        const a = yield* boardOn("a")
        yield* sync(a.board)
        const from = yield* a.at("cards/b")
        // Doing is the next column: 204 px on.
        const to = { x: from.x + 204, y: from.y }
        yield* a.carry(from, to)
        yield* wrote(at("z", 0, 5), patch)
        expect(yield* comes(a, (s) => came(s.model))).toBe(true)
        expect(isDragging((yield* a.state).interaction)).toBe(stays)
        yield* a.up(to)
        const { model } = yield* a.state
        const b = Array.filter(model.cards, (c) => c.id === "b")
        expect([Array.map(b, (c) => c.column), came(model)]).toEqual([[stays ? "doing" : "todo"], true])
      }).pipe(Effect.scoped, Effect.provide(inMemory)))
  }
})

describe("a host's Reactivity, as a board pulls", () => {
  const PARTS = ["model", "look", "camera", "history"] as const

  it.effect("runs what reads the part that moved, and nothing of the history or the camera", () =>
    Effect.gen(function*() {
      const service = yield* Reactivity.make
      const ran: Array<string> = []
      for (const part of PARTS) service.registerUnsafe({ board: [part] }, () => ran.push(part))
      const a = yield* boardOn("a").pipe(Effect.provideService(Reactivity.Reactivity, service))
      yield* sync(a.board)
      expect(ran).toEqual([])
      yield* wrote(at("z", 0, 5), rename("c", "Sea"))
      yield* comes(a, (s) => nameIn(s.model, "c") === "Sea")
      expect(ran.splice(0)).toEqual(["model"])
      yield* restyled(at("z", 0, 6), accent("#aa0000"))
      yield* comes(a, (s) => accentOf(s.look) === "#aa0000")
      expect(ran.splice(0)).toEqual(["look"])
      // Its own edit is a step to undo, and the undo is one to do again.
      yield* a.board.edit(rename("d", "Dee"))
      expect(ran.splice(0).sort()).toEqual(["history", "model"])
      const camera = yield* SubscriptionRef.get(a.board.camera)
      yield* SubscriptionRef.set(a.board.camera, { ...camera, zoom: 2 })
      yield* comes(a, (s) => s.camera.zoom === 2)
      expect(ran.splice(0)).toEqual(["camera"])
      // A mark names the steps and is none.
      yield* a.board.mark("m")
      yield* a.settle
      expect(ran).toEqual([])
    }).pipe(Effect.scoped, Effect.provide(inMemory)))
})

describe("the look of a board in step", () => {
  it.effect("is the host's live theme's till an event says anything of it, then the document's", () =>
    Effect.gen(function*() {
      const theme = Context.get(yield* Layer.build(Look.layerTheme(Look.standard)), Look.ThemeService)
      const a = yield* boardOn("a").pipe(Effect.provideService(Look.ThemeService, theme))
      yield* sync(a.board)
      yield* SubscriptionRef.set(theme.current, Look.print)
      yield* Stream.runHead(Stream.filter(SubscriptionRef.changes(a.board.state), (s) => s.look === Look.print))
      yield* wrote(at("z", 0, 5), rename("c", "Sea"))
      expect(yield* comes(a, (s) => nameIn(s.model, "c") === "Sea")).toBe(true)
      expect((yield* a.state).look).toBe(Look.print)
      yield* restyled(at("z", 0, 6), accent("#aa0000"))
      expect(yield* comes(a, (s) => accentOf(s.look) === "#aa0000")).toBe(true)
      // The document's look is the one the board was made in, and what its events make of it.
      const { look } = yield* a.state
      expect(look).toEqual({ ...Look.standard, light: { ...Look.standard.light, accent: "#aa0000" } })
    }).pipe(Effect.scoped, Effect.provide(inMemory)))
})
