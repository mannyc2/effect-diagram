/**
 * The room a board draws for, and the look its host gives it: drawings that are no edit. A new width re-forms the drawing,
 * each part at least as big as the page measured it; a board with no width keeps every form; a live theme's look is the
 * board's. None is a version, a step to undo, or a question to the page.
 */
import type * as Board from "@effect-diagram/board/Board"
import * as Diagram from "@effect-diagram/core/Diagram"
import type * as Layout from "@effect-diagram/layout/Layout"
import * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Text from "@effect-diagram/text/Text"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { accent, kanban, named, rename, retitle, run } from "./changes.ts"
import { isText } from "./fixtures.ts"
import { handOn, middle } from "./hand.ts"
import { Kanban } from "./kanban.ts"

const isSize = /*#__PURE__*/ Data.taggedEnum<Layout.Rule>().$is("Size")

const model = Kanban.guide.example
const boxOf = (scene: Scene.Scene, part: string) => Scene.bounds(Scene.ofPart(scene, part))
const tags = (events: ReadonlyArray<Board.Event>) => Array.map(events, (e) => e._tag)
/** The guide's kanban drawn afresh at a width. */
const fresh = (width: number, m: Kanban = model, look: Look.Look = Look.standard) =>
  Effect.map(Diagram.drawTotal(Kanban, m, { width, look }), (d) => d.scene)

describe("a new width", () => {
  it.effect("draws the form for it, as a board made at that width does, and is told as drawn alone", () =>
    run(Effect.gen(function*() {
      const s = yield* kanban()
      yield* s.board.edit(retitle("a"))
      const { hlc, model: now } = yield* s.state
      // Two columns of 200 px don't stand side by side in 300: the narrow form stacks them.
      yield* s.board.resize(300)
      const after = yield* s.state
      expect(after.scene).toEqual(yield* fresh(300, now))
      expect(boxOf(after.scene, "columns/done").y).toBeGreaterThan(boxOf(after.scene, "columns/todo").y)
      expect([after.width, after.version, after.hlc, after.canUndo]).toEqual([300, 1, hlc, true])
      expect((yield* s.events).slice(2)).toEqual([{ _tag: "Drawn", version: 1, provisional: false }])
      yield* s.board.resize(640)
      expect((yield* s.state).scene).toEqual(yield* fresh(640, now))
      // Undone, what goes is the edit.
      yield* s.board.undo
      expect([(yield* s.state).model, (yield* s.state).width]).toEqual([model, 640])
    })))

  it.effect("draws the same whatever widths and sizes came before it", () =>
    run(Effect.gen(function*() {
      const s = yield* kanban()
      const big: Readonly<Record<string, Board.Size>> = { "columns/todo": { width: 260, height: 300 } }
      const rooms: ReadonlyArray<readonly [number, Readonly<Record<string, Board.Size>>]> = [
        [300, big],
        [900, {}],
        [300, {}],
        [640, big],
        [900, {}],
        [640, {}]
      ]
      for (const [width, sizes] of rooms) {
        yield* s.board.resize(width, sizes)
        const made = yield* kanban({ width })
        if (sizes === big) yield* made.board.resize(width, sizes)
        expect((yield* s.state).scene, `${width}`).toEqual((yield* made.state).scene)
      }
    })))

  it.effect("ends the drag in hand, and its release lands nothing", () =>
    run(Effect.gen(function*() {
      const s = yield* kanban()
      const from = yield* s.at("cards/docs")
      const to = { x: from.x + 204, y: from.y }
      yield* s.carry(from, to)
      expect((yield* s.state).interaction._tag).toBe("Dragging")
      yield* s.board.resize(700)
      expect((yield* s.state).interaction._tag).toBe("Idle")
      yield* s.up(to)
      expect([(yield* s.state).version, tags(yield* s.events)]).toEqual([0, ["Drawn"]])
    })))

  it.effect("plays from the scene on screen; the first a page measures shows at once", () =>
    run(Effect.gen(function*() {
      const s = yield* kanban({ animate: true, width: undefined })
      yield* s.board.resize(300)
      const first = (yield* s.state).scene
      yield* s.settle
      expect(yield* s.frames).toEqual([first])
      yield* s.board.resize(640)
      yield* s.settle
      expect((yield* s.frames).length).toBe(2)
      expect((yield* s.frames)[1]).not.toEqual((yield* s.state).scene)
      yield* s.after(500)
      expect((yield* s.frames).at(-1)).toEqual((yield* s.state).scene)
    })))
})

