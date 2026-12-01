/**
 * What a drawing is made of. A picture is a list of marks, each one box, ellipse, path or piece of text, with
 * an id that names it across two drawings, a role that says what it is, and the path to the part of the model
 * it draws. A mark names tones and kinds, never colours: the page's CSS variables give the colours.
 *
 * Every type draws into this one vocabulary, both presenters (the board and the SVG string) read it, a hit
 * test is a lookup, and `lerp` is all a tween or a drag's preview needs.
 *
 * @since 0.1.0
 */
import { type Array as Arr, Function } from "effect"
import { Mark as MarkSchema } from "./MarkSchema.ts"

/**
 * The Schema of a mark as data, for what keeps one and reads it back, as a board's Model keeps the marks of a drag's
 * preview: its shape, words, effects and tones, and the parts it joins. Drawing needs none of it. It's declared here,
 * not re-exported, so the declarations `tsc` writes can name the type `Mark` beside it.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Mark = MarkSchema

/**
 * A point in pixels, from the drawing's left and top edges.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Point = Readonly<{ x: number; y: number }>

/**
 * A box in pixels: its top left corner, from the drawing's left and top edges, and its size.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Box = Readonly<{ x: number; y: number; width: number; height: number }>

/**
 * One command of a path: move, line, cubic curve, or close. Arcs are written as cubic curves, so two paths blend.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Segment =
  | readonly ["M", number, number]
  | readonly ["L", number, number]
  | readonly ["C", number, number, number, number, number, number]
  | readonly ["Z"]

/**
 * An icon or a formula set in a line of words, as a host's resolver drew it: a box the words make room for, its
 * middle on the line's middle, drawn from a path or from the resolver's own SVG.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Inline = Readonly<{
  /** Where it starts along its line, from the line's start, in pixels. */
  x: number
  width: number
  height: number
  /** An SVG path in a box of `viewBox` units, drawn over its width and height in the words' tone. A source can give one safely. */
  path?: string | undefined
  /** The path's box, in its own units. 24 by 24 when left out, as icon sets draw. */
  viewBox?: readonly [width: number, height: number] | undefined
  /** Draws the path's outline, as a line icon set's are, instead of filling it. */
  stroked?: boolean | undefined
  /**
   * SVG markup the host's own resolver gave, written as given in a box of its width and height. Only a resolver
   * puts it here: a label's text can't, and `MarkSchema` reads none from JSON.
   */
  svg?: string | undefined
}>

/**
 * A run of words in one style, or an icon or a formula in their line, whose `text` is what it stands for.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Run = Readonly<{
  text: string
  bold?: boolean | undefined
  italic?: boolean | undefined
  code?: boolean | undefined
  strike?: boolean | undefined
  href?: string | undefined
  inline?: Inline | undefined
}>

/**
 * One line of laid-out words: its runs, its width, and its baseline from the top of the words' box.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type TextLine = Readonly<{ runs: ReadonlyArray<Run>; width: number; baseline: number }>

/**
 * Where words' lines sit across their box: at its start, in its middle or at its end.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Align = "start" | "middle" | "end"

/**
 * Words laid out at a size: what `Label.layout` returns, and what a mark carries to write inside its box.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Words = Readonly<{
  size: number
  lineHeight: number
  align: Align
  lines: ReadonlyArray<TextLine>
  width: number
  height: number
  weight?: number | undefined
  mono?: boolean | undefined
}>

/**
 * A box, its corners rounded by `radius` where it has one.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type BoxShape = Readonly<{ type: "box"; x: number; y: number; width: number; height: number; radius?: number | undefined }>
/**
 * An ellipse by its middle and its two radii, a circle where they are one.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type EllipseShape = Readonly<{ type: "ellipse"; cx: number; cy: number; rx: number; ry: number }>
/**
 * A path, as the commands that draw it.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type PathShape = Readonly<{ type: "path"; segments: ReadonlyArray<Segment> }>
/**
 * Words alone, in the box given. The words are the mark's `words`.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type TextShape = Readonly<{ type: "text"; x: number; y: number; width: number; height: number }>

/**
 * What a mark draws: a box, an ellipse, a path, or words alone.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Shape = BoxShape | EllipseShape | PathShape | TextShape

/**
 * What a mark is. The graph's own are node, line, arrow, label, frame, frame-label, header, band, band-label,
 * divider, route and marker. Other types add their own, such as slice, bar, axis, tick, lifeline or activation.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Role = string

/**
 * A part of the model, as the path to it: `["nodes", 3]`, `["edges", 0, "label"]`, `["slices", 2]`. Each key is one
 * the model's Schema has: a field of the part before it, held or left out, or a place in a list. A mark a type works
 * out of a part is of the part it comes from: a class's member row of the member, a ring of a radar's grid of its
 * `ticks`, a tick of an axis of the axis or its category. A mark that comes from no part, such as a plot's frame or a
 * domain the model lists nothing in, is of none, `[]`.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Of = ReadonlyArray<string | number>

/**
 * A tone is a name the presenters turn into a CSS variable: `--ed-<tone>`. The board's tokens set them,
 * and the SVG string carries defaults for light and dark. ink, muted, faint, line, surface, raised, ground,
 * accent and series-1 to series-12 are known; any other name is passed through. A tone can also be a mix of
 * tones, as `blend` makes one between two marks of different tones.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Tone = string | Mix

/**
 * Tones mixed by weight, such as `{ mix: [["fg", 0.75], ["accent", 0.25]] }`, a quarter of the way from fg to
 * accent. "none" in a mix is clear. The weights sum to 1. Paint writes it as CSS's `color-mix()` in sRGB, and as
 * the colour it comes to for a rasterizer.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Mix = Readonly<{ mix: ReadonlyArray<readonly [tone: string, weight: number]> }>

/**
 * How a mark's outline breaks where it isn't solid: in dashes or in dots.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Dash = "dashed" | "dotted"

/**
 * A turn by an angle in degrees, clockwise, about a point.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Turn = Readonly<{ angle: number; x: number; y: number }>

/**
 * A scale by a factor about a point, which stays where it is.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Scale = Readonly<{ by: number; x: number; y: number }>

/**
 * Where pressing a mark goes, and the tab it opens in. The presenters write it only where `Sanitize.href` passes the
 * address.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Link = Readonly<{ href: string; title?: string | undefined; target?: string | undefined }>

/**
 * A picture from an address, drawn over the mark's box after its shape and before its words, such as a
 * flowchart node's `img`. Both presenters draw it only where `Sanitize.href` passes the address for images.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Image = Readonly<{
  href: string
  /** contain keeps the picture's own proportions inside the box, as it's drawn when left out; fill stretches it to the box. */
  fit?: "contain" | "fill" | undefined
}>

