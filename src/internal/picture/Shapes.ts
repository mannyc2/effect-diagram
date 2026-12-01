/**
 * The outlines a node can take, by name: all 53 of Mermaid's flowchart shapes, and the few more the graph
 * family draws with (a state's choice, a note, a collapsed group). Each shape gives its outline in a node's
 * box, the box inside it that its words fit in, the lines and parts drawn with it (a cylinder's lid, a
 * subroutine's bars, the sheets behind a stack of documents), how much it grows the box its words take,
 * and how far its outline sits inside the box at each side, so a line ends on the outline and not on the
 * box. The names are Mermaid's, short and long; `of` reads any of them.
 *
 * Portions ported from Pele 1.13.0 (src/svg/shapes.ts, src/diagrams/flowchart/shapes.ts), Copyright (c)
 * 2026 kepano, MIT License; the licence's text is in test/corpus/LICENSE-pele.
 */
import * as Mark from "../../model/Mark.ts"
import type { Box, Point, Segment, Shape as MarkShape } from "../../model/Mark.ts"

export type Size = Readonly<{ width: number; height: number }>

/**
 * How a part is painted: `outline` filled with the node's ground and drawn with its line, like the node
 * itself; `fill` filled with no line; `line` drawn with no fill; `solid` filled with the line's own tone, as
 * a start dot or a fork's bar is; `none` not painted, for a shape that is its words alone.
 */
export type Paint = "outline" | "fill" | "line" | "solid" | "none"

/** One more piece of a shape: a lid, a bar, a dot, a head. */
export type Part = Readonly<{ shape: MarkShape; paint: Paint }>

/** A side of a box: 0 the top, 1 the right, 2 the bottom, 3 the left. */
export type Side = 0 | 1 | 2 | 3

export type Outline = Readonly<{
  /** The shape's first name: the one a node keeps. */
  name: string
  /** The outline in the node's box. */
  outline: (box: Box) => MarkShape
  /** How the outline is painted. `outline` when left out. */
  paint?: Paint | undefined
  /** Copies of the outline drawn under it, painted the same way, such as the sheets of a stack. */
  behind?: ((box: Box) => ReadonlyArray<MarkShape>) | undefined
  /** Parts drawn over the outline, such as a cylinder's lid or a subroutine's bars. */
  extras?: ((box: Box) => ReadonlyArray<Part>) | undefined
  /** The part of the box the words fit in. Given the words' own size, a shape that narrows, such as a diamond, says how wide a line may run at that height. */
  inner?: ((box: Box, words?: Size) => Box) | undefined
  /** The box the shape takes to hold words that take `words` in a plain box, in a flow that reads across when `across`. */
  grow?: ((words: Size, across?: boolean) => Size) | undefined
  /** The size the shape is always drawn at, centered in its box, for one that holds no words, such as a start dot. */
  fixed?: Size | undefined
  /** How far inside the drawn box the outline is at a side, `t` along that side from its middle. */
  inset?: ((width: number, height: number, side: Side, t: number) => number) | undefined
  /** False for a shape that holds no words. */
  words?: boolean | undefined
  /** The room kept between the inner box and the words at each side. 10 when left out; 0 for a shape whose inner box is already the words' own. */
  pad?: number | undefined
}>

// ---------------------------------------------------------------------------------------------- drawing

const PAD_X = 18
const PAD_Y = 12

/** The least a press target takes across and down. */
const TARGET = 24

const right = (box: Box): number => box.x + box.width
const bottom = (box: Box): number => box.y + box.height
const cx = (box: Box): number => box.x + box.width / 2
const cy = (box: Box): number => box.y + box.height / 2

const inset = (box: Box, left: number, top: number, rightBy = left, bottomBy = top): Box => ({
  x: box.x + left,
  y: box.y + top,
  width: Math.max(0, box.width - left - rightBy),
  height: Math.max(0, box.height - top - bottomBy)
})

const centered = (box: Box, size: Size): Box => ({
  x: cx(box) - size.width / 2,
  y: cy(box) - size.height / 2,
  width: size.width,
  height: size.height
})

const polygon = (points: ReadonlyArray<readonly [number, number]>): MarkShape => Mark.Path.polygon(points.map(([x, y]) => ({ x, y })))

const rect = (box: Box, radius = 0): MarkShape => ({ type: "box", ...box, ...(radius === 0 ? {} : { radius }) })

const circle = (x: number, y: number, radius: number): MarkShape => ({ type: "ellipse", cx: x, cy: y, rx: radius, ry: radius })

const line = (shape: MarkShape): Part => ({ shape, paint: "line" })

/** The cubic curves of an SVG arc from one point to another, as the SVG spec turns its endpoints into a center. */
export const arcTo = (x1: number, y1: number, rxIn: number, ryIn: number, large: boolean, sweep: boolean, x2: number, y2: number): ReadonlyArray<Segment> => {
  if ((x1 === x2 && y1 === y2) || rxIn === 0 || ryIn === 0) return [["L", x2, y2]]
  let rx = Math.abs(rxIn)
  let ry = Math.abs(ryIn)
  const hx = (x1 - x2) / 2
  const hy = (y1 - y2) / 2
  const lambda = (hx * hx) / (rx * rx) + (hy * hy) / (ry * ry)
  if (lambda > 1) {
    rx *= Math.sqrt(lambda)
    ry *= Math.sqrt(lambda)
  }
  const numerator = rx * rx * ry * ry - rx * rx * hy * hy - ry * ry * hx * hx
  const denominator = rx * rx * hy * hy + ry * ry * hx * hx
  const coef = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, numerator / denominator))
  const ccx = (coef * rx * hy) / ry + (x1 + x2) / 2
  const ccy = (-coef * ry * hx) / rx + (y1 + y2) / 2
  const angle = (ux: number, uy: number, vx: number, vy: number): number => {
    const dot = ux * vx + uy * vy
    const length = Math.hypot(ux, uy) * Math.hypot(vx, vy)
    const value = Math.acos(Math.max(-1, Math.min(1, dot / length)))
    return ux * vy - uy * vx < 0 ? -value : value
  }
  const t1 = angle(1, 0, (hx - (ccx - (x1 + x2) / 2)) / rx, (hy - (ccy - (y1 + y2) / 2)) / ry)
  let delta = angle((hx - (ccx - (x1 + x2) / 2)) / rx, (hy - (ccy - (y1 + y2) / 2)) / ry, (-hx - (ccx - (x1 + x2) / 2)) / rx, (-hy - (ccy - (y1 + y2) / 2)) / ry)
  if (!sweep && delta > 0) delta -= Math.PI * 2
  if (sweep && delta < 0) delta += Math.PI * 2
  const pieces = Math.max(1, Math.ceil(Math.abs(delta) / (Math.PI / 2) - 1e-9))
  const step = delta / pieces
  const k = (4 / 3) * Math.tan(step / 4)
  const out: Array<Segment> = []
  for (let index = 0; index < pieces; index++) {
    const a = t1 + step * index
    const b = a + step
    const p0x = ccx + rx * Math.cos(a)
    const p0y = ccy + ry * Math.sin(a)
    const p3x = index === pieces - 1 ? x2 : ccx + rx * Math.cos(b)
    const p3y = index === pieces - 1 ? y2 : ccy + ry * Math.sin(b)
    out.push(["C", p0x - k * rx * Math.sin(a), p0y + k * ry * Math.cos(a), p3x + k * rx * Math.sin(b), p3y - k * ry * Math.cos(b), p3x, p3y])
  }
  return out
}

