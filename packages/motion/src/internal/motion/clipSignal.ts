/**
 * Clips drawn from signals (spec 03 §3.5): a scene signal as an overlay (`fromSignal`), and a visual drawn from a
 * signal's value (`visualSignal`), laid out once when only its paint changes.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Units from "@effect-diagram/scene/Units"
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

/**
 * Keys of a node, or of its options, that only paint: a change to them moves nothing. A stroke's width is not one: a
 * line's arrowheads are sized by it, and its outline cut back to them.
 */
const PAINT = /*#__PURE__*/ new Set(["fill", "stroke", "dash", "dashOffset", "opacity", "color"])

/** A visual's tree as data: each node's own fields, its children's, through `toJSON`. */
const treeOf = (u: unknown): unknown => {
  const v = Predicate.hasProperty(u, "toJSON") && Predicate.isFunction(u.toJSON) ? u.toJSON() : u
  if (Array.isArray(v)) return Array.map(v, treeOf)
  return Predicate.isObject(v) ? Record.map(v, treeOf) : v
}

/**
 * A tree with its paint's values left out: what a paint-only change keeps the same. Which paint is given stays, so a
 * paint taken away (or a node's opacity given, which makes it a group) is no paint-only change.
 */
const shapeOf = (u: unknown): unknown => {
  if (Array.isArray(u)) return Array.map(u, shapeOf)
  if (!Predicate.isObject(u)) return u
  return Record.map(Record.filter(u, (x) => x !== undefined), (x, k) => (PAINT.has(k) ? true : shapeOf(x)))
}

type Node = { readonly [k: string]: unknown }

/** An id under a `qualify` prefix, as layout gives it. */
const qualified = (prefix: string, name: string): string => (prefix === "" ? name : `${prefix}.${name}`)

/** A node's own id in a visual's tree as data, under its prefix: its id, else its first name. */
const ownOf = (node: Node, prefix: string): string | undefined => {
  const names = node["names"]
  const first = Array.isArray(names) ? names[0] : undefined
  return Predicate.isString(node["id"])
    ? qualified(prefix, node["id"])
    : Predicate.isString(first)
    ? qualified(prefix, first)
    : undefined
}

/** The prefix a node's children are named under: a `qualify`'s own, under the one it sits in. */
const prefixIn = (node: Node, prefix: string): string =>
  node["_tag"] === "Qualify" && Predicate.isString(node["prefix"]) ? qualified(prefix, node["prefix"]) : prefix

/** What a custom layout lays first under it, numbered as a child: its routes and extra marks. */
const UNDER: Node = {}

const listOf = (u: unknown): ReadonlyArray<unknown> => (Array.isArray(u) ? u : [])
const oneOf = (u: unknown): ReadonlyArray<unknown> => (Predicate.isObject(u) ? [u] : [])

/** A node's children in a visual's tree as data, in the order layout lays (and numbers) them. */
const childrenOf = (node: Node): ReadonlyArray<unknown> => {
  switch (node["_tag"]) {
    case "Backdrop":
      return [...oneOf(node["backdrop"]), ...oneOf(node["child"])]
    case "Overlay":
      return [...oneOf(node["child"]), ...listOf(node["overlays"])]
    case "Beside":
      return [...oneOf(node["self"]), ...oneOf(node["that"])]
    case "Callout":
      return oneOf(node["content"])
    case "Connect":
      return oneOf(node["label"])
    case "Custom":
      return [UNDER, ...Array.map(listOf(node["children"]), (c) => (Predicate.isObject(c) ? c["visual"] : undefined))]
    default:
      return Array.isArray(node["children"]) ? node["children"] : oneOf(node["child"])
  }
}

