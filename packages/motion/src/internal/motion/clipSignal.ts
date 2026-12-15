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

type Node = { readonly [k: string]: unknown }

/** A node's own id in a visual's tree as data: its id, else its first name. */
const ownOf = (node: Node): string | undefined => {
  const names = node["names"]
  const first = Array.isArray(names) ? names[0] : undefined
  return Predicate.isString(node["id"]) ? node["id"] : Predicate.isString(first) ? first : undefined
}

/** A node's children in a visual's tree as data. */
const childrenOf = (node: Node): ReadonlyArray<unknown> => {
  const children = node["children"]
  return Array.isArray(children) ? children : Predicate.isObject(node["child"]) ? [node["child"]] : []
}

/** The own ids a visual's tree as data gives, at any depth. */
const ownIds = (tree: unknown, out = new Set<string>()): Set<string> => {
  if (!Predicate.isObject(tree)) return out
  const own = ownOf(tree)
  if (own !== undefined) out.add(own)
  for (const c of childrenOf(tree)) ownIds(c, out)
  return out
}

/** A node's paint from its options, a text's `color` its fill: none when they paint nothing. */
const paintOf = (node: Node): Node | undefined => {
  const options = node["options"]
  if (!Predicate.isObject(options)) return undefined
  const paint = Record.mapKeys(
    Record.filter(options, (x, k) => PAINT.has(k) && x !== undefined),
    (k) => (k === "color" ? "fill" : k)
  )
  return Record.isEmptyRecord(paint) ? undefined : paint
}

/** The nodes that draw their id as a mark (a shape, a link's line); the rest draw it, if at all, as a group. */
const SHAPES = /*#__PURE__*/ new Set([
  "Rect",
  "Circle",
  "Ellipse",
  "Line",
  "Path",
  "Polygon",
  "Text",
  "Image",
  "Icon",
  "Connect",
  "Callout"
])

/** The ids the scenes a visual's tree as data brings hold (`fromScene`), its marks' and its groups', as laid. */
const broughtIn = (tree: unknown, out = { marks: new Set<string>(), groups: new Set<string>() }) => {
  if (!Predicate.isObject(tree)) return out
  const scene = tree["scene"]
  if (tree["_tag"] === "FromScene" && Predicate.isObject(scene)) {
    const stem = Predicate.isString(tree["prefix"]) ? ownOf(tree) : undefined
    const add = (into: Set<string>, items: unknown) => {
      if (!Array.isArray(items)) return
      for (const item of items) {
        const id = Predicate.isObject(item) ? item["id"] : undefined
        if (Predicate.isString(id)) into.add(stem === undefined ? id : `${stem}/${id}`)
      }
    }
    add(out.marks, scene["marks"])
    add(out.groups, scene["groups"])
  }
  for (const c of childrenOf(tree)) broughtIn(c, out)
  return out
}

/**
 * Each node's paint under the id its mark is drawn with, as `Visual` names the marks it draws (its ids.ts's `name`):
 * its own id, else its first name, the first time the tree gives it, else its number under its parent's id (`v`, `v.0`,
 * `card.1`), the root's `v` whatever the tree gives; an own id given again, a number an own id spells, and one drawn
 * as a mark (a group) that spells a mark (a group) a scene brought in holds, take the first `#2`, `#3`, ... that nothing
 * holds.
 */
const paintsOf = (tree: unknown): ReadonlyMap<string, Node> => {
  const [owned, brought, held, out] = [ownIds(tree), broughtIn(tree), new Set<string>(), new Map<string, Node>()]
  const again = (id: string): string => {
    let n = 2
    const free = (s: string) => !held.has(s) && !owned.has(s) && !brought.marks.has(s) && !brought.groups.has(s)
    while (!free(`${id}#${n}`)) n++
    return `${id}#${n}`
  }
  const idOf = (node: Node, number: string): string => {
    const tag = node["_tag"]
    const spelled = Predicate.isString(tag) && SHAPES.has(tag) ? brought.marks : brought.groups
    const own = ownOf(node)
    if (own !== undefined) return held.has(own) || spelled.has(own) ? again(own) : own
    return held.has(number) || owned.has(number) || spelled.has(number) ? again(number) : number
  }
  const visit = (node: unknown, number: string, root: boolean): void => {
    if (!Predicate.isObject(node)) return
    const id = root && ownOf(node) === undefined ? number : idOf(node, number)
    held.add(id)
    const paint = paintOf(node)
    if (paint !== undefined) out.set(id, paint)
    Array.forEach(childrenOf(node), (c, i) => visit(c, `${id}.${i}`, false))
  }
  visit(tree, "v", true)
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
