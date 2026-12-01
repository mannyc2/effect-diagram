/**
 * A graph's scene as marks: every node, line, arrow, label, frame, header, band, divider and route mark,
 * each with an id that stays the same when the diagram changes around it, so two drawings blend.
 */
import * as Sanitize from "../picture/Sanitize.ts"
import type { Diagram, Edge, Group, Node, Size } from "../../model/Diagram.ts"
import * as Label from "../../text/Label.ts"
import * as Layout from "../layout/Layout.ts"
import * as Mark from "../../model/Mark.ts"
import * as Parts from "../picture/Parts.ts"
import type { Box, Mark as MarkType, Words } from "../../model/Mark.ts"
import type * as Measure from "../text/Measure.ts"
import * as Rows from "../layout/Rows.ts"
import * as Shapes from "../picture/Shapes.ts"

/** The least a press target takes across and down. */
const TARGET = 24

/** What the marks are made from: the scene's lists, before it has marks. */
export type Lists = Readonly<{
  nodes: ReadonlyArray<Readonly<{ id: string; box: Box }>>
  edges: ReadonlyArray<
    Readonly<{
      from: string
      to: string
      curves: ReadonlyArray<Readonly<{ start: Mark.Point; c1: Mark.Point; c2: Mark.Point; end: Mark.Point }>>
      arrows: ReadonlyArray<ReadonlyArray<Mark.Point>>
      label?: Box | undefined
    }>
  >
  frames: ReadonlyArray<Readonly<{ id: string; box: Box; label?: Box | undefined }>>
  headers: ReadonlyArray<Readonly<{ id: string; label: string; box: Box }>>
  bands: ReadonlyArray<Readonly<{ id: string; label: string; box: Box; header: Box }>>
  dividers: ReadonlyArray<Readonly<{ x: number; top: number; bottom: number }>>
  route?: Readonly<{
    legs: ReadonlyArray<ReadonlyArray<Readonly<{ start: Mark.Point; c1: Mark.Point; c2: Mark.Point; end: Mark.Point }>>>
    marks: ReadonlyArray<Readonly<{ label: string; node: string; box: Box }>>
  }> | undefined
}>

export const TEXT = { label: 14, note: 12, small: 12, pad: 10 } as const

/** A node's picture: the square it's drawn in, and the room between it and the label under it, as Pele draws one. */
export const IMAGE = { side: 80, gap: 6 } as const

/** The address of a node's picture, where the allow-list passes it for images; undefined otherwise. */
export const imageOf = (node: Node): string | undefined => (node.image === undefined ? undefined : Sanitize.href(node.image, Sanitize.IMAGE_SCHEMES))

/**
 * The box a node's image is drawn in, how it fits it, and whether it sits over the words or under them. An
 * image given both a width and a height and no fit fills them, as Mermaid stretches one without its constraint.
 */
export const imageBoxOf = (node: Node): Readonly<{ width: number; height: number; fit: "contain" | "fill"; below: boolean }> => ({
  width: node.imageWidth ?? IMAGE.side,
  height: node.imageHeight ?? IMAGE.side,
  fit: node.imageFit ?? (node.imageWidth !== undefined && node.imageHeight !== undefined ? "fill" : "contain"),
  below: node.imageAt === "bottom"
})

/**
 * Each edge's mark id, which names its line: `edge:` and the edge's own id where it has one, or its ends, with a
 * count where two edges with no id of their own share them.
 */
export const edgeIds = (edges: ReadonlyArray<Pick<Edge, "from" | "to" | "id">>): ReadonlyArray<string> => {
  const seen = new Map<string, number>()
  return edges.map((edge) => {
    if (edge.id !== undefined) return `edge:${edge.id}`
    const base = `${edge.from}>${edge.to}`
    const count = seen.get(base) ?? 0
    seen.set(base, count + 1)
    return count === 0 ? `edge:${base}` : `edge:${base}:${count}`
  })
}

