/**
 * Leaves measured: each atomic visual's size within its constraints and what it draws, in its own box. Text is
 * measured once here with the look's type scale; shapes that take the size they are given (a rectangle with no size
 * of its own, a backdrop) draw at whatever size their node ends up with.
 */
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Predicate from "effect/Predicate"
import type * as Look from "../look/lookTypes.ts"
import { boxOf, flatten, polyline, ringPoints } from "../scene/outline.ts"
import type * as Scene from "../scene/sceneTypes.ts"
import { fit, type Laid, laid, type Leaf, leafIs } from "./laid.ts"
import type * as N from "./node.ts"
import {
  isCircleNode,
  isEllipseNode,
  isIconNode,
  isImageNode,
  isLineNode,
  isPathNode,
  isPolygonNode,
  isRectNode,
  isTextNode
} from "./node.ts"
import type { BoxConstraints, ShapePaintOptions, TextOptions } from "./visualTypes.ts"

/** Who a leaf is: its qualified names, own id and prefix. */
export interface Named {
  readonly names: ReadonlyArray<string>
  readonly ownId: string | undefined
  readonly prefix: string
}

/** A shape's paint from its options, with defaults for what it leaves out. */
export const paintOf = (o: ShapePaintOptions, defaults: Scene.Paint = {}): Scene.Paint => {
  const out: { -readonly [K in keyof Scene.Paint]: Scene.Paint[K] } = { ...defaults }
  if (o.fill !== undefined) out.fill = o.fill
  if (o.stroke !== undefined) out.stroke = o.stroke
  if (o.strokeWidth !== undefined) out.strokeWidth = o.strokeWidth
  if (o.strokeScaling !== undefined) out.strokeScaling = o.strokeScaling
  if (o.dash !== undefined) out.dash = o.dash
  if (o.opacity !== undefined) out.opacity = o.opacity
  if (o.effect !== undefined) out.effect = o.effect
  if (o.blend !== undefined) out.blend = o.blend
  return out
}

/** A closed shape with neither fill nor stroke gets the look's surface and border. */
const shapePaint = (o: ShapePaintOptions, m: Look.Metrics): Scene.Paint =>
  o.fill === undefined && o.stroke === undefined
    ? paintOf(o, { fill: "surface", stroke: "border", strokeWidth: m.stroke.border })
    : paintOf(o)

/** An opacity given, as paint. */
const faded = (opacity: number | undefined): Scene.Paint => (opacity === undefined ? {} : { opacity })

/** A closed shape's node: a rectangle, a circle, an ellipse, a path or a polygon. */
const isShapeNode = /*#__PURE__*/ Predicate.or(
  /*#__PURE__*/ Predicate.or(isRectNode, isCircleNode),
  /*#__PURE__*/ Predicate.or(/*#__PURE__*/ Predicate.or(isEllipseNode, isPathNode), isPolygonNode)
)

/**
 * What a leaf node paints with, from its options and the look: what Stage 1 draws it with, and what a repaint draws a
 * node alike but for its paint with (`emit.ts`'s `repaint`). None for a node that draws no paint of its own. Guards,
 * not a matcher, as the cases read the look: a repaint runs this for every leaf.
 */
export const paintFor = (node: N.Node, look: Look.Look): Scene.Paint | undefined => {
  if (isShapeNode(node)) return shapePaint(node.options, look.metrics)
  if (isLineNode(node)) return paintOf(node.options, { stroke: "edge", strokeWidth: look.metrics.stroke.edge })
  if (isTextNode(node)) return { fill: node.options.fill ?? "text", ...faded(node.options.opacity) }
  if (isIconNode(node)) return { fill: node.options.color ?? "text", ...faded(node.options.opacity) }
  if (isImageNode(node)) return node.options.opacity === undefined ? undefined : faded(node.options.opacity)
  return undefined
}

/** A line's ends, which its paint carries to the markers drawn at them. */
const endsOf = (node: N.Node): Scene.Paint => {
  if (!isLineNode(node)) return {}
  const { head, tail } = node.options
  return { ...(head === undefined ? {} : { head }), ...(tail === undefined ? {} : { tail }) }
}

const isPathLeaf = /*#__PURE__*/ leafIs("Path")
const isImageLeaf = /*#__PURE__*/ leafIs("Image")

