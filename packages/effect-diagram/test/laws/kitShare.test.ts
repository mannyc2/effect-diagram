/**
 * The share of each type's marks its public visual places by declared relations or a layout solver (`Visual.audit`
 * over `Diagram.toVisual`), held to its floor in bench/budgets.json `kits.share`, over the fixture bench/kits.ts reads
 * (bench/fixtures/types.json). The bytes per draw are bench/kits.ts's to gate: allocation needs node's `gc`.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Layout from "effect-diagram/Layout"
import * as Look from "effect-diagram/Look"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Text from "effect-diagram/Text"
import * as Types from "effect-diagram/Types"
import * as Visual from "effect-diagram/Visual"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as fs from "node:fs"
import * as path from "node:path"

const ROOT = path.join(import.meta.dirname, "../../../..")
const read = (file: string): unknown => JSON.parse(fs.readFileSync(path.join(ROOT, file), "utf8"))
const budgets = read("bench/budgets.json") as { readonly kits: { readonly share: Readonly<Record<string, number>> } }
const fixtures = (read("bench/fixtures/types.json") as {
  readonly types: ReadonlyArray<{ readonly name: string; readonly fixture: { readonly mermaid: string } }>
}).types

const envOf = Effect.gen(function*() {
  const look = yield* Look.Current
  const metrics = yield* Text.TextMetrics
  const measure = yield* Effect.orElseSucceed(metrics.prepare([look.metrics.font]), () => Text.measureBuiltin)
  const engines = Array.filter(Record.values((yield* Layout.Engines).engines), (e): e is Layout.Engine => "run" in e)
  return { look, measure, engines }
})

describe("the kits' share of declared placement", () => {
  it("has a floor for every built-in type", () => {
    for (const codec of Types.all) expect(budgets.kits.share[codec.diagram.name], codec.diagram.name).toBeTypeOf("number")
  })

  it.effect("each type's visual places at least its floor's share of marks by relations or a solver", () =>
    Effect.gen(function*() {
      const env = yield* envOf
      for (const f of fixtures) {
        const codec = Option.getOrThrow(Array.findFirst(Types.all, (c) => c.diagram.name === f.name))
        const model = Result.getOrThrow(Mermaid.read([codec])(f.fixture.mermaid)).model
        const audit = Visual.audit(Diagram.toVisual(codec.diagram, model, env))
        const share = audit.marks === 0 ? 0 : (audit.relation + audit.solver) / audit.marks
        expect(share, `${f.name}: ${JSON.stringify(audit)}`).toBeGreaterThanOrEqual(budgets.kits.share[f.name] ?? 1)
      }
    }).pipe(Effect.provide(Text.layerBuiltin)))
})
