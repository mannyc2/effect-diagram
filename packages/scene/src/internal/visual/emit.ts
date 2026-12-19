/**
 * Stage 2: a prepared visual drawn as a scene, with live poses, opacities and paints by id and the camera. Every
 * container with an id, a pose or an opacity is a scene group; a leaf is its marks. A posed node's map is kept on the
 * way down, so connectors and callouts find their ends where their nodes are drawn and rubber-band their routes. A
 * mark draws the part of the nearest id given (`withId`: its own leaf's, else the container's it sits in), which is
 * what a press finds and a drag holds; a scene brought in (`fromScene`) keeps its marks' parts as they are.
 *
 * A visual that lays out as the prepared one (`sameLayout`) is drawn at its layout, repainted (`repaint`): no id is
 * named anew, so each mark keeps the id Stage 1 gave it.
 */
import * as Array from "effect/Array"
import type * as Look from "../look/lookTypes.ts"
import { ID, move, times } from "../scene/outline.ts"
import * as Plain from "../scene/scene.ts"
import type * as Scene from "../scene/sceneTypes.ts"
import { isPath } from "../scene/sceneTypes.ts"
import { originIn, poseMatrix } from "../scene/space.ts"
import { type DrawnAs, isMarksLeaf, isNoneLeaf, type Laid, type Leaf, leafIs, walk } from "./laid.ts"
import { repaintLeaf } from "./leaf.ts"
import { beside, drawLink, type Drawn, type Sink } from "./links.ts"
import { marked } from "./markers.ts"
import { isBackdrop, isCustom, isFromScene, isLink, layoutChildren, type Node, sameLayout } from "./node.ts"
import type { EvaluateOptions } from "./visualTypes.ts"

/** What Stage 2 needs of a preparation. */
export interface Prepared {
  readonly root: Laid
  readonly look: Look.Look
  readonly width: number
  readonly height: number
  /** Every id the tree gives: what a mark drawn beside a node's own steps aside from (`apart`). */
  readonly taken: ReadonlySet<string>
}

/** What a live override finds a node by: its names, its id, and the id it was given (one given twice is drawn apart). */
const keysOf = (l: Laid): ReadonlyArray<string> => {
  const keys = l.names.includes(l.id) ? l.names : [...l.names, l.id]
  return l.ownId === undefined || keys.includes(l.ownId) ? keys : [...keys, l.ownId]
}

const lookup = <A>(map: ReadonlyMap<string, A> | undefined, l: Laid): A | undefined => {
  if (map === undefined) return undefined
  for (const k of keysOf(l)) {
    const found = map.get(k)
    if (found !== undefined) return found
  }
  return undefined
}

const withOpacity = (paint: Scene.Paint | undefined, opacity: number | undefined): Scene.Paint | undefined =>
  opacity === undefined ? paint : { ...paint, opacity: (paint?.opacity ?? 1) * opacity }

const pathMarks = (id: string, leaf: Extract<Leaf, { _tag: "Path" }>, x: number, y: number, out: Drew) => {
  const { head, tail, ...paint } = leaf.paint
  const moved = move({ _tag: "Path", id, role: leaf.role, outline: leaf.outline }, x, y)
  if (!isPath(moved)) return []
  const ink = { color: paint.stroke ?? "edge", width: paint.strokeWidth ?? 1 }
  const drawn = marked(id, moved.outline, { head, tail }, out.look, ink, { role: leaf.role })
  return [{ ...moved, outline: drawn.outline, paint, label: leaf.label }, ...beside(out.taken, drawn.marks)]
}

/** A mark a scene leaf brings, under the id it is drawn with, in its group as that is drawn. */
const drawnWith = (m: Scene.Mark, as: DrawnAs): Scene.Mark => {
  const id = as.marks.get(m.id) ?? m.id
  const group = m.group === undefined ? undefined : as.groups.get(m.group)
  return id === m.id && group === undefined ? m : { ...m, id, ...(group === undefined ? {} : { group }) }
}

/** A group a scene leaf brings, under the id it is drawn with, hung from `under` where it hangs from none. */
const broughtGroup = (g: Scene.Group, as: DrawnAs | undefined, under: string | undefined): Scene.Group => {
  const id = as?.groups.get(g.id) ?? g.id
  const parent = g.parent === undefined ? under : (as?.groups.get(g.parent) ?? g.parent)
  return id === g.id && parent === g.parent ? g : { ...g, id, ...(parent === undefined ? {} : { parent }) }
}

/** What a leaf's marks are drawn with: the look, and the ids the tree gives. */
type Drew = Pick<Out, "look" | "taken">