/** A leaf that carries its paint as it is: a rectangle's, an ellipse's, a text's or an icon's. */
const isPaintedLeaf = /*#__PURE__*/ Predicate.or(
  /*#__PURE__*/ Predicate.or(/*#__PURE__*/ leafIs("Rect"), /*#__PURE__*/ leafIs("Ellipse")),
  /*#__PURE__*/ Predicate.or(/*#__PURE__*/ leafIs("Text"), /*#__PURE__*/ leafIs("Icon"))
)

/** A leaf as Stage 1 laid it, painted as `node` (alike but for its paint) paints it. */
export const repaintLeaf = (leaf: Leaf, node: N.Node, look: Look.Look): Leaf => {
  const paint = paintFor(node, look)
  if (isPaintedLeaf(leaf)) return { ...leaf, paint: paint ?? {} }
  if (isPathLeaf(leaf)) return { ...leaf, paint: { ...paint, ...endsOf(node) } }
  if (isImageLeaf(leaf)) {
    const { paint: _, ...image } = leaf.image
    return { ...leaf, image: paint === undefined ? image : { ...image, paint } }
  }
  return leaf
}

const TYPE_STEPS = ["caption", "body", "label", "heading", "title"] as const

/** The font a text node draws in: its step of the look's scale (or its size), weight and face. */
export const fontOf = (o: TextOptions, m: Look.Metrics): Text.Font => {
  const step = typeof o.size === "string" && Array.contains(TYPE_STEPS, o.size) ? o.size : "body"
  const t = m.type[step]
  const own = typeof o.font === "object" ? o.font : undefined
  const base = own ?? (o.font === "mono" ? m.mono : m.font)
  const size = typeof o.size === "number" ? o.size : typeof o.size === "string" || own === undefined ? t.size : own.size
  const lineHeight = own?.lineHeight ?? t.line / t.size
  return { ...base, size, lineHeight, weight: o.weight ?? own?.weight ?? t.weight }
}

const leafOf = (node: N.Node, who: Named, width: number, height: number, leaf: Leaf, shape?: Laid["shape"]): Laid =>
  laid(node, { ...who, width, height, leaf, shape })

const role = (o: ShapePaintOptions, fallback: Scene.Role): Scene.Role => o.role ?? fallback

/** A rectangle: its own size, else the smallest it is given (a backdrop is given at least its host's). */
export const rect = (node: N.RectNode, c: BoxConstraints, who: Named, look: Look.Look): Laid => {
  const o = node.options
  const [w, h] = fit(
    c,
    o.width ?? Number.max(o.minWidth ?? 0, c.minW),
    o.height ?? Number.max(o.minHeight ?? 0, c.minH)
  )
  const radius = o.radius ?? 0
  const leaf: Leaf = {
    _tag: "Rect",
    radius,
    paint: paintFor(node, look) ?? {},
    role: role(o, "node"),
    label: o.ariaLabel
  }
  return leafOf(node, who, w, h, leaf, { _tag: "Rect", radius })
}

/** A circle or an ellipse, in the box of its diameters. */
export const ellipse = (node: N.CircleNode | N.EllipseNode, c: BoxConstraints, who: Named, look: Look.Look): Laid => {
  const o = node.options
  const [rx, ry] = isCircleNode(node)
    ? [node.options.radius, node.options.radius]
    : [node.options.rx, node.options.ry]
  const [w, h] = fit(c, 2 * Number.max(0, rx), 2 * Number.max(0, ry))
  const leaf: Leaf = { _tag: "Ellipse", paint: paintFor(node, look) ?? {}, role: role(o, "node"), label: o.ariaLabel }
  return leafOf(node, who, w, h, leaf, { _tag: "Ellipse" })
}

/** An outline moved so that its box starts at the origin, and that box. */
const normalized = (outline: Scene.Outline): { readonly outline: Scene.Outline; readonly box: Scene.Box } => {
  const rings = flatten(outline)
  const box = boxOf(ringPoints(rings))
  const dx = globalThis.Number.isFinite(box.x) ? -box.x : 0
  const dy = globalThis.Number.isFinite(box.y) ? -box.y : 0
  const shift = (v: number, i: number) => v + (i % 2 === 0 ? dx : dy)
  return {
    outline: {
      contours: Array.map(outline.contours, (c) => ({ points: Array.map(c.points, shift), closed: c.closed })),
      fillRule: outline.fillRule
    },
    box: globalThis.Number.isFinite(box.width) ? box : { x: 0, y: 0, width: 0, height: 0 }
  }
}

