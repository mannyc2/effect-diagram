/**
 * Visual: a declarative 2D tree of shapes, text, bulk marks and containers, with Bluefish relations between nodes
 * anywhere in it, Fletcher / CeTZ anchors, live connectors and callouts, and layouts of one's own, compiled to a
 * `Scene` in two stages.
 *
 * Stage 1 (`prepare`, an Effect that needs `Text.TextMetrics`) measures and lays out: constraints go down and sizes
 * come up, as Flutter's `BoxConstraints`; every container owns the places of the children it places; relations
 * (`align`, `distribute`, `surround`) attach to a subtree with `withRelations`, each claiming the dimensions it
 * writes, and a second owner of one fails with `LayoutError("Overconstrained")` naming both. Relations run in the
 * order of what they read and write; a cycle among them fails with `LayoutError("Cycle")`. Connectors are routed at
 * rest, and every subtree whose layout depends on nothing outside it is kept for the next preparation by its
 * structural hash, checked with `Equal.equals` (a closure is stood for by its `(key, version)` pair).
 *
 * Stage 2 (`evaluate`, pure) draws the prepared visual with live poses, opacities and paints by id and the camera:
 * connectors and callouts follow their nodes, their routes rubber-banded rather than routed again.
 *
 * A visual's mode is in its type: `Visual<"sync">` compiles with `compileSync` and a measure; a visual holding an
 * async `customLayout` is `Visual<"async">`, which only `prepare` and `compile` take. Names bound with `bind` are
 * prefixed by `qualify` and sealed by `localize`, as in `diagrams`.
 *
 * @since 1.0.0
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { dual } from "effect/Function"
import * as Inspectable from "effect/Inspectable"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Result from "effect/Result"
import * as Arrange from "./internal/visual/arrange.ts"
import * as Emit from "./internal/visual/emit.ts"
import * as Layout from "./internal/visual/layout.ts"
import * as N from "./internal/visual/node.ts"
import * as Prep from "./internal/visual/prepare.ts"
import * as Refs from "./internal/visual/refs.ts"
import { PreparedTypeId } from "./internal/visual/visualTypes.ts"
import type {
  AnchorExpr,
  AnchorRef,
  BoxAnchor,
  CalloutOptions,
  CanvasOptions,
  CircleOptions,
  CombineMode,
  CompileOptions,
  ConnectOptions,
  CustomLayoutOptions,
  EllipseOptions,
  EvaluateOptions,
  FacetOptions,
  GridOptions,
  IconOptions,
  ImageOptions,
  LayoutResult,
  LineOptions,
  MarksOptions,
  Mode,
  Padding,
  PreparedVisual,
  RectOptions,
  Ref,
  Relation,
  ShapePaintOptions,
  StackOptions,
  TextOptions,
  Visual
} from "./internal/visual/visualTypes.ts"
import * as Look from "./Look.ts"
import type * as Scene from "./Scene.ts"
import { isLayoutError, LayoutError } from "./Solver.ts"

export { PreparedTypeId, RefTypeId, RelationTypeId, TypeId } from "./internal/visual/visualTypes.ts"
export type {
  AlignAxis,
  AlignOptions,
  AnchorExpr,
  AnchorRef,
  BoxAnchor,
  BoxConstraints,
  CalloutOptions,
  CanvasOptions,
  CircleOptions,
  Claim,
  CombineMode,
  CompileOptions,
  ConnectOptions,
  CustomLayoutOptions,
  Dimension,
  DistributeOptions,
  EllipseOptions,
  EvaluateOptions,
  FacetOptions,
  GridOptions,
  IconOptions,
  ImageOptions,
  LayoutResult,
  LineOptions,
  MarksOptions,
  Mode,
  Padding,
  PreparedVisual,
  RectOptions,
  Ref,
  Relation,
  ShapePaintOptions,
  StackOptions,
  SurroundOptions,
  TextOptions,
  Visual
} from "./internal/visual/visualTypes.ts"

// ── 1. Guards ────────────────────────────────────────────────────────────────

/** Whether a value is a visual. */
export const isVisual = (u: unknown): u is Visual => N.isNode(u)

/** Whether a value is a ref. */
export const isRef: (u: unknown) => u is Ref = Refs.isRef

/**
 * Whether a value is a prepared visual: it carries the brand (`PreparedTypeId`), whether `prepare` made it or another
 * stage did (a diagram's drawing, `Diagram.Drawn.prepared`). Total: any value may be asked.
 */