/** A path drawn by a pen that keeps its place, as an SVG path's own commands do. */
const pen = () => {
  const segments: Array<Segment> = []
  let x = 0
  let y = 0
  let lastQ: Point | undefined
  const api = {
    M: (nx: number, ny: number) => {
      segments.push(["M", nx, ny])
      x = nx
      y = ny
      lastQ = undefined
      return api
    },
    L: (nx: number, ny: number) => {
      segments.push(["L", nx, ny])
      x = nx
      y = ny
      lastQ = undefined
      return api
    },
    H: (nx: number) => api.L(nx, y),
    V: (ny: number) => api.L(x, ny),
    /** A quadratic curve, written as the cubic that draws it. */
    Q: (qx: number, qy: number, nx: number, ny: number) => {
      segments.push(["C", x + ((qx - x) * 2) / 3, y + ((qy - y) * 2) / 3, nx + ((qx - nx) * 2) / 3, ny + ((qy - ny) * 2) / 3, nx, ny])
      x = nx
      y = ny
      lastQ = { x: qx, y: qy }
      return api
    },
    /** A quadratic curve whose control point mirrors the last one's. */
    T: (nx: number, ny: number) => {
      const qx = lastQ === undefined ? x : 2 * x - lastQ.x
      const qy = lastQ === undefined ? y : 2 * y - lastQ.y
      return api.Q(qx, qy, nx, ny)
    },
    A: (rx: number, ry: number, large: boolean, sweep: boolean, nx: number, ny: number) => {
      segments.push(...arcTo(x, y, rx, ry, large, sweep, nx, ny))
      x = nx
      y = ny
      lastQ = undefined
      return api
    },
    Z: () => {
      segments.push(["Z"])
      lastQ = undefined
      return api
    },
    done: (): MarkShape => ({ type: "path", segments })
  }
  return api
}

// ---------------------------------------------------------------------------------------------- insets

/** How far an ellipse's outline has fallen away from its box, `t` from the middle of a side `half` long. */
const bulge = (t: number, half: number, depth: number): number => {
  const k = Math.min(1, Math.abs(t) / Math.max(half, 1e-9))
  return depth * (1 - Math.sqrt(1 - k * k))
}

const roundInset = (w: number, h: number, side: Side, t: number): number => (side % 2 === 1 ? bulge(t, h / 2, w / 2) : bulge(t, w / 2, h / 2))

const lidOf = (width: number): number => Math.min(12, Math.max(6, width / 14))

const capInset = (w: number, _h: number, side: Side, t: number): number => (side % 2 === 1 ? 0 : bulge(t, w / 2, lidOf(w)))

const leanInset = (_w: number, h: number, side: Side): number => (side % 2 === 1 ? h / 8 : 0)

// ---------------------------------------------------------------------------------------------- sizes

/** Pele's sizes are of its words alone; ours are of a plain box around them. These turn one into the other. */
const wordsOf = (size: Size): Size => ({ width: Math.max(0, size.width - 2 * PAD_X), height: Math.max(0, size.height - 2 * PAD_Y) })

const wider = (by: number) => (size: Size): Size => ({ width: size.width + by, height: size.height })

const taller = (by: number, least = 0) => (size: Size): Size => ({ width: Math.max(size.width, least), height: size.height + by })

/** A shape as tall as its words, wider by a part of its height. */
const widerByHeight = (part: number, extra = 0) => (size: Size): Size => ({ width: size.width + size.height * part + extra, height: size.height })

const triangleSize = (size: Size): Size => {
  const words = wordsOf(size)
  const width = Math.max(1.6 * words.width + 40, 80)
  const height = (words.height + 10) / Math.max(0.2, 1 - (words.width + 8) / width)
  return { width, height }
}

/**
 * How wide a triangle's words may run when they take `height` and sit 10 off its base: the triangle's width
 * where they end, so a box of them has its corners on the outline, as a diamond's does. `triangleSize` grows a
 * triangle 4 wider than its words each side there.
 */
const triangleRoom = (box: Box, height: number): number => Math.max(0, box.width * (1 - (10 + height) / box.height))

/**
 * The room for words in a circle or an ellipse `w` by `h` centered in the box: a box whose corners touch the
 * outline, at the words' height when it's known, else the square inside it.
 */
const roundRoom = (w: number, h: number, box: Box, words: Size | undefined): Box => {
  const height = Math.min(h * 0.9, words?.height ?? h * Math.SQRT1_2)
  const width = w * Math.sqrt(Math.max(0, 1 - (height / h) ** 2)) - 2
  return centered(box, { width: Math.max(0, width), height })
}

/**
 * How far a line across a closed ring may run each way from `x`, at any height from `top` to `bottom`, before it
 * meets the ring: the least distance from `x` of the ring's edges in that band. A box that wide each way and that
 * tall, around `x`, has its corners on the ring, for a ring around `x` that reaches across the band.
 */
const bandRoom = (ring: ReadonlyArray<Point>, x: number, top: number, bottom: number): number =>
  ring.reduce((least, a, at) => {
    const b = ring[(at + 1) % ring.length] ?? a
    const [high, low] = a.y <= b.y ? [a, b] : [b, a]
    if (high.y > bottom || low.y < top) return least
    // The edge cut to the band, and how near it comes to `x`: at one of its ends, or nowhere if it crosses `x`.
    const across = (y: number): number => high.x + ((low.x - high.x) * (y - high.y)) / (low.y - high.y)
    const [from, to] = low.y === high.y ? [a.x, b.x] : [across(Math.max(top, high.y)), across(Math.min(bottom, low.y))]
    return Math.min(least, (from - x) * (to - x) <= 0 ? 0 : Math.min(Math.abs(from - x), Math.abs(to - x)))
  }, Infinity)

