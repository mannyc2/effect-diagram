/**
 * Quadrant chart, the drawing: four tiles a grid unit apart, each named at its top, bottom or middle where no dot is;
 * each axis's two ends beside it (across above the plot when there are no points); each point a dot placed by its two
 * values, its label at the first spot round it that covers the fewest words, then the fewest dots, on a halo as far as
 * a dot reaches under it. The names keep clear of labels and dots. The chart is `width` by `height` (Mermaid's 500 by
 * 500) and shrinks to its room keeping the plot's shape; dots shrink with it, words keep their size.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as Chart from "@effect-diagram/core/kit/Chart"
import * as D from "@effect-diagram/core/kit/Draw"
import * as S from "@effect-diagram/core/kit/Sheet"
import * as Part from "@effect-diagram/doc/Part"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Record from "effect/Record"
import type { Point, QuadrantChart, Style } from "./model.ts"

/** Mermaid's quadrant-1 to quadrant-4: the tile across and down, and what a reader hears it called. */
const TILES = [
  { q: "topRight", across: 1, down: 0, said: "top right" },
  { q: "topLeft", across: 0, down: 0, said: "top left" },
  { q: "bottomLeft", across: 0, down: 1, said: "bottom left" },
  { q: "bottomRight", across: 1, down: 1, said: "bottom right" }
] as const

/** The names of the four, in Mermaid's order. */
export const QUADRANTS = /*#__PURE__*/ Array.map(TILES, (t) => t.q)

const collections = [{ key: "points", id: "label" }] as const

const said = (p: Point) => {
  const at = Array.findFirst(TILES, (t) => t.across === (p.x >= 0.5 ? 1 : 0) && t.down === (p.y >= 0.5 ? 0 : 1))
  const values = `${Chart.formatNumber(p.x)}, ${Chart.formatNumber(p.y)}`
  return [values, Option.match(at, { onNone: () => "", onSome: (t) => t.said })] as const
}

export const describe = (model: QuadrantChart): string => {
  const ends = (way: string, a: QuadrantChart["xAxis"]) =>
    a === undefined ? "" : `, ${way} from ${a.low ?? "low"} to ${a.high ?? "high"}`
  const names = Array.flatMap(TILES, (t) => (model.quadrants?.[t.q] ? [`${t.said} ${model.quadrants[t.q]}`] : []))
  return D.says({
    title: model.title,
    kind: "quadrant chart",
    counts: [[model.points.length, "point", "points"]],
    detail: ends("across", model.xAxis) + ends("up", model.yAxis) +
      (names.length === 0 ? "" : `, quadrants ${D.listed(names)}`),
    items: Array.map(model.points, (p) => `${p.label} at ${said(p)[0]} (${said(p)[1]})`),
    most: Infinity
  })
}

export const lint: ReadonlyArray<Diagram.Lint<QuadrantChart>> = [
  (model) =>
    model.points.length === 0 && model.quadrants === undefined
      ? Chart.warn("quadrantChart/empty", "/points", "the chart has no points or quadrant names to draw")
      : [],
  (model) =>
    Array.flatMap(model.points, (p) => {
      if (p.class === undefined || model.classes?.[p.class] !== undefined) return []
      const message = `${p.label} takes the class ${p.class}, which is not defined; it is drawn plain`
      const near = Option.getOrUndefined(Problem.suggest(p.class, Record.keys(model.classes ?? {}), { most: Infinity }))
      return Chart.warn("quadrantChart/class", Part.pointer(["points", p.label, "class"]), message, near)
    }),
  (model) => {
    const styled: ReadonlyArray<readonly [string, string, Style]> = [
      ...Array.map(model.points, (p) => ["points", p.label, p] as const),
      ...Array.map(Record.toEntries(model.classes ?? {}), ([name, c]) => ["classes", name, c] as const)
    ]
    return Array.flatMap(
      styled,
      ([of, name, s]) =>
        Array.flatMap(
          ["color", "strokeColor"] as const,
          (f) =>
            s[f] === undefined || Chart.cssColor(s[f]) !== undefined ? [] : Chart.warn(
              "quadrantChart/color",
              Part.pointer([of, name, f]),
              `${s[f]} is not a CSS colour; the look's colour is drawn`
            )
        )
    )
  }
]

