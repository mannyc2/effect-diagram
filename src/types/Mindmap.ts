/**
 * A mind map: one root and the branches that grow from it, each branch a node with its words and, as Mermaid
 * lets an author choose, a shape. Drawn spread to both sides of the root, each first-level branch in a colour
 * of its own, or as an outline running down when the room is narrower than the spread.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/mindmap/db.ts, src/diagrams/mindmap/render.ts), Copyright (c)
 * 2026 kepano, MIT License; the licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 0.1.0
 */
import { Schema } from "effect"
import * as Part from "../internal/model/PartAnnotation.ts"
import * as Label from "../text/Label.ts"
import * as Prose from "../internal/text/Prose.ts"
import type { Mark, Of, Picture, Segment, Shape as MarkShape, Words } from "../model/Mark.ts"
import { r } from "../model/Mark.ts"
import * as Paint from "../picture/Paint.ts"
import * as Parts from "../internal/picture/Parts.ts"
import * as Frame from "../internal/kit/Frame.ts"
import * as Text from "../internal/kit/Text.ts"
import * as Problem from "../model/Problem.ts"
import * as Type from "../draw/Type.ts"
import * as Forming from "../internal/draw/Forming.ts"
import * as Algorithm from "../draw/Algorithm.ts"
import * as Outline from "../internal/draw/tree/Outline.ts"
import * as Sides from "../internal/draw/tree/Sides.ts"

export { Sized as Layout } from "../internal/types/Layout.ts"

/**
 * How a node is outlined: not at all, or one of Mermaid's brackets.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Shape = "none" | "rounded" | "square" | "circle" | "cloud" | "bang" | "hexagon"

/**
 * The outlines a node can take: none, rounded, square, circle, cloud, bang and hexagon.
 *
 * @stability stable
 * @category constants
 * @since 0.1.0
 */
export const SHAPES: ReadonlyArray<Shape> = ["none", "rounded", "square", "circle", "cloud", "bang", "hexagon"]

/**
 * One node of the map: its words, its outline and icon, and the branches that grow from it, in order.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Node = Readonly<{
  id: string
  text: string
  shape: Shape
  icon?: string
  class?: string
  children: ReadonlyArray<Node>
}>

/**
 * The model as data: what a value must hold to be one, and what each part means.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Model = /* @__PURE__ */ (() => {
  const NodeSchema: Schema.Codec<Node, Node> = Schema.Struct({
    id: Schema.String.annotate({ description: "What the source calls the node. Several may share one" }),
    text: Schema.String.annotate({ description: "The node's words, with **bold**, *italic* and `code`" }),
    shape: Schema.Literals(["none", "rounded", "square", "circle", "cloud", "bang", "hexagon"]).annotate({ description: "How the node is outlined. none is plain words, or a pill when branches grow from it" }),
    icon: Schema.optionalKey(Schema.String.annotate({ description: "The name of an icon, for a page that has icons" })),
    class: Schema.optionalKey(Schema.String.annotate({ description: "Class names a page's own CSS can match, separated by spaces" })),
    children: Schema.Array(Schema.suspend((): Schema.Codec<Node, Node> => NodeSchema)).annotate({ description: "The branches that grow from the node, in order" })
  }).annotate({ ...Part.named("node", { steps: true }), title: "Node", description: "One node of the map and the branches under it" })
  return Schema.Struct({
    title: Schema.String.annotate({ description: "The map's name. Empty for none" }),
    maxNodeWidth: Schema.optionalKey(Schema.Finite.annotate({ description: "The widest a node's words go before they wrap, in pixels, from 1 to 2000. 200 when left out" })),
    root: Schema.optionalKey(NodeSchema.annotate({ description: "The centre of the map. A map with no root draws nothing" }))
  }).annotate({ title: "Mindmap", description: "A mind map: one root and the branches that grow from it" })
})()
export type Model = typeof Model.Type

type Spec = Readonly<Omit<Node, "id" | "shape" | "children"> & { id?: string; shape?: Shape; children?: ReadonlyArray<Spec> }>

const nodeOf = (spec: Spec): Node => ({
  id: spec.id ?? spec.text,
  text: spec.text,
  shape: spec.shape ?? "none",
  ...(spec.icon === undefined ? {} : { icon: spec.icon }),
  ...(spec.class === undefined ? {} : { class: spec.class }),
  children: (spec.children ?? []).map(nodeOf)
})