export const isPreparedVisual = (u: unknown): u is PreparedVisual =>
  Predicate.hasProperty(u, PreparedTypeId) && u[PreparedTypeId] === PreparedTypeId

// ── 2. Constructors ──────────────────────────────────────────────────────────

const sync = (node: N.Node): Visual<"sync"> => N.visualOf<"sync">(node)

/** Nothing, at no size. */
export const empty: Visual<"sync"> = /*#__PURE__*/ sync(/*#__PURE__*/ N.make<N.Empty>({ _tag: "Empty", _mode: "sync" }))

/** A ref binding `name` (see `bind`); `select` gives a box of the prepared visual to use for it in `boxOf`. */
export const ref: (name: string, options?: { readonly select?: (prepared: PreparedVisual) => Scene.Box }) => Ref =
  Refs.ref

/** A rectangle: its own size, else the size it is given (a backdrop takes its host's). */
export const rect = (options: RectOptions): Visual<"sync"> =>
  sync(N.make<N.RectNode>({ _tag: "Rect", _mode: "sync", options }))

/** A circle. */
export const circle = (options: CircleOptions): Visual<"sync"> =>
  sync(N.make<N.CircleNode>({ _tag: "Circle", _mode: "sync", options }))

/** An ellipse. */
export const ellipse = (options: EllipseOptions): Visual<"sync"> =>
  sync(N.make<N.EllipseNode>({ _tag: "Ellipse", _mode: "sync", options }))

/** A line from one point to another, in its own coordinates. */
export const line = (from: Scene.Point, to: Scene.Point, options?: LineOptions): Visual<"sync"> =>
  sync(N.make<N.LineNode>({ _tag: "Line", _mode: "sync", from, to, options: options ?? {} }))

/** A path, its box starting where its outline does. */
export const path = (outline: Scene.Outline, options?: ShapePaintOptions): Visual<"sync"> =>
  sync(N.make<N.PathNode>({ _tag: "Path", _mode: "sync", outline, options: options ?? {} }))

/** A closed polygon. */
export const polygon = (points: ReadonlyArray<Scene.Point>, options?: ShapePaintOptions): Visual<"sync"> =>
  sync(N.make<N.PolygonNode>({ _tag: "Polygon", _mode: "sync", points, options: options ?? {} }))

/** Text, measured at the look's type scale and wrapped at the widest it may be. */
export const text = (content: string, options?: TextOptions): Visual<"sync"> =>
  sync(N.make<N.TextNode>({ _tag: "Text", _mode: "sync", content, options: options ?? {} }))

/** A picture. */
export const image = (href: string, options: ImageOptions): Visual<"sync"> =>
  sync(N.make<N.ImageNode>({ _tag: "Image", _mode: "sync", href, options }))

/** An icon by name. */
export const icon = (name: string, options?: IconOptions): Visual<"sync"> =>
  sync(N.make<N.IconNode>({ _tag: "Icon", _mode: "sync", name, options: options ?? {} }))

/**
 * A scene drawn as it is, at its size, its marks' and groups' ids kept; with an id, they take the id the node is drawn
 * with as a prefix (`x/m`). Brought in again, or beside another scene that holds the same ids, each of its ids drawn
 * already takes the first `#2`, `#3`, ... nothing holds (`m#2`, or `x#2/m` under `x` again), its marks' groups
 * following theirs. A node drawn as a mark whose id or number spells one of its marks (or as a group, one of its
 * groups) is drawn apart instead, so a drawing taken apart into scene leaves compiles back to itself.
 */
export const fromScene = (scene: Scene.Scene, options?: { readonly id?: string | undefined }): Visual<"sync"> =>
  sync(N.make<N.SceneNode>({ _tag: "FromScene", _mode: "sync", scene, prefix: options?.id, id: options?.id }))

/** A bulk leaf: one node of a declared size (a relayout boundary) holding a mark per datum. */
export const marks = <A>(options: MarksOptions<A>): Visual<"sync"> =>
  sync(N.make<N.MarksNode>({
    _tag: "Marks",
    _mode: "sync",
    key: options.key,
    version: options.version,
    size: options.size,
    data: options.data,
    encode: options.encode,
    marks: () => Array.map(options.data, (d, i) => options.encode(d, i))
  }))

