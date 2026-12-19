/**
 * The nodes a visual is built of. Every node is an object on one prototype that makes it pipeable, inspectable and
 * comparable by structure (`Equal`, `Hash`): Stage 1's cache checks a hit with `Equal.equals`. A closure a node holds
 * (a bulk encoder, a custom solve) is stood for by its `(key, version)` pair, as the public contract says.
 *
 * Structure, not identity: two visuals built alike are `Equal` and hash alike, so the cache finds a subtree a new tree
 * shares with the last one, and checks the hit with `Equal.equals` (a 31-bit hash collides too often at scale to be
 * trusted alone); an inline closure is a new object on every render, and the pair is the author's promise that it does
 * the same thing. Refs and relations compare by their fields the same way. The hash of a node is kept per node (a pure
 * memo). Layout, not paint (`sameLayout`): two trees alike but for their paint's values lay out alike, so one laid out
 * once draws the other by repainting it (`emit.ts`'s `repaint`).
 */
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Equal from "effect/Equal"
import * as Hash from "effect/Hash"
import * as Inspectable from "effect/Inspectable"
import type * as Pipeable from "effect/Pipeable"
import { pipeArguments } from "effect/Pipeable"
import * as Predicate from "effect/Predicate"
import type * as Solver from "../../Solver.ts"
import type * as Scene from "../scene/sceneTypes.ts"
import {
  type AnchorExpr,
  type BoxAnchor,
  type BoxConstraints,
  type CalloutOptions,
  type CanvasOptions,
  type CircleOptions,
  type ConnectOptions,
  type EllipseOptions,
  type GridOptions,
  type IconOptions,
  type ImageOptions,
  type LineOptions,
  type Padding,
  type RectOptions,
  type Relation,
  type ShapePaintOptions,
  type StackOptions,
  type TextOptions,
  TypeId,
  type Visual
} from "./visualTypes.ts"

/** What every node may carry besides its kind: an id, bound names, an opacity, a pose and a place. */
export interface Common extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [TypeId]: TypeId
  /** Its own id (`withId`): its marks' and group's. */
  readonly id?: string | undefined
  /** The ref names bound to it (`bind`). */
  readonly names: ReadonlyArray<string>
  readonly opacity?: number | undefined
  readonly pose?: Scene.Pose | undefined
  /** Where its top-left goes in its parent (`place`). */
  readonly at?: Scene.Point | AnchorExpr | undefined
}