/**
 * A map from its root, each node its words and the nodes under it. An id is its words unless given.
 *
 * @stability stable
 * @category constructors
 * @since 0.1.0
 */
export const make = (spec: Readonly<{ title?: string | undefined; maxNodeWidth?: number | undefined; root?: Spec | undefined }>): Model => ({
  title: spec.title ?? "",
  ...(spec.maxNodeWidth === undefined ? {} : { maxNodeWidth: spec.maxNodeWidth }),
  ...(spec.root === undefined ? {} : { root: nodeOf(spec.root) })
})

/**
 * Every node in the order it is read, root first, with how deep it is and the path to it.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const walk = (model: Model): ReadonlyArray<Readonly<{ node: Node; depth: number; of: ReadonlyArray<string | number> }>> => {
  const out: Array<{ node: Node; depth: number; of: ReadonlyArray<string | number> }> = []
  const visit = (node: Node, depth: number, of: ReadonlyArray<string | number>): void => {
    out.push({ node, depth, of })
    node.children.forEach((child, index) => visit(child, depth + 1, [...of, "children", index]))
  }
  if (model.root !== undefined) visit(model.root, 0, ["root"])
  return out
}

const check = (model: Model): ReadonlyArray<Problem.Problem> => {
  const found: Array<Problem.Problem> = []
  if (model.root === undefined) {
    found.push(Problem.make({
      code: "mindmap-empty",
      severity: "warning",
      path: "root",
      what: "The map has no root",
      why: "There is nothing to draw",
      fix: "Add a root node, with the branches of the map under it"
    }))
  }
  if (model.maxNodeWidth !== undefined && !(model.maxNodeWidth >= 1 && model.maxNodeWidth <= 2000)) {
    found.push(Problem.make({
      code: "mindmap-node-width",
      path: "maxNodeWidth",
      what: `A node's words may be ${model.maxNodeWidth} pixels wide before they wrap`,
      why: "A width under 1 leaves no room for a letter, and over 2000 a map can't be shown",
      fix: "Set maxNodeWidth from 1 to 2000, such as 200",
      change: Problem.set("maxNodeWidth", 200)
    }))
  }
  walk(model).forEach(({ node, of }) => {
    if (node.text.trim() === "") {
      found.push(Problem.make({
        code: "mindmap-node-empty",
        severity: "warning",
        path: `${of.join(".")}.text`.replace(/\.(\d+)/g, "[$1]"),
        what: "A node has no words",
        why: "It is drawn as an empty shape that says nothing",
        fix: "Give the node its words, or take it out"
      }))
    }
  })
  return found
}

const TEXT_PAD = 6
const PILL_PAD = 12
const TINT = 0.22
const INDENT = Outline.INDENT
/** The room between an icon and the words beside it, as Pele leaves. */
const ICON_GAP = 6
const STEM = 12
const BEND = 8
const SECTIONS = 11

type Form = Shape | "pill"

type N = {
  node: Node
  of: Of
  parent: N | undefined
  depth: number
  section: number
  kids: Array<N>
  words: Words
  /** The node's icon, where the page has one by its name, and the room it takes beside the words. */
  icon: Words | undefined
  iconSide: number
  iconRoom: number
  form: Form
  w: number
  h: number
  x: number
  y: number
  trunk: number
}

const unit = (a: number, b: number): [number, number] => [a, b]

