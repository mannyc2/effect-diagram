/**
 * Suite 4 of spec 04 §4.2: what a page's `accept` may do, and what the camera does under a hand. An `accept` that needs
 * a service of the page's and waits refuses a change cleanly, and holds no lock while it waits; a hand's drop it holds
 * shows in hand till it answers, whatever lands meanwhile (`acceptEffectServicesLaw`). Every zoom keeps the scene point
 * under its anchor, moves as its input says within the steps and bounds of the `CameraOptions`, and leaves the marks
 * pinned to the viewport where they show, on a stage and a board alike, whose cameras agree (`unifiedCameraLaw`).
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Board from "@effect-diagram/board/Board"
import type * as Stage from "@effect-diagram/board/Stage"
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as Camera from "@effect-diagram/scene/Camera"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Schema from "effect/Schema"
import type * as Scope from "effect/Scope"
import * as SubscriptionRef from "effect/SubscriptionRef"
import {
  answered,
  type BoardMaker,
  counted,
  editsOf,
  gated,
  hands,
  overModelsDrawn,
  type Tally,
  type Tested,
  toldSince,
  Veto,
  vetoed
} from "../../internal/testing/interaction.ts"
import { broken, check, failed } from "../../internal/testing/run.ts"
import { type Edit, edits } from "../edits.ts"
import type { LawResult } from "../law.ts"
import type { LawOptions } from "../models.ts"

/** How a change ended, as a law says it. */
const ending = (exit: Exit.Exit<unknown, unknown>): string =>
  Exit.isSuccess(exit)
    ? "landed"
    : Cause.hasFails(exit.cause)
    ? "was refused"
    : Cause.hasDies(exit.cause)
    ? "died"
    : "was interrupted"

/**
 * The edit's case: on a board made for `model`, the first change waits in the page's `accept`, which reads a service; a
 * reader of the board ends meanwhile and finds nothing landed, and a second change commits; then the page refuses the
 * first, which ends refused (no defect), landing nothing: the version, the model and the events as the second left
 * them, but for the refusal told.
 */
const editRefused = <M, R>(
  make: BoardMaker<M, R>,
  tally: Tally,
  model: M,
  [first, second]: readonly [Edit<M>, Edit<M>]
) =>
  Effect.scoped(Effect.gen(function*() {
    const at = { model, first: first.patch, second: second.patch }
    const { gate, veto } = yield* gated
    const tested = yield* Effect.provideService(make(model, { accept: vetoed, animate: false }), Veto, veto)
    const state = SubscriptionRef.get(tested.board.state)
    const before = yield* state
    const told = (yield* tested.events).length
    const held = yield* Effect.forkScoped(tested.board.edit(first.patch))
    const reached = yield* answered(Effect.raceFirst(Deferred.await(gate.entered), Fiber.await(held)))
    if (Option.isNone(reached)) return yield* broken(at, "a change neither reached the page's accept nor ended")
    if (!(yield* Deferred.isDone(gate.entered))) {
      const exit = yield* Fiber.await(held)
      // A change the board refuses before it asks the page is not this law's case.
      if (Exit.isFailure(exit)) return
      return yield* broken(at, `a change landed at version ${exit.value} without asking the page's accept`)
    }
    tally.checked += 1
    const read = yield* answered(tested.board.snapshot)
    if (Option.isNone(read) || Exit.isFailure(read.value)) {
      return yield* broken(at, "while a change waited in the page's accept, a reader of the board did not end")
    }
    if (read.value.value.version !== before.version) {
      const now = read.value.value.version
      return yield* broken(at, `while a change waited in the page's accept, the board moved to version ${now}`)
    }
    const other = yield* answered(tested.board.edit(second.patch))
    const why = Option.match(other, {
      onNone: () => "did not commit: a lock is held across accept",
      onSome: (exit) => (Exit.isFailure(exit) ? ending(exit) : undefined)
    })
    if (why !== undefined) {
      return yield* broken(at, `while a change waited in the page's accept, a second change ${why}`)
    }
    yield* tested.settle
    const landed = yield* state
    if (landed.version !== before.version + 1) {
      const moved = `from ${before.version} to ${landed.version}`
      return yield* broken(
        at,
        `while a change waited in the page's accept, a second change moved the version ${moved}`
      )
    }
    yield* Deferred.succeed(gate.release, Board.rejected("the law's veto"))
    const ended = yield* answered(Fiber.join(held))
    if (Option.isNone(ended)) return yield* broken(at, "a change the page refused did not end")
    if (Exit.isSuccess(ended.value) || !Cause.hasFails(ended.value.cause)) {
      return yield* broken(at, `a change the page refused ${ending(ended.value)}`)
    }
    yield* tested.settle
    const after = yield* state
    const since = yield* toldSince(tested, told)
    const n = editsOf(since).length
    const refusals = Array.filter(since, (e) => e._tag === "Refused").length
    if (after.version !== landed.version || !Equal.equals(after.model, landed.model)) {
      return yield* broken(
        at,
        `a change the page refused moved the board from version ${landed.version} to ${after.version}`
      )
    }
    if (n !== 1 || refusals !== 1) {
      return yield* broken(
        at,
        `the two changes told ${n} edits and ${refusals} refusals: the second's edit, the first's refusal`
      )
    }
  }))