const isRectLeaf = /*#__PURE__*/ leafIs("Rect")
const isEllipseLeaf = /*#__PURE__*/ leafIs("Ellipse")
const isPathLeaf = /*#__PURE__*/ leafIs("Path")
const isTextLeaf = /*#__PURE__*/ leafIs("Text")
const isImageLeaf = /*#__PURE__*/ leafIs("Image")
const isIconLeaf = /*#__PURE__*/ leafIs("Icon")

/** A leaf of marks as they are. */
type Bulk = Extract<Leaf, { readonly _tag: "Marks" }>

/**
 * A shape leaf's mark in its box: a rectangle, an ellipse, a path, a text, an image or an icon. Guards, not a matcher,
 * as every case reads the box: a matcher's cases would be made again for every leaf drawn.
 */
const shapeMarks = (
  l: Laid,
  leaf: Exclude<Leaf, Bulk | { readonly _tag: "None" }>,
  box: Scene.Box,
  out: Drew
): ReadonlyArray<Scene.Mark> => {
  const { x, y, width, height } = box
  const id = l.id
  if (isTextLeaf(leaf)) {
    const at = leaf.anchor === "middle" ? x + width / 2 : leaf.anchor === "end" ? x + width : x
    return [{
      _tag: "Text",
      id,
      role: leaf.role,
      x: at,
      y: y + leaf.box.ascent,
      lines: leaf.box.lines,
      widths: leaf.box.widths,
      font: leaf.font,
      anchor: leaf.anchor,
      paint: leaf.paint
    }]
  }
  if (isRectLeaf(leaf)) {
    return [{
      _tag: "Rect",
      id,
      role: leaf.role,
      x,
      y,
      width,
      height,
      radius: leaf.radius,
      paint: leaf.paint,
      label: leaf.label
    }]
  }
  if (isPathLeaf(leaf)) return pathMarks(id, leaf, x, y, out)
  if (isEllipseLeaf(leaf)) {
    return [{
      _tag: "Ellipse",
      id,
      role: leaf.role,
      cx: x + width / 2,
      cy: y + height / 2,
      rx: width / 2,
      ry: height / 2,
      paint: leaf.paint,
      label: leaf.label
    }]
  }
  if (isImageLeaf(leaf)) return [{ ...leaf.image, id, x, y, width, height }]
  if (isIconLeaf(leaf)) {
    return [{
      _tag: "Icon",
      id,
      role: "node",
      x,
      y,
      size: Math.min(width, height),
      name: leaf.name,
      paint: leaf.paint
    }]
  }
  return leaf satisfies never
}

/**
 * A scene leaf's marks at its place. Marks laid where they were drawn, under their own ids, are the same marks:
 * scenes are immutable, so they're shared, not copied.
 */
const bulkMarks = (l: Laid, leaf: Bulk, box: Scene.Box): ReadonlyArray<Scene.Mark> => {
  const { x, y } = box
  const as = l.drawnAs
  return x === 0 && y === 0 && as === undefined
    ? leaf.marks
    : Array.map(leaf.marks, (m) => move(as === undefined ? m : drawnWith(m, as), x, y))
}

/** The pose a node is drawn with (an override first), its origin made a point of its box at rest. */
const poseOf = (l: Laid, o: EvaluateOptions, box: Scene.Box): Scene.Pose | undefined => {
  const pose = lookup(o.poses, l) ?? l.node.pose
  return pose === undefined ? undefined : { ...pose, origin: originIn(pose.origin, box) }
}

interface Out extends Sink {
  readonly look: Look.Look
  readonly groups: Array<Scene.Group>
  readonly links: Array<Drawn>
}

/** A leaf's marks drawn: a scene leaf's (`bulk`) as they are, a shape's with the node's part, paint and opacity. */
const leafOut = (
  l: Laid,
  o: EvaluateOptions,
  marks: ReadonlyArray<Scene.Mark>,
  bulk: boolean,
  group: string | undefined,
  pose: Scene.Pose | undefined,
  opacity: number | undefined,
  out: Out,
  part: string | undefined
) => {
  const paint = lookup(o.paints, l)
  for (const drawnMark of marks) {
    const m = part === undefined || bulk || drawnMark.part !== undefined ? drawnMark : { ...drawnMark, part }
    const painted = paint === undefined ? m.paint : { ...m.paint, ...paint }
    const drawn = withOpacity(painted, bulk ? undefined : opacity)
    // A mark nothing here changes (no group to join, no pose, its own paint) goes out as it is, uncopied.
    if ((group === undefined || m.group !== undefined) && (pose === undefined || bulk) && drawn === m.paint) {
      out.marks.push(m)
      continue
    }
    out.marks.push(Object.assign({}, m, {
      ...(group === undefined || m.group !== undefined ? {} : { group }),
      ...(pose === undefined || bulk ? {} : { pose }),
      // A mark with no paint keeps none: an absent field stays absent, so a scene leaf's marks come out as they went in.
      ...(drawn === undefined && !("paint" in m) ? {} : { paint: drawn })
    }))
  }
}