export interface Empty extends Common {
  readonly _tag: "Empty"
}
export interface RectNode extends Common {
  readonly _tag: "Rect"
  readonly options: RectOptions
}
export interface CircleNode extends Common {
  readonly _tag: "Circle"
  readonly options: CircleOptions
}
export interface EllipseNode extends Common {
  readonly _tag: "Ellipse"
  readonly options: EllipseOptions
}
export interface LineNode extends Common {
  readonly _tag: "Line"
  readonly from: Scene.Point
  readonly to: Scene.Point
  readonly options: LineOptions
}
export interface PathNode extends Common {
  readonly _tag: "Path"
  readonly outline: Scene.Outline
  readonly options: ShapePaintOptions
}
export interface PolygonNode extends Common {
  readonly _tag: "Polygon"
  readonly points: ReadonlyArray<Scene.Point>
  readonly options: ShapePaintOptions
}
export interface TextNode extends Common {
  readonly _tag: "Text"
  readonly content: string
  readonly options: TextOptions
}
export interface ImageNode extends Common {
  readonly _tag: "Image"
  readonly href: string
  readonly options: ImageOptions
}
export interface IconNode extends Common {
  readonly _tag: "Icon"
  readonly name: string
  readonly options: IconOptions
}
export interface SceneNode extends Common {
  readonly _tag: "FromScene"
  readonly scene: Scene.Scene
  readonly prefix?: string | undefined
}
export interface MarksNode extends Common {
  readonly _tag: "Marks"
  readonly key: string
  readonly version: number
  readonly size: Solver.Size
  readonly data: ReadonlyArray<unknown>
  /** The encoder, kept as given: what `sameLayout` compares by reference (`(key, version)` stands for it in `Equal`). */
  readonly encode: (datum: never, index: number) => Scene.Mark
  /** Every datum's mark, by the encoder. */
  readonly marks: () => ReadonlyArray<Scene.Mark>
}
interface Stack extends Common {
  readonly children: ReadonlyArray<Node>
  readonly options: StackOptions
}
export interface RowNode extends Stack {
  readonly _tag: "Row"
}
export interface ColumnNode extends Stack {
  readonly _tag: "Column"
}
/** A row or a column: its children one after another, across or down. */
export type StackNode = RowNode | ColumnNode
export interface GridNode extends Common {
  readonly _tag: "Grid"
  readonly children: ReadonlyArray<Node>
  readonly options: GridOptions
  /** Whether every column shares one width and every row one height (a facet's `resolve`). */
  readonly shared?: { readonly x: boolean; readonly y: boolean } | undefined
}
export interface ZStackNode extends Common {
  readonly _tag: "ZStack"
  readonly children: ReadonlyArray<Node>
  readonly anchor: BoxAnchor
}
export interface CanvasNode extends Common {
  readonly _tag: "Canvas"
  readonly children: ReadonlyArray<Node>
  readonly options: CanvasOptions
}
export interface CustomNode extends Common {
  readonly _tag: "Custom"
  readonly key: string
  readonly version: number
  readonly children: ReadonlyArray<{ readonly id: string; readonly visual: Visual }>
  /** The solve: a layout result, or an Effect of one; checked where it is run. */
  solve(measured: ReadonlyMap<string, Solver.Size>, constraints: BoxConstraints): unknown
}
export interface ConnectNode extends Common {
  readonly _tag: "Connect"
  readonly from: AnchorExpr
  readonly to: AnchorExpr
  readonly options: ConnectOptions
  readonly label?: Node | undefined
}
export interface CalloutNode extends Common {
  readonly _tag: "Callout"
  readonly target: AnchorExpr
  readonly content: Node
  readonly options: CalloutOptions
}
export interface PadNode extends Common {
  readonly _tag: "Pad"
  readonly child: Node
  readonly padding: Padding
}
export interface BackdropNode extends Common {
  readonly _tag: "Backdrop"
  readonly child: Node
  readonly backdrop: Node
}
export interface OverlayNode extends Common {
  readonly _tag: "Overlay"
  readonly child: Node
  readonly overlays: ReadonlyArray<Node>
}
export interface RelationsNode extends Common {
  readonly _tag: "Relations"
  readonly child: Node
  readonly relations: ReadonlyArray<Relation>
}
export interface QualifyNode extends Common {
  readonly _tag: "Qualify"
  readonly child: Node
  readonly prefix: string
}
export interface LocalNode extends Common {
  readonly _tag: "Local"
  readonly child: Node
}
export interface BesideNode extends Common {
  readonly _tag: "Beside"
  readonly self: Node
  readonly that: Node
  readonly direction: Scene.Point
  readonly gap: number
}

/** A node of any kind. */
export type Node =
  | Empty
  | RectNode
  | CircleNode
  | EllipseNode
  | LineNode
  | PathNode
  | PolygonNode
  | TextNode
  | ImageNode
  | IconNode
  | SceneNode
  | MarksNode
  | RowNode
  | ColumnNode
  | GridNode
  | ZStackNode
  | CanvasNode
  | CustomNode
  | ConnectNode
  | CalloutNode
  | PadNode
  | BackdropNode
  | OverlayNode
  | RelationsNode
  | QualifyNode
  | LocalNode
  | BesideNode

const { $is: nodeIs, $match: matchNode } = /*#__PURE__*/ Data.taggedEnum<Node>()

/** A node's matcher: one case per kind. Hoisted with module-level cases, it is one call that allocates nothing. */
export { matchNode }

