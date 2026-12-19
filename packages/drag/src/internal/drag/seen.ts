/**
 * Whether a change is seen: a scene drawn after another looks the same where no mark's box, corner or path point moves
 * half a screen px, no text says other words, and no paint moves half a screen px as a fade counts it (a whole change,
 * black to white, the press's scene's diagonal), as spec 04's law 2 (`still`) counts each. A render landing that
 * changes nothing seen shows at once (`landsUnseen`), and a continuous drag drawn back where nothing seen differs from
 * its start lands nothing (`choiceOf`). How far one sees a step from one drawing to another move each mark
 * (`seenMoves`; the most, `seenMove`), and how fast a fade from one to the other moves one at its fastest (`fadePace`),
 * pace a landing's fade; how far one render moves a mark from another, read off its outline's points too as the feel
 * laws read two listed renders (`rendersMove`), what a blend's members explain. Plain.
 */
import * as Color from "@effect-diagram/scene/Color"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Equal from "effect/Equal"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import { placedMark } from "./memory.ts"
import { isEllipseMark, isIconMark, isImageMark, isPathMark, isRectMark, isTextMark } from "./tags.ts"

type Mark = Scene.Mark

/** Half a screen px: a move under it is not seen. */
const UNSEEN_PX = 0.5

/** okhsl's toe (Ottosson's `k1`, `k2` and `k3`). */
const K1 = 0.206
const K2 = 0.03
const K3 = (1 + K1) / (1 + K2)

/**
 * OKLab's lightness as one sees it, okhsl's toe of it (Ottosson's `Lr`, black 0 and white 1 kept), as the feel laws
 * read it too (feel/space.ts): OKLab's L rises steeply out of black, where it reads #020101 against #000000, a step no
 * one sees, as 0.07 of black to white; the toe reads it as 0.02, and about 1.15 times L's steps in the middle.
 */
const lightness = (L: number): number => {
  const x = K3 * L - K1
  return (x + Math.sqrt(x * x + 4 * K2 * K3 * L)) / 2
}

/** How fast `lightness` moves as OKLab's L does: the toe's slope, rising from 0.17 at black to 1.165 at white. */
const toeSlope = (L: number): number => {
  const x = K3 * L - K1
  return (K3 + (x * K3 + 2 * K2 * K3) / Math.sqrt(x * x + 4 * K2 * K3 * L)) / 2
}

/**
 * Two drawings compared: the zoom (screen px a scene px), a whole fade's worth, the press's scene's diagonal in screen
 * px, as `still` counts one, and whether a mark's move is read off its outline's points too (`outlineMove`).
 */
interface Pair {
  readonly a: Scene.Scene
  readonly b: Scene.Scene
  readonly zoom: number
  readonly diag: number
  readonly outline: boolean
}

/** A mark as one sees it: placed through every map on it, its box as drawn, and how much of it shows. */
interface Drawn {
  readonly placed: Mark
  readonly box: Scene.Box
  readonly opacity: number
}

const drawnCache = /*#__PURE__*/ new WeakMap<Scene.Scene, Map<Mark, Drawn>>()

const drawnAs = (scene: Scene.Scene, mark: Mark): Drawn => {
  let byMark = drawnCache.get(scene)
  if (byMark === undefined) {
    byMark = new Map()
    drawnCache.set(scene, byMark)
  }
  const cached = byMark.get(mark)
  if (cached !== undefined) return cached
  const placed = placedMark(scene, mark)
  const out: Drawn = { placed, box: Scene.bounds([placed]), opacity: Scene.effectiveOpacity(scene, mark) }
  byMark.set(mark, out)
  return out
}

/** How far a box moved: the most any of its edges did. */
const boxMove = (a: Scene.Box, b: Scene.Box): number =>
  Math.max(
    Math.abs(a.x - b.x),
    Math.abs(a.y - b.y),
    Math.abs(a.x + a.width - b.x - b.width),
    Math.abs(a.y + a.height - b.y - b.height)
  )

