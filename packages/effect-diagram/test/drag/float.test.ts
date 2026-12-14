/**
 * A floating part keeps where it was pressed under the pointer (spec 04 law 13: the original grab offset). A line
 * pressed near an end is grabbed by that end (`Drag.grabOf`), the press a few px off it: the line moves as the pointer
 * does, the press's offset from the end kept, so it never jumps, and back at the press it is where it started. Worked
 * by hand on a line from (100, 50) to (200, 50), floating over its own start, pressed at (103, 54): its from-end, 5 px
 * off (3 right, 4 down).
 */
import { describe, expect, it } from "@effect/vitest"
import * as Drag from "effect-diagram/Drag"
import * as Scene from "effect-diagram/Scene"
import * as Effect from "effect/Effect"
import * as Stream from "effect/Stream"
import { sample } from "./slider.ts"

/** A line's state: where its from-end is drawn along y = 50, its to-end 100 px right of it. */
interface Line {
  readonly x: number
}

const LINE = "edges/a->c"

const lineAt = (state: Line): Scene.Scene => ({
  ...Scene.empty(300, 100),
  marks: [{
    _tag: "Path",
    id: LINE,
    part: LINE,
    role: "edge",
    outline: Scene.cubicOutline([{
      points: [state.x, 50, state.x, 50, state.x + 100, 50, state.x + 100, 50],
      closed: false
    }])
  }]
})

const START: Line = { x: 100 }

/** The line floating over its own start, its ends read off a render. */
const target: Drag.Target<Line> = {
  ...Drag.target<Line>({ render: lineAt, specAt: (state) => Drag.withFloating(Drag.closest([Drag.state(state)])) }),
  hasEnds: () => true
}

const FROM: Drag.Grab = { _tag: "End", end: "from" }

describe("Drag session: a floating part", () => {
  it.effect("keeps the press's offset from the grabbed end, so it moves as the pointer does and comes back", () =>
    Effect.gen(function*() {
      const s = yield* Drag.start(target, {
        state: START,
        scene: lineAt(START),
        part: LINE,
        pointer: Drag.sample({ x: 103, y: 54 }, 0, 0)
      })
      /** Where the from-end is drawn once the pointer is at (x, y). */
      const fromEnd = (seq: number, x: number, y: number) =>
        Effect.gen(function*() {
          yield* s.move(sample(x, seq, y))
          yield* Stream.runHead(Stream.filter(s.previews, (p) => p.pointerSeq >= seq))
          return Drag.grabPoint((yield* s.latest).scene, LINE, FROM)
        })
      // 10 px right: the end 10 px right of where it started, at (110, 50); back at the press, at (100, 50).
      expect([yield* fromEnd(1, 113, 54), yield* fromEnd(2, 103, 54)]).toEqual([{ x: 110, y: 50 }, { x: 100, y: 50 }])
    }))
})
