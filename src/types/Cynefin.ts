/**
 * The Cynefin framework: five domains, each with the things that belong in it, and the moves between them.
 * Complex, complicated, clear and chaotic are the four quarters of the picture and confusion is the oval at
 * its middle. A boundary between two quarters is a wavy line, and the one between clear and chaotic is the
 * cliff, a steep S.
 *
 * An item's marks are named by its domain and its words (`item:<domain>:<words>`), and a move's by its two domains
 * and its words (`transition:<from>><to>:<words>`, or `transition:<from>><to>` where it has none), each numbered
 * `#2` and on where two would share a name, so a part keeps its marks' ids when the others are written in another
 * order.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/cynefin/render.ts, boundaries.ts, model.ts), Copyright (c)
 * 2026 kepano, MIT License; the licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 0.1.0
 */
import { Hash, Schema } from "effect"
import * as Geometry from "../internal/model/Geometry.ts"
import * as Part from "../internal/model/PartAnnotation.ts"
import * as Common from "../internal/types/CommonSchema.ts"
import * as Label from "../text/Label.ts"
import * as Prose from "../internal/text/Prose.ts"
import type { Mark, Segment } from "../model/Mark.ts"
import { Path, r } from "../model/Mark.ts"
import * as Paint from "../picture/Paint.ts"
import * as Parts from "../internal/picture/Parts.ts"
import * as Frame from "../internal/kit/Frame.ts"
import * as Text from "../internal/kit/Text.ts"
import * as Problem from "../model/Problem.ts"
import * as Type from "../draw/Type.ts"

export { Sized as Layout } from "../internal/types/Layout.ts"

/**
 * The model as data: what a value must hold to be one, and what each part means.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Model = /* @__PURE__ */ (() => {
  const Domain = Schema.Literals(["complex", "complicated", "clear", "chaotic", "confusion"]).annotate({
    description: "One of the five domains: complex, complicated, clear and chaotic round the edge, and confusion at the middle"
  })
  return Schema.Struct({
    ...Common.DiagramAcc,
    domains: Schema.Array(
      Schema.Struct({
        name: Domain,
        items: Schema.Array(Schema.String.annotate({ ...Part.named("item", { key: "value" }), description: "A short phrase for what belongs in the domain" }))
      }).annotate(Part.named("domain", { key: "name", steps: true }))
    ).annotate({ description: "The domains named, with what belongs in each. All five are drawn whether named or not. A domain named twice keeps its later block" }),
    transitions: Schema.Array(
      Schema.Struct({
        from: Domain,
        to: Domain,
        label: Schema.optional(Schema.String.annotate({ description: "Why or how the move happens" }))
      }).annotate(Part.named("transition"))
    ).annotate({ description: "Moves from one domain to another, each drawn as an arrow" }),
    seed: Schema.optional(Schema.Finite.annotate({ description: "Seeds the waves of the boundaries, so the same text gives the same drawing" })),
    showDescriptions: Schema.optional(Schema.Boolean.annotate({ description: "Whether each domain's decision model and kind of practice are written under its name; true when left out" }))
  }).annotate({ title: "Cynefin", description: "The Cynefin framework: five domains with what belongs in each, and the moves between them" })
})()
export type Model = typeof Model.Type

/**
 * One of the five domains: complex, complicated, clear and chaotic round the edge, and confusion at the middle.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Domain = Block["name"]

/**
 * The five domains, in the order a model from `make` lists them and the words say them.
 *
 * @stability stable
 * @category constants
 * @since 0.1.0
 */
export const DOMAINS: ReadonlyArray<Domain> = ["complex", "complicated", "clear", "chaotic", "confusion"]

/**
 * A domain named, with the short phrases for what belongs in it.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Block = Model["domains"][number]

/**
 * A move from one domain to another, drawn as an arrow, with why or how it happens.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Transition = Model["transitions"][number]

/**
 * What each domain is called, how a decision is made in it, and what kind of practice it holds.
 *
 * @stability stable
 * @category constants
 * @since 0.1.0
 */
