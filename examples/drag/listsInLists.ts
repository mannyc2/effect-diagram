import { Optic } from "effect"
import { type Mark, Picture } from "../../src/index.ts"
import { Drag } from "../../src/drag/index.ts"
import type { Example } from "./Example.ts"

// Dragology's lists in lists: rows of tiles, and rows inside rows. A tile or a row drags to any place in any row,
// at any depth, floating at the pointer while the rest shows where a release would put it. Dragged far from every
// place, it becomes a row of its own at the top, wherever the pointer leaves it.

export type Tile = Readonly<{ type: "tile"; id: string; label: string }>
export type Row = Readonly<{ type: "row"; id: string; items: ReadonlyArray<Item>; color: string }>
export type Item = Tile | Row
export type TopRow = Row & Readonly<{ x: number; y: number }>

export type State = Readonly<{ rows: ReadonlyArray<TopRow> }>

/** Where an item sits: its top row's index, then the index in each row on the way down. */
export type At = ReadonlyArray<number>

const TILE_SIZE = 50
const TILE_GAP = 8
const ROW_PADDING = 8
const GRIP_WIDTH = 16
const GRIP_PADDING = 2

// The original's eight soft colours, as tones: blue, pink, green, yellow, purple, peach, aqua and lavender.
const COLORS: ReadonlyArray<string> = ["series-1", "series-8", "series-3", "series-6", "series-7", "series-2", "series-5", "series-11"]

const colorAt = (index: number): string => COLORS[index % COLORS.length] ?? "series-1"

// ---------------------------------------------------------------------------------------------- the tree

/** A top row as an item of another row: its place on the page left behind. */
const asItem = (item: Item): Item =>
  item.type === "tile" ? item : { type: "row", id: item.id, items: item.items, color: item.color }

const childAt = (row: Row, at: At): Item | undefined => {
  const [head, ...rest] = at
  if (head === undefined) return row
  const child = row.items[head]
  if (child === undefined) return undefined
  return rest.length === 0 ? child : child.type === "row" ? childAt(child, rest) : undefined
}

/** The item at a place. */
export const itemAt = (state: State, at: At): Item | undefined => {
  const [top, ...rest] = at
  const row = top === undefined ? undefined : state.rows[top]
  return row === undefined ? undefined : childAt(row, rest)
}

/** Where the item with this id sits, if anywhere. */
export const find = (state: State, id: string): At | undefined => {
  const inRow = (row: Row, at: At): At | undefined => {
    if (row.id === id) return at
    for (let index = 0; index < row.items.length; index++) {
      const item = row.items[index]
      if (item === undefined) continue
      if (item.id === id) return [...at, index]
      if (item.type === "row") {
        const found = inRow(item, [...at, index])
        if (found !== undefined) return found
      }
    }
    return undefined
  }
  for (let index = 0; index < state.rows.length; index++) {
    const row = state.rows[index]
    const found = row === undefined ? undefined : inRow(row, [index])
    if (found !== undefined) return found
  }
  return undefined
}

const mapRow = (row: Row, at: At, change: (row: Row) => Row): Row => {
  const [head, ...rest] = at
  if (head === undefined) return change(row)
  return { ...row, items: row.items.map((item, index) => (index === head && item.type === "row" ? mapRow(item, rest, change) : item)) }
}

/** The state with the row at a place changed. */
const changeRow = (state: State, at: At, change: (row: Row) => Row): State => {
  const [top, ...rest] = at
  return { rows: state.rows.map((row, index) => (index === top ? { ...mapRow(row, rest, change), x: row.x, y: row.y } : row)) }
}

/** The state with the item at a place taken out. A top row leaves the list of rows. */
export const remove = (state: State, at: At): State => {
  if (at.length === 1) return { rows: state.rows.filter((_, index) => index !== at[0]) }
  const last = at[at.length - 1]
  return changeRow(state, at.slice(0, -1), (row) => ({ ...row, items: row.items.filter((_, index) => index !== last) }))
}

/** Every row's place, each row before the rows inside it, in the order the original's `amb` tries them. */
const rowPlaces = (state: State): ReadonlyArray<At> => {
  const out: Array<At> = []
  const visit = (row: Row, at: At): void => {
    out.push(at)
    row.items.forEach((item, index) => {
      if (item.type === "row") visit(item, [...at, index])
    })
  }
  state.rows.forEach((row, index) => visit(row, [index]))
  return out
}

const idsOf = (state: State): ReadonlyArray<string> => {
  const out: Array<string> = []
  const visit = (item: Item): void => {
    out.push(item.id)
    if (item.type === "row") item.items.forEach(visit)
  }
  state.rows.forEach(visit)
  return out
}

/** The first of row1, row2, row3 and so on that no row has: the original names a new row at random. */
export const nextRowId = (state: State): string => {
  const used = new Set(idsOf(state))
  let index = 1
  while (used.has(`row${index}`)) index++
  return `row${index}`
}

// ---------------------------------------------------------------------------------------------- drawing

type Laid = Readonly<{ marks: ReadonlyArray<Mark.Mark>; width: number; height: number }>

