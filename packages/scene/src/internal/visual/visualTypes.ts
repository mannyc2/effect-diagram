/**
 * The types `Visual` shares with its implementation: the public model (refs, anchors, relations, options, the prepared
 * visual) and the nodes a visual is built of, which only this package reads.
 */
import type * as Observe from "@effect-diagram/doc/Observe"
import type * as Text from "@effect-diagram/text/Text"
import type * as Effect from "effect/Effect"
import type * as Inspectable from "effect/Inspectable"
import type * as Option from "effect/Option"
import type * as Pipeable from "effect/Pipeable"
import type * as Solver from "../../Solver.ts"
import type * as Look from "../look/lookTypes.ts"
import type * as Scene from "../scene/sceneTypes.ts"

/** The string brand every visual carries in an own field. */
export const TypeId = "~effect-diagram/scene/Visual" as const
export type TypeId = typeof TypeId
/** The string brand of a `Ref`. */
export const RefTypeId = "~effect-diagram/scene/VisualRef" as const
export type RefTypeId = typeof RefTypeId
/** The string brand of a `Relation`. */
export const RelationTypeId = "~effect-diagram/scene/VisualRelation" as const
export type RelationTypeId = typeof RelationTypeId
/** The string brand of a `PreparedVisual`. */
export const PreparedTypeId = "~effect-diagram/scene/PreparedVisual" as const
export type PreparedTypeId = typeof PreparedTypeId

/** Execution mode tag: `"sync"` compiles with `compileSync`; `"async"` needs `prepare` or `compile`. */
export type Mode = "sync" | "async"

/** The mode of heterogeneous children: `"async"` wins over `"sync"`. */
export type CombineMode<Ms extends Mode> = "async" extends Ms ? "async" : "sync"

/** One spatial degree of freedom of a box, owned by a container or by one relation. */
export type Dimension = "left" | "centerX" | "right" | "width" | "top" | "centerY" | "bottom" | "height"

/** A named spot on a box. */
export type BoxAnchor =
  | "topLeft"
  | "top"
  | "topRight"
  | "left"
  | "center"
  | "right"
  | "bottomLeft"
  | "bottom"
  | "bottomRight"

/** Size limits handed down through Stage 1, as Flutter's `BoxConstraints`. */
export interface BoxConstraints {
  /** Smallest width allowed. */
  readonly minW: number
  /** Largest width allowed (`Infinity` for none). */
  readonly maxW: number
  /** Smallest height allowed. */
  readonly minH: number
  /** Largest height allowed (`Infinity` for none). */
  readonly maxH: number
}

/** Uniform, axial, or per-side padding in world px. */
export type Padding =
  | number
  | { readonly x?: number | undefined; readonly y?: number | undefined }
  | {
    readonly top?: number | undefined
    readonly right?: number | undefined
    readonly bottom?: number | undefined
    readonly left?: number | undefined
  }

/** A claim a relation (or container) makes on one dimension of one node; two claims on one dimension conflict. */
export interface Claim {
  /** The relation's id. */
  readonly relation: string
  /** The node claimed. */
  readonly node: Ref
  /** The dimension claimed. */
  readonly dimension: Dimension
}

/** A named spot on a bound ref. */
export interface AnchorRef {
  readonly _tag: "AnchorRef"
  /** The ref the spot is on. */
  readonly ref: Ref
  /** The spot. */
  readonly spot: BoxAnchor
}

/** A composable Fletcher / CeTZ anchor expression, resolved where the nodes are drawn (Stage 2). */
export type AnchorExpr =
  | AnchorRef
  | { readonly _tag: "Angle"; readonly ref: Ref; readonly deg: number }
  | { readonly _tag: "Lerp"; readonly a: AnchorExpr; readonly b: AnchorExpr; readonly t: number }
  | { readonly _tag: "Hv"; readonly a: AnchorExpr; readonly b: AnchorExpr }
  | { readonly _tag: "Vh"; readonly a: AnchorExpr; readonly b: AnchorExpr }
  | { readonly _tag: "Offset"; readonly base: AnchorExpr; readonly dx: number; readonly dy: number }