/**
 * The edges, with each that the layout runs between other ends than it is written between, such as a line to a
 * group drawn to the group's first node, named by the ends it is written between, as an edge's own id names a line
 * in place of its ends: `written` gives, edge by edge, the ends it is written to where they differ. So the line's
 * marks, and a drawing placed near it, name it as it's written, as the rail and Mermaid's ids do, and a line
 * written to the group's first node keeps its own name.
 */
export const namedAsWritten = <E extends Pick<Edge, "from" | "to" | "id">>(
  edges: ReadonlyArray<E>,
  written: (at: number) => Readonly<{ from?: string | undefined; to?: string | undefined }> | undefined
): Array<E> => {
  const names = edgeIds(edges.map((edge, at) => ({ id: edge.id, from: written(at)?.from ?? edge.from, to: written(at)?.to ?? edge.to })))
  return edges.map((edge, at) => {
    const ends = written(at)
    const name = names[at]
    return (ends?.from === undefined && ends?.to === undefined) || name === undefined ? edge : { ...edge, id: name.slice("edge:".length) }
  })
}

/**
 * What a screen reader calls a line: its label as plain words, or where the label has no words once its marks and
 * icons are taken out, its ends' words, "from Paid to Points". So a label that is only an icon calls the line by
 * its ends, whether or not a page draws the icon. An end is a node, called by its words, or else its kind or its
 * id, or a group, by its words or else its id. `ends` are the parts the line was written between, where the layout
 * drew it between others: a line to a group drawn to the first node inside it is called for the group.
 */
const partWord = (part: Node | Group | undefined, id: string): string =>
  (part?.label === undefined || part.label === "" ? "" : Label.plain(part.label).trim()) || part?.kind || id

const lineNameAt = (
  edge: Edge,
  from: string,
  to: string,
  nodes: ReadonlyArray<Node>,
  groups: ReadonlyArray<Group>,
  nodeIdx: ReadonlyMap<string, number>,
  words: Array<string | undefined>,
  groupIdx: ReadonlyMap<string, number> | undefined
): string => {
  const plain = edge.label === undefined || edge.label === "" ? "" : Label.plain(edge.label)
  if (plain.trim() !== "") return plain
  const word = (id: string): string => {
    const ni = nodeIdx.get(id)
    if (ni !== undefined) return (words[ni] ??= partWord(nodes[ni], id))
    const gi = groupIdx?.get(id)
    return partWord(gi === undefined ? undefined : groups[gi], id)
  }
  return `from ${word(from)} to ${word(to)}`
}

export const lineName = (diagram: Diagram, edge: Edge, ends: Readonly<{ from: string; to: string }> = edge): string => {
  const groups = diagram.groups ?? []
  const gIdx = groups.length === 0 ? undefined : new Map(groups.map((g, i) => [g.id, i]))
  const { idx, words } = nodeLookupOf(diagram.nodes)
  return lineNameAt(edge, ends.from, ends.to, diagram.nodes, groups, idx, words, gIdx)
}

/**
 * Each label with its icons as the page's resolver draws them, a node's own icon over its label, or left out
 * without one, for a layout to give each label the room of what is drawn: a label of an icon alone is no label. A
 * node's, a line's, a group's, a lane's and a band's alike, so every type that draws through Arrange gives it its
 * diagram through here and Arrange handles no icon.
 */