/** How much a map stretches a length: the root of its determinant. */
const stretchOf = (
  t: Scene.Matrix | undefined
): number => (t === undefined ? 1 : Math.sqrt(Math.abs(t[0] * t[3] - t[1] * t[2])))

/** A point through a map. */
const through = (t: Scene.Matrix | undefined, x: number, y: number): readonly [number, number] =>
  t === undefined ? [x, y] : [t[0] * x + t[2] * y + t[4], t[1] * x + t[3] * y + t[5]]

/** How far a path's points moved, each through its map: the most any did; endless where its contours differ in kind. */
const pointsMove = (a: Scene.Path, b: Scene.Path): number => {
  const p = a.outline
  const q = b.outline
  if (p.fillRule !== q.fillRule || p.contours.length !== q.contours.length) return Infinity
  let most = 0
  for (let i = 0; i < p.contours.length; i++) {
    const c = p.contours[i]
    const d = q.contours[i]
    if (c === undefined || d === undefined || c.closed !== d.closed || c.points.length !== d.points.length) {
      return Infinity
    }
    for (let k = 0; k + 1 < c.points.length; k += 2) {
      const [x0, y0] = through(a.transform, c.points[k] ?? 0, c.points[k + 1] ?? 0)
      const [x1, y1] = through(b.transform, d.points[k] ?? 0, d.points[k + 1] ?? 0)
      most = Math.max(most, Math.hypot(x1 - x0, y1 - y0))
    }
  }
  return most
}

/** Whether two texts say the same words in the same face: their lines, the font's family, style, weight and file. */
const sameWords = (a: Scene.Text, b: Scene.Text): boolean =>
  a.lines.length === b.lines.length && Array.every(a.lines, (line, i) => line === b.lines[i]) &&
  a.font.family === b.font.family && a.font.style === b.font.style && a.font.src === b.font.src &&
  Math.abs((a.font.weight ?? 400) - (b.font.weight ?? 400)) < 1

/** Whether two pictures show the same: their source, and how it fills and sits in its box. */
const samePicture = (a: Scene.Image, b: Scene.Image): boolean =>
  a.href === b.href && a.fit === b.fit && Equal.equals(a.focus, b.focus) && Equal.equals(a.natural, b.natural)

/** How far a round corner moved: its radius, each through its own map. */
const cornerMove = (a: Scene.Rect | Scene.Image, b: Scene.Rect | Scene.Image): number =>
  Math.abs((a.radius ?? 0) * stretchOf(a.transform) - (b.radius ?? 0) * stretchOf(b.transform))

/** The four corners of a mark's own box, its map not applied: top left, top right, bottom left, bottom right. */
const cornersOf = (mark: Mark): ReadonlyArray<readonly [number, number]> => {
  const b = Scene.bounds([{ ...mark, transform: undefined }])
  return [[b.x, b.y], [b.x + b.width, b.y], [b.x, b.y + b.height], [b.x + b.width, b.y + b.height]]
}

/**
 * How far a mark's own box moved, each corner through its map, by the axis it moved most along: what its box as drawn
 * misses, a turn or a flip about its middle (a label upside down keeps its box).
 */
const cornersMove = (a: Mark, b: Mark): number => {
  const p = cornersOf(a)
  const q = cornersOf(b)
  return Array.reduce(p, 0, (most, c, i) => {
    const d = q[i] ?? c
    const [x0, y0] = through(a.transform, c[0], c[1])
    const [x1, y1] = through(b.transform, d[0], d[1])
    return Math.max(most, Math.abs(x1 - x0), Math.abs(y1 - y0))
  })
}

/**
 * How far a mark's shape moved past what its box shows, in the scene's px: a path's points; a box's corners through
 * its map, a round corner; endless where it draws something else (another kind of mark, other words, another icon or
 * picture).
 */
