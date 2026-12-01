/**
 * An SVG file read as a picture, with the names its layers and shapes were given as the marks' ids.
 *
 * A file `Svg.render` wrote reads back as the marks it drew, a mark for each group with a `data-mark`: its id,
 * role, kind, press, shape, paint, words, turn, scale, opacity, style, title, link and image. What the file doesn't
 * say comes back empty: a mark's `of`, `name` and `card`, a link's title, its gradient, mask, blur, glow and grain,
 * the icons in its words, and a mix of tones. A text mark's box comes back as its words' own box, and from a file
 * drawn in light or dark a tone comes back as the colour it was.
 *
 * Any other file, as Figma, Inkscape or a hand writes one, reads as a mark for each shape and each text: its id the
 * name a tool gave it (Inkscape's label, Illustrator's data-name, or its id, which Figma makes of the layer's name),
 * or its nearest named group's with its tag and a count; its `of` the names of the groups around it; its role its
 * tag. Transforms are folded into the points, so a shape turned or skewed reads as a path. Paint comes from
 * attributes, a style sheet's rules for one class, as Illustrator writes them, and `style`. defs and all they hold,
 * use, foreignObject, any other rule and a tool's own elements are passed over; a fill from a gradient or a pattern
 * reads as none, and a colour by a name other than black or white goes in the mark's style. README.md lists what
 * is read.
 *
 * @since 0.1.0
 */
import { Result } from "effect"
import * as Mark from "../model/Mark.ts"
import type { Link, Picture, Run, Segment, Shape, Tone, Words } from "../model/Mark.ts"
import * as Problem from "../model/Problem.ts"
import * as Reader from "../internal/model/Reader.ts"
import * as Label from "../text/Label.ts"
import * as Colour from "../internal/picture/Colour.ts"
import * as Paint from "./Paint.ts"
import * as Pictures from "./Picture.ts"
import * as Sanitize from "../internal/picture/Sanitize.ts"
import * as Shapes from "../internal/picture/Shapes.ts"
import * as Svg from "./Svg.ts"
import * as Xml from "../internal/picture/Xml.ts"

/** An affine transform, as SVG's `matrix(a b c d e f)` writes one. */
type Matrix = readonly [a: number, b: number, c: number, d: number, e: number, f: number]

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]

const apply = (m: Matrix, x: number, y: number): readonly [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]

/** The transform that applies `n` and then `m`. */
const times = (m: Matrix, n: Matrix): Matrix => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], ...apply(m, n[4], n[5])]

/** How much a transform scales a length: the square root of how much it scales an area. */
const scaleOf = (m: Matrix): number => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]))