export const META: Readonly<Record<Domain, Readonly<{ name: string; decision: string; practice: string }>>> = {
  complex: { name: "Complex", decision: "Probe → Sense → Respond", practice: "Emergent practices" },
  complicated: { name: "Complicated", decision: "Sense → Analyse → Respond", practice: "Good practices" },
  clear: { name: "Clear", decision: "Sense → Categorise → Respond", practice: "Best practices" },
  chaotic: { name: "Chaotic", decision: "Act → Sense → Respond", practice: "Novel practices" },
  confusion: { name: "Confusion", decision: "", practice: "Disorder" }
}

/**
 * Most items the oval at the middle shows; the rest are counted.
 *
 * @stability stable
 * @category constants
 * @since 0.1.0
 */
export const MOST_IN_CONFUSION = 3

/**
 * What `make` takes: the title and the words a screen reader gives, the domains by name with what belongs in each,
 * and the moves between them.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Spec = Readonly<{
  title?: string
  accTitle?: string
  accDescr?: string
  seed?: number
  showDescriptions?: boolean
  /** The domains to name, with what belongs in each. A domain a spec doesn't name is still drawn, empty. */
  domains?: Readonly<Partial<Record<Domain, ReadonlyArray<string>>>>
  transitions?: ReadonlyArray<Readonly<{ from: Domain; to: Domain; label?: string }>>
}>

/**
 * A model from a spec, typed so that a domain that isn't one of the five doesn't compile.
 *
 * @stability stable
 * @category constructors
 * @since 0.1.0
 */
export const make = (spec: Spec): Model => ({
  ...(spec.title === undefined ? {} : { title: spec.title }),
  ...(spec.accTitle === undefined ? {} : { accTitle: spec.accTitle }),
  ...(spec.accDescr === undefined ? {} : { accDescr: spec.accDescr }),
  ...(spec.seed === undefined ? {} : { seed: spec.seed }),
  ...(spec.showDescriptions === undefined ? {} : { showDescriptions: spec.showDescriptions }),
  domains: DOMAINS.flatMap((name) => {
    const items = spec.domains?.[name]
    return items === undefined ? [] : [{ name, items }]
  }),
  transitions: (spec.transitions ?? []).map((transition) => ({ ...transition }))
})

// ---------------------------------------------------------------------------------------------- checks

