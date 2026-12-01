/**
 * The Sankey diagram: flows from one named node to another, drawn as bands whose thickness is the flow and
 * nodes as bars whose height is what passes through them. Nodes sit in columns by their distance from a
 * source, and each column is settled next to its neighbours so the bands cross less.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/sankey/render.ts, layout.ts), Copyright (c) 2026 kepano,
 * MIT License; the licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 0.1.0
 */
import { Graph, Option, Schema } from "effect"
import * as Part from "../internal/model/PartAnnotation.ts"
import * as Sanitize from "../internal/picture/Sanitize.ts"
import * as Label from "../text/Label.ts"
import * as Prose from "../internal/text/Prose.ts"
import * as Mark from "../model/Mark.ts"
import type { Mark as MarkType, Segment } from "../model/Mark.ts"
import * as Paint from "../picture/Paint.ts"
import * as Type from "../draw/Type.ts"
import * as Kit from "../internal/types/chart/Kit.ts"
import * as Fit from "../internal/kit/Fit.ts"
import * as Frame from "../internal/kit/Frame.ts"
import * as Text from "../internal/kit/Text.ts"
import * as Problem from "../model/Problem.ts"
import * as Layout from "../internal/types/chart/SankeyLayout.ts"

export { Sized as Layout } from "../internal/types/Layout.ts"

/**
 * The model as data: what a value must hold to be one, and what each part means.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Model = /* @__PURE__ */ (() => {
  const Link = Schema.Struct({
    source: Schema.String.annotate({ description: "The name of the node the flow leaves. Nodes are made from the names the links use" }),
    target: Schema.String.annotate({ description: "The name of the node the flow enters" }),
    value: Schema.Finite.annotate({ description: "How much flows. 0 or more; the band's thickness is its share of the largest flow" })
  }).annotate({ ...Part.named("link", { steps: true }), title: "Link", description: "One flow from a node to another" })
  return Schema.Struct({
    title: Schema.optionalKey(Schema.String.annotate({ description: "The chart's heading" })),
    links: Schema.Array(Link).annotate({ description: "The flows. A node's column is its longest distance from a node nothing flows into; the links may not form a loop" }),
    width: Schema.optionalKey(Schema.Finite.annotate({ description: "The chart's width, without its labels. 600 when left out" })),
    height: Schema.optionalKey(Schema.Finite.annotate({ description: "The chart's height, without its title. 400 when left out" })),
    nodeWidth: Schema.optionalKey(Schema.Finite.annotate({ description: "A bar's width. 10 when left out" })),
    nodePadding: Schema.optionalKey(Schema.Finite.annotate({ description: "The room between two bars of a column. 12 when left out" })),
    showValues: Schema.optionalKey(Schema.Boolean.annotate({ description: "Write each node's flow after its name. True when left out" })),
    prefix: Schema.optionalKey(Schema.String.annotate({ description: "Written before a value, such as a currency sign" })),
    suffix: Schema.optionalKey(Schema.String.annotate({ description: "Written after a value, such as a unit" })),
    outlined: Schema.optionalKey(Schema.Boolean.annotate({ description: "Draw labels with an outline in the background's colour, on the far side of the chart's middle" })),
    alignment: Schema.optionalKey(Schema.Literals(["justify", "left", "right", "center"]).annotate({ description: "Which column a node sits in. justify when left out" })),
    linkColor: Schema.optionalKey(Schema.String.annotate({ description: "What colours a band: source (when left out), target, or a colour such as #4e79a7" })),
    colors: Schema.optionalKey(Schema.Record(Schema.String, Schema.String).annotate({ description: "A colour for nodes by name, in place of their series tone" }))
  }).annotate({ title: "Sankey", description: "A Sankey diagram: flows between named nodes, drawn as bands whose thickness is the flow" })
})()
export type Model = typeof Model.Type

/**
 * One flow from a node to another, by the nodes' names, and how much flows.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Link = Model["links"][number]

/**
 * Which column a node sits in: justify, left, right or center.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Alignment = NonNullable<Model["alignment"]>

/**
 * Every alignment a model can take, which a check holds its own to.
 *
 * @stability stable
 * @category constants
 * @since 0.1.0
 */
export const ALIGNMENTS: ReadonlyArray<Alignment> = ["justify", "left", "right", "center"]

const isTriple = (link: Link | readonly [string, string, number]): link is readonly [string, string, number] => Array.isArray(link)

/**
 * A Sankey diagram from what it says. A link may be given as a triple.
 *
 * @stability stable
 * @category constructors
 * @since 0.1.0
 */
