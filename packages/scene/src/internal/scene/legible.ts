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
import * as Color from "../../Color.ts"
import { center } from "../geometry/box.ts"
import { evalAt, segmentsOf } from "../geometry/cubic.ts"
import type * as Look from "../look/lookTypes.ts"
import * as Palettes from "../look/palettes.ts"
import { covers, filled, groundOn, pictured, type Scheme, schemesOf, shade, told } from "./lint.ts"
import { boxesOf, search } from "./marks.ts"
import { apply, loose, outlineOf } from "./outline.ts"
import type * as Scene from "./sceneTypes.ts"
import { isIcon, isImage, isText } from "./sceneTypes.ts"

type Mark = Scene.Mark
type Point = Scene.Point

/** Where a mark's words, border or line must read: its middle, or up to three points along an unfilled line. */
const spots = (m: Mark): { readonly line: boolean; readonly at: ReadonlyArray<Point> } | undefined => {
  const { fill, stroke = "none", strokeWidth = 1 } = m.paint ?? {}
  const middle = { line: false, at: [center(loose(m))] }
  if (isText(m)) return Array.every(m.lines, String.isEmpty) ? undefined : middle
  if (isIcon(m) || isImage(m) || m.role === "grid" || !(strokeWidth > 0)) return undefined
  if (stroke === "none" || stroke === "canvas" || stroke === fill) return undefined
  if (filled(fill)) return middle
  const points = outlineOf(m).contours[0]?.points ?? []
  const n = segmentsOf(points)
  const at = Array.map(Array.dedupe(Array.map([1, 3, 5], (t) => Math.floor((t * n) / 6))), (k) => {
    const { x, y } = evalAt(points, k, 0.5)
    return apply(m.transform, x, y)
  })
  return n < 1 ? undefined : { line: true, at }
}

/** How a colour reads on one ground: their contrast, NaN on a ground that is no colour. */
interface Reading {
  readonly ratio: number
  readonly on: string
}
const WORST = /*#__PURE__*/ Order.mapInput(Order.Number, (r: Reading) => r.ratio)

