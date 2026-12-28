/**
 * Drop zones in the engine (`Drag.dropTarget`), each answer worked by hand off the marks drawn: what a zone covers, how
 * far past it the zone reaches, and how zones one inside another, or a zone and a state drawn inside it, hold the
 * pointer. Each was `it.fails` till its fix landed. LANE_ZONE and NESTED_HOLDS, found making the catalog's `into` a
 * drop zone, are in `./diagnosed.test.ts`; the catalog's own walks are in `../catalog/zones.test.ts`. REBASED_REACH, a
 * zone's reach across a rebase, is open, in `./diagnosed-places.test.ts`.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as DragTarget from "effect-diagram/DragTarget"
import type * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import { Cynefin, type Model_ as CynefinModel } from "effect-diagram/types/cynefin"
import { Flowchart, type Model_ as FlowchartModel } from "effect-diagram/types/flowchart"
import { type Model_ as SequenceModel, Sequence } from "effect-diagram/types/sequence"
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

/** A choice `DragTarget.moves` offers the part `id` of `collection`, by its key. */
const moveOf = <M>(
  type: Diagram.Diagram<M, unknown>,
  state: M,
  scene: Scene.Scene,
  [collection, id]: readonly [string, string],
  key: string
) => Option.getOrThrow(Array.findFirst(DragTarget.moves(type, state, scene, { collection, id }), (c) => c.key === key))

const STAY: Diagram.Choice = { key: "stay", gesture: "custom", label: "Put it back", patch: [], layout: [] }

describe("a zone over a part drawn with no main mark: a Cynefin domain, by its region and its words", () => {
  /**
   * The Cynefin guide's example, drawn at its own size (672 by 516). Its item, Run a chaos experiment, is in complex,
   * its box from (89, 188.5) to (263, 217.5), pressed at its middle, (176, 203), so the pointer is the held point.
   * clear is drawn as its region, from (330.31, 274.20) to (656, 500), with its name and its two notes inside it, and
   * no mark is named as it: it has no main mark. The item's drag: the start, guessed there, and a zone over clear, in
   * the start's drawing, that moves the item into clear. Carried to (496, 443) in six steps of (53.33, 40): (229.33,
   * 243) and (282.67, 283) are left of clear's region (x under 330.31), so the start shows; (336, 323) and the rest are
   * inside it, so the move into clear shows, and a drop there lands it.
   */
  it.effect("a zone over clear takes the item let go over clear's region (press.ts, land.ts; M2)", () =>
    Effect.gen(function*() {
      const model: CynefinModel = Cynefin.guide.example
      const { scene } = yield* Diagram.drawTotal(Cynefin, model)
      const into = moveOf(Cynefin, model, scene, ["items", "probe"], "into:domain:domains/clear")
      const spec = Drag.closest([
        Drag.fixed<CynefinModel, Diagram.Choice>(STAY, { guess: { x: 176, y: 203 } }),
        Drag.dropTarget<CynefinModel, Diagram.Choice>("domains/clear", into, { in: "start" })
      ])
      const path = stepsTo({ x: 176, y: 203 }, { x: 496, y: 443 }, 6)
      expect(yield* shownAlong(DragTarget.make(Cynefin), model, scene, "items/probe", spec, path)).toEqual([
        ["", "", into.key, into.key, into.key, into.key],
        into.key
      ])
    }).pipe(Effect.provide(Testing.fixedText())))
})