export const make = (spec: Readonly<Omit<Model, "links"> & { links: ReadonlyArray<Link | readonly [string, string, number]> }>): Model => ({
  ...spec,
  links: spec.links.map((link): Link => (isTriple(link) ? { source: link[0], target: link[1], value: link[2] } : link))
})

/**
 * The names of the nodes, in the order the links first use them, a link's source before its target.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const nodes = (model: Model): ReadonlyArray<string> => {
  const seen = new Set<string>()
  for (const link of model.links) {
    seen.add(link.source)
    seen.add(link.target)
  }
  return [...seen]
}

/**
 * What flows through a node: the larger of what comes in and what goes out.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const flowOf = (model: Model, name: string): number => {
  let into = 0
  let out = 0
  for (const link of model.links) {
    if (link.target === name) into += link.value
    if (link.source === name) out += link.value
  }
  return Math.max(into, out)
}

const LABEL_GAP = 6
const VALUE_GAP = 15
const LABEL_ROOM = 1.8
const CAREFUL = 300

const title = (model: Model): string => Prose.titleOf("Sankey diagram", model.title)

const option = (value: number | undefined, fallback: number, min: number, max: number): number => (value !== undefined && value >= min ? Math.min(value, max) : fallback)

/** Two decimals, as Mermaid shows values; numbers too large for that are left as they are. */
const rounded = (value: number): number => (Math.abs(value) < 1e15 ? Math.round(value * 100) / 100 : value)

/** A node on a cycle of flows (excluding self-loops, reported separately), if any. */
const cyclic = (model: Model): ReadonlyArray<string> => {
  const names = nodes(model)
  const index = new Map(names.map((name, at) => [name, at]))
  const graph = Graph.directed<string, void>((mutable) => {
    for (const name of names) Graph.addNode(mutable, name)
    for (const link of model.links) {
      if (link.source === link.target) continue
      const from = index.get(link.source)
      const to = index.get(link.target)
      if (from !== undefined && to !== undefined) Graph.addEdge(mutable, from, to, undefined)
    }
  })
  return Option.match(Graph.findCycle(graph), {
    onNone: () => [],
    onSome: ({ path }) => {
      const first = path[0]
      const name = first === undefined ? undefined : names[first]
      return name === undefined ? [] : [name]
    }
  })
}