const shapeMove = (a: Mark, b: Mark): number => {
  if (isPathMark(a)) return isPathMark(b) ? pointsMove(a, b) : Infinity
  if (isRectMark(a)) return isRectMark(b) ? Math.max(cornerMove(a, b), cornersMove(a, b)) : Infinity
  if (isTextMark(a)) return isTextMark(b) && sameWords(a, b) ? cornersMove(a, b) : Infinity
  if (isIconMark(a)) return isIconMark(b) && a.name === b.name ? cornersMove(a, b) : Infinity
  if (isImageMark(a)) {
    return isImageMark(b) && samePicture(a, b) ? Math.max(cornerMove(a, b), cornersMove(a, b)) : Infinity
  }
  return isEllipseMark(b) ? cornersMove(a, b) : Infinity
}

/** A paint value's colour in each palette, light then dark, in OKLab; none where it names none. */
const swatchOf = (scene: Scene.Scene, v: string): readonly [Color.Oklab, Color.Oklab] | undefined => {
  if (scene.defs?.fills !== undefined && Record.has(scene.defs.fills, v)) return undefined
  const swatch = Option.getOrUndefined(Record.get(scene.palette, v))
  const [light, dark] = swatch === undefined ? [v, v] : [swatch.light, swatch.dark ?? swatch.light]
  return Option.getOrUndefined(Option.all([Color.toOklab(light), Color.toOklab(dark)]))
}

/** Whether a paint value draws the same in both scenes: a gradient's own, a token's swatch; a colour is itself. */
const sameMeaning = (pair: Pair, v: string): boolean => {
  const fa = pair.a.defs?.fills ?? {}
  const fb = pair.b.defs?.fills ?? {}
  if (Record.has(fa, v) || Record.has(fb, v)) return Equal.equals(Record.get(fa, v), Record.get(fb, v))
  return Equal.equals(Record.get(pair.a.palette, v), Record.get(pair.b.palette, v))
}

/** How far one sees a colour move to another (each OKLab, its alpha last), a whole change (black to white) 1. */
type Apart = (t: Color.Oklab, u: Color.Oklab) => number

/**
 * A step from one colour to the other as one sees it: OKLab with `lightness`, premultiplied by its alpha as `between`
 * mixes colours, or that alpha, whichever moved more.
 */
const stepped: Apart = (t, u) =>
  Math.max(
    Math.hypot(lightness(t[0]) * t[3] - lightness(u[0]) * u[3], t[1] * t[3] - u[1] * u[3], t[2] * t[3] - u[2] * u[3]),
    Math.abs(t[3] - u[3])
  )

/**
 * A fade from one colour to the other at its fastest as one sees it (each as `stepped` reads it), a whole fade 1: the
 * fade mixes them evenly, premultiplied by their alphas (`between`), so their chroma and alpha move evenly and their
 * lightness as the toe gives (`toeSlope`), with what the alpha's change adds. L goes one way, from one end's to the
 * other's (an end with no alpha at the other's), and the rate one sees only grows as the fade goes on (by the toe's
 * bend, the alpha and the square of how fast L moves), so it is at its most at an end. Black to white, 1.165: the
 * toe's slope at white, where a step reads 1.
 */
const paced: Apart = (t, u) => {
  const dL = u[0] * u[3] - t[0] * t[3]
  const dAlpha = u[3] - t[3]
  const rate = (L: number) => Math.abs(toeSlope(L) * dL + (lightness(L) - L * toeSlope(L)) * dAlpha)
  const from = t[3] > 0 ? t[0] : u[0]
  const to = u[3] > 0 ? u[0] : t[0]
  return Math.max(
    Math.hypot(Math.max(rate(from), rate(to)), u[1] * u[3] - t[1] * t[3], u[2] * u[3] - t[2] * t[3]),
    Math.abs(dAlpha)
  )
}

/** No paint, as `between` mixes a paint that draws nothing: clear, in each palette. */
const CLEAR: readonly [Color.Oklab, Color.Oklab] = [[0, 0, 0, 0], [0, 0, 0, 0]]

/** Whether a paint draws nothing: none named, or `none`. */
const drawsNone = (v: string | undefined): v is undefined | "none" => v === undefined || v === "none"

/**
 * The fill a mark is drawn in, as the writers draw it (`describeMark`) and `between` mixes it: the one it names; a text
 * naming none, its palette's `text`, an icon its `text2`, either black where the palette lacks the token (SVG's own
 * fill); none for any other mark.
 */
