/**
 * Venn diagram, part 2 of 4: the drawing and its form. Type-only imports of the model: no Schema here.
 *
 * Each set a faint circle with an area in proportion to its size, outlined in its colour; the circles placed so
 * each overlap shares about the area it states (layout.ts). Each region's words (a set's label or id, an overlap's
 * label, then its texts, smaller) at the region's roomiest point, or across the circles when others all but cover
 * it; what is wider than its region wraps between words. The largest circle is 100 px across its radius, grown (to
 * 1.6 times) until every region holds its words, and drawn no wider than the room, down to 220 px across.
 *
 * Styles, as Mermaid's: `fill`, `fill-opacity`, `stroke` and `stroke-width` on a set or an overlap (an overlap with
 * a fill is drawn over the circles), `color` and `font-weight` on its words or a text's. Rules: `Nudge` moves a
 * set's circle and words, an overlap's, or a text. One form.
 *
 * @since 1.0.0
 */
import type * as Diagram from "../../Diagram.ts"
import type * as Fit from "../../Fit.ts"
import * as Chart from "../../internal/chart.ts"
import * as Color from "../../internal/color.ts"
import { escape } from "../../internal/keys.ts"
import * as Looks from "../../internal/look.ts"
import { styled } from "../../internal/order.ts"
import * as Run from "../../internal/run.ts"
import type * as Look from "../../Look.ts"
import type * as Problem from "../../Problem.ts"
import type * as Scene from "../../Scene.ts"
import type * as Text from "../../Text.ts"
import * as Layout from "./layout.ts"
import type { Overlap, Venn, VennSet } from "./model.ts"

const [RADIUS, GROWTH, LEAST] = [100, 1.6, 220]
const COLOURS = ["fill", "stroke", "color"]
const size = (s: VennSet) => s.size ?? 10
const area = (o: Overlap) => o.size ?? 10 / new Set(o.sets).size ** 2
const named = (s: VennSet) => (s.label === undefined || s.label === "" ? s.id : `${s.label} (${s.id})`)
/** A number from a style, in range, or undefined. */
const num = (v: string | undefined, hi: number) => {
  const n = Number.parseFloat(v ?? "")
  return Number.isFinite(n) && n >= 0 ? Math.min(n, hi) : undefined
}
/** A colour the drawing can paint, or undefined (the lint says so). */
const css = (c: string | undefined) => (c !== undefined && Color.rgba(c) !== undefined ? c : undefined)
/** Each text's mark key: its id, `#2` for a repeat (the core says a repeat is an error; the drawing still draws it). */
const textKeys = (model: Venn) => {
  const seen = new Map<string, number>()
  return (model.texts ?? []).map((t) => {
    const n = (seen.get(t.id) ?? 0) + 1
    seen.set(t.id, n)
    return n === 1 ? t.id : `${t.id}#${n}`
  })
}

/** Alt text: the title, the kind, each set and overlap with its size, and where each text is written. */
export const describe = (model: Venn): string => {
  const [n, k] = [model.sets.length, model.overlaps?.length ?? 0]
  const parts = [
    ...model.sets.map((s) => `${named(s)} ${Chart.formatNumber(size(s))}`),
    ...(model.overlaps ?? []).map((o) =>
      `${o.sets.join(" and ")}${o.label === undefined ? "" : `: ${o.label}`} ${Chart.formatNumber(area(o))}`
    ),
    ...(model.texts ?? []).map((t) => `${t.label ?? t.id} in ${t.in.join(" and ")}`)
  ]
  return `${model.title === undefined ? "" : `${model.title}: `}a Venn diagram of ${n} set${n === 1 ? "" : "s"}${
    k === 0 ? "" : ` and ${k} overlap${k === 1 ? "" : "s"}`
  }${parts.length === 0 ? "" : `: ${parts.join("; ")}`}.`
}