/** The outline of a shape in the box x, y, w, h. */
const outlineOf = (form: Form, x: number, y: number, w: number, h: number): MarkShape => {
  const cx = x + w / 2
  const cy = y + h / 2
  switch (form) {
    case "square":
      return { type: "box", x: r(x), y: r(y), width: r(w), height: r(h) }
    case "rounded":
      return { type: "box", x: r(x), y: r(y), width: r(w), height: r(h), radius: 8 }
    case "pill":
      return { type: "box", x: r(x), y: r(y), width: r(w), height: r(h), radius: r(h / 2) }
    case "circle":
      return { type: "ellipse", cx: r(cx), cy: r(cy), rx: r(w / 2), ry: r(h / 2) }
    case "hexagon": {
      const d = h / 2
      return Pathing.polygon([unit(x + d, y), unit(x + w - d, y), unit(x + w, cy), unit(x + w - d, y + h), unit(x + d, y + h), unit(x, cy)])
    }
    case "bang": {
      const points: Array<[number, number]> = []
      for (let k = 0; k < 20; k++) {
        const angle = (k / 20) * Math.PI * 2 - Math.PI / 2
        const scale = k % 2 === 0 ? 1 : 0.8
        points.push(unit(cx + (Math.cos(angle) * w * scale) / 2, cy + (Math.sin(angle) * h * scale) / 2))
      }
      return Pathing.polygon(points)
    }
    case "cloud": {
      const count = 8
      const at = (k: number): [number, number] => {
        const angle = (k / count) * Math.PI * 2 - Math.PI / 2
        return unit(cx + Math.cos(angle) * (w / 2) * 0.66, cy + Math.sin(angle) * (h / 2) * 0.66)
      }
      const first = at(0)
      const segments: Array<Segment> = [["M", r(first[0]), r(first[1])]]
      for (let k = 0; k < count; k++) {
        const to = at(k + 1)
        const from = at(k)
        const puff = 0.45
        segments.push(["C", r(from[0] + (from[0] - cx) * puff), r(from[1] + (from[1] - cy) * puff), r(to[0] + (to[0] - cx) * puff), r(to[1] + (to[1] - cy) * puff), r(to[0]), r(to[1])])
      }
      segments.push(["Z"])
      return { type: "path", segments }
    }
    default:
      return { type: "box", x: r(x), y: r(y), width: r(w), height: r(h) }
  }
}

const Pathing = {
  polygon: (points: ReadonlyArray<readonly [number, number]>): MarkShape => ({
    type: "path",
    segments: [...points.map(([px, py], index): Segment => [index === 0 ? "M" : "L", r(px), r(py)]), ["Z"]]
  })
}

type Laid = Readonly<{ marks: ReadonlyArray<Mark>; width: number; height: number }>