/** How much of a label's halo shows: as far as the deepest of the dots reaches under it, whole from two grid units. */
const haloOf = ([x, y, w, h]: D.Box, discs: ReadonlyArray<D.Box>, g: number): number =>
  Math.min(
    1,
    Array.reduce(discs, 0, (most, [dx, dy, dw, dh]) => {
      const into = Math.min(x + w - dx, dx + dw - x, y + h - dy, dy + dh - y)
      return Math.max(most, into / (2 * g))
    })
  )

/**
 * Where the names go, then the labels: of the names' places, tried from the fewest names moved off their first, those
 * that leave the fewest words over words (2) and dots over names (1).
 */
const placed = (
  names: ReadonlyArray<ReadonlyArray<D.Box>>,
  labels: ReadonlyArray<ReadonlyArray<D.Box>>,
  discs: ReadonlyArray<D.Box>,
  plot: D.Box
): ReadonlyArray<D.Box> => {
  const choices = Array.reduce(
    names,
    [{ moved: 0, at: Array.empty<ReadonlyArray<D.Box>>() }],
    (all, spots) => Array.flatMap(all, (c) => Array.map(spots, (s, k) => ({ moved: c.moved + k, at: [...c.at, [s]] })))
  )
  let best = { over: Infinity, boxes: Array.empty<D.Box>() }
  for (const { at } of Array.sortWith(choices, (c) => c.moved, Order.Number)) {
    const boxes = S.dodge([...at, ...labels], plot, { marks: discs })
    const over = Number.sumAll(Array.map(boxes, (b, i) =>
      i < names.length
        ? (Array.some(discs, (d) => D.meets(b, d)) ? 1 : 0)
        : Array.some(boxes.slice(0, i), (w) => D.meets(b, w))
        ? 2
        : 0))
    if (over < best.over) best = { over, boxes }
    if (over === 0) break
  }
  return best.boxes
}