const NUMBERS = /[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi

const numbers = (text: string | undefined): Array<number> => (text?.match(NUMBERS) ?? []).map(Number)

/** A length as a number, its unit dropped, or the fallback where there's none. */
const length = (text: string | undefined, fallback = 0): number => {
  const value = Number.parseFloat(text ?? "")
  return Number.isFinite(value) ? value : fallback
}

/** One function of a transform attribute as a matrix. */
const step = (name: string, n: ReadonlyArray<number>): Matrix => {
  const [p = 0, q, r] = n
  const radians = (p * Math.PI) / 180
  const [cos, sin] = [Math.cos(radians), Math.sin(radians)]
  switch (name) {
    case "matrix":
      return [n[0] ?? 1, n[1] ?? 0, n[2] ?? 0, n[3] ?? 1, n[4] ?? 0, n[5] ?? 0]
    case "translate":
      return [1, 0, 0, 1, p, q ?? 0]
    case "scale":
      return [p, 0, 0, q ?? p, 0, 0]
    case "rotate":
      return [cos, sin, -sin, cos, (q ?? 0) * (1 - cos) + (r ?? 0) * sin, (r ?? 0) * (1 - cos) - (q ?? 0) * sin]
    case "skewX":
      return [1, 0, Math.tan(radians), 1, 0, 0]
    default:
      return [1, Math.tan(radians), 0, 1, 0, 0]
  }
}

/** A transform attribute as one matrix, its functions applied from the left. */
const transformOf = (text: string | undefined): Matrix => {
  let matrix = IDENTITY
  for (const [, name = "", args] of (text ?? "").matchAll(/(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g)) matrix = times(matrix, step(name, numbers(args)))
  return matrix
}

/** A path's points through a transform. A cubic curve through an affine transform is the cubic of its points moved. */
const moved = (segments: ReadonlyArray<Segment>, m: Matrix): Array<Segment> =>
  segments.map((segment): Segment => {
    if (segment[0] === "Z") return segment
    if (segment[0] === "C") return ["C", ...apply(m, segment[1], segment[2]), ...apply(m, segment[3], segment[4]), ...apply(m, segment[5], segment[6])]
    const [x, y] = apply(m, segment[1], segment[2])
    return segment[0] === "M" ? ["M", x, y] : ["L", x, y]
  })

const COMMAND = /\s*([MmZzLlHhVvCcSsQqTtAa])/y
const NUMBER = /\s*,?\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/y
const FLAG = /\s*,?\s*([01])/y
const END = /\s*$/y
const ARITY: Readonly<Record<string, number>> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 }

/** An arc of an ellipse turned some degrees, as SVG's A draws one: Shapes' arc in the ellipse's own frame, turned back. */
const arc = (x1: number, y1: number, rx: number, ry: number, angle: number, large: boolean, sweep: boolean, x2: number, y2: number): ReadonlyArray<Segment> => {
  if (angle % 360 === 0) return Shapes.arcTo(x1, y1, rx, ry, large, sweep, x2, y2)
  const back = step("rotate", [-angle])
  return moved(Shapes.arcTo(...apply(back, x1, y1), rx, ry, large, sweep, ...apply(back, x2, y2)), step("rotate", [angle]))
}

/**
 * Path data as moves, lines, cubic curves and closes, each point absolute: a quadratic curve as the cubic that draws
 * it, an arc as cubic curves. As much of it as reads, as a browser draws a path up to its first mistake.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const segmentsOf = (d: string): Array<Segment> => {
  const out: Array<Segment> = []
  let at = 0
  const take = (pattern: RegExp): string | undefined => {
    pattern.lastIndex = at
    const match = pattern.exec(d)
    if (match === null) return undefined
    at = pattern.lastIndex
    return match[1]
  }
  let [x, y, startX, startY, controlX, controlY] = [0, 0, 0, 0, 0, 0]
  let command = ""
  let last = ""
  for (;;) {
    END.lastIndex = at
    if (END.test(d)) return out
    const named = take(COMMAND)
    // A command's numbers can repeat it, and numbers after a move are lines.
    if (named !== undefined) command = named
    else if (command === "M" || command === "m") command = command === "M" ? "L" : "l"
    else if (command === "" || command === "Z" || command === "z") return out
    const upper = command.toUpperCase()
    const values: Array<number> = []
    for (let index = 0; index < (ARITY[upper] ?? 0); index++) {
      const value = take(upper === "A" && (index === 3 || index === 4) ? FLAG : NUMBER)
      if (value === undefined) return out
      values.push(Number(value))
    }
    const v = (index: number): number => values[index] ?? 0
    const [ox, oy] = command === upper ? [0, 0] : [x, y]
    // An S or a T after a curve of its kind mirrors that curve's last control point about where it ended.
    const smooth = (upper === "S" && (last === "C" || last === "S")) || (upper === "T" && (last === "Q" || last === "T"))
    const [mx, my] = smooth ? [2 * x - controlX, 2 * y - controlY] : [x, y]
    if (upper === "M") {
      x = startX = v(0) + ox
      y = startY = v(1) + oy
      out.push(["M", x, y])
    } else if (upper === "L" || upper === "H" || upper === "V") {
      x = upper === "V" ? x : v(0) + ox
      y = upper === "H" ? y : upper === "V" ? v(0) + oy : v(1) + oy
      out.push(["L", x, y])
    } else if (upper === "C" || upper === "S") {
      const given = upper === "C" ? 2 : 0
      const [x1, y1] = upper === "C" ? [v(0) + ox, v(1) + oy] : [mx, my]
      controlX = v(given) + ox
      controlY = v(given + 1) + oy
      x = v(given + 2) + ox
      y = v(given + 3) + oy
      out.push(["C", x1, y1, controlX, controlY, x, y])
    } else if (upper === "Q" || upper === "T") {
      const given = upper === "Q" ? 2 : 0
      const [x0, y0] = [x, y]
      controlX = upper === "Q" ? v(0) + ox : mx
      controlY = upper === "Q" ? v(1) + oy : my
      x = v(given) + ox
      y = v(given + 1) + oy
      out.push(["C", x0 + ((controlX - x0) * 2) / 3, y0 + ((controlY - y0) * 2) / 3, x + ((controlX - x) * 2) / 3, y + ((controlY - y) * 2) / 3, x, y])
    } else if (upper === "A") {
      const [x0, y0] = [x, y]
      x = v(5) + ox
      y = v(6) + oy
      out.push(...arc(x0, y0, v(0), v(1), v(2), v(3) === 1, v(4) === 1, x, y))
    } else {
      out.push(["Z"])
      x = startX
      y = startY
    }
    last = upper
  }
}

/** A shape element's outline in the picture's own pixels: a box or an ellipse while the transform keeps it upright, else a path. */
const shapeOf = (element: Xml.Element, m: Matrix): Shape => {
  const n = (key: string): number => length(element.attrs[key])
  const upright = m[1] === 0 && m[2] === 0
  switch (element.name) {
    case "rect":
    case "image": {
      const box = { x: n("x"), y: n("y"), width: n("width"), height: n("height") }
      const radius = n(element.attrs["rx"] === undefined ? "ry" : "rx")
      if (!upright) return { type: "path", segments: moved(Mark.Path.rounded(box, radius).segments, m) }
      const [x, y] = apply(m, box.x, box.y)
      const [width, height] = [box.width * m[0], box.height * m[3]]
      const corner = radius * Math.sqrt(Math.abs(m[0] * m[3]))
      return { type: "box", x: Math.min(x, x + width), y: Math.min(y, y + height), width: Math.abs(width), height: Math.abs(height), ...(corner > 0 ? { radius: corner } : {}) }
    }
    case "circle":
    case "ellipse": {
      const [rx, ry] = element.name === "circle" ? [n("r"), n("r")] : [n("rx"), n("ry")]
      if (!upright) return { type: "path", segments: moved([...Mark.Path.arc(n("cx"), n("cy"), rx, 0, 360, true, ry), ["Z"]], m) }
      const [cx, cy] = apply(m, n("cx"), n("cy"))
      return { type: "ellipse", cx, cy, rx: rx * Math.abs(m[0]), ry: ry * Math.abs(m[3]) }
    }
    case "line":
      return { type: "path", segments: moved([["M", n("x1"), n("y1")], ["L", n("x2"), n("y2")]], m) }
    case "polyline":
    case "polygon": {
      const values = numbers(element.attrs["points"])
      const points = Array.from({ length: Math.floor(values.length / 2) }, (_, index) => ({ x: values[index * 2] ?? 0, y: values[index * 2 + 1] ?? 0 }))
      return { type: "path", segments: moved((element.name === "polygon" ? Mark.Path.polygon(points) : Mark.Path.line(points)).segments, m) }
    }
    default:
      return { type: "path", segments: moved(segmentsOf(element.attrs["d"] ?? ""), m) }
  }
}

const NAMED: Readonly<Record<string, string>> = { black: "#000000", white: "#ffffff" }

/**
 * The tone a CSS colour is: a page's tone by its variable, as Paint writes one; a colour as it's written, or as an
 * rgba() where an opacity fades it; "none" for none and for a gradient or a pattern. Undefined for a colour Paint
 * has no tone for, such as one by a name.
 */
const toneOf = (value: string | undefined, shows: number): Tone | undefined => {
  if (value === undefined || value === "none" || value === "transparent" || value.startsWith("url(")) return "none"
  const named = /^var\(--ed-([\w-]+)[,)]/.exec(value)?.[1]
  if (named !== undefined) return named
  if (value.toLowerCase() === "currentcolor") return "currentColor"
  if (shows >= 1 && (value[0] === "#" || value.startsWith("rgba("))) return value
  const colour = Colour.parse(NAMED[value.toLowerCase()] ?? value)
  return colour === undefined ? undefined : Colour.css([colour[0], colour[1], colour[2], colour[3] * Math.max(0, shows)])
}

type Props = Readonly<Record<string, string>>

/** The part of a mark its paint gives. */
type Painted = Pick<Mark.Mark, "fill" | "stroke" | "strokeWidth" | "dash" | "style">

/** A shape's paint from its properties, its stroke's width scaled as the transform scales it. */
const paintOf = (props: Props, scale: number): Painted => {
  const style: Record<string, string> = props["fill-rule"] === "evenodd" ? { "fill-rule": "evenodd" } : {}
  const toned = (key: "fill" | "stroke"): Tone | undefined => {
    const shows = length(props[`${key}-opacity`], 1)
    const tone = toneOf(props[key], shows)
    if (tone !== undefined) return tone === "none" ? undefined : tone
    style[key] = props[key] ?? ""
    if (shows < 1) style[`${key}-opacity`] = String(shows)
    return "currentColor"
  }
  const fill = toned("fill")
  const stroke = toned("stroke")
  const width = length(props["stroke-width"], 1) * scale
  const [on = 0, off = 0] = numbers(props["stroke-dasharray"])
  // A file's own dashes go in the style, over the dashed or dotted Paint draws.
  if (on > 0 && stroke !== undefined) style["stroke-dasharray"] = props["stroke-dasharray"] ?? ""
  return {
    ...(fill === undefined ? {} : { fill }),
    ...(stroke === undefined ? {} : { stroke }),
    ...(stroke === undefined || Math.abs(width - 1) < 1e-9 ? {} : { strokeWidth: width }),
    ...(stroke === undefined || on <= 0 ? {} : { dash: on * 2 <= off ? "dotted" : "dashed" }),
    ...(Object.keys(style).length === 0 ? {} : { style })
  }
}

type Line = { runs: Array<Run>; x: number | undefined; y: number | undefined; placed: boolean }

const PROPERTIES = ["fill", "fill-opacity", "fill-rule", "stroke", "stroke-opacity", "stroke-width", "stroke-dasharray", "opacity", "display", "visibility"]
  .concat(["font-size", "font-weight", "font-style", "font-family", "text-anchor", "text-decoration"])

/** The properties an element sets itself, by its attributes and its style, the style winning as CSS has it. */
const declared = (element: Xml.Element): Props => {
  const own = PROPERTIES.flatMap((key) => (element.attrs[key] === undefined ? [] : [[key, element.attrs[key]?.trim() ?? ""]]))
  return { ...Object.fromEntries(own), ...Paint.styles(element.attrs["style"]) }
}

const weightOf = (value: string | undefined): number | undefined => {
  if (value === "bold" || value === "bolder") return 700
  const weight = length(value)
  return weight > 0 ? weight : undefined
}

/** A text's lines, a line to each tspan that sets its own y, each with its runs and their styles. */
const linesOf = (text: Xml.Element, keep: boolean): ReadonlyArray<Line> => {
  let line: Line = { runs: [], x: numbers(text.attrs["x"])[0], y: numbers(text.attrs["y"])[0], placed: false }
  const lines = [line]
  const visit = (node: Xml.Element | string, style: Omit<Run, "text">): void => {
    if (typeof node === "string") {
      const words = keep ? node : node.replace(/\s+/g, " ")
      if (words !== "") line.runs.push({ text: words, ...style })
      return
    }
    if (node.name !== "tspan") return
    if (node.attrs["y"] !== undefined) {
      if (line.placed || line.runs.length > 0) {
        line = { runs: [], x: line.x, y: undefined, placed: false }
        lines.push(line)
      }
      line.y = numbers(node.attrs["y"])[0]
      line.x = numbers(node.attrs["x"])[0] ?? line.x
      line.placed = true
    }
    const own = declared(node)
    const flags = {
      ...((weightOf(own["font-weight"]) ?? 400) >= 600 ? { bold: true } : {}),
      ...(own["font-style"] === "italic" ? { italic: true } : {}),
      ...((node.attrs["class"] ?? "").split(/\s+/).includes("ed-code") ? { code: true } : {}),
      ...(own["text-decoration"]?.includes("line-through") === true ? { strike: true } : {})
    }
    for (const child of node.children) visit(child, { ...style, ...flags })
  }
  for (const child of text.children) visit(child, {})
  return lines
}

const SHARE = { start: 0, middle: 0.5, end: 1 } as const

/** The font a text's properties give, its size scaled as the transform scales it. */
const fontOf = (props: Props, scale: number) => {
  const anchor = props["text-anchor"]
  return {
    size: length(props["font-size"], 16) * scale,
    align: anchor === "middle" || anchor === "end" ? anchor : "start",
    weight: weightOf(props["font-weight"]),
    mono: /mono/i.test(props["font-family"] ?? "") || (props["class"] ?? "").split(/\s+/).includes("ed-mono")
  } as const
}

/** Lines laid out again as Label lays out words, a break between each two. */
const layout = (lines: ReadonlyArray<Line>, font: ReturnType<typeof fontOf>, lineHeight: number | undefined): Words =>
  Label.layout(lines.flatMap((line, index) => (index === 0 ? line.runs : [{ text: "\n" }, ...line.runs])), { ...font, lineHeight })

/**
 * Where words' top may sit so that it and each line's baseline round to the numbers written: the middle of the
 * span every one of them allows, or undefined where they allow none.
 */
const topFor = (words: Words, top: number, ys: ReadonlyArray<number>): number | undefined => {
  let [low, high] = [top - 0.05, top + 0.05]
  words.lines.forEach((line, index) => {
    low = Math.max(low, (ys[index] ?? 0) - line.baseline - 0.05)
    high = Math.min(high, (ys[index] ?? 0) - line.baseline + 0.05)
  })
  return words.lines.length === ys.length && high - low > 1e-6 ? (low + high) / 2 : undefined
}

/**
 * Our own text read back: its words laid out at the line height that puts each line where the file has it,
 * tried first at Label's own and then near the one the lines' spacing gives, with their anchor and top.
 */
const ownWords = (text: Xml.Element): Readonly<{ words: Words; anchor: number; top: number }> => {
  const lines = linesOf(text, true)
  const font = fontOf(text.attrs, 1)
  const ys = lines.map((line) => line.y ?? 0)
  const top = length(text.attrs["y"])
  const [first = 0, last = 0] = [ys[0], ys[ys.length - 1]]
  // The lines' spacing, from the first to the last, or from the top to the only line's baseline.
  const spacing = ys.length > 1 ? (last - first) / (ys.length - 1) : 2 * (first - top) - 0.7 * font.size
  const anchor = length(text.attrs["x"])
  for (const lineHeight of [Math.round(font.size * 1.3 * 10) / 10, spacing, ...[0, -0.1, 0.1, -0.2, 0.2].map((by) => Mark.r(spacing + by))]) {
    const words = layout(lines, font, lineHeight)
    const at = topFor(words, top, ys)
    if (at !== undefined) return { words, anchor, top: at }
  }
  return { words: layout(lines, font, Mark.r(spacing)), anchor, top }
}

const textBox = (words: Words, anchor: number, top: number): Shape => ({ type: "text", x: anchor - SHARE[words.align] * words.width, y: top, width: words.width, height: words.height })

// ---------------------------------------------------------------------------------------------- our own marks

const isElement = (child: Xml.Element | string): child is Xml.Element => typeof child !== "string"

const textOf = (element: Xml.Element | undefined): string | undefined => element?.children.filter((child) => typeof child === "string").join("")

const linkOf = (a: Xml.Element): Link => ({ href: a.attrs["href"] ?? a.attrs["xlink:href"] ?? "", ...(a.attrs["target"] === undefined ? {} : { target: a.attrs["target"] }) })

/**
 * A shape moved, and a box or an ellipse grown, by less than a twentieth of a pixel each way, so the words in it
 * come to the anchor and the top given. The file rounds a shape's numbers and its words' apart, so the words of
 * the shape read back can sit a tenth from where the file has them; a shape read back still rounds to its numbers.
 */
const fitted = (shape: Shape, words: Words, anchor: number, top: number): Shape => {
  const at = Paint.wordsAt(words, Mark.shapeBox(shape))
  const share = SHARE[words.align]
  const part = (by: number): number => Math.max(-0.049, Math.min(0.049, by))
  const [dx, dy] = [part(anchor - at.x), part(top - at.top)]
  const [gx, gy] = [anchor - at.x - dx, top - at.top - dy]
  switch (shape.type) {
    case "box":
      return { ...shape, x: shape.x + dx, y: shape.y + dy, width: shape.width + (share === 0 ? 0 : part(gx / share)), height: shape.height + part(gy * 2) }
    case "ellipse":
      return { ...shape, cx: shape.cx + dx, cy: shape.cy + dy, rx: shape.rx + (share === 0.5 ? 0 : part(gx / (2 * share - 1))) }
    case "path":
      return Mark.move({ id: "", role: "", of: [], shape }, dx, dy).shape
    case "text":
      return shape
  }
}

/** A mark's group as `Paint.mark` writes one, read back. */
const ownMark = (group: Xml.Element, prefix: string, link: Link | undefined): Mark.Mark => {
  const [, role = "", ...rest] = (group.attrs["class"] ?? "").split(/\s+/)
  const held = group.children.filter(isElement)
  const outline = held.find((child) => child.name === "rect" || child.name === "ellipse" || child.name === "path")
  const text = held.find((child) => child.name === "text")
  const image = held.find((child) => child.name === "image")
  const title = textOf(held.find((child) => child.name === "title"))
  const kind = rest.find((name) => name.startsWith("ed-kind-"))?.slice(8)
  const march = rest.includes("ed-march-fast") ? "fast" : rest.includes("ed-march-slow") ? "slow" : undefined
  const read = text === undefined ? undefined : ownWords(text)
  const shape = outline !== undefined ? shapeOf(outline, IDENTITY) : read !== undefined ? textBox(read.words, read.anchor, read.top) : textBox(Label.layout(""), 0, 0)
  const { style: _, dash, ...paint } = outline === undefined ? {} : paintOf(outline.attrs, 1)
  const ink = text === undefined ? undefined : toneOf(text.attrs["fill"], 1)
  const style = Sanitize.styles(Paint.styles(group.attrs["style"]))
  const transform = group.attrs["transform"] ?? ""
  const [angle, tx, ty] = numbers(/rotate\(([^)]*)\)/.exec(transform)?.[1])
  const [sx, sy] = numbers(/translate\(([^)]*)\) scale/.exec(transform)?.[1])
  const [by] = numbers(/scale\(([^)]*)\)/.exec(transform)?.[1])
  const placed = read === undefined ? shape : fitted(shape, read.words, read.anchor, read.top)
  return {
    id: (group.attrs["data-mark"] ?? "").slice(prefix.length),
    role: role.slice(3),
    of: [],
    ...(kind === undefined ? {} : { kind }),
    shape: placed,
    ...paint,
    // A marching line's dashes are the march's, which Paint draws over its own.
    ...(march !== undefined ? { march } : dash === undefined ? {} : { dash }),
    ...(read === undefined ? {} : { words: read.words }),
    ...(ink === undefined || ink === "none" ? {} : outline === undefined ? { fill: ink } : ink === "fg" ? {} : { ink }),
    ...(angle === undefined ? {} : { turn: { angle, x: tx ?? 0, y: ty ?? 0 } }),
    ...(by === undefined ? {} : { scale: { by, x: sx ?? 0, y: sy ?? 0 } }),
    ...(group.attrs["opacity"] === undefined ? {} : { opacity: length(group.attrs["opacity"], 1) }),
    ...(Object.keys(style).length === 0 ? {} : { style }),
    ...(link === undefined ? {} : { link }),
    ...(title === undefined ? {} : { title }),
    ...(rest.includes("ed-pressable") ? { press: true } : {}),
    ...(image === undefined ? {} : { image: { href: image.attrs["href"] ?? "", ...(image.attrs["preserveAspectRatio"] === "none" ? { fit: "fill" } : {}) } })
  }
}

