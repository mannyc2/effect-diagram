/**
 * What each kind of mark is, said once for whatever reads marks: the numbers it is drawn by, and the same mark drawn by
 * others; the ink it takes where it names no fill; and whether two show the same thing. A kind added fails to compile
 * here first. No Schema and no Effect.
 */
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Record from "effect/Record"
import { isEllipse, isIcon, isImage, isPath, isRect, isText, matchMark } from "./guards.ts"
import type * as Scene from "./sceneTypes.ts"

type Mark = Scene.Mark

/** A font's line height where it gives none, as a share of its size. */
const LINE_HEIGHT = 1.25

/** How far each line of a text is below the last, in px. */
export const leading = (font: Text.Font): number => (font.lineHeight ?? LINE_HEIGHT) * font.size

const NONE: ReadonlyArray<number> = []

/** How far something reaches over a line's baseline, and under it. */
type Reach = readonly [over: number, under: number]
const LEVEL: Reach = [0, 0]

/** A line of a font about its baseline: the middle of its letters, 0.35 of their size up, is the middle of the line. */
const reachOf = (font: Text.Font): Reach => {
  const half = leading(font) / 2
  const middle = 0.35 * font.size
  return [half + middle, half - middle]
}

/**
 * How much farther each line of a text is below the last than its font has it (`leading`), in px, for what is set larger
 * in either; the first is room above the first line, and one more at the end is room under the last. None for a text all
 * set one way.
 */
export const overLeading = (m: Scene.Text): ReadonlyArray<number> => {
  const { font: own, pieces } = m
  if (pieces === undefined) return NONE
  const [above, below] = reachOf(own)
  const more = Array.map(pieces, (line) =>
    Array.reduce(line, LEVEL, ([over, under], { font }): Reach => {
      const [a, b] = reachOf({ ...own, ...font })
      return [Math.max(over, a - above), Math.max(under, b - below)]
    }))
  return Array.map([...more, LEVEL], ([over], i) => over + (more[i - 1]?.[1] ?? 0))
}

/**
 * A text's pieces where it is drawn at another size and its lines at other widths: each as large beside the text's own
 * words as it was, and as wide in its line.
 */
export const piecesAt = (m: Scene.Text, size: number, widths: ReadonlyArray<number>): Scene.Text["pieces"] => {
  const by = m.font.size > 0 ? size / m.font.size : 1
  return m.pieces && Array.map(m.pieces, (line, i) => {
    const was = m.widths[i] ?? 0
    const across = was > 0 ? (widths[i] ?? 0) / was : 1
    return Array.map(line, (piece): Text.Piece => ({
      ...piece,
      width: piece.width * across,
      ...(piece.pad && { pad: [piece.pad[0] * across, piece.pad[1] * across] as const }),
      ...(piece.font?.size !== undefined && { font: { ...piece.font, size: piece.font.size * by } })
    }))
  })
}

/** The numbers a mark is drawn by in its own coordinates, its transform and pose apart. */
export interface Numbers {
  /** Where it is, as flat points: a box's corner, an ellipse's centre, a text's anchor, or each contour of a path. */
  readonly places: ReadonlyArray<ReadonlyArray<number>>
  /**
   * How large it is, in px: a box's sides and corner radius, an ellipse's radii, an icon's side, or a text's size, the
   * step between its lines and each line's width; then, for a picture, its focus, in shares.
   */
  readonly sizes: ReadonlyArray<number>
}

/** A mark's numbers: as many, in the same order, for every mark it is `alike` to. */
export const numbersOf: (m: Mark) => Numbers = /*#__PURE__*/ matchMark({
  Rect: (m) => ({ places: [[m.x, m.y]], sizes: [m.width, m.height, m.radius ?? 0] }),
  Ellipse: (m) => ({ places: [[m.cx, m.cy]], sizes: [m.rx, m.ry] }),
  Path: (m) => ({ places: Array.map(m.outline.contours, (c) => c.points), sizes: [] }),
  Text: (m) => ({ places: [[m.x, m.y]], sizes: [m.font.size, leading(m.font), ...m.widths] }),
  Icon: (m) => ({ places: [[m.x, m.y]], sizes: [m.size] }),
  Image: (m) => ({ places: [[m.x, m.y]], sizes: [m.width, m.height, m.radius ?? 0, ...(m.focus ?? [0.5, 0.5])] })
})

/** A field a mark may leave out: left out still where it says no more than one without it does. */
const kept = <A>(own: unknown, plain: boolean, field: A): A | undefined =>
  own === undefined && plain ? undefined : field

/** Other numbers for a mark, as many as its own: its places, and its sizes where they change too. */
export interface Redrawn extends Pick<Numbers, "places"> {
  readonly sizes?: Numbers["sizes"] | undefined
}