/** The arrows the keys try in turn, a part in hand, for a place where its drop lands something. */
const ARROWS = ["ArrowDown", "ArrowRight", "ArrowUp", "ArrowLeft"] as const

/** Whether the board shows a part in hand whose drop there lands something: a choice whose patch changes the model. */
const landsSomething = <M>(s: Board.State<M>): boolean =>
  s.interaction._tag === "Dragging" && Option.exists(s.interaction.preview.choice, (c) => c.patch.length > 0)

/**
 * The drop's case: on a board made for `model`, the keys walk to the first part that moves, pick it up, and carry it
 * to the first place an arrow shows where its drop lands something; Enter drops it there, and the drop waits in the
 * page's `accept`. A second change commits meanwhile, and the board still shows the part in hand: the drop's end is
 * not known till the page answers. Then the page refuses the drop, and the board shows it let go, landing nothing: the
 * version and the model as the second change left them.
 */
const dropRefused = <M, R>(make: BoardMaker<M, R>, tally: Tally, model: M, second: Edit<M>) =>
  Effect.scoped(Effect.gen(function*() {
    const at = { model, second: second.patch }
    const { gate, veto } = yield* gated
    const tested = yield* Effect.provideService(make(model, { accept: vetoed, animate: false }), Veto, veto)
    const hand = hands(tested)
    yield* hand.key("ArrowDown")
    yield* hand.key("Space")
    for (const arrow of ARROWS) {
      if (landsSomething(yield* hand.state) || (yield* hand.state).interaction._tag !== "Dragging") break
      yield* hand.key(arrow)
    }
    if (!landsSomething(yield* hand.state)) return
    yield* tested.board.input({ _tag: "Key", key: "Enter" })
    yield* answered(Effect.raceFirst(Deferred.await(gate.entered), tested.settle))
    // A drop the board refuses before it asks the page is not this case.
    if (!(yield* Deferred.isDone(gate.entered))) return
    tally.checked += 1
    const why = Option.match(yield* answered(tested.board.edit(second.patch)), {
      onNone: () => "did not commit",
      onSome: (exit) => (Exit.isFailure(exit) ? ending(exit) : undefined)
    })
    if (why !== undefined) return yield* broken(at, `while a drop waited in the page's accept, a second change ${why}`)
    const meanwhile = yield* hand.state
    if (meanwhile.interaction._tag !== "Dragging") {
      return yield* broken(
        at,
        "while a drop waited in the page's accept, a second change landed and the board showed the part let go"
      )
    }
    yield* Deferred.succeed(gate.release, Board.rejected("the law's veto"))
    yield* tested.settle
    const after = yield* hand.state
    if (after.interaction._tag === "Dragging") return yield* broken(at, "a drop the page refused still showed in hand")
    if (after.version !== meanwhile.version || !Equal.equals(after.model, meanwhile.model)) {
      const moved = `from version ${meanwhile.version} to ${after.version}`
      return yield* broken(at, `a drop the page refused moved the board ${moved}`)
    }
  }))

