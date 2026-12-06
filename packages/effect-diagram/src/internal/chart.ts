/**
 * The chart kit: what pie, XY, radar, quadrant, sankey and venn share (L-chart-lines). Fonts and margins from the
 * look; colours by contrast job (series that pass 3:1 as lines, light fills outlined, label colours that pass 4.5:1 on
 * their fill in both schemes); look rules through the one styler; the layout rules a chart honours, and nudges;
 * legends that wrap rather than drop; the scene record. Plain: no Effect, no Schema.
 */
import type * as Diagram from "../Diagram.ts"
import type * as Layout from "../Layout.ts"
import type * as Look from "../Look.ts"
import type * as Problem from "../Problem.ts"
import type * as Scene from "../Scene.ts"
import type * as Text from "../Text.ts"
import * as Color from "./color.ts"
import { flowWrap } from "./dodge.ts"
import * as D from "./draw.ts"
import { picks } from "./keys.ts"
import * as Looks from "./look.ts"
import * as Scenes from "./scene.ts"

export type Step = D.Step
type Box = { readonly x: number; readonly y: number; readonly width: number; readonly height: number }

/** A CSS colour the drawing can paint, or undefined. */
export const cssColor = (c: string | undefined): string | undefined =>
  c !== undefined && Color.rgba(c) !== undefined ? c : undefined

/** A type step as a font, with what a look rule sets on text (size step, weight, the mono face). */
export const fontOf = (m: Look.Metrics, step: Step, s: Look.Style = {}): Text.Font =>
  D.fontOf(m, s.size ?? step, s.weight, s.font === "mono" ? { mono: true } : undefined)

/**
 * The drawing's width (the room, else `natural`, never past the look's max width for the type) and its margin:
 * phones and narrow columns (under 600 px) take the narrow margin (r11).
 */
export const room = (context: Diagram.Context, type: string, natural: number) => {
  const m = context.look.metrics
  const width = Math.min(context.width ?? natural, m.maxWidth[type] ?? Infinity)
  return { width, margin: D.marginOf(m, width, true) }
}

/** The pieces a label never breaks inside: words, split after punctuation as wrapping does. */
export const pieces = (text: string): Array<string> =>
  text.split(/\s+/).filter((w) => w !== "").flatMap((w) => w.split(/(?<=[-/–—_.:,;|])(?=\S)/))

/** The widest piece of a label: what a column must hold so no word breaks. */
export const widest = (measure: Text.Measure, font: Text.Font, text: string): number =>
  pieces(text).reduce((w, p) => Math.max(w, measure({ text: p, font }).width), 0)

/**
 * Numbers as people write them: thousands grouped, at most `digits` decimals, trailing zeros dropped (what
 * `toLocaleString("en-US", { maximumFractionDigits })` writes). Plain: a formatter per call took 84% of a pie's
 * draw (s4-9e), and the first `Intl.NumberFormat` of a process costs about 0.8 ms.
 */
export const formatNumber = (v: number, digits = 2): string => {
  const shortest = String(Math.abs(v))
  if (!Number.isFinite(v) || shortest.includes("e")) {
    return Number.isFinite(v) ? v.toLocaleString("en-US", { maximumFractionDigits: digits }) : String(v)
  }
  // Round the shortest decimal that reads back as `v`, half away from zero, as ICU does (1.005 is 1.01, not 1).
  const dot = shortest.indexOf(".")
  let [whole, part] = dot < 0 ? [shortest, ""] : [shortest.slice(0, dot), shortest.slice(dot + 1)]
  if (part.length > digits) {
    const up = part.charCodeAt(digits) >= 53
    part = part.slice(0, digits)
    if (up) {
      // Add one in the last kept place: trailing nines carry into the whole number, which may grow a digit.
      let n = whole + part
      let i = n.length - 1
      while (i >= 0 && n[i] === "9") i--
      n = i < 0
        ? `1${"0".repeat(n.length)}`
        : `${n.slice(0, i)}${String.fromCharCode(n.charCodeAt(i) + 1)}${"0".repeat(n.length - i - 1)}`
      ;[whole, part] = [n.slice(0, n.length - digits), n.slice(n.length - digits)]
    }
  }
  while (part.endsWith("0")) part = part.slice(0, -1)
  const sign = v < 0 || Object.is(v, -0) ? "-" : ""
  const grouped = whole.length > 3 ? whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",") : whole
  return `${sign}${grouped}${part === "" ? "" : `.${part}`}`
}

