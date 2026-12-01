/**
 * The treemap: a tree whose leaves have a value, drawn as nested rectangles whose areas are their shares.
 * Sections with room get a header that names them and sums their leaves.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/treemap/layout.ts, render.ts), Copyright (c) 2026 kepano,
 * MIT License; the licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 0.1.0
 */
import { Number as Num, Option, Schema } from "effect"
import * as Part from "../internal/model/PartAnnotation.ts"
import * as Common from "../internal/types/CommonSchema.ts"
import * as Sanitize from "../internal/picture/Sanitize.ts"
import * as Label from "../text/Label.ts"
import * as Prose from "../internal/text/Prose.ts"
import type { Mark as MarkType } from "../model/Mark.ts"
import * as Paint from "../picture/Paint.ts"
import * as Type from "../draw/Type.ts"
import * as Kit from "../internal/types/chart/Kit.ts"
import * as Frame from "../internal/kit/Frame.ts"
import * as Text from "../internal/kit/Text.ts"
import * as Problem from "../model/Problem.ts"
import { formatter } from "../internal/types/chart/Format.ts"

export { Sized as Layout } from "../internal/types/Layout.ts"

/**
 * A part with a size of its own: its name, its value, and the class it takes.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Leaf = Readonly<{ name: string; value: number; class?: string }>

/**
 * A part made of other parts: its name, the class it takes, and the nodes it holds.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Section = Readonly<{ name: string; class?: string; children: ReadonlyArray<Node> }>

/**
 * A section or a leaf.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Node = Section | Leaf

/**
 * Whether a node is a section, by its having children.
 *
 * @stability stable
 * @category guards
 * @since 0.1.0
 */
export const isSection = (node: Node): node is Section => "children" in node

/**
 * The model as data: what a value must hold to be one, and what each part means.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Model = /* @__PURE__ */ (() => {
  const LeafSchema = Schema.Struct({
    name: Schema.String.annotate({ description: "What the leaf is called, written in its rectangle" }),
    value: Schema.Finite.annotate({ description: "The leaf's size. Its area is its share of the whole" }),
    class: Schema.optionalKey(Schema.String.annotate({ description: "The name of a style in `classes` that it takes" }))
  }).annotate({ ...Part.named("leaf"), title: "Leaf", description: "A part with a size of its own" })
  const SectionSchema: Schema.Codec<Section, Section> = Schema.Struct({
    name: Schema.String.annotate({ description: "What the section is called, written in its header" }),
    class: Schema.optionalKey(Schema.String.annotate({ description: "The name of a style in `classes` that it takes" })),
    children: Schema.Array(Schema.suspend((): Schema.Codec<Node, Node> => NodeSchema)).annotate({ description: "What the section holds. Its size is the sum of its leaves'" })
  }).annotate({ ...Part.named("section", { steps: true }), title: "Section", description: "A part made of other parts" })
  const NodeSchema: Schema.Codec<Node, Node> = Schema.Union([SectionSchema, LeafSchema])
  return Schema.Struct({
    ...Common.ChartAcc,
    roots: Schema.Array(NodeSchema).annotate({ description: "The top-level parts, each the root of a branch with its own tone" }),
    classes: Schema.optionalKey(Schema.Record(Schema.String, Schema.Array(Schema.String)).annotate({ description: "Styles nodes share, by name, as declarations such as fill:#f96" })),
    showValues: Schema.optionalKey(Schema.Boolean.annotate({ description: "Write each node's value. They are when left out" })),
    valueFormat: Schema.optionalKey(Schema.String.annotate({ description: "How a value is written, as d3's format specifier: `,` (the default), `$,`, `.1%`" })),
    width: Schema.optionalKey(Schema.Finite.annotate({ description: "The chart's width in pixels. 640 when left out" })),
    height: Schema.optionalKey(Schema.Finite.annotate({ description: "The chart's height in pixels. 400 when left out" }))
  }).annotate({ title: "Treemap", description: "A tree whose leaves have a size, drawn as nested rectangles whose areas are their shares" })
})()
export type Model = typeof Model.Type