/**
 * A stop of a gradient: a tone at a share of the way across, from 0 to 1, and how much of it shows.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Stop = Readonly<{ at: number; tone: string; opacity?: number | undefined }>

/**
 * Tones that run across a mark's box from one side to the other, at an angle in degrees clockwise: 0 runs left to
 * right, as when left out, and 90 top to bottom. It fills the shape in place of the mark's `fill`.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Gradient = Readonly<{ angle?: number | undefined; stops: ReadonlyArray<Stop> }>

/**
 * How much of a mark shows across its box, at an angle as a gradient runs: each stop's opacity at its share of the way.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Mask = Readonly<{ angle?: number | undefined; stops: ReadonlyArray<Readonly<{ at: number; opacity: number }>> }>

/**
 * A soft light around a mark in a tone: its blur's standard deviation in pixels, as an SVG filter takes it, and how much of it shows.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Glow = Readonly<{ tone: string; blur: number; opacity?: number | undefined }>

/**
 * One thing a picture draws: its shape, words and tones, with an id that names it across two drawings, a role that
 * says what it is, and the path to the part of the model it draws.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Mark = Readonly<{
  id: string
  role: Role
  of: Of
  /**
   * The data row the mark draws, by its name, such as a slice's or a bar's label: a motion from one chart to another
   * of the same rows pairs a mark that leaves with one that enters of its row, so a bar becomes its own wedge. Not drawn.
   */
  row?: string | undefined
  /**
   * The layer its part is drawn in, by the name the type's Schema gives it (`Part.named(name, { layer })`), which a
   * figure's drawing sets: the SVG writes each run of one layer's marks in a group of its own, `<g data-layer>`.
   */
  layer?: string | undefined
  /** The parts of the model a line joins, by their paths: the one at its start, then the one at its end. */
  joins?: ReadonlyArray<Of> | undefined
  kind?: string | undefined
  shape: Shape
  fill?: Tone | "none" | undefined
  stroke?: Tone | "none" | undefined
  strokeWidth?: number | undefined
  dash?: Dash | undefined
  /**
   * Dashes that move along the line toward its end, as Mermaid moves an animated line's: fast runs 900 pixels in 20
   * seconds, slow in 50. For a reader who asks for less motion, a rasterizer or a PNG, the dashes stand still.
   */
  march?: "fast" | "slow" | undefined
  words?: Words | undefined
  /** The tone of the mark's words. Text alone takes its fill; anything else the foreground. */
  ink?: Tone | undefined
  /** A turn in degrees, clockwise, about a point. Two scenes blend a turning part as an angle. */
  turn?: Turn | undefined
  scale?: Scale | undefined
  opacity?: number | undefined
  /** An inline style the source gave, already through the allow-list. */
  style?: Readonly<Record<string, string>> | undefined
  link?: Link | undefined
  /** Words a pointer's tooltip and a screen reader give. */
  title?: string | undefined
  /** What a screen reader calls a mark with no words or title of its own, such as a line by its ends. Not drawn. */
  name?: string | undefined
  /** A reader can press it. The board makes it a control, and the scene checks hold it to the least press size. */
  press?: boolean | undefined
  /** A control the picture draws as on, such as the way a reader's form takes at a fork. The board says it's pressed. */
  pressed?: boolean | undefined
  /** The board draws the page's own card in this box, in place of the mark's words. */
  card?: boolean | undefined
  /** A picture drawn over the mark's box. */
  image?: Image | undefined
  /** Tones across the shape, in place of its fill. */
  gradient?: Gradient | undefined
  /** An opacity mask: how much of the mark shows across its box. */
  mask?: Mask | undefined
  /** The mark blurred, by a standard deviation of this many pixels. */
  blur?: number | undefined
  /** A glow around the mark. */
  glow?: Glow | undefined
  /** Grain over the mark's fill: one-pixel dots, dark and light, each showing this much, from 0 to 1. */
  grain?: number | undefined
  /**
   * How much of a path's line is drawn, from its start, as a share of its length from 0 to 1, as a line drawn on is
   * part of the way there. A shape that isn't a path, and a path with none, is drawn whole.
   */
  trace?: number | undefined
}>

/**
 * A drawing as marks, at its size. A Scene is one, and so is anything a type draws.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Picture = Readonly<{
  /** What a screen reader calls the drawing: its type's title for the model. A picture with no title has none, never an empty one. */
  title?: string | undefined
  width: number
  height: number
  marks: ReadonlyArray<Mark>
  description?: string | undefined
  /**
   * The form the drawing is in, where it was drawn in one of its forms: the form's name, and `reader` where a reader
   * reads it, as a flowchart's rail. A drawing as written has none.
   */
  form?: Readonly<{ name: string; reader?: true | undefined }> | undefined
}>

const round = (value: number): number => Math.round(value * 10) / 10

