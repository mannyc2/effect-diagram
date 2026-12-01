/**
 * A graph type's form for a room too narrow for its drawing, as a board stacks a flow on a phone: its cards in
 * one column as wide as the room, in reading order, and each group a frame around its cards with its name at
 * the top. A line to what comes right under it, a card or a frame, is an arrow down between the two with its
 * words beside it; any other line is said in words under the card it leaves, "→ Bank account, Pakistan, holds".
 * A frame whose cards all say the same lines says them once, under the frame, and a line to each card of a
 * frame is one line to the frame, so five sources joined into one system read as one arrow, as the wide drawing
 * joins them. The type draws each card's own marks in the box the stack gives it, so a card looks as it does in
 * the type's wide drawing, its words at their own size.
 */
import * as Label from "../../../text/Label.ts"
import * as Geometry from "../../model/Geometry.ts"
import * as Mark from "../../../model/Mark.ts"
import type { Box, Mark as MarkType, Of, Point } from "../../../model/Mark.ts"
import type * as Measure from "../../text/Measure.ts"
import * as Text from "../../kit/Text.ts"
import { edgeIds } from "../../scene/GraphMarks.ts"

export type Card = Readonly<{
  /** The id of the card's own mark, such as node:paid. */
  id: string
  /** The id of the group it's in. */
  group?: string | undefined
  /** The card's marks in a box `width` wide with its top left at (x, y), and the height it takes. */
  draw: (box: Readonly<{ x: number; y: number; width: number }>) => Readonly<{ height: number; marks: ReadonlyArray<MarkType> }>
}>

/** Which way a line reads: to the card it names, from it, both ways, or neither. */
export type Way = "to" | "from" | "both" | "none"

export type Line = Readonly<{
  /** The id of the line's mark, as the type's wide drawing names it (`lineIds`): no two lines share one. */
  id: string
  /** The id of the card it's said under. */
  from: string
  /** The id of the card it goes to, the key of the group whose frame it goes to (`keyOf`), or the id of a part that's no card, such as a state machine's end. */
  to: string
  /** The words for where it goes, such as the name of the card it reaches. */
  end: string
  label?: string | undefined
  of: Of
  way?: Way | undefined
  dashed?: boolean | undefined
  /** What a screen reader calls the line, where its words don't say it. */
  name?: string | undefined
}>

export type Group = Readonly<{
  id: string
  label: string
  of: Of
  /** The part of the model the frame's name draws, as the type's wide drawing names it: the field its words are, as `["boundaries", 0, "label"]`. */
  labelOf: Of
  /** The id of the frame's name's mark, where the wide drawing draws that name under an id of its own, such as a lane's header. */
  labelId?: string | undefined
  /** The id of the group it's in. */
  group?: string | undefined
  dashed?: boolean | undefined
}>

export type Stack = Readonly<{ cards: ReadonlyArray<Card>; lines: ReadonlyArray<Line>; groups?: ReadonlyArray<Group> | undefined }>

/** The room, and the page's icons and formulas, which the stack draws in its frames' names and its lines' words as the type's wide drawing draws them. */
export type Options = Readonly<{
  room: number
  measure?: Measure.Measure | undefined
  /** Room kept at the left of the column, such as for a rail of steps beside the cards. */
  inset?: number | undefined
} & Label.Resolve>

export type Stacked = Readonly<{ width: number; height: number; marks: ReadonlyArray<MarkType>; boxes: ReadonlyMap<string, Box> }>

/** The size of a line's words said under its card, and of a frame's name. */
export const SAID = 13
/** The space between one card's block and the next. */
const GAP = 12
/** A frame's padding, and how far in each frame sets what it holds. */
const PAD = 10
/** The least length of an arrow down between two cards. */
const DOWN = 28
/** The room an arrow said before a line's words takes. */
const GLYPH = 22
/** The least height of a said line, so a finger can press it. */
const TARGET = 24

type Tree = Readonly<{ group: Group; key: string; items: Array<Item> }>
type Item = Card | Tree

const isTree = (item: Item): item is Tree => "items" in item

/** A group's key among the cards' ids and the lines' ends: a line to a group's frame goes to it. */
export const keyOf = (id: string): string => `group:${id}`

const itemKey = (item: Item): string => (isTree(item) ? item.key : item.id)

/** The parts a line is between, as the wide drawing's edge has them, and its own id where it has one. */
export type Ends = Readonly<{ from: string; to: string; id?: string | undefined }>