export const lint: ReadonlyArray<Diagram.Lint<Venn>> = [
  (model) => (model.sets.length === 0 ? Chart.warn("venn/empty", "/sets", "the diagram has no sets to draw") : []),
  (model) => {
    const sizes = new Map(model.sets.map((s) => [s.id, size(s)]))
    return [
      ...model.sets.flatMap((s) =>
        size(s) > 0
          ? []
          : Chart.warn("venn/size", `/sets/${escape(s.id)}/size`, `${s.id}'s size ${s.size} is not above 0`)
      ),
      ...(model.overlaps ?? []).flatMap((o, i) => {
        const at = `/overlaps/#${i}/size`
        const least = Math.min(...o.sets.map((id) => sizes.get(id) ?? Infinity))
        return !(area(o) > 0)
          ? Chart.warn("venn/size", at, `the overlap of ${o.sets.join(", ")} has the size ${o.size}, not above 0`)
          : area(o) > least
          ? Chart.warn("venn/big", at, `the overlap of ${o.sets.join(", ")} is larger than its smallest set`, least)
          : []
      })
    ]
  },
  (model) => {
    const ids = new Set([...model.sets.map((s) => s.id), ...(model.texts ?? []).map((t) => t.id)])
    const regions = new Set([
      ...model.sets.map((s) => Layout.keyOf([s.id])),
      ...(model.overlaps ?? []).map((o) => Layout.keyOf(o.sets))
    ])
    return (model.styles ?? []).flatMap((r, i) => [
      ...(regions.has(Layout.keyOf(r.on)) || (r.on.length === 1 && ids.has(r.on[0] ?? ""))
        ? []
        : Chart.warn("venn/style", `/styles/${i}/on`, `the style on ${r.on.join(", ")} names no set, overlap or text`)),
      ...COLOURS.flatMap((key) =>
        r.style[key] === undefined || css(r.style[key]) !== undefined
          ? []
          : Chart.warn("venn/color", `/styles/${i}/style/${key}`, `${r.style[key]} is not a CSS colour`)
      )
    ])
  }
]

type Line = {
  readonly text: string
  readonly font: Text.Font
  readonly id: string
  readonly part: string
  fill?: string
}
type Region = {
  readonly key: string
  readonly part: string
  readonly inside: ReadonlyArray<number>
  readonly style: Readonly<Record<string, string>>
  readonly row: number
  spot: Layout.Spot
  lines: Array<Line & { box: Text.Box }>
}

/**
 * The regions the diagram states (each set, then each overlap of two or more sets that are there), their circles,
 * and each region's words at its roomiest point; what cannot be placed is said `omitted`.
 */