/**
 * A number rounded to a tenth of a pixel, as every mark is written.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const r = round

/**
 * A box as every presenter writes it: its corner and its size each rounded to a tenth of a pixel, a size never
 * under 0. The SVG string's rectangle and the board's card both take these numbers, so the two can't round a
 * tenth apart, as `r(y + height)` and `r(y) + r(height)` can.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const placed = (box: Box): Box => ({ x: round(box.x), y: round(box.y), width: round(Math.max(0, box.width)), height: round(Math.max(0, box.height)) })

// ---------------------------------------------------------------------------------------------- paths

/**
 * Paths made from points and boxes, as lines, closed outlines, joined curves, arcs, wedges and rounded boxes, and a
 * path written as SVG's `d`.
 *
 * @stability stable
 * @category constructors
 * @since 0.1.0
 */
export const Path = {
  /** Straight lines through the points. */
  line: (points: ReadonlyArray<Point>): PathShape => ({
    type: "path",
    segments: points.map((point, index): Segment => [index === 0 ? "M" : "L", point.x, point.y])
  }),
  /** A closed outline through the points. */
  polygon: (points: ReadonlyArray<Point>): PathShape => ({
    type: "path",
    segments: [...points.map((point, index): Segment => [index === 0 ? "M" : "L", point.x, point.y]), ["Z"]]
  }),
  /** Cubic curves joined end to start, such as a graph's line. */
  curves: (curves: ReadonlyArray<Readonly<{ start: Point; c1: Point; c2: Point; end: Point }>>): PathShape => {
    const segments: Array<Segment> = []
    let px = NaN
    let py = NaN
    for (const c of curves) {
      if (px !== c.start.x || py !== c.start.y) segments.push(["M", c.start.x, c.start.y])
      segments.push(["C", c.c1.x, c.c1.y, c.c2.x, c.c2.y, c.end.x, c.end.y])
      px = c.end.x
      py = c.end.y
    }
    return { type: "path", segments }
  },
  /**
   * An arc of a circle, or of an ellipse when `ry` differs, from one angle to another, in degrees clockwise
   * from the top, as cubic curves. It starts with a move, or with a line to its start when `move` is false.
   */
  arc: (cx: number, cy: number, radius: number, from: number, to: number, move = true, ry = radius): ReadonlyArray<Segment> => {
    const pieces = Math.max(1, Math.ceil(Math.abs(to - from) / 90))
    const step = (to - from) / pieces
    const at = (degrees: number): Point => {
      const radians = ((degrees - 90) * Math.PI) / 180
      return { x: cx + radius * Math.cos(radians), y: cy + ry * Math.sin(radians) }
    }
    const k = (4 / 3) * Math.tan((step * Math.PI) / 180 / 4)
    const start = at(from)
    const out: Array<Segment> = move ? [["M", start.x, start.y]] : [["L", start.x, start.y]]
    for (let index = 0; index < pieces; index++) {
      const a = from + step * index
      const b = a + step
      const p0 = at(a)
      const p3 = at(b)
      const ra = ((a - 90) * Math.PI) / 180
      const rb = ((b - 90) * Math.PI) / 180
      out.push([
        "C",
        p0.x - k * radius * Math.sin(ra),
        p0.y + k * ry * Math.cos(ra),
        p3.x + k * radius * Math.sin(rb),
        p3.y - k * ry * Math.cos(rb),
        p3.x,
        p3.y
      ])
    }
    return out
  },
  /**
   * A slice of a ring or a pie, from one angle to another, in degrees clockwise from the top. Its arcs are cut at each
   * quarter turn, so each curve's control points stay inside its circle's box, and so does the slice's `bounds`.
   */
  wedge: (cx: number, cy: number, inner: number, outer: number, from: number, to: number): PathShape => {
    const ends = [from]
    for (let quarter = (Math.floor(from / 90) + 1) * 90; quarter < to; quarter += 90) ends.push(quarter)
    ends.push(to)
    const arcs = (radius: number, along: ReadonlyArray<number>, move: boolean): ReadonlyArray<Segment> =>
      along.slice(1).flatMap((end, index) => Path.arc(cx, cy, radius, along[index] ?? end, end, move).slice(index === 0 ? 0 : 1))
    const outside = arcs(outer, ends, true)
    const inside = inner > 0 ? arcs(inner, [...ends].reverse(), false) : [["L", cx, cy] as const]
    return { type: "path", segments: [...outside, ...inside, ["Z"]] }
  },
  /** A box with rounded corners, as a path. */
  rounded: (box: Box, radius: number): PathShape => {
    const rr = Math.max(0, Math.min(radius, box.width / 2, box.height / 2))
    const k = rr * 0.5523
    const { x, y, width: w, height: h } = box
    return {
      type: "path",
      segments: [
        ["M", x + rr, y],
        ["L", x + w - rr, y],
        ["C", x + w - rr + k, y, x + w, y + rr - k, x + w, y + rr],
        ["L", x + w, y + h - rr],
        ["C", x + w, y + h - rr + k, x + w - rr + k, y + h, x + w - rr, y + h],
        ["L", x + rr, y + h],
        ["C", x + rr - k, y + h, x, y + h - rr + k, x, y + h - rr],
        ["L", x, y + rr],
        ["C", x, y + rr - k, x + rr - k, y, x + rr, y],
        ["Z"]
      ]
    }
  },
  /** The path's `d`, rounded to a tenth of a pixel. */
  d: (segments: ReadonlyArray<Segment>): string => {
    let out = ""
    for (const s of segments) {
      out += s[0] === "Z" ? "Z" : s[0] === "C" ? `C${round(s[1])} ${round(s[2])} ${round(s[3])} ${round(s[4])} ${round(s[5])} ${round(s[6])}` : `${s[0]}${round(s[1])} ${round(s[2])}`
    }
    return out
  }
} as const