const Boxes = Schema.Struct({ scale: Schema.Finite })
/** Two boxes, a 100 by 40 and b 60 by 30 under it, each as big as a `Size` rule asks; the drawing so wide that a page
 * of 640 px shows it at `scale`. */
const BoxesType = Boxes.pipe(Diagram.make({
  name: "boxes",
  drawing: ({ scale }: typeof Boxes.Type, { settings }) => {
    const side = (part: string, own: Scene.Size): Scene.Size => {
      const asked = Array.filter(settings.rules ?? [], isSize)
      const rule = Array.findFirst(asked, (r) => Predicate.isIterable(r.targets) && Array.contains(r.targets, part))
      return Option.match(rule, {
        onNone: () => own,
        onSome: ({ height = own.height, width = own.width }) => ({ width, height })
      })
    }
    const mark = (part: string, y: number, own: Scene.Size): Scene.Mark => (
      { _tag: "Rect", id: part, part, role: "node", x: 0, y, ...side(part, own) }
    )
    return Effect.succeed({
      ...Scene.empty(640 / scale, 400),
      marks: [mark("boxes/a", 0, { width: 100, height: 40 }), mark("boxes/b", 200, { width: 60, height: 30 })]
    })
  },
  guide: { use: "Two boxes.", avoid: "Anything else.", example: { scale: 1 } }
}))

describe("the sizes a page measured", () => {
  type Sides = readonly [number, number]
  const A: Sides = [100, 40]
  const B: Sides = [60, 30]
  const cases: ReadonlyArray<readonly [string, number, Readonly<Record<string, Board.Size>>, Sides, Sides]> = [
    ["bigger both ways is as big as that", 1, { "boxes/a": { width: 130, height: 55 } }, [130, 55], B],
    ["wider alone keeps its height", 1, { "boxes/a": { width: 130, height: 10 } }, [130, 40], B],
    ["taller alone keeps its width", 1, { "boxes/a": { height: 55 } }, [100, 55], B],
    ["both parts at once", 1, { "boxes/b": { width: 61 }, "boxes/a": { height: 41 } }, [100, 41], [61, 30]],
    [
      "just as big, or not a number, changes nothing",
      1,
      {
        "boxes/a": { width: 100, height: 40 },
        "boxes/b": { width: Number.NaN, height: Number.POSITIVE_INFINITY }
      },
      A,
      B
    ],
    ["of a part it does not draw changes nothing", 1, { "boxes/z": { width: 500, height: 500 } }, A, B],
    // At half its size a drawing's 100 is 50 px of the page's: 60 px measured are 120 of the drawing's.
    [
      "on a drawing shown at half its size is twice as much of it",
      0.5,
      {
        "boxes/a": { width: 60, height: 15 },
        "boxes/b": { width: 29, height: 40 }
      },
      [120, 40],
      [60, 80]
    ]
  ]
  for (const [says, scale, sizes, a, b] of cases) {
    it.effect(`a part measured ${says}`, () =>
      run(Effect.gen(function*() {
        const s = yield* handOn(BoxesType, { scale })
        yield* s.board.resize(640, sizes)
        const { scene } = yield* s.state
        expect(scene.fit.scale).toBe(scale)
        const sides = (part: string) => [boxOf(scene, part).width, boxOf(scene, part).height]
        expect([sides("boxes/a"), sides("boxes/b")]).toEqual([a, b])
      })))
  }

  it.effect("hold for the widths after it, until the page measures again", () =>
    run(Effect.gen(function*() {
      const s = yield* handOn(BoxesType, { scale: 1 })
      const width = Effect.map(s.state, ({ scene }) => boxOf(scene, "boxes/a").width)
      yield* s.board.resize(640, {})
      expect(yield* width).toBe(100)
      yield* s.board.resize(640, { "boxes/a": { width: 130 } })
      expect(yield* width).toBe(130)
      yield* s.board.resize(700, {})
      expect(yield* width).toBe(100)
    })))
})