/**
 * The ids of the lines a type stacks, as its wide drawing names its lines (`GraphMarks.edgeIds`), so the second line
 * between two parts is `:1` in both: `edges` are the wide drawing's, and each line is the index of the edge it is, or
 * the parts it is said between where the stack passes it through a part it draws no card for, such as a junction.
 * That one is named by those parts, counted after the wide drawing's lines between them, so it takes none of theirs.
 */
export const lineIds = (edges: ReadonlyArray<Ends>, lines: ReadonlyArray<number | Ends>): ReadonlyArray<string> => {
  const ids = edgeIds([...edges, ...lines.filter((line): line is Ends => typeof line !== "number")])
  let passed = edges.length
  return lines.map((line) => ids[typeof line === "number" ? line : passed++] ?? "")
}

/**
 * The groups as frames, each holding its cards and its groups where the first of them comes, so each is drawn once.
 * A group that holds no card is a frame with nothing in it, as a wide drawing frames it, at the end of the frame
 * it's in, or of the column, since no card of it stands in the column's order.
 */
const treeOf = (stack: Stack): ReadonlyArray<Item> => {
  const groups = new Map((stack.groups ?? []).map((group) => [group.id, group]))
  const chainOf = (id: string | undefined): ReadonlyArray<Group> => {
    const chain: Array<Group> = []
    for (let at = groups.get(id ?? ""); at !== undefined && !chain.includes(at); at = groups.get(at.group ?? "")) chain.unshift(at)
    return chain
  }
  const root: Array<Item> = []
  // What the frame of a chain's last group holds, each frame of the chain opened where it's first named.
  const itemsOf = (chain: ReadonlyArray<Group>): Array<Item> => {
    let items = root
    for (const group of chain) {
      let next = items.find((item): item is Tree => isTree(item) && item.group === group)
      if (next === undefined) {
        next = { group, key: keyOf(group.id), items: [] }
        items.push(next)
      }
      items = next.items
    }
    return items
  }
  for (const card of stack.cards) itemsOf(chainOf(card.group)).push(card)
  for (const group of stack.groups ?? []) itemsOf(chainOf(group.id))
  return root
}

/** The keys a line goes into an item by, from the top: its own, each frame opened at its top, and its first card. */
const firstKeys = (item: Item | undefined): ReadonlyArray<string> => (item === undefined ? [] : isTree(item) ? [item.key, ...firstKeys(item.items[0])] : [item.id])
/** The keys a line leaves an item by, from the bottom: its own, each frame closed at its end, and its last card. */
const lastKeys = (item: Item | undefined): ReadonlyArray<string> => (item === undefined ? [] : isTree(item) ? [item.key, ...lastKeys(item.items[item.items.length - 1])] : [item.id])
const keysIn = (tree: Tree): ReadonlyArray<string> => tree.items.flatMap((item) => (isTree(item) ? [item.key, ...keysIn(item)] : [item.id]))
const trees = (items: ReadonlyArray<Item>): ReadonlyArray<Tree> => items.flatMap((item) => (isTree(item) ? [...trees(item.items), item] : []))

/**
 * Whether a label has words once its marks are read and its icons left out, as a screen reader says it: a label of
 * an icon alone, or of marks alone, has none.
 */
export const hasWords = (text: string | undefined): text is string => text !== undefined && Label.plain(text).trim() !== ""

/**
 * Whether a label draws anything: words, or an icon the page's resolver draws. A label of an icon alone that the
 * page gives no drawing for, or of marks alone, draws nothing and is drawn as no label. The types that stack keep to
 * it for what they say under a card.
 */
export const draws = (text: string | undefined, icons?: Label.Icons): text is string =>
  hasWords(text) || (text !== undefined && icons !== undefined && Label.icons(text).some((name) => (icons(name) ?? undefined) !== undefined))

const wayOf = (line: Line, icons: Label.Icons | undefined): string => `${draws(line.label, icons) ? line.label : ""}|${line.way ?? "to"}|${line.dashed === true}`

/**
 * The lines with a frame's shared ones said once: a frame whose cards and frames each have the same lines out of
 * it has those lines itself, and the lines from one place to each card of a frame, the same words on each, are
 * one line to the frame.
 */
