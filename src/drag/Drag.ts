import { Function, Pipeable, Predicate, Result } from "effect"
import * as Mark from "../model/Mark.ts"
import type { Box, Picture, Point } from "../model/Mark.ts"
import * as Motion from "../picture/Motion.ts"
import { same, type Transition } from "../picture/Motion.ts"
import * as PictureOps from "../picture/Picture.ts"
import * as Delaunay from "../internal/drag/Delaunay.ts"
import * as Pointer from "../internal/drag/Pointer.ts"
import * as Solve from "../internal/drag/Solve.ts"
import * as Goal from "./Goal.ts"

// A drag as data, after dragology ("Declarative Dragging", Horowitz, Blinn and Heer). A page has a state and a pure
// draw from a state to a picture. For each part a reader can drag it gives a spec: the states the drag may reach,
// never a pointer position. A step draws, or only places, each candidate, reads where the grabbed point lands in
// it, and follows the one that leaves the pointer nearest: the preview, the state a release drops, and the gap.
//
// Drag knows nothing of diagrams. A spec holds functions, so it's never kept: the page makes it again from the
// state at the press. What a drag remembers between steps is plain data, in `Memory`, keyed by where each part of
// the spec sits in its tree: the target point each state was found to put the grab at, the last winner a closest
// held, which side of a whenFar the drag was on, and the numbers a vary last settled on.

export type { Point } from "../model/Mark.ts"

export type { Easing, Transition } from "../picture/Motion.ts"

/**
 * Dragology's default: 200 milliseconds, easing out.
 *
 * @stability stable
 * @category constants
 * @since 0.1.0
 */
export const TRANSITION: Transition = Motion.TRANSITION

/**
 * A path into a state: each key or index from the top.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Path = ReadonlyArray<string | number>

/**
 * A number a drag varies, as an optic focuses on it, such as `Optic.id<State>().key("dots").key(0).key("x")`, so a key
 * the state lacks is a type error. It's the part of Effect's `Optic.Optional` that `vary` reads, so any optic of a
 * number is one and the drag entry loads no Optic.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Focus<S> = Readonly<{ getResult: (state: S) => Result.Result<number, unknown>; replace: (value: number, state: S) => S }>

type Values<S> = (state: S) => ReadonlyArray<number>

/**
 * What `vary` takes beside the state and the paths: numbers it keeps at zero or under, and numbers it keeps where the
 * state at the press has them.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type VaryOptions<S> = Readonly<{
  /** Numbers kept at zero or under, such as `Drag.inOrder([0, s.value, 240])`. */
  constraint?: Values<S> | undefined
  /** Numbers kept where the state at the press has them, such as a point the drag must not move. */
  pin?: Values<S> | undefined
  /** What the vary is called where its spec is shown: its numbers' count where none is given. */
  label?: string | undefined
}>

/**
 * The states a drag can reach and how it moves among them. Make one with the functions below.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Spec<S> =
  | Readonly<{ _tag: "Fixed"; state: S }>
  | Readonly<{ _tag: "Vary"; params: ReadonlyArray<number>; make: (params: ReadonlyArray<number>) => S; label: string; constraint: Values<S> | undefined; pin: Values<S> | undefined }>
  | Readonly<{ _tag: "DropTarget"; target: string; state: S; boundsFrom: S | undefined }>
  | Readonly<{ _tag: "Closest"; specs: ReadonlyArray<Spec<S>>; stickiness: number; lockPast: number | undefined }>
  | Readonly<{ _tag: "Between"; specs: ReadonlyArray<Spec<S>>; sharpness: number; weights?: ReadonlyArray<number> | undefined }>
  | Readonly<{ _tag: "WhenFar"; near: Spec<S>; far: Spec<S>; gapIn: number; gapOut: number }>
  | Readonly<{ _tag: "Follow"; state: S; part: string; spec: Spec<S> | undefined }>
  | Readonly<{ _tag: "Floating"; spec: Spec<S>; ghost: number | undefined; tether: ((gap: number) => number) | undefined }>
  | Readonly<{ _tag: "Snap"; spec: Spec<S>; radius: number; transition: Transition | false; chain: boolean }>
  | Readonly<{ _tag: "Chaining"; spec: Spec<S>; part: string | undefined; transition: Transition | false }>
  | Readonly<{ _tag: "OnDrop"; spec: Spec<S>; drop: S | ((state: S) => S) }>
  | Readonly<{ _tag: "During"; spec: Spec<S>; change: (state: S) => S }>
  | Readonly<{ _tag: "BranchTransition"; spec: Spec<S>; transition: Transition | false }>
  | Readonly<{ _tag: "DropTransition"; spec: Spec<S>; transition: Transition | false }>

/**
 * The name of each kind of spec, such as Fixed, Vary or Closest, as a part of a trace or of the spec's tree names it.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Tag = Spec<unknown>["_tag"]

/**
 * What a step knows of the page: its draw, the part held and where, and the state the drag started from.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Context<S> = Readonly<{
  /** The page's pure draw. Its marks' ids match across states, as dragology's elements' ids do. */
  draw: (state: S) => Picture
  /** The id of the mark held. Marks whose ids start with it and a colon are its parts, and move with it. */
  part: string
  /** The point held, as fractions across and down the held mark's own box, before its turn and scale. */
  anchor: Point
  /** The state at the press, or where a chain started the drag again. */
  start: S
  /** A state that fails this is never reached: its gap is infinite, so no drag drops it. */
  check?: ((state: S) => boolean) | undefined
  /**
   * A cheaper place for the held mark than a whole draw: a diagram's boxes placed with no line routed. A part it puts
   * nowhere in the start, as a line it doesn't run, is found in each state's drawing.
   */
  place?: ((state: S, part: string) => Mark.Mark | undefined) | undefined
  /** The page's spec for a part in a state, for a follow or a chain that names no spec of its own. */
  drag?: ((state: S, part: string) => Spec<S> | undefined) | undefined
  /**
   * Goals a vary meets beside the grab on the pointer, read off each state it tries, as a flap kept on an item while
   * the body is dragged. Each pixel of their misses counts as a pixel of the grab's, times the goal's weight. A step's
   * `readings` are these goals read off the state it drops. With no pointer, as `solve` runs a moment, they are all a
   * state is weighed by.
   */
  goals?: ReadonlyArray<Goal.Goal> | undefined
  /** The room the goals' `InView` and `Share` read: each state's picture's own size where none is given. */
  room?: Goal.Room | undefined
  /** How a between of weights blends two states: every number moved part of the way, where none is given. */
  mix?: ((a: S, b: S, p: number) => S) | undefined
}>

/**
 * What a drag remembers between steps, all plain data.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Slot = Readonly<Record<string, number | boolean | ReadonlyArray<number>>>
/**
 * What a drag remembers between steps: a slot for each part of the spec, keyed by where it sits in the spec's tree.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Memory = Readonly<Record<string, Slot>>

/**
 * Start the drag again from the state dropped, with the spec it names or the page's spec for the part.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Chain<S> = Readonly<{ part?: string | undefined; transition: Transition | false; spec?: Spec<S> | undefined }>

/**
 * One step of a drag.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Step<S> = Readonly<{
  /** The picture to show, made only when asked. */
  preview: () => Picture
  /** The state a release now drops. */
  drop: S
  /**
   * How far the grabbed point is from the pointer, as `Goal.reach` reads it: zero on it, infinite where nothing is
   * reached.
   */
  gap: number
  /** Where the preview puts the grabbed point. */
  grab: Point | undefined
  /** Which branch of the spec the step took: a change of it is a change of branch, which may spring. */
  path: string
  /** The mark held, which a follow can change. */
  part: string
  /** The motion for a change of branch: undefined for the default, false for none. */
  branchTransition?: Transition | false | undefined
  /** The motion from the preview to the state dropped: undefined for the default, false for none. */
  dropTransition?: Transition | false | undefined
  chain?: Chain<S> | undefined
  /** The held mark is drawn apart, following the pointer. */
  floating?: boolean | undefined
  /** The context's goals read off the state dropped, where it gives any. */
  readings?: ReadonlyArray<Goal.Reading> | undefined
  memory: Memory
}>

// ---------------------------------------------------------------------------------------------- making a spec