/** Our own file's marks: each mark's group in the drawing's group, alone or in its link. */
const ownMarks = (drawing: Xml.Element | undefined, prefix: string): ReadonlyArray<Mark.Mark> =>
  (drawing?.children ?? []).filter(isElement).flatMap((child) => {
    const group = child.name === "a" ? child.children.find(isElement) : child
    return group?.attrs["data-mark"] === undefined ? [] : [ownMark(group, prefix, child.name === "a" ? linkOf(child) : undefined)]
  })

// ---------------------------------------------------------------------------------------------- any other file

type Scope = Readonly<{ matrix: Matrix; props: Props; opacity: number; of: ReadonlyArray<string>; link: Link | undefined }>

const GROUPS = new Set(["g", "a", "svg", "switch"])
const SHAPES = new Set(["rect", "circle", "ellipse", "line", "polyline", "polygon", "path", "image"])

/** The name a tool gave an element: Inkscape's label, Illustrator's data-name, Serif's, or its id. */
const nameOf = (element: Xml.Element): string | undefined =>
  element.attrs["inkscape:label"] ?? element.attrs["data-name"] ?? element.attrs["serif:id"] ?? element.attrs["id"]

/** Ids for a file's marks: the name given, or the nearest named group's with the tag and a count, each once. */
const namer = () => {
  const taken = new Set<string>()
  const counts = new Map<string, number>()
  return (name: string | undefined, tag: string, of: ReadonlyArray<string>): string => {
    const base = name ?? [...of.slice(-1), tag].join(":")
    let [id, count] = [name ?? "", counts.get(base) ?? (name === undefined ? 0 : 1)]
    while (id === "" || taken.has(id)) {
      count += 1
      id = `${base}-${count}`
    }
    counts.set(base, count)
    taken.add(id)
    return id
  }
}

