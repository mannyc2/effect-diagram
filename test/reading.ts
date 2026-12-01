/**
 * Mermaid text read and drawn as a page reads and draws it, through the core's `read` and `render` with every kind
 * effect-diagram/mermaid's `all` loads, and every grammar and type the entries give: what a test reaches the readers
 * and the types by, now that it imports the package by its name.
 */
import { Effect, Option, Result } from "effect"
import { readdirSync } from "node:fs"
import { Format, Limits, type Problem, type Type } from "effect-diagram"
import { all as mermaid, type Grammar, Mermaid } from "effect-diagram/mermaid"
import { layerAll as types, Types } from "effect-diagram/types"
import { corpus } from "./harness.ts"

/** The formats a page reads Mermaid with: every kind, loaded now, so a read never waits. */
const MERMAID = Format.Formats.layer([mermaid])

/** What `renderMermaid` takes besides the text: how the SVG is written and the drawing drawn, and the limits it's held to. */
export type Options = Format.RenderOptions & Readonly<{ limits?: Limits.Limits | undefined }>

/** Mermaid text read through the core's `read`: each diagram it holds, with its type and model, and what kept one from being read. */
export const readMermaid = (text: string): Format.Found => Effect.runSync(Format.read({ text, format: "mermaid" }).pipe(Effect.orDie, Effect.provide(MERMAID)))

/**
 * Mermaid text drawn through the core's `render`, within the limits given: the SVG, the picture it was written
 * from, the diagram's type and model and its warnings, or the problems that keep it from being drawn.
 */
export const renderMermaid = (text: string, options: Options = {}): Result.Result<Format.Rendered, Problem.InvalidDiagram> =>
  Effect.runSync(
    Effect.result(
      Format.render({ text, format: "mermaid" }, options).pipe(
        // Every kind is loaded now, so no grammar can fail to load.
        Effect.catchTag("LoadError", (error) => Effect.die(error)),
        Effect.provideService(Limits.Current, options.limits ?? {}),
        Effect.provide(MERMAID)
      )
    )
  )

const isGrammar = (value: unknown): value is Grammar<any> => typeof value === "object" && value !== null && "keywords" in value && "type" in value

/** Every grammar effect-diagram/mermaid's `Mermaid` names, each holding the type it reads its text into. */
export const GRAMMARS: ReadonlyArray<Grammar<any>> = Object.values(Mermaid).filter(isGrammar)

/** The grammar that reads its text into the type of the name given, as a type names itself. */
export const grammarOf = (name: string): Grammar<any> => {
  const found = GRAMMARS.find((grammar) => grammar.type.name === name)
  if (found === undefined) throw new Error(`No grammar reads a ${name}`)
  return found
}

/** Every type effect-diagram/types' `all` gives a reader, in the order its names come. */
export const TYPES: ReadonlyArray<Type.AnyModule> = Effect.runSync(
  Effect.gen(function*() {
    const lookup = yield* Types
    const found = yield* Effect.forEach(lookup.names, lookup.get)
    return found.flatMap(Option.toArray)
  }).pipe(Effect.orDie, Effect.provide(types))
)

/** Every type's name, in the order `TYPES` gives them. */
export const NAMES: ReadonlyArray<string> = TYPES.map((module) => module.type.name)

/** The type of the name given, with its model's Schema, as the `Types` service finds it for a reader. */
export const typeOf = (name: string): Type.AnyModule => {
  const found = TYPES.find((module) => module.type.name === name)
  if (found === undefined) throw new Error(`No type is named ${name}`)
  return found
}

const ENDING = "-docs.json"

/** The corpus's files, each by the name of the type its examples are of, sorted. */
export const CORPUS: ReadonlyArray<string> = readdirSync(new URL("./corpus/", import.meta.url))
  .filter((name) => name.endsWith(ENDING))
  .map((name) => name.slice(0, -ENDING.length))
  .sort()

/**
 * Each of a corpus file's examples that reads and draws, by its place in the file, with the module of the type it
 * draws as, which a file's name doesn't always say (git draws as gitGraph), and its model.
 */
export const examples = (name: string): ReadonlyArray<Readonly<{ at: number; module: Type.AnyModule; model: unknown }>> =>
  corpus(name).flatMap((text, at) => {
    const rendered = renderMermaid(text)
    return Result.isFailure(rendered) ? [] : [{ at, module: typeOf(rendered.success.type.name), model: rendered.success.model }]
  })
