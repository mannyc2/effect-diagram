/**
 * A visual laid out (Stage 1): every node with its size and its place in its parent's frame, as numbers that the
 * relations of its scope may still move. Frames only translate, so a node's box in any ancestor's frame is its own
 * box plus the places on the way up, which is how a relation reads its participants in their lowest common
 * ancestor's frame. A leaf keeps what it draws (`Leaf`) in its own coordinates; the scene is made from it at the end.
 */
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import type * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import type * as Solver from "../../Solver.ts"
import type * as Look from "../look/lookTypes.ts"
import type * as Scene from "../scene/sceneTypes.ts"
import type { Node } from "./node.ts"
import type {
  AnchorExpr,
  BoxConstraints,
  CalloutOptions,
  ConnectOptions,
  LayoutResult,
  Padding
} from "./visualTypes.ts"

/**
 * A step of the layout walk: plain code that runs on until a custom layout's solve is an Effect, which it yields and is
 * resumed with the answer of. Run inside an Effect (`yield*`), it waits for nothing else, so a visual with no such
 * solve is laid out in one go.
 */
export type Laying<A> = Generator<Effect.Effect<LayoutResult, Solver.LayoutError>, A, never>

/** A node laid out afresh within constraints. */
export type Relay = (node: Node, c: BoxConstraints) => Laying<Laid>

/** The shape a node's outline has, in its own box: what anchors and connectors trace. */
export type Shape =
  | { readonly _tag: "Box" }
  | { readonly _tag: "Rect"; readonly radius: number }
  | { readonly _tag: "Ellipse" }
  /** A path's or polygon's outline, every contour of it, moved so that its box starts at the node's origin. */
  | { readonly _tag: "Poly"; readonly outline: Scene.Outline }
  /** A backdrop's: the node is traced as its backdrop is. */
  | { readonly _tag: "Like"; readonly index: number }

/** What a leaf draws, in its own box. */
export type Leaf =
  | { readonly _tag: "None" }
  | {
    readonly _tag: "Rect"
    readonly radius: number
    readonly paint: Scene.Paint
    readonly role: Scene.Role
    readonly label?: string | undefined
  }
  | {
    readonly _tag: "Ellipse"
    readonly paint: Scene.Paint
    readonly role: Scene.Role
    readonly label?: string | undefined
  }
  | {
    readonly _tag: "Path"
    readonly outline: Scene.Outline
    readonly paint: Scene.Paint
    readonly role: Scene.Role
    readonly label?: string | undefined
  }
  | {
    readonly _tag: "Text"
    readonly box: Text.Box
    readonly font: Text.Font
    readonly anchor: "start" | "middle" | "end"
    readonly paint: Scene.Paint
    readonly role: Scene.Role
  }
  | { readonly _tag: "Image"; readonly image: Omit<Scene.Image, "x" | "y" | "width" | "height" | "id"> }
  | { readonly _tag: "Icon"; readonly name: string; readonly paint: Scene.Paint }
  /**
   * Marks as they are (a scene's, a bulk encoder's, a custom layout's routes), ids their own, or with `scope` under the
   * node's id.
   */
  | {
    readonly _tag: "Marks"
    readonly marks: ReadonlyArray<Scene.Mark>
    readonly groups: ReadonlyArray<Scene.Group>
    readonly scope?: boolean | undefined
  }

const { $is: shapeIs } = /*#__PURE__*/ Data.taggedEnum<Shape>()
const { $is: leafIs } = /*#__PURE__*/ Data.taggedEnum<Leaf>()

/** A shape's guard and a leaf's, by kind (each narrows). */
export { leafIs, shapeIs }

/** A leaf of marks as they are: a scene's, a bulk encoder's, a custom layout's routes. */
export const isMarksLeaf = /*#__PURE__*/ leafIs("Marks")
/** A leaf that draws nothing: a container's. */
export const isNoneLeaf = /*#__PURE__*/ leafIs("None")

/** A connector's or callout's ends and options, resolved after every relation has run. */
export type Link =
  | { readonly _tag: "Connect"; readonly from: AnchorExpr; readonly to: AnchorExpr; readonly options: ConnectOptions }
  | { readonly _tag: "Callout"; readonly target: AnchorExpr; readonly options: CalloutOptions }

