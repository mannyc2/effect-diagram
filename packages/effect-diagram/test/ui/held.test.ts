/**
 * The part a drag holds, as a reader sees it on the board mid-drag: driven through `TestBoard`, the pointer's press and
 * moves sent as the view's gesture mount sends them, and not yet released. The catalog builds each type's drag with
 * `Drag.withFloating`, "the grabbed part drawn at the pointer over the state behind it, so it never leaves the
 * pointer". A page built in Chrome found a Kanban card dragged over the next card drawn under it.
 *
 * A drawing paints its marks in their order, the scene's (`Scene.nested`), so the held part shows over the state
 * behind it only where its marks come after every other mark. The preview's scene keeps them where they are in the
 * scene's order: drag's `view.ts`, `placedOf`, moves the part's marks to the pointer in place (`shift`). The engine's,
 * so m2-drag's: `it.fails` till its fix lands.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Scene from "effect-diagram/Scene"
import * as Text from "effect-diagram/Text"
import { Kanban } from "effect-diagram/types/kanban"
import type { Model_ as KanbanModel } from "effect-diagram/types/kanban"
import * as TestBoard from "effect-diagram/ui/testing"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import type * as Scope from "effect/Scope"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { TestAnimationFrames } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { Gesture, TrackGestures } from "../../../board/src/ui/board/gestures.ts"

type Needs = TestHost.TestHost | TestAnimationFrames.TestAnimationFrames | Scope.Scope | Text.TextMetrics
const run = <A, E>(f: Effect.Effect<A, E, Needs>) =>
  f.pipe(Effect.scoped, Effect.provide(Layer.mergeAll(TestHost.layer(), TestAnimationFrames.layer, Text.layerBuiltin)))

/** The page's Kanban: three columns, the first two with two cards each. */
const release = {
  columns: [{ id: "todo", name: "Backlog" }, { id: "doing", name: "In progress" }, { id: "done", name: "Done" }],
  cards: [
    { id: "share", name: "Share link", column: "todo" },
    { id: "export", name: "Export PNG", column: "todo" },
    { id: "dark", name: "Dark mode", column: "doing" },
    { id: "keys", name: "Keyboard drag", column: "doing" },
    { id: "import", name: "Mermaid import", column: "done" }
  ]
} as KanbanModel

/** A press at `from`, then `steps` moves to `to`, a frame after each, as a hand drags: the part stays held. */
const hold = <M>(t: TestBoard.TestBoard<M>, from: Scene.Point, to: Scene.Point, steps: number) =>
  Effect.gen(function*() {
    yield* t.answer(TrackGestures.name, Gesture.Down({ ...from, pointer: 1 }))
    for (let i = 1; i <= steps; i++) {
      const at = { x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps }
      yield* t.answer(TrackGestures.name, Gesture.Move({ ...at, pointer: 1 }))
      yield* t.frame(16)
    }
  })

/** The scene the board shows while the drag goes on: its preview's. */
const previewOf = <M>(t: TestBoard.TestBoard<M>) =>
  Effect.flatMap(SubscriptionRef.get(t.board.state), (s) =>
    s.interaction._tag === "Dragging"
      ? Effect.succeed({ part: s.interaction.part, scene: s.interaction.preview.scene })
      : Effect.die(new Error(`nothing is held: ${s.interaction._tag}`)))

const boxOf = (scene: Scene.Scene, part: string) => Scene.bounds(Scene.ofPart(scene, part))

/** The drawing's marks in the order it paints them (its `svg`'s, in document order), each held or not. */
const painted = <M>(t: TestBoard.TestBoard<M>) => {
  const out: Array<{ readonly id: string; readonly held: boolean }> = []
  const walk = (n: TestHost.TestNode) => {
    if (n._tag !== "Element") return
    const id = n.attrs["data-mark"]
    if (id !== undefined) out.push({ id, held: n.attrs["data-state"] === "dragging" })
    for (const c of n.children) walk(c)
  }
  const drawing = t.page.query(Locator.and(Locator.tag("svg"), Locator.attr("class", "ed-root")))
  if (drawing !== undefined) walk(drawing)
  return out
}

/** Over the state behind it: some mark is held, and every mark painted after the first held one is held too. */
const onTop = (order: ReadonlyArray<{ readonly held: boolean }>) => {
  return Option.match(Array.findFirstIndex(order, (m) => m.held), {
    onNone: () => false,
    onSome: (first) => Array.every(Array.drop(order, first), (m) => m.held)
  })
}

/**
 * Share link (192 x 36 at (32, 76), its middle (128, 94)) is pressed at its middle and carried 24 px down in four moves:
 * the preview, still the start's, draws it at the pointer, its box from y 100 to 136, over Export PNG's, still at y 120
 * to 156: 16 px of the two overlap.
 */
const overExport = Effect.gen(function*() {
  const t = yield* TestBoard.make(Kanban)(release, { width: 640 })
  yield* hold(t, { x: 128, y: 94 }, { x: 128, y: 118 }, 4)
  return { t, preview: yield* previewOf(t) }
})

describe("the held part, over the state behind it", () => {
  it.effect("the case: a Kanban card carried down over the next card, which the preview leaves where it was", () =>
    run(Effect.gen(function*() {
      const { preview, t } = yield* overExport
      expect(preview.part).toBe("cards/share")
      expect([boxOf(preview.scene, "cards/share"), boxOf(preview.scene, "cards/export")]).toEqual([
        { x: 32, y: 100, width: 192, height: 36 },
        { x: 32, y: 120, width: 192, height: 36 }
      ])
      // The card's marks are the ones the drawing marks held, and the check tells a held part on top from one under.
      expect(Array.map(Array.filter(painted(t), (m) => m.held), (m) => m.id)).toEqual([
        "cards/share/box",
        "cards/share"
      ])
      expect([onTop([]), onTop([{ held: true }, { held: false }]), onTop([{ held: false }, { held: true }])]).toEqual(
        [false, false, true]
      )
    })))

  // Drawn under Export PNG: the preview's scene keeps the card's marks before Export PNG's (`placedOf` in drag's
  // `view.ts` moves a floating part's marks in place). m2-drag's, M2: the part on the pointer goes last in the scene.
  it.effect.fails("a Kanban card carried over the next card is painted over it, after every other mark", () =>
    run(Effect.gen(function*() {
      const { t } = yield* overExport
      expect(onTop(painted(t))).toBe(true)
    })))
})