/**
 * A treemap from its model, as it is, so the type checker holds it to the model's fields.
 *
 * @stability stable
 * @category constructors
 * @since 0.1.0
 */
export const make = (spec: Model): Model => spec

const title = (model: Model): string => Prose.titleOf("Treemap", model.accTitle, model.title)

/**
 * What a node holds: a leaf's value, or the sum under a section. A value that isn't above 0 counts as 0.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const sizeOf = (node: Node): number =>
  isSection(node) ? node.children.reduce((sum, child) => sum + sizeOf(child), 0) : Number.isFinite(node.value) && node.value > 0 ? node.value : 0

const check = (model: Model): ReadonlyArray<Problem.Problem> => {
  const found: Array<Problem.Problem> = []
  const walk = (nodes: ReadonlyArray<Node>, path: ReadonlyArray<string | number>): void => {
    const seen = new Set<string>()
    nodes.forEach((node, index) => {
      const here = [...path, index]
      if (seen.has(node.name)) found.push(Problem.make({
        code: "treemap-repeated",
        severity: "warning",
        path: Problem.pathOf([...here, "name"]),
        what: `Two nodes side by side are named "${node.name}"`,
        why: "A reader can't tell them apart by name",
        fix: "Rename one, or put them in different sections"
      }))
      seen.add(node.name)
      if (node.class !== undefined && model.classes?.[node.class] === undefined) {
        const near = Kit.closest(node.class, Object.keys(model.classes ?? {}))
        found.push(Problem.make({
          code: "treemap-class",
          severity: "warning",
          path: Problem.pathOf([...here, "class"]),
          what: `"${node.name}" takes the class "${node.class}", which isn't defined`,
          why: "The node is drawn plain",
          fix: Option.match(near, { onNone: () => `Define "${node.class}" in classes, or take another`, onSome: (name) => `Change it to \`"${name}"\`, or define "${node.class}" in classes` }),
          change: Option.getOrUndefined(Option.map(near, (value) => Problem.set(Problem.pathOf([...here, "class"]), value)))
        }))
      }
      if (isSection(node)) walk(node.children, [...here, "children"])
      else if (!Number.isFinite(node.value)) found.push(Problem.make({
        code: "treemap-value",
        path: Problem.pathOf([...here, "value"]),
        what: `"${node.name}" has the value ${node.value}`,
        why: "A leaf with no number has no area",
        fix: "Give it a number above 0"
      }))
      else if (node.value < 0) found.push(Problem.make({
        code: "treemap-negative",
        path: Problem.pathOf([...here, "value"]),
        what: `"${node.name}" has the value ${node.value}`,
        why: "A leaf can't take a negative area",
        fix: "Give it a value of 0 or more",
        change: Problem.set(Problem.pathOf([...here, "value"]), 0)
      }))
    })
  }
  walk(model.roots, ["roots"])
  if (model.roots.length > 0 && model.roots.every((node) => sizeOf(node) === 0)) found.push(Problem.make({
    code: "treemap-empty",
    severity: "warning",
    path: "roots",
    what: "No leaf has a value above 0",
    why: "Nothing has an area, so nothing is drawn",
    fix: "Give a leaf a value above 0"
  }))
  if (model.roots.length === 0) found.push(Problem.make({
    code: "treemap-no-nodes",
    severity: "warning",
    path: "roots",
    what: "The chart has no nodes",
    why: "There is nothing to draw",
    fix: "Add a section or a leaf"
  }))
  return found
}

// ---------------------------------------------------------------------------------------------- layout

/**
 * A node's rectangle as `layout` places it: the node, where it is in the model, its parent's and its children's
 * boxes, its value, its header, and its place and size.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Box = {
  node: Node
  /** Where it is in the model: an index in `roots`, then in each section's `children`. */
  path: ReadonlyArray<number>
  parent: Box | undefined
  /** Which top-level node's branch it is in, which picks its tone. */
  series: number
  value: number
  children: Array<Box>
  /** A section too small to have a header gives the room to its children. */
  headed: boolean
  header: number
  x: number
  y: number
  w: number
  h: number
}