/** A mark drawn by other numbers, a size under 0 as 0. */
export const drawnBy = (m: Mark, { places, sizes }: Redrawn): Mark => {
  if (isPath(m)) {
    const contours = Array.map(m.outline.contours, (c, k) => {
      const points = places[k] ?? c.points
      return points === c.points ? c : { ...c, points }
    })
    return { ...m, outline: { ...m.outline, contours } }
  }
  const [x = 0, y = 0] = places[0] ?? []
  if (sizes === undefined) return isEllipse(m) ? { ...m, cx: x, cy: y } : { ...m, x, y }
  const size = (i: number, plain = 0): number => Math.max(0, sizes[i] ?? plain)
  const a = size(0)
  const b = size(1)
  if (isEllipse(m)) return { ...m, cx: x, cy: y, rx: a, ry: b }
  if (isIcon(m)) return { ...m, x, y, size: a }
  if (isText(m)) {
    const lineHeight = a > 0 ? b / a : m.font.lineHeight ?? LINE_HEIGHT
    const plain = Math.abs(lineHeight - LINE_HEIGHT) < 1e-9
    const font = { ...m.font, size: a, ...kept(m.font.lineHeight, plain, { lineHeight }) }
    const widths = Array.map(sizes.slice(2), (w) => Math.max(0, w))
    return { ...m, x, y, widths, font, ...(m.pieces && { pieces: piecesAt(m, a, widths) }) }
  }
  const radius = size(2)
  const box = { ...m, x, y, width: a, height: b, ...kept(m.radius, radius === 0, { radius }) }
  if (!isImage(box)) return box
  const focus = [sizes[3] ?? 0.5, sizes[4] ?? 0.5] as const
  return { ...box, ...kept(box.focus, focus[0] === 0.5 && focus[1] === 0.5, { focus }) }
}

/** What fills a mark that names no fill: its palette's `text` for words, `text2` for an icon, nothing for any other. */
export const inkOf = (m: Mark): "text" | "text2" | undefined => isText(m) ? "text" : isIcon(m) ? "text2" : undefined

/** The fill a mark is drawn in: the one it names, else its ink, black (SVG's own fill) where the palette has none. */
export const fillOf = (m: Mark, palette: Scene.Scene["palette"]): string | undefined => {
  const ink = inkOf(m)
  return m.paint?.fill ?? (ink === undefined || Record.has(palette, ink) ? ink : "#000000")
}

/** A piece's size as a share of its text's, which a mix of two sizes leaves as it is. */
const shareOf = (t: Scene.Text, { font }: Text.Piece): number => (font?.size ?? t.font.size) / t.font.size

/** Two texts whose lines are cut into the same pieces, each in the same face, whatever its colour; or that have none. */
const samePieces = (a: Scene.Text, b: Scene.Text): boolean => {
  if (a.pieces === b.pieces) return true
  const own = Array.flatten(a.pieces ?? [])
  const other = Array.flatten(b.pieces ?? [])
  return own.length === other.length && Array.every(own, (p, i) => {
    const q = other[i]
    return q !== undefined && p.text === q.text && p.font?.family === q.font?.family &&
      p.font?.weight === q.font?.weight && p.font?.style === q.font?.style && p.font?.src === q.font?.src &&
      Math.abs(shareOf(a, p) - shareOf(b, q)) < 1e-9
  })
}

/** Two texts of the same lines in the same face and pieces; of more than one line, set from the same side. */
const sameWords = (a: Scene.Text, b: Scene.Text): boolean =>
  a.font.family === b.font.family && (a.font.weight ?? 400) === (b.font.weight ?? 400) &&
  (a.font.style ?? "normal") === (b.font.style ?? "normal") && a.font.src === b.font.src &&
  (a.anchor === b.anchor || a.lines.length <= 1) && a.lines.length === b.lines.length &&
  a.widths.length === b.widths.length && Array.every(a.lines, (line, i) => line === b.lines[i]) && samePieces(a, b)

const sameContours = (a: Scene.Outline, b: Scene.Outline): boolean =>
  a.fillRule === b.fillRule && a.contours.length === b.contours.length &&
  Array.every(
    a.contours,
    (c, k) => c.closed === b.contours[k]?.closed && c.points.length === b.contours[k].points.length
  )

/**
 * Whether two marks show the same thing, wherever and however large each is drawn: the same words in the same face, the
 * same icon, the same picture filling its box the same way, outlines of as many points, or two boxes or two ellipses.
 */
export const alike = (a: Mark, b: Mark): boolean => {
  if (a === b) return true
  if (isText(a)) return isText(b) && sameWords(a, b)
  if (isPath(a)) return isPath(b) && sameContours(a.outline, b.outline)
  if (isIcon(a)) return isIcon(b) && a.name === b.name
  if (isImage(a)) return isImage(b) && a.href === b.href && (a.fit ?? "cover") === (b.fit ?? "cover")
  return isEllipse(a) ? isEllipse(b) : isRect(b)
}