/** The own ids a visual's tree as data gives, at any depth. */
const ownIds = (tree: unknown, prefix = "", out = new Set<string>()): Set<string> => {
  if (!Predicate.isObject(tree)) return out
  const own = ownOf(tree, prefix)
  if (own !== undefined) out.add(own)
  for (const c of childrenOf(tree)) ownIds(c, prefixIn(tree, prefix), out)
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
const broughtIn = (tree: unknown, prefix = "", out = { marks: new Set<string>(), groups: new Set<string>() }) => {
  if (!Predicate.isObject(tree)) return out
  const scene = tree["scene"]
  if (tree["_tag"] === "FromScene" && Predicate.isObject(scene)) {
    const stem = Predicate.isString(tree["prefix"]) ? ownOf(tree, prefix) : undefined
    const add = (into: Set<string>, items: unknown) => {
      for (const item of listOf(items)) {
        const id = Predicate.isObject(item) ? item["id"] : undefined
        if (Predicate.isString(id)) into.add(stem === undefined ? id : `${stem}/${id}`)
      }
    }
    add(out.marks, scene["marks"])
    add(out.groups, scene["groups"])
  }
  for (const c of childrenOf(tree)) broughtIn(c, prefixIn(tree, prefix), out)
  return out
}

/** What a frame's tree paints a node with: its options' paint, and its own opacity (a group's, if it draws one). */
interface Live {
  readonly paint: Node | undefined
  readonly opacity: number | undefined
}

/**
 * Each node's paint and opacity under the id it is drawn with, as `Visual` names what it draws (its ids.ts's `name`):
 * its own id, else its first name, the first time the tree gives it, else its number under its parent's id (`v`,
 * `v.0`, `card.1`) in the order layout lays its children (a backdrop before what it is behind), the root's `v`
 * whatever the tree gives; an own id given again, a number an own id spells, and one drawn as a mark (a group) that
 * spells a mark (a group) a scene brought in holds, take the first `#2`, `#3`, ... that nothing holds.
 */
const livesOf = (tree: unknown): ReadonlyMap<string, Live> => {
  const [owned, brought, held, out] = [ownIds(tree), broughtIn(tree), new Set<string>(), new Map<string, Live>()]
  const again = (id: string): string => {
    let n = 2
    const free = (s: string) => !held.has(s) && !owned.has(s) && !brought.marks.has(s) && !brought.groups.has(s)
    while (!free(`${id}#${n}`)) n++
    return `${id}#${n}`
  }
  const idOf = (node: Node, number: string, prefix: string): string => {
    const tag = node["_tag"]
    const spelled = Predicate.isString(tag) && SHAPES.has(tag) ? brought.marks : brought.groups
    const own = ownOf(node, prefix)
    if (own !== undefined) return held.has(own) || spelled.has(own) ? again(own) : own
    return held.has(number) || owned.has(number) || spelled.has(number) ? again(number) : number
  }
  const visit = (node: unknown, number: string, root: boolean, prefix: string): void => {
    if (!Predicate.isObject(node)) return
    const id = root && ownOf(node, prefix) === undefined ? number : idOf(node, number, prefix)
    held.add(id)
    const [paint, opacity] = [paintOf(node), node["opacity"]]
    if (paint !== undefined || Predicate.isNumber(opacity)) {
      out.set(id, { paint, opacity: Predicate.isNumber(opacity) ? opacity : undefined })
    }
    Array.forEach(childrenOf(node), (c, i) => visit(c, `${id}.${i}`, false, prefixIn(node, prefix)))
  }
  visit(tree, "v", true, "")
  return out
}

/** A mark's paint as a frame's tree paints its node: a leaf's own opacity times its options'. */
const paintFor = (paint: Scene.Paint | undefined, live: Live): Scene.Paint => {
  const own = { ...paint, ...live.paint }
  if (live.opacity === undefined) return own
  const given = live.paint?.["opacity"]
  return { ...own, opacity: (Predicate.isNumber(given) ? given : 1) * live.opacity }
}

/** The scene laid out once, painted as a frame's tree paints it: its marks' paint and its groups' opacity. */
const repainted = (scene: Scene.Scene, lives: ReadonlyMap<string, Live>): Scene.Scene => ({
  ...scene,
  marks: Array.map(scene.marks, (m) => {
    const live = lives.get(m.id)
    return live === undefined ? m : { ...m, paint: paintFor(m.paint, live) }
  }),
  ...(scene.groups !== undefined && {
    groups: Array.map(scene.groups, (g) => {
      const opacity = lives.get(g.id)?.opacity
      return opacity === undefined ? g : { ...g, opacity }
    })
  })
})

/**
 * A visual drawn from a signal's value, over what shows: its marks with its groups, palette and defs. Its props say
 * what the value changes: paint only (colour, opacity: the visual is laid out once, as its first value draws it, and
 * each frame repaints it), its local geometry or its layout (laid out each frame). A frame whose tree differs from the
 * first's in more than paint is laid out whatever the props say; `auto` calls the clip paint-only, for its manifest,
 * when no frame at 60 a second does. Nothing is drawn or compared until a frame or the manifest is asked for. A
 * visual that does not lay out throws its `LayoutError`.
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
  const lay = (v: Visual.Visual<"sync">): Scene.Scene => Result.getOrThrow(Visual.compileSync(v, { measure }))
  const props = options?.props ?? "auto"
  const repaints = props === "auto" || props === "paint-only"
  let base: { readonly shape: unknown; readonly scene: Scene.Scene } | undefined
  const baseOf = () => {
    if (base !== undefined) return base
    const v = render(signal.sample(0))
    base = { shape: shapeOf(treeOf(v)), scene: lay(v) }
    return base
  }
  const sameShape = (tree: unknown): boolean => Equal.equals(shapeOf(tree), baseOf().shape)
  const sceneAt = (t: number): Scene.Scene => {
    const v = render(signal.sample(t))
    if (!repaints) return lay(v)
    const tree = treeOf(v)
    return sameShape(tree) ? repainted(baseOf().scene, livesOf(tree)) : lay(v)
  }
  let still: boolean | undefined
  const paintOnly = (): boolean => {
    if (props !== "auto") return props === "paint-only"
    const d = signal.durationMs
    still ??= Array.every(
      Array.makeBy(Units.frameCount(d, 60), (i) => Math.min(Units.frameTime(i, 60), d)),
      (t) => sameShape(treeOf(render(signal.sample(t))))
    )
    return still
  }
  return step(
    "visualSignal",
    signal.durationMs,
    undefined,
    () => ({
      _tag: "Overlay",
      duration: signal.durationMs,
      at: (t) => sceneAt(t).marks,
      scene: sceneAt
    }),
    undefined,
    { dynamic: () => !paintOnly(), scene: () => baseOf().scene }
  )
}
