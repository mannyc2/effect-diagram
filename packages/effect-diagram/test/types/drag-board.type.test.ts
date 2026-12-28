/**
 * Drag, Stage and Board used wrongly, against the frozen contracts C2 and C4 (specs/FINISH.md, M1): the bad-usage
 * matrix of specs/curation/04 §4 (B1–B7), spec 08's T5 and T6, and T2 at `Drag.Feel` and `Drag.PointerSample`; and the
 * shapes M2 builds to (the diagram's drag action, `DragTarget.make`, `Session.rebase`, `Board.make`'s target,
 * `BoardView.make`). Each `@ts-expect-error` names its codes (the `pinned` stage holds them).
 *
 * Every check is a function that compiles and is never called. Written in M1 against the contracts' declarations
 * (`test/contracts/`), it holds the real modules since M2: only its import lines were switched from `../contracts/*.ts`
 * to `effect-diagram/Drag`, `Board`, `Stage`, `BoardView` and `Diagram` (which gained the drag bridge), and every
 * check passes as it was written.
 */
import { describe, expect, expectTypeOf, it } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import * as BoardView from "effect-diagram/BoardView"
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as DragTarget from "effect-diagram/DragTarget"
import type * as Patch from "effect-diagram/Patch"
import type * as Problem from "effect-diagram/Problem"
import type * as Scene from "effect-diagram/Scene"
import type * as Solver from "effect-diagram/Solver"
import * as Stage from "effect-diagram/Stage"
import type * as Text from "effect-diagram/Text"
import { Flowchart } from "effect-diagram/types/flowchart"
import type * as Flow from "effect-diagram/types/flowchart"
import * as Units from "effect-diagram/Units"
import * as Array from "effect/Array"
import type * as Effect from "effect/Effect"
import type * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import type * as Scope from "effect/Scope"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"

/** A check compiles; it never runs (written while the contracts had no values). */
const holds = (...checks: ReadonlyArray<(...args: never) => unknown>) =>
  expect(Array.every(checks, (c) => typeof c === "function")).toBe(true)

interface Slider {
  readonly value: number
}
interface Toggle {
  readonly on: boolean
}
interface Labelled extends Slider {
  readonly label: string
}

/** What `BoardView.make` answers: content once the parent's `h` is given. */
type ViewOf = <Msg>(h: Html.H<Msg>) => View.Content<Msg>

declare const scene: Scene.Scene
declare const at: Scene.Point
declare const slider: Slider
declare const model: Flow.Flowchart
declare const sample: Drag.PointerSample
declare const sliderSpec: Drag.Spec<Slider>
declare const toggleSpec: Drag.Spec<Toggle>
declare const labelledSpec: Drag.Spec<Labelled>
declare const session: Drag.Session<Flow.Flowchart, Diagram.Choice>
declare const preview: Drag.Preview<Diagram.Choice>
declare const board: Board.Board<Flow.Flowchart>
declare const measured: Drag.Target<Slider, Slider, Text.TextMetrics, Solver.LayoutError>
declare const edit: Effect.Effect<number, Problem.DiagramError, Text.TextMetrics>
declare const scoped: Effect.Effect<number, never, Scope.Scope>
declare const sliderPlugin: BoardView.BoardPlugin<Board.ViewAdapter<Slider>>
declare const drawnPlugin: BoardView.BoardPlugin<Stage.ViewAdapter<Slider>>
declare const sliderBoard: Board.Board<Slider>
declare const sliderStage: Stage.Stage<Slider>

const widget = () =>
  Drag.target({
    render: (_: Slider) => scene,
    specAt: (s: Slider) => Drag.closest([Drag.state(s), Drag.state({ value: s.value + 1 })])
  })

describe("specs are typed by their state (B1, T5)", () => {
  it("B1: specs over unrelated states do not mix", () => {
    const mixed = () =>
      // @ts-expect-error TS2322 B1, T5: a Toggle's spec among a Slider's: S is invariant
      Drag.closest([sliderSpec, toggleSpec])
    const same = () => expectTypeOf(Drag.closest([sliderSpec, Drag.state(slider)])).toEqualTypeOf<Drag.Spec<Slider>>()
    holds(mixed, same)
  })

  it("T5: nor do specs over a state and a wider one: invariant, not just unrelated", () => {
    const wider = () =>
      // @ts-expect-error TS2322 T5: a Labelled's spec is no Slider's, though every Labelled is a Slider
      Drag.closest([sliderSpec, labelledSpec])
    holds(wider)
  })
})

