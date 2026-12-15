/**
 * Whether a change is seen: a scene drawn after another looks the same where no mark's box, corner or path point moves
 * half a screen px, no text says other words, and no paint moves half a screen px as a fade counts it (a whole change,
 * black to white, the press's scene's diagonal), as spec 04's law 2 (`still`) counts each. A render landing that
 * changes nothing seen shows at once (`landsUnseen`), and a continuous drag drawn back where nothing seen differs from
 * its start lands nothing (`choiceOf`). Plain.
 */
import * as Color from "@effect-diagram/scene/Color"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Equal from "effect/Equal"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import { placedMark } from "./memory.ts"

type Mark = Scene.Mark

/** Half a screen px: a move under it is not seen. */
const UNSEEN_PX = 0.5

/**
 * OKLab's lightness as one sees it, okhsl's toe of it (Ottosson's `Lr`, black 0 and white 1 kept), as the feel laws
 * read it too (feel/space.ts): OKLab's L rises steeply out of black, where it reads #020101 against #000000, a step no
 * one sees, as 0.07 of black to white; the toe reads it as 0.02, and about 1.15 times L's steps in the middle.
 */
const lightness = (L: number): number => {
  const [k1, k2] = [0.206, 0.03]
  const k3 = (1 + k1) / (1 + k2)
  const x = k3 * L - k1
  return (x + Math.sqrt(x * x + 4 * k2 * k3 * L)) / 2
}

/** A colour as one sees it: OKLab, its lightness `lightness`'s, with its alpha. */
const seenAs = (c: Color.Oklab): Color.Oklab => [lightness(c[0]), c[1], c[2], c[3]]

/**
 * Two drawings compared: the zoom (screen px a scene px), and a whole fade's worth, the press's scene's diagonal in
 * screen px, as `still` counts one.
 */
interface Pair {
  readonly a: Scene.Scene
  readonly b: Scene.Scene
  readonly zoom: number
  readonly diag: number
}

/** A mark as one sees it: placed through every map on it, its box as drawn, and how much of it shows. */
interface Drawn {
  readonly placed: Mark
  readonly box: Scene.Box
  readonly opacity: number
}

