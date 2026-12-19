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
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Fit from "@effect-diagram/core/Fit"
import * as Chart from "@effect-diagram/core/kit/Chart"
import * as D from "@effect-diagram/core/kit/Draw"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as JsonPointer from "effect/JsonPointer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Record from "effect/Record"
import type { Point, QuadrantChart, Style } from "./model.ts"

/** Mermaid's quadrant-1 to quadrant-4. */
export const QUADRANTS = ["topRight", "topLeft", "bottomLeft", "bottomRight"] as const
const PLACES = ["top right", "top left", "bottom left", "bottom right"]
/** Where a label may go from its dot, nearest first: below, above, right, left, then the corners. */
const WAYS = [[0, 1], [0, -1], [1, 0], [-1, 0], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]]
const quarter = (p: Point) => (p.y >= 0.5 ? (p.x >= 0.5 ? 0 : 1) : p.x >= 0.5 ? 3 : 2)
const css = Chart.cssColor

/** Alt text: the title, the kind, the axes, the quadrants' names and each point with where it is. */
export const describe = (model: QuadrantChart): string => {
  const ends = (way: string, a: QuadrantChart["xAxis"]) =>
    a === undefined ? [] : [`${way} from ${a.low ?? "low"} to ${a.high ?? "high"}`]
  const named = Array.flatMap(QUADRANTS, (q, i) => (model.quadrants?.[q] ? [`${PLACES[i]} ${model.quadrants[q]}`] : []))
  const at = (p: Point) =>
    `${p.label} at ${Chart.formatNumber(p.x)}, ${Chart.formatNumber(p.y)} (${PLACES[quarter(p)]})`
  const said = [...ends("across", model.xAxis), ...ends("up", model.yAxis)]
  return D.says({
    title: model.title,
    kind: "quadrant chart",
    counts: [[model.points.length, "point", "points"]],
    detail: Array.join(
      Array.map([...said, ...(named.length === 0 ? [] : [`quadrants ${D.listed(named)}`])], (s) => `, ${s}`),
      ""
    ),
    items: Array.map(model.points, at),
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
      return Chart.warn("quadrantChart/class", `/points/${JsonPointer.escapeToken(p.label)}/class`, message, near)
    }),
  (model) => {
    const styled: ReadonlyArray<readonly [string, Style]> = [
      ...Array.map(model.points, (p) => [`/points/${JsonPointer.escapeToken(p.label)}`, p] as const),
      ...Array.map(
        Record.toEntries(model.classes ?? {}),
        ([k, s]) => [`/classes/${JsonPointer.escapeToken(k)}`, s] as const
      )
    ]
    return Array.flatMap(styled, ([at, s]) =>
      Array.flatMap(["color", "strokeColor"] as const, (f) => {
        const c = s[f]
        return c === undefined || css(c) !== undefined
          ? []
          : Chart.warn("quadrantChart/color", `${at}/${f}`, `${c} is not a CSS colour; the look's colour is drawn`)
      }))
  }
]

type Dot = { readonly x: number; readonly y: number; readonly r: number; readonly b: { width: number; height: number } }

/**
 * The labels placed against the names' boxes, inside the plot: each where it covers the fewest words, then the fewest
 * dots (the first spot when there are none); `covered` counts the labels that still cover a word twice and the names
 * a dot sits on once, since words on words are worse than a dot on a word.
 */
const labelsAgainst = (
  names: ReadonlyArray<D.Rect>,
  dots: ReadonlyArray<Dot>,
  discs: ReadonlyArray<D.Rect>,
  plot: D.Rect,
  g: number
) => {
  const texts = [...names]
  let covered = 0
  const spots = Array.map(dots, (d) => {
    const w = d.b.width
    const h = d.b.height
    const a = d.r + g
    const score = (s: D.Rect) =>
      Array.reduce(texts, 0, (n, t) => n + (D.hits(s, t) ? 100 : 0)) +
      Array.reduce(discs, 0, (n, t) => n + (D.hits(s, t) ? 1 : 0))
    const cands = Array.flatMap([a, a + h + g], (t) =>
      // pattern-exception: PAT-04 — eight spots for every point's label (bench: corpus draw 1.110 with effect/Number on this and the other per-call paths, 0.977 native, A/A 1.004)
      /* oxlint-disable effecttsgo/prefer-effect-number */
      Array.map(WAYS, ([ux = 0, uy = 0]): D.Rect => ({
        x: Math.min(Math.max(d.x + ux * t - (ux < 0 ? w : ux === 0 ? w / 2 : 0), plot.x), plot.x + plot.width - w),
        y: Math.min(Math.max(d.y + uy * t - (uy < 0 ? h : uy === 0 ? h / 2 : 0), plot.y), plot.y + plot.height - h),
        /* oxlint-enable effecttsgo/prefer-effect-number */
        width: w,
        height: h
      })))
    const [spot] = D.cheapest(cands, score, { x: plot.x, y: plot.y, width: w, height: h })
    if (Array.some(texts, (t) => D.hits(spot, t))) covered += 2
    texts.push(spot)
    return spot
  })
  for (const n of names) if (Array.some(discs, (d) => D.hits(n, d))) covered++
  return { names, spots, covered }
}