const nodesOf = (children: ReadonlyArray<Visual>): ReadonlyArray<N.Node> => Array.map(children, N.nodeOf)

const stack = <Ms extends Mode>(
  tag: "Row" | "Column",
  children: ReadonlyArray<Visual<Ms>>,
  options: StackOptions | undefined
): Visual<CombineMode<Ms>> => {
  const nodes = nodesOf(children)
  return N.visualOf(N.make<N.StackNode>({ _tag: tag, _mode: N.modeOf(nodes), children: nodes, options: options ?? {} }))
}

/** Children side by side, left to right, `gap` apart, aligned across. */
export const row = <Ms extends Mode = "sync">(
  children: ReadonlyArray<Visual<Ms>>,
  options?: StackOptions
): Visual<CombineMode<Ms>> => stack("Row", children, options)

/** Children one under another, `gap` apart, aligned across. */
export const column = <Ms extends Mode = "sync">(
  children: ReadonlyArray<Visual<Ms>>,
  options?: StackOptions
): Visual<CombineMode<Ms>> => stack("Column", children, options)

/** Children in rows of `columns`, each column as wide as its widest cell and each row as tall as its tallest. */
export const grid = <Ms extends Mode = "sync">(
  children: ReadonlyArray<Visual<Ms>>,
  options: GridOptions
): Visual<CombineMode<Ms>> => {
  const nodes = nodesOf(children)
  return N.visualOf(N.make<N.GridNode>({ _tag: "Grid", _mode: N.modeOf(nodes), children: nodes, options }))
}

/** Children on top of each other, at the anchor (default `"center"`) of the box of the largest. */
export const zStack = <Ms extends Mode = "sync">(
  children: ReadonlyArray<Visual<Ms>>,
  options?: { readonly anchor?: BoxAnchor | undefined }
): Visual<CombineMode<Ms>> => {
  const nodes = nodesOf(children)
  const anchor = options?.anchor ?? "center"
  return N.visualOf(N.make<N.ZStackNode>({ _tag: "ZStack", _mode: N.modeOf(nodes), children: nodes, anchor }))
}

/** Children where `place` or relations put them (else at the origin); the canvas holds them all. */
export const canvas = <Ms extends Mode = "sync">(
  children: ReadonlyArray<Visual<Ms>>,
  options?: CanvasOptions
): Visual<CombineMode<Ms>> => {
  const nodes = nodesOf(children)
  return N.visualOf(
    N.make<N.CanvasNode>({ _tag: "Canvas", _mode: N.modeOf(nodes), children: nodes, options: options ?? {} })
  )
}

/** Small multiples: a cell per datum in a grid, cells sharing one width and height unless `resolve` keeps their own. */
export const facet = <A>(options: FacetOptions<A>): Visual => {
  const nodes = Array.map(options.data, (d, i) => N.nodeOf(options.render(d, i)))
  const scale = options.resolve?.scale
  return N.visualOf(N.make<N.GridNode>({
    _tag: "Grid",
    _mode: N.modeOf(nodes),
    children: nodes,
    options: { columns: options.columns ?? Number.max(1, nodes.length), gap: options.gap },
    shared: { x: scale?.x !== "independent", y: scale?.y !== "independent" }
  }))
}

const labelNode = (label: string | Visual<"sync"> | undefined): N.Node | undefined =>
  label === undefined
    ? undefined
    : typeof label === "string"
    ? N.nodeOf(text(label, { size: "label", fill: "text2" }))
    : N.nodeOf(label)

/** A connector between two anchors, routed at rest and rubber-banded live; attach it with `withOverlay`. */
export const connect = (
  from: AnchorRef | AnchorExpr,
  to: AnchorRef | AnchorExpr,
  options?: ConnectOptions
): Visual<"sync"> =>
  sync(N.make<N.ConnectNode>({
    _tag: "Connect",
    _mode: "sync",
    from,
    to,
    options: options ?? {},
    id: options?.id,
    label: labelNode(options?.label)
  }))

/** Content centred on an anchor (default above its target) with a leader to the target; attach with `withOverlay`. */
export const callout = (
  target: AnchorRef | AnchorExpr,
  content: Visual<"sync">,
  options?: CalloutOptions
): Visual<"sync"> =>
  sync(N.make<N.CalloutNode>({
    _tag: "Callout",
    _mode: "sync",
    target,
    content: N.nodeOf(content),
    options: options ?? {},
    id: options?.id
  }))

