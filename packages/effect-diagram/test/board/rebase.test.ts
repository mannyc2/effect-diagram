/**
 * An edit from another fiber while node b is dragged along the hand path (`flow.ts`) by the mouse, which comes to b
 * before it presses, as a mouse does: the drag meets it as `Conflict.decide` says (`Session.rebase`), each answer
 * worked out by hand.
 *
 * - Half way, c given a link touches nothing b's drag lists, so the drag goes on, rebased onto the new document, and
 *   its drop lands the catalog's patch there: the edit took version 1, the drop takes 2, and the model is both.
 * - At the path's end, b's move to c's rank shown, b renamed is a change to what the shown move reads (b): the drag
 *   ends with `interaction` Idle, and the release lands nothing, so the version stays at 1.
 * - Half way, b removed is the held part gone: the drag ends, the rest of the path only hovers (it ends over c), and
 *   nothing more lands. The board takes a pointer for the mouse once it moves with no press of its own (spec 04 §3.3:
 *   a touch never hovers), so a pointer that pressed at once would hover nothing here. (The engine ends a drag whose part has left the scene whatever the rule says, so this one is
 *   no check of the rule: the rename is.)
 *
 * Shown failing on two planted rules: one that ends every drag an edit lands under, and one that rebases every drag.
 */
import { describe, expect, it } from "@effect/vitest"
import type * as Board from "effect-diagram/Board"
import type * as Patch from "effect-diagram/Patch"
import * as Testing from "effect-diagram/testing/text"
import type * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import type * as Scope from "effect/Scope"
import type * as Boards from "../../../board/src/internal/board/board.ts"
import type * as Conflict from "../../../board/src/internal/board/conflict.ts"
import { carry, handPath, made, type Model, model, RANK_OF_C } from "./flow.ts"

/** Whether an event tells an edit. */
const isEdited = /*#__PURE__*/ Data.taggedEnum<Board.Event>().$is("Edited")
/** Whether the board's pointer hovers a part. */
const isHover = /*#__PURE__*/ Data.taggedEnum<Board.Interaction>().$is("Hover")

const scoped = <A, E>(f: Effect.Effect<A, E, Scope.Scope | Text.TextMetrics>) =>
  f.pipe(Effect.scoped, Effect.provide(Testing.TestTextMetrics.layer()))

/** The patches of the edits told, in order, with their versions and authors. */
const edited = (events: ReadonlyArray<Board.Event>) =>
  Array.flatMap(events, (e) => (isEdited(e) ? [[e.version, e.patch, e.by] as const] : []))

const LINK = "https://example.com/c"
/** c given a link: no choice of b's drag writes or reads c's link. */
const LINKED: Patch.Patch = [{ op: "add", path: "/nodes/c/link", value: LINK }]
/** b renamed: the part held, which every choice of its drag reads. */
const RENAMED: Patch.Patch = [{ op: "replace", path: "/nodes/b/label", value: "Bee" }]
/** b removed: the part held. */
const GONE: Patch.Patch = [{ op: "remove", path: "/nodes/b" }]

/**
 * The mouse moved onto b, b carried along the first `upTo` points of the hand path (half of it unless named), `edit`
 * landed from another fiber, the rest carried and dropped, with the board's rule at `seams`: the interaction once the
 * edit is met, the edits told, and the document and interaction after the release.
 */
const midDrag = (edit: Patch.Patch, seams: Boards.Seams = {}, upTo?: number) =>
  scoped(Effect.gen(function*() {
    const m = yield* made({}, model, seams)
    const path = handPath((yield* m.state).scene)
    const until = upTo ?? Math.floor(path.length / 2)
    yield* m.send("Move", path[0] ?? { x: 0, y: 0 })
    yield* carry(m, Array.take(path, until))
    yield* Fiber.join(yield* Effect.forkChild(m.board.edit(edit)))
    yield* m.settle
    const met = (yield* m.state).interaction._tag
    for (const at of Array.drop(path, until)) yield* m.send("Move", at)
    yield* m.send("Up", path[path.length - 1] ?? { x: 0, y: 0 })
    const s = yield* m.state
    const after = isHover(s.interaction) ? `Hover ${s.interaction.part}` : s.interaction._tag
    return { met, told: edited(yield* m.told), version: s.version, model: s.model, after }
  }))

/** The whole hand path's length: the drag carried to its end, where it shows b's move to c's rank. */
const WHOLE = Number.POSITIVE_INFINITY

const [a, b, c] = model.nodes
/** What the drag going on leaves: c linked, and b in c's rank, ordered before it. */
const GOES_ON = {
  met: "Dragging",
  told: [[1, LINKED, "user"], [2, RANK_OF_C, "user"]],
  version: 2,
  model: {
    ...model,
    nodes: [a, b, { ...c, link: LINK }],
    layout: {
      rules: [
        { _tag: "Rank", targets: ["b", "c"], rank: "same" },
        { _tag: "Order", targets: ["b", "c"], axis: "across" }
      ]
    }
  } as Model,
  after: "Idle"
}
/** What the drag ended by b's rename leaves: b renamed, nothing more; the release is no one's. */
const ENDED = {
  met: "Idle",
  told: [[1, RENAMED, "user"]],
  version: 1,
  model: { ...model, nodes: [a, { ...b, label: "Bee" }, c] },
  after: "Idle"
}
/** What the drag ended by b's removal leaves: b gone, nothing more, and the mouse over c. */
const GONE_ENDS = {
  met: "Idle",
  told: [[1, GONE, "user"]],
  version: 1,
  model: { ...model, nodes: [a, c] },
  after: "Hover nodes/c"
}

/** Broken: every drag an edit lands under ended. */
const alwaysAborts: Conflict.Rule = () => ({ _tag: "Abort", reason: "conflict" })
/** Broken: every drag an edit lands under rebased, every choice kept. */
const alwaysRebases: Conflict.Rule = (seen) => ({ _tag: "Rebase", keep: Array.map(seen.choices, (_, i) => i) })

describe("an edit from another fiber mid-drag", () => {
  it.effect("the drag goes on where the edit touches nothing it lists, and its drop lands on the new document at 2", () =>
    Effect.gen(function*() {
      expect(yield* midDrag(LINKED)).toEqual(GOES_ON)
      expect(yield* midDrag(LINKED, { decide: alwaysAborts })).not.toEqual(GOES_ON)
    }))

  it.effect("the drag ends where the edit touches what the shown choice reads, or takes the part held", () =>
    Effect.gen(function*() {
      expect(yield* midDrag(RENAMED, {}, WHOLE)).toEqual(ENDED)
      expect(yield* midDrag(RENAMED, { decide: alwaysRebases }, WHOLE)).not.toEqual(ENDED)
      expect(yield* midDrag(GONE)).toEqual(GONE_ENDS)
    }))
})