/**
 * Everything wrong with the Cynefin model, each problem with its fix: a domain written twice, an item with no words,
 * more items in confusion than its oval shows, and a move from a domain to itself.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const check = (model: Model): ReadonlyArray<Problem.Problem> => {
  const found: Array<Problem.Problem> = []
  const seen = new Set<Domain>()
  model.domains.forEach((block, index) => {
    if (seen.has(block.name)) {
      found.push(Problem.make({
        code: "domain-twice",
        severity: "warning",
        path: `domains[${index}]`,
        what: `The domain "${block.name}" is written twice`,
        why: "Only the later one is drawn, so the first one's items are lost",
        fix: "Write each domain once, with all its items",
        change: Problem.set("domains", model.domains.filter((other, at) => other.name !== block.name || at > index))
      }))
    }
    seen.add(block.name)
    block.items.forEach((item, at) => {
      if (item.trim() === "") {
        found.push(Problem.make({
          code: "empty-item",
          severity: "warning",
          path: `domains[${index}].items[${at}]`,
          what: `An item of "${block.name}" has no words`,
          why: "It is drawn as an empty box",
          fix: "Write what belongs in the domain, or take the item out",
          change: Problem.set(`domains[${index}].items`, block.items.filter((_, other) => other !== at))
        }))
      }
    })
    if (block.name === "confusion" && block.items.length > MOST_IN_CONFUSION) {
      found.push(Problem.make({
        code: "confusion-overflow",
        severity: "warning",
        path: `domains[${index}].items`,
        what: `Confusion has ${block.items.length} items and the oval at the middle shows ${MOST_IN_CONFUSION}`,
        why: `The other ${block.items.length - MOST_IN_CONFUSION} are counted as "+${block.items.length - MOST_IN_CONFUSION} more" and not written`,
        fix: `Keep the ${MOST_IN_CONFUSION} that matter most, or move some to another domain`,
        change: Problem.set(`domains[${index}].items`, block.items.slice(0, MOST_IN_CONFUSION))
      }))
    }
  })
  model.transitions.forEach((transition, index) => {
    if (transition.from === transition.to) {
      found.push(Problem.make({
        code: "move-to-itself",
        path: `transitions[${index}]`,
        what: `A move goes from ${transition.from} to ${transition.from}`,
        why: "It has no line to draw, as it starts and ends in one place",
        fix: "Take it out, or make it go to another domain",
        change: Problem.set("transitions", model.transitions.filter((_, at) => at !== index))
      }))
    }
  })
  return found
}

// ---------------------------------------------------------------------------------------------- waves

const seededRandom = (seed: number): number => {
  let t = (seed + 0x6d2b79f5) | 0
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

type Wave = Readonly<{ segments: number; vertical: boolean; pointStep: number; controlStep: number; controlShift: number; pinStart?: boolean; pinEnd?: boolean }>

const FOLD: Wave = { segments: 4, vertical: true, pointStep: 17, controlStep: 31, controlShift: 7, pinEnd: true }
const WEST: Wave = { segments: 4, vertical: false, pointStep: 23, controlStep: 37, controlShift: 11, pinEnd: true }
const EAST: Wave = { segments: 4, vertical: false, pointStep: 23, controlStep: 37, controlShift: 11, pinStart: true }

/** A curve as its start point, then six numbers (two controls and an end) for each piece. */
type Curve = ReadonlyArray<number>

/** A wavy line along one axis from `from` to `to`, centred on `center` across it. A pinned end stays on the centre. */
const wave = (from: number, to: number, center: number, seed: number, amplitude: number, o: Wave): Curve => {
  const step = (to - from) / o.segments
  const along: Array<number> = []
  const across: Array<number> = []
  for (let i = 0; i <= o.segments; i++) {
    const pinned = (i === 0 && o.pinStart === true) || (i === o.segments && o.pinEnd === true)
    along.push(from + i * step)
    across.push(pinned ? center : center + seededRandom(seed + i * o.pointStep) * amplitude * 2 - amplitude)
  }
  const out: Array<number> = o.vertical ? [across[0] ?? 0, along[0] ?? 0] : [along[0] ?? 0, across[0] ?? 0]
  for (let i = 0; i < o.segments; i++) {
    const a0 = along[i] ?? 0
    const a1 = along[i + 1] ?? 0
    const c0 = across[i] ?? 0
    const c1 = across[i + 1] ?? 0
    const mid = (a0 + a1) / 2
    const offset = amplitude * 1.5 * (i % 2 === 0 ? 1 : -1) * seededRandom(seed + i * o.controlStep + o.controlShift)
    if (o.vertical) out.push(c0 + offset, mid, c1 - offset, mid, c1, a1)
    else out.push(mid, c0 + offset, mid, c1 - offset, a1, c1)
  }
  return out
}

/** The cliff: a steep S from the top down to the bottom, at one x. */
const cliff = (cx: number, top: number, bottom: number, amplitude: number): Curve => {
  const h = bottom - top
  return [
    cx, top,
    cx + amplitude, top + h * 0.2, cx - amplitude * 1.5, top + h * 0.55, cx + amplitude * 0.5, top + h * 0.75,
    cx - amplitude, top + h * 0.85, cx + amplitude * 0.3, top + h * 0.95, cx, bottom
  ]
}

const startOf = (curve: Curve): readonly [number, number] => [curve[0] ?? 0, curve[1] ?? 0]
const endOf = (curve: Curve): readonly [number, number] => [curve[curve.length - 2] ?? 0, curve[curve.length - 1] ?? 0]

