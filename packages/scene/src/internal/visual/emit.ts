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
import * as Record from "effect/Record"
import type * as Look from "../look/lookTypes.ts"
import { isPath } from "../scene/guards.ts"
import { ID, move, moveGroup, times } from "../scene/outline.ts"
import { combineDefs, defsApart } from "../scene/place.ts"
import * as Plain from "../scene/scene.ts"
import type * as Scene from "../scene/sceneTypes.ts"
import { originIn, poseMatrix } from "../scene/space.ts"
import { type DrawnAs, isMarkLeaf, isMarksLeaf, type Laid, walk } from "./laid.ts"
import { inBox, repaintLeaf } from "./leaf.ts"
import { beside, drawLink, type Drawn, type Sink } from "./links.ts"
import { marked } from "./markers.ts"
import { layoutChildren, type Node, sameLayout } from "./node.ts"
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

/** A leaf's mark, a line's ends drawn beside it as marks of their own. */
const withEnds = (m: Scene.Mark, out: Drew): ReadonlyArray<Scene.Mark> => {
  if (!isPath(m)) return [m]
  const { head, tail, ...paint } = m.paint ?? {}
  const ink = { color: paint.stroke ?? "edge", width: paint.strokeWidth ?? 1 }
  const drawn = marked(m.id, m.outline, { head, tail }, out.look, ink, { role: m.role })
  return [{ ...m, outline: drawn.outline, paint }, ...beside(out.taken, drawn.marks)]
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

/** A leaf's marks laid at `box`; what else a scene leaf brings, its definitions and its groups, hung from `under`, is added. */
const leafMarks = (l: Laid, box: Scene.Box, under: string | undefined, out: Out): ReadonlyArray<Scene.Mark> => {
  const { drawnAs, id, leaf } = l
  if (isMarkLeaf(leaf)) return withEnds(inBox(leaf.mark, id, box), out)
  if (!isMarksLeaf(leaf)) return []
  const { defs = {}, groups = [], marks } = leaf.defs === undefined ? leaf : defsApart(out.defs, leaf, out.look.defs)
  out.defs = combineDefs(out.defs, defs)
  if (leaf.palette !== undefined) out.palette = { ...leaf.palette, ...out.palette }
  const still = box.x === 0 && box.y === 0
  const own = new Set(Array.map(groups, (g) => g.id))
  // What is in a group moves with it, its clip and the point it turns about too.
  const stays = (group: string | undefined) => still || (group !== undefined && own.has(group))
  for (const g of groups) {
    out.groups.push(broughtGroup(stays(g.parent) ? g : moveGroup(g, box.x, box.y), drawnAs, under))
  }
  // Marks laid where they were drawn, under their own ids, are the same marks: scenes are immutable, so they're
  // shared, not copied.
  return still && drawnAs === undefined ? marks : Array.map(marks, (m) => {
    const drawn = drawnAs === undefined ? m : drawnWith(m, drawnAs)
    return stays(m.group) ? drawn : move(drawn, box.x, box.y)
  })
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
  /** The gradients, patterns and effects of the scenes brought in, and their colours by name, the first scene's first. */
  defs: Scene.Defs
  palette: Scene.Scene["palette"]
}

const leafOut = (
  l: Laid,
  o: EvaluateOptions,
  box: Scene.Box,
  group: string | undefined,
  pose: Scene.Pose | undefined,
  opacity: number | undefined,
  out: Out,
  part: string | undefined
) => {
  const paint = lookup(o.paints, l)
  const bulk = isMarksLeaf(l.leaf)
  for (const drawnMark of leafMarks(l, box, group, out)) {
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
 * Whether a node draws as a group of its own (it holds others and has an id, a pose or an opacity), and the group. A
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
  const ownId = l.node._tag === "FromScene" && l.node.id === undefined ? undefined : l.ownId
  if (isMarkLeaf(l.leaf) || (ownId === undefined && pose === undefined && opacity === undefined)) return false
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
  const grouped = groupOf(l, group, pose, opacity, out)
  const inner = grouped ? l.id : group
  if (l.leaf._tag !== "None") {
    leafOut(l, o, box, inner, grouped ? undefined : pose, grouped ? undefined : opacity, out, named)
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
  if (node._tag !== "FromScene" || node.prefix !== undefined || node.id !== undefined) return undefined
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
  if (node._tag !== "Backdrop" || node.id !== undefined || node.pose !== undefined || node.opacity !== undefined) {
    return undefined
  }
  const host = node.child
  if (host._tag !== "FromScene" || host.prefix !== undefined || host.id !== undefined) return undefined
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
    defs: {},
    palette: {},
    look: p.look,
    taken: p.taken,
    live: { boxes: new Map(), matrices: new Map() }
  }
  visit(p.root, p.root.x, p.root.y, undefined, undefined, o, out)
  for (const d of out.links) drawLink(d, p.look, o, out, visitAt)
  const under = underScene(p, o)
  const { effects = {}, fills = {} } = out.defs
  const drawn = {
    marks: out.marks,
    ...(out.groups.length === 0 ? {} : { groups: out.groups }),
    ...(Record.isEmptyRecord(fills) && Record.isEmptyRecord(effects) ? {} : { defs: out.defs })
  }
  if (under !== undefined) return { ...under, ...drawn, palette: { ...out.palette, ...under.palette } }
  const scene: Scene.Scene = {
    ...Plain.empty(p.width, p.height),
    type: "visual",
    engine: "visual",
    palette: out.palette,
    ...drawn,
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
  return l.node._tag === "Custom" ? Array.drop(own, 1) : own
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
      link: l.link === undefined || (node._tag !== "Connect" && node._tag !== "Callout") ? l.link : node,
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