// Each kind's guard, taken from the proxy once: a guard narrows, and a hoisted one allocates nothing.
export const isRectNode = /*#__PURE__*/ nodeIs("Rect")
export const isCircleNode = /*#__PURE__*/ nodeIs("Circle")
export const isEllipseNode = /*#__PURE__*/ nodeIs("Ellipse")
export const isLineNode = /*#__PURE__*/ nodeIs("Line")
export const isPathNode = /*#__PURE__*/ nodeIs("Path")
export const isPolygonNode = /*#__PURE__*/ nodeIs("Polygon")
export const isTextNode = /*#__PURE__*/ nodeIs("Text")
export const isImageNode = /*#__PURE__*/ nodeIs("Image")
export const isIconNode = /*#__PURE__*/ nodeIs("Icon")
export const isFromScene = /*#__PURE__*/ nodeIs("FromScene")
export const isMarksNode = /*#__PURE__*/ nodeIs("Marks")
export const isRow = /*#__PURE__*/ nodeIs("Row")
export const isColumn = /*#__PURE__*/ nodeIs("Column")
export const isGrid = /*#__PURE__*/ nodeIs("Grid")
export const isZStack = /*#__PURE__*/ nodeIs("ZStack")
export const isCanvas = /*#__PURE__*/ nodeIs("Canvas")
export const isCustom = /*#__PURE__*/ nodeIs("Custom")
export const isConnect = /*#__PURE__*/ nodeIs("Connect")
export const isCallout = /*#__PURE__*/ nodeIs("Callout")
export const isPad = /*#__PURE__*/ nodeIs("Pad")
export const isBackdrop = /*#__PURE__*/ nodeIs("Backdrop")
export const isOverlay = /*#__PURE__*/ nodeIs("Overlay")
export const isRelations = /*#__PURE__*/ nodeIs("Relations")
export const isQualify = /*#__PURE__*/ nodeIs("Qualify")
export const isLocal = /*#__PURE__*/ nodeIs("Local")
export const isBeside = /*#__PURE__*/ nodeIs("Beside")

/** A link: a connector or a callout, drawn once every node is placed. */
export const isLink = /*#__PURE__*/ Predicate.or(isConnect, isCallout)

/** A node's own fields, as it was built: everything but the brand. */
const fieldsOf = (node: Node): Record<string, unknown> => {
  const out: Record<string, unknown> = {}
  for (const [key, value] of entries(node)) {
    if (key !== TypeId) out[key] = Predicate.isFunction(value) ? "<function>" : value
  }
  return out
}

const json = (node: Node) => ({ _id: "Visual", ...fieldsOf(node) })

const Proto = {
  pipe() {
    // oxlint-disable-next-line prefer-rest-params -- Effect's pipeArguments reads the arguments object
    return pipeArguments(this, arguments)
  },
  toJSON(this: Node) {
    return json(this)
  },
  toString(this: Node) {
    return Inspectable.toStringUnknown(json(this))
  },
  [Inspectable.NodeInspectSymbol](this: Node) {
    return json(this)
  },
  [Equal.symbol](this: Node, that: Equal.Equal): boolean {
    return isNode(that) && nodeEquals(this, that)
  },
  [Hash.symbol](this: Node): number {
    return nodeHash(this)
  }
}

/** Whether a value is a node (any visual). */
export const isNode = (u: unknown): u is Node => Predicate.hasProperty(u, TypeId) && u[TypeId] === TypeId

/** A node's own fields: what a constructor gives (the prototype gives the rest). */
type Fields<N extends Node> =
  & Omit<N, typeof TypeId | "names" | "pipe" | "toJSON" | "toString" | typeof Inspectable.NodeInspectSymbol>
  & { readonly names?: ReadonlyArray<string> | undefined }

/** A node of a kind, with its fields. */
export const make = <N extends Node>(fields: Fields<N>): N =>
  Object.assign(Object.create(Proto), { [TypeId]: TypeId, names: [], ...fields })

/** The common fields `update` may change. */
export type Change = Partial<Pick<Common, "id" | "names" | "opacity" | "pose" | "at">>

/** A node with some of its common fields changed. */
export const update = <N extends Node>(node: N, change: Change): N => Object.assign(Object.create(Proto), node, change)

