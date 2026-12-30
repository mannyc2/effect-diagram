/**
 * A graph's nodes, from their words to their marks: `measureNodes` sizes each round its words and says where they lie,
 * `edgeOf` is the outline its lines end at, and `paintNodes` draws them. A node's words and picture are placed from its
 * `spot`, a share of its box, so they stay in place when a rule or an arrangement grows it.
 */
import * as Problem from "@effect-diagram/doc/Problem"
import type * as Geometry from "@effect-diagram/scene/Geometry"
import * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as String from "effect/String"
import { painter, type Words } from "../../kit/Sheet.ts"
import type { Box } from "./dodge.ts"
import * as D from "./draw.ts"
import { own, parse, polyline, sizeOf, v } from "./graphGeometry.ts"
import type { ImageSpec, NodeSpec, Spec } from "./graphSpec.ts"

/** Small marks with their label underneath. */
const DOTS: ReadonlyArray<string> = ["sm-circ", "f-circ", "fr-circ", "cross-circ", "hourglass", "bolt"]

/** The box of one, over its label. */
const DOT = [20, 20] as const

/** Shapes that are their box: their lines end at it, and a picture that fills one takes its corners. */
const BOXES: ReadonlyArray<string> = ["box", "round", "stadium", "text"]

/** Shapes drawn as a circle, or as two. */
const RINGS: ReadonlyArray<string> = ["rail", "sm-circ", "f-circ", "fr-circ", "circle", "dbl-circ"]

/** What a shape is filled with when no look rule says, if not the look's surface. */
const FILLS: Readonly<Record<string, string>> = { "sm-circ": "strong", "f-circ": "strong", rail: "edge" }

const CIRCLE = "M0.5 0C0.78 0 1 0.22 1 0.5C1 0.78 0.78 1 0.5 1C0.22 1 0 0.78 0 0.5C0 0.22 0.22 0 0.5 0Z"

/** What measuring the nodes takes from the drawing's measuring. */
interface Measuring {
  readonly look: Look.Look
  readonly rail: boolean
  readonly wrap: number
  readonly style: (key: string, role: Scene.Role) => Look.Style
  readonly unit: (shape: string) => ReadonlyArray<Geometry.SubPath>
  readonly words: (text: string, font: Text.Font, width: number, fill?: string) => Words
  /** As `words`, held to the spec's narrow width. */
  readonly wrapped: (text: string, font: Text.Font, width: number, fill?: string) => Words
  readonly say: (code: Problem.Code, at: string, message: string) => void
}

type Pair = readonly [number, number]

/** A node's room, padding included, and in it, from the middle, its picture's box and its words' middle and top. */
interface Content {
  readonly room: Pair
  readonly box?: Box
  readonly words: Pair
}

/** A picture and a label, `lw` by `lh`, in one node: the picture above it, before it, or behind it and as large. */
const beside = (
  image: ImageSpec,
  at: "top" | "left" | "fill",
  [lw, lh]: Pair,
  [px, py]: Pair,
  grid: number
): Content => {
  const side = at === "fill" ? 0 : 48
  const w = image.width ?? image.height ?? side
  const h = image.height ?? image.width ?? side
  if (at === "fill") {
    const room = [Math.max(lw + 2 * px, w), Math.max(lh + 2 * py, h)] as const
    return { room, box: [-room[0] / 2, -room[1] / 2, ...room], words: [0, -lh / 2] }
  }
  if (at === "top") {
    const tall = h + (lh > 0 ? grid + lh : 0)
    return {
      room: [Math.max(lw, w) + 2 * px, tall + 2 * py],
      box: [-w / 2, -tall / 2, w, h],
      words: [0, h + grid - tall / 2]
    }
  }
  const wide = w + (lw > 0 ? 2 * grid + lw : 0)
  return {
    room: [wide + 2 * px, Math.max(lh, h) + 2 * py],
    box: [-wide / 2, -h / 2, w, h],
    words: [w + 2 * grid + (lw - wide) / 2, -lh / 2]
  }
}

/** Compartments: their columns' widths, and the rows of each, placed from the first one's rule. */
const compartments = (sections: NonNullable<NodeSpec["sections"]>, set: (text: string) => Words, em: number) => {
  const columns: Array<number> = []
  let tall = 0
  const bands = Array.map(sections, (section) => {
    const top = tall
    tall += 4
    const rows = Array.map(section, (row) => {
      const y = tall
      const cells = Array.map(row, set)
      Array.forEach(cells, (t, i) => (columns[i] = Math.max(columns[i] ?? 0, t.width)))
      tall += Math.max(0, ...Array.map(cells, (t) => t.height))
      return { y, cells }
    })
    tall += 4
    return { top, rows }
  })
  return { bands, columns, tall, inner: Array.reduce(columns, -em, (a, b) => a + b + em) }
}