/** The curve's pieces, going on from its start to its end. */
const forward = (curve: Curve): ReadonlyArray<Segment> => {
  const out: Array<Segment> = []
  for (let i = 2; i < curve.length; i += 6) out.push(["C", curve[i] ?? 0, curve[i + 1] ?? 0, curve[i + 2] ?? 0, curve[i + 3] ?? 0, curve[i + 4] ?? 0, curve[i + 5] ?? 0])
  return out
}

/** The curve's pieces, going back from its end to its start. */
const backward = (curve: Curve): ReadonlyArray<Segment> => {
  const out: Array<Segment> = []
  for (let i = curve.length - 6; i >= 2; i -= 6) out.push(["C", curve[i + 2] ?? 0, curve[i + 3] ?? 0, curve[i] ?? 0, curve[i + 1] ?? 0, curve[i - 2] ?? 0, curve[i - 1] ?? 0])
  return out
}

const curvePath = (curve: Curve): ReadonlyArray<Segment> => [["M", ...startOf(curve)], ...forward(curve)]

// ---------------------------------------------------------------------------------------------- drawing

const QUARTERS: ReadonlyArray<readonly [Domain, column: number, row: number]> = [
  ["complex", 0, 0],
  ["complicated", 1, 0],
  ["chaotic", 0, 1],
  ["clear", 1, 1]
]

/** The series tone each domain is tinted with. */
const TONE: Readonly<Record<Domain, number>> = { complex: 0, complicated: 1, clear: 2, chaotic: 3, confusion: 4 }

const ITEM_MAX_WIDTH = 200
const ITEM_PAD_X = 10
const ITEM_PAD_Y = 4
const ITEM_GAP = 6
const HEAD_GAP = 10
const MARGIN = 20
/** The narrowest an item's words are set, however narrow the room. */
const WORDS = 100
const CLEARANCE = 10
const ARROW = 8
const AMPLITUDE = 8

/** An item drawn, or the badge that counts the ones left out: its words, and for an item its place and its name in its marks' ids. */
type Badge = Readonly<{ text: string; words: ReturnType<typeof Label.layout>; w: number; h: number; index: number | undefined; key: string }>

type Laid = {
  name: Domain
  title: ReturnType<typeof Label.layout>
  notes: ReadonlyArray<ReturnType<typeof Label.layout>>
  badges: ReadonlyArray<Badge>
  w: number
  h: number
  cx: number
  cy: number
}

/** Where the domain's last block is, or -1: a later block replaces an earlier one. */
const lastAt = (domains: ReadonlyArray<Block>, name: Domain): number => {
  for (let index = domains.length - 1; index >= 0; index--) if (domains[index]?.name === name) return index
  return -1
}

const noteLines = (name: Domain): ReadonlyArray<string> => [META[name].decision, META[name].practice].filter((text) => text !== "")

