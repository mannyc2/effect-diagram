/**
 * The laws' geometry: points, the seeded generator, the screen a law drags on at a zoom, and marks as drawn: their
 * boxes, how much of each shows, and their colours. Plain.
 */
import * as Camera from "@effect-diagram/scene/Camera"
import * as Color from "@effect-diagram/scene/Color"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import type * as Drag from "../../../Drag.ts"
import type { Driver } from "./driver.ts"

/** A point, in a scene's space or on the screen. */
export type Point = Scene.Point

/** The distance between two points. */
export const hyp = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y)

/** The point a share `t` of the way from `a` to `b`. */
export const lerp = (a: Point, b: Point, t: number): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })

/** A point moved by `d` in direction `angle` (radians). */
export const toward = (p: Point, angle: number, d: number): Point => ({
  x: p.x + d * Math.cos(angle),
  y: p.y + d * Math.sin(angle)
})

/** A seeded generator of numbers in [0, 1) (mulberry32): the same seed, the same paths (T1). */
export const rng = (seed: number): () => number => {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// ── The screen ────────────────────────────────────────────────────────────────

/**
 * The camera a law drags through at a zoom: looking at the scene's origin, unturned. A law reads it with a viewport of
 * no size (drag-semantics §7: with `Camera.identity`, screen and scene agree), so a screen point is the scene point
 * times the zoom, and every feel distance in screen px is that many over the zoom in the scene.
 */
export const cameraAt = (zoom: number): Camera.Camera => Camera.make({ zoom })

/** Where a scene point shows on the screen at a zoom. */
export const toScreen = (zoom: number, p: Point): Point => Camera.project(cameraAt(zoom), Scene.size(0, 0), p)

/** The scene point under a screen point at a zoom. */
export const toScene = (zoom: number, p: Point): Point => ({ x: p.x / zoom, y: p.y / zoom })

// ── Marks as drawn ────────────────────────────────────────────────────────────

/** A box. */
export type Box = Scene.Box

/** A mark's box as drawn (its transform, pose and groups applied), in the scene's space. */
export const boxOf = (scene: Scene.Scene, mark: Scene.Mark): Box => {
  const b = Scene.bounds([mark])
  // SVG's matrix(a, b, c, d, e, f): x' = a x + c y + e, y' = b x + d y + f.
  const [ma, mb, mc, md, me, mf] = Scene.worldTransform(scene, mark)
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const x of [b.x, b.x + b.width]) {
    for (const y of [b.y, b.y + b.height]) {
      const [px, py] = [ma * x + mc * y + me, mb * x + md * y + mf]
      ;[x0, y0, x1, y1] = [Math.min(x0, px), Math.min(y0, py), Math.max(x1, px), Math.max(y1, py)]
    }
  }
  return Scene.box(x0, y0, x1 - x0, y1 - y0)
}

/** A mark as a law compares it: its box as drawn and how much of it shows. */
export interface Drawn {
  readonly box: Box
  readonly opacity: number
  readonly part: string | undefined
}

/** Every mark of a scene as drawn, by its id. */
export const drawnOf = (scene: Scene.Scene): ReadonlyMap<string, Drawn> => {
  const out = new Map<string, Drawn>()
  for (const mark of scene.marks) {
    out.set(mark.id, { box: boxOf(scene, mark), opacity: Scene.effectiveOpacity(scene, mark), part: mark.part })
  }
  return out
}

/** How far a box moved, in its space: the largest move of any of its edges. */
export const boxMove = (a: Box, b: Box): number =>
  Math.max(
    Math.abs(a.x - b.x),
    Math.abs(a.y - b.y),
    Math.abs(a.x + a.width - b.x - b.width),
    Math.abs(a.y + a.height - b.y - b.height)
  )

/**
 * How much a mark changed between two drawings, in screen px: its box's move at the zoom, or its opacity's change with
 * a whole fade counted as `fade` px (the scene's diagonal: a fade as slow as crossing the scene). A mark one drawing
 * lacks counts as faded out there.
 */
