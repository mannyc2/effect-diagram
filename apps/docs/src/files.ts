/**
 * The files the docs read: the example modules, the data they draw (committed under `examples/data`, never fetched),
 * and the guides' code. Read by the build and the tests only: no browser bundle imports this module.
 */
import * as Schema from "effect/Schema"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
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
 * the example carries it.
 */
export const dataJson = <S extends Schema.Decoder<unknown>>(
  file: string,
  schema: S
): { readonly data: { readonly file: string; readonly text: string }; readonly value: S["Type"] } => {
  const d = data(file)
  return { data: d, value: Schema.decodeSync(Schema.fromJsonString(schema))(d.text) }
}

/** The example files, by name, in order. */
export const exampleFiles = (): ReadonlyArray<string> =>
  readdirSync(join(appDir, "examples")).filter((f) => f.endsWith(".ts")).sort()

const load = async (files: ReadonlyArray<string>): Promise<ReadonlyArray<Example>> => {
  const loaded: Array<Example> = []
  for (const file of files) {
    const mod: { readonly default: Example } = await import(join(appDir, "examples", file))
    if (`${mod.default.id}.ts` !== file) throw new Error(`examples/${file} exports the example ${mod.default.id}`)
    loaded.push(mod.default)
  }
  return loaded
}

/** Every example: each file's default export, whose id must be its file name. */
export const examples = (): Promise<ReadonlyArray<Example>> => load(exampleFiles())

/** These examples only, by id, each loaded as `examples` loads it (step 14's tests play a few pages). */
export const examplesOf = (ids: ReadonlyArray<string>): Promise<ReadonlyArray<Example>> =>
  load(ids.map((id) => `${id}.ts`))

/** The pages that have tours (step 14), by cast key: every file under `tours`. */
export const tourKeys = (): ReadonlyArray<string> =>
  readdirSync(join(appDir, "tours")).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)).sort()

/** A page's tour file as JSON, or undefined when the page has none. */
export const tourFile = (key: string): unknown => {
  const file = join(appDir, "tours", `${key}.json`)
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : undefined
}
