/**
 * What shows behind a mark at a point, and how a colour reads on it: the one rule of every contrast check (`legible`,
 * the lint and the look's paint). Measured where the marks are drawn. No Schema and no Effect.
 */
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Color from "../../Color.ts"
import { center, overlaps } from "../geometry/box.ts"
import { isBoxed, isEllipse, isImage, isText } from "./guards.ts"
import { search } from "./marks.ts"
import { clipFlat, type Flat, flat, inside, loose } from "./outline.ts"
import type * as Scene from "./sceneTypes.ts"
import { cutsOf, placed } from "./space.ts"

type Mark = Scene.Mark
type Point = Scene.Point

export const filled = (f: string | undefined): boolean => f !== undefined && f !== "none" && f !== "transparent"

const holds = ({ box, closed, fillRule, rings }: Flat, at: Point): boolean =>
  closed && overlaps(box, { ...at, width: 0, height: 0 }, -1e-9) && inside(rings, fillRule, at.x, at.y)

/** Whether a point lies on a mark's area, as drawn, where its clip does not hide it. */
const on = (m: Mark, at: Point): boolean => {
  const clip = m.clip === undefined ? null : clipFlat(m)
  if (clip !== null && !holds(clip, at)) return false
  if (m.transform === undefined && isBoxed(m)) {
    const dx = Math.min(at.x - m.x, m.x + m.width - at.x)
    const dy = Math.min(at.y - m.y, m.y + m.height - at.y)
    // Only in a corner, which may be round, is its outline asked.
    if (dx < 0 || dy < 0 || dx >= (m.radius ?? 0) || dy >= (m.radius ?? 0)) return dx >= 0 && dy >= 0
  }
  if (isEllipse(m) && m.transform === undefined) return ((at.x - m.cx) / m.rx) ** 2 + ((at.y - m.cy) / m.ry) ** 2 <= 1
  return holds(flat(m), at)
}

/** Whether a mark's fill hides what is under it at a point: any but words' and pictures', whose colours are not one. */
export const covers = (m: Mark | undefined, at: Point): boolean =>
  m !== undefined && filled(m.paint?.fill) && !isText(m) && !isImage(m) && on(m, at)

/** Whether a mark's middle lies on one of `shapes`' fills. */
export const lies = (m: Mark, shapes: ReadonlyArray<Mark>): boolean =>
  Array.some(shapes, (o) => covers(o, center(loose(m))))

/**
 * The topmost shape behind a mark at the start, the middle and the end of its box, of those that `fills`, a picture
 * with them; none where nothing is behind it.
 */
export const topsAt = (
  scene: Scene.Scene,
  i: number,
  fills: (m: Mark) => boolean
): ReadonlyArray<Mark | undefined> => {
  const { marks } = placed(scene)
  const m = marks[i]
  if (m === undefined) return []
  const { height, width, x, y } = loose(m)
  return Array.map([0.05, 0.5, 0.95], (share) => {
    const at = { x: x + width * share, y: y + height / 2 }
    const behind = (k: number): boolean => {
      const authored = scene.marks[k]
      const o = marks[k]
      if (k >= i || authored === undefined || o === undefined || isText(o)) return false
      if ((o.paint?.opacity ?? 1) < 0.5 || !(isImage(o) || filled(o.paint?.fill) || o.made !== undefined)) return false
      return on(o, at) && fills(authored) && Array.every(cutsOf(scene, authored), (cut) => holds(cut, at))
    }
    const top = Array.findLast(search(scene, { ...at, width: 0, height: 0 }), behind)
    return Option.getOrUndefined(Option.map(top, (k) => scene.marks[k]))
  })
}

/** What shows at a point: the shapes whose fills cover it, in drawing order. */
export type Ground = ReadonlyArray<Mark>

/**
 * The ground of the mark at `i` at a point. None when an image, a gradient or a pattern shows there, with no opaque
 * fill of one colour drawn over it: what the colours are there is not known.
 */
export const groundAt = (scene: Scene.Scene, i: number, at: Point): Option.Option<Ground> => {
  const { defs, marks } = placed(scene)
  const under = Array.flatMap(search(scene, { ...at, width: 0, height: 0 }), (k) => {
    const authored = scene.marks[k]
    const o = marks[k]
    if (k >= i || authored === undefined || o === undefined) return []
    return Array.every(cutsOf(scene, authored), (cut) => holds(cut, at)) ? [o] : []
  })
  const unknown = (o: Mark) => isImage(o) || Record.has(defs?.fills ?? {}, o.paint?.fill ?? "")
  const top = Array.findLast(under, (o) => unknown(o) ? on(o, at) : (o.paint?.opacity ?? 1) >= 1 && covers(o, at))
  return Option.exists(top, unknown) ? Option.none() : Option.some(Array.filter(under, (o) => covers(o, at)))
}

/** The colour a ground shows: each fill laid over the last, from the canvas up. */
export const shown = (ground: Ground, colour: (name: string) => string): string =>
  Array.reduce(ground, colour("canvas"), (below, o) => {
    const fill = colour(o.paint?.fill ?? "canvas")
    if (Option.isSome(Color.rgba(below))) return Color.over(fill, below, o.paint?.opacity)
    // On a ground that is no colour, only an opaque fill gives one.
    const opacity = o.paint?.opacity ?? 1
    const alpha = Number.isFinite(opacity) ? opacity : 1
    return Option.exists(Color.rgba(fill), (f) => alpha * f[3] >= 1) ? fill : below
  })

/** An ink on a colour: how it is drawn there, and their contrast. */
export interface Reading {
  readonly on: string
  readonly ink: string
  readonly ratio: number
}

/** How an ink reads at an opacity: at no known contrast (NaN) on what is no colour, at any (Infinity) when it is none. */
export const reading = (ink: string, on: string, opacity: number | undefined): Reading => {
  const drawn = Color.over(ink, on, opacity)
  const ratio = Option.isNone(Color.rgba(on)) ? NaN : Option.getOrElse(Color.ratio(drawn, on), () => Infinity)
  return { on, ink: drawn, ratio }
}

export type Scheme = "light" | "dark"

/** The palettes a scene's colours come in: the dark one when some colour has a dark value of its own. */
export const schemesOf = (palette: Scene.Scene["palette"]): ReadonlyArray<Scheme> =>
  Array.some(Record.values(palette), (s) => s.dark !== undefined) ? ["light", "dark"] : ["light"]

/** A swatch's colour in a scheme; a name that has no swatch is read as the CSS colour it may be. */
export const shade = (swatch: Scene.Swatch | undefined, name: string, scheme: Scheme): string =>
  (scheme === "dark" ? swatch?.dark : undefined) ?? swatch?.light ?? name
