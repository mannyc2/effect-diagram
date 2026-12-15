/**
 * The feel laws on the docs character's models (`./posing.test.ts`), split by grabbed part (`posing-body.test.ts`,
 * `posing-face.test.ts`) so the gate's workers run them side by side, and computed once per part through `@effect/vitest`
 * `layer(...)` so `Diagram.drawTotal` and `pressAll` run once per part instead of once per law.
 */
import { describe, expect, layer } from "@effect/vitest"
import type * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import type * as DragTesting from "effect-diagram/DragTesting"
import * as Mix from "effect-diagram/Mix"
import { dragFeel, type LawResult } from "effect-diagram/testing"
import * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import { model } from "../examples/character-posed-on-a-board.ts"
import { Character } from "../src/character/Character.ts"
import { type BodyName, bodyOf, Face, faceOf } from "../src/character/Rig.ts"
import { type State, withMood } from "../src/character/State.ts"

/** The character's models the laws run on: at rest, in each mood, posed, and posed tall with a blended face. */
const models: ReadonlyArray<State> = [
  model,
  ...Array.map(["happy", "unsure", "oops"] as const, (m) => withMood(model, m)),
  posedAs("squat"),
  posedAs("leanLeft"),
  { ...posedAs("tall"), face: Mix.fromSchema(Face).mix(faceOf("unsure"), faceOf("happy"), 0.7) }
]

function posedAs(name: BodyName): State {
  return { ...model, body: { ...model.body, ...bodyOf(name) } }
}

/** The parts a board grabs: the body, and the face by its mouth. */
export type Grabbed = "body" | "face"

const GRABBED: ReadonlyArray<Grabbed> = ["body", "face"]

/** A page's drags that leave every part but `id` still: a press elsewhere reaches nothing. */
const only = (id: Grabbed): Diagram.Override<State> => (generated, _model, part) =>
  part.id === id ? generated.all : Drag.closest([])

/** Every feel law (contract C2), in the order the suite reports them. */
const LAWS: ReadonlyArray<DragTesting.Law> = [
  "reach",
  "still",
  "small",
  "follow",
  "blend",
  "order",
  "escape",
  "fresh",
  "flick",
  "nestedReflow",
  "jitter",
  "zoomInvariance",
  "rateInvariance",
  "handoff",
  "chainRoundTrip",
  "rebase",
  "betweenExactAtVertices",
  "betweenFarField"
]

/**
 * Where a law has something to check: the face blends (a continuous state) and the body falls into poses (discrete
 * ones), so the laws that read a continuous state reach the face alone, and `zoomInvariance`, which reads the bands
 * between discrete states, the body alone.
 */
const reaches = (law: DragTesting.Law): ReadonlyArray<Grabbed> => {
  switch (law) {
    case "follow":
    case "blend":
    case "betweenExactAtVertices":
    case "betweenFarField":
      return ["face"]
    case "zoomInvariance":
      return ["body"]
    default:
      return GRABBED
  }
}

/** A bug a law finds, on the part that shows it. */
interface Known {
  readonly law: DragTesting.Law
  readonly on: Grabbed
  readonly bug: string
}

const KNOWN: ReadonlyArray<Known> = []

type Entry = LawResult & { readonly checked: number }

class FeelResults extends Context.Service<FeelResults, ReadonlyMap<DragTesting.Law, Entry>>()("posing-feel/Results") {}

const resultsLayer = (id: Grabbed) =>
  Layer.effect(
    FeelResults,
    Effect.map(
      dragFeel(Character, { models, drag: only(id), laws: LAWS }),
      (results) => new Map(Array.zip(LAWS, results))
    )
  ).pipe(Layer.provide(Text.layerBuiltin))

/** The 18 feel laws on one grabbed part of the docs character, sharing one `dragFeel` setup. */
export const posingFeelOn = (id: Grabbed): void => {
  describe("the feel laws on its models: at rest, in each mood, posed", () => {
    layer(resultsLayer(id), { timeout: 120_000 })((it) => {
      for (const law of LAWS) {
        const check = () =>
          Effect.gen(function*() {
            const results = yield* FeelResults
            const result = results.get(law)
            if (!reaches(law).includes(id)) {
              return expect(result?.message).toBe(`${law} checked nothing: no case reached it`)
            }
            expect(result?.message).toBeUndefined()
            expect(result?.ok).toBe(true)
            expect(result?.checked).toBeGreaterThan(0)
          })
        const known = Array.findFirst(KNOWN, (k) => k.law === law && k.on === id)
        if (Option.isSome(known)) {
          it.effect.fails(`${law} on the ${id} fails: ${known.value.bug}`, check, 120_000)
        } else {
          it.effect(`${law} on the ${id}`, check, 120_000)
        }
      }
    })
  })
}