export const iconed = (diagram: Diagram, icons?: Label.Icons): Diagram => {
  const has = (p: Readonly<{ label?: string | undefined }>): boolean => p.label !== undefined && p.label.includes(":fa-") && Label.icons(p.label).length > 0
  const lists = [diagram.nodes, diagram.edges, diagram.groups ?? [], diagram.lanes ?? [], diagram.bands ?? []]
  if (!diagram.nodes.some((n) => n.icon !== undefined) && !lists.some((parts) => parts.some(has))) return diagram
  const drawn = (text: string): string => Label.withIcons(text, icons).trim()
  const words = <Part extends Readonly<{ label?: string | undefined }>>(part: Part): Part => (part.label === undefined ? part : { ...part, label: drawn(part.label) })
  return {
    ...diagram,
    nodes: diagram.nodes.map((node) => ({ ...node, label: drawn(node.icon === undefined ? node.label : `${node.icon}\n${node.label}`) })),
    edges: diagram.edges.map(words),
    ...(diagram.groups === undefined ? {} : { groups: diagram.groups.map(words) }),
    ...(diagram.lanes === undefined ? {} : { lanes: diagram.lanes.map(words) }),
    ...(diagram.bands === undefined ? {} : { bands: diagram.bands.map(words) })
  }
}

const stack = (parts: ReadonlyArray<Words>, box: Box): ReadonlyArray<Readonly<{ words: Words; box: Box }>> => {
  const total = parts.reduce((sum, words) => sum + words.height, 0)
  let top = box.y + (box.height - total) / 2
  return parts.map((words) => {
    const placed = { words, box: { x: box.x, y: top, width: box.width, height: words.height } }
    top += words.height
    return placed
  })
}

/** The tones a part of a shape is painted in. */
const painted = (paint: Shapes.Paint): Pick<MarkType, "fill" | "stroke"> => {
  switch (paint) {
    case "outline":
      return { fill: "bg", stroke: "line" }
    case "fill":
      return { fill: "bg", stroke: "none" }
    case "line":
      return { stroke: "line" }
    case "solid":
      return { fill: "fg", stroke: "fg" }
    case "none":
      return { fill: "none", stroke: "none" }
  }
}

/** The words of a label and note laid out to fit a shape's inner box, asking a shape that narrows how wide they may run at their height. */
const fitted = (
  shape: Shapes.Outline,
  box: Box,
  node: Node,
  measure: Measure.Measure | undefined,
  resolve: Label.Resolve = {},
  above = 0
): Readonly<{ inner: Box; parts: ReadonlyArray<Words> }> => {
  const pad = Shapes.padOf(shape, TEXT.pad)
  const lay = (inner: Box): ReadonlyArray<Words> => {
    const width = Math.max(8, inner.width - pad * 2)
    const label = Label.layout(node.label, { size: TEXT.label, maxWidth: width, measure, ...resolve, weight: 600 })
    const note = node.note === undefined ? undefined : Label.layout(node.note, { size: TEXT.note, maxWidth: width, measure, ...resolve })
    return note === undefined ? [label] : [label, note]
  }
  if (shape.inner === undefined) {
    const inner = Shapes.inner(shape, box)
    return { inner, parts: lay(inner) }
  }
  // A picture over the words takes `above` of the height the shape is asked to hold.
  const height = (parts: ReadonlyArray<Words>): number => parts.reduce((sum, words) => sum + words.height, above)
  let inner = Shapes.inner(shape, box, { width: box.width, height: Label.layout("A", { size: TEXT.label, measure, ...resolve }).height + above + pad })
  let parts = lay(inner)
  for (let round = 0; round < 2; round++) {
    const next = Shapes.inner(shape, box, { width: box.width, height: height(parts) + pad })
    if (Math.abs(next.width - inner.width) < 0.5) break
    inner = next
    parts = lay(inner)
  }
  return { inner, parts }
}

/** A node's card: its shape's outline at its box, or its whole box, drawn bare, where the shape is smaller than a finger's press. */
const makeCard = (node: Node, index: number, box: Box, drawn: Mark.Shape, paint: Pick<MarkType, "fill" | "stroke">, isSmall: boolean): MarkType => ({
  id: `node:${node.id}`,
  role: "node",
  of: ["nodes", index],
  ...(node.kind === undefined ? {} : { kind: node.kind }),
  ...(node.style === undefined ? {} : { style: node.style }),
  ...(node.link === undefined ? {} : { link: { href: node.link, ...(node.target === undefined ? {} : { target: node.target }) } }),
  ...(node.tooltip === undefined ? {} : { title: Label.decode(node.tooltip) }),
  ...(isSmall ? { shape: { type: "box" as const, ...box }, fill: "none", stroke: "none" } : { shape: drawn, ...paint }),
  press: true,
  card: true
})