const place = (
  model: Venn,
  measure: Text.Measure,
  m: Look.Metrics,
  keys: ReadonlyArray<string>,
  omit: (at: string, why: string) => void
) => {
  // Styles for one target add up, later declarations winning.
  const declared = new Map<string, Record<string, string>>()
  for (const r of model.styles ?? []) {
    declared.set(Layout.keyOf(r.on), { ...declared.get(Layout.keyOf(r.on)), ...r.style })
  }
  const styleOf = (ids: ReadonlyArray<string>) => declared.get(Layout.keyOf(ids)) ?? {}
  const fontOf = (step: Chart.Step, st: Readonly<Record<string, string>>) =>
    Chart.fontOf(m, step, ["bold", "600", "700"].includes(st["font-weight"] ?? "") ? { weight: 600 } : {})
  // The regions the diagram states: each set, then each overlap of two or more sets that are there.
  const unique = new Map(model.sets.map((s, i) => [s.id, { s, i }]))
  const stated = new Map<
    string,
    { sets: ReadonlyArray<string>; size: number; part: string; row: number; text?: string }
  >()
  for (const { s, i } of unique.values()) {
    stated.set(Layout.keyOf([s.id]), {
      sets: [s.id],
      size: size(s),
      part: `sets/${s.id}`,
      row: i,
      text: s.label || s.id
    })
  }
  ;(model.overlaps ?? []).forEach((o, i) => {
    const ids = [...new Set(o.sets)].sort()
    const part = `overlaps/#${i}`
    if (ids.length < 2) return omit(`/${part}`, "an overlap is where two or more sets meet; it names fewer")
    const lost = ids.filter((id) => !unique.has(id))
    if (lost.length > 0) return omit(`/${part}`, `the overlap names ${lost.join(", ")}, which no set is`)
    const before = stated.get(Layout.keyOf(ids))
    if (before !== undefined) {
      omit(`/${before.part}`, `the overlap of ${ids.join(", ")} is stated again; the later is drawn`)
    }
    stated.set(Layout.keyOf(ids), { sets: ids, size: area(o), part, row: i, ...(o.label ? { text: o.label } : {}) })
  })
  const circles = Layout.circles([...stated.values()])
  const index = new Map(circles.map((c, i) => [c.id, i]))
  // Circles that touch each circle: only those can cut into a region of it.
  const neighbours = circles.map((a, i) =>
    circles.flatMap((b, j) => (j !== i && Math.hypot(a.x - b.x, a.y - b.y) < a.r + b.r ? [j] : []))
  )
  const regions = new Map<string, Region>()
  for (const [key, r] of stated) {
    const inside = r.sets.map((id) => index.get(id) ?? 0)
    const smallest = inside.reduce((s, i) => ((circles[i]?.r ?? 0) < (circles[s]?.r ?? 0) ? i : s), inside[0] ?? 0)
    const others = (neighbours[smallest] ?? []).filter((i) => !inside.includes(i))
    let spot = Layout.spot(circles, inside, others)
    // A region that other circles cover, or all but cover, is written across them instead.
    if (others.length > 0 && spot.margin < (circles[smallest]?.r ?? 0) * 0.2) spot = Layout.spot(circles, inside, [])
    const style = styleOf(r.sets)
    const lines: Array<Line> = r.text === undefined || r.text === ""
      ? []
      : [{
        text: r.text,
        font: fontOf(r.sets.length === 1 ? "label" : "body", style),
        id: `${r.part}.label`,
        part: r.part
      }]
    regions.set(key, {
      key,
      part: r.part,
      inside,
      style,
      row: r.row,
      spot,
      lines: lines.map((l) => ({ ...l, box: measure(l) }))
    })
  }
  ;(model.texts ?? []).forEach((t, i) => {
    const part = `texts/${keys[i] ?? ""}`
    if (t.in.length === 0) return omit(`/texts/${escape(keys[i] ?? "")}`, `${t.id} is written in no set`)
    const region = regions.get(Layout.keyOf(t.in))
    if (region === undefined) {
      return omit(`/texts/${escape(keys[i] ?? "")}`, `${t.id} is written where the diagram states no region`)
    }
    const line = { text: t.label ?? t.id, font: fontOf("caption", styleOf([t.id])), id: part, part }
    region.lines.push({ ...line, box: measure(line) })
  })
  return { unique, circles, regions, styleOf }
}