/**
 * The area within `half` of a line, as a closed path: each run of the line widened to a band `half` each side
 * of it, its ends squared off `half` past them. A reader presses a line by this, since a line's own path has no
 * width where a browser measures a press target, and a straight line's box is a hairline. It stands outside
 * `Path` so a page that only draws doesn't load it.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const outline = (segments: ReadonlyArray<Segment>, half: number): PathShape => ({
  type: "path",
  segments: runsOf(segments).flatMap((run) => band(run, half))
})

/** A path's runs, each the points it passes through, its curves cut into short straight pieces. */
const runsOf = (segments: ReadonlyArray<Segment>): ReadonlyArray<ReadonlyArray<Point>> => {
  const runs: Array<Array<Point>> = []
  let run: Array<Point> = []
  let start: Point = { x: 0, y: 0 }
  let at: Point = start
  const add = (point: Point): void => {
    const last = run[run.length - 1]
    if (last === undefined || Math.hypot(point.x - last.x, point.y - last.y) > 0.01) run.push(point)
    at = point
  }
  for (const segment of segments) {
    switch (segment[0]) {
      case "M":
        if (run.length > 0) runs.push(run)
        run = []
        start = { x: segment[1], y: segment[2] }
        add(start)
        break
      case "L":
        add({ x: segment[1], y: segment[2] })
        break
      case "C": {
        const [, x1, y1, x2, y2, x, y] = segment
        const from = at
        const length = Math.hypot(x1 - from.x, y1 - from.y) + Math.hypot(x2 - x1, y2 - y1) + Math.hypot(x - x2, y - y2)
        const pieces = Math.max(2, Math.min(24, Math.ceil(length / 12)))
        for (let piece = 1; piece <= pieces; piece++) {
          const t = piece / pieces
          const u = 1 - t
          add({
            x: u * u * u * from.x + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x,
            y: u * u * u * from.y + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y
          })
        }
        break
      }
      case "Z":
        add(start)
        break
    }
  }
  if (run.length > 0) runs.push(run)
  return runs
}

/** One run widened to a closed band `half` each side, its ends squared off `half` past them; a point alone, a square. */
const band = (run: ReadonlyArray<Point>, half: number): ReadonlyArray<Segment> => {
  const first = run[0]
  if (first === undefined) return []
  if (run.length === 1) {
    return [["M", first.x - half, first.y - half], ["L", first.x + half, first.y - half], ["L", first.x + half, first.y + half], ["L", first.x - half, first.y + half], ["Z"]]
  }
  const unit = (a: Point, b: Point): Point => {
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1
    return { x: (b.x - a.x) / length, y: (b.y - a.y) / length }
  }
  const last = run.length - 1
  const ways = run.slice(1).map((point, index) => unit(run[index] ?? point, point))
  const left: Array<Point> = []
  const right: Array<Point> = []
  run.forEach((point, index) => {
    const before = ways[Math.max(0, index - 1)] ?? { x: 1, y: 0 }
    const after = ways[Math.min(ways.length - 1, index)] ?? before
    // The normal halfway between the pieces either side, lengthened so the band keeps its width at a bend, to twice at most.
    const mid = { x: before.x + after.x, y: before.y + after.y }
    const size = Math.hypot(mid.x, mid.y)
    const along = size < 1e-6 ? after : { x: mid.x / size, y: mid.y / size }
    const reach = half / Math.max(0.5, along.x * after.x + along.y * after.y)
    const end = index === 0 ? -half : index === last ? half : 0
    const center = { x: point.x + along.x * end, y: point.y + along.y * end }
    left.push({ x: center.x - along.y * reach, y: center.y + along.x * reach })
    right.push({ x: center.x + along.y * reach, y: center.y - along.x * reach })
  })
  const [head, ...rest] = left
  if (head === undefined) return []
  return [["M", head.x, head.y], ...rest.map((point): Segment => ["L", point.x, point.y]), ...right.reverse().map((point): Segment => ["L", point.x, point.y]), ["Z"]]
}

// ---------------------------------------------------------------------------------------------- bounds

const pointsOfSegments = (segments: ReadonlyArray<Segment>): ReadonlyArray<Point> =>
  segments.flatMap((segment): ReadonlyArray<Point> => {
    switch (segment[0]) {
      case "M":
      case "L":
        return [{ x: segment[1], y: segment[2] }]
      case "C":
        return [{ x: segment[1], y: segment[2] }, { x: segment[3], y: segment[4] }, { x: segment[5], y: segment[6] }]
      case "Z":
        return []
    }
  })

const boxOfPoints = (points: ReadonlyArray<Point>): Box => {
  if (points.length === 0) return { x: 0, y: 0, width: 0, height: 0 }
  let left = Infinity
  let top = Infinity
  let right = -Infinity
  let bottom = -Infinity
  for (const point of points) {
    if (point.x < left) left = point.x
    if (point.y < top) top = point.y
    if (point.x > right) right = point.x
    if (point.y > bottom) bottom = point.y
  }
  return { x: left, y: top, width: right - left, height: bottom - top }
}

/**
 * The box a shape takes before any turn or scale. A path's is its control points', which holds the curve.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const shapeBox = (shape: Shape): Box => {
  switch (shape.type) {
    case "box":
    case "text":
      return { x: shape.x, y: shape.y, width: shape.width, height: shape.height }
    case "ellipse":
      return { x: shape.cx - shape.rx, y: shape.cy - shape.ry, width: shape.rx * 2, height: shape.ry * 2 }
    case "path":
      return boxOfPoints(pointsOfSegments(shape.segments))
  }
}

const turnPoint = (point: Point, turn: Turn): Point => {
  const radians = (turn.angle * Math.PI) / 180
  const cos = Math.cos(radians)
  const sin = Math.sin(radians)
  const dx = point.x - turn.x
  const dy = point.y - turn.y
  return { x: turn.x + dx * cos - dy * sin, y: turn.y + dx * sin + dy * cos }
}

const scalePoint = (point: Point, scale: Scale): Point => ({
  x: scale.x + (point.x - scale.x) * scale.by,
  y: scale.y + (point.y - scale.y) * scale.by
})

/**
 * Where a point of the mark's own drawing lands on the page, after its scale and then its turn.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const place: {
  (point: Point): (mark: Mark) => Point
  (mark: Mark, point: Point): Point
} = /* @__PURE__ */ Function.dual(2, (mark: Mark, point: Point): Point => {
  const scaled = mark.scale === undefined ? point : scalePoint(point, mark.scale)
  return mark.turn === undefined ? scaled : turnPoint(scaled, mark.turn)
})

