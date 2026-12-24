/**
 * `DragTarget.moves` offers only the choices the model takes (`Patch.apply` accepts each one's patch), and `Patch.apply`
 * writes a patch over the model as encoded: a part's moves encode the model once, not once for each choice they try.
 *
 * Worked on the toy (`../toy.ts`), its title encoded through a transformation that counts each encode, with five nodes
 * in order, A to E, and no edges. C is offered eight choices: a place in the nodes' order before A, before B, before E
 * and after E (not before D, where it stands), and the layered engine's move to each of the same four places. One
 * `Patch.apply` encodes the model once, so the count counts; the eight choices encode it once in all.
 *
 * Shown failing on `Patch.apply` as it was, which encoded the model for each patch: eight encodes.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as DragTarget from "effect-diagram/DragTarget"
import * as Part from "effect-diagram/Part"
import * as Patch from "effect-diagram/Patch"
import * as Testing from "effect-diagram/testing/text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import * as SchemaTransformation from "effect/SchemaTransformation"
import * as String from "effect/String"
import { fields, options } from "../toy.ts"

/** How many times the model was encoded: its title's encode counts each. */
const encodes = { n: 0 }

/** A title encoded as it is, counted. */
const Counted = Schema.String.pipe(
  Schema.decodeTo(
    Schema.String,
    SchemaTransformation.transform({
      decode: (s: string) => s,
      encode: (s: string) => {
        encodes.n += 1
        return s
      }
    })
  )
)

/** The toy, its title counted. */
const Toy = Diagram.make(
  Schema.Struct({ ...fields, title: Schema.optionalKey(Counted) }).check(Part.acyclic("groups", "parent")),
  options
)

const model = {
  title: "Steps",
  nodes: Array.map(["a", "b", "c", "d", "e"], (id) => ({ id, label: String.toUpperCase(id) })),
  edges: []
}

/** What `f` returns, and how many times it encoded the model. */
const counted = <A>(f: () => A): readonly [A, number] => {
  encodes.n = 0
  const out = f()
  return [out, encodes.n]
}

describe("a part's moves encode the model once", () => {
  it.effect("C among five nodes: eight choices, one encode", () =>
    Effect.gen(function*() {
      const { scene } = yield* Diagram.drawTotal(Toy, model)
      expect(counted(() => Patch.apply(Toy)(model, []))[1]).toBe(1)
      const [moves, n] = counted(() => DragTarget.moves(Toy, model, scene, { collection: "nodes", id: "c" }))
      expect(Array.map(moves, (m) => m.label)).toEqual([
        "Put C before A",
        "Put C before B",
        "Put C before E",
        "Put C after E",
        "Move C before A",
        "Move C before B",
        "Move C before E",
        "Move C after E"
      ])
      expect(n).toBe(1)
    }).pipe(Effect.provide(Testing.fixedText())))
})