/** A bang's outline as its points: 14 spikes out to its box's ellipse, and between them as many dips 0.82 of the way. */
const bangPoints = (box: Box): ReadonlyArray<Point> =>
  Array.from({ length: 28 }, (_, index) => {
    const angle = (Math.PI * index) / 14 - Math.PI / 2
    const k = index % 2 === 0 ? 1 : 0.82
    return { x: cx(box) + Math.cos(angle) * (box.width / 2) * k, y: cy(box) + Math.sin(angle) * (box.height / 2) * k }
  })

/** A bang in a box 1 by 1, whose room for a line is a share of any bang's width. */
const BANG = bangPoints({ x: 0, y: 0, width: 1, height: 1 })

/** The most of a bang's height its words take, with the 10 kept over and under them: past it, the dips second from its middle reach a line, at 0.51 of its width. */
const BANG_BAND = 0.62

/**
 * A cloud in a box 1 by 1: four puffs over a flat bottom, as its drawing at 132 by 66 had them, taken to the box
 * its curves and their control points take. A cloud is this one stretched to its box, so all of it stays inside.
 */
const CLOUD: ReadonlyArray<Segment> = [
  ["M", 0.1732, 0.9711],
  ["C", 0.1002, 1, 0.0292, 0.9064, 0.0146, 0.762],
  ["C", 0, 0.6176, 0.0474, 0.4771, 0.1204, 0.4482],
  ["C", 0.0981, 0.2977, 0.1399, 0.141, 0.2211, 0.0705],
  ["C", 0.3023, 0, 0.4013, 0.0344, 0.4598, 0.1535],
  ["C", 0.5052, 0.0556, 0.5839, 0.0118, 0.658, 0.0434],
  ["C", 0.7321, 0.0749, 0.7864, 0.1753, 0.7947, 0.2961],
  ["C", 0.889, 0.2718, 0.9754, 0.4031, 0.9877, 0.5895],
  ["C", 1, 0.7759, 0.9336, 0.9468, 0.8393, 0.9711],
  ["Z"]
]

/** The cloud 1 by 1 as points, each curve taken at 16. Each puff bulges out past its points, so room read from them is in the cloud. */
const CLOUD_RING: ReadonlyArray<Point> = CLOUD.reduce<ReadonlyArray<Point>>((points, segment) => {
  switch (segment[0]) {
    case "M":
    case "L":
      return [...points, { x: segment[1], y: segment[2] }]
    case "C": {
      // Each curve starts where the last point ends, since its own last is its end.
      const from = points[points.length - 1] ?? { x: 0, y: 0 }
      const [, x1, y1, x2, y2, x3, y3] = segment
      return [...points, ...Array.from({ length: 16 }, (_, step): Point => {
        const t = (step + 1) / 16
        const u = 1 - t
        return { x: u * u * u * from.x + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3, y: u * u * u * from.y + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3 }
      })]
    }
    case "Z":
      return points
  }
}, [])

/** Where a cloud's words are centred down it, under its puffs, and the most of its height they take, with the 10 kept over and under them. Past it, the dips between its puffs reach a line. */
const CLOUD_WORDS = { middle: 0.6, band: 0.55 } as const

/**
 * A cloud's height for its width as its drawing has it, 66 for 132, and the most a cloud is stretched down past that:
 * twice, so it is at most as tall as it is wide. Stretched further, its puffs read as a tooth's, so a label that
 * needs more height takes a wider cloud.
 */
const CLOUD_SHAPE = { aspect: 66 / 132, stretch: 2 } as const

/** How wide a line may run, as a share of a cloud's width, in a band `band` of its height high around its words' middle. */
const cloudShare = (band: number): number => 2 * bandRoom(CLOUD_RING, 0.5, CLOUD_WORDS.middle - band / 2, CLOUD_WORDS.middle + band / 2)

/** The box a wave-bottomed document's words take, above its wave. */
const waveInner = (box: Box): Box => inset(box, 0, 0, 0, 10)

/** A document's outline: flat on top, its bottom a wave. */
const wave = (box: Box): MarkShape => {
  const q = box.width / 4
  const base = bottom(box) - 10
  return pen().M(box.x, box.y).H(right(box)).V(base).Q(right(box) - q, base - 12, right(box) - 2 * q, base).T(box.x, base).Z().done()
}

/** A curly brace on a side of a box, facing out to the left (-1) or the right (1). */
const brace = (x: number, box: Box, dir: number): MarkShape => {
  const top = box.y
  const k = 6 * dir
  const middle = cy(box)
  return pen()
    .M(x, top)
    .Q(x + k, top, x + k, top + 6)
    .V(middle - 6)
    .Q(x + k, middle, x + 2 * k, middle)
    .Q(x + k, middle, x + k, middle + 6)
    .V(bottom(box) - 6)
    .Q(x + k, bottom(box), x, bottom(box))
    .done()
}

// ---------------------------------------------------------------------------------------------- the shapes

const RADIUS = 5

type Def = Omit<Outline, "name">

/** A shape drawn at one size, centered in whatever box it's given, holding no words. */
const fixedShape = (size: Size, def: Omit<Def, "fixed" | "grow" | "words">): Def => ({
  ...def,
  fixed: size,
  words: false,
  grow: () => ({ width: Math.max(TARGET, size.width), height: Math.max(TARGET, size.height) }),
  outline: (box) => def.outline(centered(box, size)),
  ...(def.behind === undefined ? {} : { behind: (box: Box) => def.behind?.(centered(box, size)) ?? [] }),
  ...(def.extras === undefined ? {} : { extras: (box: Box) => def.extras?.(centered(box, size)) ?? [] })
})

const RECT_DEF: Def = { outline: (box) => rect(box, RADIUS) }

