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
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Fit from "@effect-diagram/core/Fit"
import * as Chart from "@effect-diagram/core/kit/Chart"
import * as D from "@effect-diagram/core/kit/Draw"
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Problem from "@effect-diagram/doc/Problem"
import type * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as JsonPointer from "effect/JsonPointer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as String from "effect/String"
import * as Layout from "./layout.ts"
import type { Overlap, Venn, VennSet } from "./model.ts"

const RADIUS = 100
const GROWTH = 1.6
const LEAST = 220
const COLOURS = ["fill", "stroke", "color"]
const size = (s: VennSet) => s.size ?? 10
const area = (o: Overlap) => o.size ?? 10 / new Set(o.sets).size ** 2
const named = (s: VennSet) => (s.label === undefined || s.label === "" ? s.id : `${s.label} (${s.id})`)
/** A number from a style, in range, or undefined. */
const num = (v: string | undefined, hi: number) => {
  const n = globalThis.Number.parseFloat(v ?? "")
  return globalThis.Number.isFinite(n) && n >= 0 ? Math.min(n, hi) : undefined
}
const css = Chart.cssColor
/** Each text's mark key: its id, `#2` for a repeat (the core says a repeat is an error; the drawing still draws it). */
const textKeys = (model: Venn) => {
  const seen = new Map<string, number>()
  return Array.map(model.texts ?? [], (t) => {
    const n = (seen.get(t.id) ?? 0) + 1
    seen.set(t.id, n)
    return n === 1 ? t.id : `${t.id}#${n}`
  })
}

/** Alt text: the title, the kind, each set and overlap with its size, and where each text is written. */
export const describe = (model: Venn): string => {
  const overlaps = model.overlaps ?? []
  return D.says({
    title: model.title,
    kind: "Venn diagram",
    counts: [
      [model.sets.length, "set", "sets"],
      ...(overlaps.length === 0 ? [] : [[overlaps.length, "overlap", "overlaps"] as const])
    ],
    items: [
      ...Array.map(model.sets, (s) => `${named(s)} ${Chart.formatNumber(size(s))}`),
      ...Array.map(
        overlaps,
        (o) =>
          `${Array.join(o.sets, " and ")}${o.label === undefined ? "" : `: ${o.label}`} ${Chart.formatNumber(area(o))}`
      ),
      ...Array.map(model.texts ?? [], (t) => `${t.label ?? t.id} in ${Array.join(t.in, " and ")}`)
    ],
    most: Infinity
  })
}