const drawCynefinTransitions = (
  model: Model,
  blocks: ReadonlyMap<Domain, Laid>,
  confusion: Laid,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  x0: number,
  y0: number,
  right: number,
  bottom: number,
  small: number,
  options: Type.Drawing | undefined
): ReadonlyArray<Mark> => {
  const marks: Array<Mark> = []
  const measure = options?.measure
  const inside = (block: Laid, x: number, y: number): boolean =>
    block === confusion
      ? ((x - cx) / (rx + 4)) ** 2 + ((y - cy) / (ry + 4)) ** 2 <= 1
      : Math.abs(x - block.cx) <= block.w / 2 + 8 && Math.abs(y - block.cy) <= block.h / 2 + 8

  const seen = new Map<string, number>()
  const moves = Parts.numbered(
    model.transitions.map((transition) => `${transition.from}>${transition.to}${transition.label === undefined || transition.label === "" ? "" : `:${Parts.escaped(transition.label)}`}`)
  )
  model.transitions.forEach((transition, index) => {
    const from = blocks.get(transition.from)
    const to = blocks.get(transition.to)
    if (from === undefined || to === undefined || from === to) return
    const key = transition.from < transition.to ? `${transition.from} ${transition.to}` : `${transition.to} ${transition.from}`
    const repeat = seen.get(key) ?? 0
    seen.set(key, repeat + 1)

    const dx = to.cx - from.cx
    const dy = to.cy - from.cy
    const len = Math.hypot(dx, dy) || 1
    const mx = (from.cx + to.cx) / 2
    const my = (from.cy + to.cy) / 2
    // Curves bow away from the middle of the picture, which keeps them off the oval.
    const outward = -dy * (mx - cx) + dx * (my - cy) >= 0 ? 1 : -1
    const nx = (-dy / len) * outward
    const ny = (dx / len) * outward
    // A diagonal runs through the middle, so it bows far enough to pass the oval.
    const diagonal = from !== confusion && to !== confusion && Math.abs(dx) > 1 && Math.abs(dy) > 1
    const bow = (diagonal ? 2 * (Math.hypot(rx * nx, ry * ny) + 16) : len * 0.15) + repeat * 56
    const px = mx + nx * bow
    const py = my + ny * bow
    const point = (t: number): readonly [number, number] => {
      const u = 1 - t
      return [u * u * from.cx + 2 * u * t * px + t * t * to.cx, u * u * from.cy + 2 * u * t * py + t * t * to.cy]
    }
    const crossing = (block: Laid, lo0: number, hi0: number, leaving: boolean): number => {
      let lo = lo0
      let hi = hi0
      for (let i = 0; i < 16; i++) {
        const mid = (lo + hi) / 2
        if (inside(block, ...point(mid)) === leaving) lo = mid
        else hi = mid
      }
      return (lo + hi) / 2
    }
    const STEPS = 48
    let i = 1
    while (i <= STEPS && inside(from, ...point(i / STEPS))) i++
    if (i > STEPS) return
    const t0 = crossing(from, (i - 1) / STEPS, i / STEPS, true)
    while (i <= STEPS && !inside(to, ...point(i / STEPS))) i++
    const t1 = i > STEPS ? 1 : crossing(to, (i - 1) / STEPS, i / STEPS, false)

    const [sx, sy] = point(t0)
    const [tipX, tipY] = point(t1)
    const blossom = (a: number, b: number, c: number): number => (1 - t0) * (1 - t1) * a + ((1 - t0) * t1 + t0 * (1 - t1)) * b + t0 * t1 * c
    const qx = blossom(from.cx, px, to.cx)
    const qy = blossom(from.cy, py, to.cy)
    const el = Math.hypot(tipX - qx, tipY - qy) || 1
    const ux = (tipX - qx) / el
    const uy = (tipY - qy) / el
    const ex = tipX - ux * (ARROW - 1)
    const ey = tipY - uy * (ARROW - 1)
    const id = `transition:${moves[index]}`
    marks.push({
      id,
      role: "line",
      of: ["transitions", index],
      shape: {
        type: "path",
        segments: [["M", sx, sy], ["C", sx + (2 / 3) * (qx - sx), sy + (2 / 3) * (qy - sy), ex + (2 / 3) * (qx - ex), ey + (2 / 3) * (qy - ey), ex, ey]]
      },
      stroke: "muted",
      strokeWidth: 1.25,
      press: true
    })
    marks.push({
      id: `${id}:arrow:0`,
      role: "arrow",
      of: ["transitions", index],
      shape: Path.polygon(Geometry.arrowhead({ x: tipX, y: tipY }, ux, uy, ARROW, ARROW * 0.42)),
      fill: "muted"
    })
    if (transition.label !== undefined && transition.label !== "") {
      const words = Label.layout(transition.label, { size: small, measure, icons: options?.icons, maxWidth: ITEM_MAX_WIDTH })
      const boxW = words.width + 16
      const boxH = words.height + 8
      const [lx, ly] = point((t0 + t1) / 2)
      const away = (Math.abs(nx) * boxW) / 2 + (Math.abs(ny) * boxH) / 2 + 2
      const halfW = boxW / 2
      const halfH = boxH / 2
      const tx = Math.min(Math.max(lx + nx * away, x0 + halfW), Math.max(right - halfW, x0 + halfW))
      const ty = Math.min(Math.max(ly + ny * away, y0 + halfH), Math.max(bottom - halfH, y0 + halfH))
      marks.push({
        id: `${id}:label`,
        role: "label",
        of: ["transitions", index, "label"],
        shape: { type: "box", x: r(tx - halfW), y: r(ty - halfH), width: r(boxW), height: r(boxH), radius: r(boxH / 2) },
        fill: "bg",
        stroke: "line-faint",
        words,
        ink: "fg",
        press: true
      })
    }
  })
  return marks
}