describe("whenFar has two thresholds (B2)", () => {
  it("B2: one gap chatters on its boundary; gapIn and gapOut do not", () => {
    const single = () =>
      // @ts-expect-error TS2353 B2: the v1 single threshold
      Drag.whenFar(sliderSpec, Drag.state(slider), { gap: 48 })
    const hysteresis = () =>
      expectTypeOf(Drag.whenFar(sliderSpec, Drag.state(slider), { gapIn: 40, gapOut: 48 })).toEqualTypeOf(
        sliderSpec.pipe(Drag.whenFar(Drag.state(slider), { gapIn: 40, gapOut: 48 }))
      )
    holds(single, hysteresis)
  })
})

describe("a pointer sample is stamped (B3, T2)", () => {
  it("B3: a bare point is no sample", () => {
    const bare = () =>
      // @ts-expect-error TS2353 B3: a bare point, with no monotonic t or seq
      session.move({ x: 10, y: 20 })
    const stamped = () => expectTypeOf(session.move({ at, t: 16, seq: 2 })).toEqualTypeOf<Effect.Effect<void>>()
    holds(bare, stamped)
  })

  it("T2: a sample with no time, or no sequence number, does not compile", () => {
    // @ts-expect-error TS2741 T2: no `t`, so a velocity would divide by a zero dt
    const untimed: Drag.PointerSample = { at: { x: 0, y: 0 }, seq: 1 }
    // @ts-expect-error TS2741 T2: no `seq`, so a preview could not name the sample it answers
    const unsequenced: Drag.PointerSample = { at: { x: 0, y: 0 }, t: 0 }
    expect([untimed.seq, unsequenced.t]).toEqual([1, 0])
  })

  it("T2: the feel is in screen px and ms, not world px or frames", () => {
    const world = () =>
      // @ts-expect-error TS2322 T2: a world length is not a screen length
      Drag.layerFeel({ stickinessPx: Units.WorldPx.set(8) })
    const plain = () =>
      // @ts-expect-error TS2322 T2: nor is a bare number
      Drag.layerFeel({ jitterPx: 2 })
    const frames = () =>
      // @ts-expect-error TS2322 T2: frames are not milliseconds
      Drag.layerFeel({ admitMs: Units.Tick.set(3) })
    const screen = () =>
      expectTypeOf(Drag.layerFeel({ stickinessPx: Units.ScreenPx.set(12), admitMs: Units.Ms.set(90) }))
        .toEqualTypeOf<Layer.Layer<never>>()
    holds(world, plain, frames, screen)
  })
})

describe("a widget's drag needs a scope and its own services, no more (B4)", () => {
  it("B4: Drag.start on a target over plain state asks for a scope alone", () => {
    const options = (): Drag.StartOptions<Slider> => ({ state: slider, scene, part: "knob", pointer: sample })
    const started = () =>
      expectTypeOf(Drag.start(widget(), options())).toEqualTypeOf<
        Effect.Effect<Drag.Session<Slider, Slider>, never, Scope.Scope>
      >()
    const lastly = () => expectTypeOf(Drag.start(options())(widget())).toEqualTypeOf(Drag.start(widget(), options()))
    const measuring = () =>
      expectTypeOf(Drag.start(measured, options())).toEqualTypeOf<
        Effect.Effect<Drag.Session<Slider, Slider>, never, Scope.Scope | Text.TextMetrics>
      >()
    holds(started, lastly, measuring)
  })

  it("Drag.target infers S: given explicitly, it fixes R and E to never", () => {
    // @effect-diagnostics missingEffectContext:off missingEffectError:off
    const explicit = () =>
      Drag.target<Slider>({
        // @ts-expect-error TS2322 a render that measures text needs R inferred, so G3 lets the program infer S
        render: (s) => measured.render(s, scene),
        specAt: (s) => Drag.state(s)
      })
    // @effect-diagnostics missingEffectContext:error missingEffectError:error
    const inferred = () =>
      expectTypeOf(
        Drag.target({ render: (s: Slider) => measured.render(s, scene), specAt: (s: Slider) => Drag.state(s) })
      ).toEqualTypeOf<Drag.Target<Slider, Slider, Text.TextMetrics, Solver.LayoutError>>()
    holds(explicit, inferred)
  })
})