/**
 * Everything wrong with the flows, each problem with its fix: a negative flow, a node that flows into itself or a
 * loop of flows, an alignment or a size it can't take, a colour it can't check, and no links or no flow at all.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const check = (model: Model): ReadonlyArray<Problem.Problem> => {
  const found: Array<Problem.Problem> = []
  model.links.forEach((link, index) => {
    if (!Number.isFinite(link.value) || link.value < 0) {
      found.push(Problem.make({
        code: "sankey-value",
        path: Problem.pathOf(["links", index, "value"]),
        what: `The flow from "${link.source}" to "${link.target}" is ${link.value}`,
        why: "A band's thickness is its flow, which a negative or missing value has no meaning for",
        fix: "Give it a flow of 0 or more"
      }))
    }
    if (link.source === link.target) {
      found.push(Problem.make({
        code: "sankey-self",
        path: Problem.pathOf(["links", index]),
        what: `"${link.source}" flows into itself`,
        why: "A node's column comes from where its flows start, and a loop has none",
        fix: "Remove the link, or send the flow to another node"
      }))
    }
  })
  const loop = cyclic(model)
  if (loop.length > 0 && !model.links.some((link) => link.source === link.target && loop.length === 1)) {
    found.push(Problem.make({
      code: "sankey-cycle",
      path: "links",
      what: `"${loop[0]}" is on a loop of flows`,
      why: "Nodes are placed in columns by their distance from a source, and a loop has no source",
      fix: "Break the loop by removing one of its links"
    }))
  }
  if (model.alignment !== undefined && !ALIGNMENTS.includes(model.alignment)) {
    found.push(Problem.make({
      code: "sankey-alignment",
      path: "alignment",
      what: `The alignment is "${model.alignment}"`,
      why: "The chart has no such alignment",
      fix: `Use one of ${ALIGNMENTS.join(", ")}`
    }))
  }
  // Each size's code is a word of its own: one made from the field's name would hold its capital, as `nodeWidth` does.
  for (const [key, code] of [["width", "sankey-width"], ["height", "sankey-height"], ["nodeWidth", "sankey-node-width"], ["nodePadding", "sankey-node-padding"]] as const) {
    const value = model[key]
    if (value !== undefined && !(Number.isFinite(value) && value >= (key === "nodePadding" ? 0 : 1))) {
      found.push(Problem.make({ code, path: key, what: `The ${key} is ${value}`, why: "The chart can't be drawn at that size", fix: key === "nodePadding" ? "Give 0 or more" : "Give 1 or more" }))
    }
  }
  for (const [name, color] of Object.entries(model.colors ?? {})) {
    if (Sanitize.style(`fill:${color}`).dropped.length > 0) {
      found.push(Problem.make({
        code: "sankey-color",
        severity: "warning",
        path: Problem.pathOf(["colors", name]),
        what: `The colour for "${name}" is "${color}"`,
        why: "The drawing only takes colours it can check, so the node keeps its series tone",
        fix: "Give a colour such as #4e79a7 or red"
      }))
    }
  }
  if (model.links.length === 0) {
    found.push(Problem.make({
      code: "sankey-empty",
      severity: "warning",
      path: "links",
      what: "The diagram has no links",
      why: "There is nothing to draw",
      fix: "Add a link with a source, a target and a flow"
    }))
  } else if (model.links.every((link) => !(link.value > 0))) {
    found.push(Problem.make({ code: "sankey-zero", severity: "warning", path: "links", what: "Every flow is 0", why: "No band has a thickness", fix: "Give at least one link a flow above 0" }))
  }
  return found
}

type Label = { value: string; width: number; nameWidth: number; valueWidth: number; after: boolean; left: number; y: number }

const draw = (model: Model, options?: Type.Drawing) => {
  const measure = options?.measure
  const size = options?.size ?? Frame.SIZE
  const names = nodes(model)
  const index = new Map(names.map((name, at) => [name, at]))
  const graph: Layout.Graph = { count: names.length, links: model.links.map((link) => ({ source: index.get(link.source) ?? 0, target: index.get(link.target) ?? 0, value: link.value })) }
  const natural = option(model.width, 600, 1, 10000)
  const chartHeight = option(model.height, 400, 1, 10000)
  const showValues = model.showValues !== false
  const prefix = model.prefix ?? ""
  const suffix = model.suffix ?? ""
  const outlined = model.outlined === true
  const alignment = model.alignment !== undefined && ALIGNMENTS.includes(model.alignment) ? model.alignment : "justify"
  const linkColor = model.linkColor ?? "source"

  const build = (chartWidth: number) => {
    const least = Math.round(size * 0.625)
    // Labels shrink with a chart narrowed to fit, as they would if the whole picture were scaled down.
    let small = Math.max(least, Math.round(size * 0.875 * Math.min(1, chartWidth / natural)))
    const nodeWidth = Math.min(option(model.nodeWidth, 10, 1, 200), chartWidth)
    const lay = (labelSize: number): Layout.SankeyLayout =>
      Layout.layoutSankey(graph, { width: chartWidth, height: chartHeight, nodeWidth, nodePadding: option(model.nodePadding, 12, 0, 200) + (showValues ? VALUE_GAP : 0), labelHeight: Math.max(labelSize * 1.15, Text.words("Ag", { size: labelSize, measure }).height + 1), alignment })
    let layout = lay(small)
    // Labels also shrink with the most crowded column, so each keeps about LABEL_ROOM lines.
    const rows = new Map<number, number>()
    let fullest = 1
    for (const node of layout.nodes) {
      const count = (rows.get(node.layer) ?? 0) + 1
      rows.set(node.layer, count)
      if (count > fullest) fullest = count
    }
    const crowded = Math.max(least, Math.round(chartHeight / fullest / LABEL_ROOM))
    if (crowded < small) {
      small = crowded
      layout = lay(small)
    }
    const placed = layout.nodes
    const lineHeight = small * 1.5

    // Labels sit beside the bars, on the side that faces the middle of the chart unless that side is crowded.
    let central = 0
    let most = 0
    for (const node of placed) {
      if (node.value > most) {
        most = node.value
        central = node.layer
      }
    }
    let minX = 0
    let maxX = chartWidth
    let minY = 0
    let maxY = chartHeight
    const labels: Array<Label> = placed.map((node, at) => {
      const name = names[at] ?? ""
      const value = showValues ? `${prefix}${rounded(node.value)}${suffix}` : ""
      const nameWidth = Text.words(name, { size: small, measure }).width
      const valueWidth = value === "" ? 0 : Text.words(value, { size: small, measure }).width
      const width = value === "" ? nameWidth : Text.words(`${name} ${value}`, { size: small, measure }).width
      const after = outlined ? node.layer >= central : node.x < chartWidth / 2
      const x = after ? node.x + nodeWidth + LABEL_GAP : node.x - LABEL_GAP
      const y = node.y + node.height / 2
      minX = Math.min(minX, after ? x : x - width)
      maxX = Math.max(maxX, after ? x + width : x)
      minY = Math.min(minY, y - small * 0.75)
      maxY = Math.max(maxY, y + small * 0.75)
      return { value, width, nameWidth, valueWidth, after, left: after ? x : x - width, y }
    })
    // A label moves at most one line; retain two bands on each side.
    const bands = new Map<number, Array<Label>>()
    if (placed.length <= CAREFUL) {
      for (const label of labels) {
        const band = Math.floor(label.y / lineHeight)
        for (const key of [band - 2, band - 1, band, band + 1, band + 2]) {
          const nearby = bands.get(key)
          if (nearby !== undefined) nearby.push(label)
          else bands.set(key, [label])
        }
      }
    }
    placed.forEach((node, at) => {
      const label = labels[at]
      if (label === undefined || placed.length > CAREFUL) return
      const overlapsLabel = (left: number, y: number): boolean =>
        (bands.get(Math.floor(y / lineHeight)) ?? []).some((other) => other !== label && Math.abs(other.y - y) < lineHeight && left < other.left + other.width + LABEL_GAP && left + label.width > other.left - LABEL_GAP)
      // Try the other side, then an adjacent line when both sides are crowded.
      if (!overlapsLabel(label.left, label.y)) return
      for (const dy of [0, -0.5, 0.5, -1, 1, -1.5, 1.5, -2, 2].map((lines) => lines * lineHeight)) {
        for (const after of [label.after, !label.after]) {
          const left = after ? node.x + nodeWidth + LABEL_GAP : node.x - LABEL_GAP - label.width
          const y = label.y + dy
          if (overlapsLabel(left, y) || left < minX || left + label.width > maxX || y - small * 0.75 < minY || y + small * 0.75 > maxY) continue
          if (placed.some((bar, j) => j !== at && left < bar.x + nodeWidth + LABEL_GAP && left + label.width > bar.x - LABEL_GAP && y - small * 0.75 < bar.y + bar.height && y + small * 0.75 > bar.y)) continue
          // A label stays nearer its own bar than any other in the column, so it can't name that one.
          const own = Math.max(0, node.y - y, y - node.y - node.height)
          if (placed.some((bar, j) => j !== at && bar.x === node.x && Math.max(0, bar.y - y, y - bar.y - bar.height) <= own)) continue
          label.left = left
          label.y = y
          label.after = after
          return
        }
      }
    })

    const heading = Frame.title(model.title, { size, measure })
    const headingHeight = heading?.height ?? 0
    const across = Math.max(maxX - minX, heading?.words.width ?? 0)
    const ox = Frame.PAD - minX + (across - (maxX - minX)) / 2
    const oy = Frame.PAD + headingHeight - minY
    const width = Math.ceil(across + 2 * Frame.PAD)
    const height = Math.ceil(maxY - minY + headingHeight + 2 * Frame.PAD)
    return { layout, labels, small, nodeWidth, ox, oy, width, height, heading }
  }

  // The chart gives up width when the page has less than the whole drawing takes.
  const { layout, labels, small, nodeWidth, ox, oy, width, height, heading } = Fit.across(options?.room, natural, build)
  const placed = layout.nodes

  const custom = new Map<string, Record<string, string>>()
  for (const [name, color] of Object.entries(model.colors ?? {})) {
    const styled = Sanitize.style(`fill:${color}`).style
    if (styled["fill"] !== undefined) custom.set(name, styled)
  }
  const fixed = linkColor === "source" || linkColor === "target" ? undefined : Sanitize.style(`fill:${linkColor}`).style
  const marks: Array<MarkType> = [...Frame.marks(heading, width)]

  const first = new Map<string, Mark.Of>()
  model.links.forEach((link, at) => {
    if (!first.has(link.source)) first.set(link.source, ["links", at, "source"])
    if (!first.has(link.target)) first.set(link.target, ["links", at, "target"])
  })

  const seen = new Map<string, number>()
  layout.links.forEach((link, at) => {
    const source = model.links[at]
    if (source === undefined) return
    const from = placed[link.source]
    const to = placed[link.target]
    if (from === undefined || to === undefined) return
    const end = linkColor === "target" ? link.target : link.source
    const half = Math.max(link.thickness, 1) / 2
    const x0 = from.x + nodeWidth + ox
    const x1 = to.x + ox
    const sy = link.sourceY + oy
    const ty = link.targetY + oy
    const mid = (x0 + x1) / 2
    const segments: ReadonlyArray<Segment> = [
      ["M", x0, sy - half],
      ["C", mid, sy - half, mid, ty - half, x1, ty - half],
      ["L", x1, ty + half],
      ["C", mid, ty + half, mid, sy + half, x0, sy + half],
      ["Z"]
    ]
    const pair = `${source.source} -> ${source.target}`
    const count = (seen.get(pair) ?? 0) + 1
    seen.set(pair, count)
    const own = fixed ?? custom.get(names[end] ?? "")
    marks.push({
      id: `link:${pair}${count > 1 ? ` #${count}` : ""}`,
      role: "flow",
      of: ["links", at],
      shape: { type: "path", segments },
      fill: Paint.series(end),
      opacity: 0.4,
      ...(own === undefined ? {} : { style: own }),
      title: `${Label.decode(source.source)} → ${Label.decode(source.target)}: ${prefix}${rounded(source.value)}${suffix}`
    })
  })
  placed.forEach((node, at) => {
    const name = names[at] ?? ""
    const style = custom.get(name)
    const bar = Math.max(node.height, 1)
    marks.push({
      id: `node:${name}`,
      role: "node",
      of: first.get(name) ?? ["links"],
      shape: { type: "box", x: node.x + ox, y: node.y + oy, width: nodeWidth, height: bar, radius: Math.min(2, bar / 2) },
      fill: Paint.series(at),
      ...(style === undefined ? {} : { style }),
      title: `${Label.decode(name)}: ${prefix}${rounded(node.value)}${suffix}`
    })
  })
  const halo = { stroke: Paint.tone("bg"), "stroke-width": "3", "stroke-linejoin": "round", "paint-order": "stroke" }
  const space = Text.words(" ", { size: small, measure }).width
  labels.forEach((label, at) => {
    const node = placed[at]
    if (node === undefined) return
    const name = names[at] ?? ""
    const of = first.get(name) ?? ["links"]
    const y = label.y + oy
    const nameX = label.after ? label.left + ox : label.left + ox + label.width
    const nameMark = Text.mark(`label:${name}`, "label", of, Text.words(name, { size: small, align: label.after ? "start" : "end", measure }), { x: nameX, middle: y, round: false })
    marks.push(outlined ? { ...nameMark, style: halo } : nameMark)
    if (label.value !== "") {
      const valueX = label.after ? label.left + ox + label.nameWidth + space : label.left + ox + label.width - label.nameWidth - space
      const valueMark = Text.mark(`value:${name}`, "value", of, Text.words(label.value, { size: small, align: label.after ? "start" : "end", measure }), { x: valueX, middle: y, round: false, fill: "muted" })
      marks.push(outlined ? { ...valueMark, style: halo } : valueMark)
    }
  })
  return { title: title(model), width: Math.ceil(width), height: Math.ceil(height), marks, description: describe(model) }
}

const describe = (model: Model): string => {
  const names = nodes(model)
  const lines = [Prose.heading(title(model)), ""]
  const prefix = model.prefix ?? ""
  const suffix = model.suffix ?? ""
  const written = (value: number): string => `${prefix}${Prose.num(value)}${suffix}`
  lines.push(`A Sankey diagram of ${Kit.plural(names.length, "node")} and ${Kit.plural(model.links.length, "flow")}.`, "")
  if (model.links.length > 0) {
    lines.push(Kit.table(["From", "To", "Flow"], model.links.map((link) => [Label.decode(link.source), Label.decode(link.target), written(link.value)])), "")
    lines.push(Kit.table(["Node", "In", "Out"], names.map((name) => [Label.decode(name), written(model.links.filter((link) => link.target === name).reduce((sum, link) => sum + link.value, 0)), written(model.links.filter((link) => link.source === name).reduce((sum, link) => sum + link.value, 0))])), "")
  }
  return lines.join("\n").trimEnd()
}

/**
 * The Sankey diagram as a type: its name, the functions over its model that title, check, draw and describe it, and
 * its one form, which follows the room: its chart gives up the width the drawing hangs over a narrow one.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const type: Type.Type<Model> = Type.make({ name: "sankey", title, check, draw, describe, forms: () => Fit.FORMS })
