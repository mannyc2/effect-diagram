/**
 * Quadrant chart, part 2 of 4: the drawing and its form. Type-only imports of the model: no Schema here.
 *
 * The plot split into four tiles a grid unit apart, each named in its middle when there are no points, else at its top,
 * or at its bottom or middle where that keeps labels and dots off the names (the fewest names moved among the
 * placements that leave the fewest names under a label or a dot); each axis's two ends written beside it, across below
 * the plot (above it when there are no points) and up in a column left of it, wrapped between words to a quarter of the
 * room; each point a dot placed by its two values, its label in the plot below, above, right or left of it or at a
 * corner, near or a line away, where it covers the fewest names and labels placed before, then the fewest dots (an
 * overlap left is said), drawn over the dots on a halo where it covers one. The chart is `width` by `height` (Mermaid's
 * 500 by 500) plus the column, and shrinks to its room keeping the plot's shape; dots shrink with it, words keep their
 * size, and no label is dropped.
 *
 * Rules: `Size` sizes the chart (targets `quadrantChart`); `Nudge` moves a point's dot and label. One form.
 *
 * @since 1.0.0
 */
import type * as Diagram from "../../Diagram.ts"
import type * as Fit from "../../Fit.ts"
import * as Chart from "../../internal/chart.ts"
import * as Color from "../../internal/color.ts"
import { escape, nearest } from "../../internal/keys.ts"
import * as Looks from "../../internal/look.ts"
import * as Run from "../../internal/run.ts"
import * as Scenes from "../../internal/scene.ts"
import type * as Scene from "../../Scene.ts"
import type { Point, QuadrantChart } from "./model.ts"

/** Mermaid's quadrant-1 to quadrant-4. */
export const QUADRANTS = ["topRight", "topLeft", "bottomLeft", "bottomRight"] as const
const PLACES = ["top right", "top left", "bottom left", "bottom right"]

type Box = { x: number; y: number; width: number; height: number }
/** Where a label may go from its dot, nearest first: below, above, right, left, then the corners. */
const WAYS = [[0, 1], [0, -1], [1, 0], [-1, 0], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]]
const hits = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

const quarter = (p: Point) => (p.y >= 0.5 ? (p.x >= 0.5 ? 0 : 1) : p.x >= 0.5 ? 3 : 2)
/** A colour the drawing can paint, or undefined (the lint says so). */
const css = (c: string | undefined) => (c !== undefined && Color.rgba(c) !== undefined ? c : undefined)

/** Alt text: the title, the kind, the axes, the quadrants' names and each point with where it is. */
export const describe = (model: QuadrantChart): string => {
  const ends = (way: string, a: QuadrantChart["xAxis"]) =>
    a === undefined ? "" : `; ${way} from ${a.low ?? "low"} to ${a.high ?? "high"}`
  const named = QUADRANTS.flatMap((q, i) => (model.quadrants?.[q] ? [`${PLACES[i]} ${model.quadrants[q]}`] : []))
  const n = model.points.length
  const at = (p: Point) =>
    `${p.label} at ${Chart.formatNumber(p.x)}, ${Chart.formatNumber(p.y)} (${PLACES[quarter(p)]})`
  return `${model.title === undefined ? "" : `${model.title}: `}a quadrant chart of ${n} point${n === 1 ? "" : "s"}${
    ends("across", model.xAxis)
  }${ends("up", model.yAxis)}${named.length === 0 ? "" : `; quadrants ${named.join(", ")}`}${
    n === 0 ? "" : `: ${model.points.map(at).join("; ")}`
  }.`
}

export const lint: ReadonlyArray<Diagram.Lint<QuadrantChart>> = [
  (model) =>
    model.points.length === 0 && model.quadrants === undefined
      ? Chart.warn("quadrantChart/empty", "/points", "the chart has no points or quadrant names to draw")
      : [],
  (model) =>
    model.points.flatMap((p) => {
      if (p.class === undefined || model.classes?.[p.class] !== undefined) return []
      const message = `${p.label} takes the class ${p.class}, which is not defined; it is drawn plain`
      const near = nearest(p.class, Object.keys(model.classes ?? {}))
      return Chart.warn("quadrantChart/class", `/points/${escape(p.label)}/class`, message, near)
    }),
  (model) =>
    [
      ...model.points.map((p) => [`/points/${escape(p.label)}`, p] as const),
      ...Object.entries(model.classes ?? {}).map(([k, s]) => [`/classes/${escape(k)}`, s] as const)
    ].flatMap(([at, s]) =>
      (["color", "strokeColor"] as const).flatMap((f) => {
        const c = s[f]
        return c === undefined || css(c) !== undefined
          ? []
          : Chart.warn("quadrantChart/color", `${at}/${f}`, `${c} is not a CSS colour; the look's colour is drawn`)
      })
    )
]