describe("a zone also takes the pointer where its move draws the part, as a state there does", () => {
  /** `../interaction/keyboard.test.ts`'s first flowchart: a in g1, b in g2, c alone, no lines. */
  const grouped: FlowchartModel = {
    nodes: [{ id: "a", label: "Write", group: "g1" }, { id: "b", label: "Check", group: "g2" }, {
      id: "c",
      label: "Draw"
    }],
    edges: [],
    groups: [{ id: "g1", label: "One" }, { id: "g2", label: "Two" }]
  }
  /**
   * Drawn at its own size, c is centred on (61.5, 36) and g2's frame, with its words, runs from (16, 200) to (107,
   * 296). The move into g2 draws c at (61.5, 198) (`Drag.targetOf`, where the keys carry a pointer), 2 px above g2's
   * frame. c is pressed at its middle; its drag is the start, guessed there, and a zone over g2 in the start's drawing.
   * Carried to (61.5, 198) in six steps of 27 px, it is never over g2's frame: 63 and 90 are nearer the start (27 and
   * 54 px) than where the move draws c (135 and 108); at 117 the two are 81 px off, and the start holds within the
   * stickiness; from 144 the move is 54, 27 and 0 px off, the start 108 and more: the move into g2 shows, and a drop
   * there lands it. A zone that takes the pointer over its box alone never shows: the drop puts c back.
   */
  it.effect("carried to where the move into g2 draws c, 2 px above g2's frame, the move shows (match.ts; M2)", () =>
    Effect.gen(function*() {
      const { scene } = yield* Diagram.drawTotal(Flowchart, grouped)
      const into = moveOf(Flowchart, grouped, scene, ["nodes", "c"], "into:group:groups/g2")
      const spec = Drag.closest([
        Drag.fixed<FlowchartModel, Diagram.Choice>(STAY, { guess: { x: 61.5, y: 36 } }),
        Drag.dropTarget<FlowchartModel, Diagram.Choice>("groups/g2", into, { in: "start" })
      ])
      const path = stepsTo({ x: 61.5, y: 36 }, { x: 61.5, y: 198 }, 6)
      expect(yield* shownAlong(DragTarget.make(Flowchart), grouped, scene, "nodes/c", spec, path)).toEqual([
        ["", "", "", into.key, into.key, into.key],
        into.key
      ])
    }).pipe(Effect.provide(Testing.fixedText())))

  /**
   * The sequence guide's example, drawn at its own size: POST /orders (Web app to API) is in no block, pressed at its
   * arrow's middle, (129.95, 179), by its body, so the pointer is the held point; alt1's frame, with its words, runs
   * from (176.5, 193) to (405.5, 372). The move into alt1 draws the message as alt1's first step, its middle at
   * (129.95, 217), left of the frame. Its drag: the start, guessed there, and a zone over alt1 in the start's drawing.
   * Carried to (129.95, 217) in six steps of 6.33 px, it is never over alt1's frame: 185.33 and 191.67 are nearer the
   * start (6.33 and 12.67 px) than the move (31.67 and 25.33); at 198 the two are 19 px off, and the start holds; from
   * 204.33 the move is 12.67, 6.33 and 0 px off, the start 25.33 and more: the move into alt1 shows, and a drop lands
   * it.
   */
  it.effect("carried to where the move into alt1 draws POST /orders, left of alt1's frame, the move shows (M2)", () =>
    Effect.gen(function*() {
      const model: SequenceModel = Sequence.guide.example
      const { scene } = yield* Diagram.drawTotal(Sequence, model)
      const into = moveOf(Sequence, model, scene, ["steps", "web->api"], "into:in:steps/alt1")
      const spec = Drag.closest([
        Drag.fixed<SequenceModel, Diagram.Choice>(STAY, { guess: { x: 129.95, y: 179 } }),
        Drag.dropTarget<SequenceModel, Diagram.Choice>("steps/alt1", into, { in: "start" })
      ])
      const path = stepsTo({ x: 129.95, y: 179 }, { x: 129.95, y: 217 }, 6)
      expect(yield* shownAlong(DragTarget.make(Sequence), model, scene, "steps/web->api", spec, path)).toEqual([
        ["", "", "", into.key, into.key, into.key],
        into.key
      ])
    }).pipe(Effect.provide(Testing.fixedText())))
})

/** `./diagnosed.test.ts`'s NESTED_HOLDS: Hello in no block, then outer holding Pay, inner (holding Check), and Done. */
const nested: SequenceModel = {
  participants: [{ id: "web", label: "Web app" }, { id: "api", label: "API" }, { id: "bank", label: "Bank" }],
  steps: [
    { type: "message", id: "hello", from: "web", to: "api", text: "Hello" },
    { type: "alt", id: "outer", label: "card" },
    { type: "message", from: "web", to: "api", text: "Pay", in: "outer" },
    { type: "alt", id: "inner", label: "3ds", in: "outer" },
    { type: "message", from: "api", to: "bank", text: "Check", in: "inner" },
    { type: "else", id: "otherwise", label: "invoice", in: "outer" },
    { type: "message", from: "api", to: "web", text: "Done", in: "outer" }
  ]
}

describe("a zone shown gives the pointer up within the stickiness of where another move draws the part", () => {
  /**
   * `nested`, drawn at its own size: outer's frame, with its words, runs from (38.5, 135) to (278, 404), inner's from
   * (139.5, 220) to (268, 305). Hello is pressed at its arrow's middle, (113.95, 121), above both. The move into outer
   * draws it at (113.95, 159); the move into inner draws it as inner's first step, at (113.95, 244), left of inner's
   * frame as pressed and inside outer's (`Drag.targetOf`, where the keys carry a pointer). Its drag: the start, guessed
   * there, and a zone over each block in the start's drawing. Carried straight down to (113.95, 244) in six steps of
   * 20.5 px: from 141.5 each is inside outer's frame and left of inner's, so outer's zone holds the pointer and shows
   * (at 162, 3 px from where outer draws Hello); at 223.5, where the move into inner draws Hello is 20.5 px off, past
   * the stickiness (8): outer holds; at 244 the pointer is there: that move shows, and a drop lands Hello in inner. A
   * zone shown holds the pointer over its box, but not within the stickiness of where another move draws the part.
   * Before, it held it against a state drawn there, at its gap, 0 (`lockPast`): the drag showed outer to the end and
   * the drop landed Hello in outer.
   */
  it.effect("carried to where the move into inner draws Hello, inside outer's frame, that move shows (match.ts; M2)", () =>
    Effect.gen(function*() {
      const { scene } = yield* Diagram.drawTotal(Sequence, nested)
      const outer = moveOf(Sequence, nested, scene, ["steps", "hello"], "into:in:steps/outer")
      const inner = moveOf(Sequence, nested, scene, ["steps", "hello"], "into:in:steps/inner")
      const spec = Drag.closest([
        Drag.fixed<SequenceModel, Diagram.Choice>(STAY, { guess: { x: 113.95, y: 121 } }),
        Drag.dropTarget<SequenceModel, Diagram.Choice>("steps/outer", outer, { in: "start" }),
        Drag.dropTarget<SequenceModel, Diagram.Choice>("steps/inner", inner, { in: "start" })
      ])
      const path = stepsTo({ x: 113.95, y: 121 }, { x: 113.95, y: 244 }, 6)
      expect(yield* shownAlong(DragTarget.make(Sequence), nested, scene, "steps/hello", spec, path)).toEqual([
        [outer.key, outer.key, outer.key, outer.key, outer.key, inner.key],
        inner.key
      ])
    }).pipe(Effect.provide(Testing.fixedText())))
})