const draw: Type.Type<Model>["draw"] = (model, options) => {
  const size = options?.size ?? 16
  const small = Math.round(size * 0.8125)
  const itemSize = Math.round(size * 0.875)
  const measure = options?.measure
  const itemLine = Math.round(itemSize * 1.5)
  const seed = model.seed !== undefined && Number.isFinite(model.seed) && model.seed !== 0 ? model.seed : Hash.string("effect-diagram-cynefin")
  const marks: Array<Mark> = []
  // In a room, a quarter is no wider than half of it: its words are set on lines that fit it, and it grows
  // taller, not wider, to keep them clear of the oval.
  const most = options?.room === undefined ? Infinity : Math.max(100, options.room - Frame.PAD * 2) / 2
  const wrap = Math.max(WORDS + 2 * ITEM_PAD_X, most - 2 * MARGIN)

  const blockOf = (name: Domain): Laid => {
    const declaredAt = lastAt(model.domains, name)
    const items = declaredAt === -1 ? [] : (model.domains[declaredAt]?.items ?? [])
    const title = Label.layout(META[name].name, { size, measure, weight: 600 })
    const notes = model.showDescriptions === false
      ? []
      : noteLines(name).map((text) => Label.layout([{ text, italic: true }], { size: small, measure, maxWidth: wrap }))
    const shown = name === "confusion" && items.length > MOST_IN_CONFUSION ? MOST_IN_CONFUSION : items.length
    const badges: Array<Badge> = []
    const keys = Parts.named(items)
    const badge = (text: string, index: number | undefined): Badge => {
      const words = Label.layout(text, { size: itemSize, measure, icons: options?.icons, maxWidth: Math.min(ITEM_MAX_WIDTH, wrap - 2 * ITEM_PAD_X) })
      return { text, words, w: words.width + 2 * ITEM_PAD_X, h: Math.max(words.height, itemLine) + 2 * ITEM_PAD_Y, index, key: index === undefined ? "" : (keys[index] ?? String(index)) }
    }
    for (let i = 0; i < shown; i++) badges.push(badge(items[i] ?? "", i))
    if (shown < items.length) badges.push(badge(`+${items.length - shown} more`, undefined))
    let w = title.width
    let h = title.height
    for (const note of notes) {
      w = Math.max(w, note.width)
      h += note.height
    }
    if (badges.length > 0) h += HEAD_GAP - ITEM_GAP
    for (const item of badges) {
      w = Math.max(w, item.w)
      h += ITEM_GAP + item.h
    }
    return { name, title, notes, badges, w, h, cx: 0, cy: 0 }
  }

  const quarters = QUARTERS.map(([name]) => blockOf(name))
  const confusion = blockOf("confusion")
  const rx = Math.max(88, confusion.w * 0.71 + 8)
  const ry = Math.max(64, confusion.h * 0.71 + 6)

  let quadW = Math.min(320, most)
  let quadH = 440 / 2
  for (const block of quarters) {
    quadW = Math.max(quadW, block.w + 2 * MARGIN)
    quadH = Math.max(quadH, block.h + 2 * MARGIN)
  }
  // A block sits in the middle of its quarter, so its inner corner has to stay clear of the oval.
  for (const block of quarters) {
    const dx = (quadW - block.w) / 2
    const dy = (quadH - block.h) / 2
    if ((dx / (rx + CLEARANCE)) ** 2 + (dy / (ry + CLEARANCE)) ** 2 >= 1) continue
    const wider = block.w + 2 * (rx + CLEARANCE)
    const taller = block.h + 2 * (ry + CLEARANCE)
    if (wider <= most && wider * quadH <= quadW * taller) quadW = Math.max(quadW, wider)
    else quadH = Math.max(quadH, taller)
  }

  const title = Frame.title(model.title, { size, measure })
  const titleHeight = title?.height ?? 0
  const width = 2 * quadW
  const height = 2 * quadH
  const x0 = Frame.PAD
  const y0 = Frame.PAD + titleHeight
  const cx = x0 + quadW
  const cy = y0 + quadH
  const right = x0 + width
  const bottom = y0 + height

  const fold = wave(y0, cy, cx, seed, AMPLITUDE, FOLD)
  const west = wave(x0, cx, cy, seed + 100, AMPLITUDE, WEST)
  const east = wave(cx, right, cy, seed + 200, AMPLITUDE, EAST)
  const drop = cliff(cx, cy, bottom, width * 0.03)

  const regions: Readonly<Record<string, ReadonlyArray<Segment>>> = {
    complex: [["M", x0, y0], ["L", ...startOf(fold)], ...forward(fold), ...backward(west), ["Z"]],
    complicated: [["M", ...startOf(fold)], ["L", right, y0], ["L", ...endOf(east)], ...backward(east), ...backward(fold), ["Z"]],
    chaotic: [["M", ...startOf(west)], ...forward(west), ...forward(drop), ["L", x0, bottom], ["Z"]],
    clear: [["M", ...startOf(east)], ...forward(east), ["L", right, bottom], ["L", ...endOf(drop)], ...backward(drop), ["Z"]]
  }

  // A domain the model lists nothing in is drawn all the same, of no part of it.
  const indexOf = (name: Domain): ReadonlyArray<string | number> => {
    const at = lastAt(model.domains, name)
    return at === -1 ? [] : ["domains", at]
  }

  marks.push(...Frame.marks(title, Math.ceil(Math.max(width, title?.words.width ?? 0) + 2 * Frame.PAD)))
  for (const [name] of QUARTERS) {
    marks.push({
      id: `region:${name}`,
      role: "region",
      kind: name,
      of: indexOf(name),
      shape: { type: "path", segments: regions[name] ?? [] },
      fill: Paint.series(TONE[name]),
      opacity: 0.14,
      press: true,
      title: META[name].name
    })
  }
  for (const [id, curve] of [["fold", fold], ["west", west], ["east", east]] as const) {
    marks.push({ id: `boundary:${id}`, role: "boundary", of: [], shape: { type: "path", segments: curvePath(curve) }, stroke: "line", strokeWidth: 1.25, dash: "dashed" })
  }
  marks.push({ id: "boundary:cliff", role: "cliff", of: [], shape: { type: "path", segments: curvePath(drop) }, stroke: "muted", strokeWidth: 2 })

  // The oval hides the corners where the quarters meet, then is tinted and drawn round.
  marks.push({ id: "ground:confusion", role: "ground", of: [], shape: { type: "ellipse", cx, cy, rx, ry }, fill: "bg" })
  marks.push({
    id: "region:confusion",
    role: "region",
    kind: "confusion",
    of: indexOf("confusion"),
    shape: { type: "ellipse", cx, cy, rx, ry },
    fill: Paint.series(TONE.confusion),
    opacity: 0.18,
    press: true,
    title: META.confusion.name
  })
  marks.push({ id: "boundary:confusion", role: "boundary", of: [], shape: { type: "ellipse", cx, cy, rx, ry }, stroke: "line", strokeWidth: 1.25, dash: "dashed" })

  const blocks = new Map<Domain, Laid>()
  const place = (block: Laid, bx: number, by: number): void => {
    block.cx = bx
    block.cy = by
    blocks.set(block.name, block)
    const of = indexOf(block.name)
    let y = by - block.h / 2
    marks.push(Text.mark(`label:${block.name}`, "domain-label", of, block.title, { x: bx, top: y, kind: block.name, ink: "fg" }))
    y += block.title.height
    block.notes.forEach((note, at) => {
      marks.push(Text.mark(`note:${block.name}:${at}`, "domain-note", of, note, { x: bx, top: y, kind: block.name, ink: "muted" }))
      y += note.height
    })
    y += HEAD_GAP - ITEM_GAP
    for (const item of block.badges) {
      y += ITEM_GAP
      const overflow = item.index === undefined
      marks.push({
        id: overflow ? `more:${block.name}` : `item:${block.name}:${item.key}`,
        role: overflow ? "more" : "item",
        kind: block.name,
        of: overflow ? of : [...of, "items", item.index ?? 0],
        shape: { type: "box", x: r(bx - item.w / 2), y: r(y), width: r(item.w), height: r(item.h), radius: 6 },
        fill: "bg",
        stroke: "line",
        ...(overflow ? { dash: "dashed" as const } : {}),
        words: item.words,
        ink: overflow ? "muted" : "fg",
        ...(overflow ? {} : { press: true })
      })
      y += item.h
    }
  }
  QUARTERS.forEach(([, column, row], index) => {
    const block = quarters[index]
    if (block !== undefined) place(block, x0 + quadW * (column + 0.5), y0 + quadH * (row + 0.5))
  })
  place(confusion, cx, cy)
  marks.push(...drawCynefinTransitions(model, blocks, confusion, cx, cy, rx, ry, x0, y0, right, bottom, small, options))

  return {
    title: pictureTitle(model),
    width: Math.ceil(Math.max(width, title?.words.width ?? 0) + 2 * Frame.PAD),
    height: Math.ceil(height + titleHeight + 2 * Frame.PAD),
    marks,
    ...(model.accDescr === undefined ? {} : { description: Label.decode(model.accDescr) })
  }
}