describe("a board with no width", () => {
  /** The forms it keeps: the width each starts at, and its scene. */
  const formsOf = (board: Board.Board<Kanban>) => Array.map(board.viewAdapter.forms(), (f) => [f.from, f.scene])
  const drawn = (m: Kanban, look: Look.Look = Look.standard) =>
    Effect.map(
      Diagram.responsive(Kanban, m, { look, min: 320, max: 1440 }),
      (forms) => Array.map(forms, (f) => [f.from, f.scene])
    )

  it.effect("keeps every form of its model from 320 to 1440 px, in its look, till it is given one", () =>
    run(Effect.gen(function*() {
      const { board, state } = yield* kanban({ width: undefined })
      const first = formsOf(board)
      expect(first).toEqual(yield* drawn(model))
      expect([first.length, first[0]?.[0]]).toEqual([2, 320])
      yield* board.edit(rename("A column of a much longer name"))
      const renamed = (yield* state).model
      expect(formsOf(board)).toEqual(yield* drawn(renamed))
      yield* board.restyle(accent("#aa0000"))
      expect(formsOf(board)).toEqual(yield* drawn(renamed, (yield* state).look))
      yield* board.resize(400)
      expect(formsOf(board)).toEqual([])
      yield* board.edit(rename("Todo"))
      expect(formsOf(board)).toEqual([])
    })))

  it.effect("has the forms of the model it shows whenever it shows one", () =>
    run(Effect.gen(function*() {
      const { board, state } = yield* kanban({ width: undefined })
      const words = () =>
        Array.map(board.viewAdapter.forms(), ({ scene }) =>
          Array.flatMap(Scene.ofPart(scene, "columns/todo"), (m) => (isText(m) ? m.lines : [])))
      const seen = yield* Effect.forkChild(
        SubscriptionRef.changes(board.state).pipe(
          Stream.map((s) => [named(s.model).todo, words()]),
          Stream.take(3),
          Stream.runCollect
        ),
        { startImmediately: true }
      )
      for (const name of ["Doing", "Later"]) {
        yield* Effect.yieldNow
        yield* board.edit(rename(name))
      }
      expect(yield* Fiber.join(seen)).toEqual(
        Array.map(["Todo", "Doing", "Later"], (name) => [name, [[name], [name]]])
      )
      expect((yield* state).version).toBe(2)
    })))

  it.effect("reads them at once though its text is measured only after a wait", () =>
    run(Effect.gen(function*() {
      const inner = yield* Text.TextMetrics
      const waiting = Text.TextMetrics.of({
        // A promise, which no synchronous run of the draw could wait for.
        prepare: (fonts) => Effect.andThen(Effect.promise(() => Promise.resolve()), inner.prepare(fonts))
      })
      const { board, state } = yield* kanban({ width: undefined }).pipe(
        Effect.provideService(Text.TextMetrics, waiting)
      )
      yield* board.edit(rename("Doing"))
      expect(formsOf(board)).toEqual(yield* drawn((yield* state).model))
    })))

  it.effect("keeps none where it is made with one", () =>
    run(Effect.gen(function*() {
      const { board } = yield* kanban({ width: 640 })
      expect(formsOf(board)).toEqual([])
    })))
})

