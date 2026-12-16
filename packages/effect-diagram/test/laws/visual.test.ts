import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import * as Text from "effect-diagram/Text"
import * as Types from "effect-diagram/Types"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Inspectable from "effect/Inspectable"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import { files } from "../host.ts"

const { VisualLaws } = Testing

describe("the Visual laws", () => {
  for (
    const law of [
      VisualLaws.ownership,
      VisualLaws.cycle,
      VisualLaws.prepareDeterminism,
      VisualLaws.localizeSeals,
      VisualLaws.cacheSound,
      VisualLaws.connectAttached,
      VisualLaws.bounds,
      VisualLaws.contiguousGroups,
      VisualLaws.idsOnce
    ]
  ) {
    it.effect(law.name, () =>
      Effect.gen(function*() {
        const r = yield* law({ runs: 40 })
        expect(r, `${r.law}: ${r.message} at ${Inspectable.toStringUnknown(r.counterexample)}`).toMatchObject({
          ok: true
        })
      }).pipe(Effect.provide(Testing.fixedText())))
  }
})

/** A corpus file: a list of Mermaid texts. */
const decodeCorpusFile = Schema.decodeEffect(Schema.fromJsonString(Schema.Array(Schema.String)))
const byName = new Map(Array.map(Types.all, (codec) => [codec.diagram.name, codec.diagram] as const))

/** Each Mermaid text of the corpus that reads, drawn, named by its file and index. */
const corpus = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const dir = path.join(import.meta.dirname, "..", "corpus")
  const names = Array.filter(yield* fs.readDirectory(dir), (name) => /-(docs|real)\.json$/.test(name)).sort()
  const texts = yield* Effect.forEach(
    names,
    (name) =>
      Effect.map(
        Effect.flatMap(fs.readFileString(path.join(dir, name)), decodeCorpusFile),
        Array.map((text, i) => [`${name}[${i}]`, text] as const)
      ),
    { concurrency: 1 }
  )
  const drawn = yield* Effect.forEach(Array.flatten(texts), ([name, text]) => {
    const read = Mermaid.read(Types.all)(text)
    const diagram = Result.isSuccess(read) ? byName.get(read.success.type) : undefined
    return diagram === undefined || Result.isFailure(read)
      ? Effect.succeed([])
      : Effect.map(Diagram.drawUnknown(diagram, read.success.model), (d) => [[name, d.scene] as const])
  }, { concurrency: 1 })
  return Array.flatten(drawn)
}).pipe(
  Effect.orDie,
  Effect.provide(Layer.merge(files, Path.layer)),
  Effect.provideService(Text.TextMetrics, Text.metricsBuiltin)
)

const box = (id: string, group?: string): Scene.Mark => ({
  _tag: "Rect",
  id,
  role: "node",
  x: 0,
  y: 0,
  width: 10,
  height: 10,
  ...(group === undefined ? {} : { group })
})

describe("idsOnce over drawings given", () => {
  it.effect("holds on every drawing of the corpus", () =>
    Effect.gen(function*() {
      const scenes = yield* corpus
      expect(scenes.length).toBeGreaterThan(500)
      const r = yield* VisualLaws.idsOnce({ scenes })
      expect(r, `${r.message} at ${Inspectable.toStringUnknown(r.counterexample)}`).toEqual({
        law: "idsOnce",
        ok: true
      })
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("fails a drawing two of whose marks share an id, one two of whose groups do, and none at all", () =>
    Effect.gen(function*() {
      const base = Scene.empty(20, 20)
      const marks = { ...base, marks: [box("a"), box("b"), box("a")] }
      const groups = { ...base, marks: [box("a", "g"), box("b", "g")], groups: [{ id: "g" }, { id: "g" }] }
      const results = yield* Effect.forEach(
        [[["marks", marks]], [["groups", groups]], []] as const,
        (scenes) => VisualLaws.idsOnce({ scenes }),
        { concurrency: 1 }
      )
      expect(results).toEqual([
        { law: "idsOnce", ok: false, counterexample: "marks", message: "two marks are drawn with the id a" },
        { law: "idsOnce", ok: false, counterexample: "groups", message: "two groups are drawn with the id g" },
        {
          law: "idsOnce",
          ok: false,
          counterexample: undefined,
          message: "checked nothing: no model was given or decoded, and none was drawn"
        }
      ])
    }).pipe(Effect.provide(Testing.fixedText())))
})