/**
 * The room `layout` leaves, in pixels: `gap` between neighbouring boxes, `header` over a section's children or
 * `short` where that leaves too little, and `side` at a headed section's left, right and foot.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Insets = Readonly<{ gap: number; header: number; short: number; side: number }>

const box = (node: Node, path: ReadonlyArray<number>, parent: Box | undefined, series: number): Box => ({
  node,
  path,
  parent,
  series,
  value: isSection(node) ? 0 : sizeOf(node),
  children: [],
  headed: false,
  header: 0,
  x: 0,
  y: 0,
  w: 0,
  h: 0
})

const clamp = (v: number, minimum: number, maximum: number): number => (v >= minimum ? Num.clamp(v, { minimum, maximum }) : minimum)

/** Boxes laid out in the rectangle as one squarified treemap: rows grow along the shorter side until another box would make them less square. */
const squarify = (boxes: ReadonlyArray<Box>, total: number, x0: number, y0: number, w0: number, h0: number, gap: number): void => {
  let x = x0
  let y = y0
  let w = w0
  let h = h0
  let rest = total
  let from = 0
  while (from < boxes.length) {
    const first = boxes[from]
    if (first === undefined) break
    const scale = (w * h) / rest
    const side = Math.min(w, h)
    let sum = first.value * scale
    const largest = sum
    let worst = Math.max((side * side * largest) / (sum * sum), (sum * sum) / (side * side * largest))
    let to = from + 1
    while (to < boxes.length) {
      const smallest = (boxes[to]?.value ?? 0) * scale
      const next = sum + smallest
      const ratio = Math.max((side * side * largest) / (next * next), (next * next) / (side * side * smallest))
      if (ratio > worst) break
      worst = ratio
      sum = next
      to++
    }
    const thickness = sum / side
    let offset = 0
    for (let i = from; i < to; i++) {
      const b = boxes[i]
      if (b === undefined) continue
      const length = i === to - 1 ? side - offset : (b.value * scale) / thickness
      const bx = w >= h ? x : x + offset
      const by = w >= h ? y + offset : y
      const bw = w >= h ? thickness : length
      const bh = w >= h ? length : thickness
      // Leave out the gap if it would erase the box.
      const gx = Math.round(bx + bw - gap / 2) > Math.round(bx + gap / 2) ? gap / 2 : 0
      const gy = Math.round(by + bh - gap / 2) > Math.round(by + gap / 2) ? gap / 2 : 0
      b.x = Math.round(bx + gx)
      b.y = Math.round(by + gy)
      b.w = Math.round(bx + bw - gx) - b.x
      b.h = Math.round(by + bh - gy) - b.y
      offset += length
      rest -= b.value
    }
    if (w >= h) {
      x += thickness
      w -= thickness
    } else {
      y += thickness
      h -= thickness
    }
    from = to
  }
}