export const drawing: Diagram.Drawing<Venn> = (model, context) => {
  const { look, measure, settings } = context
  const [m, ink] = [look.metrics, Chart.paints(look)]
  const [g, em] = [m.space.grid, m.type.body.size]
  const keys = textKeys(model)
  const parts = [
    ...model.sets.map((s) => ({ collection: "sets", key: s.id, element: s })),
    ...(model.overlaps ?? []).map((o, i) => ({ collection: "overlaps", key: `#${i}`, element: o })),
    ...(model.texts ?? []).map((t, i) => ({ collection: "texts", key: keys[i] ?? "", element: t }))
  ]
  const rules = Chart.rules(settings, parts, "venn", ["Nudge"])
  const moved = new Map<string, [number, number]>()
  for (const r of rules.of("Nudge")) {
    const by: [number, number] = [rules.hold(r, r.dx ?? 0, [-50, 50]) * em, rules.hold(r, r.dy ?? 0, [-50, 50]) * em]
    for (const k of rules.targets(r.targets)) moved.set(k, by)
  }
  // The look's rules under the styles: a set's circle and an overlap take fill, opacity (the fill's), stroke,
  // strokeWidth and dash, words `color`; `hidden` leaves a part out but keeps its place. What else a rule sets is said
  // `unhonored` (the kit's `styled`, which paints nothing here: `(?!)` names no mark).
  const style = Looks.styler(look, "venn")
  const byPart = new Map(parts.map((p) => [`${p.collection}/${p.key}`, p]))
  const looks = (part: string, role: string): Look.Style => {
    const p = byPart.get(part)
    return p === undefined ? {} : style(p.collection, p.key, p.element, role)
  }
  const width = (w: Look.Style["strokeWidth"]) => (typeof w === "string" ? m.stroke[w] : w)
  const keyed = () => parts.map((p) => [p.collection, p.key, p.element, `${p.collection}/${p.key}`] as const)
  const problems: Array<Problem.Problem> = [...styled(look, "venn", keyed, model.look?.rules, /(?!)/).problems]
  const omit = (at: string, why: string) => void problems.push(Chart.problem("omitted", at, why))
  const { unique, circles, regions, styleOf } = place(model, measure, m, keys, omit)
  // Lengths so far are in the layout's units. The largest circle gets the set radius, grown (within limits) until
  // every region holds its words; in a room, the circles are drawn across it and no wider, down to the least.
  const largest = Math.max(0, ...circles.map((c) => c.r))
  let scale = largest > 0 ? RADIUS / largest : 1
  const block = (r: Region) => ({
    width: Math.max(0, ...r.lines.map((l) => l.box.width)),
    height: r.lines.reduce((s, l) => s + l.box.height, 0)
  })
  const growth = [...regions.values()].reduce((most, r) => {
    const b = block(r)
    return r.spot.margin <= 0
      ? most
      : Math.max(most, Math.min((Math.hypot(b.width, b.height) / 2 + 4) / (r.spot.margin * scale), GROWTH))
  }, 1)
  scale *= growth
  const { width: room, margin } = Chart.room(context, "venn", Infinity)
  const span = circles.length === 0
    ? 1
    : Math.max(...circles.map((c) => c.x + c.r)) - Math.min(...circles.map((c) => c.x - c.r))
  if (Number.isFinite(room)) scale = Math.min(scale, Math.max(LEAST, room - 2 * margin) / span)
  // What is still too wide for its region wraps to it, between words.
  for (const r of regions.values()) {
    const wrap = Math.max(r.spot.margin * scale * 1.8, 72)
    r.lines = r.lines.map((l) =>
      l.box.width > wrap
        ? { ...l, box: measure({ ...l, maxWidth: Math.max(wrap, Chart.widest(measure, l.font, l.text)) }) }
        : l
    )
  }
  let [minX, minY, maxX, maxY] = circles.length === 0 ? [0, 0, 0, 0] : [Infinity, Infinity, -Infinity, -Infinity]
  for (const c of circles) {
    ;[minX, minY] = [Math.min(minX, (c.x - c.r) * scale), Math.min(minY, (c.y - c.r) * scale)]
    ;[maxX, maxY] = [Math.max(maxX, (c.x + c.r) * scale), Math.max(maxY, (c.y + c.r) * scale)]
  }
  for (const r of regions.values()) {
    const b = block(r)
    ;[minX, maxX] = [Math.min(minX, r.spot.x * scale - b.width / 2), Math.max(maxX, r.spot.x * scale + b.width / 2)]
    ;[minY, maxY] = [Math.min(minY, r.spot.y * scale - b.height / 2), Math.max(maxY, r.spot.y * scale + b.height / 2)]
  }
  const titleFont = Chart.fontOf(m, "title")
  const title = model.title === undefined || model.title === ""
    ? undefined
    : measure({ text: model.title, font: titleFont, maxWidth: (Number.isFinite(room) ? room : 2000) - 2 * margin })
  const head = title === undefined ? 0 : title.height + 3 * g
  const inner = Math.max(maxX - minX, title?.width ?? 0)
  const [ox, oy] = [margin + (inner - (maxX - minX)) / 2 - minX, margin + head - minY]
  const marks: Array<Scene.Mark> = []
  if (title !== undefined) marks.push(Chart.text("title", title, titleFont, { x: margin, top: margin, role: "title" }))
  const tones = ink.series(circles.map(() => "bar"))
  circles.forEach((c, i) => {
    const r = regions.get(Layout.keyOf([c.id]))
    const set = unique.get(c.id)
    if (r === undefined || set === undefined) return
    const [tone, st, s] = [tones[i]?.colour ?? "accent", r.style, looks(r.part, "node")]
    const tags = { part: r.part, key: c.id, row: set.i }
    const at = { cx: c.x * scale + ox, cy: c.y * scale + oy, rx: c.r * scale, ry: c.r * scale }
    const label = `${named(set.s)}: ${Chart.formatNumber(size(set.s))}`
    const fill = { fill: css(st["fill"]) ?? s.fill ?? tone, opacity: num(st["fill-opacity"], 1) ?? s.opacity ?? 0.2 }
    marks.push({ _tag: "Ellipse", id: r.part, role: "node", ...tags, ...at, paint: fill, label })
    const stroke = {
      fill: "none",
      stroke: css(st["stroke"]) ?? s.stroke ?? tone,
      strokeWidth: num(st["stroke-width"], 20) ?? width(s.strokeWidth) ?? 1,
      ...(s.dash === undefined ? {} : { dash: s.dash })
    }
    marks.push({ _tag: "Ellipse", id: `${r.part}.outline`, role: "node", ...tags, ...at, paint: stroke })
  })
  // An overlap is drawn as its own region, filled only when a style gives it a fill; the circles show the rest.
  for (const r of regions.values()) {
    if (r.inside.length < 2) continue
    const outline = Layout.region(
      r.inside.flatMap((i) => circles[i] ?? []).map((c) => ({
        ...c,
        x: c.x * scale + ox,
        y: c.y * scale + oy,
        r: c.r * scale
      }))
    )
    if (outline === undefined) {
      omit(`/${r.part}`, "the circles as placed do not meet, so the overlap has no region")
      continue
    }
    const [st, s] = [r.style, looks(r.part, "group")]
    const [line, opacity] = [css(st["stroke"]) ?? s.stroke, num(st["fill-opacity"], 1) ?? s.opacity]
    const paint = {
      fill: css(st["fill"]) ?? s.fill ?? "none",
      ...(line === undefined
        ? {}
        : { stroke: line, strokeWidth: num(st["stroke-width"], 20) ?? width(s.strokeWidth) ?? 1 }),
      ...(line === undefined || s.dash === undefined ? {} : { dash: s.dash }),
      ...(opacity === undefined ? {} : { opacity })
    }
    marks.push(Chart.path(r.part, "group", outline, paint, { part: r.part, key: r.part.slice(9), row: r.row }))
  }
  for (const r of regions.values()) {
    let top = r.spot.y * scale + oy - block(r).height / 2
    for (const l of r.lines) {
      const own = l.part === r.part ? r.style : styleOf([l.part.slice(6)])
      const fill = css(own["color"]) ?? looks(l.part, "label").color
      const tags = { part: l.part, key: l.part.slice(l.part.indexOf("/") + 1), row: r.row }
      marks.push(
        Chart.text(l.id, l.box, l.font, {
          x: r.spot.x * scale + ox,
          top,
          anchor: "middle",
          ...(fill === undefined ? {} : { fill })
        }, tags)
      )
      if (css(own["color"]) !== undefined && ink.ratio(css(own["color"]) ?? "", "canvas") < 4.5) {
        problems.push(Chart.problem("low-contrast", `/${l.part}`, `${l.text} in ${fill} is under 4.5:1 on the canvas`))
      }
      top += l.box.height
    }
  }
  const all = marks.flatMap((k) => {
    const by = k.part === undefined ? undefined : moved.get(k.part)
    if (k.part !== undefined && looks(k.part, k.role).hidden === true) return []
    return by === undefined ? [k] : [Chart.move(k, ...by)]
  })
  return Run.done(Chart.finish({
    type: "venn",
    width: inner + 2 * margin,
    height: maxY - minY + head + 2 * margin,
    marks: all,
    title: model.title,
    description: model.description ?? describe(model),
    layout: rules.problems,
    problems
  }))
}

/** One form: the circles give up width to their room. */
export const forms: ReadonlyArray<Fit.Form<Venn>> = [{ name: "circles", settings: () => ({}), tight: false }]

/** The Schema-free members: `Diagram.draw(drawable)` draws a Venn diagram; `index.ts` builds the type from them. */
export const drawable: Diagram.Drawable<Venn> = { name: "venn", drawing, forms, engines: [], lint }
