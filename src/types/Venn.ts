/**
 * The Venn diagram: sets drawn as circles whose areas are in proportion to their sizes, the overlaps between
 * them, and short texts written inside a set or an overlap. A set or an overlap may carry a label and a size,
 * and a style from the source.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/venn/render.ts, layout.ts), Copyright (c) 2026 kepano, MIT
 * License; the licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 0.1.0
 */
import { Option, Schema } from "effect"
import * as Part from "../internal/model/PartAnnotation.ts"
import * as Parts from "../internal/picture/Parts.ts"
import * as Sanitize from "../internal/picture/Sanitize.ts"
import * as Label from "../text/Label.ts"
import * as Prose from "../internal/text/Prose.ts"
import * as Mark from "../model/Mark.ts"
import type { Mark as MarkType } from "../model/Mark.ts"
import * as Paint from "../picture/Paint.ts"
import * as Type from "../draw/Type.ts"
import * as Kit from "../internal/types/chart/Kit.ts"
import * as Frame from "../internal/kit/Frame.ts"
import * as TextKit from "../internal/kit/Text.ts"
import * as Problem from "../model/Problem.ts"
import * as Layout from "../internal/types/chart/VennLayout.ts"

export { Sized as Layout } from "../internal/types/Layout.ts"

/**
 * The model as data: what a value must hold to be one, and what each part means.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Model = /* @__PURE__ */ (() => {
  const Ids = (description: string) => Schema.Array(Schema.String).annotate({ description })
  const VennSet = Schema.Struct({
    id: Schema.String.annotate({ description: "The set's name, which overlaps and texts refer to. No two sets share one" }),
    label: Schema.optionalKey(Schema.String.annotate({ description: "What is written in the circle in place of its id" })),
    size: Schema.optionalKey(Schema.Finite.annotate({ description: "The circle's area, more than 0. 10 when left out" }))
  }).annotate({ ...Part.named("set", { steps: true }), title: "Set", description: "One circle" })
  const Overlap = Schema.Struct({
    sets: Ids("The ids of two or more sets whose circles share this region"),
    label: Schema.optionalKey(Schema.String.annotate({ description: "What is written in the region" })),
    size: Schema.optionalKey(Schema.Finite.annotate({ description: "The region's area, more than 0. 10 divided by the square of the number of sets when left out" }))
  }).annotate({ ...Part.named("overlap"), title: "Overlap", description: "Where two or more circles meet" })
  const Text = Schema.Struct({
    id: Schema.String.annotate({ description: "The text's name, which a style can refer to" }),
    label: Schema.optionalKey(Schema.String.annotate({ description: "What is written, in place of the id" })),
    in: Ids("The ids of the set, or the sets of the overlap, it is written in")
  }).annotate({ ...Part.named("text"), title: "Text", description: "A short line written inside a region" })
  const Rule = Schema.Struct({
    on: Ids("The ids of a set or an overlap, or the id of a text"),
    style: Schema.Record(Schema.String, Schema.String).annotate({ description: "CSS declarations the drawing allows, such as fill, stroke and color" })
  }).annotate({ title: "Style", description: "How a set, an overlap or a text looks" })
  return Schema.Struct({
    title: Schema.optionalKey(Schema.String.annotate({ description: "The diagram's heading" })),
    sets: Schema.Array(VennSet).annotate({ description: "The circles, in the order they take their colours" }),
    overlaps: Schema.optionalKey(Schema.Array(Overlap).annotate({ description: "The regions where circles meet that the diagram states" })),
    texts: Schema.optionalKey(Schema.Array(Text).annotate({ description: "Lines written inside sets and overlaps" })),
    styles: Schema.optionalKey(Schema.Array(Rule).annotate({ description: "Looks for sets, overlaps and texts" }))
  }).annotate({ title: "Venn", description: "A Venn diagram: sets as circles of proportional areas, their overlaps, and texts inside" })
})()
export type Model = typeof Model.Type