// A spec's own prototype, over Effect's `Pipeable.Prototype`, so a spec pipes as an Option does and `isSpec` still
// tells a spec from a state that pipes.
const SpecProto: Pipeable.Pipeable = /* @__PURE__ */ Object.create(Pipeable.Prototype)

/**
 * A spec, which also pipes, as Effect's values do: `Drag.closest(...).pipe(Drag.floating())`.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Piped<S> = Spec<S> & Pipeable.Pipeable

const make = <S>(spec: Spec<S>): Piped<S> => {
  const out: Piped<S> = { ...spec, pipe: Pipeable.Prototype.pipe }
  Object.setPrototypeOf(out, SpecProto)
  Reflect.deleteProperty(out, "pipe")
  return out
}

/** Whether a value is a spec the constructors here made, and not a state: what tells a combinator's data-first call. */
const isSpec = <S>(value: unknown): value is Spec<S> =>
  Predicate.isObject(value) && Object.getPrototypeOf(value) === SpecProto

/**
 * One state: the drag shows it whatever the pointer does, and drops it.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const fixed = <S>(state: S): Piped<S> => make({ _tag: "Fixed", state })

/**
 * The value at a path in a state.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const getAt = (state: unknown, path: Path): unknown =>
  path.reduce<unknown>((value, key) => (Predicate.isObjectOrArray(value) ? Reflect.get(value, key) : undefined), state)

const setIn = (state: unknown, path: Path, value: unknown): unknown => {
  const [key, ...rest] = path
  if (key === undefined) return value
  if (Array.isArray(state)) {
    const index = Number(key)
    const copy: Array<unknown> = [...state]
    copy[index] = setIn(state[index], rest, value)
    return copy
  }
  const current = Predicate.isObject(state) ? Reflect.get(state, key) : undefined
  const inner = setIn(current, rest, value)
  return Predicate.isObject(state) ? { ...state, [key]: inner } : { [key]: inner }
}

function asState<S>(_value: unknown): asserts _value is S {}

/**
 * The state with the value at a path replaced, each object and array on the way copied.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const setAt = <S>(state: S, path: Path, value: unknown): S => {
  const out = setIn(state, path, value)
  asState<S>(out)
  return out
}

/** Whether a number to vary is named by a path, a list of keys, and not an optic. */
const isPath = <S>(focus: Path | Focus<S>): focus is Path => Array.isArray(focus)

/** The number a path or an optic gives in a state, or 0 where it gives none. */
const valueOf = <S>(state: S, focus: Path | Focus<S>): number => {
  if (!isPath(focus)) return Result.getOrElse(focus.getResult(state), () => 0)
  const value = getAt(state, focus)
  return typeof value === "number" ? value : 0
}

/**
 * The numbers at these paths, or those these optics focus on, moved until the grabbed point is under the pointer, as
 * near as the constraints let it be. Dragology's `vary`. The state's own numbers are where the search starts, so they
 * needn't be the answer. With optics, a key the state lacks is a type error; paths suit numbers found at run time.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const vary = <S>(state: S, foci: ReadonlyArray<Path> | ReadonlyArray<Focus<S>>, options: VaryOptions<S> = {}): Piped<S> => {
  const each: ReadonlyArray<Path | Focus<S>> = foci
  return make({
    _tag: "Vary",
    params: each.map((focus) => valueOf(state, focus)),
    make: (params) => each.reduce((current, focus, index) => (isPath(focus) ? setAt(current, focus, params[index] ?? 0) : focus.replace(params[index] ?? 0, current)), state),
    label: each.map((focus, index) => (isPath(focus) ? focus.join(".") : `number ${index + 1}`)).join(", "),
    constraint: options.constraint,
    pin: options.pin
  })
}

/**
 * Numbers a function makes a state from, moved as `vary` moves them, for numbers that change together. Dragology's `varyFunc`.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const varyWith = <S>(params: ReadonlyArray<number>, from: (params: ReadonlyArray<number>) => S, options: VaryOptions<S> = {}): Piped<S> =>
  make({ _tag: "Vary", params, make: from, label: options.label ?? `${params.length} numbers`, constraint: options.constraint, pin: options.pin })

/**
 * The state, shown and dropped while the pointer is inside the target mark's box, and out of reach elsewhere.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const dropTarget = <S>(target: string, state: S, options: Readonly<{ boundsFrom?: S | undefined }> = {}): Piped<S> =>
  make({ _tag: "DropTarget", target, state, boundsFrom: options.boundsFrom })

/**
 * Whichever spec leaves the pointer nearest. `stickiness` keeps the last winner until another is that many pixels
 * nearer, and `lockPast` holds a winner once it has carried the grab that far from where it started.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const closest = <S>(specs: ReadonlyArray<Spec<S> | S>, options: Readonly<{ stickiness?: number | undefined; lockPast?: number | undefined }> = {}): Piped<S> =>
  make({ _tag: "Closest", specs: specs.map(specOf), stickiness: options.stickiness ?? 0, lockPast: options.lockPast })

/**
 * A blend of states inside the hull of the points each puts the grab at: the pointer's triangle weighs its three,
 * and a pointer outside the hull is moved onto it. A release drops the state whose point is nearest. `sharpness`
 * above 1 pulls the blend toward the nearest states, as dragology's does. With `weights`, one to each spec, it is one
 * state wherever the pointer is: their states blended by those weights, by the context's `mix`, as a moment's pose
 * between two others.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const between = <S>(specs: ReadonlyArray<Spec<S> | S>, options: Readonly<{ sharpness?: number | undefined; weights?: ReadonlyArray<number> | undefined }> = {}): Piped<S> =>
  make({ _tag: "Between", specs: specs.map(specOf), sharpness: options.sharpness ?? 1, weights: options.weights })

type WhenFarOptions = Readonly<{ gap?: number | undefined; gapIn?: number | undefined; gapOut?: number | undefined }>

/**
 * The spec piped in while its gap is small, and `far` once it passes `gap` pixels (50 by default). `gapIn` and
 * `gapOut` set the two ways apart, so the drag doesn't flicker at the edge: it goes far past `gapOut` and comes
 * back within `gapIn`. The narrower of the two is the way back whichever name it was given under, so a drag held
 * between them stays on the side it is on. Data-first it takes the options too, `Drag.whenFar(near, far, {})`:
 * `far` may be a spec, as `near` is, so only the count of what it's given tells the two calls apart.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const whenFar: {
  <S>(far: Spec<S> | S, options?: WhenFarOptions): (near: Spec<S>) => Piped<S>
  <S>(near: Spec<S>, far: Spec<S> | S, options: WhenFarOptions): Piped<S>
} = /* @__PURE__ */ Function.dual(3, <S>(near: Spec<S>, far: Spec<S> | S, options: WhenFarOptions = {}): Piped<S> => {
  const gapIn = options.gapIn ?? options.gap ?? 50
  const gapOut = options.gapOut ?? options.gap ?? 50
  return make({ _tag: "WhenFar", near, far: specOf(far), gapIn: Math.min(gapIn, gapOut), gapOut: Math.max(gapIn, gapOut) })
})

/**
 * Jump to a new state and carry on holding another mark in it, to make a thing by dragging. Dragology's `switchToStateAndFollow`.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const follow = <S>(state: S, part: string, spec?: Spec<S>): Piped<S> => make({ _tag: "Follow", state, part, spec })

// Each combinator below takes the spec first, `Drag.floating(spec)`, or last, in a pipe, `spec.pipe(Drag.floating())`.

type FloatingOptions = Readonly<{ ghost?: boolean | number | undefined; tether?: ((gap: number) => number) | undefined }>

/**
 * The held mark drawn apart, following the pointer, while the rest previews the state it would drop. Dragology's `withFloating`.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const floating: {
  (options?: FloatingOptions): <S>(spec: Spec<S>) => Piped<S>
  <S>(spec: Spec<S>, options?: FloatingOptions): Piped<S>
} = /* @__PURE__ */ Function.dual((args) => isSpec(args[0]), <S>(spec: Spec<S>, options: FloatingOptions = {}): Piped<S> =>
  make({ _tag: "Floating", spec, ghost: options.ghost === true ? 0.5 : options.ghost === false ? undefined : options.ghost, tether: options.tether }))

