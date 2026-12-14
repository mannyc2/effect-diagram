/**
 * The worst small-edit move per type (`DiagramLaws.displacement` over `DiagramLaws.nodeEdits` of each type's guide
 * example, at fixed text), the measurement `bench/budgets.json` `kits.kMeasured` records and `kits.k` bounds.
 *
 *   bun --conditions=@effect-diagram/source bench/probes/small-edit.ts [type,type…]
 */
import * as Testing from "effect-diagram/testing"
import * as Types from "effect-diagram/Types"
import * as Array from "effect/Array"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as String from "effect/String"

const { DiagramLaws } = Testing

const program = Effect.gen(function*() {
  const only = String.split(globalThis.process.argv[2] ?? "", ",")
  const types = Array.filter(
    Array.map(Types.all, (codec) => codec.diagram),
    (d) => only[0] === "" || Array.contains(only, d.name)
  )
  for (const d of types) {
    const edits = DiagramLaws.nodeEdits(d, d.guide.example)
    const moves = yield* Effect.forEach(edits, (edit) => DiagramLaws.displacement(d, d.guide.example, edit), {
      concurrency: 1
    })
    yield* Console.log(
      `${String.padEnd(d.name, 14)} edits ${edits.length}  worst ${
        Number.ReducerMax.combineAll([0, ...moves]).toFixed(4)
      }`
    )
  }
})

void Effect.runPromise(program.pipe(Effect.provide(Testing.fixedText())))
