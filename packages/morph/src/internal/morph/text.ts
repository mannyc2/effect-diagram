/**
 * Texts under one key whose words or face differ, cross-faded: each kind of text, blended on its own, is laid in the
 * box the key's texts mix to, so the box moves through the mix as any mark's does and the words cross-fade in it. A
 * blend draws a text so with copies (`id~1`, …). A blend of a scene that draws them takes each copy in with the text
 * it copies, and the newest state's words, where no other state has them, go on in a copy already drawn rather than a
 * new one: a fade begun over a fade draws the texts the one before it drew, never one more each time. Plain.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import { avg, sameText, widest } from "./marks.ts"

type Mark = Scene.Mark

/** A mark one state holds under a key: the mark, the state's weight and the state's place among the states. */
export type Held = readonly [mark: Mark, weight: number, state: number]

/** Whether the held marks cross-fade: every one a text, and some two not one text (`sameText`). */
export const crossfades = (present: ReadonlyArray<Held>): boolean => {
  const first = present[0]?.[0]
  if (first?._tag !== "Text") return false
  let differ = false
  for (const [m] of present) {
    if (m._tag !== "Text") return false
    if (!sameText(first, m)) differ = true
  }
  return differ
}

/** The held texts in kinds, each kind the texts that are one text, in the order each kind first appears. */
const kindsOf = (present: ReadonlyArray<Held>): ReadonlyArray<ReadonlyArray<Held>> => {
  const kinds: Array<Array<Held>> = []
  for (const held of present) {
    const [m] = held
    const kind = Array.findFirst(kinds, (k) => {
      const t = k[0]?.[0]
      return t?._tag === "Text" && m._tag === "Text" && sameText(t, m)
    })
    if (Option.isSome(kind)) kind.value.push(held)
    else kinds.push([held])
  }
  return kinds
}

/** A text's box as Scene measures it (`Scene.bounds`), before its transform and clip. */
const boxOf = (t: Scene.Text) => Scene.bounds([{ ...t, transform: undefined, clip: undefined }])

/** The weighted mean of the held texts' boxes, never under 0 wide or tall (as a curve past an end shrinks a box). */
export const mixedBox = (present: ReadonlyArray<Held>) => {
  const boxes = Array.flatMap(present, ([m, w]) => (m._tag === "Text" ? [[boxOf(m), w] as const] : []))
  const mean = (get: (b: Scene.Box) => number) => avg(boxes, get, 0)
  return Scene.box(
    mean((b) => b.x),
    mean((b) => b.y),
    Math.max(0, mean((b) => b.width)),
    Math.max(0, mean((b) => b.height))
  )
}

/**
 * `t` laid in `box`: its lines stretched across the box's width (each in proportion to its own), its size filling the
 * box's height (its line height kept as a share of its size), moved onto it, all as Scene measures a text's box. A
 * text of no lines is given an empty one, so it has a box to be laid in.
 */
export const laidIn = (t: Scene.Text, box: Scene.Box): Scene.Text => {
  const lines = t.lines.length === 0 ? [""] : t.lines
  const wide = widest(t)
  const widths = wide > 0 ? Array.map(t.widths, (w) => (w / wide) * box.width) : Array.map(lines, () => box.width)
  const unit = boxOf({ ...t, lines, widths, font: { ...t.font, size: 1 } }).height
  const font = unit > 0 ? { ...t.font, size: box.height / unit } : t.font
  const at = boxOf({ ...t, lines, widths, font })
  return { ...t, lines, widths, font, x: t.x + box.x - at.x, y: t.y + box.y - at.y }
}

/** `t` drawing `words`' lines in their widths, face and anchor, in its own place, paint and presence. */
export const saying = (t: Scene.Text, words: Scene.Text): Scene.Text => ({
  ...t,
  lines: words.lines,
  widths: words.widths,
  font: words.font,
  anchor: words.anchor
})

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

/** The text a copy's id names (`title~2` copies `title`), as a cross-fade names its copies. */
const COPY = /^(.+)~[1-9][0-9]*$/

/** Whether a mark may be a cross-fade's copy of a text: a text that draws no part, its id the text's and `~n`. */
export const mayCopy = (m: Mark): boolean => m._tag === "Text" && m.part === undefined && COPY.test(m.id)

/** A scene's copies of its texts: the text each copies, by the copy's id; each text's copies; where each is drawn. */
export interface Copies {
  readonly base: ReadonlyMap<string, Scene.Text>
  readonly of: ReadonlyMap<string, ReadonlyArray<Scene.Text>>
  readonly at: ReadonlyMap<string, number>
}

/** No copies. */
export const NONE: Copies = { base: new Map(), of: new Map(), at: new Map() }