type SnapOptions = Readonly<{ transition?: Transition | boolean | undefined; chain?: boolean | undefined }>

/**
 * The state dropped shown whole once the grab is within `radius` of where it puts it, and with `chain`, the drag started again there.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const snapRadius: {
  (radius: number, options?: SnapOptions): <S>(spec: Spec<S>) => Piped<S>
  <S>(spec: Spec<S>, radius: number, options?: SnapOptions): Piped<S>
} = /* @__PURE__ */ Function.dual((args) => isSpec(args[0]), <S>(spec: Spec<S>, radius: number, options: SnapOptions = {}): Piped<S> =>
  make({ _tag: "Snap", spec, radius, transition: transitionOf(options.transition ?? false), chain: options.chain ?? false }))

type ChainingOptions = Readonly<{ part?: string | undefined; transition?: Transition | boolean | undefined }>

/**
 * The drag started again from each state it reaches, so a change it makes is the start of the next step's. Dragology's `withChaining`.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const chaining: {
  (options?: ChainingOptions): <S>(spec: Spec<S>) => Piped<S>
  <S>(spec: Spec<S>, options?: ChainingOptions): Piped<S>
} = /* @__PURE__ */ Function.dual((args) => isSpec(args[0]), <S>(spec: Spec<S>, options: ChainingOptions = {}): Piped<S> =>
  make({ _tag: "Chaining", spec, part: options.part, transition: transitionOf(options.transition ?? true) }))

/**
 * A release drops this state, or this change of the state the spec would drop.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const onDrop: {
  <S>(drop: S | ((state: S) => S)): (spec: Spec<S>) => Piped<S>
  <S>(spec: Spec<S>, drop: S | ((state: S) => S)): Piped<S>
} = /* @__PURE__ */ Function.dual(2, <S>(spec: Spec<S>, drop: S | ((state: S) => S)): Piped<S> => make({ _tag: "OnDrop", spec, drop }))

/**
 * Every step's state changed before it's shown, such as a chain's links pulled after the one held.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const during: {
  <S>(change: (state: S) => S): (spec: Spec<S>) => Piped<S>
  <S>(spec: Spec<S>, change: (state: S) => S): Piped<S>
} = /* @__PURE__ */ Function.dual(2, <S>(spec: Spec<S>, change: (state: S) => S): Piped<S> => make({ _tag: "During", spec, change }))

/**
 * The motion when the drag changes branch.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const branchTransition: {
  (transition: Transition | boolean): <S>(spec: Spec<S>) => Piped<S>
  <S>(spec: Spec<S>, transition: Transition | boolean): Piped<S>
} = /* @__PURE__ */ Function.dual(2, <S>(spec: Spec<S>, transition: Transition | boolean): Piped<S> =>
  make({ _tag: "BranchTransition", spec, transition: transitionOf(transition) }))

/**
 * The motion from the last preview to the state a release drops.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const dropTransition: {
  (transition: Transition | boolean): <S>(spec: Spec<S>) => Piped<S>
  <S>(spec: Spec<S>, transition: Transition | boolean): Piped<S>
} = /* @__PURE__ */ Function.dual(2, <S>(spec: Spec<S>, transition: Transition | boolean): Piped<S> =>
  make({ _tag: "DropTransition", spec, transition: transitionOf(transition) }))

const specOf = <S>(value: Spec<S> | S): Spec<S> => (isSpec<S>(value) ? value : fixed(value))

const transitionOf = (value: Transition | boolean): Transition | false => (value === true ? TRANSITION : value === false ? false : value)

// ---------------------------------------------------------------------------------------------- constraints

/**
 * `a` at or under `b`.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const lessThan = (a: number, b: number): ReadonlyArray<number> => [a - b]

/**
 * `a` at or over `b`.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const moreThan = (a: number, b: number): ReadonlyArray<number> => [b - a]

/**
 * `a` and `b` the same.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const equal = (a: number, b: number): ReadonlyArray<number> => [a - b, b - a]

/**
 * Each number at or over the one before it.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const inOrder = (values: ReadonlyArray<number>): ReadonlyArray<number> =>
  values.slice(1).map((value, index) => (values[index] ?? 0) - value)

/**
 * Every constraint at once.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const and = (...constraints: ReadonlyArray<ReadonlyArray<number>>): ReadonlyArray<number> => constraints.flat()

// ---------------------------------------------------------------------------------------------- reading a state

// NOTE: caches by the draw and the state object. A spec is made again from the same state objects while a drag
// runs, so a state's picture, its place and its check are each found once. No caller can tell: each is what the
// draw, the place or the check gives that state.
const drawings = new WeakMap<object, WeakMap<object, Picture>>()
const checks = new WeakMap<object, WeakMap<object, boolean>>()
const places = new WeakMap<object, WeakMap<object, Map<string, Mark.Mark | null>>>()

const kept = <V>(cache: WeakMap<object, WeakMap<object, V>>, fn: object, state: unknown, make: () => V): V => {
  if (state === null || typeof state !== "object") return make()
  let byState = cache.get(fn)
  if (byState === undefined) {
    byState = new WeakMap()
    cache.set(fn, byState)
  }
  const known = byState.get(state)
  if (known !== undefined) return known
  const made = make()
  byState.set(state, made)
  return made
}

/**
 * The state's picture, drawn once.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const drawOf = <S>(context: Context<S>, state: S): Picture => kept(drawings, context.draw, state, () => context.draw(state))

const passes = <S>(context: Context<S>, state: S): boolean => {
  const check = context.check
  return check === undefined ? true : kept(checks, check, state, () => check(state))
}

const isPartOf = (part: string) => (mark: Mark.Mark): boolean => mark.id === part || mark.id.startsWith(`${part}:`)

/**
 * The held mark as a state places it: where the context's place puts it, for a part it places in the start, and
 * where the state's drawing does for any other, as a line a place doesn't run.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const markOf = <S>(context: Context<S>, state: S, part: string = context.part): Mark.Mark | undefined => {
  const place = context.place
  const fn: object = place ?? context.draw
  const byPart = kept(places, fn, state, () => new Map<string, Mark.Mark | null>())
  const known = byPart.get(part)
  if (known !== undefined) return known ?? undefined
  const found = place === undefined ? PictureOps.find(drawOf(context, state), part) : placedOrDrawn(context, place, state, part)
  byPart.set(part, found ?? null)
  return found
}

const startPlaced = new WeakMap<object, WeakMap<object, Map<string, boolean>>>()

/**
 * A part the start's placement holds as the state places it, none where it isn't in it, as in a state its type
 * draws empty; any other as the state's drawing has it, with no state placed.
 */
const placedOrDrawn = <S>(context: Context<S>, place: (state: S, part: string) => Mark.Mark | undefined, state: S, part: string): Mark.Mark | undefined => {
  const byPart = kept(startPlaced, place, context.start, () => new Map<string, boolean>())
  let ok = byPart.get(part)
  if (ok === undefined) byPart.set(part, (ok = place(context.start, part) !== undefined))
  return ok ? place(state, part) : PictureOps.find(drawOf(context, state), part)
}

/**
 * Where a mark puts a point held at these fractions of its own box.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const grabIn: {
  (anchor: Point): (mark: Mark.Mark) => Point
  (mark: Mark.Mark, anchor: Point): Point
} = Goal.pointIn

const unturn = (point: Point, turn: Mark.Turn): Point => {
  const radians = (-turn.angle * Math.PI) / 180
  const dx = point.x - turn.x
  const dy = point.y - turn.y
  return { x: turn.x + dx * Math.cos(radians) - dy * Math.sin(radians), y: turn.y + dx * Math.sin(radians) + dy * Math.cos(radians) }
}

/**
 * The fractions of a mark's own box a point on the page is at: the anchor of a press there.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const anchorOf: {
  (point: Point): (mark: Mark.Mark) => Point
  (mark: Mark.Mark, point: Point): Point
} = /* @__PURE__ */ Function.dual(2, (mark: Mark.Mark, point: Point): Point => {
  const turned = mark.turn === undefined ? point : unturn(point, mark.turn)
  const local = mark.scale === undefined || mark.scale.by === 0
    ? turned
    : { x: mark.scale.x + (turned.x - mark.scale.x) / mark.scale.by, y: mark.scale.y + (turned.y - mark.scale.y) / mark.scale.by }
  const box = Mark.shapeBox(mark.shape)
  return { x: box.width === 0 ? 0.5 : (local.x - box.x) / box.width, y: box.height === 0 ? 0.5 : (local.y - box.y) / box.height }
})