const fillOf = (scene: Scene.Scene, mark: Mark): string | undefined => {
  const ink = isTextMark(mark) ? "text" : isIconMark(mark) ? "text2" : undefined
  return mark.paint?.fill ?? (ink === undefined ? undefined : Record.has(scene.palette, ink) ? ink : "#000000")
}

/**
 * How far a fill or a stroke moved as one sees it (`apart`), a whole change (black to white, opaque to clear) 1: the
 * most either palette's colour moved, by as much of the mark as shows (the more of its two opacities, whose own change
 * is counted apart, as `between` mixes it apart); a paint that draws nothing (none named, or `none`) read as clear, as
 * `between` mixes it, and a whole change against one that names no colour; none where both draw and either names no
 * colour (a gradient), which `colourSeen` reads by what it draws.
 */
const paintMove = (
  pair: Pair,
  apart: Apart,
  v: string | undefined,
  w: string | undefined,
  shows: readonly [number, number]
): number => {
  if (drawsNone(v) && drawsNone(w)) return 0
  const most = Math.max(shows[0], shows[1])
  const p = drawsNone(v) ? CLEAR : swatchOf(pair.a, v)
  const q = drawsNone(w) ? CLEAR : swatchOf(pair.b, w)
  if (p === undefined || q === undefined) return drawsNone(v) || drawsNone(w) ? most : 0
  return most * Math.max(apart(p[0], q[0]), apart(p[1], q[1]))
}

/**
 * Whether a fill or a stroke is seen to change: by half a screen px as `paintMove` counts a step (`stepped`), a whole
 * change the press's scene's diagonal; two that draw, one naming no colour (a gradient, a value no colour parses as),
 * by any change of what they draw.
 */
const colourSeen = (
  pair: Pair,
  v: string | undefined,
  w: string | undefined,
  shows: readonly [number, number]
): boolean => {
  if (!drawsNone(v) && !drawsNone(w) && (swatchOf(pair.a, v) === undefined || swatchOf(pair.b, w) === undefined)) {
    return v !== w || !sameMeaning(pair, v)
  }
  return paintMove(pair, stepped, v, w, shows) * pair.diag >= UNSEEN_PX
}

const NO_PAINT: Scene.Paint = {}

/**
 * Whether a mark's line is seen to change: its ends, markers, effects, blend or dashes by any change; its width (half
 * of it each side) or where its dashes start by half a screen px.
 */
const lineSeen = (pair: Pair, p: Scene.Paint, q: Scene.Paint, stretch: number): boolean => {
  if (p.cap !== q.cap || p.head !== q.head || p.tail !== q.tail || p.blend !== q.blend) return true
  if (p.strokeScaling !== q.strokeScaling || !Equal.equals(p.effect, q.effect) || !Equal.equals(p.dash, q.dash)) {
    return true
  }
  const scale = stretch * pair.zoom
  const width = (Math.abs((p.strokeWidth ?? 1) - (q.strokeWidth ?? 1)) / 2) * (q.strokeScaling === "fixed" ? 1 : scale)
  return Math.max(width, Math.abs((p.dashOffset ?? 0) - (q.dashOffset ?? 0)) * scale) >= UNSEEN_PX
}

/** Whether a mark one drawing has and the other lacks shows: its opacity a fade from nothing. */
const fadesOut = (pair: Pair, scene: Scene.Scene, mark: Mark): boolean =>
  Scene.effectiveOpacity(scene, mark) * pair.diag >= UNSEEN_PX

/** Whether one sees a mark change: its box, its shape, its opacity, its class or its paint. */
const markSeen = (pair: Pair, old: Mark, mark: Mark): boolean => {
  const was = drawnAs(pair.a, old)
  const now = drawnAs(pair.b, mark)
  if (Math.max(boxMove(was.box, now.box), shapeMove(was.placed, now.placed)) * pair.zoom >= UNSEEN_PX) return true
  if (Math.abs(was.opacity - now.opacity) * pair.diag >= UNSEEN_PX || old.class !== mark.class) return true
  const p = old.paint ?? NO_PAINT
  const q = mark.paint ?? NO_PAINT
  const shows = [was.opacity, now.opacity] as const
  return lineSeen(pair, p, q, stretchOf(now.placed.transform)) ||
    colourSeen(pair, fillOf(pair.a, old), fillOf(pair.b, mark), shows) || colourSeen(pair, p.stroke, q.stroke, shows)
}