/**
 * The boxes with positive values, parents before their children, in the width and height given.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const layout = (roots: ReadonlyArray<Node>, width: number, height: number, insets: Insets): ReadonlyArray<Box> => {
  const top = roots.map((node, index) => box(node, [index], undefined, index))
  const all = top.slice()
  for (let i = 0; i < all.length; i++) {
    const parent = all[i]
    if (parent === undefined || !isSection(parent.node)) continue
    parent.node.children.forEach((node, index) => {
      const child = box(node, [...parent.path, index], parent, parent.series)
      parent.children.push(child)
      all.push(child)
    })
  }
  for (let i = all.length - 1; i >= 0; i--) {
    const b = all[i]
    if (b?.parent !== undefined) b.parent.value += b.value
  }
  const { gap, header, short, side } = insets
  const placed: Array<Box> = []
  const place = (children: ReadonlyArray<Box>, x: number, y: number, wide: number, tall: number): void => {
    const shown = children.filter((b) => b.value > 0).sort((a, b) => b.value - a.value)
    let total = 0
    for (const b of shown) total += b.value
    if (shown.length === 0 || !Number.isFinite(total)) return
    const w = Math.max(0, wide)
    const h = Math.max(0, tall)
    if (w > 0 && h > 0) squarify(shown, total, x - gap / 2, y - gap / 2, w + gap, h + gap, gap)
    for (const b of shown) {
      const x0 = clamp(b.x, x, x + w)
      const y0 = clamp(b.y, y, y + h)
      b.w = clamp(b.x + b.w, x0, x + w) - x0
      b.h = clamp(b.y + b.h, y0, y + h) - y0
      b.x = x0
      b.y = y0
      placed.push(b)
    }
  }
  place(top, 0, 0, width, height)
  for (let i = 0; i < placed.length; i++) {
    const b = placed[i]
    if (b === undefined || b.children.length === 0) continue
    const room = b.h - header - side >= 12 ? header : short
    b.headed = b.w > Math.max(24, 2 * side) && b.h - room - side >= 8
    b.header = b.headed ? room : 0
    if (b.headed) place(b.children, b.x + side, b.y + room, b.w - 2 * side, b.h - room - side)
    else place(b.children, b.x, b.y, b.w, b.h)
  }
  return placed
}

// ---------------------------------------------------------------------------------------------- draw

const HEADER = 28
const SHORT_HEADER = 18
const SIDE = 6
const LINE = 1.25

const leafCount = (nodes: ReadonlyArray<Node>): number => nodes.reduce((sum, node) => sum + (isSection(node) ? leafCount(node.children) : sizeOf(node) > 0 ? 1 : 0), 0)

/** Ink that reads on a fill given as a hex code, or nothing when it can't tell. */
const inkOn = (fill: string | undefined): string | undefined => {
  const match = fill === undefined ? null : /^#([\da-f]{3}|[\da-f]{6})$/i.exec(fill.trim())
  if (match === null || match[1] === undefined) return undefined
  const hex = match[1].length === 3 ? [...match[1]].map((c) => c + c).join("") : match[1]
  const [r = 0, g = 0, b = 0] = [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.55 ? "#18181b" : "#ffffff"
}

const draw = (model: Model, options?: Type.Drawing) => {
  const measure = options?.measure
  const size = options?.size ?? Frame.SIZE
  const small = Math.round(size * 0.875)
  const tiny = Math.round(size * 0.75)
  const least = Math.round(size * 0.5625)
  const natural = Math.round(Math.min(Math.max(model.width ?? 640, 10), 4000))
  const width = Math.round(options?.room === undefined ? natural : Math.min(natural, Math.max(200, options.room - 2 * Frame.PAD)))
  const height = Math.round(Math.min(Math.max(model.height ?? 400, 10), 4000))
  const showValues = model.showValues !== false
  const format = formatter(model.valueFormat ?? ",")
  const crowd = Math.min(1, Math.max(0, Math.log10((width * height) / Math.max(1, leafCount(model.roots)) / 800)))
  const boxes = layout(model.roots, width, height, { gap: Math.round(2 + 2 * crowd), header: HEADER, short: SHORT_HEADER, side: Math.round(3 + 3 * crowd) })

  const heading = Frame.title(model.title, { size, measure })
  const titleHeight = heading?.height ?? 0
  const left = Frame.PAD + Math.max(0, ((heading?.words.width ?? 0) - width) / 2)
  const top = Frame.PAD + titleHeight
  const totalWidth = Math.ceil(Math.max(width, heading?.words.width ?? 0) + 2 * Frame.PAD)
  const totalHeight = Math.ceil(height + titleHeight + 2 * Frame.PAD)
  const marks: Array<MarkType> = []
  marks.push(...Frame.marks(heading, totalWidth))

  const used = new Map<string, number>()
  const idOf = (b: Box): string => {
    const names: Array<string> = []
    for (let p: Box | undefined = b; p !== undefined; p = p.parent) names.unshift(p.node.name)
    const base = `node:${names.join("/")}`
    const again = used.get(base) ?? 0
    used.set(base, again + 1)
    return again === 0 ? base : `${base}#${again + 1}`
  }
  const sections: Array<MarkType> = []
  const leaves: Array<MarkType> = []
  for (const b of boxes) {
    const node = b.node
    const shared = node.class === undefined ? undefined : model.classes?.[node.class]
    const styled = Sanitize.style(shared ?? [])
    const x = left + b.x
    const y = top + b.y
    const name = node.name.trim()
    const value = showValues ? format(b.value) : ""
    const id = idOf(b)
    const of = ["roots", ...b.path.flatMap((at, depth) => (depth === 0 ? [at] : ["children", at]))]
    const path = []
    for (let p: Box | undefined = b; p !== undefined && (p === b || !p.headed); p = p.parent) if (p.node.name.trim() !== "") path.unshift(p.node.name.trim())
    const hover = Label.decode(path.join(" › "))
    const sets = styled.style["fill"] !== undefined
    const ink = styled.style["color"] ?? inkOn(styled.style["fill"])
    const inkStyle = ink === undefined ? undefined : { fill: ink }
    const fixed = styled.style["font-size"] === undefined ? undefined : parseFloat(styled.style["font-size"])
    const bold = styled.style["font-weight"] === "bold" || styled.style["font-weight"] === "600"
    if (isSection(node)) {
      const own: MarkType = {
        id,
        role: "section",
        of,
        ...(node.class === undefined ? {} : { kind: node.class }),
        shape: { type: "box", x, y, width: b.w, height: b.h, radius: Math.min(4, Math.min(b.w, b.h) / 4) },
        fill: b.headed ? Paint.series(b.series) : "none",
        ...(b.headed ? { stroke: Paint.series(b.series) } : {}),
        ...(b.headed ? { style: { ...(sets ? {} : Sanitize.style("fill-opacity:0.12").style), ...styled.style } } : {}),
        title: `${hover}: ${value === "" ? format(b.value) : value}`
      }
      sections.push(own)
      if (b.headed) {
        const shortHeader = b.header < HEADER
        const labelSize = fixed ?? (shortHeader ? tiny : small)
        const valueSize = fixed ?? tiny
        const room = b.w - 2 * SIDE - 4
        const valueWidth = value === "" ? 0 : Text.words(value, { size: valueSize, measure }).width
        const withValue = !shortHeader && valueWidth > 0 && room - valueWidth - 12 >= 3 * labelSize
        const label = name !== "" && labelSize * LINE < b.header ? Text.words(name, { size: labelSize, align: "start", weight: 600, measure, width: withValue ? room - valueWidth - 12 : room, fit: "ellipsis" }) : undefined
        const baseline = y + b.header / 2 + 1
        if (label !== undefined) {
          sections.push({
            ...Text.mark(`${id}:label`, "section-label", of, label, { x: x + SIDE + 2, middle: baseline, round: false }),
            ...(inkStyle === undefined ? {} : { style: inkStyle })
          })
        }
        if (withValue && valueSize * LINE <= HEADER) {
          sections.push({
            ...Text.mark(`${id}:value`, "value", of, Text.words(value, { size: tiny, align: "end", measure }), { x: x + b.w - SIDE - 2, middle: baseline, round: false, fill: "muted" }),
            ...(inkStyle === undefined ? {} : { style: inkStyle })
          })
        }
      }
      continue
    }
    const room = b.w - 8
    const smallest = fixed ?? least
    const tallest = fixed === undefined ? Math.min(size, Math.floor((b.h - 4) / LINE)) : fixed * LINE <= b.h - 4 ? fixed : 0
    const fitted = name !== "" && tallest >= smallest ? Text.words(name, { size: tallest, weight: bold ? 600 : undefined, measure, width: room, fit: "shrink-ellipsis", least: smallest, step: 1 }) : undefined
    // NOTE: a label a class sets bold is fitted at its weight and drawn at the regular one, as it was drawn before
    // Text. To draw it at the weight it's fitted at, draw `fitted` itself.
    const label = fitted === undefined || !bold ? fitted : Label.layout(fitted.lines.flatMap((line) => line.runs), { size: fitted.size, measure })
    leaves.push({
      id,
      role: "leaf",
      of,
      ...(node.class === undefined ? {} : { kind: node.class }),
      shape: { type: "box", x, y, width: b.w, height: b.h, radius: Math.min(4, Math.min(b.w, b.h) / 4) },
      fill: Paint.series(b.series),
      ...(Object.keys(styled.style).length === 0 ? {} : { style: styled.style }),
      title: `${hover}: ${format(b.value)}`
    })
    if (label !== undefined) {
      const cx = x + b.w / 2
      const cy = y + b.h / 2
      const valueSize = fixed ?? Math.max(least, Math.round(label.size * 0.8))
      const lines = (label.size + valueSize) * LINE
      if (value !== "" && lines <= b.h - 4 && Text.words(value, { size: valueSize, measure }).width <= room) {
        const first = cy - lines / 2 + (label.size * LINE) / 2
        const second = cy + lines / 2 - (valueSize * LINE) / 2
        leaves.push({ ...Text.mark(`${id}:label`, "leaf-label", of, label, { x: cx, middle: first, round: false, fill: "on-accent" }), ...(inkStyle === undefined ? {} : { style: inkStyle }) })
        leaves.push({ ...Text.mark(`${id}:value`, "value", of, Text.words(value, { size: valueSize, measure }), { x: cx, middle: second, round: false, fill: "on-accent" }), ...(inkStyle === undefined ? {} : { style: inkStyle }) })
      } else {
        leaves.push({ ...Text.mark(`${id}:label`, "leaf-label", of, label, { x: cx, middle: cy, round: false, fill: "on-accent" }), ...(inkStyle === undefined ? {} : { style: inkStyle }) })
      }
    }
  }
  marks.push(...sections, ...leaves)
  return { title: title(model), width: Math.ceil(totalWidth), height: Math.ceil(totalHeight), marks, description: describe(model) }
}

// ---------------------------------------------------------------------------------------------- describe

const describe = (model: Model): string => {
  const lines = [Prose.heading(Prose.titleOf("Treemap", model.title)), ""]
  if (model.accDescr !== undefined && !Label.blank(model.accDescr)) lines.push(Label.decode(model.accDescr), "")
  const format = formatter(model.valueFormat ?? ",")
  const total = model.roots.reduce((sum, node) => sum + sizeOf(node), 0)
  lines.push(`A treemap of ${Kit.plural(leafCount(model.roots), "leaf", "leaves")}, ${format(total)} in all.`, "")
  const rows: Array<ReadonlyArray<string>> = []
  const walk = (nodes: ReadonlyArray<Node>, above: ReadonlyArray<string>): void => {
    for (const node of nodes) {
      const size = sizeOf(node)
      rows.push([Label.decode([...above, node.name].join(" › ")), format(size), total > 0 ? `${((size / total) * 100).toFixed(size / total < 0.1 ? 1 : 0)}%` : "0%"])
      if (isSection(node)) walk(node.children, [...above, node.name])
    }
  }
  walk(model.roots, [])
  if (rows.length > 0) lines.push(Kit.table(["Node", "Value", "Share"], rows))
  return lines.join("\n")
}

/**
 * The treemap as a type: its name, and the functions over its model that title, check, draw and describe it.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const type: Type.Type<Model> = Type.make({ name: "treemap", title, check, draw, describe })