/**
 * Where a state puts the grabbed point, or undefined where the held mark isn't in it.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const grabOf = <S>(context: Context<S>, state: S, part: string = context.part): Point | undefined => {
  const mark = markOf(context, state, part)
  return mark === undefined ? undefined : grabIn(mark, context.anchor)
}

const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y)

/** A drag's gap: its one goal, the grab on the pointer, read as `Goal.reach` reads it. */
const gapOf = distance

/** What no goals score: nothing read, nothing missed. */
const UNREAD: Goal.Score = { readings: [], miss: 0, error: 0, score: 0 }

/** The context's goals read off a state's drawing and weighed as one; with no goals, nothing to read, so no drawing. */
const scoreIn = <S>(context: Context<S>, state: S): Goal.Score => {
  const goals = context.goals ?? []
  if (goals.length === 0) return UNREAD
  const picture = drawOf(context, state)
  return Goal.scoreOf(goals, picture, context.room ?? picture)
}

/** Where a state puts the grab, where there is a pointer for it to be measured to. */
const grabAt = <S>(context: Context<S>, state: S, pointer: Point | undefined): Point | undefined => (pointer === undefined ? undefined : grabOf(context, state))

/**
 * A state's gap: how far the grab is from the pointer, or, with no pointer, the score of the goals read off its
 * drawing. A state that fails the page's check is out of reach either way.
 */
const gapAt = <S>(context: Context<S>, state: S, grab: Point | undefined, pointer: Point | undefined, isChecked = true): number => {
  if (pointer !== undefined) return grab === undefined || (isChecked && !passes(context, state)) ? Infinity : gapOf(grab, pointer)
  return isChecked && !passes(context, state) ? Infinity : scoreIn(context, state).score
}

/**
 * How a search with no pointer runs: it stops with the goals' residuals within 0.05 px in all, or after 24 steps; it
 * keeps any try that lands nearer; and it takes each slope from its first two tries, since a goal read off a touch has
 * corners where no length makes them agree.
 */
const SEARCH = { near: 0.05, steps: 24, strict: false, nudges: 0 } as const

const listOf = (point: Point | undefined): ReadonlyArray<number> | undefined => (point === undefined ? undefined : [point.x, point.y])

// ---------------------------------------------------------------------------------------------- a step

type Out<S> = Omit<Step<S>, "memory">

/** A state of a closest while a step runs: its result, made when first asked for, and whether the page's check has failed it. */
type Cell<S> = { readonly child: Spec<S>; readonly index: number; result: Out<S> | undefined; isFailed: boolean }

type Env<S> = Readonly<{
  /** Where the pointer is, or none where a moment is solved for its goals alone. */
  pointer: Point | undefined
  read: (path: string) => Slot | undefined
  write: (path: string, slot: Slot) => void
  current: () => Memory
  /** Where a traced step writes each part of the spec it ran, innermost last. Undefined when no one asked. */
  trace?: Array<Frame<S>> | undefined
  /** A closest runs its fixed states unchecked, and checks only the one that would win. */
  lazy?: boolean | undefined
}>

/**
 * One part of a spec as a step ran it: what it is, what it found, and what it chose among its own parts.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Trace<S> = Readonly<{
  tag: Tag
  /** Where it sits in the spec's tree, as Memory keys it. A wrapper shares its inner spec's. */
  path: string
  /** What it is in a few words, such as "closest" or "vary value". */
  label: string
  gap: number
  grab: Point | undefined
  drop: S
  /** The branch its result takes, as Step's path. */
  branch: string
  /** A closest's winner: the path of the part that won. */
  won?: string | undefined
  /** A between's blend: each part's path and its weight. */
  weights?: ReadonlyArray<readonly [path: string, weight: number]> | undefined
  /** A whenFar's side. */
  side?: "near" | "far" | undefined
  children: ReadonlyArray<Trace<S>>
}>

type Frame<S> = {
  tag: Tag
  path: string
  label: string
  gap: number
  grab: Point | undefined
  drop: S
  branch: string
  won?: string | undefined
  weights?: ReadonlyArray<readonly [string, number]> | undefined
  side?: "near" | "far" | undefined
  children: Array<Frame<S>>
}

/** Notes what the part of the spec now running chose, when the step is traced. */
const note = <S>(env: Env<S>, choice: Partial<Pick<Frame<S>, "won" | "weights" | "side">>): void => {
  const top = env.trace?.[env.trace.length - 1]
  if (top !== undefined) Object.assign(top, choice)
}

/**
 * A spec's own words, without its parts.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const labelOf = <S>(spec: Spec<S>): string => {
  switch (spec._tag) {
    case "Fixed": return "fixed"
    case "Vary": return `vary ${spec.label}`
    case "DropTarget": return `drop on ${spec.target}`
    case "Closest": return spec.stickiness > 0 || spec.lockPast !== undefined
      ? `closest${spec.stickiness > 0 ? `, sticks ${spec.stickiness}` : ""}${spec.lockPast === undefined ? "" : `, locks past ${spec.lockPast}`}`
      : "closest"
    case "Between": return spec.weights !== undefined ? `between, weights ${spec.weights.join(", ")}` : spec.sharpness === 1 ? "between" : `between, sharpness ${spec.sharpness}`
    case "WhenFar": return spec.gapIn === spec.gapOut ? `when far, past ${spec.gapOut}` : `when far, past ${spec.gapOut}, back in ${spec.gapIn}`
    case "Follow": return `follow ${spec.part}`
    case "Floating": return spec.ghost === undefined ? "floating" : "floating, ghost"
    case "Snap": return `snap within ${spec.radius}${spec.chain ? ", chain" : ""}`
    case "Chaining": return "chaining"
    case "OnDrop": return "on drop"
    case "During": return "during"
    case "BranchTransition": return spec.transition === false ? "no branch motion" : `branch motion ${spec.transition.duration} ms`
    case "DropTransition": return spec.transition === false ? "no drop motion" : `drop motion ${spec.transition.duration} ms`
  }
}

const pointOf = (slot: Slot | undefined): Point | undefined | null => {
  if (slot === undefined) return undefined
  if (slot["none"] === true) return null
  const x = slot["x"]
  const y = slot["y"]
  return typeof x === "number" && typeof y === "number" ? { x, y } : undefined
}

/** The point a fixed state puts the grab at, found once and remembered. */
const targetOf = <S>(context: Context<S>, state: S, path: string, env: Env<S>): Point | undefined => {
  const known = pointOf(env.read(path))
  if (known !== undefined) return known ?? undefined
  const found = grabOf(context, state)
  env.write(path, found === undefined ? { none: true } : { x: found.x, y: found.y })
  return found
}

const stateStep = <S>(context: Context<S>, state: S, path: string, grab: Point | undefined, pointer: Point | undefined, isChecked = true): Out<S> => ({
  preview: () => drawOf(context, state),
  drop: state,
  gap: gapAt(context, state, grab, pointer, isChecked),
  grab,
  path,
  part: context.part
})

/** What a part with nothing in reach gives: the start, out of reach. */
const noneStep = <S>(context: Context<S>, path: string, pointer: Point | undefined): Out<S> => ({
  preview: () => drawOf(context, context.start),
  drop: context.start,
  gap: Infinity,
  grab: grabAt(context, context.start, pointer),
  path: `${path}/none`,
  part: context.part
})

const isNumbers = (value: Slot[string] | undefined): value is ReadonlyArray<number> => Array.isArray(value)

const isUpdater = <S>(value: S | ((state: S) => S)): value is (state: S) => S => typeof value === "function"