const joined = (items: ReadonlyArray<Item>, given: ReadonlyArray<Line>, icons: Label.Icons | undefined): ReadonlyArray<Line> => {
  let lines = [...given]
  for (const tree of trees(items)) {
    if (tree.items.length < 2) continue
    const inside = new Set(keysIn(tree))
    const outOf = (key: string): ReadonlyArray<Line> => lines.filter((line) => line.from === key && !inside.has(line.to))
    const said = tree.items.map((item) => outOf(itemKey(item)).map((line) => `${line.to}|${wayOf(line, icons)}`).sort().join("\n"))
    const firstItem = tree.items[0]
    if (firstItem === undefined || said[0] === "" || said.some((each) => each !== said[0])) continue
    const kept = outOf(itemKey(firstItem)).map((line) => ({ ...line, from: tree.key }))
    const gone = new Set(tree.items.flatMap((item) => outOf(itemKey(item))))
    lines = [...lines.filter((line) => !gone.has(line)), ...kept]
  }
  for (const tree of trees(items)) {
    const cards = tree.items.filter((item): item is Card => !isTree(item)).map((card) => card.id)
    if (cards.length < 2 || cards.length !== tree.items.length || !draws(tree.group.label, icons)) continue
    const inside = new Set(cards)
    for (const from of new Set(lines.map((line) => line.from))) {
      if (inside.has(from)) continue
      const into = lines.filter((line) => line.from === from && inside.has(line.to))
      const first = into[0]
      if (first === undefined || new Set(into.map((line) => line.to)).size !== cards.length || new Set(into.map((line) => wayOf(line, icons))).size !== 1) continue
      const gone = new Set(into)
      lines = [...lines.filter((line) => !gone.has(line)), { ...first, to: tree.key, end: tree.group.label, name: hasWords(first.label) ? Label.plain(first.label) : `to ${into.map((line) => Label.plain(line.end).trim()).join(", ")}` }]
    }
  }
  return lines
}

/** An arrowhead whose tip is at `tip`, pointing along (dx, dy). */
const head = (tip: Point, dx: number, dy: number): Mark.Shape =>
  Mark.Path.polygon(Geometry.arrowhead(tip, dx, dy, 8, 4).map((p) => ({ x: Mark.r(p.x), y: Mark.r(p.y) })))

/** A line's shaft from one point to another, with its heads by which way it reads. */
const arrowMarks = (line: Line, from: Point, to: Point, shaft: Partial<MarkType>): ReadonlyArray<MarkType> => {
  const length = Math.hypot(to.x - from.x, to.y - from.y) || 1
  const dx = (to.x - from.x) / length
  const dy = (to.y - from.y) / length
  const way = line.way ?? "to"
  const heads = [
    ...(way === "to" || way === "both" ? [head(to, dx, dy)] : []),
    ...(way === "from" || way === "both" ? [head(from, -dx, -dy)] : [])
  ]
  const id = shaft.id ?? `${line.id}:shaft`
  return [
    { id, role: "line", of: line.of, shape: Mark.Path.line([from, to]), stroke: "line", ...(line.dashed === true ? { dash: "dashed" as const } : {}), ...shaft },
    ...heads.map((shape, at): MarkType => ({ id: `${id}:arrow:${at}`, role: "arrow", of: line.of, shape, fill: "line" }))
  ]
}