/** Refs aligned on an axis, to the first (default) or to the least, greatest or mean value among them. */
export const align: (
  axis: Refs.Align["axis"],
  refs: ReadonlyArray<Ref>,
  options?: Parameters<typeof Refs.align>[2]
) => Relation = Refs.align

/** Refs spaced along an axis in the order given, by a fixed gap or evenly between the first and the last. */
export const distribute: (
  axis: "horizontal" | "vertical",
  refs: ReadonlyArray<Ref>,
  options: Parameters<typeof Refs.distribute>[2]
) => Relation = Refs.distribute

/** A frame drawn around refs, with padding and a label; it moves none of them. */
export const surround: (refs: ReadonlyArray<Ref>, options?: Parameters<typeof Refs.surround>[1]) => Relation =
  Refs.surround

/** The anchor algebra (Fletcher / CeTZ): points between, across and off other anchors, resolved where nodes are drawn. */
export const Anchor: {
  /** The point between two anchors at `t` (0 at `a`, 1 at `b`). */
  readonly lerp: (a: AnchorRef | AnchorExpr, b: AnchorRef | AnchorExpr, t: number) => AnchorExpr
  /** TikZ's `-|`: `b`'s x at `a`'s y. */
  readonly hv: (a: AnchorRef | AnchorExpr, b: AnchorRef | AnchorExpr) => AnchorExpr
  /** TikZ's `|-`: `a`'s x at `b`'s y. */
  readonly vh: (a: AnchorRef | AnchorExpr, b: AnchorRef | AnchorExpr) => AnchorExpr
  /** An anchor moved by `dx`, `dy`. */
  readonly offset: (a: AnchorRef | AnchorExpr, dx: number, dy: number) => AnchorExpr
} = { lerp: Refs.lerp, hv: Refs.hv, vh: Refs.vh, offset: Refs.offset }

/**
 * A layout of one's own over measured children (PAT-19): `solve` gets each child's size and the constraints and
 * places them. `(key, version)` stands for `solve` in the Stage-1 cache: bump `version` whenever `solve` changes.
 * With `mode: "sync"` the solve returns its result; otherwise (the default) it returns an Effect.
 */
export const customLayout = <M extends Mode = "async">(options: CustomLayoutOptions<M>): Visual<M> => {
  const kids = Array.map(options.children, (c) => N.nodeOf(c.visual))
  return N.visualOf<M>(N.make<N.CustomNode>({
    _tag: "Custom",
    _mode: options.mode === "sync" && N.modeOf(kids) === "sync" ? "sync" : "async",
    key: options.key,
    version: options.version,
    children: options.children,
    solve: options.solve
  }))
}

// ── 3. Combinators ───────────────────────────────────────────────────────────

const first = (args: IArguments | ReadonlyArray<unknown>) => isVisual(args[0])

const change = <M extends Mode>(self: Visual<M>, fields: N.Change): Visual<M> =>
  N.visualOf<M>(N.update(N.nodeOf(self), fields))

/** Binds a ref's name to the visual, for relations, anchors, poses and `boxOf`. */
export const bind: {
  (ref: Ref): <M extends Mode>(self: Visual<M>) => Visual<M>
  <M extends Mode>(self: Visual<M>, ref: Ref): Visual<M>
} = /*#__PURE__*/ dual(
  2,
  <M extends Mode>(self: Visual<M>, r: Ref): Visual<M> => change(self, { names: [...N.nodeOf(self).names, r.id] })
)

/** Prefixes every name bound inside with `prefix.` (`diagrams`' `.>>`); inside, the short names still find them. */
export const qualify: {
  (prefix: string): <M extends Mode>(self: Visual<M>) => Visual<M>
  <M extends Mode>(self: Visual<M>, prefix: string): Visual<M>
} = /*#__PURE__*/ dual(2, <M extends Mode>(self: Visual<M>, prefix: string): Visual<M> => {
  const child = N.nodeOf(self)
  return N.visualOf<M>(N.make<N.QualifyNode>({ _tag: "Qualify", _mode: child._mode, child, prefix }))
})

/** Seals the names bound inside: relations, connectors and `boxOf` outside it cannot see them. */
export const localize = <M extends Mode>(self: Visual<M>): Visual<M> => {
  const child = N.nodeOf(self)
  return N.visualOf<M>(N.make<N.LocalNode>({ _tag: "Local", _mode: child._mode, child }))
}