/** Why a child is where it is in its parent: its main content, a backdrop, an overlay, a label, a frame. */
export type Role = "main" | "backdrop" | "overlay" | "label" | "content" | "extra"

/** A place or size a container or a relation owns: a node's x or y place, its width or its height. */
export type Slot = "x" | "y" | "w" | "h"

/**
 * A connector's route at rest, in world coordinates: the anchor points its ends were made from, and its points (a
 * polyline, or one cubic's four points for a curve), its centred ends cut at their nodes' outlines.
 */
export interface Route {
  readonly kind: "straight" | "curved" | "orthogonal"
  readonly ends: readonly [Scene.Point, Scene.Point]
  readonly points: ReadonlyArray<Scene.Point>
}

/**
 * The ids a scene leaf's marks and groups are drawn with (`ids.ts`), by those it laid them with: where one is drawn
 * apart, or under the id its node is drawn with.
 */
export interface DrawnAs {
  readonly marks: ReadonlyMap<string, string>
  readonly groups: ReadonlyMap<string, string>
}

/** A laid-out node. Places are in the parent's frame; the numbers move while the node's scope settles. */
export interface Laid {
  readonly node: Node
  role: Role
  /** The names bound to it, qualified. */
  readonly names: ReadonlyArray<string>
  /** Its own id, qualified (`withId`, else its first name); the scene's id adds a sealed scope's prefix. */
  readonly ownId: string | undefined
  /** The qualify prefix it was laid under, for a bulk leaf's or a scene's own ids. */
  readonly prefix: string
  x: number
  y: number
  width: number
  height: number
  children: Array<Laid>
  readonly leaf: Leaf
  shape: Shape
  /** The constraints it was laid out in. */
  c: BoxConstraints
  /** Who owns each of its places and sizes, and by which dimension: a container's label or a relation's id. */
  owner: { [S in Slot]?: readonly [owner: string, dimension: string] | undefined }
  /** True for a `localize`d node: names inside stay inside. */
  readonly sealed: boolean
  readonly link?: Link | undefined
  /** A link's nodes by ref name, and its route at rest: set once every relation has run. */
  targets: ReadonlyMap<string, Laid> | undefined
  route: Route | undefined
  /**
   * Set after Stage 1: its key (its path), its id in the scene, its parent, and for a scene leaf the ids its marks and
   * groups are drawn with where any differs.
   */
  key: string
  id: string
  parent: Laid | undefined
  drawnAs: DrawnAs | undefined
}

/** A laid node with nothing in it yet. */
export const laid = (
  node: Node,
  fields: {
    readonly names: ReadonlyArray<string>
    readonly ownId: string | undefined
    readonly prefix: string
    readonly width: number
    readonly height: number
    readonly children?: Array<Laid> | undefined
    readonly leaf?: Leaf | undefined
    readonly shape?: Shape | undefined
    readonly sealed?: boolean | undefined
    readonly link?: Link | undefined
  }
): Laid => ({
  node,
  role: "main",
  names: fields.names,
  ownId: fields.ownId,
  prefix: fields.prefix,
  x: 0,
  y: 0,
  width: fields.width,
  height: fields.height,
  children: fields.children ?? [],
  leaf: fields.leaf ?? { _tag: "None" },
  shape: fields.shape ?? { _tag: "Box" },
  c: { minW: 0, maxW: Infinity, minH: 0, maxH: Infinity },
  owner: {},
  sealed: fields.sealed ?? false,
  link: fields.link,
  targets: undefined,
  route: undefined,
  key: "",
  id: "",
  parent: undefined,
  drawnAs: undefined
})

/** A deep copy: what the Stage-1 cache keeps and hands out, so later moves never reach a kept subtree. */
export const clone = (l: Laid): Laid => ({
  ...l,
  owner: { ...l.owner },
  children: Array.map(l.children, clone),
  parent: undefined
})

/** The same largest sizes, no smallest. */
export const loosen = (c: BoxConstraints): BoxConstraints => ({ minW: 0, maxW: c.maxW, minH: 0, maxH: c.maxH })

/** Exactly this size. */
export const tight = (width: number, height: number): BoxConstraints => ({
  minW: width,
  maxW: width,
  minH: height,
  maxH: height
})

/** A size kept within the constraints. */
export const fit = (c: BoxConstraints, width: number, height: number): readonly [number, number] => [
  Number.clamp(width, { minimum: c.minW, maximum: Number.max(c.minW, c.maxW) }),
  Number.clamp(height, { minimum: c.minH, maximum: Number.max(c.minH, c.maxH) })
]