/** The stack drawn in a room: each card in its box, each group's frame, and each line an arrow down or said. */
export const draw = (stack: Stack, options: Options): Stacked => {
  const { measure, icons } = options
  const resolve: Label.Resolve = { icons, math: options.math }
  const inset = options.inset ?? 0
  const width = Math.max(120, Math.floor(options.room))
  const root = treeOf(stack)
  const lines = joined(root, stack.lines, icons)
  // The line drawn as an arrow after each item, down into the one under it: from it, a frame closed at its end or
  // its last card, to the next, a frame opened at its top or its first card.
  const after = new Map<Item, Line>()
  const claimed = new Set<Line>()
  const pair = (items: ReadonlyArray<Item>): void =>
    items.forEach((item, index) => {
      if (isTree(item)) pair(item.items)
      const next = items[index + 1]
      if (next === undefined) return
      const froms = lastKeys(item)
      const tos = firstKeys(next)
      const line = lines.find((each) => !claimed.has(each) && froms.includes(each.from) && tos.includes(each.to))
      if (line === undefined) return
      after.set(item, line)
      claimed.add(line)
    })
  pair(root)
  const frames: Array<Readonly<{ depth: number; marks: ReadonlyArray<MarkType> }>> = []
  const marks: Array<MarkType> = []
  const boxes = new Map<string, Box>()
  const leftOf = (depth: number): number => inset + depth * PAD
  const widthOf = (depth: number): number => width - leftOf(depth) - depth * PAD
  const nameOf = (group: Group, depth: number) =>
    draws(group.label, icons) ? Label.layout(group.label, { size: SAID, weight: 600, align: "start", maxWidth: widthOf(depth) - PAD * 2, measure, ...resolve }) : undefined
  let y = 0
  const say = (key: string, depth: number): boolean => {
    const x = leftOf(depth)
    const w = widthOf(depth)
    let first = true
    for (const line of lines) {
      if (line.from !== key || claimed.has(line)) continue
      // Where it goes, and its label, each where it has words.
      const text = [line.end, line.label].filter((part) => draws(part, icons)).join(", ")
      const words = Label.layout(text, { size: SAID, align: "start", maxWidth: w - GLYPH - 4, measure, ...resolve })
      // A row a finger can press: the words in the middle of a box 24 pixels tall at least, across the column.
      const top = y + (first ? 2 : 0)
      const height = Math.max(TARGET, words.height)
      const middle = top + (height - words.height) / 2 + words.lineHeight / 2
      const id = line.id
      marks.push(...arrowMarks(line, { x: x + 4, y: middle }, { x: x + GLYPH - 6, y: middle }, { id: `${id}:glyph`, role: "line-glyph" }))
      marks.push({
        id,
        role: "line",
        of: line.of,
        shape: { type: "text", x: x + GLYPH, y: top, width: w - GLYPH, height },
        fill: "muted",
        words,
        press: true,
        ...(line.name === undefined ? {} : { name: line.name })
      })
      y = top + height
      first = false
    }
    return !first
  }
  const place = (items: ReadonlyArray<Item>, depth: number): void => {
    const x = leftOf(depth)
    const w = widthOf(depth)
    let down: Readonly<{ line: Line; top: number }> | undefined
    items.forEach((item, index) => {
      if (down !== undefined) {
        const { line, top } = down
        const words = draws(line.label, icons) ? Label.layout(line.label, { size: SAID, align: "start", maxWidth: w / 2 - 12, measure, ...resolve }) : undefined
        const length = Math.max(DOWN, (words?.height ?? 0) + 12)
        const middle = x + w / 2
        marks.push(...arrowMarks(line, { x: middle, y: top }, { x: middle, y: top + length }, { id: line.id, press: true, ...(line.name === undefined ? {} : { name: line.name }) }))
        if (words !== undefined) {
          marks.push(Text.mark(`${line.id}:label`, "label", [...line.of, "label"], words, { x: middle + 10, top: top + (length - words.height) / 2, round: false, fill: "muted" }))
        }
        y = top + length
        down = undefined
      } else if (index > 0) y += GAP
      if (isTree(item)) {
        const top = y
        const label = nameOf(item.group, depth)
        y += PAD + (label === undefined ? 0 : label.height + 6)
        place(item.items, depth + 1)
        y += PAD
        const id = `frame:${item.group.id}`
        frames.push({
          depth,
          marks: [
            {
              id,
              role: "frame",
              of: item.group.of,
              shape: { type: "box", x, y: top, width: w, height: y - top, radius: 8 },
              fill: "frame-bg",
              stroke: "frame-line",
              ...(item.group.dashed === true ? { dash: "dashed" as const } : {})
            },
            ...(label === undefined ? [] : [Text.mark(item.group.labelId ?? `${id}:label`, "frame-label", item.group.labelOf, label, { x: x + PAD, top: top + PAD, round: false, fill: "muted" })])
          ]
        })
      } else {
        const drawn = item.draw({ x, y, width: w })
        boxes.set(item.id, { x, y, width: w, height: drawn.height })
        marks.push(...drawn.marks)
        y += drawn.height
      }
      const said = say(itemKey(item), depth)
      const line = after.get(item)
      if (line !== undefined) down = { line, top: y + (said ? 4 : 0) }
    })
  }
  place(root, 0)
  const under = [...frames].sort((a, b) => a.depth - b.depth).flatMap((frame) => frame.marks)
  return { width, height: Math.ceil(y), marks: [...under, ...marks], boxes }
}