/** Room around the visual. */
export const pad: {
  (padding: Padding): <M extends Mode>(self: Visual<M>) => Visual<M>
  <M extends Mode>(self: Visual<M>, padding: Padding): Visual<M>
} = /*#__PURE__*/ dual(2, <M extends Mode>(self: Visual<M>, padding: Padding): Visual<M> => {
  const child = N.nodeOf(self)
  return N.visualOf<M>(N.make<N.PadNode>({ _tag: "Pad", _mode: child._mode, child, padding }))
})

/** Puts the visual's top-left at a point of its parent, or at an anchor (which its scope's relations settle). */
export const place: {
  (at: Scene.Point | AnchorExpr): <M extends Mode>(self: Visual<M>) => Visual<M>
  <M extends Mode>(self: Visual<M>, at: Scene.Point | AnchorExpr): Visual<M>
} = /*#__PURE__*/ dual(
  2,
  <M extends Mode>(self: Visual<M>, at: Scene.Point | AnchorExpr): Visual<M> => change(self, { at })
)

/**
 * Gives the visual an id: its mark's, or its group's when it holds others, and the stem the marks inside are numbered
 * from (`card:a.0`, `card:a.1.0`), so they keep their ids wherever the visual moves among others. An id given twice in
 * one drawing is drawn apart the second time (`card:a#2`, its marks `card:a#2.0`), and a live pose, opacity or paint
 * given by it reaches both. So is `v`, which the root holds as its number, and an id that spells one a scene brought
 * in (`fromScene`) holds for its kind (a mark's for a mark, a group's for a group): the scene keeps its marks' ids and
 * parts as they are. It is also the part (`Mark.part`) the marks it draws name, but where an id inside names theirs:
 * what a press finds (`Scene.hit`) and a drag holds (spec 08 §2).
 */
export const withId: {
  (id: string): <M extends Mode>(self: Visual<M>) => Visual<M>
  <M extends Mode>(self: Visual<M>, id: string): Visual<M>
} = /*#__PURE__*/ dual(2, <M extends Mode>(self: Visual<M>, id: string): Visual<M> => change(self, { id }))

/** Draws the visual at an opacity. */
export const withOpacity: {
  (opacity: number): <M extends Mode>(self: Visual<M>) => Visual<M>
  <M extends Mode>(self: Visual<M>, opacity: number): Visual<M>
} = /*#__PURE__*/ dual(2, <M extends Mode>(self: Visual<M>, opacity: number): Visual<M> => change(self, { opacity }))

/** Holds the visual in a pose (about its box's centre unless the pose names an origin); layout ignores it. */
export const withPose: {
  (pose: Scene.Pose): <M extends Mode>(self: Visual<M>) => Visual<M>
  <M extends Mode>(self: Visual<M>, pose: Scene.Pose): Visual<M>
} = /*#__PURE__*/ dual(2, <M extends Mode>(self: Visual<M>, pose: Scene.Pose): Visual<M> => change(self, { pose }))

/**
 * Draws a backdrop behind the visual, at the visual's size, or larger where the backdrop asks (a rectangle's own
 * `width`, `height`, `minWidth` or `minHeight`): the two then take the backdrop's size, the visual at its top left.
 * Anchors and connectors trace the backdrop's outline.
 */
export const withBackdrop: {
  (backdrop: Visual<"sync">): <M extends Mode>(self: Visual<M>) => Visual<M>
  <M extends Mode>(self: Visual<M>, backdrop: Visual<"sync">): Visual<M>
} = /*#__PURE__*/ dual(2, <M extends Mode>(self: Visual<M>, backdrop: Visual<"sync">): Visual<M> => {
  const child = N.nodeOf(self)
  return N.visualOf<M>(
    N.make<N.BackdropNode>({ _tag: "Backdrop", _mode: child._mode, child, backdrop: N.nodeOf(backdrop) })
  )
})

/** Draws overlays over the visual: connectors, callouts, or anything placed or related. */
export const withOverlay: {
  <Ms extends Mode = "sync">(
    overlays: ReadonlyArray<Visual<Ms>>
  ): <M extends Mode>(self: Visual<M>) => Visual<CombineMode<M | Ms>>
  <M extends Mode, Ms extends Mode = "sync">(
    self: Visual<M>,
    overlays: ReadonlyArray<Visual<Ms>>
  ): Visual<CombineMode<M | Ms>>
} = /*#__PURE__*/ dual(2, (self: Visual, overlays: ReadonlyArray<Visual>): Visual => {
  const child = N.nodeOf(self)
  const tops = nodesOf(overlays)
  return N.make<N.OverlayNode>({ _tag: "Overlay", _mode: N.modeOf([child, ...tops]), child, overlays: tops })
})

