import { type Mark, Picture } from "../../src/index.ts"
import { Drag } from "../../src/drag/index.ts"
import type { Example } from "./Example.ts"

// Dragology's third study example: a list of four items, any of which is dragged to another place in the order.
// The item floats at the pointer while the rest of the list shows the order a release would drop, and the drop
// moves it into place.

export type State = Readonly<{ items: ReadonlyArray<string> }>

const W = 160
const H = 40
const GAP = 8
const LEFT = 20
const TOP = 20

/** The array with the item at `from` taken out and put back in at `to`. The original's `moveItem`. */
export const moveItem = <T>(items: ReadonlyArray<T>, from: number, to: number): ReadonlyArray<T> => {
  const out = [...items]
  const [item] = out.splice(from, 1)
  if (item !== undefined) out.splice(to, 0, item)
  return out
}

/** The id of an item's mark. Items are named, and each name is in the list once. */
export const itemId = (item: string): string => `item-${item}`

export const draw = (state: State): Mark.Picture => ({
  title: "A reorderable list",
  width: 220,
  height: Math.max(230, TOP * 2 + state.items.length * (H + GAP) - GAP),
  marks: state.items.map((item, index): Mark.Mark => ({
    id: itemId(item),
    role: "item",
    of: ["items", index],
    shape: { type: "box", x: LEFT, y: TOP + index * (H + GAP), width: W, height: H, radius: 6 },
    fill: "bg",
    stroke: "line",
    strokeWidth: 1.5,
    words: Picture.words(item, { size: 16 }),
    ink: "fg",
    press: true
  }))
})

export const drag = (state: State, part: string): Drag.Spec<State> | undefined => {
  const from = state.items.findIndex((item) => itemId(item) === part)
  if (from === -1) return undefined
  const orders = state.items.map((_, to): State => ({ items: moveItem(state.items, from, to) }))
  return Drag.closest(orders).pipe(Drag.floating(), Drag.dropTransition(true))
}

const INITIAL: State = { items: ["Apples", "Bananas", "Cherries", "Dates"] }

export const example: Example<State> = {
  id: "reorderable-list",
  title: "Reorderable list",
  says: "Drag an item up or down: it floats at the pointer, the others make room, and a release moves it into place.",
  uses: ["Closest", "Floating", "DropTransition"],
  initial: INITIAL,
  draw,
  drag,
  // Every item is in the list once: a reorder never loses or doubles one.
  check: (state) => new Set(state.items).size === state.items.length
}