const run = <S>(spec: Spec<S>, context: Context<S>, path: string, env: Env<S>): Out<S> => {
  const trace = env.trace
  if (trace === undefined) return runNode(spec, context, path, env)
  const frame: Frame<S> = { tag: spec._tag, path, label: labelOf(spec), gap: Infinity, grab: undefined, drop: context.start, branch: "", children: [] }
  trace[trace.length - 1]?.children.push(frame)
  trace.push(frame)
  try {
    const out = runNode(spec, context, path, env)
    frame.gap = out.gap
    frame.grab = out.grab
    frame.drop = out.drop
    frame.branch = out.path
    return out
  } finally {
    // The root stays, so the caller can read it.
    if (trace.length > 1) trace.pop()
  }
}

const runVary = <S>(spec: Extract<Spec<S>, { readonly _tag: "Vary" }>, context: Context<S>, path: string, env: Env<S>): Out<S> => {
  const pointer = env.pointer
  const remembered = env.read(path)?.["params"]
  const start = isNumbers(remembered) && remembered.length === spec.params.length ? remembered : spec.params
  // Each try's state, by the numbers it was made from, so the one kept is the one drawn and isn't drawn again.
  const made = new Map<ReadonlyArray<number>, S>()
  const stateOf = (params: ReadonlyArray<number>): S => {
    const known = made.get(params)
    if (known !== undefined) return known
    const state = spec.make(params)
    made.set(params, state)
    return state
  }
  const pinned = spec.pin === undefined ? undefined : spec.pin(spec.make(spec.params))
  const constraint = spec.constraint
  const pin = spec.pin
  const constraints = constraint === undefined && pin === undefined
    ? undefined
    : (params: ReadonlyArray<number>): ReadonlyArray<number> => {
      const state = stateOf(params)
      const own = constraint === undefined ? [] : constraint(state)
      const held = pin === undefined || pinned === undefined ? [] : pin(state).flatMap((value, index) => equal(value, pinned[index] ?? 0))
      return [...own, ...held]
    }
  // The context's goals give residuals, each wanting zero, read off the state's drawing.
  const goals = context.goals ?? []
  const zeros = goals.flatMap((goal) => Array.from({ length: Goal.countOf(goal) }, () => 0))
  const residualsAt = (state: S): ReadonlyArray<number> | undefined => {
    const picture = drawOf(context, state)
    return Goal.residualsOf(goals, picture, context.room ?? picture)
  }
  if (pointer === undefined) {
    // With no pointer the goals are all the solver moves toward.
    const answer = Solve.solve({ at: (params) => residualsAt(stateOf(params)), target: zeros, constraints }, start, SEARCH)
    env.write(path, { params: answer.params })
    return stateStep(context, stateOf(answer.params), `${path}/vary`, undefined, undefined)
  }
  // The grabbed point is the list the solver moves, two numbers, and the pointer the list it should be, with the
  // goals' residuals after them.
  const at = goals.length === 0
    ? (params: ReadonlyArray<number>) => listOf(grabOf(context, stateOf(params)))
    : (params: ReadonlyArray<number>) => {
      const state = stateOf(params)
      const grab = grabOf(context, state)
      if (grab === undefined) return undefined
      const residuals = residualsAt(state)
      return residuals === undefined ? undefined : [grab.x, grab.y, ...residuals]
    }
  const answer = Solve.solve({ at, target: [pointer.x, pointer.y, ...zeros], constraints }, start)
  env.write(path, { params: answer.params })
  const state = stateOf(answer.params)
  const grab = answer.point === undefined ? undefined : { x: answer.point[0] ?? 0, y: answer.point[1] ?? 0 }
  return {
    preview: () => drawOf(context, state),
    drop: state,
    gap: gapAt(context, state, grab, pointer),
    grab,
    path: `${path}/vary`,
    part: context.part
  }
}

const runDropTarget = <S>(spec: Extract<Spec<S>, { readonly _tag: "DropTarget" }>, context: Context<S>, path: string, env: Env<S>): Out<S> => {
  const pointer = env.pointer
  // With no pointer to be inside it, a drop target is its state, weighed by the goals.
  if (pointer === undefined) return stateStep(context, spec.state, `${path}/drop`, undefined, undefined)
  const slot = env.read(path)
  const [x, y, width, height] = [slot?.["x"], slot?.["y"], slot?.["width"], slot?.["height"]]
  let box: Box | undefined
  if (typeof x === "number" && typeof y === "number" && typeof width === "number" && typeof height === "number") {
    box = { x, y, width, height }
  } else {
    const mark = PictureOps.find(drawOf(context, spec.boundsFrom ?? spec.state), spec.target)
    box = mark === undefined ? undefined : Mark.bounds(mark)
    env.write(path, box === undefined ? { none: true } : { ...box })
  }
  const isInside = box !== undefined && Mark.contains(box, pointer) && passes(context, spec.state)
  return {
    preview: () => drawOf(context, spec.state),
    drop: spec.state,
    gap: isInside ? 0 : Infinity,
    // Found only for the target the pointer is in: the others are out of reach whatever their grab.
    grab: isInside ? grabOf(context, spec.state) : undefined,
    path: `${path}/drop`,
    part: context.part
  }
}

const closestCoords = new WeakMap<object, Readonly<{ mem: Memory; path: string; coords: Array<number> }>>()

const allFixed = <S>(specs: ReadonlyArray<Spec<S>>): specs is ReadonlyArray<Extract<Spec<S>, { readonly _tag: "Fixed" }>> =>
  specs.every((s) => s._tag === "Fixed")

const runClosestFast = <S>(
  spec: Extract<Spec<S>, { readonly _tag: "Closest" }>,
  fixedSpecs: ReadonlyArray<Extract<Spec<S>, { readonly _tag: "Fixed" }>>,
  context: Context<S>,
  path: string,
  env: Env<S>,
  pointer: Point
): Out<S> => {
  const n = fixedSpecs.length
  const hit = closestCoords.get(spec)
  let coords: Array<number>
  if (hit !== undefined && hit.mem === env.current() && hit.path === path) coords = hit.coords
  else {
    coords = []
    for (let i = 0; i < n; i++) {
      const child = fixedSpecs[i]
      const pt = child === undefined ? undefined : targetOf(context, child.state, `${path}/${i}`, env)
      coords.push(pt?.x ?? NaN, pt?.y ?? NaN)
    }
  }
  const last = env.read(path)?.["last"]
  let failed: Array<boolean> | undefined
  let bestIdx = -1
  while (bestIdx < 0) {
    let score = Infinity
    let found = -1
    for (let i = 0; i < n; i++) {
      if (failed?.[i] === true) continue
      const gx = coords[i * 2] ?? NaN
      if (gx !== gx) continue
      const gap = Math.hypot(gx - pointer.x, (coords[i * 2 + 1] ?? 0) - pointer.y) - (i === last ? spec.stickiness : 0)
      if (gap < score) { score = gap; found = i }
    }
    if (found < 0) break
    const child = fixedSpecs[found]
    if (child !== undefined && !passes(context, child.state)) { (failed ??= [])[found] = true; continue }
    bestIdx = found
  }
  const w = bestIdx >= 0 ? bestIdx : 0
  env.write(path, { last: bestIdx, locked: -1 })
  const mem = env.current()
  if (hit?.mem !== mem || hit.path !== path) closestCoords.set(spec, { mem, path, coords })
  const state = fixedSpecs[w]?.state ?? context.start
  const gx = coords[w * 2] ?? NaN
  const gy = coords[w * 2 + 1] ?? NaN
  const grab = gx === gx ? { x: gx, y: gy } : undefined
  const out = stateStep(context, state, `${path}/${w}/fixed`, grab, pointer, false)
  return bestIdx < 0 ? { ...out, gap: Infinity } : out
}