/**
 * How much of a label's halo shows: none where no dot's disc reaches the label, all where one reaches two grid units
 * into it, and as far between as the deepest does, so a dot dragged under a label brings its halo up, never at once.
 */
const haloOf = (spot: D.Rect, discs: ReadonlyArray<D.Rect>, g: number): number => {
  const reach = (a: number, aw: number, b: number, bw: number) => Math.min(a + aw - b, b + bw - a)
  const into = (d: D.Rect) =>
    Math.min(reach(spot.x, spot.width, d.x, d.width), reach(spot.y, spot.height, d.y, d.height))
  const depth = Array.reduce(discs, 0, (most, d) => Math.max(most, into(d)))
  return Math.min(1, depth / (2 * g))
}

type NamedTile = { q: (typeof QUADRANTS)[number]; b: Text.Box; places: readonly [D.Rect, ...Array<D.Rect>] }
type Axes = { xs: ReadonlyArray<Text.Box | undefined>; ys: ReadonlyArray<Text.Box | undefined>; font: Text.Font }

/** Picks the tile-name placement with fewest covered labels/names, breaking ties by least movement from tile tops. */
const chooseNames = (
  named: ReadonlyArray<NamedTile>,
  dots: ReadonlyArray<Dot>,
  discs: ReadonlyArray<D.Rect>,
  plot: D.Rect,
  g: number
) => {
  // Each choice's moves summed once, not twice a comparison: four named tiles make 81 choices, sorted in hundreds.
  const choices = Array.sortWith(
    Array.reduce<NamedTile, Array<Array<number>>>(
      named,
      [[]],
      (all, n) => Array.flatMap(all, (c) => Array.map(n.places, (_, k) => [...c, k]))
    ),
    (c) => Number.sumAll(c),
    Order.Number
  )
  const pick = (c: ReadonlyArray<number>) =>
    labelsAgainst(Array.map(named, (n, i) => n.places[c[i] ?? 0] ?? n.places[0]), dots, discs, plot, g)
  let chosen = pick(choices[0] ?? [])
  for (const c of choices.slice(1)) {
    if (chosen.covered === 0) break
    const tried = pick(c)
    if (tried.covered < chosen.covered) chosen = tried
  }
  return chosen
}

const paintAxes = (marks: Array<Scene.Mark>, { xs, ys, font }: Axes, p: D.Rect, xTop: number, g: number) => {
  const ends = { role: "axis" as const, fill: "text2" }
  Array.forEach(xs, (b, i) => {
    if (b) {
      marks.push(
        Chart.text(`xAxis.${i ? "high" : "low"}`, b, font, {
          ...ends,
          x: p.x + (p.width * (1 + 2 * i)) / 4,
          top: xTop,
          anchor: "middle"
        })
      )
    }
  })
  Array.forEach(ys, (b, i) => {
    if (b) {
      marks.push(
        Chart.text(`yAxis.${i ? "low" : "high"}`, b, font, {
          ...ends,
          x: p.x - 2 * g,
          top: p.y + (p.height * (1 + 2 * i)) / 4 - b.height / 2,
          anchor: "end"
        })
      )
    }
  })
}

/**
 * The chart's natural size: a `Size` rule's (its width for both when it gives no height), else the model's; each held
 * to 100–4000 px, 500 when unset.
 */
