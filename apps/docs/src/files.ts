/**
 * The files the docs read: the example modules, the data they draw (committed under `examples/data`, never fetched),
 * the guides' code and the tours. Read by the build, the scripts and the tests only: no browser bundle imports this
 * module.
 *
 * An example reads its data as its module loads, and a guide its code as its page is made, so `read`, `data`, `code`
 * and `dataJson` read at once. What the build, the scripts and the tests ask for (the examples, the tours) goes through
 * Effect's `FileSystem` and `Path`.
 */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import type { PlatformError } from "effect/PlatformError"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
// pattern-exception: PAT-04 — an example reads its data as its module loads and a guide its code as its page is made (no Effect form: FileSystem reads only in an Effect, and Path is a service)
/* oxlint-disable effecttsgo/node-builtin-import */
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
/* oxlint-enable effecttsgo/node-builtin-import */
import { fileURLToPath } from "node:url"
import type { Example } from "./Example.ts"

/** apps/docs. From the module's URL as a string, so a test under a DOM environment (another `URL`) reads it too. */
export const appDir = join(dirname(fileURLToPath(import.meta.url)), "..")

/** A file under apps/docs, as text. */
export const read = (file: string): string => readFileSync(join(appDir, file), "utf8")

/** A data file under `examples/data`, as an example carries it (`data: data("ready.json")`). */
export const data = (file: string): { readonly file: string; readonly text: string } => ({
  file,
  text: read(join("examples/data", file))
})

/** A code file under `examples/code`, as an example carries it (`code: code("morph-bars-pie-donut.ts")`). */
export const code = (file: string): { readonly file: string; readonly text: string } => ({
  file,
  text: read(join("examples/code", file))
})

/**
 * A JSON data file decoded with the Schema of the fields an example reads (others are ignored), with the file as
 * the example carries it. A file that does not decode throws, naming the file: the data changed shape.
 */
export const dataJson = <S extends Schema.Decoder<unknown>>(
  file: string,
  schema: S
): { readonly data: { readonly file: string; readonly text: string }; readonly value: S["Type"] } => {
  const d = data(file)
  const value = Schema.decodeResult(Schema.fromJsonString(schema))(d.text)
  if (Result.isFailure(value)) throw new Error(`examples/data/${file}: ${value.failure.message}`)
  return { data: d, value: value.success }
}

/** The names of a folder's files under apps/docs that end in `ext`. */
const named = (folder: string, ext: string): Effect.Effect<
  ReadonlyArray<string>,
  PlatformError,
  FileSystem.FileSystem | Path.Path
> =>
  Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const names = yield* fs.readDirectory(path.join(appDir, folder))
    return Array.filter(names, String.endsWith(ext))
  })

/** The example files, by name, in order. */
export const exampleFiles: Effect.Effect<ReadonlyArray<string>, PlatformError, FileSystem.FileSystem | Path.Path> =
  Effect.map(named("examples", ".ts"), Array.sort(String.Order))

/** An example file whose default export is another example: its id must be its file name. */
export class ExampleMisnamed extends /*#__PURE__*/ Schema.TaggedError<
  ExampleMisnamed,
  { readonly "~effect-diagram/docs/ExampleMisnamed": unique symbol }
>()("ExampleMisnamed", {
  file: Schema.String,
  id: Schema.String
}) {
  override get message(): string {
    return `examples/${this.file} exports the example ${this.id}`
  }
}

const load = (files: ReadonlyArray<string>): Effect.Effect<ReadonlyArray<Example>, ExampleMisnamed, Path.Path> =>
  Effect.gen(function*() {
    const path = yield* Path.Path
    return yield* Effect.forEach(
      files,
      (file) =>
        Effect.promise((): Promise<{ readonly default: Example }> => import(path.join(appDir, "examples", file))).pipe(
          Effect.flatMap((mod) =>
            `${mod.default.id}.ts` === file
              ? Effect.succeed(mod.default)
              : Effect.fail(new ExampleMisnamed({ file, id: mod.default.id }))
          )
        ),
      { concurrency: 1 }
    )
  })

/** Every example: each file's default export, whose id must be its file name. */
export const examples: Effect.Effect<
  ReadonlyArray<Example>,
  PlatformError | ExampleMisnamed,
  FileSystem.FileSystem | Path.Path
> = Effect
  .flatMap(exampleFiles, load)

/** These examples only, by id, each loaded as `examples` loads it (step 14's tests play a few pages). */
export const examplesOf = (
  ids: ReadonlyArray<string>
): Effect.Effect<ReadonlyArray<Example>, ExampleMisnamed, Path.Path> => load(Array.map(ids, (id) => `${id}.ts`))

/** The pages that have tours (step 14), by cast key: every file under `tours`. */
export const tourKeys: Effect.Effect<ReadonlyArray<string>, PlatformError, FileSystem.FileSystem | Path.Path> = Effect
  .map(named("tours", ".json"), (names) => Array.sort(Array.map(names, (f) => String.slice(f, 0, -5)), String.Order))

const decodeJson = Schema.decodeEffect(Schema.fromJsonString(Schema.Unknown))

/** A page's tour file as JSON, or none when the page has none. */
export const tourFile = (key: string): Effect.Effect<
  Option.Option<unknown>,
  PlatformError | Schema.SchemaError,
  FileSystem.FileSystem | Path.Path
> =>
  Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const file = path.join(appDir, "tours", `${key}.json`)
    if (!(yield* fs.exists(file))) return Option.none()
    return Option.some(yield* decodeJson(yield* fs.readFileString(file)))
  })
