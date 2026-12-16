/**
 * The nodes a visual is built of. Every node is an object on one prototype that makes it pipeable, inspectable and
 * comparable by structure (`Equal`, `Hash`): Stage 1's cache checks a hit with `Equal.equals`. A closure a node holds
 * (a bulk encoder, a custom solve) is stood for by its `(key, version)` pair, as the public contract says.
 */
import * as Array from "effect/Array"
import * as Equal from "effect/Equal"
import * as Hash from "effect/Hash"
import * as Inspectable from "effect/Inspectable"
import type * as Pipeable from "effect/Pipeable"
import { pipeArguments } from "effect/Pipeable"
import * as Predicate from "effect/Predicate"
import type * as Solver from "../../Solver.ts"
import type * as Scene from "../scene/sceneTypes.ts"
import { entries, nodeEquals, nodeHash } from "./equal.ts"
import type {
  AnchorExpr,
  BoxAnchor,
  BoxConstraints,
  CalloutOptions,
  CanvasOptions,
  CircleOptions,
  ConnectOptions,
  EllipseOptions,
  GridOptions,
  IconOptions,
  ImageOptions,
  LineOptions,
  Mode,
  Padding,
  RectOptions,
  Relation,
  ShapePaintOptions,
  StackOptions,
  TextOptions,
  Visual
} from "./visualTypes.ts"
import { TypeId } from "./visualTypes.ts"

/** What every node may carry besides its kind: an id, bound names, an opacity, a pose and a place. */
export interface Common extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [TypeId]: TypeId
  readonly _mode: Mode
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
export interface StackNode extends Common {
  readonly _tag: "Row" | "Column"
  readonly children: ReadonlyArray<Node>
  readonly options: StackOptions
}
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
  /** The solve: a layout result, or an Effect of one for an async layout; checked where it is run. */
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
  | StackNode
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

/** A node's own fields, as it was built: everything but the brand. */
const fieldsOf = (node: Node): Record<string, unknown> => {
  const out: Record<string, unknown> = {}
  for (const [key, value] of entries(node)) {
    if (key !== TypeId && key !== "_mode") out[key] = Predicate.isFunction(value) ? "<function>" : value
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
export type Fields<N extends Node> =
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
const nothing: Empty = /*#__PURE__*/ make<Empty>({ _tag: "Empty", _mode: "sync" })

/** The node behind a public visual (every visual this module makes is one). */
export const nodeOf = (visual: Visual): Node => (isNode(visual) ? visual : nothing)

/** The public visual a node is, at a mode: the mode the combinator that made it computed. */
export function visualOf<M extends Mode>(node: Node): Visual<M>
export function visualOf(node: Node): Visual {
  return node
}

/**
 * A node's child nodes in the order layout lays them, and so numbers them (`ids.ts`): a backdrop before what it is
 * behind. The one order every walk of a tree takes (`emit.ts`'s repaint zips a laid tree with a node's by it); what
 * layout adds of its own (a custom layout's routes, a surround's frames) is no child of the node.
 */
export const layoutChildren = (n: Node): ReadonlyArray<Node> => {
  switch (n._tag) {
    case "Row":
    case "Column":
    case "Grid":
    case "ZStack":
    case "Canvas":
      return n.children
    case "Custom":
      return Array.map(n.children, (c) => nodeOf(c.visual))
    case "Connect":
      return n.label === undefined ? [] : [n.label]
    case "Callout":
      return [n.content]
    case "Pad":
    case "Relations":
    case "Qualify":
    case "Local":
      return [n.child]
    case "Backdrop":
      return [n.backdrop, n.child]
    case "Overlay":
      return [n.child, ...n.overlays]
    case "Beside":
      return [n.self, n.that]
    default:
      return []
  }
}

/** The mode of nodes together: async when any is. */
export const modeOf = (nodes: ReadonlyArray<Node>): Mode =>
  Array.some(nodes, (n) => n._mode === "async") ? "async" : "sync"