const drawnAs = (scene: Scene.Scene, mark: Mark): Drawn => {
  const placed = placedMark(scene, mark)
  return { placed, box: Scene.bounds([placed]), opacity: Scene.effectiveOpacity(scene, mark) }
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
  const [p, q] = [a.outline, b.outline]
  if (p.fillRule !== q.fillRule || p.contours.length !== q.contours.length) return Infinity
  let most = 0
  for (let i = 0; i < p.contours.length; i++) {
    const [c, d] = [p.contours[i], q.contours[i]]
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
  const [p, q] = [cornersOf(a), cornersOf(b)]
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
  if (a._tag === "Path" && b._tag === "Path") return pointsMove(a, b)
  if (a._tag === "Path" || b._tag === "Path" || a._tag !== b._tag) return Infinity
  const same = a._tag === "Text" && b._tag === "Text"
    ? sameWords(a, b)
    : a._tag === "Icon" && b._tag === "Icon"
    ? a.name === b.name
    : a._tag !== "Image" || b._tag !== "Image" || samePicture(a, b)
  if (!same) return Infinity
  const corner = (a._tag === "Rect" && b._tag === "Rect") || (a._tag === "Image" && b._tag === "Image")
    ? cornerMove(a, b)
    : 0
  return Math.max(corner, cornersMove(a, b))
}

/** A paint value's colour in each palette, light then dark, as one sees it (`seenAs`); none where it names none. */
const swatchOf = (scene: Scene.Scene, v: string): readonly [Color.Oklab, Color.Oklab] | undefined => {
  if (scene.defs?.fills !== undefined && Record.has(scene.defs.fills, v)) return undefined
  const swatch = Option.getOrUndefined(Record.get(scene.palette, v))
  const [light, dark] = swatch === undefined ? [v, v] : [swatch.light, swatch.dark ?? swatch.light]
  return Option.getOrUndefined(
    Option.all([Option.map(Color.toOklab(light), seenAs), Option.map(Color.toOklab(dark), seenAs)])
  )
}

/** Whether a paint value draws the same in both scenes: a gradient's own, a token's swatch; a colour is itself. */
const sameMeaning = (pair: Pair, v: string): boolean => {
  const [fa, fb] = [pair.a.defs?.fills ?? {}, pair.b.defs?.fills ?? {}]
  if (Record.has(fa, v) || Record.has(fb, v)) return Equal.equals(Record.get(fa, v), Record.get(fb, v))
  return Equal.equals(Record.get(pair.a.palette, v), Record.get(pair.b.palette, v))
}

/** A paint's colour in each palette as one sees it (`seenAs`), premultiplied by its alpha as `between` mixes it. */
type Shown = ReadonlyArray<readonly [L: number, a: number, b: number, alpha: number]>

/** A paint value's colours as drawn (`Shown`); none where it names no colour. */
const shownOf = (scene: Scene.Scene, v: string): Shown | undefined => {
  const swatch = swatchOf(scene, v)
  return swatch === undefined
    ? undefined
    : Array.map(swatch, (c) => [c[0] * c[3], c[1] * c[3], c[2] * c[3], c[3]] as const)
}

/**
 * How far a fill or a stroke moved as one sees it, a whole change (black to white, opaque to clear) 1: the most either
 * palette's colour (premultiplied by its alpha, as `between` mixes colours) or that alpha moved, by as much of the mark
 * as shows (the more of its two opacities, whose own change is counted apart, as `between` mixes it apart); a paint
 * one drawing has and the other lacks, a whole change of what shows; none where either names no colour (a gradient),
 * which `colourSeen` reads by what it draws.
 */
const paintMove = (pair: Pair, v: string | undefined, w: string | undefined, shows: readonly [number, number]) => {
  const most = Math.max(shows[0], shows[1])
  if (v === undefined || w === undefined) return v === w ? 0 : most
  const [p, q] = [shownOf(pair.a, v), shownOf(pair.b, w)]
  if (p === undefined || q === undefined) return 0
  return most * Array.reduce(p, 0, (far, t, i) => {
    const u = q[i] ?? t
    return Math.max(far, Math.hypot(t[0] - u[0], t[1] - u[1], t[2] - u[2]), Math.abs(t[3] - u[3]))
  })
}

/**
 * Whether a fill or a stroke is seen to change: by half a screen px as `paintMove` counts it, a whole change the
 * press's scene's diagonal; one that names no colour (a gradient, a value no colour parses as) by any change of what
 * it draws.
 */
const colourSeen = (
  pair: Pair,
  v: string | undefined,
  w: string | undefined,
  shows: readonly [number, number]
): boolean => {
  if (v !== undefined && w !== undefined && (swatchOf(pair.a, v) === undefined || swatchOf(pair.b, w) === undefined)) {
    return v !== w || !sameMeaning(pair, v)
  }
  return paintMove(pair, v, w, shows) * pair.diag >= UNSEEN_PX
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
  const [was, now] = [drawnAs(pair.a, old), drawnAs(pair.b, mark)]
  if (Math.max(boxMove(was.box, now.box), shapeMove(was.placed, now.placed)) * pair.zoom >= UNSEEN_PX) return true
  if (Math.abs(was.opacity - now.opacity) * pair.diag >= UNSEEN_PX || old.class !== mark.class) return true
  const [p, q] = [old.paint ?? NO_PAINT, mark.paint ?? NO_PAINT]
  const shows = [was.opacity, now.opacity] as const
  return lineSeen(pair, p, q, stretchOf(now.placed.transform)) || colourSeen(pair, p.fill, q.fill, shows) ||
    colourSeen(pair, p.stroke, q.stroke, shows)
}

/**
 * How far one sees a mark move, in screen px: its box as drawn, its opacity, and where `paint` says so its fill's and
 * its stroke's colours.
 */
const markMove = (pair: Pair, old: Mark, mark: Mark, paint: boolean): number => {
  const [was, now] = [drawnAs(pair.a, old), drawnAs(pair.b, mark)]
  const [p, q] = [old.paint ?? NO_PAINT, mark.paint ?? NO_PAINT]
  const shows = [was.opacity, now.opacity] as const
  const tint = paint
    ? Math.max(paintMove(pair, p.fill, q.fill, shows), paintMove(pair, p.stroke, q.stroke, shows))
    : 0
  return Math.max(
    boxMove(was.box, now.box) * pair.zoom,
    Math.max(Math.abs(was.opacity - now.opacity), tint) * pair.diag
  )
}

/**
 * How far one sees `b` move from `a`, in screen px at `zoom`, as spec 04's law 2 counts a mark's move: the most any
 * mark's box (as drawn, through every map) moves, or its opacity changes, or where `paint` says so its fill's or its
 * stroke's colour (`paintMove`: OKLab with `lightness`, premultiplied by how much of it shows, either palette), a
 * whole fade or a whole change (black to white) counted as `diag` px; a mark one lacks as faded out. What a landing's
 * fade spreads.
 */
export const seenMove = (a: Scene.Scene, b: Scene.Scene, zoom: number, diag: number, paint: boolean): number => {
  const pair: Pair = { a, b, zoom, diag }
  const was = new Map(Array.map(a.marks, (mark) => [mark.id, mark] as const))
  let most = 0
  for (const mark of b.marks) {
    const old = was.get(mark.id)
    was.delete(mark.id)
    most = Math.max(most, old === undefined ? Scene.effectiveOpacity(b, mark) * diag : markMove(pair, old, mark, paint))
  }
  for (const old of was.values()) most = Math.max(most, Scene.effectiveOpacity(a, old) * diag)
  return most
}

/**
 * Whether nothing one sees changes from `a` to `b` at `zoom` (screen px a scene px): no mark's box (as drawn, through
 * every map, cut to its clip), corner or path point moves half a screen px; none says other words or draws another
 * icon or picture; none's paint moves half a screen px (`paintMove`), a token read through each palette; and none
 * fades by half a screen px, a whole change or fade counted as `diag` (the press's scene's diagonal, screen px), a mark
 * one lacks faded out. The effects the scenes define are the same.
 */
export const unseen = (a: Scene.Scene, b: Scene.Scene, zoom: number, diag: number): boolean => {
  if (!Equal.equals(a.defs?.effects, b.defs?.effects)) return false
  const pair: Pair = { a, b, zoom, diag }
  const was = new Map(Array.map(a.marks, (mark) => [mark.id, mark] as const))
  for (const mark of b.marks) {
    const old = was.get(mark.id)
    was.delete(mark.id)
    if (old === undefined ? fadesOut(pair, b, mark) : markSeen(pair, old, mark)) return false
  }
  return !Array.some(Array.fromIterable(was.values()), (old) => fadesOut(pair, a, old))
}