/**
 * Whether a node that holds others draws as a group of its own (it has an id, a pose or an opacity), and the group. A
 * scene leaf known only by a bound name, still, draws its marks as they are, its own groups kept: the name reaches it
 * (refs, connectors, a live pose by name), it doesn't wrap it, so a drawing taken apart into named parts compiles back
 * to itself.
 */
const groupOf = (
  l: Laid,
  group: string | undefined,
  pose: Scene.Pose | undefined,
  opacity: number | undefined,
  out: Out
): boolean => {
  const ownId = isFromScene(l.node) && l.node.id === undefined ? undefined : l.ownId
  if (ownId === undefined && pose === undefined && opacity === undefined) return false
  out.groups.push({
    id: l.id,
    ...(group === undefined ? {} : { parent: group }),
    ...(pose === undefined ? {} : { pose }),
    ...(opacity === undefined ? {} : { opacity })
  })
  return true
}

const visit = (
  l: Laid,
  x: number,
  y: number,
  group: string | undefined,
  matrix: Scene.Matrix | undefined,
  o: EvaluateOptions,
  out: Out,
  part?: string
): void => {
  const box = { x, y, width: l.width, height: l.height }
  const named = l.node.id === undefined ? part : l.ownId
  out.live.boxes.set(l, box)
  if (l.link !== undefined) {
    out.links.push({ l, group, frame: matrix })
    return
  }
  const pose = poseOf(l, o, box)
  const opacity = lookup(o.opacities, l) ?? l.node.opacity
  const own = pose === undefined ? matrix : times(matrix ?? ID, poseMatrix(pose, box))
  if (own !== undefined) out.live.matrices.set(l, own)
  // Each leaf's kind told once: it holds others (none of its own, or a scene's marks), or it draws a shape.
  const leaf = l.leaf
  const bulk = isMarksLeaf(leaf)
  const holds = bulk || isNoneLeaf(leaf)
  const grouped = holds && groupOf(l, group, pose, opacity, out)
  const inner = grouped ? l.id : group
  const drawnPose = grouped ? undefined : pose
  const drawnOpacity = grouped ? undefined : opacity
  if (bulk) {
    // A scene leaf's groups hang from its own group, else from the group it sits in.
    for (const g of leaf.groups) out.groups.push(broughtGroup(g, l.drawnAs, inner))
    leafOut(l, o, bulkMarks(l, leaf, box), true, inner, drawnPose, drawnOpacity, out, named)
  } else if (!holds) {
    leafOut(l, o, shapeMarks(l, leaf, box, out), false, inner, drawnPose, drawnOpacity, out, named)
  }
  for (const c of l.children) visit(c, x + c.x, y + c.y, inner, own, o, out, named)
}

/** A subtree drawn with its top-left at a point, for a link's label or a callout's content, in the link's frame. */
export const visitAt = (
  l: Laid,
  x: number,
  y: number,
  group: string | undefined,
  frame: Scene.Matrix | undefined,
  o: EvaluateOptions,
  out: Out
): void => visit(l, x, y, group, frame, o, out)

/**
 * The scene a visual that is one scene leaf draws: that scene itself, where nothing moves it, names it anew or
 * draws over it (no id, prefix, pose, opacity or live override, laid at its own size). So `fromScene(s)` alone
 * compiles back to `s`, its type, fit and every field kept: a drawing made elsewhere (a diagram type's) enters a
 * visual and leaves it unchanged.
 */
const wholeScene = (p: Prepared, o: EvaluateOptions): Scene.Scene | undefined => {
  const { node } = p.root
  if (!isFromScene(node) || node.prefix !== undefined || node.id !== undefined) return undefined
  const { scene } = node
  const still = node.pose === undefined && node.opacity === undefined && o.poses === undefined &&
    o.opacities === undefined && o.paints === undefined && o.camera === undefined
  const placed = p.root.x === 0 && p.root.y === 0 && p.width === scene.width && p.height === scene.height
  return still && placed ? scene : undefined
}

/**
 * The scene a whole scene with a visual drawn behind it keeps (`withBackdrop(fromScene(s), v)` at the root): `s`,
 * where nothing moves it, names it anew or draws over the drawing as a whole (as `wholeScene` asks), laid at its own
 * size. Its fields stay (type, fit, engine, layout, palette, points, defs, camera) and the marks and groups are
 * whatever the visual draws, then `s`'s own (which its scene leaf brings, as any scene leaf does): so a diagram's
 * drawing taken apart into a visual of its parts, under its emptied scene, compiles back to that drawing.
 */