const DEFS: Record<string, Def> = {
  rect: RECT_DEF,
  rounded: { outline: (box) => rect(box, Math.min(12, box.height / 2)) },
  stadium: {
    outline: (box) => rect(box, box.height / 2),
    inner: (box) => inset(box, box.height / 4, 0),
    grow: (size) => ({ width: size.width + size.height * 0.5 - 8, height: size.height }),
    inset: (_w, h, side, t) => (side % 2 === 1 ? bulge(t, h / 2, h / 2) : 0)
  },
  "fr-rect": {
    outline: (box) => rect(box, RADIUS),
    extras: (box) => [line(pen().M(box.x + 8, box.y).V(bottom(box)).M(right(box) - 8, box.y).V(bottom(box)).done())],
    inner: (box) => inset(box, 8, 0),
    grow: wider(16)
  },
  cyl: {
    outline: (box) => {
      const ry = lidOf(box.width)
      const top = box.y + ry
      const end = bottom(box) - ry
      return pen().M(box.x, top).A(box.width / 2, ry, false, true, right(box), top).V(end).A(box.width / 2, ry, false, true, box.x, end).Z().done()
    },
    extras: (box) => {
      const ry = lidOf(box.width)
      return [line(pen().M(box.x, box.y + ry).A(box.width / 2, ry, false, false, right(box), box.y + ry).done())]
    },
    inner: (box) => inset(box, 0, lidOf(box.width) * 2, 0, lidOf(box.width)),
    grow: (size) => {
      const width = Math.max(size.width, 56)
      return { width, height: size.height + 2 * lidOf(width) }
    },
    inset: capInset
  },
  datastore: {
    outline: (box) => rect(box),
    paint: "fill",
    extras: (box) => [line(pen().M(box.x, box.y).H(right(box)).M(box.x, bottom(box)).H(right(box)).done())]
  },
  folder: {
    outline: (box) => {
      const tab = Math.min(box.width * 0.4, 48)
      return pen().M(box.x, box.y).H(box.x + tab).L(box.x + tab + 8, box.y + 8).H(right(box)).V(bottom(box)).H(box.x).Z().done()
    },
    inner: (box) => inset(box, 0, 8, 0, 0),
    grow: taller(8, 64)
  },
  bucket: {
    outline: (box) => {
      const ry = 5
      const taper = box.height / 6
      const half = box.width / 2
      return pen()
        .M(box.x, box.y + ry)
        .A(half, ry, false, true, right(box), box.y + ry)
        .L(right(box) - taper, bottom(box) - ry)
        .A(half - taper, ry, false, true, box.x + taper, bottom(box) - ry)
        .Z()
        .done()
    },
    extras: (box) => [line(pen().M(box.x, box.y + 5).A(box.width / 2, 5, false, false, right(box), box.y + 5).done())],
    inner: (box) => inset(box, box.height / 6, 10, box.height / 6, 4),
    grow: (size) => ({ width: size.width + 20, height: size.height + 10 }),
    inset: (_w, h, side) => (side % 2 === 1 ? h / 12 : 0)
  },
  console: {
    outline: (box) => rect(box, RADIUS),
    extras: (box) => [
      line(pen().M(box.x, box.y + 12).H(right(box)).M(box.x + 7, box.y + 4).L(box.x + 10, box.y + 6.5).L(box.x + 7, box.y + 9).M(box.x + 13, box.y + 9).H(box.x + 17).done())
    ],
    inner: (box) => inset(box, 0, 12, 0, 0),
    grow: taller(12, 72)
  },
  browser: {
    outline: (box) => rect(box, RADIUS),
    extras: (box) => [
      line(pen().M(box.x, box.y + 12).H(right(box)).done()),
      ...[0, 1, 2].map((index) => line(circle(box.x + 8 + index * 7, box.y + 6, 1.5)))
    ],
    inner: (box) => inset(box, 0, 12, 0, 0),
    grow: taller(12, 72)
  },
  person: {
    outline: (box) => rect({ x: box.x, y: box.y + 26, width: box.width, height: Math.max(0, box.height - 26) }, 12),
    extras: (box) => [{ shape: circle(cx(box), box.y + 14, 13), paint: "outline" }],
    inner: (box) => inset(box, 0, 26, 0, 0),
    grow: taller(26, 56)
  },
  circle: {
    outline: (box) => circle(cx(box), cy(box), Math.min(box.width, box.height) / 2),
    pad: 0,
    inner: (box, words) => roundRoom(Math.min(box.width, box.height), Math.min(box.width, box.height), box, words),
    grow: (size) => {
      const words = wordsOf(size)
      const d = Math.max(Math.hypot(words.width, words.height) + 18, 44)
      return { width: d, height: d }
    },
    inset: roundInset
  },
  bang: {
    outline: (box) => polygon(bangPoints(box).map((point) => [point.x, point.y])),
    inner: (box, words) => {
      // As tall as the words, and as wide as the dips leave a line at every height the words take.
      const height = Math.min(box.height, words?.height ?? Math.max(0, box.height - 24))
      return centered(box, { width: 2 * bandRoom(bangPoints(box), cx(box), cy(box) - height / 2, cy(box) + height / 2), height })
    },
    grow: (size) => {
      // 24 taller, as before, or as tall as keeps its words off the dips past its middle three. Then 28 wider, or
      // as wide as their lines, with the 10 kept each side of them, need.
      const words = wordsOf(size)
      const height = Math.max(size.height + 24, (words.height + 10) / BANG_BAND)
      const band = (words.height + 10) / height
      const share = 2 * bandRoom(BANG, 0.5, 0.5 - band / 2, 0.5 + band / 2)
      return { width: Math.max(size.width + 28, (words.width + 20) / share), height }
    },
    inset: () => 3
  },
  cloud: {
    // The one cloud stretched to its box, so its curves and their control points stay in it.
    outline: (box) => {
      const x = (share: number): number => box.x + share * box.width
      const y = (share: number): number => box.y + share * box.height
      return {
        type: "path",
        segments: CLOUD.map((segment): Segment =>
          segment[0] === "C" ? ["C", x(segment[1]), y(segment[2]), x(segment[3]), y(segment[4]), x(segment[5]), y(segment[6])]
          : segment[0] === "Z" ? segment
          : [segment[0], x(segment[1]), y(segment[2])])
      }
    },
    inner: (box, words) => {
      // As tall as the words, under its puffs, and as wide as the cloud leaves a line at every height they take.
      const height = Math.min(box.height, words?.height ?? box.height / 2)
      const width = box.width * cloudShare(height / Math.max(box.height, 1e-9))
      return { x: cx(box) - width / 2, y: box.y + box.height * CLOUD_WORDS.middle - height / 2, width, height }
    },
    grow: (size) => {
      // 24 taller, as before, or as tall as keeps its words off the dips between its puffs. Then 32 wider, or as wide
      // as their lines, with the 10 kept each side of them, need, or as wide as keeps the cloud from stretching past
      // its shape.
      const words = wordsOf(size)
      const height = Math.max(size.height + 24, (words.height + 10) / CLOUD_WORDS.band)
      const width = Math.max(size.width + 32, (words.width + 20) / cloudShare((words.height + 10) / height), height / (CLOUD_SHAPE.aspect * CLOUD_SHAPE.stretch))
      return { width, height }
    },
    // Where the outline crosses the lines through the box's middle.
    inset: (w, h, side) => (side === 0 ? 0.09 * h : side === 1 ? 0.025 * w : side === 2 ? 0.029 * h : 0.064 * w)
  },
  diam: {
    pad: 0,
    outline: (box) => polygon([[cx(box), box.y], [right(box), cy(box)], [cx(box), bottom(box)], [box.x, cy(box)]]),
    inner: (box, words) => {
      // A box inside a diamond fits when its width's share of the diamond's and its height's sum to one.
      const height = Math.min(box.height * 0.8, words?.height ?? box.height / 2)
      const width = box.width * Math.max(0.2, 1 - height / box.height)
      return centered(box, { width, height })
    },
    grow: (size) => {
      const a = Math.max(0, size.width - 20)
      const b = Math.max(0, size.height - 16)
      return { width: a + 1.6 * b, height: a / 1.6 + b }
    },
    inset: (w, h, side, t) => (side % 2 === 1 ? (Math.abs(t) * w) / h : (Math.abs(t) * h) / w)
  },
  hex: {
    outline: (box) => {
      const m = box.height / 4
      return polygon([[box.x + m, box.y], [right(box) - m, box.y], [right(box), cy(box)], [right(box) - m, bottom(box)], [box.x + m, bottom(box)], [box.x, cy(box)]])
    },
    inner: (box) => inset(box, box.height / 4, 0),
    grow: widerByHeight(0.5),
    inset: (_w, _h, side, t) => (side % 2 === 1 ? Math.abs(t) / 2 : 0)
  },
  "lean-r": {
    outline: (box) => {
      const s = box.height / 4
      return polygon([[box.x + s, box.y], [right(box), box.y], [right(box) - s, bottom(box)], [box.x, bottom(box)]])
    },
    inner: (box) => inset(box, box.height / 4, 0),
    grow: widerByHeight(0.5),
    inset: leanInset
  },
  "lean-l": {
    outline: (box) => {
      const s = box.height / 4
      return polygon([[box.x, box.y], [right(box) - s, box.y], [right(box), bottom(box)], [box.x + s, bottom(box)]])
    },
    inner: (box) => inset(box, box.height / 4, 0),
    grow: widerByHeight(0.5),
    inset: leanInset
  },
  "trap-b": {
    outline: (box) => {
      const s = box.height / 4
      return polygon([[box.x + s, box.y], [right(box) - s, box.y], [right(box), bottom(box)], [box.x, bottom(box)]])
    },
    inner: (box) => inset(box, box.height / 4, 0),
    grow: widerByHeight(0.5),
    inset: leanInset
  },
  "trap-t": {
    outline: (box) => {
      const s = box.height / 4
      return polygon([[box.x, box.y], [right(box), box.y], [right(box) - s, bottom(box)], [box.x + s, bottom(box)]])
    },
    inner: (box) => inset(box, box.height / 4, 0),
    grow: widerByHeight(0.5),
    inset: leanInset
  },
  "dbl-circ": {
    outline: (box) => circle(cx(box), cy(box), Math.min(box.width, box.height) / 2),
    pad: 0,
    extras: (box) => [line(circle(cx(box), cy(box), Math.max(0, Math.min(box.width, box.height) / 2 - 5)))],
    inner: (box, words) => roundRoom(Math.min(box.width, box.height) - 10, Math.min(box.width, box.height) - 10, box, words),
    grow: (size) => {
      const words = wordsOf(size)
      const d = Math.max(Math.hypot(words.width, words.height) + 30, 54)
      return { width: d, height: d }
    },
    inset: roundInset
  },
  ellipse: {
    outline: (box) => ({ type: "ellipse", cx: cx(box), cy: cy(box), rx: box.width / 2, ry: box.height / 2 }),
    pad: 0,
    inner: (box, words) => roundRoom(box.width, box.height, box, words),
    grow: (size) => {
      const words = wordsOf(size)
      return { width: words.width * 1.3 + 2 * PAD_X + 12, height: words.height * 1.2 + 2 * PAD_Y + 8 }
    },
    inset: roundInset
  },
  text: {
    pad: 0,
    outline: (box) => rect(box),
    paint: "none",
    grow: (size) => ({ width: Math.max(TARGET, size.width - 28), height: Math.max(TARGET, size.height - 16) })
  },
  "notch-rect": {
    outline: (box) => polygon([[box.x + 10, box.y], [right(box), box.y], [right(box), bottom(box)], [box.x, bottom(box)], [box.x, box.y + 10]])
  },
  "lin-rect": {
    outline: (box) => rect(box, RADIUS),
    extras: (box) => [line(pen().M(box.x + 8, box.y).V(bottom(box)).done())],
    inner: (box) => inset(box, 8, 0, 0, 0),
    grow: wider(8)
  },
  // A solid dot, as Mermaid's stateStart fills it with the line's colour and Pele's state diagram draws it.
  "sm-circ": fixedShape({ width: 14, height: 14 }, {
    outline: (box) => circle(cx(box), cy(box), box.width / 2),
    paint: "solid",
    inset: roundInset
  }),
  "fr-circ": fixedShape({ width: 18, height: 18 }, {
    outline: (box) => circle(cx(box), cy(box), box.width / 2),
    extras: (box) => [{ shape: circle(cx(box), cy(box), box.width / 2 - 4), paint: "solid" }],
    inset: roundInset
  }),
  fork: {
    // The bar runs along the longer side of its box, so a flow across turns it upright.
    outline: (box) => {
      const isUpright = box.height > box.width
      const size = isUpright ? { width: 8, height: Math.max(8, box.height) } : { width: Math.max(8, box.width), height: 8 }
      return rect(centered(box, size), 2)
    },
    paint: "solid",
    words: false,
    grow: (_words, across) => (across === true ? { width: TARGET, height: 72 } : { width: 72, height: TARGET }),
    inset: (w, h, side) => (h > w ? (side % 2 === 1 ? (w - 8) / 2 : 0) : (side % 2 === 0 ? (h - 8) / 2 : 0))
  },
  hourglass: fixedShape({ width: 32, height: 40 }, {
    outline: (box) => polygon([[box.x, box.y], [right(box), box.y], [box.x, bottom(box)], [right(box), bottom(box)]]),
    inset: (w, _h, side) => (side % 2 === 1 ? w / 2 : 0)
  }),
  brace: {
    outline: (box) => rect(box),
    paint: "none",
    extras: (box) => [line(brace(box.x + 12, box, -1))],
    inner: (box) => inset(box, 12, 0, 0, 0),
    grow: wider(12)
  },
  "brace-r": {
    outline: (box) => rect(box),
    paint: "none",
    extras: (box) => [line(brace(right(box) - 12, box, 1))],
    inner: (box) => inset(box, 0, 0, 12, 0),
    grow: wider(12)
  },
  braces: {
    outline: (box) => rect(box),
    paint: "none",
    extras: (box) => [line(brace(box.x + 12, box, -1)), line(brace(right(box) - 12, box, 1))],
    inner: (box) => inset(box, 12, 0),
    grow: wider(24)
  },
  bolt: fixedShape({ width: 36, height: 56 }, {
    outline: (box) => {
      const w = box.width
      const h = box.height
      const x = cx(box)
      const y = cy(box)
      return polygon([
        [x + w * 0.15, y - h / 2], [x - w / 2, y + h * 0.08], [x - w * 0.05, y + h * 0.08],
        [x - w * 0.15, y + h / 2], [x + w / 2, y - h * 0.08], [x + w * 0.05, y - h * 0.08]
      ])
    },
    inset: (w, _h, side) => (side % 2 === 1 ? w / 4 : 0)
  }),
  doc: {
    outline: wave,
    inner: waveInner,
    grow: taller(10),
    inset: (_w, _h, side) => (side === 2 ? 10 : 0)
  },
  delay: {
    outline: (box) => {
      const r = box.height / 2
      return pen().M(box.x, box.y).H(right(box) - r).A(r, r, false, true, right(box) - r, bottom(box)).H(box.x).Z().done()
    },
    inner: (box) => inset(box, 0, 0, box.height / 4, 0),
    grow: widerByHeight(0.25)
  },
  "h-cyl": {
    outline: (box) => {
      const ry = box.height / 2
      const rx = Math.min(12, box.height / 4)
      const l = box.x + rx
      const r = right(box) - rx
      return pen().M(l, box.y).H(r).A(rx, ry, false, true, r, bottom(box)).H(l).A(rx, ry, false, true, l, box.y).Z().done()
    },
    extras: (box) => {
      const rx = Math.min(12, box.height / 4)
      const r = right(box) - rx
      return [line(pen().M(r, box.y).A(rx, box.height / 2, false, false, r, bottom(box)).done())]
    },
    inner: (box) => inset(box, Math.min(12, box.height / 4), 0, Math.min(12, box.height / 4) * 2, 0),
    grow: (size) => ({ width: size.width + 2 * Math.min(12, size.height / 4), height: size.height }),
    inset: (_w, h, side, t) => (side % 2 === 1 ? bulge(t, h / 2, Math.min(12, h / 4)) : 0)
  },
  "lin-cyl": {
    outline: (box) => {
      const ry = lidOf(box.width)
      const top = box.y + ry
      const end = bottom(box) - ry
      return pen().M(box.x, top).A(box.width / 2, ry, false, true, right(box), top).V(end).A(box.width / 2, ry, false, true, box.x, end).Z().done()
    },
    extras: (box) => {
      const ry = lidOf(box.width)
      const arc = (y: number) => pen().M(box.x, y).A(box.width / 2, ry, false, false, right(box), y).done()
      return [line(arc(box.y + ry)), line(arc(box.y + ry + 8))]
    },
    inner: (box) => inset(box, 0, lidOf(box.width) * 2 + 8, 0, lidOf(box.width)),
    grow: (size) => {
      const width = Math.max(size.width, 56)
      return { width, height: size.height + 2 * lidOf(width) + 8 }
    },
    inset: capInset
  },
  "curv-trap": {
    outline: (box) => {
      const k = box.height * 0.3
      return pen().M(box.x + k, box.y).H(right(box) - k).A(k, box.height / 2, false, true, right(box) - k, bottom(box)).H(box.x + k).L(box.x, cy(box)).Z().done()
    },
    inner: (box) => inset(box, box.height * 0.3, 0),
    grow: widerByHeight(0.6)
  },
  "div-rect": {
    outline: (box) => rect(box, RADIUS),
    extras: (box) => [line(pen().M(box.x, box.y + 8).H(right(box)).done())],
    inner: (box) => inset(box, 0, 8, 0, 0),
    grow: taller(8)
  },
  tri: {
    pad: 0,
    outline: (box) => polygon([[cx(box), box.y], [right(box), bottom(box)], [box.x, bottom(box)]]),
    inner: (box, words) => {
      // As tall as the words, over the base, and as wide as the triangle is where they end.
      const height = Math.min(Math.max(0, box.height - 10), words?.height ?? box.height / 3)
      const width = triangleRoom(box, height)
      return { x: cx(box) - width / 2, y: bottom(box) - 10 - height, width, height }
    },
    grow: triangleSize,
    inset: (w, _h, side) => (side % 2 === 1 ? w / 4 : 0)
  },
  "win-pane": {
    outline: (box) => rect(box, RADIUS),
    extras: (box) => [line(pen().M(box.x + 8, box.y).V(bottom(box)).M(box.x, box.y + 8).H(right(box)).done())],
    inner: (box) => inset(box, 8, 8, 0, 0),
    grow: (size) => ({ width: size.width + 8, height: size.height + 8 })
  },
  "f-circ": fixedShape({ width: 14, height: 14 }, {
    outline: (box) => circle(cx(box), cy(box), box.width / 2),
    paint: "solid",
    inset: roundInset
  }),
  "notch-pent": {
    outline: (box) => polygon([[box.x + 10, box.y], [right(box) - 10, box.y], [right(box), box.y + 10], [right(box), bottom(box)], [box.x, bottom(box)], [box.x, box.y + 10]])
  },
  "flip-tri": {
    pad: 0,
    outline: (box) => polygon([[box.x, box.y], [right(box), box.y], [cx(box), bottom(box)]]),
    inner: (box, words) => {
      // As tall as the words, under the base at the top, and as wide as the triangle is where they end.
      const height = Math.min(Math.max(0, box.height - 10), words?.height ?? box.height / 3)
      const width = triangleRoom(box, height)
      return { x: cx(box) - width / 2, y: box.y + 10, width, height }
    },
    grow: triangleSize,
    inset: (w, _h, side) => (side % 2 === 1 ? w / 4 : 0)
  },
  "sl-rect": {
    outline: (box) => polygon([[box.x, box.y + 10], [right(box), box.y], [right(box), bottom(box)], [box.x, bottom(box)]]),
    inner: (box) => inset(box, 0, 10, 0, 0),
    grow: taller(10),
    inset: (_w, _h, side) => (side === 0 ? 5 : 0)
  },
  docs: {
    outline: (box) => wave({ x: box.x, y: box.y + 8, width: box.width - 8, height: box.height - 8 }),
    behind: (box) => [
      wave({ x: box.x + 8, y: box.y, width: box.width - 8, height: box.height - 8 }),
      wave({ x: box.x + 4, y: box.y + 4, width: box.width - 8, height: box.height - 8 })
    ],
    inner: (box) => ({ x: box.x, y: box.y + 8, width: box.width - 8, height: Math.max(0, box.height - 18) }),
    grow: (size) => ({ width: size.width + 8, height: size.height + 18 }),
    inset: (_w, _h, side) => (side === 2 ? 10 : 0)
  },
  "st-rect": {
    outline: (box) => rect({ x: box.x, y: box.y + 8, width: box.width - 8, height: box.height - 8 }, RADIUS),
    behind: (box) => [
      rect({ x: box.x + 8, y: box.y, width: box.width - 8, height: box.height - 8 }, RADIUS),
      rect({ x: box.x + 4, y: box.y + 4, width: box.width - 8, height: box.height - 8 }, RADIUS)
    ],
    inner: (box) => ({ x: box.x, y: box.y + 8, width: box.width - 8, height: box.height - 8 }),
    grow: (size) => ({ width: size.width + 8, height: size.height + 8 })
  },
  "bow-rect": {
    outline: (box) => {
      const k = box.height * 0.2
      const half = box.height / 2
      return pen().M(box.x + k, box.y).H(right(box)).A(k, half, false, false, right(box), bottom(box)).H(box.x + k).A(k, half, false, true, box.x + k, box.y).Z().done()
    },
    inner: (box) => inset(box, box.height * 0.2, 0, box.height * 0.2, 0),
    grow: widerByHeight(0.4),
    inset: (_w, h, side) => (side === 1 ? h * 0.2 : 0)
  },
  "cross-circ": fixedShape({ width: 44, height: 44 }, {
    outline: (box) => circle(cx(box), cy(box), box.width / 2),
    extras: (box) => {
      const k = (box.width / 2) * Math.SQRT1_2
      const x = cx(box)
      const y = cy(box)
      return [line(pen().M(x - k, y - k).L(x + k, y + k).M(x + k, y - k).L(x - k, y + k).done())]
    },
    inset: roundInset
  }),
  "tag-doc": {
    outline: wave,
    extras: (box) => [line(pen().M(right(box) - 12, bottom(box) - 14).L(right(box), bottom(box) - 26).done())],
    inner: waveInner,
    grow: taller(10),
    inset: (_w, _h, side) => (side === 2 ? 10 : 0)
  },
  "tag-rect": {
    outline: (box) => rect(box, RADIUS),
    extras: (box) => [line(pen().M(right(box) - 12, bottom(box)).L(right(box), bottom(box) - 12).done())]
  },
  flag: {
    outline: (box) => {
      const q = box.width / 4
      const top = box.y + 8
      const end = bottom(box) - 8
      return pen().M(box.x, top).Q(box.x + q, top - 10, box.x + 2 * q, top).T(right(box), top).V(end).Q(right(box) - q, end + 10, right(box) - 2 * q, end).T(box.x, end).Z().done()
    },
    inner: (box) => inset(box, 0, 8),
    grow: taller(16),
    inset: (_w, _h, side) => (side % 2 === 1 ? 0 : 8)
  },
  odd: {
    outline: (box) => polygon([[box.x, box.y], [right(box), box.y], [right(box), bottom(box)], [box.x, bottom(box)], [box.x + box.height / 4, cy(box)]]),
    inner: (box) => inset(box, box.height / 4, 0, 0, 0),
    grow: widerByHeight(0.25),
    inset: (_w, h, side) => (side === 3 ? h / 4 : 0)
  },
  "lin-doc": {
    outline: wave,
    extras: (box) => [line(pen().M(box.x + 8, box.y).V(bottom(box) - 6).done())],
    inner: (box) => inset(waveInner(box), 8, 0, 0, 0),
    grow: (size) => ({ width: size.width + 8, height: size.height + 10 }),
    inset: (_w, _h, side) => (side === 2 ? 10 : 0)
  },
  collapsedGroup: {
    outline: (box) => rect({ x: box.x, y: box.y, width: box.width, height: Math.max(0, box.height - 4) }, RADIUS),
    behind: (box) => [rect({ x: box.x + 6, y: box.y + 8, width: Math.max(0, box.width - 12), height: Math.max(0, box.height - 8) }, RADIUS)],
    inner: (box) => inset(box, 0, 0, 0, 4),
    grow: (size) => ({ width: size.width + 8, height: size.height + 8 })
  },
  choice: fixedShape({ width: 28, height: 28 }, {
    outline: (box) => polygon([[cx(box), box.y], [right(box), cy(box)], [cx(box), bottom(box)], [box.x, cy(box)]]),
    inset: (w, h, side, t) => (side % 2 === 1 ? (Math.abs(t) * w) / h : (Math.abs(t) * h) / w)
  }),
  note: {
    outline: (box) => polygon([[box.x, box.y], [right(box) - 10, box.y], [right(box), box.y + 10], [right(box), bottom(box)], [box.x, bottom(box)]]),
    extras: (box) => [line(pen().M(right(box) - 10, box.y).V(box.y + 10).H(right(box)).done())]
  },
  state: { outline: (box) => rect(box, Math.min(12, box.height / 2)) }
}

