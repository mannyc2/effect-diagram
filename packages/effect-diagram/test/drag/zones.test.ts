/**
 * Drop zones in the engine (`Drag.dropTarget`), each answer worked by hand off the marks drawn: what a zone covers.
 * Each is `it.fails` till the fix it waits on lands. LANE_ZONE and NESTED_HOLDS, found making the catalog's `into` a
 * drop zone, are in `./diagnosed.test.ts`; the catalog's own walks are in `../catalog/zones.test.ts`.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import type * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import { Cynefin, type Model_ as CynefinModel } from "effect-diagram/types/cynefin"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"

/** What a drag along `path` of `part` shows at each point, each landed, and what a drop at its end lands on. */
const shownAlong = <M>(
  target: Diagram.DragTarget<M>,
  state: M,
  scene: Scene.Scene,
  part: string,
  spec: Drag.Spec<M, Diagram.Choice>,
  path: ReadonlyArray<Scene.Point>
) =>
  Effect.scoped(Effect.gen(function*() {
    const [from, ...rest] = path
    const pointer = Drag.sample(from ?? { x: 0, y: 0 }, 0, 0)
    const s = yield* Drag.start(target, { state, scene, part, pointer, spec })
    const shown: Array<string> = []
    for (const [k, at] of rest.entries()) {
      yield* s.move(Drag.sample(at, k + 1, 16 * (k + 1)))
      yield* s.awaitSettled
      shown.push((yield* s.latest).matchId)
    }
    return [shown, Option.getOrElse(Option.map(yield* s.drop, (c) => c.key), () => "none")]
  }))

/** The `n + 1` points of `n` even steps from `from` to `to`. */
const stepsTo = (from: Scene.Point, to: Scene.Point, n: number): ReadonlyArray<Scene.Point> =>
  Array.makeBy(n + 1, (k) => ({ x: from.x + ((to.x - from.x) * k) / n, y: from.y + ((to.y - from.y) * k) / n }))

/** A choice `Diagram.moves` offers the part `id` of `collection`, by its key. */
const moveOf = <M>(
  type: Diagram.Diagram<M, unknown>,
  state: M,
  scene: Scene.Scene,
  [collection, id]: readonly [string, string],
  key: string
) => Option.getOrThrow(Array.findFirst(Diagram.moves(type, state, scene, { collection, id }), (c) => c.key === key))

const STAY: Diagram.Choice = { key: "stay", gesture: "custom", label: "Put it back", patch: [], layout: [] }

describe("a zone over a part drawn with no main mark: a Cynefin domain, by its region and its words", () => {
  /**
   * The Cynefin guide's example, drawn at its own size (672 by 516). Its item, Run a chaos experiment, is in complex,
   * its box from (89, 188.5) to (263, 217.5), pressed at its middle, (176, 203), so the pointer is the held point. clear
   * is drawn as its region, from (330.31, 274.20) to (656, 500), with its name and its two notes inside it, and no mark
   * is named as it: it has no main mark. The item's drag: the start, guessed there, and a zone over clear, in the
   * start's drawing, that moves the item into clear. Carried to (496, 443) in six steps of (53.33, 40): (229.33, 243)
   * and (282.67, 283) are left of clear's region (x under 330.31), so the start shows; (336, 323) and the rest are
   * inside it, so the move into clear shows, and a drop there lands it.
   */
  it.effect.fails("a zone over clear takes the item let go over clear's region (press.ts, land.ts; M2)", () =>
    Effect.gen(function*() {
      const model: CynefinModel = Cynefin.guide.example
      const { scene } = yield* Diagram.drawTotal(Cynefin, model)
      const into = moveOf(Cynefin, model, scene, ["items", "probe"], "into:domain:domains/clear")
      const spec = Drag.closest([
        Drag.fixed<CynefinModel, Diagram.Choice>(STAY, { guess: { x: 176, y: 203 } }),
        Drag.dropTarget<CynefinModel, Diagram.Choice>("domains/clear", into, { in: "start" })
      ])
      const path = stepsTo({ x: 176, y: 203 }, { x: 496, y: 443 }, 6)
      expect(yield* shownAlong(Diagram.dragTarget(Cynefin), model, scene, "items/probe", spec, path)).toEqual([
        ["", "", into.key, into.key, into.key, into.key],
        into.key
      ])
    }).pipe(Effect.provide(Testing.fixedText())))
})