const runClosest = <S>(spec: Extract<Spec<S>, { readonly _tag: "Closest" }>, context: Context<S>, path: string, env: Env<S>): Out<S> => {
  const pointer = env.pointer
  if (spec.specs.length === 0) return noneStep(context, path, pointer)
  if (env.trace === undefined && pointer !== undefined && spec.lockPast === undefined && allFixed(spec.specs)) {
    return runClosestFast(spec, spec.specs, context, path, env, pointer)
  }
  const cells = spec.specs.map((child, index): Cell<S> => ({ child, index, result: undefined, isFailed: false }))
  const [first] = cells
  if (first === undefined) return noneStep(context, path, pointer)
  // NOTE: a closest's fixed states are run unchecked, and only the one that would win is checked, again until
  // one passes: a failing state still never wins, and a drag over a hundred states checks one or two of them.
  const lazyEnv: Env<S> = { ...env, lazy: true }
  const resultOf = (cell: Cell<S>): Out<S> => (cell.result ??= run(cell.child, context, `${path}/${cell.index}`, cell.child._tag === "Fixed" ? lazyEnv : env))
  const fails = (cell: Cell<S>): boolean => {
    if (cell.child._tag !== "Fixed" || passes(context, resultOf(cell).drop)) return false
    cell.isFailed = true
    return true
  }
  const slot = env.read(path)
  const lastIndex = slot?.["last"]
  const lockedIndex = slot?.["locked"]
  // A remembered index that names no state finds no cell.
  const last = typeof lastIndex === "number" ? cells[lastIndex] : undefined
  let locked = typeof lockedIndex === "number" ? cells[lockedIndex] : undefined
  const lockPast = spec.lockPast
  // Where the start puts the grab, which a winner is held for carrying it past.
  const home = lockPast === undefined ? undefined : grabAt(context, context.start, pointer)
  const isPast = (result: Out<S>): boolean =>
    home !== undefined && lockPast !== undefined && (result.grab === undefined || distance(result.grab, home) > lockPast)
  if (locked !== undefined && (!isPast(resultOf(locked)) || fails(locked))) locked = undefined
  let best = locked
  while (best === undefined) {
    let score = Infinity
    let found: Cell<S> | undefined
    for (const cell of cells) {
      if (cell.isFailed) continue
      const value = resultOf(cell).gap - (cell === last ? spec.stickiness : 0)
      if (value < score) {
        found = cell
        score = value
      }
    }
    if (found === undefined) break
    if (fails(found)) continue
    best = found
    if (isPast(resultOf(best))) locked = best
  }
  // With nothing in reach the first state's result is given, out of reach.
  const winner = best ?? first
  env.write(path, { last: best?.index ?? -1, locked: locked?.index ?? -1 })
  const won = best === undefined ? { ...resultOf(winner), gap: Infinity } : resultOf(winner)
  note(env, { won: `${path}/${winner.index}` })
  return won
}

const runBetween = <S>(spec: Extract<Spec<S>, { readonly _tag: "Between" }>, context: Context<S>, path: string, env: Env<S>): Out<S> => {
  const pointer = env.pointer
  if (spec.weights !== undefined) {
    // A blend of many as a fold of blends of two: each next state weighed against all before it.
    const weights = spec.weights
    const mix = context.mix ?? Pointer.lerp
    const blended = spec.specs.reduce<Readonly<{ state: S | undefined; seen: number }>>((sum, child, index) => {
      const state = run(child, context, `${path}/${index}`, env).drop
      const weight = weights[index] ?? 0
      const seen = sum.seen + weight
      return { state: sum.state === undefined ? state : seen > 0 ? mix(sum.state, state, weight / seen) : sum.state, seen }
    }, { state: undefined, seen: 0 })
    const state = blended.state ?? context.start
    return stateStep(context, state, `${path}/between`, grabAt(context, state, pointer), pointer)
  }
  // A blend by where the pointer is reaches nothing without one.
  if (pointer === undefined) return noneStep(context, path, undefined)
  // The states it can use, each with the point it puts the grab at.
  const usable = spec.specs.flatMap((child, index) => {
    const result = run(child, context, `${path}/${index}`, env)
    return result.grab !== undefined && passes(context, result.drop) ? [{ index, result, grab: result.grab }] : []
  })
  const [first] = usable
  if (first === undefined) return noneStep(context, path, pointer)
  const located = Delaunay.locate(triangulated(spec, usable.map(({ grab }) => grab)), pointer)
  // NOTE: a triangulation names a point by its place among those it was given, so the state is looked up again.
  let weights = located.weights.flatMap(([at, weight]) => {
    const item = usable[at]
    return item === undefined ? [] : [{ ...item, weight }]
  })
  if (spec.sharpness !== 1) {
    // Each weight is raised as a share of the heaviest, which stays 1 at any sharpness, so the sum is never
    // zero where a high sharpness raises every weight to a number too small to hold.
    const most = Math.max(...weights.map(({ weight }) => weight))
    const raised = weights.map((each) => ({ ...each, weight: each.weight === most ? 1 : Math.pow(each.weight / most, spec.sharpness) }))
    const total = raised.reduce((sum, { weight }) => sum + weight, 0)
    weights = raised.map((each) => ({ ...each, weight: each.weight / total }))
  }
  const nearest = usable.reduce((best, each) => (distance(each.grab, pointer) < distance(best.grab, pointer) ? each : best), first)
  const grab = weights.reduce((sum, each) => ({ x: sum.x + each.grab.x * each.weight, y: sum.y + each.grab.y * each.weight }), { x: 0, y: 0 })
  note(env, { weights: weights.map(({ index, weight }) => [`${path}/${index}`, weight] as const) })
  let shown: Picture | undefined
  return {
    preview: () => (shown ??= PictureOps.blend(weights.map(({ result }) => result.preview()), weights.map(({ weight }) => weight))),
    drop: nearest.result.drop,
    gap: located.distance,
    grab,
    path: `${path}/between`,
    part: context.part
  }
}

const runNode = <S>(spec: Spec<S>, context: Context<S>, path: string, env: Env<S>): Out<S> => {
  const pointer = env.pointer
  switch (spec._tag) {
    case "Fixed":
      return stateStep(context, spec.state, `${path}/fixed`, pointer === undefined ? undefined : targetOf(context, spec.state, path, env), pointer, env.lazy !== true)
    case "Vary":
      return runVary(spec, context, path, env)
    case "DropTarget":
      return runDropTarget(spec, context, path, env)
    case "Closest":
      return runClosest(spec, context, path, env)
    case "Between":
      return runBetween(spec, context, path, env)
    case "WhenFar": {
      const slot = env.read(path)
      const wasNear = slot?.["near"] !== false
      const near = run(spec.near, context, `${path}/near`, env)
      // With no pointer, how far the near state misses the goals past their limits.
      const gap = pointer !== undefined || !Number.isFinite(near.gap) ? near.gap : scoreIn(context, near.drop).miss
      const isNear = gap <= (wasNear ? spec.gapOut : spec.gapIn)
      env.write(path, { near: isNear })
      note(env, { side: isNear ? "near" : "far" })
      return isNear ? near : run(spec.far, context, `${path}/far`, env)
    }
    case "Follow": {
      const inner = spec.spec ?? context.drag?.(spec.state, spec.part)
      const followed: Context<S> = { ...context, start: spec.state, part: spec.part }
      return inner === undefined
        ? stateStep(followed, spec.state, `${path}/follow`, grabAt(followed, spec.state, pointer), pointer)
        : run(inner, followed, `${path}/follow`, env)
    }
    case "Floating": {
      const inner = run(spec.spec, context, path, env)
      if (pointer === undefined) return inner
      const from = inner.grab
      let target = pointer
      if (from !== undefined && spec.tether !== undefined) {
        const gap = distance(pointer, from)
        if (gap > 1e-6) {
          const along = spec.tether(gap) / gap
          target = { x: from.x + (pointer.x - from.x) * along, y: from.y + (pointer.y - from.y) * along }
        }
      }
      const ghost = spec.ghost
      let shown: Picture | undefined
      return {
        ...inner,
        preview: () => (shown ??= floated(context, inner.preview(), target, ghost)),
        grab: target,
        floating: true
      }
    }
    case "Snap": {
      const inner = run(spec.spec, context, path, env)
      const dropAt = grabOf(context, inner.drop)
      const isSnapped = inner.grab !== undefined && dropAt !== undefined && distance(inner.grab, dropAt) <= spec.radius
      return {
        ...inner,
        preview: isSnapped ? () => drawOf(context, inner.drop) : inner.preview,
        grab: isSnapped ? dropAt : inner.grab,
        path: spec.transition === false ? inner.path : `${inner.path}/${isSnapped ? "snapped" : "free"}`,
        branchTransition: spec.transition === false ? inner.branchTransition : spec.transition,
        chain: spec.chain && isSnapped ? { transition: spec.transition } : inner.chain,
        floating: isSnapped ? false : inner.floating
      }
    }
    case "Chaining": {
      const inner = run(spec.spec, context, path, env)
      return { ...inner, chain: inner.chain ?? { part: spec.part, transition: spec.transition } }
    }
    case "OnDrop": {
      const inner = run(spec.spec, context, path, env)
      const drop = isUpdater(spec.drop) ? spec.drop(inner.drop) : spec.drop
      return { ...inner, drop }
    }
    case "During": {
      const inner = run(spec.spec, context, path, env)
      const changed = spec.change(inner.drop)
      const grab = grabAt(context, changed, pointer)
      return { ...inner, preview: () => drawOf(context, changed), drop: changed, grab, gap: gapAt(context, changed, grab, pointer) }
    }
    case "BranchTransition":
      return { ...run(spec.spec, context, path, env), branchTransition: spec.transition }
    case "DropTransition":
      return { ...run(spec.spec, context, path, env), dropTransition: spec.transition }
  }
}