/** One case: the edit's, then the drop's, the second change the same in both. */
const refusedCleanly =
  <M, R>(make: BoardMaker<M, R>, tally: Tally) =>
  ([model, [firsts, seconds]]: readonly [M, readonly [ReadonlyArray<Edit<M>>, ReadonlyArray<Edit<M>>]]) =>
    Effect.gen(function*() {
      const heads = Array.getSomes([Array.head(firsts), Array.head(seconds)])
      if (!Array.isReadonlyArrayNonEmpty(heads)) return
      const first = Array.headNonEmpty(heads)
      const second = Array.lastNonEmpty(heads)
      yield* editRefused(make, tally, model, [first, second])
      yield* dropRefused(make, tally, model, second)
    })

/**
 * An `accept` that needs a service and waits refuses cleanly, holding no lock: on a board made for a model with an
 * `accept` that reads a service of the page's (provided where the board is made) and waits on the first change it is
 * asked, while that change waits a reader of the board ends and finds nothing landed, and a second change commits (one
 * version, one edit); then the page refuses the first, which fails with its refusal (no defect, no interrupt) and lands
 * nothing: the version and the model stay as the second left them, and the board tells its refusal and no edit of it.
 * The first change is a hand's drop too, on a board made afresh: the keys walk to the first part that moves, pick it
 * up and carry it where its drop lands something, and drop it; while the drop waits, the second change commits and the
 * board still shows the part in hand, its end not known till the page answers (M2: the board showed the drag ended at
 * the first change that landed, and its view said a drop refused there dropped); once refused, the part is let go and
 * nothing lands. The guide example and the models `arbitrary` draws (those given in their place), each with two edits
 * drawn for it (the first of each of two runs of `edits`; where one run drew none, the second change makes the first's
 * again).
 */
export const acceptEffectServicesLaw = <M, E, R>(
  diagram: Diagram.Diagram<M, E>,
  make: BoardMaker<M, R>,
  options?: LawOptions
): Effect.Effect<LawResult, never, R> =>
  counted("no change reached the page's accept", (tally) =>
    overModelsDrawn(
      "acceptEffectServicesLaw",
      diagram,
      (model) => Arbitrary.all([edits(diagram, model), edits(diagram, model)]),
      refusedCleanly(make, tally),
      { ...options, runs: options?.runs ?? 40 }
    ))

/** A host whose camera a law moves: what it is called, its input, and the scene it shows as its view draws it. */
export interface CameraHost {
  /** What the law calls the host in what it says: `stage`, `board`. */
  readonly name: string
  /** An input in the view's px, completed once the host has handled it. */
  readonly input: (input: Stage.Input) => Effect.Effect<void>
  /**
   * The scene the host shows as its view draws it: the host's camera, its map from the scene to the view's px, as the
   * scene's `camera` (after the scene's own), which a group in the viewport takes none of (`Scene.boundsOf` reads a mark
   * where it shows on screen).
   */
  readonly shown: Effect.Effect<Scene.Scene>
}

/** The hosts a law compares, made in the scope it gives them, each given the camera options it draws. */
export type CameraHosts<R> = (
  camera: Stage.CameraOptions
) => Effect.Effect<Array.NonEmptyReadonlyArray<CameraHost>, never, Scope.Scope | R>

const ID: Scene.Matrix = [1, 0, 0, 1, 0, 0]

/** `m` after `n`. */
const times = (m: Scene.Matrix, n: Scene.Matrix): Scene.Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5]
]

const apply = (m: Scene.Matrix, p: Scene.Point): Scene.Point => ({
  x: m[0] * p.x + m[2] * p.y + m[4],
  y: m[1] * p.x + m[3] * p.y + m[5]
})

/** The point `m` takes to `p`. */
const invert = (m: Scene.Matrix, p: Scene.Point): Scene.Point => {
  const det = m[0] * m[3] - m[1] * m[2]
  const x = p.x - m[4]
  const y = p.y - m[5]
  return { x: (m[3] * x - m[2] * y) / det, y: (m[0] * y - m[1] * x) / det }
}

const zoomOf = (m: Scene.Matrix): number => Math.hypot(m[0], m[1])

const apart = (p: Scene.Point, q: Scene.Point): number => Math.hypot(p.x - q.x, p.y - q.y)

/** The scene through a view's map of it (after its own camera). */
const through = (scene: Scene.Scene, view: Scene.Matrix): Scene.Scene => ({
  ...scene,
  camera: times(view, scene.camera ?? ID)
})

/**
 * A stage as a camera host: its scene on screen, through its camera read over no viewport, as `Stage.camera` says (a
 * view point `p` shows the scene point `(x, y) + p / zoom`).
 */