/** What an element passes to what it holds: its transform, its paint, its opacity and its link. */
const within = (element: Xml.Element, scope: Scope): Scope => {
  const { opacity, display: _, ...own } = declared(element)
  return {
    matrix: times(scope.matrix, transformOf(element.attrs["transform"])),
    props: { ...scope.props, ...own },
    opacity: scope.opacity * length(opacity, 1),
    of: scope.of,
    link: element.name === "a" ? linkOf(element) : scope.link
  }
}

/** A text drawn in a file: its lines laid out again, its first baseline where the file has it, and its turn. */
const textOfFile = (element: Xml.Element, scope: Scope): Omit<Mark.Mark, "id" | "role" | "of"> | undefined => {
  const keep = element.attrs["xml:space"] === "preserve" || /white-space:\s*pre/.test(element.attrs["style"] ?? "")
  const lines = linesOf(element, keep).filter((line) => line.runs.some((run) => run.text.trim() !== ""))
  const [first, second] = lines
  if (first === undefined) return undefined
  const m = scope.matrix
  const font = fontOf(scope.props, scaleOf(m))
  const words = layout(lines, font, second === undefined ? undefined : Mark.r(((second.y ?? 0) - (first.y ?? 0)) * scaleOf(m)))
  const [x, y] = apply(m, first.x ?? 0, first.y ?? 0)
  const angle = (Math.atan2(m[1], m[0]) * 180) / Math.PI
  const { stroke: _, strokeWidth: __, dash: ___, ...paint } = paintOf(scope.props, 1)
  return { ...paint, shape: textBox(words, x, y - (words.lines[0]?.baseline ?? 0)), words, ...(Math.abs(angle) < 0.01 ? {} : { turn: { angle, x, y } }) }
}