type CachedNodeMarks = Readonly<{ index: number; x: number; y: number; w: number; h: number; marks: ReadonlyArray<MarkType> }>

const nodeMarksCache = new WeakMap<Node, CachedNodeMarks>()
const nodeIndexCache = new WeakMap<ReadonlyArray<Node>, Readonly<{ idx: Map<string, number>; words: Array<string | undefined> }>>()
const curvesPathCache = new WeakMap<Lists["edges"][number]["curves"], Mark.PathShape>()
const polyPathCache = new WeakMap<ReadonlyArray<Mark.Point>, Mark.PathShape>()

const memo = <K extends object, V>(cache: WeakMap<K, V>, key: K, make: (k: K) => V): V => {
  let hit = cache.get(key)
  if (hit === undefined) cache.set(key, (hit = make(key)))
  return hit
}

const nodeLookupOf = (nodes: ReadonlyArray<Node>): Readonly<{ idx: Map<string, number>; words: Array<string | undefined> }> =>
  memo(nodeIndexCache, nodes, () => {
    const idx = new Map<string, number>()
    nodes.forEach((n, i) => { if (!idx.has(n.id)) idx.set(n.id, i) })
    return { idx, words: new Array<string | undefined>(nodes.length) }
  })

const sameBox = (hit: CachedNodeMarks | undefined, index: number, box: Box): hit is CachedNodeMarks =>
  hit !== undefined && hit.index === index && hit.x === box.x && hit.y === box.y && hit.w === box.width && hit.h === box.height

const cardOf = (node: Node, index: number, box: Box): MarkType => {
  const hit = nodeMarksCache.get(node)
  if (sameBox(hit, index, box) && hit.marks[0]?.role === "node") return hit.marks[0]
  const shape = Shapes.of(node.shape)
  const drawn = Shapes.outline(shape, box)
  const drawnBox = Mark.shapeBox(drawn)
  return makeCard(node, index, box, drawn, painted(shape.paint ?? "outline"), drawnBox.width < TARGET - 0.01 || drawnBox.height < TARGET - 0.01)
}