type Dot = { readonly x: number; readonly y: number; readonly r: number; readonly b: { width: number; height: number } }

/**
 * The labels placed against the names' boxes, inside the plot: each where it covers the fewest words, then the fewest
 * dots (the first spot when there are none); `covered` counts the labels that still cover a word twice and the names
 * a dot sits on once, since words on words are worse than a dot on a word.
 */
const labelsAgainst = (
  names: ReadonlyArray<Box>,
  dots: ReadonlyArray<Dot>,
  discs: ReadonlyArray<Box>,
  plot: Box,
  g: number
) => {
  const texts = [...names]
  let covered = 0
  const spots = dots.map((d) => {
    const [w, h, a] = [d.b.width, d.b.height, d.r + g]
    const score = (s: Box) =>
      texts.reduce((n, t) => n + (hits(s, t) ? 100 : 0), 0) + discs.reduce((n, t) => n + (hits(s, t) ? 1 : 0), 0)
    const spot = [a, a + h + g].flatMap((t) =>
      WAYS.map(([ux = 0, uy = 0]) => ({
        x: Math.min(Math.max(d.x + ux * t - (ux < 0 ? w : ux === 0 ? w / 2 : 0), plot.x), plot.x + plot.width - w),
        y: Math.min(Math.max(d.y + uy * t - (uy < 0 ? h : uy === 0 ? h / 2 : 0), plot.y), plot.y + plot.height - h),
        width: w,
        height: h
      }))
    ).reduce((best, s) => (score(s) < score(best) ? s : best))
    if (texts.some((t) => hits(spot, t))) covered += 2
    texts.push(spot)
    return spot
  })
  for (const n of names) if (discs.some((d) => hits(n, d))) covered++
  return { names, spots, covered }
}

