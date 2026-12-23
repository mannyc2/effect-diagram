/**
 * Radar. The axes a share of a turn apart, clockwise from the top, each a spoke to the rim with its name past it on the
 * side it points; the scale's rings behind, round or straight-sided (`graticule`), from `min` at the middle to `max` at
 * the rim; each curve a closed shape through its values, faintly filled, round through its corners on round rings. The
 * circle shrinks to its room, to 3/8 of its size at the least (2/3 with the legend beside it, so a narrow room takes
 * the legend below), and a name wraps between words to a quarter of the room: no name is dropped. A curve whose values
 * do not match the axes is not drawn, and a value past the scale is drawn at its end; both are said.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as Chart from "@effect-diagram/core/kit/Chart"
import * as D from "@effect-diagram/core/kit/Draw"
import * as S from "@effect-diagram/core/kit/Sheet"
import type * as Part from "@effect-diagram/doc/Part"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as JsonPointer from "effect/JsonPointer"
import * as Number from "effect/Number"
import { MIN, type Radar, SIZE, TICKS } from "./model.ts"

const TAU = Math.PI * 2
const TENSION = 0.17
const REACH = 1.05

const collections: ReadonlyArray<Part.Keying> = [{ key: "axes", id: "id" }, { key: "curves", id: "id" }]

const name = ({ id, label = id }: { readonly id: string; readonly label?: string | undefined }) => label
const side = (u: number) => (u > 0.01 ? 1 : u < -0.01 ? -1 : 0)
/** Each value under its axis's name. */
const valued = ({ axes }: Radar, { values }: Radar["curves"][number], none: number) =>
  Array.join(Array.map(axes, (a, i) => `${name(a)} ${Chart.formatNumber(values[i] ?? none)}`), ", ")

/** The scale: `min` at the middle and `max` at the rim, the largest value when left out, kept above `min`. */
const scaleOf = ({ curves, max, min = MIN }: Radar) => {
  const top = max ?? Number.ReducerMax.combineAll(Array.flatMap(curves, (c) => c.values))
  return { min, top, max: globalThis.Number.isFinite(top) && top > min ? top : min + 1 }
}

/** A closed outline through points: straight sides, or a Catmull-Rom curve through them. */
const closed = (xy: ReadonlyArray<S.At>, curved: boolean): Array<number> => {
  const p = (i: number) => xy[(i + xy.length) % xy.length] ?? [0, 0]
  return Array.reduce(xy, [...p(0)], (out, [x1, y1], i) => {
    const [x0, y0] = p(i - 1)
    const [x2, y2] = p(i + 1)
    const [x3, y3] = p(i + 2)
    if (!curved) return D.lines(out, x2, y2)
    out.push(x1 + (x2 - x0) * TENSION, y1 + (y2 - y0) * TENSION, x2 - (x3 - x1) * TENSION, y2 - (y3 - y1) * TENSION)
    out.push(x2, y2)
    return out
  })
}

export const describe = (model: Radar): string => {
  const { min, max } = scaleOf(model)
  return D.says({
    title: model.title,
    kind: "radar chart",
    counts: [[model.curves.length, "curve", "curves"], [model.axes.length, "axis", "axes"]],
    detail: `, from ${Chart.formatNumber(min)} at the middle to ${Chart.formatNumber(max)} at the rim`,
    items: Array.map(model.curves, (c) => `${name(c)}, ${valued(model, c, globalThis.Number.NaN)}`),
    most: Infinity
  })
}

const lint: ReadonlyArray<Diagram.Lint<Radar>> = [
  ({ axes, curves }) =>
    axes.length === 0 && curves.length === 0
      ? Chart.warn("radar/empty", "/axes", "the radar has no axes or curves to draw")
      : axes.length < 3 && curves.length > 0
      ? Chart.warn("radar/axes", "/axes", `the radar has ${axes.length} of the 3 axes a shape needs`)
      : [],
  (model) => {
    const { min, top } = scaleOf(model)
    const at = model.max === undefined ? "/min" : "/max"
    return globalThis.Number.isFinite(top) && top <= min && model.curves.length > 0
      ? Chart.warn("radar/range", at, `the scale runs from ${min} to ${top}; it is drawn to ${min + 1}`)
      : []
  }
]