/**
 * Mermaid's documented shapes, each with its short name first and then the names it also answers to, as
 * Mermaid's docs list them; then the graph family's own.
 */
export const NAMES: ReadonlyArray<ReadonlyArray<string>> = [
  ["rect", "proc", "process", "rectangle", "squareRect", "square"],
  ["rounded", "event", "roundedRect", "round"],
  ["stadium", "terminal", "pill"],
  ["fr-rect", "subprocess", "subproc", "framed-rectangle", "subroutine"],
  ["cyl", "db", "database", "cylinder"],
  ["datastore", "data-store"],
  ["folder", "directory"],
  ["bucket"],
  ["console"],
  ["browser"],
  ["person"],
  ["circle", "circ"],
  ["bang"],
  ["cloud"],
  ["diam", "decision", "diamond", "question"],
  ["hex", "hexagon", "prepare"],
  ["lean-r", "lean-right", "in-out", "lean_right"],
  ["lean-l", "lean-left", "out-in", "lean_left"],
  ["trap-b", "priority", "trapezoid-bottom", "trapezoid"],
  ["trap-t", "manual", "trapezoid-top", "inv-trapezoid", "inv_trapezoid"],
  ["dbl-circ", "double-circle", "doublecircle"],
  ["text"],
  ["notch-rect", "card", "notched-rectangle"],
  ["lin-rect", "lined-rectangle", "lined-process", "lin-proc", "shaded-process"],
  ["sm-circ", "start", "small-circle", "stateStart"],
  ["fr-circ", "stop", "framed-circle", "stateEnd"],
  ["fork", "join", "forkJoin"],
  ["hourglass", "collate"],
  ["brace", "comment", "brace-l"],
  ["brace-r"],
  ["braces"],
  ["bolt", "com-link", "lightning-bolt"],
  ["doc", "document"],
  ["delay", "half-rounded-rectangle"],
  ["h-cyl", "das", "horizontal-cylinder"],
  ["lin-cyl", "disk", "lined-cylinder"],
  ["curv-trap", "curved-trapezoid", "display"],
  ["div-rect", "div-proc", "divided-rectangle", "divided-process"],
  ["tri", "extract", "triangle"],
  ["win-pane", "internal-storage", "window-pane"],
  ["f-circ", "junction", "filled-circle"],
  ["notch-pent", "loop-limit", "notched-pentagon"],
  ["flip-tri", "manual-file", "flipped-triangle"],
  ["sl-rect", "manual-input", "sloped-rectangle"],
  ["docs", "documents", "st-doc", "stacked-document"],
  ["st-rect", "procs", "processes", "stacked-rectangle"],
  ["bow-rect", "stored-data", "bow-tie-rectangle"],
  ["cross-circ", "summary", "crossed-circle"],
  ["tag-doc", "tagged-document"],
  ["tag-rect", "tagged-rectangle", "tag-proc", "tagged-process"],
  ["flag", "paper-tape"],
  ["odd", "rect_left_inv_arrow"],
  ["lin-doc", "lined-document"],
  ["ellipse"],
  ["collapsedGroup"],
  ["choice"],
  ["note"],
  ["state"]
]