/** Attaches relations to the visual: they settle over the nodes bound inside it. */
export const withRelations: {
  (relations: ReadonlyArray<Relation>): <M extends Mode>(self: Visual<M>) => Visual<M>
  <M extends Mode>(self: Visual<M>, relations: ReadonlyArray<Relation>): Visual<M>
} = /*#__PURE__*/ dual(2, <M extends Mode>(self: Visual<M>, relations: ReadonlyArray<Relation>): Visual<M> => {
  const child = N.nodeOf(self)
  return N.visualOf<M>(N.make<N.RelationsNode>({ _tag: "Relations", _mode: child._mode, child, relations }))
})

/** How `beside` puts one visual against another. */
export interface BesideOptions {
  /** The direction `that` is put in, from `self`. */
  readonly direction: Scene.Point
  /** Room between them. */
  readonly gap?: number | undefined
}

/** `that` beside `self` along `direction`, touching (plus `gap`), their centres on one line (`diagrams`' `beside`). */
export const beside: {
  <M2 extends Mode>(
    that: Visual<M2>,
    options: BesideOptions
  ): <M1 extends Mode>(self: Visual<M1>) => Visual<CombineMode<M1 | M2>>
  <M1 extends Mode, M2 extends Mode>(
    self: Visual<M1>,
    that: Visual<M2>,
    options: BesideOptions
  ): Visual<CombineMode<M1 | M2>>
} = /*#__PURE__*/ dual(3, (self: Visual, that: Visual, options: BesideOptions): Visual => {
  const a = N.nodeOf(self)
  const b = N.nodeOf(that)
  return N.make<N.BesideNode>({
    _tag: "Beside",
    _mode: N.modeOf([a, b]),
    self: a,
    that: b,
    direction: options.direction,
    gap: options.gap ?? 0
  })
})

// ── 4. Eliminators and the two-stage compiler ────────────────────────────────

const isSolveEffect = (u: unknown): u is Effect.Effect<unknown, LayoutError> => Effect.isEffect(u)

/** An async custom layout's answer: its result, its own `LayoutError`, or `SolverFailed` for anything else. */
const answer = (ask: Prep.Solve): Effect.Effect<LayoutResult, LayoutError> => {
  const owner = `customLayout(${ask.node.key})`
  const failed = (detail: string) =>
    new LayoutError({ reason: "SolverFailed", node: ask.node.key, dimensions: [], owners: [owner], detail })
  const out = ask.node.solve(ask.measured, ask.c)
  return (isSolveEffect(out) ? out : Effect.succeed(out)).pipe(
    Effect.mapError((e) => isLayoutError(e) ? e : failed(Inspectable.toStringUnknown(e))),
    Effect.filterOrFail(Layout.isResult, () => failed("solve gave no LayoutResult"))
  )
}

const prepareWith = /*#__PURE__*/ Effect.fn("effect-diagram/Visual/prepare")(
  function*(self: Visual, options?: CompileOptions, retain = true) {
    const node = N.nodeOf(self)
    const look = options?.look ?? (yield* Look.Current)
    const metrics = yield* Text.TextMetrics
    const measure = yield* metrics.prepare(Prep.fontsOf(node, look)).pipe(
      Effect.orElseSucceed(() => Text.measureBuiltin)
    )
    const env = { measure, look }
    const sink = options?.sink ?? (yield* Observe.bound(Observe.PASS | Observe.CACHE | Observe.SOLVER))
    const solves: { known: Array<Prep.Solve>; pending: Array<Prep.Solve> } = { known: [], pending: [] }
    for (let n = 0; n < Prep.PASSES; n++) {
      const out = Prep.attempt(() => Prep.pass(node, options, env, metrics, solves, retain, sink, n))
      if (Result.isFailure(out)) return yield* out.failure
      if (out.success !== undefined) return out.success
      for (const ask of Prep.asked(solves)) solves.known.push({ ...ask, result: yield* answer(ask) })
    }
    return yield* Prep.stillAsking(node)
  }
)