const outlineCache = /*#__PURE__*/ new WeakMap<Mark, ReadonlyArray<ReadonlyArray<number>>>()

const contoursOf = (mark: Mark): ReadonlyArray<ReadonlyArray<number>> => {
  const cached = outlineCache.get(mark)
  if (cached !== undefined) return cached
  const out = Array.map(Scene.outline(mark).contours, (c) => c.points)
  outlineCache.set(mark, out)
  return out
}

/**
 * How far any point of a mark's outline moved, each through its whole map, along the axis it moved most (as a box's
 * edges move), where both draw it alike, of the same contours and as many points in each, as the feel laws read two
 * listed renders move it (feel/rate.ts): a box's edge is its outermost point, but a mark's inner points may move
 * faster, and two renders may keep a box that a mark changes between them. 0 where they are not drawn alike.
 */
const outlineMove = (a: Mark, b: Mark): number => {
  if (a === b) return 0
  const p = contoursOf(a)
  const q = contoursOf(b)
  if (p.length !== q.length) return 0
  const ta = a.transform
  const tb = b.transform
  let most = 0
  for (let i = 0; i < p.length; i++) {
    const c = p[i] ?? []
    const d = q[i] ?? []
    if (c.length !== d.length) return 0
    for (let k = 0; k + 1 < c.length; k += 2) {
      const ax = c[k] ?? 0
      const ay = c[k + 1] ?? 0
      const bx = d[k] ?? 0
      const by = d[k + 1] ?? 0
      const x0 = ta === undefined ? ax : ta[0] * ax + ta[2] * ay + ta[4]
      const y0 = ta === undefined ? ay : ta[1] * ax + ta[3] * ay + ta[5]
      const x1 = tb === undefined ? bx : tb[0] * bx + tb[2] * by + tb[4]
      const y1 = tb === undefined ? by : tb[1] * bx + tb[3] * by + tb[5]
      const dx = Math.abs(x1 - x0)
      const dy = Math.abs(y1 - y0)
      if (dx > most) most = dx
      if (dy > most) most = dy
    }
  }
  return most
}

/**
 * How far one sees a mark move, in screen px: its box as drawn, where the pair reads it any point of its outline
 * (`outlineMove`), its opacity, and where it reads them (`apart`) its fill's and its stroke's colours.
 */
const markMove = (pair: Pair, old: Mark, mark: Mark, apart: Apart | undefined): number => {
  const was = drawnAs(pair.a, old)
  const now = drawnAs(pair.b, mark)
  const p = old.paint ?? NO_PAINT
  const q = mark.paint ?? NO_PAINT
  const shows = [was.opacity, now.opacity] as const
  const tint = apart === undefined ? 0 : Math.max(
    paintMove(pair, apart, fillOf(pair.a, old), fillOf(pair.b, mark), shows),
    paintMove(pair, apart, p.stroke, q.stroke, shows)
  )
  const points = pair.outline ? outlineMove(was.placed, now.placed) : 0
  return Math.max(
    Math.max(boxMove(was.box, now.box), points) * pair.zoom,
    Math.max(Math.abs(was.opacity - now.opacity), tint) * pair.diag
  )
}

/** How far one sees each mark move from `a` to `b` (`markMove`), by id, a mark one lacks as faded out. */
const movesOf = (pair: Pair, apart: Apart | undefined): ReadonlyMap<string, number> => {
  if (pair.a === pair.b) return new Map()
  const was = new Map(Array.map(pair.a.marks, (mark) => [mark.id, mark] as const))
  const moves = new Map<string, number>()
  const moved = (id: string, move: number) => moves.set(id, Math.max(moves.get(id) ?? 0, move))
  for (const mark of pair.b.marks) {
    const old = was.get(mark.id)
    was.delete(mark.id)
    moved(
      mark.id,
      old === undefined ? Scene.effectiveOpacity(pair.b, mark) * pair.diag : markMove(pair, old, mark, apart)
    )
  }
  for (const old of was.values()) moved(old.id, Scene.effectiveOpacity(pair.a, old) * pair.diag)
  return moves
}

