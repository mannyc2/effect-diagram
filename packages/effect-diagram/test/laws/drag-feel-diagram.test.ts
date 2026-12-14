/**
 * The feel laws (specs/04 §4.1) on a diagram's drags, by `Testing.dragFeel`: the catalog tests' small flowchart
 * (`../catalog/flow.ts`: nodes a, b and c laid out left to right, a line from a to c), its nodes and its line dragged
 * apart (a page's `drag` leaves the other parts still). M2's order (specs/FINISH.md): the slider passes first
 * (`drag-feel-real.test.ts`), then a diagram. A law holds, having checked something, where it reaches, and says it
 * checked nothing elsewhere. A law that finds a bug in the engine or the catalog is `it.fails` on the parts that show
 * it, naming the bug and its milestone; when the fix lands its entry goes, and the law runs there too. Then how a law
 * reads the held line, which a moved end re-keys.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import type * as DragTesting from "effect-diagram/DragTesting"
import type * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import { Flowchart } from "effect-diagram/types/flowchart"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { heldIn } from "../../../drag/src/internal/drag/feel/look.ts"
import { laws } from "../../../drag/src/internal/drag/feel/types.ts"
import { type Model, model } from "../catalog/flow.ts"

/** The parts dragged: the nodes, or the line. */
type Parts = "nodes" | "line"

const PARTS: ReadonlyArray<Parts> = ["nodes", "line"]

/** A page's drags that leave every part but `parts` still: a press elsewhere reaches nothing. */
const only = (parts: Parts): Diagram.Override<Model> => (generated, _model, part) =>
  part.collection === (parts === "line" ? "edges" : "nodes") ? generated.all : Drag.closest([])

/**
 * Where a law has something to check: a flowchart's drags have no continuous state (no free move on a layered
 * drawing), so the laws that read one have nothing on either; and every edit that reaches the line alone re-keys it,
 * which aborts a drag (`Rebased.decision`), so the line has nothing to rebase on.
 */
const reaches = (law: DragTesting.Law): ReadonlyArray<Parts> => {
  switch (law) {
    case "follow":
    case "blend":
    case "betweenExactAtVertices":
    case "betweenFarField":
      return []
    case "rebase":
      return ["nodes"]
    default:
      return PARTS
  }
}

/** A bug in the engine or the catalog that a law finds, on the parts that show it. */
interface Known {
  readonly law: DragTesting.Law
  readonly on: Parts
  readonly bug: string
}

const UNGUESSED_START = "an unguessed start has no target till a render turn checks it (the catalog's `stay` is " +
  "unguessed), so a state drawn with its anchor at the press takes the match at rest (m2-drag, M2)"

const PRESS_VELOCITY =
  "the press's sample does not feed the velocity, so the first move's velocity is zero (m2-drag, M2)"

const KNOWN: ReadonlyArray<Known> = [
  { law: "still", on: "nodes", bug: UNGUESSED_START },
  { law: "still", on: "line", bug: "a landed render is shown whole at rest (m2-drag, M2)" },
  { law: "handoff", on: "nodes", bug: PRESS_VELOCITY },
  { law: "handoff", on: "line", bug: PRESS_VELOCITY },
  { law: "chainRoundTrip", on: "nodes", bug: UNGUESSED_START },
  {
    law: "chainRoundTrip",
    on: "line",
    bug: "a floating line is shifted to put its grabbed end under the pointer, not kept at the press's offset from " +
      "it, so back at the press the line is not where it started (spec 04 law 13's grab offset; m2-drag, M2)"
  },
  { law: "rebase", on: "nodes", bug: "no kept scene and no 150 ms reflow (m2-drag, M2)" }
]

/** `law` on `parts` alone: where it reaches them it holds, having checked something; elsewhere it checked nothing. */
const holdsOn = (law: DragTesting.Law, parts: Parts) =>
  Effect.map(Testing.dragFeel(Flowchart, { models: [model], drag: only(parts), laws: [law] }), ([result]) => {
    if (!reaches(law).includes(parts)) {
      return expect(result?.message).toBe(`${law} checked nothing: no case reached it`)
    }
    expect(result?.message).toBeUndefined()
    expect(result?.ok).toBe(true)
    expect(result?.checked).toBeGreaterThan(0)
  }).pipe(Effect.provide(Testing.TestTextMetrics.layer()))

describe("the feel laws on a flowchart's drags", () => {
  for (const law of laws) {
    for (const parts of PARTS) {
      const known = Array.findFirst(KNOWN, (k) => k.law === law && k.on === parts)
      if (Option.isSome(known)) {
        it.effect.fails(`${law} on the ${parts} fails: ${known.value.bug}`, () => holdsOn(law, parts))
      } else {
        it.effect(`${law} on the ${parts}`, () => holdsOn(law, parts))
      }
    }
  }
})

describe("a law reads the held line where the preview draws it", () => {
  // The line a->c grabbed by its `from` end, moved to B: the catalog keys it b->c from then on (`heldAfter`).
  const target = Diagram.dragTarget(Flowchart)
  const held = { target, part: "edges/a->c", grab: { _tag: "End", end: "from" } } as const
  const toB: Diagram.Choice = {
    key: "end:from:nodes/b",
    gesture: "end",
    label: "Connect a->c from B",
    patch: [{ op: "replace", path: "/edges/a->c/from", value: "b" }],
    layout: []
  }
  const preview = (scene: Scene.Scene, settled: boolean): Drag.Preview<Diagram.Choice> => ({
    pointerSeq: 1,
    epoch: 0,
    matchId: toB.key,
    choice: Option.some(toB),
    shown: Option.some(toB),
    continuous: false,
    scene,
    pointer: { x: 0, y: 0 },
    velocity: { x: 0, y: 0 },
    drawn: 0,
    states: 1,
    settled
  })
  const scenes = Effect.gen(function*() {
    const { scene } = yield* Diagram.drawTotal(Flowchart, model)
    const moved = yield* target.render(Option.getOrThrow(target.apply(model, toB)), scene)
    return { scene, moved }
  }).pipe(Effect.provide(Testing.TestTextMetrics.layer()))

  it.effect("under its new key once the moved end's render shows, settled or not", () =>
    Effect.gen(function*() {
      const { moved } = yield* scenes
      expect(heldIn(held, preview(moved, true))).toBe("edges/b->c")
      expect(heldIn(held, preview(moved, false))).toBe("edges/b->c")
    }))
  it.effect("under the press's key while an unsettled preview still shows the start's scene", () =>
    Effect.gen(function*() {
      const { scene } = yield* scenes
      expect(heldIn(held, preview(scene, false))).toBe("edges/a->c")
    }))
})
