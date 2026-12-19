/**
 * How one state becomes another, as `Mix` shares it with its implementation: a state's numbers read off its Schema
 * (`Mixer`), and a join, the Effect that gives the state a share of the way between two keys. `Mix` re-exports them.
 */
import * as Springs from "@effect-diagram/morph/Spring"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Optic from "effect/Optic"
import * as Predicate from "effect/Predicate"
import * as Schema from "effect/Schema"
import * as SchemaAST from "effect/SchemaAST"
import * as Struct from "effect/Struct"
import { curveOf, lerp } from "./curve.ts"
import type * as Motion from "./step.ts"
import { ms } from "./step.ts"

/** Where a join is: the share of its time that has passed, its length, and the velocity it was handed. */
export interface Progress<S> {
  /** The share of the join's time that has passed, 0 to 1. */
  readonly share: number
  /** The join's fitted length. */
  readonly length: Duration.Duration
  /**
   * The velocity carried in from the join before, in the state's own shape: each number of it is how fast that number
   * of the state was changing, a second; all zero after a hold. Only a join that `carries` reads it.
   */
  readonly velocity: S
}

/** How long a key's join takes: its natural length, and how far it may shrink or grow. */
export interface Length {
  readonly natural: Duration.Duration
  readonly min: Duration.Duration
  readonly max: Duration.Duration
  /**
   * True when the key named no length: a move asks the key's join how long it takes. A field, so a copy of the length
   * keeps it.
   */
  readonly unsized?: boolean | undefined
}

/** A moment inside a join: its name, and where it falls as a share of the join's fitted length, between 0 and 1. */
export interface Inner {
  /** What a line names it: `apex`, for a flight's top. */
  readonly name: string
  /** Where it falls, as a share of the join's fitted length: strictly between 0 and 1 to be reported. */
  readonly share: number
}

/**
 * How the key before becomes this one: the state a share of the way between them. An Effect, so a join may read what
 * drawing reads; anyone can write one with the power of the library's own.
 */
export interface Join<S, R = never> {
  readonly at: (from: S, to: S, progress: Progress<S>) => Effect.Effect<S, never, R>
  /** Whether it takes the velocity the join before ended with (a spring does). */
  readonly carries: boolean
  /**
   * How long it takes from one state to another, and how far that may give, when its own workings say: a flight's time
   * in the air, a spring's time to settle. A key that gives no length takes this one when its move is made.
   */
  readonly length?: ((from: S, to: S) => Length) | undefined
  /**
   * Moments inside it, each at a share of the length it is fitted to: a flight's top. A line reports them as it does a
   * key's named moment, and a layer's keys named like them land on them.
   */
  readonly moments?: ((from: S, to: S, length: Duration.Duration) => ReadonlyArray<Inner>) | undefined
}

/** A join that says how long it takes. */
export interface Timed<S, R = never> extends Join<S, R> {
  /** How long it takes from one state to another, and how far that may give. */
  readonly length: (from: S, to: S) => Length
}

/** How a number of a state blends: along the way, the short way round a turn, or a step at the middle. */
export type Blend = "lerp" | "angle" | "step"

/**
 * A state's numbers, read off its Schema once: each number's path, how it blends, and the state's own blend, every
 * number along the way and everything else a step at the middle, so a blended state always decodes.
 */
export interface Mixer<S> {
  /** Each blended number of the state, by its path. */
  readonly paths: ReadonlyArray<ReadonlyArray<PropertyKey>>
  /** How each number blends, in the order of `paths`. */
  readonly blends: ReadonlyArray<Blend>
  /** Whether a value is a state: the Schema's guard. */
  readonly is: (u: unknown) => u is S
  /** A state's numbers, in the order of `paths`. */
  readonly read: (state: S) => ReadonlyArray<number>
  /** A state with these numbers in place of its own, in the order of `paths`. */
  readonly write: (state: S, numbers: ReadonlyArray<number>) => S
  /** The state `share` of the way from `from` to `to`: exact at both ends. Plain. */
  readonly mix: (from: S, to: S, share: number) => S
}

