/**
 * A drag over a scene whose marks are numbered by place, as `Visual` numbered every mark (G3's kanban's too) until it
 * numbered them under the id above, and as a drawing of one's own still may: a mark's id says where it is drawn and
 * its part which card it draws, so an edit that reorders the cards gives their ids to others. A
 * mark is its id, as the laws read it (spec 04 §4.1, law 14 eases each mark an edit moved); the held card is drawn as
 * the drag holds it whatever ids it is given, and an id it had that the edit gives another card is that card's. On a
 * row of 60 × 40 cards, the i-th keyed `v.i` with its box at x = 75·i: card a pressed at its centre (30, 20) and held
 * there, floating.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import { isRect } from "./tags.ts"

/** The row's state: its cards, left to right. */
interface Row {
  readonly order: ReadonlyArray<string>
}

/** The row drawn: the i-th card a 60 × 40 box keyed `v.i`, numbered by place, at x = 75·i, its part `card:<name>`. */
const sceneOf = (row: Row): Scene.Scene => ({
  ...Scene.empty(300, 100),
  marks: Array.map(row.order, (name, i): Scene.Mark => ({
    _tag: "Rect",
    id: `v.${i}`,
    role: "node",
    part: `card:${name}`,
    x: 75 * i,
    y: 0,
    width: 60,
    height: 40
  }))
})

/** A card held floating where it was pressed, the row's state the only one. */
const target = Drag.target<Row>({
  render: (row) => Effect.succeed(sceneOf(row)),
  specAt: (row) => Drag.withFloating(Drag.state(row)),
  keyOf: (row) => Array.join(row.order, ",")
})

/** A card's box in a frame, its left and its centre to six places; undefined where the frame does not draw it. */
const cardIn = (p: Drag.Preview<Row>, name: string) =>
  Option.getOrUndefined(Option.map(
    Array.findFirst(p.scene.marks, (mark) => mark.part === `card:${name}`),
    (mark) =>
      isRect(mark)
        ? {
          left: Number.round(mark.x, 6),
          centre: { x: Number.round(mark.x + 30, 6), y: Number.round(mark.y + 20, 6) }
        }
        : undefined
  ))

describe("Drag session: a scene numbered by place", () => {
  it.effect("a rebase that gives the held card's ids to another keeps it under the pointer, the other card its own", () =>
    Effect.gen(function*() {
      const start: Row = { order: ["a", "b"] }
      const at = { x: 30, y: 20 }
      const s = yield* Drag.start(target, {
        state: start,
        scene: sceneOf(start),
        part: "card:a",
        pointer: Drag.sample(at, 0, 0)
      })
      yield* s.awaitSettled
      // The edit puts b before a: `v.0` is b's now, at 0, and `v.1` a's, at 75, which the drag holds at the pointer, at 0.
      const edited: Row = { order: ["b", "a"] }
      yield* s.rebase(edited, sceneOf(edited))
      yield* s.awaitSettled
      // The pointer rests at the press, a sample every 16 ms of its own time, the clock never moving, through the
      // reflow's 150 ms and past: `v.0` stays at 0, b's from the first frame, and a stays where it is held, its centre
      // on the pointer.
      const frames = [yield* s.latest]
      for (let seq = 1; seq <= 12; seq++) {
        yield* s.move(Drag.sample(at, seq, 16 * seq))
        const p = yield* Stream.runHead(Stream.filter(s.previews, (q) => q.pointerSeq >= seq))
        frames.push(Option.getOrThrow(p))
      }
      expect(Array.map(frames, (p) => ({ a: cardIn(p, "a")?.centre, b: cardIn(p, "b")?.left }))).toEqual(
        Array.replicate({ a: at, b: 0 }, 13)
      )
    }))
})