const naturalOf = (
  model: QuadrantChart,
  rules: Chart.Rules,
  size: ReturnType<typeof Chart.sizeRule>
): readonly [number, number] => {
  const held = (v: number | undefined) => Number.clamp(v ?? 500, { minimum: 100, maximum: 4000 })
  return size === undefined
    ? [held(model.width), held(model.height)]
    : [
      rules.hold(size, size.width ?? 500, [100, 4000]),
      rules.hold(size, size.height ?? size.width ?? 500, [100, 4000])
    ]
}

/** Each tile, then its name where `chooseNames` put it. */
const tileMarks = (
  tiles: ReadonlyArray<D.Rect & { readonly q: NamedTile["q"] }>,
  named: ReadonlyArray<NamedTile>,
  names: ReadonlyArray<D.Rect>,
  font: Text.Font,
  g: number
): Array<Scene.Mark> =>
  Array.flatMap(tiles, ({ q, ...box }) => [
    Chart.rect(`quadrant.${q}`, "group", box, { fill: "subtle" }, undefined, g),
    ...Option.match(Array.findFirstIndex(named, (n) => n.q === q), {
      onNone: () => [],
      onSome: (i) => {
        const n = named[i]
        const at = names[i]
        const pos = (y: number) => ({ x: box.x + box.width / 2, top: y, anchor: "middle" as const, fill: "text2" })
        return n && at ? [Chart.text(`quadrant.${q}.name`, n.b, font, pos(at.y))] : []
      }
    })
  ])