describe("the keys go where `Drag.targetOf` puts a zone's move, as a state's", () => {
  /**
   * `nested` and Hello's drag as above, pressed at (113.95, 121), the held point, every render landed. Down from the
   * press, the keys go to the nearest place within 45° of down where the pointer lands a move (`towards`): where the
   * move into outer draws Hello, (113.95, 159), 38 px off, as `Drag.targetOf` answers; the move into inner draws it 123
   * px off. Before, the keys aimed at a zone's middle: outer's, (158.25, 269.5), 154.97 px off, nearer than inner's,
   * (203.75, 262.5), 167.59 px off; but outer's middle is inside inner's frame, where inner takes the pointer, so no
   * arrow reached the move into outer.
   */
  it.effect("down from Hello, the keys go to where the move into outer draws it (view.ts; M2)", () =>
    Effect.scoped(Effect.gen(function*() {
      const { scene } = yield* Diagram.drawTotal(Sequence, nested)
      const target = DragTarget.make(Sequence)
      const outer = moveOf(Sequence, nested, scene, ["steps", "hello"], "into:in:steps/outer")
      const inner = moveOf(Sequence, nested, scene, ["steps", "hello"], "into:in:steps/inner")
      const press = { x: 113.95, y: 121 }
      const spec = Drag.closest([
        Drag.fixed<SequenceModel, Diagram.Choice>(STAY, { guess: press }),
        Drag.dropTarget<SequenceModel, Diagram.Choice>("steps/outer", outer, { in: "start" }),
        Drag.dropTarget<SequenceModel, Diagram.Choice>("steps/inner", inner, { in: "start" })
      ])
      const pointer = Drag.sample(press, 0, 0)
      const s = yield* Drag.start(target, { state: nested, scene, part: "steps/hello", pointer, spec })
      yield* s.awaitSettled
      const place = yield* Drag.targetOf(target, nested, scene, "steps/hello", press, outer)
      expect([s.towards(press, { x: 0, y: 1 }), place]).toEqual([
        Option.some({ x: 113.95, y: 159 }),
        { x: 113.95, y: 159 }
      ])
    })).pipe(Effect.provide(Testing.fixedText())))
})

describe("zones one inside another: no match flips back and forth", () => {
  /**
   * Hello's drag: the start and a zone over each block, in the start's drawing or in each state's. The smaller of two
   * zones that hold the pointer takes it from the one shown, which holds it over its box and, shown, a stickiness
   * round it: crossing inner's edge either way changes the match once, and resting by it, a frame's tremor, none.
   * `flick` and `nestedReflow` rest by every edge of every mark but Hello's, renders landing, and find no match that
   * flips back and forth.
   */
  for (const zoneIn of ["start", "state"] as const) {
    it.effect(`a zone over each block, in the ${zoneIn}'s drawing, under flick and nestedReflow`, () =>
      Effect.gen(function*() {
        const { scene } = yield* Diagram.drawTotal(Sequence, nested)
        const outer = moveOf(Sequence, nested, scene, ["steps", "hello"], "into:in:steps/outer")
        const inner = moveOf(Sequence, nested, scene, ["steps", "hello"], "into:in:steps/inner")
        const results = yield* Testing.dragFeel(Sequence, {
          models: [nested],
          drag: (generated, _model, part) =>
            part.id === "hello"
              ? Drag.closest([
                generated.stay,
                Drag.dropTarget("steps/outer", outer, { in: zoneIn }),
                Drag.dropTarget("steps/inner", inner, { in: zoneIn })
              ])
              : Drag.closest([]),
          laws: ["flick", "nestedReflow"],
          zoomLevels: [1]
        })
        expect(Array.map(results, (r) => [r.law, r.ok, r.checked > 0, r.message])).toEqual([
          ["flick", true, true, undefined],
          ["nestedReflow", true, true, undefined]
        ])
      }).pipe(Effect.provide(Testing.fixedText())))
  }
})