const pictureTitle = (model: Model): string => Prose.titleOf("Cynefin framework", model.title, model.accTitle)

const sentence = (transition: Transition): string =>
  `${META[transition.from].name} moves to ${META[transition.to].name}${transition.label === undefined || Label.blank(transition.label) ? "" : `: ${Label.decode(transition.label)}`}.`

/**
 * The Cynefin framework as a type: its name, and the functions over its model that title, check, draw and describe
 * it.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const type: Type.Type<Model> = Type.make({
  name: "cynefin",
  title: pictureTitle,
  check,
  draw,
  describe: (model) => {
    const lines = [Prose.heading(pictureTitle(model)), ""]
    if (model.accDescr !== undefined) lines.push(Label.decode(model.accDescr), "")
    lines.push("The Cynefin framework sorts a situation into one of five domains, each with its own way of deciding.", "")
    for (const name of DOMAINS) {
      const block = model.domains[lastAt(model.domains, name)]
      const meta = META[name]
      lines.push(`## ${meta.name}`, "", meta.decision === "" ? `${meta.practice}.` : `Decide by ${meta.decision}. ${meta.practice}.`, "")
      if (block === undefined || block.items.length === 0) lines.push("Nothing is listed here.", "")
      else lines.push(...block.items.map((item) => `- ${Label.decode(item)}`), "")
    }
    if (model.transitions.length > 0) lines.push("## Moves", "", ...model.transitions.map((transition) => `- ${sentence(transition)}`), "")
    return lines.join("\n").trimEnd()
  }
})
