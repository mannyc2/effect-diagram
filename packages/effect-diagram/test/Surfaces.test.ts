/**
 * What every type's surfaces say they are, so that no style has to guess. A surface says it by its colour's name where
 * that is one a style has a row for (`accent`, `subtle`, `categorical.0`), and by `made` where it is not: a tint of a
 * section's colour, or a card in the canvas's colour.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Scene from "effect-diagram/Scene"
import * as Text from "effect-diagram/Text"
import * as Types from "effect-diagram/Types"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { files } from "./host.ts"

/** The colours of a look that say what a thing is, and not only how it is painted. */
const SAYS = new Set([
  "surface",
  "subtle",
  "muted",
  "accent",
  "accentTint",
  "danger",
  "dangerTint",
  "strong",
  "edge",
  "text2",
  ...Array.makeBy(8, (i) => `categorical.${i}`)
])

const filled = (paint: string | undefined): paint is string =>
  paint !== undefined && paint !== "none" && paint !== "transparent"

const isSurface = Predicate.or(Scene.isRect, Predicate.or(Scene.isEllipse, Scene.isPath))

/** What clears a space behind words, or is the inside of a ring or an open arrowhead. A box as big as words is a card. */
const isClear = (m: Scene.Mark): boolean =>
  m.role === "label" || (filled(m.paint?.stroke) && !(Scene.isRect(m) && m.width >= 30))

/** What a surface leaves a style to guess; nothing where it says what it is, by `made` or by its colour's name. */
const guessed = (palette: Scene.Scene["palette"], m: Scene.Mark): string | undefined => {
  const { made, paint: { fill, opacity, stroke = "none" } = {} } = m
  if (!isSurface(m) || !filled(fill) || opacity === 0 || made?.tone !== undefined || made?.of === "none") {
    return undefined
  }
  const of = made?.of ?? fill
  if (of === "canvas") return isClear(m) ? undefined : "a box in the canvas's colour"
  // A thing of a category, with only its border in the category's colour.
  if (made === undefined && stroke !== fill && String.startsWith("categorical")(stroke)) return `${of} in ${stroke}`
  // A colour an author picked is no name of the drawing's.
  return SAYS.has(of) || !Record.has(palette, of) ? undefined : of
}

const texts = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Array(Schema.String)))

/** What a type is drawn with, and the files of its texts. */
const layers = Layer.mergeAll(
  files,
  Path.layer,
  Text.layerTables.pipe(Layer.provideMerge(Text.layerFontsBuiltin))
)

/** The type's example, and every text of Mermaid's own docs for it. */
const modelsOf = Effect.fnUntraced(function*(folder: Types.Folder) {
  const codec: Mermaid.Codec<any> = Types.byFolder[folder].mermaid
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const file = path.join(import.meta.dirname, "corpus", `${folder === "gitgraph" ? "git" : folder}-docs.json`)
  const docs = yield* texts(yield* fs.readFileString(file))
  return [
    codec.diagram.guide.example,
    ...Array.map(Array.getSuccesses(Array.map(docs, (text) => Mermaid.read([codec])(text))), ({ model }) => model)
  ]
})

describe("what a type's surfaces say they are", () => {
  it.effect.each(Types.folders)("%s leaves no style to guess", (folder) =>
    Effect.gen(function*() {
      const { diagram } = Types.byFolder[folder].mermaid as Mermaid.Codec<any>
      const models = yield* modelsOf(folder)
      expect(models.length).toBeGreaterThan(1)
      const left = yield* Effect.forEach(models, (model) =>
        Effect.map(Diagram.drawTotal(diagram, model), ({ scene }) =>
          Array.filterMap(scene.marks, (m) => {
            const of = guessed(scene.palette, m)
            return of === undefined ? Result.failVoid : Result.succeed(`${m.id}: ${of}`)
          })), { concurrency: 1 })
      expect(Array.dedupe(Array.flatten(left))).toEqual([])
    }).pipe(Effect.provide(layers)))
})