/** A Bluefish reference: one visual node that takes part in relations, connectors and anchors across subtrees. */
export interface Ref extends Inspectable.Inspectable {
  readonly [RefTypeId]: RefTypeId
  /** The name the ref binds. */
  readonly id: string
  /** The middle of the top edge. */
  readonly top: AnchorRef
  /** The middle of the right edge. */
  readonly right: AnchorRef
  /** The middle of the bottom edge. */
  readonly bottom: AnchorRef
  /** The middle of the left edge. */
  readonly left: AnchorRef
  /** The middle of the box. */
  readonly center: AnchorRef
  /** The top-left corner. */
  readonly topLeft: AnchorRef
  /** The top-right corner. */
  readonly topRight: AnchorRef
  /** The bottom-left corner. */
  readonly bottomLeft: AnchorRef
  /** The bottom-right corner. */
  readonly bottomRight: AnchorRef
  /** The point of the node's outline at `deg` degrees clockwise from the right (screen y down). */
  readonly angle: (deg: number) => AnchorExpr
  /** A box of the prepared visual to use instead of the bound node's (for anchors and `boxOf`). */
  readonly select?: ((prepared: PreparedVisual) => Scene.Box) | undefined
}

/** A non-hierarchical relation between refs, with its claims on their dimensions. */
export interface Relation extends Inspectable.Inspectable {
  readonly [RelationTypeId]: RelationTypeId
  /** The relation's id, named in `LayoutError.owners`. */
  readonly id: string
  /** Which relation: `"Align"`, `"Distribute"` or `"Surround"`. */
  readonly _tag: string
  /** The dimensions the relation writes. */
  readonly claims: ReadonlyArray<Claim>
}

/** A declarative 2D visual tree: pipeable, inspectable, with its sync or async mode in its type. */
export interface Visual<out M extends Mode = Mode> extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [TypeId]: TypeId
  /** The mode, as a type: `"sync"` visuals compile without an Effect. */
  readonly _mode: M
  /** What kind of node this is. */
  readonly _tag: string
}

/** A visual after Stage 1: laid out, its connectors routed, ready to evaluate in Stage 2. */
export interface PreparedVisual extends Inspectable.Inspectable {
  readonly [PreparedTypeId]: PreparedTypeId
  /** The scene at rest (no live overrides). */
  readonly scene: Scene.Scene
  /** The laid-out size in world px. */
  readonly size: Solver.Size
  /**
   * The world box of a bound ref or an id visible from outside, at rest: where the layout put it. None for a name
   * nothing visible bears, for one two nodes bear, and for a connector's or a callout's (and its label's or
   * content's): the layout gives a link no room, so read where it is drawn from `scene` (`Scene.boundsOf`).
   */
  readonly boxOf: (ref: Ref | string) => Option.Option<Scene.Box>
}

/** Paint for any shape. */
export interface ShapePaintOptions {
  /** A colour or palette token. */
  readonly fill?: string | undefined
  /** A colour or palette token. */
  readonly stroke?: string | undefined
  /** Stroke width in world px. */
  readonly strokeWidth?: number | undefined
  /** Whether the stroke scales with zoom; carried once `Scene.Paint` has the field. */
  readonly strokeScaling?: "scale" | "fixed" | undefined
  /** Dash lengths. */
  readonly dash?: ReadonlyArray<number> | undefined
  /** Opacity in [0, 1]. */
  readonly opacity?: number | undefined
  /** Effects by name in the look's defs. */
  readonly effect?: string | ReadonlyArray<string> | undefined
  /** How the shape mixes with what is under it. */
  readonly blend?: Scene.BlendMode | undefined
  /** The mark's role (`"node"` unless given). */
  readonly role?: Scene.Role | undefined
  /** What the shape is, for readers who cannot see it. */
  readonly ariaLabel?: string | undefined
}