/** A share as a percentage: one decimal under 10%, none above; a share that rounds to 0.0% is `<0.1%`, never 0%. */
export const percent = (share: number): string =>
  share > 0 && share < 0.0005 ? "<0.1%" : `${formatNumber(share * 100, share < 0.1 ? 1 : 0)}%`

// ---------------------------------------------------------------------------------------------------------------
// Colours by contrast job
// ---------------------------------------------------------------------------------------------------------------

/** Series colours in order: the accent, the strong neutral, then Okabe-Ito hues apart from the accent's blue. */
// dprint-ignore: a list of tokens
const SERIES = ["accent", "strong", "categorical.5", "categorical.2", "categorical.6", "categorical.0", "categorical.1", "categorical.3"]
/** Slice colours: the Okabe-Ito order, blue first. */
// dprint-ignore: a list of tokens
export const SLICES = ["categorical.4", "categorical.0", "categorical.2", "categorical.5", "categorical.6", "categorical.1", "categorical.3", "categorical.7"]
const DASHES: ReadonlyArray<ReadonlyArray<number> | undefined> = [undefined, [6, 3], [2, 3], [8, 3, 2, 3]]

/** Contrast per look, by colour pair: a look is a value, and its colours' ratios never change. */
type Worst = { readonly ratio: number; readonly scheme: string }
const RATIOS = /*#__PURE__*/ new WeakMap<Look.Look, Map<string, Map<string, Worst>>>()
/** A label's colour per look, by fill, as `onFill` gives it. */
type Ink = readonly [token: string, swatch?: Scene.Swatch]
const INKS = /*#__PURE__*/ new WeakMap<Look.Look, Map<string, Ink>>()

export interface Paints {
  /** The scheme where two colours (tokens or CSS) are closest in contrast: the lowest ratio, Infinity when unknown. */
  readonly worst: (a: string, b: string) => { readonly ratio: number; readonly scheme: string }
  readonly ratio: (a: string, b: string) => number
  /** Colours for series; lines take only colours that pass 3:1 on the canvas in every scheme. */
  readonly series: (kinds: ReadonlyArray<"bar" | "line">) => ReadonlyArray<{
    readonly colour: string
    readonly dash?: ReadonlyArray<number> | undefined
  }>
  /** A fill under 3:1 on the canvas takes a 1 px edge outline (r11). */
  readonly outline: (fill: string) => Scene.Paint
  /**
   * A label's colour on `fill`: the first of the look's text colours that passes 4.5:1 on it in every scheme, else a
   * swatch of the first that does in each scheme, black and white after the look's, named as `Scenes.legible` names
   * its own. A token either way, never a literal colour, which the paint would take for an author's.
   */
  readonly onFill: (fill: string) => readonly [token: string, swatch?: Scene.Swatch]
}