const underScene = (p: Prepared, o: EvaluateOptions): Scene.Scene | undefined => {
  const { node } = p.root
  if (!isBackdrop(node) || node.id !== undefined || node.pose !== undefined || node.opacity !== undefined) {
    return undefined
  }
  const host = node.child
  if (!isFromScene(host) || host.prefix !== undefined || host.id !== undefined) return undefined
  const { scene } = host
  const still = host.pose === undefined && host.opacity === undefined && o.poses === undefined &&
    o.opacities === undefined && o.paints === undefined && o.camera === undefined
  const placed = p.root.x === 0 && p.root.y === 0 && p.width === scene.width && p.height === scene.height
  return still && placed ? scene : undefined
}

/** The scene a prepared visual draws, with the live overrides. */
export const evaluate = (p: Prepared, o: EvaluateOptions): Scene.Scene => {
  const whole = wholeScene(p, o)
  if (whole !== undefined) return whole
  const out: Out = {
    marks: [],
    groups: [],
    links: [],
    look: p.look,
    taken: p.taken,
    live: { boxes: new Map(), matrices: new Map() }
  }
  visit(p.root, p.root.x, p.root.y, undefined, undefined, o, out)
  for (const d of out.links) drawLink(d, p.look, o, out, visitAt)
  const under = underScene(p, o)
  if (under !== undefined) {
    return { ...under, marks: out.marks, ...(out.groups.length === 0 ? {} : { groups: out.groups }) }
  }
  const scene: Scene.Scene = {
    ...Plain.empty(p.width, p.height),
    type: "visual",
    engine: "visual",
    marks: out.marks,
    ...(out.groups.length === 0 ? {} : { groups: out.groups }),
    ...(o.camera === undefined ? {} : { camera: o.camera })
  }
  return Plain.repaint(scene, p.look)
}

/**
 * The laid nodes a node's own children were laid as, in `layoutChildren`'s order: not the frames a scope's surrounds
 * add, nor what a custom layout lays under its children (its routes and extra marks).
 */
const ownChildren = (l: Laid): ReadonlyArray<Laid> => {
  const own = Array.filter(l.children, (c) => c.role !== "extra")
  return isCustom(l.node) ? Array.drop(own, 1) : own
}

/**
 * A laid tree as `next` paints it: each laid node takes its node in `next` (the two zipped by `layoutChildren`), a
 * leaf the paint its node gives; what layout added of its own stays. Each link's nodes are the copies'. Undefined
 * where the trees part, which `sameLayout` rules out.
 */
const repainted = (root: Laid, next: Node, look: Look.Look): Laid | undefined => {
  const copies = new Map<Laid, Laid>()
  let torn = false
  const clone = (l: Laid, parent: Laid): Laid => {
    const out: Laid = { ...l, owner: { ...l.owner }, parent }
    copies.set(l, out)
    out.children = Array.map(l.children, (c) => clone(c, out))
    return out
  }
  const copy = (l: Laid, node: Node, parent: Laid | undefined): Laid => {
    const own = ownChildren(l)
    const nodes = layoutChildren(node)
    torn ||= own.length !== nodes.length
    const kids = new Map(Array.zip(own, nodes))
    const out: Laid = {
      ...l,
      node,
      leaf: l.node === node ? l.leaf : repaintLeaf(l.leaf, node, look),
      link: l.link === undefined || !isLink(node) ? l.link : node,
      owner: { ...l.owner },
      parent
    }
    copies.set(l, out)
    out.children = Array.map(l.children, (c) => {
      const n = kids.get(c)
      return n === undefined ? clone(c, out) : copy(c, n, out)
    })
    return out
  }
  const out = copy(root, next, undefined)
  walk(out, (l) => {
    const targets = l.targets
    if (targets !== undefined) l.targets = new Map(Array.map([...targets], ([k, t]) => [k, copies.get(t) ?? t]))
  })
  return torn ? undefined : out
}

/**
 * `next` drawn at a preparation's layout, when it lays out as the visual prepared (`sameLayout`): each node painted
 * as `next` paints it, under the id Stage 1 gave it. Undefined when `next` lays out otherwise.
 */
export const repaint = (p: Prepared, next: Node): Scene.Scene | undefined => {
  if (!sameLayout(p.root.node, next)) return undefined
  const root = repainted(p.root, next, p.look)
  return root === undefined ? undefined : evaluate({ ...p, root }, {})
}
