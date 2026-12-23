/**
 * Every law for a type at once (`laws`): what CI runs on every built-in type over generated models and its examples.
 *
 * @stability unstable
 * @since 1.0.0
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as Data from "@effect-diagram/doc/Data"
import * as Look from "@effect-diagram/scene/Look"
import type * as Text from "@effect-diagram/text/Text"
import * as Effect from "effect/Effect"
import { every, outcome } from "../internal/testing/run.ts"
import { drawTotal, fitSound, nearStill } from "./drawLaws.ts"
import { patchInverse, roundTrip } from "./formLaws.ts"
import { layoutHonest } from "./layoutLaws.ts"
import { contrast, paintOnly } from "./lookLaws.ts"
import { arbitrary, type LawError, type LawOptions } from "./models.ts"
import { cameraText, reducedCuts } from "./motionLaws.ts"
import { groupsCompose } from "./sceneLaws.ts"

/**
 * Every law for a type, with the line form as its round trip and `contrast` on its look; `corpus` runs apart, on
 * the type's Mermaid examples. Every law runs, and those that do not hold fail together, one reason each in the
 * cause.
 */
export const laws = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  options?: LawOptions
): Effect.Effect<void, LawError, Text.TextMetrics> =>
  every([
    // First, before `drawTotal` parses each sample's JSON: once V8 13.6 (Node 24) has parsed an object with a key
    // that is one backslash, its JSON.parse can read an escaped one-character key in the same place (the escape of
    // NUL) as that backslash, and the line form reads its values with JSON.parse (docs/archive/NOTES.md, the five exports).
    roundTrip(Data.codec(diagram, "lines"), arbitrary(diagram), options),
    drawTotal(diagram, options),
    fitSound(diagram, options),
    patchInverse(diagram, options),
    Effect.suspend(() => {
      const { counterexample, law, message, ok } = contrast(options?.look ?? Look.standard)
      return outcome(law, ok ? undefined : message, counterexample)
    }),
    layoutHonest(diagram, options),
    nearStill(diagram, options),
    groupsCompose(diagram, options),
    paintOnly(diagram, options),
    cameraText(diagram, options),
    reducedCuts(diagram, options)
  ]).pipe(Effect.annotateSpans({ type: diagram.name }))