export const markChange = (a: Drawn | undefined, b: Drawn | undefined, zoom: number, fade: number): number => {
  if (a === undefined) return b === undefined ? 0 : b.opacity * fade
  if (b === undefined) return a.opacity * fade
  return Math.max(boxMove(a.box, b.box) * zoom, Math.abs(a.opacity - b.opacity) * fade)
}

/** The mark that changed most between two drawings, leaving out the marks `skip` passes: its id and change. */
export const mostChanged = (
  a: ReadonlyMap<string, Drawn>,
  b: ReadonlyMap<string, Drawn>,
  zoom: number,
  fade: number,
  skip: (id: string) => boolean = () => false
): { readonly id: string; readonly change: number } => {
  let best = { id: "", change: 0 }
  const visit = (id: string) => {
    if (skip(id)) return
    const change = markChange(a.get(id), b.get(id), zoom, fade)
    if (change > best.change) best = { id, change }
  }
  for (const id of a.keys()) visit(id)
  for (const id of b.keys()) if (!a.has(id)) visit(id)
  return best
}

/**
 * A fill or a stroke as a law compares it: drawing nothing, none named or `none` (`undefined`); what it cannot read as
 * a colour, a gradient or a value no colour parses as (`"unread"`); else its colour in each palette, light then dark,
 * as one sees it: OKLab with okhsl's lightness (`lightness`), premultiplied by its alpha as `between` mixes colours,
 * that alpha last.
 */
export type Tint = undefined | "unread" | ReadonlyArray<readonly [L: number, a: number, b: number, alpha: number]>

/**
 * OKLab's lightness as one sees it, okhsl's toe of it (Ottosson's `Lr`, black 0 and white 1 kept): OKLab's L rises
 * steeply out of black, where it reads #020101 against #000000, a step no one sees, as 0.07 of black to white; the toe
 * reads it as 0.02, and about 1.15 times L's steps in the middle.
 */
const lightness = (L: number): number => {
  const [k1, k2] = [0.206, 0.03]
  const k3 = (1 + k1) / (1 + k2)
  const x = k3 * L - k1
  return (x + Math.sqrt(x * x + 4 * k2 * k3 * L)) / 2
}

/** Each mark's fill and stroke as drawn (`Tint`), and how much of the mark shows (its opacity), by its id. */
export type Colours = ReadonlyMap<string, readonly [fill: Tint, stroke: Tint, shows: number]>

/** A paint value as each palette draws it (`Tint`). */
const tintOf = (scene: Scene.Scene, v: string | undefined): Tint => {
  if (v === undefined || v === "none") return undefined
  if (scene.defs?.fills !== undefined && Record.has(scene.defs.fills, v)) return "unread"
  const swatch = Option.getOrUndefined(Record.get(scene.palette, v))
  const [light, dark] = swatch === undefined ? [v, v] : [swatch.light, swatch.dark ?? swatch.light]
  const both = Option.getOrUndefined(Option.all([Color.toOklab(light), Color.toOklab(dark)]))
  return both === undefined
    ? "unread"
    : Array.map(both, (c) => [lightness(c[0]) * c[3], c[1] * c[3], c[2] * c[3], c[3]] as const)
}

/**
 * The fill a mark is drawn in, as the writers draw it and `between` mixes it: the one it names; a text naming none, its
 * palette's `text`, an icon its `text2`, either black where the palette lacks the token (SVG's own fill); none for any
 * other mark.
 */
const fillOf = (scene: Scene.Scene, mark: Scene.Mark): string | undefined => {
  const ink = mark._tag === "Text" ? "text" : mark._tag === "Icon" ? "text2" : undefined
  return mark.paint?.fill ?? (ink === undefined ? undefined : Record.has(scene.palette, ink) ? ink : "#000000")
}

