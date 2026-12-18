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
import { sharingDraws } from "../internal/testing/run.ts"
import { drawTotal, fitSound, nearStill } from "./drawLaws.ts"
import { patchInverse, roundTrip } from "./formLaws.ts"
import { layoutHonest } from "./layoutLaws.ts"
import { contrast, paintOnly } from "./lookLaws.ts"
import { arbitrary, type LawOptions, type LawResult } from "./models.ts"
import { cameraText, reducedCuts } from "./motionLaws.ts"
import { groupsCompose } from "./sceneLaws.ts"

/**
 * Every law for a type, with the line form as its round trip and `contrast` on its look; `corpus` runs apart, on
 * the type's Mermaid examples. The laws share their default draws (the guide example and the models a seed draws, in
 * the same look at the same width), each drawn once for the run, and dropped with it.
 */
export const laws = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  options?: LawOptions
): Effect.Effect<ReadonlyArray<LawResult>, never, Text.TextMetrics> =>
  sharingDraws(Effect.all([
    // First, before `drawTotal` parses each sample's JSON: once V8 13.6 (Node 24) has parsed an object with a key
    // that is one backslash, its JSON.parse can read an escaped one-character key in the same place (the escape of
    // NUL) as that backslash, and the line form reads its values with JSON.parse (docs/archive/NOTES.md, the five exports).
    roundTrip(Data.codec(diagram, "lines"), arbitrary(diagram), options),
    drawTotal(diagram, options),
    fitSound(diagram, options),
    patchInverse(diagram, options),
    Effect.sync(() => contrast(options?.look ?? Look.standard)),
    layoutHonest(diagram, options),
    nearStill(diagram, options),
    groupsCompose(diagram, options),
    paintOnly(diagram, options),
    cameraText(diagram, options),
    reducedCuts(diagram, options)
  ], { concurrency: 1 })).pipe(Effect.annotateSpans({ type: diagram.name }))