const lay = (model: Model, down: boolean, algorithm: Algorithm.Tree, size: number, measure: Type.Drawing["measure"], room: number | undefined, resolve: Label.Resolve = {}): Laid => {
  const root = model.root
  const wrap = model.maxNodeWidth !== undefined && model.maxNodeWidth >= 1 ? Math.min(model.maxNodeWidth, 2000) : 200
  const space = down && room !== undefined ? room - 2 * Frame.PAD : Infinity
  const line = Math.round(size * 1.5)
  // An icon the page has takes 1.25 ems left of the words, as Pele draws one; one it doesn't have takes no room.
  const glyph = Math.round(size * 1.25)
  const ns: Array<N> = []
  const build = (node: Node, parent: N | undefined, of: Of): N => {
    const depth = parent === undefined ? 0 : parent.depth + 1
    const icon = node.icon === undefined ? undefined : Label.icon(node.icon, resolve.icons, glyph)
    const fit = Math.min(wrap, Math.max(72, space - depth * INDENT - 2 * TEXT_PAD - (icon === undefined ? 0 : glyph + ICON_GAP)))
    const words = Label.layout(node.text, { size, measure, ...resolve, maxWidth: fit, align: "middle" })
    const iconRoom = icon === undefined ? 0 : glyph + (words.width > 0 ? ICON_GAP : 0)
    const tw = words.width + iconRoom
    const th = Math.max(words.height, line, icon === undefined ? 0 : glyph)
    let form: Form = node.shape === "none" ? (parent === undefined ? "pill" : node.children.length > 0 ? "pill" : "none") : node.shape
    if (parent === undefined && down && form !== "square" && form !== "rounded") form = "pill"
    let w: number
    let h: number
    switch (form) {
      case "none":
        w = tw + 2 * TEXT_PAD
        h = th
        break
      case "pill":
        w = tw + 2 * PILL_PAD + (parent === undefined ? 8 : 0)
        h = th + (parent === undefined ? 14 : 6)
        break
      case "rounded":
      case "square":
        w = Math.max(tw + 32, 44)
        h = th + 16
        break
      case "circle":
        w = h = Math.max(Math.hypot(tw, th) + 16, 44)
        break
      case "cloud":
        w = tw * 1.4 + 48
        h = th * 2.2 + 26
        break
      case "bang":
        w = tw * 1.3 + 48
        h = th * 1.7 + 26
        break
      default:
        h = th + 16
        w = tw + h + 12
    }
    const self: N = {
      node, of, parent, depth,
      section: parent === undefined ? 0 : parent.parent === undefined ? parent.kids.length % SECTIONS : parent.section,
      kids: [], words, icon, iconSide: glyph, iconRoom, form, w, h, x: 0, y: 0, trunk: 0
    }
    ns.push(self)
    parent?.kids.push(self)
    node.children.forEach((child, index) => build(child, self, [...of, "children", index]))
    return self
  }
  const top = root === undefined ? undefined : build(root, undefined, ["root"])
  const marks: Array<Mark> = []
  const title = Frame.title(model.title, { size, measure, width: Math.max(room === undefined ? 320 : room - 2 * Frame.PAD, 160) })
  const titleH = title?.height ?? 0
  if (top === undefined) {
    const width = Math.ceil((title?.words.width ?? 0) + 2 * Frame.PAD)
    return { marks: Frame.marks(title, width), width, height: Math.ceil(titleH + 2 * Frame.PAD) }
  }

  // Each node hangs where the tree's algorithm places it, and its lines run as that algorithm says.
  const sizedOf = (n: N): Algorithm.Sized => ({ width: n.w, height: n.h, children: n.kids.map(sizedOf) })
  const places = algorithm.place(sizedOf(top), {})
  ns.forEach((n, i) => {
    n.x = places[i]?.x ?? 0
    n.y = places[i]?.y ?? 0
  })
  const isOutline = algorithm.lines === "outline"

  let minX = 0
  let maxX = 0
  let minY = 0
  let maxY = 0
  ns.forEach((n) => {
    minX = Math.min(minX, n.x - n.w / 2)
    maxX = Math.max(maxX, n.x + n.w / 2)
    minY = Math.min(minY, n.y)
    maxY = Math.max(maxY, n.y + n.h)
  })
  const width = Math.max(maxX - minX, title?.words.width ?? 0)
  const ox = Frame.PAD + (width - (maxX - minX)) / 2 - minX
  const oy = Frame.PAD + titleH - minY
  marks.push(...Frame.marks(title, Math.ceil(width + 2 * Frame.PAD)))

  const tone = (n: N): string => Paint.series(n.section)
  const index = new Map(ns.map((n, i) => [n, i] as const))
  // A node, and the line to it from its parent, are named by the node's id.
  const ids = Parts.named(ns.map((n) => n.node.id))
  ns.forEach((n, i) => {
    const p = n.parent
    if (p === undefined) return
    const color = tone(n)
    const cy = n.y + oy + n.h / 2
    let segments: Array<Segment>
    if (isOutline) {
      const stem = p === top ? Math.min(Math.max(STEM, p.h / 2), INDENT - BEND) : STEM
      const x1 = p.x - p.w / 2 + Math.min(stem, p.w / 2) + ox
      const y1 = (p.trunk !== 0 ? p.trunk : p.y + p.h) + oy
      const x2 = n.x - n.w / 2 + ox
      const bend = Math.max(0, Math.min(BEND, x2 - x1, cy - y1))
      p.trunk = cy - oy - bend
      segments = [["M", r(x1), r(y1)], ["L", r(x1), r(cy - bend)], ["C", r(x1), r(cy - bend / 3), r(x1 + bend / 3), r(cy), r(x1 + bend), r(cy)], ["L", r(x2), r(cy)]]
    } else {
      // A line leaves its parent from the side its child is on.
      const side = n.x < p.x ? -1 : 1
      const x1 = p.x + side * (p.w / 2) + ox
      const y1 = p.y + oy + p.h / 2
      const x2 = n.x - side * (n.w / 2) + ox
      const mid = (x1 + x2) / 2
      segments = [["M", r(x1), r(y1)], ["C", r(mid), r(y1), r(mid), r(cy), r(x2), r(cy)]]
    }
    marks.push({ id: `edge:${ids[i]}`, role: "edge", of: n.of, shape: { type: "path", segments }, stroke: color, strokeWidth: 1.5 })
  })
  const draw = (n: N): void => {
    const id = `node:${ids[index.get(n) ?? 0]}`
    const x = n.x - n.w / 2 + ox
    const y = n.y + oy
    const isRoot = n.parent === undefined
    const color = isRoot ? "line" : tone(n)
    const kind = n.node.class
    if (n.form !== "none") {
      const outline = outlineOf(n.form, x, y, n.w, n.h)
      marks.push({
        id,
        role: isRoot ? "root" : "node",
        of: n.of,
        ...(kind === undefined ? {} : { kind }),
        shape: outline,
        fill: isRoot ? "raised" : "bg",
        stroke: color,
        strokeWidth: 1.5
      })
      if (!isRoot) marks.push({ id: `${id}:tint`, role: "node-tint", of: n.of, shape: outline, fill: color, opacity: TINT })
    }
    const start = isOutline && !isRoot && (n.form === "none" || n.form === "pill")
    const words: Words = { ...n.words, align: start ? "start" : "middle" }
    // The icon and the words are centred together, the icon on the left: the words move right by half its room.
    const left = start ? x + (n.form === "pill" ? PILL_PAD : TEXT_PAD) : x + n.w / 2 - (n.iconRoom + n.words.width) / 2
    const ax = start ? left + n.iconRoom : x + n.w / 2 + n.iconRoom / 2
    if (n.icon !== undefined && n.node.icon !== undefined) {
      const side = n.iconSide
      marks.push({ id: `${id}:icon`, role: "node-icon", of: [...n.of, "icon"], ...(kind === undefined ? {} : { kind }), shape: { type: "text", x: r(left), y: r(y + (n.h - side) / 2), width: side, height: side }, fill: "fg", words: n.icon, title: n.node.icon })
    }
    marks.push(Text.mark(`${id}:label`, isRoot ? "root-label" : "node-label", [...n.of, "text"], words, { x: ax, top: y + (n.h - n.words.height) / 2, kind }))
  }
  ns.slice(1).forEach(draw)
  draw(top)
  return { marks, width: Math.ceil(width + 2 * Frame.PAD), height: Math.ceil(maxY - minY + titleH + 2 * Frame.PAD) }
}