/** How many of the names are Mermaid's documented flowchart shapes. */
export const DOCUMENTED = 53

/** Every shape by its short name. */
export const OUTLINES: Readonly<Record<string, Outline>> = Object.fromEntries(
  NAMES.map((names): readonly [string, Outline] => {
    const name = names[0] ?? "rect"
    return [name, { name, ...(DEFS[name] ?? RECT_DEF) }]
  })
)

/** Every other name a shape answers to, by the short name it's kept under. */
export const ALIASES: Readonly<Record<string, string>> = Object.fromEntries(
  NAMES.flatMap((names) => names.slice(1).map((alias) => [alias, names[0] ?? "rect"] as const))
)

const BY_NAME = new Map<string, Outline>([
  ...Object.entries(OUTLINES),
  ...Object.entries(ALIASES).flatMap(([alias, name]) => {
    const found = OUTLINES[name]
    return found === undefined ? [] : [[alias, found] as const]
  })
])

/** The plain box: what a node with no shape is drawn in. */
export const DEFAULT: Outline = OUTLINES["rect"] ?? { name: "rect", ...RECT_DEF }

/** The shape a name gives, or the plain box when there's none by that name. */
export const of = (name: string | undefined): Outline => (name === undefined ? DEFAULT : (BY_NAME.get(name) ?? DEFAULT))