export const stageHost = <S, A>(stage: Stage.Stage<S, A>, name = "stage"): CameraHost => ({
  name,
  input: stage.input,
  shown: Effect.gen(function*() {
    const scene = yield* SubscriptionRef.get(stage.scene)
    const camera = yield* SubscriptionRef.get(stage.camera)
    return through(scene, Camera.toMatrix(camera, { width: 0, height: 0 }))
  })
})

/** A board as a camera host: its scene, through where `Board.toScreen` shows each point; each input settled. */
export const boardHost = <M>(tested: Tested<M>, name = "board"): CameraHost => ({
  name,
  input: (input) => Effect.andThen(tested.board.input(input), tested.settle),
  shown: Effect.map(SubscriptionRef.get(tested.board.state), (s) => {
    const o = Board.toScreen(s, { x: 0, y: 0 })
    const x = Board.toScreen(s, { x: 1, y: 0 })
    const y = Board.toScreen(s, { x: 0, y: 1 })
    return through(s.scene, [x.x - o.x, x.y - o.y, y.x - o.x, y.y - o.y, o.x, o.y])
  })
})

/** The zooms the options are drawn from. */
const Zoom = /*#__PURE__*/ Schema.Literals([0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 8])

/** A share of the room, in hundredths: where a wheel or a pinch is. */
const Share = /*#__PURE__*/ Schema.Int.check(/*#__PURE__*/ Schema.isBetween({ minimum: 0, maximum: 100 }))
const Spot = /*#__PURE__*/ Schema.Struct({ x: Share, y: Share })

const between = (minimum: number, maximum: number) => Schema.Int.check(Schema.isBetween({ minimum, maximum }))

/**
 * A camera input: a wheel, a pinch, or a zoom key. A wheel comes with Control (`ctrl`), Command (`meta`), both or
 * neither. It is often a whole 500 px, which doubles or halves the zoom, or one that tells the rules for a wheel with
 * `ctrl` apart, and so for one with `meta`, which keeps a plain wheel's: a few px, as Chrome sends a trackpad's pinch
 * (row 14 of m2's `ui-events.md`: 1.15 to 4.78 px), and a Mac its two-finger scroll; either side of 13.86 px, where
 * `ctrl`'s cap starts to bind; either side of 100 px, where the cap stops being a notch's and becomes the wheel's own.
 */
const Turn = /*#__PURE__*/ Schema.Union([
  /*#__PURE__*/ Schema.TaggedStruct("Wheel", {
    at: Spot,
    deltaX: /*#__PURE__*/ between(-300, 300),
    deltaY: /*#__PURE__*/ Schema.Union([
      /*#__PURE__*/ Schema.Literals([-1000, -500, 500, 1000]),
      /*#__PURE__*/ Schema.Literals([-4.78, -1.15, 1.15, 4.78, -14, -13, 13, 14, -101, -100, -99, 99, 100, 101]),
      /*#__PURE__*/ between(-800, 800)
    ]),
    ctrl: Schema.Boolean,
    meta: Schema.Boolean
  }),
  /*#__PURE__*/ Schema.TaggedStruct("Pinch", {
    at: Spot,
    scale: /*#__PURE__*/ Schema.Literals([0.25, 0.5, 0.8, 1.25, 2, 4])
  }),
  /*#__PURE__*/ Schema.TaggedStruct("Key", {
    key: /*#__PURE__*/ Schema.Literals(["+", "=", "-", "0"])
  })
])

/** A case: the camera's options (each the default or given; bounds given both or neither) and the inputs, in order. */
const Case = /*#__PURE__*/ Schema.Struct({
  steps: /*#__PURE__*/ Schema.Union([
    /*#__PURE__*/ Schema.Literal("default"),
    /*#__PURE__*/ Schema.Array(Zoom).check(/*#__PURE__*/ Schema.isBetweenLength(1, 5))
  ]),
  bounds: /*#__PURE__*/ Schema.Union([
    /*#__PURE__*/ Schema.Literal("default"),
    /*#__PURE__*/ Schema.Struct({ a: Zoom, b: Zoom })
  ]),
  wheel: /*#__PURE__*/ Schema.Literals(["default", "zoom", "pan", "none"]),
  turns: /*#__PURE__*/ Schema.Array(Turn).check(/*#__PURE__*/ Schema.isBetweenLength(1, 8))
})