const pushNodeMarks = (
  marks: Array<MarkType>,
  node: Node,
  index: number,
  box: Box,
  measure: Measure.Measure | undefined,
  resolve: Label.Resolve
): void => {
  const canCache = measure === undefined && resolve.icons === undefined && resolve.math === undefined
  if (canCache) {
    const hit = nodeMarksCache.get(node)
    if (sameBox(hit, index, box)) {
      for (const m of hit.marks) marks.push(m)
      return
    }
  }
  const beforeLen = marks.length
  const shape = Shapes.of(node.shape)
  const id = `node:${node.id}`
  const of = ["nodes", index] as const
  const drawn = Shapes.outline(shape, box)
  const drawnBox = Mark.shapeBox(drawn)
  const paint = painted(shape.paint ?? "outline")
  const isSmall = drawnBox.width < TARGET - 0.01 || drawnBox.height < TARGET - 0.01
  Shapes.behind(shape, box).forEach((part, at) => marks.push({
    id: `${id}:behind:${at}`, role: "node-detail", of, ...(node.kind === undefined ? {} : { kind: node.kind }), shape: part, ...paint, ...(node.style === undefined ? {} : { style: node.style }), card: true
  }))
  marks.push(makeCard(node, index, box, drawn, paint, isSmall))
  if (isSmall) {
    marks.push({ id: `${id}:shape`, role: "node-detail", of, ...(node.kind === undefined ? {} : { kind: node.kind }), shape: drawn, ...paint, ...(node.style === undefined ? {} : { style: node.style }), card: true })
  }
  Shapes.extras(shape, box).forEach((extra, at) => marks.push({
    id: `${id}:detail:${at}`, role: "node-detail", of, ...(node.kind === undefined ? {} : { kind: node.kind }), shape: extra.shape, ...painted(extra.paint), card: true
  }))
  if (node.rows !== undefined && node.rows.length > 0) {
    const inner = Shapes.inner(shape, box)
    const label = Label.layout(node.label, { size: TEXT.label, maxWidth: Math.max(8, inner.width - TEXT.pad * 2), measure, ...resolve, weight: 600 })
    const laid = Rows.layout(node.rows, label, inner, measure, resolve)
    marks.push({ id: `${id}:label`, role: "node-label", of: [...of, "label"], shape: { type: "text", ...laid.header }, fill: "fg", words: label, card: true })
    laid.lines.forEach((y, at) => marks.push({
      id: `${id}:rule:${at}`, role: "node-detail", of: [...of, "rows", at], shape: Mark.Path.line([{ x: inner.x, y }, { x: inner.x + inner.width, y }]), stroke: "line", card: true
    }))
    const names = node.rows.map((compartment) => Parts.named(compartment.map((row) => row.cells.filter((cell) => cell !== "").join(" "))))
    laid.cells.forEach((compartment, c) => compartment.forEach((row, r) => {
      const rowName = names[c]?.[r] ?? r
      const rowKind = node.rows?.[c]?.[r]?.kind
      row.forEach((cell, k) => marks.push({
        id: `${id}:row:${c}:${rowName}:${k}`, role: "node-row", of: [...of, "rows", c, r, k], ...(rowKind === undefined ? {} : { kind: rowKind }), shape: { type: "text", ...cell.box }, fill: k === 0 ? "fg" : "muted", words: cell.words, card: true
      }))
    }))
  } else {
    const image = imageOf(node)
    const hasLabel = node.label.trim() !== ""
    if (Shapes.holdsWords(shape) && (hasLabel || image !== undefined)) {
      const room = imageBoxOf(node)
      const above = image === undefined ? 0 : room.height + (hasLabel ? IMAGE.gap : 0)
      const { inner, parts: laid } = fitted(shape, box, node, measure, resolve, above)
      const parts = hasLabel ? laid : []
      const slot: ReadonlyArray<Words> = above === 0 ? [] : [{ size: 0, lineHeight: 0, align: "middle", lines: [], width: room.width, height: above }]
      const placed = stack(room.below ? [...parts, ...slot] : [...slot, ...parts], inner)
      if (image !== undefined) {
        const at = room.below ? placed[placed.length - 1] : placed[0]
        if (at !== undefined) {
          const width = Math.min(room.width, inner.width)
          marks.push({
            id: `${id}:image`, role: "node-image", of: [...of, "image"],
            shape: { type: "box", x: inner.x + (inner.width - width) / 2, y: at.box.y + (room.below && hasLabel ? IMAGE.gap : 0), width, height: room.height },
            fill: "none", image: { href: image, ...(room.fit === "fill" ? { fit: "fill" as const } : {}) }, card: true
          })
        }
      }
      const start = room.below ? 0 : slot.length, end = room.below ? placed.length - slot.length : placed.length
      const textColor = node.style?.["color"]
      for (let i = start; i < end; i++) {
        const entry = placed[i]
        if (entry === undefined) continue
        const part = i - start
        marks.push({
          id: part === 0 ? `${id}:label` : `${id}:note`, role: part === 0 ? "node-label" : "node-note",
          of: [...of, part === 0 ? "label" : "note"], shape: { type: "text", ...entry.box },
          fill: part === 0 ? "fg" : "muted", ...(textColor === undefined ? {} : { style: { fill: textColor } }), words: entry.words, card: true
        })
      }
    }
  }
  if (canCache) nodeMarksCache.set(node, { index, x: box.x, y: box.y, w: box.width, h: box.height, marks: marks.slice(beforeLen) })
}