/**
 * What a backdrop is laid out in behind a host `width` × `height`: at least the host's size, and as much more as the
 * backdrop asks for (a rectangle's own width or least height), within what its pair was given.
 */
export const behind = (c: BoxConstraints, width: number, height: number): BoxConstraints => ({
  minW: width,
  maxW: Number.max(width, c.maxW),
  minH: height,
  maxH: Number.max(height, c.maxH)
})

/** Whether two sets of constraints are the same. */
export const sameConstraints = (a: BoxConstraints, b: BoxConstraints): boolean =>
  a.minW === b.minW && a.maxW === b.maxW && a.minH === b.minH && a.maxH === b.maxH

/** Padding as four sides. */
export const sides = (
  p: Padding
): { readonly top: number; readonly right: number; readonly bottom: number; readonly left: number } => {
  if (typeof p === "number") return { top: p, right: p, bottom: p, left: p }
  const side = (key: string): number => {
    const v: unknown = Reflect.get(p, key)
    return typeof v === "number" ? v : 0
  }
  if ("x" in p || "y" in p) return { top: side("y"), right: side("x"), bottom: side("y"), left: side("x") }
  return { top: side("top"), right: side("right"), bottom: side("bottom"), left: side("left") }
}

/** Constraints with room taken off for padding. */
export const deflate = (c: BoxConstraints, s: ReturnType<typeof sides>): BoxConstraints => ({
  minW: Number.max(0, c.minW - s.left - s.right),
  maxW: Number.max(0, c.maxW - s.left - s.right),
  minH: Number.max(0, c.minH - s.top - s.bottom),
  maxH: Number.max(0, c.maxH - s.top - s.bottom)
})

/** A node's box in the frame of its ancestor `frame` (the node's own when it is `frame`'s child, and so on up). */
export const boxIn = (l: Laid, frame: Laid | undefined): Scene.Box => {
  if (l === frame) return { x: 0, y: 0, width: l.width, height: l.height }
  let x = l.x
  let y = l.y
  for (let p = l.parent; p !== undefined && p !== frame; p = p.parent) {
    x += p.x
    y += p.y
  }
  return { x, y, width: l.width, height: l.height }
}

/** Every node of a subtree, the root first. */
export const walk = (l: Laid, visit: (node: Laid) => void): void => {
  visit(l)
  for (const c of l.children) walk(c, visit)
}

/** Links each child to its parent, all the way down. */
export const link = (l: Laid): void => {
  for (const c of l.children) {
    c.parent = l
    link(c)
  }
}

/** What Stage 1 measures with: the measure and the look. */
export interface Env {
  readonly measure: Text.Measure
  readonly look: Look.Look
}

/** Whether `a` is `b` or one of its ancestors. */
export const holds = (a: Laid, b: Laid): boolean => {
  for (let p: Laid | undefined = b; p !== undefined; p = p.parent) if (p === a) return true
  return false
}

/** A name under a qualify prefix. */
export const qualified = (prefix: string, name: string): string => prefix === "" ? name : `${prefix}.${name}`

/**
 * The box everything below a node takes in its frame, at any depth: every node's box but a link's and what it holds
 * (drawn in Stage 2). Infinite (from `Infinity` to `-Infinity`) when there is nothing.
 */
export const reach = (
  l: Laid
): { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number } => {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  const visit = (n: Laid, dx: number, dy: number): void => {
    for (const c of n.children) {
      if (c.link !== undefined) continue
      const x = dx + c.x
      const y = dy + c.y
      x0 = Number.min(x0, x)
      y0 = Number.min(y0, y)
      x1 = Number.max(x1, x + c.width)
      y1 = Number.max(y1, y + c.height)
      visit(c, x, y)
    }
  }
  visit(l, 0, 0)
  return { x0, y0, x1, y1 }
}

/** The bounds of the children that take room (not links), from the node's origin: what a free container's size is. */
export const extent = (l: Laid): readonly [number, number] => {
  let w = 0
  let h = 0
  for (const c of l.children) {
    if (c.link !== undefined || c.role === "label" || c.role === "content") continue
    w = Number.max(w, c.x + c.width)
    h = Number.max(h, c.y + c.height)
  }
  return [w, h]
}