type Case = typeof Case.Type
type Turn = typeof Turn.Type
type CameraInput = Extract<Stage.Input, { readonly _tag: "Wheel" | "Pinch" | "Key" }>

/** Every input of the default options: a wheel and a pinch about points off the middle, the keys, a wheel out. */
const FIRST: Case = {
  steps: "default",
  bounds: "default",
  wheel: "default",
  turns: [
    { _tag: "Wheel", at: { x: 33, y: 50 }, deltaX: 0, deltaY: -500, ctrl: false, meta: false },
    { _tag: "Pinch", at: { x: 66, y: 25 }, scale: 0.5 },
    { _tag: "Key", key: "+" },
    { _tag: "Key", key: "-" },
    { _tag: "Key", key: "0" },
    { _tag: "Wheel", at: { x: 0, y: 0 }, deltaX: 0, deltaY: 1000, ctrl: false, meta: false }
  ]
}

/**
 * Control with the wheel at each edge of its rule, under the default options: a trackpad's pinch's few px, up and down;
 * either side of 13.86 px, where its cap starts to bind; under and over 100 px, where the cap stops being a notch's;
 * and a whole 500 px, which doubles the zoom as a plain wheel's does. From zoom 1 to 3.15 and back to 2.71, within the
 * default bounds, so each wheel's zoom shows.
 */
const CONTROL: Case = {
  steps: "default",
  bounds: "default",
  wheel: "default",
  turns: [
    { _tag: "Wheel", at: { x: 33, y: 50 }, deltaX: 0, deltaY: -4.78, ctrl: true, meta: false },
    { _tag: "Wheel", at: { x: 66, y: 25 }, deltaX: 0, deltaY: -13, ctrl: true, meta: false },
    { _tag: "Wheel", at: { x: 0, y: 0 }, deltaX: 0, deltaY: -14, ctrl: true, meta: false },
    { _tag: "Wheel", at: { x: 100, y: 100 }, deltaX: 0, deltaY: -99, ctrl: true, meta: false },
    { _tag: "Wheel", at: { x: 50, y: 50 }, deltaX: 0, deltaY: -500, ctrl: true, meta: false },
    { _tag: "Wheel", at: { x: 25, y: 75 }, deltaX: 0, deltaY: 101, ctrl: true, meta: false },
    { _tag: "Wheel", at: { x: 66, y: 25 }, deltaX: 0, deltaY: 1.15, ctrl: true, meta: false }
  ]
}

/**
 * Command with the wheel where a wheel pans ("pan"), under the default options: it zooms, at a plain wheel's rate,
 * where the pinch's rate would show (a trackpad's few px, either side of 13.86 px, where Control's cap starts to bind)
 * and where the two meet (a whole 500 px, and 101 px down); then Command and Control both held, as Chrome sends a
 * trackpad's pinch with Command held, which zooms at the pinch's rate; then a plain wheel, which pans. From zoom 1 up to
 * 2.09, back to 1.82, then 1.91 with both held, within the default bounds, so each wheel's zoom shows.
 */
const COMMAND: Case = {
  steps: "default",
  bounds: "default",
  wheel: "pan",
  turns: [
    { _tag: "Wheel", at: { x: 33, y: 50 }, deltaX: 0, deltaY: -4.78, ctrl: false, meta: true },
    { _tag: "Wheel", at: { x: 66, y: 25 }, deltaX: 0, deltaY: -13, ctrl: false, meta: true },
    { _tag: "Wheel", at: { x: 0, y: 0 }, deltaX: 0, deltaY: -14, ctrl: false, meta: true },
    { _tag: "Wheel", at: { x: 50, y: 50 }, deltaX: 0, deltaY: -500, ctrl: false, meta: true },
    { _tag: "Wheel", at: { x: 25, y: 75 }, deltaX: 0, deltaY: 101, ctrl: false, meta: true },
    { _tag: "Wheel", at: { x: 66, y: 25 }, deltaX: 0, deltaY: -4.78, ctrl: true, meta: true },
    { _tag: "Wheel", at: { x: 50, y: 50 }, deltaX: 30, deltaY: 40, ctrl: false, meta: false }
  ]
}