export const drawing: Diagram.Drawing<QuadrantChart> = (model, context) => {
  const { look, measure, settings } = context
  const m = look.metrics
  const ink = Chart.paints(look)
  const g = m.space.grid
  const parts = Array.map(model.points, (p) => ({ collection: "points", key: p.label, element: p }))
  const rules = Chart.rules(settings, parts, "quadrantChart", ["Size", "Nudge"])
  const size = Chart.sizeRule(rules, "quadrantChart", "a quadrant chart sizes the chart (targets: [\"quadrantChart\"])")
  const [natW, natH] = naturalOf(model, rules, size)
  const moved = Chart.nudges(rules, m.type.body.size)
  const fonts = { name: D.fontOf(m, "body"), small: D.fontOf(m, "caption") }
  const { width: room, margin } = Chart.room(context, "quadrantChart", natW)
  const words = (text: string | undefined, maxWidth: number) =>
    !text
      ? undefined
      : measure({ text, font: fonts.small, maxWidth: Math.max(maxWidth, Chart.widest(measure, fonts.small, text)) })
  const ys = [model.yAxis?.high, model.yAxis?.low]
  const col = Math.max(
    0,
    Number.ReducerMax.combineAll(Array.map(ys, (t) => words(t, (room - 2 * margin) / 4)?.width ?? 0))
  )
  const aside = col > 0 ? col + 2 * g : 0
  const width = Math.min(natW + aside, room)
  const title = D.heading(measure, m, model.title, margin, width - 2 * margin, 0)
  const head = margin + (title === undefined ? 0 : title.box.height + 3 * g)
  const left = margin + aside
  const plotW = Math.max(8 * g, width - margin - left)
  const xs = [words(model.xAxis?.low, plotW / 2 - 2 * g), words(model.xAxis?.high, plotW / 2 - 2 * g)]
  const row = Math.max(0, Number.ReducerMax.combineAll(Array.map(xs, (b) => b?.height ?? 0)))
  const across = row > 0 ? row + 2 * g : 0
  const plotH = (plotW * Math.max(8 * g, natH - 2 * margin - (head - margin) - across)) / Math.max(1, natW - 2 * margin)
  const shrink = Math.min(1, plotW / Math.max(1, natW - 2 * margin))
  const base = ink.series(["bar"])[0]?.colour ?? "accent"
  const dots = Array.flatMap(model.points, (p, row) => {
    const st = context.style(`points/${p.label}`, "series")
    if (st.hidden === true) return []
    const c = p.class === undefined ? undefined : model.classes?.[p.class]
    const fill = Chart.colourOf("bar", st, css(p.color) ?? c?.color, base)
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
  const tw = (plotW - g) / 2
  const th = (plotH - g) / 2
  const marks: Array<Scene.Mark> = title === undefined ? [] : [title.mark]
  const tiles = Array.map(QUADRANTS, (q, k) => ({
    q,
    x: k === 0 || k === 3 ? left + plotW - tw : left,
    y: k < 2 ? top : top + plotH - th,
    width: tw,
    height: th
  }))
  const named = Array.flatMap(tiles, ({ q, ...box }): Array<NamedTile> => {
    const name = model.quadrants?.[q]
    if (!name) return []
    const b = measure({
      text: name,
      font: fonts.name,
      maxWidth: Math.max(tw - 4 * g, Chart.widest(measure, fonts.name, name))
    })
    const at = (y: number): D.Rect => ({ x: box.x + (tw - b.width) / 2, y, width: b.width, height: b.height })
    const middle = at(box.y + (th - b.height) / 2)
    return [{
      q,
      b,
      places: dots.length === 0 ? [middle] : [at(box.y + 2 * g), at(box.y + th - 2 * g - b.height), middle]
    }]
  })
  const placed = Array.map(dots, (d) => ({
    ...d,
    b: measure({
      text: d.p.label,
      font: fonts.small,
      maxWidth: Math.max(plotW / 3, Chart.widest(measure, fonts.small, d.p.label))
    }),
    x: left + d.p.x * plotW,
    y: top + (1 - d.p.y) * plotH
  }))
  const discs = Array.map(placed, (d) => ({ x: d.x - d.r, y: d.y - d.r, width: 2 * d.r, height: 2 * d.r }))
  const plot = { x: left, y: top, width: plotW, height: plotH }
  const chosen = chooseNames(named, placed, discs, plot, g)
  marks.push(...tileMarks(tiles, named, chosen.names, fonts.name, g))
  paintAxes(
    marks,
    { xs, ys: Array.map(ys, (t) => words(t, col)), font: fonts.small },
    plot,
    dots.length ? top + plotH + 2 * g : head,
    g
  )
  const labels: Array<Scene.Mark> = []
  Array.forEach(placed, (d, i) => {
    const { b, p: { label, x, y } } = d
    const aria = `${label}: ${Chart.formatNumber(x)}, ${Chart.formatNumber(y)}`
    marks.push(Chart.circle(d.part, "series", [d.x, d.y, d.r], d.paint, d.tags, aria))
    const spot = chosen.spots[i]
    if (spot === undefined) return
    const shown = haloOf(spot, discs, g)
    if (shown > 0) {
      const halo = Chart.halo(`${d.part}.halo`, spot, g / 2, d.tags)
      labels.push(shown < 1 ? { ...halo, paint: { ...halo.paint, opacity: shown } } : halo)
    }
    labels.push(Chart.text(`${d.part}.label`, b, fonts.small, { x: spot.x, top: spot.y }, d.tags))
  })
  const baseMarks = [...marks, ...labels]
  const baseBox = Scene.bounds(baseMarks)
  const nudged = Chart.applyNudges(baseMarks, moved)
  const box = Scene.bounds(nudged)
  const dx = Math.max(0, -baseBox.x, -box.x)
  const dy = Math.max(0, -baseBox.y, -box.y)
  const all = dx === 0 && dy === 0 ? nudged : Array.map(nudged, (k) => Scene.move(k, { x: dx, y: dy }))
  const height = top + plotH + (dots.length === 0 ? 0 : across) + margin
  return Chart.finish({
    env: context,
    type: "quadrantChart",
    width: Math.max(width, title === undefined ? 0 : title.box.width + 2 * margin, box.x + box.width) + dx,
    height: Math.max(height, box.y + box.height) + dy,
    marks: all,
    title: model.title,
    description: model.description ?? describe(model),
    layout: rules.problems,
    problems: [],
    points: Record.fromEntries(Array.map(tiles, ({ q, x, y }) => [q, { x: x + tw / 2 + dx, y: y + th / 2 + dy }]))
  })
}

/** One form: the plot shrinks to its room, keeping its shape. */
export const forms: ReadonlyArray<Fit.Form<QuadrantChart>> = [{ name: "square", settings: () => ({}), tight: false }]

/** How its parts are keyed, which a page with no catalog cannot guess. */
const collections = [{ key: "points", id: "label" }] as const

/** The Schema-free members: `Diagram.draw(drawable)` draws a quadrant chart; `index.ts` builds the type from them. */
export const drawable: Diagram.Drawable<QuadrantChart> = {
  name: "quadrantChart",
  describe,
  drawing,
  forms,
  engines: [],
  lint,
  collections
}