// ── mix ──────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Joins, derived from a state's Schema: every number blends along the way (an angle the short way round), and
 * anything that isn't convex (an integer, a literal, a string, an optional field) steps at the middle, so a blended
 * state always decodes. A spring and an arc are joins that carry a velocity; `struct` and `focus` join part of a state
 * its own way. A join may say how long it takes from one state to another (an arc its time in the air, a spring its time
 * to settle, `paced` its distance over a speed) and name moments inside it (an arc's top). The public `Mix` re-exports
 * these.
 */
/** The annotation that says how a number blends: `angle` (degrees, the short way round) or `step`. */
export const BLEND = "effect-diagram/Mix/blend"

type Node =
  | { readonly _tag: "Number"; readonly blend: "lerp" | "angle" }
  | { readonly _tag: "Step" }
  | { readonly _tag: "Struct"; readonly fields: ReadonlyArray<readonly [PropertyKey, Node]> }

const STEP: Node = { _tag: "Step" }

/** How a value blends, told apart by tag, once, as its Schema is read: a frame calls the blends made from it. */
const { $is: isNode, $match: matchNode } = /*#__PURE__*/ Data.taggedEnum<Node>()
/** Whether a node blends a number. */
export const isNumberNode = /*#__PURE__*/ isNode("Number")
const isStructNode = /*#__PURE__*/ isNode("Struct")

type Check = NonNullable<SchemaAST.AST["checks"]>[number]

/** A Schema's check, alone or a group of them, told apart by tag. */
const { $is: isCheck } = /*#__PURE__*/ Data.taggedEnum<Check>()
const isFilter = /*#__PURE__*/ isCheck("Filter")

/** Whether a check keeps a number whole: `isInt` and the checks made from it. */
const isWhole = (check: Check): boolean => {
  if (!isFilter(check)) return Array.some(check.checks, isWhole)
  const representation: unknown = check.annotations?.["representation"]
  return typeof representation === "object" && representation !== null && "id" in representation &&
    representation.id === "effect/schema/isInt"
}

/** How what a Schema describes blends, read once. */
export const nodeOf = (ast: SchemaAST.AST): Node => {
  const asked = SchemaAST.resolveAt<Blend>(BLEND)(ast)
  if (asked === "step") return STEP
  if (SchemaAST.isNumber(ast)) {
    return ast.checks !== undefined && Array.some(ast.checks, isWhole)
      ? STEP
      : { _tag: "Number", blend: asked === "angle" ? "angle" : "lerp" }
  }
  if (SchemaAST.isObjects(ast) && ast.indexSignatures.length === 0) {
    return {
      _tag: "Struct",
      fields: Array.map(ast.propertySignatures, (p) => [p.name, SchemaAST.isOptional(p.type) ? STEP : nodeOf(p.type)])
    }
  }
  return STEP
}

/** The short way round from `a` to `b`, in degrees. */
const turn = (a: number, b: number, t: number): number => a + ((((b - a) % 360) + 540) % 360 - 180) * t

const field = (value: unknown, key: PropertyKey): unknown =>
  typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined

/** A node's blend of `a` and `b` at `t`, strictly between 0 and 1. */
type Blender = (a: unknown, b: unknown, t: number) => unknown

/** A step's blend, and that of a value that isn't its node's: at the middle. */
const stepped: Blender = (a, b, t) => (t < 0.5 ? a : b)
const lerped: Blender = (a, b, t) => (typeof a === "number" && typeof b === "number" ? lerp(a, b, t) : t < 0.5 ? a : b)
const turned: Blender = (a, b, t) => (typeof a === "number" && typeof b === "number" ? turn(a, b, t) : t < 0.5 ? a : b)

/** A node's blend, made once: the fields of a struct each blended by their own. */
const blenderOf: (node: Node) => Blender = /*#__PURE__*/ matchNode({
  Number: (node) => (node.blend === "angle" ? turned : lerped),
  Step: () => stepped,
  Struct: (node): Blender => {
    const fields = Array.map(node.fields, ([key, inner]) => [key, blenderOf(inner)] as const)
    return (a, b, t) => {
      if (typeof a !== "object" || a === null || typeof b !== "object" || b === null) return t < 0.5 ? a : b
      // The keys of the side it is nearer: an optional key that side lacks stays absent, never written `undefined`.
      const near = t < 0.5 ? a : b
      const out: { [key: PropertyKey]: unknown } = { ...near }
      for (const [key, blend] of fields) {
        if (key in near) out[key] = blend(field(a, key), field(b, key), t)
      }
      return out
    }
  }
})

const pathsOf = (
  node: Node,
  at: ReadonlyArray<PropertyKey>,
  out: Array<readonly [ReadonlyArray<PropertyKey>, Blend]>
): Array<readonly [ReadonlyArray<PropertyKey>, Blend]> => {
  if (isNumberNode(node)) out.push([at, node.blend])
  if (isStructNode(node)) { for (const [key, inner] of node.fields) pathsOf(inner, [...at, key], out) }
  return out
}

const readAt = (state: unknown, path: ReadonlyArray<PropertyKey>): number => {
  let value = state
  for (const key of path) value = field(value, key)
  return typeof value === "number" ? value : 0
}

/** Where a state's numbers go: a number's place among the paths, or the fields of a struct that hold one. */
type Plan =
  | { readonly _tag: "Number"; readonly at: number }
  | { readonly _tag: "Struct"; readonly fields: ReadonlyArray<readonly [PropertyKey, Plan]> }

/** Where a state's numbers go, told apart by tag, once, as its Schema is read: a frame calls the writes made from it. */
const { $match: matchPlan } = /*#__PURE__*/ Data.taggedEnum<Plan>()

/** The plan of a node, its numbers counted from `next.at` in `pathsOf`'s order: none for a node that holds none. */
const planOf = (node: Node, next: { at: number }): Plan | undefined => {
  if (isNumberNode(node)) return { _tag: "Number", at: next.at++ }
  if (!isStructNode(node)) return undefined
  const fields = Array.flatMap(node.fields, ([key, inner]) => {
    const plan = planOf(inner, next)
    return plan === undefined ? [] : [[key, plan] as const]
  })
  return fields.length === 0 ? undefined : { _tag: "Struct", fields }
}

/** A plan's numbers written into `state`: a number that isn't given is `fallback`'s. */
type Writer = (state: unknown, numbers: ReadonlyArray<number>, fallback: (at: number) => number) => unknown

/**
 * A plan's write, made once: every number of the plan written, each struct copied once, and a part of the state that
 * isn't an object left as it is.
 */
const writerOf: (plan: Plan) => Writer = /*#__PURE__*/ matchPlan({
  Number: ({ at }): Writer => (_state, numbers, fallback) => numbers[at] ?? fallback(at),
  Struct: (plan): Writer => {
    const fields = Array.map(plan.fields, ([key, inner]) => [key, writerOf(inner)] as const)
    return (state, numbers, fallback) => {
      if (typeof state !== "object" || state === null) return state
      const out: { [key: PropertyKey]: unknown } = { ...state }
      for (const [key, write] of fields) out[key] = write(field(state, key), numbers, fallback)
      return out
    }
  }
})

/** What a check is asked with when nothing is said of how to parse, as `Schema.is` asks it. */
const PLAINLY: SchemaAST.ParseOptions = {}

type Guard = (u: unknown) => boolean

/** A check and those of a group, one after another. */
const filtersOf = (check: Check): ReadonlyArray<SchemaAST.Filter<unknown>> =>
  isFilter(check) ? [check] : Array.flatMap(check.checks, filtersOf)

/** A guard for what `kind` says, and the checks its Schema adds. */
const kindOf = (ast: SchemaAST.AST, kind: Guard): Guard => {
  const filters = Array.flatMap(ast.checks ?? [], filtersOf)
  if (filters.length === 0) return kind
  return (u) => {
    if (!kind(u)) return false
    for (const filter of filters) if (filter.run(u, ast, PLAINLY) !== undefined) return false
    return true
  }
}

/**
 * `Schema.is` of a type's Schema, read once into plain functions, for what a state is made of: numbers, strings,
 * booleans, literals, and structs and unions of them. A join asks it every frame, and `Schema.is` builds what it
 * parses. Anything else is asked of `Schema.is` itself: a struct or a union with checks of its own (they are given only
 * the fields it names), and a struct with a field named as one every object inherits.
 */
const guardOf = (ast: SchemaAST.AST): Guard => {
  if (SchemaAST.isNumber(ast)) return kindOf(ast, Predicate.isNumber)
  if (SchemaAST.isString(ast)) return kindOf(ast, Predicate.isString)
  if (SchemaAST.isBoolean(ast)) return kindOf(ast, Predicate.isBoolean)
  if (SchemaAST.isLiteral(ast)) return kindOf(ast, (u) => u === ast.literal)
  if (SchemaAST.isUnion(ast) && ast.options?.mode !== "oneOf" && ast.checks === undefined) {
    const members = Array.map(ast.types, guardOf)
    return (u) => {
      for (const holds of members) if (holds(u)) return true
      return false
    }
  }
  if (
    !SchemaAST.isObjects(ast) || ast.checks !== undefined || ast.indexSignatures.length > 0 ||
    ast.propertySignatures.length === 0 || Array.some(ast.propertySignatures, (p) => p.name in Object.prototype)
  ) return Schema.is(Schema.make(ast))
  const fields = Array.map(
    ast.propertySignatures,
    (p) => ({ name: p.name, optional: SchemaAST.isOptional(p.type), holds: guardOf(p.type) })
  )
  return (u) => {
    if (typeof u !== "object" || u === null || Array.isArray(u)) return false
    for (const f of fields) if (f.name in u ? !f.holds(Reflect.get(u, f.name)) : !f.optional) return false
    return true
  }
}

/**
 * A state's numbers and its blend, read off its Schema's type once. A blend is checked by the Schema's guard, and a
 * step at the middle stands in for one that isn't a state, so `mix` only gives states.
 */
export const fromSchema = <S>(schema: Schema.Codec<S, unknown>): Mixer<S> => {
  const type = SchemaAST.toType(schema.ast)
  const node = nodeOf(type)
  const found = pathsOf(node, [], [])
  const paths = Array.map(found, ([path]) => path)
  const plan = planOf(node, { at: 0 })
  const writer = plan === undefined ? undefined : writerOf(plan)
  const blender = blenderOf(node)
  const guard = guardOf(type)
  const is = (u: unknown): u is S => guard(u)
  return {
    paths,
    blends: Array.map(found, ([, blend]) => blend),
    is,
    read: (state) => Array.map(paths, (path) => readAt(state, path)),
    write: (state, numbers) => {
      const out = writer === undefined ? state : writer(state, numbers, (at) => readAt(state, paths[at] ?? []))
      // oxlint-disable-next-line typescript/consistent-type-assertions -- the state's own tree with its numbers replaced: the shape a velocity has, which needn't pass the state's checks
      return out as S
    },
    mix: (from, to, share) => {
      const out = share <= 0 ? from : share >= 1 ? to : blender(from, to, share)
      return is(out) ? out : share < 0.5 ? from : to
    }
  }
}

/** A length that gives no further, of `ms` milliseconds: none for a time that isn't one. */
const exactly = (ms: number): Length => {
  const d = Duration.millis(globalThis.Number.isFinite(ms) ? Math.max(0, ms) : 0)
  return { natural: d, min: d, max: d }
}

/**
 * The length of a join made of parts that each say how long they take: the slowest decides, and none gives below the
 * least the slowest to give allows.
 */
const longest = (lengths: Array.NonEmptyReadonlyArray<Length>): Length =>
  Array.reduce(Array.tailNonEmpty(lengths), Array.headNonEmpty(lengths), (a, b) => ({
    natural: Duration.max(a.natural, b.natural),
    min: Duration.max(a.min, b.min),
    max: Duration.max(a.max, b.max)
  }))

/** What a join says of its timing: how long it takes, and the moments inside it. */
type Timing<S> = Pick<Join<S, unknown>, "length" | "moments">

/** A join's timing, read on a part of the state its own: through `get`. */
export const timingOf = <S, A>(join: Pick<Join<A, unknown>, "length" | "moments">, get: (s: S) => A): Timing<S> => {
  const { length, moments } = join
  return {
    length: length === undefined ? undefined : (from, to) => length(get(from), get(to)),
    moments: moments === undefined ? undefined : (from, to, fitted) => moments(get(from), get(to), fitted)
  }
}

/** The timing of a join made of parts: the longest length any says, and every moment each names. */
const combined = <S>(parts: ReadonlyArray<Timing<S>>): Timing<S> => {
  const lengths = Array.flatMap(parts, (p) => (p.length === undefined ? [] : [p.length]))
  const moments = Array.flatMap(parts, (p) => (p.moments === undefined ? [] : [p.moments]))
  return {
    length: Array.match(lengths, {
      onEmpty: () => undefined,
      onNonEmpty: (all) => (from: S, to: S) => longest(Array.map(all, (f) => f(from, to)))
    }),
    moments: Array.isReadonlyArrayNonEmpty(moments)
      ? (from, to, fitted) => Array.flatMap(moments, (f) => f(from, to, fitted))
      : undefined
  }
}

/** A state whose every number is 0: no velocity. */
export const still = <S>(mixer: Mixer<S>, state: S): S => mixer.write(state, Array.map(mixer.paths, () => 0))

/**
 * The velocity, a second, of a state that was `a` `dt` ms before it is `b` (a backward difference), in the state's
 * shape: what a join carries on and what a live replan keeps.
 */
export const velocity = <S>(mixer: Mixer<S>, a: S, b: S, dt: number): S => {
  const x = mixer.read(a)
  return mixer.write(b, Array.map(mixer.read(b), (v, i) => ((v - (x[i] ?? v)) / dt) * 1000))
}

/** The Schema's own join: its mix, eased by `curve` (`ease-in-out` unless given). It carries nothing. */
export const join = <S>(mixer: Mixer<S>, curve?: Motion.Curve): Join<S> => {
  const ease = curveOf(curve, 1000)
  return { at: (from, to, p) => Effect.succeed(mixer.mix(from, to, ease(p.share))), carries: false }
}

/** A spring's numbers: how fast it rings (Hz) and how much it is damped (1 settles without overshoot). */
export interface SpringOptions {
  readonly frequency?: number | undefined
  readonly damping?: number | undefined
  /**
   * How near the key it must come for its length to be over, as a distance over the state's own numbers (px, for a
   * point): given it, the spring says how long it takes from rest to come within it of the key and stay. None unless
   * given.
   */
  readonly within?: number | undefined
  /**
   * Whether it takes the velocity the join before ended with. Yes unless given; no for a spring from rest, so a
   * velocity carried in can't drive it through what it settles on.
   */
  readonly carries?: boolean | undefined
}

/** The smoothstep `3x² − 2x³`: 0 and flat at 0, 1 and flat at 1. */
const smoothstep = (x: number): number => x * x * (3 - 2 * x)

/** The most a spring is said to take to settle: one with little or no damping rings on for longer than any move. */
const MOST_SETTLE = 10

/**
 * How long, in seconds, a spring of natural frequency `w` (rad/s) and damping ratio `z` takes from rest `d` away to come
 * within `within` of its key and stay: under its envelope when it rings, and else where its fall from rest, which never
 * overshoots, crosses it.
 */
const settles = (d: number, within: number, w: number, z: number): number => {
  if (!(d > within) || !(w > 0)) return 0
  if (z > 0 && z < 1) return Math.min(MOST_SETTLE, Math.log(d / (within * Math.sqrt(1 - z * z))) / (z * w))
  if (!(z >= 1)) return MOST_SETTLE
  const config = { frequency: w / (2 * Math.PI), damping: z }
  const from = Springs.channel({ key: "settle", unit: "px", config, value: [d], target: [0] })
  const away = (t: number) => Math.abs(Springs.step(from, t * 1000).value[0] ?? 0)
  if (away(MOST_SETTLE) > within) return MOST_SETTLE
  // The fall from rest only shrinks, so halving finds where it crosses.
  const found = Array.reduce(Array.range(1, 60), { lo: 0, hi: MOST_SETTLE }, ({ hi, lo }) => {
    const mid = (lo + hi) / 2
    return away(mid) > within ? { lo: mid, hi } : { lo, hi: mid }
  })
  return found.hi
}

/**
 * A spring into the key, in closed form, from the velocity carried in: it rings past the key and settles, and what is
 * left of it at the end of its length is taken out along the way, so it lands on the key exactly. Given `within`, it
 * says how long it takes: until the state has come within that distance of the key, from rest. Every number of it
 * falls by the same share, so the distance does too.
 */
export function spring<S>(mixer: Mixer<S>, options: SpringOptions & { readonly within: number }): Timed<S>
export function spring<S>(mixer: Mixer<S>, options?: SpringOptions): Join<S>
export function spring<S>(mixer: Mixer<S>, options?: SpringOptions): Join<S> {
  const w = 2 * Math.PI * (options?.frequency ?? 3)
  const z = options?.damping ?? 0.5
  const within = options?.within
  return {
    carries: options?.carries ?? true,
    at: (from, to, p) => {
      if (p.share <= 0) return Effect.succeed(from)
      if (p.share >= 1) return Effect.succeed(to)
      const ms = Duration.toMillis(p.length)
      const a = mixer.read(from)
      const b = mixer.read(to)
      const v = mixer.read(p.velocity)
      const target = Array.map(a, (x0, i) => b[i] ?? x0)
      const start = Springs.channel({
        key: "mix",
        unit: "px",
        config: { frequency: w / (2 * Math.PI), damping: z },
        value: a,
        velocity: Array.map(a, (_, i) => v[i] ?? 0),
        target
      })
      // What is left at the end is taken out along a smoothstep, flat at both ends: the start keeps its velocity.
      const end = Springs.step(start, ms)
      const now = Springs.step(start, p.share * ms)
      const h = smoothstep(p.share)
      const numbers = Array.map(a, (x0, i) => {
        const goal = target[i] ?? x0
        const rest = (end.value[i] ?? 0) - (target[i] ?? x0)
        const x = (now.value[i] ?? 0) - h * rest
        return globalThis.Number.isFinite(x) ? x : lerp(x0, goal, p.share)
      })
      const sprung = mixer.write(mixer.mix(from, to, p.share), numbers)
      return Effect.succeed(mixer.is(sprung) ? sprung : mixer.mix(from, to, p.share))
    },
    length: within === undefined ? undefined : (from, to) => {
      const a = mixer.read(from)
      const b = mixer.read(to)
      const d = Math.hypot(...Array.map(a, (x, i) => x - (b[i] ?? x)))
      return exactly(1000 * settles(d, within, w, z))
    }
  }
}

/** A point of a state, by its two numbers. */
export interface Point {
  readonly x: number
  readonly y: number
}

/** A flight's numbers: its gravity (px a second squared, down the page), and how far its top clears the higher end. */
export interface ArcOptions {
  /** In px a second squared, down the page. */
  readonly gravity: number
  /** In px over the higher of the two ends: 0 for a fall from rest, or a hop onto a part as high as its top. */
  readonly clear: number
}

/** The time in the air, in seconds, of a flight under `gravity` from `a` to `b` whose top clears the higher end by `clear`. */
const airtime = (a: Point, b: Point, gravity: number, clear: number): number => {
  const top = Math.min(a.y, b.y) - Math.max(0, clear)
  return (Math.sqrt(2 * (a.y - top)) + Math.sqrt(2 * (b.y - top))) / Math.sqrt(gravity)
}

/**
 * Where the top of a flight from `a` to `b` in `seconds` under `gravity` is, as a share of its time: below 0 for a
 * flight that is part of a fall already under way, past 1 for one that lands on its way up.
 */
const topShare = (a: Point, b: Point, gravity: number, seconds: number): number => {
  const k = seconds * Math.sqrt(gravity / 2)
  const up = (k + (a.y - b.y) / k) / 2
  return (up * Math.sqrt(2 / gravity)) / seconds
}

/**
 * A flight under gravity (px a second squared, down the page): across at an even speed, on the one parabola that
 * leaves the first key and lands on the second in the join's length exactly. A long join rises to a top between them;
 * a short one that falls further than a fall from rest could is part of a fall already under way, its top before its
 * start, so a flight split into keys (at its top, or through a spin) follows one parabola through all of them.
 *
 * Given a clearance as well, it says how long it takes: its time in the air with its top that far over the higher end,
 * giving down to its time with no clearance at all, so a flight fitted into less room flies flatter. It names its top
 * `apex` when that falls between its two ends.
 */
export function arc(options: ArcOptions): Timed<Point>
export function arc(gravity: number): Join<Point>
export function arc(given: number | ArcOptions): Join<Point> {
  const gravity = typeof given === "number" ? given : given.gravity
  const flight: Join<Point> = {
    carries: false,
    at: (from, to, p) => {
      if (p.share <= 0) return Effect.succeed(from)
      if (p.share >= 1) return Effect.succeed(to)
      const seconds = Duration.toMillis(p.length) / 1000
      const x = lerp(from.x, to.x, p.share)
      const k = seconds * Math.sqrt(gravity / 2)
      const drop = from.y - to.y
      if (!(k > 0)) return Effect.succeed({ x, y: lerp(from.y, to.y, p.share) })
      // The top is at `up` times the time a unit fall takes: below zero, behind the start, a fall already under way.
      const up = (k + drop / k) / 2
      const top = from.y - up * up
      const t = p.share * seconds - up * Math.sqrt(2 / gravity)
      return Effect.succeed({ x, y: top + (gravity / 2) * t * t })
    }
  }
  if (typeof given === "number") return flight
  return {
    ...flight,
    length: (from, to) => {
      const natural = airtime(from, to, gravity, given.clear)
      const least = airtime(from, to, gravity, 0)
      if (!(globalThis.Number.isFinite(natural) && globalThis.Number.isFinite(least))) return exactly(0)
      return { ...exactly(1000 * natural), min: Duration.millis(1000 * Math.min(least, natural)) }
    },
    moments: (from, to, length): ReadonlyArray<Inner> => {
      const seconds = Duration.toMillis(length) / 1000
      const share = topShare(from, to, gravity, seconds)
      // A top within a microsecond of an end is that end, as far as a float can tell: a fall from rest has none.
      const inside = share * seconds > 1e-6 && (1 - share) * seconds > 1e-6
      return inside ? [{ name: "apex", share }] : []
    }
  }
}

/** How a paced join takes longer the farther it goes. */
export interface PaceOptions<S> {
  /** How far it goes from one state to another, in the unit `speed` is given in: px, for a point. */
  readonly distance: (from: S, to: S) => number
  /** How fast it goes: a second longer for every `speed` of distance. */
  readonly speed: number
  /** What it takes on top, however short the way. None unless given. */
  readonly base?: Duration.Input | undefined
  /** The least it takes, however short the way. None unless given. */
  readonly least?: Duration.Input | undefined
  /** The most it takes, however long the way. No limit unless given. */
  readonly most?: Duration.Input | undefined
}

const millisOf = (input: Duration.Input | undefined, otherwise: number): number =>
  input === undefined ? otherwise : ms(input)

/**
 * A join that takes longer the farther it goes: `base`, and a second more for every `speed` of distance, held between
 * `least` and `most`, as the camera and the page's scroll pace their own moves. It moves as `join` does.
 */
export const paced = <S, R>(join: Join<S, R>, options: PaceOptions<S>): Timed<S, R> => {
  const base = millisOf(options.base, 0)
  const least = millisOf(options.least, 0)
  const most = millisOf(options.most, Infinity)
  return {
    ...join,
    length: (from, to) => {
      const ms = base + (1000 * Math.abs(options.distance(from, to))) / options.speed
      return exactly(Number.clamp(ms, { minimum: least, maximum: most }))
    }
  }
}

/** The velocity a part of a state came in with, as the part's own. */
const part = <S, A>(p: Progress<S>, get: (s: S) => A): Progress<A> => ({
  share: p.share,
  length: p.length,
  velocity: get(p.velocity)
})

/** `base`, with the part of the state an Optic lens reaches joined by `inner`: as long as the longer of the two says. */
export const focus = <S, A, R, R2>(base: Join<S, R>, lens: Optic.Lens<S, A>, inner: Join<A, R2>): Join<S, R | R2> => ({
  carries: base.carries || inner.carries,
  at: Effect.fnUntraced(function*(from, to, p) {
    const whole = yield* base.at(from, to, p)
    return lens.replace(yield* inner.at(lens.get(from), lens.get(to), part(p, lens.get)), whole)
  }),
  ...combined([base, timingOf(inner, lens.get)])
})

/** `base`, with each field given here joined its own way: as long as the longest of them says. */
export const struct = <S extends object, R>(
  base: Join<S, R>,
  fields: { readonly [K in keyof S]?: Join<S[K], R> }
): Join<S, R> => {
  // Each field's lens is made here, once: a join is asked every frame.
  const one = <K extends keyof S>(key: K) => {
    const j = fields[key]
    if (j === undefined) return []
    const lens = Optic.id<S>().key(key)
    return [{
      carries: j.carries,
      timing: timingOf(j, lens.get),
      over: (whole: S, from: S, to: S, p: Progress<S>) =>
        Effect.map(j.at(lens.get(from), lens.get(to), part(p, lens.get)), (value) => lens.replace(value, whole))
    }]
  }
  const parts = Array.flatMap(Struct.keys(fields), one)
  return {
    carries: base.carries || Array.some(parts, (f) => f.carries),
    at: (from, to, p) =>
      Effect.flatMap(
        base.at(from, to, p),
        (whole) => Effect.reduce(parts, () => whole, (acc, f) => f.over(acc, from, to, p))
      ),
    ...combined([base, ...Array.map(parts, (f) => f.timing)])
  }
}