const optionsOf = (c: Case): Stage.CameraOptions => ({
  zoomSteps: c.steps === "default" ? undefined : c.steps,
  minZoom: c.bounds === "default" ? undefined : Math.min(c.bounds.a, c.bounds.b),
  maxZoom: c.bounds === "default" ? undefined : Math.max(c.bounds.a, c.bounds.b),
  wheelBehavior: c.wheel === "default" ? undefined : c.wheel
})

/** A turn as the host's input, its point in the view's px over a room of `size`. */
const inputOf = (turn: Turn, size: Scene.Size): CameraInput =>
  turn._tag === "Key"
    ? turn
    : { ...turn, at: { x: (size.width * turn.at.x) / 100, y: (size.height * turn.at.y) / 100 } }

const DEFAULT_STEPS: ReadonlyArray<number> = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4]

/** How a camera input moves the view: a zoom to a zoom about a view point, a pan by view px, or not at all. */
type Motion =
  | { readonly _tag: "Zoom"; readonly to: number; readonly about: Scene.Point }
  | { readonly _tag: "Pan"; readonly by: Scene.Point }
  | { readonly _tag: "Still" }

/**
 * A wheel's zoom, as `Stage.camera` says: `2 ^ (-deltaY / 500)`, with `meta` too; with `ctrl`, `exp(-deltaY / 100)`, a
 * trackpad's pinch's own scale, its log kept within that of the cap `2 ^ (max(|deltaY|, 100) / 500)` either way.
 */
const wheelZoom = (deltaY: number, ctrl: boolean): number => {
  if (!ctrl) return 2 ** (-deltaY / 500)
  const most = (Math.LN2 * Math.max(Math.abs(deltaY), 100)) / 500
  return Math.exp(Number.clamp(-deltaY / 100, { minimum: -most, maximum: most }))
}

/**
 * How an input moves a view at `zoom` over a room of `size`, as `Stage.camera` says: a wheel zooms by `wheelZoom`
 * about its point (with `ctrl` or `meta` under "pan" too), pans by its deltas under "pan", and does nothing under
 * "none"; a pinch zooms by its scale about its point; `+` and `=` go to the next step up, `-` down (staying past the
 * last), and `0` to zoom 1, about the room's middle. Every zoom is kept within `minZoom` and `maxZoom`, the steps' ends
 * and 1 unless given.
 */
const motionOf = (input: CameraInput, zoom: number, size: Scene.Size, o: Stage.CameraOptions): Motion => {
  const steps = Array.sort(o.zoomSteps ?? DEFAULT_STEPS, Order.Number)
  const kept = (z: number) =>
    Number.clamp(z, { minimum: o.minZoom ?? Math.min(...steps, 1), maximum: o.maxZoom ?? Math.max(...steps, 1) })
  switch (input._tag) {
    case "Wheel": {
      const behavior = o.wheelBehavior ?? "zoom"
      if (behavior === "none") return { _tag: "Still" }
      return behavior === "pan" && input.ctrl !== true && input.meta !== true
        ? { _tag: "Pan", by: { x: -input.deltaX, y: -input.deltaY } }
        : { _tag: "Zoom", to: kept(zoom * wheelZoom(input.deltaY, input.ctrl === true)), about: input.at }
    }
    case "Pinch":
      return { _tag: "Zoom", to: kept(zoom * input.scale), about: input.at }
    case "Key": {
      const next = input.key === "0"
        ? Option.some(1)
        : input.key === "-"
        ? Array.findLast(steps, (z) => z < zoom - 1e-9)
        : Array.findFirst(steps, (z) => z > zoom + 1e-9)
      return {
        _tag: "Zoom",
        to: kept(Option.getOrElse(next, () => zoom)),
        about: { x: size.width / 2, y: size.height / 2 }
      }
    }
  }
}

const r = (v: number): number => Number.round(v, 2)
const pt = (p: Scene.Point): string => `(${r(p.x)}, ${r(p.y)})`

/** The keys held with a wheel, as a law names them: Control's `ctrl`, Command's `meta`. */
const held = (wheel: { readonly ctrl?: boolean | undefined; readonly meta?: boolean | undefined }): string =>
  `${wheel.ctrl === true ? "ctrl " : ""}${wheel.meta === true ? "meta " : ""}`