/** Nothing: what a value that is not a visual draws. */
const nothing: Empty = /*#__PURE__*/ make<Empty>({ _tag: "Empty" })

/** The node behind a public visual (every visual this module makes is one). */
export const nodeOf = (visual: Visual): Node => (isNode(visual) ? visual : nothing)

const none = (): ReadonlyArray<Node> => []
const childrenOf = (n: { readonly children: ReadonlyArray<Node> }) => n.children
const childOf = (n: { readonly child: Node }): ReadonlyArray<Node> => [n.child]

/**
 * A node's child nodes in the order layout lays them, and so numbers them (`ids.ts`): a backdrop before what it is
 * behind. The one order every walk of a tree takes (`emit.ts`'s repaint zips a laid tree with a node's by it); what
 * layout adds of its own (a custom layout's routes, a surround's frames) is no child of the node.
 */
export const layoutChildren: (n: Node) => ReadonlyArray<Node> = /*#__PURE__*/ matchNode({
  Empty: none,
  Rect: none,
  Circle: none,
  Ellipse: none,
  Line: none,
  Path: none,
  Polygon: none,
  Text: none,
  Image: none,
  Icon: none,
  FromScene: none,
  Marks: none,
  Row: childrenOf,
  Column: childrenOf,
  Grid: childrenOf,
  ZStack: childrenOf,
  Canvas: childrenOf,
  Custom: (n) => Array.map(n.children, (c) => nodeOf(c.visual)),
  Connect: (n) => (n.label === undefined ? [] : [n.label]),
  Callout: (n) => [n.content],
  Pad: childOf,
  Relations: childOf,
  Qualify: childOf,
  Local: childOf,
  Backdrop: (n) => [n.backdrop, n.child],
  Overlay: (n) => [n.child, ...n.overlays],
  Beside: (n) => [n.self, n.that]
})

/** An object's own string-keyed fields, in order (a node's are all its own and enumerable). */
export const entries = (o: object): ReadonlyArray<readonly [string, unknown]> =>
  Array.map(Array.filter(Reflect.ownKeys(o), Predicate.isString), (key) => [key, Reflect.get(o, key)] as const)

/** The fields compared: own enumerable ones, but the brand; closures only where no `(key, version)` stands for them. */
const fields = (o: object): ReadonlyArray<readonly [string, unknown]> => {
  const keyed = Predicate.hasProperty(o, "key") && Predicate.hasProperty(o, "version")
  return Array.filter(entries(o), ([key, value]) => key !== TypeId && !(keyed && Predicate.isFunction(value)))
}

/** Whether two objects of one prototype have equal fields, closures aside where a key and version stand for them. */
export const sameFields = (a: object, b: object): boolean => {
  if (a === b) return true
  const x = fields(a)
  const y = fields(b)
  if (x.length !== y.length) return false
  const other = new Map(y)
  return Array.every(x, ([key, value]) => other.has(key) && Equal.equals(value, other.get(key)))
}

/**
 * A hash of an object's fields, consistent with `sameFields`: each field's key and value hashed together, the fields
 * mixed by xor, so the order they were added in (a modifier before or after another) does not count, as it does not
 * for `sameFields`.
 */
export const fieldsHash = (o: object): number => {
  let mixed = 0
  for (const [key, value] of fields(o)) mixed ^= Hash.combine(Hash.string(key), Hash.hash(value))
  return Hash.optimize(Hash.combine(Hash.string(o.constructor === Object ? "object" : "node"), mixed))
}

// A pure memo: a node is immutable, so its hash never changes; with or without it the hash is the same.
const hashes = /*#__PURE__*/ new WeakMap<object, number>()

/** Two nodes of one kind with equal fields. */
export const nodeEquals = (a: object, b: object): boolean =>
  a === b || (Predicate.hasProperty(a, "_tag") && Predicate.isString(a._tag) && Predicate.isTagged(b, a._tag) &&
    nodeHash(a) === nodeHash(b) && sameFields(a, b))