/**
 * One circle: a set's id, the label written in it, and its size.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type VennSet = Model["sets"][number]

/**
 * Where two or more circles meet, with the label written in the region and its size.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Overlap = NonNullable<Model["overlaps"]>[number]

/**
 * A short line written inside a set or an overlap.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Text = NonNullable<Model["texts"]>[number]

/**
 * How a set, an overlap or a text looks: the CSS the drawing allows, on the ids it names.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Rule = NonNullable<Model["styles"]>[number]

/**
 * A Venn diagram from what it says. A set may be given as its id.
 *
 * @stability stable
 * @category constructors
 * @since 0.1.0
 */
export const make = (spec: Readonly<Omit<Model, "sets"> & { sets: ReadonlyArray<VennSet | string> }>): Model => ({
  ...spec,
  sets: spec.sets.map((set) => (typeof set === "string" ? { id: set } : set))
})

const SET_SIZE = 10
const RADIUS = 100
const MAX_GROWTH = 1.6
/** The least width the circles are drawn across, however narrow the room: under it their words run into each other. */
const LEAST = 220

/**
 * One key for a list of set ids. Ids may hold any character, so they are not simply joined.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const keyOf = (ids: ReadonlyArray<string>): string => {
  const sorted = [...new Set(ids)].sort()
  return sorted.length === 1 ? (sorted[0] ?? "") : JSON.stringify(sorted)
}

const sizeOfSet = (set: VennSet): number => set.size ?? SET_SIZE
const sizeOfOverlap = (overlap: Overlap): number => overlap.size ?? 10 / new Set(overlap.sets).size ** 2

const title = (model: Model): string => Prose.titleOf("Venn diagram", model.title)

/**
 * Everything wrong with the Venn diagram, each problem with its fix: a set or a text named twice, a size not above 0,
 * an overlap of fewer than two sets, of a set that doesn't exist or larger than its smallest set, a text in no set,
 * in one that doesn't exist or in an overlap the diagram doesn't state, and no sets.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const check = (model: Model): ReadonlyArray<Problem.Problem> => {
  const found: Array<Problem.Problem> = []
  const known = new Map<string, number>()
  model.sets.forEach((set, index) => {
    const first = known.get(set.id)
    if (first !== undefined) {
      found.push(Problem.make({
        code: "venn-duplicate",
        path: Problem.pathOf(["sets", index, "id"]),
        what: `Two sets are named "${set.id}"`,
        why: "The overlaps and texts can't tell which one they mean",
        fix: `Rename set ${index}, or merge it into set ${first}`
      }))
    } else known.set(set.id, index)
    if (set.size !== undefined && !(Number.isFinite(set.size) && set.size > 0)) {
      found.push(Problem.make({
        code: "venn-size",
        path: Problem.pathOf(["sets", index, "size"]),
        what: `"${set.id}" has the size ${set.size}`,
        why: "A circle's area is its size, which has to be more than 0",
        fix: "Give it a size above 0"
      }))
    }
  })
  const regions = new Set<string>(model.sets.map((set) => set.id))
  ;(model.overlaps ?? []).forEach((overlap, index) => {
    const ids = [...new Set(overlap.sets)]
    if (ids.length < 2) {
      found.push(Problem.make({
        code: "venn-overlap-sets",
        path: Problem.pathOf(["overlaps", index, "sets"]),
        what: `An overlap names ${ids.length === 0 ? "no sets" : "one set"}`,
        why: "An overlap is where two or more circles meet",
        fix: "Name two or more sets, or make it a set"
      }))
    }
    ids.forEach((id) => {
      if (!known.has(id)) {
        // Where the name is first written, and the nearest set the overlap doesn't name already, where one is near.
        const path = Problem.pathOf(["overlaps", index, "sets", overlap.sets.indexOf(id)])
        const near = Kit.closest(id, [...known.keys()].filter((set) => !ids.includes(set)))
        found.push(Problem.make({
          code: "venn-unknown-set",
          path,
          what: `An overlap names "${id}", which no set is called`,
          why: "There is no circle for it to overlap",
          fix: Option.match(near, { onNone: () => "Add the set, or fix the name", onSome: (name) => `Change it to \`"${name}"\`, or add the set "${id}"` }),
          change: Option.getOrUndefined(Option.map(near, (value) => Problem.set(path, value)))
        }))
      }
    })
    if (overlap.size !== undefined && !(Number.isFinite(overlap.size) && overlap.size > 0)) {
      found.push(Problem.make({
        code: "venn-size",
        path: Problem.pathOf(["overlaps", index, "size"]),
        what: `The overlap of ${ids.join(", ")} has the size ${overlap.size}`,
        why: "A region's area has to be more than 0",
        fix: "Give it a size above 0"
      }))
    } else if (ids.every((id) => known.has(id)) && ids.length >= 2) {
      const smallest = Math.min(...ids.map((id) => sizeOfSet(model.sets[known.get(id) ?? 0] ?? { id })))
      if (sizeOfOverlap(overlap) > smallest) {
        found.push(Problem.make({
          code: "venn-overlap-big",
          severity: "warning",
          path: Problem.pathOf(["overlaps", index, "size"]),
          what: `The overlap of ${ids.join(", ")} is larger than its smallest set`,
          why: "A region can't be bigger than a circle that holds it, so the circles are drawn as close as they can be",
          fix: "Make the overlap no bigger than the smallest of its sets"
        }))
      }
    }
    regions.add(keyOf(ids))
  })
  const texts = new Set<string>()
  ;(model.texts ?? []).forEach((text, index) => {
    if (texts.has(text.id)) {
      found.push(Problem.make({
        code: "venn-duplicate-text",
        severity: "warning",
        path: Problem.pathOf(["texts", index, "id"]),
        what: `Two texts are named "${text.id}"`,
        why: "A style can't tell which one it means",
        fix: `Rename text ${index}`
      }))
    }
    texts.add(text.id)
    if (text.in.length === 0 || text.in.some((id) => !known.has(id))) {
      // Each name that isn't a set, changed to the nearest set the text doesn't name already, where every one has one
      // and no set is given twice.
      const path = Problem.pathOf(["texts", index, "in"])
      const others = [...known.keys()].filter((set) => !text.in.includes(set))
      const mended = text.in.length === 0 ? Option.none() : Option.filter(
        Option.all(text.in.map((id) => (known.has(id) ? Option.some(id) : Kit.closest(id, others)))),
        (sets) => new Set(sets).size === sets.length
      )
      found.push(Problem.make({
        code: "venn-text-sets",
        path,
        what: `"${text.id}" is written in ${text.in.length === 0 ? "no set" : `a set that doesn't exist (${text.in.join(", ")})`}`,
        why: "It has no circle to go in",
        fix: Option.match(mended, { onNone: () => "Name the set or sets it belongs in", onSome: (sets) => `Write it in ${sets.map((set) => `"${set}"`).join(" and ")}` }),
        change: Option.getOrUndefined(Option.map(mended, (value) => Problem.set(path, value)))
      }))
    } else if (!regions.has(keyOf(text.in))) {
      found.push(Problem.make({
        code: "venn-text-region",
        severity: "warning",
        path: Problem.pathOf(["texts", index, "in"]),
        what: `"${text.id}" is written in the overlap of ${text.in.join(", ")}, which the diagram doesn't state`,
        why: "A region with no overlap of its own has nowhere to write it, so it is left out",
        fix: "Add the overlap, or write the text in one set"
      }))
    }
  })
  if (model.sets.length === 0) {
    found.push(Problem.make({ code: "venn-empty", severity: "warning", path: "sets", what: "The diagram has no sets", why: "There is nothing to draw", fix: "Add a set" }))
  }
  return found
}

type Line = {
  id: string | undefined
  /** The text's place in the model's list, and its mark's id: a text named as an earlier one is numbered. */
  text: Readonly<{ at: number; mark: string }> | undefined
  raw: string
  size: number
  weight: number | undefined
  wrap: number | undefined
  width: number
  height: number
}

