/**
 * Words (4.5:1) and lines and borders (3:1) made to read on authored colours (WCAG 1.4.3, 1.4.11), run in every draw's
 * finish: a look's colour that does not is changed for one that does, and an author's is said. Measured where the marks
 * are drawn; the colours chosen go onto the marks as authored. No Schema and no Effect.
 */
import type * as Observe from "@effect-diagram/doc/Observe"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Record from "effect/Record"
import * as String from "effect/String"
import { center } from "../geometry/box.ts"
import { evalAt, segmentsOf } from "../geometry/cubic.ts"
import type * as Look from "../look/lookTypes.ts"
import * as Palettes from "../look/palettes.ts"
import * as Ground from "./ground.ts"
import { isIcon, isImage, isText } from "./guards.ts"
import { told } from "./lint.ts"
import { boxesOf } from "./marks.ts"
import { apply, loose, outlineOf } from "./outline.ts"
import type * as Scene from "./sceneTypes.ts"

type Mark = Scene.Mark
type Point = Scene.Point

// ── What must read ───────────────────────────────────────────────────────────

/** What a mark shows that must read, its words, its border or a line: in what colour, where, and how well. */
interface Ask {
  /** The colour it is drawn in; `ink` for words that take any that reads. */
  readonly own: string
  /** Whether that is a colour of the look's, which reads on the look's own: only an author's fill is asked about. */
  readonly looks: boolean
  /** The colours it may take, the first that reads: only its own when its author chose that. */
  readonly tries: Array.NonEmptyReadonlyArray<string>
  readonly floor: number
  readonly at: ReadonlyArray<Point>
  /** The fill inside a border: where that reads, the shape does. */
  readonly inside?: string | undefined
  /** Whether it is a line, along which its own part's shapes may end. */
  readonly line?: boolean
}

/** The contrast words and lines must have, and the look's colours that take the place of one that lacks it. */
const WORDS = { floor: 4.5, tries: ["text", "textOnAccent", "#000000", "#ffffff"] } as const
const LINES = { floor: 3, tries: ["edge", "strong", "textOnAccent", "#000000", "#ffffff"] } as const

/** Up to three points along a line. */
const along = (m: Mark): ReadonlyArray<Point> => {
  const points = outlineOf(m).contours[0]?.points ?? []
  const n = segmentsOf(points)
  return Array.map(n < 1 ? [] : Array.dedupe(Array.map([1, 3, 5], (t) => Math.floor((t * n) / 6))), (k) => {
    const { x, y } = evalAt(points, k, 0.5)
    return apply(m.transform, x, y)
  })
}

const asks = (m: Mark, named: (c: string) => boolean): Ask | undefined => {
  const { fill, stroke = "none", strokeWidth = 1 } = m.paint ?? {}
  const asked = (own: string, { floor, tries }: typeof WORDS | typeof LINES) => ({
    own,
    looks: named(own),
    floor,
    tries: [own, ...(named(own) ? tries : [])] as const
  })
  if (isText(m)) {
    const at = Array.every(m.lines, String.isEmpty) ? [] : [center(loose(m))]
    return fill === "ink" ? { own: fill, looks: false, ...WORDS, at } : { ...asked(fill ?? "text", WORDS), at }
  }
  if (isIcon(m) || isImage(m) || m.role === "grid" || !(strokeWidth > 0)) return undefined
  if (stroke === "none" || stroke === "canvas" || stroke === fill) return undefined
  return Ground.filled(fill)
    ? { ...asked(stroke, LINES), at: [center(loose(m))], inside: fill }
    : { ...asked(stroke, LINES), at: along(m), line: true }
}

/** Whether a shape of a line's own part ends along it at a point: the line is its edge, not drawn on it. */
const endsAlong = (o: Mark, m: Mark, { x, y }: Point): boolean => {
  const r = (m.paint?.strokeWidth ?? 1) / 2 + 1
  const around = [[r, 0], [-r, 0], [0, r], [0, -r]] as const
  return m.part !== undefined && o.part === m.part &&
    !Array.every(around, ([dx, dy]) => Ground.covers(o, { x: x + dx, y: y + dy }))
}

/** The grounds a mark must read on, one a point: none on a picture, or where `on` is given and shows at no point. */
const groundsOf = (scene: Scene.Scene, i: number, m: Mark, { at, line }: Ask, on: ReadonlySet<Mark> | undefined) => {
  if (on?.size === 0) return []
  const all = Option.getOrElse(Option.all(Array.map(at, (p) => Ground.groundAt(scene, i, p))), () => [])
  if (on !== undefined && !Array.some(all, (g) => Array.some(g, (o) => on.has(o)))) return []
  return line === true ? Array.zipWith(all, at, (g, p) => Array.filter(g, (o) => !endsAlong(o, m, p))) : all
}

// ── The colour that reads ────────────────────────────────────────────────────

/** The colour a mark takes in a scheme, how it reads on the worst of its grounds, and whether that is enough. */
interface Choice extends Ground.Reading {
  readonly name: string
  readonly reads: boolean
}
const WORST = /*#__PURE__*/ Order.mapInput(Order.Number, (r: Ground.Reading) => r.ratio)

/** The first of the colours a mark may take that reads on every ground, else the one that comes closest. */
const choose = (
  m: Mark,
  { floor, inside, tries }: Ask,
  grounds: Array.NonEmptyReadonlyArray<Ground.Ground>,
  colour: (name: string) => string
): Choice => {
  const seen = Array.map(grounds, (g) => Ground.shown(g, colour))
  const read = (name: string) => Array.map(seen, (on) => Ground.reading(colour(name), on, m.paint?.opacity))
  const worst = (name: string) => Array.min(read(name), WORST)
  const kept = inside !== undefined && worst(inside).ratio >= 3
  const first = Array.findFirst(tries, (name) => kept || worst(name).ratio >= floor)
  const name = Option.getOrElse(first, () => Array.max(tries, Order.mapInput(WORST, worst)))
  return { name, reads: Option.isSome(first), ...worst(name) }
}