/** A node's structural hash. */
export const nodeHash = (node: object): number => {
  const known = hashes.get(node)
  if (known !== undefined) return known
  const h = fieldsHash(node)
  hashes.set(node, h)
  return h
}

// ── Layout, not paint ────────────────────────────────────────────────────────

/**
 * Keys of a node's options, and a node's own `opacity`, that only paint: a change to one moves nothing. A stroke's
 * width is not one: a line's arrowheads are sized by it, and its outline cut back to them.
 */
const PAINT = /*#__PURE__*/ new Set(["fill", "stroke", "dash", "dashOffset", "opacity", "color"])

const isVisualNode = (u: unknown): u is { readonly _tag: string } =>
  Predicate.hasProperty(u, TypeId) && u[TypeId] === TypeId && Predicate.hasProperty(u, "_tag")

/** An object's own fields that hold something, in order. */
const given = (o: object): ReadonlyArray<readonly [string, unknown]> =>
  Array.filter(entries(o), ([, value]) => value !== undefined)

/**
 * The fields of a node layout reads: all but the brand, closures among them (compared by reference: a solve or an
 * encoder swapped is a new layout, whatever `(key, version)` says), and a bulk leaf's marks, which its data and
 * encoder make.
 */
const layoutFields = (n: { readonly _tag: string }): ReadonlyArray<readonly [string, unknown]> =>
  Array.filter(given(n), ([key]) => key !== TypeId && !(isMarksNode(n) && key === "marks"))

/** Two sets of fields with the same keys, each pair alike as `alike` says. */
const sameKeys = (
  x: ReadonlyArray<readonly [string, unknown]>,
  y: ReadonlyArray<readonly [string, unknown]>,
  alike: (key: string, a: unknown, b: unknown) => boolean
): boolean => {
  if (x.length !== y.length) return false
  const other = new Map(y)
  return Array.every(x, ([key, value]) => other.has(key) && alike(key, value, other.get(key)))
}

/** Two values alike for layout: nodes as `sameLayout` says, lists item by item, anything else by `Equal`. */
const alike = (x: unknown, y: unknown): boolean => {
  if (isVisualNode(x) && isVisualNode(y)) return sameLayout(x, y)
  if (Array.isArray(x) && Array.isArray(y)) return x.length === y.length && Array.every(x, (v, i) => alike(v, y[i]))
  return Equal.equals(x, y)
}

/** Options alike but for their paint's values: the same paint given, everything else equal. */
const paintAside = (x: unknown, y: unknown): boolean =>
  Predicate.isObject(x) && Predicate.isObject(y)
    ? sameKeys(given(x), given(y), (key, a, b) => PAINT.has(key) || alike(a, b))
    : Equal.equals(x, y)

/** A custom layout's children alike: the same ids, their visuals alike. */
const sameChildren = (x: unknown, y: unknown): boolean =>
  Array.isArray(x) && Array.isArray(y) && x.length === y.length &&
  Array.every(x, (c, i) => {
    const d: unknown = y[i]
    return Predicate.hasProperty(c, "id") && Predicate.hasProperty(d, "id") && c.id === d.id &&
      Predicate.hasProperty(c, "visual") && Predicate.hasProperty(d, "visual") && alike(c.visual, d.visual)
  })

/**
 * Whether two nodes lay out alike: of one kind, with the same fields, equal but for paint's values (in their options,
 * and their own opacity), which they give alike (a paint taken away, or an opacity given that makes a node a group,
 * is no paint-only change). A scene brought in, a bulk leaf's data, a relation and a ref compare whole; a closure by
 * reference.
 */
export const sameLayout = (a: object, b: object): boolean => {
  if (a === b) return true
  if (!isVisualNode(a) || !isVisualNode(b) || !Predicate.isTagged(b, a._tag)) return false
  const custom = isCustom(a)
  return sameKeys(layoutFields(a), layoutFields(b), (key, x, y) => {
    if (key === "opacity") return true
    if (key === "options") return paintAside(x, y)
    return custom && key === "children" ? sameChildren(x, y) : alike(x, y)
  })
}
