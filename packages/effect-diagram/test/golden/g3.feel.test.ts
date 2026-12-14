/**
 * Golden program 3's feel half (FINISH.md's G3 row, spec 08 §2), under node: `verifyKanbanFeel`, the program's own
 * check, runs the black-box feel laws (`DragTesting.feel`, contract C2) on the kanban under `Layers.test`, every card
 * pressed at zoom 0.5, 1 and 2, seed 1 as the gate runs (T1). Each law runs apart, in a test of its own: it holds,
 * having checked something. A law that finds an engine bug m2-feel has named is `it.fails`, naming the bug as `KNOWN`
 * does in test/laws/drag-feel-real.test.ts and drag-feel-diagram.test.ts; when m2-drag's fix lands, its entry here
 * goes with theirs. The laws that read a continuous state (`follow`, `blend`, `betweenExactAtVertices`,
 * `betweenFarField`) have nothing to check on a kanban, whose drags are discrete, and are held to saying so (spec 08:
 * every law its drags reach, 14 of 18). The check is also shown failing on a planted variant of the program: without
 * its hysteresis, `small` rejects it.
 *
 * The `rebase` entry waits on the scene lane, not on the drag (M2, 2026-12-14). `Visual` numbers a mark by its place in
 * the whole drawing (`internal/visual/prepare.ts`'s `name`: a node with no id of its own takes its parent's key and its
 * index, so a card's box is `v.0.1.0.0.0`), and a group's id is its own (`card:a`). An edit that reorders the cards
 * hands one card's numbers to the next, so no pairing of two drawings can follow a card: by id, a reflow mixes two
 * cards and draws one twice (what law 14's `pairsByPart` reports); by part, it draws each card right but the per-id
 * laws cannot follow one, since a card's id changes under them. Passing `l.id` instead of `key` to the children in
 * `name` makes each mark's number restart at the `withId` above it (`card:a.0`, `card:a.1.0`), and then, with the drag
 * unchanged, every law here holds.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Drag from "effect-diagram/Drag"
import * as DragTesting from "effect-diagram/DragTesting"
import * as Layers from "effect-diagram/Layers"
import * as Visual from "effect-diagram/Visual"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as String from "effect/String"
import { laws } from "../../../drag/src/internal/drag/feel/types.ts"
import { type KanbanState, kanbanTarget, moveCard, renderKanban, verifyKanbanFeel } from "./g3.ts"

const initial: KanbanState = {
  columns: [{ id: "col1", cards: ["a", "b"] }, { id: "col2", cards: ["c"] }]
}

/** A bug in the engine that a law finds on the kanban, named as m2-feel names it. */
interface Known {
  readonly law: DragTesting.Law
  readonly bug: string
}

const KNOWN: ReadonlyArray<Known> = [
  {
    law: "rebase",
    bug: "`Visual` numbers a mark by its place in the whole drawing, so an edit that reorders the cards gives one " +
      "card's numbers to another: a reflow pairs marks by their ids, so it draws a card twice, each a mix of two " +
      "cards, and a per-id law cannot follow a card at all. Waiting on stable ids from `Visual` (m2-drag, M2)"
  }
]

/** The laws that read a continuous state (a vary's, a between's), which a kanban's discrete drags never show. */
const CONTINUOUS: ReadonlyArray<DragTesting.Law> = ["follow", "blend", "betweenExactAtVertices", "betweenFarField"]

/** `law`, run alone by the program's own check: it holds, having checked something. */
const holds = (law: DragTesting.Law) =>
  Effect.gen(function*() {
    const verdicts = yield* verifyKanbanFeel(initial, { laws: [law] })
    expect(Array.map(verdicts, (r) => r.law)).toEqual([law])
    const [result] = verdicts
    expect(result?.message, law).toBeUndefined()
    expect(result?.ok, law).toBe(true)
    expect(result?.checked, law).toBeGreaterThan(0)
  })

/** `law`, run alone by the program's own check: it says it checked nothing, which is not ok. */
const checksNothing = (law: DragTesting.Law) =>
  Effect.gen(function*() {
    const [result, ...rest] = yield* verifyKanbanFeel(initial, { laws: [law] })
    expect(rest).toEqual([])
    expect(result).toMatchObject({ law, ok: false, checked: 0, message: `${law} checked nothing: no case reached it` })
  })

/** Variant: the program's target with its hysteresis gone (`stickiness: 0`), all else as the program has it. */
const withoutHysteresis: typeof kanbanTarget = {
  ...kanbanTarget,
  specAt: (state, _scene, part) => {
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
    return Drag.closest(destinations, { stickiness: 0 }).pipe(
      Drag.whenFar(Drag.state(state), { gapIn: 36, gapOut: 56 }),
      Drag.withFloating,
      Drag.withBranchTransition({ spring: { frequency: 5, damping: 0.9 } }),
      Drag.withDropTransition({ spring: { frequency: 6, damping: 0.85 } })
    )
  }
}

describe("G3: the kanban's feel", () => {
  for (const law of laws) {
    const known = Array.findFirst(KNOWN, (k) => k.law === law)
    if (Array.contains(CONTINUOUS, law)) {
      it.effect(`${law} checks nothing: a kanban's drags are discrete`, () => checksNothing(law))
    } else if (Option.isSome(known)) {
      it.effect.fails(`${law} fails: ${known.value.bug}`, () => holds(law))
    } else {
      it.effect(`${law} holds, having checked something`, () => holds(law))
    }
  }

  it.effect("a planted variant without hysteresis fails small: the match goes back within 8 px", () =>
    Effect.gen(function*() {
      const prepared = yield* Visual.prepare(renderKanban(initial))
      const [small] = yield* DragTesting.feel(withoutHysteresis, [{ state: initial, scene: prepared.scene }], {
        laws: ["small"]
      })
      expect(small?.ok).toBe(false)
      expect(small?.message).toMatch(/^small fails on case 0, part card:[abc], zoom [\d.]+, seed 1: the match went /)
    }).pipe(Effect.provide(Layers.test)))
})