describe("history batches take the board as an argument (B5, T6)", () => {
  it("B5: Board.batch adds no Board to R, the board first or last", () => {
    const first = () =>
      expectTypeOf(Board.batch(board, edit, { history: "record" })).toEqualTypeOf<
        Effect.Effect<number, Problem.DiagramError, Text.TextMetrics>
      >()
    const last = () =>
      expectTypeOf(board.pipe(Board.batch(edit, { history: "squash", mark: "drag" }))).toEqualTypeOf(
        Board.batch(board, edit, { history: "squash", mark: "drag" })
      )
    const marks = () =>
      expectTypeOf(board.pipe(Board.squashToMark("drag"))).toEqualTypeOf(Board.bailToMark(board, "drag"))
    holds(first, last, marks)
  })

  it("T6: a scoped effect's Scope stays in the batch's R, never erased", () => {
    const kept = () =>
      expectTypeOf(Board.batch(board, scoped, { history: "ignore" })).toEqualTypeOf<
        Effect.Effect<number, never, Scope.Scope>
      >()
    // @effect-diagnostics missingEffectContext:off
    const leaked = (): Effect.Effect<number> =>
      // @ts-expect-error TS2375 T6: the batch does not provide the scope its effect needs
      Board.batch(board, scoped, { history: "ignore" })
    // @effect-diagnostics missingEffectContext:error
    holds(kept, leaked)
  })

  it("T6: a stage asks for exactly what its target's renders need", () => {
    const exact = () =>
      expectTypeOf(Stage.make({ state: slider, target: measured })).toEqualTypeOf<
        Effect.Effect<Stage.Stage<Slider, Slider>, Solver.LayoutError, Scope.Scope | Text.TextMetrics>
      >()
    // @effect-diagnostics missingEffectContext:off
    const erased = (): Effect.Effect<Stage.Stage<Slider>, Solver.LayoutError, Scope.Scope> =>
      // @ts-expect-error TS2375 T6: the target's TextMetrics is the stage's to ask for
      Stage.make({ state: slider, target: measured })
    // @effect-diagnostics missingEffectContext:error
    holds(exact, erased)
  })
})

describe("what may be absent is an Option (B6)", () => {
  it("B6: a preview's choice and the keyboard's next point are Options", () => {
    const choice = () =>
      // @ts-expect-error TS2339 B6: the choice may be none
      preview.choice.key
    const towards = () =>
      // @ts-expect-error TS2339 B6: there may be no target that way
      session.towards(at, { x: 1, y: 0 }).x
    const read = () => expectTypeOf(preview.choice).toEqualTypeOf<Option.Option<Diagram.Choice>>()
    holds(choice, towards, read)
  })

  it("the preview replaced the frame", () => {
    const frame = (
      // @ts-expect-error TS2694 v1's Drag.Frame is Drag.Preview
      _: Drag.Frame
    ) => _
    expectTypeOf<Extract<Board.Interaction, { readonly _tag: "Dragging" }>["preview"]>().toEqualTypeOf<
      Drag.Preview<Diagram.Choice>
    >()
    holds(frame)
  })
})

describe("the catalog's drags are core's (B7)", () => {
  it("B7: Drag has no generate, moves or valueSpec", () => {
    const generate = () =>
      // @ts-expect-error TS2339 B7: generated drags read a catalog, which is core's
      Drag.generate(Flowchart)
    const moves = () =>
      // @ts-expect-error TS2339 B7
      Drag.moves(Flowchart)
    const valueSpec = () =>
      // @ts-expect-error TS2339 B7
      Drag.valueSpec([], () => "")
    expectTypeOf<typeof Drag>().not.toHaveProperty("specAt")
    const choice = (
      // @ts-expect-error TS2694 B7: the diagram's action is core's
      _: Drag.Choice
    ) => _
    holds(generate, moves, valueSpec, choice)
  })

  it("B7: Diagram has them, over its own action", () => {
    const part = Flowchart.part("nodes", "start")
    const generated = () =>
      expectTypeOf(DragTarget.generate(Flowchart, model, scene, part)).toEqualTypeOf<
        Diagram.Generated<Flow.Flowchart>
      >()
    const offered = () =>
      expectTypeOf(Flowchart.pipe(DragTarget.moves(model, scene, part))).toEqualTypeOf<ReadonlyArray<Diagram.Choice>>()
    const value = () =>
      expectTypeOf(DragTarget.valueSpec<Flow.Flowchart>([{ path: "/x", value: 0, step: 1 }], () => "x")).toEqualTypeOf<
        Drag.Spec<Flow.Flowchart, Diagram.Choice>
      >()
    expect(part).toEqual({ collection: "nodes", id: "start" })
    holds(generated, offered, value)
  })
})

