// @vitest-environment happy-dom
/**
 * Golden program 3's Stage half (FINISH.md's G3 row), under happy-dom with `Layers.browser`: card b pressed, dragged to
 * column 2's slot 1 and released lands the test's own `moveCard(initial, "b", "col2", 1)`; released more than 56 px
 * from every slot, the initial state comes back. The pointer aims where the program's own render draws card b, and
 * that point is checked against the layout worked by hand from the program's numbers: a column 184 wide (its
 * backdrop), columns 20 apart, a column's cards inset 12, each 160 wide (its backdrop) and 40 tall (14 px text on the
 * standard look's 20 px line, 10 above and below), 10 apart. So in column 1 b, the second card, is centred at
 * (12 + 80, 12 + 40 + 10 + 20) = (92, 82); column 2 starts at x = 184 + 20 = 204, and b as its second card is centred
 * at (204 + 12 + 80, 82) = (296, 82). Each assertion is also shown failing on a planted variant of the program. Live
 * clock: each wait for a preview is bounded (2 s).
 */
import { describe, expect, it } from "@effect/vitest"
import * as Drag from "effect-diagram/Drag"
import * as Layers from "effect-diagram/Layers"
import * as Scene from "effect-diagram/Scene"
import * as Stage from "effect-diagram/Stage"
import * as Visual from "effect-diagram/Visual"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { answered, down, move, rejects, up } from "../stage/kit.ts"
import { isRect } from "../tags.ts"
import { type KanbanState, kanbanTarget, moveCard, renderKanban, startKanbanStage } from "./g3.ts"

/** `Stage.Interaction` over any action, so its guard narrows one over the action at hand. */
interface InteractionOf extends Data.TaggedEnum.WithGenerics<1> {
  readonly taggedEnum: Stage.Interaction<this["A"]>
}

/** Whether the stage's pointer drags a part. */
const isDragging = /*#__PURE__*/ Data.taggedEnum<InteractionOf>().$is("Dragging")

const initial: KanbanState = {
  columns: [{ id: "col1", cards: ["a", "b"] }, { id: "col2", cards: ["c"] }]
}

/** Where the program's own render of `state` draws a card's middle: its backdrop's (the card's main mark). */
const middleOf = (state: KanbanState, card: string) =>
  Effect.gen(function*() {
    const scene = yield* Visual.compile(renderKanban(state))
    const box = yield* Option.match(Array.findFirst(Scene.ofPart(scene, `card:${card}`), isRect), {
      onNone: () => Effect.die(`the render draws no card:${card}`),
      onSome: (m) => Effect.succeed(Scene.boundsOf(scene, [m.id]))
    })
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  }).pipe(Effect.provide(Layers.headless))

/** The kanban's stage under `Layers.browser`, on the program's target unless a planted variant is given. */
const stageOf = (target?: typeof kanbanTarget) =>
  target === undefined
    ? startKanbanStage(initial)
    : Stage.make({ state: initial, target }).pipe(Effect.provide(Layers.browser))

/** Pressed on b at `from`, moved to `to` (the drag's settled preview awaited), released there: the state after. */
const dragged = (stage: Stage.Stage<KanbanState>, from: Scene.Point, to: Scene.Point) =>
  Effect.gen(function*() {
    yield* stage.input(down(from.x, 0, 1, from.y))
    const held = yield* SubscriptionRef.get(stage.interaction)
    expect(isDragging(held) && held.part).toBe("card:b")
    yield* stage.input(move(to.x, 1, 1, to.y))
    yield* answered(stage, 1)
    yield* stage.input(up(to.x, 2, 1, to.y))
    return yield* SubscriptionRef.get(stage.state)
  })

/** b dragged from where the render draws it to where it draws b in column 2's slot 1 lands that state. */
const landsTheSlot = (target?: typeof kanbanTarget) =>
  Effect.gen(function*() {
    const expected = moveCard(initial, "b", "col2", 1)
    const from = yield* middleOf(initial, "b")
    const to = yield* middleOf(expected, "b")
    expect([from, to]).toEqual([{ x: 92, y: 82 }, { x: 296, y: 82 }])
    expect(yield* dragged(yield* stageOf(target), from, to)).toEqual(expected)
  })

/**
 * Released at (300, 200): b's targets, its middle in each slot's render, are (92, 32) and (92, 82) in column 1 and
 * (296, 32) and (296, 82) in column 2, the nearest √(4² + 118²) ≈ 118.1 px away, past the 56 px `gapOut`.
 */
const farGoesHome = (target?: typeof kanbanTarget) =>
  Effect.gen(function*() {
    const far = { x: 300, y: 200 }
    const slotsOfB = [["col1", 0], ["col1", 1], ["col1", 2], ["col2", 0], ["col2", 1]] as const
    const targets = yield* Effect.forEach(slotsOfB, ([col, i]) => middleOf(moveCard(initial, "b", col, i), "b"), {
      concurrency: 1
    })
    expect(Array.map(targets, (t) => [t.x, t.y])).toEqual([[92, 32], [92, 82], [92, 82], [296, 32], [296, 82]])
    const distances = Array.sort(Array.map(targets, (t) => Math.hypot(t.x - far.x, t.y - far.y)), Number.Order)
    expect(distances[0]).toBe(Math.hypot(4, 118))
    const from = yield* middleOf(initial, "b")
    expect(yield* dragged(yield* stageOf(target), from, far)).toEqual(initial)
  })

/** The program's target with `specAt` rewritten: a planted variant. */
const variant = (specAt: typeof kanbanTarget.specAt): typeof kanbanTarget => ({ ...kanbanTarget, specAt })

type Column = KanbanState["columns"][number]

/** The program's destinations, as `specAt` builds them, in the columns `keep` passes. */
const slots = (state: KanbanState, card: string, keep: (col: Column) => boolean) =>
  Array.flatMap(
    Array.filter(state.columns, (col: Column) => keep(col)),
    (col: Column) =>
      Array.makeBy(col.cards.length + 1, (i) => Drag.state(moveCard(state, card, col.id, i), { key: `${col.id}:${i}` }))
  )

/** Variant: the program without `whenFar`, so a far release lands the nearest slot. */
const withoutWhenFar = variant((state, _scene, part) =>
  String.startsWith(part, "card:")
    ? Drag.closest(slots(state, String.slice(part, "card:".length), () => true), { stickiness: 8 }).pipe(
      Drag.withFloating
    )
    : Drag.state(state)
)

/** Variant: slots in the card's own column only, so column 2 is out of reach. */
const ownColumnOnly = variant((state, _scene, part) => {
  if (!String.startsWith(part, "card:")) return Drag.state(state)
  const card = String.slice(part, "card:".length)
  return Drag.closest(slots(state, card, (col) => Array.contains(col.cards, card)), { stickiness: 8 }).pipe(
    Drag.whenFar(Drag.state(state), { gapIn: 36, gapOut: 56 }),
    Drag.withFloating
  )
})

describe("G3: the kanban on Stage", () => {
  it.live("press b, drag it to column 2's slot 1 and release: moveCard(initial, \"b\", \"col2\", 1)", () =>
    Effect.gen(function*() {
      yield* landsTheSlot()
      yield* rejects(landsTheSlot(ownColumnOnly))
    }).pipe(Effect.scoped))

  it.live("release more than 56 px from every slot: the initial state comes back", () =>
    Effect.gen(function*() {
      yield* farGoesHome()
      yield* rejects(farGoesHome(withoutWhenFar))
    }).pipe(Effect.scoped))
})
