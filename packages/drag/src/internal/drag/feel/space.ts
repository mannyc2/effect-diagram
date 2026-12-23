/**
 * The laws' geometry: points, the seeded generator, the screen a law drags on at a zoom, and marks as drawn: their
 * boxes, how much of each shows, and their colours. Plain.
 */
import * as Camera from "@effect-diagram/scene/Camera"
import * as Color from "@effect-diagram/scene/Color"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import { memoize } from "effect/Function"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Record from "effect/Record"

/** A point, in a scene's space or on the screen. */
export type Point = Scene.Point

/** A mark's kinds (Scene's union), told apart by tag. */
const { $is: isMark } = /*#__PURE__*/ Data.taggedEnum<Scene.Mark>()

/** A text. */
export const isTextMark = /*#__PURE__*/ isMark("Text")

/** An icon. */
const isIconMark = /*#__PURE__*/ isMark("Icon")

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

/**
 * A mark's box as drawn, in the scene's space: its outline through its whole map (its transform, its pose, its groups'
 * and the camera's) applied once, as the engine places a part's main mark (`Drag.mainMarks`). A mark no group, pose or
 * camera places, a copy so placed among them, is drawn by its own transform alone.
 */
export const boxOf = (scene: Scene.Scene, mark: Scene.Mark): Box => {
  if (mark.group === undefined && mark.pose === undefined && scene.camera === undefined) return Scene.bounds([mark])
  const { group: _group, pose: _pose, ...own } = mark
  return Scene.bounds([{ ...own, transform: Scene.worldTransform(scene, mark) }])
}

/** A mark as a law compares it: its box as drawn and how much of it shows. */
export interface Drawn {
  readonly box: Box
  readonly opacity: number
  readonly part: string | undefined
}

/** Every mark of a scene as drawn, by its id (once a scene: scenes are immutable). */
export const drawnOf = /*#__PURE__*/ memoize((scene: Scene.Scene): ReadonlyMap<string, Drawn> =>
  new Map(Array.map(scene.marks, (mark) => [
    mark.id,
    { box: boxOf(scene, mark), opacity: Scene.effectiveOpacity(scene, mark), part: mark.part }
  ]))
)

/** What a change is measured in: the zoom, and the scene's diagonal on the screen, which a whole fade counts as. */
export interface Scale {
  readonly zoom: number
  readonly diag: number
}

/** How far a box moved, in its space: the largest move of any of its edges. */
const boxMove = (a: Box, b: Box): number =>
  Math.max(
    Math.abs(a.x - b.x),
    Math.abs(a.y - b.y),
    Math.abs(a.x + a.width - b.x - b.width),
    Math.abs(a.y + a.height - b.y - b.height)
  )

/**
 * How a mark changed between two drawings, in screen px: its box's move at the zoom, and its opacity's change, a whole
 * fade counted as the scene's diagonal (a fade as slow as crossing the scene). A mark one drawing lacks is faded out
 * there, and has not moved.
 */
export const changeOf = (scale: Scale, a: Drawn | undefined, b: Drawn | undefined) => ({
  move: a === undefined || b === undefined ? 0 : boxMove(a.box, b.box) * scale.zoom,
  fade: Math.abs((a?.opacity ?? 0) - (b?.opacity ?? 0)) * scale.diag
})

/** How much a mark changed between two drawings, in screen px: its move or its fade, the more (`changeOf`). */
export const markChange = (scale: Scale, a: Drawn | undefined, b: Drawn | undefined): number => {
  const { fade, move } = changeOf(scale, a, b)
  return Math.max(move, fade)
}

/** Every mark two scenes draw, by id, either drawing it. */
export const idsOf = (a: Scene.Scene, b: Scene.Scene): ReadonlyArray<string> => [
  ...new Set([...drawnOf(a).keys(), ...drawnOf(b).keys()])
]

/** A mark that changed, and by how much, in screen px. */
export interface Changed {
  readonly id: string
  readonly change: number
}