/**
 * The box a mark takes on the page, its turn and scale applied.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const bounds = (mark: Mark): Box => {
  const box = shapeBox(mark.shape)
  if (mark.turn === undefined && mark.scale === undefined) return box
  const corners: ReadonlyArray<Point> = [
    { x: box.x, y: box.y },
    { x: box.x + box.width, y: box.y },
    { x: box.x, y: box.y + box.height },
    { x: box.x + box.width, y: box.y + box.height }
  ]
  return boxOfPoints(corners.map((corner) => place(mark, corner)))
}

/**
 * The point a reader grabs a mark by when nothing says otherwise: its middle.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const middle = (mark: Mark): Point => {
  const box = bounds(mark)
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/**
 * Whether a point is inside a box or on its edge.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const contains = (box: Box, point: Point): boolean =>
  point.x >= box.x && point.x <= box.x + box.width && point.y >= box.y && point.y <= box.y + box.height

/**
 * The tone a mark's words take: its ink, its own fill for text alone, the foreground otherwise.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const inkOf = (mark: Mark): Tone => mark.ink ?? (mark.shape.type === "text" && mark.fill !== undefined && mark.fill !== "none" ? mark.fill : "fg")

/**
 * The way a mark picks at a fork of a reader's form, such as a flow's rail: a mark a reader presses to take a way names
 * the fork's key and the stop the way starts at in its `of`, `["ways", fork, to]`, which the board keeps in `ways`.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const wayOf = (mark: Mark): readonly [fork: string, to: string] | undefined => {
  const [part, fork, to] = mark.of
  return part === "ways" && typeof fork === "string" && typeof to === "string" ? [fork, to] : undefined
}

// ---------------------------------------------------------------------------------------------- along a line

/**
 * A point along a mark, and the way the line goes there: in degrees, clockwise from the right, as a turn is.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Along = Readonly<{ x: number; y: number; angle: number }>

/** How many straight pieces a cubic is measured in, along a line. */
const PIECES = 16

/**
 * A straight piece of a path, from a point to the next, and for a piece of a cubic, the cubic's points and the span of
 * its time the piece is, so a point along it heads as the curve does.
 */
type Piece = readonly [x0: number, y0: number, x1: number, y1: number, curve?: readonly [...points: Array<number>]]

/** A path's straight pieces, a cubic in `PIECES`: what a length and a point along it are measured on. */
const piecesOf = (segments: ReadonlyArray<Segment>): ReadonlyArray<Piece> => {
  const pieces: Array<Piece> = []
  let x = 0
  let y = 0
  let startX = 0
  let startY = 0
  for (const segment of segments) {
    switch (segment[0]) {
      case "M":
        x = startX = segment[1]
        y = startY = segment[2]
        break
      case "L":
        pieces.push([x, y, segment[1], segment[2]])
        x = segment[1]
        y = segment[2]
        break
      case "C": {
        const [, x1, y1, x2, y2, x3, y3] = segment
        let fromX = x
        let fromY = y
        for (let n = 1; n <= PIECES; n++) {
          const t = n / PIECES
          const u = 1 - t
          const toX = u * u * u * x + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3
          const toY = u * u * u * y + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3
          pieces.push([fromX, fromY, toX, toY, [x, y, x1, y1, x2, y2, x3, y3, (n - 1) / PIECES, t]])
          fromX = toX
          fromY = toY
        }
        x = x3
        y = y3
        break
      }
      case "Z":
        pieces.push([x, y, startX, startY])
        x = startX
        y = startY
    }
  }
  return pieces
}

/** The point at a share of a piece: on a cubic's own curve, at the time its share of the piece's span is. */
const pointOf = ([x0, y0, x1, y1, curve]: Piece, share: number): Point => {
  if (curve === undefined) return { x: x0 + (x1 - x0) * share, y: y0 + (y1 - y0) * share }
  const [ax = 0, ay = 0, bx = 0, by = 0, cx = 0, cy = 0, dx = 0, dy = 0, t0 = 0, t1 = 0] = curve
  const t = t0 + (t1 - t0) * share
  const u = 1 - t
  return { x: u * u * u * ax + 3 * u * u * t * bx + 3 * u * t * t * cx + t * t * t * dx, y: u * u * u * ay + 3 * u * u * t * by + 3 * u * t * t * cy + t * t * t * dy }
}