/** An input as a law names it. */
const named = (input: CameraInput): string =>
  input._tag === "Key"
    ? `key ${input.key}`
    : input._tag === "Pinch"
    ? `pinch of ${input.scale} at ${pt(input.at)}`
    : `${held(input)}wheel of (${input.deltaX}, ${input.deltaY}) at ${pt(input.at)}`

/** The view points a law follows: a room's corners and its middle. */
const probes = (size: Scene.Size): ReadonlyArray<Scene.Point> => [
  { x: 0, y: 0 },
  { x: size.width, y: 0 },
  { x: 0, y: size.height },
  { x: size.width, y: size.height },
  { x: size.width / 2, y: size.height / 2 }
]

/** The ids of a scene's marks pinned to the viewport: those whose outermost group is in the viewport's space. */
const pinnedIn = (scene: Scene.Scene): ReadonlyArray<string> => {
  const groups = new Map(Array.map(scene.groups ?? [], (g) => [g.id, g] as const))
  const rootOf = (id: string | undefined, depth: number): Scene.Group | undefined => {
    const g = id === undefined ? undefined : groups.get(id)
    return g?.parent === undefined || depth > groups.size ? g : rootOf(g.parent, depth + 1)
  }
  return Array.flatMap(scene.marks, (m) => (rootOf(m.group, 0)?.space === "viewport" ? [m.id] : []))
}

const corners = (b: Scene.Box): ReadonlyArray<Scene.Point> => [
  { x: b.x, y: b.y },
  { x: b.x + b.width, y: b.y },
  { x: b.x, y: b.y + b.height },
  { x: b.x + b.width, y: b.y + b.height }
]

/** The most `far` says of any of `items`. */
const worst = <A>(items: ReadonlyArray<A>, far: (a: A) => number): number => Math.max(0, ...Array.map(items, far))

/** How far the screen may stray: half a px. */
const HALF = 0.5

/** What a law met: inputs that moved a camera, and the pinned marks it followed across them. */
interface Seen {
  moved: number
  pinned: number
}

/** A host and the scene it shows. */
interface View {
  readonly host: CameraHost
  readonly scene: Scene.Scene
}

const viewsOf = (hosts: ReadonlyArray<CameraHost>): Effect.Effect<ReadonlyArray<View>> =>
  Effect.forEach(hosts, (host) => Effect.map(host.shown, (scene) => ({ host, scene })), { concurrency: 1 })

/** Where a view's map takes the view point `p` showed before, given the map before. */
const moving = (before: Scene.Matrix, after: Scene.Matrix) => (p: Scene.Point): Scene.Point =>
  apply(after, invert(before, p))

/**
 * One host's input, from the view it showed before to the one after: the scene point under the input's anchor still
 * under it, every corner of the room and its middle moved as the input says, and every mark pinned to the viewport
 * where it was on screen. What it met: whether the input moved the view, and how many pinned marks it followed.
 */
const followed = (at: unknown, input: CameraInput, was: View, now: View, o: Stage.CameraOptions) =>
  Effect.gen(function*() {
    const before = was.scene.camera ?? ID
    const after = now.scene.camera ?? ID
    const zoom = zoomOf(before)
    const motion = motionOf(input, zoom, was.scene, o)
    const what = `the ${was.host.name}'s ${named(input)}`
    const to = moving(before, after)
    if (motion._tag === "Zoom") {
      const off = apart(to(motion.about), motion.about)
      if (off > HALF) return yield* broken(at, `${what} moved the scene point under it ${r(off)} px`)
    }
    const expected = (p: Scene.Point): Scene.Point =>
      motion._tag === "Zoom"
        ? {
          x: motion.about.x + ((p.x - motion.about.x) * motion.to) / zoom,
          y: motion.about.y + ((p.y - motion.about.y) * motion.to) / zoom
        }
        : motion._tag === "Pan"
        ? { x: p.x + motion.by.x, y: p.y + motion.by.y }
        : p
    if (worst(probes(was.scene), (p) => apart(to(p), expected(p))) > HALF) {
      const corner = to({ x: 0, y: 0 })
      return yield* broken(
        at,
        motion._tag === "Zoom"
          ? `${what} zoomed from ${r(zoom)} to ${r(zoomOf(after))}, not ${r(motion.to)}`
          : motion._tag === "Pan"
          ? `${what} moved what showed at (0, 0) to ${pt(corner)}, not ${pt(motion.by)}`
          : `${what} moved the view, which it leaves still`
      )
    }
    const pinned = pinnedIn(was.scene)
    for (const id of pinned) {
      const pairs = Array.zip(corners(Scene.boundsOf(was.scene, [id])), corners(Scene.boundsOf(now.scene, [id])))
      const off = worst(pairs, ([p, q]) => apart(p, q))
      if (off > HALF) return yield* broken(at, `${what} moved ${id}, pinned to the viewport, ${r(off)} px on screen`)
    }
    const moved = motion._tag === "Zoom"
      ? motion.to !== zoom
      : motion._tag === "Pan" && (motion.by.x !== 0 || motion.by.y !== 0)
    return { moved, pinned: moved ? pinned.length : 0 }
  })