/** The box of a shape drawn round content, and where in it that is centred: more of a box the less the shape is one. */
const round = (shape: string, [w, h]: Pair, unit: Measuring["unit"]): readonly [size: Pair, spot: Pair] => {
  if (RINGS.includes(shape)) {
    const d = Math.hypot(w, h) + (shape === "dbl-circ" ? 8 : 0)
    return [[d, d], [0.5, 0.5]]
  }
  if (Look.NATIVE_SHAPES.includes(shape)) return [[w + (shape === "stadium" ? h / 2 : 0), h], [0.5, 0.5]]
  const { bx, by, cx, cy } = sizeOf(unit(shape))
  return [[w / 2 / bx, h / 2 / by], [cx, cy]]
}

/** Each node measured and sized; a shape the look does not have, and what a node cannot show, are said. */
export const measureNodes = (spec: Spec, { look, rail, say, style, unit, words, wrap, wrapped }: Measuring) => {
  const m = look.metrics
  const em = m.font.size
  const [py, inline] = m.space.nodePadding
  const px = spec.narrow === undefined ? inline : Math.min(6, inline)
  /** The shape a node is drawn as: a look rule's over the type's, a box when the look does not draw it. */
  const shapeOf = (n: NodeSpec, s: Look.Style) => {
    const asked = s.shape ?? n.shape
    const drawn = own(look.shapes, asked)
    const known = Look.NATIVE_SHAPES.includes(asked) || parse(drawn?.path ?? "").length > 0
    if (!known) {
      const why = drawn ? "draws nothing" : "is not in the look"
      say("unknown-shape", n.key, `the shape ${asked} ${why}; ${n.id} is drawn as a box`)
    } else if (n.sections !== undefined && s.shape !== undefined && s.shape !== "box") {
      say("unhonored", n.key, `${spec.type} draws ${n.id} with compartments, so a look rule's shape is left out`)
    }
    return rail ? "rail" : n.sections !== undefined || !known ? "box" : asked
  }
  /** Where a node's picture sits: one that is not a plain shape takes it as a badge, said. */
  const pictured = (n: NodeSpec, { position = "top" }: ImageSpec, shape: string) => {
    const not = rail
      ? "in the rail form"
      : n.sections !== undefined
      ? "with compartments"
      : n.figure !== undefined
      ? "as a figure"
      : DOTS.includes(shape)
      ? "as a dot"
      : undefined
    if (not === undefined || position === "badge") return position
    const where = position === "top" ? "above its label" : position === "left" ? "before its label" : "behind its label"
    say(
      "unhonored",
      n.key,
      `${spec.type} draws ${n.id} ${not}, so its picture is a badge on its corner, not ${where}`
    )
    return "badge"
  }
  return Array.map(spec.nodes, (given) => {
    const s = style(given.key, "node")
    const shape = shapeOf(given, s)
    const n = s.shape === undefined || s.shape === given.shape ? given : { ...given, figure: undefined }
    // `ink` on a fill the author chose: the paint picks the look's text that reads on it, in each scheme. The rail form
    // draws no fill behind the label.
    const ink = rail && s.fill !== undefined ? "text" : s.color ?? (s.fill === undefined ? "text" : "ink")
    const cell = (t: string) => words(t, D.fontOf(m, "body", s), Math.max(wrap, 20 * em), ink)
    const { bands, columns, inner, tall } = compartments(n.sections ?? [], cell, em)
    const font = D.fontOf(m, n.sections === undefined ? "body" : "label", s)
    const text = wrapped(n.label, font, Math.max(wrap, inner), ink)
    const { height, width } = text
    const at = n.image && pictured(n, n.image, shape)
    const label: Pair = n.label === "" ? [0, 0] : [width, height]
    const content: Content = n.image === undefined || at === undefined || at === "badge"
      ? { room: [width + 2 * px, height + 2 * py], words: [0, -height / 2] }
      : beside(n.image, at, label, [px, py], m.space.grid)
    const [wide, head] = content.room
    /** Its size, where in it its words and its picture are placed from, and the words' middle and top from there. */
    const laid = (): readonly [size: Pair, spot: Pair, words: Pair] => {
      if (rail) return [[width + 28, Math.max(20, height + 4)], [0, 0.5], [24 + width / 2, -height / 2]]
      if (n.sections !== undefined) {
        return [[Math.max(wide, inner + 2 * px), head + tall], [0.5, head / 2 / (head + tall)], content.words]
      }
      const over = n.figure ?? (DOTS.includes(shape) ? DOT : undefined)
      if (over === undefined) return [...round(shape, content.room, unit), content.words]
      const under = n.figure !== undefined && n.label === "" ? 0 : 4 + height
      return [[Math.max(over[0], width), over[1] + under], [0.5, 0], [0, over[1] + 4]]
    }
    const [size, spot, place] = laid()
    return {
      ...n,
      /** Its style, under the look's rules. */
      s,
      /** The shape it is drawn as. */
      shape,
      /** Its label's words, and their middle and top from its spot. */
      text,
      place,
      /** Its width and height in px, which a Size rule or an arrangement may change. */
      w: Math.ceil(size[0]),
      h: Math.ceil(size[1]),
      /** Where in it its words and its picture are placed from, as shares of its width and height. */
      spot,
      /** Its compartments, `head` px down and `pad` in: each one's rule and rows, and their columns' widths. */
      head,
      pad: px,
      bands,
      columns,
      /** Where its picture sits, and its box from its spot unless it is a badge. */
      picture: n.image && { at, box: content.box, image: n.image }
    }
  })
}

