/**
 * Venn. Each set a faint circle with an area in proportion to its size, outlined in its colour; the circles placed so
 * each overlap shares about the area it states (layout.ts). Each region's words (a set's label or id, an overlap's
 * label, then its texts, smaller) at the region's roomiest point, or across the circles when others all but cover it;
 * what is wider than its region wraps between words. The largest circle is 100 px across its radius, grown (to 1.6
 * times) until every region holds its words, and drawn no wider than the room, down to 220 px across.
 *
 * Styles, as Mermaid's: `fill`, `fill-opacity`, `stroke` and `stroke-width` on a set or an overlap (an overlap with a
 * fill is drawn over the circles), `color` and `font-weight` on its words or a text's. `Nudge` moves a set's circle and
 * words, an overlap's, or a text.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as Chart from "@effect-diagram/core/kit/Chart"
import * as D from "@effect-diagram/core/kit/Draw"
import * as S from "@effect-diagram/core/kit/Sheet"
import type * as Part from "@effect-diagram/doc/Part"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as JsonPointer from "effect/JsonPointer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"
import * as Layout from "./layout.ts"
import type { Overlap, Venn, VennSet } from "./model.ts"

const collections: ReadonlyArray<Part.Keying> = [{ key: "sets" }, { key: "overlaps" }, { key: "texts" }]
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
/** Alt text: the title, the kind, each set and overlap with its size, and where each text is written. */
const describe = (model: Venn): string => {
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

const lint: ReadonlyArray<Diagram.Lint<Venn>> = [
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

type Style = Readonly<Record<string, string>>
interface Region {
  readonly part: string
  readonly sets: ReadonlyArray<string>
  readonly size: number
  readonly row: number
  readonly style: Style
  readonly lines: Array<Line>
}
/** One of a region's words: its own label, or a text's. */
interface Line {
  readonly part: string
  readonly name: string
  readonly text: string
  readonly step: D.Step
  readonly style: Style
}

/** The regions a diagram states: each set, then each overlap of two or more sets that are there, with its texts. */
const regionsOf = (s: S.Sheet, model: Venn) => {
  // Styles for one target add up, later declarations winning.
  const declared = new Map<string, Style>()
  for (const { on, style } of model.styles ?? []) {
    declared.set(Layout.keyOf(on), { ...declared.get(Layout.keyOf(on)), ...style })
  }
  const styleOf = (ids: ReadonlyArray<string>) => declared.get(Layout.keyOf(ids)) ?? {}
  const omit = (part: string, why: string) => s.say("omitted", `/${part}`, why)
  const regions = new Map<string, Region>()
  const state = (part: string, row: number, sets: ReadonlyArray<string>, size: number, text: string | undefined) => {
    const style = styleOf(sets)
    const label: Line = { part, name: "label", text: text ?? "", step: sets.length === 1 ? "label" : "body", style }
    regions.set(Layout.keyOf(sets), { part, sets, size, row, style, lines: text ? [label] : [] })
  }
  const known = new Map(Array.map(model.sets, (set, row) => [set.id, { set, row }]))
  for (const [id, { row, set }] of known) state(`sets/${id}`, row, [id], size(set), set.label || id)
  Array.forEach(s.keyed("overlaps", model.overlaps), ([part, o], row) => {
    const ids = Array.dedupe(o.sets).sort()
    const lost = Array.filter(ids, (id) => !known.has(id))
    if (ids.length < 2) return omit(part, "an overlap is where two or more sets meet; it names fewer")
    if (lost.length > 0) return omit(part, `the overlap names ${Array.join(lost, ", ")}, which no set is`)
    const before = regions.get(Layout.keyOf(ids))
    if (before) omit(before.part, `the overlap of ${Array.join(ids, ", ")} is stated again; the later is drawn`)
    state(part, row, ids, area(o), o.label)
  })
  for (const [part, t] of s.keyed("texts", model.texts)) {
    const region = regions.get(Layout.keyOf(t.in))
    if (region === undefined) {
      const why = t.in.length === 0 ? "in no set" : "where the diagram states no region"
      omit(`texts/${JsonPointer.escapeToken(String.slice(part, 6))}`, `${t.id} is written ${why}`)
    } else region.lines.push({ part, name: "", text: t.label ?? t.id, step: "caption", style: styleOf([t.id]) })
  }
  return [...regions.values()]
}

/** Each region's circles, and its roomiest point; one that other circles all but cover is written across them. */
const spotted = (regions: ReadonlyArray<Region>, circles: ReadonlyArray<Layout.Circle>) => {
  const index = new Map(Array.map(circles, (c, i) => [c.id, i]))
  // Circles that touch each circle: only those can cut into a region of it.
  const neighbours = Array.map(
    circles,
    (a, i) => Array.flatMap(circles, (b, j) => (j !== i && Math.hypot(a.x - b.x, a.y - b.y) < a.r + b.r ? [j] : []))
  )
  return Array.map(regions, (region) => {
    const inside = Array.map(region.sets, (id) => index.get(id) ?? 0)
    const radius = (i: number) => circles[i]?.r ?? 0
    const smallest = Array.reduce(inside, inside[0] ?? 0, (s, i) => (radius(i) < radius(s) ? i : s))
    const others = Array.filter(neighbours[smallest] ?? [], (i) => !inside.includes(i))
    const own = Layout.spot(circles, inside, others)
    const covered = others.length > 0 && own.margin < radius(smallest) * 0.2
    return { ...region, inside, spot: covered ? Layout.spot(circles, inside, []) : own }
  })
}

const drawing: Diagram.Drawing<Venn> = (model, attempt) => {
  const s = S.sheet("venn", model, attempt, { collections })
  const stated = regionsOf(s, model)
  const circles = Layout.circles(stated)
  const placed = spotted(stated, circles)
  /** A region's words, set in `width`: the lines, the widest and the height of all. */
  const set = (lines: ReadonlyArray<Line>, width?: number) => {
    const words = Array.map(lines, ({ step, style, text }) => {
      const weight = ["bold", "600", "700"].includes(style["font-weight"] ?? "") ? 600 : undefined
      return s.words(text, step, { keep: "pieces", weight, width, fill: css(style["color"]) ?? "text" })
    })
    const height = Number.sumAll(Array.map(words, (w) => w.height))
    return { words, width: Math.max(0, ...Array.map(words, (w) => w.width)), height }
  }
  // Lengths so far are in the layout's units. The largest circle gets the set radius, grown (within limits) until every
  // region holds its words; in a room, the circles are drawn across it and no wider, down to the least.
  const largest = Math.max(0, ...Array.map(circles, (c) => c.r))
  const base = largest > 0 ? RADIUS / largest : 1
  const growth = Math.max(
    1,
    ...Array.map(placed, ({ lines, spot: { margin } }) => {
      const { height, width } = set(lines)
      return margin <= 0 ? 1 : Math.min(GROWTH, (Math.hypot(width, height) / 2 + 4) / (margin * base))
    })
  )
  const [left, top, right, low] = circles.length === 0 ? [0, 0, 1, 1] : [
    Number.ReducerMin.combineAll(Array.map(circles, (c) => c.x - c.r)),
    Number.ReducerMin.combineAll(Array.map(circles, (c) => c.y - c.r)),
    Number.ReducerMax.combineAll(Array.map(circles, (c) => c.x + c.r)),
    Number.ReducerMax.combineAll(Array.map(circles, (c) => c.y + c.r))
  ]
  const span = right - left
  const scale = Math.min(base * growth, Math.max(LEAST, s.room) / span)

  const tones = s.ink.series(Array.map(circles, () => "bar"))
  const known = new Map(Array.map(model.sets, (set) => [set.id, set]))
  const round = Array.map(circles, (c) => ({ ...c, x: c.x * scale, y: c.y * scale, r: c.r * scale }))
  Array.forEach(Array.zip(round, placed), ([{ id, r, x, y }, { part, row, style }], i) => {
    const own = known.get(id)
    const tone = tones[i]?.colour ?? "accent"
    const of = { part, key: id, row }
    const [dx, dy] = s.nudge(part)
    const at = [x + dx, y + dy, r] as const
    const opacity = attempt.style(part, "node").opacity ?? num(style["fill-opacity"], 1) ?? 0.2
    const label = own && `${named(own)}: ${Chart.formatNumber(size(own))}`
    s.circle(of, "", at, { fill: css(style["fill"]) ?? tone, opacity }, label === undefined ? {} : { label })
    const outline = {
      fill: "none",
      stroke: css(style["stroke"]) ?? tone,
      strokeWidth: num(style["stroke-width"], 20) ?? 1
    }
    s.circle(of, "outline", at, outline)
  })
  // An overlap is drawn as its own region, filled only when a style or a rule gives it a fill: the circles show the rest.
  for (const { inside, part, row, style } of placed) {
    if (inside.length < 2) continue
    const outline = Layout.region(Array.flatMap(inside, (i) => Option.toArray(Array.get(round, i))))
    if (outline === undefined) {
      s.say("omitted", `/${part}`, "the circles as placed do not meet, so the overlap has no region")
      continue
    }
    const look = attempt.style(part, "group")
    const [dx, dy] = s.nudge(part)
    const stroke = css(style["stroke"]) ?? look.stroke
    const opacity = look.opacity ?? num(style["fill-opacity"], 1)
    const paint = {
      fill: css(style["fill"]) ?? look.fill ?? "none",
      ...(stroke === undefined ? {} : { stroke, strokeWidth: num(style["stroke-width"], 20) ?? 1 }),
      ...(opacity === undefined ? {} : { opacity })
    }
    const points = Array.map(outline, (v, i) => v + (i % 2 === 0 ? dx : dy))
    s.path({ part, key: String.slice(part, 9), row }, "", points, paint, { role: "group", closed: true })
  }
  for (const { lines, row, spot } of placed) {
    // What is still too wide for its region wraps to it, between words.
    const { height, words } = set(lines, Math.max(spot.margin * scale * 1.8, 72))
    let top = spot.y * scale - height / 2
    for (const [{ name, part, text }, w] of Array.zip(lines, words)) {
      const [dx, dy] = s.nudge(part)
      const of = { part, key: String.replace(part, /^[^/]*\//, ""), row }
      s.text(of, name, w, [spot.x * scale + dx, top + dy], { anchor: "middle" })
      if (w.fill !== "text" && s.ink.ratio(w.fill, "canvas") < 4.5) {
        s.say("low-contrast", `/${part}`, `${text} in ${w.fill} is under 4.5:1 on the canvas`)
      }
      top += w.height
    }
  }
  // The circles are in the middle under a wider title.
  const beside = Math.max(0, s.titled - span * scale) / 2
  // A rule's opacity on a text or the title; a set's and an overlap's is in their paint.
  return Effect.map(
    s.done(describe(model), {
      plot: [left * scale - beside, top * scale, span * scale + 2 * beside, (low - top) * scale]
    }),
    (scene) => ({
      ...scene,
      marks: Array.map(scene.marks, (k) => {
        const { opacity } = k.part === undefined || String.startsWith(k.part, "texts/")
          ? attempt.style(k.part, k.role)
          : {}
        return opacity === undefined ? k : { ...k, paint: { ...k.paint, opacity } }
      })
    })
  )
}

export const drawable: Diagram.Drawable<Venn> = {
  name: "venn",
  describe,
  drawing,
  // One form: the circles give up width to their room.
  forms: [{ name: "circles", settings: () => ({}), tight: false }],
  engines: [],
  lint,
  collections,
  draws: ["opacity"]
}