export const drawing: Diagram.Drawing<QuadrantChart> = (model, attempt) => {
  const s = S.sheet("quadrantChart", model, attempt, { honors: ["Size"], collections })
  const { g } = s
  const ink = Chart.paints(attempt.look)
  // The axes' ends: up in a column left of the plot, across in a row under it, or over it when it has no points.
  const end = (text: string | undefined, width: number) => s.words(text, "caption", { width, fill: "text2" })
  const y1 = end(model.yAxis?.high, s.room / 4)
  const y0 = end(model.yAxis?.low, s.room / 4)
  const left = Math.max(y1.width, y0.width)
  const x = left === 0 ? 0 : left + 2 * g
  // The size asked for is the whole chart's, but the column at its left: the plot is what the frame and the row leave.
  const asked = s.size("quadrantChart", [model.width ?? 500, model.height ?? 500], [100, 4000])
  const natW = asked[0] - s.frame[0]
  const w = Math.min(natW, s.room - x)
  const across = Array.map([model.xAxis?.low, model.xAxis?.high], (text) => end(text, w / 2 - 2 * g))
  const tall = Array.reduce(across, 0, (most, e) => Math.max(most, e.height))
  const row = tall === 0 ? 0 : tall + 2 * g
  const natH = Math.max(8 * g, asked[1] - s.frame[1] - row)
  const h = (w * natH) / natW
  const plot: D.Box = [x, 0, w, h]
  const dots = Array.flatMap(model.points, (p, row) => {
    const part = `points/${p.label}`
    const st = attempt.style(part, "series")
    const own = { ...model.classes?.[p.class ?? ""], ...p }
    const fill = Chart.colourOf("bar", st, own.color, ink.series(["bar"])[0]?.colour)
    const stroke = st.stroke ?? Chart.cssColor(own.strokeColor) ?? fill
    const strokeWidth = ((own.strokeWidth ?? 0) * w) / natW
    const r = (Math.min(own.radius ?? 5, 200) * w) / natW
    const [cx, cy] = s.put(part, [x + p.x * w, (1 - p.y) * h])
    const words = s.words(p.label, "caption", { width: w / 3 })
    const paint = strokeWidth > 0 ? { fill, stroke, strokeWidth } : ink.outline(fill)
    const disc: D.Box = [cx - r, cy - r, 2 * r, 2 * r]
    return st.hidden === true
      ? []
      : [{ p, of: { part, key: p.label, row }, at: [cx, cy, r] as const, disc, words, paint }]
  })
  const tiles = Array.map(TILES, (t) => {
    const box: D.Box = [x + (t.across * (w + g)) / 2, (t.down * (h + g)) / 2, (w - g) / 2, (h - g) / 2]
    const words = s.words(model.quadrants?.[t.q], "body", { width: box[2] - 4 * g, fill: "text2" })
    const spot = (y: number): D.Box => [box[0] + (box[2] - words.width) / 2, box[1] + y, words.width, words.height]
    const top = 2 * g
    const low = box[3] - 2 * g - words.height
    const middle = (box[3] - words.height) / 2
    return { ...t, box, words, spots: Array.map(dots.length === 0 ? [middle] : [top, low, middle], spot) }
  })
  const discs = Array.map(dots, (d) => d.disc)
  const named = Array.filter(tiles, (t) => t.words.height > 0)
  const spots = placed(
    Array.map(named, (t) => t.spots),
    Array.map(dots, (d) => S.round(d.disc, d.words, g)),
    discs,
    plot
  )
  const spotOf = (i: number) => spots[i] ?? plot
  Array.forEach(tiles, (t) => {
    s.rect(undefined, `quadrant.${t.q}`, t.box, { fill: "subtle" }, { role: "group", radius: g })
  })
  Array.forEach(named, ({ box: [bx, , bw], q, words }, i) => {
    s.text(undefined, `quadrant.${q}.name`, words, [bx + bw / 2, spotOf(i)[1]], { anchor: "middle" })
  })
  const above = dots.length === 0 ? row : 0
  Array.forEach(across, (e, i) => {
    const at = [x + (w * (1 + 2 * i)) / 4, above > 0 ? -above : h + 2 * g] as const
    s.text(undefined, `xAxis.${i === 0 ? "low" : "high"}`, e, at, { role: "axis", anchor: "middle" })
  })
  Array.forEach([y1, y0], (e, i) => {
    const at = [left, (h * (1 + 2 * i)) / 4 - e.height / 2] as const
    s.text(undefined, `yAxis.${i === 0 ? "high" : "low"}`, e, at, { role: "axis", anchor: "end" })
  })
  Array.forEach(dots, (d, i) => {
    const spot = spotOf(named.length + i)
    s.circle(d.of, "", d.at, d.paint, { role: "series", label: `${d.p.label}: ${said(d.p)[0]}` })
    s.over.text(d.of, "label", d.words, [spot[0], spot[1]], { halo: haloOf(spot, discs, g) })
  })
  const middles = Array.map(tiles, ({ box: [bx, by, bw, bh], q }) => [q, { x: bx + bw / 2, y: by + bh / 2 }] as const)
  return s.done(describe(model), { plot: [0, -above, x + w, h + row], points: Record.fromEntries(middles) })
}

export const drawable: Diagram.Drawable<QuadrantChart> = {
  name: "quadrantChart",
  describe,
  drawing,
  forms: [{ name: "square", settings: () => ({}), tight: false }],
  engines: [],
  lint,
  collections
}