/** A rectangle. */
export interface RectOptions extends ShapePaintOptions {
  /**
   * Fixed width in world px; omitted, the rectangle takes the width it is given (a backdrop, a stretched slot). A
   * backdrop is never narrower than what it is behind: given a narrower width, it stretches to it.
   */
  readonly width?: number | undefined
  /** Fixed height in world px; omitted, the rectangle takes the height it is given. */
  readonly height?: number | undefined
  /** Smallest width. */
  readonly minWidth?: number | undefined
  /** Smallest height. */
  readonly minHeight?: number | undefined
  /** Corner radius in world px (default `0`). */
  readonly radius?: number | undefined
}

/** A circle. */
export interface CircleOptions extends ShapePaintOptions {
  /** Radius in world px (`>= 0`). */
  readonly radius: number
}

/** An ellipse. */
export interface EllipseOptions extends ShapePaintOptions {
  /** Horizontal semi-axis in world px. */
  readonly rx: number
  /** Vertical semi-axis in world px. */
  readonly ry: number
}

/** A line. */
export interface LineOptions extends ShapePaintOptions {
  /** The marker at the end (a look's marker name, such as `"arrow"`). */
  readonly head?: string | undefined
  /** The marker at the start. */
  readonly tail?: string | undefined
}

/** Text. */
export interface TextOptions {
  /** A size in px, or a step of the look's type scale (`"body"` unless given). */
  readonly size?: number | "caption" | "body" | "label" | "heading" | "title" | undefined
  /** The weight, over the step's. */
  readonly weight?: 400 | 500 | 600 | 700 | undefined
  /** The look's body or monospace face, or a font of one's own. */
  readonly font?: "body" | "mono" | Text.Font | undefined
  /** A colour or palette token (`"text"` unless given). */
  readonly fill?: string | undefined
  /** Which end of each line its x is at. */
  readonly align?: "start" | "middle" | "end" | undefined
  /** Wrapping width in world px (default: the largest width the text is given). */
  readonly maxWidth?: number | undefined
  /** Most lines; the rest is cut with an ellipsis. */
  readonly maxLines?: number | undefined
  /** Opacity in [0, 1]. */
  readonly opacity?: number | undefined
  /** The mark's role (`"label"` unless given). */
  readonly role?: Scene.Role | undefined
}

/** A picture. */
export interface ImageOptions {
  /** Width in world px. */
  readonly width: number
  /** Height in world px. */
  readonly height: number
  /** What the picture shows, for readers who cannot see it. */
  readonly alt?: string | undefined
  /** How the picture fills its box. */
  readonly fit?: Scene.ImageFit | undefined
  /** The point of the picture kept in view when cropped, as shares of its size. */
  readonly focus?: readonly [u: number, v: number] | undefined
  /** Corner radius. */
  readonly radius?: number | undefined
  /** Opacity in [0, 1]. */
  readonly opacity?: number | undefined
}

/** An icon. */
export interface IconOptions {
  /** Square side in world px (default `20`). */
  readonly size?: number | undefined
  /** A colour or palette token (`"text"` unless given). */
  readonly color?: string | undefined
  /** Opacity in [0, 1]. */
  readonly opacity?: number | undefined
}

/** A bulk leaf: many marks from data, in one node of a declared size (a relayout boundary). */
export interface MarksOptions<A> {
  /** Identifies the encoder for Stage-1 caching. */
  readonly key: string
  /** Bump it when the encoder changes: the pair `(key, version)` stands for the closure in cache keys. */
  readonly version: number
  /** The declared size. */
  readonly size: Solver.Size
  /** The data, each datum one mark. */
  readonly data: ReadonlyArray<A>
  /** A datum's mark, in the node's own coordinates. */
  readonly encode: (datum: A, index: number) => Scene.Mark
}