/** Each shape and text an element holds as a mark, in the order drawn. */
const marksOf = (element: Xml.Element, outer: Scope, ids: ReturnType<typeof namer>): ReadonlyArray<Mark.Mark> => {
  if (element.name.includes(":") || declared(element)["display"] === "none") return []
  const scope = within(element, outer)
  const name = nameOf(element)
  if (GROUPS.has(element.name)) {
    const of = name === undefined || element.name === "a" ? outer.of : [...outer.of, name]
    return element.children.filter(isElement).flatMap((child) => marksOf(child, { ...scope, of }, ids))
  }
  if (scope.props["visibility"] === "hidden" || scope.props["visibility"] === "collapse") return []
  const shape = SHAPES.has(element.name) ? shapeOf(element, scope.matrix) : undefined
  const drawn = element.name === "text"
    ? textOfFile(element, scope)
    : shape === undefined || (shape.type === "path" && shape.segments.length === 0)
    ? undefined
    : element.name === "image"
    ? { shape, image: { href: element.attrs["href"] ?? element.attrs["xlink:href"] ?? "", ...(element.attrs["preserveAspectRatio"] === "none" ? { fit: "fill" as const } : {}) } }
    : { shape, ...paintOf(scope.props, scaleOf(scope.matrix)) }
  if (drawn === undefined) return []
  const title = textOf(element.children.filter(isElement).find((child) => child.name === "title"))
  return [{
    id: ids(name, element.name, outer.of),
    role: element.name,
    of: outer.of,
    ...drawn,
    ...(scope.opacity < 1 ? { opacity: scope.opacity } : {}),
    ...(scope.link === undefined ? {} : { link: scope.link }),
    ...(title === undefined ? {} : { title })
  }]
}