describe("a diagram is a drag target over its Choice", () => {
  it("dragTarget is a Drag.Target over Choice, the diagram first or last", () => {
    const target = () => expectTypeOf(DragTarget.make(Flowchart)).toEqualTypeOf<Diagram.DragTarget<Flow.Flowchart>>()
    const piped = () =>
      expectTypeOf(Flowchart.pipe(DragTarget.make())).toEqualTypeOf<Diagram.DragTarget<Flow.Flowchart>>()
    const isTarget = () =>
      expectTypeOf<Diagram.DragTarget<Flow.Flowchart>>().toExtend<
        Drag.Target<Flow.Flowchart, Diagram.Choice, Text.TextMetrics>
      >()
    const patch = () => expectTypeOf<Diagram.Choice["patch"]>().toEqualTypeOf<Patch.Patch>()
    holds(target, piped, isTarget, patch)
  })

  it("a board takes a diagram's target, with the page's drags in it", () => {
    const own = () =>
      Board.make(Flowchart, model, {
        target: DragTarget.make(Flowchart, { drag: (generated) => generated.all, width: 640 })
      })
    const states = () =>
      Board.make(Flowchart, model, {
        // @ts-expect-error TS2322 a target whose drops are models has no patch for accept, history or rebase
        target: Drag.target({ render: () => scene, specAt: (m: Flow.Flowchart) => Drag.state(m) })
      })
    const page = () =>
      Board.make(Flowchart, model, {
        // @ts-expect-error TS2353 v1's Options.drag: a page's drags are dragTarget's `drag`
        drag: (generated: Diagram.Generated<Flow.Flowchart>) => generated.all
      })
    const made = () =>
      expectTypeOf(Board.make(Flowchart, model)).toEqualTypeOf<
        Effect.Effect<Board.Board<Flow.Flowchart>, never, Scope.Scope | Text.TextMetrics>
      >()
    const dual = () => expectTypeOf(Flowchart.pipe(Board.make(model))).toEqualTypeOf(Board.make(Flowchart, model))
    holds(own, states, page, made, dual)
  })
})

describe("a rebase answers what the drag held (Session.rebase)", () => {
  it("it is decided from the held choices and says what it did, not a boolean", () => {
    const decided = () =>
      expectTypeOf(
        session.rebase(model, scene, {
          decide: (held) =>
            held.choices.length === 0
              ? { _tag: "Regenerate" }
              : Option.isNone(held.shown)
              ? { _tag: "Rebase", keep: [0] }
              : { _tag: "Abort" }
        })
      ).toEqualTypeOf<Effect.Effect<Drag.Rebased<Diagram.Choice>>>()
    const conflict = () => {
      const fromBoard: { readonly _tag: "Abort"; readonly reason: "deleted" | "conflict" } = {
        _tag: "Abort",
        reason: "deleted"
      }
      return session.rebase(model, scene, { decide: () => fromBoard })
    }
    // @effect-diagnostics missingEffectContext:off
    const boolean = (): Effect.Effect<boolean> =>
      // @ts-expect-error TS2375 the sheet's boolean said nothing Conflict.decide could use
      session.rebase(model, scene)
    // @effect-diagnostics missingEffectContext:error
    holds(decided, conflict, boolean)
  })
})

describe("a board's view is a function of the parent's h", () => {
  it("BoardView.make is a board's of any model and a stage's, each with the library's plugins", () => {
    const plugins = [BoardView.plugins.minimap(), BoardView.plugins.snapGuides(), BoardView.plugins.zoomHud()]
    const ofBoard = () => expectTypeOf(BoardView.make(board, { plugins })).toEqualTypeOf<ViewOf>()
    const ofStage = () => expectTypeOf(BoardView.make(sliderStage, { plugins })).toEqualTypeOf<ViewOf>()
    const adapters = () => [BoardView.make(board.viewAdapter), BoardView.make(sliderStage.viewAdapter)]
    holds(ofBoard, ofStage, adapters)
  })

  it("a plugin that reads a model fits that model's board, beside the library's", () => {
    const own = () =>
      BoardView.make(sliderBoard, {
        plugins: [sliderPlugin, BoardView.plugins.zoomHud()]
      })
    const other = () =>
      // @ts-expect-error TS2322 the plugin reads a Slider's state
      BoardView.make(board, { plugins: [sliderPlugin] })
    const ofStage = () =>
      // @ts-expect-error TS2322 the plugin reads what only a board has
      BoardView.make(sliderStage, { plugins: [sliderPlugin] })
    holds(own, other, ofStage)
  })

  it("a plugin that reads what is drawn fits a board of that model and a stage of that state", () => {
    const plugins = () => [drawnPlugin, BoardView.plugins.zoomHud()]
    const ofBoard = () => BoardView.make(sliderBoard, { plugins: plugins() })
    const ofStage = () => BoardView.make(sliderStage, { plugins: plugins() })
    const other = () =>
      // @ts-expect-error TS2322 the plugin reads a Slider's state
      BoardView.make(board, { plugins: plugins() })
    // One written in place reads the state of the stage given, beside plugins that read none.
    const inPlace = () =>
      BoardView.make(sliderStage, {
        plugins: [BoardView.plugins.zoomHud(), {
          id: "value",
          toolbar: (h, { state }) => {
            expectTypeOf(state.value.model).toEqualTypeOf<Slider>()
            return h.output.children(`${state.value.model.value}`)
          }
        }]
      })
    holds(ofBoard, ofStage, other, inPlace)
  })
})