/** A row or a column. */
export interface StackOptions {
  /** Gap between adjacent children in world px (default `0`). */
  readonly gap?: number | undefined
  /** Cross-axis alignment (default `"start"`). */
  readonly align?: "start" | "center" | "end" | "stretch" | undefined
  /** Fixed width: a relayout boundary. */
  readonly width?: number | undefined
  /** Fixed height: a relayout boundary. */
  readonly height?: number | undefined
}

/** A grid. */
export interface GridOptions {
  /** Number of columns (`>= 1`). */
  readonly columns: number
  /** Uniform gap, or `[column, row]` gaps, in world px (default `0`). */
  readonly gap?: number | readonly [column: number, row: number] | undefined
  /** Cell alignment (default `"start"`). */
  readonly align?: "start" | "center" | "end" | "stretch" | undefined
}

/** A canvas: children at their own origin, where `place` puts them, or where relations move them. */
export interface CanvasOptions {
  /** Fixed width: a relayout boundary. */
  readonly width?: number | undefined
  /** Fixed height: a relayout boundary. */
  readonly height?: number | undefined
  /**
   * The layout solver that gave the children their places (`"layered"`), when one did: `audit` counts their marks as
   * placed by a solver, not by hand.
   */
  readonly solver?: string | undefined
}

/** An axis of `align`. */
export type AlignAxis = "left" | "centerX" | "right" | "top" | "centerY" | "bottom"

/** Options of `align`. */
export interface AlignOptions {
  /** The relation's id, for diagnostics. */
  readonly id?: string | undefined
  /** What the refs align to: the first ref (default), or the least, greatest or mean value among them. */
  readonly guide?: "first" | "min" | "max" | "mean" | undefined
}

/** Options of `distribute`. */
export interface DistributeOptions {
  /** The relation's id, for diagnostics. */
  readonly id?: string | undefined
  /** A fixed gap between neighbours, or `"even"` gaps across the span from the first to the last. */
  readonly spacing: number | "even"
}

/** Options of `surround`. */
export interface SurroundOptions extends ShapePaintOptions {
  /** The relation's id, for diagnostics and as the frame's mark id. */
  readonly id?: string | undefined
  /** Room between the refs and the frame (default `12`). */
  readonly padding?: Padding | undefined
  /** Corner radius (default the look's group radius). */
  readonly radius?: number | undefined
  /** A label on the frame. */
  readonly label?: string | Visual<"sync"> | undefined
  /** Where the label sits (default `"topLeft"`, inside the frame). */
  readonly labelPosition?: "topLeft" | "top" | "bottomLeft" | "bottom" | undefined
}

/** Options of `connect`. */
export interface ConnectOptions extends ShapePaintOptions {
  /** The connector's id: its path mark's. */
  readonly id?: string | undefined
  /** Geometry (default `"curved"`). */
  readonly route?: "straight" | "curved" | "orthogonal" | undefined
  /** Arrowheads (default `"end"`). */
  readonly arrow?: "none" | "start" | "end" | "both" | undefined
  /** The marker at the end, over `arrow`'s. */
  readonly head?: string | undefined
  /** The marker at the start, over `arrow`'s. */
  readonly tail?: string | undefined
  /** A label on the connector. */
  readonly label?: string | Visual<"sync"> | undefined
  /** Where along the path the label sits, as a share in [0, 1] (default `0.5`). */
  readonly labelPos?: number | undefined
  /** Which side of the path the label sits on (default `"auto"`). */
  readonly labelSide?: "auto" | "left" | "right" | "center" | undefined
  /** Room between the path and the label in world px (default `6`). */
  readonly labelSep?: number | undefined
  /** A gap where other connectors cross under this one. */
  readonly crossing?: "none" | "gap" | undefined
  /** What an endpoint snaps to: the node's outline (default), its box, or the anchor point exactly. */
  readonly snapTo?: "outline" | "box" | "exact" | undefined
}