/** Every host shows each corner of the first's room, and its middle, where the first host does, to half a px. */
const agreeing = (at: unknown, views: ReadonlyArray<View>, when: string) =>
  Effect.gen(function*() {
    const first = Array.head(views)
    if (Option.isNone(first)) return
    const { host: head, scene: theirs } = first.value
    for (const { host, scene } of Array.drop(views, 1)) {
      for (const p of probes(theirs)) {
        const mine = apply(scene.camera ?? ID, p)
        const its = apply(theirs.camera ?? ID, p)
        if (apart(mine, its) > HALF) {
          const said = `the ${host.name} shows the scene point ${pt(p)} at ${pt(mine)}, the ${head.name} at ${pt(its)}`
          return yield* broken(at, `${when}, ${said}`)
        }
      }
    }
  })

/** One case: the hosts made with its options, each input given to each in turn, each host followed, all compared. */
const camerasAgree = <R>(make: CameraHosts<R>, seen: Seen) => (c: Case) =>
  Effect.scoped(Effect.gen(function*() {
    const o = optionsOf(c)
    const hosts = yield* make(o)
    const room = yield* Array.headNonEmpty(hosts).shown
    let views = yield* viewsOf(hosts)
    yield* agreeing(c, views, "before any input")
    for (const turn of c.turns) {
      const input = inputOf(turn, room)
      yield* Effect.forEach(hosts, (host) => host.input(input), { concurrency: 1, discard: true })
      const next = yield* viewsOf(hosts)
      for (const [was, now] of Array.zip(views, next)) {
        const met = yield* followed(c, input, was, now, o)
        seen.moved += met.moved ? 1 : 0
        seen.pinned += met.pinned
      }
      yield* agreeing(c, next, `after the ${named(input)}`)
      views = next
    }
  }))

/**
 * The camera is one camera wherever it is: hosts made with the same `CameraOptions` (a stage and a board), given the
 * same camera inputs (wheels, with `ctrl`, `meta`, both or neither, pinches and the zoom keys, at points over the first
 * host's room), each keep the scene point under an input's anchor within half a px of it, move every corner of the room
 * and its middle as the input says (the zoom of `Stage.camera`, its steps and bounds, what its wheel does), and leave
 * every mark pinned to the viewport (`space: "viewport"`) within half a px of where it showed; and every host shows
 * each corner of the room and its middle where the first host does, to half a px, before any input and after each. A
 * case of the default options and every kind of input, one of Control's wheels at each edge of its rule, and one of
 * Command's where a wheel pans, then cases drawn: the steps, the bounds and what the wheel does, each the default or
 * given, and one to eight inputs. A run in which no input moved a camera, or no host showed a pinned mark across one
 * that did, checked nothing.
 */
export const unifiedCameraLaw = <R>(hosts: CameraHosts<R>, options?: LawOptions): Effect.Effect<LawResult, never, R> =>
  Effect.suspend(() => {
    const seen: Seen = { moved: 0, pinned: 0 }
    const law = "unifiedCameraLaw"
    return Effect.map(
      check(law, Arbitrary.schema(Case), [FIRST, CONTROL, COMMAND], camerasAgree(hosts, seen), {
        ...options,
        runs: options?.runs ?? 50
      }),
      (result) =>
        !result.ok
          ? result
          : seen.moved === 0
          ? failed(law, undefined, "checked nothing: no input moved a camera")
          : seen.pinned === 0
          ? failed(law, undefined, "checked nothing: no host showed a mark pinned to the viewport")
          : result
    )
  })