/**
 * A file's style sheets as rules by class, in the order written, as Illustrator writes its paint:
 * `.cls-1 { fill: #f7931e; }`. Only a selector that is one class counts; a rule in `@media` is passed over.
 */
const classRules = (root: Xml.Element): ReadonlyArray<readonly [name: string, body: string]> => {
  const sheets: Array<string> = []
  const visit = (element: Xml.Element): void => {
    if (element.name === "style") sheets.push(textOf(element) ?? "")
    else element.children.filter(isElement).forEach(visit)
  }
  visit(root)
  return [...sheets.join("\n").replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^}]*)\}/g)].flatMap(([, selectors = "", body = ""]) =>
    selectors.split(",").map((selector) => selector.trim()).filter((selector) => /^\.[\w-]+$/.test(selector)).map((selector) => [selector.slice(1), body] as const))
}

/** An element and all it holds with their classes' rules written into their style ahead of their own, which wins as CSS has it. */
const withClasses = (element: Xml.Element, rules: ReturnType<typeof classRules>): Xml.Element => {
  const classes = (element.attrs["class"] ?? "").split(/\s+/)
  const bodies = rules.flatMap(([name, body]) => (classes.includes(name) ? [body] : []))
  const attrs = bodies.length === 0 ? element.attrs : { ...element.attrs, style: [...bodies, element.attrs["style"] ?? ""].join(";") }
  return { ...element, attrs, children: element.children.map((child) => (isElement(child) ? withClasses(child, rules) : child)) }
}