describe("a host's live theme", () => {
  /** A board under a theme that starts in `print`, and `turn`, which waits till the board has the look it sets. */
  const themed = (options?: Board.Options<Kanban>) =>
    Effect.gen(function*() {
      const theme = Context.get(yield* Layer.build(Look.layerTheme(Look.print)), Look.ThemeService)
      const s = yield* kanban(options).pipe(Effect.provideService(Look.ThemeService, theme))
      const turn = (look: Look.Look) =>
        Effect.gen(function*() {
          yield* SubscriptionRef.set(theme.current, look)
          yield* Stream.runHead(Stream.filter(SubscriptionRef.changes(s.board.state), (st) => st.look === look))
          yield* s.settle
        })
      return { ...s, theme, turn }
    })
  const glow = Look.merge(Look.print, { defs: { effects: { glow: { _tag: "Glow", blur: 2, color: "danger" } } } })

  it.effect("is its look from the start and as it changes: no version, no step, no question to the page", () =>
    run(Effect.gen(function*() {
      const asked: Array<unknown> = []
      const s = yield* themed({
        accept: (change) => Effect.as(Effect.sync(() => asked.push(change)), { _tag: "Accept" as const })
      })
      expect((yield* s.state).look).toBe(Look.print)
      yield* s.turn(Look.contrast)
      const after = yield* s.state
      expect(after.scene).toEqual(yield* fresh(640, model, Look.contrast))
      expect([after.version, after.canUndo, asked]).toEqual([0, false, []])
      expect(yield* s.events).toEqual([{ _tag: "Drawn", version: 0, provisional: false }])
    })))

  it.effect("that says the same as before tells nothing", () =>
    run(Effect.gen(function*() {
      const s = yield* themed()
      const { scene } = yield* s.state
      yield* s.turn({ ...Look.print })
      expect([(yield* s.state).scene === scene, yield* s.events, yield* s.frames]).toEqual([true, [], []])
    })))

  it.effect("is not that of a board given its own", () =>
    run(Effect.gen(function*() {
      const s = yield* themed({ look: Look.standard })
      yield* SubscriptionRef.set(s.theme.current, Look.contrast)
      yield* Effect.repeat(Effect.yieldNow, { times: 200 })
      expect([(yield* s.state).look === Look.standard, yield* s.events]).toEqual([true, []])
    })))

  it.effect("plays from the scene on screen", () =>
    run(Effect.gen(function*() {
      const s = yield* themed({ animate: true })
      yield* s.turn(Look.contrast)
      yield* s.after(500)
      expect([(yield* s.frames).length > 2, (yield* s.frames).at(-1)]).toEqual([true, (yield* s.state).scene])
    })))

  it.effect("that only paints leaves a drag in hand and its card at the hand; one that is drawn again ends it", () =>
    run(Effect.gen(function*() {
      const s = yield* themed({ animate: true })
      expect([Look.affects(Look.print, glow), Look.affects(glow, Look.standard)]).toEqual(["paint", "redraw"])
      const from = yield* s.at("cards/docs")
      const hand = { x: from.x + 40, y: from.y + 9 }
      yield* s.carry(from, hand)
      yield* s.after(500)
      const seen = (yield* s.frames).length
      yield* s.turn(glow)
      yield* s.after(500)
      expect((yield* s.state).interaction._tag).toBe("Dragging")
      for (const f of [s.board.viewAdapter.onScreen(), ...Array.drop(yield* s.frames, seen)]) {
        expect(middle(boxOf(f, "cards/docs"))).toEqual(hand)
      }
      yield* s.turn(Look.standard)
      expect((yield* s.state).interaction._tag).toBe("Idle")
      yield* s.after(500)
      expect(s.board.viewAdapter.onScreen()).toEqual((yield* s.state).scene)
    })))
})

describe("a part that goes with a drawing", () => {
  it.effect("is hovered no more, and the page hears of it before the drawing", () =>
    run(Effect.gen(function*() {
      // A drawing for 640 px has the two boxes, one for less has the first alone.
      const Narrows = Boxes.pipe(Diagram.make({
        name: "narrows",
        drawing: ({ scale }: typeof Boxes.Type, { width }) =>
          Effect.succeed({
            ...Scene.empty(400 * scale, 400),
            marks: Array.map(
              (width ?? 0) < 640 ? ["boxes/a"] : ["boxes/a", "boxes/b"],
              (part, i): Scene.Mark => ({
                _tag: "Rect",
                id: part,
                part,
                role: "node",
                x: 0,
                y: 100 * i,
                width: 60,
                height: 40
              })
            )
          }),
        guide: { use: "Boxes.", avoid: "Anything else.", example: { scale: 1 } }
      }))
      const s = yield* handOn(Narrows, { scale: 1 })
      yield* s.move({ x: 30, y: 120 })
      expect((yield* s.state).interaction).toEqual({ _tag: "Hover", part: "boxes/b" })
      yield* s.board.resize(300)
      expect((yield* s.state).interaction).toEqual({ _tag: "Idle" })
      expect((yield* s.events).slice(1)).toEqual([
        { _tag: "Hovered", part: Option.none() },
        { _tag: "Drawn", version: 0, provisional: false }
      ])
    })))
})