/** Each curve's fill and outline through its values, held to the scale; one with no value for each axis is not drawn. */
const paintCurves = (
  s: S.Sheet,
  model: Radar,
  curves: ReturnType<typeof curvesOf>,
  corner: (i: number, share: number) => S.At
) => {
  const n = model.axes.length
  const { max: maximum, min: minimum } = scaleOf(model)
  const past: Array<string> = []
  for (const { colour, curve, dash, of } of curves) {
    const { id, values } = curve
    const at = `/curves/${JsonPointer.escapeToken(id)}`
    if (values.length !== n || n === 0) {
      const fix = [{ op: "replace" as const, path: `${at}/values`, value: Chart.fitted(values, n, minimum) }]
      const message = `${name(curve)} has ${values.length} values for ${n} axes; it is not drawn`
      s.say("omitted", at, message, n === 0 ? {} : { fix })
      continue
    }
    const { ratio, scheme } = s.ink.worst(colour, "canvas")
    if (ratio < 3) {
      const message = `${name(curve)} in ${colour} is ${ratio.toFixed(2)}:1 on the ${scheme} canvas`
      s.say("low-contrast", at, `${message}; a line needs 3:1`)
    }
    const [dx, dy] = s.nudge(of.part)
    const points = Array.map(values, (v, i): S.At => {
      const held = Number.clamp(v, { minimum, maximum })
      if (held !== v) past.push(`${name(curve)} ${name(model.axes[i] ?? { id: "" })} ${Chart.formatNumber(v)}`)
      const [x, y] = corner(i, (held - minimum) / (maximum - minimum))
      return [x + dx, y + dy]
    })
    const outline = closed(points, model.graticule !== "polygon" && n > 2)
    const line = { stroke: colour, strokeWidth: s.m.stroke.edge, ...(dash && { dash }) }
    const label = `${name(curve)}: ${valued(model, curve, 0)}`
    s.path(of, "", outline, { fill: colour, opacity: 0.1 }, { role: "series", closed: true })
    s.path(of, "outline", outline, line, { role: "series", closed: true, label })
  }
  if (past.length > 0) s.say("radar/range", "/curves", `past the scale, drawn at its end: ${Array.join(past, ", ")}`)
}

/** The curves a look rule leaves shown, each with its colour and its dash. */
const curvesOf = ({ ink }: S.Sheet, { curves }: Radar, { style }: Diagram.DrawAttempt) => {
  const series = ink.series(Array.map(curves, () => "line"))
  return Array.flatMap(curves, (curve, row) => {
    const of = { part: `curves/${curve.id}`, key: curve.id, row }
    const own = style(of.part, "series")
    if (own.hidden === true) return []
    return [{
      curve,
      of,
      colour: Chart.colourOf("line", own, undefined, series[row]?.colour),
      dash: own.dash ?? series[row]?.dash
    }]
  })
}