// ---------------------------------------------------------------------------------------------- the reader

/**
 * An SVG file as a picture, or why it isn't one, at the line where that shows.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const read = (text: string): Result.Result<Picture, Problem.InvalidDiagram> => {
  const parsed = Xml.parse(text)
  if (Result.isFailure(parsed)) {
    return Reader.fail(Problem.make({
      code: "svg-not-xml",
      what: parsed.failure.what,
      why: Reader.UNREAD,
      fix: "Write the file as XML, each tag closed",
      at: Problem.atOffset(text, parsed.failure.at)
    }))
  }
  const isOwn = (parsed.success.attrs["class"] ?? "").split(/\s+/).includes("ed-svg")
  // Our own file paints each mark in its attributes and style; its style sheet is for the page.
  const root = isOwn ? parsed.success : withClasses(parsed.success, classRules(parsed.success))
  if (root.name !== "svg") {
    return Reader.fail(Problem.make({
      code: "svg-root",
      what: `The file's root element is <${root.name}>, not <svg>`,
      why: Reader.UNREAD,
      fix: "Read an SVG file, whose root element is <svg>",
      at: Problem.atOffset(text, root.at)
    }))
  }
  const held = root.children.filter(isElement)
  const title = textOf(held.find((child) => child.name === "title"))
  const description = textOf(held.find((child) => child.name === "desc"))
  const [vx = 0, vy = 0, width = length(root.attrs["width"]), height = length(root.attrs["height"])] = numbers(root.attrs["viewBox"])
  const classes = (root.attrs["class"] ?? "").split(/\s+/)
  // Our own file pads its drawing by moving the drawing's group, the last thing in it.
  const drawing = held.filter((child) => child.name === "g").at(-1)
  const pad = isOwn ? numbers(/translate\(([^)]*)\)/.exec(drawing?.attrs["transform"] ?? "")?.[1])[0] ?? 0 : 0
  const base: Scope = { matrix: [1, 0, 0, 1, -vx, -vy], props: { fill: "black" }, opacity: 1, of: [], link: undefined }
  const ids = namer()
  const scope = within(root, base)
  const marks = isOwn ? ownMarks(drawing, (classes[0] ?? "ed-svg").slice(0, -3)) : held.flatMap((child) => marksOf(child, scope, ids))
  return Result.succeed({ ...Pictures.title(title), width: width - pad * 2, height: height - pad * 2, marks, ...(description === undefined ? {} : { description }) })
}

/**
 * SVG as a reader of pictures, written back as `Svg.render` writes one.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const reader: Reader.Reader<Picture> = Reader.make({ format: "svg", decode: read, encode: Reader.always((picture: Picture) => Svg.render(picture)) })