/** The pill a line's words take: a press target's size at least, and taller for a tall formula. */
const pillOf = (words: Words): Readonly<{ width: number; height: number }> => ({
  width: Math.max(TARGET, Math.ceil(words.width) + 18),
  height: Math.max(24, Math.ceil(words.height) + 6)
})

/** A line's label box sized to its words, about the middle of the box the layout gave it. */
const fitPill = (box: Box, words: Words): Box => {
  const { width, height } = pillOf(words)
  return { x: box.x + (box.width - width) / 2, y: box.y + (box.height - height) / 2, width, height }
}

const holdsInline = (words: Words): boolean => words.lines.some((line) => line.runs.some((run) => run.inline !== undefined))

/**
 * The room a line's label takes with a page's icons and formulas, as the marks lay it out, for the layout's
 * `labels`, wrapped at `wrap`. Undefined for a label they leave as text, which the layout sizes by its text as ever.
 */
export const labelSize = (
  label: string,
  measure: Measure.Measure | undefined,
  resolve: Label.Resolve,
  wrap?: number
): Readonly<{ width: number; height: number }> | undefined => {
  if (resolve.icons === undefined && resolve.math === undefined) return undefined
  const words = Label.layout(label, { size: TEXT.small, measure, maxWidth: wrap, ...resolve })
  return holdsInline(words) ? pillOf(words) : undefined
}

/**
 * The diagram with each line's label whose words aren't its text alone, with a page's icons or formulas, given the
 * room its marks draw it in, in its layout's `labels`, wrapped where they wrap it, whichever layout places it. A room
 * the layout gives is kept. A type gives Arrange its diagram through it, so a label's room is what is drawn.
 */
export const labelled = (diagram: Diagram, measure: Measure.Measure | undefined, resolve: Label.Resolve): Diagram => {
  if (resolve.icons === undefined && resolve.math === undefined) return diagram
  const layout = diagram.layout ?? Layout.DEFAULT
  const given = layout.labels ?? {}
  const measured = diagram.edges.flatMap((edge, index): ReadonlyArray<readonly [string, Size]> => {
    const size = given[String(index)] !== undefined || edge.label === undefined || edge.label.trim() === "" ? undefined : labelSize(edge.label, measure, resolve, Layout.wrapOf(diagram))
    return size === undefined ? [] : [[String(index), size]]
  })
  return measured.length === 0 ? diagram : { ...diagram, layout: { ...layout, labels: { ...given, ...Object.fromEntries(measured) } } }
}

/**
 * The room a line's label takes as the marks draw it: with a page's icons and formulas, or on the lines it wraps onto
 * at `wrap` or is written on. Undefined for words on one line, which `Layout.labelBox` sizes.
 */
export const drawnSize = (
  label: string,
  measure: Measure.Measure | undefined,
  resolve: Label.Resolve,
  wrap: number | undefined
): Size | undefined => labelSize(label, measure, resolve, wrap) ?? Layout.wrappedSize(label, wrap)

/** Every mark of a graph's drawing, in paint order: bands, frames, dividers, lines, labels, nodes, the route. The labels' icons and formulas through `resolve`. */
/** A group's frame, at its box. */
const frameOf = (frame: Lists["frames"][number], index: number, group: Group | undefined): MarkType => ({
  id: `frame:${frame.id}`,
  role: "frame",
  of: ["groups", index],
  ...(group?.kind === undefined ? {} : { kind: group.kind }),
  shape: { type: "box", ...frame.box, radius: 12 },
  fill: "frame-bg",
  stroke: "frame-line"
})

/**
 * The marks of a drawing's places and nothing more: each group's frame and each node's card, by the ids and the
 * shapes `marksOf` gives them, with no line, no words and no detail, as a drag's probe reads where a part goes.
 */