/** Whether the name is a shape's. */
export const has = (name: string): boolean => BY_NAME.has(name)

/** The short name of the shape a name gives. */
export const nameOf = (name: string): string | undefined => BY_NAME.get(name)?.name

export const outline = (shape: Outline, box: Box): MarkShape => shape.outline(box)

export const inner = (shape: Outline, box: Box, words?: Size): Box => shape.inner?.(box, words) ?? box

export const extras = (shape: Outline, box: Box): ReadonlyArray<Part> => shape.extras?.(box) ?? []

export const behind = (shape: Outline, box: Box): ReadonlyArray<MarkShape> => shape.behind?.(box) ?? []

/** The room kept between a shape's inner box and its words, at each side. */
export const padOf = (shape: Outline, fallback = 10): number => shape.pad ?? fallback

/**
 * The names Mermaid takes in `@{ shape: ... }`: its documented shapes' names, and the few it takes without
 * documenting them. A name in capitals or with an underscore it never takes there.
 */
export const MERMAID: ReadonlySet<string> = new Set([
  ...NAMES.slice(0, DOCUMENTED).flat(),
  "state", "choice", "note", "composite", "icon", "anchor"
].filter((name) => name === name.toLowerCase() && !name.includes("_") && name !== "square" && name !== "round"))

/** Whether the shape holds words. */
export const holdsWords = (shape: Outline): boolean => shape.words !== false

/**
 * The box a node of the shape takes to hold words that take `words` in a plain box. In a flow that reads
 * across, a fork's bar stands upright.
 */
export const grow = (shape: Outline, words: Size, across = false): Size => {
  const grown = shape.grow?.(words, across) ?? words
  return { width: Math.max(1, grown.width), height: Math.max(1, grown.height) }
}

/**
 * How far inside a node's box its outline is at a side, `t` along that side from its middle: where a line
 * to the node ends, so its arrow touches the outline.
 */
export const insetAt = (shape: Outline, box: Box, side: Side, t: number): number => {
  const drawn = shape.fixed === undefined ? box : { width: shape.fixed.width, height: shape.fixed.height }
  const offset = side % 2 === 0 ? (box.height - drawn.height) / 2 : (box.width - drawn.width) / 2
  return Math.max(0, offset + (shape.inset?.(drawn.width, drawn.height, side, t) ?? 0))
}
