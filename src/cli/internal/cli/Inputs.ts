/**
 * What the command line reads: a file turned into the diagrams it holds, each with its type and the reader that
 * can write it back. A text file is read through `Format.read` with the contract's formats, `FORMATS` in
 * `src/rpc/Diagrams.ts`: the format `--format` names, or its extension's, or the one that recognizes its text:
 *
 * - `.mmd` and `.mermaid` are Mermaid, whose first line names the kind, read by that kind's grammar;
 * - `.md` holds a diagram in each fenced block whose info string names a format and, for data, its type, each
 *   problem at its line in the file;
 * - `.json`, `.json5`, `.yaml` and `.toml` are a model of the type `--type` names, or of the one type whose
 *   Schema the value fits.
 *
 * `.ts` and `.js` files are modules, whose exported values that fit a type's Schema are its diagrams. A module is
 * imported, not read as text, so it is no format: its extension alone names it, and `--format` doesn't. A text
 * no format takes is refused rather than read as Mermaid, since a file's name is its writer's word on its format.
 *
 * A directory is read for every file one of the formats or a module's extension names. Reading is pure apart from
 * the files, so each function here takes what the command read.
 */
import { Effect, Layer, Option } from "effect"
import { Format, Problem as ProblemNs } from "effect-diagram"
import { Data } from "effect-diagram/formats"
import * as Types from "effect-diagram/types"
import { FORMATS } from "../../rpc/Diagrams.ts"

const { notLoaded } = ProblemNs
type Problem = ProblemNs.Problem

/**
 * The contract's formats, reading with every type, and the types themselves, which the command line's entry point
 * provides: what its commands read files with, and what the contract's handlers answer `types` and `schema` from.
 */
export const READS: Layer.Layer<Format.Formats | Types.Types> = Format.Formats.layer(FORMATS).pipe(Layer.provideMerge(Types.layerAll))

/** The extensions of a module, which is imported rather than read, so no format names it. */
const MODULE = ["ts", "mts", "js", "mjs"]

const extensionOf = (path: string): string | undefined => /\.([A-Za-z0-9]+)$/.exec(path)?.[1]?.toLowerCase()

/** One diagram a file holds. */
export type Entry = Format.Entry & Readonly<{
  /** The file, and where in it: `notes.md#2` for its second block, `labelsBank.ts#links` for an export. */
  name: string
  /** Whether it is a module's export, which is fixed in the editor, not written back. */
  module: boolean
}>

/** A file read: the diagrams it holds, and the problems that kept any of it from being read, each by the file's name. */
export type Found = Readonly<{ entries: ReadonlyArray<Entry>; problems: ReadonlyArray<Readonly<{ name: string; problem: Problem }>> }>

/** Whether a path's extension names a format, whose text is read, or a module, whose exports are imported. */
export const isRead = (path: string): boolean => {
  const extension = extensionOf(path)
  return extension !== undefined && (MODULE.includes(extension) || FORMATS.some((format) => format.extensions.includes(extension)))
}

/** Whether a path's extension names a module, whose exports are imported. */
export const isModule = (path: string): boolean => {
  const extension = extensionOf(path)
  return MODULE.some((each) => each === extension)
}

/** What the core read in a file, each diagram named by the file and, in a file that holds several, its key there. */
export const named = (name: string, found: Format.Found): Found => ({
  entries: found.entries.map((entry) => ({ ...entry, name: entry.key === undefined ? name : `${name}#${entry.key}`, module: false })),
  problems: found.problems.map((problem) => ({ name, problem }))
})

/** A file's text read through `Format.read` with the formats its caller provides, `READS` on the command line. */
export const read = (name: string, source: Format.Source): Effect.Effect<Found, never, Format.Formats> =>
  Format.read(source).pipe(
    Effect.catchTag("LoadError", (error) => Effect.succeed<Format.Found>({ entries: [], problems: [notLoaded(error)] })),
    Effect.map((found) => named(name, found))
  )

/**
 * A module's exported values that fit a type's Schema, each as a diagram of that type: of the types its caller
 * provides, the first in their order whose Schema the value fits exactly, as a data format finds one.
 */
export const readModule = /* @__PURE__ */ Effect.fnUntraced(function*(name: string, exports: Readonly<Record<string, unknown>>) {
  const types = yield* Types.Types
  const modules = (yield* Effect.forEach(types.names, (type) => types.get(type))).flatMap((module) => (Option.isSome(module) ? [module.value] : []))
  const entries = Object.entries(exports).flatMap(([key, value]): ReadonlyArray<Entry> => {
    const fitting = modules.find((module) => Data.fitsExactly(module.Model, value))
    return fitting === undefined ? [] : [{ name: `${name}#${key}`, key, type: fitting.type, model: value, line: 1, module: true }]
  })
  return { entries, problems: [] }
}, (effect, name) => effect.pipe(Effect.catchTag("LoadError", (error) => Effect.succeed<Found>({ entries: [], problems: [{ name, problem: notLoaded(error) }] }))))