/** A scene's colours by name, the look's where it names none, and names for those its marks take: `palette` as it grows. */
const coloursOf = (scene: Scene.Scene, look: Look.Look) => {
  const palette: Record<string, Scene.Swatch> = { ...scene.palette }
  const swatch = (c: string) => Option.getOrUndefined(Record.get(palette, c)) ?? Palettes.swatchOf(look, c)
  const colour = (c: string, scheme: Ground.Scheme) => Ground.shade(swatch(c), c, scheme)
  return {
    palette,
    schemes: Ground.schemesOf(palette),
    colour,
    named: (c: string): boolean => c === "none" || Record.has(palette, c),
    /** What a colour a scheme is drawn by: its own name when they are one, else a token made of both. */
    nameOf: ([l = "text", d = l]: ReadonlyArray<string>): string => {
      const light = colour(l, "light")
      const dark = colour(d, "dark")
      const name = l === d ? l : `ink-${String.replace(light + dark, /\W/g, "")}`
      if (!String.startsWith(name, "#") && !Record.has(palette, name)) palette[name] = swatch(name) ?? { light, dark }
      return name
    }
  }
}

// ── The pass ─────────────────────────────────────────────────────────────────

/** A paint in the colours given, with no key for one that it has not. */
const inColours = (paint: Scene.Paint | undefined, { fill, stroke }: Pick<Scene.Paint, "fill" | "stroke">) => ({
  ...paint,
  ...(fill !== undefined && { fill }),
  ...(stroke !== undefined && { stroke })
})

/** Draws a mark in `to`, and a line's heads, its part's marks right after it, where they were in the same colour. */
const redraw = (marks: Array<Mark>, i: number, m: Mark, from: string, to: string): void => {
  marks[i] = { ...m, paint: isText(m) ? { ...m.paint, fill: to } : { ...m.paint, stroke: to } }
  if (isText(m) || m.part === undefined) return
  const taking = (c: string | undefined) => (c === from ? to : c)
  for (let j = i + 1; marks[j]?.part === m.part; j++) {
    const o = marks[j]
    if (o?.paint === undefined || isText(o)) continue
    marks[j] = { ...o, paint: inColours(o.paint, { fill: taking(o.paint.fill), stroke: taking(o.paint.stroke) }) }
  }
}

const problem = (m: Mark, floor: number, c: Choice & { readonly scheme: Ground.Scheme }): Problem.Problem => {
  const is = Number.isNaN(c.ratio) ? "of no known contrast (the ground is no colour)" : `${c.ratio.toFixed(2)}:1`
  const at = m.part ? `/${m.part}` : ""
  return Problem.make("low-contrast", at, `${m.id} (${c.name}) on ${c.on} in ${c.scheme} is ${is}, under ${floor}:1`)
}

/** `legible`'s work. */
const legibleIn = (scene: Scene.Scene, look: Look.Look) => {
  const { colour, named, nameOf, palette, schemes } = coloursOf(scene, look)
  const plain = (c = "none") => named(c)
  if (Array.every(scene.marks, ({ paint }) => plain(paint?.fill) && plain(paint?.stroke))) {
    return { scene, problems: [] }
  }
  const { drawn } = boxesOf(scene)
  const marks = [...drawn.marks]
  const authored = new Set(Array.filter(marks, (m) => !isText(m) && !plain(m.paint?.fill)))
  // One a part's words, and one its lines.
  const problems = new Map<string, Problem.Problem>()
  for (const [i, m] of marks.entries()) {
    const ask = asks(m, named)
    if (ask === undefined) continue
    const grounds = groundsOf(scene, i, m, ask, ask.looks ? authored : undefined)
    const choices = Array.isReadonlyArrayNonEmpty(grounds)
      ? Array.map(schemes, (scheme) => ({ scheme, ...choose(m, ask, grounds, (c) => colour(c, scheme)) }))
      : []
    const failed = Array.findFirst(choices, (c) => !c.reads)
    const key = `${ask.floor}/${m.part ?? ""}`
    if (Option.isSome(failed) && !problems.has(key)) problems.set(key, problem(m, ask.floor, failed.value))
    const names = choices.length === 0 ? [ask.tries[0]] : Array.map(choices, (c) => c.name)
    if (Array.some(names, (c) => c !== ask.own)) redraw(marks, i, m, ask.own, nameOf(names))
  }
  const painted = Array.map(scene.marks, (m, i) => {
    const now = marks[i]?.paint
    return now === undefined || now === drawn.marks[i]?.paint ? m : { ...m, paint: inColours(m.paint, now) }
  })
  return { scene: { ...scene, marks: painted, palette }, problems: Array.fromIterable(problems.values()) }
}

/**
 * A scene with its words and lines made to read, and what could not be. Given a sink that takes `Observe.WIDE`, one
 * `scene/legible` event: the marks checked, those repainted, the colours added to the palette, and the problems found.
 */
export const legible = (
  scene: Scene.Scene,
  look: Look.Look,
  sink?: Observe.Sink
): [Scene.Scene, Array<Problem.Problem>] => {
  const out = told(sink, "scene/legible", () => legibleIn(scene, look), (done) => ({
    marks: scene.marks.length,
    repainted: Array.countBy(done.scene.marks, (m, i) => m !== scene.marks[i]),
    swatches: Record.size(done.scene.palette) - Record.size(scene.palette)
  }))
  return [out.scene, out.problems]
}