/**
 * Stage 1: measures with `Text.TextMetrics`, lays out, settles relations, resolves anchors and routes connectors at
 * rest. `previous` reuses its unchanged subtrees. The options' `sink`, else the sink in effect (`Observe.Current`), is
 * told the stage-1 cache's answers, the relations' rounds and the boxes placed.
 */
export const prepare: {
  (options?: CompileOptions): (self: Visual) => Effect.Effect<PreparedVisual, LayoutError, Text.TextMetrics>
  (self: Visual, options?: CompileOptions): Effect.Effect<PreparedVisual, LayoutError, Text.TextMetrics>
} = /*#__PURE__*/ dual(first, (self: Visual, options?: CompileOptions) => prepareWith(self, options))

/**
 * Stage 2 (pure): the scene with live poses, opacities and paints by id and the camera; connectors rubber-band. A
 * prepared visual not made by `prepare` has nothing to draw live, so it gives its scene at rest; so does one given no
 * options, its scene at rest being the one Stage 1 evaluated.
 */
export const evaluate: {
  (options?: EvaluateOptions): (self: PreparedVisual) => Scene.Scene
  (self: PreparedVisual, options?: EvaluateOptions): Scene.Scene
} = /*#__PURE__*/ dual(
  (args) => isPreparedVisual(args[0]),
  (self: PreparedVisual, options?: EvaluateOptions): Scene.Scene =>
    Prep.isPrepared(self) && options !== undefined ? Emit.evaluate(self, options) : self.scene
)

/**
 * Whether two visuals lay out alike: equal but for their paint's values (fill, stroke, dash, dashOffset, opacity, a
 * text's or icon's colour, not a stroke's width), which they give alike. A scene brought in, a bulk leaf's data, a
 * relation and a ref compare whole, a closure (a custom layout's solve, a bulk leaf's encoder) by reference: drawn
 * from one, the other is a repaint (`repaint`), with no layout.
 */
export const sameLayout: {
  (that: Visual): (self: Visual) => boolean
  (self: Visual, that: Visual): boolean
} = /*#__PURE__*/ dual(2, (self: Visual, that: Visual): boolean => N.sameLayout(N.nodeOf(self), N.nodeOf(that)))

/**
 * Stage 2 for a visual that lays out as the one prepared (`sameLayout`): `next` drawn at the preparation's layout,
 * painted as it paints, each mark under the id Stage 1 gave it. `None` when `next` lays out otherwise (prepare it), or
 * the preparation was not made by `prepare`.
 */
export const repaint: {
  (next: Visual): (self: PreparedVisual) => Option.Option<Scene.Scene>
  (self: PreparedVisual, next: Visual): Option.Option<Scene.Scene>
} = /*#__PURE__*/ dual(
  2,
  (self: PreparedVisual, next: Visual): Option.Option<Scene.Scene> =>
    Prep.isPrepared(self) ? Option.fromUndefinedOr(Emit.repaint(self, N.nodeOf(next))) : Option.none()
)

// A compile's preparation is thrown away once its scene is out: it keeps nothing for a next (`retain` false).
const compileWith = /*#__PURE__*/ Effect.fn("effect-diagram/Visual/compile")(
  function*(self: Visual, options?: CompileOptions) {
    const prepared = yield* prepareWith(self, options, false)
    return prepared.scene
  }
)

/** Stage 1 and Stage 2 at once: the scene at rest. */
export const compile: {
  (options?: CompileOptions): (self: Visual) => Effect.Effect<Scene.Scene, LayoutError, Text.TextMetrics>
  (self: Visual, options?: CompileOptions): Effect.Effect<Scene.Scene, LayoutError, Text.TextMetrics>
} = /*#__PURE__*/ dual(first, (self: Visual, options?: CompileOptions) => compileWith(self, options))

/** What `compileSync` measures with, besides the compile options. */
export type CompileSyncOptions = CompileOptions & { readonly measure: Text.Measure }

/** Compiles a sync visual with a measure and no Effect; a `Visual<"async">` does not type-check. */
export const compileSync: {
  (options: CompileSyncOptions): (self: Visual<"sync">) => Result.Result<Scene.Scene, LayoutError>
  (self: Visual<"sync">, options: CompileSyncOptions): Result.Result<Scene.Scene, LayoutError>
} = /*#__PURE__*/ dual(2, (self: Visual<"sync">, options: CompileSyncOptions) => {
  const look = options.look ?? Look.standard
  const out = Prep.prepareSync(N.nodeOf(self), options, { measure: options.measure, look }, options.measure, false)
  return Result.map(out, (p) => p.scene)
})