/** The mark that changed most between two scenes, leaving out the marks `skip` holds: its id and change. */
export const mostChanged = (scale: Scale, a: Scene.Scene, b: Scene.Scene, skip?: ReadonlySet<string>): Changed => {
  let best = { id: "", change: 0 }
  for (const id of a === b ? [] : idsOf(a, b)) {
    const change = skip?.has(id) === true ? 0 : markChange(scale, drawnOf(a).get(id), drawnOf(b).get(id))
    if (change > best.change) best = { id, change }
  }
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
  const k1 = 0.206
  const k2 = 0.03
  const k3 = (1 + k1) / (1 + k2)
  const x = k3 * L - k1
  return (x + Math.sqrt(x * x + 4 * k2 * k3 * L)) / 2
}

/** A mark's fill and stroke as drawn, and how much of the mark shows (its opacity). */
type Colour = readonly [fill: Tint, stroke: Tint, shows: number]

/**
 * A paint value as each palette names it, light then dark: none where it draws nothing (none named, or `none`), and
 * `"unread"` where it names a fill the scene defines (a gradient).
 */
const namedIn = (scene: Scene.Scene, v: string | undefined): undefined | "unread" | readonly [string, string] => {
  if (v === undefined || v === "none") return undefined
  if (scene.defs?.fills !== undefined && Record.has(scene.defs.fills, v)) return "unread"
  const swatch = Option.getOrUndefined(Record.get(scene.palette, v))
  return swatch === undefined ? [v, v] : [swatch.light, swatch.dark ?? swatch.light]
}

/** A colour as `Tint` reads it: OKLab with okhsl's lightness, premultiplied by its alpha, that alpha last. */
const readOf = (c: Color.Oklab): readonly [number, number, number, number] => [
  lightness(c[0]) * c[3],
  c[1] * c[3],
  c[2] * c[3],
  c[3]
]

/** A paint value as each palette draws it (`Tint`). */
const tintOf = (scene: Scene.Scene, v: string | undefined): Tint => {
  const named = namedIn(scene, v)
  if (named === undefined || named === "unread") return named
  const both = Option.getOrUndefined(Option.all([Color.toOklab(named[0]), Color.toOklab(named[1])]))
  return both === undefined ? "unread" : Array.map(both, readOf)
}

/** A channel half a byte either way, kept within the bytes a colour is written in. */
const HALF_BYTE = [-0.5, 0.5] as const

/**
 * How far a colour may lie from the one it was written for, as `tintMove` reads a colour, a whole change 1: written to
 * whole bytes of sRGB (scene `Color`'s `written`), each channel up to half a byte off the mix, so the most any corner
 * of that half-byte box (within 0 to 255) moves its reading; 0 where it does not read as sRGB.
 */
const roundingOf = (v: string): number =>
  Option.match(Color.rgba(v), {
    onNone: () => 0,
    onSome: ([r, g, b, alpha]) => {
      const at = readOf(Color.oklab([r, g, b, alpha]))
      const byte = (c: number, d: number) => Number.clamp(c + d, { minimum: 0, maximum: 255 })
      let most = 0
      for (const dr of HALF_BYTE) {
        for (const dg of HALF_BYTE) {
          for (const db of HALF_BYTE) {
            const q = readOf(Color.oklab([byte(r, dr), byte(g, dg), byte(b, db), alpha]))
            most = Math.max(most, Math.hypot(q[0] - at[0], q[1] - at[1], q[2] - at[2]))
          }
        }
      }
      return most
    }
  })

/** A paint value's rounding as written (`roundingOf`), the more of its two palettes'; 0 where it draws no colour. */
const paintRounding = (scene: Scene.Scene, v: string | undefined): number => {
  const named = namedIn(scene, v)
  return named === undefined || named === "unread" ? 0 : Math.max(roundingOf(named[0]), roundingOf(named[1]))
}

/**
 * The fill a mark is drawn in, as the writers draw it and `between` mixes it: the one it names; a text naming none, its
 * palette's `text`, an icon its `text2`, either black where the palette lacks the token (SVG's own fill); none for any
 * other mark.
 */