type Region = {
  key: string
  sets: ReadonlyArray<string>
  inside: ReadonlyArray<number>
  spot: Layout.Spot
  lines: Array<Line>
  style: Readonly<Record<string, string>>
  across: boolean
  of: Mark.Of
}

const draw = (model: Model, options?: Type.Drawing) => {
  const measure = options?.measure
  const size = options?.size ?? Frame.SIZE
  const small = Math.round(size * 0.875)
  const tiny = Math.round(size * 0.8125)

  const unique = new Map<string, VennSet>()
  for (const set of model.sets) unique.set(set.id, set)
  const sets = [...unique.values()]
  const stated = new Map<string, { sets: ReadonlyArray<string>; label: string | undefined; size: number; of: Mark.Of }>()
  sets.forEach((set, index) => stated.set(set.id, { sets: [set.id], label: set.label, size: sizeOfSet(set), of: ["sets", index] }))
  ;(model.overlaps ?? []).forEach((overlap, index) => {
    const ids = [...new Set(overlap.sets)].sort()
    if (ids.length < 2 || ids.some((id) => !unique.has(id))) return
    stated.set(keyOf(ids), { sets: ids, label: overlap.label, size: sizeOfOverlap(overlap), of: ["overlaps", index] })
  })

  const subsets: Array<Layout.Subset> = [...stated.values()].map(({ sets: ids, size: area }) => ({ sets: ids, size: area }))
  const circles = Layout.layoutCircles(subsets)
  const index = new Map<string, number>()
  circles.forEach((circle, at) => index.set(circle.id, at))

  // Styles for the same targets add up, later declarations winning.
  const declared = new Map<string, Record<string, string>>()
  for (const rule of model.styles ?? []) {
    const key = keyOf(rule.on)
    declared.set(key, { ...(declared.get(key) ?? {}), ...Sanitize.style(Object.entries(rule.style).map(([k, v]) => `${k}:${v}`)).style })
  }
  const styleOf = (key: string): Readonly<Record<string, string>> => declared.get(key) ?? {}
  const weightOf = (style: Readonly<Record<string, string>>): number | undefined => (style["font-weight"] === "bold" || style["font-weight"] === "600" || style["font-weight"] === "700" ? 600 : undefined)
  /** The style a shape keeps: all but the colour of the words. */
  const shapeStyle = (style: Readonly<Record<string, string>>): Record<string, string> => {
    const { color: _color, ...rest } = style
    return rest
  }
  const inkOf = (style: Readonly<Record<string, string>>): Record<string, string> => (style["color"] === undefined ? {} : { fill: style["color"] })
  const lineOf = (id: string | undefined, text: Line["text"], raw: string, fontSize: number, weight: number | undefined, wrap?: number): Line => {
    const words = TextKit.words(raw, { size: fontSize, weight, width: wrap, measure })
    return { id, text, raw, size: fontSize, weight, wrap, width: words.width, height: words.height }
  }

  // Circles that touch each circle; only those can cut into a region of it.
  const neighbors: Array<Array<number>> = circles.map(() => [])
  for (let a = 0; a < circles.length; a++) {
    for (let b = a + 1; b < circles.length; b++) {
      const ca = circles[a]
      const cb = circles[b]
      if (ca !== undefined && cb !== undefined && Math.hypot(ca.x - cb.x, ca.y - cb.y) < ca.r + cb.r) {
        neighbors[a]?.push(b)
        neighbors[b]?.push(a)
      }
    }
  }

  const regions = new Map<string, Region>()
  for (const [key, region] of stated) {
    const inside = region.sets.map((id) => index.get(id) ?? 0)
    const within = new Set(inside)
    let smallest = inside[0] ?? 0
    for (const at of inside) if ((circles[at]?.r ?? 0) < (circles[smallest]?.r ?? 0)) smallest = at
    const style = styleOf(key)
    const text = region.label ?? (region.sets.length === 1 ? region.sets[0] : undefined)
    const others = (neighbors[smallest] ?? []).filter((at) => !within.has(at))
    let spot = Layout.findSpot(circles, inside, others)
    // A region that other circles cover, or all but cover, is written across them instead.
    const across = others.length > 0 && spot.margin < (circles[smallest]?.r ?? 0) * 0.2
    if (across) spot = Layout.findSpot(circles, inside, [])
    const made: Region = { key, sets: region.sets, inside, spot, lines: [], style, across, of: region.of }
    if (text !== undefined && text !== "") made.lines.push(lineOf(undefined, undefined, text, region.sets.length === 1 ? size : small, weightOf(style)))
    regions.set(key, made)
  }
  // Two texts named alike are a warning, not an error, so each draws as a mark of its own: the second numbered.
  const textMarks = Parts.numbered((model.texts ?? []).map((text) => text.id))
  ;(model.texts ?? []).forEach((text, at) => {
    const region = regions.get(keyOf(text.in))
    if (region !== undefined) region.lines.push(lineOf(text.id, { at, mark: textMarks[at] ?? text.id }, text.label ?? text.id, tiny, undefined))
  })

  // Lengths so far are in units of the layout. The scale gives the largest circle a set radius,
  // and grows, within limits, until every region holds what is written in it.
  let largest = 0
  for (const circle of circles) if (circle.r > largest) largest = circle.r
  let scale = largest > 0 ? RADIUS / largest : 1
  let growth = 1
  for (const region of regions.values()) {
    if (region.spot.margin <= 0) continue
    let width = 0
    let height = 0
    for (const line of region.lines) {
      width = Math.max(width, line.width)
      height += line.height
    }
    const need = Math.hypot(width, height) / 2 + 4
    growth = Math.max(growth, Math.min(need / (region.spot.margin * scale), MAX_GROWTH))
  }
  scale *= growth
  // In a room, the circles are drawn across it and no wider, down to the least they are read at.
  const span = Math.max(...circles.map((circle) => circle.x + circle.r)) - Math.min(...circles.map((circle) => circle.x - circle.r))
  if (options?.room !== undefined) scale = Math.min(scale, Math.max(LEAST, options.room - 2 * Frame.PAD) / span)

  // What is still too wide for its region is wrapped to it.
  for (const region of regions.values()) {
    const room = Math.max(region.spot.margin * scale * 1.8, 72)
    region.lines = region.lines.map((line) => (line.width > room ? lineOf(line.id, line.text, line.raw, line.size, line.weight, room) : line))
  }

  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const circle of circles) {
    minX = Math.min(minX, (circle.x - circle.r) * scale)
    minY = Math.min(minY, (circle.y - circle.r) * scale)
    maxX = Math.max(maxX, (circle.x + circle.r) * scale)
    maxY = Math.max(maxY, (circle.y + circle.r) * scale)
  }
  for (const region of regions.values()) {
    let wide = 0
    let tall = 0
    for (const line of region.lines) {
      wide = Math.max(wide, line.width)
      tall += line.height
    }
    minX = Math.min(minX, region.spot.x * scale - wide / 2)
    maxX = Math.max(maxX, region.spot.x * scale + wide / 2)
    minY = Math.min(minY, region.spot.y * scale - tall / 2)
    maxY = Math.max(maxY, region.spot.y * scale + tall / 2)
  }
  if (circles.length === 0) minX = minY = maxX = maxY = 0

  const heading = Frame.title(model.title, { size, measure })
  const headingHeight = heading?.height ?? 0
  const inner = Math.max(maxX - minX, heading?.words.width ?? 0)
  const ox = Frame.PAD + (inner - (maxX - minX)) / 2 - minX
  const oy = Frame.PAD + headingHeight - minY
  const width = Math.ceil(Mark.r(inner) + 2 * Frame.PAD)
  const height = Math.ceil(maxY - minY + headingHeight + 2 * Frame.PAD)
  const placed: Array<Layout.Circle> = circles.map((c) => ({ id: c.id, x: c.x * scale + ox, y: c.y * scale + oy, r: c.r * scale }))

  const marks: Array<MarkType> = [...Frame.marks(heading, width)]
  const faint = Sanitize.style("fill-opacity:0.2").style
  placed.forEach((circle, at) => {
    const tone = Paint.series(at)
    const region = regions.get(circle.id)
    const style = { ...faint, ...shapeStyle(region?.style ?? {}) }
    marks.push({
      id: `set:${circle.id}`,
      role: "circle",
      of: region?.of ?? ["sets", at],
      shape: { type: "ellipse", cx: circle.x, cy: circle.y, rx: circle.r, ry: circle.r },
      fill: tone,
      stroke: tone,
      strokeWidth: 1,
      style,
      title: `${Label.decode(circle.id)}: ${Prose.num(sizeOfSetById(model, circle.id))}`
    })
  })
  // An overlap is only drawn when a style gives it a look of its own; otherwise the circles show it.
  for (const region of regions.values()) {
    if (region.sets.length < 2) continue
    const style = shapeStyle(region.style)
    if (Object.keys(style).length === 0) continue
    const shape = Layout.regionShape(region.inside.map((at) => placed[at]).filter((c): c is Layout.Circle => c !== undefined))
    if (shape === undefined) continue
    marks.push({ id: `overlap:${region.sets.join("+")}`, role: "overlap", of: region.of, shape, fill: "none", stroke: "none", style })
  }
  for (const region of regions.values()) {
    let total = 0
    for (const line of region.lines) total += line.height
    if (total === 0) continue
    const x = region.spot.x * scale + ox
    let top = region.spot.y * scale + oy - total / 2
    for (const line of region.lines) {
      const own = line.id === undefined ? region.style : styleOf(line.id)
      const style = inkOf(own)
      const made = TextKit.mark(
        line.text === undefined ? `label:${region.sets.join("+")}` : `text:${line.text.mark}`,
        line.text === undefined ? "label" : "text",
        line.text === undefined ? region.of : ["texts", line.text.at],
        TextKit.words(line.raw, { size: line.size, weight: line.weight, width: line.wrap, measure }),
        { x, middle: top + line.height / 2, round: false }
      )
      marks.push(Object.keys(style).length === 0 ? made : { ...made, style })
      top += line.height
    }
  }
  return { title: title(model), width: Math.ceil(width), height: Math.ceil(height), marks, description: describe(model) }
}

