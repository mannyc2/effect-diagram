/**
 * Golden program 3 (spec 08 §2): a kanban board that is no diagram, its cards dragged between columns on `Drag` and
 * `Stage` alone. The program is the spec's text with its noted fixes (spec 08's "Still open", FINISH.md's "Spec 08
 * text fixes"): `Drag.target` infers `S` from the callbacks' annotations, and `render` answers a `Scene` through
 * `Visual.compile`; and the native array and string methods are `effect/Array`'s and `effect/String`'s, as the repo's
 * lint asks. Its feel half (`verifyKanbanFeel`, on `DragTesting.feel`) joins with m2-feel's phase 2.
 */
import * as Drag from "effect-diagram/Drag"
import * as Layers from "effect-diagram/Layers"
import * as Stage from "effect-diagram/Stage"
import * as Visual from "effect-diagram/Visual"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as String from "effect/String"

export interface KanbanState {
  readonly columns: ReadonlyArray<{ readonly id: string; readonly cards: ReadonlyArray<string> }>
}

export const moveCard = (state: KanbanState, card: string, toCol: string, index: number): KanbanState => ({
  columns: Array.map(state.columns, (col) => {
    const stripped = Array.filter(col.cards, (c) => c !== card)
    if (col.id !== toCol) return { ...col, cards: stripped }
    return { ...col, cards: [...Array.take(stripped, index), card, ...Array.drop(stripped, index)] }
  })
})

export const renderKanban = (state: KanbanState) =>
  Visual.row(
    Array.map(state.columns, (col) =>
      Visual.column(
        Array.map(col.cards, (card) =>
          Visual.text(card, { size: 14 }).pipe(
            Visual.pad({ x: 14, y: 10 }),
            Visual.withBackdrop(Visual.rect({ width: 160, radius: 8, fill: "surface", stroke: "border" })),
            Visual.withId(`card:${card}`)
          )),
        { gap: 10 }
      ).pipe(
        Visual.pad(12),
        Visual.withBackdrop(Visual.rect({ width: 184, minHeight: 240, radius: 12, fill: "muted" })),
        Visual.withId(`col:${col.id}`)
      )),
    { gap: 20 }
  )

// Tier-1 Drag.target: defaults `apply: (_, next) => Option.some(next)` for direct-state apps; `S` is inferred
export const kanbanTarget = Drag.target({
  render: (state: KanbanState) => Visual.compile(renderKanban(state)),
  specAt: (state: KanbanState, _scene, part) => {
    if (!String.startsWith(part, "card:")) return Drag.state(state)
    const card = String.slice(part, "card:".length)
    const destinations = Array.flatMap(
      state.columns,
      (col) =>
        Array.makeBy(
          col.cards.length + 1,
          (i) => Drag.state(moveCard(state, card, col.id, i), { key: `${col.id}:${i}` })
        )
    )
    return Drag.closest(destinations, { stickiness: 8 }).pipe(
      Drag.whenFar(Drag.state(state), { gapIn: 36, gapOut: 56 }),
      Drag.withFloating,
      Drag.withBranchTransition({ spring: { frequency: 5, damping: 0.9 } }),
      Drag.withDropTransition({ spring: { frequency: 6, damping: 0.85 } })
    )
  }
})

export const startKanbanStage = (initial: KanbanState) =>
  Stage.make({ state: initial, target: kanbanTarget }).pipe(Effect.provide(Layers.browser))