// NOTE: a between of fixed states triangulates the same points every step, so the triangulation is kept by the
// spec, with the points it was of. No caller can tell: a step whose points differ, as another draw gives them,
// triangulates them afresh.
const triangulations = new WeakMap<object, Readonly<{ key: string; triangulation: Delaunay.Triangulation }>>()

const triangulated = (spec: object, points: ReadonlyArray<Point>): Delaunay.Triangulation => {
  const key = points.map((point) => `${point.x},${point.y}`).join(";")
  const known = triangulations.get(spec)
  if (known !== undefined && known.key === key) return known.triangulation
  const triangulation = Delaunay.make(points)
  triangulations.set(spec, { key, triangulation })
  return triangulation
}

/** The preview with the held mark and its parts lifted out and drawn at the pointer, and a ghost left where they were. */
const floated = <S>(context: Context<S>, picture: Picture, target: Point, ghost: number | undefined): Picture => {
  const isPart = isPartOf(context.part)
  let parts = picture.marks.filter(isPart)
  let from = parts.find((mark) => mark.id === context.part)
  if (from === undefined) {
    // The state shown has no such mark, as a follow's first step may not: float the one the drag started with.
    parts = drawOf(context, context.start).marks.filter(isPart)
    from = parts.find((mark) => mark.id === context.part)
  }
  if (from === undefined) return picture
  const at = grabIn(from, context.anchor)
  const dx = target.x - at.x
  const dy = target.y - at.y
  const rest = picture.marks.filter((mark) => !isPart(mark))
  const ghosts = ghost === undefined
    ? []
    : picture.marks.filter(isPart).map((mark): Mark.Mark => ({ ...Mark.fade(mark, ghost), id: `ghost:${mark.id}`, press: false }))
  return { ...picture, marks: [...rest, ...ghosts, ...parts.map((mark) => Mark.move(mark, dx, dy))] }
}

const sameSlot = (a: Slot | undefined, b: Slot): boolean => {
  if (a === undefined) return false
  let na = 0
  for (const k in a) { if (a[k] !== b[k]) return false; na++ }
  for (const _ in b) na--
  return na === 0
}

const envOf = <S>(memory: Memory, pointer: Point | undefined, trace?: Array<Frame<S>>): Readonly<{ env: Env<S>; finish: () => Memory }> => {
  let out: Record<string, Slot> | undefined
  const current = (): Memory => out ?? memory
  return {
    env: {
      pointer,
      read: (path) => (out ?? memory)[path],
      write: (path, slot) => {
        if (sameSlot((out ?? memory)[path], slot)) return
        ;(out ??= { ...memory })[path] = slot
      },
      current,
      trace
    },
    finish: current
  }
}

/**
 * Where a spec sits in a larger one, for `step`, `trace` and `solve`. `path` starts the keys of what the spec
 * remembers, as a key of a score's act does (`/0/keys/2`), so a drag can carry on from a key's memory: given that
 * key's path, each part of the spec reads what the key's solve left for it. It is `""` when not given.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type StepOptions = Readonly<{ path?: string | undefined }>

/**
 * One step of a drag: the spec run with the pointer where it is, from what the drag remembered. A drop no state
 * reaches, or one that fails the context's check, is the start: the state as it stands is always a candidate.
 * `options.path` says where the spec sits in a larger one, as `StepOptions` says.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const step = <S>(spec: Spec<S>, context: Context<S>, memory: Memory, pointer: Point, options: StepOptions = {}): Step<S> =>
  stepIn(spec, context, memory, pointer, options.path ?? "", undefined)

const stepIn = <S>(spec: Spec<S>, context: Context<S>, memory: Memory, pointer: Point, path: string, trace: Array<Frame<S>> | undefined): Step<S> => {
  const { env, finish } = envOf<S>(memory, pointer, trace)
  const result = run(spec, context, path, env)
  const failed = !Number.isFinite(result.gap) || !passes(context, result.drop)
  const step: Out<S> = failed ? stateStep(context, context.start, "/start", grabOf(context, context.start), pointer) : result
  const out = finish()
  const goals = context.goals
  if (goals === undefined || goals.length === 0) return { ...step, memory: out }
  const picture = drawOf(context, step.drop)
  return { ...step, readings: Goal.read(goals, picture, context.room ?? picture), memory: out }
}

/**
 * A step with what each part of the spec found on the way: the gaps a closest weighed and which won, a between's
 * weights, a whenFar's side. What the three views of a running drag read. The step is the same as `step`'s.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const trace = <S>(spec: Spec<S>, context: Context<S>, memory: Memory, pointer: Point, options: StepOptions = {}): Readonly<{ step: Step<S>; tree: Trace<S> }> => {
  const frames: Array<Frame<S>> = []
  const path = options.path ?? ""
  const result = stepIn(spec, context, memory, pointer, path, frames)
  const root: Trace<S> = frames[0] ?? { tag: spec._tag, path, label: labelOf(spec), gap: result.gap, grab: result.grab, drop: result.drop, branch: result.path, children: [] }
  return { step: result, tree: root }
}

/**
 * A spec solved: the state it keeps, the context's goals read off its drawing and weighed (`readings`, `miss` and
 * `error`, as `Goal.scoreOf` gives them), its gap, the branch of the spec it took, and what it remembers after.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Solved<S> = Readonly<{ state: S; readings: ReadonlyArray<Goal.Reading>; miss: number; error: number; gap: number; branch: string; memory: Memory }>

/**
 * The one engine with no pointer: the spec's state for the context's goals, from what it remembers, as a moment of a
 * score is solved. It runs the spec as `step` does, but each state is weighed by the goals read off its drawing where
 * a step weighs the grab on the pointer: a vary searches until they're met, a closest keeps the one that meets them
 * best, a whenFar goes far once its near state misses them by its gap. `options.path` is where the spec sits in a
 * larger one, as `StepOptions` says. Unlike `step`, it keeps what it found where nothing is reached, and says so with
 * an infinite gap. With no goals, every state is met as it is, and none is drawn.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const solve = <S>(spec: Spec<S>, context: Context<S>, memory: Memory = {}, options: StepOptions = {}): Solved<S> => {
  const { env, finish } = envOf<S>(memory, undefined)
  const result = run(spec, context, options.path ?? "", env)
  const { readings, miss, error } = scoreIn(context, result.drop)
  return { state: result.drop, readings, miss, error, gap: result.gap, branch: result.path, memory: finish() }
}

/**
 * One part of a spec, with its parts, as the spec says it before any step: what the tree view draws.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Node = Readonly<{ tag: Tag; path: string; label: string; children: ReadonlyArray<Node> }>

/** One child edge of a spec AST, with its path and follow-updated context. */
const childrenOf = <S>(
  node: Spec<S>,
  path: string,
  context: Context<S> | undefined
): ReadonlyArray<Readonly<{ spec: Spec<S>; path: string; context: Context<S> | undefined }>> => {
  switch (node._tag) {
    case "Fixed":
    case "Vary":
    case "DropTarget":
      return []
    case "Closest":
    case "Between":
      return node.specs.map((spec, index) => ({ spec, path: `${path}/${index}`, context }))
    case "WhenFar":
      return [{ spec: node.near, path: `${path}/near`, context }, { spec: node.far, path: `${path}/far`, context }]
    case "Follow": {
      const followed = context === undefined ? undefined : { ...context, start: node.state, part: node.part }
      const spec = node.spec ?? context?.drag?.(node.state, node.part)
      return spec === undefined ? [] : [{ spec, path: `${path}/follow`, context: followed }]
    }
    default:
      return [{ spec: node.spec, path, context }]
  }
}