const fillOf = (scene: Scene.Scene, mark: Scene.Mark): string | undefined => {
  const ink = isTextMark(mark) ? "text" : isIconMark(mark) ? "text2" : undefined
  return mark.paint?.fill ?? (ink === undefined ? undefined : Record.has(scene.palette, ink) ? ink : "#000000")
}

/** Every mark's colours as drawn, by its id, a token read through each of the scene's palettes (once a scene). */
export const coloursOf = /*#__PURE__*/ memoize((scene: Scene.Scene): ReadonlyMap<string, Colour> => {
  const tints = new Map<string | undefined, Tint>()
  const read = (v: string | undefined): Tint => {
    if (!tints.has(v)) tints.set(v, tintOf(scene, v))
    return tints.get(v)
  }
  return new Map(Array.map(scene.marks, (mark) => [
    mark.id,
    [read(fillOf(scene, mark)), read(mark.paint?.stroke), Scene.effectiveOpacity(scene, mark)]
  ]))
})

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
  const a = p ?? CLEAR
  const b = q ?? CLEAR
  return Array.reduce(a, 0, (most, t, i) => {
    const u = b[i] ?? t
    return Math.max(most, Math.hypot(t[0] - u[0], t[1] - u[1], t[2] - u[2]), Math.abs(t[3] - u[3]))
  })
}

/** How far a mark's fill or stroke moved (`tintMove`), by as much of the mark as shows, a whole change 1. */
export const repaint = (a: Colour, b: Colour): number =>
  Math.max(tintMove(a[0], b[0]), tintMove(a[1], b[1])) * Math.max(a[2], b[2])

/**
 * How far a mark's fill and stroke may each be off between two drawings by their rounding as written (`roundingOf`):
 * half a byte in each channel of each drawing, the more of the two paints', by as much of the mark as shows.
 */
const roundings = (a: Scene.Scene, b: Scene.Scene, id: string, shows: number): number => {
  const p = Array.findFirst(a.marks, (m) => m.id === id)
  const q = Array.findFirst(b.marks, (m) => m.id === id)
  if (Option.isNone(p) || Option.isNone(q)) return 0
  const fill = paintRounding(a, fillOf(a, p.value)) + paintRounding(b, fillOf(b, q.value))
  const stroke = paintRounding(a, p.value.paint?.stroke) + paintRounding(b, q.value.paint?.stroke)
  return Math.max(fill, stroke) * shows
}

/**
 * The mark whose fill or stroke changed furthest past what it is allowed between two scenes, in screen px: its move as
 * `tintMove` reads it, by as much of the mark as shows (a change of opacity is `mostChanged`'s, as `between` mixes it
 * apart from the colours, and so is a mark one scene lacks), a whole change counted as the scene's diagonal; against
 * `paced` px, and half a px or, where more, what both drawings' rounding as written may move it (`roundings`). Where
 * none passes, the one that came nearest to.
 */
export const repaintedPast = (
  { diag }: Scale,
  a: Scene.Scene,
  b: Scene.Scene,
  paced: number
): Changed & { readonly allowed: number } => {
  let worst = { id: "", change: 0, allowed: paced + 0.5 }
  for (const [id, p] of a === b ? [] : coloursOf(a)) {
    const q = coloursOf(b).get(id)
    if (q === undefined) continue
    const change = repaint(p, q) * diag
    const allowed = change <= paced + 0.5
      ? paced + 0.5
      : paced + Math.max(0.5, roundings(a, b, id, Math.max(p[2], q[2])) * diag)
    if (change - allowed > worst.change - worst.allowed) worst = { id, change, allowed }
  }
  return worst
}

/** The marks that draw a part (its own and those that show it), by id. */
export const partMarks = (scene: Scene.Scene, part: string): ReadonlySet<string> =>
  new Set(Array.flatMap(
    scene.marks,
    (mark) => mark.part === part || (mark.parts !== undefined && Array.contains(mark.parts, part)) ? [mark.id] : []
  ))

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