/**
 * Stage 1 of a sync visual with a measure and no Effect, as `compileSync`, keeping the preparation: what a diagram's
 * drawing, a plain run, is prepared with. `previous` reuses its unchanged subtrees.
 */
export const prepareSync: {
  (options: CompileSyncOptions): (self: Visual<"sync">) => Result.Result<PreparedVisual, LayoutError>
  (self: Visual<"sync">, options: CompileSyncOptions): Result.Result<PreparedVisual, LayoutError>
} = /*#__PURE__*/ dual(
  2,
  (self: Visual<"sync">, options: CompileSyncOptions): Result.Result<PreparedVisual, LayoutError> =>
    Prep.prepareSync(
      N.nodeOf(self),
      options,
      { measure: options.measure, look: options.look ?? Look.standard },
      options.measure
    )
)

/** How far a prepared visual reaches from its centre along a direction (`diagrams`' envelope), by its marks' boxes. */
export const envelope: {
  (direction: Scene.Point): (self: PreparedVisual) => number
  (self: PreparedVisual, direction: Scene.Point): number
} = /*#__PURE__*/ dual(2, (self: PreparedVisual, direction: Scene.Point): number => {
  const [ux, uy] = Arrange.unit(direction)
  return Prep.envelopeOf(self.scene, self.size, ux, uy)
})

// ── Audit ────────────────────────────────────────────────────────────────────

/**
 * How a visual's marks are placed, counted mark by mark: the share a diagram's visual places by what it declares
 * (relations, containers, a solver) against what code places by hand.
 */
export interface Audit {
  /** Every mark the visual draws (a bulk leaf's data rows, a scene leaf's marks, one per shape). */
  readonly marks: number
  /**
   * Placed by what the visual declares: a row, column, grid, stack, pad, backdrop or overlay, `beside`, a relation
   * (`align`, `distribute`, `surround`), a connector or callout, or a bulk leaf's encoding of its data.
   */
  readonly relation: number
  /** Placed on a canvas a layout solver filled (`canvas(children, { solver })`). */
  readonly solver: number
  /** Placed by a layout of one's own (`customLayout`), or on a canvas no solver filled. */
  readonly custom: number
  /** Inside a scene leaf bound to no name and no id: placed by whatever drew that scene, which the visual can't see. */
  readonly opaque: number
}

type Placer = "relation" | "solver" | "custom"

const SHAPES: ReadonlySet<string> = /*#__PURE__*/ new Set([
  "Rect",
  "Circle",
  "Ellipse",
  "Line",
  "Path",
  "Polygon",
  "Text",
  "Image",
  "Icon"
])

const auditNode = (node: N.Node, placer: Placer, out: Record<keyof Audit, number>): void => {
  const add = (to: keyof Audit, n: number) => {
    out.marks += n
    out[to] += n
  }
  if (SHAPES.has(node._tag)) return add(placer, 1)
  switch (node._tag) {
    case "FromScene":
      return add(node.names.length > 0 || node.id !== undefined ? placer : "opaque", node.scene.marks.length)
    case "Marks":
      return add("relation", node.data.length)
    case "Canvas":
      for (const c of node.children) auditNode(c, node.options.solver === undefined ? "custom" : "solver", out)
      return
    case "Custom":
      for (const c of node.children) auditNode(N.nodeOf(c.visual), "custom", out)
      return
    case "Connect":
    case "Callout":
      add("relation", 1)
      for (const c of N.layoutChildren(node)) auditNode(c, "relation", out)
      return
    case "Qualify":
    case "Local":
      return auditNode(node.child, placer, out)
    default:
      for (const c of N.layoutChildren(node)) auditNode(c, "relation", out)
  }
}

/**
 * Counts how a visual's marks are placed (`Audit`): what its relations, containers and solvers place, what a layout
 * of one's own or a hand-placed canvas places, and what sits inside opaque scene leaves. A diagram's visual
 * (`Diagram.toVisual`) is held to a floor on the first two, per type.
 */
export const audit = (self: Visual): Audit => {
  const out = { marks: 0, relation: 0, solver: 0, custom: 0, opaque: 0 }
  auditNode(N.nodeOf(self), "relation", out)
  return out
}