/**
 * A graph's board: lines and boxes in `marks`, labels and their backings `over` them, the boxes
 * labels keep clear of, the groups of a node drawn as one (a node with a picture), and what painting this draw found
 * (a group holding nothing, a line with no route, an end the look lacks): its own, never the preparation's, which a
 * form's `needs` and its draw share and a draw may be run on again.
 */
export type Canvas = ReturnType<typeof canvas>

/** An empty canvas, for one draw. */
export const canvas = (m: Look.Metrics) => {
  const marks: Array<Scene.Mark> = []
  const over: Array<Scene.Mark> = []
  const problems: Array<Problem.Problem> = []
  return {
    marks,
    over,
    problems,
    blocked: Array.empty<Box>(),
    groups: Array.empty<Scene.Group>(),
    pen: painter(m, marks),
    words: painter(m, over),
    say: (code: Problem.Code, at: string, message: string) => void problems.push(Problem.make(code, `/${at}`, message))
  }
}

/** What painting the nodes takes from the preparation. */
interface Measured {
  readonly look: Look.Look
  readonly unit: Measuring["unit"]
  readonly nodes: ReturnType<typeof measureNodes>
}
type Node = Measured["nodes"][number]
type Pen = ReturnType<typeof painter>

/** The outline a node's lines end at, in its unit box: none for a box, or for a small mark or a figure over words. */
export const edgeOf = (n: Node, unit: Measuring["unit"]): ReadonlyArray<number> | undefined =>
  n.shape === "rail" || BOXES.includes(n.shape) || DOTS.includes(n.shape) || (n.figure && n.label !== "")
    ? undefined
    : polyline(RINGS.includes(n.shape) ? parse(CIRCLE) : unit(n.shape))

/** A node's corners, as it is a box. */
const cornerOf = ({ h, shape }: Node, { radius }: Look.Metrics) =>
  shape === "stadium" ? h / 2 : shape === "round" ? radius.group : shape === "text" ? 0 : radius.bar

/** A node's fill and border: its look rule's, else the look's surface and border, a diamond's stronger. */
const paintOf = ({ s, shape }: Node, m: Look.Metrics) => {
  const strong = shape === "diamond"
  return {
    fill: s.fill ?? FILLS[shape] ?? "surface",
    stroke: s.stroke ?? (strong ? "strong" : "border"),
    strokeWidth: D.strokeWidth(m, s.strokeWidth, strong ? m.stroke.edge : m.stroke.border)
  }
}

const PART = { role: "decoration" } as const

/** A node's shape in its box: circles, a box, or the look's outline, whose later subpaths are stroked details. */
const paintShape = (p: Measured, n: Node, [left, top, w, h]: Box, pen: Pen) => {
  const { key, link, shape } = n
  const of = { part: key, ...(link === undefined ? {} : { link }) }
  const paint = paintOf(n, p.look.metrics)
  const detail = { ...paint, fill: "none" }
  const x = left + w / 2
  const dot = DOTS.includes(shape)
  if (n.figure === undefined && RINGS.includes(shape)) {
    const [cx, cy, r] = shape === "rail"
      ? [left + 10, top + 10, 5]
      : dot
      ? [x, top + 10, 9]
      : [x, top + h / 2, Math.min(w, h) / 2]
    pen.circle(of, "", [cx, cy, r], shape === "rail" ? { ...paint, stroke: "canvas" } : paint)
    if (shape === "fr-circ") {
      pen.circle(of, "inner", [cx, cy, 5], { ...paint, fill: n.s.stroke ?? "strong", stroke: "none" }, PART)
    }
    if (shape === "dbl-circ") pen.circle(of, "inner", [cx, cy, r - 4], detail, PART)
  } else if (n.figure === undefined && Look.NATIVE_SHAPES.includes(shape)) {
    const bare = { fill: "canvas", stroke: "none" }
    pen.rect(of, "", [left, top, w, h], shape === "text" ? bare : paint, { radius: cornerOf(n, p.look.metrics) })
  } else {
    const [sw, sh] = n.figure ?? (dot ? [18, 18] : [w, h])
    const y = n.figure === undefined && dot ? top + 1 : top
    const open = String.startsWith(own(p.look.shapes, shape)?.path ?? "", "!")
    Array.forEach(p.unit(shape), (sub, j) => {
      const points = Array.map(sub.points, (q, k) => (k % 2 === 0 ? x - sw / 2 + q * sw : y + q * sh))
      const closed = j === 0 && !open && sub.closed
      pen.path(of, j === 0 ? "" : `${j}`, points, closed ? paint : detail, {
        role: j === 0 ? "node" : PART.role,
        closed
      })
    })
  }
}