export const drawing: Diagram.Drawing<Radar> = (model, attempt) => {
  const s = S.sheet("radar", model, attempt, { honors: ["Size", "Gap"], collections, names: ["legend"] })
  const { g, m } = s
  const { axes, height = SIZE, ticks = TICKS, width = SIZE } = model
  const size = Math.min(width, height)
  const [natural] = s.size("radar", [size, size], [8 * g, 1000 * g])
  const gap = s.gap("radar", "legend", 6 * g)
  const lift = 2 * g
  const pad = 4 * g
  const curves = curvesOf(s, model, attempt)
  const legend = (across: number) =>
    s.legend(
      Array.map(curves, ({ colour, curve, dash, of }) => {
        const paint = dash ? { stroke: colour, strokeWidth: m.stroke.emphasis, dash } : { fill: colour }
        return { of, text: name(curve), paint }
      }),
      across
    )
  const keyed = model.legend !== false && curves.length > 0
  const beside = keyed && attempt.settings.direction !== "TB" && attempt.settings.direction !== "BT"
  const widest = (list: ReadonlyArray<{ readonly id: string; readonly label?: string }>) =>
    Math.max(0, ...Array.map(list, (a) => s.words(name(a), "caption").width))
  const column = beside ? widest(Array.map(curves, (c) => c.curve)) + 5 * g : 0
  const inner = s.room < Infinity ? s.room : natural * REACH + 2 * (lift + widest(axes)) + (beside ? gap + column : 0)
  const legendW = Math.min(column, inner / 3)
  const avail = inner - (beside ? legendW + gap : 0)
  const names = Array.map(axes, (a, row) => {
    const turn = (TAU * row) / axes.length
    const words = s.words(name(a), "caption", { fill: "text2", keep: "pieces", width: avail / 4 })
    return { ux: Math.sin(turn), uy: -Math.cos(turn), words, of: { part: `axes/${a.id}`, key: a.id, row } }
  })
  // The largest share of its size at which the rim's margin and every name fit across: each side reaches
  // `fixed + grows * share`, and the two sides' reaches sum to at most the room.
  const reach = (way: 1 | -1) => [
    { fixed: pad, grows: natural / 2 },
    ...Array.map(names, ({ ux, words }) => ({
      fixed: way * ux * lift + ((1 + way * side(ux)) * words.width) / 2,
      grows: (way * ux * natural * REACH) / 2
    }))
  ]
  const shares = Array.map(
    Array.cartesian(reach(1), reach(-1)),
    ([a, b]) => (a.grows + b.grows > 0 ? (avail - a.fixed - b.fixed) / (a.grows + b.grows) : Infinity)
  )
  const least = beside ? 2 / 3 : 3 / 8
  const r = (natural / 2) * Number.clamp(Number.ReducerMin.combineAll(shares), { minimum: least, maximum: 1 })
  const at = r * REACH + lift
  const boxes = Array.map(names, ({ ux, uy, words: { height, width } }): S.Box => [
    ux * at + ((side(ux) - 1) * width) / 2,
    uy * at + ((side(uy) - 1) * height) / 2,
    width,
    height
  ])
  const x0 = Math.min(-r - pad, ...Array.map(boxes, ([x]) => x))
  const y0 = Math.min(-r - pad, ...Array.map(boxes, ([, y]) => y))
  const x1 = Math.max(r + pad, ...Array.map(boxes, ([x, , w]) => x + w))
  const y1 = Math.max(r + pad, ...Array.map(boxes, ([, y, , h]) => y + h))
  const corner = (i: number, share: number): S.At => [(names[i]?.ux ?? 0) * r * share, (names[i]?.uy ?? 0) * r * share]

  const grid = { stroke: "grid", strokeWidth: m.stroke.grid }
  for (let t = 1; t <= ticks; t++) {
    const ring = Array.map(axes, (_, i) => corner(i, t / ticks))
    if (model.graticule === "polygon" && axes.length > 2) {
      s.path(undefined, `ring.${t}`, closed(ring, false), grid, { role: "grid", closed: true })
    } else s.circle(undefined, `ring.${t}`, [0, 0, (r * t) / ticks], grid, { role: "grid" })
  }
  Array.forEach(names, ({ of, ux, words }, i) => {
    const [dx, dy] = s.nudge(of.part)
    const [x, y] = corner(i, 1)
    const [left = 0, top = 0, wide = 0] = boxes[i] ?? []
    const [share, anchor] = ([[1, "end"], [0.5, "middle"], [0, "start"]] as const)[side(ux) + 1] ?? [0, "start"]
    const spoke = { stroke: "border", strokeWidth: m.stroke.border }
    s.path(of, "spoke", D.poly([dx, dy, x + dx, y + dy]), spoke, { role: "axis" })
    s.text(of, "name", words, [left + share * wide + dx, top + dy], { anchor })
  })
  paintCurves(s, model, curves, corner)
  let right = x1
  let low = y1
  if (keyed) {
    const { draw, height } = legend(beside ? legendW : inner)
    const spot: S.At = beside ? [x1 + gap, Math.max(y0, -height / 2)] : [x0, y1 + gap]
    draw(spot)
    right += beside ? gap + legendW : 0
    low = Math.max(low, spot[1] + height)
  }
  const scene = s.done(describe(model), {
    gap: s.gap("radar", "title", 6 * g),
    plot: [x0, y0, right - x0, low - y0],
    points: { center: { x: 0, y: 0 } }
  })
  // A rule's opacity takes from the wash's own.
  const faded = (k: Scene.Mark) => {
    const { opacity } = attempt.style(k.part, k.role)
    return opacity === undefined ? k : { ...k, paint: { ...k.paint, opacity: (k.paint?.opacity ?? 1) * opacity } }
  }
  return Effect.map(scene, (drawn) => ({ ...drawn, marks: Array.map(drawn.marks, faded) }))
}

export const drawable: Diagram.Drawable<Radar> = {
  name: "radar",
  describe,
  drawing,
  // The legend beside the circle, then below it.
  forms: [
    { name: "beside", settings: () => ({ direction: "LR" }), tight: false },
    { name: "below", settings: () => ({ direction: "TB" }), tight: false }
  ],
  engines: [],
  lint,
  collections,
  draws: ["opacity"]
}