/** `legible`'s work. */
const legibleIn = (scene: Scene.Scene, look: Look.Look) => {
  const palette: Record<string, Scene.Swatch> = { ...scene.palette }
  const problems: Array<Problem.Problem> = []
  const named = (c = "none"): boolean => c === "none" || Record.has(palette, c)
  if (Array.every(scene.marks, ({ paint }) => named(paint?.fill) && named(paint?.stroke))) return { scene, problems }
  const { drawn } = boxesOf(scene)
  const marks = [...drawn.marks]
  const swatch = (c: string) => Option.getOrUndefined(Record.get(palette, c)) ?? Palettes.swatchOf(look, c)
  const colour = (c: string, scheme: Scheme) => shade(swatch(c), c, scheme)
  const schemes = schemesOf(palette)
  const authored = new Set(Array.filter(drawn.marks, (m) => !isText(m) && !named(m.paint?.fill)))
  const said = new Set<string>()

  /**
   * The grounds under a mark where it must read, a colour a scheme: none where a look's colour is on no authored one,
   * or on a picture, whose colours are not known.
   */
  const groundsOf = (m: Mark, i: number, looks: boolean) => {
    const where = spots(m)
    if (where === undefined || (looks && authored.size === 0)) return undefined
    const under = Array.map(where.at, (q) => ({
      q,
      marks: Array.flatMap(search(scene, { ...q, width: 0, height: 0 }), (k) => {
        const o = k < i ? drawn.marks[k] : undefined
        return o === undefined ? [] : [o]
      })
    }))
    if (looks && !Array.some(under, (u) => Array.some(u.marks, (o) => authored.has(o) && covers(o, u.q)))) {
      return undefined
    }
    if (Array.some(under, (u) => pictured(u.marks, u.q, drawn.defs?.fills))) return undefined
    const r = (m.paint?.strokeWidth ?? 1) / 2 + 1
    const atEdge = (o: Mark, { x, y }: Point) =>
      !Array.every([[r, 0], [-r, 0], [0, r], [0, -r]] as const, ([dx, dy]) => covers(o, { x: x + dx, y: y + dy }))
    return Array.map(under, (u) => {
      const shown = Array.filter(
        u.marks,
        (o) => covers(o, u.q) && !(where.line && m.part !== undefined && o.part === m.part && atEdge(o, u.q))
      )
      return (scheme: Scheme) => groundOn(shown, (c) => colour(c, scheme))
    })
  }

  /** Says a part's words, or its lines, that no colour tried makes read: once each. */
  const say = (m: Mark, floor: number, k: string, scheme: Scheme, { on, ratio }: Reading) => {
    const at = m.part ? `/${m.part}` : ""
    if (said.has(`${floor}${at}`)) return
    said.add(`${floor}${at}`)
    const is = Number.isNaN(ratio) ? "of no known contrast (the ground is no colour)" : `${ratio.toFixed(2)}:1`
    problems.push(Problem.make("low-contrast", at, `${m.id} (${k}) on ${on} in ${scheme} is ${is}, under ${floor}:1`))
  }

  /** The colour a mark keeps or takes, in each scheme; none when its own reads, or is the author's. */
  const pick = (m: Mark, i: number, c: string, ink: boolean): ReadonlyArray<string> | undefined => {
    const looks = named(c) && !ink
    const grounds = groundsOf(m, i, looks) ?? []
    if (!Array.isReadonlyArrayNonEmpty(grounds)) return undefined
    const text = isText(m)
    const floor = text ? 4.5 : 3
    const border = !text && filled(m.paint?.fill) ? m.paint?.fill : undefined
    const worst = (k: string, scheme: Scheme) =>
      Array.min(
        Array.map(grounds, (ground): Reading => {
          const on = ground(scheme)
          if (Option.isNone(Color.rgba(on))) return { ratio: NaN, on }
          const ratio = Color.ratio(Color.over(colour(k, scheme), on, m.paint?.opacity), on)
          return { ratio: Option.getOrElse(ratio, () => Infinity), on }
        }),
        WORST
      )
    const reads = (k: string, scheme: Scheme) =>
      worst(k, scheme).ratio >= floor || (border !== undefined && worst(border, scheme).ratio >= 3)
    if (!ink && Array.every(schemes, (scheme) => reads(c, scheme))) return undefined
    const tried = looks || ink
      ? [c, ...(text ? ["text"] : ["edge", "strong"]), "textOnAccent", "#000000", "#ffffff"]
      : [c]
    // In each scheme the first colour tried that keeps the floor, else the one that comes closest.
    const picks = Array.map(
      schemes,
      (scheme) =>
        Option.getOrElse(
          Array.findFirst(tried, (k) => reads(k, scheme)),
          () => Array.reduce(tried, c, (a, b) => (worst(b, scheme).ratio > worst(a, scheme).ratio ? b : a))
        )
    )
    const failed = Array.findFirst(Array.zip(picks, schemes), ([k, scheme]) => !reads(k, scheme))
    if (Option.isSome(failed)) say(m, floor, ...failed.value, worst(...failed.value))
    return tried.length === 1 ? undefined : picks
  }

  /** The name a colour a scheme is drawn by: its own when they are one, else a token made of both. */
  const tokenOf = (picks: ReadonlyArray<string>): string => {
    const [l = "text", d = l] = picks
    const light = colour(l, "light")
    const dark = colour(d, "dark")
    const token = l === d ? l : `ink-${String.replace(light + dark, /\W/g, "")}`
    if (!String.startsWith(token, "#") && !Record.has(palette, token)) palette[token] = swatch(token) ?? { light, dark }
    return token
  }

  /** Draws a mark, and a line's own marks after it (its heads), in `token` where they were in `c`. */
  const repaint = (i: number, c: string, token: string) => {
    const taking = (x: string | undefined) => (x === c ? token : x)
    const part = marks[i]?.part
    for (let j = i; j === i || (part !== undefined && marks[j]?.part === part); j++) {
      const o = marks[j]
      if (o?.paint === undefined || isText(o)) continue
      const { fill, stroke } = o.paint
      marks[j] = { ...o, paint: { ...o.paint, fill: j > i ? taking(fill) : fill, stroke: taking(stroke) } }
    }
  }

  for (const i of marks.keys()) {
    const m = marks[i]
    if (m === undefined) continue
    const ink = isText(m) && m.paint?.fill === "ink"
    const c = isText(m) ? (ink ? "text" : m.paint?.fill ?? "text") : m.paint?.stroke ?? "none"
    const picks = pick(m, i, c, ink) ?? (ink ? ["text"] : undefined)
    if (picks === undefined) continue
    const token = tokenOf(picks)
    if (isText(m)) marks[i] = { ...m, paint: { ...m.paint, fill: token } }
    else repaint(i, c, token)
  }
  const painted = Array.map(scene.marks, (m, i) => {
    const now = marks[i]?.paint
    return now === drawn.marks[i]?.paint ? m : { ...m, paint: { ...m.paint, fill: now?.fill, stroke: now?.stroke } }
  })
  return { scene: { ...scene, marks: painted, palette }, problems }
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