export const cardsOf = (diagram: Diagram, lists: Lists): ReadonlyArray<MarkType> => {
  const groups = diagram.groups ?? []
  const marks: Array<MarkType> = []
  if (lists.frames.length > 0) {
    const groupIdx = new Map<string, number>()
    groups.forEach((g, i) => { if (!groupIdx.has(g.id)) groupIdx.set(g.id, i) })
    for (const frame of lists.frames) {
      const index = groupIdx.get(frame.id) ?? -1
      marks.push(frameOf(frame, index, groups[index]))
    }
  }
  lists.nodes.forEach((placed, index) => {
    const node = diagram.nodes[index]
    if (node !== undefined) marks.push(cardOf(node, index, placed.box))
  })
  return marks
}

export const marksOf = (diagram: Diagram, lists: Lists, measure?: Measure.Measure, resolve: Label.Resolve = {}): ReadonlyArray<MarkType> => {
  const marks: Array<MarkType> = []
  const groups = diagram.groups ?? []
  const groupIdx = groups.length === 0 ? undefined : new Map<string, number>()
  if (groupIdx !== undefined) groups.forEach((g, i) => { if (!groupIdx.has(g.id)) groupIdx.set(g.id, i) })
  const { idx: nodeIdx, words: nodeWords } = nodeLookupOf(diagram.nodes)
  if (lists.bands.length > 0) {
    const used = new Set(diagram.nodes.flatMap((n) => (n.band === undefined ? [] : [n.band])))
    const bandList = diagram.bands ?? []
    for (const band of lists.bands) {
      const { x, y, width } = band.box, bIndex = bandList.findIndex((b) => b.id === band.id)
      marks.push(
        { id: `band:${band.id}`, role: "band", of: ["bands", bIndex], shape: Mark.Path.line([{ x, y }, { x: x + width, y }]), stroke: "frame-line" },
        { id: `band:${band.id}:label`, role: "band-label", of: ["bands", bIndex, "label"], shape: { type: "text", ...band.header }, fill: used.has(band.id) ? "fg" : "muted", words: Label.layout(band.label, { size: TEXT.small, maxWidth: Math.max(8, band.header.width - 12), measure, ...resolve, align: "middle" }) }
      )
    }
  }
  if (lists.frames.length > 0) {
    const depth = (id: string | undefined, seen = 0): number => {
      const gi = id === undefined || seen > groups.length ? undefined : groupIdx?.get(id)
      return gi === undefined ? 0 : 1 + depth(groups[gi]?.group, seen + 1)
    }
    for (const frame of lists.frames.length > 1 ? [...lists.frames].sort((a, b) => depth(a.id) - depth(b.id)) : lists.frames) {
      const index = groupIdx?.get(frame.id) ?? -1, group = groups[index]
      marks.push(frameOf(frame, index, group))
      if (frame.label !== undefined && group?.label !== undefined && group.label.trim() !== "") {
        marks.push({ id: `frame:${frame.id}:label`, role: "frame-label", of: ["groups", index, "label"], shape: { type: "text", ...frame.label }, fill: "muted", words: Label.layout(group.label, { size: TEXT.small, measure, ...resolve, align: "start" }) })
      }
    }
  }
  const lanes = diagram.lanes ?? []
  for (const header of lists.headers) {
    marks.push({ id: `header:${header.id}`, role: "header", of: ["lanes", lanes.findIndex((lane) => lane.id === header.id)], shape: { type: "text", ...header.box }, fill: "muted", words: Label.layout(header.label, { size: TEXT.small, measure, ...resolve, maxWidth: header.box.width, weight: 600 }) })
  }
  lists.dividers.forEach((divider, index) => marks.push({
    id: `divider:${index}`, role: "divider", of: ["layout", "dividers", index], shape: Mark.Path.line([{ x: divider.x, y: divider.top }, { x: divider.x, y: divider.bottom }]), stroke: "divider", dash: "dotted"
  }))
  const ids = edgeIds(diagram.edges), wrap = Layout.wrapOf(diagram)
  const partOf = (id: string): Mark.Of => { const ni = nodeIdx.get(id); return ni !== undefined ? ["nodes", ni] : ["groups", groupIdx?.get(id) ?? -1] }
  lists.edges.forEach((drawn, index) => {
    const edge = diagram.edges[index], id = ids[index] ?? `edge:${index}`, hidden = edge?.line === "invisible"
    const kind = edge?.kind === undefined ? {} : { kind: edge.kind }
    if (!hidden) {
      const ofEdge: Mark.Of = ["edges", index]
      marks.push({
        id,
        role: "line",
        of: ofEdge,
        joins: [partOf(drawn.from), partOf(drawn.to)],
        ...kind,
        shape: memo(curvesPathCache, drawn.curves, Mark.Path.curves),
        stroke: "line",
        strokeWidth: edge?.line === "thick" ? 2.5 : 1.25,
        ...(edge?.line === "dashed" ? { dash: "dashed" as const } : edge?.line === "dotted" ? { dash: "dotted" as const } : {}),
        ...(edge?.style === undefined ? {} : { style: edge.style }),
        ...(edge === undefined ? {} : { name: lineNameAt(edge, edge.from, edge.to, diagram.nodes, groups, nodeIdx, nodeWords, groupIdx) }),
        press: true
      })
      drawn.arrows.forEach((points, at) => marks.push({ id: `${id}:arrow:${at}`, role: "arrow", of: ofEdge, ...kind, shape: memo(polyPathCache, points, Mark.Path.polygon), fill: "line" }))
    }
    const words = drawn.label === undefined || edge?.label === undefined || hidden ? undefined : Label.layout(edge.label, { size: TEXT.small, measure, maxWidth: wrap, ...resolve })
    if (drawn.label !== undefined && edge?.label !== undefined && words !== undefined && !Label.empty(words)) {
      const pill = words.lines.length < 2 && !holdsInline(words) && Label.icons(edge.label).length === 0 ? drawn.label : fitPill(drawn.label, words)
      marks.push({
        id: `${id}:label`, role: "label", of: ["edges", index, "label"], ...kind,
        shape: { type: "box", ...pill, radius: Math.min(pill.height / 2, 12) }, fill: "bg", stroke: "line-faint", words, press: true
      })
    }
  })
  lists.nodes.forEach((placed, index) => {
    const node = diagram.nodes[index]
    if (node !== undefined) pushNodeMarks(marks, node, index, placed.box, measure, resolve)
  })
  lists.route?.legs.forEach((leg, index) => marks.push({ id: `route:${index + 1}`, role: "route", of: ["steps", index + 1], shape: Mark.Path.curves(leg), stroke: "accent", strokeWidth: 2.5 }))
  lists.route?.marks.forEach((marker, index) => marks.push({
    id: `marker:${index}`, role: "marker", of: ["steps", index], shape: { type: "box", ...marker.box, radius: marker.box.height / 2 }, fill: "accent", stroke: "bg", strokeWidth: 2, ink: "on-accent", words: Label.layout(marker.label, { size: TEXT.small, measure, ...resolve, weight: 600 })
  }))
  return marks
}

/**
 * A drawing's marks made again with the page's icons and formulas, and the measure given, for a type whose scene
 * made its marks without them; the drawing as it was when the page gives neither.
 */
export const remarked = <D extends Readonly<{ diagram: Diagram; scene: Lists & Readonly<{ marks: ReadonlyArray<MarkType> }> }>>(
  drawing: D,
  measure: Measure.Measure | undefined,
  resolve: Label.Resolve
): D =>
  resolve.icons === undefined && resolve.math === undefined ? drawing : { ...drawing, scene: { ...drawing.scene, marks: marksOf(drawing.diagram, drawing.scene, measure, resolve) } }