/** The copies `scene` draws of its texts: each that may be one (`mayCopy`) whose id names a text the scene draws. */
export const copiesIn = (scene: Scene.Scene): Copies => {
  const texts = new Map<string, readonly [Scene.Text, number]>()
  for (const [i, m] of scene.marks.entries()) if (m._tag === "Text") texts.set(m.id, [m, i])
  const base = new Map<string, Scene.Text>()
  const of = new Map<string, Array<Scene.Text>>()
  const at = new Map<string, number>()
  for (const [t, i] of texts.values()) {
    const named = mayCopy(t) ? texts.get(COPY.exec(t.id)?.[1] ?? "") : undefined
    if (named === undefined) continue
    const [b, j] = named
    base.set(t.id, b)
    of.set(b.id, [...(of.get(b.id) ?? []), t])
    at.set(t.id, i).set(b.id, j)
  }
  return base.size === 0 ? NONE : { base, of, at }
}

/** A key's texts that cross-fade, with the copies each state draws of its own, in the order the states draw them. */
export interface Family {
  readonly mains: ReadonlyArray<Held>
  readonly marks: ReadonlyArray<Held>
  readonly carried: ReadonlySet<Mark>
}

/**
 * The texts a key holds in two or more states, with each state's copies of its own, where they cross-fade: their
 * words or face differ, or a state draws copies of its. None where the key's marks are not all texts or one state
 * holds them: its mark is then blended as any is, and its copies drawn as they are.
 */
export const familyOf = (present: ReadonlyArray<Held>, copiesOf: (state: number) => Copies): Family | undefined => {
  if (present.length < 2 || !Array.every(present, ([m]) => m._tag === "Text")) return undefined
  const carried = Array.flatMap(
    present,
    ([m, w, i]) => Array.map(copiesOf(i).of.get(m.id) ?? [], (c): Held => [c, w, i])
  )
  if (carried.length === 0 && !crossfades(present)) return undefined
  const byPlace = Order.combine(
    Order.mapInput(Order.Number, ([, , i]: Held) => i),
    Order.mapInput(Order.Number, ([m, , i]: Held) => copiesOf(i).at.get(m.id) ?? 0)
  )
  return {
    mains: present,
    marks: Array.sort([...present, ...carried], byPlace),
    carried: new Set(Array.map(carried, ([c]) => c))
  }
}

/** A kind of text a cross-fade draws: the marks it blends, its first one's id, the words it says if not its own. */
export interface Kind {
  readonly held: ReadonlyArray<Held>
  readonly id: string
  readonly says: Scene.Text | undefined
}

/**
 * The kinds of text a family draws, in the order the states draw them. The newest state's text, where no other state
 * draws one text with it, is said by the first copy only other states draw instead of by a kind of its own: that
 * copy's words go over to the newest state's from where its presence was, so a fade begun over a fade takes up the
 * copy the fade before it drew instead of drawing one more. A text the newest state draws keeps its words, so near
 * that state each text is drawn as it draws it.
 */
export const planOf = (family: Family): ReadonlyArray<Kind> => {
  const kinds = kindsOf(family.marks)
  const last = Array.reduce(family.mains, 0, (n, [, , i]) => Math.max(n, i))
  const isNewest = ([m, , i]: Held) => i === last && !family.carried.has(m)
  const newest = Option.getOrUndefined(Array.findFirstIndex(kinds, (k) => Array.some(k, isNewest)))
  const own = newest === undefined ? [] : kinds[newest] ?? []
  const words = Array.findFirst(own, isNewest).pipe(Option.map(([m]) => m), Option.getOrUndefined)
  const alone = Array.every(own, ([, , i]) => i === last)
  const carrier = !alone || words?._tag !== "Text" ? undefined : Option.getOrUndefined(
    Array.findFirstIndex(
      kinds,
      (k, j) => j !== newest && Array.every(k, ([, , i]) => i !== last) && Array.some(k, ([m]) => family.carried.has(m))
    )
  )
  return Array.flatMap(kinds, (k, j): ReadonlyArray<Kind> =>
    carrier !== undefined && j === newest ? [] : [{
      held: j === carrier ? [...k, ...own] : k,
      id: k[0]?.[0].id ?? "",
      says: j === carrier && words?._tag === "Text" ? words : undefined
    }])
}

/**
 * The names a cross-fade's kinds take, given each one's own id and how much it is drawn: the one drawn most (the
 * earlier of two alike) takes `id`, the key's; each other keeps its own where that is free, else takes the one the
 * first gave up, else a new copy's (`next`). So a kind keeps its name from one blend to the next, and two trade names
 * only where they are drawn alike, in one box at one opacity.
 */
export const namesOf = (
  kinds: ReadonlyArray<readonly [id: string, drawn: number]>,
  id: string,
  next: (id: string) => string
): ReadonlyArray<string> => {
  const most = Order.combine(Order.flip(Order.mapInput(Order.Number, (j: number) => kinds[j]?.[1] ?? 0)), Order.Number)
  const rank = Array.sort(Array.makeBy(kinds.length, (j) => j), most)
  const spare = kinds[rank[0] ?? 0]?.[0]
  const taken = new Set([id])
  const names = new Map<number, string>()
  for (const [r, j] of rank.entries()) {
    const own = kinds[j]?.[0]
    const name = r === 0
      ? id
      : own !== undefined && !taken.has(own)
      ? own
      : spare !== undefined && !taken.has(spare)
      ? spare
      : next(id)
    taken.add(name)
    names.set(j, name)
  }
  return Array.makeBy(kinds.length, (j) => names.get(j) ?? id)
}
