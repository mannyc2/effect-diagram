/**
 * Clips drawn from signals (spec 03 §3.5): a scene signal as an overlay (`fromSignal`), and a visual drawn from a
 * signal's value (`visualSignal`), laid out once when only its paint changes.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Visual from "@effect-diagram/scene/Visual"
import * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Equal from "effect/Equal"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import { type Clip, step } from "./clipCore.ts"
import type * as Signals from "./signal.ts"

/** A signal of scenes drawn over what shows, for its length. */
export const fromSignal = (signal: Signals.Signal<Scene.Scene>): Clip =>
  step(
    "fromSignal",
    signal.durationMs,
    undefined,
    () => ({
      _tag: "Overlay",
      duration: signal.durationMs,
      at: (t) => signal.sample(t).marks
    }),
    undefined,
    { dynamic: true }
  )

/** Keys of a visual's options that only paint: a change to them moves nothing. */
const PAINT = /*#__PURE__*/ new Set(["fill", "stroke", "strokeWidth", "dash", "dashOffset", "opacity", "color"])

/** A visual's tree as data: each node's own fields, its children's, through `toJSON`. */
const treeOf = (u: unknown): unknown => {
  const v = Predicate.hasProperty(u, "toJSON") && Predicate.isFunction(u.toJSON) ? u.toJSON() : u
  if (Array.isArray(v)) return Array.map(v, treeOf)
  return Predicate.isObject(v) ? Record.map(v, treeOf) : v
}

/** A tree with its paint left out: what a paint-only change keeps the same. */
const shapeOf = (u: unknown): unknown => {
  if (Array.isArray(u)) return Array.map(u, shapeOf)
  return Predicate.isObject(u) ? Record.map(Record.filter(u, (_, k) => !PAINT.has(k)), shapeOf) : u
}

/**
 * Each node's paint, from its options (a text's `color` is its fill), under the id its mark is drawn with: its own id,
 * else its first name, else its place in the tree (`v`, `v.0`, `v.0.1`: a child's index under its parent's), as
 * `Visual` names the marks it draws.
 */
const paintsOf = (tree: unknown, key = "v", out = new Map<string, { readonly [k: string]: unknown }>()) => {
  if (!Predicate.isObject(tree)) return out
  const names = tree["names"]
  const first = Array.isArray(names) ? names[0] : undefined
  const id = Predicate.isString(tree["id"]) ? tree["id"] : Predicate.isString(first) ? first : key
  const options = tree["options"]
  if (Predicate.isObject(options)) {
    const paint = Record.mapKeys(
      Record.filter(options, (x, k) => PAINT.has(k) && x !== undefined),
      (k) => (k === "color" ? "fill" : k)
    )
    if (!Record.isEmptyRecord(paint)) out.set(id, paint)
  }
  const children = tree["children"]
  if (Array.isArray(children)) Array.forEach(children, (c, i) => paintsOf(c, `${key}.${i}`, out))
  else if (Predicate.isObject(tree["child"])) paintsOf(tree["child"], `${key}.0`, out)
  return out
}

/**
 * A visual drawn from a signal's value, over what shows. Its props say what the value changes: paint only (colour,
 * opacity: the visual is laid out once, as its first value draws it, and each frame repaints it), its local geometry or
 * its layout (laid out each frame); `auto` compares the first and last values' visuals.
 */
export const visualSignal = <A>(
  signal: Signals.Signal<A>,
  render: (value: A) => Visual.Visual<"sync">,
  options?: {
    readonly props?: "auto" | "paint-only" | "local-geometry" | "layout" | undefined
    readonly measure?: Text.Measure | undefined
  }
): Clip => {
  const measure = options?.measure ?? Text.measureBuiltin
  const lay = (v: Visual.Visual<"sync">): Scene.Scene =>
    Result.getOrElse(Visual.compileSync(v, { measure }), () => Scene.empty(0, 0))
  const props = options?.props ?? "auto"
  let mode: "paint-only" | "layout" | undefined = props === "auto"
    ? undefined
    : props === "paint-only"
    ? props
    : "layout"
  const modeOf = (): "paint-only" | "layout" =>
    mode ??= Equal.equals(
        shapeOf(treeOf(render(signal.sample(0)))),
        shapeOf(treeOf(render(signal.sample(signal.durationMs))))
      )
      ? "paint-only"
      : "layout"
  let base: Scene.Scene | undefined
  const prepared = (): Scene.Scene => (base ??= lay(render(signal.sample(0))))
  const at = (t: number): ReadonlyArray<Scene.Mark> => {
    if (modeOf() === "layout") return lay(render(signal.sample(t))).marks
    const paints = paintsOf(treeOf(render(signal.sample(t))))
    return Array.map(prepared().marks, (m) => {
      const p = paints.get(m.id)
      return p === undefined ? m : { ...m, paint: { ...m.paint, ...p } }
    })
  }
  const paintOnly = props === "paint-only" || (props === "auto" && modeOf() === "paint-only")
  return step(
    "visualSignal",
    signal.durationMs,
    undefined,
    () => ({
      _tag: "Overlay",
      duration: signal.durationMs,
      at
    }),
    undefined,
    paintOnly ? { dynamic: false, scene: prepared } : { dynamic: true }
  )
}
