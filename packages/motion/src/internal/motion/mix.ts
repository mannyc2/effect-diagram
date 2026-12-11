/**
 * Joins, derived from a state's Schema: every number blends along the way (an angle the short way round), and
 * anything that isn't convex (an integer, a literal, a string, an optional field) steps at the middle, so a blended
 * state always decodes. A spring and an arc are joins that carry a velocity; `struct` and `focus` join part of a state
 * its own way. The public `Mix` re-exports these.
 */
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Optic from "effect/Optic"
import * as Schema from "effect/Schema"
import * as SchemaAST from "effect/SchemaAST"
import * as Struct from "effect/Struct"
import { curveOf, lerp, springStep } from "./curve.ts"
import type { Blend, Join, Mixer, Progress } from "./mixTypes.ts"
import type * as Motion from "./motionTypes.ts"

/** The annotation that says how a number blends: `angle` (degrees, the short way round) or `step`. */
export const BLEND = "effect-diagram/Mix/blend"

type Node =
  | { readonly _tag: "Number"; readonly blend: "lerp" | "angle" }
  | { readonly _tag: "Step" }
  | { readonly _tag: "Struct"; readonly fields: ReadonlyArray<readonly [PropertyKey, Node]> }

const STEP: Node = { _tag: "Step" }

type Check = NonNullable<SchemaAST.AST["checks"]>[number]

/** Whether a check keeps a number whole: `isInt` and the checks made from it. */
const isWhole = (check: Check): boolean => {
  if (check._tag === "FilterGroup") return Array.some(check.checks, isWhole)
  const representation: unknown = check.annotations?.["representation"]
  return typeof representation === "object" && representation !== null && "id" in representation &&
    representation.id === "effect/schema/isInt"
}

