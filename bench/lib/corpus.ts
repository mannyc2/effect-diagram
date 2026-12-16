/** The documented Mermaid corpus, read from `packages/effect-diagram/test/corpus/*-docs.json`. */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import type { Corpus } from "../probe.ts"
import { ROOT } from "./workspace.ts"

const Texts = Schema.fromJsonString(Schema.Array(Schema.String))
const decodeTexts = Schema.decodeEffect(Texts)

/** Every `*-docs.json` file of the corpus folder, by name, in name order. */
export const loadCorpus = Effect.fn("bench/corpus/loadCorpus")(function*(dir?: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const from = dir ?? path.join(ROOT, "packages/effect-diagram/test/corpus")
  const names = Array.sort(Array.filter(yield* fs.readDirectory(from), String.endsWith("-docs.json")), String.Order)
  const files = yield* Effect.forEach(names, (file) =>
    Effect.map(
      Effect.flatMap(fs.readFileString(path.join(from, file)), decodeTexts),
      (texts) => [file, texts] as const
    ), { concurrency: 1 })
  return { files: Record.fromEntries(files) } satisfies Corpus
})