const titleOf = (model: Model): string => Prose.titleOf("Mind map", model.title)

/** The mind map's forms by room: spread to both sides of its root, and an outline running down. */
const FORMS: ReadonlyArray<Forming.Form> = [{ name: "two-sided", set: {} }, { name: "down", set: {} }]

/** The tree's algorithms the mind map places by: its sides for its two-sided form, first, and its outline for down. */
const OWN = [Sides.algorithm, Outline.algorithm] as const

const draw = (model: Model, options: Type.Drawing = {}): Picture => {
  const size = options.size ?? 14
  const resolve = { icons: options.icons, math: options.math }
  const down = options.form === "down"
  // A host's tree algorithm places it in any form, where it gives one (`Algorithm.choose`).
  const algorithm = Algorithm.choose(OWN, down ? "outline" : "sides", options.algorithm)
  const chosen = lay(model, down, algorithm, size, options.measure, options.room, resolve)
  const picture: Picture = { title: titleOf(model), width: chosen.width, height: chosen.height, marks: chosen.marks }
  return { ...picture, description: describe(model) }
}

const describe = (model: Model): string => {
  const lines = [Prose.heading(titleOf(model)), ""]
  const root = model.root
  if (root === undefined) return `${lines.join("\n")}\nA map with no root.\n`
  const nodes = walk(model).length
  lines.push(`A map of ${nodes} ${nodes === 1 ? "node" : "nodes"} around ${Label.plain(root.text)}, in ${root.children.length} ${root.children.length === 1 ? "branch" : "branches"}.`, "")
  const visit = (node: Node, depth: number): void => {
    lines.push(`${"  ".repeat(depth)}- ${Label.plain(node.text)}`)
    node.children.forEach((child) => visit(child, depth + 1))
  }
  root.children.forEach((child) => visit(child, 0))
  return `${lines.join("\n")}\n`
}

/**
 * The mind map as a type: its name, and the functions over its model that title, check, draw and describe it.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const type: Type.Type<Model> = Type.make({
  name: "mindmap",
  title: titleOf,
  check,
  draw,
  forms: () => FORMS,
  describe
})