/**
 * The spec as a tree. A follow that names no spec of its own takes the page's, from the context, where it's given.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const tree = <S>(spec: Spec<S>, context?: Context<S>): Node => {
  const visit = (node: Spec<S>, path: string, inner: Context<S> | undefined): Node => ({
    tag: node._tag,
    path,
    label: labelOf(node),
    children: childrenOf(node, path, inner).map((child) => visit(child.spec, child.path, child.context))
  })
  return visit(spec, "", context)
}

/**
 * What a drag remembers at its press: every target point a fixed state puts the grab at, and every drop target's
 * box, found now so no step finds them. A vary starts from its own numbers.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const start = <S>(spec: Spec<S>, context: Context<S>): Memory => {
  const out: Record<string, Slot> = {}
  const env: Env<S> = { pointer: { x: 0, y: 0 }, read: (path) => out[path], write: (path, slot) => (out[path] = slot), current: () => out }
  const visit = (node: Spec<S>, path: string, inner: Context<S>): void => {
    if (node._tag === "Fixed") targetOf(inner, node.state, path, env)
    else if (node._tag === "DropTarget") run(node, inner, path, env)
    else for (const child of childrenOf(node, path, inner)) visit(child.spec, child.path, child.context ?? inner)
  }
  visit(spec, "", context)
  return out
}

// ---------------------------------------------------------------------------------------------- a held drag

/**
 * A drag under way: its spec, its context and what it remembers.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Held<S> = Readonly<{ spec: Spec<S>; context: Context<S>; memory: Memory }>

/**
 * A press on a part: the spec and its targets.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const press = <S>(spec: Spec<S>, context: Context<S>): Held<S> => ({ spec, context, memory: start(spec, context) })

// NOTE: a state's spec for a part is made once by each page's drag, so a press finds the spec, and the states in
// it, that a preparation placed. Only the last state's specs are kept: a spec holds the states it can drop, and the
// page goes on to hold one of them, so specs kept for each state a page had would keep every state it dropped, from
// a first state its module keeps. A spec is a value, and a press of it twice starts afresh. No caller can tell:
// the spec kept is the one the drag gives for that state and part.
const made = new WeakMap<object, Readonly<{ state: object; byPart: Map<string, unknown> }>>()

const isCachedSpec = <S>(value: unknown): value is Spec<S> =>
  Predicate.isObject(value) && (Object.getPrototypeOf(value) === SpecProto || "_tag" in value)

/**
 * The page's spec for a press on a part of a state, made once for each: what a board presses and prepares.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const specFor = <S>(drag: (state: S, part: string) => Spec<S> | undefined, state: S, part: string): Spec<S> | undefined => {
  if (state === null || typeof state !== "object") return drag(state, part)
  const last = made.get(drag)
  const byPart = last !== undefined && last.state === state ? last.byPart : new Map<string, unknown>()
  if (byPart !== last?.byPart) made.set(drag, { state, byPart })
  if (byPart.has(part)) {
    const known = byPart.get(part)
    if (known === null) return undefined
    if (isCachedSpec<S>(known)) return known
  }
  const spec = drag(state, part)
  byPart.set(part, spec ?? null)
  return spec
}

/**
 * A press's work done before the press, a step of the iterator at a time: each fixed state's mark placed, and each
 * drop target's drawing drawn, where the context places and draws them. A page runs it a slice a frame while the
 * pointer is over a part or the part has the keys' focus, so a press finds its marks placed and only works out
 * where in each the grab is, which needs the press's point. A press before it's done places the rest itself:
 * slower, and no different. The context's anchor is never read.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export function* prepare<S>(spec: Spec<S>, context: Context<S>): Generator<void, void, unknown> {
  const visit = function* (node: Spec<S>, inner: Context<S>): Generator<void, void, unknown> {
    if (node._tag === "Fixed") {
      markOf(inner, node.state)
      yield
    } else if (node._tag === "DropTarget") {
      drawOf(inner, node.boundsFrom ?? node.state)
      yield
    } else for (const child of childrenOf(node, "", inner)) yield* visit(child.spec, child.context ?? inner)
  }
  yield* visit(spec, context)
}

export { same }

/**
 * A move of the pointer: one step, and where the step says to chain and has reached a new state, the drag started
 * again from it, with the chain's spec or the page's spec for the part, and stepped once more there. `before` is
 * what the drag remembered as the step it gives began, so `step` with the held drag's spec and context, `before`
 * and the pointer makes that step again: a board that keeps a drag as plain data finds its drop so.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const move = <S>(held: Held<S>, pointer: Point): Readonly<{ held: Held<S>; step: Step<S>; chained: boolean; before: Memory }> => {
  const first = step(held.spec, held.context, held.memory, pointer)
  const chain = first.chain
  const unchained = { held: { ...held, memory: first.memory }, step: first, chained: false, before: held.memory }
  if (chain === undefined || same(first.drop, held.context.start)) return unchained
  const part = chain.part ?? first.part
  const spec = chain.spec ?? held.context.drag?.(first.drop, part)
  if (spec === undefined) return unchained
  const context: Context<S> = { ...held.context, start: first.drop, part }
  const again = press(spec, context)
  const next = step(again.spec, again.context, again.memory, pointer)
  return { held: { ...again, memory: next.memory }, step: { ...next, branchTransition: chain.transition }, chained: true, before: again.memory }
}

// ---------------------------------------------------------------------------------------------- the keyboard

/**
 * A target a key can walk to: a fixed state's point, by where it sits in the spec.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Target = Readonly<{ path: string; point: Point }>

/**
 * Every target the drag found at its press: each fixed state's point, and the middle of each drop target.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const targets = (memory: Memory): ReadonlyArray<Target> =>
  Object.entries(memory).flatMap(([path, slot]): ReadonlyArray<Target> => {
    const point = pointOf(slot)
    if (point === undefined || point === null) return []
    const width = slot["width"]
    const height = slot["height"]
    return typeof width === "number" && typeof height === "number"
      ? [{ path, point: { x: point.x + width / 2, y: point.y + height / 2 } }]
      : [{ path, point }]
  })

/**
 * A way an arrow key moves the pointer.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Direction = "left" | "right" | "up" | "down"

const VECTORS: Readonly<Record<Direction, Point>> = { left: { x: -1, y: 0 }, right: { x: 1, y: 0 }, up: { x: 0, y: -1 }, down: { x: 0, y: 1 } }

/**
 * How far an arrow moves a vary, and how much further with Shift.
 *
 * @stability stable
 * @category constants
 * @since 0.1.0
 */
export const NUDGE = 8
/**
 * How many times further an arrow moves the pointer with Shift: five, so 40 pixels where there's no target.
 *
 * @stability stable
 * @category constants
 * @since 0.1.0
 */
export const FAR_NUDGE = 5

/**
 * Where an arrow key takes the pointer: to the nearest target that way, within 60 degrees of it, where the drag has
 * targets; else 8 pixels that way from where the grab is, or 40 with Shift, which a vary follows.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const nudge = (memory: Memory, from: Point, direction: Direction, isFar = false): Point => {
  const way = VECTORS[direction]
  let best: Point | undefined
  let bestScore = Infinity
  for (const target of targets(memory)) {
    const dx = target.point.x - from.x
    const dy = target.point.y - from.y
    const length = Math.hypot(dx, dy)
    if (length < 1) continue
    if ((dx * way.x + dy * way.y) / length < 0.5) continue
    // Nearer along the way first, and off it costs double.
    const along = dx * way.x + dy * way.y
    const across = Math.abs(dx * way.y - dy * way.x)
    const score = along + 2 * across
    if (score < bestScore) {
      best = target.point
      bestScore = score
    }
  }
  const by = NUDGE * (isFar ? FAR_NUDGE : 1)
  return best ?? { x: from.x + way.x * by, y: from.y + way.y * by }
}