/** Every mark's colours as drawn (`Colours`), a token read through each of the scene's palettes. */
export const coloursOf = (scene: Scene.Scene): Colours => {
  const out = new Map<string, readonly [Tint, Tint, number]>()
  for (const mark of scene.marks) {
    const shows = Scene.effectiveOpacity(scene, mark)
    out.set(mark.id, [tintOf(scene, fillOf(scene, mark)), tintOf(scene, mark.paint?.stroke), shows])
  }
  return out
}

/** No paint, as `between` mixes a paint that draws nothing: clear, in each palette. */
const CLEAR: Exclude<Tint, undefined | "unread"> = [[0, 0, 0, 0], [0, 0, 0, 0]]

/**
 * How far a paint moved, a whole change (black to white, opaque to clear) 1: the most either palette's colour or its
 * alpha moved; a paint that draws nothing read as clear, as `between` mixes it, and a whole change against one unread;
 * none where both draw and either is unread.
 */
const tintMove = (p: Tint, q: Tint): number => {
  if (p === undefined && q === undefined) return 0
  if (p === "unread" || q === "unread") return p === undefined || q === undefined ? 1 : 0
  const [a, b] = [p ?? CLEAR, q ?? CLEAR]
  return Array.reduce(a, 0, (most, t, i) => {
    const u = b[i] ?? t
    return Math.max(most, Math.hypot(t[0] - u[0], t[1] - u[1], t[2] - u[2]), Math.abs(t[3] - u[3]))
  })
}

/**
 * The mark whose fill or stroke changed most between two drawings, in screen px: its move as `tintMove` reads it, by
 * as much of the mark as shows (the more of its two opacities; a change of opacity is `mostChanged`'s, as `between`
 * mixes it apart from the colours), a whole change counted as `fade` px, as a whole fade is. A mark one drawing lacks
 * is `mostChanged`'s.
 */
export const mostRepainted = (
  a: Colours,
  b: Colours,
  fade: number
): { readonly id: string; readonly change: number } => {
  let best = { id: "", change: 0 }
  for (const [id, [fill, stroke, shows]] of a) {
    const now = b.get(id)
    if (now === undefined) continue
    const change = Math.max(tintMove(fill, now[0]), tintMove(stroke, now[1])) * Math.max(shows, now[2]) * fade
    if (change > best.change) best = { id, change }
  }
  return best
}

/** The marks that draw a part (its own and those that show it), by id. */
export const partMarks = (scene: Scene.Scene, part: string): ReadonlySet<string> => {
  const out = new Set<string>()
  for (const mark of scene.marks) {
    if (mark.part === part || (mark.parts !== undefined && Array.contains(mark.parts, part))) out.add(mark.id)
  }
  return out
}

/** Where a press falls on its part's main mark: `(u, v)` across and down its box. */
export interface Grip {
  readonly u: number
  readonly v: number
}

/** The point `(u, v)` across and down a box. */
export const atGrip = (box: Box, grip: Grip): Point => ({
  x: box.x + grip.u * box.width,
  y: box.y + grip.v * box.height
})

/**
 * Where a grab sits on the part keyed `part` in a scene, by the engine's own rule (`Drag.grabPoint`: a line's end, or
 * that point of its main mark's box); none when the scene does not draw the part.
 */
export const gripIn = (driver: Driver, scene: Scene.Scene, part: string, grab: Drag.Grab): Option.Option<Point> =>
  Option.fromUndefinedOr(driver.grabPoint(scene, part, grab))

/**
 * The key the held part goes by once `action` is shown from `state`, the state it applies to: the target's word for
 * it, by the grab (a line's moved end).
 */
export const heldKey = <S, A, R, E>(
  target: Drag.Target<S, A, R, E>,
  part: string,
  grab: Drag.Grab,
  shown: Option.Option<A>,
  state: S
): string =>
  Option.match(shown, {
    onNone: () => part,
    onSome: (a) => target.heldAfter?.(part, a, grab, state) ?? part
  })