export const drawing: Diagram.Drawing<QuadrantChart> = (model, context) => {
  const { look, measure, settings } = context
  const [m, style, ink] = [look.metrics, Looks.styler(look, "quadrantChart"), Chart.paints(look)]
  const [g, em] = [m.space.grid, m.type.body.size]
  const parts = model.points.map((p) => ({ collection: "points", key: p.label, element: p }))
  const rules = Chart.rules(settings, parts, "quadrantChart", ["Size", "Nudge"])
  const size = rules.of("Size").findLast((r) => rules.targets(r.targets).includes("quadrantChart"))
  for (const r of rules.of("Size")) {
    if (!rules.targets(r.targets).includes("quadrantChart")) {
      rules.unmet(r, "a quadrant chart sizes the chart (targets: [\"quadrantChart\"])")
    }
  }
  const held = (v: number | undefined) => Math.min(4000, Math.max(100, v ?? 500))
  const [natW, natH] = size === undefined
    ? [held(model.width), held(model.height)]
    : [
      rules.hold(size, size.width ?? 500, [100, 4000]),
      rules.hold(size, size.height ?? size.width ?? 500, [100, 4000])
    ]
  const moved = new Map<string, [number, number]>()
  for (const r of rules.of("Nudge")) {
    const by: [number, number] = [rules.hold(r, r.dx ?? 0, [-50, 50]) * em, rules.hold(r, r.dy ?? 0, [-50, 50]) * em]
    for (const k of rules.targets(r.targets)) moved.set(k, by)
  }
  const fonts = { title: Chart.fontOf(m, "title"), name: Chart.fontOf(m, "body"), small: Chart.fontOf(m, "caption") }
  const { width: room, margin } = Chart.room(context, "quadrantChart", natW)
  const words = (text: string | undefined, maxWidth: number) =>
    text === undefined || text === ""
      ? undefined
      : measure({ text, font: fonts.small, maxWidth: Math.max(maxWidth, Chart.widest(measure, fonts.small, text)) })
  // The column for the y axis's ends: as wide as the wider, wrapped to a quarter of the room.
  const ys = [model.yAxis?.high, model.yAxis?.low]
  const col = Math.max(0, ...ys.map((t) => words(t, (room - 2 * margin) / 4)?.width ?? 0))
  const aside = col > 0 ? col + 2 * g : 0
  const width = Math.min(natW + aside, room)
  const title = model.title === undefined || model.title === ""
    ? undefined
    : measure({ text: model.title, font: fonts.title, maxWidth: width - 2 * margin })
  const head = margin + (title === undefined ? 0 : title.height + 3 * g)
  const left = margin + aside
  const plotW = Math.max(8 * g, width - margin - left)
  const xs = [words(model.xAxis?.low, plotW / 2 - 2 * g), words(model.xAxis?.high, plotW / 2 - 2 * g)]
  const row = Math.max(0, ...xs.map((b) => b?.height ?? 0))
  const across = row > 0 ? row + 2 * g : 0
  const plotH = (plotW * Math.max(8 * g, natH - 2 * margin - (head - margin) - across)) / Math.max(1, natW - 2 * margin)
  // Dots shrink with the plot, as Mermaid's whole chart does in a narrow column; words keep their size.
  const shrink = Math.min(1, plotW / Math.max(1, natW - 2 * margin))
  const base = ink.series(["bar"])[0]?.colour ?? "accent"
  const dots = model.points.flatMap((p, row) => {
    const st = style("points", p.label, p, "series")
    if (st.hidden === true) return []
    const c = p.class === undefined ? undefined : model.classes?.[p.class]
    const fill = st.fill ?? css(p.color) ?? css(c?.color) ?? base
    const sw = (p.strokeWidth ?? c?.strokeWidth ?? 0) * shrink
    const stroke = st.stroke ?? css(p.strokeColor) ?? css(c?.strokeColor)
    const paint: Scene.Paint = sw > 0 ? { fill, stroke: stroke ?? fill, strokeWidth: sw } : ink.outline(fill)
    const part = `points/${p.label}`
    return [{
      p,
      part,
      tags: { part, key: p.label, row },
      r: Math.min(p.radius ?? c?.radius ?? 5, 200) * shrink,
      paint
    }]
  })
  const top = head + (dots.length === 0 ? across : 0)
  const [tw, th] = [(plotW - g) / 2, (plotH - g) / 2]
  const marks: Array<Scene.Mark> = []
  if (title !== undefined) {
    marks.push(Chart.text("title", title, fonts.title, { x: margin, top: margin, role: "title" }))
  }
  const tiles = QUADRANTS.map((q, k) => ({
    q,
    x: k === 0 || k === 3 ? left + plotW - tw : left,
    y: k < 2 ? top : top + plotH - th,
    width: tw,
    height: th
  }))
  // Each name's places: its tile's top, its bottom and its middle (only its middle when there are no points).
  const named = tiles.flatMap(({ q, ...box }) => {
    const name = model.quadrants?.[q]
    if (name === undefined || name === "") return []
    const b = measure({
      text: name,
      font: fonts.name,
      maxWidth: Math.max(tw - 4 * g, Chart.widest(measure, fonts.name, name))
    })
    const at = (y: number): Box => ({ x: box.x + (tw - b.width) / 2, y, width: b.width, height: b.height })
    const middle = at(box.y + (th - b.height) / 2)
    const places: readonly [Box, ...Array<Box>] = dots.length === 0
      ? [middle]
      : [at(box.y + 2 * g), at(box.y + th - 2 * g - b.height), middle]
    return [{ q, b, places }]
  })
  const placed = dots.map((d) => {
    const { label } = d.p
    const b = measure({
      text: label,
      font: fonts.small,
      maxWidth: Math.max(plotW / 3, Chart.widest(measure, fonts.small, label))
    })
    return { ...d, b, x: left + d.p.x * plotW, y: top + (1 - d.p.y) * plotH }
  })
  const discs = placed.map((d) => ({ x: d.x - d.r, y: d.y - d.r, width: 2 * d.r, height: 2 * d.r }))
  const against = (names: ReadonlyArray<Box>) =>
    labelsAgainst(names, placed, discs, { x: left, y: top, width: plotW, height: plotH }, g)

  // A name sits at its tile's top, or at its bottom or middle where that keeps labels and dots off the names: of the
  // placements that leave the fewest covered, the one that moves the names least (all at the top when that is clear),
  // a move to the bottom counting one and to the middle two.
  const choices = named.reduce<Array<Array<number>>>(
    (all, n) => all.flatMap((c) => n.places.map((_, k) => [...c, k])),
    [[]]
  ).sort((a, b) => a.reduce((x, y) => x + y, 0) - b.reduce((x, y) => x + y, 0))
  const placing = (c: ReadonlyArray<number>) => named.map((n, i) => n.places[c[i] ?? 0] ?? n.places[0])
  let chosen = against(placing(choices[0] ?? []))
  for (const c of choices.slice(1)) {
    if (chosen.covered === 0) break
    const tried = against(placing(c))
    if (tried.covered < chosen.covered) chosen = tried
  }
  const centres: Record<string, Scene.Point> = {}
  for (const { q, ...box } of tiles) {
    centres[q] = { x: box.x + tw / 2, y: box.y + th / 2 }
    marks.push(Chart.rect(`quadrant.${q}`, "group", box, { fill: "subtle" }, undefined, g))
    const i = named.findIndex((n) => n.q === q)
    const [n, at] = [named[i], chosen.names[i]]
    if (n === undefined || at === undefined) continue
    marks.push(
      Chart.text(`quadrant.${q}.name`, n.b, fonts.name, {
        x: box.x + tw / 2,
        top: at.y,
        anchor: "middle",
        fill: "text2"
      })
    )
  }
  const ends = { role: "axis" as const, fill: "text2" }
  const xTop = dots.length === 0 ? head : top + plotH + 2 * g
  xs.forEach((b, i) => {
    if (b === undefined) return
    const at = { ...ends, x: left + (plotW * (1 + 2 * i)) / 4, top: xTop, anchor: "middle" as const }
    marks.push(Chart.text(`xAxis.${i === 0 ? "low" : "high"}`, b, fonts.small, at))
  })
  ys.forEach((t, i) => {
    const b = words(t, col)
    if (b === undefined) return
    const at = { ...ends, x: left - 2 * g, top: top + (plotH * (1 + 2 * i)) / 4 - b.height / 2, anchor: "end" as const }
    marks.push(Chart.text(`yAxis.${i === 0 ? "high" : "low"}`, b, fonts.small, at))
  })
  const labels: Array<Scene.Mark> = []
  placed.forEach((d, i) => {
    const { b, p: { label, x, y } } = d
    const shape = { _tag: "Ellipse" as const, id: d.part, role: "series" as const, ...d.tags, cx: d.x, cy: d.y }
    marks.push({
      ...shape,
      rx: d.r,
      ry: d.r,
      paint: d.paint,
      label: `${label}: ${Chart.formatNumber(x)}, ${Chart.formatNumber(y)}`
    })
    const spot = chosen.spots[i]
    if (spot === undefined) return
    if (discs.some((t) => hits(spot, t))) labels.push(Chart.halo(`${d.part}.halo`, spot, g / 2, d.tags))
    labels.push(Chart.text(`${d.part}.label`, b, fonts.small, { x: spot.x, top: spot.y }, d.tags))
  })
  marks.push(...labels)
  const nudged = marks.map((k) => {
    const by = k.part === undefined ? undefined : moved.get(k.part)
    return by === undefined ? k : Chart.move(k, ...by)
  })
  // A dot past the plot's edge (a large radius) widens the scene rather than leave it.
  const box = Scenes.bounds(nudged)
  const [dx, dy] = [Math.max(0, -box.x), Math.max(0, -box.y)]
  const all = dx === 0 && dy === 0 ? nudged : nudged.map((k) => Chart.move(k, dx, dy))
  const height = top + plotH + (dots.length === 0 ? 0 : across) + margin
  return Run.done(Chart.finish({
    type: "quadrantChart",
    width: Math.max(width, title === undefined ? 0 : title.width + 2 * margin, box.x + box.width) + dx,
    height: Math.max(height, box.y + box.height) + dy,
    marks: all,
    title: model.title,
    description: model.description ?? describe(model),
    layout: rules.problems,
    problems: [],
    points: Object.fromEntries(Object.entries(centres).map(([q, c]) => [q, { x: c.x + dx, y: c.y + dy }]))
  }))
}

/** One form: the plot shrinks to its room, keeping its shape. */
export const forms: ReadonlyArray<Fit.Form<QuadrantChart>> = [{ name: "square", settings: () => ({}), tight: false }]

/** The Schema-free members: `Diagram.draw(drawable)` draws a quadrant chart; `index.ts` builds the type from them. */
export const drawable: Diagram.Drawable<QuadrantChart> = { name: "quadrantChart", drawing, forms, engines: [], lint }