const sizeOfSetById = (model: Model, id: string): number => {
  const set = model.sets.find((candidate) => candidate.id === id)
  return set === undefined ? SET_SIZE : sizeOfSet(set)
}

const name = (set: VennSet): string => (set.label === undefined || Label.blank(set.label) ? Label.decode(set.id) : `${Label.decode(set.label)} (${Label.decode(set.id)})`)

const describe = (model: Model): string => {
  const overlaps = model.overlaps ?? []
  const texts = model.texts ?? []
  const lines = [Prose.heading(title(model)), ""]
  lines.push(`A Venn diagram of ${Kit.plural(model.sets.length, "set")}${overlaps.length > 0 ? ` and ${Kit.plural(overlaps.length, "overlap")}` : ""}, circles drawn with areas in proportion to their sizes.`, "")
  if (model.sets.length > 0) {
    lines.push(Kit.table(["Set", "Size"], model.sets.map((set) => [name(set), Prose.num(sizeOfSet(set))])), "")
  }
  if (overlaps.length > 0) {
    lines.push(Kit.table(["Overlap of", "Name", "Size"], overlaps.map((overlap) => [overlap.sets.map(Label.decode).join(", "), Label.decode(overlap.label ?? ""), Prose.num(sizeOfOverlap(overlap))])), "")
  }
  if (texts.length > 0) {
    lines.push(Kit.table(["Text", "Written in"], texts.map((text) => [Label.decode(text.label ?? text.id), text.in.map(Label.decode).join(", ")])), "")
  }
  return lines.join("\n").trimEnd()
}

/**
 * The Venn diagram as a type: its name, and the functions over its model that title, check, draw and describe it.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const type: Type.Type<Model> = Type.make({ name: "venn", title, check, draw, describe })