/** A path, a polygon or a line, drawn where its points are, its box starting at its own origin. */
export const path = (
  node: N.LineNode | N.PathNode | N.PolygonNode,
  c: BoxConstraints,
  who: Named,
  look: Look.Look
): Laid => {
  const outline = isPathNode(node)
    ? node.outline
    : isLineNode(node)
    ? polyline([node.from, node.to])
    : polyline(node.points, { closed: true })
  const n = normalized(outline)
  const lineLike = isLineNode(node)
  const [w, h] = fit(c, n.box.width, n.box.height)
  const leaf: Leaf = {
    _tag: "Path",
    outline: n.outline,
    paint: { ...paintFor(node, look), ...endsOf(node) },
    role: role(node.options, lineLike ? "edge" : "node"),
    label: node.options.ariaLabel
  }
  return leafOf(node, who, w, h, leaf, { _tag: "Poly", outline: n.outline })
}

/** Text measured at the look's type scale, wrapped at the widest it may be. */
export const text = (
  node: N.TextNode,
  c: BoxConstraints,
  who: Named,
  env: { readonly measure: Text.Measure; readonly look: Look.Look }
): Laid => {
  const o = node.options
  const font = fontOf(o, env.look.metrics)
  const limit = o.maxWidth ?? (globalThis.Number.isFinite(c.maxW) ? c.maxW : undefined)
  const box = env.measure({ text: node.content, font, maxWidth: limit, maxLines: o.maxLines })
  const [w, h] = fit(c, box.width, box.height)
  const paint = paintFor(node, env.look) ?? {}
  const leaf: Leaf = { _tag: "Text", box, font, anchor: o.align ?? "start", paint, role: o.role ?? "label" }
  return leafOf(node, who, w, h, leaf)
}

/** A picture in its box. */
export const image = (node: N.ImageNode, c: BoxConstraints, who: Named): Laid => {
  const o = node.options
  const [w, h] = fit(c, o.width, o.height)
  const leaf: Leaf = {
    _tag: "Image",
    image: {
      _tag: "Image",
      role: "node",
      href: node.href,
      ...(o.fit === undefined ? {} : { fit: o.fit }),
      ...(o.focus === undefined ? {} : { focus: o.focus }),
      ...(o.radius === undefined ? {} : { radius: o.radius }),
      ...(o.alt === undefined ? {} : { alt: o.alt }),
      ...(o.opacity === undefined ? {} : { paint: faded(o.opacity) })
    }
  }
  return leafOf(node, who, w, h, leaf, { _tag: "Rect", radius: o.radius ?? 0 })
}

/** An icon, square. */
export const icon = (node: N.IconNode, c: BoxConstraints, who: Named): Laid => {
  const o = node.options
  const side = o.size ?? 20
  const [w, h] = fit(c, side, side)
  const paint: Scene.Paint = { fill: o.color ?? "text", ...faded(o.opacity) }
  return leafOf(node, who, w, h, { _tag: "Icon", name: node.name, paint })
}

/**
 * A scene drawn as it is, at its own size, its marks and groups under their own ids: the ids they are drawn with (an
 * id's prefix, one drawn apart) are given once, by `ids.ts`.
 */
export const scene = (node: N.SceneNode, c: BoxConstraints, who: Named): Laid => {
  const s = node.scene
  const [w, h] = fit(c, s.width, s.height)
  return leafOf(node, who, w, h, { _tag: "Marks", marks: s.marks, groups: s.groups ?? [] })
}

/** A bulk leaf: its data encoded into marks under their own ids (`ids.ts` qualifies them), at its declared size. */
export const marks = (node: N.MarksNode, c: BoxConstraints, who: Named): Laid => {
  const [w, h] = fit(c, node.size.width, node.size.height)
  return leafOf(node, who, w, h, { _tag: "Marks", marks: node.marks(), groups: [] })
}

/** Nothing, at no size. */
export const empty = (node: N.Node, c: BoxConstraints, who: Named): Laid => {
  const [w, h] = fit(c, 0, 0)
  return leafOf(node, who, w, h, { _tag: "None" })
}