/** Options of `callout`. */
export interface CalloutOptions extends ShapePaintOptions {
  /** The callout's id: its leader's mark id. */
  readonly id?: string | undefined
  /** Where the content's centre goes (default above the target). */
  readonly anchor?: AnchorExpr | Scene.Point | undefined
  /** The leader from the content to the target (default `"straight"`). */
  readonly leader?: "straight" | "elbow" | "curved" | "none" | undefined
  /** An arrowhead at the target (default `"none"`). */
  readonly arrow?: "none" | "target" | undefined
}

/** Small multiples: one cell per datum, in a grid, with Vega-Lite style shared or independent cell sizes. */
export interface FacetOptions<A> {
  /** The data, one cell each. */
  readonly data: ReadonlyArray<A>
  /** Number of columns (default: all in one row). */
  readonly columns?: number | undefined
  /** Uniform gap, or `[column, row]` gaps. */
  readonly gap?: number | readonly [column: number, row: number] | undefined
  /** Whether cells share one width (`x`) and one height (`y`), or keep their own (default shared). */
  readonly resolve?: {
    readonly scale?: {
      readonly x?: "shared" | "independent" | undefined
      readonly y?: "shared" | "independent" | undefined
    } | undefined
  } | undefined
  /** A datum's cell. */
  readonly render: (datum: A, index: number) => Visual
}

/** What a custom layout's solve gives: its size, its children's top-left corners, routes and extra marks. */
export interface LayoutResult {
  /** The layout's size. */
  readonly size: Solver.Size
  /** Each child's top-left corner, by child id. */
  readonly positions: ReadonlyMap<string, Scene.Point>
  /** Polylines drawn as edges, by id. */
  readonly routes?: ReadonlyMap<string, ReadonlyArray<Scene.Point>> | undefined
  /** Marks drawn under the children, in the layout's coordinates. */
  readonly extraMarks?: ReadonlyArray<Scene.Mark> | undefined
}

/** A layout of one's own over measured children (PAT-19's public seam). */
export interface CustomLayoutOptions<M extends Mode> {
  /** Identifies the solve for Stage-1 caching. */
  readonly key: string
  /** Bump it when `solve` changes: `(key, version)` stands for the closure in cache keys. */
  readonly version: number
  /** `"sync"` when `solve` returns its result; `"async"` (the default) when it returns an Effect. */
  readonly mode?: M | undefined
  /** The children, each with an id the result positions. */
  readonly children: ReadonlyArray<{ readonly id: string; readonly visual: Visual }>
  /** Places the measured children within the constraints. */
  readonly solve: (
    measured: ReadonlyMap<string, Solver.Size>,
    constraints: BoxConstraints
  ) => M extends "sync" ? LayoutResult : Effect.Effect<LayoutResult, Solver.LayoutError>
}

/** Options of `prepare` and `compile`. */
export interface CompileOptions {
  /** Top-level width limit in world px (default none). */
  readonly width?: number | undefined
  /** Top-level height limit in world px (default none). */
  readonly height?: number | undefined
  /** The look, over the default. */
  readonly look?: Look.Look | undefined
  /** A previous preparation whose unchanged subtrees are reused (Stage-1 cache). */
  readonly previous?: Option.Option<PreparedVisual> | PreparedVisual | undefined
  /**
   * Where the preparation says what it does (`Observe.Sink`): the stage-1 cache's hits and misses, the relations'
   * rounds, the placed boxes. Absent, it says nothing; `Visual.prepare` reads the sink in effect itself.
   */
  readonly sink?: Observe.Sink | undefined
}

/** Live overrides for Stage 2. */
export interface EvaluateOptions {
  /** Poses by bound ref id, mark or group id, or the id given, replacing each node's own pose. */
  readonly poses?: ReadonlyMap<string, Scene.Pose> | undefined
  /** Opacities by id. */
  readonly opacities?: ReadonlyMap<string, number> | undefined
  /** Paint overrides by id. */
  readonly paints?: ReadonlyMap<string, Partial<Scene.Paint>> | undefined
  /** The camera, as the scene's world-to-screen map; groups in `space: "viewport"` keep still. */
  readonly camera?: Scene.Matrix | undefined
}