/** The way a piece goes at a share of it, in degrees: a cubic's own heading there, where it has one. */
const headingOf = ([x0, y0, x1, y1, curve]: Piece, share: number): number => {
  if (curve !== undefined) {
    const [ax = 0, ay = 0, bx = 0, by = 0, cx = 0, cy = 0, dx = 0, dy = 0, t0 = 0, t1 = 0] = curve
    const t = t0 + (t1 - t0) * share
    const u = 1 - t
    const hx = 3 * u * u * (bx - ax) + 6 * u * t * (cx - bx) + 3 * t * t * (dx - cx)
    const hy = 3 * u * u * (by - ay) + 6 * u * t * (cy - by) + 3 * t * t * (dy - cy)
    if (Math.hypot(hx, hy) > 1e-9) return (Math.atan2(hy, hx) * 180) / Math.PI
  }
  return (Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI
}

/**
 * How long a mark's path is, in its own pixels, before any turn or scale: what a share of its `trace` is of. A shape
 * that isn't a path has none.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const length = (mark: Mark): number =>
  mark.shape.type === "path" ? piecesOf(mark.shape.segments).reduce((sum, [x0, y0, x1, y1]) => sum + Math.hypot(x1 - x0, y1 - y0), 0) : 0

/**
 * The point on a mark's path at a share of it, from 0 at its start to 1 at its end, measured along its length, a
 * curve's in straight pieces, with the way the line goes there, on the page after its scale and turn: where a token
 * riding the line is. A share outside 0 to 1 is held to the line's ends, and a mark that isn't a path, or has no
 * length, gives its middle, going right. Data-first or in a pipe.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const along: {
  (share: number): (mark: Mark) => Along
  (mark: Mark, share: number): Along
} = /* @__PURE__ */ Function.dual(2, (mark: Mark, share: number): Along => {
  const pieces = mark.shape.type === "path" ? piecesOf(mark.shape.segments).filter(([x0, y0, x1, y1]) => x1 !== x0 || y1 !== y0) : []
  const lengths = pieces.map(([x0, y0, x1, y1]) => Math.hypot(x1 - x0, y1 - y0))
  let left = Math.min(1, Math.max(0, share)) * lengths.reduce((sum, piece) => sum + piece, 0)
  for (const [index, piece] of pieces.entries()) {
    const long = lengths[index] ?? 0
    if (left > long && index < pieces.length - 1) {
      left -= long
      continue
    }
    const t = Math.min(1, left / long)
    return { ...place(mark, pointOf(piece, t)), angle: headingOf(piece, t) + (mark.turn?.angle ?? 0) }
  }
  return { ...middle(mark), angle: 0 }
})

// ---------------------------------------------------------------------------------------------- blending

const mix = (a: number, b: number, t: number): number => a + (b - a) * t

/** A path as cubic curves only, each piece from the last point: what two paths blend through. */
const cubics = (segments: ReadonlyArray<Segment>): Array<Segment> => {
  const out: Array<Segment> = []
  let x = 0
  let y = 0
  let startX = 0
  let startY = 0
  for (const segment of segments) {
    switch (segment[0]) {
      case "M":
        out.push(segment)
        x = startX = segment[1]
        y = startY = segment[2]
        break
      case "L":
        out.push(["C", mix(x, segment[1], 1 / 3), mix(y, segment[2], 1 / 3), mix(x, segment[1], 2 / 3), mix(y, segment[2], 2 / 3), segment[1], segment[2]])
        x = segment[1]
        y = segment[2]
        break
      case "C":
        out.push(segment)
        x = segment[5]
        y = segment[6]
        break
      case "Z":
        if (x !== startX || y !== startY) {
          out.push(["C", mix(x, startX, 1 / 3), mix(y, startY, 1 / 3), mix(x, startX, 2 / 3), mix(y, startY, 2 / 3), startX, startY])
        }
        out.push(["Z"])
        x = startX
        y = startY
        break
    }
  }
  return out
}

/** Splits the curve that starts at the point given into two halves, by de Casteljau. */
const halve = (x0: number, y0: number, c: Extract<Segment, readonly ["C", ...Array<number>]>): readonly [Segment, Segment] => {
  const [, x1, y1, x2, y2, x3, y3] = c
  const ax = (x0 + x1) / 2
  const ay = (y0 + y1) / 2
  const bx = (x1 + x2) / 2
  const by = (y1 + y2) / 2
  const cx = (x2 + x3) / 2
  const cy = (y2 + y3) / 2
  const dx = (ax + bx) / 2
  const dy = (ay + by) / 2
  const ex = (bx + cx) / 2
  const ey = (by + cy) / 2
  const fx = (dx + ex) / 2
  const fy = (dy + ey) / 2
  return [["C", ax, ay, dx, dy, fx, fy], ["C", ex, ey, cx, cy, x3, y3]]
}

/** The path with more pieces, made by halving its curves in turn, so it holds `count` commands. */
const grow = (segments: ReadonlyArray<Segment>, count: number): ReadonlyArray<Segment> => {
  const out = [...segments]
  let at = 0
  while (out.length < count) {
    let found = -1
    for (let probe = 0; probe < out.length; probe++) {
      const index = (at + probe) % out.length
      if (out[index]?.[0] === "C") {
        found = index
        break
      }
    }
    if (found === -1) break
    let x = 0
    let y = 0
    for (let index = 0; index < found; index++) {
      const segment = out[index]
      if (segment === undefined || segment[0] === "Z") continue
      if (segment[0] === "C") {
        x = segment[5]
        y = segment[6]
      } else {
        x = segment[1]
        y = segment[2]
      }
    }
    const target = out[found]
    if (target === undefined || target[0] !== "C") break
    const [first, second] = halve(x, y, target)
    out.splice(found, 1, first, second)
    at = found + 2
  }
  return out
}

const sameShape = (a: ReadonlyArray<Segment>, b: ReadonlyArray<Segment>): boolean =>
  a.length === b.length && a.every((segment, index) => segment[0] === b[index]?.[0])

/**
 * Paths rewritten to the same commands, so they blend command by command: as they are when they match, or
 * as cubic curves, the shorter halved until each has as many. None when their moves and closes differ.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const matchAll = (paths: ReadonlyArray<ReadonlyArray<Segment>>): ReadonlyArray<ReadonlyArray<Segment>> | undefined => {
  const first = paths[0] ?? []
  if (paths.every((path) => sameShape(path, first))) return paths
  const curved = paths.map(cubics)
  const target = curved.reduce((most, path) => Math.max(most, path.length), 0)
  const grown = curved.map((path) => grow(path, target))
  const reference = grown[0] ?? []
  return grown.every((path) => sameShape(path, reference)) ? grown : undefined
}

const asPath = (shape: Shape): PathShape | undefined => {
  switch (shape.type) {
    case "path":
      return shape
    case "box":
      return Path.rounded(shape, shape.radius ?? 0)
    case "ellipse": {
      const segments = Path.arc(shape.cx, shape.cy, 1, 0, 360).map((segment): Segment =>
        segment[0] === "Z"
          ? segment
          : segment[0] === "C"
          ? ["C", shape.cx + (segment[1] - shape.cx) * shape.rx, shape.cy + (segment[2] - shape.cy) * shape.ry, shape.cx + (segment[3] - shape.cx) * shape.rx, shape.cy + (segment[4] - shape.cy) * shape.ry, shape.cx + (segment[5] - shape.cx) * shape.rx, shape.cy + (segment[6] - shape.cy) * shape.ry]
          : [segment[0], shape.cx + (segment[1] - shape.cx) * shape.rx, shape.cy + (segment[2] - shape.cy) * shape.ry]
      )
      return { type: "path", segments: [...segments, ["Z"]] }
    }
    case "text":
      return undefined
  }
}

/** The weighted sum of numbers. */
const weigh = (values: ReadonlyArray<number>, weights: ReadonlyArray<number>): number => {
  let total = 0
  for (let index = 0; index < values.length; index++) total += (values[index] ?? 0) * (weights[index] ?? 0)
  return total
}

const coord = (segment: Segment | undefined, index: number): number => {
  if (segment === undefined || segment[0] === "Z") return 0
  if (segment[0] === "C") {
    const value = segment[index]
    return typeof value === "number" ? value : 0
  }
  return index === 1 ? segment[1] : index === 2 ? segment[2] : 0
}

const blendSegments = (paths: ReadonlyArray<ReadonlyArray<Segment>>, weights: ReadonlyArray<number>): ReadonlyArray<Segment> => {
  const first = paths[0] ?? []
  return first.map((segment, index): Segment => {
    const v = (place: number): number => weigh(paths.map((path) => coord(path[index], place)), weights)
    switch (segment[0]) {
      case "Z":
        return segment
      case "M":
      case "L":
        return [segment[0], v(1), v(2)]
      case "C":
        return ["C", v(1), v(2), v(3), v(4), v(5), v(6)]
    }
  })
}

const isBoxOrText = (shape: Shape): shape is BoxShape | TextShape => shape.type === "box" || shape.type === "text"

const blendShapes = (shapes: ReadonlyArray<Shape>, weights: ReadonlyArray<number>): Shape => {
  const first = shapes[0]
  if (first === undefined) return { type: "box", x: 0, y: 0, width: 0, height: 0 }
  if (shapes.every((shape) => shape.type === first.type)) {
    if ((first.type === "box" || first.type === "text") && shapes.every(isBoxOrText)) {
      const radius = first.type === "box" ? weigh(shapes.map((box) => (box.type === "box" ? (box.radius ?? 0) : 0)), weights) : undefined
      return {
        ...first,
        x: weigh(shapes.map((box) => box.x), weights),
        y: weigh(shapes.map((box) => box.y), weights),
        width: weigh(shapes.map((box) => box.width), weights),
        height: weigh(shapes.map((box) => box.height), weights),
        ...(radius === undefined || radius === 0 ? {} : { radius })
      }
    }
    if (first.type === "ellipse" && shapes.every((shape): shape is EllipseShape => shape.type === "ellipse")) {
      return {
        type: "ellipse",
        cx: weigh(shapes.map((e) => e.cx), weights),
        cy: weigh(shapes.map((e) => e.cy), weights),
        rx: weigh(shapes.map((e) => e.rx), weights),
        ry: weigh(shapes.map((e) => e.ry), weights)
      }
    }
    if (first.type === "path" && shapes.every((shape): shape is PathShape => shape.type === "path")) {
      const matched = matchAll(shapes.map((path) => path.segments))
      if (matched === undefined) return shapes[weights.indexOf(Math.max(...weights))] ?? first
      return { type: "path", segments: blendSegments(matched, weights) }
    }
  }
  const paths = shapes.map(asPath)
  if (paths.every((path): path is PathShape => path !== undefined)) return blendShapes(paths, weights)
  const heaviest = weights.indexOf(Math.max(...weights))
  return shapes[heaviest] ?? first
}

/** Angles blended the short way round, so a dial turns where a blend of its corners would shrink it. */
const blendAngles = (angles: ReadonlyArray<number>, weights: ReadonlyArray<number>): number => {
  const base = angles[0] ?? 0
  return base + weigh(angles.map((angle) => (((angle - base + 540) % 360) - 180)), weights)
}

const blendTurns = (turns: ReadonlyArray<Turn | undefined>, weights: ReadonlyArray<number>): Turn | undefined => {
  if (turns.every((turn) => turn === undefined)) return undefined
  const filled = turns.map((turn) => turn ?? { angle: 0, x: 0, y: 0 })
  const pivot = turns.find((turn) => turn !== undefined) ?? { angle: 0, x: 0, y: 0 }
  return {
    angle: blendAngles(filled.map((turn) => turn.angle), weights),
    x: weigh(turns.map((turn) => turn?.x ?? pivot.x), weights),
    y: weigh(turns.map((turn) => turn?.y ?? pivot.y), weights)
  }
}

const blendScales = (scales: ReadonlyArray<Scale | undefined>, weights: ReadonlyArray<number>): Scale | undefined => {
  if (scales.every((scale) => scale === undefined)) return undefined
  const pivot = scales.find((scale) => scale !== undefined) ?? { by: 1, x: 0, y: 0 }
  return {
    by: weigh(scales.map((scale) => scale?.by ?? 1), weights),
    x: weigh(scales.map((scale) => scale?.x ?? pivot.x), weights),
    y: weigh(scales.map((scale) => scale?.y ?? pivot.y), weights)
  }
}

const keyOf = (tone: Tone | undefined): string | undefined => (typeof tone === "object" ? JSON.stringify(tone.mix) : tone)

/**
 * Tones blended by weight: the tone itself where every mark has the same one, and otherwise a mix of each tone in
 * them by its share, to a thousandth. A mark with none is drawn in its `drawn` tone.
 */
const blendTones = (tones: ReadonlyArray<Tone | undefined>, drawn: ReadonlyArray<Tone>, weights: ReadonlyArray<number>): Tone | undefined => {
  const first = keyOf(tones[0])
  if (tones.every((tone) => keyOf(tone) === first)) return tones[0]
  const shares = new Map<string, number>()
  tones.forEach((tone, index) => {
    const own = tone ?? drawn[index] ?? "none"
    for (const [name, share] of typeof own === "object" ? own.mix : [[own, 1] as const]) shares.set(name, (shares.get(name) ?? 0) + share * (weights[index] ?? 0))
  })
  const mix = [...shares].flatMap(([name, share]) => (share >= 0.0005 ? [[name, Math.round(share * 1000) / 1000] as const] : []))
  const only = mix.length <= 1 ? mix[0] : undefined
  return mix.length === 0 ? tones[0] : only === undefined ? { mix } : only[0]
}

/**
 * Marks blended by weight, such as one mark in two or three drawings. The weights should sum to 1. Numbers
 * blend, angles blend as angles, tones mix, and what can't blend (words, kind, role, a gradient, a mask, a glow)
 * comes from the heaviest. There is at least one mark, so there is always a heaviest.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const blend = (marks: Arr.NonEmptyReadonlyArray<Mark>, weights: ReadonlyArray<number>): Mark => {
  const heaviest = marks[weights.indexOf(Math.max(...weights))] ?? marks[0]
  if (marks.length === 1) return heaviest
  const opacity = weigh(marks.map((mark) => mark.opacity ?? 1), weights)
  const strokeWidth = marks.some((mark) => mark.strokeWidth !== undefined)
    ? weigh(marks.map((mark) => mark.strokeWidth ?? 1), weights)
    : undefined
  const blur = marks.some((mark) => mark.blur !== undefined) ? weigh(marks.map((mark) => mark.blur ?? 0), weights) : undefined
  const grain = marks.some((mark) => mark.grain !== undefined) ? weigh(marks.map((mark) => mark.grain ?? 0), weights) : undefined
  const trace = marks.some((mark) => mark.trace !== undefined) ? weigh(marks.map((mark) => mark.trace ?? 1), weights) : undefined
  const turn = blendTurns(marks.map((mark) => mark.turn), weights)
  const scale = blendScales(marks.map((mark) => mark.scale), weights)
  const clear = marks.map(() => "none")
  const fill = blendTones(marks.map((mark) => mark.fill), clear, weights)
  const stroke = blendTones(marks.map((mark) => mark.stroke), clear, weights)
  const ink = blendTones(marks.map((mark) => mark.ink), marks.map(inkOf), weights)
  const { turn: _turn, scale: _scale, opacity: _opacity, strokeWidth: _width, fill: _fill, stroke: _stroke, ink: _ink, blur: _blur, grain: _grain, trace: _trace, ...rest } = heaviest
  return {
    ...rest,
    shape: blendShapes(marks.map((mark) => mark.shape), weights),
    ...(fill === undefined ? {} : { fill }),
    ...(stroke === undefined ? {} : { stroke }),
    ...(ink === undefined ? {} : { ink }),
    ...(turn === undefined ? {} : { turn }),
    ...(scale === undefined ? {} : { scale }),
    ...(strokeWidth === undefined ? {} : { strokeWidth }),
    ...(blur === undefined || blur < 0.05 ? {} : { blur }),
    ...(grain === undefined || grain < 0.005 ? {} : { grain }),
    ...(trace === undefined || trace > 1 - 1e-9 ? {} : { trace }),
    ...(Math.abs(opacity - 1) < 1e-9 ? {} : { opacity })
  }
}

/**
 * A mark part of the way from `a` to `b`.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const lerp: {
  (b: Mark, t: number): (a: Mark) => Mark
  (a: Mark, b: Mark, t: number): Mark
} = /* @__PURE__ */ Function.dual(3, (a: Mark, b: Mark, t: number): Mark => blend([a, b], [1 - t, t]))

/**
 * The mark faded to the opacity given, for one that is in one drawing and not the other.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const fade: {
  (opacity: number): (mark: Mark) => Mark
  (mark: Mark, opacity: number): Mark
} = /* @__PURE__ */ Function.dual(2, (mark: Mark, opacity: number): Mark => ({ ...mark, opacity: (mark.opacity ?? 1) * opacity }))

/**
 * The mark moved by an offset.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const move: {
  (dx: number, dy: number): (mark: Mark) => Mark
  (mark: Mark, dx: number, dy: number): Mark
} = /* @__PURE__ */ Function.dual(3, (mark: Mark, dx: number, dy: number): Mark => {
  const shape = mark.shape
  const moved: Shape = shape.type === "path"
    ? {
      type: "path",
      segments: shape.segments.map((segment): Segment =>
        segment[0] === "Z"
          ? segment
          : segment[0] === "C"
          ? ["C", segment[1] + dx, segment[2] + dy, segment[3] + dx, segment[4] + dy, segment[5] + dx, segment[6] + dy]
          : [segment[0], segment[1] + dx, segment[2] + dy]
      )
    }
    : shape.type === "ellipse"
    ? { ...shape, cx: shape.cx + dx, cy: shape.cy + dy }
    : { ...shape, x: shape.x + dx, y: shape.y + dy }
  return {
    ...mark,
    shape: moved,
    ...(mark.turn === undefined ? {} : { turn: { ...mark.turn, x: mark.turn.x + dx, y: mark.turn.y + dy } }),
    ...(mark.scale === undefined ? {} : { scale: { ...mark.scale, x: mark.scale.x + dx, y: mark.scale.y + dy } })
  }
})