export const paints = (look: Look.Look): Paints => {
  const cache = RATIOS.get(look) ?? new Map<string, Map<string, Worst>>()
  RATIOS.set(look, cache)
  const inks = INKS.get(look) ?? new Map<string, Ink>()
  INKS.set(look, inks)
  const schemes = Looks.schemesOf(look)
  const css = (c: string, p: Look.Palette) => Looks.colorOf(p, c) ?? Looks.colorOf(look.light, c) ?? c
  const worst = (a: string, b: string) => {
    const row = cache.get(a) ?? new Map<string, Worst>()
    let low = row.get(b)
    if (low !== undefined) return low
    low = { ratio: Infinity, scheme: "light" }
    for (const [scheme, p] of schemes) {
      const r = Color.ratio(css(a, p), css(b, p))
      if (r !== undefined && r < low.ratio) low = { ratio: r, scheme }
    }
    cache.set(a, row.set(b, low))
    return low
  }
  const ratio = (a: string, b: string) => worst(a, b).ratio
  const strong = (t: string) => ratio(t, "canvas") >= 3
  return {
    worst,
    ratio,
    series: (kinds) => {
      // One sequence for bars and lines, so no two series share a colour; a line skips colours under 3:1. Once every
      // colour is taken the sequence starts again, and lines then take a dash so they stay apart.
      const used = new Set<string>()
      let round = 0
      return kinds.map((k) => {
        const free = (t: string) => !used.has(t) && (k === "bar" || strong(t))
        if (!SERIES.some(free)) {
          used.clear()
          round++
        }
        const colour = SERIES.find(free) ?? "accent"
        used.add(colour)
        const dash = k === "line" ? DASHES[round % DASHES.length] : undefined
        return dash === undefined ? { colour } : { colour, dash }
      })
    },
    outline: (fill) =>
      ratio(fill, "canvas") < 3 ? { fill, stroke: "edge", strokeWidth: look.metrics.stroke.border } : { fill },
    onFill: (fill) => {
      const known = inks.get(fill)
      if (known !== undefined) return known
      const token = ["textOnAccent", "text"].find((c) => ratio(c, fill) >= 4.5)
      const reads = (p: Look.Palette) => (c: string) => (Color.ratio(css(c, p), css(fill, p)) ?? 0) >= 4.5
      const [light = "#000000", dark = light] = schemes.map(([, p]) =>
        css(["text", "textOnAccent", "#000000", "#ffffff"].find(reads(p)) ?? "#000000", p)
      )
      const ink: Ink = token !== undefined ? [token] : [`ink-${(light + dark).replace(/\W/g, "")}`, { light, dark }]
      inks.set(fill, ink)
      return ink
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Layout rules
// ---------------------------------------------------------------------------------------------------------------

/** A part a rule may name: its collection, its key and its element (for selectors). */
export interface Named {
  readonly collection: string
  readonly key: string
  readonly element: unknown
}

const isList = (t: Layout.Targets): t is ReadonlyArray<string> => Array.isArray(t)

/** The parts a rule's targets pick (as `collection/key`), plus plain names the chart knows (`pie`, `plot`). */
export const targetsOf = (targets: Layout.Targets, parts: ReadonlyArray<Named>, type: string): Array<string> =>
  isList(targets)
    ? targets.map((t) => {
      const p = parts.find((q) => t === q.key || t === `${q.collection}/${q.key}`)
      return p === undefined ? t : `${p.collection}/${p.key}`
    })
    : parts.filter((p) => picks(targets, type, p.collection, p.key, p.element)).map((p) => `${p.collection}/${p.key}`)

/** A problem, at `info` for what a form moved and `warning` for the rest. */
export const problem = (code: Problem.Problem["code"], at: string, message: string, more?: Partial<Problem.Problem>) =>
  ({ code, severity: INFO.includes(code) ? "info" : "warning", at, message, ...more }) satisfies Problem.Problem
const INFO: ReadonlyArray<string> = ["moved-label", "form-changed", "thinned-ticks", "wrapped"]

/** A lint's warning at `at`, with the fix that puts `value` there when there is one. */
export const warn = (
  code: Problem.Problem["code"],
  at: string,
  message: string,
  value?: Problem.Problem["expected"]
) => [
  problem(code, at, message, value === undefined ? {} : { fix: [{ op: "replace" as const, path: at, value }] })
]

/** A list cut or padded to `n`. */
export const fitted = <A>(list: ReadonlyArray<A>, n: number, fill: A): Array<A> => [
  ...list.slice(0, n),
  ...Array<A>(Math.max(0, n - list.length)).fill(fill)
]

/**
 * A chart's rules: the tags it does not honour (`unhonored`) and an engine it has none of (`unknown-engine`; its own
 * `layouts`, which its forms name, are not) said once; targets as part keys; numbers held to a sane range and said
 * as `unmet` when they were not (a Size of 10⁹ px).
 */
export const rules = (
  settings: Layout.Settings,
  parts: ReadonlyArray<Named>,
  type: string,
  honors: ReadonlyArray<Layout.Tag>,
  layouts: ReadonlyArray<string> = []
) => {
  const problems: Array<Problem.Problem> = []
  const all = settings.rules ?? []
  if (settings.engine !== undefined && !layouts.includes(settings.engine)) {
    const fix = [{ op: "remove" as const, path: "/layout/engine" }]
    problems.push(
      problem("unknown-engine", "/layout/engine", `a ${type} has its own layout, not ${settings.engine}`, { fix })
    )
  }
  all.forEach((r, i) => {
    if (!honors.includes(r._tag)) {
      problems.push(
        problem(
          "unhonored",
          `/layout/rules/${i}`,
          `a ${type} does not honour ${r._tag}; it honours ${honors.join(", ")}`
        )
      )
    }
  })
  const unmet = (r: Layout.Rule, why: string) => {
    const at = `/layout/rules/${Math.max(0, all.indexOf(r))}`
    if (!problems.some((p) => p.code === "unmet" && p.at === at)) {
      problems.push(problem("unmet", at, `${r._tag} not met: ${why}`))
    }
  }
  // A rule it honours that names no part, nor a name the chart knows (its own, `plot`, `legend`, `title`), does nothing.
  const known = (t: string) =>
    [type, "plot", "legend", "title"].includes(t) || parts.some((p) => t === `${p.collection}/${p.key}`)
  for (const r of all) {
    const names = r._tag === "Pin"
      ? [r.part]
      : r._tag === "Gap"
      ? [r.from, r.to]
      : r._tag === "Group"
      ? [r.group]
      : r._tag === "Port"
      ? r.lines
      : r.targets
    if (honors.includes(r._tag) && !targetsOf(names, parts, type).some(known)) unmet(r, "it names no part")
  }
  return {
    problems,
    unmet,
    targets: (t: Layout.Targets) => targetsOf(t, parts, type),
    of: <T extends Layout.Tag>(tag: T) =>
      all.filter((r): r is Extract<Layout.Rule, { readonly _tag: T }> => r._tag === tag),
    hold: (r: Layout.Rule, v: number, [lo, hi]: readonly [number, number]) => {
      const h = Math.min(hi, Math.max(lo, v))
      if (h !== v) unmet(r, `${v} is held to ${h}`)
      return h
    }
  }
}

export type Rules = ReturnType<typeof rules>

/** Finds the last `Size` rule targeting `target`, reporting any rule matching none of `allow` as unmet. */
export const sizeRule = (
  r: Rules,
  target: string,
  why: string,
  allow: (k: string) => boolean = (k) => k === target
) => {
  const all = r.of("Size")
  for (const rule of all) if (!r.targets(rule.targets).some(allow)) r.unmet(rule, why)
  return all.findLast((rule) => r.targets(rule.targets).includes(target))
}

/** Reads a `Gap` rule between `from` and `to`, clamped to `[0, max]`, else `fallback`. */
export const gapOf = (r: Rules, from: string, to: string, fallback: number, max: number): number => {
  const rule = r.of("Gap").find((q) => q.from === from && q.to === to)
  return rule === undefined ? fallback : r.hold(rule, rule.min, [0, max])
}

/** Resolves `Nudge` rules into a `key -> [dx, dy]` px offset map (clamped to ±50 em). */
export const nudges = (r: Rules, em: number): Map<string, readonly [number, number]> => {
  const moved = new Map<string, readonly [number, number]>()
  for (const rule of r.of("Nudge")) {
    const by = [r.hold(rule, rule.dx ?? 0, [-50, 50]) * em, r.hold(rule, rule.dy ?? 0, [-50, 50]) * em] as const
    for (const k of r.targets(rule.targets)) moved.set(k, by)
  }
  return moved
}

/** Shifts marks whose `part` (or `id` when `includeId`), or any `parts` entry, appears in `moved`. */
export const applyNudges = (
  marks: ReadonlyArray<Scene.Mark>,
  moved: ReadonlyMap<string, readonly [number, number]>,
  includeId = false
): Array<Scene.Mark> =>
  moved.size === 0 ? [...marks] : marks.map((k) => {
    const key = includeId ? k.part ?? k.id : k.part
    const by = (key === undefined ? undefined : moved.get(key)) ??
      k.parts?.map((q) => moved.get(q)).find((b) => b !== undefined)
    return by === undefined ? k : Scenes.move(k, by[0], by[1])
  })

/** A mark moved by `dx`, `dy`. */
export const move = Scenes.move

// ---------------------------------------------------------------------------------------------------------------
// Marks
// ---------------------------------------------------------------------------------------------------------------

/** The model part, morph key and data row a mark draws, and other parts it draws too (a bar's series). */
export interface Tags {
  readonly part?: string | undefined
  readonly key?: string | undefined
  readonly row?: number | undefined
  readonly parts?: ReadonlyArray<string> | undefined
}

/** The tags a mark carries, the unset left out; most marks carry all three. */
const tags = (t: Tags | undefined): Tags =>
  t === undefined
    ? {}
    : t.part !== undefined && t.key !== undefined && t.row !== undefined && t.parts === undefined
    ? { part: t.part, key: t.key, row: t.row }
    : {
      ...(t.part === undefined ? {} : { part: t.part }),
      ...(t.key === undefined ? {} : { key: t.key }),
      ...(t.row === undefined ? {} : { row: t.row }),
      ...(t.parts === undefined ? {} : { parts: t.parts })
    }

/** Where a label goes and how it reads: its box's top, `x` at its start (the default), middle or end. */
export interface At {
  readonly x: number
  readonly top: number
  readonly anchor?: Scene.Text["anchor"] | undefined
  readonly role?: Scene.Role | undefined
  readonly fill?: string | undefined
}

/** A measured label: a `label` in `text` colour unless `at` says otherwise. */
export const text = (id: string, box: Text.Box, font: Text.Font, at: At, t?: Tags): Scene.Text => ({
  ...D.text(id, undefined, at.role ?? "label", box, font, [at.x, at.top], at.fill, at.anchor),
  ...tags(t)
})

/**
 * An arc as cubics of at most a quarter turn, appended to `out` (which ends at the arc's start). Angles in radians
 * from twelve o'clock, clockwise.
 */
export const arc = (out: Array<number>, cx: number, cy: number, r: number, a0: number, a1: number): Array<number> => {
  const n = Math.max(1, Math.ceil(Math.abs(a1 - a0) / (Math.PI / 2) - 1e-9))
  for (let i = 0; i < n; i++) {
    const [s, e] = [a0 + ((a1 - a0) * i) / n, a0 + ((a1 - a0) * (i + 1)) / n]
    const k = (4 / 3) * Math.tan((e - s) / 4) * r
    const [x0, y0, x3, y3] = [cx + Math.sin(s) * r, cy - Math.cos(s) * r, cx + Math.sin(e) * r, cy - Math.cos(e) * r]
    out.push(x0 + k * Math.cos(s), y0 + k * Math.sin(s), x3 - k * Math.cos(e), y3 - k * Math.sin(e), x3, y3)
  }
  return out
}

/** An outline as a mark. */
export const path = (id: string, role: Scene.Role, o: Scene.Outline, paint: Scene.Paint, t?: Tags): Scene.Path => ({
  ...D.path(id, role, undefined, o.points, paint, o.closed),
  ...tags(t)
})

export const rect = (id: string, role: Scene.Role, b: Box, paint: Scene.Paint, t?: Tags, radius = 0): Scene.Rect => ({
  ...D.rect(id, role, undefined, [b.x, b.y, b.width, b.height], paint, radius),
  ...tags(t)
})

/** Measures `title` when non-empty and returns its box and title mark at `(margin, margin)`. */
export const heading = (
  measure: Text.Measure,
  m: Look.Metrics,
  title: string | undefined,
  margin: number,
  max: number
) => D.heading(measure, m, title, margin, max, 0)

/** A polyline as an open outline of straight cubics. */
export const line = (id: string, role: Scene.Role, xy: ReadonlyArray<number>, paint: Scene.Paint, t?: Tags) =>
  path(id, role, { points: D.poly(xy), closed: false }, paint, t)

/** A circle mark, with optional tags and accessible `label`. */
export const circle = (
  id: string,
  role: Scene.Role,
  [cx, cy, r]: readonly [number, number, number],
  paint: Scene.Paint,
  t?: Tags,
  label?: string
): Scene.Ellipse => ({
  ...D.circle(id, role, undefined, cx, cy, r, paint),
  ...tags(t),
  ...(label === undefined ? {} : { label })
})

/** A canvas-coloured box under a label that crosses grid lines (r11). */
export const halo = (id: string, b: Box, pad: number, t?: Tags): Scene.Rect =>
  rect(id, "label", { ...b, x: b.x - pad, width: b.width + 2 * pad }, { fill: "canvas" }, t, pad)

/**
 * Places boxes along one axis, in order and `gap` apart, as near their wished starts as that allows (least squares,
 * by pooling adjacent violators): a crowd spreads both ways round where it wants to be.
 */
export const spread = (wish: ReadonlyArray<number>, size: ReadonlyArray<number>, gap: number): Array<number> => {
  const offset: Array<number> = []
  let sum = 0
  for (const s of size) [offset[offset.length], sum] = [sum, sum + s + gap]
  const blocks: Array<{ total: number; n: number }> = []
  wish.forEach((w, i) => {
    blocks.push({ total: w - (offset[i] ?? 0), n: 1 })
    for (let b = blocks.length; b > 1; b = blocks.length) {
      const [x, y] = [blocks[b - 2] ?? { total: 0, n: 1 }, blocks[b - 1] ?? { total: 0, n: 1 }]
      if (x.total / x.n <= y.total / y.n) break
      blocks.splice(b - 2, 2, { total: x.total + y.total, n: x.n + y.n })
    }
  })
  return blocks.flatMap((b) => Array.from({ length: b.n }, () => b.total / b.n)).map((v, i) => v + (offset[i] ?? 0))
}

// ---------------------------------------------------------------------------------------------------------------
// Legends
// ---------------------------------------------------------------------------------------------------------------

export interface LegendItem extends Tags {
  readonly id: string
  readonly text: string
  readonly swatch: "box" | "line"
  readonly paint: Scene.Paint
}

/** Where legend items go in rows from `x`, wrapping at `maxWidth`, and the height they take. Nothing is left out. */
export const legendFlow = (
  texts: ReadonlyArray<string>,
  at: { readonly x: number; readonly top: number; readonly maxWidth: number },
  m: Look.Metrics,
  measure: Text.Measure
) => {
  const [font, g] = [fontOf(m, "caption"), m.space.grid]
  const flow = flowWrap(at.x, at.top, at.maxWidth, 5 * g, g)
  const out = texts.map((t) => {
    const box = measure({ text: t, font, maxWidth: Math.max(3 * g, at.maxWidth - 5 * g) })
    const [x, top] = flow.place(5 * g + box.width, box.height)
    return { x, top, box }
  })
  return { at: out, height: flow.bottom() - at.top }
}

/**
 * Legend marks: a swatch (a box, or a line for a line series) and the series' name for each item. A box whose series
 * is dashed is drawn as its dashed outline, so two series in one colour read apart.
 */
export const legend = (
  items: ReadonlyArray<LegendItem>,
  at: { readonly x: number; readonly top: number; readonly maxWidth: number },
  m: Look.Metrics,
  measure: Text.Measure
) => {
  const [font, g] = [fontOf(m, "caption"), m.space.grid]
  const flow = legendFlow(items.map((i) => i.text), at, m, measure)
  const marks: Array<Scene.Mark> = []
  items.forEach((it, i) => {
    const { x, top, box } = flow.at[i] ?? { x: 0, top: 0, box: measure({ text: "", font }) }
    const mid = top + m.type.caption.line / 2
    if (it.swatch === "box") {
      const { fill, dash } = it.paint
      const paint = dash === undefined ? it.paint : { fill: "none", stroke: fill, strokeWidth: m.stroke.emphasis, dash }
      marks.push(rect(`${it.id}.swatch`, "legend", { x, y: mid - g, width: 3 * g, height: 2 * g }, paint, it, 2))
    } else {
      const stroke = it.paint.stroke ?? it.paint.fill
      const paint = { stroke, strokeWidth: m.stroke.emphasis, ...(it.paint.dash ? { dash: it.paint.dash } : {}) }
      marks.push(line(`${it.id}.swatch`, "legend", [x, mid, x + 3 * g, mid], paint, it))
    }
    marks.push(text(`${it.id}.text`, box, font, { x: x + 5 * g, top, role: "legend", fill: "text2" }, it))
  })
  return { marks, height: flow.height }
}

// ---------------------------------------------------------------------------------------------------------------
// The scene
// ---------------------------------------------------------------------------------------------------------------

/** The scene a chart returns: rule problems on `layout`, what the drawing moved on `fit`; fitting fills the rest. */
export const finish = (o: {
  readonly type: string
  readonly width: number
  readonly height: number
  readonly marks: ReadonlyArray<Scene.Mark>
  readonly title: string | undefined
  readonly description: string
  readonly layout: ReadonlyArray<Problem.Problem>
  readonly problems: ReadonlyArray<Problem.Problem>
  readonly points?: Readonly<Record<string, Scene.Point>> | undefined
  readonly palette?: Readonly<Record<string, Scene.Swatch>> | undefined
}): Scene.Scene => {
  const base = Scenes.empty(Math.ceil(o.width), Math.ceil(o.height))
  return {
    ...base,
    type: o.type,
    marks: o.marks,
    title: o.title ?? "",
    description: o.description,
    engine: o.type,
    layout: o.layout,
    points: o.points ?? {},
    palette: o.palette ?? base.palette,
    fit: { ...base.fit, problems: o.problems }
  }
}