/** An item's marks with its top left corner at a point, and its size: the original's `renderItem`. */
const layItem = (item: Item, x: number, y: number, of: Mark.Of): Laid => {
  if (item.type === "tile") {
    const tile: Mark.Mark = {
      id: item.id,
      role: "tile",
      of,
      shape: { type: "box", x, y, width: TILE_SIZE, height: TILE_SIZE, radius: 4 },
      fill: "bg",
      stroke: "line",
      strokeWidth: 1.5,
      words: Picture.words(item.label, { size: 18, weight: 500 }),
      ink: "fg",
      press: true
    }
    return { marks: [tile], width: TILE_SIZE, height: TILE_SIZE }
  }
  const children: Array<Mark.Mark> = []
  let along = x + GRIP_WIDTH + GRIP_PADDING + ROW_PADDING
  let tallest = TILE_SIZE
  let itemsWidth = 0
  item.items.forEach((child, index) => {
    const laid = layItem(child, along, y + ROW_PADDING, [...of, "items", index])
    children.push(...laid.marks)
    along += laid.width + TILE_GAP
    itemsWidth += laid.width
    tallest = Math.max(tallest, laid.height)
  })
  // As the original measures: an empty row's items take less than nothing, the gap before a first item.
  itemsWidth += TILE_GAP * (item.items.length - 1)
  const height = tallest + ROW_PADDING * 2
  const width = GRIP_WIDTH + GRIP_PADDING + itemsWidth + ROW_PADDING * 2
  const frame: Mark.Mark = {
    id: item.id,
    role: "row",
    of,
    shape: { type: "box", x, y, width, height, radius: 6 },
    fill: item.color,
    stroke: "line",
    strokeWidth: 1.5,
    press: true
  }
  const grip = [0, 1, 2].flatMap((i) =>
    [0, 1].map((j): Mark.Mark => ({
      id: `${item.id}:grip-${i}-${j}`,
      role: "grip",
      of,
      shape: { type: "ellipse", cx: x + GRIP_WIDTH / 2 + 8 * j, cy: y + height / 2 + (i - 1) * 8, rx: 1.5, ry: 1.5 },
      fill: "fg",
      opacity: 0.35
    }))
  )
  return { marks: [frame, ...grip, ...children], width, height }
}

export const draw = (state: State): Mark.Picture => ({
  title: "Lists in lists",
  width: 400,
  height: 400,
  marks: state.rows.flatMap((row, index) => layItem(row, row.x, row.y, ["rows", index]).marks)
})

// ---------------------------------------------------------------------------------------------- dragging

export const drag = (state: State, part: string): Drag.Spec<State> | undefined => {
  const at = find(state, part)
  const item = at === undefined ? undefined : itemAt(state, at)
  if (at === undefined || item === undefined) return undefined
  const without = remove(state, at)
  // Every place in every row, at any depth: the original's `produceAmb`.
  const placements = rowPlaces(without).flatMap((rowAt) => {
    const row = itemAt(without, rowAt)
    if (row === undefined || row.type !== "row") return []
    return Array.from({ length: row.items.length + 1 }, (_, index) =>
      changeRow(without, rowAt, (target) => ({ ...target, items: [...target.items.slice(0, index), asItem(item), ...target.items.slice(index)] })))
  })
  // Far from every place: a row of its own at the top, a tile in a new row.
  const top: TopRow = item.type === "tile"
    ? { type: "row", id: nextRowId(state), items: [item], color: colorAt(without.rows.length), x: 0, y: 0 }
    : { type: "row", id: item.id, items: item.items, color: item.color, x: 0, y: 0 }
  const asTop: State = { rows: [...without.rows, top] }
  const row = Optic.id<State>().key("rows").at(asTop.rows.length - 1)
  return Drag.closest(placements).pipe(
    Drag.floating(),
    Drag.whenFar(Drag.vary(asTop, [row.key("x"), row.key("y")]), { gap: 60 })
  )
}

const INITIAL: State = {
  rows: [
    {
      type: "row",
      id: "row1",
      items: [
        { type: "tile", id: "A1", label: "A1" },
        { type: "tile", id: "B1", label: "B1" },
        {
          type: "row",
          id: "row1-1",
          items: [
            { type: "tile", id: "A1-1", label: "A1-1" },
            { type: "tile", id: "B1-1", label: "B1-1" }
          ],
          color: colorAt(3)
        }
      ],
      color: colorAt(0),
      x: 0,
      y: 0
    },
    {
      type: "row",
      id: "row2",
      items: [
        { type: "tile", id: "A2", label: "A2" },
        { type: "tile", id: "B2", label: "B2" },
        { type: "tile", id: "C2", label: "C2" }
      ],
      color: colorAt(1),
      x: 20,
      y: 100
    }
  ]
}

const tilesOf = (state: State): ReadonlyArray<string> => {
  const out: Array<string> = []
  const visit = (item: Item): void => {
    if (item.type === "tile") out.push(item.id)
    else item.items.forEach(visit)
  }
  state.rows.forEach(visit)
  return out.sort()
}

const TILES = tilesOf(INITIAL).join(",")

export const example: Example<State> = {
  id: "lists-in-lists",
  title: "Lists in lists",
  says: "Drag a tile or a row into any row at any depth; drag it far from every row and it becomes a row of its own.",
  uses: ["Closest", "Floating", "WhenFar", "Vary"],
  initial: INITIAL,
  draw,
  drag,
  // Every tile once, every id once, and every top row somewhere on the page.
  check: (state) => {
    const ids = idsOf(state)
    return new Set(ids).size === ids.length && tilesOf(state).join(",") === TILES
      && state.rows.every((row) => Number.isFinite(row.x) && Number.isFinite(row.y))
  }
}