const nodeOf = (ast: SchemaAST.AST): Node => {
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

const mixNode = (node: Node, a: unknown, b: unknown, t: number): unknown => {
  if (t <= 0) return a
  if (t >= 1) return b
  switch (node._tag) {
    case "Step":
      return t < 0.5 ? a : b
    case "Number":
      return typeof a === "number" && typeof b === "number"
        ? node.blend === "angle" ? turn(a, b, t) : lerp(a, b, t)
        : t < 0.5
        ? a
        : b
    case "Struct": {
      if (typeof a !== "object" || a === null || typeof b !== "object" || b === null) return t < 0.5 ? a : b
      // The keys of the side it is nearer: an optional key that side lacks stays absent, never written `undefined`.
      const near = t < 0.5 ? a : b
      const out: { [key: PropertyKey]: unknown } = { ...near }
      for (const [key, inner] of node.fields) {
        if (key in near) out[key] = mixNode(inner, field(a, key), field(b, key), t)
      }
      return out
    }
  }
}

const pathsOf = (
  node: Node,
  at: ReadonlyArray<PropertyKey>,
  out: Array<readonly [ReadonlyArray<PropertyKey>, Blend]>
): Array<readonly [ReadonlyArray<PropertyKey>, Blend]> => {
  if (node._tag === "Number") out.push([at, node.blend])
  if (node._tag === "Struct") { for (const [key, inner] of node.fields) pathsOf(inner, [...at, key], out) }
  return out
}

const readAt = (state: unknown, path: ReadonlyArray<PropertyKey>): number => {
  let value = state
  for (const key of path) value = field(value, key)
  return typeof value === "number" ? value : 0
}

const writeAt = (state: unknown, path: ReadonlyArray<PropertyKey>, i: number, value: number): unknown => {
  const key = path[i]
  if (key === undefined) return value
  if (typeof state !== "object" || state === null) return state
  return { ...state, [key]: writeAt(field(state, key), path, i + 1, value) }
}

/**
 * A state's numbers and its blend, read off its Schema's type once. A blend is checked by the Schema's guard, and a
 * step at the middle stands in for one that isn't a state, so `mix` only gives states.
 */
export const fromSchema = <S>(schema: Schema.Codec<S, unknown>): Mixer<S> => {
  const node = nodeOf(SchemaAST.toType(schema.ast))
  const found = pathsOf(node, [], [])
  const paths = Array.map(found, ([path]) => path)
  const is = Schema.is(schema)
  return {
    paths,
    blends: Array.map(found, ([, blend]) => blend),
    is,
    read: (state) => Array.map(paths, (path) => readAt(state, path)),
    write: (state, numbers) => {
      const out = Array.reduce(
        paths,
        state,
        (tree: unknown, path, i) => writeAt(tree, path, 0, numbers[i] ?? readAt(state, path))
      )
      // oxlint-disable-next-line typescript/consistent-type-assertions -- the state's own tree with its numbers replaced: the shape a velocity has, which needn't pass the state's checks
      return out as S
    },
    mix: (from, to, share) => {
      const out = mixNode(node, from, to, share)
      return is(out) ? out : share < 0.5 ? from : to
    }
  }
}

/** A state whose every number is 0: no velocity. */
export const still = <S>(mixer: Mixer<S>, state: S): S => mixer.write(state, Array.map(mixer.paths, () => 0))

/** The Schema's own join: its mix, eased by `curve` (`ease-in-out` unless given). It carries nothing. */
export const join = <S>(mixer: Mixer<S>, curve?: Motion.Curve): Join<S> => {
  const ease = curveOf(curve, 1000)
  return { at: (from, to, p) => Effect.succeed(mixer.mix(from, to, ease(p.share))), carries: false }
}

/** A spring's numbers: how fast it rings (Hz) and how much it is damped (1 settles without overshoot). */
export interface SpringOptions {
  readonly frequency?: number | undefined
  readonly damping?: number | undefined
}

/**
 * A spring into the key, in closed form, from the velocity carried in: it rings past the key and settles, and what is
 * left of it at the end of its length is taken out along the way, so it lands on the key exactly.
 */
export const spring = <S>(mixer: Mixer<S>, options?: SpringOptions): Join<S> => {
  const w = 2 * Math.PI * (options?.frequency ?? 3)
  const z = options?.damping ?? 0.5
  return {
    carries: true,
    at: (from, to, p) => {
      if (p.share <= 0) return Effect.succeed(from)
      if (p.share >= 1) return Effect.succeed(to)
      const seconds = Duration.toMillis(p.length) / 1000
      const [a, b, v] = [mixer.read(from), mixer.read(to), mixer.read(p.velocity)]
      const numbers = Array.map(a, (x0, i) => {
        const [target, v0] = [b[i] ?? x0, v[i] ?? 0]
        const rest = springStep(x0 - target, v0, w, z, seconds)[0]
        const x = target + springStep(x0 - target, v0, w, z, p.share * seconds)[0] - p.share * rest
        return Number.isFinite(x) ? x : lerp(x0, target, p.share)
      })
      const sprung = mixer.write(mixer.mix(from, to, p.share), numbers)
      return Effect.succeed(mixer.is(sprung) ? sprung : mixer.mix(from, to, p.share))
    }
  }
}

/** A point of a state, by its two numbers. */
export interface Point {
  readonly x: number
  readonly y: number
}

/**
 * A flight under gravity (px a second squared, down the page): across at an even speed, on the one parabola that
 * leaves the first key and lands on the second in the join's length exactly. A long join rises to a top between them;
 * a short one that falls further than a fall from rest could is part of a fall already under way, its top before its
 * start, so a flight split into keys (at its top, or through a spin) follows one parabola through all of them.
 */
export const arc = (gravity: number): Join<Point> => ({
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
})

/** The velocity a part of a state came in with, as the part's own. */
const part = <S, A>(p: Progress<S>, get: (s: S) => A): Progress<A> => ({
  share: p.share,
  length: p.length,
  velocity: get(p.velocity)
})

/** `base`, with the part of the state an Optic lens reaches joined by `inner`. */
export const focus = <S, A, R, R2>(base: Join<S, R>, lens: Optic.Lens<S, A>, inner: Join<A, R2>): Join<S, R | R2> => ({
  carries: base.carries || inner.carries,
  at: Effect.fnUntraced(function*(from, to, p) {
    const whole = yield* base.at(from, to, p)
    return lens.replace(yield* inner.at(lens.get(from), lens.get(to), part(p, lens.get)), whole)
  })
})

/** `base`, with each field given here joined its own way. */
export const struct = <S extends object, R>(
  base: Join<S, R>,
  fields: { readonly [K in keyof S]?: Join<S[K], R> }
): Join<S, R> => {
  const keys = Array.filter(Struct.keys(fields), (key) => fields[key] !== undefined)
  const one = <K extends keyof S>(key: K, whole: S, from: S, to: S, p: Progress<S>) => {
    const j = fields[key]
    const lens = Optic.id<S>().key(key)
    return j === undefined
      ? Effect.succeed(whole)
      : Effect.map(j.at(from[key], to[key], part(p, lens.get)), (value) => lens.replace(value, whole))
  }
  return {
    carries: base.carries || Array.some(keys, (key) => fields[key]?.carries === true),
    at: (from, to, p) =>
      Effect.flatMap(
        base.at(from, to, p),
        (whole) => Effect.reduce(keys, () => whole, (acc, key) => one(key, acc, from, to, p))
      )
  }
}