/** The most one sees any mark move from `a` to `b` (`movesOf`). */
const mostMoved = (pair: Pair, apart: Apart | undefined): number =>
  Array.reduce(movesOf(pair, apart).values(), 0, (most, move) => Math.max(most, move))

/**
 * How far one sees `b` move from `a`, in screen px at `zoom`, as spec 04's law 2 counts a mark's move: the most any
 * mark's box (as drawn, through every map) moves, or its opacity changes, or where `paint` says so its fill's or its
 * stroke's colour (`paintMove` of a step, `stepped`: OKLab with `lightness`, premultiplied by how much of it shows,
 * either palette), a whole fade or a whole change (black to white) counted as `diag` px; a mark one lacks as faded out.
 */
export const seenMove = (a: Scene.Scene, b: Scene.Scene, zoom: number, diag: number, paint: boolean): number =>
  mostMoved({ a, b, zoom, diag, outline: false }, paint ? stepped : undefined)

/** How far one sees each mark move from `a` to `b`, by id (`seenMove`, the most): one a scene lacks faded out. */
export const seenMoves = (
  a: Scene.Scene,
  b: Scene.Scene,
  zoom: number,
  diag: number,
  paint: boolean
): ReadonlyMap<string, number> => movesOf({ a, b, zoom, diag, outline: false }, paint ? stepped : undefined)

/**
 * How fast a fade from `a` to `b` moves what one sees at its fastest, in screen px a whole fade at `zoom`: `seenMove`
 * with paint, each colour as the fade moves it at its fastest (`paced`), so a lightness near white, where the toe is
 * steepest, moves up to 1.165 times what a step from one to the other counts. What a landing's fade spreads.
 */
export const fadePace = (a: Scene.Scene, b: Scene.Scene, zoom: number, diag: number): number =>
  mostMoved({ a, b, zoom, diag, outline: false }, paced)

/**
 * How far one sees a mark move from one render to another, in screen px at `zoom`, as the feel laws read two listed
 * renders (feel/rate.ts): its box as drawn, or any point of its outline where both draw it alike (`outlineMove`), or
 * its opacity, a whole fade counted as `diag` px; a mark one lacks as faded out. Its paint is not read. What a blend's
 * members move a mark by, read for how far the pointer explains a landing (view.ts `leverageOf`).
 */
export const rendersMove = (a: Scene.Scene, b: Scene.Scene, zoom: number, diag: number): number =>
  mostMoved({ a, b, zoom, diag, outline: true }, undefined)

/**
 * Whether nothing one sees changes from `a` to `b` at `zoom` (screen px a scene px): no mark's box (as drawn, through
 * every map, cut to its clip), corner or path point moves half a screen px; none says other words or draws another
 * icon or picture; none's paint moves half a screen px (`paintMove`), a token read through each palette; and none
 * fades by half a screen px, a whole change or fade counted as `diag` (the press's scene's diagonal, screen px), a mark
 * one lacks faded out. The effects the scenes define are the same.
 */
export const unseen = (a: Scene.Scene, b: Scene.Scene, zoom: number, diag: number): boolean => {
  if (a === b) return true
  if (!Equal.equals(a.defs?.effects, b.defs?.effects)) return false
  const pair: Pair = { a, b, zoom, diag, outline: false }
  const was = new Map(Array.map(a.marks, (mark) => [mark.id, mark] as const))
  for (const mark of b.marks) {
    const old = was.get(mark.id)
    was.delete(mark.id)
    if (old === undefined ? fadesOut(pair, b, mark) : markSeen(pair, old, mark)) return false
  }
  return !Array.some(Array.fromIterable(was.values()), (old) => fadesOut(pair, a, old))
}
