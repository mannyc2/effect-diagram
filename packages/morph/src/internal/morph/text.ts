/**
 * Texts under one key whose words or face differ, cross-faded: each kind of text, blended on its own, is laid in the
 * box the key's texts mix to, so the box moves through the mix as any mark's does and the words cross-fade in it. A
 * blend draws a text so with copies, each under a name no mark has (`id~1`, …); a copy is a text of its own when the
 * blend is blended again, so it fades where it was drawn, as any mark one state lacks does. Plain.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import { isText, sameText, widest } from "./marks.ts"
import { meanAt, type Means, meansOf } from "./mean.ts"

type Mark = Scene.Mark

/** A mark one state holds under a key: the mark, the state's weight and the state's place among the states. */
export type Held = readonly [mark: Mark, weight: number, state: number]

/** Whether the held marks cross-fade: every one a text, and some two not one text (`sameText`). */
export const crossfades = (present: ReadonlyArray<Held>): boolean => {
  const texts = Array.filter(Array.map(present, ([m]) => m), isText)
  const [first] = texts
  return first !== undefined && texts.length === present.length && Array.some(texts, (t) => !sameText(first, t))
}

/** The held texts in kinds, each kind the texts that are one text, in the order each kind first appears. */
export const kindsOf = (present: ReadonlyArray<Held>): ReadonlyArray<ReadonlyArray<Held>> => {
  const kinds: Array<Array<Held>> = []
  for (const held of present) {
    const [m] = held
    const kind = Array.findFirst(kinds, (k) => {
      const t = k[0]?.[0]
      return t !== undefined && isText(t) && isText(m) && sameText(t, m)
    })
    if (Option.isSome(kind)) kind.value.push(held)
    else kinds.push([held])
  }
  return kinds
}

/** A text's box as Scene measures it (`Scene.bounds`), before its transform, pose and clip. */
const boxOf = (t: Scene.Text) => Scene.bounds([{ ...t, transform: undefined, pose: undefined, clip: undefined }])

/** Each held text's box, read once for `mixedBox`: left, top, width and height. */
export const boxesOf = (present: ReadonlyArray<Held>): Means =>
  meansOf(Array.map(present, ([m]) => {
    const b = isText(m) ? boxOf(m) : Scene.bounds([m])
    return [b.x, b.y, b.width, b.height]
  }))

/** The mean of boxes (`boxesOf`) by weight, never under 0 wide or tall (as a curve past an end shrinks a box). */
export const mixedBox = (boxes: Means, weights: ReadonlyArray<number>): Scene.Box => {
  const [x = 0, y = 0, width = 0, height = 0] = meanAt(boxes, weights)
  return Scene.box(x, y, Math.max(0, width), Math.max(0, height))
}

/**
 * `t` laid in `box`: its lines stretched across the box's width (each in proportion to its own), its size filling the
 * box's height (its line height kept as a share of its size), moved onto it, all as Scene measures a text's box. A
 * text of no lines is given an empty one, so it has a box to be laid in. Scene measures a text across by its widths
 * and anchor alone and down from its first baseline in proportion to its size, so its box at size 1 gives its box at
 * any: one measure lays it.
 */
export const laidIn = (t: Scene.Text, box: Scene.Box): Scene.Text => {
  const lines = t.lines.length === 0 ? [""] : t.lines
  const wide = widest(t)
  const widths = wide > 0 ? Array.map(t.widths, (w) => (w / wide) * box.width) : Array.map(lines, () => box.width)
  const unit = boxOf({ ...t, lines, widths, font: { ...t.font, size: 1 } })
  const font = closedUp(t, lines, box.height, unit.height) ??
    (unit.height > 0 ? { ...t.font, size: box.height / unit.height } : t.font)
  return { ...t, lines, widths, font, x: t.x + box.x - unit.x, y: box.y - (unit.y - t.y) * font.size }
}

/**
 * The font of a text of more than one line laid in a box shorter than it is at its size: its size kept and its lines
 * closed up to the box's height (its line height that share of its size), so a text mixed with one of fewer lines
 * never dips in size; none when the box is no shorter, or shorter than one line at that size (then it shrinks).
 * `tall` is the text's height at size 1, as Scene measures it, from one line's height and a line height a line.
 */
const closedUp = (
  t: Scene.Text,
  lines: ReadonlyArray<string>,
  height: number,
  tall: number
): Scene.Text["font"] | undefined => {
  const size = t.font.size
  const n = lines.length
  if (n < 2 || !(size > 0) || !(height < tall * size)) return undefined
  const one = boxOf({ ...t, lines: [""], widths: [0], font: { ...t.font, size: 1 } }).height
  const lineHeight = (height / size - one) / (n - 1)
  return lineHeight >= 0 ? { ...t.font, lineHeight } : undefined
}

/** A copy of a text drawn under another name: drawn, but not pressed, matched, read or followed as what it draws. */
export const asCopy = (t: Scene.Text, id: string): Scene.Text => {
  const { key: _y, label: _l, link: _k, part: _p, parts: _ps, row: _r, ...rest } = t
  return { ...rest, id }
}

/** `t` under `id` as the text its key draws: what `main` draws, matches by, reads as and opens, and no copy's. */
export const asMain = (t: Scene.Text, id: string, main: Mark): Scene.Text => ({
  ...asCopy(t, id),
  ...(main.part !== undefined && { part: main.part }),
  ...(main.parts !== undefined && { parts: main.parts }),
  ...(main.row !== undefined && { row: main.row }),
  ...(main.key !== undefined && { key: main.key }),
  ...(main.label !== undefined && { label: main.label }),
  ...(main.link !== undefined && { link: main.link })
})