export const lint: ReadonlyArray<Diagram.Lint<Venn>> = [
  (model) => (model.sets.length === 0 ? Chart.warn("venn/empty", "/sets", "the diagram has no sets to draw") : []),
  (model) => {
    const sizes = new Map(Array.map(model.sets, (s) => [s.id, size(s)]))
    return [
      ...Array.flatMap(model.sets, (s) =>
        size(s) > 0
          ? []
          : Chart.warn(
            "venn/size",
            `/sets/${JsonPointer.escapeToken(s.id)}/size`,
            `${s.id}'s size ${s.size} is not above 0`
          )),
      ...Array.flatMap(model.overlaps ?? [], (o, i) => {
        const at = `/overlaps/#${i}/size`
        const least = Number.ReducerMin.combineAll(Array.map(o.sets, (id) => sizes.get(id) ?? Infinity))
        return !(area(o) > 0)
          ? Chart.warn(
            "venn/size",
            at,
            `the overlap of ${Array.join(o.sets, ", ")} has the size ${o.size}, not above 0`
          )
          : area(o) > least
          ? Chart.warn(
            "venn/big",
            at,
            `the overlap of ${Array.join(o.sets, ", ")} is larger than its smallest set`,
            least
          )
          : []
      })
    ]
  },
  (model) => {
    const ids = new Set([...Array.map(model.sets, (s) => s.id), ...Array.map(model.texts ?? [], (t) => t.id)])
    const regions = new Set([
      ...Array.map(model.sets, (s) => Layout.keyOf([s.id])),
      ...Array.map(model.overlaps ?? [], (o) => Layout.keyOf(o.sets))
    ])
    return Array.flatMap(model.styles ?? [], (r, i) => [
      ...(regions.has(Layout.keyOf(r.on)) || (r.on.length === 1 && ids.has(r.on[0] ?? ""))
        ? []
        : Chart.warn(
          "venn/style",
          `/styles/${i}/on`,
          `the style on ${Array.join(r.on, ", ")} names no set, overlap or text`
        )),
      ...Array.flatMap(COLOURS, (key) =>
        r.style[key] === undefined || css(r.style[key]) !== undefined
          ? []
          : Chart.warn("venn/color", `/styles/${i}/style/${key}`, `${r.style[key]} is not a CSS colour`))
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
  const fontOf = (step: D.Step, st: Readonly<Record<string, string>>) =>
    D.fontOf(m, step, ["bold", "600", "700"].includes(st["font-weight"] ?? "") ? { weight: 600 } : {})
  // The regions the diagram states: each set, then each overlap of two or more sets that are there.
  const unique = new Map(Array.map(model.sets, (s, i) => [s.id, { s, i }]))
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
  Array.forEach(model.overlaps ?? [], (o, i) => {
    const ids = Array.dedupe(o.sets).sort()
    const part = `overlaps/#${i}`
    if (ids.length < 2) return omit(`/${part}`, "an overlap is where two or more sets meet; it names fewer")
    const lost = Array.filter(ids, (id) => !unique.has(id))
    if (lost.length > 0) return omit(`/${part}`, `the overlap names ${Array.join(lost, ", ")}, which no set is`)
    const before = stated.get(Layout.keyOf(ids))
    if (before !== undefined) {
      omit(`/${before.part}`, `the overlap of ${Array.join(ids, ", ")} is stated again; the later is drawn`)
    }
    stated.set(Layout.keyOf(ids), { sets: ids, size: area(o), part, row: i, ...(o.label ? { text: o.label } : {}) })
  })
  const circles = Layout.circles([...stated.values()])
  const index = new Map(Array.map(circles, (c, i) => [c.id, i]))
  // Circles that touch each circle: only those can cut into a region of it.
  const neighbours = Array.map(
    circles,
    (a, i) => Array.flatMap(circles, (b, j) => (j !== i && Math.hypot(a.x - b.x, a.y - b.y) < a.r + b.r ? [j] : []))
  )
  const regions = new Map<string, Region>()
  for (const [key, r] of stated) {
    const inside = Array.map(r.sets, (id) => index.get(id) ?? 0)
    const smallest = Array.reduce(
      inside,
      inside[0] ?? 0,
      (s, i) => ((circles[i]?.r ?? 0) < (circles[s]?.r ?? 0) ? i : s)
    )
    const others = Array.filter(neighbours[smallest] ?? [], (i) => !inside.includes(i))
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
      lines: Array.map(lines, (l) => ({ ...l, box: measure(l) }))
    })
  }
  Array.forEach(model.texts ?? [], (t, i) => {
    const part = `texts/${keys[i] ?? ""}`
    if (t.in.length === 0) {
      return omit(`/texts/${JsonPointer.escapeToken(keys[i] ?? "")}`, `${t.id} is written in no set`)
    }
    const region = regions.get(Layout.keyOf(t.in))
    if (region === undefined) {
      return omit(
        `/texts/${JsonPointer.escapeToken(keys[i] ?? "")}`,
        `${t.id} is written where the diagram states no region`
      )
    }
    const line = { text: t.label ?? t.id, font: fontOf("caption", styleOf([t.id])), id: part, part }
    region.lines.push({ ...line, box: measure(line) })
  })
  return { unique, circles, regions, styleOf }
}

/** A region's words as one block: the widest line across, the lines' heights added. */
const block = (r: Region) => ({
  width: Math.max(0, Number.ReducerMax.combineAll(Array.map(r.lines, (l) => l.box.width))),
  height: Number.sumAll(Array.map(r.lines, (l) => l.box.height))
})

/**
 * Lengths so far are in the layout's units. The largest circle gets the set radius, grown (within limits) until
 * every region holds its words; in a room, the circles are drawn across it and no wider, down to the least.
 */
const scaleOf = (
  circles: ReadonlyArray<Layout.Circle>,
  regions: ReadonlyMap<string, Region>,
  [room, margin]: readonly [room: number, margin: number]
): number => {
  const largest = Math.max(0, Number.ReducerMax.combineAll(Array.map(circles, (c) => c.r)))
  const base = largest > 0 ? RADIUS / largest : 1
  const growth = Array.reduce([...regions.values()], 1, (most, r) => {
    const b = block(r)
    return r.spot.margin <= 0
      ? most
      : Number.clamp((Math.hypot(b.width, b.height) / 2 + 4) / (r.spot.margin * base), {
        minimum: most,
        maximum: Math.max(most, GROWTH)
      })
  })
  const span = circles.length === 0
    ? 1
    : Number.ReducerMax.combineAll(Array.map(circles, (c) => c.x + c.r)) -
      Number.ReducerMin.combineAll(Array.map(circles, (c) => c.x - c.r))
  return globalThis.Number.isFinite(room)
    ? Math.min(base * growth, Math.max(LEAST, room - 2 * margin) / span)
    : base * growth
}

/** What is still too wide for its region wraps to it, between words. */
const wrapWords = (regions: ReadonlyMap<string, Region>, scale: number, measure: Text.Measure): void => {
  for (const r of regions.values()) {
    const wrap = Math.max(r.spot.margin * scale * 1.8, 72)
    r.lines = Array.map(r.lines, (l) =>
      l.box.width > wrap
        ? { ...l, box: measure({ ...l, maxWidth: Math.max(wrap, Chart.widest(measure, l.font, l.text)) }) }
        : l)
  }
}

/** How far the drawing reaches at a scale, as [left, top, right, bottom]: its circles and each region's words. */
const boundsOf = (
  circles: ReadonlyArray<Layout.Circle>,
  regions: ReadonlyMap<string, Region>,
  scale: number
): readonly [number, number, number, number] => {
  let [minX, minY, maxX, maxY] = circles.length === 0 ? [0, 0, 0, 0] : [Infinity, Infinity, -Infinity, -Infinity]
  for (const c of circles) {
    minX = Math.min(minX, (c.x - c.r) * scale)
    minY = Math.min(minY, (c.y - c.r) * scale)
    maxX = Math.max(maxX, (c.x + c.r) * scale)
    maxY = Math.max(maxY, (c.y + c.r) * scale)
  }
  for (const r of regions.values()) {
    const b = block(r)
    minX = Math.min(minX, r.spot.x * scale - b.width / 2)
    maxX = Math.max(maxX, r.spot.x * scale + b.width / 2)
    minY = Math.min(minY, r.spot.y * scale - b.height / 2)
    maxY = Math.max(maxY, r.spot.y * scale + b.height / 2)
  }
  return [minX, minY, maxX, maxY]
}

/** What the marks share: the placement, the scale and the offset it is drawn at, the context and its paints. */
interface Frame {
  readonly placed: ReturnType<typeof place>
  readonly to: readonly [scale: number, ox: number, oy: number]
  readonly context: Diagram.DrawEnv
  readonly ink: ReturnType<typeof Chart.paints>
}

/** Each set's circle: a faint fill in its tone, then its outline. */
const circleMarks = ({ placed: { unique, circles, regions }, to: [scale, ox, oy], context, ink }: Frame) => {
  const marks: Array<Scene.Mark> = []
  const tones = ink.series(Array.map(circles, () => "bar"))
  Array.forEach(circles, (c, i) => {
    const r = regions.get(Layout.keyOf([c.id]))
    const set = unique.get(c.id)
    if (r === undefined || set === undefined) return
    const tone = tones[i]?.colour ?? "accent"
    const st = r.style
    const s = context.style(r.part, "node")
    const tags = { part: r.part, key: c.id, row: set.i }
    const cx = c.x * scale + ox
    const cy = c.y * scale + oy
    const cr = c.r * scale
    const label = `${named(set.s)}: ${Chart.formatNumber(size(set.s))}`
    const fill = { fill: css(st["fill"]) ?? tone, opacity: s.opacity ?? num(st["fill-opacity"], 1) ?? 0.2 }
    marks.push(Chart.circle(r.part, "node", [cx, cy, cr], fill, tags, label))
    const stroke = { fill: "none", stroke: css(st["stroke"]) ?? tone, strokeWidth: num(st["stroke-width"], 20) ?? 1 }
    marks.push(Chart.circle(`${r.part}.outline`, "node", [cx, cy, cr], stroke, tags))
  })
  return marks
}

/** An overlap is drawn as its own region, filled only when a style gives it a fill; the circles show the rest. */
const overlapMarks = (
  { placed: { circles, regions }, to: [scale, ox, oy], context }: Frame,
  omit: (at: string, why: string) => void
) => {
  const marks: Array<Scene.Mark> = []
  for (const r of regions.values()) {
    if (r.inside.length < 2) continue
    const outline = Layout.region(
      Array.map(Array.filter(Array.map(r.inside, (i) => circles[i]), Predicate.isNotUndefined), (c) => ({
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
    // An overlap no style or rule fills or outlines is not drawn: the circles show it.
    const st = r.style
    const s = context.style(r.part, "group")
    const line = css(st["stroke"]) ?? s.stroke
    const opacity = s.opacity ?? num(st["fill-opacity"], 1)
    const paint = {
      fill: css(st["fill"]) ?? s.fill ?? "none",
      ...(line === undefined ? {} : { stroke: line, strokeWidth: num(st["stroke-width"], 20) ?? 1 }),
      ...(opacity === undefined ? {} : { opacity })
    }
    marks.push(Chart.path(r.part, "group", outline, paint, { part: r.part, key: String.slice(r.part, 9), row: r.row }))
  }
  return marks
}

/** Each region's words, a line under the last, centred on its spot; a colour under 4.5:1 on the canvas is said. */
const textMarks = (
  { placed: { regions, styleOf }, to: [scale, ox, oy], context, ink }: Frame,
  problems: Array<Problem.Problem>
) => {
  const marks: Array<Scene.Mark> = []
  for (const r of regions.values()) {
    let top = r.spot.y * scale + oy - block(r).height / 2
    for (const l of r.lines) {
      const own = l.part === r.part ? r.style : styleOf([String.slice(l.part, 6)])
      const fill = css(own["color"])
      const key = Option.match(String.indexOf(l.part, "/"), {
        onNone: () => l.part,
        onSome: (k) => String.slice(l.part, k + 1)
      })
      const tags = { part: l.part, key, row: r.row }
      const op = String.startsWith(l.part, "texts/") ? context.style(l.part, "label").opacity : undefined
      const tm = Chart.text(l.id, l.box, l.font, {
        x: r.spot.x * scale + ox,
        top,
        anchor: "middle",
        ...(fill === undefined ? {} : { fill })
      }, tags)
      marks.push(op === undefined ? tm : { ...tm, paint: { ...tm.paint, opacity: op } })
      if (fill !== undefined && ink.ratio(fill, "canvas") < 4.5) {
        problems.push(Problem.make("low-contrast", `/${l.part}`, `${l.text} in ${fill} is under 4.5:1 on the canvas`))
      }
      top += l.box.height
    }
  }
  return marks
}

export const drawing: Diagram.Drawing<Venn> = (model, context) => {
  const { look, measure, settings } = context
  const m = look.metrics
  const ink = Chart.paints(look)
  const g = m.space.grid
  const em = m.type.body.size
  const keys = textKeys(model)
  const parts = [
    ...Array.map(model.sets, (s) => ({ collection: "sets", key: s.id, element: s })),
    ...Array.map(model.overlaps ?? [], (o, i) => ({ collection: "overlaps", key: `#${i}`, element: o })),
    ...Array.map(model.texts ?? [], (t, i) => ({ collection: "texts", key: keys[i] ?? "", element: t }))
  ]
  const rules = Chart.rules(settings, parts, "venn", ["Nudge"])
  const moved = Chart.nudges(rules, em)
  // The styles are the drawing's own paint; the draw paints the look's rules over them.
  const problems: Array<Problem.Problem> = []
  const omit = (at: string, why: string) => void problems.push(Problem.make("omitted", at, why))
  const placed = place(model, measure, m, keys, omit)
  const { width: room, margin } = Chart.room(context, "venn", Infinity)
  const scale = scaleOf(placed.circles, placed.regions, [room, margin])
  wrapWords(placed.regions, scale, measure)
  const [minX, minY, maxX, maxY] = boundsOf(placed.circles, placed.regions, scale)
  const title = D.heading(
    measure,
    m,
    model.title,
    margin,
    (globalThis.Number.isFinite(room) ? room : 2000) - 2 * margin,
    0
  )
  const head = title === undefined ? 0 : title.box.height + 3 * g
  const inner = Math.max(maxX - minX, title?.box.width ?? 0)
  const ox = margin + (inner - (maxX - minX)) / 2 - minX
  const oy = margin + head - minY
  const frame: Frame = { placed, to: [scale, ox, oy], context, ink }
  const titleOp = title === undefined ? undefined : context.style(undefined, "title").opacity
  const marks: Array<Scene.Mark> = [
    ...(title === undefined
      ? []
      : [titleOp === undefined ? title.mark : { ...title.mark, paint: { ...title.mark.paint, opacity: titleOp } }]),
    ...circleMarks(frame),
    ...overlapMarks(frame, omit),
    ...textMarks(frame, problems)
  ]
  const all = Array.flatMap(marks, (k) => {
    const by = k.part === undefined ? undefined : moved.get(k.part)
    return by === undefined ? [k] : [Scene.move(k, { x: by[0], y: by[1] })]
  })
  return Kernel.done(Chart.finish({
    env: context,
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
export const drawable: Diagram.Drawable<Venn> = {
  name: "venn",
  describe,
  drawing,
  forms,
  engines: [],
  lint,
  collections: [{ key: "sets" }, { key: "overlaps" }, { key: "texts" }],
  draws: ["opacity"]
}