/**
 * A node's picture: where its measuring put it from the `spot`; as a badge, centred on the box's top right corner; and
 * filling a node that is its box, the whole of it inside the border, with its corners.
 */
const pictureOf = (n: Node, m: Look.Metrics, [left, top, w, h]: Box, [x, y]: Pair): Scene.Image | undefined => {
  if (n.picture === undefined) return undefined
  const { key, link, picture: { at, box, image: { alt, fit, height, href, radius, width } }, shape } = n
  const part = { _tag: "Image", id: `${key}#image`, ...PART, part: key, href, fit, alt } as const
  const base = link === undefined ? part : { ...part, link }
  if (at === "fill" && BOXES.includes(shape)) {
    const inset = shape === "text" ? 0 : paintOf(n, m).strokeWidth / 2
    const corner = radius ?? Math.max(0, cornerOf(n, m) - inset)
    return { ...base, x: left + inset, y: top + inset, width: w - 2 * inset, height: h - 2 * inset, radius: corner }
  }
  if (box !== undefined) return { ...base, x: x + box[0], y: y + box[1], width: box[2], height: box[3], radius }
  const wide = width ?? height ?? 20
  const tall = height ?? width ?? 20
  return { ...base, x: left + w - wide / 2, y: top - tall / 2, width: wide, height: tall, radius }
}

/** Nodes: outline, picture, label and compartments. */
export const paintNodes = (
  p: Measured,
  at: { readonly x: ArrayLike<number>; readonly y: ArrayLike<number> },
  c: Canvas
) => {
  const m = p.look.metrics
  Array.forEach(p.nodes, (n, i) => {
    const { key, picture, text } = n
    const left = v(at.x, i) - n.w / 2
    const top = v(at.y, i) - n.h / 2
    const box: Box = [left, top, n.w, n.h]
    c.blocked.push(box)
    if (n.s.hidden === true) return
    // A node with a picture is one group: its marks in one run, its labels among them rather than over the drawing.
    const card: Array<Scene.Mark> = []
    const pen = picture === undefined ? c.pen : painter(m, card)
    const words = picture === undefined ? c.words : pen
    paintShape(p, n, box, pen)
    const spot: Pair = [left + n.spot[0] * n.w, top + n.spot[1] * n.h]
    const middle = spot[0] + n.place[0]
    const first = spot[1] + n.place[1]
    const image = pictureOf(n, m, box, spot)
    if (image !== undefined) card.push(image)
    if (image !== undefined && picture?.at === "badge") c.blocked.push([image.x, image.y, image.width, image.height])
    if (n.label !== "") {
      if (picture?.at === "fill") {
        const back: Box = [middle - text.width / 2 - 4, first - 2, text.width + 8, text.height + 4]
        words.rect(key, "back", back, { fill: paintOf(n, m).fill }, { role: "label", radius: 3 })
      }
      words.text(key, "label", text, [middle, first], { anchor: "middle" })
    }
    // Compartments: a rule above each, its rows' cells in columns from the node's padding.
    const y = top + n.head
    Array.forEach(n.bands, (band, k) => {
      const rule = D.poly([left, y + band.top, left + n.w, y + band.top])
      pen.path(key, `rule${k}`, rule, { ...paintOf(n, m), fill: "none" }, PART)
      Array.forEach(band.rows, (row, j) => {
        let x = left + n.pad
        Array.forEach(row.cells, (t, q) => {
          words.text(key, `${k}.${j}.${q}`, t, [x, y + row.y])
          x += (n.columns[q] ?? 0) + m.font.size
        })
      })
    })
    if (picture !== undefined) {
      c.groups.push({ id: key })
      c.marks.push(...Array.map(card, (mark) => ({ ...mark, group: key })))
    }
  })
}
